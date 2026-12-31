/*  A map's generators (map components: see MapComponent.js): its tile generator, which
    chooses and places its tiles, and its spawn generator, which chooses and places its
    enemies (see ProximityTileGenerator.js, CavernsTileGenerator.js and
    LayoutTileGenerator.js; ProximitySpawnGenerator.js and CavernsSpawnGenerator.js; and
    "none", below, which places none). The game calls them at the points below. */
(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        NOOP = myt.NOOP,
        
        MapComponent = pkg.MapComponent;
    
    pkg.TileGenerator = new JSClass('TileGenerator', MapComponent, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            KIND:'tile generator', // what they are, for error messages
            types:{}, // name -> TileGenerator subclass (see register)
            
            /*  A set of subtypes (solids, holes, fixtures...), as the options of a choice or
                table attr. They're known once the data has loaded (see Maps.loadIndex). */
            optionsOf: subtypes => () => subtypes.list().map(s => ({value:s.id, label:s.name})),
            
            /*  A map's places, from its tile generator's "places" ({name:spec}), made usable
                for this type: those it can't make are left out with a warning saying where.
                A place is a cell the generator picks, by the rules its spec gives, for
                teleporters (and what else) to be at or go to (see Teleporters.js). This type
                makes none. */
            parsePlaces: function(places, where) {
                if (places !== undefined) console.warn(where, 'left out its places: this generator makes none');
                return {};
            },
            
            /*  A map's streams, from its tile generator's "streams" ([spec]), made usable for
                this type (see CavernsTileGenerator.parseStreams). This type lays none. */
            parseStreams: function(streams, where) {
                if (streams !== undefined) console.warn(where, 'left out its streams: this generator lays none');
                return [];
            },
            
            /*  A map's layout, from its tile generator's "layout", made usable for this type
                (see LayoutTileGenerator.parseLayout), or null. This type has none. */
            parseLayout: function(layout, where) {
                if (layout !== undefined) console.warn(where, 'left out its layout: this generator has none');
                return null;
            },
            
            /*  The layouts a map's places may put (see CavernsTileGenerator.parseLayouts):
                its tile generator's "layouts" ({id:layout}, as its file has them) made usable
                for this type, with files, those from their own files its places have (made
                usable: see Maps.loadLayout), {id:layout}. This type puts none. */
            parseLayouts: function(layouts, where, _files) {
                if (layouts !== undefined) console.warn(where, 'left out its layouts: this generator puts none');
                return {};
            }
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  A new game: the tiles there from the start. Your core is in place. */
        start: NOOP, // function() {},
        
        /*  Your pieces have moved (or one was placed): the tiles they now need. */
        piecesMoved: NOOP, // function() {}
        
        /*  Where its place name is, {x, y}, once it's picked one (see parsePlaces; it tells
            the map when it does: GameMap.placeFound), or null. */
        placeOf: () => null, // function(_name) {}
        
        /*  Whether its map's cell (x, y) has been made (its terrain placed: liquid doesn't
            run onto a cell before then, see Flow.js). Yes, unless the type says. */
        isMade: () => true, // function(_x, _y) {}
        
        /*  How high open ground is made on its map's cell (x, y), in steps from its base
            (see Terrain.js): the cells it makes, and what's left where a wall's broken
            (see GameMap.reliefAt). Flat (0), unless the type has relief. */
        reliefAt: () => 0, // function(_x, _y) {}
        
        /*  The fixtures it lays at the start that it can make again from the seed (its
            map's, or the game's: seed), world cell key -> {f (as made), json (its JSON)}: a
            save leaves out those still as they were made (see Saving.fixturesToObj). None,
            unless the type says (see LayoutTileGenerator.laidFixtures). */
        laidFixtures: () => null, // function(_seed) {}
        
        /*  A smooth field over its map's cells from the seed, named name (its own: see
            Game.rngFor): about -1 to 1 at cell (x, y), changing over about scale cells.
            (Value noise: a value at each corner of a square lattice scale apart, eased
            between, each corner's kept.) */
        smoothNoise: function(name, x, y, scale) {
            const [wx, wy] = pkg.hex.center(x, y),
                fx = wx / scale, fy = wy / scale,
                ix = Math.floor(fx), iy = Math.floor(fy),
                ease = t => t * t * (3 - 2 * t),
                ex = ease(fx - ix), ey = ease(fy - iy),
                corners = this._corners ??= new Map(),
                at = (i, j) => {
                    const k = name + ':' + i + ',' + j;
                    let v = corners.get(k);
                    if (v === undefined) corners.set(k, v = 2 * this.game.rngFor(name, i + ',' + j)() - 1);
                    return v;
                },
                top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * ex,
                bottom = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * ex;
            return top + (bottom - top) * ey;
        }
    });
    
    const {hexDist} = pkg,
        GROUP_SPREAD = 3, // how far from the first a group's other trees may spawn (see spawnGroup)
        SPAWN_CLEAR = 2;  // how near your pieces an enemy may spawn (see spawnGroup)
    
    pkg.SpawnGenerator = new JSClass('SpawnGenerator', MapComponent, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            KIND:'spawn generator',
            types:{} // name -> SpawnGenerator subclass (see register)
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  A new game: the enemies there from the start. Your core and the starting tiles
            are in place. */
        start: NOOP, // function() {},
        
        /*  A new turn has begun (the enemies have moved and the turn count gone up). */
        turnEnded: NOOP, // function() {}
        
        /*  Your pieces have moved (or one was placed), and the tiles they need are made. */
        piecesMoved: NOOP, // function() {}
        
        /*  Spawns enemy or group id (see Enemies.js) at the first of spots ([[x, y], ...], its
            map's cells: see MapCells.js; tried in turn) it fits at: its first tree's top
            piece there, each piece below on a free cell next to the one it's linked to, and
            each other tree's top piece on the nearest free cell within GROUP_SPREAD of the
            first. A free cell is open, empty, where it wouldn't hurt the piece (see
            MapCells.hurtsAt: Maynard, 12-12), at least SPAWN_CLEAR from your pieces, and with
            room for the piece (see MapCells.roomFor). Its pieces carry the enemy's id
            (piece.enemyId) and a band they share (piece.band, see Game.newBand), are
            enemyLevels levels higher than their kind's if it has that attr (Maynard, 12-25: see
            Characters.raiseLevel), and one with pieces below it its group's parentDeath (see
            Enemies.js, Game.parentDeathOf). Returns them, or null if it fits at none of the
            spots. */
        spawnGroup: function(id, spots) {
            const game = this.game,
                cells = this.mapCells,
                trees = pkg.enemyTrees(id);
            if (!trees) return null;
            const players = cells.nearPlayers(),
                // Where each piece would go, [[node, x, y, parent's index or -1], ...], with
                // the first top piece at (x, y); or null if it doesn't fit.
                layOut = (x, y) => {
                    const used = new Set(),
                        out = [],
                        // (For node: room for it)
                        free = (cx, cy, node) => cells.isOpen(cx, cy) && !cells.pieceAt(cx, cy) &&
                            !cells.hurtsAt(cx, cy, node.enemyId) && !used.has(cx + ',' + cy) && cells.roomFor(cx, cy, node.enemyId) &&
                            !players.some(p => cells.cellDist(p, {x:cx, y:cy}) < SPAWN_CLEAR),
                        put = (node, cx, cy, parent) => {
                            used.add(cx + ',' + cy);
                            out.push([node, cx, cy, parent]);
                            const me = out.length - 1;
                            return node.below.every(kid => {
                                const c = pkg.hex.dirs.map(([dx, dy]) => [cx + dx, cy + dy])
                                    .find(([nx, ny]) => free(nx, ny, kid));
                                return c && put(kid, ...c, me);
                            });
                        };
                    for (const [t, tree] of trees.entries()) {
                        const at = t === 0 ? (free(x, y, tree) ? [x, y] : null) :
                            pkg.hex.disk(x, y, GROUP_SPREAD)
                                .sort((a, b) => hexDist(a, {x, y}) - hexDist(b, {x, y}))
                                .map(c => [c.x, c.y])
                                .find(([cx, cy]) => free(cx, cy, tree));
                        if (!at || !put(tree, ...at, -1)) return null;
                    }
                    return out;
                };
            for (const [x, y] of spots) {
                const layout = layOut(x, y);
                if (layout) {
                    const band = game.newBand(),
                        pieces = [];
                    for (const [node, px, py, parent] of layout) {
                        const p = cells.addEnemy(px, py, parent < 0 ? null : pieces[parent].id, node.enemyId);
                        p.enemyId = node.enemyId;
                        game.raiseLevel(p, this.attrs?.enemyLevels ?? 0);
                        p.band = band;
                        if (node.below.length) p.parentDeath = node.parentDeath;
                        pieces.push(p);
                    }
                    game.recomputeRanks();
                    game.bringTorches(pieces); // (see CaveLights.js)
                    return pieces;
                }
            }
            return null;
        }
    });
    
    /*  The "none" spawn generator: no enemies come (the town). */
    pkg.SpawnGenerator.register('none', new JSClass('NoSpawnGenerator', pkg.SpawnGenerator, {}));
})(hc);
