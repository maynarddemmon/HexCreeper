/*  The ground (a module included in Game): what's on each cell (its terrain: a wall, a
    hole, or open ground with what's on it), what's open to stand on and what blocks
    jumps, what a step costs, breaking walls, the barriers enemies break through, and the
    enemies' distance field to your pieces.
    
    A cell's terrain is a column: what it's made of (a solid: see Solids.js), how high its
    top is (in steps of a tenth of a meter, TERRAIN_STEPS_PER_METER, from its map's base,
    0), and what lies on it (a mix of fluids and loose materials: see Solids.js), which
    with the column says what its surface is like (see surfaceOf). A map has a frame, a bottom and a
    ceiling (see GameMap.frame): a cell whose top is at the ceiling is a wall (nothing can
    stand on it or jump over it, and it blocks sight as much as its solid's opacity: see
    Sight.seeThrough), one at the bottom is a hole (nothing to stand on; it doesn't block
    sight), and one in between is open ground, whose top is where a piece on it stands.
    
    Heights: a step from one cell onto another goes up or down by the difference of their
    tops (see riseOf). More than a piece's step height (the stepHeight rule's, of how tall
    it is: see stepHeightOf), up or down, it's a climb; any height can be climbed, but
    it's a Climbing check, harder the higher (see climbDifficulty, SkillUses.climbCheck):
    failing one is a fall (up, back where it started), and made or not, it exhausts the
    climber (see climbExhaustion). A piece can't stand where the ceiling is lower above the ground
    than it is tall (see roomFor), and reaches by hand only so far above and below where it
    stands (the interactUp and interactDown rules, of how tall it is): past that, up,
    nothing; down, only to put things down there, or pour (see reachOf). Sight and lines of fire go
    over the ground (see Sight.js). Every step's cost is its cell's (moveCostAt) times the climbCost
    rule's, of the meters it climbs up or down (see stepCost), so going up is slow, and
    coming down a little slower than the flat. The tile generators raise and lower open
    ground (see TileGenerator.reliefAt), and pits and sinkholes are hollows in it (see
    makeHole).
    
    A cell's record in the world's store (see GameMap.World: terrain), {x, y, solid, top,
    hp, mix, surface, still, bed, stream, slide} (each only if it has one), is how it differs from its map's
    plain ground (a top of 0, a column of its base solid with its base mix on it: see
    baseSurface): a wall's solid and the HP it has left (open ground's, what's left of the
    10 cm it's being dug down through: see Digging.js); what lies on open ground (its mix,
    and a broken wall's solid still), and whether what's liquid there was laid down by its
    map's generator (still: it never runs or dries, see Flow.js), whether it's a stream's
    bed (bed), and the name of the buffer of the stream it's of (stream: a bed's, or a
    hole it sinks into: what dries there or runs in goes back to it, see Flow.js), and
    which way it slopes, if it's a slide (slide: see Slides.js), and the name of the
    elevator it's a hex of, if it is (elevator: see Elevators.js), or whose pressure plate it
    is (plate); and
    what a hole is (its surface: a chasm, a lava pool) and what it holds (a lava pool's
    mix). A record is replaced, not changed, when
    any of that changes, so what's worked out from one is kept for it (see surfaceOf).
    Everything asks what a cell is through the methods here (terrainAt, isWall, isHole,
    wallAt, solidOf, surfaceOf, surfaceAt, mixAt), not the records themselves; and
    generators make it through their MapCells (setWall, setHole, setSurface). */
(pkg => {
    'use strict';
    
    const {
        hex:{keysNear, dirs:DIRS},
        hexDist,
        TERRAIN_STEPS_PER_METER:STEPS,
        Parts
    } = pkg,
        
        // What a terrain record can have (see above), in the order it's saved
        TERRAIN_FIELDS = ['solid', 'top', 'hp', 'mix', 'surface', 'still', 'bed', 'stream', 'slide', 'elevator', 'plate'];
    
    // (The least rise a ladder could be leant on, in steps: see distanceField, Ladders.js)
    const LADDERED = 0.5 * STEPS;
    
    // What's worked out from the records (see surfaceOf): open ground's surface, for each
    // record; plain ground's, for each map (and its tile generator); both afresh once the
    // surfaces are defined again.
    let surfaceCache = new WeakMap(),
        plainCache = new WeakMap(),
        cachedFor = null;
    const caches = () => {
        if (cachedFor !== pkg.surfaces.byId) {
            surfaceCache = new WeakMap();
            plainCache = new WeakMap();
            cachedFor = pkg.surfaces.byId;
        }
    };
    
    pkg.Terrain = new JS.Module('Terrain', {
        // ---- Neighbors, through bridges ----
        // What's next to what, and how far apart they are, for what pieces do (steps, links,
        // reach): through the level bridges (see Bridges.js: every map's, in the world, see
        // GameMap.js), as if their rows weren't there and the places they join met. (How the
        // map's made, and how it's drawn, go by the cells as they are.)
        
        /*  The cell a step from (x, y) by (dx, dy) lands on: [x, y]. */
        step: function(x, y, dx, dy) {
            const bridges = this.world.bridges,
                through = bridges.at.size ? pkg.bridges.cross(bridges, x, y, dx, dy) : null;
            return through ? [through.x, through.y] : [x + dx, y + dy];
        },
        
        /*  Whether a step or a jump from (x, y) could go through a bridge: it's no more than two
            cells from one's row (see World.nearBridges). (Most cells aren't, and don't look.) */
        nearBridge: function(x, y) {return this.world.nearBridges.has(this.key(x, y));},
        
        /*  The six cells next to (x, y) (see step), in the order of hex.dirs: [[x, y], ...]. */
        neighbors: function(x, y) {
            return this.nearBridge(x, y) ? DIRS.map(([dx, dy]) => this.step(x, y, dx, dy)) : DIRS.map(([dx, dy]) => [x + dx, y + dy]);
        },
        
        /*  How far it is from cell a to cell b (each {x, y}): see bridges.dist. */
        cellDist: function(a, b) {
            return this.world.bridges.byId.size ? pkg.bridges.dist(this.world.bridges, a, b) : hexDist(a, b);
        },
        
        /*  The best way from cell a to cell b (each {x, y}): {dist, to, bridge}, straight, or
            through a bridge if that's nearer (see bridges.bestRoute). */
        wayTo: function(a, b) {
            return this.world.bridges.byId.size ? pkg.bridges.bestRoute(this.world.bridges, a, b) :
                {dist:hexDist(a, b), to:b, bridge:null};
        },
        
        /*  The cells within r of cell a ({x, y}), straight or through bridges: [{x, y, way}],
            way the way there (see wayTo). */
        cellsNear: function(a, r) {
            const out = pkg.hex.disk(a.x, a.y, r).map(c => ({...c, way:{dist:hexDist(a, c), to:c, bridge:null}}));
            return this.world.bridges.byId.size ? out.concat(pkg.bridges.cellsVia(this.world.bridges, a, r)) : out;
        },
        
        /*  The cell (x, y) is as seen from cell a: itself, or if it's behind the face of a
            level bridge in front of a, with the line from a to it through the face, the cell
            on the twin's side that a sees there: {x, y, way} (way: see wayTo). */
        seenAs: function(a, x, y) {
            for (const b of pkg.bridges.near(this.world.bridges, a)) {
                const way = b.twin ? pkg.bridges.route(b, a, {x:x + b.move[0], y:y + b.move[1]}) : null;
                if (way && way.to.x === x && way.to.y === y) return {x:x + b.move[0], y:y + b.move[1], way};
            }
            return {x, y, way:{dist:hexDist(a, {x, y}), to:{x, y}, bridge:null}};
        },
        
        /*  Whether cells a and b (each {x, y}) are next to each other (see step). */
        adjacent: function(a, b) {
            return this.nearBridge(a.x, a.y) ? this.neighbors(a.x, a.y).some(([x, y]) => x === b.x && y === b.y) : hexDist(a, b) === 1;
        },
        
        // ---- What's on a cell ----
        /*  The terrain record on (x, y) (see above), or null where there's none: its map's
            plain ground (see surfaceAt). */
        terrainAt: function(x, y) {return this.gameMap.terrain.get(this.key(x, y)) ?? null;},
        
        /*  The terrain record on (x, y) as your pieces last saw it (or null: plain ground):
            out of sight, with fog of war, as it was then if what lies on it has changed
            since (see rememberSeen), so a spill there is drawn and named as it was till
            it's seen again (Maynard, 12-20: a wall too, struck or broken, an enemy
            breaking through out of sight); else as it is (see terrainAt). Out of sight as the view last
            worked it out (see Sight.cellsInSight). */
        seenTerrainAt: function(x, y) {
            const k = this.key(x, y), {remembered} = this.world, sight = this._sight;
            return remembered.size && remembered.has(k) && pkg.cfg.VISION.fog && !this.over && sight && !sight.has(k) ?
                remembered.get(k) : this.terrainAt(x, y);
        },
        
        /*  What lies on cell (x, y) is about to change (see addToMix, takeFluids, Flow), or
            the wall there (Maynard, 12-20: struck or broken, see damageWall): out of sight
            but seen before, with fog of war, its record as it was is kept (a copy, as a
            wall's HP is struck off its own), unless one already is (see seenTerrainAt).
            Once it's in sight again, it's let go (see Sight.cellsInSight). */
        rememberSeen: function(x, y) {
            const w = this.world, k = this.key(x, y), sight = this._sight;
            if (!pkg.cfg.VISION.fog || this.over || !sight || sight.has(k) || w.remembered.has(k) || !w.seenCells.has(k)) return;
            const t = w.terrain.get(k);
            w.remembered.set(k, t ? {...t} : null);
        },
        
        /*  Whether terrain record t (null: plain ground) makes its cell a wall (its top at
            its map's ceiling), a hole (at its bottom), or open ground with something of its
            own (in between: see above, GameMap.classOf; the current map's for a cell in
            none). */
        isWallRecord: function(t) {return !!t && (this.mapAt(t.x, t.y) ?? this.gameMap).classOf(t) === 'wall';},
        isHoleRecord: function(t) {return !!t && (this.mapAt(t.x, t.y) ?? this.gameMap).classOf(t) === 'hole';},
        isGroundRecord: function(t) {return !!t && (this.mapAt(t.x, t.y) ?? this.gameMap).classOf(t) === 'ground';},
        
        /*  Whether (x, y) is a wall, or a hole (see isWallRecord). */
        isWall: function(x, y) {return this.isWallRecord(this.terrainAt(x, y));},
        // (Not under a ramp's deck, nor where an updraft would hold you up: see Winds.js)
        isHole: function(x, y) {return this.isHoleRecord(this.terrainAt(x, y)) && !this.rampAt(x, y) && !this.liftAt(x, y);},
        
        /*  The wall on (x, y): its terrain record (what an attack on it hits: see
            Attacks.thingAt), or null. */
        wallAt: function(x, y) {
            const t = this.terrainAt(x, y);
            return this.isWallRecord(t) ? t : null;
        },
        
        /*  The solid wall record t is made of (see Solids.js), or undefined (it's no wall,
            or of a solid there isn't). */
        solidOf: function(t) {return this.isWallRecord(t) ? pkg.solids.get(t.solid) : undefined;},
        
        /*  The surface of terrain record t, if it's no wall: open ground's, worked out from
            its column and what lies on it (see surfaceFrom), or what a hole is; or null (a
            wall, or a hole of no surface there is). */
        surfaceOf: function(t) {
            if (!t) return null;
            const m = this.mapAt(t.x, t.y) ?? this.gameMap,
                c = m.classOf(t);
            if (c !== 'ground') return c === 'hole' ? pkg.surfaces.get(t.surface) ?? null : null;
            caches();
            let s = surfaceCache.get(t);
            if (s === undefined) surfaceCache.set(t, s = this.surfaceFrom(t.solid, t.mix, m, !!t.bed));
            return s;
        },
        
        /*  The surface at (x, y) (see surfaceOf): its record's, or with none its map's plain
            ground's; null on a wall (or where there's no surface). */
        surfaceAt: function(x, y) {
            const t = this.terrainAt(x, y);
            return t ? this.surfaceOf(t) : this.baseSurface(this.mapAt(x, y) ?? this.gameMap);
        },
        
        /*  The surface of open ground on map m (the current one) that's a column of solid (or
            of m's base solid) with mix ({part:mL}, or nothing) on it: the first surface
            whose when holds (see Solids.surfaceFor), else m's plain ground's (see
            baseSurface). */
        surfaceFrom: function(solid, mix, m = this.gameMap, bed = false) {
            const column = pkg.solids.get(solid ?? m?.tileGenerator?.attrs.baseSolid);
            return pkg.surfaceFor(column?.composition, mix, bed) ?? this.baseSurface(m);
        },
        
        /*  What lies on (x, y), {part:mL} (a copy): its record's mix (nothing: {}), or with
            no record its map's plain ground's (its tile generator's baseMix); null on a
            wall. With seen, as your pieces last saw it (see seenTerrainAt). */
        mixAt: function(x, y, seen = false) {
            const t = seen ? this.seenTerrainAt(x, y) : this.terrainAt(x, y);
            if (t) return this.isWallRecord(t) ? null : {...t.mix};
            return pkg.surfaceMix((this.mapAt(x, y) ?? this.gameMap).tileGenerator?.attrs.baseMix) ?? {};
        },
        
        // Can a piece be on (x, y) now? Not past the edge of a map (or where there's none:
        // see World.mapAt), on a wall or a hole (only on open ground: see GameMap.classOf),
        // where a fixture is in the way (see Fixtures.fixtureBlocks), or on a teleporter (a
        // step into one goes through it: see Movement.teleportStep).
        isOpen: function(x, y) {return this.openTop(x, y) !== null;},
        
        /*  How high a piece would stand on (x, y), in steps (see standingTop), if one can be
            there now (see isOpen), else null: what isOpen looks at, and its height too, for
            the searches that want both. */
        openTop: function(x, y) {
            const m = this.mapAt(x, y);
            if (!m) return null;
            const t = this.terrainAt(x, y),
                // (A ramp's deck, over ground or a hole: see FixtureKinds.js, ramp)
                ramp = this.rampAt(x, y),
                // (An updraft, over a hole: see Winds.js)
                lift = !ramp && t && m.classOf(t) === 'hole' ? this.liftAt(x, y) : null;
            if (lift) return this.liftTop(lift);
            return (ramp ? !this.isWallRecord(t) : !t || m.classOf(t) === 'ground') &&
                !this.teleporterAt(x, y) && !this.fixtureBlocks(x, y) ? ramp ? this.rampTop(ramp) : t?.top ?? 0 : null;
        },
        
        /*  The teleporter on (x, y) (see Teleporters.js: index; any map's: see World), or
            null. */
        teleporterAt: function(x, y) {return this.world.teleporters.get(this.key(x, y)) ?? null;},
        /*  How high a jump over (x, y) has to go, in steps from its map's base (see
            standingTop), whatever piece is there aside (Maynard, 12-22; see
            Movement.jumpClears): the ground's top, a column's (a boulder's), a ramp's deck, and
            how tall a fixture in the way there is on it (see Fixtures.fixtureHeight); Infinity
            over a wall, -Infinity over a hole. */
        jumpTop: function(x, y) {
            if (this.isWall(x, y)) return Infinity;
            const f = this.fixtureBlocks(x, y) ? this.gameMap.fixtures.get(this.key(x, y)) : null;
            return (this.isHole(x, y) && !this.rampAt(x, y) ? -Infinity : this.standingTop(x, y)) + (f ? this.fixtureHeight(f) * STEPS : 0);
        },
        
        /*  How high piece p can jump, in meters: the tallest thing it can jump over, from the
            ground it jumps from (Maynard, 12-22: the jumpHeight rule's, of how tall it is,
            standing, and its stats as they are now), and never less than its step height. */
        jumpHeightOf: function(p) {
            const h = this.rule('jumpHeight', {...this.statVars(p), height:this.standingHeightOf(p)});
            return Math.max(this.stepHeightOf(p), Number.isFinite(h) ? h : 0);
        },
        
        /*  The surface of map m's (the current one's) plain ground: a column of its tile
            generator's baseSolid with its baseMix on it (see Solids.surfaceFor), or null if
            no surface's when holds. Worked out once for each tile generator it has. */
        baseSurface: function(m = this.gameMap) {
            caches();
            const gen = m?.tileGenerator ?? null;
            let c = m ? plainCache.get(m) : null;
            if (!c || c.gen !== gen) {
                const a = gen?.attrs,
                    surface = pkg.surfaceFor(pkg.solids.get(a?.baseSolid)?.composition, pkg.surfaceMix(a?.baseMix));
                c = {gen, surface:surface ?? null};
                if (m) plainCache.set(m, c);
            }
            return c.surface;
        },
        
        /*  What stepping onto (x, y) costs, as a multiple of an action, before any climb (see
            stepCost): its surface's moveCost (see surfaceAt, Solids.js), or 1, times its
            fixture's (see Fixtures.fixtureMoveCost: 1 for one in the way, so a door costs
            what its floor does once it's open), times its wading for a piece height meters tall
            (a human's, if not given: see Swimming.wadeFactor). With sure, for a piece dear
            going costs no more than plain (see Traits.js, roughGround): but its wading; and with
            swims, one that swims as easily as it walks, not that either (see Traits.js). */
        moveCostAt: function(x, y, height, sure = false, swims = false) {
            // (On a ramp, its deck's, not what's under it: see FixtureKinds.js, ramp)
            const cost = (this.rampAt(x, y) || this.liftAt(x, y) ? 1 : this.surfaceAt(x, y)?.moveCost ?? 1) * this.fixtureMoveCost(x, y);
            return (sure ? Math.min(1, cost) : cost) * (swims && this.canSwimIn(x, y) ? 1 : this.wadeFactor(x, y, height));
        },
        
        // ---- Heights (see above) ----
        /*  How high a piece stands on (x, y), in steps from its map's base: open ground's
            top (plain ground's, 0), or a ramp's deck there, halfway along it (see
            Fixtures.rampTop), or where an updraft holds it; 0 on a wall or a hole, which nothing
            stands on. */
        standingTop: function(x, y) {
            const ramp = this.rampAt(x, y);
            if (ramp) return this.rampTop(ramp);
            const lift = this.liftAt(x, y);
            if (lift) return this.liftTop(lift);
            const t = this.terrainAt(x, y);
            return t?.top && this.isGroundRecord(t) ? t.top : 0;
        },
        
        /*  How far a step from (ax, ay) onto (bx, by) goes up, in meters (down: negative):
            onto or off a ramp, from or to its deck's edge it's across (see
            Fixtures.rampEdgeTop), so along a row of them it's level; from or to where a
            piece stands on it, for one that isn't next to it. Onto another map, by how high it
            is from here (see World.liftTo). */
        riseOf: function(ax, ay, bx, by) {
            const ra = this.rampAt(ax, ay), rb = this.rampAt(bx, by), lift = this.world.liftTo(ax, bx);
            if (!ra && !rb) return (this.standingTop(bx, by) + lift - this.standingTop(ax, ay)) / STEPS;
            const dir = pkg.hex.dirs.findIndex(([dx, dy]) => ax + dx === bx && ay + dy === by),
                top = (r, x, y, d) => r ? dir < 0 ? this.rampTop(r) : this.rampEdgeTop(r, d) : this.standingTop(x, y);
            return (top(rb, bx, by, (dir + 3) % 6) + lift - top(ra, ax, ay, dir)) / STEPS;
        },
        
        /*  Whether going up or down rise meters is a climb for piece p: more than its step
            height (see stepHeightOf). */
        isClimb: function(rise, p) {return Math.abs(rise) > this.stepHeightOf(p) + 1e-9;},
        
        /*  Whether open ground on (x, y) can be climbed onto: its solid's climbable (see
            Solids.js), yes for plain ground, a ramp's deck, or a wall or hole. */
        climbableAt: function(x, y) {
            const t = this.terrainAt(x, y);
            return !t?.solid || !this.isGroundRecord(t) || !!this.rampAt(x, y) || pkg.solids.get(t.solid)?.climbable !== false;
        },
        
        /*  Whether piece p can't step from (ax, ay) to (bx, by): it'd be a climb up onto
            ground that can't be climbed (see climbableAt: a building's walls). Steps
            (Movement.resolveStep), routes (Navigation.js) and the enemies' (distanceField)
            don't go there; down off it, they may. */
        climbBarred: function(p, ax, ay, bx, by) {
            if (this.climbableAt(bx, by)) return false;
            const rise = this.climbRiseOf(ax, ay, bx, by, this.heightOf(p));
            // (But by a ladder that reaches its top: see Ladders.js)
            return rise > 0 && this.climbOf(p, rise, ax, ay, bx, by).climb;
        },
        
        /*  The most piece p steps up or down without climbing, in meters: the stepHeight
            rule's, of how tall it is (see Characters.heightOf; null: the fallback species'), at
            least 0. Remembered for each species while the rule's the same: every step asks. With
            a pole, more: see Vaulting.js. */
        stepHeightOf: function(p) {
            const rules = this.gameMap.rules,
                species = p?.species ?? null;
            let c = this._stepHeightCache;
            if (c?.rules !== rules || c.formula !== rules.stepHeight) {
                c = this._stepHeightCache = {rules, formula:rules.stepHeight, by:new Map()};
            }
            let v = c.by.get(species);
            if (v === undefined) {
                const h = this.rule('stepHeight', {height:this.heightOf({species})});
                c.by.set(species, v = Number.isFinite(h) ? Math.max(0, h) : 0);
            }
            return v * this.vaultStepOf(p);
        },
        
        /*  How piece p's hands reach cell (x, y), from where it stands, or floats (see
            Swimming.floatOf; or from cell at, as if it were there): 'hand' (its own; or one
            next to it whose ground is no more than interactOf's up above where it stands, nor
            more than its down below, or with tall, the meters what's there stands, a piece, any
            of it, feet to head: whatever it does by hand), 'down' (one next to it lower than
            that: only to put things down there, or pour; see Reach.reachHolders, pourProblem),
            or null (one higher than that, or further off). */
        reachOf: function(p, x, y, tall = 0, at = p) {
            if (x === at.x && y === at.y) return 'hand';
            if (!this.adjacent(at, {x, y})) return null;
            const rise = this.riseOf(at.x, at.y, x, y) - this.floatOf(p, at.x, at.y), {up, down} = this.interactOf(p);
            return rise > up + 1e-9 ? null : rise + tall < -down - 1e-9 ? 'down' : 'hand';
        },
        
        /*  How far piece p's hands reach, in meters above and below the ground it stands
            on: {up, down}, the interactUp and interactDown rules', of how tall it is (see
            Characters.heightOf). */
        interactOf: function(p) {
            const height = this.heightOf(p),
                of = rule => Math.max(0, this.rule(rule, {height}) || 0);
            return {up:of('interactUp'), down:of('interactDown')};
        },
        
        /*  Whether piece p can do things by hand on cell (x, y), to what stands tall meters
            there (see reachOf). */
        inReach: function(p, x, y, tall = 0) {return this.reachOf(p, x, y, tall) === 'hand';},
        
        /*  Whether piece p can do things by hand to piece q: any of it's in reach, feet to
            head, standing or floating (see Swimming.floatOf). */
        reachesPiece: function(p, q) {return this.inReach(p, q.x, q.y, this.floatOf(q) + this.heightOf(q));},
        
        /*  Piece p's cell and the cells next to it (see neighbors: through a bridge too),
            its own first: [{x, y}]. With reach, only those its hands reach (see reachOf):
            'hand', to do things there by hand; 'down', to put things down there or pour
            (by hand, or onto a cell lower than that). */
        cellsAround: function(p, reach = null) {
            const out = [{x:p.x, y:p.y}];
            for (const [x, y] of this.neighbors(p.x, p.y)) {
                const how = reach ? this.reachOf(p, x, y) : 'hand';
                if (how === 'hand' || (how && reach === 'down')) out.push({x, y});
            }
            return out;
        },
        
        /*  What going up or down rise meters multiplies a step's cost by: the climbCost
            rule's, of up and down (one of them 0), at least 0.1. Remembered for each rise:
            every step of every route asks (see perRise). */
        climbFactor: function(rise) {
            return this.perRise('climbCost', rise, v => Number.isFinite(v) ? Math.max(0.1, v) : 1);
        },
        
        /*  How hard climbing up or down rise meters is (a climb: see isClimb): the
            climbDifficulty rule's, of up and down, the difficulty of a Climbing check (see
            SkillUses.climbCheck). Remembered for each rise (see perRise). */
        climbDifficulty: function(rise) {
            return this.perRise('climbDifficulty', rise, v => Number.isFinite(v) ? v : 0);
        },
        
        /*  How many turns climbing up or down rise meters exhausts the climber for (a climb:
            see isClimb; see Effects.js): the climbExhaustion rule's, of up and down, rounded
            down, at least 0. Remembered for each rise (see perRise). */
        climbExhaustion: function(rise) {
            return this.perRise('climbExhaustion', rise,
                v => Number.isFinite(v) ? Math.max(0, Math.floor(v + 1e-9)) : 0);
        },
        
        /** @private What fn makes of the value of the rule named rule (a formula of up and
            down, the meters climbed: see Settings.js) for going up or down rise meters,
            remembered for each rise (whole steps) as long as the rule's the same. */
        perRise: function(rule, rise, fn) {
            const rules = this.gameMap.rules,
                steps = Math.round(rise * STEPS),
                caches = this._riseCaches ??= {};
            let c = caches[rule];
            if (c?.rules !== rules || c.formula !== rules[rule]) {
                c = caches[rule] = {rules, formula:rules[rule], by:new Map()};
            }
            let v = c.by.get(steps);
            if (v === undefined) {
                const m = steps / STEPS;
                c.by.set(steps, v = fn(this.rule(rule, {up:Math.max(0, m), down:Math.max(0, -m)})));
            }
            return v;
        },
        
        /*  What a step from (ax, ay) onto (bx, by) costs, as a multiple of an action: onto it
            (moveCostAt: its wading for a piece height meters tall, a human if not given: see
            Swimming.wadeFactor) times its climb (climbFactor, of its climb in a liquid: see
            Swimming.climbRiseOf), and the wind's (see Winds.windStepOf). sure and
            swims as moveCostAt's. */
        stepCost: function(ax, ay, bx, by, height, sure = false, swims = false) {
            return this.moveCostAt(bx, by, height, sure, swims) * this.climbFactor(this.ladderCut(this.climbRiseOf(ax, ay, bx, by, height), ax, ay, bx, by)) * this.windStepOf(ax, ay, bx, by);
        },
        
        /*  The climbs of moves ([[id, x, y]]: a step's, see Movement.resolveStep), each
            piece going from where posOf(id) has it ([x, y]: where it is, if not given; the
            enemies' planning gives where it would be): [{id, rise, difficulty}] (see
            climbDifficulty), each piece's whose step is a climb for it (see isClimb; in a
            liquid, see Swimming.climbRiseOf); not down a slide (see Slides.slidesDown); up one, or
            out of it, however low it is, and harder by how slick it is (see Slides.climbsSlide). */
        climbsOf: function(moves, posOf = id => {
            const q = this.pieces.get(id);
            return [q.x, q.y];
        }) {
            const out = [];
            for (const [id, x, y] of moves) {
                // (By a ladder, what's left of it: see Ladders.js)
                const p = this.pieces.get(id), from = posOf(id), {rise, climb} = this.climbOf(p, this.climbRiseOf(...from, x, y, this.heightOf(p)), ...from, x, y);
                if (!this.climbsSlide(p, ...from, x, y) && (!climb || rise < 0 && this.slidesDown(...from, x, y))) continue;
                const slick = rise < 0 ? 0 : Math.max(...[from, [x, y]].map(c => this.slideAt(...c) ? this.slideSlick(...c, p) : 0));
                out.push({id, rise, difficulty:this.climbDifficulty(rise) + slick});
            }
            return out;
        },
        
        /*  The hardest of moves' climbs (see climbsOf), or null if none of them is a climb.
            A step's pieces climb as one, with one check (see SkillUses.climbCheck). */
        hardestClimb: function(moves, posOf) {
            let retval = null;
            for (const c of this.climbsOf(moves, posOf)) if (!retval || c.difficulty > retval.difficulty) retval = c;
            return retval;
        },
        
        /*  What falling height meters does to a piece: the fallDamage rule's HP, whole, at
            least 0; onto cell (x, y), if given, less a liquid's cushion there (see
            Swimming.fallCushion), rounded. */
        fallDamage: function(height, x, y) {
            const v = this.rule('fallDamage', {height}),
                hp = Number.isFinite(v) ? Math.max(0, Math.floor(v)) : 0;
            return hp && x !== undefined ? Math.round(hp * (1 - this.fallCushion(x, y))) : hp;
        },
        
        /*  How high piece p's eyes are above the ground it stands on, in meters: the
            eyeHeight rule's, of how tall it is now (see Characters.heightOf: less, lying
            prone). Remembered for each height while the rule's the same: sight asks of each of
            your pieces each time (see Sight.js). */
        eyeHeightOf: function(p) {
            const rules = this.gameMap.rules;
            let c = this._eyeCache;
            if (c?.rules !== rules || c.formula !== rules.eyeHeight) {
                c = this._eyeCache = {rules, formula:rules.eyeHeight, by:new Map()};
            }
            const height = this.heightOf(p);
            let v = c.by.get(height);
            if (v === undefined) {
                const e = this.rule('eyeHeight', {height});
                c.by.set(height, v = Number.isFinite(e) ? Math.max(0, e) : height);
            }
            return v;
        },
        
        /*  How high piece p's eyes are (anything with a species, where it is: {x, y}), in
            meters from its map's base: the ground it stands on (see standingTop), and its
            eyes above that (see eyeHeightOf; floating, so much higher: see Swimming.floatOf;
            or eyes, how high they are, given: what a fixture throws comes from there, see
            Discharges.js). */
        eyeOf: function(p) {
            return this.standingTop(p.x, p.y) / STEPS + (p.eyes ?? this.eyeHeightOf(p) + this.floatOf(p));
        },
        
        /*  How much room there is above the ground on (x, y), in meters: from its top up to
            its map's ceiling (see GameMap.frame); none on a wall. And whether piece p
            (anything with a species) has room to stand there: it's no taller (see
            Characters.heightOf). */
        headroomAt: function(x, y) {
            const top = this.terrainAt(x, y)?.top ?? 0;
            return Math.max(0, (this.mapAt(x, y) ?? this.gameMap).frame().ceiling - top) / STEPS;
        },
        roomFor: function(p, x, y) {return this.headroomAt(x, y) >= this.heightOf(p) - 1e-9;},
        
        /*  A terrain record for (x, y) (see above), with fields ({solid, top, hp, mix,
            surface}): those given. (Heals and harms are fixtures: see makeFixture.) */
        makeTerrain: function(x, y, fields = {}) {
            const t = {x, y};
            for (const k of TERRAIN_FIELDS) if (fields[k] != null) t[k] = fields[k];
            return t;
        },
        
        /*  Whether the floor on (x, y) is there for something, so what's put about a map as it's
            made keeps off it: it slides, it's an elevator's or its pressure plate, or something's
            hidden there (see Slides.js, Elevators.js, Secrets.js). */
        floorDoes: function(x, y) {
            const {slide, elevator, plate} = this.terrainAt(x, y) ?? {};
            return !!(slide || elevator || plate) || !!this.secretAt(x, y);
        },
        
        /*  Terrain records for (x, y) (see above), on map m (the cell's): a wall of solid (its
            top at m's ceiling, with the solid's HP), or for a solid with a height (a boulder,
            rubble), a column: open ground of the solid that many meters above m's base (below
            its ceiling; a tile generator's relief is added to it), climbed onto and never
            broken (see columnOf); a hole (its top at m's bottom), surface
            what it is, holding the surface's mix (see Solids.js), or for a surface with a
            depth (a pit, a sinkhole), a hollow: open ground that many meters below m's base
            (above its bottom), its floor m's plain ground (a tile generator's relief is added
            to it: see TileGenerator.reliefAt); and open ground with the surface mix mix on
            it (its id, or {part:mL}), still if any of it is liquid and still (true if not
            given) says so (it never runs or dries: see Flow.js; a frozen stream, mud: what
            else generators lay down flows, see MapCells.setSurface), a stream's bed if bed
            says so (its record's bed: see Solids.surfaceFor). */
        makeWall: function(x, y, solid, m = this.mapAt(x, y) ?? this.gameMap) {
            const s = pkg.solids.get(solid), {ceiling} = m.frame();
            return s?.height ?
                this.makeTerrain(x, y, {solid, top:Math.min(ceiling - 1, Math.round(s.height * STEPS))}) :
                this.makeTerrain(x, y, {solid, top:ceiling, hp:s?.hp ?? 1});
        },
        
        /*  The solid of terrain record t if it's a column (see makeWall: open ground of a
            solid with a height), else null. */
        columnOf: function(t) {
            const s = t?.solid ? pkg.solids.get(t.solid) : null;
            return s?.height && this.isGroundRecord(t) ? s : null;
        },
        
        /*  The solid open ground t is called by, if not its surface (see Solids.js: named):
            its column's (see columnOf), or a named solid's; else null. */
        namedOf: function(t) {
            const s = t?.solid ? pkg.solids.get(t.solid) : null;
            return this.columnOf(t) ?? (s?.named && this.isGroundRecord(t) ? s : null);
        },
        makeHole: function(x, y, surface, m = this.mapAt(x, y) ?? this.gameMap, stream = null) {
            const s = pkg.surfaces.get(surface), {bottom} = m.frame();
            return s?.depth ? this.makeTerrain(x, y, {top:Math.max(bottom + 1, -Math.round(s.depth * STEPS))}) :
                this.makeTerrain(x, y, {top:bottom, surface, mix:pkg.surfaceMix(s?.mix), stream});
        },
        makeGround: function(x, y, mix, {still = true, bed = false, stream = null} = {}) {
            const parts = pkg.isObj(mix) ? {...mix} : pkg.surfaceMix(mix),
                liquid = Object.entries(parts ?? {}).some(([part, ml]) => ml > 0 && !pkg.items.get(part)?.loose);
            return this.makeTerrain(x, y, {mix:parts, still:still && liquid || null, bed:bed || null, stream});
        },
        
        /*  The surface mix mix is put down on open ground at (x, y), on top of what's there
            (see addToMix: what a fixture leaves, see Fixtures.removeFixture). */
        putSurface: function(x, y, mix) {this.addToMix(x, y, pkg.surfaceMix(mix) ?? {});},
        
        /*  parts ({part:mL}) join what lies on (x, y) (see mixAt; not a wall), its record
            replaced (its solid, top, surface and stillness kept: see above), and what's
            liquid there runs and dries from now on, unless it's still (see Flow.settle); on lava,
            or lava on it, it boils away (see Liquids.sear). */
        addToMix: function(x, y, parts) {
            const there = this.mixAt(x, y);
            if (!there) return;
            for (const [part, ml] of Object.entries(parts)) if (ml > 0) there[part] = (there[part] ?? 0) + ml;
            const gases = this.sear(there);
            this.rememberSeen(x, y);
            this.gameMap.terrain.set(this.key(x, y), this.makeTerrain(x, y, {...this.terrainAt(x, y), mix:there}));
            this.settle(x, y);
            this.boilAway(x, y, gases);
            // (On what's burning, it puts it out: see Fires.js)
            if (this.world.gases.size) this.douse(x, y);
        },
        
        /*  Takes up to ml milliliters of the fluids lying on (x, y) (not its loose materials:
            see mixAt; or the parts takes says), each in its share, its record replaced (as
            addToMix), waking a quiet stream it's of (see Flow.js). Returns what was taken,
            {fluid:mL}. */
        takeFluids: function(x, y, ml, takes = part => !pkg.items.get(part)?.loose) {
            const there = this.mixAt(x, y) ?? {},
                all = Parts.total(there, takes),
                share = all > 0 ? Math.min(1, ml / all) : 0;
            if (share <= 0) return {};
            const taken = Parts.split(there, share, Parts.TRACE, takes);
            this.wakeAt(x, y);
            this.rememberSeen(x, y);
            this.gameMap.terrain.set(this.key(x, y), this.makeTerrain(x, y, {...this.terrainAt(x, y), mix:there}));
            return taken;
        },
        
        /*  Whether a piece can break wall (a terrain record: anything else can't be): only
            player pieces can attack walls, and only if they could do damage, i.e. their most
            damage is more than its solid's DR (its material's hardness) after their
            penetration (see Combat.js). A wall of an unknown solid can't be broken. */
        canBreak: function(piece, wall) {
            // (Not with a weapon its stats are past the hard limits of: see Items.isUnusable)
            const solid = this.solidOf(wall);
            return piece.owner === 'player' && this.isWallRecord(wall) &&
                !this.isUnusable(piece, this.equippedIn(piece, 'weapon')) &&
                this.rangeThrough(piece, null, this.guardOf(solid?.dr ?? Infinity, piece, null,
                    {solid:true, material:solid?.material}))[1] > 0;
        },
        
        /*  An attack on wall (its terrain record) that hits (see Attacks.strikeThing): it
            takes the attacker's damage roll (with attack, a reach, throw or shot: see
            Attacks.js) less its DR (after penetration, a digging tool's against it: see
            Combat.toolBonus; a critical hit's, crit true, its critical part through it: see
            Combat.hitDamage), knocking off its material's debris
            (see dropDebris). Returns whether that broke it, leaving open ground of its solid
            (a new record: see Game.applyHits) as high as its map makes open ground there
            (see GameMap.reliefAt), with the surface mix its solid leaves on it
            (Solids.js), if there is one; what's spilled round it can run there (see
            Flow.settleAround). */
        damageWall: function(wall, attacker, attack = null, crit = false) {
            // (What it hides, if it isn't what it looks like, is found: see Secrets.js)
            if (this.strikeSecret(wall.x, wall.y, attacker)) return false;
            const solid = this.solidOf(wall),
                dmg = this.hitDamage(attacker, attack, crit, this.guardOf(solid?.dr ?? Infinity, attacker, attack,
                    {solid:true, material:solid?.material})).total;
            let broken = false;
            if (dmg > 0) {
                // (Out of sight, shown as it was till it's seen: Maynard, 12-20, see seenTerrainAt)
                this.rememberSeen(wall.x, wall.y);
                wall.hp -= dmg;
                this.dropDebris(solid?.material, wall, dmg, attacker, wall.hp > 0, attack);
                this.fx(wall.x, wall.y, `-${dmg}`, '--dmg', {bump:{from:attacker}});
                if (wall.hp <= 0) {
                    this.openWall(wall);
                    broken = true;
                }
            }
            return broken;
        },
        
        /*  Wall (its terrain record) is broken: open ground of its solid (its map's plain
            ground, if it was ore: see Veins.js) in its place, as damageWall says. */
        openWall: function({x, y, solid}) {
            if (this.strikeSecret(x, y)) return; // (see Secrets.js)
            const top = (this.inMountain({x, y, solid}) ? this.footOf(x, y) : (this.mapAt(x, y) ?? this.gameMap).reliefAt(x, y)) || null;
            this.gameMap.terrain.set(this.key(x, y), this.makeTerrain(x, y,
                {solid:this.oreOf({solid}) ? null : solid, top, mix:pkg.surfaceMix(pkg.solids.get(solid)?.leaves)}));
            this.fx(x, y, '', '--solid', {burst:true});
            this.settleAround(x, y);
        },
        
        /*  What a blow of dmg damage knocks off thing (a wall's terrain record or a fixture,
            {x, y, hp}) made of material, struck by attacker: each of its material's debris
            (see Solids.js), perDamage of it a point of damage (what's past a whole one, the
            chance of one more), on the ground. That's its cell, or while a wall still stands
            there (standing), the cell next to it nearest the attacker that's no wall (none:
            nothing falls). Swung (no attack: a throw or shot), a digging tool knocks off more
            or less of its first (its large piece) and the rest (see ItemKinds.js, tool). */
        dropDebris: function(material, thing, dmg, attacker, standing, attack = null) {
            if (!material?.debris.length) return;
            let {x, y} = thing;
            if (standing) {
                const away = ([cx, cy]) => this.cellDist({x:cx, y:cy}, attacker),
                    open = this.neighbors(x, y).filter(([nx, ny]) => !this.isWall(nx, ny)).sort((a, b) => away(a) - away(b));
                if (!open.length) return;
                [x, y] = open[0];
            }
            // (Its own rolls, so the fight's aren't changed: see Combat.combatRoll)
            const rng = this.rngFor('debris', this.key(thing.x, thing.y), this.turn, thing.hp),
                tool = attacker && (!attack || attack.kind === 'melee') ?
                    this.itemKind(this.equippedIn(attacker, 'weapon') ?? {kind:''}).tool : null,
                list = material.debris.map(({kind, perDamage}, i) => {
                    const n = dmg * perDamage * (tool ? tool.debris[i ? 'small' : 'large'] : 1),
                        whole = Math.floor(n) + (rng() < n - Math.floor(n) ? 1 : 0);
                    return {kind, count:[whole, whole], contents:[]};
                });
            this.rollGround(x, y, list, rng);
        },
        
        // ---- Barriers ----
        // Enemies break through what's in their way: a wall, or a
        // fixture in the way with HP that a step wouldn't open and that isn't a container
        // (a barricade, a barred door; not a chest) or a creature generator (theirs: see
        // Spawners.js), if they can damage it. Their routes go
        // through one at a cost of the hits it would take (see distanceField), and their
        // squads plan to break one on the way (see SquadAI.js).
        
        /*  The barrier at (x, y), as enemies see it (all of it, known or not): {target (the
            wall's terrain record, or the fixture), solid (whether it's a wall), hp, dr}, or
            null. */
        barrierAt: function(x, y) {
            const wall = this.wallAt(x, y),
                f = this.gameMap.fixtures.get(this.key(x, y));
            let retval = null;
            if (wall) {
                const kind = this.solidOf(wall);
                if (kind) retval = {target:wall, solid:true, hp:wall.hp, dr:kind.dr};
            } else if (f?.hp != null && this.fixtureBlocks(x, y) && !f.inventory && !this.stepOpens(x, y) &&
                !this.fixtureType(f).spawner) {
                retval = {target:f, solid:false, hp:f.hp, dr:this.fixtureType(f).hardness};
            }
            return retval;
        },
        
        /*  The damage piece p's hits can be expected to do to something with DR dr (after its
            penetration), each value of its damage alike (see Combat.meanThrough). */
        meanDamageThrough: function(p, dr) {return this.meanThrough(p, null, this.guardOf(dr, p));},
        
        /*  Whether enemy piece p, next to (x, y), could break the barrier there (do it any
            damage), or knows of a secret there it can go through (see Secrets.js). */
        canBreakBarrier: function(p, x, y) {
            const known = this.secretKnownTo(p, x, y), b = known ? null : this.barrierAt(x, y);
            return (!!known || !!b) && p.owner !== 'player' && this.adjacent(p, {x, y}) &&
                (!!known || this.meanDamageThrough(p, b.dr) > 0);
        },
        
        /*  Enemy piece p strikes the barrier at (x, y), for an action, if it can (see
            canBreakBarrier) and has the points. Returns whether it did. */
        enemyBreak: function(p, x, y) {
            const done = this.canAfford(p) && this.canBreakBarrier(p, x, y);
            if (done) {
                const known = this.secretKnownTo(p, x, y), b = this.barrierAt(x, y);
                if (known) {
                    this.findSecret(known, p);
                } else if (b.solid) {
                    this.damageWall(b.target, p);
                } else {
                    this.damageFixture(b.target, p);
                }
                this.spend(p);
            }
            return done;
        },
        
        // How many actions it takes to reach a player piece from every cell within `radius`,
        // keeping off active harm tiles (other pieces are ignored since they move); with
        // risk ((x, y) => tenths of a step a step onto it costs more, Infinity where it can't
        // go: see Risks.riskStepCost; Maynard, 12-12), by that instead of harm. A step
        // is an action times its cost (see stepCost: the moveCost of the cell it steps onto,
        // so dear going counts more, times its climb), and a jump (see jumpOffsets) counts 2
        // (an action, and the points its exhaustion costs: about as much again), so it's no
        // quicker than walking, but it can cross holes, and what's in the way that's no taller
        // than jumpHeight (meters: Maynard, 12-22, see jumpTop; none, if not given), landing no more
        // than a step higher or lower (see Movement.jumpCells). For jumpers that vault (see
        // Vaulting.js), jumpHeight is {high, far, over} (see SquadAI.jumpOf): theirs go far
        // hexes further, or over what's over times as high, an action dearer, as they can't
        // again for a while. With openDoors, a door a step would open (see
        // Fixtures.stepOpens) counts as a cell it can go on, an action dearer (the step that
        // opens it). With breakers (enemy pieces), a barrier (see barrierAt) one of them
        // could break counts as a cell it can go on, as many actions dearer as the hits the
        // best of them would take to break it (see meanDamageThrough). Not a climb up onto
        // ground that can't be climbed (see climbableAt), as much as a step up as any of
        // breakers takes without climbing (or the fallback species'). A safe map's cells
        // (see GameMap: safe) are kept out of it, a source there and all: enemies don't go
        // in, or after what's there. With to ({cells ([{x, y}]), over}), only till it's known how
        // far each of those is, and over more (what's further is left out): all that's needed
        // for pieces there to go by it. known, the cells (a Set of their keys) whose secrets they
        // know of (see Secrets.js), or null: they can go through those, an action dearer, as
        // through a door. Worked out in tenths, so it can go by whole numbers,
        // and given in actions.
        distanceField: function(sources, radius = 30, openDoors = false, breakers = [], risk = null, jumpHeight = 0, to = null, known = null) {
            const {high:jumpHigh, far:vaultFar, over:vaultOver} = typeof jumpHeight === 'number' ? {high:jumpHeight, far:0, over:1} : jumpHeight;
            const anySafe = this.world.maps.some(m => m?.safe),
                kept = (x, y) => anySafe && !!this.world.mapAt(x, y)?.safe;
            if (anySafe) sources = sources.filter(p => !kept(p.x, p.y));
            // Each cell's numeric key (see keysNear) is used while searching, and what's on
            // it looked up only once, so the search makes as little as it can.
            const {key:numKey} = keysNear(sources[0]?.x ?? 0, sources[0]?.y ?? 0),
                OPEN = 1,
                SOLID = 2,
                BARRIER = 3, // (open to steps, at a cost)
                TENTHS = 10,
                // The hits the best of breakers would take to break barrier b, or Infinity
                hitsFor = new Map(), // dr -> the best of breakers' mean damage through it
                // (Something hidden that they know the way through: see known)
                HIDDEN = {hidden:true},
                hides = known ? (x, y) => known.has(this.key(x, y)) : () => false,
                hitsTo = b => {
                    if (b === HIDDEN) return 1;
                    if (!hitsFor.has(b.dr)) {
                        hitsFor.set(b.dr, Math.max(0, ...breakers.map(p => this.meanDamageThrough(p, b.dr))));
                    }
                    const mean = hitsFor.get(b.dr);
                    return mean > 0 ? Math.ceil(b.hp / mean) : Infinity;
                },
                far = radius * TENTHS,
                dist = new Map(),     // numeric key -> distance, in tenths
                // (The most a jump lands above or below where it starts, in steps: the most
                // any of breakers steps without climbing, or the fallback species', with none)
                jumpRise = Math.round(Math.max(...breakers.map(p => this.stepHeightOf(p)),
                    breakers.length ? 0 : this.stepHeightOf(null)) * STEPS),
                // What each cell is: OPEN (open and not harm you know of), SOLID, BARRIER or 0,
                // plus 4 times how high a piece stands on it (see standingTop; an open cell
                // is open ground), so one look gives both (info & 3, and info >> 2)
                infos = new Map(),    // numeric key -> its info
                infoAt = (x, y) => {
                    const nk = numKey(x, y);
                    let v = infos.get(nk);
                    if (v === undefined) {
                        const out = kept(x, y),
                            hidden = !out && hides(x, y),
                            top = out || hidden ? null : this.openTop(x, y),
                            barrier = hidden ? HIDDEN : breakers.length && top === null && !out ? this.barrierAt(x, y) : null,
                            kind = out ? SOLID :
                                top !== null ? ((risk ? risk(x, y) === Infinity : this.isHarm(x, y)) ? 0 : OPEN) :
                                openDoors && this.stepOpens(x, y) ? OPEN :
                                barrier && hitsTo(barrier) < Infinity ? BARRIER :
                                this.isWall(x, y) || this.columnOf(this.terrainAt(x, y)) || this.fixtureBlocks(x, y) ? SOLID : 0;
                        // (A door a step would open: on open ground)
                        infos.set(nk, v = kind + 4 * (kind !== OPEN ? 0 : top ?? this.terrainAt(x, y)?.top ?? 0));
                    }
                    return v;
                },
                kindAt = (x, y) => infoAt(x, y) & 3,
                buckets = [], // the cells reached, by distance: [x, y, x, y, ...]
                // Cell (nx, ny), from which a step onto one, (x, y), d from the sources goes up or
                // down to its height, top (down, only to surface, a liquid's on it, in steps:
                // see Swimming.climbRiseOf; they keep off where they'd swim), and costs onto
                // (times its climb: not rounded) and
                // added (see below; flat, all of it, with no climb; upMost, the most it can be
                // up), if that's nearer than it's
                // been reached yet (no step costs less than a tenth, so what was reached no
                // further than that isn't looked at again) and a step can go from it
                stepFrom = (nx, ny, x, y, d, top, onto, added, flat, surface, upMost) => {
                    const nk = numKey(nx, ny), was = dist.get(nk);
                    if (was <= d + 1) return;
                    const n = infoAt(nx, ny), k = n & 3;
                    if (k !== OPEN && k !== BARRIER) return;
                    let rise = top < (n >> 2) ? Math.min(0, surface - (n >> 2)) : top - (n >> 2);
                    // (By a ladder, what's left of it: see Ladders.js)
                    if (Math.abs(rise) >= LADDERED) rise = Math.round(STEPS * this.ladderCut(rise / STEPS, nx, ny, x, y));
                    if (rise > upMost) return;
                    const step = rise ? Math.max(1, Math.round(onto * this.climbFactor(rise / STEPS))) + added : flat,
                        next = d + step;
                    if (next <= far && !(was <= next)) {
                        dist.set(nk, next);
                        (buckets[next] ??= []).push(nx, ny);
                    }
                },
                // Cell (jx, jy), from which a jump (2 actions) lands on a cell d from the
                // sources at height top: as stepFrom, if it's no more than a step higher or
                // lower
                jumpFrom = (jx, jy, d, top, hazard = 0, actions = 2) => {
                    const nk = numKey(jx, jy), was = dist.get(nk), next = d + actions * TENTHS + hazard;
                    if (next > far || was <= next) return;
                    const n = infoAt(jx, jy), k = n & 3;
                    if ((k === OPEN || k === BARRIER) && Math.abs((n >> 2) - top) <= jumpRise) {
                        dist.set(nk, next);
                        (buckets[next] ??= []).push(jx, jy);
                    }
                },
                // The steps, as [dx, dy, ...], and the jumps, as [dx, dy, ox1, oy1, ox2, oy2,
                // ...] (the second cell jumped over the same as the first for a straight jump).
                steps = pkg.hex.dirs.flat(),
                jumpSteps = this.jumpOffsets().flatMap(({dx, dy, over}) => [dx, dy, ...over[0], ...(over[1] ?? over[0])]),
                // How high a jump over (x, y), of kind k, has to go, in steps (see jumpTop;
                // each cell's worked out once), and whether one from (jx, jy) goes over it
                tops = new Map(),
                topAt = (x, y) => {
                    const nk = numKey(x, y);
                    let v = tops.get(nk);
                    if (v === undefined) tops.set(nk, v = kept(x, y) ? Infinity : this.jumpTop(x, y));
                    return v;
                },
                high = jumpHigh > 0 ? jumpHigh * STEPS + 1e-6 : 0,
                clears = (k, x, y, jx, jy, high) => {
                    if (k !== SOLID && k !== BARRIER) return true;
                    if (!high) return false;
                    const from = infoAt(jx, jy);
                    return (from & 3) === OPEN && topAt(x, y) + this.world.liftTo(jx, x) - (from >> 2) <= high;
                },
                // A jump from (jx, jy) over one or the other of two cells, of kinds ka and kb: how
                // many actions it's counted as (one more, a vault), or 0 if it can't be made
                jumpCost = (ka, ax, ay, kb, bx, by, jx, jy) => {
                    const over = h => clears(ka, ax, ay, jx, jy, h) || clears(kb, bx, by, jx, jy, h);
                    return over(high) ? 2 : vaultOver > 1 && over(high * vaultOver) ? 3 : 0;
                },
                // Vaults onto (x, y), of 3 hexes or more, over nothing but what can't be walked on
                vaultFrom = (x, y, d, top, hazard) => {
                    for (let n = 3; n <= 2 + vaultFar; n++) {
                        for (const {x:jx, y:jy, over} of this.vaultsFrom(x, y, n)) {
                            if (over.every(step => step.every(([ox, oy]) => kindAt(ox, oy) !== OPEN) &&
                                step.some(([ox, oy]) => clears(kindAt(ox, oy), ox, oy, jx, jy, high * vaultOver)))) {
                                jumpFrom(jx, jy, d, top, hazard, 3);
                            }
                        }
                    }
                };
            for (const p of sources) {
                dist.set(numKey(p.x, p.y), 0);
                (buckets[0] ??= []).push(p.x, p.y);
            }
            const ends = to?.cells.map(c => numKey(c.x, c.y));
            let d = 0;
            for (; d < buckets.length && !ends?.every(k => d > dist.get(k) + TENTHS * to.over); d++) {
                const cells = buckets[d] ?? [];
                for (let i = 0; i < cells.length; i += 2) {
                    const x = cells[i],
                        y = cells[i + 1];
                    // Reached more cheaply since it was put here: skip it.
                    // (Out from your pieces: a piece at the next cell would step onto this one,
                    // so the step's climb is from there to here.)
                    if (dist.get(numKey(x, y)) === d && d < far) {
                        // The step onto it, in tenths: its moveCost (each cell's worked out
                        // once, as it's reached once), times the climb from where it's
                        // stepped from, plus a barrier's hits or a door's opening
                        const info = infoAt(x, y),
                            top = info >> 2,
                            surface = top + (this.liquidOn(x, y)?.mm ?? 0) * STEPS / 1000,
                            barrier = (info & 3) !== BARRIER ? null : hides(x, y) ? HIDDEN : this.barrierAt(x, y),
                            onto = TENTHS * this.moveCostAt(x, y),
                            // (What it costs over that, by risk: a jump onto it too)
                            hazard = risk && (info & 3) === OPEN ? risk(x, y) : 0,
                            added = (barrier ? TENTHS * hitsTo(barrier) : openDoors && !this.isOpen(x, y) ? TENTHS : 0) + hazard,
                            flat = Math.max(1, Math.round(onto)) + added,
                            // (The most it can be up onto it, in steps: no climb, if it can't be
                            // climbed; not at all, if it's a slide, which would take it down
                            // again, see Slides.js)
                            slides = this.slideSpeed(x, y) > 0,
                            upMost = slides ? 0 : this.climbableAt(x, y) ? Infinity : jumpRise;
                        // Only over gaps, as enemies jump (see jumpCells): elsewhere walking is
                        // as quick. One of the cells it goes over has to be low enough (see
                        // Movement.jumpClears).
                        if (this.nearBridge(x, y)) {
                            // (The steps and jumps through a bridge too. Elsewhere, as quick as
                            // can be.)
                            // (Heights here, as they are from there: see World.liftTo)
                            for (const [nx, ny] of this.neighbors(x, y)) {
                                const lift = this.world.liftTo(nx, x);
                                stepFrom(nx, ny, x, y, d, top + lift, onto, added, flat, surface + lift, upMost);
                            }
                            for (const {x:jx, y:jy, over} of this.jumpsFrom(x, y)) {
                                const lift = this.world.liftTo(jx, x), a = over[0], b = over[1] ?? a, ka = kindAt(...a), kb = kindAt(...b);
                                const actions = !slides && ka !== OPEN && kb !== OPEN ? jumpCost(ka, ...a, kb, ...b, jx, jy) : 0;
                                if (actions) jumpFrom(jx, jy, d, top + lift, hazard, actions);
                            }
                        } else {
                            for (let s = 0; s < steps.length; s += 2) {
                                stepFrom(x + steps[s], y + steps[s + 1], x, y, d, top, onto, added, flat, surface, upMost);
                            }
                            for (let j = 0; j < jumpSteps.length; j += 6) {
                                const ax = x + jumpSteps[j + 2], ay = y + jumpSteps[j + 3],
                                    bx = x + jumpSteps[j + 4], by = y + jumpSteps[j + 5],
                                    jx = x + jumpSteps[j], jy = y + jumpSteps[j + 1],
                                    ka = kindAt(ax, ay), kb = kindAt(bx, by);
                                const actions = !slides && ka !== OPEN && kb !== OPEN ? jumpCost(ka, ax, ay, kb, bx, by, jx, jy) : 0;
                                if (actions) jumpFrom(jx, jy, d, top, hazard, actions);
                            }
                        }
                        if (vaultFar > 0) vaultFrom(x, y, d, top, hazard);
                    }
                }
            }
            // As a map from the cells' usual keys (as far as it went).
            const retval = new Map();
            for (let i = 0; i < d; i++) {
                const cells = buckets[i] ?? [];
                for (let j = 0; j < cells.length; j += 2) {
                    const k = this.key(cells[j], cells[j + 1]);
                    if (!retval.has(k)) retval.set(k, i / TENTHS);
                }
            }
            return retval;
        }
    });
})(hc);
