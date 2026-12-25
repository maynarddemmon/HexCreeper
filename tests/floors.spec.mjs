import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, cellOnPage, setComponentAttrs} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

// Mud costs 2 here, whatever init.json5 says.
const mudCosts2 = page => page.evaluate(() => {
    hc.surfaces.get('mud').moveCost = 2;
});

// Open ground with the surface subtype on it at the cells given, [[x, y], ...]
const putFloors = (page, subtype, cells) => page.evaluate(([subtype, cells]) => {
    const g = hc.app.game;
    for (const [x, y] of cells) g.gameMap.terrain.set(g.key(x, y), g.makeGround(x, y, subtype));
}, [subtype, cells]);

test('surfaces come from init.json5, with a moveCost, in the order their whens are tried; bad ones are refused', async ({page}) => {
    const errors = [];
    page.on('console', m => {if (m.type() === 'error') errors.push(m.text());});
    expect(await page.evaluate(() => hc.surfaces.list().map(f => [f.id, f.moveCost, !!f.when]))).toEqual([
        ['lava_pool', 2, true], ['vitriol_pool', 2, true], ['acid_pool', 2, true], ['tar_pool', 3, true], ['oil_pool', 2, true], ['blood_pool', 2, true], ['slime_pool', 2, true], ['brine_pool', 2, true],
        ['brackish_pool', 2, true], ['pool', 2, true], ['stream', 1.5, true], ['stream_frozen', 1.5, true], ['ice', 1.5, true],
        ['mud', 1.75, true], ['broken_obsidian', 1, true], ['sand_drift', 1.5, true], ['loose_stone', 1.5, true], ['frozen_floor', 1, true], ['ichor_puddle', 1, true],
        ['bloodstain', 1, true], ['dried_blood', 1, true], ['salt_crust', 1, true], ['acid_crust', 1, true],
        ['vinegar_crust', 1, true], ['ashen_floor', 1, true], ['dusty_floor', 1, true], ['wet_floor', 1, true], ['stone_floor', 1, true], ['cave_floor', 1, true],
        ['basalt_floor', 1, true], ['scoria_floor', 1, true], ['eolian_floor', 1, true], ['scoured_floor', 1, true], ['geode_floor', 1, true], ['obsidian_floor', 1, true], ['dirt_floor', 1, true], ['dirt_path', 0.75, true], ['marble_floor', 1, true], ['blue_marble_floor', 1, true], ['black_marble_floor', 1, true], ['violet_marble_floor', 1, true], ['gold_marble_floor', 1, true],
        ['pit', 1, false], ['chasm', 1, false], ['glass_chasm', 1, false], ['wind_chasm', 1, false], ['sinkhole', 1, false]
    ]);
    expect(await page.evaluate(() => {
        hc.surfaces.define({ok:{name:'Ok'}, free:{name:'Free', moveCost:0}, odd:{name:'Odd', moveCost:'lots'}});
        const out = hc.surfaces.list().map(f => [f.id, f.moveCost]);
        return new Promise(done => hc.maps.loadIndex(data => {
            hc.surfaces.define(data.surfaces);
            done(out);
        }));
    })).toEqual([['ok', 1]]);
    expect(errors.filter(e => /^Bad surface/.test(e)).sort()).toEqual([
        'Bad surface free: moveCost: should be a number, at least 0.1 (it\'s 0)',
        'Bad surface odd: moveCost: should be a number, at least 0.1 (it\'s "lots")'
    ]);
});

test('a floor blocks neither sight nor movement, and a fixture can sit on it', async ({page}) => {
    await putFloors(page, 'mud', [[1, 0]]);
    await putFixture(page, 1, 0, 'harm', {pool:1});
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), hp = g.hpOf(c);
        return [g.isOpen(1, 0), g.seeThrough(1, 0), g.playerAct(c, 1, 0), c.x, hp - g.hpOf(c)];
    })).toEqual([true, 1, true, 1, 1]);
});

test('a step onto dear going costs its moveCost times an action; a group pays for its dearest cell', async ({page}) => {
    await mudCosts2(page);
    await putFloors(page, 'mud', [[1, 0], [1, -1]]);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.apPool = '4';
        g.setGold(100);
        g.keepsTurn = () => true;   // (So the turn doesn't end once no piece has the points)
        c.ap = 400;
        g.playerAct(c, 1, 0);                    // onto mud: 2
        out.push(c.ap);
        g.playerAct(c, 2, 0);                    // onto plain floor: 1
        out.push(c.ap);
        // Back, with a piece below it that lands on mud: the group pays 2.
        g.playerPlace(3, 0, c);
        g.pieceAt(3, 0).ap = 0;
        c.ap = 400;
        g.playerAct(c, 1, 0);                    // the core onto mud, its child onto (2, 0)
        out.push(c.ap, g.pieceAt(2, 0) ? 'moved' : 'not');
        g.playerAct(c, 0, 0);                    // the core onto plain floor, the child onto mud
        out.push(c.ap);
        return out;
    })).toEqual([200, 100, 200, 'moved', 0]);
});

test('dear going never costs more than a piece\'s whole pool, but needs all of it', async ({page}) => {
    await mudCosts2(page);
    await putFloors(page, 'mud', [[1, 0]]);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.apPool = '1.5';
        g.gameMap.rules.apRecovery = '0';   // (so the turn ending, once it's spent, gives nothing back)
        c.ap = 140;
        out.push(g.findMove(c, 1, 0), g.moveCost(c, g.findMove(c, 1, 0, 'fixed', false)));
        c.ap = 150;
        out.push(g.playerAct(c, 1, 0), c.ap);
        return out;
    })).toEqual([null, 150, true, 0]);
});

test('enemies count dear going on their way to you', async ({page}) => {
    await mudCosts2(page);
    // A corridor along y = 0, walled in, with mud at (1, 0)
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        for (const {x, y} of hc.hex.disk(0, 0, 4)) {
            if (y !== 0) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'stone_wall'));
        }
        g.gameMap.terrain.set(hc.cellKey(1, 0), g.makeGround(1, 0, 'mud'));
        const field = g.distanceField(g.piecesOf('player'));
        // (1, 0) steps onto your core's plain cell: 1; (2, 0) onto the mud first: 2 more.
        return [field.get(hc.cellKey(1, 0)), field.get(hc.cellKey(2, 0)), field.get(hc.cellKey(3, 0))];
    })).toEqual([1, 3, 4]);
});

test('Go to goes round dear going when that\'s cheaper', async ({page}) => {
    await mudCosts2(page);
    await putFloors(page, 'mud', [[1, 0], [2, 0], [3, 0]]);
    const route = await page.evaluate(() => {
        hc.cfg.VISION.fog = false;
        return hc.app.game.routeTo(hc.app.game.getPlayerCore(), 4, 0);
    });
    expect(route.at(-1)).toEqual([4, 0]);
    expect(route.some(([x, y]) => y === 0 && x >= 1 && x <= 3)).toBe(false);
});

test('pointing at a floor says what it is, what a step onto it costs and what lies on it', async ({page}) => {
    await mudCosts2(page);
    await putFloors(page, 'mud', [[2, 0]]);
    await page.evaluate(() => {
        hc.app.centerOn(false);
        hc.view.draw();
    });
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    await expect(page.getByText(
        'Mud (a step onto it costs ×2)\n8 mm of water, 4 cm of dirt\n' +
        'accuracy −3, defense −3, no jumping from it\nThick mud that sucks at your feet.'
    )).toBeVisible();
});

test('what lies on a cell is told by depth: its fluids as the liquid they make, then the rest', async ({page}) => {
    await putFloors(page, 'pool', [[2, 0]]);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{blood:300, water:60, gravel:2000}}));
        g.gameMap.terrain.set(g.key(3, 0), g.makeTerrain(3, 0, {mix:hc.surfaceMix('brine_pool')}));
        hc.app.centerOn(false);
        hc.view.draw();
    });
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    await expect(page.getByText(
        'Pool (a step onto it costs ×2)\n40 cm of water\n' +
        'accuracy −8, defense −8, no jumping from it\nA pool of water.'
    )).toBeVisible();
    // (Blood and water have no name but the catch-all's ("mystery liquid"): each, the most first;
    // salt water has one)
    await page.mouse.move(...await cellOnPage(page, 1, 0));
    await expect(page.getByText(
        'Bloodstain\n0.3 mm of blood, 0.06 mm of water, 2 mm of gravel\nBlood spilled on the ground.'
    )).toBeVisible();
    await page.mouse.move(...await cellOnPage(page, 3, 0));
    await expect(page.getByText(/^Brine pool \(a step onto it costs ×2\)\n40 cm of salt water\n/)).toBeVisible();
    expect(await page.evaluate(() => {
        hc.cfg.UNITS = 'imperial';
        const out = [8, 400, 0.36].map(hc.formatDepth);
        hc.cfg.UNITS = 'metric';
        return [...out, ...[8, 400, 0.36, 10].map(hc.formatDepth)];
    })).toEqual(['0.32 in', '15.7 in', '0.01 in', '8 mm', '40 cm', '0.36 mm', '1 cm']);
});

test('a cell with no record is the map\'s plain ground: its base solid with its base mix on it, and costs what it does', async ({page}) => {
    await mudCosts2(page);
    const plain = () => page.evaluate(() => [hc.app.game.baseSurface().id, hc.app.game.moveCostAt(5, 5)]);
    expect(await plain()).toEqual(['stone_floor', 1]);
    await setComponentAttrs(page, {tile:{baseMix:'mud'}});
    await page.evaluate(() => hc.app.game.reset());
    await mudCosts2(page);
    expect(await plain()).toEqual(['mud', 2]);
    await setComponentAttrs(page, {tile:{baseSolid:'earth', baseMix:''}});
    await page.evaluate(() => hc.app.game.reset());
    expect(await plain()).toEqual(['dirt_floor', 1]);
    await setComponentAttrs(page, {tile:{baseSolid:'cave_rock', baseMix:'frost'}});
    await page.evaluate(() => hc.app.game.reset());
    expect(await plain()).toEqual(['frozen_floor', 1]);
});

test('open ground\'s surface is the first whose when holds for what lies on it and what it\'s on', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, mm = n => n * hc.TERRAIN_CELL_AREA * 1000,
            put = (x, y, fields) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, fields));
        put(1, 0, {solid:'earth', mix:{water:mm(6)}});           // water on dirt
        put(2, 0, {mix:{dirt:mm(40), water:mm(6)}});              // dirt and water, on the stone
        put(3, 0, {mix:{water:mm(6)}});                           // a puddle on stone: wet floor
        put(4, 0, {mix:{gravel:mm(30)}});
        put(5, 0, {mix:{ice:mm(2)}});
        put(6, 0, {mix:{ice:mm(2), gravel:mm(30)}});              // gravel on frost: loose stone comes first
        put(7, 0, {solid:'glass_wall'});                          // bare glass, which none is for: as plain ground
        put(8, 0, {mix:hc.surfaceMix('brine_pool')});             // a mix of a liquid mix: its fluids
        const brine = hc.surfaceMix('brine_pool');
        return [[1, 2, 3, 4, 5, 6, 7, 8].map(x => g.surfaceAt(x, 0)?.id), Object.keys(brine).sort(),
            Math.round(brine.salt_granules / (brine.water + brine.salt_granules) * 1000)];
    })).toEqual([['mud', 'mud', 'wet_floor', 'loose_stone', 'frozen_floor', 'loose_stone', 'stone_floor', 'brine_pool'],
        ['salt_granules', 'water'], 35]);
});

test('a surface whose when doesn\'t make sense is left out, as is a surface mix of what there isn\'t', async ({page}) => {
    expect(await page.evaluate(() => {
        hc.surfaces.define({ok:{name:'Ok', when:'water > 1'}, bad:{name:'Bad', when:'mystery > 1'}, hole:{name:'Hole'}});
        const problems = hc.defineSurfaceMixes({surfaceMixes:{fine:{water:5}, odd:{cheese:1}}});
        return [hc.surfaces.list().map(s => s.id), problems.length, hc.surfaceMix('fine'), hc.surfaceMix('odd')];
    })).toEqual([['ok', 'hole'], 2, {water:5000}, null]);
});

test('the proximity generator puts a clump of a surface in each quadrant, which walls and holes may land on', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, T = g.gameMap.tileGenerator.attrs, out = [];
        Object.assign(T, {wallChance:0, surfaceMin:6, surfaceMax:6, surfaceType:'ice', solidMin:0, solidMax:0, holeMin:0, holeMax:0});
        const make = () => {
            g.gameMap.terrain.clear();
            g.gameMap.fixtures.clear();
            g.gameMap.tileGenerator.borders.clear();
            g.gameMap.tileGenerator.terrainQuads.delete('0,0');
            g.gameMap.tileGenerator.generateTerrain(0, 0);
            return [...g.gameMap.terrain.values()];
        };
        const surfaces = make();
        out.push(surfaces.length, surfaces.every(t => g.surfaceOf(t)?.id === 'ice'));
        // Walls over all of it: on the surfaces too.
        T.solidMin = T.solidMax = 1000;
        out.push(make().filter(t => g.isGroundRecord(t)).length);
        return out;
    })).toEqual([6, true, 0]);
});

test('the caverns generator puts patches of a surface on open cells, from its surfaceTable, under heals and the like', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        g.mapDef = {...g.mapDef, tileGenerator:{type:'caverns', attrs:{surfaceFrequency:40, surfaceTable:{mud:1}, healFrequency:60}}};
        g.seed = 3;
        g.reset();
        for (const b of hc.hex.disk(0, 0, 3)) g.gameMap.tileGenerator.makeBlock(b.x, b.y);
        const surfaces = [...g.gameMap.terrain.values()].filter(t => g.isGroundRecord(t)),
            under = f => g.gameMap.terrain.get(g.key(f.x, f.y));
        return {
            base:g.baseSurface().id,
            some:surfaces.length > 20,
            kinds:[...new Set(surfaces.map(t => g.surfaceOf(t).id))],
            onFloors:[...g.gameMap.fixtures.values()].some(f => under(f) && g.isGroundRecord(under(f))),
            // (On open ground: what's under it, since a fixture may be in the way itself.)
            fixturesOpen:[...g.gameMap.fixtures.values()].every(f => !under(f) || g.isGroundRecord(under(f)))
        };
    });
    expect(r).toEqual({base:'cave_floor', some:true, kinds:['mud'], onFloors:true, fixturesOpen:true});
});

test('pointing at plain ground says what the map\'s base surface is, with no cost when it\'s 1', async ({page}) => {
    await putFixture(page, 2, 0, 'harm', {pool:1});
    await page.evaluate(() => {
        hc.app.centerOn(false);
        hc.view.draw();
    });
    await page.mouse.move(...await cellOnPage(page, 0, -2));
    await expect(page.getByText('Stone floor\nPlain stone.', {exact:true})).toBeVisible();
    // After a fixture on it
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    await expect(page.getByText('Harm\nHurts whatever piece of yours steps on it.\nStone floor', {exact:true}))
        .toBeVisible();
});
