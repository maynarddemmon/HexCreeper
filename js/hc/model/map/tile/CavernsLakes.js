/*  The caverns' lakes (Maynard, 12-22: the Fire Caverns, mostly lava, with narrow paths and
    islands): a cavern's floor given over to a liquid, but for the ways through it (a module
    the caverns tile generator includes: see CavernsTileGenerator.js). */
(pkg => {
    'use strict';
    
    const {hex, hexDist, TERRAIN_STEPS_PER_METER:STEPS, cavernsKit:{DEADLY_APART, MIN_REACH, sweep}} = pkg,
        ISLAND_LEAST = 3,        // the least cells an island has: fewer, it's under
        LAKE_LEAST = 4,          // the least cells a lake has: fewer, it's left floor
        ISLAND_SCALE = 3,        // how far apart islands are (see smoothNoise), cells
        SHORE_SCALE = 2;         // ...and the wide places on a path
    
    pkg.CavernsLakes = new JS.Module('CavernsLakes', {
        /*  With a maxSize, at lakeChance%, a lake of lakeMix (a surface mix with a liquid
            deep enough to be a pool: see poolSteps) in each of the network's caverns, laid
            once its streams are and its places found, before any cell's made (see start).
            It's the whole cavern, but for:
            - the ways through it: a line along each tunnel's path, a cell or two wide (not all
              that's kept clear of stalagmites: see cellOf), and lakeShore% of the cells
              beside it;
            - islands: lakeIslands% of the rest, in clumps;
            - what's within DEADLY_APART of the start or a place, or next to a way in to a
              bridge, a layout, or a stream or its bank.
            So it cuts nothing off; an island of any size is joined by a bridge (see
            CavernsTileGenerator.joinParts), if it's deadly to go into.
            Cells of it that touch are one lake (caverns can overlap), lying level, lakeDrop
            below the lowest ground round it, so the paths stand above it, by more where
            the ground's higher; as deep as its mix, less toward its edge (see poolDepth).
            With a lakeHole (Maynard, 12-23, the Eolian Caves), it's a hole of that surface
            in place of a liquid (a chasm), the bridges joining what it cuts off as they do
            over what's deadly.
            Each of its cells is in this.water, as a stream's pool's is (see
            CavernsStreams.bedOf). */
        layLakes: function() {
            const a = this.attrs,
                hole = a.lakeHole || null,
                full = a.lakeChance > 0 ? hole ? 1 : this.poolSteps(a.lakeMix) : 0;
            if (!full || !this.network) return;
            if (this.shelving) this.shelfAt('0,0'); // (worked out now: this.lowest, this.ramps)
            const mix = pkg.surfaceMix(a.lakeMix),
                cellOf = k => k.split(',').map(Number),
                round = k => {
                    const [x, y] = cellOf(k);
                    return hex.dirs.map(([dx, dy]) => (x + dx) + ',' + (y + dy));
                },
                // The clumps keys (a Set) are in
                clumps = keys => {
                    const left = new Set(keys), out = [];
                    for (const first of keys) {
                        if (!left.delete(first)) continue;
                        const clump = [first];
                        for (const k of clump) for (const n of round(k)) if (left.delete(n)) clump.push(n);
                        out.push(clump);
                    }
                    return out;
                },
                // The share (%) of keys where the noise called name is most
                most = (keys, name, scale, share) => new Set(keys.map(k => [k, this.smoothNoise(name, ...cellOf(k), scale)])
                    .sort((p, q) => q[1] - p[1] || (p[0] < q[0] ? -1 : 1)).slice(0, Math.round(keys.length * share / 100)).map(([k]) => k)),
                kept = [...this.placesFound.values(), {x:0, y:0}],
                dry = k => {
                    const [x, y] = cellOf(k);
                    return kept.some(p => hexDist({x, y}, p) <= DEADLY_APART) || this.water.has(k) || this.isBank(x, y) ||
                        [k, ...round(k)].some(n => this.forced.has(n) || this.laid.has(n) || this.water.has(n));
                },
                lake = new Set();
            for (const key of this.network.order) {
                const [i, j] = cellOf(key), cavern = this.cavern(i, j);
                if (!cavern.size || this.game.rngFor('cave-lake', key)() * 100 >= a.lakeChance) continue;
                const path = new Set(),
                    onPath = k => path.has(k);
                for (const t of this.around(i, j).tunnels) for (const p of t.path ?? []) sweep(p.x, p.y, MIN_REACH, path);
                // (With shelves, only its lowest, off the ramp down to it: see
                // CavernsShelves.js)
                const floor = [...cavern].filter(k => !lake.has(k) && !onPath(k) && !dry(k) &&
                        (!this.shelving || this.lowest.has(k) && !this.ramps.has(k))),
                    shore = most(floor.filter(k => round(k).some(onPath)), 'cave-shore', SHORE_SCALE, a.lakeShore),
                    rest = floor.filter(k => !shore.has(k)),
                    islands = new Set(clumps(most(rest, 'cave-island', ISLAND_SCALE, a.lakeIslands))
                        .filter(clump => clump.length >= ISLAND_LEAST).flat());
                for (const k of rest) if (!islands.has(k)) lake.add(k);
            }
            const lakes = clumps(lake).filter(cells => cells.length >= LAKE_LEAST),
                within = new Set(lakes.flat());
            for (const cells of lakes) {
                if (hole) {
                    for (const k of cells) this.water.set(k, {hole, lake:true});
                    continue;
                }
                // (The lowest ground it's on or next to)
                const lowest = Math.min(...new Set(cells.flatMap(k => [k, ...round(k)])
                        .filter(k => this.network.cells.has(k)).map(k => this.reliefAt(...cellOf(k))))),
                    level = lowest - Math.round(a.lakeDrop * STEPS);
                for (const k of cells) {
                    const depth = this.poolDepth(...cellOf(k), full, (x, y) => within.has(x + ',' + y));
                    this.water.set(k, {
                        top:level - depth, still:false, stream:null, pool:true, lake:true,
                        mix:Object.fromEntries(Object.entries(mix).map(([part, ml]) => [part, ml * depth / full]))
                    });
                }
            }
        },
        
        // Whether its lakes are of what's deadly to go into (see CavernsCells.isDeadly).
        hasDeadlyLakes: function() {
            return this.attrs.lakeChance > 0 && (!!this.attrs.lakeHole || this.isDeadly(this.attrs.lakeMix)) && [...this.water.values()].some(w => w.lake);
        }
    });
})(hc);
