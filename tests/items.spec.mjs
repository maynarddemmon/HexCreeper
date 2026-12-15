import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, button, T, INVENTORY_TITLE, SHEET_TITLE, readName, CLOSE} from './helpers.mjs';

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
        g.gameMap.rules.carryCapacity = '0';
        out.push(g.addProblem(c, box));
        return out;
    });
    expect(r).toEqual(['weight', '', '', 'capacity', 'capacity', 2, 'loop', '', 'capacity', 'weight', 104, 104, 'volume', 'capacity']);
});

test('a piece that dies leaves its corpse, named for it, holding what it had; a species can leave none', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin_reaver'),
            had = e.inventory.items.map(it => it.kind);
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
            expanded:corpse.expanded,
            husk, bare:g.groundAt(0, 1).inventory.items.map(it => it.kind)
        };
    });
    // (Its traits' gear first, its background's, then its profile's own: Maynard, 12-14)
    expect(r.had).toContain('short_sword');
    expect(r).toMatchObject({
        ground:1, kind:'small_corpse', name:'goblin corpse', inside:r.had, expanded:true, husk:['creeper husk'], bare:['dagger']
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
        return [Math.min(...jerky), Math.max(...jerky), reaver.inventory.items.filter(it => !g.isConsumable(g.itemKind(it))).map(it => it.kind)];
    });
    // (A goblin's mold cake, 0 to 2; a reaver's dagger too, from its background, before its
    // own (Maynard, 12-14: a background's a trait); not its food, which the data tunes.)
    expect(r.slice(0, 2)).toEqual([0, 2]);
    expect(r[2]).toEqual(['canteen', 'dagger', 'long_sword', 'belt_pouch']);
});

test('placing a piece spends gold from what its parent carries first, then the others\'', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(10);
        g.playerPlace(1, 0, c);              // 5
        const p = g.pieceAt(1, 0);
        g.giveItem(p, g.makeItem('gold_coin', 3));
        g.playerPlace(2, 0, p);              // 5: p's 3, then 2 of the core's
        return [g.countOf(c, 'gold_coin'), g.countOf(p, 'gold_coin'), g.goldHeld(), g.placeCost(), g.canAffordPlace()];
    });
    expect(r).toEqual([3, 0, 3, 6, false]);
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

test('the Inventory dialog (I) lists what your piece carries and what\'s on the ground, what\'s in things shown with ▸; Take takes it', async ({page}) => {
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
        return {dagger:dagger.id, corpse:corpse.id};
    });
    await page.keyboard.press('i');
    const dialog = page.locator('body');
    await expect(dialog.getByText(INVENTORY_TITLE)).toBeVisible();
    await expect(dialog.getByText('12 gold coins')).toBeVisible();
    await expect(dialog.getByText('goblin corpse')).toBeVisible();
    // What's in the corpse shows once it's expanded, and hides again.
    const btn = (id, action) => page.locator(`[data-item="${id}"][data-action="${action}"]`);
    await expect(dialog.getByText('dagger', {exact:true}).filter({visible:true})).toHaveCount(0);
    await btn(ids.corpse, 'toggle').click();
    await expect(dialog.getByText('dagger', {exact:true}).filter({visible:true})).toBeVisible();
    await btn(ids.corpse, 'toggle').click();
    await expect(dialog.getByText('dagger', {exact:true}).filter({visible:true})).toHaveCount(0);
    // (The corpse keeps whether it's expanded.)
    expect(await page.evaluate(id => hc.app.game.findItem(hc.app.game.groundAt(0, 0), id).item.expanded, ids.corpse)).toBe(false);
    await btn(ids.corpse, 'toggle').click();
    // The corpse is too heavy (66.5 kg); the dagger in it can be taken.
    await expect(btn(ids.corpse, 'take')).toHaveClass(/disabled/);
    await expect(btn(ids.corpse, 'take')).toHaveAttribute('title', T('inv-why-weight'));
    await expect(btn(ids.dagger, 'take')).toHaveAttribute('title', 'Take dagger (as much as it can carry), for 0.25 action points.');
    await btn(ids.dagger, 'take').click();
    // It's carried now, to drop.
    await expect(btn(ids.dagger, 'drop')).toHaveAttribute('aria-label', T('btn-drop'));
    await expect(btn(ids.dagger, 'drop')).toHaveAttribute('title', 'Drop dagger on the ground here, for 0.15 action points.');
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().ap)).toBe(75);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [c.inventory.items.map(it => it.kind), g.groundAt(c.x, c.y).inventory.items[0].inventory.items.length];
    });
    expect(r).toEqual([['gold_coin', 'dagger'], 0]);
    await button(page, CLOSE).click();
    await expect(dialog.getByText(INVENTORY_TITLE)).toBeHidden();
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
        g.gameMap.rules.placeCost = '0';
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

test('the Inventory dialog: containers near, Transfer\'s Here, and it stays open as turns end', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const ids = await putContainers(page, true);
    await page.keyboard.press('i');
    const btn = (attrs, action) => page.locator(`[${attrs}][data-action="${action}"]`);
    await expect(page.getByText(T('inv-fixture-here', readName('environs.json5', 'fixtures', 'table')))).toBeVisible();
    await expect(page.getByText('Chest (east)')).toBeVisible();
    await expect(page.getByText(T('inv-shut'))).toBeVisible();
    // A container fixture's ▾ hides what's in it, and it keeps that.
    await expect(page.getByText('belt pouch', {exact:true})).toBeVisible();
    await btn('data-holder="fixture:0,0"', 'toggle').click();
    await expect(page.getByText('belt pouch', {exact:true})).toHaveCount(0);
    expect(await page.evaluate(() => hc.app.game.fixtureAt(0, 0).expanded)).toBe(false);
    await btn('data-holder="fixture:0,0"', 'toggle').click();
    await expect(page.getByText('dagger', {exact:true}).filter({visible:true})).toHaveCount(0);
    // Transfer the pouch: each place it could go has a Here; Esc leaves the transfer.
    await btn(`data-item="${ids.pouch}"`, 'transfer').click();
    await expect(page.getByText(T('inv-moving', readName('items.json5', 'items', 'belt_pouch')))).toBeVisible();
    await expect(btn('data-holder="fixture:1,0"', 'here')).toHaveAttribute('title', T('inv-why-nowhere'));
    await expect(btn('data-holder="fixture:0,0"', 'here')).toHaveAttribute('title', T('inv-why-there'));
    await page.keyboard.press('Escape');
    await expect(page.getByText(T('inv-moving', readName('items.json5', 'items', 'belt_pouch')))).toHaveCount(0);
    await expect(page.getByText(T('inv-fixture-here', readName('environs.json5', 'fixtures', 'table')))).toBeVisible();
    await btn(`data-item="${ids.pouch}"`, 'transfer').click();
    await btn('data-holder="piece"', 'here').click();
    // That used the core's last points, so the turn ended: still open, a turn on.
    await expect(page.getByText(T('inv-fixture-here', readName('environs.json5', 'fixtures', 'table')))).toBeVisible();
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.turn, c.inventory.items.map(it => it.kind)];
    });
    expect(r).toEqual([2, ['belt_pouch']]);
    await button(page, CLOSE).click();
    await expect(page.getByText(T('inv-fixture-here', readName('environs.json5', 'fixtures', 'table')))).toBeHidden();
});

test('what\'s on the ground next to a piece can be got at, all of it, and things put there', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.placeCost = '0';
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

test('Transfer offers the open ground next to the piece, with nothing on it too, as somewhere to put things', async ({page}) => {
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
    // (Not there unless asked for: the Inventory asks while transferring)
    expect(r.plain).toEqual([]);
    expect(r.empty).toEqual(['near:1,-1 empty', 'near:1,0 empty', 'near:0,1 empty', 'near:-1,1 empty', 'near:0,-1 empty']);
    await page.keyboard.press('i');
    const here = page.locator('[data-holder^="near:"][data-action="here"]');
    await expect(page.getByText('dagger', {exact:true})).toBeVisible();
    await expect(here).toHaveCount(0);
    await page.locator(`[data-item="${id}"][data-action="transfer"]`).click();
    await expect(here).toHaveCount(5);
    await page.locator('[data-holder="near:1,0"][data-action="here"]').click();
    expect(await page.evaluate(() => hc.app.game.groundAt(1, 0)?.inventory.items.map(it => it.kind))).toEqual(['dagger']);
    // (Out of the Transfer, the ground east shows, with the dagger on it; the rest doesn't)
    await expect(here).toHaveCount(0);
    await expect(page.getByText(T('inv-fixture-near', T('inv-ground'), T('dir-1')))).toBeVisible();
    await expect(page.getByText(T('inv-fixture-near', T('inv-ground'), T('dir-2')))).toHaveCount(0);
});

test('a flask can be drunk from as it is', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.placeCost = '0';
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

test('I closes the Inventory dialog', async ({page}) => {
    await startGame(page);
    await page.keyboard.press('i');
    await expect(page.getByText(INVENTORY_TITLE)).toBeVisible();
    await page.keyboard.press('i');
    await expect(page.getByText(INVENTORY_TITLE)).toBeHidden();
    await page.keyboard.press('i');
    await expect(page.getByText(INVENTORY_TITLE)).toBeVisible();
});

test('stepping into a chest opens it (an action) and its inventory, and never breaks it; open, just the inventory', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await putContainers(page, true);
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
    const title = page.getByText(INVENTORY_TITLE);
    await page.mouse.click(...await cellOnPage(page, 1, 0));
    await expect(title).toBeVisible();
    await expect(page.getByText('dagger', {exact:true}).last()).toBeVisible();
    expect(await chest()).toEqual([true, hp, 200, 0, 0]);
    await page.keyboard.press('i');
    await expect(title).toBeHidden();
    await page.mouse.click(...await cellOnPage(page, 1, 0));    // open already: no points
    await expect(title).toBeVisible();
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
    await expect(page.getByText(INVENTORY_TITLE)).toBeVisible();
    // (Each row's name, without a container's count)
    const rows = await page.locator('.myt-ItemRow [data-label] > span:first-child').allTextContents();
    expect(rows.map(t => t.split(' ')[0])).toEqual(['chain', 'dagger', 'club', 'iron', 'mushroom', 'flask', 'gold']);
});

test('the Inventory dialog\'s headings sort every section, what\'s equipped first and what\'s in a thing under it',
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
    await expect(page.getByText(INVENTORY_TITLE)).toBeVisible();
    // (The kinds of the rows, in order, in what the core carries)
    const kinds = () => page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            all = [...c.inventory.items, ...c.inventory.items.flatMap(it => it.inventory?.items ?? [])],
            byId = new Map(all.map(it => [String(it.id), it.kind]));
        return [...document.querySelectorAll('.myt-ItemRow')].map(r => byId.get(r.querySelector('[data-item]').dataset.item));
    });
    const sortBy = id => page.locator(`[data-sort="${id}"]`).first().click();
    await sortBy('weight');
    await expect.poll(kinds).toEqual(expected.weight);
    await sortBy('name');
    await sortBy('name');
    await expect.poll(kinds).toEqual(expected.name);
    // It stays sorted so when the dialog opens again.
    await page.keyboard.press('i');
    await page.keyboard.press('i');
    await expect.poll(kinds).toEqual(expected.name);
    // The pouch shows how many things are in it, of the most it holds; the chain shirt, what it counts
    // for, equipped, what it is in its tooltip.
    const shown = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {formatWeight} = hc,
            pouch = c.inventory.items.find(it => it.kind === 'belt_pouch'),
            shirt = c.inventory.items.find(it => it.kind === 'chain_shirt');
        return {
            count:'1/' + g.inventoryLimits(pouch).capacity,
            eased:formatWeight(g.itemWeight(shirt) * g.gameMap.rules.equippedWeight),
            full:formatWeight(g.itemWeight(shirt)), shirt:shirt.id
        };
    });
    await expect(page.locator('.myt-ItemRow [data-label]', {hasText:'belt pouch'})).toContainText(shown.count);
    await expect(page.getByText(shown.eased, {exact:true})).toHaveAttribute('title', T('tip-inv-eased', shown.full));
    // What's equipped can't be dropped or transferred (it's unequipped first).
    await expect(page.locator(`[data-item="${shown.shirt}"][data-action="unequip"]`)).toBeVisible();
    await expect(page.locator(`[data-item="${shown.shirt}"]:is([data-action="drop"], [data-action="transfer"])`))
        .toHaveCount(0);
});

test('Space in the Inventory dialog ends the turn, and it stays open; no button takes Space', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const turn = () => page.evaluate(() => hc.app.game.turn);
    const title = page.getByText(INVENTORY_TITLE);
    await page.keyboard.press('i');
    await expect(title).toBeVisible();
    const before = await turn();
    // (With its Character button focused, which Space would have clicked)
    await page.locator('[data-action], button').filter({hasText:'Character'}).last().focus();
    await page.keyboard.press('Space');
    await expect.poll(turn).toBe(before + 1);
    await expect(title).toBeVisible();
    await expect(page.getByText(SHEET_TITLE)).toHaveCount(0);
});

test('the Inventory dialog keeps its scroll after an action', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ground = g.groundAt(c.x, c.y, true);
        g.gameMap.rules.apPool = '9';
        c.ap = 900;
        for (let i = 0; i < 40; i++) g.addItem(ground, g.makeItem('dagger'), true);   // (a row each)
    });
    await page.keyboard.press('i');
    await expect(page.getByText(INVENTORY_TITLE)).toBeVisible();
    // (What scrolls: the dialog's content)
    const scrollTop = (to = null) => page.evaluate(to => {
        const e = [...document.querySelectorAll('.myt-InventoryDialog *')]
            .find(d => getComputedStyle(d).overflowY === 'auto' && d.scrollHeight > d.clientHeight);
        if (to != null) e.scrollTop = to;
        return e.scrollTop;
    }, to);
    const top = await scrollTop(100000);
    expect(top).toBeGreaterThan(50);
    await page.locator('[data-action="take"]').last().click();
    await expect.poll(() => page.evaluate(() => hc.app.game.getPlayerCore().inventory.items.length)).toBeGreaterThan(0);
    expect(await scrollTop()).toBeGreaterThan(top - 60);
});

test('H and I switch between the Inventory dialog and the character sheet; H closes the sheet', async ({page}) => {
    await startGame(page);
    const inventory = page.getByText(INVENTORY_TITLE);
    await page.keyboard.press('i');
    await expect(inventory).toBeVisible();
    await page.keyboard.press('h');
    await expect(inventory).toBeHidden();
    await expect(page.locator('.myt-CharacterSheet')).toBeVisible();
    await page.keyboard.press('i');
    await expect(inventory).toBeVisible();
    await expect(page.locator('.myt-CharacterSheet')).toBeHidden();
    await page.keyboard.press('h');
    await expect(page.locator('.myt-CharacterSheet')).toBeVisible();
    // Not while typing (its name)
    await page.locator('.myt-CharacterSheet input').first().focus();
    await page.keyboard.press('h');
    await expect(page.locator('.myt-CharacterSheet')).toBeVisible();
    await page.locator('.myt-CharacterSheet button').last().focus();
    await page.keyboard.press('h');
    await expect(page.locator('.myt-CharacterSheet')).toBeHidden();
    await expect(inventory).toBeHidden();
});

test('the Inventory dialog lists all that\'s on the ground next to the piece, not just corpses', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, ground = g.groundAt(1, 0, true);
        g.addItem(ground, g.makeItem('dagger'), true);
        g.addItem(ground, g.makeItem('canteen'), true);
    });
    await page.keyboard.press('i');
    await expect(page.getByText('On the ground (east)')).toBeVisible();
    await expect(page.getByText('dagger', {exact:true}).last()).toBeVisible();
    await expect(page.getByText('canteen', {exact:true}).last()).toBeVisible();
});

test('taking, dropping or transferring some of a stack: how many is asked (all, with Shift)', async ({page}) => {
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
    await expect(page.getByText(INVENTORY_TITLE)).toBeVisible();
    // Drop: asked, starting at all of them; typed over
    await page.locator(`[data-item="${id}"][data-action="drop"]`).click();
    await expect(page.getByText(T('dlg-qty-drop'))).toBeVisible();
    const input = page.locator('[data-qty=""]');
    await expect(input).toHaveValue('100');
    await page.keyboard.type('30');
    await page.keyboard.press('Enter');
    expect(await counts()).toEqual([70, 30]);
    // ▲ and the arrow keys step it; Esc does nothing
    await page.locator(`[data-item="${id}"][data-action="drop"]`).click();
    await page.locator('[data-qty="one"]').click();
    await page.locator('[data-qty="more"]').click();
    await input.press('Shift+ArrowUp');
    await input.press('ArrowDown');
    await expect(input).toHaveValue('11');
    await page.keyboard.press('Escape');
    expect(await counts()).toEqual([70, 30]);
    // Take, with Shift: all of them, unasked
    const ground = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return g.groundAt(c.x, c.y).inventory.items[0].id;
    });
    await page.locator(`[data-item="${ground}"][data-action="take"]`).click({modifiers:['Shift']});
    expect(await counts()).toEqual([100, 0]);
    // Transfer: asked once there's somewhere (Here: no more than fit there)
    expect(await page.evaluate(id => hc.app.game.moveCount(hc.app.game.getPlayerCore(), id, 'ground'), id))
        .toEqual({count:100, fits:100});
    await page.locator(`[data-item="${id}"][data-action="transfer"]`).click();
    await page.locator('[data-holder="ground"][data-action="here"]').click();
    await expect(page.getByText(T('dlg-qty-transfer'))).toBeVisible();
    await page.keyboard.type('5');
    await page.keyboard.press('Enter');
    expect(await counts()).toEqual([95, 5]);
});

test('the Inventory dialog gets the focus back once the quantity dialog hides; a row lightens under the pointer', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.dropCost = '0';
        g.setGold(100);
        return g.getPlayerCore().inventory.items.find(i => i.kind === 'gold_coin').id;
    });
    await page.keyboard.press('i');
    await expect(page.getByText(INVENTORY_TITLE)).toBeVisible();
    const drop = page.locator(`[data-item="${id}"][data-action="drop"]`),
        bg = () => drop.evaluate(el => getComputedStyle(el.closest('.hc-inv-row')).backgroundColor);
    await page.mouse.move(0, 0);
    const before = await bg();
    await drop.hover();
    expect(await bg()).not.toBe(before);
    await drop.click();
    await expect(page.getByText(T('dlg-qty-drop'))).toBeVisible();
    await page.keyboard.press('Enter');
    await expect(page.getByText(T('dlg-qty-drop'))).toBeHidden();
    // (Esc now closes the Inventory dialog: the focus is in it)
    expect(await page.evaluate(() => document.activeElement !== document.body)).toBe(true);
    await page.keyboard.press('Escape');
    await expect(page.getByText(INVENTORY_TITLE)).toBeHidden();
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
