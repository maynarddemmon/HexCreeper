import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, cellOnPage, setComponentAttrs, readData} from './helpers.mjs';

/*  Heights (terrain stage 3): open ground's top is where a piece stands, a step's cost is
    its cell's times its climb, a jump lands no more than a step higher or lower, the
    enemies and Go to count climbs, standing higher helps an attack, and the board and the
    pointer show it (3a); and the tile generators raise and lower open ground (3b: relief).
    See js/hc/model/Terrain.js: Heights. */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

// Open ground at (x, y), its top so many steps (a tenth of a meter) from the map's base
const putTops = (page, tops) => page.evaluate(tops => {
    const g = hc.app.game;
    for (const [x, y, top] of tops) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top}));
}, tops);

test('a step costs its cell\'s moveCost times its climb: 1 more a meter up, half that down', async ({page}) => {
    await putTops(page, [[1, 0, 3], [2, 0, 23], [1, -1, 3]]);
    await putTerrain(page, 0, 1, 'wall', 'stone_wall');
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return [g.standingTop(1, 0), g.standingTop(0, 1), g.riseOf(0, 0, 1, 0), g.stepCost(0, 0, 1, 0),
            g.stepCost(1, 0, 0, 0), g.stepCost(1, 0, 2, 0), g.stepCost(2, 0, 1, 0), g.stepCost(1, 0, 1, -1),
            g.isClimb(0.5), g.isClimb(0.6), g.isClimb(-2)];
    })).toEqual([3, 0, 0.3, 1.3, 1.15, 3, 2, 1, false, true, true]);
});

test('your pieces\' steps cost their climbs, and a group pays for its dearest step', async ({page}) => {
    await putTops(page, [[1, 0, 5]]);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.apPool = '4';
        g.setGold(100);
        c.ap = 400;
        g.playerAct(c, 1, 0);                    // half a meter up: 1.5
        out.push(c.ap);
        g.playerAct(c, 2, 0);                    // and down: 1.25
        out.push(c.ap);
        // Back, with a piece below it that steps along the flat: the group pays 1.5.
        g.playerPlace(3, 0, c);
        g.pieceAt(3, 0).ap = 0;
        c.ap = 400;
        g.playerAct(c, 1, 0);
        out.push(c.ap, g.pieceAt(2, 0) ? 'moved' : 'not');
        // The core down off it (1.25), its child up onto it (1.5)
        g.playerAct(c, 0, 0);
        out.push(c.ap);
        // (Where each steps from can be given: the enemies' planning, from where they'd be)
        out.push(g.moveCost(c, {moves:[[c.id, 2, 0]]}), g.moveCost(c, {moves:[[c.id, 2, 0]]}, () => [1, 0]));
        return out;
    })).toEqual([250, 125, 250, 'moved', 100, 100, 125]);
});

test('a jump lands no more than half a meter higher or lower than where it starts', async ({page}) => {
    await putTerrain(page, 1, 0, 'hole', 'pit');
    const jumps = tops => page.evaluate(tops => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const [x, y, top] of tops) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top}));
        c.ap = g.apMax(c);
        return g.jumpTargets(c).some(q => q.x === 2 && q.y === 0);
    }, tops);
    expect([await jumps([[2, 0, 5]]), await jumps([[2, 0, 6]]), await jumps([[2, 0, -5]]), await jumps([[2, 0, -6]])])
        .toEqual([true, false, true, false]);
});

test('enemies count climbs on their way to you, and go round one when that\'s cheaper', async ({page}) => {
    await putTops(page, [[1, 0, 20]]);
    expect(await page.evaluate(() => {
        const g = hc.app.game, field = g.distanceField(g.piecesOf('player'));
        // (1, 0) steps 2 m down onto your core's cell: 2; (2, 0) goes round it: 3 (over it,
        // 3 up and 2 down)
        return [field.get(hc.cellKey(1, 0)), field.get(hc.cellKey(2, 0))];
    })).toEqual([2, 3]);
});

test('Go to goes round a climb when that\'s cheaper', async ({page}) => {
    await putTops(page, [[1, 0, 20]]);
    const route = await page.evaluate(() => {
        hc.cfg.VISION.fog = false;
        return hc.app.game.routeTo(hc.app.game.getPlayerCore(), 2, 0);
    });
    expect(route.at(-1)).toEqual([2, 0]);
    expect(route.length).toBe(3);
    expect(route.some(([x, y]) => x === 1 && y === 0)).toBe(false);
});

test('standing higher adds 1 to accuracy a quarter meter, up to 5; not at a wall, nor from below', async ({page}) => {
    await putTerrain(page, 0, 1, 'wall', 'stone_wall');
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 1, 0), out = [],
            raise = top => g.gameMap.terrain.set(g.key(0, 0), g.makeTerrain(0, 0, {top}));
        g.gameMap.rules.hitMin = 0;
        g.gameMap.rules.hitMax = 100;
        const up = g.hitChance(c, e), down = g.hitChance(e, c);
        for (const top of [2, 3, 5, 10, 13, 40]) {
            raise(top);
            out.push(g.highGroundAdj(0, 0, 1, 0));
        }
        raise(10);
        // (The test rules' hitChance: 3 a point)
        out.push(g.hitChance(c, e) - up, g.hitChance(e, c) - down, g.highGroundAdj(1, 0, 0, 0),
            g.highGroundAdj(0, 0, 0, 1));
        return out;
    })).toEqual([0, 1, 2, 4, 5, 5, 12, 0, 0, 0]);
});

test('pointing at a cell says how high it is, and next to the selected piece what a step costs, a climb\'s chance too', async ({page}) => {
    await putTops(page, [[1, 0, 12], [3, 0, -8]]);
    // (Its chance of climbing 1.2 m: see SkillUses.climbChance)
    const chance = await page.evaluate(() => {
        hc.app.centerOn(false);
        hc.view.draw();
        return hc.app.game.climbChance(hc.app.game.getPlayerCore(), 1.2);
    });
    await page.mouse.move(...await cellOnPage(page, 1, 0));
    const text = `Stone floor (a climb onto it costs ×2.2, ${chance}% to make it) · 1.2 m up · Plain stone.`;
    await expect(page.getByText(text, {exact:true})).toBeVisible();
    await page.mouse.move(...await cellOnPage(page, 3, 0));
    await expect(page.getByText('Stone floor · 0.8 m down · Plain stone.', {exact:true})).toBeVisible();
    expect(await page.evaluate(() => {
        hc.cfg.UNITS = 'imperial';
        const out = [hc.formatHeight(1.2), hc.formatHeight(0.3)];
        hc.cfg.UNITS = 'metric';
        return out;
    })).toEqual(['3.94 ft', '0.98 ft']);
});

/*  How bright the canvas is (r + g + b) at cell (x, y), fy of the way from its top to its
    bottom and fx of a cell right of its middle (left: negative), with shadows on and off
    (as shadows.spec's). */
const brightness = (page, x, y, fx, fy) => page.evaluate(([x, y, fx, fy]) => {
    const V = hc.view,
        at = () => {
            V.stopPan();
            V.render(performance.now());
            const ys = hc.hex.corners(x, y).map(([wx, wy]) => V.worldToScreen(wx, wy)[1]),
                top = Math.min(...ys), bottom = Math.max(...ys),
                [cx] = V.cellCenter(x, y),
                px = Math.round((cx + fx * V.cam.size) * V.dpr), py = Math.round((top + fy * (bottom - top)) * V.dpr),
                d = V.canvas.getContext('2d').getImageData(px, py, 1, 1).data;
            return d[0] + d[1] + d[2];
        },
        on = at();
    hc.cfg.SHADOW.on = false;
    const off = at();
    hc.cfg.SHADOW.on = true;
    return {on, off};
}, [x, y, fx, fy]);

test('with the light above, a rise\'s shadow falls into the cell below it, and its lit rim faces it', async ({page}) => {
    await page.evaluate(() => {
        Object.assign(hc.cfg.SHADOW, {angle:90, color:'#0003', blur:2, length:0.5, minSize:12});
        hc.cfg.VISION.fog = false;
        hc.view.panTo(...hc.hex.center(5, 0), false);
    });
    // (5, -1) 2 m up: (5, 0), below it and to the right, in its shadow, under its top
    // left edge
    await putTops(page, [[5, -1, 20]]);
    const shaded = await brightness(page, 5, 0, -0.2, 0.25);
    // (5, 0) 2 m up, with (5, -1) on the flat: its rim toward the light lit
    await putTops(page, [[5, -1, 0], [5, 0, 20]]);
    const lit = await brightness(page, 5, 0, -0.2, 0.25);
    expect(shaded.on).toBeLessThan(shaded.off);
    expect(lit.on).toBeGreaterThan(lit.off);
});

// ---- Relief (3b) ----

test('relief: the maps that have it, and the tests\' maps don\'t', async ({page}) => {
    const relief = id => {
        const t = readData('gamemap/' + id + '.json5', {real:true}).tileGenerator;
        return [t.reliefHeight ?? 0, t.reliefRoughness ?? 0];
    };
    expect(['endless', 'open_ground', 'caverns', 'ice_caverns', 'warrens', 'hedge_maze'].map(relief))
        .toEqual([[1.5, 0], [1.5, 0], [2, 0.3], [2, 0.3], [0, 0], [0, 0]]);
    expect(await page.evaluate(() => hc.app.game.gameMap.tileGenerator.attrs.reliefHeight)).toBe(0);
});

test('relief: proximity rolls open ground, up to reliefHeight, nearly every step a step', async ({page}) => {
    await setComponentAttrs(page, {tile:{reliefHeight:1.5, reliefScale:10}});
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            made = () => {
                const T = g.gameMap.tileGenerator, out = new Map();
                for (const {x, y} of hc.hex.disk(0, 0, 25)) {
                    if (T.terrainQuads.has(T.quads.key(x, y))) {
                        out.set(x + ',' + y, [g.terrainAt(x, y), g.standingTop(x, y)]);
                    }
                }
                return out;
            };
        g.seed = 99;
        g.reset();
        const T = g.gameMap.tileGenerator, cells = made(), tops = [], rises = [];
        let same = true, walls = 0;
        for (const [k, [t, top]] of cells) {
            const [x, y] = k.split(',').map(Number);
            if (g.isWallRecord(t) || g.isHoleRecord(t)) {
                walls++;
                continue;
            }
            tops.push(top);
            if (top !== T.reliefAt(x, y)) same = false;
            for (const [dx, dy] of hc.hex.dirs.slice(0, 3)) {
                const n = cells.get((x + dx) + ',' + (y + dy));
                if (n && !g.isWallRecord(n[0]) && !g.isHoleRecord(n[0])) rises.push(Math.abs(n[1] - top));
            }
        }
        // (The same again, made from the same seed)
        g.reset();
        const again = made();
        return {
            same, walls:walls > 0, low:Math.min(...tops), high:Math.max(...tops), varied:new Set(tops).size > 8,
            maxRise:Math.max(...rises), climbs:rises.filter(n => n > 5).length / rises.length,
            repeat:[...cells].every(([k, [, top]]) => again.get(k)?.[1] === top)
        };
    });
    expect(r.same && r.walls && r.varied && r.repeat).toBe(true);
    expect(r.low).toBeGreaterThanOrEqual(-15);
    expect(r.high).toBeLessThanOrEqual(15);
    expect(r.maxRise).toBeLessThanOrEqual(6);
    expect(r.climbs).toBeLessThan(0.01);
});

test('relief: in the caverns each cavern is about its level, tunnels slope between, the start at 0', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        g.mapDef = {...g.mapDef, tileGenerator:{type:'caverns', attrs:{reliefHeight:2, reliefRoughness:0.3}}};
        g.seed = 7;
        g.reset();
        const T = g.gameMap.tileGenerator, tops = [], rises = [], near = [];
        for (const b of hc.hex.disk(0, 0, 6)) T.makeBlock(b.x, b.y);
        const open = (x, y) => {
            const t = g.terrainAt(x, y);
            return T.madeBlocks.has(T.blocks.key(x, y)) && !g.isWallRecord(t) && !g.isHoleRecord(t);
        };
        let same = true;
        for (const {x, y} of hc.hex.disk(0, 0, 40)) {
            if (!open(x, y)) continue;
            const top = g.standingTop(x, y);
            tops.push(top);
            if (top !== T.reliefAt(x, y)) same = false;
            for (const [dx, dy] of hc.hex.dirs.slice(0, 3)) {
                if (open(x + dx, y + dy)) rises.push(Math.abs(g.standingTop(x + dx, y + dy) - top));
            }
        }
        // Each cavern's center about its level (with the undulation)
        for (const {x:i, y:j} of hc.hex.disk(0, 0, 2)) {
            const s = T.site(i, j), c = hc.hex.cellAtWorld(s.wx, s.wy);
            if (!s.junction && T.inNetwork(i, j) && open(c.x, c.y) && (i || j)) {
                near.push(Math.abs(g.standingTop(c.x, c.y) - 10 * T.levelOf(i, j)));
            }
        }
        return {
            same, start:hc.hex.disk(0, 0, 2).map(c => g.standingTop(c.x, c.y)),
            low:Math.min(...tops), high:Math.max(...tops), varied:new Set(tops).size > 8,
            maxRise:Math.max(...rises), caverns:near.length, offLevel:Math.max(...near)
        };
    });
    expect(r.same && r.varied).toBe(true);
    expect(r.start.every(top => top === 0)).toBe(true);
    expect(r.low).toBeGreaterThanOrEqual(-23);
    expect(r.high).toBeLessThanOrEqual(23);
    expect(r.maxRise).toBeLessThanOrEqual(6);
    expect(r.caverns).toBeGreaterThan(0);
    expect(r.offLevel).toBeLessThanOrEqual(6);
});

test('relief: the Caverns\' caverns with places at 0, the bridge\'s row level, no climbs', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns', m => {
        Object.assign(m.tileGenerator.attrs, {reliefHeight:2, reliefRoughness:0.3});
        hc.app.startMap(m, 3, null);
        const g = hc.app.game, T = g.gameMap.tileGenerator, {dirs} = hc.hex,
            b = g.gameMap.bridges.byId.get('ice_bridge'),
            places = [...T.placesFound.values()],
            made = new Set();
        for (const p of places) {
            for (const {x, y} of hc.hex.disk(p.x, p.y, 16)) made.add(T.blocks.key(x, y));
        }
        for (const k of made) T.makeBlock(...k.split(',').map(Number));
        const open = (x, y) => made.has(T.blocks.key(x, y)) && !g.isWall(x, y) && !g.isHole(x, y),
            tops = [];
        let climbs = 0;
        for (const k of made) {
            for (const {x, y} of T.blocks.cells(...k.split(',').map(Number))) {
                if (!open(x, y)) continue;
                tops.push(g.standingTop(x, y));
                for (const [dx, dy] of dirs.slice(0, 3)) {
                    if (open(x + dx, y + dy) && g.isClimb(g.riseOf(x, y, x + dx, y + dy))) climbs++;
                }
            }
        }
        done({
            names:[...T.placesFound.keys()].sort(),
            levels:places.map(p => T.levelOf(...p.site.split(',').map(Number))),
            // (The cells either side of the bridge's face, this side)
            faces:b.cells.flatMap(c => b.face.map(f => g.standingTop(c.x + dirs[f][0], c.y + dirs[f][1]))),
            varied:new Set(tops).size > 8, climbs
        });
    })));
    expect(r.names).toEqual(['downstairs', 'ice_bridge']);
    expect(r.levels).toEqual([0, 0]);
    expect(r.faces.length).toBe(10);
    expect(r.faces.every(top => top === 0)).toBe(true);
    expect(r.varied).toBe(true);
    expect(r.climbs).toBe(0);
});

test('relief: a broken wall leaves open ground as high as its map makes it there', async ({page}) => {
    await setComponentAttrs(page, {tile:{reliefHeight:1.5}});
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.seed = 99;
        g.reset();
        const T = g.gameMap.tileGenerator, c = g.getPlayerCore(),
            wall = [...g.gameMap.terrain.values()].find(t => g.isWallRecord(t) && T.reliefAt(t.x, t.y) !== 0);
        g.gameMap.rules.damageRoll = '1000';
        wall.hp = 1;
        const top = T.reliefAt(wall.x, wall.y);
        return [top !== 0, g.damageWall(wall, c), g.standingTop(wall.x, wall.y) === top];
    })).toEqual([true, true, true]);
});
