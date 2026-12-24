/*  The air as a mixture (Maynard, 12-23: "a hex might be 10% smoke, 20% steam and 70% air"; see
    Gases.js): never over 100%, what there's no room for pushed out; what settles out of it;
    shut doors; gusts; and the undead, who don't breathe. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture} from './helpers.mjs';

/* global all, wall, near */ // (the page's: see beforeEach)

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        window.all = id => [...g.world.gases.values()].reduce((n, c) => n + (c.parts[id] ?? 0), 0);
        window.wall = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'basalt_wall'));
        window.near = n => Math.round(1000 * n) / 1000;
    });
});

test('a cell\'s a mixture, what\'s left over air; past 100%, it\'s pushed out alike, the nearest cells first; a shut room, full, loses it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, sums = () => [...g.world.gases.values()].map(c => near(hc.Parts.total(c.parts)));
        out.clear = g.airAt(3, 0);
        g.addGas(3, 0, 'smoke', 10);
        g.addGas(3, 0, 'steam', 20);
        out.mix = [{...g.gasAt(3, 0)}, g.airAt(3, 0)];
        g.addGas(3, 0, 'steam', 120);
        // (150% in all: 1/15 smoke)
        out.over = [near(g.gasAt(3, 0).smoke), near(g.gasAt(3, 0).steam), g.airAt(3, 0), g.world.gases.size,
            near(g.gasAt(4, 0).steam / g.gasAt(4, 0).smoke), near(all('smoke')), near(all('steam'))];
        g.world.gases.clear();
        g.addGas(3, 0, 'steam', 1000);
        out.big = [Math.max(...sums()), near(all('steam')), g.neighbors(3, 0).every(([x, y]) => near(g.gasAt(x, y).steam) === 100), g.world.gases.size];
        g.world.gases.clear();
        // A room of two cells
        for (const [x, y] of [...g.neighbors(3, 0), ...g.neighbors(4, 0)]) if (!(y === 0 && (x === 3 || x === 4))) wall(x, y);
        g.addGas(3, 0, 'steam', 1000);
        out.shut = [g.world.gases.size, near(all('steam'))];
        return out;
    });
    expect(r.clear).toBe(100);
    expect(r.mix).toEqual([{smoke:10, steam:20}, 70]);
    expect(r.over).toEqual([6.667, 93.333, 0, 7, 14, 10, 140]);
    expect(r.big).toEqual([100, 1000, true, 19]);
    expect(r.shut).toEqual([2, 200]);
});

test('what fades comes down: steam as water, smoke as ash, as much as faded; not on lava', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {},
            lies = part => hc.hex.disk(3, 0, 12).reduce((n, {x, y}) => n + (g.mixAt(x, y)?.[part] ?? 0), 0);
        g.addGas(3, 0, 'steam', 100);
        g.addGas(-3, 0, 'smoke', 100);
        for (let i = 0; i < 4; i++) g.gasStep([g.gameMap]);
        out.half = [lies('water') > 100, g.exportToObj() && g.isGasList(g.gasesToObj(g.gameMap)), g.gasesToObj(g.gameMap).some(c => c.fallen)];
        for (let i = 0; i < 150; i++) g.gasStep([g.gameMap]);
        out.left = g.world.gases.size;
        out.water = lies('water');
        out.ash = lies('ash');
        g.gameMap.terrain.clear();
        g.addToMix(3, 0, {lava:50000});
        g.addGas(3, 0, 'steam', 50);
        g.gasStep([g.gameMap]);
        out.lava = g.mixAt(3, 0);
        return out;
    });
    expect(r.half).toEqual([true, true, true]);
    expect(r.left).toBe(0);
    // (12 mL for each 1%, less what thins away at its edges)
    expect(r.water).toBeGreaterThan(900);
    expect(r.water).toBeLessThanOrEqual(1200);
    expect(r.ash).toBeGreaterThan(5);
    expect(r.ash).toBeLessThanOrEqual(30);
    expect(r.lava).toEqual({lava:50000});
});

test('steam scalds by how thick it is; a shut door stops it, an open one doesn\'t', async ({page}) => {
    await putFixture(page, 4, 0, 'wooden_door');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, door = g.fixtureAt(4, 0);
        g.fixMaxHp(c, 50);
        for (const [n, x] of [[50, c.x], [5, c.x]]) {
            const hp = g.hpOf(c);
            g.world.gases.clear();
            g.addGas(x, c.y, 'steam', n);
            const harm = g.isHarm(x, c.y), risk = near(g.riskAt(c, x, c.y).stay ?? 0);
            g.gasStep([g.gameMap]);
            out[n] = [harm, risk, near(hp - g.hpOf(c))];
        }
        g.world.gases.clear();
        // (The door in a wall)
        for (let y = -4; y <= 4; y++) if (y) wall(4 - Math.floor(y / 2) - (y & 1 ? 1 : 0), y);
        g.addGas(3, 0, 'smoke', 80);
        g.gasStep([g.gameMap]);
        out.shut = [g.isAiry(4, 0), g.gasAt(4, 0)];
        g.actOnFixture(door, 'open');
        g.gasStep([g.gameMap]);
        out.open = [g.isAiry(4, 0), g.gasAt(4, 0)?.smoke > 0];
        return out;
    });
    expect(r[50]).toEqual([true, 1, 1]);
    expect(r[5]).toEqual([false, 0, 0]);
    expect(r.shut).toEqual([false, null]);
    expect(r.open).toEqual([true, true]);
});

test('a gust carries a cloud 4 cells downwind, thinning it, to what\'s in the way', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, west = hc.bridges.DIR_NAMES.indexOf('w'), out = {},
            row = () => [1, 2, 3, 4, 5, 6, 7].map(x => near(g.gasAt(x, 0)?.smoke ?? 0));
        g.addGas(2, 0, 'smoke', 40);
        g.blowGust(west);
        out.open = row();
        g.world.gases.clear();
        wall(5, 0);
        g.addGas(2, 0, 'smoke', 40);
        g.blowGust(west);
        out.walled = row();
        return out;
    });
    expect(r.open).toEqual([0, 4, 9, 9, 9, 9, 0]);
    expect(r.walled).toEqual([0, 4, 9, 27, 0, 0, 0]);
});

test('creepers are undead: neither ichor nor drowning hurts them; gases must make sense', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 4, 0), o = g.addPiece('core', 'enemy', -4, 0, null, 'orc');
        g.fixMaxHp(e, 20);
        return {
            has:g.traitsOf(e).map(t => t.name).includes('Undead'),
            harms:[e, o].map(p => ['necrotic', 'suffocation', 'poison'].map(t => g.expectedHarm(p, {[t]:5}) > 0)),
            bad:[{murk:-1}, {at:0}, {at:101}, {spent:-1}, {scales:1}, {leaves:{ml:2}}, {fade:0.6, spread:0.6}, {}]
                .map(e => !!hc.gases.parse({name:'g', color:'#fff', ...e}, 'g'))
        };
    });
    expect(r).toEqual({has:true, harms:[[false, false, true], [true, true, true]], bad:[...Array(7).fill(false), true]});
});
