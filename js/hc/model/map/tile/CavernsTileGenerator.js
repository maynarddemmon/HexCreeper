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
    
    Streams (with a maxSize: its file's "streams", see parseStreams): each runs from its
    generators (springs) down the tunnels to a trunk and on to its sinks (drains, chasms),
    in a bed carved for it, with pools in some of the caverns it runs through (see
    layStream).
    
    In the caverns, off the paths the tunnels take through them (so nothing cuts a cavern
    off), there are stalagmites, and small clumps of holes (holeTable; pits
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
    the seed, so with all of maxSize grown at the start it's known from then;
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
    (see reliefAt).
    
    Bridges over streams and chasms (a fixture kind that's a ramp: see Fixtures.js, ramp;
    not the level bridges at places), with a maxSize, once the whole map's made (see
    layBridges): bridgeCount of them, each a row of bridgeSpan cells at the most, straight
    across a stream's water or a hole, from open ground on one side to open ground on the
    other, of a kind from bridgeTable; where walking round on dry ground is furthest (a
    branch the stream cuts off, the far side of a chasm), no two within BRIDGE_APART of
    each other. */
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
        // Bridges (see layBridges): how much further than across it walking round on dry
        // ground must be, at the least, steps; how far a walk round is looked for; how far
        // apart two are, at the least, cells; how steep a row can be, steps a cell
        BRIDGE_GAIN = 6,
        BRIDGE_WALK = 60,
        BRIDGE_APART = 6,
        BRIDGE_STEEP = 5,
        BLOCK_RADIUS = 4,        // the blocks cells are made in (see makeChunks)
        BASIN_LIQUID = 50,       // the least liquid (mm) a patch of a surface has to be a pool in a basin (see basinTop)
        POOL_GRADE = 3,          // how many cells in from its edge a pool's floor comes down to its full depth (see poolDepth)
        BED_FALL = 1 / 16,       // the least a stream's line falls (steps a world unit along it: see layStream)
        VALLEY = 3,              // how far past a stream's banks the ground is drawn to its line (world units: see bedOf)
        DOWN_STREAM = 0.3,       // how much further down a stream a cell next to another has to be to be down it from it (world units: see steadyFill)
        CLIMB_COST = 4,          // what a step of rise on a stream's way costs it, as world units of length (see layStream)
        AVOID_COST = 200,        // ...and going through a site it keeps out of if it can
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
            
            /*  Its streams (see layStream), made usable: [spec], each with its defaults; any
                that isn't is left out, with a warning saying where. A stream (each a number
                or [least, most], rolled; mL a turn for rates):
                    "name"           its buffer's name ("stream_1" for the first, and so on)
                    "liquid"         the fluid it runs with (an item's id: "water"), or
                    "surface"        a surface mix it's laid still with instead, frozen
                                     ("stream_frozen"), and "poolSurface" its pools' (its own)
                    "buffer"         the mL in its buffer at the start (100000)
                    "generators"     how many springs (1), "generatorRate" theirs ([500, 2000])
                    "sinks"          how many sinks (1), "sinkKinds" what each may be (a drain
                                     fixture's kind or a hole's surface, at random: ["drain"]),
                                     "sinkRate" a drain's (by default: see layStream)
                    "width"          % of a tunnel's width its bed takes up (70)
                    "carve"          steps its bed is below the ground ([1, 2])
                    "bankSteps"      how many cells in from its edge its bed's that deep (1:
                                     its banks a sheer drop; more, stepping down to it)
                    "pools"          % of the caverns it runs through with a pool (40),
                                     "poolSize" % of the cavern ([15, 40]), "poolDepth" mm (400) */
            parseStreams: function(list, where) {
                if (list === undefined) return [];
                if (!Array.isArray(list)) {
                    console.warn(where, 'streams must be a list');
                    return [];
                }
                const range = (v, dflt, least = 0) => {
                        const r = v === undefined ? dflt : typeof v === 'number' ? [v, v] : v;
                        return Array.isArray(r) && r.length === 2 && r.every(n => Number.isFinite(n) && n >= least) && r[0] <= r[1] ?
                            r.map(n => Math.round(n)) : undefined;
                    },
                    percent = (v, dflt) => v === undefined ? dflt : Number.isFinite(v) && v >= 0 && v <= 100 ? v : undefined,
                    isMix = id => typeof id === 'string' && !!pkg.surfaceMix(id),
                    // (A drain, or a hole that swallows what runs into it: not a hollow)
                    isSink = id => !!pkg.fixtures.get(id)?.drain || (pkg.surfaces.get(id)?.when === null && !pkg.surfaces.get(id).depth),
                    out = [];
                list.forEach((spec, n) => {
                    const s = pkg.isObj(spec) ? {
                            name:spec.name ?? 'stream_' + (n + 1),
                            liquid:spec.liquid ?? null,
                            surface:spec.surface ?? null,
                            poolSurface:spec.poolSurface ?? null,
                            buffer:spec.buffer ?? 100000,
                            generators:range(spec.generators, [1, 1], 1),
                            generatorRate:range(spec.generatorRate, [500, 2000]),
                            sinks:range(spec.sinks, [1, 1], 1),
                            sinkKinds:spec.sinkKinds ?? ['drain'],
                            sinkRate:spec.sinkRate === undefined ? null : range(spec.sinkRate, null),
                            width:spec.width === undefined ? 70 : Number.isFinite(spec.width) && spec.width >= 10 && spec.width <= 100 ? spec.width : undefined,
                            carve:range(spec.carve, [1, 2]),
                            bankSteps:spec.bankSteps === undefined ? 1 :
                                Number.isInteger(spec.bankSteps) && spec.bankSteps >= 1 && spec.bankSteps <= 10 ? spec.bankSteps : undefined,
                            pools:percent(spec.pools, 40),
                            poolSize:range(spec.poolSize, [15, 40], 1),
                            poolDepth:spec.poolDepth ?? 400
                        } : null,
                        why = !s ? 'it must be an object' :
                            typeof s.name !== 'string' || !s.name ? 'name must be a name' :
                            out.some(o => o.name === s.name) ? 'its name is taken' :
                            !s.liquid === !s.surface ? 'it needs a liquid or a surface, not both' :
                            s.liquid && !(pkg.items.get(s.liquid)?.fluid && !pkg.items.get(s.liquid).loose) ? 'liquid must be a fluid' :
                            s.surface && !isMix(s.surface) ? 'surface must be a surface mix' :
                            s.poolSurface !== null && !isMix(s.poolSurface) ? 'poolSurface must be a surface mix' :
                            !(Number.isFinite(s.buffer) && s.buffer >= 0) ? 'buffer must be mL' :
                            !(Array.isArray(s.sinkKinds) && s.sinkKinds.length && s.sinkKinds.every(isSink)) ?
                                'sinkKinds must be drains or holes' :
                            !(Number.isFinite(s.poolDepth) && s.poolDepth > 0) ? 'poolDepth must be mm' :
                            Object.entries(s).filter(([, v]) => v === undefined).map(([k]) => k + ' doesn\'t make sense')[0];
                    if (why) {
                        console.warn(where, 'stream', n + 1, 'left out:', why);
                    } else {
                        if (s.poolSize[1] > 100) s.poolSize = s.poolSize.map(v => Math.min(100, v));
                        out.push(s);
                    }
                });
                return out;
            },
            
            ATTRS:[
                // A network of limited size (see grow): open cells, or 0 for no limit.
                num('maxSize', 0, 0, 50000),           // The maximum number of non-solid cells in the map.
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
                
                // Doors (see doorway): % of the places a tunnel leaves a cavern with one,
                // of the kinds in doorTable, by weight.
                num('doorChance', 15, 0, 100),
                
                // Per 1000 open cells: in caverns, off the tunnels' paths, stalagmites
                // (fixtures) and holes (terrain)...
                num('stalagmiteFrequency', 50, 0, 100),
                num('holeFrequency', 15, 0, 100),      // clumps of 1 to 3 holes
                // Patches of a surface (surfaceTable) per 1000 cells, anywhere open (in
                // caverns or tunnels), each a round patch surfaceSizeMin to surfaceSizeMax
                // cells across the middle (radius 0 is one cell, 1 seven...), under
                // stalagmites and holes.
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
                choice('rubbleSolid', 'rubble', optionsOf(pkg.solids)),
                table('doorTable', {wooden_door:1}, fixtureOptions(FIXTURE_FEATURE)),
                // Bridges over streams and chasms, with a maxSize (see layBridges): how many,
                // how many cells across one can be, and which kinds, by weight (ramps: see
                // Fixtures.js)
                num('bridgeCount', 0, 0, 50),
                num('bridgeSpan', 4, 1, 8),
                table('bridgeTable', {wooden_bridge:2, stone_bridge:1}, fixtureOptions(FIXTURE_FEATURE)),
                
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
            this.basins = new Map();         // "x,y" -> its patch's pool's level (see basinTop)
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
            this.water = new Map();       // cell key -> its stream's bed or pool there (see bedOf)
            this.valley = new Map();      // cell key -> [a stream's line near it (steps), how far past its bed] (see bedOf)
            this.doorways = new Map();    // tunnel key + '>' + site key -> its doorway there, or null (see doorway)
            this.levels = new Map();      // site key -> its level from the seed, in meters (see levelOf)
            this.spots = null;            // where open ground is level, till another place is found (see levelSpots)
            
            // With a maxSize, the network grown so far (see grow).
            this.network = a.maxSize > 0 ? {
                sites:new Map(),   // site key -> {parent:[i, j] or null, deadEnd}
                order:[],          // their keys, in the order they were added
                excluded:new Set(), // keys of the sites that will never be in it
                edges:new Set(),   // its tunnels' keys
                wetEdges:new Set(), // those with a stream along them (see layStream)
                cells:new Set()    // the keys of its open cells
            } : null;
        },
        
        // Methods /////////////////////////////////////////////////////////////
        start: function() {
            const n = this.network;
            if (n) {
                this.addSite(0, 0, null);
                this.grow(this.attrs.maxSize, this.game.rngFor('cave-grow', 'start'));
            } else {
                this.findPlaces(0, 0);
            }
            this.placePending();
            if (n) {
                this.layStreams();
                this.makeAll();
                this.layBridges();
            }
            this.piecesMoved();
        },
        
        // With a maxSize: makes every block with an open cell in it (the network's caverns,
        // tunnels and what's carved for its places), and every block next to one (rock), a
        // block at a time out from the start's, so the whole map's made when the game starts
        // (see isMade: liquid can run anywhere on it, and a stream can be laid end to end).
        makeAll: function() {
            const cells = this.mapCells,
                start = this.blocks.of(0, 0),
                seen = new Set([start.join()]),
                queue = [start];
            while (queue.length) {
                const [bi, bj] = queue.shift();
                this.makeBlock(bi, bj);
                if (this.blocks.cells(bi, bj).some(({x, y}) => cells.isOpen(x, y))) {
                    for (const b of hex.disk(bi, bj, 1)) {
                        const k = b.x + ',' + b.y;
                        if (!seen.has(k)) {
                            seen.add(k);
                            queue.push([b.x, b.y]);
                        }
                    }
                }
            }
        },
        
        /*  With a maxSize, once the whole map's made (see makeAll, above): bridgeCount
            bridges (rows of a bridgeTable kind, rolled from the seed), each straight across
            1 to bridgeSpan cells of a gap (a hole, or a stream's bed or pool with liquid on
            it, with no fixture or piece on it), across it rather than along it where it can
            (the gap running further another way through its middle), from a bank (open ground that isn't a gap,
            with no fixture on it) to a bank, each cell's deck from the height of the bank
            behind it toward the one ahead (see Fixtures.js, ramp: the row's ends at its
            banks' heights, so it rests on both, and its middle between, a ramp's facing its
            lower end), no lower than the water under it, and no steeper than BRIDGE_STEEP
            steps a cell; where walking round on dry ground (banks) is furthest, at least
            BRIDGE_GAIN steps further than across (looked for BRIDGE_WALK steps out), or not
            found at all; no two within BRIDGE_APART cells of each other. */
        layBridges: function() {
            const a = this.attrs;
            if (!(a.bridgeCount > 0) || !Object.keys(a.bridgeTable ?? {}).length) return;
            const cells = this.mapCells,
                m = cells.map,
                rng = this.game.rngFor('cave-bridges', 'lay'),
                stepMm = 1000 / STEPS,
                // (Its cells' terrain records, by their own keys)
                records = new Map([...m.own(m.terrain)].map(t => {
                    const {x, y} = cells.where(t);
                    return [x + ',' + y, t];
                })),
                liquidMm = t => Object.entries(t?.mix ?? {})
                    .reduce((s, [p, ml]) => s + (pkg.items.get(p)?.fluid && !pkg.items.get(p).loose ? ml : 0), 0) /
                    (pkg.TERRAIN_CELL_AREA * 1000),
                gap = (x, y) => {
                    const k = x + ',' + y, w = this.water.get(k);
                    return cells.isHole(x, y) || !!w && !w.hole && liquidMm(records.get(k)) > 0;
                },
                free = (x, y) => !cells.hasFixture(x, y) && !cells.pieceAt(x, y),
                bank = (x, y) => cells.isOpen(x, y) && !gap(x, y) && free(x, y),
                top = (x, y) => records.get(x + ',' + y)?.top ?? 0,
                // (How many steps walking from a to b on banks takes, or Infinity past limit)
                walk = (ax, ay, bx, by, limit) => {
                    const seen = new Map([[ax + ',' + ay, 0]]), queue = [[ax, ay]];
                    for (let i = 0; i < queue.length; i++) {
                        const [x, y] = queue[i], d = seen.get(x + ',' + y);
                        if (x === bx && y === by) return d;
                        if (d >= limit) continue;
                        for (const [dx, dy] of hex.dirs) {
                            const q = (x + dx) + ',' + (y + dy);
                            if (!seen.has(q) && cells.isOpen(x + dx, y + dy) && !gap(x + dx, y + dy)) {
                                seen.set(q, d + 1);
                                queue.push([x + dx, y + dy]);
                            }
                        }
                    }
                    return Infinity;
                },
                spans = [],
                tried = new Set();
            for (const k of records.keys()) {
                const [gx, gy] = k.split(',').map(Number);
                if (!gap(gx, gy)) continue;
                for (let d = 0; d < 6; d++) {
                    const [dx, dy] = hex.dirs[d], ax = gx - dx, ay = gy - dy;
                    if (!bank(ax, ay)) continue;
                    // (Across from a, the way d: the gap's cells, then a bank)
                    const row = [];
                    let x = gx, y = gy;
                    while (row.length < a.bridgeSpan && gap(x, y) && free(x, y)) {
                        row.push([x, y]);
                        x += dx;
                        y += dy;
                    }
                    const id = [ax, ay, x, y].join();
                    if (!bank(x, y) || gap(x, y) || tried.has(id) || tried.has([x, y, ax, ay].join())) continue;
                    tried.add(id);
                    const ha = top(ax, ay), hb = top(x, y), n = row.length;
                    if (Math.abs(hb - ha) > BRIDGE_STEEP * (n + 1)) continue;
                    // (Its decks' edges' heights, from a's to b's, none under the water there)
                    const edges = Array.from({length:n + 1}, (_, i) => Math.round(ha + (hb - ha) * i / n));
                    if (row.some(([rx, ry], i) => {
                        const t = records.get(rx + ',' + ry), water = cells.isHole(rx, ry) ? -Infinity : top(rx, ry) + liquidMm(t) / stepMm;
                        return Math.min(edges[i], edges[i + 1]) < water;
                    })) continue;
                    const gain = walk(ax, ay, x, y, BRIDGE_WALK) - (n + 1);
                    if (gain < BRIDGE_GAIN) continue;
                    // (Whether it crosses the gap, rather than running along it: the gap runs
                    // further another way through its middle than across it)
                    const [mx, my] = row[n >> 1],
                        run = e => {
                            let len = 1;
                            for (const s of [1, -1]) {
                                const [ex, ey] = hex.dirs[e];
                                for (let i = 1; i <= a.bridgeSpan && gap(mx + ex * s * i, my + ey * s * i); i++) len++;
                            }
                            return len;
                        };
                    spans.push({row, d, edges, gain, crosses:[0, 1, 2].some(e => e !== d % 3 && run(e) > n), roll:rng()});
                }
            }
            // Those that cross first, then the furthest to walk round (those not found at all
            // first of all, at random), none near one already laid
            spans.sort((p, q) => q.crosses - p.crosses || q.gain - p.gain || p.roll - q.roll);
            const laid = [];
            for (const s of spans) {
                if (laid.length >= a.bridgeCount) break;
                if (s.row.some(([x, y]) => !free(x, y) ||
                    laid.some(([lx, ly]) => hexDist({x, y}, {x:lx, y:ly}) < BRIDGE_APART))) continue;
                const kind = pick(a.bridgeTable, rng);
                if (kind === undefined) break;
                s.row.forEach(([x, y], i) => {
                    // (Its low end toward the bank behind it, unless the one ahead is lower)
                    const up = s.edges[i] <= s.edges[i + 1];
                    cells.setFixture(x, y, kind, rng, FIXTURE_FEATURE,
                        {facing:up ? (s.d + 3) % 6 : s.d, low:Math.min(s.edges[i], s.edges[i + 1]), high:Math.max(s.edges[i], s.edges[i + 1])});
                });
                laid.push(...s.row);
            }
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
                // (Not where a stalagmite will stand)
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
                        return [key, s.parent?.join() ?? null, s.deadEnd];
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
                for (const [key, parent, deadEnd] of saved.sites) {
                    n.sites.set(key, {parent:parent === null ? null : parent.split(',').map(Number), deadEnd:!!deadEnd});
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
        // maxSize (the last site may go over). Sites never added are rock. All of it is grown
        // when the game starts, from the seed, and made (see makeAll). (settleNear still
        // settles what's left round a block made later: rock past the network's edge.)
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
        // for the start's), and tunnels to its other neighbors in it at loops%.
        addSite: function(i, j, parent) {
            const n = this.network,
                key = i + ',' + j,
                CTG = pkg.CavernsTileGenerator,
                // (The network before it, for its places, if it has any: see findPlaces)
                findsPlaces = Object.keys(this.places ?? {}).length > this.placesFound.size,
                size = n.cells.size,
                caverns = findsPlaces ?
                    n.order.filter(k => !this.site(...k.split(',').map(Number)).junction).length : 0;
            n.sites.set(key, {parent, deadEnd:false});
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
            this.addCells(i, j);
            if (findsPlaces) this.findPlaces(i, j, size, caverns);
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
                    // (Not a stream's: see cellOf)
                    collapse = !joined && rng() * 100 < this.attrs.collapseChance,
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
                this.tunnels.set(tk, {tk, cells, spine, plug, path:points, strokes:points.map(p => [p.x, p.y, p.reach])});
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
        /*  With a maxSize, the streams its map's file gives (streams: see parseStreams), laid
            once the network's grown and its places found, before any cell's made (see
            start). A stream runs down the network's tunnels from its generators to its
            sinks, through a trunk (see layStream):
            - its trunk, a site about the middle of the sites' heights (a site's height, its
              middle cell's: see reliefAt), from the middle third, one of those whose ways
              from the highest third and to the lowest climb least;
            - its generators, 1 or more (generators) of the highest third of the sites, of
              the half that climb least on their ways down to the trunk, each with the
              shortest way along the tunnels (each step it rises on it costing CLIMB_COST);
              where they meet, they join;
            - its sinks, 1 or more (sinks) of the lowest third, likewise, each with the
              shortest way from the trunk out to it, so it forks where they part; one whose
              way would run back through where the water comes in is passed over, and with
              none left, the trunk is its sink;
            never through another stream's sites, and through the start's or a place's site
            only if it has to (none of them its trunk, a generator, a sink or a pool).
            The sites it runs through have their levels (see levelOf) set to fall along it,
            at least BED_FALL; its bed is carved along every tunnel it takes, down the middle
            (width% of it, at least a cell), a step or two (carve) below its line, and the
            ground round it is drawn to its line, so it runs in a valley, its banks above it
            (see bedOf), with no holes or patches on them (see isBank). In a cavern it runs
            through, at pools%, a pool: the cells nearest the cavern's middle, poolSize% of
            it, a basin poolDepth deep (shallower toward its edge: see poolDepth), level with
            the bed where the stream leaves it.
            A stream of a liquid (a fluid) has a buffer of its own, named for the stream (see
            Flow.js: Running water), a spring on each generator's middle cell, at a rate rolled
            from generatorRate (mL a turn), and on each sink's a sinkKinds: a drain (a
            fixture kind with a drain), at a rate rolled from sinkRate (by default the springs'
            together, a quarter more, shared among its drains), or a hole (a chasm). Its pools
            are full from the start, its bed wet: the springs run it as the map settles (see
            Flow.settleSpills). A frozen stream (a surface mix, no liquid) is laid still, its
            bed and pools that mix (and poolSurface), with no springs or sinks. Its cells are
            beds (their records' bed: see Solids.surfaceFor), so water in one is a stream. */
        
        // Lays its streams (see above): this.water, cell key -> what's there (see bedOf).
        layStreams: function() {
            const n = this.network;
            if (!this.streams?.length) return;
            if (!n) {
                console.warn('The caverns lay streams only with a maxSize: left out');
                return;
            }
            const adj = new Map(), // site key -> [[its neighbor's key, the tunnel's key, its length]]
                // (Kept out of: another stream's sites; and gone through only if need be: the
                // start's, and those with places)
                banned = new Set(),
                avoided = new Set(['0,0', ...[...this.placesFound.values()].map(p => p.site)]);
            for (const tk of n.edges) {
                const [a, b] = tk.split('|'),
                    path = this.tunnel(tk).path,
                    length = path[path.length - 1].s;
                for (const [u, v] of [[a, b], [b, a]]) {
                    if (!adj.has(u)) adj.set(u, []);
                    adj.get(u).push([v, tk, length]);
                }
            }
            // (Each stream's sites leveled before any's bed is carved: see layStream)
            const laid = this.streams.map((spec, index) => {
                const stream = this.layStream(spec, index, adj, banned, avoided);
                for (const k of stream?.sites ?? []) banned.add(k);
                return stream;
            });
            for (const stream of laid) stream?.finish();
            // (No doors on their tunnels, though some were worked out as places were found)
            for (const tk of n.wetEdges) for (const end of tk.split('|')) this.doorways.delete(tk + '>' + end);
        },
        
        /*  Lays stream spec (its index-th: see above), the network's tunnels adj, away from
            the sites banned, and through those avoided only if it has to (none of them its
            trunk, a generator or a sink): {sites (the keys of those it runs through), finish
            (lays its bed, springs and sinks: see finishStream)}, or null if it can't be laid. Of the trunks it could have, those whose ways from
            their best generator and to their best sink climb least (within a meter); of
            the generators and sinks a trunk could have, the half that climb least. */
        layStream: function(spec, index, adj, banned, avoided) {
            const n = this.network,
                rng = this.game.rngFor('cave-streams', String(index)),
                roll = ([lo, hi]) => lo + floor(rng() * (hi - lo + 1)),
                // (count of list, at random)
                pickFrom = (list, count) => {
                    const left = [...list], out = [];
                    while (out.length < count && left.length) out.push(left.splice(floor(rng() * left.length), 1)[0]);
                    return out;
                },
                centerOf = key => {
                    const s = this.site(...key.split(',').map(Number)), c = hex.cellAtWorld(s.wx, s.wy);
                    return [c.x, c.y];
                },
                height = new Map(),
                sites = n.order.filter(k => !banned.has(k)),
                eligible = sites.filter(k => !avoided.has(k));
            if (eligible.length < 2) return null;
            for (const k of sites) height.set(k, this.reliefAt(...centerOf(k)));
            const byHeight = [...eligible].sort((a, b) => height.get(a) - height.get(b) || (a < b ? -1 : 1)),
                lo = floor(byHeight.length / 3),
                hi = max(lo + 1, byHeight.length - lo),
                highs = byHeight.slice(hi),
                lows = byHeight.slice(0, lo),
                /*  The shortest ways from trunk along the tunnels, the water running in to it
                    (inward) or out from it, each step it rises on its way costing it
                    CLIMB_COST, and going through a site avoided AVOID_COST (Dijkstra's):
                    {dist (site key -> how far), parent (site key -> [the next site's key
                    toward the trunk, the tunnel's key]), climb (site key -> the steps it rises
                    on the way)}. */
                ways = (trunk, inward) => {
                    const dist = new Map([[trunk, 0]]), parent = new Map(), climb = new Map([[trunk, 0]]), done = new Set();
                    for (;;) {
                        let u = null;
                        for (const [k, d] of dist) if (!done.has(k) && (u === null || d < dist.get(u))) u = k;
                        if (u === null) break;
                        done.add(u);
                        for (const [v, tk, length] of adj.get(u) ?? []) {
                            if (banned.has(v)) continue;
                            const rise = max(0, inward ? height.get(u) - height.get(v) : height.get(v) - height.get(u)),
                                d = dist.get(u) + length + CLIMB_COST * rise + (avoided.has(u) && u !== trunk ? AVOID_COST : 0);
                            if (!(dist.get(v) <= d)) {
                                dist.set(v, d);
                                parent.set(v, [u, tk]);
                                climb.set(v, climb.get(u) + rise);
                            }
                        }
                    }
                    return {dist, parent, climb};
                },
                // (The half of list that climbs least by climb, at least count of them)
                leastClimbing = (list, climb, count) => [...list].sort((a, b) => climb.get(a) - climb.get(b) || (a < b ? -1 : 1))
                    .slice(0, max(count, ceil(list.length / 2))),
                // Each trunk it could have: how far its best generator and sink climb to it
                trunks = byHeight.slice(lo, hi).map(t => {
                    const wIn = ways(t, true), wOut = ways(t, false),
                        best = (list, w) => Math.min(...list.filter(k => w.dist.has(k) && k !== t).map(k => w.climb.get(k)));
                    return {t, wIn, wOut, score:best(highs, wIn) + best(lows, wOut)};
                }).filter(c => Number.isFinite(c.score)),
                least = Math.min(...trunks.map(c => c.score)),
                good = trunks.filter(c => c.score <= least + STEPS);
            if (!good.length) return null;
            const {t:trunk, wIn:{dist, parent, climb}, wOut:out} = good[floor(rng() * good.length)],
                count = roll(spec.generators),
                gens = pickFrom(leastClimbing(highs.filter(k => dist.has(k)), climb, count), count);
            if (!gens.length) return null;
            // The edges it runs along, [from, to, the tunnel's key], each downstream: in to
            // the trunk, then out
            const inSites = new Set([trunk]), inEdges = [], outSites = new Set(), outEdges = [];
            for (const g of gens) {
                for (let k = g; !inSites.has(k); k = parent.get(k)[0]) {
                    inSites.add(k);
                    inEdges.push([k, ...parent.get(k)]);
                }
            }
            const wanted = roll(spec.sinks),
                sinks = [];
            for (const s of pickFrom(leastClimbing(lows.filter(k => out.dist.has(k) && !inSites.has(k)), out.climb, wanted), lows.length)) {
                if (sinks.length >= wanted) break;
                let ok = true;
                for (let k = s; k !== trunk && ok; k = out.parent.get(k)[0]) ok = !inSites.has(k);
                if (ok) sinks.push(s);
            }
            if (!sinks.length) sinks.push(trunk);
            for (const s of sinks) {
                for (let k = s; k !== trunk && !outSites.has(k); k = out.parent.get(k)[0]) {
                    outSites.add(k);
                    outEdges.push([out.parent.get(k)[0], k, out.parent.get(k)[1]]);
                }
            }
            // (Upstream first: in, from the farthest from the trunk; out, from the nearest)
            inEdges.sort((a, b) => dist.get(b[0]) - dist.get(a[0]));
            outEdges.sort((a, b) => out.dist.get(a[1]) - out.dist.get(b[1]));
            const edges = [...inEdges, ...outEdges],
                wet = [...new Set([...inSites, ...outSites])],
                // Its pools: site key -> the keys of its cells
                pools = new Map();
            for (const k of wet) {
                const [i, j] = k.split(',').map(Number),
                    cavern = this.cavern(i, j);
                // (Not where it drains away)
                if (cavern.size && rng() * 100 < spec.pools && !sinks.includes(k) && !avoided.has(k)) {
                    const s = this.site(i, j),
                        size = spec.poolSize[0] + rng() * (spec.poolSize[1] - spec.poolSize[0]),
                        cells = [...cavern].map(ck => {
                            const [wx, wy] = hex.center(...ck.split(',').map(Number));
                            return [ck, hypot(wx - s.wx, wy - s.wy)];
                        }).sort((p, q) => p[1] - q[1] || (p[0] < q[0] ? -1 : 1));
                    pools.set(k, new Set(cells.slice(0, max(1, Math.round(cells.length * size / 100))).map(([ck]) => ck)));
                }
            }
            for (const [, , tk] of edges) n.wetEdges.add(tk);
            // Its sites' levels (see levelOf) falling as it goes down, at least BED_FALL along
            // each tunnel: lowered below the level upstream, but where it goes through the
            // start's or a place's (0), raised above it upstream. So the ground falls along
            // it, and its bed's carved a step or two into it.
            const fixed = k => k === '0,0' || [...this.placesFound.values()].some(p => p.site === k),
                level = k => this.levelOf(...k.split(',').map(Number)),
                fall = tk => {
                    const path = this.tunnel(tk).path;
                    return BED_FALL * path[path.length - 1].s / STEPS;
                };
            for (const [from, to, tk] of edges) {
                if (!fixed(to) && level(to) > level(from) - fall(tk)) this.levels.set(to, level(from) - fall(tk));
            }
            for (const [from, to, tk] of [...edges].reverse()) {
                if (!fixed(from) && level(from) < level(to) + fall(tk)) this.levels.set(from, level(to) + fall(tk));
            }
            return {sites:wet, finish:() => this.finishStream(spec, edges, inEdges.length, pools, gens, sinks, rng, roll, centerOf)};
        },
        
        /*  Lays stream spec's bed (see bedOf), and if it's of a liquid, its buffer and its
            springs and sinks (see layStream), once every stream's sites have their levels. */
        finishStream: function(spec, edges, ins, pools, gens, sinks, rng, roll, centerOf) {
            const along = this.bedOf(spec, edges, pools, rng),
                liquid = spec.liquid;
            if (liquid) {
                const name = spec.name,
                    rates = gens.map(() => roll(spec.generatorRate)),
                    kinds = sinks.map(() => spec.sinkKinds[floor(rng() * spec.sinkKinds.length)]),
                    drains = kinds.filter(kind => pkg.fixtures.get(kind)?.drain).length,
                    shared = drains ? ceil(rates.reduce((sum, r) => sum + r, 0) * 1.25 / drains) : 0,
                    at = key => this.water.get(centerOf(key).join());
                this.mapCells.addBuffer(name, liquid, spec.buffer);
                gens.forEach((g, i) => {
                    const e = at(g);
                    if (e) e.fixture = {subtype:'spring', own:{buffer:name, rate:rates[i]}};
                });
                sinks.forEach((s, i) => {
                    const e = at(s);
                    if (!e) return;
                    if (pkg.fixtures.get(kinds[i])?.drain) {
                        e.fixture = {subtype:kinds[i], own:{buffer:name, rate:spec.sinkRate ? roll(spec.sinkRate) : shared}};
                    } else {
                        e.hole = kinds[i];
                        e.stream = name;
                    }
                });
                this.steadyFill(spec, edges, ins, along, gens, rates, sinks);
            }
        },
        
        /*  Fills a liquid stream (spec) as it would stand running steadily, so its springs and
            sinks start out even, rather than with its bed all but dry and a flood on its way
            down from its springs, which takes hundreds of turns to get there, its pools
            swallowing it first. Flow (see Flow.js) gives a seventh of each difference in level
            a turn, and only what's over its hold, so a stream carrying so much needs to stand
            so much higher a cell up it. Each bed or pool cell, from its sinks up (along: cell
            key -> [how far it is from its sink down the stream, its tunnel's key]: see bedOf),
            stands at least its hold (its liquid's full) over its ground, and high enough over
            the cells just down the stream from it to give them, a seventh of the difference
            to each (those at least DOWN_STREAM further down: not across), its share of what
            runs past it: the springs' up its tunnel (all of them,
            past the trunk, shared among its tunnels out by the sinks each goes to:
            edges, the first ins of them in to the trunk), shared among the cells across it
            there (those as far down it, give or take half a world unit: not its pools'). A
            pool lies level, as high as the highest of its cells needs. What it lays isn't
            from the stream's buffer. So a stream carrying more than its fall can (water: a
            seventh of a liter a turn for each millimeter it falls a cell, across each cell
            of it) stands deeper. */
        steadyFill: function(spec, edges, ins, along, gens, rates, sinks) {
            const liquid = pkg.items.get(spec.liquid),
                full = liquid.spill?.full ?? 1,
                flow = liquid.flow ?? 1,
                perMm = pkg.TERRAIN_CELL_AREA * 1000,
                total = rates.reduce((s, r) => s + r, 0),
                // What runs along each tunnel (mL a turn)
                runs = new Map(),
                inFrom = new Map(edges.slice(0, ins).map(([from, to, tk]) => [from, [to, tk]])),
                outTo = new Map(edges.slice(ins).map(([from, to, tk]) => [to, [from, tk]]));
            gens.forEach((g, i) => {
                for (let at = g, e; (e = inFrom.get(at)); at = e[0]) runs.set(e[1], (runs.get(e[1]) ?? 0) + rates[i]);
            });
            for (const s of sinks) {
                for (let at = s, e; (e = outTo.get(at)); at = e[0]) runs.set(e[1], (runs.get(e[1]) ?? 0) + total / sinks.length);
            }
            // (The cells across it, by how far down it they are: not its pools', which lie
            // level, as far down it as where they're left)
            const cells = [...along].filter(([k]) => this.water.has(k)),
                across = new Map();
            for (const [k, [d]] of cells) {
                if (this.water.get(k).pool) continue;
                const band = Math.round(d * 2);
                across.set(band, (across.get(band) ?? 0) + 1);
            }
            const width = d => Math.max(1, ((across.get(Math.round(d * 2)) ?? 0) + (across.get(Math.round(d * 2) - 1) ?? 0) +
                (across.get(Math.round(d * 2) + 1) ?? 0)) / 3),
                level = new Map(); // cell key -> its level (mm)
            cells.sort((p, q) => p[1][0] - q[1][0]);
            for (const [k, [d, tk]] of cells) {
                if (level.has(k)) continue;
                const w = this.water.get(k), [x, y] = k.split(',').map(Number),
                    depth = c => (c.mix?.[spec.liquid] ?? 0) / perMm,
                    ground = w.top * 1000 / STEPS,
                    below = hex.dirs.map(([dx, dy]) => (x + dx) + ',' + (y + dy))
                        .filter(n => level.has(n) && along.get(n)[0] < d - DOWN_STREAM).map(n => level.get(n)),
                    give = (runs.get(tk) ?? total) / perMm / width(d) / flow,
                    // (No higher than its lowest bank: more than its bed can carry overflows)
                    bank = Math.min(...hex.dirs.map(([dx, dy]) => [x + dx, y + dy]).filter(([qx, qy]) => !along.has(qx + ',' + qy))
                        .map(([qx, qy]) => this.reliefAt(qx, qy) * 1000 / STEPS));
                let at = Math.max(ground + Math.max(full, depth(w)), Math.min(bank,
                    below.length ? (7 * give + below.reduce((s, v) => s + v, 0)) / below.length : -Infinity));
                // (A pool lies level, all of it as high as where it's left, or higher)
                const flat = [k];
                if (w.pool) {
                    for (let i = 0; i < flat.length; i++) {
                        const [qx, qy] = flat[i].split(',').map(Number);
                        for (const [dx, dy] of hex.dirs) {
                            const n = (qx + dx) + ',' + (qy + dy), c = this.water.get(n);
                            if (c?.pool && !flat.includes(n)) {
                                flat.push(n);
                                // (Not a cell of its bank's steps above it: see bedOf)
                                if (depth(c) > full) at = Math.max(at, c.top * 1000 / STEPS + depth(c));
                            }
                        }
                    }
                }
                for (const n of flat) {
                    const c = this.water.get(n), mm = at - c.top * 1000 / STEPS;
                    level.set(n, at);
                    if (mm > depth(c)) c.mix = {...c.mix ?? {}, [spec.liquid]:mm * perMm};
                }
            }
        },
        
        /*  Carves stream spec's bed along edges ([from, to, the tunnel's key], each
            downstream: see layStream), with its pools (site key -> the keys of its cells),
            into this.water: cell key -> {top (steps), mix (what's put on it: a surface
            mix's id, or {part:mL}: a liquid's bed has as much of it as lies on level ground,
            its pools are full), still, pool (whether it's a pool's)}. Along each tunnel its line runs from the level of
            the site it leaves to that of the one it comes to (see levelOf: falling, see
            layStream); a bed cell is a carve (a step or two, the tunnel's) below the line at
            the lowest point whose channel reaches it (with bankSteps, only bankSteps cells
            in from the bed's edge or more: nearer, so much less, at least a step, so its
            banks step down to it), and the ground round it, its banks
            (within a world unit) and out VALLEY past them, is drawn to the line (see
            this.valley, reliefAt), so it lies in a valley, its banks a carve above it,
            wherever the ground round it would be. A pool lies a carve below the line where it
            leaves the pool, its floor poolDepth below that (less toward its edge, see
            poolDepth), the ground round it at the line. Returns how far down the stream each
            of its cells is (see steadyFill). */
        bedOf: function(spec, edges, pools, rng) {
            const {tunnelWidthMax} = this.attrs,
                carve = new Map(edges.map(([, , tk]) => [tk, spec.carve[0] + floor(rng() * (spec.carve[1] - spec.carve[0] + 1))])),
                lineAt = k => this.levelOf(...k.split(',').map(Number)) * STEPS,
                poolAt = new Map(), // cell key -> its pool's site key
                poolLevel = new Map(), // pool site key -> its level (steps)
                beds = new Map(),   // cell key -> the least level it's carved to
                down = new Map(),   // site key -> the bed's level where it comes to it
                along = new Map(),  // cell key -> [how far down the stream it is from its sink, its tunnel's key]
                toEnd = new Map(),  // site key -> how far it is from its sink, down the stream
                // (Each cell near it: how far past its bed, and its line there)
                near = (k, d, line) => {
                    const v = this.valley.get(k);
                    if (!v || d < v[1] || (d === v[1] && line < v[0])) this.valley.set(k, [line, d]);
                };
            for (const [site, cells] of pools) for (const k of cells) poolAt.set(k, site);
            // (How far each site is from its sink, down the stream: from the sinks up)
            for (const [from, to, tk] of [...edges].reverse()) {
                const path = this.tunnel(tk).path;
                toEnd.set(from, Math.min(toEnd.get(from) ?? Infinity, (toEnd.get(to) ?? 0) + path[path.length - 1].s));
            }
            for (const [from, to, tk] of edges) {
                const path = this.tunnel(tk).path,
                    length = path[path.length - 1].s,
                    forward = tk.split('|')[0] === from,
                    [a, b] = [lineAt(from), lineAt(to)],
                    c = carve.get(tk);
                // (Never rising, though tunnels' carves differ)
                let bed = down.get(from) ?? Infinity;
                for (const p of (forward ? path : [...path].reverse())) {
                    const line = a + (b - a) * (forward ? p.s : length - p.s) / max(length, 1e-9),
                        r = max(MIN_REACH, Math.min(p.reach, tunnelWidthMax / 2) * spec.width / 100),
                        at = hex.cellAtWorld(p.x, p.y);
                    bed = Math.min(bed, floor(line) - c);
                    const left = (toEnd.get(to) ?? 0) + length - (forward ? p.s : length - p.s);
                    for (const q of hex.disk(at.x, at.y, ceil(r + VALLEY) + 1)) {
                        const [cx, cy] = hex.center(q.x, q.y),
                            d = hypot(cx - p.x, cy - p.y),
                            k = q.x + ',' + q.y;
                        if (d > r + VALLEY) continue;
                        near(k, max(0, d - r), line);
                        if (d <= r) {
                            beds.set(k, Math.min(beds.get(k) ?? Infinity, bed));
                            if (!(along.get(k)?.[0] <= left)) along.set(k, [left, tk]);
                            const site = poolAt.get(k);
                            if (site !== undefined) poolLevel.set(site, Math.min(poolLevel.get(site) ?? Infinity, bed));
                        }
                    }
                }
                down.set(to, Math.min(down.get(to) ?? Infinity, bed));
            }
            // (Its banks stepping down to it: how many cells in from the edge of its bed and
            // pools each of their cells is, and how much of its carve it's cut: all of it
            // bankSteps cells in or more, less nearer, at least a step)
            const inFrom = new Map(), queue = [],
                inBed = k => beds.has(k) || poolLevel.has(poolAt.get(k)),
                cutOf = (k, c) => max(1, Math.round(c * Math.min(1, (inFrom.get(k) ?? spec.bankSteps) / spec.bankSteps)));
            if (spec.bankSteps > 1) {
                for (const k of new Set([...beds.keys(), ...poolAt.keys()])) {
                    if (!inBed(k)) continue;
                    const [x, y] = k.split(',').map(Number);
                    if (hex.dirs.some(([dx, dy]) => !inBed((x + dx) + ',' + (y + dy)))) {
                        inFrom.set(k, 1);
                        queue.push(k);
                    }
                }
                for (let i = 0; i < queue.length; i++) {
                    const [x, y] = queue[i].split(',').map(Number), n = inFrom.get(queue[i]) + 1;
                    for (const [dx, dy] of hex.dirs) {
                        const q = (x + dx) + ',' + (y + dy);
                        if (inBed(q) && !inFrom.has(q)) {
                            inFrom.set(q, n);
                            queue.push(q);
                        }
                    }
                }
                for (const [k, top] of beds) {
                    const c = carve.get(along.get(k)?.[1]) ?? spec.carve[1];
                    beds.set(k, top + c - cutOf(k, c));
                }
            }
            const steps = Math.max(1, Math.round(spec.poolDepth * STEPS / 1000)),
                liquid = spec.liquid,
                // (A liquid's bed wet from the start, as much as lies on level ground: see
                // Flow.holdToward)
                wet = liquid ? {[liquid]:(pkg.items.get(liquid).spill?.full ?? 1) * pkg.TERRAIN_CELL_AREA * 1000} : null;
            for (const [k, top] of beds) {
                if (!poolAt.has(k)) this.water.set(k, {top, mix:liquid ? wet : spec.surface, still:!liquid, stream:liquid ? spec.name : null});
            }
            for (const [k, site] of poolAt) {
                const level = poolLevel.get(site);
                if (level === undefined) continue;
                // (Its ground, and round it, at its banks')
                const [x, y] = k.split(',').map(Number),
                    // (Shallower toward its edge: see poolDepth; with bankSteps, its banks
                    // stepping down to it, its carve and depth together, to all of them
                    // bankSteps and POOL_GRADE cells in, those near its edge above its level,
                    // dry)
                    c = spec.carve[1],
                    depth = spec.bankSteps > 1 ?
                        max(1, Math.round((c + steps) * Math.min(1, (inFrom.get(k) ?? 1) / (spec.bankSteps + POOL_GRADE)))) - c :
                        this.poolDepth(x, y, steps, (qx, qy) => poolAt.get(qx + ',' + qy) === site),
                    full = liquid ? max(0, depth) * 1000 / STEPS * pkg.TERRAIN_CELL_AREA * 1000 : 0;
                for (const q of hex.disk(x, y, 1)) this.valley.set(q.x + ',' + q.y, [level + spec.carve[1], 0]);
                this.water.set(k, liquid ?
                    {top:level - depth, mix:full > 0 ? {[liquid]:full} : wet, still:false, pool:true, stream:spec.name} :
                    {top:level, mix:spec.poolSurface ?? spec.surface, still:true});
            }
            // (A pool's cells the stream doesn't run over as far down it as where it leaves
            // the pool)
            for (const [site] of pools) {
                const runs = [...poolAt].filter(([k, s]) => s === site && along.has(k)).map(([k]) => along.get(k)),
                    out = runs.reduce((m, a) => !m || a[0] < m[0] ? a : m, null);
                if (!out) continue;
                for (const [k, s] of poolAt) if (s === site && !along.has(k)) along.set(k, out);
            }
            return along;
        },
        
        // Whether the tunnel with key tk has a stream along it (see layStream).
        isWetTunnel: function(tk) {return !!this.network?.wetEdges.has(tk);},
        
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
                    !this.isWetTunnel(tk)) {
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
        // bj): {caverns, tunnels, doorWalls, doors}, the keys of their cells (and the
        // tunnels' spines), of the walls of the doorways there (see doorway), and its doors
        // (door cell key -> doorway). Sites more than siteReach apart on the lattice are too
        // far for theirs to.
        near: function(bi, bj) {
            const c = this.blocks.center(bi, bj),
                center = this.siteOf(c.x, c.y),
                {tunnelKeys, caverns, tunnels} = this.around(...center),
                doorways = [...tunnelKeys].flatMap(tk => tk.split('|').map(end => this.doorway(tk, end))).filter(Boolean);
            return {
                caverns,
                tunnels,
                doorWalls:new Set(doorways.flatMap(d => [...d.walls])),
                doors:new Map(doorways.map(d => [d.door, d]))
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
        // rubble, water}. Open cells are in a cavern or a tunnel, but not a doorway's wall;
        // clear ones (the tunnels' spines, and the start cell and its neighbors) are kept
        // free of stalagmites and holes; rubble is where a tunnel without a stream has
        // collapsed, outside the caverns; water is a stream's bed or pool there (see bedOf),
        // or null.
        cellOf: function(x, y, near) {
            const k = x + ',' + y,
                cavern = near.caverns.some(keys => keys.has(k)),
                open = cavern || near.tunnels.some(t => t.cells.has(k)),
                start = hexDist({x, y}, {x:0, y:0}) <= 1,
                // (By the start too, if a stream has to run through it: see layStream)
                water = open ? this.water.get(k) ?? null : null;
            return {
                open:open && !near.doorWalls.has(k),
                cavern,
                rubble:!cavern && !water && near.tunnels.some(t => t.plug?.has(k) && !this.isWetTunnel(t.tk)),
                clear:start || near.tunnels.some(t => t.spine.has(k)),
                water
            };
        },
        
        // Whether cell (x, y) can have a stalagmite or hole: it's in a cavern,
        // not kept clear, and dry, and not a stream's bank (see isBank).
        isCavernFloor: function(x, y, near) {
            const c = this.cellOf(x, y, near);
            return c.cavern && !c.clear && !c.water && !this.isBank(x, y);
        },
        
        // Whether cell (x, y) is a stream's bank (within a world unit of its bed: see
        // bedOf), where no hole or patch is, so the stream stays in its bed.
        isBank: function(x, y) {return (this.valley.get(x + ',' + y)?.[1] ?? Infinity) <= 1;},
        
        // What the seed puts on cavern floor cell (x, y) by itself: {fixture:subtype} (a
        // stalagmite), {holes:[cell keys], subtype} (a clump of holes starting
        // there: it and 0 to 2 of its neighbors), or null.
        featureOf: function(x, y) {
            const a = this.attrs,
                rng = this.game.rngFor('cave-feature', x + ',' + y),
                roll = rng() * 1000;
            let retval = null;
            if (roll < a.stalagmiteFrequency) {
                retval = {fixture:a.stalagmiteFixture};
            } else if (roll < a.stalagmiteFrequency + a.holeFrequency) {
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
        patchSurfaceAt: function(x, y) {return this.patchAt(x, y)?.subtype;},
        
        // The patch cell (x, y) is in (the nearest: see surfacePatchAt), {subtype, radius, x,
        // y (where it starts)}, or null.
        patchAt: function(x, y) {
            let best = null, bestD = Infinity;
            for (const c of hex.disk(x, y, Math.max(this.attrs.surfaceSizeMin, this.attrs.surfaceSizeMax))) {
                const patch = this.surfacePatchAt(c.x, c.y),
                    d = hexDist(c, {x, y});
                if (patch && d <= patch.radius && d < bestD) {
                    best = {...patch, x:c.x, y:c.y};
                    bestD = d;
                }
            }
            return best;
        },
        
        // How deep (steps) a patch of surface subtype's liquid is, if it has at least
        // BASIN_LIQUID mm (a pool, of anything; not mud's water), else 0 (see basinTop).
        poolSteps: subtype => {
            const mix = pkg.surfaceMix(subtype) ?? {},
                ml = Object.entries(mix).reduce((n, [part, has]) =>
                    n + (pkg.items.get(part)?.fluid && !pkg.items.get(part).loose ? has : 0), 0),
                mm = ml / (pkg.TERRAIN_CELL_AREA * 1000);
            return mm >= BASIN_LIQUID ? Math.max(1, Math.round(mm * STEPS / 1000)) : 0;
        },
        
        /*  How deep (steps) cell (x, y) of a pool full steps deep is (inPool(x, y) saying
            which cells are in it): full, less toward its edge, by how near the nearest cell
            out of it is, full * (cells away / POOL_GRADE), give or take half a step (by
            the seed), and at least a step. So its floor slopes down from its rim, and it's
            shallower (paler) round its edge. */
        poolDepth: function(x, y, full, inPool) {
            let edge = POOL_GRADE;
            for (const c of hex.disk(x, y, POOL_GRADE - 1)) {
                const d = hexDist(c, {x, y});
                if (d < edge && !inPool(c.x, c.y)) edge = d;
            }
            const jitter = this.game.rngFor('cave-pool', x + ',' + y)() - 0.5;
            return clamp(Math.round(full * edge / POOL_GRADE + jitter), 1, full);
        },
        
        // How deep (steps) cell (x, y) of patch's pool is (see poolDepth: by how near the
        // edge of the patches of pools there it is), or 0 if the patch isn't a pool.
        patchPoolDepth: function(x, y, patch) {
            const full = this.poolSteps(patch.subtype);
            return full ? this.poolDepth(x, y, full, (qx, qy) => {
                const q = this.patchAt(qx, qy);
                return !!q && !!this.poolSteps(q.subtype) && !this.water.has(qx + ',' + qy) && !this.isBank(qx, qy);
            }) : 0;
        },
        
        // How high (steps) the floor of a patch's basin is, if it's a pool (see poolSteps),
        // else null: as far below its liquid's level as it's deep at the most, so its
        // liquid stays (see Flow.js; each cell's floor as much higher as it's shallower,
        // see patchPoolDepth). Its level is the lowest ground the relief makes in it or round it (see
        // reliefAt), or a stream's bed there (see bedOf), or in or round any pool patch
        // touching it (and any touching that...), so pools that run together lie at one
        // level, and none runs out into a stream. Worked out once each.
        basinTop: function(patch) {
            const steps = this.poolSteps(patch.subtype);
            if (!steps) return null;
            const k = patch.x + ',' + patch.y;
            let level = this.basins.get(k);
            if (level === undefined) {
                // (The pool patches that touch, from this one out)
                const reach = 2 * Math.max(this.attrs.surfaceSizeMin, this.attrs.surfaceSizeMax) + 2,
                    group = new Map([[k, patch]]),
                    queue = [patch];
                while (queue.length) {
                    const p = queue.shift();
                    for (const c of hex.disk(p.x, p.y, reach)) {
                        const ck = c.x + ',' + c.y, q = group.has(ck) ? null : this.surfacePatchAt(c.x, c.y);
                        if (q && this.poolSteps(q.subtype) && hexDist(c, p) <= p.radius + q.radius + 2) {
                            const qp = {...q, x:c.x, y:c.y};
                            group.set(ck, qp);
                            queue.push(qp);
                        }
                    }
                }
                level = Infinity;
                for (const p of group.values()) {
                    for (const c of hex.disk(p.x, p.y, p.radius + 1)) {
                        // (A stream's bed's as low as it's carved: see bedOf)
                        level = Math.min(level, this.reliefAt(c.x, c.y), this.water.get(c.x + ',' + c.y)?.top ?? Infinity);
                    }
                }
                for (const gk of group.keys()) this.basins.set(gk, level);
            }
            return level - steps;
        },
        
        // The stalagmite (a fixture's subtype) the seed puts on cell (x, y), or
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
        // {hole} (the surface a clump's hole is, or a stream's sink), {water} (a stream's bed
        // or pool: see bedOf), {surface} (the surface mix put on open ground: a patch's), or
        // null for plain ground.
        tileOf: function(x, y, near) {
            const a = this.attrs,
                c = this.cellOf(x, y, near);
            let retval = null;
            if (!c.open) {
                retval = {wall:a.rockSolid};
            } else if (c.water) {
                retval = c.water.hole ? {hole:c.water.hole, stream:c.water.stream ?? null} : {water:c.water};
            } else if (c.rubble) {
                retval = {wall:a.rubbleSolid};
            } else if (!this.isBank(x, y)) {
                if (c.cavern && !c.clear) {
                    // A hole from a clump starting there or next to it, unless it has its own
                    // stalagmite (a fixture, on its floor: see makeBlock).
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
                    const patch = this.patchAt(x, y);
                    if (patch) retval = {surface:patch.subtype, patch};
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
            levelSpots), rising to its height over RELIEF_FADE cells more (see siteRelief).
            Near a stream, drawn to its line, all the way at its bed and its banks (within a
            world unit of it), less and less out to VALLEY past them (see bedOf). */
        reliefAt: function(x, y) {
            const a = this.attrs,
                valley = this.valley.get(x + ',' + y),
                base = a.reliefHeight > 0 || a.reliefRoughness > 0 ? this.siteRelief(x, y) : 0;
            if (!valley) return Math.round(base);
            // (Drawn to a stream's line near it, all the way within a world unit of its bed:
            // see bedOf)
            const t = clamp(1 - (valley[1] - 1) / VALLEY, 0, 1), w = t * t * (3 - 2 * t);
            return Math.round(base * (1 - w) + valley[0] * w);
        },
        
        // How high open ground is made on cell (x, y) by the sites' levels (see reliefAt), in
        // steps, unrounded.
        siteRelief: function(x, y) {
            const a = this.attrs;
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
            return (level + rough) * t * t * (3 - 2 * t) * STEPS;
        },
        
        // Makes block (bi, bj)'s cells, once: their terrain (tileOf; rock round a bridge,
        // but where a tunnel's path runs, and open where its way in is: see placeBridge), and
        // fixtures on the open ones (a doorway's door, a stalagmite:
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
                    near = this.near(bi, bj),
                    basins = new Map(), // "x,y" -> [the patch whose basin it's in, how much shallower it is there] (see basinTop)
                    beds = new Map();   // "x,y" -> how high a stream's bed or pool is there (see bedOf)
                for (const {x, y} of this.blocks.cells(bi, bj)) {
                    const k = x + ',' + y,
                        w = this.water.get(k);
                    // (A stream's bed under a piece there already, your core at the start)
                    if (w && !w.hole && cells.pieceAt(x, y) && !cells.hasTerrain(x, y)) {
                        cells.setSurface(x, y, w.mix ?? {}, {still:w.still, bed:true, stream:w.stream ?? null});
                        beds.set(k, w.top);
                    }
                    if (!cells.hasTerrain(x, y) && !cells.hasFixture(x, y) && !cells.pieceAt(x, y)) {
                        const sealed = this.sealed.has(k) && !near.tunnels.some(t => t.spine.has(k)),
                            terrain = sealed ? {wall:this.attrs.rockSolid} : this.forced.has(k) ? null :
                                this.tileOf(x, y, near);
                        if (terrain?.wall) {
                            cells.setWall(x, y, terrain.wall);
                        } else if (terrain?.hole) {
                            cells.setHole(x, y, terrain.hole, terrain.stream ?? null);
                        } else if (terrain?.water) {
                            const w = terrain.water;
                            cells.setSurface(x, y, w.mix ?? {}, {still:w.still, bed:true, stream:w.stream ?? null});
                            beds.set(k, w.top);
                        } else if (terrain?.surface) {
                            // (A pool's in a basin, and flows: see basinTop; as much of it on
                            // a cell as it's deep there, see patchPoolDepth. The rest stays:
                            // mud's water)
                            const pool = !!terrain.patch && this.basinTop(terrain.patch) !== null,
                                full = pool ? this.poolSteps(terrain.patch.subtype) : 0,
                                depth = pool ? this.patchPoolDepth(x, y, terrain.patch) : 0,
                                mix = depth < full ? Object.fromEntries(Object.entries(pkg.surfaceMix(terrain.surface))
                                    .map(([part, ml]) => [part, ml * depth / full])) : terrain.surface;
                            cells.setSurface(x, y, mix, {still:!pool});
                            if (pool) basins.set(k, [terrain.patch, full - depth]);
                        }
                        const door = sealed ? null : near.doors.get(k),
                            formation = sealed || this.forced.has(k) ? null : this.formationOf(x, y, near),
                            // (A stream's spring or drain: see layStream)
                            works = terrain?.water?.fixture;
                        if (works && cells.isOpen(x, y)) {
                            cells.setFixture(x, y, works.subtype, game.rngFor('rolls', k), FIXTURE_FEATURE, works.own);
                        } else if (door) {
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
                if (this.attrs.reliefHeight > 0 || this.attrs.reliefRoughness > 0 || basins.size || this.valley.size) {
                    for (const {x, y} of this.blocks.cells(bi, bj)) {
                        const k = x + ',' + y,
                            basin = basins.get(k),
                            top = cells.isWall(x, y) || cells.isHole(x, y) ? 0 :
                                beds.has(k) ? beds.get(k) : basin ? this.basinTop(basin[0]) + basin[1] : this.reliefAt(x, y);
                        if (top) cells.raise(x, y, top);
                    }
                }
            }
        }
    });
    pkg.TileGenerator.register('caverns', pkg.CavernsTileGenerator);
})(hc);
