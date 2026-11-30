/*  The "squad" enemy AI. Each squad (an enemy link tree) gets as many actions as its
    highest rank, and — like the player — each piece may act at most once. Squads near the
    player (planRange) plan their whole turn with a small beam search over sequences of
    single-piece actions (moving a piece carries everything linked below it), scored by
    the damage they can expect to deal (each strike's hit chance and damage odds, and the
    chances of a kill: see Combat.js) and how exposed the squad is when the turn ends.
    That lets them carry a piece into reach, strike with it, then pull it back out of
    reach by moving an ancestor. Shut doors they can open (Fixtures.stepOpens: not barred
    ones) are on their paths, and opening one is an action they plan. So are barriers
    they can break (see Game.barrierAt: a solid tile, a barricade, a barred
    door; not a chest), at the cost of the hits it would take, and striking one on the way
    is an action they plan (and do, marching, when nothing else gets them closer).
    
    Odds go by where the plan puts the pieces: footing (each one's floor: see
    Solids.js) and flanking (see Combat.flanking: a player piece's, by the squad where the
    plan has it and the other enemies), so a squad sets up a flank before it strikes and
    keeps out of water to fight. How exposed a piece is at the end is the damage the
    player's pieces next to it could be expected to do to it next turn, with its footing
    and their flanking of it (exposeHit), and the chance of losing it and what's linked
    below it (expose); and it's worth having player pieces flanked at the end
    (flankSetup), and poor footing within 2 steps of one costs (footing).
    
    A plan that goes stale as it's carried out (a strike kills its target, so the next
    attack there would be a step) is made again from there. Far-away squads just march as
    a block. */
(pkg => {
    'use strict';
    
    const {
        attrs:{num},
        hexDist, euclid2, PIECE_TYPES
    } = pkg,
        
        // The movement modes squads plan with near the player (see expand, in planSquad).
        PLAN_MODES = ['fixed', 'free'];
    
    pkg.SquadAI = new JS.Class('SquadAI', pkg.EnemyAI, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            ATTRS:[
                num('planRange', 6, 1, 30),        // squads whose nearest piece is within this many steps plan their turn
                num('beam', 12, 1, 100),           // plans kept per search step
                num('hit', 10, 0, 100),            // value of each HP of damage a strike can be expected to do to a player piece
                num('killPer', 6, 0, 100),         // extra value per player piece destroyed (incl. pieces linked below it), times the chance
                num('coreHit', 15, 0, 100),        // extra value per HP of damage to the player's core
                num('coreKill', 1000, 0, 10000),   // destroying the core, times the chance
                // caution: penalty per piece (incl. pieces linked below) the player can be
                // expected to destroy next turn, and per HP of damage it can be expected to do
                num('expose', 12, 0, 50),
                num('exposeHit', 3, 0, 50, 0.1),
                // bonus per point of defence the squad's flanking takes from a player piece at the end
                num('flankSetup', 0.5, 0, 10, 0.1),
                // caution: penalty per point of defence a piece's floor takes, ending within 2
                // steps of a player piece
                num('footing', 1, 0, 10, 0.1),
                num('patience', 2, 1, 20),         // turns without a hit before a nearby squad stops minding exposure
                num('poise', 1, 0, 10, 0.1),       // bonus for a piece ending exactly 2 steps away (can strike next turn, can't be hit)
                num('approach', 0.5, 0, 10, 0.1),  // penalty per step of distance for pieces further away
                num('jump', 0.5, 0, 10, 0.1),      // cost of a jump: the piece is exhausted (no points back next turn), worth a step of approach
                num('jumpClose', 1, 0, 10)         // pieces this close (steps) to a player piece don't jump when planning
            ]
        },
        
        // Methods /////////////////////////////////////////////////////////////
        // Each squad, nearest the player first.
        takeTurn: function() {
            let players = this.game.piecesOf('player');
            // (Without enemies there's nothing to plan, so no distances to work out.)
            if (players.length && this.game.piecesOf('enemy').length) {
                // (Through the doors they'd open: see Fixtures.stepOpens.)
                const field = this.game.distanceField(players, 30, true, this.game.piecesOf('enemy')),
                    fd = p => field.get(this.game.key(p.x, p.y)) ?? Infinity,
                    front = squad => Math.min(...squad.map(fd)),
                    roots = this.game.piecesOf('enemy').filter(e => !this.game.parent(e)),
                    // the most actions a squad has the points for
                    budgetOf = squad => squad.reduce((n, g) => n + Math.floor(g.ap / this.game.actionCost(g)), 0);
                roots.sort((a, b) => front(this.game.group(a)) - front(this.game.group(b)));
                for (const root of roots) {
                    if (this.game.over) return;
                    if (this.game.pieces.has(root.id)) {
                        players = this.game.piecesOf('player');
                        if (!players.length) return;
                        this.game.endAction();
                        this.game.track = root.id;
                        const squad = this.game.group(root),
                            budget = budgetOf(squad);
                        if (!budget) continue;
                        if (front(squad) <= this.attrs.planRange) {
                            // Patience: the longer a nearby squad goes without landing a hit, the
                            // less it cares about exposure, so it can't hang back forever.
                            const idle = root.idle || 0,
                                caution = Math.max(0, 1 - idle / Math.max(1, this.attrs.patience)),
                                hpBefore = this.game.piecesOf('player').reduce((a, q) => a + this.game.hpOf(q), 0),
                                nBefore = this.game.piecesOf('player').length;
                            let plan = this.planSquad(squad, budget, field, caution),
                                next = 0,
                                fresh = true,
                                ok = true;
                            while (ok && next < plan.length && !this.game.over) {
                                const a = plan[next++],
                                    pc = this.game.pieces.get(a.id),
                                    planned = a.swap || a.jump || a.open || a.break,
                                    m = pc && !planned ?
                                        this.game.findMove(pc, pc.x + a.dx, pc.y + a.dy, a.mode) : null;
                                if (m && !m.attack !== !a.attack) {
                                    // Stale: plan the rest of the turn again, from here (unless
                                    // the plan was only just made, which would go round again).
                                    ok = !fresh && this.game.pieces.has(root.id);
                                    if (ok) {
                                        const rest = this.game.group(root);
                                        plan = this.planSquad(rest, budgetOf(rest), field, caution);
                                        next = 0;
                                        fresh = true;
                                    }
                                } else {
                                    ok = this.carryOut(a, pc, m);
                                    fresh = false;
                                    if (ok) this.game.endAction();
                                }
                            }
                            if (this.game.over) return;
                            const hit = this.game.piecesOf('player').length < nBefore ||
                                this.game.piecesOf('player').reduce((a, q) => a + this.game.hpOf(q), 0) < hpBefore;
                            if (this.game.pieces.has(root.id)) root.idle = hit ? 0 : idle + 1;
                        } else {
                            this.marchSquad(root, field);
                        }
                    }
                }
            }
        },
        
        /*  Carries out planned action a (see planSquad) with piece pc, if it has the points
            for it and it can: m is the move, for a step or an attack (Game.findMove).
            Returns whether it did. */
        carryOut: function(a, pc, m) {
            let done = false;
            if (a.swap) {
                const other = this.game.pieces.get(a.swap);
                done = this.game.canAfford(pc) && this.game.canAfford(other) && this.game.swapOk(this.game.boardView(), pc.id, other.id);
                if (done) {
                    this.game.swapPieces(pc, other);
                    this.game.spend(pc);
                    this.game.spend(other);
                }
            } else if (a.jump) {
                done = this.game.canAfford(pc) && this.game.jumpPiece(pc, ...a.jump);
                if (done) this.game.spend(pc);
            } else if (a.open) {
                done = !!pc && this.game.enemyStepAction(pc, pc.x + a.dx, pc.y + a.dy);
            } else if (a.break) {
                done = !!pc && this.game.enemyBreak(pc, pc.x + a.dx, pc.y + a.dy);
            } else if (m) {
                const cost = this.game.moveCost(pc, m);
                done = this.game.canAfford(pc, cost) && this.game.act(pc, pc.x + a.dx, pc.y + a.dy, a.mode);
                if (done && this.game.pieces.has(pc.id)) this.game.spend(pc, cost);
            }
            return !!done;
        },
        
        // Far from the player: step the squad one cell along the shortest path (see
        // distanceField), keeping its shape (fixed) if that gets it closer, or else letting
        // it give (follow, then free) to get through tight places. If no step gets it closer
        // (a line of holes in the way, say), a piece next to a shut door on the way opens
        // it, or else one of its pieces jumps, if that gets
        // the squad's nearest piece closer, or else its pieces closer in all: so the rest
        // can follow the first over. Only with the action points for it: a leader without
        // them doesn't step, but the others may jump.
        marchSquad: function(root, field) {
            const players = this.game.piecesOf('player'),
                fd = p => field.get(this.game.key(p.x, p.y)) ?? Infinity,
                members = this.game.group(root),
                cur = Math.min(...members.map(fd)),
                t = players.reduce((b, q) => hexDist(root, q) < hexDist(root, b) ? q : b);
            let best = null,
                bestKey = [cur, hexDist(root, t) * 1000 + euclid2(root, t)];
            for (const mode of this.game.canAfford(root) ? ['fixed', 'follow', 'free'] : []) {
                for (const m of this.game.legalMoves(root, mode)) {
                    if (!m.attack && this.game.canStep(root, m.dx, m.dy, true, mode) && this.game.canAfford(root, this.game.moveCost(root, m))) {
                        const moved = new Map(m.moves.map(([id, x, y]) => [id, [x, y]])),
                            k = [
                                Math.min(...members.map(g => {
                                    const [x, y] = moved.get(g.id) ?? [g.x, g.y];
                                    return field.get(this.game.key(x, y)) ?? Infinity;
                                })),
                                hexDist(m, t) * 1000 + euclid2(m, t)
                            ],
                            better = cur !== Infinity
                                ? (k[0] < bestKey[0] || (k[0] === bestKey[0] && best && k[1] < bestKey[1]))
                                : (k[0] < bestKey[0] || (k[0] === Infinity && k[1] < bestKey[1]));
                        if (better) {
                            best = m;
                            bestKey = k;
                        }
                    }
                }
            }
            // No step gets it closer, but a door would, opened: a piece with the points next
            // to it opens it (the step on is a later action's), and that's all.
            let opened = false;
            if (!(best && bestKey[0] < cur) && cur !== Infinity) {
                for (const g of members) {
                    for (const [dx, dy] of pkg.hex.dirs) {
                        const d = field.get(this.game.key(g.x + dx, g.y + dy));
                        if (!opened && d !== undefined && d < fd(g) && this.game.fixtureBlocks(g.x + dx, g.y + dy) && this.game.enemyStepAction(g, g.x + dx, g.y + dy)) {
                            opened = true;
                            best = null;
                        }
                    }
                }
            }
            // Nor a jump (below), but breaking a barrier on the way would: a piece with the
            // points next to it strikes it (see Game.barrierAt).
            let broke = false;
            const breakOnWay = () => {
                for (const g of members) {
                    for (const [dx, dy] of pkg.hex.dirs) {
                        const d = field.get(this.game.key(g.x + dx, g.y + dy));
                        if (!broke && d !== undefined && d < fd(g)) broke = this.game.enemyBreak(g, g.x + dx, g.y + dy);
                    }
                }
            };
            if (!opened && !(best && bestKey[0] < cur) && cur !== Infinity) {
                // [nearest, total] after a jump of piece g to (x, y)
                const sumOf = vals => vals.reduce((a, v) => a + v, 0),
                    after = (g, x, y) => {
                        const vals = members.map(m => m === g ? field.get(this.game.key(x, y)) ?? Infinity : fd(m));
                        return [Math.min(...vals), sumOf(vals)];
                    },
                    view = this.game.boardView(true);
                let jump = null,
                    jumpKey = [cur, sumOf(members.map(fd))];
                for (const g of members) {
                    if (this.game.canAfford(g)) {
                        for (const c of this.game.jumpCells(view, g.id, true)) {
                            const k = after(g, c.x, c.y);
                            if (k[0] < jumpKey[0] || (k[0] === jumpKey[0] && k[1] < jumpKey[1])) {
                                jump = [g, c];
                                jumpKey = k;
                            }
                        }
                    }
                }
                if (jump) {
                    best = null;
                    if (this.game.jumpPiece(jump[0], jump[1].x, jump[1].y)) {
                        this.game.spend(jump[0]);
                    }
                } else {
                    breakOnWay();
                    if (broke) best = null;
                }
            }
            if (best) {
                const cost = this.game.moveCost(root, best);
                if (this.game.act(root, best.x, best.y, best.mode)) this.game.spend(root, cost);
            }
        },
        
        // Plan a squad's turn. Returns the actions to carry out in order: {id, dx, dy, mode}
        // to step ({id, dx, dy, mode, attack:true} to attack), {id, dx, dy, open:true} to
        // open the door there (see Fixtures.stepAction; the plan's steps after go through
        // it), {id, swap} to swap with another squad piece, or {id, jump:[x, y]}. Each spends the piece's action points
        // (both pieces', for a swap: see Combat.js), so a piece acts only with the points
        // for it, and may act more than once.
        //
        // Strikes aren't sure, so a plan keeps the odds of each player piece's HP it has
        // struck (hp, {id:[chance of each HP]}), and a strike is worth the HP it can be
        // expected to take (hit) and the chances of the kills it makes (killPer, coreKill;
        // a piece destroyed takes what's linked below it, so the chance a piece is still
        // there is the chance it and everything above it are). A player piece the plan is
        // sure to have destroyed is gone (its cell can be stepped into); any other is
        // still in the way, and threatening as much as it's likely to still be there.
        planSquad: function(squad, budget, field, caution = 1) {
            const A = this.attrs,
                ids = squad.map(p => p.id),
                byId = new Map(squad.map(p => [p.id, p])),
                kids = new Map(ids.map(id => [id, []]));
            for (const p of squad) {
                if (p.parentId && kids.has(p.parentId)) kids.get(p.parentId).push(p.id);
            }
            const subtree = new Map(),
                sub = id => {
                    if (!subtree.has(id)) {
                        const out = [id];
                        for (const c of kids.get(id)) out.push(...sub(c));
                        subtree.set(id, out);
                    }
                    return subtree.get(id);
                };
            ids.forEach(sub);
            const inSquad = new Set(ids);
            
            // Player pieces (static during planning), and each one's line up to its top,
            // for the chance it's still there.
            const players = this.game.piecesOf('player'),
                // (Cells by number, (x, y) -> nk(x, y), not text, as they're looked up a lot.)
                nk = (x, y) => (x + 0x8000) * 0x10000 + y + 0x8000,
                pAt = new Map(players.map(p => [nk(p.x, p.y), p])),
                pLine = new Map(players.map(p => {
                    const line = [];
                    for (let q = p; q; q = this.game.parent(q)) line.push(q.id);
                    return [p.id, line];
                })),
                fdist = (x, y) => {
                    const d = field.get(this.game.key(x, y));
                    if (d !== undefined) return d;
                    let m = Infinity;
                    for (const p of players) m = Math.min(m, hexDist(p, { x, y }));
                    return m;
                },
                initial = {
                    pos:new Map(squad.map(p => [p.id, [p.x, p.y]])),
                    ap:new Map(squad.map(p => [p.id, p.ap])),
                    hp:new Map(),
                    opened:new Set(), // the keys of the doors the plan has opened
                    gain:0,
                    actions:[]
                },
                // Whether (x, y) is open, with the doors plan st has opened
                isOpenIn = (st, x, y) => this.game.isOpen(x, y) || st.opened.has(x + ',' + y),
                occupiedBySquad = st => {
                    const m = new Map();
                    for (const [id, [x, y]] of st.pos) m.set(x + ',' + y, id);
                    return m;
                },
                // The enemy piece at (x, y) in state st: the squad's where the plan has them,
                // the others where they are (for flanking a player piece)
                // (The others' cells, once; the squad's, once for each state's positions.)
                others = new Set(this.game.piecesOf('enemy').filter(q => !inSquad.has(q.id)).map(q => nk(q.x, q.y))),
                squadCells = new WeakMap(), // st.pos -> the keys of the cells the squad is on
                enemyAt = (st, x, y) => {
                    let cells = squadCells.get(st.pos);
                    if (!cells) {
                        cells = new Set([...st.pos.values()].map(([cx, cy]) => nk(cx, cy)));
                        squadCells.set(st.pos, cells);
                    }
                    const k = nk(x, y);
                    return cells.has(k) || others.has(k);
                },
                // What being flanked by the enemies takes from player piece t's defence in st
                // (once for each state's positions)
                flanks = new WeakMap(), // st.pos -> Map(t.id -> adj)
                flankOf = (st, t) => {
                    let m = flanks.get(st.pos);
                    if (!m) flanks.set(st.pos, m = new Map());
                    if (!m.has(t.id)) m.set(t.id, this.game.flanking(t, {hostileAt:(x, y) => enemyAt(st, x, y)}).adj);
                    return m.get(t.id);
                },
                // Hit chances (0 to 1), by who strikes whom from where, with what flanking
                chances = new Map(),
                stat = new Map(), // piece id + rule -> what it comes to (they don't change while planning)
                statOf = (p, rule) => {
                    const k = p.id + rule;
                    if (!stat.has(k)) stat.set(k, this.game.statRule(rule, p));
                    return stat.get(k);
                },
                chanceOf = (a, d, at) => {
                    const k = a.id + '>' + d.id + ':' + at.a + ':' + at.d + ':' + at.flank;
                    if (!chances.has(k)) {
                        chances.set(k, this.game.hitChance(a, d, {
                            ...at, accuracy:statOf(a, 'meleeAccuracy'), defence:statOf(d, 'defence')
                        }) / 100);
                    }
                    return chances.get(k);
                },
                // whether piece id has the points for an action costing cost in state st
                costs = new Map(squad.map(p => [p.id, this.game.actionCost(p)])),
                can = (st, id, cost=costs.get(id)) => st.ap.get(id) >= cost,
                // st's action points once piece id (and other, for a swap) spends cost
                spent = (st, id, cost=costs.get(id), other) => {
                    const ap = new Map(st.ap);
                    ap.set(id, ap.get(id) - cost);
                    if (other !== undefined) ap.set(other, ap.get(other) - costs.get(other));
                    return ap;
                },
                // the odds of player piece id's HP in state st ([h]: the chance it has h): as it
                // is (in whole points, as it's shown), if the plan hasn't struck it (made once)
                hpNow = new Map(players.map(p => {
                    const hp = this.game.hpShown(p);
                    return [p.id, Object.assign(Array(hp + 1).fill(0), {[hp]:1})];
                })),
                hpOdds = (st, id) => st.hp.get(id) ?? hpNow.get(id),
                // the chance player piece id is still there in state st (once for each state's
                // HP odds)
                thereIn = new WeakMap(), // st.hp -> Map(id -> chance)
                there = (st, id) => {
                    let m = thereIn.get(st.hp);
                    if (!m) thereIn.set(st.hp, m = new Map());
                    let c = m.get(id);
                    if (c === undefined) m.set(id, c = pLine.get(id).reduce((n, q) => n * (1 - hpOdds(st, q)[0]), 1));
                    return c;
                },
                livePlayerAt = (st, x, y) => {
                    const p = pAt.get(nk(x, y));
                    return p && there(st, p.id) > 1e-9 ? p : null;
                },
                // what the chances of destroying player pieces are worth in state st
                killValue = st => players.reduce((v, p) => v + (1 - there(st, p.id)) * (A.killPer + (p.id === this.game.playerCoreId ? A.coreKill : 0)), 0),
                // piece id's strikes on player piece t in state st (from where it is, with t's
                // flanking then): {chance (0 to 1), odds (Combat.damageOdds), mean (damage a
                // hit does)}
                odds = new Map(),
                oddsOf = (a, d) => {
                    const k = a.id + '>' + d.id;
                    if (!odds.has(k)) {
                        const o = this.game.damageOdds(a, d);
                        odds.set(k, {odds:o, mean:o.reduce((s, c, n) => s + c * n, 0)});
                    }
                    return odds.get(k);
                },
                strikes = new Map(),
                strikeOn = (st, id, t) => {
                    const a = st.pos.get(id), flank = flankOf(st, t),
                        k = id + ',' + t.id + ',' + a + ',' + flank;
                    if (!strikes.has(k)) {
                        const chance = chanceOf(byId.get(id), t, {a, d:[t.x, t.y], flank});
                        strikes.set(k, {chance, ...oddsOf(byId.get(id), t)});
                    }
                    return strikes.get(k);
                },
                // The damage the player pieces next to squad piece id at (x, y) in state st
                // could be expected to do to it next turn (each once, as likely as it's still
                // there), with its footing and their flanking of it there
                threatTo = (st, id, x, y, near) => {
                    const pc = byId.get(id),
                        flank = this.game.flanking(pc, {x, y, hostileAt:(hx, hy) => !!livePlayerAt(st, hx, hy)}).adj;
                    return near.reduce((v, q) => v + there(st, q.id) *
                        chanceOf(q, pc, {a:[q.x, q.y], d:[x, y], flank}) * oddsOf(q, pc).mean, 0);
                },
                // HP odds h after a strike s
                struck = (h, {chance, odds}) => {
                    const out = h.map(c => c * (1 - chance));
                    h.forEach((c, n) => {
                        if (c) odds.forEach((o, d) => {
                            out[Math.max(0, n - d)] += c * chance * o;
                        });
                    });
                    return out;
                },
                meanOf = h => h.reduce((a, c, n) => a + c * n, 0),
                
                // Score the end state: banked attack value + position.
                evaluate = st => {
                    let v = st.gain;
                    for (const id of ids) {
                        const [x, y] = st.pos.get(id),
                            near = [];
                        for (const [dx, dy] of pkg.hex.dirs) {
                            const p = livePlayerAt(st, x + dx, y + dy);
                            if (p) near.push(p);
                        }
                        if (near.length) {
                            // What the player can be expected to do to it next turn, and the
                            // chance of losing it (and what's linked below it).
                            const hp = this.game.hpOf(byId.get(id)),
                                threat = threatTo(st, id, x, y, near);
                            v -= caution * (
                                A.exposeHit * threat + A.expose * sub(id).length * Math.min(1, threat / Math.max(1, hp))
                            );
                        } else {
                            const d = fdist(x, y),
                                footing = d <= 2 ? Math.max(0, -(this.game.floorAt(x, y)?.defenseAdj ?? 0)) : 0;
                            v += (d === 2 ? caution * A.poise : 0) - A.approach * Math.min(d, 30) -
                                caution * A.footing * footing;
                        }
                    }
                    // Player pieces left flanked, for the strikes to come
                    for (const p of players) {
                        if (there(st, p.id) > 1e-9) v -= A.flankSetup * there(st, p.id) * flankOf(st, p);
                    }
                    return v;
                },
                
                // Every action a piece with the points could take next, in fixed and free
                // (resolveStep, on the positions being tried; the same result in both is
                // kept once). Follow is only for marching: near the player it would let one
                // piece bring the whole squad in and still leave the leader's group attack,
                // which beats striking and pulling back out of reach.
                expand = st => {
                    const out = [],
                        occ = occupiedBySquad(st),
                        view = {
                            posOf: id => st.pos.get(id),
                            kidsOf: id => kids.get(id),
                            parentOf: id => {
                                const pid = byId.get(id).parentId;
                                return pid && inSquad.has(pid) ? pid : null;
                            },
                            occupant: (x, y) => {
                                const sq = occ.get(x + ',' + y),
                                    other = sq === undefined ? this.game.pieceAt(x, y) : null;
                                return sq ?? (other && !inSquad.has(other.id) ? other.id : undefined);
                            },
                            open: (x, y) => isOpenIn(st, x, y) && !this.game.isHarm(x, y),
                            passable: (x, y) => isOpenIn(st, x, y),
                            harm: (x, y) => this.game.isHarm(x, y),
                            target: (id, x, y) => livePlayerAt(st, x, y)
                        };
                    for (const id of ids) {
                        if (!can(st, id)) continue;
                        const pc = byId.get(id);
                        // Swapping with a squad piece next to it that has the points: both
                        // spend them.
                        for (const other of ids) {
                            if (other > id && can(st, other) && this.game.swapOk(view, id, other)) {
                                const pos = new Map(st.pos);
                                pos.set(id, st.pos.get(other));
                                pos.set(other, st.pos.get(id));
                                out.push({
                                    pos,
                                    ap:spent(st, id, costs.get(id), other),
                                    hp:st.hp,
                                    opened:st.opened,
                                    gain:st.gain,
                                    actions:[...st.actions, {id, swap:other}]
                                });
                            }
                        }
                        for (const [dx, dy] of PIECE_TYPES[pc.type].steps(pc)) {
                            const seen = new Set();
                            for (const mode of PLAN_MODES) {
                                const r = this.game.resolveStep(view, id, dx, dy, mode),
                                    sig = r ? (r.attack ? 'a' + r.hits.map(t => t.id).sort() : 'm' + r.moves.map(m => m.join(',')).sort().join(';')) : null;
                                // (a step onto dear going costs more: see Combat.moveCost)
                                if (r && !seen.has(sig) && can(st, id, r.attack ? costs.get(id) : this.game.moveCost(pc, r))) {
                                    seen.add(sig);
                                    const action = {id, dx, dy, mode};
                                    if (r.attack) {
                                        // Worth the HP it can be expected to take, and the
                                        // chances of the kills it makes.
                                        const n = {
                                            pos:st.pos,
                                            ap:spent(st, id),
                                            hp:new Map(st.hp),
                                            opened:st.opened,
                                            gain:st.gain - killValue(st),
                                            actions:[...st.actions, {...action, attack:true}]
                                        };
                                        for (const t of r.hits) {
                                            const h = hpOdds(n, t.id),
                                                after = struck(h, strikeOn(n, id, t));
                                            n.hp.set(t.id, after);
                                            n.gain += (A.hit + (t.id === this.game.playerCoreId ? A.coreHit : 0)) * (meanOf(h) - meanOf(after));
                                        }
                                        n.gain += killValue(n);
                                        out.push(n);
                                    } else {
                                        const pos = new Map(st.pos);
                                        for (const [gid, x, y] of r.moves) pos.set(gid, [x, y]);
                                        out.push({
                                            pos,
                                            ap:spent(st, id, this.game.moveCost(pc, r)),
                                            hp:st.hp,
                                            opened:st.opened,
                                            gain:st.gain,
                                            actions:[...st.actions, action]
                                        });
                                    }
                                }
                            }
                        }
                        // Opening a door next to it (a step into it would: see
                        // Fixtures.stepAction), for an action, if it's on the way (nearer the
                        // player than the piece is), which counts as a step of approach.
                        const [px, py] = st.pos.get(id);
                        for (const [dx, dy] of pkg.hex.dirs) {
                            const tx = px + dx,
                                ty = py + dy,
                                k = tx + ',' + ty;
                            if (!st.opened.has(k) && can(st, id) && fdist(tx, ty) < fdist(px, py) && this.game.stepAction({owner:pc.owner, x:px, y:py}, tx, ty)) {
                                out.push({
                                    pos:st.pos,
                                    ap:spent(st, id),
                                    hp:st.hp,
                                    opened:new Set(st.opened).add(k),
                                    gain:st.gain + A.approach,
                                    actions:[...st.actions, {id, dx, dy, open:true}]
                                });
                            }
                            // Striking a barrier there on the way (see Game.barrierAt), for an
                            // action: the plan doesn't count it broken, so it's worth a step of
                            // approach, as opening a door is.
                            if (can(st, id) && fdist(tx, ty) < fdist(px, py) && !this.game.isOpen(tx, ty) &&
                                this.game.canBreakBarrier({...pc, x:px, y:py}, tx, ty)) {
                                out.push({
                                    pos:st.pos,
                                    ap:spent(st, id),
                                    hp:st.hp,
                                    opened:st.opened,
                                    gain:st.gain + A.approach,
                                    actions:[...st.actions, {id, dx, dy, break:true}]
                                });
                            }
                        }
                        // Jumping: only it moves, two cells, for an action, but it's exhausted
                        // (see Effects.js), which costs jump. After the steps, so a step wins a
                        // tie. Only over gaps (holes, harm), where walking would take the long
                        // way round. Not within jumpClose of a player
                        // piece, where the points are better spent striking and pulling
                        // back: it's for getting to the player, over holes, say.
                        const [x0, y0] = st.pos.get(id),
                            near = players.some(p => there(st, p.id) > 1e-9 && hexDist(p, {x:x0, y:y0}) <= A.jumpClose);
                        for (const {x, y} of near ? [] : this.game.jumpCells(view, id, true)) {
                            const pos = new Map(st.pos);
                            pos.set(id, [x, y]);
                            out.push({
                                pos,
                                ap:spent(st, id),
                                hp:st.hp,
                                opened:st.opened,
                                gain:st.gain - A.jump,
                                actions:[...st.actions, {id, jump:[x, y]}]
                            });
                        }
                    }
                    return out;
                },
                
                // While searching, a partial plan also gets credit for strikes it has
                // set up but not yet made (pieces with the points next to a player piece,
                // each its best strike's expected damage, the best of them up to the
                // actions left), so "carry into reach, strike, pull back" survives the
                // pruning even though its first step looks bad on its own.
                potential = (st, left) => {
                    const best = [];
                    if (left > 0) {
                        for (const id of ids) {
                            if (can(st, id)) {
                                const [x, y] = st.pos.get(id);
                                let b = 0;
                                for (const [dx, dy] of pkg.hex.dirs) {
                                    const t = livePlayerAt(st, x + dx, y + dy);
                                    if (t) {
                                        const s = strikeOn(st, id, t);
                                        b = Math.max(b, s.chance * s.mean);
                                    }
                                }
                                if (b) best.push(b);
                            }
                        }
                    }
                    return best.sort((a, b) => b - a).slice(0, left).reduce((v, b) => v + b * A.hit, 0);
                };
            let best = initial,
                bestV = evaluate(initial),
                beam = [initial];
            for (let depth = 0; depth < budget && beam.length; depth++) {
                const next = [];
                for (const st of beam) for (const n of expand(st)) {
                    n.v = evaluate(n);
                    n.rankV = n.v + potential(n, budget - depth - 1);
                    next.push(n);
                }
                next.sort((a, b) => b.rankV - a.rankV);
                beam = next.slice(0, A.beam);
                // the actual choice uses only realised value; prefer the shorter plan on ties
                for (const n of beam) {
                    if (n.v > bestV + 1e-9) {
                        best = n;
                        bestV = n.v;
                    }
                }
            }
            return best.actions;
        }
    });
    pkg.EnemyAI.register('squad', pkg.SquadAI);
})(hc);
