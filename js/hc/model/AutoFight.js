/*  Your followers' auto-pilot (Maynard, 12-25; a module included in Game): each piece of
    yours has an order (piece.order, one of ORDERS, saved with it):
        off      it does nothing by itself
        follow   it comes along after its leader (see Follow.js), and does nothing else
        fight    that too, and with an enemy in sight, it fights by itself
    A piece with none does what orderOf says: one with a leader follows, and one without, or
    your core, does nothing. One with an order and no leader goes with your core.
    
    One that fights does it as your turn ends, before the enemies' turn, with whatever points
    it has left: so till then you can have it do something else. For each action, it
        stands up, if it's lying prone;
        backs off, with less than BACK_OFF of its max HP left, if it can get further from the
            enemies, else fights on;
        attacks: of what it can hit, reach, shoot, or throw a weapon at, what it would do the
            most to, for what's left of it;
        goes toward the nearest enemy that's near its leader, while that keeps it within its
            leader's boon range (or LEASH, if that's more) of its leader;
        or else goes back toward its leader.
    It keeps off what would hurt it, as anything going somewhere by itself does (see
    Navigation.js), and never jumps.
    
    One that's doing things by itself doesn't keep your turn from ending by itself (see
    Game.keepsTurn). */
(pkg => {
    'use strict';
    
    const ORDERS = pkg.ORDERS = ['off', 'follow', 'fight'],
        LEASH = 3,        // how far from its leader (hexes) one that fights goes, at least
        ROUND = 20,       // how long a way round (steps) it takes to one, at most
        BACK_OFF = 0.25,  // the share of its max HP, under which it backs off
        KILL_WORTH = 1.5, // how much more a blow that would kill is worth
        MOST = 12;        // actions by one piece in a turn, at most
    
    pkg.AutoFight = new JS.Module('AutoFight', {
        /*  The piece that piece p of yours goes with: its leader, or without one, your core
            (null for your core itself, with none, one that leads your core, and an enemy). */
        guideOf: function(p) {
            if (p?.owner !== 'player') return null;
            const core = this.getPlayerCore();
            return this.parent(p) ?? (!core || this.group(p).includes(core) ? null : core);
        },
        
        /*  Piece p's order (see above), as it's to be taken: 'off' with nobody to go with. */
        orderOf: function(p) {
            return !this.guideOf(p) ? 'off' :
                ORDERS.includes(p.order) ? p.order : p.parentId && p.id !== this.playerCoreId ? 'follow' : 'off';
        },
        
        /*  Your piece p's order is to be order. It takes no points. One that's to come along
            starts to. Returns whether it is. */
        setOrder: function(p, order) {
            if (this.over || !this.guideOf(p) || !ORDERS.includes(order)) return false;
            p.order = order;
            if (order === 'off') delete p.trailing; else p.trailing = true;
            return true;
        },
        
        /*  Whether piece p of yours is seeing to itself now, so it isn't waiting for you: one
            that fights, or one that follows with no enemy in sight; but not the one that's
            selected. */
        seesToItself: function(p) {
            const order = this.orderOf(p);
            return p.id !== this.selectedId && (order === 'fight' || order === 'follow' && !this.enemyInSight());
        },
        
        /*  Those of yours that fight by themselves do, as your turn ends (see above): the
            nearest to an enemy first, and again while any can do more (one may have made
            room). */
        fightAlone: function() {
            const fighters = this.piecesOf('player').filter(p => p.mapId === this.gameMap.id && this.orderOf(p) === 'fight'),
                left = new Map(fighters.map(p => [p, MOST]));
            if (!fighters.length || this.over) return;
            // (What each does isn't an action of yours: see Game.doAction)
            this.following = true;
            try {
                for (let any = true; any && !this.over;) {
                    any = false;
                    const foes = this.foesOf(), near = p => Math.min(...foes.map(e => this.cellDist(p, e)));
                    for (const p of fighters.filter(q => this.pieces.has(q.id)).sort((a, b) => near(a) - near(b))) {
                        while (!this.over && this.pieces.has(p.id) && left.get(p) > 0) {
                            // (Each one's actions play one after another: see Animation.js)
                            this.track = 'yours:' + p.id;
                            const did = this.fightOnce(p);
                            this.endAction();
                            if (!did) break;
                            left.set(p, left.get(p) - 1);
                            any = true;
                        }
                    }
                }
            } finally {
                this.endAction();
                this.track = null;
                this.following = false;
                this.tracksAfter();
            }
        },
        
        /*  The enemies in your sight that have noticed your pieces: it doesn't start a fight
            with those that haven't (see Stealth.js). @private */
        foesOf: function() {return this.enemiesSeen().filter(e => !this.isUnaware(e));},
        
        /*  Piece p does the next thing it would (see above), if it has the points. Returns
            whether it did. @private */
        fightOnce: function(p) {
            const foes = this.foesOf();
            if (!foes.length || !this.canAct(p) || this.isDown(p)) return false;
            if (this.isProne(p) && this.canToggleProne(p)) return this.playerToggleProne(p);
            if (this.hpOf(p) < BACK_OFF * this.baseMaxHpOf(p) && this.backOff(p, foes)) return true;
            const a = this.bestAttack(p, foes);
            return a ? this.playerAttack(p, a.x, a.y, a.throwing) : this.closeIn(p, foes);
        },
        
        /*  The attack piece p would do the most with now, at an enemy (one of foes, if given):
            {x, y, throwing (an item, or null)}, or null if it can do no harm to any. It
            throws only weapons, not the one in its hand, nor what splashes. @private */
        bestAttack: function(p, foes = null) {
            const spare = this.throwables(p).filter(it => !it.equipped && this.itemKind(it).category === 'weapon');
            let best = null;
            for (const throwing of [null, ...spare]) {
                for (const {x, y, target, attack} of this.attackTargets(p, throwing)) {
                    if (target?.owner !== 'enemy' || foes && !foes.includes(target)) continue;
                    const [min, max] = this.damageAgainst(p, target, attack), hp = this.hpOf(target),
                        harm = Math.min(hp, (min + max) / 2),
                        // (A critical may do some when nothing else would)
                        worth = this.hitChance(p, target, {attack}) / 100 * (harm + 0.1) / hp * (harm >= hp ? KILL_WORTH : 1);
                    if (!best || worth > best.worth) best = {x, y, throwing, worth};
                }
            }
            return best;
        },
        
        /*  Piece p steps to [x, y], next to it, if it's empty and it can. @private */
        goTo: function(p, to) {
            return !!to && this.adjacent(p, {x:to[0], y:to[1]}) && !this.pieceAt(...to) &&
                this.canStep(p, ...this.stepTo(p, to), true, false) && this.playerAct(p, ...to);
        },
        
        /*  The step, [dx, dy], from piece p to cell to, next to it. @private */
        stepTo: function(p, [x, y]) {
            const m = this.findMove(p, x, y);
            return m ? [m.dx, m.dy] : [0, 0];
        },
        
        /*  Piece p steps to where the nearest of foes is further off than it is now, if there's
            such a cell that wouldn't hurt it. Returns whether it did. @private */
        backOff: function(p, foes) {
            const near = c => Math.min(...foes.map(e => this.cellDist(c, e))), now = near(p),
                to = this.legalMoves(p).filter(m => !m.attack && near(m) > now && this.canStep(p, m.dx, m.dy, true, false))
                    .reduce((a, b) => !a || near(b) > near(a) ? b : a, null);
            return !!to && this.goTo(p, [to.x, to.y]);
        },
        
        /*  Piece p, with nothing to attack, goes toward the nearest of foes near enough to its
            leader, or back to its leader (see above). Returns whether it did. @private */
        closeIn: function(p, foes) {
            const guide = this.guideOf(p);
            if (!guide || !this.bridgedTo(p.mapId, guide.mapId)) return false;
            const leash = Math.max(LEASH, this.boonRange(guide)),
                off = c => this.cellDist(guide, c),
                at = new Set(foes.filter(e => off(e) <= leash + 1).map(e => this.key(e.x, e.y))),
                // (To a cell next to one: an enemy's own can't be gone through)
                by = at.size ? this.searchRoute(p, (x, y) => !this.pieceAt(x, y) &&
                    this.neighbors(x, y).some(([nx, ny]) => at.has(this.key(nx, ny))), false, ROUND)?.[0] : null;
            if (by && (off({x:by[0], y:by[1]}) <= leash || off({x:by[0], y:by[1]}) < off(p)) && this.goTo(p, by)) return true;
            return off(p) > (at.size ? leash : 1) && this.goTo(p, this.searchRoute(p, (x, y) => x === guide.x && y === guide.y, false, ROUND)?.[0]);
        }
    });
})(hc);
