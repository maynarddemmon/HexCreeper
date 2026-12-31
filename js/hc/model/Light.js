/*  How light it is on each cell, and how far off that lets it be seen (a module included in
    Game; Maynard, 12-30: "real consequences to not having a light source").
    
    A cell's light is from 0, pitch black, to 1, broad day (see lightAt): its map's own (a
    map file's "light"; under the sky, by the time of day), and what the lights near it add:
    what a fixture gives off (its glow), what lies there that glows, or is spilled there (lava),
    a fire, and what a piece carries, yours or an enemy's. A light is as bright as its glow's
    strength says (BRIGHT times it, 1 at most), hardly less for most of its radius, and gone a
    hex past it. It goes from cell to cell, so round a corner, but not through what can't be
    seen through; what a piece carries, through a level bridge too.
    
    How far off a cell can be seen is the sightReach rule's, of its light and how far the
    piece that's looking sees (its visionRadius: see Sight.visionOf). So it's the light on what's
    looked at that counts, not on who's looking: a fire's seen from far across the dark, and so
    are you, with a lantern, by them (see Stealth.noticeChance).
    
    Some see better in the dark (traits: see Traits.js): to one with dimSight, what light there is
    is so many times as bright; to one with darkSight, nothing's darker than so many %. */
(pkg => {
    'use strict';
    
    const {hex:{dirs:DIRS}, clamp} = pkg,
        SHOWS = 0.1,    // how much lighter what a piece carries makes it, at least, to give it away
        BRIGHT = 1.35,  // how bright a light is for each of its glow's strength
        FIRE_LEAST = 6, // less of a fire than this (%) gives none (as it's drawn: see RenderGL.js, FLAME)
        COVERED = 0.5,  // how much of its cell what's spilled there covers, at least, to light it
        STEPS = 40,     // how finely light's told apart (see reachesOf)
        none = {at:new Map(), most:0};
    
    pkg.Light = new JS.Module('Light', {
        /*  How light map m is of itself, 0 to 1. */
        ambientOf: function(m) {
            return m ? m.daylight ? m.light * pkg.skyOf(this.turn).level : m.light : 1;
        },
        
        /*  How light it is on cell (x, y), 0 to 1 (see above). */
        lightAt: function(x, y) {
            const m = this.mapAt(x, y), own = this.ambientOf(m);
            if (own >= 1) return 1;
            const k = this.key(x, y), glow = Math.max(this._lightsOf(m).at.get(k) ?? 0, this._carried().at.get(k) ?? 0);
            return 1 - (1 - own) * (1 - glow);
        },
        
        /*  What changes whenever how light it is somewhere may have: for what's worked out from
            it to know when to work it out again. */
        lightKey: function() {
            return this._stillKey() + '|' + this._carriers().map(({p}) => p.x + ',' + p.y).join(';');
        },
        
        /*  How the light may be other than by what's carried from place to place: something done,
            a turn gone by, or what's on the cells. */
        _stillKey: function() {
            const {looks, airs} = this.world;
            return looks + '|' + airs + '|' + this.turn + '|' + (this.lit ?? 0);
        },
        
        /*  What gives light may have changed, but not where it is, or the terrain: a lantern
            taken up, lit or put out, say. */
        relight: function() {this.lit = (this.lit ?? 0) + 1;},
        
        /** @private The pieces that carry a light, [{p, glow}] (see Equipment.lightOf). */
        _carriers: function() {
            const key = this._stillKey() + '|' + this.pieces.size;
            if (this._carrying?.key !== key) {
                const list = [];
                for (const p of this.pieces.values()) {
                    const glow = this.lightOf(p);
                    if (glow) list.push({p, glow});
                }
                this._carrying = {key, list};
            }
            return this._carrying.list;
        },
        
        /** @private The light of what pieces carry: {at (key -> how bright, 0 to 1), most (the
            brightest)}. */
        _carried: function() {
            const list = this._carriers();
            if (!list.length) return none;
            const key = this.lightKey();
            if (this._carriedLight?.key !== key) {
                const at = new Map();
                for (const {p, glow} of list) this._shine([p], glow.radius, glow.strength, at);
                this._carriedLight = {key, at, most:Math.max(...at.values())};
            }
            return this._carriedLight;
        },
        
        /*  Whether piece p is given away by a light it carries (Maynard, 12-30: "you can't really
            be stealthy"): one that shows, so not by broad day, or next to a brazier. */
        shinesOut: function(p) {
            const glow = this.lightOf(p);
            if (!glow) return false;
            const m = this.mapAt(p.x, p.y), still = this._lightsOf(m).at.get(this.key(p.x, p.y)) ?? 0;
            return (1 - this.ambientOf(m)) * (Math.min(1, glow.strength * BRIGHT) - still) >= SHOWS;
        },
        
        /** @private The light of what's in map m (see _carried): its fixtures, what lies or is
            spilled there, and its fires. */
        _lightsOf: function(m) {
            const key = this._stillKey();
            if (m._lights?.key === key) return m._lights;
            const at = new Map(), {world} = this,
                // (Those alike together, however many cells of lava: "radius|strength" -> cells)
                alike = new Map(),
                add = (c, {radius, strength}, share = 1) => {
                    const s = strength * share, k = radius + '|' + s;
                    if (!(s > 0)) return;
                    if (!alike.has(k)) alike.set(k, {radius, strength:s, cells:[]});
                    alike.get(k).cells.push(c);
                };
            for (const f of m.own(world.fixtures)) {
                if (!this.fixtureType(f).glow.length) continue;
                const glow = this.glowOf(f);
                if (glow) add(f, glow, glow.wave ? pkg.glowLevel(glow.wave, this.turn) : 1);
            }
            for (const h of m.own(world.ground)) {
                for (const it of h.inventory.items) {
                    const glow = this.itemGlow(it);
                    if (glow) add(h, glow);
                }
            }
            const glowing = pkg.items.list().filter(i => i.fluid && i.glow);
            if (glowing.length) {
                for (const t of m.own(world.terrain)) {
                    if (!t.mix) continue;
                    for (const {id, glow, spill} of glowing) {
                        if (t.mix[id] > 0 && t.mix[id] / (pkg.TERRAIN_CELL_AREA * 1000) >= COVERED * (spill?.full ?? 1)) add(t, glow);
                    }
                }
            }
            for (const c of world.gases.values()) {
                if (world.mapAt(c.x, c.y) !== m) continue;
                for (const [id, n] of Object.entries(c.parts)) {
                    const {flame} = pkg.gases.get(id) ?? {};
                    if (flame && n >= FIRE_LEAST) add(c, flame, Math.sqrt(Math.min(1, n / 100)));
                }
            }
            for (const {cells, radius, strength} of alike.values()) this._shine(cells, radius, strength, at);
            return m._lights = {key, at, most:Math.max(0, ...alike.values().map(a => Math.min(1, a.strength * BRIGHT)))};
        },
        
        /** @private Lights of this radius and strength on each of cells ([{x, y}]) light what's
            round them, in at (key -> how bright: the brightest there): see above. */
        _shine: function(cells, radius, strength, at) {
            const bright = Math.min(1, strength * BRIGHT), done = new Set();
            let edge = [];
            for (const {x, y} of cells) {
                const k = this.key(x, y);
                if (done.has(k)) continue;
                done.add(k);
                edge.push([x, y, k]);
            }
            for (let d = 0; edge.length && d < radius + 1; d++) {
                const here = bright * Math.sqrt(1 - (d / (radius + 1)) ** 2), next = [];
                for (const [x, y, k] of edge) {
                    if (!(at.get(k) >= here)) at.set(k, here);
                    if (d > 0 && this.seeThrough(x, y) <= 0) continue;
                    for (const [nx, ny] of this.nearBridge(x, y) ? this.neighbors(x, y) : DIRS.map(([dx, dy]) => [x + dx, y + dy])) {
                        const n = this.key(nx, ny);
                        if (done.has(n)) continue;
                        done.add(n);
                        next.push([nx, ny, n]);
                    }
                }
                edge = next;
            }
        },
        
        /*  How piece p sees in the dark: {dim (how many times as bright what light there is is to
            it), dark (how light the darkest is to it)} (see above). */
        nightEyes: function(p) {return {dim:Math.max(1, this.traitTimes(p, 'dimSight')), dark:this.traitSum(p, 'darkSight') / 100};},
        
        /*  How far off one that sees vision hexes (see Sight.visionOf), with such eyes (see
            nightEyes), can see a cell so light (0 to 1): light => hexes. */
        reachesOf: function(vision, {dim, dark}) {
            const {rules} = this.gameMap, rule = rules.sightReach, cache = this._reaches && this._reaches.rule === rule ? this._reaches : this._reaches = {rule, by:new Map()};
            let table = cache.by.get(vision);
            if (!table) {
                table = Array.from({length:STEPS + 1}, (_, i) => Math.max(1, Math.floor(this.rule('sightReach', {vision, light:i / STEPS})) || 0));
                cache.by.set(vision, table);
            }
            return light => table[Math.round(STEPS * clamp(Math.max(light * dim, dark), 0, 1))];
        },
        
        /*  How light the lightest cell is that a piece on map m might see, there or through a
            level bridge. */
        lightestNear: function(m) {
            return Math.max(...this.nearMaps(m).map(n => {
                const own = this.ambientOf(n);
                return own >= 1 ? 1 : 1 - (1 - own) * (1 - Math.max(this._lightsOf(n).most, this._carried().most));
            }));
        }
    });
})(hc);
