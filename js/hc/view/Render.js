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
                PIECE_R, CORE_BORDER, RING_GAP, ANIM, HEADER_HEIGHT,
                MISSILE, TELEPORTER
            },
            PIECE_TYPES,
            AP_UNIT, VITAL_UNIT, hexDist, clamp, TERRAIN_STEPS_PER_METER:STEPS
        } = pkg,
        
        {FOG_DIM, hullOf, iconPath, turning} = pkg.renderKit,
        
        FX_MS = 650,                 // how long an effect plays, unless it says (its dur)
        STAT_POINTS_ICON = 'circle-arrow-up', // over a piece of yours with stat points to spend
        // What a sign says (see drawSigns): its text's size (px), at the least and the most, how
        // many characters wide it is before it goes on to another line, how far out from its
        // pole its board ends (world units: RenderGL's SIGN), and how far past that it starts (px)
        SIGN_TEXT = {LEAST:14, MOST:22, WIDE:26, FROM:0.56, GAP:6},
        JUMP_OVER = 0.15,            // how far over what it vaults a piece is drawn (see jumpZ), meters
        COOKING_ICON = 'cooking-pot',         // over food on a fire (see drawFood)
        UNARMED_ICON = 'hand-fist',           // and with no weapon in hand (see drawEffects)
        LEVEL_UP_RINGS = 3,
        GUST_STREAKS = 90,           // a gust's streaks (see Gusts.js), and how far across what they blow over is, cells
        GUST_ACROSS = 34,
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
        
        // A link's this much wider all along (of a hex's size) while the piece is near enough
        // to its leader for its boons (see Boons.js: Maynard, 12-25), and it's drawn fainter
        // when it isn't; and not at all more than LINK_FAR hexes past that.
        LINK_STRONG = 0.035,
        LINK_FAR = 5,
        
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
        // to something you can't see, but not quite where. `strong`: wider (LINK_STRONG).
        drawLink = (from, to, color, chain, hidden, rFrom, rTo, strong = false) => {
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
        },
        
        // ---- The selected piece's attack range (see Attacks.rangeBands) ----
        NAME_LEAST = 12,             // px: names over people (see drawName), least and most
        NAME_MOST = 18,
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
        
        // The HP bar's color for what critical wounds have taken off a piece's max HP, as the
        // info panel's (see InfoPanel.js, HudBar: 35% of the bar's color over its track's)
        hpLostColor = () => {
            const track = cssRgb('--grid'), color = cssRgb('--hp-bar');
            return `rgb(${track.map((v, i) => Math.round(v + (color[i] - v) * 0.35)).join()})`;
        },
        
        // The HP bar (red), as long as the piece's max HP or its base max, if that's more:
        // what critical wounds have taken off that at its right end, in a dimmer red
        // (Maynard, 12-27). Under it, a thinner one for the piece's action points (white, and
        // light gray for the part of a point past its whole ones), out of its pool, with a
        // tick at each whole point.
        drawBars = (p, cx, cy, s) => {
            // (Nothing hurts people: see People.js)
            if (game.isPerson(p)) return;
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
            const {value, effectiveMax, baseMax} = p.vitals.hp, whole = Math.max(effectiveMax, baseMax);
            if (whole > VITAL_UNIT) {
                bar(y, h, value / whole, '--hp-bar');
                if (effectiveMax < whole) {
                    const from = w * clamp(effectiveMax / whole, 0, 1);
                    ctx.fillStyle = hpLostColor();
                    ctx.fillRect(x + from, y, w - from, h);
                }
            }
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
        // stands for, a line: see GameView's tooltip). Returns how high up they reach.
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
            return x > cx - s / 2 ? y : y + size;
        },
        
        // Over piece p, if it's somebody you've talked with, their name (Maynard, 12-30: "so
        // it's clear who's who"; see Talks.metName), its foot at y. Not over the selected
        // piece in attack mode: what it's attacking with is there.
        drawName = (p, cx, y, s) => {
            const name = V.mode?.id === 'attack' && p.id === game.selectedId ? null : game.metName(p);
            if (!name) return;
            ctx.save();
            ctx.font = `600 ${clamp(s * 0.24, NAME_LEAST, NAME_MOST)}px ${pkg.theme.canvasFont}`;
            ctx.textAlign = 'center';
            ctx.textBaseline = 'bottom';
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = css('--bg');
            ctx.strokeText(name, cx, y - 1);
            ctx.fillStyle = css('--person-dark');
            ctx.fillText(name, cx, y - 1);
            ctx.restore();
        },
        
        // What goes over and under piece p's token, drawn at (cx, cy), s px a hex: its bars,
        // its effect icons, its name, and the mark of one that hasn't noticed your pieces.
        drawAbout = (p, cx, cy, s) => {
            drawBars(p, cx, cy, s);
            drawName(p, cx, drawEffects(p, cx, cy, s), s);
            if (game.isUnaware(p)) drawUnaware(cx, cy, s);
        };
    
    /*  Piece p's token (Maynard, 12-22: a cylinder as tall as the piece is) standing at cell
        (x, y) (fractional, on its way), where that is on the screen: {x, y, s (its top's
        middle, and a hex's size there), foot (its foot from that: {dx, dy, k (its size, of
        its top's)}, see PieceTypes.drawSide)}. [wx, wy], if given, is where in the world it's
        seen (through a bridge); z, how high up its foot is (meters), if not on what's there (jumping:
        see placeOf). None of it higher than where the board's cut off. */
    const bodyOf = (p, x, y, [wx, wy] = pkg.hex.center(x, y), z = V.pointZ(x, y)) => {
        const zt = Math.max(z, Math.min(cutZ(), z + game.heightOf(p))),
            [fx, fy] = worldToScreen(wx, wy, z), [tx, ty] = worldToScreen(wx, wy, zt);
        return {x:tx, y:ty, s:cam.size * scaleAt(zt), foot:{dx:fx - tx, dy:fy - ty, k:scaleAt(z) / scaleAt(zt)}};
    };
    
    /*  Piece p's token as the WebGL board has it (see RenderGL.js, for its shadow), standing
        at cell (x, y), its foot up meters high (see bodyOf), seen (dx, dy) cells from there (through a
        bridge): {x, y (world), z,
        h (meters), r, light (what it carries gives off: see Equipment.lightOf), map (the
        one it's in)}. */
    const standing = (p, x, y, dx = 0, dy = 0, z = V.pointZ(x, y)) => {
        const [wx, wy] = pkg.hex.center(x + dx, y + dy);
        return {x:wx, y:wy, z, h:game.heightOf(p), r:tokenRadius(p), light:game.lightOf(p), map:game.mapAt(p.x, p.y)};
    };
    
    /*  How high up piece p's foot is, in meters, e of the way (0 to 1) through a jump from cell
        from to cell to ([x, y]; Maynard, 12-31: between pinnacles it "should make a vertical arc.
        Instead it dips down into the crevice"): on the arc of something thrown from the one
        to the other, whose top's as far over the higher of them as the piece can jump (see
        Terrain.jumpHeightOf), and over what's between, if that's higher still (vaulting). */
    const jumpZ = (p, from, to, e) => {
        const z0 = V.pointZ(...from), z1 = V.pointZ(...to), top = Math.max(z0, z1), drop = Math.abs(z1 - z0),
            [mx, my] = [0, 1].map(i => (from[i] + to[i]) / 2),
            // (Between two cells, over the lower of them, as it's one of the two it jumps over)
            over = Math.min(V.pointZ(Math.floor(mx), Math.ceil(my)), V.pointZ(Math.ceil(mx), Math.floor(my))),
            up = Math.max(game.jumpHeightOf(p), over - top + JUMP_OVER),
            k = drop + 2 * up + 2 * Math.sqrt(up * (drop + up));
        return Math.min(cutZ(), z0 + (z1 - z0) * e + k * e * (1 - e));
    };
    
    // How big piece p's token is round, of a cell
    const tokenRadius = p => PIECE_R + (p.id === game.playerCoreId ? CORE_BORDER : 0);
    
    // Pieces (by place(p), {x, y}), those furthest from the middle of the view first: a token
    // leans out from there, over what's behind it
    const farFirst = (pieces, place) => pieces.map(p => {
        const [wx, wy] = pkg.hex.center(place(p).x, place(p).y);
        return {p, d:(wx - cam.x) ** 2 + (wy - cam.y) ** 2};
    }).sort((a, b) => b.d - a.d).map(({p}) => p);
    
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
        turning.on = turning.bubbles = turning.glow = false;
        V.effectHits = []; // (see drawEffects)
        V.tokens = [];     // (see View.tokenAt)
        // The camera on the selected piece's side of the level bridges (see reframe), in its
        // map (see Game.getSelected); and on the piece, if it's following it (see follow)
        V.reframe();
        V.stepFollow();
        const gliding = V.stepGlides(now);
        const panning = V.stepPan(now),
            focusing = V.stepFocus(now);
        ctx.setTransform(V.dpr, 0, 0, V.dpr, 0, 0);
        crossings.clear();
        overlays.length = 0;
        drawBoard(now);
        drawWindows(now);
        drawCrossings();
        drawFood();
        drawSigns();
        drawOverlays();
        drawIndicators();
        // (The tooltip of the icon under the pointer, as drawn now: see GameView)
        V.effectTip?.();
        
        game.effects = game.effects.filter(f => now - f.t0 < (f.dur ?? FX_MS));
        if (game.effects.length || game.motions.length || panning || focusing || gliding) {
            V.again();
        } else if ((turning.on || turning.bubbles || turning.glow) && !turning.timer) {
            // (Turning teleporters, bubbles on running water or lights on the screen: drawn again,
            // but no oftener than their FRAME_MS)
            turning.timer = setTimeout(() => {
                turning.timer = null;
                V.again();
            }, turning.on ? TELEPORTER.FRAME_MS : turning.bubbles ? pkg.cfg.BUBBLES.FRAME_MS : pkg.cfg.GLOW.FRAME_MS);
        }
        
        // (What's copied from it, again: see View.rendered)
        for (const f of V.rendered) f(now);
        
        // Update HUD
        pkg.app?.update();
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
    
    /*  Draws the board as the camera sees it: its terrain, what's on it and its highlights
        (see RenderGL.js), then the golden path, links, pieces and effects. win: drawing the
        other side of a bridge (through) where it's seen through it, the window it's drawn
        in (see drawWindows, windowsNow): what's over the terrain there (that's drawn
        already), and the selected piece's range moved by the bridge's offset (shift), if
        it's in front of it (see drawRange). */
    const drawBoard = (now, win = null) => {
        const through = win?.b ?? null,
            shift = through?.move ?? [0, 0],
            {W , H}= V,
            s = cam.size,
            // Fog of war: sight is null when it's off. Enemies show only on cells in sight,
            // until the game is over, when they all show, to see what came for you.
            sight = game.cellsInSight(),
            inSight = (x, y) => !sight || sight.has(game.key(x, y)),
            // The map drawn: the current one, or through a bridge, its twin's (see
            // drawWindows)
            src = (through ? game.mapAt(through.twin.cells[0].x, through.twin.cells[0].y) : null) ?? game.gameMap;
        
        // Each piece's moves still to play (Game.motionFx), in order.
        game.motions = game.motions.filter(m => now < m.t0 + m.dur);
        const motionsOf = new Map(),
            places = new Map(),
            
            // Where a piece is drawn, {x, y, scale, seen, z}: along the first of its moves still
            // to play that's in sight at either end, eased, growing and shrinking for a jump,
            // and up over what's under it and down again (z: how high its foot is, see jumpZ),
            // or before that move starts, where it starts; with none, where it is (so a move
            // entirely out of sight isn't animated). seen: whether to draw it (an enemy
            // shows only in sight, or on its way into or out of it).
            placeOf = p => {
                let place = places.get(p.id);
                if (!place) {
                    const seenAt = (x, y) => p.owner === 'player' || game.over || inSight(x, y),
                        m = (motionsOf.get(p.id) ?? []).find(m => inSight(...(m.cross ?? m.from)) || inSight(...m.to));
                    if (!m) {
                        // (Not one you don't know is there: see Stealth.js)
                        place = {x:p.x, y:p.y, scale:1, seen:seenAt(p.x, p.y) && (game.over || !game.isLurking(p))};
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
                            e = m.steady ? t : t * t * (3 - 2 * t); // (sliding: see Slides.slideFx)
                        place = {
                            x:m.from[0] + (m.to[0] - m.from[0]) * e,
                            y:m.from[1] + (m.to[1] - m.from[1]) * e,
                            scale:m.jump ? 1 + ANIM.JUMP_GROW * Math.sin(Math.PI * t) : 1,
                            ...m.jump ? {z:jumpZ(p, m.from, m.to, e)} : {},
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
        // drawn with each cell (see RenderGL.build), and what's drawn over the board, after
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
            mode = sel ? V.mode : null;
        let selGroupIds = new Set(),
            ghost = null,
            linkTargets = new Set();
        
        if (mode?.id === 'jump') {
            // The cells the selected piece can jump to (over one, red if the jump would hurt:
            // down past a step, see Movement.jumpDamage), those it would vault to as places
            fillCell(sel.x, sel.y, '--sel-bg');
            for (const q of game.jumpTargets(sel)) {
                fillCell(q.x, q.y, !sameCell(V.hover, q) ? q.vault ? '--place' : '--move' :
                    game.jumpDamage(sel, q.x, q.y) > 0 ? '--harm-hover' : '--move-hover');
            }
            if (V.jumpAt(sel, V.hover, true)) ghost = [[sel.id, V.hover.x, V.hover.y]];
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
            // How far the selected piece's boons reach, if it leads any, and its leader's, if
            // it has one (see Boons.js)
            const group = game.group(sel), par = game.parent(sel);
            for (const p of [group.length > 1 ? sel : null, par?.mapId === sel.mapId ? par : null].filter(Boolean)) {
                later.push(() => strokeRegion(p, game.boonRange(p), '--range'));
            }
            
            // Fill the hex around selected (and descendant of selected) player pieces.
            selGroupIds = new Set(group.map(g => g.id));
            for (const g of group) {
                fillCell(g.x, g.y, sel.id === g.id ? '--sel-bg' : '--sel-tint');
            }
            
            let hoverHits = null, hoverMove = null;
            for (const m of game.legalMoves(sel)) {
                const isHover = sameCell(V.hover, m);
                fillCell(m.x, m.y, m.attack ? (isHover ? '--attack-hover' : '--attack') : (isHover ? '--move-hover' : '--move'));
                if (isHover && !m.attack) {
                    hoverMove = m;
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
            // Over a cell it can tumble or jump to (a click does): that, and its ghost there.
            const jump = !hoverMove && !hoverHits && (V.tumbleAt(sel, V.hover) ?? V.jumpAt(sel, V.hover));
            if (jump) {
                fillCell(jump.x, jump.y, '--move-hover');
                hoverMove = {moves:[[sel.id, jump.x, jump.y]]};
                ghost = hoverMove.moves;
            }
            // Where the hovered move lands: harm cells go red, heal cells bright green (a
            // feature, a door or a bridge, has no color of its own for it); a jump that would
            // hurt (see Movement.jumpDamage), red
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
        
        // The terrain, with what's on each cell and its marks, that seen through bridges too
        if (!win) {
            const {portal, portalFrom} = windowsNow(), tokens = [];
            for (const p of game.nearPieces()) {
                const place = placeOf(p), k = game.key(p.x, p.y), here = portalFrom.get(k);
                if (!place.seen || !here && (portal.has(k) || game.mapAt(p.x, p.y) !== game.gameMap)) continue;
                const [x, y] = place.cross ? [p.x, p.y] : [place.x, place.y],
                    token = standing(p, x, y, here ? here[0] - p.x : 0, here ? here[1] - p.y : 0, place.z);
                // (Going through a bridge, its light's there already, but no shadow)
                tokens.push(place.cross ? {...token, r:0} : token);
            }
            glMarks = pkg.glBoard.drawScene(now, windowsNow(), tokens);
        }
        for (const k of glMarks) V.marks.delete(k);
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
            // (Not to a leader on a map that isn't one of those here: see Game.nearPieces)
            here = new Set(game.nearPieces()),
            near = p => here.has(p) ? p : null,
            // Whether piece p, led by par, is near enough for its boons (1), not (0), or so far
            // that their link isn't drawn (-1)
            reach = (p, par) => {
                const past = game.cellDist(p, par) - game.boonRange(par);
                return past <= 0 ? 1 : past <= LINK_FAR ? 0 : -1;
            },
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
            const par = near(game.parent(p)),
                // (Not to or from one you don't know is there: see Stealth.js, lurking)
                inRange = par && !game.isLurking(p) && !game.isLurking(par) ? reach(p, par) : -1;
            if (inRange >= 0) {
                const a = placeOf(p),
                    b = placeFrom(p, par),
                    color = inRange ? '--enemy-link' : '--enemy-link-faint';
                if (a.seen || b.seen) {
                    drawLink(a, b, color, chain(p), a.seen ? (b.seen ? null : 'to') : 'from', linkEndOf(p), linkEndOf(par), !!inRange);
                    // (Across a bridge, from the other end too, through the bridge: each end's
                    // half shows where that end is drawn: see drawWindows)
                    if (b !== placeOf(par)) {
                        drawLink(placeFrom(par, p), placeOf(par), color, chain(p), null,
                            linkEndOf(p), linkEndOf(par), !!inRange);
                    }
                }
            }
        }
        for (const p of game.piecesOf('player')) {
            const par = near(game.parent(p)), inRange = par ? reach(p, par) : -1;
            if (inRange >= 0) {
                const color = (selGroupIds.has(p.id) && p.id !== game.selectedId ? '--sel-link' : '--link') + (inRange ? '' : '-faint'),
                    b = placeFrom(p, par);
                drawLink(placeOf(p), b, color, chain(p), null, linkEndOf(p), linkEndOf(par), !!inRange);
                if (b !== placeOf(par)) {
                    drawLink(placeFrom(par, p), placeOf(par), color, chain(p), null, linkEndOf(p), linkEndOf(par), !!inRange);
                }
            }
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
        // on, and between two cells, between: see bodyOf. Over everything, so a wall in front
        // doesn't hide them: sight says what's seen.)
        if (ghost) {
            for (const [id, x, y] of ghost) {
                const g = game.pieces.get(id), b = bodyOf(g, x, y);
                PIECE_TYPES[g.type].draw(ctx, b.x, b.y, b.s, g,
                    {foot:b.foot, ghost:true, hl:true, root:g.id === game.playerCoreId});
            }
        }
        
        // Pieces destroyed in an action that hasn't played yet (Game.damage), until it does.
        for (const f of game.effects) {
            const p = f.piece;
            if (p && now < f.t0 && !game.pieces.has(p.id) && inView(p.x, p.y) && (p.owner === 'player' || inSight(p.x, p.y))) {
                const b = bodyOf(p, p.x, p.y);
                PIECE_TYPES[p.type].draw(ctx, b.x, b.y, b.s, p, {foot:b.foot, root:p.id === game.playerCoreId});
            }
        }
        
        // Pieces, where placeOf says. (One going through a bridge, over everything after: see
        // drawCrossings.)
        for (const p of farFirst(game.nearPieces(), placeOf)) {
            const place = placeOf(p);
            if (place.cross) {
                if (!shift[0] && !shift[1]) crossings.set(p.id, {p, place, opts:{
                    selected: p.id === game.selectedId,
                    hl: selGroupIds.has(p.id),
                    root: p.id === game.playerCoreId,
                    linkTarget: linkTargets.has(p.id),
                    spent: p.owner === 'player' && !game.canMove(p)
                }});
                continue;
            }
            if (!inView(place.x, place.y) || !place.seen) continue;
            const body = bodyOf(p, place.x, place.y, undefined, place.z), {foot, s:ps} = body,
                sp = game.effects.find(f => f.spawn && f.x === p.x && f.y === p.y);
            let {x:sx, y:sy} = body, scale = place.scale;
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
                        dx = tx - sx - foot.dx, dy = ty - sy - foot.dy,
                        len = Math.hypot(dx, dy) || 1;
                    sx += dx / len * k; sy += dy / len * k;
                }
            }
            ctx.save();
            ctx.translate(sx, sy); ctx.scale(scale, scale);
            PIECE_TYPES[p.type].draw(ctx, 0, 0, ps, p, {
                foot,
                selected: p.id === game.selectedId,
                hl: selGroupIds.has(p.id),
                root: p.id === game.playerCoreId,
                linkTarget: linkTargets.has(p.id),
                spent: p.owner === 'player' && !game.canMove(p),
            });
            ctx.restore();
            // (For the pointer: see View.tokenAt)
            const r = ps * tokenRadius(p);
            V.tokens.push({p, through:through?.id ?? null, x:sx, y:sy, r, fx:sx + foot.dx, fy:sy + foot.dy, fr:r * foot.k, at:[place.x, place.y], z:place.z ?? V.pointZ(place.x, place.y)});
            
            const fl = flashAt.get(game.key(p.x, p.y));
            if (fl) {
                ctx.globalAlpha = fl * 0.7; ctx.fillStyle = css('--dmg');
                ctx.beginPath(); ctx.arc(sx, sy, r, 0, Math.PI * 2); ctx.fill();
                ctx.globalAlpha = 1;
            }
            // (Its bars and effect icons, which reach out of its cell, after what's drawn
            // through bridges, so that doesn't clip them: see drawOverlays)
            if (ps >= 22) overlays.push({p, sx, sy, s:ps, through:through?.id ?? null});
        }
        
        // What's in the air over them (Maynard, 12-23: see RenderGL.js, layPuffs)
        if (!win) pkg.glBoard.drawClouds(ctx);
        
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
                {x:sx, y:sy, s:ss} = bodyOf(sel, sel.x, sel.y),
                size = Math.max(12, ss * 0.28);
            ctx.font = `600 ${size}px ${pkg.theme.canvasFont}`;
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
        // or a cross, spinning if it spins, or a wave: arcs, one behind another, widening as
        // they go.
        for (const f of game.effects) {
            const m = f.missile,
                age = m ? (now - f.t0) / f.dur : -1;
            if (age < 0 || age >= 1 || !(inSight(f.x, f.y) || inSight(...m.from))) continue;
            // (From a hand's height, or so, to the middle of what it's at)
            const over = ([x, y], up) => worldToScreen(...pkg.hex.center(x, y), Math.min(cutZ(), V.pointZ(x, y) + up)),
                [ax, ay] = over(m.from, 1.2),
                [bx, by] = over([f.x, f.y], 0.6),
                spin = m.spin ? 2 * Math.PI * MISSILE.SPIN * age * f.dur / 1000 : 0;
            ctx.save();
            ctx.translate(ax + (bx - ax) * age, ay + (by - ay) * age);
            ctx.rotate(Math.atan2(by - ay, bx - ax) + spin);
            ctx.strokeStyle = ctx.fillStyle = m.color ?? css(f.color);
            ctx.lineWidth = Math.max(1, m.width * s);
            ctx.lineCap = 'round';
            ctx.beginPath();
            if (m.shape === 'dot') {
                ctx.arc(0, 0, Math.max(1.5, m.size * s), 0, Math.PI * 2);
                ctx.fill();
            } else if (m.shape === 'wave') {
                for (let i = 0; i < 3; i++) {
                    const r = m.size * s * (0.5 + age) * (1 - i * 0.25), back = -i * 0.22 * s;
                    ctx.moveTo(back + r * Math.cos(0.7) - r, -r * Math.sin(0.7));
                    ctx.arc(back - r, 0, r, -0.7, 0.7);
                }
                ctx.stroke();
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
        
        // A gust of wind (see Gusts.js), or the wind rising: streaks blowing over the ground
        // you can see, as fast as it's strong (till gases can show it: Maynard, 12-23)
        for (const f of game.effects) {
            const w = f.gust, age = w ? (now - f.t0) / f.dur : -1;
            if (age < 0 || age >= 1) continue;
            const [ox, oy] = pkg.hex.center(0, 0), [tx, ty] = pkg.hex.center(...pkg.hex.dirs[w.to]),
                ux = (tx - ox) / Math.hypot(tx - ox, ty - oy), uy = (ty - oy) / Math.hypot(tx - ox, ty - oy),
                [fx, fy] = pkg.hex.center(f.x, f.y), far = w.strong ? 14 : 5, length = w.strong ? 1.6 : 0.8;
            ctx.save();
            ctx.lineCap = 'round';
            ctx.strokeStyle = '#eef4f2';
            for (let i = 0; i < GUST_STREAKS; i++) {
                // (Each its own place, start and pace, from its number)
                const r = n => {
                        const v = Math.sin((i + 1) * n) * 43758.5453;
                        return v - Math.floor(v);
                    },
                    at = Math.min(1, Math.max(0, age * 1.5 - 0.5 * r(37.7))),
                    along = (at - 0.5) * far, x = fx + (r(12.9) - 0.5) * GUST_ACROSS + ux * along, y = fy + (r(78.2) - 0.5) * GUST_ACROSS + uy * along,
                    c = pkg.hex.cellAtWorld(x, y);
                if (at <= 0 || at >= 1 || !inSight(c.x, c.y) || game.isWall(c.x, c.y)) continue;
                const z = Math.min(cutZ(), V.pointZ(c.x, c.y) + 0.4 + r(5.3));
                ctx.globalAlpha = (w.strong ? 0.6 : 0.35) * Math.sin(Math.PI * at);
                ctx.lineWidth = Math.max(1, 0.035 * cam.size);
                ctx.beginPath();
                ctx.moveTo(...worldToScreen(x, y, z));
                ctx.lineTo(...worldToScreen(x - ux * length, y - uy * length, z));
                ctx.stroke();
            }
            ctx.restore();
        }
        
        // A crystal's burst (see Discharges.burstFixture): a ring over the ground, spreading
        // from it as far as it reaches, and what's inside it lit up, fading as it goes
        for (const f of game.effects) {
            const b = f.blast, age = b ? (now - f.t0) / f.dur : -1;
            if (age < 0 || age >= 1 || !inSight(f.x, f.y)) continue;
            const [cx, cy] = pkg.hex.center(f.x, f.y), z = Math.min(cutZ(), V.pointZ(f.x, f.y) + 0.3),
                r = b.radius * (1 - (1 - age) ** 3);
            ctx.save();
            ctx.beginPath();
            for (let i = 0; i <= 48; i++) {
                const a = i / 48 * Math.PI * 2, [sx, sy] = worldToScreen(cx + r * Math.cos(a), cy + r * Math.sin(a), z);
                if (i) {ctx.lineTo(sx, sy);} else {ctx.moveTo(sx, sy);}
            }
            ctx.fillStyle = ctx.strokeStyle = b.color;
            ctx.globalAlpha = 0.45 * (1 - age);
            ctx.fill();
            ctx.globalAlpha = 1 - age;
            ctx.lineWidth = Math.max(2, 0.14 * cam.size * (1 - age));
            ctx.stroke();
            ctx.restore();
        }
        
        // Floating text, death bursts and level up rings
        ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        for (const f of game.effects) {
            const age = (now - f.t0) / (f.dur ?? FX_MS);
            if (age < 0 || age >= 1 || !inSight(f.x, f.y)) continue;
            // (On the piece it follows, if it's still there, as it's drawn; else over the one
            // there, if there is one.)
            const follow = game.pieces.get(f.follow), p = follow ?? game.pieceAt(f.x, f.y),
                at = follow ? placeOf(follow) : f,
                {x:sx, y:sy, s} = p ? bodyOf(p, at.x, at.y, undefined, at.z) :
                    (([x, y]) => ({x, y, s:cam.size * V.pointScale(at.x, at.y)}))(cellCenter(at.x, at.y));
            if (f.text) {
                ctx.globalAlpha = 1 - age;
                ctx.fillStyle = css(f.color);
                ctx.font = `600 ${Math.max(12, s * 0.3)}px ${pkg.theme.canvasFont}`;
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
    
    // The keys of the cells whose marks the WebGL board drew (see RenderGL.js)
    let glMarks = new Set();
    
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
    
    /*  The pieces going through a bridge (see Animation.motionFx: cross), this frame: id ->
        {p, place (see placeOf: cross), opts (how it's drawn: see PIECE_TYPES)}, from the
        board as the camera sees it (see drawBoard). */
    const crossings = new Map();
    
    /*  Each piece going through a bridge, over the board and what's drawn through bridges
        (see drawWindows), so neither hides it: from where the cell it's leaving is drawn
        (through a bridge, if it's seen through one: V.portalFrom) to where the one it's
        going to is, eased. */
    const drawCrossings = () => {
        // (Its token at a cell: through a bridge, where that's seen, as high as it is)
        const shownAt = (p, [x, y]) => {
            const here = V.portalFrom?.get(game.key(x, y));
            return bodyOf(p, x, y, pkg.hex.center(...here ?? [x, y]));
        };
        for (const {p, place:{cross:{from, to, e}}, opts} of crossings.values()) {
            const a = shownAt(p, from), b = shownAt(p, to), mix = (v, w) => v + (w - v) * e,
                sx = mix(a.x, b.x), sy = mix(a.y, b.y), s = mix(a.s, b.s);
            PIECE_TYPES[p.type].draw(ctx, sx, sy, s, p,
                {...opts, foot:{dx:mix(a.foot.dx, b.foot.dx), dy:mix(a.foot.dy, b.foot.dy), k:mix(a.foot.k, b.foot.k)}});
            if (s >= 22) {
                drawAbout(p, sx, sy, s);
            }
        }
    };
    
    /*  The pieces' bars, effect icons and names, from each time the board was drawn this frame
        (see drawBoard): [{p, sx, sy (where it's drawn on the screen), through (the id of
        the bridge it was drawn through, or null)}]. */
    const overlays = [];
    
    /*  Each piece's bars, effect icons and name (see overlays), over the board and what's drawn
        through bridges (see drawWindows), so neither clips them: where the piece shows, as
        drawn on the board (not on a cell the other side of a bridge is drawn over) or
        through a bridge (on a cell drawn there). */
    const drawOverlays = () => {
        // (Only the tokens that show, for the pointer: see View.tokenAt)
        V.tokens = V.tokens.filter(({p, through}) => {
            const k = game.key(p.x, p.y);
            return through === null ? !V.portalCells?.has(k) : V.portalFrom?.has(k);
        });
        for (const {p, sx, sy, s, through} of overlays) {
            const k = game.key(p.x, p.y),
                shows = through === null ? !V.portalCells?.has(k) : V.portalFrom?.has(k);
            if (shows) {
                drawAbout(p, sx, sy, s);
            }
        }
    };
    
    /*  By an enemy that hasn't noticed your pieces (Maynard, 12-27: see Stealth.js), drawn
        at (sx, sy), s px a hex: a question mark, up to its right. */
    const drawUnaware = (sx, sy, s) => {
        const size = Math.max(11, s * 0.34), x = sx + s * 0.32, y = sy - s * 0.3;
        ctx.save();
        ctx.font = `700 ${size}px ${pkg.theme.canvasFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.lineJoin = 'round';
        ctx.lineWidth = 3;
        ctx.strokeStyle = css('--bg');
        ctx.strokeText('?', x, y);
        ctx.fillStyle = css('--unaware');
        ctx.fillText('?', x, y);
        ctx.restore();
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
            const color = pkg.renderKit.dataColor(s.color, '--ink'), [r, g, b] = pkg.renderKit.rgbaOf(color),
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
                ctx.font = `600 ${ARROW_DIST_FONT}px ${pkg.theme.canvasFont}`;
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