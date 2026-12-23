import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  The Eolian Caves (Maynard, 12-23: eolian_caves_1 to 3, the last of the main path, past the
    Obsidian Passages): sandstone the wind has carved, "some high ledges that flying creatures
    will be able to perch on" (see CavernsPerches.js), chasms with arches over them, and gusts
    (see gusts.spec.mjs); what's there leaps, and shoots (see leap.spec.mjs). */
const MAPS = ['eolian_caves_1', 'eolian_caves_2', 'eolian_caves_3'],
    SEEDS = (process.env.SEEDS ?? '1,2,3,7,11').split(',').map(Number);

for (const id of MAPS) {
    test(`${id}: every place is reached on foot, without a climb, whatever the seed; and there are ledges to perch on, too high to step up to, with room on them, chasms, arches and pillars`, async ({page}) => {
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
                    if (seen.has(k) || !g.isOpen(x, y) || g.isClimb(g.climbRiseOf(ax, ay, x, y), c)) continue;
                    seen.add(k);
                    queue.push([x, y]);
                }
            }
            const perches = [...tg.perches.keys()].map(at).filter(([x, y]) => g.isOpen(x, y)), ogre = g.probeOf('wind_ogre'), kinds = {};
            for (const f of map.own(map.fixtures)) kinds[f.subtype] = (kinds[f.subtype] ?? 0) + 1;
            return {
                seed, gusts:map.def.gusts.every,
                cut:Object.keys(tg.places).filter(p => {
                    const q = map.placeOf(p);
                    return !q || !g.neighbors(q.x, q.y).some(([x, y]) => seen.has(g.key(x, y)));
                }),
                perches:perches.length,
                // (Those stepped up onto, and those an ogre hasn't room on)
                walked:perches.filter(([x, y]) => seen.has(g.key(x, y))).length, low:perches.filter(([x, y]) => !g.roomFor(ogre, x, y)).length,
                holes:[...tg.network.cells].map(at).filter(([x, y]) => g.isHole(x, y)).length, pillars:kinds.sandstone_pillar ?? 0, arches:kinds.sandstone_arch ?? 0, altar:kinds.altar
            };
        })))), [id, SEEDS]);
        let holes = 0, arches = 0;
        for (const row of rows) {
            expect(row).toMatchObject({gusts:[10, 15], cut:[], low:0, altar:1});
            expect(row.perches).toBeGreaterThan(40);
            expect(row.walked).toBeLessThanOrEqual(row.perches * 0.05);
            expect(row.pillars).toBeGreaterThan(10);
            holes += row.holes;
            arches += row.arches;
        }
        expect(holes / rows.length).toBeGreaterThan(40);
        expect(arches).toBeGreaterThan(0);
    });
}

test('they come out the same from the same seed, and once loaded, as high where a wall\'s broken; and what\'s waiting is the wind\'s own', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('eolian_caves_2', m => {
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
    for (const id of MAPS) {
        const ids = readData('gamemap/' + id + '.json5', {real:true}).spawnGenerator.challengeTable.flatMap(row => Object.keys(row.table));
        expect(ids.filter(e => !e.startsWith('wind_'))).toEqual([]);
    }
});

test('the undercroft has an altar for each, sanctified, to its god', async () => {
    const {fixtures} = readData('gamemap/undercroft.json5', {real:true});
    for (const id of MAPS) {
        const here = readData('gamemap/' + id + '.json5', {real:true}).fixtures[0], there = fixtures.find(f => f.to.map === id);
        expect(there).toMatchObject({god:here.god, sanctified:true, at:{place:here.to.place}});
    }
});
