/*  Shared view state (pkg.view): the canvas and camera, the game being shown, the
    current input mode, and helpers for drawing cells in either grid shape. */
(pkg => {
    'use strict';
    
    const {min:mathMin, max:mathMax, round:mathRound, hypot:mathHypot} = Math,
        
        // The canvas is made here and placed into the page by GameView.
        canvas = document.createElement('canvas'),
        ctx = canvas.getContext('2d'),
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
            if (!V.rafPending) {
                V.rafPending = true;
                requestAnimationFrame(now => V.render(now));
            }
        },
        
        // The piece the camera's on, where it was (see reframe): at, {id, x, y}, or null
        framed = {at:null},
        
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
        
        worldToScreen = (wx, wy) => {
            return [
                (wx - cam.x) * cam.size + V.W / 2,
                (wy - cam.y) * cam.size + V.H / 2
            ];
        },
        
        screenToWorld = (sx, sy) => {
            return [
                (sx - V.W / 2) / cam.size + cam.x,
                (sy - V.H / 2) / cam.size + cam.y
            ];
        },
        
        // Screen position of a cell's center.
        cellCenter = (x, y) => {
            const [wx, wy] = pkg.hex.center(x, y);
            return worldToScreen(wx, wy);
        },
        
        // Append a cell's outline to the current path, shrunk toward its center by
        // `insetPx` pixels (or scaled by `scale` if given). Closed by a line back to its
        // first corner, not closePath: in a path of many cells (to fill at once), each
        // closePath costs more the longer the path is, which made filling a screenful of
        // cells take most of a frame. (For a fill it's the same; for a stroke, the first
        // corner isn't joined, which at these widths doesn't show.)
        addCellPath = (x, y, insetPx = 0, scale = null) => {
            const [cx, cy] = cellCenter(x, y),
                pts = pkg.hex.corners(x, y).map(([wx, wy]) => worldToScreen(wx, wy)),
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
            ctx,
            cam,
            hover:null,
            dpr:1,
            W:1, // the canvas size in CSS pixels.
            H:1,
            placeMode:false, // choosing the cell to place a piece on, next to the selected piece
            menuOpen:false, // whether the selected piece's menu is open
            attachMode:false, // choosing which piece to attach the selected piece to
            swapMode:false, // choosing which piece the selected piece swaps with
            jumpMode:false, // choosing the cell the selected piece jumps to
            attackMode:false, // choosing the cell the selected piece attacks
            throwingId:null, // in attack mode, the id of the item it's throwing (see App: Throw)
            throwChoice:false, // choosing what the selected piece throws (see App: Throw)
            useMode:false, // choosing the fixture next to the selected piece it does something to
            useChoice:null, // {x, y}: the fixture there, choosing which of its actions (see App: Use)
            pouringId:null, // choosing where the selected piece pours out what's in item pouringId (see App: Pour)
            gotoMode:false, // choosing the cell the selected piece goes to (see App: Go to)
            shift:false, // whether Shift is held: a click moves in Free mode (clickMoves)
            alt:false, // whether Alt (Option) is held: a click swaps (swapAt)
            rafPending:false,
            // What the selected piece is throwing (see throwingId), if it still has it, or null
            throwing:() => {
                const sel = V.game.getSelected();
                return V.throwingId === null ? null : sel?.inventory?.items.find(it => it.id === V.throwingId) ?? null;
            },
            css,
            draw,
            panTo,
            stepPan,
            followMargin,
            frame,
            
            /*  The moves a click can make for piece p: as usual (Fixed); or, with Shift held
                (or shift true), in Free mode (just it moves), and where that can't go, as usual.
                As legalMoves gives them. */
            clickMoves: (p, shift=V.shift) => {
                const game = V.game,
                    mine = game.legalMoves(p);
                if (!shift) return mine;
                const free = game.legalMoves(p, 'free');
                return [...free, ...mine.filter(m => !free.some(o => o.x === m.x && o.y === m.y))];
            },
            
            /*  The piece on cell c, if piece p can swap with it (from swapTargets), else null. */
            swapAt: (p, c) => c && p ? V.game.swapTargets(p).find(q => q.x === c.x && q.y === c.y) ?? null : null,
            
            /*  The cell c, if piece p can jump to it (from jumpTargets), else null. */
            jumpAt: (p, c) => c && p ? V.game.jumpTargets(p).find(q => q.x === c.x && q.y === c.y) ?? null : null,
            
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
                offset, at once: the board looks just as it did, but the piece is drawn where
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
            
            /*  Stops a pan where it is, e.g. when the player drags or zooms. */
            stopPan: () => {pan.current = null;},
            worldToScreen,
            screenToWorld,
            cellCenter,
            addCellPath,
            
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
                return through && (off || V.portalCells?.has(k)) ? cellCenter(...through) : [sx, sy];
            },
            
            // The cell at (sx, sy) on the screen: where the other side of a bridge is drawn
            // (see Render.drawWindows), the cell over there.
            cellAt: (sx, sy) => {
                const [wx, wy] = screenToWorld(sx, sy),
                    c = pkg.hex.cellAtWorld(wx, wy),
                    there = V.portalCells?.get(pkg.cellKey(c.x, c.y));
                return there ? {x:there[0], y:there[1]} : c;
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
            
            strokeCell: (x, y, color, width, insetPx=2, dash=null) => {
                ctx.beginPath();
                addCellPath(x, y, insetPx);
                ctx.closePath(); // (one cell: its first corner joined)
                ctx.strokeStyle = typeof color === 'string' && color.startsWith('--') ? css(color) : color;
                ctx.lineWidth = width;
                if (dash) ctx.setLineDash(dash);
                ctx.stroke();
                if (dash) ctx.setLineDash([]);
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
            // with no edge along the face.
            strokeRegion: (c, range, color) => {
                const game = V.game, inR = V.regionCells(c, range);
                ctx.beginPath();
                for (const k of inR) {
                    const [x, y] = pkg.keyCell(k);
                    const cs = pkg.hex.corners(x, y);
                    for (const [dx, dy, a, b] of pkg.hex.edges) {
                        const [nx, ny] = game.step(x, y, dx, dy);
                        if (inR.has(pkg.cellKey(nx, ny))) continue;
                        const [ax, ay] = worldToScreen(...cs[a]), [bx, by] = worldToScreen(...cs[b]);
                        ctx.moveTo(ax, ay); ctx.lineTo(bx, by);
                    }
                }
                ctx.strokeStyle = css(color); ctx.lineWidth = 1.5; ctx.setLineDash([6, 5]);
                ctx.stroke(); ctx.setLineDash([]);
            },
            
            sameCell: (a, b) => a && b && a.x === b.x && a.y === b.y,
            
            fillCell: (x, y, color) => {
                ctx.beginPath();
                addCellPath(x, y, 1);
                ctx.fillStyle = css(color);
                ctx.fill();
            }
        };
    
    canvas.className = 'hc-canvas';
})(hc);
