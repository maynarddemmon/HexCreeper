/*  The Inventory (I; Maynard, 12-16: the Ragdoll, see Ragdoll.js and
    RagdollControl.js, which took the place of the list it was; 12-18, the character
    sheet's page): your piece's inventory as
    a figure, each part of its doll a region of boxes, one for each slot, over the seven
    hexes around it; anything dragged where it goes. And what it needs of the rules:
    equipping into a slot chosen (Equipment.equipAtProblem), and taking off what's worn
    into somewhere else at once (Reach.takeOffProblem). */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, pick, T, sheetTab, tabBtn, putBtn, endBtn, said, saidText, sayClosed} from './helpers.mjs';

/* global give, lay, bram, ana */

const R_HAND = 'doll/chest/arm#0/hand|hold|0',
    L_HAND = 'doll/chest/arm#1/hand|hold|0',
    HEAD = 'doll/chest/neck/head|head.*|0',
    CHEST = 'doll/chest|chest.*|0',
    WAIST = 'doll/chest/waist|waist.*|0';

// The core carrying nothing, strong, with points to spare, keeping the turn; give(kind,
// count) gives it something as it is (see Items.addItem, force), lay(kind, count) puts
// something on the ground under it.
const setUp = async page => {
    await page.setViewportSize({width:1280, height:900});
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory.items = [];
        c.stats.str = c.stats.con = 18;
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        g.keepsTurn = () => true;
        window.give = (kind, count = 1) => {
            const it = g.makeItem(kind, count);
            g.addItem(c, it, true);
            return it;
        };
        window.lay = (kind, count = 1) => {
            const it = g.makeItem(kind, count);
            g.addItem(g.groundAt(c.x, c.y, true), it, true);
            return it;
        };
    });
};

// Drags from one locator to another, with Shift if asked (or, with hold, stops over it)
const dragTo = async (page, from, to, {shift = false, hold = false} = {}) => {
    const a = await from.boundingBox(), b = await to.boundingBox();
    await page.mouse.move(a.x + a.width / 2, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + a.width / 2 + 10, a.y + a.height / 2 + 10, {steps:3});
    await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, {steps:6});
    if (hold) return;
    if (shift) await page.keyboard.down('Shift');
    await page.mouse.up();
    if (shift) await page.keyboard.up('Shift');
};

const box = (page, ref) => page.locator(`[data-box="${ref}"]`);
// Where something is: what holds it (its id, 'piece' for the core, 'ground', or 'near:dir'),
// and its slots, if it's on the core
const whereIs = (page, id) => page.evaluate(id => {
    const g = hc.app.game, c = g.getPlayerCore(), found = g.findItem(c, id) ?? g.reachItem(c, id);
    if (!found) return null;
    const {holder, item} = found, near = g.neighbors(c.x, c.y).findIndex(([x, y]) => holder === g.groundAt(x, y));
    return [holder === c ? 'piece' : holder === g.groundAt(c.x, c.y) ? 'ground' : near >= 0 ? 'near:' + near : holder.id,
        item.at ? [...item.at] : []];
}, id);

test('a doll\'s parts, in its order, and where its layout draws them', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            parts = () => g.dollParts(c).map(x => x.path + (x.lost ? ' (lost)' : '') + ': ' + x.slots.map(s => s.id).join(' '));
        const out = [parts(), g.dollLayout(c)];
        g.losePart(c, 'doll/chest/arm#1');
        out.push(parts().filter(x => x.includes('lost')));
        return out;
    });
    expect(r).toEqual([[
        'doll: floating body_fluid',
        'doll/chest: chest.* chest.strap',
        'doll/chest/neck: neck.* neck.necklace',
        'doll/chest/neck/head: head.* face.*',
        'doll/chest/back: back.* back.pack',
        'doll/chest/arm#0: arm.*',
        'doll/chest/arm#0/hand: hold hand.* wrist.* finger.*',
        'doll/chest/arm#1: arm.*',
        'doll/chest/arm#1/hand: hold hand.* wrist.* finger.*',
        'doll/chest/waist: waist.*',
        'doll/chest/waist/leg#0: leg.*',
        'doll/chest/waist/leg#0/foot: foot.* ankle.*',
        'doll/chest/waist/leg#1: leg.*',
        'doll/chest/waist/leg#1/foot: foot.* ankle.*'
    ], [['doll', 'head', null], ['neck', 'back'], ['arm', 'chest', 'arm'], ['hand', 'waist', 'hand'], ['leg', 'leg'],
        ['foot', 'foot']], [
        'doll/chest/arm#1 (lost): arm.*',
        'doll/chest/arm#1/hand (lost): hold hand.* wrist.* finger.*'
    ]]);
});

test('equipped into a slot chosen: a second weapon in the other hand, a helm held in a hand, gloves on both', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(([R, L, HEAD]) => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            sword = give('long_sword'), dagger = give('dagger'), helm = lay('iron_helm');
        g.playerEquipAt(c, sword.id, R);
        // (One weapon in each hand, for now: Maynard, 12-15)
        out.dagger = [g.equipAtProblem(c, dagger.id, L), g.playerEquipAt(c, dagger.id, L), g.slotLabel(dagger), g.slotLabel(sword)];
        out.there = g.equipAtProblem(c, dagger.id, L);
        // (A helm goes on a head, not a foot; dropped on a hand, it's held there, the sword
        // put away, or with nowhere to put it, dropped)
        out.foot = g.equipAtProblem(c, helm.id, 'doll/chest/waist/leg#0/foot|foot.*|0');
        const plan = g.equipPlan(c, helm, R), ap = c.ap;
        out.plan = [plan.hold, plan.slots.map(s => s.ref), plan.off.map(x => x.kind)];
        out.held = [g.equipAtProblem(c, helm.id, R), g.playerEquipAt(c, helm.id, R), helm.held, g.slotLabel(helm),
            // (Taken from the ground first: the take's points too)
            ap - c.ap, g.takeCost(c) + g.equipCostOf(c, helm),
            !!g.findItem(g.groundAt(c.x, c.y), sword.id)];
        // (Held, it's no armor; on the head, it is)
        out.head = [g.playerEquipAt(c, helm.id, HEAD), helm.held ?? false, g.slotLabel(helm), g.equipment(c).includes(helm)];
        // Gloves, dropped on one hand: on both
        const gloves = give('leather_gloves');
        out.gloves = [g.equipAtProblem(c, gloves.id, 'doll/chest/arm#1/hand|hand.*|0'),
            g.playerEquipAt(c, gloves.id, 'doll/chest/arm#1/hand|hand.*|0'), [...gloves.at].sort()];
        // What's worn on a corpse is unequipped there first
        const corpse = lay('corpse'), boots = g.makeItem('leather_boots');
        g.addItem(corpse, boots, true);
        boots.equipped = true;
        out.corpse = g.equipAtProblem(c, boots.id, 'doll/chest/waist/leg#0/foot|foot.*|0');
        return out;
    }, [R_HAND, L_HAND, HEAD]);
    expect(r).toEqual({
        dagger:['', true, 'left hand', 'right hand'], there:'there', foot:'kind',
        plan:[true, [R_HAND], ['long_sword']],
        held:['', true, true, 'right hand', r.held[5], r.held[5], true],
        head:[true, false, 'head', true],
        gloves:['', true, ['doll/chest/arm#0/hand|hand.*|0', 'doll/chest/arm#1/hand|hand.*|0']],
        corpse:'worn'
    });
});

test('what\'s worn is taken off and put somewhere else at once, for its equip cost and the move\'s', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            shirt = give('chain_shirt'), belt = give('leather_belt'), quiver = give('quiver'), sword = give('long_sword');
        g.equipAll(c);
        // (The quiver hangs from the belt)
        out.hang = [g.slotLabel(quiver), quiver.at[0].startsWith('item:' + belt.id)];
        let ap = c.ap;
        out.shirt = [g.takeOffProblem(c, shirt.id, 'ground'), g.playerTakeOff(c, shirt.id, 'ground'),
            ap - c.ap, g.equipCostOf(c, shirt) + g.dropCost(c),
            shirt.equipped ?? false, !!g.findItem(g.groundAt(c.x, c.y), shirt.id)];
        // (What's on something else, by itself)
        ap = c.ap;
        out.quiver = [g.takeOffProblem(c, quiver.id, 'ground'), g.playerTakeOff(c, quiver.id, 'ground'),
            ap - c.ap, g.equipCostOf(c, quiver) + g.dropCost(c), g.slotTable(c).filter(s => s.owner === 'item:' + belt.id).length];
        // (Not what's in a hand: that moves as it is; nor what isn't worn)
        out.held = [g.takeOffProblem(c, sword.id, 'ground'), g.takeOffProblem(c, shirt.id, 'ground')];
        return out;
    });
    expect(r).toEqual({
        hang:['belt', true],
        shirt:['', true, r.shirt[3], r.shirt[3], false, true],
        quiver:['', true, r.quiver[3], r.quiver[3], 2],
        held:['unequipped', 'missing']
    });
});

test('I opens the Inventory (Maynard, 12-16: the Ragdoll, the list it was gone), what the main hand holds selected, opened in its row; Esc closes it', async ({page}) => {
    await setUp(page);
    const id = await page.evaluate(() => {
        const sword = give('long_sword');
        hc.app.game.equipAll(hc.app.game.getPlayerCore());
        return sword.id;
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (What the right hand holds, selected first, opened under its row: Maynard, 12-19)
    await expect(page.locator('.hc-rag-lrow.sel[data-side="a"]')).toHaveAttribute('data-item', String(id));
    await expect(page.locator('.hc-rag-lrow.sel[data-side="a"] + .hc-rag-card')).toHaveAttribute('data-card', String(id));
    // (Maynard, 12-18: the character sheet's page, its other tabs beside it; Close alone
    // under it, no List)
    await expect(tabBtn(page, 'character')).toBeVisible();
    await expect(page.getByRole('button', {name:'List', exact:true})).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(sheetTab(page, 'inventory')).toBeHidden();
});

test('a row dragged from the ground to a box is equipped there, each target saying what it would do; a hex or a container row takes what\'s dropped', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pack = give('small_backpack'), sword = give('long_sword'),
            helm = lay('iron_helm');
        g.equipAll(c);
        return {pack:pack.id, sword:sword.id, helm:helm.id, arrows:lay('arrow', 12).id, sack:lay('small_sack').id,
            dagger:lay('dagger').id, cost:hc.formatAp(g.takeCost(c) + g.equipCostOf(c, helm))};
    });
    await page.keyboard.press('i');
    const row = id => page.locator(`.hc-rag-lrow[data-item="${id}"] .label`);
    await dragTo(page, row(ids.helm), box(page, HEAD), {hold:true});
    // (What's dragged, as its box would show it: Maynard, 12-16; the pack takes it, its row
    // not outlined for it, Maynard, 12-19: in the lists, it didn't help)
    await expect(page.locator('.hc-rag-ghost .hc-rag-gbox')).toBeVisible();
    // (As big as a box on the doll, as scaled, and what's in it as big as what's in that:
    // Maynard, 12-20, was 42 px)
    const sizes = await page.evaluate(() => {
        const at = sel => document.querySelector(sel).getBoundingClientRect(),
            g = at('.hc-rag-ghost .hc-rag-gbox'), i = at('.hc-rag-ghost .hc-rag-glyph'), hit = at('.hc-rag-hit[data-box]'),
            scale = document.querySelector('.hc-rag').model._size.scale;
        return {g:[g.width, g.height], i:i.width, hit:[hit.width, hit.height], glyph:34 * scale};
    });
    expect(sizes.g[0]).toBeCloseTo(sizes.hit[0], 0);
    expect(sizes.g[1]).toBeCloseTo(sizes.hit[1], 0);
    expect(sizes.i).toBeCloseTo(sizes.glyph, 0);
    await expect(page.locator(`.hc-rag-lrow[data-side="a"][data-item="${ids.pack}"]`)).not.toHaveClass(/fb-/);
    await expect(page.locator('.hc-rag-tip')).toHaveText(T('rag-tip', T('rag-to-equip', 'iron helm', 'head'), ids.cost));
    // (Plain: Maynard, 12-19, no colored edge, the targets lit say whether it can go there)
    await expect(page.locator('.hc-rag-tip')).toHaveCSS('box-shadow', 'none');
    await page.mouse.up();
    await expect.poll(() => whereIs(page, ids.helm)).toEqual(['piece', [HEAD]]);
    // The sword, from its box to the hex east: let go of there
    await dragTo(page, box(page, R_HAND), page.locator('[data-hex="1"]'));
    await expect.poll(() => whereIs(page, ids.sword)).toEqual(['near:1', []]);
    // The arrows, onto the pack (Shift: all of them, unasked)
    await dragTo(page, row(ids.arrows), box(page, 'doll/chest/back|back.pack|0'), {shift:true});
    await expect.poll(() => whereIs(page, ids.arrows)).toEqual([ids.pack, []]);
    // The dagger, onto the sack's row: in it
    await dragTo(page, row(ids.dagger), row(ids.sack));
    await expect.poll(() => whereIs(page, ids.dagger)).toEqual([ids.sack, []]);
    // Dragging, the pack's row held over (shut): opened, half a second on (Maynard, 12-19),
    // not at once
    const toggle = page.locator(`[data-toggle="${ids.pack}"]`);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await dragTo(page, row(ids.helm), row(ids.pack), {hold:true});
    await page.waitForTimeout(150);
    await expect(toggle).toHaveAttribute('aria-expanded', 'false');
    await expect(toggle).toHaveAttribute('aria-expanded', 'true');
    await expect(row(ids.arrows)).toBeVisible();
    await page.keyboard.press('Escape');
    await page.mouse.up();
});

test('Put…, then a container: of a stack, how many, in the sentence (Maynard, 12-19); a belt adds boxes to hang things from beside its own', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), belt = give('leather_belt'), quiver = give('quiver'), pack = give('small_backpack');
        g.equipAll(c);
        // (The quiver on the back, not on the belt)
        g.playerEquipAt(c, quiver.id, 'doll/chest/back|back.*|0');
        // (Left there by one of yours: not auto-collected, see Collect.js)
        const darts = lay('dart', 9);
        darts.left = true;
        return {belt:belt.id, quiver:quiver.id, pack:pack.id, darts:darts.id, quiverAt:quiver.at[0]};
    });
    await page.keyboard.press('i');
    // The belt's two boxes, after its own (the waist's)
    const hang = `item:${ids.belt}|hang.*|`;
    await expect(box(page, hang + '0')).toHaveCount(1);
    await expect(box(page, hang + '1')).toHaveCount(1);
    const at = async ref => (await box(page, ref).boundingBox()).x;
    expect(await at(WAIST)).toBeLessThan(await at(hang + '0'));
    expect(await at(hang + '0')).toBeLessThan(await at(hang + '1'));
    // Darts: selected, Put… (their card's: Maynard, 12-16, the rows have no buttons;
    // 12-19, Move… as was), then the pack's row, or its Put in; how many? 4
    await pick(page, ids.darts);
    const move = putBtn(page, ids.darts);
    await move.click();
    await expect(move).toHaveClass(/\blit\b/);
    await expect(said(page)).toContainText('Put the darts on the ground under you [somewhere].');
    await expect(endBtn(page, ids.pack)).toHaveText(T('btn-end-put-in'));
    await page.locator(`.hc-rag-lrow[data-side="a"][data-item="${ids.pack}"]`).click();
    await expect.poll(() => saidText(page)).toContain('Put 9 of the darts on the ground under you into the small backpack on your back.');
    await page.locator('[data-say="ml"]').fill('4');
    await page.locator('[data-say="do"]').click();
    await expect.poll(() => page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'dart'))).toBe(4);
    // (The sentence shut, the doll still as it slides up with it: a drag goes by where
    // things are as it starts)
    await sayClosed(page);
    // The quiver, from the back onto the belt
    await dragTo(page, box(page, ids.quiverAt), box(page, hang + '1'));
    const r = await page.evaluate(ids => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.countOf(c, 'dart'), g.countOf(g.groundAt(c.x, c.y), 'dart'), g.findItem(c, ids.quiver).item.at];
    }, ids);
    expect(r).toEqual([4, 5, [hang + '1']]);
});

test('a thing\'s card has its actions, as the Inventory\'s rows: Eat; ▸ (what\'s in a corpse, to unequip there); the headings sort; Drop with nowhere to put it away', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), breeches = give('breeches'), jerky = give('mushroom_jerky', 2),
            shirt = give('chain_shirt'), corpse = lay('corpse'), boots = g.makeItem('leather_boots');
        // (A sword in each hand: nowhere to put the shirt away, too big for a pocket)
        give('long_sword');
        give('long_sword');
        g.equipAll(c);
        g.settleCarried(c);
        g.addItem(corpse, boots, true);
        boots.equipped = true;
        return {breeches:breeches.id, jerky:jerky.id, corpse:corpse.id, boots:boots.id, shirt:shirt.id,
            room:g.equipProblem(c, shirt.id, true)};
    });
    expect(ids.room).toBe('room');
    await page.keyboard.press('i');
    // Eat, from the breeches' pockets: opened, the jerky selected, its card's Eat
    await page.locator(`[data-toggle="${ids.breeches}"]`).click();
    await page.locator(`.hc-rag-lrow[data-side="a"][data-item="${ids.jerky}"]`).click();
    await page.locator(`.hc-rag-card[data-side="a"][data-card="${ids.jerky}"] [data-verb="eat"]`).click();
    await expect.poll(() => page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'mushroom_jerky'))).toBe(1);
    // ▸ on the corpse: the boots it wears, to unequip there
    await page.locator('[data-hex="-1"]').click();
    await expect(page.locator(`.hc-rag-lrow[data-item="${ids.boots}"]`)).toHaveCount(0);
    await page.locator(`[data-toggle="${ids.corpse}"]`).click();
    await page.locator(`.hc-rag-lrow[data-item="${ids.boots}"]`).click();
    await expect(page.locator(`.hc-rag-card[data-side="b"] [data-act="unequip"][data-id="${ids.boots}"]`)).toBeVisible();
    // Item, then Item again: by name, then the other way
    // (Its things': the hex's cell itself is the first row, Maynard, 12-19)
    const first = () => page.locator('.hc-rag-lrow[data-side="b"][data-item]').first().getAttribute('data-item');
    await page.evaluate(() => lay('wooden_shield'));
    await page.locator('.hc-rag-lhead [data-sort="name"]').click();
    expect(await first()).toBe(String(ids.corpse));
    await page.locator('.hc-rag-lhead [data-sort="name"]').click();
    expect(+await first()).not.toBe(ids.corpse);
    // The shirt: Drop, in place of Unequip (Maynard, 12-15)
    await page.locator(`[data-box="${CHEST}"]`).click();
    await expect(page.locator(`[data-act="unequip"][data-id="${ids.shirt}"]`)).toHaveCount(0);
    await page.locator(`.hc-rag-card[data-side="a"] [data-act="dropTo"][data-id="${ids.shirt}"]`).click();
    await expect.poll(() => page.evaluate(id => !!hc.app.game.findItem(hc.app.game.groundAt(0, 0), id), ids.shirt)).toBe(true);
});

test('your list has all the piece carries (Maynard, 12-16: as the Inventory\'s), what\'s in each under it, opened; what\'s left of a kit, with nowhere to go, drops at its feet', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pack = give('small_backpack'),
            into = (holder, kind) => {
                const it = g.makeItem(kind);
                g.addItem(holder, it, true);
                return it;
            };
        g.equipAll(c);
        // (A canteen and a sack in the pack, a flask in the sack)
        const canteen = into(pack, 'canteen'), sack = into(pack, 'small_sack'), flask = into(sack, 'flask');
        // (Daggers, more than there's room for: what fits in the pack, two held, the rest
        // dropped, left there)
        const daggers = Array.from({length:30}, () => give('dagger'));
        g.settleCarried(c);
        const ground = g.groundAt(c.x, c.y)?.inventory.items ?? [];
        return {
            ids:[pack.id, canteen.id, sack.id, flask.id], loose:c.inventory.items.filter(x => !x.at).length,
            daggers:[daggers.filter(x => g.findItem(c, x.id)).length, ground.filter(x => x.kind === 'dagger' && x.left).length]
        };
    });
    expect(r.loose).toBe(0);
    expect(r.daggers[0] + r.daggers[1]).toBe(30);
    expect(r.daggers[1]).toBeGreaterThan(0);
    await page.keyboard.press('i');
    const rows = () => page.locator('.hc-rag-lrow[data-side="a"]').evaluateAll(els => els.map(el => +el.dataset.item));
    // (Shut, what's in the pack isn't shown; opened, it is, and what's in the sack, opened)
    expect((await rows()).filter(id => r.ids.includes(id))).toEqual([r.ids[0]]);
    await page.locator(`[data-toggle="${r.ids[0]}"]`).click();
    await page.locator(`[data-toggle="${r.ids[2]}"]`).click();
    expect((await rows()).filter(id => r.ids.includes(id))).toEqual(r.ids);
    // (And the daggers, held, in the pack and in the sack: all it carries)
    expect((await rows()).length).toBe(r.ids.length + r.daggers[0]);
});

test('Shift with ▸ / ▾ opens or closes what\'s in it too, all the way down (Maynard, 12-19)', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pack = give('small_backpack'),
            into = (holder, kind) => {
                const it = g.makeItem(kind);
                g.addItem(holder, it, true);
                return it;
            };
        g.equipAll(c);
        // (A sack in the pack, a pouch in the sack, a flask in the pouch)
        const sack = into(pack, 'small_sack'), pouch = into(sack, 'belt_pouch'), flask = into(pouch, 'flask');
        return {pack:pack.id, sack:sack.id, pouch:pouch.id, flask:flask.id};
    });
    await page.keyboard.press('i');
    const open = () => page.evaluate(ids => Object.fromEntries(['pack', 'sack', 'pouch', 'flask']
            .map(k => [k, !!hc.app.game.findItem(hc.app.game.getPlayerCore(), ids[k])?.item.expanded])), ids),
        toggle = id => page.locator(`[data-toggle="${id}"]`),
        shown = id => page.locator(`.hc-rag-lrow[data-side="a"][data-item="${id}"]`);
    await expect(toggle(ids.pack)).toHaveAttribute('title', /Shift/);
    // Shift opens it all; its rows shown
    await toggle(ids.pack).click({modifiers:['Shift']});
    expect(await open()).toEqual({pack:true, sack:true, pouch:true, flask:true});
    await expect(shown(ids.flask)).toBeVisible();
    // Shift on the sack closes it and what's in it; the pack stays open
    await toggle(ids.sack).click({modifiers:['Shift']});
    expect(await open()).toEqual({pack:true, sack:false, pouch:false, flask:false});
    await expect(shown(ids.pouch)).toHaveCount(0);
    // Without Shift, only the sack opens
    await toggle(ids.sack).click();
    expect(await open()).toEqual({pack:true, sack:true, pouch:false, flask:false});
    // Shift on the pack, open, closes it all
    await toggle(ids.pack).click({modifiers:['Shift']});
    expect(await open()).toEqual({pack:false, sack:false, pouch:false, flask:false});
    await expect(shown(ids.sack)).toHaveCount(0);
});

test('the hexes are drawn by the board\'s drawing, the camera over the piece, without its marks (Maynard, 12-19); which way each is, outside it; its tooltip what the status says of its cell', {tag:'@webgl'}, async ({page}) => {
    await setUp(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            [x, y] = g.neighbors(c.x, c.y)[0], chest = g.makeFixture(x, y, 'chest', () => 0, 'feature');
        chest.revealedAt = g.turn;
        g.gameMap.fixtures.set(g.key(x, y), chest);
        lay('arrow', 12);
    });
    await page.keyboard.press('i');
    const east = await page.evaluate(() => hc.app.game.neighbors(0, 0).findIndex(([x, y]) => x === 1 && y === 0));
    // (East, bare floor: the Inventory's pixel at its middle what the board's drawing
    // draws there on a canvas of its own, its cell's top in the middle; not the board's,
    // the selected piece's move tinted on it)
    const colors = () => page.evaluate(east => {
        const V = hc.view, cv = document.querySelector('.hc-rag-canvas'), r = cv.getBoundingClientRect(),
            b = document.querySelector(`[data-hex="${east}"]`).getBoundingClientRect(),
            px = (x, y, c) => [...c.getContext('2d').getImageData(Math.round(x), Math.round(y), 1, 1).data].slice(0, 3),
            own = document.createElement('canvas'), size = 60, g = hc.app.game,
            cells = [[0, 0], ...g.neighbors(0, 0)].map(([x, y]) => ({x, y})), [sx, sy] = V.cellCenter(1, 0);
        own.width = own.height = 400;
        const c = own.getContext('2d');
        c.translate(200 - V.W / 2, 200 - V.H / 2);
        V.renderCells(c, {x:0, y:0, cells, size, dpr:1});
        return [px((b.x + b.width / 2 - r.x) * cv.width / r.width, (b.y + b.height / 2 - r.y) * cv.height / r.height, cv),
            px(200 + size, 200, own), px(sx * V.dpr, sy * V.dpr, V.canvas), V.ctx === V.canvas.getContext('2d')];
    }, east);
    const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 12);
    await expect.poll(async () => {
        const [mine, own] = await colors();
        return near(mine, own);
    }).toBe(true);
    const [mine, , board, back] = await colors();
    expect(near(mine, board)).toBe(false);
    expect(back).toBe(true);
    // (Which way, its label outside it: none drawn on the piece's own)
    expect(await page.evaluate(() => document.querySelector('.hc-rag').model._snap.hexes.map(h => h.short)))
        .toEqual(['', ...[0, 1, 2, 3, 4, 5].map(dir => T('rag-dir-' + dir))]);
    // Its tooltip: what the status says with the pointer over the cell
    await page.locator(`[data-hex="${east}"]`).hover();
    const status = await page.evaluate(() => hc.statusText.statusAt(1, 0));
    expect(status).not.toBe('');
    await expect(page.locator('.hc-rag-tip')).toBeVisible();
    expect(await page.locator('.hc-rag-tip').evaluate(el => el.textContent)).toBe(status);
});

test('the doll\'s as big whatever\'s done, only the window changing it; the list on the right as high as the column (Maynard, 12-20: one, all you carry, then what\'s on the hex; were two areas, half each), scrolling under its headings', async ({page}) => {
    await setUp(page);
    const pack = await page.evaluate(() => {
        const it = give('small_backpack');
        hc.app.game.equipAll(hc.app.game.getPlayerCore());
        return it.id;
    });
    await page.keyboard.press('i');
    const size = () => page.evaluate(() => {
        const left = document.querySelector('.hc-rag-left'), cv = document.querySelector('.hc-rag-canvas'),
            right = document.querySelector('.hc-rag-right'),
            areas = [...right.querySelectorAll('.hc-rag-area')];
        return {
            sizes:[left.offsetWidth, cv.offsetWidth, cv.offsetHeight, right.offsetHeight, ...areas.map(a => a.offsetHeight)],
            count:areas.length, gap:right.offsetHeight - areas[0].offsetHeight,
            // (Its rows, under its headings: Maynard, 12-20, a grid's)
            scrolls:areas.map(a => a.querySelector('.hc-rag-scroll')).map(s => s.scrollHeight > s.clientHeight)
        };
    });
    const before = await size();
    expect(before.count).toBe(1);
    expect(before.gap).toBe(0);
    expect(before.scrolls).toEqual([false]);
    // (Forty things more in the pack, opened: it scrolls, the rest as it was)
    await page.evaluate(id => {
        const g = hc.app.game, c = g.getPlayerCore(), it = c.inventory.items.find(x => x.id === id);
        for (let i = 0; i < 40; i++) g.addItem(it, g.makeItem(i % 2 ? 'dagger' : 'flask'), true);
    }, pack);
    await page.locator(`[data-toggle="${pack}"]`).click();
    const after = await size();
    expect(after.sizes).toEqual(before.sizes);
    expect(after.scrolls).toEqual([true]);
    // (Scrolled, the headings of the list stay at its top, its rows scrolling under them,
    // not behind them: Maynard, 12-20, a grid's)
    const list = page.locator('.hc-rag-area'), rows = list.locator('.hc-rag-scroll');
    await list.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => rows.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    const [head, area, under] = await Promise.all([list.locator('.hc-rag-lhead').boundingBox(), list.boundingBox(), rows.boundingBox()]);
    expect(Math.abs(head.y - area.y)).toBeLessThan(1);
    expect(Math.abs(under.y - (head.y + head.height))).toBeLessThan(1);
});

test('after something\'s dropped, or let go of nowhere, Space still ends the turn, and nothing scrolls (Maynard, 12-23)', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), helm = lay('iron_helm');
        g.fixMaxHp?.(c, 50);
        give('small_backpack');
        g.equipAll(c);
        for (let i = 0; i < 30; i++) lay('dagger');
        return {helm:helm.id};
    });
    await page.keyboard.press('i');
    const state = () => page.evaluate(() => [hc.app.game.turn, document.activeElement.closest('.hc-rag') !== null,
            [...document.querySelectorAll('.hc-rag-scroll')].map(el => el.scrollTop)]),
        row = page.locator(`.hc-rag-lrow[data-item="${ids.helm}"] .label`);
    await row.scrollIntoViewIfNeeded();
    // (Let go of over no target: its own row)
    await dragTo(page, row, row);
    const first = await state();
    await page.keyboard.press(' ');
    const [turn, inside, tops] = await state();
    expect(turn).toBe(first[0] + 1);
    expect(inside).toBe(true);
    expect(tops).toEqual(first[2]);
    await dragTo(page, row, box(page, HEAD));
    expect(await page.evaluate(id => hc.app.game.wornItems(hc.app.game.getPlayerCore()).some(it => it.id === id), ids.helm)).toBe(true);
    const then = await state();
    expect(then[1]).toBe(true);
    await page.keyboard.press(' ');
    const last = await state();
    expect(last[0]).toBe(then[0] + 1);
    expect(last[2]).toEqual(then[2]);
});

test('the hexes are under the doll, scrolled to if the window\'s too short (Maynard, 12-16): dragged near the bottom, it scrolls, to drop on one', async ({page}) => {
    await setUp(page);
    // (Maynard, 12-18: the doll shorter, it fits 720 high)
    await page.setViewportSize({width:1280, height:600});
    const id = await page.evaluate(() => lay('dagger').id);
    await page.keyboard.press('i');
    const stage = page.locator('.hc-rag-stage'), east = page.locator('[data-hex="1"]');
    const at = () => stage.evaluate(el => [el.scrollTop, el.scrollHeight > el.clientHeight, el.getBoundingClientRect().bottom]);
    const [top0, scrolls, bottom] = await at();
    expect([top0, scrolls]).toEqual([0, true]);
    expect((await east.boundingBox()).y).toBeGreaterThan(bottom);
    // (From its row, to the canvas's bottom edge, held there till it's scrolled down)
    const row = await page.locator(`.hc-rag-lrow[data-item="${id}"]`).boundingBox(), sb = await stage.boundingBox();
    await page.mouse.move(row.x + 60, row.y + row.height / 2);
    await page.mouse.down();
    await page.mouse.move(row.x + 70, row.y + row.height / 2 + 10, {steps:3});
    await page.mouse.move(sb.x + sb.width / 2, sb.y + sb.height - 8, {steps:6});
    // (All the way down, where it stops)
    await expect.poll(() => stage.evaluate(el => el.scrollHeight - el.clientHeight - el.scrollTop), {timeout:5000}).toBeLessThan(1);
    const e = await east.boundingBox();
    expect(e.y + e.height / 2).toBeLessThan(sb.y + sb.height);
    await page.mouse.move(e.x + e.width / 2, e.y + e.height / 2, {steps:4});
    await page.mouse.up();
    await expect.poll(() => whereIs(page, id)).toEqual(['near:1', []]);
});

test('the Ragdoll draws each thing\'s icon, on its glyph, and before its name in its lists, with no Type column (Maynard, 12-16)', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const pack = give('small_backpack');
        hc.app.game.equipAll(hc.app.game.getPlayerCore());
        return {pack:pack.id, arrows:lay('arrow', 5).id};
    });
    await page.keyboard.press('i');
    const pack = page.locator(`.hc-rag-lrow[data-item="${ids.pack}"] .hc-item-icon`),
        row = page.locator(`.hc-rag-lrow[data-item="${ids.arrows}"] .hc-item-icon`);
    await expect(pack).toHaveAttribute('style', /icons\/backpack\.svg/);
    await expect(row).toHaveAttribute('style', /icons\/arrow\.svg/);
    await expect(row).toHaveAttribute('title', T('cat-ammo'));
    await expect(page.locator('.hc-rag-hd[data-sort="type"]')).toHaveCount(0);
});

test('the doll\'s parts are tight round their boxes, not named (Maynard, 12-18): 4 px each side and over them, their names under them; every box named, a part\'s only one for the part; what floats by it is at its left edge', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('i');
    const r = await page.evaluate(() => {
        const lay = document.querySelector('.hc-rag').model._lay, rects = [...lay.rects.values()];
        // (Boxes 36 px, 2 apart; the doll at the canvas's edges, Maynard, 12-20: was 4 px in)
        return {
            loose:lay.regions.filter(x => x.w !== 8 + x.list.length * 36 + (x.list.length - 1) * 2).map(x => x.label),
            inset:lay.regions.every(x => x.inset === 4 && lay.rects.get(x.list[0].ref).y === x.y + 4),
            unnamed:rects.filter(b => !b.tag).map(b => b.ref),
            singles:lay.regions.filter(x => x.list.length === 1).map(x => lay.rects.get(x.list[0].ref).tag).sort(),
            floating:lay.regions.find(x => x.path === 'doll').x,
            width:lay.w
        };
    });
    expect(r).toEqual({
        // (Maynard, 12-18: no belt, the hands' row as wide as the canvas is at least)
        loose:[], inset:true, unnamed:[], floating:0, width:368,
        singles:['floating', 'waist', ...['arm', 'leg'].flatMap(part => [0, 1].map(side => T('rag-part-' + side, part)))].sort()
    });
});

// The Inventory itself (see I's test)
const dialog = page => page.evaluate(() => {
    const v = document.querySelector('.hc-rag').model;
    return {selA:v._selA, selB:v._selB};
});

test('a box and the row of what\'s in it are one selection (Maynard, 12-16): what it\'s in lit up, fainter, its row and box; what\'s in it, open, a little; clicked on the doll, shown in the list, opened; again, closed (Maynard, 12-19); an empty box clicked, Equip here…', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pack = give('small_backpack'), belt = give('leather_belt'),
            quiver = give('quiver'), sword = give('long_sword'),
            into = (holder, kind, n = 1) => {
                const it = g.makeItem(kind, n);
                g.addItem(holder, it, true);
                return it;
            };
        g.equipAll(c);
        g.playerEquipAt(c, quiver.id, 'item:' + belt.id + '|hang.*|0');
        const sack = into(pack, 'small_sack'), arrows = into(sack, 'arrow', 20), darts = into(quiver, 'dart', 6);
        // (Enough in the pack, open, to scroll the list; room for the quiver too)
        for (let i = 0; i < 8; i++) into(pack, 'dagger');
        return {pack:pack.id, belt:belt.id, quiver:quiver.id, sword:sword.id, sack:sack.id, arrows:arrows.id, darts:darts.id,
            packAt:pack.at[0], beltAt:belt.at[0], quiverAt:quiver.at[0]};
    });
    // (A short window, the list too: Maynard, 12-20, one list, as high as the column)
    await page.setViewportSize({width:1280, height:480});
    await page.keyboard.press('i');
    const row = id => page.locator(`.hc-rag-lrow[data-side="a"][data-item="${id}"]`),
        lit = async () => ({
            rows:await page.locator('.hc-rag-lrow[data-side="a"]:is(.sel, .up, .in)')
                .evaluateAll(els => els.map(el => [+el.dataset.item, el.className.match(/\b(sel|up|in)\b/)[1]])),
            boxes:await page.locator('.hc-rag-hit:is(.sel, .up)')
                .evaluateAll(els => els.map(el => [el.dataset.box, el.className.match(/\b(sel|up)\b/)[1]]))
        }),
        // (What's selected, opened under its row: Maynard, 12-19)
        card = page.locator('.hc-rag-card[data-side="a"]');
    // At first, what the main hand holds: its box, its row
    expect(await lit()).toEqual({rows:[[ids.sword, 'sel']], boxes:[[R_HAND, 'sel']]});
    await expect(row(ids.sword)).toHaveAttribute('aria-current', 'true');
    // The arrows, in the sack in the pack: what they're in lit up, fainter (the pack's box too)
    await page.locator(`[data-toggle="${ids.pack}"]`).click();
    await page.locator(`[data-toggle="${ids.sack}"]`).click();
    await row(ids.arrows).click();
    await expect(card).toHaveAttribute('data-card', String(ids.arrows));
    await expect(page.locator(`.hc-rag-lrow[data-item="${ids.arrows}"] + .hc-rag-card`)).toHaveCount(1);
    expect(await lit()).toEqual({rows:[[ids.pack, 'up'], [ids.sack, 'up'], [ids.arrows, 'sel']], boxes:[[ids.packAt, 'up']]});
    // The sack, open: what's in it a little
    await row(ids.sack).click();
    expect((await lit()).rows).toEqual([[ids.pack, 'up'], [ids.sack, 'sel'], [ids.arrows, 'in']]);
    // The list at its top, the belt shut, under what's in the pack: the quiver clicked on the
    // doll, the belt it's on is opened, and it, and scrolled to (the rest as they were)
    const list = page.locator('.hc-rag-area'), scroller = list.locator('.hc-rag-scroll');
    await scroller.evaluate(el => {
        el.scrollTop = 0;
    });
    await expect(row(ids.quiver)).toHaveCount(0);
    await box(page, ids.quiverAt).click();
    expect(await scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect(card).toHaveAttribute('data-card', String(ids.quiver));
    await expect(page.locator(`[data-toggle="${ids.belt}"]`)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(`[data-toggle="${ids.quiver}"]`)).toHaveAttribute('aria-expanded', 'true');
    expect(await lit()).toEqual({
        rows:[[ids.belt, 'up'], [ids.quiver, 'sel'], [ids.darts, 'in']],
        boxes:[[ids.beltAt, 'up'], [ids.quiverAt, 'sel']]
    });
    const [q, d, a, head] = await Promise.all([row(ids.quiver).boundingBox(), row(ids.darts).boundingBox(), list.boundingBox(),
        list.locator('.hc-rag-lhead').boundingBox()]);
    expect(q.y).toBeGreaterThanOrEqual(head.y + head.height - 1);
    expect(d.y + d.height).toBeLessThanOrEqual(a.y + a.height + 1);
    // Its row clicked again, it's closed, nothing selected (Maynard, 12-19), the row where it
    // was; its box clicked, opened again
    await row(ids.quiver).click();
    await expect(card).toHaveCount(0);
    expect(await lit()).toEqual({rows:[], boxes:[]});
    await box(page, ids.quiverAt).click();
    await expect(card).toHaveAttribute('data-card', String(ids.quiver));
    // Unequipped (its card's button), it's still selected, wherever it's gone
    await page.locator(`.hc-rag-card[data-side="a"] [data-act="unequip"][data-id="${ids.quiver}"]`).click();
    await expect.poll(() => whereIs(page, ids.quiver).then(w => w[1])).toEqual([]);
    expect((await dialog(page)).selA.item).toBe(ids.quiver);
    // An empty box, clicked: Hold here… at once (Maynard, 12-19: was its card's, and Fits
    // here before that), what could go there under Action, its tip saying so; one chosen,
    // it's held there
    await box(page, L_HAND).hover();
    await expect(page.locator('.hc-rag-tip')).toHaveText('Left hand (holding): ' + T('rag-empty') + ' — ' +
        T('tip-verb-put-tgt-slot-hold', 'left hand'));
    await box(page, L_HAND).click();
    await expect(said(page)).toContainText('Hold [something] in your left hand.');
    expect((await dialog(page)).selA.item).toBe(ids.quiver);
    const dagger = +await page.locator('.hc-rag-lrow[data-side="a"]', {hasText:'dagger'}).first().getAttribute('data-item');
    await expect(endBtn(page, dagger)).toHaveText(T('btn-end-put-equip'));
    await endBtn(page, dagger).hover();
    await expect(said(page)).toContainText('Equip the dagger in your small backpack in your left hand.');
    await endBtn(page, dagger).click();
    await sayClosed(page);
    await expect.poll(() => whereIs(page, dagger)).toEqual(['piece', [L_HAND]]);
});

test('what\'s on the hex selected: the first thing selected, at once, opened in its row (Maynard, 12-16; 12-19); a row clicked, it; taken, the next; a row clicked under one that\'s open stays under the pointer', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        give('small_backpack');
        hc.app.game.equipAll(hc.app.game.getPlayerCore());
        return {dagger:lay('dagger').id, helm:lay('iron_helm').id};
    });
    await page.keyboard.press('i');
    const card = page.locator('.hc-rag-card[data-side="b"]'),
        sel = () => page.locator('.hc-rag-lrow.sel[data-side="b"]').evaluateAll(els => els.map(el => +el.dataset.item));
    await expect(card).toHaveAttribute('data-card', String(ids.dagger));
    expect(await sel()).toEqual([ids.dagger]);
    await page.locator(`.hc-rag-lrow[data-side="b"][data-item="${ids.helm}"]`).click();
    await expect(card).toHaveAttribute('data-card', String(ids.helm));
    expect(await sel()).toEqual([ids.helm]);
    // (Your selection, as it was)
    const before = (await dialog(page)).selA;
    await page.locator(`.hc-rag-card[data-side="b"] [data-act="take"][data-id="${ids.helm}"]`).click();
    await expect.poll(() => whereIs(page, ids.helm).then(w => w[0])).not.toBe('ground');
    await expect(card).toHaveAttribute('data-card', String(ids.dagger));
    expect((await dialog(page)).selA).toEqual(before);
    // Another hex, with nothing on it: its cell itself selected (Maynard, 12-19: its
    // ground, to pour onto)
    await page.locator('[data-hex="2"]').click();
    await expect(card).toHaveAttribute('data-card-cell', 'cell:0,1');
    expect((await dialog(page)).selB).toEqual({cell:'cell:0,1'});
    // A row focused: Enter selects it, as a click does
    const shield = await page.evaluate(() => lay('wooden_shield').id);
    await page.locator('[data-hex="-1"]').click();
    await expect(card).toHaveAttribute('data-card', String(ids.dagger));
    await page.locator(`.hc-rag-lrow[data-side="b"][data-item="${shield}"]`).focus();
    await page.keyboard.press('Enter');
    await expect(card).toHaveAttribute('data-card', String(shield));
    // (Only that: Maynard, 12-19, it had closed the sheet too)
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // A row clicked under one that's open: kept where it was, under the pointer, as that one
    // closes (Maynard, 12-19), the list scrolled up as far
    await page.evaluate(() => {
        for (let i = 0; i < 30; i++) lay('dagger');
    });
    await page.locator('[data-hex="-1"]').click();
    const area = page.locator('.hc-rag-area .hc-rag-scroll'), rows = area.locator('.hc-rag-lrow[data-side="b"][data-item]');
    await rows.nth(2).click();
    await area.evaluate(el => {
        el.scrollTop = 150;
    });
    const y = (await rows.nth(12).boundingBox()).y, top = await area.evaluate(el => el.scrollTop);
    await rows.nth(12).click();
    await expect(card).toHaveAttribute('data-card', await rows.nth(12).getAttribute('data-item'));
    expect((await rows.nth(12).boundingBox()).y).toBeCloseTo(y, 0);
    expect(await area.evaluate(el => el.scrollTop)).toBeLessThan(top - 20);
});

test('each hex says what\'s there (Maynard, 12-16): a building\'s wall, too high to climb onto, a wall; a font, what\'s to drink there; a shut door, in the way; rock too high to reach, out of reach', async ({page}) => {
    await setUp(page);
    const dirs = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), around = g.neighbors(c.x, c.y),
            dirOf = (dx, dy) => around.findIndex(([x, y]) => x === c.x + dx && y === c.y + dy),
            raise = (dir, solid) => {
                const [x, y] = around[dir];
                g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:25, solid}));
            },
            out = {ne:dirOf(1, -1), e:dirOf(1, 0), sw:dirOf(-1, 1), nw:dirOf(0, -1)};
        raise(out.ne, 'town_wall');
        raise(out.e, 'stone_wall');
        return {...out, sw:around[out.sw], nw:around[out.nw], swDir:out.sw, nwDir:out.nw};
    });
    await putFixture(page, ...dirs.sw, 'font');
    await putFixture(page, ...dirs.nw, 'town_door');
    await page.keyboard.press('i');
    const hexes = await page.evaluate(() => {
        const v = document.querySelector('.hc-rag').model;
        return Object.fromEntries(v._snap.hexes.map(h => [h.dir, {wall:h.wall, blocked:h.blocked, reach:h.reach, source:h.source}]));
    });
    expect(hexes[dirs.ne]).toEqual({wall:true, blocked:null, reach:false, source:false});
    expect(hexes[dirs.e]).toEqual({wall:false, blocked:null, reach:false, source:false});
    expect(hexes[dirs.swDir]).toEqual({wall:false, blocked:null, reach:true, source:true});
    expect(hexes[dirs.nwDir]).toEqual({wall:false, blocked:'Door', reach:false, source:false});
    // (What each says, selected: the hex's rows, after yours: Maynard, 12-20, one list)
    const area = page.locator('.hc-rag-scroll > [data-side="b"]'), hex = dir => page.locator(`[data-hex="${dir}"]`).click();
    await hex(dirs.ne);
    await expect(area).toHaveText([T('rag-hex-wall')]);
    await hex(dirs.e);
    await expect(area).toHaveText([T('rag-hex-out')]);
    await hex(dirs.nwDir);
    // (And the door itself, a row, to Use: Maynard, 12-19, see use.spec)
    await expect(area.locator('.hc-rag-note')).toHaveText(T('rag-hex-blocked', 'Door'));
    await expect(page.locator('.hc-rag-lrow.use.sel[data-side="b"]')).toHaveText('Door (north-west) · shut');
    // (The font: a row, named for it and which way it is (Maynard, 12-20: no title over it),
    // selected, with Drink on its card: Maynard, 12-19; then its ground's, Maynard, 12-22;
    // nothing being put there, nothing said to be)
    await hex(dirs.swDir);
    await expect(area.locator('h3')).toHaveCount(0);
    await expect(page.locator('.hc-rag-lrow[data-side="b"]')).toHaveCount(2);
    await expect(page.locator('.hc-rag-lrow.cell[data-side="b"]')).toContainText(T('inv-ground-name'));
    await expect(page.locator('.hc-rag-lrow.use.sel[data-side="b"]')).toContainText(T('inv-fixture-near', 'Font', T('dir-' + dirs.swDir)));
    await expect(page.locator('.hc-rag-card[data-side="b"] [data-act="verb"][data-verb="drink"]')).toHaveCount(1);
    await expect(area.getByText(T('inv-nothing'), {exact:true})).toHaveCount(0);
});

test('your list (Maynard, 12-16; 12-19, no Carrying over it): what\'s dropped on it taken, or from a shop, bought; what\'s being put could end there, its totals\' Action (Maynard, 12-20: at its foot, were its headings)', async ({page}) => {
    await setUp(page);
    await putFixture(page, 1, 0, 'store_counter');
    const ids = await page.evaluate(() => {
        const g = hc.app.game, shop = g.fixtureAt(1, 0), dagger = g.makeItem('dagger'), arrows = g.makeItem('arrow', 12);
        shop.inventory.items = [dagger, arrows];
        // (Somewhere to put what's taken, and bought: its hands full, with the gold and the club)
        const pack = give('small_backpack');
        g.equipAll(g.getPlayerCore());
        g.setGold(50);
        return {dagger:dagger.id, arrows:arrows.id, pack:pack.id, club:lay('club').id, east:g.neighbors(0, 0).findIndex(([x, y]) => x === 1 && y === 0),
            price:g.tradePrice(g.getPlayerCore(), dagger, 1, 'buy')};
    });
    await page.keyboard.press('i');
    // (No title over it, no Take…: Maynard, 12-19)
    await expect(page.locator('.hc-rag-scroll > [data-side="a"] h3')).toHaveCount(0);
    await expect(page.locator('.hc-rag-scroll > [data-side="a"] [data-verb="put"][data-role="tgt"]')).toHaveCount(0);
    // (Its totals, at its foot: not a row, a container's taking it in)
    const list = page.locator('.hc-rag-list'), head = page.locator('.hc-rag-ltot[data-side="a"]'),
        row = (area, id) => page.locator(`.hc-rag-lrow[data-side="${area === 'items' ? 'a' : 'b'}"][data-item="${id}"]`),
        targets = () => page.evaluate(() => {
            const v = document.querySelector('.hc-rag').model;
            return [...v._fb?.keys() ?? []];
        });
    // The club, on the ground here (selected): Put…, and its totals' Action, Take (Maynard,
    // 12-19: where Carrying's was), taken; dropped back on the ground; then its row onto your
    // list, taken
    await expect(page.locator(`.hc-rag-card[data-side="b"][data-card="${ids.club}"]`)).toBeVisible();
    await putBtn(page, ids.club).click();
    await expect(head.locator('.act')).toHaveText(T('btn-end-put-take'));
    await expect(head.locator('.act [data-end="holder:piece"]')).toHaveCount(1);
    await head.locator('[data-end="holder:piece"]').click();
    const carries = kind => page.evaluate(kind => hc.app.game.countOf(hc.app.game.getPlayerCore(), kind), kind);
    await expect.poll(() => carries('club')).toBe(1);
    await sayClosed(page);
    await expect(head.locator('.act')).toHaveText('');
    await page.evaluate(id => hc.app.game.playerDrop(hc.app.game.getPlayerCore(), id), ids.club);
    await expect.poll(() => carries('club')).toBe(0);
    await page.locator('[data-hex="-1"]').click();
    await dragTo(page, row('hex-items', ids.club), head, {hold:true});
    await expect(list).not.toHaveClass(/fb-/);
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-to-take', 'club'));
    await page.mouse.up();
    await expect.poll(() => carries('club')).toBe(1);
    // The store's dagger, east: your list takes it, bought (Maynard, 12-16: dragged, a
    // shop's stock is bought); a row of its too
    await page.locator(`[data-hex="${ids.east}"]`).click();
    await expect(page.locator(`.hc-rag-card[data-side="b"][data-card="${ids.dagger}"]`)).toBeVisible();
    await dragTo(page, row('hex-items', ids.dagger), head, {hold:true});
    // (Or a box: bought and equipped, see below; nowhere else)
    expect((await targets()).filter(k => !k.startsWith('slot:'))).toEqual(['holder:piece']);
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-to-buy', 'dagger', ids.price));
    await page.mouse.up();
    await expect.poll(() => carries('dagger')).toBe(1);
    expect(await carries('gold_coin')).toBeLessThan(50);
    // A stack, its row, onto the pack's row (no target for it: Carrying round it is): how
    // many?, in the sentence (Maynard, 12-19), what it costs said as it's changed
    await dragTo(page, page.locator(`.hc-rag-lrow[data-side="b"][data-item="${ids.arrows}"]`),
        page.locator(`.hc-rag-lrow[data-side="a"][data-item="${ids.pack}"]`));
    await expect.poll(() => saidText(page)).toMatch(/^Buy 12 of the arrows in the general store east of you for \d+ gold\./);
    await page.locator('[data-say="ml"]').fill('3');
    const price3 = await page.evaluate(id => {
        const g = hc.app.game;
        return g.tradePrice(g.getPlayerCore(), g.fixtureAt(1, 0).inventory.items.find(i => i.id === id), 3, 'buy');
    }, ids.arrows);
    await expect.poll(() => saidText(page)).toContain(`Buy 3 of the arrows in the general store east of you for ${price3} gold.`);
    await page.locator('[data-say="do"]').click();
    await expect.poll(() => carries('arrow')).toBe(3);
    await sayClosed(page);
    // Yours (in the pack), its row, onto the hex west: dropped there
    await pick(page, ids.club);
    const west = await page.evaluate(() => hc.app.game.neighbors(0, 0).findIndex(([x, y]) => x === -1 && y === 0));
    await dragTo(page, row('items', ids.club), page.locator(`[data-hex="${west}"]`));
    await expect.poll(() => whereIs(page, ids.club)).toEqual(['near:' + west, []]);
});

test('a shop\'s thing dropped on a box is bought and equipped there (Maynard, 12-16), how many of a stack asked; what\'s worn or held, dropped on Carrying, is put away', async ({page}) => {
    await setUp(page);
    await putFixture(page, 1, 0, 'store_counter');
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), shop = g.fixtureAt(1, 0),
            helm = g.makeItem('iron_helm'), arrows = g.makeItem('arrow', 12), pack = give('small_backpack'), sword = give('long_sword');
        shop.inventory.items = [helm, arrows];
        g.equipAll(c);
        g.setGold(200);
        return {helm:helm.id, arrows:arrows.id, pack:pack.id, sword:sword.id, east:g.neighbors(0, 0).findIndex(([x, y]) => x === 1 && y === 0),
            price:g.tradePrice(c, helm, 1, 'buy'), cost:hc.formatAp(g.takeCost(c) + g.equipCostOf(c, helm)),
            gold:g.countOf(c, 'gold_coin'), swordAt:[...sword.at]};
    });
    await page.keyboard.press('i');
    await page.locator(`[data-hex="${ids.east}"]`).click();
    await pick(page, ids.helm);
    await expect(page.locator(`.hc-rag-card[data-side="b"][data-card="${ids.helm}"]`)).toBeVisible();
    // The helm, by its row, onto the head: bought and worn, for a take and its equip
    await dragTo(page, page.locator(`.hc-rag-lrow[data-side="b"][data-item="${ids.helm}"]`), box(page, HEAD), {hold:true});
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-to-buy-equip', 'iron helm', 'head', ids.price));
    await expect(page.locator('.hc-rag-tip')).toContainText(ids.cost);
    await page.mouse.up();
    await expect.poll(() => whereIs(page, ids.helm)).toEqual(['piece', [HEAD]]);
    const carries = kind => page.evaluate(kind => hc.app.game.countOf(hc.app.game.getPlayerCore(), kind), kind);
    expect(await carries('gold_coin')).toBe(ids.gold - ids.price);
    // The arrows' row onto the free hand: how many?, held there
    const free = ids.swordAt[0] === R_HAND ? L_HAND : R_HAND;
    await dragTo(page, page.locator(`.hc-rag-lrow[data-side="b"][data-item="${ids.arrows}"]`), box(page, free));
    await expect.poll(() => saidText(page)).toMatch(/^Buy 12 of the arrows in the general store east of you for \d+ gold, and hold it in your (right|left) hand\./);
    await page.locator('[data-say="ml"]').fill('3');
    await page.locator('[data-say="do"]').click();
    await expect.poll(() => carries('arrow')).toBe(3);
    await sayClosed(page);
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().inventory.items
        .filter(i => i.kind === 'arrow').map(i => [i.count, [...i.at ?? []], !!i.held]))).toEqual([[3, [free], true]]);
    // The sword's row onto Carrying (its head): put away, into the pack; the pack's row
    // inside it isn't put away, being worn: but what's in the pack, dragged, has no Carrying
    const head = page.locator('.hc-rag-ltot[data-side="a"]');
    await dragTo(page, page.locator(`.hc-rag-lrow[data-side="a"][data-item="${ids.sword}"]`), head, {hold:true});
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-to-unequip', 'long sword'));
    await page.mouse.up();
    await expect.poll(() => whereIs(page, ids.sword)).toEqual([ids.pack, []]);
    await pick(page, ids.sword);
    await dragTo(page, page.locator(`.hc-rag-lrow[data-side="a"][data-item="${ids.sword}"]`), head, {hold:true});
    const keys = await page.evaluate(() => {
        const v = document.querySelector('.hc-rag').model;
        return [...v._fb?.keys() ?? []];
    });
    expect(keys).not.toContain('holder:piece');
    await page.mouse.up();
});

test('one list (Maynard, 12-20): your rows, what you carry in all at their foot, then the hex\'s, its ground\'s row "Ground (east)" a container\'s, what lies there under it, its own in all at its foot; a hex selected, its ground opened and shown', async ({page}) => {
    await setUp(page);
    await putFixture(page, 1, 0, 'store_counter');
    const ids = await page.evaluate(() => {
        const g = hc.app.game, shop = g.fixtureAt(1, 0), pack = give('small_backpack'), club = g.makeItem('club');
        g.equipAll(g.getPlayerCore());
        for (let i = 0; i < 10; i++) g.addItem(pack, g.makeItem('dagger'), true);
        shop.inventory.items = [g.makeItem('arrow', 12)];
        g.addItem(g.groundAt(1, 0, true), club, true);
        return {pack:pack.id, club:club.id, east:g.neighbors(0, 0).findIndex(([x, y]) => x === 1 && y === 0)};
    });
    // (A short window: the list scrolls)
    await page.setViewportSize({width:1280, height:520});
    await page.keyboard.press('i');
    await page.locator(`[data-toggle="${ids.pack}"]`).click();
    const scroller = page.locator('.hc-rag-scroll'),
        ground = page.locator('.hc-rag-lrow.cell[data-side="b"]'),
        club = page.locator(`.hc-rag-lrow[data-item="${ids.club}"]`),
        // (What's in the list, in order, a word for each run of rows)
        kinds = () => scroller.locator('> *').evaluateAll(els => els.map(el =>
            el.classList.contains('hc-rag-ltot') ? 'total:' + el.dataset.side : el.classList.contains('cell') ? 'ground' :
                el.querySelector('.hc-rag-sech') ? 'title' : el.classList.contains('hc-rag-lrow') ? 'row:' + el.dataset.side : null)
            .filter((k, i, all) => k && k !== all[i - 1])),
        shown = async el => {
            const [a, r] = await Promise.all([scroller.boundingBox(), el.boundingBox()]);
            return r.y >= a.y - 1 && r.y + r.height <= a.y + a.height + 1;
        };
    // East, selected, from the top: its ground opened and shown, what lies there under its row
    // (the club, selected), the store after it
    await scroller.evaluate(el => {
        el.scrollTop = 0;
    });
    await page.locator(`[data-hex="${ids.east}"]`).click();
    expect(await kinds()).toEqual(['row:a', 'total:a', 'ground', 'row:b', 'total:b', 'title', 'row:b']);
    await expect(ground.locator('.label')).toHaveText(T('inv-fixture-near', T('inv-ground-name'), T('dir-' + ids.east)));
    await expect(ground.locator('[data-toggle]')).toHaveAttribute('aria-expanded', 'true');
    await expect(page.getByText(T('inv-fixture-near', T('inv-ground'), T('dir-' + ids.east)), {exact:true})).toHaveCount(0);
    expect(await scroller.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await shown(ground)).toBe(true);
    await expect(club).toHaveClass(/\bsel\b/);
    expect(await club.locator('.hc-rag-indent').evaluate(el => el.offsetWidth)).toBe(16);
    // (The headings at the top: what you carry in all at your rows' foot, its Action there)
    await expect(page.locator('.hc-rag-lhead .hc-rag-hd.name')).toHaveText(T('inv-col-name'));
    await expect(page.locator('.hc-rag-ltot[data-side="a"] .name')).toContainText(T('rag-total'));
    // ▸: shut, what lies there and its total gone; Left, from the club, its row; Right, opened
    await ground.locator('[data-toggle]').click();
    expect(await kinds()).toEqual(['row:a', 'total:a', 'ground', 'title', 'row:b']);
    await ground.locator('[data-toggle]').click();
    await club.click();
    await club.click();
    await club.focus();
    await page.keyboard.press('ArrowLeft');
    await expect(ground).toHaveClass(/\bsel\b/);
    await page.keyboard.press('ArrowLeft');
    await expect(ground.locator('[data-toggle]')).toHaveAttribute('aria-expanded', 'false');
    await page.keyboard.press('ArrowRight');
    await expect(ground.locator('[data-toggle]')).toHaveAttribute('aria-expanded', 'true');
    // Shut, and scrolled away: the hex selected again, opened again, and shown
    await ground.locator('[data-toggle]').click();
    await scroller.evaluate(el => {
        el.scrollTop = 0;
    });
    await page.locator(`[data-hex="${ids.east}"]`).click();
    await expect(ground.locator('[data-toggle]')).toHaveAttribute('aria-expanded', 'true');
    expect(await shown(ground)).toBe(true);
});

test('a stack dragged onto another of its kind joins it (Maynard, 12-20), as many as it has room for; or Put… with it, its Action Add to; not one that\'s full, nor one it doesn\'t stack with', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), quiver = give('quiver'), make = (kind, n) => g.makeItem(kind, n);
        g.equipAll(c);
        const mine = make('arrow', 12), loose = make('arrow', 5), named = lay('arrow', 4), east = make('arrow', 6);
        g.addItem(quiver, mine, true);
        // (Two of a kind side by side in the quiver: 5 arrows apart from the 12)
        quiver.inventory.items.push(loose);
        named.name = 'Lucky arrows';
        // (Left there: not collected, see Collect.js)
        g.addItem(g.groundAt(1, 0, true), east, true);
        east.left = true;
        return {quiver:quiver.id, mine:mine.id, loose:loose.id, named:named.id, east:east.id,
            dir:g.neighbors(0, 0).findIndex(([x, y]) => x === 1 && y === 0)};
    });
    await page.keyboard.press('i');
    await page.locator(`[data-toggle="${ids.quiver}"]`).click();
    const row = id => page.locator(`.hc-rag-lrow[data-item="${id}"]`),
        count = id => page.evaluate(id => hc.app.game.reachItem(hc.app.game.getPlayerCore(), id)?.item.count ?? 0, id),
        tip = page.locator('.hc-rag-tip');
    // The 5 onto the 12, in the same quiver: one stack of 17 (Shift as it's dropped: all of
    // it, not asked how many)
    await dragTo(page, row(ids.loose), row(ids.mine), {hold:true});
    await expect(tip).toContainText(T('rag-to-stack', '5 arrows', 'the arrows in your quiver'));
    await page.keyboard.down('Shift');
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect.poll(() => count(ids.mine)).toBe(17);
    expect(await count(ids.loose)).toBe(0);
    // The named ones, on the ground: they don't stack with them, said so
    await dragTo(page, row(ids.named), row(ids.mine), {hold:true});
    await expect(tip).toContainText(T('inv-why-unlike'));
    await page.mouse.up();
    expect(await count(ids.mine)).toBe(17);
    // The 6 east of you, Put… with them: Add to, on their row (no other row of arrows: not
    // the named ones); as many as fit, 3 of the 6 (a stack's 20), Shift, at once
    await page.locator(`[data-hex="${ids.dir}"]`).click();
    await pick(page, ids.east);
    await putBtn(page, ids.east).click();
    await expect(endBtn(page, ids.mine)).toHaveText(T('btn-end-put-stack'));
    await expect(endBtn(page, ids.named)).toHaveCount(0);
    // (Done opening: the list under the sentence moves down as it does)
    await expect(page.locator('.hc-rag.sliding')).toHaveCount(0);
    await endBtn(page, ids.mine).hover();
    await expect(said(page)).toContainText(T('say-put-stack').replace('{amt}', T('say-count', 3) + ' ')
        .replace('{src}', 'the arrows on the ground east of you').replace('{tgt}', 'the arrows in your quiver'));
    await endBtn(page, ids.mine).click({modifiers:['Shift']});
    await expect.poll(() => count(ids.mine)).toBe(20);
    expect(await count(ids.east)).toBe(3);
    // (Full: no more go there, said so)
    await sayClosed(page);
    await dragTo(page, row(ids.east), row(ids.mine), {hold:true});
    await expect(tip).toContainText(T('inv-why-stacked'));
    await page.mouse.up();
    expect(await count(ids.east)).toBe(3);
    // Room again (10), and 2 more on the ground here: the quiver's arrows' card, Add to…
    // (Maynard, 12-20), what could join them under Action, Add (not the named ones); the 3
    // east, how many asked, all of them done
    const here = await page.evaluate(id => {
        hc.app.game.reachItem(hc.app.game.getPlayerCore(), id).item.count = 10;
        const it = lay('arrow', 2);
        it.left = true; // (not collected: see Collect.js)
        return it.id;
    }, ids.mine);
    await page.locator(`[data-hex="${ids.dir}"]`).click();
    await pick(page, ids.mine);
    const addTo = page.locator(`.hc-rag-card[data-card="${ids.mine}"] [data-verb="put"][data-role="tgt"]`);
    await expect(addTo).toHaveText(T('btn-verb-put-tgt-stack'));
    await addTo.click();
    await expect(said(page)).toContainText(T('say-put-stack').replace('{amt}', '').replace('{src}', '[' + T('say-something') + ']')
        .replace('{tgt}', 'the arrows in your quiver'));
    await expect(endBtn(page, ids.east)).toHaveText(T('btn-end-put-stack-src'));
    await expect(endBtn(page, ids.named)).toHaveCount(0);
    await expect(endBtn(page, ids.mine)).toHaveCount(0);
    await endBtn(page, ids.east).click();
    await expect.poll(() => saidText(page)).toContain(T('say-put-stack').replace('{amt}', T('say-count', 3) + ' ')
        .replace('{src}', 'the arrows on the ground east of you').replace('{tgt}', 'the arrows in your quiver'));
    await page.locator('[data-say="do"]').click();
    await expect.poll(() => count(ids.mine)).toBe(13);
    expect(await count(ids.east)).toBe(0);
    expect(await count(here)).toBe(2);
});

test('Shift, as one thing is dropped on a box with a container, equips it there in its place (Maynard, 12-16), the tip saying so as Shift is pressed; without it, it goes in; a stack with Shift goes in, all of it', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), small = give('small_backpack'), quiver = give('quiver');
        g.equipAll(c);
        return {small:small.id, quiver:quiver.id, quiverAt:[...quiver.at][0], big:lay('backpack').id, arrows:lay('arrow', 12).id};
    });
    await page.keyboard.press('i');
    const PACK = 'doll/chest/back|back.pack|0', row = id => page.locator(`.hc-rag-lrow[data-side="b"][data-item="${id}"]`),
        tip = page.locator('.hc-rag-tip');
    // Over the small backpack's box: into it, Shift saying it'd go there in its place; pressed, the tip says so
    await dragTo(page, row(ids.big), box(page, PACK), {hold:true});
    await expect(tip).toContainText(T('rag-shift-replace', 'small backpack'));
    await page.keyboard.down('Shift');
    await expect(tip).toContainText(T('rag-to-equip', 'backpack', 'back'));
    await expect(tip).not.toContainText(T('rag-shift-replace', 'small backpack'));
    await page.keyboard.up('Shift');
    await expect(tip).toContainText(T('rag-shift-replace', 'small backpack'));
    // Dropped with Shift: worn there, the small one off it
    await page.keyboard.down('Shift');
    await page.mouse.up();
    await page.keyboard.up('Shift');
    await expect.poll(() => whereIs(page, ids.big)).toEqual(['piece', [PACK]]);
    expect((await whereIs(page, ids.small))[1]).not.toContain(PACK);
    // A stack with Shift, onto the quiver's box: all of it into the quiver, which stays worn
    await dragTo(page, row(ids.arrows), box(page, ids.quiverAt), {shift:true});
    await expect.poll(() => whereIs(page, ids.arrows).then(w => w?.[0])).toBe(ids.quiver);
    expect(await page.evaluate(id => hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item.count, ids.arrows)).toBe(12);
    expect((await whereIs(page, ids.quiver))[1]).toEqual([ids.quiverAt]);
});

test('what\'s selected, opened in its row (Maynard, 12-19): its buttons, then what it\'s like, then what it holds and its durability, whatever that is; not its name, where, weight or volume, its row\'s', async ({page}) => {
    await setUp(page);
    const [worn, whole, canteen, hits] = await page.evaluate(() => {
        const g = hc.app.game, sword = give('long_sword'), dagger = give('dagger'), canteen = give('canteen');
        g.addItem(canteen, g.makeItem('water', 900), true);
        sword.durability = 80;
        return [sword.id, dagger.id, canteen.id, [sword, dagger].map(it => Object.entries(g.itemKind(it).equip.damage).map(([type, [lo, hi]]) => `${lo}–${hi} ${hc.Damage.namesOf(type).name}`).join(', '))];
    });
    await page.keyboard.press('i');
    await pick(page, worn);
    // (What's in it: Maynard, 12-20, a row of its list, see Ragdoll.js, card)
    const card = id => page.locator(`.hc-rag-card[data-card="${id}"] > .hc-rag-cardin`);
    await expect(card(worn).locator('> *')).toHaveCount(3);
    await expect(card(worn).locator('> :first-child [data-act]').first()).toBeVisible();
    await expect(card(worn).locator('> p').first()).toHaveText(/^A /);
    // (What a weapon does to what it hits comes first: Maynard, 12-24, with quality; see quality.spec.mjs)
    await expect(card(worn).locator('.hc-rag-note')).toHaveText(T('rag-damage', hits[0]) + ' · ' + 'D' + T('rag-durability', 80, 100).slice(1));
    await expect(card(worn).locator('h3, .hc-rag-glyph')).toHaveCount(0);
    await pick(page, whole);
    await expect(card(whole).locator('.hc-rag-note')).toHaveText(T('rag-damage', hits[1]) + ' · ' + 'D' + T('rag-durability', 100, 100).slice(1));
    await pick(page, canteen);
    await expect(card(canteen).locator('.hc-rag-note')).toHaveText(T('rag-holds', '0.9 L water') + ' · ' + 'D' + T('rag-durability', 100, 100).slice(1));
});

test('the arrow keys (Maynard, 12-19): up and down, the row before or after, whatever its depth, selected; your list and the hex\'s one loop; right opens a shut container, else the next; left shuts an open one, else goes to what holds it, at the top the row before', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pack = give('small_backpack'), sword = give('long_sword'), sack = g.makeItem('small_sack');
        g.addItem(pack, sack, true);
        g.addItem(sack, g.makeItem('dagger'), true);
        g.equipAll(c);
        return {pack:pack.id, sword:sword.id, sack:sack.id, club:lay('club').id, arrows:lay('arrow', 12).id};
    });
    await page.keyboard.press('i');
    // (What's selected, and focused, yours and the hex's: its row's name, * focused)
    const sel = () => page.evaluate(() => ['a', 'b'].map(side => {
            const r = document.querySelector(`.hc-rag-lrow.sel[data-side="${side}"]`);
            return r ? r.querySelector('.label').textContent.trim() + (document.activeElement === r ? '*' : '') : '';
        })),
        key = async k => {
            await page.keyboard.press(k);
            return sel();
        },
        open = id => page.locator(`[data-toggle="${id}"]`).getAttribute('aria-expanded');
    await page.locator('.hc-rag').evaluate(el => el.focus());
    // At first: the sword; your list (the pack shut, then the sword), then the hex's (its
    // ground, the club, the arrows), then yours again
    expect(await sel()).toEqual(['long sword (right hand)', 'club']);
    expect(await key('ArrowUp')).toEqual(['small backpack (back)*', 'club']);
    expect(await key('ArrowUp')).toEqual(['small backpack (back)', '12 arrows*']);
    expect(await key('ArrowDown')).toEqual(['small backpack (back)*', '12 arrows']);
    // (No outline on it, focused: Maynard, 12-20, it's lit, selected)
    await expect(page.locator(`.hc-rag-lrow[data-item="${ids.pack}"]`)).toHaveCSS('outline-style', 'none');
    // (Each selected, opened under its row)
    await expect(page.locator(`.hc-rag-lrow[data-item="${ids.pack}"] + .hc-rag-card`)).toHaveCount(1);
    // Right: the pack opened, then into it; the sack opened
    expect(await key('ArrowRight')).toEqual(['small backpack (back)*', '12 arrows']);
    expect(await open(ids.pack)).toBe('true');
    expect(await key('ArrowRight')).toEqual(['small sack*', '12 arrows']);
    expect(await key('ArrowRight')).toEqual(['small sack*', '12 arrows']);
    expect(await open(ids.sack)).toBe('true');
    expect(await key('ArrowDown')).toEqual(['dagger*', '12 arrows']);
    // Left: what holds it; shut; what holds that; shut; at the top, the row before (the hex's
    // last)
    expect(await key('ArrowLeft')).toEqual(['small sack*', '12 arrows']);
    expect(await key('ArrowLeft')).toEqual(['small sack*', '12 arrows']);
    expect(await open(ids.sack)).toBe('false');
    expect(await key('ArrowLeft')).toEqual(['small backpack (back)*', '12 arrows']);
    expect(await key('ArrowLeft')).toEqual(['small backpack (back)*', '12 arrows']);
    expect(await open(ids.pack)).toBe('false');
    expect(await key('ArrowLeft')).toEqual(['small backpack (back)', '12 arrows*']);
    // Up and down don't open or shut anything
    expect(await key('ArrowUp')).toEqual(['small backpack (back)', 'club*']);
    expect(await open(ids.pack)).toBe('false');
    // (Only the rows: the sheet's still open, its tab's keys its own)
    await expect(sheetTab(page, 'inventory')).toBeVisible();
});

test('given to a piece of yours next to it (Maynard, 12-26): Give to… on a thing\'s card; dragged onto its hex, or Put… there, given, not put on the ground under it; the ground\'s own row still is', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), kid = (x, y, name) => {
            const q = g.addPiece('core', 'player', x, y, c.id);
            q.name = name;
            q.inventory.items = [];
            const pack = g.makeItem('small_backpack');
            g.addItem(q, pack, true);
            g.equipAll(q);
            return q;
        };
        c.inventory.items = [];
        // (Bram to the east; the other, Ana, not next to it)
        window.bram = kid(1, 0, 'Bram');
        window.ana = kid(3, 0, 'Ana');
        c.ap = g.apMax(c);
        const out = {bram:bram.id, ana:ana.id, dagger:give('dagger').id, helm:give('iron_helm').id, club:give('club').id, darts:give('dart', 5).id, rags:give('rag', 1).id};
        g.playerEquip(c, out.helm);
        g.selectedId = c.id;
        hc.view.draw();
        return out;
    });
    // Whose each thing is, or 'ground' (east, under Bram)
    const whose = id => page.evaluate(id => {
        const g = hc.app.game, [q] = g.allPiecesOf('player').filter(q => g.findItem(q, id));
        return q ? q.name ?? 'core' : g.findItem(g.groundAt(1, 0) ?? {inventory:{items:[]}}, id) ? 'ground' : null;
    }, id);
    const hex = page.locator('.hc-rag-hit.hex[data-hex="0"]'), east = page.locator('.hc-rag-hit.hex').and(page.locator(`[data-drop="holder:party:${ids.bram}"]`)),
        giveBtn = id => page.locator(`.hc-rag-card[data-card="${id}"] [data-act="giveTo"]`);
    await page.keyboard.press('i');
    await expect(hex).toBeVisible();
    await expect(east).toHaveCount(1);
    // The card's button: one for each next to it, at once
    await pick(page, ids.dagger);
    await expect(giveBtn(ids.dagger)).toHaveText(['Give to Bram']);
    await expect(giveBtn(ids.dagger)).toHaveAttribute('title', /^Give .*dagger.* to Bram/);
    await giveBtn(ids.dagger).click();
    await expect.poll(() => whose(ids.dagger)).toBe('Bram');
    // What it wears, taken off
    await pick(page, ids.helm);
    await expect(giveBtn(ids.helm)).toHaveAttribute('title', /^Take off .*helm.*, and give it to Bram/);
    await giveBtn(ids.helm).click();
    await expect.poll(() => whose(ids.helm)).toBe('Bram');
    // Dragged onto its hex
    await dragTo(page, page.locator(`.hc-rag-lrow[data-item="${ids.club}"]`), east);
    await expect.poll(() => whose(ids.club)).toBe('Bram');
    // Put…, then its hex clicked: of a stack, how many
    await pick(page, ids.darts);
    await putBtn(page, ids.darts).click();
    await east.click();
    await expect.poll(() => saidText(page)).toMatch(/^Give 5 .*darts.* to Bram/);
    await page.locator('.hc-rag-sent input').fill('2');
    await page.locator('[data-say="do"]').click();
    await sayClosed(page);
    expect(await page.evaluate(() => [bram, hc.app.game.getPlayerCore()].map(q => hc.app.game.countOf(q, 'dart')))).toEqual([2, 3]);
    // Its hex selected, its ground's row's Put here still puts it on the ground
    await east.click();
    await pick(page, ids.rags);
    await putBtn(page, ids.rags).click();
    await page.locator('.hc-rag-abtn[data-end="hex:' + await east.getAttribute('data-hex') + '"]').click();
    await expect.poll(() => whose(ids.rags)).toBe('ground');
    // With none of yours next to it, Give… is off, saying why
    await page.evaluate(() => {
        const g = hc.app.game;
        g.removePiece(bram);
        g.world.changed();
    });
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await pick(page, ids.darts);
    await expect(giveBtn(ids.darts)).toHaveText(['Give…']);
    await expect(giveBtn(ids.darts)).toHaveAttribute('title', T('inv-why-give-near'));
    // And alone, there's none
    await page.evaluate(() => hc.app.game.removePiece(ana));
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await pick(page, ids.darts);
    await expect(giveBtn(ids.darts)).toHaveCount(0);
});
