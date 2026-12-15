/* global give */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, T, TEST_RULES, invRow, invBtn, pick} from './helpers.mjs';

/*  What equipping takes of a piece's stats (an equip's requires: see Equipment.statMisfit).
    The core is at (0, 0), alone, with stats of 10 and plenty of points. */
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(rules => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.apPool = '100';
        g.gameMap.rules.misfitPenalty = rules.misfitPenalty;
        for (const s of hc.STATS) c.stats[s] = 10;
        c.ap = g.apMax(c);
        window.give = kind => {
            const it = g.makeItem(kind, 1);
            g.addItem(c, it, true);
            return it;
        };
    }, TEST_RULES);
};

test('requires parses min, max, hardMin and hardMax of any of the eight stats, any left out', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
        const define = requires => {
            try {
                hc.items.define({...data.items, t:{name:'t', material:'steel', volume:1, equipsInto:['hold'], equip:{requires}}});
            } catch {
                return null;
            }
            return hc.items.get('t')?.equip?.requires ?? null;
        };
        done([define(undefined), define({cha:{max:12}, wil:{min:9, max:15, hardMin:6}}), define({luck:{min:3}}),
            define({str:{min:14, max:12}}), define({str:{hardMin:14, hardMax:12}}), define({str:{min:1.5}}),
            define({str:{least:3}}), hc.items.get('greatsword').equip.requires]);
    })));
    const none = {min:null, max:null, hardMin:null, hardMax:null};
    expect(r).toEqual([
        {}, {cha:{...none, max:12}, wil:{...none, min:9, max:15, hardMin:6}}, null, null, null, null, null,
        {str:{...none, min:14, hardMin:11}}
    ]);
});

test('outside min and max, equipping is allowed but attacking with it is harder (2 a point)', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            sword = give('greatsword'),
            less = () => g.accuracyOf(c) - g.statRule('meleeAccuracy', c);
        c.stats.str = 12;                       // (2 points short of 14; past its hardMin, 11)
        out.short = [g.equipProblem(c, sword.id), g.statMisfit(c, sword), g.misfitText(c, sword)];
        out.equipped = [g.playerEquip(c, sword.id), less()];
        c.stats.str = 14;
        out.fits = less();
        // A max: too much is as bad
        g.itemKind(sword).equip.requires.dex = {min:null, max:8, hardMin:null, hardMax:null};
        out.over = [g.misfitText(c, sword), less()];
        return out;
    });
    expect(r.short).toEqual(['', [{stat:'str', min:14, max:null, has:12, by:2}], T('misfit-min', 'Strength', 14, null, 12)]);
    expect(r.equipped).toEqual([true, -4]);
    expect(r.fits).toBe(0);
    expect(r.over).toEqual([T('misfit-max', 'Dexterity', 8, 8, 10), -4]);
});

test('outside hardMin and hardMax, it can\'t be equipped; a weapon stats slip there stays on, but can\'t attack', async ({page}) => {
    await setUp(page);
    await putFixture(page, -1, 0, 'barricade');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            sword = give('greatsword');
        g.itemKind(sword).equip.requires = {str:{min:14, max:null, hardMin:11, hardMax:null}};
        out.weak = [g.equipProblem(c, sword.id), g.misfitText(c, sword, true), g.playerEquip(c, sword.id)];
        c.stats.str = 11;
        out.equipped = g.playerEquip(c, sword.id);
        const e = g.addPiece('core', 'enemy', 1, 0, null, 'creeper'),
            // (What there is to hit, in order: the barricade, then the creeper)
            targets = (throwing = null) => g.attackTargets(c, throwing).filter(t => t.target)
                .map(t => [t.x, t.y, t.attack?.kind ?? null]).sort((a, b) => a[0] - b[0]);
        out.can = targets();
        c.stats.str = 10;                       // (hungry, say)
        g.afterPlayerAction();
        out.after = [!!sword.equipped, g.isUnusable(c, sword), g.attackOption(c, e), targets()];
        // What's to throw, it can still throw
        const darts = give('dart');
        darts.count = 3;
        out.throw = targets(darts);
        return out;
    });
    expect(r.weak).toEqual(['stats', T('misfit-min', 'Strength', 11, null, 10), false]);
    expect(r.equipped).toBe(true);
    expect(r.can).toEqual([[-1, 0, 'melee'], [1, 0, 'melee']]);
    expect(r.after).toEqual([true, true, null, []]);
    expect(r.throw).toEqual([[-1, 0, 'thrown'], [1, 0, 'thrown']]);
});

test('armor its stats slip past the hardMin of stays on, weighing twice as much', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            shirt = give('chain_shirt');
        g.itemKind(shirt).equip.requires = {con:{min:null, max:null, hardMin:10, hardMax:null}};
        g.playerEquip(c, shirt.id);
        const worn = g.inventoryTotals(c).weight;
        c.stats.con = 9;
        g.afterPlayerAction();
        return [!!shirt.equipped, g.inventoryTotals(c).weight - worn, g.itemWeight(shirt) * (g.gameMap.rules.misfitWeight - 1),
            g.isWornMisfit(c, shirt)];
    });
    expect(r[0]).toBe(true);
    expect(r[1]).toBeCloseTo(r[2]);
    expect(r[3]).toBe(true);
});

test('armor outside its min takes from defense', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            shirt = give('chain_shirt');
        g.itemKind(shirt).equip.requires = {con:{min:13, max:null, hardMin:null, hardMax:null}};
        g.playerEquip(c, shirt.id);
        return g.defenseOf(c) - g.statRule('defense', c);
    });
    expect(r).toBe(-6);
});

test('the Inventory says why it can\'t be equipped, and shows what\'s short in red', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        return {sword:give('greatsword').id, bow:give('short_bow').id};
    });
    await page.keyboard.press('i');
    await pick(page, ids.sword);
    await expect(invBtn(page, ids.sword, 'equip')).toHaveAttribute('title', T('inv-why-stats', T('misfit-min', 'Strength', 11, null, 10)));
    await pick(page, ids.bow);
    await expect(invBtn(page, ids.bow, 'equip')).not.toHaveClass(/disabled/);
    // (What's short: its card's, in red, and its row's tooltip)
    const short = T('tip-misfit', T('misfit-min', 'Dexterity', 12, null, 10));
    await expect(page.locator(`.hc-rag-card[data-card="${ids.bow}"] p.bad`)).toHaveText(short);
    await expect(invRow(page, ids.bow).locator('.label')).toHaveAttribute('title', new RegExp('^' + short.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')));
});
