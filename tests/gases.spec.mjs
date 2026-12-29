/*  The air as a mixture (Maynard, 12-23: "a hex might be 10% smoke, 20% steam and 70% air"; see
    Gases.js): never over 100%, what there's no room for pushed out; what settles out of it;
    shut doors; gusts; and the undead, who don't breathe. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, T} from './helpers.mjs';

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

test('a steam vent blows now and then, a little the turn before; a fumarole smokes all the time; emits must make sense', async ({page}) => {
    await putFixture(page, 3, 0, 'steam_vent');
    await putFixture(page, -4, 0, 'fumarole');
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, vent = g.fixtureAt(3, 0), {every, lasts, amount} = hc.fixtures.get('steam_vent').emits,
            on = Array.from({length:200}, (_, i) => g.emitting(vent, i)), starts = on.flatMap((v, i) => v === 1 && on[i - 1] < 1 ? [i] : []);
        out.every = starts.slice(1).every((v, i) => v - starts[i] === starts[1] - starts[0]) && starts[1] - starts[0] >= every[0] && starts[1] - starts[0] <= every[1];
        out.lasts = starts.slice(0, -1).every(i => on.slice(i, i + lasts).every(v => v === 1) && !on[i + lasts]);
        out.hiss = starts.every(i => !i || on[i - 1] === 0.1);
        g.emitting = f => f === vent ? 1 : 0;
        g.gasStep([g.gameMap]);
        out.blown = [g.gasAt(3, 0).steam === amount, g.gasAt(-4, 0)];
        delete g.emitting;
        g.world.gases.clear();
        for (let i = 0; i < 30; i++) g.gasStep([g.gameMap]);
        out.smoke = g.gasAt(-4, 0).smoke;
        const ok = emits => !!hc.fixtures.parse({type:'feature', emits}, 'x');
        out.parse = [ok({gas:'smoke', amount:5}), ok({gas:'smoke', amount:5, every:[4, 8], lasts:3}), ok({gas:'smoke'}), ok({gas:'smoke', amount:0}),
            ok({gas:'smoke', amount:5, every:[2, 8], lasts:3}), ok({gas:'smoke', amount:5, every:4})];
        return out;
    });
    expect(r.every).toBe(true);
    expect(r.lasts).toBe(true);
    expect(r.hiss).toBe(true);
    expect(r.blown).toEqual([true, null]);
    expect(r.smoke).toBeGreaterThan(30);
    expect(r.smoke).toBeLessThan(65);
    expect(r.parse).toEqual([true, true, false, false, false, false]);
});

test('water poured on lava goes up as steam, and cools as much lava as boils it to glass; run or bled onto it too; oil burns; lava onto water', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, R = o => Object.fromEntries(Object.entries(o ?? {}).map(([k, v]) => [k, near(v)])),
            lava = (x, y, mm = 1000) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:{lava:mm * 1000}, still:true})),
            flask = (kind, ml) => {
                const it = g.makeItem('water_skin');
                g.addItem(it, g.makeItem(kind, ml), true);
                g.addItem(c, it);
                return it;
            };
        g.gameMap.rules.apPool = '20';
        c.ap = g.apMax(c);
        g.gasStep = () => {};
        lava(1, 0);
        const skin = flask('water', 1200);
        out.problem = g.pourProblem(c, skin.id, 1, 0);
        out.poured = g.playerPour(c, skin.id, 1, 0);
        out.after = [R(g.mixAt(1, 0)), R(g.gasAt(1, 0))];
        g.world.gases.clear();
        lava(3, 0);
        g.addToMix(3, 0, {oil:100, blood:140, salt_granules:10});
        out.burnt = [R(g.gasAt(3, 0)), Object.keys(g.mixAt(3, 0)).sort()];
        // (Not enough lava for all of it)
        g.addToMix(-3, 0, {water:3000});
        g.addToMix(-3, 0, {lava:1000});
        out.onWater = [R(g.mixAt(-3, 0)), g.gasAt(-3, 0).steam];
        // Run onto it
        g.world.gases.clear();
        lava(4, -4, 1);
        g.addToMix(3, -4, {water:60000});
        for (let i = 0; i < 6; i++) g.flowStep([g.gameMap]);
        out.run = [g.gasAt(4, -4)?.steam > 0, g.mixAt(4, -4).obsidian_chips > 0, !(g.mixAt(4, -4).lava > 0 && g.mixAt(4, -4).water > 0)];
        return out;
    });
    expect(r.problem).toBe('');
    expect(r.poured).toBe(true);
    expect(r.after).toEqual([{lava:999200, obsidian_chips:800}, {steam:100}]);
    expect(r.burnt).toEqual([{fire:39, smoke:10, steam:10}, ['lava', 'obsidian_chips']]);
    expect(r.onWater).toEqual([{water:1500, obsidian_chips:1000}, 100]);
    expect(r.run).toEqual([true, true, true]);
});

test('a gust raises drifted sand, dry and where the wind gets at it, and none of it\'s gone', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, west = hc.bridges.DIR_NAMES.indexOf('w'), sand = (x, y, more = {}) => g.addToMix(x, y, {sand:60000, ...more});
        sand(2, 0);
        sand(2, 3, {water:5000});
        sand(2, -3);
        wall(1, -3);
        g.addToMix(-4, 4, {sand:2000});
        g.raiseDust(west);
        const raised = [[2, 0], [2, 3], [2, -3], [-4, 4]].map(([x, y]) => g.gasAt(x, y)?.blown_sand ?? 0);
        g.world.gases.clear();
        g.blowGust(west);
        return {raised, blown:g.gasAt(5, 0)?.blown_sand > 0, left:g.mixAt(2, 0).sand};
    });
    expect(r).toEqual({raised:[60, 0, 0, 0], blown:true, left:60000});
});

test('clouds are drawn as they are, over the board and the pieces in them, and none out of sight', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view, out = {},
            // (How light it is in the middle of (x, y))
            at = (x, y) => {
                V.panTo(...hc.hex.center(0, 0), false, 80);
                V.stopPan();
                V.asked = true;
                V.render(performance.now());
                const [sx, sy] = V.cellCenter(x, y), d = V.canvas.getContext('2d').getImageData(Math.round(sx * V.dpr) - 4, Math.round(sy * V.dpr) - 4, 9, 9).data;
                return d.reduce((n, v, i) => i % 4 === 3 ? n : n + v, 0) / 243;
            };
        g.gameMap.light = 1;
        c.inventory.items = [];
        out.none = [at(3, 0), at(0, 0), hc.glBoard.state.cloudy];
        g.addGas(3, 0, 'smoke', 90);
        g.addGas(0, 0, 'smoke', 90);
        out.smoke = [at(3, 0), at(0, 0), hc.glBoard.state.cloudy];
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        at(3, 0);
        out.asleep = hc.glBoard.state.cloudy;
        out.error = hc.glBoard.state.error;
        return out;
    });
    expect(r.error).toBe(null);
    expect(r.none[2]).toBe(false);
    expect(r.smoke[2]).toBe(true);
    expect(r.smoke[0]).toBeLessThan(r.none[0] * 0.8);
    // (The piece, less)
    expect(r.smoke[1]).toBeLessThan(r.none[1] * 0.95);
    expect(r.smoke[1]).toBeGreaterThan(r.none[1] * 0.4);
    expect(r.asleep).toBe(false);
});

test('thick smoke is in the way of sight, not shots, yours and theirs; next to it, it isn\'t; blowing sand never is; what it hides is known', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, e = g.addPiece('core', 'enemy', 5, 0, null, 'fire_orc_archer'),
            sees = (x, y) => g.cellsInSight().has(g.key(x, y)),
            fill = (id, n, cells) => {
                g.world.gases.clear();
                g.world.airs++;
                for (const [x, y] of cells) g.addGas(x, y, id, n);
            };
        g.fixMaxHp(e, 20);
        out.clear = [sees(3, 0), sees(5, 0), g.canSee(e, c), g.isClouded(5, 0)];
        const between = [[2, 0], [3, 0], [2, 1], [3, -1], [3, 1], [2, -1], [4, -1]];
        fill('smoke', 70, between);
        out.between = [sees(5, 0), g.canSee(e, c), g.isClouded(5, 0), !!g.lineOfFire(c, e), g.isHiddenByAir(e, c)];
        fill('smoke', 70, [[c.x, c.y]]);
        out.inIt = [sees(1, 0), sees(4, 0), g.canSee(e, c)];
        fill('smoke', 70, [[5, 0]]);
        out.itIn = [sees(5, 0), g.isClouded(5, 0), sees(4, 0)];
        fill('smoke', 3, between);
        out.thin = sees(5, 0);
        fill('blown_sand', 90, between);
        out.sand = [sees(5, 0), g.world.gases.size > 0];
        // (An enemy's shot: not at what it can't see)
        g.world.gases.clear();
        g.world.airs++;
        out.shoots = g.attackOption(e, c)?.kind;
        fill('smoke', 70, between);
        out.hidden = g.attackOption(e, c);
        return out;
    });
    expect(r).toEqual({
        clear:[true, true, true, false], between:[false, false, true, true, true], inIt:[true, false, false], itIn:[false, true, true],
        thin:true, sand:[true, true], shoots:'ranged', hidden:null
    });
});

test('smoke sets what breathes coughing, a turn past it; under 40% air it chokes, the less the more; not the undead', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, z = g.addPiece('core', 'enemy', 4, 0), step = () => g.gasStep([g.gameMap]),
            fill = (id, n) => {
                g.world.gases.clear();
                for (const p of [c, z]) g.addGas(p.x, p.y, id, n);
            };
        g.fixMaxHp(c, 50);
        g.fixMaxHp(z, 50);
        const dex = g.statVars(c).dex, hp = () => [g.hpOf(c), g.hpOf(z)].map(near);
        fill('smoke', 30);
        out.harm = g.isHarm(c.x, c.y);
        step();
        out.cough = [g.effectOn(c, 'coughing')?.countdown, g.effectOn(z, 'coughing') ?? null, dex - g.statVars(c).dex, ...hp()];
        fill('smoke', 30);
        step();
        out.again = g.effectOn(c, 'coughing').countdown;
        fill('smoke', 80);
        out.air = [g.airAt(c.x, c.y), g.chokingAt(c.x, c.y), g.isHarm(c.x, c.y), near(g.riskAt(c, c.x, c.y).stay), g.riskAt(z, z.x, z.y).stay ?? 0];
        step();
        out.choked = [...hp(), g.combatLog.at(-1).kind, hc.logText.logEntry(g.combatLog.at(-1)), g.woundsOf?.(c)?.at(-1)?.type ?? c.wounds.at(-1).type];
        fill('steam', 100);
        out.none = [g.airAt(c.x, c.y), g.chokingAt(c.x, c.y).suffocation, g.chokingAt(2, 3)];
        // (What a fire takes up is air too, and the status counts it)
        fill('smoke', 70);
        g.addGas(c.x, c.y, 'fire', 20);
        out.said = hc.statusText.statusAt(c.x, c.y).split('\n').at(-1);
        return out;
    });
    expect(r.harm).toBe(false);
    expect(r.cough).toEqual([2, null, 2, 50, 50]);
    expect(r.again).toBe(2);
    expect(r.air).toEqual([20, {suffocation:0.5}, true, 0.5, 0]);
    expect(r.choked).toEqual([49.5, 50, 'choke', expect.stringMatching(/can't breathe: 0.5 damage/), 'suffocation']);
    expect(r.none).toEqual([0, 1, null]);
    expect(r.said).toBe(T('status-choking', 30, 0.25));
});

test('creepers are undead: neither ichor, drowning nor poison hurts them; gases must make sense', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 4, 0), o = g.addPiece('core', 'enemy', -4, 0, null, 'orc');
        g.fixMaxHp(e, 20);
        return {
            has:g.traitsOf(e).map(t => t.name).includes('Undead'),
            harms:[e, o].map(p => ['necrotic', 'suffocation', 'poison'].map(t => g.expectedHarm(p, {[t]:5}) > 0)),
            bad:[{murk:-1}, {at:0}, {at:101}, {spent:-1}, {scales:1}, {leaves:{ml:2}}, {fade:0.6, spread:0.6}, {blinds:2}, {gives:{turns:1}}, {}]
                .map(e => !!hc.gases.parse({name:'g', color:'#fff', ...e}, 'g'))
        };
    });
    expect(r).toEqual({has:true, harms:[[false, false, false], [true, true, true]], bad:[...Array(9).fill(false), true]});
});
