import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/* global put, on, hp, to */ // (the page's: see beforeEach)

/*  The Crystal Caverns' crystals (Maynard, 12-23): four that strike at what comes near them
    (see Discharges.js), and what blast and sonic damage does besides: knocks back what it
    hurts, over ledges and all (see Knockback.js). */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.fixMaxHp(c, 200);
        // (put: a crystal; on: a turn gone by, with nobody else to act in it)
        window.put = (id, x, y) => {
            const f = g.makeFixture(x, y, id);
            f.revealedAt = g.turn;
            g.gameMap.fixtures.set(g.key(x, y), f);
            return f;
        };
        window.on = (n = 1) => {for (let i = 0; i < n; i++) g.endPlayerTurn();};
        window.hp = p => Math.round(p.vitals.hp.value / hc.VITAL_UNIT);
        window.to = (p, x, y) => {
            g.gameMap.board.delete(g.key(p.x, p.y));
            p.x = x;
            p.y = y;
            g.gameMap.board.set(g.key(x, y), p.id);
        };
    });
});

test('a sonic crystal strikes what steps within 2 of it, is spent, its light coming back, and once awake reaches 5; out of reach, it\'s quiet', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), f = put('sonic_crystal', 0, 0), out = {};
        g.gameMap.rules.knockBack = '0';
        to(c, 4, 0);
        g.moveGroup(c, -1, 0);
        out.at3 = [hp(c), f.state.spent];
        g.moveGroup(c, -1, 0);
        out.at2 = [200 - hp(c), f.state.spent, f.awake, f.readyAt - g.turn];
        out.dark = hc.glowLevel(g.glowOf(f).wave, g.turn);
        // (Stepping about while it's spent does nothing)
        const was = hp(c);
        g.moveGroup(c, 0, 1);
        out.spent = was - hp(c);
        to(c, 5, 0);
        const ready = f.readyAt;
        while (g.turn < ready - 1) on();
        out.waited = was - hp(c) <= 0;
        out.rising = hc.glowLevel(g.glowOf(f).wave, g.turn);
        const before = hp(c);
        on();
        out.again = [before - hp(c), f.readyAt > g.turn];
        to(c, 6, 0);
        while (f.state.spent) on();
        out.quiet = [f.awake ?? null, f.readyAt ?? null, g.glowOf(f).wave];
        return out;
    });
    expect(r.at3).toEqual([200, false]);
    expect(r.at2[0]).toBeGreaterThanOrEqual(3);
    expect(r.at2[0]).toBeLessThanOrEqual(6);
    expect(r.at2.slice(1, 3)).toEqual([true, true]);
    expect(r.at2[3]).toBeGreaterThanOrEqual(3);
    expect(r.at2[3]).toBeLessThanOrEqual(5);
    expect([r.dark, r.spent, r.waited]).toEqual([0, 0, true]);
    expect(r.rising).toBeGreaterThan(0.5);
    expect(r.rising).toBeLessThan(1);
    expect(r.again[0]).toBeGreaterThanOrEqual(3);
    expect(r.again[1]).toBe(true);
    expect(r.quiet).toEqual([null, null, null]);
});

test('a wall\'s in its way; an enemy sets it off too; an acid one leaves 1 to 4 L of vitriol, and is 10 to 15 turns coming back', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), f = put('acid_crystal', 0, 0), out = {};
        to(c, 3, 0);
        g.gameMap.terrain.set(g.key(1, 0), g.makeWall(1, 0, 'basalt_wall'));
        g.moveGroup(c, -1, 0);
        out.wall = [g.isWall(1, 0), hp(c), f.state.spent];
        to(c, 8, 0);
        const e = g.addPiece('core', 'enemy', 0, 3, null, 'goblin');
        g.fixMaxHp(e, 50);
        g.moveGroup(e, 0, -1);
        out.enemy = [50 - hp(e), f.state.spent, f.readyAt - g.turn];
        out.pool = g.mixAt(e.x, e.y).vitriol;
        out.orc = (() => {
            const o = g.addPiece('core', 'enemy', -2, 0, null, 'shock_orc');
            return g.expectedHarm(o, g.dischargeOf(f).damage);
        })();
        return out;
    });
    expect(r.wall).toEqual([true, 200, false]);
    expect(r.enemy[0]).toBeGreaterThanOrEqual(2);
    expect(r.enemy[0]).toBeLessThanOrEqual(5);
    expect(r.enemy[1]).toBe(true);
    expect(r.enemy[2]).toBeGreaterThanOrEqual(10);
    expect(r.enemy[2]).toBeLessThanOrEqual(15);
    expect(r.pool).toBeGreaterThanOrEqual(1000);
    expect(r.pool).toBeLessThanOrEqual(4000);
    expect(r.orc).toBe(0);
});

test('a blast crystal flares when a piece of yours steps beside it, not an enemy, and bursts at the end of the next turn, less further out, lighting others', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), f = put('blast_crystal', 0, 0), other = put('blast_crystal', 0, 3), out = {};
        g.gameMap.rules.knockBack = '0';
        g.gameMap.enemyAI.takeTurn = () => {};
        const e = g.addPiece('core', 'enemy', 2, -1, null, 'goblin');
        g.fixMaxHp(e, 50);
        to(c, 6, 0);
        g.moveGroup(e, -1, 0);
        out.enemy = f.state.lit;
        to(c, 2, 0);
        g.moveGroup(c, -1, 0);
        out.lit = [f.state.lit, hp(c), g.glowOf(f).restless];
        to(c, 4, 0);
        on();
        out.wait = [hp(c), hp(e), !!g.gameMap.fixtures.get(g.key(0, 0))];
        on();
        out.burst = [200 - hp(c), 50 - hp(e), !!g.gameMap.fixtures.get(g.key(0, 0))];
        out.other = [other.state.lit, other.burstAt - g.turn];
        out.log = g.combatLog.filter(l => ['flares', 'bursts'].includes(l.kind)).map(l => l.kind);
        return out;
    });
    expect(r.enemy).toBe(false);
    expect(r.lit).toEqual([true, 200, true]);
    expect(r.wait).toEqual([200, 50, true]);
    expect(r.burst[0]).toBeGreaterThanOrEqual(3);
    expect(r.burst[0]).toBeLessThanOrEqual(5);
    expect(r.burst[1]).toBeGreaterThanOrEqual(12);
    expect(r.burst[1]).toBeLessThanOrEqual(18);
    expect(r.burst[2]).toBe(false);
    expect(r.other).toEqual([true, 2]);
    expect(r.log).toEqual(['flares', 'bursts', 'flares']);
});

test('broken from afar, a blast crystal bursts at once', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), f = put('blast_crystal', 0, 0);
        to(c, 3, 0);
        const broke = g.hurtFixture(f, 20, c);
        return {broke, there:!!g.gameMap.fixtures.get(g.key(0, 0)), lost:200 - hp(c)};
    });
    expect(r.broke).toBe(true);
    expect(r.there).toBe(false);
    expect(r.lost).toBeGreaterThanOrEqual(6);
});

test('knocked back: straight away, as far as rolled, stopped by a wall; off a ledge, it falls; the heavy hardly go; other damage doesn\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, at = p => [p.x, p.y],
            blow = (p, type, from = {x:0, y:0}) => g.knockBack(p, from, [{type, crit:0, dmg:3}]);
        g.gameMap.rules.knockProne = g.gameMap.rules.knockResist = '0';
        out.none = [blow(c, 'fire'), blow(c, 'slashing')];
        to(c, 1, 0);
        blow(c, 'sonic');
        out.sonic = at(c);
        const far = new Set();
        for (let i = 0; i < 40; i++) {
            to(c, 1, 0);
            blow(c, 'blast');
            far.add(c.x - 1);
            if (c.y !== 0) far.add('askew');
        }
        out.blast = [...far].sort();
        // (A wall behind it, and either side of that)
        for (const [x, y] of [[2, 0], [2, -1], [1, 1]]) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'basalt_wall'));
        to(c, 1, 0);
        out.wall = [blow(c, 'blast'), at(c)];
        for (const [x, y] of [[2, 0], [2, -1], [1, 1]]) g.gameMap.terrain.delete(g.key(x, y));
        // (A ledge 4 m up, from 1 to 1)
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {top:4 * hc.TERRAIN_STEPS_PER_METER}));
        to(c, 1, 0);
        const was = hp(c);
        g.gameMap.rules.knockProne = '100 * (drop > 0)';
        blow(c, 'blast');
        out.ledge = [at(c), was - hp(c), g.isProne(c), g.combatLog.filter(l => l.kind.startsWith('knocked')).slice(-2).map(l => [l.kind, l.height ?? null, l.hp ?? null])];
        const ogre = g.addPiece('core', 'enemy', -1, 0, null, 'ogre');
        out.ogre = [blow(ogre, 'sonic'), at(ogre)];
        // (Into a hole)
        const e = g.addPiece('core', 'enemy', 0, 1, null, 'goblin');
        g.gameMap.terrain.set(g.key(0, 2), g.makeHole(0, 2, 'chasm'));
        blow(e, 'sonic');
        out.hole = [g.isHole(0, 2), g.pieces.has(e.id)];
        return out;
    });
    expect(r.none).toEqual([false, false]);
    expect(r.sonic).toEqual([2, 0]);
    expect(r.blast).toEqual([1, 2, 3]);
    expect(r.wall).toEqual([false, [1, 0]]);
    expect(r.ledge).toEqual([[2, 0], 6, true, [['knocked', 4, 6], ['knocked-down', null, null]]]);
    expect(r.ogre).toEqual([false, [-1, 0]]);
    expect(r.hole).toEqual([true, false]);
});

test('it may stand firm, by its strength and agility, less the further it would go: then it isn\'t moved or knocked down', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            chance = (str, agl, cells) => {
                Object.assign(c.stats, {str, agl});
                return g.knockResistChance(c, cells);
            };
        // (Its own stats, without what its needs add)
        g.statVars = p => ({level:p.level, ...p.stats});
        out.chances = [[10, 10, 1], [10, 10, 3], [16, 16, 1], [1, 1, 3], [40, 40, 1]].map(a => chance(...a));
        // (At 10 and 10, a shove of one hex: about 4 in 10 stand)
        Object.assign(c.stats, {str:10, agl:10});
        g.gameMap.rules.knockProne = '100';
        let stood = 0, bad = 0;
        for (let i = 0; i < 400; i++) {
            to(c, 1, 0);
            g.standUp(c);
            const moved = g.knockBack(c, {x:0, y:0}, [{type:'sonic', crit:0, dmg:3}]), log = g.combatLog.at(-1).kind;
            if (!moved) stood++;
            if (moved ? c.x !== 2 || !g.isProne(c) : c.x !== 1 || g.isProne(c) || log !== 'stands-firm') bad++;
        }
        out.stood = stood / 400;
        out.bad = bad;
        return out;
    });
    expect(r.chances).toEqual([40, 20, 70, 0, 95]);
    expect(r.stood).toBeGreaterThan(0.32);
    expect(r.stood).toBeLessThan(0.48);
    expect(r.bad).toBe(0);
});

test('they\'re kept off: by the ways your pieces go by themselves, and by the enemies, who leave one that\'s flaring; and saved as they are', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), s = put('shock_crystal', 0, 0), b = put('blast_crystal', 10, 0), out = {};
        to(c, -5, 0);
        const e = g.probeOf('goblin');
        out.mine = [g.hurtsAt(c, 2, 0), g.hurtsAt(c, 3, 0), g.hurtsAt(c, 9, 0), g.hurtsAt(c, 8, 0)];
        out.theirs = [g.hurtsAt(e, 2, 0), g.hurtsAt(e, 9, 0)];
        // (Shut in by one: no way on but past it)
        out.way = [!!g.routeTo(c, 5, 0), !!g.unafraid(() => g.routeTo(c, 5, 0))];
        g.lightFuse(b);
        out.lit = [g.hurtsAt(c, 8, 0), g.hurtsAt(e, 8, 0), g.riskAt(e, 9, 0).stay > g.riskAt(e, 7, 0).stay];
        g.dischargeAt(s, c);
        out.spent = g.hurtsAt(c, 2, 0);
        const was = [s.readyAt, b.burstAt];
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const [s2, b2] = [0, 10].map(x => g.world.fixtures.get(g.key(x, 0)));
        out.saved = [s2.readyAt === was[0], s2.awake, s2.state.spent, b2.burstAt === was[1], b2.state.lit, g.dueThen(was[1], 'burst').has(b2)];
        return out;
    });
    expect(r.mine).toEqual([true, false, true, false]);
    expect(r.theirs).toEqual([true, false]);
    expect(r.way).toEqual([true, true]);
    expect(r.lit).toEqual([false, true, true]);
    expect(r.spent).toBe(false);
    expect(r.saved).toEqual([true, true, true, true, true, true]);
});
