/*  Liquids (a module included in Game).
    
    A liquid is a mix of fluids (the item kinds with "fluid":true: water, alcohol, blood,
    lava...): an item of kind "liquid", whose count is how much of it there is, in
    milliliters, and whose parts say how much of that is each fluid, {fluid:ml}. There are
    no items of a fluid itself: making one (a canteen's water: see Items.makeItem) makes a
    liquid of it alone; so does making one of a mix the data names (items.json5's
    "liquidMixes": ale, salt water...), in its shares.
    
    What holds fluids (see ItemKinds.js: inventory, "fluids") holds one liquid. Another put in
    it joins it, the parts added together; and something that dissolves (salt) goes in
    too, as so much of a fluid (see ItemKinds.js: dissolves). Some of a liquid taken out
    (poured into something else, drunk) takes each fluid in its share. A liquid can't have
    two fluids if one of them doesn't mix ("mixes":false: lava), nor go in what doesn't
    withstand its traits (items.json5's "liquidTraits": a trait's id, and when a liquid
    has it, a formula of its fluids' shares; what holds it must withstand it).
    
    A liquid is named for the fluid it's all of, if it is; else by the first of
    items.json5's "liquidNames" whose formula holds ("water > 0.9 && salt_granules > 0.02":
    salt water), its last ("*") if none does. Drinking it does what its fluids do, each for
    its share (see Eating.consumeEffects), a dose at a time: the name's dose, if it gives
    one, else its main fluid's.
    
    Solutions (Maynard, 12-13): what dissolves in water (salt, acid powder, vinegar powder:
    see items.json5, solubility) is a part of a liquid, dissolved, as much of it as the
    water there holds; on the ground (see balance) the rest lies as its crust, a loose
    material (salt crust) that stays put while the dissolved part runs with its water.
    Water drying off leaves more of it as crust; water running onto it dissolves it
    again. Acid is a mix, water and acid powder, and vinegar water and vinegar powder:
    what they do, they do by the share of powder dissolved in them (see items.json5's
    "liquidMixes" and "liquidNames": weak acid is acidic water). What a fluid leaves as
    it dries, one way (blood, dried blood: residue), see Flow.js.
    
    A piece's body, its blood and what's drunk into it: see Bodies.js. Wading, swimming
    and currents, in liquid: see Swimming.js. */
(pkg => {
    'use strict';
    
    const {isObj, attrs:{evaluate, formulaProblem}, Parts} = pkg,
        
        LIQUID = 'liquid',     // the item kind a liquid is
        FLARES = 0.3,          // how much fire what burns makes, burnt all at once, % a mL (see sear)
        TRACE = Parts.TRACE,   // less of a fluid than this (in milliliters) is none (see Parts.js)
        SOLVENT = 'water',     // what dissolves, dissolves in (see balance)
        
        // (Non-empty text: see Check.js)
        isText = pkg.check.text,
        isShare = v => Number.isFinite(v) && v >= 0;
    
    // The data's liquid tables (see define): the fluids, in the order of their kinds; what
    // a liquid can have in it (the fluids, and what dissolves becomes: salt); the mixes,
    // {id:{part:share}} (shares that sum to 1); the names, [{when, name, dose,
    // description}]; and the traits, {id:formula}.
    let fluids = [],
        parts = [],
        solutes = [],     // what dissolves in water: [{id, solubility, crust}] (see balance)
        deposits = new Set(), // the loose materials that are crusts and residues (see isDeposit)
        mixes = {},
        names = [],
        traits = {};
    
    // A liquid's shares, {part:share}, as values for a formula of its parts
    const shareValues = shares => Object.fromEntries(parts.map(f => [f, shares[f] ?? 0])),
        holds = (when, shares) => when === '*' || !!evaluate(when, parts, shareValues(shares));
    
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
            solutes = [];
            deposits = new Set();
            const isLoose = id => !!pkg.items.get(id)?.loose && pkg.items.get(id).id === id;
            for (const k of pkg.items.list()) {
                if (k.crust && !isLoose(k.crust)) {
                    problems.push(`${k.id}'s crust ${k.crust} should be a loose material's id`);
                } else if (k.crust) {
                    solutes.push({id:k.id, solubility:k.solubility, crust:k.crust});
                    deposits.add(k.crust);
                }
                if (k.residue && !isLoose(k.residue.kind)) {
                    problems.push(`${k.id}'s residue ${k.residue.kind} should be a loose material's id`);
                } else if (k.residue) {
                    deposits.add(k.residue.kind);
                }
            }
            mixes = {};
            for (const [id, m] of Object.entries(data.liquidMixes ?? {})) {
                if (isObj(m) && Object.entries(m).every(([f, v]) => parts.includes(f) && isShare(v)) &&
                    Object.values(m).some(v => v > 0)) {
                    mixes[id] = Parts.shares(m);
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
        nameFor: shares => Parts.present(shares).length <= 1 ? null : names.find(n => holds(n.when, shares)) ?? null,
        
        /*  The traits a liquid of shares ({fluid:share}) has (see above): [ids]. */
        traitsFor: shares => Object.entries(traits).filter(([, when]) => holds(when, shares)).map(([id]) => id),
        
        /*  What lies on a cell, mix ({part:mL}), comes to rest (see above): of each solute,
            as much as the water there holds (its solubility times the water) is dissolved,
            the rest its crust. Changes mix (but only checks, if apply is false); returns
            whether it changes it (by more than a trace). */
        balance: (mix, apply = true) => {
            let changed = false;
            for (const {id, solubility, crust} of solutes) {
                const has = mix[id] ?? 0, all = has + (mix[crust] ?? 0);
                if (!(all > TRACE)) continue;
                const dissolved = Math.min(all, (mix[SOLVENT] ?? 0) * solubility);
                if (Math.abs(dissolved - has) <= TRACE) continue;
                if (!apply) return true;
                changed = true;
                mix[id] = dissolved;
                mix[crust] = all - dissolved;
            }
            return changed;
        },
        
        /*  Whether id is a loose material something leaves on the ground (a solute's crust,
            a fluid's residue: see above), that isn't tracked about on feet (see
            Movement.pickUpTrack). */
        isDeposit: id => deposits.has(id)
    };
    
    pkg.Liquids = new JS.Module('Liquids', {
        // ---- Liquids (see above) ----
        /*  Whether item it is a liquid. */
        isLiquid: function(it) {return it?.kind === LIQUID && isObj(it.parts);},
        
        /*  A liquid (not yet an item: no id) of ml milliliters of id, a fluid or a mix (see
            liquids.sharesOf); or in shares ({fluid:share}). */
        liquidOf: function(id, ml) {return this.liquidOfShares(pkg.liquids.sharesOf(id) ?? {}, ml);},
        liquidOfShares: function(shares, ml) {return {kind:LIQUID, count:ml, parts:Parts.scale(shares, ml)};},
        
        /*  A new item, a liquid of ml milliliters of id (see liquidOf). */
        makeLiquid: function(id, ml) {return {id:this.nextItemId++, ...this.liquidOf(id, ml)};},
        
        /*  What liquid it is made of, each fluid's share of it: {fluid:share}. */
        liquidShares: function(it) {return Parts.shares(it.parts ?? {});},
        
        /*  The fluid liquid it has the most of, or null if it's empty. */
        mainFluid: function(it) {return Parts.main(it.parts);},
        
        /*  Whether liquid it is the mix with this id (one of "liquidMixes": acid), whatever
            little else is in it: all of its fluids in it, and one of them what it has the most
            of. */
        isMixOf: function(it, id) {
            const shares = pkg.liquids.sharesOf(id);
            return !!shares && Object.hasOwn(shares, this.mainFluid(it)) && Object.keys(shares).every(f => it.parts[f] > 0);
        },
        
        /*  What liquid it is called (see above). */
        liquidName: function(it) {
            const shares = this.liquidShares(it), named = pkg.liquids.nameFor(shares), main = this.mainFluid(it);
            return named?.name ?? (main ? pkg.items.get(main)?.name ?? main : pkg.items.get(LIQUID).name);
        },
        
        /*  How much of liquid it is drunk at once, in milliliters: its name's dose, or its
            main fluid's (see ItemKinds.js: dose, as many of it as its volume is). */
        liquidDose: function(it) {
            const named = pkg.liquids.nameFor(this.liquidShares(it)), main = pkg.items.get(this.mainFluid(it));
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
            liquid, or for something that dissolves (see ItemKinds.js), the fluid it
            becomes, its volume of it. {fluid:ml} */
        _partsWith: function(parts, it) {
            return Parts.add(parts, this.isLiquid(it) ? it.parts : {[this.itemKind(it).dissolves]:this.itemVolume(it)});
        },
        
        /*  Why item it (a liquid, or something that dissolves) can't join liquid there:
            'unmixable' (one of them has a fluid that doesn't mix: see ItemKinds.js,
            mixes), the trait (see above) of the two together that withstands (what holds
            it can withstand: ids) doesn't have, or ''. */
        mixProblem: function(there, it, withstands) {
            const parts = there ? this._partsWith(there.parts, it) : this._partsWith({}, it),
                present = Parts.present(parts, TRACE),
                loner = present.length > 1 && present.some(f => pkg.items.get(f)?.mixes === false);
            return loner ? 'unmixable' :
                pkg.liquids.traitsFor(Parts.shares(parts)).find(t => !withstands.includes(t)) ?? '';
        },
        
        /*  What lies on (x, y) (mix, {part:mL}, changed) with something that sears in it (lava:
            see items.json5, sears; Maynard, 12-23, water poured on it) loses what else is
            liquid there: as much as so much of it can boil away (its boils, mL for each mL of
            it), each fluid in its share, going up as its gas (its boils: water's steam), if it
            has one, and else burnt away (what burns, oil, in a burst of fire: see Fires.js);
            what did it cools, to its into. (While a map's being made, no gas: see
            Flow.settleSpills.) Returns the gases, [[id, %]], for boilAway to put in the air
            once it's down. */
        sear: function(mix) {
            const hot = Object.keys(mix).find(f => mix[f] > 0 && pkg.items.get(f)?.sears);
            if (!hot) return [];
            const {boils, into} = pkg.items.get(hot).sears,
                wet = Object.entries(mix).filter(([f, ml]) => ml > 0 && f !== hot && !pkg.items.get(f)?.loose),
                all = wet.reduce((n, [, ml]) => n + ml, 0), gases = [];
            if (!(all > 0)) return [];
            // (What burns, burns: a burst of fire, and it takes nothing from what lit it)
            const burnt = wet.filter(([f]) => pkg.items.get(f)?.combusts), rest = wet.filter(([f]) => !pkg.items.get(f)?.combusts),
                damp = rest.reduce((n, [, ml]) => n + ml, 0);
            for (const [f, ml] of burnt) {
                const {boils:up, combusts} = pkg.items.get(f);
                gases.push(['fire', Math.min(200, FLARES * ml * combusts.heat / pkg.TERRAIN_CELL_AREA)]);
                if (up) gases.push([up.gas, Math.min(200, ml / up.ml / pkg.TERRAIN_CELL_AREA)]);
                delete mix[f];
            }
            if (!(damp > 0)) return gases;
            const share = Math.min(1, mix[hot] * boils / damp), cooled = damp * share / boils;
            for (const [f, ml] of rest) {
                const kind = pkg.items.get(f);
                if (kind?.boils) gases.push([kind.boils.gas, ml * share / kind.boils.ml / pkg.TERRAIN_CELL_AREA]);
                if (share < 1) mix[f] = ml * (1 - share); else delete mix[f];
            }
            if (mix[hot] - cooled > TRACE) mix[hot] -= cooled; else delete mix[hot];
            mix[into] = (mix[into] ?? 0) + cooled;
            return gases;
        },
        
        /*  gases (see sear) go up over (x, y). */
        boilAway: function(x, y, gases) {
            if (!this._making) for (const [id, n] of gases) this.addGas(x, y, id, n);
        },
        
        /*  Item it (a liquid, or something that dissolves) joins liquid there (it's used
            up). */
        mixInto: function(there, it) {
            there.parts = this._partsWith(there.parts, it);
            there.count = Parts.total(there.parts);
        },
        
        /*  Takes ml milliliters out of liquid it, each fluid in its share: a new item of
            them. */
        splitLiquid: function(it, ml) {
            const take = Math.min(ml, it.count), f = it.count > 0 ? take / it.count : 0,
                out = {id:this.nextItemId++, kind:LIQUID, count:take, parts:Parts.split(it.parts, f)};
            it.count -= take;
            return out;
        },
        
        /*  How much of fluid there is in holder's liquids (at any depth), in milliliters. */
        fluidIn: function(holder, fluid) {
            return (holder.inventory?.items ?? []).reduce((n, it) =>
                n + (this.isLiquid(it) ? it.parts[fluid] ?? 0 : 0) + this.fluidIn(it, fluid), 0);
        }
    });
})(hc);
