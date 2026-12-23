import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, putFixture, steepPerspective} from './helpers.mjs';

/*  The board in perspective (a preference): drawn as a camera over the middle of the view
    sees it, what's higher bigger and out from the middle, what's lower smaller and in
    toward it; each cell's sides that face the camera drawn, lit or shaded by the light; far
    to near, so the nearer covers what's behind it, what's on a cell drawn with it; pieces
    over everything, as big as the top they stand on; the pointer picking what's drawn; the
    camera over the ground you're looking at, and what's too near it cut off. See
    js/hc/view/View.js (scaleAt, focus, cutZ, cellZ) and RenderTerrain.js (drawTerrain).
    
    On a cleared board (see clearBoard), without fog of war, the camera on cell (0, 0), the
    camera as it was (see steepPerspective: so what's tested shows at small heights), but
    for the test of how it is. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await steepPerspective(page);
    await page.evaluate(() => {
        hc.cfg.VISION.fog = false;
        hc.view.panTo(0, 0, false);
    });
});

/*  Draws the board (in perspective, as it always is). */
const perspective = page => page.evaluate(() => {
    hc.view.stopPan();
    hc.view.render(performance.now());
});

/*  Where each of cells ([x, y]) would be at the focus's height, on the screen, the camera
    over (0, 0): where it is, before the perspective's moved it in or out (g, a geometry). */
const level = (page, g, cells) => page.evaluate(([g, cells]) => cells.map(([x, y]) => {
    const [wx, wy] = hc.hex.center(x, y);
    return [g.mid[0] + wx * g.s, g.mid[1] + wy * g.s];
}), [g, cells]);

/*  What perspective is worked out from, as the tests have it: the camera's height over the
    focus, in hexes (h), and how high the focus is (focus: see View.focus); a hex's size,
    in px (s); the middle of the view, which all of it is drawn out from (mid); how high a
    wall is drawn (up to its map's ceiling, cut off a fifth of the camera's height above
    the focus: see View.cutZ), and how deep a hole. */
const geometry = page => page.evaluate(() => {
    const V = hc.view, P = hc.cfg.PERSPECTIVE, h = P.CAMERA * Math.hypot(V.W, V.H) / V.cam.size,
        ceiling = hc.app.game.gameMap.frame().ceiling / hc.TERRAIN_STEPS_PER_METER;
    return {h, focus:V.focusZ(), s:V.cam.size, mid:[V.W / 2, V.H / 2],
        wall:Math.min(ceiling, V.focusZ() + P.CUT * h), hole:P.HOLE_DEPTH};
});

// How much bigger what's z meters up is drawn (g, a geometry)
const scale = (g, z) => g.h / (g.h - (z - g.focus));

// Open ground at (x, y), its top so many steps (a tenth of a meter) up
const putTop = (page, x, y, top) => page.evaluate(([x, y, top]) => {
    const g = hc.app.game;
    g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top}));
}, [x, y, top]);

/*  The canvas's color at screen point (sx, sy), [r, g, b], and the cell the pointer there
    means (see View.cellAt). */
const at = (page, sx, sy) => page.evaluate(([sx, sy]) => {
    const V = hc.view,
        d = V.canvas.getContext('2d').getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data;
    return {rgb:[d[0], d[1], d[2]], cell:V.cellAt(sx, sy)};
}, [sx, sy]);

test('in perspective, higher is drawn bigger, out from the middle of the view, and lower smaller, in toward it', async ({page}) => {
    await putTerrain(page, 4, 0, 'wall', 'stone_wall');
    await putTerrain(page, -4, 0, 'hole', 'pit');
    await putTop(page, 0, 3, 10);
    const cells = [[4, 0], [-4, 0], [0, 3], [-3, -1]];
    await perspective(page);
    const g = await geometry(page),
        flat = await level(page, g, cells),
        drawn = await page.evaluate(cells => cells.map(([x, y]) => hc.view.cellCenter(x, y)), cells);
    // A wall as high as it's drawn, a hole as deep, open ground 1 m up, plain ground at 0
    [scale(g, g.wall), scale(g, -g.hole), scale(g, 1), 1].forEach((k, i) => {
        expect(drawn[i][0]).toBeCloseTo(g.mid[0] + (flat[i][0] - g.mid[0]) * k, 6);
        expect(drawn[i][1]).toBeCloseTo(g.mid[1] + (flat[i][1] - g.mid[1]) * k, 6);
    });
});

test('in perspective, a wall\'s side toward the middle shows, lit facing the light, shaded facing away', {tag:'@webgl'}, async ({page}) => {
    await putTerrain(page, 3, 0, 'wall', 'stone_wall');
    await putTerrain(page, -3, 0, 'wall', 'stone_wall');
    // The light from the left (shadows fall to the right)
    await page.evaluate(() => {hc.cfg.SHADOW.angle = 0;});
    await perspective(page);
    const g = await geometry(page),
        // Halfway up the side out of each wall's edge facing the middle (at x 2.5, -2.5)
        middle = (scale(g, g.wall) + 1) / 2,
        lit = await at(page, g.mid[0] + 2.5 * g.s * middle, g.mid[1]),
        shaded = await at(page, g.mid[0] - 2.5 * g.s * middle, g.mid[1]),
        top = await at(page, g.mid[0] + 3 * g.s * scale(g, g.wall), g.mid[1]),
        sum = c => c.rgb[0] + c.rgb[1] + c.rgb[2];
    expect([lit.cell, shaded.cell, top.cell]).toEqual([{x:3, y:0}, {x:-3, y:0}, {x:3, y:0}]);
    expect(sum(lit)).toBeGreaterThan(sum(shaded));
    expect(sum(lit)).not.toBe(sum(top));
});

test('in perspective, a wall covers what\'s behind it, and the pointer picks what\'s drawn: the wall, a far rim', {tag:'@webgl'}, async ({page}) => {
    await putTerrain(page, 3, 0, 'wall', 'stone_wall');
    await putTerrain(page, -3, 0, 'hole', 'pit');
    await perspective(page);
    const g = await geometry(page),
        // Just inside the wall's top, where (4, 0) would be at the focus; just inside where
        // the hole would be, on its far side
        wallTop = [g.mid[0] + 3.5 * g.s * scale(g, g.wall) - 4, g.mid[1]],
        farRim = [g.mid[0] - 3.5 * g.s + 4, g.mid[1]],
        drawn = [await at(page, ...wallTop), await at(page, ...farRim)],
        wallColor = (await at(page, g.mid[0] + 3 * g.s * scale(g, g.wall), g.mid[1])).rgb;
    expect(drawn.map(c => c.cell)).toEqual([{x:3, y:0}, {x:-4, y:0}]);
    expect(drawn[0].rgb).toEqual(wallColor);
});

test('in perspective, a cell you\'ve never seen is drawn flat, so the fog gives nothing away', async ({page}) => {
    await putTerrain(page, 15, 0, 'wall', 'stone_wall');
    expect(await page.evaluate(() => {
        const g = hc.app.game, V = hc.view;
        hc.cfg.VISION.fog = true;
        const unseen = V.cellZ(15, 0);
        g.gameMap.seenCells.add(g.key(15, 0));
        // (Seen, as high as a wall's drawn: up to its map's ceiling, or where it's cut off)
        return [unseen, V.cellZ(15, 0) === Math.min(V.heightOf(15, 0), V.cutZ()) && V.cellZ(15, 0) > 0];
    })).toEqual([0, true]);
});

test('in perspective, a piece is drawn on its cell\'s top, and between two cells, between their heights', async ({page}) => {
    await putTop(page, 1, 0, 20);
    await perspective(page);
    const g = await geometry(page),
        [on, between] = await page.evaluate(() => [hc.view.cellCenter(1, 0), hc.view.cellCenter(0.5, 0)]);
    expect(on[0]).toBeCloseTo(g.mid[0] + g.s * scale(g, 2), 6);
    expect(between[0]).toBeCloseTo(g.mid[0] + 0.5 * g.s * scale(g, 1), 6);
});

test('in perspective, what\'s on a cell is drawn with it, so a wall in front of it covers it', {tag:'@webgl'}, async ({page}) => {
    await putTerrain(page, 3, 0, 'wall', 'stone_wall');
    await putFixture(page, 4, 0, 'heal', {magnitude:1});
    await perspective(page);
    const g = await geometry(page),
        // Where (4, 0) would be at the focus, just past its edge toward the wall: under the
        // wall, leaning over it
        under = [g.mid[0] + 3.6 * g.s, g.mid[1]],
        drawn = await at(page, ...under),
        wallColor = (await at(page, g.mid[0] + 3 * g.s * scale(g, g.wall), g.mid[1])).rgb;
    expect(drawn.cell).toEqual({x:3, y:0});
    expect(drawn.rgb).toEqual(wallColor);
});

test('in perspective, a cell out of sight is dimmed, its sides too', {tag:'@webgl'}, async ({page}) => {
    // A wall far from your pieces, seen once, the camera by it
    await putTerrain(page, 23, 0, 'wall', 'stone_wall');
    await page.evaluate(() => {
        const g = hc.app.game;
        for (const {x, y} of hc.hex.disk(23, 0, 2)) g.gameMap.seenCells.add(g.key(x, y));
        hc.view.panTo(20, 0, false);
    });
    await perspective(page);
    const g = await geometry(page),
        // Halfway up its side toward the middle of the view
        side = [g.mid[0] + 2.5 * g.s * (scale(g, g.wall) + 1) / 2, g.mid[1]],
        lit = await at(page, ...side);
    await page.evaluate(() => {
        hc.cfg.VISION.fog = true;
        hc.view.render(performance.now());
    });
    const dimmed = await at(page, ...side),
        sum = c => c.rgb[0] + c.rgb[1] + c.rgb[2];
    expect([lit.cell, dimmed.cell]).toEqual([{x:23, y:0}, {x:23, y:0}]);
    expect(sum(dimmed)).toBeLessThan(sum(lit) * 0.6);
});

test('in perspective, the range\'s lines and a link range\'s outline go up and down the corners between tops at different heights, unbroken', async ({page}) => {
    const lines = () => page.evaluate(() => {
        const g = hc.app.game, V = hc.view, ctx = V.ctx, c = g.getPlayerCore(),
            // (A color as the canvas gives it back)
            canvasColor = name => {
                const t = document.createElement('canvas').getContext('2d');
                t.strokeStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
                return t.strokeStyle;
            };
        // A piece of yours by your core, selected, with a reach of 2 (its range's lines);
        // its parent's link range (3) outlined; a wall on each, not on the other
        g.gameMap.rules.linkRange = 3;
        g.setGold(100);
        g.playerPlace(c.x + 1, c.y, c);
        const k = g.pieceAt(c.x + 1, c.y);
        g.selectedId = k.id;
        g.rangeBands = p => p.id === k.id ? {kind:'melee', close:null, bands:[{from:1, to:2}]} : null;
        for (const [x, y] of [[k.x + 1, k.y - 2], [c.x, c.y - 3]]) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'stone_wall'));
        V.panTo(...hc.hex.center(c.x - 4, c.y), false);
        // Each line stroked: its color, width and path (a list of points for each moveTo)
        const strokes = [];
        let path = [];
        ctx.beginPath = function() {
            path = [];
            return CanvasRenderingContext2D.prototype.beginPath.call(this);
        };
        ctx.moveTo = function(x, y) {
            path.push([[x, y]]);
            return CanvasRenderingContext2D.prototype.moveTo.call(this, x, y);
        };
        ctx.lineTo = function(x, y) {
            path.at(-1)?.push([x, y]);
            return CanvasRenderingContext2D.prototype.lineTo.call(this, x, y);
        };
        ctx.stroke = function(...a) {
            strokes.push({color:this.strokeStyle, width:this.lineWidth, path});
            return CanvasRenderingContext2D.prototype.stroke.apply(this, a);
        };
        try {
            V.render(performance.now());
        } finally {
            for (const m of ['beginPath', 'moveTo', 'lineTo', 'stroke']) delete ctx[m];
        }
        // For a line: how many of its ends meet no other (none, if it's unbroken), and how
        // many of its edges go on up or down a corner
        const look = (color, width) => {
            const s = strokes.find(t => t.color === canvasColor(color) && t.width === width), ends = new Map();
            for (const sub of s.path) {
                for (const [x, y] of [sub[0], sub.at(-1)]) {
                    const k2 = Math.round(x * 100) + ',' + Math.round(y * 100);
                    ends.set(k2, (ends.get(k2) ?? 0) + 1);
                }
            }
            return {loose:[...ends.values()].filter(n => n % 2).length, rising:s.path.filter(sub => sub.length > 2).length};
        };
        return {range:look('--range-line', 3), link:look('--range', 1.5)};
    });
    expect(await lines()).toEqual({range:{loose:0, rising:2}, link:{loose:0, rising:2}});
});

test('in perspective, a piece\'s top is drawn as big as a hex is that high, its foot as one is where it stands (Maynard, 12-22: tokens as tall as they are)', async ({page}) => {
    await perspective(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, core = g.getPlayerCore(),
            type = hc.PIECE_TYPES[core.type], draw = type.draw, sizes = [], feet = [];
        // Your core 3 m up
        g.gameMap.terrain.set(g.key(core.x, core.y), g.makeTerrain(core.x, core.y, {top:30}));
        type.draw = (ctx, x, y, s, p, opts) => {
            if (p.id === core.id) {
                sizes.push(s);
                feet.push(s * opts.foot.k);
            }
            return draw(ctx, x, y, s, p, opts);
        };
        V.render(performance.now());
        type.draw = draw;
        return {sizes, feet, size:V.cam.size, scale:V.scaleAt(3), top:V.scaleAt(3 + g.heightOf(core))};
    });
    expect(r.scale).toBeGreaterThan(1.1);
    expect(r.sizes).toHaveLength(1);
    expect(r.sizes[0]).toBeCloseTo(r.size * r.top, 6);
    expect(r.feet[0]).toBeCloseTo(r.size * r.scale, 6);
});

test('in perspective, walls go up to the ceiling, cut off a fifth of the camera\'s height above the focus, lower zoomed in', async ({page}) => {
    await putTerrain(page, 4, 0, 'wall', 'stone_wall');
    // Open ground 3 m up, out of the 19 cells round the middle (so the focus stays at 0)
    await putTop(page, -4, 0, 30);
    await perspective(page);
    expect(await page.evaluate(() => {
        const V = hc.view, out = [],
            // (Its map's ceiling, in meters: see GameMap.frame)
            ceiling = hc.app.game.gameMap.frame().ceiling / hc.TERRAIN_STEPS_PER_METER;
        // All the way in, at the default zoom, and out (whole: the cut over the ceiling)
        for (const size of [140, 56, 20]) {
            V.panTo(0, 0, false, size);
            V.render(performance.now());
            const cut = 0.2 * Math.hypot(V.W, V.H) / size, near = (a, b) => Math.abs(a - b) < 1e-9;
            out.push([V.focusZ(), near(V.cutZ(), cut), near(V.cellZ(4, 0), Math.min(ceiling, cut)),
                near(V.cellZ(-4, 0), Math.min(3, cut)), cut < ceiling]);
        }
        // Uncut, as high as each is
        return [...out, V.heightOf(4, 0) === ceiling, V.heightOf(-4, 0)];
    })).toEqual([[0, true, true, true, true], [0, true, true, true, true], [0, true, true, true, false], true, 3]);
});

test('in perspective, a wall\'s top is a cut face, darker than its solid\'s color, and so is open ground where it\'s cut off', {tag:'@webgl'}, async ({page}) => {
    await putTerrain(page, 3, 0, 'wall', 'stone_wall');
    // Open ground 3 m up: cut off zoomed all the way in (at about 2.2 m), not at 56 px
    await putTop(page, 0, 2, 30);
    const color = (size, x, y) => page.evaluate(([size, x, y]) => {
            const V = hc.view;
            V.panTo(0, 0, false, size);
            V.render(performance.now());
            const [sx, sy] = V.cellCenter(x, y),
                d = V.canvas.getContext('2d').getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data;
            return [d[0], d[1], d[2]];
        }, [size, x, y]),
        // (The wall's solid's color, as the canvas has it: its own, else the usual)
        solid = await page.evaluate(() => {
            const t = document.createElement('canvas').getContext('2d');
            t.fillStyle = hc.solids.get('stone_wall').fillColor ??
                getComputedStyle(document.documentElement).getPropertyValue('--solid').trim();
            t.fillRect(0, 0, 1, 1);
            return [...t.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        });
    // (Each channel CUT_SHADE, 40%, as bright, give or take its rounding)
    const darker = (cut, whole) => cut.every((c, i) => Math.abs(c - 0.4 * whole[i]) <= 1);
    expect(darker(await color(56, 3, 0), solid)).toBe(true);
    expect(darker(await color(140, 0, 2), await color(56, 0, 2))).toBe(true);
});

test('in perspective, the camera\'s over the open ground you know of in the 7 cells in the middle of the view, easing there', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, out = [],
            put = (x, y, top) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top}));
        // Round (30, 0), far from your pieces, with fog of war: it and a cell next to it
        // 1 m up, a wall and a hole, a cell 9 m up never seen, and two known, at 0; and one
        // 9 m up two cells out, seen
        hc.cfg.VISION.fog = true;
        const round = hc.hex.dirs.map(([dx, dy]) => [30 + dx, dy]),
            [up, wall, hole, unseen, ...plain] = round;
        for (const [x, y] of [[30, 0], up, wall, hole, ...plain, [30, 2]]) g.gameMap.seenCells.add(g.key(x, y));
        for (const [x, y] of [[30, 0], up]) put(x, y, 10);
        put(...unseen, 90);
        put(30, 2, 90);
        g.gameMap.terrain.set(g.key(...wall), g.makeWall(...wall, 'stone_wall'));
        g.gameMap.terrain.set(g.key(...hole), g.makeHole(...hole, 'pit'));
        V.panTo(...hc.hex.center(30, 0), false);
        V.render(performance.now());
        // The mean of the 4 counted: 2 m over 4
        out.push(V.focusZ());
        // The two at 0 raised to 1 m: eased there over PAN_MS
        for (const [x, y] of plain) put(x, y, 10);
        const t0 = performance.now();
        for (const t of [0, hc.cfg.PAN_MS / 2, hc.cfg.PAN_MS]) {
            V.render(t0 + t);
            out.push(V.focusZ());
        }
        // (The cut over the focus)
        out.push(Math.abs(V.cutZ() - 1 - hc.cfg.PERSPECTIVE.CUT * V.cameraHeight()) < 1e-9);
        return out;
    });
    // (Then, half a pan's time on, 87.5% of the way: see View.stepFocus)
    [0.5, 0.5, 0.5 + 0.5 * 0.875, 1].forEach((z, i) => expect(r[i]).toBeCloseTo(z, 9));
    expect(r[4]).toBe(true);
});

test('the camera as it is: twice the view\'s diagonal over the focus, the board cut off just under it (walls whole, the town\'s mountains cut zoomed in); zoomed out to 8 px a hex at most', async ({page}) => {
    await page.evaluate(() => Object.assign(hc.cfg.PERSPECTIVE, {CAMERA:2, CUT:0.85}));
    await putTerrain(page, 4, 0, 'wall', 'stone_wall');
    // A column 20 m up, out of the 7 cells round the middle (so the focus stays at 0)
    await putTop(page, -4, 0, 200);
    const r = await page.evaluate(() => {
        const V = hc.view, ceiling = hc.app.game.gameMap.frame().ceiling / hc.TERRAIN_STEPS_PER_METER, out = [];
        for (const size of [hc.cfg.ZOOM_MAX, 56]) {
            V.panTo(0, 0, false, size);
            V.render(performance.now());
            const h = 2 * Math.hypot(V.W, V.H) / size;
            out.push([Math.abs(V.cameraHeight() - h) < 1e-9, Math.abs(V.cutZ() - 0.85 * h) < 1e-9, V.cellZ(4, 0) === ceiling,
                V.cellZ(-4, 0) === Math.min(20, 0.85 * h)]);
        }
        return {out, cutIn:V.cutZ() > 20, zoom:[hc.cfg.ZOOM_MIN, hc.cfg.ZOOM_MAX],
            whole:20 > 0.85 * 2 * Math.hypot(V.W, V.H) / hc.cfg.ZOOM_MAX};
    });
    expect(r).toEqual({out:[[true, true, true, true], [true, true, true, true]], cutIn:true, zoom:[8, 140], whole:true});
});
