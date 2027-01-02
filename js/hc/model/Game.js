/*  The game: its state, its pieces, their moves and attacks, and how a turn goes. The
    rest of the rules are in the modules it includes, each a JS.Module of methods on the
    game:
        Terrain.js    what's open, floors, solids and barriers, the enemies' distance field
        Sight.js      fog of war: what your pieces can see
        Links.js      link trees: ranks, detach and attach
        Movement.js   how a swarm steps, swaps and jumps
        Navigation.js, Follow.js      Go to and Explore's routes, your pieces after their leaders
        AutoFight.js                  your followers' auto-pilot
        Boons.js      what leaders' backgrounds do for those they lead
        Characters.js what a creature is (species, backgrounds, profile), character creation
        Combat.js     stats, levels, attacks, action points, rally
        Effects.js    status effects
        Items.js      items and inventories (and Equipment.js, equipping; Reach.js, what a
                      piece can get at, and taking, dropping and transferring it; Eating.js;
                      Flasks.js, fluid sources, filling and pouring)
        Liquids.js    liquids (mixes of fluids; and Bodies.js, blood and drink; Swimming.js,
                      wading, swimming and currents)
        Needs.js      thirst, hunger, fatigue and rest
        Schedule.js   what's due to happen on a turn to come
        Decayable.js  what rots, and when
        Fixtures.js   heals, harms, doors and other fixtures
        Spawners.js   creature generators, and what they spawn staying near them
        Devourers.js  the enemies that eat metal
        Veins.js        the veins of ore in the rock
        Litter.js       the bits of rock and metal lying about from the start
        Trails.js       marks on the floor that lead somewhere
        Stealth.js    which enemies have noticed your pieces, and how they come to
        Trade.js      buying and selling at a shop
        Traits.js     what a creature is like (and TraitPoints.js, buying traits with levels)
        Quests.js     the graph of what you're doing, and its pointers
        Talks.js      conversations with people who have something to say
        Wander.js     people who walk about
        Saving.js     the game as plain data, and the save lockout
        Animation.js  what the view is to animate, and when
    The map's tiles, enemies and enemy turns come from its components (its generators,
    Generators.js, and its enemy AI, EnemyAI.js). */
(pkg => {
    'use strict';
    
    const {PIECE_TYPES, VITAL_UNIT, EFFECT_EXHAUSTED, DAMAGE_BLUDGEONING, PARENT_DEATHS, AP_UNIT} = pkg,
        {I18N:{get:i18n}} = myt,
        
        /*  What a piece of yours can do on the board on its turn, by id: a move (a click or a
            key), and what the piece menu's items of the same ids do (see Menus.js, items).
            Each has its check (can: the name of the game's method that says whether piece p
            can now; it enables the menu's item, but for Attack, which is always there to
            show the piece's range) and whether being able to keeps the turn from ending by
            itself (keepsTurn: see afterPlayerAction; resting and sleeping cost nothing, so
            they don't). The turn's end asks them in this order. The menu's other items look
            at the piece, send it off by itself, or throw. */
        PIECE_ACTIONS = {
            move:{can:'hasMoves', keepsTurn:true},
            detach:{can:'canDetach', keepsTurn:true},
            attach:{can:'canAttach', keepsTurn:true},
            swap:{can:'canSwap', keepsTurn:true},
            jump:{can:'canJump', keepsTurn:true},
            tumble:{can:'canTumble', keepsTurn:true},
            rally:{can:'canRally', keepsTurn:true},
            attack:{can:'canAttack', keepsTurn:true},
            use:{can:'canUse', keepsTurn:true},
            dig:{can:'canDig', keepsTurn:true},
            shovel:{can:'canShovel', keepsTurn:true},
            rest:{can:'canRest', keepsTurn:false},
            sleep:{can:'canSleep', keepsTurn:false},
            // (Lying down or standing up doesn't keep the turn from ending by itself)
            prone:{can:'canToggleProne', keepsTurn:false},
            // (Praying doesn't either: it always could, Maynard, 12-20, see Prayer.js)
            pray:{can:'canPray', keepsTurn:false},
            // (Nor searching, as it always can: see Secrets.js)
            search:{can:'canSearch', keepsTurn:false},
            // (Nor pushing or pulling something: see Hauling.js)
            haul:{can:'canHaul', keepsTurn:false},
            // (Nor setting up a ladder: see Ladders.js)
            ladder:{can:'canSetLadder', keepsTurn:false},
            // (Nor laying out or rolling up a bedroll: see Beds.js)
            bedroll:{can:'canBedroll', keepsTurn:false}
        },
        KEEPS_TURN = Object.keys(PIECE_ACTIONS).filter(id => PIECE_ACTIONS[id].keepsTurn);
    
    // ---------------------------------------------------------------------------
    // Game state
    // ---------------------------------------------------------------------------
    pkg.Game = new JS.Class('Game', {
        include:[
            pkg.Terrain, pkg.Light, pkg.Sight, pkg.Links, pkg.Movement, pkg.Vaulting, pkg.Navigation, pkg.Follow, pkg.AutoFight, pkg.Boons, pkg.Characters, pkg.Combat,
            pkg.Skills, pkg.SkillUses, pkg.Quests, pkg.Talks,
            pkg.Fixtures, pkg.Bound, pkg.Secrets, pkg.Slides, pkg.Hauling, pkg.Ladders, pkg.Beds, pkg.Elevators, pkg.Spawners, pkg.Stealth, pkg.Devourers, pkg.Litter, pkg.Trails, pkg.CaveLights, pkg.Veins, pkg.Effects, pkg.Liquids, pkg.Swimming, pkg.Bodies, pkg.Flow, pkg.Gases, pkg.Fires, pkg.Lighting, pkg.Ailments, pkg.Cooking, pkg.Recipes, pkg.Crafts,
            pkg.Items, pkg.Equipment, pkg.Reach, pkg.Eating, pkg.Flasks, pkg.Absorbents, pkg.Verbs, pkg.Digging, pkg.Durability, pkg.Quality, pkg.Hides,
            pkg.Repair, pkg.Prayer, pkg.Trade, pkg.People, pkg.Wander, pkg.Recruits, pkg.Keepers, pkg.Attacks, pkg.Collect, pkg.AutoEat, pkg.Vitals,
            pkg.Needs, pkg.Schedule, pkg.Decayable, pkg.Saving, pkg.Animation, pkg.Prone, pkg.Harms, pkg.Heat, pkg.Knockback, pkg.Winds, pkg.Signs, pkg.Discharges, pkg.Gusts, pkg.Lamps, pkg.Risks,
            pkg.Traits, pkg.TraitPoints, pkg.Dolls
        ],
        
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            // The components a game is made with when it isn't in a map (one made in a
            // test, say), with every attr at its default.
            NO_MAP:{
                tileGenerator:{type:'proximity', attrs:{}},
                spawnGenerator:{type:'proximity', attrs:{}},
                enemyAI:{type:'squad', attrs:{}}
            },
            PIECE_ACTIONS
        },
        
        initialize: function() {
            // {id, name, rules, tileGenerator, spawnGenerator, enemyAI, character,
            // bridges, teleporters, fixtures, safe, light, tint, daylight}: the map to play,
            // set by the App (see GameMap.js)
            this.mapDef = null;
            // id -> def: the maps the game may go to (through teleporters to other maps), as
            // Maps.js loads them, set by the App (see Maps.loadMap: linked); mapDef's own
            // too, which it needn't have
            this.mapDefs = {};
            this.gameMap = null; // the current map in play (see GameMap.js, and Maps in play, below), made by reset
            this.seed = null;  // the seed the map is made from, set before reset (or random)
            this.rules = null; // the game's rules, its first map's, which every map shares (see Maps in play)
            this.character = null; // your core as created, set before reset (see Characters.characterProblem), or null for the default
            this.reset();
        },
        
        reset: function() {
            if (!Number.isInteger(this.seed)) this.seed = pkg.randomSeed();
            this.turn = 1;
            this.nextId = 1;
            this.nextItemId = 1;             // for items (see Items.js)
            this.agenda = new Map();         // turn -> what's due then (see Schedule.js)
            this.ticked = this.turn;         // the last turn whose agenda's been seen to
            this.nextBand = 1;               // for enemies spawned together (see newBand)
            this.partyOrder = null;          // what all your followers do, or null, each its own (see AutoFight.js)
            this.pieces = new Map();         // id -> piece, in every map in play (see Maps in play, below)
            this.world = new pkg.World();    // the maps in play, side by side, what's on their cells (GameMap.js)
            this.maps = new Map();           // id -> map in play
            this.mapDepth = 0;               // how many maps withMap is in
            this.over = false;               // once your character's dead (see hurt)
            this.kills = 0;                  // enemy pieces destroyed
            this.combatRolls = 0;            // rolls made in combat, for the next (see Combat.js)
            this.combatLog = [];             // what happened in combat (see Combat.js; not saved)
            this.piecesLost = 0;             // player pieces destroyed
            this.followersJoined = 0;
            this.goldFound = 0;              // gold your pieces have picked up, spent or not (see Items.js)
            this.effects = [];               // transient visuals (floating text, flashes)
            this.pendingKills = [];          // kills of this action, their xp not given yet (see Skills.settleXp)
            this.pendingXp = new Map();      // what your pieces earned this action, not given yet (see Skills.earnXp)
            this.resetQuests();              // scratch, questNodes, questLog (see Quests.js)
            this.resetTalks();               // talks (see Talks.js)
            this.clearAnimation();
            // The map in play: its rules, then its components (see MapComponent.js), with
            // its attrs for them, which may look at the game, so once it's the game's.
            // (The world's first: its cell (0, 0) is the world's)
            this.gameMap = new pkg.GameMap(pkg.bridges.resolve(this.mapDef, this.seed),
                pkg.bridges.incoming(this.allMapDefs(), this.mapDef?.id ?? null), this.world);
            this.maps.set(this.gameMap.id, this.gameMap);
            this.rules = this.gameMap.rules;
            this.gameMap.stampFixed(this);
            this.gameMap.makeComponents(this);
            this.lastSaveTurn = null;        // the turn the game was last saved or exported, or null (see canSave)
            // (Where a game in it starts: its place "start", if it has one, else its cell
            // (0, 0). Maynard, 12-29: the town's, in the elder's house; its golden path from there)
            const from = this.gameMap.placeOf('start') ?? {x:0, y:0},
                core = this.addPiece('core', 'player', from.x, from.y);
            this.gameMap.corePath = [[from.x, from.y]];
            this.playerCoreId = core.id;
            if (this.character && !this.characterProblem(this.character)) {
                this.makeCharacter(core, this.character);
            } else {
                this.giveTraitItems(core); // (as a character of its background would)
            }
            // (What the map has your character start without, lying at a place of its: its
            // startDrops, {item kind:place}. Maynard, 12-29: the town's lantern, in a corner
            // of the elder's house, for you to take)
            for (const [kind, place] of Object.entries(this.mapDef?.startDrops ?? {})) {
                const at = this.gameMap.placeOf(place), it = core.inventory.items.find(o => o.kind === kind);
                if (!at || !it) continue;
                this.unequip(it);
                core.inventory.items.splice(core.inventory.items.indexOf(it), 1);
                this.addItem(this.groundAt(at.x, at.y, true), it, true);
            }
            this.recomputeRanks();
            this.setHp(core, Infinity);
            core.ap = this.actionCost(core); // so it can act on the first turn
            this.selectedId = core.id;
            this._layOut(this.gameMap);
            this.makeBridged();
            this.noticeEnemies();
            this.settlePersonae(); // (see Talks.js)
            this.settleQuests(); // (see Quests.js)
        },
        
        /*  A generator for one part of the map, or one roll in play, seeded from the current
            map's seed (see Maps in play) and that part's name, so each comes out the same
            for a seed whatever order they're made in (e.g. which way the player explores):
            the maps, and pieces' bodies, backgrounds and starting items, items' wear and
            durability, combat's rolls, what butchering and harvesting give. Enemy waves,
            the AI and what's meant to vary from game to game use Math.random. */
        rngFor: function(...parts) {
            return pkg.makeRng(pkg.hashString((this.gameMap?.seed ?? this.seed) + '|' + parts.join('|')));
        },
        
        /*  What formula rule id (see Settings.js: RULES) comes to on map m (the current one,
            if not given), with values for its variables, {name:n}: a number, or NaN if its
            formula doesn't make sense. */
        rule: function(id, values, m = this.gameMap) {return pkg.settings.evaluateRule(m.rules, id, values);},
        
        /*  What formulas rule id (one for each of its keys: an exprTable, see Settings.js)
            comes to on the current map, with values for its variables: {key:n}. */
        ruleTable: function(id, values) {return pkg.settings.evaluateRuleTable(this.gameMap.rules, id, values);},
        
        // ---- Maps in play ----
        /*  A game has the map it started in, and every map a piece has gone to since (see
            Movement.teleportStep) or that's bridged to one (see makeBridged), each made the
            first time (makeMap) and kept (maps). They're side by side in the world (see
            GameMap.js, World), so every cell is where it is there, whatever map it's in:
            what's on it is the world's (its terrain, fixtures, ground, the piece there and
            whether it's been seen), and a level bridge to another map is one as on the same
            map (see Bridges.js). Pieces are the game's, each in the map its cell is in
            (piece.mapId: see placed). The current map (gameMap) is the selected piece's (the
            one shown: see viewMap, and getSelected); while the game does something in
            another (each live one's turn: see endPlayerTurn), that's the current one
            (withMap): its components, its pieces' turn. Nothing's animated in
            a map that isn't shown (offView: see shows). A map with a piece of yours in it,
            and those bridged to it, are live (liveMaps); the rest stand still. Each map has
            its own seed (GameMap.seed: null for the first, which has the game's; else from
            the game's and its id, so maps made by the same generator aren't alike), and is
            made from its own cell (0, 0) (see MapComponent.js), so it's laid out the same
            for the game's seed whatever order the maps are made in and wherever it is in
            the world. Every map has the game's rules (rules: the first map's, its file's
            over their defaults); another's file's own are left out, with a warning. */
        
        /*  The map cell (x, y) is in (see World.mapAt), or null. */
        mapAt: function(x, y) {return this.world.mapAt(x, y);},
        
        /*  Piece p is in the map its cell is in (piece.mapId), once it's moved or been put
            there. */
        placed: function(p) {
            const m = this.mapAt(p.x, p.y);
            if (m) p.mapId = m.id;
        },
        
        /*  The map piece p is in; the current one, with no piece. */
        mapOf: function(p) {return this.maps.get(p?.mapId) ?? this.gameMap;},
        
        /*  The pieces in map m (the current map by default), but the people, whom nothing
            happens to (see People.js). */
        mapPieces: function(m = this.gameMap) {
            return [...this.pieces.values()].filter(p => p.mapId === m.id && !this.isPerson(p));
        },
        
        /*  Every piece of owner's, in every map. */
        allPiecesOf: function(owner) {return [...this.pieces.values()].filter(p => p.owner === owner);},
        
        /*  Map m (the current one by default), and the maps its level bridges go to: what's
            near it, that its pieces can see and reach. */
        nearMaps: function(m = this.gameMap) {
            const out = [m];
            for (const b of m?.bridges.byId.values() ?? []) {
                const there = b.twin && this.maps.get(b.twin.mapId);
                if (there && !out.includes(there)) out.push(there);
            }
            return out;
        },
        
        /*  The pieces in map m (the current map by default) and in the maps bridged to it (see
            nearMaps). */
        nearPieces: function(m = this.gameMap) {
            const ids = new Set(this.nearMaps(m).map(n => n.id));
            return [...this.pieces.values()].filter(p => ids.has(p.mapId));
        },
        
        /*  The maps with a piece of yours in them. */
        yourMaps: function() {
            return [...new Set(this.allPiecesOf('player').map(p => this.maps.get(p.mapId)))].filter(m => m);
        },
        
        /*  The maps with a piece of yours in them, and those bridged to them (see
            nearMaps): the current one first. */
        liveMaps: function() {
            const live = new Set(this.yourMaps().flatMap(m => this.nearMaps(m)));
            return [...this.maps.values()].filter(m => live.has(m))
                .sort((a, b) => (b === this.gameMap) - (a === this.gameMap));
        },
        
        /*  The map shown: the selected piece's (or your core's), or the current one. */
        viewMap: function() {return this.mapOf(this.pieces.get(this.selectedId) ?? this.getPlayerCore());},
        
        /*  Whether what happens in map m is seen: it's the one shown (see viewMap), or one
            bridged to it (see nearMaps). */
        shows: function(m) {return this.nearMaps(this.viewMap()).includes(m);},
        
        /*  Does fn with map m as the current one (and with nothing animated if it isn't
            shown: see shows), then puts the current one back. Returns what fn does. */
        withMap: function(m, fn) {
            if (m === this.gameMap) return fn();
            const was = this.gameMap,
                wasOff = this.offView;
            this.mapDepth++;
            this.gameMap = m;
            this.offView = !this.shows(m);
            try {
                return fn();
            } finally {
                this.gameMap = was;
                this.offView = wasOff;
                this.mapDepth--;
            }
        },
        
        /*  Every map's def the game knows of (id -> def): mapDefs, the map it began in, and
            the maps in play; their bridges rolled for the game (see Bridges.resolve). */
        allMapDefs: function() {
            const out = {...this.mapDefs ?? {}};
            if (this.mapDef?.id) out[this.mapDef.id] = this.mapDef;
            for (const m of this.maps?.values() ?? []) if (m.def?.id) out[m.def.id] = m.def;
            for (const [id, def] of Object.entries(out)) out[id] = pkg.bridges.resolve(def, this.seed);
            return out;
        },
        
        /*  Joins the bridges of the maps in play to their twins on other maps in play, those
            not joined yet (see Bridges.join): a bridge at a place's twin there is "its
            map:its id"; one given by id, that one. */
        joinBridges: function() {
            for (const m of this.maps.values()) {
                for (const b of m.bridges.byId.values()) {
                    if (b.twin || b.to.map === null || b.to.map === m.id) continue;
                    const other = this.maps.get(b.to.map),
                        twin = other?.bridges.byId.get(b.to.bridge ?? m.id + ':' + b.id);
                    if (twin && !twin.twin) {
                        pkg.bridges.join(b, twin);
                        this.world.noteLift(b);
                    }
                }
            }
            this.world.changed(); // (what's seen through them: see World.version)
        },
        
        /*  Makes the maps bridged to one with a piece of yours in it, if they aren't in play
            yet: they're live too (what's past a bridge is there to see: see liveMaps). (Not
            the ones bridged to those: they're made as you get to them.) */
        makeBridged: function() {
            for (const m of this.yourMaps()) {
                const ids = [...m.bridges.byId.values(), ...m.bridges.waiting].map(b => b.to.map)
                    .filter(id => id !== null && id !== m.id);
                for (const id of new Set(ids)) this.mapFor(id);
            }
        },
        
        /*  Map id in play, made now if it hasn't been (see makeMap): or null if there's no
            such map to make. */
        mapFor: function(id) {return this.maps.get(id) ?? this.makeMap(id);},
        
        /*  Makes map id (its def from mapDefs) and puts it in play: laid out from its own
            seed, its tiles where they start and its enemies, as a new game's first map is
            (see reset), but with no piece of yours yet. Returns it, or null if there's no
            def for it. */
        makeMap: function(id) {
            const def = pkg.bridges.resolve(this.mapDefs?.[id] ?? (this.mapDef?.id === id ? this.mapDef : null),
                this.seed);
            if (!def) return null;
            if (Object.keys(def.rules ?? {}).length) {
                console.warn('Map', id + ': its own rules are left out: every map has the game\'s (its first map\'s)');
            }
            // (In the next slot in the world, with the game's rules: see GameMap.js, World)
            const m = new pkg.GameMap(def, pkg.bridges.incoming(this.allMapDefs(), id), this.world, undefined, this.rules);
            m.seed = pkg.hashString(this.seed + '|map|' + id);
            m.corePath = []; // (your core hasn't been in it)
            this.maps.set(m.id, m);
            this.withMap(m, () => {
                m.stampFixed(this);
                m.makeComponents(this);
                this._layOut(m);
            });
            return m;
        },
        
        /** @private Map m, just made, the current one, as it starts: its tiles, its enemies, and
            what's on it. */
        _layOut: function(m) {
            m.tileGenerator.start();
            this.settleSpills(m);  // (what it's laid down runs where it will: see Flow.js)
            this.clearBurnt(m);    // (and what would have burned has: see Fires.js)
            this.layVeins(m);      // (see Veins.js)
            this.placeNests(m);    // (see Devourers.js)
            this.layLights(m);     // (see CaveLights.js)
            this.layLitter(m);     // (see Litter.js)
            this.layTrails(m);     // (see Trails.js)
            this.emitGases(true);  // (fires that are never let go out: see Gases.js)
            this.revealFixtures();
            m.spawnGenerator.start();
        },
        
        /*  Cell (x, y)'s key (see Grid.js: cellKey). */
        key: function(x, y) {return pkg.cellKey(x, y);},
        
        /*  A number for enemies spawned together, so they can be known as a band: each
            piece of theirs has it (piece.band). */
        newBand: function() {return this.nextBand++;},
        
        /*  A new piece, with the profile profileId (see Characters.giveProfile: an enemy's; if
            not given, a creeper), at full HP. */
        addPiece: function(type, owner, x, y, parentId = null, profileId) {
            const piece = {
                    id:this.nextId++, 
                    type, owner, x, y, parentId,
                    mapId:this.gameMap.id,  // the map it's in (see placed)
                    rank:this.gameMap.rules.rankBase
                };
            this.placed(piece);
            this.giveProfile(piece, profileId);
            this.pieces.set(piece.id, piece);
            this.gameMap.board.set(this.key(x, y), piece.id);
            // (What one of yours couldn't put anywhere, given its kit, it drops, now there's
            // ground under it: Maynard, 12-16, see Equipment.settleCarried)
            if (owner === 'player') this.settleCarried(piece);
            return piece;
        },
        
        // Remove a single piece from the board.
        removePiece: function(piece) {
            this.pieces.delete(piece.id);
            this.relight(); // (what it carried: see Light.js)
            this.gameMap.board.delete(this.key(piece.x, piece.y));
            if (this.selectedId === piece.id) {
                this.selectedId = this.pieces.has(this.playerCoreId) ? this.playerCoreId : null;
            }
        },
        
        pieceAt: function(x, y) {
            const id = this.gameMap.board.get(this.key(x, y));
            return id ? this.pieces.get(id) : null;
        },
        
        /*  The selected piece, or null. If it's in another map than the current one (it was
            just selected), that's now the current one (see Maps in play), unless the game is
            doing something in a map (withMap). */
        getSelected: function() {
            const p = this.selectedId ? this.pieces.get(this.selectedId) ?? null : null;
            if (p && !this.mapDepth && p.mapId !== this.gameMap?.id && this.maps.has(p.mapId)) {
                this.gameMap = this.maps.get(p.mapId);
            }
            return p;
        },
        getPlayerCore: function() {return this.pieces.get(this.playerCoreId) || null;},
        // (In the current map and those bridged to it: see nearPieces)
        piecesOf: function(owner) {return this.nearPieces().filter(p => p.owner === owner);},
        parent: function(p) {return p.parentId ? this.pieces.get(p.parentId) : null;},
        children: function(p) {return [...this.pieces.values()].filter(c => c.parentId === p.id);},
        
        // Has this piece the action points to act (see Combat.js)?
        canMove: function(p) {return this.canAfford(p);},
        
        // The core has moved to (x, y): adds it to its map's golden path, which keeps only
        // the last corePathLength steps (the rule), and always where the core is, or was
        // last. A step from another map (from, [x, y]: through a level
        // bridge) starts there, so it's drawn through the bridge (see Render.js).
        extendCorePath: function(x, y, from = null) {
            const m = this.mapAt(x, y) ?? this.gameMap,
                path = m.corePath,
                most = m.rules.corePathLength + 1;
            if (from && this.mapAt(...from) !== m) path.push([...from]);
            path.push([x, y]);
            if (path.length > most) path.splice(0, path.length - most);
        },
        
        // Legal actions for a piece: [{x, y, dx, dy, attack, hits}]
        // A step onto an opposing piece is an attack instead: it hits it, and stays where it
        // is. For your pieces, only those it has the action points for (see moveCost),
        // unless afford is false. With to ([x, y]), only the one there, if any.
        legalMoves: function(piece, afford = true, to = null) {
            if (!piece || this.over) return [];
            const mine = piece.owner === 'player' && afford;
            if (mine && !this.canMove(piece)) return [];
            const view = this.boardView(null, false, piece.owner === 'player'),
                out = [];
            for (const [dx, dy] of PIECE_TYPES[piece.type].steps(piece)) {
                const [x, y] = this.step(piece.x, piece.y, dx, dy);
                if (to && (x !== to[0] || y !== to[1])) continue;
                const r = this.resolveStep(view, piece.id, dx, dy);
                if (r && !(mine && !this.canAfford(piece, this.moveCost(piece, r)))) out.push({x, y, dx, dy, ...r});
            }
            return out;
        },
        
        // Has piece p a move it can make now (see legalMoves)?
        hasMoves: function(p) {return this.legalMoves(p).length > 0;},
        
        // Could `piece` step by (dx, dy) right now? Same rules as a normal move;
        // with avoidHarm, refuse to step onto where it would hurt piece (see
        // Risks.hurtsAt; 'lethal', only where it could well die), or (not climbing) to
        // make a climb (see Terrain.hardestClimb).
        canStep: function(piece, dx, dy, avoidHarm = false, climbing = true) {
            const r = this.resolveStep(this.boardView(avoidHarm ? piece : null, avoidHarm === 'lethal'), piece.id, dx, dy);
            return !!r && !r.attack && (climbing || !this.hardestClimb(r.moves));
        },
        
        findMove: function(piece, x, y, afford = true) {return this.legalMoves(piece, afford, [x, y])[0] ?? null;},
        
        act: function(piece, x, y) {
            const m = this.findMove(piece, x, y);
            if (!m) return false;
            if (m.attack) {
                const {kills, broken} = this.applyHits(piece, m.hits);
                // Your piece advances into the space cleared, if a piece was destroyed or a
                // solid or fixture broken, and it can step there (not where it
                // would hurt it: Maynard, 12-12, see Risks.hurtsAt; nor a climb). (To attack
                // without moving, there's Attack: playerAttack.)
                if ((kills || broken) && piece.owner === 'player' && this.pieces.has(piece.id) &&
                    this.canStep(piece, m.dx, m.dy, true, false)) {
                    this.stepBy(piece, m.dx, m.dy);
                }
            } else {
                // (Who was prone, who crawls and who may slip: see Prone.stepped)
                const prone = this.proneOf(m.moves);
                // A climb is a Climbing check (see SkillUses.climbCheck): failing it up,
                // nothing moves (the step's points are spent all the same); failing it either
                // way, the piece falls, as far as it got (see SkillUses.fallHeight). It's
                // exhausted, made or not (see Terrain.climbExhaustion).
                const climbs = this.climbsOf(m.moves),
                    climb = this.hardestClimb(m.moves),
                    check = climb && this.climbCheck(climb),
                    // (Whether the climber was in sight where it started: its fall's told
                    // even if it falls out of sight, see Combat.whoOf)
                    climber = climb && this.pieces.get(climb.id),
                    seen = !!climber && this.inSight(climber.x, climber.y);
                if (!check || check.success || climb.rise < 0) {
                    this.applyMoves(piece, m.moves);
                    this.stepped(m.moves, prone);
                }
                // (Up a slide, it holds on there, or lets go: see Slides.js)
                if (climb?.rise > 0 && this.pieces.has(climb.id)) this.holdOn(climber, check.success);
                for (const c of climbs) {
                    const q = this.pieces.get(c.id);
                    if (q && !this.traitHas(q, 'unwinded')) this.addEffect(q, EFFECT_EXHAUSTED, this.climbExhaustion(c.rise));
                }
                if (check && !check.success && this.pieces.has(climb.id)) {
                    this.fall(this.pieces.get(climb.id), this.fallHeight(climb, check), check, seen);
                }
            }
            return true;
        },
        
        /*  Carries out piece's attack's hits ({attacker, target}, and solid or fixture
            for a tile or a fixture): strikes at pieces (and what's linked below them),
            damages solids and fixtures. Returns {kills, broken}: pieces destroyed, solids and
            fixtures broken. */
        applyHits: function(piece, hits) {
            let kills = 0, broken = 0;
            for (const h of hits) {
                if (this.pieces.has(h.attacker.id)) {
                    if (h.solid || h.fixture) {
                        // (A hit roll first, as at a piece: see Attacks.strikeThing)
                        const still = h.solid ? this.terrainAt(h.target.x, h.target.y) === h.target :
                            this.gameMap.fixtures.get(this.key(h.target.x, h.target.y)) === h.target;
                        if (still && this.strikeThing(h.attacker, h.target, !!h.solid, h.attack ?? null)) {
                            broken++;
                            this.givesBack(h.attacker, 'breakAp');
                        }
                    } else if (this.pieces.has(h.target.id)) {
                        // (Melee, as its weapon has it: a pike next to it, say; see
                        // Attacks.attackOption)
                        const option = h.attack ?? this.attackOption(h.attacker, h.target),
                            attack = h.attack || option?.kind === 'melee' ? option : null,
                            lost = this.strike(h.attacker, h.target, attack);   // includes pieces linked below the target
                        kills += lost.length;
                        if (lost.length && (attack?.kind ?? 'melee') === 'melee') kills += this.cleave(h.attacker);
                    }
                }
            }
            return {kills, broken};
        },
        
        /*  Piece a has just killed one in melee: with a trait for it (see Traits.js, cleaves),
            it strikes another next to it that's noticed it, the one with the least HP, for
            nothing: once a turn (Maynard, 1-1: "a higher level reaver cuts through packs of
            low level enemies in a single turn which is not the intent"), the turn it last did
            kept on it (a.cleavedOn). With none next to it to strike, it still can, that turn.
            Returns how many that destroyed. */
        cleave: function(a) {
            if (this.over || !this.pieces.has(a.id) || a.cleavedOn === this.turn || !this.traitHas(a, 'cleaves')) return 0;
            const next = this.neighbors(a.x, a.y).map(([x, y]) => this.pieceAt(x, y))
                    .filter(q => q && this.isFoe(a, q) && !this.isUnaware(q)).map(q => ({q, attack:this.attackOption(a, q)}))
                    .filter(({attack}) => attack?.kind === 'melee').sort((s, t) => this.hpOf(s.q) - this.hpOf(t.q))[0];
            if (!next) return 0;
            a.cleavedOn = this.turn;
            this.fx(a.x, a.y, i18n('fx-cleave'), '--gain', {follow:a.id});
            return this.strike(a, next.q, next.attack).length;
        },
        
        // Moves a piece by (dx, dy), if it can (see resolveStep). Returns whether it did.
        stepBy: function(piece, dx, dy) {
            const r = this.resolveStep(this.boardView(), piece.id, dx, dy);
            if (r && !r.attack) {
                const prone = this.proneOf(r.moves);
                this.applyMoves(piece, r.moves);
                this.stepped(r.moves, prone);
            }
            return !!r && !r.attack;
        },
        
        // Damage a piece: dmg HP points of type (bludgeoning, if not given), or parts,
        // [{type, crit, dmg}] (a hit's: see Combat.hitDamage), each its crit HP as a
        // critical wound, then its dmg as a wound, of its damage type (see Vitals.js,
        // Wounds; and hurt), and it bleeds for those it had (see Bodies.bleed). With
        // skill (the id of the skill attacker hit it with), a piece of yours earns of an
        // enemy's damage share, by the HP it took (see Skills.damaged).
        damage: function(target, dmg, attacker, skill = null, {type = DAMAGE_BLUDGEONING, quiet = false} = {}) {
            if (this.isPerson(target)) return []; // (see People.js)
            this.spot(target); // (hurt, it shows itself: see Stealth.js)
            const hp = target.vitals.hp, was = hp.value, span = Math.max(1, hp.effectiveMax - hp.min),
                parts = Array.isArray(dmg) ? dmg : [{type, crit:0, dmg}];
            // (When it was last struck by the other side, and from past the cells next to
            // it: for the enemy AI, see SquadAI.noteSquad; Maynard, 12-13)
            if (attacker && attacker.owner !== target.owner) {
                target.struckOn = this.turn;
                if (this.cellDist(attacker, target) > 1) target.shotOn = this.turn;
                if (!quiet) this.alertBand(target); // (see Stealth.js; quiet, Combat.strike)
            }
            for (const part of parts) if (part.crit > 0) this.addWound(target, part.type, part.crit, true);
            for (const part of parts) if (part.dmg > 0) this.addWound(target, part.type, part.dmg);
            this.bleed(target, (was - hp.value) / VITAL_UNIT);
            if (skill) this.damaged(attacker, target, skill, (was - hp.value) / span);
            return this.hurt(target, parts.reduce((n, d) => n + (d.crit ?? 0) + (d.dmg ?? 0), 0), attacker, skill);
        },
        
        // A piece has lost shown HP points (its HP already down: see damage, and
        // Needs.changeHp); returns the list of pieces destroyed (empty if it survived:
        // it's destroyed at its min HP). Destroying a piece also destroys what dies with it
        // (see diesWith: what's linked below it, or nothing, the pieces linked to it let
        // go), each leaving its remains where it was (see Items.leaveRemains). Killed by
        // attacker, a piece of yours, with skill (the id of the skill it struck the blow with),
        // that skill earns their kill share (see Skills.killXp), once the action is over, with
        // the other kills of the action (see Skills.settleXp); killed by anything else (a
        // harm), no one does.
        hurt: function(target, shown, attacker, skill = null) {
            this.breakRest(target); // (being hurt ends a rest: see Needs.js)
            this.fx(target.x, target.y, `-${shown}`, '--dmg', {flash:true, bump:attacker ? {from:attacker} : null});
            if (!target.vitals.hp.isEmpty()) return [];
            const lost = this.diesWith(target),
                col = target.owner === 'player' ? '--core' : '--enemy';
            // (Let go: each the top of its own squad, with what's below it)
            if (this.parentDeathOf(target) !== 'death') {
                for (const q of this.pieces.values()) if (q.parentId === target.id) q.parentId = null;
            }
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
            // (Your character's death ends the game: nothing else does)
            if (lost.some(g => g.id === this.playerCoreId)) this.over = true;
            this.recomputeRanks();
            // (Killing one of the other side gives it points back, with a trait for it: once it has
            // paid for the blow, see Combat.spend; Traits.js, killAp; and only for the first it
            // kills in a turn, kept on it, killApOn: Maynard, 1-1, as cleave's)
            if (attacker && attacker.owner !== target.owner && attacker.killApOn !== this.turn && this.givesBack(attacker, 'killAp')) {
                attacker.killApOn = this.turn;
            }
            const enemies = lost.filter(g => g.owner !== 'player');
            if (skill && attacker?.owner === 'player' && enemies.length) {
                const xp = enemies.reduce((n, g) => n + this.killXp(g), 0);
                this.pendingKills.push({killerId:attacker.id, skill, count:enemies.length, xp});
            }
            return lost;
        },
        
        /*  What piece p has just done gives it points back, by its traits' field (killAp,
            breakAp: see Traits.js), once it's paid for (see Combat.spend: p.killAp).
            Returns whether it does. */
        givesBack: function(p, field) {
            const back = this.pieces.has(p.id) ? this.traitSum(p, field) : 0;
            if (!back) return false;
            p.killAp = (p.killAp ?? 0) + Math.round(back * AP_UNIT);
            this.fx(p.x, p.y, i18n('fx-kill-ap', back), '--gain', {follow:p.id});
            return true;
        },
        
        /*  What happens to the pieces linked to piece p when it dies (one of
            PARENT_DEATHS: Maynard, 12-12): an enemy's its group's (piece.parentDeath: see
            Enemies.js), "detach" if it doesn't say; one of yours, "detach" (Maynard, 12-25;
            before, they all died with it). */
        parentDeathOf: function(p) {return PARENT_DEATHS.includes(p.parentDeath) ? p.parentDeath : PARENT_DEATHS[0];},
        
        /*  The pieces that die with piece p (it first): all linked below it, if what happens
            to them is death (see parentDeathOf), else only it. */
        diesWith: function(p) {return this.parentDeathOf(p) === 'death' ? this.group(p) : [p];},
        
        // ---- Tiles ----
        // Your pieces have moved (or one was placed): the tiles they now need, the fixtures
        // they now find, and any enemies that come of where they've gone.
        piecesMoved: function() {
            // (And the tiles of the maps its bridges go to, where your pieces could see into
            // them: see Sight.lookouts)
            for (const m of this.nearMaps()) this.withMap(m, () => m.tileGenerator.piecesMoved());
            this.senseStone(); // (see Sight.js)
            this.revealFixtures();
            this.gameMap.spawnGenerator.piecesMoved();
        },
        
        // ---- Turn flow ----
        // Your pieces act in any order, each as often as its action points allow (see
        // Combat.js).
        // Your piece acts: moves, or attacks.
        playerAct: function(piece, x, y) {
            // Into a teleporter next to it: through it, if it can, and nothing else.
            const through = this.teleportStep(piece, x, y);
            if (through !== null) return through;
            // Into a fixture in the way that a step does something to (a door: see
            // Fixtures.stepAction): that, if it can, and nothing else.
            const step = piece?.owner === 'player' ? this.stepAction(piece, x, y) : undefined;
            // (A locked door says so: see SkillUses.js, Lockpicking)
            if (step === null) this.noteLocked(this.fixtureAt(x, y));
            if (step !== undefined) return !!step && this.playerUse(piece, x, y, step.action);
            const m = piece?.owner === 'player' ? this.findMove(piece, x, y) : null;
            if (!m) return false;
            // (Into an enemy it didn't know was there: it finds it, for nothing, and goes nowhere)
            if (this.isLurking(this.pieceAt(x, y))) return this.doAction(piece, true, false, () => this.bumpInto(piece, x, y));
            // (What it costs from where it is, before it goes)
            const cost = this.moveCost(piece, m);
            return this.doAction(piece, true, () => cost, () => this.act(piece, x, y));
        },
        
        // ---- Attack ----
        // A piece of yours can attack a cell next to it, for an action, without stepping:
        // an enemy piece there, a wall it can break, or a fixture you know of with HP that
        // it can damage, in the way or not (see Fixtures.canBreakFixture). It doesn't
        // advance after.
        
        /*  Piece p's attack on (x, y), {attacker, target} (and solid or fixture), or null if
            there's nothing there it can attack. */
        attackAt: function(p, x, y) {
            const t = this.knownAt(x, y, p),
                wall = this.wallAt(x, y),
                f = this.fixtureAt(x, y);
            let hit = null;
            if (t && this.isFoe(t, p)) {
                hit = {attacker:p, target:t};
            } else if (this.canBreak(p, wall)) {
                hit = {attacker:p, target:wall, solid:true};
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
            thrown lands there). None if it isn't yours or hasn't the points (its own,
            for a throw: see Attacks.throwCost). */
        attackTargets: function(p, throwing = null) {
            if (throwing ? p?.owner !== 'player' || !this.canAfford(p, this.throwCost(p, throwing)) : !this.canAct(p)) return [];
            const out = [],
                reach = Math.max(1, ...(this.rangeBands(p, throwing)?.bands ?? []).map(b => b.to)),
                kit = this.attackKit(p, throwing),
                // (What's in sight, once: see Sight.cellsInSight, which inSight asks each time)
                sight = this.cellsInSight();
            // (Straight, and through bridges: see Terrain.cellsNear)
            for (const c of this.cellsNear(p, reach)) {
                const dist = c.way.dist;
                if (dist < 1 || (dist > 1 && sight && !sight.has(this.key(c.x, c.y)))) continue;
                const thing = this.thingAt(p, c.x, c.y);
                // (A cell with nothing to hit: for a throw or a shot, not a reach; one of your
                // pieces is in the way, a solid would be a thing; nothing lands on a
                // teleporter: see Teleporters.js)
                if (!thing && (!(throwing || kit.ammo) || this.knownAt(c.x, c.y, p) || this.teleporterAt(c.x, c.y))) {
                    continue;
                }
                const attack = this.attackOption(p, thing?.target ?? c, throwing, kit);
                if (attack && (thing || attack.kind !== 'melee') && !out.some(o => o.x === c.x && o.y === c.y)) {
                    out.push({
                        x:c.x, y:c.y, attack, target:thing?.target ?? null, solid:!!thing?.solid, fixture:!!thing?.fixture
                    });
                }
            }
            return out;
        },
        
        /*  Whether piece p has something it could hurt to attack now: an enemy it can
            reach or shoot (see Attacks.attackOption), or next to it, a solid or a fixture it
            could break (see attackAt). For the turn ending by itself (and quicker than
            attackTargets). */
        canAttack: function(p) {
            return this.canAct(p) &&
                (this.piecesOf('enemy').some(e => !this.isLurking(e) && this.attackOption(p, e)) ||
                    this.neighbors(p.x, p.y).some(([x, y]) => {
                        const hit = this.attackAt(p, x, y);
                        return hit && (hit.solid || hit.fixture);
                    }));
        },
        
        /*  Piece p attacks (x, y), if it can (see attackTargets; with throwing, by throwing
            it, for more if it's packed: see Attacks.throwCost), for an action: an enemy (see
            Combat.strike), a solid or a fixture (see Attacks.strikeThing), or throwing at a
            cell with nothing to hit, one of what it throws lands there. Returns whether it
            did. */
        playerAttack: function(p, x, y, throwing = null) {
            const t = this.attackTargets(p, throwing).find(c => c.x === x && c.y === y),
                // (Before it's thrown, while it's where it is)
                cost = t && throwing ? this.throwCost(p, throwing) : null;
            return this.doAction(p, !!t, cost === null ? null : () => cost, () => {
                if (t.target) {
                    this.applyHits(p, [{attacker:p, target:t.target, solid:t.solid, fixture:t.fixture, attack:t.attack}]);
                } else {
                    this.flight(p, t.attack, x, y, () => this.spendMissile(p, t.attack, x, y));
                }
            });
        },
        
        // ---- Your actions ----
        /*  Piece p of yours does an action (every player* method's but rest's and sleep's,
            which cost nothing: see Needs.js), if ok says it can (its checks: the *Problem
            methods, can* and *Targets, see Combat.canAct). act does it (or says false: it
            couldn't after all, and that's all). Then p spends what it cost, if it's still
            there (an action can kill it): cost(), worked out once it's done; an action's if
            cost is null; nothing if it's false (it spends at a moment of its own, saying so,
            or it's paid for in gold). Then comes what follows each of your actions (see
            afterPlayerAction). Whatever its checks say, nothing's done once the game's over,
            or by a piece that isn't yours. A step a piece of yours takes after its leader
            by itself is none of yours: what follows waits for the action it came after (see
            Follow.js). Returns whether it did. */
        doAction: function(p, ok, cost, act) {
            if (!ok || this.over || p?.owner !== 'player') return false;
            if (act() === false) return false;
            // (Yours to move again, till its leader next does: see Follow.js)
            if (!this.following) delete p.trailing;
            if (cost !== false && this.pieces.has(p.id)) this.spend(p, cost?.());
            this.relight(); // (a lantern taken up, or put out: see Light.js)
            if (!this.following) this.afterPlayerAction();
            return true;
        },
        
        /*  Whether piece p can do what PIECE_ACTIONS has as id now (see above). */
        canDo: function(id, p) {
            const a = PIECE_ACTIONS[id];
            if (!a) throw new Error('No piece action ' + id);
            return this[a.can](p);
        },
        
        afterPlayerAction: function() {
            this.followLeaders(); // (see Follow.js)
            this.settleXp();
            this.noticeEnemies();
            this.autoEat(); // (see AutoEat.js)
            this.autoCollect(); // (see Collect.js)
            this.settleQuests(); // (see Quests.js)
            if (this.over) return;
            // Auto-end once nothing keeps the turn
            if (!this.keepsTurn()) { this.endPlayerTurn(); return; }
            // The selection stays where it is, even on a piece that has acted.
        },
        
        /*  Whether the turn goes on after an action of yours (see afterPlayerAction): a piece
            of yours can do something that keeps the turn (see PIECE_ACTIONS), whatever map
            it's in. One seeing to itself doesn't keep it (Maynard, 12-25: see
            AutoFight.js). */
        keepsTurn: function() {
            return this.allPiecesOf('player').some(p => !this.seesToItself(p) &&
                this.withMap(this.mapOf(p), () => KEEPS_TURN.some(id => this.canDo(id, p)) || this.canThrowSmall(p)));
        },
        
        playerWait: function() {
            if (this.over) return;
            this.endPlayerTurn();
        },
        
        // The rest of the turn: the enemies', then the environment's (tiles, what's spilled
        // running and drying, the clouds in the air, spawning), then housekeeping: your
        // pieces' needs tick (and do what they do to HP), every piece gets back action
        // points, rallying pieces HP, then its status effects count down (in that order, so
        // an effect for a turn still counts at its end).
        //  In each live map (see Maps in play), each step in turn.
        endPlayerTurn: function() {
            const live = this.liveMaps(),
                each = fn => {
                    for (const m of live) {
                        this.withMap(m, fn);
                        if (this.over) return true;
                    }
                    return false;
                };
            this.followLeaders(); // (see Follow.js)
            if (each(() => this.fightAlone())) return; // (see AutoFight.js)
            this.settleXp();
            const ended = each(() => this.enemyPhase());
            // (What your pieces earned stopping the enemies' attacks)
            this.settleXp();
            if (ended) return;
            each(() => this.noticeEnemies());
            const core = this.getPlayerCore();
            if (core && !this.getSelected()) this.selectedId = core.id;
            this.turn++;
            // (In every map in play: Maynard, 12-13, see Schedule.js)
            for (const m of this.maps.values()) {
                this.withMap(m, () => this.tickFixtures());
                if (this.over) return;
            }
            this.waterworksStep(live);
            this.flowStep(live);
            this.dryStep(live); // (drying in the maps not in play: see Flow.js)
            this.gasStep(live);
            if (this.over) return;
            this.tickSchedule(); // (what's due: see Schedule.js)
            this.drySoaked(live, this.steepSoaked(live)); // (see Absorbents.js)
            if (each(() => this.tickGusts())) return; // (see Gusts.js)
            // (The winds that always blow, then the updrafts: see Winds.js)
            if (each(() => this.tickWinds()) || each(() => this.tickLifts())) return;
            if (each(() => this.tickSlides())) return; // (down the slides: see Slides.js)
            each(() => this.tickElevators()); // (and up and down: see Elevators.js)
            each(() => this.burnLamps()); // (see Lamps.js)
            each(() => this.tendFlames()); // (torches: see Lighting.js)
            this.relight(); // (any of those, or a lamp, may have gone out, or dimmer: see Light.js)
            if (each(() => {
                this.gameMap.spawnGenerator.turnEnded();
                this.tickSpawners(); // (its creature generators: see Spawners.js)
                this.tickVitals();
                this.tickNeeds();
                this.tickBodies();
                this.drift(); // (what floats on a current: see Swimming.js)
            })) return;
            each(() => {
                this.recoverAp();
                this.rallyHeal();
                this.tickEffects();
                this.playersLook(); // (for those lurking: see Stealth.js)
                this.noticeEnemies();
                this.autoEat();
                this.autoCollect();
                this.settleKeepers(); // (the smith: see Keepers.js)
                this.wander(); // (people who do: see Wander.js)
                this.slipAway(); // (those going home: see Recruits.js)
            });
            this.settlePersonae(); // (see Talks.js)
            this.settleQuests(); // (the game's, not a map's: see Quests.js)
            // (Its stats, or its leader's, not what they were, maybe: see Boons.js)
            this.settleBoons();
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
                // (Those prone stand up first, if they can: see Prone.js)
                this.standEnemiesUp();
                this.gameMap.enemyAI.takeTurn();
            } finally {
                this.endAction();
                this.track = null;
            }
        }
    });
})(hc);
