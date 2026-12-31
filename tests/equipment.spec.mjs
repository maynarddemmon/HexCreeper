import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, T, invRow, invBtn, pick} from './helpers.mjs';

/*  Equipment (see Items.js, Dolls.js): items equipped into a piece's slots. */

test('item kinds that can be equipped: the slots they go into, what they are there, and a weapon\'s damage and penetration, armor\'s armor', async ({page}) => {
    await startGame(page);
    const roles = await page.evaluate(() => ['long_sword', 'greatsword', 'wooden_shield', 'chain_shirt', 'leather_boots', 'pickaxe', 'dart',
        'corpse'].map(id => (k => [k.role, k.hands, k.equipsInto.length])(hc.items.get(id))));
    // (Held, and it attacks or digs: a weapon; held: in the off hand; else the part it's on)
    expect(roles).toEqual([['weapon', 1, 1], ['weapon', 2, 2], ['offhand', 1, 1], ['chest', 0, 3], ['foot', 0, 2], ['weapon', 2, 2],
        [null, 0, 0], [null, 0, 0]]);
    const r = await page.evaluate(() => ['long_sword', 'chain_shirt', 'leather_boots', 'corpse'].map(id => hc.items.get(id).equip));
    // As items.json5 has them, with what isn't given at its default (a bound requires
    // leaves out: null)
    const equip = id => {
        const e = readData('items.json5').items[id].equip,
            requires = Object.fromEntries(Object.entries(e.requires ?? {}).map(([s, r]) => [s, {min:null, max:null, hardMin:null, hardMax:null, ...r}]));
        return {damage:null, penetration:0, armor:0, resistance:0, skills:null, stats:null, grip:null, attacks:{melee:{range:[1, 1], close:null}}, ...e, requires};
    };
    expect(r).toEqual([equip('long_sword'), equip('chain_shirt'), equip('leather_boots'), null]);
});

test('equipping: one in each slot, from anywhere the piece carries it, for its cost (or the equipCost rule\'s); what comes off is put away', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            give = kind => {
                const it = g.makeItem(kind);
                g.addItem(c, it, true);
                return it;
            },
            pack = give('backpack'), dagger = give('dagger'), sword = give('long_sword'), shirt = give('chain_shirt'),
            pouch = give('rag'), helm = g.makeItem('iron_helm');
        c.stats.str = 12;                           // (what the sword requires)
        hc.items.get('dagger').equip.cost = 0.25;   // (pinned: the data tunes it)
        g.addItem(g.getPlayerCore().inventory.items.find(it => it.kind === 'belt_pouch') ?? give('belt_pouch'), helm);
        g.gameMap.rules.apPool = '10';
        // (Somewhere to put what comes off: Maynard, 12-15)
        c.ap = g.apMax(c);
        g.playerEquip(c, pack.id);
        c.ap = g.apMax(c);
        // (A rag can be held; a helm in a pouch equipped from there)
        out.push(g.equipProblem(c, pouch.id), g.equipProblem(c, helm.id), g.equipProblem(c, dagger.id, true));
        out.push(g.playerEquip(c, dagger.id), c.ap, g.equipProblem(c, dagger.id));
        // The sword in its place, the dagger put away in the pack
        out.push(g.playerEquip(c, sword.id), g.equipment(c).map(it => it.kind), g.findItem(c, dagger.id).holder === pack);
        out.push(g.playerEquip(c, shirt.id), g.equippedIn(c, 'chest') === shirt, g.equippedIn(c, 'head'));
        // Unequipping: into the pack
        out.push(g.playerEquip(c, shirt.id, true), g.equipment(c).map(it => it.kind), g.findItem(c, shirt.id).holder === pack);
        // A kind without a cost: the equipCost rule's
        delete hc.items.get('chain_shirt').equip.cost;
        g.gameMap.rules.equipCost = '20';
        out.push(g.equipProblem(c, shirt.id));
        hc.items.get('chain_shirt').equip.cost = 1;
        return out;
    });
    expect(r).toEqual(['', '', 'unequipped', true, 975, 'equipped', true, ['backpack', 'long_sword'], true, true, true, undefined,
        true, ['backpack', 'long_sword'], true, 'ap']);
});

test('a weapon\'s damage and penetration replace the piece\'s own; armor adds to its armor', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            bonus = g.statRule('damageBonus', c), pen = Math.max(0, g.statRule('penetrationBonus', c)),
            before = [g.damageRange(c), g.penetrationFor(c, null, 'slashing'), g.armorFor(c, 'slashing')];
        for (const kind of ['long_sword', 'chain_shirt', 'iron_helm', 'wooden_shield']) {
            const it = g.makeItem(kind);
            g.addItem(c, it, true);
            it.equipped = true;
        }
        const kind = id => hc.items.get(id).equip;
        return {
            bonus, pen, unarmed:c.damage, before, after:[g.damageRange(c), g.penetrationFor(c, null, 'slashing'), g.armorFor(c, 'slashing')],
            sword:kind('long_sword'),
            armor:['chain_shirt', 'iron_helm', 'wooden_shield'].reduce((n, id) => n + kind(id).armor.PHYSICAL, 0)
        };
    });
    expect(r.before).toEqual([r.unarmed.bludgeoning.map(n => Math.max(0, n + r.bonus)), r.pen, 0]);
    expect(r.after).toEqual([r.sword.damage.slashing.map(n => Math.max(0, n + r.bonus)), r.sword.penetration.PHYSICAL + r.pen, r.armor]);
});

test('enemies equip what they\'re given; what\'s left in a corpse stays equipped, and must be unequipped to be taken', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        // (What it had left whole: see items.spec for what's broken up)
        for (const k of ['belt_pouch', 'long_sword']) hc.items.get(k).tatters = null;
        const g = hc.app.game, c = g.getPlayerCore(),
            e = g.addPiece('core', 'enemy', 1, 0, null, 'hobgoblin_reaver'),
            out = [g.equipment(e).map(it => it.kind), g.damageRange(e)[1] - Math.max(0, g.statRule('damageBonus', e))];
        // (Something to carry what it takes in: Maynard, 12-15)
        g.addItem(c, g.makeItem('backpack'), true);
        g.equipAll(c);
        g.damage(e, 100, c);
        const corpse = g.groundAt(1, 0).inventory.items[0];
        // (Not its food, which the data tunes)
        out.push(corpse.inventory.items.filter(it => !g.isConsumable(g.itemKind(it))).map(it => it.kind + (it.equipped ? '*' : '')));
        // Worn: it can't be taken, moved or taken with the rest, till it's unequipped, for
        // its equip cost.
        const sword = corpse.inventory.items.find(it => it.kind === 'long_sword');
        g.gameMap.rules.apPool = '9';
        c.ap = 900;
        c.x = 1;
        g.gameMap.board.delete(hc.cellKey(0, 0));
        g.gameMap.board.set(hc.cellKey(1, 0), c.id);
        out.push(g.takeProblem(c, sword.id), g.transferProblem(c, sword.id, 'ground'), g.equipProblem(c, sword.id));
        g.playerTakeAll(c, corpse.id);
        out.push(corpse.inventory.items.map(it => it.kind), g.takeAllProblem(c, corpse.id));
        const ap = c.ap;
        out.push(g.playerEquip(c, sword.id, true), ap - c.ap, g.takeProblem(c, sword.id), g.playerTake(c, sword.id), !!sword.equipped);
        // Yours: dropping it unequips it.
        const dagger = g.makeItem('dagger');
        g.addItem(c, dagger, true);
        dagger.equipped = true;
        g.playerDrop(c, dagger.id);
        out.push(dagger.equipped);
        return out;
    });
    expect(r).toEqual([
        // (Its background's gear before its own: Maynard, 12-14; the best weapon equipped)
        // (Its belt pouch too, at its waist; its canteen, held, let go of: Maynard, 12-15)
        ['long_sword', 'belt_pouch'], 8, ['long_sword*', 'belt_pouch*', 'canteen'],
        'worn', 'worn', 'missing', ['long_sword', 'belt_pouch'], 'worn',
        true, 25, '', true, false,
        undefined
    ]);
});

test('the Inventory equips and unequips; the character sheet\'s armor counts what\'s equipped (Maynard, 12-18: no Equipped line)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), it = g.makeItem('chain_shirt');
        Object.assign(hc.items.get('chain_shirt').equip, {cost:1, armor:2, requires:{}});   // (pinned: the data tunes them)
        g.addItem(c, it, true);
        return it.id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    const btn = action => invBtn(page, id, action);
    await expect(btn('equip')).toHaveAttribute('title', 'Equip chain shirt (in place of what\'s equipped there), for 1 action points.');
    await btn('equip').click();
    await expect(invRow(page, id)).toContainText('chain shirt (chest, arms)');
    await expect(btn('unequip')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('h');
    await expect(page.getByText(T('sheet-armor'), {exact:true}).first()).toBeVisible();
    // (The sheet's line: the hidden Inventory has an Armor too, the chain shirt's type,
    // and the skills grid has the Armor group)
    const armor = page.locator('.myt-SheetRow').filter({has:page.getByText(T('sheet-armor'), {exact:true})});
    await expect(armor).toContainText('2');
});

test('backgrounds give items: your character starts with them, equipped, and an enemy has them with its own', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            // (~: only held, to carry it, Maynard, 12-15: the tests' kits have nothing else to
            // carry things in; what there's no hand for, left at its feet, Maynard, 12-16: the
            // soldier's gold, here, with nothing to put it in, though a real character's
            // adventurer background gives it a pack)
            kinds = p => p.inventory.items.map(it => it.kind + (it.held ? '~' : it.equipped ? '*' : '')).sort(),
            out = [hc.backgrounds.get('soldier').items.map(i => i.kind), kinds(c)];   // Tess, an urchin
        const base = g.baselineStats(g.character.species, ['soldier']);
        g.character = {...g.character, backgrounds:['soldier'], stats:{...base, str:base.str + 2}};
        g.reset();
        const c2 = g.getPlayerCore();
        out.push(kinds(c2), g.goldHeld(), g.groundAt(c2.x, c2.y)?.inventory.items.map(it => it.kind + ' ' + it.count),
            g.characterProblem(g.character));
        // A goblin reaver: its own short sword (equipped) and food (mold cake, and maybe
        // mushroom jerky); not a reaver's dagger too, the worse of the two (Maynard, 12-27)
        const e = g.addPiece('core', 'enemy', 5, 5, null, 'goblin_reaver');
        out.push(kinds(e).filter(k => !k.startsWith('mold') && !k.startsWith('mushroom')));
        // Placed pieces get nothing.
        g.setGold(100);
        g.playerPlace(...Object.values(g.placeCells(g.getPlayerCore())[0]), g.getPlayerCore());
        out.push(g.piecesOf('player').map(p => p.inventory.items.length));
        return out;
    });
    expect(r[0]).toEqual(['canteen', 'short_sword', 'leather_armor', 'gold_coin']);
    expect(r[1].filter(k => !k.startsWith('mushroom'))).toEqual(['canteen~', 'dagger*']);
    expect(r.slice(2)).toEqual([
        ['canteen~', 'leather_armor*', 'short_sword*'], 0, ['gold_coin 5'], '', ['canteen~', 'short_sword*'], [4, 0]
    ]);
});

test('an item list\'s pick gives the first entry whose formula of the piece\'s stats holds, or "*"; for a container, only "*" (Maynard, 12-12)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, parse = hc.Items.parseItemList,
            swords = {pick:[['str >= 14', 'greatsword'], ['str >= 12', {kind:'long_sword'}], ['*', 'short_sword']]},
            list = parse([swords, 'rag']);
        out.bad = [[{pick:[]}], [{pick:[['str >=', 'dagger']]}], [{pick:[['bogus > 1', 'dagger']]}], [{pick:[['*', {kind:3}]]}],
            [{pick:['dagger']}]].map(v => parse(v));
        out.parsed = list.map(e => e.pick ? e.pick.map(o => [o.when, o.entry.kind]) : e.kind);
        out.picked = [16, 14, 12, 11, 3].map(str => {
            const e = g.addPiece('core', 'enemy', 4, 4, null, 'goblin');
            e.stats.str = str;
            e.inventory.items.length = 0;
            g.rollItems(e, list, () => 0);
            g.removePiece(e);
            return e.inventory.items.map(it => it.kind);
        });
        // A container (no stats): only what's always; with nothing always, nothing
        const ground = g.groundAt(2, 2, true);
        g.rollItems(ground, list, () => 0);
        g.rollItems(ground, parse([{pick:[['str >= 1', 'dagger']]}]), () => 0);
        out.ground = ground.inventory.items.map(it => it.kind);
        return out;
    });
    expect(r.bad).toEqual([null, null, null, null, null]);
    expect(r.parsed).toEqual([[['str >= 14', 'greatsword'], ['str >= 12', 'long_sword'], [null, 'short_sword']], 'rag']);
    expect(r.picked).toEqual([['greatsword', 'rag'], ['greatsword', 'rag'], ['long_sword', 'rag'], ['short_sword', 'rag'],
        ['short_sword', 'rag']]);
    expect(r.ground).toEqual(['short_sword', 'rag']);
});

test('an item list\'s oneOf gives one of its entries, each as likely, or with a chance, none at times (Maynard, 12-23)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, parse = hc.Items.parseItemList,
            roll = (list, ...rolls) => {
                const holder = {inventory:{items:[]}};
                g.rollItems(holder, parse(list), () => rolls.length > 1 ? rolls.shift() : rolls[0]);
                return holder.inventory.items.map(it => [it.kind, it.count]);
            },
            three = {oneOf:['dagger', {kind:'arrow', count:5}, {pick:[['*', 'club']]}]};
        out.bad = [[{oneOf:[]}], [{oneOf:'dagger'}], [{oneOf:[{kind:3}]}], [{oneOf:['dagger'], chance:101}]].map(v => parse(v));
        out.each = [0, 0.34, 0.99].map(n => roll([three, 'rag'], n));
        out.chance = [roll([{...three, chance:40}], 0.5), roll([{...three, chance:40}], 0.3, 0)];
        out.nested = roll([{oneOf:[{oneOf:['club', 'dagger']}]}], 0.9);
        out.entries = hc.Items.listEntries(parse([three, 'rag'])).map(e => e.kind);
        return out;
    });
    expect(r.bad).toEqual([null, null, null, null]);
    expect(r.each).toEqual([[['dagger', 1], ['rag', 1]], [['arrow', 5], ['rag', 1]], [['club', 1], ['rag', 1]]]);
    expect(r.chance).toEqual([[], [['dagger', 1]]]);
    expect(r.nested).toEqual([['dagger', 1]]);
    expect(r.entries).toEqual(['dagger', 'arrow', 'club', 'rag']);
});

test('a piece equips its best weapon: one it can use, not a digging tool, fitting its stats, a bow with ammo, then the most damage', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [],
            armed = (str, dex, kinds) => {
                const e = g.addPiece('core', 'enemy', 4, 4, null, 'goblin');
                Object.assign(e.stats, {str, dex});
                e.inventory.items.length = 0;
                for (const k of kinds) g.addItem(e, typeof k === 'string' ? g.makeItem(k) : g.makeItem(...k), true);
                g.equipAll(e);
                g.removePiece(e);
                return g.equipment(e).map(it => it.kind);
            };
        // Greatsword (2-10, str 14, at least 11), short sword (2-6), dagger (1-4)
        out.push(armed(14, 10, ['dagger', 'short_sword', 'greatsword']));
        out.push(armed(12, 10, ['dagger', 'greatsword', 'short_sword']));   // (the greatsword doesn't fit)
        out.push(armed(10, 10, ['greatsword', 'dagger']));                  // (it can't use it)
        out.push(armed(12, 10, ['greatsword']));                            // (not fitting beats none)
        // A short bow (dex 12) with arrows (1-6) over a dagger; without them, the dagger
        out.push(armed(10, 12, ['dagger', 'short_bow', ['arrow', 10]]));
        out.push(armed(10, 12, ['dagger', 'short_bow']));
        // A sling (stones, 1-5) over a club; a dagger over a shovel, which digs
        out.push(armed(10, 12, ['club', 'sling', ['sling_stone', 10]]));
        out.push(armed(10, 10, ['shovel', 'dagger']), armed(10, 10, ['shovel']));
        return out;
    });
    expect(r).toEqual([['greatsword'], ['short_sword'], ['dagger'], ['greatsword'], ['short_bow'], ['dagger'], ['sling'],
        ['dagger'], ['shovel']]);
});
