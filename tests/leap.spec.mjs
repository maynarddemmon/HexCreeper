import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/* global high */ // (the page's: see beforeEach)

/*  A leap (Maynard, 12-23, "some sort of flight ability": a trait's, see Traits.js), and those
    that have one, the gale goblins, hobgoblins, orcs and ogres of the eolian caves: up to 3
    hexes, over anything but a wall, for half a point, then not again for 5 to 8 turns. */
const KINDS = ['wind_goblin_archer', 'wind_goblin_bomber', 'wind_hobgoblin_crossbowman', 'wind_orc_archer', 'wind_orc_spearman', 'wind_ogre'];

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.fixMaxHp(g.getPlayerCore(), 300);
        window.high = (x, y, m) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:m * hc.TERRAIN_STEPS_PER_METER}));
    });
});

test('it goes up to 3 hexes, up a ledge or down, over a hole, a piece and a fixture, but not a wall; unhurt, not exhausted, for half a point, then not till it\'s ready', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, p = g.addPiece('core', 'enemy', 5, 0, null, 'wind_orc_archer'), leap = g.leapOf(p),
            can = (x, y) => g.leapCells(g.boardView(p, true), p.id, leap).some(c => c.x === x && c.y === y), waits = new Set();
        out.leap = [leap.range, leap.cost, g.leapOf(g.getPlayerCore())];
        out.all = g.leapCells(g.boardView(p, true), p.id, leap).length;
        // (A ledge 4 m up; a hole, a piece and a crystal on the way there)
        high(8, 0, 4);
        g.gameMap.terrain.set(g.key(6, 0), g.makeHole(6, 0, 'chasm'));
        g.addPiece('core', 'enemy', 7, 0, null, 'goblin');
        g.gameMap.fixtures.set(g.key(6, 1), g.makeFixture(6, 1, 'tall_crystal'));
        out.over = [can(8, 0), can(6, 0), can(7, 0), can(6, 1), can(5, 3)];
        p.ap = 150;
        const hp = g.hpOf(p);
        out.did = [g.leapPiece(p, 8, 0), p.x, p.ap, g.innateReady(p, leap.id), g.leapPiece(p, 5, 0)];
        // (And down again)
        p.cooldowns = {};
        out.down = [g.leapPiece(p, 10, 0), g.hpOf(p) === hp, !!g.effectOn(p, 'exhausted')];
        for (let i = 0; i < 60; i++) {
            p.cooldowns = {};
            g.useInnate(p, leap);
            waits.add(p.cooldowns[leap.id] - g.turn);
        }
        out.waits = [...waits].sort();
        // (Walls all round it: no way through)
        const q = g.addPiece('core', 'enemy', -5, 0, null, 'wind_orc_archer');
        for (const c of g.neighbors(-5, 0)) g.gameMap.terrain.set(g.key(...c), g.makeWall(...c, 'basalt_wall'));
        out.walled = g.leapCells(g.boardView(q, true), q.id, leap).length;
        return out;
    });
    expect(r).toEqual({
        leap:[3, 50, null], all:36, over:[true, false, false, false, true], did:[true, 8, 100, false, false],
        down:[true, true, false], waits:[5, 6, 7, 8], walled:0
    });
});

test('all of them have something good to shoot or throw, well out of reach; none of a flight is linked', async ({page}) => {
    const r = await page.evaluate(KINDS => {
        const g = hc.app.game, bad = [];
        KINDS.forEach((id, i) => {
            const p = g.addPiece('core', 'enemy', 8 + 2 * i, 0, null, id), best = g.enemyKits(p).filter(k => !k.weaponThrow && k.src !== null)
                .reduce((b, k) => Math.max(b, k.reach), 0);
            if (!g.leapOf(p) || best < 5) bad.push([id, best]);
            g.removePiece(p);
        });
        return bad;
    }, KINDS);
    expect(r).toEqual([]);
    const flights = Object.entries(readData('entities.json5', {real:true}).enemyGroups).filter(([id]) => id.startsWith('wind_'));
    expect(flights.length).toBe(6);
    for (const [, {members}] of flights) for (const m of members) expect(KINDS).toContain(m);
});

test('the AI leaps to a ledge to shoot from, and stays on it; and leaps away from a piece beside it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, p = g.addPiece('core', 'enemy', c.x + 5, c.y, null, 'wind_orc_archer');
        for (const [dx, dy] of [[6, -1], [7, -1], [6, 0], [7, -2]]) high(c.x + dx, c.y + dy, 4);
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '1.5';
        const turn = () => {
            p.ap = 150;
            g.gameMap.enemyAI.takeTurn();
            g.turn++;
        };
        turn();
        out.up = [g.standingTop(p.x, p.y) / 10, g.combatLog.some(l => l.kind === 'leap')];
        for (let i = 0; i < 4; i++) turn();
        out.stays = g.standingTop(p.x, p.y) / 10;
        out.shoots = 300 - g.hpOf(c) > 0;
        // (On the flat, your piece beside it)
        const q = g.addPiece('core', 'enemy', c.x - 1, c.y, null, 'wind_orc_archer');
        g.removePiece(p);
        q.ap = 150;
        g.gameMap.enemyAI.takeTurn();
        out.away = g.cellDist(q, c);
        return out;
    });
    expect(r.up).toEqual([4, true]);
    expect(r.stays).toBe(4);
    expect(r.shoots).toBe(true);
    expect(r.away).toBeGreaterThan(1);
});
