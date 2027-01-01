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
        
        // ---- Terrain (see Terrain.js) ----
        /*  The terrain record on its cell (x, y), or undefined (its plain ground). */
        terrain(x, y) {return this.map.terrain.get(this.key(x, y));}
        hasTerrain(x, y) {return this.map.terrain.has(this.key(x, y));}
        
        /*  Its cell (x, y) is plain ground again, with no record. */
        clearTerrain(x, y) {this.map.terrain.delete(this.key(x, y));}
        
        /*  Whether its cell (x, y) is a wall, or a hole (see Terrain.isWallRecord). */
        isWall(x, y) {return this.game.isWallRecord(this.terrain(x, y));}
        isHole(x, y) {return this.game.isHoleRecord(this.terrain(x, y));}
        
        /*  Makes its cell (x, y) a wall of the solid solid; a hole, the surface surface what
            it is (a pit, a hollow: see Terrain.makeHole); or open ground with the surface mix
            mix on it (an id, or {part:mL}: see Solids.js, Terrain.makeWall), a stream's bed if
            bed says so (see Solids.surfaceFor), still if still says so (it never runs
            or dries); if not, what's liquid in it settles (see Flow.settle: a pool lies level
            in its basin, so it soon stops). */
        setWall(x, y, solid) {
            const [wx, wy] = this.at(x, y);
            this.map.terrain.set(pkg.cellKey(wx, wy), this.game.makeWall(wx, wy, solid, this.map));
        }
        setHole(x, y, surface, stream = null) {
            const [wx, wy] = this.at(x, y);
            this.map.terrain.set(pkg.cellKey(wx, wy), this.game.makeHole(wx, wy, surface, this.map, stream));
        }
        setSurface(x, y, mix, {still = false, bed = false, stream = null} = {}) {
            const [wx, wy] = this.at(x, y);
            this.map.terrain.set(pkg.cellKey(wx, wy), this.game.makeGround(wx, wy, mix, {still, bed, stream}));
            if (!still) this.game.settle(wx, wy);
        }
        
        /*  Raises (or lowers) open ground on its cell (x, y) to top (steps from its base: see
            Terrain.js), what's on it kept; or by steps, from where it is (a hollow, from its
            depth). */
        setTop(x, y, top) {
            const [wx, wy] = this.at(x, y);
            this.map.terrain.set(pkg.cellKey(wx, wy), this.game.makeTerrain(wx, wy, {...this.terrain(x, y), top}));
        }
        raise(x, y, steps) {this.setTop(x, y, (this.terrain(x, y)?.top ?? 0) + steps);}
        
        /*  Open ground on its cell (x, y) is of solid (its floor and its sides that show: see
            Terrain.surfaceFrom; null, its map's base solid), top steps high, what's on it
            kept. */
        setGround(x, y, solid, top) {
            const [wx, wy] = this.at(x, y);
            this.map.terrain.set(pkg.cellKey(wx, wy), this.game.makeTerrain(wx, wy, {...this.terrain(x, y), solid, top}));
        }
        
        /*  Open ground on its cell (x, y) slopes the way hour says (see Slides.js). */
        setSlide(x, y, hour) {
            const [wx, wy] = this.at(x, y);
            this.map.terrain.set(pkg.cellKey(wx, wy), this.game.makeTerrain(wx, wy, {...this.terrain(x, y), slide:hour}));
        }
        
        /*  Open ground on its cell (x, y) is a hex of its map's elevator name (see Elevators.js),
            as high as that is. */
        setElevator(x, y, name) {
            const e = this.map.elevators.get(name);
            if (!e) return void console.warn('Layout: no elevator', name, 'in its file\'s elevators: it stays where it is');
            const [wx, wy] = this.at(x, y);
            e.cells.push([wx, wy]);
            this.map.terrain.set(pkg.cellKey(wx, wy), this.game.makeTerrain(wx, wy, {...this.terrain(x, y), top:e.top, elevator:name}));
        }
        
        /*  Open ground on its cell (x, y) is a pressure plate of its map's elevator name. */
        setPlate(x, y, name) {
            const e = this.map.elevators.get(name);
            if (!e) return void console.warn('Layout: no elevator', name, 'for the plate that works it');
            const [wx, wy] = this.at(x, y);
            e.plates.push([wx, wy]);
            this.map.terrain.set(pkg.cellKey(wx, wy), this.game.makeTerrain(wx, wy, {...this.terrain(x, y), plate:name}));
        }
        
        /*  Its map has the elevators v (as a layout has them: see Elevators.js), their names after
            prefix, but those it has already. */
        addElevators(v, prefix) {
            for (const [name, e] of pkg.elevatorsOf(v, this.map.frame())) {
                if (!this.map.elevators.has(prefix + name)) this.map.elevators.set(prefix + name, e);
            }
        }
        
        // ---- Buffers (see Flow.js: Running water) ----
        /*  Its map has a buffer named name of fluid, holding ml mL, unless it has one so
            named already. */
        addBuffer(name, fluid, ml) {
            if (!this.map.buffers.has(name)) this.map.buffers.set(name, {fluid, ml});
        }
        
        // ---- Fixtures ----
        /*  The fixture on its cell (x, y), or undefined. */
        fixture(x, y) {return this.map.fixtures.get(this.key(x, y));}
        hasFixture(x, y) {return this.map.fixtures.has(this.key(x, y));}
        
        /*  Puts a fixture of subtype on its cell (x, y), rolled with rng, of type (see
            Fixtures.makeFixture), with extra's values too (a door's facing). Returns it. */
        setFixture(x, y, subtype, rng, type, extra = null) {
            const f = this.newFixture(x, y, subtype, rng, type, extra);
            this.map.fixtures.set(pkg.cellKey(f.x, f.y), f);
            return f;
        }
        
        /*  A fixture as setFixture would put on its cell (x, y), not put there: of subtype, or a
            variant of it (see FixtureKinds.js). */
        newFixture(x, y, subtype, rng, type, extra = null) {
            const f = this.game.makeFixture(...this.at(x, y), pkg.variantOf(subtype, rng), rng, type);
            this.game.addLoot(f, this.map, rng); // (what its map's chests have)
            if (extra) Object.assign(f, extra);
            return f;
        }
        
        /*  Fills fixture f (one that holds things) with what list (see Items.parseItemList)
            gives, in place of what it holds (see Fixtures.fillFixture). */
        fillFixture(f, list, rng) {this.game.fillFixture(f, list, rng);}
        
        /*  Locks fixture f (one with a lock), or unlocks it (see Fixtures.lockFixture). */
        lockFixture(f, locked, rng) {this.game.lockFixture(f, locked, rng);}
        
        /*  Hides what's on its cell (x, y), its terrain and its fixture, as spec says (see
            Secrets.hideCell). */
        hide(x, y, spec, rng) {this.game.hideCell(...this.at(x, y), spec, rng);}
        
        // ---- What's on the ground (see Items.js) ----
        /*  Whether there's anything on the ground on its cell (x, y). */
        hasGround(x, y) {return !!this.game.groundAt(...this.at(x, y))?.inventory.items.length;}
        
        /*  Puts count items of the kind with id kind (gold coins, say) on the ground on its
            cell (x, y), whatever the ground's limits. */
        putItems(x, y, kind, count) {
            const game = this.game;
            game.addItem(game.groundAt(...this.at(x, y), true), game.makeItem(kind, count), true);
        }
        
        /*  Puts what list (see Items.parseItemList) gives, rolled with rng, on the ground on its
            cell (x, y). */
        rollGround(x, y, list, rng) {this.game.rollItems(this.game.groundAt(...this.at(x, y), true), list, rng);}
        
        // ---- What's on a cell ----
        /*  The piece on its cell (x, y), or null. */
        pieceAt(x, y) {return this.game.pieceAt(...this.at(x, y));}
        
        /*  Whether a piece could be on its cell (x, y) (see Terrain.isOpen). */
        isOpen(x, y) {return this.game.isOpen(...this.at(x, y));}
        
        /*  Whether its cell (x, y) would hurt an enemy of profile profileId (the default's,
            without one) there (see Risks.hurtsAt, probeOf: Maynard, 12-12; so a creeper,
            immune to necrotic, may spawn in ichor), by heat too (see Heat.js: it may stand
            there a long time). */
        hurtsAt(x, y, profileId) {
            const game = this.game;
            return game.hurtsAt(game.probeOf(profileId), ...this.at(x, y), true);
        }
        
        /*  (x, y) => whether its cell (x, y) is in your pieces' sight now (always, with fog of
            war off: see Sight.cellsInSight). */
        sighted() {
            const sight = this.game.cellsInSight();
            return (x, y) => !sight || sight.has(this.key(x, y));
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
        /*  Whether an enemy of profile profileId (the default's, without one) would have
            room to stand on its cell (x, y): no taller than the room above its ground (see
            Characters.enemyHeight, Terrain.headroomAt). */
        roomFor(x, y, profileId) {
            return this.game.headroomAt(...this.at(x, y)) >= this.game.enemyHeight(profileId) - 1e-9;
        }
        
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
