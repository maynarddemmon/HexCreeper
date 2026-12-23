/*  The "passages" tile generator (Maynard, 12-23, for the Obsidian Passages: "very linear
    passages that cross each other at hard angles... a bunch of mostly parallel tubes, many
    of which sit adjacent to each other or overlap. Each doesn't lead very far before dead
    ending. The overall structure is a long jagged line"): long straight tubes, in rock, all
    of it made at the start.
    
    Its line runs one way of the six the whole map long, a stretch at a time (stretchMin to
    stretchMax cells), each along one of the hex axes, turned a sixth or a third of the way
    round from the last. Each stretch is a bundle of tubes (tubesMin to tubesMax) side by
    side: its main one, which runs past the joints at both its ends to end in rock, and
    others beside it (tubeLengthMin to tubeLengthMax long, up to tubeWidthMax rows wide, a
    row less than a main one), each ending in rock both ways. Most have a wall one cell
    thick between them (paneSolid), and some overlap. It's done once there are maxSize open
    cells.
    
    Chasms (chasmHole) cross it all, in long straight cracks at three angles: narrow ones, a
    cell across, chasmSpacingMin to chasmSpacingMax apart, to be jumped, or walked where
    there's a bridge (bridgeTable; bridgeChance % of where one crosses a tube, so long as the
    way from the start to the end takes jumpsMin jumps); and brokenBridges wide ones, three
    across, each with bridges whose middles have fallen in (brokenBridgeTable): out onto
    what's left of one, and jump. None cuts anything off from one who can jump (see PassagesPlan.planChasms).
    
    On the floor: crystals (crystalTable; crystalFrequency per 1000 cells) in its corners;
    patches of a surface (surfaceTable), none of them the only way through; features and
    gold; and at the ends of tubes, what deadEndTable says: "crystals", a cluster of them,
    "gold", "nothing", or a feature. Nothing's put where it would block the way.
    
    Places (see TileGenerator.parsePlaces): "places":{name:{"along":0 to 1, "deadEnd":true or
    false}}, each the cell nearest that far along its line from the start; with deadEnd, of
    those where a tube ends. A level bridge's (see Bridges.js) is a row in the rock near
    there, a way in running straight to it from a tube.
    
    It rises and falls gently, up to reliefHeight (see reliefAt). */
(pkg => {
    'use strict';
    
    const {
            attrs:{num, choice, table, pick},
            TileGenerator:{optionsOf},
            hex, hexDist, clamp, rollBetween,
            FIXTURE_FEATURE, fixtureOptions, ITEM_GOLD,
            TERRAIN_BOTTOM, TERRAIN_CEILING, TERRAIN_STEPS_PER_METER:STEPS
        } = pkg,
        
        {floor, max, min} = Math,
        
        RING = 3,              // how many cells of rock are made round what's open
        CRYSTALS_APART = 4,    // the least distance between two crystals, but in a cluster
        // Relief (see reliefAt): how far apart its rises are, cells; how near the start and
        // the places it's level, and over how many cells more it comes to its height
        RELIEF_SCALE = 14,
        RELIEF_FLAT = 2,
        RELIEF_FADE = 5,
        
        // What a tube's end may have but a feature (see deadEndTable)
        END_CRYSTALS = 'crystals',
        END_GOLD = 'gold',
        END_NOTHING = 'nothing',
        
        keyOf = (x, y) => x + ',' + y;
    
    pkg.PassagesTileGenerator = new JS.Class('PassagesTileGenerator', pkg.TileGenerator, {
        include:[pkg.PassagesPlan],
        
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            ATTRS:[
                num('maxSize', 1800, 100, 20000),    // how many open cells it has, about
                num('stretchMin', 16, 6, 100),
                num('stretchMax', 27, 6, 100),
                num('tubesMin', 2, 1, 8),
                num('tubesMax', 5, 1, 8),
                num('tubeLengthMin', 9, 3, 100),
                num('tubeLengthMax', 21, 3, 100),
                num('tubeWidthMax', 4, 1, 8),
                
                num('chasmSpacingMin', 17, 6, 200),
                num('chasmSpacingMax', 30, 6, 200),
                choice('chasmHole', 'chasm', optionsOf(pkg.surfaces)),
                num('bridgeChance', 33, 0, 100),
                num('brokenBridges', 3, 0, 20),
                num('jumpsMin', 4, 0, 50),
                table('bridgeTable', {wooden_bridge:2, stone_bridge:1}, fixtureOptions(FIXTURE_FEATURE)),
                // (What's left of a broken one: with overhang, see Fixtures.js, ramp)
                table('brokenBridgeTable', {wooden_bridge:1}, fixtureOptions(FIXTURE_FEATURE)),
                
                num('crystalFrequency', 30, 0, 200),
                table('crystalTable', {stalagmite:1}, fixtureOptions(FIXTURE_FEATURE)),
                num('surfaceFrequency', 8, 0, 100),   // patches, each surfaceSizeMin to surfaceSizeMax cells round its middle
                num('surfaceSizeMin', 0, 0, 3),
                num('surfaceSizeMax', 1, 0, 3),
                table('surfaceTable', {loose_stone:1}, pkg.surfaceMixOptions()),
                num('featureFrequency', 3, 0, 100),
                table('featureTable', {barricade:1}, fixtureOptions(FIXTURE_FEATURE)),
                num('goldFrequency', 2, 0, 100),
                num('goldMin', 10, 1, 1000),
                num('goldMax', 30, 1, 1000),
                table('deadEndTable', {crystals:3, chest:1, gold:1, nothing:2}, () => [
                    ...[END_CRYSTALS, END_GOLD, END_NOTHING].map(value => ({value, label:value})), ...fixtureOptions(FIXTURE_FEATURE)()
                ]),
                
                choice('baseSolid', 'cave_rock', optionsOf(pkg.solids)),
                choice('baseMix', '', pkg.surfaceMixOptions(true)),
                choice('rockSolid', 'cave_rock', optionsOf(pkg.solids)),
                choice('paneSolid', 'cave_rock', optionsOf(pkg.solids)),
                num('bottom', TERRAIN_BOTTOM, -1000, -0.1, 0.1),
                num('ceiling', TERRAIN_CEILING, 0.1, 10000, 0.1),
                num('reliefHeight', 0, 0, 5, 0.1)
            ],
            
            /*  Its places (see above), made usable: {name:{along, deadEnd}}; any that aren't
                are left out, with a warning saying where. */
            parsePlaces: function(places, where) {
                const out = {};
                if (places === undefined) return out;
                if (!pkg.isObj(places)) {
                    console.warn(where, 'places must be {name:spec}');
                    return out;
                }
                for (const [name, spec] of Object.entries(places)) {
                    const why = !pkg.isObj(spec) || !(Number.isFinite(spec.along) && spec.along >= 0 && spec.along <= 1) ?
                            'along must be a number from 0 to 1' :
                            spec.deadEnd !== undefined && typeof spec.deadEnd !== 'boolean' ? 'deadEnd must be true or false' : '';
                    if (why) {
                        console.warn(where, 'place', name, 'left out:', why);
                    } else {
                        out[name] = {along:spec.along, deadEnd:!!spec.deadEnd};
                    }
                }
                return out;
            }
        },
        
        // Life Cycle //////////////////////////////////////////////////////////
        initialize: function(game, attrs) {
            this.callSuper(game, attrs);
            // Keep the ranges the right way round.
            const a = this.attrs;
            for (const what of ['stretch', 'tubes', 'tubeLength', 'chasmSpacing', 'surfaceSize', 'gold']) {
                a[what + 'Max'] = max(a[what + 'Min'], a[what + 'Max']);
            }
            this.placesFound = new Map(); // place name -> {x, y} (and from and dir, a bridge's)
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  The random numbers for part of it, from its map's seed (the game's, for the first:
            see Game.rngFor), so they come out the same whichever map is the game's current
            one when they're rolled. */
        rngAt: function(part) {
            return pkg.makeRng(pkg.hashString((this.mapCells.map.seed ?? this.game.seed) + '|passages|' + part));
        },
        
        /*  A new game: every cell's made (see above), and its places found. Not a cell made
            already (a teleporter's: see GameMap.stampFixed). */
        start: function() {
            const a = this.attrs,
                cells = this.mapCells,
                plan = this.plan();
            this.placesFound = plan.places;
            // Its rock, the walls between tubes, and its floor
            const rock = new Set();
            for (const k of plan.floor.keys()) {
                const [x, y] = k.split(',').map(Number);
                for (const c of hex.disk(x, y, RING)) {
                    const q = keyOf(c.x, c.y);
                    if (!plan.floor.has(q)) rock.add(q);
                }
                if (cells.hasTerrain(x, y)) continue;
                if (plan.holes.has(k) && !cells.pieceAt(x, y)) cells.setHole(x, y, a.chasmHole);
            }
            const open = (x, y) => plan.floor.has(keyOf(x, y));
            for (const k of rock) {
                const [x, y] = k.split(',').map(Number);
                if (cells.hasTerrain(x, y)) continue;
                // (A pane: open on opposite sides of it, and not round a bridge)
                const pane = !plan.rock.has(k) && [0, 1, 2].some(d => {
                    const [dx, dy] = hex.dirs[d];
                    return open(x + dx, y + dy) && open(x - dx, y - dy);
                });
                cells.setWall(x, y, pane ? a.paneSolid : a.rockSolid);
            }
            this.furnish(plan);
            for (const k of plan.floor.keys()) {
                const [x, y] = k.split(',').map(Number), top = plan.holes.has(k) ? 0 : this.reliefAt(x, y);
                if (top) cells.raise(x, y, top);
            }
            this.layDecks(plan);
            for (const name of plan.places.keys()) cells.placeFound(name);
        },
        
        /** @private What's on its floor (see above), as plan has it: its patches of a surface,
            what's at its tubes' ends, its crystals, features and gold. */
        furnish: function(plan) {
            const a = this.attrs,
                cells = this.mapCells,
                rng = this.rngAt('furnish'),
                decks = new Set(plan.decks.map(d => keyOf(d.x, d.y))),
                blocked = new Set(), // what's in the way now
                // The floor there, not a chasm or a bridge
                ground = (x, y) => (k => plan.floor.has(k) && !plan.holes.has(k) && !decks.has(k))(keyOf(x, y)),
                free = (x, y) => ground(x, y) && !blocked.has(keyOf(x, y)),
                /*  Whether something in the way at (x, y) wouldn't be: what's open round it is
                    all in one run, each cell next to the next, so a way past it is; and no
                    chasm or bridge is next to it, so no jump or bridge ends at it. */
                spare = (x, y) => {
                    if (!free(x, y) || plan.clear.has(keyOf(x, y)) || cells.pieceAt(x, y) || cells.hasFixture(x, y)) return false;
                    const round = hex.dirs.map(([dx, dy]) => [x + dx, y + dy]);
                    if (round.some(([cx, cy]) => plan.floor.has(keyOf(cx, cy)) && !ground(cx, cy))) return false;
                    const run = round.map(c => free(...c));
                    return run.filter((v, i) => v && !run[(i + 5) % 6]).length === 1;
                },
                put = (x, y, kind) => {
                    const f = kind === undefined ? null : cells.setFixture(x, y, kind, rng, FIXTURE_FEATURE);
                    if (f) blocked.add(keyOf(x, y));
                    return f;
                },
                floorCells = [...plan.floor.keys()].map(k => k.split(',').map(Number)).filter(c => ground(...c)),
                many = per => Math.round(floorCells.length * per / 1000),
                shuffled = floorCells.map(c => [rng(), c]).sort((p, q) => p[0] - q[0]).map(([, c]) => c),
                walls = (x, y) => hex.dirs.filter(([dx, dy]) => !plan.floor.has(keyOf(x + dx, y + dy))).length,
                crystals = [],
                crystalAt = (x, y) => {
                    if (put(x, y, pick(a.crystalTable, rng))) crystals.push({x, y});
                },
                gold = (x, y) => {
                    if (!cells.hasFixture(x, y)) cells.putItems(x, y, ITEM_GOLD, rollBetween(a.goldMin, a.goldMax, rng));
                };
            // At the ends of its tubes
            for (const {x, y, out} of plan.deadEnds) {
                const what = pick(a.deadEndTable, rng);
                if (what === END_CRYSTALS) {
                    // (The cells at its end, and one or two next to them)
                    const [bx, by] = hex.dirs[(out + 3) % 6],
                        round = [[x, y], ...hex.dirs.map(([dx, dy]) => [x + dx, y + dy]).filter(([cx, cy]) => cx !== x + bx || cy !== y + by)];
                    let left = rollBetween(2, 3, rng);
                    for (const c of round) {
                        if (left && spare(...c)) {
                            crystalAt(...c);
                            left--;
                        }
                    }
                } else if (what === END_GOLD) {
                    gold(x, y);
                } else if (what !== undefined && what !== END_NOTHING && spare(x, y)) {
                    put(x, y, what);
                }
            }
            // Crystals in its corners
            let left = many(a.crystalFrequency) - crystals.length;
            for (const [x, y] of shuffled) {
                if (left <= 0) break;
                if (walls(x, y) >= 2 && !crystals.some(c => hexDist(c, {x, y}) < CRYSTALS_APART) && spare(x, y)) {
                    crystalAt(x, y);
                    left--;
                }
            }
            // Its features, and gold
            left = many(a.featureFrequency);
            for (const [x, y] of [...shuffled].reverse()) {
                if (left <= 0) break;
                if (spare(x, y)) {
                    put(x, y, pick(a.featureTable, rng));
                    left--;
                }
            }
            for (let n = many(a.goldFrequency); n > 0; n--) {
                const [x, y] = shuffled[floor(rng() * shuffled.length)];
                if (free(x, y)) gold(x, y);
            }
            // Patches of a surface, each only where there's a way round it: every other cell
            // still joined to what it was
            const rough = new Set(),
                reach = () => {
                    const seen = new Set(['0,0']), queue = [[0, 0]],
                        go = (x, y) => {
                            const k = keyOf(x, y);
                            if (!seen.has(k) && !rough.has(k) && !blocked.has(k) && plan.floor.has(k) && !plan.holes.has(k)) {
                                seen.add(k);
                                queue.push([x, y]);
                            }
                        };
                    for (let i = 0; i < queue.length; i++) {
                        const [x, y] = queue[i];
                        for (let e = 0; e < 6; e++) {
                            const [dx, dy] = hex.dirs[e], [fx, fy] = hex.dirs[(e + 1) % 6];
                            go(x + dx, y + dy);
                            // (A jump over a chasm)
                            if (plan.holes.has(keyOf(x + dx, y + dy))) {
                                go(x + 2 * dx, y + 2 * dy);
                                go(x + dx + fx, y + dy + fy);
                            } else if (plan.holes.has(keyOf(x + fx, y + fy))) {
                                go(x + dx + fx, y + dy + fy);
                            }
                        }
                    }
                    return seen.size;
                };
            let reached = many(a.surfaceFrequency) > 0 ? reach() : 0;
            for (let n = many(a.surfaceFrequency), tries = 4 * n; n > 0 && tries > 0; tries--) {
                const [x, y] = shuffled[floor(rng() * shuffled.length)],
                    mix = pick(a.surfaceTable, rng),
                    patch = hex.disk(x, y, rollBetween(a.surfaceSizeMin, a.surfaceSizeMax, rng))
                        .filter(c => free(c.x, c.y) && !plan.clear.has(keyOf(c.x, c.y)) && !rough.has(keyOf(c.x, c.y)));
                if (mix === undefined || !patch.length) continue;
                for (const c of patch) rough.add(keyOf(c.x, c.y));
                const now = reach();
                if (now < reached - patch.length) {
                    for (const c of patch) rough.delete(keyOf(c.x, c.y));
                    continue;
                }
                reached = now;
                for (const c of patch) if (!cells.hasTerrain(c.x, c.y) && !cells.pieceAt(c.x, c.y)) cells.setSurface(c.x, c.y, mix, {still:true});
                n--;
            }
        },
        
        /** @private Its bridges, whole and broken, as plan has them (see
            PassagesPlan.planChasms): each deck a ramp (see Fixtures.js, ramp), a whole one's
            from the height of one bank to the other's, a broken one's sagging from its bank. */
        layDecks: function(plan) {
            const a = this.attrs,
                cells = this.mapCells,
                rng = this.rngAt('bridges'),
                at = new Map(plan.decks.map(deck => [keyOf(deck.x, deck.y), deck])),
                bank = (x, y, d) => {
                    const [dx, dy] = hex.dirs[d];
                    let [cx, cy] = [x, y], n = 0;
                    do {
                        [cx, cy] = [cx + dx, cy + dy];
                        n++;
                    } while (at.has(keyOf(cx, cy)));
                    return {top:this.reliefAt(cx, cy), n};
                };
            for (const {x, y, d, low, high, over} of plan.decks) {
                const kind = pick(over ? a.bridgeTable : a.brokenBridgeTable, rng),
                    back = bank(x, y, (d + 3) % 6);
                if (kind === undefined) continue;
                // (Over a chasm still: a hole, for what falls from it or breaks it)
                cells.setHole(x, y, a.chasmHole);
                if (over) {
                    const ahead = bank(x, y, d),
                        long = back.n + ahead.n - 1,
                        edge = i => Math.round(back.top + (ahead.top - back.top) * i / long),
                        [from, to] = [edge(back.n - 1), edge(back.n)];
                    cells.setFixture(x, y, kind, rng, FIXTURE_FEATURE, {facing:from <= to ? (d + 3) % 6 : d, low:min(from, to), high:max(from, to)});
                } else {
                    cells.setFixture(x, y, kind, rng, FIXTURE_FEATURE, {facing:d, low:back.top + low, high:back.top + high});
                }
            }
        },
        
        /*  How high open ground is made on its cell (x, y), in steps (see TileGenerator):
            rising and falling gently, up to reliefHeight either way; level by the start and the
            places found. */
        reliefAt: function(x, y) {
            const most = this.attrs.reliefHeight;
            if (!(most > 0)) return 0;
            const near = min(hexDist({x, y}, {x:0, y:0}), ...[...this.placesFound.values()].map(p => hexDist({x, y}, p))),
                t = clamp((near - RELIEF_FLAT) / RELIEF_FADE, 0, 1);
            return Math.round(most * STEPS * this.smoothNoise('passages-relief', x, y, RELIEF_SCALE) * t * t * (3 - 2 * t));
        },
        
        /*  The tube cell (x, y) is in, for spawn generators (see CavernsSpawnGenerator): {kind
            (a stretch's main one a 'cavern', the rest a 'tunnel'), id, cells (the keys of those
            that are its), size, start (whether it's the one you start in)}, or null. */
        regionAt: function(x, y) {
            const {tubes, floor:cells} = this.tubes(),
                n = cells.get(keyOf(x, y));
            if (n === undefined) return null;
            const t = tubes[n];
            return {kind:t.main ? 'cavern' : 'tunnel', id:t.id, cells:t.cells, size:t.cells.size, start:n === cells.get('0,0')};
        },
        makeRegion: () => {}, // (All of it's made at the start)
        
        /*  Where its place name is (see TileGenerator). */
        placeOf: function(name) {return this.placesFound.get(name) ?? null;},
        
        exportState: function() {
            return {places:[...this.placesFound].map(([name, p]) => [name, p.x, p.y, ...p.from ? [p.dir] : []])};
        },
        importState: function(state) {
            for (const [name, x, y, dir] of Array.isArray(state?.places) ? state.places : []) {
                if (typeof name === 'string' && Number.isInteger(x) && Number.isInteger(y)) {
                    this.placesFound.set(name, typeof dir === 'string' ? {x, y, from:[x, y], dir} : {x, y});
                }
            }
        }
    });
    
    pkg.TileGenerator.register('passages', pkg.PassagesTileGenerator);
})(hc);
