/*  Your followers' auto-pilot (Maynard, 12-25; a module included in Game): each piece of
    yours has an order (piece.order, one of ORDERS, saved with it), shown and changed by its
    name in the info panel (Maynard, 12-29: see InfoPanel.js, OrderBtn), as Following,
    Aggressive, Defensive or Manual:
        follow   it comes along after its leader (see Follow.js), and does nothing else
        fight    that too, and with an enemy about that's noticed you, it fights by itself
        defend   it comes along, and with such an enemy about, keeps out of harm by itself, and
                 sees to its own wounds (Maynard, 12-29)
        off      it does nothing by itself: it's all yours to do
    A piece with none does what orderOf says: one with a leader follows, and one without
    does nothing. One with an order and no leader goes with your core. Your core itself never
    does anything by itself; its button gives all the others an order at once, in place of
    their own (Game.partyOrder, saved; null: each has its own: Maynard, 12-29), till it's set
    back, or one of them's given one of its own (then the rest keep it as theirs).
    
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
    One that keeps out of harm does it then too. For each action, it
        stands up, if it's lying prone;
        steps to where the enemies could do it less (see dangerAt), if there's such a cell, no
            further from its leader than one that fights goes;
        sees to its wounds (see mend), if no enemy can strike it where it is;
        attacks, as one that fights does, but only if no enemy can strike it where it is (it
            shoots, throws, or reaches: Maynard, 12-29), or it's been attacked since your last
            turn (piece.attackedOn, the turn), hit or not;
        sees to its wounds anyway;
        or else goes back toward its leader, where that's no more dangerous.
    With no enemy about, it sees to its wounds as each turn ends.
    
    Either keeps off what would hurt it, as anything going somewhere by itself does (see
    Navigation.js), and never jumps.
    
    One that's doing things by itself doesn't keep your turn from ending by itself (see
    Game.keepsTurn). */
(pkg => {
    'use strict';
    
    const ORDERS = pkg.ORDERS = ['follow', 'fight', 'defend', 'off'], // (as they're listed)
        BY_ITSELF = ['fight', 'defend'], // those that do things as your turn ends
        LEASH = 3,        // how far from its leader (hexes) one that fights goes, at least
        ROUND = 20,       // how long a way round (steps) it takes to one, at most
        BACK_OFF = 0.25,  // the share of its max HP, under which it backs off
        KILL_WORTH = 1.5, // how much more a blow that would kill is worth
        SHOT_AT = 0.6,    // how bad being where an enemy could shoot it is, of where one could strike it
        NEAR = [0.4, 0.2, 0.1], // ...and being so many hexes past where one could, which it could come up to
        MEND = 0.75,      // the share of its max HP, under which it sees to its wounds
        DRINK = 0.5,      // ...and under which it has something that heals, in a fight
        SURE = 40,        // how likely its First Aid has to be to go well, for it to try (%)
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
            return !this.takesOrders(p) ? 'off' : this.partyOrder ??
                (ORDERS.includes(p.order) ? p.order : p.parentId ? 'follow' : 'off');
        },
        
        /*  Whether piece p can have an order: it's yours, with somebody to go with, and not your
            core. */
        takesOrders: function(p) {return !!this.guideOf(p) && p.id !== this.playerCoreId;},
        
        /*  Your piece p's order is to be order. It takes no points. One that's to come along
            starts to. With one for them all (see above), the rest keep that as their own.
            Returns whether it is. */
        setOrder: function(p, order) {
            if (this.over || !this.takesOrders(p) || !ORDERS.includes(order)) return false;
            if (this.partyOrder) {
                for (const q of this.allPiecesOf('player')) if (this.takesOrders(q)) q.order = this.partyOrder;
                this.partyOrder = null;
            }
            p.order = order;
            this._setOff([p]);
            return true;
        },
        
        /*  All your pieces that can have one are to have order, or each its own (null). Returns
            whether they are. */
        setPartyOrder: function(order) {
            if (this.over || !(order === null || ORDERS.includes(order))) return false;
            this.partyOrder = order;
            this._setOff(this.allPiecesOf('player').filter(p => this.takesOrders(p)));
            return true;
        },
        
        /** @private Those of list that are to come along, by their orders, start to; the rest
            don't. */
        _setOff: function(list) {
            for (const p of list) if (this.orderOf(p) === 'off') delete p.trailing; else p.trailing = true;
        },
        
        /*  Whether piece p of yours is seeing to itself now, so it isn't waiting for you: one
            that fights, or one that follows with no enemy in sight; but not the one that's
            selected. */
        seesToItself: function(p) {
            const order = this.orderOf(p);
            return p.id !== this.selectedId && (BY_ITSELF.includes(order) || order === 'follow' && !this.enemyInSight());
        },
        
        /*  Those of yours that fight by themselves do, as your turn ends (see above): the
            nearest to an enemy first, and again while any can do more (one may have made
            room). */
        fightAlone: function() {
            const fighters = this.piecesOf('player').filter(p => p.mapId === this.gameMap.id && BY_ITSELF.includes(this.orderOf(p))),
                left = new Map(fighters.map(p => [p, MOST]));
            if (!fighters.length || this.over) return;
            // (What each does isn't an action of yours: see Game.doAction)
            this.following = true;
            try {
                for (let any = true; any && !this.over;) {
                    any = false;
                    const foes = this.foesOf(), near = p => Math.min(99, ...foes.map(e => this.cellDist(p, e)));
                    for (const p of fighters.filter(q => this.pieces.has(q.id)).sort((a, b) => near(a) - near(b))) {
                        while (!this.over && this.pieces.has(p.id) && left.get(p) > 0) {
                            // (Each one's actions play one after another: see Animation.js)
                            this.track = 'yours:' + p.id;
                            const did = this.orderOf(p) === 'fight' ? this.fightOnce(p) : this.defendOnce(p);
                            this.endAction();
                            if (!did) break;
                            left.set(p, left.get(p) - 1);
                            // (Back to its leader, once it's over)
                            if (this.pieces.has(p.id)) p.trailing = true;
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
        
        /*  The enemies in your sight, near enough to matter, that have noticed your pieces: it
            doesn't start a fight with those that haven't (see Stealth.js). @private */
        foesOf: function() {return this.enemiesNear().filter(e => !this.isUnaware(e));},
        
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
        
        /*  Piece p, keeping out of harm, does the next thing it would (see above), if it has the
            points. Returns whether it did. @private */
        defendOnce: function(p) {
            const foes = this.foesOf();
            if (this.isDown(p)) return false;
            if (!foes.length) return this.mend(p, false);
            if (this.canAct(p) && this.isProne(p) && this.canToggleProne(p)) return this.playerToggleProne(p);
            const strikers = this.strikersOf(foes), now = this.dangerAt(p, p, strikers), open = strikers.some(s => this.cellDist(s.e, p) <= s.reach);
            if (now > 0 && this.canAct(p) && this.getClear(p, strikers, now)) return true;
            if (!open && this.mend(p, true)) return true;
            const a = this.canAct(p) && (!open || this.turn - (p.attackedOn ?? -Infinity) <= 1) ? this.bestAttack(p, foes) : null;
            if (a && this.playerAttack(p, a.x, a.y, a.throwing)) return true;
            if (open && this.mend(p, true)) return true;
            const guide = this.guideOf(p), to = guide && this.canAct(p) && this.bridgedTo(p.mapId, guide.mapId) && this.cellDist(p, guide) > 1 ?
                this.downSlides(() => this.searchRoute(p, (x, y) => x === guide.x && y === guide.y, false, ROUND))?.[0] : null;
            return !!to && this.dangerAt(p, {x:to[0], y:to[1]}, strikers) <= now && this.goTo(p, to);
        },
        
        /*  How each of foes could strike, for dangerAt: [{e, reach (how far, hand to hand), far
            (how far it could shoot, throw or spit; 0 if it can't)}]. @private */
        strikersOf: function(foes) {
            return foes.map(e => ({
                e, reach:this.weaponAttacks(e).melee?.range[1] ?? 1, far:Math.max(0, ...this.enemyKits(e).filter(k => k.src !== null).map(k => k.reach))
            }));
        },
        
        /*  How dangerous it would be for piece p to be at c ({x, y}), by how each of strikers
            (see strikersOf) could get at it there: 1 for each that could strike it from where it
            is, less for one that could shoot it, or come up to it. @private */
        dangerAt: function(p, c, strikers) {
            return strikers.reduce((sum, {e, reach, far}) => {
                const d = this.cellDist(c, e);
                return sum + (d <= reach ? 1 : d <= far && this.lineOfFire(e, {...p, x:c.x, y:c.y}) ? SHOT_AT : NEAR[d - reach - 1] ?? 0);
            }, 0);
        },
        
        /*  Piece p steps to the next cell that's the least dangerous (see dangerAt), if it's less
            so than where it is (now), near enough to its leader (see closeIn) and wouldn't hurt
            it; of those as good, the nearest to its leader. Returns whether it did. @private */
        getClear: function(p, strikers, now) {
            const guide = this.guideOf(p), off = c => guide ? this.cellDist(guide, c) : 0,
                leash = guide ? Math.max(LEASH, this.boonRange(guide)) : 0;
            let best = null;
            for (const m of this.legalMoves(p)) {
                if (m.attack || off(m) > leash && off(m) >= off(p) || !this.canStep(p, m.dx, m.dy, true, false)) continue;
                const danger = this.dangerAt(p, m, strikers);
                if (danger < now - 1e-9 && (!best || danger < best.danger - 1e-9 || danger < best.danger + 1e-9 && off(m) < off(best.m))) best = {m, danger};
            }
            return !!best && this.goTo(p, [best.m.x, best.m.y]);
        },
        
        /*  Piece p sees to its own wounds, if it's lost enough (see MEND) and has the means, and
            the points: it rallies; or treats its worst wound with what it carries, unless its
            First Aid's too likely to go wrong; or, in a fight and badly hurt (see DRINK), has
            something that heals, whatever heals it most. Returns whether it did. @private */
        mend: function(p, fighting) {
            const share = this.hpOf(p) / this.baseMaxHpOf(p);
            if (share >= MEND) return false;
            if (this.canRally(p)) return this.playerRally(p);
            const treats = this.treatKinds(p).flatMap(kind => this.treatable(p, kind, p).map(w => ({kind, w})))
                .filter(({kind, w}) => this.canTreat(p, p, kind, w.id) && (this.bindShare(p) !== null || this.treatOdds(p, w).chance >= SURE))
                .reduce((a, b) => !a || b.w.amount > a.w.amount ? b : a, null);
            if (treats) return this.playerTreat(p, p, treats.kind, treats.w.id);
            const dose = fighting && share < DRINK ? this.healingDose(p) : null;
            return !!dose && this.playerConsume(p, dose.id);
        },
        
        /*  What piece p carries that would heal it most, eaten or drunk, doing it no harm: the
            item (a flask, for what's in it), or null. @private */
        healingDose: function(p) {
            let best = null;
            this.eachItem(p, (it, holder) => {
                const liquid = this.isLiquid(it), kind = this.consumedAs(it), id = liquid ? holder.id : it.id;
                if (!this.isConsumable(kind) || !this.isHealing(kind) || !this.isPlainFare(p, kind, Math.min(this.doseOf(it), it.count)) || this.consumeProblem(p, id)) return;
                const {heals} = this.consumeEffects(p, kind, Math.min(this.doseOf(it), it.count)),
                    most = Math.max(0, ...(pkg.isObj(heals) ? Object.values(heals) : [heals]).map(v => pkg.Damage.amountOf(v).max));
                if (most > (best?.most ?? 0)) best = {id, most};
            });
            return best;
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
            return off(p) > (at.size ? leash : 1) && this.goTo(p, this.downSlides(() => this.searchRoute(p, (x, y) => x === guide.x && y === guide.y, false, ROUND))?.[0]);
        }
    });
})(hc);
