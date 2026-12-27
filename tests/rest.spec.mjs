import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, framing} from './helpers.mjs';

/*  Rest (see Needs.js): settling, then resting, ended by any action, being moved or being
    hurt. Rules pinned: settling 3 turns, resting 5, 2 fatigue points a turn; needs tick
    a point a turn. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT;
        Object.assign(g.gameMap.rules, {
            settleTurns:3, restTurns:5, restingEffectFatigue:'2',
            fatigueTurnTick:'-1', thirstTurnTick:'-1', hungerTurnTick:'0', fatigueApTick:'0',
            lowerFatigue:'25', upperFatigue:'75', maxFatigue:'100'
        });
        g.syncVitals(c);    // (its fatigue's bounds changed)
        g.enemyPhase = () => {};
        g.setNeed(c, 'fatigue', 50 * N);
        g.selectedId = c.id;
        hc.view.draw();
    });
});

const state = page => page.evaluate(() => {
    const g = hc.app.game, c = g.getPlayerCore(), e = id => g.effectOn(c, id)?.countdown ?? 0;
    return {settling:e('settling'), resting:e('resting'), fatigue:g.needValue(c, 'fatigue') / hc.VITAL_UNIT};
});

test('a piece can rest only between its fatigue\'s lower and upper, and not while it is', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT, out = [];
        for (const f of [25, 26, 74, 75]) {
            g.setNeed(c, 'fatigue', f * N);
            out.push(g.restProblem(c));
        }
        g.setNeed(c, 'fatigue', 50 * N);
        out.push(g.playerRest(c), g.restProblem(c), g.playerRest(c));
        return out;
    });
    expect(r).toEqual(['tired', '', '', 'rested', true, 'resting', false]);
});

test('settling holds fatigue; then resting raises it restingEffectFatigue a turn, up to its upper', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.playerRest(c);
    });
    expect(await state(page)).toEqual({settling:3, resting:0, fatigue:50});
    const turns = [];
    for (let i = 0; i < 4; i++) {
        await page.evaluate(() => hc.app.game.playerWait());
        turns.push(await state(page));
    }
    expect(turns).toEqual([
        {settling:2, resting:0, fatigue:50},
        {settling:1, resting:0, fatigue:50},
        {settling:0, resting:5, fatigue:50},  // settled: resting from the next turn
        {settling:0, resting:4, fatigue:52}
    ]);
    // Thirst still goes down.
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return g.needValue(c, 'thirst') < g.needBounds(c, 'thirst').upper;
    })).toBe(true);
    // At its upper, resting ends.
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setNeed(c, 'fatigue', 74 * hc.VITAL_UNIT);
        g.playerWait();
    });
    expect(await state(page)).toEqual({settling:0, resting:0, fatigue:75});
});

test('acting, being moved or being hurt ends settling or resting', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], resting = () => g.isResting(c);
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.setNeed(a, 'fatigue', 50 * hc.VITAL_UNIT);
        g.playerWait();
        // Its own action
        g.playerRest(c);
        g.playerAct(c, -1, 0);
        out.push(resting());
        // Being moved: a rests, and the core swaps with it
        g.playerWait();
        g.playerRest(a);
        const was = a.x;
        g.playerSwap(c, a);
        out.push(g.isResting(a), a.x !== was);
        // Being hurt
        g.playerWait();
        g.playerRest(c);
        out.push(resting());
        g.damage(c, 1, null);
        out.push(resting());
        return out;
    });
    expect(r).toEqual([false, false, true, true, false]);
});

test('Shift+R rests the selected piece, and the turns go by till it\'s rested; R still rallies', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setHp(c, g.hpOf(c) - 1);
        g.gameMap.rules.rallyTurns = '1';
        c.traits = ['rally'];
    });
    await page.keyboard.press('r');
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [!!(g.effectOn(c, 'rallying') || g.effectOn(c, 'rallied')), g.isResting(c)];
    })).toEqual([true, false]);
    const turn = await page.evaluate(() => hc.app.game.turn), before = (await state(page)).fatigue;
    await page.keyboard.press('Shift+R');
    await expect(page.getByText(T('rest-done'))).toBeVisible({timeout:20000});
    const after = await page.evaluate(() => hc.app.game.turn);
    // Settling 3 turns, then resting 5 (restTurns ran out), 2 a turn
    expect(after - turn).toBeGreaterThanOrEqual(8);
    expect(await state(page)).toEqual({settling:0, resting:0, fatigue:before + 10});
});

// (A rest that lasts, so it isn't over before an enemy comes, however many turns go by
// before it's put there: with no animation, a turn takes a few ms, and a poll waits up to a
// second)
const longRest = page => page.evaluate(() => {hc.app.game.gameMap.rules.restTurns = 1000;});

test('an enemy coming into view leaves you to end the turns, still resting', async ({page}) => {
    await longRest(page);
    await page.keyboard.press('Shift+R');
    await expect.poll(() => page.evaluate(() => hc.app.game.turn)).toBeGreaterThan(2);
    await page.evaluate(() => hc.app.game.addPiece('core', 'enemy', 3, 0));
    await expect(page.getByText(T('rest-enemy'))).toBeVisible({timeout:10000});
    const turn = await page.evaluate(() => hc.app.game.turn);
    await page.waitForTimeout(100);     // (many turns' beats, as the tests have them: see noAnimation)
    expect(await page.evaluate(() => hc.app.game.turn)).toBe(turn);
    expect(await page.evaluate(() => hc.app.game.isResting(hc.app.game.getPlayerCore()))).toBe(true);
});

test('enemies coming into view frame the view on the piece and them, zooming in or out to fit', async ({page}) => {
    await longRest(page);
    await page.keyboard.press('Shift+R');
    await expect.poll(() => page.evaluate(() => hc.app.game.turn)).toBeGreaterThan(2);
    // Two at once, in sight but not too near (so the zoom can fit them, this side of its most)
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.enemyAI.takeTurn = () => {};
        g.addPiece('core', 'enemy', 4, 0);
        g.addPiece('core', 'enemy', -4, 4);
    });
    await expect(page.getByText(T('rest-enemy'))).toBeVisible({timeout:10000});
    const f = await framing(page, [[0, 0], [4, 0], [-4, 4]]);
    expect(f.off).toBeLessThan(1e-6);
    for (const side of ['left', 'right', 'top', 'bottom']) expect(f[side]).toBeGreaterThan(-0.5);
    // Just fitting, one way or the other
    expect(Math.min(Math.max(Math.abs(f.left), Math.abs(f.right)), Math.max(Math.abs(f.top), Math.abs(f.bottom))))
        .toBeLessThan(0.5);
});
