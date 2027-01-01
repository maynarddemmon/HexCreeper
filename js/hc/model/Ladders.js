/*  Ladders (a module included in Game; Maynard, 12-31: "getting down, picking up the ladder
    (holding it) then placing it against the wall"). A ladder is an item, too bulky for a pack
    (an item kind's ladder: see ItemKinds.js), carried in a hand; set up, it's a fixture (the kind
    that names: one whose own ladder says what item it is, see FixtureKinds.js) on the hex at the
    foot of a wall, leaning the way it faces.
    
    "The ladder will have a height (3m) so what it does is ... cut 3m off the climb check": a
    climb between its hex and the one it leans on, up or down, is as if the wall were lower by its
    height (see ladderCut): the check, what the step costs, how long it exhausts, and how far a
    fall is; no climb at all, with no more than a step left. Anyone can use it, enemies too.
    "You can't combine the benefits of a ladder with those of a pole": a piece with one in its
    hand climbs by whichever's better (see climbOf; Vaulting.js).
    
    "You can put it against a wall that is at least one third its height": and no lower. A piece
    of yours holding one sets it up (playerSetLadder) for an action, where it stands, against a
    hex next to it that's that much higher; or, from above, on a hex that much lower, if it can
    reach its top there (see Terrain.interactOf). There can be no other fixture there, nor a
    slide, and it can't be swum in. It takes it down (playerTakeLadder), from its hex or one next
    to it, or above, if it can reach its top: into a free hand, or if it has none, it's laid down
    where it stands. Broken or burnt, it's gone.
    
    (Shelved, for bulky things like it: lying down, it'd cover more than one hex. And it's one of
    the things woodworking will make. See docs/design/ideas-parked.md.) */
(pkg => {
    'use strict';
    
    const {hex:{dirs:DIRS}} = pkg,
        {I18N:{get:i18n}} = myt,
        LEAST = 1 / 3, // the lowest wall one leans on, of its height
        EPS = 1e-6;
    
    pkg.Ladders = new JS.Module('Ladders', {
        // ---- Climbing ----
        /*  The ladder set up between (ax, ay) and (bx, by), next to each other, that you know of:
            the fixture, or null. */
        ladderBetween: function(ax, ay, bx, by) {
            const {fixtures} = this.world, a = fixtures.get(this.key(ax, ay)), b = fixtures.get(this.key(bx, by)),
                leans = (f, x, y) => {
                    if (!f || !this.fixtureType(f).ladder || f.revealedAt == null) return false;
                    const [tx, ty] = this.step(f.x, f.y, ...DIRS[f.facing ?? 0]);
                    // (If that's still over it: what it was set up against may have gone down
                    // since, an elevator)
                    return tx === x && ty === y && this.riseOf(f.x, f.y, x, y) > 0;
                };
            return leans(a, bx, by) ? a : leans(b, ax, ay) ? b : null;
        },
        
        /*  rise (m, up or down: see Swimming.climbRiseOf), from (ax, ay) to (bx, by), less what a
            ladder there takes off it. */
        ladderCut: function(rise, ax, ay, bx, by) {
            const f = rise ? this.ladderBetween(ax, ay, bx, by) : null;
            return f ? Math.sign(rise) * Math.max(0, Math.abs(rise) - this.fixtureType(f).height) : rise;
        },
        
        /*  How piece p climbs rise (m: see Swimming.climbRiseOf) from (ax, ay) to (bx, by), by a
            ladder there, or else with a pole in its hand, whichever leaves it the less to climb:
            {rise (m, what's left of it), climb (whether that's one: see Terrain.isClimb)}. */
        climbOf: function(p, rise, ax, ay, bx, by) {
            const own = {rise, climb:this.isClimb(rise, p)}, cut = this.ladderCut(rise, ax, ay, bx, by);
            if (cut === rise || !own.climb) return own;
            return {rise:cut, climb:Math.abs(cut) > this.stepHeightOf(p) / this.vaultStepOf(p) + EPS};
        },
        
        // ---- Setting one up ----
        /*  The ladder piece p holds, one that isn't broken, or null. */
        ladderOf: function(p) {
            return (p?.inventory?.items ?? []).find(it => this.itemKind(it).ladder && this.inHand(it) && !this.isBroken(it)) ?? null;
        },
        
        /*  Where piece p could set up the ladder it holds, now, or able or not (any), if it had
            the action points and stood: [{x, y (the hex to choose: what it leans on, or from
            above, where it goes), at ({x, y}, where it goes), facing}]. */
        ladderTargets: function(p, any = false) {
            const it = any || this.canAct(p) && !this.isProne(p) ? this.ladderOf(p) : null;
            if (!it) return [];
            const {height} = pkg.fixtures.get(this.itemKind(it).ladder), out = [],
                fits = (x, y) => this.isOpen(x, y) && !this.isHole(x, y) && !this.world.fixtures.has(this.key(x, y)) && !this.slideAt(x, y) &&
                    !this.mustSwim(x, y, this.heightOf(p));
            DIRS.forEach(([dx, dy], i) => {
                const [x, y] = this.step(p.x, p.y, dx, dy), rise = this.riseOf(p.x, p.y, x, y);
                // (What it leans on is ground to get up onto: a boulder, a ledge)
                if (!this.isOpen(x, y) || Math.abs(rise) < height * LEAST - EPS || this.mapAt(x, y) !== this.mapAt(p.x, p.y)) return;
                if (rise > 0) {
                    if (fits(p.x, p.y)) out.push({x, y, at:{x:p.x, y:p.y}, facing:i});
                } else if (fits(x, y) && -rise <= height + this.interactOf(p).down + EPS) {
                    out.push({x, y, at:{x, y}, facing:(i + 3) % 6});
                }
            });
            return out;
        },
        canSetLadder: function(p) {return this.ladderTargets(p).length > 0;},
        
        /*  Why piece p can't set up ladder it, one it carries or can get at: '' if it can, else
            'ladder-hold' (it's not in its hand), 'ladder-wall' (there's nowhere for it),
            'ladder-prone' (it's lying down), or 'ap'. */
        ladderProblem: function(p, it) {
            return this.ladderOf(p)?.kind !== it.kind || !this.inHand(it) ? 'ladder-hold' : !this.ladderTargets(p, true).length ? 'ladder-wall' :
                this.isProne(p) ? 'ladder-prone' : this.canSetLadder(p) ? '' : 'ap';
        },
        
        /*  What the ladder piece p holds, set up at t (see ladderTargets), would leave of the
            climb there: {wall (how high it is, meters), left (what's left of it, 0 if that's no
            climb), chance (of p's making it, %)}. */
        ladderLeaves: function(p, t) {
            const wall = Math.abs(this.riseOf(p.x, p.y, t.x, t.y)), {height} = pkg.fixtures.get(this.itemKind(this.ladderOf(p)).ladder),
                left = wall - height, climb = left > this.stepHeightOf(p) / this.vaultStepOf(p) + EPS;
            return {wall, left:climb ? left : 0, chance:climb ? this.climbChance(p, left) : 100};
        },
        
        /*  Piece p of yours sets up the ladder it holds, choosing (x, y) (see ladderTargets), for
            an action. Returns whether it did. */
        playerSetLadder: function(p, x, y) {
            const target = this.ladderTargets(p).find(t => t.x === x && t.y === y), it = this.ladderOf(p);
            return this.doAction(p, !!target, null, () => {
                const {at} = target, kind = this.itemKind(it).ladder, name = this.itemName(it),
                    f = this.makeFixture(at.x, at.y, kind, this.rngFor('ladder', it.id, this.turn));
                // (Itself, as worn as it is, to be taken down again)
                this.takeOut(p, it, 1);
                Object.assign(f, {facing:target.facing, revealedAt:this.turn, item:it});
                this.rememberFixture(at.x, at.y);
                this.gameMap.fixtures.set(this.key(at.x, at.y), f);
                this.logCombat({kind:'ladder-set', a:this.whoOf(p), what:name});
                this.fx(at.x, at.y, i18n('fx-ladder-set'), '--place-ink', {});
            });
        },
        
        // ---- Taking it down ----
        /*  The ladder on (x, y) that piece p could take down, or null. */
        ladderToTake: function(p, x, y) {
            const f = this.canAct(p) && !this.isProne(p) ? this.fixtureAt(x, y) : null;
            return f && this.fixtureType(f).ladder && (x === p.x && y === p.y || this.inReach(p, x, y, this.fixtureHeight(f))) ? f : null;
        },
        
        /*  Piece p of yours takes down the ladder on (x, y) (see ladderToTake), for an action.
            Returns whether it did. */
        playerTakeLadder: function(p, x, y) {
            const f = this.ladderToTake(p, x, y);
            return this.doAction(p, !!f, null, () => {
                const it = f.item ?? this.makeItem(this.fixtureType(f).ladder, 1);
                this.rememberFixture(x, y);
                this.gameMap.fixtures.delete(this.key(x, y));
                this.logCombat({kind:'ladder-take', a:this.whoOf(p), what:this.itemName(it)});
                this.giveItem(p, it);
            });
        }
    });
})(hc);
