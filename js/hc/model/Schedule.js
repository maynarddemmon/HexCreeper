/*  The schedule (a module included in Game): what's due to happen on a turn to come, so
    that each turn looks only at what's due then, not at everything that might be
    (Maynard, 12-13). Nothing counts down: a thing keeps the turn it's due (its own field,
    saved with it: an item's decayAt, a fixture's regrowAt or restockAt), and the game keeps,
    by turn, what's due then (agenda: turn -> kind -> Set of things), which isn't saved: it's
    made again from the things themselves when a game is loaded (rebuildSchedule).
    
    Each kind of event registers how it works (see handle): resolve(thing), if given, the
    thing as it is in the game now (a fixture: the one on its cell, which may be a copy of
    the one scheduled, or null), which the rest are given; due(thing), the turn it's due
    (null for none); where(thing), where it is ({x, y}: itself, or what holds it at the top;
    null once it's no longer in the game); fire(thing), it happens (in the map it's in: see
    Game.withMap), which may schedule it again; and each(fn), every thing of its kind in the
    game, for rebuildSchedule. A thing is put on the agenda for the turn it's due (see
    schedule), or the next, if that's gone by; what's due is checked again as it comes up,
    so a thing whose turn has changed since (it was put off, or paused: see Decayable.js),
    or that's gone, is passed over, and nothing has to be taken off.
    
    Every map in play keeps time, the ones without a piece of yours too (Maynard, 12-13):
    what's due there happens on its turn. (Water running, enemies, and status effects only
    go on in the maps with a piece of yours: see Game.endPlayerTurn.) */
(pkg => {
    'use strict';
    
    const handlers = new Map(); // kind -> its handler (see handle)
    
    pkg.Schedule = new JS.Module('Schedule', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            /*  Registers how events of kind (a name: 'decay', 'regrow'...) work: h,
                {resolve, due, where, fire, each}, each called on the game (see above). */
            handle: (kind, h) => {handlers.set(kind, h);}
        },
        
        /*  Thing's kind event is put on the agenda for the turn it's due (see handle), or
            the next, if that's gone by; nothing, if it isn't due. */
        schedule: function(kind, thing) {
            const at = handlers.get(kind)?.due.call(this, thing);
            if (at == null) return;
            const turn = Math.max(at, this.turn + 1),
                agenda = this.agenda ??= new Map();
            let due = agenda.get(turn);
            if (!due) agenda.set(turn, due = new Map());
            if (!due.has(kind)) due.set(kind, new Set());
            due.get(kind).add(thing);
        },
        
        /*  What's on the agenda for turn, of kind: a Set (empty if nothing is). */
        dueThen: function(turn, kind) {return this.agenda?.get(turn)?.get(kind) ?? new Set();},
        
        /*  What's due happens: each turn since the last this was called for, up to this one
            (one at a time, as the turn goes up; more, if the turn's been moved on: by a
            test, say). A thing whose turn is still to come, or that's gone, is passed over
            (see above). */
        tickSchedule: function() {
            const agenda = this.agenda ??= new Map();
            for (let t = (this.ticked ?? this.turn - 1) + 1; t <= this.turn && !this.over; t++) {
                const due = agenda.get(t);
                if (!due) continue;
                agenda.delete(t);
                for (const [kind, things] of due) {
                    const h = handlers.get(kind);
                    for (const was of things) {
                        const thing = h.resolve ? h.resolve.call(this, was) : was;
                        if (!thing) continue;
                        const at = h.due.call(this, thing),
                            here = at != null && at <= this.turn ? h.where.call(this, thing) : null,
                            m = here && (this.mapAt?.(here.x, here.y) ?? this.gameMap);
                        if (m) this.withMap(m, () => h.fire.call(this, thing));
                        if (this.over) return;
                    }
                }
            }
            this.ticked = this.turn;
        },
        
        /*  Makes the agenda again, from the things (after a game is loaded). */
        rebuildSchedule: function() {
            this.agenda = new Map();
            this.ticked = this.turn;
            for (const [kind, h] of handlers) h.each.call(this, thing => this.schedule(kind, thing));
        }
    });
})(hc);
