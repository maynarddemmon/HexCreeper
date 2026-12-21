import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
});

test('an expr attr is a formula of its variables, checked when it\'s given', async ({page}) => {
    const r = await page.evaluate(() => {
        const {expr, normalize, evaluate, formulaProblem} = hc.attrs,
            names = ['rank', 'size'],
            def = expr('e', '1', names);
        return {
            values:['rank * 2 + size / 10', '-2 ^ 2', '2 ^ 3 ^ 2', 'max(rank, 3) - floor(size / 7)', '(rank + 1) % 3',
                // Math functions, with Math. or without
                'Math.max(10, 150 - size)', 'Math.min(rank, 2) + pow(2, 3)', 'sign(-size) * Math.hypot(3, rank)',
                // Comparisons, logic and c ? a : b: 1 or 0, looser than arithmetic
                'rank < 5', 'rank + 1 >= 5 == 1', 'rank == 4 && size != 30', 'rank > 9 || !0', '!rank + 2',
                'rank > 3 ? size : 0', 'rank > 9 ? 1 : rank > 3 ? 2 : 3', 'max(rank < 5 ? 7 : 0, 1) * 2', 'rank ? 1 : 0']
                .map(f => evaluate(f, names, {rank:4, size:30})),
            ok:['rank +', 'rank * pieces', 'sqr(rank)', '3 3', 'rank)', 'Math.random()', 'random()', 'Math.PI', 'Math.max', 'Math(rank)',
                'rank ? 1', 'rank ? 1 : ', 'rank < < 2', 'rank = 2', 'rank & size'].map(f => normalize(def, f)),
            // A true or false variable counts as 1 or 0.
            flags:['open ? 1 : 0', '!open', 'open + 1'].map(f => evaluate(f, ['open'], {open:true})),
            problems:['rank * pieces', 'sqr(rank)', 'Math.random()', 'Math.sqr(rank)'].map(f => formulaProblem(f, names))
        };
    });
    expect(r).toEqual({
        values:[11, -4, 512, 0, 2, 120, 10, -5, 1, 1, 0, 1, 2, 30, 2, 14, 1],
        ok:Array(15).fill(undefined),
        flags:[1, 0, 2],
        problems:['no variable pieces', 'no function sqr', 'no function Math.random', 'no function Math.sqr']
    });
});

test('the game\'s curves: hc.logistic and hc.approach, which formulas call by name (not after Math.)', async ({page}) => {
    const r = await page.evaluate(() => {
        const {evaluate, formulaProblem} = hc.attrs,
            round = v => Math.round(v * 1000) / 1000;
        return {
            // The S-curve: 0.5 at 0, the same below as above, the other way
            logistic:[0, 9, 25, 42, -9].map(x => round(hc.logistic(x, 0.07))),
            unit:round(hc.logistic(1)),
            // As the hit chance was: 100 / (1 + e^(-0.07 * diff))
            hit:[-30, -2, 0, 9, 60].map(d => round(evaluate('100 * logistic(accuracy - defense, 0.07)',
                ['accuracy', 'defense'], {accuracy:20 + d, defense:20}) - 100 / (1 + Math.exp(-0.07 * d)))),
            // Toward the limit, never past it; t 0 stays; t below 0 goes away from it
            approach:[[0, 100, 1], [50, 100, 2], [0, 100, 0], [90, 100, 50], [50, 100, -1], [100, 0, 1]]
                .map(([v, limit, t]) => round(hc.approach(v, limit, t))),
            formula:round(evaluate('approach(rank, 10, size)', ['rank', 'size'], {rank:4, size:1})),
            problems:['Math.logistic(1)', 'Math.approach(1, 2, 3)', 'logistic(1)'].map(f => formulaProblem(f, ['x']))
        };
    });
    expect(r).toEqual({
        logistic:[0.5, 0.652, 0.852, 0.95, 0.348],
        unit:0.731,
        hit:[0, 0, 0, 0, 0],
        approach:[63.212, 93.233, 0, 100, -35.914, 36.788],
        formula:7.793,
        problems:['no function Math.logistic', 'no function Math.approach', '']
    });
});

test('a tiers attr picks from the tier a number is in, the highest above them all, none below', async ({page}) => {
    const r = await page.evaluate(() => {
        const {tiers, normalize, pickTier} = hc.attrs,
            def = tiers('t', [], () => [{value:'a'}, {value:'b'}, {value:'c'}]),
            t = normalize(def, [{min:2, max:4, table:{a:1}}, {min:5, max:8, table:{b:1}}, {min:10, max:12, table:{c:1}}]),
            rng = () => 0.5;
        return {
            picks:[1, 2, 4, 6, 9, 11, 50].map(n => pickTier(t, n, rng) ?? null),
            bad:[[{min:3, max:1, table:{a:1}}], [{min:0, table:{d:1}}], [], [{max:3, table:{a:1}}]].map(v => normalize(def, v) ?? null)
        };
    });
    expect(r).toEqual({picks:[null, 'a', 'a', 'b', null, 'c', 'c'], bad:[null, null, null, null]});
});

// The caverns map, with the spawn chances given, and a cavern and a tunnel (not where you
// start) near the start: {cavern, tunnel}, each a cell of it.
const caverns = (page, attrs) => page.evaluate(attrs => new Promise(done => hc.maps.loadMap('caverns_1', m => {
    const g = hc.app.game;
    hc.cfg.ANIM.on = false;
    m.spawnGenerator.attrs = {...m.spawnGenerator.attrs, ...attrs};
    g.mapDef = m;
    g.seed = 7;
    g.reset();
    const tg = g.gameMap.tileGenerator, found = {},
        cells = hc.hex.disk(0, 0, 40).sort((a, b) => hc.hexDist(a, {x:0, y:0}) - hc.hexDist(b, {x:0, y:0}));
    for (const {x, y} of cells) {
        if (found.cavern && found.tunnel) break;
        const region = tg.regionAt(x, y);
        if (region && !region.start && !found[region.kind]) found[region.kind] = [x, y];
    }
    done(found);
})), attrs);

// Puts your core on cell (x, y), as if it had moved there.
const moveCore = (page, x, y) => page.evaluate(([x, y]) => {
    const g = hc.app.game, c = g.getPlayerCore();
    g.gameMap.board.delete(g.key(c.x, c.y));
    c.x = x;
    c.y = y;
    g.gameMap.board.set(g.key(x, y), c.id);
    g.piecesMoved();
    return g.piecesOf('enemy').map(e => [e.enemyId, e.band]);
}, [x, y]);

test('the caverns map knows which cavern or tunnel a cell is in', async ({page}) => {
    const found = await caverns(page, {});
    expect(Object.keys(found).sort()).toEqual(['cavern', 'tunnel']);
    expect(await page.evaluate(() => {
        const r = hc.app.game.gameMap.tileGenerator.regionAt(0, 0);
        return [r.kind, r.start, r.size === r.cells.size, r.size > 10];
    })).toEqual(['cavern', true, true, true]);
});

test('going into a cavern or tunnel for the first time may spawn a band, by the chances', async ({page}) => {
    // Always in caverns, never in tunnels; a spawn makes caverns never again.
    const found = await caverns(page, {cavernSpawnChance:100, tunnelSpawnChance:0, cavernSpawnChanceModifierOnSuccess:-100,
        tunnelSpawnChanceModifierOnFailure:5, challengeTable:[{min:0, table:{goblin_trio:1}}]});
    expect(await moveCore(page, ...found.tunnel)).toEqual([]);
    const spawned = await moveCore(page, ...found.cavern);
    expect(spawned.length).toBe(3);
    expect(new Set(spawned.map(([, band]) => band)).size).toBe(1); // a trio, one band
    const r = await page.evaluate(found => {
        const g = hc.app.game, s = g.gameMap.spawnGenerator, sight = g.cellsInSight(),
            region = g.gameMap.tileGenerator.regionAt(...found),
            enemies = g.piecesOf('enemy'),
            copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return {
            inside:enemies.every(e => region.cells.has(e.x + ',' + e.y)),
            unseen:!sight || enemies.every(e => !sight.has(g.key(e.x, e.y))),
            chance:{...s.chance},
            saved:[copy.gameMap.spawnGenerator.chance.cavern, copy.gameMap.spawnGenerator.entered.has(region.id)]
        };
    }, found.cavern);
    expect(r).toEqual({inside:true, unseen:true, chance:{cavern:0, tunnel:5}, saved:[0, true]});
    // Back in, nothing more: it's been entered.
    await moveCore(page, 0, 0);
    expect((await moveCore(page, ...found.cavern)).length).toBe(3);
});

test('the challenge comes from the enemyChallenge formula', async ({page}) => {
    // A challenge of 0 is below every tier: nothing spawns, and the chance goes up.
    const found = await caverns(page, {cavernSpawnChance:100, cavernSpawnChanceModifierOnFailure:-30, enemyChallenge:'level - 1',
        challengeTable:[{min:1, table:{goblin:1}}]});
    expect(await moveCore(page, ...found.cavern)).toEqual([]);
    expect(await page.evaluate(() => hc.app.game.gameMap.spawnGenerator.chance.cavern)).toBe(70);
});

test('a cell is always in the same cavern or tunnel (so going back in spawns nothing)', async ({page}) => {
    await caverns(page, {});
    const r = await page.evaluate(() => {
        const tg = hc.app.game.gameMap.tileGenerator, seen = new Map();
        let mismatches = 0, overlaps = 0;
        for (const {x, y} of hc.hex.disk(0, 0, 50)) {
            const region = tg.regionAt(x, y);
            if (!region || seen.has(region.id)) continue;
            seen.set(region.id, region);
            for (const k of region.cells) {
                if (tg.regionAt(...k.split(',').map(Number))?.id !== region.id) mismatches++;
            }
        }
        // (There are cells in more than one, where tunnels meet or run into caverns.)
        for (const {x, y} of hc.hex.disk(0, 0, 50)) {
            if (tg.regionsAround(x, y).filter(r => r.cells.has(x + ',' + y)).length > 1) overlaps++;
        }
        return {regions:seen.size, mismatches, overlaps:overlaps > 0};
    });
    expect(r.regions).toBeGreaterThan(5);
    expect(r).toMatchObject({mismatches:0, overlaps:true});
});
