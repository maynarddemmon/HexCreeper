/*  Trails (a module included in Game; Maynard, 1-1: "put markings on the ground... that point
    towards the hidden passage... One marking every 30 hexes or so... a chalk mark on the hex with
    a rune that includes a caret that points in the general direction... Put them in after
    generating the map, 7 or 8 of them linked in a chain").
    
    A map's file may have trails, a list: {fixture (a kind's id, orientable and not in the way: a
    chalk mark), to ({place}: where it leads), count (how many, or [least, most]), every (how
    many steps apart: 30 if not given)}. Each is laid once, as the map's made (see layTrails), by
    rolls of its own: along the way on foot from where the map's come into to that place (or,
    if that's in the rock, as a hidden way in is, to the open cell next to it), the last of them
    there, the rest every so many steps back from it, as far as they go; each faces on along the
    way (the last, its place), so following them gets you there though the way winds, and each has
    a rune of its own (a number: which, the view's to say). */
(pkg => {
    'use strict';
    
    const {hex, isObj} = pkg,
        ANYWHERE = 400, // how far from the way in a cell can be, at most (steps)
        EVERY = 30,
        AHEAD = 8,      // how many steps on along the way one points to
        SHIFT = 4,      // how many steps either way along it one may go, for a cell that's clear
        START = 6,      // none nearer where the map's come into than this, steps
        
        isSpan = v => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n > 0) && v[0] <= v[1],
        
        // The way to go, 0 to 5 (an index into hex.dirs), from cell a toward cell b
        facing = (a, b) => {
            const [ax, ay] = hex.center(a.x, a.y), [bx, by] = hex.center(b.x, b.y);
            let best = 0, most = -Infinity;
            hex.dirs.forEach(([dx, dy], d) => {
                const [ux, uy] = hex.center(dx, dy), dot = (ux * (bx - ax) + uy * (by - ay)) / Math.hypot(ux, uy);
                if (dot > most) [best, most] = [d, dot];
            });
            return best;
        };
    
    /*  A map's trails as its file has them (see above), made usable: [{fixture, place, count:[least,
        most], every}]; bad ones left out, where (which map) said with what's wrong. */
    pkg.parseTrails = (v, where) => (v === undefined ? [] : [v].flat()).map(t => {
        const kind = isObj(t) ? pkg.fixtures.get(t.fixture) : null,
            count = Number.isInteger(t?.count) && t.count > 0 ? [t.count, t.count] : isSpan(t?.count) ? [...t.count] : null,
            every = t?.every ?? EVERY;
        if (kind?.orientable && typeof t.to?.place === 'string' && count && Number.isInteger(every) && every > 0) {
            return {fixture:t.fixture, place:t.to.place, count, every};
        }
        console.warn(where, 'trails should be {fixture (an orientable kind\'s id), to:{place}, count (or [least, most]), every (steps)}, or a list of those');
        return null;
    }).filter(Boolean);
    
    pkg.Trails = new JS.Module('Trails', {
        /*  Where map m is come into, and left: an open cell of its own by each of its level
            bridges, and where it starts: [{x, y}]. */
        waysInto: function(m) {
            const {world} = this;
            return [...[...world.bridges.byId.values()].filter(b => b.mapId === m.id).map(b => b.cells.flatMap(c => this.neighbors(c.x, c.y))
                .map(([x, y]) => ({x, y})).find(c => m.has(c.x, c.y) && this.isOpen(c.x, c.y) && !world.bridges.at.has(this.key(c.x, c.y)))),
                {x:m.origin[0], y:m.origin[1]}].filter(Boolean);
        },
        
        /*  Map m has just been made: its trails are laid (see above). Returns how many marks. */
        layTrails: function(m) {
            const {world} = this;
            let laid = 0;
            for (const {fixture, place, count, every} of m.def?.trails ?? []) {
                const end = m.placeOf(place), rng = this.rngFor('trail', place);
                if (!end) {
                    console.warn('Map', m.id, 'has a trail to', place, 'but no such place');
                    continue;
                }
                const ends = this.isOpen(end.x, end.y) ? [end] : this.neighbors(end.x, end.y).filter(([x, y]) => m.has(x, y) && this.isOpen(x, y)).map(([x, y]) => ({x, y})),
                    clear = ({x, y}) => {
                        const k = this.key(x, y);
                        return m.has(x, y) && this.isOpen(x, y) && !this.floorDoes(x, y) && !world.fixtures.has(k) && !world.nearBridges.has(k) &&
                            !world.teleporters.has(k) && !this.liquidOn(x, y);
                    },
                    starts = this.waysInto(m),
                    // (The way on foot from each to its end, through doors: the fewest steps over
                    // the cells that can be got to from there)
                    ways = starts.map(start => {
                        const far = this.distanceField([start], ANYWHERE, true), from = new Map([[this.key(start.x, start.y), null]]), queue = [start];
                        for (const at of queue) {
                            if (ends.some(c => c.x === at.x && c.y === at.y)) {
                                const way = [];
                                for (let c = at; c; c = from.get(this.key(c.x, c.y))) way.unshift(c);
                                return way;
                            }
                            for (const [x, y] of this.neighbors(at.x, at.y)) {
                                const k = this.key(x, y);
                                if (from.has(k) || !far.has(k) || !m.has(x, y)) continue;
                                from.set(k, at);
                                queue.push({x, y});
                            }
                        }
                        return null;
                    }).filter(Boolean),
                    marks = [], first = Math.floor(rng() * 64);
                if (!ways.length) {
                    console.warn('Map', m.id, 'has a trail to', place, 'that can\'t be walked to');
                    continue;
                }
                // (The last, at the end; then one further back along each way in turn, but where
                // there's one near enough already: they join as the ways do)
                for (let n = pkg.rollBetween(...count, rng), back = 0; n > 0 && ways.some(way => way.length - 1 - back >= START); back += every) {
                    for (const way of ways) {
                        const last = way.length - 1, i = last - back,
                            // (The nearest clear cell along the way to where it's due)
                            at = i < Math.min(START, last) ? undefined : Array.from({length:2 * SHIFT + 1}, (_, j) => i + (j % 2 ? -1 : 1) * Math.ceil(j / 2))
                                .find(j => j >= 0 && j <= last && clear(way[j]));
                        if (n <= 0 || at === undefined || marks.some(c => this.cellDist(c, way[at]) < every / 2)) continue;
                        const c = way[at], f = this.makeFixture(c.x, c.y, fixture, rng);
                        // (Each its own rune, none like the one before it: see RenderCells.chalkOf)
                        f.rune = first + marks.length;
                        f.facing = at >= last ? facing(c, end) : facing(c, way[Math.min(last, at + AHEAD)]);
                        world.fixtures.set(this.key(c.x, c.y), f);
                        marks.push(c);
                        n--;
                    }
                }
                laid += marks.length;
            }
            if (laid) world.changed();
            return laid;
        }
    });
})(hc);
