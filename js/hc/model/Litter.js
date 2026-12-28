/*  What lies about a map's floor from the start (Maynard, 12-28: "metal_scraps,
    metal_shavings and metal_splinters around the caverns... random bits of rock as well"; a
    module included in Game): bits of rock, and of metal, for what eats that (see
    MetalEaters.js).
    
    environs.json5's "litter" has kinds of it, {id:{per, items}}: a pile for so many open
    cells, each of what items (an item list: see Items.parseItemList) gives, rolled for each.
    A map file's "litter" is a list of them, [id...], or {id:per} for its own per. They're
    laid once, as the map's made (see layLitter), by rolls of their own, so the rest of the
    map's as it was; then they're things like any others. */
(pkg => {
    'use strict';
    
    const {isObj} = pkg,
        ANYWHERE = 400, // how far from the way in a cell can be, at most (steps)
        kinds = new Map();
    
    pkg.litter = {
        /*  The kinds of litter there are, as data has them (see above); one that doesn't make
            sense is left out, saying so. */
        define: data => {
            kinds.clear();
            for (const [id, v] of Object.entries(data ?? {})) {
                const items = isObj(v) ? pkg.Items.parseItemList(v.items) : null;
                if (items?.length && v.per > 0) {
                    kinds.set(id, {id, per:v.per, items});
                } else {
                    console.warn('Litter', id, 'should be {per (cells, above 0), items (an item list)}');
                }
            }
        },
        
        /*  A map file's "litter", v, made usable: [{per, items}], [] without any; where names the map,
            to say what's wrong. */
        parse: (v, where) => {
            if (v === undefined) return [];
            const own = Array.isArray(v) ? Object.fromEntries(v.map(id => [id, null])) : isObj(v) ? v : null;
            if (!own || !Object.entries(own).every(([id, per]) => kinds.has(id) && (per === null || per > 0))) {
                console.warn(where, 'litter should be a list of kinds of litter there are, or {kind:per (cells, above 0)}');
                return [];
            }
            return Object.entries(own).map(([id, per]) => ({...kinds.get(id), per:per ?? kinds.get(id).per}));
        }
    };
    
    pkg.Litter = new JS.Module('Litter', {
        /*  Map m has just been made: its litter's laid (see above), a pile a cell, on open
            ground that can be walked to, with nothing on it: no fixture, no piece, no liquid,
            nothing lying there, and no way through (a bridge, a teleporter). Returns how many
            piles. */
        layLitter: function(m) {
            const litter = m.def?.litter ?? [], {world} = this;
            if (!litter.length) return 0;
            const home = {x:m.origin[0], y:m.origin[1]};
            m._walkable ??= [...this.distanceField([home], ANYWHERE).keys()].map(pkg.keyCell); // (see Spawners.cellsAbroad)
            const free = m._walkable.filter(([x, y]) => {
                const k = this.key(x, y);
                return m.has(x, y) && m.isMade(x, y) && this.isOpen(x, y) && !world.fixtures.has(k) && !world.board.has(k) &&
                    !world.bridges.at.has(k) && !world.teleporters.has(k) && !this.liquidOn(x, y) && !world.ground.get(k)?.inventory.items.length;
            });
            const cells = free.length;
            let laid = 0;
            for (const {id, per, items} of litter) {
                const rng = this.rngFor('litter', id);
                for (let n = Math.round(cells / per); n > 0 && free.length; n--) {
                    // (Taken out: the last put in its place)
                    const i = Math.floor(rng() * free.length), [x, y] = free[i], last = free.pop();
                    if (i < free.length) free[i] = last;
                    this.rollItems(this.groundAt(x, y, true), items, rng);
                    this.tidyGround(x, y); // (nothing rolled)
                    laid++;
                }
            }
            this.world.changed();
            return laid;
        }
    });
})(hc);
