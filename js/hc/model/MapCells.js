/*  A map's cells in its own coordinates, for its components (its generators: see
    MapComponent.js). A map is in the world with every other map in play, its cell (0, 0)
    at its origin (see GameMap.js, World); its file and its generators go by its own cells,
    from its (0, 0), so it's laid out the same wherever it is. This is where the two meet:
    every method takes and gives the map's own cells, [x, y] or {x, y}, and finds what's
    there in the world, or puts it there. A generator asks this, not the game, for anything
    about a cell (see eslint.config.mjs), so it can't mix the two up.
    
    The pieces it gives are the game's (their x and y in the world): where(p) is where one
    is on this map. */
(pkg => {
    'use strict';
    
    const {TILE_TYPE_SOLID} = pkg;
    
    pkg.MapCells = class {
        /*  Map m's cells, in game. */
        constructor(game, m) {
            this.game = game;
            this.map = m;
            [this.ox, this.oy] = m.origin;
        }
        
        // ---- Where ----
        /*  Its cell (x, y), where it is in the world: [x, y]. */
        at(x, y) {return [x + this.ox, y + this.oy];}
        
        /*  Its cell (x, y)'s key in the world (see Game.key). @private */
        key(x, y) {return pkg.cellKey(x + this.ox, y + this.oy);}
        
        /*  Where piece p is on it: {x, y} (far off, for one on another map). */
        where(p) {return {x:p.x - this.ox, y:p.y - this.oy};}
        
        /*  Whether the world's cell (x, y) is in it (as World.mapAt has it: within
            WORLD_LIMIT of its cell (0, 0)). @private */
        owns(x, y) {
            const limit = pkg.cfg.WORLD_LIMIT;
            return Math.abs(x - this.ox) <= limit && Math.abs(y - this.oy) <= limit;
        }
        
        // ---- Tiles ----
        /*  The tile on its cell (x, y), or undefined. */
        tile(x, y) {return this.map.tiles.get(this.key(x, y));}
        hasTile(x, y) {return this.map.tiles.has(this.key(x, y));}
        
        /*  Puts a tile of kind and subtype on its cell (x, y) (see Terrain.makeTile). */
        setTile(x, y, kind, subtype) {
            const [wx, wy] = this.at(x, y);
            this.map.tiles.set(pkg.cellKey(wx, wy), this.game.makeTile(wx, wy, kind, subtype));
        }
        deleteTile(x, y) {this.map.tiles.delete(this.key(x, y));}
        
        /*  Whether its cell (x, y) has a solid tile. */
        isSolid(x, y) {return this.tile(x, y)?.kind === TILE_TYPE_SOLID;}
        
        // ---- Fixtures ----
        /*  The fixture on its cell (x, y), or undefined. */
        fixture(x, y) {return this.map.fixtures.get(this.key(x, y));}
        hasFixture(x, y) {return this.map.fixtures.has(this.key(x, y));}
        
        /*  Puts a fixture of subtype on its cell (x, y), rolled with rng, of type (see
            Fixtures.makeFixture), with extra's values too (a door's facing). Returns it. */
        setFixture(x, y, subtype, rng, type, extra = null) {
            const [wx, wy] = this.at(x, y),
                f = this.game.makeFixture(wx, wy, subtype, rng, type);
            if (extra) Object.assign(f, extra);
            this.map.fixtures.set(pkg.cellKey(wx, wy), f);
            return f;
        }
        
        // ---- What's on a cell ----
        /*  The piece on its cell (x, y), or null. */
        pieceAt(x, y) {return this.game.pieceAt(...this.at(x, y));}
        
        /*  Whether a piece could be on its cell (x, y) (see Terrain.isOpen). */
        isOpen(x, y) {return this.game.isOpen(...this.at(x, y));}
        
        /*  Whether its cell (x, y) has a harm you know of (see Fixtures.isHarm). */
        isHarm(x, y) {return this.game.isHarm(...this.at(x, y));}
        
        /*  Whether its cell (x, y) is in your pieces' sight (always, with fog of war off: see
            Sight.cellsInSight). */
        inSight(x, y) {
            const sight = this.game.cellsInSight();
            return !sight || sight.has(this.key(x, y));
        }
        
        // ---- Your pieces ----
        /*  Where your pieces look from (see Sight.lookouts), those on it: [{x, y, piece,
            own}], own whether it's where the piece is (not where it would be through a
            bridge, or a teleporter's destination). */
        lookouts() {
            return this.game.lookouts().filter(l => this.owns(l.x, l.y))
                .map(l => ({...this.where(l), piece:l.piece, own:l.x === l.piece.x && l.y === l.piece.y}));
        }
        
        /*  Your pieces on it: [{x, y, piece}]. */
        players() {
            return this.game.mapPieces(this.map).filter(p => p.owner === 'player')
                .map(p => ({...this.where(p), piece:p}));
        }
        
        /*  Your pieces on it and on the maps bridged to it (see Game.piecesOf; those, far
            off): [{x, y, piece}]. */
        nearPlayers() {
            return this.game.withMap(this.map, () => this.game.piecesOf('player'))
                .map(p => ({...this.where(p), piece:p}));
        }
        
        /*  Your core, if it's on it: {x, y, piece}, or null. */
        core() {
            const c = this.game.getPlayerCore();
            return c && this.owns(c.x, c.y) ? {...this.where(c), piece:c} : null;
        }
        
        /*  How far it is from its cell a to its cell b (each {x, y}), through level bridges
            too (see Terrain.cellDist). */
        cellDist(a, b) {
            const [ax, ay] = this.at(a.x, a.y), [bx, by] = this.at(b.x, b.y);
            return this.game.cellDist({x:ax, y:ay}, {x:bx, y:by});
        }
        
        // ---- Doing ----
        /*  An enemy piece on its cell (x, y), linked below parentId (or none), with profile
            profileId (see Game.addPiece), spawned (its effect shows): the piece. */
        addEnemy(x, y, parentId = null, profileId) {
            const p = this.game.addPiece('core', 'enemy', ...this.at(x, y), parentId, profileId);
            this.fx(x, y, '', '--enemy', {spawn:true});
            return p;
        }
        
        /*  An effect on its cell (x, y) (see Animation.fx). */
        fx(x, y, text, color, opts = {}) {this.game.fx(...this.at(x, y), text, color, opts);}
        
        /*  Its tile generator has picked its place name (see GameMap.placeFound). */
        placeFound(name) {this.map.placeFound(this.game, name);}
    };
})(hc);
