/*  What the caverns tile generator's parts share (see CavernsTileGenerator.js): the
    measures more than one of them goes by, and the walks tunnels' paths take. */
(pkg => {
    'use strict';
    
    const {hex} = pkg,
        
        {sqrt, sin, cos, atan2, hypot, ceil, max, PI} = Math,
        TAU = 2 * PI,
        
        CELL_AREA = sqrt(3) / 2, // a cell's area in world units (1 across, flat to flat)
        // Whether a part of what lies on a cell (see Terrain.mixAt) is a liquid: a fluid, not
        // a loose material
        isLiquid = part => !!pkg.items.get(part)?.fluid && !pkg.items.get(part).loose,
        // How far from the start and the places found what's deadly to go into is kept, cells
        // (see CavernsCells.canBeDeadly, CavernsTileGenerator.placeIn)
        DEADLY_APART = 3,
        POOL_GRADE = 3,          // how many cells in from its edge a pool's floor comes down to its full depth (see poolDepth)
        VALLEY = 3,              // how far past a stream's banks the ground is drawn to its line (world units: see bedOf)
        JITTER = 0.12,           // how far a site moves, as a fraction of the spacing
        JUNCTION_JITTER = 0.3,   // a junction's (it has no cavern to keep apart)
        // A cavern's radius wobbles with the angle: harmonics [n, the most amplitude].
        WOBBLE = [[2, 0.12], [3, 0.1], [5, 0.06]],
        WOBBLE_MAX = WOBBLE.reduce((sum, [, amp]) => sum + amp, 0),
        // The least a tunnel's cells reach either side of its path. Every point is within
        // 1 / sqrt(3) (0.577) of a cell's center, so no thinner tunnel can have a gap.
        MIN_REACH = 0.6,
        MAX_STEP = 0.25,         // the farthest apart the points along a tunnel's path are
        
        // The points of a walk from (x, y), heading off at heading, for length (world
        // units), turning in two waves as tunnels do (more with tangle, 0 to 1): [[x, y]].
        wander = (rng, x, y, heading, length, tangle) => {
            const turn = 0.5 * sqrt(tangle),
                wave1 = 4 + rng() * 4,
                wave2 = 2 + rng() * 2,
                p1 = rng() * TAU,
                p2 = rng() * TAU,
                points = [[x, y]];
            for (let s = 0; s < length; s += MAX_STEP) {
                heading += turn * MAX_STEP * (sin(TAU * s / wave1 + p1) + 0.6 * sin(TAU * s / wave2 + p2));
                x += cos(heading) * MAX_STEP;
                y += sin(heading) * MAX_STEP;
                points.push([x, y]);
            }
            return points;
        },
        
        // The points of a walk from (x, y), heading off at heading, to (tx, ty): turning in
        // two waves as tunnels do (more with tangle, 0 to 1), pulled toward it the harder the
        // farther it's gone, and straight for it once it's gone on too long or it's nearly
        // there, so it always gets there. [[x, y]].
        approach = (rng, x, y, heading, tx, ty, tangle) => {
            const turn = 0.5 * sqrt(tangle),
                wave1 = 6 + rng() * 6,
                wave2 = 2.5 + rng() * 2,
                p1 = rng() * TAU,
                p2 = rng() * TAU,
                length = hypot(tx - x, ty - y),
                points = [[x, y]];
            for (let s = 0; hypot(tx - x, ty - y) > MAX_STEP; s += MAX_STEP) {
                const toward = atan2(ty - y, tx - x);
                if (s > 3 * length + 4 || hypot(tx - x, ty - y) < 2) {
                    heading = toward;
                } else {
                    const pull = 0.15 * (1 + 4 * (s / max(1, length)) ** 2),
                        diff = atan2(sin(toward - heading), cos(toward - heading));
                    heading += diff * Math.min(1, pull * MAX_STEP) +
                        turn * MAX_STEP * (sin(TAU * s / wave1 + p1) + 0.6 * sin(TAU * s / wave2 + p2));
                }
                x += cos(heading) * MAX_STEP;
                y += sin(heading) * MAX_STEP;
                points.push([x, y]);
            }
            points.push([tx, ty]);
            return points;
        },
        
        // The points of a meander from (x, y) to (tx, ty): always heading for it, but
        // swinging either side of that way, up to amp (radians), in long waves (14 to 22
        // units), so it winds from side to side as it goes (a bridge's long tunnel: see
        // CavernsTileGenerator.placeBridge); straight for it once it's nearly there. With
        // ramp (units), its swing grows from none over that far, so it sets off for it
        // (Maynard, 12-11: a bridge's tunnel set off sideways, into the rock kept round
        // its first rows, and dead-ended). [[x, y]].
        meander = (rng, x, y, tx, ty, amp, ramp = 0) => {
            const wave = 14 + rng() * 8,
                phase = rng() * TAU,
                points = [[x, y]];
            for (let s = 0; hypot(tx - x, ty - y) > MAX_STEP && s < 1000; s += MAX_STEP) {
                const toward = atan2(ty - y, tx - x),
                    left = hypot(tx - x, ty - y),
                    grown = ramp > 0 ? Math.min(1, s / ramp) : 1,
                    heading = toward + (left < 3 ? 0 : amp * grown * Math.min(1, left / 6) * sin(TAU * s / wave + phase));
                x += cos(heading) * MAX_STEP;
                y += sin(heading) * MAX_STEP;
                points.push([x, y]);
            }
            points.push([tx, ty]);
            return points;
        },
        
        // The points of a loop through (x, y), going out the way heading points and coming
        // back: about radius across, its radius wobbling with the angle, more with tangle
        // (0 to 1). [[x, y]].
        loop = (rng, x, y, heading, radius, tangle) => {
            const wobble = WOBBLE.map(([n, amp]) => [n, amp * 2 * tangle * (0.5 + rng() / 2), rng() * TAU]),
                at = angle => radius * (1 + wobble.reduce((sum, [n, amp, phase]) => sum + amp * cos(n * angle + phase), 0)),
                // Its center is ahead, so the point behind it is (x, y).
                back = heading + PI,
                cx = x - at(back) * cos(back),
                cy = y - at(back) * sin(back),
                steps = ceil(TAU * radius * 1.5 / MAX_STEP),
                points = [];
            for (let n = 0; n <= steps; n++) {
                const angle = back + TAU * n / steps;
                points.push([cx + at(angle) * cos(angle), cy + at(angle) * sin(angle)]);
            }
            return points;
        },
        
        // Adds the keys of the cells whose centers are within r of world point (px, py).
        sweep = (px, py, r, keys) => {
            const c = hex.cellAtWorld(px, py);
            for (const q of hex.disk(c.x, c.y, ceil(r) + 1)) {
                const [cx, cy] = hex.center(q.x, q.y);
                if (hypot(cx - px, cy - py) <= r) keys.add(q.x + ',' + q.y);
            }
        };
    
    pkg.cavernsKit = {
        TAU, CELL_AREA, isLiquid, DEADLY_APART, POOL_GRADE, VALLEY, JITTER, JUNCTION_JITTER, WOBBLE, WOBBLE_MAX, MIN_REACH, MAX_STEP,
        wander, approach, meander, loop, sweep
    };
})(hc);
