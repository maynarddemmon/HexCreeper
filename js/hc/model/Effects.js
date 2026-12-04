/*  Status effects: what a piece is going through for a while (a module included in
    Game). Their kinds, from data/environs.json5's "effects" (see Subtypes.js): a name and a
    description, to show, and an icon, drawn above a piece that has it (one of img/icons',
    by name: see Render.js). A "muted" one has no icon drawn, but shows in the character
    sheet and when you point at an enemy (for long-lasting things: curses, diseases,
    crippling wounds); a "hidden" one shows nowhere (for the game's own bookkeeping). What
    each does is the game's, by its id:
        exhausted   gets no action points back at the end of the turn (see Combat.js). A
                    jump exhausts a piece for the jumpExhaustion rule's turns.
        rallying    gets back the rallyAmount rule's HP at the end of each turn (see
                    Combat.js). Rallying gives a piece it for the rallyTurns rule's turns.
        rallied     can't rally. Rallying gives a piece it for the rallyRefresh rule's
                    turns.
        nodding_off, sleeping
                    asleep (see Needs.js: Sleep).
        settling    the first part of resting (see Needs.js: Rest): its fatigue doesn't
                    go down each turn; when it runs out, the piece is resting.
        resting     its fatigue doesn't go down each turn, and comes up (see Needs.js).
    And by its data:
        statAdj     {stat:n}: added to the piece's stats while it lasts (see
                    Needs.statVars).
        intoxication, worse, wearsInto, sleeps
                    drink (tipsy, drunk, smashed, passed out: see intoxicate). A piece has
                    one at most. Drinking something that intoxicates gives it that, or if
                    it has one already, the worse one (worse; itself, if there's none
                    worse), for the intoxicationTurns rule's turns (of its stats, at least
                    1). One that wears off becomes its wearsInto, for as long again. One that
                    sleeps puts the piece to sleep (see Needs.js: Sleep), and nothing wakes
                    it (being hurt, being roused, being rested) till it wears off.
    
    A piece's effects are plain data, saved with it: piece.effects, [{id, countdown}].
    countdown is how many more turns it lasts: at the end of each turn (housekeeping, after
    action points come back) it goes down by 1, and the effect ends at 0. Getting an effect
    a piece already has adds to its countdown (so two jumps exhaust a piece for two turns).
    Other ways for an effect to end (a save, say) would be other properties beside id. */
(pkg => {
    'use strict';

    const {Subtypes, STATS, EFFECT_SETTLING, EFFECT_NODDING_OFF, EFFECT_RESTING, EFFECT_SLEEPING} = pkg,
        {isText} = Subtypes,
        isFlag = v => v === undefined || typeof v === 'boolean';
    
    pkg.effects = new Subtypes('effect', e => {
        const statAdj = e.statAdj ?? {};
        return typeof statAdj === 'object' && !Array.isArray(statAdj) &&
            Object.entries(statAdj).every(([s, n]) => STATS.includes(s) && Number.isFinite(n)) &&
            [e.muted, e.hidden, e.intoxication, e.sleeps].every(isFlag) && isText(e.worse) && isText(e.wearsInto) ? {
                icon:typeof e.icon === 'string' ? e.icon : '', muted:e.muted === true, hidden:e.hidden === true,
                statAdj:{...statAdj}, intoxication:e.intoxication === true, worse:e.worse || null,
                wearsInto:e.wearsInto || null, sleeps:e.sleeps === true
            } : null;
    });
    
    pkg.Effects = new JS.Module('Effects', {
        /*  Piece p's effect id ({id, countdown}), or undefined if it hasn't it. */
        effectOn: function(p, id) {return p.effects?.find(e => e.id === id);},
        
        /*  Piece p gets effect id for turns more turns (none if turns is under 1). */
        addEffect: function(p, id, turns) {
            if (turns >= 1) {
                const e = this.effectOn(p, id);
                if (e) {
                    e.countdown += turns;
                } else {
                    (p.effects ??= []).push({id, countdown:turns});
                }
            }
        },
        
        /*  Piece p's effect id ends now, if it has it. */
        removeEffect: function(p, id) {
            if (this.effectOn(p, id)) p.effects = p.effects.filter(e => e.id !== id);
        },
        
        /*  What piece p's effects add to its stats (see statAdj, above): {stat:n}, for those
            they change. */
        effectStats: function(p) {
            const out = {};
            for (const e of p.effects ?? []) {
                for (const [s, n] of Object.entries(pkg.effects.get(e.id)?.statAdj ?? {})) out[s] = (out[s] ?? 0) + n;
            }
            return out;
        },
        
        /*  Piece p's drink effect (see intoxication, above): {id, countdown}, or undefined. */
        intoxicationOn: function(p) {return p.effects?.find(e => pkg.effects.get(e.id)?.intoxication);},
        
        /*  Whether piece p has an effect that sleeps (passed out: see above), so nothing
            wakes it. */
        isPassedOut: function(p) {return !!p.effects?.some(e => pkg.effects.get(e.id)?.sleeps);},
        
        /*  Piece p drinks something that intoxicates with effect id (see above): it gets
            that, or the one worse than what it has, for the intoxicationTurns rule's turns.
            Returns the effect it has now. */
        intoxicate: function(p, id) {
            const was = this.intoxicationOn(p),
                next = was ? pkg.effects.get(was.id)?.worse ?? was.id : id;
            if (was) this.removeEffect(p, was.id);
            this._intoxicateWith(p, next);
            return next;
        },
        
        /** @private Piece p gets drink effect id for the intoxicationTurns rule's turns; if
            it sleeps (passed out), it stops any rest, and sleeps as long. */
        _intoxicateWith: function(p, id) {
            const turns = Math.max(1, this.statRule('intoxicationTurns', p));
            this.addEffect(p, id, turns);
            if (pkg.effects.get(id)?.sleeps && this.hasNeeds(p)) {
                this.removeEffect(p, EFFECT_SETTLING);
                this.removeEffect(p, EFFECT_RESTING);
                this.removeEffect(p, EFFECT_NODDING_OFF);
                this.removeEffect(p, EFFECT_SLEEPING);
                this.addEffect(p, EFFECT_SLEEPING, turns);
            }
        },
        
        /*  Housekeeping: every piece's effects count down a turn, and end at 0. Settling
            that ends so becomes resting (see Needs.startResting), nodding off sleeping
            (Needs.startSleeping), and drink its wearsInto (see above: passed out, the
            piece wakes). */
        tickEffects: function() {
            for (const p of this.mapPieces()) {
                if (p.effects?.length) {
                    const settled = this.effectOn(p, EFFECT_SETTLING)?.countdown === 1,
                        noddedOff = this.effectOn(p, EFFECT_NODDING_OFF)?.countdown === 1,
                        drink = this.intoxicationOn(p),
                        soberer = drink?.countdown === 1 ? pkg.effects.get(drink.id) : null;
                    p.effects = p.effects.filter(e => --e.countdown > 0);
                    if (settled) this.startResting(p);
                    if (noddedOff) this.startSleeping(p);
                    if (soberer) {
                        if (soberer.sleeps) this.wake(p);
                        if (soberer.wearsInto) this._intoxicateWith(p, soberer.wearsInto);
                    }
                }
                // (A rest or sleep run out, or ended this turn, as a rest does at its upper,
                // which may have been all the effects the piece had: see Needs.js.)
                this.startCooldowns(p);
            }
        }
    });
})(hc);
