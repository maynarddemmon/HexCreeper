/*  How a step moves a piece and the pieces linked to it, in each movement mode (a module
    included in Game):
    
    - fixed: the piece's whole subtree moves with it, keeping its shape.
    - free: only the piece moves, but any piece linked below it that would then be out of
      link range is dragged along by the same step (and so on down). Not a mode you pick
      you get it by Shift-clicking (see View: clickMoves).
    - follow: the piece leads and its whole tree follows (what's below it, and its parent,
      grandparent and so on, with their other branches): each piece stays or moves a
      cell, and a search finds an arrangement that keeps the links in range, if there's
      one, each piece trying first to follow in the footsteps of the piece it's linked
      to on the way back to the lead (the cells that piece has just been on:
      piece.trail). Followers keep off cells that would hurt them as if they were walls
      (each by its own risks: see Risks.js; an enemy, only those that could well kill it;
      the lead may step on one). So a swarm files after its leader through tight places and
      round corners, and sorts itself out where pieces are in each other's way.
    
    Your pieces step in fixed (Go to and Explore in follow). A step that can't be done in
    follow is tried in fixed, then free; one of yours that can't be done in fixed, in
    follow, then free; as long as that doesn't make it an attack. So a swarm keeps its shape where it can,
    and still gets through where it can't.
    
    In every mode a link may not end out of range unless it got shorter. Attacks: in fixed,
    every piece of the subtree that would land on a target hits it (a group attack); in
    free and follow only the piece itself attacks.
    
    A piece can't land where the ceiling is lower above the ground than it is tall (see
    Terrain.roomFor), whatever moves it: a step, a jump, a swap or a teleport.
    
    A piece that's overloaded (see Items.isOverloaded: view.pinned) can't move: it can't
    step, jump or swap, but it can still attack. One that's sleeping (see Needs.js, Sleep)
    is pinned too (and can't attack either); one nodding off is moved, which wakes it. In
    another's step it stays where it is, and so does what's beyond it from the piece stepping (what's below it, or for one
    above it, the rest of the tree but the piece's own branch); the rest go. Every mode is
    tried with it so first, keeping every link in range; only if none can, a link between
    what goes and what stays may end out of range, and breaks (breaks: [{id, left}], id
    the piece cut loose from its parent, left the one left behind; see breakLinks).
    
    resolveStep works on a view of the board, so the enemy planner can use it on positions
    it's trying out as well as on the board itself.
    
    Steps, links and jumps go through level bridges (see Terrain.step and cellDist): a
    swarm can be part on each side of one, linked across it. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {EFFECT_EXHAUSTED, DAMAGE_BLUDGEONING, Parts} = pkg,
        
        // Whether key a comes before key b, comparing their entries in turn.
        before = (a, b) => {
            const j = a.findIndex((v, i) => v !== b[i]);
            return j >= 0 && a[j] < b[j];
        };
    
    // How many cells a Follow step tries for its pieces before giving up (see _follow).
    const FOLLOW_TRIES = 3000;
    
    pkg.Movement = new JS.Module('Movement', {
        /*  How far it is from cell a to cell b (each [x, y]): see Terrain.cellDist. */
        _dist: function([ax, ay], [bx, by]) {
            // (Without bridges, as quick as can be: hex distance)
            if (!this.world.bridges.byId.size) {
                const dq = ax - bx, dr = ay - by;
                return (Math.abs(dq) + Math.abs(dr) + Math.abs(dq + dr)) / 2;
            }
            return this.cellDist({x:ax, y:ay}, {x:bx, y:by});
        },
        
        /*  Whether piece p is kept out of (x, y): an enemy, out of a safe map (see GameMap:
            safe), stepping or jumping (see _resolveStep, jumpCells), and its routes keep out
            too (see Terrain.distanceField). */
        keptOut: function(p, x, y) {return !!p && p.owner !== 'player' && !!this.mapAt(x, y)?.safe;},
        
        /*  Where a step from (x, y) by (dx, dy) lands on view (its step, if it has one: see
            Terrain.step). @private */
        _stepOn: function(view, x, y, dx, dy) {return view.step ? view.step(x, y, dx, dy) : this.step(x, y, dx, dy);},
        
        /*  The result of stepping piece id by (dx, dy) in mode, on view:
                posOf(id) -> [x, y]
                kidsOf(id) -> ids linked below it
                parentOf(id) -> the id of its parent, or null
                occupant(x, y) -> the id of the piece there, or undefined
                open(x, y) -> whether a piece could stand there (terrain only)
                passable(x, y) -> optional: whether the piece itself may try to go there
                    (it may still be blocked); open, if not given
                harm(x, y, id) -> optional: whether the cell would hurt piece id there
                    (see boardView), which followers treat as a wall
                trailOf(id) -> optional: the cells the piece was on before, latest first
                target(id, x, y) -> what the piece would hit by moving there, or null
            Returns null if it can't be done, {attack:true, hits} for an attack, or
            {attack:false, moves:[[id, x, y], ...]} for the pieces that move and where.
                pinned(id) -> optional: whether the piece can't move (it's overloaded)
            Returns null if it can't be done, {attack:true, hits} for an attack, or
            {attack:false, moves:[[id, x, y], ...], breaks:[{id, left}, ...]} for the pieces
            that move and where, and the links that break (see above).
            If it can't be done, it's tried in the other modes, but not to attack: in follow,
            fixed then free; for a piece of yours in fixed, follow then free. Then, with
            pieces pinned, all of that again, links to them breaking if they must. */
        resolveStep: function(view, id, dx, dy, mode) {
            const modes = [mode, ...(mode === 'follow' ? ['fixed', 'free'] :
                    mode === 'fixed' && this.pieces.get(id)?.owner === 'player' ? ['follow', 'free'] : [])],
                attempt = breaking => {
                    for (const [i, m] of modes.entries()) {
                        const r = this._resolveStep(view, id, dx, dy, m, breaking);
                        if (r && !(i > 0 && r.attack)) return r;
                    }
                    return null;
                };
            return attempt(false) ?? (view.pinned ? attempt(true) : null);
        },
        
        /*  resolveStep, in mode alone; with breaking, links between what goes and what stays
            (for pinned pieces) may break. @private */
        _resolveStep: function(view, id, dx, dy, mode, breaking = false) {
            const {posOf, kidsOf, parentOf, open, target} = view,
                pinned = view.pinned ?? (() => false),
 range = this.gameMap.rules.linkRange,
                dist = (a, b) => this._dist(a, b),
                [px, py] = posOf(id),
                [tx, ty] = this._stepOn(view, px, py, dx, dy);
            
            // The pieces that may move: the piece and what's below it, or in follow, its
            // whole tree, from the top.
            let top = id;
            if (mode === 'follow') {
                while (parentOf(top) != null) top = parentOf(top);
            }
            const pieces = [top];
            for (let i = 0; i < pieces.length; i++) pieces.push(...kidsOf(pieces[i]));
            
            // The piece itself must be able to go there, or hit what's there.
            const own = target(id, tx, ty);
            if (!own && !(view.passable ?? open)(tx, ty)) return null;
            
            // Attacks
            const hits = [];
            for (const gid of mode === 'fixed' ? pieces : [id]) {
                const [gx, gy] = posOf(gid),
                    hit = target(gid, ...this._stepOn(view, gx, gy, dx, dy));
                if (hit) hits.push(hit);
            }
            if (hits.length) return {attack:true, hits};
            if (pinned(id)) return null;
            
            // What goes: the piece's part of the tree, short of pinned pieces (which stay,
            // with what's beyond them), in the same order (the top first).
            const inTree = new Set(pieces), goes = new Set([id]);
            for (const q = [id]; q.length;) {
                const n = q.pop();
                for (const m of [...kidsOf(n), parentOf(n)]) {
                    if (m != null && inTree.has(m) && !goes.has(m) && !pinned(m)) {
                        goes.add(m);
                        q.push(m);
                    }
                }
            }
            const going = pieces.filter(g => goes.has(g)),
                stays = new Set(pieces.filter(g => !goes.has(g)));
            
            // Where each piece ends up
            const dest = gid => {
                    const [gx, gy] = posOf(gid);
                    return this._stepOn(view, gx, gy, dx, dy);
                },
                linkOk = (from, to, fromAfter, toAfter) => {
                    const d = dist(fromAfter, toAfter);
                    return d <= range || d < dist(from, to);
                },
                after = mode === 'follow' ? this._follow(view, id, going, dest, linkOk, stays, breaking) :
                    this._shift(view, going, dest, mode, stays);
            if (!after) return null;
            for (const gid of stays) after.set(gid, posOf(gid));
            
            // Links: none may end out of range unless it got shorter (or, breaking, one
            // between what goes and what stays, which breaks).
            const above = parentOf(top), breaks = [];
            if (above != null && !linkOk(posOf(top), posOf(above), after.get(top), posOf(above))) {
                return null;
            }
            for (const gid of pieces) {
                for (const kid of kidsOf(gid)) {
                    if (!linkOk(posOf(gid), posOf(kid), after.get(gid), after.get(kid))) {
                        if (!breaking || stays.has(gid) === stays.has(kid)) return null;
                        breaks.push({id:kid, left:stays.has(kid) ? kid : gid});
                    }
                }
            }
            const moves = [];
            for (const gid of going) {
                const [x, y] = after.get(gid), [ox, oy] = posOf(gid);
                if (x !== ox || y !== oy) moves.push([gid, x, y]);
            }
            // (Not where a piece of them is kept out, nor a climb onto what can't be climbed)
            if (moves.some(([gid, x, y]) => {
                const q = this.pieces.get(gid);
                return this.keptOut(q, x, y) || this.climbBarred(q, ...posOf(gid), x, y);
            })) return null;
            return {attack:false, moves, breaks};
        },
        
        /*  Fixed and free: the pieces that move go by the same step; in free, only the piece
            and those dragged. Returns where each piece of the subtree ends up, or null if a
            piece that moves can't land. @private */
        _shift: function(view, subtree, dest, mode, stays = new Set()) {
            const {posOf, kidsOf, occupant, open} = view,
                range = this.gameMap.rules.linkRange,
                dist = (a, b) => this._dist(a, b),
                moving = new Set(mode === 'free' ? [subtree[0]] : subtree);
            if (mode === 'free') {
                for (const gid of subtree) {
                    if (moving.has(gid)) {
                        for (const kid of kidsOf(gid)) {
                            if (!stays.has(kid) && dist(dest(gid), posOf(kid)) > range) moving.add(kid);
                        }
                    }
                }
            }
            const after = new Map();
            for (const gid of subtree) {
                after.set(gid, moving.has(gid) ? dest(gid) : posOf(gid));
                if (moving.has(gid)) {
                    const [x, y] = dest(gid),
                        o = occupant(x, y);
                    if (!open(x, y) || !this.roomFor(this.pieces.get(gid), x, y) ||
                        (o !== undefined && !moving.has(o))) return null;
                }
            }
            return after;
        },
        
        /*  Follow: the lead goes to dest; the others each stay or move a cell, so that no
            two end on the same cell, none ends where a piece outside the swarm is or on a
            cell that would hurt it (view.harm; unless it's there already), no two followers trade cells
            (a piece the lead steps onto may take the lead's), and no link ends out of
            range unless it got shorter. A search finds such an arrangement, if there's one
            (it gives up after FOLLOW_TRIES tries): working out from the lead along links
            (down to its children, up to its parent, and on), each piece tries first the
            cells it would rather take, then the others, and if that leaves no way on for a
            piece after it, the next. A piece would rather keep its link to the one it was
            reached from (its guide) in range, then follow it in its footsteps: the cell
            the guide just left, then its trail, the furthest along them, not going back
            along them (or, off them, nearest the latest of them), then stay put. Pieces that
            stay (stays: pinned, and what's beyond them) are where they are, in the way as
            pieces outside the swarm are; links to them count too, unless breaking. Returns
            where each piece ends up, or null if there's no such arrangement. @private */
        _follow: function(view, lead, pieces, dest, linkOk, stays = new Set(), breaking = false) {
            const {posOf, kidsOf, parentOf, occupant, open} = view,
                harm = view.harm ?? (() => false),
                trailOf = view.trailOf ?? (() => []),
                range = this.gameMap.rules.linkRange,
                dist = (a, b) => this._dist(a, b),
                inTree = new Set(pieces),
                keyOf = ([x, y]) => x + ',' + y,
                same = (a, b) => a[0] === b[0] && a[1] === b[1],
                to = dest(lead),
                after = new Map([[lead, to]]),
                claimed = new Map([[keyOf(to), lead]]),
                top = pieces[0],
                above = parentOf(top),
                // (No link above to keep: none, or to a piece that stays, while breaking)
                aboveFree = above == null || (breaking && stays.has(above)),
                // The pieces each is linked to in the swarm
                linksOf = gid => {
                    const par = parentOf(gid);
                    return [...kidsOf(gid), ...(par != null && inTree.has(par) ? [par] : [])];
                };
            {
                const o = occupant(...to);
                if (!open(...to) || !this.roomFor(this.pieces.get(lead), ...to) ||
                    (o !== undefined && o !== lead && !inTree.has(o))) return null;
            }
            
            // The order: out from the lead along links, each with its guide
            const order = [lead], guideOf = new Map();
            for (let i = 0; i < order.length; i++) {
                for (const n of linksOf(order[i])) {
                    if (n !== lead && !guideOf.has(n) && !stays.has(n)) {
                        guideOf.set(n, order[i]);
                        order.push(n);
                    }
                }
            }
            
            // The cells gid may end on, those it would rather take first (once its guide has
            // gone).
            const choicesOf = gid => {
                    const guide = guideOf.get(gid),
                        from = posOf(guide),
                        gto = after.get(guide),
                        here = posOf(gid),
                        cells = [...(same(from, gto) ? [] : [from]), ...trailOf(guide)],
                        steps = cells.map(keyOf),
                        stepOf = c => {
                            const i = steps.indexOf(keyOf(c));
                            return i < 0 ? steps.length : i;
                        },
                        at = stepOf(here),
                        latest = cells[0] ?? gto,
                        out = [];
                    [[0, 0], ...pkg.hex.dirs].forEach(([dx, dy], i) => {
                        const c = i ? this._stepOn(view, here[0], here[1], dx, dy) : here,
                            o = occupant(...c);
                        if (open(...c) && (i === 0 || (!harm(...c, gid) && this.roomFor(this.pieces.get(gid), ...c))) &&
                            (o === undefined || inTree.has(o)) && !same(c, to)) {
                            const step = stepOf(c);
                            out.push({c, key:[
                                linkOk(here, from, c, gto) ? 0 : 1,
                                step <= at && step < steps.length ? step : steps.length + dist(c, latest),
                                i
                            ]});
                        }
                    });
                    return out.sort((a, b) => before(a.key, b.key) ? -1 : before(b.key, a.key) ? 1 : 0).map(o => o.c);
                },
                // Whether gid may end on c, given where those before it go.
                fits = (gid, c) => {
                    const here = posOf(gid),
                        o = occupant(...c);
                    if (claimed.has(keyOf(c))) return false;
                    // No trading cells, but with the lead
                    if (o !== undefined && o !== gid && o !== lead && after.has(o) && same(after.get(o), here)) {
                        return false;
                    }
                    for (const n of linksOf(gid)) {
                        if (stays.has(n)) {
                            if (!breaking && !linkOk(here, posOf(n), c, posOf(n))) return false;
                        } else if (after.has(n)) {
                            if (!linkOk(here, posOf(n), c, after.get(n))) return false;
                        } else {
                            // n can get no nearer than a step: can it still make it?
                            const d = dist(c, posOf(n)) - 1;
                            if (d > range && d >= dist(here, posOf(n))) return false;
                        }
                    }
                    return gid !== top || aboveFree || linkOk(here, posOf(above), c, posOf(above));
                };
            if (lead === top && !aboveFree && !linkOk(posOf(lead), posOf(above), to, posOf(above))) {
                return null;
            }
            
            let tries = FOLLOW_TRIES;
            const place = i => {
                if (i === order.length) return true;
                const gid = order[i];
                for (const c of choicesOf(gid)) {
                    if (tries-- <= 0) return false;
                    if (fits(gid, c)) {
                        after.set(gid, c);
                        claimed.set(keyOf(c), gid);
                        if (place(i + 1)) return true;
                        after.delete(gid);
                        claimed.delete(keyOf(c));
                    }
                }
                return false;
            };
            return place(1) ? after : null;
        },
        
        /*  Whether pieces a and b (ids), next to each other and on the same side, can swap
            cells on view: every link either has ends in range after, or got shorter, and it
            isn't a climb (see Terrain.isClimb: it would be one without a check). What's
            linked to them stays where it is. */
        swapOk: function(view, a, b) {
            const {posOf, kidsOf, parentOf} = view,
                range = this.gameMap.rules.linkRange,
                dist = (p, q) => this._dist(p, q),
                pa = posOf(a), pb = posOf(b),
                after = id => id === a ? pb : id === b ? pa : posOf(id);
            // (Not an overloaded piece: it can't move. Not a climb for either of them: see
            // Swimming.climbRiseOf.)
            const pieceA = this.pieces.get(a), pieceB = this.pieces.get(b);
            if (!this.adjacent({x:pa[0], y:pa[1]}, {x:pb[0], y:pb[1]}) || view.pinned?.(a) || view.pinned?.(b) ||
                this.isClimb(this.climbRiseOf(...pa, ...pb, this.heightOf(pieceA)), pieceA) ||
                this.isClimb(this.climbRiseOf(...pb, ...pa, this.heightOf(pieceB)), pieceB) ||
                !this.roomFor(this.pieces.get(a), ...pb) || !this.roomFor(this.pieces.get(b), ...pa)) return false;
            for (const id of [a, b]) {
                const par = parentOf(id);
                for (const other of [...kidsOf(id), ...(par != null ? [par] : [])]) {
                    const d = dist(after(id), after(other));
                    if (d > range && d >= dist(posOf(id), posOf(other))) return false;
                }
            }
            return true;
        },
        
        /*  What piece p carries on its feet walking out of (x, y), taken from what lies there
            (see Terrain.takeFluids; a pool laid down too): the trackedLiquid rule's mL (of
            ml, what lies there that it can carry: its liquid, and the loose materials that
            stain, drawn where they lie (with a spill: dirt; not gravel or ice, nor a crust
            or residue, see Liquids.isDeposit: salt crust, dried blood); and height,
            how tall p is: see Characters.heightOf) of that, each part in its share; and from a
            surface that tracks a loose material (mud, dirt: see environs.json5) with none of
            it lying there (a dirt floor's mud), as much of it again as it carries, from the
            floor itself. Returns what it carries, {part:mL}, or null: nothing. See trackOn. */
        pickUpTrack: function(p, x, y) {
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
            this._leaveCell(a);
            this._leaveCell(b);
            a.x = bx;
            a.y = by;
            b.x = ax;
            b.y = ay;
            // (Across a bridge to another map: each in the other's map now)
            this.placed(a);
            this.placed(b);
            this.gameMap.board.set(this.key(a.x, a.y), a.id);
            this.gameMap.board.set(this.key(b.x, b.y), b.id);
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
            with drops, any lower, into a pit or off a ledge, which hurts: see jumpDamage),
            and since nothing linked to it moves, each of its links must end in range. With
            overGaps, only jumps over cells it couldn't stand on (not open: holes, say),
            where walking would take the long way round: enemies jump only those, since in
            open ground a jump is no quicker and leaves the piece sitting out a turn. */
        jumpCells: function(view, id, overGaps = false, drops = false) {
            const {posOf, kidsOf, parentOf, occupant, open} = view,
                range = this.gameMap.rules.linkRange,
                dist = (a, b) => this._dist(a, b),
                [px, py] = posOf(id),
                piece = this.pieces.get(id),
                // (Not from a surface that says so: mud, water. See Terrain.surfaceAt. Nor an
                // overloaded piece, or one lying prone: see Prone.js.)
                high = this.jumpHeightOf(piece),
                stuck = this.surfaceAt(px, py)?.noJump || view.pinned?.(id) || this.isProne(piece),
                par = parentOf(id),
                linked = [...kidsOf(id), ...(par != null ? [par] : [])].map(posOf),
                out = [];
            for (const {x, y, over} of stuck ? [] : this.jumpsFrom(px, py)) {
                if (this.jumpClears(high, px, py, over, occupant) && !(overGaps && over.some(([ox, oy]) => open(ox, oy))) &&
                    open(x, y) && occupant(x, y) === undefined &&
                    (rise => !this.isClimb(rise, piece) || (drops && rise < 0))(this.climbRiseOf(px, py, x, y, this.heightOf(piece))) &&
                    this.roomFor(piece, x, y) && !this.keptOut(piece, x, y) && linked.every(q => dist([x, y], q) <= range)) {
                    out.push({x, y});
                }
            }
            return out;
        },
        
        /*  The cells piece id could come down on on view with leap (see Traits.leapOf; range,
            how many hexes), [{x, y}]: by any way through the air no longer than that, over
            anything but a wall (or what's too near its map's ceiling to go over), and it
            has to be able to stand there: open, with no piece, and room for it; however
            high or low that is. As with a jump, what it's linked to must stay in range, and
            not lying prone. */
        leapCells: function(view, id, leap) {
            const {posOf, kidsOf, parentOf, occupant, open} = view,
                piece = this.pieces.get(id), from = posOf(id),
                range = this.gameMap.rules.linkRange,
                par = parentOf(id),
                linked = [...kidsOf(id), ...(par != null ? [par] : [])].map(posOf),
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
                        if (open(x, y) && occupant(x, y) === undefined && !this.keptOut(piece, x, y) &&
                            linked.every(q => this._dist([x, y], q) <= range)) out.push({x, y});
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
        jumpOffsets: function() {
            const dirs = pkg.hex.dirs;
            return dirs.flatMap(([ax, ay], i) => {
                const [bx, by] = dirs[(i + 1) % 6];
                return [
                    {dx:2 * ax, dy:2 * ay, over:[[ax, ay]]},
                    {dx:ax + bx, dy:ay + by, over:[[ax, ay], [bx, by]]}
                ];
            });
        },
        
        /*  The jumps from (x, y), [{x, y, over}]: where each lands, and the cells ([[x, y],
            ...]) it passes over (see jumpOffsets), each a step on from the last (see
            Terrain.step: through a bridge too). A jump between two cells goes over both,
            and is one only if it lands on the same cell by either (near the end of a
            bridge's face, it might not). */
        jumpsFrom: function(x, y) {
            const out = [];
            for (const {over} of this.jumpOffsets()) {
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
                return (this.jumpTop(x, y) - from) / pkg.TERRAIN_STEPS_PER_METER + (q ? this.heightOf(q) : 0) <= high + 1e-6;
            });
        },
        
        /*  Jumps piece p to (x, y), if it can (jumpCells, with drops if given; an enemy won't
            land where it could well die: see Risks.riskAt). It lands on the tiles there, and is exhausted for the
            jumpExhaustion rule's turns more (see Effects.js); dropping more than a step, it
            takes the fall's damage (see jumpDamage), logged. (Its action is the caller's to
            spend.) */
        jumpPiece: function(p, x, y, drops = false) {
            let done = false;
            const cells = this.jumpCells(this.boardView(p.owner !== 'player' ? p : null, true), p.id, false, drops);
            if (cells.some(c => c.x === x && c.y === y)) {
                const hp = this.jumpDamage(p, x, y), height = -this.climbRiseOf(p.x, p.y, x, y, this.heightOf(p)),
                    // (In sight where it jumped from: its landing's told even out of sight, see
                    // Combat.whoOf)
                    seen = this.inSight(p.x, p.y);
                this.applyMoves(p, [[p.id, x, y]], true);
                this.addEffect(p, EFFECT_EXHAUSTED, this.statRule('jumpExhaustion', p));
                this.fx(x, y, 'jump', '--place-ink', {});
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
                out = this.jumpCells(this.boardView(), p.id, false, true);
            }
            return out;
        },
        canJump: function(p) {return this.jumpTargets(p).length > 0;},
        playerJump: function(p, x, y) {
            return this.doAction(p, this.jumpTargets(p).some(c => c.x === x && c.y === y), null,
                () => this.jumpPiece(p, x, y, true));
        },
        
        /*  A view of the board as it is, for resolveStep. With avoid (a piece), where it
            would hurt that piece counts as closed (see Risks.hurtsAt: Maynard, 12-12), or
            with lethal, only where it could well die (see Risks.riskAt). Followers treat
            where it would hurt them as a wall, each by its own risks: an enemy, or with
            lethal, only where it could well die (see harmTo). */
        boardView: function(avoid = null, lethal = false) {
            const kids = new Map(),
                // (Your pieces that are overloaded, or sleeping: see Items.isOverloaded, and
                // Needs.js, Sleep)
                overloaded = new Set(this.piecesOf('player').filter(p => this.isOverloaded(p) || this.isSleeping(p))
                    .map(p => p.id)),
                harmTo = this.harmTo(),
                hurts = (x, y) => harmTo(avoid, x, y, lethal);
            for (const p of this.mapPieces()) {
                if (p.parentId) {
                    if (!kids.has(p.parentId)) kids.set(p.parentId, []);
                    kids.get(p.parentId).push(p.id);
                }
            }
            return {
                posOf: id => {
                    const p = this.pieces.get(id);
                    return [p.x, p.y];
                },
                kidsOf: id => kids.get(id) ?? [],
                pinned: id => overloaded.has(id),
                trailOf: id => this.pieces.get(id).trail,
                parentOf: id => this.parent(this.pieces.get(id))?.id ?? null,
                occupant: (x, y) => this.gameMap.board.get(this.key(x, y)),
                open: avoid ? (x, y) => this.isOpen(x, y) && !hurts(x, y) : (x, y) => this.isOpen(x, y),
                harm: (x, y, id) => {
                    const p = id != null ? this.pieces.get(id) : avoid;
                    return !!p && harmTo(p, x, y, lethal || p.owner !== 'player');
                },
                target: (id, x, y) => {
                    // (Not a fixture: only Attack hits one, see Fixtures.canBreakFixture; but
                    // a creature generator you know of, which a piece of yours steps into to
                    // attack it, as an enemy (Maynard, 12-11: see Spawners.js). Not a piece
                    // too far up or down to reach: see Attacks.meleeReaches.)
                    const g = this.pieces.get(id),
                        t = this.pieceAt(x, y),
                        wall = this.wallAt(x, y),
                        f = t || wall ? null : this.fixtureAt(x, y);
                    let hit = null;
                    if (t && t.owner !== g.owner) {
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
        
        /*  Adds the cell piece g is leaving to its trail, the cells it was on, latest first,
            as many as the link range (Follow walks them). A jump starts it afresh, since
            the cells aren't next to each other. A new array, so a copy of the piece
            (exportToObj) doesn't change with it. @private */
        _leaveCell: function(g, jump=false) {
            g.trail = jump ? [] : [[g.x, g.y], ...g.trail].slice(0, this.gameMap.rules.linkRange);
        },
        
        
        // ---- Teleporters ----
        /*  Piece p of yours steps into (x, y), if that's a teleporter next to it (see
            Teleporters.js): it goes through, alone, its links broken (to its parent and
            what's linked below it), to where it lands, if it has the points for the step
            (onto the teleporter's floor) and isn't overloaded, and somewhere will do.
            Returns null if (x, y) isn't a teleporter next to it (a step there is something
            else), or whether it went (not if it's off: a wall). To another map, that map is
            made first if it isn't in play yet (see Game.mapFor), and becomes the current
            one (the piece's: see Game.Maps in play). The map is made round the destination
            first (see Sight.lookouts), so what's there is known. Kept as teleported, for the
            view (see takeTeleported). An open altar is one too (Maynard, 12-20: see
            Prayer.portalAt), for an action, to beside the altar it opens onto, if that's
            sanctified (else the way's closed, said so: see Prayer.farSanctified). */
        teleportStep: function(p, x, y) {
            const t = p?.owner === 'player' ? this.teleporterAt(x, y) ?? this.portalAt(x, y) : null,
                i = t ? this.neighbors(p.x, p.y).findIndex(([nx, ny]) => nx === x && ny === y) : -1;
            if (i < 0) return null;
            const [dx, dy] = pkg.hex.dirs[i],
                // (Into an altar, an action: it's in the way, no step onto it)
                cost = t.altar ? this.actionCost(p) : this.moveCost(p, {moves:[[p.id, x, y]]});
            if (!t.on || !this.canAfford(p, cost) || this.isOverloaded(p)) return false;
            if (t.altar && !this.farSanctified(t)) {
                this.fx(x, y, i18n('fx-altar-closed-far'), '--miss', {});
                return false;
            }
            // (From its map, which may be another than p's: one bridged to it)
            const source = this.maps.get(t.mapId) ?? this.gameMap,
                target = t.to.map === null || t.to.map === source.id ? source : this.mapFor(t.to.map),
                dest = target?.teleporterDest(t);
            if (!dest) return false;
            // What goes (see Teleporters.js, carries): the piece alone, or with everything
            // linked below it ("tree")
            return this.doAction(p, true, () => cost, () => {
                if (this.sendTo(p, t.carries === 'tree' ? this.group(p) : [p], target, dest, dx, dy, t.look)) return true;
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
            // Its link above breaks, and so does every link that doesn't go with it or
            // ends up too long (alone, all of them: see Teleporters.js)
            const range = target.rules.linkRange,
                cut = [...group, ...this.children(p).filter(q => !group.includes(q))].filter(q => {
                    if (q === p) return !!q.parentId;
                    const parent = this.pieces.get(q.parentId);
                    return landed.has(q) !== landed.has(parent) ||
                        (landed.has(q) && this._dist(landed.get(q), landed.get(parent)) > range);
                });
            for (const q of cut) q.parentId = null;
            if (cut.length) this.recomputeRanks();
            const from = [p.x, p.y],
                was = this.gameMap;
            // (Into another map: it's the current one now, the piece's: see Game.Maps in
            // play)
            this.gameMap = target;
            this.applyMoves(p, [...landed].map(([q, [lx, ly]]) => [q.id, lx, ly]), 'teleport');
            for (const q of landed.keys()) this.fx(q.x, q.y, q === p ? i18n(look ? 'fx-' + look : 'fx-teleported') : '', '--place-ink', {});
            this.logCombat({kind:'teleport', a:this.whoOf(p), links:cut.length, carried:landed.size - 1, ...look ? {look} : {}});
            // (Into another map: its name, over it, and in the log; and the maps bridged
            // to it are in play, see Game.makeBridged)
            if (target !== was) {
                this.makeBridged();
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
        
        /*  Breaks the links resolveStep says must break (breaks: [{id, left}]): each piece
            id is cut loose from its parent, and the one left behind (overloaded, or what's
            beyond it) says so. Counted in leftBehind (see AutoPilot). */
        breakLinks: function(breaks = []) {
            for (const {id, left} of breaks) {
                const p = this.pieces.get(id), q = this.pieces.get(left);
                if (p) p.parentId = null;
                if (q) this.fx(q.x, q.y, i18n('fx-left-behind'), '--dmg', {});
                if (q) this.logCombat({kind:'left', d:this.whoOf(q)});
                this.leftBehind = (this.leftBehind ?? 0) + 1;
            }
            if (breaks.length) this.recomputeRanks();
        },
        
        /*  Puts the pieces that move where resolveStep says (or where piece jumps to, with
            jump; or goes through a teleporter to, with jump 'teleport'), to be animated.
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
                if (jump !== 'teleport') this.motionFx(g, [g.x, g.y], [x, y], jump);
                this._leaveCell(g, jump);
                g.x = x;
                g.y = y;
                // (Through a bridge or a teleporter to another map: in that map now)
                this.placed(g);
                this.gameMap.board.set(this.key(x, y), g.id);
            });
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
