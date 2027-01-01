import {test, expect} from '@playwright/test';
import fs from 'fs';
import path from 'path';
import {
    startGame, clearBoard, cellOnPage, button, T, sheetTab, tabBtn, readName, CLOSE, ROOT, invRow, invBtn, pick,
    openMenu, menuItem, putBtn, said, saidText, sayClosed
} from './helpers.mjs';

/*  Items and inventories (see Items.js). Tests add their own item kinds to the data's:
    "pebble" (1 g, 1 cm³, stacks of 3), "brick" (1 kg, 500 cm³) and "box" (holds 2
    things, up to 600 g). */
const addTestItems = page => page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
    hc.items.define({
        ...data.items,
        pebble:{name:'pebble', description:'', volume:1, weight:1, stack:3},
        brick:{name:'brick', description:'', volume:500, weight:1000},
        box:{name:'box', description:'', volume:2000, weight:100, inventory:{capacity:2, weight:600}}
    });
    done();
})));

test('an item\'s weight is its volume times its material\'s density, unless it says', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const steel = hc.solids.getMaterial('steel').density;
        return [hc.items.get('dagger').weight, 65 * steel, hc.items.get('husk').weight, hc.items.get('gold_coin').stack,
            hc.items.get('corpse').inventory.weight, hc.items.get('small_corpse').name];
    });
    expect(r[0]).toBeCloseTo(r[1]);
    expect(r.slice(2)).toEqual([3000, 100000, Infinity, 'corpse']);
});

test('items of a kind that stacks go into its stacks, up to a stack each, then new ones', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await addTestItems(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            counts = () => c.inventory.items.map(it => it.kind + ':' + it.count);
        g.addItem(c, g.makeItem('pebble', 2));
        const one = counts();
        g.addItem(c, g.makeItem('pebble', 5));
        const more = counts();
        // A named one doesn't stack.
        const odd = g.makeItem('pebble');
        odd.name = 'odd pebble';
        g.addItem(c, odd);
        return [one, more, counts(), g.countOf(c, 'pebble'), g.itemLabel(c.inventory.items[1]), g.itemLabel(odd)];
    });
    expect(r).toEqual([['pebble:2'], ['pebble:3', 'pebble:3', 'pebble:1'], ['pebble:3', 'pebble:3', 'pebble:1', 'pebble:1'], 8,
        '3 pebbles', 'odd pebble']);
});

test('an inventory\'s limits: capacity (a stack each), weight and volume; nothing goes in itself', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await addTestItems(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            box = g.makeItem('box'), inner = g.makeItem('box');
        const out = [g.addItem(box, g.makeItem('brick'))];          // 1000 g: over 600
        out.push(g.addItem(box, g.makeItem('pebble', 3)), g.addItem(box, g.makeItem('pebble', 1)));  // two stacks
        // No room for a third stack (the first limit it's over: a brick is too heavy too)
        out.push(g.addProblem(box, g.makeItem('brick')), g.addProblem(box, g.makeItem('pebble', 3)));
        out.push(g.fitCount(box, g.makeItem('pebble', 10)));          // only the second stack's room
        out.push(g.addItem(box, box), g.addItem(inner, g.makeItem('pebble')), g.addItem(box, inner));
        // The weight it holds counts against what holds it; the box's limits are its kind's.
        g.gameMap.rules.carryWeight = '100';
        out.push(g.addProblem(c, box), g.inventoryTotals({inventory:{items:[box]}}).weight, g.itemWeight(box));
        g.gameMap.rules.carryWeight = '1000000';
        g.gameMap.rules.carryVolume = '1999';
        out.push(g.addProblem(c, box));
        g.gameMap.rules.carryVolume = '1000000';
        // (No room of its own: nowhere to carry it, no hand to hold it in, Maynard, 12-15)
        c.dollMissing = ['doll/chest/arm#0', 'doll/chest/arm#1'];
        out.push(g.addProblem(c, box));
        delete c.dollMissing;
        return out;
    });
    expect(r).toEqual(['weight', '', '', 'capacity', 'capacity', 2, 'loop', '', 'capacity', 'weight', 104, 104, 'volume', 'capacity']);
});

test('a piece that dies leaves its corpse, named for it, holding what it had, it and every container in it open; a species can leave none', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        // (Its bags left whole: see below for what's torn up)
        for (const k of ['small_sack', 'belt_pouch']) hc.items.get(k).tatters = null;
        const g = hc.app.game, c = g.getPlayerCore(),
            e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin_reaver'),
            had = e.inventory.items.map(it => it.kind);
        // (A sack with a pouch in it, a pouch in that: Maynard, 12-20, all open)
        const sack = g.makeItem('small_sack'), pouch = g.makeItem('belt_pouch'), inner = g.makeItem('belt_pouch');
        g.addItem(inner, g.makeItem('gold_coin', 3), true);
        g.addItem(pouch, inner, true);
        g.addItem(sack, pouch, true);
        g.addItem(e, sack, true);
        had.push('small_sack');
        g.damage(e, 100, c);
        const ground = g.groundAt(1, 0).inventory.items,
            corpse = ground[0];
        // A creeper leaves a husk; with a corpse of "none", only what it had.
        g.addPiece('core', 'enemy', -1, 0);
        g.damage(g.pieceAt(-1, 0), 10);
        const husk = g.groundAt(-1, 0).inventory.items.map(it => it.name);
        hc.species.get('creeper').corpse = 'none';
        const bare = g.addPiece('core', 'enemy', 0, 1);
        g.addItem(bare, g.makeItem('dagger'), true);
        g.damage(bare, 10);
        delete hc.species.get('creeper').corpse;
        return {
            had, ground:ground.length, kind:corpse.kind, name:corpse.name, inside:corpse.inventory.items.map(it => it.kind),
            expanded:corpse.expanded, opened:[sack, pouch, inner].map(it => it.expanded),
            husk, bare:g.groundAt(0, 1).inventory.items.map(it => it.kind)
        };
    });
    // (Its traits' gear first, its background's, then its profile's own: Maynard, 12-14)
    expect(r.had).toContain('short_sword');
    expect(r).toMatchObject({
        ground:1, kind:'small_corpse', name:'goblin corpse', inside:r.had, expanded:true, opened:[true, true, true],
        husk:['creeper husk'], bare:['dagger']
    });
});

test('an enemy\'s plain bags and clothes come to one rag when it dies, what was in them loose; not yours, nor one well made (Maynard, 12-27)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        for (const k of ['small_sack', 'belt_pouch', 'breeches', 'quiver']) hc.items.get(k).tatters = {into:'rag', chance:100, count:null};
        for (const k of ['leather_belt', 'dagger']) hc.items.get(k).tatters = null;
        const dress = p => {
                // Breeches, coins in a pocket, and a belt in its loops with a pouch and a
                // flask in that; a sack held, a dagger in it; a quiver well made
                p.inventory.items = [];
                const [breeches, belt, pouch, sack, quiver, flask] = ['breeches', 'leather_belt', 'belt_pouch', 'small_sack', 'quiver', 'flask'].map(k => g.makeItem(k));
                g.addItem(p, breeches, true);
                g.equipAll(p);
                g.addItem(g.holdingParts(breeches)[0], g.makeItem('gold_coin', 3), true);
                g.addItem(p, belt, true);
                g.addItem(pouch, flask, true);
                g.addItem(belt, pouch, true);
                pouch.at = ['x'];
                pouch.equipped = true;
                g.addItem(sack, g.makeItem('dagger'), true);
                g.addItem(p, sack, true);
                quiver.quality = 'fine';
                g.addItem(p, quiver, true);
            },
            all = h => h.inventory.items.map(it => [it.kind, it.count, !!it.at, ...it.inventory && it.kind !== 'breeches' ? [all(it)] : []]),
            died = p => {
                g.damage(p, 100, c);
                return g.groundAt(p.x, p.y).inventory.items.find(it => it.remainsOf);
            },
            e = g.addPiece('core', 'enemy', 2, 0, null, 'goblin'), q = g.addPiece('core', 'player', 0, 2, c.id);
        dress(e);
        dress(q);
        out.enemy = all(died(e)).sort();
        out.yours = died(q).inventory.items.map(it => it.kind).sort();
        // (Never, at 0%)
        for (const k of ['small_sack', 'belt_pouch', 'breeches', 'quiver']) hc.items.get(k).tatters = {into:'rag', chance:0, count:null};
        const f = g.addPiece('core', 'enemy', -2, 0, null, 'goblin');
        dress(f);
        out.whole = died(f).inventory.items.map(it => it.kind).sort();
        return out;
    });
    const all = ['breeches', 'leather_belt', 'quiver', 'small_sack'];
    expect(r.enemy).toEqual([
        ['dagger', 1, false], ['flask', 1, false, []], ['gold_coin', 3, false], ['leather_belt', 1, false, []], ['quiver', 1, false, []], ['rag', 1, false]
    ]);
    expect(r.yours).toEqual(all);
    expect(r.whole).toEqual(all);
});

test('an enemy\'s leather and metal gear comes to scraps when it dies, some for each, a quarter and half of it left whole; magic, coins and flasks always are (Maynard, 12-27)', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, made = {boots:0, sword:0}, N = 400;
        for (let i = 0; i < N; i++) {
            const left = g.tearUp({id:100000 + i}, ['leather_boots', 'short_sword'].map(k => g.makeItem(k))).map(it => it.kind);
            made.boots += left.includes('leather_boots') ? 1 : 0;
            made.sword += left.includes('short_sword') ? 1 : 0;
        }
        out.boots = made.boots / N;
        out.sword = made.sword / N;
        const always = (...kinds) => {
            for (const k of kinds) if (hc.items.get(k).tatters) hc.items.get(k).tatters.chance = 100;
            const left = g.tearUp({id:1}, kinds.map(k => g.makeItem(k))).map(it => [it.kind, it.count]).sort();
            return left;
        };
        out.all = always('leather_boots', 'leather_gloves', 'dagger', 'small_sack', 'breeches');
        out.whole = always('gold_coin', 'dart', 'flask', 'canteen', 'water_skin', 'gold_ring', 'ring_of_fire', 'boots_of_shock_resistance',
            'helm_of_sonic_resistance', 'lantern').map(([k]) => k);
        out.wood = always('club', 'quarterstaff', 'spear', 'short_bow', 'torch');
        const [plate, n] = always('plate_armor')[0];
        out.plate = [plate, n >= 4 && n <= 6];
        const parse = tatters => !!hc.items.parse({name:'x', volume:1, weight:1, tatters}, 'x');
        out.parse = [{into:'rag', chance:50}, {into:'rag', chance:50, count:[1, 2]}, {into:'rag', chance:50, count:[2, 1]}, {into:'rag', chance:101},
            {chance:50}].map(parse);
        return out;
    });
    expect(r.boots).toBeGreaterThan(0.18);
    expect(r.boots).toBeLessThan(0.32);
    expect(r.sword).toBeGreaterThan(0.42);
    expect(r.sword).toBeLessThan(0.58);
    expect(r.all).toEqual([['leather_scraps', 2], ['metal_scraps', 1], ['rag', 1]]);
    expect(r.whole).toEqual(['boots_of_shock_resistance', 'canteen', 'dart', 'flask', 'gold_coin', 'gold_ring', 'helm_of_sonic_resistance', 'lantern',
        'ring_of_fire', 'water_skin']);
    expect(r.wood).toEqual([['torch', 1], ['wood_scraps', 4]]);
    expect(r.plate).toEqual(['metal_scraps', true]);
    expect(r.parse).toEqual([true, true, false, false, false]);
});

test('an enemy keeps the best of its melee weapons, with its bow, its darts; and has less of a background\'s food (Maynard, 12-27)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, list = hc.Items.parseItemList, out = {},
            weapons = p => p.inventory.items.filter(it => g.itemKind(it).category === 'weapon').map(it => it.kind).sort();
        hc.backgrounds.get('soldier').items = list([{kind:'rag', count:5, enemy:{count:1}}, {kind:'mushroom_jerky', count:3, enemy:{chance:0}}]);
        const goblin = hc.enemies.get('goblin'), make = (x, items) => {
            goblin.items = list(items);
            goblin.stats = {str:14}; // (strong enough for a spear)
            return g.addPiece('core', 'enemy', x, 5, null, 'goblin');
        };
        out.two = weapons(make(0, ['short_sword', 'dagger', 'short_sword', 'shovel']));
        out.archer = weapons(make(2, ['short_bow', 'dagger', 'club', {kind:'arrow', count:5}]));
        const e = make(4, ['spear', 'short_sword', {kind:'dart', count:4}]);
        out.thrower = weapons(e);
        e.backgrounds = [{id:'soldier', picked:false}];
        g.giveTraitItems(e);
        out.food = [g.countOf(e, 'rag'), g.countOf(e, 'mushroom_jerky')];
        const c = g.getPlayerCore();
        c.inventory.items = [];
        c.backgrounds = [{id:'soldier', picked:false}];
        g.giveTraitItems(c);
        out.yours = [g.countOf(c, 'rag'), g.countOf(c, 'mushroom_jerky')];
        out.bad = [{kind:'rag', enemy:3}, {kind:'rag', enemy:{chance:120}}, {kind:'rag', enemy:{count:-1}}].map(e => list([e]));
        return out;
    });
    expect(r).toEqual({
        two:['short_sword'], archer:['club', 'short_bow'], thrower:['dart', 'spear'], food:[1, 0], yours:[5, 3], bad:[null, null, null]
    });
});

test('your piece\'s corpse is named for it', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const name = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.damage(c, 100);
        return g.groundAt(c.x, c.y).inventory.items[0].name;
    });
    expect(name).toBe('corpse of Tess');
});

test('enemies carry what their profile gives them, rolled for each', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            jerky = Array.from({length:30}, (_, i) => g.countOf(g.addPiece('core', 'enemy', 3 + i, 5, null, 'goblin'), 'mold_cake')),
            reaver = g.addPiece('core', 'enemy', 0, 9, null, 'hobgoblin_reaver');
        return [Math.min(...jerky), Math.max(...jerky), reaver.inventory.items.filter(it => !g.isConsumable(g.itemKind(it))).map(it => it.kind),
            g.countOf(reaver, 'dagger')];
    });
    // (A goblin's mold cake, 0 to 2; not a reaver's dagger, from its background, with a long
    // sword of its own (Maynard, 12-27); not its food, which the data tunes. Its canteen in
    // its free hand: Maynard, 12-15.)
    expect(r.slice(0, 2)).toEqual([0, 2]);
    expect(r.slice(2)).toEqual([['long_sword', 'belt_pouch', 'canteen'], 0]);
});

test('your piece takes from the ground under it, and drops there, for the takeCost and dropCost rules\' points', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await addTestItems(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            ground = g.groundAt(c.x, c.y, true),
            box = g.makeItem('box'), pebbles = g.makeItem('pebble', 3), brick = g.makeItem('brick');
        g.addItem(box, pebbles);
        g.addItem(ground, box);
        g.addItem(ground, brick);
        const out = [];
        g.keepsTurn = () => true;   // (So the turn doesn't end once no piece has the points)
        // Out of the box on the ground: as much as it can carry (2 g: 2 of the 3).
        g.gameMap.rules.carryWeight = '2';
        out.push(g.takeProblem(c, brick.id), g.playerTake(c, pebbles.id), g.countOf(c, 'pebble'), g.countOf(box, 'pebble'), c.ap);
        c.ap = 20;
        out.push(g.takeProblem(c, pebbles.id));   // not the points: it costs 0.25
        g.gameMap.rules.carryWeight = '1000000';
        c.ap = g.apMax(c);
        out.push(g.playerTake(c, box.id), g.groundAt(c.x, c.y).inventory.items.map(it => it.kind));
        c.ap = g.apMax(c);
        // Dropping what's in something it carries (for what the rule says)
        g.gameMap.rules.dropCost = '0.5';
        out.push(g.playerDrop(c, pebbles.id), g.countOf(c, 'pebble'), g.countOf(g.groundAt(c.x, c.y), 'pebble'), c.ap);
        c.ap = g.apMax(c);
        out.push(g.dropProblem(c, 999), g.playerDrop(c, c.inventory.items[0].id));
        // The ground keeps nothing it doesn't hold.
        c.ap = g.apMax(c);
        for (const it of [...g.groundAt(c.x, c.y).inventory.items]) {
            c.ap = g.apMax(c);
            g.playerTake(c, it.id);
        }
        out.push(g.groundAt(c.x, c.y));
        return out;
    });
    expect(r).toEqual(['weight', true, 2, 1, 75, 'ap', true, ['brick'], true, 2, 1, 50, 'missing', true, undefined]);
});

test('inventories and what\'s on the ground are saved', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            corpse = g.makeItem('corpse');
        g.addItem(corpse, g.makeItem('dagger'));
        g.addItem(g.groundAt(3, 3, true), corpse);
        g.setGold(17);
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        const again = g.groundAt(3, 3).inventory.items[0];
        // Not shared with the save
        saved.maps[0].ground[0].inventory.items.length = 0;
        return [g.goldHeld(), again.kind, again.inventory.items[0].kind, g.nextItemId === saved.nextItemId,
            g.groundAt(3, 3).inventory.items.length];
    });
    expect(r).toEqual([17, 'corpse', 'dagger', true, 1]);
});

test('a save with a bad inventory is refused', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            saved = g.exportToObj();
        saved.pieces[0].inventory = {items:[{id:1, kind:'dagger', count:0}]};
        try {
            g.importFromObj(saved);
            return 'loaded';
        } catch (err) {
            return err.message;
        }
    });
    expect(r).toBe('Malformed game data');
});

test('weights and volumes show in the Units preference\'s units', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const out = [hc.formatWeight(2360), hc.formatVolume(300), hc.formatWeight(66500)];
        hc.settings.set('units', 'imperial');
        out.push(hc.formatWeight(2360), hc.formatVolume(3785.411784 * 2.5));
        hc.settings.set('units', 'metric');
        return out;
    });
    expect(r).toEqual(['2.36 kg', '0.3 L', '66.5 kg', '5.2 lb', '2.5 gal']);
});

test('the Inventory (I) shows what your piece carries and what\'s on the ground, what\'s in things shown with ▸; Take takes it', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            corpse = g.makeItem('corpse'), dagger = g.makeItem('dagger');
        c.inventory.items.length = 0;   // (not what an urchin starts with)
        corpse.name = 'goblin corpse';
        g.addItem(corpse, dagger);
        g.addItem(g.groundAt(c.x, c.y, true), corpse);
        g.setGold(12);
        g.keepsTurn = () => true;   // (So the turn doesn't end once no piece has the points)
        return {dagger:dagger.id, corpse:corpse.id, gold:c.inventory.items.find(it => it.kind === 'gold_coin').id};
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (What it carries, in its list; what's on its own hex, selected at first, in that's)
    await expect(invRow(page, ids.gold)).toContainText('12 gold coins');
    await expect(invRow(page, ids.corpse)).toContainText('goblin corpse');
    // What's in the corpse shows once it's expanded, and hides again.
    const toggle = page.locator(`[data-toggle="${ids.corpse}"]`);
    await expect(invRow(page, ids.dagger)).toHaveCount(0);
    await toggle.click();
    await expect(invRow(page, ids.dagger)).toBeVisible();
    await toggle.click();
    await expect(invRow(page, ids.dagger)).toHaveCount(0);
    // (The corpse keeps whether it's expanded.)
    expect(await page.evaluate(id => hc.app.game.findItem(hc.app.game.groundAt(0, 0), id).item.expanded, ids.corpse)).toBe(false);
    await toggle.click();
    // The corpse is too heavy (66.5 kg); the dagger in it can be taken (each its card's Take,
    // opened under its row: Maynard, 12-19; the corpse's, first there, open at first).
    await expect(page.locator(`.hc-rag-card[data-card="${ids.corpse}"]`)).toBeVisible();
    await expect(invBtn(page, ids.corpse, 'take')).toHaveClass(/disabled/);
    await expect(invBtn(page, ids.corpse, 'take')).toHaveAttribute('title', T('inv-why-weight'));
    await invRow(page, ids.dagger).click();
    await expect(invBtn(page, ids.dagger, 'take')).toHaveAttribute('title', 'Take dagger (as much as it can carry), for 0.25 action points.');
    await invBtn(page, ids.dagger, 'take').click();
    // It's carried now, held (the gold in the other hand: nothing else to carry them in,
    // Maynard, 12-15), to drop.
    await pick(page, ids.dagger);
    await expect(invBtn(page, ids.dagger, 'drop')).toHaveText(T('btn-drop'));
    await expect(invBtn(page, ids.dagger, 'drop')).toHaveAttribute('title', 'Drop dagger (held, right hand) on the ground here, for 0.15 action points.');
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().ap)).toBe(75);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [c.inventory.items.map(it => it.kind), g.groundAt(c.x, c.y).inventory.items[0].inventory.items.length];
    });
    expect(r).toEqual([['gold_coin', 'dagger'], 0]);
    await button(page, CLOSE).click();
    await expect(sheetTab(page, 'inventory')).toBeHidden();
});

test('pointing at a cell with things on the ground says what they are', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.addItem(g.groundAt(2, 0, true), g.makeItem('gold_coin', 7));
        g.addItem(g.groundAt(2, 0), g.makeItem('club'));
        hc.view.draw();
    });
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    await expect(page.getByText('On the ground: 7 gold coins, club')).toBeVisible();
});

// ---- Containers: fixtures with an inventory; transfer; take all ----

/*  A chest (open, unless shut) at (1, 0), next to the core, holding a dagger and 5 gold
    coins, and a table under the core holding a belt pouch. Returns their ids. */
const putContainers = (page, shut = false) => page.evaluate(shut => {
    const g = hc.app.game,
        put = (x, y, subtype) => {
            const f = g.makeFixture(x, y, subtype, () => 0, 'feature');   // (0: no contents)
            f.revealedAt = g.turn;
            g.gameMap.fixtures.set(g.key(x, y), f);
            return f;
        },
        chest = put(1, 0, 'chest'),
        table = put(0, 0, 'table'),
        dagger = g.makeItem('dagger'), coins = g.makeItem('gold_coin', 5), pouch = g.makeItem('belt_pouch');
    chest.state.open = !shut;
    coins.left = true;  // (So your piece doesn't auto-collect them: see Collect.js)
    g.addItem(chest, dagger);
    g.addItem(chest, coins);
    g.addItem(table, pouch);
    hc.view.draw();
    return {dagger:dagger.id, coins:coins.id, pouch:pouch.id};
}, shut);

test('containers: a chest, cabinet and table hold things, start with their contents, and can be got at from next to them', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await putContainers(page);
    const r = await page.evaluate(ids => {
        const g = hc.app.game, c = g.getPlayerCore(),
            full = g.makeFixture(5, 5, 'chest', () => 0.999, 'feature'),
            out = [hc.fixtures.get('chest').inventory.capacity, full.inventory.items.map(it => it.kind + ':' + it.count)];
        out.push(g.reachHolders(c).map(t => t.ref + (t.dir >= 0 ? '@' + t.dir : '')));
        out.push(g.playerTake(c, ids.dagger), g.countOf(c, 'dagger'));
        // Shut, it can't be got at.
        c.ap = g.apMax(c);
        g.fixtureAt(1, 0).state.open = false;
        out.push(g.takeProblem(c, ids.coins), g.transferProblem(c, ids.pouch, 'fixture:1,0'));
        return out;
    }, ids);
    expect(r).toEqual([20, ['gold_coin:40', 'dagger:1', 'short_sword:1', 'belt_pouch:1', 'leather_armor:1', 'iron_helm:1'],
        ['piece', 'ground', 'fixture:0,0', 'fixture:1,0@1'], true, 1, 'missing', 'nowhere']);
});

test('a container that\'s broken leaves what was in it on the ground', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await putContainers(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        g.removeFixture(g.fixtureAt(1, 0));
        return [g.fixtureAt(1, 0)?.subtype, g.groundAt(1, 0).inventory.items.map(it => g.itemLabel(it))];
    });
    expect(r).toEqual([undefined, ['dagger', '5 gold coins']]);
});

test('transfer puts a thing in any holder the piece can get at, for the transferCost rule\'s points', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await putContainers(page);
    const r = await page.evaluate(ids => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        // From the chest into the pouch on the table, then the pouch (with them) into the chest
        out.push(g.playerTransfer(c, ids.coins, ids.pouch), g.countOf(g.fixtureAt(0, 0), 'gold_coin'), c.ap);
        out.push(g.transferProblem(c, ids.pouch, ids.pouch), g.transferProblem(c, ids.coins, ids.pouch));
        out.push(g.playerTransfer(c, ids.pouch, 'fixture:1,0'), g.countOf(g.fixtureAt(1, 0), 'gold_coin'));
        // The rule
        g.gameMap.rules.transferCost = '2';
        out.push(g.playerTransfer(c, ids.dagger, 'ground'), c.ap);
        c.ap = 100;
        out.push(g.transferProblem(c, ids.dagger, 'piece'));
        return out;
    }, ids);
    expect(r).toEqual([true, 5, 975, 'loop', 'there', true, 5, true, 750, 'ap']);
});

test('take all takes what\'s in a holder, a thing at a time, while the points last', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await putContainers(page);
    const r = await page.evaluate(ids => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.keepsTurn = () => true;   // (So the turn doesn't end once no piece has the points)
        c.ap = 40;      // one take (0.25)
        out.push(g.playerTakeAll(c, 'fixture:1,0'), g.countOf(c, 'dagger'), g.countOf(c, 'gold_coin'), c.ap);
        c.ap = 100;
        out.push(g.playerTakeAll(c, 'fixture:1,0'), g.countOf(c, 'gold_coin'), c.ap);
        out.push(g.takeAllProblem(c, 'fixture:1,0'), g.takeAllProblem(c, 'piece'), g.takeAllProblem(c, ids.pouch));
        return out;
    }, ids);
    expect(r).toEqual([true, 1, 0, 15, true, 5, 75, 'empty', 'nowhere', 'empty']);
});

test('containers and what\'s in them are saved', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await putContainers(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        const chest = g.gameMap.fixtures.get(g.key(1, 0));
        saved.maps[0].fixtures.find(f => f.subtype === 'chest').inventory.items.length = 0;
        return [chest.state.open, chest.inventory.items.map(it => g.itemLabel(it))];
    });
    expect(r).toEqual([true, ['dagger', '5 gold coins']]);
});

test('the Inventory: the containers near, each on its hex, a shut one saying so; Put…, then Esc, moves nothing; it stays open as turns end', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await putContainers(page, true);
    await page.keyboard.press('i');
    const table = page.getByText(T('inv-fixture-here', readName('environs.json5', 'fixtures', 'table')), {exact:true});
    // (The piece's own hex, selected at first: the table under it, the pouch on it)
    await expect(table).toBeVisible();
    await expect(invRow(page, ids.pouch)).toBeVisible();
    // (East: the chest, shut, what's in it not shown)
    await page.locator('[data-hex="1"]').click();
    await expect(page.getByText('Chest (east)', {exact:true})).toBeVisible();
    await expect(page.getByText(T('inv-shut'), {exact:true})).toBeVisible();
    await expect(invRow(page, ids.dagger)).toHaveCount(0);
    // The pouch: Put… (Maynard, 12-19: Move… as was), lit, then Esc, which stops it, the
    // dialog staying open
    await page.locator('[data-hex="-1"]').click();
    await invRow(page, ids.pouch).click();
    const move = putBtn(page, ids.pouch);
    await move.click();
    await expect(move).toHaveClass(/lit/);
    await expect(said(page)).toContainText('belt pouch');
    await expect(said(page)).toContainText('[somewhere].');
    await page.keyboard.press('Escape');
    await expect(move).not.toHaveClass(/lit/);
    await sayClosed(page);
    await expect(table).toBeVisible();
    // Taken: that used the core's last points, so the turn ended: still open, a turn on.
    await invBtn(page, ids.pouch, 'take').click();
    await expect.poll(() => page.evaluate(() => hc.app.game.turn)).toBe(2);
    await expect(table).toBeVisible();
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().inventory.items.map(it => it.kind))).toEqual(['belt_pouch']);
    await button(page, CLOSE).click();
    await expect(table).toBeHidden();
});

test('what\'s on the ground next to a piece can be got at, all of it, and things put there', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        c.inventory.items.length = 0;
        const corpse = g.makeItem('corpse'), dagger = g.makeItem('dagger'), loose = g.makeItem('club'), far = g.makeItem('corpse');
        g.addItem(corpse, dagger);
        g.addItem(g.groundAt(1, 0, true), corpse);
        g.addItem(g.groundAt(1, 0), loose);
        g.addItem(g.groundAt(2, 0, true), far);
        out.push(g.reachHolders(c).filter(t => t.ref.startsWith('near:')).map(t => t.ref + '@' + t.dir));
        out.push(!!g.reachItem(c, dagger.id), !!g.reachItem(c, loose.id), !!g.reachItem(c, far.id));
        // Onto the ground there, or into the corpse
        out.push(g.transferProblem(c, dagger.id, 'near:1,0'), g.takeAllProblem(c, 'near:1,0'));
        out.push(g.playerTake(c, dagger.id), g.playerTransfer(c, dagger.id, corpse.id), g.playerTake(c, corpse.id) || g.takeProblem(c, corpse.id));
        // Taken away, the ground there is let go of (once nothing's left)
        g.findItem(g.groundAt(1, 0), loose.id);
        return out;
    });
    expect(r).toEqual([['near:1,0@1'], true, true, false, '', '', true, true, 'weight']);
});

test('the open ground next to the piece, with nothing on it too, is somewhere to put things: a hex to Put something on', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), dagger = g.makeItem('dagger');
        g.keepsTurn = () => true;   // (So the turn doesn't end once no piece has the points)
        c.inventory.items.length = 0;
        g.addItem(c, dagger);
        // (A wall to the west: not open ground)
        g.gameMap.terrain.set(g.key(-1, 0), g.makeWall(-1, 0, 'stone_wall'));
        hc.view.draw();
        return dagger.id;
    });
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), near = o => g.reachHolders(c, o)
            .filter(t => t.ref.startsWith('near:')).map(t => t.ref + (t.empty ? ' empty' : ''));
        return {plain:near(), empty:near({empty:true})};
    });
    // (Not there unless asked for: the Inventory asks, for its hexes)
    expect(r.plain).toEqual([]);
    expect(r.empty).toEqual(['near:1,-1 empty', 'near:1,0 empty', 'near:0,1 empty', 'near:-1,1 empty', 'near:0,-1 empty']);
    await page.keyboard.press('i');
    // (Every hex but the wall's takes what's put there: the piece's own, and five round it)
    await expect(page.locator('[data-hex][data-drop^="hex:"]')).toHaveCount(6);
    await expect(page.locator('[data-hex="4"]')).not.toHaveAttribute('data-drop', /./);
    await pick(page, id);
    await putBtn(page, id).click();
    await page.locator('[data-hex="1"]').click();
    expect(await page.evaluate(() => hc.app.game.groundAt(1, 0)?.inventory.items.map(it => it.kind))).toEqual(['dagger']);
    // (East, selected: its ground, with the dagger on it)
    await page.locator('[data-hex="1"]').click();
    await expect(page.getByText(T('inv-fixture-near', T('inv-ground-name'), T('dir-1')), {exact:true})).toBeVisible();
    await expect(invRow(page, id)).toBeVisible();
});

test('a flask can be drunk from as it is', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory.items.length = 0;
        const flask = g.makeItem('flask'), dry = g.makeItem('flask');
        g.addItem(c, flask);
        g.addItem(c, dry);
        g.addItem(flask, g.makeItem('water', 250));
        g.setNeed(c, 'thirst', 0);
        return [g.consumeProblem(c, dry.id), g.playerConsume(c, flask.id), flask.inventory.items.length, g.needValue(c, 'thirst') > 0];
    });
    expect(r).toEqual(['empty', true, 0, true]);
});

test('I opens the Inventory and closes it; Shift+I does neither (Maynard, 12-16: it\'s free); the piece\'s menu\'s Inventory opens it', async ({page}) => {
    await startGame(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
    });
    const title = sheetTab(page, 'inventory');
    await page.keyboard.press('i');
    await expect(title).toBeVisible();
    await page.keyboard.press('Shift+I');
    await expect(title).toBeVisible();
    await page.keyboard.press('i');
    await expect(title).toBeHidden();
    await page.keyboard.press('Shift+I');
    await expect(title).toBeHidden();
    await page.keyboard.press('i');
    await expect(title).toBeVisible();
    await page.keyboard.press('i');
    await openMenu(page);
    await menuItem(page, T('btn-inventory')).click();
    await expect(title).toBeVisible();
});

test('stepping into a chest opens it (an action) and the Inventory, at its hex, what\'s first in it selected; never breaks it; open, just the Inventory', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await putContainers(page, true);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.apPool = '3';
        g.getPlayerCore().ap = 300;
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
    });
    const chest = () => page.evaluate(() => {
        const g = hc.app.game, f = g.gameMap.fixtures.get(hc.cellKey(1, 0)), c = g.getPlayerCore();
        return [f.state.open, f.hp, c.ap, c.x, c.y];
    });
    const [, hp] = await chest();
    const title = sheetTab(page, 'inventory'),
        opened = async () => {
            await expect(title).toBeVisible();
            // (East's: the chest, and its dagger, selected, its card's Take)
            await expect(page.getByText('Chest (east)', {exact:true})).toBeVisible();
            await expect(invRow(page, ids.dagger)).toHaveClass(/\bsel\b/);
            await expect(invBtn(page, ids.dagger, 'take')).toBeVisible();
        };
    await page.mouse.click(...await cellOnPage(page, 1, 0));
    await opened();
    expect(await chest()).toEqual([true, hp, 200, 0, 0]);
    await page.keyboard.press('i');
    await expect(title).toBeHidden();
    await page.mouse.click(...await cellOnPage(page, 1, 0));    // open already: no points
    await opened();
    expect(await chest()).toEqual([true, hp, 200, 0, 0]);
});

test('an inventory lists what\'s equipped first, then by category', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const order = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory = {items:[]};
        hc.items.get('chain_shirt').equip.cost = 1;   // (pinned: the data tunes it; clearBoard gives a point)
        for (const kind of ['mushroom_jerky', 'gold_coin', 'dagger', 'chain_shirt', 'flask', 'iron_helm', 'club']) {
            g.addItem(c, g.makeItem(kind), true);
        }
        g.playerEquip(c, c.inventory.items.find(it => it.kind === 'chain_shirt').id);
        return g.inventoryOrder(c).map(({item, group}) => item.kind + ':' + group);
    });
    expect(order).toEqual([
        'chain_shirt:equipped', 'dagger:weapon', 'club:weapon', 'iron_helm:armor', 'mushroom_jerky:food', 'flask:drink',
        'gold_coin:money'
    ]);
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (Each row's name, in what it carries)
    const rows = await page.locator('.hc-rag-lrow[data-side="a"] .label').allTextContents();
    expect(rows.map(t => t.split(' ')[0])).toEqual(['chain', 'dagger', 'club', 'iron', 'mushroom', 'flask', 'gold']);
});

test('the Inventory\'s headings sort every list, what\'s equipped first and what\'s in a thing under it',
    async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // What the core carries, by kind, sorted by weight (lightest first) and by name (Z to A), what's equipped
    // first; the pouch, expanded, holding 3 gold coins.
    const expected = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory = {items:[]};
        hc.items.get('chain_shirt').equip.cost = 1;   // (pinned: the data tunes it; clearBoard gives a point)
        for (const kind of ['mushroom_jerky', 'dagger', 'chain_shirt', 'flask', 'iron_helm', 'club', 'belt_pouch']) {
            g.addItem(c, g.makeItem(kind), true);
        }
        g.playerEquip(c, c.inventory.items.find(it => it.kind === 'chain_shirt').id);
        const pouch = c.inventory.items.find(it => it.kind === 'belt_pouch');
        g.addItem(pouch, g.makeItem('gold_coin', 3), true);
        pouch.expanded = true;
        const rest = c.inventory.items.filter(it => !it.equipped),
            kinds = list => ['chain_shirt', ...list.flatMap(it => it === pouch ? [it.kind, 'gold_coin'] : [it.kind])];
        return {
            weight:kinds([...rest].sort((a, b) => g.itemWeight(a) - g.itemWeight(b))),
            name:kinds([...rest].sort((a, b) => g.itemLabel(b).localeCompare(g.itemLabel(a))))
        };
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (The kinds of the rows, in order, in what the core carries)
    const kinds = () => page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            all = [...c.inventory.items, ...c.inventory.items.flatMap(it => it.inventory?.items ?? [])],
            byId = new Map(all.map(it => [String(it.id), it.kind]));
        return [...document.querySelectorAll('.hc-rag-lrow[data-side="a"]')].map(r => byId.get(r.dataset.item));
    });
    const sortBy = id => page.locator(`.hc-rag-lhead [data-sort="${id}"]`).click();
    await sortBy('weight');
    await expect.poll(kinds).toEqual(expected.weight);
    await sortBy('name');
    await sortBy('name');
    await expect.poll(kinds).toEqual(expected.name);
    // It stays sorted so when the dialog opens again.
    await page.keyboard.press('i');
    await page.keyboard.press('i');
    await expect.poll(kinds).toEqual(expected.name);
    // The pouch shows how many things are in it, of the most it holds; the chain shirt, its
    // weight, all of it (Maynard, 12-15: no easing, equipped), no tooltip.
    const shown = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {formatWeight} = hc,
            pouch = c.inventory.items.find(it => it.kind === 'belt_pouch'),
            shirt = c.inventory.items.find(it => it.kind === 'chain_shirt');
        return {
            count:'1/' + g.inventoryLimits(pouch).capacity, pouch:pouch.id,
            full:formatWeight(g.itemWeight(shirt)), shirt:shirt.id
        };
    });
    await expect(invRow(page, shown.pouch)).toContainText(shown.count);
    await expect(invRow(page, shown.shirt).locator('.num').first()).toHaveText(shown.full);
    await expect(invRow(page, shown.shirt).locator('.num').first()).not.toHaveAttribute('title', /./);
    // What's equipped can't be dropped (it's unequipped first).
    await pick(page, shown.shirt);
    await expect(invBtn(page, shown.shirt, 'unequip')).toBeVisible();
    await expect(invBtn(page, shown.shirt, 'drop')).toHaveCount(0);
});

test('Space in the Inventory ends the turn, and it stays open; no button takes Space', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const turn = () => page.evaluate(() => hc.app.game.turn);
    const title = sheetTab(page, 'inventory');
    await page.keyboard.press('i');
    await expect(title).toBeVisible();
    const before = await turn();
    // (With its Character tab focused, which Space would have clicked: Maynard, 12-18)
    await tabBtn(page, 'character').focus();
    await page.keyboard.press('Space');
    await expect.poll(turn).toBe(before + 1);
    await expect(title).toBeVisible();
    await expect(sheetTab(page, 'character')).toHaveCount(0);
});

test('the Inventory\'s lists keep their scroll after an action', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ground = g.groundAt(c.x, c.y, true);
        g.gameMap.rules.apPool = '9';
        c.ap = 900;
        for (let i = 0; i < 40; i++) g.addItem(ground, g.makeItem('dagger'), true);   // (a row each)
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (What's on the hex: its own area, scrolled to its bottom; its list's rows, Maynard, 12-20)
    const area = page.locator('.hc-rag-area .hc-rag-scroll'),
        scrollTop = () => area.evaluate(el => el.scrollTop);
    await area.evaluate(el => {
        el.scrollTop = el.scrollHeight;
    });
    const top = await scrollTop();
    expect(top).toBeGreaterThan(50);
    await area.locator('.hc-rag-lrow').last().click();
    await page.locator('.hc-rag-card[data-side="b"] [data-act="take"]').click();
    await expect.poll(() => page.evaluate(() => hc.app.game.getPlayerCore().inventory.items.length)).toBeGreaterThan(0);
    // (As far as it can be: Maynard, 12-20, one list, what's taken gone from its foot)
    const most = await area.evaluate(el => el.scrollHeight - el.clientHeight);
    expect(await scrollTop()).toBeGreaterThan(Math.min(top, most) - 60);
});

test('H and I switch between the Inventory and the character sheet\'s Character (Maynard, 12-18: its tabs); H, on it, closes the sheet', async ({page}) => {
    await startGame(page);
    const inventory = sheetTab(page, 'inventory'), character = sheetTab(page, 'character');
    await page.keyboard.press('i');
    await expect(inventory).toBeVisible();
    await page.keyboard.press('h');
    await expect(inventory).toBeHidden();
    await expect(character).toBeVisible();
    await page.keyboard.press('i');
    await expect(inventory).toBeVisible();
    await expect(character).toBeHidden();
    await page.keyboard.press('h');
    await expect(character).toBeVisible();
    // Not while typing (its name)
    await page.locator('.myt-CharacterSheet input').first().focus();
    await page.keyboard.press('h');
    await expect(character).toBeVisible();
    await page.locator('.myt-CharacterSheet button').last().focus();
    await page.keyboard.press('h');
    await expect(page.locator('.myt-CharacterSheet')).toBeHidden();
    await expect(inventory).toBeHidden();
});

test('the Inventory shows all that\'s on the ground next to the piece, not just corpses, on its hex', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, ground = g.groundAt(1, 0, true), dagger = g.makeItem('dagger'), canteen = g.makeItem('canteen');
        g.addItem(ground, dagger, true);
        g.addItem(ground, canteen, true);
        return [dagger.id, canteen.id];
    });
    await page.keyboard.press('i');
    await page.locator('[data-hex="1"]').click();
    await expect(page.getByText(T('inv-fixture-near', T('inv-ground-name'), T('dir-1')), {exact:true})).toBeVisible();
    for (const id of ids) await expect(invRow(page, id)).toBeVisible();
});

test('taking, dropping or putting some of a stack: how many is said in the sentence, Maynard, 12-19, not asked in a dialog (all, with Shift)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.dropCost = g.gameMap.rules.takeCost = g.gameMap.rules.transferCost = '0';
        g.setGold(100);
        return g.getPlayerCore().inventory.items.find(i => i.kind === 'gold_coin').id;
    });
    const counts = () => page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            n = h => (h?.inventory?.items ?? []).filter(i => i.kind === 'gold_coin').reduce((t, i) => t + i.count, 0);
        return [n(c), n(g.groundAt(c.x, c.y))];
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // Drop (its card's): said, how many open, at all of them, to change; Do it
    await pick(page, id);
    await invBtn(page, id, 'drop').click();
    await expect.poll(() => saidText(page)).toMatch(/^Drop 100 of the gold coins in your (left|right) hand\./);
    const input = page.locator('[data-say="ml"]');
    await expect(input).toHaveValue('100');
    // (In the words, Maynard, 12-20: focused, to type over)
    await expect(input).toHaveAttribute('aria-label', T('say-how-many'));
    await expect(input).toBeFocused();
    await input.fill('30');
    await expect.poll(() => saidText(page)).toMatch(/^Drop 30 of the gold coins/);
    expect(await counts()).toEqual([100, 0]);
    await page.locator('[data-say="do"]').click();
    expect(await counts()).toEqual([70, 30]);
    await sayClosed(page);
    // (Esc: nothing done)
    await invBtn(page, id, 'drop').click();
    await expect.poll(() => saidText(page)).toMatch(/^Drop 70 of the gold coins/);
    await page.keyboard.press('Escape');
    await sayClosed(page);
    expect(await counts()).toEqual([70, 30]);
    // Take, with Shift: all of them, unasked
    const ground = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return g.groundAt(c.x, c.y).inventory.items[0].id;
    });
    await pick(page, ground);
    await invBtn(page, ground, 'take').click({modifiers:['Shift']});
    expect(await counts()).toEqual([100, 0]);
    // Put…, then where it goes: how many said once there's somewhere (no more than fit
    // there), At once or not
    expect(await page.evaluate(id => hc.app.game.moveCount(hc.app.game.getPlayerCore(), id, 'ground'), id))
        .toEqual({count:100, fits:100});
    await pick(page, id);
    await putBtn(page, id).click();
    await page.locator('[data-hex="-1"]').click();
    await expect.poll(() => saidText(page)).toMatch(/^Drop 100 of the gold coins/);
    await input.fill('5');
    await page.locator('[data-say="do"]').click();
    expect(await counts()).toEqual([95, 5]);
});

test('the Inventory keeps the focus once how many of a stack is chosen and it\'s done; a row lightens under the pointer', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.dropCost = '0';
        g.setGold(100);
        return g.getPlayerCore().inventory.items.find(i => i.kind === 'gold_coin').id;
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    const row = invRow(page, id), lighter = () => row.evaluate(el => getComputedStyle(el).backgroundImage);
    await page.mouse.move(0, 0);
    expect(await lighter()).toBe('none');
    await row.hover();
    expect(await lighter()).not.toBe('none');
    await row.click();
    await invBtn(page, id, 'drop').click();
    await expect(page.locator('[data-say="do"]')).toBeVisible();
    await page.locator('[data-say="do"]').click();
    await sayClosed(page);
    // (Esc now closes the Inventory: the focus is in it)
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(sheetTab(page, 'inventory')).toBeHidden();
});

test('walking an inventory: each item, at any depth, before what\'s in it', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pouch = g.makeItem('belt_pouch'), vial = g.makeItem('vial'),
            out = [];
        g.addItem(vial, g.makeLiquid('water', 10), true);
        g.addItem(pouch, vial, true);
        g.addItem(pouch, g.makeItem('dart', 3), true);
        const holder = {inventory:{items:[pouch, g.makeItem('rag')]}};
        g.eachItem(holder, (it, within) => out.push(it.kind + ' in ' + (within === holder ? 'holder' : within.kind)));
        g.eachItem(c.body, () => {});
        g.eachItem(null, () => out.push('none'));
        return out;
    });
    expect(r).toEqual(['belt_pouch in holder', 'vial in belt_pouch', 'liquid in vial', 'dart in belt_pouch', 'rag in holder']);
});

test('every item kind has an icon (Maynard, 12-16): its own, else its subcategory\'s, else its category\'s, each an SVG in img/icons; one with none, a box', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, icon = kind => g.inventoryIcon(g.makeItem(kind));
        return {
            kinds:hc.items.list().filter(k => k.category !== 'doll').map(k => [k.id, k.inventoryIcon]),
            some:Object.fromEntries([
                'dagger', 'long_sword', 'club', 'quarterstaff', 'spear', 'dart', 'sling', 'short_bow', 'crossbow', 'pickaxe',
                'arrow', 'piercing_arrow', 'sling_stone', 'bolt', 'leather_armor', 'leather_boots', 'chain_shirt', 'iron_helm', 'wooden_shield',
                'canteen', 'flask', 'mushroom_jerky', 'bandage', 'tinker_kit', 'rock', 'pebbles', 'backpack', 'small_sack',
                'quiver', 'robe', 'gold_coin', 'small_corpse', 'bones',
                'small_scabbard', 'huge_scabbard', 'crossbow_holster', 'carrying_strap', 'silver_ring', 'gold_ring', 'brooch'
            ].map(k => [k, icon(k)])),
            none:g.inventoryIcon({kind:'no_such_thing'})
        };
    });
    expect(r.kinds.filter(([, name]) => !name)).toEqual([]);
    expect([...new Set([...r.kinds.map(([, name]) => name), 'package'])]
        .filter(name => !fs.existsSync(path.join(ROOT, 'img', 'icons', name + '.svg')))).toEqual([]);
    expect(r.some).toEqual({
        // (Weapons by subcategory; a pickaxe its own)
        dagger:'dagger', long_sword:'sword', club:'club', quarterstaff:'staff', spear:'spear', dart:'dart', sling:'sling',
        short_bow:'bow-arrow', crossbow:'crossbow', pickaxe:'pickaxe',
        // (Ammo by its subcategory: stone, arrow, bolt)
        arrow:'arrow', piercing_arrow:'arrow', sling_stone:'stone', bolt:'bolt',
        // (Armor by subcategory; boots and a helm their own)
        leather_armor:'padded-coat', leather_boots:'boot', chain_shirt:'breastplate', iron_helm:'helm', wooden_shield:'shield',
        canteen:'droplet', flask:'flask-round', mushroom_jerky:'muffin', bandage:'bandage', tinker_kit:'wrench', rock:'stone',
        pebbles:'granules', backpack:'backpack', small_sack:'sack', quiver:'quiver', robe:'shirt', gold_coin:'coins',
        // (What extends a corpse, its category's)
        small_corpse:'skull', bones:'bone',
        // (Sheaths their own; jewelry a ring, by its category, a brooch its own: Maynard, 12-16)
        small_scabbard:'scabbard', huge_scabbard:'scabbard', crossbow_holster:'holster', carrying_strap:'strap', silver_ring:'ring', gold_ring:'ring',
        brooch:'brooch'
    });
    expect(r.none).toBe('package');
});

test('the Inventory\'s rows have each thing\'s icon before its name, its type the icon\'s tooltip; there\'s no Type column (Maynard, 12-16)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), dagger = g.makeItem('dagger'), arrows = g.makeItem('arrow', 5);
        c.inventory.items = [];
        g.addItem(c, dagger, true);
        g.addItem(g.groundAt(c.x, c.y, true), arrows, true);
        return {dagger:dagger.id, arrows:arrows.id};
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    const icon = id => invRow(page, id).locator('.hc-item-icon');
    await expect(icon(ids.dagger)).toHaveAttribute('style', /icons\/dagger\.svg/);
    await expect(icon(ids.dagger)).toHaveAttribute('title', T('cat-weapon'));
    await expect(icon(ids.arrows)).toHaveAttribute('style', /icons\/arrow\.svg/);
    await expect(icon(ids.arrows)).toHaveAttribute('title', T('cat-ammo'));
    await expect(page.getByText('Type', {exact:true}).filter({visible:true})).toHaveCount(0);
});
