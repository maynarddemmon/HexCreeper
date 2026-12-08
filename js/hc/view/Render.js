(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        V = pkg.view,
        {
            ctx, game, cam, css, worldToScreen, screenToWorld, scaleAt, cellZ, heightOf, cutZ, focusZ,
            cellCenter, cellCorners, inView, addCellPath, strokeRegion, sameCell, draw, fillCell
        } = V,
        
        {
            cfg:{
                PIECE_R, CORE_BORDER, RING_GAP, ANIM, SHADOW, PERSPECTIVE, HEADER_HEIGHT, FOOTER_HEIGHT,
                MISSILE, TELEPORTER, GRID_MIN_SIZE
            },
            FIXTURE_HEAL, FIXTURE_FEATURE,
            PIECE_TYPES,
            AP_UNIT, VITAL_UNIT, ICON_DIR, hexDist, clamp, TERRAIN_STEPS_PER_METER:STEPS
        } = pkg,
        
        FX_MS = 650,                 // how long an effect plays, unless it says (its dur)
        STAT_POINTS_ICON = 'circle-arrow-up', // over a piece of yours with stat points to spend
        LEVEL_UP_RINGS = 3,
        ENEMY_ARROW_SIZE = 0.75,     // an off-board enemy squad's arrow, of your core's
        ORIGIN_ARROW_SIZE = 0.75,    // and the map's origin's
        // The board as you see it, in pixels in from each edge of the canvas: the header
        // and footer lie over the top and bottom of it. Off-board arrows show for what's
        // outside it, and run along its edges, ARROW_INSET further in.
        BOARD_INSET_TOP = HEADER_HEIGHT,
        BOARD_INSET_RIGHT = 0,
        BOARD_INSET_BOTTOM = FOOTER_HEIGHT,
        BOARD_INSET_LEFT = 0,
        ARROW_INSET = 22,
        ARROW_DIST_GAP = 22,         // an arrow's distance, this far back from it (times its size)
        ARROW_DIST_FONT = 12,
        
        // Where a heal or harm tile's magnitude goes, from its center, in cells (and
        // its other numbers, mirrored; see drawTileLabels).
        TILE_LABEL_OFFSET = [0.3, 0.32],
        
        // A see-through solid's fill is drawn as see-through as it is, but at least this
        // strong, so it still shows (its edges are drawn in full).
        SOLID_MIN_FILL = 0.25,
        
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
        
        // How thick a door is drawn (see footprintsOf), in world units (a hex is one across)
        DOOR_THICK = 0.12,
        SPILL_SHADE = 0.3,
        SPILL_POINTS = 40,
        
        // How much of what's drawn over the board shows on a cell out of sight, as a cell
        // shows through the fog's dimming (--fog: 60% black)
        FOG_DIM = 0.4,
        
        // A side (in perspective: see drawTerrain) is drawn darker than its top by
        // SIDE_DARK, then lit, toward white, by up to SIDE_LIGHT where it faces the light,
        // or shaded, toward black, by up to SIDE_SHADE where it faces away from it, the more
        // the more squarely (see sideColor).
        SIDE_DARK = 0.15,
        SIDE_LIGHT = 0.3,
        SIDE_SHADE = 0.45,
        
        // Where a cell's cut off (see View.cutZ), and on a wall, which goes up to the
        // ceiling, its top is drawn as it would be, CUT_SHADE as bright, so it reads as going
        // on up (see cutColor).
        CUT_SHADE = 0.4,
        
        // A color from data (any CSS color, or a --variable), or the fallback --variable.
        dataColor = (c, fallback) => c ? (c.startsWith('--') ? css(c) : c) : css(fallback),
        
        // Status effect icons (see drawEffects): an effect kind's icon, one of img/icons'
        // (Lucide's, drawn on a 24 by 24 grid), by name, as a Path2D to stroke, once it's
        // loaded (undefined until then, null if it can't be).
        iconPaths = new Map(),
        iconPath = name => {
            if (!iconPaths.has(name)) {
                iconPaths.set(name, undefined);
                fetch(ICON_DIR + name + '.svg').then(r => r.ok ? r.text() : Promise.reject(new Error(r.status))).then(text => {
                    iconPaths.set(name, svgPath(text));
                    draw();
                }, err => {
                    iconPaths.set(name, null);
                    console.error('Bad icon', name, err);
                });
            }
            return iconPaths.get(name);
        },
        
        // An SVG icon's shapes (path, circle, ellipse, line, rect, polyline, polygon) as one
        // Path2D.
        svgPath = text => {
            const path = new Path2D(),
                svg = new DOMParser().parseFromString(text, 'image/svg+xml').documentElement,
                n = (el, a) => Number(el.getAttribute(a) ?? 0);
            for (const el of svg.children) {
                const tag = el.tagName;
                if (tag === 'path') {
                    path.addPath(new Path2D(el.getAttribute('d')));
                } else if (tag === 'circle' || tag === 'ellipse') {
                    const rx = n(el, tag === 'circle' ? 'r' : 'rx'),
                        ry = n(el, tag === 'circle' ? 'r' : 'ry');
                    path.moveTo(n(el, 'cx') + rx, n(el, 'cy'));
                    path.ellipse(n(el, 'cx'), n(el, 'cy'), rx, ry, 0, 0, Math.PI * 2);
                } else if (tag === 'line') {
                    path.moveTo(n(el, 'x1'), n(el, 'y1'));
                    path.lineTo(n(el, 'x2'), n(el, 'y2'));
                } else if (tag === 'rect') {
                    path.roundRect(n(el, 'x'), n(el, 'y'), n(el, 'width'), n(el, 'height'), n(el, 'rx'));
                } else if (tag === 'polyline' || tag === 'polygon') {
                    const pts = (el.getAttribute('points') ?? '').trim().split(/[\s,]+/).map(Number);
                    for (let i = 0; i + 1 < pts.length; i += 2) {
                        if (i) {
                            path.lineTo(pts[i], pts[i + 1]);
                        } else {
                            path.moveTo(pts[i], pts[i + 1]);
                        }
                    }
                    if (tag === 'polygon') path.closePath();
                }
            }
            return path;
        },
        
        // How strongly a solid of the subtype is filled: by its opacity (Solids.js).
        solidFillAlpha = solid => Math.max(SOLID_MIN_FILL, (solid?.opacity ?? 100) / 100),
        
        // ---- Shadows (cfg.SHADOW, from data/environs.json5) ----
        // One light, so every shadow falls the same way: away from it, at SHADOW.angle.
        
        // Where shadows fall, as a unit vector on the screen
        shadowDir = () => {
            const a = SHADOW.angle * Math.PI / 180;
            return [Math.cos(a), Math.sin(a)];
        },
        
        // A hex's corners, from its middle, in world units (see hex.corners); the way out of
        // each of its edges, a unit long (edge i joins corners i and i + 1, toward the cell
        // hex.dirs[i] from it, a unit away); and how far its corners are from its middle.
        CORNERS = pkg.hex.corners(0, 0),
        NORMALS = pkg.hex.dirs.map(([dx, dy]) => pkg.hex.center(dx, dy)),
        HEX_RADIUS = Math.hypot(...CORNERS[0]),
        // (How far its edges are from its middle, and how big it is, in world units)
        HEX_APOTHEM = HEX_RADIUS * Math.sqrt(3) / 2,
        HEX_AREA = 3 * HEX_RADIUS * HEX_APOTHEM,
        
        // The convex hull of points ([[x, y]...]), round it in order
        hullOf = points => {
            const pts = [...points].sort((a, b) => a[0] - b[0] || a[1] - b[1]),
                turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
                chain = list => {
                    const out = [];
                    for (const p of list) {
                        while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
                        out.push(p);
                    }
                    return out.slice(0, -1);
                };
            return [...chain(pts), ...chain([...pts].reverse())];
        },
        
        // The area of polygon poly ([[x, y]...]), in its units
        polyArea = poly => {
            let a = 0;
            for (let i = 0; i < poly.length; i++) {
                const [x0, y0] = poly[i], [x1, y1] = poly[(i + 1) % poly.length];
                a += x0 * y1 - x1 * y0;
            }
            return Math.abs(a) / 2;
        },
        
        /*  The shadow of the hex in the middle of world point (x, y), cast (ox, oy): the hull
            of it and itself moved that far, [[x, y]...], round the way its corners go. Each
            corner is where it is, moved, or both, where its edges turn from facing away
            from the move to facing it. */
        sweep = (x, y, ox, oy) => {
            const out = [];
            for (let c = 0; c < 6; c++) {
                const [bx, by] = NORMALS[(c + 5) % 6], [ax, ay] = NORMALS[c],
                    before = bx * ox + by * oy > 0,
                    after = ax * ox + ay * oy > 0,
                    px = x + CORNERS[c][0],
                    py = y + CORNERS[c][1];
                if (!before) out.push([px, py]);
                if (before || after) out.push([px + ox, py + oy]);
                if (before && !after) out.push([px, py]);
            }
            return out;
        },
        
        // (Which side of each of a hex's edges its middle is on, as cutToHex works it out)
        HEX_INSIDE = Math.sign(
            (CORNERS[1][0] - CORNERS[0][0]) * -CORNERS[0][1] - (CORNERS[1][1] - CORNERS[0][1]) * -CORNERS[0][0]
        ),
        
        /*  Polygon poly ([[x, y]...], convex), cut to the hex in the middle of world point
            (x, y). */
        cutToHex = (poly, x, y) => {
            let out = poly;
            for (let e = 0; e < 6 && out.length > 2; e++) {
                const [ox, oy] = CORNERS[e], [qx, qy] = CORNERS[(e + 1) % 6],
                    ex = qx - ox,
                    ey = qy - oy,
                    ax = x + ox,
                    ay = y + oy,
                    side = ([px, py]) => HEX_INSIDE * (ex * (py - ay) - ey * (px - ax)),
                    was = out;
                out = [];
                for (let i = 0; i < was.length; i++) {
                    const a = was[i], b = was[(i + 1) % was.length], sa = side(a), sb = side(b);
                    if (sa >= 0) out.push(a);
                    if ((sa >= 0) !== (sb >= 0)) {
                        const f = sa / (sa - sb);
                        out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
                    }
                }
            }
            return out;
        },
        
        // ---- Colors ----
        /*  A color the canvas takes (any CSS color) as [r, g, b, a] (0 to 255, and a 0 to 1),
            as the canvas reads it back; each once. */
        colorCtx = document.createElement('canvas').getContext('2d'),
        rgbaCache = new Map(),
        rgbaOf = c => {
            let v = rgbaCache.get(c);
            if (!v) {
                colorCtx.fillStyle = '#000';
                colorCtx.fillStyle = c;
                const n = String(colorCtx.fillStyle);
                v = n.startsWith('#') ? [...[1, 3, 5].map(i => parseInt(n.slice(i, i + 2), 16)), 1] :
                    (n.match(/[\d.]+/g) ?? []).map(Number);
                while (v.length < 3) v.push(0);
                if (v.length < 4) v.push(1);
                rgbaCache.set(c, v);
            }
            return v;
        },
        
        /*  The color of a side under a top of color c, facing out of edge e of its cell (see
            NORMALS), in the light (see SIDE_DARK); each worked out once for each light. */
        sides = {angle:null, colors:new Map()},
        sideColor = (c, e) => {
            if (sides.angle !== SHADOW.angle) {
                sides.angle = SHADOW.angle;
                sides.colors.clear();
            }
            let six = sides.colors.get(c);
            if (!six) {
                const [r, g, b, a] = rgbaOf(c), [ux, uy] = shadowDir();
                six = NORMALS.map(([nx, ny]) => {
                    // (How squarely it faces the light, which comes from where shadows fall away from)
                    const lit = -(nx * ux + ny * uy),
                        [to, f] = lit > 0 ? [255, SIDE_LIGHT * lit] : [0, SIDE_SHADE * -lit],
                        tone = v => {
                            const dark = v * (1 - SIDE_DARK);
                            return Math.round(dark + (to - dark) * f);
                        };
                    return `rgba(${tone(r)},${tone(g)},${tone(b)},${a})`;
                });
                sides.colors.set(c, six);
            }
            return six[e];
        },
        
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
        
        // Once a solid or fixture at cell c is damaged (hp of maxHp left), a bar across its
        // middle shows how much it has left (s: a hex's size, in px, there).
        drawDamage = (c, hp, maxHp, s = cam.size) => {
            if (hp < maxHp && s >= 22) {
                const [cx, cy] = cellCenter(c.x, c.y),
                    w = s * 0.56,
                    h = Math.max(3, s * 0.06);
                ctx.fillStyle = css('--grid');
                ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
                ctx.fillStyle = css('--dmg');
                ctx.fillRect(cx - w / 2, cy - h / 2, w * Math.max(0, hp) / maxHp, h);
            }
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
            covers, 0 to 1: each one's depth over its full, added up), under (the surface t
            would have without them, drawn under it: blood on ice shows the ice)}; or null:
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
                        main:main.part, cover:Math.min(1, cover),
                        color:`rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a.toFixed(3)})`,
                        under:game.surfaceFrom(t.solid, rest, game.mapAt(t.x, t.y) ?? game.gameMap)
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
            same (its main fluid), which runs on from it. Zoomed out, not a blob less than
            SPILL_MIN_PX across, nor highlights and shadows thinner than SPILL_EDGE_MIN_PX. */
        drawSpill = (spill, key, x, y, pts, cx, cy, sk, alpha) => {
            const full = spill.cover >= 1,
                lit = SPILL_EDGE * sk >= SPILL_EDGE_MIN_PX;
            if (!full && 2 * Math.sqrt(blobShare(spill.cover) * HEX_AREA / Math.PI) * sk < SPILL_MIN_PX) return;
            const [ux, uy] = shadowDir(),
                light = `rgba(255,255,255,${SPILL_SHADE})`,
                dark = `rgba(0,0,0,${SPILL_SHADE})`;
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
                const f = 1 - SPILL_EDGE / HEX_APOTHEM,
                    game = pkg.app.game;
                for (let e = 0; e < 6; e++) {
                    const [nx, ny] = NORMALS[e],
                        lit = -(nx * ux + ny * uy);
                    if (Math.abs(lit) < 0.25) continue;
                    const [dx, dy] = pkg.hex.dirs[e],
                        next = spillOf(game.terrainAt(x + dx, y + dy));
                    if (next?.cover >= 1 && next.main === spill.main) continue;
                    const [ax, ay] = CORNERS[e], [bx, by] = CORNERS[(e + 1) % 6];
                    ctx.beginPath();
                    ctx.moveTo(cx + ax * sk, cy + ay * sk);
                    ctx.lineTo(cx + bx * sk, cy + by * sk);
                    ctx.lineTo(cx + bx * f * sk, cy + by * f * sk);
                    ctx.lineTo(cx + ax * f * sk, cy + ay * f * sk);
                    ctx.closePath();
                    ctx.fillStyle = lit > 0 ? light : dark;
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
                // (Its edge facing the light: what moving it away from the light uncovers;
                // and facing away, toward)
                for (const [way, shade] of [[1, light], [-1, dark]]) {
                    ctx.beginPath();
                    path(0, 0);
                    path(way * ux * SPILL_EDGE, way * uy * SPILL_EDGE);
                    ctx.fillStyle = shade;
                    ctx.fill('evenodd');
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
        
        /*  The color of a cut face (see View.cutZ), where top color c is cut off: c,
            CUT_SHADE as bright. Each worked out once. */
        cuts = new Map(),
        cutColor = c => {
            let v = cuts.get(c);
            if (!v) cuts.set(c, v = `rgb(${rgbaOf(c).slice(0, 3).map(n => Math.round(n * CUT_SHADE)).join(',')})`);
            return v;
        },
        
        /*  Color c under the fog's dimming (fog, its color, over it as if it were opaque; as
            see-through as c is): drawn over what's under the fog already, the same as c
            and then the fog over both (see drawTerrain). Each worked out once for each
            fog. */
        fogs = {fog:null, colors:new Map()},
        fogged = (c, fog) => {
            if (fogs.fog !== fog) {
                fogs.fog = fog;
                fogs.colors.clear();
            }
            let v = fogs.colors.get(c);
            if (!v) {
                const [r, g, b, a] = rgbaOf(c), [fr, fg, fb, fa] = rgbaOf(fog),
                    under = (x, f) => Math.round(x + (f - x) * fa);
                v = `rgba(${under(r, fr)},${under(g, fg)},${under(b, fb)},${a})`;
                fogs.colors.set(c, v);
            }
            return v;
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
                // covers)
                if (spill) drawSpill(spill, key, x, y, pts, cx, cy, sk, veil ? 1 - rgbaOf(veil)[3] : 1);
                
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
        },
        
        // A hex's size, in px, on cell (x, y)'s top, as it's drawn (bigger the higher, in
        // perspective: see View.scaleAt), for what's drawn on it.
        sizeAt = (x, y) => cam.size * scaleAt(cellZ(x, y)),
        
        // The angle (radians, on the board) of the way from a cell toward the one next to it
        // in direction d (see hex.dirs)
        dirAngle = d => {
            const [wx, wy] = pkg.hex.center(...pkg.hex.dirs[((d % 6) + 6) % 6]);
            return Math.atan2(wy, wx);
        },
        
        /*  The line feature t (its kind's, kind) is drawn along, as an angle (see dirAngle): a
            door's, along the wall it's in (as its sides: see Fixtures.js, orientable); a rect
            that faces a way, across its facing; one that doesn't, along the walls round it
            (two opposite each other), else toward one, else along the first direction. */
        axisOf = (t, kind) => {
            const f = t.facing ?? 0;
            if (kind.shape === 'door') return dirAngle(f + 2);
            if (kind.orientable) return dirAngle(f) + Math.PI / 2;
            const wallAt = d => {
                const [dx, dy] = pkg.hex.dirs[d % 6], n = game.terrainAt(t.x + dx, t.y + dy);
                return !!n && (game.mapAt(n.x, n.y) ?? game.gameMap).classOf(n) === 'wall';
            };
            for (let d = 0; d < 3; d++) if (wallAt(d) && wallAt(d + 3)) return dirAngle(d);
            for (let d = 0; d < 6; d++) if (wallAt(d)) return dirAngle(d);
            return 0;
        },
        
        /*  The footprints of feature t (its kind's, kind), each the points round it (world
            units, from its cell's middle), with how high it stands (meters; how much of its
            kind's height): [[points, height]]. One but for a door (see Fixtures.js, shape):
            shut, a thin box across its cell along the wall it's in, edge to edge; open, swung
            from that line's first end round into the cell's back half; barred, a shorter bar
            behind it, half as high. */
        footprintsOf = (t, kind) => {
            const size = kind.size, a = axisOf(t, kind), cos = Math.cos(a), sin = Math.sin(a),
                turn = pts => pts.map(([px, py]) => [px * cos - py * sin, px * sin + py * cos]),
                box = (half, deep) => turn([[-half, -deep], [half, -deep], [half, deep], [-half, deep]]),
                h = kind.height;
            switch (kind.shape) {
                case 'circle':
                    return [[Array.from({length:16}, (_, i) => {
                        const r = size * HEX_APOTHEM, u = 2 * Math.PI * i / 16;
                        return [r * Math.cos(u), r * Math.sin(u)];
                    }), h]];
                case 'square':
                    return [[box(0.75 * size * HEX_APOTHEM, 0.75 * size * HEX_APOTHEM), h]];
                case 'triangle':
                    return [[[0, 1, 2].map(i => {
                        const u = a - Math.PI / 2 + 2 * Math.PI * i / 3;
                        return [size * HEX_RADIUS * Math.cos(u), size * HEX_RADIUS * Math.sin(u)];
                    }), h]];
                case 'rect':
                    return [[box(size * HEX_APOTHEM, kind.depth * HEX_APOTHEM), h]];
                case 'door': {
                    const thick = DOOR_THICK / 2;
                    if (!t.state?.open) {
                        const out = [[box(HEX_APOTHEM, thick), h]];
                        if (t.state?.barred) {
                            // (Behind it: toward its back, the side its facing points away from)
                            const [bx, by] = pkg.hex.center(...pkg.hex.dirs[((t.facing ?? 0) + 3) % 6]),
                                off = 3 * thick / Math.hypot(bx, by);
                            const bar = box(0.6 * HEX_APOTHEM, thick / 2);
                            out.push([bar.map(([px, py]) => [px + bx * off, py + by * off]), h / 2]);
                        }
                        return out;
                    }
                    // (Swung round from its first end into the cell's back half)
                    const f = t.facing ?? 0,
                        [k1x, k1y] = pkg.hex.center(...pkg.hex.dirs[(f + 3) % 6]),
                        [k2x, k2y] = pkg.hex.center(...pkg.hex.dirs[(f + 4) % 6]),
                        back = Math.atan2(k1y + k2y, k1x + k2x),
                        [hx, hy] = [HEX_APOTHEM * cos, HEX_APOTHEM * sin],
                        bc = Math.cos(back), bs = Math.sin(back), len = 0.85 * 2 * HEX_APOTHEM;
                    return [[[[0, -thick], [len, -thick], [len, thick], [0, thick]]
                        .map(([px, py]) => [hx + px * bc - py * bs, hy + px * bs + py * bc]), h]];
                }
                default:
                    return [[CORNERS.map(([cx, cy]) => [cx * size, cy * size]), h]];
            }
        },
        
        /*  Color c (any CSS color), lit or shaded as a side facing the way (nx, ny) (a unit
            vector on the board) is (see sideColor, which does a hex's sides). */
        litColor = (c, nx, ny) => {
            const [r, g, b, a] = rgbaOf(c), [ux, uy] = shadowDir(),
                lit = -(nx * ux + ny * uy),
                [to, f] = lit > 0 ? [255, SIDE_LIGHT * lit] : [0, SIDE_SHADE * -lit],
                tone = v => {
                    const dark = v * (1 - SIDE_DARK);
                    return Math.round(dark + (to - dark) * f);
                };
            return `rgba(${tone(r)},${tone(g)},${tone(b)},${a})`;
        },
        
        /*  Draws a prism on cell (x, y): footprint foot (points round it, world units from its
            middle) on the cell's top, z0 (meters) up, standing h meters (none: flat), its top
            taper smaller (see Fixtures.js); cut off where the board is (see View.cutZ), its
            top then a cut face; its sides toward the camera (over the middle of the view)
            lit or shaded as the light has them (see litColor), its top in fill, edged in edge
            (lineWidth, px). Each top and side drawn kept for the pointer, as the cell's (see
            View.drawn). Returns its top's middle, on the screen, and a hex's size there. */
        drawPrism = (x, y, foot, z0, h, taper, fill, edge, lineWidth) => {
            const [wx, wy] = pkg.hex.center(x, y),
                full = z0 + h,
                z1 = Math.min(full, cutZ()),
                k = h > 0 ? 1 - taper * Math.max(0, z1 - z0) / h : 1,
                base = foot.map(([px, py]) => worldToScreen(wx + px, wy + py, z0)),
                top = foot.map(([px, py]) => worldToScreen(wx + px * k, wy + py * k, z1)),
                path = pts => {
                    ctx.beginPath();
                    pts.forEach(([sx, sy], i) => {
                        if (i) {
                            ctx.lineTo(sx, sy);
                        } else {
                            ctx.moveTo(sx, sy);
                        }
                    });
                    ctx.closePath();
                };
            if (z1 - z0 > 0.01) {
                // (A side shows if it turns the same way round on the screen as its footprint
                // does on the board, as its top does: a tapered one's, leaning back, can show
                // from above. Each edged in its own color, when it's drawn solid, so no seams
                // show between them.)
                const n = foot.length,
                    turns = pts => pts.reduce((v, [ax, ay], i) => {
                        const [bx, by] = pts[(i + 1) % pts.length];
                        return v + ax * by - bx * ay;
                    }, 0),
                    way = Math.sign(turns(foot)),
                    seams = ctx.globalAlpha === 1;
                for (let i = 0; i < n; i++) {
                    const quad = [base[i], base[(i + 1) % n], top[(i + 1) % n], top[i]];
                    if (turns(quad) * way <= 0) continue;
                    const [ax, ay] = foot[i], [bx, by] = foot[(i + 1) % n],
                        l = Math.hypot(bx - ax, by - ay) || 1,
                        // (Outward)
                        nx = (by - ay) / l * way,
                        ny = (ax - bx) / l * way;
                    path(quad);
                    ctx.fillStyle = litColor(fill, nx, ny);
                    ctx.fill();
                    if (seams) {
                        ctx.lineWidth = 1;
                        ctx.strokeStyle = ctx.fillStyle;
                        ctx.stroke();
                    }
                    V.addDrawn(x, y, quad.flat());
                }
            }
            path(top);
            ctx.fillStyle = full > z1 + 1e-9 ? cutColor(fill) : fill;
            ctx.fill();
            ctx.lineWidth = lineWidth;
            ctx.strokeStyle = edge;
            ctx.stroke();
            V.addDrawn(x, y, top.flat());
            return [worldToScreen(wx, wy, z1), cam.size * scaleAt(z1)];
        },
        
        // A feature (a fixture that does nothing when entered: see Fixtures.js) standing on
        // its cell, as high as its kind's height, in its kind's colors (else a solid's): each
        // of its footprints (see footprintsOf) a prism (see drawPrism); faint if it isn't in
        // the way (fainter still if it's been harvested, till it grows back: see
        // SkillUses.js); a keyhole (a dot in its edge color) on its top if it's locked; with
        // its HP bar once it's damaged.
        drawFeature = t => {
            const kind = game.fixtureType(t),
                fill = dataColor(kind.fillColor, '--solid'),
                edge = dataColor(kind.borderColor, '--solid-edge'),
                s = sizeAt(t.x, t.y),
                z0 = cellZ(t.x, t.y);
            ctx.globalAlpha = kind.shape === 'door' || game.fixtureBlocks(t.x, t.y) ? 1 :
                kind.harvest && !t.state?.grown ? 0.25 : 0.6;
            let topAt = null;
            for (const [foot, h] of footprintsOf(t, kind)) {
                const drawn = drawPrism(t.x, t.y, foot, z0, h, kind.taper, fill, edge, Math.max(1, s * 0.04));
                topAt ??= drawn;
            }
            ctx.globalAlpha = 1;
            if (t.state?.locked && topAt) {
                const [[cx, cy], ts] = topAt;
                ctx.beginPath();
                ctx.arc(cx, cy, Math.max(1.5, ts * 0.07), 0, 2 * Math.PI);
                ctx.fillStyle = edge;
                ctx.fill();
            }
            if (t.hp != null) drawDamage(t, t.hp, kind.hp ?? t.hp, s);
        },
        
        // A fixture (Fixtures.js): heal, harm or a feature, once it's revealed. Over its
        // tile.
        // A teleporter (see Teleporters.js): its hex tinted, and three open rings in it,
        // each smaller; on, they turn (at the time now), each the other way from the next,
        // with moves animated (see TELEPORTER: the frame asks to be drawn again, see
        // render); off, it's dim and they're still.
        drawTeleporter = (t, now) => {
            const s = sizeAt(t.x, t.y),
                [cx, cy] = cellCenter(t.x, t.y),
                spin = t.on && ANIM.on ? now / 1000 * TELEPORTER.SPIN * 2 * Math.PI : 0;
            if (spin) turning.on = true;
            ctx.save();
            if (!t.on) ctx.globalAlpha = 0.4;
            ctx.beginPath();
            addCellPath(t.x, t.y, 1);
            ctx.fillStyle = css('--teleporter-bg');
            ctx.fill();
            ctx.strokeStyle = css('--teleporter');
            ctx.lineWidth = Math.max(1, s * 0.035);
            for (let i = 0; i < 3; i++) {
                const r = s * (0.36 - i * 0.1), a = i * 2.1 + (i % 2 ? -spin : spin);
                ctx.beginPath();
                ctx.arc(cx, cy, r, a, a + Math.PI * 1.5);
                ctx.stroke();
            }
            ctx.restore();
        },
        
        drawFixture = t => {
            if (t.revealedAt != null && t.type === FIXTURE_FEATURE) {
                drawFeature(t);
            } else if (t.revealedAt != null) {
                const s = sizeAt(t.x, t.y),
                    [cx, cy] = cellCenter(t.x, t.y),
                    heal = t.type === FIXTURE_HEAL,
                    ink = css(heal ? '--heal' : '--harm');
                ctx.beginPath();
                addCellPath(t.x, t.y, 1);
                ctx.fillStyle = css(heal ? '--heal-bg' : '--harm-bg');
                ctx.fill();
                ctx.fillStyle = ink;
                if (heal) {
                    // A heart: two lobes meeting at a point below.
                    const w = s * 0.22 * 1.05;
                    ctx.beginPath();
                    ctx.moveTo(cx, cy + w * 0.95);
                    ctx.bezierCurveTo(cx - w * 1.45, cy + w * 0.1, cx - w * 0.95, cy - w * 1.1, cx, cy - w * 0.35);
                    ctx.bezierCurveTo(cx + w * 0.95, cy - w * 1.1, cx + w * 1.45, cy + w * 0.1, cx, cy + w * 0.95);
                    ctx.fill();
                } else {
                    // Harm: a drop of blood, pointed at the top and round below.
                    const arm = s * 0.22,
                        r = arm * 0.68,
                        by = cy + arm * 0.3,
                        tip = cy - arm * 1.1;
                    ctx.beginPath();
                    ctx.moveTo(cx, tip);
                    ctx.bezierCurveTo(cx + r * 0.3, by - r * 1.5, cx + r, by - r * 0.85, cx + r, by);
                    ctx.arc(cx, by, r, 0, Math.PI);
                    ctx.bezierCurveTo(cx - r, by - r * 0.85, cx - r * 0.3, by - r * 1.5, cx, tip);
                    ctx.fill();
                }
                if (s >= 22) drawFixtureLabels(t, cx, cy, s, ink);
            }
        },
        
        /*  The marker on a cell with things on the ground (see Items.js): a small bundle
            in its top left corner. */
        drawGround = g => {
            const s = sizeAt(g.x, g.y),
                [cx, cy] = cellCenter(g.x, g.y),
                [lx, ly] = TILE_LABEL_OFFSET,
                x = cx - lx * s,
                y = cy - ly * s,
                r = s * 0.11;
            ctx.beginPath();
            ctx.moveTo(x, y - r);
            ctx.lineTo(x + r, y);
            ctx.lineTo(x, y + r);
            ctx.lineTo(x - r, y);
            ctx.closePath();
            ctx.fillStyle = css('--item');
            ctx.fill();
            ctx.lineWidth = Math.max(1, s * 0.025);
            ctx.strokeStyle = css('--item-ink');
            ctx.stroke();
        },
        
        /*  A fixture's numbers, in its corners: its magnitude bottom right
            (once shown; all that's left, for a magnitude of the whole pool), what's left in
            it bottom left (with showPool; ∞ for an infinite pool) and, for a countdown, the
            turns left top right. */
        drawFixtureLabels = (t, cx, cy, s, ink) => {
            const [lx, ly] = TILE_LABEL_OFFSET,
                type = game.fixtureType(t),
                turnsLeft = game.turnsLeft(t),
                label = (text, x, y, align, baseline, size) => {
                    ctx.font = `700 ${Math.round(s * size)}px ui-sans-serif, system-ui, sans-serif`;
                    ctx.textAlign = align;
                    ctx.textBaseline = baseline;
                    ctx.fillText(text, x, y);
                };
            ctx.fillStyle = ink;
            if (t.shown) {
                label(String(t.magnitude ?? t.pool), cx + s * lx, cy + s * ly, 'right', 'bottom', 0.22);
            }
            ctx.globalAlpha = 0.75;
            if (type.showPool) {
                label(t.pool == null ? '∞' : String(t.pool), cx - s * lx, cy + s * ly, 'left', 'bottom', 0.18);
            }
            if (turnsLeft != null) {
                label(String(turnsLeft), cx + s * lx, cy - s * ly, 'right', 'top', 0.18);
            }
            ctx.globalAlpha = 1;
        },
        
        // Half the width of a link at the end where `chain` pieces hang below it: wider the
        // longer the chain, up to a limit.
        linkHalfWidth = chain => cam.size * Math.min(0.02 * chain, 0.22),
        
        // How much of a link to a piece out of sight is drawn, from the end in sight.
        LINK_STUB = 0.5,
        
        // A color as written in index.html (#rgb, #rgba, #rrggbb or #rrggbbaa), made fully
        // transparent, for fading to: fading to plain "transparent" would go through black.
        clearOf = c => {
            const hex = c.trim().replace('#', ''),
                full = hex.length <= 4 ? [...hex].map(h => h + h).join('') : hex,
                [r, g, b] = [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16));
            return `rgba(${r}, ${g}, ${b}, 0)`;
        },
        
        // Where a link to piece p ends: how far from its center, at the outside of its
        // border (see PieceTypes; half a pixel in, so no gap shows), so the link doesn't show
        // through a piece drawn translucent, border and all. (No piece: an ordinary one's.)
        linkEndOf = p => cam.size * (PIECE_R + (p?.id === game.playerCoreId ? CORE_BORDER : 0)) - 0.5,
        
        // Draws a translucent link from `from` to `to` (child -> parent), behind the pieces: a
        // trapezoid along the line between the two cell centers, from piece to piece, each
        // end curved to follow the piece's border it ends in, rFrom and rTo from the centers
        // (see linkEndOf). `chain` is the longest chain of pieces from `from` down, counting
        // `from`: the link widens from that chain's width at `from` (a point for a lone
        // piece) to one more at `to`, so widths match where links meet. `hidden` ('from' or
        // 'to') says an end is out of sight: then only the part nearest the other end is
        // drawn (LINK_STUB), fading out and cut straight, so you can tell a piece is linked
        // to something you can't see, but not quite where.
        drawLink = (from, to, color, chain, hidden, rFrom, rTo) => {
            let [ax, ay] = cellCenter(from.x, from.y),
                [bx, by] = cellCenter(to.x, to.y);
            // (Its ends as far out as the pieces there are big: see View.pointScale)
            rFrom *= V.pointScale(from.x, from.y);
            rTo *= V.pointScale(to.x, to.y);
            const len = Math.hypot(bx - ax, by - ay);
            if (len <= rFrom + rTo) return; // (touching, or nearly, as they move)
            // Along the link (from `from`), and across it
            const ux = (bx - ax) / len, uy = (by - ay) / len,
                px = -uy, py = ux;
            let w0 = linkHalfWidth(chain - 1),
                w1 = linkHalfWidth(chain),
                fill = css(color);
            // A stub is as wide all along as the link at its parent's end (else a lone
            // piece's would be a sliver too thin to see), and fades from the piece's edge,
            // where it shows, not its center, under it.
            if (hidden === 'to') {
                bx = ax + (bx - ax) * LINK_STUB;
                by = ay + (by - ay) * LINK_STUB;
                w0 = w1;
                rTo = 0;
                fill = ctx.createLinearGradient(ax + ux * rFrom, ay + uy * rFrom, bx, by);
            } else if (hidden === 'from') {
                ax = bx + (ax - bx) * LINK_STUB;
                ay = by + (ay - by) * LINK_STUB;
                w0 = w1;
                rFrom = 0;
                fill = ctx.createLinearGradient(bx - ux * rTo, by - uy * rTo, ax, ay);
            }
            if (hidden) {
                fill.addColorStop(0, css(color));
                fill.addColorStop(1, clearOf(css(color)));
            }
            // Where a side of the link (across: 1 or -1) meets the end at (cx, cy), r from
            // it, toward the other end (toward: 1 along the link, -1 back); cut straight if r
            // is 0. The sides are kept inside the piece.
            const w = (half, r) => r ? Math.min(half, r * 0.9) : half;
            w0 = w(w0, rFrom);
            w1 = w(w1, rTo);
            const side = (cx, cy, r, half, across, toward) => {
                    const along = r ? toward * Math.sqrt(r * r - half * half) : 0;
                    return [cx + ux * along + px * half * across, cy + uy * along + py * half * across];
                },
                // An arc of the end at (cx, cy), r from it, from point a to point b, the short way
                arc = (cx, cy, r, [x0, y0], [x1, y1]) => {
                    const a0 = Math.atan2(y0 - cy, x0 - cx),
                        a1 = Math.atan2(y1 - cy, x1 - cx),
                        turn = Math.atan2(Math.sin(a1 - a0), Math.cos(a1 - a0));
                    ctx.arc(cx, cy, r, a0, a1, turn < 0);
                },
                a1 = side(ax, ay, rFrom, w0, 1, 1),
                a2 = side(ax, ay, rFrom, w0, -1, 1),
                b1 = side(bx, by, rTo, w1, 1, -1),
                b2 = side(bx, by, rTo, w1, -1, -1);
            ctx.fillStyle = fill;
            ctx.beginPath();
            ctx.moveTo(...a1);
            ctx.lineTo(...b1);
            if (rTo) arc(bx, by, rTo, b1, b2); else ctx.lineTo(...b2);
            ctx.lineTo(...a2);
            if (rFrom) arc(ax, ay, rFrom, a2, a1);
            ctx.closePath();
            ctx.fill();
            ctx.globalAlpha = 1;
        },
        
        // ---- The selected piece's attack range (see Attacks.rangeBands) ----
        RANGE_LINE_WIDTH = 3,        // (its color, see-through: --range-line)
        RANGE_LINE_DASH = [3, 3],
        RANGE_TINT_ALPHA = 0.15,
        
        // A #rgb or #rrggbb color as [r, g, b], or null.
        rgbOf = c => {
            const h = c.trim().replace(/^#/, ''),
                full = h.length === 3 ? [...h].map(d => d + d).join('') : h;
            return /^[0-9a-f]{6}$/i.test(full) ? [0, 2, 4].map(i => parseInt(full.slice(i, i + 2), 16)) : null;
        },
        
        // Band i of n's color: --range-near, --range-mid and --range-far, near to far, with
        // those between blended (or the nearest of them, if they can't be).
        bandColor = (i, n) => {
            const t = n > 1 ? i / (n - 1) : 0,
                [a, b, f] = t <= 0.5 ? ['--range-near', '--range-mid', t * 2] : ['--range-mid', '--range-far', t * 2 - 1],
                ca = rgbOf(css(a)), cb = rgbOf(css(b));
            return ca && cb ? `rgb(${ca.map((v, k) => Math.round(v + (cb[k] - v) * f)).join(',')})` : css(f < 0.5 ? a : b);
        },
        
        // The edges facing out from the ring of cells r from a cell: [dx, dy, a, b, next]
        // (the cell's offset, its edge's corners, and where the ring's edges go on from
        // corner b along another cell's, that cell's offset, [dx, dy], else null), worked
        // out once for each r.
        ringEdges = new Map(),
        outerEdges = r => {
            if (!ringEdges.has(r)) {
                const out = [], o = {x:0, y:0};
                for (const c of pkg.hex.disk(0, 0, r)) {
                    if (hexDist(c, o) !== r) continue;
                    for (let i = 0; i < 6; i++) {
                        const [dx, dy, a, b] = pkg.hex.edges[i];
                        if (hexDist({x:c.x + dx, y:c.y + dy}, o) <= r) continue;
                        // (The cell round corner b from it: on the ring, its edge goes on from there)
                        const [nx, ny] = pkg.hex.dirs[(i + 1) % 6],
                            next = {x:c.x + nx, y:c.y + ny};
                        out.push([c.x, c.y, a, b, hexDist(next, o) === r ? [next.x, next.y] : null]);
                    }
                }
                ringEdges.set(r, out);
            }
            return ringEdges.get(r);
        },
        
        // The selected piece p's attack range (see Attacks.rangeBands; with throwing, an
        // item it's throwing, that throw's), as [{from, to}, color] for each band, near to
        // far: its range increments, and inside them the distances inside its least range.
        rangeRings = (p, throwing) => {
            const range = game.rangeBands(p, throwing);
            if (!range) return null;
            const rings = range.bands.map((b, i) => [b, bandColor(i, range.bands.length)]);
            if (range.close) rings.unshift([{from:1, to:range.close.to}, css(range.close.blocked ? '--range-blocked' : '--range-close')]);
            return rings;
        },
        
        // In attack mode, the range's tints (see rangeRings): each cell in it filled
        // faintly in its band's color, near green to far red (pink inside its least range,
        // where it's harder, purple where it can't), if it's in sight and in the line of
        // fire, as marks (see View.marks: they're drawn with their cells). Through a level
        // bridge in front of it (see Terrain.seenAs), the cells behind its face are those on
        // its twin's side; drawing the other side through a bridge (see drawWindows), shift
        // is its offset, and the range is drawn moved by it, so it shows there (else [0, 0]).
        tintRange = (p, throwing, [sx, sy] = [0, 0]) => {
            const sight = game.cellsInSight(); // (once: inSight asks for it each time)
            for (const [{from, to}, color] of rangeRings(p, throwing) ?? []) {
                for (const f of pkg.hex.disk(p.x, p.y, to)) {
                    const d = hexDist(f, p),
                        x = f.x + sx,
                        y = f.y + sy,
                        c = d >= from && inView(x, y) ? game.seenAs(p, f.x, f.y) : null;
                    if (!c || (sight && !sight.has(game.key(c.x, c.y))) ||
                        game.isWall(c.x, c.y) ||
                        (d > 1 && !game.lineOfFire(p, c, c.way))) continue;
                    V.markCell(x, y, color, RANGE_TINT_ALPHA, 0);
                }
            }
        },
        
        // The range's lines (see rangeRings, tintRange): a thick, see-through dashed line
        // round each band (--range-line), on the cells' tops, in perspective up or down the
        // corners between tops at different heights, so it's unbroken (see
        // View.lineUpCorner).
        drawRange = (p, throwing, [sx, sy] = [0, 0]) => {
            const rings = rangeRings(p, throwing);
            if (!rings) return;
            // (The lines all one color, one path: the tints say which is which)
            ctx.lineWidth = RANGE_LINE_WIDTH;
            ctx.setLineDash(RANGE_LINE_DASH);
            ctx.lineCap = 'butt';
            ctx.beginPath();
            for (const [{to}] of rings) {
                for (const [dx, dy, a, b, next] of outerEdges(to)) {
                    const x = p.x + dx + sx, y = p.y + dy + sy;
                    if (!inView(x, y)) continue;
                    const cs = cellCorners(x, y);
                    ctx.moveTo(...cs[a]);
                    ctx.lineTo(...cs[b]);
                    if (next) V.lineUpCorner(x, y, b, p.x + next[0] + sx, p.y + next[1] + sy);
                }
            }
            ctx.strokeStyle = css('--range-line');
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
        },
        
        // How far from the middle of piece p's cell its bars start (below it) and its status
        // effect icons end (above it). Your core is bigger, so they sit further out, clear
        // of its selection ring.
        barGap = (p, s) => s * (0.37 + (p.id === game.playerCoreId ? CORE_BORDER : 0)),
        
        // A level up, age (0 to 1) through, at (cx, cy): rings, one after another, from the
        // piece's selection ring (core says whether it's your core's, which is bigger)
        // out past its cell, easing out, thinning and fading from the level up color to
        // white as they go.
        drawLevelUp = (cx, cy, s, age, core) => {
            const r0 = s * (PIECE_R + RING_GAP + (core ? CORE_BORDER : 0)),
                r1 = s * 1.3,
                from = cssRgb('--level-up');
            for (let i = 0; i < LEVEL_UP_RINGS; i++) {
                const t = (age - i * 0.15) / 0.7;
                if (t > 0 && t < 1) {
                    const e = 1 - (1 - t) ** 3,
                        [r, g, b] = from.map(c => Math.round(c + (255 - c) * t));
                    ctx.globalAlpha = 1 - t;
                    ctx.strokeStyle = `rgb(${r},${g},${b})`;
                    ctx.lineWidth = Math.max(1, s * 0.05 * (1 - 0.7 * t));
                    ctx.beginPath();
                    ctx.arc(cx, cy, r0 + (r1 - r0) * e, 0, Math.PI * 2);
                    ctx.stroke();
                }
            }
            ctx.globalAlpha = 1;
        },
        
        // A CSS color variable's red, green and blue (0 to 255), from #rgb(a) or
        // #rrggbb(aa).
        cssRgb = name => {
            const hex = css(name).trim().replace('#', ''),
                long = hex.length <= 4 ? [...hex].map(c => c + c).join('') : hex;
            return [0, 2, 4].map(i => parseInt(long.slice(i, i + 2), 16) || 0);
        },
        
        // Under the HP bar (red), a thinner one for the piece's action points (white, and
        // light gray for the part of a point past its whole ones), out of its pool, with a
        // tick at each whole point.
        drawBars = (p, cx, cy, s) => {
            const w = s * 0.56,
                h = Math.max(3, s * 0.06),
                x = cx - w / 2,
                y = cy + barGap(p, s),
                bar = (by, bh, frac, color) => {
                    ctx.fillStyle = css('--grid');
                    ctx.fillRect(x, by, w, bh);
                    ctx.fillStyle = css(color);
                    ctx.fillRect(x, by, w * clamp(frac, 0, 1), bh);
                };
            if (p.vitals.hp.effectiveMax > VITAL_UNIT) bar(y, h, p.vitals.hp.fraction(), '--hp-bar');
            const pool = game.apMax(p);
            if (pool > 0) {
                const ay = y + h + 1,
                    ah = Math.max(2, h * 0.5);
                // (The part of a point past its whole points in a lighter color)
                bar(ay, ah, p.ap / pool, '--ap-bar-partial');
                ctx.fillStyle = css('--ap-bar');
                ctx.fillRect(x, ay, w * Math.min(1, Math.floor(p.ap / AP_UNIT) * AP_UNIT / pool), ah);
                ctx.fillStyle = css('--bg');
                for (let k = AP_UNIT; k < pool; k += AP_UNIT) {
                    ctx.fillRect(x + w * k / pool - 0.5, ay, 1, ah);
                }
            }
        },
        
        // Above the piece, as far out as its bars are below it: first, if it's yours and
        // has stat points to spend or a skill to favor (see Skills.hasChoices), an arrow up
        // (in the level up color), then an icon for
        // its status effects but muted and hidden ones (see Effects.js; one whose icon
        // hasn't loaded yet is skipped): one for those with the same icon (the cooldowns'
        // hourglass, say), in the order the first of them comes,
        // left to right from the left side of its hex (half a cell from its middle). Where
        // each icon is goes in V.effectHits, with what to say of it (of each effect it
        // stands for, a line: see GameView's tooltip).
        drawEffects = (p, cx, cy, s) => {
            const size = Math.max(8, s * 0.2),
                y = cy - barGap(p, s) - size,
                icons = [],
                byIcon = new Map();
            for (const e of p.effects ?? []) {
                const kind = pkg.effects.get(e.id);
                if (!kind || kind.muted || kind.hidden || !kind.icon) continue;
                const text = i18n(e.countdown === 1 ? 'effect-tip-turn' : 'effect-tip-turns',
                    kind.name, kind.description ?? '', e.countdown);
                if (byIcon.has(kind.icon)) {
                    byIcon.get(kind.icon)[2].push(text);
                } else {
                    const icon = [kind.icon, '--effect-icon', [text]];
                    byIcon.set(kind.icon, icon);
                    icons.push(icon);
                }
            }
            if (game.hasChoices(p)) {
                icons.unshift([STAT_POINTS_ICON, '--level-up']);
            }
            let x = cx - s / 2;
            for (const [name, color, texts] of icons) {
                const path = name ? iconPath(name) : null;
                if (path) {
                    if (texts) V.effectHits.push({x, y, size, text:texts.join('\n')});
                    ctx.save();
                    ctx.translate(x, y);
                    ctx.scale(size / 24, size / 24);
                    ctx.strokeStyle = css(color);
                    ctx.lineWidth = 2.5;
                    ctx.lineCap = ctx.lineJoin = 'round';
                    ctx.stroke(path);
                    ctx.restore();
                    x += size + 1;
                }
            }
        };
    
    /*  How far cell c, at (sx, sy) on the screen, is from the board as you see it (see
        BOARD_INSET_TOP...), in hexes, give or take: from the cell at the edge of it nearest
        (sx, sy) on the screen, some of which you can see; where the other side of a bridge
        is drawn (see drawWindows), the one on this side there, so it's measured on this
        map. For off-board arrows. */
    V.edgeDistance = (c, sx, sy) => {
        const right = V.W - BOARD_INSET_RIGHT, bottom = V.H - BOARD_INSET_BOTTOM,
            px = Math.min(right - 1, Math.max(BOARD_INSET_LEFT, sx)),
            py = Math.min(bottom - 1, Math.max(BOARD_INSET_TOP, sy)),
            at = V.cellAt(px, py),
            over = game.mapAt(at.x, at.y) !== game.gameMap || V.portalFrom?.has(pkg.cellKey(at.x, at.y));
        return hexDist(c, over ? pkg.hex.cellAtWorld(...screenToWorld(px, py, focusZ())) : at);
    };
    
    /*  Draws a frame: floor and fog, quadrant tint, tiles, grid lines, highlights, the golden
        path, links, pieces and effects. */
    // Whether a teleporter's turning in this frame (see drawTeleporter), and the timer to
    // draw the next, if one's set
    const turning = {on:false, timer:null};
    V.render = (now) => {
        V.rafPending = false;
        turning.on = false;
        V.effectHits = []; // (see drawEffects)
        // The camera on the selected piece's side of the level bridges (see reframe), in its
        // map (see Game.getSelected); and on the piece, if it's following it (see follow)
        V.reframe();
        V.stepFollow();
        const panning = V.stepPan(now),
            focusing = V.stepFocus(now);
        ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
        crossings.clear();
        overlays.length = 0;
        drawBoard(now);
        drawWindows(now);
        drawCrossings();
        drawOverlays();
        drawIndicators();
        
        game.effects = game.effects.filter(f => now - f.t0 < (f.dur ?? FX_MS));
        if (game.effects.length || game.motions.length || panning || focusing) {
            draw();
        } else if (turning.on && !turning.timer) {
            // (Turning teleporters on screen: drawn again, but no oftener than FRAME_MS)
            turning.timer = setTimeout(() => {
                turning.timer = null;
                draw();
            }, TELEPORTER.FRAME_MS);
        }
        
        // Update HUD
        pkg.app?.update();
    };
    
    /*  The cells on the screen, as the camera sees them now, [{x, y}]: a few more round
        the edges, since what's below the focus is drawn in toward the middle,
        from off the screen, by up to a hole's depth, with the most relief either way, over
        twice the camera's height, in cells (see View.scaleAt). */
    const screenCells = () => {
        const [x0, y0] = screenToWorld(0, 0, focusZ()),
            [x1, y1] = screenToWorld(V.W, V.H, focusZ()),
            m = (PERSPECTIVE.HOLE_DEPTH + 4) / (2 * PERSPECTIVE.CAMERA) + 1;
        return [...pkg.hex.visibleCells(x0 - m, y0 - m, x1 + m, y1 + m)];
    };
    
    /*  Draws the board as the camera sees it: floor and fog, quadrant tint, tiles, grid
        lines, highlights, the golden path, links, pieces and effects. win: drawing the
        other side of a bridge (through) where it's seen through it, the window it's drawn
        in (see drawWindows, windowsNow): the terrain there only that of the cells seen
        through it, with the cells on this side that lean over them drawn among them (see
        drawWithNear), and the selected piece's range moved by the bridge's offset (shift),
        if it's in front of it (see drawRange). This side's terrain isn't drawn where the
        other side of a bridge is, so neither side's shows where the other's is drawn (a
        wall leaning in or out of it, from behind or beside a row). */
    const drawBoard = (now, win = null) => {
        const through = win?.b ?? null,
            shift = through?.move ?? [0, 0],
            {W , H}= V,
            s = cam.size,
            visible = screenCells(),
            
            // Fog of war: sight is null when it's off. Enemies show only on cells in sight,
            // until the game is over, when they all show, to see what came for you.
            // Cells never seen show only as fog, so the board below is drawn only on cells
            // that have been seen ("known"); the ones out of sight now are dimmed after.
            sight = game.cellsInSight(),
            inSight = (x, y) => !sight || sight.has(game.key(x, y)),
            // (Whether each cell on screen is known, worked out once into a grid by its
            // coordinates: making a cell's key to look it up, for every cell and its
            // neighbors, as the grid lines ask, took a lot of the frame zoomed out.)
            vx = visible.length ? visible.reduce((m, c) => Math.min(m, c.x), Infinity) : 0,
            vy = visible.length ? visible[0].y : 0,
            vw = visible.length ? visible.reduce((m, c) => Math.max(m, c.x), -Infinity) - vx + 1 : 0,
            vh = visible.length ? visible[visible.length - 1].y - vy + 1 : 0,
            knownGrid = sight ? new Uint8Array(vw * vh) : null,
            isKnown = (x, y) => {
                if (!sight) return true;
                // (1 known, 2 not; 0, off screen: looked up)
                const i = x - vx, j = y - vy,
                    v = i >= 0 && i < vw && j >= 0 && j < vh ? knownGrid[j * vw + i] : 0;
                return v ? v === 1 : game.gameMap.seenCells.has(game.key(x, y));
            };
        if (knownGrid) {
            for (const c of visible) {
                knownGrid[(c.y - vy) * vw + c.x - vx] = game.gameMap.seenCells.has(game.key(c.x, c.y)) ? 1 : 2;
            }
        }
        const portal = win ? null : windowsNow().portal,
            // (The cells whose terrain's drawn: known ones; through a bridge, those seen
            // through it, else not those the other side of one is drawn in)
            known = visible.filter(c => (!sight || isKnown(c.x, c.y)) &&
                (win ? win.shows.has(game.key(c.x, c.y)) : !portal.size || !portal.has(game.key(c.x, c.y)))),
            // The map drawn: the current one, or through a bridge, its twin's (see
            // drawWindows)
            src = (through ? game.mapAt(through.twin.cells[0].x, through.twin.cells[0].y) : null) ?? game.gameMap;
        
        // Each piece's moves still to play (Game.motionFx), in order.
        game.motions = game.motions.filter(m => now < m.t0 + m.dur);
        const motionsOf = new Map(),
            places = new Map(),
            
            // Where a piece is drawn, {x, y, scale, seen}: along the first of its moves still
            // to play that's in sight at either end, eased, growing and shrinking for a jump,
            // or before that move starts, where it starts; with none, where it is (so a move
            // entirely out of sight isn't animated). seen: whether to draw it (an enemy
            // shows only in sight, or on its way into or out of it).
            placeOf = p => {
                let place = places.get(p.id);
                if (!place) {
                    const seenAt = (x, y) => p.owner === 'player' || game.over || inSight(x, y),
                        m = (motionsOf.get(p.id) ?? []).find(m => inSight(...(m.cross ?? m.from)) || inSight(...m.to));
                    if (!m) {
                        place = {x:p.x, y:p.y, scale:1, seen:seenAt(p.x, p.y)};
                    } else if (m.cross) {
                        // Through a bridge: drawn over everything, from where its cell is drawn
                        // to where the next is (see drawCrossings)
                        const t = clamp((now - m.t0) / m.dur, 0, 1);
                        place = {
                            x:m.to[0], y:m.to[1], scale:1, seen:true, cross:{from:m.cross, to:m.to, e:t * t * (3 - 2 * t)}
                        };
                    } else if (now < m.t0) {
                        place = {x:m.from[0], y:m.from[1], scale:1, seen:seenAt(...m.from)};
                    } else {
                        const t = Math.min(1, (now - m.t0) / m.dur),
                            e = t * t * (3 - 2 * t);
                        place = {
                            x:m.from[0] + (m.to[0] - m.from[0]) * e,
                            y:m.from[1] + (m.to[1] - m.from[1]) * e,
                            scale:m.jump ? 1 + ANIM.JUMP_GROW * Math.sin(Math.PI * t) : 1,
                            seen:true
                        };
                    }
                    places.set(p.id, place);
                }
                return place;
            };
        for (const m of game.motions) {
            if (!motionsOf.has(m.id)) motionsOf.set(m.id, []);
            motionsOf.get(m.id).push(m);
        }
        
        // The marks on cells (highlights, the range's tints: see View.marks), kept to be
        // drawn with each cell (see drawTerrain), and what's drawn over the board, after
        // it (later)
        V.marks = new Map();
        const later = [];
        
        // The area of the heal or harm under the pointer, if it reaches past it.
        const hoverFixture = V.hover && game.fixtureAt(V.hover.x, V.hover.y);
        if (hoverFixture && game.fixtureType(hoverFixture).area.radius > 0) {
            const radius = game.fixtureType(hoverFixture).area.radius;
            later.push(() => strokeRegion(hoverFixture, radius, '--' + hoverFixture.type));
        }
        
        const sel = game.getSelected(),
            // (Its range: drawing through a bridge, only if it's in front of it)
            ranged = !through || (sel && pkg.bridges.acrossOf(through, sel.x, sel.y) >= 1);
        let selGroupIds = new Set(),
            ghost = null,
            linkTargets = new Set();
        
        if (V.placeMode && sel) {
            // The cells next to the selected piece a piece could be placed on.
            for (const q of game.placeCells(sel)) {
                fillCell(q.x, q.y, sameCell(V.hover, q) ? '--place-hover' : '--place');
            }
        } else if (V.jumpMode && sel) {
            // The cells the selected piece can jump to (over one, red if the jump would hurt:
            // down past a step, see Movement.jumpDamage)
            fillCell(sel.x, sel.y, '--sel-bg');
            for (const q of game.jumpTargets(sel)) {
                fillCell(q.x, q.y, !sameCell(V.hover, q) ? '--move' :
                    game.jumpDamage(sel, q.x, q.y) > 0 ? '--harm-hover' : '--move-hover');
            }
            if (V.jumpAt(sel, V.hover)) ghost = [[sel.id, V.hover.x, V.hover.y]];
        } else if (V.useMode && sel) {
            // The cells with a fixture the selected piece can do something to.
            fillCell(sel.x, sel.y, '--sel-bg');
            for (const q of game.useTargets(sel)) {
                fillCell(q.x, q.y, sameCell(V.hover, q) ? '--move-hover' : '--move');
            }
        } else if (V.pouringId !== null && sel) {
            // The cells the selected piece can pour out what it's pouring on: its own, and
            // those next to it (see App: Pour).
            fillCell(sel.x, sel.y, '--sel-bg');
            for (const q of game.pourTargets(sel, V.pouringId)) {
                fillCell(q.x, q.y, sameCell(V.hover, q) ? '--move-hover' : '--move');
            }
        } else if (V.attackMode && sel) {
            // Its range, tinted, and the cells the selected piece can attack (throwing, what
            // it's throwing: see App: Throw).
            fillCell(sel.x, sel.y, '--sel-bg');
            if (sel.owner === 'player' && ranged) tintRange(sel, V.throwing(), shift);
            // (A cell with nothing to hit, that a throw can land in, or a solid it couldn't
            // harm, only under the pointer: the range's tint shows where they are)
            for (const q of game.attackTargets(sel, V.throwing())) {
                if (sameCell(V.hover, q)) {
                    fillCell(q.x, q.y, '--attack-hover');
                } else if (q.target && (!q.solid || game.couldHarm(sel, q))) {
                    fillCell(q.x, q.y, '--attack');
                }
            }
        } else if ((V.attachMode || V.swapMode) && sel) {
            // The pieces the selected one can attach to, or swap with.
            fillCell(sel.x, sel.y, '--sel-bg');
            for (const p of V.attachMode ? game.attachTargets(sel) : game.swapTargets(sel)) {
                linkTargets.add(p.id);
            }
            const q = V.swapMode && V.swapAt(sel, V.hover);
            if (q) ghost = [[sel.id, q.x, q.y], [q.id, sel.x, sel.y]];
        } else if (sel) {
            // Link-range box around the selected piece's parent
            const par = game.parent(sel);
            if (par) later.push(() => strokeRegion(par, game.gameMap.rules.linkRange, '--range'));
            
            // Fill the hex around selected (and descendant of selected) player pieces.
            const group = game.group(sel);
            selGroupIds = new Set(group.map(g => g.id));
            for (const g of group) {
                fillCell(g.x, g.y, sel.id === g.id ? '--sel-bg' : '--sel-tint');
            }
            
            let hoverHits = null, hoverMove = null;
            for (const m of V.clickMoves(sel)) {
                const isHover = sameCell(V.hover, m);
                fillCell(m.x, m.y, m.attack ? (isHover ? '--attack-hover' : '--attack') : (isHover ? '--move-hover' : '--move'));
                if (isHover && !m.attack) {
                    hoverMove = m;
                    if (group.length > 1) ghost = m.moves; // where each piece that moves would go
                }
                if (isHover && m.attack) hoverHits = m.hits;
            }
            // A teleporter next to it that's on, with the points to step into it (a click
            // goes through: see Movement.teleportStep)
            if (sel.owner === 'player' && game.world.teleporters.size && game.canAfford(sel)) {
                for (const [x, y] of game.neighbors(sel.x, sel.y)) {
                    if (game.teleporterAt(x, y)?.on) {
                        fillCell(x, y, sameCell(V.hover, {x, y}) ? '--move-hover' : '--move');
                    }
                }
            }
            // With Alt held, the pieces it can swap with (an Alt-click swaps), and over one,
            // the two as ghosts in each other's cells.
            if (V.alt) {
                for (const q of game.swapTargets(sel)) {
                    fillCell(q.x, q.y, sameCell(V.hover, q) ? '--move-hover' : '--move');
                }
                const q = V.swapAt(sel, V.hover);
                if (q) ghost = [[sel.id, q.x, q.y], [q.id, sel.x, sel.y]];
            }
            // Over a cell it can jump to (a click jumps): that, and its ghost there.
            const jump = !hoverMove && !hoverHits && V.jumpAt(sel, V.hover);
            if (jump) {
                fillCell(jump.x, jump.y, '--move-hover');
                hoverMove = {moves:[[sel.id, jump.x, jump.y]]};
                ghost = hoverMove.moves;
            }
            // Where the hovered move lands: harm cells go red, heal cells bright green;
            // a jump that would hurt (see Movement.jumpDamage), red
            if (hoverMove) for (const [, x, y] of hoverMove.moves) {
                const type = game.fixtureAt(x, y)?.type;
                if (type) fillCell(x, y, '--' + type + '-hover');
            }
            if (jump && game.jumpDamage(sel, jump.x, jump.y) > 0) fillCell(jump.x, jump.y, '--harm-hover');
            // Show every enemy a group attack would hit
            if (hoverHits) {
                for (const h of hoverHits) if (!sameCell(h.target, V.hover)) fillCell(h.target.x, h.target.y, '--attack-hover');
            }
        }
        
        // Background: the base surface's color (the map's, or plain), or with fog of war,
        // the fog, with the cells you know drawn over it (see drawTerrain)
        const floorColor = game.baseSurface(src)?.fillColor || '--bg';
        ctx.fillStyle = dataColor(sight ? '--bg' : floorColor);
        ctx.fillRect(0, 0, W, H);
        if (sight) {
            ctx.fillStyle = css('--fog');
            ctx.fillRect(0, 0, W, H);
        }
        
        // The terrain, far to near, with what's on each cell and its marks, with shadows
        // unless zoomed out past SHADOW.minSize, where they'd hardly show; each top and side
        // drawn kept for the pointer (through a bridge too, with the window it's drawn in:
        // see View.drawn, drawWindows)
        if (!through) Object.assign(V.drawn, {n:0, len:0, windows:[], tag:0});
        // (This side's marks kept, for its cells drawn again through a bridge: see
        // drawWithNear)
        if (!through) marksHere = new Map(V.marks);
        const shadows = SHADOW.on && s >= SHADOW.minSize;
        if (win?.near.length) {
            drawWithNear(known, win.near, through, isKnown, inSight, src, shadows, now);
        } else {
            drawTerrain(known, isKnown, inSight, src, shadows, true, now);
        }
        // (The marks on cells it didn't draw, as they are)
        const unmarked = V.marks;
        V.marks = null;
        for (const [k, marks] of unmarked) {
            const [x, y] = pkg.keyCell(k);
            for (const [color, alpha, inset] of marks) {
                ctx.beginPath();
                addCellPath(x, y, inset);
                ctx.globalAlpha = alpha;
                ctx.fillStyle = color;
                ctx.fill();
            }
        }
        ctx.globalAlpha = 1;
        for (const draw of later) draw();
        
        // The selected piece's range lines (in attack mode, its weapon's or what it's
        // throwing)
        if (sel?.owner === 'player' && ranged) drawRange(sel, V.attackMode ? V.throwing() : null, shift);
        
        // Origin marker: the map's cell (0, 0) (see GameMap.js), dimmed out of sight
        {
            const [sx, sy] = cellCenter(...src.origin);
            if (sx > -s && sx < W + s && sy > -s && sy < H + s) {
                ctx.globalAlpha = inSight(...src.origin) ? 1 : FOG_DIM;
                ctx.strokeStyle = css('--grid-major');
                ctx.lineWidth = 1.5;
                const r = s * 0.12;
                ctx.beginPath();
                ctx.moveTo(sx - r, sy);
                ctx.lineTo(sx + r, sy);
                ctx.moveTo(sx, sy - r);
                ctx.lineTo(sx, sy + r);
                ctx.stroke();
                ctx.globalAlpha = 1;
            }
        }
        
        // The golden path: a trail of small dots along the core's latest steps, kept
        // faint and small since it's only a reminder of where you've been. Each step starts
        // at the center of its cell and stops a gap short of the next one, where the next
        // step starts, so steps don't overlap; the last step goes all the way to the core.
        // Each step is filled on its own, so retraced steps stack up and look darker. A step
        // through a level bridge is drawn from each end, to where the other end is as seen
        // from it, so its dots are the same either side and meet at the face (see drawWindows).
        // A step out of sight (both ends), dimmed.
        const dot = Math.max(0.7, s * 0.025),
            pathStep = (a, b, whole) => {
                if (!inView(a.x, a.y) && !inView(b.x, b.y)) return;
                ctx.globalAlpha = inSight(a.x, a.y) || inSight(b.x, b.y) ? 1 : FOG_DIM;
                const [sx, sy] = cellCenter(a.x, a.y), [ex, ey] = cellCenter(b.x, b.y),
                    len = Math.hypot(ex - sx, ey - sy);
                if (!len) return;
                const n = Math.max(1, Math.round(len / Math.max(8, s * 0.22)));
                ctx.beginPath();
                for (let k = 0, last = whole ? n : n - 1; k <= last; k++) {
                    const t = k / n, px = sx + (ex - sx) * t, py = sy + (ey - sy) * t;
                    ctx.moveTo(px + dot, py);
                    ctx.arc(px, py, dot, 0, 2 * Math.PI);
                }
                ctx.fill();
                ctx.globalAlpha = 1;
            };
        ctx.fillStyle = css('--path');
        // (Each map's here, and those bridged to it: see Game.extendCorePath)
        for (const path of game.nearMaps().map(m => m.corePath)) {
            for (let i = 1; i < path.length; i++) {
                const a = {x:path[i - 1][0], y:path[i - 1][1]}, b = {x:path[i][0], y:path[i][1]},
                    whole = i === path.length - 1;
                if (hexDist(a, b) <= 2) {
                    pathStep(a, b, whole);
                } else {
                    // (Through a level bridge: from each end. Otherwise, it would run across the map.)
                    const way = game.wayTo(a, b);
                    if (way.bridge && way.dist <= 2) {
                        pathStep(a, way.to, whole);
                        pathStep(game.wayTo(b, a).to, b, whole);
                    }
                }
            }
        }
        
        // Link lines: from each child to its parent. A piece's chain is the longest chain of
        // pieces from it down to a leaf, counting itself.
        const chains = new Map();
        for (const p of game.nearPieces()) {
            let n = 1;
            for (let a = game.parent(p); a; a = game.parent(a)) {
                if ((chains.get(a.id) ?? 0) >= ++n) break; // already set from a longer chain
                chains.set(a.id, n);
            }
        }
        const chain = p => chains.get(p.id) ?? 1,
            // Where piece q is drawn, as seen from piece p: through a level bridge, where it
            // is as seen from p's side (so a link across one runs through it)
            bridged = game.world.bridges.byId.size > 0,
            placeFrom = (p, q) => {
                const place = placeOf(q),
                    way = bridged ? game.wayTo(p, q) : null;
                return way?.bridge ? {...place, x:place.x + way.to.x - q.x, y:place.y + way.to.y - q.y} : place;
            };
        // Between where the pieces are drawn (placeOf). An enemy's link to a piece out of
        // sight shows as a stub fading into the fog.
        for (const p of game.piecesOf('enemy')) {
            const par = game.parent(p);
            if (par) {
                const a = placeOf(p),
                    b = placeFrom(p, par);
                if (a.seen || b.seen) {
                    drawLink(a, b, '--enemy-link', chain(p), a.seen ? (b.seen ? null : 'to') : 'from', linkEndOf(p), linkEndOf(par));
                    // (Across a bridge, from the other end too, through the bridge: each end's
                    // half shows where that end is drawn: see drawWindows)
                    if (b !== placeOf(par)) {
                        drawLink(placeFrom(par, p), placeOf(par), '--enemy-link', chain(p), null,
                            linkEndOf(p), linkEndOf(par));
                    }
                }
            }
        }
        for (const p of game.piecesOf('player')) {
            const par = game.parent(p);
            if (par) {
                const color = selGroupIds.has(p.id) && p.id !== game.selectedId ? '--sel-link' : '--link',
                    b = placeFrom(p, par);
                drawLink(placeOf(p), b, color, chain(p), null, linkEndOf(p), linkEndOf(par));
                if (b !== placeOf(par)) {
                    drawLink(placeFrom(par, p), placeOf(par), color, chain(p), null, linkEndOf(p), linkEndOf(par));
                }
            }
        }
        // The link a piece placed on the hovered cell would have (across a bridge, from each
        // end through it, as a piece's link: see placeFrom)
        if (V.placeMode && sel && V.hover && game.placeCells(sel).some(q => sameCell(q, V.hover))) {
            const way = bridged ? game.wayTo(V.hover, sel) : null,
                rFrom = linkEndOf(null),
                rTo = linkEndOf(sel);
            drawLink(V.hover, way?.bridge ? way.to : sel, '--place-ink', 1, null, rFrom, rTo);
            if (way?.bridge) drawLink(game.wayTo(sel, V.hover).to, sel, '--place-ink', 1, null, rFrom, rTo);
        }
        
        // Effects state per cell (flash)
        const flashAt = new Map();
        for (const f of game.effects) {
            if (!f.flash) continue;
            const age = now - f.t0;
            if (age >= 0 && age < 220) flashAt.set(game.key(f.x, f.y), 1 - age / 220);
        }
        
        // Ghost preview of a group move
        // (Pieces, ghosts and what's drawn on them are as big as a hex is on the top they're
        // on, and between two cells, between: see View.pointScale. Over everything, so a
        // wall in front doesn't hide them: sight says what's seen.)
        if (ghost) {
            for (const [id, x, y] of ghost) {
                const g = game.pieces.get(id),
                    [sx, sy] = cellCenter(x, y);
                PIECE_TYPES[g.type].draw(ctx, sx, sy, s * V.pointScale(x, y), g,
                    {ghost:true, hl:true, root:g.id === game.playerCoreId});
            }
        }
        
        // Pieces destroyed in an action that hasn't played yet (Game.damage), until it does.
        for (const f of game.effects) {
            const p = f.piece;
            if (p && now < f.t0 && !game.pieces.has(p.id) && inView(p.x, p.y) && (p.owner === 'player' || inSight(p.x, p.y))) {
                const [sx, sy] = cellCenter(p.x, p.y);
                PIECE_TYPES[p.type].draw(ctx, sx, sy, s * V.pointScale(p.x, p.y), p, {root:p.id === game.playerCoreId});
            }
        }
        
        // Pieces, where placeOf says. (One going through a bridge, over everything after: see
        // drawCrossings.)
        for (const p of game.nearPieces()) {
            const place = placeOf(p);
            if (place.cross) {
                if (!shift[0] && !shift[1]) crossings.set(p.id, {p, place, opts:{
                    selected: !V.placeMode && p.id === game.selectedId,
                    hl: !V.placeMode && selGroupIds.has(p.id),
                    root: p.id === game.playerCoreId,
                    linkTarget: linkTargets.has(p.id),
                    spent: p.owner === 'player' && !game.canMove(p)
                }});
                continue;
            }
            if (!inView(place.x, place.y) || !place.seen) continue;
            let [sx, sy] = cellCenter(place.x, place.y);
            const ps = s * V.pointScale(place.x, place.y),
                sp = game.effects.find(f => f.spawn && f.x === p.x && f.y === p.y);
            let scale = place.scale;
            if (sp) { const a = clamp((now - sp.t0) / 250, 0, 1); scale *= 0.3 + 0.7 * a; }
            for (const f of game.effects) {
                if (!f.bump || f.bump.from !== p) continue;
                const age = (now - f.t0) / pkg.animMs(ANIM.BUMP_MS);
                if (age >= 0 && age < 1) {
                    // (Toward its target as seen from where it struck: through a bridge,
                    // where the target is from its side, not where it is over there, see
                    // Animation.fx)
                    const k = Math.sin(age * Math.PI) * 0.28 * ps,
                        to = f.bump.to ?? f,
                        [tx, ty] = cellCenter(to.x, to.y),
                        dx = tx - sx, dy = ty - sy,
                        len = Math.hypot(dx, dy) || 1;
                    sx += dx / len * k; sy += dy / len * k;
                }
            }
            ctx.save();
            ctx.translate(sx, sy); ctx.scale(scale, scale);
            PIECE_TYPES[p.type].draw(ctx, 0, 0, ps, p, {
                selected: !V.placeMode && p.id === game.selectedId,
                hl: !V.placeMode && selGroupIds.has(p.id),
                root: p.id === game.playerCoreId,
                linkTarget: linkTargets.has(p.id),
                spent: p.owner === 'player' && !game.canMove(p),
            });
            ctx.restore();
            
            const fl = flashAt.get(game.key(p.x, p.y));
            if (fl) {
                ctx.globalAlpha = fl * 0.7; ctx.fillStyle = css('--dmg');
                ctx.beginPath(); ctx.arc(sx, sy, ps * (PIECE_R + (p.id === game.playerCoreId ? CORE_BORDER : 0)), 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
            }
            // (Its bars and effect icons, which reach out of its cell, after what's drawn
            // through bridges, so that doesn't clip them: see drawOverlays)
            if (ps >= 22) overlays.push({p, sx, sy, s:ps, through:through?.id ?? null});
        }
        
        // In attack mode, above the selected piece (over its effect icons): what it's
        // attacking with, shooting or throwing.
        if (V.attackMode && sel?.owner === 'player') {
            const throwing = V.throwing(),
                weapon = game.equippedIn(sel, 'weapon'),
                shooting = !throwing && game.rangeBands(sel)?.kind === 'ranged',
                text = throwing ? i18n('mode-throwing', game.itemName(throwing)) :
                    weapon && !game.isUnusable(sel, weapon) ?
                        i18n(shooting ? 'mode-shooting' : 'mode-attacking-with', game.itemName(weapon)) :
                        i18n('mode-attacking'),
                [sx, sy] = cellCenter(sel.x, sel.y),
                ss = s * V.pointScale(sel.x, sel.y),
                size = Math.max(12, ss * 0.28);
            ctx.font = `600 ${size}px ui-sans-serif, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.lineWidth = 3;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = css('--bg');
            const y = sy - barGap(sel, ss) - Math.max(8, ss * 0.2) - 4;
            ctx.strokeText(text, sx, y);
            ctx.fillStyle = css('--attack-label');
            ctx.fillText(text, sx, y);
        }
        
        // What's thrown or shot, in flight (see Animation.missileFx): from where it was
        // thrown to where it lands, if either is in sight; a line along its flight, a dot
        // or a cross, spinning if it spins.
        for (const f of game.effects) {
            const m = f.missile,
                age = m ? (now - f.t0) / f.dur : -1;
            if (age < 0 || age >= 1 || !(inSight(f.x, f.y) || inSight(...m.from))) continue;
            const [ax, ay] = cellCenter(...m.from),
                [bx, by] = cellCenter(f.x, f.y),
                spin = m.spin ? 2 * Math.PI * MISSILE.SPIN * age * f.dur / 1000 : 0;
            ctx.save();
            ctx.translate(ax + (bx - ax) * age, ay + (by - ay) * age);
            ctx.rotate(Math.atan2(by - ay, bx - ax) + spin);
            ctx.strokeStyle = ctx.fillStyle = css(f.color);
            ctx.lineWidth = Math.max(1, m.width * s);
            ctx.lineCap = 'round';
            ctx.beginPath();
            if (m.shape === 'dot') {
                ctx.arc(0, 0, Math.max(1.5, m.size * s), 0, Math.PI * 2);
                ctx.fill();
            } else {
                const r = (m.shape === 'cross' ? m.size : m.length / 2) * s;
                ctx.moveTo(-r, 0); ctx.lineTo(r, 0);
                if (m.shape === 'cross') {
                    ctx.moveTo(0, -r); ctx.lineTo(0, r);
                }
                ctx.stroke();
            }
            ctx.restore();
        }
        
        // Floating text, death bursts and level up rings
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const f of game.effects) {
            const age = (now - f.t0) / (f.dur ?? FX_MS);
            if (age < 0 || age >= 1 || !inSight(f.x, f.y)) continue;
            // (On the piece it follows, if it's still there, as it's drawn.)
            const follow = game.pieces.get(f.follow),
                at = follow ? placeOf(follow) : f,
                [sx, sy] = cellCenter(at.x, at.y),
                s = cam.size * V.pointScale(at.x, at.y);
            if (f.text) {
                ctx.globalAlpha = 1 - age;
                ctx.fillStyle = css(f.color);
                ctx.font = `600 ${Math.max(12, s * 0.3)}px ui-sans-serif, system-ui, sans-serif`;
                ctx.fillText(f.text, sx + (f.text[0] === '+' ? s * 0.25 : 0), sy - s * 0.45 - age * s * 0.5);
            }
            if (f.vanish) {
                ctx.globalAlpha = 0.6 * (1 - age);
                ctx.strokeStyle = css(f.color); ctx.lineWidth = 2;
                const r = s * 0.22 * (1 + age);
                ctx.beginPath(); ctx.moveTo(sx - r, sy - r); ctx.lineTo(sx + r, sy + r); ctx.moveTo(sx + r, sy - r); ctx.lineTo(sx - r, sy + r); ctx.stroke();
            }
            if (f.levelUp) drawLevelUp(sx, sy, s, age, f.core);
            if (f.burst) {
                ctx.globalAlpha = 1 - age;
                ctx.strokeStyle = css(f.color); ctx.lineWidth = 2;
                for (let i = 0; i < 8; i++) {
                    const a = i / 8 * Math.PI * 2, r0 = s * (0.15 + age * 0.35), r1 = r0 + s * 0.12;
                    ctx.beginPath(); ctx.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0);
                    ctx.lineTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1); ctx.stroke();
                }
            }
            ctx.globalAlpha = 1;
        }
        
    };
    
    /*  Through each level bridge on the current map your pieces see through (see
        Sight.seenThrough: from), or are in front of, the board on its twin's side is drawn
        where its row and what's behind it are on the screen: drawn again, with the camera
        moved by the bridge's offset, inside every cell on the screen at or behind its row
        that one of those pieces would see through its face, the line from it crossing the
        face (see Bridges.route), however far off, but those seen straight (behind a bridge
        you've dug round to, what's seen straight is drawn); and inside the cells of its row
        you know of, with one of your pieces in front of it (from in front, you'd see its
        row past its face's ends only through rock: see CavernsTileGenerator.placeBridge),
        so from in front it only shows as the way through. So you see through it as if the
        places met, and what's over there that you haven't seen (or not since) shows as it
        would there: fogged, or dimmed, not what's behind the row here. Only the terrain of
        the cells over there drawn in them is drawn (what's behind or beside the twin's row
        isn't, which would lean into them), and this side's isn't drawn in them (see
        drawBoard), which would lean out. In perspective, each such cell as the column of
        the cell over there is drawn, from the ground to its top (see columnPath), so what's
        higher there shows whole, and the walls and rises on this side that lean over them
        are drawn there again, among what's over there, far to near (see nearWindow,
        drawWithNear). (The canvas is clipped to their outline, a path round them all (see
        outlineOf), and to those columns that aren't at the ground: clipping to a hexagon
        each took it far longer, zoomed out.) V.portalCells: the key of each such cell on
        the screen -> [x, y], the cell over there that's drawn in it, for the pointer (see
        View.cellAt). */
    const drawWindows = now => {
        const {windows, portal, portalFrom} = windowsNow();
        for (const w of windows) {
            const {b, loops, raised} = w,
                [mx, my] = b.move,
                [ox, oy] = pkg.hex.center(mx, my),
                // (The shapes it's drawn in on the screen, each [x0, y0, x1, y1...])
                win = {loops:[], hulls:[]};
            ctx.save();
            ctx.beginPath();
            for (const loop of loops) {
                const pts = loop.flatMap(([wx, wy]) => worldToScreen(wx, wy));
                for (let i = 0; i < pts.length; i += 2) {
                    if (i) {
                        ctx.lineTo(pts[i], pts[i + 1]);
                    } else {
                        ctx.moveTo(pts[i], pts[i + 1]);
                    }
                }
                ctx.closePath();
                win.loops.push(pts);
            }
            for (const [x, y] of raised) win.hulls.push(columnPath(x, y, cellZ(x + mx, y + my)));
            ctx.clip();
            cam.x += ox;
            cam.y += oy;
            // (What's drawn in it kept for the pointer, as drawn there)
            V.drawn.tag = V.drawn.windows.push(win);
            try {
                drawBoard(now, w);
            } finally {
                V.drawn.tag = 0;
                cam.x -= ox;
                cam.y -= oy;
                ctx.restore();
            }
        }
        V.portalCells = portal;
        V.portalFrom = portalFrom;
    };
    
    /*  Where the other side of each bridge is drawn (see drawWindows): {windows:[{b, cells
        (on the screen, [[x, y], ...]), loops (their outline: see outlineOf), raised (those
        whose cell over there isn't at the ground), shows (the keys of the cells over there
        drawn in them), near (in perspective, the cells on this side that lean over them:
        see nearWindow)}], portal (see V.portalCells), portalFrom (the other way round: the
        key of each cell over there drawn -> [x, y])}. Worked out again only when the cells
        on the screen, what your pieces see (Sight.seenThrough), the current map or the
        world changes (not each frame of a move, say). */
    let windowsKept = {};
    
    // The marks on this side's cells as its board was drawn (see drawBoard), for those
    // drawn again through a bridge (see drawWithNear)
    let marksHere = null;
    
    /*  The cells on this side that may lean over where the other side of a bridge is drawn,
        in cells (see windowsNow), in perspective, to draw among what's drawn there (see
        drawWithNear), [[x, y], ...]: those not where the other side of a bridge is drawn
        (in portal), known and higher than the ground, whose columns lean over one of them.
        A column leans out from the middle of the view, its top drawn scaleAt(z) times as
        far from it as its foot (see View.scaleAt), at most scaleAt(cutZ) (see View.cutZ);
        so only cells that near their edge, and only those whose lean (the cells it's over,
        and those round them, for the pan of a frame) has one of them in it. */
    const nearWindow = (cells, portal) => {
        const cut = cutZ(),
            reach = Math.min(8, Math.ceil((scaleAt(cut) - 1) * Math.hypot(V.W, V.H) / (2 * cam.size)) + 1),
            sight = game.cellsInSight(),
            known = (x, y) => !sight || game.gameMap.seenCells.has(game.key(x, y)),
            inside = new Set(cells.map(([x, y]) => game.key(x, y))),
            around = list => {
                const out = new Map();
                for (const [x, y] of list) {
                    for (const q of pkg.hex.disk(x, y, reach)) out.set(game.key(q.x, q.y), [q.x, q.y]);
                }
                return [...out.values()];
            },
            // Whether the column on cell (x, y) z high leans over a cell in keys (where it's
            // drawn, half way out and at its top, or next to those)
            leansOver = (x, y, z, keys) => {
                const [wx, wy] = pkg.hex.center(x, y),
                    k = scaleAt(Math.min(z, cut)) - 1;
                for (const f of [0.5, 1]) {
                    const c = pkg.hex.cellAtWorld(wx + f * k * (wx - cam.x), wy + f * k * (wy - cam.y));
                    if (keys.has(game.key(c.x, c.y)) ||
                        pkg.hex.dirs.some(([dx, dy]) => keys.has(game.key(c.x + dx, c.y + dy)))) return true;
                }
                return false;
            },
            edge = cells.filter(([x, y]) => pkg.hex.dirs.some(([dx, dy]) => !inside.has(game.key(x + dx, y + dy))));
        return around(edge).filter(([x, y]) => !portal.has(game.key(x, y)) && known(x, y) &&
            heightOf(x, y) > 0 && leansOver(x, y, heightOf(x, y), inside));
    };
    
    /*  Through bridge b (see drawWindows), in perspective: the terrain over there (cells,
        as drawTerrain takes them), with the cells on this side that may lean over where
        it's drawn (near, [[x, y], ...]: see nearWindow) drawn among them, all far to near,
        as if the two sides were one board; so a wall here covers what's behind it over
        there, and what's nearer over there covers it. (As far off, the one here's drawn
        after, in front.) The rest of this side is drawn before, under all of it. The cells
        here have this side's marks (see marksHere), and for the pointer, are kept as drawn
        on this side, in the window (see View.drawn). */
    const drawWithNear = (cells, near, b, isKnown, inSight, src, shadows, now) => {
        const [ox, oy] = pkg.hex.center(...b.move),
            // (How far from the camera each is, as drawTerrain sorts them, those here moved by
            // the bridge's offset too, as it is; rounded, so as far off either side is as far)
            far = (wx, wy) => Math.round(((wx - cam.x) ** 2 + (wy - cam.y) ** 2) * 1e6),
            all = [
                ...cells.map(c => ({c, here:false, d:far(...pkg.hex.center(c.x, c.y))})),
                ...near.map(([x, y]) => {
                    const [wx, wy] = pkg.hex.center(x, y);
                    return {c:{x, y}, here:true, d:far(wx + ox, wy + oy)};
                })
            ].sort((p, q) => q.d - p.d || p.here - q.here),
            marks = V.marks,
            tag = V.drawn.tag,
            hereMarks = new Map(marksHere ?? []);
        for (let i = 0; i < all.length;) {
            const here = all[i].here, run = [];
            for (; i < all.length && all[i].here === here; i++) run.push(all[i].c);
            if (!here) {
                drawTerrain(run, isKnown, inSight, src, shadows, true, now);
                continue;
            }
            cam.x -= ox;
            cam.y -= oy;
            V.marks = hereMarks;
            // (For the pointer, only inside the window: see View.drawnAt)
            V.drawn.tag = -tag;
            try {
                drawTerrain(run, isKnown, inSight, game.gameMap, shadows, true, now);
            } finally {
                cam.x += ox;
                cam.y += oy;
                V.marks = marks;
                V.drawn.tag = tag;
            }
        }
    };
    
    const windowsNow = () => {
        const {route, acrossOf} = pkg.bridges,
            {from, direct} = game.seenThrough(),
            sight = game.cellsInSight(),
            // The bridges on this map joined to another place that your pieces see through,
            // or are in front of: [{b, seers (where those that see through it are), front}]
            players = game.piecesOf('player').filter(p => game.mapAt(p.x, p.y) === game.gameMap),
            bridges = [...game.gameMap.bridges.byId.values()].filter(b => b.twin)
                .map(b => ({b, seers:from.get(b) ?? [], front:players.some(p => acrossOf(b, p.x, p.y) >= 1)}))
                .filter(w => w.seers.length || w.front),
            onScreen = bridges.length ? screenCells() : [],
            key = [onScreen.length, onScreen[0]?.x, onScreen[0]?.y, onScreen.at(-1)?.x, onScreen.at(-1)?.y,
                game.gameMap.id, game.world.version].join();
        if (from !== windowsKept.from || direct !== windowsKept.direct || key !== windowsKept.key) {
            const portal = new Map(),
                windows = [];
            for (const {b, seers, front} of bridges) {
                const [mx, my] = b.move,
                    row = new Set(b.cells.map(c => game.key(c.x, c.y))),
                    cells = [];
                for (const {x, y} of onScreen) {
                    const here = game.key(x, y),
                        there = {x:x + mx, y:y + my};
                    if (acrossOf(b, x, y) <= 0 && !portal.has(here) && (row.has(here) ?
                        front && (!sight || game.gameMap.seenCells.has(here)) :
                        !direct?.has(here) && seers.some(a => route(b, a, there)))) {
                        portal.set(here, [there.x, there.y]);
                        cells.push([x, y]);
                    }
                }
                if (cells.length) {
                    windows.push({
                        b, cells, loops:outlineOf(cells), raised:cells.filter(([x, y]) => heightOf(x + mx, y + my)),
                        shows:new Set(cells.map(([x, y]) => game.key(x + mx, y + my))),
                        near:nearWindow(cells, portal)
                    });
                }
            }
            const portalFrom = new Map([...portal].map(([here, there]) => [game.key(...there), pkg.keyCell(here)]));
            windowsKept = {from, direct, key, value:{windows, portal, portalFrom}};
        }
        return windowsKept.value;
    };
    
    /*  The outline of cells, [[x, y], ...] (each a cell), as loops of the corners round
        them, [[[wx, wy], ...], ...], in the world: each edge between one of them and a cell
        that isn't, chained end to start. Each goes round the way a cell's corners do
        (hex.corners), so a hole in them (a cell they're round) goes the other way, and
        filling them (nonzero) fills them and leaves it. */
    const outlineOf = cells => {
        const inside = new Set(cells.map(([x, y]) => game.key(x, y))),
            // (A corner's key: its coordinates times 2, and times 2√3, are whole numbers)
            cornerKey = ([wx, wy]) => Math.round(wx * 2) * 4194304 + Math.round(wy * 2 * Math.sqrt(3)),
            from = new Map(),
            loops = [];
        for (const [x, y] of cells) {
            const corners = pkg.hex.corners(x, y);
            pkg.hex.dirs.forEach(([dx, dy], i) => {
                if (inside.has(game.key(x + dx, y + dy))) return;
                const a = corners[i], k = cornerKey(a);
                if (!from.has(k)) from.set(k, []);
                from.get(k).push({a, to:cornerKey(corners[(i + 1) % 6])});
            });
        }
        for (const edges of from.values()) {
            while (edges.length) {
                const loop = [];
                for (let e = edges.pop(); e; e = from.get(e.to).pop()) loop.push(e.a);
                loops.push(loop);
            }
        }
        return loops;
    };
    
    /*  Adds to the path the column cell (x, y) would be on the screen if it went from the
        ground up to z meters (or down: see View.scaleAt), the hull of its hex there and
        at 0. Returns it, [x0, y0, x1, y1...]. */
    const columnPath = (x, y, z) => {
        const corners = pkg.hex.corners(x, y),
            pts = corners.map(([wx, wy]) => worldToScreen(wx, wy));
        if (z) pts.push(...corners.map(([wx, wy]) => worldToScreen(wx, wy, z)));
        // (Its hull: the lower and upper chains of the points, left to right)
        pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        const turn = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]),
            chain = list => {
                const out = [];
                for (const p of list) {
                    while (out.length > 1 && turn(out[out.length - 2], out[out.length - 1], p) <= 0) out.pop();
                    out.push(p);
                }
                return out.slice(0, -1);
            },
            hull = [...chain(pts), ...chain([...pts].reverse())];
        hull.forEach(([sx, sy], i) => {
            if (i) {
                ctx.lineTo(sx, sy);
            } else {
                ctx.moveTo(sx, sy);
            }
        });
        ctx.closePath();
        return hull.flat();
    };
    
    /*  The pieces going through a bridge (see Animation.motionFx: cross), this frame: id ->
        {p, place (see placeOf: cross), opts (how it's drawn: see PIECE_TYPES)}, from the
        board as the camera sees it (see drawBoard). */
    const crossings = new Map();
    
    /*  Each piece going through a bridge, over the board and what's drawn through bridges
        (see drawWindows), so neither hides it: from where the cell it's leaving is drawn
        (through a bridge, if it's seen through one: V.portalFrom) to where the one it's
        going to is, eased. */
    const drawCrossings = () => {
        // (Where a cell is drawn, and a hex's size there: through a bridge, on the screen
        // where it's seen, as high as it is)
        const shownAt = ([x, y]) => {
            const here = V.portalFrom?.get(game.key(x, y)),
                z = cellZ(x, y);
            return here ? [...worldToScreen(...pkg.hex.center(...here), z), cam.size * scaleAt(z)] :
                [...cellCenter(x, y), cam.size * scaleAt(z)];
        };
        for (const {p, place:{cross:{from, to, e}}, opts} of crossings.values()) {
            const [ax, ay, as] = shownAt(from), [bx, by, bs] = shownAt(to),
                sx = ax + (bx - ax) * e,
                sy = ay + (by - ay) * e,
                s = as + (bs - as) * e;
            PIECE_TYPES[p.type].draw(ctx, sx, sy, s, p, opts);
            if (s >= 22) {
                drawBars(p, sx, sy, s);
                drawEffects(p, sx, sy, s);
            }
        }
    };
    
    /*  The pieces' bars and effect icons, from each time the board was drawn this frame
        (see drawBoard): [{p, sx, sy (where it's drawn on the screen), through (the id of
        the bridge it was drawn through, or null)}]. */
    const overlays = [];
    
    /*  Each piece's bars and effect icons (see overlays), over the board and what's drawn
        through bridges (see drawWindows), so neither clips them: where the piece shows, as
        drawn on the board (not on a cell the other side of a bridge is drawn over) or
        through a bridge (on a cell drawn there). */
    const drawOverlays = () => {
        for (const {p, sx, sy, s, through} of overlays) {
            const k = game.key(p.x, p.y),
                shows = through === null ? !V.portalCells?.has(k) : V.portalFrom?.has(k);
            if (shows) {
                drawBars(p, sx, sy, s);
                drawEffects(p, sx, sy, s);
            }
        }
    };
    
    /*  The off-screen indicators (see below). */
    const drawIndicators = () => {
        const {W, H} = V;
        // Off-screen indicators: an arrow at the edge of the board (as you see it, between
        // the header and footer: see BOARD_INSET_TOP...), pointing (from its middle) at
        // what's off it, with how far it is in hexes from the board (from the nearest cell
        // you can see some of, give or take: the one at the edge nearest it, on the screen)
        // beside it, on the side towards the middle. White, and smaller, for the map's
        // origin (0, 0: where you started),
        // under the rest; red, and smaller, for each enemy squad you can see none of on the
        // board, at its leader (or, if you can't see that, a piece of it you can); gold for
        // your core, over them.
        const left = BOARD_INSET_LEFT,
            top = BOARD_INSET_TOP,
            right = W - BOARD_INSET_RIGHT,
            bottom = H - BOARD_INSET_BOTTOM,
            offBoard = (sx, sy) => sx < left || sx > right || sy < top || sy > bottom,
            // The arrow for cell c, at (sx, sy) on the screen
            edgeArrow = (c, sx, sy, color, size) => {
                const ax = Math.min(right - ARROW_INSET, Math.max(left + ARROW_INSET, sx)),
                    ay = Math.min(bottom - ARROW_INSET, Math.max(top + ARROW_INSET, sy)),
                    angle = Math.atan2(sy - (top + bottom) / 2, sx - (left + right) / 2),
                    back = ARROW_DIST_GAP * size;
                ctx.save(); ctx.translate(ax, ay); ctx.rotate(angle); ctx.scale(size, size);
                ctx.fillStyle = css(color);
                ctx.beginPath(); ctx.moveTo(12, 0); ctx.lineTo(-8, -8); ctx.lineTo(-8, 8); ctx.closePath(); ctx.fill();
                ctx.restore();
                ctx.save();
                ctx.font = `600 ${ARROW_DIST_FONT}px ui-sans-serif, system-ui, sans-serif`;
                ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
                ctx.lineWidth = 3; ctx.strokeStyle = '#000a'; ctx.lineJoin = 'round'; ctx.fillStyle = css(color);
                const text = String(V.edgeDistance(c, sx, sy)),
                    tx = ax - Math.cos(angle) * back, ty = ay - Math.sin(angle) * back;
                ctx.strokeText(text, tx, ty);
                ctx.fillText(text, tx, ty);
                ctx.restore();
            };
        // (The current map's cell (0, 0): see GameMap.js)
        const [mx, my] = game.gameMap.origin,
            [ox, oy] = cellCenter(mx, my);
        if (offBoard(ox, oy)) edgeArrow({x:mx, y:my}, ox, oy, '--origin-arrow', ORIGIN_ARROW_SIZE);
        // (One seen through a bridge: where it's drawn there; else one on another map isn't)
        const here = e => {
            const c = V.portalFrom?.get(game.key(e.x, e.y));
            return c ? {x:c[0], y:c[1]} : e.mapId === game.gameMap.id ? e : null;
        };
        for (const leader of game.piecesOf('enemy').filter(e => !game.parent(e))) {
            const seen = game.group(leader).filter(e => game.inSight(e.x, e.y) && here(e))
                .map(e => [here(e), cellCenter(here(e).x, here(e).y), e]);
            if (seen.length && seen.every(([, [sx, sy]]) => offBoard(sx, sy))) {
                const [e, at] = seen.find(([, , q]) => q === leader) ?? seen[0];
                edgeArrow(e, ...at, '--enemy-arrow', ENEMY_ARROW_SIZE);
            }
        }
        // (Not your core in another map)
        const core = game.getPlayerCore();
        if (core?.mapId === game.gameMap.id) {
            const [sx, sy] = cellCenter(core.x, core.y);
            if (offBoard(sx, sy)) edgeArrow(core, sx, sy, '--core', 1);
        }
        
    };
})(hc);