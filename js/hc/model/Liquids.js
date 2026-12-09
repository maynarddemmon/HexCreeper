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
    A body goes with the piece's remains. */
(pkg => {
    'use strict';
    
    const {isObj, attrs:{evaluate, formulaProblem}, BLOOD_ALCOHOL_VARS, ALCOHOL_BURN_VARS, BLOOD_LOSS_VARS,
            EFFECT_SETTLING, EFFECT_RESTING, EFFECT_NODDING_OFF, EFFECT_SLEEPING} = pkg,
        
        LIQUID = 'liquid',     // the item kind a liquid is
        ALCOHOL = 'alcohol',   // the fluid that makes a piece drunk
        BLOOD = 'blood',       // what blood alcohol is of
        TRACE = 1e-6,          // less of a fluid than this (in milliliters) is none
        
        isText = v => typeof v === 'string' && !!v,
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
                    n.when !== '*' && formulaProblem(n.when, parts);
                if (problem) {
                    problems.push(`liquid name ${JSON.stringify(n)} ${problem}`);
                } else {
                    names.push({when:n.when, name:n.name, dose:n.dose ?? null, description:n.description ?? null});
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
        
        /*  Housekeeping: each piece's alcohol goes (see alcoholBurn), its drink effect
            follows (see updateDrink), and an effect that hurts takes its HP (which can kill
            it). */
        tickBodies: function() {
            for (const p of [...this.mapPieces()]) {
                const blood = this.bloodOf(p);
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
