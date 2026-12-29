import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Ramps and bridges (see js/hc/model/tile/FixtureKinds.js, ramp): a deck a piece stands on,
    over whatever's under it, from its low end (its facing's way) up to its high end;
    stepped onto or off across its low end at its low height, its high end at its high, a
    side halfway; level along a row of them; gone, with whatever of its row is left without
    a rest at either end, what's on it falling. On a cleared board (flat stone at 0), east
    of your core: cells by how far east, dy 0 unless given. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

// Lays out, then runs fn(g, at, put) in the page: holes (dx list: chasms), tops ([dx, top in
// steps, {fluid:mm} or null]), ramps ([dx, kind, facing dir ([dx, dy]), low, high]); at(dx, dy),
// the cell dx east of your core; put(dx, owner), a piece there.
const laid = (page, {holes = [], tops = [], ramps = []}, fn) => page.evaluate(([holes, tops, ramps, fn]) => {
    const g = hc.app.game, m = g.gameMap, c = g.getPlayerCore(), perMm = hc.TERRAIN_CELL_AREA * 1000,
        [ox, oy] = [c.x, c.y],
        at = (dx, dy = 0) => [ox + dx, oy + dy],
        dirOf = ([dx, dy]) => hc.hex.dirs.findIndex(([x, y]) => x === dx && y === dy);
    for (const dx of holes) {
        const [x, y] = at(dx);
        m.terrain.set(g.key(x, y), g.makeHole(x, y, 'chasm', m));
    }
    for (const [dx, top, mix] of tops) {
        const [x, y] = at(dx);
        m.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top,
            mix:mix ? Object.fromEntries(Object.entries(mix).map(([f, mm]) => [f, mm * perMm])) : null}));
    }
    for (const [dx, kind, way, low, high] of ramps) {
        const [x, y] = at(dx), f = g.makeFixture(x, y, kind);
        Object.assign(f, {facing:dirOf(way), low, high, revealedAt:0});
        m.fixtures.set(g.key(x, y), f);
    }
    g.world.changed?.();
    const put = (dx, owner = 'enemy') => g.addPiece('core', owner, ...at(dx));
    return new Function('g', 'at', 'put', `return (${fn})(g, at, put);`)(g, at, put);
}, [holes, tops, ramps, fn.toString()]);

const WEST = [-1, 0];

test('a bridge over a chasm: a piece stands on it, and crosses level; the chasm\'s still a hole beside it', async ({page}) => {
    const r = await laid(page, {holes:[3, 4], ramps:[[3, 'wooden_bridge', WEST, 0, 0]]}, (g, at) => ({
        open:g.isOpen(...at(3)), hole:g.isHole(...at(3)), beside:g.isHole(...at(4)), top:g.standingTop(...at(3)),
        on:g.riseOf(...at(2), ...at(3)), off:g.riseOf(...at(3), ...at(2)), cost:g.stepCost(...at(2), ...at(3))
    }));
    expect(r).toEqual({open:true, hole:false, beside:true, top:0, on:0, off:0, cost:1});
});

test('a ramp: onto it across its low end at its low height, its high end at its high, a side halfway; level along a row of them', async ({page}) => {
    // (Up 1 m from 2 to 4, across at 1 m from 4 to 5, down from 5 to 7: the ground at 2 and 8
    // is 0, at 4 and 5, under the bridge, a chasm)
    const r = await laid(page, {holes:[4, 5], ramps:[[3, 'stone_bridge', WEST, 0, 5], [4, 'stone_bridge', WEST, 5, 10],
        [5, 'stone_bridge', WEST, 10, 10], [6, 'stone_bridge', [1, 0], 5, 10], [7, 'stone_bridge', [1, 0], 0, 5]]}, (g, at) => {
        const rise = (a, b) => Math.round(g.riseOf(...at(...a), ...at(...b)) * 100) / 100;
        return {
            ground:rise([2], [3]), along:[rise([3], [4]), rise([4], [5]), rise([5], [6]), rise([6], [7]), rise([7], [8])],
            // (Onto the first from its side, from the ground at 0: halfway up it, 0.25 m)
            side:rise([3, -1], [3]), stands:g.standingTop(...at(5)),
            chain:g.rampChain(g.rampAt(...at(5))).map(f => f.x - at(0)[0]),
            held:g.rampSupported(g.rampChain(g.rampAt(...at(5))))
        };
    });
    expect(r).toEqual({ground:0, along:[0, 0, 0, 0, 0], side:0.25, stands:10, chain:[3, 4, 5, 6, 7], held:true});
});

test('on a bridge over water, a piece is out of it: no wading, no swimming, the deck\'s cost; a deck under water, only what\'s over it', async ({page}) => {
    // (A river bed 2 m down under 1.5 m of water, its surface 0.5 m below the bridge; at 4, the
    // same under a bridge 0.3 m below its surface)
    const r = await laid(page, {tops:[[3, -20, {water:1500}], [4, -20, {water:1500}]],
        ramps:[[3, 'wooden_bridge', WEST, 0, 0], [4, 'wooden_bridge', WEST, -8, -8]]}, (g, at) => ({
        over:g.liquidOn(...at(3)), swims:g.mustSwim(...at(3)), cost:g.moveCostAt(...at(3)),
        under:Math.round(g.liquidOn(...at(4))?.mm ?? 0)
    }));
    expect(r).toEqual({over:null, swims:false, cost:1, under:300});
});

test('a bridge broken: what of its row\'s left without a rest at either end is gone; what was on it falls, into a chasm to its death', async ({page}) => {
    const r = await laid(page, {holes:[3, 4, 5], ramps:[[3, 'wooden_bridge', WEST, 0, 0], [4, 'wooden_bridge', WEST, 0, 0],
        [5, 'wooden_bridge', WEST, 0, 0]]}, (g, at, put) => {
        const e = put(5), log = g.combatLog.length;
        g.removeFixture(g.rampAt(...at(4)));
        return {left:[3, 4, 5].map(dx => !!g.rampAt(...at(dx))), gone:!g.pieces.has(e.id),
            log:g.combatLog.slice(log).map(l => l.kind)};
    });
    expect(r).toEqual({left:[false, false, false], gone:true, log:['ramp-fell-in', 'destroyed']});
});

test('a bridge over a river broken: what was on it falls to the water\'s surface, cushioned; one with a rest at both ends stays', async ({page}) => {
    // (A bridge from 2 to 4 over a bed 4 m down under 1 m of water: 3 m to its surface, 4 HP,
    // 1 m of water takes 24% off: 3. At 7, a bridge between ground at 6 and 8, alone: stays)
    const r = await laid(page, {tops:[[3, -40, {water:1000}]], holes:[7],
        ramps:[[3, 'wooden_bridge', WEST, 0, 0], [7, 'wooden_bridge', WEST, 0, 0]]}, (g, at, put) => {
        const e = put(3);
        // (3 m down past the bank, it's out of your core's sight; seen on the bridge, its
        // fall's in the log all the same: see Combat.whoOf)
        const seen = g.inSight(...at(3));
        g.removeFixture(g.rampAt(...at(3)));
        return {fell:g.combatLog.findLast(l => l.kind === 'ramp-fell')?.hp, at:[e.x, e.y], stays:!!g.rampAt(...at(7)),
            seen, unseen:!g.inSight(...at(3))};
    });
    expect([r.seen, r.unseen]).toEqual([true, true]);
    expect(r.fell).toBe(3);
    expect(r.stays).toBe(true);
});

test('your core walks across a bridge over a chasm, and Go to routes over it', async ({page}) => {
    const r = await laid(page, {holes:[1, 2, -1], ramps:[[1, 'wooden_bridge', WEST, 0, 0], [2, 'wooden_bridge', WEST, 0, 0]]}, (g, at) => {
        const c = g.getPlayerCore();
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        g.playerAct(c, ...at(1));
        const first = [c.x - at(0)[0], c.y - at(0)[1]];
        g.playerAct(c, ...at(2));
        g.playerAct(c, ...at(3));
        return {first, last:[c.x - at(0)[0], c.y - at(0)[1]], route:!!g.routeTo(c, ...at(0))};
    });
    expect(r).toMatchObject({first:[1, 0], last:[3, 0], route:true});
});

test('drawn: a deck across its cell from its low end\'s edge to its high end\'s, at their heights; what stands on it on it; kept for the pointer; its shadow on what\'s under it', {tag:'@webgl'}, async ({page}) => {
    // (A bridge 1 m up over a chasm at 2, and one 1 m over water at 4, the water's surface at 0)
    const r = await laid(page, {holes:[2], tops:[[4, -5, {water:500}]], ramps:[[2, 'stone_bridge', WEST, 10, 10], [4, 'wooden_bridge', WEST, 10, 10]]}, (g, at) => {
        const V = hc.view, [x, y] = at(2), [wx, wy] = at(4),
            draw = () => {
                V.panTo(...hc.hex.center(x + 1, y), false, 80);
                V.stopPan();
                V.render(performance.now());
            };
        draw();
        // (Its deck's corners, in the scene as it was made: four, at 1 m; and where they're on
        // the screen, a little in from each, they're the deck's to the pointer)
        const {facing} = g.rampAt(x, y), {scene} = hc.glBoard,
            corners = [0, 1, 3, 4].map(i => [...hc.hex.corners(x, y)[(facing + i) % 6], 1]),
            decks = scene.prisms.filter(p => p.x === x && p.y === y).map(p => p.foot.map(([fx, fy]) => [fx + scene.x, fy + scene.y])),
            [mx, my] = hc.hex.center(x, y),
            seen = corners.map(([cx, cy, z]) => {
                const [px, py] = V.worldToScreen(mx + (cx - mx) * 0.85, my + (cy - my) * 0.85, z);
                return hc.glBoard.pick(px, py);
            }),
            [sx, sy] = V.cellCenter(x, y),
            // (Just past its side the light's way, on the water under the other: shaded, with
            // shadows on)
            ctx = V.canvas.getContext('2d'), d = V.dpr,
            [px, py] = V.worldToScreen(hc.hex.center(wx, wy)[0], hc.hex.center(wx, wy)[1] + 0.45, 0),
            pixel = () => [...ctx.getImageData(Math.round(px * d), Math.round(py * d), 1, 1).data].slice(0, 3).reduce((a, b) => a + b, 0);
        const shaded = pixel();
        hc.cfg.SHADOW.on = false;
        draw();
        const lit = pixel();
        return {
            stands:[V.standZ(x, y), V.cellZ(x, y) < 0],
            deck:decks.some(dk => dk.every(([dx, dy], i) => Math.hypot(dx - corners[i][0], dy - corners[i][1]) < 0.01)) &&
                seen.every(q => q?.x === x && q.y === y),
            pointer:hc.glBoard.pick(sx, sy)?.x === x,
            shadow:shaded < lit
        };
    });
    expect(r).toEqual({stands:[1, true], deck:true, pointer:true, shadow:true});
});
