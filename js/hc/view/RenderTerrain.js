(pkg => {
    'use strict';
    
    /*  The terrain, drawn (see Render.js: drawBoard): each cell far to near, its sides, top,
        shadows, what's spilled on it and what stands on it. */
    const V = pkg.view,
        {ctx, game, cam, css, scaleAt, cellZ, heightOf, cutZ, focusZ} = V,
        
        {cfg:{SHADOW, PERSPECTIVE, GRID_MIN_SIZE}, FIXTURE_FEATURE, clamp, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        
        {
            CORNERS, HEX_APOTHEM, HEX_AREA, HEX_RADIUS, NORMALS, cutColor, cutToHex, dataColor,
            drawDamage, drawFixture, drawGround, drawTeleporter, fogged, footprintsOf, hullOf, polyArea,
            rgbaOf, shadowDir, sideColor, solidFillAlpha, sweep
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
        SPILL_LEVEL_EPS = 0.001, // how much higher (meters) the next cell has to be for it to wick up (see drawSpill)
        SPILL_POINTS = 40,
        
        // ---- Terrain ----
        // Whether (x, y) is a wall of the same solid as wall t, or a hole of the same kind as
        // hole t (t, a terrain record): those run together. (Open ground doesn't: each cell
        // has its grid lines, so distance can be judged across it.)
        sameTerrain = (t, x, y) => {
            const wall = game.isWallRecord(t);
            if (!wall && !game.isHoleRecord(t)) return false;
            const n = game.terrainAt(x, y);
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
                    perMm = pkg.TERRAIN_CELL_AREA * 1000,
                    parts = [];
                v = null;
                for (const [part, ml] of Object.entries(t.mix)) {
                    const spill = pkg.items.get(part)?.spill,
                        mm = ml / perMm;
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
            SPILL_EDGE_MIN_PX. */
        drawSpill = (spill, key, x, y, pts, cx, cy, sk, alpha) => {
            const full = spill.cover >= 1,
                lit = SPILL_EDGE * sk >= SPILL_EDGE_MIN_PX;
            if (!full && 2 * Math.sqrt(blobShare(spill.cover) * HEX_AREA / Math.PI) * sk < SPILL_MIN_PX) return;
            const [ux, uy] = shadowDir(),
                light = `rgba(255,255,255,${SPILL_SHADE})`,
                dark = `rgba(0,0,0,${SPILL_SHADE})`,
                game = pkg.app.game,
                // (How high it lies, meters: the cell's ground and its depth)
                level = (game.terrainAt(x, y)?.top ?? 0) / STEPS + spill.depth,
                f = 1 - SPILL_EDGE / HEX_APOTHEM,
                // Whether the cell across edge e stands higher than it (see above)
                above = e => {
                    const [dx, dy] = pkg.hex.dirs[e],
                        t = game.terrainAt(x + dx, y + dy);
                    return game.isWallRecord(t) || !game.isHoleRecord(t) && (t?.top ?? 0) / STEPS > level + SPILL_LEVEL_EPS;
                },
                // How edge e faces the light (1 toward it, -1 away), or 0 if it's side on to it
                facing = e => {
                    const [nx, ny] = NORMALS[e], lit = -(nx * ux + ny * uy);
                    return Math.abs(lit) < 0.25 ? 0 : Math.sign(lit);
                },
                // The band along edge e, inside the cell
                strip = e => {
                    const [ax, ay] = CORNERS[e], [bx, by] = CORNERS[(e + 1) % 6];
                    ctx.moveTo(cx + ax * sk, cy + ay * sk);
                    ctx.lineTo(cx + bx * sk, cy + by * sk);
                    ctx.lineTo(cx + bx * f * sk, cy + by * f * sk);
                    ctx.lineTo(cx + ax * f * sk, cy + ay * f * sk);
                    ctx.closePath();
                };
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.fillStyle = spill.color;
            if (full) {
                topPath(pts, cx, cy, 1 + 0.5 / (sk * HEX_RADIUS));
                ctx.fill();
                if (!lit) {
                    ctx.restore();
                    return;
                }
                for (let e = 0; e < 6; e++) {
                    const way = facing(e);
                    if (!way) continue;
                    const [dx, dy] = pkg.hex.dirs[e],
                        next = spillOf(game.terrainAt(x + dx, y + dy));
                    if (next?.cover >= 1 && next.main === spill.main) continue;
                    ctx.beginPath();
                    strip(e);
                    ctx.fillStyle = (above(e) ? -way : way) > 0 ? light : dark;
                    ctx.fill();
                }
            } else {
                const blob = blobOf(key, spill.cover),
                    path = (ox, oy) => {
                        blob.forEach(([px, py], i) => {
                            const X = cx + (px + ox) * sk, Y = cy + (py + oy) * sk;
                            if (i) {
                                ctx.lineTo(X, Y);
                            } else {
                                ctx.moveTo(X, Y);
                            }
                        });
                        ctx.closePath();
                    };
                ctx.beginPath();
                path(0, 0);
                ctx.fill();
                if (!lit) {
                    ctx.restore();
                    return;
                }
                ctx.clip();
                // (Where it touches an edge with higher ground across it, lit the other way:
                // left out of its own light and shade, then a band along that edge)
                const wicks = [0, 1, 2, 3, 4, 5].filter(e => facing(e) && above(e));
                ctx.save();
                if (wicks.length) {
                    ctx.beginPath();
                    ctx.rect(-1e6, -1e6, 2e6, 2e6);
                    for (const e of wicks) strip(e);
                    ctx.clip('evenodd');
                }
                // (Its edge facing the light: what moving it away from the light uncovers;
                // and facing away, toward)
                for (const [way, shade] of [[1, light], [-1, dark]]) {
                    ctx.beginPath();
                    path(0, 0);
                    path(way * ux * SPILL_EDGE, way * uy * SPILL_EDGE);
                    ctx.fillStyle = shade;
                    ctx.fill('evenodd');
                }
                ctx.restore();
                for (const e of wicks) {
                    ctx.beginPath();
                    strip(e);
                    ctx.fillStyle = facing(e) > 0 ? dark : light;
                    ctx.fill();
                }
            }
            ctx.restore();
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
            all of it, its sides too (with nothing on it, each color it's drawn in under the
            fog instead, see fogged: the same, with a fill less). isKnown: whether a cell is;
            inSight, whether it's
            in sight. With record, each top and side drawn is kept for the pointer (see
            View.drawn). */
        drawTerrain = (cells, isKnown, inSight, src, shadows, record, now) => {
            if (!cells.length) return;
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
                {fixtures, teleporters, ground} = game.world,
                pts = new Float64Array(12),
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
            };
            
            // The features that stand up, among them, to cast shadows (see below): each of
            // their footprints {x, y (its middle, world units), q, r (its cell), top (meters:
            // as high as it's drawn), a (how much of its cell it covers), foot (the points
            // round it, world units), head (its top's, as much smaller as it tapers)}
            const tall = [];
            if (shadows) {
                for (const {x, y} of cells) {
                    const f = fixtures.get(pkg.cellKey(x, y)), kind = f && game.fixtureType(f);
                    if (!kind || f.type !== FIXTURE_FEATURE || f.revealedAt == null || !(kind.height > 0)) continue;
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
                }
                // (Not one off the screen, even as far in as it, or one next to it, reaches)
                const sl = s * scaleAt(low), r = sl * HEX_RADIUS,
                    lx = W2 + (wx - camX) * sl, ly = H2 + (wy - camY) * sl;
                if (lx + r < 0 || lx - r > W || ly + r < 0 || ly - r > H) continue;
                const t = game.terrainAt(x, y),
                    key = pkg.cellKey(x, y),
                    fixture = fixtures.get(key),
                    port = teleporters.get(key),
                    lying = ground.get(key),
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
                
                // Its sides
                if (low < z) {
                    let base = null;
                    for (let e = 0; e < 6; e++) {
                        const zn = nz[e];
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
                if (spill) {
                    const zl = spill.cover >= 1 ? Math.max(z, Math.min(z + spill.depth, cut)) : z;
                    if (zl > z) {
                        const skl = s * scaleAt(zl),
                            cxl = W2 + (wx - camX) * skl,
                            cyl = H2 + (wy - camY) * skl,
                            ptsl = new Array(12);
                        for (let c = 0; c < 6; c++) {
                            ptsl[2 * c] = W2 + (wx + CORNERS[c][0] - camX) * skl;
                            ptsl[2 * c + 1] = H2 + (wy + CORNERS[c][1] - camY) * skl;
                        }
                        drawSpill(spill, key, x, y, ptsl, cxl, cyl, skl, veil ? 1 - rgbaOf(veil)[3] : 1);
                    } else {
                        drawSpill(spill, key, x, y, pts, cx, cy, sk, veil ? 1 - rgbaOf(veil)[3] : 1);
                    }
                }
                
                // The shadows on it (not on a wall: its top is where it's cut off, or its map's
                // ceiling, see View.cutZ): alpha (how much its caster covers) -> [shapes]; of
                // the cells round it that stand higher, and of the features that do (each its
                // footprint swept away from the light: see tall), on it too
                if (near.length && !wall) {
                    let shades = null;
                    for (const f of tall) {
                        const ox = f.x - wx, oy = f.y - wy, dz = f.top - z;
                        if (dz < 0.05) continue;
                        const len = dz * SHADOW.length;
                        // (Not one too short to see, nor one that doesn't reach it, or falls
                        // past it either side)
                        const along = ox * ux + oy * uy;
                        if (len * sk < 1 || along > 2 * HEX_RADIUS || -along > len + 2 * HEX_RADIUS ||
                            Math.abs(ox * uy - oy * ux) > 2 * HEX_RADIUS) continue;
                        const swept = f.head.map(([px, py]) => [px + ux * len, py + uy * len]),
                            shape = cutToHex(hullOf([...f.foot, ...swept]), wx, wy);
                        if (shape.length < 3) continue;
                        shades ??= new Map();
                        if (!shades.has(f.a)) shades.set(f.a, []);
                        shades.get(f.a).push(shape);
                    }
                    for (const [dq, dr, ox, oy] of near) {
                        const qx = x + dq,
                            qy = y + dr,
                            dz = zAt(qx, qy) - z;
                        if (dz < 0.05) continue;
                        const len = dz * SHADOW.length;
                        // (Not one too short to see, nor one that doesn't reach it)
                        if (len * sk < 1 || -(ox * ux + oy * uy) > len + 2 * HEX_RADIUS) continue;
                        const ct = game.terrainAt(qx, qy),
                            stands = kindOf(ct) === 'wall' ? game.solidOf(ct) : game.columnOf(ct),
                            a = (stands?.coverage ?? 100) / 100;
                        if (a <= 0 || stands?.id === pkg.bridges.BRIDGE_SOLID) continue;
                        const shape = cutToHex(sweep(wx + ox, wy + oy, ux * len, uy * len), wx, wy);
                        if (shape.length < 3) continue;
                        shades ??= new Map();
                        if (!shades.has(a)) shades.set(a, []);
                        shades.get(a).push(shape);
                    }
                    if (shades) {
                        ctx.fillStyle = tone(SHADOW.color);
                        for (const [a, shapes] of shades) {
                            ctx.beginPath();
                            for (const shape of shapes) {
                                shape.forEach(([px, py], i) => {
                                    const X = W2 + (px - camX) * sk, Y = H2 + (py - camY) * sk;
                                    if (i) {
                                        ctx.lineTo(X, Y);
                                    } else {
                                        ctx.moveTo(X, Y);
                                    }
                                });
                                ctx.closePath();
                            }
                            ctx.globalAlpha = a;
                            ctx.fill();
                        }
                        ctx.globalAlpha = 1;
                    }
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
                    // Its ledge marks, along the edges it's a climb down from (to open ground)
                    let marked = false;
                    for (let e = 0; e < 6; e++) {
                        const [dx, dy] = pkg.hex.dirs[e], nx = x + dx, ny = y + dy;
                        if (z - nz[e] <= stepHeight || !isKnown(nx, ny) ||
                            kindOf(game.terrainAt(nx, ny)) !== 'ground' ||
                            !game.isClimb(game.riseOf(x, y, nx, ny), stepper)) continue;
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
                
                // What's on it, and its marks
                if (fixture) drawFixture(fixture);
                if (port) drawTeleporter(port, now);
                if (lying) drawGround(lying);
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
                if (marks) {
                    for (const [color, alpha, inset] of marks) {
                        topPath(pts, cx, cy, 1 - inset / (sk * HEX_RADIUS));
                        ctx.globalAlpha = alpha;
                        ctx.fillStyle = color;
                        ctx.fill();
                    }
                    ctx.globalAlpha = 1;
                    V.marks.delete(key);
                }
                
                // Out of sight, with something on it: dimmed over all of it
                if (sides) {
                    topPath(pts, cx, cy, 1);
                    for (const q of sides) {
                        ctx.moveTo(q[0], q[1]);
                        ctx.lineTo(q[2], q[3]);
                        ctx.lineTo(q[4], q[5]);
                        ctx.lineTo(q[6], q[7]);
                        ctx.closePath();
                    }
                    ctx.fillStyle = fog;
                    ctx.fill();
                }
            }
            ctx.lineWidth = 1;
        };
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {drawTerrain});
})(hc);
