/*  The game: its state, its pieces, their moves and attacks, and how a turn goes. The
    rest of the rules are in the modules it includes, each a JS.Module of methods on the
    game:
        Terrain.js    what's open, floors, solids and barriers, the enemies' distance field
        Sight.js      fog of war: what your pieces can see
        Links.js      link trees: ranks, placing pieces, heal flow, detach and attach
        Movement.js   how a swarm steps, swaps and jumps
        Navigation.js, Formation.js   Go to and Explore's routes, Snake and Tree
        Combat.js     stats, levels, attacks, action points, rally
        Effects.js    status effects
        Items.js      items, inventories and equipment
        Needs.js      thirst, hunger, fatigue and rest
        Decayable.js  what rots, and when
        Fixtures.js   heals, harms, loot, doors and other fixtures
        Goals.js      a map's goals and penalties
        Saving.js     the game as plain data, and the save lockout
        Animation.js  what the view is to animate, and when
    The map's tiles, enemies and enemy turns come from its components (its generators,
    Generators.js, and its enemy AI, EnemyAI.js). */
(pkg => {
    'use strict';
    
    const {PIECE_TYPES, VITAL_UNIT} = pkg;
    
    // ---------------------------------------------------------------------------
    // Game state
    // ---------------------------------------------------------------------------
    pkg.Game = new JS.Class('Game', {
        include:[
            pkg.Terrain, pkg.Sight, pkg.Links, pkg.Movement, pkg.Navigation, pkg.Formation, pkg.Combat, pkg.Goals,
            pkg.Fixtures, pkg.Effects, pkg.Items, pkg.Attacks, pkg.Collect, pkg.Vitals, pkg.Needs, pkg.Decayable, pkg.Saving, pkg.Animation
        ],
        
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            // The components a game is made with when it isn't in a map (one made in a
            // test, say), with every attr at its default.
            NO_MAP:{
                tileGenerator:{type:'proximity', attrs:{}},
                spawnGenerator:{type:'proximity', attrs:{}},
                enemyAI:{type:'squad', attrs:{}}
            }
        },
        
        initialize: function() {
            this.gameMap = null; // {id, name, rules, tileGenerator, spawnGenerator, enemyAI, objectives}: the map being played, set by the App
            this.seed = null;  // the seed the map is made from, set before reset (or random)
            this.character = null; // your core as created, set before reset (see Combat.characterProblem), or null for the default
            this.reset();
        },
        
        reset: function() {
            if (!Number.isInteger(this.seed)) this.seed = pkg.randomSeed();
            this.turn = 1;
            this.nextId = 1;
            this.nextItemId = 1;             // for items (see Items.js)
            this.decaying = new Map();       // turn -> Set of what decays then (see Decayable.js)
            this.nextBand = 1;               // for enemies spawned together (see newBand)
            this.pieces = new Map();         // id -> piece
            this.board = new Map();          // "x,y" -> id
            this.over = false;
            this.outcome = null;             // once over: 'won' or 'lost'
            this.lostBy = null;              // when lost: the index of the objective that lost it, or null for the core
            this.kills = 0;                  // enemy pieces destroyed
            this.combatRolls = 0;            // rolls made in combat, for the next (see Combat.js)
            this.combatLog = [];             // what happened in combat (see Combat.js; not saved)
            this.piecesLost = 0;             // player pieces destroyed
            this.piecesPlaced = 0;
            this.lootOpened = 0;             // loot fixtures emptied
            this.lootTaken = 0;              // gold taken from loot, spent or not
            this.ground = new Map();         // "x,y" -> {x, y, inventory}: what's on the ground (see Items.js)
            this.objectives = this.getMapObjectives().map(() => ({value:false, locked:false, progress:''})); // state of each of the map's goals and penalties
            this.effects = [];               // transient visuals (floating text, flashes)
            this.pendingKills = [];          // kills of this action, their xp not given yet (see Combat.awardKills)
            this.clearAnimation();
            this.rules = pkg.settings.resolveRules(this.gameMap?.rules, 'Game'); // the map's rules, the rest at their defaults (see Settings.js)
            // The map's components (see MapComponent.js), with its attrs for them.
            const {tileGenerator:tiles, spawnGenerator:spawns, enemyAI:ai} = this.gameMap ?? pkg.Game.NO_MAP;
            this.tileGenerator = pkg.TileGenerator.make(tiles.type, this, tiles.attrs);   // places the map's tiles
            this.spawnGenerator = pkg.SpawnGenerator.make(spawns.type, this, spawns.attrs); // and its enemies
            this.enemyAI = pkg.EnemyAI.make(ai.type, this, ai.attrs);                       // which it plays
            this.tiles = new Map();          // "x,y" -> {x, y, kind:"solid" | "hole" | "floor", subtype, ...}: the terrain, plain floor where there's none (see makeTile)
            this.fixtures = new Map();       // "x,y" -> {x, y, type:"heal" | "harm" | "loot", subtype, ...}: what's on open floor (see Fixtures.js)
            this.seenCells = new Set();      // keys of cells that have been in sight (fog of war)
            this.initiativeTurn = null;      // the turn your pieces last got initiative (see noticeEnemies)
            this.lastSaveTurn = null;        // the turn the game was last saved or exported, or null (see canSave)
            const core = this.addPiece('core', 'player', 0, 0);
            this.playerCoreId = core.id;
            if (this.character && !this.characterProblem(this.character)) {
                this.makeCharacter(core, this.character);
            } else {
                this.giveBackgroundItems(core); // (as a character of its background would)
            }
            this.recomputeRanks();
            this.setHp(core, Infinity);
            core.ap = this.actionCost(core); // so it can act on the first turn
            this.selectedId = core.id;
            this.corePath = [[0, 0]];       // the cells the core has been on, in order (the golden path: see extendCorePath)
            this.tileGenerator.start();
            this.revealFixtures();
            this.spawnGenerator.start();
            this.noticeEnemies();
            this.evaluateObjectives();
        },
        
        /*  A generator for one part of the map, seeded from the game's seed and that part's
            name, so each part comes out the same for a seed whatever order the parts are
            made in (e.g. which way the player explores). Only the map is made this way:
            enemy waves, the AI and everything else during play use Math.random. */
        rngFor: function(...parts) {
            return pkg.makeRng(pkg.hashString(this.seed + '|' + parts.join('|')));
        },
        
        key: function(x, y) { return x + ',' + y; },
        
        /*  A number for enemies spawned together, so they can be known as a band: each
            piece of theirs has it (piece.band). */
        newBand: function() {return this.nextBand++;},
        
        /*  A new piece, with the profile profileId (see Combat.giveProfile: an enemy's; if
            not given, a creeper), at full HP. */
        addPiece: function(type, owner, x, y, parentId = null, profileId) {
            const piece = {
                    id:this.nextId++, 
                    type, owner, x, y, parentId,
                    rank:this.rules.rankBase, 
                    trail:[]    // the cells it was on, latest first (see Movement._leaveCell)
                };
            this.giveProfile(piece, profileId);
            this.pieces.set(piece.id, piece);
            this.board.set(this.key(x, y), piece.id);
            return piece;
        },
        
        // Remove a single piece from the board.
        removePiece: function(piece) {
            this.pieces.delete(piece.id);
            this.board.delete(this.key(piece.x, piece.y));
            if (this.selectedId === piece.id) {
                this.selectedId = this.pieces.has(this.playerCoreId) ? this.playerCoreId : null;
            }
        },
        
        pieceAt: function(x, y) {
            const id = this.board.get(this.key(x, y));
            return id ? this.pieces.get(id) : null;
        },
        
        getSelected: function() {return this.selectedId ? this.pieces.get(this.selectedId) : null;},
        getPlayerCore: function() {return this.pieces.get(this.playerCoreId) || null;},
        piecesOf: function(owner) {return [...this.pieces.values()].filter(p => p.owner === owner);},
        parent: function(p) {return p.parentId ? this.pieces.get(p.parentId) : null;},
        children: function(p) {return [...this.pieces.values()].filter(c => c.parentId === p.id);},
        
        coreLevel: function() {
            const c = this.getPlayerCore();
            return c ? c.level : 0;
        },
        
        // Has this piece the action points to act (see Combat.js)?
        canMove: function(p) {return this.canAfford(p);},
        
        // The core has moved to (x, y): adds it to the golden path, which keeps only the
        // last corePathLength steps (the rule), and always where the core is, or was last
        // (see Goals.js).
        extendCorePath: function(x, y) {
            const path = this.corePath,
                most = this.rules.corePathLength + 1;
            path.push([x, y]);
            if (path.length > most) path.splice(0, path.length - most);
        },
        
        // Legal actions for a piece: [{x, y, dx, dy, attack, hits}]
        // The piece and its whole group step together. If any group member would
        // step onto an opposing piece, the action is an attack instead: every such
        // member hits its target and nobody moves. For your pieces, only those it has the
        // action points for (see moveCost), unless afford is false.
        legalMoves: function(piece, mode = 'fixed', afford = true) {
            if (!piece || this.over) return [];
            const mine = piece.owner === 'player' && afford;
            if (mine && !this.canMove(piece)) return [];
            const view = this.boardView(),
                out = [];
            for (const [dx, dy] of PIECE_TYPES[piece.type].steps(piece)) {
                const r = this.resolveStep(view, piece.id, dx, dy, mode);
                if (r && !(mine && !this.canAfford(piece, this.moveCost(piece, r)))) {
                    out.push({x:piece.x + dx, y:piece.y + dy, dx, dy, mode, ...r});
                }
            }
            return out;
        },
        
        // Could `piece` step by (dx, dy) right now, in mode? Same rules as a normal move;
        // optionally refuse to step any piece that moves onto an active harm tile.
        canStep: function(piece, dx, dy, avoidHarm = false, mode = 'fixed') {
            const r = this.resolveStep(this.boardView(avoidHarm), piece.id, dx, dy, mode);
            return !!r && !r.attack;
        },
        
        findMove: function(piece, x, y, mode = 'fixed', afford = true) {
            return this.legalMoves(piece, mode, afford).find(m => m.x === x && m.y === y) || null;
        },
        
        act: function(piece, x, y, mode = 'fixed') {
            const m = this.findMove(piece, x, y, mode);
            if (!m) return false;
            if (m.attack) {
                const {kills, broken} = this.applyHits(piece, m.hits);
                // Your piece advances into the space cleared, if a piece was destroyed or a
                // solid or fixture broken, and the whole group can step there (not onto harm
                // you know of). (To attack without moving, there's Attack: playerAttack.)
                if ((kills || broken) && piece.owner === 'player' && this.pieces.has(piece.id) && this.canStep(piece, m.dx, m.dy, true, mode)) {
                    this.moveGroup(piece, m.dx, m.dy, mode);
                }
            } else {
                this.applyMoves(piece, m.moves);
                this.breakLinks(m.breaks);
            }
            return true;
        },
        
        /*  Carries out piece's attack's hits ({attacker, target}, and solid or fixture
            for a tile or a fixture): strikes at pieces (and what's linked below them),
            damages solids and fixtures. Returns {kills, broken}: pieces destroyed, solids and fixtures broken. */
        applyHits: function(piece, hits) {
            let kills = 0, broken = 0;
            for (const h of hits) {
                if (this.pieces.has(h.attacker.id)) {
                    if (h.solid || h.fixture) {
                        // (A hit roll first, as at a piece: see Attacks.strikeThing)
                        const still = h.solid ? this.tiles.get(this.key(h.target.x, h.target.y)) === h.target :
                            this.fixtures.get(this.key(h.target.x, h.target.y)) === h.target;
                        if (still && this.strikeThing(h.attacker, h.target, !!h.solid, h.attack ?? null)) broken++;
                    } else if (this.pieces.has(h.target.id)) {
                        // (Your piece's melee, as its weapon has it: a spear next to it, say;
                        // see Attacks.attackOption)
                        const option = h.attack ?? (h.attacker.owner === 'player' ?
                                this.attackOption(h.attacker, h.target) : null),
                            attack = h.attack || option?.kind === 'melee' ? option : null,
                            lost = this.strike(h.attacker, h.target, attack);   // includes pieces linked below the target
                        kills += lost.length;
                    }
                }
            }
            return {kills, broken};
        },
        
        // Moves a piece by (dx, dy) in mode (as resolveStep says), if it can. Returns
        // whether it did.
        moveGroup: function(piece, dx, dy, mode = 'fixed') {
            const r = this.resolveStep(this.boardView(), piece.id, dx, dy, mode);
            if (r && !r.attack) {
                this.applyMoves(piece, r.moves);
                this.breakLinks(r.breaks);
            }
            return !!r && !r.attack;
        },
        
        // Damage a piece: it loses dmg HP points (see hurt).
        damage: function(target, dmg, attacker, by = attacker) {
            target.vitals.hp.adjValue(-Math.round(VITAL_UNIT * dmg));
            return this.hurt(target, dmg, attacker, by);
        },
        
        // A piece has lost shown HP points (its HP already down: see damage, and
        // Needs.changeHp); returns the list of pieces destroyed (empty if it survived:
        // it's destroyed at its min HP). Destroying a piece also destroys everything
        // linked below it, each leaving its remains where it was (see
        // Items.leaveRemains). by is the piece the damage is from (the attacker, or who
        // set off a harm). An enemy remembers the last of your pieces to hurt it
        // (lastHitBy), whose kill it is (with what was linked below it), however it dies:
        // that piece earns their xp, once the action is over, with the other kills of the
        // action (see Combat.awardKills).
        hurt: function(target, shown, attacker, by = attacker) {
            this.breakRest(target); // (being hurt ends a rest: see Needs.js)
            if (by?.owner === 'player' && target.owner === 'enemy') target.lastHitBy = by.id;
            this.fx(target.x, target.y, `-${shown}`, '--dmg', {flash:true, bump:attacker ? {from:attacker} : null});
            if (!target.vitals.hp.isEmpty()) return [];
            const lost = this.group(target),
                col = target.owner === 'player' ? '--core' : '--enemy';
            this.logCombat({kind:'destroyed', d:this.whoOf(target), linked:lost.length - 1});
            for (const g of lost) {
                this.removePiece(g);
                this.leaveRemains(g);
                if (g.owner === 'player') {
                    this.piecesLost++;
                } else {
                    this.kills++;
                }
            }
            // A burst where each was. `piece` keeps it drawn until then, since in the enemies'
            // turn that can be after it's gone (see actionStart).
            for (const g of lost.slice(1)) {
                this.fx(g.x, g.y, '', col, {burst:true, delay:80, piece:{...g}});
            }
            this.fx(target.x, target.y, '', col, {burst:true, piece:{...target}});
            if (lost.some(g => g.id === this.playerCoreId)) this.endGame('lost');
            this.recomputeRanks();
            const enemies = lost.filter(g => g.owner === 'enemy');
            if (target.lastHitBy != null && enemies.length) {
                this.pendingKills.push({killerId:target.lastHitBy, count:enemies.length, xp:enemies.reduce((n, g) => n + g.xpValue, 0)});
            }
            return lost;
        },
        
        // ---- Tiles ----
        // Your pieces have moved (or one was placed): the tiles they now need, the fixtures
        // they now find, and any enemies that come of where they've gone.
        piecesMoved: function() {
            this.tileGenerator.piecesMoved();
            this.revealFixtures();
            this.spawnGenerator.piecesMoved();
        },
        
        // ---- Turn flow ----
        // Your pieces act in any order, each as often as its action points allow (see
        // Combat.js). Only the piece you choose spends them; pieces it carries keep theirs.
        // Your piece acts (moves or attacks): in its movement mode, or the one given.
        playerAct: function(piece, x, y, mode = 'fixed') {
            // Into a fixture in the way that a step does something to (a door: see
            // Fixtures.stepAction): that, if it can, and nothing else.
            const step = piece?.owner === 'player' ? this.stepAction(piece, x, y) : undefined;
            if (step !== undefined) return !!step && this.playerUse(piece, x, y, step.action);
            const m = piece?.owner === 'player' ? this.findMove(piece, x, y, mode) : null;
            if (!m) return false;
            const cost = this.moveCost(piece, m);
            if (!this.act(piece, x, y, mode)) return false;
            this.spend(piece, cost);
            this.afterPlayerAction();
            return true;
        },
        
        // ---- Attack ----
        // A piece of yours can attack a cell next to it, for an action, without stepping:
        // an enemy piece there, a solid it can break, or a fixture you know of with HP that
        // it can damage, in the way or not (see Fixtures.canBreakFixture). Only it attacks
        // (not what's linked below it), and it doesn't advance after.
        
        /*  Piece p's attack on (x, y), {attacker, target} (and solid or fixture), or null if
            there's nothing there it can attack. */
        attackAt: function(p, x, y) {
            const t = this.pieceAt(x, y),
                tile = this.tiles.get(this.key(x, y)),
                f = this.fixtureAt(x, y);
            let hit = null;
            if (t && t.owner !== p.owner) {
                hit = {attacker:p, target:t};
            } else if (this.canBreak(p, tile)) {
                hit = {attacker:p, target:tile, solid:true};
            } else if (this.canBreakFixture(p, f)) {
                hit = {attacker:p, target:f, fixture:true};
            }
            return hit;
        },
        
        /*  The cells piece p can attack now, in attack mode (or throwing, an item it has to
            throw: see Attacks.throwables), each {x, y, attack, target, solid, fixture}: any
            cell in its range it can attack (see Attacks.attackOption; in sight and in the
            line of fire, past the cells next to it) with something there to attack (see
            Attacks.thingAt: an enemy, else a fixture with HP, else a solid, whether or not it
            could do it any harm), or throwing, with nothing there (target null: what's
            thrown lands there). None if it isn't yours or hasn't the points. */
        attackTargets: function(p, throwing = null) {
            if (p?.owner !== 'player' || !this.canAfford(p)) return [];
            const out = [],
                reach = Math.max(1, ...(this.rangeBands(p, throwing)?.bands ?? []).map(b => b.to)),
                kit = this.attackKit(p, throwing),
                // (What's in sight, once: see Sight.cellsInSight, which inSight asks each time)
                sight = this.cellsInSight();
            for (const c of pkg.hex.disk(p.x, p.y, reach)) {
                const dist = pkg.hexDist(p, c);
                if (dist < 1 || (dist > 1 && sight && !sight.has(this.key(c.x, c.y)))) continue;
                const thing = this.thingAt(p, c.x, c.y);
                // (A cell with nothing to hit: for a throw or a shot, not a reach; one of your
                // pieces is in the way, a solid would be a thing)
                if (!thing && (!(throwing || kit.ammo) || this.pieceAt(c.x, c.y))) continue;
                const attack = this.attackOption(p, thing?.target ?? c, throwing, kit);
                if (attack && (thing || attack.kind !== 'melee')) out.push({x:c.x, y:c.y, attack, target:thing?.target ?? null, solid:!!thing?.solid, fixture:!!thing?.fixture});
            }
            return out;
        },
        
        /*  Whether piece p has something it could hurt to attack now: an enemy it can
            reach or shoot (see Attacks.attackOption), or next to it, a solid or a fixture it
            could break (see attackAt). For the turn ending by itself (and quicker than
            attackTargets). */
        canAttack: function(p) {
            return p?.owner === 'player' && this.canAfford(p) &&
                (this.piecesOf('enemy').some(e => this.attackOption(p, e)) ||
                    pkg.hex.dirs.some(([dx, dy]) => {
                        const hit = this.attackAt(p, p.x + dx, p.y + dy);
                        return hit && (hit.solid || hit.fixture);
                    }));
        },
        
        /*  Piece p attacks (x, y), if it can (see attackTargets; with throwing, by throwing
            it), for an action: an enemy (see Combat.strike), a solid or a fixture (see
            Attacks.strikeThing), or throwing at a cell with nothing to hit, one of what it
            throws lands there. Returns whether it did. */
        playerAttack: function(p, x, y, throwing = null) {
            const t = this.attackTargets(p, throwing).find(c => c.x === x && c.y === y),
                done = !!t;
            if (done) {
                if (t.target) {
                    this.applyHits(p, [{attacker:p, target:t.target, solid:t.solid, fixture:t.fixture, attack:t.attack}]);
                } else {
                    this.spendMissile(p, t.attack, x, y);
                }
                if (this.pieces.has(p.id)) this.spend(p);
                this.afterPlayerAction();
            }
            return done;
        },
        
        afterPlayerAction: function() {
            this.awardKills();
            this.noticeEnemies();
            this.autoCollect(); // (see Collect.js)
            this.evaluateObjectives();
            if (this.over) return;
            // Auto-end once no piece can act and there's nothing to spend gold on.
            const canAct = this.piecesOf('player').some(p => this.legalMoves(p).length || this.canDetach(p) || this.canAttach(p) || this.canSwap(p) || this.canJump(p) ||
                this.canRally(p) || this.canAttack(p) || this.canUse(p));
            if (!canAct && !this.canAffordPlace()) { this.endPlayerTurn(); return; }
            // The selection stays where it is, even on a piece that has acted.
        },
        
        playerWait: function() {
            if (this.over) return;
            this.endPlayerTurn();
        },
        
        // The rest of the turn: the enemies', then the environment's (tiles, spawning),
        // then housekeeping: your pieces' needs tick (and do what they do to HP), every
        // piece gets back action points, rallying pieces HP, then its status effects count
        // down (in that order, so an effect for a turn still counts at its end).
        endPlayerTurn: function() {
            this.awardKills();
            this.enemyPhase();
            if (this.over) return;
            this.noticeEnemies();
            const core = this.getPlayerCore();
            if (core && !this.getSelected()) this.selectedId = core.id;
            this.turn++;
            this.tickFixtures();
            if (this.over) return;
            this.tickDecay();
            this.spawnGenerator.turnEnded();
            this.tickVitals();
            this.tickNeeds();
            if (this.over) return;
            this.recoverAp();
            this.rallyHeal();
            this.tickEffects();
            this.noticeEnemies();
            this.autoCollect();
            this.evaluateObjectives();
        },
        
        // The enemies' turn, played by the enemy AI. Each squad's actions are animated one
        // after another, squads at once (see actionStart): each squad is a track (the AI
        // sets this.track), and each of its actions ends with endAction.
        enemyPhase: function() {
            const now = performance.now();
            for (const [track, end] of this.trackEnds) {
                if (end < now) this.trackEnds.delete(track);
            }
            try {
                this.enemyAI.takeTurn();
            } finally {
                this.endAction();
                this.track = null;
            }
        }
    });
})(hc);
