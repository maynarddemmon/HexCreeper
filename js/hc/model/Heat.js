/*  Heat, cold, foul footing and sharp footing (a module included in Game; Maynard, 12-22).
    Heat is what a hot liquid, or a fire (Maynard, 12-23: see Fires.js; a gas that radiates, for
    how much of it there is), does to a piece beside it, not in it. A fluid that radiates
    (data/items.json5: lava) hurts a piece at each turn's end for each cell of it on the six
    round the piece's, and for its own, if it's on a bridge over some: enough of it to cover the
    cell, its level no more than REACH above or below where the piece stands. A piece in what
    hurts (see Swimming.liquidHarms) has that to bear, not this.
    Cold is what a surface that hurts (data/environs.json5: ice, a frozen stream; not
    frost) does to a piece on it, not beside it, nor on a bridge over it.
    Foul footing is what a film of a liquid too thin to wade in does to a piece on it: a
    fluid with a touch (data/items.json5: ichor; "not hazardous enough in practice", a
    creeper's spilling to 0.8 mm, where its immersion came to nothing) does at least that
    much of a roll of its immersion, its share of the liquid's, where the liquid covers the
    cell, and as much less as it covers less; what its immersion does already, by its depth
    (see Swimming.immersionRolls), is taken off that, so deeper it's the immersion alone.
    All three are a harm as any other (see Harms.js): all of it together, less the piece's
    resistance. What follows, and "heat" in the code, is of any of them.
    
    Sharp footing is what a surface that cuts (data/environs.json5: broken obsidian; Maynard,
    12-23) does to a piece each time it steps or lands on it, less its armor and resistance,
    not for staying there, nor from a bridge over it (see cutsAt, cutStep). It's a harm of
    a cell's own, not heat: routes keep off it (see Risks.riskAt).
    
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
        HEIGHT = 1.7,      // how tall what's on a cell is taken to be, with no piece (a human's), meters
        NONE = Object.freeze([]);
    
    pkg.Heat = new JS.Module('Heat', {
        /*  The heat, cold and foul footing on cell (x, y) for piece p (a human, if not given),
            as a harm (see Harms.js, for harmParts and expectedHarm): [{by (the fluid's or
            surface's id), name (its name), how ('heat', 'cold' or 'touch'), hurts, scale (how
            many cells of it: see above; or its share of the liquid), times (how much of a
            roll)}], one for each fluid that radiates there, the surface there if it hurts,
            and each fluid with a touch; none, []. */
        heatOn: function(x, y, p = null) {
            const foul = this.foulOn(x, y, p);
            // (In a liquid that hurts, deeper than a film: that's what it has to bear)
            if (!foul.length && this.liquidHarms(x, y)) return NONE;
            let out = NONE, at = null;
            const add = (by, {name, radiates}, scale) => {
                const had = out.find(h => h.by === by);
                if (had) had.scale += scale; else out = [...out, {by, name, how:'heat', hurts:radiates, scale, times:1}];
            };
            const from = (cx, cy) => {
                // (A fire, for how hot it is: Maynard, 12-23, lava's and a fire's heat the same)
                for (const [id, n] of Object.entries(this.gasAt(cx, cy) ?? {})) {
                    const gas = pkg.gases.get(id);
                    if (gas?.radiates && n >= gas.at) add(id, gas, n / 100);
                }
                const t = this.terrainAt(cx, cy);
                if (!t?.mix || this.isWallRecord(t)) return;
                for (const id of Object.keys(t.mix)) {
                    const kind = pkg.items.get(id);
                    if (!kind?.radiates) continue;
                    const mm = t.mix[id] / PER_MM;
                    if (mm < (kind.spill?.full ?? 1)) continue;
                    at ??= this.standingTop(x, y);
                    if (Math.abs((t.top ?? 0) + this.world.liftTo(x, cx) + mm * STEPS / 1000 - at) > REACH) continue;
                    add(id, kind, 1);
                }
            };
            for (const [nx, ny] of this.neighbors(x, y)) from(nx, ny);
            if (this.rampAt(x, y)) {
                from(x, y);
            } else {
                const s = this.surfaceAt(x, y);
                if (s?.hurts) out = [...out, {by:s.id, name:s.name.toLowerCase(), how:'cold', hurts:s.hurts, scale:1, times:1}];
            }
            return foul.length ? [...out, ...foul] : out;
        },
        
        /*  Whether something on cell (x, y) radiates heat, or could with enough of it (see
            heatOn: to the cells next to it, or up from under a bridge). */
        givesHeat: function(x, y) {
            return Object.keys(this.gasAt(x, y) ?? {}).some(id => pkg.gases.get(id)?.radiates) ||
                Object.keys(this.terrainAt(x, y)?.mix ?? {}).some(id => pkg.items.get(id)?.radiates);
        },
        
        /*  What the surface on cell (x, y) does to a piece that steps onto it (see above), a
            harm, or null. */
        cutsAt: function(x, y) {
            const cuts = this.surfaceAt(x, y)?.cuts;
            return cuts && !this.rampAt(x, y) && !this.isWall(x, y) ? cuts : null;
        },
        
        /*  Piece p has just stepped or landed where it is: what's sharp there cuts it (see
            cutsAt), its armor stopping what it can. Logged, unless it all is. */
        cutStep: function(p) {
            const cuts = this.pieces.has(p.id) && !this.over ? this.cutsAt(p.x, p.y) : null;
            if (!cuts) return;
            const harm = this.harmParts(p, cuts, {armor:true});
            if (!(harm.total > 0)) return;
            this.logCombat({kind:'cut', d:this.whoOf(p), dmg:Math.round(harm.total * 100) / 100, on:this.surfaceAt(p.x, p.y).name.toLowerCase()});
            this.dealHarm(p, harm);
        },
        
        /*  The foul footing on cell (x, y), as heatOn gives it. */
        foulOn: function(x, y, p) {
            const liquid = this.liquidOn(x, y);
            if (!liquid || !this.liquidHarms(x, y)) return NONE;
            const all = pkg.Parts.total(liquid.fluids),
                rolls = p ? this.immersionRolls(p, liquid.mm) : Math.min(10, 10 * liquid.mm / 1000 / HEIGHT);
            return Object.entries(liquid.fluids).map(([id, ml]) => {
                const kind = pkg.items.get(id);
                return kind?.touch && {
                    by:id, name:kind.name, how:'touch', hurts:kind.immersion, scale:ml / all,
                    times:kind.touch * Math.min(1, liquid.mm / (kind.spill?.full ?? 1)) - rolls
                };
            }).filter(h => h?.times > 0);
        },
        
        /*  Piece p takes the heat, cold and foul footing on its cell (see above), at a turn's
            end. Logged, unless it's too little to (see Harms.harmParts: the minHarm rule).
            Returns the HP it took, and adds them to heatTaken (see AutoPilot). */
        feelHeat: function(p) {
            const heat = this.pieces.has(p.id) && !this.over ? this.heatOn(p.x, p.y, p) : NONE;
            if (!heat.length) return 0;
            const harm = this.harmParts(p, heat);
            if (!(harm.total > 0)) return 0;
            this.logCombat({kind:'heat', d:this.whoOf(p), dmg:Math.round(harm.total * 100) / 100,
                from:heat.map(h => [h.how, h.name])});
            (this.heatTaken ??= new Map()).set(p.id, (this.heatTaken.get(p.id) ?? 0) + harm.total);
            // (A burn or frostbite, not a cut: it doesn't bleed)
            this.dealHarm(p, harm, {bleeds:false});
            return harm.total;
        }
    });
})(hc);
