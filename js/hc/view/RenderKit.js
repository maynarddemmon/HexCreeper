(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  What the board's drawing shares (see Render.js, and the others named Render…):
        colors, hex geometry and shading, kept in pkg.renderKit. */
    const V = pkg.view,
        {cam, css, scaleAt, cellZ, draw} = V,
        
        {cfg:{SHADOW}, ICON_DIR} = pkg,
        
        // A see-through solid's fill is drawn as see-through as it is, but at least this
        // strong, so it still shows (its edges are drawn in full).
        SOLID_MIN_FILL = 0.25,
        
        // How much of what's drawn over the board shows on a cell out of sight, as a cell
        // shows through the fog's dimming (--fog: 60% black)
        FOG_DIM = 0.4,
        
        // A color from data (any CSS color, or a --variable), or the fallback --variable.
        dataColor = (c, fallback) => c ? (c.startsWith('--') ? css(c) : c) : css(fallback),
        
        // Status effect icons (see RenderPieces.drawIcons): an effect kind's icon, one of img/icons'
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
        // One light, so every shadow falls the same way: away from it, at its angle: SHADOW's,
        // or, on a map under the sky, the sun's or the moon's (Maynard, 12-29: see Daytime.js).
        
        // What light the map you're on has shadows from: {angle, length, strength (of them, by
        // SHADOW's color's), up (how much what faces it is lit, and what faces away shaded)}
        shadowLight = () => {
            const {gameMap, turn} = pkg.app.game;
            return gameMap?.daylight ? pkg.skyOf(turn) : {angle:SHADOW.angle, length:SHADOW.length, strength:1, up:1};
        },
        
        // All of it that what's drawn on a cell's tile goes by, a step at a time, so it isn't
        // drawn again each turn: [angle, strength, up]
        shadowSign = () => {
            const {angle, strength, up} = shadowLight();
            return [angle, Math.round(strength * 10) / 10, Math.round(up * 10) / 10];
        },
        
        // Where shadows fall, as a unit vector on the screen
        shadowDir = (angle = shadowLight().angle) => {
            const a = angle * Math.PI / 180;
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
        
        // A color as the shaders have it: each 0 to 1
        rgb = c => {
            const [r, g, b, a] = rgbaOf(c);
            return [r / 255, g / 255, b / 255, a];
        },
        
        // The light there is on map m (see GameMap: light, tint, and by the time of day:
        // daylight), [red, green, blue], 0 to 1, as dark, and as far from white, as the
        // darkness preference has it. A dark map's drawn lighter than it is, this at the least:
        // what can't be seen for the dark isn't in sight (Maynard, 12-30: see Light.js), and
        // what is should be told apart
        DAYLIGHT = [1, 1, 1],
        SHOWN_LEAST = 0.45,
        lightOf = m => {
            const {light:own = 1, tint = DAYLIGHT, daylight = false} = m ?? {},
                light = SHOWN_LEAST + (1 - SHOWN_LEAST) * own,
                sky = daylight ? pkg.skyOf(V.game.turn).light : DAYLIGHT;
            return tint.map((v, i) => 1 - (1 - light * v * sky[i]) * pkg.cfg.DARKNESS / 100);
        },
        
        /*  Color c (any CSS color) as a side facing the way (nx, ny) (a unit vector on the
            board) is in the light: as RenderGL.js's sideOf has the board's. */
        sideColor = (c, nx, ny) => {
            const [r, g, b, a] = rgbaOf(c), [ux, uy] = shadowDir(),
                lit = -(nx * ux + ny * uy) * shadowLight().up,
                [to, f] = lit > 0 ? [255, 0.3 * lit] : [0, 0.45 * -lit],
                tone = v => Math.round(v * 0.85 + (to - v * 0.85) * f);
            return `rgba(${tone(r)},${tone(g)},${tone(b)},${a})`;
        },
        
        // A hex's size, in px, on cell (x, y)'s top, as it's drawn (bigger the higher, in
        // perspective: see View.scaleAt), for what's drawn on it.
        sizeAt = (x, y) => cam.size * scaleAt(cellZ(x, y)),
        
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
        // RenderAir.layBubbles), whether a light's swelling or writhing (glow: see
        // RenderGL.glowsNow), and the timer to draw the next, if one's set (see
        // Render.js: render)
        turning = {on:false, bubbles:false, glow:false, timer:null};
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    pkg.renderKit = {
        FOG_DIM, dataColor, iconPath, solidFillAlpha, shadowLight, shadowSign, shadowDir, CORNERS, NORMALS, HEX_RADIUS,
        HEX_APOTHEM, HEX_AREA, hullOf, polyArea, cutToHex, rgbaOf, rgb, DAYLIGHT, lightOf, sideColor, sizeAt, turning, addPoly
    };
})(hc);
