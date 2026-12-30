/*  People (Maynard, 12-26; a module included in Game): pieces that are neither yours nor
    enemies (their owner's PERSON), standing about, to talk to: the adventurers for hire in the
    town's tavern (see Recruits.js), and who keeps a shop there (see Keepers.js).
    
    Some have something of their own to say (see Talks.js), and some walk about (see
    Wander.js).
    
    Nobody fights them, and nothing happens to them, for now: they aren't among a map's
    mapPieces, which is what hazards, winds, needs, effects and the like go by, nor harmed in
    any other way (see Game.damage, Harms.dealHarm); a blow, a shot and the enemies pass them
    over, and a step into one talks to it. They're in the way, as any piece is. */
(pkg => {
    'use strict';
    
    const PERSON = 'person',
        TALK_RANGE = 2; // how near one of yours must be to talk to somebody (Maynard, 12-29), in hexes
    
    pkg.People = new JS.Module('People', {
        /*  Whether p (a piece) is a person. */
        isPerson: p => p?.owner === PERSON,
        
        /*  Whether pieces a and b are on opposite sides, for a fight: a person's on none. */
        isFoe: function(a, b) {
            return !!a && !!b && a.owner !== b.owner && !this.isPerson(a) && !this.isPerson(b);
        },
        
        /*  A new person at (x, y), made as who says (see Follow.makeFollower). Returns it. */
        addPerson: function(x, y, who) {
            const q = this.addPiece('core', PERSON, x, y);
            this.makeFollower(q, who);
            // (Their lanterns off: Maynard, 12-29, "the gathering in the square is much too
            // bright"; see Lamps.js. One who joins you still has it, to turn on)
            for (const it of q.inventory?.items ?? []) if (this.itemKind(it).burns) it.off = true;
            return q;
        },
        
        /*  The person at (x, y), if piece p of yours is near enough to talk: next to them and
            able to reach them, or within TALK_RANGE and seeing them (Maynard, 12-29: "you only
            need to be within 2 hexes"); or null. */
        personAt: function(p, x, y) {
            const q = p?.owner === 'player' && !this.over ? this.pieceAt(x, y) : null;
            return this.isPerson(q) && this.nearToTalk(p, q) ? q : null;
        },
        
        /*  Whether piece p is near enough to piece q to talk (see personAt). */
        nearToTalk: function(p, q) {
            const dist = this.cellDist(p, q);
            return dist === 1 ? this.inReach(p, q.x, q.y) : dist <= TALK_RANGE && this.canSee(p, q);
        }
    });
})(hc);
