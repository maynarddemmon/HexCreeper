/*  A map in play: a level of the dungeon. What its file says, def ({id, name, rules,
    tileGenerator, spawnGenerator, enemyAI, objectives, character, bridges}: a map as Maps.js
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
        bridges         its level bridges (see Bridges.js: index), from its file's: their
                        cells are always the level_bridge solid (see stampBridges), which
                        nothing else can put a tile on or take away
    For now a game has one map in play, its current one (Game.gameMap). */
(pkg => {
    'use strict';
    
    /*  A map's tiles ("x,y" -> tile): a Map that keeps the tiles on locked's keys (its
        bridges' cells) as they are, whatever else would set or delete them there. */
    class Tiles extends Map {
        constructor(entries, locked) {
            super(entries);
            this.locked = locked;
        }
        
        set(k, tile) {
            return this.locked?.has(k) && tile?.subtype !== pkg.bridges.BRIDGE_SOLID ? this : super.set(k, tile);
        }
        
        delete(k) {
            return this.locked?.has(k) ? false : super.delete(k);
        }
    }
    
    pkg.GameMap = new JS.Class('GameMap', {
        // Life Cycle //////////////////////////////////////////////////////////
        initialize: function(def) {
            this.def = def ?? null;
            this.id = def?.id ?? null;
            this.name = def?.name ?? null;
            this.rules = pkg.settings.resolveRules(def?.rules, 'Game');
            this.bridges = pkg.bridges.index(def?.bridges ?? [], this.id, this.rules);
            this.tileGenerator = this.spawnGenerator = this.enemyAI = null;
            this.setTiles([]);
            this.fixtures = new Map();
            this.ground = new Map();
            this.board = new Map();
            this.seenCells = new Set();
            this.objectives = (def?.objectives ?? []).map(() => ({value:false, locked:false, progress:''}));
            this.corePath = [[0, 0]];
            this.initiativeTurn = null;
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Its tiles are entries ([key, tile]): see Tiles, above. */
        setTiles: function(entries) {
            this.tiles = new Tiles(entries, new Set(this.bridges.at.keys()));
        },
        
        /*  Puts the level_bridge solid on its bridges' cells, made by game (see
            Terrain.makeTile), with no fixture there: before its tiles are made, so nothing
            is made there. */
        stampBridges: function(game) {
            for (const k of this.bridges.at.keys()) {
                const [x, y] = k.split(',').map(Number);
                this.tiles.set(k, game.makeTile(x, y, pkg.TILE_TYPE_SOLID, pkg.bridges.BRIDGE_SOLID));
                this.fixtures.delete(k);
            }
        },
        
        /*  Its components, made for game as specs says ({tileGenerator, spawnGenerator,
            enemyAI}, each {type, attrs, state}: state, what it keeps, if any, as its
            exportState gave it): by default, as its file says (Game.NO_MAP's, without
            one). Throws if one can't be made. */
        makeComponents: function(game, specs = this.def ?? pkg.Game.NO_MAP) {
            const make = (Base, c) => {
                const component = Base.make(c?.type, game, c.attrs);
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
                tileGenerator:spec(this.tileGenerator),
                spawnGenerator:spec(this.spawnGenerator),
                enemyAI:spec(this.enemyAI)
            };
        }
    });
})(hc);
