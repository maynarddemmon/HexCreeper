import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/* global west, wall, high, at */ // (the page's: see beforeEach)

/*  Gusts of wind (Maynard, 12-23, for the Eolian Caves: "periodic wind gusts that push the
    pieces 1 hex. Maybe once every 10-15 turns"): in a map with "gusts", with a turn's warning;
    see Gusts.js. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap;
        g.fixMaxHp(g.getPlayerCore(), 100);
        m.rules.knockResist = '0';
        m.def = {...m.def, gusts:{every:[10, 15]}};
        window.west = hc.bridges.DIR_NAMES.indexOf('w');
        window.wall = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'basalt_wall'));
        window.high = (x, y, m) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:m * hc.TERRAIN_STEPS_PER_METER}));
        window.at = p => [p.x, p.y];
    });
});

test('it blows every 10 to 15 turns, and rises the turn before, said where from; kept with the game; none in a map without', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, c = g.getPlayerCore(), blew = [], out = {};
        g.gameMap.enemyAI.takeTurn = () => {};
        g.tickNeeds = () => {};
        for (let i = 0; i < 140; i++) {
            const n = g.combatLog.length;
            g.endPlayerTurn();
            for (const e of g.combatLog.slice(n)) if (e.kind.startsWith('gust')) blew.push([e.kind, g.turn, e.from]);
        }
        const gusts = blew.filter(b => b[0] === 'gust'), gaps = gusts.slice(1).map((b, i) => b[1] - gusts[i][1]);
        out.n = gusts.length;
        out.gaps = [Math.min(...gaps) >= 10, Math.max(...gaps) <= 15];
        out.warned = gusts.every(b => blew.some(w => w[0] === 'gust-rising' && w[1] === b[1] - 1 && w[2] === b[2]));
        m.gust = {at:g.turn + 1, from:2};
        out.rising = [g.windRising(c.x, c.y), (m.gust.at++, g.windRising(c.x, c.y))];
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.saved = [g.gameMap.gust.at - g.turn, g.gameMap.gust.from];
        g.gameMap.def = {...g.gameMap.def, gusts:null};
        g.gameMap.gust = null;
        g.endPlayerTurn();
        out.none = g.gameMap.gust;
        out.parse = [hc.parseGusts(undefined), hc.parseGusts({every:[10, 15]}), hc.parseGusts({every:[1, 5]}) === undefined, hc.parseGusts({every:3}) === undefined];
        return out;
    });
    expect(r.n).toBeGreaterThanOrEqual(8);
    expect(r).toMatchObject({
        gaps:[true, true], warned:true, rising:[2, null], saved:[2, 2], none:null, parse:[null, {every:[10, 15]}, true, true]
    });
});

test('it shoves what\'s in it a hex downwind; not what\'s behind a wall, higher ground or a pillar, lying down, or riding it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, add = (x, y, id = 'orc') => g.addPiece('core', 'enemy', x, y, null, id),
            open = add(3, 0), walled = add(3, 3), ledge = add(3, -3), low = add(0, 4), behind = add(-3, 3), down = add(-3, 0), gale = add(-3, -3, 'wind_orc_archer');
        wall(1, 3);
        high(2, -3, 3);
        high(-1, 4, 1); // (too low to shelter it)
        g.gameMap.fixtures.set(g.key(-4, 3), g.makeFixture(-4, 3, 'tall_crystal'));
        g.goProne(down);
        const pieces = {core:c, open, walled, ledge, low, behind, down, gale}, was = Object.fromEntries(Object.entries(pieces).map(([k, p]) => [k, at(p)]));
        g.blowGust(west);
        for (const [k, p] of Object.entries(pieces)) out[k] = [p.x - was[k][0], p.y - was[k][1]];
        out.prone = [c, open, low].some(p => g.isProne(p));
        return out;
    });
    expect(r).toEqual({
        core:[1, 0], open:[1, 0], low:[1, 0], walled:[0, 0], ledge:[0, 0], behind:[0, 0], down:[0, 0], gale:[0, 0], prone:false
    });
});

test('pieces linked in a row go each a hex, the furthest downwind first, their links staying; over a ledge, one falls; each may stand firm', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            a = g.addPiece('core', 'player', c.x + 1, c.y, c.id), b = g.addPiece('core', 'player', c.x + 2, c.y, a.id);
        g.fixMaxHp(b, 100);
        g.fixMaxHp(a, 100);
        g.blowGust(west);
        out.moved = [c, a, b].map(p => p.x);
        out.linked = [a.parentId === c.id, b.parentId === a.id];
        // (The first of them over a drop of 4 m)
        for (let x = -2; x <= 3; x++) high(x, 0, 4);
        const was = g.hpOf(b);
        out.threat = (g.gameMap.gust = {at:g.turn + 1, from:west}, [g.windThreatens(b), g.windThreatens(a)]);
        g.blowGust(west);
        out.fell = [b.x, was - g.hpOf(b)];
        g.gameMap.rules.knockResist = '100';
        const before = [c, a].map(at);
        g.blowGust(west);
        out.firm = JSON.stringify([c, a].map(at)) === JSON.stringify(before);
        return out;
    });
    expect(r).toEqual({moved:[1, 2, 3], linked:[true, true], threat:[true, false], fell:[4, 6], firm:true});
});
