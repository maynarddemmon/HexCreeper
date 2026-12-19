/*  The Inventory (I; Maynard, 12-16: the Ragdoll, see Ragdoll.js and
    RagdollControl.js, which took the place of the list it was; 12-18, the character
    sheet's page): your piece's inventory as
    a figure, each part of its doll a region of boxes, one for each slot, over the seven
    hexes around it; anything dragged where it goes. And what it needs of the rules:
    equipping into a slot chosen (Equipment.equipAtProblem), and taking off what's worn
    into somewhere else at once (Reach.takeOffProblem). */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, pick, T, sheetTab, tabBtn} from './helpers.mjs';

/* global give, lay */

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

test('I opens the Inventory (Maynard, 12-16: the Ragdoll, the list it was gone), what the main hand holds selected; Esc closes it', async ({page}) => {
    await setUp(page);
    await page.evaluate(() => {
        give('long_sword');
        hc.app.game.equipAll(hc.app.game.getPlayerCore());
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (What the right hand holds, selected first)
    await expect(page.locator('.hc-rag-area.item .hc-rag-card h3')).toHaveText('Long sword');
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
    // in your list green)
    await expect(page.locator('.hc-rag-ghost .hc-rag-gbox')).toBeVisible();
    await expect(page.locator(`.hc-rag-area.items .hc-rag-lrow[data-item="${ids.pack}"]`)).toHaveClass(/fb-ok/);
    await expect(page.locator('.hc-rag-tip')).toHaveText(T('rag-tip', T('rag-to-equip', 'iron helm', 'head'), ids.cost));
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
});

test('Move, then a container: of a stack, how many; a belt adds boxes to hang things from beside its own', async ({page}) => {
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
    // Darts: selected, Move (their card's: Maynard, 12-16, the rows have no buttons), then
    // the pack's row; how many? 4
    await page.locator(`.hc-rag-lrow[data-item="${ids.darts}"]`).click();
    const move = page.locator(`.hc-rag-area.hex-item [data-act="move"][data-id="${ids.darts}"]`);
    await move.click();
    await expect(move).toHaveClass(/\blit\b/);
    await expect(move).toHaveText(T('btn-rag-unmove'));
    await page.locator(`.hc-rag-area.items .hc-rag-lrow[data-item="${ids.pack}"]`).click();
    await expect(page.getByText(T('dlg-qty-transfer'))).toBeVisible();
    await page.keyboard.press('Backspace');
    await page.keyboard.type('4');
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'dart'))).toBe(4);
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
    await page.locator(`.hc-rag-area.items .hc-rag-lrow[data-item="${ids.jerky}"]`).click();
    await page.locator(`.hc-rag-area.item [data-act="eat"][data-id="${ids.jerky}"]`).click();
    await expect.poll(() => page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'mushroom_jerky'))).toBe(1);
    // ▸ on the corpse: the boots it wears, to unequip there
    await page.locator('[data-hex="-1"]').click();
    await expect(page.locator(`.hc-rag-lrow[data-item="${ids.boots}"]`)).toHaveCount(0);
    await page.locator(`[data-toggle="${ids.corpse}"]`).click();
    await page.locator(`.hc-rag-lrow[data-item="${ids.boots}"]`).click();
    await expect(page.locator(`.hc-rag-area.hex-item [data-act="unequip"][data-id="${ids.boots}"]`)).toBeVisible();
    // Item, then Item again: by name, then the other way
    // (Its things': the hex's cell itself is the first row, Maynard, 12-19)
    const first = () => page.locator('.hc-rag-area.hex-items .hc-rag-lrow[data-item]').first().getAttribute('data-item');
    await page.evaluate(() => lay('wooden_shield'));
    await page.locator('[data-box="doll/chest/neck/head|head.*|0"]').click();
    await page.locator('.hc-rag-area.hex-items [data-sort="name"]').click();
    expect(await first()).toBe(String(ids.corpse));
    await page.locator('.hc-rag-area.hex-items [data-sort="name"]').click();
    expect(+await first()).not.toBe(ids.corpse);
    // The shirt: Drop, in place of Unequip (Maynard, 12-15)
    await page.locator(`[data-box="${CHEST}"]`).click();
    await expect(page.locator(`[data-act="unequip"][data-id="${ids.shirt}"]`)).toHaveCount(0);
    await page.locator(`.hc-rag-area.item [data-act="dropTo"][data-id="${ids.shirt}"]`).click();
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
    const rows = () => page.locator('.hc-rag-area.items .hc-rag-lrow').evaluateAll(els => els.map(el => +el.dataset.item));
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
        shown = id => page.locator(`.hc-rag-area.items .hc-rag-lrow[data-item="${id}"]`);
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

test('a hex says how many things are there, at the top (Maynard, 12-16): a corpse one, not what\'s on it; a chest one, not what\'s in it; the piece\'s own isn\'t named', async ({page}) => {
    await setUp(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), corpse = lay('corpse');
        g.addItem(corpse, g.makeItem('leather_boots'), true);
        g.addItem(corpse, g.makeItem('dagger'), true);
        lay('arrow', 12);
        // (A chest north-east, with things in it)
        const [x, y] = g.neighbors(c.x, c.y)[0], chest = g.makeFixture(x, y, 'chest', () => 0, 'feature');
        chest.revealedAt = g.turn;
        g.gameMap.fixtures.set(g.key(x, y), chest);
        g.addItem(chest, g.makeItem('dagger'), true);
        g.addItem(chest, g.makeItem('gold_coin', 5), true);
    });
    await page.keyboard.press('i');
    const r = await page.evaluate(() => {
        const v = document.querySelector('.hc-rag').model;
        return v._snap.hexes.map(h => [h.short, h.count]);
    });
    expect(r).toEqual([['', 2], ...[0, 1, 2, 3, 4, 5].map(dir => [T('rag-dir-' + dir), dir ? 0 : 1])]);
});

test('the doll\'s as big whatever\'s done, only the window changing it; the four areas on the right, the lists twice as high as the cards, each scrolling on its own (Maynard, 12-16)', async ({page}) => {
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
            names:areas.map(a => a.className.replace('hc-rag-area ', '')),
            gaps:right.offsetHeight - areas.reduce((n, a) => n + a.offsetHeight, 0),
            scrolls:areas.map(a => a.scrollHeight > a.clientHeight)
        };
    });
    const before = await size();
    expect(before.names).toEqual(['item', 'items', 'hex-item', 'hex-items']);
    // (1:2:1:2, Maynard, 12-16: the cards a sixth of it each, the lists a third)
    const [card, items, card2, items2] = before.sizes.slice(4);
    expect(Math.abs(card - card2) + Math.abs(items - items2)).toBeLessThanOrEqual(1);
    expect(Math.abs(items - 2 * card)).toBeLessThanOrEqual(1);
    expect(before.gaps).toBeLessThan(60);
    expect(before.scrolls).toEqual([false, false, false, false]);
    // (Forty things more in the pack, opened: your list scrolls, the rest as they were)
    await page.evaluate(id => {
        const g = hc.app.game, c = g.getPlayerCore(), it = c.inventory.items.find(x => x.id === id);
        for (let i = 0; i < 40; i++) g.addItem(it, g.makeItem(i % 2 ? 'dagger' : 'flask'), true);
    }, pack);
    await page.locator(`[data-toggle="${pack}"]`).click();
    const after = await size();
    expect(after.sizes).toEqual(before.sizes);
    expect(after.scrolls).toEqual([false, true, false, false]);
    // (Scrolled, it alone moves; and the headings of its list stay at its top)
    const list = page.locator('.hc-rag-area.items');
    await list.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => [...document.querySelectorAll('.hc-rag-area:not(.items)')].map(a => a.scrollTop)))
        .toEqual([0, 0, 0]);
    const [head, area] = await Promise.all([list.locator('.hc-rag-lhead').boundingBox(), list.boundingBox()]);
    expect(Math.abs(head.y - area.y)).toBeLessThan(1);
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
    await box(page, 'doll/chest/back|back.pack|0').click();
    const glyph = page.locator(`.hc-rag-area.item .hc-rag-card[data-card="${ids.pack}"] .hc-rag-glyph > i`),
        row = page.locator(`.hc-rag-lrow[data-item="${ids.arrows}"] .hc-item-icon`);
    await expect(glyph).toHaveAttribute('style', /icons\/backpack\.svg/);
    await expect(row).toHaveAttribute('style', /icons\/arrow\.svg/);
    await expect(row).toHaveAttribute('title', T('cat-ammo'));
    await expect(page.locator('.hc-rag-hd[data-sort="type"]')).toHaveCount(0);
});

test('the doll\'s parts are tight round their boxes, not named (Maynard, 12-18): 4 px each side and over them, their names under them; every box named, a part\'s only one for the part; what floats by it is at its left edge', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('i');
    const r = await page.evaluate(() => {
        const lay = document.querySelector('.hc-rag').model._lay, rects = [...lay.rects.values()];
        // (Boxes 36 px, 2 apart; the doll 4 px in from the canvas's edges)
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
        loose:[], inset:true, unnamed:[], floating:4, width:376,
        singles:['floating', 'waist', ...['arm', 'leg'].flatMap(part => [0, 1].map(side => T('rag-part-' + side, part)))].sort()
    });
});

// The Inventory itself (see I's test)
const dialog = page => page.evaluate(() => {
    const v = document.querySelector('.hc-rag').model;
    return {selA:v._selA, selB:v._selB};
});

test('a box and the row of what\'s in it are one selection (Maynard, 12-16): what it\'s in lit up, fainter, its row and box; what\'s in it, open, a little; clicked on the doll, shown in the list', async ({page}) => {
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
    await page.keyboard.press('i');
    const row = id => page.locator(`.hc-rag-area.items .hc-rag-lrow[data-item="${id}"]`),
        lit = async () => ({
            rows:await page.locator('.hc-rag-area.items .hc-rag-lrow:is(.sel, .up, .in)')
                .evaluateAll(els => els.map(el => [+el.dataset.item, el.className.match(/\b(sel|up|in)\b/)[1]])),
            boxes:await page.locator('.hc-rag-hit:is(.sel, .up)')
                .evaluateAll(els => els.map(el => [el.dataset.box, el.className.match(/\b(sel|up)\b/)[1]]))
        }),
        card = page.locator('.hc-rag-area.item .hc-rag-card h3');
    // At first, what the main hand holds: its box, its row
    expect(await lit()).toEqual({rows:[[ids.sword, 'sel']], boxes:[[R_HAND, 'sel']]});
    await expect(row(ids.sword)).toHaveAttribute('aria-current', 'true');
    // The arrows, in the sack in the pack: what they're in lit up, fainter (the pack's box too)
    await page.locator(`[data-toggle="${ids.pack}"]`).click();
    await page.locator(`[data-toggle="${ids.sack}"]`).click();
    await row(ids.arrows).click();
    await expect(card).toHaveText('20 arrows');
    expect(await lit()).toEqual({rows:[[ids.pack, 'up'], [ids.sack, 'up'], [ids.arrows, 'sel']], boxes:[[ids.packAt, 'up']]});
    // The sack, open: what's in it a little
    await row(ids.sack).click();
    expect((await lit()).rows).toEqual([[ids.pack, 'up'], [ids.sack, 'sel'], [ids.arrows, 'in']]);
    // The list at its top, the belt shut, under what's in the pack: the quiver clicked on the
    // doll, the belt it's on is opened, and it, and scrolled to (the rest as they were)
    const list = page.locator('.hc-rag-area.items');
    await list.evaluate(el => {
        el.scrollTop = 0;
    });
    await expect(row(ids.quiver)).toHaveCount(0);
    await box(page, ids.quiverAt).click();
    expect(await list.evaluate(el => el.scrollTop)).toBeGreaterThan(0);
    await expect(card).toHaveText('Quiver');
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
    expect(await page.evaluate(() => [...document.querySelectorAll('.hc-rag-area:not(.items)')].map(x => x.scrollTop))).toEqual([0, 0, 0]);
    // Unequipped (its card's button), it's still selected, wherever it's gone
    await page.locator(`.hc-rag-area.item [data-act="unequip"][data-id="${ids.quiver}"]`).click();
    await expect.poll(() => whereIs(page, ids.quiver).then(w => w[1])).toEqual([]);
    expect((await dialog(page)).selA.item).toBe(ids.quiver);
    // An empty box: that it's empty, and what could go there; clicked, that's held there, and
    // selected (Maynard, 12-16: Fits here)
    await box(page, L_HAND).click();
    await expect(page.locator('.hc-rag-area.item .hc-rag-note')).toHaveText(T('rag-box-empty', 'Left hand (holding)'));
    expect(await lit()).toEqual({rows:[], boxes:[[L_HAND, 'sel']]});
    const fit = page.locator('.hc-rag-area.item [data-fit]').first(), dagger = +await fit.getAttribute('data-fit');
    await expect(fit).toHaveAttribute('title', /^Dagger/);
    await fit.click();
    await expect.poll(() => whereIs(page, dagger)).toEqual(['piece', [L_HAND]]);
    expect(await lit()).toEqual({rows:[[dagger, 'sel']], boxes:[[L_HAND, 'sel']]});
});

test('what\'s on the hex selected: the first thing selected, at once, its card over its list (Maynard, 12-16); a row clicked, its; taken, the next', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        give('small_backpack');
        hc.app.game.equipAll(hc.app.game.getPlayerCore());
        return {dagger:lay('dagger').id, helm:lay('iron_helm').id};
    });
    await page.keyboard.press('i');
    const card = page.locator('.hc-rag-area.hex-item .hc-rag-card h3'),
        sel = () => page.locator('.hc-rag-area.hex-items .hc-rag-lrow.sel').evaluateAll(els => els.map(el => +el.dataset.item));
    await expect(card).toHaveText('Dagger');
    expect(await sel()).toEqual([ids.dagger]);
    await page.locator(`.hc-rag-area.hex-items .hc-rag-lrow[data-item="${ids.helm}"]`).click();
    await expect(card).toHaveText('Iron helm');
    expect(await sel()).toEqual([ids.helm]);
    // (Your selection, as it was)
    const before = (await dialog(page)).selA;
    await page.locator(`.hc-rag-area.hex-item [data-act="take"][data-id="${ids.helm}"]`).click();
    await expect.poll(() => whereIs(page, ids.helm).then(w => w[0])).not.toBe('ground');
    await expect(card).toHaveText('Dagger');
    expect((await dialog(page)).selA).toEqual(before);
    // Another hex, with nothing on it: its cell itself selected (Maynard, 12-19: its
    // ground, to pour onto)
    await page.locator('[data-hex="2"]').click();
    await expect(card).toHaveText(T('inv-ground-name'));
    expect((await dialog(page)).selB).toEqual({cell:'cell:0,1'});
    // A row focused: Enter selects it, as a click does
    const shield = await page.evaluate(() => lay('wooden_shield').id);
    await page.locator('[data-hex="-1"]').click();
    await expect(card).toHaveText('Dagger');
    await page.locator(`.hc-rag-area.hex-items .hc-rag-lrow[data-item="${shield}"]`).focus();
    await page.keyboard.press('Enter');
    await expect(card).toHaveText('Wooden shield');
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
    // (What each says, selected)
    const area = page.locator('.hc-rag-area.hex-items'), hex = dir => page.locator(`[data-hex="${dir}"]`).click();
    await hex(dirs.ne);
    await expect(area).toHaveText(T('rag-hex-wall'));
    await hex(dirs.e);
    await expect(area).toHaveText(T('rag-hex-out'));
    await hex(dirs.nwDir);
    await expect(area).toHaveText(T('rag-hex-blocked', 'Door'));
    // (The font: its name, what's there, and its cell itself, the only row, selected, with
    // Drink on its card: Maynard, 12-19; nothing being put there, nothing said to be)
    await hex(dirs.swDir);
    await expect(area.locator('h3')).toHaveText(T('inv-fixture-near', 'Font', T('dir-' + dirs.swDir)));
    await expect(area.locator('.hc-rag-lrow')).toHaveCount(1);
    await expect(area.locator('.hc-rag-lrow.cell.sel')).toContainText('Font');
    await expect(page.locator('.hc-rag-area.hex-item [data-act="verb"][data-verb="drink"]')).toHaveCount(1);
    await expect(area.getByText(T('inv-nothing'), {exact:true})).toHaveCount(0);
});

test('your list is under Carrying (Maynard, 12-16), what\'s dropped on it taken, or from a shop, bought; a card\'s glyph dragged as its row is', async ({page}) => {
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
    await expect(page.locator('.hc-rag-area.items .hc-rag-sec h3')).toHaveText(T('inv-carried'));
    // (Its head: not a row, a container's taking it in)
    const list = page.locator('.hc-rag-area.items .hc-rag-list'), head = list.locator('.hc-rag-lhead'),
        glyph = area => page.locator(`.hc-rag-area.${area} .hc-rag-glyph.drag`),
        targets = () => page.evaluate(() => {
            const v = document.querySelector('.hc-rag').model;
            return [...v._fb?.keys() ?? []];
        });
    // The club, on the ground here (selected, its card's glyph): onto your list, taken
    await expect(page.locator(`.hc-rag-area.hex-item .hc-rag-card[data-card="${ids.club}"]`)).toBeVisible();
    await dragTo(page, glyph('hex-item'), head, {hold:true});
    await expect(list).toHaveClass(/fb-ok/);
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-to-take', 'club'));
    await page.mouse.up();
    const carries = kind => page.evaluate(kind => hc.app.game.countOf(hc.app.game.getPlayerCore(), kind), kind);
    await expect.poll(() => carries('club')).toBe(1);
    // The store's dagger, east: your list takes it, bought (Maynard, 12-16: dragged, a
    // shop's stock is bought); a row of its too
    await page.locator(`[data-hex="${ids.east}"]`).click();
    await expect(page.locator(`.hc-rag-area.hex-item .hc-rag-card[data-card="${ids.dagger}"]`)).toBeVisible();
    await dragTo(page, glyph('hex-item'), head, {hold:true});
    // (Or a box: bought and equipped, see below; nowhere else)
    expect((await targets()).filter(k => !k.startsWith('slot:'))).toEqual(['holder:piece']);
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-to-buy', 'dagger', ids.price));
    await page.mouse.up();
    await expect.poll(() => carries('dagger')).toBe(1);
    expect(await carries('gold_coin')).toBeLessThan(50);
    // A stack, its row, onto the pack's row (no target for it: Carrying round it is): how many?
    await dragTo(page, page.locator(`.hc-rag-area.hex-items .hc-rag-lrow[data-item="${ids.arrows}"]`),
        page.locator(`.hc-rag-area.items .hc-rag-lrow[data-item="${ids.pack}"]`));
    await expect(page.getByText(T('dlg-qty-buy'))).toBeVisible();
    await page.keyboard.press('Backspace');
    await page.keyboard.type('3');
    await page.keyboard.press('Enter');
    await expect.poll(() => carries('arrow')).toBe(3);
    // Yours (in the pack), its card's glyph, onto the hex west: dropped there
    await pick(page, ids.club);
    await expect(page.locator(`.hc-rag-area.item .hc-rag-card[data-card="${ids.club}"]`)).toBeVisible();
    const west = await page.evaluate(() => hc.app.game.neighbors(0, 0).findIndex(([x, y]) => x === -1 && y === 0));
    await dragTo(page, glyph('item'), page.locator(`[data-hex="${west}"]`));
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
    await expect(page.locator(`.hc-rag-area.hex-item .hc-rag-card[data-card="${ids.helm}"]`)).toBeVisible();
    // The helm, by its card's icon, onto the head: bought and worn, for a take and its equip
    await dragTo(page, page.locator('.hc-rag-area.hex-item .hc-rag-glyph.drag'), box(page, HEAD), {hold:true});
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-to-buy-equip', 'iron helm', 'head', ids.price));
    await expect(page.locator('.hc-rag-tip')).toContainText(ids.cost);
    await page.mouse.up();
    await expect.poll(() => whereIs(page, ids.helm)).toEqual(['piece', [HEAD]]);
    const carries = kind => page.evaluate(kind => hc.app.game.countOf(hc.app.game.getPlayerCore(), kind), kind);
    expect(await carries('gold_coin')).toBe(ids.gold - ids.price);
    // The arrows' row onto the free hand: how many?, held there
    const free = ids.swordAt[0] === R_HAND ? L_HAND : R_HAND;
    await dragTo(page, page.locator(`.hc-rag-area.hex-items .hc-rag-lrow[data-item="${ids.arrows}"]`), box(page, free));
    await expect(page.getByText(T('dlg-qty-buyEquip'))).toBeVisible();
    await page.keyboard.press('Backspace');
    await page.keyboard.type('3');
    await page.keyboard.press('Enter');
    await expect.poll(() => carries('arrow')).toBe(3);
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().inventory.items
        .filter(i => i.kind === 'arrow').map(i => [i.count, [...i.at ?? []], !!i.held]))).toEqual([[3, [free], true]]);
    // The sword's row onto Carrying (its head): put away, into the pack; the pack's row
    // inside it isn't put away, being worn: but what's in the pack, dragged, has no Carrying
    const head = page.locator('.hc-rag-area.items .hc-rag-lhead');
    await dragTo(page, page.locator(`.hc-rag-area.items .hc-rag-lrow[data-item="${ids.sword}"]`), head, {hold:true});
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-to-unequip', 'long sword'));
    await page.mouse.up();
    await expect.poll(() => whereIs(page, ids.sword)).toEqual([ids.pack, []]);
    await pick(page, ids.sword);
    await dragTo(page, page.locator('.hc-rag-area.item .hc-rag-glyph.drag'), head, {hold:true});
    const keys = await page.evaluate(() => {
        const v = document.querySelector('.hc-rag').model;
        return [...v._fb?.keys() ?? []];
    });
    expect(keys).not.toContain('holder:piece');
    await page.mouse.up();
});

test('Shift, as one thing is dropped on a box with a container, equips it there in its place (Maynard, 12-16), the tip saying so as Shift is pressed; without it, it goes in; a stack with Shift goes in, all of it', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), small = give('small_backpack'), quiver = give('quiver');
        g.equipAll(c);
        return {small:small.id, quiver:quiver.id, quiverAt:[...quiver.at][0], big:lay('backpack').id, arrows:lay('arrow', 12).id};
    });
    await page.keyboard.press('i');
    const PACK = 'doll/chest/back|back.pack|0', row = id => page.locator(`.hc-rag-area.hex-items .hc-rag-lrow[data-item="${id}"]`),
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
