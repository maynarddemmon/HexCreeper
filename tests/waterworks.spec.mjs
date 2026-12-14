/* global place */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain} from './helpers.mjs';

/*  Terrain stage 4c, part 4: running water's buffers, springs and drains. A map's buffers
    are stores of one fluid each; a spring puts up to its rate of its buffer's fluid on its
    cell each turn, as much as the buffer has; a drain takes up to its rate of what lies on
    its cell; what a sink takes (a drain, a hole, drying) goes to its own buffer if it's of
    that fluid, else the fluid's default (the buffer named for it), else any buffer of it,
    else it's gone. See js/hc/model/Flow.js: Running water.

    On a cleared board (see clearBoard: the tests' map is flat stone), each test running a
    turn's waterworks and flow itself, but the one through a turn. Oil doesn't dry; blood
    does, 3 mL a turn on a cell (Maynard, 12-13), what dries going to its buffer too. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // (A spring or a drain at (x, y), with what's its own)
    await page.evaluate(() => {
        const g = hc.app.game;
        window.place = (x, y, kind, own = {}) =>
            g.gameMap.fixtures.set(g.key(x, y), Object.assign(g.makeFixture(x, y, kind), own));
    });
});

test('a spring puts up to its rate of its buffer\'s fluid on its cell each turn, as much as the buffer has, and an empty one gives nothing', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap,
            water = () => Math.round(g.mixAt(0, 0).water ?? 0);
        // (Its rate its own: its kind's is 1000)
        place(0, 0, 'spring', {buffer:'stream', rate:400});
        m.buffers.set('stream', {fluid:'water', ml:1000});
        const out = [];
        for (let i = 0; i < 4; i++) {
            g.waterworksStep(g.liveMaps());
            out.push([water(), Math.round(m.buffers.get('stream').ml)]);
        }
        // (One with no buffer gives nothing; one at its kind's rate, running from now on)
        place(5, 0, 'spring');
        place(9, 0, 'spring', {buffer:'deep'});
        m.buffers.set('deep', {fluid:'oil', ml:5000});
        g.waterworksStep(g.liveMaps());
        return {out, none:g.mixAt(5, 0).water ?? 0, kinds:Math.round(g.mixAt(9, 0).oil ?? 0),
            settling:g.world.settling.has(g.key(9, 0)), fixture:hc.fixtures.get('spring').spring,
            walk:[g.fixtureBlocks(0, 0), g.fixtureBlocks(5, 0)]};
    });
    expect(r).toEqual({out:[[400, 600], [800, 200], [1000, 0], [1000, 0]], none:0, kinds:1000, settling:true,
        fixture:{rate:1000}, walk:[false, false]});
});

test('a drain takes up to its rate of what lies on its cell: its buffer\'s fluid into it, the rest into the fluid\'s default, else any buffer of it, else it\'s gone', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap,
            ml = name => Math.round(m.buffers.get(name)?.ml ?? -1),
            on = () => Object.fromEntries(Object.entries(g.mixAt(0, 0)).map(([k, v]) => [k, Math.round(v)]));
        place(0, 0, 'drain', {buffer:'lake'});
        m.buffers.set('lake', {fluid:'oil', ml:0});
        // (Half of each: 1000 of 2000)
        g.addToMix(0, 0, {oil:1500, blood:500});
        g.waterworksStep(g.liveMaps());
        const first = [on(), ml('lake')];
        // (Any buffer of blood, then its default over it; all of it now)
        m.fixtures.get(g.key(0, 0)).rate = 5000;
        m.buffers.set('gore', {fluid:'blood', ml:0});
        g.addToMix(0, 0, {blood:250});
        g.waterworksStep(g.liveMaps());
        const second = [on(), ml('lake'), ml('gore')];
        m.buffers.set('blood', {fluid:'blood', ml:100});
        g.addToMix(0, 0, {blood:300});
        g.waterworksStep(g.liveMaps());
        return {first, second, third:[on(), ml('gore'), ml('blood')]};
    });
    expect(r).toEqual({
        first:[{oil:750, blood:250}, 750],
        second:[{}, 1500, 500],
        third:[{}, 500, 400]
    });
});

test('what a stream\'s hole swallows, and what dries on its bed, go back into its own buffer, not another of the fluid', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap;
        m.buffers.set('creek', {fluid:'water', ml:0});
        m.buffers.set('river', {fluid:'water', ml:0});
        // (The river's chasm, and a cell of its bed next to it, wet; a creek's bed cell, wet)
        m.terrain.set(g.key(-1, 0), g.makeHole(-1, 0, 'chasm', m, 'river'));
        m.terrain.set(g.key(0, 0), g.makeGround(0, 0, {water:10000}, {still:false, bed:true, stream:'river'}));
        m.terrain.set(g.key(5, 0), g.makeGround(5, 0, {water:1000}, {still:false, bed:true, stream:'river'}));
        g.settle(0, 0);
        g.settle(5, 0);
        g.flowStep(g.liveMaps());
        return {creek:m.buffers.get('creek').ml, river:Math.round(m.buffers.get('river').ml), kept:g.terrainAt(0, 0).stream};
    });
    // (Into the chasm, and 2 mL dried off each)
    expect(r.creek).toBe(0);
    expect(r.river).toBeGreaterThan(1000);
    expect(r.kept).toBe('river');
});

test('what a hole swallows and what dries go into the fluid\'s buffer; with none, they\'re gone', async ({page}) => {
    await putTerrain(page, -1, 0, 'hole', 'chasm');
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap,
            all = part => hc.hex.disk(0, 0, 3).reduce((n, c) => n + (g.mixAt(c.x, c.y)?.[part] ?? 0), 0);
        m.buffers.set('oil', {fluid:'oil', ml:0});
        m.buffers.set('water', {fluid:'water', ml:0});
        g.addToMix(0, 0, {oil:10000});
        g.addToMix(5, 0, {water:1000});
        g.flowStep(g.liveMaps());
        const kept = {oil:Math.round(all('oil') + m.buffers.get('oil').ml), swallowed:m.buffers.get('oil').ml > 0,
            water:Math.round(hc.hex.disk(5, 0, 2).reduce((n, c) => n + (g.mixAt(c.x, c.y)?.water ?? 0), 0)),
            dried:Math.round(m.buffers.get('water').ml)};
        // (No buffer of it: gone)
        m.buffers.clear();
        g.addToMix(0, 0, {oil:10000});
        const before = all('oil');
        g.flowStep(g.liveMaps());
        return {kept, lost:all('oil') < before - 1};
    });
    // (The water that dried: 2 mL, its 0.2 mm a hundred turns on the one cell)
    expect(r).toEqual({kept:{oil:10000, swallowed:true, water:998, dried:2}, lost:true});
});

test('through turns a spring\'s fluid runs down to a drain and back into its buffer, round and round, none made or lost', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap,
            cells = [0, 1, 2, 3, 4].map(x => ({x, y:0})),
            blood = () => cells.reduce((n, c) => n + (g.mixAt(c.x, c.y)?.blood ?? 0), 0);
        // (A channel east, 10 cm lower a cell, walled round: the spring at its top, the
        // drain at its foot)
        for (const {x, y} of hc.hex.disk(2, 0, 4)) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'stone_wall'));
        for (const {x, y} of cells) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:-x}));
        place(0, 0, 'spring', {buffer:'stream', rate:1000});
        place(4, 0, 'drain', {buffer:'stream', rate:5000});
        m.buffers.set('stream', {fluid:'blood', ml:5000});
        // (The first turn, the game's own)
        g.endPlayerTurn();
        const first = [Math.round(g.mixAt(0, 0).blood), m.buffers.get('stream').ml];
        let given = 1000;
        for (let i = 1; i < 40; i++) {
            given += Math.min(1000, m.buffers.get('stream').ml);
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        return {first, total:Math.round(blood() + m.buffers.get('stream').ml), given};
    });
    // (Some held on the slope, 0.8 mm a cell; the rest comes round again, so it gives more
    // than the buffer had to begin with)
    expect(r.total).toBe(5000);
    expect(r.given).toBeGreaterThan(10000);
    // (What's held toward the cell down the slope, 80%, stays, less the 3 mL that dried,
    // back into the buffer)
    expect(r.first).toEqual([797, 4003]);
});

test('a map\'s file gives it buffers, and its springs and drains their buffers and rates; they\'re saved as they are', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, warn = console.warn, warned = [];
        console.warn = (...a) => warned.push(a.join(' '));
        let buffers, placed;
        try {
            buffers = hc.parseBuffers({stream:{water:5000}, water:{water:0}, mixed:{water:1, oil:2}, odd:{nothing:5},
                less:{oil:-1}}, 'Test');
            placed = hc.parsePlacedFixtures([
                {fixture:'spring', at:{place:'p'}, buffer:'stream', rate:250},
                {fixture:'drain', at:{place:'q'}},
                {fixture:'drain', at:{place:'q'}, rate:-5}, {fixture:'spring', at:{place:'p'}, buffer:''}
            ], 'Test');
            m.placedFixtures = placed;
            m.placeOf = name => ({p:{x:2, y:0}, q:{x:4, y:0}})[name] ?? null;
            m.placeWaiting(g);
        } finally {
            console.warn = warn;
        }
        const own = f => f && {subtype:f.subtype, buffer:f.buffer ?? null, rate:f.rate ?? null},
            here = {spring:own(m.fixtures.get(g.key(2, 0))), drain:own(m.fixtures.get(g.key(4, 0)))};
        m.buffers.set('stream', {fluid:'water', ml:1234});
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const cm = copy.gameMap;
        return {buffers, placed, warned:warned.length, here,
            saved:[Object.fromEntries(cm.buffers), own(cm.fixtures.get(g.key(2, 0)))]};
    });
    expect(r.buffers).toEqual({stream:{fluid:'water', ml:5000}, water:{fluid:'water', ml:0}});
    expect(r.placed).toEqual([{fixture:'spring', place:'p', own:{buffer:'stream', rate:250}},
        {fixture:'drain', place:'q'}]);
    expect(r.warned).toBe(5);
    expect(r.here).toEqual({spring:{subtype:'spring', buffer:'stream', rate:250},
        drain:{subtype:'drain', buffer:null, rate:null}});
    expect(r.saved).toEqual([{stream:{fluid:'water', ml:1234}}, {subtype:'spring', buffer:'stream', rate:250}]);
});
