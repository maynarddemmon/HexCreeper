/* global g, c */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, button, openMenu, menuItem, sheetTab, tabBtn, T, CONFIRM, CLOSE, CANCEL} from './helpers.mjs';

/*  Buying traits (Maynard, 12-27: see TraitPoints.js): trait points with levels, traits that
    require others, in trees; and the thief's. */

const RULES = readData('rules.json5', {real:true}).rules, REAL = readData('entities.json5', {real:true});

/*  Your core with nothing on the board, with the real rule for trait points; and on window: g
    and c (your core). defs, if given, traits of the test's own over the data's. */
const setUp = async (page, defs = null) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(([rule, defs]) => {
        const g = window.g = hc.app.game;
        window.c = g.getPlayerCore();
        g.gameMap.rules.traitPointsPerLevel = rule;
        g.selectedId = window.c.id;
        if (defs) {
            hc.traits.define(defs);
            window.c.backgrounds = [];
        }
        hc.view.draw();
    }, [RULES.traitPointsPerLevel, defs]);
};

const TREE = {
    root:{name:'Root', description:'r', cost:2}, other:{name:'Other', description:'o', cost:2},
    kid:{name:'Kid', description:'k', cost:1, requires:['root']}, grandkid:{name:'Grandkid', description:'g', cost:1, requires:['kid']},
    either:{name:'Either', description:'e', cost:1, requires:['root|other']}, both:{name:'Both', description:'b', cost:1, requires:['root', 'other']},
    free:{name:'Free', description:'not for sale'}
};

test('a point every two levels; a character from before there were any has those for its levels', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const out = [g.traitPoints(c).available];
        for (let level = 1; level < 6; level++) {
            c.xp = g.xpRule('xpToLevel', c);
            g.levelUp(c);
            out.push(c.traitPoints.available);
        }
        delete c.traitPoints;
        out.push(g.traitPoints(c));
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.push(g.getPlayerCore().traitPoints);
        return out;
    })).toEqual([0, 1, 1, 2, 2, 3, {available:3, spent:0}, {available:3, spent:0}]);
});

test('a trait takes what it requires (all of them, of "a|b" either), its cost, and that it hasn\'t it; they show as trees', async ({page}) => {
    await setUp(page, TREE);
    const r = await page.evaluate(() => {
        const check = (...plan) => g.traitPlanProblem(c, plan), out = {};
        out.trees = g.traitTrees().map(({id, depth, root}) => [id, depth, root]);
        c.traitPoints = {available:4, spent:0};
        out.plans = [check('root'), check('kid'), check('root', 'kid'), check('kid', 'root'), check('root', 'root'), check('free'), check('nope'),
            check('other', 'either'), check('root', 'both'), check('root', 'other', 'both'), check('root', 'kid', 'grandkid', 'either')];
        out.without = g.traitPlanWithout(c, ['root', 'kid', 'grandkid', 'other', 'either'], 'root');
        out.refused = [g.spendTraitPoints(c, ['kid']), c.traits ?? [], {...c.traitPoints}];
        out.bought = [g.spendTraitPoints(c, ['root', 'kid']), c.traits, c.traitPoints, check('kid'), check('grandkid')];
        return structuredClone(out);
    });
    expect(r.trees).toEqual([
        ['root', 0, 'root'], ['kid', 1, 'root'], ['grandkid', 2, 'root'], ['either', 1, 'root'], ['both', 1, 'root'], ['other', 0, 'other']
    ]);
    expect(r.plans).toEqual(['', 'requires', '', 'requires', 'trait', 'trait', 'trait', '', 'requires', 'points', 'points']);
    expect(r.without).toEqual(['other', 'either']);
    expect(r.refused).toEqual([false, [], {available:4, spent:0}]);
    expect(r.bought).toEqual([true, ['root', 'kid'], {available:1, spent:3}, 'trait', '']);
});

test('a trait\'s cost and what it requires are checked', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => {
        const was = console.error, said = [];
        console.error = (...args) => said.push(args.join(' '));
        hc.traits.define({
            fine:{name:'f', description:'', cost:1, requires:['a', 'b|c']}, zero:{name:'z', description:'', cost:0},
            text:{name:'t', description:'', requires:'a'}, blank:{name:'b', description:'', requires:['a|']}, far:{name:'n', description:'', seenFrom:0}
        });
        console.error = was;
        return [hc.traits.list().map(t => t.id), hc.traitsRequired(hc.traits.get('fine')), said.length];
    })).toEqual([['fine'], ['a', 'b', 'c'], 4]);
});

test('the Traits tab: picking one lets what requires it be picked, unpicking takes that too; Confirm buys them', async ({page}) => {
    await setUp(page, TREE);
    await page.evaluate(() => {
        c.traitPoints = {available:4, spent:0};
        c.pointsSeen = {character:true, skills:true};
        hc.view.draw();
    });
    // (Lit in the menu till it's shown)
    await openMenu(page);
    await expect(menuItem(page, T('btn-traits'))).toHaveClass(/attention/);
    await menuItem(page, T('btn-traits')).click();
    await expect(sheetTab(page, 'traits')).toBeVisible();
    expect(await page.evaluate(() => g.hasUnseenPoints(c))).toBe(false);
    const row = id => page.locator(`[data-trait=${id}]`), box = id => row(id).locator('input');
    await expect(page.getByText(T('sheet-available-traits', 4))).toBeVisible();
    await expect(button(page, CLOSE)).toBeVisible();
    await expect(box('kid')).toBeHidden();
    await box('root').click();
    await expect(page.getByText(T('sheet-available-traits', 2))).toBeVisible();
    await box('kid').click();
    await box('grandkid').click();
    await expect(page.getByText(T('sheet-available-none'), {exact:true}).filter({visible:true})).toBeVisible();
    await expect(box('either')).toBeHidden(); // (No points left)
    await box('kid').click();
    await expect(box('grandkid')).toBeHidden();
    await expect(box('root')).toBeChecked();
    // Kept while another tab's shown; Cancel would put it back
    await tabBtn(page, 'character').click();
    await page.keyboard.press('t');
    await expect(sheetTab(page, 'traits')).toBeVisible();
    await expect(box('root')).toBeChecked();
    await expect(button(page, CANCEL)).toBeVisible();
    await button(page, CONFIRM).click();
    await expect(sheetTab(page, 'traits')).toBeHidden();
    expect(await page.evaluate(() => [c.traits, c.traitPoints])).toEqual([['root'], {available:2, spent:2}]);
    // (Shift+T opens it; what it has is ticked, with no box)
    await page.keyboard.press('Shift+T');
    await expect(row('root')).toContainText('✓');
    await expect(box('root')).toBeHidden();
    await expect(box('kid')).toBeVisible();
});

test('a stat a bought trait changes changes, and shows as it would before it\'s bought', async ({page}) => {
    await setUp(page, {strong:{name:'Strong', description:'s', cost:1, statsAdj:{str:[0, 2, 2]}}});
    expect(await page.evaluate(() => {
        c.traitPoints = {available:1, spent:0};
        const str = c.stats.str, q = g.withTraitPlan(c, ['strong']), out = [q.stats.str - str, c.stats.str - str];
        g.spendTraitPoints(c, ['strong']);
        return [...out, c.stats.str - str];
    })).toEqual([2, 0, 2]);
});

test('the thief\'s: more damage flanking, more to one that hasn\'t noticed you, more criticals on it, and noticed from nearer', async ({page}) => {
    const {backstabber, cutthroat, ambusher, assassin, light_step} = REAL.traits;
    expect([backstabber.cost, cutthroat.requires, ambusher.requires, assassin.requires, light_step.requires])
        .toEqual([2, ['backstabber'], ['backstabber'], ['ambusher'], ['backstabber|woodsman']]);
    await setUp(page);
    expect(await page.evaluate(() => {
        c.backgrounds = [];
        const e = g.addPiece('core', 'enemy', 1, 0), out = {}, most = () => g.damageAgainst(c, e)[1];
        g.fixMaxHp(e, 1000);
        Object.assign(e, {armor:{}, resistance:{}});
        const plain = most(), crit = () => g.critOdds(c, e, 90).crit, was = crit();
        c.traits = ['backstabber', 'cutthroat'];
        g.addPiece('core', 'player', 2, 0);
        out.flanking = most() - plain;
        c.traits = ['ambusher', 'assassin'];
        out.noticed = [most() - plain, crit() - was];
        g.setUnaware([e], 'post');
        out.unaware = [most() - plain, crit() - was, g.critOdds(c, e, 10).crit];
        // Struck, it's had the lot, and has noticed: no more after
        g.gameMap.rules.damageRoll = 'max';
        const hp = () => g.hpOf(e), before = hp();
        g.strike(c, e, null);
        out.struck = [before - hp() - plain, g.isUnaware(e), most() - plain];
        // Noticed from three quarters as far
        g.setUnaware([e], 'post');
        Object.assign(g.gameMap.rules, {perceptionRadius:'8', noticeChance:'100'});
        const from = () => [1, 2, 3, 4, 5, 6, 7, 8, 9].filter(d => {
            g.gameMap.board.delete(g.key(e.x, e.y));
            e.x = 0;
            e.y = d;
            g.gameMap.board.set(g.key(0, d), e.id);
            return g.noticeChance(e, c) > 0;
        }).length;
        c.traits = [];
        out.far = [from()];
        c.traits = ['light_step'];
        out.far.push(from());
        return out;
    })).toEqual({flanking:2, noticed:[0, 0], unaware:[3, 25, 10], struck:[3, false, 0], far:[8, 6]});
});

test('a follower comes with the points for its levels, for you to spend', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, f = g.addFollower(g.getPlayerCore(), 1, 0, {species:'human', backgrounds:['soldier'], level:5});
        return [g.traitPoints(f), g.hasTrait(f, 'rally'), g.hasUnseenPoints(f, 'traits')];
    })).toEqual([{available:2, spent:0}, true, true]);
});

test('only a piece with the trait can rally, or one lent it by whoever leads it, near enough; the menu has it only then', async ({page}) => {
    // (The data's soldier)
    await startGame(page, {realData:true});
    await clearBoard(page);
    expect(await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore(), a = g.addPiece('core', 'player', 1, 0, c.id), out = [];
        c.traits = ['rally'];
        c.backgrounds = [];
        c.stats.cha = 10;
        for (const p of [c, a]) {
            g.fixMaxHp(p, 10, 5);
            p.ap = 200;
        }
        const can = () => [c, a].map(p => g.canRally(p));
        out.push(can());
        c.backgrounds = [{id:'soldier', picked:false}];
        c.traits = [];
        out.push(can());
        a.x = 9;
        out.push(can());
        c.backgrounds = [];
        c.traits = [];
        a.x = 1;
        out.push(can());
        return out;
    })).toEqual([[true, false], [true, true], [true, false], [false, false]]);
    await page.evaluate(() => {
        hc.app.game.selectedId = hc.app.game.playerCoreId;
        hc.view.draw();
    });
    await openMenu(page);
    await expect(menuItem(page, T('btn-rest'))).toBeVisible();
    await expect(menuItem(page, T('btn-rally'))).toBeHidden();
});
