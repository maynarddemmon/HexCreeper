(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        V = pkg.view,
        {
            ctx, game, cam, css, worldToScreen, screenToWorld, cellCenter, 
            inView, addCellPath, strokeRegion, sameCell, draw, fillCell
        } = V,
        
        {
            cfg:{PIECE_R, CORE_BORDER, RING_GAP, ANIM, SHADOW, HEADER_HEIGHT, FOOTER_HEIGHT, MISSILE, TELEPORTER},
            FIXTURE_HEAL, FIXTURE_LOOT, FIXTURE_FEATURE,
            PIECE_TYPES,
            AP_UNIT, VITAL_UNIT, ICON_DIR, hexDist, clamp, TERRAIN_STEPS_PER_METER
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
        
        // A hole's rim lines fade into it in this many steps (see drawTile): each a part of
        // the line drawn fainter, rather than a gradient, since making a gradient for every
        // line every frame made the browser hold on to a lot of memory.
        FADE_STEPS = 6,
        
        // Where a heal, harm or loot tile's magnitude goes, from its center, in cells (and
        // its other numbers, mirrored; see drawTileLabels).
        TILE_LABEL_OFFSET = [0.3, 0.32],
        
        // A see-through solid's fill is drawn as see-through as it is, but at least this
        // strong, so it still shows (its edges are drawn in full).
        SOLID_MIN_FILL = 0.25,
        
        // Heights (see drawRelief): how far a highlight or a shadow reaches from the edge of
        // a rise, in cells for each meter of it, and the farthest; how strong a highlight
        // is; how much lighter (or darker) a cell is for each meter up (or down), and the
        // most; and a ledge mark's width, in cells (at least a pixel and a half).
        RELIEF_REACH = 0.4,
        RELIEF_REACH_MAX = 0.5,
        RELIEF_LIGHT = 0.18,
        RELIEF_TINT = 0.05,
        RELIEF_TINT_MAX = 0.3,
        LEDGE_WIDTH = 0.05,
        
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
        
        // Fills the see-through walls among tiles (the terrain records drawn: each solid
        // as one shape, so the fills don't darken where neighbors overlap). Opaque ones are
        // filled with the rest of their wall (drawTile).
        fillSeeThroughSolids = tiles => {
            const bySolid = new Map(); // solid kind -> its walls
            for (const t of tiles) {
                const solid = game.solidOf(t);
                if (game.isWallRecord(t) && solidFillAlpha(solid) < 1) {
                    if (!bySolid.has(solid)) bySolid.set(solid, []);
                    bySolid.get(solid).push(t);
                }
            }
            for (const [solid, walls] of bySolid) {
                ctx.beginPath();
                for (const t of walls) addCellPath(t.x, t.y, -0.5);
                ctx.globalAlpha = solidFillAlpha(solid);
                ctx.fillStyle = dataColor(solid?.fillColor, '--solid');
                ctx.fill();
                ctx.globalAlpha = 1;
            }
        },
        
        // ---- Shadows (cfg.SHADOW, from data/environs.json5) ----
        // One light, so every shadow falls the same way: away from it, at SHADOW.angle. A
        // solid's shadow is its hex moved that way by its length, on the floor below it,
        // as dark as its coverage; a hole's is the shadow of its rim on the side the light
        // comes from, falling into it. Each is drawn as one shape for all the tiles with
        // the same shadow (so overlaps don't darken), and blurred by hand: filled three
        // times, a little smaller, as is and a little bigger (a hole's a little shorter, as
        // is and a little longer), each a third as dark, so its edge fades over blur px.
        // (The canvas's own blur, filter or shadowBlur, costs a lot every frame, by area.)
        
        // Where shadows fall, as a unit vector on the screen
        shadowDir = () => {
            const a = SHADOW.angle * Math.PI / 180;
            return [Math.cos(a), Math.sin(a)];
        },
        
        // A solid's or a surface's shadow's length, in px
        shadowLengthOf = def => (def?.shadowLength ?? SHADOW.length) * cam.size,
        
        // The blur's passes: [inset in px, how dark of the shadow's color]
        blurPasses = () => SHADOW.blur > 0 ? [[SHADOW.blur / 2, 1 / 3], [0, 1 / 3], [-SHADOW.blur / 2, 1 / 3]] : [[0, 1]],
        
        /*  The shadows of the walls among tiles, on the floor (only where it's known, with
            known, whether a cell is: else all of it). Kept off what isn't known by painting
            the fog back over the cells that aren't, near enough a solid for its shadow to
            reach: far fewer than all the known cells, which as a clip took most of the time
            zoomed out. (A cell not known is only the background and the fog: see render.) */
        drawSolidShadows = (tiles, known) => {
            const groups = new Map(), // "length,darkness" -> {len, alpha, tiles}
                unknown = new Map(); // key -> [x, y]: cells not known, within a shadow's reach
            for (const t of tiles) {
                if (game.isWallRecord(t)) {
                    const solid = game.solidOf(t),
                        len = shadowLengthOf(solid),
                        alpha = (solid?.coverage ?? 100) / 100,
                        key = len + ',' + alpha;
                    if (len > 0 && alpha > 0) {
                        if (!groups.has(key)) groups.set(key, {len, alpha, tiles:[]});
                        groups.get(key).tiles.push(t);
                        if (known) {
                            for (const c of pkg.hex.disk(t.x, t.y, Math.ceil(len / cam.size))) {
                                const k = game.key(c.x, c.y);
                                if (!unknown.has(k) && !known(c.x, c.y)) unknown.set(k, [c.x, c.y]);
                            }
                        }
                    }
                }
            }
            if (groups.size) {
                const [ux, uy] = shadowDir();
                ctx.save();
                ctx.fillStyle = SHADOW.color;
                for (const {len, alpha, tiles:group} of groups.values()) {
                    ctx.save();
                    ctx.translate(ux * len, uy * len);
                    for (const [inset, dark] of blurPasses()) {
                        ctx.globalAlpha = dark * alpha;
                        ctx.beginPath();
                        for (const t of group) addCellPath(t.x, t.y, inset);
                        ctx.fill();
                    }
                    ctx.restore();
                }
                ctx.restore();
                if (unknown.size) {
                    ctx.beginPath();
                    for (const [x, y] of unknown.values()) addCellPath(x, y, 0);
                    ctx.fillStyle = css('--bg');
                    ctx.fill();
                    ctx.fillStyle = css('--fog');
                    ctx.fill();
                }
            }
        },
        
        /*  The shadows in the holes among tiles: from each edge of a hole that faces the
            light and isn't against another hole, a band its length long falls into it
            (only inside the holes). */
        drawHoleShadows = tiles => {
            const holes = tiles.filter(t => game.isHoleRecord(t)),
                [ux, uy] = shadowDir(),
                rims = []; // [ax, ay, bx, by, length in px]
            for (const t of holes) {
                const len = shadowLengthOf(game.surfaceOf(t));
                if (len > 0) {
                    const [cx, cy] = cellCenter(t.x, t.y),
                        pts = pkg.hex.corners(t.x, t.y).map(([wx, wy]) => worldToScreen(wx, wy));
                    for (const [dx, dy, a, b] of pkg.hex.edges) {
                        const [ax, ay] = pts[a], [bx, by] = pts[b];
                        // Facing the light: its outward side is towards where the light comes from.
                        if (!game.isHole(t.x + dx, t.y + dy) &&
                            ((ax + bx) / 2 - cx) * ux + ((ay + by) / 2 - cy) * uy < 0) {
                            rims.push([ax, ay, bx, by, len]);
                        }
                    }
                }
            }
            if (rims.length) {
                ctx.save();
                ctx.beginPath();
                for (const t of holes) addCellPath(t.x, t.y, -0.5);
                ctx.clip();
                ctx.fillStyle = SHADOW.color;
                for (const [inset, dark] of blurPasses()) {
                    ctx.globalAlpha = dark;
                    ctx.beginPath();
                    for (const [ax, ay, bx, by, len] of rims) {
                        // Each band the same way round, so where they overlap they fill as one.
                        const l = Math.max(0, len - inset), ox = ux * l, oy = uy * l,
                            [px, py, qx, qy] = (bx - ax) * oy - (by - ay) * ox >= 0 ? [ax, ay, bx, by] : [bx, by, ax, ay];
                        ctx.moveTo(px, py);
                        ctx.lineTo(qx, qy);
                        ctx.lineTo(qx + ox, qy + oy);
                        ctx.lineTo(px + ox, py + oy);
                        ctx.closePath();
                    }
                    ctx.fill();
                }
                ctx.restore();
            }
        },
        
        /*  Heights (see Terrain.js) on open ground you know (known, whether a cell is: else
            all of it), among tiles: each cell not at 0 lighter the higher it is, or darker
            the lower (RELIEF_TINT a meter); and with shadows, for each edge where one cell
            stands higher than the other and the higher is toward the light or away from it
            (see shadowDir), the rise's shadow falls into the lower cell, or its rim facing
            the light is lit, in a band from the edge as far as RELIEF_REACH a meter of it.
            Only around open ground that isn't at 0, so flat ground costs nothing. Returns
            the edges that are climbs (see Terrain.isClimb), [[ax, ay, bx, by]] on the
            screen, for their ledge marks (see drawLedges), which go over the grid lines,
            shadows or not. */
        drawRelief = (tiles, known, shadows) => {
            const raised = tiles.filter(t => t.top && game.isGroundRecord(t)),
                ledges = [];
            if (!raised.length) return ledges;
            // (Each tint as one shape: "up,alpha" -> [cells])
            const tints = new Map();
            for (const t of raised) {
                const m = t.top / TERRAIN_STEPS_PER_METER,
                    key = (m > 0) + ',' + Math.round(100 * Math.min(RELIEF_TINT_MAX, RELIEF_TINT * Math.abs(m))) / 100;
                if (!tints.has(key)) tints.set(key, []);
                tints.get(key).push(t);
            }
            for (const [key, cells] of tints) {
                const [up, alpha] = key.split(',');
                ctx.beginPath();
                for (const t of cells) addCellPath(t.x, t.y, -0.5);
                ctx.globalAlpha = Number(alpha);
                ctx.fillStyle = up === 'true' ? css('--relief-light') : css('--relief-dark');
                ctx.fill();
            }
            ctx.globalAlpha = 1;
            const [ux, uy] = shadowDir(),
                bands = {shade:[], light:[]}, // [ax, ay, bx, by, reach in px], each with the cells it falls in
                into = {shade:[], light:[]},
                isRaised = new Set(raised.map(t => game.key(t.x, t.y)));
            for (const t of raised) {
                const pts = pkg.hex.corners(t.x, t.y).map(([wx, wy]) => worldToScreen(wx, wy));
                for (const [dx, dy, a, b] of pkg.hex.edges) {
                    const nx = t.x + dx, ny = t.y + dy;
                    // (Each edge once: between two raised cells, from the one with the lower key)
                    if (isRaised.has(game.key(nx, ny)) && game.key(nx, ny) < game.key(t.x, t.y) ||
                        game.isWall(nx, ny) || game.isHole(nx, ny)) continue;
                    const rise = (game.standingTop(nx, ny) - t.top) / TERRAIN_STEPS_PER_METER;
                    if (!rise || (known && (!known(t.x, t.y) || !known(nx, ny)))) continue;
                    const [ax, ay] = pts[a], [bx, by] = pts[b],
                        [wx, wy] = pkg.hex.center(dx, dy),
                        // (How much the higher one is toward the light from the lower one)
                        toward = -(rise > 0 ? wx * ux + wy * uy : -(wx * ux + wy * uy)),
                        reach = Math.min(RELIEF_REACH_MAX, RELIEF_REACH * Math.abs(rise)) * cam.size * Math.abs(toward),
                        [hx, hy] = rise > 0 ? [nx, ny] : [t.x, t.y],
                        [lx, ly] = rise > 0 ? [t.x, t.y] : [nx, ny];
                    if (game.isClimb(rise)) ledges.push([ax, ay, bx, by]);
                    if (!shadows || reach < 0.5) continue;
                    const kind = toward > 0 ? 'shade' : 'light';
                    bands[kind].push([ax, ay, bx, by, reach]);
                    into[kind].push(kind === 'shade' ? [lx, ly] : [hx, hy]);
                }
            }
            for (const kind of ['shade', 'light']) {
                if (!bands[kind].length) continue;
                ctx.save();
                ctx.beginPath();
                for (const [x, y] of into[kind]) addCellPath(x, y, -0.5);
                ctx.clip();
                ctx.fillStyle = kind === 'shade' ? SHADOW.color : css('--relief-light');
                for (const [inset, dark] of blurPasses()) {
                    ctx.globalAlpha = dark * (kind === 'shade' ? 1 : RELIEF_LIGHT);
                    ctx.beginPath();
                    for (const [ax, ay, bx, by, len] of bands[kind]) {
                        // (Each band the same way round, so where they overlap they fill as one)
                        const l = Math.max(0, len - inset), ox = ux * l, oy = uy * l,
                            [px, py, qx, qy] = (bx - ax) * oy - (by - ay) * ox >= 0 ?
                                [ax, ay, bx, by] : [bx, by, ax, ay];
                        ctx.moveTo(px, py);
                        ctx.lineTo(qx, qy);
                        ctx.lineTo(qx + ox, qy + oy);
                        ctx.lineTo(px + ox, py + oy);
                        ctx.closePath();
                    }
                    ctx.fill();
                }
                ctx.restore();
            }
            return ledges;
        },
        
        // A ledge mark on each edge that's a climb (see drawRelief: ledges, on the screen).
        drawLedges = ledges => {
            if (!ledges.length) return;
            ctx.beginPath();
            for (const [ax, ay, bx, by] of ledges) {
                ctx.moveTo(ax, ay);
                ctx.lineTo(bx, by);
            }
            ctx.lineWidth = Math.max(1.5, LEDGE_WIDTH * cam.size);
            ctx.strokeStyle = css('--ledge');
            ctx.stroke();
            ctx.lineWidth = 1;
        },
        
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
        // middle shows how much it has left.
        drawDamage = (c, hp, maxHp) => {
            if (hp < maxHp && cam.size >= 22) {
                const s = cam.size,
                    [cx, cy] = cellCenter(c.x, c.y),
                    w = s * 0.56,
                    h = Math.max(3, s * 0.06);
                ctx.fillStyle = css('--grid');
                ctx.fillRect(cx - w / 2, cy - h / 2, w, h);
                ctx.fillStyle = css('--dmg');
                ctx.fillRect(cx - w / 2, cy - h / 2, w * Math.max(0, hp) / maxHp, h);
            }
        },
        
        // Open ground with a surface of its own (t, its terrain record): its hex (and half a
        // pixel more, so there's no seam) in its surface's color (the grid lines go over it,
        // as on the base surface). A column (see Terrain.columnOf: solid, its solid) in its
        // solid's color, as a wall is, under what lies on it.
        drawFloor = (t, solid = null) => {
            ctx.beginPath();
            addCellPath(t.x, t.y, -0.5);
            ctx.fillStyle = solid ? dataColor(solid.fillColor, '--solid') :
                dataColor(game.surfaceOf(t)?.fillColor, '--bg');
            ctx.fill();
        },
        
        // A wall or a hole (t, its terrain record).
        drawTile = t => {
            if (game.isWallRecord(t)) {
                // In its solid's colors, if it has them, filling the whole hex so walls of a
                // solid run together: the outline is only on edges that don't meet a wall of
                // the same solid (sameTerrain). A see-through one is already filled
                // (fillSeeThroughSolids).
                const solid = game.solidOf(t),
                    [cx, cy] = cellCenter(t.x, t.y),
                    inset = 1,
                    pts = pkg.hex.corners(t.x, t.y).map(([wx, wy]) => {
                        const [px, py] = worldToScreen(wx, wy),
                            d = Math.hypot(px - cx, py - cy) || 1;
                        return [px - (px - cx) * inset / d, py - (py - cy) * inset / d];
                    });
                // Half a pixel bigger, so neighboring fills overlap rather than leave a faint
                // antialiased seam between them.
                if (solidFillAlpha(solid) >= 1) {
                    ctx.beginPath();
                    addCellPath(t.x, t.y, -0.5);
                    ctx.fillStyle = dataColor(solid?.fillColor, '--solid');
                    ctx.fill();
                }
                // Where an edge's neighbor isn't drawn, the corner is an outside corner of
                // the joined shape, and this hex's line and the next hex's stop short of each
                // other (each is inset into its own hex): run the line on past the corner, by
                // the inset, to where it meets the neighbor's line; round caps then join the two.
                const lineWidth = Math.max(1, cam.size * 0.03),
                    ext = inset,
                    edges = pkg.hex.edges,
                    drawn = edges.map(([dx, dy]) => !sameTerrain(t, t.x + dx, t.y + dy));
                ctx.beginPath();
                edges.forEach(([, , a, b], i) => {
                    if (drawn[i]) {
                        const [ax, ay] = pts[a], [bx, by] = pts[b],
                            len = Math.hypot(bx - ax, by - ay) || 1,
                            ux = (bx - ax) / len, uy = (by - ay) / len,
                            pre = drawn[(i + 5) % 6] ? 0 : ext,
                            post = drawn[(i + 1) % 6] ? 0 : ext;
                        ctx.moveTo(ax - ux * pre, ay - uy * pre);
                        ctx.lineTo(bx + ux * post, by + uy * post);
                    }
                });
                ctx.strokeStyle = dataColor(solid?.borderColor, '--solid-edge');
                ctx.lineWidth = lineWidth;
                ctx.lineCap = 'round';
                ctx.stroke();
                ctx.lineCap = 'butt';
                drawDamage(t, t.hp, solid?.hp ?? t.hp);
                return;
            }
            
            if (game.isHoleRecord(t)) {
                // In its kind's color, if it has one, filling the whole hex (and half a pixel
                // more, so there's no seam), so holes of a kind run together into one bigger
                // hole, with no grid line between them (sameTerrain).
                const fillColor = game.surfaceOf(t)?.fillColor,
                    fill = fillColor ? (fillColor.startsWith('--') ? css(fillColor) : fillColor) : css('--hole');
                ctx.beginPath();
                addCellPath(t.x, t.y, -0.5);
                ctx.fillStyle = fill;
                ctx.fill();
                // Lines in from the corners on the hole's rim, as thin as the grid, fading into
                // the dark, so it reads as a pit rather than a cell in fog. Corner i is between
                // edges i - 1 and i. From a corner that sticks out (no neighbor of the hole at
                // it) the line heads for the center. From one the rim turns in at (more than
                // 180°: one neighbor of the hole at it) it heads along the edge shared with that
                // neighbor, following the grid; the neighbor draws the same line. Where the
                // rim turns in at both ends of that edge (a choke point), the lines from either
                // end go only halfway, so they don't run over each other. A corner inside the
                // bigger hole gets none.
                const [cx, cy] = cellCenter(t.x, t.y),
                    pts = pkg.hex.corners(t.x, t.y).map(([wx, wy]) => worldToScreen(wx, wy)),
                    same = pkg.hex.edges.map(([dx, dy]) => sameTerrain(t, t.x + dx, t.y + dy));
                ctx.lineWidth = 1;
                ctx.strokeStyle = css('--hole-line');
                pts.forEach(([px, py], i) => {
                    const before = same[(i + 5) % 6],
                        after = same[i];
                    if (!(before && after)) {
                        const [hx, hy] = before ? pts[(i + 5) % 6] : after ? pts[(i + 1) % 6] : [cx, cy],
                            choke = before ? !same[(i + 4) % 6] : after && !same[(i + 1) % 6],
                            len = choke ? 0.5 : 1,
                            dx = (hx - px) * len,
                            dy = (hy - py) * len;
                        // From the rim's color to the hole's, 80% of the way along: drawn over
                        // the hole, fading out.
                        for (let n = 0; n < FADE_STEPS; n++) {
                            const a = 0.8 * n / FADE_STEPS,
                                b = 0.8 * (n + 1) / FADE_STEPS;
                            ctx.globalAlpha = 1 - n / FADE_STEPS;
                            ctx.beginPath();
                            ctx.moveTo(px + dx * a, py + dy * a);
                            ctx.lineTo(px + dx * b, py + dy * b);
                            ctx.stroke();
                        }
                        ctx.globalAlpha = 1;
                    }
                });
            }
        },
        
        // A feature (a fixture that does nothing when entered: see Fixtures.js), in its
        // kind's colors (else a solid's), as its kind's shape says: a hexagon inside its
        // cell, faint if it isn't in the way (fainter still if it's been harvested, till
        // it grows back: see SkillUses.js), or a door (drawDoor); a keyhole (a dot in its
        // edge color) if it's locked; with its HP bar once it's damaged.
        drawFeature = t => {
            const kind = game.fixtureType(t),
                fill = dataColor(kind.fillColor, '--solid'),
                edge = dataColor(kind.borderColor, '--solid-edge');
            if (kind.shape === 'door') {
                drawDoor(t, fill, edge);
            } else {
                ctx.globalAlpha = game.fixtureBlocks(t.x, t.y) ? 1 : kind.harvest && !t.state?.grown ? 0.25 : 0.6;
                ctx.beginPath();
                addCellPath(t.x, t.y, cam.size * 0.15);
                ctx.fillStyle = fill;
                ctx.fill();
                ctx.lineWidth = Math.max(1, cam.size * 0.04);
                ctx.strokeStyle = edge;
                ctx.stroke();
                ctx.globalAlpha = 1;
            }
            if (t.state?.locked) {
                const [cx, cy] = cellCenter(t.x, t.y);
                ctx.beginPath();
                ctx.arc(cx, cy, Math.max(1.5, cam.size * 0.07), 0, 2 * Math.PI);
                ctx.fillStyle = edge;
                ctx.fill();
            }
            if (t.hp != null) drawDamage(t, t.hp, kind.hp ?? t.hp);
        },
        
        // A door (a feature of shape "door"): a thick bar across its cell along the wall
        // it's in (from the middle of the edge toward one side to the other's: see
        // Fixtures.js, orientable), shut; swung round from that first end into its back
        // half, open (its state's open). Barred (its state's barred), a shorter bar behind
        // it. Each bar in fill, with an edge.
        drawDoor = (t, fill, edge) => {
            const s = cam.size,
                [cx, cy] = cellCenter(t.x, t.y),
                // From its center toward the center of the cell round from it in direction i
                toward = i => {
                    const [dx, dy] = pkg.hex.dirs[(i + 6) % 6],
                        [nx, ny] = cellCenter(t.x + dx, t.y + dy);
                    return [nx - cx, ny - cy];
                },
                f = t.facing ?? 0,
                [ax, ay] = toward(f + 2).map(v => v / 2),
                [bx, by] = toward(f + 5).map(v => v / 2),
                [k1, k2] = [toward(f + 3), toward(f + 4)],
                back = [k1[0] + k2[0], k1[1] + k2[1]],
                backLength = Math.hypot(...back) || 1,
                [ux, uy] = [back[0] / backLength, back[1] / backLength],
                width = Math.hypot(bx - ax, by - ay),
                thick = Math.max(2, s * 0.12),
                bar = (x1, y1, x2, y2, w) => {
                    ctx.lineCap = 'butt';
                    ctx.beginPath();
                    ctx.moveTo(x1, y1);
                    ctx.lineTo(x2, y2);
                    ctx.strokeStyle = edge;
                    ctx.lineWidth = w + Math.max(1, s * 0.02) * 2;
                    ctx.stroke();
                    ctx.strokeStyle = fill;
                    ctx.lineWidth = w;
                    ctx.stroke();
                };
            if (t.state?.open) {
                bar(cx + ax, cy + ay, cx + ax + ux * width * 0.85, cy + ay + uy * width * 0.85, thick);
            } else {
                bar(cx + ax, cy + ay, cx + bx, cy + by, thick);
                if (t.state?.barred) {
                    const ox = ux * thick * 1.6,
                        oy = uy * thick * 1.6;
                    bar(cx + ax * 0.6 + ox, cy + ay * 0.6 + oy, cx + bx * 0.6 + ox, cy + by * 0.6 + oy, thick * 0.5);
                }
            }
        },
        
        // A fixture (Fixtures.js): heal, harm, loot or a feature, once it's revealed. Over
        // its tile.
        // A teleporter (see Teleporters.js): its hex tinted, and three open rings in it,
        // each smaller; on, they turn (at the time now), each the other way from the next,
        // with moves animated (see TELEPORTER: the frame asks to be drawn again, see
        // render); off, it's dim and they're still.
        drawTeleporter = (t, now) => {
            const s = cam.size,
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
                const s = cam.size,
                    [cx, cy] = cellCenter(t.x, t.y),
                    loot = t.type === FIXTURE_LOOT,
                    heal = t.type === FIXTURE_HEAL,
                    ink = css(loot ? '--loot' : heal ? '--heal' : '--harm');
                ctx.beginPath();
                addCellPath(t.x, t.y, 1);
                ctx.fillStyle = css(loot ? '--loot-bg' : heal ? '--heal-bg' : '--harm-bg');
                ctx.fill();
                ctx.fillStyle = ink;
                if (loot) {
                    // A gold coin.
                    const r = s * 0.17;
                    ctx.beginPath();
                    ctx.arc(cx, cy, r, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.lineWidth = Math.max(1, s * 0.035);
                    ctx.strokeStyle = css('--loot-ink');
                    ctx.beginPath();
                    ctx.arc(cx, cy, r * 0.68, 0, Math.PI * 2);
                    ctx.stroke();
                } else if (heal) {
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
            const s = cam.size,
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
        RANGE_LINE_DASH = [5, 5],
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
        
        // The edges facing out from the ring of cells r from a cell: [dx, dy, a, b] (the
        // cell's offset, its edge's corners), worked out once for each r.
        ringEdges = new Map(),
        outerEdges = r => {
            if (!ringEdges.has(r)) {
                const out = [];
                for (const c of pkg.hex.disk(0, 0, r)) {
                    if (hexDist(c, {x:0, y:0}) !== r) continue;
                    for (const [dx, dy, a, b] of pkg.hex.edges) {
                        if (hexDist({x:c.x + dx, y:c.y + dy}, {x:0, y:0}) > r) out.push([c.x, c.y, a, b]);
                    }
                }
                ringEdges.set(r, out);
            }
            return ringEdges.get(r);
        },
        
        // The selected piece p's attack range (see Attacks.rangeBands; with throwing, an
        // item it's throwing, that throw's): a thick, see-through dashed line round each
        // range increment, and round the distances inside its least range (--range-line);
        // and with tint (in attack mode), each cell in it filled faintly in its band's
        // color, near green to far red (pink inside its least range, where it's harder,
        // purple where it can't), if it's in sight and in the line of fire. Through a level
        // bridge in front of it (see Terrain.seenAs), the cells behind its face are those on
        // its twin's side; drawing the other side through a bridge (see drawWindows), shift
        // is its offset, and the range is drawn moved by it, so it shows there (else [0, 0]).
        drawRange = (p, throwing, tint, [sx, sy] = [0, 0]) => {
            const range = game.rangeBands(p, throwing);
            if (!range) return;
            const rings = range.bands.map((b, i) => [b, bandColor(i, range.bands.length)]);
            if (range.close) rings.unshift([{from:1, to:range.close.to}, css(range.close.blocked ? '--range-blocked' : '--range-close')]);
            if (tint) {
                const sight = game.cellsInSight(); // (once: inSight asks for it each time)
                ctx.globalAlpha = RANGE_TINT_ALPHA;
                for (const [{from, to}, color] of rings) {
                    ctx.fillStyle = color;
                    for (const f of pkg.hex.disk(p.x, p.y, to)) {
                        const d = hexDist(f, p),
                            x = f.x + sx,
                            y = f.y + sy,
                            c = d >= from && inView(x, y) ? game.seenAs(p, f.x, f.y) : null;
                        if (!c || (sight && !sight.has(game.key(c.x, c.y))) ||
                            game.isWall(c.x, c.y) ||
                            (d > 1 && !game.lineOfFire(p, c, c.way))) continue;
                        ctx.beginPath();
                        addCellPath(x, y, 0);
                        ctx.fill();
                    }
                }
            }
            // (The lines all one color, one path: the tints say which is which)
            ctx.globalAlpha = 1;
            ctx.lineWidth = RANGE_LINE_WIDTH;
            ctx.setLineDash(RANGE_LINE_DASH);
            ctx.lineCap = 'butt';
            ctx.beginPath();
            for (const [{to}] of rings) {
                for (const [dx, dy, a, b] of outerEdges(to)) {
                    const x = p.x + dx + sx, y = p.y + dy + sy;
                    if (!inView(x, y)) continue;
                    const cs = pkg.hex.corners(x, y), [ax, ay] = worldToScreen(...cs[a]), [bx, by] = worldToScreen(...cs[b]);
                    ctx.moveTo(ax, ay);
                    ctx.lineTo(bx, by);
                }
            }
            ctx.strokeStyle = css('--range-line');
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.globalAlpha = 1;
        },
        
        // Fills the cells, as one path (quicker than a fill for each, now that a cell's
        // outline isn't closed with closePath: see View.addCellPath).
        fillCells = (cells, color) => {
            ctx.fillStyle = dataColor(color);
            ctx.beginPath();
            for (const c of cells) addCellPath(c.x, c.y, 0);
            ctx.fill();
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
        (sx, sy) on the screen, some of which you can see. For off-board arrows. */
    V.edgeDistance = (c, sx, sy) => {
        const right = V.W - BOARD_INSET_RIGHT, bottom = V.H - BOARD_INSET_BOTTOM;
        return hexDist(c, V.cellAt(
            Math.min(right - 1, Math.max(BOARD_INSET_LEFT, sx)), Math.min(bottom - 1, Math.max(BOARD_INSET_TOP, sy))
        ));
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
        // map (see Game.getSelected)
        V.reframe();
        const panning = V.stepPan(now);
        ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
        crossings.clear();
        overlays.length = 0;
        drawBoard(now);
        drawWindows(now);
        drawCrossings();
        drawOverlays();
        drawIndicators();
        
        game.effects = game.effects.filter(f => now - f.t0 < (f.dur ?? FX_MS));
        if (game.effects.length || game.motions.length || panning) {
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
    
    /*  Draws the board as the camera sees it: floor and fog, quadrant tint, tiles, grid
        lines, highlights, the golden path, links, pieces and effects. shift: drawing the
        other side through a bridge (through), its offset (see drawWindows; the selected
        piece's range is drawn moved by it, if it's in front of it: see drawRange). */
    const drawBoard = (now, shift = [0, 0], through = null) => {
        const {W , H}= V,
            s = cam.size,
            [x0, y0] = screenToWorld(0, 0),
            [x1, y1] = screenToWorld(W, H),
            visible = [...pkg.hex.visibleCells(x0, y0, x1, y1)],
            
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
        const known = sight ? visible.filter(c => isKnown(c.x, c.y)) : visible,
            knownKeys = known.map(c => game.key(c.x, c.y)),
            // What of store (the world's tiles, fixtures, ...: see GameMap.js, World) is on
            // the known cells on screen
            shown = store => {
                const out = [];
                for (const k of knownKeys) {
                    const o = store.get(k);
                    if (o) out.push(o);
                }
                return out;
            },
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
        
        // Background: fog everywhere, then the base surface (the map's, or plain) on known
        // cells.
        const floorColor = game.baseSurface(src)?.fillColor || '--bg';
        ctx.fillStyle = dataColor(sight ? '--bg' : floorColor);
        ctx.fillRect(0, 0, W, H);
        if (sight) {
            ctx.fillStyle = css('--fog');
            ctx.fillRect(0, 0, W, H);
            fillCells(known, floorColor);
        }
        
        // Visited quadrants, with a tile generator that has them
        // (Its own cells: see MapCells.js)
        const {visitedQuads:visited, quads} = src.tileGenerator,
            [fx, fy] = src.origin;
        if (visited) fillCells(known.filter(c => visited.has(quads.key(c.x - fx, c.y - fy))), '--visited');
        
        // Terrain: open ground with a surface of its own first (shadows fall on it), then
        // walls and holes
        // (Not one that's like plain ground, only higher or lower, say: it's drawn as the
        // background is, the visited tint and all. A column, in its solid's color.)
        const tilesShown = shown(game.world.terrain),
            plain = game.baseSurface(src);
        for (const t of tilesShown) {
            if (!game.isGroundRecord(t)) continue;
            const column = game.columnOf(t);
            if (column) drawFloor(t, column);
            if (game.surfaceOf(t) !== plain) drawFloor(t);
        }
        // (Not zoomed out past SHADOW.minSize, where they'd hardly show, and cost the most)
        const shadows = SHADOW.on && s >= SHADOW.minSize,
            // (How high open ground is: see drawRelief)
            ledges = drawRelief(tilesShown, sight ? isKnown : null, shadows);
        // (A level bridge's row casts none: from in front, what's seen through it is drawn
        // there: see drawWindows)
        if (shadows) {
            drawSolidShadows(tilesShown.filter(t => game.solidOf(t)?.id !== pkg.bridges.BRIDGE_SOLID), sight ? isKnown : null);
        }
        fillSeeThroughSolids(tilesShown);
        for (const t of tilesShown) if (!game.isGroundRecord(t)) drawTile(t);
        if (shadows) drawHoleShadows(tilesShown);
        
        // Heals, harms, loot and features (fixtures), over their tiles
        for (const f of shown(game.world.fixtures)) drawFixture(f);
        
        // Teleporters, on cells you know
        for (const t of shown(game.world.teleporters)) drawTeleporter(t, now);
        
        // What's on the ground, on cells you know
        for (const g of shown(game.world.ground)) drawGround(g);
        
        // The area of the heal, harm or loot under the pointer, if it reaches past it.
        const hoverFixture = V.hover && game.fixtureAt(V.hover.x, V.hover.y);
        if (hoverFixture && game.fixtureType(hoverFixture).area.radius > 0) {
            strokeRegion(hoverFixture, game.fixtureType(hoverFixture).area.radius, '--' + hoverFixture.type);
        }
        
        // Grid lines: the same everywhere (quadrants show only as the visited tint), and
        // none between solids or holes of the same subtype, which run together.
        ctx.lineWidth = 1;
        // each hex draws its NE, E and SE edges, so every edge is drawn once; only edges
        // touching a known cell. One path on the context, not a Path2D: like gradients, a
        // Path2D made every frame holds native memory until a GC, which comes rarely.
        ctx.beginPath();
        for (const c of visible) {
            const cKnown = isKnown(c.x, c.y);
            // (Its tile looked up only for an edge that touches a known cell)
            let cs = null, tile;
            for (let e = 0; e < 3; e++) {
                const [dx, dy, a, b] = pkg.hex.edges[e];
                if (!cKnown && !isKnown(c.x + dx, c.y + dy)) continue;
                if (tile === undefined) tile = game.terrainAt(c.x, c.y);
                if (!(tile && sameTerrain(tile, c.x + dx, c.y + dy))) {
                    cs ??= pkg.hex.corners(c.x, c.y);
                    const [ax, ay] = worldToScreen(...cs[a]), [bx, by] = worldToScreen(...cs[b]);
                    ctx.moveTo(ax, ay);
                    ctx.lineTo(bx, by);
                }
            }
        }
        ctx.strokeStyle = css('--grid');
        ctx.stroke();
        drawLedges(ledges);
        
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
            // The cells the selected piece can jump to.
            fillCell(sel.x, sel.y, '--sel-bg');
            for (const q of game.jumpTargets(sel)) {
                fillCell(q.x, q.y, sameCell(V.hover, q) ? '--move-hover' : '--move');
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
            if (sel.owner === 'player' && ranged) drawRange(sel, V.throwing(), true, shift);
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
            if (par) strokeRegion(par, game.gameMap.rules.linkRange, '--range');
            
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
            // Where the hovered move lands: harm cells go red, heal cells bright green, loot gold
            if (hoverMove) for (const [, x, y] of hoverMove.moves) {
                const type = game.fixtureAt(x, y)?.type;
                if (type) fillCell(x, y, '--' + type + '-hover');
            }
            // Show every enemy a group attack would hit
            if (hoverHits) {
                for (const h of hoverHits) if (!sameCell(h.target, V.hover)) fillCell(h.target.x, h.target.y, '--attack-hover');
            }
        }
        
        // The selected piece's range lines (out of attack mode: there, with the tint)
        if (sel?.owner === 'player' && !V.attackMode && ranged) drawRange(sel, null, false, shift);
        
        // Origin marker: the map's cell (0, 0) (see GameMap.js)
        {
            const [sx, sy] = cellCenter(...src.origin);
            if (sx > -s && sx < W + s && sy > -s && sy < H + s) {
                ctx.strokeStyle = css('--grid-major');
                ctx.lineWidth = 1.5;
                const r = s * 0.12;
                ctx.beginPath();
                ctx.moveTo(sx - r, sy);
                ctx.lineTo(sx + r, sy);
                ctx.moveTo(sx, sy - r);
                ctx.lineTo(sx, sy + r);
                ctx.stroke();
            }
        }
        
        // The golden path: a trail of small dots along the core's latest steps, kept
        // faint and small since it's only a reminder of where you've been. Each step starts
        // at the center of its cell and stops a gap short of the next one, where the next
        // step starts, so steps don't overlap; the last step goes all the way to the core.
        // Each step is filled on its own, so retraced steps stack up and look darker. A step
        // through a level bridge is drawn from each end, to where the other end is as seen
        // from it, so its dots are the same either side and meet at the face (see drawWindows).
        const dot = Math.max(0.7, s * 0.025),
            pathStep = (a, b, whole) => {
                if (!inView(a.x, a.y) && !inView(b.x, b.y)) return;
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
        
        // Known cells out of sight are dimmed
        if (sight) fillCells(known.filter(c => !sight.has(game.key(c.x, c.y))), '--fog');
        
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
        if (ghost) {
            for (const [id, x, y] of ghost) {
                const g = game.pieces.get(id),
                    [sx, sy] = cellCenter(x, y);
                PIECE_TYPES[g.type].draw(ctx, sx, sy, s, g, {ghost:true, hl:true, root:g.id === game.playerCoreId});
            }
        }
        
        // Pieces destroyed in an action that hasn't played yet (Game.damage), until it does.
        for (const f of game.effects) {
            const p = f.piece;
            if (p && now < f.t0 && !game.pieces.has(p.id) && inView(p.x, p.y) && (p.owner === 'player' || inSight(p.x, p.y))) {
                const [sx, sy] = cellCenter(p.x, p.y);
                PIECE_TYPES[p.type].draw(ctx, sx, sy, s, p, {root:p.id === game.playerCoreId});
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
            const sp = game.effects.find(f => f.spawn && f.x === p.x && f.y === p.y);
            let scale = place.scale;
            if (sp) { const a = clamp((now - sp.t0) / 250, 0, 1); scale *= 0.3 + 0.7 * a; }
            for (const f of game.effects) {
                if (!f.bump || f.bump.from !== p) continue;
                const age = (now - f.t0) / pkg.animMs(ANIM.BUMP_MS);
                if (age >= 0 && age < 1) {
                    const k = Math.sin(age * Math.PI) * 0.28 * s;
                    const [tx, ty] = cellCenter(f.x, f.y), dx = tx - sx, dy = ty - sy, len = Math.hypot(dx, dy) || 1;
                    sx += dx / len * k; sy += dy / len * k;
                }
            }
            ctx.save();
            ctx.translate(sx, sy); ctx.scale(scale, scale);
            PIECE_TYPES[p.type].draw(ctx, 0, 0, s, p, {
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
                ctx.beginPath(); ctx.arc(sx, sy, s * (PIECE_R + (p.id === game.playerCoreId ? CORE_BORDER : 0)), 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
            }
            // (Its bars and effect icons, which reach out of its cell, after what's drawn
            // through bridges, so that doesn't clip them: see drawOverlays)
            if (s >= 22) overlays.push({p, sx, sy, through:through?.id ?? null});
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
                size = Math.max(12, s * 0.28);
            ctx.font = `600 ${size}px ui-sans-serif, system-ui, sans-serif`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.lineWidth = 3;
            ctx.lineJoin = 'round';
            ctx.strokeStyle = css('--bg');
            const y = sy - barGap(sel, s) - Math.max(8, s * 0.2) - 4;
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
                [sx, sy] = cellCenter(at.x, at.y);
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
    
    /*  Through each level bridge your pieces see through (see Sight.seenThrough), the
        board on its twin's side is drawn where its row and what's behind it are on the
        screen: drawn again, with the camera moved by the bridge's offset, inside the cells
        whose other side is seen through it, its row's cells and those not seen straight
        (behind a bridge you've dug round to, what's seen straight is drawn). So you see
        through it as if the places met. V.portalCells: the key of each such cell on the
        screen -> [x, y], the cell over there that's drawn in it, for the pointer (see
        View.cellAt). */
    const drawWindows = now => {
        const portal = new Map(),
            {via, direct} = game.seenThrough();
        for (const [b, seen] of via) {
            const [mx, my] = b.move,
                row = new Set(b.cells.map(c => game.key(c.x, c.y))),
                cells = [];
            for (const k of seen) {
                const [tx, ty] = pkg.keyCell(k),
                    x = tx - mx,
                    y = ty - my,
                    here = game.key(x, y);
                if (inView(x, y) && !portal.has(here) && !(direct?.has(here) && !row.has(here))) {
                    portal.set(here, [tx, ty]);
                    cells.push([x, y]);
                }
            }
            if (cells.length) {
                const [ox, oy] = pkg.hex.center(mx, my);
                ctx.save();
                ctx.beginPath();
                for (const [x, y] of cells) addCellPath(x, y, -0.5);
                ctx.clip();
                cam.x += ox;
                cam.y += oy;
                try {
                    drawBoard(now, b.move, b);
                } finally {
                    cam.x -= ox;
                    cam.y -= oy;
                    ctx.restore();
                }
            }
        }
        V.portalCells = portal;
        V.portalFrom = new Map([...portal].map(([here, there]) => [game.key(...there), pkg.keyCell(here)]));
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
        const s = cam.size,
            shownAt = ([x, y]) => cellCenter(...(V.portalFrom?.get(game.key(x, y)) ?? [x, y]));
        for (const {p, place:{cross:{from, to, e}}, opts} of crossings.values()) {
            const [ax, ay] = shownAt(from), [bx, by] = shownAt(to),
                sx = ax + (bx - ax) * e,
                sy = ay + (by - ay) * e;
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
        const s = cam.size;
        for (const {p, sx, sy, through} of overlays) {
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