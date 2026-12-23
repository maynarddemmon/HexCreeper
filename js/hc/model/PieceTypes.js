(pkg => {
    'use strict';
    
    const {cfg:{PIECE_R, CORE_BORDER, RING_GAP, OWNERS}} = pkg,
        
        {PI, sin:mathSin, cos:mathCos, max:mathMax} = Math,
        TWO_PI = 2*PI,
        
        FACE_BORDER = 0.05, // the border round a piece's picture (of a cell), so its owner's color shows
        
        /*  The picture piece's token shows (a path: see Sprites.js), if its species has any
            (see Characters.js, a species' "image"): one of them, picked by a hash of its id, so
            it's always the same one; or null. */
        imageOf = piece => pkg.pickImage(pkg.species?.get(piece.species)?.images, piece.id),
        
        /*  Draws a piece's rank as a symbol inside a circle of radius R (the inside of its
            border), centered on (cx, cy), in the current fill and stroke styles:
                1: nothing          2: a vertical line   3: a triangle, point up
                4: a cross          5: a solid star      6: an asterisk (3 lines)
                7: a 7 point star   8: 4 lines           9 and up: a star with that many points
            Lines run edge to edge; ranks 2, 4, 6 and 8 are 1 to 4 lines through the center,
            starting with the vertical. */
        drawRankSymbol = (ctx, cx, cy, R, rank) => {
            if (rank <= 1) return;
            const at = (radius, angle) => [cx + radius * mathSin(angle), cy - radius * mathCos(angle)];
            ctx.beginPath();
            if (rank % 2 === 0 && rank <= 8) {
                const lines = rank / 2;
                for (let i = 0; i < lines; i++) {
                    const a = i * PI / lines;
                    ctx.moveTo(...at(R, a));
                    ctx.lineTo(...at(R, a + PI));
                }
                ctx.stroke();
            } else if (rank === 3) {
                for (let i = 0; i < 3; i++) ctx.lineTo(...at(R * 0.8, i * TWO_PI / 3));
                ctx.closePath();
                ctx.stroke();
            } else {
                const outer = R * 0.85, inner = outer * (rank === 5 ? 0.4 : 0.55);
                for (let i = 0; i < 2 * rank; i++) {
                    ctx.lineTo(...at(i % 2 ? inner : outer, i * PI / rank));
                }
                ctx.closePath();
                ctx.fill();
            }
        },
        
        /*  Draws the side of a piece's token, a cylinder as tall as it is (Maynard, 12-22), as
            much of it as shows: its top round (cx, cy), radius r, its foot off that by
            (foot.dx, foot.dy), foot.k times as big, both on the screen (see
            Render.bodyOf). In color (any CSS color), lit all round as the board's sides are. */
        drawSide = (ctx, cx, cy, r, {dx, dy, k}, color) => {
            const d = Math.hypot(dx, dy), rf = r * k;
            if (d + rf <= r + 0.25 || d <= Math.abs(r - rf)) return;
            // (Toward its foot; and how far either way from that the lines that touch both
            // circles meet them)
            const a = Math.atan2(dy, dx), half = Math.acos((r - rf) / d),
                across = [-mathSin(a), mathCos(a)],
                fill = ctx.createLinearGradient(cx - across[0] * r, cy - across[1] * r, cx + across[0] * r, cy + across[1] * r);
            for (let i = 0; i <= 6; i++) {
                const b = (i / 6 - 0.5) * PI;
                fill.addColorStop((mathSin(b) + 1) / 2, pkg.renderKit.sideColor(color, mathCos(a + b), mathSin(a + b)));
            }
            // (Not under its top, which may be see-through)
            ctx.beginPath();
            ctx.arc(cx, cy, r, a + half, a - half, true);
            ctx.arc(cx + dx, cy + dy, rf, a - half, a + half);
            ctx.closePath();
            ctx.fillStyle = fill;
            ctx.fill();
        };
    
    /*  Piece types: movement (steps) and how each is drawn.
        
        steps(piece): the offsets this type can move by in one action. The Game
        turns these into legal moves (group movement, link range, attacks). */
    pkg.PIECE_TYPES = {
        core: {
            name:'Core',
            
            steps() {
                return pkg.hex.dirs;
            },
            
            draw(ctx, cx, cy, size, piece, opts) {
                const o = opts.hl ? {fill:'--sel-fill', stroke:'--sel-stroke'} : OWNERS[piece.owner],
                    // Your core (opts.root) is bigger by its thick border, so inside the border
                    // it's the same size as the other pieces.
                    r = size * (PIECE_R + (opts.root ? CORE_BORDER : 0)),
                    // A ring around the piece, with a gap from its edge.
                    ring = (color, width) => {
                        ctx.strokeStyle = pkg.view.css(color);
                        ctx.lineWidth = width;
                        ctx.beginPath(); ctx.arc(cx, cy, r + size * RING_GAP + width / 2, 0, TWO_PI); ctx.stroke();
                    };
                
                // Without the action points to act (opts.spent): inverted (light fill,
                // colored ring and level symbol; its picture faded).
                const inv = opts.spent && !opts.ghost,
                    alpha = opts.ghost ? 0.3 : 1,
                    // Its picture, if its species has one (see imageOf), as big as it's drawn
                    // here (in device pixels: the canvas may be scaled), once it's loaded
                    t = ctx.getTransform(),
                    path = imageOf(piece),
                    face = path ? pkg.sprites?.get(path, 2 * r * Math.hypot(t.a, t.b)) : null;
                ctx.globalAlpha = alpha;
                if (opts.foot) drawSide(ctx, cx, cy, r, opts.foot, pkg.view.css(o.fill));
                ctx.fillStyle = pkg.view.css(inv ? '--bg' : o.fill);
                ctx.beginPath(); ctx.arc(cx, cy, r, 0, TWO_PI); ctx.fill();
                
                // The border: thick on your core, thin on everything else, a little thicker
                // when inverted so the ring still reads, and round a picture, so its owner's
                // color does. It's drawn inside the edge.
                const border = opts.root ? mathMax(3, size * CORE_BORDER) :
                    mathMax(1, size * (face ? FACE_BORDER : inv ? 0.045 : 0.03));
                if (face) {
                    // Its picture, filling the circle (no level: it'll be in a tooltip)
                    ctx.save();
                    ctx.beginPath(); ctx.arc(cx, cy, r - border / 2, 0, TWO_PI); ctx.clip();
                    ctx.globalAlpha = alpha * (inv ? 0.45 : 1);
                    ctx.drawImage(face, cx - r, cy - r, 2 * r, 2 * r);
                    ctx.restore();
                }
                ctx.lineWidth = border;
                ctx.strokeStyle = pkg.view.css(inv ? o.fill : o.stroke);
                ctx.beginPath(); ctx.arc(cx, cy, r - border / 2, 0, TWO_PI); ctx.stroke();
                
                // The level, as a symbol filling the inside of the border (see drawRankSymbol),
                // if it has no picture.
                if (!face) {
                    ctx.fillStyle = ctx.strokeStyle = pkg.view.css(inv ? o.stroke : '--bg');
                    ctx.lineWidth = mathMax(1, size * 0.035);
                    ctx.lineJoin = 'round';
                    drawRankSymbol(ctx, cx, cy, r - border, piece.level);
                    ctx.lineJoin = 'miter';
                }
                
                ctx.globalAlpha = 1;
                if (opts.selected) ring(o.stroke, mathMax(2, size * 0.045));
                if (opts.linkTarget) ring('--place-ink', mathMax(2, size * 0.05));
            }
        }
    };
})(hc);
