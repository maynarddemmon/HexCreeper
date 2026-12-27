import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // Pools of 2 action points, all of it back each turn; a rally costs half a point, lasts
    // 3 turns and gives back 2 HP a turn, and a piece can rally again once it's over.
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '2';
        g.gameMap.rules.rallyCost = '0.5';
        g.gameMap.rules.rallyTurns = '3';
        g.gameMap.rules.rallyAmount = '2';
        g.gameMap.rules.rallyRefresh = '0';
        g.getPlayerCore().ap = 200;
        // (It takes a trait: Maynard, 12-27)
        g.getPlayerCore().traits = ['rally'];
    });
});

test('a hurt piece rallies for its points, and gets back HP at the end of each of the turns it lasts, up to its max', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        g.fixMaxHp(c, 10);
        out.whole = g.canRally(c);
        g.setHp(c, 3);
        out.rallied = g.playerRally(c);
        out.after = [c.ap, c.effects.map(e => ({...e})), g.hpOf(c)];
        out.again = [g.canRally(c), g.playerRally(c)];
        out.turns = [];
        for (let i = 0; i < 4; i++) {
            g.playerWait();
            out.turns.push([g.hpOf(c), g.canRally(c)]);
        }
        return out;
    });
    // 3 → 5 → 7 → 9, then over: it's hurt still, so it can rally again.
    expect(r).toEqual({
        whole:false,
        rallied:true,
        after:[150, [{id:'rallying', countdown:3}], 3],
        again:[false, false],
        turns:[[5, false], [7, false], [9, true], [9, true]]
    });
});

test('rallying stops at max HP, takes at least a turn, and needs the points', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.fixMaxHp(c, 10, 9);
        g.gameMap.rules.rallyTurns = '0';
        g.playerRally(c);
        out.push(c.effects.map(e => e.countdown));
        g.playerWait();
        out.push(g.hpOf(c), c.effects.length);
        g.setHp(c, 5);
        c.ap = 40;
        out.push(g.canRally(c));
        return out;
    });
    expect(r).toEqual([[1], 10, 0, false]);
});

test('after rallying, a piece can\'t rally again for the rallyRefresh rule\'s turns, counting from when it\'s over', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.rallyRefresh = 'Math.max(5, 7 - level)';
        g.gameMap.rules.rallyAmount = '1';
        g.fixMaxHp(c, 100, 10);
        c.level = 1;
        g.playerRally(c);
        // Rallying for 3 turns (no hourglass yet), then rallied for 6: then it can rally
        // again.
        for (let i = 0; i < 9; i++) {
            out.push([g.canRally(c), c.effects.map(e => e.id).join()]);
            g.playerWait();
        }
        out.push(g.canRally(c), c.effects.length);
        return out;
    });
    const rallied = [false, 'rallied'];
    expect(r).toEqual([
        [false, 'rallying'], [false, 'rallying'], [false, 'rallying'],
        rallied, rallied, rallied, rallied, rallied, rallied, true, 0
    ]);
});

test('a piece that could still rally keeps the turn from ending by itself', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), t0 = g.turn, out = [];
        g.fixMaxHp(c, 10, 5);
        c.ap = 50;
        g.afterPlayerAction();
        out.push(g.turn - t0);
        g.playerRally(c);
        out.push(g.turn - t0);
        return out;
    });
    expect(r).toEqual([0, 1]);
});
