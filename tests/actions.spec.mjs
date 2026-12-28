import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('an action of yours is done, then what it cost is spent (worked out once it\'s done), then what follows every action; not by an enemy, once the game\'s over, or when its checks say no', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 3, 3),
            q = g.addPiece('core', 'player', 1, 0), out = {};
        let after = 0, acted = 0, cost = 30;
        g.afterPlayerAction = () => {after++;};
        const did = (...args) => [g.doAction(...args), acted, after, c.ap];
        c.ap = 250;
        out.costed = did(c, true, () => cost, () => {
            acted++;
            cost = 40;
        });
        out.action = did(c, true, null, () => {acted++;});
        out.free = did(c, true, false, () => {acted++;});
        out.couldnt = did(c, true, null, () => {
            acted++;
            return false;
        });
        out.no = did(c, false, null, () => {acted++;});
        out.enemy = did(e, true, null, () => {acted++;});
        g.over = true;
        out.over = did(c, true, null, () => {acted++;});
        g.over = false;
        // (A piece that dies of what it does isn't spent on)
        q.ap = 100;
        out.died = [g.doAction(q, true, null, () => g.removePiece(q)), q.ap, after];
        return out;
    });
    expect(r).toEqual({
        costed:[true, 1, 1, 210], action:[true, 2, 2, 110], free:[true, 3, 3, 110], couldnt:[false, 4, 3, 110],
        no:[false, 4, 3, 110], enemy:[false, 4, 3, 110], over:[false, 4, 3, 110], died:[true, 100, 4]
    });
});

test('a piece can act if it\'s yours, the game\'s on, it isn\'t asleep, and it has the points for an action, or for a cost by its id', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 3, 3), out = [];
        e.ap = 100;
        c.ap = g.rallyCost(c);
        out.push(g.canAct(c), g.canAct(c, 'rallyCost'), g.canAct(e), g.canAct(null));
        c.ap = g.actionCost(c);
        out.push(g.canAct(c));
        g.addEffect(c, hc.EFFECT_SLEEPING, 2);
        out.push(g.canAct(c));
        g.removeEffect(c, hc.EFFECT_SLEEPING);
        g.over = true;
        out.push(g.canAct(c));
        return out;
    })).toEqual([false, true, false, false, true, false, false]);
});

test('what a piece can do on the board, each by the game\'s check; the turn ends by itself once none of yours can do any that keeps it, gold or not', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, A = hc.Game.PIECE_ACTIONS, c = g.getPlayerCore(), out = {};
        out.checks = Object.values(A).every(a => typeof g[a.can] === 'function');
        out.keep = Object.keys(A).filter(id => A[id].keepsTurn);
        out.same = g.canDo('swap', c) === g.canSwap(c) && g.canDo('move', c) === g.legalMoves(c).length > 0;
        try {
            g.canDo('nope', c);
        } catch (e) {
            out.unknown = e.message;
        }
        // Your core steps; a, which does nothing by itself (see AutoFight.js), can only rally:
        // the turn goes on till it has
        const a = g.addPiece('core', 'player', 1, 0, c.id), turn = g.turn;
        g.setOrder(a, 'off');
        g.setGold(0);
        g.addWound(a, 'slashing', 1);
        a.traits = ['rally']; // (it takes a trait: Maynard, 12-27)
        c.ap = g.actionCost(c);
        a.ap = g.rallyCost(a);
        out.stepped = [g.playerAct(c, -1, 0), g.turn - turn, g.canRally(a)];
        out.rallied = [g.playerRally(a), g.turn - turn];
        // Gold for a place doesn't keep it now (Place is put away: Maynard, 12-12)
        g.setGold(1000);
        c.ap = g.actionCost(c);
        a.ap = 0;
        out.gold = [g.playerAct(c, -2, 0), g.turn - turn];
        return out;
    });
    expect(r).toEqual({
        checks:true, keep:['move', 'detach', 'attach', 'swap', 'jump', 'tumble', 'rally', 'attack', 'use', 'dig', 'shovel'], same:true,
        unknown:'No piece action nope', stepped:[true, 0, true], rallied:[true, 1], gold:[true, 2]
    });
});
