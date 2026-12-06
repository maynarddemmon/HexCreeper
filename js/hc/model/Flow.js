/*  Flow (a module included in Game): liquid spilled on open ground runs downhill and
    spreads, leaving a film on each cell it's on, and dries, once a turn in the maps in
    play (see flowStep).
    
    What runs is what lies on a cell but its loose materials (see Terrain.mixAt), as one
    liquid, each part in its share (what's dissolved in it going along). Its level is the
    cell's top, with the loose material on it, and the liquid over what the cell soaks up:
    its floor's material's soaks (mm: dirt 2), and its loose material's (a share of its
    depth: gravel a tenth). A cell holds that, and the liquid's film (mm, its fluids', by
    their shares: water 0.2), which doesn't run (see Items.js, FLUID_FLOW). Each turn, every
    settling cell gives what it has above that to the lower open cells round it, a seventh
    of each difference in level, times its liquid's flow (a share: water 1, thicker
    liquids less), all from where things stood at the start of the step: so a cell next to
    six lower ones levels with them in a turn, and nothing overshoots. Down a slope all but
    its film runs on, a cell a turn; on the level it spreads till what's left is film. A
    hole swallows what runs into it; nothing runs into a wall, past a map's edge or onto a
    cell not made yet (see GameMap.isMade). Then each fluid on a settling cell that dries
    goes by its kind's evaporates (mm a hundred turns: water 0.2), part by part, so salt
    water leaves its salt.
    
    The settling cells (World.settling, saved with their maps) are those with spilled
    liquid still running or drying: a cell joins when liquid's put on it in play (see
    Terrain.addToMix: poured, bled, left by a fixture) or runs onto it, or the ground next
    to it changes (a wall broken: see settleAround); it leaves once it gives less than
    SETTLED in a turn and nothing on it dries. What a generator lays down (streams, pools,
    mud: see Terrain.makeGround) is still: it never runs or dries, and takes in what runs
    onto it. */
(pkg => {
    'use strict';
    
    const {hex:{dirs:DIRS}, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        
        PER_STEP = 1000 / STEPS, // mm in a step of height
        SETTLED = 0.01,          // a cell gives less than this, in mm, and it's settled
        TRACE = 1e-3,            // less of a part than this, in mL, is gone
        
        perMm = () => pkg.TERRAIN_CELL_AREA * 1000, // mL a mm deep on a cell
        
        /*  The liquid in mix ({part:mL}): its parts but the loose materials, {parts (those
            parts, {part:mL}), ml (all of them), film (mm) and flow (its fluids', by their
            shares: see Items.js, FLUID_FLOW)}; or null if no fluid's there (what was
            dissolved, dried, stays put). */
        liquidOf = mix => {
            const parts = {};
            let ml = 0, fluids = 0, film = 0, flow = 0;
            for (const [part, has] of Object.entries(mix ?? {})) {
                const kind = pkg.items.get(part);
                if (kind?.loose || !(has > 0)) continue;
                parts[part] = has;
                ml += has;
                if (kind?.fluid) {
                    fluids += has;
                    film += has * kind.film;
                    flow += has * kind.flow;
                }
            }
            return fluids > 0 ? {parts, ml, film:film / fluids, flow:flow / fluids} : null;
        };
    
    pkg.Flow = new JS.Module('Flow', {
        /*  Cell (x, y) has had liquid put on it: it settles (see above), unless it's still,
            or no open ground, or there's no liquid there. */
        settle: function(x, y) {
            const t = this.terrainAt(x, y);
            if (t && !t.still && this.isGroundRecord(t) && liquidOf(t.mix)) this.world.settling.add(this.key(x, y));
        },
        
        /*  The ground at (x, y) has changed: what's spilled round it settles again. */
        settleAround: function(x, y) {
            for (const [dx, dy] of DIRS) this.settle(x + dx, y + dy);
        },
        
        /*  How cell (x, y) lies, for flowStep, or null if nothing runs onto it (a wall,
            past its map's edge, a cell not made yet): {t (its record, or null: plain
            ground), hole, level (mm from its map's base: see above), mix (what lies on it,
            {part:mL}, a copy), soak (mm it soaks up)}. */
        flowCell: function(x, y) {
            const m = this.mapAt(x, y);
            if (!m?.isMade(x, y)) return null;
            const t = this.terrainAt(x, y),
                kind = m.classOf(t);
            if (kind === 'wall') return null;
            if (kind === 'hole') return {t, hole:true, level:t.top * PER_STEP};
            const mix = this.mixAt(x, y),
                mm = perMm(),
                column = pkg.solids.get(t?.solid ?? m.tileGenerator?.attrs.baseSolid);
            let loose = 0, liquid = 0, soak = column?.material.soaks ?? 0;
            for (const [part, has] of Object.entries(mix)) {
                const k = pkg.items.get(part);
                if (k?.loose) {
                    loose += has / mm;
                    soak += has / mm * k.soaks;
                } else {
                    liquid += has / mm;
                }
            }
            return {t, hole:false, level:(t?.top ?? 0) * PER_STEP + loose + Math.max(0, liquid - soak), mix, soak};
        },
        
        /*  A turn's flow (see above), in the maps live (in play: see Game.liveMaps): what's
            on each settling cell runs, then what dries there goes. */
        flowStep: function(live) {
            const settling = this.world.settling;
            if (!settling.size) return;
            const mm = perMm(),
                inPlay = new Set(live),
                // What's to lie on each cell that changes: key -> {x, y, t (its record now),
                // mix}
                after = new Map(),
                mixAfter = (k, x, y, c) => {
                    let a = after.get(k);
                    if (!a) after.set(k, a = {x, y, t:c.t, mix:c.mix});
                    return a.mix;
                },
                cells = [],      // the settling cells in play: [key, x, y, how it lies, its liquid]
                gave = new Set(),  // the keys of those that gave some
                gained = new Set(); // the keys of the cells it ran onto (not still)
            for (const k of settling) {
                const [x, y] = pkg.keyCell(k), m = this.mapAt(x, y);
                // (Its map not in play: it waits)
                if (m && !inPlay.has(m)) continue;
                const c = m ? this.flowCell(x, y) : null,
                    liquid = c && !c.hole && !c.t?.still ? liquidOf(c.mix) : null;
                if (liquid) {
                    cells.push([k, x, y, c, liquid]);
                } else {
                    settling.delete(k);
                }
            }
            // What runs, from where things stand
            for (const [k, x, y, c, liquid] of cells) {
                const give = liquid.ml / mm - c.soak - liquid.film;
                if (give < SETTLED) continue;
                const lower = [];
                let total = 0;
                for (const [dx, dy] of DIRS) {
                    const n = this.flowCell(x + dx, y + dy);
                    if (n && n.level < c.level) {
                        const q = (c.level - n.level) / 7 * liquid.flow;
                        lower.push([x + dx, y + dy, n, q]);
                        total += q;
                    }
                }
                const share = total > 0 ? Math.min(1, give / total) : 0;
                if (total * share < SETTLED) continue;
                gave.add(k);
                const from = mixAfter(k, x, y, c);
                for (const [nx, ny, n, q] of lower) {
                    const nk = this.key(nx, ny),
                        // (A hole swallows it)
                        to = n.hole ? null : mixAfter(nk, nx, ny, n),
                        ml = q * share * mm;
                    for (const [part, has] of Object.entries(liquid.parts)) {
                        const v = ml * has / liquid.ml;
                        from[part] -= v;
                        if (to) to[part] = (to[part] ?? 0) + v;
                    }
                    if (to && !n.t?.still) gained.add(nk);
                }
            }
            // What dries, part by part; and the cells that have settled
            for (const [k, x, y, c] of cells) {
                const mix = after.get(k)?.mix ?? c.mix;
                let dries = false;
                for (const [part, has] of Object.entries(mix)) {
                    const rate = pkg.items.get(part)?.evaporates;
                    if (rate && has > TRACE) {
                        mix[part] = has - rate / 100 * mm;
                        dries = true;
                    }
                }
                if (dries && !after.has(k)) after.set(k, {x, y, t:c.t, mix});
                if (!gave.has(k) && !Object.entries(mix).some(([part, has]) =>
                    has > TRACE && pkg.items.get(part)?.evaporates)) settling.delete(k);
            }
            // (Each record replaced: see Terrain.js)
            for (const [k, {x, y, t, mix}] of after) {
                for (const part of Object.keys(mix)) if (!(mix[part] > TRACE)) delete mix[part];
                this.world.terrain.set(k, this.makeTerrain(x, y, {...t, mix}));
            }
            for (const k of gained) settling.add(k);
        }
    });
})(hc);
