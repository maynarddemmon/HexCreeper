/*  Decay (a module included in Game): things that, some turns after they're made, become
    something else, or are gone. A corpse becomes bones, bones dust, a mold cake dust; raw
    meat goes rotten, and rotten meat rots into the dirt (Maynard, 12-13).
    
    A kind of thing that decays has a "decay" (see parseDecay):
        byCountdown  how many turns after it's made it decays: n, or [min, max] (rolled)
        into         what it becomes (a kind of the same sort of thing: an item kind for
                     an item, a fixture kind for a fixture); if not given, it's gone. An
                     item's into can be a loose material or a fluid (dust, dirt, slime):
                     it lies on the ground, so it decays only on the ground ("hex": see
                     decaysIn), joining what lies on its cell (see Items.decayItem); or, a
                     fluid, in what holds fluids (Maynard, 12-22: ice shavings in a flask
                     melt to water), joining the liquid there (see Items.meltsTo)
        share        for an into that's a loose material or a fluid, how many mL of it each mL of
                     the thing's volume becomes (1 if not given)
        contentsPreserved  for a container, whether what's in it goes into what held it
                     (the ground under a corpse, the piece carrying a pouch); else it's
                     gone with it (default true)
        insideOf, notInsideOf  where it decays: its countdown runs only while
                     what holds it (just that: not what holds that) is one of insideOf's (if
                     given) and none of notInsideOf's (if given). Each a list of places (see
                     placeOf): "hex" (loose on a cell's ground), "piece" (carried by one),
                     "item" (in any item) or "item.<category or item kind>" ("item.drink",
                     "item.flask"), "fixture" or "fixture.<fixture type or kind>"
                     ("fixture.chest"). A fixture's place is always its hex.
    
    A thing that will decay has decayAt, the turn it does (saved); one that would but
    isn't where it can (its countdown paused) has decayLeft, the turns it has left
    (saved), till it's somewhere it can again (see decayIn: an item, wherever it's put).
    It's on the schedule (see Schedule.js: the 'decay' event) for its decayAt, so each
    turn looks only at what's due; its decayAt is what counts: an entry for another turn
    (it changed: see setDecayAt) is passed over, as is one for a thing no longer in the
    game (eaten, say). It decays in any map in play, one without a piece of yours too
    (Maynard, 12-13: they stood still till then).
    
    Each sort of thing that decays registers how (see handle): items (Items.js) and
    fixtures (Fixtures.js) do. Solids, floors or creatures could, the same way. */
(pkg => {
    'use strict';
    
    const {isObj, isIntOfAtLeast, rollBetween, check:{optString}} = pkg,
        
        // The sorts of thing that decay (see handle)
        handlers = [],
        handlerOf = thing => handlers.find(h => h.is(thing)),
        
        // The places a thing can be in (see insideOf), and those that may name what (an
        // item's category or kind, a fixture's type or kind) after a dot.
        PLACES = ['hex', 'piece', 'item', 'fixture'],
        NAMED_PLACES = ['item', 'fixture'],
        
        /*  A list of places as the data has it, made usable: [{sort, id}] (id null for any
            of the sort); null if not given; undefined if it doesn't make sense. */
        parsePlaces = v => {
            let places;
            if (v === undefined) {
                places = null;
            } else if (Array.isArray(v) && v.every(p => typeof p === 'string')) {
                places = v.map(p => {
                    const dot = p.indexOf('.'),
                        sort = dot < 0 ? p : p.slice(0, dot),
                        id = dot < 0 ? null : p.slice(dot + 1);
                    return PLACES.includes(sort) && (id === null || (NAMED_PLACES.includes(sort) && id)) ?
                        {sort, id} : null;
                });
                if (places.includes(null)) places = undefined;
            }
            return places;
        },
        
        // Whether place ({sort, ids}: see placeOf) is one of places ([{sort, id}])
        isAmong = (place, places) => places.some(p =>
            p.sort === place.sort && (p.id === null || place.ids.includes(p.id))
        ),
        
        /*  A kind's decay as the data has it, made usable: {min, max, into, share,
            contentsPreserved, insideOf, notInsideOf} (into null for none); null if there's
            none; undefined if it doesn't make sense. */
        parseDecay = v => {
            let decay;
            if (v === undefined) {
                decay = null;
            } else if (isObj(v)) {
                const by = v.byCountdown,
                    [min, max] = Array.isArray(by) ? by : [by, by];
                const insideOf = parsePlaces(v.insideOf), notInsideOf = parsePlaces(v.notInsideOf);
                if (
                    (!Array.isArray(by) || by.length === 2) && isIntOfAtLeast(min, 1) && isIntOfAtLeast(max, min) &&
                    (v.into === undefined || optString(v.into)) &&
                    (v.share === undefined || (Number.isFinite(v.share) && v.share >= 0)) &&
                    (v.contentsPreserved === undefined || typeof v.contentsPreserved === 'boolean') &&
                    insideOf !== undefined && notInsideOf !== undefined
                ) {
                    decay = {
                        min, max, into:v.into || null, share:v.share ?? 1, contentsPreserved:v.contentsPreserved ?? true,
                        insideOf, notInsideOf
                    };
                }
            }
            return decay;
        };
    
    // (Decaying, on the schedule: see Schedule.js; each sort of thing's own handler, see
    // handle, says where it is and how it decays)
    pkg.Schedule.handle('decay', {
        due:thing => thing.decayAt ?? null,
        where:function(thing) {return handlerOf(thing)?.where.call(this, thing) ?? null;},
        fire:function(thing) {
            const h = handlerOf(thing);
            delete thing.decayAt;
            const decay = h.decayOf.call(this, thing);
            if (decay) h.decay.call(this, thing, decay);
        },
        each:function(fn) {
            for (const h of handlers) h.each.call(this, thing => {if (thing.decayAt != null) fn(thing);});
        }
    });
    
    pkg.Decayable = new JS.Module('Decayable', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            parseDecay,
            PLACES,
            
            /*  Registers a sort of thing that decays, h: is(thing) (whether it's one), and,
                each called on the game, decayOf(thing) (its kind's decay: see parseDecay;
                null for none), each(fn) (calls fn with every one in the game), where(thing)
                (where it is, {x, y}: itself, or what holds it at the top; or null if it's no
                longer in the game) and decay(thing, decay) (it decays). */
            handle: h => {handlers.push(h);}
        },
        
        /*  A new thing starts to decay, if its kind does: its decayAt is rolled (Math.random:
            no need for the seed to say). With container (what holds it, if that's known
            yet), only if it can decay there (see decayIn). */
        startDecay: function(thing, container) {
            const decay = handlerOf(thing)?.decayOf.call(this, thing);
            if (decay) {
                this.setDecayAt(thing, this.turn + rollBetween(decay.min, decay.max));
                if (container) this.decayIn(thing, container);
            }
        },
        
        /*  Thing to decays when thing from does (a part of a stack taken from it), if it
            does; paused, if from's is. */
        keepDecay: function(from, to) {
            if (from.decayAt != null) {
                this.setDecayAt(to, from.decayAt);
            } else if (from.decayLeft != null) {
                to.decayLeft = from.decayLeft;
            }
        },
        
        /*  Where container is, as a place a thing can be in (see insideOf): {sort, ids}
            (the ids it goes by after a dot): a piece's inventory, an item (its category,
            if it has one, and kind), a fixture (its type and kind), or else a cell's
            ground ("hex"). */
        placeOf: function(container) {
            let place;
            if (container.owner !== undefined) {
                place = {sort:'piece', ids:[]};
            } else if (container.kind !== undefined) {
                const kind = this.itemKind(container);
                place = {sort:'item', ids:kind.category ? [kind.category, container.kind] : [container.kind]};
            } else if (container.subtype !== undefined) {
                place = {sort:'fixture', ids:[container.type, container.subtype]};
            } else {
                place = {sort:'hex', ids:[]};
            }
            return place;
        },
        
        /*  Whether a thing whose kind's decay is decay can decay in container (see
            insideOf): what becomes something that lies on the ground (a loose material or
            a fluid: dust, dirt) only on the ground, in a bag staying as it is (Maynard,
            12-13), or a fluid, in what holds fluids (12-22: ice in a flask). */
        decaysIn: function(decay, container) {
            const place = this.placeOf(container);
            const into = decay.into ? pkg.items.get(decay.into) : null;
            if (into?.fluid && place.sort !== 'hex' && (into.loose || !(place.sort === 'item' && this.itemKind(container).inventory?.fluids))) return false;
            return (!decay.insideOf || isAmong(place, decay.insideOf)) &&
                !(decay.notInsideOf && isAmong(place, decay.notInsideOf));
        },
        
        /*  Thing is now in container: its countdown pauses, if it can't decay there (its
            turns left kept as decayLeft), or goes on (from where it paused), if it can. */
        decayIn: function(thing, container) {
            const decay = handlerOf(thing)?.decayOf.call(this, thing);
            if (decay && (thing.decayAt != null || thing.decayLeft != null)) {
                const can = this.decaysIn(decay, container);
                if (can && thing.decayLeft != null) {
                    this.setDecayAt(thing, this.turn + thing.decayLeft);
                } else if (!can && thing.decayAt != null) {
                    thing.decayLeft = this.decayTurnsLeft(thing);
                    delete thing.decayAt; // (its entry in decaying is passed over: see tickDecay)
                }
            } else if (decay && this.decaysIn(decay, container)) {
                // (From a game saved before its kind did: from now)
                this.setDecayAt(thing, this.turn + rollBetween(decay.min, decay.max));
            }
        },
        
        /*  Thing decays at turn at (or next turn, if that's gone by: see Schedule.js). */
        setDecayAt: function(thing, at) {
            thing.decayAt = at;
            delete thing.decayLeft;
            this.schedule('decay', thing);
        },
        
        /*  How many turns until thing decays (at least 1; paused, those it has left), or
            null if it won't. */
        decayTurnsLeft: function(thing) {
            return thing.decayAt != null ? Math.max(1, thing.decayAt - this.turn) : thing.decayLeft ?? null;
        },
        
        /*  Stack a (which b has joined) decays when the sooner of the two would. */
        soonerDecay: function(a, b) {
            if (this.decayTurnsLeft(b) < this.decayTurnsLeft(a)) this.keepDecay(b, a);
        },
        
        /*  Whether a and b could be one stack, as far as decay goes: neither decays, or the
            one with longer to go has no more than the decayStackFactor rule times as long
            as the other (2: 10 turns and 20 stack, not 10 and 21), paused or not (in the same
            holder, they're the same). The stack decays when the sooner would (see
            soonerDecay). */
        decayStacks: function(a, b) {
            const left = [this.decayTurnsLeft(a), this.decayTurnsLeft(b)];
            return left.includes(null) ? left[0] === left[1] :
                Math.max(...left) <= Math.min(...left) * this.gameMap.rules.decayStackFactor;
        }
    });
})(hc);
