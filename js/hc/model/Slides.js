/*  Slides (a module included in Game; Maynard, 12-31): ground that slopes, so what's on it
    goes down it, whether it likes it or not. Each is a flat hex as any other, drawn with
    chevrons pointing down it (see RenderGL.js), and how steep it is goes by how far it is
    down to the next.
    
    A cell's terrain record has slide, the way it slopes, as on a clock with 12 up the board
    (see Terrain.js, LayoutKit.js): odd hours go out through an edge (1, 3, 5, 7, 9, 11), even
    ones to a corner (12, 2, 4, 6, 8, 10), between the two cells there. Dug into, it isn't one
    any more.
    
    Where it goes (see slideWays): out through the edge, or at a corner, to the cell there on
    the side it came in from ("you get dumped on the down slope hex on the same side you
    entered from"; at random, if it came in from neither), else the other; where that can't be
    gone onto (a lip more than a step up, a wall, somebody), to one beside it; and at a corner,
    one to either side that's no higher, and no slide. With nowhere to go it stays there, and
    has to climb out, or goes on once whatever was in the way has gone.
    
    How fast (see slideSteep): each hex is as steep as the drop to the next over 1 m (so
    a drop of 1 m is 45°); the last, with no slide after it, is as steep as the one before it
    if that's steeper, so it always puts what comes down it off its end. What lies on it
    makes it steeper, so to speak, by the slideSlip rule times how slick it is (see
    Prone.slipAt; for a piece, what its feet make of that: crampons, sure feet), up to 90°;
    any film does, however thin. Under the slideLeast rule's degrees it doesn't slide at all
    (a gentle one's only a ramp, till somebody spills oil on it); else it goes the slideHexes
    rule's hexes a turn.
    
    It slides at a turn's end (tickSlides), everything on slides in the map at once: a turn's
    ten tenths, each hex taking as many as it's 10 over its hexes a turn, so a slide that gets
    steeper or flatter speeds things up or slows them down. With any of the turn left, it makes
    the next hex. What's lowest goes first; what comes up behind something slower waits.
    
    What it does to a piece: nothing, down to the slideHurts rule's degrees (the slope's own, not
    what slick makes of it). On steeper, a Climbing check for all of it that turn, against the
    slideDifficulty rule's (of the steepest of it, and how slick it is); failed, it ends up
    prone, and falls so much of the way it went down on what was steep (the climbFallShare rule's,
    of how badly it failed: see SkillUses.fallHeight). Steeper than the slideFalls rule's it isn't
    sliding, but falling: the fall's damage, and no check. A slide's end over a hole drops it in.
    
    Climbing up one, or up out of it, is a Climbing check however low the step (see
    Terrain.climbsOf), harder by how slick it is. Made, the piece holds on there (Maynard, 12-31:
    "if you succeed then don't slide down that turn. If you fail your climb check then you slide
    down as usual"): it doesn't slide at the end of that turn, or of as many as the slideHolds
    rule says, that one counted (see holdOn). Failing one, trying for another hex, lets go.
    Stepping down onto one is no climb.
    
    Items on the ground slide as pieces do, but not over a lip; what slides into a hole is gone.
    So do fixtures that are loose (their kind's loose: a chest, a table, a brazier; see
    FixtureKinds.js), with what's in them, as well as pieces and in with them: each in the other's
    way. One's stopped by any other fixture, and doesn't go through a level bridge.
    Liquids run down the way it slopes, and nowhere else, as far in a turn as it's steep, the
    thicker the slower (see Flow.slideRun).
    
    A piece remembers which side it came onto its slide from (slid: 1, the side clockwise of the
    way down, or -1; saved with it). */
(pkg => {
    'use strict';
    
    const {hex, SKILL_CLIMBING, DAMAGE_BLUDGEONING, clamp} = pkg,
        {I18N:{get:i18n}} = myt,
        {ANIM} = pkg.cfg,
        TENTHS = 10,  // what a turn's divided into
        EPS = 1e-6,
        DEGREES = 180 / Math.PI,
        NEVER = 200,  // the most hexes a slide's followed down, to see where it goes (see slideEnd)
        FILM = 0.01,  // the thinnest film of liquid that makes a slide slick, mm
        // (The neighbor an odd hour's way: see hex.dirs, ne first)
        dirAt = hour => hex.dirs[((hour - 1) / 2 + 6) % 6],
        // Hour hour and by more, 1 to 12
        later = (hour, by) => (hour + by + 23) % 12 + 1,
        degreesOf = drop => drop > 0 ? Math.atan(drop) * DEGREES : 0;
    
    pkg.slides = {
        FILM,
        /*  Whether v is a way a slide can go: an hour, 1 to 12. */
        isHour: v => Number.isInteger(v) && v >= 1 && v <= 12,
        /*  Hour hour of a layout's turned turn times (60° clockwise, each), mirrored first (left
            to right) if mirror: see LayoutKit.orient. */
        turnHour: (hour, turn, mirror) => later(mirror ? 12 - hour : hour, 2 * turn)
    };
    
    pkg.Slides = new JS.Module('Slides', {
        /*  The way the ground on (x, y) slides, an hour (see above), or 0 if it doesn't: not
            under a ramp's deck, nor where an updraft holds what's there. */
        slideAt: function(x, y) {
            const t = this.terrainAt(x, y);
            return t?.slide && this.isGroundRecord(t) && !this.rampAt(x, y) && !this.liftAt(x, y) ? t.slide : 0;
        },
        
        /*  The cells right down the slide on (x, y): one, or a corner's two ([[x, y]]), the
            clockwise first. */
        slideDowns: function(x, y) {
            const hour = this.slideAt(x, y);
            return (!hour ? [] : hour % 2 ? [hour] : [later(hour, 1), later(hour, -1)]).map(h => this.step(x, y, ...dirAt(h)));
        },
        
        /*  Where what's on the slide on (x, y) goes, as it would try them, having come in from
            side (1, -1, or 0): [{x, y, drop (how far down it is, m: below 0, up), hole, how
            ('down', 'beside' or 'level': see above)}]. */
        slideWays: function(x, y, side = 0) {
            const hour = this.slideAt(x, y), s = side || 1;
            if (!hour) return [];
            return (hour % 2 ? [['down', 0], ['beside', 2 * s], ['beside', -2 * s]] :
                [['down', s], ['down', -s], ['level', 3 * s], ['level', -3 * s]]).map(([how, by]) => {
                const [nx, ny] = this.step(x, y, ...dirAt(later(hour, by))), hole = this.isHole(nx, ny);
                return {x:nx, y:ny, how, hole, drop:hole ? Infinity : -this.riseOf(x, y, nx, ny)};
            });
        },
        
        /*  How far down it is to the slide on (x, y) from the one that comes down onto it, m, or
            0 if none does. */
        slideFeed: function(x, y) {
            return Math.max(0, ...this.neighbors(x, y)
                .filter(([nx, ny]) => this.slideDowns(nx, ny).some(([dx, dy]) => dx === x && dy === y))
                .map(([nx, ny]) => this.riseOf(x, y, nx, ny)));
        },
        
        /*  How steep the slide on (x, y) is going way (one of slideWays'; right down it, if not
            given: the lower of a corner's, whatever stands there), in degrees (see above). */
        slideSteep: function(x, y, way = null) {
            const w = way ?? this.slideWays(x, y).filter(v => v.how === 'down' && (v.hole || this.mapAt(v.x, v.y) && !this.isWall(v.x, v.y))).sort((a, b) => b.drop - a.drop)[0];
            if (w?.hole) return degreesOf(Math.max(1, this.slideFeed(x, y)));
            const own = w ? w.drop : 0;
            return degreesOf(w && this.slideAt(w.x, w.y) ? own : Math.max(own, this.slideFeed(x, y)));
        },
        
        /*  How much steeper what lies on the slide on (x, y) makes it, in degrees: to piece p,
            by what its feet make of it (see Prone.gripOf), or anything. */
        slideSlick: function(x, y, p = null) {
            const slip = p && this.traitHas(p, 'sureFooted') ? 0 : this.slipAt(x, y);
            return slip > 0 ? this.gameMap.rules.slideSlip * slip * (p ? this.gripOf(p).slip : 1) : 0;
        },
        
        /*  How fast the slide on (x, y) takes piece p (or anything) down way (see slideSteep),
            in hexes a turn; 0 if it doesn't: not a slide, too gentle, or deep enough to swim
            in. */
        slideSpeed: function(x, y, p = null, way = null) {
            if (!this.slideAt(x, y) || p && this.mustSwim(x, y, this.heightOf(p))) return 0;
            const degrees = Math.min(90, this.slideSteep(x, y, way) + this.slideSlick(x, y, p));
            return degrees < this.gameMap.rules.slideLeast - EPS ? 0 : Math.max(0, this.rule('slideHexes', {degrees}) || 0);
        },
        
        /*  Whether piece p going from (ax, ay) to (bx, by) would only be slid back: it's up onto
            a slide that takes it down. (Routes, and the enemies', don't go that way.) */
        slidesBack: function(p, ax, ay, bx, by) {
            return this.slideAt(bx, by) > 0 && this.riseOf(ax, ay, bx, by) > EPS && this.slideSpeed(bx, by, p) > 0;
        },
        
        /*  Whether a step from (ax, ay) to (bx, by) is down a slide, or onto one: no climb, if
            it isn't a fall (see above). */
        slidesDown: function(ax, ay, bx, by) {
            const drop = -this.riseOf(ax, ay, bx, by);
            return drop > 0 && degreesOf(drop) <= this.gameMap.rules.slideFalls &&
                (this.slideAt(bx, by) > 0 || this.slideDowns(ax, ay).some(([x, y]) => x === bx && y === by));
        },
        
        /*  Which side of the slide on (x, y) something that was on from ([x, y]) came onto it
            from: 1, clockwise of the way down, -1, or 0, neither (or it's no slide). */
        slideSide: function(x, y, from) {
            const hour = this.slideAt(x, y);
            if (!hour || !from) return 0;
            const to = this.wayTo({x, y}, {x:from[0], y:from[1]}).to,
                [cx, cy] = hex.center(x, y), [fx, fy] = hex.center(to.x, to.y),
                a = (hour * 30 - 90) / DEGREES,
                cross = Math.cos(a) * (fy - cy) - Math.sin(a) * (fx - cx);
            return Math.abs(cross) < EPS ? 0 : Math.sign(cross);
        },
        
        /*  Piece p has come to where it is from from ([x, y], or null: from nowhere): which side
            of a slide there that is, kept (see above). */
        noteSlide: function(p, from) {
            const side = this.slideSide(p.x, p.y, from);
            if (side) p.slid = side; else delete p.slid;
        },
        
        /** @private Whether what's on the slide on (x, y) can go way (see slideWays), as far as
            the ground goes: p, a piece (a lip of a step or less is no matter), or null, a thing. */
        _slideFits: function(x, y, way, p) {
            if (way.hole) return true;
            if (!this.isOpen(way.x, way.y)) return false;
            if (-way.drop > (p ? this.stepHeightOf(p) : 0) + EPS) return false;
            if (way.how === 'level' && (way.drop < -EPS || this.slideAt(way.x, way.y))) return false;
            // (Not onto one that only slides back here)
            if (way.drop < EPS && this.slideDowns(way.x, way.y).some(([dx, dy]) => dx === x && dy === y)) return false;
            return !p || this.roomFor(p, way.x, way.y) && !this.keptOut(p, way.x, way.y);
        },
        
        /*  Where piece p (or a thing, with null) ends up if it goes onto (x, y) from from ([x,
            y]), as things are, whoever's in the way, however long it takes: {cells (how many
            hexes it slides), hole, falls (the most it'd fall at once, m, or 0), steep (the
            steepest of it that isn't a fall, degrees), path ([[x, y]], from (x, y))}. */
        slideEnd: function(p, x, y, from = null) {
            const path = [[x, y]], seen = new Set([this.key(x, y)]), out = {cells:0, hole:false, falls:0, steep:0, path};
            let side = this.slideSide(x, y, from);
            while (path.length < NEVER) {
                const at = path.at(-1),
                    way = this.slideWays(...at, side).find(w => this._slideFits(...at, w, p) && !seen.has(this.key(w.x, w.y)));
                if (!way || !this.slideSpeed(...at, p, way)) break;
                path.push([way.x, way.y]);
                out.cells++;
                if (way.hole) {
                    out.hole = true;
                    break;
                }
                seen.add(this.key(way.x, way.y));
                const steep = degreesOf(way.drop);
                if (steep > this.gameMap.rules.slideFalls) out.falls = Math.max(out.falls, way.drop); else out.steep = Math.max(out.steep, steep);
                side = this.slideSide(way.x, way.y, at);
            }
            return out;
        },
        
        /*  What sliding from cell (x, y) would do to piece p (see Risks.riskAt): {hp, on average,
            lethal}, or null for nothing. */
        slideRisk: function(p, x, y) {
            if (!this.slideSpeed(x, y, p)) return null;
            const {hole, falls, steep, cells} = this.slideEnd(p, x, y);
            if (hole) return {hp:0, lethal:true};
            let hp = falls ? this.fallDamage(falls, x, y) : 0;
            if (steep > this.gameMap.rules.slideHurts) {
                // (Failing it, it falls a third or so of what it slid down, in a turn at the most)
                const fails = 1 - this.slideChance(p, steep, this.slideSlick(x, y, p)) / 100,
                    down = Math.min(cells, this.slideSpeed(x, y, p)) * Math.tan(steep / DEGREES);
                hp += fails * this.fallDamage(down / 3, x, y);
            }
            return hp > 0 ? {hp, lethal:false} : null;
        },
        
        /*  How likely (%) piece p is to come down a slide unhurt whose steepest is degrees, and as
            slick as slip (see slideSlick), and how hard that is. */
        slideDifficulty: function(degrees, slip) {return this.rule('slideDifficulty', {degrees, slip}) || 0;},
        slideChance: function(p, degrees, slip) {return this.checkChance(p, SKILL_CLIMBING, this.slideDifficulty(degrees, slip));},
        
        /*  What's worth a warning before piece p of yours steps onto (x, y), as far as you've
            seen: 'hole', if the slide there ends in one, 'fall', if there's a fall on it that
            would hurt, or ''. Not from a slide already. */
        slideWarning: function(p, x, y) {
            if (!this.slideSpeed(x, y, p) || this.slideSpeed(p.x, p.y, p) || this.pieceAt(x, y)) return '';
            const {hole, falls, path} = this.slideEnd(p, x, y, [p.x, p.y]);
            return !path.every(c => this.hasSeen(this.key(...c))) ? '' : hole ? 'hole' : falls && this.fallDamage(falls, ...path.at(-1)) > 0 ? 'fall' : '';
        },
        
        // ---- Climbing ----
        /*  Whether going from (ax, ay) up to (bx, by) is climbing a slide for piece p: up onto one
            that would take it down, or up out of one. */
        climbsSlide: function(p, ax, ay, bx, by) {
            return (this.slideAt(ax, ay) > 0 || this.slideAt(bx, by) > 0) && this.riseOf(ax, ay, bx, by) > EPS &&
                (this.slideSpeed(bx, by, p) > 0 || this.slideSpeed(ax, ay, p) > 0);
        },
        
        /*  Piece p has made a climb: on a slide, it holds on where it is (see above; holds: {x, y,
            turn}, saved with it). Or failed one (made false): it lets go. */
        holdOn: function(p, made = true) {
            if (made && this.slideAt(p.x, p.y)) p.holds = {x:p.x, y:p.y, turn:this.turn}; else delete p.holds;
        },
        
        /*  Whether piece p is holding on where it is at the end of the turn that's turn now (the
            turn after: see Game.endPlayerTurn). */
        holdsOn: function(p) {
            const h = p.holds;
            return !!h && h.x === p.x && h.y === p.y && this.turn - h.turn <= this.gameMap.rules.slideHolds;
        },
        
        // ---- A turn's end ----
        /** @private Whether the fixture on the slide on (x, y) can go way (see slideWays). */
        _slideTakes: function(x, y, way) {
            return this.mapAt(way.x, way.y) === this.mapAt(x, y) && this._slideFits(x, y, way, null) &&
                (way.hole || !this.world.fixtures.has(this.key(way.x, way.y)));
        },
        
        /*  Everything on the slides of the current map goes down them (see above). */
        tickSlides: function() {
            // (What's slid this turn, so what's gone through a bridge to a map that's yet to have
            // its turn doesn't go again)
            if (this._slidden?.turn !== this.turn) this._slidden = {turn:this.turn, ids:new Set()};
            const {ids} = this._slidden,
                moverOf = (q, p) => ({p, f:p ? null : q, x:q.x, y:q.y, side:p?.slid ?? 0, t:0, path:[[q.x, q.y]], took:[], seen:new Set([this.key(q.x, q.y)]), steep:0, most:0, slick:0, fell:0, hole:false}),
                movers = [
                    ...this.mapPieces().filter(p => !ids.has(p.id) && this.slideSpeed(p.x, p.y, p) > 0 && !this.holdsOn(p)).map(p => moverOf(p, p)),
                    ...this.fixturesToTick().loose.filter(f => this.slideSpeed(f.x, f.y) > 0 && !this.secretAt(f.x, f.y)).map(f => moverOf(f, null))
                ];
            if (movers.length) {
                this._slideAll(movers);
                for (const m of movers.filter(m => m.p && m.took.length).sort((a, b) => this.standingTop(a.x, a.y) - this.standingTop(b.x, b.y))) {
                    ids.add(m.p.id);
                    if (this.pieces.has(m.p.id)) this._slid(m);
                    if (this.over) return;
                }
            }
            this.slideItems();
        },
        
        /** @private Moves movers (see tickSlides) down a hex at a time: pieces on paper, {p, f
            (null)}, fixtures as they go, {p (null), f}. */
        _slideAll: function(movers) {
            const going = new Set(movers), pieces = movers.filter(m => m.p), ids = new Set(pieces.map(m => m.p.id)),
                at = new Map(pieces.map(m => [this.key(m.x, m.y), m])), // where each piece has got to
                byFixture = new Map(movers.filter(m => m.f).map(m => [m.f, m])),
                // (Who's on a cell now: {m (if it's one of these), here})
                whoOn = (x, y) => {
                    const k = this.key(x, y), m = at.get(k), q = m ? null : this.pieceAt(x, y);
                    return m ?? (q && !ids.has(q.id) ? q : null);
                };
            while (going.size) {
                let m = null;
                for (const o of going) {
                    if (!m || o.t < m.t - EPS || o.t < m.t + EPS && this.standingTop(o.x, o.y) < this.standingTop(m.x, m.y)) m = o;
                }
                if (m.t >= TENTHS - EPS) break;
                const ways = this.slideWays(m.x, m.y, m.side || (this.slideAt(m.x, m.y) % 2 === 0 && this.combatRoll() < 0.5 ? -1 : 1))
                    .filter(w => !m.seen.has(this.key(w.x, w.y)));
                let way = null, waits = null;
                for (const w of ways) {
                    const fits = m.p ? this._slideFits(m.x, m.y, w, m.p) : this._slideTakes(m.x, m.y, w),
                        // (What doesn't fit for a fixture there: that, if it's going too)
                        who = w.hole ? null : !fits ? byFixture.get(this.world.fixtures.get(this.key(w.x, w.y))) : whoOn(w.x, w.y);
                    if (!fits && !going.has(who)) continue;
                    if (!who) {
                        way = w;
                        break;
                    }
                    // (Somebody who'll be gone: it waits behind)
                    if (going.has(who)) {
                        waits = who;
                        break;
                    }
                }
                if (waits) {
                    m.t = Math.max(m.t, waits.t) + 1;
                    continue;
                }
                const speed = way ? this.slideSpeed(m.x, m.y, m.p, way) : 0;
                if (!(speed > 0)) {
                    going.delete(m);
                    continue;
                }
                const takes = TENTHS / speed, degrees = degreesOf(way.drop), {slideHurts, slideFalls} = this.gameMap.rules;
                if (m.p) at.delete(this.key(m.x, m.y)); else if (way.hole) this.loseFixture(m.f, way.x, way.y); else this.moveFixture(m.f, way.x, way.y);
                if (!m.p) {
                    // (Nothing hurts it)
                } else if (!way.hole && degrees > slideFalls) {
                    m.fell = way.drop;
                } else if (!way.hole && degrees > slideHurts) {
                    m.steep += way.drop;
                    m.slick = Math.max(m.slick, this.slideSlick(m.x, m.y, m.p));
                    m.most = Math.max(m.most, degrees);
                }
                m.side = this.slideSide(way.x, way.y, [m.x, m.y]);
                [m.x, m.y] = [way.x, way.y];
                m.hole = way.hole;
                m.t += takes;
                m.path.push([m.x, m.y]);
                m.took.push(takes);
                m.seen.add(this.key(m.x, m.y));
                if (m.p && !m.hole) at.set(this.key(m.x, m.y), m);
                // (Down a hole, or fallen: that's as far as it goes)
                if (m.hole || m.fell || !this.slideAt(m.x, m.y)) going.delete(m);
            }
        },
        
        /** @private Mover m (see tickSlides) has slid: it's put where it got to, and what that
            does to it happens. */
        _slid: function(m) {
            const {p} = m, cells = m.path.length - 1,
                // (In sight where it was: it's told even slid out of sight, see Combat.whoOf)
                seen = this.inSight(p.x, p.y);
            this.knocks = (this.knocks ?? 0) + 1; // (see Knockback.thrown)
            if (m.hole) {
                this.logCombat({kind:'slid-in', a:this.whoOf(p, seen), hole:this.surfaceOf(this.terrainAt(m.x, m.y))?.name?.toLowerCase() ?? ''});
                this.fallInto(p, m.x, m.y);
                return;
            }
            this.applyMoves(p, [[p.id, m.x, m.y]], {path:m.path, took:m.took});
            this.logCombat({kind:'slid', a:this.whoOf(p, seen), cells});
            if (m.steep > 0) {
                const check = this.skillCheck(p, SKILL_CLIMBING, this.slideDifficulty(m.most, m.slick), 'success');
                if (!check.success) {
                    const share = clamp(this.rule('climbFallShare', {miss:Math.max(0, check.roll - check.chance)}) || 0, 0, 1);
                    this.fall(p, m.steep * share, check, seen);
                    if (this.over || !this.pieces.has(p.id)) return;
                    if (!this.isProne(p)) this.goProne(p);
                }
            }
            if (m.fell > 0) {
                const hp = this.fallDamage(m.fell, p.x, p.y);
                this.logCombat({kind:'slid-off', a:this.whoOf(p, seen), height:m.fell, hp});
                if (hp > 0) this.damage(p, hp, null, null, {type:DAMAGE_BLUDGEONING});
            }
            if (this.over || !this.pieces.has(p.id)) return;
            // (As if it had stepped there: see Knockback.js)
            this.cutStep(p);
            this.burnStep(p);
            this.steppedNear(p);
        },
        
        /*  What lies on the slides of the current map goes down them, each cell's together, into
            a hole and gone if that's where it ends. */
        slideItems: function() {
            const moves = [];
            for (const g of this.gameMap.own(this.gameMap.ground)) {
                if (!this.slideAt(g.x, g.y) || !this.slideSpeed(g.x, g.y)) continue;
                const seen = new Set([this.key(g.x, g.y)]);
                let {x, y} = g, t = 0, hole = false, side = this.combatRoll() < 0.5 ? -1 : 1;
                while (t < TENTHS - EPS && !hole) {
                    const way = this.slideWays(x, y, side).find(w => !seen.has(this.key(w.x, w.y)) && this._slideFits(x, y, w, null)),
                        speed = way ? this.slideSpeed(x, y, null, way) : 0;
                    if (!(speed > 0)) break;
                    side = this.slideSide(way.x, way.y, [x, y]);
                    ({x, y, hole} = way);
                    seen.add(this.key(x, y));
                    t += TENTHS / speed;
                }
                if (x !== g.x || y !== g.y) moves.push([g, [...g.inventory.items], x, y, hole]);
            }
            for (const [g, items, x, y, hole] of moves) {
                const sees = this.inSight(g.x, g.y);
                for (const it of items) {
                    this.takeOut(g, it);
                    if (!hole) {
                        this.addItem(this.groundAt(x, y, true), it, true);
                    } else if (sees) {
                        this.fx(g.x, g.y, i18n('fx-lost', this.itemLabel(it)), '--miss', {});
                        this.logCombat({kind:'item-slid-in', what:this.itemLabel(it), hole:this.surfaceOf(this.terrainAt(x, y))?.name?.toLowerCase() ?? ''});
                    }
                }
                this.tidyGround(g.x, g.y);
            }
        },
        
        /*  Piece p slides along path ([[x, y]], from where it was), each hex of it taking so many
            tenths of a turn (took): its moves, for the view to play one after another (see
            Animation.motionFx). */
        slideFx: function(p, path, took) {
            const now = performance.now(), start = this.actionStart() + this.fxDelay;
            this.motions = this.motions.filter(m => now < m.t0 + m.dur && m.id !== p.id);
            if (!ANIM.on || this.offView || p.owner !== 'player' && this.isLurking(p)) return;
            let t = start;
            for (let i = 1; i < path.length; i++) {
                const [from, to] = [path[i - 1], path[i]], dur = pkg.animMs(ANIM.SLIDE_MS * took[i - 1] / TENTHS),
                    way = this.world.bridges.byId.size ? this.wayTo({x:to[0], y:to[1]}, {x:from[0], y:from[1]}) : null;
                if (p.owner !== 'player' && !this.inSight(...from) && !this.inSight(...to)) continue;
                this.motions.push({id:p.id, from:way?.bridge ? [way.to.x, way.to.y] : from, to, jump:false, steady:true, t0:t, dur, ...way?.bridge ? {cross:from} : {}});
                t += dur;
            }
            this.actionTakes(t - start + this.fxDelay);
        },
        
        // ---- In words ----
        /*  How the slide on (x, y) is, for its status (see StatusText.js): {degrees (its own),
            slick (what what's on it adds), hexes (a turn), hour}, for piece p or anything; or
            null if it's no slide. */
        slideWords: function(x, y, p = null) {
            const hour = this.slideAt(x, y);
            return hour ? {
                hour, degrees:Math.round(this.slideSteep(x, y)), slick:Math.round(Math.min(90 - this.slideSteep(x, y), this.slideSlick(x, y, p))),
                hexes:this.slideSpeed(x, y, p)
            } : null;
        }
    });
})(hc);
