/*  Needs: thirst, hunger and fatigue (NEEDS; a module included in Game).
    
    Your pieces (only theirs, for now) each have a stat for each need (in piece.vitals:
    see Vitals.js and NumericStat.js), in hundredths of a point (VITAL_UNIT), from its min
    to its effective max, starting at its upper. Its bounds are rules of the piece's level
    and stats (its own: not what its needs make them), so a tougher piece lasts longer:
    for thirst, minThirst, lowerThirst, upperThirst and maxThirst (0, 25, 75 and 100,
    times con / 10). If they change, the value keeps its place between its min and max
    (see rescaleNeeds).
    
    Each goes down (its ticks are added: they're below 0) at the end of every turn
    (thirstTurnTick: housekeeping, before action points come back) and for every action
    point a piece spends (thirstApTick, times the points: see Combat.spend). Drinking
    raises thirst and eating hunger (an item's quench and satiates: see Items.js), and
    resting fatigue (see Rest, below).
    
    What drinking and eating add to thirst and hunger counts for more the emptier they are
    (see consumedGain): each bit of it consumeEmptyFactor (2) times what it says at its
    min, falling in a line to nothing at its max, as it fills. So a need gets ever nearer
    its max, never past it, and sips add up to what a gulp of the same would. What takes
    from them (salty jerky's quench) takes what it says.
    
    A need is low at or below its lower, high above its upper, and in between does
    nothing. Low or high it adds to:
        recovery  the action points the piece gets back each turn (thirstLowRecovery,
                  thirstHighRecovery)
        HP        its HP each turn, at the end of the turn (thirstLowHp, thirstHighHp):
                  in hundredths, like HP itself (see Vitals.js), and HP lost this way can
                  kill it
        stats     its stats (thirstLowStats, thirstHighStats: a formula for every stat, or
                  {stat:formula} for some: see needStats and statVars),
                  and so its max HP too, which follows them (see syncMaxHp)
    At its min, what it does low is its MinMultiplier (thirstMinMultiplier, 2) times as
    much. By default thirst does recovery, hunger HP, and fatigue (low) takes 1 from str,
    agl, dex, con and wil (2 at its min). A need's own bounds (con's) are of the piece's
    own stats, not what its needs make them, so fatigue's con can't shrink its range.
    
    Rest: a piece of yours whose fatigue is between its lower and its upper
    (lower or below, it's so tired it would fall asleep: that's for sleep, later) can rest,
    for nothing. It's settling (an effect) for the settleTurns rule's turns (10), its
    fatigue not going down each turn; then resting (another, with the same icon) for the
    restTurns rule's (40), its fatigue not going down and coming up by the
    restingEffectFatigue rule's points (ceil(con / 5)) each turn, up to its upper, where
    resting ends. Any action of its (anything it spends action points on: see
    Combat.spend), being moved (dragged with its swarm, swapped), or being hurt (see
    Game.damage), ends either, and it has to start again. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {
            NumericStat, attrs:{evaluate, evaluateTable},
            STATS, STAT_VARS, NEEDS, VITAL_UNIT, AP_UNIT, EFFECT_SETTLING, EFFECT_RESTING
        } = pkg,
        
        // A need's name as it is in its rules' names: "Thirst"
        cap = need => need[0].toUpperCase() + need.slice(1),
        
        LEVELS = ['min', 'low', 'mid', 'high']; // what a need's value can make it (see needLevel)
    
    pkg.Needs = new JS.Module('Needs', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            LEVELS
        },
        
        // ---- Rules ----
        /*  What a need rule's formula (or a vital's: see Vitals.js) comes to for piece p, in
            points: of its level and its own stats. */
        needRule: function(rule, p) {
            return evaluate(this.rules[rule], STAT_VARS, {level:p.level, ...p.stats}) || 0;
        },
        
        /*  Need's bounds for piece p by its rules, in hundredths: {min, lower, upper, max},
            in that order (each at least the one before; see Vitals.vitalBounds). */
        needRuleBounds: function(p, need) {
            const at = id => Math.round(VITAL_UNIT * this.needRule(id + cap(need), p)),
                min = at('min'),
                lower = Math.max(min, at('lower')),
                upper = Math.max(lower, at('upper'));
            return {min, lower, upper, max:Math.max(upper, at('max'))};
        },
        
        // ---- A piece's needs ----
        /*  Whether piece p has needs. */
        hasNeeds: function(p) {return !!p?.vitals?.[NEEDS[0]];},
        
        /*  Need's bounds for piece p, in hundredths, as its stat has them: {min, lower,
            upper, max, baseMax}, max its effective max; or null if it has no needs. */
        needBounds: function(p, need) {
            const s = p.vitals?.[need];
            return s ? {min:s.min, lower:s.lower, upper:s.upper, max:s.effectiveMax, baseMax:s.baseMax} : null;
        },
        
        /*  Every need's bounds for piece p: {need:{min, lower, upper, max, baseMax}}, or
            null if it has no needs. */
        needsBounds: function(p) {
            return this.hasNeeds(p) ? Object.fromEntries(NEEDS.map(n => [n, this.needBounds(p, n)])) : null;
        },
        
        /*  Piece p's bounds were was (see needsBounds) and have changed (its con has): its
            needs' bounds are worked out again, and each keeps where it was between its min
            and max (a thirst half full stays half full). */
        rescaleNeeds: function(p, was) {
            if (this.hasNeeds(p) && was) {
                for (const n of NEEDS) {
                    const stat = p.vitals[n], before = was[n],
                        span = before.max - before.min,
                        at = Math.min(before.max, Math.max(before.min, stat.value)),
                        part = span > 0 ? (at - before.min) / span : 1;
                    stat.setBounds(this.vitalBounds(p, n));
                    stat.setValue(Math.round(stat.min + part * (stat.effectiveMax - stat.min)));
                }
            }
        },
        
        /*  Piece p (one of yours) gets its needs, each at its upper. */
        giveNeeds: function(p) {
            for (const n of NEEDS) {
                const stat = p.vitals[n] = new NumericStat({bounds:this.vitalBounds(p, n)});
                stat.setValue(stat.upper);
            }
        },
        
        /*  Need's value for piece p, in hundredths; or null if it has no needs. */
        needValue: function(p, need) {return p.vitals?.[need]?.value ?? null;},
        
        /*  Piece p's need is set to v (hundredths), kept within its bounds. */
        setNeed: function(p, need, v) {p.vitals[need].setValue(v);},
        
        /*  Need's level for piece p: 'min' (at its min), 'low' (at or below its lower),
            'high' (above its upper) or 'mid' (see NumericStat.level); or null if it has no
            needs. */
        needLevel: function(p, need) {return p.vitals?.[need]?.level() ?? null;},
        
        /*  What need does to what (Recovery or Hp; Stats: what it does to them all, added
            up) for piece p now, in points (see above): 0 in the middle, or without needs. */
        needEffect: function(p, need, what) {
            const level = this.needLevel(p, need);
            let retval = 0;
            if (what === 'Stats') {
                retval = Object.values(this.needStats(p, need)).reduce((a, b) => a + b, 0);
            } else if (level === 'high') {
                retval = this.needRule(need + 'High' + what, p);
            } else if (level === 'low' || level === 'min') {
                retval = this.needRule(need + 'Low' + what, p) * (level === 'min' ? this.needRule(need + 'MinMultiplier', p) : 1);
            }
            return retval;
        },
        
        /*  What all piece p's needs do to what (Recovery or Hp), in points. */
        needsEffect: function(p, what) {
            return this.hasNeeds(p) ? NEEDS.reduce((n, need) => n + this.needEffect(p, need, what), 0) : 0;
        },
        
        /*  What need does to each of piece p's stats now: {stat:n} (its LowStats or
            HighStats rule, of its own level and stats; low at its min, times its
            MinMultiplier), all 0 in the middle, or without needs. */
        needStats: function(p, need) {
            const level = this.needLevel(p, need),
                rule = level === 'high' ? 'HighStats' : level === 'low' || level === 'min' ? 'LowStats' : null,
                times = level === 'min' ? this.needRule(need + 'MinMultiplier', p) : 1,
                vars = {level:p.level, ...p.stats},
                table = rule ? evaluateTable(this.rules[need + rule], STATS, STAT_VARS, vars) : {};
            return Object.fromEntries(STATS.map(s => [s, (table[s] || 0) * times]));
        },
        
        /*  What all piece p's needs do to each of its stats: {stat:n}. */
        needsStats: function(p) {
            const all = this.hasNeeds(p) ? NEEDS.map(n => this.needStats(p, n)) : [];
            return Object.fromEntries(STATS.map(s => [s, all.reduce((n, t) => n + t[s], 0)]));
        },
        
        /*  Piece p's max HP follows what its needs do to its stats (con, fatigued): worked
            out again, its HP no more than it (and not given back as it comes up again: it
            heals as ever). */
        syncMaxHp: function(p) {
            p.vitals.hp.setBounds(this.vitalBounds(p, 'hp'));
        },
        
        /*  Piece p's need changes by delta (hundredths), kept within its bounds; its max HP
            following, if it's gone into another level (see syncMaxHp). */
        changeNeed: function(p, need, delta) {
            const stat = p.vitals?.[need];
            if (stat) {
                const was = stat.level();
                stat.adjValue(Math.round(delta));
                if (stat.level() !== was) this.syncMaxHp(p);
            }
        },
        
        /*  What drinking or eating that says it adds gain (in hundredths) to piece p's need
            does add to it (in hundredths, not rounded): gain taken bit by bit, each bit
            worth consumeEmptyFactor (k) times itself at the need's min and nothing at its
            max, in a line between, so from value v the need comes to
                max - (max - v) * e^(-k * gain / (max - min)).
            A gain below 0 is as it is (and with no needs, it's as it is). */
        consumedGain: function(p, need, gain) {
            if (!this.hasNeeds(p) || !(gain > 0)) return gain;
            const {min, max} = this.needBounds(p, need),
                v = this.needValue(p, need),
                k = Math.max(0, this.rules.consumeEmptyFactor) || 0;
            return max > min ? (max - v) * (1 - Math.exp(-k * gain / (max - min))) : 0;
        },
        
        /*  The words for piece p's needs that aren't in the middle (e.g. "Parched,
            Sated"). */
        needWords: function(p) {
            return NEEDS.map(n => ({n, level:this.needLevel(p, n)})).filter(({level}) => level && level !== 'mid')
                .map(({n, level}) => i18n('need-' + n + '-' + level)).join(', ');
        },
        
        // ---- Stats ----
        /*  The vars for piece p's stat rules: its level, and its stats with what its needs
            add (each rounded, and not below 0). */
        statVars: function(p) {
            const add = this.hasNeeds(p) ? this.needsStats(p) : null,
                vars = {level:p.level};
            for (const s of STATS) vars[s] = add?.[s] ? Math.max(0, Math.round(p.stats[s] + add[s])) : p.stats[s];
            return vars;
        },
        
        // ---- Over time ----
        /*  Piece p has spent cost action points (hundredths): each of its needs goes by its
            ApTick for each point. */
        needsSpend: function(p, cost) {
            for (const n of NEEDS) this.changeNeed(p, n, VITAL_UNIT * this.needRule(n + 'ApTick', p) * cost / AP_UNIT);
        },
        
        /*  Housekeeping: each of your pieces' needs goes by its TurnTick, then what they do
            to its HP (see changeHp). */
        tickNeeds: function() {
            for (const p of [...this.pieces.values()]) {
                if (this.hasNeeds(p) && this.pieces.has(p.id) && !this.over) {
                    const resting = this.isResting(p);
                    // (Resting, fatigue doesn't go down.)
                    for (const n of NEEDS.filter(n => !(resting && n === 'fatigue'))) {
                        this.changeNeed(p, n, VITAL_UNIT * this.needRule(n + 'TurnTick', p));
                    }
                    if (this.effectOn(p, EFFECT_RESTING)) this.restTurn(p);
                    this.changeHp(p, this.needsEffect(p, 'Hp'));
                }
            }
        },
        
        // ---- Rest (see above) ----
        /*  Whether piece p is settling or resting. */
        isResting: function(p) {return !!(this.effectOn(p, EFFECT_SETTLING) || this.effectOn(p, EFFECT_RESTING));},
        
        /*  Why piece p can't rest: '' if it can, else 'over', 'player' (not yours, or no
            needs), 'resting' (it is), 'tired' (its fatigue's at or below its lower: it would
            sleep) or 'rested' (at or above its upper). */
        restProblem: function(p) {
            const v = this.needValue(p, 'fatigue'), b = this.hasNeeds(p) ? this.needBounds(p, 'fatigue') : null;
            return this.over ? 'over' : p?.owner !== 'player' || !b ? 'player' : this.isResting(p) ? 'resting' :
                v <= b.lower ? 'tired' : v >= b.upper ? 'rested' : '';
        },
        canRest: function(p) {return !this.restProblem(p);},
        
        /*  Piece p of yours starts to rest (settling first), if it can, for nothing.
            Returns whether it did. */
        playerRest: function(p) {
            const done = this.canRest(p);
            if (done) this.addEffect(p, EFFECT_SETTLING, Math.max(1, Math.floor(this.rules.settleTurns)));
            return done;
        },
        
        /*  Piece p has settled: it's resting. */
        startResting: function(p) {
            this.addEffect(p, EFFECT_RESTING, Math.max(1, Math.floor(this.rules.restTurns)));
        },
        
        /*  A turn of piece p's rest: its fatigue comes up by the restingEffectFatigue rule's
            points, up to its upper, where it's rested (and resting ends). */
        restTurn: function(p) {
            const {upper} = this.needBounds(p, 'fatigue'),
                v = this.needValue(p, 'fatigue'),
                gain = Math.max(0, VITAL_UNIT * this.needRule('restingEffectFatigue', p));
            this.changeNeed(p, 'fatigue', Math.min(gain, Math.max(0, upper - v)));
            if (this.needValue(p, 'fatigue') >= upper) this.removeEffect(p, EFFECT_RESTING);
        },
        
        /*  Piece p acted, was moved or was hurt: it stops settling or resting. */
        breakRest: function(p) {
            this.removeEffect(p, EFFECT_SETTLING);
            this.removeEffect(p, EFFECT_RESTING);
        },
        
        /*  Piece p's HP changes by delta points (with hundredths): gained up to its max, or
            lost, which can kill it. It shows (and a loss hurts it: see Game.hurt) as the
            whole points shown change (see Vitals.hpShown). */
        changeHp: function(p, delta) {
            const d = Math.round(VITAL_UNIT * delta);
            if (d > 0) {
                const n = this.heal(p, delta);
                if (n) this.fx(p.x, p.y, `+${n} HP`, '--heal', {});
            } else if (d < 0) {
                const was = this.hpShown(p);
                p.vitals.hp.adjValue(d);
                const lost = was - this.hpShown(p);
                if (lost > 0) this.hurt(p, lost);
            }
        }
    });
})(hc);
