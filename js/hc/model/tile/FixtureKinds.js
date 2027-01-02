/*  The kinds of fixture (what sits on the ground of a cell: see Fixtures.js), hc.fixtures,
    from data/environs.json5's "fixtures" (see Subtypes.js), made usable; and what a map's
    file puts at its places (parsePlacedFixtures).
    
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
      the wall it's in, swung back open, a bar behind it barred), "portcullis" (Maynard, 12-30: along the wall
      it's in, as a door, a frame in its borderColor round three round bars in its fillColor, its
      depth thick; its state's open, they're drawn up, sticking out of its top; with others beside
      it, one long frame round them all), "sconce" (Maynard, 12-30: a torch in a bracket,
      its height up, against the wall it faces: its stick in its fillColor, its flame in its
      borderColor while its state's lit is true), "ladder" (Maynard, 12-31: two rails
      and the rungs between, its height long, leaning on what it faces), "lever" (Maynard,
      12-31: a box, and an arm out of it, leaning the way it faces, or back, thrown), "bedroll" (Maynard, 1-2: a mat laid flat the
      way it faces, its pillow and its stripes in its borderColor), "puddle" (a blob as big as its
      size, its edge its own), or "crack" (Maynard, 12-11: a jagged line across its cell along a
      rect's line, zig-zagging like an irregular lightning bolt, as thick as its depth in the
      middle and thinning to points at its ends, each its own, by its cell: see
      RenderCells.footprintsOf).
    - size: how much of its cell its footprint takes (default 0.7: 1, edge to edge); taper,
      how much smaller its top is than its foot (default 0; 1, to a point: a stalagmite);
      a size can be [min, max]: each its own, by how tall it is of its kind's heights (an old
      tree; see Fixtures.fixtureSize);
      depth, how deep a rect is, across its line (default 0.35, of its cell); bands, how
      many bands of its border color go round a rect (default 0: an iron-bound chest's 4).
    - variants: {kind:chance}: what else a map's maker may lay in its place (Maynard, 12-29: a
      young tree, or an old one, for a tree), each on so many % of them (see variantOf).
    - loose: whether it can be moved (default false: it's built in, or grown there; Maynard,
      12-31): it goes down a slide it's on, and can be pushed and pulled (see Slides.js and
      Hauling.js); and weight, how much it weighs, in grams, with nothing in it (default 0);
    - ladder: the kind of item it is, taken down (see Ladders.js; Maynard, 12-31), null if it's
      no ladder; its height's how much it takes off a climb up what it faces;
    - bed: what lying on it does for weariness (see Beds.js; Maynard, 1-2), null for nothing:
      {item (the kind of item it is, rolled up; if not given, it stays where it is), rest (how
      many times as fast as sleep does it, resting there lifts weariness; 0 if not given) and
      sleep (how many times as fast as it would, sleeping there does; 1)};
    - lever: whether it works an elevator, the one it's set to (its works: see Elevators.js;
      Maynard, 12-31); which way it's thrown is in its state, thrown;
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
      cell's one across; 2 if not given); strength (0.6 if not given; 1's bright); restless,
      whether it writhes, reaching out unevenly, in place of a slow swell; steady, whether it
      does neither (so the board isn't drawn over and over for it); cycle, [least, most] turns
      (Maynard, 12-23: the Obsidian Passages' crystals): it waxes and wanes, from dark to its
      full strength and back, over a number of turns between those, each one's its own, from its
      cell, as is where it starts (see pkg.glowLevel). It pushes back the dark on a dark map
      (see GameMap.light), and lights what can be seen (see Light.js, glowOf, RenderGL.js).
      One with a discharge (below) that's spent is dark, its light coming back as it's nearer
      ready.
    - bubbles: true if bubbles swell and pop on it (Maynard, 12-30: a slime puddle; see
      RenderAir.layBoils), in its glow's color, or its fillColor, paler.
    - immunities: {damage type or category:%}, as a species' (see Damage.js): how likely it is
      to ignore an attack's damage of each type (Maynard, 12-30: a slime puddle, all but fire,
      cold, shock and radiant). One with these, and hp, is harmed by what's in the air over it
      too (see Gases.gasFixtures).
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
    - harvest: {"difficulty", "items", "regrow":[min, max], "regrowOnFail":[min, max]}: what can be harvested from it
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
    - shop: {"restock", "buys", "specials", "later"}: it's a shop (a store's counter: see Trade.js), and needs
      an inventory. What's in it is its stock, its contents, new (not worn), rolled when
      it's made and again every restock turns (restockAt, saved: on the schedule, see
      Schedule.js),
      dropping what was there. It can't be got at but by buying (nothing in it taken,
      eaten, drunk or filled from, nothing put in it but by selling). buys: the item
      categories it buys (see items.json5: itemCategories), or subcategories ("material.ore").
      specials: a list of items (none, if not given), rolled with its stock, that it shows only
      to a few (item.special: see Trade.stockFor). later: [{"when", "items"}] (Maynard, 12-31:
      wormwood, once you've brought the apothecary hers): items it stocks too, each time it's
      rolled while when holds, any condition the quests can ask (see Quests.js).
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
      poured lies (see offerAt). What's thrown there in a flask that breaks goes in too.
    - cleansed: {"by":{fluid:mL}, "into"}: with that much of each fluid offered on it (they have
      to be among its offerings), it's gone, and the surface mix into is where it was, in a
      basin if it's liquid (Maynard, 12-30: a slime puddle, 50 mL of holy water, a slime pool;
      see offerAt, cleanse).
    - portal: {"turns":[min, max], "sanctify":{fluid:mL}, "fire"}: it's an altar (Maynard, 12-20:
      see Prayer.js), which praying to its god opens onto another (its to), for a while:
      turns rolled each time. It needs a state "sanctified" and "open" (both true or false).
      It's sanctified once that much of each fluid has been offered on it (see offerAt:
      the altar, 50 mL of blood), or from the start (its map's file: see
      parsePlacedFixtures). With fire (Maynard, 1-1: Kryzaroth's), not till there's a fire on
      its cell too, that hot (%), or something lit lying there (see Fixtures.tendAltars). Each one's god and to are its own (f.god, f.to), from its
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
      "xpProgression", "free", "crumbles"}: it's a creature generator (Maynard, 12-11, after
      Gauntlet's: see LocalizedSpawnGenerator.js), making enemies near it while one of your
      pieces is near, till it's broken. spawns: an enemy or group id (see Enemies.js), or
      {id:weight} to pick one from each time, or a list of ids, taken in turn, over and over;
      spawnRate: the turns between them (default 4), [least, most], rolled each time, or a
      formula of spawnCount (how many it's made), activeCount (how many of them are alive) and
      level (your highest piece's level); maxSpawned, the most it makes (default 0: no limit;
      [least, most], rolled for each); maxActive, the most of them alive at once (default 3; 0,
      no limit: it waits till one's dead); spawnDistance ([min, max], default [0, 1]): how far
      from it they come up; wanderRange ([3, 6]) and aggroRange ([8, 12]): how far from it each
      wanders, with none of your pieces to go after, and how far from it one of yours can be for
      it to go after it (each rolled from the range for each, see Spawners.js); protectGenerator
      (0 to 100, default 50): how many in a hundred of them guard it (go after what threatens
      it, however far); activeRange (default 15): how near it one of your pieces has to be for
      it to make any; destroyXp (default 0), the xp the piece of yours that breaks it gets, if
      it isn't spent; and xpProgression (default "xp * 0.75 ^ spawnCount"), a formula of xp
      (what an enemy it spawns is worth, as its kind says: see Characters.js) and spawnCount
      (how many it made before that one: 0 for the first) for what that one's worth, in xp
      points (not below 0), so one can't be farmed; and free (default false): it makes them
      wherever your pieces are on its map, and they roam it (Maynard, 12-27: the Skarumam's; its
      ranges are nothing to it); and crumbles (default true if it's free, else false): it's gone
      once it's made its last, else it stands there spent, making no more, and can still be
      broken (Maynard, 12-28). A step of yours into one in the way attacks it (see
      Movement.boardView: target), as into an enemy; enemies don't break it (see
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
      it (planks, blocks: default 4). */
(pkg => {
    'use strict';
    
    const {
            Subtypes, itemKinds:{parseLimits, parseItemList, unknownIn}, Decayable:{parseDecay},
            FIXTURE_HARM, FIXTURE_FEATURE, FIXTURE_TYPES, DAMAGE_BLUDGEONING,
            isNatNum, isIntOfAtLeast, clamp,
            check
        } = pkg,
        {optString, optPercent, num, nonNeg, pos} = check,
        
        SHAPES = ['flat', 'ring', 'fade'],
        // (What a spawner's spawnRate can be a formula of, and its xpProgression: see
        // spawner)
        SPAWNER_VARS = ['spawnCount', 'activeCount', 'level'],
        SPAWN_XP_VARS = ['xp', 'spawnCount'],
        // (How a feature can be drawn: see shape, above)
        FEATURE_SHAPES = ['hex', 'circle', 'square', 'triangle', 'rect', 'door', 'portcullis', 'sconce', 'crack', 'puddle', 'ladder', 'lever', 'chalk', 'bedroll'],
        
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
                        actions[name] = {from, when, set, onStep:a.onStep ?? false, label:a.label || pkg.capitalize(name)};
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
        
        /*  A kind's harvest (see harvest), {difficulty, items, regrow:{min, max}, regrowOnFail:
            {min, max}, or null for as regrow}: null
            without one, undefined if it doesn't make sense. */
        parseHarvest = v => v === undefined ? null :
            isNatNum(v?.difficulty) && parseItemList(v.items) && parseSpan(v.regrow) && (v.regrowOnFail === undefined || parseSpan(v.regrowOnFail)) ?
                {
                    difficulty:v.difficulty, items:parseItemList(v.items), regrow:parseSpan(v.regrow),
                    regrowOnFail:v.regrowOnFail === undefined ? null : parseSpan(v.regrowOnFail)
                } : undefined,
        
        /*  A kind's spores (see spores), {gas, perDamage}: null without them, undefined if
            they don't make sense (a gas that isn't known is warned of once the data's in:
            see DataCheck.js). */
        parseSpores = v => v === undefined ? null :
            typeof v?.gas === 'string' && !!v.gas && Number.isFinite(v.perDamage) && v.perDamage > 0 ?
                {gas:v.gas, perDamage:v.perDamage} : undefined,
        
        /*  A kind's emits (see emits), {gas, amount, every, lasts, upTo}: null without it, undefined
            if it doesn't make sense (a gas that isn't known is warned of: see DataCheck.js). */
        parseEmits = v => {
            if (v === undefined) return null;
            const {gas, amount, every = null, lasts = 1, upTo = null} = pkg.isObj(v) ? v : {};
            return typeof gas === 'string' && !!gas && Number.isFinite(amount) && amount > 0 && isIntOfAtLeast(lasts, 1) &&
                (upTo === null || (Number.isFinite(upTo) && upTo > 0 && upTo <= 100 && every === null)) &&
                (every === null || (Array.isArray(every) && every.length === 2 && every.every(n => isIntOfAtLeast(n, lasts + 1)) && every[0] <= every[1])) ?
                {gas, amount, every:every && [...every], lasts, upTo} : undefined;
        },
        
        /*  A kind's bed (see bed), {item, rest, sleep}: null without it, undefined if it doesn't
            make sense. */
        parseBed = v => {
            if (v === undefined) return null;
            const {item = null, rest = 0, sleep = 1} = pkg.isObj(v) ? v : {}, times = n => Number.isFinite(n) && n >= 0;
            return pkg.isObj(v) && (item === null || typeof item === 'string' && !!item) && times(rest) && times(sleep) ? {item, rest, sleep} : undefined;
        },
        
        /*  A kind's holds (see holds), {fluid, capacity, refill}: null without it,
            undefined if it doesn't make sense (a fluid that isn't known is warned of once
            the data's in: see DataCheck.js). */
        parseHolds = v => v === undefined ? null :
            typeof v?.fluid === 'string' && !!v.fluid && Number.isFinite(v.capacity) && v.capacity > 0 &&
            (v.refill === undefined || (Number.isFinite(v.refill) && v.refill >= 0)) ?
                {fluid:v.fluid, capacity:v.capacity, refill:v.refill ?? 0} : undefined,
        
        // (Its offerings: see above; a fluid that isn't known is warned of once the data's
        // in, see DataCheck.js)
        parseOfferings = v => v === undefined ? null :
            Array.isArray(v) && v.length && v.every(id => typeof id === 'string' && !!id) ? [...new Set(v)] : undefined,
        
        // (What cleanses it: see above)
        parseCleansed = v => v === undefined ? null :
            pkg.isObj(v?.by) && Object.keys(v.by).length && Object.values(v.by).every(ml => Number.isFinite(ml) && ml > 0) &&
            typeof v.into === 'string' && !!v.into ? {by:{...v.by}, into:v.into} : undefined,
        
        // (An altar's portal: see above)
        parsePortal = v => v === undefined ? null :
            parseSpan(v?.turns) && v.turns[0] >= 1 && pkg.isObj(v.sanctify) && Object.keys(v.sanctify).length &&
            Object.values(v.sanctify).every(ml => Number.isFinite(ml) && ml > 0) && (v.fire === undefined || (Number.isFinite(v.fire) && v.fire > 0)) ?
                {turns:parseSpan(v.turns), sanctify:{...v.sanctify}, fire:v.fire ?? 0} : undefined,
        
        // (A shop's: see above)
        parseShop = v => v === undefined ? null :
            isIntOfAtLeast(v?.restock, 1) && Array.isArray(v.buys) && v.buys.every(c => optString(c) && !!c) &&
            parseItemList(v.specials) && Array.isArray(v.later ?? []) &&
            (v.later ?? []).every(l => optString(l?.when) && !!l.when && parseItemList(l.items)?.length > 0) ?
                {
                    restock:v.restock, buys:[...v.buys], specials:parseItemList(v.specials),
                    later:(v.later ?? []).map(({when, items}) => ({when, items:parseItemList(items)}))
                } : undefined,
        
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
            isn't known is warned of once the data's in: see DataCheck.js). */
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
        
        // A kind's variants (see above): [[id, chance]], or undefined if they don't make sense
        parseVariants = v => {
            const list = pkg.isObj(v) ? Object.entries(v) : [];
            return list.length && list.every(([, n]) => Number.isFinite(n) && n > 0) && list.reduce((sum, [, n]) => sum + n, 0) <= 100 ? list : undefined;
        },
        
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
                    shape:e.shape ?? 'hex', size:Array.isArray(e.size) ? e.size[1] : e.size ?? 0.7,
                    sizes:Array.isArray(e.size) ? [...e.size] : null, variants:e.variants == null ? null : parseVariants(e.variants), taper:e.taper ?? 0, depth:e.depth ?? 0.35,
                    orientable:e.orientable ?? false, loose:e.loose ?? false, weight:e.weight ?? 0, ladder:e.ladder ?? null, bed:parseBed(e.bed), lever:e.lever ?? false,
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
                    cleansed:parseCleansed(e.cleansed),
                    immunities:e.immunities ?? null,
                    bubbles:e.bubbles ?? false,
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
                    ['size', num(own.size) && own.size > 0 && own.size <= 1.2 &&
                        (!own.sizes || own.sizes.length === 2 && num(own.sizes[0]) && own.sizes[0] > 0 && own.sizes[0] <= own.size && !!own.heights),
                    'should be a number above 0, at most 1.2, or, with a height that\'s [min, max], [min, max]'],
                    ['variants', own.variants !== undefined, 'should be {fixture id:% of them (above 0, 100 at most in all)}'],
                    ['depth', num(own.depth) && own.depth > 0 && own.depth <= 1.2, 'should be a number above 0, at most 1.2'],
                    ['taper', num(own.taper) && own.taper >= 0 && own.taper <= 1, 'should be a number from 0 to 1'],
                    ['orientable', typeof own.orientable === 'boolean', 'should be true or false'],
                    ['loose', typeof own.loose === 'boolean', 'should be true or false'],
                    ['lever', typeof own.lever === 'boolean', 'should be true or false'],
                    ['ladder', own.ladder === null || typeof own.ladder === 'string' && own.orientable === true, 'should be a kind of item\'s id, on something orientable'],
                    ['bed', own.bed !== undefined, 'should be {item (an item\'s id), rest, sleep (numbers, at least 0)}'],
                    ['weight', num(own.weight) && own.weight >= 0, 'should be a number, at least 0 (grams)'],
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
                    ['harvest', own.harvest !== undefined, 'should be {difficulty, items (a list), regrow:[min, max], regrowOnFail:[min, max], if given}'],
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
                    ['cleansed', own.cleansed !== undefined, 'should be {by:{fluid:mL}, into (a surface mix)}'],
                    ['cleansed', !own.cleansed || Object.keys(own.cleansed.by).every(id => own.offerings?.includes(id)),
                        'should be by fluids among its offerings'],
                    ['immunities', own.immunities === null || pkg.Damage.isMap(own.immunities, optPercent),
                        'should be {damage type:% (0 to 100)}'],
                    ['bubbles', typeof own.bubbles === 'boolean', 'should be true or false'],
                    ['portal', own.portal !== undefined, 'should be {turns:[min, max] (at least 1), sanctify:{fluid:mL}, fire (%, above 0, if given)}'],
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
                    ['shop', own.shop !== undefined, 'should be {restock (turns, at least 1), buys (item categories), specials (a list of items, if given), ' +
                        'later ([{when (a condition), items (a list of items)}], if given)}'],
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
        };
    
    pkg.fixtures = new Subtypes('fixture', parseFixture);
    
    /*  The kind of fixture a map's maker lays for kind id: it, or one of its variants (see
        above), by a roll of rng if it has any. */
    pkg.variantOf = (id, rng) => {
        const variants = pkg.fixtures.get(id)?.variants;
        if (!variants) return id;
        let roll = rng() * 100;
        for (const [other, chance] of variants) {
            if ((roll -= chance) < 0) return pkg.fixtures.get(other) ? other : id;
        }
        return id;
    };
    // A fixture of a kind that isn't known: shown at once, doing nothing, not in the way.
    pkg.fixtures.fallback = parseFixture({type:FIXTURE_FEATURE});
    pkg.SPAWNER_VARS = SPAWNER_VARS;
    pkg.SPAWN_XP_VARS = SPAWN_XP_VARS;
    
    /*  How bright a light with wave (see glowOf) is on turn turn, 0 (dark) to 1 (its full
        strength): rising, holding, falling and dark in turn, about a quarter of its turns
        each; or with at and to (turns), coming back from the one to the other. */
    pkg.glowLevel = (wave, turn) => wave.to !== undefined ? clamp((turn - wave.at) / (wave.to - wave.at), 0, 1) :
        clamp(0.5 - 0.75 * Math.cos(2 * Math.PI * (turn / wave.turns + wave.from)), 0, 1);
    
    /*  The kinds of fixture of a type, as {value, label} options (for a map component's
        attrs: see ProximityTileGenerator.js and CavernsTileGenerator.js), with none ('')
        first if none is true. */
    pkg.fixtureOptions = (type, none = false) => () => [...none ? [{value:'', label:'none'}] : [],
        ...pkg.fixtures.list().filter(f => f.type === type).map(f => ({value:f.id, label:f.name}))];
    
    /*  A map file's "fixtures" (see GameMap.placeWaiting), made usable: each
        {"fixture":<kind>, "at":{"place":<name>}} (or "at":{"bridge":<id>}, on each cell in front
        of that level bridge of its that opens onto it, as {fixture, bridge}: Maynard, 12-30, a
        gate: see Bridges.frontOf), the kind put on the cell its tile
        generator picks for the place (see CavernsTileGenerator.js, Places), as {fixture,
        place}; with "buffer" (a name) and "rate" (mL a turn, at least 0), a spring's or a
        drain's own (see spring, drain), as {fixture, place, own:{buffer, rate}}; with
        "facing" (0 to 5, an index into hex.dirs), the way it faces, any kind's (Maynard,
        12-22, for the altars; without it, one that's orientable faces a way at random, and
        one that isn't is drawn along the walls round it: see RenderCells.axisOf); with "signs",
        a signpost's own (Maynard, 12-24: see Signs.js); with "contents" (as a kind's) what it
        holds, in place of its kind's, and with "locked", whether it is; with "follows",
        {state name:condition}, what of its state the quests' state decides, and "hums", what it
        hums to who's next to it (Maynard, 12-30: see Bound.js); with "secret", what it's hidden
        as till it's found (Maynard, 12-31: see Secrets.js). One that
        doesn't make sense (a kind that isn't known) is left out, with a warning (where
        says whose). */
    pkg.parsePlacedFixtures = (list, where) => {
        const isText = v => typeof v === 'string' && !!v,
            follows = ({state}, v) => pkg.isObj(v) && Object.entries(v).every(([name, src]) => {
            if (!Object.hasOwn(state, name)) return false;
            try {
                return !!pkg.quests.condition(src);
            } catch (err) {
                console.warn(where, 'a fixture\'s', name, 'follows', src + ':', err.message);
                return false;
            }
        });
        if (list === undefined) return [];
        if (!Array.isArray(list)) {
            console.warn(where, 'fixtures must be a list');
            return [];
        }
        return list.filter(f => {
            const kind = pkg.isObj(f) && typeof f.fixture === 'string' ? pkg.fixtures.get(f.fixture) : null,
                ok = !!kind && pkg.isObj(f.at) && isText(f.at.place ?? f.at.bridge) && !(f.at.place && f.at.bridge) &&
                    (f.follows === undefined || follows(kind, f.follows)) && (f.hums === undefined || isText(f.hums)) &&
                    (f.secret === undefined || !!pkg.secrets.parse(f.secret, why => console.warn(where, 'a fixture\'s secret', why))) &&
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
                    (f.contents === undefined || (!!kind.inventory && !!parseItemList(f.contents) && !unknownIn(parseItemList(f.contents)).length)) &&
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
                ...f.signs === undefined ? {} : {signs:pkg.signs.parse(f.signs)},
                ...f.follows === undefined ? {} : {follows:{...f.follows}}, ...f.hums === undefined ? {} : {hums:f.hums}
            };
            return {
                fixture:f.fixture, ...f.at.bridge ? {bridge:f.at.bridge} : {place:f.at.place}, ...Object.keys(own).length ? {own} : {},
                ...f.contents === undefined ? {} : {contents:parseItemList(f.contents)},
                ...f.locked === undefined ? {} : {locked:f.locked},
                ...f.secret === undefined ? {} : {secret:{...f.secret}}
            };
        });
    };
})(hc);
