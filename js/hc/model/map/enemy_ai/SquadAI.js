/*  The "squad" enemy AI. Each piece of a squad (an enemy link tree) acts for itself, for its
    own action points (see Combat.js; Maynard, 12-25: a leader's action carried all those
    linked below it before, and they struck with it, for its points alone), but they plan
    together. Squads near the player (planRange) plan their whole turn with a small beam
    search over sequences of their pieces' actions, scored by the damage they can expect to
    deal (each strike's hit chance and damage odds, and the chances of a kill: see
    Combat.js) and how exposed the squad is when the turn ends. That lets one step up to a
    flank before another strikes, or strike and step back out of reach. Shut doors they can
    open (Fixtures.stepOpens: not barred ones) are on their paths, and opening one is an
    action they plan. So are barriers they can break (see Game.barrierAt: a wall, a
    barricade, a barred door; not a chest), at the cost of the hits it would take, and
    striking one on the way is an action they plan (and do, marching, when nothing else gets
    them closer).
    
    Odds go by where the plan puts the pieces: footing (each one's floor: see
    Solids.js) and flanking (see Combat.flanking: a player piece's, by the squad where the
    plan has it and the other enemies), so a squad sets up a flank before it strikes and
    keeps out of water to fight. How exposed a piece is at the end is the damage the
    player's pieces next to it could be expected to do to it next turn, with its footing
    and their flanking of it (exposeHit), and the chance of losing it and what's linked
    below it (expose); and it's worth having player pieces flanked at the end
    (flankSetup), and poor footing within 2 steps of one costs (footing).
    
    Pieces that can attack past the cells next to them (a reach, a throw or a shot: see
    Attacks.enemyKits) plan those strikes too, valued the same way, from where the plan has
    them, with what they have left to throw or shoot; a weapon is thrown only once there's
    nothing else to throw or shoot (it costs throwWeapon). Such a piece ending out of reach
    of your pieces is worth a share (standoff) of the best of those strikes it could make
    from there next turn, and its approach counts only the steps past its reach, so archers
    keep their distance. Picking up what it throws or shoots, off the ground on its cell
    or next to it, is an action they plan (pickup for each, and rearm more for a piece that
    has run out), and a piece that has run out goes after the nearest within scavenge.
    A flask of acid (a bomb: Maynard, 12-13) is planned on its own, worth what its splash can
    be expected to do wherever it may land, to your pieces and theirs (see planSquad: flasks
    that splash).
    
    A piece with a leap (Maynard, 12-23: see Traits.js, leap) plans it as any other action,
    once, when it's ready: to get out of reach, or to somewhere higher to shoot from, which
    is worth perch for each meter it stands over the nearest of your pieces (up to
    PERCH_MOST) while it has a shot from there. Marching, it leaps to get nearer only where
    it can't step.
    
    A climb (see SkillUses.climbCheck) can fail, so a step that climbs costs a plan the
    chance of failing it times climbFail (the step lost), and going down, the fall's HP
    too, at exposeHit (see climbRisk).
    
    A plan that goes stale as it's carried out (a strike kills its target, so the next
    attack there would be a step; a climb fails, so the piece isn't where the plan has it)
    is made again from there. Far-away squads just march, each piece a step, keeping together
    (see marchSquad), unless one of their
    pieces could shoot (or throw at) one of your pieces, or one that has run out has
    missiles to go after.
    
    Fight or flight (Maynard, 12-13: see stanceOf): a squad is wary till it has struck one of
    your pieces, been struck, or run out of patience, and fights from then on, minding its
    exposure only so much (fight). Once its band is down to a small share of its HP
    (morale) and worse off than your pieces near it, it flees: away from your pieces,
    striking only when cornered, till your pieces close in on it (it turns and fights) or
    it has got away (it holds its ground there till you come near): see rallies. And each
    piece has its own patience (hover), so one that hangs back near your pieces while the
    rest of its squad fights comes on.
    
    A squad leashed to a creature generator (Maynard, 12-11: what one spawned; see
    Spawners.js) goes after only those of your pieces its leash lets it (near the
    generator, or threatening it: Spawners.leashTargets), planning and marching by its
    own distances to them; with none, it wanders near the generator (see wander).
    
    A band that hasn't noticed your pieces (Maynard, 12-27: see Stealth.js) does none of
    this: it stays where it is, roams, or wanders near its generator (see idle). */
(pkg => {
    'use strict';
    
    const {
        attrs:{num},
        euclid2, hex, PIECE_TYPES
    } = pkg,
        
        MARCH_AHEAD = 2, // how many steps nearer than its leader a piece gets, marching, before it waits (see marchSquad)
        
        FAR = 30,        // how far a squad looks for its way to your pieces, steps
        ALIKE = 2,       // what a cell costs two squads that go by one's distances differs by no more (see fieldTo), tenths of a step
        
        // How many of its turns a squad wandering near its creature generator rests (see
        // wander).
        WANDER_REST = 0.5,
        
        // A band roaming (see roam) goes to somewhere from ROAM_NEAR to ROAM_FAR steps off,
        // resting ROAM_REST of its turns; and one looking for a place of its own stays
        // where there's no other enemy within SETTLE_CLEAR hexes.
        ROAM_NEAR = 6, ROAM_FAR = 16, ROAM_REST = 0.25, SETTLE_CLEAR = 10,
        ROAM_KEEP = 6, // turns a way worked out is kept, though things have changed (see roam)
        ROAM_STUCK = 3, // turns running it can get no nearer before it goes somewhere else instead
        ROAM_ASIDE = 10, // steps past where it is its way there is known, if it's pushed aside
        // One that eats metal goes far afield (Maynard, 12-28: the larvae kept by their
        // stalagmite, each short way off as likely to lead back as on)
        EATER_NEAR = 25, EATER_FAR = 70, EATER_REST = 0.05, EATER_KEEP = 25,
        
        // A piece keeps its distance (see standoff, in planSquad) only if the best it could
        // strike from there is at least this much of what it would next to its target
        // (Maynard, 12-13: else a goblin with a flask of water hung back to throw it).
        STANDOFF_SHARE = 0.5,
        
        FREE_SPLASH = 5, // what splashing with an attack of its own is worth besides what it does (the puddle, and that it costs nothing): it's used when it's ready, even next to you, over as good a blow (Maynard, 12-28)
        
        PERCH_MOST = 4, // the most meters over your pieces that standing higher's worth more for (see perch)
        
        // How a squad stands (see stanceOf: Maynard, 12-13, fight or flight)
        WARY = 'wary', FIGHT = 'fight', FLIGHT = 'flight';
    
    pkg.SquadAI = new JS.Class('SquadAI', pkg.EnemyAI, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            ATTRS:[
                num('planRange', 6, 1, 30),        // squads whose nearest piece is within this many steps plan their turn
                num('beam', 12, 1, 100),           // plans kept per search step
                num('hit', 10, 0, 100),            // value of each HP of damage a strike can be expected to do to a player piece
                num('killPer', 6, 0, 100),         // extra value per player piece destroyed, times the chance
                num('coreHit', 15, 0, 100),        // extra value per HP of damage to the player's core
                num('coreKill', 1000, 0, 10000),   // destroying the core, times the chance
                // caution: penalty per piece (with those that die with it) the player can be
                // expected to destroy next turn, and per HP of damage it can be expected to do
                num('expose', 12, 0, 50),
                num('exposeHit', 3, 0, 50, 0.1),
                // bonus per point of defense the squad's flanking takes from a player piece at the end
                num('flankSetup', 0.5, 0, 10, 0.1),
                // caution: penalty per point of defense a piece's floor takes, ending within 2
                // steps of a player piece
                num('footing', 1, 0, 10, 0.1),
                num('patience', 2, 1, 20),         // turns without a hit before a nearby squad stops minding exposure
                // fight or flight (Maynard, 12-13: see stanceOf): once a squad is fighting (it
                // has struck one of your pieces, or been struck, or run out of patience), it
                // minds exposure (and its footing, and ending 2 off) only this much
                num('fight', 0.25, 0, 1, 0.05),
                // a squad whose band is down to this % of its HP, all told, and worse off than
                // your pieces near it, flees (0: never; its leader's profile's morale in place
                // of this, if it has one)
                num('morale', 20, 0, 100),
                num('poise', 1, 0, 10, 0.1),       // bonus for a piece ending exactly 2 steps away (can strike next turn, can't be hit)
                num('approach', 0.5, 0, 10, 0.1),  // penalty per step of distance for pieces further away
                num('jump', 0.5, 0, 10, 0.1),      // cost of a jump: the piece is exhausted (no points back next turn), worth a step of approach
                num('climbFail', 1, 0, 10, 0.1),   // cost of failing a climb, times the chance (see climbRisk)
                num('exhaustTurn', 0.25, 0, 10, 0.05), // cost of each turn a climb exhausts a piece for (see climbRisk)
                num('leap', 1, 0, 20, 0.1),      // cost of a leap (see Traits.js): it isn't ready again for some turns
                num('perch', 2.5, 0, 10, 0.1),     // for each meter a leaper with a shot stands over the nearest player piece, at the end
                num('jumpClose', 1, 0, 10),        // pieces this close (steps) to a player piece don't jump
                // a share of the best strike past the cells next to it that a piece out of
                // reach could make next turn, from where it ends
                num('standoff', 0.5, 0, 5, 0.1),
                num('throwWeapon', 20, 0, 200),    // the cost of throwing its weapon (a spear)
                num('throwFlask', 5, 0, 200),      // the cost of throwing a flask that splashes (of acid: see planSquad)
                num('pickup', 1, 0, 50, 0.1),      // value of each missile picked up (up to 5)
                num('rearm', 10, 0, 100),          // more for a pick-up by a piece that has run out
                num('scavenge', 8, 0, 30),         // how far (hexes) a piece that has run out goes after missiles
                // cost of each HP a squad piece can be expected to lose to what's where it
                // steps or ends its turn (acid, a gas, drowning: see Risks.js; Maynard,
                // 12-12), and on routes, harm / approach steps of the way
                num('harm', 3, 0, 50, 0.1)
            ]
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  How all of squad can jump, for Terrain.distanceField: {high (how high, in meters:
            Maynard, 12-22, see Terrain.jumpHeightOf), far, over (how much further, and higher, it
            can vault: Maynard, 12-29, see Vaulting.vaultOf; 0 and 1, if it can't)}: the least of
            its pieces', so none's left behind where the rest go over; high down to a quarter, so
            squads much alike share a field. */
        jumpOf: function(squad) {
            const g = this.game, vaults = squad.map(p => g.vaultOf(p) ?? {far:0, over:1}),
                least = of => Math.min(...of);
            return {
                high:Math.floor(4 * least(squad.map(p => g.jumpHeightOf(p))) + 1e-6) / 4,
                far:least(vaults.map(v => v.far)), over:least(vaults.map(v => v.over))
            };
        },
        
        /*  What a step onto each cell costs squad more, by its risks (see
            Risks.riskStepCost): (x, y) => tenths of a step, an HP it can be expected to lose
            there worth harm / approach steps; Infinity where it could well die. */
        hazardCost: function(squad) {
            return this.game.riskStepCost(squad, {hpSteps:this.attrs.harm / Math.max(0.05, this.attrs.approach)});
        },
        
        /*  How far it is to targets for squad, by its own risks and jumps, through what
            breakers can break, or what's hidden that squad knows of (see Secrets.js, Terrain.distanceField). With fields (what this gave other
            squads for the same targets and breakers, this turn), one of those, if that squad
            jumped as high and what's risky on the way (few cells are) costs this one about as
            much: working one out is slow. */
        fieldTo: function(targets, squad, breakers, fields = []) {
            const g = this.game, cost = this.hazardCost(squad), jump = this.jumpOf(squad),
                root = squad.find(p => !g.parent(p)) ?? squad[0], known = root ? g.knownToSquad(root) : null, knows = known ? [...known].join() : '',
                alike = ({x, y, v}) => cost(x, y) === v || Math.abs(cost(x, y) - v) <= ALIKE;
            let same = fields.find(f => f.knows === knows && ['high', 'far', 'over'].every(k => f.jump[k] === jump[k]) && f.risky.every(alike));
            if (!same) {
                const risky = new Map(),
                    field = g.distanceField(targets, FAR, true, breakers, (x, y) => {
                        const v = cost(x, y);
                        if (!g.isHarmless(x, y)) risky.set(g.key(x, y), {x, y, v});
                        return v;
                    }, jump, null, known);
                fields.push(same = {jump, knows, risky:[...risky.values()], field});
            }
            return same.field;
        },
        
        /*  How squad (its pieces; root, its leader) stands this turn (Maynard, 12-13: fight
            or flight): FLIGHT if its morale breaks, its band (the pieces spawned with it: see
            Generators.spawnGroup; or with none, the squad) down to under morale % of its HP
            all told (its leader's profile's morale, else its species', or this AI's: see
            ATTRS), and worse off (a smaller share of its HP) than your pieces within planRange
            of it are; else FIGHT once it's engaged (it has struck one of your pieces, or been
            struck, or run out of patience: see takeTurn); else WARY. */
        stanceOf: function(root, squad) {
            const g = this.game,
                // (A piece without a profile of its own is a creeper: see Characters.giveProfile)
                morale = pkg.enemies.get(root.enemyId ?? 'creeper')?.morale ?? pkg.species.get(root.species)?.morale ?? this.attrs.morale,
                band = this.bandOf(root, squad),
                share = root.might > 0 ? band.reduce((n, p) => n + g.hpOf(p), 0) / root.might : 1;
            if (share * 100 < morale) {
                const yours = g.piecesOf('player').filter(p => squad.some(q => g.cellDist(p, q) <= this.attrs.planRange)),
                    max = yours.reduce((n, p) => n + g.maxHpOf(p), 0),
                    theirs = max > 0 ? yours.reduce((n, p) => n + g.hpOf(p), 0) / max : 1;
                if (share < theirs) return FLIGHT;
            }
            return root.engaged ? FIGHT : WARY;
        },
        
        /*  The pieces of squad's band (root, its leader): those spawned with it, that are
            left (see Generators.spawnGroup: piece.band), or with none, the squad. */
        bandOf: function(root, squad) {
            return root.band != null ? this.game.piecesOf('enemy').filter(p => p.band === root.band) : squad;
        },
        
        /*  Notes what squad's band (see bandOf) has, all told, when it first comes to take a
            turn: its pieces' max HP (might, on each of them, so a piece that leads what's
            left of it once its leader is gone has it too), for its morale (see stanceOf).
            Whether one of your pieces has struck one of its pieces since its last turn
            (Game.damage: struckOn, the turn; turnWas, on its leader, its last turn's)
            engages its band (see engage). Returns whether one has from past the cells next
            to it (shotOn: a shot, a throw, a reach), which it can't answer by keeping out of
            reach. */
        noteSquad: function(root, squad) {
            const g = this.game;
            if (!(root.might > 0)) {
                const band = this.bandOf(root, squad),
                    might = band.reduce((n, p) => n + g.maxHpOf(p), 0);
                for (const p of band) p.might ??= might;
                root.might ??= might;
            }
            const since = (p, k) => p[k] !== undefined && p[k] > (root.turnWas ?? -Infinity);
            if (squad.some(p => since(p, 'struckOn'))) this.engage(root, squad);
            return squad.some(p => since(p, 'shotOn'));
        },
        
        /*  Squad's band (see bandOf) is fighting from now on (see stanceOf): engaged, on
            each of its pieces, so what's left of it once its leader is gone fights on. */
        engage: function(root, squad) {
            for (const p of this.bandOf(root, squad)) p.engaged = true;
        },
        
        /*  The fewest steps from squad's pieces to your pieces (Infinity with none). */
        nearestOf: function(squad) {
            const g = this.game, players = g.piecesOf('player');
            return Math.min(...squad.flatMap(q => players.map(p => g.cellDist(p, q))));
        },
        
        /*  Whether squad, fleeing (see stanceOf), rallies (Maynard, 12-13: else it fled for
            good, and was chased for good, a step ahead): once your pieces have closed in on
            it since its last turn (fledTo, on its leader, how near they were as it ended
            it), it can't shake them off, and turns and fights; once it has got away (none
            of your pieces within planRange of it, or none of them can see it: see
            Sight.inSight), it holds its ground there (holds, on its leader), not coming on
            till you come near it, and fights then. Either way, what its band has left is all
            it has from then on, for its morale (might). */
        rallies: function(root, squad) {
            const g = this.game,
                near = this.nearestOf(squad),
                pursued = root.fledTo !== undefined && near < root.fledTo,
                away = near > this.attrs.planRange || !squad.some(q => g.inSight(q.x, q.y));
            if (pursued || away) {
                const band = this.bandOf(root, squad),
                    left = band.reduce((n, p) => n + g.hpOf(p), 0);
                for (const p of band) p.might = left;
                if (away) root.holds = true;
                delete root.fledTo;
            }
            return pursued || away;
        },
        
        // Each squad, nearest the player first.
        takeTurn: function() {
            let players = this.game.piecesOf('player');
            // (Without enemies there's nothing to plan, so no distances to work out.)
            if (players.length && this.game.piecesOf('enemy').length) {
                // (Through the doors they'd open: see Fixtures.stepOpens. Each squad by its own
                // risks, Maynard, 12-12, see Risks.js: squads alike, one field.)
                const enemies = this.game.piecesOf('enemy'),
                    fields = [], fieldBy = new Map(), nearness = new Map(),
                    nearest = (squad, field) => Math.min(...squad.map(p => field.get(this.game.key(p.x, p.y)) ?? Infinity)),
                    // (Its own map's squads: those of maps bridged to it are seen, but have
                    // their own turn, see Game.Maps in play)
                    mapId = this.game.gameMap.id,
                    tops = enemies.filter(e => !this.game.parent(e) && e.mapId === mapId);
                // (Those that haven't noticed your pieces look for them first: see Stealth.js)
                this.game.enemiesLook(tops);
                const roots = tops.filter(r => !this.game.isUnaware(r)),
                    unaware = tops.filter(r => this.game.isUnaware(r)),
                    // the most actions a squad has the points for
                    // (How many actions a squad has the points for: with an attack of its own ready
                    // that costs less than an action, that one too; see Traits.js, attack)
                    budgetOf = squad => squad.reduce((n, g) => {
                        const cost = this.game.actionCost(g), all = Math.floor(g.ap / cost),
                            leap = this.game.leapOf(g);
                        // (The cheapest first, as many as it has the points for)
                        let most = all, spent = 0, extra = 0;
                        for (const c of [...this.game.innateAttacks(g), ...leap ? [leap] : []]
                            .filter(a => this.game.innateReady(g, a.id)).map(a => a.cost).sort((p, q) => p - q)) {
                            spent += c;
                            extra++;
                            if (spent <= g.ap) most = Math.max(most, extra + Math.floor((g.ap - spent) / cost));
                        }
                        return n + most;
                    }, 0);
                for (const root of roots) {
                    const squad = this.game.group(root);
                    this.game.squadLooks(root, squad); // (at what's hidden in the way: see Secrets.js)
                    const field = this.fieldTo(players, squad, enemies, fields);
                    fieldBy.set(root, field);
                    nearness.set(root, nearest(squad, field));
                }
                roots.sort((a, b) => nearness.get(a) - nearness.get(b));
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
                        // A squad leashed to a creature generator (see Spawners.js) goes after
                        // only those of your pieces its leash lets it, by its own distances to
                        // them; with none, it wanders near the generator (see wander).
                        // One that eats what lies about eats first (see graze), and goes after whom it
                        // smells, or roams.
                        const leash = this.game.leashOf(root), eats = !!this.game.eatsOf(root),
                            targets = leash || eats ? this.game.leashTargets(root) : players;
                        if (eats && this.graze(root)) continue;
                        const shot = this.noteSquad(root, squad),
                            struck = new Set(); // (the ids of its pieces that strike this turn)
                        let stance = this.stanceOf(root, squad);
                        if (stance === FLIGHT && this.rallies(root, squad)) stance = this.stanceOf(root, squad);
                        root.turnWas = this.game.turn;
                        if (!targets.length) {
                            // (It has lost them: see Stealth.js)
                            this.game.setUnaware(squad, leash ? 'leash' : 'roam');
                            if (leash) this.wander(root); else this.roam([root], 'roam');
                            continue;
                        }
                        const sf = leash || eats ? this.fieldTo(targets, squad, squad) : fieldBy.get(root),
                            near = nearest(squad, sf) <= this.attrs.planRange || this.canShoot(squad, targets) || this.scavenging(squad);
                        if (near) {
                            // Patience: the longer a nearby squad goes without landing a hit, the
                            // less it cares about exposure, so it can't hang back forever. Once
                            // it's fighting, it minds it only so much (fight), not at all just
                            // after it's been struck from further off (it can't keep out of
                            // reach of that: see noteSquad), and fleeing, as much as it can (see
                            // stanceOf).
                            const idle = root.idle || 0,
                                wary = Math.max(0, 1 - idle / Math.max(1, this.attrs.patience)),
                                flee = stance === FLIGHT,
                                caution = flee ? 1 : shot ? 0 : stance === FIGHT ? Math.min(wary, this.attrs.fight) : wary,
                                hpBefore = this.game.piecesOf('player').reduce((a, q) => a + this.game.hpOf(q), 0),
                                nBefore = this.game.piecesOf('player').length;
                            let plan = this.planSquad(squad, budget, sf, caution, flee),
                                next = 0,
                                fresh = true,
                                ok = true;
                            // (The pieces stepping at once, shown so: one step each, till
                            // something else is done)
                            const stepping = new Set();
                            while (ok && next < plan.length && !this.game.over) {
                                const a = plan[next++],
                                    pc = this.game.pieces.get(a.id),
                                    planned = a.swap || a.jump || a.leap || a.open || a.break || a.ranged || a.pick,
                                    m = pc && !planned ?
                                        this.game.findMove(pc, ...this.game.step(pc.x, pc.y, a.dx, a.dy)) : null,
                                    // (a strike past the cells next to it, with its target gone)
                                    gone = a.ranged && this.game.pieceAt(a.x, a.y)?.owner !== 'player';
                                if ((m && !m.attack !== !a.attack) || gone) {
                                    // Stale: plan the rest of the turn again, from here (unless
                                    // the plan was only just made, which would go round again).
                                    ok = !fresh && this.game.pieces.has(root.id);
                                    if (ok) {
                                        const rest = this.game.group(root);
                                        plan = this.planSquad(rest, budgetOf(rest), sf, caution, flee);
                                        next = 0;
                                        fresh = true;
                                    }
                                } else {
                                    const knocks = this.game.knocks ?? 0,
                                        steps = !!m && !m.attack;
                                    if (!steps || stepping.has(a.id)) {
                                        this.game.endAction();
                                        stepping.clear();
                                    }
                                    ok = this.carryOut(a, pc, m);
                                    fresh = false;
                                    if (steps) {
                                        stepping.add(a.id);
                                    } else if (ok) {
                                        this.game.endAction();
                                    }
                                    if (ok && (a.attack || a.ranged)) struck.add(a.id);
                                    // (A climb failed, so the piece isn't where the plan has it;
                                    // or a flask was thrown, so what's on the ground isn't what
                                    // the plan had; or somebody's been knocked back, so isn't
                                    // where the plan had them, see Knockback.js: the rest of the
                                    // turn is planned again, from here)
                                    if (ok && this.game.pieces.has(root.id) && (a.splash || (this.game.knocks ?? 0) !== knocks ||
                                        (m && !m.attack && this.game.pieces.has(pc.id) && (pc.x !== m.x || pc.y !== m.y)))) {
                                        const rest = this.game.group(root);
                                        plan = this.planSquad(rest, budgetOf(rest), sf, caution, flee);
                                        next = 0;
                                        fresh = true;
                                    }
                                }
                            }
                            if (this.game.over) return;
                            const hit = this.game.piecesOf('player').length < nBefore ||
                                this.game.piecesOf('player').reduce((a, q) => a + this.game.hpOf(q), 0) < hpBefore;
                            if (this.game.pieces.has(root.id)) {
                                root.idle = hit ? 0 : idle + 1;
                                // (Fighting from now on, once it has struck, or run out of
                                // patience: see stanceOf)
                                if (hit || root.idle >= this.attrs.patience) this.engage(root, this.game.group(root));
                            }
                        } else if (stance !== FLIGHT && !root.holds) {
                            // (Fleeing, or holding its ground once it has got away, it doesn't
                            // come on: see stanceOf, rallies)
                            this.marchSquad(root, sf, targets);
                        } else {
                            this.coolOff(root);
                        }
                        if (this.game.pieces.has(root.id)) {
                            // Each piece's own patience (Maynard, 12-13): the turns it has
                            // ended within 2 steps of your pieces without striking (hover), so
                            // one that hangs back while the rest of its squad fights (a leader,
                            // 2 off) comes on (see planSquad)
                            const yours = this.game.piecesOf('player');
                            for (const p of this.game.group(root)) {
                                p.hover = struck.has(p.id) || !yours.some(q => this.game.cellDist(p, q) <= 2) ? 0 : (p.hover ?? 0) + 1;
                            }
                            // (How near your pieces are as it ends a turn fleeing; near enough
                            // to plan its turn, it doesn't hold its ground any more: see rallies)
                            if (stance === FLIGHT) {
                                root.fledTo = this.nearestOf(this.game.group(root));
                            } else {
                                delete root.fledTo;
                            }
                            if (near) delete root.holds;
                        }
                    }
                }
                this.idle(unaware);
            }
        },
        
        /*  The squads of roots, whose bands haven't noticed your pieces (see Stealth.js), go
            about their business, each band as its first squad's top piece's unaware says: they
            stay where they are (but out of the heat), wander near what they're leashed to,
            or roam. */
        idle: function(roots) {
            const g = this.game, bands = new Map();
            for (const r of roots) {
                const id = r.band ?? 'squad:' + r.id;
                bands.set(id, [...bands.get(id) ?? [], r]);
            }
            for (const all of bands.values()) {
                const band = all.filter(r => g.pieces.has(r.id) && g.isUnaware(r));
                if (g.over) return;
                if (!band.length) continue;
                const how = band[0].unaware;
                for (const r of band) r.turnWas = g.turn;
                if (g.eatsOf(band[0])) {
                    // (With none of yours on its map, it stays where it is, as those on the maps
                    // that aren't in play do: working out its ways costs)
                    if (!g.allPiecesOf('player').some(p => p.mapId === band[0].mapId)) continue;
                    let ate = false;
                    this.atOnce(band[0], () => {ate = this.graze(band[0]);});
                    if (ate) continue;
                }
                if (how === 'leash') {
                    for (const r of band) this.atOnce(r, () => this.wander(r));
                } else if (how === 'post' || !this.roam(band, how)) {
                    for (const r of band) this.atOnce(r, () => this.coolOff(r));
                }
            }
        },
        
        /*  Piece p, which eats what lies about (see Devourers.js), eats what's in its reach, a
            thing an action, while it has the points; or if there's nothing, unless it's been attacked,
            goes for the nearest it can get to of what it smells lying about. Returns whether
            it did either (then that's its turn). With one of your pieces to go for, not for
            a few scraps (see Devourers.stopsFor), but it finishes a pile it's begun. With
            nothing lying about, and none of yours to go for, it gnaws at a vein, or goes to one,
            if it would (see Veins.gnaws). */
        graze: function(p) {
            const g = this.game, {smells} = g.eatsOf(p), least = g.stopsFor(p);
            let did = false;
            while (g.pieces.has(p.id) && g.canAfford(p) && g.eatLoose(p, did ? 0 : least)) {
                g.spend(p);
                g.endAction();
                did = true;
            }
            if (did || p.provoked || !g.canAfford(p)) return did;
            let cells = g.eatenNear(p, smells, least);
            if (!cells.length) {
                if (least > 0 || !g.gnaws(p)) return false;
                while (g.pieces.has(p.id) && g.canAfford(p) && g.gnaws(p) && g.gnaw(p)) {
                    g.spend(p);
                    g.endAction();
                    did = true;
                }
                if (did) return true;
                cells = g.gnawedFrom(p, smells);
                if (!cells.length) return false;
            }
            // (As far as it is: with what being where it is could cost it, as marchPiece counts it)
            const cost = this.hazardCost([p]),
                field = g.distanceField(cells, 3 * smells, false, [], cost, this.jumpOf([p]), {cells:[p], over:cost(p.x, p.y) / 10});
            while (field.get(g.key(p.x, p.y)) > 0 && g.canAfford(p) && g.pieces.has(p.id) && this.marchPiece(p, field, cells)) did = true;
            return did;
        },
        
        /** @private What fn does is squad root's (see Game.enemyPhase). */
        atOnce: function(root, fn) {
            this.game.endAction();
            this.game.track = root.id;
            fn();
        },
        
        /*  Band (the top pieces of its squads) roams: toward a cell picked at random from
            those it can get to (roam, on the first, saved with it), a step a turn but for
            those it rests, till it's there, then to another. It doesn't open doors or break
            anything on the way, or leave its map. With how 'settle', once it's there it
            stays, if there's no other enemy near (see SETTLE_CLEAR). One that eats what lies about goes
            further, EATER_NEAR to EATER_FAR steps (or as far as there is), and hardly rests;
            and any that gets no nearer for ROAM_STUCK turns gives up on it for another.
            Returns whether it went on. */
        roam: function(band, how) {
            const g = this.game, lead = band[0], squad = band.flatMap(r => g.group(r)),
                rng = g.rngFor('roam', lead.id, g.turn), ways = this._ways ??= new Map(),
                [nearest, farthest, rest, keeps] = g.eatsOf(lead) ? [EATER_NEAR, EATER_FAR, EATER_REST, EATER_KEEP] :
                    [ROAM_NEAR, ROAM_FAR, ROAM_REST, ROAM_KEEP],
                map = g.mapOf(lead), cost = this.hazardCost(squad), jump = this.jumpOf(squad),
                // (Only over what's been made: see TileGenerator.isMade)
                risk = (x, y) => g.mapAt(x, y) === map && map.isMade(x, y) ? cost(x, y) : Infinity,
                fieldFrom = (c, far, to = null) => g.distanceField([c], far, false, [], risk, jump, to);
            if (lead.roam && g.cellDist(lead, lead.roam) <= 1) {
                delete lead.roam;
                if (how === 'settle' && !g.piecesOf('enemy').some(e => !squad.includes(e) && g.cellDist(e, lead) <= SETTLE_CLEAR)) {
                    g.setUnaware(squad, 'post');
                    return false;
                }
            }
            if (rng() < rest) return false;
            if (!lead.roam) {
                const all = [...fieldFrom(lead, farthest)],
                    // (Where there's nowhere that far, the further half of what there is)
                    from = Math.max(ROAM_NEAR, Math.min(nearest, all.reduce((n, [, d]) => Math.max(n, d), 0) / 2)),
                    cells = all.filter(([, d]) => d >= from).map(([k]) => pkg.keyCell(k))
                    .filter(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y) && !squad.some(q => g.hurtsAt(q, x, y, true)));
                if (!cells.length) return false;
                const [x, y] = cells[Math.floor(rng() * cells.length)];
                lead.roam = {x, y};
                ways.set(lead.id, {to:[x, y, squad.length].join(), far:all.find(([k]) => k === g.key(x, y))[1] + ROAM_ASIDE});
            }
            // (The way there, kept while nothing on the maps changes, or for so many turns while
            // it's getting on with it: it's slow to work out, and each step's looked at as it's
            // taken, see marchPiece)
            const goal = lead.roam, to = [goal.x, goal.y, squad.length].join(),
                sig = [to, g.world.version, g.world.airs].join(), here = g.key(lead.x, lead.y),
                was = ways.get(lead.id),
                // (As far as it needs to look for its way: it's found how far off it is, if it's the
                // one that picked it since the game was loaded)
                far = was?.to === to && was.far || 2 * farthest,
                keep = !!was?.field && (was.sig === sig || was.to === to && g.turn - was.turn < keeps && was.here !== here),
                still = was?.field && was.to === to && was.here === here ? was.still + 1 : 0,
                // (Out to them all, and some, for those that are pushed aside)
                field = still >= ROAM_STUCK ? null : keep ? was.field : fieldFrom(goal, far, {cells:squad, over:ROAM_ASIDE});
            for (const id of ways.keys()) if (!g.pieces.has(id)) ways.delete(id);
            ways.set(lead.id, {sig:keep ? was.sig : sig, to, far, here, still, turn:keep ? was.turn : g.turn, field});
            if (field?.get(g.key(lead.x, lead.y)) === undefined) {
                ways.delete(lead.id);
                delete lead.roam;
                return false;
            }
            for (const r of band) this.atOnce(r, () => this.marchSquad(r, field, [goal]));
            return true;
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
            } else if (a.leap) {
                done = !!pc && this.game.leapPiece(pc, ...a.leap);
            } else if (a.open) {
                done = !!pc && this.game.enemyStepAction(pc, ...this.game.step(pc.x, pc.y, a.dx, a.dy));
            } else if (a.break) {
                done = !!pc && this.game.enemyBreak(pc, ...this.game.step(pc.x, pc.y, a.dx, a.dy));
            } else if (a.ranged) {
                done = !!pc && this.game.enemyAttack(pc, a.x, a.y, a.item ?? null, a.innate ?? null);
            } else if (a.pick) {
                done = !!pc && this.game.enemyPickUp(pc) > 0;
            } else if (m) {
                const cost = this.game.moveCost(pc, m);
                done = this.game.canAfford(pc, cost) && this.game.act(pc, m.x, m.y);
                if (done && this.game.pieces.has(pc.id)) this.game.spend(pc, cost);
            }
            return !!done;
        },
        
        /*  What step r risks and costs, if it climbs (see SkillUses.climbCheck), its piece
            going from where posOf(id) has it: the chance of failing its hardest climb (see
            Terrain.hardestClimb) times climbFail (going up, the step lost) and the fall's HP
            at exposeHit (from as far as a roll missing by half of what it can falls: see
            SkillUses.fallHeight, Terrain.fallDamage), and exhaustTurn for each turn its
            climbs exhaust its pieces for (see Terrain.climbExhaustion). 0 for a step that
            doesn't climb. */
        climbRisk: function(r, posOf) {
            const g = this.game,
                climbs = g.climbsOf(r.moves, posOf);
            if (!climbs.length) return 0;
            const climb = climbs.reduce((a, c) => c.difficulty > a.difficulty ? c : a),
                chance = g.climbChance(g.pieces.get(climb.id), climb.rise),
                fail = 1 - chance / 100,
                hp = g.fallDamage(g.fallHeight(climb, {chance, roll:chance + (100 - chance) / 2})),
                turns = climbs.reduce((n, c) => n + g.climbExhaustion(c.rise), 0);
            return fail * ((climb.rise > 0 ? this.attrs.climbFail : 0) + this.attrs.exposeHit * hp) +
                this.attrs.exhaustTurn * turns;
        },
        
        /*  Whether a piece of squad could strike one of players past the cells next to it
            now, with what it has (see Attacks.enemyKits; not by throwing its weapon). */
        canShoot: function(squad, players) {
            const g = this.game;
            return squad.some(p => g.enemyKits(p).some(k => !k.weaponThrow && k.count > 0 && g.canAfford(p, k.cost) &&
                players.some(t => g.cellDist(p, t) <= k.reach &&
                    g.attackOption(p, t, k.item ?? null, k.kit)?.dist > 1)));
        },
        
        /*  Whether a piece of squad has run out of missiles (see Attacks.noteMissiles), and
            there are some of its on the ground within scavenge of it. */
        scavenging: function(squad) {
            const g = this.game;
            return squad.some(p => p.missiles?.length && !g.enemyKits(p).some(k => k.src !== null) &&
                [...g.gameMap.ground.values()].some(c => c.inventory.items.some(it => p.missiles.includes(it.kind)) &&
                    g.cellDist(p, c) <= this.attrs.scavenge));
        },
        
        /*  Far from the player: each piece of root's squad comes on toward targets (your
            pieces, if not given: what it's going to), for its own points (see marchPiece),
            the nearest first, so one behind another can take its place. They keep together:
            one that's more than MARCH_AHEAD steps (by field) nearer than its leader waits for
            it, unless the leader, with the points to, can't come on (it's stuck, or they're
            in its way): then they go on, and those that couldn't try again. */
        marchSquad: function(root, field, targets = this.game.piecesOf('player')) {
            const g = this.game,
                far = p => field.get(g.key(p.x, p.y)) ?? Infinity,
                order = g.group(root).map(p => ({p, d:far(p)})).sort((a, b) => a.d < b.d ? -1 : a.d > b.d ? 1 : 0),
                lead = far(root), able = g.canAfford(root),
                came = new Set(),
                go = list => {
                    for (const {p} of list) {
                        if (!came.has(p) && !g.over && g.pieces.has(p.id) && this.marchPiece(p, field, targets)) came.add(p);
                    }
                },
                waits = ({p, d}) => p !== root && d < lead - MARCH_AHEAD;
            go(order.filter(o => !waits(o)));
            if (able && !came.has(root) && order.some(waits)) go(order);
        },
        
        /*  Piece p of a squad far from the player steps a cell along the shortest path (see
            distanceField) to targets. If no step gets it closer (a line of holes in the way,
            say): with one of its own side in its way, it waits for that to move; else it
            opens a shut door on the way next to it, or jumps, if that gets it closer, or
            strikes a barrier on the way next to it (see Game.barrierAt), or leaps, if it can
            and comes down nearer (see Traits.js, leap). Only with the action points for it. A
            cell counts its own hazard too (see hazardCost: the field counts the cells on the
            way, not the one it starts from), and only where it could well die is out (Maynard,
            12-12). With no way to them at all, it comes as near as it can, but doesn't wait
            there in the heat (12-22: by a lava river between them, till it burnt; see
            Heat.js): it stays off where it's hotter, and steps back out of it. Returns
            whether it did anything. */
        marchPiece: function(p, field, targets) {
            const g = this.game,
                hazard = this.hazardCost([p]),
                at = (x, y) => (field.get(g.key(x, y)) ?? Infinity) + hazard(x, y) / 10,
                cur = at(p.x, p.y),
                t = targets.reduce((b, q) => g.cellDist(p, q) < g.cellDist(p, b) ? q : b),
                near = c => g.cellDist(c, t) * 1000 + euclid2(c, t),
                heat = moves => cur < Infinity ? 0 : this.heatOf([p], moves),
                hot = heat();
            let best = null, bestAt = cur, bestNear = near(p);
            for (const m of g.canAfford(p) ? g.legalMoves(p) : []) {
                if (m.attack || !g.canStep(p, m.dx, m.dy, 'lethal') || !g.canAfford(p, g.moveCost(p, m))) continue;
                const d = at(m.x, m.y), n = near(m), warm = heat(m.moves);
                if ((d < bestAt || d === bestAt && (cur === Infinity || best) && n < bestNear) && (!warm || warm < hot)) {
                    best = m;
                    bestAt = d;
                    bestNear = n;
                }
            }
            if (best) {
                const cost = g.moveCost(p, best), done = g.act(p, best.x, best.y);
                if (done && g.pieces.has(p.id)) g.spend(p, cost);
                return done;
            }
            const onWay = cur < Infinity ? g.neighbors(p.x, p.y).filter(([x, y]) => (field.get(g.key(x, y)) ?? Infinity) < cur) : [];
            if (onWay.some(([x, y]) => g.isOpen(x, y) && g.pieceAt(x, y)?.owner === p.owner)) return false;
            if (onWay.some(([x, y]) => g.fixtureBlocks(x, y) && g.enemyStepAction(p, x, y))) return true;
            if (cur < Infinity && g.canAfford(p)) {
                // (Not landing where it could well die: see Risks.riskAt)
                const jump = g.jumpCells(g.boardView(p, true), p.id, true)
                    .reduce((b, c) => (d => d < b.d ? {c, d} : b)(at(c.x, c.y)), {c:null, d:cur}).c;
                if (jump && g.jumpPiece(p, jump.x, jump.y)) {
                    if (g.pieces.has(p.id)) g.spend(p);
                    return true;
                }
            }
            if (onWay.some(([x, y]) => g.enemyBreak(p, x, y))) return true;
            const leap = g.leapOf(p);
            if (leap && g.innateReady(p, leap.id) && g.canAfford(p, leap.cost)) {
                const far = ({x, y}) => [at(x, y), Math.min(...targets.map(q => g.cellDist(q, {x, y})))],
                    nearer = (a, b) => a[0] < b[0] || a[0] === b[0] && a[1] < b[1],
                    to = g.leapCells(g.boardView(p, true), p.id, leap)
                        .reduce((b, c) => (k => nearer(k, b.k) ? {c, k} : b)(far(c)), {c:null, k:far(p)}).c;
                if (to && g.leapPiece(p, to.x, to.y)) return true;
            }
            return cur === Infinity && this.coolDown(p);
        },
        
        /*  How hot it is on pieces (see Risks.riskAt: heat), the HP a turn of all of them,
            those moved ([[id, x, y]]) where they'd be. */
        heatOf: function(pieces, moves = []) {
            return pieces.reduce((n, p) => {
                const [, x, y] = moves.find(([id]) => id === p.id) ?? [p.id, p.x, p.y];
                return n + this.game.riskAt(p, x, y).heat;
            }, 0);
        },
        
        /*  Root's squad, staying where it is this turn: each piece of it steps to where it's
            cooler, if it's hot where it is (Maynard, 12-22: see Heat.js) and it can. */
        coolOff: function(root) {
            for (const p of this.game.group(root)) if (this.game.pieces.has(p.id)) this.coolDown(p);
        },
        
        /*  Piece p steps to where it's cooler, if it's hot where it is and it can. Returns
            whether it did. */
        coolDown: function(p) {
            const g = this.game;
            let least = this.heatOf([p]), best = null;
            if (!least) return false;
            for (const m of g.canAfford(p) ? g.legalMoves(p) : []) {
                if (m.attack || !g.canStep(p, m.dx, m.dy, true) || !g.canAfford(p, g.moveCost(p, m))) continue;
                const heat = this.heatOf([p], m.moves);
                if (heat < least) {
                    best = m;
                    least = heat;
                }
            }
            if (!best) return false;
            const cost = g.moveCost(p, best), done = g.act(p, best.x, best.y);
            if (done && g.pieces.has(p.id)) g.spend(p, cost);
            return done;
        },
        
        /*  A squad leashed to a creature generator with none of your pieces to go after
            (see Spawners.js) wanders near it: back toward it while it's further from it than
            its top piece's wander, a step a turn; else ambling, resting WANDER_REST of its
            turns, and the rest stepping toward a cell within its wander of the generator,
            picked at random (root.roam, saved with it), a step a turn, till it gets there (or
            can't get there: then another, another turn). It doesn't open doors or break
            anything on the way. */
        wander: function(root) {
            const g = this.game,
                leash = g.leashOf(root),
                home = {x:leash.x, y:leash.y},
                rng = g.rngFor('wander', root.id, g.turn);
            let goal = home;
            if (g.cellDist(root, home) <= leash.wander) {
                if (root.roam && root.x === root.roam.x && root.y === root.roam.y) delete root.roam;
                if (rng() < WANDER_REST) return;
                if (!root.roam) {
                    const cells = hex.disk(home.x, home.y, leash.wander)
                        .filter(c => g.isOpen(c.x, c.y) && !g.pieceAt(c.x, c.y) && !g.group(root).some(q => g.hurtsAt(q, c.x, c.y, true)));
                    if (!cells.length) return;
                    const c = cells[Math.floor(rng() * cells.length)];
                    root.roam = {x:c.x, y:c.y};
                }
                goal = root.roam;
            } else {
                delete root.roam;
            }
            const field = g.distanceField([goal], leash.wander + leash.aggro, false, [], this.hazardCost(g.group(root)), this.jumpOf(g.group(root)));
            if (field.get(g.key(root.x, root.y)) === undefined) {
                delete root.roam;
            } else {
                this.marchSquad(root, field, [goal]);
            }
        },
        
        // Plan a squad's turn. Returns the actions to carry out in order: {id, dx, dy} to
        // step ({id, dx, dy, attack:true} to attack), {id, dx, dy, open:true} to
        // open the door there (see Fixtures.stepAction; the plan's steps after go through
        // it), {id, swap} to swap with another squad piece, {id, jump:[x, y]}, {id, leap:[x,
        // y]}, {id, x, y, ranged:true, item} to strike the player piece at (x, y) past the
        // cells next to it (throwing item, an item id, if given, or with its own attack,
        // innate, its trait's id: see Attacks.enemyAttack), or {id, pick:true} to pick up
        // missiles (see Attacks.enemyPickUp). Each spends the piece's action points (both
        // pieces', for a swap: see Combat.js), so a piece acts only with the points for it, and
        // may act more than once.
        //
        // Strikes aren't sure, so a plan keeps the odds of each player piece's HP it has
        // struck (hp, {id:[chance of each HP]}), and a strike is worth the HP it can be
        // expected to take (hit) and the chances of the kills it makes (killPer, coreKill;
        // a piece takes those linked below it with it only if that's what its death does:
        // see Game.parentDeathOf). A player piece the plan is
        // sure to have destroyed is gone (its cell can be stepped into); any other is
        // still in the way, and threatening as much as it's likely to still be there.
        //
        // What a cell would cost a squad piece (see Risks.riskAt; Maynard, 12-12) counts
        // against a plan: harm for each HP it can be expected to lose stepping in (or
        // landing a jump) and ending its turn there, ending it there as much again as
        // exposure counts the chance of losing it (expose), and a slip's chance, standing up's
        // points as steps of approach, and within 2 steps of a player piece, lying prone's
        // defense as footing. Only where it could well die is out.
        //
        // caution: how much exposure (and footing near your pieces, and ending 2 off) counts,
        // 0 to 1 (see stanceOf), for each piece less as it has hung back near your pieces
        // without striking (its own patience: hover, see takeTurn). With flee (Maynard,
        // 12-13: its morale broken, see stanceOf), the squad tries to get away: each piece
        // out of reach is worth a step of approach for each step it is from your pieces, not
        // less, and strikes only if it can't get further from them (cornered).
        planSquad: function(squad, budget, field, caution = 1, flee = false) {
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
            
            // Player pieces (static during planning), and with each, those above it whose
            // death would be its own, for the chance it's still there.
            const players = this.game.piecesOf('player'),
                // (Where it could well die, none of the squad goes: see Risks.js; elsewhere,
                // each piece by its own risks)
                risk = this.game.riskOf(squad),
                lethal = (x, y) => risk(x, y).lethal,
                risks = new Map(squad.map(p => [p.id, this.game.riskOf(p)])),
                riskTo = (id, x, y) => risks.get(id)(x, y),
                // What stepping onto (x, y) costs squad piece id (see above), from (fx, fy)
                proneDefense = Math.abs(this.game.gameMap.rules.proneMeleeDefense ?? 0),
                stepRisk = (id, x, y, near) => {
                    const r = riskTo(id, x, y);
                    if (!r.enter && !r.ap) return 0;
                    const slip = r.ap > 0 ? this.game.slipChanceAt(byId.get(id), x, y) / 100 : 0;
                    return A.harm * r.enter + A.approach * r.ap / costs.get(id) +
                        (near ? care.get(id) * A.footing * slip * proneDefense : 0);
                },
                // Piece id's caution: the squad's, less as it has hung back near your pieces
                // without striking (hover, see takeTurn: its own patience), unless fleeing
                care = new Map(squad.map(p => [p.id, flee ? caution :
                    caution * Math.max(0, 1 - (p.hover ?? 0) / Math.max(1, A.patience))])),
                // (Cells by number, (x, y) -> nk(x, y), not text, as they're looked up a lot.)
                nk = (x, y) => (x + 0x8000) * 0x10000 + y + 0x8000,
                // The cells next to (x, y) (see Terrain.neighbors: through bridges too), once each
                around = new Map(),
                neighborsOf = (x, y) => {
                    const k = nk(x, y);
                    let n = around.get(k);
                    if (!n) around.set(k, n = this.game.neighbors(x, y));
                    return n;
                },
                pAt = new Map(players.map(p => [nk(p.x, p.y), p])),
                // Whether piece a, at (ax, ay), could reach t at (tx, ty) in melee for their
                // heights (see Attacks.meleeReaches; how far each piece reaches, once), and
                // each of those, once, as many plans have them there: by the pieces, then
                // where a is and t is from it (not through a bridge, which is further off)
                heightReach = new Map(),
                reached = new Map(), // a.id -> t.id -> Map
                reaches = (a, ax, ay, t, tx, ty) => {
                    let by = heightReach.get(a.id);
                    if (by === undefined) {
                        heightReach.set(a.id, by = this.game.meleeHeightReachOf(a));
                        reached.set(a.id, new Map());
                    }
                    const dx = tx - ax + 8, dy = ty - ay + 8, all = reached.get(a.id);
                    if (dx < 0 || dx > 15 || dy < 0 || dy > 15) return this.game.meleeReaches(a, ax, ay, t, tx, ty, by);
                    let ofT = all.get(t.id);
                    if (!ofT) all.set(t.id, ofT = new Map());
                    const k = nk(ax, ay) * 256 + dx * 16 + dy;
                    let retval = ofT.get(k);
                    if (retval === undefined) ofT.set(k, retval = this.game.meleeReaches(a, ax, ay, t, tx, ty, by));
                    return retval;
                },
                pLine = new Map(players.map(p => {
                    const line = [];
                    for (let q = p; q && (q === p || this.game.parentDeathOf(q) === 'death'); q = this.game.parent(q)) line.push(q.id);
                    return [p.id, line];
                })),
                fdist = (x, y) => {
                    const d = field.get(this.game.key(x, y));
                    if (d !== undefined) return d;
                    let m = Infinity;
                    for (const p of players) m = Math.min(m, this.game.cellDist(p, {x, y}));
                    return m;
                },
                initial = {
                    pos:new Map(squad.map(p => [p.id, [p.x, p.y]])),
                    ap:new Map(squad.map(p => [p.id, p.ap])),
                    hp:new Map(),
                    opened:new Set(), // the keys of the doors the plan has opened
                    used:new Map(),   // id + ':' + src -> how many of each piece's kits it has used (see kitsOf)
                    picked:new Set(), // the ids of the pieces that have picked up missiles
                    leapt:new Set(),  // ...and of those that have leapt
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
                // The enemy piece at (x, y) in state st, or undefined: the squad's where the
                // plan has them, the others where they are (for flanking a player piece)
                // (The others' cells, once; the squad's, once for each state's positions.)
                others = new Map(this.game.piecesOf('enemy').filter(q => !inSquad.has(q.id))
                    .map(q => [nk(q.x, q.y), q])),
                squadCells = new WeakMap(), // st.pos -> the squad's pieces by the cells they're on
                enemyAt = (st, x, y) => {
                    let cells = squadCells.get(st.pos);
                    if (!cells) {
                        cells = new Map([...st.pos].map(([id, [cx, cy]]) => [nk(cx, cy), byId.get(id)]));
                        squadCells.set(st.pos, cells);
                    }
                    const k = nk(x, y);
                    return cells.get(k) ?? others.get(k);
                },
                // What being flanked by the enemies takes from player piece t's defense in st
                // (once for each state's positions; only by those that could reach it)
                flanks = new WeakMap(), // st.pos -> Map(t.id -> adj)
                flankOf = (st, t) => {
                    let m = flanks.get(st.pos);
                    if (!m) flanks.set(st.pos, m = new Map());
                    if (!m.has(t.id)) {
                        m.set(t.id, this.game.flanking(t, {hostileAt:(x, y) => {
                            const e = enemyAt(st, x, y);
                            return !!e && reaches(e, x, y, t, t.x, t.y);
                        }}).adj);
                    }
                    return m.get(t.id);
                },
                // Hit chances (0 to 1), by who strikes whom from where, with what flanking
                chances = new Map(),
                // The boons a piece has go by how near its leaders the plan has them (see
                // Boons.js; Maynard, 12-25): those above each that have any to give, and how
                // far they reach; and which of them reach it in st, as text (NOW: as they
                // stand on the board). What goes by them is worked out with them where st has
                // them (see strikeOn). A strike past the cells next to it goes by NOW.
                NOW = 'now',
                boonLine = new Map(squad.map(p => {
                    const line = [];
                    for (let a = this.game.parent(p); a; a = this.game.parent(a)) {
                        if (this.game.boonsGiven(a).size && this.game.boonSize(a) > 0) line.push([a.id, this.game.boonRange(a)]);
                    }
                    return [p.id, line];
                })),
                boonsIn = (st, id) => {
                    const [x, y] = st.pos.get(id);
                    return boonLine.get(id).filter(([a, range]) => {
                        const [ax, ay] = st.pos.get(a) ?? [Infinity, Infinity];
                        return this.game.cellDist({x, y}, {x:ax, y:ay}) <= range;
                    }).map(([a]) => a).join('+');
                },
                // piece id + 'accuracy' or 'defense' (and its boons) -> its melee accuracy (with
                // no adj) or defense (they don't change otherwise while planning)
                stat = new Map(),
                statOf = (p, what, boons = NOW) => {
                    const k = p.id + what + boons;
                    if (!stat.has(k)) {
                        stat.set(k, what === 'defense' ? this.game.defenseOf(p) : this.game.accuracyOf(p, null));
                    }
                    return stat.get(k);
                },
                // (adj: what's added to a's accuracy, a pike's next to it, say)
                chanceOf = (a, d, at, boons = NOW) => {
                    const k = a.id + '>' + d.id + ':' + at.a + ':' + at.d + ':' + at.flank + ':' + (at.adj ?? 0) + ':' + boons;
                    if (!chances.has(k)) {
                        chances.set(k, this.game.hitChance(a, d, {
                            ...at, accuracy:statOf(a, 'accuracy', boons) + (at.adj ?? 0), defense:statOf(d, 'defense')
                        }) / 100);
                    }
                    return chances.get(k);
                },
                // What its weapon adds to a squad piece's accuracy next to its target: a
                // reach's close accuracy (see Attacks.js), if it has one past 1
                meleeAdj = new Map(squad.map(p => {
                    const m = this.game.weaponAttacks(p).melee;
                    return [p.id, m && m.range[0] > 1 ? m.close ?? 0 : 0];
                })),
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
                // (with attack, a reach, throw or shot: see Attacks.js; flanks: whether a would
                // be flanking d, see Combat.flankDamage)
                oddsOf = (a, d, attack, boons = NOW, flanks = false) => {
                    const kind = attack?.kind ?? '',
                        what = kind === 'thrown' ? attack.item.kind : kind === 'ranged' ? attack.ammo.item.kind : kind === 'innate' ? attack.innate.id : '',
                        extra = flanks ? this.game.flankDamage(a) : 0,
                        k = a.id + '>' + d.id + ':' + kind + what + ':' + boons + ':' + extra;
                    if (!odds.has(k)) {
                        // (Some of its hits critical, as they'd be from where they stand now:
                        // see Combat.critOdds)
                        const chance = this.game.hitChance(a, d, attack ? {attack} : null),
                            crit = Math.floor(this.game.critOdds(a, d, chance).crit),
                            o = this.game.damageOdds(a, d, attack, chance > 0 ? crit / chance : 0, extra);
                        odds.set(k, {odds:o, mean:o.reduce((s, c, n) => s + c * n, 0)});
                    }
                    return odds.get(k);
                },
                strikes = new Map(),
                strikeOn = (st, id, t) => {
                    const a = st.pos.get(id), flank = flankOf(st, t), boons = boonsIn(st, id),
                        k = id + ',' + t.id + ',' + a + ',' + flank + ',' + boons;
                    if (!strikes.has(k)) {
                        strikes.set(k, this.game.withPlaces(q => st.pos.get(q), () => ({
                            chance:chanceOf(byId.get(id), t, {a, d:[t.x, t.y], flank, adj:meleeAdj.get(id)}, boons),
                            ...oddsOf(byId.get(id), t, undefined, boons, flank < 0)
                        })));
                    }
                    return strikes.get(k);
                },
                
                // ---- Past the cells next to it: reaches, throws and shots ----
                // Each piece's kits (see Attacks.enemyKits), how many of one it has left in
                // state st, and those it would use: all it has left, but its weapon thrown only
                // once it has nothing else to throw or shoot.
                kitsOf = new Map(squad.map(p => [p.id, this.game.enemyKits(p)])),
                usedOf = (st, id, src) => st.used.get(id + ':' + src) ?? 0,
                leftOf = (st, id, kit) => kit.src === null ? Infinity : kit.count - usedOf(st, id, kit.src),
                // (Not its bombs, which are planned on their own: see below)
                usable = (st, id) => {
                    const has = kitsOf.get(id).filter(kit => leftOf(st, id, kit) > 0),
                        kits = has.filter(kit => !bombSigs.has(kit));
                    return has.some(kit => kit.src !== null && !kit.weaponThrow) ?
                        kits.filter(kit => !kit.weaponThrow) : kits;
                },
                
                // ---- Flasks that splash (Maynard, 12-13) ----
                // A kit that throws what holds a liquid that hurts and can break (a glass flask
                // of acid: see Attacks.isBomb) is a bomb, planned on its own: what a throw of
                // one is worth is what its splash can be expected to do wherever it may land
                // (see Attacks.throwLandings: hitting, by its target; missing, astray;
                // fumbling, by the thrower; and whether it breaks there, Attacks.splashOf):
                // to your pieces, as a strike's damage is (hit, with the chances of kills),
                // less what it does to the enemies' (harm for each HP, and expose for the
                // chance of losing one, as ending a turn in harm costs), less the flask
                // (throwFlask). The splash it leaves on the ground isn't counted (Maynard,
                // 12-13: the next turn's plans weigh it, see Risks.js). Each kind of bomb
                // (what it is and what it holds) is tried once, with the first of them the
                // piece has left. An attack of a piece's own that splashes (Maynard, 12-27: see
                // Traits.js, splash) is one too, that costs nothing but its points.
                bombOf = kit => kit.item ?? kit.innate,
                bombSigs = new Map(), // a bomb kit -> its kind and what it holds, as text
                bombsOf = new Map(squad.map(p => {
                    const groups = new Map();
                    for (const kit of kitsOf.get(p.id)) {
                        if (bombOf(kit) && !kit.weaponThrow && this.game.isBomb(bombOf(kit))) {
                            const liquid = this.game.fluidsIn(bombOf(kit)),
                                sig = (kit.item?.kind ?? kit.src) + JSON.stringify(Object.keys(liquid).sort().map(f => [f, liquid[f]]));
                            bombSigs.set(kit, sig);
                            groups.set(sig, [...groups.get(sig) ?? [], kit]);
                        }
                    }
                    return [p.id, [...groups.values()]];
                })),
                // The bombs piece id has left in st, one of each kind
                bombsLeft = (st, id) => bombsOf.get(id).map(kits => kits.find(kit => leftOf(st, id, kit) > 0)).filter(Boolean),
                // The HP piece q can be expected to lose to a splash of kit's liquid, hit (of a
                // roll of its immersion: see Swimming.splashOn)
                splashHarms = new Map(),
                splashHarm = (q, kit, hit) => {
                    const k = q.id + bombSigs.get(kit) + ':' + hit;
                    if (!splashHarms.has(k)) {
                        splashHarms.set(k, this.game.expectedHarm(q,
                            this.game.splashHarm(this.game.fluidsIn(bombOf(kit)), hit, bombOf(kit).splash?.damage)));
                    }
                    return splashHarms.get(k);
                },
                // Where a throw of bomb kit by piece id from (x, y) at player piece t, with
                // chance (of 1) to hit, could splash: [{x, y, hits:Map(hit -> chance)}], each
                // cell once (see above)
                splashes = new Map(),
                splashCells = (id, kit, x, y, t, chance) => {
                    const k = id + bombSigs.get(kit) + '@' + x + ',' + y + '>' + t.id + ':' + Math.round(chance * 1000);
                    if (!splashes.has(k)) {
                        const cells = new Map();
                        for (const l of this.game.throwLandings({...byId.get(id), x, y}, t, chance * 100)) {
                            const sp = this.game.splashOf(bombOf(kit), l.x, l.y);
                            if (!sp || !(sp.chance > 0)) continue;
                            for (const c of sp.cells) {
                                const ck = nk(c.x, c.y);
                                let cell = cells.get(ck);
                                if (!cell) cells.set(ck, cell = {x:c.x, y:c.y, hits:new Map()});
                                cell.hits.set(c.hit, (cell.hits.get(c.hit) ?? 0) + l.odds * sp.chance);
                            }
                        }
                        splashes.set(k, [...cells.values()]);
                    }
                    return splashes.get(k);
                },
                // What a throw of bomb kit by piece id from (x, y) at player piece t in st
                // would splash on whom: {s (the throw, as shotWith), players:[{q, chance,
                // hp}], enemies:[{q, chance, hp}]} (chance: of being splashed at all, of 1;
                // hp: what it can be expected to lose, all told), or null if it can't
                bombOn = (st, id, x, y, t, kit) => {
                    const s = shotWith(id, kit, x, y, t, flankOf(st, t));
                    if (!s) return null;
                    const players = new Map(), enemies = new Map(),
                        add = (m, q, hits) => {
                            const e = m.get(q.id) ?? {q, chance:0, hp:0};
                            for (const [hit, c] of hits) {
                                e.chance += c;
                                e.hp += c * splashHarm(q, kit, hit);
                            }
                            m.set(q.id, e);
                        };
                    for (const cell of splashCells(id, kit, x, y, t, s.chance)) {
                        const p = livePlayerAt(st, cell.x, cell.y),
                            e = p ? null : enemyAt(st, cell.x, cell.y);
                        if (p) add(players, p, cell.hits);
                        if (e) add(enemies, e, cell.hits);
                    }
                    return {s, players:[...players.values()], enemies:[...enemies.values()]};
                },
                // A splash that hits a piece with chance (of 1), for hp on average all told, as
                // a strike (see struck): the HP it loses, if it's hit, two whole numbers about
                // what it would lose then
                splashStrike = ({chance, hp}) => {
                    const m = chance > 0 ? hp / chance : 0,
                        lo = Math.floor(m),
                        odds = Array(lo + 2).fill(0);
                    odds[lo] = 1 - (m - lo);
                    odds[lo + 1] = m - lo;
                    return {chance:Math.min(1, chance), odds};
                },
                // What a bomb's direct hit on player piece t is worth, from (x, y) in st (for
                // bestShot): the hit's damage and its splash on t, if it breaks there
                bombShot = (st, id, x, y, t, kit) => {
                    const s = shotWith(id, kit, x, y, t, flankOf(st, t));
                    if (!s) return 0;
                    const sp = this.game.splashOf(bombOf(kit), t.x, t.y),
                        hit = sp?.cells.find(c => c.x === t.x && c.y === t.y)?.hit ?? 0;
                    return s.chance * (s.mean + (sp ? sp.chance * splashHarm(t, kit, hit) : 0));
                },
                // Whether piece id has run out in st: it had missiles (see
                // Attacks.noteMissiles), and has none left to throw or shoot, nor has it
                // picked up any.
                outOf = (st, id) => !!byId.get(id).missiles?.length && !st.picked.has(id) &&
                    !kitsOf.get(id).some(kit => kit.src !== null && leftOf(st, id, kit) > 0),
                // How piece id would strike player piece t from (x, y), and how likely it is
                // to hit, with t's flanking flank: {kit, attack (see Attacks.attackOption),
                // chance, odds, mean}, or null if it can't with kit. (The line of fire is
                // the board's: the squad's moves in the plan don't change it.)
                options = new Map(),
                shots = new Map(),
                shotWith = (id, kit, x, y, t, flank) => {
                    if (this.game.cellDist({x, y}, t) > kit.reach) return null;
                    const ok = id + ':' + kit.src + '@' + x + ',' + y + '>' + t.id;
                    let attack = options.get(ok);
                    if (attack === undefined) {
                        attack = this.game.attackOption({...byId.get(id), x, y}, t, kit.item ?? null, kit.kit);
                        if (attack && attack.dist < (kit.least ?? 2)) attack = null;
                        options.set(ok, attack);
                    }
                    if (!attack) return null;
                    const k = ok + ':' + flank;
                    if (!shots.has(k)) {
                        const chance = this.game.hitChance(byId.get(id), t, {
                            a:[x, y], d:[t.x, t.y], flank, attack, defense:statOf(t, 'defense')
                        }) / 100;
                        shots.set(k, {kit, attack, chance, ...oddsOf(byId.get(id), t, attack)});
                    }
                    return shots.get(k);
                },
                // piece id's strike on player piece t past the cells next to it, from (x, y) in
                // st: with the first kit it would use that can (see usable), or null; now, only
                // with one it has the points left for in st; else (for where it's best to stand)
                // not with an attack of its own, which won't be ready again next turn.
                shotOn = (st, id, x, y, t, now = false) => {
                    const flank = flankOf(st, t);
                    for (const kit of usable(st, id)) {
                        if (now ? !can(st, id, kit.cost) : kit.innate) continue;
                        const s = shotWith(id, kit, x, y, t, flank);
                        if (s) return s;
                    }
                    return null;
                },
                // The most hexes off piece id could strike from in st (not throwing its
                // weapon, nor with an attack of its own: see shotOn), 1 if none past the cells
                // next to it.
                reachIn = (st, id) => [...usable(st, id), ...bombsLeft(st, id)]
                    .reduce((r, kit) => (kit.weaponThrow || kit.innate ? r : Math.max(r, kit.reach)), 1),
                // The best expected damage (chance times mean) of piece id's strikes past the
                // cells next to it from (x, y) in st, on player pieces as likely as they're
                // still there (not throwing its weapon).
                bestShot = (st, id, x, y) => {
                    const r = reachIn(st, id);
                    let b = 0;
                    if (r > 1) {
                        for (const t of players) {
                            const c = there(st, t.id), dist = this.game.cellDist({x, y}, t);
                            if (c > 1e-9 && dist > 1 && dist <= r) {
                                const s = shotOn(st, id, x, y, t);
                                if (s && !s.kit.weaponThrow) b = Math.max(b, c * s.chance * s.mean);
                                for (const kit of bombsLeft(st, id)) {
                                    if (!kit.innate && dist <= kit.reach) b = Math.max(b, c * bombShot(st, id, x, y, t, kit));
                                }
                            }
                        }
                    }
                    return b;
                },
                // The best piece id could be expected to do striking one of your pieces next
                // to it (chance times mean, from where it is, unflanked: once), for whether a
                // strike from further off is worth keeping its distance for (see evaluate)
                melees = new Map(),
                meleeOf = id => {
                    if (!melees.has(id)) {
                        const p = byId.get(id);
                        melees.set(id, players.reduce((b, t) => Math.max(b,
                            chanceOf(p, t, {a:[p.x, p.y], d:[t.x, t.y], flank:0, adj:meleeAdj.get(id)}) * oddsOf(p, t).mean), 0));
                    }
                    return melees.get(id);
                },
                // The ground cells with missiles each piece uses on them (see
                // Attacks.missilesNear), within scavenge of it, and how far it is from (x,
                // y) to where it could pick some up (next to them): Infinity if none.
                stashes = new Map(squad.map(p => {
                    const kinds = p.missiles ?? [],
                        cells = [];
                    if (kinds.length) {
                        for (const g of this.game.gameMap.ground.values()) {
                            const has = g.inventory.items.some(it => kinds.includes(it.kind));
                            if (has && this.game.cellDist(p, g) <= A.scavenge) cells.push(g);
                        }
                    }
                    return [p.id, cells];
                })),
                stashDist = (id, x, y) => stashes.get(id)
                    .reduce((m, g) => Math.min(m, Math.max(0, this.game.cellDist({x, y}, g) - 1)), Infinity),
                // How many missiles piece id would pick up at (x, y) (see Attacks.missilesNear)
                pickups = new Map(),
                pickupAt = (id, x, y) => {
                    const k = id + '@' + x + ',' + y;
                    if (!pickups.has(k)) {
                        const near = this.game.missilesNear(byId.get(id), x, y);
                        pickups.set(k, near.reduce((n, m) => n + m.item.count, 0));
                    }
                    return pickups.get(k);
                },
                // Each piece's leap, if it has one that's ready (see Traits.leapOf)
                leaps = new Map(squad.map(p => [p.id, this.game.leapOf(p)]).filter(([id, l]) => l && this.game.innateReady(byId.get(id), l.id))),
                leapers = new Set(squad.filter(p => this.game.leapOf(p)).map(p => p.id)),
                // How far (m) (x, y) is over the nearest of your pieces, from 0 to PERCH_MOST
                perchAt = (x, y) => {
                    const t = players.reduce((b, q) => this.game.cellDist(q, {x, y}) < this.game.cellDist(b, {x, y}) ? q : b);
                    return Math.max(0, Math.min(PERCH_MOST, (this.game.standingTop(x, y) - this.game.standingTop(t.x, t.y) - this.game.world.liftTo(x, t.x)) / pkg.TERRAIN_STEPS_PER_METER));
                },
                takeCosts = new Map(squad.map(p => [p.id, this.game.takeCost(p)])),
                // The damage the player pieces next to squad piece id at (x, y) in state st
                // (those that could reach it) could be expected to do to it next turn (each
                // once, as likely as it's still there), with its footing and their flanking of
                // it there
                threatTo = (st, id, x, y, near) => {
                    const pc = byId.get(id),
                        flank = this.game.flanking(pc, {x, y, hostileAt:(hx, hy) => {
                            const q = livePlayerAt(st, hx, hy);
                            return !!q && reaches(q, hx, hy, pc, x, y);
                        }}).adj;
                    return near.reduce((v, q) => v + there(st, q.id) *
                        chanceOf(q, pc, {a:[q.x, q.y], d:[x, y], flank}) * oddsOf(q, pc, undefined, NOW, flank < 0).mean, 0);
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
                        let shot;
                        // (What ending its turn there costs it, see Risks.riskAt, and as
                        // with exposure below, the chance it's lost to it)
                        const at = riskTo(id, x, y), stay = at.stay + at.heat;
                        if (stay > 0) {
                            const p = byId.get(id),
                                losing = this.game.parentDeathOf(p) === 'death' ? sub(id).length : 1;
                            v -= A.harm * stay + A.expose * losing * Math.min(1, stay / Math.max(1, this.game.hpOf(p)));
                        }
                        // (Those next to it that could reach it, for their heights)
                        for (const [nx, ny] of neighborsOf(x, y)) {
                            const p = livePlayerAt(st, nx, ny);
                            if (p && reaches(p, nx, ny, byId.get(id), x, y)) near.push(p);
                        }
                        if (near.length) {
                            // What the player can be expected to do to it next turn, and the
                            // chance of losing it (and what's linked below it, if that dies
                            // with it: see Game.parentDeathOf).
                            const hp = this.game.hpOf(byId.get(id)),
                                threat = threatTo(st, id, x, y, near),
                                losing = this.game.parentDeathOf(byId.get(id)) === 'death' ? sub(id).length : 1;
                            v -= care.get(id) * (
                                A.exposeHit * threat + A.expose * losing * Math.min(1, threat / Math.max(1, hp))
                            );
                        } else {
                            const d = fdist(x, y),
                                footing = d <= 2 ? Math.max(0, -(this.game.surfaceAt(x, y)?.defenseAdj ?? 0)) : 0,
                                r = reachIn(st, id),
                                stash = outOf(st, id) ? stashDist(id, x, y) : Infinity;
                            if (flee) {
                                // Fleeing (see stanceOf): the further from your pieces, the
                                // better, a step as much as one of approach.
                                v += A.approach * Math.min(d, 30);
                            } else if (stash < Infinity) {
                                // Run out: after the nearest missiles it could pick up.
                                v -= A.approach * stash;
                            } else if (r > 1 && (shot = bestShot(st, id, x, y)) && shot >= STANDOFF_SHARE * meleeOf(id)) {
                                // A reach, a throw or a shot: what it could strike from here
                                // next turn, and only the steps past its reach to go. (With
                                // nothing to strike from here, or nothing near what it
                                // would do next to its target, STANDOFF_SHARE, it closes in, as
                                // any piece.)
                                v += A.standoff * A.hit * shot - A.approach * Math.min(Math.max(0, d - r), 30);
                                if (leapers.has(id)) v += A.perch * perchAt(x, y);
                            } else {
                                v += (d === 2 ? care.get(id) * A.poise : 0) - A.approach * Math.min(d, 30);
                            }
                            v -= care.get(id) * A.footing * footing;
                        }
                    }
                    // Player pieces left flanked, for the strikes to come
                    for (const p of players) {
                        if (there(st, p.id) > 1e-9) v -= A.flankSetup * there(st, p.id) * flankOf(st, p);
                    }
                    return v;
                },
                
                // Every action a piece with the points could take next (steps by resolveStep,
                // on the positions being tried).
                expand = st => {
                    const out = [],
                        // Another state to try, which it gives: st once piece id has done action, for
                        // cost (an action's, if not given), with what else of it that changes
                        next = (id, action, change, cost) => {
                            const n = {...st, ap:spent(st, id, cost), actions:[...st.actions, {id, ...action}], ...change};
                            out.push(n);
                            return n;
                        },
                        occ = occupiedBySquad(st),
                        view = {
                            posOf: id => st.pos.get(id),
                            occupant: (x, y) => {
                                const sq = occ.get(x + ',' + y),
                                    other = sq === undefined ? this.game.pieceAt(x, y) : null;
                                return sq ?? (other && !inSquad.has(other.id) ? other.id : undefined);
                            },
                            pinned: id => this.game.isPinned(byId.get(id)),
                            open: (x, y) => isOpenIn(st, x, y) && !lethal(x, y),
                            // (Not a player piece too far up or down to reach)
                            target: (id, x, y) => {
                                const t = livePlayerAt(st, x, y);
                                return t && reaches(byId.get(id), ...st.pos.get(id), t, x, y) ? t : null;
                            }
                        };
                    // Striking a player piece past the cells next to it (see shotOn), piece id
                    // at (x0, y0), unless it can get away: worth what a strike is (below), less
                    // throwWeapon for throwing its weapon.
                    const strikePast = (id, x0, y0, away) => {
                        for (const t of away ? [] : players) {
                            const dist = this.game.cellDist({x:x0, y:y0}, t),
                                s = (dist > 1 || kitsOf.get(id).some(kit => kit.least === 1)) && there(st, t.id) > 1e-9 ? shotOn(st, id, x0, y0, t, true) : null;
                            if (s) {
                                const src = s.kit.src,
                                    n = next(id, {x:t.x, y:t.y, ranged:true, item:s.kit.item?.id, innate:s.kit.innate?.id}, {
                                        hp:new Map(st.hp),
                                        used:src === null ? st.used :
                                            new Map(st.used).set(id + ':' + src, usedOf(st, id, src) + 1),
                                        gain:st.gain - killValue(st) - (s.kit.weaponThrow ? A.throwWeapon : 0)
                                    }, s.kit.cost),
                                    h = hpOdds(n, t.id),
                                    after = struck(h, s);
                                n.hp.set(t.id, after);
                                n.gain += killValue(n) + (meanOf(h) - meanOf(after)) *
                                    (A.hit + (t.id === this.game.playerCoreId ? A.coreHit : 0));
                            }
                        }
                    };
                    for (const id of ids) {
                        // Leaping, once, if it has one that's ready, wherever it can come down
                        const leap = leaps.get(id);
                        if (leap && !st.leapt.has(id) && can(st, id, leap.cost)) {
                            for (const {x, y} of this.game.leapCells(view, id, leap)) {
                                next(id, {leap:[x, y]}, {
                                    pos:new Map(st.pos).set(id, [x, y]),
                                    leapt:new Set(st.leapt).add(id),
                                    gain:st.gain - A.leap - stepRisk(id, x, y, fdist(x, y) <= 2)
                                }, leap.cost);
                            }
                        }
                        if (!can(st, id)) {
                            // (Not the points for an action, but maybe for an attack of its own:
                            // see Traits.js, attack)
                            if (usable(st, id).some(kit => kit.cost)) strikePast(id, ...st.pos.get(id), flee);
                            continue;
                        }
                        const pc = byId.get(id),
                            // (Fleeing, it strikes only if it can't get further from your
                            // pieces: cornered)
                            [px0, py0] = st.pos.get(id),
                            away = flee && PIECE_TYPES[pc.type].steps(pc).some(([dx, dy]) => {
                                const r = this.game.resolveStep(view, id, dx, dy);
                                return !!r && !r.attack && fdist(r.moves[0][1], r.moves[0][2]) > fdist(px0, py0);
                            });
                        // Swapping with a squad piece next to it that has the points: both
                        // spend them.
                        for (const other of ids) {
                            if (other > id && can(st, other) && this.game.swapOk(view, id, other)) {
                                next(id, {swap:other}, {
                                    pos:new Map(st.pos).set(id, st.pos.get(other)).set(other, st.pos.get(id)),
                                    ap:spent(st, id, undefined, other)
                                });
                            }
                        }
                        for (const [dx, dy] of PIECE_TYPES[pc.type].steps(pc)) {
                            const r = this.game.resolveStep(view, id, dx, dy),
                                // (a step onto dear going, or a climb, costs more, from where
                                // the piece is in st: see Combat.moveCost)
                                cost = !r ? 0 : r.attack ? costs.get(id) : this.game.moveCost(pc, r, gid => st.pos.get(gid));
                            if (!r || !can(st, id, cost) || r.attack && away) continue;
                            if (r.attack) {
                                // Worth the HP it can be expected to take, and the chances of
                                // the kill it makes.
                                const n = next(id, {dx, dy, attack:true}, {hp:new Map(st.hp), gain:st.gain - killValue(st)}),
                                    [t] = r.hits,
                                    h = hpOdds(n, t.id),
                                    after = struck(h, strikeOn(n, id, t));
                                n.hp.set(t.id, after);
                                n.gain += killValue(n) + (A.hit + (t.id === this.game.playerCoreId ? A.coreHit : 0)) * (meanOf(h) - meanOf(after));
                            } else {
                                const [[, x, y]] = r.moves;
                                next(id, {dx, dy}, {
                                    pos:new Map(st.pos).set(id, [x, y]),
                                    // (Less what a climb risks, see climbRisk, and what where
                                    // it steps would cost it, see stepRisk)
                                    gain:st.gain - this.climbRisk(r, gid => st.pos.get(gid)) - stepRisk(id, x, y, fdist(x, y) <= 2)
                                }, cost);
                            }
                        }
                        // Opening a door next to it (a step into it would: see
                        // Fixtures.stepAction), for an action, if it's on the way (nearer the
                        // player than the piece is), which counts as a step of approach.
                        const [px, py] = st.pos.get(id);
                        for (const [dx, dy] of pkg.hex.dirs) {
                            const [tx, ty] = this.game.step(px, py, dx, dy),
                                k = tx + ',' + ty;
                            if (!st.opened.has(k) && can(st, id) && fdist(tx, ty) < fdist(px, py) && this.game.stepAction({owner:pc.owner, x:px, y:py}, tx, ty)) {
                                next(id, {dx, dy, open:true}, {opened:new Set(st.opened).add(k), gain:st.gain + A.approach});
                            }
                            // Striking a barrier there on the way (see Game.barrierAt), for an
                            // action: the plan doesn't count it broken, so it's worth a step of
                            // approach, as opening a door is.
                            if (can(st, id) && fdist(tx, ty) < fdist(px, py) && !this.game.isOpen(tx, ty) &&
                                this.game.canBreakBarrier({...pc, x:px, y:py}, tx, ty)) {
                                next(id, {dx, dy, break:true}, {gain:st.gain + A.approach});
                            }
                        }
                        // Jumping: only it moves, two cells, for an action, but it's exhausted
                        // (see Effects.js), which costs jump. After the steps, so a step wins a
                        // tie. Only over gaps (holes, harm), where walking would take the long
                        // way round. Not within jumpClose of a player
                        // piece, where the points are better spent striking and pulling
                        // back: it's for getting to the player, over holes, say.
                        const [x0, y0] = st.pos.get(id),
                            near = players.some(p => there(st, p.id) > 1e-9 && this.game.cellDist(p, {x:x0, y:y0}) <= A.jumpClose);
                        // (Vaulting, with a pole, only once: see Vaulting.js)
                        const vaults = 'vault:' + id;
                        for (const {x, y, vault} of near ? [] : this.game.jumpCells(view, id, true)) {
                            if (vault && st.leapt.has(vaults)) continue;
                            next(id, {jump:[x, y]}, {
                                pos:new Map(st.pos).set(id, [x, y]), gain:st.gain - A.jump - stepRisk(id, x, y, fdist(x, y) <= 2),
                                ...vault ? {leapt:new Set(st.leapt).add(vaults)} : {}
                            });
                        }
                        strikePast(id, x0, y0, away);
                        // Throwing a bomb at a player piece (see bombOn): worth what its
                        // splash can be expected to do, to your pieces and the enemies', and
                        // the hit's damage, less the flask.
                        for (const kit of away ? [] : bombsLeft(st, id)) {
                            for (const t of players) {
                                const dist = this.game.cellDist({x:x0, y:y0}, t),
                                    b = dist >= (kit.least ?? 2) && dist <= kit.reach && (!kit.innate || can(st, id, kit.cost)) && there(st, t.id) > 1e-9 ?
                                        bombOn(st, id, x0, y0, t, kit) : null;
                                if (!b) continue;
                                const n = next(id, {x:t.x, y:t.y, ranged:true, item:kit.item?.id, innate:kit.innate?.id, splash:true}, {
                                    hp:new Map(st.hp),
                                    used:new Map(st.used).set(id + ':' + kit.src, usedOf(st, id, kit.src) + 1),
                                    gain:st.gain - killValue(st) + (kit.innate ? FREE_SPLASH : -A.throwFlask)
                                }, kit.cost);
                                for (const [q, strike] of [[t, b.s], ...b.players.map(e => [e.q, splashStrike(e)])]) {
                                    const h = hpOdds(n, q.id),
                                        after = struck(h, strike);
                                    n.hp.set(q.id, after);
                                    n.gain += (meanOf(h) - meanOf(after)) * (A.hit + (q.id === this.game.playerCoreId ? A.coreHit : 0));
                                }
                                for (const {q, chance, hp} of b.enemies) {
                                    const losing = inSquad.has(q.id) && this.game.parentDeathOf(q) === 'death' ? sub(q.id).length : 1;
                                    n.gain -= A.harm * hp + A.expose * losing * chance *
                                        Math.min(1, hp / chance / Math.max(1, this.game.hpOf(q)));
                                }
                                n.gain += killValue(n);
                            }
                        }
                        // Picking up its missiles on its cell and next to it, once: pickup
                        // for each (up to 5), and rearm more if it has run out.
                        const count = st.picked.has(id) ? 0 : pickupAt(id, x0, y0);
                        if (count && can(st, id, takeCosts.get(id))) {
                            next(id, {pick:true}, {
                                picked:new Set(st.picked).add(id),
                                gain:st.gain + A.pickup * Math.min(count, 5) + (outOf(st, id) ? A.rearm : 0)
                            }, takeCosts.get(id));
                        }
                    }
                    return out;
                },
                
                // While searching, a partial plan also gets credit for strikes it has
                // set up but not yet made (pieces with the points next to a player piece,
                // each its best strike's expected damage, the best of them up to the
                // actions left), so "step into reach, strike, step back" survives the
                // pruning even though its first step looks bad on its own.
                potential = (st, left) => {
                    const best = [];
                    if (left > 0 && !flee) {
                        for (const id of ids) {
                            if (can(st, id)) {
                                const [x, y] = st.pos.get(id);
                                let b = bestShot(st, id, x, y);
                                for (const [nx, ny] of neighborsOf(x, y)) {
                                    const t = livePlayerAt(st, nx, ny);
                                    if (t && reaches(byId.get(id), x, y, t, nx, ny)) {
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
            // What plan st comes to, as text: where it leaves each piece, with how many points,
            // and what it has done to yours.
            const outcome = st => ids.map(id => st.pos.get(id) + ':' + st.ap.get(id)).join(';') + '|' +
                [...st.hp].map(([id, h]) => id + ':' + h.map(c => c.toFixed(4))).sort().join(';') + '|' +
                [...st.opened, ...st.picked, ...st.leapt, ...[...st.used].flat()].join() + '|' + st.gain.toFixed(4);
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
                // (Each outcome once: the same actions in another order come to the same)
                const seen = new Set();
                beam = [];
                for (const n of next) {
                    if (beam.length >= A.beam) break;
                    const k = outcome(n);
                    if (!seen.has(k)) {
                        seen.add(k);
                        beam.push(n);
                    }
                }
                // the actual choice uses only realized value; prefer the shorter plan on ties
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
