(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  The terrain, drawn (see Render.js: drawBoard): each cell far to near, its sides, top,
        shadows, what's spilled on it and what stands on it. */
    const V = pkg.view,
        {game, cam, css, scaleAt, cellZ, heightOf, cutZ, focusZ} = V,
        
        {
            cfg:{SHADOW, PERSPECTIVE, GRID_MIN_SIZE, BUBBLES}, 
            FIXTURE_FEATURE, clamp, TERRAIN_STEPS_PER_METER:STEPS
        } = pkg,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        
        {
            CORNERS, HEX_APOTHEM, HEX_AREA, HEX_RADIUS, NORMALS, cutColor, cutToHex, dataColor,
            addPoly, drawDamage, drawFixture, drawGround, drawTeleporter, fillShades, fogged, footprintsOf, groundShadows, hullOf,
            planGround, polyArea, deckCorners, drawDeck,
            rgbaOf, shadowDir, sideColor, solidFillAlpha, sweep, turning
        } = pkg.renderKit,
        
        // A cloud's haze (see drawTerrain): how strong it is, at the least, and more for each
        // unit of it there, up to the most
        GAS_ALPHA = 0.06,
        GAS_ALPHA_PER = 0.14,
        GAS_ALPHA_MAX = 0.5,
        
        // Heights (see drawTerrain): how much lighter (or darker) open ground is for each
        // meter up (or down), and the most; and a ledge mark's width, in cells (at least a
        // pixel and a half).
        RELIEF_TINT = 0.05,
        RELIEF_TINT_MAX = 0.3,
        LEDGE_WIDTH = 0.05,
        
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
        
        // Bubbles on running water (see drawBubbles): how big one is at its biggest, across
        // (world units: a cell is one across; none drawn where that's less than a pixel); how
        // long one lasts (s, give or take a quarter), and how far it drifts in that at the
        // most (a share of a cell: faster, it lasts less); how far from the middle of its
        // cell, at the most, the middle of its drift is (none drifting slower than
        // BUBBLE_SLOWEST, cells a second: a pool's water hardly moving); how many
        // there are on a cell, and with at least BUBBLE_MORE_MM a turn running through it;
        // the least running through a cell that has them (mm a turn); how much of the
        // liquid's color they are (the rest white), and how see-through at their biggest.
        BUBBLE_SIZE = 0.06,
        BUBBLE_LIFE = 2,
        BUBBLE_DRIFT = 0.5,
        BUBBLE_SLOWEST = 0.03,
        BUBBLE_SPREAD = 0.18,
        BUBBLE_COUNT = 2,
        BUBBLE_MORE = 3,
        BUBBLE_MORE_MM = 1,
        BUBBLE_LEAST = 0.05,
        BUBBLE_TINT = 0.35,
        BUBBLE_ALPHA = 0.8,
        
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
        
        // Starts a path round a cell's top: its corners on the screen, pts ([x0, y0, ...]),
        // from its middle (cx, cy) times f.
        topPath = (pts, cx, cy, f) => {
            ctx.beginPath();
            for (let c = 0; c < 6; c++) {
                const X = cx + (pts[2 * c] - cx) * f,
                    Y = cy + (pts[2 * c + 1] - cy) * f;
                if (c) {
                    ctx.lineTo(X, Y);
                } else {
                    ctx.moveTo(X, Y);
                }
            }
            ctx.closePath();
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
        // (What's worked out for each cell in the drawing under way: see newSpills)
        frame = {joins:new Map(), weights:new Map(), pieces:new Map()},
        // Forgets it: before the spills are drawn again, since they may have changed
        // (drawTerrain, and RenderGL's scene)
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
            const {game} = pkg.app, [ux, uy] = shadowDir(),
                // (How high it lies, meters: the cell's ground and its depth)
                level = (game.terrainAt(x, y)?.top ?? 0) / STEPS + spill.depth;
            return {
                above:e => {
                    const [dx, dy] = pkg.hex.dirs[e],
                        t = game.terrainAt(x + dx, y + dy);
                    return game.isWallRecord(t) || !game.isHoleRecord(t) && (t?.top ?? 0) / STEPS > level + SPILL_LEVEL_EPS;
                },
                facing:e => {
                    const [nx, ny] = NORMALS[e], lit = -(nx * ux + ny * uy);
                    return Math.abs(lit) < 0.25 ? 0 : Math.sign(lit);
                }
            };
        },
        
        /*  How what covers all of cell (x, y) (spill) is lit along each of its edges (see
            drawSpill): 1 a highlight, -1 a shadow, 0 neither (side on to the light); null, it's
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
        
        /*  Draws what's spilled on cell (x, y) (spill: see spillOf; key, its cell key) on its
            top (pts, its corners on the screen; (cx, cy), its middle; sk, a hex's size
            there, in px), alpha of it showing: as a blob of its color covering as much of
            the cell as it does (see blobOf), lit as the board is (see shadowDir), a
            highlight along the edge facing the light and a shadow along the one facing away;
            covering it all, the whole cell, its highlight and shadow along each edge facing
            the light or away from it, but where the next cell's covered all over with the
            same (its main fluid), which runs on from it. Along an edge of the cell where the
            next cell stands higher than what's spilled (a wall, a bank), it wicks up the
            side (a meniscus), so it's lit the other way: shadowed facing the light,
            highlighted facing away (a blob too, where it touches that edge). Zoomed out, not a
            blob less than SPILL_MIN_PX across, nor highlights and shadows thinner than
            SPILL_EDGE_MIN_PX. With flow ({current, now}: see drawBubbles), bubbles drifting
            on it, under its highlights and shadows. */
        drawSpill = (spill, key, x, y, pts, cx, cy, sk, alpha, flow = null) => {
            const full = spill.cover >= 1,
                lit = SPILL_EDGE * sk >= SPILL_EDGE_MIN_PX;
            if (!full && 2 * Math.sqrt(blobShare(spill.cover) * HEX_AREA / Math.PI) * sk < SPILL_MIN_PX) return;
            const [ux, uy] = shadowDir(),
                light = `rgba(255,255,255,${SPILL_SHADE})`,
                dark = `rgba(0,0,0,${SPILL_SHADE})`,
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
                };
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = spill.color;
            // (Bubbles drifting on it, in the path drawn: see drawBubbles)
            const bubbles = () => {
                if (flow && drawBubbles(spill, key, cx, cy, sk, flow.current, flow.now)) turning.bubbles = true;
            };
            if (full) {
                topPath(pts, cx, cy, 1 + 0.5 / (sk * HEX_RADIUS));
                ctx.fill();
                bubbles();
                if (!lit) {
                    ctx.restore();
                    return;
                }
                const edges = fullSpillEdges(spill, x, y);
                edges.forEach((way, e) => {
                    if (!way) return;
                    ctx.beginPath();
                    strip(e, q => edges[q] === null);
                    ctx.fillStyle = way > 0 ? light : dark;
                    ctx.fill();
                });
            } else {
                // (Alone, a blob; drawn together with the cells next to it, its piece of the
                // shape they make: see pieceOf)
                const joined = piecesOf(spill, x, y),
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
                ctx.beginPath();
                path(own, 0, 0);
                ctx.fill('evenodd');
                if (flow) {
                    bubbles();
                    ctx.beginPath();
                    path(own, 0, 0);
                }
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
            }
            ctx.restore();
        },
        
        /*  Bubbles drifting on the liquid spilled on cell key (spill: see spillOf), the way
            what runs through it goes (current: [x, y], mm a turn: see World.currents), as fast
            as the current runs, as many cells a second as it does a turn (see
            Swimming.currentSpeed: what a current can push at most): BUBBLE_COUNT of them
            (BUBBLE_MORE with BUBBLE_MORE_MM running through), each growing and fading in,
            drifting, then shrinking and fading out, over BUBBLE_LIFE (give or take a
            quarter, by the cell and the bubble; less, so it drifts no more than
            BUBBLE_DRIFT), its drift somewhere about the cell's
            middle (BUBBLE_SPREAD), somewhere else each time round; none slower than
            BUBBLE_SLOWEST. Where it is and how big
            is all of the time now (ms) and the cell, so nothing's kept. Pale in the
            liquid's color, rimmed with it once they're big enough. In the path drawn so far
            (the liquid's shape on it: clipped to it). On the screen, (cx, cy) the cell's
            middle, sk a hex's size. None with less than BUBBLE_LEAST running through, or
            where one would be less than a pixel across. Returns whether it drew any. */
        drawBubbles = (spill, key, cx, cy, sk, current, now) => {
            const [vx, vy] = current, flux = Math.hypot(vx, vy);
            if (flux < BUBBLE_LEAST || BUBBLE_SIZE * sk < 1) return false;
            const game = pkg.app.game,
                speed = game.currentSpeed(flux, spill.depth * 1000, game.mapAt(...pkg.keyCell(key)) ?? game.gameMap);
            if (speed < BUBBLE_SLOWEST) return false;
            const ux = vx / flux, uy = vy / flux,
                [r, g, b] = rgbaOf(spill.color),
                pale = n => Math.round(255 + (n - 255) * BUBBLE_TINT),
                fill = `rgb(${pale(r)},${pale(g)},${pale(b)})`,
                rim = `rgb(${r},${g},${b})`,
                base = ctx.globalAlpha,
                t = now / 1000,
                cell = pkg.hashString(String(key)) >>> 0,
                // (A number from 0 to 1, by a, b and c)
                hash = (a, b, c) => {
                    let n = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x632BE5AB, 0xC2B2AE35) ^ Math.imul(c, 0x27D4EB2F);
                    n = Math.imul(n ^ (n >>> 15), 0x2C1B3C6D);
                    n = Math.imul(n ^ (n >>> 12), 0x297A2D39);
                    return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
                };
            ctx.save();
            ctx.clip('evenodd');
            for (let i = 0, n = flux >= BUBBLE_MORE_MM ? BUBBLE_MORE : BUBBLE_COUNT; i < n; i++) {
                const life = Math.min(BUBBLE_LIFE, BUBBLE_DRIFT / speed) * (0.75 + 0.5 * hash(cell, i, 1)),
                    p = t / life + hash(cell, i, 2),
                    round = Math.floor(p),
                    phase = p - round,
                    // (Where its drift's middle is, this time round, and how far it drifts)
                    a = 2 * Math.PI * hash(cell, i, 3 + 2 * round),
                    d = BUBBLE_SPREAD * Math.sqrt(hash(cell, i, 4 + 2 * round)),
                    along = speed * life * (phase - 0.5),
                    px = cx + (d * Math.cos(a) + ux * along) * sk,
                    py = cy + (d * Math.sin(a) + uy * along) * sk,
                    swell = Math.sin(Math.PI * phase),
                    rad = BUBBLE_SIZE / 2 * swell * sk;
                if (rad < 0.25) continue;
                ctx.globalAlpha = base * BUBBLE_ALPHA * swell;
                ctx.beginPath();
                ctx.arc(px, py, rad, 0, 2 * Math.PI);
                ctx.fillStyle = fill;
                ctx.fill();
                if (rad >= 2) {
                    ctx.lineWidth = Math.max(0.5, rad * 0.25);
                    ctx.strokeStyle = rim;
                    ctx.stroke();
                }
            }
            ctx.restore();
            return true;
        },
        
        /*  A wall's outline, in color, along the edges of its top (pts, its corners on the
            screen; (cx, cy), its middle) that drawn says (drawn[i]: edge i's), a pixel in
            from them, so what's drawn next doesn't cover half of it; where the next edge
            isn't drawn (an outside corner), run on past the corner, to meet the line
            alongside, with round caps joining them. sk: a hex's size, in px, there. */
        drawWallOutline = (pts, cx, cy, drawn, color, sk) => {
            const inset = 1,
                at = i => {
                    const px = pts[2 * i], py = pts[2 * i + 1], d = Math.hypot(px - cx, py - cy) || 1;
                    return [px - (px - cx) * inset / d, py - (py - cy) * inset / d];
                };
            ctx.beginPath();
            for (let i = 0; i < 6; i++) {
                if (!drawn[i]) continue;
                const [ax, ay] = at(i), [bx, by] = at((i + 1) % 6),
                    len = Math.hypot(bx - ax, by - ay) || 1,
                    ux = (bx - ax) / len,
                    uy = (by - ay) / len,
                    pre = drawn[(i + 5) % 6] ? 0 : inset,
                    post = drawn[(i + 1) % 6] ? 0 : inset;
                ctx.moveTo(ax - ux * pre, ay - uy * pre);
                ctx.lineTo(bx + ux * post, by + uy * post);
            }
            ctx.strokeStyle = color;
            ctx.lineWidth = Math.max(1, sk * 0.03);
            ctx.lineCap = 'round';
            ctx.stroke();
            ctx.lineCap = 'butt';
        },
        
        /*  The color of a cell's top, as one color (see drawTerrain): the floor's (taken as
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
        },
        
        // How high each cell is drawn, for drawTerrain, by where it is in a box round the
        // cells it draws (NaN: not looked up yet; see View.cellZ): kept between frames, and
        // made bigger as needed.
        zBox = {z:new Float64Array(4096)},
        
        /*  The terrain of cells (known ones, [{x, y}]: the rest is fog), each as high as it's
            drawn (see View.cellZ), from src (the map drawn: see drawBoard), in perspective
            (see View.scaleAt): far to near, from the edges of the view in to its middle, so
            the nearer covers what's behind it (and leaving out a cell off the screen): first
            each side where the cell stands higher than the next and faces the camera (over
            the middle of the view), lit or shaded by the light (see sideColor); then its top,
            in one color (see topColor): the base surface's and the visited tint, under its
            own (a surface's; a column's or a wall's solid's, a see-through wall's as
            see-through as it is; a hole's kind's), lighter the higher open ground is or
            darker the lower (RELIEF_TINT a meter), and darker where it's cut off, and on a
            wall (see cutColor); with shadows, the shadows on it, of the
            cells toward the light that stand higher, each the shape its hex sweeps, away
            from the light, SHADOW.length a meter of the difference (a level bridge's row
            casts none: what's seen through it is drawn there, see drawWindows), as dark as
            what casts it covers (none on a wall); then its edges: grid lines round open
            ground in sight (none zoomed out past GRID_MIN_SIZE), a wall's outline where it
            doesn't meet the same (or as high), and the ledge marks along
            climbs, on the higher cell's top; and a wall's damage. Then what's on it: its
            fixture, its teleporter (turning at the time now), the marker for what's on its
            ground, and its marks (highlights, the range's tints: see View.marks, which it
            takes as it draws them); and out of sight, with fog of war, the fog's dimming over
            all of it, its sides and its fixture too, where that reaches past it, as a tall
            one seen in perspective does (with nothing on it, each color it's drawn in under the
            fog instead, see fogged: the same, with a fill less). isKnown: whether a cell is;
            inSight, whether it's
            in sight. With record, each top and side drawn is kept for the pointer (see
            View.drawn). */
        drawTerrain = (cells, isKnown, inSight, src, shadows, record, now) => {
            if (!cells.length) return;
            // (Afresh: what's spilled may have changed)
            newSpills();
            const s = cam.size,
                W = V.W,
                H = V.H,
                W2 = W / 2,
                H2 = H / 2,
                camX = cam.x,
                camY = cam.y,
                plain = game.baseSurface(src),
                floor = dataColor(plain?.fillColor, '--bg'),
                {visitedQuads:visited, quads} = src.tileGenerator,
                [fx, fy] = src.origin,
                [ux, uy] = shadowDir(),
                // (Ledges: climbs for your pieces, which share the core's species: see
                // Terrain.stepHeightOf)
                stepper = game.getPlayerCore() ?? null,
                stepHeight = game.stepHeightOf(stepper),
                // (Grid lines: none zoomed out past GRID_MIN_SIZE, where they'd crowd the board)
                grid = s >= GRID_MIN_SIZE ? css('--grid') : null,
                // What a terrain record makes its cell: 'wall', 'hole' or 'ground' (none: plain ground)
                kindOf = t => t ? (game.mapAt(t.x, t.y) ?? game.gameMap).classOf(t) : 'ground',
                // The cells that could cast a shadow on one, by where they are from it, in
                // cells and in world units: toward the light, in a strip as wide as a hex, as
                // far as the longest shadow reaches (a wall's, as high as it's drawn, into a
                // hole, with the most relief either way from the focus: see View.cutZ)
                cut = cutZ(),
                longest = (Math.min(cut, src.frame().ceiling / STEPS) - focusZ() + PERSPECTIVE.HOLE_DEPTH + 4) *
                    SHADOW.length,
                reach = Math.min(8, Math.ceil(longest + 2 * HEX_RADIUS)),
                near = shadows ? pkg.hex.disk(0, 0, reach)
                    .map(({x:dq, y:dr}) => [dq, dr, ...pkg.hex.center(dq, dr)])
                    .filter(([dq, dr, ox, oy]) => (dq || dr) && ox * ux + oy * uy < 0.2 &&
                        Math.abs(ox * uy - oy * ux) < 2 * HEX_RADIUS) : [],
                fog = css('--fog'),
                {teleporters} = game.world,
                pts = new Float64Array(12),
                // (The ramps and bridges among them, drawn after them: see below)
                onDecks = [],
                nz = new Float64Array(6), // (how high each neighbor of a cell is drawn, by edge)
                // (Color c as the cell being drawn has it: under the fog, if veil, see fogged)
                tone = c => veil ? fogged(c, veil) : c;
            let veil = null;
            
            // (How high a cell is drawn, from the box round the cells, reaching as far as a
            // shadow does, or else as View.cellZ says)
            let bx0 = Infinity, by0 = Infinity, bx1 = -Infinity, by1 = -Infinity;
            for (const c of cells) {
                if (c.x < bx0) bx0 = c.x;
                if (c.x > bx1) bx1 = c.x;
                if (c.y < by0) by0 = c.y;
                if (c.y > by1) by1 = c.y;
            }
            bx0 -= reach + 1;
            by0 -= reach + 1;
            const bw = bx1 - bx0 + reach + 2, bh = by1 - by0 + reach + 2;
            if (zBox.z.length < bw * bh) zBox.z = new Float64Array(bw * bh * 2);
            const box = zBox.z;
            box.fill(NaN, 0, bw * bh);
            const zAt = (x, y) => {
                    const i = x - bx0, j = y - by0;
                    if (i < 0 || i >= bw || j < 0 || j >= bh) return cellZ(x, y);
                    let v = box[j * bw + i];
                    if (v !== v) box[j * bw + i] = v = cellZ(x, y);
                    return v;
                },
                // (How high a cell's drawn, or where a liquid covers all of it, its surface, as
                // drawn: what a side or a ledge mark next to it goes down to, so there's none
                // within a liquid, and a drop into one is to its surface)
                surfaces = new Map(),
                surfaceZ = (x, y) => {
                    const k = pkg.cellKey(x, y);
                    let v = surfaces.get(k);
                    if (v === undefined) {
                        const t = game.seenTerrainAt(x, y), z = zAt(x, y),
                            spill = kindOf(t) === 'ground' ? spillOf(t) : null;
                        v = spill?.cover >= 1 ? Math.max(z, Math.min(z + spill.depth, cut)) : z;
                        surfaces.set(k, v);
                    }
                    return v;
                },
                nw = new Float64Array(6); // (each neighbor's surfaceZ, by edge)
            
            // The features that stand up, among them, to cast shadows (see below): each of
            // their footprints {x, y (its middle, world units), q, r (its cell), top (meters:
            // as high as it's drawn), a (how much of its cell it covers), foot (the points
            // round it, world units), head (its top's, as much smaller as it tapers)}
            const tall = [],
                // (And the decks of the ramps and bridges among them, each {x, y (its middle,
                // world units), corners ([x, y, z]...: see RenderCells.deckCorners)}, whose
                // shadows are their decks moved away from the light as far as each corner
                // stands over what's under it)
                decks = [];
            if (shadows) {
                for (const {x, y} of cells) {
                    // (Out of sight, as it was last seen: see Fixtures.seenFixtureOn)
                    const f = game.seenFixtureOn(x, y), kind = f && game.fixtureType(f);
                    if (kind?.ramp && f.revealedAt != null) {
                        const [wx, wy] = pkg.hex.center(x, y);
                        decks.push({x:wx, y:wy, corners:deckCorners(f)});
                        continue;
                    }
                    if (!kind || f.type !== FIXTURE_FEATURE || f.revealedAt == null || !(game.fixtureHeight(f) > 0)) continue;
                    const [wx, wy] = pkg.hex.center(x, y),
                        a = Math.min(1, Math.max(0, (game.fixtureValue(f, 'coverage') ?? 100) / 100));
                    if (a <= 0) continue;
                    for (const [foot, h] of footprintsOf(f, kind)) {
                        const z0 = zAt(x, y), top = Math.min(z0 + h, cut),
                            k = 1 - kind.taper * Math.max(0, top - z0) / h;
                        tall.push({x:wx, y:wy, q:x, r:y, top, a,
                            foot:foot.map(([px, py]) => [wx + px, wy + py]),
                            head:foot.map(([px, py]) => [wx + px * k, wy + py * k])});
                    }
                }
            }
            const far = cells.map(c => {
                    const [wx, wy] = pkg.hex.center(c.x, c.y);
                    return (wx - camX) ** 2 + (wy - camY) ** 2;
                }),
                order = cells.map((c, i) => i).sort((a, b) => far[b] - far[a]).map(i => cells[i]);
            for (const {x, y} of order) {
                const z = zAt(x, y),
                    [wx, wy] = pkg.hex.center(x, y);
                let low = z;
                for (let e = 0; e < 6; e++) {
                    const [dx, dy] = pkg.hex.dirs[e];
                    low = Math.min(low, nz[e] = zAt(x + dx, y + dy));
                    nw[e] = surfaceZ(x + dx, y + dy);
                }
                // (Not one off the screen, even as far in as it, or one next to it, reaches)
                const sl = s * scaleAt(low), r = sl * HEX_RADIUS,
                    lx = W2 + (wx - camX) * sl, ly = H2 + (wy - camY) * sl;
                if (lx + r < 0 || lx - r > W || ly + r < 0 || ly - r > H) continue;
                // (Out of sight, as it was last seen: see Terrain.seenTerrainAt)
                const t = game.seenTerrainAt(x, y),
                    key = pkg.cellKey(x, y),
                    // (Out of sight, as it was last seen: see Fixtures.seenFixtureOn)
                    fixture = game.seenFixtureOn(x, y, key),
                    port = teleporters.get(key),
                    // (What lies on it: out of sight, as it was last seen, see
                    // Items.seenGroundAt)
                    lying = game.seenGroundAt(x, y, key),
                    marks = V.marks?.get(key),
                    kind = kindOf(t),
                    wall = kind === 'wall',
                    hole = kind === 'hole',
                    solid = wall ? game.solidOf(t) : null,
                    column = kind === 'ground' ? game.columnOf(t) : null,
                    surface = wall ? null : game.surfaceOf(t),
                    sk = s * scaleAt(z),
                    cx = W2 + (wx - camX) * sk,
                    cy = H2 + (wy - camY) * sk,
                    // Its own color (null: plain ground's), how see-through it's drawn, and
                    // what lies on it, a column's surface (if not plain)
                    // (What's spilled on it, drawn as a blob over what's under it: see
                    // spillOf)
                    spill = !wall && !hole ? spillOf(t) : null,
                    seen = spill ? spill.under : surface,
                    own = wall ? dataColor(solid?.fillColor, '--solid') :
                        hole ? dataColor(surface?.fillColor, '--hole') :
                            column ? dataColor(column.fillColor, '--solid') :
                                t && seen !== plain ? dataColor(seen?.fillColor, '--bg') : null,
                    alpha = wall ? solidFillAlpha(solid) : 1,
                    over = column && seen !== plain ? dataColor(seen?.fillColor, '--bg') : null,
                    // (The floor and the visited tint, under what isn't opaque)
                    under = !own || alpha < 1 || rgbaOf(own)[3] < 1,
                    tinted = under && !!visited?.size && visited.has(quadKey(quads, x - fx, y - fy)),
                    m = kind === 'ground' && t?.top ? t.top / STEPS : 0,
                    tint = m && Math.sign(m) * Math.min(RELIEF_TINT_MAX, RELIEF_TINT * Math.abs(m)),
                    // Out of sight: each color it's drawn in under the fog
                    // (veil), or with something on it (or a wall's damage), its top and sides,
                    // as drawn, to dim over all of it after
                    dim = !inSight(x, y),
                    on = fixture || port || lying || marks || wall && t.hp < (solid?.hp ?? t.hp),
                    sides = dim && on ? [] : null;
                veil = dim && !on ? fog : null;
                for (let c = 0; c < 6; c++) {
                    pts[2 * c] = W2 + (wx + CORNERS[c][0] - camX) * sk;
                    pts[2 * c + 1] = H2 + (wy + CORNERS[c][1] - camY) * sk;
                }
                
                // Its sides (down to a liquid's surface: none within it)
                if (low < z) {
                    let base = null;
                    for (let e = 0; e < 6; e++) {
                        const zn = nw[e];
                        if (z - zn < 0.01) continue;
                        // (Facing the camera: toward the middle of the view)
                        const [nx, ny] = NORMALS[e];
                        if (nx * (camX - wx - nx / 2) + ny * (camY - wy - ny / 2) <= 0) continue;
                        const skn = s * scaleAt(zn),
                            [ox, oy] = CORNERS[e], [qx, qy] = CORNERS[(e + 1) % 6],
                            ax = wx + ox - camX, ay = wy + oy - camY,
                            bx = wx + qx - camX, by = wy + qy - camY;
                        // (Not one too thin to see)
                        if ((sk - skn) * Math.hypot((ax + bx) / 2, (ay + by) / 2) < 0.5) continue;
                        const quad = [W2 + ax * sk, H2 + ay * sk, W2 + bx * sk, H2 + by * sk,
                            W2 + bx * skn, H2 + by * skn, W2 + ax * skn, H2 + ay * skn];
                        ctx.beginPath();
                        ctx.moveTo(quad[0], quad[1]);
                        ctx.lineTo(quad[2], quad[3]);
                        ctx.lineTo(quad[4], quad[5]);
                        ctx.lineTo(quad[6], quad[7]);
                        ctx.closePath();
                        base ??= topColor(under ? floor : '', tinted, own, alpha, over, 0);
                        ctx.fillStyle = tone(sideColor(base, e));
                        ctx.fill();
                        if (record) V.addDrawn(x, y, quad);
                        sides?.push(quad);
                    }
                }
                
                // Its top (half a pixel bigger, so neighbors' fills overlap rather than
                // leave a seam)
                topPath(pts, cx, cy, 1 + 0.5 / (sk * HEX_RADIUS));
                // (A cut face where it's cut off, see View.cutZ, and on every
                // wall but a level bridge's row, drawn at the ground: a wall goes up to the
                // ceiling, so its top's never one to stand on)
                const top = topColor(under ? floor : '', tinted, own, alpha, over, tint),
                    cutFace = wall ? solid?.id !== pkg.bridges.BRIDGE_SOLID :
                        z >= cut - 1e-9 && heightOf(x, y) > z + 1e-9;
                ctx.fillStyle = tone(cutFace ? cutColor(top) : top);
                ctx.fill();
                if (record) V.addDrawn(x, y, pts);
                // What's spilled on it, as a blob (under the fog, faded as much as the fog
                // covers); covering it all, at its top (a pool's surface, not the floor of its
                // basin), but not over where it's cut off
                // (How high its top is: the liquid's, covering it all)
                const zl = spill?.cover >= 1 ? Math.max(z, Math.min(z + spill.depth, cut)) : z,
                    skl = zl > z ? s * scaleAt(zl) : sk,
                    // (In sight, bubbles drifting on it the way it runs, if they're on: see
                    // drawBubbles; not where it's cut off)
                    current = spill && !dim && BUBBLES.on && zl < cut ? game.world.currents.get(key) : null,
                    flow = current ? {current, now} : null;
                if (spill) {
                    if (zl > z) {
                        const cxl = W2 + (wx - camX) * skl,
                            cyl = H2 + (wy - camY) * skl,
                            ptsl = new Array(12);
                        for (let c = 0; c < 6; c++) {
                            ptsl[2 * c] = W2 + (wx + CORNERS[c][0] - camX) * skl;
                            ptsl[2 * c + 1] = H2 + (wy + CORNERS[c][1] - camY) * skl;
                        }
                        drawSpill(spill, key, x, y, ptsl, cxl, cyl, skl, veil ? 1 - rgbaOf(veil)[3] : 1, flow);
                    } else {
                        drawSpill(spill, key, x, y, pts, cx, cy, sk, veil ? 1 - rgbaOf(veil)[3] : 1, flow);
                    }
                }
                
                // The shadows on it (not on a wall: its top is where it's cut off, or its map's
                // ceiling, see View.cutZ): alpha (how much its caster covers) -> [shapes]; of
                // the cells round it that stand higher, and of the features that do (each its
                // footprint swept away from the light: see tall), on it too, and of what lies
                // on it (see RenderCells.groundShadows), all merged, so what's in one shadow
                // casts none darker there (Maynard, 12-13: see fillShades); on the liquid that
                // covers it, if any, from as high as that is
                // (Whether what lies on it, if it isn't on a ramp's deck, has its shadows drawn
                // with them: see drawGround)
                const deck = fixture?.revealedAt != null && game.fixtureType(fixture).ramp,
                    groundShaded = shadows && !wall && !!lying && !deck,
                    // (How it's drawn, worked out once: see RenderCells.planGround)
                    plan = lying && !wall && !deck ? planGround(lying) : undefined;
                // (What lies flat on it, under the shadows that fall on it: Maynard, 12-18, a
                // coin's too)
                plan?.under();
                if ((near.length || groundShaded) && !wall) {
                    let shades = null;
                    for (const f of tall) {
                        const ox = f.x - wx, oy = f.y - wy, dz = f.top - zl;
                        if (dz < 0.05) continue;
                        const len = dz * SHADOW.length;
                        // (Not one too short to see, nor one that doesn't reach it, or falls
                        // past it either side)
                        const along = ox * ux + oy * uy;
                        if (len * skl < 1 || along > 2 * HEX_RADIUS || -along > len + 2 * HEX_RADIUS ||
                            Math.abs(ox * uy - oy * ux) > 2 * HEX_RADIUS) continue;
                        const swept = f.head.map(([px, py]) => [px + ux * len, py + uy * len]),
                            shape = cutToHex(hullOf([...f.foot, ...swept]), wx, wy);
                        if (shape.length < 3) continue;
                        shades ??= new Map();
                        if (!shades.has(f.a)) shades.set(f.a, []);
                        shades.get(f.a).push(shape);
                    }
                    for (const d of decks) {
                        const lens = d.corners.map(([, , dz]) => Math.max(0, dz - zl) * SHADOW.length),
                            len = Math.max(...lens);
                        // (Not one too short to see, nor one too far off to reach it)
                        if (len * skl < 1 || Math.hypot(d.x - wx, d.y - wy) > len + 2 * HEX_RADIUS) continue;
                        const shape = cutToHex(hullOf(d.corners.map(([px, py], i) => [px + ux * lens[i], py + uy * lens[i]])), wx, wy);
                        if (shape.length < 3) continue;
                        shades ??= new Map();
                        if (!shades.has(1)) shades.set(1, []);
                        shades.get(1).push(shape);
                    }
                    for (const [dq, dr, ox, oy] of near) {
                        const qx = x + dq,
                            qy = y + dr,
                            dz = zAt(qx, qy) - zl;
                        if (dz < 0.05) continue;
                        const len = dz * SHADOW.length;
                        // (Not one too short to see, nor one that doesn't reach it)
                        if (len * skl < 1 || -(ox * ux + oy * uy) > len + 2 * HEX_RADIUS) continue;
                        const ct = game.seenTerrainAt(qx, qy),
                            stands = kindOf(ct) === 'wall' ? game.solidOf(ct) : game.columnOf(ct),
                            a = (stands?.coverage ?? 100) / 100;
                        if (a <= 0 || stands?.id === pkg.bridges.BRIDGE_SOLID) continue;
                        const shape = cutToHex(sweep(wx + ox, wy + oy, ux * len, uy * len), wx, wy);
                        if (shape.length < 3) continue;
                        shades ??= new Map();
                        if (!shades.has(a)) shades.set(a, []);
                        shades.get(a).push(shape);
                    }
                    if (groundShaded) {
                        for (const [a, shapes] of groundShadows(lying, plan)) {
                            shades ??= new Map();
                            shades.set(a, [...shades.get(a) ?? [], ...shapes]);
                        }
                    }
                    if (shades) fillShades(shades, ([px, py]) => [W2 + (px - camX) * skl, H2 + (py - camY) * skl], tone(SHADOW.color));
                }
                
                // Its edges
                if (wall) {
                    const edges = pkg.hex.dirs.map(([dx, dy], e) => !sameTerrain(t, x + dx, y + dy) ||
                        Math.abs(nz[e] - z) >= 0.01);
                    drawWallOutline(pts, cx, cy, edges, tone(dataColor(solid?.borderColor, '--solid-edge')), sk);
                    drawDamage(t, t.hp, solid?.hp ?? t.hp, sk);
                } else if (!hole) {
                    if (grid && !dim) {
                        topPath(pts, cx, cy, 1);
                        ctx.strokeStyle = grid;
                        ctx.lineWidth = 1;
                        ctx.stroke();
                    }
                    // Its ledge marks, along the edges it's a climb down from (to open ground),
                    // down to a liquid's surface; none on a cell a liquid covers
                    let marked = false;
                    for (let e = 0; e < 6; e++) {
                        const [dx, dy] = pkg.hex.dirs[e], nx = x + dx, ny = y + dy;
                        if (zl > z || z - nw[e] <= stepHeight || !isKnown(nx, ny) ||
                            kindOf(game.seenTerrainAt(nx, ny)) !== 'ground' ||
                            !game.isClimb(game.climbRiseOf(x, y, nx, ny, stepper ? game.heightOf(stepper) : undefined), stepper)) continue;
                        const a = 2 * e, b = 2 * ((e + 1) % 6);
                        if (!marked) ctx.beginPath();
                        marked = true;
                        ctx.moveTo(pts[a], pts[a + 1]);
                        ctx.lineTo(pts[b], pts[b + 1]);
                    }
                    if (marked) {
                        ctx.lineWidth = Math.max(1.5, LEDGE_WIDTH * sk);
                        ctx.strokeStyle = tone(css('--ledge'));
                        ctx.stroke();
                    }
                }
                
                // What's on it, and its marks: a ramp's or a bridge's deck, what's on it and
                // its marks, over the board (see below)
                const ramp = fixture?.revealedAt != null && game.fixtureType(fixture).ramp ? fixture : null;
                if (ramp) {
                    onDecks.push({f:ramp, dim, lying, marks});
                    if (marks) V.marks.delete(key);
                }
                // (What lies on it first, under a fixture there: Maynard, 12-13)
                if (lying && !ramp) drawGround(lying, groundShaded, plan);
                if (fixture && !ramp) drawFixture(fixture, sides);
                if (port) drawTeleporter(port, now);
                // The clouds in the air over it, while it's in sight (see Gases.js): a haze of
                // each, stronger the denser it is
                const gases = dim ? null : game.gasAt(x, y);
                if (gases) {
                    for (const [id, n] of Object.entries(gases)) {
                        const gas = pkg.gases.get(id);
                        if (!gas) continue;
                        topPath(pts, cx, cy, 1);
                        ctx.globalAlpha = Math.min(GAS_ALPHA_MAX, GAS_ALPHA + GAS_ALPHA_PER * n);
                        ctx.fillStyle = gas.color;
                        ctx.fill();
                    }
                    ctx.globalAlpha = 1;
                }
                if (marks && !ramp) {
                    for (const [color, alpha, inset] of marks) {
                        topPath(pts, cx, cy, 1 - inset / (sk * HEX_RADIUS));
                        ctx.globalAlpha = alpha;
                        ctx.fillStyle = color;
                        ctx.fill();
                    }
                    ctx.globalAlpha = 1;
                    V.marks.delete(key);
                }
                
                // Out of sight, with something on it: dimmed over all of it, its sides and its
                // fixture's (sides holds them all), each part once
                if (sides) {
                    ctx.beginPath();
                    addPoly(pts);
                    for (const q of sides) addPoly(q);
                    ctx.fillStyle = fog;
                    ctx.fill();
                }
            }
            // The ramps' and bridges' decks (see Fixtures.js, ramp; RenderCells.drawDeck), over
            // the board, as the pieces are, so what's below them in nearer cells doesn't hide
            // them; then what's on them, their marks, and out of sight, dimmed, its sides too
            for (const {f, dim, lying, marks} of onDecks) {
                const faces = dim ? [] : null,
                    top = drawDeck(f, faces),
                    path = () => {
                        ctx.beginPath();
                        top.forEach(([sx, sy], i) => i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy));
                        ctx.closePath();
                    };
                if (lying) drawGround(lying);
                for (const [color, alpha] of marks ?? []) {
                    path();
                    ctx.globalAlpha = alpha;
                    ctx.fillStyle = color;
                    ctx.fill();
                }
                ctx.globalAlpha = 1;
                if (dim) {
                    ctx.beginPath();
                    for (const q of faces) addPoly(q);
                    ctx.fillStyle = fog;
                    ctx.fill();
                }
            }
            ctx.lineWidth = 1;
        };
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {
        drawTerrain,
        // (For the WebGL board: see RenderGL.js)
        spillOf, newSpills, piecesOf, drawSpill, fullSpillEdges, SPILL_EDGE, SPILL_EDGE_MIN_PX, SPILL_SHADE, topColor, quadKey, sameTerrain, RELIEF_TINT, RELIEF_TINT_MAX,
        kindOf:t => t ? (game.mapAt(t.x, t.y) ?? game.gameMap).classOf(t) : 'ground'
    });
})(hc);
