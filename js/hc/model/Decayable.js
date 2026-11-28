/*  Decay (a module included in Game): things that, some turns after they're made, become
    something else, or are gone. A corpse becomes bones, bones dust, a mold cake dust, and
    dust nothing.

    A kind of thing that decays has a "decay" (see parseDecay):
        byCountdown  how many turns after it's made it decays: n, or [min, max] (rolled)
        into         what it becomes (a kind of the same sort of thing: an item kind for
                     an item, a fixture kind for a fixture); if not given, it's gone
        contentsPreserved  for a container, whether what's in it goes into what held it
                     (the ground under a corpse, the piece carrying a pouch); else it's
                     gone with it (default true)

    A thing that will decay has decayAt, the turn it does (saved). The game keeps, by
    turn, the things that decay then (decaying: turn -> Set), so each turn looks only at
    what's due (tickDecay); it's made again from the things themselves when a game is
    loaded (rebuildDecay). A thing's decayAt is what counts: an entry for another turn
    (it changed: see setDecayAt) is passed over, as is one for a thing no longer in the
    game (eaten, say).

    Each sort of thing that decays registers how (see handle): items (Items.js) and
    fixtures (Fixtures.js) do. Solids, floors or creatures could, the same way. */
(pkg => {
    'use strict';

    const {isObj, isIntOfAtLeast, Subtypes:{isText}} = pkg,

        // The sorts of thing that decay (see handle)
        handlers = [],
        handlerOf = thing => handlers.find(h => h.is(thing)),

        /*  A kind's decay as the data has it, made usable: {min, max, into, contentsPreserved}
            (into null for none); null if there's none; undefined if it doesn't make sense. */
        parseDecay = v => {
            let decay;
            if (v === undefined) {
                decay = null;
            } else if (isObj(v)) {
                const by = v.byCountdown,
                    [min, max] = Array.isArray(by) ? by : [by, by];
                if (
                    (!Array.isArray(by) || by.length === 2) && isIntOfAtLeast(min, 1) && isIntOfAtLeast(max, min) &&
                    (v.into === undefined || isText(v.into)) &&
                    (v.contentsPreserved === undefined || typeof v.contentsPreserved === 'boolean')
                ) {
                    decay = {min, max, into:v.into || null, contentsPreserved:v.contentsPreserved ?? true};
                }
            }
            return decay;
        };

    pkg.Decayable = new JS.Module('Decayable', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            parseDecay,

            /*  Registers a sort of thing that decays, h: is(thing) (whether it's one), and,
                each called on the game, decayOf(thing) (its kind's decay: see parseDecay;
                null for none), each(fn) (calls fn with every one in the game), there(thing)
                (whether it's still in the game) and decay(thing, decay) (it decays). */
            handle: h => {handlers.push(h);}
        },

        /*  A new thing starts to decay, if its kind does: its decayAt is rolled (Math.random:
            no need for the seed to say). */
        startDecay: function(thing) {
            const decay = handlerOf(thing)?.decayOf.call(this, thing);
            if (decay) {
                this.setDecayAt(thing, this.turn + decay.min + Math.floor(Math.random() * (decay.max - decay.min + 1)));
            }
        },

        /*  Thing to decays when thing from does (a part of a stack taken from it), if it
            does. */
        keepDecay: function(from, to) {
            if (from.decayAt != null) this.setDecayAt(to, from.decayAt);
        },

        /*  Thing decays at turn at (or next turn, if that's gone by). */
        setDecayAt: function(thing, at) {
            const turn = Math.max(at, this.turn + 1),
                decaying = this.decaying ??= new Map();
            thing.decayAt = at;
            if (!decaying.has(turn)) decaying.set(turn, new Set());
            decaying.get(turn).add(thing);
        },

        /*  How many turns until thing decays (at least 1), or null if it won't. */
        decayTurnsLeft: function(thing) {
            return thing.decayAt == null ? null : Math.max(1, thing.decayAt - this.turn);
        },

        /*  Whether a and b could be one stack, as far as decay goes: neither decays, or the
            one with longer to go has no more than the decayStackFactor rule times as long
            as the other (2: 10 turns and 20 stack, not 10 and 21). The stack decays when the
            sooner would (see Items.addItem). */
        decayStacks: function(a, b) {
            const left = [this.decayTurnsLeft(a), this.decayTurnsLeft(b)];
            return left.includes(null) ? left[0] === left[1] :
                Math.max(...left) <= Math.min(...left) * this.rules.decayStackFactor;
        },

        /*  Makes the turns things decay in again, from the things (after a game is loaded). */
        rebuildDecay: function() {
            this.decaying = new Map();
            for (const h of handlers) {
                h.each.call(this, thing => {
                    if (thing.decayAt != null) this.setDecayAt(thing, thing.decayAt);
                });
            }
        },

        /*  What's due this turn decays (once the turn has gone up). */
        tickDecay: function() {
            const due = this.decaying?.get(this.turn);
            if (due) {
                this.decaying.delete(this.turn);
                for (const thing of due) {
                    const h = handlerOf(thing);
                    if (thing.decayAt != null && thing.decayAt <= this.turn && h?.there.call(this, thing)) {
                        delete thing.decayAt;
                        const decay = h.decayOf.call(this, thing);
                        if (decay) h.decay.call(this, thing, decay);
                    }
                }
            }
        }
    });
})(hc);
