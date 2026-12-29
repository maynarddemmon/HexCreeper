/*  Bodies: blood, and what's drunk into it (a module included in Game).
    
    A piece has a body (p.body, a holder: {inventory:{items}}), apart from what it carries,
    which nothing else sees: what its species' "body" gives it, its blood sac (Maynard,
    12-15: an innate container, in its doll's "body_fluid" slot if it has one) holding its
    blood (a liquid of blood, or ichor, so many milliliters for its size), and what its
    traits give that's innate (see Traits.bodyItems). What it drinks that's absorbed (alcohol: see
    ItemKinds.js) goes into its blood. Its blood alcohol (the bloodAlcohol rule, of the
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
    
    const {EFFECT_SETTLING, EFFECT_RESTING, EFFECT_NODDING_OFF, EFFECT_SLEEPING, Parts} = pkg,
        ALCOHOL = 'alcohol',   // the fluid that makes a piece drunk
        BLOOD = 'blood',       // what blood alcohol is of
        TRACE = Parts.TRACE;   // less of a fluid than this (in milliliters) is none (see Parts.js)
    
    pkg.Bodies = new JS.Module('Bodies', {
        /*  Gives piece p its body: what its species' "body" gives it, each in a slot of its
            doll if there's one for it (its blood sac in "body_fluid"), and what its blood is
            when it's whole (on its sac, full: {fluid:ml}, what healing makes it back to: see
            restoreBlood). */
        giveBody: function(p) {
            p.body = {inventory:{items:[]}};
            this.rollItems(p.body, pkg.species.get(p.species)?.body ?? [], this.rngFor('body', p.id));
            for (const it of p.body.inventory.items) {
                const place = this.placeFor(p, it);
                if (place) it.at = place.slots.map(s => s.ref);
            }
            const sac = this.bloodSacOf(p), blood = this.bloodOf(p);
            if (blood) sac.full = {...blood.parts};
        },
        
        /*  Piece p's blood sac: what in its body holds fluids (Maynard, 12-15: see
            items.json5, "body_fluid"), whether or not it has a slot for it; or null. */
        bloodSacOf: function(p) {
            return (p.body?.inventory?.items ?? []).find(it => this.itemKind(it).inventory?.fluids) ?? null;
        },
        
        /*  How many milliliters of its blood piece p loses for a wound of hp HP (the
            bloodLoss rule's, of its whole blood: see giveBody), or makes back for as many
            healed. */
        bloodLoss: function(p, hp) {
            const whole = Parts.total(this.bloodSacOf(p)?.full);
            return whole > 0 && hp > 0 ? Math.max(0, this.rule('bloodLoss', {hp, maxHp:this.maxHpOf(p), blood:whole}) || 0) : 0;
        },
        
        /*  Piece p, wounded for hp HP (see Game.damage), bleeds onto its cell (see
            Terrain.addToMix): so much of its blood (see bloodLoss), each fluid in it in its
            share, its alcohol too. */
        bleed: function(p, hp) {
            const blood = this.bloodOf(p),
                all = blood ? Parts.total(blood.parts) : 0,
                ml = Math.min(all, all > 0 ? this.bloodLoss(p, hp) : 0);
            if (ml > 0) {
                const out = Parts.split(blood.parts, ml / all);
                blood.count = Parts.total(blood.parts);
                this.addToMix(p.x, p.y, out);
            }
        },
        
        /*  Piece p, healed hp HP (see Vitals.heal), makes back the blood it would have lost
            for them (see bloodLoss): of each fluid of its whole blood, its share, up to what
            it has of it when whole. */
        restoreBlood: function(p, hp) {
            const blood = this.bloodOf(p), full = this.bloodSacOf(p)?.full ?? {},
                whole = Parts.total(full),
                ml = blood && whole > 0 ? this.bloodLoss(p, hp) : 0;
            if (ml > 0) {
                for (const [fluid, v] of Object.entries(full)) {
                    const add = Math.min(ml * v / whole, Math.max(0, v - (blood.parts[fluid] ?? 0)));
                    if (add > 0) blood.parts[fluid] = (blood.parts[fluid] ?? 0) + add;
                }
                blood.count = Parts.total(blood.parts);
            }
        },
        
        /*  Piece p's blood: the liquid in its blood sac (with what it's absorbed in it), or
            null if it has none. */
        bloodOf: function(p) {
            const sac = this.bloodSacOf(p);
            return sac ? this.liquidIn(sac) : null;
        },
        
        /*  What of ml milliliters of liquid it (being drunk) piece p absorbs into its blood
            (the absorbed fluids: alcohol). */
        absorb: function(p, it, ml) {
            const blood = this.bloodOf(p), f = it.count > 0 ? ml / it.count : 0;
            if (blood) {
                for (const [fluid, v] of Object.entries(it.parts)) {
                    if (pkg.items.get(fluid)?.absorbed && v * f > 0) blood.parts[fluid] = (blood.parts[fluid] ?? 0) + v * f;
                }
                blood.count = Parts.total(blood.parts);
                this.updateDrink(p);
            }
        },
        
        /*  Piece p's blood alcohol (the bloodAlcohol rule's, of what's in its blood), or 0
            if it has no blood. */
        bloodAlcohol: function(p) {
            const blood = this.bloodOf(p), b = blood?.parts[BLOOD] ?? 0;
            return b > 0 ? Math.max(0, this.rule('bloodAlcohol', {alcohol:blood.parts[ALCOHOL] ?? 0, blood:b}) || 0) : 0;
        },
        
        /*  How many milliliters of piece p's alcohol go each turn (the alcoholBurn rule's). */
        alcoholBurn: function(p) {
            return Math.max(0, this.rule('alcoholBurn', {...this.statVars(p), blood:this.bloodOf(p)?.parts[BLOOD] ?? 0}) || 0);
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
            currentStep), then each in a liquid that hurts is hurt by it (see immerse), or
            beside one that's hot, by its heat, or on ice, by its cold (see Heat.feelHeat), one
            over its head treads water or sinks (see swimStep), its
            alcohol goes (see alcoholBurn), its drink effect follows (see updateDrink), and an
            effect that hurts takes its HP (which can kill it). */
        tickBodies: function() {
            for (const p of [...this.mapPieces()]) {
                // (Swept along first, by a current: see currentStep)
                this.currentStep(p);
                const blood = this.bloodOf(p);
                if (!this.pieces.has(p.id) || this.over) continue;
                // (In a liquid that hurts, or over its head, treading water if it hasn't swum
                // this turn: see immerse, swimStep)
                const {swam} = p;
                delete p.swam;
                if (this.liquidHarms(p.x, p.y)) this.immerse(p);
                // (Beside one that's hot, or on ice: see Heat.js)
                this.feelHeat(p);
                if (!this.mustSwim(p.x, p.y, this.heightOf(p))) {
                    delete p.breathSpent; // (it gets its breath back: see swimStep)
                } else if (!swam) {
                    this.swimStep(p, true);
                }
                if (!this.pieces.has(p.id) || this.over) continue;
                if (blood?.parts[ALCOHOL] > 0) {
                    blood.parts[ALCOHOL] = Math.max(0, blood.parts[ALCOHOL] - this.alcoholBurn(p));
                    if (blood.parts[ALCOHOL] < TRACE) delete blood.parts[ALCOHOL];
                    blood.count = Parts.total(blood.parts);
                }
                if (blood?.parts[ALCOHOL] > 0 || this.intoxicationOn(p)) this.updateDrink(p);
                // (What each effect hurts, by damage type, as a harm from within: see
                // Effects.js, hurts; Harms.js)
                for (const e of [...p.effects ?? []]) {
                    const hurts = pkg.effects.get(e.id)?.hurts;
                    if (hurts && this.pieces.has(p.id)) this.dealHarm(p, this.harmParts(p, hurts), {bleeds:false});
                }
            }
        }
    });
})(hc);
