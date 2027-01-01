/*  Routes for your pieces to go somewhere by themselves, a step a turn (Go to and Explore:
    see App.js; a module included in Game). A route is planned only from what you know:
    cells you haven't seen may be anything, and where you've seen would hurt the piece
    (see Risks.riskAt: by its own resistance, how deep a liquid is on it, its Swimming...)
    is kept off, so it halts rather than take damage (Maynard, 12-12); slipping counts as
    the action points standing up would cost. A shut
    door a step would open (Fixtures.stepOpens) is a way through, an action dearer: the
    step into it opens it. It's planned again before every step, as what you know
    changes.
    
    A route walks if it can. If there's no way on foot over cells you've seen, it may jump
    (Maynard, 12-23: the Obsidian Passages' chasms): over what can't be walked on, a hole
    say, as the piece could (see Movement.jumpCells), never down more than a step, a jump
    counting as JUMP_COST steps (it leaves the piece exhausted), so it would sooner try
    ground it hasn't seen that's no further. A jump is a cell on the route that isn't next
    to the one before.
    
    Explore goes out of its way (see detoursFor), up to the exploreDetour
    rule's steps (8), for what it would pick up (on the ground, more of what it
    auto-collects, gold always, or a corpse it hasn't looked in: see Collect.js, which picks
    it up once it's next to it) and for a heal tile, if it's hurt; Go to doesn't (it's in
    haste). */
(pkg => {
    'use strict';
    
    const {cfg, FIXTURE_HEAL} = pkg,
        UNSEEN_COST = 3, // a step onto a cell you haven't seen counts as this many, so known ways come first
        JUMP_COST = 12,  // a jump counts as this many
        PERSON_COST = 8, // onto one a person's on, going past people (see routeTo), this many: round them, if it isn't further
        SWARM_COST = 2,  // and onto one of yours, which it can swap with, or which moves on, this many
        RADIUS = 120,    // the farthest a route goes, in steps (unseen ones counting as UNSEEN_COST)
        TENTHS = 10;      // routes and fields count in tenths of a step, so dear going (floors' moveCost) can count fractions
    
    pkg.Navigation = new JS.Module('Navigation', {
        // Whether you've seen the cell with key k (always, without fog of war).
        hasSeen: function(k) {return !cfg.VISION.fog || this.gameMap.seenCells.has(k);},
        
        /*  Searches outward from piece p a step at a time (with jumps, by jumps too: see
            _jumpsFor), over the cells it could
            go on: cells you've seen that are open, with no harm tile you know of and no
            piece on them but one of p's side (which it can swap with, or which moves on), and,
            if unseen is true, cells you haven't seen, and if past is, those people are on
            (see routeTo). Returns the
            route to the nearest cell (not p's own) that isGoal(x, y) accepts, as the cells
            after p's, [[x, y], ...], or null if there's none within radius (RADIUS) steps. */
        searchRoute: function(p, isGoal, unseen, radius = RADIUS, jumps = false, past = false) {
            const {key, cell} = pkg.hex.keysNear(p.x, p.y), // (numbers, which cost nothing to make)
                costOf = this._stepCosts(p, unseen, past),
                jumpsFrom = jumps ? this._jumpsFor(p, costOf, key) : null,
                start = key(p.x, p.y),
                cost = new Map([[start, 0]]),
                from = new Map(),
                buckets = [[p.x, p.y]]; // the cells reached, by cost: [x, y, x, y, ...]
            for (let d = 0; d < buckets.length; d++) {
                const cells = buckets[d] ?? [];
                for (let i = 0; i < cells.length; i += 2) {
                    const x = cells[i],
                        y = cells[i + 1],
                        k = key(x, y);
                    // Reached more cheaply since it was put here: skip it.
                    if (cost.get(k) === d) {
                        if (d > 0 && isGoal(x, y)) {
                            const route = [];
                            for (let at = k; at !== start; at = from.get(at)) {
                                route.unshift(cell(at));
                            }
                            return route;
                        }
                        if (d < radius * TENTHS) {
                            const reach = (nx, ny, step) => {
                                const nk = key(nx, ny), next = d + step;
                                if (step && next <= radius * TENTHS && !(cost.get(nk) <= next)) {
                                    cost.set(nk, next);
                                    from.set(nk, k);
                                    (buckets[next] ??= []).push(nx, ny);
                                }
                            };
                            for (const [nx, ny] of this.neighbors(x, y)) reach(nx, ny, costOf(nx, ny, key(nx, ny), x, y, k));
                            for (const [nx, ny] of jumpsFrom?.(x, y) ?? []) reach(nx, ny, JUMP_COST * TENTHS);
                        }
                    }
                }
            }
            return null;
        },
        
        /*  What a step onto each cell costs piece p going somewhere by itself, in tenths, as
            costOf(x, y, nk, fx, fy, fk), nk its key from keysNear(p.x, p.y), from (fx, fy)
            (fk its key; with neither, before any climb), worked out once for each cell
            (and the climb from there, if you've seen both: see Terrain.stepCost; a cell you
            haven't seen may be anything): its moveCost (see Game.moveCostAt, and
            Prone.gripCost: in crampons) for a cell you've seen that's open, that wouldn't hurt
            p (see Risks.riskStepCost: what it would cost in action points added), and no piece
            on it (SWARM_COST times that if one of p's side is, PERSON_COST steps more if a
            person is and past is true), or a door a step would open (a step more, for opening
            it); UNSEEN_COST for one you haven't seen, if unseen is true; 0 for one it can't go
            on. @private */
        _stepCosts: function(p, unseen, past = false) {
            const height = this.heightOf(p),
                grip = this.gripOf(p), sure = this.traitHas(p, 'roughGround'), swims = this.traitHas(p, 'swims'),
                pieceCost = (k, x, y) => {
                    const at = this.gameMap.board.get(k),
                        // (Not one you don't know of: see Stealth.js, lurking)
                        id = at !== undefined && p.owner === 'player' && this.isLurking(this.pieces.get(at)) ? undefined : at,
                        step = Math.max(1, Math.round(TENTHS * this.moveCostAt(x, y, height, sure, swims) * this.gripCost(grip, x, y)));
                    if (id === undefined) return step;
                    const q = this.pieces.get(id);
                    return q?.owner === p.owner ? SWARM_COST * step : past && this.isPerson(q) ? step + PERSON_COST * TENTHS : 0;
                },
                costs = new Map(),
                risk = this.riskStepCost(p),
                // (The keys of cells you've seen, as costs has worked them out, and p's own)
                known = new Set([pkg.hex.keysNear(p.x, p.y).key(p.x, p.y)]);
            return (x, y, nk, fx, fy, fk) => {
                let v = costs.get(nk);
                if (v === undefined) {
                    const k = this.key(x, y), seen = this.hasSeen(k);
                    if (seen) known.add(nk);
                    // (Not where there's no room for p: see Terrain.roomFor; nor where it would
                    // hurt p, see Risks.riskStepCost.
                    // And one of yours going by itself doesn't go down a slide, unless it's after
                    // its leader: see downSlides)
                    const slides = seen && p.owner === 'player' && !this.takesSlides && this.slideSpeed(x, y, p) > 0,
                        extra = slides ? Infinity : seen ? risk(x, y) : 0,
                        cost = n => n && extra !== Infinity ? n + extra : 0;
                    v = seen ? cost(this.isOpen(x, y) && this.roomFor(p, x, y) ? pieceCost(k, x, y) :
                        this.stepOpens(x, y) ? pieceCost(k, x, y) + TENTHS : 0) :
                        unseen && this.mapAt(x, y) ? UNSEEN_COST * TENTHS : 0;
                    costs.set(nk, v);
                }
                if (v && fk !== undefined && known.has(nk) && known.has(fk)) {
                    // (Not a climb onto what can't be climbed: see Terrain.climbBarred)
                    // Nor up onto a slide, which would only bring it back: see Slides.js
                    if (this.climbBarred(p, fx, fy, x, y) || this.slidesBack(p, fx, fy, x, y)) return 0;
                    const rise = this.ladderCut(this.climbRiseOf(fx, fy, x, y, height), fx, fy, x, y);
                    if (rise) v = Math.max(1, Math.round(v * this.climbFactor(rise)));
                    const wind = this.windStepOf(fx, fy, x, y); // (see Winds.js)
                    if (wind !== 1) v = Math.max(1, Math.round(v * wind));
                }
                return v;
            };
        },
        
        /*  What fn does (a route), with slides gone down as well (see Slides.js): a follower's,
            after whoever it follows. Your pieces' Go to and Explore keep off them: there's no
            way back up. */
        downSlides: function(fn) {
            this.takesSlides = true;
            try {
                return fn();
            } finally {
                this.takesSlides = false;
            }
        },
        
        /*  Where piece p, on its way somewhere, could jump to from (x, y), as [[x, y], ...]
            (see searchRoute; costOf and key, its): over what it couldn't walk on, all of it
            cells you've seen, that it clears (see jumpClears), onto one it could step onto,
            with nobody on it, no more than a step higher or lower; none from one that says so
            (mud, water), or for a piece that can't jump at all (overloaded). @private */
        _jumpsFor: function(p, costOf, key) {
            if (this.isOverloaded(p)) return null;
            const high = this.jumpHeightOf(p), height = this.heightOf(p),
                seen = (x, y) => this.hasSeen(this.key(x, y)),
                occupant = (x, y) => this.knownAt(x, y, p)?.id;
            return (x, y) => !seen(x, y) || this.surfaceAt(x, y)?.noJump ? [] : this.jumpsFrom(x, y).filter(({x:tx, y:ty, over}) =>
                seen(tx, ty) && occupant(tx, ty) === undefined && over.every(([ox, oy]) => seen(ox, oy) && !costOf(ox, oy, key(ox, oy))) &&
                    costOf(tx, ty, key(tx, ty)) && this.isOpen(tx, ty) && this.jumpClears(high, x, y, over, occupant) &&
                    !this.isClimb(this.climbRiseOf(x, y, tx, ty, height), p))
                .map(j => [j.x, j.y]);
        },
        
        /*  A route for piece p to a cell isGoal accepts (see searchRoute): on foot, over
            cells you've seen; else, jumping where there's no walking, and with unseen,
            through ones you haven't; or null. past as searchRoute's. */
        walkOrJump: function(p, isGoal, unseen, past = false) {
            const walk = this.searchRoute(p, isGoal, unseen, RADIUS, false, past);
            return walk?.every(([x, y]) => this.hasSeen(this.key(x, y))) ? walk : this.searchRoute(p, isGoal, unseen, RADIUS, true, past);
        },
        
        /*  A route for piece p to cell (x, y), through cells you haven't seen if need be
            (see walkOrJump), or null. With past, people aren't in the way, as they may well
            have moved on by the time it's there (Maynard, 12-30): it goes round one if that's
            not much further, else by where they are, as far as it can. */
        routeTo: function(p, x, y, past = false) {return this.walkOrJump(p, this._isAt(x, y), true, past);},
        
        /*  The cell nearest to (x, y) that piece p can get to, [x, y], the soonest got to if
            there are several: over cells you've seen, if you've seen (x, y), else through
            ones you haven't too, as far as a route goes; or null if it's as near as it can get
            (Maynard, 12-30: "just try to get as close as possible"). */
        nearestTo: function(p, x, y) {
            const to = {x, y};
            let near = this.cellDist(p, to), at = null;
            // (Cells come up the soonest got to first)
            if (near > 1) {
                this.searchRoute(p, (cx, cy) => {
                    const dist = this.cellDist({x:cx, y:cy}, to);
                    if (dist < near) {
                        near = dist;
                        at = [cx, cy];
                    }
                    return near <= 1;
                }, !this.hasSeen(this.key(x, y)), RADIUS, true);
            }
            return at;
        },
        
        /*  A route for piece p to where it explores next, through cells you've seen: a detour,
            if there's one within the exploreDetour rule's steps (see detoursFor: wary, not for
            what it would collect); else to the nearest that's next to one you haven't (where
            there's more to see), jumping only with nothing left to walk to; or null. */
        exploreRoute: function(p, wary = false) {
            const goals = this.detoursFor(p, wary);
            return goals.size && this.searchRoute(p, (x, y) => goals.has(this.key(x, y)), false, this.gameMap.rules.exploreDetour) ||
                this.walkOrJump(p, this._isEdge(), false);
        },
        
        /*  The cells piece p, exploring, would go out of its way to, if they're near enough
            (their keys): on or next to ground you've seen with something it would collect
            (see _collectOn; next to it, only what it would be in reach of from there: see
            Swimming.lyingInReach), but with an enemy in sight, when nothing's collected (see
            Collect.canCollect: it'd go to and fro by it for ever), nor wary (one was a few
            steps ago: see AutoPilot.js); or a heal tile you know of, with something left in
            it, that would heal somebody hurt: p itself, or, if it heals round it too, one of
            its swarm (its whole tree) near it. */
        detoursFor: function(p, wary = false) {
            const reach = this.gameMap.rules.exploreDetour ?? 0,
                goals = new Set();
            if (reach > 0) {
                let top = p;
                while (this.parent(top)) top = this.parent(top);
                const hurt = this.group(top).filter(q => this.isHurt(q)),
                    // (Who goes onto it, and one that heals round it, those near it)
                    heals = f => hurt.some(q => q === p || this.cellDist(q, f) <= (this.fixtureType(f).area.radius || -1)),
                    near = c => Math.max(Math.abs(c.x - p.x), Math.abs(c.y - p.y)) <= reach + 1;
                for (const f of hurt.length ? this.gameMap.fixtures.values() : []) {
                    if (f.type === FIXTURE_HEAL && near(f) && this.fixtureAt(f.x, f.y) === f &&
                        (f.pool == null || f.pool > 0) && heals(f)) {
                        goals.add(this.key(f.x, f.y));
                    }
                }
                const stacks = wary || this.enemyInSight() ? [] : this.collectingStacks(p);
                for (const g of stacks.length ? this.gameMap.ground.values() : []) {
                    if (near(g) && this.hasSeen(this.key(g.x, g.y)) && this._collectOn(p, g, stacks)) {
                        for (const [x, y] of [[g.x, g.y], ...this.neighbors(g.x, g.y)]) {
                            const items = this.lyingInReach(p, g.x, g.y, g.inventory.items, {x, y});
                            if (items === g.inventory.items || this._collectOn(p, g, stacks, items)) goals.add(this.key(x, y));
                        }
                    }
                }
            }
            return goals;
        },
        
        /*  Whether on ground g there's something piece p, collecting into its stacks (see
            Collect.collectingStacks), would go for: loose, more of one of them (not left)
            that one of them, or a new one, has room for now (Maynard, 12-20: else Explore
            went back to it for ever, picking none up: see Collect.collectCount), or a
            corpse it hasn't looked in (what's in one, it can't know till it's next to it).
            With items, only among those of what's there. @private */
        _collectOn: function(p, g, stacks, items = g.inventory.items) {
            return items.some(it => it.remainsOf && it.inventory ? !it.searched :
                !it.left && stacks.some(s => this.collectsOnto(s, it) &&
                    this.collectCount(p, s, {item:it, holder:g}) >= 1));
        },
        
        // Goals for routes, as isGoal(x, y). @private
        _isAt: (x, y) => (gx, gy) => gx === x && gy === y,
        _isEdge: function() {return (x, y) => this.neighbors(x, y).some(([nx, ny]) => !this.hasSeen(this.key(nx, ny)));}
    });
})(hc);
