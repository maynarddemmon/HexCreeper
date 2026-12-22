(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    const {I18N:{get:i18n}} = myt,
        V = pkg.view,
        {
            game, cam, css, worldToScreen, screenToWorld, scaleAt, cellZ, heightOf, cutZ, focusZ,
            cellCenter, cellCorners, inView, addCellPath, strokeRegion, sameCell, fillCell
        } = V,
        
        {
            cfg:{
                PIECE_R, CORE_BORDER, RING_GAP, ANIM, SHADOW, PERSPECTIVE, HEADER_HEIGHT,
                MISSILE, TELEPORTER
            },
            PIECE_TYPES,
            AP_UNIT, VITAL_UNIT, hexDist, clamp, TERRAIN_STEPS_PER_METER:STEPS
        } = pkg,
        
        {FOG_DIM, dataColor, drawTerrain, iconPath, turning} = pkg.renderKit,
        
        FX_MS = 650,                 // how long an effect plays, unless it says (its dur)
        STAT_POINTS_ICON = 'circle-arrow-up', // over a piece of yours with stat points to spend
        UNARMED_ICON = 'hand-fist',           // and with no weapon in hand (see drawEffects)
        LEVEL_UP_RINGS = 3,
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
        ARROW_DIST_FONT = 12,
        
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
        // has stat points to spend or a skill to favor (see Skills.hasChoices) its sheet
        // hasn't shown it yet (Maynard, 12-20: see Skills.hasUnseenChoices), an arrow up
        // (in the level up color), then an icon for
        // its status effects but muted and hidden ones (see Effects.js; one whose icon
        // hasn't loaded yet is skipped): one for those with the same icon (the cooldowns'
        // hourglass, say), in the order the first of them comes, then, if it's yours and
        // has no weapon in hand, a fist (UNARMED_ICON: Maynard, 12-12, so a weapon dropped
        // doesn't go unnoticed),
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
                // (One that lasts, without its turns: see Effects.js)
                const text = kind.lasts ? i18n('effect-tip-lasting', kind.name, kind.description ?? '') :
                    i18n(e.countdown === 1 ? 'effect-tip-turn' : 'effect-tip-turns', kind.name, kind.description ?? '', e.countdown);
                if (byIcon.has(kind.icon)) {
                    byIcon.get(kind.icon)[2].push(text);
                } else {
                    const icon = [kind.icon, '--effect-icon', [text]];
                    byIcon.set(kind.icon, icon);
                    icons.push(icon);
                }
            }
            if (p.owner === 'player' && !game.equippedIn(p, 'weapon')) {
                icons.push([UNARMED_ICON, '--effect-icon', [i18n('effect-tip-unarmed')]]);
            }
            if (game.hasUnseenChoices(p)) {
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
    V.render = (now) => {
        V.rafPending = false;
        const t0 = performance.now();
        turning.on = turning.bubbles = false;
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
        // (The tooltip of the icon under the pointer, as drawn now: see GameView)
        V.effectTip?.();
        
        game.effects = game.effects.filter(f => now - f.t0 < (f.dur ?? FX_MS));
        if (game.effects.length || game.motions.length || panning || focusing) {
            V.again();
        } else if ((turning.on || turning.bubbles) && !turning.timer) {
            // (Turning teleporters or bubbles on running water on the screen: drawn again,
            // but no oftener than their FRAME_MS)
            turning.timer = setTimeout(() => {
                turning.timer = null;
                V.again();
            }, turning.on ? TELEPORTER.FRAME_MS : pkg.cfg.BUBBLES.FRAME_MS);
        }
        
        pkg.glBoard?.measure(t0, now);
        
        // (What's copied from it, again: see View.rendered)
        for (const f of V.rendered) f(now);
        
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
            isKnown = (cx, cy) => !sight || game.gameMap.seenCells.has(game.key(cx, cy)),
            there = new Set(cells.map(q => game.key(q.x, q.y))),
            [wx, wy] = pkg.hex.center(x, y);
        V.drawInto(c, {x:wx, y:wy, size, z:cellZ(x, y), dpr}, () => {
            const marks = V.marks;
            V.marks = new Map();
            try {
                const known = cells.filter(q => isKnown(q.x, q.y));
                if (!pkg.glBoard?.drawCells(c, known, now)) {
                    drawTerrain(known, isKnown, inSight, game.gameMap, SHADOW.on && size >= SHADOW.minSize, false, now);
                }
                for (const p of game.nearPieces()) {
                    if (!there.has(game.key(p.x, p.y)) || (p.owner !== 'player' && !game.over && !inSight(p.x, p.y))) continue;
                    const [sx, sy] = cellCenter(p.x, p.y);
                    PIECE_TYPES[p.type].draw(c, sx, sy, size * V.pointScale(p.x, p.y), p, {
                        root:p.id === game.playerCoreId, spent:p.owner === 'player' && !game.canMove(p)
                    });
                }
            } finally {
                V.marks = marks;
            }
        });
    };
    
    const drawBoard = (now, win = null) => {
        const through = win?.b ?? null,
            shift = through?.move ?? [0, 0],
            {W , H}= V,
            s = cam.size,
            // (With the WebGL board, the terrain, and that seen through bridges, is drawn by
            // it: see RenderGL.js)
            gl = pkg.glBoard?.on(),
            visible = gl ? [] : screenCells(),
            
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
        const hoverFixture = V.hover && game.seenFixtureAt(V.hover.x, V.hover.y);
        if (hoverFixture && game.fixtureType(hoverFixture).area.radius > 0) {
            const radius = game.fixtureType(hoverFixture).area.radius;
            later.push(() => strokeRegion(hoverFixture, radius, '--' + hoverFixture.type));
        }
        
        const sel = game.getSelected(),
            // (Its range: drawing through a bridge, only if it's in front of it)
            ranged = !through || (sel && pkg.bridges.acrossOf(through, sel.x, sel.y) >= 1),
            // (What it's choosing a cell or a piece for: see BoardModes.js)
            mode = sel ? V.mode : null,
            placing = V.mode?.id === 'place';
        let selGroupIds = new Set(),
            ghost = null,
            linkTargets = new Set();
        
        if (mode?.id === 'place') {
            // The cells next to the selected piece a piece could be placed on.
            for (const q of game.placeCells(sel)) {
                fillCell(q.x, q.y, sameCell(V.hover, q) ? '--place-hover' : '--place');
            }
        } else if (mode?.id === 'jump') {
            // The cells the selected piece can jump to (over one, red if the jump would hurt:
            // down past a step, see Movement.jumpDamage)
            fillCell(sel.x, sel.y, '--sel-bg');
            for (const q of game.jumpTargets(sel)) {
                fillCell(q.x, q.y, !sameCell(V.hover, q) ? '--move' :
                    game.jumpDamage(sel, q.x, q.y) > 0 ? '--harm-hover' : '--move-hover');
            }
            if (V.jumpAt(sel, V.hover)) ghost = [[sel.id, V.hover.x, V.hover.y]];
        } else if (mode && pkg.boardModes[mode.id].cells) {
            // The cells the selected piece can choose (see BoardModes.js: those with a fixture
            // it can do something to, to dig, to shovel from, then onto, to pour on), on its
            // own; one already chosen (to shovel from) as a place.
            fillCell(sel.x, sel.y, '--sel-bg');
            if (mode.from) fillCell(mode.from.x, mode.from.y, '--place');
            for (const q of pkg.boardModes[mode.id].cells(sel, mode)) {
                fillCell(q.x, q.y, sameCell(V.hover, q) ? '--move-hover' : '--move');
            }
        } else if (mode?.id === 'attack') {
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
        } else if (mode?.id === 'attach' || mode?.id === 'swap') {
            // The pieces the selected one can attach to, or swap with.
            fillCell(sel.x, sel.y, '--sel-bg');
            for (const p of mode.id === 'attach' ? game.attachTargets(sel) : game.swapTargets(sel)) {
                linkTargets.add(p.id);
            }
            const q = mode.id === 'swap' && V.swapAt(sel, V.hover);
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
            // Where the hovered move lands: harm cells go red, heal cells bright green (a
            // feature, a door or a bridge, has no color of its own for it); a jump that would hurt (see Movement.jumpDamage), red
            if (hoverMove) for (const [, x, y] of hoverMove.moves) {
                const type = game.fixtureAt(x, y)?.type;
                if (type && type !== pkg.FIXTURE_FEATURE) fillCell(x, y, '--' + type + '-hover');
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
        if (!gl) {
            ctx.fillStyle = dataColor(sight ? '--bg' : floorColor);
            ctx.fillRect(0, 0, W, H);
            if (sight) {
                ctx.fillStyle = css('--fog');
                ctx.fillRect(0, 0, W, H);
            }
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
        if (gl) {
            if (!win) glMarks = pkg.glBoard.drawScene(now, windowsNow());
            for (const k of glMarks) V.marks.delete(k);
        } else if (win?.near.length) {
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
        if (sel?.owner === 'player' && ranged) drawRange(sel, V.mode?.id === 'attack' ? V.throwing() : null, shift);
        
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
        if (placing && sel && V.hover && game.placeCells(sel).some(q => sameCell(q, V.hover))) {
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
                    selected: !placing && p.id === game.selectedId,
                    hl: !placing && selGroupIds.has(p.id),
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
                selected: !placing && p.id === game.selectedId,
                hl: !placing && selGroupIds.has(p.id),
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
        if (V.mode?.id === 'attack' && sel?.owner === 'player') {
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
        the cell over there is drawn, from the bridge's level (its row's ground, the floor
        either side of it: Maynard, 12-21, the undercroft's is 6.9 m down, and at 0, the
        window spilled over the cell in front of it, hiding a piece there) to its top (see
        columnPath), so what's higher or lower there shows whole, and the walls and rises
        on this side that lean over them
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
                base = Math.min(w.base, cutZ()),
                [mx, my] = b.move,
                [ox, oy] = pkg.hex.center(mx, my),
                // (The shapes it's drawn in on the screen, each [x0, y0, x1, y1...])
                win = {loops:[], hulls:[]};
            ctx.save();
            ctx.beginPath();
            for (const loop of loops) {
                const pts = loop.flatMap(([wx, wy]) => worldToScreen(wx, wy, base));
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
            for (const [x, y] of raised) win.hulls.push(columnPath(x, y, cellZ(x + mx, y + my), base));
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
        (on the screen, [[x, y], ...]), loops (their outline: see outlineOf), base (the
        bridge's level, in meters: see levelOf), raised (those whose cell over there isn't
        at it), shows (the keys of the cells over there
        drawn in them), near (in perspective, the cells on this side that lean over them:
        see nearWindow)}], portal (see V.portalCells), portalFrom (the other way round: the
        key of each cell over there drawn -> [x, y])}. Worked out again only when the cells
        on the screen, what your pieces see (Sight.seenThrough), the current map or the
        world changes (not each frame of a move, say). */
    let windowsKept = {};
    
    // The marks on this side's cells as its board was drawn (see drawBoard), for those
    // drawn again through a bridge (see drawWithNear)
    let marksHere = null;
    
    // The keys of the cells whose marks the WebGL board drew (see RenderGL.js)
    let glMarks = new Set();
    
    /*  The cells on this side that may lean over where the other side of a bridge is drawn,
        in cells (see windowsNow), in perspective, to draw among what's drawn there (see
        drawWithNear), [[x, y], ...]: those not where the other side of a bridge is drawn
        (in portal), known and higher than the bridge's level (base), whose columns lean
        over one of them. A column leans out from the middle of the view, its top drawn
        scaleAt(z) / scaleAt(base) times as far from it as its foot there (see
        View.scaleAt), at most scaleAt(cutZ) (see View.cutZ);
        so only cells that near their edge, and only those whose lean (the cells it's over,
        and those round them, for the pan of a frame) has one of them in it. */
    const nearWindow = (cells, portal, base) => {
        const cut = cutZ(),
            at = scaleAt(Math.min(base, cut)),
            reach = Math.min(8, Math.ceil((scaleAt(cut) / at - 1) * Math.hypot(V.W, V.H) / (2 * cam.size)) + 1),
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
                    k = scaleAt(Math.min(z, cut)) / at - 1;
                for (const f of [0.5, 1]) {
                    const c = pkg.hex.cellAtWorld(wx + f * k * (wx - cam.x), wy + f * k * (wy - cam.y));
                    if (keys.has(game.key(c.x, c.y)) ||
                        pkg.hex.dirs.some(([dx, dy]) => keys.has(game.key(c.x + dx, c.y + dy)))) return true;
                }
                return false;
            },
            edge = cells.filter(([x, y]) => pkg.hex.dirs.some(([dx, dy]) => !inside.has(game.key(x + dx, y + dy))));
        return around(edge).filter(([x, y]) => !portal.has(game.key(x, y)) && known(x, y) &&
            heightOf(x, y) > base && leansOver(x, y, heightOf(x, y), inside));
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
            // (With the WebGL board, over what its scene covers, the same while the view's in
            // it: listing every cell on the screen each time the camera moved was most of a
            // frame zoomed out, Maynard's times, 12-21)
            region = pkg.glBoard?.on() ? pkg.glBoard.region() : null,
            seen = game.gameMap.seenCells,
            onScreen = !bridges.length || region ? [] : screenCells(),
            key = [region?.join(), bridges.length, onScreen.length, onScreen[0]?.x, onScreen[0]?.y, onScreen.at(-1)?.x, onScreen.at(-1)?.y,
                game.gameMap.id, game.world.version].join();
        if (from !== windowsKept.from || direct !== windowsKept.direct || key !== windowsKept.key) {
            const portal = new Map(),
                windows = [];
            if (region && bridges.length) onScreen.push(...pkg.hex.visibleCells(...region));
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
                    const base = levelOf(b);
                    windows.push({
                        b, cells, loops:outlineOf(cells), base,
                        raised:cells.filter(([x, y]) => heightOf(x + mx, y + my) !== base &&
                            (!region || !sight || seen.has(game.key(x + mx, y + my)))),
                        shows:new Set(cells.map(([x, y]) => game.key(x + mx, y + my))),
                        near:region ? [] : nearWindow(cells, portal, base)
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
        the hull of its hex there and at base. Returns it, [x0, y0, x1, y1...]. */
    const columnPath = (x, y, z, base = 0) => {
        const corners = pkg.hex.corners(x, y),
            pts = corners.map(([wx, wy]) => worldToScreen(wx, wy, base));
        if (z !== base) pts.push(...corners.map(([wx, wy]) => worldToScreen(wx, wy, z)));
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
        // Off-screen indicators: an arrow at the edge of the board (as you see it, below
        // the header: see BOARD_INSET_TOP...), pointing (from its middle) at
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