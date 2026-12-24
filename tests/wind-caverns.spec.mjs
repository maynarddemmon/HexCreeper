import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  The Wind Caverns (Maynard, 12-23: off the Eolian Caves, eolian_caves_2): open shafts over a
    gulf, steady winds and updrafts (see winds.spec.mjs), laid by CavernsWinds.js. */
const MAPS = ['wind_caverns_1'],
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
                joined:lifts.every(f => g.neighbors(f.x, f.y).some(([x, y]) => g.isOpen(x, y))),
                ground:queue.length, holes:[...tg.network.cells].filter(k => g.isHoleRecord(g.terrainAt(...k.split(',').map((v, i) => Number(v) + map.origin[i])))).length
            };
        })))), [id, SEEDS]);
        for (const row of rows) {
            expect(row).toMatchObject({cut:[], deadlyWay:0, overHoles:true, joined:true});
            expect(row.winds).toBeGreaterThan(60);
            expect(row.lifts).toBeGreaterThan(2);
            expect(row.ground).toBeGreaterThan(350);
            expect(row.holes).toBeGreaterThan(400);
        }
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
