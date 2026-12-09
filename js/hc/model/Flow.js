/*  Flow (a module included in Game): liquid spilled on open ground runs downhill and
    spreads, leaving a film on each cell it's on, and dries, once a turn in the maps in
    play (see flowStep).
    
    What runs is what lies on a cell but its loose materials (see Terrain.mixAt), as one
    liquid, each part in its share (what's dissolved in it going along). Its ground is the
    cell's top, with the loose material on it; its level, that and the liquid over what the
    cell soaks up: its floor's material's soaks (mm: dirt 2), and its loose material's (a
    share of its depth: gravel a tenth). A cell holds that, and more: toward each cell next
    to it, a hold (see holdToward): on the level, as much as covers it all as it's drawn
    (its liquid's full, mm, its fluids', by their shares: water 1; see items.json5's
    spill), less the further that cell's ground drops below its own, down to the liquid's
    film (water 0.2) at a drop of the spillHoldDrop rule's (meters) or more: so a spill
    fills the cell it's on before it runs on across the level, and runs on down a slope
    leaving less behind the steeper it is. Each turn, every settling cell gives what it has
    above its hold toward each lower open cell round it to that cell, a seventh of each
    difference in level, times its liquid's flow (a share: water 1, thicker liquids less),
    the cells it holds most toward first (those holding as much, sharing), all from where
    things stood at the start of the step: so nothing overshoots, and no cell is left with
    less than its hold toward any it gave to. A hole swallows what runs into it; nothing
    runs into a wall, past a map's edge or onto a cell not made yet (see
    GameMap.isMade). Then each fluid on a settling cell that dries
    goes by its kind's evaporates (mm a hundred turns: water 0.2), part by part, so salt
    water leaves its salt.
    
    The settling cells (World.settling, saved with their maps) are those with spilled
    liquid still running or drying: a cell joins when liquid's put on it in play (see
    Terrain.addToMix: poured, bled, left by a fixture) or runs onto it, or the ground next
    to it changes (a wall broken: see settleAround); it leaves once it gives less than
    SETTLED in a turn and nothing on it dries. What a generator lays down still (streams,
    mud: see Terrain.makeGround, MapCells.setSurface) never runs or dries, and takes in what
    runs onto it; its pools run, lying level in their basins.
    
    Running water (stage 4c: see claude/terrain-stage4c-running-water.md)
    A map has buffers (GameMap.buffers, from its file's "buffers": {name:{fluid:mL}}, saved
    as they are), each a store of one pure fluid, with no upper limit: a buffer named for a
    fluid (water) is that fluid's default. Each turn, before the flow (see waterworksStep),
    each generator (a spring: a fixture whose kind has a spring, see Fixtures.js) puts up
    to its rate of its buffer's fluid on its cell, as much as the buffer has (an empty one
    gives nothing), and each drain takes up to its rate of what lies on its cell. What a
    sink takes (a drain's, what a hole swallows, what dries: see bufferInto) goes, fluid
    by fluid, into its own buffer if it's of that fluid, else that fluid's default, else
    any buffer of that fluid, else it's gone. */
(pkg => {
    'use strict';
    
    const {hex:{dirs:DIRS}, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        
        PER_STEP = 1000 / STEPS, // mm in a step of height
        SETTLED = 0.01,          // a cell gives less than this, in mm, and it's settled
        TRACE = 1e-3,            // less of a part than this, in mL, is gone
        SETTLE_TURNS = 500,      // the most turns a map just made runs for (see settleSpills)
        SPRING_SETTLE_TURNS = 30, // ...with springs, which keep it running
        UNDRAWN_FULL = 1,        // the full (mm) of a fluid with no spill (see liquidOf)
        
        perMm = () => pkg.TERRAIN_CELL_AREA * 1000, // mL a mm deep on a cell
        
        /*  Buffers of fluids for running water ({name:{fluid:mL}}: see above) as a map's file
            has them: {name:{fluid, ml}}, those that make sense (one fluid, at least 0 mL),
            the rest warned of. */
        parseBuffers = (v, where) => {
            if (v === undefined) return {};
            if (!pkg.isObj(v)) {
                console.warn(where, 'buffers must be {name:{fluid:mL}}');
                return {};
            }
            const out = {};
            for (const [name, b] of Object.entries(v)) {
                const parts = pkg.isObj(b) ? Object.entries(b) : [];
                if (parts.length === 1 && pkg.items.get(parts[0][0])?.fluid && Number.isFinite(parts[0][1]) && parts[0][1] >= 0) {
                    out[name] = {fluid:parts[0][0], ml:parts[0][1]};
                } else {
                    console.warn(where, 'buffer', name, 'left out: it must be one fluid, so many mL');
                }
            }
            return out;
        },
        
        /*  The liquid in mix ({part:mL}): its parts but the loose materials, {parts (those
            parts, {part:mL}), ml (all of them), film, full (mm) and flow (its fluids', by
            their shares: see Items.js, FLUID_FLOW; full, its spill's, UNDRAWN_FULL for one
            with none)}; or null if no fluid's there (what was dissolved, dried, stays put). */
        liquidOf = mix => {
            const parts = {};
            let ml = 0, fluids = 0, film = 0, full = 0, flow = 0;
            for (const [part, has] of Object.entries(mix ?? {})) {
                const kind = pkg.items.get(part);
                if (kind?.loose || !(has > 0)) continue;
                parts[part] = has;
                ml += has;
                if (kind?.fluid) {
                    fluids += has;
                    film += has * kind.film;
                    full += has * (kind.spill?.full ?? UNDRAWN_FULL);
                    flow += has * kind.flow;
                }
            }
            return fluids > 0 ? {parts, ml, film:film / fluids, full:full / fluids, flow:flow / fluids} : null;
        },
        
        /*  How much of liquid (see liquidOf) a cell lying as c does (see flowCell) holds,
            in mm over what it soaks up, toward a cell lying as n next to it: its full on
            the level (or where n's higher), less in a line the further n's ground drops
            below c's, to its film at a drop of drop meters (the spillHoldDrop rule) or more;
            never less than its film. */
        holdToward = (c, n, liquid, drop) => {
            const fall = Math.max(0, c.ground - n.ground) / 1000,
                share = drop > 0 ? 1 - Math.min(1, fall / drop) : fall > 0 ? 0 : 1;
            return Math.max(liquid.film, liquid.full * share);
        };
    
    pkg.parseBuffers = parseBuffers;
    
    pkg.Flow = new JS.Module('Flow', {
        // ---- Running water (see above) ----
        /*  ml mL of fluid goes into map m's buffers (see above): into the one named name, if
            it's of fluid, else fluid's default, else any of fluid. Returns the buffer's name,
            or null if there's none (it's gone). */
        bufferInto: function(m, fluid, ml, name = null) {
            if (!m || !(ml > 0)) return null;
            const own = name !== null ? m.buffers.get(name) : null,
                [to, b] = own?.fluid === fluid ? [name, own] :
                    m.buffers.get(fluid)?.fluid === fluid ? [fluid, m.buffers.get(fluid)] :
                    [...m.buffers].find(([, b]) => b.fluid === fluid) ?? [null, null];
            if (b) b.ml += ml;
            return to;
        },
        
        /*  Before a turn's flow, in the maps live: each spring puts up to its rate of its
            buffer's fluid on its cell, as much as the buffer has; each drain takes up to its
            rate of the fluids on its cell into its buffer (see above). A spring's or drain's
            rate and buffer are its own (f.rate, f.buffer), else its kind's rate (and no
            buffer: a spring with none gives nothing). */
        waterworksStep: function(live) {
            for (const m of live) {
                for (const f of [...m.own(m.fixtures)]) {
                    const kind = this.fixtureType(f);
                    if (kind.spring) {
                        const b = m.buffers.get(f.buffer),
                            ml = b ? Math.min(f.rate ?? kind.spring.rate, b.ml) : 0;
                        if (ml > TRACE && this.mixAt(f.x, f.y)) {
                            b.ml -= ml;
                            this.addToMix(f.x, f.y, {[b.fluid]:ml});
                        }
                    } else if (kind.drain) {
                        const taken = this.takeFluids(f.x, f.y, f.rate ?? kind.drain.rate);
                        for (const [fluid, ml] of Object.entries(taken)) this.bufferInto(m, fluid, ml, f.buffer ?? null);
                    }
                }
            }
        },
        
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
            ground), hole, ground and level (mm from its map's base: see above), mix (what
            lies on it, {part:mL}, a copy), soak (mm it soaks up), drop (its map's
            spillHoldDrop rule)}. */
        flowCell: function(x, y) {
            const m = this.mapAt(x, y);
            if (!m?.isMade(x, y)) return null;
            const t = this.terrainAt(x, y),
                kind = m.classOf(t);
            if (kind === 'wall') return null;
            if (kind === 'hole') return {t, hole:true, ground:t.top * PER_STEP, level:t.top * PER_STEP};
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
            const ground = (t?.top ?? 0) * PER_STEP + loose;
            return {t, hole:false, ground, level:ground + Math.max(0, liquid - soak), mix, soak,
                drop:m.rules.spillHoldDrop};
        },
        
        /*  Map m has just been made: what's liquid on it runs where it will, a turn's flow at
            a time (see flowStep), its springs and drains working (see waterworksStep), till
            nothing runs (or SETTLE_TURNS turns; SPRING_SETTLE_TURNS with springs, which never
            stop), so a pool that's next to lower ground (a pit, another pool's basin) has run
            into it, and a stream down its bed, before you get there. */
        settleSpills: function(m) {
            const turns = [...m.own(m.fixtures)].some(f => this.fixtureType(f).spring) ? SPRING_SETTLE_TURNS : SETTLE_TURNS;
            for (let i = 0; i < turns; i++) {
                this.waterworksStep([m]);
                if (!(this.flowStep([m]) > 0)) break;
            }
        },
        
        /*  A turn's flow (see above), in the maps live (in play: see Game.liveMaps): what's
            on each settling cell runs, then what dries there goes. Returns how many cells
            gave some. */
        flowStep: function(live) {
            const settling = this.world.settling;
            if (!settling.size) return 0;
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
                cells = [],      // the settling cells in play: [key, x, y, how it lies, its liquid, its map]
                // (What a sink takes goes to its map's buffers: see bufferInto)
                sunk = (m, part, ml) => this.bufferInto(m, part, ml),
                gave = new Set(),  // the keys of those that gave some
                gained = new Set(); // the keys of the cells it ran onto (not still)
            for (const k of settling) {
                const [x, y] = pkg.keyCell(k), m = this.mapAt(x, y);
                // (Its map not in play: it waits)
                if (m && !inPlay.has(m)) continue;
                const c = m ? this.flowCell(x, y) : null,
                    liquid = c && !c.hole && !c.t?.still ? liquidOf(c.mix) : null;
                if (liquid) {
                    cells.push([k, x, y, c, liquid, m]);
                } else {
                    settling.delete(k);
                }
            }
            // What runs, from where things stand
            for (const [k, x, y, c, liquid, m] of cells) {
                const depth = liquid.ml / mm - c.soak;
                if (depth - liquid.film < SETTLED) continue;
                // The lower cells round it, and how much it holds toward each, most first
                const lower = [];
                for (const [dx, dy] of DIRS) {
                    const n = this.flowCell(x + dx, y + dy);
                    if (n && n.level < c.level) {
                        lower.push({x:x + dx, y:y + dy, n, q:(c.level - n.level) / 7 * liquid.flow,
                            hold:holdToward(c, n, liquid, c.drop)});
                    }
                }
                lower.sort((a, b) => b.hold - a.hold);
                // (What it gives those it holds as much toward, together: what they'd take, or
                // as much of it as leaves it its hold, shared by what each would)
                let left = depth;
                for (let i = 0; i < lower.length;) {
                    let j = i, want = 0;
                    while (j < lower.length && lower[j].hold === lower[i].hold) want += lower[j++].q;
                    const can = Math.min(want, Math.max(0, left - lower[i].hold));
                    for (; i < j; i++) lower[i].give = want > 0 ? lower[i].q * can / want : 0;
                    left -= can;
                }
                if (depth - left < SETTLED) continue;
                gave.add(k);
                const from = mixAfter(k, x, y, c);
                for (const {x:nx, y:ny, n, give} of lower) {
                    if (!(give > 0)) continue;
                    const nk = this.key(nx, ny),
                        // (A hole swallows it)
                        to = n.hole ? null : mixAfter(nk, nx, ny, n),
                        ml = give * mm;
                    for (const [part, has] of Object.entries(liquid.parts)) {
                        const v = ml * has / liquid.ml;
                        from[part] -= v;
                        if (to) {
                            to[part] = (to[part] ?? 0) + v;
                        } else {
                            sunk(m, part, v);
                        }
                    }
                    if (to && !n.t?.still) gained.add(nk);
                }
            }
            // What dries, part by part; and the cells that have settled
            for (const [k, x, y, c, , m] of cells) {
                const mix = after.get(k)?.mix ?? c.mix;
                let dries = false;
                for (const [part, has] of Object.entries(mix)) {
                    const rate = pkg.items.get(part)?.evaporates;
                    if (rate && has > TRACE) {
                        const ml = Math.min(has, rate / 100 * mm);
                        mix[part] = has - ml;
                        sunk(m, part, ml);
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
            return gave.size;
        }
    });
})(hc);
