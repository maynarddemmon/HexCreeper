/*  A map in play: a level of the dungeon. What its file says, def ({id, name, rules,
    tileGenerator, spawnGenerator, enemyAI, character, bridges, teleporters,
    fixtures, safe, light, tint, daylight}: a
    map as Maps.js loads it, the parts a game keeps; or null, for a game not in one: see
    Game.NO_MAP), and what's in it now, kept with it:
        slot, origin    where it is in the world (see World, below): its cell (0, 0) is at
                        origin, [slot * MAP_SPACING, 0], and it reaches WORLD_LIMIT from
                        there each way along each axis. Every cell the game has is in the
                        world, by where it is there; what a map's file and its generators
                        say is from its own cell (0, 0) (see MapCells.js).
        rules           its rules: the game's, which every map in it shares (the first's,
                        its file's over their defaults: see Settings.js, Game.rules)
        safe            its file's "safe": true, and no enemy steps or jumps into it, or
                        goes after what's there (see Movement.keptOut): the town
        light           how light it is, 0 (dark) to 1 (daylight), its file's "light" (1 if
                        not given): how far off what's there can be seen (Maynard, 12-30: see
                        Light.js), and how it's drawn (see RenderKit.lightOf), what gives off
                        light pushing back the dark (see RenderShaders.js, GLOW_LIGHT)
        tint            what color that light is (Maynard, 12-29), its file's "tint",
                        "#rrggbb", as [red, green, blue], 0 to 1 each: white if not given
        daylight        its file's "daylight": true, and it's under the sky: lit by the time
                        of day too, its shadows falling from the sun and the moon (see
                        Daytime.js: Maynard, 12-29): the town
        tileGenerator, spawnGenerator, enemyAI   its components (see MapComponent.js),
                        made by the game once the map is its current one
        localizedSpawnGenerator   what gives its creature generators their turns (see
                        LocalizedSpawnGenerator.js), made with them
        terrain, fixtures, ground, board, seenCells   the world's (see World): every map's
        corePath        the cells your core has been on in it, in order (the golden path:
                        see Game.extendCorePath)
        initiativeTurn  the turn your pieces last got initiative in it (see
                        Combat.noticeEnemies)
        seed            what it's made from: null for the game's (the map it began in), or
                        its own (see Game.Maps in play)
        bridges         its level bridges (see Bridges.js: index), from its file's: their
                        cells are always walls of the level_bridge solid (see stampFixed),
                        which nothing else can change or take away
        elevators       its ground that moves up and down (see Elevators.js), from its file's
        teleporters     its teleporters (see Teleporters.js: index), from its file's: their
                        cells are always open ground (not a wall or a hole), with no fixture
                        and nothing on the ground (see stampFixed)
        placedFixtures  the fixtures its file puts at places (see Fixtures.js,
                        parsePlacedFixtures; placeWaiting): [{fixture, place (or bridge: in front of it), own (if
                        anything's its own: a spring's buffer and rate), contents and
                        locked (a chest's, if given), secret (what it's hidden as, if it is: see
                        Secrets.js)}]
        buffers         its buffers, name -> {fluid, ml}: what its springs draw on and its
                        sinks give back to (see Flow.js: Running water; parseBuffers), from
                        its file's, as they are now (saved)
    A game has every map it has been to in play, and one current one (Game.gameMap: see
    Game.js, Maps in play). */
(pkg => {
    'use strict';
    
    /*  Fixture f with what its map's file gives it (own, see parsePlacedFixtures: a
        spring's buffer and rate; an altar's god, to, and sanctified, its state's). f. */
    const ownFixture = (f, {sanctified, ...own}) => {
        Object.assign(f, structuredClone(own));
        if (sanctified !== undefined) f.state = {...f.state, sanctified};
        return f;
    };
    
    /*  A Map (key -> what's there) whose fixed keys (the maps' bridges' and teleporters'
        cells: see World.fixedCells) keep what they must have, whatever else would set or
        delete it there: allows(k, v), whether v can go on fixed key k (nothing, if not
        given); keep(k), whether what's on fixed key k can't be taken away. changed(was, now),
        if given, is called whenever what's on a cell changes, with what was there and what
        is, if it's one put there (see World.version). slotOf(v), if given, is which map's slot
        v is in: then what's in each is kept by itself too (slots: slot -> key -> v), for
        going through one map's without all the rest's (see World.of). noted(k, v), if given, is
        called for each thing put there, loaded ones too, or taken away (with no v): for keeping
        track of some of them (see World.glowing). */
    class Fixed extends Map {
        constructor(fixed, {allows = () => false, keep = () => false, changed = null, slotOf = null, noted = null} = {}) {
            super();
            Object.assign(this, {fixed, allows, keep, changed, slotOf, noted, slots:slotOf ? [] : null});
        }
        
        _put(k, v) {
            if (this.slots) (this.slots[this.slotOf(v)] ??= new Map()).set(k, v);
            this.noted?.(k, v);
            return super.set(k, v);
        }
        
        set(k, v) {
            if (this.fixed.has(k) && !this.allows(k, v)) return this;
            this.changed?.(this.get(k), v);
            return this._put(k, v);
        }
        
        delete(k) {
            if (!this.has(k) || this.fixed.has(k) && this.keep(k)) return false;
            if (this.slots) this.slots[this.slotOf(this.get(k))]?.delete(k);
            super.delete(k);
            this.noted?.(k);
            this.changed?.();
            return true;
        }
        
        clear() {
            if (this.noted) for (const k of this.keys()) this.noted(k);
            super.clear();
            if (this.slots) this.slots.length = 0;
            this.changed?.();
        }
        
        /*  Puts entries ([key, value]) in, as they are: what was saved (see Saving). */
        load(entries) {
            for (const [k, v] of entries) this._put(k, v);
            this.changed?.();
        }
    }
    
    const LIFT_SLOTS = 4096; // (see World.lifts)
    
    // The last world version given (see World.version): every world's are its own.
    let versions = 0;
    
    // Whether sight goes by a cell just the same with terrain record b (or none: plain ground)
    // on it as with a: it's as high, and of the same solid (see Sight.sightTop, seeThrough).
    const looksSame = (a, b) => a?.top === b?.top && a?.solid === b?.solid;
    
    // Whether something in mix ({part:mL}) is a fluid that gives off light (lava).
    const glows = mix => {
        for (const id in mix) {
            const kind = pkg.items.get(id);
            if (kind?.glow && kind.fluid) return true;
        }
        return false;
    };
    
    /*  The world: every map in play, side by side (map in slot n has its cell (0, 0) at (n
        * MAP_SPACING, 0)), and what's on every cell, by its key (a number: see Grid.js,
        cellKey) wherever it is. So a level bridge between two maps is one as between two places
        on one map (see Bridges.js), and what's across one is there to look up as what's here
        is.
            maps        slot -> its map
            terrain     key -> {x, y, solid, top, hp, surface}: what each cell is (see
                        Terrain.js), its map's plain ground where there's none
            glowing     key -> its terrain, of each cell with a fluid on it that gives off light,
                        however little (see Light.js)
            fixtures    key -> {x, y, type, subtype, ...}: what's on open floor (see
                        Fixtures.js)
            ground      key -> {x, y, inventory}: what's on the ground (see Items.js)
            board       key -> the id of the piece there (the pieces themselves are the
                        game's: see Game.pieces)
            seenCells   the keys of the cells that have been in sight (fog of war)
            settling    the keys of the cells with spilled liquid still running or drying
                        (see Flow.js)
            quiet       the streams gone quiet, steady (see Flow.quietSteady): each {slot (its
                        map's), cells (the keys of its cells, which aren't settling), works
                        (the keys of its springs' and drains' cells, which don't work), net
                        ({buffer name:mL} a turn, what its springs and sinks together put
                        into each of its map's buffers, on paper)}
            quietAt     key -> the quiet stream a cell or a spring's or drain's is of
            currents    key -> [x, y]: what ran through a cell in the last turn's flow, mm,
                        the way it went (world units: half of what it gave each cell round
                        it and what each gave it, each the way from the one to the other);
                        a quiet stream's as it was when it went quiet (see Flow.flowStep),
                        for the view (see RenderAir.layBubbles)
            remembered  key -> the terrain record of a cell as your pieces last saw it (null:
                        plain ground), for one out of sight what lies on which has changed
                        since, or its wall (Maynard, 12-20: struck or broken; see
                        Terrain.seenTerrainAt)
            rememberedGround  key -> what lay on a cell's ground as your pieces last saw it
                        ({x, y, inventory}: the things there, not what's in them; nothing
                        there, none), for one out of sight whose ground has changed since
                        (see Items.seenGroundAt)
            rememberedFixtures  key -> the fixture on a cell as your pieces last saw it (a
                        copy, without what's in it; null: none), for one out of sight whose
                        fixture has changed since (Maynard, 12-20: see Fixtures.seenFixtureOn)
            secrets     key -> what's hidden on a cell that isn't what it looks like (Maynard,
                        12-31: see Secrets.js)
            gases       key -> {x, y, parts:{gas id:%}, fallen}: the clouds in the air over
                        cells (see Gases.js)
            bridges     every map's placed bridges: {byId (uid, "map/id" -> bridge), at
                        (key -> {bridge, k})}, as a map's (see Bridges.index); and bySlot
                        (slot -> its map's, [bridge])
            lifts       how much higher one map's ground is, seen from another it's bridged to,
                        than its records say, steps: from its slot * LIFT_SLOTS + the other's
                        (see Bridges.js, lower; liftTo)
            nearBridges the keys of the cells in their rows, or no more than two from one (see
                        Terrain.nearBridge)
            teleporters every map's placed teleporters: key -> teleporter
            fixedCells  the keys of the bridges' and the teleporters' cells (see Fixed)
            probes      profile id -> a piece like one of it would be (see Risks.probeOf)
            fixturesVersion  a number that goes up whenever a fixture's put or taken away
                        (see Fixtures.fixturesToTick)
            version     a number that changes whenever what's on a cell does (its terrain or
                        fixtures, set or deleted: see Fixed; a fixture's state, a bridge
                        joined: see changed), never the same as another world's: for what's
                        worked out from them to know when to work it out again (see
                        Risks.hazardsAt)
            looks       likewise, but only when what's seen may change with it: not when
                        only what lies on a cell does, as running water and spilled blood do
                        all the time (see Sight.cellsInSight) */
    pkg.World = class {
        constructor() {
            const bridgeAt = new Map(), slotOf = v => this.slotAt(v.x);
            this.version = this.looks = ++versions;
            this.maps = [];
            this.fixedCells = new Set();
            this.bridges = {byId:new Map(), at:bridgeAt, bySlot:[]};
            this.lifts = new Map();
            this.nearBridges = new Set();
            this.teleporters = new Map();
            // (A bridge's cell is only ever a wall of the level_bridge solid, which stays; a
            // teleporter's, open ground: see GameMap.classOf)
            const classOf = t => t ? this.mapAt(t.x, t.y)?.classOf(t) : null;
            this.glowing = new Map();
            // (Not by slot too: there's far more of it than of the rest, and it's hardly ever
            // gone through)
            this.terrain = new Fixed(this.fixedCells, {
                allows:(k, t) => bridgeAt.has(k) ? t?.solid === pkg.bridges.BRIDGE_SOLID && classOf(t) === 'wall' :
                    classOf(t) === 'ground',
                keep:k => bridgeAt.has(k),
                changed:(was, now) => this.changed(!now || !looksSame(was, now)),
                noted:(k, t) => {
                    if (t?.mix && glows(t.mix)) this.glowing.set(k, t); else this.glowing.delete(k);
                }
            });
            this.fixturesVersion = 0;
            this.fixtures = new Fixed(this.fixedCells, {
                changed:() => {
                    this.fixturesVersion++;
                    this.changed();
                },
                slotOf
            });
            this.ground = new Fixed(this.fixedCells, {slotOf});
            this.board = new Map();
            this.seenCells = new Set();
            this.settling = new Set();
            this.quiet = new Set();
            this.quietAt = new Map();
            this.currents = new Map();
            this.remembered = new Map();
            this.rememberedGround = new Map();
            this.rememberedFixtures = new Map();
            this.secrets = new Map();
            this.gases = new Map();
            this.probes = new Map();
            this.airs = 0; // (goes up each time what's in the air changes: see Sight.cellsInSight)
        }
        
        /*  What's on a cell has changed (see version): a fixture's state, say; and what's seen
            may have with it (see looks), unless looks is false. */
        changed(looks = true) {
            this.version = ++versions;
            if (looks) this.looks = versions;
        }
        
        /*  The slot of the maps cell (x, y) is among (see above). */
        slotAt(x) {return Math.round(x / pkg.cfg.MAP_SPACING);}
        
        /*  How much higher the ground at x's map is than its records say, for who's at fromX's,
            steps: what to add to a height there to compare it with one here (Maynard, 12-31: see
            Bridges.js, lower). 0 on one map, and nearly always. */
        liftTo(fromX, x) {
            if (!this.lifts.size) return 0;
            const a = this.slotAt(fromX), b = this.slotAt(x);
            return a === b ? 0 : this.lifts.get(a * LIFT_SLOTS + b) ?? 0;
        }
        
        /*  Bridge b has been joined to its twin (see Bridges.join): if the other side's lower
            than it says, so it is from now on. */
        noteLift(b) {
            if (!b.lower) return;
            const a = this.slotAt(b.cells[0].x), c = this.slotAt(b.twin.cells[0].x),
                steps = Math.round(b.lower * pkg.TERRAIN_STEPS_PER_METER);
            this.lifts.set(a * LIFT_SLOTS + c, -steps);
            this.lifts.set(c * LIFT_SLOTS + a, steps);
        }
        
        /*  The map cell (x, y) is in, or null: past its edge (WORLD_LIMIT from its cell (0,
            0)), or where there's none. */
        mapAt(x, y) {
            const {MAP_SPACING, WORLD_LIMIT} = pkg.cfg,
                slot = Math.round(x / MAP_SPACING),
                m = this.maps[slot];
            return m && Math.abs(x - slot * MAP_SPACING) <= WORLD_LIMIT && Math.abs(y) <= WORLD_LIMIT ? m : null;
        }
        
        /*  What of store (one of the above: things with an x and a y) is in map m, in the
            order it was put there. */
        * of(store, m) {
            if (store.slots) {
                yield* store.slots[m.slot]?.values() ?? [];
            } else {
                for (const v of store.values()) if (this.slotAt(v.x) === m.slot) yield v;
            }
        }
        
        /*  Map m's bridge b is placed (see Bridges.index, place): it's the world's. */
        addBridge(m, b) {
            this.bridges.byId.set(b.uid, b);
            (this.bridges.bySlot[m.slot] ??= []).push(b);
            b.cells.forEach((c, k) => {
                const key = pkg.cellKey(c.x, c.y);
                this.bridges.at.set(key, {bridge:b, k});
                this.fixedCells.add(key);
                for (const {x, y} of pkg.hex.disk(c.x, c.y, 2)) this.nearBridges.add(pkg.cellKey(x, y));
            });
        }
        
        /*  Teleporter t is placed (see Teleporters.index, place): it's the world's. */
        addTeleporter(t) {
            const key = pkg.cellKey(t.x, t.y);
            this.teleporters.set(key, t);
            this.fixedCells.add(key);
        }
    };
    
    pkg.GameMap = new JS.Class('GameMap', {
        // Life Cycle //////////////////////////////////////////////////////////
        /*  incoming: the bridges other maps link to on it (see Bridges.incoming); world, the
            world it's in (see World), in slot (the next free one, if not given); rules, the
            game's (see Game.rules), or its own (its file's over their defaults) for the
            first. */
        initialize: function(def, incoming = [], world = new pkg.World(), slot = world.maps.length, rules = null) {
            this.def = def ?? null;
            this.id = def?.id ?? null;
            this.name = def?.name ?? null;
            this.safe = def?.safe === true; // (enemies kept out: see Movement.keptOut)
            this.light = def?.light ?? 1;     // (how light it is)
            this.tint = def?.tint ?? [1, 1, 1];
            this.daylight = def?.daylight === true;
            this.seed = null; // its own seed, or null for the game's (see Game.Maps in play)
            this.world = world;
            this.slot = slot;
            this.origin = [slot * pkg.cfg.MAP_SPACING, 0];
            world.maps[slot] = this;
            this.rules = rules ?? pkg.settings.resolveRules(def?.rules, 'Game');
            this.bridges = pkg.bridges.index([...def?.bridges ?? [], ...incoming], this.id, this.rules, this.origin);
            this.teleporters = pkg.teleporters.index(def?.teleporters ?? [], this.id, this.bridges.at, this.origin);
            this.placedFixtures = def?.fixtures ?? [];
            this.buffers = new Map(Object.entries(def?.buffers ?? {}).map(([name, b]) => [name, {...b}]));
            this.elevators = pkg.elevatorsOf(def?.elevators, this.frame()); // (see Elevators.js)
            for (const b of this.bridges.byId.values()) world.addBridge(this, b);
            for (const t of this.teleporters.at.values()) world.addTeleporter(t);
            this.tileGenerator = this.spawnGenerator = this.localizedSpawnGenerator = this.enemyAI = null;
            this.terrain = world.terrain;
            this.fixtures = world.fixtures;
            this.ground = world.ground;
            this.board = world.board;
            this.seenCells = world.seenCells;
            this.corePath = [[...this.origin]];
            this.initiativeTurn = null;
            this.gust = null; // when it blows next, and where from: {at, from} (see Gusts.js)
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Whether cell (x, y) is in it (see World.mapAt). */
        has: function(x, y) {return this.world.mapAt(x, y) === this;},
        
        /*  What of the world's store (terrain, fixtures or ground) is in it (see World.of). */
        own: function(store) {return this.world.of(store, this);},
        
        /*  Whether its cell (x, y) (in the world) has been made (see
            TileGenerator.isMade): yes, without a tile generator. */
        isMade: function(x, y) {
            const gen = this.tileGenerator, [ox, oy] = this.origin;
            return !gen || gen.isMade(x - ox, y - oy);
        },
        
        /*  How high its bottom and its ceiling are (its tile generator's attrs, in meters,
            or its file's before it has one, as when its bridges are stamped: see stampFixed;
            TERRAIN_BOTTOM and TERRAIN_CEILING without them), in steps (see Terrain.js):
            {bottom, ceiling}. Worked out once for each tile generator it has: it can't change
            under the cells made already (a wall's top is the ceiling it was made with). */
        frame: function() {
            const gen = this.tileGenerator;
            if (!this._frame || this._frame.of !== gen) {
                const a = gen?.attrs ?? this.def?.tileGenerator?.attrs,
                    bottom = Number.isFinite(a?.bottom) ? a.bottom : pkg.TERRAIN_BOTTOM,
                    ceiling = Number.isFinite(a?.ceiling) ? a.ceiling : pkg.TERRAIN_CEILING,
                    steps = pkg.TERRAIN_STEPS_PER_METER;
                this._frame = {bottom:Math.round(bottom * steps), ceiling:Math.round(ceiling * steps), of:gen};
            }
            return this._frame;
        },
        
        /*  How high open ground is made on its cell (x, y) (in the world), in steps: its
            tile generator's relief there (see TileGenerator.reliefAt; from its own seed,
            whichever map's in play: see Game.rngFor), 0 without one. */
        reliefAt: function(x, y) {
            const gen = this.tileGenerator, [ox, oy] = this.origin;
            return gen ? gen.game.withMap(this, () => gen.reliefAt(x - ox, y - oy)) : 0;
        },
        
        /*  What terrain record t (on one of its cells; null: plain ground) makes its cell,
            by its top against its frame (see Terrain.js): 'wall' (at its ceiling), 'hole' (at
            its bottom) or 'ground' (in between). */
        classOf: function(t) {
            const f = this.frame(), top = t?.top ?? 0;
            return top >= f.ceiling ? 'wall' : top <= f.bottom ? 'hole' : 'ground';
        },
        
        /*  Where its place name is (see TileGenerator.parsePlaces), in the world: {x, y}
            (and for a bridge's, from, its first cell, [x, y], and dir), or null (not picked
            yet, or there's no such place). */
        placeOf: function(name) {
            const c = this.tileGenerator?.placeOf(name);
            if (!c) return null;
            const [x, y] = this.mapCells.at(c.x, c.y);
            return c.from ? {x, y, from:this.mapCells.at(...c.from), dir:c.dir} : {x, y};
        },
        
        /*  Its tile generator has picked its place name (see placeOf): what's waiting for
            it goes there (see placeWaiting). */
        placeFound: function(game, name) {this.placeWaiting(game, name);},
        
        /*  Puts the bridges and teleporters waiting for their places (or the one named
            name's) there, once they're picked (see Teleporters.place): a fixed cell, open
            ground, with no fixture and nothing on the ground (see stampFixed). Not on a
            bridge's cell, or one with a teleporter or a piece (with a warning). And the
            fixtures its file puts at places (placedFixtures), each made by game on its
            place's cell, open ground, in place of any other fixture there, unless one of its
            kind's there already (made before, or loaded: an altar a layout made there gets
            its god, to and sanctified state from the file, Maynard, 12-20, if it hasn't
            them; see Prayer.js), or in front of a bridge of its, one on each cell of that that
            opens onto it, facing away (Maynard, 12-30: see Bridges.frontOf); not on a bridge's or a
            teleporter's cell, or under a piece (with a warning). Its cell isn't made by its
            tile generator after (see CavernsCells.makeBlock: a cell with a fixture
            is left as it is). (On loading a game: see Saving.) */
        placeWaiting: function(game, name = null) {
            // Bridges: their rows (from, dir) where the generator made room for them (see
            // Bridges.place), walls of the level_bridge solid, with no fixture; then joined to
            // their twins on maps in play (Game.joinBridges)
            let bridged = false;
            const laid = new Map(); // (each put now: its id -> it, as its file has it)
            for (const b of [...this.bridges.waiting]) {
                const c = name === null || b.place === name ? this.placeOf(b.place) : null;
                if (!c?.from) continue;
                if (!pkg.bridges.place(this.bridges, b, c.from, c.dir)) {
                    console.warn('Map', this.id, 'bridge', b.id, 'left out: its place overlaps another bridge');
                    continue;
                }
                const made = this.bridges.byId.get(b.id);
                this.world.addBridge(this, made);
                laid.set(b.id, b);
                for (const cell of made.cells) {
                    const k = pkg.cellKey(cell.x, cell.y);
                    this.terrain.set(k, game.makeWall(cell.x, cell.y, pkg.bridges.BRIDGE_SOLID, this));
                    this.fixtures.delete(k);
                    this.ground.delete(k);
                }
                bridged = true;
            }
            // (Not while it's being loaded, into a world that isn't the game's yet: see Saving)
            if (bridged && game.world === this.world) game.joinBridges?.();
            for (const t of this.teleporters.byId.values()) {
                const c = t.x === null && (name === null || t.place === name) ? this.placeOf(t.place) : null;
                if (!c) continue;
                const k = pkg.cellKey(c.x, c.y);
                const taken = this.world.bridges.at.has(k) || this.world.teleporters.has(k) || this.board.has(k);
                if (taken || !pkg.teleporters.place(this.teleporters, t, c.x, c.y)) {
                    console.warn('Map', this.id, 'teleporter', t.id, 'left out: its place, (' + k + '), is taken');
                    continue;
                }
                this.world.addTeleporter(t);
                this._openAt(c.x, c.y, game);
                this.fixtures.delete(k);
                this.ground.delete(k);
            }
            // Fixtures at places (see above). Not as a map's loaded: it has those it was left
            // with, and one that's been broken since stays so
            if (game.world !== this.world) return;
            for (const pf of this.placedFixtures) {
                if (pf.bridge) {
                    const b = laid.has(pf.bridge) || name === null ? this.bridges.byId.get(pf.bridge) : null;
                    if (b) {
                        const own = {facing:pkg.bridges.facingOf(b), ...pf.own};
                        for (const c of pkg.bridges.frontOf(b, laid.get(pf.bridge))) this._placeFixture(game, {...pf, own}, c);
                    }
                } else {
                    const c = name === null || pf.place === name ? this.placeOf(pf.place) : null;
                    if (c) this._placeFixture(game, pf, c);
                }
            }
        },
        
        /** @private Puts fixture pf its file has (see parsePlacedFixtures) on cell c ({x, y}),
            made by game (see placeWaiting). */
        _placeFixture: function(game, pf, c) {
            const k = pkg.cellKey(c.x, c.y),
                there = this.fixtures.get(k);
            if (there?.subtype === pf.fixture) {
                if (pf.own?.god !== undefined && there.god === undefined) ownFixture(there, pf.own);
                return;
            }
            if (this.world.bridges.at.has(k) || this.world.teleporters.has(k) || this.board.has(k)) {
                console.warn('Map', this.id, 'fixture', pf.fixture, 'left out: its place, (' + k + '), is taken');
                return;
            }
            // (On a cell that's hidden already, by its layout's legend, it's what's hidden there)
            const secret = this.world.secrets.get(k);
            if (!secret) {
                this._openAt(c.x, c.y, game);
                this.fixtures.delete(k);
            }
            const f = ownFixture(game.makeFixture(c.x, c.y, pf.fixture, game.rngFor('rolls', k, 'placed')), pf.own ?? {});
            // (Its own contents and lock: a cave's hoard, Maynard, 12-24)
            if (pf.contents) game.fillFixture(f, pf.contents, game.rngFor('rolls', k, 'contents'));
            if (pf.locked !== undefined) game.lockFixture(f, pf.locked, game.rngFor('rolls', k, 'lock'));
            if (secret) {
                secret.fixture = f;
            } else {
                this.fixtures.set(k, f);
                if (pf.secret) game.hideCell(c.x, c.y, pf.secret, game.rngFor('rolls', k, 'secret'));
            }
        },
        
        /** @private Cell (x, y) is open ground now, if it wasn't, as high as it's made there (by
            game). */
        _openAt: function(x, y, game) {
            const k = pkg.cellKey(x, y), t = this.terrain.get(k), top = this.reliefAt(x, y);
            if (!t || this.classOf(t) === 'ground') return;
            if (top) this.terrain.set(k, game.makeTerrain(x, y, {top})); else this.terrain.delete(k);
        },
        
        /*  Where teleporter t sends a piece, {x, y}, or null (see Teleporters.destOf). */
        teleporterDest: function(t) {
            return pkg.teleporters.destOf(t, this.teleporters, this.id, name => this.placeOf(name), this.origin);
        },
        
        /*  Makes its bridges' cells walls of the level_bridge solid, made by game (see
            Terrain.makeWall), and leaves its teleporters' cells open ground, with no
            fixture on either: before its terrain is made, so nothing is made there. */
        stampFixed: function(game) {
            for (const k of this.bridges.at.keys()) {
                const [x, y] = pkg.keyCell(k);
                this.terrain.set(k, game.makeWall(x, y, pkg.bridges.BRIDGE_SOLID, this));
            }
            for (const k of this.teleporters.at.keys()) {
                if (this.classOf(this.terrain.get(k)) !== 'ground') this.terrain.delete(k);
            }
        },
        
        /*  Its components, made for game as specs says ({tileGenerator, spawnGenerator,
            enemyAI}, each {type, attrs, state}: state, what it keeps, if any, as its
            exportState gave it; and the tile generator's places, streams, layout and layouts,
            see TileGenerator.parsePlaces, parseStreams, parseLayout, parseLayouts): by
            default, as its file says (Game.NO_MAP's, without one). Throws if one can't be
            made. */
        makeComponents: function(game, specs = this.def ?? pkg.Game.NO_MAP) {
            // (Its cells, in its own coordinates, for them: see MapCells.js)
            this.mapCells = new pkg.MapCells(game, this);
            const make = (Base, c) => {
                const component = Base.make(c?.type, game, c.attrs);
                component.mapCells = this.mapCells;
                if (Base === pkg.TileGenerator) {
                    component.places = c.places ?? {};
                    component.streams = c.streams ?? [];
                    component.layout = c.layout ?? null;
                    component.layouts = c.layouts ?? {};
                    // (Its places for bridges, as long as theirs, running and facing their way:
                    // see TileGenerator.parsePlaces)
                    component.bridgePlaces = Object.fromEntries(this.bridges.waiting
                        .map(b => [b.place, {length:b.length, longer:!!b.longer, face:b.face, dir:b.dir ?? pkg.bridges.dirFor(b.face)}]));
                }
                if (c.state !== undefined) component.importState(c.state);
                return component;
            };
            this.tileGenerator = make(pkg.TileGenerator, specs.tileGenerator);
            this.spawnGenerator = make(pkg.SpawnGenerator, specs.spawnGenerator);
            this.enemyAI = make(pkg.EnemyAI, specs.enemyAI);
            // (Every map's the same, and it keeps nothing: it isn't in its file, or saved)
            this.localizedSpawnGenerator = new pkg.LocalizedSpawnGenerator(game, {});
            this.localizedSpawnGenerator.mapCells = this.mapCells;
        },
        
        /*  Its components as plain data, for saving: see makeComponents. */
        exportComponents: function() {
            const spec = c => ({type:c.type, attrs:{...c.attrs}, state:c.exportState()});
            return {
                tileGenerator:{...spec(this.tileGenerator), places:structuredClone(this.tileGenerator.places ?? {}),
                    streams:structuredClone(this.tileGenerator.streams ?? []),
                    layout:structuredClone(this.tileGenerator.layout ?? null),
                    layouts:structuredClone(this.tileGenerator.layouts ?? {})},
                spawnGenerator:spec(this.spawnGenerator),
                enemyAI:spec(this.enemyAI)
            };
        }
    });
})(hc);
