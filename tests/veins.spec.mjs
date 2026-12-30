/* global g, c, vein */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';
import fs from 'node:fs';

/*  Veins of ore (Maynard, 12-28; see js/hc/model/Veins.js), with the game's own data. */

/*  Your core alone on open ground, with a pickaxe. On window: g, c (your core), vein(x, y,
    solid, top), which makes the cell x and y from it wall of that solid, or with a top, floor. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore();
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        for (const h of [...g.world.ground.values()]) g.world.ground.delete(g.key(h.x, h.y));
        Object.assign(c, {backgrounds:[], traits:[]});
        c.stats = {...c.stats, str:14, con:12};
        g.fixMaxHp(c, 1000);
        Object.assign(g.gameMap.rules, {fumbleChance:'0', hitMin:100, hitMax:100});
        c.inventory.items = [g.makeItem('pickaxe')];
        g.equipAll(c);
        window.vein = (x, y, solid, top) => {
            const at = [c.x + x, c.y + y];
            g.gameMap.terrain.set(g.key(...at), top === undefined ? g.makeWall(...at, solid) : g.makeTerrain(...at, {solid, top}));
            delete g.gameMap._ore;
            return at;
        };
    });
});

const MAPS = fs.readdirSync('data/gamemap').filter(n => /_[123]\.json5$/.test(n)).map(n => n.replace('.json5', ''));

test('each cavern level has veins, of ores there are; the first three, only iron, copper, tin, zinc and lead', async () => {
    const {solids, materials} = readData('environs.json5', {real:true}), {items} = readData('items.json5', {real:true});
    for (const id of MAPS) {
        const {count, kinds} = readData(`gamemap/${id}.json5`, {real:true}).veins;
        expect([id, count]).toEqual([id, [2, 3]]);
        for (const k of Object.keys(kinds)) {
            const ore = materials[solids[k].composition];
            expect(ore.ore).toBeGreaterThan(0);
            expect(items[ore.debris[0].kind].weight).toBe(5000);
            if (/^caverns/.test(id)) expect(['iron_vein', 'copper_vein', 'tin_vein', 'zinc_vein', 'lead_vein']).toContain(k);
        }
    }
});

test('two or three a level, each 10 to 20 hexes in a row, in the rock and across the floor, no higher where it\'s a tunnel\'s, a ridge in a cavern, low at its ends; the same each time for a seed', async ({page}) => {
    test.setTimeout(90000);
    let ridges = 0, crossings = 0;
    for (const [id, seed] of [['caverns_1', 5], ['caverns_2', 3], ['obsidian_passages_1', 2], ['crystal_caverns_1', 4]]) {
        const [a, b] = await page.evaluate(([id, seed]) => new Promise(ok => hc.maps.loadMap(id, def => {
            const out = [], lay = g.layVeins;
            for (let i = 0; i < 2; i++) {
                let veins = null;
                g.layVeins = function(m) {
                    const was = new Map([...m.own(m.terrain)].map(t => [g.key(t.x, t.y), t.top ?? 0])), v = lay.call(this, m);
                    if (m.id === id) veins = v.map(({solid, cells}) => ({solid, cells:cells.map(([x, y]) => {
                        const t = g.world.terrain.get(g.key(x, y));
                        return {x, y, solid:t.solid, wall:g.isWall(x, y), up:g.isWall(x, y) ? 0 : (t.top ?? 0) - (was.get(g.key(x, y)) ?? 0)};
                    })}));
                    return v;
                };
                Object.assign(g, {mapDef:def, mapDefs:def.linked ?? {}, seed, character:null});
                g.reset();
                out.push(veins);
            }
            delete g.layVeins;
            ok(out);
        })), [id, seed]);
        expect(b).toEqual(a);
        expect(a.length).toBeGreaterThanOrEqual(1);
        expect(a.length).toBeLessThanOrEqual(3);
        for (const {solid, cells} of a) {
            expect(cells.length).toBeGreaterThanOrEqual(10);
            expect(cells.length).toBeLessThanOrEqual(20);
            cells.forEach((q, i) => {
                expect(q.solid).toBe(solid);
                expect(q.up).toBeGreaterThanOrEqual(0);
                expect(q.up).toBeLessThanOrEqual(10);
                if (i) expect(Math.max(Math.abs(q.x - cells[i - 1].x), Math.abs(q.y - cells[i - 1].y), Math.abs(q.x + q.y - cells[i - 1].x - cells[i - 1].y))).toBe(1);
                // (The end of a ridge is no more than a step up)
                if (!q.wall && (!cells[i - 1] || cells[i - 1].wall || !cells[i + 1] || cells[i + 1].wall)) expect(q.up).toBeLessThanOrEqual(4);
            });
            if (cells.some(q => q.up >= 8)) ridges++; else crossings++;
        }
    }
    expect(ridges).toBeGreaterThan(0);
    expect(crossings).toBeGreaterThan(0);
});

test('a hex of it mined with a pickaxe comes to about 25 kg of ore, 5 kg a chunk, and is plain floor then; with a sword, about half', async ({page}) => {
    const mined = tool => page.evaluate(tool => {
        let n = 0;
        for (let i = 0; i < 12; i++) {
            const at = vein(1, 0, 'lead_vein');
            for (let j = 0; j < 400 && g.isWall(...at); j++) {
                c.inventory.items = [g.makeItem(tool)];
                g.equipAll(c);
                g.turn++;
                g.strikeThing(c, g.terrainAt(...at), true);
            }
            if (g.terrainAt(...at)?.solid) return 'left ' + g.terrainAt(...at).solid;
            for (const h of [...g.world.ground.values()]) {
                n += h.inventory.items.filter(it => it.kind === 'lead_ore').reduce((a, it) => a + it.count, 0);
                g.world.ground.delete(g.key(h.x, h.y));
            }
        }
        return n / 12;
    }, tool);
    const pick = await mined('pickaxe'), sword = await mined('long_sword');
    expect(pick).toBeGreaterThan(4.3);
    expect(pick).toBeLessThan(7.5);
    expect(sword).toBeLessThan(pick * 0.75);
});

test('a ridge of it is dug down, giving ore, till it runs out a little below the floor, which is plain then', async ({page}) => {
    const r = await page.evaluate(() => {
        g.gameMap.reliefAt = () => 0; // (level ground)
        const at = vein(1, 0, 'iron_vein', 5), floor = 0, surface = g.surfaceAt(...at)?.id;
        let digs = 0;
        while (g.oreOf(g.terrainAt(...at)) && digs++ < 200) {
            c.ap = 1000;
            g.turn++;
            g.playerDig(c, ...at);
        }
        const t = g.terrainAt(...at);
        return {surface, solid:t.solid ?? null, down:floor - t.top, ore:g.groundAt(...at).inventory.items.find(i => i.kind === 'iron_ore')?.count ?? 0};
    });
    expect(r).toMatchObject({surface:'iron_vein_floor', solid:null, down:4});
    expect(r.ore).toBeGreaterThan(1);
});

test('a Skarumam gnaws at a vein with nothing loose about and none of yours to go for, not at gold\'s, nor for 150 turns after it\'s left something; its larva doesn\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, foe = (id, x, y) => {
            const e = g.addPiece('core', 'enemy', c.x + x, c.y + y, null, id);
            e.ap = 100;
            g.setUnaware([e], 'roam');
            return e;
        }, ai = g.gameMap.enemyAI;
        g.preyOf = () => [];
        const at = vein(8, 0, 'iron_vein'), e = foe('skarumam', 5, 0), hp = () => g.terrainAt(...at).hp, full = hp();
        const go = () => {e.ap = 100; return ai.graze(e);};
        for (let i = 0; i < 6 && hp() === full; i++) go();
        out.gnawed = [hp() < full, g.cellDist(e, {x:at[0], y:at[1]}), e.eaten > 0 || !!e.sated];
        e.eaten = 2999;
        e.sated = 0;
        const before = hp();
        e.ap = g.actionCost(e);
        ai.graze(e);
        out.left = [before - hp(), e.sated - g.turn, g.groundAt(e.x, e.y).inventory.items.map(i => i.kind)];
        out.sated = go();
        g.turn += 150;
        out.again = go();
        e.sated = 0;
        g.preyOf = () => [c];
        out.prey = go();
        g.preyOf = () => [];
        // (Ore lying about: the metal in it)
        const lump = g.makeItem('iron_ore', 2);
        out.ore = [g.isEaten(g.eatsOf(e), lump), g.eatenGrams(g.eatsOf(e), lump)];
        g.removePiece(e);
        const l = foe('ixskaru', 7, 0);
        out.larva = [ai.graze(l), g.isEaten(g.eatsOf(l), lump)];
        g.removePiece(l);
        vein(8, 0, 'gold_vein');
        out.gold = ai.graze(foe('skarumam', 7, 0));
        delete g.preyOf;
        return out;
    });
    expect(r).toEqual({gnawed:[true, 1, true], left:[1, 150, ['feyruda']], sated:false, again:true, prey:false, ore:[true, 5000], larva:[false, false], gold:false});
});

test('a map\'s veins that make no sense are refused', async ({page}) => {
    expect(await page.evaluate(() => {
        const warn = console.warn, said = [];
        console.warn = (...a) => said.push(a.join(' '));
        const out = [hc.parseVeins(undefined, 'm'), hc.parseVeins({count:2, kinds:{iron_vein:1}}, 'm'), hc.parseVeins({count:[1, 2], kinds:{cave_rock:1}}, 'm'),
            hc.parseVeins({count:[3, 2], kinds:{iron_vein:1}}, 'm'), hc.parseVeins({kinds:{iron_vein:1}}, 'm')];
        console.warn = warn;
        return [...out, said.length];
    })).toEqual([null, {min:2, max:2, kinds:{iron_vein:1}}, null, null, null, 3]);
});

test('the town\'s are in its mountains: 4 to 6, each coming out at their foot where you can walk to it, and as high as the mountain; mined, it\'s a tunnel you can follow in', async ({page}) => {
    test.setTimeout(90000);
    const spec = readData('gamemap/town.json5', {real:true}).veins;
    expect([spec.count, spec.in]).toEqual([[4, 6], 'mountain']);
    for (const seed of [2, 5, 8, 9]) {
        const r = await page.evaluate(seed => new Promise(ok => hc.maps.loadMap('town', def => {
            const lay = g.layVeins;
            let veins = null;
            g.layVeins = function(m) {
                const v = lay.call(this, m);
                if (m.id === 'town') veins = v;
                return v;
            };
            Object.assign(g, {mapDef:def, mapDefs:def.linked ?? {}, seed, character:null});
            g.reset();
            delete g.layVeins;
            const m = g.gameMap, near = g.distanceField([g.getPlayerCore()], 400, true), p = g.getPlayerCore(), V = hc.view, out = {};
            hc.cfg.VISION.fog = false;
            g.world.changed();
            out.n = veins.length;
            out.foot = veins.every(v => g.neighbors(...v.cells[0]).some(c => near.has(g.key(...c))));
            out.walls = veins.every(v => v.cells.length >= 10 && v.cells.length <= 20 && v.cells.every(c => g.isWall(...c) && g.terrainAt(...c).solid === v.solid));
            out.drawn = veins.every(v => v.cells.every(([x, y]) => Math.abs(V.heightOf(x, y) - m.reliefAt(x, y) / hc.TERRAIN_STEPS_PER_METER) < 0.01));
            // (Mined in from its foot, a hex at a time: from the lowest ground by it, which is
            // what it opens as low as, see Veins.footOf; the rest can be up the slope)
            const {cells} = veins[0], at = g.neighbors(...cells[0]).filter(c => near.has(g.key(...c)) && g.isOpen(...c))
                .sort((a, b) => g.standingTop(...a) - g.standingTop(...b))[0];
            g.world.board.delete(g.key(p.x, p.y));
            [p.x, p.y] = at;
            g.world.board.set(g.key(...at), p.id);
            g.piecesMoved();
            for (const q of [...g.pieces.values()]) if (q !== p) g.removePiece(q);
            p.inventory.items = [g.makeItem('pickaxe')];
            g.equipAll(p);
            out.steps = [];
            for (const c of cells.slice(0, 3)) {
                const t = g.terrainAt(...c), was = g.standingTop(p.x, p.y);
                p.ap = 1000;
                out.steps.push([g.meleeReaches(p, p.x, p.y, t, ...c)]);
                for (let i = 0; i < 600 && g.isWall(...c); i++) {
                    g.turn++;
                    g.strikeThing(p, g.terrainAt(...c), true);
                }
                out.steps.at(-1).push(g.isOpen(...c), !g.oreOf(g.terrainAt(...c)), Math.abs(g.standingTop(...c) - was) <= g.stepHeightOf(p) * hc.TERRAIN_STEPS_PER_METER + 1);
                g.world.board.delete(g.key(p.x, p.y));
                [p.x, p.y] = c;
                g.world.board.set(g.key(...c), p.id);
                g.piecesMoved();
            }
            ok(out);
        })), seed);
        expect(r.n).toBeGreaterThanOrEqual(4);
        expect(r.n).toBeLessThanOrEqual(6);
        expect(r).toMatchObject({foot:true, walls:true, drawn:true, steps:[[true, true, true, true], [true, true, true, true], [true, true, true, true]]});
    }
});

test('a saved game from before a map had veins, or its light, gets them, laid once, as it\'s loaded; those it had stay', async ({page}) => {
    test.setTimeout(90000);
    const r = await page.evaluate(() => new Promise(ok => hc.maps.loadMap('town', def => {
        const {linked} = def, old = {...def, veins:null, daylight:false, tint:[1, 1, 1]}, ores = () => [...g.gameMap.own(g.world.terrain)].filter(t => g.oreOf(t)).length,
            files = {...linked, town:def}, out = {};
        Object.assign(g, {mapDef:old, mapDefs:Object.fromEntries(Object.entries(linked).map(([id, d]) => [id, {...d, tint:undefined}])), seed:4, character:null});
        g.reset();
        const load = () => g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        load();
        out.before = [ores(), g.gameMap.daylight];
        g.freshenMaps(files);
        out.after = [ores() >= 40, g.gameMap.daylight, g.mapDefs.ice_caverns_1.tint.length];
        const n = ores();
        load();
        g.freshenMaps(files);
        out.again = [ores() === n, g.gameMap.daylight];
        ok(out);
    })));
    expect(r).toEqual({before:[0, false], after:[true, true, 3], again:[true, true]});
});
