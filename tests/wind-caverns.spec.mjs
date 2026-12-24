import {test, expect} from '@playwright/test';
import {startGame, readData, cameraStill, cellOnPage} from './helpers.mjs';

/*  The Wind Caverns (Maynard, 12-23: off the Eolian Caves, eolian_caves_2): open shafts over a
    gulf, steady winds and updrafts (see winds.spec.mjs), laid by CavernsWinds.js. */
const MAPS = ['wind_caverns_1', 'wind_caverns_2', 'wind_caverns_3'],
    SEEDS = (process.env.SEEDS ?? '1,2,3,7,11').split(',').map(Number);

for (const id of MAPS) {
    test(`${id}: every place is reached on foot, without a climb, a jump or an updraft; the winds never blow one off the ways through; updrafts go from ground to ground`, async ({page}) => {
        test.setTimeout(120000);
        await startGame(page, {realData:true});
        const rows = await page.evaluate(([id, seeds]) => new Promise(done => hc.maps.loadMap(id, m => done(seeds.map(seed => {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game, map = g.gameMap, tg = map.tileGenerator, c = g.getPlayerCore(), [ox, oy] = map.origin,
                fixtures = [...map.own(map.fixtures)], of = kind => fixtures.filter(f => hc.fixtures.get(f.subtype)[kind]),
                seen = new Set([g.key(c.x, c.y)]), queue = [[c.x, c.y]], ways = new Set();
            for (const [ax, ay] of queue) {
                for (const [x, y] of g.neighbors(ax, ay)) {
                    const k = g.key(x, y);
                    if (seen.has(k) || !g.isOpen(x, y) || g.liftAt(x, y) || g.isClimb(g.climbRiseOf(ax, ay, x, y), c)) continue;
                    seen.add(k);
                    queue.push([x, y]);
                }
            }
            for (const key of tg.network.order) {
                for (const t of tg.around(...key.split(',').map(Number)).tunnels) for (const p of t.path ?? []) hc.cavernsKit.sweep(p.x, p.y, hc.cavernsKit.MIN_REACH, ways);
            }
            const winds = of('blows'), lifts = of('lifts'), onWay = winds.filter(f => ways.has((f.x - ox) + ',' + (f.y - oy)) && !g.isHoleRecord(g.terrainAt(f.x, f.y))),
                next = f => g.step(f.x, f.y, ...hc.hex.dirs[f.facing]);
            return {
                seed, every:map.def.gusts.every,
                cut:Object.keys(tg.places).filter(p => {
                    const q = map.placeOf(p);
                    return !q || !g.neighbors(q.x, q.y).some(([x, y]) => seen.has(g.key(x, y)));
                }),
                deadlyWay:onWay.filter(f => g.isHole(...next(f)) || g.isBottomless(...next(f))).length,
                deadly:winds.filter(f => !g.isHoleRecord(g.terrainAt(f.x, f.y)) && g.isHole(...next(f))).length,
                winds:winds.length, onWay:onWay.length, lifts:lifts.length,
                overHoles:lifts.every(f => g.isHoleRecord(g.terrainAt(f.x, f.y))),
                // (Each next to another of its row, or ground)
                joined:lifts.every(f => g.neighbors(f.x, f.y).some(([x, y]) => g.isOpen(x, y) || lifts.some(l => l.x === x && l.y === y))),
                fitful:lifts.filter(f => f.subtype === 'fitful_updraft').length, cells:map.def.gusts.cells,
                ground:queue.length, holes:[...tg.network.cells].filter(k => g.isHoleRecord(g.terrainAt(...k.split(',').map((v, i) => Number(v) + map.origin[i])))).length
            };
        })))), [id, SEEDS]);
        for (const row of rows) {
            expect(row).toMatchObject({cut:[], deadlyWay:0, overHoles:true, joined:true});
            expect([row.every, row.cells]).toEqual([[6, 10], id === 'wind_caverns_3' ? 2 : 1]);
            expect(row.winds).toBeGreaterThan(60);
            expect(row.lifts).toBeGreaterThan(2);
            expect(row.ground).toBeGreaterThan(350);
            expect(row.holes).toBeGreaterThan(400);
        }
        // (Updrafts that come and go, below the first)
        expect(rows.some(row => row.fitful > 0)).toBe(id !== 'wind_caverns_1');
        // (Some of them blow off the edge, off the ways through)
        expect(rows.reduce((n, row) => n + row.deadly, 0)).toBeGreaterThan(5);
        expect(rows.reduce((n, row) => n + row.onWay, 0)).toBeGreaterThan(5);
    });
}

test('it comes out the same from the same seed, and once loaded; the Eolian Caves\' two bridges lead to it, whatever the seed', async ({page}) => {
    test.setTimeout(120000);
    await startGame(page, {realData:true});
    const r = await page.evaluate(seeds => new Promise(done => hc.maps.loadMap('wind_caverns_1', m => {
        const look = () => {
                const map = hc.app.game.gameMap, [ox, oy] = map.origin;
                return JSON.stringify([...map.own(map.fixtures)].map(f => [f.x - ox, f.y - oy, f.subtype, f.facing ?? null, f.top ?? null, f.phase ?? null]).sort((a, b) => a[0] - b[0] || a[1] - b[1]));
            },
            start = seed => (hc.app.startMap(m, seed, null), look()),
            first = start(5), other = start(6), again = start(5), g = hc.app.game;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const loaded = look() === first;
        hc.maps.loadMap('eolian_caves_2', e => done({
            again:again === first, other:other === first, loaded,
            bridged:seeds.map(seed => {
                hc.app.startMap(e, seed, null);
                const {byId} = hc.app.game.world.bridges;
                return ['wind_a', 'wind_b'].every(b => [...byId.keys()].some(k => k.endsWith(b)));
            })
        }));
    })), SEEDS);
    expect(r).toEqual({again:true, other:false, loaded:true, bridged:SEEDS.map(() => true)});
    for (const id of MAPS) {
        const ids = readData('gamemap/' + id + '.json5', {real:true}).spawnGenerator.challengeTable.flatMap(row => Object.keys(row.table));
        expect(ids.filter(e => !e.startsWith('wind_'))).toEqual([]);
    }
});

test('the wind carries you down a level, and back up, with what\'s linked below you, to beside the other end; it says so (Maynard, 12-23: "essentially teleporters but with a different look")', async ({page}) => {
    test.setTimeout(120000);
    await startGame(page, {realData:true});
    const r = await page.evaluate(seeds => new Promise(done => hc.maps.loadMap('wind_caverns_1', m => done(seeds.map(seed => {
        hc.app.startMap(m, seed, null);
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            go = id => {
                const t = [...g.world.teleporters.values()].find(q => q.id === id && q.mapId === g.gameMap.id),
                    [x, y] = g.neighbors(t.x, t.y).find(([nx, ny]) => g.isOpen(nx, ny) && !g.pieceAt(nx, ny));
                g.applyMoves(c, [[c.id, x, y]], true);
                c.ap = 1000;
                g.teleportStep(c, t.x, t.y);
                const there = [...g.world.teleporters.values()].find(q => q.mapId === g.gameMap.id && q.id === (id === 'wind_down' ? 'wind_up' : 'wind_down')),
                    log = g.combatLog.findLast(e => e.kind === 'teleport');
                return [g.gameMap.id, g.cellDist(c, there), log.look, t.look, t.carries];
            };
        for (const id of ['wind_down', 'wind_down', 'wind_up', 'wind_up']) out.push(go(id));
        return out;
    })))), SEEDS);
    for (const row of r) {
        expect(row).toEqual([
            ['wind_caverns_2', 1, 'wind_down', 'wind_down', 'tree'], ['wind_caverns_3', 1, 'wind_down', 'wind_down', 'tree'],
            ['wind_caverns_2', 1, 'wind_up', 'wind_up', 'tree'], ['wind_caverns_1', 1, 'wind_up', 'wind_up', 'tree']
        ]);
    }
    // Pointed at
    await page.evaluate(() => {
        const g = hc.app.game, t = [...g.world.teleporters.values()].find(q => q.id === 'wind_down' && q.mapId === 'wind_caverns_1');
        g.gameMap.seenCells.add(g.key(t.x, t.y));
        const [wx, wy] = hc.hex.center(t.x, t.y);
        Object.assign(hc.view.cam, {x:wx, y:wy});
        window.shaft = [t.x, t.y];
    });
    await cameraStill(page);
    const [x, y] = await cellOnPage(page, ...await page.evaluate(() => window.shaft));
    await page.mouse.move(x, y);
    await expect(page.getByText('The wind pours down through the floor here.')).toBeVisible();
    expect(await page.evaluate(() => [hc.teleporters.parse([{id:'a', at:[1, 1], to:{at:[2, 2]}, look:'wind_up'}], 'T')[0].look,
        hc.teleporters.parse([{id:'a', at:[1, 1], to:{at:[2, 2]}, look:'odd'}], 'T').length])).toEqual(['wind_up', 0]);
});
