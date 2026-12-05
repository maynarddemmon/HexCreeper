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
    points (hpShown): rounded down, but at least 1 while it's alive. */
(pkg => {
    'use strict';
    
    const {
            isObj, NumericStat, VITAL_UNIT, NEEDS
        } = pkg,
        
        {floor:mathFloor, max:mathMax, round:mathRound} = Math;
    
    pkg.Vitals = new JS.Module('Vitals', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            /*  Whether a piece's vitals as saved make sense: hp, and either every need or
                none, each a NumericStat's data. */
            isVitals: v => {
                const has = NEEDS.filter(n => v?.[n] !== undefined);
                return isObj(v) && NumericStat.isData(v.hp) && (has.length === 0 || has.length === NEEDS.length) &&
                    has.every(n => NumericStat.isData(v[n]));
            }
        },
        
        // ---- Bounds ----
        /*  Piece p's max HP by its rules (its baseMax), in points: fixed by its profile, or
            the maxHp rule's. At least 1. */
        baseMaxHpOf: function(p) {return mathMax(1, p.fixedHp ?? this.statRule('maxHp', p));},
        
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
        },
        
        /*  Piece p gets its vitals: HP at its max (and no needs: see Needs.giveNeeds). */
        giveVitals: function(p) {
            p.vitals = {hp:new NumericStat()};
            this.syncVitals(p);
            p.vitals.hp.setValue(Infinity);
        },
        
        /*  Piece p's vitals as data, to save (see Saving.js). */
        vitalsToData: function(p) {
            return Object.fromEntries(Object.entries(p.vitals).map(([id, stat]) => [id, stat.toData()]));
        },
        
        /*  Vitals from data (see vitalsToData), for piece p: their bounds its rules'. */
        vitalsFromData: function(p, data) {
            p.vitals = Object.fromEntries(Object.entries(data).map(([id, d]) => [id, NumericStat.fromData(d)]));
            this.syncVitals(p);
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
        
        /*  Piece p's HP is set to hp points (kept within its bounds). */
        setHp: function(p, hp) {p.vitals.hp.setValue(mathRound(VITAL_UNIT * hp));},
        
        /*  Piece p's max HP is fixed at n points (as a profile's hp fixes it), and its HP set
            to hp (its max, if not given). */
        fixMaxHp: function(p, n, hp = n) {
            p.fixedHp = n;
            this.syncVitals(p);
            this.setHp(p, hp);
        },
        
        /*  Whether piece p has less HP than its max. */
        isHurt: function(p) {return !p.vitals.hp.isFull();},
        
        /*  Piece p's HP goes up by up to n points (no more than its max), and it makes
            back blood for them (see Liquids.restoreBlood). Returns how many whole points
            that shows (see hpShown). */
        heal: function(p, n) {
            const was = this.hpShown(p), before = p.vitals.hp.value;
            p.vitals.hp.adjValue(mathRound(VITAL_UNIT * n));
            this.restoreBlood(p, (p.vitals.hp.value - before) / VITAL_UNIT);
            return this.hpShown(p) - was;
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
