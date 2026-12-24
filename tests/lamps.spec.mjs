/*  Lamps (Maynard, 12-23; see Lamps.js): a lantern burns the oil in it while it's worn, held
    or lying on the ground, dims and flickers with little left, and goes dark with none; it's
    filled as a flask is, with oil and nothing else. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/* global fuel, lantern */

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory.items = [];
        globalThis.fuel = it => Math.round(1000 * g.fuelIn(it)) / 1000;
        // A lantern with ml of oil in it, worn by the core if at's given
        globalThis.lantern = (ml, at = null) => {
            const it = g.makeItem('lantern');
            if (ml) g.addItem(it, g.makeItem('oil', ml), true);
            if (at) {
                c.inventory.items.push(it);
                it.equipped = true;
                it.at = at;
            }
            return it;
        };
    });
});

test('one held burns its oil, dims and flickers when it\'s low, and goes out; one packed away burns none', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {glow, burns} = hc.items.get('lantern'),
            lamp = lantern(500, {hold:1}), sack = g.makeItem('small_sack'), packed = lantern(500),
            out = {burns, full:g.lightOf(c) === glow};
        g.addItem(sack, packed, true);
        c.inventory.items.push(sack);
        const logged = () => g.combatLog.filter(e => /^lamp/.test(e.kind)).map(e => e.kind);
        g.endPlayerTurn();
        out.turn = [fuel(lamp), fuel(packed)];
        const set = ml => {
            const it = g.liquidIn(lamp);
            it.parts = {oil:ml};
            it.count = ml;
        };
        set(burns.low);
        out.atLow = [g.lightOf(c) === glow, logged()];
        g.burnLamps();
        const low = g.lightOf(c);
        out.low = [low.flickers, low.radius < glow.radius, low.strength < glow.strength, logged()];
        set(1.5);
        const last = g.lightOf(c);
        out.dimmer = last.strength < low.strength && last.radius < low.radius && last.strength > 0;
        g.burnLamps();
        out.left = fuel(lamp);
        g.burnLamps();
        out.out = [fuel(lamp), g.liquidIn(lamp), g.lightOf(c), logged()];
        g.burnLamps();
        out.still = logged().length;
        return out;
    });
    expect(r.burns).toEqual({fluid:'oil', rate:1, low:50});
    expect(r.full).toBe(true);
    expect(r.turn).toEqual([499, 500]);
    expect(r.atLow).toEqual([true, []]);
    expect(r.low).toEqual([true, true, true, ['lamp-low']]);
    expect(r.dimmer).toBe(true);
    expect(r.left).toBe(0.5);
    expect(r.out).toEqual([0, null, null, ['lamp-low', 'lamp-out']]);
    expect(r.still).toBe(2);
    // (Said in the log)
    expect(await page.evaluate(() => hc.app.game.combatLog.filter(e => /^lamp/.test(e.kind)).map(hc.logText.logEntry)))
        .toEqual([expect.stringMatching(/lantern is flickering: it's low on oil/), expect.stringMatching(/lantern goes out: there's no oil left/)]);
});

test('it\'s filled as a flask is, with oil and nothing else, and poured out', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), lamp = lantern(100, {hold:1}), out = {},
            flask = (kind, ml) => {
                const it = g.makeItem('flask');
                g.addItem(it, g.makeItem(kind, ml), true);
                c.inventory.items.push(it);
                return it;
            },
            oil = flask('oil', 250), water = flask('water', 250);
        // (Its turn may end by itself, its action points gone)
        g.burnLamps = () => {};
        out.water = g.pourIntoProblem(c, water.id, lamp.id);
        out.oil = g.pourIntoProblem(c, oil.id, lamp.id);
        g.playerPourInto(c, oil.id, lamp.id);
        out.filled = [fuel(lamp), g.liquidIn(oil)];
        out.solid = g.addProblem(lamp, g.makeItem('dagger'));
        // From a pool of it
        g.addToMix(c.x + 1, c.y, {oil:50000});
        out.fill = g.fillProblem(c, lamp.id);
        g.playerFill(c, lamp.id);
        out.full = fuel(lamp);
        g.playerPour(c, lamp.id, c.x, c.y);
        out.poured = [fuel(lamp), g.lightOf(c)];
        return out;
    });
    expect(r.water).toBe('kind');
    expect(r.oil).toBe('');
    expect(r.filled).toEqual([350, null]);
    expect(r.solid).toBe('kind');
    expect(r.fill).toBe('');
    expect(r.full).toBe(500);
    expect(r.poured).toEqual([0, null]);
});

test('one lying on the ground burns too; out of sight, it\'s as bright as it was last seen', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), lamp = lantern(2), {glow} = hc.items.get('lantern');
        g.addItem(g.groundAt(c.x + 2, c.y, true), lamp, true);
        g.cellsInSight();
        const seen = () => g.itemGlow(g.seenGroundAt(c.x + 2, c.y).inventory.items.find(i => i.kind === 'lantern')),
            before = seen();
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        for (let i = 0; i < 4; i++) g.burnLamps();
        const asleep = seen();
        g.removeEffect(c, hc.EFFECT_SLEEPING);
        g.cellsInSight();
        return {before, asleep, left:fuel(lamp), awake:seen(), dimmed:before.strength < glow.strength};
    });
    expect(r.dimmed).toBe(true);
    expect(r.asleep).toEqual(r.before);
    expect(r.left).toBe(0);
    expect(r.awake).toBe(null);
});

test('an adventurer\'s lantern starts full, and the general store sells full ones, and oil', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, holder = {x:500, y:500, inventory:{items:[]}},
            shop = hc.fixtures.list().find(f => f.shop && f.contents?.some(i => i.kind === 'lantern'));
        g.rollItems(holder, shop.contents, () => 0.5);
        const its = holder.inventory.items;
        return {
            lamps:its.filter(i => i.kind === 'lantern').map(fuel),
            oil:its.filter(i => i.kind !== 'lantern' && g.liquidIn(i)?.parts.oil).map(i => [i.kind, g.liquidIn(i).count])
        };
    });
    expect(r.lamps.length).toBeGreaterThan(0);
    expect(r.lamps.every(ml => ml === 500)).toBe(true);
    expect(r.oil).toContainEqual(['canteen', 1000]);
    expect(r.oil).toContainEqual(['flask', 250]);
});
