/* global gm */
import {test, expect} from '@playwright/test';
import {startGame, waitForGame} from './helpers.mjs';

/*  God mode (see dev/GodMode.js): tools for the console, as gm, with ?dev only. */
const withDev = async page => {
    await startGame(page);
    await page.goto('/index.html?dev');
    await waitForGame(page);
    await page.waitForFunction(() => typeof globalThis.gm === 'object');
};

// Starts a game in the Upper Caverns (seed), its bridges to the Caverns (caverns_2) in play.
const caverns = (page, seed) => page.evaluate(seed => new Promise(done => hc.maps.loadMap('caverns_1', m => {
    hc.app.startMap(m, seed, null);
    done();
})), seed);

test('god mode is only loaded with ?dev', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => typeof globalThis.gm)).toBe('undefined');
});

test('gm.dumpObj logs and returns the game\'s objects: a map, its def and generators, a piece, a bridge', async ({page}) => {
    await withDev(page);
    await caverns(page, 3);
    const r = await page.evaluate(() => {
        const g = hc.app.game, logged = [], dir = console.dir, warn = console.warn;
        console.dir = o => logged.push(o);
        console.warn = () => logged.push('warned');
        const out = {
            map:gm.dumpObj('map', 'caverns_2') === g.maps.get('caverns_2'),
            current:gm.dumpObj('map') === g.gameMap,
            def:gm.dumpObj('def', 'caverns_2')?.id,
            generator:gm.dumpObj('generator', 'caverns_2') === g.maps.get('caverns_2').tileGenerator,
            piece:gm.dumpObj('piece') === g.getPlayerCore(),
            bridge:gm.dumpObj('bridge', 'caverns_1/c2_bridge_a')?.id,
            none:gm.dumpObj('nothing')
        };
        console.dir = dir;
        console.warn = warn;
        return {...out, logged:logged.length};
    });
    expect(r).toEqual({map:true, current:true, def:'caverns_2', generator:true, piece:true, bridge:'c2_bridge_a',
        none:undefined, logged:7});
});

test('gm.revealMap: the Lower Caverns\' whole network made and seen, its fixtures revealed', async ({page}) => {
    await withDev(page);
    await caverns(page, 3);
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.maps.get('caverns_2'), T = m.tileGenerator, [ox, oy] = m.origin,
            cavern = [...T.network.sites.keys()].flatMap(s => [...T.cavern(...s.split(',').map(Number))])
                .map(k => k.split(',').map(Number)).map(([x, y]) => g.key(x + ox, y + oy)),
            // (The world's seen cells: every map's)
            seen = () => cavern.filter(k => m.seenCells.has(k)).length,
            before = seen();
        gm.revealMap('caverns_2');
        return {before, after:seen(), all:cavern.length,
            fixtures:[...m.fixtures.values()].filter(f => g.mapAt(f.x, f.y) === m).every(f => f.revealedAt != null)};
    });
    expect(r.before).toBeLessThan(r.all / 2);
    expect(r.after).toBe(r.all);
    expect(r.fixtures).toBe(true);
});

test('gm.checkReach: the Lower Caverns\' bridges, teleporter and places can all be reached on foot from its start', async ({page}) => {
    await withDev(page);
    const r = [];
    // (Games where a doorway's wall shut a tunnel that wound back into it, further on, and
    // one place or another was cut off: see CavernsCells.doorway)
    for (const seed of [112, 257, 290, 369]) {
        await caverns(page, seed);
        r.push(await page.evaluate(() => {
            const log = console.log, table = console.table;
            console.log = console.table = () => {};
            const rows = gm.checkReach('caverns_2');
            console.log = log;
            console.table = table;
            return rows.map(row => row.what + ' ' + row.id + (row.reached ? '' : ' NOT REACHED')).sort();
        }));
    }
    for (const rows of r) {
        expect(rows).toEqual(['bridge c3_bridge_a', 'bridge c3_bridge_b', 'bridge caverns_1:c2_bridge_a',
            'bridge caverns_1:c2_bridge_b', 'bridge ice_bridge',
            // (The cave of the Pale Flame, and what's in it, not till its way in is found: only
            // the rock that hides that, at the tunnel's end: Maynard, 1-1)
            'place altar NOT REACHED', 'place altar/bowl NOT REACHED', 'place altar/cache NOT REACHED', 'place altar/door',
            'place basin', 'place chasm_way', 'place downstairs', 'teleporter way_down']);
    }
});

test('gm.to: your piece, and what\'s linked below it, to a map\'s start or a cell of its own, for nothing; not onto what\'s solid, a hole, or a piece', async ({page}) => {
    await withDev(page);
    await caverns(page, 3);
    const r = await page.evaluate(async () => {
        const g = hc.app.game, c = g.getPlayerCore(), warned = [], warn = console.warn, out = {},
            at = () => [c.mapId, ...((m, [x, y]) => [x - m.origin[0], y - m.origin[1]])(g.maps.get(c.mapId), [c.x, c.y])],
            said = () => warned.splice(0).map(w => w.replace(/^.*: /, ''));
        console.warn = (...a) => warned.push(a.join(' '));
        // (A map past the bridges of this one, not in play yet, with one of yours linked to it)
        const [nx, ny] = g.neighbors(c.x, c.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y)),
            q = g.addPiece('creeper', 'player', nx, ny, c.id), ap = c.ap;
        gm.to('obsidian_passages_2');
        out.start = [...at(), c.ap === ap, g.gameMap.id, q.mapId, hc.hexDist(q, c), q.parentId === c.id];
        out.view = hc.view.camTarget().slice(0, 2).every((v, i) => Math.abs(v - hc.hex.center(c.x, c.y)[i]) < 1);
        // (A cell of it, by its own numbers)
        const m = g.gameMap, [ox, oy] = m.origin, tg = m.tileGenerator,
            own = [...tg.plan().floor.keys()].map(k => k.split(',').map(Number)),
            free = own.find(([x, y]) => hc.hexDist({x, y}, {x:0, y:0}) > 40 && g.isOpen(x + ox, y + oy) && !g.pieceAt(x + ox, y + oy)),
            wall = [...tg.plan().rock][0].split(',').map(Number),
            hole = [...tg.plan().holes][0].split(',').map(Number);
        gm.to(null, ...free);
        out.cell = [at().slice(1).join() === free.join(), said()];
        gm.to('obsidian_passages_2', ...wall);
        gm.to('obsidian_passages_2', ...hole);
        gm.to('obsidian_passages_2', q.x - ox, q.y - oy);
        out.onto = said();
        const e = g.addPiece('creeper', 'enemy', ...g.neighbors(c.x, c.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y)));
        const was = at().join();
        gm.to('obsidian_passages_2', e.x - ox, e.y - oy);
        gm.to('obsidian_passages_2', 0.5, 0);
        gm.to('obsidian_passages_2', 1e7, 0);
        out.no = [said(), at().join() === was];
        gm.to('caverns_1');
        out.back = at();
        console.warn = warn;
        return out;
    });
    expect(r).toEqual({
        start:['obsidian_passages_2', 0, 0, true, 'obsidian_passages_2', 'obsidian_passages_2', 1, true], view:true,
        cell:[true, []], onto:['it\'s solid', 'it\'s a hole'],
        no:[['there\'s a piece there', 'x and y must be whole numbers', 'it\'s off the map'], true], back:['caverns_1', 0, 0]
    });
});

test('gm.to: a map this game\'s own don\'t go to is loaded first; one there isn\'t, said so', async ({page}) => {
    await withDev(page);
    await caverns(page, 3);
    const warned = [];
    page.on('console', m => /gm: no map/.test(m.text()) && warned.push(m.text()));
    const id = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(i => {
        const known = hc.app.game.allMapDefs();
        done(i.maps.map(m => m.id).find(id => !known[id]));
    })));
    expect(id).toBeTruthy();
    await page.evaluate(id => gm.to(id), id);
    await expect.poll(() => page.evaluate(() => hc.app.game.getPlayerCore().mapId)).toBe(id);
    await page.evaluate(() => gm.to('nowhere'));
    await expect.poll(() => warned.length).toBe(1);
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().mapId)).toBe(id);
});

test('gm.follower gives your selected piece one to lead, of a background, next to it, at its level (Maynard, 12-25)', async ({page}) => {
    await withDev(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), warn = console.warn, warned = [];
        c.level = 3;
        const a = gm.follower('soldier');
        g.selectedId = a.id;
        const b = gm.follower();
        console.warn = (...w) => warned.push(w.length);
        const none = gm.follower('nobody');
        console.warn = warn;
        return {a:[a.parentId === c.id, g.adjacent(a, c), a.level, g.backgroundIds(a).includes('soldier'), g.equipment(a).length > 0],
            b:[b.parentId === a.id, b.level, g.backgroundIds(b).join() === g.backgroundIds(c).join()], none, warned};
    });
    expect(r).toEqual({a:[true, true, 3, true, true], b:[true, 3, true], none:null, warned:[2]});
});
