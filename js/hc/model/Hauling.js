/*  Pushing and pulling fixtures (a module included in Game; Maynard, 12-31: "push/pull for
    fixtures. It should be a strength check against the weight of the fixture plus the weight of
    its contents"). What's loose (its kind's loose: a chest, a table; see FixtureKinds.js) can be
    moved a hex at a time by a piece of yours standing next to it, for an action.
    
    Pushed, it goes to one of the three hexes on its far side, and the piece steps after it, onto
    where it was, if it can safely (if not, on to a slide, say, it stays where it is). Pulled, the
    piece steps back, onto one of the three hexes behind it, and brings it onto where it was. It
    has to be able to stand, and the two no further apart in height than a step.
    
    It goes onto open ground with nobody and no other fixture there, no more than the piece's own
    step up, but any way down; pushed into a hole, it's gone, with what's in it. Not through a
    level bridge. What's hidden where it's going is found by it, and stops it.
    
    The haulChance rule's the chance (%), a roll of a d100 against it: of the piece's stats,
    weight (kg: the fixture's own, its kind's, and all that's in it), up (m, how far up it's
    going), slip (how slick it is there: see Prone.slipAt) and pull (1, or 0 pushing: pulling's
    harder). Failing it costs the action, and
    nothing moves. */
(pkg => {
    'use strict';
    
    const {hex:{dirs:DIRS}, clamp, rollD100} = pkg,
        {I18N:{get:i18n}} = myt,
        EPS = 1e-6;
    
    pkg.Hauling = new JS.Module('Hauling', {
        /*  How much fixture f weighs, in grams: its kind's weight, and all that's in it. */
        fixtureWeight: function(f) {
            return this.fixtureType(f).weight + (f.inventory?.items ?? []).reduce((n, it) => n + this.itemWeight(it), 0);
        },
        
        /*  The fixtures piece p (yours) could push or pull one way or another (see above): those
            you know of, next to it. */
        haulables: function(p) {
            if (!this.canAct(p) || this.isProne(p) || this.isPinned(p) || this.isOverloaded(p)) return [];
            return this.neighbors(p.x, p.y).map(([x, y]) => this.world.fixtures.get(this.key(x, y)))
                .filter(f => f && this.haulTargets(p, f).length > 0);
        },
        canHaul: function(p) {return this.haulables(p).length > 0;},
        
        /*  Where piece p could push or pull fixture f, next to it: [{x, y (the cell to choose: where
            it's pushed to, or where p backs onto), how ('push' or 'pull'), to ({x, y}, where f goes),
            hole (whether that's one)}]. */
        haulTargets: function(p, f) {
            if (!this.fixtureType(f).loose || f.revealedAt == null || !this.adjacent(p, f) ||
                Math.abs(this.riseOf(p.x, p.y, f.x, f.y)) > this.stepHeightOf(p) + EPS) return [];
            const out = [];
            for (const [x, y] of this.neighbors(f.x, f.y)) {
                if (x === p.x && y === p.y || this.adjacent(p, {x, y}) || !this._haulFits(p, f, x, y)) continue;
                out.push({x, y, how:'push', to:{x, y}, hole:this.isHole(x, y)});
            }
            if (this._haulFits(p, f, p.x, p.y)) {
                DIRS.forEach(([dx, dy]) => {
                    const [x, y] = this.step(p.x, p.y, dx, dy);
                    if (x === f.x && y === f.y || this.adjacent(f, {x, y}) || !this._haulSteps(p, x, y)) return;
                    out.push({x, y, how:'pull', to:{x:p.x, y:p.y}, hole:false});
                });
            }
            return out;
        },
        
        /** @private Whether piece p can have fixture f go to (x, y), next to it (see above), as far
            as you know. */
        _haulFits: function(p, f, x, y) {
            if (this.mapAt(x, y) !== this.mapAt(f.x, f.y)) return false;
            const q = this.knownAt(x, y, p), there = this.world.fixtures.get(this.key(x, y));
            if (q && q !== p || there && there.revealedAt != null) return false;
            return this.isHole(x, y) || this.isOpen(x, y) && this.riseOf(f.x, f.y, x, y) <= this.stepHeightOf(p) + EPS &&
                this.headroomAt(x, y) >= this.fixtureHeight(f) - EPS;
        },
        
        /** @private Whether piece p can step onto (x, y), next to it, hauling: no climb, nor where
            it'd be hurt or slid off. */
        _haulSteps: function(p, x, y) {
            const [dx, dy] = DIRS[this.neighbors(p.x, p.y).findIndex(([nx, ny]) => nx === x && ny === y)] ?? [];
            return dx !== undefined && !this.slideSpeed(x, y, p) && this.canStep(p, dx, dy, true, false);
        },
        
        /*  How likely (%, whole) piece p is to move fixture f as target says (one of haulTargets':
            see above). */
        haulChance: function(p, f, {how, to:{x, y}}) {
            const hole = this.isHole(x, y),
                v = this.rule('haulChance', {
                    ...this.statVars(p), weight:this.fixtureWeight(f) / 1000,
                    up:hole ? 0 : Math.max(0, this.riseOf(f.x, f.y, x, y)), slip:hole ? 0 : this.slipAt(x, y), pull:+(how === 'pull')
                });
            return clamp(Math.floor(v + EPS) || 0, 0, 100);
        },
        
        /*  Piece p of yours pushes or pulls fixture f, choosing (x, y) (see haulTargets), for an
            action. Returns whether it tried. */
        playerHaul: function(p, f, x, y) {
            const target = f && this.haulables(p).includes(f) ? this.haulTargets(p, f).find(t => t.x === x && t.y === y) : null;
            return this.doAction(p, !!target, null, () => {
                const {how, to, hole} = target, what = this.fixtureType(f).name, from = {x:f.x, y:f.y},
                    chance = this.haulChance(p, f, target), roll = rollD100(() => this.combatRoll()), success = roll <= chance,
                    // (Something hidden there, or somebody: it goes no further)
                    hidden = this.world.fixtures.get(this.key(to.x, to.y)), lurks = this.pieceAt(to.x, to.y),
                    stopped = success && (this.strikeSecret(to.x, to.y, p) || !!hidden || !!lurks && lurks !== p);
                this.logCombat({kind:'haul', a:this.whoOf(p), what, how, success:success && !stopped, roll, chance});
                if (stopped && hidden) this.uncover(hidden, p);
                if (stopped && lurks) this.spot(lurks);
                if (!success || stopped) {
                    this.fx(from.x, from.y, i18n('fx-haul-stuck'), '--miss', {});
                    return;
                }
                if (how === 'pull') {
                    this._haulStep(p, x, y);
                    if (!this.pieceAt(to.x, to.y)) this.moveFixture(f, to.x, to.y);
                } else if (hole) {
                    this.loseFixture(f, to.x, to.y);
                } else {
                    this.moveFixture(f, to.x, to.y);
                    if (this._haulSteps(p, from.x, from.y)) this._haulStep(p, from.x, from.y);
                }
            });
        },
        
        /** @private Piece p steps onto (x, y), as any step: see Game.act. */
        _haulStep: function(p, x, y) {
            const moves = [[p.id, x, y]], prone = this.proneOf(moves);
            this.applyMoves(p, moves);
            this.stepped(moves, prone);
        }
    });
})(hc);
