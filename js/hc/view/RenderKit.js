(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  What the board's drawing shares (see Render.js, RenderCells.js and RenderTerrain.js):
        colors, hex geometry and shading, kept in pkg.renderKit. */
    const V = pkg.view,
        {cam, css, scaleAt, cellZ, cellCenter, draw} = V,
        
        {cfg:{SHADOW}, ICON_DIR} = pkg,
        
        // A see-through solid's fill is drawn as see-through as it is, but at least this
        // strong, so it still shows (its edges are drawn in full).
        SOLID_MIN_FILL = 0.25,
        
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
        
        // Once a solid or fixture at cell c is damaged (hp of maxHp left), or from the first
        // with always, a bar across its middle shows how much it has left (s: a hex's size,
        // in px, there).
        drawDamage = (c, hp, maxHp, s = cam.size, always = false) => {
            if ((hp < maxHp || always) && s >= 22) {
                const [cx, cy] = cellCenter(c.x, c.y),
                    w = s * 0.56,
                    h = Math.max(3, s * 0.06);
                ctx.fillStyle = css('--grid');
                ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
                ctx.fillStyle = css('--dmg');
                ctx.fillRect(cx - w / 2, cy - h / 2, w * Math.max(0, hp) / maxHp, h);
            }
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
        
        // A hex's size, in px, on cell (x, y)'s top, as it's drawn (bigger the higher, in
        // perspective: see View.scaleAt), for what's drawn on it.
        sizeAt = (x, y) => cam.size * scaleAt(cellZ(x, y)),
        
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
        
        // Adds a polygon to the path, its corners on the screen, q ([x0, y0, ...]), always the
        // same way round, so that filling or clipping to several takes in where they overlap
        // only once (by the nonzero rule).
        addPoly = q => {
            let area = 0;
            for (let i = 0; i < q.length; i += 2) {
                const j = (i + 2) % q.length;
                area += q[i] * q[j + 1] - q[j] * q[i + 1];
            }
            const n = q.length / 2;
            for (let k = 0; k < n; k++) {
                const i = 2 * (area < 0 ? n - 1 - k : k);
                if (k) {
                    ctx.lineTo(q[i], q[i + 1]);
                } else {
                    ctx.moveTo(q[i], q[i + 1]);
                }
            }
            ctx.closePath();
        },
        
        // Whether a teleporter's turning in this frame (see RenderCells.js: drawTeleporter),
        // whether bubbles are drifting on running water in it (bubbles: see
        // RenderTerrain.drawBubbles), and the timer to draw the next, if one's set (see
        // Render.js: render)
        turning = {on:false, bubbles:false, timer:null};
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    pkg.renderKit = {
        FOG_DIM, dataColor, iconPath, solidFillAlpha, shadowDir, CORNERS, NORMALS, HEX_RADIUS,
        HEX_APOTHEM, HEX_AREA, hullOf, polyArea, sweep, cutToHex, rgbaOf, sideColor, drawDamage,
        cutColor, fogged, litColor, sizeAt, turning, addPoly
    };
})(hc);
