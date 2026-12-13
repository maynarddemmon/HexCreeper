/*  Eating and drinking: what can be eaten or drunk, what a dose does, and a piece of
    yours eating or drinking what it can get at, or from a fluid source (a module included
    in Game). What each kind does: its quench, satiates, rests, heals, hurts and dose (see
    Items.js). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {isObj, VITAL_UNIT, STAT_VARS, rollD100, Items:{CONSUME_EFFECTS}} = pkg,
        
        // Amounts (points, or [min, max], "crit" and a save: see Damage.isAmount): one times
        // f, and two added together (a range if either is, critical if either is; their
        // save, if they have the same one, else none: each fluid of a liquid has its own
        // rolled, see Eating.consume)
        scaleAmount = (v, f) => Array.isArray(v) ? [v[0] * f, v[1] * f, ...v.slice(2)] : v * f,
        addAmounts = (a, b) => {
            if (!Array.isArray(a) && !Array.isArray(b)) return a + b;
            const x = pkg.Damage.amountOf(a), y = pkg.Damage.amountOf(b);
            if (!x.max) return b;
            if (!y.max) return a;
            return [
                x.min + y.min, x.max + y.max, ...x.crit || y.crit ? ['crit'] : [],
                ...x.save && x.save === y.save ? [x.save] : []
            ];
        },
        // Maps by damage type of amounts (an amount: all of them; see Damage.js): one times
        // f, two added together, and the most one gives
        scaleMap = (m, f) => isObj(m) ? Object.fromEntries(Object.entries(m).map(([k, v]) => [k, scaleAmount(v, f)])) :
            scaleAmount(m, f),
        addMaps = (a, b) => {
            if (!isObj(a) && !isObj(b)) return addAmounts(a ?? 0, b ?? 0);
            const asMap = v => isObj(v) ? v : Array.isArray(v) || v ? {ALL:v} : {},
                out = {...asMap(a)};
            for (const [k, v] of Object.entries(asMap(b))) out[k] = addAmounts(out[k] ?? 0, v);
            return out;
        },
        mostOf = m => isObj(m) ? Math.max(0, ...Object.values(m).map(v => pkg.Damage.amountOf(v).max)) :
            pkg.Damage.amountOf(m).max;
    
    pkg.Eating = new JS.Module('Eating', {
        /*  Whether a kind can be eaten or drunk: it quenches, satiates or rests (some
            species, at least), heals or hurts; or a liquid (an item: see Liquids.js),
            whether any of its fluids can be, or is absorbed (alcohol). */
        isConsumable: function(kind) {
            return this.isLiquid(kind) ?
                Object.keys(kind.parts).some(f => this.isConsumable(pkg.items.get(f)) || pkg.items.get(f)?.absorbed) :
                !!kind && (CONSUME_EFFECTS.some(e => Object.values(kind[e] ?? {}).some(Boolean)) ||
                    mostOf(kind.heals) > 0 || mostOf(kind.hurts) > 0);
        },
        
        /*  What item it is eaten or drunk as (see isConsumable, consumeEffects): a liquid
            itself, anything else its kind. */
        consumedAs: function(it) {return this.isLiquid(it) ? it : this.itemKind(it);},
        
        /*  How many of item it are eaten or drunk at once: its kind's dose (a liquid's, so
            many milliliters: see Liquids.liquidDose). */
        doseOf: function(it) {return this.isLiquid(it) ? this.liquidDose(it) : this.itemKind(it).dose;},
        
        /** @private What n of a kind does for piece p by its species (see consumeEffects),
            before what its needs make of it: {quench, satiates, rests, heals, hurts}. */
        _rawEffects: function(p, kind, n) {
            const lineage = pkg.species.lineage(p.species),
                share = n / kind.dose,
                of = table => (table[lineage.find(id => id in table)] ?? table['*'] ?? 0) * share,
                effects = Object.fromEntries(CONSUME_EFFECTS.map(e => [e, of(kind[e] ?? {})]));
            return {...effects, heals:scaleMap(kind.heals ?? 0, share), hurts:scaleMap(kind.hurts ?? {}, share)};
        },
        
        /*  What eating or drinking n of a kind (a dose of it, if not given) would do for
            piece p now, by its species (see parseItem: its own, else the nearest it
            extends, else "*"): {quench, satiates, rests, heals (an amount, or a heals map
            of them: see Damage.isAmount, Vitals.healMap), hurts (by damage type, of
            amounts)}, in points (as much less as n is less than a dose: a range's ends
            each so). For a liquid (an item: see Liquids.js), n milliliters of it (a dose,
            if not given), each of its fluids doing as much as its share of that is of it
            (ranges adding up, critical if any is). What quench and satiates add counts for more the
            emptier thirst and hunger are (see Needs.consumedGain). */
        consumeEffects: function(p, kind, n = this.isLiquid(kind) ? this.liquidDose(kind) : kind.dose) {
            let effects;
            if (this.isLiquid(kind)) {
                effects = {...Object.fromEntries([...CONSUME_EFFECTS, 'heals'].map(e => [e, 0])), hurts:{}};
                for (const [f, share] of Object.entries(this.liquidShares(kind))) {
                    const fluid = pkg.items.get(f);
                    if (fluid) {
                        for (const [e, v] of Object.entries(this._rawEffects(p, fluid, n * share / fluid.volume))) {
                            effects[e] = e === 'heals' || e === 'hurts' ? addMaps(effects[e], v) : effects[e] + v;
                        }
                    }
                }
            } else {
                effects = this._rawEffects(p, kind, n);
            }
            for (const [e, need] of [['quench', 'thirst'], ['satiates', 'hunger']]) {
                effects[e] = this.consumedGain(p, need, VITAL_UNIT * effects[e]) / VITAL_UNIT;
            }
            return effects;
        },
        
        /*  Piece p eats or drinks n of item it (see consumeEffects): its thirst goes
            by its quench, its hunger by its satiates, its fatigue by its rests (see
            Needs.js); what's absorbed of a liquid goes into its blood (see
            Bodies.absorb); it's healed by its heals (see Vitals.healMap), and hurt by its
            hurts, less its resistance (see Game.harmParts, Needs.changeHp: it can kill
            it), each amount rolled (see rollAmount), a critical one's healing critical
            wounds too (first: see Vitals.heal), or hurting as a critical wound. A hurt
            with a save does none if p makes it (see saveChance: a d100 roll at or under
            it), logged; a liquid's fluids each their own (Maynard, 12-12). */
        consume: function(p, it, n) {
            const kind = this.consumedAs(it),
                {quench, satiates, heals, rests} = this.consumeEffects(p, kind, n);
            this.changeNeed(p, 'thirst', VITAL_UNIT * quench);
            this.changeNeed(p, 'hunger', VITAL_UNIT * satiates);
            this.changeNeed(p, 'fatigue', VITAL_UNIT * rests);
            if (this.isLiquid(it)) this.absorb(p, it, n);
            if (mostOf(heals) > 0) {
                const map = isObj(heals) ? heals : {ALL:heals},
                    rolled = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, this.rollAmount(v)])),
                    crit = Object.fromEntries(Object.entries(map).map(([k, v]) => [k, pkg.Damage.amountOf(v).crit])),
                    shown = this.healMap(p, rolled, {crit});
                if (shown) this.fx(p.x, p.y, `+${shown} HP`, '--heal', {});
            }
            for (const hurts of this._hurtsEach(p, kind, n)) {
                for (const [type, v] of Object.entries(hurts ?? {})) {
                    const {max, crit, save} = pkg.Damage.amountOf(v);
                    if (!(max > 0) || !this.pieces.has(p.id)) continue;
                    if (save && rollD100(() => this.combatRoll()) <= this.saveChance(p, save)) {
                        this.logCombat({kind:'shrug', a:this.whoOf(p), type});
                        this.fx(p.x, p.y, i18n('fx-shrug'), '--miss', {});
                        continue;
                    }
                    for (const d of this.harmParts(p, {[type]:this.rollAmount(v)}).parts) {
                        if (this.pieces.has(p.id)) this.changeHp(p, -d.dmg, d.type, {}, crit);
                    }
                }
            }
        },
        
        /** @private What hurts piece p eating or drinking n of kind (see consumeEffects):
            a list of maps by damage type, a liquid's one for each of its fluids (each its
            own saves), anything else's its own. */
        _hurtsEach: function(p, kind, n = this.isLiquid(kind) ? this.liquidDose(kind) : kind.dose) {
            if (!this.isLiquid(kind)) return [this._rawEffects(p, kind, n).hurts];
            return Object.entries(this.liquidShares(kind)).map(([f, share]) => [pkg.items.get(f), share])
                .filter(([fluid]) => fluid?.hurts).map(([fluid, share]) => this._rawEffects(p, fluid, n * share / fluid.volume).hurts);
        },
        
        /*  The % chance piece p makes save (a formula of its stats as they are now: see
            Needs.statVars), from 0 to 100 (none, if it makes no sense). */
        saveChance: function(p, save) {
            const n = pkg.attrs.evaluate(save, STAT_VARS, this.statVars(p));
            return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
        },
        
        /*  Amount v (see Damage.isAmount), rolled: its points; a range's, from its min to its
            max, to the hundredth (what's eaten or drunk is so many points a dose, and as
            much less for less of one: not dice). */
        rollAmount: function(v) {
            const {min, max} = pkg.Damage.amountOf(v);
            return max > min ? Math.round(100 * (min + (max - min) * this.combatRoll())) / 100 : min;
        },
        
        /*  What piece p would eat or drink for item id (wherever it can get at it): it, or
            if it holds fluids (a flask), what's in it (drinking from it), {item, holder};
            {item:null} for an empty flask; or null if p can't get at it. */
        consumeTarget: function(p, id) {
            const found = this.reachItem(p, id);
            return found && this.itemKind(found.item).inventory?.fluids ?
                {item:found.item.inventory.items[0] ?? null, holder:found.item} : found;
        },
        
        /*  Why piece p can't eat or drink item id (wherever it can get at it: a dose of it,
            or what's left; for a flask, what's in it): '' if it can, else 'over', 'player',
            'missing', 'empty' (a flask with nothing in it), 'inedible' (it can't be eaten
            or drunk), 'needless' (p has no needs) or 'ap'. */
        consumeProblem: function(p, id) {
            const found = p?.owner === 'player' ? this.consumeTarget(p, id) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (!found.item) {
                retval = 'empty';
            } else if (!this.isConsumable(this.consumedAs(found.item))) {
                retval = 'inedible';
            } else if (!this.hasNeeds(p)) {
                retval = 'needless';
            } else if (!this.canAfford(p, this.consumeCostOf(p, found.item))) {
                retval = 'ap';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  Piece p eats or drinks item id (a dose of it, or what's left), for its consume
            cost, if it can (see consumeProblem). Returns whether it did. */
        playerConsume: function(p, id) {
            // (It spends before it eats or drinks: see below)
            return this.doAction(p, !this.consumeProblem(p, id), false, () => {
                const {item, holder} = this.consumeTarget(p, id),
                    n = Math.min(this.doseOf(item), item.count),
                    cost = this.consumeCostOf(p, item);
                this.fx(p.x, p.y, i18n(this.itemKind(item).fluid ? 'fx-drink' : 'fx-eat', this.itemLabel(item, n)),
                    '--heal', {});
                const eaten = this.takeOut(holder, item, n);
                this.tidyAround(p);
                this.spend(p, cost);
                this.consume(p, eaten, n); // (last: it can kill p)
            });
        },
        
        /*  What piece p would drink from the fluid source ref names (see fluidSources): a
            dose of its liquid (see Liquids.liquidOf), no more than there is, or null if it
            isn't in reach. */
        sourceDrink: function(p, ref) {
            const source = p?.owner === 'player' ? this.fluidSources(p).find(s => s.ref === ref) : null,
                sample = source ? this.liquidOfShares(source.shares, 1) : null;
            return sample ? this.liquidOfShares(source.shares, Math.min(source.ml, this.liquidDose(sample))) : null;
        },
        
        /*  Why piece p can't drink from the fluid source ref names (see fluidSources: a
            dose of its liquid): '' if it can, else 'over', 'player', 'nowhere' (it isn't in
            reach), 'inedible', 'needless' or 'ap' (the consumeCost rule's). */
        drinkProblem: function(p, ref) {
            const drink = this.sourceDrink(p, ref);
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!drink) {
                retval = 'nowhere';
            } else if (!this.isConsumable(drink)) {
                retval = 'inedible';
            } else if (!this.hasNeeds(p)) {
                retval = 'needless';
            } else if (!this.canAfford(p, this.consumeCostOf(p, drink))) {
                retval = 'ap';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  Piece p drinks a dose from the fluid source ref names, if it can (see
            drinkProblem), which takes it from what lies there (see Terrain.takeFluids).
            Returns whether it did. */
        playerDrink: function(p, ref) {
            // (It spends before it drinks, which can kill it)
            return this.doAction(p, !this.drinkProblem(p, ref), false, () => {
                const drink = this.sourceDrink(p, ref),
                    {x, y} = this.fluidSources(p).find(s => s.ref === ref);
                this.takeSource(x, y, drink.count);
                this.fx(p.x, p.y, i18n('fx-drink', this.itemLabel(drink)), '--heal', {});
                this.spend(p, this.consumeCostOf(p, drink));
                this.consume(p, drink, drink.count);
            });
        }
    });
})(hc);
