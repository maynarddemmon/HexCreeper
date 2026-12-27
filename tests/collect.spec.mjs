/* global give, ground, corpseAt, stacks */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, invBtn, pick} from './helpers.mjs';

/*  Auto-collect (see Collect.js). The core is at (0, 0), alone, with plenty of points and
    none of the gold it starts with. */
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        g.removeKind(c, 'gold_coin', Infinity);
        // (Gives the core n of kind, into holder if given, flagged only if gold; returns it)
        window.give = (kind, count = 1, holder = c) => {
            const it = g.makeItem(kind, count);
            if (kind !== 'gold_coin') delete it.autocollect;
            g.addItem(holder, it, true);
            return it;
        };
        window.ground = (x, y, kind, count) => give(kind, count, g.groundAt(x, y, true));
        // (How many stacks of kind the core carries itself)
        window.stacks = kind => c.inventory.items.filter(i => i.kind === kind).length;
        window.corpseAt = (x, y) => {
            const it = ground(x, y, 'corpse', 1);
            it.remainsOf = {species:'goblin'};
            return it;
        };
    });
};

test('a stack starts flagged if its kind auto-collects (gold); only what the piece carries can be', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            gold = give('gold_coin', 3), arrows = give('arrow', 2), sword = give('short_sword'),
            loose = ground(1, 0, 'arrow', 4);
        return [!!gold.autocollect, !!arrows.autocollect, g.toggleAutocollect(c, arrows.id), !!arrows.autocollect,
            g.toggleAutocollect(c, sword.id), g.toggleAutocollect(c, loose.id), !!loose.autocollect];
    });
    expect(r).toEqual([true, false, true, true, false, false, false]);
});

test('after an action, a flagged stack takes more of its kind nearby, loose or in a corpse, a take each', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            gold = give('gold_coin', 1);
        ground(0, 0, 'gold_coin', 2);
        ground(1, 0, 'gold_coin', 3);
        ground(2, 0, 'gold_coin', 50);                      // (too far)
        const corpse = corpseAt(-1, 0), pouch = give('belt_pouch', 1, corpse);
        give('gold_coin', 4, corpse);
        give('gold_coin', 5, pouch);
        ground(0, 1, 'arrow', 6);                           // (nothing flagged of its kind)
        const ap = c.ap, cost = g.takeCost(c);
        g.afterPlayerAction();
        return [gold.count, (ap - c.ap) / cost, g.countOf(g.groundAt(2, 0), 'gold_coin'),
            g.countOf(g.groundAt(0, 1), 'arrow'), !!corpse.searched, stacks('gold_coin')];
    });
    expect(r).toEqual([15, 4, 50, 6, true, 1]);
});

test('it takes from an open container in reach too (a table, an open chest), not a shut one, a shop\'s, or what you left (Maynard, 12-12)', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            put = (x, y, subtype) => {
                const f = g.makeFixture(x, y, subtype, () => 0, 'feature');   // (0: no contents)
                f.revealedAt = g.turn;
                g.gameMap.fixtures.set(g.key(x, y), f);
                return f;
            },
            table = put(1, 0, 'table'), chest = put(-1, 0, 'chest'), far = put(3, 0, 'table');
        chest.state.open = false;
        give('gold_coin', 2, table);
        give('gold_coin', 3, chest);
        give('gold_coin', 4, far);
        // The table's, into a new stack (it carries no gold); not the shut chest's, nor the far table's
        g.afterPlayerAction();
        out.push(g.countOf(c, 'gold_coin'), g.countOf(chest, 'gold_coin'), g.countOf(far, 'gold_coin'));
        // Opened, the chest's
        chest.state.open = true;
        g.afterPlayerAction();
        out.push(g.countOf(c, 'gold_coin'), g.countOf(chest, 'gold_coin'));
        // What it puts in one, it leaves there
        g.playerTransfer(c, c.inventory.items.find(it => it.kind === 'gold_coin').id, 'fixture:1,0', 2);
        g.afterPlayerAction();
        out.push(g.countOf(c, 'gold_coin'), g.countOf(table, 'gold_coin'));
        return out;
    });
    expect(r).toEqual([2, 3, 4, 5, 0, 3, 2]);
});

test('a full stack starts another, flagged, where the piece carries things (Maynard, 12-20); with no stack, nothing', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            arrows = give('arrow', 18), pack = give('backpack');
        g.playerEquip(c, pack.id);
        c.ap = g.apMax(c);
        g.toggleAutocollect(c, arrows.id);
        ground(1, 0, 'arrow', 5);
        ground(-1, 0, 'dart', 5);
        g.autoCollect();
        const others = [];
        const look = h => (h.inventory?.items ?? []).forEach(i => {
            if (i.kind === 'arrow' && i !== arrows) others.push({count:i.count, autocollect:!!i.autocollect, held:!!i.held, loose:h === c && !i.at});
            if (i.inventory) look(i);
        });
        look(c);
        return [arrows.count, g.groundAt(1, 0) ? g.countOf(g.groundAt(1, 0), 'arrow') : 0, others, g.countOf(g.groundAt(-1, 0), 'dart')];
    });
    expect(r).toEqual([20, 0, [{count:3, autocollect:true, held:false, loose:false}], 5]);
});

test('not with an enemy in sight, nor what you left; into a stack in a quiver', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            gold = give('gold_coin', 1);
        ground(1, 0, 'gold_coin', 3);
        const e = g.addPiece('core', 'enemy', 3, 0, null, 'creeper'),
            sight = g.cellsInSight;
        g.cellsInSight = () => new Set(hc.hex.disk(0, 0, 4).map(q => g.key(q.x, q.y)));
        g.autoCollect();
        out.seen = [g.inSight(3, 0), gold.count];
        g.removePiece(e);
        g.cellsInSight = sight;
        g.autoCollect();
        out.unseen = gold.count;
        // Dropped: left there
        g.playerDrop(c, gold.id, 2);
        out.dropped = [gold.count, g.countOf(g.groundAt(0, 0), 'gold_coin')];
        g.playerTake(c, g.groundAt(0, 0).inventory.items[0].id);
        out.taken = [gold.count, g.groundAt(0, 0)?.inventory.items.length ?? 0];
        // In a quiver, and darts
        const quiver = give('quiver'), arrows = give('arrow', 2, quiver), darts = give('dart', 3);
        g.toggleAutocollect(c, arrows.id);
        g.toggleAutocollect(c, darts.id);
        ground(1, 0, 'arrow', 4);
        ground(-1, 0, 'dart', 2);
        g.autoCollect();
        out.into = [arrows.count, darts.count, quiver.inventory.items.length, stacks('dart')];
        return out;
    });
    expect(r).toEqual({
        seen:[true, 1], unseen:4, dropped:[2, 2], taken:[4, 0], into:[6, 5, 1, 1]
    });
});

test('Explore heads for a corpse it hasn\'t looked in, while it auto-collects anything', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        hc.cfg.VISION.fog = true;
        g.gameMap.seenCells = new Set(hc.hex.disk(0, 0, 5).map(q => g.key(q.x, q.y)));
        g.cellsInSight = () => g.gameMap.seenCells;
        const corpse = corpseAt(-4, 0),
            goal = () => g.exploreRoute(c)?.at(-1),
            // (Collecting nothing: it carries gold, which it doesn't collect onto, so it
            // doesn't start a stack of it either)
            coins = give('gold_coin', 1);
        delete coins.autocollect;
        const none = goal();
        coins.autocollect = true;
        const some = goal();
        corpse.searched = true;
        return [none, some, goal()];
    });
    expect(r[0]).not.toEqual([-3, 0]);
    expect(r[1]).toEqual([-3, 0]);
    expect(r[2]).not.toEqual([-3, 0]);
});

test('the Inventory\'s Auto-collect toggles it, lit while on', async ({page}) => {
    await setUp(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        return give('arrow', 5).id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    const btn = () => invBtn(page, id, 'collect');
    await expect(btn()).not.toHaveClass(/\blit\b/);
    await expect(btn()).toHaveAttribute('title', T('tip-collect-off', 'arrows'));
    await btn().click();
    await expect(btn()).toHaveClass(/\blit\b/);
    await expect(btn()).toHaveText(T('btn-rag-collect-on'));
    expect(await page.evaluate(id => {
        const g = hc.app.game;
        return !!g.findItem(g.getPlayerCore(), id).item.autocollect;
    }, id)).toBe(true);
});

test('a flagged stack in a quiver with no room left starts another where the piece carries things; with no room anywhere, nothing, and Explore doesn\'t go back for it (Maynard, 12-20)', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            quiver = give('quiver'), arrows = give('arrow', 5, quiver), pack = give('backpack');
        g.playerEquip(c, pack.id);
        c.ap = g.apMax(c);
        g.toggleAutocollect(c, arrows.id);
        // (The quiver full by volume: its stack isn't)
        const limits = g.inventoryLimits;
        g.inventoryLimits = holder => holder === quiver ? {...limits.call(g, holder), volume:0} : limits.call(g, holder);
        ground(1, 0, 'arrow', 3);
        hc.cfg.VISION.fog = true;
        g.gameMap.seenCells = new Set(hc.hex.disk(0, 0, 5).map(q => g.key(q.x, q.y)));
        g.cellsInSight = () => g.gameMap.seenCells;
        g.gameMap.rules.exploreDetour = 8;
        // Nowhere else for it either (nothing it carries things in, as it is)
        const targets = g.stowTargets;
        g.stowTargets = () => [];
        const goesTo = (x, y) => g.detoursFor(c).has(g.key(x, y));
        out.none = [g.nextCollect(c), goesTo(1, 0) || goesTo(0, 0)];
        g.autoCollect();
        out.noneLeft = g.countOf(g.groundAt(1, 0), 'arrow');
        // With room where it carries things: a new stack, flagged, not in a hand
        g.stowTargets = targets;
        out.some = goesTo(0, 0);
        g.autoCollect();
        const others = [];
        const look = h => (h.inventory?.items ?? []).forEach(i => {
            if (i.kind === 'arrow' && i !== arrows) others.push({count:i.count, autocollect:!!i.autocollect, held:!!i.held, inQuiver:h === quiver});
            if (i.inventory) look(i);
        });
        look(c);
        out.after = [arrows.count, g.groundAt(1, 0) ? g.countOf(g.groundAt(1, 0), 'arrow') : 0, others];
        return out;
    });
    expect(r).toEqual({none:[null, false], noneLeft:3, some:true, after:[5, 0, [{count:3, autocollect:true, held:false, inQuiver:false}]]});
});

test('a flagged stack with no room (in a full quiver) passes to the next flagged one', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            quiver = give('quiver'), inQuiver = give('arrow', 5, quiver), loose = give('arrow', 2);
        g.toggleAutocollect(c, inQuiver.id);
        g.toggleAutocollect(c, loose.id);
        // (The quiver full: nothing more fits in it)
        const limits = g.inventoryLimits;
        g.inventoryLimits = holder => holder === quiver ? {...limits.call(g, holder), volume:0} : limits.call(g, holder);
        ground(1, 0, 'arrow', 3);
        g.autoCollect();
        return [inQuiver.count, loose.count];
    });
    expect(r).toEqual([5, 5]);
});
