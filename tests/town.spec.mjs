import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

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

test('the cave mouth: a level bridge, 8 long, to the Caverns\' entrance; your core walks through it', async ({page}) => {
    const r = await inTown(page, (g, town, caverns) => {
        const c = g.getPlayerCore(), [x, y] = town.front[3];
        g.gameMap.rules.apPool = '10';
        [c.x, c.y] = [x, y];
        g.placed(c);
        c.ap = g.apMax(c);
        // (Straight in: the step into the row lands in front of its twin, in the Caverns)
        const [sx, sy] = g.step(x, y, ...town.step),
            m = g.legalMoves(c).find(q => q.dx === town.step[0] && q.dy === town.step[1]);
        g.playerAct(c, m.x, m.y);
        return {lengths:[town.bridge.cells.length, caverns.bridge.cells.length], front:town.front.length,
            lands:g.mapAt(sx, sy)?.id, now:c.mapId};
    });
    expect(r).toEqual({lengths:[8, 8], front:8, lands:'caverns', now:'caverns'});
});

test('a safe map: no enemy steps or jumps into it, or goes after what\'s there; your pieces can, and a map that isn\'t, they can', async ({page}) => {
    const r = await inTown(page, (g, town, caverns) => {
        const core = g.getPlayerCore(), [ex, ey] = caverns.front[3],
            e = g.addPiece('core', 'enemy', ex, ey),
            into = p => g.legalMoves(p, 'fixed', false).filter(m => g.mapAt(m.x, m.y)?.id === 'town').length,
            jumps = p => g.jumpCells(g.boardView(), p.id).filter(q => g.mapAt(q.x, q.y)?.id === 'town').length;
        e.ap = g.apMax(e);
        // (Your core in the town, in front of the mouth: how far the enemy is from it)
        [core.x, core.y] = town.front[3];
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

test('the river runs steadily in its banks; the brook into the cave mouth too', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap,
            spilt = () => [...map.terrain.values()].filter(t => map.has(t.x, t.y) && (t.mix?.water ?? 0) > 0 && !t.stream).length,
            drain = [...map.fixtures.values()].find(f => f.subtype === 'drain' && map.has(f.x, f.y)),
            springs = [...map.fixtures.values()].filter(f => f.subtype === 'spring' && map.has(f.x, f.y)).map(f => f.buffer);
        for (let i = 0; i < 100; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        return {spilt:spilt(), drain:drain?.buffer, springs, buffer:map.buffers.get('river').ml > 0};
    });
    expect(r.spilt).toBe(0);
    expect(r).toMatchObject({drain:'river', buffer:true});
    expect(r.springs.length).toBeGreaterThanOrEqual(2);
    expect(new Set(r.springs)).toEqual(new Set(['river']));
});
