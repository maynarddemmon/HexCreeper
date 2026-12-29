(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  What the WebGL board (see RenderGL.js) needs of the terrain: a cell's color, and what's
        spilled on it, how it runs together with what's next to it, and a puddle drawn (on a
        tile). */
    const V = pkg.view,
        {game, css} = V,
        {clamp, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        
        {
            CORNERS, HEX_APOTHEM, HEX_AREA, HEX_RADIUS, NORMALS, cutToHex, polyArea, rgbaOf, shadowDir, shadowLight
        } = pkg.renderKit,
        
        // Heights: how much lighter (or darker) open ground is for each meter up (or down),
        // and the most
        RELIEF_TINT = 0.05,
        RELIEF_TINT_MAX = 0.3,
        
        // What's spilled on a cell, drawn as a blob (see drawSpill): the steps its size goes
        // by (a share of the cell: finer, up to SPILL_FINE, the least it is), how far in from
        // its edge its highlight and shadow reach (world units: a hex is one across), how
        // much they lighten or darken it, and the points round a blob; on the screen, how
        // small (across, in px) a blob is left out, and how thin its highlight and shadow
        // are (a full cell's too).
        SPILL_STEP = 0.05,
        SPILL_FINE = 0.1,
        SPILL_FINE_STEP = 0.005,
        SPILL_EDGE = 0.04,
        SPILL_MIN_PX = 2,
        SPILL_EDGE_MIN_PX = 1,
        
        SPILL_SHADE = 0.3,
        // ...drawn together with the cells next to it (see pieceOf): how far a cell's bump
        // in the field reaches (world units), how much the ripple moves its edge, a full
        // cell's weight, the steps a cell's weight is looked up by, and how finely the
        // field's traced (squares each way, out so far from a cell's middle), how finely
        // how much of a cell it covers is counted, and the halvings a weight's found by
        SPILL_FIELD_REACH = 1,
        SPILL_FIELD_NOISE = 0.12,
        SPILL_FULL_WEIGHT = 4,
        SPILL_BAND_REACH = 0.85,
        SPILL_WEIGHT_PASSES = 2,
        SPILL_WEIGHTS = 400,
        SPILL_GRID = 30,
        SPILL_AREA_GRID = 18,
        SPILL_WEIGHT_STEPS = 11,
        SPILL_GRID_HALF = 0.62,
        SPILL_LEVEL_EPS = 0.001, // how much higher (meters) the next cell has to be for it to wick up (see drawSpill)
        SPILL_POINTS = 40,
        
        // ---- Terrain ----
        // Whether (x, y) is a wall of the same solid as wall t, or a hole of the same kind as
        // hole t (t, a terrain record): those run together. (Open ground doesn't: each cell
        // has its grid lines, so distance can be judged across it.) Out of sight, as it was
        // last seen (Maynard, 12-20: a wall broken, see Terrain.seenTerrainAt).
        sameTerrain = (t, x, y) => {
            const wall = game.isWallRecord(t);
            if (!wall && !game.isHoleRecord(t)) return false;
            const n = game.seenTerrainAt(x, y);
            return wall ? game.isWallRecord(n) && game.solidOf(n) === game.solidOf(t) :
                game.isHoleRecord(n) && game.surfaceOf(n) === game.surfaceOf(t);
        },
        
        /*  What's spilled on record t (open ground, or a column's top), drawn as a blob (see
            drawSpill): its fluids with a spill (see items.json5), however little, as one,
            {main (the deepest of them), color (theirs, blended by how deep each is: an
            rgba, its alpha their opacity, a deep one's more), cover (how much of the cell it
            covers, 0 to 1: each one's depth over its full, added up), depth (theirs, in
            meters), under (the surface t would have without them, drawn under it: blood on
            ice shows the ice)}; or null:
            none, or on a surface that soaks them in (absorbs: mud). Pools and puddles alike,
            what a generator laid down too. Worked out once for each record. */
        spills = new WeakMap(),
        spillOf = t => {
            if (!t?.mix) return null;
            let v = spills.get(t);
            if (v === undefined) {
                const game = pkg.app.game,
                    parts = [];
                v = null;
                for (const [part, ml] of Object.entries(t.mix)) {
                    const spill = pkg.items.get(part)?.spill,
                        mm = ml / PER_MM;
                    if (spill && mm > 0) parts.push({part, spill, mm});
                }
                if (parts.length && !game.surfaceOf(t)?.absorbs) {
                    const rest = {...t.mix},
                        sum = [0, 0, 0, 0];
                    let depth = 0, cover = 0, main = parts[0];
                    for (const {part, spill:{color, opacity, full, deep}, mm} of parts) {
                        delete rest[part];
                        const [r, g, b] = rgbaOf(color),
                            a = deep ? opacity + (1 - opacity) * clamp((mm - full) / (deep - full), 0, 1) : opacity;
                        [r, g, b, a].forEach((n, i) => sum[i] += n * mm);
                        depth += mm;
                        cover += mm / full;
                        if (mm > main.mm) main = {part, mm};
                    }
                    const [r, g, b, a] = sum.map(n => n / depth);
                    v = {
                        main:main.part, cover:Math.min(1, cover), depth:depth / 1000,
                        color:`rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a.toFixed(3)})`,
                        under:game.surfaceFrom(t.solid, rest, game.mapAt(t.x, t.y) ?? game.gameMap, !!t.bed)
                    };
                }
                spills.set(t, v);
            }
            return v;
        },
        
        /*  How much of a cell a blob covering cover of it is drawn as: to the nearest
            SPILL_STEP, or up to SPILL_FINE, SPILL_FINE_STEP (at least one of those). */
        blobShare = cover => cover < SPILL_FINE ? Math.max(1, Math.round(cover / SPILL_FINE_STEP)) * SPILL_FINE_STEP :
            Math.min(1, Math.round(cover / SPILL_STEP) * SPILL_STEP),
        
        /*  The blob of what's spilled on the cell keyed key (see hc.cellKey) covering cover
            of it (as blobShare has it): [[x, y], ...], world units from its middle, cut to
            the cell. The cell's own shape, always (by a hash of its key:
            a circle with a few waves round it, its middle off the cell's the less it
            covers), only bigger or smaller: as big as covers that much of the cell, cut
            and all. Each kept. */
        blobs = new Map(),
        blobOf = (key, cover) => {
            const share = blobShare(cover),
                k = key + ':' + Math.round(share * 1000);
            let v = blobs.get(k);
            if (!v) {
                if (blobs.size > 20000) blobs.clear();
                let seed = pkg.hashString(String(key)) >>> 0;
                const rand = () => {
                        // (mulberry32)
                        seed = (seed + 0x6D2B79F5) >>> 0;
                        let n = Math.imul(seed ^ (seed >>> 15), seed | 1);
                        n ^= n + Math.imul(n ^ (n >>> 7), n | 61);
                        return ((n ^ (n >>> 14)) >>> 0) / 4294967296;
                    },
                    waves = [2, 3, 4].map(n => [n, 0.04 + 0.1 * rand(), 2 * Math.PI * rand()]),
                    most = 1 + waves.reduce((s, [, a]) => s + a, 0),
                    turn = 2 * Math.PI * rand(),
                    target = share * HEX_AREA,
                    shape = r => {
                        // (Its middle off the cell's, but kept within it, less the more it covers)
                        const off = (1 - share) * Math.max(0, HEX_APOTHEM - r * most),
                            ox = off * Math.cos(turn), oy = off * Math.sin(turn);
                        return Array.from({length:SPILL_POINTS}, (_, i) => {
                            const t = 2 * Math.PI * i / SPILL_POINTS,
                                rt = r * (1 + waves.reduce((s, [n, a, p]) => s + a * Math.sin(n * t + p), 0));
                            return [ox + rt * Math.cos(t), oy + rt * Math.sin(t)];
                        });
                    };
                // (As big as covers that much: the waves add to a circle's area, and cutting
                // takes away from it)
                let r = Math.sqrt(target / (Math.PI * (1 + waves.reduce((s, [, a]) => s + a * a / 2, 0))));
                for (let i = 0; i < 5; i++) {
                    v = cutToHex(shape(r), 0, 0);
                    const area = polyArea(v);
                    if (!(area > 0) || Math.abs(area - target) < target * 0.01) break;
                    r *= Math.sqrt(target / area);
                }
                blobs.set(k, v);
            }
            return v;
        },
        
        // ---- Spills drawn together ----
        /*  The cells next to cell (x, y) whose spill (see spillOf) is drawn together with
            this one's (spill: see pieceOf): by hex.dirs, its spill where it has the same fluid
            on it (its main one), both covering at least joinLeast, else null; or null if none
            is. */
        // (What's worked out for each cell in the scene being made: see newSpills)
        frame = {joins:new Map(), weights:new Map(), pieces:new Map()},
        // Forgets it: before the scene's made again, since they may have changed (see
        // RenderGL.build)
        newSpills = () => {for (const memo of Object.values(frame)) memo.clear();},
        joinsOf = (spill, x, y) => {
            const k = pkg.cellKey(x, y);
            if (frame.joins.has(k)) return frame.joins.get(k);
            const v = cellJoins(spill, x, y);
            frame.joins.set(k, v);
            return v;
        },
        cellJoins = (spill, x, y) => {
            const least = joinLeast(),
                game = pkg.app.game;
            if (!(spill.cover >= least)) return null;
            let any = false;
            const joins = pkg.hex.dirs.map(([dx, dy]) => {
                const next = spillOf(game.seenTerrainAt(x + dx, y + dy)),
                    joined = next?.main === spill.main && next.cover >= least;
                any ||= joined;
                return joined ? next : null;
            });
            return any ? joins : null;
        },
        
        /*  Cells drawn together are one shape, smooth across their edges and within them:
            where a field, each cell's bump (fieldBump: its weight, out to SPILL_FIELD_REACH,
            a cell's width, so only the cells next to it reach into it) added up, comes to
            at least 1, give or take SPILL_FIELD_NOISE (a ripple by where it is, see
            fieldNoise, so its edge isn't round); less far for a cell in the band below the
            threshold (see reachOf). A full cell's weight is SPILL_FULL_WEIGHT,
            enough to cover the whole edge it shares; another's, as it has to be to cover as
            much of its cell as it does, given the cells next to it drawn together with it at
            theirs, worked out SPILL_WEIGHT_PASSES times over, each from the last (at first,
            the weight that alone would: see baseWeight): less than 0 where they'd cover more
            of it than that, so it has a dry hole in its middle. */
        fieldBump = (w, d, reach = SPILL_FIELD_REACH) => d >= reach ? 0 : w * (1 - (d / reach) ** 2) ** 3,
        // (The least a cell can cover to be drawn together: the threshold, less its band)
        joinLeast = () => pkg.cfg.SPILL.drawnTogetherFluidCoverageThreshold - pkg.cfg.SPILL.drawnTogetherFluidCoverageBand,
        /*  How far a cell's bump reaches, its spill covering share of it: SPILL_FIELD_REACH
            from the threshold up; in the band below it, less and less, down to
            SPILL_BAND_REACH of it at its foot, where it hardly reaches past its own cell; so
            as a run of them thins, the necks between them narrow and part, not all at once. */
        reachOf = share => SPILL_FIELD_REACH * (SPILL_BAND_REACH + (1 - SPILL_BAND_REACH) *
            clamp((share - joinLeast()) / Math.max(1e-9, pkg.cfg.SPILL.drawnTogetherFluidCoverageBand), 0, 1)),
        fieldNoise = (wx, wy) => (Math.sin(7.3 * wx + 2.1 * wy) + Math.sin(-3.7 * wx + 6.9 * wy + 1.7) +
            Math.sin(2.9 * wx - 5.3 * wy + 4.1)) / 3,
        // (The points the field's worked out at, about a cell's middle, and of them, those in
        // it, for how much of it it covers)
        GRID_STEP = 2 * SPILL_GRID_HALF / SPILL_GRID,
        gridInside = (() => {
            const inside = [], n = SPILL_AREA_GRID, step = 2 * SPILL_GRID_HALF / n;
            for (let j = 0; j < n; j++) {
                for (let i = 0; i < n; i++) {
                    const px = -SPILL_GRID_HALF + (i + 0.5) * step, py = -SPILL_GRID_HALF + (j + 0.5) * step;
                    if (NORMALS.every(([nx, ny]) => px * nx + py * ny <= HEX_APOTHEM * Math.hypot(nx, ny))) inside.push([px, py]);
                }
            }
            return inside;
        })(),
        // (How much of a cell a circle about its middle covers, by SPILL_WEIGHTS steps out to
        // its corners)
        circleCovers = Array.from({length:SPILL_WEIGHTS + 1}, (_, i) => {
            const r = HEX_RADIUS * i / SPILL_WEIGHTS;
            return gridInside.filter(([px, py]) => Math.hypot(px, py) <= r).length / gridInside.length;
        }),
        // The weight that alone covers share of a cell, its bump reaching reach (without the
        // ripple: a circle as far out as covers that much)
        baseWeight = (share, reach) => {
            if (share >= 1) return SPILL_FULL_WEIGHT;
            const i = circleCovers.findIndex(c => c >= share),
                r = HEX_RADIUS * (i < 0 ? 1 : i / SPILL_WEIGHTS) / reach;
            return r >= 0.98 ? SPILL_FULL_WEIGHT * 2 : 1 / (1 - r * r) ** 3;
        },
        // (The field over cell (x, y), from its middle: its own weight w and reach, the
        // weights and reaches of the cells next to it, by hex.dirs ([w, reach], or 0 if not
        // drawn together); less 1 and its ripple)
        fieldAt = (x, y, w, reach, around) => {
            const [cx, cy] = pkg.hex.center(x, y);
            return (px, py) => {
                let f = fieldBump(w, Math.hypot(px, py), reach);
                for (let e = 0; e < 6; e++) {
                    if (around[e]) f += fieldBump(around[e][0], Math.hypot(px - NORMALS[e][0], py - NORMALS[e][1]), around[e][1]);
                }
                return f - 1 - SPILL_FIELD_NOISE * fieldNoise(cx + px, cy + py);
            };
        },
        /*  Cell (x, y)'s [weight, reach] (see above) after pass passes, its spill (see
            spillOf), the cells next to it drawn together with it, joins (see joinsOf). Each
            kept. */
        weights = new Map(),
        weightOf = (x, y, spill, joins, pass = SPILL_WEIGHT_PASSES) => {
            const share = blobShare(spill.cover), reach = reachOf(share);
            if (share >= 1) return [SPILL_FULL_WEIGHT, SPILL_FIELD_REACH];
            if (pass === 0 || !joins) return [baseWeight(share, reach), reach];
            const fk = pkg.cellKey(x, y) * 8 + pass;
            if (frame.weights.has(fk)) return frame.weights.get(fk);
            const around = joins.map((j, e) => {
                    if (!j) return 0;
                    const [dx, dy] = pkg.hex.dirs[e];
                    return weightOf(x + dx, y + dy, j, joinsOf(j, x + dx, y + dy), pass - 1);
                }),
                k = pkg.cellKey(x, y) + ':' + share + ':' + reach.toFixed(4) + ':' +
                    around.map(v => v ? v[0].toFixed(4) + '/' + v[1].toFixed(4) : 0).join();
            let w = weights.get(k);
            if (w === undefined) {
                if (weights.size > 20000) weights.clear();
                let lo = -SPILL_FULL_WEIGHT * 2, hi = SPILL_FULL_WEIGHT * 2;
                for (let i = 0; i < SPILL_WEIGHT_STEPS; i++) {
                    const mid = (lo + hi) / 2, f = fieldAt(x, y, mid, reach, around),
                        covers = gridInside.filter(([px, py]) => f(px, py) >= 0).length / gridInside.length;
                    if (covers > share) {
                        hi = mid;
                    } else {
                        lo = mid;
                    }
                }
                weights.set(k, w = [(lo + hi) / 2, reach]);
            }
            frame.weights.set(fk, w);
            return w;
        },
        
        /*  The piece of the shape what's spilled on cell (x, y) (spill: see spillOf) is part
            of, drawn together with the cells next to it (joins: see joinsOf): [[[x, y], ...],
            ...], rings (world units from its middle, cut to the cell; the field's outline,
            traced over SPILL_GRID squares: see fieldRings), filled even-odd. Each kept, so
            it's the same (===) while the shape is. */
        pieces = new Map(),
        pieceOf = (spill, x, y, joins) => {
            const fk = pkg.cellKey(x, y);
            if (frame.pieces.has(fk)) return frame.pieces.get(fk);
            const [w, reach] = weightOf(x, y, spill, joins),
                // (None, if it isn't drawn together with any after all: one next to a spill
                // that's drawn as it was a moment ago, see RenderGL's turning teleporters)
                around = (joins ?? NO_JOINS).map((j, e) => {
                    if (!j) return 0;
                    const [dx, dy] = pkg.hex.dirs[e];
                    return weightOf(x + dx, y + dy, j, joinsOf(j, x + dx, y + dy));
                }),
                k = pkg.cellKey(x, y) + ':' + w.toFixed(4) + '/' + reach.toFixed(4) + ':' +
                    around.map(v => v ? v[0].toFixed(4) + '/' + v[1].toFixed(4) : 0).join();
            let v = pieces.get(k);
            if (!v) {
                if (pieces.size > 20000) pieces.clear();
                pieces.set(k, v = fieldRings(fieldAt(x, y, w, reach, around)).map(ring => cutToHex(ring, 0, 0))
                    .filter(r => r.length > 2));
            }
            frame.pieces.set(fk, v);
            return v;
        },
        
        /*  The pieces (see pieceOf) what's spilled on cell (x, y) (spill) is drawn with: its own,
            then by hex.dirs those of the cells drawn together with it (a full one's, all of
            its cell; null for the rest); or null if it's alone. */
        piecesOf = (spill, x, y) => {
            const joins = joinsOf(spill, x, y);
            return joins && [pieceOf(spill, x, y, joins), ...joins.map((j, e) => {
                if (!j) return null;
                const [dx, dy] = pkg.hex.dirs[e];
                return j.cover >= 1 ? FULL_PIECE : pieceOf(j, x + dx, y + dy, joinsOf(j, x + dx, y + dy));
            })];
        },
        FULL_PIECE = [CORNERS],
        NO_JOINS = [null, null, null, null, null, null],
        
        /*  The outline of where f (of a point from a cell's middle) is at least 0: closed
            rings, traced across SPILL_GRID squares SPILL_GRID_HALF out from the middle each
            way (marching squares, its saddles settled by the square's middle), what's past
            them taken as outside. */
        fieldRings = f => {
            const n = SPILL_GRID, step = GRID_STEP, o = -SPILL_GRID_HALF,
                v = new Float64Array((n + 1) * (n + 1));
            for (let j = 0; j <= n; j++) {
                for (let i = 0; i <= n; i++) {
                    v[j * (n + 1) + i] = i === 0 || j === 0 || i === n || j === n ? -1 : f(o + i * step, o + j * step);
                }
            }
            const val = (i, j) => v[j * (n + 1) + i],
                // (Where the outline crosses each side of a square, by its key)
                cross = new Map(),
                point = (key, i0, j0, i1, j1) => {
                    let p = cross.get(key);
                    if (!p) {
                        const a = val(i0, j0), b = val(i1, j1), t = a / (a - b);
                        cross.set(key, p = [o + (i0 + (i1 - i0) * t) * step, o + (j0 + (j1 - j0) * t) * step]);
                    }
                    return p;
                },
                links = new Map(), // side key -> the side keys it's joined to
                link = (a, b) => {
                    if (!links.has(a)) links.set(a, []);
                    if (!links.has(b)) links.set(b, []);
                    links.get(a).push(b);
                    links.get(b).push(a);
                };
            for (let j = 0; j < n; j++) {
                for (let i = 0; i < n; i++) {
                    const c = (val(i, j) >= 0 ? 1 : 0) | (val(i + 1, j) >= 0 ? 2 : 0) |
                            (val(i + 1, j + 1) >= 0 ? 4 : 0) | (val(i, j + 1) >= 0 ? 8 : 0);
                    if (c === 0 || c === 15) continue;
                    const side = [
                            ['h' + i + ',' + j, i, j, i + 1, j], ['v' + (i + 1) + ',' + j, i + 1, j, i + 1, j + 1],
                            ['h' + i + ',' + (j + 1), i, j + 1, i + 1, j + 1], ['v' + i + ',' + j, i, j, i, j + 1]
                        ],
                        mid = (val(i, j) + val(i + 1, j) + val(i + 1, j + 1) + val(i, j + 1)) / 4 >= 0,
                        pairs = MARCHING[c] ?? (c === 5 ? (mid ? [[0, 1], [2, 3]] : [[3, 0], [1, 2]]) :
                            mid ? [[3, 0], [1, 2]] : [[0, 1], [2, 3]]);
                    for (const [a, b] of pairs) {
                        point(...side[a]);
                        point(...side[b]);
                        link(side[a][0], side[b][0]);
                    }
                }
            }
            const rings = [], seen = new Set();
            for (const start of links.keys()) {
                if (seen.has(start)) continue;
                const ring = [];
                let at = start, from = null;
                while (at && !seen.has(at)) {
                    seen.add(at);
                    ring.push(cross.get(at));
                    const next = links.get(at).find(k => k !== from && !seen.has(k));
                    from = at;
                    at = next;
                }
                if (ring.length > 2) rings.push(ring);
            }
            return rings;
        },
        // (Marching squares: by which of a square's corners are in (bits 1, 2, 4, 8: its
        // first, the next along, the far one, the last), the sides the outline joins (0 the
        // first's, 1 the next's, 2 the far side, 3 the last's); 5 and 10, saddles, by its middle)
        MARCHING = {
            1:[[3, 0]], 2:[[0, 1]], 3:[[3, 1]], 4:[[1, 2]], 6:[[0, 2]], 7:[[3, 2]], 8:[[2, 3]],
            9:[[0, 2]], 11:[[1, 2]], 12:[[1, 3]], 13:[[0, 1]], 14:[[3, 0]]
        },
        
        /*  Of what's spilled on cell (x, y) (spill: see spillOf): above(e), whether the cell
            across edge e stands higher than it, so it wicks up its side; facing(e), how that
            edge faces the light (1 toward it, -1 away), or 0 if it's side on to it. */
        spillSides = (spill, x, y) => {
            const {game} = pkg.app, [ux, uy] = shadowDir(), {up} = shadowLight(),
                // (How high it lies, meters: the cell's ground and its depth)
                level = (game.terrainAt(x, y)?.top ?? 0) / STEPS + spill.depth;
            return {
                above:e => {
                    const [dx, dy] = pkg.hex.dirs[e],
                        t = game.terrainAt(x + dx, y + dy);
                    return game.isWallRecord(t) || !game.isHoleRecord(t) && (t?.top ?? 0) / STEPS > level + SPILL_LEVEL_EPS;
                },
                facing:e => {
                    const [nx, ny] = NORMALS[e], lit = -(nx * ux + ny * uy) * up;
                    return Math.abs(lit) < 0.25 ? 0 : Math.sign(lit);
                }
            };
        },
        
        /*  How what covers all of cell (x, y) (spill) is lit along each of its edges (see
            RenderGL's cells): 1 a highlight, -1 a shadow, 0 neither (side on to the light); null, it's
            drawn together with the next cell's (see pieceOf), so it has no edge there. */
        fullSpillEdges = (spill, x, y) => {
            const {above, facing} = spillSides(spill, x, y);
            return pkg.hex.dirs.map(([dx, dy], e) => {
                const next = spillOf(pkg.app.game.seenTerrainAt(x + dx, y + dy));
                if (next?.main === spill.main && next.cover >= joinLeast()) return null;
                const way = facing(e);
                return way && above(e) ? -way : way;
            });
        },
        
        /*  Draws what's spilled on cell (x, y) (spill: see spillOf, not covering all of it: what
            does is the cell's own color, see RenderGL.js; key, its cell key), (cx, cy) the
            cell's middle on the screen, sk a hex's size there, in px: as a blob of its color
            covering as much of the cell as it does (see blobOf), lit as the board is (see
            shadowDir), a highlight along the edge facing the light and a shadow along the one
            facing away. Along an edge of the cell it touches where the next cell stands
            higher than what's spilled (a wall, a bank), it wicks up the side (a meniscus), so
            it's lit the other way: shadowed facing the light, highlighted facing away.
            Zoomed out, not a blob less than SPILL_MIN_PX across, nor highlights and shadows
            thinner than SPILL_EDGE_MIN_PX. */
        drawSpill = (spill, key, x, y, cx, cy, sk) => {
            const lit = SPILL_EDGE * sk >= SPILL_EDGE_MIN_PX;
            if (2 * Math.sqrt(blobShare(spill.cover) * HEX_AREA / Math.PI) * sk < SPILL_MIN_PX) return;
            const [ux, uy] = shadowDir(),
                shade = SPILL_SHADE * shadowLight().up,
                light = `rgba(255,255,255,${shade})`,
                dark = `rgba(0,0,0,${shade})`,
                {above, facing} = spillSides(spill, x, y),
                f = 1 - SPILL_EDGE / HEX_APOTHEM,
                // The band along edge e, inside the cell
                // (as wide where it ends at an edge it's drawn together with the next cell
                // across (joins(e)): the next one's band goes on from there, round an outside
                // corner (Maynard, 12-22: there was a gap); at any other, up to halfway to it)
                strip = (e, joins) => {
                    const at = (corner, beyond, across) => {
                            const [ax, ay] = CORNERS[corner];
                            if (!joins(across)) return [ax * f, ay * f];
                            const [bx, by] = CORNERS[beyond], t = SPILL_EDGE / Math.sin(Math.PI / 3) / HEX_RADIUS;
                            return [ax + (bx - ax) * t, ay + (by - ay) * t];
                        },
                        pts = [CORNERS[e], CORNERS[(e + 1) % 6], at((e + 1) % 6, (e + 2) % 6, (e + 1) % 6), at(e, (e + 5) % 6, (e + 5) % 6)];
                    pts.forEach(([px, py], i) => ctx[i ? 'lineTo' : 'moveTo'](cx + px * sk, cy + py * sk));
                    ctx.closePath();
                },
                // (Alone, a blob; drawn together with the cells next to it, its piece of the
                // shape they make: see pieceOf)
                joined = piecesOf(spill, x, y),
                rings = joined ? joined[0] : [blobOf(key, spill.cover)],
                // (For its light and shade, the whole shape it's part of near it: its piece
                // and those of the cells drawn together with it, each where it lies, a
                // full one all of its cell; so there's none along an edge it runs on
                // across, and what runs on across one is lit as one)
                own = [[0, 0, rings]],
                whole = joined ? [...own, ...joined.slice(1).map((piece, e) => piece && [NORMALS[e][0], NORMALS[e][1], piece])
                    .filter(Boolean)] : own,
                path = (shapes, ox, oy) => {
                    for (const [mx, my, rs] of shapes) {
                        for (const ring of rs) {
                            ring.forEach(([px, py], i) => {
                                const X = cx + (px + mx + ox) * sk, Y = cy + (py + my + oy) * sk;
                                if (i) {
                                    ctx.lineTo(X, Y);
                                } else {
                                    ctx.moveTo(X, Y);
                                }
                            });
                            ctx.closePath();
                        }
                    }
                };
            ctx.save();
            ctx.fillStyle = spill.color;
            ctx.beginPath();
            path(own, 0, 0);
            ctx.fill('evenodd');
            if (!lit) {
                ctx.restore();
                return;
            }
            ctx.clip('evenodd');
            // (Where it touches an edge with higher ground across it, lit the other way:
            // left out of its own light and shade, then a band along that edge)
            const runsOn = e => !!joined?.[e + 1],
                wicks = [0, 1, 2, 3, 4, 5].filter(e => facing(e) && above(e) && !joined?.[e + 1]);
            ctx.save();
            if (wicks.length) {
                ctx.beginPath();
                ctx.rect(-1e6, -1e6, 2e6, 2e6);
                for (const e of wicks) strip(e, runsOn);
                ctx.clip('evenodd');
            }
            // (Its edge facing the light: what moving it away from the light uncovers;
            // and facing away, toward)
            for (const [way, shade] of [[1, light], [-1, dark]]) {
                ctx.beginPath();
                path(whole, 0, 0);
                path(whole, way * ux * SPILL_EDGE, way * uy * SPILL_EDGE);
                ctx.fillStyle = shade;
                ctx.fill('evenodd');
            }
            ctx.restore();
            for (const e of wicks) {
                ctx.beginPath();
                strip(e, runsOn);
                ctx.fillStyle = facing(e) > 0 ? dark : light;
                ctx.fill();
            }
            ctx.restore();
        },
        
        /*  The color of a cell's top, as one color (see RenderGL.js): the floor's (taken as
            opaque), the visited tint over it if visited, its own color over that, as
            see-through as alpha (and its own color says), what lies on it over that if over
            (a column's surface), and the relief tint, tint (up to RELIEF_TINT_MAX: above 0,
            --relief-light, below, --relief-dark). Each worked out once. */
        tops = new Map(),
        topColor = (floor, visited, own, alpha, over, tint) => {
            const key = floor + '|' + visited + '|' + own + '|' + alpha + '|' + over + '|' + tint;
            let c = tops.get(key);
            if (!c) {
                const rgb = rgbaOf(floor).slice(0, 3),
                    lay = (color, a) => {
                        const v = rgbaOf(color), f = v[3] * a;
                        for (let i = 0; i < 3; i++) rgb[i] += (v[i] - rgb[i]) * f;
                    };
                if (visited) lay(css('--visited'), 1);
                if (own) lay(own, alpha);
                if (over) lay(over, 1);
                if (tint) lay(css(tint > 0 ? '--relief-light' : '--relief-dark'), Math.abs(tint));
                c = `rgb(${rgb.map(v => Math.round(v)).join(',')})`;
                tops.set(key, c);
            }
            return c;
        },
        
        // The key of the quadrant of quads cell (x, y) is in (see Grid.makeChunks), each
        // worked out once (a tile generator's quadrants don't move).
        quadKeys = new WeakMap(),
        quadKey = (quads, x, y) => {
            let keys = quadKeys.get(quads);
            if (!keys) quadKeys.set(quads, keys = new Map());
            const k = pkg.cellKey(x, y);
            let v = keys.get(k);
            if (v === undefined) keys.set(k, v = quads.key(x, y));
            return v;
        };
        
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {
        spillOf, newSpills, piecesOf, drawSpill, fullSpillEdges, SPILL_EDGE, SPILL_EDGE_MIN_PX, SPILL_SHADE, topColor, quadKey, sameTerrain, RELIEF_TINT, RELIEF_TINT_MAX,
        kindOf:t => t ? (game.mapAt(t.x, t.y) ?? game.gameMap).classOf(t) : 'ground'
    });
})(hc);
