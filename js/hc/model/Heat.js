/*  Heat and cold (a module included in Game; Maynard, 12-22).
    Heat is what a hot liquid does to a piece beside it, not in it. A fluid that radiates (data/items.json5: lava) hurts a piece at
    each turn's end for each cell of it on the six round the piece's, and for its own, if
    it's on a bridge over some: enough of it to cover the cell, its level no more than
    REACH above or below where the piece stands. A piece in what hurts (see
    Swimming.liquidHarms) has that to bear, not this.
    Cold is what a surface that hurts (data/environs.json5: ice, a frozen stream; not
    frost) does to a piece on it, not beside it, nor on a bridge over it.
    Both are a harm as any other (see Harms.js): all of it together, less the piece's
    resistance. What follows, and "heat" in the code, is of either.
    
    A piece knows it's hot, and puts up with a little: heat is kept apart from a cell's
    other harm (see Risks.riskAt), so routes go round by a cooler way if it isn't much
    further, but don't stop at it, and Go to and Explore go on through it till a piece is
    down to half its HP (see AutoPilot). Enemies weigh it as they do any harm, and none
    spawns or wanders where it is.
    
    This is to go once cells have temperatures of their own (Maynard, 12-22: long term,
    with the gases; what's hot or cold to a creature is still to be worked out): then what's
    beside lava is hot for being next to it, and heatOn asks how hot (or cold) the cell is,
    and what that is to the piece. All else asks heatOn. */
(pkg => {
    'use strict';
    
    const {TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        REACH = 2 * STEPS, // how far above or below a liquid's level its heat is felt, steps
        NONE = Object.freeze([]);
    
    pkg.Heat = new JS.Module('Heat', {
        /*  The heat and cold on cell (x, y), as a harm (see Harms.js, for harmParts and
            expectedHarm): [{by (the fluid's or surface's id), name (its name), cold (whether
            it's the surface's), hurts, scale (how many cells of it: see above)}], one for
            each fluid that radiates there, and the surface there if it hurts; none, []. */
        heatOn: function(x, y) {
            let out = NONE, at = null;
            const from = (cx, cy) => {
                const t = this.terrainAt(cx, cy);
                if (!t?.mix || this.isWallRecord(t)) return;
                for (const id of Object.keys(t.mix)) {
                    const kind = pkg.items.get(id);
                    if (!kind?.radiates) continue;
                    const mm = t.mix[id] / PER_MM;
                    if (mm < (kind.spill?.full ?? 1)) continue;
                    at ??= this.standingTop(x, y);
                    if (Math.abs((t.top ?? 0) + mm * STEPS / 1000 - at) > REACH) continue;
                    const had = out.find(h => h.by === id);
                    if (had) had.scale++; else out = [...out, {by:id, name:kind.name, cold:false, hurts:kind.radiates, scale:1}];
                }
            };
            for (const [nx, ny] of this.neighbors(x, y)) from(nx, ny);
            if (this.rampAt(x, y)) {
                from(x, y);
            } else {
                const s = this.surfaceAt(x, y);
                if (s?.hurts) out = [...out, {by:s.id, name:s.name.toLowerCase(), cold:true, hurts:s.hurts, scale:1}];
            }
            return out.length && this.liquidHarms(x, y) ? NONE : out;
        },
        
        /*  Piece p takes the heat and cold on its cell (see above), at a turn's end. Logged, unless
            it's too little to (see Harms.harmParts: the minHarm rule). Returns the HP it
            took, and adds them to heatTaken (see AutoPilot). */
        feelHeat: function(p) {
            const heat = this.pieces.has(p.id) && !this.over ? this.heatOn(p.x, p.y) : NONE;
            if (!heat.length) return 0;
            const harm = this.harmParts(p, heat);
            if (!(harm.total > 0)) return 0;
            this.logCombat({kind:'heat', d:this.whoOf(p), dmg:Math.round(harm.total * 100) / 100,
                from:heat.map(h => [h.cold ? 'cold' : 'heat', h.name])});
            (this.heatTaken ??= new Map()).set(p.id, (this.heatTaken.get(p.id) ?? 0) + harm.total);
            // (A burn or frostbite, not a cut: it doesn't bleed)
            this.dealHarm(p, harm, {bleeds:false});
            return harm.total;
        }
    });
})(hc);
