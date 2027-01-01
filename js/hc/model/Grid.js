/*  Hex grid geometry (pkg.hex) and chunks of cells (pkg.makeChunks). The game rules only
    use hex.dirs and hexDist(), so everything shape-specific lives here. */
(pkg => {
    'use strict';
    
    const {
            PI,
            sqrt:mathSqrt, abs:mathAbs, round:mathRound, floor:mathFloor, ceil:mathCeil, 
            min:mathMin, max:mathMax,
            sin:mathSin, cos:mathCos,
            random:mathRandom
        } = Math,
        
        SQRT3 = mathSqrt(3),
        HALF_SQRT3 = SQRT3 / 2,
        INV_SQRT3 = 1 / SQRT3,
        PI_OVER_180 = PI / 180,
        
        // Keys for the six directions: NW, NE, W, E, SW, SE
        KEY_DIRS = {
            q: [0, -1], e: [1, -1],
            a: [-1, 0], d: [1, 0],
            z: [-1, 1], c: [0, 1],
            Numpad7: [0, -1], Numpad9: [1, -1],
            Numpad4: [-1, 0], Numpad6: [1, 0],
            Numpad1: [-1, 1], Numpad3: [0, 1],
        },
        
        hexDist = (dq, dr) => (mathAbs(dq) + mathAbs(dr) + mathAbs(dq + dr)) / 2,
        
        // The cell holding fractional axial coordinates (q, r).
        // The cell fractional axial (q, r) is in, as out = [x, y] (so nothing's made).
        cubeRoundInto = (q, r, out) => {
            let rx = mathRound(q), rz = mathRound(r), ry = mathRound(-q - r);
            const dx = mathAbs(rx - q), dz = mathAbs(rz - r), dy = mathAbs(ry - (-q - r));
            if (dx > dy && dx > dz) rx = -ry - rz;
            else if (dz > dy) rz = -rx - ry;
            out[0] = rx;
            out[1] = rz;
            return out;
        },
        cubeRound = (q, r) => {
            const [x, y] = cubeRoundInto(q, r, [0, 0]);
            return {x, y};
        },
        
        // Cell i of the n + 1 a straight line from cell a to cell b passes through (n
        // their distance apart), as out = [x, y]: see line.
        lineCellInto = (a, b, n, i, nudge, out) => {
            const t = n ? i / n : 0;
            return cubeRoundInto(a.x + (b.x - a.x) * t + nudge * 1e-6, a.y + (b.y - a.y) * t + nudge * 2e-6, out);
        },
        
        cornerOff = [0, 1, 2, 3, 4, 5].map(i => {
            const a = (-90 + 60 * i) * PI_OVER_180;
            return [INV_SQRT3 * mathCos(a), INV_SQRT3 * mathSin(a)];
        }),
        
        // Cells within n steps of (cq, cr).
        disk = (cq, cr, n) => {
            const out = [];
            for (let dq = -n; dq <= n; dq++) {
                for (let dr = mathMax(-n, -dq - n); dr <= mathMin(n, -dq + n); dr++) {
                    out.push({x:cq + dq, y:cr + dr});
                }
            }
            return out;
        },
        
        // Neighbor order matches edge order: edge i joins corner i and i+1.
        DIRS = [[1, -1], [1, 0], [0, 1], [-1, 1], [-1, 0], [0, -1]],
        
        // Worked out once, as they're the same round every cell (see hex.around, between)
        arounds = [],        // by n
        betweens = new Map(); // by how far over, as a cell's key
    
    /*  Hex grid geometry: axial (q, r) cells stored as (x, y), pointy-top, 6 neighbors,
        hex distance. World units: one cell is 1 unit across (flat-to-flat). */
    pkg.hex = {
        dirs:DIRS,
        keyDirs:KEY_DIRS,
        dist: (a, b) => hexDist(a.x - b.x, a.y - b.y),
        center: (q, r) => [q + r / 2, r * HALF_SQRT3],
        // What a text key "x,y" (as [x, y].join() makes one: the map generators') is of, a cell,
        // a block of them or a cavern: [x, y]. (The game's keys are numbers: see cellKey.)
        cellOf: k => k.split(',').map(Number),
        cellAtWorld: (wx, wy) => {
            const r = wy / HALF_SQRT3;
            return cubeRound(wx - r / 2, r);
        },
        disk,
        // The cells within n steps of any cell, in disk's order, by how far over each is from it
        // and how many steps: [{x, y, dist}]. Kept: not to be changed.
        around: n => arounds[n] ??= disk(0, 0, n).map(({x, y}) => ({x, y, dist:hexDist(x, y)})),
        // The cells a straight line from cell a to cell b passes through, a and b
        // included. A line running exactly along an edge between two cells touches both:
        // nudge (1 or -1) picks which side it is counted on.
        line: (a, b, nudge) => {
            const n = hexDist(b.x - a.x, b.y - a.y),
                out = [];
            for (let i = 0; i <= n; i++) {
                const [x, y] = lineCellInto(a, b, n, i, nudge, [0, 0]);
                out.push({x, y});
            }
            return out;
        },
        lineCellInto,
        // What's between any cell and the one (x, y) over from it, along the line between them: for
        // each step of it but its ends, the cell on the one side and on the other (see line; nudge 1,
        // then -1), by how far over each is from the first: [x, y, x, y, ...]. Kept: not to be changed.
        between: (x, y) => {
            const k = pkg.cellKey(x, y);
            let out = betweens.get(k);
            if (!out) {
                const n = hexDist(x, y), from = {x:0, y:0}, to = {x, y}, at = [0, 0];
                out = new Int16Array(4 * Math.max(0, n - 1));
                for (let i = 1; i < n; i++) {
                    out.set(lineCellInto(from, to, n, i, 1, at), 4 * (i - 1));
                    out.set(lineCellInto(from, to, n, i, -1, at), 4 * (i - 1) + 2);
                }
                betweens.set(k, out);
            }
            return out;
        },
        // Numeric keys for cells, for searches that look at a lot of them: {key(x, y),
        // cell(k) -> [x, y]}. Within 16384 steps of (cx, cy) a key is a small whole number,
        // which costs nothing to make; farther off (anywhere in the world, every map's
        // cells: see GameMap.js, World) a bigger one.
        keysNear: (cx, cy) => ({
            key: (x, y) => {
                const dx = x - cx + 16384,
                    dy = y - cy + 16384;
                return dx >= 0 && dx < 32768 && dy >= 0 && dy < 32768 ? dx * 32768 + dy :
                    1073741824 + (x + 16777216) * 33554432 + (y + 16777216);
            },
            cell: k => k < 1073741824 ? [mathFloor(k / 32768) - 16384 + cx, k % 32768 - 16384 + cy] :
                [mathFloor((k - 1073741824) / 33554432) - 16777216, (k - 1073741824) % 33554432 - 16777216]
        }),
        corners: (q, r) => {
            const cx = q + r / 2,
                cy = r * HALF_SQRT3;
            return cornerOff.map(([ox, oy]) => [cx + ox, cy + oy]);
        },
        edges:DIRS.map(([dx, dy], i) => [dx, dy, i, (i + 1) % 6]),
        // A random cell on the ring of radius d around (cq, cr): start d steps toward SW,
        // then walk the six sides (d steps each) in a fixed rotation.
        ring: (cq, cr, d, rng=mathRandom) => {
            const rb = [[1, 0], [1, -1], [0, -1], [-1, 0], [-1, 1], [0, 1]],
                idx = mathFloor(rng() * 6 * d),
                side = mathFloor(idx / d),
                step = idx % d;
            let q = cq + rb[4][0] * d,
                r = cr + rb[4][1] * d;
            for (let i = 0; i < side; i++) {
                q += rb[i][0] * d;
                r += rb[i][1] * d;
            }
            return {
                x:q + rb[side][0] * step,
                y:r + rb[side][1] * step
            };
        },
        *visibleCells(wx0, wy0, wx1, wy1) {
            const yLim = mathCeil(wy1 / HALF_SQRT3) + 1;
            for (let r = mathFloor(wy0 / HALF_SQRT3) - 1; r <= yLim; r++) {
                const halfR = r / 2,
                    xLim = mathCeil(wx1 - halfR) + 1;
                for (let q = mathFloor(wx0 - halfR) - 1; q <= xLim; q++) {
                    yield {x:q, y:r};
                }
            }
        }
    };
    
    /*  Chunks: hexagons of radius k (3k^2+3k+1 cells) that tile the plane, each with 6
        neighbors, laid out like cells: chunk (i, j)'s neighbors are as cell (i, j)'s.
        Chunk (0, 0) is centered on cell (0, 0). (A tile generator's quadrants: see
        ProximityTileGenerator.js.) */
    pkg.makeChunks = k => {
        // The chunk lattice: hexagons of radius k tile the plane with these basis vectors.
        const A = [2 * k + 1, -k],
            B = [k, k + 1],
            det = 3 * k * k + 3 * k + 1,
            center = (i, j) => [i * A[0] + j * B[0], i * A[1] + j * B[1]],
            of = (q, r) => {
                const fi = ((k + 1) * q - k * r) / det, fj = (k * q + (2 * k + 1) * r) / det;
                const i0 = mathRound(fi), j0 = mathRound(fj);
                let best = null,
                    bd = Infinity;
                for (let di = -1; di <= 1; di++) for (let dj = -1; dj <= 1; dj++) {
                    const [cq, cr] = center(i0 + di, j0 + dj);
                    const d = hexDist(q - cq, r - cr);
                    if (d < bd) { bd = d; best = [i0 + di, j0 + dj]; }
                }
                return best;
            };
        return {
            radius:k,
            of, // the chunk [i, j] cell (q, r) is in
            key: (q, r) => of(q, r).join(','), // and as an "i,j" key
            center: (i, j) => {
                const [x, y] = center(i, j);
                return {x, y};
            }, // the cell in the middle of chunk (i, j)
            neighbors: (i, j) => [[i + 1, j], [i - 1, j], [i, j + 1], [i, j - 1], [i + 1, j - 1], [i - 1, j + 1]],
            cells: (i, j) => {
                const [cq, cr] = center(i, j);
                return disk(cq, cr, k);
            }
        };
    };
    
    /*  A cell's key: the one number for cell (x, y) in the world's stores (the tiles,
        fixtures, ground, board and seen cells: see GameMap.js, World), in sight, and
        wherever cells are kept by where they are; quicker to make and to look up than text,
        and smaller. x * 2^20 + y: for every y within 2^19 of 0 (the world's cells' are
        within WORLD_LIMIT), and any x the world has. keyCell gives the cell back, [x, y]. */
    const KEY_SPAN = 1048576;
    pkg.cellKey = (x, y) => x * KEY_SPAN + y;
    pkg.keyCell = k => {
        const x = Math.round(k / KEY_SPAN);
        return [x, k - x * KEY_SPAN];
    };
    
    /*  What's been worked out for cells, near each other for the most part: get(x, y) (undefined if
        nothing has), set(x, y, v), and clear(), which forgets all of it at once. Those within SPAN / 2
        of the first since then are in an array, far quicker to get at than by a key. */
    const SPAN = 256;
    pkg.CellMemo = class {
        constructor() {
            Object.assign(this, {values:new Array(SPAN * SPAN), made:new Int32Array(SPAN * SPAN), now:0, x0:null, y0:null, rest:new Map()});
            this.clear();
        }
        
        clear() {
            this.now++;
            this.x0 = null;
            this.rest.clear();
        }
        
        /** @private Where (x, y)'s is in the array, or -1 if it's too far off. */
        _at(x, y) {
            if (this.x0 === null) [this.x0, this.y0] = [x - SPAN / 2, y - SPAN / 2];
            const i = x - this.x0, j = y - this.y0;
            return i >= 0 && i < SPAN && j >= 0 && j < SPAN ? i * SPAN + j : -1;
        }
        
        get(x, y) {
            const at = this._at(x, y);
            return at < 0 ? this.rest.get(pkg.cellKey(x, y)) : this.made[at] === this.now ? this.values[at] : undefined;
        }
        
        set(x, y, v) {
            const at = this._at(x, y);
            if (at < 0) {
                this.rest.set(pkg.cellKey(x, y), v);
            } else {
                this.values[at] = v;
                this.made[at] = this.now;
            }
        }
    };
    
    // Grid distance (steps between cells) and straight-line distance squared.
    pkg.hexDist = (a, b) => hexDist(a.x - b.x, a.y - b.y);
    pkg.euclid2 = (a, b) => {
        const [ax, ay] = pkg.hex.center(a.x, a.y), [bx, by] = pkg.hex.center(b.x, b.y);
        return (ax - bx) ** 2 + (ay - by) ** 2;
    };
})(hc);
