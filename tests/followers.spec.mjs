/* global a, core, foe */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, menuItem, openMenu, T} from './helpers.mjs';

/*  Your followers' auto-pilot (Maynard, 12-25): see js/hc/model/AutoFight.js. The core at
    (0, 0) with a at (1, 0) linked to it, on open ground, sure to hit, 2 action points each
    turn, a new turn begun. */
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore(), {rules} = g.gameMap;
        rules.apPool = rules.apRecovery = '2';
        g.setGold(1000);
        g.playerPlace(1, 0, core);
        g.playerWait();
        window.a = g.pieceAt(1, 0);
        window.core = core;
        a.fixedHp = 20;
        g.updateMaxHp(a);
        g.setHp(a, 20);
        g.selectedId = core.id;
        window.foe = (x, y, hp = 40) => {
            const e = g.addPiece('core', 'enemy', x, y);
            e.fixedHp = hp;
            g.updateMaxHp(e);
            g.setHp(e, hp);
            e.ap = 0;
            g.addEffect(e, 'exhausted', 50);
            return e;
        };
    });
};

test('a follower with a leader follows, unless it\'s told not to; your character, and one with no leader, does nothing till it\'s told', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [g.orderOf(core), g.orderOf(a), g.setOrder(core, 'fight'), g.setOrder(a, 'dance')];
        g.playerDetach(a);
        out.push(g.orderOf(a), g.setOrder(a, 'follow'), g.orderOf(a), g.guideOf(a) === core);
        return out;
    });
    expect(r).toEqual(['off', 'follow', false, false, 'off', true, 'follow', true]);
});

test('told to stay, it stays; told to follow again, or with no leader but told to, it comes', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [],
            walk = (dx, n) => {
                for (let i = 0; i < n; i++) {
                    g.playerAct(core, core.x + dx, core.y);
                    g.playerWait();
                }
                return g.cellDist(core, a);
            };
        g.setOrder(a, 'off');
        out.push(walk(-1, 4));
        g.setOrder(a, 'follow');
        for (let i = 0; i < 4; i++) g.playerWait();
        out.push(g.cellDist(core, a));
        g.playerDetach(a);
        g.playerWait();
        g.setOrder(a, 'follow');
        out.push(walk(-1, 3) <= 2);
        return out;
    });
    expect(r).toEqual([5, 1, true]);
});

test('one that fights strikes what it can as your turn ends, with the points it has left; one that only follows doesn\'t', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = foe(2, 0), out = [];
        g.playerWait();
        out.push(g.hpOf(e));
        g.setOrder(a, 'fight');
        g.playerWait();
        out.push(g.hpOf(e) < 40, [a.x, a.y]);
        return out;
    });
    expect(r).toEqual([40, true, [1, 0]]);
});

test('it goes to an enemy near its leader, but no further from it than its leader\'s boons reach, and back when there\'s none', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [], e = foe(4, 0);
        g.setOrder(a, 'fight');
        for (let i = 0; i < 4; i++) g.playerWait();
        out.push([a.x, a.y], g.hpOf(e) < 40);
        g.removePiece(e);
        foe(9, 0);
        for (let i = 0; i < 4; i++) g.playerWait();
        out.push(g.cellDist(core, a));
        return out;
    });
    expect(r).toEqual([[3, 0], true, 1]);
});

test('badly hurt, it backs off', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = foe(2, 0);
        g.setOrder(a, 'fight');
        g.setHp(a, 1);
        g.playerWait();
        return [g.hpOf(e), g.cellDist(a, e) > 1];
    });
    expect(r).toEqual([40, true]);
});

test('one seeing to itself doesn\'t keep your turn from ending by itself; one waiting for you does', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, turns = order => {
            g.setOrder(a, order);
            const was = g.turn;
            g.playerAct(core, core.x, core.y + (g.pieceAt(core.x, core.y + 1) ? -1 : 1));
            g.playerAct(core, core.x, core.y + (g.pieceAt(core.x, core.y + 1) ? -1 : 1));
            const now = g.turn - was;
            g.playerWait();
            return now;
        };
        g.setGold(0);
        return [turns('off'), turns('follow'), turns('fight')];
    });
    expect(r).toEqual([0, 1, 1]);
});

test('Auto in the menu, or Shift+A, goes through a follower\'s orders, saying what it does now; your character, at the top, has none; it\'s saved', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('Escape');
    await openMenu(page);
    await expect(menuItem(page, T('btn-auto', T('auto-off')) + ' (⇧A)')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        hc.app.game.selectedId = a.id;
        hc.view.draw();
    });
    await page.keyboard.press('Shift+A');
    await expect(page.getByText(T('auto-now-fight')).filter({visible:true})).toBeVisible();
    const saved = await page.evaluate(() => {
        const g = hc.app.game, copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return [g.orderOf(a), copy.orderOf(copy.pieces.get(a.id))];
    });
    expect(saved).toEqual(['fight', 'fight']);
    await page.keyboard.press('Shift+A');
    await expect(page.getByText(T('auto-now-off')).filter({visible:true})).toBeVisible();
});

test('a follower\'s needs are of its con as it joins you, at its level: the same once it\'s saved and loaded', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.addFollower(core, -1, 0, {species:'human', backgrounds:['urchin'], level:9}),
            now = (game, q) => ['thirst', 'hunger', 'fatigue'].map(n => [game.needBounds(q, n).upper, game.needLevel(q, n)]), copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return {con:p.stats.con > g.baselineStats('human', g.backgroundIds(p)).con, before:now(g, p), after:now(copy, copy.pieces.get(p.id))};
    });
    expect(r.con).toBe(true);
    expect(r.before).toEqual(r.after);
});

test('told to do something it can\'t, a follower on its way still comes', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.setOrder(a, 'follow');
        const was = a.trailing, did = g.playerCollect(a); // (nothing to collect)
        return [was, did, a.trailing];
    })).toEqual([true, false, true]);
});
