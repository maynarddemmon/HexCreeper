/* global wet */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage} from './helpers.mjs';

const status = (page, text) => page.getByText(text, {exact:typeof text === 'string'}).filter({visible:true});

/*  Heat (see Heat.js; Maynard, 12-22): what lava does to a piece beside it. Your core alone
    at (0, 0), max HP 1000; wet(x, y, parts) puts liquid on a cell, still. Lava's heat is 0.1
    fire damage a turn for each cell of it. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.fixMaxHp(c, 1000);
        Object.assign(g.gameMap.rules, {apPool:'10', bloodLoss:'0'});
        c.ap = g.apMax(c);
        window.wet = (x, y, parts, top = 0) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:parts, still:true, top}));
    });
});

test('lava beside a piece hurts it a little each turn, for each cell of it; not a splash, nor far above or below; not twice in it; nothing with resistance', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            heat = (x, y) => Math.round(100 * g.riskAt(c, x, y).heat) / 100,
            turn = () => {
                const was = c.vitals.hp.value;
                g.feelHeat(c);
                return Math.round(was - c.vitals.hp.value) / hc.VITAL_UNIT;
            };
        out.none = [heat(0, 0), turn()];
        wet(1, 0, {lava:1000000});
        out.one = [heat(0, 0), turn()];
        wet(0, 1, {lava:1000000});
        wet(-1, 0, {lava:1000000});
        out.three = [heat(0, 0), turn()];
        // Two cells off, nothing; what was a pool is a splash (1 mm), or a chasm's depth down
        out.off = heat(-3, 0);
        wet(1, 0, {lava:1000});
        wet(0, 1, {lava:1000000}, -40);
        out.fewer = heat(0, 0);
        // In it: its immersion, not its heat
        wet(4, 0, {lava:1000000});
        wet(5, 0, {lava:1000000});
        const deep = g.riskAt(c, 4, 0);
        out.deep = [deep.heat, deep.enter > 0];
        // It doesn't count as hurting, but where something might stand for long
        out.hurts = [g.hurtsAt(c, 0, 0), g.hurtsAt(c, 0, 0, true)];
        const guard = g.guardOf;
        g.guardOf = function(p) {
            const of = guard.call(this, p);
            return type => ({...of(type), resistance:type === 'fire' ? 1 : 0});
        };
        out.resists = [heat(0, 0), turn()];
        return out;
    });
    expect(r).toMatchObject({none:[0, 0], one:[0.1, 0.1], three:[0.3, 0.3], off:0, fewer:0.1, deep:[0, true], hurts:[false, true], resists:[0, 0]});
});

test('Go to goes on along a causeway through lava, taking its heat; down to half its HP, it stops', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        hc.cfg.VISION.fog = false;
        // (A step a turn)
        g.gameMap.rules.apPool = '1';
        c.ap = 1;
        for (const q of hc.hex.disk(0, 0, 9)) g.gameMap.terrain.set(g.key(q.x, q.y), g.makeTerrain(q.x, q.y, {}));
        // Along y = 0, lava on both sides; no way round it but a long one
        for (let x = -1; x <= 7; x++) for (const y of [-1, 1]) wet(x, y, {lava:1000000});
        window.cost = [g.riskStepCost(c)(3, 0), g.riskStepCost(c)(3, -1)];
        g.selectedId = c.id;
        hc.view.draw();
    });
    // (4 cells of it beside each step: 0.4 HP, 4 steps' worth; into it, never)
    expect(await page.evaluate(() => [window.cost[0], window.cost[1] === Infinity])).toEqual([40, true]);
    await page.keyboard.press('g');
    await page.mouse.click(...await cellOnPage(page, 4, 0));
    await expect(status(page, 'Arrived.')).toBeVisible({timeout:15000});
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {hp} = c.vitals;
        return [c.x, c.y, g.heatTaken.get(c.id) >= 1.2, hp.value < hp.effectiveMax];
    })).toEqual([4, 0, true, true]);
    // Pointing at a cell there says how hot it is
    await page.mouse.move(...await cellOnPage(page, 3, 0));
    await expect(status(page, /Hot, by the lava: 0\.4 damage a turn/)).toBeVisible();
    await page.evaluate(() => {
        const {hp} = hc.app.game.getPlayerCore().vitals;
        hc.app.game.changeHp(hc.app.game.getPlayerCore(), -Math.floor(hp.value / 200) - 1, 'fire');
        hc.view.draw();
    });
    await page.keyboard.press('g');
    await page.mouse.click(...await cellOnPage(page, 0, 0));
    await expect(status(page, 'Stopped: one of your pieces was hurt.')).toBeVisible({timeout:15000});
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().x)).toBe(3);
});

test('nothing spawns where it\'s hot, and what\'s wandering keeps off', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, cells = g.gameMap.tileGenerator.mapCells;
        wet(4, 0, {lava:1000000});
        return [cells.hurtsAt(5, 0, 'goblin'), cells.hurtsAt(6, 0, 'goblin'), g.hurtsAt(g.probeOf('goblin'), 5, 0)];
    })).toEqual([true, false, false]);
});

test('a squad that can\'t get at you across lava waits where it\'s cool, and steps back from it if it\'s holding its ground', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, ai = g.gameMap.enemyAI, out = {};
        hc.cfg.VISION.fog = false;
        for (const q of hc.hex.disk(0, 0, 14)) g.gameMap.terrain.set(g.key(q.x, q.y), g.makeTerrain(q.x, q.y, {}));
        // A river of it, too wide to jump, right across
        for (let y = -40; y <= 40; y++) for (let x = 2; x <= 5; x++) wet(x, y, {lava:1000000});
        const a = g.addPiece('core', 'enemy', 8, 0, null, 'goblin'), b = g.addPiece('core', 'enemy', 7, 0, a.id, 'goblin'),
            heat = () => [a, b].map(p => g.riskAt(p, p.x, p.y).heat),
            field = () => g.distanceField(g.piecesOf('player'), 30, true, [a, b], ai.hazardCost([a, b]));
        for (let i = 0; i < 6; i++) {
            for (const p of [a, b]) p.ap = g.apMax(p);
            ai.marchSquad(a, field());
        }
        out.waits = [heat(), a.x <= 8];
        // Put by it, holding its ground
        for (const [p, x] of [[b, 9], [a, 6]]) {
            g.gameMap.board.delete(g.key(p.x, p.y));
            Object.assign(p, {x, y:0});
            g.gameMap.board.set(g.key(x, 0), p.id);
        }
        out.hot = heat()[0] > 0;
        a.ap = g.apMax(a);
        ai.coolOff(a);
        out.cooled = heat();
        return out;
    });
    expect(r).toEqual({waits:[[0, 0], true], hot:true, cooled:[0, 0]});
});

test('ice hurts a piece on it a little each turn, a frozen stream too; not one beside it, nor on frost, nor with resistance to cold; with lava beside it, both', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, mm = n => ({ice:n * hc.TERRAIN_CELL_AREA * 1000}),
            heat = (x, y) => Math.round(100 * g.riskAt(c, x, y).heat) / 100,
            turn = () => {
                const was = c.vitals.hp.value;
                g.feelHeat(c);
                return Math.round(was - c.vitals.hp.value) / hc.VITAL_UNIT;
            };
        hc.cfg.VISION.fog = false;
        for (const [nx, ny] of g.neighbors(0, 0)) wet(nx, ny, mm(30));
        out.beside = [heat(0, 0), turn()];
        wet(0, 0, mm(2));
        out.frost = [heat(0, 0), turn()];
        wet(0, 0, mm(100));
        out.stream = [g.surfaceAt(0, 0).name, heat(0, 0)];
        wet(0, 0, mm(30));
        out.on = [g.surfaceAt(0, 0).name, heat(0, 0), turn()];
        out.hurts = [g.hurtsAt(c, 0, 0), g.hurtsAt(c, 0, 0, true)];
        // What's bred in it may stand on it
        out.kinds = ['orc', 'ice_orc', 'fire_orc'].map(id => g.riskAt(g.probeOf(id), 0, 0).heat > 0);
        wet(1, 0, {lava:1000000});
        out.both = [heat(0, 0), turn()];
        hc.view.draw();
        return out;
    });
    expect(r).toEqual({
        beside:[0, 0], frost:[0, 0], stream:['Frozen Stream', 0.2], on:['Ice', 0.2, 0.2], hurts:[false, true], kinds:[true, false, true], both:[0.3, 0.3]
    });
    await expect(page.getByText(/takes 0\.3 damage from the heat of the lava and the cold of the ice\./).first()).toBeVisible();
    await page.mouse.move(...await cellOnPage(page, 0, 1));
    await expect(status(page, /Cold, on the ice: 0\.2 damage a turn/)).toBeVisible();
});

test('a creeper\'s ichor hurts a piece standing in its puddle, however thin, about half a point a turn; not a creeper; deep, its immersion alone; routes go round it if it\'s no further, but through it (Maynard, 12-22)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            two = n => Math.round(100 * n) / 100,
            turn = () => {
                const was = c.vitals.hp.value;
                g.tickBodies();
                return Math.round(was - c.vitals.hp.value) / hc.VITAL_UNIT;
            };
        g.rollRange = (min, max) => max;
        // Killed next to you, you advance into what it spills: 0.8 L
        const e = g.addPiece('core', 'enemy', 1, 0, null, 'creeper');
        g.gameMap.rules.bloodLoss = 'hp / maxHp * blood * 0.4';
        g.setHp(e, 1);
        g.damage(e, 1000, c);
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{ichor:800}}));
        g.gameMap.board.delete(g.key(0, 0));
        Object.assign(c, {x:1, y:0});
        g.gameMap.board.set(g.key(1, 0), c.id);
        out.risk = g.riskAt(c, 1, 0);
        out.stands = [g.hurtsAt(c, 1, 0), g.hurtsAt(c, 1, 0, true)];
        out.took = turn();
        out.creeper = g.riskAt(g.probeOf('creeper'), 1, 0).heat;
        // What's walked on out of it is too little to; a half and half film, half as much
        const on = parts => {
            wet(1, 0, parts);
            return two(g.riskAt(c, 1, 0).heat);
        };
        out.tracked = on({ichor:80});
        out.half = on({ichor:1000, water:1000});
        out.full = on({ichor:1000});
        // Deeper than a quarter of a roll (a fortieth of its height), its immersion
        const deep = (on({ichor:100000}), g.riskAt(c, 1, 0));
        out.deep = [deep.heat, deep.stay > 0.5];
        out.water = on({water:1000});
        on({ichor:800});
        hc.view.draw();
        return out;
    });
    // (0.8 of a quarter of a roll of 1 to 3)
    expect(r.risk.enter + r.risk.stay).toBe(0);
    expect(r.risk.heat).toBeGreaterThan(0.35);
    expect(r.risk.heat).toBeLessThan(0.45);
    expect(r.stands).toEqual([false, true]);
    expect(r.took).toBeCloseTo(0.59, 1);
    expect(r).toMatchObject({creeper:0, tracked:0, deep:[0, true], water:0});
    expect(r.half / r.full).toBeCloseTo(0.5, 1);
    await expect(page.getByText(/takes 0\.\d+ damage from the ichor underfoot\./).first()).toBeVisible();
    await page.mouse.move(...await cellOnPage(page, 1, 0));
    await expect(status(page, /Foul underfoot, the ichor: up to 0\.\d+ damage a turn/)).toBeVisible();
});
