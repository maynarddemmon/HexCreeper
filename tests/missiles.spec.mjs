import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  What's thrown or shot flies, when moves are animated (see Animation.missileFx). Your
    core is at (0, 0), with nothing else on the board, and every hit hits. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('how each looks: its missile, or a spear\'s line scaled by its weight, within limits', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            look = kind => {
                const m = g.missileLook(g.makeItem(kind));
                return [m.shape, m.shape === 'line' ? +m.length.toFixed(2) : m.size, m.spin];
            };
        return ['arrow', 'sling_stone', 'spear', 'dagger', 'dart', 'great_club'].map(look);
    });
    expect(r).toEqual([
        ['line', 0.5, false], ['dot', 0.08, false], ['line', 0.9, false], ['cross', 0.15, true],
        ['line', 0.27, false], ['line', 1.35, false]
    ]);
});

test('a shot flies to its target, and the hit shows when it lands; not with animation off', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.apPool = '100';
        g.gameMap.rules.ammoBreak = '0';
        const bow = g.makeItem('short_bow');
        g.addItem(c, bow, true);
        g._equipIn(c, bow, 'weapon');
        g.addItem(c, g.makeItem('arrow', 10), true);
        for (const on of [true, false]) {
            hc.cfg.ANIM.on = on;
            hc.cfg.ANIM.speed = 100;
            c.ap = g.apMax(c);
            g.effects = [];
            const e = g.addPiece('core', 'enemy', 4, 0, null, 'goblin');
            g.fixMaxHp(e, 50);
            g.setHp(e, Infinity);
            g.playerAttack(c, 4, 0);
            const m = g.effects.find(f => f.missile), hit = g.effects.find(f => f.text?.startsWith('-'));
            out.push(m ? {from:m.missile.from, to:[m.x, m.y], shape:m.missile.shape, dur:m.dur, waits:hit.t0 - m.t0 >= m.dur && hit.t0 - m.t0 < m.dur + 50} : null);
            g.removePiece(e);
        }
        return out;
    });
    expect(r).toEqual([{from:[0, 0], to:[4, 0], shape:'line', dur:140, waits:true}, null]);
});
