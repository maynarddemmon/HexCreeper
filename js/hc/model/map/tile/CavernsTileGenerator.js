/*  The "caverns" tile generator: a network of caverns joined by tunnels, in solid rock.
    
    Caverns sit at sites on a hidden lattice (spacing from cavernSizeMax), each moved a
    little at random, of cavernSizeMin to cavernSizeMax cells, and irregular: the radius
    wobbles with the angle. Site (0, 0)'s cavern is centered on the start cell. Some sites
    are junctions instead (junctionChance): no cavern, just a point where their tunnels
    meet, so one tunnel leads on into another, or forks.
    
    Every site but the start's has a tunnel to a neighboring site nearer the start, so
    they're all joined, and more tunnels join neighbors at random (loops). A site may be
    a dead end, with no other tunnels (by its kind's dead end schema and factor), but
    only if no other site needs it on its way to the start (see isDeadEnd). A junction that's a dead end
    is a tunnel ending in rock, in one of several ways (deadEndTable). A cavern may
    also have a tunnel that leaves it and comes back (cavernLoopChance), and neighboring
    caverns may be joined directly (cavernJoinChance) rather than by a tunnel.
    
    A tunnel runs from center to center, wandering to the side (tangle) and varying in
    width (tunnelWidthMin to tunnelWidthMax) as it goes. Everything else is rock
    (rockSolid).
    
    Doors (doorChance): where a tunnel leaves a cavern, a short straight wall across it with
    a door in it (doorTable: see Fixtures.js), its back toward the cavern (see doorway).
    
    Streams (streamChance, off by default): some sites are springs, and from each a stream
    wanders along tunnels from site to site, in any direction, branching now and then, a
    channel of streamSurface down the middle of each tunnel it takes. Where it runs through a
    cavern there may be a pool of poolSurface, which may be where it ends (see streams).
    
    In the caverns, off the paths the tunnels take through them (so nothing cuts a cavern
    off), there are stalagmites and stalactites, and small clumps of holes (holeTable; pits
    and sinkholes are hollows: see Terrain.makeHole).
    Heals and harms (their tables), and piles of goldMin to goldMax gold coins on the
    ground, are on any open cell but the start, and features (featureTable: barricades
    and the like) on cavern floor off the tunnels' paths. The frequencies are how many per
    1000 open cells.
    
    Cells are made as your pieces go, out to where they could see, a block at a time (the
    blocks are just bookkeeping: there are no quadrants). Everything comes from the game's
    seed (Game.rngFor), so a cell comes out the same whatever order it's made in.
    
    Places (see TileGenerator.parsePlaces): "places":{name:spec}, each a cell in a cavern,
    the nearest to its center whose surface is one of surfaces (by id, as what the seed
    puts there works out: see Terrain.surfaceFrom; not a wall or a hole, and not the start
    cell or next to it). spec:
        {"cavern":"start"}  the start's cavern
        {"cavern":"next", "when":"size >= 1000"}  with a maxSize: the first cavern added to
            the network once when is true, an expression (see Expr.js) over size (its open
            cells so far) and caverns (how many it has so far)
        "surfaces":[ids]  the surfaces it may be on (plain ground's by default)
    A place is picked when its cavern is added (or the game starts, for the start's), from
    the seed, so with all of maxSize grown at the start (growth 100) it's known from then;
    it's kept (and saved). A place for a level bridge (see bridgePlaces: Bridges.js, a
    bridge at a place) is a row as long as the bridge, running and facing its way, out in
    the rock past the cavern's edge, its face looking back at the cavern down a tunnel its
    opening spans, with rock behind it and all round it, so nothing shows of it but its
    face, down the tunnel (see placeBridge).
    
    Relief (reliefHeight and reliefRoughness, 0: flat): each site has its own level, up
    to reliefHeight above or below 0 (the start's, and a place's: 0), and open ground is
    made at the levels of the sites round it, each counting for more the nearer it is, so
    a cavern's floor is about its own level and a tunnel slopes from one to the next;
    with a little undulation (reliefRoughness). Around the start and the places found (a
    bridge's row: its two sides level), it's level, rising to its height a few cells off
    (see reliefAt). */
(pkg => {
    'use strict';
    
    const {
        attrs:{num, choice, table, pick},
        TileGenerator:{optionsOf},
        hex, hexDist,
        FIXTURE_HEAL, FIXTURE_HARM, FIXTURE_FEATURE, fixtureOptions, ITEM_GOLD,
        TERRAIN_BOTTOM, TERRAIN_CEILING, TERRAIN_STEPS_PER_METER:STEPS, clamp, rollBetween
    } = pkg,
        
        {sqrt, sin, cos, atan2, hypot, ceil, floor, max, PI} = Math,
        TAU = 2 * PI,
        
        CELL_AREA = sqrt(3) / 2, // a cell's area in world units (1 across, flat to flat)
        BLOCK_RADIUS = 4,        // the blocks cells are made in (see makeChunks)
        JITTER = 0.12,           // how far a site moves, as a fraction of the spacing
        JUNCTION_JITTER = 0.3,   // a junction's (it has no cavern to keep apart)
        JOIN_SHIFT = 0.3,        // the most a cavern moves toward those it's joined to
        JOIN_GAP = 2,            // the most rock left between two caverns for them to be joined
        MIN_GAP = 4,             // the least rock between two caverns, before tunnels (without crowding)
        // A cavern's radius wobbles with the angle: harmonics [n, the most amplitude].
        WOBBLE = [[2, 0.12], [3, 0.1], [5, 0.06]],
        WOBBLE_MAX = WOBBLE.reduce((sum, [, amp]) => sum + amp, 0),
        SPINE_RADIUS = 0.75,     // how near a tunnel's path a cell is kept clear
        // The least a tunnel's cells reach either side of its path. Every point is within
        // 1 / sqrt(3) (0.577) of a cell's center, so no thinner tunnel can have a gap.
        MIN_REACH = 0.6,
        MAX_STEP = 0.25,         // the farthest apart the points along a tunnel's path are
        DEAD_END_SCHEMAS = () => ['random', 'adaptive'].map(value => ({value, label:value})),
        // How a dead-end tunnel ends (see deadEndShape), and the farthest its shape reaches
        // from where it ends (world units).
        DEAD_END_KINDS = () => ['simple', 'lasso', 'fork', 'knot'].map(value => ({value, label:value})),
        DEAD_END_REACH = 16,
        DOOR_SETBACK = 6,        // how far past a cavern's edge a doorway is, in steps along the tunnel's path (MAX_STEP each)
        // A level bridge's place (see placeBridge): how far down its tunnel its face is from
        // its cavern's edge, in rows (at least, and at most, but for moving it to fit), and
        // how many rows of the tunnel run straight back from its face, as wide as its opening
        BRIDGE_DEPTH_MIN = 3,
        BRIDGE_DEPTH_MAX = 6,
        BRIDGE_ROWS = 2,
        // ...and how far round from straight behind the cavern it may be, to fit (radians),
        // and how much farther down its tunnel than BRIDGE_DEPTH_MAX
        BRIDGE_TURNS = [0, 0.45, -0.45, 0.9, -0.9, 1.3, -1.3],
        BRIDGE_DEPTH_MORE = 8,
        ROW = sqrt(3) / 2,       // how far apart rows of cells are (world units)
        DOOR_WALL_MAX = 8,       // the most cells of wall either side of a door
        // Relief (see reliefAt): how far a site's level reaches (of the spacing), how close
        // to the start and the places found open ground is level and over how many cells
        // more it rises to its height, and how far apart the undulations are (cells)
        RELIEF_REACH = 1.25,
        RELIEF_FLAT = 2,
        RELIEF_FADE = 5,
        ROUGH_SCALE = 4,
        
        // The points of a walk from (x, y), heading off at heading, for length (world
        // units), turning in two waves as tunnels do (more with tangle, 0 to 1): [[x, y]].
        wander = (rng, x, y, heading, length, tangle) => {
            const turn = 0.5 * sqrt(tangle),
                wave1 = 4 + rng() * 4,
                wave2 = 2 + rng() * 2,
                p1 = rng() * TAU,
                p2 = rng() * TAU,
                points = [[x, y]];
            for (let s = 0; s < length; s += MAX_STEP) {
                heading += turn * MAX_STEP * (sin(TAU * s / wave1 + p1) + 0.6 * sin(TAU * s / wave2 + p2));
                x += cos(heading) * MAX_STEP;
                y += sin(heading) * MAX_STEP;
                points.push([x, y]);
            }
            return points;
        },
        
        // The points of a walk from (x, y), heading off at heading, to (tx, ty): turning in
        // two waves as tunnels do (more with tangle, 0 to 1), pulled toward it the harder the
        // farther it's gone, and straight for it once it's gone on too long or it's nearly
        // there, so it always gets there. [[x, y]].
        approach = (rng, x, y, heading, tx, ty, tangle) => {
            const turn = 0.5 * sqrt(tangle),
                wave1 = 6 + rng() * 6,
                wave2 = 2.5 + rng() * 2,
                p1 = rng() * TAU,
                p2 = rng() * TAU,
                length = hypot(tx - x, ty - y),
                points = [[x, y]];
            for (let s = 0; hypot(tx - x, ty - y) > MAX_STEP; s += MAX_STEP) {
                const toward = atan2(ty - y, tx - x);
                if (s > 3 * length + 4 || hypot(tx - x, ty - y) < 2) {
                    heading = toward;
                } else {
                    const pull = 0.15 * (1 + 4 * (s / max(1, length)) ** 2),
                        diff = atan2(sin(toward - heading), cos(toward - heading));
                    heading += diff * Math.min(1, pull * MAX_STEP) +
                        turn * MAX_STEP * (sin(TAU * s / wave1 + p1) + 0.6 * sin(TAU * s / wave2 + p2));
                }
                x += cos(heading) * MAX_STEP;
                y += sin(heading) * MAX_STEP;
                points.push([x, y]);
            }
            points.push([tx, ty]);
            return points;
        },
        
        // The points of a loop through (x, y), going out the way heading points and coming
        // back: about radius across, its radius wobbling with the angle, more with tangle
        // (0 to 1). [[x, y]].
        loop = (rng, x, y, heading, radius, tangle) => {
            const wobble = WOBBLE.map(([n, amp]) => [n, amp * 2 * tangle * (0.5 + rng() / 2), rng() * TAU]),
                at = angle => radius * (1 + wobble.reduce((sum, [n, amp, phase]) => sum + amp * cos(n * angle + phase), 0)),
                // Its center is ahead, so the point behind it is (x, y).
                back = heading + PI,
                cx = x - at(back) * cos(back),
                cy = y - at(back) * sin(back),
                steps = ceil(TAU * radius * 1.5 / MAX_STEP),
                points = [];
            for (let n = 0; n <= steps; n++) {
                const angle = back + TAU * n / steps;
                points.push([cx + at(angle) * cos(angle), cy + at(angle) * sin(angle)]);
            }
            return points;
        },
        
        // Adds the keys of the cells whose centers are within r of world point (px, py).
        sweep = (px, py, r, keys) => {
            const c = hex.cellAtWorld(px, py);
            for (const q of hex.disk(c.x, c.y, ceil(r) + 1)) {
                const [cx, cy] = hex.center(q.x, q.y);
                if (hypot(cx - px, cy - py) <= r) keys.add(q.x + ',' + q.y);
            }
        };
    
    pkg.CavernsTileGenerator = new JS.Class('CavernsTileGenerator', pkg.TileGenerator, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            // The values a place's when can use (see above).
            PLACE_VALUES:['size', 'caverns'],
            
            /*  Its places (see above), made usable: {name:{cavern, when (null for the
                start's), surfaces (null: plain ground's)}}; any that aren't are left out,
                with a warning saying where. */
            parsePlaces: function(places, where) {
                const out = {};
                if (places === undefined) return out;
                if (!pkg.isObj(places)) {
                    console.warn(where, 'places must be {name:spec}');
                    return out;
                }
                for (const [name, spec] of Object.entries(places)) {
                    let why = '';
                    if (!pkg.isObj(spec) || !['start', 'next'].includes(spec.cavern)) {
                        why = 'cavern must be "start" or "next"';
                    } else if (spec.cavern === 'next' && typeof spec.when !== 'string') {
                        why = 'a next cavern needs a when';
                    } else if (spec.surfaces !== undefined && (!Array.isArray(spec.surfaces) || !spec.surfaces.length ||
                        spec.surfaces.some(s => !pkg.surfaces.get(s)))) {
                        why = 'surfaces must be a list of surfaces';
                    } else if (spec.near !== undefined && spec.near !== 'center') {
                        why = 'near must be "center"';
                    } else if (spec.cavern === 'next') {
                        try {
                            pkg.expr.compile(spec.when, this.PLACE_VALUES, []);
                        } catch (err) {
                            why = 'when: ' + err.message;
                        }
                    }
                    if (why) {
                        console.warn(where, 'place', name, 'left out:', why);
                    } else {
                        out[name] = {cavern:spec.cavern, when:spec.cavern === 'next' ? spec.when : null,
                            surfaces:spec.surfaces ? [...spec.surfaces] : null};
                    }
                }
                return out;
            },
            
            ATTRS:[
                // A network of limited size (see grow): open cells, or 0 for no limit.
                num('maxSize', 0, 0, 50000),           // The maximum number of non-solid cells in the map.
                num('growth', 100, 0, 100),            // % of maxSize grown when the game starts; the rest as you explore
                num('sprawl', 0, 0, 100),              // % chance it grows from its newest site (0: a round blob; 100: long and branching)
                
                num('cavernSizeMin', 60, 20, 2000),     // a cavern's minimum area, in cells
                num('cavernSizeMax', 200, 30, 2000),    // a cavern's maximum area, in cells
                num('tunnelWidthMin', 2, 1, 6),        // a tunnel's minimum width, in cells
                num('tunnelWidthMax', 3, 1, 9),        // a tunnel's maximum width, in cells
                num('tangle', 40, 0, 100),             // how much tunnels wind (0: straight)
                num('crowding', 0, 0, 100),            // how closely caverns are packed (0: never touching; 100: overlapping)
                
                num('loops', 30, 0, 100),              // % chance two neighboring sites get another tunnel
                num('junctionChance', 20, 0, 100),     // % of sites (not the start's) that are junctions, with no cavern
                
                // Dead ends: sites with only one tunnel (see wantsDeadEnd). A junction that's
                // one is a tunnel that ends in rock, in a way from deadEndTable (see
                // deadEndShape).
                choice('cavernDeadEndSchema', 'random', DEAD_END_SCHEMAS),
                num('cavernDeadEndFactor', 33, 0, 100),
                choice('tunnelDeadEndSchema', 'random', DEAD_END_SCHEMAS),
                num('tunnelDeadEndFactor', 33, 0, 100),
                table('deadEndTable', {simple:2, lasso:1, fork:1, knot:1}, DEAD_END_KINDS),
                num('cavernLoopChance', 15, 0, 100),   // % chance a cavern has a tunnel that comes back into it
                num('cavernJoinChance', 15, 0, 100),   // % chance two caverns with a tunnel between them are joined directly instead
                num('collapseChance', 0, 0, 100),      // % chance a tunnel is blocked part way along by rubble (rubbleSolid), but not a stream's
                
                // Streams (see streams).
                num('streamChance', 0, 0, 100),        // % of sites that are springs (0: no streams)
                num('streamLength', 8, 2, 30),         // the most sites a stream (each branch of it) runs through
                num('streamBranchChance', 25, 0, 100), // % chance a stream also goes on down another tunnel, at a site
                num('streamWidth', 70, 10, 100),       // % of a tunnel's width its stream takes up (but at least a cell)
                num('poolChance', 40, 0, 100),         // % chance a cavern a stream runs through has a pool
                num('poolSizeMin', 15, 1, 100),        // a pool's size, % of its cavern
                num('poolSizeMax', 40, 1, 100),
                num('poolTerminusChance', 30, 0, 100), // % chance a pool is where the stream ends
                
                // Doors (see doorway): % of the places a tunnel leaves a cavern with one,
                // of the kinds in doorTable, by weight.
                num('doorChance', 15, 0, 100),
                
                // Per 1000 open cells: in caverns, off the tunnels' paths, stalagmites and
                // stalactites (fixtures) and holes (terrain)...
                num('stalagmiteFrequency', 30, 0, 100),
                num('stalactiteFrequency', 20, 0, 100),
                num('holeFrequency', 15, 0, 100),      // clumps of 1 to 3 holes
                // Patches of a surface (surfaceTable) per 1000 cells, anywhere open (in
                // caverns or tunnels), each a round patch surfaceSizeMin to surfaceSizeMax
                // cells across the middle (radius 0 is one cell, 1 seven...), under
                // stalagmites, stalactites and holes.
                num('surfaceFrequency', 8, 0, 100),
                num('surfaceSizeMin', 0, 0, 3),
                num('surfaceSizeMax', 2, 0, 3),
                // ...and anywhere open.
                num('healFrequency', 4, 0, 100),
                num('harmFrequency', 4, 0, 100),
                num('goldFrequency', 2, 0, 100),
                num('goldMin', 10, 1, 1000),           // how many gold coins a pile has, rolled
                num('goldMax', 30, 1, 1000),
                // ...and features (barricades and the like, which may be in the way) on
                // cavern floor, off the tunnels' paths, so none cuts a cavern off.
                num('featureFrequency', 5, 0, 100),
                
                // Which kinds, by weight (data/environs.json5; heals and harms are fixtures:
                // see Fixtures.js).
                table('holeTable', {pit:6, chasm:3, sinkhole:1}, optionsOf(pkg.surfaces)), // the surfaces holes are
                table('surfaceTable', {loose_stone:2, mud:1, pool:1}, pkg.surfaceMixOptions()), // surface mixes
                // Plain ground (see Terrain.baseSurface): the solid its column is, and the
                // surface mix on it ('': nothing)
                choice('baseSolid', 'cave_rock', optionsOf(pkg.solids)),
                choice('baseMix', '', pkg.surfaceMixOptions(true)),
                table('healTable', {heal:1}, fixtureOptions(FIXTURE_HEAL)),
                table('harmTable', {harm:1}, fixtureOptions(FIXTURE_HARM)),
                table('featureTable', {barricade:1}, fixtureOptions(FIXTURE_FEATURE)),
                choice('rockSolid', 'cave_rock', optionsOf(pkg.solids)),
                choice('stalagmiteFixture', 'stalagmite', fixtureOptions(FIXTURE_FEATURE)),
                choice('stalactiteFixture', 'stalactite', fixtureOptions(FIXTURE_FEATURE)),
                choice('rubbleSolid', 'rubble', optionsOf(pkg.solids)),
                choice('streamSurface', 'stream', pkg.surfaceMixOptions()), // surface mixes
                choice('poolSurface', 'pool', pkg.surfaceMixOptions()),
                table('doorTable', {wooden_door:1}, fixtureOptions(FIXTURE_FEATURE)),
                
                // Its frame, in meters: its bottom and its ceiling (see GameMap.frame)
                num('bottom', TERRAIN_BOTTOM, -1000, -0.1, 0.1),
                num('ceiling', TERRAIN_CEILING, 0.1, 10000, 0.1),
                // Relief (see reliefAt): the most a site's level is above or below the
                // start's, and how much open ground undulates on that, in meters (0: flat)
                num('reliefHeight', 0, 0, 10, 0.1),
                num('reliefRoughness', 0, 0, 2, 0.1)
            ],
            
            // The key of the tunnel between two sites ("i,j" keys), the same either way
            // round.
            tunnelKey: (a, b) => a < b ? a + '|' + b : b + '|' + a,
            
            // The neighbors of site (i, j) nearer the start, and farther from it, as [i, j].
            nearerOf: (i, j) => {
                const d = hexDist({x:i, y:j}, {x:0, y:0});
                return hex.dirs.map(([di, dj]) => [i + di, j + dj]).filter(([a, b]) => hexDist({x:a, y:b}, {x:0, y:0}) < d);
            },
            fartherOf: (i, j) => {
                const d = hexDist({x:i, y:j}, {x:0, y:0});
                return hex.dirs.map(([di, dj]) => [i + di, j + dj]).filter(([a, b]) => hexDist({x:a, y:b}, {x:0, y:0}) > d);
            }
        },
        
        // Life Cycle //////////////////////////////////////////////////////////
        initialize: function(game, attrs) {
            this.callSuper(game, attrs);
            // Keep the ranges the right way round.
            const a = this.attrs;
            a.cavernSizeMax = max(a.cavernSizeMin, a.cavernSizeMax);
            a.tunnelWidthMax = max(a.tunnelWidthMin, a.tunnelWidthMax);
            a.poolSizeMax = max(a.poolSizeMin, a.poolSizeMax);
            a.goldMax = max(a.goldMin, a.goldMax);
            
            // Sites far enough apart that no two caverns touch, however they're moved, then
            // closer by crowding: at 100, 40% of that, so they overlap.
            const radius = sqrt(a.cavernSizeMax * CELL_AREA / PI) * (1 + WOBBLE_MAX);
            this.spacing = max(4, Math.round(ceil((2 * radius + MIN_GAP) / (1 - 2 * JITTER)) * (1 - 0.6 * a.crowding / 100)));
            // How far apart on the lattice a site can be from a block's and still reach it
            // (see near): 2, or more when caverns are big for the spacing.
            this.siteReach = max(2, ceil((max(radius, DEAD_END_REACH) + JUNCTION_JITTER * this.spacing + 2 * BLOCK_RADIUS) / (0.866 * this.spacing)));
            this.blocks = pkg.makeChunks(BLOCK_RADIUS);
            this.madeBlocks = new Set(); // keys of the blocks whose cells have been made
            this.surfacePatches = new Map(); // "x,y" -> the patch the seed starts there, or null (see surfacePatchAt)
            this.placesFound = new Map(); // place name -> {x, y, site} (and from and dir, a bridge's: see findPlaces)
            this.forced = new Set();      // keys of the cells kept open, a way in to a bridge (see placeBridge)
            this.sealed = new Set();      // keys of the cells kept rock, round a bridge (see placeBridge)
            this.pendingBridges = new Map(); // place name -> [i, j], a bridge's, till it's put there (see placePending)
            this.placing = false;         // whether it's putting those there now (see placePending)
            
            // What's worked out from the seed, kept since it's asked for again and again.
            this.bases = new Map();       // site key -> {i, j, key, junction, wx, wy, radius, wobble} (see siteBase)
            this.sites = new Map();       // site key -> the same, moved (see site)
            this.deadEnds = new Map();    // site key -> whether it's a dead end
            this.caverns = new Map();     // site key -> the keys of its cavern's cells
            this.tunnels = new Map();     // tunnel key -> {cells, spine}: the keys of its cells and of those kept clear
            this.deadEndShapes = new Map(); // site key -> its dead end's shape, or null
            this.cavernLoops = new Map(); // site key -> its cavern loop, or null
            this.regions = new Map();     // region id -> the region (see regionAt)
            this.springs = new Map();     // site key -> the stream from it, or null (see spring)
            this.pools = new Map();       // site key -> its pool, or null (see poolOf)
            this.doorways = new Map();    // tunnel key + '>' + site key -> its doorway there, or null (see doorway)
            this.levels = new Map();      // site key -> its level from the seed, in meters (see levelOf)
            this.spots = null;            // where open ground is level, till another place is found (see levelSpots)
            
            // With a maxSize, the network grown so far (see grow).
            this.network = a.maxSize > 0 ? {
                sites:new Map(),   // site key -> {parent:[i, j] or null, deadEnd}
                order:[],          // their keys, in the order they were added
                excluded:new Set(), // keys of the sites that will never be in it
                edges:new Set(),   // its tunnels' keys
                wetEdges:new Set(), // those with a stream along them (see addStream)
                cells:new Set()    // the keys of its open cells
            } : null;
        },
        
        // Methods /////////////////////////////////////////////////////////////
        start: function() {
            const n = this.network;
            if (n) {
                this.addSite(0, 0, null);
                this.grow(this.attrs.maxSize * this.attrs.growth / 100, this.game.rngFor('cave-grow', 'start'));
            } else {
                this.findPlaces(0, 0);
            }
            this.placePending();
            this.piecesMoved();
        },
        
        placeOf: function(name) {return this.placesFound.get(name) ?? null;},
        
        // ---- Places ----
        // Picks the places site (i, j)'s cavern is for (see above), just added to the
        // network (or the start's, without one), with the network as it was before it
        // (size: its open cells; caverns: how many), telling the map (GameMap.placeFound);
        // a bridge's, once the network's grown (see placePending).
        findPlaces: function(i, j, size = 0, caverns = 0) {
            const scope = {value:name => name === 'size' ? size : caverns, call:() => 0},
                start = i === 0 && j === 0,
                when = spec => pkg.expr.compile(spec.when, pkg.CavernsTileGenerator.PLACE_VALUES, [])(scope);
            for (const [name, spec] of Object.entries(this.places ?? {})) {
                if (this.placesFound.has(name) || this.pendingBridges.has(name)) continue;
                const fits = spec.cavern === 'start' ? start : !start && !!this.network && !!when(spec);
                if (fits && this.bridgePlaces?.[name]) {
                    // (Not a junction: it needs a cavern)
                    if (this.cavern(i, j).size) this.pendingBridges.set(name, [i, j]);
                } else if (fits) {
                    this.found(name, i, j, this.placeIn(i, j, spec.surfaces));
                }
            }
        },
        
        // Place name is cell (a place: {x, y}, a bridge's with from and dir), in site (i,
        // j)'s cavern, if it's found (not null), telling the map.
        found: function(name, i, j, cell) {
            if (cell) {
                // (With its site, whose level is 0: see levelOf)
                this.placesFound.set(name, {...cell, site:i + ',' + j});
                this.mapCells.placeFound(name);
            }
        },
        
        // Puts the bridges whose caverns have been found for their places there (see
        // findPlaces, placeBridge), once the network's grown, as far as it does then (at the
        // start, or before a block's made: see settleNear), so the rock round each can be
        // where nothing's open. Not again while it's doing it (placing one settles the
        // network round it).
        placePending: function() {
            if (this.placing) return;
            this.placing = true;
            try {
                for (const [name, [i, j]] of this.pendingBridges) {
                    this.pendingBridges.delete(name);
                    this.found(name, i, j, this.placeBridge(i, j, name, this.bridgePlaces[name]));
                }
            } finally {
                this.placing = false;
            }
        },
        
        // Place name for a level bridge {length, face, dir} at site (i, j)'s cavern (see
        // above): the row out in the rock past the cavern's edge, its face looking back at
        // it, BRIDGE_DEPTH_MIN to BRIDGE_DEPTH_MAX rows down a tunnel to it, kept open
        // (forced: see makeBlock). The tunnel's first BRIDGE_ROWS rows run straight back from
        // the face, as wide as its opening (the cells in front of it with an edge through it:
        // see Bridges.js); every cell round them and the row is rock (sealed: see makeBlock),
        // so nothing shows of it but its face, down the tunnel; from there the tunnel winds
        // to the cavern's middle, as wide (but at least MIN_REACH either side). It's straight
        // behind the cavern from its face, or if the rock round it would take in what's open
        // (a cavern or a tunnel), farther down its tunnel, or round to one side
        // (BRIDGE_TURNS); failing that, where it takes in least, and never (if it can help it)
        // a tunnel's path (the row would block it, and the rock's left open there), another
        // bridge's way in, or the start. (With a network, what may reach any of those is
        // settled first: see settleNear.) {x, y, from ([x, y], its first cell), dir (the way
        // the row runs)}, or null for a junction.
        placeBridge: function(i, j, name, {length, face, dir}) {
            const cavern = this.cavern(i, j);
            if (!cavern.size) return null;
            const B = pkg.bridges,
                s = this.site(i, j),
                cells = this.mapCells,
                d = B.DIR_NAMES.indexOf(dir),
                start = ([x, y]) => hexDist({x, y}, {x:0, y:0}) <= 1,
                cellOf = k => k.split(',').map(Number),
                // (World units: along the row, and out of its face)
                vec = e => hex.center(...hex.dirs[e % 6]),
                sign = B.shape({id:'', from:[0, 0], dir, length, face, to:{}}).sign,
                [ex, ey] = vec(d),
                [px, py] = sign > 0 ? [vec(d + 1), vec(d + 2)] : [vec(d + 4), vec(d + 5)],
                [nx, ny] = [(px[0] + py[0]) / sqrt(3), (px[1] + py[1]) / sqrt(3)],
                // The bridge depth rows down its tunnel from the cavern, turned turn round from
                // straight behind it: {out (its row, as Bridges.shape makes it), row (its
                // cells' keys), tunnel (those of its tunnel's first rows), rock (of those round
                // them and the row), mouth (where the rest of its tunnel starts, [wx, wy])}
                at = (depth, turn) => {
                    const ux = -nx * cos(turn) + ny * sin(turn),
                        uy = -ny * cos(turn) - nx * sin(turn),
                        // (How far the cavern reaches that way)
                        reach = max(...[...cavern].map(k => {
                            const [wx, wy] = hex.center(...cellOf(k));
                            return (wx - s.wx) * ux + (wy - s.wy) * uy;
                        })) + (depth + 0.5) * ROW,
                        first = hex.cellAtWorld(s.wx + ux * reach - ex * (length - 1) / 2,
                            s.wy + uy * reach - ey * (length - 1) / 2),
                        out = B.shape({id:'', from:[first.x, first.y], dir, length, face, to:{}}),
                        row = new Set(out.cells.map(c => c.x + ',' + c.y)),
                        across = (x, y) => B.acrossOf(out, x, y),
                        along = (x, y) => B.alongOf(out, ...hex.center(x, y)),
                        // (The cell in front of the edge of its face with no partner: at its last
                        // cell, if its face is at d + 1 and d + 2, else at its first)
                        [dc, de] = out.sign > 0 ? [out.cells[length - 1], d + 1] : [out.cells[0], d + 4],
                        dead = (dc.x + hex.dirs[de % 6][0]) + ',' + (dc.y + hex.dirs[de % 6][1]),
                        opening = [...new Set(out.cells.flatMap(c => out.face.map(f => (c.x + hex.dirs[f][0]) + ',' +
                            (c.y + hex.dirs[f][1]))))].filter(k => k !== dead),
                        mid = opening.reduce((sum, k) => sum + along(...cellOf(k)), 0) / opening.length,
                        // (Straight back from its opening, as wide, up to rows rows out)
                        within = (x, y, rows) => across(x, y) >= 1 && across(x, y) <= rows &&
                            Math.abs(along(x, y) - mid) <= length / 2 + 1e-6,
                        middle = out.cells[(length - 1) >> 1],
                        tunnel = new Set(hex.disk(middle.x, middle.y, length + BRIDGE_ROWS + 2)
                            .filter(q => within(q.x, q.y, BRIDGE_ROWS)).map(q => q.x + ',' + q.y)),
                        rock = new Set();
                    for (const k of [...row, ...tunnel]) {
                        const [x, y] = cellOf(k);
                        for (const [dx, dy] of hex.dirs) {
                            const q = (x + dx) + ',' + (y + dy);
                            if (!row.has(q) && !tunnel.has(q) && !within(x + dx, y + dy, BRIDGE_ROWS + 1)) rock.add(q);
                        }
                    }
                    const [wx, wy] = hex.center(out.cells[0].x, out.cells[0].y),
                        ahead = BRIDGE_ROWS * ROW;
                    return {out, row, tunnel, rock, mouth:[wx + ex * mid + nx * ahead, wy + ey * mid + ny * ahead]};
                },
                rng = this.game.rngFor('cave-bridge', name),
                depth0 = BRIDGE_DEPTH_MIN + floor(rng() * (BRIDGE_DEPTH_MAX - BRIDGE_DEPTH_MIN + 1)),
                tries = [];
            for (let depth = depth0; depth <= BRIDGE_DEPTH_MAX + BRIDGE_DEPTH_MORE; depth++) {
                for (const turn of BRIDGE_TURNS) tries.push(at(depth, turn));
            }
            // (What may reach them settled first, so what's open round each is as it'll be)
            if (this.network) {
                const blocks = new Set(tries.flatMap(t => [...t.row, ...t.rock])
                    .map(k => this.blocks.of(...cellOf(k)).join()));
                for (const bk of blocks) this.settleNear(...bk.split(',').map(Number));
            }
            // How bad it is for cell key k to be the row or rock round it: 1 if it's open
            // already, far more if it's a tunnel's path, another bridge's way in or the start
            const around = new Map(),
                cost = k => {
                    const [x, y] = cellOf(k),
                        sk = this.siteOf(x, y).join();
                    if (!around.has(sk)) around.set(sk, this.around(...this.siteOf(x, y)));
                    const a = around.get(sk);
                    return start([x, y]) || this.forced.has(k) || a.tunnels.some(t => t.spine.has(k)) ? 1000 :
                        a.caverns.some(c => c.has(k)) || a.tunnels.some(t => t.cells.has(k)) ? 1 : 0;
                };
            // Whether cell key k is on a tunnel's path (see above)
            const onPath = k => {
                const [x, y] = cellOf(k),
                    sk = this.siteOf(x, y).join();
                if (!around.has(sk)) around.set(sk, this.around(...this.siteOf(x, y)));
                return around.get(sk).tunnels.some(t => t.spine.has(k));
            };
            let best = null;
            for (const t of tries) {
                t.cost = [...t.row, ...t.rock].reduce((sum, k) => sum + cost(k), 0);
                if (!best || t.cost < best.cost) best = t;
                if (!t.cost) break;
            }
            // The rest of the tunnel, winding from its first rows to the cavern's middle
            const {out, row, rock} = best,
                way = new Set(best.tunnel),
                reach = max(MIN_REACH, length / 2);
            for (const [x, y] of approach(this.game.rngFor('cave-bridge-tunnel', name), ...best.mouth, atan2(ny, nx),
                s.wx, s.wy, this.attrs.tangle / 200)) {
                sweep(x, y, reach, way);
            }
            for (const k of rock) {
                const [x, y] = cellOf(k);
                // (Never a tunnel's path, so the network stays joined: one made already
                // would be cut, see makeBlock, which keeps the rest open)
                if (start([x, y]) || this.forced.has(k) || onPath(k)) continue;
                this.sealed.add(k);
                // (Made already, and open with nothing on it: rock now)
                if (this.isMade(x, y) && cells.isOpen(x, y) && !cells.hasFixture(x, y) && !cells.hasGround(x, y) &&
                    !cells.pieceAt(x, y)) {
                    cells.setWall(x, y, this.attrs.rockSolid);
                }
            }
            for (const k of way) {
                const [x, y] = cellOf(k);
                // (Through another bridge's rock too, so its way in isn't cut off: open
                // there, not rock)
                if (start([x, y]) || row.has(k) || rock.has(k)) continue;
                this.sealed.delete(k);
                this.forced.add(k);
                // (Made already: opened now, as high as open ground's made there)
                if (cells.isWall(x, y)) {
                    cells.clearTerrain(x, y);
                    const top = this.reliefAt(x, y);
                    if (top) cells.setTop(x, y, top);
                }
            }
            const [first] = out.cells;
            return {x:first.x, y:first.y, from:[first.x, first.y], dir};
        },
        
        // The cell of site (i, j)'s cavern nearest its center whose surface (as the seed
        // makes it: see tileOf; not a wall or a hole) is one of surfaces (ids; null: plain
        // ground's, see Terrain.baseSurface), not the start cell or next to it: {x, y}, or
        // null (none, or it's a junction).
        placeIn: function(i, j, surfaces) {
            const game = this.game,
                map = this.mapCells.map,
                plain = game.baseSurface(map),
                fits = surface => !!surface && (surfaces ? surfaces.includes(surface.id) : surface === plain),
                s = this.site(i, j),
                nears = new Map(),
                nearOf = (x, y) => {
                    const [bi, bj] = this.blocks.of(x, y), bk = bi + ',' + bj;
                    if (!nears.has(bk)) nears.set(bk, this.near(bi, bj));
                    return nears.get(bk);
                },
                cells = [...this.cavern(i, j)].map(k => k.split(',').map(Number))
                    .filter(([x, y]) => hexDist({x, y}, {x:0, y:0}) > 1)
                    .map(([x, y]) => {
                        const [wx, wy] = hex.center(x, y);
                        return {x, y, d:hypot(wx - s.wx, wy - s.wy)};
                    })
                    .sort((a, b) => a.d - b.d || a.x - b.x || a.y - b.y);
            for (const {x, y} of cells) {
                const near = nearOf(x, y),
                    terrain = this.tileOf(x, y, near),
                    surface = !terrain ? plain :
                        terrain.surface ? game.surfaceFrom(null, pkg.surfaceMix(terrain.surface), map) : null;
                // (Not where a stalagmite or stalactite will stand)
                if (fits(surface) && !this.formationOf(x, y, near)) return {x, y};
            }
            return null;
        },
        
        exportState: function() {
            const n = this.network;
            return {
                madeBlocks:[...this.madeBlocks],
                places:[...this.placesFound].map(([name, c]) => [name, c.x, c.y, c.site, ...c.from ? [c.dir] : []]),
                forced:[...this.forced],
                sealed:[...this.sealed],
                network:n ? {
                    sites:n.order.map(key => {
                        const s = n.sites.get(key);
                        return [key, s.parent?.join() ?? null, s.deadEnd, s.stream];
                    }),
                    excluded:[...n.excluded],
                    edges:[...n.edges],
                    wetEdges:[...n.wetEdges]
                } : null
            };
        },
        importState: function(state) {
            const n = this.network,
                saved = state?.network;
            if (!Array.isArray(state?.madeBlocks) || (n && !(Array.isArray(saved?.sites) && Array.isArray(saved.excluded) && Array.isArray(saved.edges) && Array.isArray(saved.wetEdges)))) {
                throw new Error('Malformed tile generator state');
            }
            this.madeBlocks = new Set(state.madeBlocks);
            for (const [name, x, y, site, dir] of Array.isArray(state.places) ? state.places : []) {
                if (typeof name === 'string' && Number.isInteger(x) && Number.isInteger(y) &&
                    typeof site === 'string') {
                    this.placesFound.set(name, typeof dir === 'string' ? {x, y, from:[x, y], dir, site} : {x, y, site});
                }
            }
            this.forced = new Set(Array.isArray(state.forced) ? state.forced.filter(k => typeof k === 'string') : []);
            this.sealed = new Set(Array.isArray(state.sealed) ? state.sealed.filter(k => typeof k === 'string') : []);
            if (n) {
                for (const [key, parent, deadEnd, stream] of saved.sites) {
                    n.sites.set(key, {parent:parent === null ? null : parent.split(',').map(Number), deadEnd:!!deadEnd, stream});
                    n.order.push(key);
                }
                saved.excluded.forEach(key => n.excluded.add(key));
                saved.edges.forEach(tk => n.edges.add(tk));
                saved.wetEdges.forEach(tk => n.wetEdges.add(tk));
                for (const key of n.order) this.addCells(...key.split(',').map(Number));
            }
        },
        
        // Whether its map's cell (x, y) has been made: its block's cells.
        isMade: function(x, y) {return this.madeBlocks.has(this.blocks.of(x, y).join(','));},
        
        // Makes the blocks within reach of your pieces: every cell they could see, through
        // level bridges too (from where each would be over there: see Sight.lookouts), in
        // its map.
        piecesMoved: function() {
            const k = BLOCK_RADIUS;
            for (const {x, y, piece} of this.mapCells.lookouts()) {
                // (Neighboring blocks' centers are at least (3k + 2) / 2 steps apart; how
                // far it sees: see Sight.visionOf)
                const reach = ceil(2 * (this.game.visionOf(piece) + 2 * k) / (3 * k + 2)),
                    [bi, bj] = this.blocks.of(x, y);
                for (const b of hex.disk(bi, bj, reach)) this.makeBlock(b.x, b.y);
            }
        },
        
        // ---- A network of limited size ----
        // With a maxSize, the caverns are a network grown from the start's: each site
        // added is next to one already in it, joined to it by a tunnel (its parent), until
        // the network's open cells (its caverns, tunnels, dead ends and cavern loops) reach
        // maxSize (the last site may go over). Sites never added are rock. growth% of
        // maxSize is grown when the game starts, from the seed; the rest as your pieces
        // near the network's edge (see settleNear), so that part depends on where you go.
        // A site that would be a dead end (see wantsDeadEnd) is one if some other site can
        // still grow, and then nothing grows from it.
        
        // Whether site key is in the network, or never will be (always, without a maxSize).
        isSettled: function(key) {
            const n = this.network;
            return !n || n.sites.has(key) || n.excluded.has(key);
        },
        
        // Whether site (i, j) is in the network, or there's no maxSize.
        inNetwork: function(i, j) {
            return !this.network || this.network.sites.has(i + ',' + j);
        },
        
        // The neighbors [i, j] of site (i, j) in the network that could still be added
        // from it (not settled, and in within, a set of keys, if given), or none if it's a
        // dead end or not in it.
        growable: function(i, j, within) {
            const s = this.network.sites.get(i + ',' + j);
            return s && !s.deadEnd ? hex.dirs.map(([di, dj]) => [i + di, j + dj])
                .filter(q => !this.isSettled(q.join()) && (!within || within.has(q.join()))) : [];
        },
        
        // Adds site (i, j) to the network, with a tunnel to its parent ([i, j], or null
        // for the start's), and tunnels to its other neighbors in it at loops%, and its
        // stream if it has one (see addStream).
        addSite: function(i, j, parent) {
            const n = this.network,
                key = i + ',' + j,
                CTG = pkg.CavernsTileGenerator,
                // (The network before it, for its places, if it has any: see findPlaces)
                findsPlaces = Object.keys(this.places ?? {}).length > this.placesFound.size,
                size = n.cells.size,
                caverns = findsPlaces ?
                    n.order.filter(k => !this.site(...k.split(',').map(Number)).junction).length : 0;
            n.sites.set(key, {parent, deadEnd:false, stream:null});
            n.order.push(key);
            if (parent) {
                n.edges.add(CTG.tunnelKey(key, parent.join()));
                n.sites.get(key).deadEnd = this.wantsDeadEnd(i, j) && n.order.some(k => k !== key && this.growable(...k.split(',').map(Number)).length > 0);
                if (!n.sites.get(key).deadEnd) {
                    for (const [di, dj] of hex.dirs) {
                        const nk = (i + di) + ',' + (j + dj),
                            tk = CTG.tunnelKey(key, nk);
                        if (nk !== parent.join() && n.sites.has(nk) && !n.sites.get(nk).deadEnd && this.game.rngFor('cave-loop', tk)() * 100 < this.attrs.loops) {
                            n.edges.add(tk);
                        }
                    }
                }
            }
            // (Before its cells are worked out: a stream's tunnel never collapses.)
            if (this.attrs.streamChance > 0) this.addStream(i, j, parent);
            this.addCells(i, j);
            if (findsPlaces) this.findPlaces(i, j, size, caverns);
        },
        
        // In a network, streams are worked out as sites are added, from what's in it
        // already, since what's added later depends on where you go: a site added from one
        // with a stream that has sites left to run through (its stream, a count) carries it
        // on, always if it's the first to (so a stream goes on while it can), and at
        // streamBranchChance% if not; otherwise it's a spring at streamChance%. A pool there
        // may end it (poolOf: its count is then 0). A tunnel from it to a site already in the
        // network has the stream along it only if that site has one too (it rejoins it):
        // that site may have been made already, so it doesn't get one now.
        addStream: function(i, j, parent) {
            const n = this.network,
                key = i + ',' + j,
                s = n.sites.get(key),
                CTG = pkg.CavernsTileGenerator,
                rng = this.game.rngFor('cave-stream', key),
                from = parent ? n.sites.get(parent.join()) : null,
                carried = from?.stream > 0 && (rng() * 100 < this.attrs.streamBranchChance ||
                    !n.order.some(k => n.sites.get(k).parent?.join() === parent.join() && k !== key && n.wetEdges.has(CTG.tunnelKey(k, parent.join()))));
            if (carried) {
                s.stream = this.poolOf(i, j)?.terminus ? 0 : from.stream - 1;
            } else if (this.isSpring(i, j)) {
                s.stream = this.attrs.streamLength - 1;
            }
            if (s.stream !== null) {
                for (const [di, dj] of hex.dirs) {
                    const nk = (i + di) + ',' + (j + dj),
                        tk = CTG.tunnelKey(key, nk);
                    if (n.edges.has(tk) && (carried && nk === parent.join() || nk !== parent?.join() && n.sites.get(nk).stream !== null)) {
                        n.wetEdges.add(tk);
                    }
                }
            }
        },
        
        // Counts site (i, j)'s open cells in the network's: its cavern, its tunnels, and its
        // dead end's shape and cavern loop if it has them.
        addCells: function(i, j) {
            const n = this.network,
                key = i + ',' + j,
                parts = [this.cavern(i, j), this.deadEndShape(i, j)?.cells, this.cavernLoop(i, j)?.cells];
            for (const tk of n.edges) {
                if (tk.split('|').includes(key)) parts.push(this.tunnel(tk).cells);
            }
            for (const keys of parts) keys?.forEach(k => n.cells.add(k));
        },
        
        // Grows the network until its open cells reach budget or nothing can be added,
        // from sites in within (a set of keys) if given. rng picks: at sprawl%, a site
        // next to the newest site that can grow; otherwise any site next to one that can.
        grow: function(budget, rng, within) {
            const n = this.network;
            let done = false;
            while (!done && n.cells.size < budget) {
                const options = n.order.map(key => {
                        const [i, j] = key.split(',').map(Number);
                        return {from:[i, j], to:this.growable(i, j, within)};
                    }).filter(o => o.to.length),
                    pairs = options.flatMap(o => o.to.map(to => [o.from, to]));
                if (pairs.length) {
                    let pair;
                    if (rng() * 100 < this.attrs.sprawl) {
                        const newest = options[options.length - 1];
                        pair = [newest.from, newest.to[floor(rng() * newest.to.length)]];
                    } else {
                        pair = pairs[floor(rng() * pairs.length)];
                    }
                    this.addSite(...pair[1], pair[0]);
                } else {
                    done = true;
                }
            }
        },
        
        // Before block (bi, bj)'s cells are made: grows the network into the sites that may
        // reach it (see near), as far as maxSize allows, and settles the rest as rock.
        settleNear: function(bi, bj) {
            const n = this.network,
                c = this.blocks.center(bi, bj),
                keys = new Set(hex.disk(...this.siteOf(c.x, c.y), this.siteReach).map(q => q.x + ',' + q.y));
            if ([...keys].some(key => !this.isSettled(key))) {
                this.grow(this.attrs.maxSize, this.game.rngFor('cave-grow', String(n.order.length)), keys);
                for (const key of keys) {
                    if (!this.isSettled(key)) n.excluded.add(key);
                }
                this.placePending();
            }
        },
        
        // ---- The layout ----
        
        // The site [i, j] cell (x, y) is nearest, before sites are moved.
        siteOf: function(x, y) {
            const [wx, wy] = hex.center(x, y),
                c = hex.cellAtWorld(wx / this.spacing, wy / this.spacing);
            return [c.x, c.y];
        },
        
        // Site (i, j) as the seed makes it, before it's moved toward the caverns it's joined
        // to (see site): whether it's a junction, where it is (in world units), and its
        // cavern's size and shape.
        siteBase: function(i, j) {
            const key = i + ',' + j;
            if (!this.bases.has(key)) {
                const a = this.attrs,
                    rng = this.game.rngFor('cave-site', key),
                    start = i === 0 && j === 0,
                    junction = !start && rng() * 100 < a.junctionChance,
                    [nx, ny] = hex.center(i * this.spacing, j * this.spacing),
                    angle = rng() * TAU,
                    // The start cavern isn't moved, so it's centered on the start cell.
                    shift = start ? 0 : rng() * (junction ? JUNCTION_JITTER : JITTER) * this.spacing,
                    area = a.cavernSizeMin + rng() * (a.cavernSizeMax - a.cavernSizeMin);
                this.bases.set(key, {
                    i, j, key, junction,
                    wx:nx + shift * cos(angle),
                    wy:ny + shift * sin(angle),
                    radius:junction ? 0 : sqrt(area * CELL_AREA / PI),
                    wobble:WOBBLE.map(([n, amp]) => [n, amp * rng(), rng() * TAU])
                });
            }
            return this.bases.get(key);
        },
        
        // Site (i, j): its base (see siteBase), with a cavern moved toward the caverns it's
        // joined to (by half the gap to each, all of it to the start's, which doesn't move).
        // In a network of limited size, a cavern is only joined to its parent, which is in
        // place before it's added, and moves all the way to it.
        site: function(i, j) {
            const key = i + ',' + j;
            let retval = this.sites.get(key);
            if (!retval) {
                const b = this.siteBase(i, j),
                    parent = this.network ? this.parentOf(i, j) : null;
                let mx = 0,
                    my = 0;
                if (!b.junction && (i !== 0 || j !== 0)) {
                    // (In a network, only its parent.)
                    for (const [di, dj] of parent ? [[parent[0] - i, parent[1] - j]] : this.network ? [] : hex.dirs) {
                        if (this.canJoin([i, j], [i + di, j + dj])) {
                            const toParent = parent?.[0] === i + di && parent[1] === j + dj,
                                p = toParent ? this.site(i + di, j + dj) : this.siteBase(i + di, j + dj),
                                dx = p.wx - b.wx,
                                dy = p.wy - b.wy,
                                d = hypot(dx, dy),
                                move = max(0, d - b.radius - p.radius) / (toParent || p.i === 0 && p.j === 0 ? 1 : 2);
                            mx += dx / d * move;
                            my += dy / d * move;
                        }
                    }
                    // Not so far that it's out of reach of the lookups (see near).
                    const m = hypot(mx, my), most = JOIN_SHIFT * this.spacing;
                    if (m > most) {
                        mx *= most / m;
                        my *= most / m;
                    }
                }
                retval = {...b, wx:b.wx + mx, wy:b.wy + my};
                if (this.isSettled(key)) this.sites.set(key, retval);
            }
            return retval;
        },
        
        // The keys of the cells in site (i, j)'s cavern (none for a junction, or a site not
        // in the network).
        cavern: function(i, j) {
            const s = this.site(i, j);
            let retval = this.caverns.get(s.key);
            if (!retval) {
                const keys = new Set();
                if (!s.junction && this.inNetwork(i, j)) {
                    const c = hex.cellAtWorld(s.wx, s.wy);
                    for (const q of hex.disk(c.x, c.y, ceil(s.radius * (1 + WOBBLE_MAX)) + 1)) {
                        const [wx, wy] = hex.center(q.x, q.y),
                            dx = wx - s.wx,
                            dy = wy - s.wy,
                            angle = atan2(dy, dx),
                            r = s.radius * (1 + s.wobble.reduce((sum, [n, amp, phase]) => sum + amp * cos(n * angle + phase), 0));
                        if (hypot(dx, dy) <= r) keys.add(q.x + ',' + q.y);
                    }
                }
                retval = keys;
                if (this.isSettled(s.key)) this.caverns.set(s.key, keys);
            }
            return retval;
        },
        
        // A dead end's roll for site (i, j), 0 to 100 (the start's is 100: it's never one).
        deadEndRoll: function(i, j) {
            return i === 0 && j === 0 ? 100 : this.game.rngFor('cave-dead-end', i + ',' + j)() * 100;
        },
        
        // Whether site (i, j) would be a dead end, by its kind's schema and factor:
        // "random", at the factor (%); or "adaptive", likelier the more open the ways
        // around it are (its neighbors whose own rolls are in the top half): at the factor
        // with 3 of them open, twice it with all 6, and never with none. (Whether it is one
        // depends on its neighbors too: see isDeadEnd.)
        wantsDeadEnd: function(i, j) {
            const a = this.attrs,
                kind = this.siteBase(i, j).junction ? 'tunnel' : 'cavern',
                factor = a[kind + 'DeadEndFactor'];
            let chance = factor;
            if (a[kind + 'DeadEndSchema'] === 'adaptive') {
                chance = factor * hex.dirs.filter(([di, dj]) => this.deadEndRoll(i + di, j + dj) >= 50).length / 3;
            }
            return this.deadEndRoll(i, j) < chance;
        },
        
        // Whether site (i, j) is a dead end: it only has the tunnel to its parent. It's one
        // if it would be (wantsDeadEnd) and no neighbor has it as its parent (see
        // parentOf). Every site still has a parent, so a dead end never cuts anything off.
        isDeadEnd: function(i, j) {
            const key = i + ',' + j;
            if (this.network) return this.network.sites.get(key)?.deadEnd ?? false;
            if (!this.deadEnds.has(key)) {
                this.deadEnds.set(key, this.wantsDeadEnd(i, j) && pkg.CavernsTileGenerator.fartherOf(i, j).every(n => {
                    const p = this.parentOf(...n);
                    return p[0] !== i || p[1] !== j;
                }));
            }
            return this.deadEnds.get(key);
        },
        
        // The neighboring site [i, j] that site (i, j) has a tunnel to on the way to the
        // start, or null for the start's: one of its neighbors nearer the start, at random,
        // but one that wouldn't be a dead end if there is one.
        parentOf: function(i, j) {
            if (this.network) return this.network.sites.get(i + ',' + j)?.parent ?? null;
            if (i === 0 && j === 0) return null;
            const nearer = pkg.CavernsTileGenerator.nearerOf(i, j),
                open = nearer.filter(n => !this.wantsDeadEnd(...n)),
                from = open.length ? open : nearer;
            return from[floor(this.game.rngFor('cave-parent', i + ',' + j)() * from.length)];
        },
        
        // Whether neighboring sites a and b ([i, j]) have a tunnel between them: one is the
        // other's parent, or, if neither is a dead end, at random (loops).
        hasTunnel: function(a, b) {
            const same = (p, q) => p !== null && p[0] === q[0] && p[1] === q[1],
                tk = pkg.CavernsTileGenerator.tunnelKey(a.join(), b.join());
            if (this.network) return this.network.edges.has(tk);
            return same(this.parentOf(...a), b) || same(this.parentOf(...b), a) ||
                !this.isDeadEnd(...a) && !this.isDeadEnd(...b) && this.game.rngFor('cave-loop', tk)() * 100 < this.attrs.loops;
        },
        
        // Whether neighboring sites a and b are caverns joined directly (cavernJoinChance)
        // rather than by a winding tunnel: they're moved toward each other (see canJoin and
        // site) until there's no more than JOIN_GAP of rock between them, and the tunnel
        // between them is straight and as wide as most of the smaller one.
        isJoined: function(a, b) {
            return this.canJoin(a, b) && this.gapBetween(this.site(...a), this.site(...b)) <= JOIN_GAP;
        },
        
        // How much rock there is between the edges of two sites' caverns (ignoring their
        // wobble).
        gapBetween: (s, t) => hypot(t.wx - s.wx, t.wy - s.wy) - s.radius - t.radius,
        
        // Whether neighboring sites a and b ([i, j]) would be joined (cavernJoinChance), and
        // they'd touch once moved toward each other (see site), as far as this join goes:
        // each by half the gap, or all of it toward one that doesn't move (the start's, or
        // in a network the parent), by at most JOIN_SHIFT of the spacing. They're moved
        // toward each other if so. Whether they're joined depends on their other joins
        // too, which may pull them apart again: see isJoined.
        canJoin: function(a, b) {
            const parentOf = (p, q) => this.parentOf(...p)?.join() === q.join(),
                // The one that doesn't move, if one doesn't.
                fixed = this.network ? (parentOf(a, b) ? b : parentOf(b, a) ? a : null) :
                    (a[0] === 0 && a[1] === 0 ? a : b[0] === 0 && b[1] === 0 ? b : null);
            let retval = !this.siteBase(...a).junction && !this.siteBase(...b).junction && this.hasTunnel(a, b) &&
                (!this.network || fixed !== null) &&
                this.game.rngFor('cave-join', pkg.CavernsTileGenerator.tunnelKey(a.join(), b.join()))() * 100 < this.attrs.cavernJoinChance;
            if (retval) {
                const most = JOIN_SHIFT * this.spacing,
                    pos = q => q === fixed && this.network ? this.site(...q) : this.siteBase(...q),
                    gap = this.gapBetween(pos(a), pos(b)),
                    closed = fixed ? Math.min(gap, most) : 2 * Math.min(gap / 2, most);
                retval = gap - closed <= JOIN_GAP;
            }
            return retval;
        },
        
        // The tunnel with key tk: the keys of its cells, of the cells along its path kept
        // clear (its spine), and of those blocked by rubble (its plug: see collapseChance),
        // {cells, spine, plug}. It runs from the center of one site to the other's (or
        // straight and wide, if they're joined), heading off a little to one side and
        // turning as it goes: the more tangle, the more it turns and the less it's pulled
        // toward the far end, so above about 25 it can turn back on itself for a while, and
        // even cross itself. The longer it gets, the harder it's pulled, so it always
        // arrives. Its width varies as it goes.
        tunnel: function(tk) {
            if (!this.tunnels.has(tk)) {
                const [a, b] = tk.split('|').map(k => this.site(...k.split(',').map(Number))),
                    joined = this.isJoined([a.i, a.j], [b.i, b.j]),
                    rng = this.game.rngFor('cave-tunnel', tk),
                    {tunnelWidthMin:w0, tunnelWidthMax:w1} = this.attrs,
                    tangle = joined ? 0 : this.attrs.tangle / 100,
                    length = hypot(b.wx - a.wx, b.wy - a.wy),
                    ux = (b.wx - a.wx) / length,
                    uy = (b.wy - a.wy) / length,
                    // How fast it turns as it goes (radians per world unit), in two waves.
                    turn = 0.5 * sqrt(tangle),
                    wave1 = 6 + rng() * 6,
                    wave2 = 2.5 + rng() * 2,
                    p1 = rng() * TAU,
                    p2 = rng() * TAU,
                    fw = 0.5 + rng() * 1.5,                   // its width's waves along it
                    pw = rng() * TAU,
                    // The way it sets off: up to 60 degrees to one side at full tangle.
                    offAngle = (rng() - 0.5) * tangle * TAU / 3,
                    // A collapse: where along it (0 to 1), and how long (in world units).
                    collapse = !joined && rng() * 100 < this.attrs.collapseChance && !(this.attrs.streamChance > 0 && this.isWetTunnel(tk)),
                    collapseAt = 0.3 + rng() * 0.4,
                    collapseLength = 1.5 + rng() * 1.5,
                    widthAt = s => joined ? max(w1, 1.4 * Math.min(a.radius, b.radius)) : w0 + (w1 - w0) * (0.5 + 0.5 * sin(TAU * fw * s / length + pw)),
                    point = (x, y, s) => ({x, y, s, reach:max(MIN_REACH, widthAt(s) / 2)}),
                    // Where it heads for on the way: evenly along it, more of them the more
                    // tangle, each moved to the side and onward or back at random. Above
                    // about 25 tangle one can be behind the one before, so it turns back.
                    stops = floor(1 + 4 * tangle),
                    back = max(0, (tangle - 0.1) / 0.9) * 2,
                    waypoints = [];
                for (let n = 1; n <= stops; n++) {
                    const along = Math.min(1.15, max(-0.15, (n + (rng() - 0.5) * (0.6 + back)) / (stops + 1))) * length,
                        aside = (rng() - 0.5) * 0.6 * tangle * length;
                    waypoints.push([a.wx + ux * along - uy * aside, a.wy + uy * along + ux * aside]);
                }
                waypoints.push([b.wx, b.wy]);
                let x = a.wx,
                    y = a.wy,
                    s = 0,
                    leg = 0,      // which waypoint it's heading for
                    legS = 0,     // how far it's gone since the last
                    legLength = hypot(waypoints[0][0] - x, waypoints[0][1] - y),
                    heading = atan2(waypoints[0][1] - y, waypoints[0][0] - x) + offAngle;
                const points = [point(x, y, 0)];
                while (hypot(b.wx - x, b.wy - y) > MAX_STEP) {
                    const [tx, ty] = waypoints[leg],
                        toward = atan2(ty - y, tx - x),
                        along = (x - a.wx) * ux + (y - a.wy) * uy,
                        aside = (x - a.wx) * -uy + (y - a.wy) * ux,
                        // Out of bounds (the lookups only reach so far: see near), gone on too
                        // long, or nearly there: straight for the waypoint.
                        straight = Math.abs(aside) > 0.45 * length || along < -0.2 * length || along > 1.2 * length ||
                            legS > 3 * legLength + 4 || hypot(tx - x, ty - y) < 2;
                    if (straight) {
                        heading = toward;
                    } else {
                        // Pulled toward the waypoint, harder the longer it's been going, and turned.
                        const pull = 0.15 * (1 + 4 * (legS / max(1, legLength)) ** 2),
                            diff = atan2(sin(toward - heading), cos(toward - heading));
                        heading += diff * Math.min(1, pull * MAX_STEP) +
                            turn * MAX_STEP * (sin(TAU * s / wave1 + p1) + 0.6 * sin(TAU * s / wave2 + p2));
                    }
                    x += cos(heading) * MAX_STEP;
                    y += sin(heading) * MAX_STEP;
                    s += MAX_STEP;
                    legS += MAX_STEP;
                    points.push(point(x, y, s));
                    if (leg < waypoints.length - 1 && hypot(tx - x, ty - y) < 1.5) {
                        leg++;
                        legS = 0;
                        legLength = hypot(waypoints[leg][0] - x, waypoints[leg][1] - y);
                    }
                }
                points.push(point(b.wx, b.wy, s + hypot(b.wx - x, b.wy - y)));
                const cells = new Set(),
                    spine = new Set(),
                    plug = new Set(),
                    plugAt = collapseAt * points[points.length - 1].s;
                for (const p of points) {
                    sweep(p.x, p.y, p.reach, cells);
                    sweep(p.x, p.y, SPINE_RADIUS, spine);
                    if (collapse && Math.abs(p.s - plugAt) <= collapseLength / 2) {
                        sweep(p.x, p.y, p.reach, plug);
                    }
                }
                this.tunnels.set(tk, {cells, spine, plug, path:points, strokes:points.map(p => [p.x, p.y, p.reach])});
            }
            return this.tunnels.get(tk);
        },
        
        // The shape at the end of the dead-end tunnel to junction (i, j), as picked from
        // deadEndTable: {kind, cells, spine} (no spine: it's a dead end), or null if there's
        // none ("simple": the tunnel just ends). The tunnel's width and tangle carry on into
        // it.
        //   lasso: it carries on into a loop and back, 4 to 10 across (about: the loop
        //     wanders in and out with tangle), as narrow as tunnelWidthMin.
        //   fork: 1 to 3 short branches (4 to 9 long, as narrow as tunnelWidthMin), off to
        //     either side, from up to 6 back along the tunnel, so they're not all at the end.
        //   knot: 2 or 3 shorter, thinner branches (2 to 5 long) from near the end, most of
        //     them ending in a small loop (3 to 5 across).
        deadEndShape: function(i, j) {
            const key = i + ',' + j;
            let retval = this.deadEndShapes.get(key);
            if (retval === undefined) {
                const s = this.site(i, j),
                    rng = this.game.rngFor('cave-dead-end-shape', key);
                retval = null;
                if (s.junction && this.isDeadEnd(i, j)) {
                    const kind = pick(this.attrs.deadEndTable, rng);
                    if (kind && kind !== 'simple') {
                        const {tunnelWidthMin:w0, tunnelWidthMax:w1, tangle:t} = this.attrs,
                            tangle = t / 100,
                            r = max(MIN_REACH, (w0 + rng() * (w1 - w0)) / 2),
                            narrow = max(MIN_REACH, w0 / 2),
                            // The tunnel's path, from its parent to here.
                            parent = this.parentOf(i, j),
                            path = [...this.tunnel(pkg.CavernsTileGenerator.tunnelKey(key, parent.join())).path],
                            cells = new Set(),
                            strokes = [],
                            draw = (points, reach = r) => points.forEach(([x, y]) => {
                                sweep(x, y, reach, cells);
                                strokes.push([x, y, reach]);
                            }),
                            // Where the path is d back from its end, and which way it goes there.
                            back = d => {
                                const end = path[path.length - 1].s,
                                    n = max(1, path.findIndex(q => q.s >= end - d)),
                                    q = path[n];
                                return {x:q.x, y:q.y, heading:atan2(q.y - path[n - 1].y, q.x - path[n - 1].x)};
                            },
                            // A branch off from up to most back, length long, as wide as reach
                            // either side: its points.
                            branch = (most, length, reach) => {
                                const from = back(rng() * most),
                                    side = (rng() < 0.5 ? -1 : 1) * (0.8 + rng() * 0.8),
                                    points = wander(rng, from.x, from.y, from.heading + side, length, tangle);
                                draw(points, reach);
                                return points;
                            };
                        if (hypot(path[0].x - s.wx, path[0].y - s.wy) < hypot(path[path.length - 1].x - s.wx, path[path.length - 1].y - s.wy)) {
                            // It was drawn from here: turn it round, and count from the other end.
                            const total = path[path.length - 1].s;
                            path.reverse();
                            for (let n = 0; n < path.length; n++) {
                                path[n] = {...path[n], s:total - path[n].s};
                            }
                        }
                        const end = back(0);
                        if (kind === 'lasso') {
                            draw(loop(rng, end.x, end.y, end.heading, 2 + rng() * 3, tangle), narrow);
                        } else if (kind === 'fork') {
                            for (let n = 1 + floor(rng() * 3); n > 0; n--) {
                                branch(6, 4 + rng() * 5, narrow);
                            }
                        } else if (kind === 'knot') {
                            for (let n = 2 + floor(rng() * 2); n > 0; n--) {
                                const points = branch(3, 2 + rng() * 3, MIN_REACH);
                                if (rng() < 0.7) {
                                    const [[px, py], [x, y]] = points.slice(-2);
                                    draw(loop(rng, x, y, atan2(y - py, x - px), 1.5 + rng(), tangle), MIN_REACH);
                                }
                            }
                        }
                        retval = {kind, cells, spine:new Set(), strokes};
                    }
                }
                if (this.isSettled(key)) this.deadEndShapes.set(key, retval);
            }
            return retval;
        },
        
        // A tunnel out of cavern (i, j) that comes back into it elsewhere, at
        // cavernLoopChance: {cells, spine} (no spine: it's an extra), or null.
        cavernLoop: function(i, j) {
            const key = i + ',' + j;
            let retval = this.cavernLoops.get(key);
            if (retval === undefined) {
                let loop = null;
                const s = this.site(i, j),
                    rng = this.game.rngFor('cave-cavern-loop', key);
                if (!s.junction && this.inNetwork(i, j) && rng() * 100 < this.attrs.cavernLoopChance) {
                    // A curve from the center, out past the edge one way and back in another
                    // 60 to 120 degrees round.
                    const {tunnelWidthMin:w0, tunnelWidthMax:w1} = this.attrs,
                        out = rng() * TAU,
                        back = out + (rng() < 0.5 ? -1 : 1) * (PI / 3 + rng() * PI / 3),
                        reach = (s.radius * (1 + WOBBLE_MAX) + 3 + rng() * 5) * 1.3,
                        r = max(MIN_REACH, (w0 + rng() * (w1 - w0)) / 2),
                        [x1, y1] = [s.wx + reach * cos(out), s.wy + reach * sin(out)],
                        [x2, y2] = [s.wx + reach * cos(back), s.wy + reach * sin(back)],
                        cells = new Set(),
                        steps = ceil(reach * 12);
                    for (let n = 0; n <= steps; n++) {
                        const t = n / steps,
                            u = 1 - t,
                            // A cubic Bezier from the center back to it, pulled out by the two
                            // control points.
                            px = u * u * u * s.wx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * s.wx,
                            py = u * u * u * s.wy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * s.wy;
                        sweep(px, py, r, cells);
                    }
                    loop = {cells, spine:new Set()};
                }
                retval = loop;
                if (this.isSettled(key)) this.cavernLoops.set(key, loop);
            }
            return retval;
        },
        
        // ---- Streams ----
        // Some sites are springs (streamChance), and from each a stream wanders along the
        // tunnels, in any direction: at each site it gets to it goes on down a tunnel it
        // hasn't come along, picked at random, and at streamBranchChance% down another
        // too. Each branch runs through at most streamLength sites, and ends sooner at a
        // site the stream has been to already (it rejoins itself), at a pool that ends it
        // (see poolOf), at a dead end (it fills the dead end's shape too), or where there's
        // no tunnel left. So every tunnel or cavern with a stream has one next to it with
        // the stream too. It's a channel of streamSurface along the middle of each tunnel it
        // takes (streamWidth% of it), through the caverns, where it may make a pool of
        // poolSurface. The start cell and its neighbors stay dry. A stream's tunnel never
        // collapses.
        //
        // Without a maxSize, it's all from the seed, so a cell comes out the same whatever
        // order it's made in: no spring is more than streamLength sites from where its
        // water gets to, so only so many are looked at for a block. In a network, streams
        // are worked out as sites are added instead (see addStream).
        
        // Whether site (i, j) is a spring (streamChance).
        isSpring: function(i, j) {
            return this.game.rngFor('cave-spring', i + ',' + j)() * 100 < this.attrs.streamChance;
        },
        
        // The stream from spring (i, j), {sites, edges} (the keys of the sites it gets to, and
        // of the tunnels it runs along), or null if it isn't one. Without a maxSize.
        spring: function(i, j) {
            const key = i + ',' + j;
            let retval = this.springs.get(key);
            if (retval === undefined) {
                retval = null;
                if (this.isSpring(i, j)) {
                    const CTG = pkg.CavernsTileGenerator,
                        a = this.attrs,
                        rng = this.game.rngFor('cave-stream', key),
                        sites = new Set([key]),
                        edges = new Set(),
                        // [i, j, the key of the site it came from (or null), sites left to run through]
                        todo = [[i, j, null, a.streamLength - 1]];
                    for (const [ci, cj, from, left] of todo) {
                        const ck = ci + ',' + cj,
                            ends = left <= 0 || from !== null && this.poolOf(ci, cj)?.terminus,
                            ways = ends ? [] : hex.dirs.map(([di, dj]) => [ci + di, cj + dj])
                                .filter(q => q.join() !== from && !edges.has(CTG.tunnelKey(ck, q.join())) && this.hasTunnel([ci, cj], q));
                        if (ways.length) {
                            const first = ways.splice(floor(rng() * ways.length), 1),
                                taken = ways.length && rng() * 100 < a.streamBranchChance ? [...first, ways[floor(rng() * ways.length)]] : first;
                            for (const q of taken) {
                                const qk = q.join();
                                edges.add(CTG.tunnelKey(ck, qk));
                                if (!sites.has(qk)) {
                                    sites.add(qk);
                                    todo.push([...q, ck, left - 1]);
                                }
                            }
                        }
                    }
                    retval = {sites, edges};
                }
                this.springs.set(key, retval);
            }
            return retval;
        },
        
        // The sites and tunnels with a stream that may be within r sites of site (i, j):
        // {sites, edges}, their keys.
        streamsAround: function(i, j, r) {
            const n = this.network,
                retval = {sites:new Set(), edges:new Set()};
            if (n) {
                for (const key of n.order) {
                    if (n.sites.get(key).stream !== null) retval.sites.add(key);
                }
                n.wetEdges.forEach(tk => retval.edges.add(tk));
            } else if (this.attrs.streamChance > 0) {
                for (const q of hex.disk(i, j, r + this.attrs.streamLength)) {
                    const s = this.spring(q.x, q.y);
                    if (s) {
                        s.sites.forEach(k => retval.sites.add(k));
                        s.edges.forEach(tk => retval.edges.add(tk));
                    }
                }
            }
            return retval;
        },
        
        // Whether the tunnel with key tk has a stream along it.
        isWetTunnel: function(tk) {
            const [i, j] = tk.split('|')[0].split(',').map(Number);
            return this.network ? this.network.wetEdges.has(tk) : this.streamsAround(i, j, 1).edges.has(tk);
        },
        
        // The pool cavern (i, j) has if a stream runs through it, {size (% of the cavern),
        // terminus (whether the stream ends there)}, or null: at poolChance%, poolSizeMin to
        // poolSizeMax% of it, the stream ending there at poolTerminusChance% (not at a
        // spring, which it starts from).
        poolOf: function(i, j) {
            const key = i + ',' + j;
            let retval = this.pools.get(key);
            if (retval === undefined) {
                const a = this.attrs,
                    rng = this.game.rngFor('cave-pool', key);
                retval = !this.siteBase(i, j).junction && rng() * 100 < a.poolChance ?
                    {size:a.poolSizeMin + rng() * (a.poolSizeMax - a.poolSizeMin), terminus:rng() * 100 < a.poolTerminusChance} : null;
                this.pools.set(key, retval);
            }
            return retval;
        },
        
        // The keys of the cells of cavern (i, j)'s pool (see poolOf): those of its cells
        // nearest its middle, as many as its size, or none.
        poolCells: function(i, j) {
            const pool = this.poolOf(i, j),
                keys = new Set();
            if (pool) {
                const s = this.site(i, j),
                    cells = [...this.cavern(i, j)].map(k => {
                        const [wx, wy] = hex.center(...k.split(',').map(Number));
                        return [k, hypot(wx - s.wx, wy - s.wy)];
                    }).sort((p, q) => p[1] - q[1]);
                cells.slice(0, Math.round(cells.length * pool.size / 100)).forEach(([k]) => keys.add(k));
            }
            return keys;
        },
        
        // The keys of the cells of the stream along a tunnel, a dead end's shape or the
        // like (t, with its strokes: [[x, y, reach]] of its path): along the middle,
        // streamWidth% as wide (no wider than tunnelWidthMax), but at least MIN_REACH
        // either side, so it never has a gap. Worked out once each.
        waterOf: function(t) {
            if (!t.water) {
                const {streamWidth, tunnelWidthMax} = this.attrs;
                t.water = new Set();
                for (const [x, y, reach] of t.strokes) {
                    sweep(x, y, max(MIN_REACH, Math.min(reach, tunnelWidthMax / 2) * streamWidth / 100), t.water);
                }
            }
            return t.water;
        },
        
        // ---- Doors ----
        
        /*  The doorway where tunnel tk leaves the cavern at site end (its key), if it has one,
            or null: {door, facing, subtype, walls}. At doorChance (not where the cavern's a
            junction, a join, or the tunnel has a stream), a little way (DOOR_SETBACK) past
            the cavern's edge along the tunnel's path, a straight wall across it, along
            whichever of the grid's three lines is most nearly across the path, out to the
            tunnel's edges either side (walls: the keys of its cells), with a door (of
            subtype, at cell key door) in the middle, on the path, its back toward the
            cavern. None if that wouldn't shut the tunnel there, or could be gone round:
            if any of it is by the start, or in or next to anything else open (a cavern, or
            another tunnel, dead end or cavern loop), or the door wouldn't have open tunnel
            both in front of it and behind it. Worked out once each. */
        doorway: function(tk, end) {
            const key = tk + '>' + end;
            let retval = this.doorways.get(key);
            if (retval === undefined) {
                retval = null;
                const a = this.attrs,
                    rng = this.game.rngFor('cave-door', key),
                    [i, j] = end.split(',').map(Number),
                    other = tk.split('|').find(k => k !== end).split(',').map(Number),
                    s = this.site(i, j);
                if (a.doorChance > 0 && rng() * 100 < a.doorChance && !s.junction && !this.isJoined([i, j], other) &&
                    !(a.streamChance > 0 && this.isWetTunnel(tk))) {
                    const subtype = pick(a.doorTable, rng),
                        t = this.tunnel(tk),
                        cavern = this.cavern(i, j),
                        cellKey = (x, y) => {
                            const c = hex.cellAtWorld(x, y);
                            return c.x + ',' + c.y;
                        },
                        path = tk.split('|')[0] === end ? t.path : [...t.path].reverse(),
                        out = path.findIndex(q => !cavern.has(cellKey(q.x, q.y))),
                        n = Math.min(path.length - 1, out + DOOR_SETBACK);
                    if (subtype !== undefined && out > 0 && n > out) {
                        const at = path[n],
                            prev = path[n - 1],
                            heading = atan2(at.y - prev.y, at.x - prev.x),
                            door = hex.cellAtWorld(at.x, at.y),
                            dirWorld = d => {
                                const [x, y] = hex.center(...hex.dirs[d % 6]),
                                    [x0, y0] = hex.center(0, 0);
                                return [x - x0, y - y0];
                            },
                            // The line most nearly across the path.
                            across = [0, 1, 2].reduce((best, d) => {
                                const [x, y] = dirWorld(d),
                                    cosine = Math.abs(cos(heading) * x + sin(heading) * y) / hypot(x, y);
                                return cosine < best.cosine ? {d, cosine} : best;
                            }, {d:0, cosine:Infinity}).d,
                            walls = new Set(),
                            beyond = [];
                        for (const sign of [1, -1]) {
                            let [x, y] = [door.x, door.y];
                            for (let m = 0; m <= DOOR_WALL_MAX; m++) {
                                const [dx, dy] = hex.dirs[sign > 0 ? across : across + 3];
                                x += dx;
                                y += dy;
                                if (m < DOOR_WALL_MAX && t.cells.has(x + ',' + y)) {
                                    walls.add(x + ',' + y);
                                } else {
                                    beyond.push(x + ',' + y);
                                    m = DOOR_WALL_MAX;
                                }
                            }
                        }
                        // Facing either way along the wall (sides across and across + 3), the
                        // one whose back is toward the cavern.
                        const facings = [(across + 4) % 6, (across + 1) % 6],
                            [dcx, dcy] = hex.center(door.x, door.y),
                            backOf = f => {
                                const [x1, y1] = dirWorld(f + 3),
                                    [x2, y2] = dirWorld(f + 4);
                                return (x1 + x2) * (s.wx - dcx) + (y1 + y2) * (s.wy - dcy);
                            },
                            facing = backOf(facings[0]) > backOf(facings[1]) ? facings[0] : facings[1],
                            doorKey = door.x + ',' + door.y,
                            // What else is open round it (anything that could get round it)
                            near = this.around(...this.siteOf(door.x, door.y)),
                            elsewhere = k => near.caverns.some(c => c.has(k)) || near.tunnels.some(u => u !== t && u.cells.has(k)),
                            neighborOpen = sides => sides.some(d => {
                                const [dx, dy] = hex.dirs[(facing + d) % 6],
                                    k = (door.x + dx) + ',' + (door.y + dy);
                                return !walls.has(k) && (t.cells.has(k) || cavern.has(k));
                            }),
                            // Where its path goes through the wall or the door: only once, at
                            // the door (a tunnel that winds back on itself could run into the
                            // wall again further on, with no door there, and be shut)
                            through = path.map((q, m) => {
                                const k = cellKey(q.x, q.y);
                                return walls.has(k) || k === doorKey ? m : -1;
                            }).filter(m => m >= 0),
                            once = through.includes(n) && through.at(-1) - through[0] === through.length - 1,
                            ok = once && t.cells.has(doorKey) && [doorKey, ...walls, ...beyond].every(k => {
                                const [x, y] = k.split(',').map(Number);
                                return !elsewhere(k) && hexDist({x, y}, {x:0, y:0}) > 1;
                            }) && neighborOpen([0, 1]) && neighborOpen([3, 4]);
                        if (ok) retval = {door:doorKey, facing, subtype, walls};
                    }
                }
                this.doorways.set(key, retval);
            }
            return retval;
        },
        
        // The caverns and tunnels (dead ends' shapes and cavern loops too) that may reach block (bi,
        // bj): {caverns, tunnels, doorWalls, doors, streams, pools}, the keys of their
        // cells (and the tunnels' spines), of the walls of the doorways there (see
        // doorway), its doors (door cell key -> doorway), and of the cells of the streams
        // and pools there. Sites more than
        // siteReach apart on the lattice are too far for theirs to.
        near: function(bi, bj) {
            const c = this.blocks.center(bi, bj),
                center = this.siteOf(c.x, c.y),
                {sites, tunnelKeys, caverns, tunnels} = this.around(...center),
                wet = this.streamsAround(...center, this.siteReach),
                wetSites = sites.filter(q => wet.sites.has(q.join())),
                doorways = [...tunnelKeys].flatMap(tk => tk.split('|').map(end => this.doorway(tk, end))).filter(Boolean);
            return {
                caverns,
                tunnels,
                doorWalls:new Set(doorways.flatMap(d => [...d.walls])),
                doors:new Map(doorways.map(d => [d.door, d])),
                streams:[
                    ...[...tunnelKeys].filter(tk => wet.edges.has(tk)).map(tk => this.waterOf(this.tunnel(tk))),
                    ...wetSites.map(q => this.deadEndShape(...q)).filter(Boolean).map(t => this.waterOf(t))
                ],
                pools:wetSites.map(q => this.poolCells(...q))
            };
        },
        
        /*  What's within siteReach of site (i, j) on the lattice (see near): {sites ([i, j]),
            tunnelKeys (of the tunnels between them), caverns (the keys of their cells),
            tunnels (theirs, with dead ends' shapes and cavern loops)}. */
        around: function(i, j) {
            const sites = hex.disk(i, j, this.siteReach).map(q => [q.x, q.y]),
                inRange = new Set(sites.map(q => q.join())),
                tunnelKeys = new Set();
            for (const q of sites) {
                for (const [di, dj] of hex.dirs) {
                    const n = [q[0] + di, q[1] + dj];
                    if (inRange.has(n.join()) && this.hasTunnel(q, n)) {
                        tunnelKeys.add(pkg.CavernsTileGenerator.tunnelKey(q.join(), n.join()));
                    }
                }
            }
            return {
                sites,
                tunnelKeys,
                caverns:sites.map(q => this.cavern(...q)),
                tunnels:[
                    ...[...tunnelKeys].map(tk => this.tunnel(tk)),
                    ...sites.flatMap(q => [this.deadEndShape(...q), this.cavernLoop(...q)]).filter(Boolean)
                ]
            };
        },
        
        /*  The cavern or tunnel cell (x, y) is in, as the seed makes them: {kind:'cavern' or
            'tunnel', id (one for each cavern and tunnel, dead end shapes and loops counting
            as tunnels), cells (the keys of its cells: those that are its, see below), size
            (how many), start (whether you start in it, or it runs into where you do)}, or
            null if it's in neither. For spawn generators (see CavernsSpawnGenerator).
            
            Where caverns and tunnels overlap (a tunnel running into a cavern, tunnels
            meeting), a cell is the one region's, whichever cell it's asked about from: a
            cavern's first, then the tunnel whose id comes first (see regionIdAt), so going
            back into a tunnel never counts as going into another, and spawns no band. */
        regionAt: function(x, y) {
            const id = this.regionIdAt(x, y);
            let retval = null;
            if (id) {
                retval = this.regions.get(id);
                if (!retval) {
                    const {kind, cells} = this.regionsAround(x, y).find(r => r.id === id),
                        own = new Set([...cells].filter(c => this.regionIdAt(...c.split(',').map(Number)) === id));
                    retval = {kind, id, cells:own, size:own.size, start:cells.has('0,0')};
                    this.regions.set(id, retval);
                }
            }
            return retval;
        },
        
        /*  The id of the region (see regionAt) cell (x, y) is in, or null: of those it's in,
            a cavern's first, then the one whose id comes first. */
        regionIdAt: function(x, y) {
            const k = x + ',' + y,
                ids = this.regionsAround(x, y).filter(r => r.cells.has(k))
                    .map(r => (r.kind === 'cavern' ? '0 ' : '1 ') + r.id).sort();
            return ids.length ? ids[0].slice(2) : null;
        },
        
        /*  The caverns and tunnels near cell (x, y) (of the sites within siteReach of its
            site), each {kind, id, cells}: all their cells, as the seed makes them. */
        regionsAround: function(x, y) {
            const sites = hex.disk(...this.siteOf(x, y), this.siteReach).map(q => [q.x, q.y]),
                inRange = new Set(sites.map(q => q.join())),
                out = [];
            for (const q of sites) {
                const keys = this.cavern(...q);
                if (keys.size) out.push({kind:'cavern', id:'cavern ' + q.join(), cells:keys});
                for (const [di, dj] of hex.dirs) {
                    const n = [q[0] + di, q[1] + dj];
                    if (inRange.has(n.join()) && this.hasTunnel(q, n)) {
                        const tk = pkg.CavernsTileGenerator.tunnelKey(q.join(), n.join());
                        // (Each tunnel once: from the site its key starts with)
                        if (tk.startsWith(q.join() + '|')) {
                            out.push({kind:'tunnel', id:'tunnel ' + tk, cells:this.tunnel(tk).cells});
                        }
                    }
                }
                for (const [name, t] of [['dead end', this.deadEndShape(...q)], ['loop', this.cavernLoop(...q)]]) {
                    if (t) out.push({kind:'tunnel', id:name + ' ' + q.join(), cells:t.cells});
                }
            }
            return out;
        },
        
        /*  Makes the terrain of the cells of region (from regionAt), and those round them, if
            they're not made yet: so what's open there is known, as before spawning there. */
        makeRegion: function(region) {
            for (const k of region.cells) {
                this.makeBlock(...this.blocks.of(...k.split(',').map(Number)));
            }
        },
        
        // ---- Making cells ----
        
        // What cell (x, y) is, given what's near it (see near): {open, cavern, clear,
        // rubble, water}. Open cells are in a cavern or a tunnel, but not a doorway's wall; clear ones (the tunnels'
        // spines, and the start cell and its neighbors) are kept free of stalagmites,
        // stalactites and holes; rubble is where a tunnel has collapsed, outside the
        // caverns; water is 'pool' or 'stream' where there's one (not by the start), or null.
        cellOf: function(x, y, near) {
            const k = x + ',' + y,
                cavern = near.caverns.some(keys => keys.has(k)),
                open = cavern || near.tunnels.some(t => t.cells.has(k)),
                start = hexDist({x, y}, {x:0, y:0}) <= 1,
                water = !open || start ? null : near.pools.some(keys => keys.has(k)) ? 'pool' : near.streams.some(keys => keys.has(k)) ? 'stream' : null;
            return {
                open:open && !near.doorWalls.has(k),
                cavern,
                rubble:!cavern && !water && near.tunnels.some(t => t.plug?.has(k)),
                clear:start || near.tunnels.some(t => t.spine.has(k)),
                water
            };
        },
        
        // Whether cell (x, y) can have a stalagmite, stalactite or hole: it's in a cavern,
        // not kept clear, and dry.
        isCavernFloor: function(x, y, near) {
            const c = this.cellOf(x, y, near);
            return c.cavern && !c.clear && !c.water;
        },
        
        // What the seed puts on cavern floor cell (x, y) by itself: {fixture:subtype} (a
        // stalagmite or stalactite), {holes:[cell keys], subtype} (a clump of holes starting
        // there: it and 0 to 2 of its neighbors), or null.
        featureOf: function(x, y) {
            const a = this.attrs,
                rng = this.game.rngFor('cave-feature', x + ',' + y),
                roll = rng() * 1000;
            let retval = null;
            if (roll < a.stalagmiteFrequency) {
                retval = {fixture:a.stalagmiteFixture};
            } else if (roll < a.stalagmiteFrequency + a.stalactiteFrequency) {
                retval = {fixture:a.stalactiteFixture};
            } else if (roll < a.stalagmiteFrequency + a.stalactiteFrequency + a.holeFrequency) {
                const subtype = pick(a.holeTable, rng),
                    holes = [x + ',' + y];
                for (let n = floor(rng() * 3); n > 0; n--) {
                    const [dx, dy] = hex.dirs[floor(rng() * 6)];
                    holes.push((x + dx) + ',' + (y + dy));
                }
                if (subtype !== undefined) retval = {holes, subtype};
            }
            return retval;
        },
        
        // The patch of a surface the seed starts at cell (x, y), {subtype, radius}, or
        // null. Worked out once each.
        surfacePatchAt: function(x, y) {
            const k = x + ',' + y;
            let retval = this.surfacePatches.get(k);
            if (retval === undefined) {
                const a = this.attrs,
                    rng = this.game.rngFor('cave-floor', k),
                    subtype = rng() * 1000 < a.surfaceFrequency ? pick(a.surfaceTable, rng) : undefined,
                    min = Math.min(a.surfaceSizeMin, a.surfaceSizeMax);
                retval = subtype === undefined ? null :
                    {subtype, radius:min + floor(rng() * (Math.max(a.surfaceSizeMin, a.surfaceSizeMax) - min + 1))};
                this.surfacePatches.set(k, retval);
            }
            return retval;
        },
        
        // The surface cell (x, y) is in a patch of (the nearest patch's), or undefined.
        patchSurfaceAt: function(x, y) {
            let best, bestD = Infinity;
            for (const c of hex.disk(x, y, Math.max(this.attrs.surfaceSizeMin, this.attrs.surfaceSizeMax))) {
                const patch = this.surfacePatchAt(c.x, c.y),
                    d = hexDist(c, {x, y});
                if (patch && d <= patch.radius && d < bestD) {
                    best = patch.subtype;
                    bestD = d;
                }
            }
            return best;
        },
        
        // The stalagmite or stalactite (a fixture's subtype) the seed puts on cell (x, y), or
        // null: on cavern floor (see isCavernFloor), its own (see featureOf).
        formationOf: function(x, y, near) {
            return this.isCavernFloor(x, y, near) ? this.featureOf(x, y)?.fixture ?? null : null;
        },
        
        // A heal, harm or feature (fixture) the seed puts on open cell (x, y), as [type,
        // subtype], or a pile of gold, as [ITEM_GOLD], or null. (A feature only goes on
        // cavern floor: see makeBlock.)
        fixtureOf: function(x, y) {
            const a = this.attrs,
                rng = this.game.rngFor('cave-item', x + ',' + y),
                roll = rng() * 1000,
                type = roll < a.healFrequency ? FIXTURE_HEAL :
                    roll < a.healFrequency + a.harmFrequency ? FIXTURE_HARM :
                    roll < a.healFrequency + a.harmFrequency + a.goldFrequency ? ITEM_GOLD :
                    roll < a.healFrequency + a.harmFrequency + a.goldFrequency + a.featureFrequency ? FIXTURE_FEATURE : null,
                subtype = type && type !== ITEM_GOLD ? pick(a[type + 'Table'], rng) : undefined;
            return (type === ITEM_GOLD || subtype !== undefined) && !(x === 0 && y === 0) ? [type, subtype] : null;
        },
        
        // What terrain cell (x, y) gets: {wall} (a solid: rock, or a tunnel's rubble),
        // {hole} (the surface a clump's hole is), {surface} (the surface mix put on open
        // ground: a stream's or a pool's, or a patch's), or null for plain ground.
        tileOf: function(x, y, near) {
            const a = this.attrs,
                c = this.cellOf(x, y, near);
            let retval = null;
            if (!c.open) {
                retval = {wall:a.rockSolid};
            } else if (c.water) {
                retval = {surface:c.water === 'pool' ? a.poolSurface : a.streamSurface};
            } else if (c.rubble) {
                retval = {wall:a.rubbleSolid};
            } else {
                if (c.cavern && !c.clear) {
                    // A hole from a clump starting there or next to it, unless it has its own
                    // stalagmite or stalactite (a fixture, on its floor: see makeBlock).
                    const k = x + ',' + y,
                        own = this.featureOf(x, y);
                    if (!own?.fixture) {
                        for (const [dx, dy] of [[0, 0], ...hex.dirs]) {
                            if (!retval && (dx === 0 && dy === 0 || this.isCavernFloor(x + dx, y + dy, near))) {
                                const f = dx === 0 && dy === 0 ? own : this.featureOf(x + dx, y + dy);
                                if (f?.holes?.includes(k)) retval = {hole:f.subtype};
                            }
                        }
                    }
                }
                if (!retval) {
                    const surface = this.patchSurfaceAt(x, y);
                    if (surface !== undefined) retval = {surface};
                }
            }
            return retval;
        },
        
        // ---- Relief ----
        /*  Site (i, j)'s level, in meters: 0, the start's or one with a place (the network
            round a cell is settled before it's made, so whether a site has a place is too:
            see settleNear); otherwise from the seed, up to reliefHeight above or below 0
            (kept). */
        levelOf: function(i, j) {
            const key = i + ',' + j;
            if (key === '0,0' || [...this.placesFound.values()].some(p => p.site === key)) return 0;
            let retval = this.levels.get(key);
            if (retval === undefined) {
                retval = this.attrs.reliefHeight * (2 * this.game.rngFor('cave-relief', key)() - 1);
                this.levels.set(key, retval);
            }
            return retval;
        },
        
        /*  Where open ground is level (see reliefAt): [x, y, r], within r of cell (x, y). The
            start; and each place found, a bridge's from the middle of its row, out past its
            ends. Kept till another's found. */
        levelSpots: function() {
            if (this.spots?.n !== this.placesFound.size) {
                const spots = [[0, 0, RELIEF_FLAT]];
                for (const [name, p] of this.placesFound) {
                    const length = p.from ? this.bridgePlaces?.[name]?.length ?? 1 : 1,
                        back = floor((length - 1) / 2),
                        [dx, dy] = p.from ? hex.dirs[pkg.bridges.DIR_NAMES.indexOf(p.dir)] : [0, 0];
                    spots.push([p.x + dx * back, p.y + dy * back, RELIEF_FLAT + length - 1 - back]);
                }
                this.spots = {n:this.placesFound.size, spots};
            }
            return this.spots.spots;
        },
        
        /*  How high open ground is made on cell (x, y), in steps (see TileGenerator.reliefAt):
            the levels of the site it's nearest and the six round it (see levelOf), each
            counting for more the nearer its center (as the seed puts it: see siteBase) is,
            up to RELIEF_REACH of the spacing away; with an undulation of up to
            reliefRoughness (see smoothNoise); level near the start and the places found (see
            levelSpots), rising to its height over RELIEF_FADE cells more. */
        reliefAt: function(x, y) {
            const a = this.attrs;
            if (!(a.reliefHeight > 0) && !(a.reliefRoughness > 0)) return 0;
            const [si, sj] = this.siteOf(x, y),
                [wx, wy] = hex.center(x, y),
                reach = RELIEF_REACH * this.spacing;
            let sum = 0, weights = 0;
            for (const [di, dj] of [[0, 0], ...hex.dirs]) {
                const s = this.siteBase(si + di, sj + dj),
                    w = max(0, 1 - hypot(s.wx - wx, s.wy - wy) / reach) ** 3;
                sum += w * this.levelOf(si + di, sj + dj);
                weights += w;
            }
            const level = weights > 0 ? sum / weights : 0,
                rough = a.reliefRoughness * this.smoothNoise('cave-rough', x, y, ROUGH_SCALE),
                near = Math.min(...this.levelSpots().map(([sx, sy, r]) => hexDist({x, y}, {x:sx, y:sy}) - r)),
                t = clamp(near / RELIEF_FADE, 0, 1);
            return Math.round((level + rough) * t * t * (3 - 2 * t) * STEPS);
        },
        
        // Makes block (bi, bj)'s cells, once: their terrain (tileOf; rock round a bridge,
        // but where a tunnel's path runs, and open where its way in is: see placeBridge), and
        // fixtures on the open ones (a doorway's door, a stalagmite or stalactite:
        // formationOf, or fixtureOf, or its gold, on the ground).
        // Cells with terrain, a fixture or a piece already are left as they are. Then its
        // open ground raised or lowered as its relief makes it (see reliefAt), a hollow too,
        // what's on it kept.
        makeBlock: function(bi, bj) {
            const bk = bi + ',' + bj;
            if (!this.madeBlocks.has(bk)) {
                this.madeBlocks.add(bk);
                if (this.network) this.settleNear(bi, bj);
                const game = this.game,
                    cells = this.mapCells,
                    near = this.near(bi, bj);
                for (const {x, y} of this.blocks.cells(bi, bj)) {
                    const k = x + ',' + y;
                    if (!cells.hasTerrain(x, y) && !cells.hasFixture(x, y) && !cells.pieceAt(x, y)) {
                        const sealed = this.sealed.has(k) && !near.tunnels.some(t => t.spine.has(k)),
                            terrain = sealed ? {wall:this.attrs.rockSolid} : this.forced.has(k) ? null :
                                this.tileOf(x, y, near);
                        if (terrain?.wall) {
                            cells.setWall(x, y, terrain.wall);
                        } else if (terrain?.hole) {
                            cells.setHole(x, y, terrain.hole);
                        } else if (terrain?.surface) {
                            cells.setSurface(x, y, terrain.surface);
                        }
                        const door = sealed ? null : near.doors.get(k),
                            formation = sealed || this.forced.has(k) ? null : this.formationOf(x, y, near);
                        if (door) {
                            // A doorway's door (see doorway)
                            cells.setFixture(x, y, door.subtype, game.rngFor('rolls', k), FIXTURE_FEATURE,
                                {facing:door.facing});
                        } else if (formation && cells.isOpen(x, y)) {
                            cells.setFixture(x, y, formation, game.rngFor('rolls', k), FIXTURE_FEATURE);
                        } else if (cells.isOpen(x, y)) {
                            const [type, fixture] = this.fixtureOf(x, y) ?? [],
                                a = this.attrs;
                            if (type === ITEM_GOLD) {
                                const count = rollBetween(a.goldMin, a.goldMax, game.rngFor('rolls', k));
                                cells.putItems(x, y, ITEM_GOLD, count);
                            } else if (type && (type !== FIXTURE_FEATURE || this.isCavernFloor(x, y, near))) {
                                cells.setFixture(x, y, fixture, game.rngFor('rolls', k), type);
                            }
                        }
                    }
                }
                if (this.attrs.reliefHeight > 0 || this.attrs.reliefRoughness > 0) {
                    for (const {x, y} of this.blocks.cells(bi, bj)) {
                        const top = cells.isWall(x, y) || cells.isHole(x, y) ? 0 : this.reliefAt(x, y);
                        if (top) cells.raise(x, y, top);
                    }
                }
            }
        }
    });
    pkg.TileGenerator.register('caverns', pkg.CavernsTileGenerator);
})(hc);
