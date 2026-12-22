import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/*  What's spilled on a cell, drawn as a blob of its fluids (see RenderTerrain.js: spillOf, blobOf,
    drawSpill): as much of the cell as its depth is of its spill's full, the whole cell
    from there, lit as the board is; over the surface the cell would have without them.

    On a cleared board, without the fog; the data's spills, and blood's in a red that's
    easy to count (#c02020, full at 50 mm). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(items => {
        hc.items.define(items);
        hc.items.get('blood').spill = {color:'#c02020', opacity:1, full:50, deep:null};
        hc.cfg.VISION.fog = false;
    }, readData('items.json5', {real:true}).items);
});

// Puts each of cells ([dx, mix ({part:mm}), fields]) dx from your core, on its row: new
// records, as what's spilled is worked out once for each.
const put = (page, cells) => page.evaluate(cells => {
    const g = hc.app.game, c = g.getPlayerCore(), perMm = hc.TERRAIN_CELL_AREA * 1000;
    for (const [dx, mix, fields = {}] of cells) {
        const x = c.x + dx, y = c.y;
        g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {
            ...fields, mix:Object.fromEntries(Object.entries(mix).map(([part, mm]) => [part, mm * perMm]))
        }));
    }
    g.world.changed();
}, cells);

test('a fluid\'s spill: its color, opacity, full and deep (opacity 1, full 1 if not given)', async ({page}) => {
    const r = await page.evaluate(items => {
        hc.items.define(items);
        const spill = id => hc.items.get(id)?.spill;
        hc.items.define({
            ...items,
            red:{...items.blood, spill:{color:'#f00'}},
            pale:{...items.blood, spill:{color:'#f00', opacity:0.5, full:10, deep:40}},
            // (Not a color, a full of 0, or a deep no deeper than its full: not items)
            no_color:{...items.blood, spill:{opacity:0.5}},
            shallow:{...items.blood, spill:{color:'#f00', full:0}},
            not_deep:{...items.blood, spill:{color:'#f00', deep:0.5}}
        });
        return [spill('blood'), spill('water'), spill('red'), spill('pale'),
            ['no_color', 'shallow', 'not_deep'].map(id => hc.items.get(id) ?? null)];
    }, readData('items.json5', {real:true}).items);
    expect(r).toEqual([
        {color:'#7a1010', opacity:1, full:1, deep:null},
        {color:'#4a78b0', opacity:0.45, full:1, deep:300},
        {color:'#f00', opacity:1, full:1, deep:null},
        {color:'#f00', opacity:0.5, full:10, deep:40},
        [null, null, null]
    ]);
});

// What's drawn on each of the cells dxs from your core, on its row, zoomed to 60 px a hex
// round the middle of them: {red (how many pixels in its inner circle are red: more red than
// green, twice over), mask (which of them, as a string), middle and corner ([r, g, b]: at its
// middle, and toward its top corner, past where a small blob reaches)}.
const drawn = (page, dxs) => page.evaluate(dxs => {
    const g = hc.app.game, V = hc.view, c = g.getPlayerCore();
    V.panTo(...hc.hex.center(c.x + (Math.min(...dxs) + Math.max(...dxs)) / 2, c.y), false, 60);
    V.stopPan();
    V.render(performance.now());
    const ctx = V.canvas.getContext('2d'), d = V.dpr,
        [ax] = V.cellCenter(c.x, c.y), [bx] = V.cellCenter(c.x + 1, c.y),
        across = bx - ax,
        px = (sx, sy) => [...ctx.getImageData(Math.round(sx * d), Math.round(sy * d), 1, 1).data].slice(0, 3);
    return dxs.map(dx => {
        const [sx, sy] = V.cellCenter(c.x + dx, c.y), n = Math.ceil(0.45 * across * d),
            data = ctx.getImageData(Math.round(sx * d) - n, Math.round(sy * d) - n, 2 * n, 2 * n).data;
        let red = 0, mask = '';
        for (let j = 0; j < 2 * n; j++) {
            for (let i = 0; i < 2 * n; i++) {
                if ((i - n) ** 2 + (j - n) ** 2 > n * n) continue;
                const k = 4 * (j * 2 * n + i), is = data[k] > 120 && data[k] > 2 * data[k + 1];
                if (is) red++;
                mask += is ? 1 : 0;
            }
        }
        return {red, mask, middle:px(sx, sy), corner:px(sx, sy - 0.9 * across / Math.sqrt(3))};
    });
}, dxs);

// [r, g, b] as #rrggbb
const hex = rgb => '#' + rgb.map(v => v.toString(16).padStart(2, '0')).join('');

test('what\'s spilled on a cell, drawn: its fluids, however little, blended by depth; over the surface without them, but mud', {tag:'@webgl'}, async ({page}) => {
    await put(page, [
        // (Blood with slime, past full: the whole cell, 2/3 blood, 1/3 slime)
        [2, {blood:40, slime:20}],
        // (A little blood, on bare stone and on loose stone; a trace, as flow leaves; on a
        // boulder's top; and nothing)
        [4, {blood:5}], [6, {blood:5, gravel:30}], [8, {blood:0.05}], [10, {blood:5}, {solid:'boulder'}], [12, {}],
        // (Water on dirt, mud, which soaks it in; and a pool laid down, deep enough to be opaque)
        [14, {water:6}, {solid:'earth'}], [16, {water:400}, {still:true}]
    ]);
    const [mixed, little, stony, trace, boulder, none, mud, pool] = await drawn(page, [2, 4, 6, 8, 10, 12, 14, 16]);
    expect(hex(mixed.middle)).toBe('#9e4321');
    // (Round a little: the floor, not reddened by the bloodstain's color, which it no longer
    // has)
    expect(little.red).toBeGreaterThan(0);
    expect(little.corner[0]).toBeLessThan(1.3 * little.corner[1]);
    expect(hex(stony.corner)).toBe('#4e4b47');
    // (A trace: a speck, a few pixels)
    expect(trace.red).toBeGreaterThan(0);
    expect(trace.red).toBeLessThan(little.red / 5);
    expect(boulder.red).toBeGreaterThan(0);
    expect(none.red).toBe(0);
    expect(hex(mud.middle)).toBe('#4a3f33');
    expect(hex(pool.middle)).toBe('#4a78b0');
});

test('a blob: the same shape for the same cell and as much on it, drawn again; another cell\'s its own', {tag:'@webgl'}, async ({page}) => {
    const shot = async () => {
        await put(page, [[2, {blood:10}], [4, {blood:10}]]);
        return drawn(page, [2, 4]);
    };
    const [a, b] = await shot(), [again] = await shot();
    expect(a.red).toBeGreaterThan(0);
    expect(again.mask).toBe(a.mask);
    expect(b.mask).not.toBe(a.mask);
});

test('drawn: a blob as much of the cell as it covers, the whole cell full, lit along the edge facing the light; a full one\'s edge only where the next isn\'t full of it', {tag:'@webgl'}, async ({page}) => {
    // Blood 10 and 30 mm deep (a fifth and three fifths), and two cells of a pool of it
    // next to each other, then one alone
    await put(page, [[2, {blood:10}], [4, {blood:30}], [6, {blood:60}], [7, {blood:60}], [10, {blood:60}]]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore();
        V.panTo(...hc.hex.center(c.x + 6, c.y), false, 60);
        V.stopPan();
        V.render(performance.now());
        const ctx = V.canvas.getContext('2d'), d = V.dpr,
            [ax] = V.cellCenter(c.x, c.y), [bx] = V.cellCenter(c.x + 1, c.y),
            across = bx - ax,
            red = ([r, gr]) => r > 120 && r > 2 * gr,
            px = (sx, sy) => [...ctx.getImageData(Math.round(sx * d), Math.round(sy * d), 1, 1).data],
            // (The share of the pixels in a cell's inner circle that are red: the circle's a
            // little less than the cell, so a full one's 1)
            share = dx => {
                const [sx, sy] = V.cellCenter(c.x + dx, c.y), rr = 0.45 * across, n = Math.ceil(rr * d),
                    data = ctx.getImageData(Math.round(sx * d) - n, Math.round(sy * d) - n, 2 * n, 2 * n).data;
                let all = 0, hit = 0;
                for (let j = 0; j < 2 * n; j++) {
                    for (let i = 0; i < 2 * n; i++) {
                        if ((i - n) ** 2 + (j - n) ** 2 > n * n) continue;
                        all++;
                        const k = 4 * (j * 2 * n + i);
                        if (red([data[k], data[k + 1]])) hit++;
                    }
                }
                return hit / all;
            },
            // (Just inside a cell's edge toward the cell (dx2, dy2) from it, f of the way to
            // its middle, on the top of what's spilled there (a full one's drawn at its top:
            // 60 mm up): its color, as [r, g, b])
            edge = (dx, dx2, dy2 = 0, f = 0.48) => {
                const [x, y] = [c.x + dx, c.y], z = V.cellZ(x, y) + 0.06,
                    [wx, wy] = hc.hex.center(x, y), [tx, ty] = hc.hex.center(x + dx2, y + dy2);
                return px(...V.worldToScreen(wx + (tx - wx) * f, wy + (ty - wy) * f, z)).slice(0, 3);
            },
            middle = dx => px(...V.cellCenter(c.x + dx, c.y)).slice(0, 3);
        return {
            shares:[2, 4, 6].map(share), middle:middle(10),
            // (Round the one alone: lighter along the edges facing the light, darker along
            // those facing away; between the two full ones, as its middle, off the grid line)
            round:hc.hex.dirs.map(([dx, dy]) => edge(10, dx, dy)), between:[edge(6, 1, 0, 0.45), edge(7, -1, 0, 0.45)]
        };
    });
    // (About a fifth and three fifths of the cell, inside a circle that's a little less)
    expect(r.shares[0]).toBeGreaterThan(0.15);
    expect(r.shares[0]).toBeLessThan(0.3);
    expect(r.shares[1]).toBeGreaterThan(0.55);
    expect(r.shares[1]).toBeLessThan(0.8);
    expect(r.shares[2]).toBe(1);
    expect(r.middle).toEqual([0xc0, 0x20, 0x20]);
    const sum = v => v[0] + v[1] + v[2];
    expect(r.round.some(v => sum(v) > sum(r.middle) + 30)).toBe(true);
    expect(r.round.some(v => sum(v) < sum(r.middle) - 30)).toBe(true);
    expect(r.between).toEqual([r.middle, r.middle]);
});

test('zoomed out, a blob too small to see isn\'t drawn, and nothing\'s highlight or shadow too thin to see', {tag:'@webgl'}, async ({page}) => {
    // A speck (half a hundredth), a blob (a fifth), and a cell full, alone
    await put(page, [[2, {blood:0.25}], [4, {blood:10}], [6, {blood:60}]]);
    // (How many of the board's pixels over each cell are blood's color, and lighter and
    // darker than it (its highlight's, its shadow's), well inside it)
    const at = zoom => page.evaluate(zoom => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore();
        V.panTo(...hc.hex.center(c.x + 4, c.y), false, zoom);
        V.stopPan();
        V.render(performance.now());
        V.render(performance.now());
        return [2, 4, 6].map(dx => {
            const [sx, sy] = V.cellCenter(c.x + dx, c.y), r = Math.floor(zoom * 0.47 * V.dpr), out = {red:0, light:0, dark:0},
                {data} = V.ctx.getImageData(Math.round(sx * V.dpr) - r, Math.round(sy * V.dpr) - r, 2 * r + 1, 2 * r + 1);
            for (let i = 0; i < data.length; i += 4) {
                const [pr, pg] = [data[i], data[i + 1]];
                // (Blood is #c02020; under white at 0.3, #d36363; under black at 0.3, #861616)
                if (pr > 180 && pg < 50) out.red++;
                if (pr > 200 && pg > 80 && pg < 120) out.light++;
                if (pr > 110 && pr < 150 && pg < 35) out.dark++;
            }
            return out;
        });
    }, zoom);
    // (Near: the speck, the blob and the full cell, the last two with highlights and
    // shadows; far, the speck left out (under 2 px across), and none (under a pixel thick))
    const near = await at(60), far = await at(11);
    expect(near[0].red + near[0].light + near[0].dark).toBeGreaterThan(0);
    for (const v of near.slice(1)) {
        expect(v.red).toBeGreaterThan(0);
        expect(v.light).toBeGreaterThan(0);
        expect(v.dark).toBeGreaterThan(0);
    }
    expect(far[0]).toEqual({red:0, light:0, dark:0});
    expect(far[1].red).toBeGreaterThan(0);
    expect(far[2].red).toBeGreaterThan(far[1].red);
    expect(far[2]).toMatchObject({light:0, dark:0});
});

test('drawn: along an edge where the next cell stands higher (a bank, a wall), it wicks up the side, lit the other way', {tag:'@webgl'}, async ({page}) => {
    // A cell full of blood alone on flat ground, then two steps down (a bank all round),
    // then on flat ground again with a wall across an edge facing the light
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), perMm = hc.TERRAIN_CELL_AREA * 1000,
            [x, y] = [c.x + 6, c.y];
        V.panTo(...hc.hex.center(x, y), false, 120);
        V.stopPan();
        const ctx = V.canvas.getContext('2d'), d = V.dpr,
            px = (sx, sy) => [...ctx.getImageData(Math.round(sx * d), Math.round(sy * d), 1, 1).data].slice(0, 3),
            sum = v => v[0] + v[1] + v[2],
            // (Just inside each edge, on its top: lighter (1) or darker (-1) than its middle,
            // or neither (0))
            edges = (mm, top) => {
                g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top, mix:{blood:mm * perMm}}));
                g.world.changed();
                V.render(performance.now());
                const z = top / hc.TERRAIN_STEPS_PER_METER + mm / 1000, [wx, wy] = hc.hex.center(x, y),
                    mid = sum(px(...V.worldToScreen(wx, wy, z)));
                return hc.hex.dirs.map(([dx, dy]) => {
                    const [tx, ty] = hc.hex.center(x + dx, y + dy),
                        v = sum(px(...V.worldToScreen(wx + (tx - wx) * 0.48, wy + (ty - wy) * 0.48, z)));
                    return v > mid + 30 ? 1 : v < mid - 30 ? -1 : 0;
                });
            },
            flat = edges(60, 0);
        // (Its ground two steps down: every edge higher than it)
        const low = edges(60, -2),
            e = flat.indexOf(1), [dx, dy] = hc.hex.dirs[e];
        g.gameMap.terrain.set(g.key(x + dx, y + dy), g.makeWall(x + dx, y + dy, 'stone_wall'));
        return {flat, low, wall:edges(60, 0), e};
    });
    // (The edges facing the light lit, facing away shaded, on the flat; the other way round
    // with every edge above it)
    expect(r.flat.filter(v => v === 1).length).toBeGreaterThan(0);
    expect(r.flat.filter(v => v === -1).length).toBeGreaterThan(0);
    expect(r.low).toEqual(r.flat.map(v => -v));
    // (The wall's edge: the rest are in its shadow)
    expect(r.wall[r.e]).toBe(-1);
});

test('drawn together: cells next to each other with the same fluid, each covering at least the threshold, are one shape across the edge between them, each as much of its cell as it covers; with it all round, a dry hole about the middle', {tag:'@webgl'}, async ({page}) => {
    // Two of six tenths together; two of three tenths apart; a cell of seven tenths with
    // six round it
    await put(page, [[2, {blood:30}], [3, {blood:30}], [6, {blood:15}], [7, {blood:15}]]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), perMm = hc.TERRAIN_CELL_AREA * 1000,
            [mx, my] = [c.x + 4, c.y + 4];
        for (const {x, y} of hc.hex.disk(mx, my, 1)) {
            g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:{blood:35 * perMm}}));
        }
        g.world.changed();
        V.panTo(...hc.hex.center(c.x + 4, c.y + 2), false, 50);
        V.stopPan();
        const ctx = V.canvas.getContext('2d'), d = V.dpr,
            red = ([r, gr]) => r > 120 && r > 2 * gr,
            px = (sx, sy) => [...ctx.getImageData(Math.round(sx * d), Math.round(sy * d), 1, 1).data],
            // (Either side of the edge between cell (x, y) and the next (dx, dy) over, just in
            // from it)
            meet = (x, y, dx = 1, dy = 0) => {
                const [sx, sy] = V.cellCenter(x, y), [tx, ty] = V.cellCenter(x + dx, y + dy);
                return [0.44, 0.56].every(f => red(px(sx + (tx - sx) * f, sy + (ty - sy) * f)));
            },
            // (The share of the pixels in cell (x, y) that are red: in it, nearer its middle than
            // any other's)
            share = (x, y) => {
                const [sx, sy] = V.cellCenter(x, y), [ax] = V.cellCenter(x, y), [bx] = V.cellCenter(x + 1, y),
                    n = Math.ceil((bx - ax) * d), data = ctx.getImageData(Math.round(sx * d) - n, Math.round(sy * d) - n, 2 * n, 2 * n).data;
                let all = 0, hit = 0;
                for (let j = 0; j < 2 * n; j++) {
                    for (let i = 0; i < 2 * n; i++) {
                        const [wx, wy] = V.screenToWorld(sx + (i - n) / d, sy + (j - n) / d), q = hc.hex.cellAtWorld(wx, wy);
                        if (q.x !== x || q.y !== y) continue;
                        all++;
                        const k = 4 * (j * 2 * n + i);
                        if (red([data[k], data[k + 1]])) hit++;
                    }
                }
                return hit / all;
            },
            draw = () => V.render(performance.now());
        draw();
        const out = {
            together:meet(c.x + 2, c.y), apart:meet(c.x + 6, c.y),
            shares:[share(c.x + 2, c.y), share(c.x + 3, c.y)],
            // (Somewhere near its middle: the ripple moves it about)
            hole:(() => {
                const [hx, hy] = hc.hex.center(mx, my);
                for (let r = 0; r <= 0.25; r += 0.05) {
                    for (let a = 0; a < 2 * Math.PI; a += Math.PI / 8) {
                        if (!red(px(...V.worldToScreen(hx + r * Math.cos(a), hy + r * Math.sin(a), 0)))) return true;
                    }
                }
                return false;
            })(),
            round:hc.hex.dirs.every(([dx, dy]) => meet(mx, my, dx, dy))
        };
        // (With the threshold, less its band, above them, apart; just above them, in the
        // band, still together; with no band, apart)
        const S = hc.cfg.SPILL;
        S.drawnTogetherFluidCoverageThreshold = 0.8;
        draw();
        out.above = meet(c.x + 2, c.y);
        S.drawnTogetherFluidCoverageThreshold = 0.61;
        draw();
        out.band = meet(c.x + 2, c.y);
        S.drawnTogetherFluidCoverageBand = 0;
        draw();
        out.noBand = meet(c.x + 2, c.y);
        S.drawnTogetherFluidCoverageThreshold = 0.5;
        S.drawnTogetherFluidCoverageBand = 0.15;
        return out;
    });
    expect(r).toMatchObject({together:true, apart:false, hole:true, round:true, above:false, band:true, noBand:false});
    for (const s of r.shares) {
        expect(s).toBeGreaterThan(0.55);
        expect(s).toBeLessThan(0.65);
    }
});

test('bubbles drift on running water in sight, the way it runs, as fast as it does; none on still water, out of sight, with them off, or zoomed out where they\'d be under a pixel', {tag:'@webgl'}, async ({page}) => {
    // (Water 50 mm deep on three cells, full, each far from the others: one with water
    // running through it east, 5 mm a turn, one with a trickle too slow to show, one still)
    await put(page, [[2, {water:50}], [40, {water:50}], [80, {water:50}]]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), {turning} = hc.renderKit,
            k = dx => g.key(c.x + dx, c.y);
        g.world.currents.set(k(2), [5, 0]);
        g.world.currents.set(k(40), [0.001, 0]);
        // What's drawn on cell dx, its pixels, at time now; and whether bubbles were drawn
        const at = (dx, now, size = 90) => {
            V.panTo(...hc.hex.center(c.x + dx, c.y), false, size);
            V.stopPan();
            V.render(now);
            const ctx = V.canvas.getContext('2d'), d = V.dpr, [sx, sy] = V.cellCenter(c.x + dx, c.y),
                n = Math.round(0.3 * size * d);
            return [[...ctx.getImageData(Math.round(sx * d) - n, Math.round(sy * d) - n, 2 * n, 2 * n).data].join(), turning.bubbles];
        };
        const [a, running] = at(2, 1000), [b] = at(2, 1600), [, slow] = at(40, 1000), [, still] = at(80, 1000),
            [, tiny] = at(2, 1000, 12);
        hc.cfg.BUBBLES.on = false;
        const [, off] = at(2, 1000);
        hc.cfg.BUBBLES.on = true;
        hc.cfg.VISION.fog = true;
        g.cellsInSight = () => new Set();
        const [, fogged] = at(2, 1000);
        return {running, moved:a !== b, slow, still, tiny, off, fogged};
    });
    expect(r).toEqual({running:true, moved:true, slow:false, still:false, tiny:false, off:false, fogged:false});
});

test('a cell\'s sides go down only to a liquid covering the cell next to it, its surface: none within a liquid', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), perMm = hc.TERRAIN_CELL_AREA * 1000,
            [x, y] = [c.x + 4, c.y],
            ring = hc.hex.dirs.map(([dx, dy]) => [x + dx, y + dy]),
            lay = (cx, cy, top, mm) => g.gameMap.terrain.set(g.key(cx, cy), g.makeTerrain(cx, cy, {top, mix:mm ? {water:mm * perMm} : null})),
            // (How far the board's color where the side toward the middle of the view shows,
            // 3 m high, seen well off to it, is from the color of the ground or water past it)
            side = () => {
                V.panTo(...hc.hex.center(x, y + 6), false, 60);
                V.stopPan();
                V.render(performance.now());
                V.render(performance.now());
                const [wx, wy] = hc.hex.center(x, y),
                    at = (z, d) => {
                        const [sx, sy] = V.worldToScreen(wx + d * Math.cos(Math.PI / 3), wy + d * Math.sin(Math.PI / 3), z);
                        return [...V.ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data].slice(0, 3);
                    },
                    a = at(1.5, 0.5), b = at(0, 1.1);
                return Math.max(...a.map((v, i) => Math.abs(v - b[i])));
            };
        // (A cell three meters up, the ground round it at 0: dry; then under three meters of
        // water; then it under water too, 30 cm, the cells round it under 3.3 m)
        hc.cfg.SHADOW.on = false;
        lay(x, y, 30, 0);
        for (const [qx, qy] of ring) lay(qx, qy, 0, 0);
        g.world.changed();
        const dry = side();
        lay(x, y, 30, 300);
        for (const [qx, qy] of ring) lay(qx, qy, 0, 3300);
        g.world.changed();
        return {dry, under:side()};
    });
    expect(r.dry).toBeGreaterThan(10);
    expect(r.under).toBeLessThan(4);
});
