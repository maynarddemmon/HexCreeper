/*  The caverns' winds (Maynard, 12-23, for the Wind Caverns): lanes of steady wind, and
    updrafts across what can't be walked over, or up to what's too high to climb (see Winds.js:
    what they do). A module the caverns tile generator includes (see CavernsTileGenerator.js),
    with a maxSize only, laid once the whole map's made, its bridges too (see start).
    
    - updraftRows rows of updrafts (kinds from updraftTable), each straight over 1 to
      updraftSpan cells of a hole, from open ground to open ground, where walking round is
      GAIN steps longer at least, or there's no walking at all (up onto a ledge: see
      CavernsPerches.js): so a shortcut, never the only way to a place. No two within
      ROWS_APART cells of each other. A row holds a piece as high as the lower of its ends, and
      all of a row that's fitful blows at once (f.phase).
    - windLanes lanes of windFixture, each windWidth cells wide or so and up to windLength long,
      blowing straight along it, over open ground and holes alike. None by the start or a
      place; and on the ways through (the tunnels' paths), none where it would blow a
      piece into a hole or off a ledge, or that follows one for more than ACROSS cells: they
      can be crossed, but never have to be walked up. Off them, one may well end over a
      chasm. */
(pkg => {
    'use strict';
    
    const {hex, hexDist, FIXTURE_FEATURE, TERRAIN_STEPS_PER_METER:STEPS, attrs:{pick}, cavernsKit:{MIN_REACH, sweep}} = pkg,
        GAIN = 8, WALK = 40,     // (how much further round, and how far it's looked for: steps)
        ROWS_APART = 5,
        CLEAR = 3,               // how far from the start and the places, cells
        LANES_APART = 2,
        LANE_LEAST = 5,          // the fewest cells of open ground a lane has
        ACROSS = 3,
        STEP = 0.8 * STEPS,      // what's walked up or down without a climb, or a fall
        TRIES = 40,              // ...a lane or a row, looking for somewhere for it
        cellOf = k => k.split(',').map(Number);
    
    pkg.CavernsWinds = new JS.Module('CavernsWinds', {
        /*  Lays its updrafts, then its winds (see above). */
        layWinds: function() {
            const a = this.attrs;
            if (!this.network || !(a.windLanes > 0 || a.updraftRows > 0)) return;
            const cells = this.mapCells, ways = new Set(),
                kept = [...this.placesFound.values(), {x:0, y:0}],
                all = [...this.madeBlocks].sort().flatMap(b => this.blocks.cells(...cellOf(b)));
            for (const key of this.network.order) {
                for (const t of this.around(...cellOf(key)).tunnels) for (const p of t.path ?? []) sweep(p.x, p.y, MIN_REACH, ways);
            }
            for (const k of this.forced) ways.add(k);
            const at = {
                ways, holes:all.filter(({x, y}) => cells.isHole(x, y)), open:all.filter(({x, y}) => cells.isOpen(x, y)),
                near:(x, y) => kept.some(p => hexDist(p, {x, y}) <= CLEAR),
                top:(x, y) => cells.terrain(x, y)?.top ?? 0,
                bare:(x, y) => !cells.hasFixture(x, y) && !cells.pieceAt(x, y)
            };
            if (a.updraftRows > 0 && Object.keys(a.updraftTable ?? {}).length) this.layUpdrafts(at);
            if (a.windLanes > 0) this.layLanes(at);
        },
        
        /** @private */
        layUpdrafts: function({holes, near, top, bare}) {
            const a = this.attrs, cells = this.mapCells, rng = this.game.rngFor('cave-updrafts', 'lay'),
                laid = [],
                bank = (x, y) => cells.isOpen(x, y) && bare(x, y),
                // (Whether it's more than limit steps from a to b on foot)
                far = (from, to, limit) => {
                    const seen = new Set([from.join()]);
                    let ring = [from];
                    for (let n = 0; n < limit && ring.length; n++) {
                        const next = [];
                        for (const [x, y] of ring) {
                            for (const [dx, dy] of hex.dirs) {
                                const q = [x + dx, y + dy], k = q.join();
                                if (seen.has(k) || !cells.isOpen(...q) || Math.abs(top(...q) - top(x, y)) > STEP && bare(...q) && bare(x, y)) continue;
                                if (q[0] === to[0] && q[1] === to[1]) return false;
                                seen.add(k);
                                next.push(q);
                            }
                        }
                        ring = next;
                    }
                    return true;
                };
            let rows = 0;
            for (let n = 0; holes.length && rows < a.updraftRows && n < a.updraftRows * TRIES; n++) {
                const {x:hx, y:hy} = holes[Math.floor(rng() * holes.length)], [dx, dy] = hex.dirs[Math.floor(rng() * 6)], row = [];
                let x = hx, y = hy;
                // (Back to where it starts, then on)
                while (cells.isHole(x, y) && hexDist({x, y}, {x:hx, y:hy}) <= a.updraftSpan) [x, y] = [x - dx, y - dy];
                const from = [x, y];
                for ([x, y] = [x + dx, y + dy]; cells.isHole(x, y) && bare(x, y) && row.length <= a.updraftSpan; [x, y] = [x + dx, y + dy]) row.push([x, y]);
                const to = [x, y];
                if (!row.length || row.length > a.updraftSpan || !bank(...from) || !bank(...to) || near(...from) || near(...to) ||
                    row.some(([rx, ry]) => laid.some(([lx, ly]) => hexDist({x:rx, y:ry}, {x:lx, y:ly}) < ROWS_APART)) ||
                    !far(from, to, Math.min(WALK, row.length + GAIN))) continue;
                const kind = pick(a.updraftTable, rng), phase = Math.floor(rng() * 1000);
                if (kind === undefined) return;
                for (const [rx, ry] of row) {
                    cells.setFixture(rx, ry, kind, rng, FIXTURE_FEATURE, {top:Math.min(top(...from), top(...to)), phase});
                    laid.push([rx, ry]);
                }
                rows++;
            }
        },
        
        /** @private */
        layLanes: function({open, ways, near, top, bare}) {
            const a = this.attrs, cells = this.mapCells, rng = this.game.rngFor('cave-winds', 'lay'),
                taken = [],
                // (Not through a layout: a temple's walks go by its own gulf. Maynard, 12-24)
                clear = (x, y) => (cells.isOpen(x, y) || cells.isHole(x, y)) && bare(x, y) && !near(x, y) && !this.laid.has(x + ',' + y),
                // The cells of a line from (x, y) the way d, both ways from there, most at the most
                line = (x, y, [dx, dy], most) => {
                    if (!clear(x, y)) return [];
                    const out = [[x, y]];
                    for (const s of [1, -1]) {
                        for (let i = 1; out.length < most && i <= (s > 0 ? most / 2 : most) && clear(x + s * i * dx, y + s * i * dy); i++) {
                            if (s > 0) out.push([x + i * dx, y + i * dy]); else out.unshift([x - i * dx, y - i * dy]);
                        }
                    }
                    return out;
                };
            let lanes = 0;
            for (let n = 0; open.length && lanes < a.windLanes && n < a.windLanes * TRIES; n++) {
                const {x, y} = open[Math.floor(rng() * open.length)], dir = Math.floor(rng() * 6), d = hex.dirs[dir],
                    // (Its lines beside each other: first to one side, then to the other)
                    side = hex.dirs[(dir + (rng() < 0.5 ? 1 : 5)) % 6], lane = [];
                for (let w = 0; w < a.windWidth; w++) {
                    const cellsOf = line(x + w * side[0], y + w * side[1], d, a.windLength);
                    if (!cellsOf.length) break;
                    // (On a way through: how many of it in a row)
                    let run = [];
                    const runs = [];
                    for (const c of cellsOf) {
                        if (ways.has(c.join()) && cells.isOpen(...c)) run.push(c); else if (run.length) {runs.push(run); run = [];}
                    }
                    if (run.length) runs.push(run);
                    const long = new Set(runs.filter(r => r.length > ACROSS).flat().map(c => c.join()));
                    lane.push(...cellsOf.filter(([cx, cy]) => {
                        const k = cx + ',' + cy, nx = cx + d[0], ny = cy + d[1];
                        return !long.has(k) && !(ways.has(k) && cells.isOpen(cx, cy) &&
                            (cells.isHole(nx, ny) || cells.isOpen(nx, ny) && top(cx, cy) - top(nx, ny) > STEP));
                    }));
                }
                if (lane.filter(([cx, cy]) => cells.isOpen(cx, cy)).length < LANE_LEAST ||
                    lane.some(([cx, cy]) => taken.some(([tx, ty]) => hexDist({x:cx, y:cy}, {x:tx, y:ty}) < LANES_APART))) continue;
                for (const [cx, cy] of lane) {
                    cells.setFixture(cx, cy, a.windFixture, rng, FIXTURE_FEATURE, {facing:dir});
                    taken.push([cx, cy]);
                }
                lanes++;
            }
        }
    });
})(hc);
