/*  What lights the caves from the start (a module included in Game; Maynard, 12-30: "some glowing
    lichen scattered about the first two cavern levels... torches in sconces and perhaps a brazier
    in the larger caves"), and the torches carried by those that live there and don't see in the
    dark (the goblins and the orcs).
    
    A map file's "lights" says what stands about it, {fixture kind:{per, patch}}: one for so many
    open cells, or patches of [least, most] of them, side by side. Each goes, as the map's made, by
    rolls of its own, on open ground that can be walked to, with nothing on it: one drawn on a
    wall (its shape "sconce") by a wall, facing it; one that's in the way, only where there's
    clear floor ROOM cells round it, as in the larger caves; and the rest anywhere. None on what
    shuts a way (each kind's scattered, APART from the last of its kind).
    
    A band of enemies that comes into a dark place (less light than DIM), and has those in it that
    don't see in the dark, has a burning torch for each SHARE of them, in a hand that's free, or
    instead of a sack (none, if all of them need both hands for their weapons). Theirs don't burn out (they light another from the last), but go out as
    whoever had it falls. */
(pkg => {
    'use strict';
    
    const {isObj, hex} = pkg,
        ANYWHERE = 400,     // how far from the way in a cell can be, at most (steps)
        ROOM = 2,
        APART = 6,
        DIM = 0.5,
        SHARE = 4,
        TORCH = 'burning_torch',
        isPatch = v => Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n >= 1) && v[0] <= v[1];
    
    /*  A map file's "lights", v, made usable: [{kind, per, patch}], [] without any; where names the
        map, to say what's wrong. */
    pkg.parseLightsOf = (v, where) => {
        if (v === undefined) return [];
        const ok = isObj(v) && Object.entries(v).every(([kind, l]) => pkg.fixtures.get(kind) && l?.per > 0 && (l.patch === undefined || isPatch(l.patch)));
        if (!ok) console.warn(where, 'lights should be {fixture kind:{per (cells, above 0), patch ([least, most], if given)}}');
        return ok ? Object.entries(v).map(([kind, {per, patch = [1, 1]}]) => ({kind, per, patch:[...patch]})) : [];
    };
    
    pkg.CaveLights = new JS.Module('CaveLights', {
        /*  Map m has just been made: what lights it from the start is put about it (see above).
            Returns how many fixtures. */
        layLights: function(m) {
            const lights = m.def?.lights ?? [], {world} = this;
            if (!lights.length) return 0;
            const home = {x:m.origin[0], y:m.origin[1]};
            m._walkable ??= [...this.distanceField([home], ANYWHERE).keys()].map(pkg.keyCell); // (see Spawners.cellsAbroad)
            const clear = (x, y) => {
                    const k = this.key(x, y);
                    return m.has(x, y) && m.isMade(x, y) && this.isOpen(x, y) && !this.floorDoes(x, y) && !world.fixtures.has(k) && !world.board.has(k) &&
                        !world.nearBridges.has(k) && !world.teleporters.has(k) && !this.liquidOn(x, y) && !world.ground.get(k)?.inventory.items.length;
                },
                free = m._walkable.filter(([x, y]) => clear(x, y)), wallsBy = ([x, y]) => [0, 1, 2, 3, 4, 5].filter(d => {
                    const wall = this.wallAt(x + hex.dirs[d][0], y + hex.dirs[d][1]);
                    return wall && wall.solid !== pkg.bridges.BRIDGE_SOLID;
                });
            let n = 0;
            for (const {kind:id, per, patch} of lights) {
                const kind = pkg.fixtures.get(id), rng = this.rngFor('lights', id), laid = [],
                    sconce = kind.shape === 'sconce', blocks = typeof kind.moveCost === 'number' && !(kind.moveCost > 0),
                    fits = ([x, y]) => clear(x, y) && laid.every(f => pkg.hexDist(f, {x, y}) >= APART) &&
                        (sconce ? wallsBy([x, y]).length > 0 : !blocks || hex.disk(x, y, ROOM).every(c => clear(c.x, c.y))),
                    put = (x, y) => {
                        const f = this.makeFixture(x, y, id, rng);
                        if (sconce) f.facing = (walls => walls[Math.floor(rng() * walls.length)])(wallsBy([x, y]));
                        world.fixtures.set(this.key(x, y), f);
                        n++;
                    },
                    // (In any order: as many tries as there are cells, at most)
                    cells = [...free];
                for (let i = Math.round(free.length / per); i > 0 && cells.length;) {
                    const at = Math.floor(rng() * cells.length), c = cells[at], last = cells.pop();
                    if (at < cells.length) cells[at] = last;
                    if (!fits(c)) continue;
                    i--;
                    laid.push({x:c[0], y:c[1]});
                    let edge = [c];
                    for (let left = pkg.rollBetween(...patch, rng); left > 0 && edge.length; left--) {
                        const [x, y] = edge.splice(Math.floor(rng() * edge.length), 1)[0];
                        put(x, y);
                        edge = edge.concat(this.neighbors(x, y)).filter(([ex, ey]) => clear(ex, ey));
                    }
                }
            }
            world.changed();
            return n;
        },
        
        /*  Enemies pieces, a band just come, have the torches they need (see above). */
        bringTorches: function(pieces) {
            const [first] = pieces;
            if (!first || !pkg.items.get(TORCH) || this.ambientOf(this.mapAt(first.x, first.y)) >= DIM) return;
            const blind = pieces.filter(p => !(this.nightEyes(p).dark > 0) && this.isHanded(p));
            let need = Math.ceil(blind.length / SHARE);
            for (const spare of [false, true]) {
                for (const p of blind) {
                    if (need <= 0) return;
                    if (!this.lightOf(p) && this._holdTorch(p, spare)) need--;
                }
            }
        },
        
        /*  Whether piece p has a hand to hold something in (free or not). */
        isHanded: function(p) {return this.freeHands(p).length > 0 || this.wornItems(p).some(it => this.inHand(it));},
        
        /** @private Enemy p has a burning torch in a free hand, or with spare, in place of a sack it
            holds (what was in that, on it). Returns whether it could. */
        _holdTorch: function(p, spare) {
            if (spare && !this.freeHands(p).length) {
                const sack = p.inventory.items.find(it => this.inHand(it) && this.itemKind(it).inventory && !this.itemKind(it).equip?.damage);
                if (!sack) return false;
                p.inventory.items.splice(p.inventory.items.indexOf(sack), 1);
                for (const it of sack.inventory?.items ?? []) this.addItem(p, it, true);
            }
            if (!this.freeHands(p).length) return false;
            this.stow(p, this.makeItem(TORCH), {hold:true});
            this.relight();
            return true;
        },
        
        /*  Whether burning torch it, run out, is held by an enemy, who lights another from it (see
            above). */
        lightsAnother: function(it) {
            if (!this.isLit(it) || this.whereItem(it)?.top?.owner !== 'enemy') return false;
            this.startDecay(it);
            return true;
        }
    });
})(hc);
