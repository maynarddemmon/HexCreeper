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
            'bridge caverns_1:c2_bridge_b', 'bridge ice_bridge', 'place altar', 'place basin', 'place downstairs',
            'teleporter way_down']);
    }
});
