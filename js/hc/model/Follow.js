/*  Your pieces that go with another (their leader, the piece they're linked to: see
    AutoFight.js, whose orders say whether they do) come along after it by themselves, a step
    at a time (Maynard, 12-25; a module included in Game), so you needn't walk each of them
    round a map. After each of your actions, and as your turn ends, each that's more than
    FOLLOW_NEAR from its leader, and has the points, takes a step on its way there, for those
    points, as if you had moved it: the one next below your piece, then the one below that,
    each where the last has made room. Lying prone, it stands up.
    
    Not while an enemy (or a creature generator) is in sight: then each is yours to move. One
    that fights or defends itself (see AutoFight.js) still comes while none that's in sight has
    noticed you (Maynard, 12-29).
    
    It comes only once its leader has gone somewhere, and only till it's caught up
    (piece.trailing, saved with it), or till you have it do something: where you move it
    yourself, it stays till its leader next moves.
    
    Its way is a route over what you've seen, off what would hurt it, jumping where there's
    no walking (see Navigation.walkOrJump), through level bridges, to other maps too
    (Maynard, 12-26: it stopped at them); a step onto a piece of yours waits for that to
    move. With no way (its leader through a teleporter, say), it stays where it is. */
(pkg => {
    'use strict';
    
    const FOLLOW_NEAR = 1; // how near its leader (hexes) is near enough
    
    pkg.Follow = new JS.Module('Follow', {
        /*  A new piece of yours at (x, y), which leader leads, made as who says (see
            makeFollower), at its leader's level if who doesn't. Returns it. */
        addFollower: function(leader, x, y, who) {
            const p = this.addPiece('core', 'player', x, y, leader.id);
            this.makeFollower(p, {level:leader.level, ...who});
            this.recomputeRanks();
            return p;
        },
        
        /*  Makes piece p (yours) a character: {species, backgrounds (a list of ids, for its
            picks: see Characters.characterBackgrounds), level, name (or its species' and a
            number)}, carrying what they give it. It favors what it fights with, and its stat
            points are spent (see Characters.raiseLevel). */
        makeFollower: function(p, {species, backgrounds = [], level = 1, name}) {
            const ch = {species, backgrounds},
                ids = this.characterBackgrounds(ch).map(b => b.id);
            this.makeCharacter(p, {
                ...ch, name:name ?? pkg.species.get(species).name + ' ' + this.pieces.size, description:'',
                stats:this.baselineStats(species, ids)
            });
            const held = this.equippedIn(p, 'weapon');
            this.favorSkill(p, (held && this.itemSkill(held)) ?? this.attackSkill(p, null));
            this.noteFavorBase(p);
            const {available, spent} = p.statPoints;
            p.statPoints = {available:0, spent:spent + available};
            this.raiseLevel(p, level - p.level, available);
            // (Its trait points are for you to spend: see TraitPoints.js)
            p.pointsSeen = {...p.pointsSeen, traits:false};
        },
        
        /*  Those of yours that go with piece p, by their orders (see AutoFight.js): those it
            leads, and with your core, those with no leader too. */
        goingWith: function(p) {
            return this.allPiecesOf('player').filter(q => this.guideOf(q) === p && this.orderOf(q) !== 'off');
        },
        
        /*  Piece p of yours has gone somewhere: those that go with it come along after it (see
            above). */
        leads: function(p) {
            if (p.owner === 'player') for (const q of this.goingWith(p)) q.trailing = true;
        },
        
        /*  Whether piece p of yours is behind: its leader, on its map or one that level bridges
            lead to from it, has gone further off than FOLLOW_NEAR, and it could come (it's not
            overloaded, asleep or resting). */
        isBehind: function(p) {
            const leader = p.owner === 'player' && p.trailing && this.orderOf(p) !== 'off' ? this.guideOf(p) : null;
            return !!leader && this.cellDist(p, leader) > FOLLOW_NEAR && this.bridgedTo(p.mapId, leader.mapId) &&
                !this.isOverloaded(p) && !this.isDown(p);
        },
        
        /*  Whether what's in sight keeps piece p, that goes with another, from coming along (see
            above). */
        isHeldUp: function(p) {return this.orderOf(p) === 'follow' ? this.enemyInSight() : this.foesOf().length > 0;},
        
        /*  Whether level bridges lead from the map with id from to the one with id to (or it's
            the same), through others or not. */
        bridgedTo: function(from, to) {
            const found = new Set([from]);
            for (const id of found) {
                if (id === to) return true;
                for (const m of this.nearMaps(this.maps.get(id))) if (m) found.add(m.id);
            }
            return false;
        },
        
        /*  The next cell on piece p's way to its leader, [x, y], or null if it has none. */
        followStep: function(p) {
            const {x, y} = this.guideOf(p);
            // (Down a slide too: see Slides.js)
            return this.downSlides(() => this.walkOrJump(p, (gx, gy) => gx === x && gy === y, false))?.[0] ?? null;
        },
        
        /*  Your pieces that are behind come along, each a step (see above): those next below
            a leader first, then those below them. Returns whether any did. */
        followLeaders: function() {
            const all = this.allPiecesOf('player');
            if (this.following || this.over || !all.some(p => this.isBehind(p) && !this.isHeldUp(p))) return false;
            let came = false;
            // (Each in its own map: one that's further behind than the maps next to this one
            // isn't in play here)
            const inOwn = (p, fn) => this.withMap(this.mapOf(p), fn);
            // (What each does isn't an action of yours: see Game.doAction)
            this.following = true;
            try {
                const list = all.filter(p => this.orderOf(p) === 'off' || !this.guideOf(p)), had = new Set(list);
                for (let i = 0; i < list.length && !this.over; i++) {
                    const leader = list[i],
                        led = this.goingWith(leader).filter(p => !had.has(p))
                            .sort((a, b) => this.cellDist(a, leader) - this.cellDist(b, leader));
                    for (const p of led) had.add(p);
                    for (const p of led) if (this.isBehind(p) && this.canMove(p)) came = inOwn(p, () => !this.isHeldUp(p) && this.follow(p)) || came;
                    list.push(...led.filter(p => this.pieces.has(p.id)));
                }
            } finally {
                this.following = false;
            }
            return came;
        },
        
        /*  Piece p, behind its leader and with an action's points, stands up, or takes the
            next step on its way to it, if it can. Returns whether it did. @private */
        follow: function(p) {
            if (this.isProne(p)) return this.canToggleProne(p) && this.playerToggleProne(p);
            const to = this.followStep(p);
            if (!to || this.pieceAt(...to)) return false;
            const done = this.adjacent(p, {x:to[0], y:to[1]}) ? this.playerAct(p, ...to) : this.playerJump(p, ...to),
                leader = this.guideOf(p);
            if (!leader || this.cellDist(p, leader) <= FOLLOW_NEAR) delete p.trailing;
            return done;
        }
    });
})(hc);
