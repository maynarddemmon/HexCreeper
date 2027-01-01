(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  Drawing a frame of the board: V.render, and what goes into it here: its order
        (drawBoard), the other side of bridges, what's over it all (food, signs, and arrows to
        what's off it). Its terrain and what stands on it are the WebGL board's (see
        RenderGL.js); what's marked for the selected piece, RenderMarks.js's; the golden path
        and links, RenderLinks.js's; the pieces, RenderPieces.js's; what happens,
        RenderEffects.js's. */
    const V = pkg.view,
        {
            game, cam, css, worldToScreen, screenToWorld, scaleAt, cellZ, heightOf, cutZ, focusZ,
            cellCenter
        } = V,
        
        {
            cfg:{HEADER_HEIGHT, TELEPORTER, BUBBLES, GLOW},
            PIECE_TYPES, hexDist, clamp, TERRAIN_STEPS_PER_METER:STEPS
        } = pkg,
        
        {
            FOG_DIM, hullOf, iconPath, turning, dataColor, rgbaOf,
            markBoard, drawMarks, drawRange, drawPath, drawLinks,
            bodyOf, standing, placing, farFirst, clearPieces, drawGhosts, drawGone, drawPieces, drawWielded, drawCrossings, drawOverlays,
            ageOf, drawMissiles, drawGusts, drawBlasts, drawFloats
        } = pkg.renderKit,
        
        // What a sign says (see drawSigns): its text's size (px), at the least and the most, how
        // many characters wide it is before it goes on to another line, how far out from its
        // pole its board ends (world units: RenderGL's SIGN), and how far past that it starts (px)
        SIGN_TEXT = {LEAST:14, MOST:22, WIDE:26, FROM:0.56, GAP:6},
        COOKING_ICON = 'cooking-pot', // over food on a fire (see drawFood)
        ENEMY_ARROW_SIZE = 0.75,     // an off-board enemy squad's arrow, of your core's
        ORIGIN_ARROW_SIZE = 0.75,    // and the map's origin's
        // The board as you see it, in pixels in from each edge of the canvas: the header
        // lies over the top of it. Off-board arrows show for what's outside it, and run
        // along its edges, ARROW_INSET further in.
        BOARD_INSET_TOP = HEADER_HEIGHT,
        BOARD_INSET_RIGHT = 0,
        BOARD_INSET_BOTTOM = 0,
        BOARD_INSET_LEFT = 0,
        ARROW_INSET = 22,
        ARROW_DIST_GAP = 22,         // an arrow's distance, this far back from it (times its size)
        ARROW_DIST_FONT = 12;
    
    /*  Draws a frame: the board (see drawBoard), the other side of bridges, and what's over it. */
    V.render = now => {
        V.rafPending = false;
        turning.on = turning.bubbles = turning.glow = false;
        // The camera on the selected piece's side of the level bridges (see reframe), in its
        // map (see Game.getSelected); and on the piece, if it's following it (see follow)
        V.reframe();
        V.stepFollow();
        const gliding = V.stepGlides(now),
            panning = V.stepPan(now),
            focusing = V.stepFocus(now);
        // (Each piece's moves still to play, in order: see RenderPieces.js, placing)
        game.motions = game.motions.filter(m => now < m.t0 + m.dur);
        ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
        clearPieces();
        drawBoard(now);
        drawWindows(now);
        drawCrossings();
        drawFood();
        drawSigns();
        drawOverlays();
        drawArrows();
        // (The tooltip of the icon under the pointer, as drawn now: see GameView)
        V.effectTip?.();
        
        game.effects = game.effects.filter(f => ageOf(f, now) < 1);
        if (game.effects.length || game.motions.length || panning || focusing || gliding) {
            V.again();
        } else if ((turning.on || turning.bubbles || turning.glow) && !turning.timer) {
            // (Turning teleporters, bubbles on running water or lights on the screen: drawn again,
            // but no oftener than their FRAME_MS)
            turning.timer = setTimeout(() => {
                turning.timer = null;
                V.again();
            }, turning.on ? TELEPORTER.FRAME_MS : turning.bubbles ? BUBBLES.FRAME_MS : GLOW.FRAME_MS);
        }
        
        // (What's copied from it, again: see View.rendered)
        for (const f of V.rendered) f(now);
        
        // (What's round it: the header, the status line)
        pkg.app?.update();
    };
    
    /*  Draws the board as the camera sees it at time now: its terrain, what's on it and its
        highlights (see RenderGL.js), then the golden path, links, pieces and effects. win:
        drawing the other side of a bridge (through) where it's seen through it, the window it's
        drawn in (see drawWindows, windowsNow): what's over the terrain there (that's drawn
        already), and the selected piece's range moved by the bridge's offset (shift), if it's in
        front of it (ranged: see RenderMarks.js, drawRange).
        
        What draws each part is given board: {now, through, shift, ranged, inSight(x, y), placeOf(p)
        (where each piece is drawn: see RenderPieces.js, placing), sel (the selected piece), and
        what's marked for it (see RenderMarks.js, markBoard): group, targets, ghost, later}. */
    const drawBoard = (now, win = null) => {
        const through = win?.b ?? null,
            // Fog of war: sight is null when it's off. Enemies show only on cells in sight,
            // until the game is over, when they all show, to see what came for you.
            sight = game.cellsInSight(),
            inSight = (x, y) => !sight || sight.has(game.key(x, y)),
            sel = game.getSelected(),
            board = {
                now, through, shift:through?.move ?? [0, 0], inSight, placeOf:placing(now, inSight), sel,
                ranged:!through || !!sel && pkg.bridges.acrossOf(through, sel.x, sel.y) >= 1
            };
        Object.assign(board, markBoard(board));
        if (!win) drawScene(board);
        drawMarks(glMarks);
        for (const draw of board.later) draw();
        drawRange(board);
        drawOrigin(board);
        drawPath(board);
        drawLinks(board);
        drawGhosts(board);
        drawGone(board);
        drawPieces(board);
        // What's in the air over them (Maynard, 12-23: see RenderGL.js, layPuffs)
        if (!win) pkg.glBoard.drawClouds(ctx);
        drawWielded(board);
        drawMissiles(board);
        drawGusts(board);
        drawBlasts(board);
        drawFloats(board);
    };
    
    // The keys of the cells whose marks the WebGL board drew (see RenderGL.js)
    let glMarks = new Set();
    
    /*  The terrain, with what's on each cell and its marks, that seen through bridges too, and the
        pieces' tokens, for their shadows and lights: as the WebGL board draws them. */
    const drawScene = ({now, placeOf}) => {
        const windows = windowsNow(), {portal, portalFrom} = windows, tokens = [];
        for (const p of game.nearPieces()) {
            const place = placeOf(p), k = game.key(p.x, p.y), here = portalFrom.get(k);
            if (!place.seen || !here && (portal.has(k) || game.mapAt(p.x, p.y) !== game.gameMap)) continue;
            const [x, y] = place.cross ? [p.x, p.y] : [place.x, place.y],
                token = standing(p, x, y, here ? here[0] - p.x : 0, here ? here[1] - p.y : 0, place.z);
            // (Going through a bridge, its light's there already, but no shadow)
            tokens.push(place.cross ? {...token, r:0} : token);
        }
        glMarks = pkg.glBoard.drawScene(now, windows, tokens);
    };
    
    /*  A mark on cell (0, 0) of the map drawn (see GameMap.js; through a bridge, its twin's),
        dimmed out of sight. */
    const drawOrigin = ({through, inSight}) => {
        const there = through?.twin.cells[0],
            {origin} = (there && game.mapAt(there.x, there.y)) ?? game.gameMap,
            [sx, sy] = cellCenter(...origin), s = cam.size, r = s * 0.12;
        if (sx <= -s || sx >= V.W + s || sy <= -s || sy >= V.H + s) return;
        ctx.globalAlpha = inSight(...origin) ? 1 : FOG_DIM;
        ctx.strokeStyle = css('--grid-major');
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.moveTo(sx - r, sy);
        ctx.lineTo(sx + r, sy);
        ctx.moveTo(sx, sy - r);
        ctx.lineTo(sx, sy + r);
        ctx.stroke();
        ctx.globalAlpha = 1;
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
        would there: fogged, or dimmed, not what's behind the row here. The terrain over
        there is in the WebGL board's scene, where it's seen (see RenderGL.js); what's over
        it (pieces, links, effects) is drawn here, clipped to those cells: each as the column
        of the cell over there, from the bridge's level (its row's ground, the floor either
        side of it: Maynard, 12-21, the undercroft's is 6.9 m down, and at 0, the window
        spilled over the cell in front of it, hiding a piece there) to its top (see
        columnPath), so what's higher or lower there shows whole. (The canvas is clipped to
        their outline, a path round them all (see outlineOf), and to those columns that
        aren't at the ground: clipping to a hexagon each took it far longer, zoomed out.)
        V.portalCells: the key of each such cell on the screen -> [x, y], the cell over there
        that's drawn in it, for the pointer (see View.cellAt). */
    const drawWindows = now => {
        const {windows, portal, portalFrom} = windowsNow();
        for (const w of windows) {
            const {b, loops, raised} = w,
                base = Math.min(w.base, cutZ()),
                [mx, my] = b.move,
                [ox, oy] = pkg.hex.center(mx, my);
            ctx.save();
            ctx.beginPath();
            for (const loop of loops) {
                loop.forEach(([wx, wy], i) => ctx[i ? 'lineTo' : 'moveTo'](...worldToScreen(wx, wy, base)));
                ctx.closePath();
            }
            for (const [x, y] of raised) columnPath(x, y, cellZ(x + mx, y + my), base);
            ctx.clip();
            cam.x += ox;
            cam.y += oy;
            try {
                drawBoard(now, w);
            } finally {
                cam.x -= ox;
                cam.y -= oy;
                ctx.restore();
            }
        }
        V.portalCells = portal;
        V.portalFrom = portalFrom;
    };
    
    /*  Where the other side of each bridge is drawn (see drawWindows): {windows:[{b, loops
        (the outline of the cells it's drawn in: see outlineOf), base (the bridge's level, in
        meters: see levelOf), raised (those whose cell over there isn't at it, [[x, y],
        ...])}], portal (see V.portalCells), portalFrom (the other way round: the key of each
        cell over there drawn -> [x, y])}. Worked out again only when what the WebGL board's
        scene covers, what your pieces see (Sight.seenThrough), the current map or the world
        changes (not each frame of a move, say). */
    let windowsKept = {};
    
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
            // (Over what the WebGL board's scene covers, the same while the view's in it:
            // listing every cell on the screen each time the camera moved was most of a frame
            // zoomed out, Maynard's times, 12-21)
            region = pkg.glBoard.region(),
            seen = game.gameMap.seenCells,
            key = [...region, bridges.length, game.gameMap.id, game.world.version].join();
        if (from !== windowsKept.from || direct !== windowsKept.direct || key !== windowsKept.key) {
            const portal = new Map(),
                windows = [],
                around = bridges.length ? [...pkg.hex.visibleCells(...region)] : [];
            for (const {b, seers, front} of bridges) {
                const [mx, my] = b.move,
                    row = new Set(b.cells.map(c => game.key(c.x, c.y))),
                    cells = [];
                for (const {x, y} of around) {
                    const here = game.key(x, y),
                        there = {x:x + mx, y:y + my};
                    if (acrossOf(b, x, y) <= 0 && !portal.has(here) && (row.has(here) ?
                        front && (!sight || seen.has(here)) :
                        !direct?.has(here) && seers.some(a => route(b, a, there)))) {
                        portal.set(here, [there.x, there.y]);
                        cells.push([x, y]);
                    }
                }
                if (cells.length) {
                    const base = levelOf(b);
                    windows.push({
                        b, loops:outlineOf(cells), base,
                        raised:cells.filter(([x, y]) => heightOf(x + mx, y + my) !== base &&
                            (!sight || seen.has(game.key(x + mx, y + my))))
                    });
                }
            }
            const portalFrom = new Map([...portal].map(([here, there]) => [game.key(...there), pkg.keyCell(here)]));
            windowsKept = {from, direct, key, value:{windows, portal, portalFrom}};
        }
        return windowsKept.value;
    };
    
    /*  How high bridge b's level is, in meters: the ground its map makes under its row
        (see GameMap.reliefAt; how high View.heightOf draws a row you know), at its middle. */
    const levelOf = b => {
        const c = b.cells[(b.cells.length - 1) >> 1];
        return (game.mapAt(c.x, c.y) ?? game.gameMap).reliefAt(c.x, c.y) / STEPS;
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
    
    /*  Adds to the path the column cell (x, y) would be on the screen if it went from
        base meters (the ground, by default) up to z meters (or down: see View.scaleAt),
        the hull of its hex there and at base. */
    const columnPath = (x, y, z, base = 0) => {
        const corners = pkg.hex.corners(x, y),
            pts = corners.map(([wx, wy]) => worldToScreen(wx, wy, base));
        if (z !== base) pts.push(...corners.map(([wx, wy]) => worldToScreen(wx, wy, z)));
        hullOf(pts).forEach(([sx, sy], i) => {
            if (i) {
                ctx.lineTo(sx, sy);
            } else {
                ctx.moveTo(sx, sy);
            }
        });
        ctx.closePath();
    };
    
    /*  Draws the cells (cells, [{x, y}]) round world cell (x, y) on canvas context c, as
        the board draws them (Maynard, 12-19: the Inventory's seven hexes, see Ragdoll.js):
        their terrain, what's on them and the pieces there, with none of the board's marks
        (the selected piece's moves, the range) nor anything else of its, the camera over
        (x, y)'s top at size px a hex, as high as it'd be over the board at that zoom (see
        View.drawInto), dpr device px a px; (x, y)'s top drawn at the middle of the board's
        view (V.W / 2, V.H / 2), for c's transform to put where it goes. Only cells you know
        of; enemies in sight. */
    V.renderCells = (c, {x, y, cells, size, dpr, now = performance.now()}) => {
        const sight = game.cellsInSight(),
            inSight = (cx, cy) => !sight || sight.has(game.key(cx, cy)),
            there = new Set(cells.map(q => game.key(q.x, q.y))),
            [wx, wy] = pkg.hex.center(x, y);
        V.drawInto(c, {x:wx, y:wy, size, z:cellZ(x, y), dpr}, () => {
            const marks = V.marks;
            V.marks = new Map();
            try {
                const pieces = farFirst(game.nearPieces().filter(p => there.has(game.key(p.x, p.y)) && !game.isLurking(p) &&
                    (p.owner === 'player' || game.over || inSight(p.x, p.y))), p => p);
                pkg.glBoard.drawCells(c, cells.filter(q => !sight || game.gameMap.seenCells.has(game.key(q.x, q.y))), now,
                    pieces.map(p => standing(p, p.x, p.y)));
                for (const p of pieces) {
                    const b = bodyOf(p, p.x, p.y);
                    PIECE_TYPES[p.type].draw(c, b.x, b.y, b.s, p, {
                        foot:b.foot, root:p.id === game.playerCoreId, spent:p.owner === 'player' && !game.canMove(p)
                    });
                }
            } finally {
                V.marks = marks;
            }
        });
    };
    
    /*  Over each cell with food on a fire, a pot (Maynard, 12-23: "a note... on the map saying
        the food is ready is essential"; see Cooking.js): faint while it cooks, large and in the
        level up color once it's ready, in the color of a wound as it burns. */
    const drawFood = () => {
        for (const g of game.gameMap.own(game.gameMap.ground)) {
            const states = g.inventory.items.map(it => it.cooking?.state).filter(Boolean);
            if (!states.length || V.portalCells?.has(game.key(g.x, g.y))) continue;
            const state = ['over', 'ready', 'raw'].find(s => states.includes(s)),
                z = V.pointZ(g.x, g.y), [x, y] = worldToScreen(...pkg.hex.center(g.x, g.y), z), s = cam.size * scaleAt(z),
                size = Math.max(state === 'raw' ? 10 : 18, s * (state === 'raw' ? 0.35 : 0.6)),
                path = iconPath(COOKING_ICON);
            if (!path) continue;
            ctx.save();
            ctx.translate(x - size / 2, y - s * 0.45 - size);
            ctx.scale(size / 24, size / 24);
            ctx.lineCap = ctx.lineJoin = 'round';
            ctx.globalAlpha = state === 'raw' ? 0.75 : 1;
            for (const [color, width] of [['--bg', 6], [state === 'raw' ? '--effect-icon' : state === 'ready' ? '--level-up' : '--dmg', 2.5]]) {
                ctx.strokeStyle = css(color);
                ctx.lineWidth = width;
                ctx.stroke(path);
            }
            ctx.restore();
        }
    };
    
    /*  What the signs on the fixture under the pointer say (Maynard, 12-24: see
        Signs.js), each from the end of its board on, the way it points, bold and in its color,
        outlined to stand out from what's under it; those that would overlap, moved up and
        down apart. */
    const drawSigns = () => {
        const f = V.hover && game.seenFixtureAt(V.hover.x, V.hover.y),
            signs = f ? game.signsOf(f) : [];
        if (!signs.length) return;
        const at = V.portalFrom?.get(game.key(f.x, f.y)) ?? [f.x, f.y],
            [wx, wy] = pkg.hex.center(...at), ground = V.pointZ(f.x, f.y),
            size = clamp(cam.size * 0.3, SIGN_TEXT.LEAST, SIGN_TEXT.MOST), high = size * 1.2;
        ctx.save();
        ctx.font = `700 ${size}px ${pkg.theme.canvasFont}`;
        ctx.textBaseline = 'middle';
        ctx.textAlign = 'center';
        ctx.lineJoin = 'round';
        ctx.lineWidth = Math.max(3, size * 0.25);
        // (Each one's lines, and the box round them: its middle, x and y, and half its size)
        const texts = signs.map(s => {
            const [ux, uy] = pkg.signs.wayOf(s.orientation), side = Math.round(ux * 2) && Math.sign(ux), lines = [''];
            for (const word of s.text.split(/\s+/)) {
                const last = lines.length - 1, joined = lines[last] ? lines[last] + ' ' + word : word;
                if (lines[last] && joined.length > SIGN_TEXT.WIDE) lines.push(word); else lines[last] = joined;
            }
            const [sx, sy] = worldToScreen(wx + SIGN_TEXT.FROM * ux, wy + SIGN_TEXT.FROM * uy, ground + s.height),
                w = Math.max(...lines.map(line => ctx.measureText(line).width)) / 2 + 3, h = lines.length * high / 2;
            return {s, lines, w, h, x:sx + ux * SIGN_TEXT.GAP + side * w, y:sy + uy * SIGN_TEXT.GAP + (side ? 0 : Math.sign(uy) * h)};
        }).sort((a, b) => a.y - b.y || b.s.height - a.s.height); // (from the top down)
        for (let n = 0, moved = true; moved && n < 50; n++) {
            moved = false;
            texts.forEach((a, i) => {
                for (const b of texts.slice(i + 1)) {
                    const over = a.h + b.h - (b.y - a.y);
                    if (Math.abs(a.x - b.x) >= a.w + b.w || over <= 0.5) continue;
                    a.y -= over / 2;
                    b.y += over / 2;
                    moved = true;
                }
            });
        }
        for (const {s, lines, w, h, x, y} of texts) {
            const color = dataColor(s.color, '--ink'), [r, g, b] = rgbaOf(color),
                // (On the board, all of it)
                tx = clamp(x, w, Math.max(w, V.W - w)), ty = clamp(y, h, Math.max(h, V.H - h));
            ctx.strokeStyle = 0.3 * r + 0.59 * g + 0.11 * b > 110 ? '#000c' : '#fffc';
            ctx.fillStyle = color;
            lines.forEach((line, i) => {
                const ly = ty + (i - (lines.length - 1) / 2) * high;
                ctx.strokeText(line, tx, ly);
                ctx.fillText(line, tx, ly);
            });
        }
        ctx.restore();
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
    
    /*  An arrow at the edge of the board (as you see it, below the header: see
        BOARD_INSET_TOP...), pointing (from its middle) at each thing that's off it, with how far
        that is in hexes from the board (from the nearest cell you can see some of, give or take:
        the one at the edge nearest it, on the screen) beside it, on the side towards the middle.
        White, and smaller, for the map's origin (0, 0: where you started), under the rest; red,
        and smaller, for each enemy squad you can see none of on the board, at its leader (or, if
        you can't see that, a piece of it you can); gold for your core, over them. */
    const drawArrows = () => {
        const left = BOARD_INSET_LEFT,
            top = BOARD_INSET_TOP,
            right = V.W - BOARD_INSET_RIGHT,
            bottom = V.H - BOARD_INSET_BOTTOM,
            offBoard = (sx, sy) => sx < left || sx > right || sy < top || sy > bottom,
            // The arrow for cell c, at (sx, sy) on the screen
            edgeArrow = (c, sx, sy, color, size) => {
                const ax = Math.min(right - ARROW_INSET, Math.max(left + ARROW_INSET, sx)),
                    ay = Math.min(bottom - ARROW_INSET, Math.max(top + ARROW_INSET, sy)),
                    angle = Math.atan2(sy - (top + bottom) / 2, sx - (left + right) / 2),
                    back = ARROW_DIST_GAP * size;
                ctx.save();
                ctx.translate(ax, ay);
                ctx.rotate(angle);
                ctx.scale(size, size);
                ctx.fillStyle = css(color);
                ctx.beginPath();
                ctx.moveTo(12, 0);
                ctx.lineTo(-8, -8);
                ctx.lineTo(-8, 8);
                ctx.closePath();
                ctx.fill();
                ctx.restore();
                ctx.save();
                ctx.font = `600 ${ARROW_DIST_FONT}px ${pkg.theme.canvasFont}`;
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                ctx.lineJoin = 'round';
                ctx.lineWidth = 3;
                ctx.strokeStyle = '#000a';
                ctx.fillStyle = css(color);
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
            const seen = game.group(leader).filter(e => game.seesEnemyAt(e) && here(e))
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
