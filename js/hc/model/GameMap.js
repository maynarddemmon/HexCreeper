/*  A map in play: a level of the dungeon. What its file says, def ({id, name, rules,
    tileGenerator, spawnGenerator, enemyAI, objectives, character, bridges, teleporters}: a map as Maps.js
    loads it, the parts a game keeps; or null, for a game not in one: see Game.NO_MAP),
    and what's in it now, kept with it:
        rules           its rules: its file's over their defaults (see Settings.js)
        tileGenerator, spawnGenerator, enemyAI   its components (see MapComponent.js),
                        made by the game once the map is its current one
        tiles           "x,y" -> {x, y, kind:"solid" | "hole" | "floor", subtype, ...}: its
                        terrain, plain floor where there's none (see Terrain.makeTile)
        fixtures        "x,y" -> {x, y, type, subtype, ...}: what's on open floor (see
                        Fixtures.js)
        ground          "x,y" -> {x, y, inventory}: what's on the ground (see Items.js)
        board           "x,y" -> the id of the piece there (the pieces themselves are the
                        game's: see Game.pieces; each knows its map, piece.mapId)
        seenCells       the keys of its cells that have been in sight (fog of war)
        objectives      the state of each of its goals and penalties (see Goals.js)
        corePath        the cells your core has been on in it, in order (the golden path:
                        see Game.extendCorePath)
        initiativeTurn  the turn your pieces last got initiative in it (see
                        Combat.noticeEnemies)
        seed            what it's made from: null for the game's (the map it began in), or
                        its own (see Game.Maps in play)
        bridges         its level bridges (see Bridges.js: index), from its file's: their
                        cells are always the level_bridge solid (see stampFixed), which
                        nothing else can put a tile on or take away
        teleporters     its teleporters (see Teleporters.js: index), from its file's: their
                        cells are always open floor (no solid or hole tile), with no fixture
                        and nothing on the ground (see stampFixed)
    A game has every map it has been to in play, and one current one (Game.gameMap: see
    Game.js, Maps in play). */
(pkg => {
    'use strict';
    
    /*  A Map ("x,y" -> what's there) whose fixed keys (a map's bridges' and teleporters'
        cells: see fixedCells) keep what they must have, whatever else would set or delete
        it there: allows(k, v), whether v can go on fixed key k (nothing, if not given);
        keep(k), whether what's on fixed key k can't be taken away. */
    class Fixed extends Map {
        constructor(entries, fixed, allows = () => false, keep = () => false) {
            super(entries);
            this.fixed = fixed;
            this.allows = allows;
            this.keep = keep;
        }
        
        set(k, v) {
            return this.fixed?.has(k) && !this.allows(k, v) ? this : super.set(k, v);
        }
        
        delete(k) {
            return this.fixed?.has(k) && this.keep(k) ? false : super.delete(k);
        }
    }
    
    pkg.GameMap = new JS.Class('GameMap', {
        // Life Cycle //////////////////////////////////////////////////////////
        /*  incoming: the bridges other maps link to on it (see Bridges.incoming). */
        initialize: function(def, incoming = []) {
            this.def = def ?? null;
            this.id = def?.id ?? null;
            this.name = def?.name ?? null;
            this.seed = null; // its own seed, or null for the game's (see Game.Maps in play)
            this.rules = pkg.settings.resolveRules(def?.rules, 'Game');
            this.bridges = pkg.bridges.index([...def?.bridges ?? [], ...incoming], this.id, this.rules);
            this.teleporters = pkg.teleporters.index(def?.teleporters ?? [], this.id, this.bridges.at);
            this.fixedCells = new Set([...this.bridges.at.keys(), ...this.teleporters.at.keys()]);
            this.tileGenerator = this.spawnGenerator = this.enemyAI = null;
            this.setTiles([]);
            this.setFixtures([]);
            this.setGround([]);
            this.board = new Map();
            this.seenCells = new Set();
            this.objectives = (def?.objectives ?? [])
                .map(() => ({value:false, locked:false, progress:'', rewarded:false}));
            this.corePath = [[0, 0]];
            this.initiativeTurn = null;
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Its tiles are entries ([key, tile]): see Fixed, above (a bridge's cell has only
            the level_bridge solid, which stays; a teleporter's, only a floor tile). */
        setTiles: function(entries) {
            const bridges = this.bridges.at;
            this.tiles = new Fixed(entries, this.fixedCells,
                (k, tile) => bridges.has(k) ? tile?.subtype === pkg.bridges.BRIDGE_SOLID :
                    tile?.kind === pkg.TILE_TYPE_FLOOR,
                k => bridges.has(k));
        },
        
        /*  Its fixtures are entries ([key, fixture]): none on its fixed cells (see Fixed). */
        setFixtures: function(entries) {
            this.fixtures = new Fixed(entries, this.fixedCells);
        },
        
        /*  What's on its ground is entries ([key, holder]): nothing on its fixed cells. */
        setGround: function(entries) {
            this.ground = new Fixed(entries, this.fixedCells);
        },
        
        /*  Where its place name is (see TileGenerator.parsePlaces), {x, y}, or null (not
            picked yet, or there's no such place). */
        placeOf: function(name) {return this.tileGenerator?.placeOf(name) ?? null;},
        
        /*  Its tile generator has picked its place name (see placeOf): what's waiting for
            it goes there (see placeWaiting). */
        placeFound: function(game, name) {this.placeWaiting(game, name);},
        
        /*  Puts the bridges and teleporters waiting for their places (or the one named name's) there,
            once they're picked (see Teleporters.place): a fixed cell, open floor, with no
            fixture and nothing on the ground (see stampFixed). Not on a bridge's cell, or one
            with a teleporter or a piece (with a warning). (On loading a game: see Saving.) */
        placeWaiting: function(game, name = null) {
            // Bridges: their rows (from, dir) where the generator made room for them (see
            // Bridges.place), the level_bridge solid, with no fixture; then joined to their
            // twins on maps in play (Game.joinBridges)
            let bridged = false;
            for (const b of [...this.bridges.waiting]) {
                const c = name === null || b.place === name ? this.placeOf(b.place) : null;
                if (!c?.from) continue;
                if (!pkg.bridges.place(this.bridges, b, c.from, c.dir)) {
                    console.warn('Map', this.id, 'bridge', b.id, 'left out: its place overlaps another bridge');
                    continue;
                }
                for (const cell of this.bridges.byId.get(b.id).cells) {
                    const k = cell.x + ',' + cell.y;
                    this.fixedCells.add(k);
                    this.tiles.set(k, game.makeTile(cell.x, cell.y, pkg.TILE_TYPE_SOLID, pkg.bridges.BRIDGE_SOLID));
                    this.fixtures.delete(k);
                    this.ground.delete(k);
                }
                bridged = true;
            }
            if (bridged) game.joinBridges?.();
            for (const t of this.teleporters.byId.values()) {
                const c = t.x === null && (name === null || t.place === name) ? this.placeOf(t.place) : null;
                if (!c) continue;
                const k = c.x + ',' + c.y;
                const taken = this.bridges.at.has(k) || this.board.has(k);
                if (taken || !pkg.teleporters.place(this.teleporters, t, c.x, c.y)) {
                    console.warn('Map', this.id, 'teleporter', t.id, 'left out: its place, (' + k + '), is taken');
                    continue;
                }
                this.fixedCells.add(k);
                if (this.tiles.get(k)?.kind !== pkg.TILE_TYPE_FLOOR) this.tiles.delete(k);
                this.fixtures.delete(k);
                this.ground.delete(k);
            }
        },
        
        /*  Where teleporter t sends a piece, {x, y}, or null (see Teleporters.destOf). */
        teleporterDest: function(t) {
            return pkg.teleporters.destOf(t, this.teleporters, this.id, name => this.placeOf(name));
        },
        
        /*  Puts the level_bridge solid on its bridges' cells, made by game (see
            Terrain.makeTile), and leaves its teleporters' cells open floor, with no fixture
            on either: before its tiles are made, so nothing is made there. */
        stampFixed: function(game) {
            for (const k of this.bridges.at.keys()) {
                const [x, y] = k.split(',').map(Number);
                this.tiles.set(k, game.makeTile(x, y, pkg.TILE_TYPE_SOLID, pkg.bridges.BRIDGE_SOLID));
            }
            for (const k of this.teleporters.at.keys()) {
                if (this.tiles.get(k)?.kind !== pkg.TILE_TYPE_FLOOR) this.tiles.delete(k);
            }
        },
        
        /*  Its components, made for game as specs says ({tileGenerator, spawnGenerator,
            enemyAI}, each {type, attrs, state}: state, what it keeps, if any, as its
            exportState gave it; and the tile generator's places, see
            TileGenerator.parsePlaces): by default, as its file says (Game.NO_MAP's,
            without one). Throws if one can't be made. */
        makeComponents: function(game, specs = this.def ?? pkg.Game.NO_MAP) {
            const make = (Base, c) => {
                const component = Base.make(c?.type, game, c.attrs);
                if (Base === pkg.TileGenerator) {
                    component.places = c.places ?? {};
                    // (Its places for bridges, as long as theirs and facing their way: see
                    // TileGenerator.parsePlaces)
                    component.bridgePlaces = Object.fromEntries(this.bridges.waiting
                        .map(b => [b.place, {length:b.length, face:b.face}]));
                }
                if (c.state !== undefined) component.importState(c.state);
                return component;
            };
            this.tileGenerator = make(pkg.TileGenerator, specs.tileGenerator);
            this.spawnGenerator = make(pkg.SpawnGenerator, specs.spawnGenerator);
            this.enemyAI = make(pkg.EnemyAI, specs.enemyAI);
        },
        
        /*  Its components as plain data, for saving: see makeComponents. */
        exportComponents: function() {
            const spec = c => ({type:c.type, attrs:{...c.attrs}, state:c.exportState()});
            return {
                tileGenerator:{...spec(this.tileGenerator), places:structuredClone(this.tileGenerator.places ?? {})},
                spawnGenerator:spec(this.spawnGenerator),
                enemyAI:spec(this.enemyAI)
            };
        }
    });
})(hc);
