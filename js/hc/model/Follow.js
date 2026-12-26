/*  Your pieces that have a leader (the piece they're linked to) come along after it by
    themselves, a step at a time (Maynard, 12-25; a module included in Game), so you needn't
    walk each of them round a map. After each of your actions, and as your turn ends, each
    that's more than FOLLOW_NEAR from its leader, and has the points, takes a step on its
    way there, for those points, as if you had moved it: the one next below your piece, then
    the one below that, each where the last has made room. Lying prone, it stands up.
    
    Not while an enemy (or a creature generator) is in sight: then each is yours to move.
    
    It comes only once its leader has gone somewhere, and only till it's caught up
    (piece.trailing, saved with it), or till you have it do something: where you move it
    yourself, it stays till its leader next moves.
    
    Its way is a route over what you've seen, off what would hurt it, jumping where there's
    no walking (see Navigation.walkOrJump); a step onto a piece of yours waits for that to
    move. With no way (its leader through a teleporter, say), it stays where it is. */
(pkg => {
    'use strict';
    
    const FOLLOW_NEAR = 1; // how near its leader (hexes) is near enough
    
    pkg.Follow = new JS.Module('Follow', {
        /*  Piece p of yours has gone somewhere: those it leads come along after it (see
            above). */
        leads: function(p) {
            if (p.owner === 'player') for (const q of this.children(p)) q.trailing = true;
        },
        
        /*  Whether piece p of yours is behind: its leader, on its map, has gone further off
            than FOLLOW_NEAR, and it could come (it's not overloaded, asleep or resting). */
        isBehind: function(p) {
            const leader = p.owner === 'player' && p.trailing ? this.parent(p) : null;
            return !!leader && leader.mapId === p.mapId && this.cellDist(p, leader) > FOLLOW_NEAR &&
                !this.isOverloaded(p) && !this.isDown(p);
        },
        
        /*  The next cell on piece p's way to its leader, [x, y], or null if it has none. */
        followStep: function(p) {
            const {x, y} = this.parent(p);
            return this.walkOrJump(p, (gx, gy) => gx === x && gy === y, false)?.[0] ?? null;
        },
        
        /*  Your pieces that are behind come along, each a step (see above): those next below
            a leader first, then those below them. Returns whether any did. */
        followLeaders: function() {
            if (this.following || this.over || !this.piecesOf('player').some(p => this.isBehind(p)) || this.enemyInSight()) return false;
            let came = false;
            // (What each does isn't an action of yours: see Game.doAction)
            this.following = true;
            const list = this.piecesOf('player').filter(p => !this.parent(p));
            for (let i = 0; i < list.length && !this.over; i++) {
                const leader = list[i],
                    led = this.children(leader).sort((a, b) => this.cellDist(a, leader) - this.cellDist(b, leader));
                for (const p of led) if (this.isBehind(p) && this.canMove(p)) came = this.follow(p) || came;
                list.push(...led.filter(p => this.pieces.has(p.id)));
            }
            this.following = false;
            return came;
        },
        
        /*  Piece p, behind its leader and with an action's points, stands up, or takes the
            next step on its way to it, if it can. Returns whether it did. @private */
        follow: function(p) {
            if (this.isProne(p)) return this.canToggleProne(p) && this.playerToggleProne(p);
            const to = this.followStep(p);
            if (!to || this.pieceAt(...to)) return false;
            const done = this.adjacent(p, {x:to[0], y:to[1]}) ? this.playerAct(p, ...to) : this.playerJump(p, ...to),
                leader = this.parent(p);
            if (!leader || leader.mapId === p.mapId && this.cellDist(p, leader) <= FOLLOW_NEAR) delete p.trailing;
            return done;
        }
    });
})(hc);
