/*  How a piece moves (a module included in Game): a step, a swap, a jump, a leap, or
    through a teleporter.
    
    A step moves the piece that takes it, and nothing else (Maynard, 12-25: the links
    between pieces held them together before, and a step carried what was linked below; now
    a link doesn't hold a piece back, or bring it along, however far it gets). A step into
    an enemy (or a solid it can break) is an attack, by that piece alone. Your pieces that
    have a leader come along after it by themselves: see Follow.js.
    
    A piece can't land where the ceiling is lower above the ground than it is tall (see
    Terrain.roomFor), whatever moves it: a step, a jump, a swap or a teleport.
    
    A piece that's overloaded (see Items.isOverloaded: view.pinned) can't move: it can't
    step, jump or swap, but it can still attack. One that's sleeping (see Needs.js, Sleep)
    is pinned too (and can't attack either).
    
    resolveStep works on a view of the board, so the enemy planner can use it on positions
    it's trying out as well as on the board itself.
    
    Steps and jumps go through level bridges (see Terrain.step and cellDist). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {EFFECT_EXHAUSTED, EFFECT_PINNED, DAMAGE_BLUDGEONING, Parts} = pkg,
        CARRY_NEAR = 2, // how near a piece (hexes) what's linked below it goes with it, by a teleporter that carries it
        
        // (See jumpOffsets)
        JUMPS = pkg.hex.dirs.flatMap(([ax, ay], i, dirs) => {
            const [bx, by] = dirs[(i + 1) % 6];
            return [
                {dx:2 * ax, dy:2 * ay, over:[[ax, ay]]},
                {dx:ax + bx, dy:ay + by, over:[[ax, ay], [bx, by]]}
            ];
        });
    
    pkg.Movement = new JS.Module('Movement', {
        /*  Whether piece p is kept out of (x, y): an enemy, out of a safe map (see GameMap:
            safe), stepping or jumping (see resolveStep, jumpCells), and its routes keep out
            too (see Terrain.distanceField). */
        keptOut: function(p, x, y) {return !!p && p.owner !== 'player' && !!this.mapAt(x, y)?.safe;},
        
        /*  Where a step from (x, y) by (dx, dy) lands on view (its step, if it has one: see
            Terrain.step). @private */
        _stepOn: function(view, x, y, dx, dy) {return view.step ? view.step(x, y, dx, dy) : this.step(x, y, dx, dy);},
        
        /*  The result of piece id stepping by (dx, dy), on view:
                posOf(id) -> [x, y]
                occupant(x, y) -> the id of the piece there, or undefined
                open(x, y) -> whether a piece could stand there (terrain only)
                target(id, x, y) -> what the piece would hit by moving there, or null
                pinned(id) -> optional: whether the piece can't move (it's overloaded, or pinned: see
                                       Effects.js)
                step(x, y, dx, dy) -> optional: where a step lands (see _stepOn)
            Returns null if it can't be done, {attack:true, hits:[hit]} for an attack, or
            {attack:false, moves:[[id, x, y]]}, where it goes. */
        resolveStep: function(view, id, dx, dy) {
            const {posOf, occupant, open, target} = view,
                p = this.pieces.get(id),
                [px, py] = posOf(id),
                [x, y] = this._stepOn(view, px, py, dx, dy),
                hit = target(id, x, y);
            if (hit) return {attack:true, hits:[hit]};
            // (Not where a piece is kept out, nor a climb onto what can't be climbed)
            return view.pinned?.(id) || !open(x, y) || occupant(x, y) !== undefined || !this.roomFor(p, x, y) ||
                this.keptOut(p, x, y) || this.climbBarred(p, px, py, x, y) ? null : {attack:false, moves:[[id, x, y]]};
        },
        
        /*  Whether pieces a and b (ids), next to each other and on the same side, can swap
            cells on view: neither's pinned, and it isn't a climb (see Terrain.isClimb: it
            would be one without a check). */
        swapOk: function(view, a, b) {
            const {posOf} = view, pa = posOf(a), pb = posOf(b);
            // (Not an overloaded piece: it can't move. Not a climb for either of them: see
            // Swimming.climbRiseOf.)
            const pieceA = this.pieces.get(a), pieceB = this.pieces.get(b);
            return this.adjacent({x:pa[0], y:pa[1]}, {x:pb[0], y:pb[1]}) && !view.pinned?.(a) && !view.pinned?.(b) &&
                !this.isClimb(this.climbRiseOf(...pa, ...pb, this.heightOf(pieceA)), pieceA) &&
                !this.isClimb(this.climbRiseOf(...pb, ...pa, this.heightOf(pieceB)), pieceB) &&
                this.roomFor(pieceA, ...pb) && this.roomFor(pieceB, ...pa);
        },
        
        /*  What piece p carries on its feet walking out of (x, y), taken from what lies there
            (see Terrain.takeFluids; a pool laid down too): the trackedLiquid rule's mL (of
            ml, what lies there that it can carry: its liquid, and the loose materials that
            stain, drawn where they lie (with a spill: dirt; not gravel or ice, nor a crust
            or residue, see Liquids.isDeposit: salt crust, dried blood); and height,
            how tall p is: see Characters.heightOf) of that, each part in its share; and from a
            surface that tracks a loose material (mud, dirt: see environs.json5) with none of
            it lying there (a dirt floor's mud), as much of it again as it carries, from the
            floor itself. Nothing off a bridge or a ramp, whose deck is over what lies there
            (Maynard, 12-27). Returns what it carries, {part:mL}, or null: nothing. See
            trackOn. */
        pickUpTrack: function(p, x, y) {
            if (this.rampAt(x, y)) return null;
            const carries = part => (kind => !kind?.loose || !!kind.spill && !pkg.liquids.isDeposit(part))(pkg.items.get(part)),
                mix = this.mixAt(x, y),
                ml = Parts.total(mix, carries);
            if (!(ml > 0)) return null;
            const take = this.rule('trackedLiquid', {ml, height:this.heightOf(p)});
            if (!(take > 0)) return null;
            const loose = this.surfaceAt(x, y)?.tracks,
                carried = this.takeFluids(x, y, Math.min(take, ml), carries);
            if (loose && !(mix[loose] > 0)) carried[loose] = Parts.total(carried);
            return Object.keys(carried).length ? carried : null;
        },
        
        /*  Puts down at (x, y) what a piece carried on its feet (see pickUpTrack), as if
            spilled there (see Terrain.addToMix): so it runs and dries, and the next step out
            of there carries some of it on, less each time, till there's too little to. */
        trackOn: function(x, y, carried) {
            if (carried) this.addToMix(x, y, carried);
        },
        
        /*  Swaps two pieces' cells (each lands on the other's tiles), each carrying on its
            feet what lies where it was (see pickUpTrack). */
        swapPieces: function(a, b) {
            const [ax, ay, bx, by] = [a.x, a.y, b.x, b.y],
                tracks = [this.pickUpTrack(a, ax, ay), this.pickUpTrack(b, bx, by)];
            this.motionFx(a, [ax, ay], [bx, by]);
            this.motionFx(b, [bx, by], [ax, ay]);
            a.x = bx;
            a.y = by;
            b.x = ax;
            b.y = ay;
            // (Across a bridge to another map: each in the other's map now)
            this.placed(a);
            this.placed(b);
            this.gameMap.board.set(this.key(a.x, a.y), a.id);
            this.gameMap.board.set(this.key(b.x, b.y), b.id);
            this.leads(a); // (see Follow.js)
            this.leads(b);
            this.settleBoons(); // (see Boons.js)
            this.trackOn(bx, by, tracks[0]);
            this.trackOn(ax, ay, tracks[1]);
            const core = [a, b].find(p => p.id === this.playerCoreId);
            if (core) this.extendCorePath(core.x, core.y, core === a ? [ax, ay] : [bx, by]);
            this.landOnFixtures([a, b]);
            if (a.owner === 'player') this.piecesMoved();
        },
        
        // ---- Swap ----
        // Two of your pieces next to each other can swap cells. Each spends an action's
        // points (see Combat.js), so both must have them. Enemies can swap too (see
        // planSquad).
        swapTargets: function(p) {
            let out = [];
            if (this.canAct(p)) {
                const view = this.boardView();
                out = this.piecesOf('player').filter(q => q !== p && this.canMove(q) && this.swapOk(view, p.id, q.id));
            }
            return out;
        },
        canSwap: function(p) {return this.swapTargets(p).length > 0;},
        playerSwap: function(p, q) {
            return this.doAction(p, this.swapTargets(p).includes(q), null, () => {
                this.swapPieces(p, q);
                this.spend(q); // (and p, as for any action)
                this.fx(p.x, p.y, 'swap', '--place-ink', {});
            });
        },
        
        // ---- Jump ----
        /*  The cells piece id could jump to on view, [{x, y}]: the twelve two steps away,
            straight over one cell or between two. It may jump over holes, and over pieces,
            fixtures, boulders and higher ground no higher than it can jump: what's on the cell
            it passes over, or on one of the two (see jumpClears; Maynard, 12-22: it could jump
            over any piece, and no fixture). It
            must be able to stand where it lands (open, with no piece there), no more than its
            step height higher or lower than where it starts (see Terrain.stepHeightOf;
            with drops, any lower, into a pit or off a ledge, which hurts: see jumpDamage). With
            overGaps, only jumps over cells it couldn't stand on (not open: holes, say),
            where walking would take the long way round: enemies jump only those, since in
            open ground a jump is no quicker and leaves the piece sitting out a turn. With a pole
            in hand, and ready, those it could only vault to as well, {x, y, vault:true, over (the
            cells it passes over)}: further off, or over what's higher (see Vaulting.js). */
        jumpCells: function(view, id, overGaps = false, drops = false) {
            const {posOf, occupant, open} = view,
                [px, py] = posOf(id),
                piece = this.pieces.get(id),
                // (Not from a surface that says so: mud, water. See Terrain.surfaceAt. Nor an
                // overloaded piece, or one lying prone: see Prone.js.)
                high = this.jumpHeightOf(piece),
                stuck = this.surfaceAt(px, py)?.noJump || view.pinned?.(id) || this.isProne(piece),
                vault = !stuck && this.canVault(piece) ? this.vaultOf(piece) : null,
                lands = (x, y) => open(x, y) && occupant(x, y) === undefined &&
                    (rise => !this.isClimb(rise, piece) || (drops && rise < 0))(this.climbRiseOf(px, py, x, y, this.heightOf(piece))) &&
                    this.roomFor(piece, x, y) && !this.keptOut(piece, x, y),
                out = [];
            for (const {x, y, over} of stuck ? [] : this.jumpsFrom(px, py)) {
                const clears = this.jumpClears(high, px, py, over, occupant);
                if ((clears || vault && this.jumpClears(high * vault.over, px, py, over, occupant)) &&
                    !(overGaps && over.some(([ox, oy]) => open(ox, oy))) && lands(x, y)) {
                    out.push({x, y, ...clears ? {} : {vault:true, over}});
                }
            }
            for (let n = 3; n <= 2 + (vault?.far ?? 0); n++) {
                for (const {x, y, over} of this.vaultsFrom(px, py, n)) {
                    if (!(overGaps && over.flat().some(([ox, oy]) => open(ox, oy))) && lands(x, y) && over.every(step => this.jumpClears(high * vault.over, px, py, step, occupant))) {
                        out.push({x, y, vault:true, over:over.flat()});
                    }
                }
            }
            return out;
        },
        
        /*  The cells piece id could come down on on view with leap (see Traits.leapOf; range,
            how many hexes), [{x, y}]: by any way through the air no longer than that, over
            anything but a wall (or what's too near its map's ceiling to go over), and it
            has to be able to stand there: open, with no piece, and room for it; however
            high or low that is. Not lying prone. */
        leapCells: function(view, id, leap) {
            const {posOf, occupant, open} = view,
                piece = this.pieces.get(id), from = posOf(id),
                seen = new Set([this.key(...from)]), out = [];
            if (view.pinned?.(id) || this.isProne(piece)) return out;
            let ring = [from];
            for (let n = 0; n < leap.range; n++) {
                const next = [];
                for (const [ax, ay] of ring) {
                    for (const [x, y] of this.neighbors(ax, ay)) {
                        const k = this.key(x, y);
                        if (seen.has(k)) continue;
                        seen.add(k);
                        if (!this.isAiry(x, y) || !this.isHole(x, y) && !this.roomFor(piece, x, y)) continue;
                        next.push([x, y]);
                        if (open(x, y) && occupant(x, y) === undefined && !this.keptOut(piece, x, y)) out.push({x, y});
                    }
                }
                ring = next;
            }
            return out;
        },
        
        /*  Piece p leaps to (x, y) (see leapCells), if it can: it has a leap, ready, and the
            points for it, which it spends. It lands as softly as it likes: no fall, not
            exhausted; but what's there is there (a slick floor, broken glass, a crystal). An
            enemy won't where it could well die. Returns whether it did. */
        leapPiece: function(p, x, y) {
            const leap = this.leapOf(p);
            if (!leap || !this.innateReady(p, leap.id) || !this.canAfford(p, leap.cost) ||
                !this.leapCells(this.boardView(p.owner !== 'player' ? p : null, true), p.id, leap).some(c => c.x === x && c.y === y)) return false;
            this.useInnate(p, leap);
            this.spend(p, leap.cost);
            const seen = this.inSight(p.x, p.y);
            this.applyMoves(p, [[p.id, x, y]], true);
            this.fx(x, y, leap.name, '--place-ink', {});
            this.logCombat({kind:'leap', a:this.whoOf(p, seen)});
            this.slipStep(p);
            this.cutStep(p);
            this.burnStep(p);
            this.steppedNear(p); // (see Discharges.js)
            return true;
        },
        
        /*  The twelve jumps from a cell, [{dx, dy, over}]: two steps away, straight over one
            cell or between two, with the offsets of the cells passed over. */
        jumpOffsets: () => JUMPS,
        
        /*  The jumps from (x, y), [{x, y, over}]: where each lands, and the cells ([[x, y],
            ...]) it passes over (see jumpOffsets), each a step on from the last (see
            Terrain.step: through a bridge too). A jump between two cells goes over both,
            and is one only if it lands on the same cell by either (near the end of a
            bridge's face, it might not). */
        jumpsFrom: function(x, y) {
            if (!this.nearBridge(x, y)) {
                return JUMPS.map(({dx, dy, over}) => ({x:x + dx, y:y + dy, over:over.map(([ox, oy]) => [x + ox, y + oy])}));
            }
            const out = [];
            for (const {over} of JUMPS) {
                const [[ax, ay], [bx, by] = [ax, ay]] = over,
                    a = this.step(x, y, ax, ay),
                    [lx, ly] = this.step(...a, bx, by);
                if (over.length === 1) {
                    out.push({x:lx, y:ly, over:[a]});
                } else {
                    const b = this.step(x, y, bx, by),
                        [mx, my] = this.step(...b, ax, ay);
                    if (lx === mx && ly === my) out.push({x:lx, y:ly, over:[a, b]});
                }
            }
            return out;
        },
        
        /*  Whether a jump from (px, py), high meters up (see Terrain.jumpHeightOf), clears one
            of the cells over ([[x, y], ...]) it passes over (Maynard, 12-22): what's there, the
            ground and a fixture in the way on it (see Terrain.jumpTop), and a piece
            (occupant(x, y), its id: as tall as it is now, a third lying prone), no higher than
            that from where it jumps. */
        jumpClears: function(high, px, py, over, occupant) {
            const from = this.standingTop(px, py);
            return over.some(([x, y]) => {
                const id = occupant(x, y), q = id !== undefined ? this.pieces.get(id) : null;
                return (this.jumpTop(x, y) + this.world.liftTo(px, x) - from) / pkg.TERRAIN_STEPS_PER_METER + (q ? this.heightOf(q) : 0) <= high + 1e-6;
            });
        },
        
        /*  Jumps piece p to (x, y), if it can (jumpCells, with drops if given; an enemy won't
            land where it could well die: see Risks.riskAt). It lands on the tiles there, and is
            exhausted for the jumpExhaustion rule's turns more (see Effects.js); dropping more
            than a step, it takes the fall's damage (see jumpDamage), logged. (Its action is the
            caller's to spend.) */
        jumpPiece: function(p, x, y, drops = false) {
            let done = false;
            const to = this.jumpCells(this.boardView(p.owner !== 'player' ? p : null, true), p.id, false, drops)
                .find(c => c.x === x && c.y === y);
            if (to) {
                if (to.vault) this.vaulted(p); // (see Vaulting.js)
                const hp = this.jumpDamage(p, x, y), height = -this.climbRiseOf(p.x, p.y, x, y, this.heightOf(p)),
                    // (In sight where it jumped from: its landing's told even out of sight, see
                    // Combat.whoOf)
                    seen = this.inSight(p.x, p.y);
                this.applyMoves(p, [[p.id, x, y]], true);
                if (!this.traitHas(p, 'unwinded')) this.addEffect(p, EFFECT_EXHAUSTED, this.statRule('jumpExhaustion', p));
                this.fx(x, y, i18n(to.vault ? 'fx-vault' : 'fx-jump'), '--place-ink', {});
                // (Landing, it may slip: see Prone.js)
                this.slipStep(p);
                if (hp > 0) {
                    this.logCombat({kind:'jump-down', a:this.whoOf(p, seen), height, hp});
                    this.damage(p, hp, null, null, {type:DAMAGE_BLUDGEONING});
                }
                this.cutStep(p);
                this.burnStep(p);
                this.steppedNear(p); // (see Discharges.js)
                done = true;
            }
            return done;
        },
        
        /*  The HP piece p would lose jumping to (x, y): the fallDamage rule's, of how far it
            drops (see Terrain.fallDamage: into a liquid, to its surface, see
            Swimming.climbRiseOf, and cushioned, see Swimming.fallCushion), if that's more than a
            step, else 0. */
        jumpDamage: function(p, x, y) {
            const rise = this.climbRiseOf(p.x, p.y, x, y, this.heightOf(p));
            return this.isClimb(rise, p) && rise < 0 ? this.fallDamage(-rise, x, y) : 0;
        },
        
        // A piece of yours can jump, for an action (see Combat.js), down any way too (see
        // jumpCells: drops). Enemies can jump too (see planSquad), not down past a step.
        jumpTargets: function(p) {
            let out = [];
            if (this.canAct(p)) {
                out = this.jumpCells(this.boardView(null, false, true), p.id, false, true);
            }
            return out;
        },
        canJump: function(p) {return this.jumpTargets(p).length > 0;},
        playerJump: function(p, x, y) {
            // (Onto an enemy it didn't know was there, or over one too tall to clear: it finds
            // it, for nothing, and doesn't jump: see Stealth.js)
            const at = c => c.x === x && c.y === y, can = this.jumpTargets(p).find(at),
                clear = can && this.jumpCells(this.boardView(), p.id, false, true).some(at);
            if (can && !clear) {
                return this.doAction(p, true, false, () => {
                    const over = can.over ?? this.jumpsFrom(p.x, p.y).filter(at).flatMap(j => j.over);
                    return [[x, y], ...over].filter(([cx, cy]) => this.bumpInto(p, cx, cy)).length > 0;
                });
            }
            return this.doAction(p, !!can, null,
                () => this.jumpPiece(p, x, y, true));
        },
        
        /*  Where piece p of yours, with a trait for it (Maynard, 12-27: see Traits.js, tumbles),
            can tumble to now, for an action, [{x, y, over (the enemy's cell)}]: straight past an
            enemy next to it, however tall, to the cell beyond, if it could step to where each
            is (no climb, room for it there), and that's open, with nobody on it. Not from what
            can't be jumped from (mud, water), nor lying prone or pinned. It isn't exhausted, as
            by a jump. */
        tumbleCells: function(p) {
            if (!this.canAct(p) || !this.traitHas(p, 'tumbles')) return [];
            const view = this.boardView(null, false, true), h = this.heightOf(p),
                flat = (ax, ay, bx, by) => !this.isClimb(this.climbRiseOf(ax, ay, bx, by, h), p);
            if (this.surfaceAt(p.x, p.y)?.noJump || view.pinned?.(p.id) || this.isProne(p)) return [];
            return this.jumpsFrom(p.x, p.y).filter(({x, y, over}) => {
                const [ox, oy] = over[0], q = over.length === 1 ? this.knownAt(ox, oy) : null;
                return !!q && this.isFoe(p, q) && view.open(x, y) && !this.knownAt(x, y) && this.roomFor(p, x, y) &&
                    !this.keptOut(p, x, y) && flat(p.x, p.y, ox, oy) && flat(ox, oy, x, y);
            }).map(({x, y, over}) => ({x, y, over:over[0]}));
        },
        canTumble: function(p) {return this.tumbleCells(p).length > 0;},
        
        /*  Piece p of yours tumbles to (x, y), if it can (see tumbleCells), for an action.
            Returns whether it did. */
        playerTumble: function(p, x, y) {
            const to = this.tumbleCells(p).find(c => c.x === x && c.y === y);
            if (to && this.isLurking(this.pieceAt(x, y))) return this.doAction(p, true, false, () => this.bumpInto(p, x, y));
            return this.doAction(p, !!to, null, () => {
                const q = this.pieceAt(...to.over);
                this.applyMoves(p, [[p.id, x, y]], true);
                this.logCombat({kind:'tumble', a:this.whoOf(p), d:this.whoOf(q)});
                this.fx(x, y, i18n('fx-tumble'), '--place-ink', {});
                // (Landing, it may slip: see Prone.js)
                this.slipStep(p);
                this.cutStep(p);
                this.burnStep(p);
                this.steppedNear(p); // (see Discharges.js)
            });
        },
        
        /*  Whether piece p's pinned where it is by a shot (see Effects.js, pinned). */
        isPinned: function(p) {return !!p && !!this.effectOn(p, EFFECT_PINNED);},
        
        /*  A view of the board as it is, for resolveStep. With avoid (a piece), where it
            would hurt that piece counts as closed (see Risks.hurtsAt: Maynard, 12-12), or
            with lethal, only where it could well die (see Risks.riskAt). With known, as your
            pieces know it: with nobody where an enemy's lurking (see Stealth.js). */
        boardView: function(avoid = null, lethal = false, known = false) {
            const harmTo = avoid ? this.harmTo() : null,
                hurts = (x, y) => harmTo(avoid, x, y, lethal);
            return {
                posOf: id => {
                    const p = this.pieces.get(id);
                    return [p.x, p.y];
                },
                // (One of yours that's overloaded, or sleeping, too: see Items.isOverloaded,
                // and Needs.js, Sleep)
                pinned: id => {
                    const p = this.pieces.get(id);
                    return this.isPinned(p) || p?.owner === 'player' && (this.isSleeping(p) || this.isOverloaded(p));
                },
                occupant: known ? (x, y) => this.knownAt(x, y)?.id : (x, y) => this.gameMap.board.get(this.key(x, y)),
                open: avoid ? (x, y) => this.isOpen(x, y) && !hurts(x, y) : (x, y) => this.isOpen(x, y),
                target: (id, x, y) => {
                    // (Not a fixture: only Attack hits one, see Fixtures.canBreakFixture; but
                    // a creature generator you know of, which a piece of yours steps into to
                    // attack it, as an enemy (Maynard, 12-11: see Spawners.js). Not a piece
                    // too far up or down to reach: see Attacks.meleeReaches.)
                    const g = this.pieces.get(id),
                        t = known ? this.knownAt(x, y) : this.pieceAt(x, y),
                        wall = this.wallAt(x, y),
                        f = t || wall ? null : this.fixtureAt(x, y);
                    let hit = null;
                    if (t && this.isFoe(t, g)) {
                        if (this.meleeReaches(g, g.x, g.y, t)) hit = {attacker:g, target:t};
                    } else if (this.canBreak(g, wall)) {
                        hit = {attacker:g, target:wall, solid:true};
                    } else if (f && this.fixtureType(f).spawner && this.canBreakFixture(g, f)) {
                        hit = {attacker:g, target:f, fixture:true};
                    }
                    return hit;
                }
            };
        },
        
        // ---- Teleporters ----
        /*  Piece p of yours steps into (x, y), if that's a teleporter next to it (see
            Teleporters.js): it goes through, alone (or with what's linked below it and
            close to it, if the teleporter carries that too; its links stay, however far:
            Maynard, 12-25), to where it lands, if it has the points for the step (onto the
            teleporter's floor) and isn't overloaded, and somewhere will do. Returns null if (x,
            y) isn't a teleporter next to it (a step there is something else), or whether it
            went (not if it's off: a wall). To another map, that map is made first if it isn't
            in play yet (see Game.mapFor), and becomes the current one (the piece's: see
            Game.Maps in play). The map is made round the destination first (see
            Sight.lookouts), so what's there is known. Kept as teleported, for the view (see
            takeTeleported). An open altar is one too (Maynard, 12-20: see Prayer.portalAt), for
            an action, to beside the altar it opens onto, if that's sanctified (else the way's
            closed, said so: see Prayer.farSanctified). */
        teleportStep: function(p, x, y) {
            const t = p?.owner === 'player' ? this.teleporterAt(x, y) ?? this.portalAt(x, y) : null,
                i = t ? this.neighbors(p.x, p.y).findIndex(([nx, ny]) => nx === x && ny === y) : -1;
            if (i < 0) return null;
            const [dx, dy] = pkg.hex.dirs[i],
                // (Into an altar, an action: it's in the way, no step onto it)
                cost = t.altar ? this.actionCost(p) : this.moveCost(p, {moves:[[p.id, x, y]]});
            if (!t.on || !this.canAfford(p, cost) || this.isOverloaded(p) || this.isPinned(p)) return false;
            if (t.altar && !this.farSanctified(t)) {
                this.fx(x, y, i18n('fx-altar-closed-far'), '--miss', {});
                return false;
            }
            // (From its map, which may be another than p's: one bridged to it)
            const source = this.maps.get(t.mapId) ?? this.gameMap,
                target = t.to.map === null || t.to.map === source.id ? source : this.mapFor(t.to.map),
                dest = target?.teleporterDest(t);
            if (!dest) return false;
            // What goes (see Teleporters.js, carries): the piece alone, or ("tree") with
            // what's linked below it within CARRY_NEAR of it
            return this.doAction(p, true, () => cost, () => {
                if (this.sendTo(p, t.carries === 'tree' ? this.group(p).filter(q => q === p || q.mapId === p.mapId && this.cellDist(p, q) <= CARRY_NEAR) : [p], target, dest, dx, dy, t.look)) return true;
                this.fx(x, y, i18n('fx-teleport-blocked'), '--miss', {});
                return false;
            });
        },
        
        /*  Piece p of yours goes to dest ({x, y}, in map target, in play), or as near there as
            it can land (see Teleporters.landing: (dx, dy) the way it's going), with the rest of
            group (it, then what's linked below it), each where it is from it (as it sees it:
            through a bridge, past it), as near there as it can land; one with nowhere stays. A
            cell one of them is leaving is free, one another has landed on isn't. target becomes
            the current map. Returns whether it went (not if it had nowhere to land). Costs
            nothing: that's for what sends it (see teleportStep; and gm.to, dev/GodMode.js).
            look: what sent it, if not a teleporter as they are (see Teleporters.js, look). */
        sendTo: function(p, group, target, dest, dx, dy, look = null) {
            const leaving = new Set(group.map(q => this.key(q.x, q.y))),
                landed = new Map(),
                // (Where q could land: room for it, see Terrain.roomFor)
                free = q => (cx, cy) => {
                    const k = this.key(cx, cy);
                    return this.isOpen(cx, cy) && this.roomFor(q, cx, cy) &&
                        ![...landed.values()].some(([lx, ly]) => lx === cx && ly === cy) &&
                        (!this.pieceAt(cx, cy) || leaving.has(k));
                };
            this.withMap(target, () => {
                this.arrival = {...dest, piece:p};
                this.gameMap.tileGenerator.piecesMoved();
                this.arrival = null;
                const at = pkg.teleporters.landing(dest, dx, dy, free(p));
                if (!at) return;
                landed.set(p, at);
                for (const q of group.slice(1)) {
                    const seen = this.wayTo(p, q).to,
                        there = {x:at[0] + seen.x - p.x, y:at[1] + seen.y - p.y},
                        spot = pkg.teleporters.landing(there, dx, dy, free(q));
                    if (spot) landed.set(q, spot);
                }
            });
            const to = landed.get(p);
            if (!to) return false;
            const from = [p.x, p.y],
                was = this.gameMap;
            // (Into another map: it's the current one now, the piece's: see Game.Maps in
            // play)
            this.gameMap = target;
            this.applyMoves(p, [...landed].map(([q, [lx, ly]]) => [q.id, lx, ly]), 'teleport');
            for (const q of landed.keys()) this.fx(q.x, q.y, q === p ? i18n(look ? 'fx-' + look : 'fx-teleported') : '', '--place-ink', {});
            this.logCombat({kind:'teleport', a:this.whoOf(p), carried:landed.size - 1, ...look ? {look} : {}});
            // (Into another map: its name, over it, and in the log)
            if (target !== was) {
                this.fx(p.x, p.y, target.name ?? '', '--place-ink', {delay:400, follow:p.id});
                this.logCombat({kind:'enter-map', a:this.whoOf(p), map:target.name ?? ''});
            }
            this.teleported = {id:p.id, from, to, mapId:target.id};
            return true;
        },
        
        /*  The last teleport of one of your pieces (see teleportStep), {id, from, to, mapId}
            (the map it went to), once: or null. */
        takeTeleported: function() {
            const t = this.teleported ?? null;
            this.teleported = null;
            return t;
        },
        
        /*  Puts the pieces that move where resolveStep says (or where piece jumps to, with
            jump; or goes through a teleporter to, with jump 'teleport'), to be animated.
            With jump {path, took}, it slid there, the way path goes (see Slides.slideFx).
            Returns the pieces moved. */
        applyMoves: function(piece, moves, jump = false) {
            const moved = moves.map(([gid]) => this.pieces.get(gid)),
                // (The maps they were in: see below)
                wasIn = new Map(moved.map(g => [g, g.mapId]));
            for (const g of moved) {
                if (this.gameMap.board.get(this.key(g.x, g.y)) === g.id) this.gameMap.board.delete(this.key(g.x, g.y));
            }
            // (Where your core was: see Game.extendCorePath)
            const coreFrom = (c => c && [c.x, c.y])(moved.find(g => g.id === this.playerCoreId)),
                // (What each carries on its feet from where it was, walking or jumping; not
                // through a teleporter: see pickUpTrack)
                tracks = moved.map(g => jump === 'teleport' ? null : this.pickUpTrack(g, g.x, g.y));
            moves.forEach(([, x, y], i) => {
                const g = moved[i];
                this.breakRest(g); // (being moved ends a rest: see Needs.js)
                // (Through a teleporter (jump 'teleport'), it's just there)
                const from = jump?.path ? jump.path.at(-2) : jump === 'teleport' ? null : [g.x, g.y];
                if (jump?.path) this.slideFx(g, jump.path, jump.took);
                else if (from) this.motionFx(g, from, [x, y], jump);
                g.x = x;
                g.y = y;
                // (Through a bridge or a teleporter to another map: in that map now)
                this.placed(g);
                this.gameMap.board.set(this.key(x, y), g.id);
                this.noteSlide(g, from); // (which side of a slide it's come onto: see Slides.js)
            });
            for (const g of moved) this.leads(g); // (see Follow.js)
            this.settleBoons(); // (see Boons.js)
            moves.forEach(([, x, y], i) => this.trackOn(x, y, tracks[i]));
            if (moved.some(g => g.id === this.playerCoreId)) {
                const core = this.getPlayerCore();
                this.extendCorePath(core.x, core.y, jump === 'teleport' ? null : coreFrom);
            }
            // (A piece of yours through a bridge (or a teleporter) into another map: the maps
            // bridged to that one are in play now, see Game.makeBridged, so a bridge there to a
            // map not in play yet has its twin)
            if (moved.some(g => g.owner === 'player' && g.mapId !== wasIn.get(g))) this.makeBridged();
            if (piece.owner === 'player') {
                this.landOnFixtures(moved);
                this.piecesMoved();
            }
            return moved;
        }
    });
})(hc);
