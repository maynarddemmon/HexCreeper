(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  What happens on the board (split out of Render.js, which goes by what's put in
        pkg.renderKit here): the game's effects as they play (Game.effects: see Animation.fx),
        what's in flight, gusts, bursts, and text, over the pieces. What's drawn on a piece as
        it's hit, or comes, is with the pieces (see RenderPieces.js). */
    const V = pkg.view,
        {game, cam, css, worldToScreen, cutZ, cellCenter} = V,
        {cfg:{PIECE_R, CORE_BORDER, RING_GAP, MISSILE}} = pkg,
        {rgbaOf, bodyOf} = pkg.renderKit,
        
        FX_MS = 650,                 // how long an effect plays, unless it says (its dur)
        LEVEL_UP_RINGS = 3,
        GUST_STREAKS = 90,           // a gust's streaks (see Gusts.js), and how far across what they blow over is, cells
        GUST_ACROSS = 34,
        
        // How far through effect f is at time now, 0 to 1 (less before it starts, more once it's over)
        ageOf = (f, now) => (now - f.t0) / (f.dur ?? FX_MS),
        
        // Where (x, y) in the world is on the screen, up meters over the ground on cell c
        overAt = (x, y, c, up) => worldToScreen(x, y, Math.min(cutZ(), V.pointZ(c.x, c.y) + up));
    
    /*  The effects that have one of these (key: what it's of, e.g. 'missile') and are playing at
        time now: [[effect, that, its age]]. */
    const playing = (key, now) => game.effects.filter(f => f[key]).map(f => [f, f[key], ageOf(f, now)])
        .filter(([, , age]) => age >= 0 && age < 1);
    
    /*  A level up, age (0 to 1) through, at (cx, cy): rings, one after another, from the
        piece's selection ring (core says whether it's your core's, which is bigger)
        out past its cell, easing out, thinning and fading from the level up color to
        white as they go. */
    const drawLevelUp = (cx, cy, s, age, core) => {
        const r0 = s * (PIECE_R + RING_GAP + (core ? CORE_BORDER : 0)),
            r1 = s * 1.3,
            from = rgbaOf(css('--level-up')).slice(0, 3);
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
    };
    
    /*  What's thrown or shot, in flight (see Animation.missileFx): from where it was
        thrown to where it lands, if either is in sight; a line along its flight, a dot
        or a cross, spinning if it spins, or a wave: arcs, one behind another, widening as
        they go. */
    const drawMissiles = ({now, inSight}) => {
        const s = cam.size;
        for (const [f, m, age] of playing('missile', now)) {
            if (!inSight(f.x, f.y) && !inSight(...m.from)) continue;
            // (From a hand's height, or so, to the middle of what it's at)
            const over = ([x, y], up) => overAt(...pkg.hex.center(x, y), {x, y}, up),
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
                ctx.moveTo(-r, 0);
                ctx.lineTo(r, 0);
                if (m.shape === 'cross') {
                    ctx.moveTo(0, -r);
                    ctx.lineTo(0, r);
                }
                ctx.stroke();
            }
            ctx.restore();
        }
    };
    
    /*  A gust of wind (see Gusts.js), or the wind rising: streaks blowing over the ground
        you can see, as fast as it's strong (till gases can show it: Maynard, 12-23). */
    const drawGusts = ({now, inSight}) => {
        for (const [f, w, age] of playing('gust', now)) {
            const [ox, oy] = pkg.hex.center(0, 0), [tx, ty] = pkg.hex.center(...pkg.hex.dirs[w.to]),
                far = Math.hypot(tx - ox, ty - oy), ux = (tx - ox) / far, uy = (ty - oy) / far,
                [fx, fy] = pkg.hex.center(f.x, f.y), blows = w.strong ? 14 : 5, length = w.strong ? 1.6 : 0.8;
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
                    along = (at - 0.5) * blows,
                    x = fx + (r(12.9) - 0.5) * GUST_ACROSS + ux * along,
                    y = fy + (r(78.2) - 0.5) * GUST_ACROSS + uy * along,
                    c = pkg.hex.cellAtWorld(x, y);
                if (at <= 0 || at >= 1 || !inSight(c.x, c.y) || game.isWall(c.x, c.y)) continue;
                const up = 0.4 + r(5.3);
                ctx.globalAlpha = (w.strong ? 0.6 : 0.35) * Math.sin(Math.PI * at);
                ctx.lineWidth = Math.max(1, 0.035 * cam.size);
                ctx.beginPath();
                ctx.moveTo(...overAt(x, y, c, up));
                ctx.lineTo(...overAt(x - ux * length, y - uy * length, c, up));
                ctx.stroke();
            }
            ctx.restore();
        }
    };
    
    /*  A crystal's burst (see Discharges.burstFixture): a ring over the ground, spreading
        from it as far as it reaches, and what's inside it lit up, fading as it goes. */
    const drawBlasts = ({now, inSight}) => {
        for (const [f, b, age] of playing('blast', now)) {
            if (!inSight(f.x, f.y)) continue;
            const [cx, cy] = pkg.hex.center(f.x, f.y), r = b.radius * (1 - (1 - age) ** 3);
            ctx.save();
            ctx.beginPath();
            for (let i = 0; i <= 48; i++) {
                const a = i / 48 * Math.PI * 2;
                ctx[i ? 'lineTo' : 'moveTo'](...overAt(cx + r * Math.cos(a), cy + r * Math.sin(a), f, 0.3));
            }
            ctx.fillStyle = ctx.strokeStyle = b.color;
            ctx.globalAlpha = 0.45 * (1 - age);
            ctx.fill();
            ctx.globalAlpha = 1 - age;
            ctx.lineWidth = Math.max(2, 0.14 * cam.size * (1 - age));
            ctx.stroke();
            ctx.restore();
        }
    };
    
    /*  Floating text, and what marks a cell or the piece on it: a cross as it vanishes, rays as
        it dies, rings as it goes up a level. */
    const drawFloats = ({now, inSight, placeOf}) => {
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (const f of game.effects) {
            const age = ageOf(f, now);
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
                const r = s * 0.22 * (1 + age);
                ctx.globalAlpha = 0.6 * (1 - age);
                ctx.strokeStyle = css(f.color);
                ctx.lineWidth = 2;
                ctx.beginPath();
                ctx.moveTo(sx - r, sy - r);
                ctx.lineTo(sx + r, sy + r);
                ctx.moveTo(sx + r, sy - r);
                ctx.lineTo(sx - r, sy + r);
                ctx.stroke();
            }
            if (f.levelUp) drawLevelUp(sx, sy, s, age, f.core);
            if (f.burst) {
                const r0 = s * (0.15 + age * 0.35), r1 = r0 + s * 0.12;
                ctx.globalAlpha = 1 - age;
                ctx.strokeStyle = css(f.color);
                ctx.lineWidth = 2;
                for (let i = 0; i < 8; i++) {
                    const a = i / 8 * Math.PI * 2;
                    ctx.beginPath();
                    ctx.moveTo(sx + Math.cos(a) * r0, sy + Math.sin(a) * r0);
                    ctx.lineTo(sx + Math.cos(a) * r1, sy + Math.sin(a) * r1);
                    ctx.stroke();
                }
            }
            ctx.globalAlpha = 1;
        }
    };
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {ageOf, drawMissiles, drawGusts, drawBlasts, drawFloats});
})(hc);
