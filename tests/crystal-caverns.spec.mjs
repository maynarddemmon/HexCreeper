import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  The Crystal Caverns (Maynard, 12-23: crystal_caverns_1 to 3, off the Obsidian Passages):
    each cavern a bowl, down in shelves to a deep pool of vitriol (see CavernsShelves.js), "lots
    of places where a dangerous fall is possible", and the crystals that strike at what comes
    near (see crystals.spec.mjs). */
const MAPS = ['crystal_caverns_1', 'crystal_caverns_2', 'crystal_caverns_3'],
    SEEDS = (process.env.SEEDS ?? '1,2,3,7,11').split(',').map(Number);

for (const id of MAPS) {
    test(`${id}: every place is reached on foot, no climbing and no acid, whatever the seed; and beside the ways there are drops of 2 m and more, pools of vitriol, and crystals, none that strike by the start or a place`, async ({page}) => {
        test.setTimeout(120000);
        await startGame(page, {realData:true});
        const rows = await page.evaluate(([id, seeds]) => new Promise(done => hc.maps.loadMap(id, m => done(seeds.map(seed => {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game, map = g.gameMap, tg = map.tileGenerator, c = g.getPlayerCore(),
                at = k => k.split(',').map(Number).map((v, i) => v + map.origin[i]),
                seen = new Set([g.key(c.x, c.y)]), queue = [[c.x, c.y]];
            for (const [ax, ay] of queue) {
                for (const [x, y] of g.neighbors(ax, ay)) {
                    const k = g.key(x, y);
                    if (seen.has(k) || !g.isOpen(x, y) || g.liquidHarms(x, y) || g.isClimb(g.climbRiseOf(ax, ay, x, y), c)) continue;
                    seen.add(k);
                    queue.push([x, y]);
                }
            }
            const open = [...tg.network.cells].map(at).filter(([x, y]) => g.isOpen(x, y)),
                top = ([x, y]) => (map.terrain.get(g.key(x, y))?.top ?? 0) / hc.TERRAIN_STEPS_PER_METER,
                tops = open.map(top), fixtures = [...map.own(map.fixtures)],
                strikes = fixtures.filter(f => g.dischargeOf(f)),
                kept = [[c.x, c.y], ...Object.keys(tg.places).map(p => map.placeOf(p)).map(q => [q.x, q.y])];
            return {
                seed,
                cut:Object.keys(tg.places).filter(p => {
                    const q = map.placeOf(p);
                    return !q || !g.neighbors(q.x, q.y).some(([x, y]) => seen.has(g.key(x, y)));
                }),
                // (From how many of the ways' cells there's a drop of 2 m or more)
                drops:[...tg.ways].map(at).filter(w => g.neighbors(...w).some(q => g.isOpen(...q) && top(w) - top(q) >= 2)).length,
                acid:open.filter(([x, y]) => (g.liquidOn(x, y)?.fluids.vitriol ?? 0) > 300000).length,
                range:Math.max(...tops) - Math.min(...tops),
                tall:fixtures.filter(f => f.subtype === 'tall_crystal').length,
                strikes:strikes.length,
                // (But its temple's own, there to be got past: Maynard, 12-24)
                near:strikes.filter(f => !tg.laid.has((f.x - map.origin[0]) + ',' + (f.y - map.origin[1])) && kept.some(([x, y]) => hc.hexDist(f, {x, y}) <= g.dischargeOf(f).range + 1)).length,
                holes:open.filter(([x, y]) => g.isHole(x, y)).length
            };
        })))), [id, SEEDS]);
        const kinds = {drops:0, acid:0};
        for (const row of rows) {
            expect(row).toMatchObject({cut:[], near:0, holes:0});
            expect(row.range).toBeGreaterThan(7);
            expect(row.tall).toBeGreaterThan(12);
            expect(row.strikes).toBeGreaterThan(5);
            expect(row.drops).toBeGreaterThan(20);
            kinds.drops += row.drops;
            kinds.acid += row.acid;
        }
        expect(kinds.acid / rows.length).toBeGreaterThan(45);
    });
}

test('they come out the same from the same seed, and as high where a wall\'s broken once loaded', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('crystal_caverns_1', m => {
        const look = () => {
                const g = hc.app.game, map = g.gameMap, [ox, oy] = map.origin;
                return JSON.stringify([
                    [...map.own(map.terrain)].map(t => [t.x - ox, t.y - oy, t.top, t.solid ?? null, map.reliefAt(t.x, t.y)]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
                    [...map.own(map.fixtures)].map(f => [f.x - ox, f.y - oy, f.subtype]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
                ]);
            },
            start = seed => (hc.app.startMap(m, seed, null), look()),
            first = start(5), other = start(6), again = start(5), g = hc.app.game;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        done({again:again === first, other:other === first, loaded:look() === first});
    })));
    expect(r).toEqual({again:true, other:false, loaded:true});
});

test('what\'s waiting there is its own: the storm and howling orcs and ogres, and they\'re not hurt by its acid', async ({page}) => {
    await startGame(page, {realData:true});
    for (const id of MAPS) {
        const ids = new Set(readData('gamemap/' + id + '.json5', {real:true}).spawnGenerator.challengeTable.flatMap(row => Object.keys(row.table)));
        expect([...ids].filter(e => !/^(shock|sonic)_/.test(e))).toEqual([]);
        expect(ids.size).toBeGreaterThan(8);
    }
    expect(await page.evaluate(() => ['shock_orc', 'sonic_ogre'].map(id =>
        hc.app.game.expectedHarm(hc.app.game.probeOf(id), hc.items.get('vitriol').immersion)))).toEqual([0, 0]);
});
