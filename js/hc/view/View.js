/*  Shared view state (pkg.view): the canvas and camera, the game being shown, the
    current input mode, and helpers for drawing cells in either grid shape.
    
    The board is drawn in perspective (see cfg.PERSPECTIVE), as a camera over the middle
    of the view would see it: what's higher drawn bigger, and
    pushed out from the middle, what's lower smaller, drawn in toward it (see scaleAt),
    the camera as high over the ground you're looking at (the focus) as the zoom has it.
    Each cell is drawn as high as cellZ says, cut off where it'd come too near the camera
    (see cutZ), and what's drawn on a cell (cellCenter, addCellPath) is on its top, as
    drawn. */
(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's while drawInto draws there
    // (Maynard, 12-19: the Inventory's hexes, see Render.js, renderCells)
    let ctx = null;
    
    const {min:mathMin, max:mathMax, round:mathRound, hypot:mathHypot, floor:mathFloor, abs:mathAbs} = Math,
        {cfg, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        
        // The canvas is made here and placed into the page by GameView.
        canvas = document.createElement('canvas'),
        boardCtx = ctx = canvas.getContext('2d'),
        cam = {
            x:0.5,
            y:0.5, // world coords at screen center
            size:56 // px per cell
        },
        
        cssCache = {},
        css = name => {
            if (!(name in cssCache)) {
                cssCache[name] = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
            }
            return cssCache[name];
        },
        
        draw = () => {
            // (What's drawn may have changed, not only the time: see RenderGL.js)
            V.asked = true;
            again();
        },
        // Draws the board again, only for the time (what's moving on it) or the camera
        again = () => {
            if (!V.rafPending) {
                V.rafPending = true;
                requestAnimationFrame(now => V.render(now));
            }
        },
        
        // The piece the camera's on, where it was (see reframe): at, {id, x, y}, or null
        framed = {at:null},
        
        // Whether the camera's following the selected piece (on: see follow), and where
        // that was, last it looked (at: its id, map and cell, or null)
        followed = {on:false, at:null},
        
        /*  An animated pan (and zoom) of the camera, or null:
            {fromX, fromY, fromSize, toX, toY, toSize, t0, ms}. */
        pan = {current:null},
        
        /*  Moves the camera's center to world point (x, y), and its zoom to size (px a hex:
            as it is, if not given), animated over ms (PAN_MS) unless animate is false. */
        panTo = (x, y, animate = true, size = cam.size, ms = pkg.cfg.PAN_MS) => {
            if (animate) {
                pan.current = {
                    fromX:cam.x, fromY:cam.y, fromSize:cam.size, toX:x, toY:y, toSize:size, t0:performance.now(), ms
                };
            } else {
                pan.current = null;
                cam.x = x;
                cam.y = y;
                cam.size = size;
                // (The focus there at once: see stepFocus)
                focus.snap = true;
            }
            draw();
        },
        
        /*  Moves the camera, and any pan under way, by (ox, oy) (world units), at once. */
        shiftCam = (ox, oy) => {
            const q = pan.current;
            cam.x += ox;
            cam.y += oy;
            if (q) {
                q.fromX += ox;
                q.fromY += oy;
                q.toX += ox;
                q.toY += oy;
            }
            draw();
        },
        
        /*  Steps the camera's pan to time now. Returns true while it's still going. The zoom
            goes by the same ratio each moment (so zooming far out doesn't rush at the start). */
        stepPan = now => {
            const p = pan.current;
            if (!p) return false;
            const t = mathMin(1, mathMax(0, (now - p.t0) / p.ms)),
                ease = 1 - (1 - t) ** 3; // fast, then settling
            cam.x = p.fromX + (p.toX - p.fromX) * ease;
            cam.y = p.fromY + (p.toY - p.fromY) * ease;
            cam.size = p.fromSize * (p.toSize / p.fromSize) ** ease;
            if (t >= 1) pan.current = null;
            return t < 1;
        },
        
        /*  How far in from the edges of the board, in px, along a side across px long, the
            follow margin is (FOLLOW_MARGIN % of the way to the middle). */
        followMargin = across => mathMin(across / 2 * pkg.cfg.FOLLOW_MARGIN / 100, across / 2 - 1),
        
        /*  Pans and zooms (animated, over FRAME_MS) to frame cells, [[x, y]...]: centered on
            the middle of them, zoomed so they all just fit inside the follow margin (half a
            hex round each, so the pieces on them are inside, not just their centers), as far
            as the zoom goes (ZOOM_MIN to ZOOM_MAX). */
        frame = cells => {
            const pts = cells.map(([x, y]) => pkg.hex.center(x, y)),
                xs = pts.map(p => p[0]), ys = pts.map(p => p[1]),
                [x0, x1, y0, y1] = [mathMin(...xs), mathMax(...xs), mathMin(...ys), mathMax(...ys)],
                {ZOOM_MIN, ZOOM_MAX, FRAME_MS} = pkg.cfg,
                fit = (across, span) => (across - 2 * followMargin(across)) / (span + 1),
                size = mathMin(fit(V.W, x1 - x0), fit(V.H, y1 - y0));
            panTo((x0 + x1) / 2, (y0 + y1) / 2, true, mathMin(ZOOM_MAX, mathMax(ZOOM_MIN, size)), FRAME_MS);
        },
        
        // ---- Perspective (see cfg.PERSPECTIVE) ----
        /*  How high the camera is over the focus (see focus), in meters (a hex a meter
            across): CAMERA times the view's diagonal, so the look is much the same at any
            zoom (on a 1280 by 800 view, about 27 m at 56 px a hex, 11 m at 140). */
        cameraHeight = () => cfg.PERSPECTIVE.CAMERA * mathHypot(V.W, V.H) / cam.size,
        
        /*  How much bigger what's z meters up is drawn than what's at the focus (smaller,
            below it): as the camera over the middle of the view sees it (see
            cameraHeight). */
        scaleAt = z => {
            const dz = z - focus.z;
            if (!dz) return 1;
            const h = cameraHeight();
            return h / (h - mathMin(dz, 0.9 * h));
        },
        
        /*  The focus: how high the ground you're looking at is, in meters, which the camera
            is over (so the zoom holds there: see scaleAt), and the cut with it (see cutZ):
            the mean of the tops of the open ground you know of among the 7 cells nearest the
            middle of the view (FOCUS_REACH round it: not walls, holes or cells never seen;
            Maynard, 12-11: was 19, two round it),
            or as it was, with none. It eases to a new one over PAN_MS (see stepFocus), but
            goes straight there when the camera's put somewhere (panTo, not animated) or
            stopped (stopPan). Ground that's gliding (see glideZ) takes it along, as it's drawn.
            {z (now), from, to, t0 (when it set out), snap (to go straight there next step), at
            (the cells it was worked out from last, and how far over where they are they were
            drawn: {cells, over})}. */
        focus = {z:0, from:0, to:0, t0:0, snap:true, at:{cells:'', over:0}},
        FOCUS_REACH = 1,
        focusTarget = () => {
            const game = V.game,
                seen = game.gameMap?.seenCells,
                fog = cfg.VISION.fog;
            if (!seen) return null;
            const {x:cx, y:cy} = pkg.hex.cellAtWorld(cam.x, cam.y);
            let sum = 0, n = 0, over = 0;
            for (const {x, y} of pkg.hex.disk(cx, cy, FOCUS_REACH)) {
                if (fog && !seen.has(pkg.cellKey(x, y))) continue;
                const t = game.seenTerrainAt(x, y);
                if ((game.mapAt(x, y) ?? game.gameMap).classOf(t) !== 'ground') continue;
                sum += (t?.top ?? 0) / STEPS;
                over += glideZ(x, y);
                n++;
            }
            return n ? {z:(sum + over) / n, over:over / n, cells:[cx, cy, n].join()} : null;
        },
        
        /*  Steps the focus (see focus) to time now, after the camera's pan (see stepPan).
            Returns true while it's still easing. */
        stepFocus = now => {
            const f = focus, target = focusTarget(), to = target?.z ?? null;
            if (target && target.cells === f.at.cells && (target.over || f.at.over)) {
                // (The ground under the view going up or down: with it, whatever it's easing from)
                f.from += to - f.to;
                f.to = to;
            }
            if (target) f.at = target;
            if (to !== null && to !== f.to) Object.assign(f, {from:f.z, to, t0:now});
            if (f.snap) Object.assign(f, {from:f.to, snap:false});
            const t = mathMin(1, mathMax(0, (now - f.t0) / pkg.cfg.PAN_MS));
            // (Fast, then settling, as a pan)
            f.z = t >= 1 ? f.to : f.from + (f.to - f.from) * (1 - (1 - t) ** 3);
            return t < 1 && f.from !== f.to;
        },
        
        /*  How high the board is cut off, in meters: CUT (0.85) of the camera's height
            above the focus, so nothing nearer the camera than 15% of that height is drawn (see
            cellZ): what would be at it or over it can't be, and what's near it would be drawn
            many times bigger. On a 1280 by 800 view the camera's about 22 m up zoomed all the
            way in, 54 m at the default zoom, so the cut's about 18 m and 46 m up, over walls
            (up to their map's ceiling, 6.3 m by default: see GameMap.frame); the town's
            mountains are cut zoomed in. Flat too, for the shadows (see
            RenderGL.js). */
        cutZ = () => focus.z + cfg.PERSPECTIVE.CUT * cameraHeight(),
        
        /*  The ground its map makes under wall or hole t, in meters (see GameMap.reliefAt),
            worked out once for each record (records are replaced, not changed). */
        groundUnder = new WeakMap(),
        groundOf = t => {
            let g = groundUnder.get(t);
            if (g === undefined) {
                const game = V.game;
                groundUnder.set(t, g = (game.mapAt(t.x, t.y) ?? game.gameMap).reliefAt(t.x, t.y) / STEPS);
            }
            return g;
        },
        
        /*  How high cell (x, y) is drawn, in meters (see heightOf), but none higher than the
            cut (see cutZ): what's higher is drawn cut off there. */
        cellZ = (x, y) => mathMin(heightOf(x, y), cutZ()),
        
        /*  How high cell (x, y) stands, in meters, as it's drawn, uncut (see cellZ): open
            ground at its top (see Terrain.standingTop); a wall at its top too, its map's
            ceiling (see GameMap.frame), but a level bridge's row at the ground its map makes
            there (from in front, what's over there is drawn through it: see
            Render.drawWindows); a hole HOLE_DEPTH below that ground (see cfg.PERSPECTIVE); a
            cell you don't know (with fog of war, one never seen), at 0, so the fog gives
            nothing away. Out of sight, as it was last seen (Maynard, 12-20: a wall broken
            there, see Terrain.seenTerrainAt). On another map, seen through a bridge, as high as it
            is from the current one (see World.liftTo). Kept till what may change it does: what's on a
            cell, what's seen, what's remembered of it, or the fog. And ground on its way up or
            down, where it's got to (see glideZ). */
        heights = {cache:new Map(), world:null, map:null, version:-1, seen:-1, fog:null, kept:-1},
        heightOf = (x, y) => {
            const game = V.game,
                world = game.world,
                seen = game.gameMap.seenCells,
                fog = cfg.VISION.fog,
                h = heights;
            if (h.world !== world || h.map !== game.gameMap || h.version !== world.version || h.seen !== seen.size || h.fog !== fog ||
                h.kept !== world.remembered.size) {
                h.cache.clear();
                Object.assign(h, {world, map:game.gameMap, version:world.version, seen:seen.size, fog, kept:world.remembered.size});
            }
            const k = pkg.cellKey(x, y);
            let z = h.cache.get(k);
            if (z === undefined) {
                z = 0;
                const t = !fog || seen.has(k) ? game.seenTerrainAt(x, y) : null;
                if (t) {
                    const kind = (game.mapAt(x, y) ?? game.gameMap).classOf(t);
                    z = kind === 'hole' ? groundOf(t) - cfg.PERSPECTIVE.HOLE_DEPTH :
                        kind === 'wall' && (t.solid === pkg.bridges.BRIDGE_SOLID || game.inMountain(t)) ? groundOf(t) : (t.top ?? 0) / STEPS;
                }
                z += liftOf(x);
                h.cache.set(k, z);
            }
            return z + glideZ(x, y);
        },
        
        /*  How far over where it is the ground on cell (x, y) is drawn in this frame, meters: an
            elevator's, on its way (see Animation.glideFx). Not on a cell drawn as it was last
            seen. And the frame (now), and whether anything's gliding in it (on). */
        glide = {now:0, on:false},
        glideZ = (x, y) => {
            if (!glide.on) return 0;
            const k = pkg.cellKey(x, y);
            return V.game.world.remembered.has(k) ? 0 : V.game.glideOf(k, glide.now);
        },
        /*  A frame begins at time now: what's gliding in it. Returns whether anything still is. */
        stepGlides = now => {
            const {glides} = V.game;
            glide.now = now;
            glide.on = false;
            for (const [k, q] of glides) if (now < q.t0 + q.dur) glide.on = true; else glides.delete(k);
            return glide.on;
        },
        
        /*  How much higher what's on x's map is drawn than it says, meters: see heightOf. */
        liftOf = x => V.game.world.liftTo(V.game.gameMap.origin[0], x) / STEPS,
        
        /*  How high what stands on cell (x, y) is drawn, in meters: on a ramp or a bridge you
            know of (see FixtureKinds.js, ramp), on its deck, halfway along it (see
            Fixtures.rampTop); on an updraft, where it holds it (see Winds.js); else on the
            cell's top (see cellZ). Cut off as cellZ is. */
        standZ = (x, y) => {
            const game = V.game, f = game.rampAt(x, y), lift = f ? null : game.liftAt(x, y);
            return f && f.revealedAt != null ? mathMin(game.rampTop(f) / STEPS + liftOf(x), cutZ()) :
                lift && lift.revealedAt != null ? mathMin(game.liftTop(lift) / STEPS + liftOf(x), cutZ()) : cellZ(x, y);
        },
        
        /*  How high a point is drawn, given as a cell's fractional (x, y) (a piece on its
            way from one cell to the next, say): between the three cells round it, by how
            near it is to each (on a line between two cells, between those two), each as
            high as what stands on it (see standZ). */
        pointZ = (x, y) => {
            const q = mathFloor(x), r = mathFloor(y), fq = x - q, fr = y - r;
            if (!fq && !fr) return standZ(q, r);
            return fq + fr <= 1 ?
                (1 - fq - fr) * standZ(q, r) + fq * standZ(q + 1, r) + fr * standZ(q, r + 1) :
                (fq + fr - 1) * standZ(q + 1, r + 1) + (1 - fq) * standZ(q, r + 1) + (1 - fr) * standZ(q + 1, r);
        },
        
        /*  Where world point (wx, wy), z meters up (see scaleAt), is on the screen, and the
            world point at screen point (sx, sy) that's z meters up. */
        worldToScreen = (wx, wy, z = 0) => {
            const s = cam.size * scaleAt(z);
            return [(wx - cam.x) * s + V.W / 2, (wy - cam.y) * s + V.H / 2];
        },
        screenToWorld = (sx, sy, z = 0) => {
            const s = cam.size * scaleAt(z);
            return [(sx - V.W / 2) / s + cam.x, (sy - V.H / 2) / s + cam.y];
        },
        
        // Screen position of a cell's center, where what stands on it does (see standZ: its
        // top, or a ramp's deck; a fractional cell's, see pointZ).
        cellCenter = (x, y) => {
            const [wx, wy] = pkg.hex.center(x, y);
            return worldToScreen(wx, wy, pointZ(x, y));
        },
        
        // Screen positions of a cell's corners, on its top.
        cellCorners = (x, y) => {
            const z = cellZ(x, y);
            return pkg.hex.corners(x, y).map(([wx, wy]) => worldToScreen(wx, wy, z));
        },
        
        // Append a cell's outline to the current path, shrunk toward its center by
        // `insetPx` pixels (or scaled by `scale` if given). Closed by a line back to its
        // first corner, not closePath: in a path of many cells (to fill at once), each
        // closePath costs more the longer the path is, which made filling a screenful of
        // cells take most of a frame. (For a fill it's the same; for a stroke, the first
        // corner isn't joined, which at these widths doesn't show.)
        addCellPath = (x, y, insetPx = 0, scale = null) => {
            const [cx, cy] = cellCenter(x, y),
                pts = cellCorners(x, y),
                rad = mathHypot(pts[0][0] - cx, pts[0][1] - cy) || 1,
                f = scale != null ? scale : mathMax(0, 1 - insetPx / rad);
            pts.forEach(([px, py], i) => {
                const X = cx + (px - cx) * f,
                    Y = cy + (py - cy) * f;
                if (i === 0) {
                    ctx.moveTo(X, Y);
                } else {
                    ctx.lineTo(X, Y);
                }
            });
            const [px, py] = pts[0];
            ctx.lineTo(cx + (px - cx) * f, cy + (py - cy) * f);
        },
        
        V = pkg.view = {
            game:new pkg.Game(),
            canvas,
            ctx:boardCtx,
            cam,
            // What's told when the board's been drawn, each frame: f(now) (Maynard, 12-19:
            // the Inventory, its hexes drawn again with it, see Ragdoll.js)
            rendered:new Set(),
            // How each of the board's drawing modules is told what to draw on, f(ctx) (see
            // drawInto)
            retarget:new Set(),
            
            /*  Runs fn drawing on the canvas context c, not the board's (Maynard, 12-19: the
                Inventory's hexes, see Render.js, renderCells), with the camera over world
                point (x, y), size px a hex, as if the focus were z (its height there), dpr
                device px a px; then as it was. The view's size stays the board's, so the
                camera's as high as it'd be over the board at that zoom: what's drawn is
                at the middle of the board's view (V.W / 2, V.H / 2), for c's transform to put
                where it goes. */
            drawInto:(c, {x, y, size, z, dpr}, fn) => {
                const was = {x:cam.x, y:cam.y, size:cam.size, z:focus.z, dpr:V.dpr, ctx};
                Object.assign(cam, {x, y, size});
                focus.z = z;
                V.dpr = dpr;
                for (const f of V.retarget) f(c);
                ctx = c;
                try {
                    fn();
                } finally {
                    // (What it was: the board's, or, one in another, that one's)
                    for (const f of V.retarget) f(was.ctx);
                    ctx = was.ctx;
                    Object.assign(cam, {x:was.x, y:was.y, size:was.size});
                    focus.z = was.z;
                    V.dpr = was.dpr;
                }
            },
            hover:null,
            dpr:1,
            W:1, // the canvas size in CSS pixels.
            H:1,
            menuOpen:false, // whether the selected piece's menu is open
            // What the selected piece is choosing a cell (or a piece) for on the board, {id,
            // ...its own}, or null (see BoardModes.js): {id:'attack', throwingId}, {id:'shovel',
            // from}...
            mode:null,
            alt:false, // whether Alt (Option) is held: a click swaps (swapAt)
            rafPending:false,
            // What the selected piece is throwing in mode (attack's throwingId: see
            // BoardModes.js), if it still has it to throw, to hand or packed (see
            // Attacks.throwables, packedThrowables), or null
            throwing:(mode = V.mode) => {
                const sel = V.game.getSelected(), id = mode?.id === 'attack' ? mode.throwingId ?? null : null;
                return id === null || !sel ? null :
                    [...V.game.throwables(sel), ...V.game.packedThrowables(sel)].find(it => it.id === id) ?? null;
            },
            css,
            draw,
            again,
            asked:true,
            panTo,
            stepPan,
            followMargin,
            frame,
            
            /*  The piece on cell c, if piece p can swap with it (from swapTargets), else null. */
            swapAt: (p, c) => c && p ? V.game.swapTargets(p).find(q => q.x === c.x && q.y === c.y) ?? null : null,
            
            /*  The cell c, if piece p can jump to it (from jumpTargets), else null. Not one it
                would vault to (see Vaulting.js), but with vaults: only Jump does that, not a
                click on the board, as it can't again for a while. */
            jumpAt: (p, c, vaults = false) => c && p ? V.game.jumpTargets(p)
                .find(q => q.x === c.x && q.y === c.y && (vaults || !q.vault)) ?? null : null,
            
            /*  The cell c, if piece p can tumble to it (from tumbleCells), else null. */
            tumbleAt: (p, c) => c && p ? V.game.tumbleCells(p).find(q => q.x === c.x && q.y === c.y) ?? null : null,
            
            /*  Starts the camera following the selected piece (or your core), or stops it
                (on false): while it does, it's centered on the piece, panning (animated) as
                it moves, or to another piece selected (Tab), at the zoom it's at (see
                stepFollow). (S, or the Center button, starts it; a click on the board off the
                piece, or a drag, stops it: see GameView.) */
            follow: on => {
                followed.on = !!on;
                followed.at = null;
            },
            
            // Whether the camera's following the selected piece (see follow).
            following: () => followed.on,
            
            /*  Each frame, after reframe (so it's on the piece's side of the level bridges,
                in its map): following the selected piece (see follow), once it's somewhere
                else (moved, or another selected), the camera pans to center on it. With no
                piece of yours, it stops following. */
            stepFollow: () => {
                if (!followed.on) return;
                const game = V.game,
                    p = game.getSelected() ?? game.getPlayerCore();
                if (!p) {
                    followed.on = false;
                    return;
                }
                const at = `${p.id} ${p.mapId} ${p.x} ${p.y}`;
                if (at === followed.at) return;
                followed.at = at;
                const [wx, wy] = pkg.hex.center(p.x, p.y),
                    [tx, ty, size] = V.camTarget();
                if (wx !== tx || wy !== ty) panTo(wx, wy, true, size);
            },
            
            /*  Where the camera is headed, [x, y, size]: the end of the pan under way, or
                where it is. */
            camTarget: () => {
                const p = pan.current;
                return p ? [p.toX, p.toY, p.toSize] : [cam.x, cam.y, cam.size];
            },
            
            /*  Keeps the camera on the side of the level bridges of the piece it's on: the
                selected piece, or your core. When that's a new piece, or it's moved, and it's
                nearer where the last one was through a bridge than straight (so it's drawn
                through the bridge), the camera, and any pan under way, moves by the bridge's
                offset, at once (and the focus by how much higher what was there is from here:
                see World.liftTo): the board looks just as it did, but the piece is drawn where
                it is, and what's drawn through bridges is what's seen from its side. Returns
                whether it moved. (Each frame, and after each move: see Render and
                GameView.afterTurn.) Not if it's on the screen where it is, and not under
                the other side of a bridge drawn over it (you've panned over there, and it's
                that one you clicked): it's drawn where it is already. */
            reframe: () => {
                const game = V.game,
                    p = game.getSelected() ?? game.getPlayerCore(),
                    last = framed.at;
                framed.at = p ? {id:p.id, x:p.x, y:p.y, mapId:p.mapId} : null;
                const same = last && last.id === p?.id && last.x === p.x && last.y === p.y;
                if (!p || !last || same) return false;
                const [cx, cy] = cellCenter(p.x, p.y),
                    // (Into another map: through a level bridge, as on one map; else (a
                    // teleporter, or a piece selected there), the camera cuts to it)
                    away = last.mapId !== p.mapId,
                    way = game.world.bridges.byId.size ? game.wayTo(last, p) : null;
                const onScreen = cx >= 0 && cx <= V.W && cy >= 0 && cy <= V.H;
                if (!away && onScreen && !V.portalCells?.has(pkg.cellKey(p.x, p.y))) {
                    return false;
                }
                if (way?.bridge) {
                    const [px, py] = pkg.hex.center(p.x, p.y),
                        [sx, sy] = pkg.hex.center(way.to.x, way.to.y);
                    shiftCam(px - sx, py - sy);
                    const lift = game.world.liftTo(p.x, last.x) / STEPS;
                    for (const k of ['z', 'from', 'to']) focus[k] += lift;
                    const [nx, ny] = cellCenter(p.x, p.y);
                    if (!away || (nx >= 0 && nx <= V.W && ny >= 0 && ny <= V.H)) return true;
                }
                if (!away) return false;
                const [, , size] = V.camTarget();
                V.panTo(...pkg.hex.center(p.x, p.y), false, size);
                return true;
            },
            
            /*  The camera's just been put on piece p (a new game, centered on your core): it's
                the piece the camera's on (see reframe), for now. */
            framedOn: p => {framed.at = p ? {id:p.id, x:p.x, y:p.y, mapId:p.mapId} : null;},
            
            /*  Stops a pan where it is, e.g. when the player drags or zooms, the focus
                going straight where it's going (see stepFocus). */
            stopPan: () => {
                pan.current = null;
                focus.snap = true;
            },
            stepFocus,
            stepGlides,
            glideZ,
            // How high the focus is now, in meters (see focus)
            focusZ: () => focus.z,
            cameraHeight,
            cutZ,
            worldToScreen,
            screenToWorld,
            scaleAt,
            cellZ,
            heightOf,
            standZ,
            pointZ,
            cellCenter,
            cellCorners,
            
            // How much bigger what's on cell (x, y) is drawn, on its top (fractional, a point
            // between cells: see pointZ).
            pointScale: (x, y) => scaleAt(pointZ(x, y)),
            
            /*  While the board's being drawn, the marks on cells (highlights: see fillCell),
                kept to be drawn with each cell (see RenderGL.build), by its key: [color,
                alpha, inset (px)]... null between frames, when a mark is drawn as it's made. */
            marks:null,
            addCellPath,
            
            /*  The pieces' tokens as they were drawn last, the last drawn on top (see
                RenderPieces.js), for the pointer: [{p, through (the id of the bridge it was drawn
                through, or null), x, y, r (its top, on the screen), fx, fy, fr (its foot), at ([x, y],
                the cell it's drawn on, fractional on its way)}]. */
            tokens:[],
            
            /*  The piece whose token's drawn at (sx, sy) on the screen, its top or its side,
                or null: not one drawn anywhere but where it is now (it's moved since, or is
                on its way), so the cell there's what's under the pointer (a click where a
                piece had just swapped from chose it, not the one there now: Maynard, 12-22). */
            tokenAt: (sx, sy) => {
                for (let i = V.tokens.length - 1; i >= 0; i--) {
                    const {p, x, y, r, fx, fy, fr, at} = V.tokens[i];
                    // (Drawn somewhere else)
                    if (at[0] !== p.x || at[1] !== p.y) continue;
                    // (The nearest point to it on the line from its foot to its top, and
                    // how far round that it is)
                    const dx = x - fx, dy = y - fy, l2 = dx * dx + dy * dy,
                        t = l2 ? mathMax(0, mathMin(1, ((sx - fx) * dx + (sy - fy) * dy) / l2)) : 1;
                    if (mathHypot(sx - fx - t * dx, sy - fy - t * dy) <= fr + (r - fr) * t) return p;
                }
                return null;
            },
            
            // Is the cell's center on (or near) the screen?
            inView: (x, y, margin = cam.size) => {
                const [sx, sy] = cellCenter(x, y);
                return sx > -margin && sx < V.W + margin && sy > -margin && sy < V.H + margin;
            },
            
            // Where cell (x, y) shows on the screen (its center): where it is, or if that's off
            // the screen, or has the other side of a bridge drawn over it, where it's drawn
            // through a bridge, if it is (see Render.drawWindows: V.portalFrom).
            shownAt: (x, y) => {
                const k = pkg.cellKey(x, y),
                    through = V.portalFrom?.get(k),
                    [sx, sy] = cellCenter(x, y),
                    off = sx < 0 || sx > V.W || sy < 0 || sy > V.H;
                // (Through a bridge, as high as it is: see Render.drawWindows)
                return through && (off || V.portalCells?.has(k)) ?
                    worldToScreen(...pkg.hex.center(...through), cellZ(x, y)) : [sx, sy];
            },
            
            // The cell at (sx, sy) on the screen: that of the piece drawn there, if one is (see
            // tokenAt: it may stand up over the next cell); else the one drawn there (its top or
            // a side, or what stands on it: see RenderGL.pick), else the one there at 0 (one you
            // don't know, say); where the other side of a bridge is drawn (see
            // Render.drawWindows), the cell over there.
            cellAt: (sx, sy) => {
                const token = V.tokenAt(sx, sy);
                if (token) return {x:token.x, y:token.y};
                const drawn = pkg.glBoard?.pick(sx, sy),
                    c = drawn ?? pkg.hex.cellAtWorld(...screenToWorld(sx, sy)),
                    there = drawn?.over ? null : V.portalCells?.get(pkg.cellKey(c.x, c.y));
                return there ? {x:there[0], y:there[1]} : {x:c.x, y:c.y};
            },
            
            // A pointer event's position on the canvas.
            eventPos: e => {
                const r = canvas.getBoundingClientRect();
                return [e.clientX - r.left, e.clientY - r.top];
            },
            
            // Matches the canvas's backing store to its size on the page. Setting the size
            // clears it, so only if it changed.
            resize: () => {
                const r = canvas.getBoundingClientRect();
                V.W = mathMax(1, r.width);
                V.H = mathMax(1, r.height);
                V.dpr = window.devicePixelRatio || 1;
                const w = mathRound(V.W * V.dpr),
                    h = mathRound(V.H * V.dpr);
                if (canvas.width !== w || canvas.height !== h) {
                    canvas.width = w;
                    canvas.height = h;
                }
                draw();
            },
            
            // The keys of the cells within `range` steps of `c` (through level bridges too: see
            // Terrain.step), a Set.
            regionCells: (c, range) => {
                const inR = new Set([pkg.cellKey(c.x, c.y)]), q = [[c.x, c.y, 0]];
                for (let i = 0; i < q.length; i++) {
                    const [x, y, d] = q[i];
                    if (d >= range) continue;
                    for (const [nx, ny] of V.game.neighbors(x, y)) {
                        const k = pkg.cellKey(nx, ny);
                        if (!inR.has(k)) { inR.add(k); q.push([nx, ny, d + 1]); }
                    }
                }
                return inR;
            },
            
            // Outline the region of cells within `range` steps of `c` (link range, a fixture's
            // area): steps through level bridges too (Terrain.step), each cell where it is, so
            // the part over there is drawn there, and through the bridge (see drawWindows),
            // with no edge along the face. In perspective, unbroken where its cells' tops are
            // drawn at different heights (see lineUpCorner).
            strokeRegion: (c, range, color) => {
                const game = V.game, inR = V.regionCells(c, range),
                    // (Whether cell (x, y)'s edge toward (dx, dy) is on the outline)
                    out = (x, y, dx, dy) => !inR.has(pkg.cellKey(...game.step(x, y, dx, dy)));
                ctx.beginPath();
                for (const k of inR) {
                    const [x, y] = pkg.keyCell(k);
                    const cs = cellCorners(x, y);
                    for (let i = 0; i < 6; i++) {
                        const [dx, dy, a, b] = pkg.hex.edges[i];
                        if (!out(x, y, dx, dy)) continue;
                        ctx.moveTo(...cs[a]); ctx.lineTo(...cs[b]);
                        // (Where the outline goes on from corner b along the edge of the next
                        // cell round it, toward the cell this edge faces)
                        const [nx, ny] = pkg.hex.dirs[(i + 1) % 6], [fx, fy] = pkg.hex.dirs[(i + 5) % 6];
                        if (inR.has(pkg.cellKey(x + nx, y + ny)) && out(x + nx, y + ny, fx, fy)) {
                            V.lineUpCorner(x, y, b, x + nx, y + ny);
                        }
                    }
                }
                ctx.strokeStyle = css(color); ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
                ctx.stroke(); ctx.setLineDash([]);
            },
            
            /*  On from cell (x, y)'s corner c, as drawn on its top (where the path is), to the
                same point on the top of cell (tx, ty), one of the two that share it, if that's
                drawn higher or lower: up or down the corner between them, so an outline round
                cells at different heights goes on unbroken (from some points of view crossing
                itself). */
            lineUpCorner: (x, y, c, tx, ty) => {
                const z = cellZ(tx, ty);
                if (mathAbs(z - cellZ(x, y)) < 0.01) return;
                const [wx, wy] = pkg.hex.corners(x, y)[c];
                ctx.lineTo(...worldToScreen(wx, wy, z));
            },
            
            sameCell: (a, b) => a && b && a.x === b.x && a.y === b.y,
            
            // Fills a cell (a pixel in from its edges) in color: while the board's being
            // drawn, a mark kept to be drawn with the cell (see marks).
            fillCell: (x, y, color) => {
                if (V.marks) {
                    V.markCell(x, y, css(color));
                } else {
                    ctx.beginPath();
                    addCellPath(x, y, 1);
                    ctx.fillStyle = css(color);
                    ctx.fill();
                }
            },
            
            // Keeps a mark on cell (x, y) (see marks): color, as see-through as alpha, inset
            // px in from its edges.
            markCell: (x, y, color, alpha = 1, inset = 1) => {
                const k = pkg.cellKey(x, y), marks = V.marks;
                if (marks.has(k)) {
                    marks.get(k).push([color, alpha, inset]);
                } else {
                    marks.set(k, [[color, alpha, inset]]);
                }
            }
        };
    
    canvas.className = 'hc-canvas';
})(hc);
