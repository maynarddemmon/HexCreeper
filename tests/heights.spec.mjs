import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, cellOnPage} from './helpers.mjs';

/*  Heights (terrain stage 3a): open ground's top is where a piece stands, a step's cost is
    its cell's times its climb, a jump lands no more than a step higher or lower, the
    enemies and Go to count climbs, standing higher helps an attack, and the board and the
    pointer show it. See js/hc/model/Terrain.js: Heights. */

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

test('pointing at a cell says how high it is, and next to the selected piece what a step costs', async ({page}) => {
    await putTops(page, [[1, 0, 12], [3, 0, -8]]);
    await page.evaluate(() => {
        hc.app.centerOn(false);
        hc.view.draw();
    });
    await page.mouse.move(...await cellOnPage(page, 1, 0));
    await expect(page.getByText('Stone floor (a step onto it costs ×2.2) · 1.2 m up · Plain stone.', {exact:true}))
        .toBeVisible();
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
