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

test('a full stack starts another only in what it\'s in, while there\'s room; loose or in a hand, nothing more (Maynard, 12-26)', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            quiver = give('quiver'), pack = give('backpack'),
            left = () => g.groundAt(1, 0) ? g.countOf(g.groundAt(1, 0), 'arrow') : 0,
            inQuiver = () => quiver.inventory.items.map(i => [i.kind, i.count, !!i.autocollect]);
        g.playerEquip(c, quiver.id);
        g.playerEquip(c, pack.id);
        c.ap = g.apMax(c);
        const arrows = give('arrow', 18, quiver);
        g.toggleAutocollect(c, arrows.id);
        ground(1, 0, 'arrow', 5);
        ground(-1, 0, 'dart', 5);
        g.autoCollect();
        out.second = [inQuiver(), left(), g.countOf(g.groundAt(-1, 0), 'dart')];
        // (The quiver holds two stacks: the pack gets none)
        ground(1, 0, 'arrow', 20);
        g.autoCollect();
        out.full = [inQuiver(), left(), g.countOf(pack, 'arrow'), g.countOf(c, 'arrow')];
        // In the pack, flagged by its kind, it just fills; flagged there by you, more go in
        g.groundAt(1, 0).inventory.items = [];
        const packed = give('dart', 19, pack);
        packed.autocollect = true;
        g.autoCollect();
        out.packed = [packed.count, g.countOf(pack, 'dart'), g.countOf(g.groundAt(-1, 0), 'dart')];
        g.toggleAutocollect(c, packed.id);
        g.toggleAutocollect(c, packed.id);
        g.autoCollect();
        out.marked = g.countOf(pack, 'dart');
        // Held, a full stack is all there is
        ground(1, 0, 'arrow', 3);
        g.removeKind(c, 'arrow', Infinity);
        delete quiver.collects;
        const held = give('arrow', 19);
        held.autocollect = true;
        g.autoCollect();
        out.held = [held.count, left(), g.countOf(c, 'arrow')];
        return out;
    });
    expect(r).toEqual({
        second:[[['arrow', 20, true], ['arrow', 3, true]], 0, 5],
        full:[[['arrow', 20, true], ['arrow', 20, true]], 3, 0, 40],
        packed:[20, 20, 4], marked:24, held:[20, 2, 20]
    });
});

test('into a pouch in a pack, no more goes than the pack has room for too', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pack = give('backpack');
        g.playerEquip(c, pack.id);
        const pouch = give('belt_pouch', 1, pack), darts = give('dart', 1, pouch), left = () => g.groundAt(1, 0) ? g.countOf(g.groundAt(1, 0), 'dart') : 0;
        g.toggleAutocollect(c, darts.id);
        c.ap = g.apMax(c);
        ground(1, 0, 'dart', 10);
        // (Room in the pouch, and in your arms, but the pack takes two more's weight)
        const limits = g.inventoryLimits, weight = g.inventoryTotals(pack).weight + 2.5 * g.itemKind(darts).weight;
        g.inventoryLimits = function(h) {return h === pack ? {...limits.call(this, h), weight} : limits.call(this, h);};
        g.autoCollect();
        const out = [darts.count, left()];
        g.inventoryLimits = limits;
        g.autoCollect();
        return [...out, darts.count, left()];
    });
    expect(r).toEqual([3, 8, 11, 0]);
});

test('a quiver whose darts are all thrown goes on collecting them: Explore gathers them back into it (Maynard, 12-26)', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            quiver = give('quiver'), pack = give('backpack');
        g.playerEquip(c, quiver.id);
        g.playerEquip(c, pack.id);
        const darts = give('dart', 3, quiver);
        g.toggleAutocollect(c, darts.id);
        for (const x of [3, 4, 3]) {
            c.ap = g.apMax(c);
            g.playerAttack(c, x, 0, darts);
        }
        const lying = () => [3, 4].map(x => g.groundAt(x, 0) ? g.countOf(g.groundAt(x, 0), 'dart') : 0);
        out.thrown = [quiver.inventory.items.length, quiver.collects, lying()];
        // Saved and loaded, it still does
        const data = JSON.parse(JSON.stringify(g.exportToObj()));
        out.saved = data.pieces.find(p => p.id === c.id).inventory.items.find(i => i.id === quiver.id).collects;
        // Explore goes for them
        hc.cfg.VISION.fog = true;
        g.gameMap.seenCells = new Set(hc.hex.disk(0, 0, 6).map(q => g.key(q.x, q.y)));
        g.cellsInSight = () => g.gameMap.seenCells;
        g.gameMap.rules.exploreDetour = 8;
        out.goal = g.detoursFor(c).has(g.key(2, 0));
        g.world.board.delete(g.key(c.x, c.y));
        [c.x, c.y] = [2, 0];
        g.world.board.set(g.key(2, 0), c.id);
        c.ap = g.apMax(c);
        g.autoCollect();
        out.back = [quiver.inventory.items.map(i => [i.kind, i.count, !!i.autocollect]), quiver.collects, lying()];
        return out;
    });
    expect(r).toEqual({
        thrown:[0, ['dart'], [2, 1]], saved:['dart'], goal:true,
        back:[[['dart', 2, true]], ['dart'], [0, 1]]
    });
});

test('what a hand throws the last of, what it\'d be put away in collects; moved or dropped, nothing does (Maynard, 12-26)', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            quiver = give('quiver');
        g.playerEquip(c, quiver.id);
        const darts = give('dart', 1);
        darts.autocollect = true;
        g.playerEquip(c, darts.id);
        c.ap = g.apMax(c);
        g.playerAttack(c, 3, 0, darts);
        out.hand = quiver.collects;
        // Put back in by hand, not flagged itself, the quiver has it collected; off, it's not
        const more = give('dart', 2, quiver);
        out.unflagged = [!!more.autocollect, g.isCollecting(quiver, more), g.collectsUnheld(quiver)];
        g.toggleAutocollect(c, more.id);
        out.off = [g.isCollecting(quiver, more), quiver.collects ?? null];
        // Dropped, the last of it isn't used up
        g.toggleAutocollect(c, more.id);
        g.playerDrop(c, more.id);
        out.dropped = [quiver.inventory.items.length, quiver.collects ?? null];
        // One that wasn't flagged
        const other = give('dart', 1, quiver);
        g.useUp(c, quiver, other, 1);
        out.never = quiver.collects ?? null;
        // Nor an enemy's quiver
        const e = g.addPiece('core', 'enemy', 5, 0, null, 'goblin'), theirs = give('quiver', 1, e);
        g.useUp(e, theirs, g.makeItem('dart', 1).autocollect ? give('dart', 1, theirs) : null, 1);
        out.enemy = theirs.collects ?? null;
        return out;
    });
    expect(r).toEqual({
        hand:['dart'], unflagged:[false, true, []], off:[false, null], dropped:[0, null], never:null, enemy:null
    });
});

test('an empty quiver\'s card says what it auto-collects, and stops it (Maynard, 12-26)', async ({page}) => {
    await setUp(page);
    const [id, pocketed] = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), quiver = give('quiver'), breeches = give('breeches');
        g.selectedId = g.playerCoreId;
        g.playerEquip(c, quiver.id);
        quiver.collects = ['dart'];
        g.playerEquip(c, breeches.id);
        g.holdingParts(breeches)[0].collects = ['dart'];
        return [quiver.id, breeches.id];
    });
    await page.keyboard.press('i');
    for (const x of [id, pocketed]) {
        await pick(page, x);
        const btn = invBtn(page, x, 'uncollect');
        await expect(btn).toHaveText(T('btn-rag-uncollect', 'darts'));
        await expect(btn).toHaveClass(/\blit\b/);
        await btn.click();
        await expect(btn).toHaveCount(0);
        expect(await page.evaluate(id => {
            const g = hc.app.game;
            return g.kindsCollected(g.findItem(g.getPlayerCore(), id).item);
        }, x)).toEqual([]);
    }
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

test('with an enemy in sight that was there when it set out, Explore goes on past what it\'d collect, and corpses it hasn\'t looked in, not to and fro by them', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), goal = () => g.exploreRoute(c)?.at(-1).join();
        hc.cfg.VISION.fog = true;
        g.gameMap.seenCells = new Set(hc.hex.disk(0, 0, 5).map(q => g.key(q.x, q.y)));
        g.cellsInSight = () => g.gameMap.seenCells;
        const corpse = corpseAt(-4, 0), out = [goal()], e = g.addPiece('core', 'enemy', 5, 0);
        out.push(goal() === '-3,0', g.detoursFor(c).size);
        g.removePiece(e);
        out.push(goal());
        corpse.searched = true;
        ground(-4, 0, 'gold_coin', 3);
        out.push(goal());
        g.addPiece('core', 'enemy', 5, 0);
        out.push(g.detoursFor(c).size);
        return out;
    })).toEqual(['-3,0', false, 0, '-3,0', '-3,0', 0]);
    // (Next to it, it doesn't stop for it either)
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        delete g.cellsInSight;
        hc.cfg.ANIM.on = false;
        g.gameMap.enemyAI.takeTurn = () => {};
        for (const e of g.piecesOf('enemy')) g.setUnaware([e], 'post');
        ground(1, 0, 'gold_coin', 3);
        g.selectedId = c.id;
        g.gameMap.rules.noticeChance = '0';
        window.been = new Set();
        const {applyMoves} = g;
        g.applyMoves = function(...a) {const r = applyMoves.apply(this, a); window.been.add(c.x + ',' + c.y); return r;};
    });
    await page.keyboard.press('o');
    await expect.poll(() => page.evaluate(() => window.been.size), {timeout:15000}).toBeGreaterThan(4);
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

test('what a quiver with no room left can\'t take is left, and Explore doesn\'t go back for it (Maynard, 12-20, 12-26)', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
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
        const goesTo = (x, y) => g.detoursFor(c).has(g.key(x, y)),
            none = [g.nextCollect(c), goesTo(1, 0) || goesTo(0, 0)];
        g.autoCollect();
        const left = g.countOf(g.groundAt(1, 0), 'arrow');
        g.inventoryLimits = limits;
        return [none, left, goesTo(0, 0)];
    });
    expect(r).toEqual([[null, false], 3, true]);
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
