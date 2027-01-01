/*  Status effects: what a piece is going through for a while (a module included in
    Game). Their kinds, from data/environs.json5's "effects" (see Subtypes.js): a name and a
    description, to show, and an icon, drawn above a piece that has it (one of img/icons',
    by name: see RenderPieces.js). A "muted" one has no icon drawn, but shows in the character
    sheet and when you point at an enemy (for long-lasting things: curses, diseases,
    crippling wounds); a "hidden" one shows nowhere (for the game's own bookkeeping). What
    each does is the game's, by its id:
        exhausted   gets no action points back at the end of the turn (see Combat.js). A
                    jump exhausts a piece for the jumpExhaustion rule's turns, and a
                    climb for the climbExhaustion rule's (see Terrain.climbExhaustion).
        pinned      can't move (step, jump or leap) from where it is, but can act: a hunter's
                    critical shot (see Combat.strike, Movement.isPinned).
        rallying    gets back the rallyAmount rule's HP at the end of each turn (see
                    Combat.js). Rallying gives a piece it for the rallyTurns rule's turns.
        rallied     can't rally. Rallying gives a piece it for the rallyRefresh rule's
                    turns.
        nodding_off, sleeping
                    asleep (see Needs.js: Sleep).
        settling    the first part of resting (see Needs.js: Rest): its fatigue doesn't
                    go down each turn; when it runs out, the piece is resting.
        resting     its fatigue doesn't go down each turn, and comes up (see Needs.js).
        prone       lying on the ground, slipped or lain down (see Prone.js), till it
                    stands up.
    And by its data:
        statsAdj    {stat:n}: added to the piece's stats while it lasts (see
                    Needs.statVars).
        defenseAdj  added to the piece's defense while it lasts (see
                    Attacks.defenseOf): off balance, after a fumble (see Combat.fumble).
        hurts       what it does to the piece each turn, by damage type (amounts, as any
                    harm: see Harms.js; less its resistance: see Bodies.tickBodies), which
                    can kill.
        bloodAlcohol, sleeps, wakesAt, rousableAt
                    drink (tipsy, drunk, smashed, passed out, alcohol poisoning): the blood
                    alcohol it starts at. A piece has one at most, by its blood alcohol (see
                    Bodies.js). One that sleeps puts it to sleep, and nothing wakes
                    it till it's down to wakesAt's (or rousableAt's, roused).
        type        the damage type it is (parasites', disease.parasite): what's immune to that
                    never catches it (see Ailments.js)
        wastes      {need, amount, turns}: so much critical damage to that need every so many
                    turns (see Ailments.js)
        lasts       it doesn't count down: it lasts till the game ends it (prone).
                    Its countdown is 1, and stays so.
    
    A piece's effects are plain data, saved with it: piece.effects, [{id, countdown}].
    countdown is how many more turns it lasts: at the end of each turn (housekeeping, after
    action points come back) it goes down by 1, and the effect ends at 0. Getting an effect
    a piece already has adds to its countdown (so two jumps exhaust a piece for two turns).
    Other ways for an effect to end (a save, say) would be other properties beside id. */
(pkg => {
    'use strict';
    
    const {Subtypes, STATS, EFFECT_SETTLING, EFFECT_NODDING_OFF} = pkg,
        // (What each of these checks: see Check.js)
        {optString, optBool} = pkg.check;
    
    pkg.effects = new Subtypes('effect', (e, id, at = pkg.check.problems()) => {
        const statsAdj = e.statsAdj ?? {}, wastes = pkg.parseWastes(e.wastes);
        return at.all(e, [
            ['statAdj', e.statAdj === undefined, 'is "statsAdj" now'],
            ['statsAdj', typeof statsAdj === 'object' && !Array.isArray(statsAdj) &&
                Object.entries(statsAdj).every(([s, n]) => STATS.includes(s) && Number.isFinite(n)), 'should be {stat:number}'],
            ['muted', optBool], ['hidden', optBool], ['sleeps', optBool], ['lasts', optBool],
            ['wakesAt', optString], ['rousableAt', optString], ['type', optString],
            ['wastes', wastes !== undefined, 'should be {need, amount (above 0), turns (at least 1)}'],
            ['bloodAlcohol', e.bloodAlcohol === undefined || (Number.isFinite(e.bloodAlcohol) && e.bloodAlcohol >= 0),
                'should be a number, at least 0'],
            ['hurts', e.hurts === undefined || pkg.Damage.isHarm(e.hurts), 'should be ' + pkg.Damage.isHarm.says],
            ['defenseAdj', e.defenseAdj === undefined || Number.isFinite(e.defenseAdj), 'should be a number']
        ]) ? {
                icon:typeof e.icon === 'string' ? e.icon : '', muted:e.muted === true, hidden:e.hidden === true,
                lasts:e.lasts === true, type:e.type || null, wastes,
                statsAdj:{...statsAdj}, defenseAdj:e.defenseAdj ?? 0,
                hurts:e.hurts ?? null, bloodAlcohol:e.bloodAlcohol ?? null, sleeps:e.sleeps === true,
                wakesAt:e.wakesAt || null, rousableAt:e.rousableAt || null
            } : null;
    });
    
    pkg.Effects = new JS.Module('Effects', {
        /*  Piece p's effect id ({id, countdown}), or undefined if it hasn't it. */
        effectOn: function(p, id) {return p.effects?.find(e => e.id === id);},
        
        /*  Piece p gets effect id for turns more turns (none if turns is under 1; one that
            lasts, till it's ended, whatever turns is: see lasts, above). */
        addEffect: function(p, id, turns) {
            if (this.isPerson(p)) return; // (see People.js)
            if (pkg.effects.get(id)?.lasts) {
                if (!this.effectOn(p, id)) (p.effects ??= []).push({id, countdown:1});
            } else if (turns >= 1) {
                const e = this.effectOn(p, id);
                if (e) {
                    e.countdown += turns;
                } else {
                    (p.effects ??= []).push({id, countdown:turns});
                }
            }
        },
        
        /*  Piece p has effect id for turns more turns from now, at least (not added to what it has
            left of it, as addEffect does). */
        extendEffect: function(p, id, turns) {
            const e = this.effectOn(p, id);
            if (!e) {
                this.addEffect(p, id, turns);
            } else if (e.countdown < turns) {
                e.countdown = turns;
            }
        },
        
        /*  Piece p's effect id ends now, if it has it. */
        removeEffect: function(p, id) {
            if (this.effectOn(p, id)) p.effects = p.effects.filter(e => e.id !== id);
        },
        
        /*  What piece p's effects add to its stats (see statsAdj, above): {stat:n}, for those
            they change. */
        effectStats: function(p) {
            const out = {};
            for (const e of p.effects ?? []) {
                for (const [s, n] of Object.entries(pkg.effects.get(e.id)?.statsAdj ?? {})) out[s] = (out[s] ?? 0) + n;
            }
            return out;
        },
        
        /*  What piece p's effects add to its defense (see defenseAdj, above). */
        effectDefense: function(p) {
            return (p.effects ?? []).reduce((n, e) => n + (pkg.effects.get(e.id)?.defenseAdj ?? 0), 0);
        },
        
        /*  Piece p's drink effect (see bloodAlcohol, above): {id, countdown}, or undefined. */
        intoxicationOn: function(p) {return p.effects?.find(e => (pkg.effects.get(e.id)?.bloodAlcohol ?? null) !== null);},
        
        /*  Whether piece p has an effect that sleeps (passed out: see above), so nothing
            wakes it (but its blood alcohol going down: see Bodies.updateDrink). */
        isPassedOut: function(p) {return !!p.effects?.some(e => pkg.effects.get(e.id)?.sleeps);},
        
        /*  Housekeeping: every piece's effects count down a turn (but those that last), and
            end at 0. Settling
            that ends so becomes resting (see Needs.startResting), and nodding off sleeping
            (Needs.startSleeping). (Drink goes by blood alcohol: see Bodies.tickBodies,
            just before.) */
        tickEffects: function() {
            for (const p of this.mapPieces()) {
                if (p.effects?.length) {
                    const settled = this.effectOn(p, EFFECT_SETTLING)?.countdown === 1,
                        noddedOff = this.effectOn(p, EFFECT_NODDING_OFF)?.countdown === 1;
                    p.effects = p.effects.filter(e => pkg.effects.get(e.id)?.lasts || --e.countdown > 0);
                    if (settled) this.startResting(p);
                    if (noddedOff) this.startSleeping(p);
                }
                // (A rest or sleep run out, or ended this turn, as a rest does at its upper,
                // which may have been all the effects the piece had: see Needs.js.)
                this.startCooldowns(p);
            }
        }
    });
})(hc);
