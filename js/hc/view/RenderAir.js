(pkg => {
    'use strict';
    
    /*  What moves by itself on the board: bubbles, and what's in the air, clouds, fire and winds
        (split out of RenderGL.js, which draws it, and goes by what's put in pkg.renderKit here).
        Each is worked out every time it's drawn, from the scene (see RenderGL.js, build: its
        flows, boils, clouds and winds) and the time, so nothing of it is kept. */
    const V = pkg.view,
        {game, cam, cutZ} = V,
        {cfg:{ANIM}, clamp} = pkg,
        {HEX_RADIUS, DAYLIGHT, dataColor, rgbaOf, rgb, lightOf, turning} = pkg.renderKit,
        {TILE_SPAN} = pkg.renderShaders,
        
        // Bubbles on running water (see layBubbles): SIZE, how big one is at its biggest,
        // across (world units: a cell is one across; none drawn where that's less than a
        // pixel); LIFE, how long one lasts (s, give or take a quarter), and DRIFT, how far it
        // drifts in that at the most (a share of a cell: faster, it lasts less); SLOWEST, the
        // slowest it drifts (cells a second: slower, none, as in a pool); SPREAD, how far from
        // the middle of its cell, at the most, the middle of its drift is; COUNT, how many
        // there are on a cell, and MORE, with at least MORE_MM a turn running through it;
        // LEAST, the least running through a cell that has them (mm a turn); TINT, how much
        // of the liquid's color they are (the rest white), and ALPHA, how strong at their
        // biggest
        BUBBLE = {
            SIZE:0.06, LIFE:2, DRIFT:0.5, SLOWEST:0.03, SPREAD:0.18, COUNT:2, MORE:3, MORE_MM:1, LEAST:0.05, TINT:0.35, ALPHA:0.8
        },
        // Bubbles swelling and popping on what bubbles (see layBoils; Maynard, 12-30: a slime
        // puddle), COUNT of them on it at the most, each in its turn: SIZE, how big one gets,
        // across (world units), LESS, how much smaller some are; LIFE, how long from one to the
        // next in its place (s, give or take a quarter), of which it swells for SWELLS of it,
        // pops, a ring going out to WIDER its size, for POPS, and is gone for the rest; REACH,
        // how far out toward the edge they are; TINT, how much of its color (its glow's, if it
        // glows) they are (the rest white); LIT, how bright they are at the least, in the dark
        // (what bubbles glows); ALPHA, how strong. AS, what a point's tile is to say it's one of
        // these (see DOT_FS)
        BOIL = {
            COUNT:6, SIZE:0.2, LESS:0.55, LIFE:2.8, SWELLS:0.68, POPS:0.12, WIDER:1.45, REACH:0.85, TINT:0.6, LIT:0.9,
            ALPHA:0.9, AS:-2
        },
        /*  What's in the air over a cell (see layPuffs; Maynard, 12-23), drawn as PUFFS soft
            round puffs of it: SIZE, how big each is (m across), and MORE, how much bigger
            some are; SPREAD, how far from the cell's middle they are; LOW and HIGH, how far
            up over its ground; OVER, from how far up they're over the pieces there, in place
            of under them; DRIFT, how far each wanders, and PACE, how fast; DENSE, how much of
            the ground, and OVERS, of the pieces, the thickest hides; TURN_MS, how long it
            takes to come to what a turn's made of it. */
        PUFF = {
            PUFFS:5, SIZE:1.45, MORE:0.4, SPREAD:0.42, LOW:0.2, HIGH:1.7, OVER:1, DRIFT:0.14, PACE:0.35, DENSE:0.88,
            OVERS:0.5, TURN_MS:450
        },
        PUFF_FLOATS = 10, // (of a puff, as the shaders have it: see put)
        // Fire (see layPuffs; Maynard, 12-23), drawn as FLAMES small puffs of it a cell, as PUFF
        // has them, leaping JUMP m up and down PACE times a second or so, swaying SWAY m and
        // swelling by PULSE of its size as it does (all of it slower and less than it was, its
        // ragged edge's CHURN too, in RenderShaders.js: Maynard, 12-23); AS, what a puff's light
        // is to say it's a flame, and gives its own; LEAST, the least there is of it to be seen, %
        FLAME = {
            FLAMES:9, SIZE:0.5, MORE:0.35, SPREAD:0.4, LOW:0.1, HIGH:1.1, OVER:0.75, JUMP:0.07, PACE:0.6, SWAY:0.03,
            PULSE:0.07, AS:2, LEAST:6, LIGHT:5
        },
        // Winds (see layPuffs, Winds.js; Maynard, 12-23): a steady one's STREAKS a cell, each LONG
        // cells long, crossing it PACE times a second or so, LOW to HIGH m over it, as strong as
        // DENSE; an updraft's RINGS, each rising from DEEP m under where it holds you to OVER m
        // above, RISE times a second or so, growing as it goes, as strong as BRIGHT; one dying
        // down, or still, DYING or STILL of that; and its hex, as strong as HEX, or with a mark
        // on it (a step you could take), MARKED, in the mark's color. A wind that carries you
        // off (a teleporter's look: see Teleporters.js), SHAFT rings, from the ground to
        // SHAFT_TO m up, SHAFT_WIDE across at the foot and the top, going UP or DOWN, in those
        // colors. AS, what a puff's light is to say it's a streak, a ring, or a hex
        WIND = {
            STREAKS:2, LONG:1.15, PACE:0.55, LOW:0.15, HIGH:1.1, DENSE:0.42, COLOR:[0.9, 0.95, 0.97],
            RINGS:4, BRIGHT:0.36, DEEP:2.5, OVER:0.5, RISE:0.32, DYING:0.5, STILL:0.12, HEX:0.12, MARKED:0.5,
            SHAFT:6, SHAFT_TO:3.4, SHAFT_WIDE:[0.95, 0.6], SHAFT_PACE:0.28, SHAFT_BRIGHT:0.36,
            UP:[0.72, 0.95, 0.78], DOWN:[0.62, 0.74, 1], AS_STREAK:3, AS_RING:4, AS_HEX:5
        };
    
    // ---- Bubbles ----
    // A number from 0 to 1, always the same for a, b and c (whole numbers): a bubble's
    const chanceOf = (a, b, c) => {
        let n = Math.imul(a ^ 0x9E3779B9, 0x85EBCA6B) ^ Math.imul(b + 0x632BE5AB, 0xC2B2AE35) ^ Math.imul(c, 0x27D4EB2F);
        n = Math.imul(n ^ (n >>> 15), 0x2C1B3C6D);
        n = Math.imul(n ^ (n >>> 12), 0x297A2D39);
        return ((n ^ (n >>> 15)) >>> 0) / 4294967296;
    };
    
    /*  Bubbles drifting on running water in the scene, at time now (ms), as points (dots: see
        RenderGL.js, Points), on tiles of an atlas so many px across, the way what runs
        through its cell goes (current: [x, y], mm a turn: see World.currents), as fast as the
        current runs, as many cells a second as it does a turn (see Swimming.currentSpeed:
        what a current can push at most). Each grows and fades in, drifts, then shrinks and
        fades out, its drift somewhere about the cell's middle, somewhere else each time
        round. Where it is and how big is all of the time and the cell, so nothing's kept.
        Pale in the liquid's color, and only where the liquid is (see DOT_FS). */
    const layBubbles = (dots, scene, atlas, now) => {
        if (BUBBLE.SIZE * cam.size < 1) return;
        for (const {k, map, spill, current:[vx, vy], cx, cy, z, tile} of scene.flows ?? []) {
            const flux = Math.hypot(vx, vy);
            if (flux < BUBBLE.LEAST || z > cutZ()) continue;
            const speed = game.currentSpeed(flux, spill.depth * 1000, map);
            if (speed < BUBBLE.SLOWEST) continue;
            const lit = pkg.items.get(spill.main)?.glow ? DAYLIGHT : lightOf(map),
                [r, g, b] = rgbaOf(spill.color).slice(0, 3).map((n, i) => (255 + (n - 255) * BUBBLE.TINT) * lit[i]),
                cell = pkg.hashString(String(k)) >>> 0;
            for (let i = 0, n = flux >= BUBBLE.MORE_MM ? BUBBLE.MORE : BUBBLE.COUNT; i < n; i++) {
                const life = Math.min(BUBBLE.LIFE, BUBBLE.DRIFT / speed) * (0.75 + 0.5 * chanceOf(cell, i, 1)),
                    p = now / 1000 / life + chanceOf(cell, i, 2), round = Math.floor(p), phase = p - round,
                    a = 2 * Math.PI * chanceOf(cell, i, 3 + 2 * round),
                    d = BUBBLE.SPREAD * Math.sqrt(chanceOf(cell, i, 4 + 2 * round)),
                    along = speed * life * (phase - 0.5), swell = Math.sin(Math.PI * phase),
                    bx = d * Math.cos(a) + vx / flux * along, by = d * Math.sin(a) + vy / flux * along,
                    o = dots.next(), f = o / 4, {bytes, f:fs} = dots;
                fs[f] = cx + bx;
                fs[f + 1] = cy + by;
                fs[f + 5] = tile ? tile[0] + (bx / TILE_SPAN + 0.5) * scene.tilePx / atlas : -1;
                fs[f + 6] = tile ? tile[1] + (by / TILE_SPAN + 0.5) * scene.tilePx / atlas : -1;
                fs[f + 2] = z + 0.01;
                fs[f + 3] = BUBBLE.SIZE * swell;
                bytes[o + 16] = r;
                bytes[o + 17] = g;
                bytes[o + 18] = b;
                bytes[o + 19] = 255 * BUBBLE.ALPHA * swell;
                turning.bubbles = true;
            }
        }
    };
    
    /*  Bubbles on what bubbles (see BOIL), at time now (ms), as points, after those on running
        water: each swells where it is, fast and then slower, stands, and pops, a ring going out
        from it; then another comes up somewhere else on it. All of it by the time and the cell,
        so nothing's kept. */
    const layBoils = (dots, scene, now) => {
        if (BOIL.SIZE * cam.size < 2) return;
        for (const {k, map, color, foot, cx, cy, z} of scene.boils ?? []) {
            if (z > cutZ()) continue;
            const lit = lightOf(map), cell = pkg.hashString(String(k)) >>> 0,
                rgb255 = rgbaOf(color).slice(0, 3).map((n, i) => (255 + (n - 255) * BOIL.TINT) * Math.max(BOIL.LIT, lit[i]));
            turning.bubbles = true;
            for (let i = 0; i < BOIL.COUNT; i++) {
                const p = now / 1000 / (BOIL.LIFE * (0.75 + 0.5 * chanceOf(cell, i, 1))) + chanceOf(cell, i, 2),
                    round = Math.floor(p), phase = p - round, pop = (phase - BOIL.SWELLS) / BOIL.POPS;
                if (pop >= 1) continue;
                const big = BOIL.SIZE * (1 - BOIL.LESS * chanceOf(cell, i, 3 + 3 * round)),
                    size = big * (pop > 0 ? 1 + (BOIL.WIDER - 1) * pop : Math.sqrt(Math.min(1, phase / BOIL.SWELLS))),
                    [fx, fy] = foot[Math.floor(foot.length * chanceOf(cell, i, 4 + 3 * round))],
                    // (All of it on it, as big as it gets)
                    d = Math.max(0, BOIL.REACH - big / 2 / Math.hypot(fx, fy)) * Math.sqrt(chanceOf(cell, i, 5 + 3 * round)),
                    o = dots.next(), f = o / 4, {bytes, f:fs} = dots;
                fs[f] = cx + fx * d;
                fs[f + 1] = cy + fy * d;
                fs[f + 2] = z;
                fs[f + 3] = size;
                fs[f + 5] = BOIL.AS;
                fs[f + 6] = Math.max(0, pop);
                rgb255.forEach((v, j) => {bytes[o + 16 + j] = v;});
                bytes[o + 19] = 255 * BOIL.ALPHA;
            }
        }
    };
    
    // ---- What's in the air ----
    /*  What cloud parts ({gas id:%}: see Gases.js) looks like: {hides (how much of what's behind
        it, 0 to 1), color (each gas's by how much of that's its), fire (if there's any to be
        seen in it: {hot (0 to 1: see Fires.js), color}, else null)}. */
    const cloudOf = parts => {
        const list = Object.entries(parts).map(([id, n]) => [pkg.gases.get(id), n]).filter(([gas]) => !!gas),
            of = list.filter(([gas]) => !gas.flame), fire = list.find(([gas]) => gas.flame),
            colorOf = gas => rgb(dataColor(gas.color, '--solid')).slice(0, 3),
            all = of.reduce((n, [gas, v]) => n + gas.murk * v, 0) || 1,
            color = [0, 0, 0];
        for (const [gas, n] of of) colorOf(gas).forEach((v, i) => {color[i] += v * gas.murk * n / all;});
        return {
            hides:1 - of.reduce((n, [gas, v]) => n * (1 - game.murkOf(gas, v)), 1), color,
            fire:fire && fire[1] >= FLAME.LEAST ? {hot:Math.min(1, fire[1] / 100), color:colorOf(fire[0])} : null
        };
    };
    
    // A number from 0 to 1, always the same for n: a puff's, or a streak's
    const shareOf = n => {
        const v = Math.sin(n) * 43758.5453;
        return v - Math.floor(v);
    };
    
    /*  Adds a puff to air (see layPuffs), over the pieces (high) or under them: (dx, dy, dz) from
        what it's of (of, {x, y, z}), size across, in color ([r, g, b], 0 to 1), so strong (0 to 1),
        with a number of its own (for its edge; or how far round a streak's turned), and its light,
        or what it is (AS). */
    const put = ({x, y, under, over}, high, of, dx, dy, dz, size, color, strong, own, light) => {
        (high ? over : under).push(of.x - x + dx, of.y - y + dy, of.z + dz, size, ...color, strong, own, light);
    };
    
    /*  A cell's cloud, c, hiding so much (0 to 1): soft puffs of it, stirring (see PUFF). */
    const layCloud = (air, c, hides) => {
        if (hides < 0.01) return;
        for (let i = 0; i < PUFF.PUFFS; i++) {
            const s = c.seed * 7.13 + i * 2.399, one = shareOf(s * 12.9898),
                r = PUFF.SPREAD * Math.sqrt((i + 0.5) / PUFF.PUFFS),
                h = PUFF.LOW + (PUFF.HIGH - PUFF.LOW) * (((i * 2) % PUFF.PUFFS + 0.5) / PUFF.PUFFS), high = h >= PUFF.OVER;
            put(
                air, high, c,
                r * Math.cos(s) + PUFF.DRIFT * Math.sin(air.t * PUFF.PACE * (0.7 + one) + s),
                r * Math.sin(s) + PUFF.DRIFT * Math.cos(air.t * PUFF.PACE * (1.3 - one) + 2 * s),
                h, PUFF.SIZE + PUFF.MORE * one, c.color,
                // (How many lie over any one place hide as much as they should)
                1 - (1 - (high ? PUFF.OVERS : PUFF.DENSE) * hides) ** 0.42, one, c.light
            );
        }
    };
    
    /*  A cell's fire (c.fire: see cloudOf), so hot (0 to 1): flames, leaping and swaying, more of
        them and bigger the hotter (see FLAME). */
    const layFire = (air, c, hot) => {
        if (hot < 0.02) return;
        const many = Math.max(2, Math.round(FLAME.FLAMES * Math.min(1, 0.1 + hot)));
        for (let i = 0; i < many; i++) {
            const s = c.seed * 5.71 + i * 2.399, one = shareOf(s * 78.233),
                beat = 2 * Math.PI * (air.t * FLAME.PACE * (0.7 + 0.6 * one) + one),
                r = FLAME.SPREAD * Math.sqrt((i + 0.5) / many) * Math.min(1, 0.4 + hot),
                h = FLAME.LOW + (FLAME.HIGH * hot - FLAME.LOW) * ((i * 4) % many + 0.5) / many + FLAME.JUMP * Math.sin(beat),
                high = h >= FLAME.OVER;
            put(
                air, high, c,
                r * Math.cos(s) + FLAME.SWAY * Math.sin(1.7 * beat), r * Math.sin(s) + FLAME.SWAY * Math.cos(1.3 * beat),
                Math.max(0.05, h), (FLAME.SIZE + FLAME.MORE * one) * (0.4 + 0.85 * Math.sqrt(hot)) * (1 + FLAME.PULSE * Math.sin(beat)),
                c.fire.color, high ? 0.55 : 0.9, one, FLAME.AS
            );
        }
    };
    
    // (Winds: see WIND. Half as strong out of sight)
    const faint = w => w.dim ? 0.5 : 1;
    
    /*  A steady wind's streaks, crossing its cell the way it blows. */
    const layStreaks = (air, w) => {
        const rnd = n => shareOf(w.seed * 5.71 + n * 78.233);
        for (let i = 0; i < WIND.STREAKS; i++) {
            const at = (air.t * WIND.PACE * (0.8 + 0.5 * rnd(i + 1)) + rnd(i + 11)) % 1, along = at - 0.5, side = 0.85 * (rnd(i + 21) - 0.5),
                h = WIND.LOW + (WIND.HIGH - WIND.LOW) * rnd(i + 31);
            put(
                air, h >= PUFF.OVER, w, along * w.ux - side * w.uy, along * w.uy + side * w.ux, h, WIND.LONG, WIND.COLOR,
                WIND.DENSE * faint(w) * Math.sin(Math.PI * at), Math.atan2(w.uy, w.ux), WIND.AS_STREAK
            );
        }
    };
    
    /*  An updraft's hex, in its mark's color if it has one, and the rings rising through it. */
    const layRings = (air, w) => {
        const marked = w.mark[3] > 0, from = shareOf(w.seed * 5.71 + 78.233);
        put(
            air, false, w, 0, 0, 0, 2 * HEX_RADIUS, marked ? w.mark.slice(0, 3).map(v => v / 255) : WIND.COLOR,
            (marked ? WIND.MARKED : WIND.HEX * w.lift) * faint(w), 0, WIND.AS_HEX
        );
        for (let i = 0; i < WIND.RINGS; i++) {
            const at = ((w.moves ? air.t : 0) * WIND.RISE + from + i / WIND.RINGS) % 1, h = -WIND.DEEP + (WIND.DEEP + WIND.OVER) * at;
            put(
                air, h > 0.2, w, 0, 0, h, 0.45 + 0.55 * at, WIND.COLOR,
                WIND.BRIGHT * faint(w) * w.lift * Math.sin(Math.PI * at), 0, WIND.AS_RING
            );
        }
    };
    
    /*  A wind that carries you off, up or down: its hex, and the rings going round in it. */
    const layShaft = (air, w) => {
        const color = w.shaft > 0 ? WIND.UP : WIND.DOWN, [foot, head] = WIND.SHAFT_WIDE,
            strong = WIND.SHAFT_BRIGHT * faint(w) * (w.on ? 1 : 0.3);
        put(air, false, w, 0, 0, 0.02, 2 * HEX_RADIUS, color, 0.6 * strong, 0, WIND.AS_HEX);
        for (let i = 0; i < WIND.SHAFT; i++) {
            const run = ((w.on ? air.t : 0) * WIND.SHAFT_PACE + i / WIND.SHAFT) % 1, at = w.shaft > 0 ? run : 1 - run,
                h = 0.05 + WIND.SHAFT_TO * at,
                // (Swaying as it goes, more the higher)
                turn = air.t * 1.7 + 5 * at + w.seed;
            put(
                air, h > 0.8, w, 0.1 * at * Math.cos(turn), 0.1 * at * Math.sin(turn), h, foot + (head - foot) * at, color,
                strong * Math.sin(Math.PI * (0.12 + 0.88 * at)), 0, WIND.AS_RING
            );
        }
    };
    
    /*  Lays what's in the scene's air at time now, in view ([x0, y0, x1, y1], world) as puffs for
        the shaders (see put): {n, under (how many of them are under the pieces, the first of
        them), data}, or null if there's nothing. Each cell's cloud thickens or thins to what this
        turn made of it, and stirs, with moves animated. */
    const layPuffs = (scene, now, [x0, y0, x1, y1]) => {
        const {clouds, cloudsWere:were, winds = []} = scene;
        if (!clouds?.size && !were?.size && !winds.length) return null;
        // (How far it's come from what the last turn made of it, 0, to what this one has, 1)
        const u = ANIM.on && were ? clamp((performance.now() - scene.turnAt) / PUFF.TURN_MS, 0, 1) : 1,
            air = {t:ANIM.on ? now / 1000 : 0, x:scene.x, y:scene.y, under:[], over:[]}, past = PUFF.SIZE,
            shows = ({x, y}) => x >= x0 - past && x <= x1 + past && y >= y0 - past && y <= y1 + past;
        for (const [k, c] of clouds) {
            if (!shows(c)) continue;
            const w = u < 1 ? were.get(k) : null, hid = w?.hides ?? 0, hot = w?.fire?.hot ?? 0;
            layCloud(air, c, hid + (c.hides - hid) * u);
            if (c.fire) {
                layFire(air, c, hot + (c.fire.hot - hot) * u);
            } else if (w?.fire) {
                layFire(air, w, hot * (1 - u));
            }
        }
        // (And what's gone)
        for (const [k, c] of u < 1 ? were : []) {
            if (clouds.has(k) || !shows(c)) continue;
            layCloud(air, c, c.hides * (1 - u));
            if (c.fire) layFire(air, c, c.fire.hot * (1 - u));
        }
        for (const w of winds) if (shows(w)) (w.shaft ? layShaft : w.lift === undefined ? layStreaks : layRings)(air, w);
        const {under, over} = air, n = (under.length + over.length) / PUFF_FLOATS;
        return n ? {n, under:under.length / PUFF_FLOATS, data:new Float32Array([...under, ...over])} : null;
    };
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {PUFF_FLOATS, FLAME, WIND, layBubbles, layBoils, cloudOf, layPuffs});
})(hc);
