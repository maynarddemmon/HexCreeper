import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, T} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page, {animate:true});  // (these test it)
    await clearBoard(page);
});

test('moves are recorded to animate: a step as a step, a jump as a jump', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.motions = [];
        g.playerAct(c, 0, 1);
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '2';
        const step = g.motions.map(m => [m.from, m.to, m.jump]);
        g.playerWait();
        g.motions = [];
        g.playerJump(c, -2, 1);
        return {step, jump:g.motions.map(m => [m.id === c.id, m.from, m.to, m.jump, m.dur === hc.cfg.ANIM.JUMP_MS])};
    });
    expect(r.step).toEqual([[[0, 0], [0, 1], false]]);
    expect(r.jump).toEqual([[true, [0, 1], [-2, 1], true, true]]);
});

test('a jump goes up over what\'s under it and down again (Maynard, 12-31: between pinnacles it dipped into the chasm): over a pit, down a cliff', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view, [x, y] = [c.x, c.y],
            ground = (i, m) => g.gameMap.terrain.set(g.key(x + i, y), g.makeTerrain(x + i, y, {solid:'limestone_wall', top:m * 10})),
            // (How high it's drawn, at so many parts of the way, to a tenth of a meter)
            arc = (to, n = 8) => {
                g.motions = [];
                g.motionFx(c, [x, y], [x + to, y], true);
                const m = g.motions[0], out = [];
                for (let i = 1; i < n; i++) {
                    g.motions = [m];
                    V.render(m.t0 + m.dur * i / n);
                    out.push(V.tokens.find(t => t.p === c).z);
                }
                return out;
            }, high = g.jumpHeightOf(c), near = (a, b) => Math.abs(a - b) < 0.05, out = {};
        ground(0, 3);
        ground(1, -9);
        ground(2, 3);
        g.world.changed();
        const over = arc(2);
        out.over = [Math.min(...over) > 3, near(Math.max(...over), 3 + high), near(over[0], over[6])];
        ground(2, -5);
        g.world.changed();
        const down = arc(2, 40), top = down.indexOf(Math.max(...down));
        out.down = [near(down[top], 3 + high), down.every((z, i) => z > -5 && (!i || (i <= top ? z >= down[i - 1] : z <= down[i - 1])))];
        // (A step is along the ground still)
        g.motions = [];
        ground(1, 3);
        g.world.changed();
        g.motionFx(c, [x, y], [x + 1, y]);
        const m = g.motions[0];
        V.render(m.t0 + m.dur / 2);
        out.step = V.tokens.find(t => t.p === c).z;
        return out;
    });
    expect(r).toEqual({over:[true, true, true], down:[true, true], step:3});
});

test('in the enemies\' turn a squad\'s actions play one after another, but steps by different pieces of it at once, and squads at once', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, {MOVE_MS} = hc.cfg.ANIM;
        const a = g.addPiece('core', 'enemy', -6, -6), a2 = g.addPiece('core', 'enemy', -5, -6, a.id),
            b = g.addPiece('core', 'enemy', 6, -6);
        g.recomputeRanks();
        g.gameMap.enemyAI.planSquad = squad => squad[0] === a
            ? [{id:a2.id, dx:1, dy:0}, {id:a.id, dx:1, dy:0}, {id:a2.id, dx:1, dy:0}]
            : [{id:b.id, dx:-1, dy:0}];
        a.ap = b.ap = 100;
        a2.ap = 200;
        g.gameMap.enemyAI.attrs.planRange = 100;
        g.motions = [];
        g.enemyPhase();
        const t = id => g.motions.filter(m => m.id === id).map(m => m.t0);
        return {
            a2:t(a2.id).length, a:t(a.id).length, b:t(b.id).length,
            together:Math.abs(t(a.id)[0] - t(a2.id)[0]) < 5,
            inTurn:t(a2.id)[1] - t(a2.id)[0] >= MOVE_MS - 1,
            atOnce:Math.abs(t(b.id)[0] - t(a2.id)[0]) < MOVE_MS,
            track:g.track
        };
    });
    expect(r).toEqual({a2:2, a:1, b:1, together:true, inTurn:true, atOnce:true, track:null});
});

test('moving a piece again drops what of its move was still to play', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.motions = [];
        g.playerAct(c, 1, 0);
        c.ap = 100;
        g.playerAct(c, 2, 0);
        return g.motions.filter(m => m.id === c.id).map(m => m.to);
    });
    expect(r).toEqual([[2, 0]]);
});

test('a piece destroyed in a squad\'s later action stays drawn until then', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(0, -1, c);
        const kid = g.pieceAt(0, -1);
        g.playerWait();
        g.setHp(kid, 1);
        // The squad steps its leader, then strikes your piece with the other.
        const e = g.addPiece('core', 'enemy', 2, -3), e2 = g.addPiece('core', 'enemy', 1, -2, e.id);
        g.recomputeRanks();
        g.gameMap.enemyAI.planSquad = () => [{id:e.id, dx:0, dy:1}, {id:e2.id, dx:-1, dy:1, attack:true}];
        g.gameMap.enemyAI.attrs.planRange = 100;
        g.effects = [];
        const now = performance.now();
        g.enemyPhase();
        const burst = g.effects.find(f => f.burst && f.piece?.id === kid.id);
        return {gone:!g.pieces.has(kid.id), later:burst.t0 - now >= hc.cfg.ANIM.MOVE_MS - 1};
    });
    expect(r).toEqual({gone:true, later:true});
});

test('with Animate pieces off, nothing is animated, and the enemies\' turn shows at once', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        hc.settings.set('animate', false);
        g.motions = [];
        g.playerAct(c, 1, 0);
        const moved = g.motions.length;
        g.setGold(100);
        g.playerPlace(1, -1, c);
        const kid = g.pieceAt(1, -1);
        g.setHp(kid, 1);
        const e = g.addPiece('core', 'enemy', 3, -3), e2 = g.addPiece('core', 'enemy', 2, -2, e.id);
        g.recomputeRanks();
        g.gameMap.enemyAI.planSquad = () => [{id:e.id, dx:0, dy:1}, {id:e2.id, dx:-1, dy:1, attack:true}];
        g.gameMap.enemyAI.attrs.planRange = 100;
        g.effects = [];
        g.enemyPhase();
        // At once: nothing is put off till after the enemies' turn is over.
        const end = performance.now();
        return {moved, enemyMoves:g.motions.length, killed:!g.pieces.has(kid.id), atOnce:g.effects.every(f => f.t0 - (f.delay || 0) <= end)};
    });
    expect(r).toEqual({moved:0, enemyMoves:0, killed:true, atOnce:true});
});

test('Animate pieces is a preference: in Settings, kept for the whole app, not something a map sets, not in a brief', async ({page}) => {
    await button(page, T('tip-settings')).click();
    await expect(page.getByText(T('settings-group-display'), {exact:true}).filter({visible:true})).toBeVisible();
    await page.getByText(T('setting-animate'), {exact:true}).filter({visible:true}).click();
    expect(await page.evaluate(() => [hc.cfg.ANIM.on, JSON.parse(localStorage.getItem('hc.prefs'))]))
        .toEqual([false, {animate:false}]);
    await page.keyboard.press('Escape');
    // A map can't change it, and it carries over to other maps.
    expect(await page.evaluate(() => [hc.settings.cleanRules({animate:true}, 'Map test'), hc.cfg.ANIM.on, hc.settings.get('animate')])).toEqual([{}, false, false]);
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play Open Ground').click();
    await expect(page.getByText(T('brief-seed'), {exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.getByText(T('setting-animate'), {exact:true}).filter({visible:true})).toHaveCount(0);
});

test('an enemy\'s move out of your sight takes no time; one into sight does', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        // The first cell north that's out of sight, and the one past it.
        let k = 1;
        while (g.inSight(0, -k)) k++;
        g.gameMap.rules.apPool = '2';   // (two actions)
        const hidden = g.addPiece('core', 'enemy', 0, -k - 1),
            edge = g.addPiece('core', 'enemy', 3, -k - 3);
        g.recomputeRanks();
        g.gameMap.enemyAI.planSquad = squad => squad[0] === hidden
            ? [{id:hidden.id, dx:0, dy:1}, {id:hidden.id, dx:0, dy:1}]
            : [];
        g.gameMap.enemyAI.attrs.planRange = 1000;
        g.motions = [];
        // (The clock stopped, so how long they take to think doesn't count)
        const t0 = performance.now();
        performance.now = () => t0;
        g.enemyPhase();
        delete performance.now;
        // Its first step, from (0, -k - 1) to (0, -k), is all out of sight: no time; its
        // second, into sight, plays at once, as if the first weren't there.
        const ms = g.motions.filter(m => m.id === hidden.id);
        return {seen:[g.inSight(0, -k - 1), g.inSight(0, -k)], moves:ms.map(m => m.to[1] + k), soon:ms[0].t0 === t0, edge:g.motions.some(m => m.id === edge.id)};
    });
    expect(r).toEqual({seen:[false, false], moves:[1], soon:true, edge:false});
});

test('Animation speed is a preference that scales the animation times', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {MOVE_MS} = hc.cfg.ANIM;
        hc.settings.set('animSpeed', 200);
        g.motions = [];
        g.playerAct(c, 1, 0);
        const fast = g.motions[0].dur;
        hc.settings.set('animSpeed', 100);
        return [fast === MOVE_MS / 2, hc.settings.set('animSpeed', 1000), hc.cfg.ANIM.speed];
    });
    expect(r).toEqual([true, 200, 200]);
});
