import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  Geometry checks, on hc.hex and on chunks made directly (hc.makeChunks), so they don't
    depend on the current game's quadrant radius. */

test('6 neighbors, 1 step and 1 unit apart', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const H = hc.hex, o = {x:0, y:0};
        return {
            count:H.dirs.length,
            dist:H.dirs.every(([dx, dy]) => H.dist(o, {x:dx, y:dy}) === 1),
            unit:H.dirs.every(([dx, dy]) => Math.abs(Math.hypot(...H.center(dx, dy)) - 1) < 1e-9)
        };
    });
    expect(r).toEqual({count:6, dist:true, unit:true});
});

test('a point inside a hex picks that hex', async ({page}) => {
    await startGame(page);
    const ok = await page.evaluate(() => {
        const H = hc.hex;
        for (let q = -6; q <= 6; q++) for (let r = -6; r <= 6; r++) {
            const [wx, wy] = H.center(q, r);
            for (const [ox, oy] of [[0, 0], [0.3, 0.1], [-0.2, 0.25], [0.1, -0.3]]) {
                const c = H.cellAtWorld(wx + ox, wy + oy);
                if (c.x !== q || c.y !== r) return false;
            }
        }
        return true;
    });
    expect(ok).toBe(true);
});

for (const k of [1, 2, 3]) {
    test(`quadrants of radius ${k} tile the plane with no gaps or overlaps`, async ({page}) => {
        await startGame(page);
        const r = await page.evaluate(k => {
            const H = hc.makeChunks(k), seen = new Map();
            let mismatch = 0;
            for (let i = -3; i <= 3; i++) for (let j = -3; j <= 3; j++) for (const c of H.cells(i, j)) {
                const key = c.x + ',' + c.y;
                seen.set(key, (seen.get(key) ?? 0) + 1);
                const [ci, cj] = H.of(c.x, c.y);
                if (ci !== i || cj !== j) mismatch++;
            }
            let gaps = 0;
            for (let q = -8; q <= 8; q++) for (let r = -8; r <= 8; r++) {
                const [i, j] = H.of(q, r);
                if (!H.cells(i, j).some(c => c.x === q && c.y === r)) gaps++;
            }
            const touching = H.neighbors(0, 0).every(([i, j]) => {
                const other = new Set(H.cells(i, j).map(c => c.x + ',' + c.y));
                return H.cells(0, 0).some(c => hc.hex.dirs.some(([dx, dy]) => other.has((c.x + dx) + ',' + (c.y + dy))));
            });
            return {size:H.cells(0, 0).length, overlaps:[...seen.values()].filter(v => v !== 1).length, mismatch, gaps, touching, origin:H.of(0, 0).join()};
        }, k);
        expect(r).toEqual({size:3*k*k + 3*k + 1, overlaps:0, mismatch:0, gaps:0, touching:true, origin:'0,0'});
    });
}

test('what\'s between two cells is the same wherever they are: each step\'s cells, on one side of the line and on the other', async ({page}) => {
    await page.goto('/');
    const r = await page.evaluate(() => {
        const {line, between, around, disk, dist} = hc.hex, out = {off:0, lines:0};
        // (About the first cell, and far out in the world: see GameMap.js, World)
        for (const a of [{x:0, y:0}, {x:3 * hc.cfg.MAP_SPACING - 17, y:-205}]) {
            for (const {x, y, dist:n} of around(20)) {
                const b = {x:a.x + x, y:a.y + y}, cells = between(x, y), sides = [1, -1].map(nudge => line(a, b, nudge).slice(1, -1));
                out.lines++;
                if (n !== dist(a, b) || cells.length !== 4 * Math.max(0, n - 1)) out.off++;
                sides.forEach((side, s) => side.forEach((c, i) => {
                    if (a.x + cells[4 * i + 2 * s] !== c.x || a.y + cells[4 * i + 2 * s + 1] !== c.y) out.off++;
                }));
            }
        }
        out.around = JSON.stringify(around(3).map(({x, y}) => ({x:x + 7, y:y - 2}))) === JSON.stringify(disk(7, -2, 3));
        return out;
    });
    expect(r).toEqual({off:0, lines:2 * 1261, around:true});
});

test('what\'s kept for cells is theirs, near or far off, till it\'s all forgotten', async ({page}) => {
    await page.goto('/');
    const r = await page.evaluate(() => {
        const memo = new hc.CellMemo(), cells = [[5, 5], [5, 6], [-90, 60], [100000, -7], [-3000, 0]], all = () => cells.map(c => memo.get(...c) ?? null);
        const out = [all()];
        cells.forEach((c, i) => memo.set(...c, i));
        out.push(all());
        memo.clear();
        out.push(all());
        memo.set(100000, -7, 'near now');
        out.push(all());
        return out;
    });
    expect(r).toEqual([[null, null, null, null, null], [0, 1, 2, 3, 4], [null, null, null, null, null], [null, null, null, 'near now', null]]);
});

test('rings: random spawn cells are exactly d steps away', async ({page}) => {
    await startGame(page);
    const ok = await page.evaluate(() => {
        const G = hc.hex;
        for (let t = 0; t < 300; t++) {
            const d = 1 + Math.floor(Math.random()*9);
            if (G.dist(G.ring(3, -2, d), {x:3, y:-2}) !== d) return false;
        }
        return true;
    });
    expect(ok).toBe(true);
});
