import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Climbing and falling in a liquid (see js/hc/model/Swimming.js: climbRiseOf, fallCushion):
    a piece swimming climbs from the liquid's surface and to where it'd swim, so it doesn't
    climb in deep water; wading, from and to the ground under it; down, only to the surface
    of a liquid it steps or falls into. A fall into a liquid does the fallCushion rule's
    share less damage, of its depth (up to 3 m) and density (90% at 0.5 or less, none at
    15, as its logarithm). On a cleared board (flat stone at 0). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

// Lays cells (each [dx, dy, top in steps, {fluid:depth in mm}]) east of your core, then runs
// fn(g, at) in the page (at(dx, dy): the cell dx, dy from your core).
const laid = (page, cells, fn) => page.evaluate(([cells, fn]) => {
    const g = hc.app.game, c = g.getPlayerCore(), perMm = hc.TERRAIN_CELL_AREA * 1000,
        at = (dx, dy = 0) => [c.x + dx, c.y + dy];
    for (const [dx, dy, top, mix] of cells) {
        const [x, y] = at(dx, dy);
        g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top,
            mix:mix ? Object.fromEntries(Object.entries(mix).map(([f, mm]) => [f, mm * perMm])) : null}));
    }
    return new Function('g', 'at', `return (${fn})(g, at);`)(g, at);
}, [cells, fn.toString()]);

test('a fall into a liquid is cushioned: the deeper, up to 3 m, the more; the denser, the less', async ({page}) => {
    const r = await laid(page, [[2, 0, 0, {water:3000}], [3, 0, 0, {water:300}], [4, 0, 0, {water:6000}],
        [5, 0, 0, {honey:3000}], [6, 0, 0, {lava:3000}], [7, 0, 0, {quicksilver:3000}], [8, 0, 0, null]], (g, at) => {
        const cushion = dx => Math.round(g.fallCushion(...at(dx)) * 100);
        return {water:cushion(2), shallow:cushion(3), deeper:cushion(4), honey:cushion(5), lava:cushion(6),
            quicksilver:cushion(7), dry:cushion(8),
            // (A 4 m fall: 6 HP; into 3 m of water, about 72% less)
            hurt:[g.fallDamage(4), g.fallDamage(4, ...at(8)), g.fallDamage(4, ...at(2))]};
    });
    expect(r).toEqual({water:72, shallow:7, deeper:72, honey:62, lava:42, quicksilver:3, dry:0, hurt:[6, 6, 2]});
});

test('climbing in a liquid: none swimming; wading, from and to the ground; down, only to a liquid\'s surface', async ({page}) => {
    // (A human, 1.7 m: it swims above 1.275 m. At 2 and 3, water 1 m deep and 10 cm, its
    // surface level; at 5 and 6, a pool's floor 2 m and 3 m down, under water to 0 (so a
    // ledge under water); at 7, the bank 0.5 m above it; at 9, a lake 3 m deep, its surface
    // 1 m below the ground at 8)
    const r = await laid(page, [[2, 0, -10, {water:1000}], [3, 0, -1, {water:100}],
        [5, 0, -20, {water:2000}], [6, 0, -30, {water:3000}], [7, 0, 5, null],
        [8, 0, 0, null], [9, 0, -40, {water:3000}]], (g, at) => {
        const rise = (a, b) => Math.round(g.climbRiseOf(...at(a), ...at(b), 1.7) * 100) / 100;
        return {wadeUp:rise(2, 3), wadeDown:rise(3, 2), swimLedge:rise(6, 5), swimDown:rise(5, 6),
            outOfPool:rise(5, 7), intoPool:rise(7, 5), intoLake:rise(8, 9), dry:rise(7, 8)};
    });
    expect(r).toEqual({wadeUp:0.9, wadeDown:0, swimLedge:0, swimDown:0, outOfPool:0.5, intoPool:-0.5,
        intoLake:-1, dry:-0.5});
});

test('jumping into a lake is a fall to its surface, cushioned; a climb check and its fall count the same', async ({page}) => {
    const r = await laid(page, [[1, 0, -30, null], [2, 0, -40, {water:1000}], [3, 0, -40, {water:3000}]], (g, at) => {
        const p = g.getPlayerCore(),
            // (A 3 m drop onto stone; 3 m to a 1 m deep pool's surface, 4 m to its floor; 1 m
            // to a 3 m deep lake's surface, more than a step)
            out = {stone:g.jumpDamage(p, ...at(1)), pool:g.jumpDamage(p, ...at(2)), lake:g.jumpDamage(p, ...at(3))};
        // (A climb's fall where it is: into 1 m of water)
        g.gameMap.board.delete(g.key(p.x, p.y));
        [p.x, p.y] = at(2);
        g.gameMap.board.set(g.key(p.x, p.y), p.id);
        g.fall(p, 4, {roll:90, chance:50});
        out.fell = g.combatLog.findLast(l => l.kind === 'fall')?.hp;
        return out;
    });
    // (Stone: 4 HP for 3 m. The pool: 3 m to its surface, 4 HP, 1 m deep cushions 24%: 3. The
    // lake: 1 m to its surface, 1 HP, cushioned 72%: 0. Falling 4 m into 1 m of water: 6 HP,
    // 24% less: 5, logged.)
    expect(r).toEqual({stone:4, pool:3, lake:0, fell:5});
});
