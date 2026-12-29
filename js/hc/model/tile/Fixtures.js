/*  Fixtures: what sits on the ground of a cell: heals and harms, which do something
    when one of your pieces enters it, and features (barricades, brambles, later doors),
    which may be in the way. Their kinds, from data/environs.json5's "fixtures" (see
    Subtypes.js), and how a game makes, reveals, uses and breaks them (a module included in
    Game).
    
    A cell has its terrain (open ground, or a wall or a hole: see Terrain.js) and at most
    one fixture over it (GameMap.fixtures, key -> fixture), only on a cell you can stand
    on. A fixture is plain data, saved with the game: {x, y, type, subtype, pool,
    magnitude, uses, revealedAt, shown}, and hp and state if its kind has them (see
    makeFixture).
    
    Every kind has a name, a description, a type ("heal", "harm" or "feature",
    which does nothing when entered: what it does, which the rest of the game goes by, e.g.
    pieces keep off harm) and (each optional but pool, which a feature hasn't):
    - revealMode: when the tile shows: "instant" (the default: once its cell is in sight),
      "hidden" (once one of your pieces enters it) or {"proximity":n} (once one of your
      pieces comes within n cells). Once shown it stays shown.
    - pool: what it holds (HP to heal, damage to do): n, {"min","max"} (rolled when
      the tile is made) or "infinite".
    - magnitude: what it gives each piece it affects, each time it's used: n, {"min","max"}
      (rolled when it's made) or "pool" (the default: all that's left). It never gives more
      than is left.
    - showMagnitude: when its magnitude shows, as revealMode; "hidden": once it's used.
    - damage: a harm's damage types, {type:share} (see Damage.js): its magnitude split
      between them by their shares (bludgeoning, if not given), each less the piece's
      resistance and armor (see Harms.harmParts).
    - showPool: whether what's left in it shows (default false).
    - area: which pieces it affects when one of yours enters it: a radius (default 0, just
      the piece on it) or {"radius", "shape"}: "flat" (every piece within the radius
      alike), "ring" (only those exactly the radius away) or "fade" (full at the center,
      less by steps to nothing a cell past the radius). Nearest first, so the pool can run
      out part way.
    - duration: when it's gone: "exhausted" (the default: once its pool is empty, so
      never with an infinite pool), "once" (after it's used once), {"count":n} (after n
      uses) or {"countdown":n} (n turns after it's revealed).
    And, as solids have (see Solids.js), each optional:
    - state: {name:value}, true, false or a number: what each fixture of the kind keeps
      (a door's open, say), starting at these. Its formulas can use these names, and hp
      (what it has left, or 0).
    - composition: the material it's made of: its hardness is the fixture's DR (or
      hardness, if given: Maynard, 12-26, a chest's thick boards and bands), and its
      opacity (times coverage) how much it blocks sight. Without one, it doesn't block
      sight, and has no DR.
    - hp: what it can take (a whole number, at least 1). With hp, it can be attacked, as a
      solid is, when it's in the way; without, it can't be broken.
    - coverage: how much of the cell it fills, 0-100 (default 100), or a formula of its
      state.
    - cover: what it takes off the accuracy of a shot, a throw or a reach past it (0 if
      not given), or a formula of its state (see Attacks.js).
    - stopsGas: whether what's in the air can't get past it (Maynard, 12-23: a shut door),
      a number, above 0 for yes, or a formula of its state (0 if not given): see Gases.js.
    - defense: how hard it is to hit, as a piece's defense (0 if not given), or a formula
      of its state (see Attacks.strikeThing).
    - moveCost: what stepping onto it costs, times its surface's (default 1), or a formula of
      its state: 0 or less, it's in the way, as a solid is (nothing can step onto it, be
      placed or land there, or jump over it).
    - leaves: the surface mix it leaves under it when it's gone, on top of what's there
      (see Terrain.putSurface).
    - destroyInto: the kind of fixture it leaves when it's gone (when it's broken, used up
      or its countdown runs out), revealed if it was.
    - breaksInto: what it leaves on the ground when it's broken (not when it's used up or
      decays), as contents (below): a stalagmite broken off, say. Rolled then.
    - fillColor, borderColor: a feature's colors (any CSS color, or a --variable).
    - height: how tall it stands, meters (0 if not given), or [min, max]: each its own
      (f.height, saved), rolled when it's made, to the nearest 10 cm (a tree; see
      fixtureHeight). The kind's height is then its max.
    - shape: how a feature is drawn (see RenderGL.addFixture), standing on its cell's top as
      high as its height, its sides lit and shaded as a wall's: its footprint "hex" (the
      default: a hexagon inside its cell), "circle", "square", "triangle", "rect" (a box
      along a line across its cell: for one that's orientable, across its facing; else
      along the walls round it, or toward one), "door" (a thin box across its cell along
      the wall it's in, swung back open, a bar behind it barred), "puddle" (a blob as big as its size, its edge its own), or "crack" (Maynard,
      12-11: a jagged line across its cell along a rect's line, zig-zagging like an
      irregular lightning bolt, as thick as its depth in the middle and thinning to points
      at its ends, each its own, by its cell: see RenderCells.footprintsOf).
    - size: how much of its cell its footprint takes (default 0.7: 1, edge to edge); taper,
      how much smaller its top is than its foot (default 0; 1, to a point: a stalagmite);
      depth, how deep a rect is, across its line (default 0.35, of its cell); bands, how
      many bands of its border color go round a rect (default 0: an iron-bound chest's 4).
    - orientable: whether each one faces a way (default false): it then has a facing, 0 to
      5 (an index into hex.dirs), which splits the six cells round it into its front
      (facing and the next direction round), its sides (the next, and the one opposite:
      the wall it's in, for a door) and its back (the two opposite its front).
    - actions: {name:action}: what a piece of yours next to it can do to it (see
      fixtureActions), each an action, for its action points:
      - from: the sides it can be done from: ["front", "back", "side"] (the default: all;
        for one that isn't orientable, it's any side);
      - when: a formula of its state: it can be done only when this isn't 0 (default 1);
      - set: {state name: value}, a number, true or false, or a formula of its state (as
        it was): what doing it changes;
      - onStep: true if a piece of yours stepping into it does this (and stays put),
        rather than anything else a step would do;
      - label: what it's called (default: its name, with a capital).
      It can't be done if it would put the fixture in the way of a piece on it.
    - describe: [{when, text}]: words for its state, shown when you point at it (a door's
      "shut", "barred"): each text whose when (a formula of its state) isn't 0.
    - glow: [{when, color, radius, strength, restless, steady, cycle}]: the light it gives off (Maynard,
      12-22: an altar), the first of them whose when (a formula of its state; always, if
      not given) isn't 0, if any: color, any CSS color, or "god", its god's (see
      Prayer.js), whose formulas can also use far, whether the altar it opens onto is
      sanctified (Maynard, 12-26; see Prayer.hasWay); radius, how far it reaches (meters: a
      cell's one across; 2 if not given); strength (0.6 if not given; 1's bright); restless, whether it writhes, reaching out
      unevenly, in place of a slow swell; steady, whether it does neither (so the board
      isn't drawn over and over for it); cycle, [least, most] turns (Maynard, 12-23: the
      Obsidian Passages' crystals): it waxes and wanes, from dark to its full strength and
      back, over a number of turns between those, each one's its own, from its cell, as is
      where it starts (see pkg.glowLevel). It pushes back the dark on a dark map (see
      GameMap.light), only for looks: it doesn't count for sight (see glowOf, RenderGL.js).
      One with a discharge (below) that's spent is dark, its light coming back as it's
      nearer ready.
    - discharge: what it does to what comes near it (Maynard, 12-23: the Crystal Caverns'
      crystals), {damage, within, range, by, accuracy, cooldown, pours, fuse, color}: see
      Discharges.js. It needs a state "spent" (false), or with a fuse, "lit" and hp.
    - inventory: if things can be put in it (a container: a chest, a table): {capacity,
      weight, volume}, the most it can hold, each without limit if not given (see
      Items.js). Your pieces can get at what's in one on their cell or next to it.
    - contents: what one starts with, as an enemy profile's items (item kind ids, or
      {"kind":id, "count":n or [min, max]}, rolled when it's made).
    - takesLoot: whether it has what its map's file gives such (its "loot", a list as
      contents are) besides (a chest: Maynard, 12-24; see addLoot).
    - access: a formula of its state: what's in it can be got at only when this isn't 0
      (default 1: a chest has to be open).
    When a container is gone, what was in it falls on the ground where it was.
    - decay: if it decays, when and into what fixture (see Decayable.js): it's gone as if
      broken (see removeFixture), what it decays into (if anything) in its place.
    - lock: {"chance", "difficulty":[min, max]}: chance % of them are made locked (its
      state's "locked", which it must have, true; lockDifficulty, rolled from the range,
      saved): see SkillUses.js, Lockpicking. Its actions' whens say what being locked
      stops (opening).
    - harvest: {"difficulty", "items", "regrow":[min, max]}: what can be harvested from it
      while its state's "grown" (which it must have) is true: see SkillUses.js, Harvesting.
      It regrows when it's due (regrowAt, saved: on the schedule, see Schedule.js).
    - spores: {"gas", "perDamage"}: each blow that damages it releases perDamage % of gas
      (a kind of gas: see Gases.js) for each point of damage it does (no more than it had
      left), round its cell (a puffball fungus).
    - emits: {"gas", "amount", "every", "lasts", "upTo"}: it gives off amount % of gas over its cell at
      each turn's end (Maynard, 12-23: a steam vent), or with every ([least, most] turns),
      for lasts turns (1 if not given) of each so many, each one's its own number of them, from
      its cell, as is where it starts; the turn before, a little, for a warning (see
      emitting, Gases.js). With upTo, only so much as makes it upTo % there, and it's that
      to begin with (Maynard, 12-23: a fire that's kept in: "it's fuel gets automatically
      refilled").
    - blows: {"push":n}: a steady wind, blowing the way it faces (it must be orientable), and
      lifts: {"every":[on, off]}: an updraft, over a hole (Maynard, 12-23): see Winds.js.
    - signs: [{"text", "orientation", "height", "color"}]: it's a post with signs on it
      (Maynard, 12-24), these, or each fixture's own in their place ([]: only those); it's as
      tall as the tallest: see Signs.js.
    - workshop: [skill ids]: next to it, what those skills repair is repaired without a
      kit, from broken and up to perfect (a forge: see Repair.js).
    - shop: {"restock", "buys", "specials"}: it's a shop (a store's counter: see Trade.js), and needs
      an inventory. What's in it is its stock, its contents, new (not worn), rolled when
      it's made and again every restock turns (restockAt, saved: on the schedule, see
      Schedule.js),
      dropping what was there. It can't be got at but by buying (nothing in it taken,
      eaten, drunk or filled from, nothing put in it but by selling). buys: the item
      categories it buys (see items.json5: itemCategories), or subcategories ("material.ore"). specials: a list of items
      (none, if not given), rolled with its stock, that it shows only to a few
      (item.special: see Trade.stockFor).
    - forHire: {"people", "here", "away", "names"}: it's a board of adventurers for hire
      (Maynard, 12-26: see Recruits.js): how many there are in all, here or away, how many
      turns each stays here and stays away, [min, max] each, and the names they're given.
    - keeper: {"name", "species", "background", "level", "says", "mends"}: somebody's always by it,
      to talk to, who mends things for gold (Maynard, 12-28: see Keepers.js).
    - holds: {"fluid", "capacity", "refill"}: it holds a liquid (a font, a basin): made
      full, capacity mL of fluid (a fluid's item id), it fills back up refill mL a turn
      (default 0: see tickFixtures). What's in it (its liquid, {fluid:mL}, saved) is a
      fluid source your pieces next to it can drink from and fill flasks from (see
      Flasks.fluidAt), drawn on its top (see RenderGL.addFixture).
    - offerings: [fluid ids]: what it takes in, poured out or wrung out onto its cell by
      one of your pieces (an altar, blood: Maynard, 12-12): each of those fluids goes into
      it (its offered, {fluid:mL}, saved), not onto the ground, where the rest of what's
      poured lies (see offerAt).
    - portal: {"turns":[min, max], "sanctify":{fluid:mL}}: it's an altar (Maynard, 12-20:
      see Prayer.js), which praying to its god opens onto another (its to), for a while:
      turns rolled each time. It needs a state "sanctified" and "open" (both true or false).
      It's sanctified once that much of each fluid has been offered on it (see offerAt:
      the altar, 50 mL of blood), or from the start (its map's file: see
      parsePlacedFixtures). Each one's god and to are its own (f.god, f.to), from its
      map's file.
    - spring, drain: {"rate"}: it's a generator (a spring: it puts up to rate mL of its
      buffer's fluid on its cell a turn, as much as its buffer has) or a sink (a drain: it
      takes up to rate mL a turn of what lies on its cell: what's of its buffer's fluid
      into its buffer, the rest into its map's other buffers, see Flow.bufferInto), a
      buffer being one of its map's (see Flow.js: Running water). Which buffer, and its
      rate if not its kind's, are the fixture's own (f.buffer, f.rate: what the map's file
      gives it, see parsePlacedFixtures).
    - spawner: {"spawns", "spawnRate", "maxSpawned", "maxActive", "spawnDistance",
      "wanderRange", "aggroRange", "protectGenerator", "activeRange", "destroyXp",
      "xpProgression", "free", "crumbles"}: it's a creature generator (Maynard, 12-11, after Gauntlet's: see
      LocalizedSpawnGenerator.js), making enemies near it while one of your pieces is near,
      till it's broken. spawns: an enemy
      or group id (see Enemies.js), or {id:weight} to pick one from each time, or a list of
      ids, taken in turn, over and over; spawnRate:
      the turns between them (default 4), [least, most], rolled each time, or a formula of spawnCount (how many it's made),
      activeCount (how many of them are alive) and level (your highest piece's level);
      maxSpawned, the most it makes (default 0: no limit; [least, most], rolled for
      each); maxActive, the most of them
      alive at once (default 3; 0, no limit: it waits till one's dead); spawnDistance
      ([min, max], default [0, 1]): how far from it they come up; wanderRange ([3, 6])
      and aggroRange ([8, 12]): how far from it each wanders, with none of your pieces to
      go after, and how far from it one of yours can be for it to go after it (each rolled
      from the range for each, see Spawners.js); protectGenerator (0 to 100, default 50):
      how many in a hundred of them guard it (go after what threatens it, however far);
      activeRange (default 15): how near it one of your pieces has to be for it to make
      any; destroyXp (default 0), the xp the piece of yours that breaks it gets, if it isn't spent; and
      xpProgression (default "xp * 0.75 ^ spawnCount"), a formula of xp (what an enemy it
      spawns is worth, as its kind says: see Characters.js) and spawnCount (how many it
      made before that one: 0 for the first) for what that one's worth, in xp points (not
      below 0), so one can't be farmed; and free (default false): it makes them wherever
      your pieces are on its map, and they roam it (Maynard, 12-27: the Skarumam's; its
      ranges are nothing to it); and crumbles (default true if it's free, else false):
      it's gone once it's made its last, else it stands there spent, making no more, and
      can still be broken (Maynard, 12-28). A step of yours into one in the way attacks it
      (see Movement.boardView: target), as into an enemy; enemies don't break it (see
      Terrain.barrierAt).
    - ramp: true for a ramp or a bridge (a ramp whose ends are within a step or so of each
      other; it must be orientable): a deck a piece stands on, over whatever's under it (a
      hole, a liquid, mud: what it steps onto is the deck, see Terrain.moveCostAt, and it's
      in a liquid only as far as that's over the deck, see Swimming.liquidOn), running from
      its low end, the edge its facing is toward, up to its high end, the opposite edge.
      Each has its own heights, f.low and f.high (steps from its map's base). A piece
      steps onto it, or off it, across its low end at its low height, its high end at its
      high, a side halfway between (see rampEdgeTop, Terrain.riseOf), and stands on it
      halfway (see rampTop); moving along a row of them (see rampChain) is level. It needs
      something to rest on at both ends of its row (see rampSupported; at one, with
      overhang: true: a bridge whose middle's fallen in, what's left running out over the
      drop from its bank; Maynard, 12-23): when one of a row's
      is gone, broken or burnt, any of the rest left without is gone too, and a piece on one
      that's gone falls to what's under it (see rampFell), into a hole to its death.
      Drawn as a deck across its cell (see RenderGL.addDeck), deckLines lines across
      it (planks, blocks: default 4).
    
    Heals heal your pieces (what the piece doesn't need stays in the heal); harms damage any piece. Only your pieces set them off,
    by entering their cell: a step, being carried, a jump, a swap or being placed there.
    (Gold lies on the ground, as anything can: see Items.js, Collect.js.) */
(pkg => {
    'use strict';
    
    const {
            Subtypes, Items:{parseLimits, parseItemList}, Decayable:{parseDecay},
            FIXTURE_HEAL, FIXTURE_HARM, FIXTURE_FEATURE, FIXTURE_TYPES,
            TERRAIN_STEPS_PER_METER, DAMAGE_BLUDGEONING,
            isNatNum, isIntOfAtLeast, clamp, rollBetween,
            check, Parts
        } = pkg,
        {optString, optPercent, num, nonNeg, pos} = check,
        {I18N:{get:i18n}} = myt,
        
        SHAPES = ['flat', 'ring', 'fade'],
        // (What a spawner's spawnRate can be a formula of, and its xpProgression: see
        // spawner)
        SPAWNER_VARS = ['spawnCount', 'activeCount', 'level'],
        SPAWN_XP_VARS = ['xp', 'spawnCount'],
        RAMP_REST = 3, // how far below a ramp's end, at most, ground past it holds it up (steps: see rampSupported)
        HISS = 0.1, // how much of what it gives off a vent lets out the turn before it blows (see emits)
        CONTENTS_WORN = [25, 100], // what wears in a fixture starts at (see Durability.js)
        // (How a feature can be drawn: see shape, above)
        FEATURE_SHAPES = ['hex', 'circle', 'square', 'triangle', 'rect', 'door', 'crack', 'puddle'],
        
        // When a tile or its magnitude shows: {mode:"instant" | "hidden" | "proximity", range}.
        parseShow = v => {
            let show = null;
            if (v === undefined || v === 'instant') {
                show = {mode:'instant', range:0};
            } else if (v === 'hidden') {
                show = {mode:'hidden', range:0};
            } else if (isNatNum(v?.proximity)) {
                show = {mode:'proximity', range:v.proximity};
            }
            return show;
        },
        
        // n or {min, max}, as {min, max}.
        parseRange = v => {
            let range = null;
            if (isNatNum(v)) {
                range = {min:v, max:v};
            } else if (isNatNum(v?.min) && isIntOfAtLeast(v?.max, v.min)) {
                range = {min:v.min, max:v.max};
            }
            return range;
        },
        
        // {radius, shape}
        parseArea = v => {
            let area = null;
            if (v === undefined) {
                area = {radius:0, shape:'flat'};
            } else if (isNatNum(v)) {
                area = {radius:v, shape:'flat'};
            } else if (isNatNum(v?.radius) && (v.shape === undefined || SHAPES.includes(v.shape))) {
                area = {radius:v.radius, shape:v.shape ?? 'flat'};
            }
            return area;
        },
        
        // {mode:"exhausted" | "once" | "count" | "countdown", n}
        parseDuration = v => {
            let duration = null;
            if (v === undefined || v === 'exhausted') {
                duration = {mode:'exhausted', n:0};
            } else if (v === 'once') {
                duration = {mode:'once', n:1};
            } else if (isIntOfAtLeast(v?.count, 1)) {
                duration = {mode:'count', n:v.count};
            } else if (isIntOfAtLeast(v?.countdown, 1)) {
                duration = {mode:'countdown', n:v.countdown};
            }
            return duration;
        },
        
        // {name:value}: true, false or numbers (none named hp), or null.
        parseState = v => v === undefined ? {} :
            v !== null && typeof v === 'object' && !Array.isArray(v) && !Object.hasOwn(v, 'hp') &&
            Object.values(v).every(s => typeof s === 'boolean' || Number.isFinite(s)) ? {...v} : null,
        
        // A number, or a formula (text) of names; def if not given; undefined if neither.
        parseFormula = (v, def, names) => v === undefined ? def : Number.isFinite(v) ? v :
            typeof v === 'string' && !pkg.attrs.formulaProblem(v, names) ? v : undefined,
        
        SIDES = ['front', 'back', 'side'],
        
        // {name:{from, when, set, onStep, label}}, as above, or null if any doesn't make
        // sense (state: the kind's; names: its formulas' variables).
        parseActions = (v, state, names) => {
            let actions = v === undefined ? {} : null;
            if (v !== null && typeof v === 'object' && !Array.isArray(v)) {
                actions = {};
                for (const [name, a] of Object.entries(v)) {
                    const from = a?.from ?? SIDES,
                        when = parseFormula(a?.when, 1, names),
                        set = a?.set ?? {},
                        ok = Array.isArray(from) && from.every(s => SIDES.includes(s)) && when !== undefined &&
                            set !== null && typeof set === 'object' && !Array.isArray(set) &&
                            Object.entries(set).every(([k, s]) => Object.hasOwn(state, k) && (typeof s === 'boolean' || parseFormula(s, 0, names) !== undefined)) &&
                            (a.onStep === undefined || typeof a.onStep === 'boolean') && optString(a.label);
                    if (ok) {
                        actions[name] = {from, when, set, onStep:a.onStep ?? false, label:a.label || name[0].toUpperCase() + name.slice(1)};
                    } else {
                        actions = null;
                        break;
                    }
                }
            }
            return actions;
        },
        
        // [{when, text}], as above, or null if any doesn't make sense.
        parseDescribe = (v, names) => v === undefined ? [] : Array.isArray(v) &&
            v.every(d => d !== null && typeof d === 'object' && typeof d.text === 'string' && d.text && parseFormula(d.when, 1, names) !== undefined) ?
            v.map(d => ({when:parseFormula(d.when, 1, names), text:d.text})) : null,
        
        // [{when, color, radius, strength, restless}], as above, or null if any doesn't make
        // sense.
        parseGlow = (v, names) => {
            const list = (v === undefined ? [] : Array.isArray(v) ? v : [v]).map(g => {
                const {color, radius = 2, strength = 0.6, restless = false, steady = false, cycle = null} = pkg.isObj(g) ? g : {},
                    when = pkg.isObj(g) ? parseFormula(g.when, 1, names) : undefined;
                return when !== undefined && optString(color) && !!color && num(radius) && radius > 0 && num(strength) && strength >= 0 &&
                    typeof restless === 'boolean' && typeof steady === 'boolean' &&
                    (cycle === null || Array.isArray(cycle) && cycle.length === 2 && cycle.every(isNatNum) && cycle[0] >= 1 && cycle[0] <= cycle[1]) ?
                    {when, color, radius, strength, restless, steady, cycle} : null;
            });
            return list.includes(null) ? null : list;
        },
        
        /*  A kind's lock (see lock), {chance, difficulty:{min, max}}: null without one,
            undefined if it doesn't make sense. */
        parseLock = v => v === undefined ? null : isNatNum(v?.chance) && optPercent(v.chance) && parseSpan(v.difficulty) ?
            {chance:v.chance, difficulty:parseSpan(v.difficulty)} : undefined,
        
        /*  A kind's harvest (see harvest), {difficulty, items, regrow:{min, max}}: null
            without one, undefined if it doesn't make sense. */
        parseHarvest = v => v === undefined ? null :
            isNatNum(v?.difficulty) && parseItemList(v.items) && parseSpan(v.regrow) ?
                {difficulty:v.difficulty, items:parseItemList(v.items), regrow:parseSpan(v.regrow)} : undefined,
        
        /*  A kind's spores (see spores), {gas, perDamage}: null without them, undefined if
            they don't make sense (a gas that isn't known is warned of once the data's in:
            see Maps.js). */
        parseSpores = v => v === undefined ? null :
            typeof v?.gas === 'string' && !!v.gas && Number.isFinite(v.perDamage) && v.perDamage > 0 ?
                {gas:v.gas, perDamage:v.perDamage} : undefined,
        
        /*  A kind's emits (see emits), {gas, amount, every, lasts, upTo}: null without it, undefined
            if it doesn't make sense (a gas that isn't known is warned of: see Maps.js). */
        parseEmits = v => {
            if (v === undefined) return null;
            const {gas, amount, every = null, lasts = 1, upTo = null} = pkg.isObj(v) ? v : {};
            return typeof gas === 'string' && !!gas && Number.isFinite(amount) && amount > 0 && isIntOfAtLeast(lasts, 1) &&
                (upTo === null || (Number.isFinite(upTo) && upTo > 0 && upTo <= 100 && every === null)) &&
                (every === null || (Array.isArray(every) && every.length === 2 && every.every(n => isIntOfAtLeast(n, lasts + 1)) && every[0] <= every[1])) ?
                {gas, amount, every:every && [...every], lasts, upTo} : undefined;
        },
        
        /*  A kind's holds (see holds), {fluid, capacity, refill}: null without it,
            undefined if it doesn't make sense (a fluid that isn't known is warned of once
            the data's in: see Maps.js). */
        parseHolds = v => v === undefined ? null :
            typeof v?.fluid === 'string' && !!v.fluid && Number.isFinite(v.capacity) && v.capacity > 0 &&
            (v.refill === undefined || (Number.isFinite(v.refill) && v.refill >= 0)) ?
                {fluid:v.fluid, capacity:v.capacity, refill:v.refill ?? 0} : undefined,
        
        // (Its offerings: see above; a fluid that isn't known is warned of once the data's
        // in, see Maps.js)
        parseOfferings = v => v === undefined ? null :
            Array.isArray(v) && v.length && v.every(id => typeof id === 'string' && !!id) ? [...new Set(v)] : undefined,
        
        // (An altar's portal: see above)
        parsePortal = v => v === undefined ? null :
            parseSpan(v?.turns) && v.turns[0] >= 1 && pkg.isObj(v.sanctify) && Object.keys(v.sanctify).length &&
            Object.values(v.sanctify).every(ml => Number.isFinite(ml) && ml > 0) ?
                {turns:parseSpan(v.turns), sanctify:{...v.sanctify}} : undefined,
        
        // (A shop's: see above)
        parseShop = v => v === undefined ? null :
            isIntOfAtLeast(v?.restock, 1) && Array.isArray(v.buys) && v.buys.every(c => optString(c) && !!c) &&
            pkg.Items.parseItemList(v.specials) ?
                {restock:v.restock, buys:[...v.buys], specials:pkg.Items.parseItemList(v.specials)} : undefined,
        
        // (A board's of adventurers for hire: see above)
        parseForHire = v => v === undefined ? null :
            isIntOfAtLeast(v?.people, 1) && [v.here, v.away].every(s => parseSpan(s)?.min >= 1) &&
            Array.isArray(v.names) && v.names.length && v.names.every(s => optString(s) && !!s) ?
                {people:v.people, here:parseSpan(v.here), away:parseSpan(v.away), names:[...v.names]} : undefined,
        
        // (A spring's or a drain's: see above)
        parseFlow = v => v === undefined ? null : pkg.isObj(v) && nonNeg(v.rate ?? 0) ?
            {rate:v.rate ?? 0} : undefined,
        
        /*  A kind's spawner (see spawner), {spawns:{id:weight}, inTurn (the list, if
            it's one, or null), spawnRate (a number, {min, max} or a
            formula of SPAWNER_VARS), maxSpawned, free, crumbles, maxActive, spawnDistance,
            wanderRange, aggroRange ({min, max} each), protectGenerator, activeRange, destroyXp,
            xpProgression (a number or a formula of SPAWN_XP_VARS)}, with the defaults:
            null without one, undefined if it doesn't make sense (an enemy or group that
            isn't known is warned of once the data's in: see Maps.js). */
        parseSpawner = v => {
            if (v === undefined) return null;
            if (!pkg.isObj(v)) return undefined;
            const inTurn = Array.isArray(v.spawns) && v.spawns.length > 0 && v.spawns.every(id => typeof id === 'string' && !!id) ? [...v.spawns] : null,
                spawns = inTurn ? Object.fromEntries(inTurn.map(id => [id, 1])) : typeof v.spawns === 'string' && !!v.spawns ? {[v.spawns]:1} :
                    pkg.isObj(v.spawns) && Object.values(v.spawns).some(w => w > 0) &&
                    Object.values(v.spawns).every(w => Number.isFinite(w) && w >= 0) ? {...v.spawns} : null,
                span = (s, min, max) => s === undefined ? {min, max} : parseSpan(s),
                out = {
                    spawns, inTurn,
                    spawnRate:Array.isArray(v.spawnRate) ? parseSpan(v.spawnRate) ?? undefined : parseFormula(v.spawnRate, 4, SPAWNER_VARS),
                    maxSpawned:Array.isArray(v.maxSpawned) ? parseSpan(v.maxSpawned) : v.maxSpawned ?? 0,
                    free:v.free ?? false,
                    crumbles:v.crumbles ?? v.free ?? false,
                    maxActive:v.maxActive ?? 3,
                    spawnDistance:span(v.spawnDistance, 0, 1),
                    wanderRange:span(v.wanderRange, 3, 6),
                    aggroRange:span(v.aggroRange, 8, 12),
                    protectGenerator:v.protectGenerator ?? 50,
                    activeRange:v.activeRange ?? 15,
                    destroyXp:v.destroyXp ?? 0,
                    xpProgression:parseFormula(v.xpProgression, 'xp * 0.75 ^ spawnCount', SPAWN_XP_VARS)
                };
            return spawns && out.spawnRate !== undefined && (isNatNum(out.maxSpawned) || !!out.maxSpawned?.min) && isNatNum(out.maxActive) && typeof out.free === 'boolean' && typeof out.crumbles === 'boolean' &&
                out.spawnDistance && out.wanderRange && out.aggroRange && isNatNum(out.protectGenerator) &&
                out.protectGenerator <= 100 && isIntOfAtLeast(out.activeRange, 1) && nonNeg(out.destroyXp) &&
                out.xpProgression !== undefined ? out : undefined;
        },
        
        // [min, max] as {min, max}, or null.
        parseSpan = v => Array.isArray(v) && v.length === 2 && isNatNum(v[0]) && isIntOfAtLeast(v[1], v[0]) ?
            {min:v[0], max:v[1]} : null,
        
        // A kind's own properties: its type; pool and magnitude are {min, max}, or null for
        // an infinite pool or a magnitude of the whole pool (which needs a pool that isn't
        // infinite; a feature has neither); state, the formulas' variables (names), and
        // the rest as above (material: its composition's, or null; moveCost and coverage
        // numbers or formulas). Null if it doesn't make sense, saying why in at (a
        // Problems: see Check.js).
        parseFixture = (e, id, at = check.problems()) => {
            const feature = e.type === FIXTURE_FEATURE,
                infinite = e.pool === 'infinite',
                wholePool = e.magnitude === undefined || e.magnitude === 'pool',
                state = parseState(e.state),
                names = ['hp', ...Object.keys(state ?? {})],
                material = e.composition === undefined ? null : pkg.solids.getMaterial(e.composition) ?? undefined,
                own = {
                    type:e.type,
                    reveal:parseShow(e.revealMode),
                    pool:infinite || feature ? null : parseRange(e.pool),
                    magnitude:wholePool || feature ? null : parseRange(e.magnitude),
                    showMagnitude:parseShow(e.showMagnitude),
                    showPool:e.showPool ?? false,
                    area:parseArea(e.area),
                    duration:parseDuration(e.duration),
                    state, names, material,
                    composition:e.composition ?? null,
                    hp:e.hp ?? null,
                    hardness:e.hardness ?? material?.hardness ?? 0,
                    coverage:parseFormula(e.coverage, 100, names),
                    cover:parseFormula(e.cover, 0, names),
                    defense:parseFormula(e.defense, 0, names),
                    stopsGas:parseFormula(e.stopsGas, 0, names),
                    moveCost:parseFormula(e.moveCost, 1, names),
                    leaves:e.leaves || null,
                    destroyInto:e.destroyInto || null,
                    breaksInto:parseItemList(e.breaksInto),
                    fillColor:e.fillColor || null,
                    borderColor:e.borderColor || null,
                    shape:e.shape ?? 'hex', size:e.size ?? 0.7, taper:e.taper ?? 0, depth:e.depth ?? 0.35,
                    orientable:e.orientable ?? false,
                    actions:state ? parseActions(e.actions, state, names) : null,
                    describe:parseDescribe(e.describe, names),
                    glow:parseGlow(e.glow, e.portal === undefined ? names : [...names, 'far']),
                    inventory:e.inventory === undefined ? null : parseLimits(e.inventory) ?? undefined,
                    contents:parseItemList(e.contents), takesLoot:e.takesLoot ?? false,
                    access:parseFormula(e.access, 1, names),
                    decay:parseDecay(e.decay),
                    lock:parseLock(e.lock),
                    harvest:parseHarvest(e.harvest),
                    spores:parseSpores(e.spores),
                    emits:parseEmits(e.emits),
                    blows:pkg.parseBlows(e.blows),
                    lifts:pkg.parseLifts(e.lifts),
                    signs:e.signs === undefined ? null : pkg.signs.parse(e.signs) ?? undefined,
                    holds:parseHolds(e.holds),
                    offerings:parseOfferings(e.offerings),
                    portal:parsePortal(e.portal),
                    workshop:e.workshop === undefined ? null :
                        Array.isArray(e.workshop) && e.workshop.every(s => typeof s === 'string' && !!s) ? [...e.workshop] : undefined,
                    shop:parseShop(e.shop),
                    forHire:parseForHire(e.forHire),
                    keeper:pkg.parseKeeper(e.keeper),
                    ramp:e.ramp ?? false,
                    overhang:e.overhang ?? false,
                    deckLines:e.deckLines ?? 4, bands:e.bands ?? 0,
                    spring:parseFlow(e.spring),
                    drain:parseFlow(e.drain),
                    discharge:pkg.parseDischarge(e.discharge),
                    spawner:parseSpawner(e.spawner),
                    damage:e.damage ?? (e.type === FIXTURE_HARM ? {[DAMAGE_BLUDGEONING]:1} : null),
                    height:Array.isArray(e.height) ? e.height[1] : e.height ?? 0,
                    heights:Array.isArray(e.height) ? [...e.height] : null
                },
                // (Formulas' why: what they can use)
                formula = what => `should be ${what}, or a formula of ${names.join(', ')}`,
                ITEM_LIST = 'should be ' + parseItemList.says,
                // (Each that's wrong, why: see Check.js. A state that isn't one is said once.)
                ok = at.all(e, [
                    ['type', FIXTURE_TYPES.includes(own.type), 'should be one of ' + FIXTURE_TYPES.join(', ')],
                    ['revealMode', !!own.reveal, 'should be "instant", "hidden" or {proximity:n}'],
                    ['pool', feature || infinite || !!own.pool, 'should be n, {min, max} or "infinite"'],
                    ['magnitude', feature || (wholePool ? !infinite : !!own.magnitude), wholePool ?
                        'should be n or {min, max}, for an infinite pool' : 'should be n, {min, max} or "pool"'],
                    ['showMagnitude', !!own.showMagnitude, 'should be "instant", "hidden" or {proximity:n}'],
                    ['showPool', typeof own.showPool === 'boolean', 'should be true or false'],
                    ['area', !!own.area, 'should be a radius, or {radius, shape ("flat", "ring" or "fade")}'],
                    ['duration', !!own.duration, 'should be "exhausted", "once", {count:n} or {countdown:n} (n at least 1)'],
                    ['state', !!state, 'should be {name:true, false or a number} (none named hp)'],
                    ['composition', material !== undefined, 'should be a material (see environs.json5: materials)'],
                    ['damage', own.damage === null || pkg.Damage.isMap(own.damage, pos, {types:true}),
                        'should be {damage type:points above 0}'],
                    ['hp', own.hp === null || isIntOfAtLeast(own.hp, 1), 'should be a whole number, at least 1'],
                    ['hardness', nonNeg(own.hardness), 'should be a number, at least 0'],
                    ['coverage', own.coverage !== undefined && (typeof own.coverage !== 'number' || optPercent(own.coverage)),
                        formula('a percentage (0 to 100)')],
                    ['cover', own.cover !== undefined, formula('a number')],
                    ['defense', own.defense !== undefined, formula('a number')],
                    ['stopsGas', own.stopsGas !== undefined, formula('a number')],
                    ['moveCost', own.moveCost !== undefined, formula('a number')],
                    ['leaves', optString], ['destroyInto', optString], ['fillColor', optString], ['borderColor', optString],
                    ['shape', FEATURE_SHAPES.includes(own.shape), 'should be one of ' + FEATURE_SHAPES.join(', ')],
                    ['size', num(own.size) && own.size > 0 && own.size <= 1.2, 'should be a number above 0, at most 1.2'],
                    ['depth', num(own.depth) && own.depth > 0 && own.depth <= 1.2, 'should be a number above 0, at most 1.2'],
                    ['taper', num(own.taper) && own.taper >= 0 && own.taper <= 1, 'should be a number from 0 to 1'],
                    ['orientable', typeof own.orientable === 'boolean', 'should be true or false'],
                    ['actions', !state || !!own.actions,
                        'should be {name:{from, when, set (of the state), onStep, label}}, as fixtures.json5 says'],
                    ['describe', !!own.describe, `should be a list of {when (a formula of ${names.join(', ')}), text}`],
                    ['glow', !!own.glow, `should be a list of {when (a formula of ${names.join(', ')}), color, radius (above 0), ` +
                        'strength (at least 0), restless, steady (true or false)}'],
                    ['inventory', own.inventory !== undefined,
                        'should be its limits: {capacity, weight, volume, fluids, withstands}'],
                    ['contents', !!own.contents, ITEM_LIST],
                    ['takesLoot', typeof own.takesLoot === 'boolean' && (!own.takesLoot || !!own.inventory), 'should be true or false, on what has an inventory'],
                    ['breaksInto', !!own.breaksInto, ITEM_LIST],
                    ['access', own.access !== undefined, formula('a number')],
                    ['decay', own.decay !== undefined,
                        'should be {byCountdown (n or [min, max]), into, contentsPreserved, insideOf, notInsideOf}'],
                    ['lock', own.lock !== undefined, 'should be {chance (%, a whole number), difficulty:[min, max]}'],
                    ['lock', !own.lock || !state || typeof state.locked === 'boolean',
                        'needs a state "locked" (true or false)'],
                    ['harvest', own.harvest !== undefined, 'should be {difficulty, items (a list), regrow:[min, max]}'],
                    ['harvest', !own.harvest || !state || typeof state.grown === 'boolean',
                        'needs a state "grown" (true or false)'],
                    ['spores', own.spores !== undefined, 'should be {gas, perDamage (above 0)}'],
                    ['emits', own.emits !== undefined, 'should be {gas, amount (above 0), every ([least, most] turns), lasts (fewer), upTo (%, without every)}'],
                    ['blows', own.blows !== undefined, 'should be {push (hexes, 1 or more)}'],
                    ['blows', !own.blows || own.orientable, 'should be on something orientable'],
                    ['lifts', own.lifts !== undefined, 'should be {every ([on, off], turns)}, or {}'],
                    ['signs', own.signs !== undefined, 'should be a list of {text, orientation (' + pkg.signs.ORIENTATIONS.join(', ') +
                        '), height (meters), color}, or []'],
                    ['holds', own.holds !== undefined, 'should be {fluid, capacity (above 0), refill (at least 0)}'],
                    ['offerings', own.offerings !== undefined, 'should be a list of fluids (item ids)'],
                    ['portal', own.portal !== undefined, 'should be {turns:[min, max] (at least 1), sanctify:{fluid:mL}}'],
                    ['portal', !own.portal || !state || (typeof state.sanctified === 'boolean' && typeof state.open === 'boolean'),
                        'needs a state "sanctified" and "open" (true or false)'],
                    ['spring', own.spring !== undefined, 'should be {rate (mL a turn, at least 0)}'],
                    ['drain', own.drain !== undefined, 'should be {rate (mL a turn, at least 0)}'],
                    ['discharge', own.discharge !== undefined, 'should be {damage (a harm), within, range (whole numbers), ' +
                        'by ("anyone" or "player"), accuracy, cooldown ([min, max] turns) or fuse (turns), pours ({fluid:[min, max]}), color}'],
                    ['discharge', !own.discharge || !state || typeof state[own.discharge.fuse === null ? 'spent' : 'lit'] === 'boolean',
                        'needs a state "spent", or with a fuse, "lit" (true or false)'],
                    ['spawner', own.spawner !== undefined, 'should be {spawns (an enemy or group id, {id:weight}, or a list of ids), ' +
                        'spawnRate (turns, [min, max], or a formula of ' + SPAWNER_VARS.join(', ') + '), maxSpawned, maxActive ' +
                        '(whole numbers; 0, no limit), free, crumbles (true or false), spawnDistance, wanderRange, aggroRange ([min, max], whole ' +
                        'numbers), protectGenerator (0 to 100), activeRange (at least 1), destroyXp (at least 0), ' +
                        'xpProgression (a formula of ' + SPAWN_XP_VARS.join(', ') + ')}'],
                    ['workshop', own.workshop !== undefined, 'should be a list of skill ids'],
                    ['shop', own.shop !== undefined, 'should be {restock (turns, at least 1), buys (item categories), specials (a list of items, if given)}'],
                    ['forHire', own.forHire !== undefined, 'should be {people, here, away ([min, max] turns, at least 1), names}'],
                    ['keeper', own.keeper !== undefined, 'should be {name, species, background, level (at least 1), says (if given), mends (a list of skill ids)}'],
                    ['shop', !own.shop || !!own.inventory, 'needs an inventory'],
                    ['ramp', typeof own.ramp === 'boolean', 'should be true or false'],
                    ['ramp', !own.ramp || own.orientable, 'should be on something orientable'],
                    ['overhang', typeof own.overhang === 'boolean' && (!own.overhang || own.ramp), 'should be true or false, on a ramp'],
                    ['deckLines', isNatNum(own.deckLines), 'should be ' + check.nat.says],
                    ['bands', isNatNum(own.bands), 'should be ' + check.nat.says],
                    ['height', typeof own.height === 'number' && own.height >= 0 &&
                        (!own.heights || (own.heights.length === 2 && num(own.heights[0]) && own.heights[0] >= 0 &&
                            own.heights[0] <= own.heights[1])), 'should be a number, at least 0, or [min, max]']
                ]);
            return ok ? own : null;
        },
        
        // A fixture of a kind that isn't known: shown at once, doing nothing, not in the way.
        FALLBACK = parseFixture({type:FIXTURE_FEATURE});
    
    pkg.fixtures = new Subtypes('fixture', parseFixture);
    pkg.SPAWNER_VARS = SPAWNER_VARS;
    pkg.SPAWN_XP_VARS = SPAWN_XP_VARS;
    
    /*  The kinds of fixture of a type, as {value, label} options (for a map component's
        attrs: see ProximityTileGenerator.js and CavernsTileGenerator.js), with none ('')
        first if none is true. */
    /*  How bright a light with wave (see glowOf) is on turn turn, 0 (dark) to 1 (its full
        strength): rising, holding, falling and dark in turn, about a quarter of its turns
        each; or with at and to (turns), coming back from the one to the other. */
    pkg.glowLevel = (wave, turn) => wave.to !== undefined ? clamp((turn - wave.at) / (wave.to - wave.at), 0, 1) :
        clamp(0.5 - 0.75 * Math.cos(2 * Math.PI * (turn / wave.turns + wave.from)), 0, 1);
    
    pkg.fixtureOptions = (type, none = false) => () => [...none ? [{value:'', label:'none'}] : [],
        ...pkg.fixtures.list().filter(f => f.type === type).map(f => ({value:f.id, label:f.name}))];
    
    /*  A map file's "fixtures" (see GameMap.placeWaiting), made usable: each
        {"fixture":<kind>, "at":{"place":<name>}}, the kind put on the cell its tile
        generator picks for the place (see CavernsTileGenerator.js, Places), as {fixture,
        place}; with "buffer" (a name) and "rate" (mL a turn, at least 0), a spring's or a
        drain's own (see spring, drain), as {fixture, place, own:{buffer, rate}}; with
        "facing" (0 to 5, an index into hex.dirs), the way it faces, any kind's (Maynard,
        12-22, for the altars; without it, one that's orientable faces a way at random, and
        one that isn't is drawn along the walls round it: see RenderCells.axisOf); with "signs",
        a signpost's own (Maynard, 12-24: see Signs.js); with "contents" (as a kind's) what it
        holds, in place of its kind's, and with "locked", whether it is. One that
        doesn't make sense (a kind that isn't known) is left out, with a warning (where
        says whose). */
    pkg.parsePlacedFixtures = (list, where) => {
        if (list === undefined) return [];
        if (!Array.isArray(list)) {
            console.warn(where, 'fixtures must be a list');
            return [];
        }
        return list.filter(f => {
            const kind = pkg.isObj(f) && typeof f.fixture === 'string' ? pkg.fixtures.get(f.fixture) : null,
                ok = !!kind && pkg.isObj(f.at) && typeof f.at.place === 'string' && !!f.at.place &&
                    (f.buffer === undefined || (typeof f.buffer === 'string' && !!f.buffer)) &&
                    (f.rate === undefined || (Number.isFinite(f.rate) && f.rate >= 0)) &&
                    // (An altar's god, what it opens onto, and whether it starts sanctified:
                    // Maynard, 12-20, see portal, above, and Prayer.js)
                    (f.god === undefined || (!!kind.portal && typeof f.god === 'string' && !!pkg.gods.get(f.god))) &&
                    (f.to === undefined || (!!kind.portal && pkg.isObj(f.to) && typeof f.to.map === 'string' &&
                        !!f.to.map && typeof f.to.place === 'string' && !!f.to.place)) &&
                    (f.sanctified === undefined || (!!kind.portal && typeof f.sanctified === 'boolean')) &&
                    (f.facing === undefined || (Number.isInteger(f.facing) && f.facing >= 0 && f.facing <= 5)) &&
                    (f.signs === undefined || (!!kind.signs && !!pkg.signs.parse(f.signs, why => console.warn(where, 'signs', why)))) &&
                    // (What it holds, in place of its kind's, and whether it's locked: a
                    // cave's hoard, Maynard, 12-24)
                    (f.contents === undefined || (!!kind.inventory && !!parseItemList(f.contents) && !pkg.Items.unknownIn(parseItemList(f.contents)).length)) &&
                    (f.locked === undefined || (!!kind.lock && typeof f.locked === 'boolean'));
            if (!ok) console.warn(where, 'fixture left out:', JSON.stringify(f));
            return ok;
        }).map(f => {
            // (What's its own, if anything: a spring's or a drain's buffer and rate; an
            // altar's god, to and sanctified state; the way it faces: see above)
            const own = {
                ...f.buffer === undefined ? {} : {buffer:f.buffer}, ...f.rate === undefined ? {} : {rate:f.rate},
                ...f.god === undefined ? {} : {god:f.god}, ...f.to === undefined ? {} : {to:{map:f.to.map, place:f.to.place}},
                ...f.sanctified === undefined ? {} : {sanctified:f.sanctified}, ...f.facing === undefined ? {} : {facing:f.facing},
                ...f.signs === undefined ? {} : {signs:pkg.signs.parse(f.signs)}
            };
            return {
                fixture:f.fixture, place:f.at.place, ...Object.keys(own).length ? {own} : {},
                ...f.contents === undefined ? {} : {contents:parseItemList(f.contents)},
                ...f.locked === undefined ? {} : {locked:f.locked}
            };
        });
    };
    
    // A copy of fixture f as it is, to remember it by (see rememberFixture): not what's in
    // it, its state its own.
    const fixtureCopy = ({inventory:_inside, ...f}) => structuredClone(f);
    
    pkg.Fixtures = new JS.Module('Fixtures', {
        // A fixture's kind (with FALLBACK's properties, and its own type, if that isn't
        // known).
        fixtureType: function(f) {return pkg.fixtures.get(f.subtype) ?? {name:f.type, description:'', ...FALLBACK, type:f.type};},
        
        // The fixture at (x, y) you know of (revealed), optionally of a given type, or null.
        fixtureAt: function(x, y, type) {
            const f = this.gameMap.fixtures.get(this.key(x, y));
            return f && f.revealedAt != null && (!type || f.type === type) ? f : null;
        },
        
        /*  The fixture on cell (x, y) as your pieces last saw it (Maynard, 12-20: a door
            opened out of sight, by an enemy going through it, say, shows shut till it's
            seen again, as the terrain and the ground do: see Terrain.seenTerrainAt,
            Items.seenGroundAt): out of sight, with fog of war, as it was then if it's
            changed since (see rememberFixture; null if there was none); else the one there
            (revealed or not: see fixtureAt for one you know of), or null. Out of sight as
            the view last worked it out (see Sight.cellsInSight). For the view: the game
            goes by what's there. k: its key, if it's at hand. */
        seenFixtureOn: function(x, y, k = this.key(x, y)) {
            const {rememberedFixtures:rf} = this.world, sight = this._sight;
            return rf.size && rf.has(k) && pkg.cfg.VISION.fog && !this.over && sight && !sight.has(k) ?
                rf.get(k) : this.world.fixtures.get(k) ?? null;
        },
        
        /*  The fixture at (x, y) you know of (as fixtureAt) as your pieces last saw it (see
            seenFixtureOn), or null. */
        seenFixtureAt: function(x, y, type) {
            const f = this.seenFixtureOn(x, y);
            return f && f.revealedAt != null && (!type || f.type === type) ? f : null;
        },
        
        /*  What's on cell (x, y), a fixture or none, is about to change (its state, its
            HP, it's gone or put there: see actOnFixture, damageFixture, removeFixture, a
            harvest growing back): out of your pieces' sight but seen before, with fog of
            war, how it was is kept (a copy, without what's in it; null for none), unless it
            already is (see seenFixtureOn). Once it's in sight again, it's let go (see
            Sight.cellsInSight). */
        rememberFixture: function(x, y) {
            if (!pkg.cfg.VISION.fog || this.over) return;
            const w = this.world, k = this.key(x, y);
            if (w.rememberedFixtures.has(k) || !w.seenCells.has(k)) return;
            const sight = this.cellsInSight();
            if (!sight || sight.has(k)) return;
            const f = w.fixtures.get(k);
            w.rememberedFixtures.set(k, f ? fixtureCopy(f) : null);
        },
        
        // A harm you know of, a cloud thick enough to hurt (see Gases.isGasHarm), or a liquid
        // that hurts what's in it (see Swimming.liquidHarms). (Harms
        // only hurt what you set them off on, so the enemies, who keep off them, needn't
        // know of hidden ones.)
        isHarm: function(x, y) {
            return !!this.fixtureAt(x, y, FIXTURE_HARM) || this.isGasHarm(x, y) || this.liquidHarms(x, y);
        },
        
        /*  A new fixture of kind subtype (its type that kind's, or type if the kind isn't
            known), with its pool and magnitude rolled (by rng), not yet revealed: {x, y,
            type, subtype, pool, magnitude, uses, revealedAt, shown}, and hp and state (a
            copy of its kind's) if its kind has them, a facing (by rng) if it's orientable,
            and an inventory, holding its contents (by rng; worn, but a shop's stock), if
            it's a container, and a shop's restockAt; locked,
            with a lockDifficulty (by rng), as often as its lock says, if it has one. pool:
            what's left, or null if infinite; magnitude: what it gives, or null for all
            that's left; revealedAt: the turn it was revealed, or null; shown: whether its
            magnitude shows. */
        makeFixture: function(x, y, subtype, rng=Math.random, type=FIXTURE_FEATURE) {
            const kind = pkg.fixtures.get(subtype) ?? {...FALLBACK, type},
                roll = r => r ? rollBetween(r.min, r.max, rng) : null,
                f = {x, y, type:kind.type, subtype, pool:roll(kind.pool), magnitude:roll(kind.magnitude), uses:0, revealedAt:null, shown:false};
            if (kind.hp) f.hp = kind.hp;
            if (kind.holds) f.liquid = {[kind.holds.fluid]:kind.holds.capacity};
            if (Object.keys(kind.state).length) f.state = {...kind.state};
            if (kind.orientable) f.facing = Math.floor(rng() * 6);
            // (Each its own height, with heights: see height)
            if (kind.heights) {
                const [min, max] = kind.heights;
                f.height = Math.round((min + rng() * (max - min)) * 10) / 10;
            }
            // (A ramp's ends: level with the ground, till it's laid: see ramp)
            if (kind.ramp) f.low = f.high = this.terrainAt(x, y)?.top ?? 0;
            // (Locked, some: see SkillUses.js, Lockpicking)
            if (kind.lock && rng() * 100 < kind.lock.chance) {
                f.state.locked = true;
                f.lockDifficulty = roll(kind.lock.difficulty);
            }
            if (kind.inventory) {
                f.inventory = {items:[]};
                this.rollItems(f, kind.contents, rng, kind.shop ? null : CONTENTS_WORN); // (see Durability.js)
                if (kind.shop) this.stockSpecials(f, rng);
            }
            if (kind.shop) {
                f.restockAt = this.turn + kind.shop.restock;
                this.schedule('restock', f);
            }
            this.startDecay(f, {x, y}); // (in its hex)
            return f;
        },
        
        /*  Puts in fixture f (one that holds things), in place of what it holds, what list
            (see Items.parseItemList) gives, rolled by rng, worn as its kind's contents are
            (see makeFixture). */
        fillFixture: function(f, list, rng=Math.random) {
            f.inventory = {items:[]};
            this.rollItems(f, list, rng, this.fixtureType(f).shop ? null : CONTENTS_WORN);
        },
        
        /*  Puts in fixture f, if its kind takesLoot (a chest), what map's file has its chests
            hold besides what their kinds do (its loot: Maynard, 12-24, something from each
            cave), rolled by rng. */
        addLoot: function(f, map, rng=Math.random) {
            const loot = this.fixtureType(f).takesLoot ? map.def?.loot : null;
            if (loot?.length) this.rollItems(f, loot, rng, CONTENTS_WORN);
        },
        
        /*  Locks fixture f (one with a lock: see SkillUses.js, Lockpicking), its difficulty
            rolled by rng as its kind's lock says, or (locked false) unlocks it. */
        lockFixture: function(f, locked, rng=Math.random) {
            const {lock} = this.fixtureType(f);
            f.state = {...f.state, locked};
            if (locked && lock) {
                f.lockDifficulty = rollBetween(lock.difficulty.min, lock.difficulty.max, rng);
            } else {
                delete f.lockDifficulty;
            }
        },
        
        /*  How tall fixture f stands, meters: its own height, or its kind's (see height). */
        fixtureHeight: function(f) {return this.postHeight(f) ?? f.height ?? this.fixtureType(f).height;},
        
        // ---- Features: in the way, seen through, broken ----
        
        /*  What fixture f's kind's prop (moveCost, coverage, cover, defense or stopsGas: a number or a formula of its
            state and hp) comes to for it now. */
        fixtureValue: function(f, prop) {
            const kind = this.fixtureType(f),
                v = kind[prop];
            return typeof v === 'number' ? v : pkg.attrs.evaluate(v, kind.names, {...kind.state, ...f.state, hp:f.hp ?? 0});
        },
        
        /*  Whether there's a fixture at (x, y) that's in the way: its moveCost is 0 or
            less (whether you know of it or not). */
        fixtureBlocks: function(x, y) {
            const f = this.gameMap.fixtures.get(this.key(x, y));
            return !!f && !(this.fixtureValue(f, 'moveCost') > 0);
        },
        
        /*  What stepping onto (x, y) costs, for its fixture, as a multiple of its surface's:
            its moveCost, or 1 (also for one in the way: what's in the way is the
            caller's to know, and a door opened costs what its surface does). */
        fixtureMoveCost: function(x, y) {
            const f = this.gameMap.fixtures.get(this.key(x, y)),
                v = f ? this.fixtureValue(f, 'moveCost') : 1;
            return v > 0 ? v : 1;
        },
        
        /*  Whether there's a fixture at (x, y) in the way that a step into it would do
            something to (see stepAction): one with an onStep action whose when holds (a
            shut door that isn't barred), from whatever side. Routes (Go to, Explore, the
            enemies' paths) count such a cell as one they can go on, an action dearer, for
            the step that opens it. */
        stepOpens: function(x, y) {
            const f = this.gameMap.fixtures.get(this.key(x, y));
            let retval = false;
            if (f && this.fixtureBlocks(x, y)) {
                const kind = this.fixtureType(f),
                    vars = {...kind.state, ...f.state, hp:f.hp ?? 0};
                retval = Object.values(kind.actions).some(a => a.onStep && pkg.attrs.evaluate(String(a.when), kind.names, vars));
            }
            return retval;
        },
        
        /*  How much fixture f blocks sight, 0-100: its material's opacity times its
            coverage, or 0 without a material. */
        fixtureOpacity: function(f) {
            const material = this.fixtureType(f).material;
            return material ? material.opacity * clamp(this.fixtureValue(f, 'coverage') || 0, 0, 100) / 100 : 0;
        },
        
        /*  Whether piece can break fixture f: it's a piece of yours, f has HP, and its most
            damage is more than f's DR (its kind's hardness) after its penetration (see
            Combat.js). Only Attack hits one (see Game.attackAt): a step into one in the way
            doesn't, so chests you only mean to open don't break (see containerStep); but
            for a creature generator, which a step into attacks, as it would an enemy (see
            Movement.boardView: target). */
        canBreakFixture: function(piece, f) {
            return piece.owner === 'player' && f?.hp != null &&
                !this.isUnusable(piece, this.equippedIn(piece, 'weapon')) && // (see Items.isUnusable)
                this.rangeThrough(piece, null, this.guardOf(this.fixtureType(f).hardness, piece, null,
                    {fixture:true}))[1] > 0;
        },
        
        /*  An attack on fixture f, as on a wall (see Terrain.damageWall): the attacker's
            damage roll less its DR (a critical hit's, crit true, its critical part through
            it: see Combat.hitDamage; and see hurtFixture). Returns whether that broke it (then it's gone:
            see removeFixture, leaving what its kind breaksInto on the ground there). A
            creature generator struck by a piece of yours keeps which, and when (f.hitBy,
            f.hitAt: what it spawns guards it, see Spawners.js); broken by one, that piece
            earns its destroyXp, by the skill it struck with (as a kill's: see
            Skills.settleXp), and the log says so. */
        damageFixture: function(f, attacker, attack = null, crit = false) {
            const dmg = this.hitDamage(attacker, attack, crit,
                this.guardOf(this.fixtureType(f).hardness, attacker, attack, {fixture:true})).total;
            if (this.fixtureType(f).spawner && attacker?.owner === 'player') {
                f.hitBy = attacker.id;
                f.hitAt = this.turn;
            }
            return this.hurtFixture(f, dmg, attacker, attack);
        },
        
        /*  Fixture f loses dmg HP (what got through its DR; whole), to attacker's attack if
            it's one's (see damageFixture), else to a burst (see Discharges.js), knocking off
            its material's debris (see Terrain.dropDebris: on its cell), and harming what's in
            it that's softer than it (see Durability.jarInside). Returns whether that broke it. One that goes off (a discharge with a fuse) does, broken. */
        hurtFixture: function(f, dmg, attacker = null, attack = null) {
            let broken = false;
            if (dmg > 0) this.rememberFixture(f.x, f.y);
            if (dmg > 0) {
                // (What it had left, as spores, if it has them: see Gases.js)
                const spores = this.fixtureType(f).spores;
                if (spores) this.releaseGas(f.x, f.y, spores.gas, spores.perDamage * Math.min(dmg, f.hp));
                if (f.inventory) this.jarInside(f, Math.min(dmg, f.hp), attacker);
                f.hp -= dmg;
                this.dropDebris(this.fixtureType(f).material, f, dmg, attacker, false, attack);
                this.fx(f.x, f.y, `-${dmg}`, '--dmg', {bump:attacker ? {from:attacker} : null});
                if (f.hp <= 0) {
                    const kind = this.fixtureType(f);
                    if (kind.breaksInto?.length) {
                        this.rollItems(this.groundAt(f.x, f.y, true), kind.breaksInto,
                            this.rngFor('rolls', this.key(f.x, f.y), 'breaks', this.turn));
                    }
                    this.removeFixture(f);
                    this.fx(f.x, f.y, '', '--solid', {burst:true});
                    broken = true;
                    if (kind.spawner && attacker?.owner === 'player') {
                        this.logCombat({kind:'generator-broken', a:this.whoOf(attacker), what:kind.name});
                        // (Nothing for a spent one: Maynard, 12-28)
                        if (kind.spawner.destroyXp > 0 && !this.isSpent(f)) {
                            this.earnXp(attacker, this.attackSkill(attacker, attack),
                                Math.round(kind.spawner.destroyXp * pkg.XP_UNIT));
                        }
                    }
                    if (kind.discharge && kind.discharge.fuse !== null) this.burstFixture(f, true);
                }
            }
            return broken;
        },
        
        /*  Fixture f is gone (broken, used up, or its countdown has run out): it leaves the
            surface mix its kind leaves (if there is one) under it, and the fixture into names (if
            there is one: its kind's destroyInto, if not given; for one that's decayed, its
            decay's) in its place, revealed if f was. What was in it falls on the ground
            there. */
        removeFixture: function(f, into = this.fixtureType(f).destroyInto) {
            const kind = this.fixtureType(f),
                k = this.key(f.x, f.y),
                // (Whether what's on a ramp was in sight before it went: its fall's told even
                // if it falls out of sight, see Combat.whoOf)
                seen = !!kind.ramp && this.inSight(f.x, f.y);
            this.rememberFixture(f.x, f.y);
            this.gameMap.fixtures.delete(k);
            // (A ramp: what's on it falls, and what's left of its row without rests falls
            // too: see ramp)
            if (kind.ramp) this.rampGone(f, seen);
            for (const it of f.inventory?.items ?? []) {
                this.addItem(this.groundAt(f.x, f.y, true), it, true);
            }
            if (pkg.surfaceMix(kind.leaves)) this.putSurface(f.x, f.y, kind.leaves);
            if (pkg.fixtures.get(into)) {
                const g = this.makeFixture(f.x, f.y, into, this.rngFor('rolls', k, 'into', this.turn));
                if (f.revealedAt != null) g.revealedAt = this.turn;
                this.gameMap.fixtures.set(k, g);
            }
        },
        
        /*  The words for fixture f's state now (its kind's describe: see describe; and that
            it's spent, a creature generator: see Spawners.isSpent), in order, e.g. ["shut",
            "barred"]. */
        fixtureDescription: function(f) {
            const kind = this.fixtureType(f),
                vars = {...kind.state, ...f.state, hp:f.hp ?? 0};
            return kind.describe.filter(d => pkg.attrs.evaluate(String(d.when), kind.names, vars)).map(d => d.text).concat(this.isSpent(f) ? i18n('status-generator-spent') : [], this.windWords(f), this.signWords(f));
        },
        
        /*  The light fixture f gives off now (its kind's glow: see above), {color (a CSS
            color), radius, strength, restless, steady, wave (with a cycle, its own: {turns, how
            many it takes, from (0 to 1, how far through it it was at turn 0)}, for
            pkg.glowLevel; or spent, {at, to}: from when it was to when it's ready, see
            Discharges.js; else null)}, or null for none. */
        glowOf: function(f) {
            const kind = this.fixtureType(f), {portal} = kind,
                vars = kind.glow.length ? {...kind.state, ...f.state, hp:f.hp ?? 0, ...portal ? {far:+this.hasWay(f)} : {}} : null,
                names = portal ? [...kind.names, 'far'] : kind.names,
                glow = kind.glow.find(g => g.strength > 0 && pkg.attrs.evaluate(String(g.when), names, vars));
            if (!glow) return null;
            const {cycle, ...rest} = glow, rng = cycle ? pkg.makeRng(pkg.hashString('glow|' + f.x + ',' + f.y)) : null;
            return {
                ...rest, color:glow.color === 'god' ? pkg.gods.get(f.god)?.color ?? '#ffffff' : glow.color,
                wave:f.state?.spent && Number.isFinite(f.readyAt) ? {at:f.spentAt ?? f.readyAt - 1, to:f.readyAt} : cycle ? {turns:pkg.rollBetween(...cycle, rng), from:rng()} : null
            };
        },
        
        /*  How much gas fixture f gives off at the end of turn turn, of its kind's amount (see
            emits), 0 to 1. */
        emitting: function(f, turn = this.turn) {
            const {emits} = this.fixtureType(f);
            if (!emits) return 0;
            if (!emits.every) return 1;
            const rng = pkg.makeRng(pkg.hashString('emits|' + f.x + ',' + f.y)), n = pkg.rollBetween(...emits.every, rng),
                at = (turn + Math.floor(rng() * n)) % n;
            return at < emits.lasts ? 1 : at === n - 1 ? HISS : 0;
        },
        
        // ---- Ramps and bridges (see ramp, above) ----
        
        /*  The ramp on (x, y) (see ramp: whether you know of it or not), or null. */
        rampAt: function(x, y) {
            const f = this.world.fixtures.get(this.key(x, y));
            return f && this.fixtureType(f).ramp ? f : null;
        },
        
        /*  How high ramp f's deck is at its edge toward dir (an index into hex.dirs), in
            steps: its low end's at f.low, its high end's (the opposite) at f.high, a side's
            halfway between. */
        rampEdgeTop: function(f, dir) {
            return dir === f.facing ? f.low : dir === (f.facing + 3) % 6 ? f.high : (f.low + f.high) / 2;
        },
        
        /*  How high a piece stands on ramp f, in steps: halfway along it. */
        rampTop: function(f) {return (f.low + f.high) / 2;},
        
        /*  Ramp f's row (see ramp): it and the ramps on from either end of it that run the
            same way (facing it or away from it), and meet it at the same height, end to end,
            [ramp], in order from the way f's low end is to the way its high end is. */
        rampChain: function(f) {
            const chain = [f],
                along = (from, dir, add) => {
                    let g = from;
                    for (;;) {
                        const [dx, dy] = pkg.hex.dirs[dir],
                            next = this.rampAt(g.x + dx, g.y + dy);
                        if (!next || next.facing % 3 !== f.facing % 3 || chain.includes(next) ||
                            Math.abs(this.rampEdgeTop(next, (dir + 3) % 6) - this.rampEdgeTop(g, dir)) > 1e-9) break;
                        add(next);
                        g = next;
                    }
                };
            along(f, f.facing, g => chain.unshift(g));
            along(f, (f.facing + 3) % 6, g => chain.push(g));
            return chain;
        },
        
        /*  Whether a row of ramps (chain, see rampChain) has something to rest on at both
            ends (or, a kind with overhang, at one): past each end, a wall, or open ground (not a
            hole, nor a ramp) no more than RAMP_REST steps below the deck's end there. */
        rampSupported: function(chain) {
            const first = chain[0], last = chain.at(-1),
                // (The way its first one's end is: from the next one, or its own low end's)
                way = chain.length > 1 ?
                    pkg.hex.dirs.findIndex(([dx, dy]) => chain[1].x + dx === first.x && chain[1].y + dy === first.y) :
                    first.facing,
                end = (g, dir) => {
                    const [dx, dy] = pkg.hex.dirs[dir], x = g.x + dx, y = g.y + dy, t = this.terrainAt(x, y);
                    return !!this.mapAt(x, y) && (this.isWallRecord(t) ||
                        !this.isHole(x, y) && !this.rampAt(x, y) && (t?.top ?? 0) >= this.rampEdgeTop(g, dir) - RAMP_REST);
                };
            // (Its row's ends: past its first one, and past its last one, the other way)
            const ends = [end(first, way), end(last, (way + 3) % 6)];
            return this.fixtureType(first).overhang ? ends.includes(true) : !ends.includes(false);
        },
        
        /*  Ramp f is gone (see removeFixture): a piece on it falls (see rampFell; seen,
            whether it was in sight on it); and each row of ramps that ran on from it, either
            end, left without rests (see rampSupported), is gone too. */
        rampGone: function(f, seen = false) {
            const p = this.pieceAt(f.x, f.y);
            if (p) this.rampFell(p, this.rampTop(f), seen);
            for (const dir of [f.facing, (f.facing + 3) % 6]) {
                const [dx, dy] = pkg.hex.dirs[dir], next = this.rampAt(f.x + dx, f.y + dy);
                if (!next || next.facing % 3 !== f.facing % 3) continue;
                const chain = this.rampChain(next);
                if (!this.rampSupported(chain)) {
                    for (const g of chain) if (this.world.fixtures.get(this.key(g.x, g.y)) === g) this.removeFixture(g, null);
                }
            }
        },
        
        /*  Piece p was on a ramp, its deck top steps up, that's gone: into a hole, it falls to
            its death; onto ground, it falls from the deck to it (to a liquid's surface,
            cushioned: see Terrain.fallDamage), if that's more than a step. Logged (if it
            was seen on the ramp, even falling out of sight: see Combat.whoOf). */
        rampFell: function(p, top, seen = false) {
            const where = this.surfaceOf(this.terrainAt(p.x, p.y))?.name?.toLowerCase() ?? '';
            if (this.isHole(p.x, p.y)) {
                this.logCombat({kind:'ramp-fell-in', a:this.whoOf(p, seen), hole:where});
                const hp = p.vitals.hp;
                this.damage(p, Math.ceil((hp.value - hp.min) / pkg.VITAL_UNIT) + 1, null);
                return;
            }
            const drop = (top - this.standingTop(p.x, p.y)) / TERRAIN_STEPS_PER_METER - (this.liquidOn(p.x, p.y)?.mm ?? 0) / 1000;
            if (!this.isClimb(-drop, p) || drop <= 0) return;
            const hp = this.fallDamage(drop, p.x, p.y);
            this.logCombat({kind:'ramp-fell', a:this.whoOf(p, seen), height:drop, hp});
            this.fx(p.x, p.y, i18n('fx-fell'), '--miss', {});
            if (hp > 0) this.damage(p, hp, null, null, {type:DAMAGE_BLUDGEONING});
        },
        
        // ---- Facing and actions ----
        
        /*  Which side of fixture f cell (x, y) is on: "front", "back" or "side" (see
            orientable), "any" for one that isn't orientable, or null if it isn't next to
            it. */
        fixtureSide: function(f, x, y) {
            const dir = this.neighbors(f.x, f.y).findIndex(([nx, ny]) => nx === x && ny === y);
            let side = null;
            if (dir >= 0) {
                side = this.fixtureType(f).orientable ? ['front', 'front', 'side', 'back', 'back', 'side'][(dir - f.facing + 6) % 6] : 'any';
            }
            return side;
        },
        
        /*  The names of the actions (see actions) piece p ({owner, x, y}) can do to fixture
            f now, in its kind's order: p is next to it, on a side the action can be done
            from, its when holds, and it wouldn't put f in the way of a piece on it; a piece
            of yours, only to one you know of. An enemy can do only what a step does (see
            stepAction: it opens doors). (Whether p has the points is the caller's to
            check.) */
        fixtureActions: function(p, f) {
            const kind = f ? this.fixtureType(f) : null,
                side = kind && p && (p.owner !== 'player' || f.revealedAt != null) ? this.fixtureSide(f, p.x, p.y) : null,
                vars = side ? {...kind.state, ...f.state, hp:f.hp ?? 0} : null;
            return side ? Object.entries(kind.actions).filter(([, a]) =>
                (side === 'any' || a.from.includes(side)) &&
                pkg.attrs.evaluate(String(a.when), kind.names, vars) &&
                !(this.pieceAt(f.x, f.y) && !(this.fixtureValue({...f, state:this.actedState(f, a)}, 'moveCost') > 0))
            ).map(([name]) => name) : [];
        },
        
        /*  Fixture f's state after action a (see actions): its set, worked out from its
            state as it is (a true or false one stays true or false). */
        actedState: function(f, a) {
            const kind = this.fixtureType(f),
                vars = {...kind.state, ...f.state, hp:f.hp ?? 0},
                state = {...kind.state, ...f.state};
            for (const [k, v] of Object.entries(a.set)) {
                const n = typeof v === 'boolean' ? v : pkg.attrs.evaluate(String(v), kind.names, vars);
                state[k] = typeof kind.state[k] === 'boolean' ? !!n : Number(n);
            }
            return state;
        },
        
        /*  The names of what piece p of yours can do at cell (x, y), with Use: 'rouse' (a
            piece of yours asleep there: see Needs.canRouse), 'treat:<item kind>:<wound id>'
            for each wound of a piece of yours there it can treat, with each kind of item it
            could (see SkillUses.treatActions), 'pick-pocket' (an enemy: see
            Stealth.canPickPocket), then the actions it can do to the fixture there
            (see fixtureActions), 'pick-lock' and 'harvest' (see SkillUses.canPickLock and
            canHarvest), 'butcher:<item id>' for each corpse there it can butcher (see
            SkillUses.butcherables), or to a switchable teleporter there you know of
            ('teleporter-off' or 'teleporter-on': see Teleporters.js), if it has the points:
            each by hand, so only in reach (see Terrain.reachOf). At its own cell, only
            bandaging itself, harvesting and butchering. */
        useActions: function(p, x, y) {
            if (!this.canAfford(p)) return [];
            const f = this.fixtureAt(x, y),
                butcher = this.butcherables(p, x, y).map(it => pkg.SkillUses.BUTCHER + it.id);
            if (x === p.x && y === p.y) return [...this.treatActions(p, p), ...this.canHarvest(p, f) ? ['harvest'] : [], ...butcher];
            const q = this.pieceAt(x, y),
                t = this.teleporterAt(x, y),
                known = !this.cellsInSight() || this.gameMap.seenCells.has(this.key(x, y)),
                // (By hand: only in reach, see Terrain.reachOf)
                reach = this.inReach(p, x, y);
            return [
                ...q && this.canRouse(p, q) ? ['rouse'] : [],
                ...q ? this.treatActions(p, q) : [],
                ...q && this.canPickPocket(p, q) ? ['pick-pocket'] : [],
                ...reach ? this.fixtureActions(p, f) : [],
                ...this.canPickLock(p, f) ? ['pick-lock'] : [],
                ...this.canHarvest(p, f) ? ['harvest'] : [],
                ...butcher,
                ...t?.switchable && known && this.adjacent(p, t) && reach ?
                    [t.on ? 'teleporter-off' : 'teleporter-on'] : []
            ];
        },
        
        /*  The cells next to piece p, and its own, with something it can do with Use (see
            useActions). */
        useTargets: function(p) {
            return this.canAct(p) ?
                [...this.neighbors(p.x, p.y), [p.x, p.y]].map(([x, y]) => ({x, y}))
                    .filter(c => this.useActions(p, c.x, c.y).length) : [];
        },
        canUse: function(p) {return this.useTargets(p).length > 0;},
        
        /*  Piece p does action name at (x, y), if it can (see useActions): rouses or
            treats the piece there, or does it to the fixture there, for an action. Returns
            whether it did. */
        playerUse: function(p, x, y, name) {
            if (name === 'rouse') return this.playerRouse(p, this.pieceAt(x, y));
            if (name === 'pick-pocket') return this.playerPickPocket(p, this.pieceAt(x, y));
            const treat = this.treatOf(name);
            if (treat) return this.playerTreat(p, this.pieceAt(x, y), treat.kind, treat.woundId);
            if (name === 'pick-lock') return this.playerPickLock(p, this.fixtureAt(x, y));
            if (name === 'harvest') return this.playerHarvest(p, this.fixtureAt(x, y));
            if (name.startsWith(pkg.SkillUses.BUTCHER)) {
                return this.playerButcher(p, x, y, Number(name.slice(pkg.SkillUses.BUTCHER.length)));
            }
            if (name === 'teleporter-on' || name === 'teleporter-off') {
                // (A switchable teleporter: on, or off)
                return this.doAction(p, this.canAct(p) && this.useActions(p, x, y).includes(name), null, () => {
                    this.teleporterAt(x, y).on = name === 'teleporter-on';
                    this.fx(x, y, i18n('fx-' + name), '--place-ink', {});
                });
            }
            const f = this.fixtureAt(x, y),
                ok = this.canAct(p) && this.inReach(p, x, y) && this.fixtureActions(p, f).includes(name);
            return this.doAction(p, ok, null, () => {
                this.actOnFixture(f, name);
            });
        },
        
        /*  Enemy piece p steps into (x, y), if a step there does something to the fixture
            there (see stepAction: opens a door), for an action. Returns whether it did. */
        enemyStepAction: function(p, x, y) {
            const step = this.canAfford(p) ? this.stepAction(p, x, y) : null,
                done = !!step;
            if (done) {
                this.actOnFixture(this.gameMap.fixtures.get(this.key(x, y)), step.action);
                this.spend(p);
            }
            return done;
        },
        
        /*  Fixture f has action name done to it (see actions): its state is what the action
            sets. */
        actOnFixture: function(f, name) {
            this.rememberFixture(f.x, f.y);
            f.state = this.actedState(f, this.fixtureType(f).actions[name]);
            this.world.changed(); // it may block sight differently now (see World.version)
        },
        
        /*  What piece p stepping into (x, y) does to the fixture there, if it's one that's
            in the way (one you know of, for a piece of yours), with an onStep action:
            {action}, the name of the first of those it can do now (see fixtureActions), or
            null if it can't do any (it doesn't step, or attack, either: a barred door, say);
            undefined if there's no such fixture there. */
        stepAction: function(p, x, y) {
            const f = p.owner === 'player' ? this.fixtureAt(x, y) : this.gameMap.fixtures.get(this.key(x, y)),
                onStep = f && this.fixtureBlocks(x, y) ? Object.entries(this.fixtureType(f).actions).filter(([, a]) => a.onStep).map(([name]) => name) : [];
            let retval;
            if (onStep.length) {
                const name = this.fixtureActions(p, f).find(n => onStep.includes(n));
                retval = name ? {action:name} : null;
            }
            return retval;
        },
        
        /*  Piece p of yours steps into (x, y), next to it, where there's a container you
            know of in the way (a chest, a cabinet): if what's in it can't be got at, it does
            the first action that lets it be, if it can (opens a shut chest), for an action.
            Returns whether what's in it can be got at now (the caller opens the inventory: see
            App.stepInto), or undefined if there's no such container there (it's a step as
            usual). */
        containerStep: function(p, x, y) {
            const f = p?.owner === 'player' && !this.over && this.adjacent(p, {x, y}) && this.inReach(p, x, y) ?
                this.fixtureAt(x, y) : null;
            let retval;
            if (f?.inventory && this.fixtureBlocks(x, y)) {
                retval = this.fixtureOpen(f);
                if (!retval) {
                    const actions = this.fixtureType(f).actions,
                        name = this.fixtureActions(p, f).find(n =>
                            this.fixtureValue({...f, state:this.actedState(f, actions[n])}, 'access'));
                    retval = !!name && this.playerUse(p, x, y, name);
                    if (!name) this.noteLocked(f);
                }
            }
            return retval;
        },
        
        /*  Whether a step of piece p's of yours into (x, y), next to it, only looks at what's
            in the way there, in the Inventory (Maynard, 12-22: a font, clicked, or an altar:
            what can be done with them is there, Drink, Fill from…, Pray…; not one that's
            open, which it's a step into: see Prayer.portalAt; and see App.stepInto). */
        lookStep: function(p, x, y) {
            const f = p?.owner === 'player' && !this.over && this.adjacent(p, {x, y}) && this.inReach(p, x, y) ? this.fixtureAt(x, y) : null;
            return !!f && this.fixtureBlocks(x, y) && (!!this.fixtureType(f).holds || this.isAltar(f)) && !this.portalAt(x, y);
        },
        
        /*  If fixture f is locked, says so over it (a step into it did nothing). */
        noteLocked: function(f) {
            if (f?.state?.locked) this.fx(f.x, f.y, i18n('fx-locked'), '--miss', {});
        },
        
        /*  Reveals the fixtures your pieces now find (revealMode), and shows the magnitudes
            they now see (showMagnitude). After your pieces move. */
        revealFixtures: function() {
            const sight = this.cellsInSight(),
                players = this.piecesOf('player'),
                finds = (f, {mode, range}) => mode === 'instant'
                    ? !sight || sight.has(this.key(f.x, f.y))
                    : mode === 'proximity' && players.some(p => this.cellDist(p, f) <= range);
            for (const f of this.gameMap.fixtures.values()) {
                const kind = this.fixtureType(f),
                    // One in the way shows once it's in sight, whatever its kind says.
                    reveal = this.fixtureBlocks(f.x, f.y) ? {mode:'instant', range:0} : kind.reveal;
                if (f.revealedAt == null && finds(f, reveal)) {
                    f.revealedAt = this.turn;
                    // (A creature generator, as an enemy coming into sight is: see Spawners.js;
                    // not a free one: Maynard, 12-28, it gave the black stalagmites away)
                    if (kind.spawner && !kind.spawner.free) this.logCombat({kind:'generator-seen', what:kind.name});
                }
                if (f.revealedAt != null && !f.shown && finds(f, kind.showMagnitude)) {
                    f.shown = true;
                }
            }
        },
        
        /*  Your pieces that just moved set off the fixtures they're on: harms first, then
            heals. */
        landOnFixtures: function(pieces) {
            // (A liquid that hurts, or over its head: see Swimming.immerse, swimStep)
            for (const p of pieces) {
                if (this.pieces.has(p.id) && this.liquidHarms(p.x, p.y)) this.immerse(p);
                if (this.pieces.has(p.id) && this.mustSwim(p.x, p.y, this.heightOf(p))) this.swimStep(p);
            }
            for (const type of [FIXTURE_HARM, FIXTURE_HEAL]) {
                for (const g of pieces) {
                    const f = g.owner === 'player' && this.pieces.has(g.id) ? this.gameMap.fixtures.get(this.key(g.x, g.y)) : null;
                    if (f?.type === type && !this.over) this.useFixture(f);
                }
            }
        },
        
        /*  One of your pieces has entered fixture t: it's revealed (with its magnitude),
            and gives each piece in its area, nearest first, its magnitude (less with fade),
            as long as its pool lasts (a heal gives only what's needed and keeps the rest).
            Then it's gone if its pool is empty or it's used up; a heal nobody needed isn't
            used at all. An enemy a harm kills is no one's kill (see Game.hurt). */
        useFixture: function(t) {
            const type = this.fixtureType(t),
                {radius, shape} = type.area,
                inArea = p => shape === 'ring' ? this.cellDist(p, t) === radius : this.cellDist(p, t) <= radius,
                affects = p => (t.type === FIXTURE_HARM || p.owner === 'player') && inArea(p),
                hit = this.mapPieces().filter(affects)
                    .sort((a, b) => this.cellDist(a, t) - this.cellDist(b, t) || a.id - b.id),
                {mode, n} = type.duration;
            t.revealedAt ??= this.turn;
            t.shown = true;
            let used = 0;
            for (const p of hit) {
                if (this.pieces.has(p.id) && t.pool !== 0 && !this.over) {
                    const full = t.magnitude ?? t.pool,
                        share = shape === 'fade' ? (radius + 1 - this.cellDist(p, t)) / (radius + 1) : 1,
                        amount = Math.min(Math.round(full * share), t.pool ?? Infinity);
                    if (amount > 0) {
                        const n = this.fixtureEffect(t, p, amount);
                        if (t.pool != null) t.pool -= n;
                        used += n;
                    }
                }
            }
            if (used > 0 || t.type !== FIXTURE_HEAL) t.uses++;
            if (t.pool === 0 || (mode === 'once' && t.uses > 0) || (mode === 'count' && t.uses >= n)) {
                this.removeFixture(t);
                if (t.type === FIXTURE_HARM) this.fx(t.x, t.y, '', '--harm', {vanish:true});
            }
        },
        
        /*  What harm fixture t does amount of, as a harm (see Harms.js): split between its
            damage types by their shares (see above), whole points. */
        fixtureHurts: function(t, amount) {
            const shares = Object.entries(this.fixtureType(t).damage ?? {[DAMAGE_BLUDGEONING]:1}),
                all = shares.reduce((n, [, w]) => n + w, 0),
                hurts = {};
            let left = amount;
            shares.forEach(([type, w], i) => {
                const n = i === shares.length - 1 ? left : Math.round(amount * w / all);
                hurts[type] = n;
                left -= n;
            });
            return hurts;
        },
        
        /*  How much harm fixture t would do to a piece on it, entering it: its magnitude
            (or what's left of its pool), as much as its pool has (see useFixture). */
        fixtureAmount: function(t) {return Math.min(t.magnitude ?? t.pool ?? 0, t.pool ?? Infinity);},
        
        // What fixture t (a heal or a harm) does to piece p, amount times: a harm's split
        // between its damage types by their shares (see above), less the piece's resistance
        // and armor. Returns how much of it was used (all of it but for a heal: what it
        // healed).
        fixtureEffect: function(t, p, amount) {
            let used = amount;
            if (t.type === FIXTURE_HEAL) {
                // (As many of its points as it's short of, a part of one used up)
                used = Math.min(amount, Math.ceil(this.maxHpOf(p) - this.hpOf(p)));
                const n = used > 0 ? this.heal(p, used) : 0;
                if (n) this.fx(p.x, p.y, `+${n} HP`, '--heal', {delay:60});
            } else {
                // (A harm, see Harms.js, that armor stops too)
                const harm = this.harmParts(p, this.fixtureHurts(t, amount), {armor:true});
                this.logCombat({kind:'harm', d:this.whoOf(p), dmg:harm.total});
                if (!(harm.total > 0)) this.fx(p.x, p.y, '0', '--miss', {});
                this.dealHarm(p, harm);
                this.knockBack(p, t, harm.parts); // (a blast: see Knockback.js)
            }
            return used;
        },
        
        /*  The fixtures of map m (the current one) that need looking at every turn (see
            tickFixtures, Spawners.tickSpawners): {ticking (what holds a liquid that fills
            back up, and what goes after a countdown: see holds, duration), emitters (what
            gives off gas: see emits), burnable (what can burn: see Fires.js), spawners (the
            creature generators), discharges (what strikes at what comes near: see
            Discharges.js), boards (who's for hire: see Recruits.js), keepers (what somebody's
            always by: see Keepers.js)}, found again only when
            its fixtures have changed (see World.fixturesVersion: Maynard, 12-13, so a turn
            needn't look at every one, the town's trees and all). */
        fixturesToTick: function(m = this.gameMap) {
            const v = this.world.fixturesVersion;
            if (m._toTick?.v !== v) {
                const ticking = [], emitters = [], burnable = [], spawners = [], discharges = [], boards = [], keepers = [];
                for (const f of m.own(m.fixtures)) {
                    const kind = this.fixtureType(f);
                    if (kind.holds?.refill > 0 || kind.duration?.mode === 'countdown') ticking.push(f);
                    if (kind.emits) emitters.push(f);
                    if (kind.material?.burns) burnable.push(f);
                    if (kind.spawner) spawners.push(f);
                    if (kind.discharge) discharges.push(f);
                    if (kind.forHire) boards.push(f);
                    if (kind.keeper) keepers.push(f);
                }
                m._toTick = {v, ticking, emitters, burnable, spawners, discharges, boards, keepers};
            }
            return m._toTick;
        },
        
        /*  At the end of a turn: the current map's fixtures whose countdown (from when they
            were revealed) has run out are gone, and what holds a liquid fills back up. (What
            was harvested grows back, and a shop restocks, when it's due: see the schedule,
            below.) */
        tickFixtures: function() {
            for (const t of [...this.fixturesToTick().ticking]) {
                if (this.gameMap.fixtures.get(this.key(t.x, t.y)) !== t) continue;
                // (What holds a liquid fills back up: see holds)
                const holds = this.fixtureType(t).holds;
                if (holds?.refill > 0) {
                    const room = holds.capacity - this.heldMl(t);
                    if (room > 0) {
                        // (Out of sight, it looks as full as it did: Maynard, 12-23, a font seen
                        // filling by a piece asleep)
                        this.rememberFixture(t.x, t.y);
                        t.liquid ??= {};
                        t.liquid[holds.fluid] = (t.liquid[holds.fluid] ?? 0) + Math.min(room, holds.refill);
                    }
                }
                if (t.revealedAt != null) {
                    const {mode, n} = this.fixtureType(t).duration;
                    if (mode === 'countdown' && this.turn - t.revealedAt >= n) {
                        this.removeFixture(t);
                        this.fx(t.x, t.y, '', '--' + t.type, {vanish:true});
                    }
                }
            }
        },
        
        /*  Shop f's stock is rolled again (see shop), what was there gone, and it's next
            rolled restock turns from now (on the schedule: see below). */
        restock: function(f) {
            const kind = this.fixtureType(f);
            f.inventory = {items:[]};
            this.rollItems(f, kind.contents, Math.random);
            if (kind.shop) this.stockSpecials(f, Math.random);
            f.restockAt = this.turn + (kind.shop?.restock ?? Infinity);
            this.schedule('restock', f);
        },
        
        /*  Shop f gets what it keeps for a few (its kind's shop's specials: see shop, and
            Trade.stockFor), rolled by rng. */
        stockSpecials: function(f, rng) {
            const got = {inventory:{items:[]}};
            this.rollItems(got, this.fixtureType(f).shop.specials, rng);
            for (const it of got.inventory.items) {
                it.special = true;
                f.inventory.items.push(it);
            }
        },
        
        /*  How much liquid fixture f holds (see holds), in mL (0 for one that holds none). */
        heldMl: function(f) {return Parts.total(f.liquid);},
        
        /*  Takes up to ml mL of the liquid fixture f holds (see holds), each fluid in its
            share. Returns what was taken, {fluid:mL}. */
        takeHeld: function(f, ml) {
            const all = this.heldMl(f);
            return Parts.split(f.liquid ?? {}, all > 0 ? Math.min(1, ml / all) : 0);
        },
        
        /*  What of parts ({fluid:mL}), poured out or wrung out onto cell (x, y) by one of
            your pieces, lies there (see Flasks.playerPour, Absorbents.playerWring): all of
            it but what a fixture there takes in (see offerings), into its offered
            ({fluid:mL}), told with a word; an altar sanctified by it, once what it's had is
            enough (see portal), said so too. parts isn't changed. */
        offerAt: function(x, y, parts) {
            const f = this.gameMap.fixtures.get(this.key(x, y)),
                takes = f ? this.fixtureType(f).offerings : null,
                rest = {...parts},
                taken = {};
            for (const fluid of takes ?? []) {
                if (rest[fluid] > 0) {
                    taken[fluid] = rest[fluid];
                    delete rest[fluid];
                }
            }
            const ml = Parts.total(taken);
            if (ml > 0) {
                f.offered ??= {};
                for (const [fluid, n] of Object.entries(taken)) f.offered[fluid] = (f.offered[fluid] ?? 0) + n;
                this.fx(x, y, i18n('fx-offered', this.fixtureType(f).name,
                    this.itemLabel({kind:pkg.liquids.LIQUID, parts:taken, count:ml})), '--place-ink', {});
                // (Enough, an altar's sanctified: Maynard, 12-20, see Prayer.js)
                const portal = this.fixtureType(f).portal;
                if (portal && !f.state?.sanctified &&
                    Object.entries(portal.sanctify).every(([fluid, need]) => (f.offered[fluid] ?? 0) >= need)) {
                    this.rememberFixture(f.x, f.y);
                    f.state = {...f.state, sanctified:true};
                    this.world.changed(); // (it glows its god's color now)
                    this.fx(x, y, i18n('fx-sanctified', this.fixtureName(f)), '--place-ink', {delay:400});
                    this.logCombat({kind:'sanctified', a:null, altar:this.fixtureName(f)});
                }
            }
            return rest;
        },
        
        /*  Turns left before a countdown fixture is gone, or null. */
        turnsLeft: function(t) {
            const {mode, n} = this.fixtureType(t).duration;
            return mode === 'countdown' && t.revealedAt != null ? Math.max(0, n - (this.turn - t.revealedAt)) : null;
        }
    });
    
    // Fixtures decay (see Decayable.js): as if broken, what they decay into (if anything) in
    // their place; what's in one is gone with it, unless its decay keeps it.
    // What's harvested grows back, and a shop restocks, when it's due (see Schedule.js: its
    // regrowAt, its restockAt), in any map in play: the fixture on its cell (a copy of the
    // one scheduled, it may be: one put there by hand, say)
    const onCell = function(f) {return this.world.fixtures.get(this.key(f.x, f.y)) ?? null;},
        placed = f => f,
        allFixtures = function(fn) {
            for (const f of this.world.fixtures.values()) fn(f);
        };
    pkg.Schedule.handle('regrow', {
        resolve:onCell,
        due:f => f.regrowAt ?? null,
        where:placed,
        fire:function(f) {
            this.rememberFixture(f.x, f.y);
            f.state = {...f.state, grown:true};
            delete f.regrowAt;
        },
        each:allFixtures
    });
    pkg.Schedule.handle('restock', {
        resolve:onCell,
        due:f => Number.isFinite(f.restockAt) ? f.restockAt : null,
        where:placed,
        fire:function(f) {this.restock(f);},
        each:allFixtures
    });
    
    pkg.Decayable.handle({
        is:thing => thing.subtype !== undefined && FIXTURE_TYPES.includes(thing.type),
        decayOf:function(f) {return this.fixtureType(f).decay;},
        each:function(fn) {
            for (const f of this.world.fixtures.values()) fn(f);
        },
        where:function(f) {return this.world.fixtures.get(this.key(f.x, f.y)) === f ? f : null;},
        decay:function(f, decay) {
            if (!decay.contentsPreserved) delete f.inventory;
            this.removeFixture(f, decay.into);
        }
    });
})(hc);
