/* global P, at, wall, tunnel */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture} from './helpers.mjs';

/*  Steps, and your pieces coming along after their leaders (Movement.js, Follow.js), and
    the enemies' squads marching (SquadAI.marchSquad). */

/*  The core at (0, 0), a at (1, 0) linked to it, and b at (2, 0) linked to a, on an empty
    board, all with plenty of points. On window: P(name), a piece; at(), where each is; wall(x, y), and
    tunnel(from, to), walls round the cells (from, 0) to (to, 0). */
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        g.gameMap.rules.apPool = '20';
        const a = g.addPiece('core', 'player', 1, 0, core.id), b = g.addPiece('core', 'player', 2, 0, a.id),
            ids = {core:core.id, a:a.id, b:b.id};
        for (const p of [core, a, b]) p.ap = 2000;
        g.recomputeRanks();
        window.P = name => g.pieces.get(ids[name]);
        window.at = () => Object.fromEntries(Object.keys(ids).map(n => [n, [P(n).x, P(n).y]]));
        window.wall = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
        window.tunnel = (from, to) => {
            for (let x = from - 3; x <= to + 3; x++) for (let y = -3; y <= 3; y++) if (y !== 0 || x < from || x > to) wall(x, y);
        };
    });
};

test('a step moves only the piece, whatever\'s linked to it, however far off (Maynard, 12-25); not onto one of its own, nor a wall', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, view = g.boardView(), step = (dx, dy) => g.resolveStep(view, P('core').id, dx, dy);
        wall(-1, 0);
        const out = [step(1, 0), step(-1, 0), step(1, -1)?.moves.map(m => m.slice(1))];
        for (let i = 0; i < 6; i++) g.act(P('core'), P('core').x, P('core').y - 1);
        return [...out, at(), P('a').parentId === P('core').id];
    })).toEqual([null, null, [[1, -1]], {core:[0, -6], a:[1, 0], b:[2, 0]}, true]);
});

test('a step into an enemy is an attack by the piece alone', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        // One north-east of your core, another of a
        g.addPiece('core', 'enemy', 1, -1);
        g.addPiece('core', 'enemy', 2, -1);
        const r = g.resolveStep(g.boardView(), P('core').id, 1, -1);
        return [r.attack, r.hits.map(h => [h.attacker.id === P('core').id, h.target.x, h.target.y])];
    })).toEqual([true, [[true, 1, -1]]]);
});

test('those your piece leads come along after it, each a step at a time, for their own points', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [], ap = P('a').ap;
        for (let i = 0; i < 4; i++) {
            g.playerAct(P('core'), P('core').x - 1, 0);
            out.push(at());
        }
        return {out, spent:ap - P('a').ap, cost:g.actionCost(P('a')), turn:g.turn};
    });
    expect(r.out).toEqual([1, 2, 3, 4].map(n => ({core:[-n, 0], a:[1 - n, 0], b:[2 - n, 0]})));
    expect(r.spent).toBe(4 * r.cost);
    expect(r.turn).toBe(1);
});

test('without the points they stay behind, and catch up as they get them back; one you move yourself stays till its leader moves', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, dist = () => hc.hexDist(P('a'), P('core'));
        g.removePiece(P('b'));
        g.gameMap.rules.apRecovery = '1';
        P('a').ap = 0;
        for (let i = 0; i < 3; i++) g.playerAct(P('core'), P('core').x - 1, 0);
        out.behind = dist();
        for (let i = 0; i < 4; i++) g.playerWait();
        out.after = dist();
        // By hand, off to the south
        P('a').ap = 2000;
        for (let i = 0; i < 3; i++) g.playerAct(P('a'), P('a').x, P('a').y + 1);
        out.sent = dist();
        g.playerWait();
        out.stays = dist();
        g.playerAct(P('core'), P('core').x - 1, 0);
        g.playerWait();
        out.comes = dist() < 5;
        return out;
    });
    expect(r.behind).toBe(4);
    expect(r.after).toBe(1);
    expect(r.sent).toBeGreaterThan(2);
    expect(r.stays).toBe(r.sent);
    expect(r.comes).toBe(true);
});

test('with an enemy in sight they don\'t: each is yours to move', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.addPiece('core', 'enemy', 0, -5);
        for (let i = 0; i < 3; i++) g.playerAct(P('core'), P('core').x - 1, 0);
        return at();
    })).toEqual({core:[-3, 0], a:[1, 0], b:[2, 0]});
});

test('they come along a tunnel in a line, round corners, off what would hurt them; and jump a hole there\'s no way round', async ({page}) => {
    await setUp(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        tunnel(-6, 3);
        g.gameMap.terrain.set(g.key(-3, 0), g.makeHole(-3, 0));
    });
    expect(await page.evaluate(() => {
        const g = hc.app.game, core = P('core');
        g.gameMap.rules.jumpHeight = '2';
        g.playerAct(core, -1, 0);
        g.playerAct(core, -2, 0);
        g.playerJump(core, -4, 0);
        g.playerAct(core, -5, 0);
        g.playerAct(core, -6, 0);
        for (let i = 0; i < 6; i++) {
            for (const n of ['a', 'b']) P(n).ap = 2000;
            g.followLeaders();
        }
        return at();
    })).toEqual({core:[-6, 0], a:[-5, 0], b:[-4, 0]});
    // Harm on the way: it goes round, or with no way round it, stays
    await setUp(page);
    for (const y of [-1, 0]) await putFixture(page, 0, y, 'harm');
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.removePiece(P('b'));
        g.removePiece(P('a'));
        const a = g.addPiece('core', 'player', 1, 0, P('core').id), on = [];
        a.ap = 2000;
        for (let i = 0; i < 4; i++) {
            g.playerAct(P('core'), P('core').x - 1, 0);
            on.push(!!g.fixtureAt(a.x, a.y));
        }
        for (let i = 0; i < 4; i++) g.followLeaders();
        return [on.some(Boolean), hc.hexDist(a, P('core'))];
    })).toEqual([false, 1]);
});

test('lying prone, one of them stands up to come along', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.goProne(P('a'));
        g.playerAct(P('core'), -1, 0);
        const up = !g.isProne(P('a'));
        g.playerAct(P('core'), -2, 0);
        g.followLeaders();
        return [up, at().a];
    })).toEqual([true, [-1, 0]]);
});

test('your leader dead, those it led are let go; your core dead, the game\'s over', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, a = P('a');
        g.damage(a, 99, null);
        const out = [g.pieces.has(a.id), P('b').parentId, g.over];
        g.damage(P('core'), 99, null);
        return [...out, g.over];
    })).toEqual([false, null, false, true]);
});

test('whether one is on its way after its leader is saved', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        P('a').ap = 0;
        for (let i = 0; i < 2; i++) g.playerAct(P('core'), P('core').x - 1, 0);
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return [copy.isBehind(copy.pieces.get(P('a').id)), copy.isBehind(copy.pieces.get(P('b').id))];
    })).toEqual([true, false]);
});

// ---- Squads marching ----

/*  Enemies at cells, the first leading the rest, with the points to act; after n turns'
    marching at your core, where each is, as [[x, y], ...] for each turn. */
const march = (page, cells, n, {spent = []} = {}) => page.evaluate(([cells, n, spent]) => {
    const g = hc.app.game, root = g.addPiece('core', 'enemy', ...cells[0]),
        all = [root, ...cells.slice(1).map(c => g.addPiece('core', 'enemy', ...c, root.id))], out = [];
    g.recomputeRanks();
    for (let i = 0; i < n; i++) {
        all.forEach((p, k) => {p.ap = spent.includes(k) ? 0 : 100;});
        g.gameMap.enemyAI.marchSquad(root, g.distanceField(g.piecesOf('player')));
        out.push(all.map(p => [p.x, p.y]));
    }
    return out;
}, [cells, n, spent]);

const board = async page => {
    await startGame(page);
    await clearBoard(page);
};

test('a squad far off marches each piece for its own points, one behind another in a tunnel', async ({page}) => {
    await board(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        for (let x = 8; x <= 24; x++) for (let y = -2; y <= 2; y++) if (y) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
    });
    // Led from behind, the middle one without the points: only the front one goes
    expect(await march(page, [[20, 0], [19, 0], [18, 0]], 1, {spent:[1]})).toEqual([[[20, 0], [19, 0], [17, 0]]]);
    await page.evaluate(() => {
        const g = hc.app.game;
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
    });
    expect(await march(page, [[20, 0], [19, 0], [18, 0]], 3)).toEqual([1, 2, 3].map(n => [[20 - n, 0], [19 - n, 0], [18 - n, 0]]));
});

test('marching, those ahead of their leader wait for it, unless it can\'t come on', async ({page}) => {
    await board(page);
    const one = (await march(page, [[20, 0], [16, 0]], 2)).map(t => t.map(([x]) => x));
    // (More than 2 nearer than it: it waits till it's come up to 2)
    expect(one).toEqual([[19, 16], [18, 16]]);
    await board(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        for (const [x, y] of g.neighbors(20, 0)) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
    });
    expect((await march(page, [[20, 0], [16, 0]], 1))[0]).toEqual([[20, 0], [15, 0]]);
});
