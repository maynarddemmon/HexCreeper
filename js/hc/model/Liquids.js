/*  Liquids and bodies (a module included in Game).
    
    Liquids
    A liquid is a mix of fluids (the item kinds with "fluid":true: water, alcohol, blood,
    lava...): an item of kind "liquid", whose count is how much of it there is, in
    milliliters, and whose parts say how much of that is each fluid, {fluid:ml}. There are
    no items of a fluid itself: making one (a canteen's water: see Items.makeItem) makes a
    liquid of it alone; so does making one of a mix the data names (items.json5's
    "liquidMixes": ale, salt water...), in its shares.
    
    What holds fluids (see Items.js: inventory, "fluids") holds one liquid. Another put in
    it joins it, the parts added together; and something that dissolves (salt) goes in
    too, as so much of a fluid (see Items.parseItem: dissolves). Some of a liquid taken out
    (poured into something else, drunk) takes each fluid in its share. A liquid can't have
    two fluids if one of them doesn't mix ("mixes":false: lava), nor go in what doesn't
    withstand its traits (items.json5's "liquidTraits": a trait's id, and when a liquid
    has it, a formula of its fluids' shares; what holds it must withstand it).
    
    A liquid is named for the fluid it's all of, if it is; else by the first of
    items.json5's "liquidNames" whose formula holds ("water > 0.9 && salt_granules > 0.02":
    salt water), its last ("*") if none does. Drinking it does what its fluids do, each for
    its share (see Items.consumeEffects), a dose at a time: the name's dose, if it gives
    one, else its main fluid's.
    
    Bodies
    A piece has a body (p.body, a holder: {inventory:{items}}), apart from what it carries,
    which nothing else sees: what its species' "body" gives it, its blood (a liquid of
    blood, so many milliliters for its size). What it drinks that's absorbed (alcohol: see
    Items.parseItem) goes into its blood. Its blood alcohol (the bloodAlcohol rule, of the
    alcohol and the blood there) says how drunk it is: it has the drink effect (see
    Effects.js: bloodAlcohol) with the highest blood alcohol it's reached (tipsy, drunk,
    smashed, passed out, alcohol poisoning). One that sleeps puts it to sleep (stopping
    any rest), and nothing wakes it (being hurt, being rested) till its blood alcohol is
    down to its wakesAt effect's (tipsy), or to its rousableAt's (drunk), roused. Each turn
    (housekeeping) the alcoholBurn rule's milliliters of its alcohol go, and an effect that
    hurts takes that much HP (alcohol poisoning can kill it). A wound bleeds (the
    bloodLoss rule's milliliters for its HP, of its blood and what's in it) onto its cell
    (see Terrain.addToMix), and healing makes as much blood back, up to what it had whole.
    A body goes with the piece's remains.
    
    In liquid (stage 4c: see claude/terrain-stage4c-running-water.md)
    A piece wades through liquid lying on a cell up to the wadeDepth rule's share of its
    height (above it, it'll swim, later), a step into it costing the wadeCost rule's times
    as much, of depth, the share (see wadeFactor: Terrain.stepCost). A fluid with
    immersion (lava, acid) hurts a piece in it, by damage type, once for each tenth of its
    height it's in (rounded up: any contact, once; all of it, ten times), on each step into
    it and at the end of each turn in it (see immerse), less its resistance; a mix does its
    fluids' by their shares. A cell with such a fluid on it is a harm (see liquidHarms),
    so routes and the enemies keep off it.
    Above wadeDepth, in a liquid that can be swum (most of it a swimmable fluid: not tar,
    honey, quicksilver or lava), a piece swims: a step there costs the swimCost rule's
    times as much (see wadeFactor), and each step and each turn's end there is a Swimming
    check against the swimDifficulty rule's (of depth, and of load, the share of the most it
    can carry that it carries: see Items.encumbrance), which earns XP if it's made; failing
    it, it takes the liquid's drowning damage (each fluid's, for its share: suffocation
    1d6 if it doesn't say) and the swimExhaustion rule's turns of exhaustion (no action
    points back), but still moves. In one that can't be swum, there's no check: it takes
    the drowning damage. See swimStep. Routes and the enemies keep off where they'd swim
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
    
    const {isObj, attrs:{evaluate, formulaProblem}, BLOOD_ALCOHOL_VARS, ALCOHOL_BURN_VARS, BLOOD_LOSS_VARS,
            EFFECT_SETTLING, EFFECT_RESTING, EFFECT_NODDING_OFF, EFFECT_SLEEPING, EFFECT_EXHAUSTED, WADE_VARS,
            SWIM_VARS, CURRENT_VARS, CURRENT_SPEED_VARS, FALL_CUSHION_VARS, VITAL_UNIT, DAMAGE_BLUDGEONING, clamp} = pkg,
        {I18N:{get:i18n}} = myt,
        
        WADE_HEIGHT = 1.7,     // the height (m) a route's wading is costed for, with no piece (a human's)
        BODY_WEIGHT = 70,      // how much a piece WADE_HEIGHT tall weighs (kg), itself (see weightOf)
        // (The way to each cell round one, a unit long, world units, as hex.dirs; and its
        // angle)
        WAYS = pkg.hex.dirs.map(([dx, dy]) => {
            const [ux, uy] = pkg.hex.center(dx, dy);
            return {dx, dy, angle:Math.atan2(uy, ux)};
        }),
        SKILL_SWIMMING = 'swimming', // the skill a swim is a check of (see swimStep)
        
        LIQUID = 'liquid',     // the item kind a liquid is
        ALCOHOL = 'alcohol',   // the fluid that makes a piece drunk
        BLOOD = 'blood',       // what blood alcohol is of
        TRACE = 1e-6,          // less of a fluid than this (in milliliters) is none
        
        // (Non-empty text: see Check.js)
        isText = pkg.check.text,
        isShare = v => Number.isFinite(v) && v >= 0;
    
    // The data's liquid tables (see define): the fluids, in the order of their kinds; what
    // a liquid can have in it (the fluids, and what dissolves becomes: salt); the mixes,
    // {id:{part:share}} (shares that sum to 1); the names, [{when, name, dose,
    // description}]; and the traits, {id:formula}.
    let fluids = [],
        parts = [],
        mixes = {},
        names = [],
        traits = {};
    
    // A liquid's shares, {part:share}, as values for a formula of its parts
    const shareValues = shares => Object.fromEntries(parts.map(f => [f, shares[f] ?? 0])),
        holds = (when, shares) => when === '*' || !!evaluate(when, parts, shareValues(shares)),
        sharesOfParts = parts => {
            const total = Object.values(parts).reduce((n, v) => n + v, 0);
            return total > 0 ? Object.fromEntries(Object.entries(parts).map(([f, v]) => [f, v / total])) : {};
        };
    
    pkg.liquids = {
        LIQUID,
        
        /*  The data's liquid tables (items.json5's liquidMixes, liquidNames and
            liquidTraits), after the items. Returns what's wrong with them, in words ([]
            if nothing). */
        define: (data) => {
            const problems = [],
                isFluid = id => !!pkg.items.get(id)?.fluid && id !== LIQUID;
            fluids = pkg.items.list().filter(k => isFluid(k.id)).map(k => k.id);
            parts = [...new Set([...fluids, ...pkg.items.list().map(k => k.dissolves).filter(Boolean)])];
            mixes = {};
            for (const [id, m] of Object.entries(data.liquidMixes ?? {})) {
                if (isObj(m) && Object.entries(m).every(([f, v]) => parts.includes(f) && isShare(v)) &&
                    Object.values(m).some(v => v > 0)) {
                    mixes[id] = sharesOfParts(m);
                } else {
                    problems.push(`liquid mix ${id} should be {fluid:share}, of fluids there are: ${JSON.stringify(m)}`);
                }
            }
            names = [];
            for (const n of Array.isArray(data.liquidNames) ? data.liquidNames : []) {
                const problem = !isObj(n) || !isText(n.when) || !isText(n.name) ? 'needs "when" and "name"' :
                    n.dose !== undefined && !(Number.isFinite(n.dose) && n.dose > 0) ? 'has a bad dose' :
                    n.adjective !== undefined && !isText(n.adjective) ? 'has a bad adjective' :
                    n.when !== '*' && formulaProblem(n.when, parts);
                if (problem) {
                    problems.push(`liquid name ${JSON.stringify(n)} ${problem}`);
                } else {
                    names.push({
                        when:n.when, name:n.name, dose:n.dose ?? null, description:n.description ?? null,
                        adjective:n.adjective ?? null
                    });
                }
            }
            traits = {};
            for (const [id, when] of Object.entries(isObj(data.liquidTraits) ? data.liquidTraits : {})) {
                const problem = !isText(when) ? 'should be a formula' : formulaProblem(when, parts);
                if (problem) {
                    problems.push(`liquid trait ${id} ${problem}`);
                } else {
                    traits[id] = when;
                }
            }
            return problems;
        },
        
        /*  The fluids' ids. */
        fluids: () => [...fluids],
        
        /*  What a liquid can have in it: the fluids, and what dissolves becomes (salt). */
        parts: () => [...parts],
        
        /*  Whether id is a fluid's, or a mix's: what a liquid can be made of. */
        isLiquidId: id => fluids.includes(id) || Object.hasOwn(mixes, id),
        
        /*  The shares of what the liquid id (a fluid's or a mix's) is: {fluid:share}, or
            null if it's neither. */
        sharesOf: id => fluids.includes(id) ? {[id]:1} : mixes[id] ? {...mixes[id]} : null,
        
        /*  The first liquid name (see above) whose formula holds for shares ({fluid:share}),
            or null if there's none (or shares is of one fluid: it's named for that). */
        nameFor: shares => {
            const present = Object.keys(shares).filter(f => shares[f] > 0);
            return present.length <= 1 ? null : names.find(n => holds(n.when, shares)) ?? null;
        },
        
        /*  The traits a liquid of shares ({fluid:share}) has (see above): [ids]. */
        traitsFor: shares => Object.entries(traits).filter(([, when]) => holds(when, shares)).map(([id]) => id)
    };
    
    pkg.Liquids = new JS.Module('Liquids', {
        // ---- In liquid (see above) ----
        /*  The fluids lying on (x, y) (not its loose materials: see Terrain.mixAt), {fluids
            ({fluid:mL}), mm (how deep they are together)}, or null if there are none. Over a
            ramp's deck (see Fixtures.js, ramp), only what stands over it, so much of each
            (none, under a bridge: a piece on it is out of it). */
        liquidOn: function(x, y) {
            const fluids = {},
                // (Its record's mix as it is, not a copy: routes ask this of many cells)
                t = this.terrainAt(x, y),
                mix = t ? (this.isWallRecord(t) ? null : t.mix) : this.mixAt(x, y),
                perMm = pkg.TERRAIN_CELL_AREA * 1000;
            let ml = 0;
            for (const [part, has] of Object.entries(mix ?? {})) {
                if (has > TRACE && pkg.items.get(part)?.fluid && !pkg.items.get(part).loose) {
                    fluids[part] = has;
                    ml += has;
                }
            }
            const ramp = ml > 0 ? this.rampAt(x, y) : null;
            if (ramp) {
                const stepMm = 1000 / pkg.TERRAIN_STEPS_PER_METER,
                    over = (t?.top ?? 0) * stepMm + ml / perMm - this.rampTop(ramp) * stepMm;
                if (!(over > 0) || this.isHoleRecord(t)) return null;
                for (const part of Object.keys(fluids)) fluids[part] *= over * perMm / ml;
                ml = over * perMm;
            }
            return ml > 0 ? {fluids, mm:ml / perMm} : null;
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
            const rules = this.gameMap.rules,
                v = evaluate(depth > rules.wadeDepth ? rules.swimCost : rules.wadeCost, WADE_VARS, {depth});
            return Number.isFinite(v) && v > 0 ? v : 1;
        },
        
        /*  Whether a piece height meters tall (a human, if not given) would be in over its
            wading depth on (x, y) (see above): swimming, or sinking. */
        mustSwim: function(x, y, height = WADE_HEIGHT) {
            return this.liquidShare(x, y, height) > this.gameMap.rules.wadeDepth;
        },
        
        /*  Whether the liquid on (x, y) can be swum in: most of it fluids that can be (see
            Items.js, swimmable). */
        canSwimIn: function(x, y) {
            const liquid = this.liquidOn(x, y);
            if (!liquid) return true;
            const all = Object.values(liquid.fluids).reduce((n, v) => n + v, 0),
                swims = Object.entries(liquid.fluids).reduce((n, [f, v]) => n + (pkg.items.get(f)?.swimmable === false ? 0 : v), 0);
            return swims * 2 > all;
        },
        
        /*  How hard a Swimming check is for piece p where it is: the swimDifficulty rule's,
            of the liquid's depth (a share of its height) and its load (see above). */
        swimDifficulty: function(p) {
            const depth = this.liquidShare(p.x, p.y, this.heightOf(p)),
                load = Math.min(2, this.encumbrance(p) ?? 0);
            return evaluate(this.gameMap.rules.swimDifficulty, SWIM_VARS, {depth, load}) || 0;
        },
        
        /*  Piece p is in over its wading depth (see mustSwim), after a step (or at a turn's
            end, treading, if tread): in a liquid that can be swum, a Swimming check (XP if
            it's made), failing which it takes the drowning damage and exhaustion (see
            above); in one that can't, the drowning damage. Logged. Returns whether it kept
            afloat (false too if it isn't in over its head: nothing's done). */
        swimStep: function(p, tread = false) {
            if (!this.pieces.has(p.id) || this.over || !this.mustSwim(p.x, p.y, this.heightOf(p))) return false;
            const liquid = this.liquidOn(p.x, p.y),
                all = Object.values(liquid.fluids).reduce((n, v) => n + v, 0),
                name = this.liquidName({kind:LIQUID, count:all, parts:{...liquid.fluids}}),
                swims = this.canSwimIn(p.x, p.y),
                check = swims ? this.skillCheck(p, SKILL_SWIMMING, this.swimDifficulty(p), 'success') : null;
            if (check?.success) {
                this.logCombat({kind:'swim', a:this.whoOf(p), tread, roll:check.roll, chance:check.chance});
                return true;
            }
            // (Each fluid's drowning, for its share)
            const hurts = {};
            for (const [f, ml] of Object.entries(liquid.fluids)) {
                for (const [type, range] of Object.entries(pkg.items.get(f)?.drowning ?? {})) {
                    hurts[type] = (hurts[type] ?? 0) + this.rollRange(...range) * ml / all;
                }
            }
            const {parts, total} = this.harmParts(p, hurts),
                hp = Math.round(total * 100) / 100;
            this.logCombat(check ? {kind:'swim-fail', a:this.whoOf(p), liquid:name, hp, roll:check.roll, chance:check.chance} :
                {kind:'sink', a:this.whoOf(p), liquid:name, hp});
            if (check) {
                const turns = this.gameMap.rules.swimExhaustion;
                if (turns > 0) this.addEffect(p, EFFECT_EXHAUSTED, turns);
            }
            if (total > 0) this.damage(p, parts, null);
            else this.fx(p.x, p.y, '0', '--miss', {});
            return false;
        },
        
        /*  How far a step from (ax, ay) onto (bx, by) climbs, in meters, up (above 0) or down
            (see Terrain.isClimb), for a piece height meters tall (a human, if not given): from
            as high as it can be where it is (the ground, see Terrain.riseOf; swimming, see
            mustSwim, anywhere up to the liquid's surface) up to the ground there, or from as
            low as it can be down to the surface of a liquid there (into a lake is to its
            surface), or 0 if it can be at the same height in both (within deep water, there's
            no climbing). */
        climbRiseOf: function(ax, ay, bx, by, height = WADE_HEIGHT) {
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
        
        /*  The share of a fall's damage the liquid on (x, y) takes off, falling into it: the
            fallCushion rule's, of depth (m) and density (see liquidDensity), from 0 to 1; 0
            with none. See Terrain.fallDamage. */
        fallCushion: function(x, y) {
            const liquid = this.liquidOn(x, y);
            if (!(liquid?.mm > 0)) return 0;
            const v = evaluate(this.gameMap.rules.fallCushion, FALL_CUSHION_VARS,
                {depth:liquid.mm / 1000, density:this.liquidDensity(liquid)});
            return Number.isFinite(v) ? clamp(v, 0, 1) : 0;
        },
        
        /*  How much piece p weighs, kg: itself (BODY_WEIGHT for a human's height, as the
            cube of its height) and what it carries (see Items.inventoryTotals). */
        weightOf: function(p) {
            return BODY_WEIGHT * (this.heightOf(p) / WADE_HEIGHT) ** 3 + (this.inventoryTotals(p)?.weight ?? 0) / 1000;
        },
        
        /*  How fast a current runs, cells a turn (see above): the currentSpeed rule's, of
            how fast the flow moves the liquid (what runs through a cell, flux, mm a turn,
            over how deep it is, mm, a millimeter at the least: see World.currents), 0 for
            none; on map m (the current one, if not given). The bubbles on it drift as fast,
            cells a second (see RenderTerrain.drawBubbles). */
        currentSpeed: function(flux, mm, m = this.gameMap) {
            if (!(flux > 0)) return 0;
            const v = evaluate(m.rules.currentSpeed, CURRENT_SPEED_VARS, {rate:flux / Math.max(1, mm)});
            return Number.isFinite(v) && v > 0 ? v : 0;
        },
        
        /*  The current where piece p is (see above): {speed (cells a turn: see
            currentSpeed), x, y (the way it runs, a
            unit long), chance (that it pushes p a cell this turn)}, or null if there's
            none, or it can't push p. */
        currentOn: function(p) {
            const liquid = this.liquidOn(p.x, p.y), current = this.world.currents.get(this.key(p.x, p.y));
            if (!liquid || !current) return null;
            const [vx, vy] = current, flux = Math.hypot(vx, vy),
                speed = this.currentSpeed(flux, liquid.mm),
                rules = this.gameMap.rules,
                depth = liquid.mm / 1000 / this.heightOf(p);
            if (!(flux > 0) || depth <= rules.currentPushDepth || speed < rules.currentPushSpeed) return null;
            // (The liquid's flow, by its fluids' shares)
            let all = 0, flow = 0;
            for (const [f, ml] of Object.entries(liquid.fluids)) {
                all += ml;
                flow += ml * (pkg.items.get(f)?.flow ?? 1);
            }
            const v = evaluate(rules.currentPush, CURRENT_VARS,
                    {depth, speed, density:this.liquidDensity(liquid), flow:flow / all, weight:this.weightOf(p)}),
                chance = clamp(Math.min(speed, Number.isFinite(v) ? v : 0), 0, 1);
            return chance > 0 ? {speed, x:vx / flux, y:vy / flux, chance} : null;
        },
        
        /*  At a turn's end, the current where piece p is may push it a cell (see above, and
            currentOn): one of the two ways round it either side of the way it runs, the
            nearer the likelier, or the other if that's blocked (a wall, a piece, a fixture
            in the way, a teleporter, a climb up, too low a ceiling); down a drop of more
            than a step, it takes the fall's damage (see Terrain.fallDamage); into a hole, it
            falls to its death (what it had lost with it, see Items.leaveRemains). Swept
            out of range of a piece it's linked to, the link breaks. It's moved as a step
            moves it (see Movement.applyMoves), costing nothing; logged. Returns whether it
            was pushed. */
        currentStep: function(p) {
            const current = this.pieces.has(p.id) && !this.over ? this.currentOn(p) : null;
            if (!current || this.combatRoll() >= current.chance) return false;
            // (The two ways either side of it, by how near each is)
            const angle = Math.atan2(current.y, current.x),
                off = w => Math.abs(Math.atan2(Math.sin(w.angle - angle), Math.cos(w.angle - angle))),
                [a, b] = [...WAYS].sort((u, v) => off(u) - off(v)),
                ways = this.combatRoll() < 1 - off(a) / (Math.PI / 3) ? [a, b] : [b, a],
                liquid = this.liquidOn(p.x, p.y),
                all = Object.values(liquid.fluids).reduce((n, v) => n + v, 0),
                name = this.liquidName({kind:LIQUID, count:all, parts:{...liquid.fluids}});
            for (const {dx, dy} of ways) {
                const [x, y] = this.step(p.x, p.y, dx, dy), t = this.terrainAt(x, y);
                if (this.isHole(x, y)) {
                    this.logCombat({kind:'swept-in', a:this.whoOf(p), liquid:name,
                        hole:this.surfaceOf(t)?.name?.toLowerCase() ?? ''});
                    this.motionFx(p, [p.x, p.y], [x, y]);
                    this.gameMap.board.delete(this.key(p.x, p.y));
                    p.x = x;
                    p.y = y;
                    this.placed(p);
                    this.gameMap.board.set(this.key(x, y), p.id);
                    const hp = p.vitals.hp;
                    this.damage(p, Math.ceil((hp.value - hp.min) / VITAL_UNIT) + 1, null);
                    return true;
                }
                const rise = this.climbRiseOf(p.x, p.y, x, y, this.heightOf(p));
                if (!this.isOpen(x, y) || this.pieceAt(x, y) || !this.roomFor(p, x, y) ||
                    rise > 0 && this.isClimb(rise, p)) continue;
                const hp = rise < 0 && this.isClimb(rise, p) ? this.fallDamage(-rise, x, y) : 0;
                this.applyMoves(p, [[p.id, x, y]]);
                this.fx(x, y, i18n('fx-swept'), '--miss', {});
                this.logCombat({kind:'swept', a:this.whoOf(p), liquid:name, hp});
                if (hp > 0) this.damage(p, hp, null, null, {type:DAMAGE_BLUDGEONING});
                if (this.pieces.has(p.id)) this.sweptApart(p);
                return true;
            }
            return false;
        },
        
        /*  Piece p has been swept along (see currentStep): its links to the pieces it's
            linked to (its parent, its children) that are out of the linkRange rule's now
            break, each logged. */
        sweptApart: function(p) {
            const range = this.gameMap.rules.linkRange,
                parent = this.parent(p),
                cut = [...parent && this.cellDist(p, parent) > range ? [[p, parent]] : [],
                    ...this.children(p).filter(c => this.cellDist(p, c) > range).map(c => [c, p])];
            for (const [child, from] of cut) {
                child.parentId = null;
                this.logCombat({kind:'swept-apart', a:this.whoOf(p), d:this.whoOf(child === p ? from : child)});
            }
            if (cut.length) this.recomputeRanks();
        },
        
        /*  Whether the liquid on (x, y) hurts what's in it (a fluid with immersion there). */
        liquidHarms: function(x, y) {
            const liquid = this.liquidOn(x, y);
            return !!liquid && Object.keys(liquid.fluids).some(f => pkg.items.get(f)?.immersion);
        },
        
        /*  Piece p is in the liquid on its cell: each fluid with immersion there does it that
            much damage, by type (see above), less its resistance and immunities (see
            Game.harmParts), rolled once for each tenth of its height the liquid's over, for
            its share of the liquid. Logged as what hurt it. Returns the HP it took. */
        immerse: function(p) {
            const liquid = this.liquidOn(p.x, p.y);
            if (!liquid || !this.pieces.has(p.id) || this.over) return 0;
            const all = Object.values(liquid.fluids).reduce((n, v) => n + v, 0),
                times = Math.min(10, Math.ceil(10 * liquid.mm / 1000 / this.heightOf(p) - 1e-9)),
                hurts = {},
                names = [];
            for (const [f, ml] of Object.entries(liquid.fluids)) {
                const immersion = pkg.items.get(f)?.immersion;
                if (!immersion) continue;
                names.push(pkg.items.get(f).name);
                for (const [type, range] of Object.entries(immersion)) {
                    let n = 0;
                    for (let i = 0; i < times; i++) n += this.rollRange(...range);
                    hurts[type] = (hurts[type] ?? 0) + n * ml / all;
                }
            }
            const {parts, total} = this.harmParts(p, hurts);
            if (!names.length) return 0;
            this.logCombat({kind:'gas', d:this.whoOf(p), dmg:Math.round(total * 100) / 100, gas:names.join(', ')});
            if (total > 0) this.damage(p, parts, null);
            else this.fx(p.x, p.y, '0', '--miss', {});
            return total;
        },
        

        // ---- Liquids (see above) ----
        /*  Whether item it is a liquid. */
        isLiquid: function(it) {return it?.kind === LIQUID && isObj(it.parts);},
        
        /*  A liquid (not yet an item: no id) of ml milliliters of id, a fluid or a mix (see
            liquids.sharesOf); or in shares ({fluid:share}). */
        liquidOf: function(id, ml) {return this.liquidOfShares(pkg.liquids.sharesOf(id) ?? {}, ml);},
        liquidOfShares: function(shares, ml) {
            return {kind:LIQUID, count:ml, parts:Object.fromEntries(Object.entries(shares).map(([f, s]) => [f, s * ml]))};
        },
        
        /*  A new item, a liquid of ml milliliters of id (see liquidOf). */
        makeLiquid: function(id, ml) {return {id:this.nextItemId++, ...this.liquidOf(id, ml)};},
        
        /*  What liquid it is made of, each fluid's share of it: {fluid:share}. */
        liquidShares: function(it) {return sharesOfParts(it.parts ?? {});},
        
        /** @private The fluid liquid it has the most of, or null if it's empty. */
        _mainFluid: function(it) {
            const [main] = Object.entries(it.parts ?? {}).sort((a, b) => b[1] - a[1]);
            return main ? main[0] : null;
        },
        
        /*  What liquid it is called (see above). */
        liquidName: function(it) {
            const shares = this.liquidShares(it), named = pkg.liquids.nameFor(shares), main = this._mainFluid(it);
            return named?.name ?? (main ? pkg.items.get(main)?.name ?? main : pkg.items.get(LIQUID).name);
        },
        
        /*  What liquid it is, in words: its name's description, or its main fluid's. */
        liquidDescription: function(it) {
            const named = pkg.liquids.nameFor(this.liquidShares(it)), main = this._mainFluid(it);
            return named?.description ?? (main ? pkg.items.get(main)?.description ?? '' : '');
        },
        
        /*  How much of liquid it is drunk at once, in milliliters: its name's dose, or its
            main fluid's (see Items.parseItem: dose, as many of it as its volume is). */
        liquidDose: function(it) {
            const named = pkg.liquids.nameFor(this.liquidShares(it)), main = pkg.items.get(this._mainFluid(it));
            return named?.dose ?? (main ? main.dose * main.volume : 1);
        },
        
        /*  What liquid it weighs, in grams: each fluid's weight, for so much of it. */
        liquidWeight: function(it) {
            return Object.entries(it.parts ?? {}).reduce((n, [f, ml]) => {
                const k = pkg.items.get(f);
                return n + (k ? k.weight / k.volume * ml : ml);
            }, 0);
        },
        
        /*  The parts a liquid would have with item it in it as well: it's, if it's a
            liquid, or for something that dissolves (see Items.parseItem), the fluid it
            becomes, its volume of it. {fluid:ml} */
        _partsWith: function(parts, it) {
            const out = {...parts},
                add = this.isLiquid(it) ? it.parts : {[this.itemKind(it).dissolves]:this.itemVolume(it)};
            for (const [f, ml] of Object.entries(add)) out[f] = (out[f] ?? 0) + ml;
            return out;
        },
        
        /*  Why item it (a liquid, or something that dissolves) can't join liquid there:
            'unmixable' (one of them has a fluid that doesn't mix: see Items.parseItem,
            mixes), the trait (see above) of the two together that withstands (what holds
            it can withstand: ids) doesn't have, or ''. */
        mixProblem: function(there, it, withstands) {
            const parts = there ? this._partsWith(there.parts, it) : this._partsWith({}, it),
                present = Object.keys(parts).filter(f => parts[f] > TRACE),
                loner = present.length > 1 && present.some(f => pkg.items.get(f)?.mixes === false);
            return loner ? 'unmixable' :
                pkg.liquids.traitsFor(sharesOfParts(parts)).find(t => !withstands.includes(t)) ?? '';
        },
        
        /*  Item it (a liquid, or something that dissolves) joins liquid there (it's used
            up). */
        mixInto: function(there, it) {
            there.parts = this._partsWith(there.parts, it);
            there.count = Object.values(there.parts).reduce((n, v) => n + v, 0);
        },
        
        /*  Takes ml milliliters out of liquid it, each fluid in its share: a new item of
            them. */
        splitLiquid: function(it, ml) {
            const take = Math.min(ml, it.count), f = it.count > 0 ? take / it.count : 0,
                out = {id:this.nextItemId++, kind:LIQUID, count:take, parts:{}};
            for (const [fluid, v] of Object.entries(it.parts)) {
                out.parts[fluid] = v * f;
                it.parts[fluid] = v - v * f;
                if (it.parts[fluid] < TRACE) delete it.parts[fluid];
            }
            it.count -= take;
            return out;
        },
        
        /*  How much of fluid there is in holder's liquids (at any depth), in milliliters. */
        fluidIn: function(holder, fluid) {
            return (holder.inventory?.items ?? []).reduce((n, it) =>
                n + (this.isLiquid(it) ? it.parts[fluid] ?? 0 : 0) + this.fluidIn(it, fluid), 0);
        },
        
        // ---- Bodies (see above) ----
        /*  Gives piece p its body: what its species' "body" gives it, and what its blood
            is when it's whole (full: {fluid:ml}, what healing makes it back to: see
            restoreBlood). */
        giveBody: function(p) {
            p.body = {inventory:{items:[]}};
            this.rollItems(p.body, pkg.species.get(p.species)?.body ?? [], this.rngFor('body', p.id));
            const blood = this.bloodOf(p);
            if (blood) p.body.full = {...blood.parts};
        },
        
        /*  How many milliliters of its blood piece p loses for a wound of hp HP (the
            bloodLoss rule's, of its whole blood: see giveBody), or makes back for as many
            healed. */
        bloodLoss: function(p, hp) {
            const whole = Object.values(p.body?.full ?? {}).reduce((n, v) => n + v, 0);
            return whole > 0 && hp > 0 ? Math.max(0, evaluate(this.gameMap.rules.bloodLoss, BLOOD_LOSS_VARS,
                {hp, maxHp:this.maxHpOf(p), blood:whole}) || 0) : 0;
        },
        
        /*  Piece p, wounded for hp HP (see Game.damage), bleeds onto its cell (see
            Terrain.addToMix): so much of its blood (see bloodLoss), each fluid in it in its
            share, its alcohol too. */
        bleed: function(p, hp) {
            const blood = this.bloodOf(p),
                all = blood ? Object.values(blood.parts).reduce((n, v) => n + v, 0) : 0,
                ml = Math.min(all, all > 0 ? this.bloodLoss(p, hp) : 0);
            if (ml > 0) {
                const f = ml / all, out = {};
                for (const [fluid, v] of Object.entries(blood.parts)) {
                    out[fluid] = v * f;
                    blood.parts[fluid] = v - v * f;
                    if (blood.parts[fluid] < TRACE) delete blood.parts[fluid];
                }
                blood.count = Object.values(blood.parts).reduce((n, v) => n + v, 0);
                this.addToMix(p.x, p.y, out);
            }
        },
        
        /*  Piece p, healed hp HP (see Vitals.heal), makes back the blood it would have lost
            for them (see bloodLoss): of each fluid of its whole blood, its share, up to what
            it has of it when whole. */
        restoreBlood: function(p, hp) {
            const blood = this.bloodOf(p), full = p.body?.full ?? {},
                whole = Object.values(full).reduce((n, v) => n + v, 0),
                ml = blood && whole > 0 ? this.bloodLoss(p, hp) : 0;
            if (ml > 0) {
                for (const [fluid, v] of Object.entries(full)) {
                    const add = Math.min(ml * v / whole, Math.max(0, v - (blood.parts[fluid] ?? 0)));
                    if (add > 0) blood.parts[fluid] = (blood.parts[fluid] ?? 0) + add;
                }
                blood.count = Object.values(blood.parts).reduce((n, v) => n + v, 0);
            }
        },
        
        /*  Piece p's blood: the liquid in its body (with what it's absorbed in it), or null
            if it has none. */
        bloodOf: function(p) {return (p.body?.inventory?.items ?? []).find(it => this.isLiquid(it)) ?? null;},
        
        /*  What of ml milliliters of liquid it (being drunk) piece p absorbs into its blood
            (the absorbed fluids: alcohol). */
        absorb: function(p, it, ml) {
            const blood = this.bloodOf(p), f = it.count > 0 ? ml / it.count : 0;
            if (blood) {
                for (const [fluid, v] of Object.entries(it.parts)) {
                    if (pkg.items.get(fluid)?.absorbed && v * f > 0) blood.parts[fluid] = (blood.parts[fluid] ?? 0) + v * f;
                }
                blood.count = Object.values(blood.parts).reduce((n, v) => n + v, 0);
                this.updateDrink(p);
            }
        },
        
        /*  Piece p's blood alcohol (the bloodAlcohol rule's, of what's in its blood), or 0
            if it has no blood. */
        bloodAlcohol: function(p) {
            const blood = this.bloodOf(p), b = blood?.parts[BLOOD] ?? 0;
            return b > 0 ? Math.max(0, evaluate(this.gameMap.rules.bloodAlcohol, BLOOD_ALCOHOL_VARS,
                {alcohol:blood.parts[ALCOHOL] ?? 0, blood:b}) || 0) : 0;
        },
        
        /*  How many milliliters of piece p's alcohol go each turn (the alcoholBurn rule's). */
        alcoholBurn: function(p) {
            return Math.max(0, evaluate(this.gameMap.rules.alcoholBurn, ALCOHOL_BURN_VARS,
                {...this.statVars(p), blood:this.bloodOf(p)?.parts[BLOOD] ?? 0}) || 0);
        },
        
        /** @private The drink effects, by the blood alcohol each starts at. */
        _drinkStages: function() {
            return pkg.effects.list().filter(e => e.bloodAlcohol !== null).sort((a, b) => a.bloodAlcohol - b.bloodAlcohol);
        },
        
        /** @private The blood alcohol piece p's sleeping drink effect (kind) ends at, by
            which of its stages (wakesAt or rousableAt): that of the one above it. */
        _drinkWakes: function(kind, stage) {
            const at = pkg.effects.get(kind[stage])?.bloodAlcohol ?? 0;
            return this._drinkStages().find(s => s.bloodAlcohol > at)?.bloodAlcohol ?? Infinity;
        },
        
        /*  Whether piece p, out cold with drink (see above), could be roused: its blood
            alcohol is down to its effect's rousableAt's. */
        drinkRousable: function(p) {
            const kind = pkg.effects.get(this.intoxicationOn(p)?.id);
            return !!kind?.sleeps && this.bloodAlcohol(p) < this._drinkWakes(kind, 'rousableAt');
        },
        
        /*  Piece p's drink effect, by its blood alcohol now (see above): rousing it (if it
            can be), it wakes. Each lasts as long as it would take its blood alcohol to drop
            below what it's for, by the alcoholBurn rule (shown: the effect ends then, or
            becomes another). */
        updateDrink: function(p, roused = false) {
            const bac = this.bloodAlcohol(p), stages = this._drinkStages(),
                was = this.intoxicationOn(p), wasKind = pkg.effects.get(was?.id),
                reached = [...stages].reverse().find(s => bac >= s.bloodAlcohol) ?? null;
            let next = reached, until = reached?.bloodAlcohol ?? 0;
            if (wasKind?.sleeps && !reached?.sleeps) {
                // (Out cold till it's down to its wakesAt's, or roused, its rousableAt's)
                const wakes = this._drinkWakes(wasKind, roused ? 'rousableAt' : 'wakesAt');
                if (bac >= wakes) {
                    next = stages.find(s => s.sleeps);
                    until = wakes;
                }
            }
            if (next?.id !== was?.id) {
                if (was) this.removeEffect(p, was.id);
                if (next) this.addEffect(p, next.id, 1);
            }
            if (next) {
                const burn = this.alcoholBurn(p), alcohol = this.bloodOf(p)?.parts[ALCOHOL] ?? 0,
                    turns = burn > 0 && bac > 0 ? Math.ceil(alcohol * (bac - until) / bac / burn) : 999;
                this.intoxicationOn(p).countdown = Math.max(2, turns + 1);
            }
            if (next?.sleeps && this.hasNeeds(p)) {
                // (Asleep while it lasts: see Needs.js)
                if (!wasKind?.sleeps) {
                    for (const id of [EFFECT_SETTLING, EFFECT_RESTING, EFFECT_NODDING_OFF]) this.removeEffect(p, id);
                }
                const sleeping = this.effectOn(p, EFFECT_SLEEPING);
                if (sleeping) {
                    sleeping.countdown = Math.max(sleeping.countdown, 2);
                } else {
                    this.addEffect(p, EFFECT_SLEEPING, 2);
                }
            } else if (wasKind?.sleeps) {
                this.wake(p);
            }
        },
        
        /*  Housekeeping: each piece in a current may be swept along a cell (see
            currentStep), then each in a liquid that hurts is hurt by it (see immerse), one
            over its head swims or sinks (see swimStep), its
            alcohol goes (see alcoholBurn), its drink effect follows (see updateDrink), and an
            effect that hurts takes its HP (which can kill it). */
        tickBodies: function() {
            for (const p of [...this.mapPieces()]) {
                // (Swept along first, by a current: see currentStep)
                this.currentStep(p);
                const blood = this.bloodOf(p);
                if (!this.pieces.has(p.id) || this.over) continue;
                // (In a liquid that hurts, or over its head: see immerse, swimStep)
                if (this.liquidHarms(p.x, p.y)) this.immerse(p);
                if (this.mustSwim(p.x, p.y, this.heightOf(p))) this.swimStep(p, true);
                if (!this.pieces.has(p.id) || this.over) continue;
                if (blood?.parts[ALCOHOL] > 0) {
                    blood.parts[ALCOHOL] = Math.max(0, blood.parts[ALCOHOL] - this.alcoholBurn(p));
                    if (blood.parts[ALCOHOL] < TRACE) delete blood.parts[ALCOHOL];
                    blood.count = Object.values(blood.parts).reduce((n, v) => n + v, 0);
                }
                if (blood?.parts[ALCOHOL] > 0 || this.intoxicationOn(p)) this.updateDrink(p);
                // (What each effect hurts, by damage type: see Effects.js, hurts)
                for (const e of [...p.effects ?? []]) {
                    const hurts = pkg.effects.get(e.id)?.hurts;
                    if (hurts && this.pieces.has(p.id)) {
                        for (const d of this.harmParts(p, hurts).parts) {
                            if (this.pieces.has(p.id)) this.changeHp(p, -d.dmg, d.type);
                        }
                    }
                }
            }
        }
    });
})(hc);
