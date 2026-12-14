import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain} from './helpers.mjs';

/*  Terrain stage 4a: liquid spilled on open ground fills the cell it's on, then runs
    downhill and spreads, holding less toward a cell the further it drops, down to its film,
    and dries; what a generator lays down stays put. See js/hc/model/Flow.js. (Water's full,
    1 mm, and the spillHoldDrop rule, 0.5 m, as the data has them.)

    On a cleared board (see clearBoard: the tests' map is flat stone), each test running
    a turn's flow itself (Game.flowStep, in the maps in play), but the one through a turn. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('a canteen poured on level stone fills its cell, a little running into the six round it, and stops there', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            water = (x, y) => Math.round((g.mixAt(x, y).water ?? 0) * 10) / 10,
            ring = n => hc.hex.disk(3, 0, n).filter(c => hc.hexDist(c, {x:3, y:0}) === n).map(c => water(c.x, c.y));
        g.addToMix(3, 0, {water:1100});
        const before = [water(3, 0), g.world.settling.has(g.key(3, 0))];
        g.flowStep(g.liveMaps());
        const out = {before, center:water(3, 0), ring:ring(1), next:Math.max(...ring(2))};
        g.flowStep(g.liveMaps());
        return {...out, later:[water(3, 0), ...ring(1)]};
    });
    // Its full, 1 mm (less 2 mL dried: see the drying test), and the rest shared out, too
    // little to run on; the next turn, nothing runs (and they dry)
    expect(r).toEqual({before:[1100, true], center:998, ring:Array(6).fill(16.7), next:0,
        later:[996, ...Array(6).fill(14.7)]});
});

test('toward each cell round it a spill holds less the further it drops: its full on the level, its film at spillHoldDrop down; what\'s over goes, the most held toward first', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            water = (x, y) => Math.round(g.mixAt(x, y).water ?? 0),
            top = (x, y, n) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:n}));
        // (A cell full, with two cells round it half full, one on the level and one 10 cm
        // down: it holds all of it toward the first, 80% toward the second, so 200 mL goes
        // there; and none to the others, as high as it)
        g.addToMix(0, 0, {water:1000});
        g.addToMix(1, 0, {water:500});
        top(0, 1, -1);
        g.addToMix(0, 1, {water:500});
        g.flowStep(g.liveMaps());
        const one = [water(0, 0), water(1, 0), water(0, 1), water(-1, 0)];
        // (Another, with one cell round it 30 cm down: 40% held toward it; and one 1 m down,
        // past the drop: only its film, 0.2 mm)
        top(5, 1, -3);
        top(9, 1, -10);
        g.addToMix(5, 0, {water:1000});
        g.addToMix(9, 0, {water:1000});
        g.flowStep(g.liveMaps());
        return {one, slope:[water(5, 0), water(5, 1)], steep:[water(9, 0), water(9, 1)]};
    });
    // (Less the 2 mL that dried, where it was already)
    expect(r).toEqual({one:[798, 498, 698, 0], slope:[398, 600], steep:[198, 800]});
});

test('down a slope it runs downhill, a cell a turn, leaving its film behind, and never up', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            water = (x, y) => g.mixAt(x, y).water ?? 0;
        // 10 cm lower for each cell east
        for (const {x, y} of hc.hex.disk(0, 0, 8)) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:-x}));
        g.addToMix(0, 0, {water:10000});
        g.flowStep(g.liveMaps());
        const first = {
            here:Math.round(water(0, 0)), east:Math.round(water(1, 0) + water(1, -1)), west:water(-1, 0) + water(-1, 1)
        };
        for (let i = 0; i < 9; i++) g.flowStep(g.liveMaps());
        const wet = hc.hex.disk(0, 0, 8).filter(c => water(c.x, c.y) > 0);
        return {first, furthest:Math.max(...wet.map(c => c.x + c.y / 2)), uphill:wet.filter(c => c.x < 0).length};
    });
    // The first turn: all but what it holds toward the cells 10 cm down (0.8 mm, and the
    // 2 mL that dried) gone: what's over a full to the two on the level, the rest east;
    // none up
    expect(r.first.here).toBe(798);
    expect(r.first.east).toBe(6343);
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
    // (Its full held toward the four on the level, what's over it shared among them; the
    // rest, but its film, into the hole)
    expect(r.left).toBeGreaterThan(5800);
    expect(r.left).toBeLessThan(6000);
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

test('water dries off, a film in about a hundred turns; blood dries slower, leaving dried blood; salt is left as a crust, that water dissolves again (Maynard, 12-13)', async ({page}) => {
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
        const round = mix => Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, Math.round(v * 100) / 100]));
        out.push(look(0, 2), [g.surfaceAt(2, 2).name, round(g.mixAt(2, 2)), g.world.settling.has(g.key(2, 2))],
            [g.surfaceAt(-2, 2).name, round(g.mixAt(-2, 2)), g.world.settling.has(g.key(-2, 2))]);
        // (Blood: 3 mL a turn, each leaving a fifth of a mL of dried blood, which stays)
        for (let i = 0; i < 40; i++) g.flowStep(g.liveMaps());
        out.push([g.surfaceAt(2, 2).name, round(g.mixAt(2, 2)), g.world.settling.has(g.key(2, 2))]);
        // (Water on the crust dissolves it, as much as it holds: 15% of the water)
        g.addToMix(-2, 2, {water:200});
        g.addToMix(-4, 2, {water:20, salt_granules:7});
        g.flowStep(g.liveMaps());
        out.push(round(g.mixAt(-2, 2)), round(g.mixAt(-4, 2)));
        return out;
    });
    expect(r).toEqual([
        ['Wet floor', 200, true], ['Wet floor', 100, true], ['Stone floor', 0, false],
        ['Bloodstain', {blood:100, dried_blood:60}, true], ['Salt crust', {salt_crust:7}, false],
        ['Dried blood', {dried_blood:80}, false],
        {water:198, salt_granules:7}, {water:18, salt_granules:2.7, salt_crust:4.3}
    ]);
});

test('acid dries to a crust that hurts nothing, and isn\'t tracked; wet again, it\'s acidic water, and burns (Maynard, 12-13)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            round = mix => Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, Math.round(v * 100) / 100])),
            look = () => [g.surfaceAt(0, 2).name, round(g.mixAt(0, 2)), g.liquidHarms(0, 2)];
        // (100 mL: half water, which dries, 2 mL a turn; the acid powder crusts once
        // there's less water than half of it)
        g.addToMix(0, 2, g.makeItem('acid', 100).parts);
        out.push(look());
        for (let i = 0; i < 20; i++) g.flowStep(g.liveMaps());
        out.push(look());
        for (let i = 0; i < 10; i++) g.flowStep(g.liveMaps());
        out.push(look(), g.world.settling.has(g.key(0, 2)), g.pickUpTrack(c, 0, 2));
        g.addToMix(0, 2, {water:200});
        g.flowStep(g.liveMaps());
        out.push(look(), g.liquidName({kind:'liquid', count:250, parts:g.liquidOn(0, 2).fluids}));
        return out;
    });
    expect(r).toEqual([
        ['Wet floor', {water:50, acid_powder:50}, true],
        ['Acid crust', {water:10, acid_powder:20, acid_crust:30}, true],
        ['Acid crust', {acid_crust:50}, false], false, null,
        ['Wet floor', {acid_powder:50, water:198}, true], 'acidic water'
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
    expect(r).toEqual({after:[998, 0], settling:true, still:true, same:true});
});

test('what runs through a cell is its current, the way it went: down a slope, downhill; none where nothing runs', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            top = (x, y, n) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:n}));
        // (A slope down to the east, 10 cm a cell: down to the cells east and north-east of
        // it)
        for (let x = 0; x <= 8; x++) for (let y = -2; y <= 2; y++) top(x, y, 10 - x);
        g.addToMix(3, 0, {water:5000});
        g.flowStep(g.liveMaps());
        const [vx, vy] = g.world.currents.get(g.key(3, 0)) ?? [0, 0],
            out = {east:vx > 1 && Math.abs(vy) < vx, dry:g.world.currents.has(g.key(7, 2))};
        // (Gone, once nothing runs there)
        g.world.settling.clear();
        g.flowStep(g.liveMaps());
        return {...out, gone:g.world.currents.size};
    });
    expect(r).toEqual({east:true, dry:false, gone:0});
});

test('out of sight, with fog of war, a cell seen before is drawn and named as it was last seen, however what lies on it changes, till it\'s seen again; saved so', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, w = g.world, c = g.getPlayerCore(),
            [x, y] = [c.x + 30, c.y], k = g.key(x, y),
            water = (game, seen) => Math.round(game.mixAt(x, y, seen).water ?? 0);
        hc.cfg.VISION.fog = true;
        w.seenCells.add(k);
        const away = !g.cellsInSight().has(k);
        // (Poured there, and run: one never seen as it is)
        g.addToMix(x, y, {water:5000});
        g.addToMix(x + 3, y, {water:5000});
        g.flowStep(g.liveMaps());
        const out = {away, now:water(g), seen:water(g, true), record:g.seenTerrainAt(x, y),
            unseen:g.seenTerrainAt(x + 3, y) === g.terrainAt(x + 3, y)};
        // A save keeps it
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.saved = copy.world.remembered.has(k) && copy.world.remembered.get(k) === null;
        // Without fog of war, as it is
        hc.cfg.VISION.fog = false;
        out.noFog = water(g, true);
        hc.cfg.VISION.fog = true;
        // In sight again, as it is, and let go
        g.visionOf = () => 40;
        g.cellsInSight();
        out.back = [water(g, true), w.remembered.has(k)];
        return out;
    });
    expect(r.now).toBeGreaterThan(900);
    expect(r).toMatchObject({away:true, seen:0, record:null, unseen:true, saved:true, noFog:r.now, back:[r.now, false]});
});
