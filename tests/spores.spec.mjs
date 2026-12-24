import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, cellOnPage} from './helpers.mjs';

// Puffball fungi and the clouds of spores they release when hit (see Gases.js; Fixtures.js:
// spores; data/environs.json5: gases).

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('the gases and the puffballs are in the data, and a fixture\'s spores must make sense', async ({page}) => {
    const r = await page.evaluate(() => {
        const ok = e => !!hc.fixtures.parse({type:'feature', ...e}, 'x');
        return {
            gases:hc.gases.list().map(g => [g.id, g.heals, g.hurts]),
            spores:['healing_puffball', 'choking_puffball'].map(id => hc.fixtures.get(id).spores),
            spent:['healing_puffball_spent', 'choking_puffball_spent'].map(id => hc.fixtures.get(id).decay.into),
            good:ok({spores:{gas:'healing_spores', perDamage:2}}),
            bad:[{spores:{gas:'', perDamage:2}}, {spores:{gas:'x', perDamage:0}}, {spores:'x'}].map(ok),
            badGas:[{color:'#fff', heals:-1}, {color:'#fff', fade:2}, {heals:1}]
                .map(e => !!hc.gases.parse({name:'g', ...e}, 'g'))
        };
    });
    expect(r).toEqual({
        gases:[['healing_spores', 1, null], ['choking_spores', 0, {poison:1}], ['smoke', 0, null], ['fire', 0, {fire:[2, 6]}], ['steam', 0, {fire:2}], ['dust', 0, null], ['blown_sand', 0, null]],
        spores:[{gas:'healing_spores', perDamage:15}, {gas:'choking_spores', perDamage:15}],
        spent:['healing_puffball', 'choking_puffball'],
        good:true, bad:[false, false, false], badGas:[false, false, false]
    });
});

test('a blow that damages a puffball releases its spores round it, by the damage; spent, it grows back', async ({page}) => {
    await putFixture(page, 3, 0, 'healing_puffball');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), f = g.fixtureAt(3, 0),
            total = () => [...g.world.gases.values()].reduce((n, q) => n + (q.parts.healing_spores ?? 0), 0);
        g.gameMap.rules.damageRoll = '4';
        g.damageFixture(f, c);
        const first = {cells:g.world.gases.size, total:total(), hp:f.hp};
        // (6 left: 3 each, the last blow releasing only what's left)
        g.damageFixture(f, c);
        g.damageFixture(f, c);
        const spent = g.fixtureAt(3, 0);
        return {first, total:total(), spent:spent.subtype, regrows:spent.decayAt > g.turn};
    });
    expect({...r.first, total:Math.round(r.first.total * 1e6) / 1e6}).toEqual({cells:7, total:60, hp:6});
    expect(r.total).toBeCloseTo(150);
    expect(r.spent).toBe('healing_puffball_spent');
    expect(r.regrows).toBe(true);
});

test('each turn a cloud of at least 5% heals a hurt piece in it 1, using up 5%; then it drifts and fades', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.damage(c, 1, null);
        g.addGas(c.x, c.y, 'healing_spores', 20);
        const hurt = g.hpOf(c);
        g.gasStep([g.gameMap]);
        const healed = g.hpOf(c),
            here = g.gasAt(c.x, c.y).healing_spores,
            all = [...g.world.gases.values()].reduce((n, q) => n + q.parts.healing_spores, 0),
            round = g.neighbors(c.x, c.y).every(([x, y]) => g.gasAt(x, y)?.healing_spores > 0);
        // (Not hurt: none spent)
        g.gasStep([g.gameMap]);
        const after = [...g.world.gases.values()].reduce((n, q) => n + q.parts.healing_spores, 0);
        return {healed:healed - hurt, here, all, round, after};
    });
    expect(r.healed).toBe(1);
    // (15% left after the heal: 0.15 of it drifts off, 0.1 fades; the next turn, what drifts
    // furthest is too thin to stay)
    expect(r.here).toBeCloseTo(15 * 0.75);
    expect(r.all).toBeCloseTo(15 * 0.9);
    expect(r.round).toBe(true);
    expect(r.after).toBeCloseTo(15 * 0.9 * 0.9, 0);
});

test('a choking cloud hurts any piece in it, enemies too, and counts as harm; a thin one does nothing', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 4, 0);
        e.fixedHp = 5;
        g.fixMaxHp(e, 5);
        g.addGas(4, 0, 'choking_spores', 10);
        g.addGas(-4, 0, 'choking_spores', 2.5);
        // (Not a creeper: it's undead, and poison does nothing to it, Maynard, 12-23)
        Object.assign(e, {species:'goblin', immunities:null, traits:['-undead']});
        const harm = [g.isHarm(4, 0), g.isHarm(-4, 0)], before = g.hpOf(e), mine = g.hpOf(c);
        g.addGas(c.x, c.y, 'choking_spores', 2.5);
        g.gasStep([g.gameMap]);
        return {harm, hurt:before - g.hpOf(e), mine:mine - g.hpOf(c), log:g.combatLog.at(-1).kind};
    });
    expect(r).toEqual({harm:[true, false], hurt:1, mine:0, log:'gas'});
});

test('clouds are saved with their maps', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        g.addGas(2, 0, 'healing_spores', 1.5);
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.world.gases.clear();
        g.importFromObj(saved);
        return hc.app.game.gasAt(2, 0);
    });
    expect(r).toEqual({healing_spores:1.5});
});

test('a cloud in sight is drawn as a haze, and pointing at it says what it does', {tag:'@webgl'}, async ({page}) => {
    // (The color drawn in the middle of an empty cell, with and without a dense cloud)
    const color = () => page.evaluate(() => {
        const V = hc.view;
        V.stopPan();
        V.render(performance.now());
        const [sx, sy] = V.cellCenter(2, -1);
        return [...V.canvas.getContext('2d').getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data];
    });
    const plain = await color();
    await page.evaluate(() => hc.app.game.addGas(2, -1, 'healing_spores', 15));
    expect(await color()).not.toEqual(plain);
    await page.mouse.move(...await cellOnPage(page, 2, -1));
    await expect(page.getByText('Healing spores, 15% of the air: heals 1 HP a turn')).toBeVisible();
});
