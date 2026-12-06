import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain} from './helpers.mjs';

/*  Terrain stage 4a: liquid spilled on open ground runs downhill and spreads, leaving a
    film on each cell, and dries; what a generator lays down stays put. See
    js/hc/model/Flow.js.

    On a cleared board (see clearBoard: the tests' map is flat stone), each test running
    a turn's flow itself (Game.flowStep, in the maps in play), but the one through a turn. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('a canteen poured on level stone wets its cell and the six round it, and stops there', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            water = (x, y) => Math.round((g.mixAt(x, y).water ?? 0) * 10) / 10,
            ring = n => hc.hex.disk(3, 0, n).filter(c => hc.hexDist(c, {x:3, y:0}) === n).map(c => water(c.x, c.y));
        g.addToMix(3, 0, {water:1000});
        const before = [water(3, 0), g.world.settling.has(g.key(3, 0))];
        g.flowStep(g.liveMaps());
        const out = {before, center:water(3, 0), ring:ring(1), next:Math.max(...ring(2))};
        g.flowStep(g.liveMaps());
        return {...out, later:[water(3, 0), ...ring(1)]};
    });
    // Its film, 0.2 mm (less 2 mL dried: see the drying test), and the rest shared out,
    // too little to run on; the next turn, nothing runs (and they dry)
    expect(r).toEqual({before:[1000, true], center:198, ring:Array(6).fill(133.3), next:0,
        later:[196, ...Array(6).fill(131.3)]});
});

test('down a slope it runs downhill, a cell a turn, leaving its film behind, and never up', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            water = (x, y) => g.mixAt(x, y).water ?? 0;
        // 10 cm lower for each cell east
        for (const {x, y} of hc.hex.disk(0, 0, 8)) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:-x}));
        g.addToMix(0, 0, {water:2000});
        g.flowStep(g.liveMaps());
        const first = {
            here:Math.round(water(0, 0)), east:Math.round(water(1, 0) + water(1, -1)), west:water(-1, 0) + water(-1, 1)
        };
        for (let i = 0; i < 9; i++) g.flowStep(g.liveMaps());
        const wet = hc.hex.disk(0, 0, 8).filter(c => water(c.x, c.y) > 0);
        return {first, furthest:Math.max(...wet.map(c => c.x + c.y / 2)), uphill:wet.filter(c => c.x < 0).length};
    });
    // The first turn: all but its film (and the 2 mL that dried) gone downhill, nearly
    // all of it east; none up
    expect(r.first.here).toBe(198);
    expect(r.first.east).toBeGreaterThan(1700);
    expect(r.first.west).toBe(0);
    // Then on east, a cell a turn, and none uphill
    expect(r.furthest).toBeGreaterThanOrEqual(2);
    expect(r.uphill).toBe(0);
});

test('a wall stops it, and a hole swallows what runs into it', async ({page}) => {
    await putTerrain(page, 1, 0, 'wall', 'stone_wall');
    await putTerrain(page, -1, 0, 'hole', 'chasm');
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            all = () => hc.hex.disk(0, 0, 3).reduce((n, c) => n + (g.mixAt(c.x, c.y)?.water ?? 0), 0);
        g.addToMix(0, 0, {water:10000});
        g.flowStep(g.liveMaps());
        return {wall:g.mixAt(1, 0), hole:g.terrainAt(-1, 0).mix ?? null, left:all()};
    });
    // (A wall has nothing lying on it; the hole's mix is what it was made with)
    expect(r.wall).toBe(null);
    expect(r.hole).toBe(null);
    expect(r.left).toBeLessThan(1000);
});

test('what a generator lays down stays put: never runs or dries, and takes in what runs onto it', async ({page}) => {
    // A pool on the level, and one 2 m down
    await putTerrain(page, 2, 0, 'ground', 'pool');
    await putTerrain(page, -3, 0, 'ground', 'pool', {top:-20});
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            water = (x, y) => g.mixAt(x, y).water ?? 0,
            settling = (x, y) => g.world.settling.has(g.key(x, y));
        // Some poured into the one on the level, and a canteen next to the low one
        g.addToMix(2, 0, {water:1000});
        g.addToMix(-2, 0, {water:1000});
        for (let i = 0; i < 5; i++) g.flowStep(g.liveMaps());
        return {
            still:[g.terrainAt(2, 0).still, g.terrainAt(-3, 0).still], pool:water(2, 0),
            round:water(3, 0) + water(2, 1), settling:[settling(2, 0), settling(-3, 0)], low:water(-3, 0)
        };
    });
    expect(r).toEqual({still:[true, true], pool:401000, round:0, settling:[false, false], low:r.low});
    // (It ran from the canteen into the low pool, but for the film it left)
    expect(r.low).toBeGreaterThan(400700);
});

test('water dries off, a film in about a hundred turns, leaving what doesn\'t dry: blood stays, salt is left', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [],
            look = (x, y) => [
                g.surfaceAt(x, y)?.name, Math.round(g.mixAt(x, y).water ?? 0), g.world.settling.has(g.key(x, y))
            ];
        // (Each no more than its film, so none runs)
        g.addToMix(0, 2, {water:200});
        g.addToMix(2, 2, {blood:400});
        g.addToMix(-2, 2, {water:193, salt_granules:7});
        out.push(look(0, 2));
        for (let i = 0; i < 50; i++) g.flowStep(g.liveMaps());
        out.push(look(0, 2));
        for (let i = 0; i < 50; i++) g.flowStep(g.liveMaps());
        out.push(look(0, 2), [g.mixAt(2, 2), g.world.settling.has(g.key(2, 2))], g.mixAt(-2, 2));
        return out;
    });
    expect(r).toEqual([
        ['Wet floor', 200, true], ['Wet floor', 100, true], ['Stone floor', 0, false],
        [{blood:400}, false], {salt_granules:7}
    ]);
});

test('a dirt floor soaks it up, and loose gravel: what\'s poured there stays', async ({page}) => {
    await putTerrain(page, 3, 0, 'ground', 'loose_stone');
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        // (A dirt floor soaks up 2 mm; 30 mm of gravel, a tenth of that)
        g.gameMap.terrain.set(g.key(0, 2), g.makeTerrain(0, 2, {solid:'earth'}));
        g.addToMix(0, 2, {water:1500});
        g.addToMix(3, 0, {water:2500});
        g.flowStep(g.liveMaps());
        return [[g.surfaceAt(0, 2).name, Math.round(g.mixAt(0, 2).water)], Math.round(g.mixAt(3, 0).water),
            g.mixAt(1, 2).water ?? 0, g.mixAt(4, 0).water ?? 0];
    });
    // (Less the 2 mL that dried)
    expect(r).toEqual([['Mud', 1498], 2498, 0, 0]);
});

test('at the end of each turn what\'s spilled runs, in the maps in play; saved, it goes on where it was', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            water = (x, y) => Math.round(g.mixAt(x, y).water ?? 0);
        g.addToMix(3, 0, {water:1000});
        g.endPlayerTurn();
        const after = [water(3, 0), water(4, 0)];
        // A spill still running, saved and loaded, and a pool laid down
        g.addToMix(-3, 0, {water:5000});
        g.gameMap.terrain.set(g.key(0, 3), g.makeGround(0, 3, 'pool'));
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return {after, settling:copy.world.settling.has(copy.key(-3, 0)), still:copy.terrainAt(0, 3).still,
            same:[...g.world.settling].sort().join() === [...copy.world.settling].sort().join()};
    });
    expect(r).toEqual({after:[198, 133], settling:true, still:true, same:true});
});
