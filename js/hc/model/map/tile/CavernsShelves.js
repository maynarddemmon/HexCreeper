/*  The caverns' shelves (Maynard, 12-23: the Crystal Caverns, "the ground should be much more
    uneven... lots of places where a dangerous fall is possible... higher near the edges of a
    chamber or tunnel and lower near the center"): with a bowlDepth, each cavern's a bowl,
    down in shelves from its rim to its middle, each a drop of shelfMin to shelfMax meters;
    and a tunnel wide enough has ledges along its sides (a module the caverns tile generator
    includes: see CavernsTileGenerator.js; with a maxSize only).
    
    How far down a cell is goes by how far it is from rock, not evenly (SHELF_SCALE,
    SHELF_WANDER), a shelf being up to SHELF_WIDTH cells or so across, narrower to get down
    to the lowest by BOWL_FLOOR of the way in; so a small cavern has a shelf or two, a great
    one goes all the way down. It's all on the levels the sites have
    (see CavernsCells.siteRelief), and less and less of it near the start and the places, so
    you start on level ground, in the middle of the start's cavern, its shelves round you.
    
    There's always a way on foot (steps no higher than RAMP, which a human or an orc takes without
    climbing):
    - along the tunnels' paths, which go on through each cavern by its middle. They keep as
      high as they can, falling only as fast as they must to the shelves they cross: from the
      rim, where they come in, a causeway down across the shelves, and over the middle; so
      to either side there's a drop;
    - down to a cavern's lowest shelf, where there's room, a ramp round the widest piece of it
      between two of those paths (see layRamp).
    What else is steeper than a step is a climb, or a fall. Lakes, with shelves, are only on
    a cavern's lowest shelf (see CavernsLakes.js). */
(pkg => {
    'use strict';
    
    const {hex, hexDist, TERRAIN_STEPS_PER_METER:STEPS, clamp, cavernsKit:{MIN_REACH, sweep}} = pkg,
        {atan2, cos, sin, floor, max, min, round, hypot, PI} = Math,
        RAMP = 3,                // the most a way on foot goes up or down a step, in terrain steps (an orc's step, and a human's, is 4)
        SHELF_WIDTH = [1.4, 2.6], // about how many cells across a shelf is, at the least and the most
        BOWL_FLOOR = 0.55,       // how far in to a cavern's middle its lowest shelf starts, of the way there
        SHELF_SCALE = 3,         // how far apart a shelf's edge wanders in and out (see smoothNoise), cells
        SHELF_WANDER = 0.9,      // ...and how far, cells
        FLOOR_LEAST = 0.12,      // the least of a cavern its lowest shelf takes up: less, the one above's the lowest
        LEDGE = [1, 2.4],        // how high a ledge along a tunnel's side is, m
        LEDGE_SCALE = 5,         // how far apart its ledges come and go, cells
        RAMP_MARGIN = 0.3,       // how far a ramp keeps from the paths either side of it, radians
        RAMP_LEAST = 1,          // the least angle a ramp goes round, radians
        cellOf = k => k.split(',').map(Number),
        round6 = k => {
            const [x, y] = cellOf(k);
            return hex.dirs.map(([dx, dy]) => (x + dx) + ',' + (y + dy));
        };
    
    pkg.CavernsShelves = new JS.Module('CavernsShelves', {
        /*  How high (steps) the open ground on cell key k is made, with shelves (see above), or
            undefined where it's not one of the network's cells (or without a bowlDepth).
            Worked out for the whole network, once it's grown and its places are found (see
            start, importState: shelving). */
        shelfAt: function(k) {
            if (!this.shelving) return undefined;
            if (!this.shelves) this.layShelves();
            return this.shelves.get(k);
        },
        
        /** @private Works out this.shelves (cell key -> steps), this.lowest (the keys of the
            caverns' lowest shelves' cells), this.ramps (those of the ways down to them) and
            this.ways (those of all the ways on foot). */
        layShelves: function() {
            this.ramps = new Set();
            const a = this.attrs, n = this.network,
                shelves = this.shelves = new Map(),
                lowest = this.lowest = new Set(),
                open = new Set([...n.cells, ...this.forced].filter(k => !this.laid.has(k))),
                spots = this.levelSpots(),
                // (How far from rock each is: 1, next to it)
                deep = this._stepsFrom([...open].filter(k => round6(k).some(q => !open.has(q))), open, 1),
                // (0 by the start and the places, 1 away from them: see siteRelief)
                away = (x, y) => {
                    const t = clamp((min(...spots.map(([sx, sy, r]) => hexDist({x, y}, {x:sx, y:sy}) - r))) / 5, 0, 1);
                    return t * t * (3 - 2 * t);
                },
                paths = new Set(this.forced),
                ground = new Map(),  // cell key -> how high it'd be, but for the ways through
                inCavern = new Map(); // cell key -> its cavern's {drop, most}
            for (const key of n.order) {
                const [i, j] = cellOf(key), cavern = this.cavern(i, j);
                for (const t of this.around(i, j).tunnels) for (const p of t.path ?? []) sweep(p.x, p.y, MIN_REACH, paths);
                if (!cavern.size) continue;
                const rng = this.game.rngFor('cave-shelves', key),
                    drop = a.shelfMin + (max(a.shelfMin, a.shelfMax) - a.shelfMin) * rng(),
                    reach = max(1, ...[...cavern].map(k => deep.get(k) ?? 1)) * BOWL_FLOOR,
                    most = clamp(floor(a.bowlDepth / drop + 0.35), 1, max(1, floor(reach / SHELF_WIDTH[0]))),
                    own = {key, drop, most, width:clamp(reach / most, ...SHELF_WIDTH), cells:[], down:0};
                for (const k of cavern) if (open.has(k) && !inCavern.has(k)) inCavern.set(k, own);
            }
            for (const [k, own] of inCavern) {
                const [x, y] = cellOf(k);
                own.cells.push([k, clamp(floor((deep.get(k) - 1 + SHELF_WANDER * this.smoothNoise('cave-shelf', x, y, SHELF_SCALE)) / own.width), 0, own.most)]);
            }
            const down = new Map();  // cell key -> how many shelves down it is, in a cavern
            for (const own of new Set(inCavern.values())) {
                // (No shelf at the bottom too small to be one)
                own.down = own.most;
                while (own.down > 0 && own.cells.filter(([, n]) => n >= own.down).length < own.cells.length * FLOOR_LEAST) own.down--;
                own.cells = own.cells.map(([k, n]) => [k, min(n, own.down)]);
                for (const [k, n] of own.cells) down.set(k, n);
            }
            for (const k of open) {
                const [x, y] = cellOf(k), base = this.siteRelief(x, y), own = inCavern.get(k), d = deep.get(k) ?? 1;
                let up = 0;
                if (own) {
                    up = -down.get(k) * own.drop;
                } else if (d === 1) {
                    const v = this.smoothNoise('cave-ledge', x, y, LEDGE_SCALE);
                    if (v > -0.15) up = LEDGE[0] + (LEDGE[1] - LEDGE[0]) * min(1, v + 0.15);
                }
                ground.set(k, round(base + up * STEPS * away(x, y)));
            }
            for (const own of new Set(inCavern.values())) {
                if (own.down > 0) for (const [k, n] of own.cells) if (n === own.down) lowest.add(k);
            }
            // The paths: as high as they can be, but level at the start and the places
            const way = new Set([...paths].filter(k => open.has(k))),
                level = [...way].filter(k => away(...cellOf(k)) === 0),
                far = this._stepsFrom(level, way, 0),
                most = new Map([...way].map(k => [k, min(ground.get(k), (far.get(k) ?? Infinity) * RAMP)]));
            for (const k of level) most.set(k, 0);
            for (const [k, h] of this._eased(most)) shelves.set(k, h);
            for (const own of new Set(inCavern.values())) if (own.down > 0) this.layRamp(own, way, ground);
            this.ways = new Set(shelves.keys());
            for (const [k, h] of ground) if (!shelves.has(k)) shelves.set(k, h);
        },
        
        /** @private The ramp down to cavern own ({key, cells, down, ...}: see layShelves) lowest
            shelf: round the widest piece of it between two of the paths (way) that meet at its
            middle, from its rim by one of them to the lowest shelf by the other, as steep as it
            has to be up to RAMP (what's left is a step down off its end). None where that
            piece is too narrow (RAMP_LEAST). */
        layRamp: function(own, way, ground) {
            const s = this.site(...cellOf(own.key)),
                at = new Map(own.cells),
                // (The ways the paths leave its middle, by their cells a little way out)
                angles = own.cells.filter(([k]) => way.has(k)).map(([k]) => hex.center(...cellOf(k)))
                    .filter(([x, y]) => hypot(x - s.wx, y - s.wy) > 3).map(([x, y]) => atan2(y - s.wy, x - s.wx)).sort((p, q) => p - q);
            if (!angles.length) return;
            let from = 0, wide = 0;
            angles.forEach((angle, i) => {
                const gap = i + 1 < angles.length ? angles[i + 1] - angle : angles[0] + 2 * PI - angle;
                if (gap > wide) [from, wide] = [angle, gap];
            });
            wide -= 2 * RAMP_MARGIN;
            if (wide < RAMP_LEAST) return;
            // (Which of the two it starts by: at random)
            const back = this.game.rngFor('cave-ramp', own.key)() < 0.5,
                a0 = back ? from + RAMP_MARGIN + wide : from + RAMP_MARGIN,
                keys = [],
                add = k => {if (at.has(k) && !way.has(k) && !keys.includes(k)) keys.push(k);},
                // (The furthest out at angle that's as far down as n shelves)
                out = (angle, n) => {
                    let best = null;
                    for (let r = 1; r < 40; r += 0.5) {
                        const c = hex.cellAtWorld(s.wx + r * cos(angle), s.wy + r * sin(angle));
                        if ((at.get(c.x + ',' + c.y) ?? -1) >= n) best = r;
                    }
                    return best;
                };
            let last = null;
            for (let i = 0; i <= 40; i++) {
                const t = i / 40, angle = a0 + (back ? -1 : 1) * wide * t,
                    // (From its rim in to where it's lowest)
                    rim = out(angle, 0), low = out(angle, own.down);
                if (rim === null) continue;
                const r = max(1, (rim - 1) * (1 - t) + ((low ?? rim - 2) - 0.5) * t),
                    p = [s.wx + r * cos(angle), s.wy + r * sin(angle)],
                    n = last ? Math.ceil(hypot(p[0] - last[0], p[1] - last[1]) / 0.25) : 1;
                for (let m = 1; m <= n; m++) {
                    const q = last ? [last[0] + (p[0] - last[0]) * m / n, last[1] + (p[1] - last[1]) * m / n] : p,
                        near = new Set();
                    sweep(q[0], q[1], MIN_REACH, near);
                    for (const k of near) add(k);
                }
                last = p;
            }
            if (keys.length < 4) return;
            // (From as high as its rim's there, down as fast as it needs to be at the other end)
            const set = new Set(keys), first = keys[0],
                top = ground.get(first), bottom = ground.get(keys[keys.length - 1]),
                along = this._stepsFrom([first], set, 0),
                length = max(1, ...along.values()),
                steep = clamp((top - bottom) / length, 0, RAMP);
            for (const k of keys) {
                const d = along.get(k);
                if (d === undefined) continue;
                this.shelves.set(k, round(top - steep * d));
                this.ramps.add(k);
            }
        },
        
        /** @private How many steps through cells (a Set of keys) each is from the nearest of from,
            those being at: cell key -> steps, those it can't get to left out. */
        _stepsFrom: function(from, cells, at) {
            const out = new Map(from.map(k => [k, at])), queue = [...from];
            for (const k of queue) {
                const d = out.get(k) + 1;
                for (const q of round6(k)) {
                    if (cells.has(q) && !out.has(q)) {
                        out.set(q, d);
                        queue.push(q);
                    }
                }
            }
            return out;
        },
        
        /** @private heights (cell key -> steps) raised as little as it takes for none to be more
            than RAMP below one next to it: a Map. (The highest first, each spreading down.) */
        _eased: function(heights) {
            const out = new Map(heights), levels = new Map(),
                put = (k, h) => {
                    if (!levels.has(h)) levels.set(h, []);
                    levels.get(h).push(k);
                };
            for (const [k, h] of heights) put(k, h);
            let h = max(...levels.keys());
            const least = min(...levels.keys());
            for (; h >= least; h--) {
                for (const k of levels.get(h) ?? []) {
                    if (out.get(k) !== h) continue;
                    for (const q of round6(k)) {
                        if (out.has(q) && out.get(q) < h - RAMP) {
                            out.set(q, h - RAMP);
                            put(q, h - RAMP);
                        }
                    }
                }
            }
            return out;
        }
    });
})(hc);
