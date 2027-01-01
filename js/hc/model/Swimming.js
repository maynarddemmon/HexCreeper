/*  In liquid: wading, swimming and currents (a module included in Game; stage 4c: see
    claude/terrain-stage4c-running-water.md).
    
    A piece wades through liquid lying on a cell up to the wadeDepth rule's share of its
    height (above it, it'll swim, later), a step into it costing the wadeCost rule's times
    as much, of depth, the share (see wadeFactor: Terrain.stepCost). A fluid with
    immersion (lava, acid) hurts a piece in it, by damage type, once for each tenth of its
    height it's in (all of it, ten times; Maynard, 12-12: a part of a tenth, as much of a
    roll, so a thin film does next to nothing), on each step into it and at the end of
    each turn in it (see immerse), less its resistance; a mix does its fluids' by their
    shares. What a thrown flask splashes hits those it lands on at once (see splashOn). A cell
    with such a fluid on it is a harm (see liquidHarms), so routes and the enemies keep off it.
    Above wadeDepth, in a liquid that can be swum (most of it a swimmable fluid: not tar,
    honey, quicksilver or lava), a piece swims: a step there costs the swimCost rule's
    times as much (see wadeFactor), and each step there is a Swimming
    check against the swimDifficulty rule's (of depth, and of load, the share of the most it
    can carry that it carries: see Items.encumbrance), which earns XP if it's made; failing
    it, it takes the liquid's drowning damage (each fluid's, for its share: suffocation
    1d6 if it doesn't say), but still moves. A turn it hasn't swum a step in, it treads
    water: a check at the turn's end (Maynard, 12-29: it was every turn's, and failing one
    exhausted it too, so it never got the points for its next step). In one that can't be
    swum, there's no check: it takes the drowning damage, each step and each turn's end.
    See swimStep. Routes and the enemies keep off where they'd swim
    (see mustSwim).
    A current (what runs through a cell: see Flow.js, World.currents) pushes a piece in it
    a cell the way it runs (see currentStep), at the end of each turn, at the currentPush
    rule's chance (of how deep it's in, a share of its height; how fast the current runs,
    cells a turn, the currentSpeed rule's, see currentSpeed; the liquid's density and flow; and
    the piece's weight, see weightOf), never more than that speed, and never in it no
    deeper than the currentPushDepth rule's or slower than currentPushSpeed's. Into a hole,
    it falls to its death.
    Climbing in a liquid (see climbRiseOf): a piece swimming can be anywhere up to the
    liquid's surface, so it climbs from there, and within deep water it doesn't climb;
    wading, from the ground under it; up, to the ground; and down, only to the surface of a
    liquid it steps or falls into. A fall into a liquid is cushioned (see fallCushion): the fallCushion
    rule's share of its damage less, of how deep it is and its density. */
(pkg => {
    'use strict';
    
    const {
            DAMAGE_BLUDGEONING, SKILL_SWIMMING, clamp, Parts, liquids:{LIQUID}
        } = pkg,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        TRACE = Parts.TRACE,   // less of a fluid than this (in milliliters) is none (see Parts.js)
        
        {I18N:{get:i18n}} = myt,
        
        UNDER_BRIDGE = 6,      // how many cells of a bridge what drifts goes under (see _driftTo)
        UNDER = 0.3,           // how deep (m) a liquid is for what sinks in it to be under it (see lyingApart)
        WADE_HEIGHT = 1.7,     // the height (m) a route's wading is costed for, with no piece (a human's)
        BODY_WEIGHT = 70,      // how much a piece WADE_HEIGHT tall weighs (kg), itself (see weightOf)
        // (The way to each cell round one, a unit long, world units, as hex.dirs; and its
        // angle)
        WAYS = pkg.hex.dirs.map(([dx, dy]) => {
            const [ux, uy] = pkg.hex.center(dx, dy);
            return {dx, dy, angle:Math.atan2(uy, ux)};
        }),
        // How far way is off the way (vx, vy) points (world), radians; and the two of WAYS
        // either side of that, the nearer first
        offWay = (way, vx, vy) => {
            const off = way.angle - Math.atan2(vy, vx);
            return Math.abs(Math.atan2(Math.sin(off), Math.cos(off)));
        },
        waysAlong = (vx, vy) => WAYS.map(way => [offWay(way, vx, vy), way]).sort(([a], [b]) => a - b).slice(0, 2).map(([, way]) => way);
    
    pkg.Swimming = new JS.Module('Swimming', {
        /*  The fluids lying on (x, y) (not its loose materials: see Terrain.mixAt), {fluids
            ({fluid:mL}), mm (how deep they are together)}, or null if there are none. Over a
            ramp's deck (see FixtureKinds.js, ramp), only what stands over it, so much of each
            (none, under a bridge: a piece on it is out of it). */
        liquidOn: function(x, y) {
            // (Its record's mix as it is, not a copy: this is asked of many cells, most of them
            // with nothing on them)
            const t = this.terrainAt(x, y), mix = t ? (this.isWallRecord(t) ? null : t.mix) : this.mixAt(x, y);
            if (!mix) return null;
            const fluids = {};
            let ml = 0;
            for (const part in mix) {
                const has = mix[part], kind = has > TRACE ? pkg.items.get(part) : null;
                if (kind?.fluid && !kind.loose) {
                    fluids[part] = has;
                    ml += has;
                }
            }
            const ramp = ml > 0 ? this.rampAt(x, y) : null;
            if (ramp) {
                const stepMm = 1000 / pkg.TERRAIN_STEPS_PER_METER,
                    over = (t?.top ?? 0) * stepMm + ml / PER_MM - this.rampTop(ramp) * stepMm;
                if (!(over > 0) || this.isHoleRecord(t)) return null;
                for (const part of Object.keys(fluids)) fluids[part] *= over * PER_MM / ml;
                ml = over * PER_MM;
            }
            return ml > 0 ? {fluids, mm:ml / PER_MM} : null;
        },
        
        /*  How deep the liquid on (x, y) is, as a share of height (m: a piece's; a human's,
            if not given), 0 for none. */
        liquidShare: function(x, y, height = WADE_HEIGHT) {
            const liquid = this.liquidOn(x, y);
            return liquid && height > 0 ? liquid.mm / 1000 / height : 0;
        },
        
        /*  What a step into (x, y) costs, by its liquid, for a piece height meters tall (a
            human, if not given): the wadeCost rule's times, of the liquid's depth as a share
            of the height, or above the wadeDepth rule's, the swimCost rule's (see above); 1
            with none. */
        wadeFactor: function(x, y, height = WADE_HEIGHT) {
            const depth = this.liquidShare(x, y, height);
            if (!(depth > 0)) return 1;
            const v = this.rule(depth > this.gameMap.rules.wadeDepth ? 'swimCost' : 'wadeCost', {depth});
            return Number.isFinite(v) && v > 0 ? v : 1;
        },
        
        /*  Whether a piece height meters tall (a human, if not given) would be in over its
            wading depth on (x, y) (see above): swimming, or sinking. */
        mustSwim: function(x, y, height = WADE_HEIGHT) {
            return this.liquidShare(x, y, height) > this.gameMap.rules.wadeDepth;
        },
        
        /*  How far off the ground piece p floats (m) at (x, y), swimming (see mustSwim): in to
            its wading depth, so it's at the surface however deep the liquid is; 0 if it
            isn't swimming, or isn't a piece. For what goes by where its body is: melee's
            reach, standing higher, its eyes, and what's aimed at it (Maynard, 12-29). */
        floatOf: function(p, x = p.x, y = p.y) {
            const liquid = p.owner != null ? this.liquidOn(x, y) : null;
            return liquid ? Math.max(0, liquid.mm / 1000 - this.gameMap.rules.wadeDepth * this.heightOf(p)) : 0;
        },
        
        /*  Whether swimming gets in the way of piece p's attack of this kind (see
            Attacks.js) on d (a piece, or a thing or a cell), at (x, y) and (dx, dy)
            (Maynard, 12-29): in melee, on a piece that isn't swimming too; a throw or a shot,
            on anything; not one of its own (a howl). It can't make it (swimStops), but with a
            trait for it (see Traits.js, swims), which loses accuracy for it (swimAttackAdj):
            the swimAttackPenalty rule's, of skill, its accuracy otherwise. */
        swimHinders: function(p, d, kind = 'melee', x = p.x, y = p.y, dx = d.x, dy = d.y) {
            return kind !== 'innate' && this.floatOf(p, x, y) > 0 &&
                (kind !== 'melee' || d.owner != null && !(this.floatOf(d, dx, dy) > 0));
        },
        swimStops: function(p, ...args) {return this.swimHinders(p, ...args) && !this.traitHas(p, 'swims');},
        swimAttackAdj: function(skill, ...args) {
            return this.swimHinders(...args) ? this.rule('swimAttackPenalty', {skill}) || 0 : 0;
        },
        
        /*  Whether the liquid on (x, y) can be swum in: most of it fluids that can be (see
            ItemKinds.js, swimmable). */
        canSwimIn: function(x, y) {
            const liquid = this.liquidOn(x, y);
            if (!liquid) return true;
            const all = Parts.total(liquid.fluids),
                swims = Parts.total(liquid.fluids, f => pkg.items.get(f)?.swimmable !== false);
            return swims * 2 > all;
        },
        
        /*  How hard a Swimming check is for piece p where it is (or at (x, y)): the
            swimDifficulty rule's, of the liquid's depth (a share of its height) and its load
            (see above). */
        swimDifficulty: function(p, x = p.x, y = p.y) {
            const depth = this.liquidShare(x, y, this.heightOf(p)),
                load = Math.min(2, this.encumbrance(p) ?? 0);
            return this.rule('swimDifficulty', {depth, load}) || 0;
        },
        
        /*  Piece p is in over its wading depth (see mustSwim), after a step (or at a turn's
            end, treading, if tread): in a liquid that can be swum, a Swimming check (XP if
            it's made), failing which it takes the drowning damage; in one that can't, the
            drowning damage. A step's check is its turn's (swam, till the turn's end: see
            Bodies.tickBodies; saved with it): it doesn't tread too. One with a trait for it
            (Maynard, 12-29: see Traits.js, holdsBreath) takes nothing the first time it fails,
            each swim (breathSpent, till a turn it ends out of deep water: as swam). Logged.
            What it wears or holds that's burning goes out (see Lighting.dousedSwimming).
            Returns whether it kept afloat (false too if it isn't in over its head: nothing's
            done). */
        swimStep: function(p, tread = false) {
            if (!this.pieces.has(p.id) || this.over || !this.mustSwim(p.x, p.y, this.heightOf(p))) return false;
            this.dousedSwimming(p);
            const swims = this.canSwimIn(p.x, p.y),
                check = swims ? this.skillCheck(p, SKILL_SWIMMING, this.swimDifficulty(p), 'success') : null;
            if (swims && !tread) p.swam = true;
            if (check?.success) {
                this.logCombat({kind:'swim', a:this.whoOf(p), tread, roll:check.roll, chance:check.chance});
                return true;
            }
            this._goUnder(p, 'swim', check);
            return false;
        },
        
        /** @private Piece p has failed check (swimming, or diving: kind), or without one, is in
            over its head where there's no swimming: it takes the drowning damage, each fluid's
            for its share (a harm: see Harms.js), unless it holds its breath (see swimStep).
            Logged, with what more says. */
        _goUnder: function(p, kind, check, more = {}) {
            const {fluids} = this.liquidOn(p.x, p.y),
                all = Parts.total(fluids),
                entry = {a:this.whoOf(p), liquid:this.liquidName({kind:LIQUID, count:all, parts:{...fluids}}),
                    ...check ? {roll:check.roll, chance:check.chance} : {}, ...more};
            if (check && !p.breathSpent && this.traitHas(p, 'holdsBreath')) {
                p.breathSpent = true;
                this.logCombat({kind:kind + '-held', ...entry});
                this.fx(p.x, p.y, '0', '--miss', {});
                return;
            }
            const harm = this.harmParts(p, Object.entries(fluids)
                .map(([f, ml]) => ({hurts:pkg.items.get(f)?.drowning ?? {}, scale:ml / all})));
            this.logCombat({kind:check ? kind + '-fail' : 'sink', ...entry, hp:Math.round(harm.total * 100) / 100});
            if (!(harm.total > 0)) this.fx(p.x, p.y, '0', '--miss', {});
            this.dealHarm(p, harm);
        },
        
        /*  How far a step from (ax, ay) onto (bx, by) climbs, in meters, up (above 0) or down
            (see Terrain.isClimb), for a piece height meters tall (a human, if not given): from
            as high as it can be where it is (the ground, see Terrain.riseOf; swimming, see
            mustSwim, anywhere up to the liquid's surface) up to the ground there, or from as
            low as it can be down to the surface of a liquid there (into a lake is to its
            surface), or 0 if it can be at the same height in both (within deep water, there's
            no climbing); 0 onto an updraft or off it, which carries it (see Winds.js). */
        climbRiseOf: function(ax, ay, bx, by, height = WADE_HEIGHT) {
            if (this.liftAt(ax, ay) || this.liftAt(bx, by)) return 0;
            const rise = this.riseOf(ax, ay, bx, by),
                da = (this.liquidOn(ax, ay)?.mm ?? 0) / 1000,
                db = (this.liquidOn(bx, by)?.mm ?? 0) / 1000;
            if (!da && !db) return rise;
            // (Where it can be, each, from where it is: [the ground, as high as it can get])
            const high = da && this.mustSwim(ax, ay, height) ? da : 0;
            return rise > high ? rise - high : rise + db < 0 ? rise + db : 0;
        },
        
        /*  How dense liquid is ({fluids}: see liquidOn), water 1: its fluids' materials', by
            their shares (1 for one with none). */
        liquidDensity: function(liquid) {
            let all = 0, density = 0;
            for (const [f, ml] of Object.entries(liquid?.fluids ?? {})) {
                all += ml;
                density += ml * (pkg.solids.getMaterial(pkg.items.get(f)?.material)?.density || 1);
            }
            return all ? density / all : 1;
        },
        
        /*  Whether item it floats in liquid (see liquidOn; Maynard, 12-29): what it's made of is
            less dense than that. As dense or denser, it sinks, as what's made of nothing in
            particular does. (What's in it goes with it.) */
        floatsIn: function(it, liquid) {
            const density = pkg.solids.getMaterial(this.itemKind(it).material)?.density;
            return !!liquid && density < this.liquidDensity(liquid);
        },
        
        /*  Those of items, lying on (x, y) (what's on its ground, if not given), that piece p's
            hands reach (or from cell at, as if it were there): all of them, if they reach its
            ground (see Terrain.reachOf; swimming over it, see diveDepth); else, in a liquid
            whose surface they reach (see Flasks.reachesLiquid), what floats there. */
        lyingInReach: function(p, x, y, items = this.groundAt(x, y)?.inventory.items ?? [], at = p) {
            if (!items.length || (x === at.x && y === at.y ? !this.diveDepth(p, x, y) : this.reachOf(p, x, y, 0, at) === 'hand')) return items;
            const liquid = this.reachesLiquid(p, x, y, at) ? this.liquidOn(x, y) : null;
            return liquid ? items.filter(it => this.floatsIn(it, liquid)) : [];
        },
        
        // ---- Diving ----
        /*  Swimming, a piece's hands reach only so far down (see Terrain.interactOf). What's
            sunk further down than that, on its own cell, takes a dive (Maynard, 12-29): taking
            it (see Reach.playerTake), for what a take costs, is a Swimming check against the
            diveDifficulty rule's, of down (how far the bottom is below where it floats, in
            meters) and load (as swimDifficulty's). Failing, it comes up without it, and takes
            the drowning damage. Nothing else can be done with what's there but take it.
            
            diveDepth: how far down it is (m) for piece p, at (x, y), or 0 if it needn't dive
            there, or can't (in what can't be swum in). */
        diveDepth: function(p, x = p.x, y = p.y) {
            const down = this.floatOf(p, x, y);
            return down > this.interactOf(p).down + 1e-9 && this.canSwimIn(x, y) ? down : 0;
        },
        
        /*  Item id, if it's what piece p of yours would dive for, as reachItem's; or null. */
        diveItem: function(p, id) {
            const g = p?.owner === 'player' && this.diveDepth(p) ? this.groundAt(p.x, p.y) : null;
            if (!g) return null;
            const near = this.lyingInReach(p, p.x, p.y),
                found = this.findItem(g, id);
            return found && !this.findItem({inventory:{items:near}}, id) ? {...found, top:{ref:'ground', holder:g, open:true, dir:-1}} : null;
        },
        
        /*  How likely (in %) piece p is to come up with something, diving where it is. */
        diveChance: function(p) {
            return this.checkChance(p, SKILL_SWIMMING, this.diveDifficulty(p));
        },
        diveDifficulty: function(p) {
            return this.rule('diveDifficulty', {down:this.diveDepth(p), load:Math.min(2, this.encumbrance(p) ?? 0)}) || 0;
        },
        
        /*  Piece p dives for item it: a check (its turn's: it doesn't tread water too, see
            swimStep). Logged. Returns whether it got it. */
        dive: function(p, it) {
            const check = this.skillCheck(p, SKILL_SWIMMING, this.diveDifficulty(p), 'success'), what = this.itemLabel(it);
            p.swam = true;
            if (check.success) {
                this.logCombat({kind:'dive', a:this.whoOf(p), what, roll:check.roll, chance:check.chance});
            } else {
                this._goUnder(p, 'dive', check, {what});
            }
            return check.success;
        },
        
        /*  How items, lying on (x, y), lie in a liquid there at least UNDER deep: {over (those
            that float), under (those at its bottom)}; or null, in none so deep. */
        lyingApart: function(x, y, items) {
            const liquid = this.liquidOn(x, y);
            return liquid?.mm >= UNDER * 1000 ? {
                over:items.filter(it => this.floatsIn(it, liquid)), under:items.filter(it => !this.floatsIn(it, liquid))
            } : null;
        },
        
        /*  The share of a fall's damage the liquid on (x, y) takes off, falling into it: the
            fallCushion rule's, of depth (m) and density (see liquidDensity), from 0 to 1; 0
            with none. See Terrain.fallDamage. */
        fallCushion: function(x, y) {
            const liquid = this.liquidOn(x, y);
            if (!(liquid?.mm > 0)) return 0;
            const v = this.rule('fallCushion', {depth:liquid.mm / 1000, density:this.liquidDensity(liquid)});
            return Number.isFinite(v) ? clamp(v, 0, 1) : 0;
        },
        
        /*  How much piece p weighs, kg: itself (BODY_WEIGHT for a human's height, as the
            cube of its height) and what it carries (see Items.inventoryTotals). */
        weightOf: function(p) {
            // (By its height standing: lying prone, it weighs as much: see Prone.js)
            return BODY_WEIGHT * (this.standingHeightOf(p) / WADE_HEIGHT) ** 3 + (this.inventoryTotals(p)?.weight ?? 0) / 1000;
        },
        
        /*  How fast a current runs, cells a turn (see above): the currentSpeed rule's, of
            how fast the flow moves the liquid (what runs through a cell, flux, mm a turn,
            over how deep it is, mm, a millimeter at the least: see World.currents), 0 for
            none; on map m (the current one, if not given). The bubbles on it drift as fast,
            cells a second (see RenderAir.layBubbles). */
        currentSpeed: function(flux, mm, m = this.gameMap) {
            if (!(flux > 0)) return 0;
            const v = this.rule('currentSpeed', {rate:flux / Math.max(1, mm)}, m);
            return Number.isFinite(v) && v > 0 ? v : 0;
        },
        
        /*  The current where piece p is (or would be, at (x, y)) (see above): {speed (cells a turn: see
            currentSpeed), x, y (the way it runs, a
            unit long), chance (that it pushes p a cell this turn), brink (whether it runs
            into a hole)}, or null if there's none, or it can't push p. At the brink (the
            way nearest the way it runs from p's cell is a hole: a river pouring into a
            chasm), the water's shallow, running off as fast as it comes, so the
            currentBrinkPush rule's chance is its own, at any depth; but if less than the
            currentBrinkLeast rule's mm a turn runs there, it takes nobody. */
        currentOn: function(p, x = p.x, y = p.y) {
            const run = this.runOn(x, y);
            // (See Traits.js; and what slides isn't pushed as well, see Slides.js)
            if (!run || this.traitHas(p, 'swims') && this.canSwimIn(x, y) || this.slideSpeed(x, y, p)) return null;
            const {liquid, speed, brink} = run,
                rules = this.gameMap.rules,
                depth = liquid.mm / 1000 / this.heightOf(p);
            if (!brink && depth <= rules.currentPushDepth || speed < rules.currentPushSpeed) return null;
            // (The liquid's flow, by its fluids' shares)
            let all = 0, flow = 0;
            for (const [f, ml] of Object.entries(liquid.fluids)) {
                all += ml;
                flow += ml * (pkg.items.get(f)?.flow ?? 1);
            }
            const values = {depth, speed, density:this.liquidDensity(liquid), flow:flow / all, weight:this.weightOf(p)},
                v = brink ? this.rule('currentBrinkPush', values) : this.rule('currentPush', values),
                chance = clamp(Math.min(speed, Number.isFinite(v) ? v : 0), 0, 1);
            return chance > 0 ? {speed, x:run.x, y:run.y, chance, brink} : null;
        },
        
        /*  What runs through (x, y): {liquid (see liquidOn), speed (cells a turn: see
            currentSpeed), x, y (the way it runs, a unit long), brink (whether it runs into a
            hole: see currentOn)}, or null if nothing does, or only a trickle over the edge,
            blood say, which takes nothing with it (12-23: the currentBrinkLeast rule). */
        runOn: function(x, y) {
            const current = this.world.currents.get(this.key(x, y)), liquid = current ? this.liquidOn(x, y) : null;
            if (!liquid) return null;
            const [vx, vy] = current, flux = Math.hypot(vx, vy);
            if (!(flux > 0)) return null;
            const [{dx, dy}] = waysAlong(vx, vy),
                brink = this.isHole(...this.step(x, y, dx, dy));
            return brink && flux < (this.gameMap.rules.currentBrinkLeast ?? 0) ? null :
                {liquid, speed:this.currentSpeed(flux, liquid.mm), x:vx / flux, y:vy / flux, brink};
        },
        
        /*  The ways run (see runOn, currentOn) may take what's in it this turn, the likelier
            of the two round it either side of the way it runs first more often: [{dx, dy}]; at
            the brink, only over it, the nearest. */
        waysOf: function(run) {
            const [a, b] = waysAlong(run.x, run.y);
            return run.brink ? [a] : this.combatRoll() < 1 - offWay(a, run.x, run.y) / (Math.PI / 3) ? [a, b] : [b, a];
        },
        
        /** @private Where what floats on (x, y) can drift, ways ([{dx, dy}]) the ways to try, in
            turn: [x, y], or null (see drift). Under a bridge, with the current there, to its far
            side (what's on its cell is on its deck), up to left cells more. */
        _driftTo: function(x, y, ways, left = UNDER_BRIDGE) {
            const ml = Parts.total(this.mixAt(x, y), f => pkg.items.get(f)?.fluid && !pkg.items.get(f).loose),
                // (How high the liquid's surface is there, in steps)
                level = (this.terrainAt(x, y)?.top ?? 0) + ml / PER_MM / 1000 * pkg.TERRAIN_STEPS_PER_METER;
            for (const {dx, dy} of ways) {
                const [nx, ny] = this.step(x, y, dx, dy);
                if (this.isHole(nx, ny)) return [nx, ny];
                if (!this.isOpen(nx, ny) || this.liftAt(nx, ny) || (this.terrainAt(nx, ny)?.top ?? 0) > level) continue;
                if (!this.rampAt(nx, ny) || this.liquidOn(nx, ny)) return [nx, ny];
                const under = left > 0 ? this.world.currents.get(this.key(nx, ny)) : null,
                    past = under ? this._driftTo(nx, ny, waysAlong(...under), left - 1) : null;
                if (past) return past;
            }
            return null;
        },
        
        /*  At a turn's end, what floats on the current map (see floatsIn) drifts with the
            current it's in (Maynard, 12-29): each thing (a stack, whole) a cell, at the chance
            of how fast it runs (cells a turn), one of the ways it takes a piece (see waysOf),
            that it can: not onto what's higher than the surface it's on, nor where there's
            something in the way. It has to be at least the driftDepth rule's meters deep, but
            at the brink of a hole, into which it's lost, as what's thrown there. Logged, if
            you see it go. */
        drift: function() {
            const {currents} = this.world, moves = [];
            if (!currents.size || this.over) return;
            for (const g of this.gameMap.own(this.gameMap.ground)) {
                const run = currents.has(this.key(g.x, g.y)) ? this.runOn(g.x, g.y) : null;
                if (!run || (!run.brink && run.liquid.mm < this.gameMap.rules.driftDepth * 1000)) continue;
                for (const it of g.inventory.items) {
                    if (!this.floatsIn(it, run.liquid) || this.combatRoll() >= run.speed) continue;
                    const to = this._driftTo(g.x, g.y, this.waysOf(run));
                    if (to) moves.push([g, it, to]);
                }
            }
            for (const [g, it, [x, y]] of moves) {
                this.takeOut(g, it);
                if (!this.isHole(x, y)) {
                    this.addItem(this.groundAt(x, y, true), it, true);
                } else if (this.inSight(g.x, g.y)) {
                    this.fx(g.x, g.y, i18n('fx-lost', this.itemLabel(it)), '--miss', {});
                    this.logCombat({kind:'drift-in', what:this.itemLabel(it), hole:this.surfaceOf(this.terrainAt(x, y))?.name?.toLowerCase() ?? ''});
                }
                this.tidyGround(g.x, g.y);
            }
        },
        
        /*  At a turn's end, the current where piece p is may push it a cell (see above, and
            currentOn): one of the two ways round it either side of the way it runs, the
            nearer the likelier, or the other if that's blocked (a wall, a piece, a fixture
            in the way, a teleporter, a climb up, too low a ceiling); down a drop of more
            than a step, it takes the fall's damage (see Terrain.fallDamage); into a hole, it
            falls to its death (what it had lost with it, see Items.leaveRemains). It's moved as
            a step moves it (see Movement.applyMoves), costing nothing; logged. Returns whether it
            was pushed. */
        currentStep: function(p) {
            const current = this.pieces.has(p.id) && !this.over ? this.currentOn(p) : null;
            if (!current || this.combatRoll() >= current.chance) return false;
            const ways = this.waysOf(current),
                liquid = this.liquidOn(p.x, p.y),
                all = Parts.total(liquid.fluids),
                name = this.liquidName({kind:LIQUID, count:all, parts:{...liquid.fluids}});
            for (const {dx, dy} of ways) {
                const [x, y] = this.step(p.x, p.y, dx, dy), t = this.terrainAt(x, y);
                if (this.isHole(x, y)) {
                    this.logCombat({kind:'swept-in', a:this.whoOf(p), liquid:name,
                        hole:this.surfaceOf(t)?.name?.toLowerCase() ?? ''});
                    this.fallInto(p, x, y); // (see Knockback.js)
                    return true;
                }
                const rise = this.climbRiseOf(p.x, p.y, x, y, this.heightOf(p));
                if (!this.isOpen(x, y) || this.pieceAt(x, y) || !this.roomFor(p, x, y) ||
                    rise > 0 && this.isClimb(rise, p)) continue;
                const hp = rise < 0 && this.isClimb(rise, p) ? this.fallDamage(-rise, x, y) : 0,
                    // (In sight where it was: it's told even swept out of sight, see
                    // Combat.whoOf)
                    seen = this.inSight(p.x, p.y);
                this.applyMoves(p, [[p.id, x, y]]);
                this.fx(x, y, i18n('fx-swept'), '--miss', {});
                this.logCombat({kind:'swept', a:this.whoOf(p, seen), liquid:name, hp});
                if (hp > 0) this.damage(p, hp, null, null, {type:DAMAGE_BLUDGEONING});
                return true;
            }
            return false;
        },
        
        /*  Whether the liquid on (x, y) hurts what's in it (a fluid with immersion there). */
        liquidHarms: function(x, y) {
            const liquid = this.liquidOn(x, y);
            return !!liquid && Object.keys(liquid.fluids).some(f => pkg.items.get(f)?.immersion);
        },
        
        /*  Piece p is in the liquid on its cell: each fluid with immersion there does it that
            much damage, by type (see above), less its resistance and immunities (see
            Harms.harmParts), rolled once for each tenth of its height the liquid's over (a
            part of a tenth, as much of a roll: see immersionRolls), for its share of the
            liquid. Logged as what hurt it, unless too little to (see Harms.harmParts: the
            minHarm rule). Returns the HP it took. */
        immerse: function(p) {
            const liquid = this.liquidOn(p.x, p.y);
            if (!liquid || !this.pieces.has(p.id) || this.over) return 0;
            return this._liquidHarm(p, liquid.fluids, this.immersionRolls(p, liquid.mm));
        },
        
        /*  How many rolls of a fluid's immersion piece p takes in liquid mm deep: one for
            each tenth of its height, at most ten, and a part of a tenth as much of a roll
            (Maynard, 12-12). */
        immersionRolls: function(p, mm) {return Math.min(10, 10 * mm / 1000 / this.heightOf(p));},
        
        /*  Piece p is hit by a splash of what a thrown flask held, fluids ({fluid:mL}: see
            Attacks.splash), at once: share (of 1) of a roll of each fluid's immersion, for
            its share of them (Maynard, 12-12: a flask's splashHit, 100% where it broke,
            less on each ring round it), and of what it does besides (damage, dice by damage
            type, or null: Maynard, 12-28, a Skagolir's slime). As immerse, logged. Returns the
            HP it took. */
        splashOn: function(p, fluids, share, damage = null) {
            return this.pieces.has(p.id) && !this.over && share > 0 ? this._liquidHarm(p, fluids, share, damage) : 0;
        },
        
        /*  What a splash of fluids, doing damage besides (as splashOn), does with share (of 1)
            of a roll of each, as a harm (see Harms.js). */
        splashHarm: function(fluids, share, damage = null) {
            return [...this.immersionOf(fluids, share), ...damage ? [{hurts:damage, scale:1, times:share}] : []];
        },
        
        /** @private Piece p takes rolls (any number: a part, as much of a roll) of the
            immersion of each of fluids ({fluid:mL}) for its share of them, as immerse.
            Logged by the liquid's name (acid, acidic water: see Liquids.js), else those
            of the fluids that hurt. With damage, that too (see splashHarm). */
        _liquidHarm: function(p, fluids, rolls, damage = null) {
            const hurting = Object.keys(fluids).filter(f => damage || pkg.items.get(f)?.immersion),
                named = pkg.liquids.nameFor(Parts.shares(fluids)),
                harm = this.harmParts(p, this.splashHarm(fluids, rolls, damage));
            if (!hurting.length || harm.slight) return 0;
            this.logCombat({kind:'gas', d:this.whoOf(p), dmg:Math.round(harm.total * 100) / 100,
                gas:named && named.when !== '*' ? named.name : hurting.map(f => pkg.items.get(f).name).join(', ')});
            if (!(harm.total > 0)) this.fx(p.x, p.y, '0', '--miss', {});
            this.dealHarm(p, harm);
            return harm.total;
        },
        
        /*  What fluids ({fluid:mL}) do by their immersion, rolled rolls times (see
            immersionRolls), as a harm (see Harms.js): [{hurts, scale (the fluid's share),
            times}], one for each fluid with an immersion. */
        immersionOf: function(fluids, rolls) {
            const all = Parts.total(fluids);
            return Object.entries(fluids).filter(([f]) => pkg.items.get(f)?.immersion)
                .map(([f, ml]) => ({hurts:pkg.items.get(f).immersion, scale:ml / all, times:rolls}));
        }
    });
})(hc);
