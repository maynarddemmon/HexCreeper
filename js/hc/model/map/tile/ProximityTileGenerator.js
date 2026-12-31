/*  The "proximity" tile generator: the map is made around your pieces as they go. The world
    is divided into quadrants (chunks of cells, of radius quadRadius: see makeChunks, in
    Grid.js). When a piece of yours is in a quadrant, it's visited, and the quadrants around
    it get their terrain and fixtures, once each: walls and holes (border walls and clumps)
    out to where you could see, and heals, harms, gold and features in it and its 6
    neighbors. Everything comes from the game's seed (Game.rngFor), so a quadrant comes out
    the same whatever order it's made in.
    
    Relief (reliefHeight, 0: flat): open ground rolls, up to reliefHeight above or below
    0, its rises about reliefScale cells apart (a smooth field from the seed: see
    reliefAt), gently enough that a step is almost never a climb. */
(pkg => {
    'use strict';
    
    const {
        attrs:{num, choice, table, pick},
        TileGenerator:{optionsOf},
        FIXTURE_HEAL, FIXTURE_HARM, FIXTURE_FEATURE, fixtureOptions, hexDist, ITEM_GOLD,
        TERRAIN_BOTTOM, TERRAIN_CEILING, TERRAIN_STEPS_PER_METER:STEPS,
        rollBetween, clamp
    } = pkg,
        {cellOf} = pkg.hex,
        
        // Relief (see reliefAt): how much of it is the finer field (a 2.5th the scale), and
        // how much the field is stretched (most of it comes out well short of -1 to 1), so
        // it reaches reliefHeight now and then
        RELIEF_FINE = 0.25,
        RELIEF_GAIN = 1.4;
    
    const ProximityTileGenerator = pkg.ProximityTileGenerator = new JS.Class('ProximityTileGenerator', pkg.TileGenerator, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            ATTRS:[
                num('quadRadius', 5, 1, 6),        // quadrants' radius; the start cell (0,0) is the center of quadrant (0,0)
                // Plain ground (see Terrain.baseSurface): the solid its column is, and the
                // surface mix on it ('': nothing)
                choice('baseSolid', 'stone_wall', optionsOf(pkg.solids)),
                choice('baseMix', '', pkg.surfaceMixOptions(true)),
                // Its frame, in meters: its bottom and its ceiling (see GameMap.frame)
                num('bottom', TERRAIN_BOTTOM, -1000, -0.1, 0.1),
                num('ceiling', TERRAIN_CEILING, 0.1, 10000, 0.1),
                // Relief (see reliefAt): the most open ground rises above 0 or sinks below it,
                // in meters (0: flat), and about how many cells apart its rises are
                num('reliefHeight', 0, 0, 10, 0.1),
                num('reliefScale', 10, 2, 100),
                
                // Heals and harms per quadrant, of these kinds of fixture (data/environs.json5;
                // see Fixtures.js; '' for none: a heal's place then has only its chance of
                // gold).
                num('healPerQuad', 1, 0, 20),
                num('harmPerQuad', 1, 0, 40),
                num('goldChance', 10, 0, 100),     // % chance a heal is a pile of gold coins instead
                num('goldMin', 10, 1, 1000),       // how many coins a pile has, rolled
                num('goldMax', 30, 1, 1000),
                choice('healType', 'heal', fixtureOptions(FIXTURE_HEAL, true)),
                choice('harmType', 'harm', fixtureOptions(FIXTURE_HARM, true)),
                // Features (barricades and the like, which may be in the way) per 1000 cells,
                // of the kinds in featureTable, by weight.
                num('featureFrequency', 5, 0, 100),
                table('featureTable', {barricade:1}, fixtureOptions(FIXTURE_FEATURE)),
                
                // Border walls, and the clumps of walls and holes in each quadrant.
                num('wallChance', 50, 0, 100),     // % chance a border between quadrants is a wall
                num('wallHoleChance', 25, 0, 100), // % of border walls made of holes rather than walls
                num('doorMin', 1, 0, 10),          // cells left open in the middle of a wall
                num('doorMax', 2, 0, 10),
                num('doorChance', 30, 0, 100),     // % chance a wall's gap (not a wall of holes) has doors in it, from doorTable
                table('doorTable', {wooden_door:1}, fixtureOptions(FIXTURE_FEATURE)),
                num('solidMin', 0, 0, 20),         // walls per quadrant, in one connected clump
                num('solidMax', 5, 0, 20),
                num('holeMin', 0, 0, 20),          // holes per quadrant, in one connected clump (may replace walls)
                num('holeMax', 3, 0, 20),
                // Cells of surfaceType (a surface mix) per quadrant, in one connected clump,
                // under the others (which may replace them)
                num('surfaceMin', 0, 0, 20),
                num('surfaceMax', 0, 0, 20),
                choice('surfaceType', 'mud', pkg.surfaceMixOptions()),
                // The solids walls and clumps are made of, and the surfaces holes are
                choice('wallSolid', 'stone_wall', optionsOf(pkg.solids)),
                // A feature walls are made of instead, on open ground ('': none, they're
                // wallSolid)
                choice('wallFixture', '', () => [{value:'', label:'none'}, ...fixtureOptions(FIXTURE_FEATURE)()]),
                choice('clumpSolid', 'boulder', optionsOf(pkg.solids)),
                choice('wallHole', 'chasm', optionsOf(pkg.surfaces)),
                choice('clumpHole', 'pit', optionsOf(pkg.surfaces))
            ],
            
            // The key of the border between two quadrants ("i,j" keys), the same either way
            // round.
            borderKey: (a, b) => a < b ? a + '|' + b : b + '|' + a
        },
        
        // Life Cycle //////////////////////////////////////////////////////////
        initialize: function(game, attrs) {
            this.callSuper(game, attrs);
            // Keep the ranges the right way round.
            const a = this.attrs;
            a.doorMax = Math.max(a.doorMin, a.doorMax);
            a.solidMax = Math.max(a.solidMin, a.solidMax);
            a.holeMax = Math.max(a.holeMin, a.holeMax);
            a.goldMax = Math.max(a.goldMin, a.goldMax);
            
            this.quads = pkg.makeChunks(a.quadRadius); // the quadrants' geometry
            this.terrainQuads = new Set();   // quadrants whose walls and holes have been placed
            this.borders = new Map();        // border key (see ProximityTileGenerator.borderKey) -> its wall {door, hole, start}, or null: no wall
            this.tiledQuads = new Set();     // quadrants whose heals, harms, gold and features have been placed
            this.visitedQuads = new Set();   // quadrants a piece of yours has been in
        },
        
        // Methods /////////////////////////////////////////////////////////////
        start: function() {this.piecesMoved();},
        
        exportState: function() {
            return {
                terrainQuads:[...this.terrainQuads],
                borders:[...this.borders],
                tiledQuads:[...this.tiledQuads],
                visitedQuads:[...this.visitedQuads]
            };
        },
        importState: function(state) {
            if (![state?.terrainQuads, state?.borders, state?.tiledQuads, state?.visitedQuads].every(Array.isArray)) {
                throw new Error('Malformed tile generator state');
            }
            this.terrainQuads = new Set(state.terrainQuads);
            this.borders = new Map(state.borders);
            this.tiledQuads = new Set(state.tiledQuads);
            this.visitedQuads = new Set(state.visitedQuads);
        },
        
        // Whether its map's cell (x, y) has been made: its quadrant's walls and holes placed.
        isMade: function(x, y) {return this.terrainQuads.has(this.quads.of(x, y).join(','));},
        
        // Visits the quadrants holding your pieces. Walls and holes are placed in every
        // quadrant within reach of them: enough quadrants out to cover each one's vision radius (at
        // least 1), so they exist wherever you could see, through level bridges too (from where
        // each would be over there: see Sight.lookouts). This doesn't depend on whether fog
        // of war is on, so turning it off and on doesn't change the world. Heals, harms,
        // gold and features are placed only 1 quadrant out.
        piecesMoved: function() {
            for (const {x, y, piece, own} of this.mapCells.lookouts()) {
                // (How far it sees: see Sight.farthestOf)
                const reach = Math.max(1, Math.ceil(this.game.farthestOf(piece) / (3 * this.quads.radius + 2))),
                    [qx, qy] = this.quads.of(x, y);
                if (own) this.visitedQuads.add(qx + ',' + qy);
                for (const q of pkg.hex.disk(qx, qy, reach)) this.generateTerrain(q.x, q.y);
                for (const q of pkg.hex.disk(qx, qy, 1)) this.generateTiles(q.x, q.y);
            }
        },
        
        // A quadrant's heals, harms and features (fixtures), and gold, once, on random free
        // cells (open ground with nothing on it), of the kinds in its attrs (healType,
        // harmType, featureTable): features after the rest, each cell at featureFrequency
        // per 1000, but not the start cell or next to it.
        generateTiles: function(qx, qy) {
            const game = this.game,
                mc = this.mapCells,
                k = qx + ',' + qy;
            if (this.tiledQuads.has(k)) return;
            this.tiledQuads.add(k);
            // A pile of goldMin to goldMax gold coins, on the ground, replaces a heal at
            // goldChance. (Which heals are gold, and how much gold and what the fixtures hold
            // are rolled with their own generators, so the cells come out as they would
            // without them.)
            const cells = this.quads.cells(qx, qy),
                a = this.attrs,
                rng = game.rngFor('tiles', k),
                goldRng = game.rngFor('gold', k),
                rollRng = game.rngFor('rolls', k),
                place = type => {
                    const gold = type === FIXTURE_HEAL && goldRng() * 100 < a.goldChance;
                    if (!gold && !a[type + 'Type']) return;
                    for (let tries = 0; tries < 50; tries++) {
                        const {x, y} = cells[Math.floor(rng() * cells.length)];
                        if (!mc.isOpen(x, y) || mc.hasFixture(x, y) || mc.hasGround(x, y) || mc.pieceAt(x, y)) continue;
                        if (gold) {
                            mc.putItems(x, y, ITEM_GOLD, rollBetween(a.goldMin, a.goldMax, rollRng));
                        } else {
                            mc.setFixture(x, y, a[type + 'Type'], rollRng, type);
                        }
                        return;
                    }
                };
            for (let i = 0; i < this.attrs.healPerQuad; i++) place(FIXTURE_HEAL);
            for (let i = 0; i < this.attrs.harmPerQuad; i++) place(FIXTURE_HARM);
            // (Features have their own generator, so the rest come out as they would
            // without them.)
            const featureRng = game.rngFor('features', k);
            for (const {x, y} of cells) {
                if (featureRng() * 1000 < this.attrs.featureFrequency) {
                    const subtype = pick(this.attrs.featureTable, featureRng);
                    if (subtype !== undefined && mc.isOpen(x, y) && !mc.hasFixture(x, y) && !mc.hasGround(x, y) &&
                        !mc.pieceAt(x, y) && hexDist({x, y}, {x:0, y:0}) > 1) {
                        mc.setFixture(x, y, subtype, rollRng, FIXTURE_FEATURE);
                    }
                }
            }
        },
        
        // A quadrant's terrain, once: the walls on its side of its borders, then a clump of
        // surfaceMin to surfaceMax cells of open ground with surfaceType on it, then a clump
        // of solidMin to solidMax walls (clumpSolid), then a clump of holeMin to holeMax
        // holes (clumpHole); the walls may land on (replace) the surfaces, and the holes on
        // those and the walls, the border walls too. (The surfaces have their own generator,
        // so the rest come out as they would without them.)
        generateTerrain: function(qx, qy) {
            const k = qx + ',' + qy;
            if (this.terrainQuads.has(k)) return;
            this.terrainQuads.add(k);
            const mc = this.mapCells,
                a = this.attrs,
                cells = this.quads.cells(qx, qy),
                rng = this.game.rngFor('terrain', k),
                // (A cell of open ground: one with a record, that isn't a wall or a hole)
                ground = (x, y) => !mc.isWall(x, y) && !mc.isHole(x, y);
            
            // A wall sits on the side of the quadrant whose key comes first in the border's
            // key, so it's placed when that quadrant is made.
            for (const [i, j] of this.quads.neighbors(qx, qy)) {
                const bk = ProximityTileGenerator.borderKey(k, i + ',' + j), wall = this.borderWall(bk);
                if (wall && bk.startsWith(k + '|')) this.placeWall(cells, i, j, wall);
            }
            this.placeClump(cells, (x, y) => mc.setSurface(x, y, a.surfaceType), a.surfaceMin, a.surfaceMax,
                () => false, this.game.rngFor('floor', k));
            this.placeClump(cells, (x, y) => mc.setWall(x, y, a.clumpSolid), a.solidMin, a.solidMax, ground, rng);
            this.placeClump(cells, (x, y) => mc.setHole(x, y, a.clumpHole), a.holeMin, a.holeMax,
                (x, y) => ground(x, y) || mc.isWall(x, y), rng);
            // Then its open ground raised or lowered as its relief makes it, a hollow too (last:
            // what's placed above goes by which cells have terrain, so it comes out as it
            // would flat)
            if (a.reliefHeight > 0) {
                for (const {x, y} of cells) {
                    const top = mc.isWall(x, y) || mc.isHole(x, y) ? 0 : this.reliefAt(x, y);
                    if (top) mc.raise(x, y, top);
                }
            }
        },
        
        /*  How high open ground is made on cell (x, y), in steps (see TileGenerator.reliefAt):
            reliefHeight times a smooth field from the seed (see smoothNoise), its rises
            about reliefScale cells apart, with a finer one on it. */
        reliefAt: function(x, y) {
            const a = this.attrs;
            if (!(a.reliefHeight > 0)) return 0;
            const n = (1 - RELIEF_FINE) * this.smoothNoise('relief', x, y, a.reliefScale) +
                RELIEF_FINE * this.smoothNoise('relief-fine', x, y, a.reliefScale / 2.5);
            return Math.round(a.reliefHeight * clamp(RELIEF_GAIN * n, -1, 1) * STEPS);
        },
        
        // A border as the seed makes it, on its own: a wall {door, hole, start} or null. The
        // wall's door is doorMin to doorMax cells, hole says it's made of holes, and start
        // (0 to 1) says where along the border the door goes.
        seededBorder: function(bk) {
            const rng = this.game.rngFor('border', bk);
            if (rng() * 100 >= this.attrs.wallChance) return null;
            return {
                door:this.attrs.doorMin + Math.floor(rng() * (this.attrs.doorMax - this.attrs.doorMin + 1)),
                hole:rng() * 100 < this.attrs.wallHoleChance,
                start:rng()
            };
        },
        
        // A border's wall {door, hole, start}, or null: decided once and kept. No quadrant
        // is walled in on every side: if all six of a quadrant's borders would be walls with
        // no door, the first of them (by key) gets a door of 1. This depends only on the
        // seed, not on the order quadrants are made in.
        borderWall: function(bk) {
            if (!this.borders.has(bk)) {
                const wall = this.seededBorder(bk);
                if (wall?.door === 0) {
                    for (const q of bk.split('|')) {
                        const all = this.bordersOf(q).sort();
                        if (all[0] === bk && all.every(b => this.seededBorder(b)?.door === 0)) {
                            wall.door = 1;
                        }
                    }
                }
                this.borders.set(bk, wall);
            }
            return this.borders.get(bk);
        },
        
        // The keys of a quadrant's six borders.
        bordersOf: function(q) {
            const [i, j] = cellOf(q);
            return this.quads.neighbors(i, j).map(([a, b]) => ProximityTileGenerator.borderKey(q, a + ',' + b));
        },
        
        // A wall along the border between a quadrant (its cells) and its neighbor (i, j),
        // on the quadrant's own side: every cell touching the neighbor, except a gap in
        // the middle (not at a corner, where another wall may meet it). Some walls are holes
        // (wallHole) rather than solid (wallSolid, or with a wallFixture, that feature on
        // open ground). Cells with terrain, a fixture or a piece already are left as they
        // are.
        // At doorChance, a solid wall's gap has a door (doorTable: see Fixtures.js) in each
        // of its cells, its sides along the wall, facing either way at random.
        placeWall: function(cells, i, j, wall) {
            const game = this.game,
                mc = this.mapCells,
                G = pkg.hex,
                Q = this.quads,
                middle = cs => {
                    let sx = 0, sy = 0;
                    for (const c of cs) {
                        const [x, y] = G.center(c.x, c.y);
                        sx += x; sy += y;
                    }
                    return [sx / cs.length, sy / cs.length];
                },
                [ax, ay] = middle(cells), [bx, by] = middle(Q.cells(i, j)),
                along = c => {const [x, y] = G.center(c.x, c.y); return (x - ax) * (ay - by) + (y - ay) * (bx - ax);},
                border = cells.filter(c => G.dirs.some(([dx, dy]) => Q.key(c.x + dx, c.y + dy) === i + ',' + j))
                    .sort((a, b) => along(a) - along(b)),
                inner = border.length > 2 ? border.slice(1, -1) : border,
                width = Math.min(inner.length, wall.door),
                start = Math.floor(wall.start * (inner.length - width + 1)),
                door = new Set(inner.slice(start, start + width)),
                // (Its own generator, for what a fixture rolls when it's made)
                fixtureRng = this.attrs.wallFixture ?
                    game.rngFor('wall', Q.key(cells[0].x, cells[0].y) + '|' + i + ',' + j) : null;
            for (const c of border) {
                if (!door.has(c) && !mc.hasTerrain(c.x, c.y) && !mc.hasFixture(c.x, c.y) && !mc.pieceAt(c.x, c.y)) {
                    if (wall.hole) {
                        mc.setHole(c.x, c.y, this.attrs.wallHole);
                    } else if (fixtureRng) {
                        mc.setFixture(c.x, c.y, this.attrs.wallFixture, fixtureRng, FIXTURE_FEATURE);
                    } else {
                        mc.setWall(c.x, c.y, this.attrs.wallSolid);
                    }
                }
            }
            // (Doors have their own generator, so the rest come out as they would without
            // them.)
            const rng = game.rngFor('door', Q.key(cells[0].x, cells[0].y) + '|' + i + ',' + j);
            if (!wall.hole && rng() * 100 < this.attrs.doorChance) {
                for (const c of door) {
                    const subtype = pick(this.attrs.doorTable, rng),
                        // The wall runs this way from it (to the next cell along the border).
                        along = G.dirs.findIndex(([dx, dy]) => border.some(b => b !== c && b.x === c.x + dx && b.y === c.y + dy));
                    if (subtype !== undefined && along >= 0 && !mc.hasTerrain(c.x, c.y) && !mc.hasFixture(c.x, c.y) &&
                        !mc.pieceAt(c.x, c.y)) {
                        const f = mc.setFixture(c.x, c.y, subtype, rng, FIXTURE_FEATURE);
                        // Its sides (facing + 2 and + 5) along the wall.
                        f.facing = rng() < 0.5 ? (along + 4) % 6 : (along + 1) % 6;
                    }
                }
            }
        },
        
        // One connected clump of min to max cells within a quadrant's cells, each made what
        // place(x, y) makes it: the first on a random free cell, each next one on a free cell
        // touching the clump. A cell is free if no piece or fixture is on it and it has no
        // terrain, or terrain replaces(x, y) says it may replace. rng picks the cells.
        placeClump: function(cells, place, min, max, replaces, rng) {
            const mc = this.mapCells,
                inQuad = new Set(cells.map(c => c.x + ',' + c.y)),
                // (Not one of its own: a column is open ground, which it may replace: see
                // Terrain.makeWall)
                placed = new Set(),
                free = (x, y) => inQuad.has(x + ',' + y) && !placed.has(x + ',' + y) &&
                    (!mc.hasTerrain(x, y) || replaces(x, y)) && !mc.hasFixture(x, y) && !mc.pieceAt(x, y),
                count = rollBetween(min, max, rng);
            const edge = new Map(); // free cells touching the clump, by key
            let options = cells.filter(c => free(c.x, c.y));
            for (let i = 0; i < count && options.length; i++) {
                const {x, y} = options[Math.floor(rng() * options.length)];
                place(x, y);
                placed.add(x + ',' + y);
                edge.delete(x + ',' + y);
                for (const [dx, dy] of pkg.hex.dirs) {
                    const nx = x + dx,
                        ny = y + dy;
                    if (free(nx, ny)) edge.set(nx + ',' + ny, {x:nx, y:ny});
                }
                options = [...edge.values()];
            }
        }
    });
    pkg.TileGenerator.register('proximity', ProximityTileGenerator);
})(hc);
