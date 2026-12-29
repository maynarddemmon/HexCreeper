/*  People (Maynard, 12-26; a module included in Game): pieces that are neither yours nor
    enemies (their owner's PERSON), standing about, to talk to: the adventurers for hire in the
    town's tavern (see Recruits.js), and who keeps a shop there (see Keepers.js).
    
    Nobody fights them, and nothing happens to them, for now: they aren't among a map's
    mapPieces, which is what hazards, winds, needs, effects and the like go by, nor harmed in
    any other way (see Game.damage, Harms.dealHarm); a blow, a shot and the enemies pass them
    over, and a step into one talks to it. They're in the way, as any piece is. */
(pkg => {
    'use strict';
    
    const PERSON = 'person';
    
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
            return q;
        },
        
        /*  The person at (x, y), if piece p of yours is next to it and can reach it, to talk;
            or null. */
        personAt: function(p, x, y) {
            const q = p?.owner === 'player' && !this.over && this.adjacent(p, {x, y}) && this.inReach(p, x, y) ? this.pieceAt(x, y) : null;
            return this.isPerson(q) ? q : null;
        }
    });
})(hc);
