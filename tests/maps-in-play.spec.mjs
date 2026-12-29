/* global put, own */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Several maps in play (see Game.js, Maps in play): a teleporter to another map makes it
    the first time, and a piece of yours there makes it live, with its own turn. */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// Map 'a' (the one played), with a teleporter at (2, 0) to the cell (0, 0) of map 'b'; and
// 'b', with one at (0, -3) back to a's. Your core at (1, 0), with a piece at (0, 1).
// window.own(p): [its map's id, x, y], its cell as its map's (from its (0, 0): see
// GameMap.js, World).
const twoMaps = async page => {
    await page.evaluate(() => {
        const g = hc.app.game, base = g.mapDef;
        g.mapDef = {...base, id:'a', name:'A', teleporters:hc.teleporters.parse([
            {id:'go', at:[2, 0], to:{map:'b', at:[0, 0]}}
        ], 'A')};
        g.mapDefs = {b:{...base, id:'b', name:'B', teleporters:hc.teleporters.parse([
            {id:'back', at:[0, -3], to:{map:'a', teleporter:'go'}}
        ], 'B')}};
        g.seed = 99;
        g.reset();
    });
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        window.put = (p, x, y) => {
            const board = g.maps.get(p.mapId).board;
            board.delete(g.key(p.x, p.y));
            p.x = x;
            p.y = y;
            board.set(g.key(x, y), p.id);
        };
        window.own = p => [p.mapId, ...g.maps.get(p.mapId).origin.map((o, i) => [p.x, p.y][i] - o)];
        window.put(c, 1, 0);
        g.setGold(100);
        g.playerPlace(0, 1, c);
        c.ap = 500;
        g.selectedId = c.id;
    });
};

test('a teleporter to another map makes it, with its own seed, and takes the piece there, alone, its links staying (Maynard, 12-25)', async ({page}) => {
    await twoMaps(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), kid = g.pieceAt(0, 1),
            before = [...g.maps.keys()];
        const went = g.playerAct(c, 2, 0);
        const b = g.maps.get('b');
        return {
            before, went, maps:[...g.maps.keys()], current:g.gameMap.id,
            core:own(c), kid:[kid.mapId, kid.parentId === c.id, g.maps.get('a').board.get(hc.cellKey(0, 1)) === kid.id],
            boards:[g.maps.get('a').board.has(hc.cellKey(1, 0)), b.board.get(g.key(c.x, c.y)) === c.id],
            seeds:[g.maps.get('a').seed, Number.isInteger(b.seed) && b.seed !== 99],
            live:g.liveMaps().map(m => m.id), view:g.viewMap().id,
            piecesHere:g.piecesOf('player').map(p => p.id), all:g.allPiecesOf('player').length,
            teleported:g.takeTeleported()?.mapId
        };
    });
    expect(r.before).toEqual(['a']);
    expect(r.went).toBe(true);
    expect(r.maps).toEqual(['a', 'b']);
    expect(r.current).toBe('b');
    // (East into it: east of b's (0, 0), which is free)
    expect(r.core).toEqual(['b', 0, 0]);
    expect(r.kid).toEqual(['a', true, true]);
    expect(r.boards).toEqual([false, true]);
    expect(r.seeds).toEqual([null, true]);
    expect(r.live).toEqual(['b', 'a']);
    expect(r.view).toBe('b');
    expect(r.piecesHere).toHaveLength(1);
    expect(r.all).toBe(2);
    expect(r.teleported).toBe('b');
});

test('the other map is laid out the same for the game\'s seed', async ({page}) => {
    await twoMaps(page);
    const layout = () => page.evaluate(() => {
        const g = hc.app.game;
        g.playerAct(g.getPlayerCore(), 2, 0);
        const b = g.maps.get('b'), [ox, oy] = b.origin;
        return [...b.own(b.terrain)].map(t => `${t.x - ox},${t.y - oy},${t.solid},${t.top},${t.surface}`).sort().join(';');
    });
    const first = await layout();
    expect(first.length).toBeGreaterThan(0);
    await twoMaps(page);
    expect(await layout()).toBe(first);
});

test('a map is laid out the same wherever it is in the world (its slot: see GameMap.js, World)', async ({page}) => {
    await twoMaps(page);
    const layout = slot => page.evaluate(slot => {
        const g = hc.app.game;
        // (Into that slot: those before it taken by stand-ins)
        while (g.world.maps.length < slot) g.world.maps.push({});
        g.playerAct(g.getPlayerCore(), 2, 0);
        const b = g.maps.get('b'), [ox, oy] = b.origin;
        return [b.slot, [...b.own(b.terrain)].map(t => `${t.x - ox},${t.y - oy},${t.solid},${t.top},${t.surface}`).sort().join(';')];
    }, slot);
    const [s1, first] = await layout(1);
    await twoMaps(page);
    const [s3, there] = await layout(3);
    expect([s1, s3]).toEqual([1, 3]);
    expect(there).toBe(first);
});

test('each live map has its turn: your pieces in both get their points back; selecting one shows its map', async ({page}) => {
    await twoMaps(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), kid = g.pieceAt(0, 1);
        g.playerAct(c, 2, 0);
        c.ap = 0;
        kid.ap = 0;
        const turn = g.turn;
        g.playerWait();
        const out = {turns:g.turn - turn, ap:[c.ap > 0, kid.ap > 0], current:g.gameMap.id};
        // Selecting the piece in a: a is current (the view's)
        g.selectedId = kid.id;
        out.selected = [g.getSelected() === kid, g.gameMap.id];
        return out;
    });
    expect(r.turns).toBe(1);
    expect(r.ap).toEqual([true, true]);
    expect(r.current).toBe('b');
    expect(r.selected).toEqual([true, 'a']);
});

test('a teleporter back to the other map goes there; a map with none of yours stands still', async ({page}) => {
    await twoMaps(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), kid = g.pieceAt(0, 1);
        g.playerAct(c, 2, 0);
        // The kid goes too: now only b is live
        g.selectedId = kid.id;
        g.getSelected();
        kid.ap = 500;
        put(kid, 1, 0);
        g.playerAct(kid, 2, 0);
        const live = g.liveMaps().map(m => m.id);
        // The core back to a: north-west into b's (0, -3), out by a's teleporter, (2, 0)
        g.selectedId = c.id;
        g.getSelected();
        c.ap = 500;
        const b = g.maps.get('b');
        put(c, ...b.mapCells.at(0, -2));
        const back = g.playerAct(c, ...b.mapCells.at(0, -3));
        return {live, kid:own(kid), back, core:own(c), current:g.gameMap.id,
            liveAfter:g.liveMaps().map(m => m.id).sort()};
    });
    expect(r.live).toEqual(['b']);
    // (b's (0, 0) taken by your core: beside it, east first)
    expect(r.kid).toEqual(['b', 1, 0]);
    expect(r.back).toBe(true);
    expect(r.core).toEqual(['a', 2, -1]);
    expect(r.current).toBe('a');
    expect(r.liveAfter).toEqual(['a', 'b']);
});

test('time goes on in a map with none of yours: what\'s due there happens (Maynard, 12-13: see Schedule.js)', async ({page}) => {
    await twoMaps(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), kid = g.pieceAt(0, 1), a = g.gameMap,
            corpse = g.makeItem('corpse');
        g.enemyPhase = () => {};
        // Your pieces go to b; a corpse in a, rotting next turn
        g.addItem(g.groundAt(5, 5, true), corpse, true);
        g.playerAct(c, 2, 0);
        g.selectedId = kid.id;
        kid.ap = 500;
        put(kid, 1, 0);
        g.playerAct(kid, 2, 0);
        const live = g.liveMaps().map(m => m.id);
        g.setDecayAt(corpse, g.turn + 1);
        g.playerWait();
        return {live, onA:(a.ground.get(g.key(5, 5))?.inventory.items ?? []).map(it => it.kind)};
    });
    expect(r.live).toEqual(['b']);
    expect(r.onA).toEqual(['bones']);
});

test('what\'s spilled in a map with none of yours dries there, but doesn\'t run (Maynard, 12-13: see Flow.js, dryStep)', async ({page}) => {
    await twoMaps(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), kid = g.pieceAt(0, 1),
            on = (x, y) => Object.fromEntries(Object.entries(g.mixAt(x, y)).map(([k, v]) => [k, Math.round(v)]));
        g.enemyPhase = () => {};
        // Salt water in a, more than its cell holds on the level: in play, it would run
        g.addToMix(5, 5, {water:1500, salt_granules:15});
        g.playerAct(c, 2, 0);
        g.selectedId = kid.id;
        kid.ap = 500;
        put(kid, 1, 0);
        g.playerAct(kid, 2, 0);
        const live = g.liveMaps().map(m => m.id);
        for (let i = 0; i < 10; i++) g.playerWait();
        return {live, on:on(5, 5), round:g.neighbors(5, 5).map(([x, y]) => g.mixAt(x, y).water ?? 0),
            settling:g.world.settling.has(g.key(5, 5))};
    });
    // (2 mL a turn dried, the salt still dissolved; none ran, and it waits to)
    expect(r).toEqual({live:['b'], on:{water:1480, salt_granules:15}, round:Array(6).fill(0), settling:true});
});

test('a game with two maps in play is saved and loaded as it was', async ({page}) => {
    await twoMaps(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.playerAct(c, 2, 0);
        const data = JSON.parse(JSON.stringify(g.exportToObj())),
            copy = new hc.Game();
        copy.importFromObj(data);
        const cc = copy.getPlayerCore(), b = copy.maps.get('b');
        return {
            saved:[data.maps.map(m => m.def.id), data.startMap, Object.keys(data.mapDefs)],
            maps:[...copy.maps.keys()], current:copy.gameMap.id, start:copy.mapDef.id,
            core:[cc.mapId, b.board.get(copy.key(cc.x, cc.y)) === cc.id],
            kid:copy.maps.get('a').board.has(hc.cellKey(0, 1)),
            seeds:[copy.maps.get('a').seed, b.seed === g.maps.get('b').seed],
            back:copy.maps.get('b').teleporters.byId.has('back')
        };
    });
    expect(r.saved).toEqual([['b', 'a'], 'a', ['b']]);
    expect(r.maps).toEqual(['b', 'a']);
    expect(r.current).toBe('b');
    expect(r.start).toBe('a');
    expect(r.core).toEqual(['b', true]);
    expect(r.kid).toBe(true);
    expect(r.seeds).toEqual([null, true]);
    expect(r.back).toBe(true);
});

test('Tab goes through your pieces in every map, showing each one\'s', async ({page}) => {
    await twoMaps(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.playerAct(g.getPlayerCore(), 2, 0);
    });
    const seen = [];
    for (let i = 0; i < 2; i++) {
        await page.keyboard.press('Tab');
        await page.waitForTimeout(50);
        seen.push(await page.evaluate(() => [hc.app.game.getSelected().mapId, hc.app.game.gameMap.id]));
    }
    expect(seen.map(s => s[0]).sort()).toEqual(['a', 'b']);
    expect(seen.every(([a, b]) => a === b)).toBe(true);
});

test('every map has the game\'s rules (its first map\'s): another\'s file\'s own are left out, with a warning; a save keeps them once', async ({page}) => {
    await page.evaluate(() => {
        window.warned = [];
        const warn = console.warn;
        console.warn = (...args) => {window.warned.push(args.join(' ')); warn(...args);};
    });
    await twoMaps(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), a = g.maps.get('a');
        // (B's file would have its own; the game's, changed in play, are every map's)
        g.mapDefs.b = {...g.mapDefs.b, rules:{restTurns:3}};
        a.rules.restTurns = 77;
        g.playerAct(c, 2, 0);
        const b = g.maps.get('b'),
            data = JSON.parse(JSON.stringify(g.exportToObj())),
            out = {
                shared:b.rules === a.rules && g.rules === a.rules, rest:b.rules.restTurns,
                warned:window.warned.filter(w => w.includes('rules')),
                saved:[data.rules?.restTurns, data.maps.map(m => m.rules === undefined)]
            };
        g.importFromObj(data);
        out.loaded = [...g.maps.values()].map(m => m.rules === g.rules && m.rules.restTurns);
        // (A save from before the game's rules were saved once: each map's its own)
        const old = JSON.parse(JSON.stringify(data));
        delete old.rules;
        for (const m of old.maps) m.rules = {...data.rules, restTurns:55};
        g.importFromObj(old);
        out.old = [...g.maps.values()].map(m => m.rules === g.rules && m.rules.restTurns);
        return out;
    });
    expect(r).toEqual({
        shared:true, rest:77, warned:['Map b: its own rules are left out: every map has the game\'s (its first map\'s)'],
        saved:[77, [true, true]], loaded:[77, 77], old:[55, 55]
    });
});

test('what\'s on each map is kept by itself, so a turn takes no longer for the maps you\'ve been to: as it is put there, taken away, moved to another, and loaded', async ({page}) => {
    await twoMaps(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, b = g.mapFor('b'), a = g.gameMap, {world} = g, [ox, oy] = b.origin,
            // (Each store's things on each map, as World.of has them, against all there are)
            fits = game => ['fixtures', 'ground'].every(id => game.world.maps.every(m => {
                const all = [...game.world[id].values()].filter(v => game.mapAt(v.x, v.y) === m), its = [...m.own(game.world[id])];
                return all.length === its.length && all.every((v, i) => v === its[i]);
            })),
            count = () => [a, b].map(m => ['fixtures', 'ground'].map(id => [...m.own(world[id])].length)),
            lay = (x, y) => g.addItem(g.groundAt(x, y, true), g.makeItem('dart', 3), true),
            out = [fits(g)];
        const was = count(), since = () => count().map((q, i) => q.map((n, j) => n - was[i][j]));
        for (const [m, x, y] of [[a, 4, 4], [a, 5, 4], [b, ox + 4, oy + 4]]) {
            m.terrain.delete(g.key(x, y));
            m.fixtures.set(g.key(x, y), g.makeFixture(x, y, 'chest'));
            lay(x, y + 1);
        }
        out.push(since(), fits(g));
        world.fixtures.delete(g.key(5, 4));
        world.fixtures.delete(g.key(5, 4));
        const dart = g.groundAt(4, 5).inventory.items[0];
        g.takeOut(g.groundAt(4, 5), dart, 3);
        g.tidyGround(4, 5);
        lay(ox + 6, oy + 6);
        out.push(since(), fits(g));
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.push(fits(copy), copy.world.maps.map(m => ['fixtures', 'ground'].map(id => [...m.own(copy.world[id])].length)).join() === count().join());
        return out;
    });
    expect(r).toEqual([true, [[2, 2], [1, 1]], true, [[1, 1], [1, 2]], true, true, true]);
});
