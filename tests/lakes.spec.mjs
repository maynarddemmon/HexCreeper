import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  The caverns' lakes (see CavernsLakes.js; Maynard, 12-22: the Fire Caverns): caverns whose
    floor is lava but for the ways through and islands. */
const lay = (page, attrs, seed) => page.evaluate(([attrs, seed]) => new Promise(done => hc.maps.loadMap('fire_caverns_2', m => {
    Object.assign(m.tileGenerator.attrs, attrs);
    hc.app.startMap(m, seed, null);
    const g = hc.app.game, map = g.gameMap, gen = map.tileGenerator, at = k => map.terrain.get(k),
        lakes = [...gen.water].filter(([, w]) => w.lake).map(([k]) => k), all = new Set(lakes), STEP = 1000 / hc.TERRAIN_STEPS_PER_METER,
        round = k => {
            const [x, y] = k.split(',').map(Number);
            return hc.hex.dirs.map(([dx, dy]) => (x + dx) + ',' + (y + dy));
        },
        key = k => g.key(...k.split(',').map(Number)),
        level = k => Math.round((at(key(k)).top ?? 0) * STEP + (at(key(k)).mix?.lava ?? 0) / hc.TERRAIN_CELL_AREA / 1000),
        open = k => g.isOpen(...k.split(',').map(Number)),
        // Dry open ground you can walk to from the start, no bridge taken
        seen = new Set(['0,0']), queue = ['0,0'];
    for (const k of queue) {
        for (const n of round(k)) {
            if (!seen.has(n) && !all.has(n) && (open(n) || /door|barricade/.test(map.fixtures.get(key(n))?.subtype) || at(key(n))?.solid === 'scoria_boulder')) {
                seen.add(n);
                queue.push(n);
            }
        }
    }
    done({
        cells:lakes.length, size:gen.network.cells.size,
        // (Level: each cell of one as high as those of it next to it)
        uneven:lakes.filter(k => round(k).some(n => all.has(n) && Math.abs(level(n) - level(k)) > 1)).length,
        // (How far below the dry ground round it, mm, at the least)
        drop:Math.min(...lakes.flatMap(k => round(k).filter(n => !all.has(n) && open(n)).map(n => (at(key(n))?.top ?? 0) * STEP - level(k)))),
        near:[...gen.placesFound.values(), {x:0, y:0}].filter(p => lakes.some(k => {
            const [x, y] = k.split(',').map(Number);
            return hc.hexDist({x, y}, p) <= 3;
        })).length,
        cut:[...gen.placesFound.values()].filter(p => !round(p.x + ',' + p.y).some(n => seen.has(n))).length,
        bridges:[...map.fixtures.values()].filter(f => f.subtype === 'stone_bridge').length
    });
})), [attrs, seed]);

test('lakes lie level, below the ground round them, clear of the start and the places, and the ways through them need no bridge; islands and the paths\' width as asked; none without lakeChance', async ({page}) => {
    await startGame(page, {realData:true});
    for (const seed of [1, 2, 3]) {
        const r = await lay(page, {}, seed);
        expect(r).toMatchObject({uneven:0, near:0, cut:0});
        expect(r.drop).toBeGreaterThanOrEqual(299);
        expect(r.cells).toBeGreaterThan(400);
        expect(r.bridges).toBeGreaterThan(0);
        const bare = await lay(page, {lakeIslands:0, lakeShore:0}, seed), wide = await lay(page, {lakeIslands:0, lakeShore:100}, seed);
        expect(bare.cells).toBeGreaterThan(r.cells);
        expect(wide.cells).toBeLessThan(bare.cells);
        expect(bare.cut).toBe(0);
    }
    expect((await lay(page, {lakeChance:0}, 1)).cells).toBe(0);
});
