/*  The caverns' perches (Maynard, 12-23: the Eolian Caves, "put some high ledges that flying
    creatures will be able to perch on"): with a perchHeight, ground standing sheer over the
    floor of the caverns, too high to step up onto (a climb, or a leap: see Traits.js), a
    module the caverns tile generator includes (see CavernsTileGenerator.js; with a maxSize
    only):
    - ledges along a cavern's walls, up to LEDGE_DEEP cells deep, along ledgeShare% of them
      or so;
    - tables, standing on their own further out, over tableShare% of the rest or so.
    Each is perchHeight ([perchMin, perchMax] m) over the ground there, a cavern's all about as
    high. None on or beside a tunnel's path, or by the start or a place, so there's always a
    way through on the floor; and nothing stands on one but gold. */
(pkg => {
    'use strict';
    
    const {hex, hexDist, TERRAIN_STEPS_PER_METER:STEPS, cavernsKit:{sweep}} = pkg,
        PATH_CLEAR = 1.6,        // how far either side of a tunnel's path no perch is (world units)
        PLACE_CLEAR = 4,         // ...and how far from the start and the places, cells
        LEDGE_DEEP = 2,
        LEDGE_SCALE = 5,         // how far apart ledges come and go, cells (see smoothNoise)
        TABLE_SCALE = 2.6,       // ...and tables
        LEAST = 2,               // the least cells one has: fewer, there's none
        cellOf = k => k.split(',').map(Number),
        round = k => {
            const [x, y] = cellOf(k);
            return hex.dirs.map(([dx, dy]) => (x + dx) + ',' + (y + dy));
        };
    
    pkg.CavernsPerches = new JS.Module('CavernsPerches', {
        /*  How much higher (steps) the ground on cell key k is than its relief makes it: a
            perch's, or 0. Worked out for the whole network, once it's grown and its places are
            found (see start, importState: perching). */
        perchAt: function(k) {
            if (!this.perching) return 0;
            if (!this.perches) this.layPerches();
            return this.perches.get(k) ?? 0;
        },
        
        /** @private Works out this.perches (cell key -> steps). */
        layPerches: function() {
            const a = this.attrs, perches = this.perches = new Map(),
                kept = [...this.placesFound.values(), {x:0, y:0}],
                paths = new Set();
            for (const key of this.network.order) {
                for (const t of this.around(...cellOf(key)).tunnels) for (const p of t.path ?? []) sweep(p.x, p.y, PATH_CLEAR, paths);
            }
            for (const key of this.network.order) {
                const cavern = this.cavern(...cellOf(key));
                if (!cavern.size) continue;
                const rng = this.game.rngFor('cave-perch', key),
                    high = a.perchMin + (Math.max(a.perchMin, a.perchMax) - a.perchMin) * rng(),
                    free = [...cavern].filter(k => !perches.has(k) && !paths.has(k) && !this.forced.has(k) && !this.laid.has(k) &&
                        !kept.some(p => hexDist(p, {x:cellOf(k)[0], y:cellOf(k)[1]}) <= PLACE_CLEAR)),
                    // (How far from rock each is)
                    deep = new Map([...cavern].filter(k => round(k).some(q => !this.network.cells.has(q))).map(k => [k, 1])),
                    queue = [...deep.keys()];
                for (const k of queue) {
                    for (const q of round(k)) {
                        if (cavern.has(q) && !deep.has(q)) {
                            deep.set(q, deep.get(k) + 1);
                            queue.push(q);
                        }
                    }
                }
                // (The share of keys where the noise called name is most)
                const most = (keys, name, scale, share) => new Set(keys.map(k => [k, this.smoothNoise(name, ...cellOf(k), scale)])
                        .sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).slice(0, Math.round(keys.length * share / 100)).map(([k]) => k)),
                    ledge = k => (deep.get(k) ?? 1) <= LEDGE_DEEP,
                    up = new Set([...most(free.filter(ledge), 'cave-ledge', LEDGE_SCALE, a.ledgeShare),
                        ...most(free.filter(k => (deep.get(k) ?? 1) > LEDGE_DEEP + 1), 'cave-table', TABLE_SCALE, a.tableShare)]);
                for (const first of [...up]) {
                    if (!up.delete(first)) continue;
                    const clump = [first];
                    for (const k of clump) for (const q of round(k)) if (up.delete(q)) clump.push(q);
                    if (clump.length < LEAST) continue;
                    // (Each its own height, a little: one flat top)
                    const h = Math.round((high + 0.8 * (rng() - 0.5)) * STEPS);
                    for (const k of clump) perches.set(k, h);
                }
            }
        }
    });
})(hc);
