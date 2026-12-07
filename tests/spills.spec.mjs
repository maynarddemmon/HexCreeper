import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/*  What's spilled on a cell, drawn as a blob of its fluids (see Render.js: spillOf, blobOf,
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

test('a fluid\'s spill: its color, opacity, full and deep (opacity 1, full 50 if not given)', async ({page}) => {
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
            not_deep:{...items.blood, spill:{color:'#f00', deep:20}}
        });
        return [spill('blood'), spill('water'), spill('red'), spill('pale'),
            ['no_color', 'shallow', 'not_deep'].map(id => hc.items.get(id) ?? null)];
    }, readData('items.json5', {real:true}).items);
    expect(r).toEqual([
        {color:'#7a1010', opacity:1, full:50, deep:null},
        {color:'#4a78b0', opacity:0.45, full:50, deep:300},
        {color:'#f00', opacity:1, full:50, deep:null},
        {color:'#f00', opacity:0.5, full:10, deep:40},
        [null, null, null]
    ]);
});

test('what\'s spilled on a cell: its fluids, however little, as one, covering their depths over their fulls; over the surface without them', async ({page}) => {
    await put(page, [
        [1, {blood:0.05, water:0.01}], [2, {blood:5}], [3, {blood:20, water:10}], [4, {blood:60}],
        // (On loose stone; on mud, which soaks it in; a pool laid down; a column's top)
        [5, {blood:5, gravel:30}], [6, {water:6}, {solid:'earth'}], [7, {water:400}, {still:true}],
        [8, {blood:5}, {solid:'boulder'}]
    ]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [1, 2, 3, 4, 5, 6, 7, 8].map(dx => {
            const s = hc.view.spillOf(g.terrainAt(c.x + dx, c.y));
            return s && {...s, cover:Math.round(s.cover * 1000) / 1000, under:s.under?.id ?? null};
        });
    });
    expect(r).toEqual([
        // (A trace: a film, as flow leaves; the wet floor it was is no longer drawn darker)
        {main:'blood', cover:0.001, color:'rgba(172,47,56,0.908)', under:'stone_floor'},
        {main:'blood', cover:0.1, color:'rgba(192,32,32,1.000)', under:'stone_floor'},
        // (Blended by depth: 2/3 blood, 1/3 water, its opacity too)
        {main:'blood', cover:0.6, color:'rgba(153,61,80,0.817)', under:'stone_floor'},
        {main:'blood', cover:1, color:'rgba(192,32,32,1.000)', under:'stone_floor'},
        {main:'blood', cover:0.1, color:'rgba(192,32,32,1.000)', under:'loose_stone'},
        null,
        // (Deep water: its opacity rising from its full to 1 at its deep)
        {main:'water', cover:1, color:'rgba(74,120,176,1.000)', under:'stone_floor'},
        // (On a boulder, the surface on its top)
        {main:'blood', cover:0.1, color:'rgba(192,32,32,1.000)', under:'stone_floor'}
    ]);
});

test('a blob covers about as much of its cell as it says, the same shape for the same cell, a different one for another', async ({page}) => {
    const r = await page.evaluate(() => {
        const V = hc.view, key = hc.cellKey(3, 4), other = hc.cellKey(5, 4),
            covers = [0.005, 0.02, 0.05, 0.1, 0.3, 0.5, 0.7, 0.9, 0.95],
            areas = covers.map(cover => V.blobArea(V.blobOf(key, cover)));
        return {
            off:Math.max(...areas.map((a, i) => Math.abs(a - covers[i]))),
            // (To the nearest step: 0.31 is 0.3's, 0.021 0.02's (finer, below a tenth); none
            // is less than the finest)
            same:V.blobOf(key, 0.31) === V.blobOf(key, 0.3) && V.blobOf(key, 0.021) === V.blobOf(key, 0.02),
            shares:[0.001, 0.0123, 0.098, 0.12, 0.97, 1].map(V.blobShare),
            least:V.blobArea(V.blobOf(key, 0.001)),
            other:JSON.stringify(V.blobOf(key, 0.3)) !== JSON.stringify(V.blobOf(other, 0.3))
        };
    });
    expect(r.off).toBeLessThan(0.02);
    expect(r.same).toBe(true);
    expect(r.shares.map(n => Math.round(n * 1000))).toEqual([5, 10, 100, 100, 950, 1000]);
    expect(r.least).toBeCloseTo(0.005, 3);
    expect(r.other).toBe(true);
});

test('drawn: a blob as much of the cell as it covers, the whole cell full, lit along the edge facing the light; a full one\'s edge only where the next isn\'t full of it', async ({page}) => {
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
            // (Just inside a cell's edge toward the cell (dx2, dy2) from it: its color, as
            // [r, g, b])
            edge = (dx, dx2, dy2 = 0) => {
                const [sx, sy] = V.cellCenter(c.x + dx, c.y), [tx, ty] = V.cellCenter(c.x + dx + dx2, c.y + dy2),
                    f = 0.45;
                return px(sx + (tx - sx) * f, sy + (ty - sy) * f).slice(0, 3);
            },
            middle = dx => px(...V.cellCenter(c.x + dx, c.y)).slice(0, 3);
        return {
            shares:[2, 4, 6].map(share), middle:middle(10),
            // (Round the one alone: lighter along the edges facing the light, darker along
            // those facing away; between the two full ones, as its middle)
            round:hc.hex.dirs.map(([dx, dy]) => edge(10, dx, dy)), between:[edge(6, 1), edge(7, -1)]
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

test('zoomed out, a blob too small to see isn\'t drawn, and nothing\'s highlight or shadow too thin to see', async ({page}) => {
    // A speck (half a hundredth), a blob (a fifth), and a cell full, alone
    await put(page, [[2, {blood:0.25}], [4, {blood:10}], [6, {blood:60}]]);
    const at = zoom => page.evaluate(zoom => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(),
            proto = CanvasRenderingContext2D.prototype, fill = proto.fill,
            fills = {red:0, light:0, dark:0};
        V.panTo(...hc.hex.center(c.x + 4, c.y), false, zoom);
        V.stopPan();
        // (What's filled in blood's color, a spill's highlight's and its shadow's)
        proto.fill = function(...args) {
            const k = {'#c02020':'red', 'rgba(255,255,255,0.3)':'light', 'rgba(0,0,0,0.3)':'dark'}[
                String(this.fillStyle).replace(/ /g, '')];
            if (k) fills[k]++;
            return fill.apply(this, args);
        };
        try {
            V.render(performance.now());
        } finally {
            proto.fill = fill;
        }
        const [ax] = V.cellCenter(c.x, c.y), [bx] = V.cellCenter(c.x + 1, c.y);
        return {across:bx - ax, ...fills};
    }, zoom);
    const near = await at(60), far = await at(11);
    // (Near: the speck, the blob and the full cell, and highlights and shadows; far, the
    // speck left out (under 2 px across), and none (under a pixel thick))
    expect(far.across).toBeLessThan(near.across);
    expect(near).toMatchObject({red:3});
    expect(near.light).toBeGreaterThan(0);
    expect(near.dark).toBeGreaterThan(0);
    expect(far).toMatchObject({red:2, light:0, dark:0});
});
