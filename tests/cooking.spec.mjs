/*  Cooking (Maynard, 12-23; see Cooking.js): food put on a fire next to a piece, up to 5 at a
    time, done some turns later, each well or burnt, said so in the log and on the board; left
    there, it burns. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, pick, verbBtn, said, sayClosed, hexBtn, endBtn, T} from './helpers.mjs';

/* global lay, hold, fire, turns, there, roll, cook */ // (the page's: see beforeEach)

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        g.fixMaxHp(p, 100);
        p.inventory.items = [];
        delete p.skills.cooking;
        p.ap = 100000;
        window.lay = (kind, n = 1, x = p.x + 1, y = p.y) => {
            const it = g.makeItem(kind, n);
            g.addItem(g.groundAt(x, y, true), it, true);
            return it;
        };
        window.hold = (kind, n = 1) => {
            const it = g.makeItem(kind, n);
            g.stow(p, it, {hold:true, force:true});
            return it;
        };
        // The fire next to it, kept so hot, and n turns of it
        window.fire = (n, x = p.x + 1, y = p.y) => {
            const c = g.world.gases.get(g.key(x, y));
            if (c) delete c.parts.fire;
            if (n) g.addGas(x, y, 'fire', n, true);
        };
        window.turns = (n, hot = 30) => {
            for (let i = 0; i < n; i++) {
                g.world.gases.clear();
                fire(hot);
                g.turn++;
                g.gasStep([g.gameMap]);
            }
        };
        window.there = (x = p.x + 1, y = p.y) => (g.groundAt(x, y)?.inventory.items ?? []).map(i => [i.kind, i.count, i.cooking?.state ?? null]);
        window.roll = n => {g.combatRoll = () => (n - 0.5) / 100;};
        window.cook = it => {
            p.ap = 100000;
            return g.playerVerb(p, 'cook', hc.verbs.itemKey(it.id), hc.verbs.cellKey(p.x + 1, p.y));
        };
    });
});

test('put on a fire, up to 5 at a time, it\'s ready in so many turns, each done well or burnt; taken off, it keeps; not taken, it burns up', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, meat = hold('raw_meat', 8), {cooks} = hc.items.get('raw_meat'),
            last = kind => g.combatLog.filter(e => e.kind === kind).at(-1);
        out.cold = g.cookProblem(p, meat.id, p.x + 1, p.y);
        fire(30);
        roll(30); // (done well)
        out.put = [cook(meat), g.countOf(p, 'raw_meat'), there(), g.combatLog.some(e => e.kind === 'cook')];
        const on = g.groundAt(p.x + 1, p.y).inventory.items[0], first = on.cooking.left;
        out.within = first >= cooks.turns[0] && first <= cooks.turns[1];
        // Nothing while there's no fire
        turns(5, 0);
        out.waits = on.cooking.left === first;
        turns(first - 1);
        out.raw = there();
        const was = g.foodReady ?? 0;
        turns(1);
        out.ready = [there(), last('cooked').got, g.foodReady - was];
        // Off the fire, one of them, it's only food; and it stacks
        const done = g.groundAt(p.x + 1, p.y).inventory.items[0];
        g.playerTake(p, done.id, 1);
        out.off = p.inventory.items.filter(i => i.kind === 'cooked_meat').map(i => [i.count, i.cooking ?? null]);
        // Left, it burns, and then it's gone
        turns(14);
        out.keeps = there();
        turns(1);
        out.over = [there(), !!last('cook-over')];
        roll(1);
        turns(40);
        out.gone = there();
        return out;
    });
    expect(r.cold).toBe('nofire');
    expect(r.put).toEqual([true, 3, [['raw_meat', 5, 'raw']], true]);
    expect(r.within).toBe(true);
    expect(r.waits).toBe(true);
    expect(r.raw).toEqual([['raw_meat', 5, 'raw']]);
    expect(r.ready).toEqual([[['cooked_meat', 5, 'ready']], ['5 cooked meat'], 1]);
    expect(r.off).toEqual([[1, null]]);
    expect(r.keeps).toEqual([['cooked_meat', 4, 'ready']]);
    expect(r.over).toEqual([[['cooked_meat', 4, 'over']], true]);
    expect(r.gone).toEqual([]);
});

test('anyone can, the trained better, a small fire better than a blaze; only the trained learn; burnt is a quarter as filling, cooked more, and it keeps', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, kind = id => hc.items.get(id), raw = kind('raw_meat'),
            chances = () => [30, 100].map(hot => g.cookChance(g.skillValue(p, 'cooking'), raw, hot));
        p.stats.int = 10;
        out.untrained = chances();
        const batch = () => {
            g.pendingXp.clear();
            g.gameMap.ground.clear();
            fire(30);
            roll(99);
            cook(hold('raw_meat', 2));
            const n = g.groundAt(p.x + 1, p.y).inventory.items[0].cooking.left;
            turns(n);
            const xp = g.pendingXp.get(p.id) ? 1 : 0;
            p.inventory.items = [];
            return [there(), xp];
        };
        out.burnt = batch();
        g.trainSkill(p, 'cooking');
        out.trained = chances();
        out.learns = batch()[1];
        out.fills = ['raw_meat', 'cooked_meat', 'burnt_meat'].map(id => kind(id).satiates['*']);
        out.safe = ['raw_meat', 'cooked_meat', 'burnt_meat'].map(id => g.infectChance(p, kind(id)) > 0);
        out.keeps = kind('cooked_meat').decay.min > 2 * raw.decay.max;
        // All that cooks, into what there is
        out.all = hc.items.list().filter(k => k.cooks).map(k => [k.id, k.cooks.into, k.cooks.burnt].every(id => g.isConsumable(kind(id))));
        return out;
    });
    expect(r.untrained).toEqual([50, 30]);
    expect(r.trained).toEqual([60, 39]);
    expect(r.burnt).toEqual([[['burnt_meat', 2, 'ready']], 0]);
    expect(r.learns).toBe(1);
    expect(r.fills).toEqual([600, 1000, 150]);
    expect(r.safe).toEqual([true, false, false]);
    expect(r.keeps).toBe(true);
    expect(r.all).toEqual([true, true, true]);
});

test('on a real fire: a few wood scraps cook a meal; lava does too; what\'s cooking is saved', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {};
        lay('wood_scraps', 5);
        g.kindle(p.x + 1, p.y, hc.solids.getMaterial('pinewood').burns);
        g.gasStep([g.gameMap]);
        cook(hold('raw_meat', 5));
        let n = 0;
        for (; n < 40 && there().some(([, , s]) => s === 'raw'); n++) {
            g.turn++;
            g.gasStep([g.gameMap]);
        }
        out.meal = [n >= 14 && n <= 20, there().filter(([k]) => /_meat/.test(k)).reduce((m, [, c]) => m + c, 0)];
        const saved = JSON.parse(JSON.stringify(g.groundAt(p.x + 1, p.y).inventory));
        out.saved = saved.items.some(i => hc.isCooking(i.cooking));
        out.bad = [{state:'x', left:1, value:1}, {state:'raw', left:-1, value:1}, 3].map(hc.isCooking);
        g.gameMap.terrain.set(g.key(p.x - 1, p.y), g.makeTerrain(p.x - 1, p.y, {mix:{lava:1000000}, still:true}));
        out.lava = g.cookProblem(p, hold('cave_mushroom').id, p.x - 1, p.y);
        return out;
    });
    expect(r.meal).toEqual([true, 5]);
    expect(r.saved).toBe(true);
    expect(r.bad).toEqual([false, false, false]);
    expect(r.lava).toBe('');
});

test('in the Inventory: Cook… with its odds; the pot over it on the board; resting stops when it\'s ready', {tag:'@webgl'}, async ({page}) => {
    await page.setViewportSize({width:1400, height:850});
    const id = await page.evaluate(() => {
        fire(30);
        lay('wood_scraps', 10);
        fire(60, -1, 0); // (another, so there's a choice)
        return hold('raw_meat', 3).id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    await verbBtn(page, 'cook').click();
    await expect(said(page)).toContainText('Cook the raw meat in your');
    await hexBtn(page, 1).hover();
    await expect(said(page)).toContainText(/on the fire east of you \(3 of it, \d+% to do each well, 15–20 turns\)/);
    await hexBtn(page, 1).click();
    await expect.poll(() => page.evaluate(() => there().filter(([k]) => k === 'raw_meat'))).toEqual([['raw_meat', 3, 'raw']]);
    await sayClosed(page);
    await expect(endBtn(page, id)).toHaveCount(0);
    const on = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        return g.groundAt(p.x + 1, p.y).inventory.items.find(i => i.cooking).id;
    });
    await pick(page, on);
    await expect(page.locator(`.hc-rag-card[data-card="${on}"]`)).toContainText(/Ready in \d+ more turns on the fire/);
    await expect(page.locator(`.hc-rag-lrow[data-item="${on}"]`)).toContainText('(cooking)');
    await page.keyboard.press('Escape');
    // Resting by it, the turns go by by themselves, till it's done
    await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        p.vitals.fatigue.setValue(40000);
        p.ap = g.apMax(p);
    });
    await page.screenshot({path:'/tmp/cook1.png'});
    await page.keyboard.press('Shift+R');
    await expect(page.getByText(T('nav-cooked')).first()).toBeVisible({timeout:20000});
    await page.screenshot({path:'/tmp/cook2.png'});
    const state = () => page.evaluate(() => [hc.app.game.turn, there().filter(([k]) => /meat/.test(k))]);
    const was = await state();
    expect(was[1].map(([, n, s]) => [n, s]).reduce((m, [n, s]) => m + (s === 'ready' ? n : 0), 0)).toBe(3);
    await page.waitForTimeout(500);
    expect((await state())[0]).toBe(was[0]);
    await page.keyboard.press('k');
    await expect(page.locator('.hc-log')).toContainText('puts 3 raw meat on the fire.');
    await expect(page.locator('.hc-log')).toContainText(/Raw meat on the fire, ready: .+ meat\. Take it off before it burns\./);
});
