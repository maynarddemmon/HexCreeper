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
    raises thirst and eating hunger (an item's quench and satiates: see ItemKinds.js), and
    resting and sleeping fatigue (see Rest and Sleep, below).
    
    What drinking and eating add to thirst and hunger counts for more the emptier they are
    (see consumedGain): each bit of it consumptionBenefitFactor (2) times what it says at its
    min, falling in a line to nothing at its max, as it fills. So a need gets ever nearer
    its max, never past it, and sips add up to what a gulp of the same would. What takes
    from them (salty jerky's quench) takes what it says.
    
    A need is low at or below its lower, high above its upper, and in between does
    nothing. Low or high it adds to:
        recovery  the action points the piece gets back each turn (thirstLowAPRecovery,
                  thirstHighAPRecovery)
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
    (lower or below, it's so tired it would fall asleep: it can only sleep) can rest,
    for nothing. It's settling (an effect) for the settleTurns rule's turns (10), its
    fatigue not going down each turn; then resting (another, with the same icon) for the
    restTurns rule's (40), its fatigue not going down and coming up by the
    restingEffectFatigue rule's points (ceil(con / 5)) each turn, up to its upper (or its
    effective max, if weariness has brought that below it), where resting ends. Any action
    of its (anything it spends action points on: see Combat.spend), being moved
    (swapped, swept along), or being hurt (see Game.damage), ends either, and it has to
    start again.
    
    Weariness: as fatigue ticks down (each turn, and for action points spent) at or below
    its upper, the fatigueWeariness rule's share of the tick (0.1, rounded up to the
    hundredth) builds up as weariness: one unique max modifier on fatigue (see
    NumericStat.js) taking that much off its max, which only sleep mends, or a rest on a
    bedroll (Maynard, 1-2: see Beds.js), half as fast.
    
    Sleep: a piece of yours whose fatigue isn't above its upper can sleep, for nothing.
    It's nodding off (an effect) for the nodOffTurns rule's turns (at least 1: by default
    from 1 at its fatigue's lower to 25 at its upper; the rules see fatigue, lowerFatigue
    and upperFatigue, in points, besides its level and stats), its fatigue holding; then
    sleeping for the sleepTurns rule's (250), its fatigue coming up each turn by the
    sleepingEffectFatigue rule's points (ceil(con / 3)), as far as its effective max, and
    its weariness going down by the sleepingEffectWeariness rule's (con / 10), twice that on a
    bedroll. It wakes
    when its sleep's done, when it's hurt (see Game.damage), or once its weariness is gone
    and its fatigue's at its max; but passed out (drunk: see Effects.js), only when that
    wears off. Nodding off, an enemy coming into its own sight (as if it
    were awake) rouses it, as does anything it does, or being moved (as for a rest: see
    breakRest). While it's nodding off or sleeping (asleep), it sees nothing (see
    Sight.js), thirst and hunger tick at the sleepingNeedsFactor rule's share (0.5), and a
    piece of yours next to it can rouse it (Use: see Fixtures.useActions), for an action.
    Sleeping, it can't act (see Combat.canAfford; the piece menu has only its character
    sheet and inventory) or be moved (see Movement.boardView:
    pinned), and it gets back HP at the hungerHighHp rule's rate (as if its
    hunger were high, which then adds no more).
    
    While all your pieces are down (settling, resting or asleep), the turns go by by
    themselves (see AutoPilot.js). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {
            NumericStat, AbsoluteMaxModifier,
            STATS, NEEDS, VITAL_UNIT, AP_UNIT,
            EFFECT_SETTLING, EFFECT_RESTING, EFFECT_NODDING_OFF, EFFECT_SLEEPING, EFFECT_RESTLESS, EFFECT_WAKEFUL,
            EFFECT_FOCUSING, EFFECT_RALLYING, EFFECT_RALLIED, MODIFIER_WEARINESS, approach, capitalize, DAMAGE_BLUDGEONING
        } = pkg,
        
        /*  Weariness (see above): one to a stat, more of it merged in. */
        Weariness = new JS.Class('Weariness', AbsoluteMaxModifier, {isUnique:() => true}),
        
        NOTHING = Object.freeze(Object.fromEntries(STATS.map(s => [s, 0]))), // what a need in the middle does to stats
        
        LEVELS = ['min', 'low', 'mid', 'high']; // what a need's value can make it (see needLevel)
    
    AbsoluteMaxModifier.register(MODIFIER_WEARINESS, Weariness);
    
    pkg.Needs = new JS.Module('Needs', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            LEVELS
        },
        
        // ---- Rules ----
        /*  What a need rule's formula (or a vital's: see Vitals.js) comes to for piece p, in
            points: of its level and its own stats. */
        needRule: function(rule, p) {
            return this.rule(rule, {level:p.level, ...p.stats}) || 0;
        },
        
        /*  Need's bounds for piece p by its rules, in hundredths: {min, lower, upper, max},
            in that order (each at least the one before; see Vitals.vitalBounds). */
        needRuleBounds: function(p, need) {
            const at = id => Math.round(VITAL_UNIT * this.needRule(id + capitalize(need), p)),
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
        
        /*  What need does to what (APRecovery or Hp; Stats: what it does to them all, added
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
        
        /*  What all piece p's needs do to what (APRecovery or Hp), in points. */
        needsEffect: function(p, what) {
            return this.hasNeeds(p) ? NEEDS.reduce((n, need) => n + this.needEffect(p, need, what), 0) : 0;
        },
        
        /*  What need does to each of piece p's stats now: {stat:n} (its LowStats or
            HighStats rule, of its own level and stats; low at its min, times its
            MinMultiplier), all 0 in the middle, or without needs. */
        needStats: function(p, need) {
            const level = this.needLevel(p, need);
            if (!level || level === 'mid') return NOTHING;
            const times = level === 'min' ? this.needRule(need + 'MinMultiplier', p) : 1,
                table = this.ruleTable(need + (level === 'high' ? 'HighStats' : 'LowStats'), {level:p.level, ...p.stats});
            return Object.fromEntries(STATS.map(s => [s, (table[s] || 0) * times]));
        },
        
        /*  What all piece p's needs do to each of its stats: {stat:n}. */
        needsStats: function(p) {
            const all = NEEDS.map(n => this.needStats(p, n)).filter(t => t !== NOTHING);
            return all.length ? Object.fromEntries(STATS.map(s => [s, all.reduce((n, t) => n + t[s], 0)])) : NOTHING;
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
            worth consumptionBenefitFactor (k) times itself at the need's min and nothing at its
            max, in a line between, so from value v the need comes to
                max - (max - v) * e^(-k * gain / (max - min)),
            hc.approach's v toward max by k * gain / (max - min). With k 0 (or less), it's as
            it is, as it is too for a gain below 0 (and with no needs). */
        consumedGain: function(p, need, gain) {
            const k = Math.max(0, this.gameMap.rules.consumptionBenefitFactor) || 0;
            if (!this.hasNeeds(p) || !(gain > 0) || k === 0) return gain;
            const {min, max} = this.needBounds(p, need),
                v = this.needValue(p, need);
            return max > min ? approach(v, max, k * gain / (max - min)) - v : 0;
        },
        
        /*  The words for piece p's needs that aren't in the middle (e.g. "Parched,
            Sated"). */
        needWords: function(p) {
            return NEEDS.map(n => ({n, level:this.needLevel(p, n)})).filter(({level}) => level && level !== 'mid')
                .map(({n, level}) => i18n('need-' + n + '-' + level)).join(', ');
        },
        
        // ---- Stats ----
        /*  The vars for piece p's stat rules: its level, and its stats with what its needs,
            its effects, its encumbrance and what it has equipped add (each rounded, and not
            below 0: see Effects.effectStats, Items.encumbranceStats, Skills.gearStats). */
        statVars: function(p) {
            const needs = this.hasNeeds(p) ? this.needsStats(p) : null,
                effects = p.effects?.length ? this.effectStats(p) : null,
                load = p.owner === 'player' ? this.encumbranceStats(p) : null,
                gear = this.gearStats(p),
                vars = {level:p.level};
            for (const s of STATS) {
                const add = (needs?.[s] ?? 0) + (effects?.[s] ?? 0) + (load?.[s] ?? 0) + (gear?.[s] ?? 0);
                vars[s] = add ? Math.max(0, Math.round(p.stats[s] + add)) : p.stats[s];
            }
            return vars;
        },
        
        // ---- Over time ----
        /*  Piece p has spent cost action points (hundredths): each of its needs goes by its
            ApTick for each point (thirst and hunger times its appetiteOf). */
        needsSpend: function(p, cost) {
            for (const n of NEEDS) {
                this.tickNeed(p, n, VITAL_UNIT * this.needRule(n + 'ApTick', p) * cost / AP_UNIT * (n === 'fatigue' ? 1 : this.appetiteOf(p)));
            }
        },
        
        /*  What piece p's thirst and hunger go down by is times, by its traits (see Traits.js,
            appetite). */
        appetiteOf: function(p) {return this.traitTimes(p, 'appetite');},
        
        /*  Piece p's need ticks by delta (hundredths): as fatigue goes down at or below its
            upper, weariness builds up by the fatigueWeariness rule's share of it, rounded up
            to the hundredth (see Weariness, above). */
        tickNeed: function(p, need, delta) {
            // (Slower, with a trait for it: see Traits.js, tiring)
            if (need === 'fatigue' && delta < 0) delta *= this.traitTimes(p, 'tiring');
            if (need === 'fatigue' && delta < 0 && this.needValue(p, need) <= this.needBounds(p, need).upper) {
                // (Less a hair, so a share that comes out whole isn't rounded up past it.)
                this.changeWeariness(p, Math.ceil(-delta * Math.max(0, this.needRule('fatigueWeariness', p)) - 1e-9));
            }
            this.changeNeed(p, need, delta);
        },
        
        /*  Housekeeping: a piece of yours nodding off that sees an enemy is roused (see
            Sleep, above); each of your pieces' needs goes by its TurnTick (asleep, thirst
            and hunger at the sleepingNeedsFactor rule's share), then a turn of its rest or
            sleep, then what its needs do to its HP (see changeHp). */
        tickNeeds: function() {
            for (const p of this.mapPieces()) {
                if (this.hasNeeds(p) && this.pieces.has(p.id) && !this.over) {
                    if (this.effectOn(p, EFFECT_NODDING_OFF) && this.seesEnemy(p)) this.wake(p);
                    this.stirred(p);
                    const asleep = this.isAsleep(p),
                        // (Resting or asleep, fatigue doesn't go down.)
                        still = asleep || this.isResting(p),
                        factor = asleep ? Math.max(0, this.needRule('sleepingNeedsFactor', p)) : 1;
                    for (const n of NEEDS.filter(n => !(still && n === 'fatigue'))) {
                        const tick = VITAL_UNIT * this.needRule(n + 'TurnTick', p);
                        this.tickNeed(p, n, n === 'fatigue' ? tick : tick * factor * this.appetiteOf(p));
                    }
                    // (Focusing on a prayer, more: Maynard, 12-20, see Prayer.js)
                    if (this.effectOn(p, EFFECT_FOCUSING)) {
                        this.tickNeed(p, 'fatigue', -Math.max(0, VITAL_UNIT * this.needRule('focusingEffectFatigue', p)));
                    }
                    this.tickAilments(p); // (parasites: see Ailments.js)
                    if (this.effectOn(p, EFFECT_RESTING)) this.restTurn(p);
                    if (this.effectOn(p, EFFECT_SLEEPING)) this.sleepTurn(p);
                    // (Sleeping, it heals as if its hunger were high: see Sleep, above.)
                    // (What each need takes is a wound of its own type, and what they give heals:
                    // see Vitals.js, Wounds)
                    const sleepHeals = this.isSleeping(p) && this.needLevel(p, 'hunger') !== 'high',
                        effects = NEEDS.map(n => [n, this.needEffect(p, n, 'Hp')]);
                    for (const [n, v] of effects) {
                        if (v < 0 && this.pieces.has(p.id)) this.changeHp(p, v, n);
                    }
                    const gain = effects.reduce((t, [, v]) => t + Math.max(0, v), 0) +
                        (sleepHeals ? this.needRule('hungerHighHp', p) : 0);
                    if (gain > 0 && this.pieces.has(p.id)) this.changeHp(p, gain);
                }
            }
        },
        
        // ---- Rest (see above) ----
        /*  Whether piece p is settling or resting. */
        isResting: function(p) {return !!(this.effectOn(p, EFFECT_SETTLING) || this.effectOn(p, EFFECT_RESTING));},
        
        /*  Why piece p can't rest: '' if it can, else 'over', 'player' (not yours, or no
            needs), 'resting' (it is), 'asleep', 'restless' (after a rest: see Cooldowns),
            'tired' (its fatigue's at or below its lower: it would sleep) or 'rested' (at or
            above its upper). */
        restProblem: function(p) {
            const v = this.needValue(p, 'fatigue'), b = this.hasNeeds(p) ? this.needBounds(p, 'fatigue') : null;
            return this.over ? 'over' : p?.owner !== 'player' || !b ? 'player' : this.isResting(p) ? 'resting' :
                this.isSleeping(p) ? 'asleep' : this.effectOn(p, EFFECT_RESTLESS) ? 'restless' :
                v <= b.lower ? 'tired' : v >= b.upper ? 'rested' : '';
        },
        canRest: function(p) {return !this.restProblem(p);},
        
        /*  Piece p of yours starts to rest (settling first), if it can, for nothing (waking
            it, if it's nodding off). Returns whether it did. */
        playerRest: function(p) {
            const done = this.canRest(p);
            if (done) {
                this.wake(p);
                this.addEffect(p, EFFECT_SETTLING, Math.max(1, Math.floor(this.gameMap.rules.settleTurns)));
            }
            return done;
        },
        
        /*  Piece p has settled: it's resting. */
        startResting: function(p) {
            this.addEffect(p, EFFECT_RESTING, Math.max(1, Math.floor(this.gameMap.rules.restTurns)));
        },
        
        /*  A turn of piece p's rest: its fatigue comes up by the restingEffectFatigue rule's
            points, up to its upper (or its effective max, if that's lower: see Weariness),
            where it's rested (and resting ends). On a bed (see Beds.js), its weariness goes
            down first, and it's not done till there's none left either. */
        restTurn: function(p) {
            const bed = this.bedAt(p)?.rest ?? 0;
            if (bed) this.changeWeariness(p, -this._sleepLifts(p, bed));
            const {upper, max} = this.needBounds(p, 'fatigue'),
                top = Math.min(upper, max),
                v = this.needValue(p, 'fatigue'),
                gain = Math.max(0, VITAL_UNIT * this.needRule('restingEffectFatigue', p)) * this.restFactor(p);
            p.restedTurns = (p.restedTurns ?? 0) + 1;
            this.changeNeed(p, 'fatigue', Math.min(gain, Math.max(0, top - v)));
            if (this.needValue(p, 'fatigue') >= top && !(bed && this.weariness(p))) this.removeEffect(p, EFFECT_RESTING);
        },
        
        /*  Piece p acted, was moved or was hurt: it stops settling or resting, and wakes if
            it's asleep. */
        breakRest: function(p) {
            this.removeEffect(p, EFFECT_SETTLING);
            this.removeEffect(p, EFFECT_RESTING);
            this.wake(p);
            this.startCooldowns(p);
        },
        
        /*  How many times as fast piece p's rest or sleep does it good: the most of what those
            of its side next to it have a trait for (see Traits.js, restful), or 1. */
        restFactor: function(p) {
            return Math.max(1, ...this.neighbors(p.x, p.y).map(([x, y]) => this.pieceAt(x, y))
                .filter(q => q && q !== p && q.owner === p.owner).map(q => this.traitTimes(q, 'restful')));
        },
        
        // ---- Cooldowns (see above) ----
        /*  Piece p's rest or sleep has ended (or not: then nothing happens): it's restless
            for the restCooldown rule's turns, of how many turns it rested (restTurns,
            piece.restedTurns, counted by restTurn), or wakeful for the sleepCooldown rule's,
            of how many it slept (sleepTurns, piece.sleptTurns: see sleepTurn). Settling
            or nodding off called off counts for nothing. Its rally ended (piece.rallied:
            see Combat.playerRally), it's rallied for the rallyRefresh rule's turns. */
        startCooldowns: function(p) {
            const turns = rule => Math.max(0, Math.round(this.rule(rule, {
                level:p.level, ...p.stats, restTurns:p.restedTurns ?? 0, sleepTurns:p.sleptTurns ?? 0
            }) || 0));
            if (p.restedTurns && !this.effectOn(p, EFFECT_RESTING)) {
                this.addEffect(p, EFFECT_RESTLESS, turns('restCooldown'));
                delete p.restedTurns;
            }
            if (p.sleptTurns && !this.isSleeping(p)) {
                this.addEffect(p, EFFECT_WAKEFUL, turns('sleepCooldown'));
                delete p.sleptTurns;
            }
            if (p.rallied && !this.effectOn(p, EFFECT_RALLYING)) {
                this.addEffect(p, EFFECT_RALLIED, this.rallyRefresh(p));
                delete p.rallied;
            }
        },
        
        // ---- Weariness (see above) ----
        /*  Piece p's weariness: how much it takes off its fatigue's max, in hundredths (0 for
            none, or no needs). */
        weariness: function(p) {
            const v = p.vitals?.fatigue?.findModifier(MODIFIER_WEARINESS)?.value;
            return v ? -v : 0;
        },
        
        /*  Piece p's weariness changes by delta hundredths: up, it's wearier; down, less so
            (never below none). */
        changeWeariness: function(p, delta) {
            const stat = p.vitals?.fatigue,
                d = Math.max(delta, -this.weariness(p));
            if (stat && d) stat.addModifier({type:MODIFIER_WEARINESS, value:-d, description:i18n('mod-weariness')});
        },
        
        // ---- Sleep (see above) ----
        /*  Whether piece p is asleep: nodding off or sleeping (or passed out: see
            Effects.isPassedOut). */
        isAsleep: function(p) {
            return !!(this.effectOn(p, EFFECT_NODDING_OFF) || this.effectOn(p, EFFECT_SLEEPING)) || this.isPassedOut(p);
        },
        
        /*  Whether piece p is sleeping (not just nodding off), or passed out. */
        isSleeping: function(p) {return !!this.effectOn(p, EFFECT_SLEEPING) || this.isPassedOut(p);},
        
        /*  Whether piece p is down: settling, resting or asleep. */
        isDown: function(p) {return this.isResting(p) || this.isAsleep(p);},
        
        /*  Whether you have pieces, all down (see above). */
        allDown: function() {
            const pieces = this.piecesOf('player');
            return pieces.length > 0 && pieces.every(p => this.isDown(p));
        },
        
        /*  What a sleep rule's formula comes to for piece p, in points: of its level, its own
            stats, and its fatigue (fatigue, lowerFatigue and upperFatigue, in points). */
        sleepRule: function(rule, p) {
            const b = this.needBounds(p, 'fatigue');
            return this.rule(rule, {
                level:p.level, ...p.stats, fatigue:this.needValue(p, 'fatigue') / VITAL_UNIT,
                lowerFatigue:b.lower / VITAL_UNIT, upperFatigue:b.upper / VITAL_UNIT
            }) || 0;
        },
        
        /*  Why piece p can't sleep: '' if it can, else 'over', 'player' (not yours, or no
            needs), 'asleep' (it is) or 'rested' (its fatigue's above its upper). */
        sleepProblem: function(p) {
            const b = this.hasNeeds(p) ? this.needBounds(p, 'fatigue') : null;
            return this.over ? 'over' : p?.owner !== 'player' || !b ? 'player' : this.isAsleep(p) ? 'asleep' :
                this.effectOn(p, EFFECT_WAKEFUL) ? 'wakeful' : this.needValue(p, 'fatigue') > b.upper ? 'rested' : '';
        },
        canSleep: function(p) {return !this.sleepProblem(p);},
        
        /*  How many turns piece p would nod off for, sleeping now: the nodOffTurns rule's, at
            least 1. */
        nodOffTurns: function(p) {return Math.max(1, Math.round(this.sleepRule('nodOffTurns', p)));},
        
        /*  Piece p of yours goes to sleep (nodding off first, a rest it's taking ending), if
            it can, for nothing. Returns whether it did. */
        playerSleep: function(p) {
            const done = this.canSleep(p);
            if (done) {
                this.removeEffect(p, EFFECT_SETTLING);
                this.removeEffect(p, EFFECT_RESTING);
                this.addEffect(p, EFFECT_NODDING_OFF, this.nodOffTurns(p));
                this._heard(p);
            }
            return done;
        },
        
        /*  Piece p has nodded off: it's sleeping. */
        startSleeping: function(p) {
            this.addEffect(p, EFFECT_SLEEPING, Math.max(1, Math.floor(this.gameMap.rules.sleepTurns)));
        },
        
        /** @private How much weariness a turn of piece p's sleep lifts (hundredths), times as
            much. */
        _sleepLifts: function(p, times) {
            return Math.round(VITAL_UNIT * Math.max(0, this.sleepRule('sleepingEffectWeariness', p)) * this.restFactor(p) * times);
        },
        
        /*  A turn of piece p's sleep: its weariness goes down by the sleepingEffectWeariness
            rule's points (times as fast on a bed: see Beds.js), then its fatigue comes up by the sleepingEffectFatigue rule's (as
            far as its effective max); with no weariness left and its fatigue at its max, it
            wakes. */
        sleepTurn: function(p) {
            const stat = p.vitals.fatigue,
                eased = this.restFactor(p),
                lifts = this._sleepLifts(p, this.bedAt(p)?.sleep ?? 1);
            p.sleptTurns = (p.sleptTurns ?? 0) + 1;
            this.changeWeariness(p, -lifts);
            this.changeNeed(p, 'fatigue', Math.max(0, VITAL_UNIT * this.sleepRule('sleepingEffectFatigue', p)) * eased);
            if (!this.weariness(p) && stat.isFull()) this.wake(p);
        },
        
        /*  Piece p wakes, if it's asleep (and not passed out: that wakes it only when its
            blood alcohol is down far enough; see Bodies.updateDrink). */
        wake: function(p) {
            if (this.isAsleep(p) && !this.isPassedOut(p)) {
                this.removeEffect(p, EFFECT_NODDING_OFF);
                this.removeEffect(p, EFFECT_SLEEPING);
                this.startCooldowns(p);
            }
        },
        
        /*  Piece p of yours, asleep, with a trait for it (Maynard, 12-27: Light Sleeper; see
            Traits.js, wakesAt), wakes as an enemy comes within so many hexes: one that wasn't
            when it lay down, or the last time it was asked (p.heard, their ids, saved), so it
            can sleep near those that stay where they are. It rouses those of yours next to
            it, and none of them is wakeful after. Not one that's passed out. Returns whether
            it woke. */
        stirred: function(p) {
            if (!this.isAsleep(p) || this.isPassedOut(p)) return false;
            const was = p.heard ?? [], now = this._heard(p),
                e = now.map(id => this.pieces.get(id)).find(q => !was.includes(q.id));
            if (!e) return false;
            this.logCombat({kind:'stirred', a:this.whoOf(p)});
            this.fx(p.x, p.y, i18n('fx-stirred'), '--alert', {follow:p.id});
            for (const q of [p, ...this.neighbors(p.x, p.y).map(([x, y]) => this.pieceAt(x, y))]) {
                if (q?.owner !== 'player' || !this.isAsleep(q) || this.isPassedOut(q)) continue;
                delete q.sleptTurns;
                this.wake(q);
            }
            delete p.heard;
            return true;
        },
        
        /** @private The enemies within piece p's wakesAt (see stirred), their ids, kept. */
        _heard: function(p) {
            const n = this.traitSum(p, 'wakesAt');
            if (!(n > 0)) {
                delete p.heard;
                return [];
            }
            return p.heard = this.piecesOf('enemy').filter(e => this.cellDist(p, e) <= n).map(e => e.id);
        },
        
        /*  Whether piece p would see an enemy, if it were awake (in its sight: see
            Sight.canSee). */
        seesEnemy: function(p) {
            const r = this.visionOf(p);
            return this.piecesOf('enemy').some(e => !this.isLurking(e) && this.cellDist(p, e) <= r && this.canSee(p, e));
        },
        
        /*  Whether piece p of yours can rouse piece q: q's yours and asleep (passed out,
            only once its blood alcohol is down far enough: see Bodies.drinkRousable), next
            to it (in reach: see Terrain.reachesPiece), and p has the
            points. */
        canRouse: function(p, q) {
            return this.canAct(p) && q?.owner === 'player' && p !== q && this.isAsleep(q) &&
                (!this.isPassedOut(q) || this.drinkRousable(q)) && this.adjacent(p, q) &&
                this.reachesPiece(p, q);
        },
        
        /*  Piece p of yours rouses piece q (see canRouse), for an action. Returns whether it
            did. */
        playerRouse: function(p, q) {
            return this.doAction(p, this.canRouse(p, q), null, () => {
                if (this.isPassedOut(q)) {
                    this.updateDrink(q, true);
                } else {
                    this.wake(q);
                }
            });
        },
        
        /*  Piece p's HP changes by delta points (with hundredths): healed (see Vitals.heal:
            with heal, its options, crit and treats), or lost, as a wound of type (see
            Vitals.js: Wounds; a critical one if isCrit), which can kill it. It shows (and a
            loss hurts it: see Game.hurt) as the whole points shown change (see
            Vitals.hpShown). */
        changeHp: function(p, delta, type = DAMAGE_BLUDGEONING, heal = {}, isCrit = false) {
            const d = Math.round(VITAL_UNIT * delta);
            if (d > 0) {
                const n = this.heal(p, delta, heal);
                if (n) this.fx(p.x, p.y, `+${n} HP`, '--heal', {});
            } else if (d < 0) {
                const was = this.hpShown(p);
                this.addWound(p, type, -delta, isCrit);
                const lost = was - this.hpShown(p);
                if (lost > 0) this.hurt(p, lost);
            }
        }
    });
})(hc);
