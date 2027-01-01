/*  Vitals: a piece's HP and needs (a module included in Game), each a NumericStat (see
    NumericStat.js) in piece.vitals ({hp, thirst, hunger, fatigue}: every piece has hp,
    and your pieces the needs, VITALS), saved with it, all in hundredths of a point
    (VITAL_UNIT).
    
    Their bounds are rules of the piece, stored on each stat and worked out again
    (syncVitals) when what they come of changes: its stats or level (see
    Combat.changeStats and levelUp), what its needs do to its stats (see
    Needs.syncMaxHp), its profile, and when a game is loaded. So a test or map that
    changes a bound rule mid-game calls syncVitals.
        HP     its max is its profile's fixed HP, or the maxHp rule's (of its stats with
               what its needs do to them: see Needs.statVars), at least 1; its min the
               minHp rule's (0), and its lower and upper the lowerHp and upperHp rules'
               fractions of its max (1/4 and 3/4: they do nothing yet)
        needs  see Needs.js: minThirst, lowerThirst, upperThirst and maxThirst, of its own
               stats
    
    A piece dies when its HP comes to its min (see Game.damage). HP is shown in whole
    points (hpShown): rounded down, but at least 1 while it's alive.
    
    Wounds: what a piece's HP has lost is its wounds (piece.wounds, saved with it, oldest
    first: [{id, type, amount, isCrit, treated, hitAt}], amount in points; treated, once
    First Aid has healed it: see SkillUses.js; hitAt, the turn it was last hurt), its HP
    its max less them, so a piece whose max goes up (a level) has as much more HP. Each
    loss is a wound of its damage type (see Damage.js: an attack's its weapon's, a fall's
    bludgeoning, a need's that need), but one of a type that aggregates adds to the one of
    its type (or subtype) there, critical or not as it is, not treated, and hurt within
    that type's aggregates turns (acid, a turn after a turn; the needs, always: see
    addWound; Maynard, 12-12). A critical wound (isCrit: a critical hit's)
    takes its amount off HP's max too (one MODIFIER_CRITICAL modifier, all of them
    together), so nothing heals the piece past it but what heals critical wounds. Healing
    closes wounds, oldest first, the critical ones first if it heals those (crit), and
    only those of the types it treats, as much as it treats each (see healMap); partly,
    a wound is left the smaller (see heal).
    Healing that heals critical wounds: First Aid (one wound at a time, of a type its
    item treats: see SkillUses.js; a critical success makes a critical wound a wound, a
    fumble a wound critical, or a critical one worse: see setCritical, worsenWound) and
    holy water (its heals' "crit": see ItemKinds.js, Damage.isAmount); nothing else. A lower max
    (drink, say) never kills a piece: it keeps a hundredth of a point, at least (see syncHp). */
(pkg => {
    'use strict';
    
    const {
            isObj, NumericStat, AbsoluteMaxModifier, VITAL_UNIT, NEEDS, MODIFIER_CRITICAL, DAMAGE_BLUDGEONING
        } = pkg,
        
        {floor:mathFloor, max:mathMax, min:mathMin, round:mathRound} = Math,
        
        /*  What critical wounds take off HP's max (see above): one to a stat, set whole each
            time (see syncHp). */
        Critical = new JS.Class('Critical', AbsoluteMaxModifier, {isUnique:() => true}),
        
        // A wound's amount, kept to hundredths of a point
        hundredths = n => mathRound(n * VITAL_UNIT) / VITAL_UNIT;
    
    AbsoluteMaxModifier.register(MODIFIER_CRITICAL, Critical);
    
    pkg.Vitals = new JS.Module('Vitals', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            /*  Whether a piece's vitals as saved make sense: hp, and either every need or
                none, each a NumericStat's data. */
            isVitals: v => {
                const has = NEEDS.filter(n => v?.[n] !== undefined);
                return isObj(v) && NumericStat.isData(v.hp) && (has.length === 0 || has.length === NEEDS.length) &&
                    has.every(n => NumericStat.isData(v[n]));
            },
            
            /*  Whether a piece's wounds as saved make sense (see Wounds, above). */
            isWounds: v => Array.isArray(v) && v.every(w => isObj(w) && Number.isInteger(w.id) &&
                typeof w.type === 'string' && Number.isFinite(w.amount) && w.amount > 0 &&
                typeof w.isCrit === 'boolean' && (w.treated === undefined || typeof w.treated === 'boolean') &&
                (w.retreated === undefined || typeof w.retreated === 'boolean') &&
                (w.hitAt === undefined || Number.isInteger(w.hitAt)))
        },
        
        // ---- Bounds ----
        /*  Piece p's max HP by its rules (its baseMax), in points: fixed by its profile, or
            the maxHp rule's, at least 1; and what those that lead it add (see Boons.js). */
        baseMaxHpOf: function(p) {return mathMax(1, p.fixedHp ?? this.statRule('maxHp', p)) + (p.boonHp ?? 0);},
        
        /*  Piece p's vital id's bounds by its rules, in hundredths: {min, lower, upper, max}
            (see NumericStat.setBounds). */
        vitalBounds: function(p, id) {
            let retval;
            if (id === 'hp') {
                const max = VITAL_UNIT * this.baseMaxHpOf(p);
                retval = {
                    min:mathRound(VITAL_UNIT * this.needRule('minHp', p)),
                    lower:mathRound(max * this.needRule('lowerHp', p)),
                    upper:mathRound(max * this.needRule('upperHp', p)),
                    max
                };
            } else {
                retval = this.needRuleBounds(p, id);
            }
            return retval;
        },
        
        /*  Piece p's vitals' bounds worked out again (see above): its needs first, since
            its max HP is of what they do to its stats. */
        syncVitals: function(p) {
            const vitals = p.vitals ?? {};
            for (const id of [...NEEDS, 'hp']) vitals[id]?.setBounds(this.vitalBounds(p, id));
            if (vitals.hp && p.wounds) this.syncHp(p);
        },
        
        /*  Piece p gets its vitals: HP at its max, no wounds (and no needs: see
            Needs.giveNeeds). */
        giveVitals: function(p) {
            p.vitals = {hp:new NumericStat()};
            p.wounds = [];
            this.syncVitals(p);
            p.vitals.hp.setValue(Infinity);
        },
        
        /*  Piece p's vitals as data, to save (see Saving.js). */
        vitalsToData: function(p) {
            return Object.fromEntries(Object.entries(p.vitals).map(([id, stat]) => [id, stat.toData()]));
        },
        
        /*  Pieces' vitals from data (see vitalsToData; [[piece, data], ...], the whole game's, its
            rules in place): all of them have theirs before any's bounds are worked out, those
            that lead first, as what they can do for those they lead goes by how they are (see
            Boons.boonSize), and can come into how much one can carry, and so its stats. */
        vitalsFromData: function(list) {
            for (const [p, data] of list) {
                p.vitals = Object.fromEntries(Object.entries(data).map(([id, d]) => [id, NumericStat.fromData(d)]));
            }
            const depthOf = p => {
                let n = 0;
                for (let a = this.parent(p); a; a = this.parent(a)) n++;
                return n;
            };
            for (const {p} of list.map(([p]) => ({p, depth:depthOf(p)})).sort((a, b) => a.depth - b.depth)) this.syncVitals(p);
        },
        
        /*  A copy of piece p's vitals (bounds and all). */
        cloneVitals: function(p) {
            return Object.fromEntries(Object.entries(p.vitals).map(([id, stat]) => [id, stat.clone()]));
        },
        
        // ---- HP ----
        /*  Piece p's HP, in points (with hundredths). */
        hpOf: function(p) {return p.vitals.hp.value / VITAL_UNIT;},
        
        /*  Piece p's max HP now (its effective max), in points. */
        maxHpOf: function(p) {return p.vitals.hp.effectiveMax / VITAL_UNIT;},
        
        /*  Piece p's HP in whole points, as it's shown: rounded down, but at least 1 while
            it's alive. */
        hpShown: function(p) {
            const hp = p.vitals.hp;
            return hp.isEmpty() ? 0 : mathMax(1, mathFloor(hp.value / VITAL_UNIT));
        },
        
        /*  Piece p's max HP in whole points, as it's shown. */
        maxHpShown: function(p) {return mathFloor(this.maxHpOf(p));},
        
        /*  Piece p's HP is set to hp points (kept within its bounds): its wounds, one
            bludgeoning wound for what it's lost of its max, or none. */
        setHp: function(p, hp) {
            const stat = p.vitals.hp;
            p.wounds = [];
            stat.removeModifier(stat.findModifier(MODIFIER_CRITICAL));
            const lost = (stat.effectiveMax - mathMax(stat.min, mathMin(stat.effectiveMax, mathRound(VITAL_UNIT * hp)))) /
                VITAL_UNIT;
            if (lost > 0) this.addWound(p, DAMAGE_BLUDGEONING, lost);
            this.syncHp(p);
        },
        
        /*  Piece p's max HP is fixed at n points (as a profile's hp fixes it), and its HP set
            to hp (its max, if not given). */
        fixMaxHp: function(p, n, hp = n) {
            p.fixedHp = n;
            this.syncVitals(p);
            this.setHp(p, hp);
        },
        
        /*  Whether piece p has a wound that healing (opts: see heal) would close: by
            default, one that isn't critical (it has less HP than its max). */
        isHurt: function(p, opts = {}) {return (p.wounds ?? []).some(w => this._heals(w, opts));},
        
        /** @private Whether healing with opts (see heal) closes wound w. */
        _heals: (w, {crit = false, treats = null} = {}) =>
            ((typeof crit === 'function' ? crit(w) : crit) || !w.isCrit) && (!treats || treats(w)),
        
        /*  Piece p's HP goes up by up to n points: its wounds closing (see Wounds, above),
            oldest first, its critical ones first if crit (healing that heals critical
            wounds: true, or wound => whether it heals it if it's critical), only those
            treats (wound => whether it treats it) says, if given, and
            each by no more than capOf (wound => points) says, if given; and it makes back
            blood for them (see Bodies.restoreBlood). Returns how many whole points that
            shows (see hpShown). */
        heal: function(p, n, {crit = false, treats = null, capOf = null} = {}) {
            const was = this.hpShown(p), before = p.vitals.hp.value,
                wounds = p.wounds ?? [],
                order = [...wounds.filter(w => w.isCrit), ...wounds.filter(w => !w.isCrit)]
                    .filter(w => this._heals(w, {crit, treats}));
            let left = hundredths(n);
            for (const w of order) {
                if (left <= 0) break;
                const closed = Math.min(left, w.amount, capOf ? mathMax(0, capOf(w)) : Infinity);
                w.amount = hundredths(w.amount - closed);
                left = hundredths(left - closed);
            }
            p.wounds = wounds.filter(w => w.amount > 0);
            this.syncHp(p);
            this.restoreBlood(p, (p.vitals.hp.value - before) / VITAL_UNIT);
            return this.hpShown(p) - was;
        },
        
        /*  Piece p is healed by map (a heals map, by damage type, of points: see Damage.js;
            a number, all of them that): up to its most, each wound by no more than its
            type's, and none of a type it gives nothing (holy water's {"ALL":5,
            "radiant":0}: 5, but no divine wounds), critical ones first if crit (see heal:
            true, or a map by damage type of whether it heals a type's critical wounds:
            Maynard, 12-12, an amount's "crit", see Eating.consume). Returns how many whole
            points that shows. */
        healMap: function(p, map, {crit = false} = {}) {
            const value = w => pkg.Damage.valueOf(map, w.type),
                most = isObj(map) ? mathMax(0, ...Object.values(map)) : map,
                critOf = isObj(crit) ? w => !!pkg.Damage.valueOf(crit, w.type, false) : crit;
            return most > 0 ? this.heal(p, most, {crit:critOf, treats:w => value(w) > 0, capOf:value}) : 0;
        },
        
        // ---- Wounds (see above) ----
        /*  Piece p takes a wound of damage type type (see Damage.js) of amount points (no more than the
            HP it has: what it loses), critical if isCrit: added to its wounds, or, of a type
            that aggregates (see Damage.aggregates), to the one of its type there that's as
            critical, not treated (First Aid ends that), and last hurt no more than that
            many turns ago (one saved before it was kept: only for always). Either way, the
            wound's hitAt is now. Its HP comes down by it (to its min: then it's dead, see
            Game.hurt). Returns the points it lost. */
        addWound: function(p, type, amount, isCrit = false) {
            const stat = p.vitals.hp,
                lost = hundredths(Math.min(amount, (stat.value - stat.min) / VITAL_UNIT));
            if (!(lost > 0)) return 0;
            const wounds = p.wounds ??= [],
                turn = this.turn ?? 0,
                turns = pkg.Damage.aggregates(type),
                same = turns > 0 ? wounds.findLast(w => w.type === type && w.isCrit === isCrit && !w.treated &&
                    (turns === Infinity || (w.hitAt !== undefined && turn - w.hitAt <= turns))) : null;
            if (same) {
                same.amount = hundredths(same.amount + lost);
                same.hitAt = turn;
            } else {
                p.woundSeq = (p.woundSeq ?? 0) + 1;
                wounds.push({id:p.woundSeq, type, amount:lost, isCrit, hitAt:turn});
            }
            this.syncHp(p, true);
            return lost;
        },
        
        /*  Piece p's wound w is made critical (isCrit true) or not: its HP the same, its
            max the less, or the more, by w's amount (see Wounds, above). */
        setCritical: function(p, w, isCrit) {
            w.isCrit = isCrit;
            this.syncHp(p);
        },
        
        /*  Piece p's wound w gets amount points worse (no more than the HP it has: what it
            loses), as if it were a new wound (to its min: then it's dead, see Game.hurt).
            Returns the points it lost. */
        worsenWound: function(p, w, amount) {
            const stat = p.vitals.hp,
                lost = hundredths(Math.min(amount, (stat.value - stat.min) / VITAL_UNIT));
            if (!(lost > 0)) return 0;
            w.amount = hundredths(w.amount + lost);
            this.syncHp(p, true);
            return lost;
        },
        
        /*  How much piece p's wounds come to, in points: all of them, or only its critical
            ones (crit true). */
        woundTotal: function(p, crit = false) {
            return hundredths((p.wounds ?? []).filter(w => !crit || w.isCrit).reduce((n, w) => n + w.amount, 0));
        },
        
        /*  Piece p's HP worked out from its wounds (see above): its critical ones off its
            max, and its HP its max less the rest. Not to its min (a kill) unless mayKill:
            a lower max alone leaves it a hundredth. */
        syncHp: function(p, mayKill = false) {
            const stat = p.vitals.hp,
                crit = mathRound(VITAL_UNIT * this.woundTotal(p, true)),
                mod = stat.findModifier(MODIFIER_CRITICAL);
            if (mod && !crit) {
                stat.removeModifier(mod);
            } else if (crit && mod?.value !== -crit) {
                stat.removeModifier(mod);
                stat.addModifier({type:MODIFIER_CRITICAL, value:-crit, description:''});
            }
            const v = stat.effectiveMax - mathRound(VITAL_UNIT * (this.woundTotal(p) - this.woundTotal(p, true)));
            stat.setValue(mayKill ? v : mathMax(stat.min + 1, v));
        },
        
        // ---- Over time ----
        /*  Housekeeping: every piece's vitals' modifiers tick (see NumericStat.tick). */
        tickVitals: function() {
            for (const p of this.mapPieces()) {
                for (const stat of Object.values(p.vitals)) stat.tick();
            }
        }
    });
})(hc);
