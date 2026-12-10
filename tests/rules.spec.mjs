import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
});

test('init.json5\'s rules are the defaults (the only ones), under a map\'s own', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
        const s = hc.settings, out = [];
        out.push(s.resolveRules({}).damageRoll === data.rules.damageRoll, hc.app.game.gameMap.rules.maxHp === data.rules.maxHp);
        s.setDefaultRules({hitMin:7, nonsense:1});
        out.push(s.resolveRules({}).hitMin, s.resolveRules({hitMin:9}).hitMin, s.resolveRules({}).hitMax);
        s.setDefaultRules(data.rules);
        done(out);
    })));
    // (hitMax isn't given, and there's no other default for it.)
    expect(r).toEqual([true, true, 7, 9, undefined]);
});

test('an enemy whose profile has no xp (here, the fallback) is worth the xpValue rule\'s', async ({page}) => {
    await clearBoard(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.xpValue = '7 * level';
        return [g.addPiece('core', 'enemy', 3, 0, null, 'unknown').xpValue, g.addPiece('core', 'enemy', 5, 0, null, 'goblin').xpValue];
    })).toEqual([700, 500]); // in hundredths
});

test('what an action costs (a jump too) is a rule, and how long a jump exhausts a piece; a pool holds at least an action', async ({page}) => {
    await clearBoard(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.setGold(0);
        g.gameMap.rules.apRecovery = '0';   // (so the turn ending when it's spent gives nothing back)
        g.gameMap.rules.actionCost = '0.5';
        g.gameMap.rules.jumpExhaustion = '1 + con / 10';
        c.ap = 100;
        out.push(g.playerAct(c, 1, 0), g.playerAct(c, 2, 0), c.ap);
        c.ap = 100;
        out.push(g.canJump(c), g.playerJump(c, 4, 0), c.ap, g.effectOn(c, 'exhausted').countdown);
        g.gameMap.rules.actionCost = '3';
        g.gameMap.rules.apPool = '1';
        out.push(g.apMax(c));
        g.gameMap.rules.actionCost = '0';
        out.push(g.actionCost(c));
        return out;
    })).toEqual([true, true, 0, true, true, 50, 2, 300, 10]);
});

test('the damage roll is a rule', async ({page}) => {
    await clearBoard(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.damageRoll = 'max + 2';
        g.addPiece('core', 'enemy', 1, 0);
        g.playerAct(c, 1, 0);
        return g.combatLog.find(e => e.kind === 'hit').dmg;
    })).toBe(3);
});

test('the place cost is a formula of your levels', async ({page}) => {
    await clearBoard(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, out = [g.placeCost()];
        g.getPlayerCore().level = 3;
        g.gameMap.rules.placeCost = 'levels * 10';
        out.push(g.placeCost());
        return out;
    })).toEqual([5, 30]);
});

test('a formula rule is worked out by its id, with the variables declared with it; an id that isn\'t one is a mistake', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, rules = g.gameMap.rules,
            thrown = f => {
                try {
                    f();
                    return 'nothing';
                } catch (err) {
                    return err.message;
                }
            };
        rules.wearChance = 'chance + hard - own + 10 * solid + tool';
        rules.unencumberedStats = {str:'level', dex:'2'};
        const out = {
            rule:g.rule('wearChance', {chance:3, hard:4, own:1, solid:1, tool:0}),
            // (Another map's rules, or any rules)
            map:g.rule('wearChance', {chance:3}, {rules:{wearChance:'chance * 2'}}),
            rules:hc.settings.evaluateRule({wearChance:'chance * 3'}, 'wearChance', {chance:2}),
            table:Object.entries(g.ruleTable('unencumberedStats', {...g.statVars(g.getPlayerCore()), level:4})).filter(([, n]) => n),
            mistakes:[
                thrown(() => g.rule('nonsense', {})), thrown(() => g.rule('hitMin', {})),
                thrown(() => g.rule('unencumberedStats', {})), thrown(() => g.ruleTable('wearChance', {}))
            ]
        };
        // (A variable it doesn't declare: the formula doesn't make sense)
        rules.wearChance = 'chance + luck';
        out.undeclared = Number.isNaN(g.rule('wearChance', {chance:3, luck:1}));
        return out;
    });
    expect(r).toEqual({
        rule:16, map:6, rules:6, table:[['str', 4], ['dex', 2]],
        mistakes:['No formula rule nonsense', 'No formula rule hitMin', 'No formula rule unencumberedStats',
            'No formulas rule wearChance'],
        undeclared:true
    });
});
