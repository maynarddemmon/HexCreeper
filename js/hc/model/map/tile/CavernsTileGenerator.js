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
    
    Lakes (with a maxSize; lakeChance): caverns whose floor is a liquid but for the ways
    through them, and islands (see CavernsLakes.js).
    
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
    
    Shelves (with a maxSize; bowlDepth): each cavern a bowl, down in shelves to its middle, the
    ways through it causeways across them (see CavernsShelves.js).
    
    Perches (with a maxSize; perchMax): high ledges and tables of rock in the caverns (see
    CavernsPerches.js).
    
    Winds (with a maxSize; windLanes, updraftRows): lanes of steady wind, and updrafts over
    chasms (see CavernsWinds.js).
    
    Bridges over streams and chasms (a fixture kind that's a ramp: see FixtureKinds.js, ramp;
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
            FIXTURE_HEAL, FIXTURE_HARM, FIXTURE_FEATURE, fixtureOptions,
            TERRAIN_BOTTOM, TERRAIN_CEILING, TERRAIN_STEPS_PER_METER:STEPS, Parts,
            cavernsKit:{CELL_AREA, DEADLY_APART, isLiquid, JITTER, JUNCTION_JITTER, WOBBLE_MAX, MIN_REACH, MAX_STEP, approach, meander, sweep}
        } = pkg,
        {cellOf} = pkg.hex,
        
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        
        {sqrt, sin, cos, atan2, hypot, ceil, floor, max, PI} = Math,
        
        // Bridges (see layBridges): how much further than across it walking round on dry
        // ground must be, at the least, steps; how far a walk round is looked for; how far
        // apart two are, at the least, cells; how steep a row can be, steps a cell
        BRIDGE_GAIN = 6,
        BRIDGE_WALK = 60,
        BRIDGE_APART = 6,
        BRIDGE_STEEP = 5,
        // ...and those that join up what a deadly stream cuts off (see joinParts): how many cells
        // across one can be, how many cells the least part joined has
        JOIN_SPAN = 14,
        JOIN_LEAST = 8,
        LOW_COST = 4,            // ...how many cells longer one can be to keep a bank it rests on dry
        JOIN_CLEAR = 1.5,        // how far clear of what's under them any of a map's with one are, steps
        PLACE_APART = 2,         // the least distance between two places in a cavern, less 1 (see placeIn)
        BLOCK_RADIUS = 4,        // the blocks cells are made in (see makeChunks)
        MIN_GAP = 4,             // the least rock between two caverns, before tunnels (without crowding)
        DEAD_END_SCHEMAS = () => ['random', 'adaptive'].map(value => ({value, label:value})),
        // How a dead-end tunnel ends (see deadEndShape), and the farthest its shape reaches
        // from where it ends (world units).
        DEAD_END_KINDS = () => ['simple', 'lasso', 'fork', 'knot'].map(value => ({value, label:value})),
        DEAD_END_REACH = 16,
        // A level bridge's place (see placeBridge): how far down its tunnel its face is from
        // its cavern's edge, in rows (at least, and at most, but for moving it to fit), and
        // how many rows of the tunnel run straight back from its face, as wide as its opening
        BRIDGE_DEPTH_MIN = 3,
        BRIDGE_DEPTH_MAX = 6,
        BRIDGE_ROWS = 2,
        // ...and how far round from straight behind the cavern it may be, to fit (radians),
        // and how much farther down its tunnel than BRIDGE_DEPTH_MAX
        BRIDGE_TURNS = [0, 0.45, -0.45, 0.9, -0.9, 1.3, -1.3],
        // How far a meandering bridge tunnel runs on straight out of its first rows (world
        // units), and how far on its swing grows to its full (see placeBridge)
        BRIDGE_LEAD = 2 * sqrt(3) / 2,
        BRIDGE_RAMP = 6,
        BRIDGE_DEPTH_MORE = 8,
        ROW = sqrt(3) / 2;       // how far apart rows of cells are (world units)
    
    pkg.CavernsTileGenerator = new JS.Class('CavernsTileGenerator', pkg.TileGenerator, {
        // (Its layout, its streams, its lakes, its cells, and the layouts at its places: see each file)
        include:[pkg.CavernsLayout, pkg.CavernsStreams, pkg.CavernsLakes, pkg.CavernsShelves, pkg.CavernsPerches, pkg.CavernsWinds, pkg.CavernsCells, pkg.CavernsLayouts],
        
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            // The values a place's when can use (see above).
            PLACE_VALUES:['size', 'caverns'],
            
            /*  Its places (see above), made usable: {name:{cavern, when (null for the
                start's), surfaces (null: plain ground's)}, a level bridge's or a layout's depth
                and tangle, and a layout's layout ({id:weight}, those of layouts, {id:layout},
                it can put: see CavernsLayouts.js; with a "legend", those layouts
                dressed: see LayoutKit.dress), within, turn and mirror (null: as the
                layout says, else at random)}; any that aren't are left out, with a warning
                saying where. */
            parsePlaces: function(places, where, layouts = {}) {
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
                    } else if (spec.depth !== undefined && !(Array.isArray(spec.depth) && spec.depth.length === 2 &&
                        spec.depth.every(n => Number.isInteger(n) && n >= 1) && spec.depth[0] <= spec.depth[1])) {
                        why = 'depth must be [least, most], whole numbers of rows, 1 or more';
                    } else if (spec.tangle !== undefined && !(Number.isFinite(spec.tangle) && spec.tangle >= 0 && spec.tangle <= 4)) {
                        why = 'tangle must be a number from 0 to 4';
                    } else if (spec.layout !== undefined && typeof spec.layout !== 'string' && !(pkg.isObj(spec.layout) &&
                        Object.keys(spec.layout).length && Object.values(spec.layout).every(w => Number.isFinite(w) && w > 0))) {
                        why = 'layout must be a layout\'s id, or {id:weight} (each above 0)';
                    } else if (spec.within !== undefined && (typeof spec.within !== 'boolean' || spec.layout === undefined)) {
                        why = 'within must be true or false, with a layout';
                    } else if (spec.turn !== undefined && (!(Number.isInteger(spec.turn) && spec.turn >= 0 && spec.turn <= 5) ||
                        spec.layout === undefined)) {
                        why = 'turn must be a whole number from 0 to 5, with a layout';
                    } else if (spec.mirror !== undefined && (typeof spec.mirror !== 'boolean' || spec.layout === undefined)) {
                        why = 'mirror must be true or false, with a layout';
                    } else if (spec.legend !== undefined && (!pkg.isObj(spec.legend) || spec.layout === undefined)) {
                        why = 'legend must be {character:entry}, with a layout';
                    } else if (spec.cavern === 'next') {
                        try {
                            pkg.expr.compile(spec.when, this.PLACE_VALUES, []);
                        } catch (err) {
                            why = 'when: ' + err.message;
                        }
                    }
                    // (Its layouts: those it can have, each one there is, apart with an
                    // entrance: see CavernsLayouts.js)
                    let weights = null;
                    if (!why && spec.layout !== undefined) {
                        weights = {};
                        for (const [id, w] of Object.entries(typeof spec.layout === 'string' ? {[spec.layout]:1} : spec.layout)) {
                            // (Its own look, if it gives one: kept as a layout of its own, among
                            // the map's: see LayoutKit.dress)
                            const own = spec.legend && layouts[id] ? id + '@' + name : id,
                                layout = own === id ? layouts[id] : layouts[own] = pkg.layoutKit.dress(layouts[id], spec.legend, where + ' place ' + name);
                            if (!layout) {
                                delete layouts[own];
                                console.warn(where, 'place', name, 'layout', id, 'left out: there\'s no such layout');
                            } else if (!spec.within && !pkg.layoutKit.footprint(layout).some(([, , e]) => e.entrance)) {
                                console.warn(where, 'place', name, 'layout', id, 'left out: apart, it needs an entrance');
                            } else {
                                weights[own] = w;
                            }
                        }
                        if (!Object.keys(weights).length) why = 'it has no layout it can put';
                    }
                    if (why) {
                        console.warn(where, 'place', name, 'left out:', why);
                    } else {
                        out[name] = {cavern:spec.cavern, when:spec.cavern === 'next' ? spec.when : null,
                            surfaces:spec.surfaces ? [...spec.surfaces] : null,
                            // (A level bridge's, or a layout's apart: how far out it is, and how
                            // much its tunnel winds; see placeBridge)
                            ...spec.depth ? {depth:[...spec.depth]} : {}, ...spec.tangle !== undefined ? {tangle:spec.tangle} : {},
                            // (A layout's: see CavernsLayouts.js)
                            ...weights ? {layout:weights, within:!!spec.within, turn:spec.turn ?? null, mirror:spec.mirror ?? null} : {}};
                    }
                }
                return out;
            },
            
            /*  The layouts its places may put (see CavernsLayouts.js): its file's tile
                generator's "layouts" ({id:layout}: see LayoutKit.parseLayout, placed) made
                usable, over files, those from their own files its places have (made usable:
                see Maps.loadLayout), {id:layout}. One that can't be is left out, with a
                warning saying where. */
            parseLayouts: function(layouts, where, files = {}) {
                const out = {...files};
                if (layouts === undefined) return out;
                if (!pkg.isObj(layouts)) {
                    console.warn(where, 'layouts must be {id:layout}: left out');
                    return out;
                }
                for (const [id, l] of Object.entries(layouts)) {
                    const layout = pkg.layoutKit.parseLayout(l, where + ' layout ' + id, true);
                    if (layout) out[id] = layout;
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
                
                // Lakes, with a maxSize (see CavernsLakes.js): % of the caverns with one, of
                // what (a surface mix that's a pool), how far below the ground round it (m), %
                // of its cells beside the paths through it kept as floor (0: a cell wide), and
                // % of the rest that's islands.
                num('lakeChance', 0, 0, 100),
                choice('lakeMix', 'pool', pkg.surfaceMixOptions()),
                choice('lakeHole', '', () => [{value:'', label:'none'}, ...optionsOf(pkg.surfaces)()]), // ...or the hole it is in place of that
                num('lakeDrop', 0.3, 0, 5, 0.1),
                num('lakeShore', 50, 0, 100),
                num('lakeIslands', 15, 0, 100),
                
                // Its frame, in meters: its bottom and its ceiling (see GameMap.frame)
                num('bottom', TERRAIN_BOTTOM, -1000, -0.1, 0.1),
                num('ceiling', TERRAIN_CEILING, 0.1, 10000, 0.1),
                // Relief (see reliefAt): the most a site's level is above or below the
                // start's, and how much open ground undulates on that, in meters (0: flat)
                num('reliefHeight', 0, 0, 10, 0.1),
                num('reliefRoughness', 0, 0, 2, 0.1),
                // Shelves (see CavernsShelves.js), with a maxSize: how far down, at the most, a
                // cavern's middle is from its rim, and how high each shelf is, in meters (0:
                // none)
                num('bowlDepth', 0, 0, 12, 0.1),
                num('shelfMin', 2, 0.5, 6, 0.1),
                num('shelfMax', 3.5, 0.5, 6, 0.1),
                // Perches (see CavernsPerches.js), with a maxSize: how high they stand over the
                // floor, in meters (0 for perchMax: none), and the % of the cells by a cavern's
                // walls that ledges are, and of those further out that tables are
                num('perchMin', 3, 0, 10, 0.1),
                num('perchMax', 0, 0, 10, 0.1),
                num('ledgeShare', 35, 0, 100),
                num('tableShare', 12, 0, 100),
                // Winds (see CavernsWinds.js), with a maxSize: how many lanes of steady wind
                // there are, how long and wide each is at the most, in cells, and the kind of
                // fixture; how many rows of updrafts over holes, how many cells across one can
                // be, and which kinds, by weight
                num('windLanes', 0, 0, 80),
                num('windLength', 10, 3, 30),
                num('windWidth', 2, 1, 5),
                choice('windFixture', 'steady_wind', fixtureOptions(FIXTURE_FEATURE)),
                num('updraftRows', 0, 0, 80),
                num('updraftSpan', 3, 1, 8),
                table('updraftTable', {updraft:1}, fixtureOptions(FIXTURE_FEATURE))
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
            this.madeCells = new Set();  // and the keys of their cells asked of so far (see isMade)
            this.basins = new Map();         // "x,y" -> its patch's pool's level (see basinTop)
            this.surfacePatches = new Map(); // "x,y" -> the patch the seed starts there, or null (see surfacePatchAt)
            this.placesFound = new Map(); // place name -> {x, y, site} (and from and dir, a bridge's: see findPlaces)
            this.forced = new Set();      // keys of the cells kept open, a way in to a bridge (see placeBridge)
            this.bridgeRows = new Set();  // keys of its level bridges' own cells, as they're put: nothing's dug through them
            this.sealed = new Set();      // keys of the cells kept rock, round a bridge (see placeBridge)
            this.pendingBridges = new Map(); // place name -> [i, j], a bridge's, till it's put there (see placePending)
            this.pendingLayouts = new Map(); // place name -> [[i, j]], a layout's, the sites it may go to, likewise
            this.placedLayouts = new Map();  // place name -> {id, x, y, turn, mirror, site}, its layout's (see CavernsLayouts.js)
            this.laid = new Map();           // "x,y" -> {e (its entry), name (its place)}, the cells they lay (see layLaid)
            this.layoutCells = new Map();    // place name -> its layout's cells, [[x, y, entry]] (see layLaid)
            this.woken = new Set();          // the names of the places whose layouts' enemies have spawned (see wakeLayouts)
            this.lateSpots = new Map();      // place name -> [i, j], a spot's, till a deadly stream's laid (see findPlaces)
            this.unleveled = new Set();      // the names of those, put there after: their sites keep their levels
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
            this.shelving = false;        // whether it has shelves, and they can be worked out now (see CavernsShelves.shelfAt)
            this.shelves = null;          // ...cell key -> how high it is (steps), once they are
            this.perching = false;        // whether it has perches, and they can be worked out now (see CavernsPerches.perchAt)
            this.perches = null;          // ...cell key -> how much higher it is (steps), once they are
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
                this.placeLeft();
            } else {
                this.findPlaces(0, 0);
            }
            this.placePending();
            if (n) {
                this.layStreams();
                for (const [name, [i, j]] of this.lateSpots) {
                    this.unleveled.add(name);
                    this.found(name, i, j, this.placeIn(i, j, this.places[name].surfaces, true));
                }
                this.lateSpots.clear();
                // (The layouts, now the streams are laid: see placePending)
                this.placePending(true);
                this.shelving = this.attrs.bowlDepth > 0;
                this.layLakes();
                this.perching = this.attrs.perchMax > 0;
                this.makeAll();
                this.layBridges();
                this.layWinds();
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
            (the gap running further another way through its middle), from a bank (open ground
            that isn't a gap, with no fixture on it) to a bank, each cell's deck from the height
            of the bank behind it toward the one ahead (see FixtureKinds.js, ramp: the row's
            ends at its banks' heights, so it rests on both, and its middle between, a ramp's
            facing its lower end), no lower than the water under it, and no steeper than
            BRIDGE_STEEP steps a cell; where walking round on dry ground (banks) is furthest, at
            least BRIDGE_GAIN steps further than across (looked for BRIDGE_WALK steps out), or
            not found at all; no two within BRIDGE_APART cells of each other.
            Before those, where a stream's deadly to go into (lava: see CavernsCells.isDeadly;
            Maynard, 12-22), as many as it takes to join up what it, and the holes, cut
            off (see joinParts), as far across as JOIN_SPAN. */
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
                liquidMm = t => Parts.total(t?.mix, isLiquid) / PER_MM,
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
                // The bridge from bank (ax, ay) the way d straight across a gap of up to most
                // cells to a bank, {row, d, edges, x, y (that bank)}, or null if there can't
                // be one. Over what's deadly it's raised clear of it where it's higher than its
                // banks, where otherwise there'd be none; and to join parts (joining), it may
                // start or end at another's deck
                deadly = this.hasDeadlyStream() || this.hasDeadlyLakes(),
                decks = new Map(), // the decks laid to join parts: cell key -> how high its middle is
                spanFrom = (ax, ay, d, most, joining = false) => {
                    const [dx, dy] = hex.dirs[d], row = [];
                    let x = ax + dx, y = ay + dy;
                    while (row.length < most && gap(x, y) && free(x, y)) {
                        row.push([x, y]);
                        x += dx;
                        y += dy;
                    }
                    const deck = joining ? decks.get(x + ',' + y) : undefined;
                    if (!row.length || deck === undefined && !bank(x, y)) return null;
                    const ha = decks.get(ax + ',' + ay) ?? top(ax, ay), hb = deck ?? top(x, y), n = row.length;
                    if (Math.abs(hb - ha) > BRIDGE_STEEP * (n + 1)) return null;
                    // (Its decks' edges' heights, from a's to b's, none under the water there)
                    let edges = Array.from({length:n + 1}, (_, i) => Math.round(ha + (hb - ha) * i / n));
                    // (Clear of what's deadly by JOIN_CLEAR: it may rise a little as it runs)
                    const waters = row.map(([rx, ry]) => cells.isHole(rx, ry) ? -Infinity :
                        top(rx, ry) + liquidMm(records.get(rx + ',' + ry)) / stepMm + (deadly ? JOIN_CLEAR : 0));
                    if (waters.some((water, i) => Math.min(edges[i], edges[i + 1]) < water)) {
                        if (!deadly) return null;
                        edges = edges.map((e, i) => max(e, ceil(max(waters[i - 1] ?? -Infinity, waters[i] ?? -Infinity))));
                    }
                    // (How many of its banks are low enough for what's deadly beside them to slop
                    // onto: see joinParts)
                    const low = deadly ? [[ha, waters[0]], [hb, waters[n - 1]]].filter(([h, water]) => h < water).length : 0;
                    return {row, d, edges, x, y, low};
                },
                // Lays a bridge there; returns whether it could
                lay = s => {
                    const kind = pick(a.bridgeTable, rng);
                    if (kind === undefined) return false;
                    s.row.forEach(([x, y], i) => {
                        // (Its low end toward the bank behind it, unless the one ahead is lower)
                        const up = s.edges[i] <= s.edges[i + 1];
                        cells.setFixture(x, y, kind, rng, FIXTURE_FEATURE,
                            {facing:up ? (s.d + 3) % 6 : s.d, low:Math.min(s.edges[i], s.edges[i + 1]), high:Math.max(s.edges[i], s.edges[i + 1])});
                    });
                    laid.push(...s.row);
                    return true;
                },
                laid = [],
                spans = [],
                tried = new Set();
            if (deadly) {
                // (Every open cell, those with no record of their own too; and the doors, which
                // open)
                const doors = new Set([...this.doorways.values()].map(w => w?.door)),
                    dry = [...this.madeBlocks].flatMap(b => [...this.blocks.cells(...cellOf(b))])
                        .filter(({x, y}) => (cells.isOpen(x, y) || doors.has(x + ',' + y)) && !gap(x, y)).map(({x, y}) => [x, y]),
                    joinWith = s => {
                        if (!s.row.every(([x, y]) => free(x, y)) || !lay(s)) return false;
                        s.row.forEach(([x, y], i) => decks.set(x + ',' + y, (s.edges[i] + s.edges[i + 1]) / 2));
                        return true;
                    };
                // (Again with those laid, while there's more to join: one can be in another's way)
                for (let n = -1; n < decks.size;) {
                    n = decks.size;
                    this.joinParts([...dry, ...[...decks.keys()].map(cellOf)],
                        (x, y, d) => bank(x, y) || decks.has(x + ',' + y) ? spanFrom(x, y, d, JOIN_SPAN, true) : null, joinWith);
                }
            }
            for (const k of records.keys()) {
                const [gx, gy] = cellOf(k);
                if (!gap(gx, gy)) continue;
                for (let d = 0; d < 6; d++) {
                    const [dx, dy] = hex.dirs[d], ax = gx - dx, ay = gy - dy;
                    if (!bank(ax, ay)) continue;
                    // (Across from a, the way d: the gap's cells, then a bank)
                    const span = spanFrom(ax, ay, d, a.bridgeSpan);
                    if (!span) continue;
                    const {row, edges, x, y} = span, n = row.length, id = [ax, ay, x, y].join();
                    if (tried.has(id) || tried.has([x, y, ax, ay].join())) continue;
                    tried.add(id);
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
            const least = laid.length;
            for (const s of spans) {
                if (laid.length - least >= a.bridgeCount) break;
                if (s.row.some(([x, y]) => !free(x, y) ||
                    laid.some(([lx, ly]) => hexDist({x, y}, {x:lx, y:ly}) < BRIDGE_APART))) continue;
                if (!lay(s)) break;
            }
        },
        
        /*  Joins up the parts dry open ground ([[x, y]]) is in, with the shortest bridges
            that do: spanFrom(x, y, d) is the one from bank (x, y) the way d, {row, x, y (the
            bank it comes to), low (how many of its banks are)...}, or null; lay(span) lays it,
            if it still can. Those of JOIN_LEAST cells or more, or with a place; then, if any of
            them's still apart, by way of smaller ones. */
        joinParts: function(dry, spanFrom, lay) {
            const partOf = new Map(dry.map(([x, y]) => [x + ',' + y, -1])), parts = [], links = [];
            for (const [x0, y0] of dry) {
                if (partOf.get(x0 + ',' + y0) >= 0) continue;
                const n = parts.length, queue = [[x0, y0]];
                partOf.set(x0 + ',' + y0, n);
                for (let i = 0; i < queue.length; i++) {
                    for (const [dx, dy] of hex.dirs) {
                        const x = queue[i][0] + dx, y = queue[i][1] + dy;
                        if (partOf.get(x + ',' + y) === -1) {
                            partOf.set(x + ',' + y, n);
                            queue.push([x, y]);
                        }
                    }
                }
                parts.push({size:queue.length, whole:n});
            }
            for (const p of this.placesFound.values()) {
                const n = partOf.get(p.x + ',' + p.y);
                if (n !== undefined) parts[n].size = Infinity;
            }
            const whole = n => {
                    while (parts[n].whole !== n) n = parts[n].whole;
                    return n;
                },
                join = small => {
                    for (const {a, b, span} of links) {
                        const p = whole(a), q = whole(b);
                        if (p === q || !small && Math.min(parts[a].size, parts[b].size) < JOIN_LEAST || !lay(span)) continue;
                        parts[q].whole = p;
                    }
                };
            for (const [x, y] of dry) {
                const a = partOf.get(x + ',' + y);
                for (let d = 0; d < 6; d++) {
                    const span = spanFrom(x, y, d), b = span ? partOf.get(span.x + ',' + span.y) : undefined;
                    // (Each once, from its first part's side)
                    if (b !== undefined && a < b) links.push({a, b, span});
                }
            }
            // (A low bank counts as LOW_COST cells more: 12-22, lava slopped over the end of
            // the only bridge on)
            const cost = ({span}) => span.row.length + LOW_COST * (span.low ?? 0);
            links.sort((p, q) => cost(p) - cost(q));
            join(false);
            const big = parts.map((p, n) => p.size >= JOIN_LEAST ? whole(n) : -1).filter(n => n >= 0);
            if (big.some(n => n !== big[0])) join(true);
        },
        
        placeOf: function(name) {return this.placesFound.get(name) ?? null;},
        
        // ---- Places ----
        // Picks the places site (i, j)'s cavern is for (see above), just added to the
        // network (or the start's, without one), with the network as it was before it
        // (size: its open cells; caverns: how many), telling the map (GameMap.placeFound);
        // a bridge's, once the network's grown (see placePending); a spot's, where a stream's
        // deadly to go into, once that's laid (see start), so it can keep clear of it.
        findPlaces: function(i, j, size = 0, caverns = 0) {
            const scope = {value:name => name === 'size' ? size : caverns, call:() => 0},
                start = i === 0 && j === 0,
                when = spec => pkg.expr.compile(spec.when, pkg.CavernsTileGenerator.PLACE_VALUES, [])(scope);
            for (const [name, spec] of Object.entries(this.places ?? {})) {
                if (this.placesFound.has(name) || this.pendingBridges.has(name) || this.lateSpots.has(name)) continue;
                const fits = spec.cavern === 'start' ? start : !start && !!this.network && !!when(spec);
                if (fits && spec.layout) {
                    // (A layout's: in a cavern, not a junction; this one, or another that would
                    // do after it, if it doesn't fit here: see placePending)
                    if (this.cavern(i, j).size) {
                        if (!this.pendingLayouts.has(name)) this.pendingLayouts.set(name, []);
                        this.pendingLayouts.get(name).push([i, j]);
                    }
                } else if (fits && this.bridgePlaces?.[name]) {
                    // (Not a junction: it needs a cavern; its own, not one another's been put in
                    // since the network grew, or their rock can overlap, Maynard, 12-22; if
                    // there's none by the end, see placeLeft)
                    if (this.cavern(i, j).size && (start || !this.hasBridge(i, j))) this.pendingBridges.set(name, [i, j]);
                } else if (fits && this.network && this.hasDeadlyStream()) {
                    if (this.cavern(i, j).size) this.lateSpots.set(name, [i, j]);
                } else if (fits) {
                    this.found(name, i, j, this.placeIn(i, j, spec.surfaces));
                }
            }
        },
        
        // Whether a bridge's place is to be put in site (i, j)'s cavern (see findPlaces).
        hasBridge: function(i, j) {return [...this.pendingBridges.values()].some(([a, b]) => a === i && b === j);},
        
        // With a network, now it's grown: the places that no cavern came up for (their when
        // true too late, or all those after it had a bridge already) go to one all the same,
        // the last added first, not the start's: a bridge's, to one without one (or if each
        // has one, to the last: Maynard, 12-22); a layout's, to any it fits in (see
        // placePending); a spot's, to any with a spot for it.
        placeLeft: function() {
            const caverns = this.network.order.map(cellOf)
                    .filter(([i, j]) => (i || j) && this.cavern(i, j).size).reverse(),
                left = name => this.places?.[name]?.cavern === 'next' && ![
                    this.placesFound, this.pendingBridges, this.pendingLayouts, this.lateSpots
                ].some(found => found.has(name));
            if (!caverns.length) return;
            for (const name of Object.keys(this.bridgePlaces ?? {}).filter(left)) {
                this.pendingBridges.set(name, caverns.find(([i, j]) => !this.hasBridge(i, j)) ?? caverns[0]);
            }
            for (const name of Object.keys(this.places ?? {}).filter(left)) {
                const {layout, surfaces} = this.places[name];
                if (layout) {
                    this.pendingLayouts.set(name, caverns);
                } else if (this.hasDeadlyStream()) {
                    this.lateSpots.set(name, caverns[0]);
                } else {
                    for (const [i, j] of caverns) if (left(name)) this.found(name, i, j, this.placeIn(i, j, surfaces));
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
        // findPlaces, placeBridge), then the layouts (see placeLayout: each in the first
        // cavern found for it that it fits, with a warning if there's none; those apart
        // first), once the network's grown, as far as it does then (at the start, or before
        // a block's made: see settleNear), so the rock round each can be where nothing's
        // open; but with a network, the layouts only once its streams are laid (layouts,
        // true), so the streams go as they would without them, and they keep off the
        // streams. Not again while it's doing it (placing one settles the network round it).
        placePending: function(layouts = !this.network) {
            if (this.placing) return;
            this.placing = true;
            try {
                for (const [name, [i, j]] of this.pendingBridges) {
                    this.pendingBridges.delete(name);
                    this.found(name, i, j, this.placeBridge(i, j, name, this.bridgePlaces[name]));
                }
                // (Those apart first)
                const pending = layouts ?
                    [...this.pendingLayouts].sort(([a], [b]) => Number(this.places[a].within) - Number(this.places[b].within)) : [];
                for (const [name, sites] of pending) {
                    this.pendingLayouts.delete(name);
                    const site = sites.find(([i, j]) => {
                        const cell = this.placeLayout(i, j, name);
                        if (cell) this.found(name, i, j, cell);
                        return !!cell;
                    });
                    if (!site) {
                        console.warn('Map', this.mapCells.map.id, 'place', name, 'left out: there\'s no room for its layout in',
                            sites.length > 1 ? 'any of the ' + sites.length + ' caverns it could be in' : 'its cavern');
                    }
                }
            } finally {
                this.placing = false;
            }
        },
        
        // Place name for a level bridge {length, longer, face, dir} at site (i, j)'s cavern (see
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
        // settled first: see settleNear.) Its place may say how far out it is, depth
        // ([least, most] rows, in place of BRIDGE_DEPTH_MIN and BRIDGE_DEPTH_MAX: the
        // town's cave mouth, deep in the mountains), and how much its tunnel winds, tangle
        // (0 to 4, in place of the map's tangle's, 0 to 1; over 1, it meanders, swinging
        // up to 0.55 radians a unit of it either side of the way to the cavern, in long
        // waves: see CavernsKit.meander). A meandering one runs on straight out of its first
        // rows for BRIDGE_LEAD, past the rock round them, and its swing grows over
        // BRIDGE_RAMP, so it can't turn back into that rock; and if what it opens (not that
        // rock or the row) doesn't join its first rows to the cavern, a plain winding one
        // (see CavernsKit.approach) is laid too (Maynard, 12-11: it dead-ended in about half
        // of games); and should that not join them either, the shortest way that does. Its
        // row's a cell longer than its opening is wide if it's longer (its twin's whole: see
        // Bridges.js), with rock in front of both its ends then. {x, y, from ([x, y], its first
        // cell), dir (the way the row runs)}, or null for a junction.
        placeBridge: function(i, j, name, {length, longer = false, face, dir}) {
            const cavern = this.cavern(i, j);
            if (!cavern.size) return null;
            const B = pkg.bridges,
                s = this.site(i, j),
                d = B.DIR_NAMES.indexOf(dir),
                start = ([x, y]) => hexDist({x, y}, {x:0, y:0}) <= 1,
                // (How many cells wide its opening is)
                wide = length - (longer ? 1 : 0),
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
                        first = hex.cellAtWorld(s.wx + ux * reach - ex * (wide - 1) / 2,
                            s.wy + uy * reach - ey * (wide - 1) / 2),
                        out = B.shape({id:'', from:[first.x, first.y], dir, length, face, to:{}}),
                        row = new Set(out.cells.map(c => c.x + ',' + c.y)),
                        across = (x, y) => B.acrossOf(out, x, y),
                        along = (x, y) => B.alongOf(out, ...hex.center(x, y)),
                        // (The cell in front of the edge of its face with no partner: at its last
                        // cell, if its face is at d + 1 and d + 2, else at its first; and if
                        // it's longer, at its other end as well)
                        ends = out.sign > 0 ? [[out.cells[length - 1], d + 1], [out.cells[0], d + 2]] :
                            [[out.cells[0], d + 4], [out.cells[length - 1], d + 5]],
                        dead = ends.slice(0, longer ? 2 : 1).map(([c, e]) => (c.x + hex.dirs[e % 6][0]) + ',' + (c.y + hex.dirs[e % 6][1])),
                        opening = [...new Set(out.cells.flatMap(c => out.face.map(f => (c.x + hex.dirs[f][0]) + ',' +
                            (c.y + hex.dirs[f][1]))))].filter(k => !dead.includes(k)),
                        mid = opening.reduce((sum, k) => sum + along(...cellOf(k)), 0) / opening.length,
                        // (Straight back from its opening, as wide, up to rows rows out)
                        within = (x, y, rows) => across(x, y) >= 1 && across(x, y) <= rows &&
                            Math.abs(along(x, y) - mid) <= wide / 2 + 1e-6,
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
                [least, most] = this.places?.[name]?.depth ?? [BRIDGE_DEPTH_MIN, BRIDGE_DEPTH_MAX],
                depth0 = least + floor(rng() * (most - least + 1)),
                tries = [];
            for (let depth = depth0; depth <= most + BRIDGE_DEPTH_MORE; depth++) {
                for (const turn of BRIDGE_TURNS) tries.push(at(depth, turn));
            }
            // (What may reach them settled first, so what's open round each is as it'll be)
            if (this.network) {
                const blocks = new Set(tries.flatMap(t => [...t.row, ...t.rock])
                    .map(k => this.blocks.of(...cellOf(k)).join()));
                for (const bk of blocks) this.settleNear(...cellOf(bk));
            }
            // How bad it is for cell key k to be the row or rock round it: 1 if it's open
            // already, far more if it's a tunnel's path, another bridge's way in or the start
            const around = new Map(),
                cost = k => {
                    const [x, y] = cellOf(k),
                        sk = this.siteOf(x, y).join();
                    if (!around.has(sk)) around.set(sk, this.around(...this.siteOf(x, y)));
                    const a = around.get(sk);
                    return start([x, y]) || this.forced.has(k) || this.bridgeRows.has(k) || a.tunnels.some(t => t.spine.has(k)) ? 1000 :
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
                reach = max(MIN_REACH, wide / 2);
            const tangle = this.places?.[name]?.tangle ?? this.attrs.tangle / 200,
                tunnelRng = this.game.rngFor('cave-bridge-tunnel', name),
                [mx, my] = best.mouth,
                // (The shortest way from its first rows to the cavern, over the cells open(k)
                // says, but for its own rock and any bridge's row: the keys of those on it, or
                // null if there's none)
                wayOver = open => {
                    const from = new Map([...best.tunnel].map(k => [k, null])); // (each one reached, and the one before it)
                    for (const at of from.keys()) {
                        const [x, y] = cellOf(at);
                        for (const [dx, dy] of hex.dirs) {
                            const q = (x + dx) + ',' + (y + dy), there = cavern.has(q);
                            if (from.has(q) || rock.has(q) || row.has(q) || this.bridgeRows.has(q) || !(there || open(q))) continue;
                            from.set(q, at);
                            if (there) {
                                const out = [];
                                for (let k = q; k !== null; k = from.get(k)) out.push(k);
                                return out;
                            }
                        }
                    }
                    return null;
                },
                joined = () => !!wayOver(k => way.has(k));
            if (tangle > 1) {
                for (let t = 0; t <= BRIDGE_LEAD; t += MAX_STEP / 2) sweep(mx + nx * t, my + ny * t, reach, way);
                for (const [x, y] of meander(tunnelRng, mx + nx * BRIDGE_LEAD, my + ny * BRIDGE_LEAD, s.wx, s.wy,
                    Math.min(1.3, 0.55 * tangle), BRIDGE_RAMP)) {
                    sweep(x, y, reach, way);
                }
            }
            if (tangle <= 1 || !joined()) {
                for (const [x, y] of approach(tunnelRng, mx, my, atan2(ny, nx), s.wx, s.wy, Math.min(1, tangle))) {
                    sweep(x, y, reach, way);
                }
            }
            // (That can wind back into its own rock too, and dead-end: then the shortest way round)
            if (!joined()) for (const k of wayOver(() => true) ?? []) way.add(k);
            // (Through another bridge's rock too, so its way in isn't cut off)
            this.sealRound(rock, onPath, way, k => row.has(k) || rock.has(k));
            for (const k of row) this.bridgeRows.add(k);
            const [first] = out.cells;
            return {x:first.x, y:first.y, from:[first.x, first.y], dir};
        },
        
        /*  Round what's been put out in the rock (a bridge: see placeBridge; a layout: see
            CavernsLayouts.layoutApart), the cells of rock (their keys) are kept rock, those made
            already and open, with nothing on them, turned to it; but never one on a tunnel's
            path (onPath(k)), so the network stays joined. And way, the way in to it, is kept
            open, those made already opened, as high as open ground's made there; but what
            leave(k) says to leave. The start and what's next to it stay as they are. */
        sealRound: function(rock, onPath, way, leave) {
            const cells = this.mapCells, start = (x, y) => hexDist({x, y}, {x:0, y:0}) <= 1;
            for (const k of rock) {
                const [x, y] = cellOf(k);
                if (start(x, y) || this.forced.has(k) || onPath(k)) continue;
                this.sealed.add(k);
                if (this.isMade(x, y) && cells.isOpen(x, y) && !cells.hasFixture(x, y) && !cells.hasGround(x, y) && !cells.pieceAt(x, y)) {
                    cells.setWall(x, y, this.attrs.rockSolid);
                }
            }
            for (const k of way) {
                const [x, y] = cellOf(k);
                if (start(x, y) || leave(k)) continue;
                this.sealed.delete(k);
                this.forced.add(k);
                if (cells.isWall(x, y)) {
                    cells.clearTerrain(x, y);
                    const top = this.reliefAt(x, y);
                    if (top) cells.setTop(x, y, top);
                }
            }
        },
        
        // The cell of site (i, j)'s cavern nearest its center whose surface (as the seed
        // makes it: see tileOf; not a wall or a hole) is one of surfaces (ids; null: plain
        // ground's, see Terrain.baseSurface), not the start cell or next to it: {x, y}, or
        // null (none, or it's a junction). clear: as far from the streams as what's deadly
        // is kept from a place (see CavernsCells.canBeDeadly), if there's one that is, else as
        // far as there is.
        placeIn: function(i, j, surfaces, clear = false) {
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
                // (Places found already: not on one or within PLACE_APART of it, Maynard, 12-20:
                // in the same cavern two would be the same cell, the Caverns' altar on its way
                // down's teleporter, and left out)
                found = [...this.placesFound.values()],
                cells = [...this.cavern(i, j)].map(cellOf)
                    .filter(([x, y]) => hexDist({x, y}, {x:0, y:0}) > 1 && found.every(p => hexDist({x, y}, p) > PLACE_APART))
                    .map(([x, y]) => {
                        const [wx, wy] = hex.center(x, y);
                        // (How near a stream is, if it's too near)
                        const wet = clear ? hex.disk(x, y, DEADLY_APART).filter(c => this.water.has(c.x + ',' + c.y))
                            .reduce((least, c) => Math.min(least, hexDist(c, {x, y})), DEADLY_APART + 1) : 0;
                        return {x, y, d:hypot(wx - s.wx, wy - s.wy), wet};
                    })
                    .sort((a, b) => b.wet - a.wet || a.d - b.d || a.x - b.x || a.y - b.y);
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
                // (Where each place's layout is, and whose enemies have spawned: see
                // CavernsLayouts.js)
                layouts:[...this.placedLayouts].map(([name, p]) => [name, p.id, p.x, p.y, p.turn, p.mirror, p.site]),
                woken:[...this.woken],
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
            this.madeCells.clear();
            for (const [name, x, y, site, dir] of Array.isArray(state.places) ? state.places : []) {
                if (typeof name === 'string' && Number.isInteger(x) && Number.isInteger(y) &&
                    typeof site === 'string') {
                    this.placesFound.set(name, typeof dir === 'string' ? {x, y, from:[x, y], dir, site} : {x, y, site});
                }
            }
            this.forced = new Set(Array.isArray(state.forced) ? state.forced.filter(k => typeof k === 'string') : []);
            this.sealed = new Set(Array.isArray(state.sealed) ? state.sealed.filter(k => typeof k === 'string') : []);
            for (const [name, id, x, y, turn, mirror, site] of Array.isArray(state.layouts) ? state.layouts : []) {
                if (typeof name === 'string' && typeof id === 'string' && this.layouts?.[id] && Number.isInteger(x) &&
                    Number.isInteger(y) && Number.isInteger(turn) && turn >= 0 && turn <= 5 && typeof mirror === 'boolean') {
                    const rec = {id, x, y, turn, mirror, site:typeof site === 'string' ? site : null};
                    this.placedLayouts.set(name, rec);
                    this.layLaid(name, rec);
                }
            }
            this.woken = new Set(Array.isArray(state.woken) ? state.woken.filter(name => typeof name === 'string') : []);
            if (n) {
                for (const [key, parent, deadEnd] of saved.sites) {
                    n.sites.set(key, {parent:parent === null ? null : cellOf(parent), deadEnd:!!deadEnd});
                    n.order.push(key);
                }
                saved.excluded.forEach(key => n.excluded.add(key));
                saved.edges.forEach(tk => n.edges.add(tk));
                saved.wetEdges.forEach(tk => n.wetEdges.add(tk));
                for (const key of n.order) this.addCells(...cellOf(key));
                this.shelving = this.attrs.bowlDepth > 0;
                this.perching = this.attrs.perchMax > 0;
            }
        },
        
        // Whether its map's cell (x, y) has been made: its block's cells. (Those that have are
        // remembered, as they stay so: running water asks it of the same cells every turn.)
        isMade: function(x, y) {
            const k = pkg.cellKey(x, y);
            let retval = this.madeCells.has(k);
            if (!retval && this.madeBlocks.has(this.blocks.of(x, y).join(','))) {
                retval = true;
                this.madeCells.add(k);
            }
            return retval;
        },
        
        // Makes the blocks within reach of your pieces: every cell they could see, through
        // level bridges too (from where each would be over there: see Sight.lookouts), in
        // its map; then the enemies of the layouts they see into (see wakeLayouts).
        piecesMoved: function() {
            const k = BLOCK_RADIUS;
            for (const {x, y, piece} of this.mapCells.lookouts()) {
                // (Neighboring blocks' centers are at least (3k + 2) / 2 steps apart; how
                // far it sees: see Sight.farthestOf)
                const reach = ceil(2 * (this.game.farthestOf(piece) + 2 * k) / (3 * k + 2)),
                    [bi, bj] = this.blocks.of(x, y);
                for (const b of hex.disk(bi, bj, reach)) this.makeBlock(b.x, b.y);
            }
            this.wakeLayouts();
        }
    });
    pkg.TileGenerator.register('caverns', pkg.CavernsTileGenerator);
})(hc);
