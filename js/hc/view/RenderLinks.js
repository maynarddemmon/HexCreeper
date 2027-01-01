(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  The lines between cells on the board (split out of Render.js, which goes by what's put
        in pkg.renderKit here): the golden path your core's come by, and the links from each
        piece to its leader. */
    const V = pkg.view,
        {game, cam, css, worldToScreen, scaleAt, cellCenter, inView} = V,
        {cfg:{PIECE_R, CORE_BORDER}, hexDist} = pkg,
        {FOG_DIM, rgbaOf} = pkg.renderKit,
        
        // Half the width of a link at the end where `chain` pieces hang below it: wider the
        // longer the chain, up to a limit.
        linkHalfWidth = chain => cam.size * Math.min(0.02 * chain, 0.22),
        
        // A link's this much wider all along (of a hex's size) while the piece is near enough
        // to its leader for its boons (see Boons.js: Maynard, 12-25), and it's drawn fainter
        // when it isn't; and not at all more than LINK_FAR hexes past that.
        LINK_STRONG = 0.035,
        LINK_FAR = 5,
        
        // How much of a link to a piece out of sight is drawn, from the end in sight.
        LINK_STUB = 0.5,
        
        // A color made fully transparent, for fading to: fading to plain "transparent" would go
        // through black.
        clearOf = c => `rgba(${rgbaOf(c).slice(0, 3).join(', ')}, 0)`,
        
        // Where a link to piece p ends: how far from its center, at the outside of its
        // border (see PieceTypes; half a pixel in, so no gap shows), so the link doesn't show
        // through a piece drawn translucent, border and all.
        linkEndOf = p => cam.size * (PIECE_R + (p.id === game.playerCoreId ? CORE_BORDER : 0)) - 0.5;
    
    /*  Draws a translucent link from `from` to `to` (child -> parent), behind the pieces: a
        trapezoid along the line between the two cell centers, from piece to piece, each
        end curved to follow the piece's border it ends in, rFrom and rTo from the centers
        (see linkEndOf). `chain` is the longest chain of pieces from `from` down, counting
        `from`: the link widens from that chain's width at `from` (a point for a lone
        piece) to one more at `to`, so widths match where links meet. `hidden` ('from' or
        'to') says an end is out of sight: then only the part nearest the other end is
        drawn (LINK_STUB), fading out and cut straight, so you can tell a piece is linked
        to something you can't see, but not quite where. `strong`: wider (LINK_STRONG). */
    const drawLink = (from, to, color, chain, hidden, rFrom, rTo, strong = false) => {
        // (One jumping, as high up as it is: see placeOf)
        const {x:fx, y:fy, z:fz = V.pointZ(fx, fy)} = from, {x:tx, y:ty, z:tz = V.pointZ(tx, ty)} = to;
        let [ax, ay] = worldToScreen(...pkg.hex.center(fx, fy), fz),
            [bx, by] = worldToScreen(...pkg.hex.center(tx, ty), tz);
        // (Its ends as far out as the pieces there are big: see View.scaleAt)
        rFrom *= scaleAt(fz);
        rTo *= scaleAt(tz);
        const len = Math.hypot(bx - ax, by - ay);
        if (len <= rFrom + rTo) return; // (touching, or nearly, as they move)
        // Along the link (from `from`), and across it
        const ux = (bx - ax) / len, uy = (by - ay) / len,
            px = -uy, py = ux;
        const more = strong ? LINK_STRONG * cam.size : 0;
        let w0 = linkHalfWidth(chain - 1) + more,
            w1 = linkHalfWidth(chain) + more,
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
    };
    
    /*  The golden path (board: see Render.js, drawBoard): a trail of small dots along the core's
        latest steps, kept faint and small since it's only a reminder of where you've been. Each
        step starts at the center of its cell and stops a gap short of the next one, where the
        next step starts, so steps don't overlap; the last step goes all the way to the core.
        Each step is filled on its own, so retraced steps stack up and look darker. A step
        through a level bridge is drawn from each end, to where the other end is as seen
        from it, so its dots are the same either side and meet at the face (see Render.js,
        drawWindows). A step out of sight (both ends), dimmed. */
    const drawPath = ({inSight}) => {
        const dot = Math.max(0.7, cam.size * 0.025),
            drawStep = (a, b, whole) => {
                if (!inView(a.x, a.y) && !inView(b.x, b.y)) return;
                const [sx, sy] = cellCenter(a.x, a.y), [ex, ey] = cellCenter(b.x, b.y),
                    len = Math.hypot(ex - sx, ey - sy);
                if (!len) return;
                const n = Math.max(1, Math.round(len / Math.max(8, cam.size * 0.22)));
                ctx.globalAlpha = inSight(a.x, a.y) || inSight(b.x, b.y) ? 1 : FOG_DIM;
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
        for (const {corePath:path} of game.nearMaps()) {
            for (let i = 1; i < path.length; i++) {
                const [a, b] = [path[i - 1], path[i]].map(([x, y]) => ({x, y})), whole = i === path.length - 1;
                if (hexDist(a, b) <= 2) {
                    drawStep(a, b, whole);
                } else {
                    // (Through a level bridge: from each end. Otherwise, it would run across the map.)
                    const way = game.wayTo(a, b);
                    if (way.bridge && way.dist <= 2) {
                        drawStep(a, way.to, whole);
                        drawStep(game.wayTo(b, a).to, b, whole);
                    }
                }
            }
        }
        ctx.globalAlpha = 1;
    };
    
    /*  The links (board: see Render.js, drawBoard), from each piece to its leader, between where
        they're drawn (placeOf): your pieces' over the enemies', those of the selected one's group
        (group, their ids) lit. */
    const drawLinks = ({placeOf, group}) => {
        const here = game.nearPieces(), near = new Set(here), bridged = game.world.bridges.byId.size > 0,
            // (A piece's chain is the longest chain of pieces from it down to a leaf, counting
            // itself: its id -> that, if it's more than 1)
            chains = new Map(),
            // Where piece q is drawn, as seen from piece p: through a level bridge, where it
            // is as seen from p's side (so a link across one runs through it)
            placeFrom = (p, q) => {
                const place = placeOf(q),
                    way = bridged ? game.wayTo(p, q) : null;
                return way?.bridge ? {...place, x:place.x + way.to.x - q.x, y:place.y + way.to.y - q.y} : place;
            };
        for (const p of here) {
            let n = 1;
            for (let a = game.parent(p); a; a = game.parent(a)) {
                if ((chains.get(a.id) ?? 0) >= ++n) break; // already set from a longer chain
                chains.set(a.id, n);
            }
        }
        /*  Piece p's link to its leader, if that's on a map here (see Game.nearPieces) and it isn't
            too far off for one (LINK_FAR), in color (--color, or --color-faint out of range of its
            boons): a stub fading into the fog, if one of them's out of sight. */
        const link = (p, color) => {
            const par = game.parent(p);
            if (!par || !near.has(par)) return;
            const past = game.cellDist(p, par) - game.boonRange(par), strong = past <= 0, a = placeOf(p), b = placeFrom(p, par);
            if (past > LINK_FAR || !a.seen && !b.seen) return;
            const draw = (from, to, hidden) =>
                drawLink(from, to, strong ? color : color + '-faint', chains.get(p.id) ?? 1, hidden, linkEndOf(p), linkEndOf(par), strong);
            draw(a, b, !a.seen ? 'from' : !b.seen ? 'to' : null);
            // (Across a bridge, from the other end too, through the bridge: each end's half shows
            // where that end is drawn: see Render.js, drawWindows)
            if (b !== placeOf(par)) draw(placeFrom(par, p), placeOf(par), null);
        };
        // (Not to or from one you don't know is there: see Stealth.js, lurking)
        for (const p of game.piecesOf('enemy')) {
            if (!game.isLurking(p) && !game.isLurking(game.parent(p))) link(p, '--enemy-link');
        }
        for (const p of game.piecesOf('player')) {
            link(p, group.has(p.id) && p.id !== game.selectedId ? '--sel-link' : '--link');
        }
    };
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {drawPath, drawLinks});
})(hc);
