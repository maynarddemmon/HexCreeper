// Your pieces eating and drinking by themselves (see js/hc/model/AutoEat.js: Maynard, 12-29).
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, TEST_CHARACTER} from './helpers.mjs';

// The core with only these to eat and drink ([kind, count or fluid's mL]; [flask, fluid, mL]),
// its hunger and thirst so many % of their max
const setUp = page => page.evaluate(() => {
    window.pack = (p, ...what) => {
        const g = hc.app.game;
        p.inventory.items = [];
        for (const [kind, n = 1, mL] of what) {
            const it = g.makeItem(kind, mL ? 1 : n);
            if (mL) g.addItem(it, g.makeItem(n, mL), true);
            g.addItem(p, it, true);
        }
    };
    window.need = (p, hunger, thirst = 90) => {
        const g = hc.app.game;
        g.setNeed(p, 'hunger', g.needBounds(p, 'hunger').max * hunger / 100);
        g.setNeed(p, 'thirst', g.needBounds(p, 'thirst').max * thirst / 100);
        p.ap = g.apMax(p);
    };
    window.level = (p, n) => 100 * hc.app.game.needValue(p, n) / hc.app.game.needBounds(p, n).max;
    // What each of these ate and drank, by the log
    window.ate = () => {
        const g = hc.app.game, from = g.combatLog.length;
        g.autoEat();
        return g.combatLog.slice(from).map(e => hc.logText.logEntry(e));
    };
});

test('a piece of yours eats and drinks what it carries as its hunger and thirst go below the preferences\' share of their max, for its points; not above it, nor with them at 0', async ({page}) => {
    await startGame(page, {realData:true, autoEat:true});
    await clearBoard(page);
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), {AUTO_EAT} = hc.cfg, out = {prefs:{...AUTO_EAT}};
        window.pack(p, ['mushroom_jerky', 3], ['canteen', 'water', 1000]);
        window.need(p, 41, 31);
        out.above = window.ate();
        window.need(p, 39, 29);
        const ap = p.ap;
        out.below = window.ate();
        out.paid = ap - p.ap;
        out.cost = 2 * g.consumeCostOf(p, {kind:'mushroom_jerky'});
        out.after = [window.level(p, 'hunger') > 40, window.level(p, 'thirst') > 30];
        out.left = [p.inventory.items[0].count, g.liquidIn(p.inventory.items[1]).count];
        // (Without the points, it waits)
        window.need(p, 39);
        p.ap = 0;
        out.spent = window.ate();
        Object.assign(AUTO_EAT, {eat:0, drink:0});
        window.need(p, 5, 5);
        out.off = window.ate();
        return out;
    });
    const {name} = TEST_CHARACTER;
    expect(r).toMatchObject({prefs:{eat:40, drink:30}, above:[], after:[true, true], left:[2, 750], spent:[], off:[]});
    expect(r.below).toHaveLength(2);
    expect(r.below[0]).toMatch(new RegExp('^' + name + ' drinks .*water'));
    expect(r.below[1]).toMatch(new RegExp('^' + name + ' eats .*jerky'));
    expect(r.paid).toBe(r.cost);
});

test('only plain food and drink: not what may hurt it or make it ill, get it drunk, heal or cure; what\'s ready before what cooks, the soonest to spoil, the least; the log says once it has nothing', async ({page}) => {
    await startGame(page, {realData:true, autoEat:true});
    await clearBoard(page);
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(),
            meal = (effect, ...what) => {
                window.pack(p, ...what);
                const it = g.mealFor(p, effect);
                return it && (g.liquidIn(it) ? g.liquidName(g.liquidIn(it)) + ' ' + g.liquidIn(it).count : it.kind);
            },
            out = {};
        p.stats.con = 10;
        window.need(p, 30, 20);
        out.never = ['raw_meat', 'rotten_meat', 'rotten_mushroom', 'mold_cake', 'crawler_stalk'].map(k => meal('satiates', [k]));
        out.neverDrunk = ['ale', 'holy_water', 'healing_draught', 'wormwood_tonic', 'blood', 'salt_water', 'honey'].map(f => meal('quench', ['flask', f, 100]));
        out.food = [
            meal('satiates', ['cave_mushroom'], ['mushroom_jerky']), meal('satiates', ['centipede_jerky'], ['mushroom_jerky']),
            meal('satiates', ['mushroom_jerky'], ['cooked_meat']), meal('satiates', ['raw_meat'], ['cave_mushroom'])
        ];
        out.drink = meal('quench', ['canteen', 'water', 900], ['flask', 'ale', 50], ['flask', 'water', 120]);
        // (Goblins catch nothing from raw meat, and mold cakes are food to some)
        const goblin = g.addPiece('core', 'player', 3, 0, null, 'goblin');
        window.pack(p, ['raw_meat']);
        window.need(p, 30);
        out.told = [window.ate(), window.ate()];
        window.need(p, 90);
        window.ate();
        window.need(p, 30);
        out.again = window.ate().length;
        return {...out, goblin:!!goblin};
    });
    expect(r.never).toEqual([null, null, null, null, null]);
    expect(r.neverDrunk).toEqual([null, null, null, null, null, null, null]);
    expect(r.food).toEqual(['mushroom_jerky', 'mushroom_jerky', 'cooked_meat', 'cave_mushroom']);
    expect(r.drink).toBe('water 120');
    expect(r.told).toEqual([[T('log-no-meal-eat', TEST_CHARACTER.name)], []]);
    expect(r.again).toBe(1);
});

test('a follower sees to itself too, as turns go by; none does resting or asleep, nor with an enemy in sight', async ({page}) => {
    await startGame(page, {realData:true, autoEat:true});
    await clearBoard(page);
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), q = g.addPiece('core', 'player', p.x + 1, p.y, null), out = {};
        g.giveNeeds(q);
        const low = q => {
            window.pack(q, ['mushroom_jerky', 2]);
            window.need(q, 30);
        };
        low(p);
        low(q);
        g.playerWait();
        out.both = [p, q].map(o => window.level(o, 'hunger') > 40);
        low(p);
        const foe = g.addPiece('core', 'enemy', p.x + 3, p.y, null, 'goblin');
        out.foe = window.ate();
        g.removePiece(foe);
        g.setNeed(p, 'fatigue', g.needBounds(p, 'fatigue').max / 2);
        g.playerRest(p);
        out.resting = [g.isResting(p), window.ate().length];
        g.breakRest(p);
        out.up = window.ate().length;
        return out;
    });
    expect(r).toEqual({both:[true, true], foe:[], resting:[true, 0], up:1});
});

test('Settings has both, with 0 for never', async ({page}) => {
    await startGame(page, {autoEat:true});
    const r = await page.evaluate(() => {
        const {settings, cfg} = hc, out = [settings.get('autoEat'), settings.get('autoDrink')];
        settings.set('autoEat', 0);
        out.push(cfg.AUTO_EAT.eat);
        return [...out, settings.getGroups()[0].definitions.map(d => d.id)];
    });
    expect(r).toEqual([40, 30, 0, ['autoEat', 'autoDrink']]);
});
