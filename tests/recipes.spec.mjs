/*  Recipes (Maynard, 12-23; see Recipes.js, recipes.json5): wormwood steeped in water on a fire,
    by First Aid, trained, makes the tonic that cures parasites; badly, a bitter brew. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, pick, verbBtn, said, endBtn, pointAtEnd} from './helpers.mjs';

/* global hold, flaskOf, turns, there, roll, steep, holds */ // (the page's: see beforeEach)

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        g.fixMaxHp(p, 100);
        p.inventory.items = [];
        delete p.skills.first_aid;
        p.stats.wis = p.stats.int = 10;
        p.ap = 100000;
        window.hold = (kind, n = 1) => {
            const it = g.makeItem(kind, n);
            g.addItem(p, it, true);
            return it;
        };
        window.flaskOf = (kind, fluid, ml) => {
            const it = hold(kind);
            g.addItem(it, g.makeLiquid(fluid, ml), true);
            return it;
        };
        window.holds = it => Object.entries(g.liquidIn(it)?.parts ?? {}).map(([k, v]) => [k, Math.round(v)]);
        window.turns = (n, hot = 30) => {
            // (The fire next to it, kept so hot, and left so)
            const light = () => {
                g.world.gases.clear();
                g.addGas(p.x + 1, p.y, 'fire', hot, true);
            };
            for (let i = 0; i < n; i++) {
                light();
                g.turn++;
                g.gasStep([g.gameMap]);
            }
            light();
        };
        window.there = () => (g.groundAt(p.x + 1, p.y)?.inventory.items ?? []).map(i => [i.kind, i.cooking?.state ?? null, holds(i)]);
        window.roll = n => {g.combatRoll = () => (n - 0.5) / 100;};
        window.steep = (herb, flask) => {
            p.ap = 100000;
            return g.playerVerb(p, 'steep', hc.verbs.itemKey(herb.id), hc.verbs.itemKey(flask.id));
        };
    });
});

test('steeped on a fire, done well it\'s the tonic, badly a bitter brew, as it is taken off too soon; left, it boils dry', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, last = kind => g.combatLog.filter(e => e.kind === kind).at(-1),
            herbs = hold('dried_wormwood', 6), ready = () => turns(g.groundAt(p.x + 1, p.y).inventory.items[0].cooking.left);
        g.trainSkill(p, 'first_aid');
        turns(1);
        // Well
        let vial = flaskOf('vial', 'water', 50);
        roll(20);
        g.pendingXp.clear();
        out.put = [steep(herbs, vial), herbs.count, there()];
        ready();
        out.well = [there(), last('cooked').got, !!g.pendingXp.get(p.id)];
        // Off the fire it's a vial of it, and it cures
        g.playerTake(p, vial.id);
        g.ail(p, 'parasites');
        g.playerConsume(p, vial.id);
        out.cured = !g.effectOn(p, 'parasites');
        // (Its hands free again)
        const free = () => {p.inventory.items = [herbs];};
        free();
        // Badly
        vial = flaskOf('vial', 'water', 50);
        roll(90);
        steep(herbs, vial);
        ready();
        out.badly = there();
        g.playerTake(p, vial.id);
        free();
        // Too soon
        vial = flaskOf('vial', 'water', 50);
        steep(herbs, vial);
        turns(3);
        g.playerTake(p, vial.id);
        out.soon = [holds(vial), vial.cooking ?? null, herbs.count];
        free();
        // Left on
        vial = flaskOf('vial', 'water', 50);
        roll(20);
        steep(herbs, vial);
        ready();
        turns(14);
        out.keeps = there();
        turns(1);
        out.dry = [there(), last('boiled-dry')?.what];
        return out;
    });
    expect(r.put).toEqual([true, 5, [['vial', 'raw', [['bitter_brew', 50]]]]]);
    expect(r.well).toEqual([[['vial', 'ready', [['wormwood_tonic', 50]]]], ['0.05 L wormwood tonic'], true]);
    expect(r.cured).toBe(true);
    expect(r.badly).toEqual([['vial', 'ready', [['bitter_brew', 50]]]]);
    expect(r.soon).toEqual([[['bitter_brew', 50]], null, 3]);
    expect(r.keeps).toEqual([['vial', 'ready', [['wormwood_tonic', 50]]]]);
    expect(r.dry).toEqual([[['vial', null, []]], 'vial']);
});

test('only trained in First Aid; what it takes, and why it can\'t: water, enough of it and of the herb, glass, a fire', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, herbs = hold('wormwood', 2), key = it => hc.verbs.itemKey(it.id),
            vial = flaskOf('vial', 'water', 50), ale = flaskOf('vial', 'alcohol', 50), little = flaskOf('vial', 'water', 30),
            flask = flaskOf('flask', 'water', 250), skin = hold('water_skin'),
            why = it => g.steepProblem(p, herbs.id, it.id);
        g.addItem(skin, g.makeLiquid('water', 100), true);
        out.untrained = [g.verbThing(p, key(herbs)), why(vial), g.verbFits(p, 'steep', 'tgt', g.verbThing(p, key(vial)))];
        g.trainSkill(p, 'first_aid');
        out.cold = why(vial);
        turns(1);
        out.why = [why(vial), why(ale), why(little), why(flask), why(skin)];
        herbs.count = 5;
        out.five = [why(flask), g.steepOdds(p, herbs, flask).n];
        // The coolest fire there is next to it
        g.addGas(p.x - 1, p.y, 'fire', 90, true);
        out.at = [g.cookfireBy(p).x - p.x, g.steepOdds(p, herbs, vial).chance];
        // It dries, as good
        g.turn = herbs.decayAt;
        g.tickSchedule();
        const [dried] = p.inventory.items.filter(i => i.kind === 'dried_wormwood');
        out.dried = [dried.count, g.steepProblem(p, dried.id, vial.id), dried.decayAt ?? null];
        out.bad = [{}, {skill:'first_aid', with:[], in:'water', into:'a', spoiled:'b', ml:50, turns:[1, 2], difficulty:1},
            {skill:'first_aid', with:['a'], in:'water', into:'a', spoiled:'b', ml:0, turns:[1, 2], difficulty:1}]
            .map(e => !!hc.recipes.parse({name:'x', ...e}, 'x'));
        return out;
    });
    expect(r.untrained).toEqual([null, 'steep-in', false]);
    expect(r.cold).toBe('nofire');
    expect(r.why).toEqual(['', 'steep-in', 'steep-little', 'steep-more', 'steep-burns']);
    expect(r.five).toEqual(['', 5]);
    expect(r.at[0]).toBe(1);
    expect(r.at[1]).toBeGreaterThanOrEqual(50);
    expect(r.at[1]).toBeLessThanOrEqual(60);
    expect(r.dried).toEqual([5, '', null]);
    expect(r.bad).toEqual([false, false, false]);
});

test('in the Inventory: Steep…, its odds in its sentence, from the herb or the vial; the pointer and the log say it', async ({page}) => {
    await page.setViewportSize({width:1400, height:850});
    const ids = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        g.trainSkill(p, 'first_aid');
        turns(1, 35);
        const pack = g.makeItem('small_backpack');
        g.addItem(p, pack, true);
        g.playerEquip(p, pack.id);
        const put = it => {
            p.inventory.items.splice(p.inventory.items.indexOf(it), 1);
            g.stow(p, it, {force:true});
            return it.id;
        };
        p.ap = 100000;
        return {herbs:put(hold('dried_wormwood', 3)), vial:put(flaskOf('vial', 'water', 50)), other:put(flaskOf('vial', 'water', 50))};
    });
    await page.keyboard.press('i');
    await pick(page, ids.herbs);
    await verbBtn(page, 'steep').click();
    await expect(said(page)).toContainText('Steep the sprigs of dried wormwood in your small backpack in [something].');
    await pointAtEnd(page, ids.vial);
    await expect(said(page)).toContainText(/, on the fire next to you \(wormwood tonic: 1 of it, \d+% to go well, 15–20 turns\)\./);
    await endBtn(page, ids.vial).click();
    await expect.poll(() => page.evaluate(() => there())).toEqual([['vial', 'raw', [['bitter_brew', 50]]]]);
    // From the vial, the one thing there is to steep: at once
    await pick(page, ids.other);
    await expect(verbBtn(page, 'steep')).toHaveText('Steep in…');
    await page.keyboard.press('Escape');
    await page.keyboard.press('k');
    await expect(page.locator('.hc-log')).toContainText('puts sprig of dried wormwood to steep in the vial, on the fire.');
});
