/*  Your pieces doing things by themselves, a turn at a time, till they're done or
    something happens: Go to and Explore (a piece goes somewhere: see Navigation.js; those
    it leads come along after it: see Follow.js) and Down (the turns go by while all your pieces
    are down: settling, resting, nodding off or sleeping: see Needs.js).
    Only one at a time: starting one stops the last. Each step comes once the last has
    played (see navStep); it stops, saying why, when it's done or can't go on, when one of
    your pieces is hurt, when an enemy comes into view (but your pieces stay down: you end
    the turns), and when you press a key or click (interrupt: but a click doesn't stop the
    turns going by while all your pieces are down).
    
    pkg.AutoPilot(deps) makes one, for the App: deps are endTurn() (ends your turn, as End
    Turn does), afterTurn() (after an action: GameView.afterTurn) and cancelModes() (ends
    any mode the board is in: Place, Jump...). It gives:
        start(kind, target)  the selected piece starts: kind 'goto' (to target, [x, y]),
                             'explore' or 'down'
        stop(note)           stops, saying why (an i18n key, or '' for nothing)
        interrupt(click)     a key or a click (click true, or a key with the piece menu
                             open): stops, and returns whether it was going. While all
                             your pieces are down, a click (or a key for the menu) doesn't
                             stop the turns going by (and goes on to do what it does).
        status()             what the status line should say for it: why it last stopped
                             (till you point at another cell), or '' */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:V} = pkg,
        {game, draw} = V,
        GENERATOR = 'generator:', // (see enemiesInSight)
        ROUNDS = 4,  // how many times Explore comes to the same cell, with nothing new, before it stops
        LAG = 3,     // how far (hexes) one that's coming along falls behind its leader before that waits for it
        MOST_WAIT = 4, // ...and for how many turns running, at most
        MOST_HELD = 8, // how many turns running Go to waits for somebody in the way to move on
        MOST_AIMS = 8; // how many times Go to picks somewhere near to head for, with nothing new seen, before it stops
    
    pkg.AutoPilot = ({endTurn, afterTurn, cancelModes}) => {
        let nav = null,      // what's going on (see startNav), or null
            navNote = '',    // why it last stopped, shown until you next press a key or click, or point at another cell
            navNoteAt = null; // the cell pointed at when it stopped (V.hover then)
        
        const
            // ---- Go to and Explore ----
            // The selected piece goes somewhere by itself, a step a turn (see Navigation.js), and
            // those it leads come along after it (see Follow.js). After each step the turn
            // ends, and the next step comes once that turn has played (or after a move's time,
            // with animation off). It stops on getting there (Go to), when there's no way on,
            // when one of your pieces is hurt or an enemy comes into view that wasn't in sight
            // the step before, and when you press a key or click. Go to somewhere it can't get
            // to goes as near as it can (see gotoRoute). Where there's no walking on
            // it jumps (Maynard, 12-23: see Navigation.js), but not with an enemy in sight: a
            // jump leaves it exhausted, so that's yours to do.
        
            // The ids of the enemies you can see, near enough to matter (see
            // Stealth.enemiesNear), and of the creature generators (each "generator:" and its
            // cell's key: Maynard, 12-11, as an enemy, see Spawners.generatorsInSight).
            enemiesInSight = () => new Set([
                ...game.enemiesNear().map(e => e.id), ...game.generatorsInSight().map(f => GENERATOR + game.key(f.x, f.y))
            ]),
            
            // What an id from enemiesInSight is: the enemy, or the generator.
            seenOf = id => String(id).startsWith(GENERATOR) ?
                game.gameMap.fixtures.get(Number(String(id).slice(GENERATOR.length))) : game.pieces.get(id),
            
            // Your pieces' HP, by id.
            playerHp = () => new Map(game.piecesOf('player').map(p => [p.id, p.vitals.hp.value])),
            
            /*  Whether piece id's HP, was the last time, is down to is (undefined: gone) by
                more than it can go on through: anything but the heat it's walked past since
                (Maynard, 12-22; see Heat.js, heatTaken), or that too once it's down to half
                its HP, or staying put (Down). */
            isHurt = (id, was, is) => {
                if (is === undefined) return true;
                const taken = game.heatTaken?.get(id) ?? 0,
                    heat = nav.kind === 'down' || is <= game.pieces.get(id).vitals.hp.effectiveMax / 2 ? 0 :
                        taken - (nav.heat?.get(id) ?? 0);
                return is < was - heat * pkg.VITAL_UNIT - 1e-6;
            },
            
            /*  Whether piece q has the points for a move costing cost (an action, if not
                given) now: and for an action too, as a piece of yours needs those to move at
                all, even onto going that costs less, a dirt path say (see Game.legalMoves). */
            ready = (q, cost) => game.canMove(q) && game.canAfford(q, cost),
            
            /*  Stops going (if it was), saying why: note is an i18n key, or '' for nothing. */
            stopNav = note => {
                if (nav) clearTimeout(nav.timer);
                nav = null;
                navNote = note ? i18n(note) : '';
                navNoteAt = V.hover;
                draw();
            },
            
            /*  Why going on would stop, after a step or a turn (an i18n key, or '' if it goes
                on): the game's over, one of your pieces was hurt, or an enemy came into view (a
                piece that slips and falls doesn't stop it: it gets up and goes on, see
                navStep; Maynard, 12-12). Remembers what's in sight and the HP for next time,
                and the enemies that came into view (nav.seen, their ids). */
            navStopReason = () => {
                const enemies = enemiesInSight(),
                    hp = playerHp(),
                    hurt = [...nav.hp].some(([id, was]) => isHurt(id, was, hp.get(id))),
                    seen = (nav.seen = [...enemies].filter(id => !nav.enemies.has(id))).length > 0,
                    // (A crystal's about to burst: see Discharges.lightFuse)
                    lit = (game.fusesLit ?? 0) !== nav.fusesLit,
                    // (Food on a fire is done: Maynard, 12-23, see Cooking.js)
                    cooked = (game.foodReady ?? 0) !== nav.foodReady,
                    // (Something hidden found, or all but: Maynard, 12-31, see Secrets.js)
                    hidden = (game.secretsFound ?? 0) !== nav.secretsFound,
                    // (The wind rising, where it would put one over a ledge, say: see Gusts.js)
                    windy = [nav.id, ...nav.ids].some(id => game.pieces.has(id) && game.windThreatens(game.pieces.get(id)));
                nav.enemies = enemies;
                nav.hp = hp;
                nav.heat = new Map(game.heatTaken);
                nav.fusesLit = game.fusesLit ?? 0;
                nav.foodReady = game.foodReady ?? 0;
                nav.secretsFound = game.secretsFound ?? 0;
                return game.over ? 'nav-over' : hurt ? 'nav-hurt' : lit ? 'nav-lit' : cooked ? 'nav-cooked' : windy ? 'nav-wind' :
                    seen ? 'nav-enemy' : hidden ? 'nav-hidden' : '';
            },
            
            /*  The way on for piece p, going where nav says: a route, null if there's none
                (Go to: it's as near as it can get), or 'wait', for somebody to move on. */
            navRoute = p => nav.kind === 'goto' ? gotoRoute(p) : nav.wary && game.exploreRoute(p, true) || game.exploreRoute(p),
            
            /*  Go to's (Maynard, 12-30: "just try to get as close as possible and then stop
                rather than stopping immediately"): to nav.target, if there's a way, whoever
                (a person) stands on it or in the way now; else to the nearest it can get
                (nav.aim), from where it looks again, as it may see more by then, or whatever
                was there may have gone. Somebody in its next cell, with no way round worth
                taking, it waits for (nav.held turns), then takes people as in the way
                (nav.firm). On the target itself, it only waits for one walking by. */
            gotoRoute = p => {
                const {target} = nav, isAt = to => p.x === to[0] && p.y === to[1];
                if (nav.aim && isAt(nav.aim)) nav.aim = null;
                for (const to of nav.aim ? [nav.aim, target] : [target]) {
                    let route = game.routeTo(p, ...to, !nav.firm);
                    const at = route && game.adjacent(p, {x:route[0][0], y:route[0][1]}) ? game.pieceAt(...route[0]) : null;
                    if (game.isPerson(at)) {
                        if ((route.length > 1 || at.goingTo) && nav.held < MOST_HELD) {
                            nav.held++;
                            return 'wait';
                        }
                        if (route.length > 1) nav.firm = true;
                        route = nav.firm ? game.routeTo(p, ...to) : null;
                    }
                    if (route) {
                        if (to === target) nav.aim = null;
                        return route;
                    }
                }
                const {size} = game.gameMap.seenCells;
                if (nav.known !== size) Object.assign(nav, {known:size, aims:0});
                nav.aim = nav.aims++ < MOST_AIMS ? game.nearestTo(p, ...target) : null;
                return nav.aim && game.routeTo(p, ...nav.aim);
            },
            
            /*  Whether one of those coming along after piece p has fallen behind, so p waits
                for it: more than LAG from its leader, with a way to it (see Follow.js); but
                not more than MOST_WAIT turns running. */
            waitsFor = p => (nav.waited ?? 0) < MOST_WAIT && !game.enemyInSight() &&
                game.piecesOf('player').some(q => q !== p && game.isBehind(q) && game.cellDist(q, game.guideOf(q)) > LAG && game.followStep(q)),
            
            /*  Whether piece p, exploring, having done did (see navStep), is going round and
                round: for the ROUNDS-th time on the same cell, with nothing new come upon since
                it first was. */
            goesRound = (p, did) => {
                const {size} = game.gameMap.seenCells, k = game.key(p.x, p.y);
                if (nav.known !== size || did !== 'step') Object.assign(nav, {known:size, been:new Map()});
                nav.been.set(k, (nav.been.get(k) ?? 0) + 1);
                return nav.been.get(k) >= ROUNDS;
            },
            
            /*  The piece going, or one that comes along with it, that's lying prone (slipped,
                say: see Prone.js) and can stand up now (the points, the room), the piece going
                first; or null. */
            proneToStand = p => [p, ...nav.ids.map(id => game.pieces.get(id))]
                .find(q => q && game.isProne(q) && game.canToggleProne(q)) ?? null,
            
            /*  The next step: plans the way from where the piece is now and takes a step along
                it, while it has the action points; without them, it ends the turn and waits for
                that turn to play. A shut door next on the way, it opens (a step into it does),
                and steps through it next; one of your own pieces, it swaps with. Lying prone (it
                slipped, say), it stands up first, waiting for the turn with the points for it,
                and so do those coming along that can (Maynard, 12-12: a slip doesn't stop it);
                with no room to stand, it stops. It waits for one of those that has fallen
                behind (see waitsFor). */
            navStep = () => {
                const p = game.pieces.get(nav.id),
                    turn = game.turn;
                let stop = '', did = '';
                // (Nothing's collected with an enemy in sight, or a creature generator. Out of
                // their sight again, it leaves what lies there be, for as many steps as it would
                // go for it, with anywhere else to go: or it went in and out of it for ever)
                if (game.enemyInSight()) nav.wary = game.gameMap.rules.exploreDetour;
                if (!p || game.over) {
                    stop = game.over ? 'nav-over' : 'nav-lost';
                } else if (nav.kind === 'down') {
                    // All down: the turns go by while they are (see Needs.js), till one of them
                    // is up again (and you can play it).
                    if (game.allDown()) {
                        endTurn();
                    } else {
                        stop = 'rest-done';
                    }
                } else if (nav.kind === 'explore' && !game.enemyInSight() && game.nextCollect(p)) {
                    // Something on or next to its cell it auto-collects, exploring: it takes
                    // it (see Collect.js), with the points, else the turn ends to wait for them.
                    // (Not with an enemy in sight, one that was when it set out: it goes on)
                    if (!game.canAfford(p, game.takeCost(p))) {
                        endTurn();
                    } else if (game.playerCollect(p)) {
                        did = 'take';
                    } else {
                        stop = 'nav-blocked';
                    }
                } else if (game.isProne(p) && game.proneProblem(p) === 'room') {
                    // (Lying prone with no room to stand, it doesn't crawl there by itself)
                    stop = 'nav-prone';
                } else if (game.isProne(p) && !game.canToggleProne(p)) {
                    endTurn();
                } else if (proneToStand(p)) {
                    if (game.playerToggleProne(proneToStand(p))) {
                        did = 'stand';
                    } else {
                        stop = 'nav-blocked';
                    }
                } else if (waitsFor(p)) {
                    nav.waited = (nav.waited ?? 0) + 1;
                    endTurn();
                } else {
                    const route = navRoute(p);
                    if (route === 'wait') {
                        endTurn();
                    } else if (!route) {
                        const goes = nav.kind === 'goto';
                        stop = game.unafraid(() => goes ? game.routeTo(p, ...nav.target) : game.exploreRoute(p)) ? 'nav-crystal' :
                            goes ? 'nav-near' : 'nav-explored';
                    } else {
                        // The step on, if it can make it, points or not (dear going costs more:
                        // see Combat.moveCost). Without the points (an action's too, for a
                        // step onto cheaper going: see ready), the turn ends, to wait for them.
                        const [x, y] = route[0], jumps = !game.adjacent(p, {x, y}),
                            move = jumps ? null : game.findMove(p, x, y, false),
                            // One of yours in the way: it swaps with it, once both have the points.
                            mine = jumps ? null : (q => q?.owner === 'player' ? q : null)(game.pieceAt(x, y)),
                            // A shut door on the way: the step opens it (see Fixtures.stepAction).
                            opens = !jumps && game.stepAction(p, x, y);
                        if (jumps && enemiesInSight().size) {
                            stop = 'nav-jump-enemy';
                        } else if (!ready(p, move && !move.attack ? game.moveCost(p, move) : undefined)) {
                            endTurn();
                        } else if (mine) {
                            if (game.swapTargets(p).includes(mine) && game.playerSwap(p, mine)) {
                                did = 'step';
                            } else if (!game.isOverloaded(mine) && !game.isDown(mine) && !game.canMove(mine)) {
                                endTurn();
                            } else {
                                stop = 'nav-blocked';
                            }
                        } else if (jumps) {
                            if (game.playerJump(p, x, y)) {
                                did = 'jump';
                            } else {
                                stop = 'nav-blocked';
                            }
                        } else if (opens && game.playerAct(p, x, y)) {
                            did = 'open';
                        } else if (move && !move.attack && game.playerAct(p, x, y)) {
                            did = 'step';
                        } else {
                            stop = 'nav-blocked';
                        }
                    }
                }
                if (did) {
                    afterTurn();
                    if (did === 'step' || did === 'jump') Object.assign(nav, {waited:0, held:0, wary:Math.max(0, nav.wary - 1)});
                    if (nav.kind === 'goto' && p.x === nav.target[0] && p.y === nav.target[1]) {
                        stop = 'nav-arrived';
                    }
                }
                stop ||= navStopReason() || (nav.kind === 'explore' && did && goesRound(p, did) ? 'nav-round' : '');
                // (It can't move at all: it's overloaded. See Items.isOverloaded.)
                if (stop === 'nav-blocked' && game.isOverloaded(p)) stop = 'nav-overloaded';
                // (An enemy in view doesn't get your pieces up: you end the turns yourself, then.)
                if (stop === 'nav-enemy' && nav.kind === 'down') stop = 'rest-enemy';
                // A step (or a door opened) that leaves the piece without the points for another
                // ends the turn with it (so the turn is one beat, below).
                if (!stop && (did === 'step' || did === 'jump' || did === 'open') && game.turn === turn && !game.canMove(p)) {
                    endTurn();
                }
                if (stop) {
                    // Stopped by enemies coming into view: the view frames the piece and them.
                    if (stop === 'nav-enemy' || stop === 'rest-enemy') {
                        const seen = nav.seen.map(seenOf).filter(e => e);
                        // (Each where it's seen from the piece: through a level bridge, there)
                        V.frame([p, ...seen].map(q => {
                            const s = q === p ? q : game.wayTo(p, q).to;
                            return [s.x, s.y];
                        }));
                    }
                    stopNav(stop === 'nav-over' ? '' : stop);
                } else {
                    // The next step once what's shown has played; and a turn takes at least a
                    // beat (a step's time), even one where nothing you can see happens, so the
                    // pace is the same whatever's out of sight, and you see the points come back.
                    const {ANIM} = pkg.cfg,
                        beat = pkg.animMs(ANIM.MOVE_MS),
                        wait = Math.max(game.animationEnd() - performance.now(), ANIM.on ? 0 : beat, game.turn !== turn ? beat : 0);
                    nav.timer = setTimeout(navStep, wait + 20);
                }
            },
            
            /*  The selected piece goes: kind 'goto' (to target, [x, y]) or 'explore' (on toward
                the nearest place you haven't seen, again and again); or the turns go by while all
                your pieces are down: kind 'down' (see Needs.js). */
            startNav = (kind, target) => {
                const p = game.getSelected();
                stopNav('');
                cancelModes();
                if (p && !game.over) {
                    // (ids: those that come along with it, all that's linked below it)
                    nav = {
                        kind, target, held:0, wary:0, id:p.id, enemies:enemiesInSight(), hp:playerHp(), heat:new Map(game.heatTaken),
                        fusesLit:game.fusesLit ?? 0, foodReady:game.foodReady ?? 0, secretsFound:game.secretsFound ?? 0,
                        timer:null, ids:game.group(p).filter(q => q !== p).map(q => q.id)
                    };
                    navStep();
                }
            };
        
        return {
            start:startNav,
            stop:stopNav,
            interrupt:click => {
                if (click && nav?.kind === 'down') return false;
                const going = !!nav;
                stopNav('');
                return going;
            },
            status:() => {
                // Why it stopped gives way once you point at another cell.
                if (navNote && !(V.hover?.x === navNoteAt?.x && V.hover?.y === navNoteAt?.y)) navNote = '';
                // (Going somewhere or resting, what's under the pointer shows, as ever.)
                return navNote;
            }
        };
    };
})(hc);
