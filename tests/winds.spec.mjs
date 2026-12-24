import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/* global gulf, put, at, wall, high, turn, EAST */ // (the page's: see beforeEach)

/*  Steady winds and updrafts (Maynard, 12-23, for the Wind Caverns): see Winds.js. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, c = g.getPlayerCore();
        g.fixMaxHp(c, 100);
        c.ap = 100000;
        m.rules.knockResist = '0';
        g.tickNeeds = () => {};
        m.enemyAI.takeTurn = () => {};
        window.gulf = (x, y) => m.terrain.set(g.key(x, y), g.makeHole(x, y, 'chasm'));
        window.wall = (x, y) => m.terrain.set(g.key(x, y), g.makeWall(x, y, 'basalt_wall'));
        window.high = (x, y, up) => m.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:up * hc.TERRAIN_STEPS_PER_METER}));
        window.put = (x, y, kind, more) => {
            const f = g.makeFixture(x, y, kind);
            Object.assign(f, {revealedAt:0, ...more});
            m.fixtures.set(g.key(x, y), f);
            return f;
        };
        window.at = p => [p.x, p.y];
        window.turn = () => {
            g.endPlayerTurn();
            c.ap = 100000;
        };
        window.EAST = hc.bridges.DIR_NAMES.indexOf('e');
    });
});

test('a steady wind pushes what ends its turn in it a hex the way it blows, every turn; not what lies prone, or rides the wind; into a hole, to its death', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            add = (x, y, id = 'orc') => g.addPiece('core', 'enemy', x, y, null, id);
        for (let x = 0; x < 3; x++) put(x, 0, 'steady_wind', {facing:EAST});
        for (const y of [3, 5]) for (let x = 0; x < 4; x++) put(x, y, 'steady_wind', {facing:EAST});
        const down = add(1, 3), gale = add(1, 5, 'wind_orc_archer'), before = [at(down), at(gale)];
        g.goProne(down);
        g.standEnemiesUp = () => {};
        turn();
        out.once = at(c);
        turn();
        turn();
        out.past = at(c); // (off the end of it, out of it)
        turn();
        out.rests = at(c);
        out.others = JSON.stringify([at(down), at(gale)]) === JSON.stringify(before);
        // Against a wall, it stays
        const f = put(3, 0, 'steady_wind', {facing:EAST});
        wall(4, 0);
        turn();
        out.wall = at(c);
        // Over the edge: Go to is told, and it falls
        out.safe = g.windThreatens(c);
        g.gameMap.terrain.delete(g.key(4, 0));
        gulf(4, 0);
        out.threatens = [g.windThreatens(c), g.windWords(f), g.riskAt(c, 3, 0).lethal, g.riskAt(c, 2, 0).lethal];
        const q = add(3, 8);
        put(3, 8, 'steady_wind', {facing:EAST});
        gulf(4, 8);
        g.applyMoves(c, [[c.id, -3, 0]], true);
        turn();
        out.fell = [g.pieces.has(q.id), g.combatLog.some(e => e.kind === 'knocked-in')];
        return out;
    });
    expect(r).toEqual({
        once:[1, 0], past:[3, 0], rests:[3, 0], others:true, wall:[3, 0], safe:false,
        threatens:[true, [expect.stringMatching(/^Blowing /)], true, false], fell:[false, true]
    });
});

test('a step along it costs less, one against it more; a shot through it goes astray; smoke goes with it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, [ex, ey] = hc.hex.dirs[EAST];
        for (let x = -1; x < 6; x++) put(x, 0, 'steady_wind', {facing:EAST});
        const cost = d => g.windStepOf(0, 0, ...hc.hex.dirs[d]);
        out.steps = [0, 1, 2, 3, 4, 5].map(i => cost((EAST + i) % 6));
        out.none = g.windStepOf(0, 5, 1, 5);
        g.apMax = () => 200;
        out.moves = [g.moveCost(c, {moves:[[c.id, ex, ey]]}), g.moveCost(c, {moves:[[c.id, -ex, -ey]]})];
        // Shots: down the wind, up it, across it
        out.shots = [g.windOnShot([[1, 0], [2, 0], [3, 0]], [1, 0]), g.windOnShot([[1, 0], [2, 0], [3, 0]], [-1, 0]), g.windOnShot([[1, 0], [2, 0]], [0, 1]), g.windOnShot([[1, 5]], [0, 1])];
        const q = g.addPiece('core', 'enemy', 0, 4, null, 'wind_orc_archer'), calm = g.attackOption(q, c)?.adj;
        for (let y = 1; y < 5; y++) put(0, y, 'steady_wind', {facing:EAST});
        out.adj = [typeof calm, g.attackOption(q, c)?.adj - calm];
        // Smoke
        g.world.gases.clear();
        g.addGas(2, 0, 'smoke', 80, true);
        g.gasStep([g.gameMap]);
        out.smoke = [g.gasAt(3, 0)?.smoke > (g.gasAt(1, 0)?.smoke ?? 0) * 3, g.gasAt(3, 0)?.smoke > g.gasAt(2, 0)?.smoke];
        return out;
    });
    expect(r.steps[0]).toBe(0.75);
    expect(r.steps[3]).toBe(1.5);
    expect(r.steps.slice(1, 3).concat(r.steps.slice(4)).every(v => v > 0.75 && v < 1.5)).toBe(true);
    expect(r.none).toBe(1);
    expect(r.moves[0]).toBe(75);
    expect(r.moves[1]).toBe(150);
    expect(r.shots).toEqual([0, -3, -2, 0]);
    expect(r.adj).toEqual(['number', -4]); // (-5 in all, one of them its target's own cell's, already)
    expect(r.smoke).toEqual([true, true]);
});

test('an updraft holds what steps on it for a turn; another turn on the same one, it falls to its death; a step off, or to the next, and it doesn\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, kinds = n => g.combatLog.slice(n).map(e => e.kind);
        for (let x = 1; x < 4; x++) for (let y = -2; y < 3; y++) gulf(x, y);
        out.bare = g.isOpen(1, 0);
        for (let x = 1; x < 4; x++) put(x, 0, 'updraft', {top:0});
        high(4, 0, 4);
        out.open = [g.isOpen(1, 0), g.isHole(1, 0), g.isHole(1, 1)];
        out.risk = [g.riskAt(c, 1, 0).lethal, g.routeTo(c, 1, 0)];
        out.offered = g.legalMoves(c).some(m => m.moves?.some(([, x, y]) => x === 1 && y === 0));
        const step = (x, y) => g.playerAct(c, x, y, 'fixed');
        let n = g.combatLog.length;
        c.ap = 200;
        out.step = [step(1, 0), at(c), c.ap];
        out.drop = g.dropProblem(c, g.makeItem('rock').id) && (() => {
            const it = g.makeItem('rock');
            g.addItem(c, it, true);
            return g.dropProblem(c, it.id);
        })();
        turn();
        out.held = [at(c), kinds(n).includes('lifted'), g.liftDrops(c), g.windThreatens(c)];
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const d = g.getPlayerCore();
        g.gameMap.enemyAI.takeTurn = () => {};
        out.saved = d.lifted;
        const go = (x, y) => (d.ap = 100000, g.playerAct(d, x, y, 'fixed'));
        go(2, 0);
        out.next = [at(d), g.liftDrops(d)];
        g.endPlayerTurn();
        // (Back to the first: it's held afresh)
        go(1, 0);
        g.endPlayerTurn();
        go(2, 0);
        go(3, 0);
        g.endPlayerTurn();
        // Up onto a ledge 4 m up, as onto level ground
        out.climb = [g.climbRiseOf(3, 0, 4, 0), g.isClimb((4), d)];
        out.up = [go(4, 0), at(d)];
        g.endPlayerTurn();
        out.off = [d.lifted ?? null, g.hpOf(d) > 0, g.over];
        // One that stays
        const q = g.addPiece('core', 'enemy', 1, 0, null, 'orc'), gale = g.addPiece('core', 'enemy', 3, 0, null, 'wind_orc_archer');
        g.endPlayerTurn();
        out.orc = g.pieces.has(q.id);
        g.endPlayerTurn();
        out.gone = [g.pieces.has(q.id), g.combatLog.some(e => e.kind === 'lift-fell'), !!g.groundAt(1, 0)?.inventory.items.length, g.pieces.has(gale.id)];
        return out;
    });
    expect(r).toEqual({
        bare:false, open:[true, false, true], risk:[true, null], offered:true, step:[true, [1, 0], 150], drop:'lift', held:[[1, 0], true, true, true],
        saved:[1, 0], next:[[2, 0], false], climb:[0, true], up:[true, [4, 0]], off:[null, true, false], orc:true, gone:[false, true, false, true]
    });
});

test('a fitful updraft blows, and stops, with a turn\'s warning; what\'s on it then falls, even what rides the wind', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {};
        gulf(3, 0);
        const f = put(3, 0, 'fitful_updraft', {top:0, phase:0}), [on, off] = hc.fixtures.get('fitful_updraft').lifts.every;
        out.cycle = Array.from({length:on + off}, (_, i) => g.liftBlows(f, i));
        out.words = [0, on - 1, on].map(t => (g.turn = t, g.windWords(f)[0]));
        out.open = [on - 1, on].map(t => (g.turn = t, g.isOpen(3, 0)));
        g.turn = on - 2;
        const gale = g.addPiece('core', 'enemy', 3, 0, null, 'wind_orc_archer');
        out.drops = [g.liftDrops(gale)];
        g.endPlayerTurn();
        out.drops.push(g.liftDrops(gale), g.pieces.has(gale.id));
        g.endPlayerTurn();
        out.gone = !g.pieces.has(gale.id);
        out.parse = [hc.parseLifts(undefined), hc.parseLifts({}), hc.parseLifts({every:[0, 2]}) === undefined, hc.parseBlows({}), hc.parseBlows({push:0}) === undefined];
        return out;
    });
    expect(r).toEqual({
        cycle:[true, true, true, true, true, false, false, false], words:['Blowing', expect.stringContaining('Dying down'), expect.stringContaining('Still')],
        open:[true, false], drops:[false, true, true], gone:true, parse:[null, {every:null}, true, {push:1}, true]
    });
});

test('a gust can push further than a hex', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, c = g.getPlayerCore();
        m.def = {...m.def, gusts:hc.parseGusts({every:[6, 10], cells:2})};
        g.blowGust((EAST + 3) % 6);
        return [at(c), hc.parseGusts({every:[6, 10], cells:0}) === undefined, g.combatLog.find(e => e.kind === 'blown').cells];
    });
    expect(r).toEqual([[2, 0], true, 2]);
});
