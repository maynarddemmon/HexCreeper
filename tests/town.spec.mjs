import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  The town (data/gamemap/town.json5): where a new game starts, laid out by hand (see
    js/hc/model/map/tile/LayoutTileGenerator.js), safe from enemies (see GameMap.js: safe),
    its cave mouth a level bridge to the Caverns. */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// (Starts the town with seed 5, and gives what fn (run in the page, with the game, and the
// cave mouth's two sides, each {bridge, front: the open cells in front of its face, step:
// the way into it from there}) returns)
const inTown = (page, fn) => page.evaluate(fnText => new Promise(done => hc.maps.loadMap('town', m => {
    hc.app.startMap(m, 5, null);
    const g = hc.app.game, byId = g.world.bridges.byId,
        side = id => {
            const b = byId.get(id), f = b.face[0];
            return {
                bridge:b, step:hc.hex.dirs[(f + 3) % 6],
                front:b.cells.map(c => [c.x + hc.hex.dirs[f][0], c.y + hc.hex.dirs[f][1]]).filter(([x, y]) => g.openTop(x, y) !== null)
            };
        };
    done(new Function('g', 'town', 'caverns', 'return (' + fnText + ')(g, town, caverns);')(
        g, side('town/cave_mouth'), side('caverns/town:cave_mouth')));
})), fn.toString());

test('the town is where a game starts: the default map, and the first a game can start in; the Caverns are reached from it', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(idx => done({
        first:idx.maps.find(m => m.origin)?.id, caverns:idx.maps.find(m => m.id === 'caverns').origin ?? false
    }))));
    expect(r).toEqual({first:'town', caverns:false});
    const text = (await import('fs')).readFileSync('data/init.json5', 'utf8');
    expect(text).toMatch(/"defaultMap":"town"/);
});

test('a new game in the town: your core at the general store\'s counter; no enemies, a safe map, its forge and font', async ({page}) => {
    const r = await inTown(page, g => {
        const c = g.getPlayerCore(), map = g.gameMap,
            near = hc.hex.dirs.map(([dx, dy]) => map.mapCells.fixture(c.x + dx, c.y + dy)?.subtype).filter(Boolean),
            kinds = new Set([...map.fixtures.values()].filter(f => map.has(f.x, f.y)).map(f => f.subtype));
        return {map:map.id, safe:map.safe, near, enemies:g.piecesOf('enemy').filter(e => e.mapId === 'town').length,
            forge:kinds.has('forge'), font:kinds.has('font'), trees:kinds.has('tree'), bridge:kinds.has('wooden_bridge')};
    });
    expect(r).toEqual({map:'town', safe:true, near:['store_counter'], enemies:0, forge:true, font:true, trees:true, bridge:true});
});

test('the cave mouth: a level bridge, 2 long, to the Caverns\' entrance, far out from their start down a winding tunnel; your core walks through it', async ({page}) => {
    const r = await inTown(page, (g, town, caverns) => {
        const c = g.getPlayerCore(), [x, y] = town.front[0], cav = g.maps.get('caverns'), [ox, oy] = cav.origin,
            [bx, by] = [caverns.bridge.cells[0].x - ox, caverns.bridge.cells[0].y - oy];
        g.gameMap.rules.apPool = '10';
        [c.x, c.y] = [x, y];
        g.placed(c);
        c.ap = g.apMax(c);
        // (Straight in: the step into the row lands in front of its twin, in the Caverns)
        const [sx, sy] = g.step(x, y, ...town.step),
            m = g.legalMoves(c).find(q => q.dx === town.step[0] && q.dy === town.step[1]);
        g.playerAct(c, m.x, m.y);
        return {lengths:[town.bridge.cells.length, caverns.bridge.cells.length], front:town.front.length,
            lands:g.mapAt(sx, sy)?.id, now:c.mapId, out:hc.hexDist({x:bx, y:by}, {x:0, y:0}),
            place:cav.tileGenerator.places.entrance};
    });
    expect(r).toMatchObject({lengths:[2, 2], front:2, lands:'caverns', now:'caverns',
        place:{cavern:'start', depth:[26, 32], tangle:2.5}});
    // (26 to 32 rows past the start cavern's edge)
    expect(r.out).toBeGreaterThan(26);
});

test('a safe map: no enemy steps or jumps into it, or goes after what\'s there; your pieces can, and a map that isn\'t, they can', async ({page}) => {
    const r = await inTown(page, (g, town, caverns) => {
        const core = g.getPlayerCore(), [ex, ey] = caverns.front[0],
            e = g.addPiece('core', 'enemy', ex, ey),
            into = p => g.legalMoves(p, 'fixed', false).filter(m => g.mapAt(m.x, m.y)?.id === 'town').length,
            jumps = p => g.jumpCells(g.boardView(), p.id).filter(q => g.mapAt(q.x, q.y)?.id === 'town').length;
        e.ap = g.apMax(e);
        // (Your core in the town, in front of the mouth: how far the enemy is from it)
        [core.x, core.y] = town.front[1];
        g.placed(core);
        const far = () => g.distanceField([core], 30, true, [e]).get(g.key(e.x, e.y)) ?? null,
            out = {steps:into(e), jumps:jumps(e), field:far(), kept:g.keptOut(e, ...town.front[0]), mine:g.keptOut(core, ...town.front[0])};
        g.gameMap.safe = false;
        Object.assign(out, {unsafeSteps:into(e), unsafeField:far() !== null});
        return out;
    });
    expect(r).toEqual({steps:0, jumps:0, field:null, kept:true, mine:false, unsafeSteps:expect.any(Number), unsafeField:true});
    expect(r.unsafeSteps).toBeGreaterThan(0);
});

test('the river runs steadily in its banks, its middle too deep to wade; the brook into the cave mouth too', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap,
            spilt = () => [...map.terrain.values()].filter(t => map.has(t.x, t.y) && (t.mix?.water ?? 0) > 0 && !t.stream).length,
            drain = [...map.fixtures.values()].find(f => f.subtype === 'drain' && map.has(f.x, f.y)),
            springs = [...map.fixtures.values()].filter(f => f.subtype === 'spring' && map.has(f.x, f.y)).map(f => f.buffer);
        for (let i = 0; i < 100; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        const PER_MM = hc.TERRAIN_CELL_AREA * 1000, c = g.getPlayerCore(),
            deep = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && t.stream === 'river' &&
                (t.mix?.water ?? 0) / PER_MM / 1000 > g.gameMap.rules.wadeDepth * g.heightOf(c)).length;
        return {spilt:spilt(), drain:drain?.buffer, springs, deep, buffers:['river', 'brook'].map(b => map.buffers.get(b).ml > 0)};
    });
    expect(r.spilt).toBe(0);
    expect(r).toMatchObject({drain:'brook', buffers:[true, true]});
    expect(new Set(r.springs)).toEqual(new Set(['river', 'brook']));
    // (Its deep middle, a swim, a good part of the way)
    expect(r.deep).toBeGreaterThan(40);
});

test('the town\'s doors are never locked; an adventurer starts with 30 to 50 coins to spend', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, locked = [];
        for (let i = 0; i < 300; i++) locked.push(g.makeFixture(0, 0, 'town_door', hc.makeRng(i), 'feature').state.locked);
        return {locked:locked.some(l => l), kind:hc.fixtures.get('town_door').name};
    });
    expect(r).toEqual({locked:false, kind:'Door'});
    const {backgrounds} = readData('entities.json5', {real:true});
    expect(backgrounds.adventurer.items).toContainEqual({kind:'gold_coin', count:[30, 50]});
});

test('the river pours into the chasm: at the brink, the current sweeps a swimmer over, however shallow it is there', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, rules = map.rules;
        for (let i = 0; i < 60; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        // (The game's own pushes, not the tests' none)
        Object.assign(rules, {currentPush:'min(1, depth / 0.75) ^ 2 * density * (2 - flow) * 80 / weight',
            currentBrinkPush:'density * (2 - flow) * 80 / weight'});
        const c = g.getPlayerCore(),
            p = g.addPiece('core', 'player', c.x + 1, c.y, c.id),
            put = (x, y) => {
                map.board.delete(g.key(p.x, p.y));
                [p.x, p.y] = [x, y];
                map.board.set(g.key(x, y), p.id);
                g.placed(p);
            },
            brinks = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && t.stream === 'river').map(t => {
                put(t.x, t.y);
                return [t.x, t.y, g.currentOn(p)];
            }).filter(([, , cur]) => cur?.brink).sort((a, b) => b[2].chance - a[2].chance),
            [x, y, best] = brinks[0];
        put(x, y);
        let turns = 0;
        while (g.pieces.has(p.id) && turns < 40) {
            g.currentStep(p);
            turns++;
        }
        return {chance:best.chance, gone:!g.pieces.has(p.id), log:g.combatLog.slice(-3).map(l => l.kind)};
    });
    expect(r.chance).toBeGreaterThan(0.3);
    expect(r.gone).toBe(true);
    expect(r.log).toEqual(['swept-in', 'destroyed']);
});

test('dirt paths join every building\'s door, the bridges and the cave mouth; trees part way up the rocky slopes', async ({page}) => {
    const r = await inTown(page, (g, town) => {
        const map = g.gameMap,
            open = (x, y) => {
                const f = map.fixtures.get(g.key(x, y));
                return g.surfaceAt(x, y)?.id === 'dirt_path' || f?.subtype === 'wooden_bridge' || f?.subtype === 'town_door';
            },
            doors = [...map.fixtures.values()].filter(f => f.subtype === 'town_door' && map.has(f.x, f.y)),
            // (From the cave mouth, along the paths and bridges: which doors it reaches)
            seen = new Set(), queue = [town.front[0]];
        while (queue.length) {
            const [x, y] = queue.pop(), k = g.key(x, y);
            if (seen.has(k)) continue;
            seen.add(k);
            for (const [dx, dy] of hc.hex.dirs) if (open(x + dx, y + dy)) queue.push([x + dx, y + dy]);
        }
        const rockTrees = [...map.fixtures.values()].filter(f => f.subtype === 'tree' && map.has(f.x, f.y) &&
            map.terrain.get(g.key(f.x, f.y))?.solid === 'stone_wall').length;
        return {doors:doors.length, reached:doors.filter(d => seen.has(g.key(d.x, d.y))).length,
            locked:doors.filter(d => d.state.locked).length, rockTrees, facing:[...new Set(doors.map(d => d.facing))]};
    });
    expect(r.doors).toBeGreaterThan(8);
    expect(r).toMatchObject({reached:r.doors, locked:0, facing:[2]});
    expect(r.rockTrees).toBeGreaterThan(20);
});

test('the chasm is drawn below the ground round it: as high as the lowest of its rim, less a hole\'s depth', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, holes = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && t.surface === 'chasm');
        hc.cfg.VISION.fog = false;
        let above = 0;
        for (const t of holes) {
            const drawn = hc.view.cellZ(t.x, t.y);
            for (const [dx, dy] of hc.hex.dirs) {
                const n = map.terrain.get(g.key(t.x + dx, t.y + dy));
                if (n && !g.isWall(n.x, n.y) && !g.isHole(n.x, n.y) && drawn >= hc.view.cellZ(n.x, n.y)) above++;
            }
        }
        return {holes:holes.length, above};
    });
    expect(r.holes).toBeGreaterThan(50);
    expect(r.above).toBe(0);
});
