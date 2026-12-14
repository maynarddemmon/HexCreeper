import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain} from './helpers.mjs';

// Pools in basins, wading and immersion (stage 4c, patch 2: see
// claude/terrain-stage4c-running-water.md; js/hc/model/Liquids.js, In liquid;
// CavernsCells.basinTop). Your core alone on a cleared board (see clearBoard), its
// max HP 1000, not bleeding (so nothing joins the liquid it's in).

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        g.fixMaxHp(c, 1000);
        Object.assign(g.gameMap.rules, {apPool:'10', wadeCost:'1 + depth', bloodLoss:'0'});
        c.ap = g.apMax(c);
    });
});

// (Piece p's wounds, plain: [type, amount])
const WOUNDS = 'p => p.wounds.map(w => [w.type, w.amount])';

test('a pool in the caverns lies in a basin, level with the lowest ground round it, shallower toward its edge, and flows: it\'s settled when the map\'s made, and stays; mud is still', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        g.mapDef = {...g.mapDef, tileGenerator:{type:'caverns', attrs:{
            maxSize:3000, reliefHeight:2, reliefRoughness:0.3, surfaceFrequency:15,
            surfaceTable:{pool:2, mud:1}, holeTable:{pit:1}
        }}};
        g.seed = 7;
        g.reset();
        const T = g.gameMap.tileGenerator, pools = [], mud = [];
        for (const [k, t] of g.gameMap.terrain) {
            const [x, y] = hc.keyCell(k), s = g.surfaceAt(x, y)?.id, patch = T.patchAt(x, y);
            // (A pool's patch: a Pool where it's deep, shallower toward its edge)
            if (patch && T.basinTop(patch) !== null && (g.liquidOn(x, y)?.mm ?? 0) > 0 && !g.isWallRecord(t) && !g.isHoleRecord(t)) {
                pools.push({x, y, t, patch});
            }
            if (s === 'mud') mud.push(t);
        }
        // (Its liquid's level, mm over the map's base: its floor and how deep the water is)
        const level = ({x, y}) => (g.terrainAt(x, y).top ?? 0) * 100 + (g.liquidOn(x, y)?.mm ?? 0),
            before = pools.map(level);
        for (let i = 0; i < 20; i++) g.flowStep([g.gameMap]);
        const after = pools.map(level);
        return {
            pools:pools.length > 10,
            // (Its floor 4 steps down at the most, less toward its edge, at least a step)
            carved:pools.every(({x, y, t, patch}) => (t.top ?? 0) === T.basinTop(patch) + 4 - T.patchPoolDepth(x, y, patch)),
            graded:pools.some(({x, y, patch}) => T.patchPoolDepth(x, y, patch) < 4) &&
                pools.some(({x, y, patch}) => T.patchPoolDepth(x, y, patch) === 4) &&
                pools.every(({x, y, patch}) => T.patchPoolDepth(x, y, patch) >= 1),
            // (Its level at or below the lowest ground round it: lower, with a lower pool
            // touching it)
            atRim:pools.every(({patch}) => T.basinTop(patch) + 4 <= Math.min(...hc.hex.disk(patch.x, patch.y, patch.radius + 1)
                .map(c => T.reliefAt(c.x, c.y)))),
            flows:pools.every(({t}) => !t.still), still:mud.every(t => t.still) && mud.length > 0,
            // (Settled: what runs has run, only what dries goes, a little)
            stays:after.every((v, i) => Math.abs(v - before[i]) < 1)
        };
    });
    expect(r).toEqual({pools:true, carved:true, graded:true, atRim:true, flows:true, still:true, stays:true});
});

test('wading: a step into liquid costs wadeCost times as much, of its depth as a share of the piece\'s height', async ({page}) => {
    await putTerrain(page, 1, 0, 'ground', 'pool');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), action = g.actionCost(c),
            cost = (x, y) => g.moveCost(c, {moves:[[c.id, x, y]]});
        return [g.liquidShare(1, 0, g.heightOf(c)), cost(1, 0) / action, cost(-1, 0) / action, g.wadeFactor(-1, 0)];
    });
    // (A pool's 400 mm on a 1.7 m human; times the pinned pool's own moveCost, 2)
    expect(r[0]).toBeCloseTo(0.4 / 1.7, 5);
    expect(r[1]).toBeCloseTo(2 * (1 + 0.4 / 1.7), 1);
    expect(r.slice(2)).toEqual([1, 1]);
});

test('immersion: lava does 1d10 fire for each tenth of the piece\'s height it\'s in, a part of one as much of a roll, on a step in and each turn\'s end; less resistance; immune, nothing', async ({page}) => {
    await putTerrain(page, 1, 0, 'ground', 'lava_pool');
    await putTerrain(page, 0, 1, 'ground', 'acid_pool');
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.rollRange = (min, max) => max;    // (every die its most)
        out.push(g.isHarm(1, 0), g.isHarm(0, 1), g.isHarm(-1, 0), hc.items.get('lava').immersion);
        // A step in: 1 m of lava on a 1.7 m human, 5.88 tenths: 5.88 times 10
        g.playerAct(c, 1, 0);
        out.push([c.x, c.y], wounds(c));
        // The turn's end: again, less its resistance (10), adding to the burn (fire aggregates)
        hc.species.get('human').resistance = {fire:10};
        g.tickBodies();
        out.push(wounds(c));
        hc.species.get('human').resistance = null;
        hc.species.get('human').immunities = {fire:100};
        g.tickBodies();
        out.push(wounds(c));
        hc.species.get('human').immunities = null;
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        true, true, false, {fire:[1, 10]},
        [1, 0], [['fire', 58.82]],
        [['fire', 107.64]],
        [['fire', 107.64]]
    ]);
});

test('acid, and a mix: each fluid that hurts does its share; shallow, as much less (Maynard, 12-12)', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.rollRange = (min, max) => max;
        // 0.3 m of acid (half acid powder, its immersion 2-8, for its half: Maynard, 12-13):
        // 1.76 tenths, 1.76 times 4
        g.gameMap.terrain.set(g.key(c.x, c.y), g.makeTerrain(c.x, c.y, {mix:{water:150000, acid_powder:150000}}));
        g.immerse(c);
        out.push(wounds(c));
        // 10 mm, half acid and half water (a quarter acid powder): 0.06 of a tenth, half of
        // that of 4
        g.gameMap.terrain.set(g.key(c.x, c.y), g.makeTerrain(c.x, c.y, {mix:{acid_powder:2500, water:7500}}));
        g.immerse(c);
        out.push(wounds(c));
        return out;
    }, WOUNDS);
    // (Each adding to the burn: acid aggregates, see the damage types)
    expect(r).toEqual([[['acid', 7.06]], [['acid', 7.18]]]);
});

test('a harm less than the minHarm rule (0.1 HP) does nothing, shown or logged: a trace of acid in a pool (Maynard, 12-12)', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [], seen = [];
        g.rollRange = (min, max) => max;
        g.fx = (x, y, text) => seen.push(text);
        g.logCombat = e => seen.push(e.kind);
        out.push(g.gameMap.rules.minHarm);
        // 170 mm, a tenth of the core (one roll): 1% acid (0.5% acid powder), 0.04, nothing;
        // 3%, 0.12, a wound
        g.gameMap.terrain.set(g.key(c.x, c.y), g.makeTerrain(c.x, c.y, {mix:{acid_powder:850, water:169150}}));
        out.push(g.immerse(c), wounds(c), [...seen]);
        g.gameMap.terrain.set(g.key(c.x, c.y), g.makeTerrain(c.x, c.y, {mix:{acid_powder:2550, water:167450}}));
        out.push(Math.round(100 * g.immerse(c)) / 100, wounds(c).map(([t, n]) => [t, Math.round(100 * n) / 100]));
        // So for anything that hurts (see Harms.harmParts), a gas, food: not for the rule at 0
        out.push(g.harmParts(c, {fire:0.05}), g.harmParts(c, {fire:0.1}).total);
        g.gameMap.rules.minHarm = 0;
        out.push(g.harmParts(c, {fire:0.05}).total);
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        0.1,
        0, [], [],
        0.12, [['acid', 0.12]],
        {parts:[], total:0, slight:true, shrugged:[]}, 0.1,
        0.05
    ]);
});
