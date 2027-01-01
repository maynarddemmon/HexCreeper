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
    goes by its kind's evaporates (mm a hundred turns: water 0.2), part by part, leaving
    its residue if it has one (blood, dried blood: a loose material, that stays), and
    what's dissolved there comes to rest (see Liquids.balance): salt water drying leaves
    a crust of salt, water running onto it dissolves it again (see dryMix). Every map
    you've been to dries so, each turn, not only those in play (see dryStep: Maynard,
    12-13); what runs waits for its map to be in play.
    
    On a slide (see Slides.js) steep enough for anything to slide on, it runs down the way
    that slopes and nowhere else, all of it but its film, as many cells in a turn as anything
    dry would slide there, times its flow, wetting what it runs over (see slideRun).
    
    The settling cells (World.settling, saved with their maps) are those with spilled
    liquid still running or drying: a cell joins when liquid's put on it in play (see
    Terrain.addToMix: poured, bled, left by a fixture) or runs onto it, or the ground next
    to it changes (a wall broken: see settleAround); it leaves once it gives less than
    SETTLED in a turn and nothing on it dries (or no liquid's left). What a generator lays down
    still (streams, mud: see Terrain.makeGround, MapCells.setSurface) never runs or dries, and
    takes in what runs onto it; its pools run, lying level in their basins.
    
    Running water (stage 4c: see claude/terrain-stage4c-running-water.md)
    A map has buffers (GameMap.buffers, from its file's "buffers": {name:{fluid:mL}}, saved
    as they are), each a store of one pure fluid, with no upper limit: a buffer named for a
    fluid (water) is that fluid's default. Each turn, before the flow (see waterworksStep),
    each generator (a spring: a fixture whose kind has a spring, see Fixtures.js) puts up
    to its rate of its buffer's fluid on its cell, as much as the buffer has (an empty one
    gives nothing), and each drain takes up to its rate of what lies on its cell. What a
    sink takes (a drain's, what a hole swallows, what dries: see bufferInto) goes, fluid
    by fluid, into its own buffer if it's of that fluid, else that fluid's default, else
    any buffer of that fluid, else it's gone.
    
    A stream gone steady goes quiet (see quietSteady): every STEADY_TURNS turns, each
    stretch of settling cells next to one another with a spring on or by it, each of whose
    cells has changed less than STEADY_MM in that time (so none would be seen to change),
    stops: its cells leave the settling set and its springs and drains stop, and each turn
    what they and its holes and drying put into each buffer and took out of it in that
    time (a turn's worth), less what it was still storing or losing (its springs' buffers
    keeping it), is done on paper, so none is made or lost. It wakes, all of it running again,
    when liquid runs onto one of its cells, is put on one or taken from one (poured,
    drunk, filled from), the ground by one changes (see settle, takeFluids), or a spring's
    buffer would run short. */
(pkg => {
    'use strict';
    
    const {hex:{dirs:DIRS}, TERRAIN_STEPS_PER_METER:STEPS, Parts} = pkg,
        
        PER_STEP = 1000 / STEPS, // mm in a step of height
        SETTLED = 0.01,          // a cell gives less than this, in mm, and it's settled
        TRACE = 1e-3,            // less of a part than this, in mL, is gone
        SETTLE_TURNS = 500,      // the most turns a map just made runs for (see settleSpills)
        SPRING_SETTLE_TURNS = 30, // ...with springs, which keep it running
        STEADY_TURNS = 20,       // how many turns a stream's watched to see if it's steady (see quietSteady)
        STEADY_MM = 1,           // the most a cell of a steady stream changes in that, mm
        CURRENT_LEAST = 0.01,    // less running through a cell than this, mm a turn, and it has no current (see World.currents)
        // (The way to each cell round one, a unit long, world units)
        UNITS = DIRS.map(([dx, dy]) => pkg.hex.center(dx, dy)),
        UNDRAWN_FULL = 1,        // the full (mm) of a fluid with no spill (see liquidOf)
        
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000, // mL a mm deep on a cell
        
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
            their shares: see ItemKinds.js, FLUID_FLOW; full, its spill's, UNDRAWN_FULL for one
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
        
        /*  A turn's drying of mix ({part:mL}, changed: see above): each fluid that dries
            loses its evaporates (mm a hundred turns), each mL leaving its residue's share
            of its residue; then what's dissolved comes to rest (see Liquids.balance). What
            dried goes to sink(part, mL). Returns whether mix changed. */
        dryMix = (mix, sink) => {
            let changed = false;
            for (const [part, has] of Object.entries(mix)) {
                const kind = pkg.items.get(part), rate = kind?.evaporates;
                if (rate && has > TRACE) {
                    const ml = Math.min(has, rate / 100 * PER_MM), {residue} = kind;
                    mix[part] = has - ml;
                    if (residue) mix[residue.kind] = (mix[residue.kind] ?? 0) + ml * residue.share;
                    sink(part, ml);
                    changed = true;
                }
            }
            return pkg.liquids.balance(mix) || changed;
        },
        
        // Whether something on mix ({part:mL}) dries (see dryMix)
        dries = mix => Object.entries(mix).some(([part, has]) => has > TRACE && pkg.items.get(part)?.evaporates),
        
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
        /*  What the flow's watching for (see quietSteady), for this world: {world, turns
            (since it last looked), depths (key -> mm of liquid on each settling cell in play
            when it last looked, or null), tally (key -> {buffer name: mL} what the spring or
            drain on that cell, or what it swallowed or dried, put into each buffer since,
            less what it took)}. Not saved: after a load it starts again. */
        flowWatch: function() {
            if (this._flowWatch?.world !== this.world) {
                this._flowWatch = {world:this.world, turns:0, depths:null, tally:new Map()};
            }
            return this._flowWatch;
        },
        
        // ml mL went into the buffer named name (less, taken from it) from cell key k.
        tallyFlow: function(k, name, ml) {
            if (name === null || !ml) return;
            const tally = this.flowWatch().tally;
            let t = tally.get(k);
            if (!t) tally.set(k, t = {});
            t[name] = (t[name] ?? 0) + ml;
        },
        
        /*  STEADY_TURNS turns of flow have gone by (see above), in the maps live: each
            stream that's been steady goes quiet. */
        quietSteady: function(live) {
            const w = this.world,
                watch = this.flowWatch(),
                inPlay = new Set(live),
                depthOf = k => {
                    let ml = 0;
                    for (const [part, has] of Object.entries(w.terrain.get(k)?.mix ?? {})) {
                        if (!pkg.items.get(part)?.loose) ml += has;
                    }
                    return ml / PER_MM;
                },
                now = new Map(),
                {depths:then, tally, turns} = watch;
            for (const k of w.settling) {
                const m = this.mapAt(...pkg.keyCell(k));
                if (m && inPlay.has(m)) now.set(k, depthOf(k));
            }
            Object.assign(watch, {turns:0, depths:now, tally:new Map()});
            if (!then) return;
            const done = new Set();
            for (const first of now.keys()) {
                if (done.has(first)) continue;
                // (The cells next to one another)
                const cells = [first];
                done.add(first);
                for (let i = 0; i < cells.length; i++) {
                    const [x, y] = pkg.keyCell(cells[i]);
                    for (const [dx, dy] of DIRS) {
                        const n = this.key(x + dx, y + dy);
                        if (now.has(n) && !done.has(n)) {
                            done.add(n);
                            cells.push(n);
                        }
                    }
                }
                // (Its springs and drains, on its cells or by them)
                const works = new Set();
                for (const k of cells) {
                    const [x, y] = pkg.keyCell(k);
                    for (const [dx, dy] of [[0, 0], ...DIRS]) {
                        const n = this.key(x + dx, y + dy), f = w.fixtures.get(n), kind = f && this.fixtureType(f);
                        if (kind?.spring || kind?.drain) works.add(n);
                    }
                }
                const springs = [...works].filter(k => this.fixtureType(w.fixtures.get(k)).spring),
                    // (What each took out of its buffers)
                    drew = springs.flatMap(k => Object.entries(tally.get(k) ?? {}).filter(([, ml]) => ml < 0)),
                    given = -drew.reduce((s, [, ml]) => s + ml, 0);
                if (!(given > 0)) continue;
                let stored = 0;
                if (!cells.every(k => {
                    const d = then.has(k) ? now.get(k) - then.get(k) : Infinity;
                    stored += d;
                    return Math.abs(d) < STEADY_MM;
                })) continue;
                // What it put into each buffer a turn, less what it took out, and less what it
                // was still storing (its springs' buffers keep that, by what they gave), so it
                // makes and loses none
                const net = {};
                for (const k of new Set([...cells, ...works])) {
                    for (const [name, ml] of Object.entries(tally.get(k) ?? {})) net[name] = (net[name] ?? 0) + ml;
                }
                for (const [name, ml] of drew) net[name] += stored * PER_MM * ml / -given;
                for (const name of Object.keys(net)) net[name] /= turns;
                const r = {slot:this.mapAt(...pkg.keyCell(first)).slot, cells:new Set(cells), works:[...works], net};
                w.quiet.add(r);
                for (const k of cells) {
                    w.settling.delete(k);
                    w.quietAt.set(k, r);
                }
                for (const k of works) w.quietAt.set(k, r);
            }
        },
        
        /*  Quiet stream r (see World.quiet) wakes: its cells settle again and its springs
            and drains work. */
        wakeStream: function(r) {
            const w = this.world;
            if (!w.quiet.delete(r)) return;
            for (const k of r.cells) {
                w.quietAt.delete(k);
                w.settling.add(k);
            }
            for (const k of r.works) w.quietAt.delete(k);
        },
        
        /*  What ran through each cell in a turn's flow (moved: key -> [x, y], what it gave
            and was given, see World.currents), in the maps live, becomes the world's
            currents: with those of the quiet streams and the maps not in play, as they
            were. */
        keepCurrents: function(moved, live) {
            const w = this.world, inPlay = new Set(live), currents = new Map();
            for (const [k, v] of w.currents) {
                const m = this.mapAt(...pkg.keyCell(k));
                if (w.quietAt.has(k) || m && !inPlay.has(m)) currents.set(k, v);
            }
            for (const [k, [vx, vy]] of moved) {
                if (Math.hypot(vx, vy) / 2 >= CURRENT_LEAST) currents.set(k, [vx / 2, vy / 2]);
            }
            w.currents = currents;
        },
        
        // Cell (x, y) is disturbed: the quiet stream it's of, if any, wakes (see above).
        wakeAt: function(x, y) {
            const r = this.world.quietAt.get(this.key(x, y));
            if (r) this.wakeStream(r);
        },
        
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
            const w = this.world, inPlay = new Set(live);
            // The quiet streams, on paper (see above): one whose springs would run short wakes
            for (const r of [...w.quiet]) {
                const m = w.maps[r.slot];
                if (!inPlay.has(m)) continue;
                const short = r.works.some(k => {
                    const f = w.fixtures.get(k), kind = f && this.fixtureType(f);
                    return kind?.spring && !(m.buffers.get(f.buffer)?.ml >= (f.rate ?? kind.spring.rate));
                }) || Object.entries(r.net).some(([name, ml]) => !(m.buffers.get(name)?.ml + ml >= 0));
                if (short) {
                    this.wakeStream(r);
                } else {
                    for (const [name, ml] of Object.entries(r.net)) m.buffers.get(name).ml += ml;
                }
            }
            for (const m of live) {
                for (const f of this.fixturesToTick(m).works) {
                    const kind = this.fixtureType(f), k = this.key(f.x, f.y);
                    if (w.quietAt.has(k)) continue;
                    if (kind.spring) {
                        const b = m.buffers.get(f.buffer),
                            ml = b ? Math.min(f.rate ?? kind.spring.rate, b.ml) : 0;
                        if (ml > TRACE && this.mixAt(f.x, f.y)) {
                            b.ml -= ml;
                            this.tallyFlow(k, f.buffer, -ml);
                            this.addToMix(f.x, f.y, {[b.fluid]:ml});
                        }
                    } else if (kind.drain) {
                        const taken = this.takeFluids(f.x, f.y, f.rate ?? kind.drain.rate);
                        for (const [fluid, ml] of Object.entries(taken)) {
                            this.tallyFlow(k, this.bufferInto(m, fluid, ml, f.buffer ?? null), ml);
                        }
                    }
                }
            }
        },
        
        /*  Cell (x, y) has had liquid put on it, or the ground by it's changed: it settles
            (see above), unless it's still, or no open ground, or there's no liquid there;
            and a quiet stream it's of wakes. */
        settle: function(x, y) {
            this.wakeAt(x, y);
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
                column = pkg.solids.get(t?.solid ?? m.tileGenerator?.attrs.baseSolid);
            let loose = 0, liquid = 0, soak = column?.material.soaks ?? 0;
            for (const [part, has] of Object.entries(mix)) {
                const k = pkg.items.get(part);
                if (k?.loose) {
                    loose += has / PER_MM;
                    soak += has / PER_MM * k.soaks;
                } else {
                    liquid += has / PER_MM;
                }
            }
            const ground = (t?.top ?? 0) * PER_STEP + loose;
            return {t, hole:false, ground, level:ground + Math.max(0, liquid - soak), mix, soak,
                drop:m.rules.spillHoldDrop};
        },
        
        /*  Where liquid (see liquidOf) on (x, y), a slide lying as c does (see flowCell), runs
            (see above): {share (of what's over its film, what goes this turn), ways ([{x, y, n
            (the cell it gets to, and how that lies), over ([[x, y, how it lies]]: what it runs
            over on its way), u (its way, as UNITS)}], sharing that)}; or null if it runs as
            on any ground: it's no slide, or too gentle, or there's nothing lower down it. */
        slideRun: function(x, y, c, liquid) {
            if (!c.t?.slide || !this.slideAt(x, y)) return null;
            const {slideLeast} = this.gameMap.rules,
                // (The lower cells down the slide on (ax, ay), or beside it if there's none:
                // and how far each could be run onto)
                lower = (ax, ay, at) => {
                    const ways = this.slideWays(ax, ay).filter(w => w.drop > 0).map(w => ({...w, n:this.flowCell(w.x, w.y)})).filter(w => w.n && (w.hole || w.n.level < at.level)),
                        downs = ways.filter(w => w.how === 'down');
                    return downs.length ? downs : ways;
                },
                speedOf = (ax, ay, w) => (degrees => degrees < slideLeast ? 0 : (this.rule('slideHexes', {degrees}) || 0) * liquid.flow)(this.slideSteep(ax, ay, w)),
                ways = lower(x, y, c).map(w => ({...w, speed:speedOf(x, y, w)})).filter(w => w.speed > 0);
            if (!ways.length) return null;
            return {share:Math.min(1, Math.max(...ways.map(w => w.speed))), ways:ways.map(w => {
                let {x:ax, y:ay, n} = w;
                const over = [], i = DIRS.findIndex(([dx, dy]) => x + dx === w.x && y + dy === w.y);
                for (let left = Math.round(w.speed) - 1; left > 0 && !n.hole && this.slideAt(ax, ay); left--) {
                    const on = lower(ax, ay, n).find(v => speedOf(ax, ay, v) > 0);
                    if (!on) break;
                    over.push([ax, ay, n]);
                    ({x:ax, y:ay, n} = on);
                }
                return {x:ax, y:ay, n, over, u:UNITS[Math.max(0, i)]};
            })};
        },
        
        /*  Map m has just been made: what's liquid on it runs where it will, a turn's flow at
            a time (see flowStep), its springs and drains working (see waterworksStep), till
            nothing runs (or SETTLE_TURNS turns; SPRING_SETTLE_TURNS with springs, which never
            stop), so a pool that's next to lower ground (a pit, another pool's basin) has run
            into it, and a stream down its bed, before you get there. */
        settleSpills: function(m) {
            const turns = this.fixturesToTick(m).works.some(f => this.fixtureType(f).spring) ? SPRING_SETTLE_TURNS : SETTLE_TURNS;
            this._making = true; // (what boils goes nowhere: see Liquids.boilAway)
            for (let i = 0; i < turns; i++) {
                this.waterworksStep([m]);
                if (!(this.flowStep([m]) > 0)) break;
            }
            this._making = false;
        },
        
        /*  A turn's flow (see above), in the maps live (in play: see Game.liveMaps): what's
            on each settling cell runs, then what dries there goes; what ran through each
            cell is its current (see World.currents). Returns how many cells gave some. */
        flowStep: function(live) {
            const settling = this.world.settling,
                // (What ran through each cell: key -> [x, y], see keepCurrents)
                moved = new Map(),
                move = (k, [ux, uy], mm) => {
                    const v = moved.get(k);
                    if (v) {
                        v[0] += ux * mm;
                        v[1] += uy * mm;
                    } else {
                        moved.set(k, [ux * mm, uy * mm]);
                    }
                };
            if (!settling.size) {
                this.keepCurrents(moved, live);
                return 0;
            }
            const inPlay = new Set(live),
                // What's to lie on each cell that changes: key -> {x, y, t (its record now),
                // mix}
                after = new Map(),
                mixAfter = (k, x, y, c) => {
                    let a = after.get(k);
                    if (!a) after.set(k, a = {x, y, t:c.t, mix:c.mix});
                    return a.mix;
                },
                cells = [],      // the settling cells in play: [key, x, y, how it lies, its liquid, its map]
                // (What a sink takes, from cell key k, goes to its map's buffers, to stream's
                // if it's of one: see bufferInto)
                sunk = (k, m, part, ml, stream = null) => this.tallyFlow(k, this.bufferInto(m, part, ml, stream), ml),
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
                const depth = liquid.ml / PER_MM - c.soak;
                if (depth - liquid.film < SETTLED) continue;
                // (Down a slide: see slideRun. It wets what it runs over, up to its film)
                const run = this.slideRun(x, y, c, liquid);
                if (run) {
                    gave.add(k);
                    const from = mixAfter(k, x, y, c), all = (depth - liquid.film) * run.share / run.ways.length,
                        pour = (to, mm) => {
                            for (const [part, has] of Object.entries(liquid.parts)) {
                                const v = mm * PER_MM * has / liquid.ml;
                                from[part] -= v;
                                to(part, v);
                            }
                        },
                        into = (nx, ny, n, mm) => {
                            const nk = this.key(nx, ny), to = mixAfter(nk, nx, ny, n);
                            pour((part, v) => {to[part] = (to[part] ?? 0) + v;}, mm);
                            if (!n.t?.still) gained.add(nk);
                        };
                    for (const {x:nx, y:ny, n, over, u} of run.ways) {
                        let mm = all;
                        move(k, u, mm);
                        for (const [ox, oy, on] of over) {
                            const wets = Math.min(mm, Math.max(0, liquid.film - (liquidOf(mixAfter(this.key(ox, oy), ox, oy, on))?.ml ?? 0) / PER_MM));
                            move(this.key(ox, oy), u, mm);
                            if (wets > 0) into(ox, oy, on, wets);
                            mm -= wets;
                        }
                        if (n.hole) {
                            pour((part, v) => sunk(k, m, part, v, n.t?.stream ?? c.t?.stream ?? null), mm);
                        } else {
                            move(this.key(nx, ny), u, mm);
                            into(nx, ny, n, mm);
                        }
                    }
                    continue;
                }
                // The lower cells round it, and how much it holds toward each, most first
                const lower = [];
                DIRS.forEach(([dx, dy], i) => {
                    const n = this.flowCell(x + dx, y + dy);
                    if (n && n.level < c.level) {
                        lower.push({x:x + dx, y:y + dy, n, q:(c.level - n.level) / 7 * liquid.flow,
                            hold:holdToward(c, n, liquid, c.drop), u:UNITS[i]});
                    }
                });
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
                for (const {x:nx, y:ny, n, give, u} of lower) {
                    if (!(give > 0)) continue;
                    const nk = this.key(nx, ny);
                    move(k, u, give);
                    if (!n.hole) move(nk, u, give);
                    // (A hole swallows it)
                    const to = n.hole ? null : mixAfter(nk, nx, ny, n),
                        ml = give * PER_MM;
                    for (const [part, has] of Object.entries(liquid.parts)) {
                        const v = ml * has / liquid.ml;
                        from[part] -= v;
                        if (to) {
                            to[part] = (to[part] ?? 0) + v;
                        } else {
                            sunk(k, m, part, v, n.t?.stream ?? c.t?.stream ?? null);
                        }
                    }
                    if (to && !n.t?.still) gained.add(nk);
                }
            }
            // What dries (see dryMix); and the cells that have settled
            for (const [k, x, y, c, , m] of cells) {
                const mix = after.get(k)?.mix ?? c.mix;
                if (dryMix(mix, (part, ml) => sunk(k, m, part, ml, c.t?.stream ?? null)) && !after.has(k)) {
                    after.set(k, {x, y, t:c.t, mix});
                }
                if (!gave.has(k) && !dries(mix)) settling.delete(k);
            }
            // (Each record replaced: see Terrain.js)
            for (const [k, {x, y, t, mix}] of after) {
                Parts.prune(mix, TRACE);
                // (Run onto lava, or lava onto it: see Liquids.sear)
                const gases = this.sear(mix);
                this.rememberSeen(x, y);
                this.world.terrain.set(k, this.makeTerrain(x, y, {...t, mix}));
                this.boilAway(x, y, gases);
            }
            this.keepCurrents(moved, live);
            // (Running onto a quiet stream wakes it: see above)
            for (const k of gained) {
                settling.add(k);
                const r = this.world.quietAt.get(k);
                if (r) this.wakeStream(r);
            }
            const watch = this.flowWatch();
            if (++watch.turns >= STEADY_TURNS) this.quietSteady(live);
            return gave.size;
        },
        
        /*  A turn's drying in the maps you've been to that aren't live (in the maps live,
            it's part of the flow: see flowStep), for every map keeps time (Maynard,
            12-13): what lies on each settling cell there dries (see dryMix), what dried
            going to its map's buffers (see bufferInto); what runs waits till its map's in
            play. A cell with no liquid left leaves the settling. */
        dryStep: function(live) {
            const w = this.world, inPlay = new Set(live);
            for (const k of [...w.settling]) {
                const [x, y] = pkg.keyCell(k), m = this.mapAt(x, y);
                if (!m || inPlay.has(m)) continue;
                const t = this.terrainAt(x, y),
                    mix = t && !t.still && this.isGroundRecord(t) ? {...t.mix} : null;
                if (mix && dryMix(mix, (part, ml) => this.bufferInto(m, part, ml, t.stream ?? null))) {
                    Parts.prune(mix, TRACE);
                    this.rememberSeen(x, y);
                    w.terrain.set(k, this.makeTerrain(x, y, {...t, mix}));
                }
                if (!mix || !liquidOf(mix)) w.settling.delete(k);
            }
        }
    });
})(hc);
