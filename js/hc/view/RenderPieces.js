(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  The pieces on the board (split out of Render.js, which goes by what's put in
        pkg.renderKit here): their tokens, where each is as it moves, and what goes over and
        under one: its bars, its effects' icons, its name. */
    const {I18N:{get:i18n}} = myt,
        V = pkg.view,
        {game, cam, css, worldToScreen, scaleAt, cutZ, cellCenter, inView} = V,
        {cfg:{PIECE_R, CORE_BORDER, ANIM}, PIECE_TYPES, AP_UNIT, VITAL_UNIT, clamp} = pkg,
        {iconPath, rgbaOf} = pkg.renderKit,
        
        STAT_POINTS_ICON = 'circle-arrow-up', // over a piece of yours with stat points to spend
        UNARMED_ICON = 'hand-fist',           // and with no weapon in hand (see drawIcons)
        NAME_LEAST = 12,             // px: names over people (see drawName), least and most
        NAME_MOST = 18,
        ABOUT_LEAST = 22,            // px a hex: smaller than that, a piece has no bars, icons or name
        JUMP_OVER = 0.15,            // how far over what it vaults a piece is drawn (see jumpZ), meters
        FLASH_MS = 220,              // how long what's hit is lit up
        SPAWN_MS = 250,              // and how long what's just come takes to grow to its size
        
        // How big piece p's token is round, of a cell
        tokenRadius = p => PIECE_R + (p.id === game.playerCoreId ? CORE_BORDER : 0),
        
        // How far from the middle of piece p's cell its bars start (below it) and its status
        // effect icons end (above it). Your core is bigger, so they sit further out, clear
        // of its selection ring.
        barGap = (p, s) => s * (0.37 + (p.id === game.playerCoreId ? CORE_BORDER : 0)),
        
        // Words at (x, y), outlined so they show on anything
        outlined = (text, x, y, color) => {
            ctx.lineJoin = 'round';
            ctx.lineWidth = 3;
            ctx.strokeStyle = css('--bg');
            ctx.strokeText(text, x, y);
            ctx.fillStyle = css(color);
            ctx.fillText(text, x, y);
        };
    
    // ---- Tokens ----
    /*  Piece p's token (Maynard, 12-22: a cylinder as tall as the piece is) standing at cell
        (x, y) (fractional, on its way), where that is on the screen: {x, y, s (its top's
        middle, and a hex's size there), foot (its foot from that: {dx, dy, k (its size, of
        its top's)}, see PieceTypes.drawSide)}. [wx, wy], if given, is where in the world it's
        seen (through a bridge); z, how high up its foot is (meters), if not on what's there
        (jumping: see placing). None of it higher than where the board's cut off. */
    const bodyOf = (p, x, y, [wx, wy] = pkg.hex.center(x, y), z = V.pointZ(x, y)) => {
        const zt = Math.max(z, Math.min(cutZ(), z + game.heightOf(p))),
            [fx, fy] = worldToScreen(wx, wy, z), [tx, ty] = worldToScreen(wx, wy, zt);
        return {x:tx, y:ty, s:cam.size * scaleAt(zt), foot:{dx:fx - tx, dy:fy - ty, k:scaleAt(z) / scaleAt(zt)}};
    };
    
    /*  Piece p's token as the WebGL board has it (see RenderGL.js, for its shadow), standing
        at cell (x, y), its foot up meters high (see bodyOf), seen (dx, dy) cells from there
        (through a bridge): {x, y (world), z, h (meters), r, light (what it carries gives off:
        see Equipment.lightOf), map (the one it's in)}. */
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
    
    /*  Where pieces are drawn at time now, as a function of one: placeOf(p), {x, y (its cell,
        fractional on the way from one to another), scale, seen (whether to draw it: an enemy
        shows only in sight, or on its way into or out of it), z (how high its foot is, if not
        on what's there: see jumpZ), cross (going through a bridge, {from, to, e}: see
        drawCrossings)}. It's along the first of its moves still to play (Game.motions) that's in
        sight at either end (inSight(x, y)), eased, growing and shrinking for a jump, and up over
        what's under it and down again; before that move starts, where it starts; with none,
        where it is (so a move entirely out of sight isn't animated). */
    const placing = (now, inSight) => {
        const motionsOf = new Map(), places = new Map(),
            placeAt = p => {
                const seenAt = (x, y) => p.owner === 'player' || game.over || inSight(x, y),
                    m = motionsOf.get(p.id)?.find(m => inSight(...(m.cross ?? m.from)) || inSight(...m.to));
                // (Not one you don't know is there: see Stealth.js)
                if (!m) return {x:p.x, y:p.y, scale:1, seen:seenAt(p.x, p.y) && (game.over || !game.isLurking(p))};
                const t = clamp((now - m.t0) / m.dur, 0, 1),
                    e = m.steady ? t : t * t * (3 - 2 * t); // (sliding: see Slides.slideFx)
                // (Through a bridge: drawn over everything, from where its cell is drawn to where
                // the next is)
                if (m.cross) return {x:m.to[0], y:m.to[1], scale:1, seen:true, cross:{from:m.cross, to:m.to, e}};
                if (now < m.t0) return {x:m.from[0], y:m.from[1], scale:1, seen:seenAt(...m.from)};
                return {
                    x:m.from[0] + (m.to[0] - m.from[0]) * e,
                    y:m.from[1] + (m.to[1] - m.from[1]) * e,
                    scale:m.jump ? 1 + ANIM.JUMP_GROW * Math.sin(Math.PI * t) : 1,
                    ...m.jump ? {z:jumpZ(p, m.from, m.to, e)} : {},
                    seen:true
                };
            };
        // (In order)
        for (const m of game.motions) {
            if (!motionsOf.has(m.id)) motionsOf.set(m.id, []);
            motionsOf.get(m.id).push(m);
        }
        return p => {
            let place = places.get(p.id);
            if (!place) places.set(p.id, place = placeAt(p));
            return place;
        };
    };
    
    // Pieces (by place(p), {x, y}), those furthest from the middle of the view first: a token
    // leans out from there, over what's behind it
    const farFirst = (pieces, place) => pieces.map(p => {
        const [wx, wy] = pkg.hex.center(place(p).x, place(p).y);
        return {p, d:(wx - cam.x) ** 2 + (wy - cam.y) ** 2};
    }).sort((a, b) => b.d - a.d).map(({p}) => p);
    
    // ---- Over and under them ----
    /*  The HP bar (red), as long as the piece's max HP or its base max, if that's more:
        what critical wounds have taken off that at its right end, in a dimmer red
        (Maynard, 12-27). Under it, a thinner one for the piece's action points (white, and
        light gray for the part of a point past its whole ones), out of its pool, with a
        tick at each whole point. */
    const drawBars = (p, cx, cy, s) => {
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
                // (As the info panel's: see InfoPanel.js, HudBar, 35% of the bar's color over
                // its track's)
                const from = w * clamp(effectiveMax / whole, 0, 1),
                    track = rgbaOf(css('--grid')), color = rgbaOf(css('--hp-bar'));
                ctx.fillStyle = `rgb(${[0, 1, 2].map(i => Math.round(track[i] + (color[i] - track[i]) * 0.35)).join()})`;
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
    };
    
    /*  Above the piece, as far out as its bars are below it: first, if it's yours and has stat
        points to spend or a skill to favor (see Skills.hasChoices) its sheet hasn't shown it yet
        (Maynard, 12-20: see Skills.hasUnseenChoices), an arrow up (in the level up color), then
        an icon for its status effects but muted and hidden ones (see Effects.js; one whose icon
        hasn't loaded yet is skipped): one for those with the same icon (the cooldowns'
        hourglass, say), in the order the first of them comes, then, if it's yours and has no
        weapon in hand, a fist (UNARMED_ICON: Maynard, 12-12, so a weapon dropped doesn't go
        unnoticed), left to right from the left side of its hex (half a cell from its middle).
        Where each icon is goes in V.effectHits, with what to say of it (of each effect it
        stands for, a line: see GameView's tooltip). Returns how high up they reach. */
    const drawIcons = (p, cx, cy, s) => {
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
    };
    
    /*  Over piece p, if it's somebody you've talked with, their name (Maynard, 12-30: "so
        it's clear who's who"; see Talks.metName), its foot at y. Not over the selected
        piece in attack mode: what it's attacking with is there. */
    const drawName = (p, cx, y, s) => {
        const name = V.mode?.id === 'attack' && p.id === game.selectedId ? null : game.metName(p);
        if (!name) return;
        ctx.save();
        ctx.font = `600 ${clamp(s * 0.24, NAME_LEAST, NAME_MOST)}px ${pkg.theme.canvasFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        outlined(name, cx, y - 1, '--person-dark');
        ctx.restore();
    };
    
    /*  By an enemy that hasn't noticed your pieces (Maynard, 12-27: see Stealth.js), drawn
        at (sx, sy), s px a hex: a question mark, up to its right. */
    const drawUnaware = (sx, sy, s) => {
        ctx.save();
        ctx.font = `700 ${Math.max(11, s * 0.34)}px ${pkg.theme.canvasFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        outlined('?', sx + s * 0.32, sy - s * 0.3, '--unaware');
        ctx.restore();
    };
    
    /*  What goes over and under piece p's token, drawn at (cx, cy), s px a hex: its bars,
        its effect icons, its name, and the mark of one that hasn't noticed your pieces. */
    const drawAbout = (p, cx, cy, s) => {
        drawBars(p, cx, cy, s);
        drawName(p, cx, drawIcons(p, cx, cy, s), s);
        if (game.isUnaware(p)) drawUnaware(cx, cy, s);
    };
    
    // ---- Drawing them (board: see Render.js, drawBoard) ----
    /*  The pieces going through a bridge (see Animation.motionFx: cross), this frame: id ->
        {p, place (see placing: cross), opts (how it's drawn: see PIECE_TYPES)}, from the
        board as the camera sees it. */
    const crossings = new Map();
    
    /*  The pieces' bars, effect icons and names, from each time the board was drawn this
        frame: [{p, sx, sy (where it's drawn on the screen), s, through (the id of the bridge
        it was drawn through, or null)}]. */
    const overlays = [];
    
    /*  Starts a frame, with none of them drawn yet. */
    const clearPieces = () => {
        crossings.clear();
        overlays.length = 0;
        V.effectHits = []; // (see drawIcons)
        V.tokens = [];     // (see View.tokenAt)
    };
    
    /*  Ghosts of a group move, [[id, x, y], ...], each piece where it would be.
        (Pieces, ghosts and what's drawn on them are as big as a hex is on the top they're
        on, and between two cells, between: see bodyOf. Over everything, so a wall in front
        doesn't hide them: sight says what's seen.) */
    const drawGhosts = ({ghost}) => {
        for (const [id, x, y] of ghost ?? []) {
            const g = game.pieces.get(id), b = bodyOf(g, x, y);
            PIECE_TYPES[g.type].draw(ctx, b.x, b.y, b.s, g, {foot:b.foot, ghost:true, hl:true, root:g.id === game.playerCoreId});
        }
    };
    
    /*  Pieces destroyed in an action that hasn't played yet (Game.damage), until it does. */
    const drawGone = ({now, inSight}) => {
        for (const {piece:p, t0} of game.effects) {
            if (p && now < t0 && !game.pieces.has(p.id) && inView(p.x, p.y) && (p.owner === 'player' || inSight(p.x, p.y))) {
                const b = bodyOf(p, p.x, p.y);
                PIECE_TYPES[p.type].draw(ctx, b.x, b.y, b.s, p, {foot:b.foot, root:p.id === game.playerCoreId});
            }
        }
    };
    
    /*  How far piece p's token, body (see bodyOf), is from where it stands as it strikes at
        something, [dx, dy] px: toward it, and back. */
    const bumpOf = (p, {x, y, s, foot}, now) => {
        let dx = 0, dy = 0;
        for (const f of game.effects) {
            if (!f.bump || f.bump.from !== p) continue;
            const age = (now - f.t0) / pkg.animMs(ANIM.BUMP_MS);
            if (age < 0 || age >= 1) continue;
            // (Toward its target as seen from where it struck: through a bridge, where the
            // target is from its side, not where it is over there, see Animation.fx)
            const to = f.bump.to ?? f, [tx, ty] = cellCenter(to.x, to.y),
                ux = tx - (x + dx) - foot.dx, uy = ty - (y + dy) - foot.dy, k = Math.sin(age * Math.PI) * 0.28 * s / (Math.hypot(ux, uy) || 1);
            dx += ux * k;
            dy += uy * k;
        }
        return [dx, dy];
    };
    
    /*  The pieces, where placeOf says: those of the selected one's group (group, their ids) lit,
        those it could be linked to or swapped with (targets, theirs) ringed. (One going through
        a bridge, over everything after: see drawCrossings.) */
    const drawPieces = ({now, through, shift, placeOf, group, targets}) => {
        const flashes = new Map(), // (the key of a cell where something's hit -> how lit up, 0 to 1)
            optsOf = p => ({
                selected: p.id === game.selectedId,
                hl: group.has(p.id),
                root: p.id === game.playerCoreId,
                linkTarget: targets.has(p.id),
                spent: p.owner === 'player' && !game.canMove(p)
            });
        for (const f of game.effects) {
            const age = now - f.t0;
            if (f.flash && age >= 0 && age < FLASH_MS) flashes.set(game.key(f.x, f.y), 1 - age / FLASH_MS);
        }
        for (const p of farFirst(game.nearPieces(), placeOf)) {
            const place = placeOf(p);
            if (place.cross) {
                if (!shift[0] && !shift[1]) crossings.set(p.id, {p, place, opts:optsOf(p)});
                continue;
            }
            if (!inView(place.x, place.y) || !place.seen) continue;
            const body = bodyOf(p, place.x, place.y, undefined, place.z), {foot, s} = body,
                [dx, dy] = bumpOf(p, body, now), sx = body.x + dx, sy = body.y + dy,
                come = game.effects.find(f => f.spawn && f.x === p.x && f.y === p.y),
                scale = place.scale * (come ? 0.3 + 0.7 * clamp((now - come.t0) / SPAWN_MS, 0, 1) : 1);
            ctx.save();
            ctx.translate(sx, sy);
            ctx.scale(scale, scale);
            PIECE_TYPES[p.type].draw(ctx, 0, 0, s, p, {foot, ...optsOf(p)});
            ctx.restore();
            // (For the pointer: see View.tokenAt)
            const r = s * tokenRadius(p);
            V.tokens.push({
                p, through:through?.id ?? null, x:sx, y:sy, r, fx:sx + foot.dx, fy:sy + foot.dy, fr:r * foot.k,
                at:[place.x, place.y], z:place.z ?? V.pointZ(place.x, place.y)
            });
            const flash = flashes.get(game.key(p.x, p.y));
            if (flash) {
                ctx.globalAlpha = flash * 0.7;
                ctx.fillStyle = css('--dmg');
                ctx.beginPath();
                ctx.arc(sx, sy, r, 0, Math.PI * 2);
                ctx.fill();
                ctx.globalAlpha = 1;
            }
            // (Its bars and effect icons, which reach out of its cell, after what's drawn
            // through bridges, so that doesn't clip them: see drawOverlays)
            if (s >= ABOUT_LEAST) overlays.push({p, sx, sy, s, through:through?.id ?? null});
        }
    };
    
    /*  In attack mode, above the selected piece, sel (over its effect icons): what it's
        attacking with, shooting or throwing. */
    const drawWielded = ({sel}) => {
        if (V.mode?.id !== 'attack' || sel?.owner !== 'player') return;
        const throwing = V.throwing(),
            weapon = game.equippedIn(sel, 'weapon'),
            shooting = !throwing && game.rangeBands(sel)?.kind === 'ranged',
            // (What it shoots, not with what, if there's a choice: see Attacks.otherAmmo)
            ammo = shooting ? game.otherAmmo(sel)?.now : null,
            text = ammo ? i18n('mode-shooting', game.itemKind(ammo).plural) : throwing ? i18n('mode-throwing', game.itemName(throwing)) :
                weapon && !game.isUnusable(sel, weapon) ?
                    i18n(shooting ? 'mode-shooting' : 'mode-attacking-with', game.itemName(weapon)) :
                    i18n('mode-attacking'),
            {x, y, s} = bodyOf(sel, sel.x, sel.y);
        ctx.font = `600 ${Math.max(12, s * 0.28)}px ${pkg.theme.canvasFont}`;
        ctx.textAlign = 'center';
        ctx.textBaseline = 'bottom';
        outlined(text, x, y - barGap(sel, s) - Math.max(8, s * 0.2) - 4, '--attack-label');
    };
    
    /*  Each piece going through a bridge, over the board and what's drawn through bridges
        (see Render.js, drawWindows), so neither hides it: from where the cell it's leaving is
        drawn (through a bridge, if it's seen through one: V.portalFrom) to where the one it's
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
            if (s >= ABOUT_LEAST) drawAbout(p, sx, sy, s);
        }
    };
    
    /*  Each piece's bars, effect icons and name (see overlays), over the board and what's drawn
        through bridges (see Render.js, drawWindows), so neither clips them: where the piece
        shows, as drawn on the board (not on a cell the other side of a bridge is drawn over)
        or through a bridge (on a cell drawn there). */
    const drawOverlays = () => {
        const shows = ({p, through}) => {
            const k = game.key(p.x, p.y);
            return through === null ? !V.portalCells?.has(k) : V.portalFrom?.has(k);
        };
        // (Only the tokens that show, for the pointer: see View.tokenAt)
        V.tokens = V.tokens.filter(shows);
        for (const o of overlays) if (shows(o)) drawAbout(o.p, o.sx, o.sy, o.s);
    };
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {
        bodyOf, standing, placing, farFirst, clearPieces, drawGhosts, drawGone, drawPieces, drawWielded, drawCrossings, drawOverlays
    });
})(hc);
