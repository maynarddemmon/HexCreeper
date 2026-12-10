/*  Items and inventories (a module included in Game).
    
    An item kind (`items`, in data/items.json5) is what a thing is. It has a name, a
    description, and
        plural     its name for more than one (its name with an "s" if not given)
        material   the id of the material it's made of (see environs.json5's "materials")
        volume     its volume, in cubic centimeters
        weight     its weight, in grams: if not given, its volume times its material's
                   density (grams a cubic centimeter)
        capacity   the room it takes in an inventory (1 if not given; 0 takes none)
        stack      the most that make one stack (1 if not given: it doesn't stack)
        inventory  if things can be put in it: {capacity, weight, volume}, the most it can
                   hold (each without limit if not given). One that holds things doesn't
                   stack.
        equip      if a piece can equip it: {slot, damage, penetration, armor}. slot: one
                   of EQUIP_SLOTS (weapon, offhand, body, head, hands, feet); damage: a
                   weapon's [min, max], which replaces the piece's own (its species' or
                   profile's: unarmed) while it's equipped as its weapon; penetration: a
                   weapon's (it replaces the piece's own too; 0 if not given); armor: what
                   it adds to the piece's (0 if not given); cost: the action points
                   equipping it (or unequipping it) takes, in place of the equipCost
                   rule's (at least 0.1). One that's equipped doesn't stack.
        quench, satiates, rests  if it can be drunk or eaten: what a dose of it adds
                   to thirst, hunger and fatigue (in points: below 0 takes away; see
                   Needs.js). Each a number (for any species), or by species: {"goblin":100,
                   "hobgoblin":90, "*":5}, a species' own, else that of the nearest it
                   extends (a hobgoblin would have a goblin's), else "*"'s, else 0 (see
                   consumeEffects)
        heals      what a dose of it heals: points, or a heals map by damage type
                   ({"ALL":5, "radiant":0}: see Damage.js, Vitals.healMap)
        hurts      what a dose of it does to the piece, by damage type ({"poison.mold":1}:
                   see Damage.js), less its resistance (a goblin's to mold: none)
        swimmable, drowning
                   for a fluid, whether a piece can swim in it (true if not given), and what
                   it does to one in over its head that fails to stay afloat, or can't swim
                   in it (by damage type: DROWNING, if not given; see Liquids.swimStep)
        immersion  for a fluid, what it does to a piece in it, by damage type ({"fire":[1,
                   10]}: dice, rolled once for each tenth of the piece's height in it: see
                   Liquids.immerse), or null
        healsCrit  whether what it heals heals critical wounds too (holy water: see
                   Vitals.js, Wounds)
        treat      what First Aid does with it, if anything (a bandage: see SkillUses.js):
                   {heal, by damage type ({"KINETIC":[1, 6]}: see Damage.js), the range of
                   HP a success heals a wound of it ([min, max], rolled as damage is: a
                   type it heals nothing it doesn't treat); fumble, the range a fumble adds
                   to a critical wound ([1, 6] if not given)}
        durability how it wears, if it does (see Durability.js): {chance, % a use; loss,
                   [min, max]}; what can be equipped (has a slot) and doesn't stack wears
                   (3% and [1, 3]) if it doesn't say; null, it doesn't
        repairKit  a repair kit's: the id of the skill it's for (Weaponsmithing...), a try
                   at a repair using one up (see Repair.js)
        tool       a digging tool's (a pickaxe, sledgehammer or shovel), what it does
                   better than a weapon, swung (see Digging.js): {solids, fixtures,
                   organic: each {penetration, damage}, what its penetration and damage are
                   multiplied by against a wall or floor, a fixture, and a wall or floor of
                   an organic material (see Solids.js: and solids' too); debris: {large,
                   small}, what the debris it knocks off is multiplied by, the first of a
                   material's (its large piece) and the rest (see Terrain.dropDebris);
                   shovel: the most it shovels at once (grams), or 0}. Each 1 if not given.
        absorbs    a rag's or a sponge's: it soaks up liquid (see Absorbents.js), {ml, the
                   most each holds; keeps, how much wringing it out leaves in each (less
                   than ml); area, square meters each dries over, as the ground does (see
                   Flow.js: evaporates)}
        dose       how many of it are eaten or drunk at once (1 if not given; what's left,
                   if fewer, does as much less)
        consumeCost  the action points eating or drinking it takes, in place of the
                   consumeCost rule's (at least 0.1)
        fluid      whether it's a fluid (water): it goes only in what holds fluids (an
                   inventory with "fluids":true: a flask), and nothing else goes there. It's
                   counted in its volume (a milliliter of water is one).
        loose      (with fluid) whether it's a loose material (gravel, dirt, ice): it lies
                   on the ground in what's on a cell, as a fluid does (see Solids.js:
                   surfaceMixes), but isn't drunk or filled from it
        adjective  what something soaked with it (most of it, or all) is ("wet" for water,
                   "bloody", "oily": see Absorbents.soakAdjective), if anything
        category   what sort of thing it is (weapon, food...): one of the data's
                   "itemCategories", which an inventory lists in that order, after what's
                   equipped (see inventoryOrder); last, if not given
        subcategory  what sort of weapon or armor it is (short_blade, bow, shield...):
                   the skill using it uses is the one with it (see Skills.js). Everything
                   with equip needs one a skill has.
        decay      if it decays, when and into what (see Decayable.js): an item decayed
                   into a kind that stacks is as many of it, else one; what was in it goes
                   into what held it (a piece's, or the ground under it, if it can't
                   carry it)
    Entries can extend others (see Subtypes.js).
    
    An item is plain data, saved with the game: {id, kind, count}, count being how many
    there are (a stack: they're one item), and inventory if its kind has one, and name if
    it has its own (a corpse: "goblin corpse"). Item ids are the game's (nextItemId), apart
    from pieces'.
    
    An inventory is {items:[...]}. A holder is what has one: a piece (what it carries), a
    cell's ground (what's on the ground there: GameMap.ground, key -> {x, y, inventory}) or
    an item (what's in it: so inventories nest, a corpse holding a sack holding coins). What
    a holder holds can't come to more than its limits:
        capacity  each stack takes its kind's capacity
        weight    each item's weight, with what's in it
        volume    each item's own volume (what's in it is inside it)
    A piece's limits are the carryCapacity (of its slots too: see Combat.slotsOf),
    carryWeight and carryVolume rules', of its stats, and what it has equipped takes up
    no capacity; a cell's, the groundCapacity, groundWeight and groundVolume rules'; an item's,
    its kind's. Some things are put in whatever the limits (force): what a piece had when
    it died goes into its corpse, and the corpse onto the ground, and an enemy starts with
    what its profile gives it.
    
    When a piece dies it leaves its remains on its cell: its species' corpse (an item kind:
    "corpse" if it doesn't say), holding all it had, named for it (see leaveRemains). A
    species whose corpse is "none" leaves nothing of itself, only what it had.
    
    Gold is an item (ITEM_GOLD, gold coins): the tile generators leave piles of it on the
    ground, the fallen carry it, chests hold it; any piece of yours picks it up (see
    Collect.js), and placing a piece spends it (see spendGold). Your gold is all your
    pieces carry (see goldHeld); what they've found (Game.goldFound) is all the gold that's
    gone into what they carry from anywhere else (the ground, a corpse, a chest), but what
    one of them left there (see _move, Collect.collectOnce), spent or not.
    
    A fixture can be a holder too: a container (a chest, a table: see Fixtures.js). What a
    piece of yours can get at (its reach: see reachHolders) is what it carries, the ground
    under it, and the containers you know of on its cell or next to it (what's in one only
    while its access allows: an open chest), and what's in all those, all the way down;
    only so far up and down (see Terrain.reachOf), but further down, it can put things
    there.
    Whatever it can get at it can take (into what it carries), drop (onto the ground under
    it), or transfer (into any other holder it can get at), as much of it as fits, for the
    takeCost, dropCost and transferCost rules' action points; and it can take all that's in
    a holder, a thing at a time, while its points last (see playerTake, playerDrop,
    playerTransfer and playerTakeAll). */
(pkg => {
    'use strict';
    
    let categories = []; // the item categories, in order (see Items.defineCategories)
    
    const {I18N:{get:i18n}} = myt,
        {
            Subtypes, isObj, attrs:{evaluate, evaluateTable}, Decayable:{parseDecay}, approach,
            STATS, STAT_VARS, CAPACITY_VARS, ITEM_GOLD, EQUIP_SLOTS, VITAL_UNIT, MAX_INCREMENT,
            formatVolume,
            isNatNum, isIntOfAtLeast, rollBetween,
            check
        } = pkg,
        {optString, nonNeg, natRange, optBool} = check,
        
        DEFAULT_CORPSE = 'corpse', // what a species leaves when it dies, if it doesn't say
        NO_CORPSE = 'none',        // a species that leaves no corpse
        
        // A list of ids (a fluid's traits, what holds fluids withstands), or null
        isIdList = v => Array.isArray(v) && v.every(id => optString(id) && id),
        
        // An inventory's limits as the data has them, made usable ({capacity, weight,
        // volume}, Infinity for none; fluids: whether it holds fluids, and only them; and
        // withstands: the fluid traits it can hold, ids), or null.
        parseLimits = v => {
            const limits = {
                capacity:v?.capacity ?? Infinity,
                weight:v?.weight ?? Infinity,
                volume:v?.volume ?? Infinity
            };
            return isObj(v) && Object.values(limits).every(n => n === Infinity || nonNeg(n)) &&
                (v.fluids === undefined || typeof v.fluids === 'boolean') && isIdList(v.withstands ?? []) ?
                {...limits, fluids:v.fluids === true, withstands:[...v.withstands ?? []]} : null;
        },
        
        /*  A fluid's spill as the data has it (see items.json5), {color (#rgb or #rrggbb),
            opacity (0 to 1), full (mm, above 0), deep (mm, past full, or null)}; null for
            none; or undefined if it isn't one. */
        parseSpill = (v, fluid) => {
            if (v === undefined || v === null) return null;
            if (!isObj(v)) return undefined;
            const {color, opacity = 1, full = 1, deep = null} = v;
            return fluid && /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.test(color ?? '') && nonNeg(opacity) && opacity > 0 &&
                opacity <= 1 && nonNeg(full) && full > 0 &&
                (deep === null || (nonNeg(deep) && deep > full)) ? {color, opacity, full, deep} : undefined;
        },
        
        /*  An item kind as the data has it, made usable ({plural, material, volume,
            weight, capacity, stack, inventory}: inventory null if it holds nothing; for a
            fluid, flow, film and evaporates, and a loose material, soaks: see Flow.js; for a
            fluid, spill, how it's drawn on the ground, or null: see parseSpill), or null if it
            isn't, saying why in at (a Problems: see Check.js). */
        parseItem = (entry, id, at = check.problems()) => {
            const material = entry.material === undefined ? null : pkg.solids.getMaterial(entry.material) ?? undefined,
                volume = entry.volume,
                capacity = entry.capacity ?? 1,
                stack = entry.stack ?? 1,
                inventory = entry.inventory === undefined ? null : parseLimits(entry.inventory) ?? undefined,
                equip = entry.equip === undefined ? null : parseEquip(entry.equip, at.at('equip')),
                ammo = entry.ammo === undefined ? null : parseAmmo(entry.ammo),
                missile = entry.missile === undefined ? null : parseMissile(entry.missile),
                treat = entry.treat === undefined ? null : parseTreat(entry.treat),
                absorbs = entry.absorbs === undefined ? null : parseAbsorbs(entry.absorbs),
                tool = entry.tool === undefined ? null : parseTool(entry.tool),
                repairKit = entry.repairKit ?? null,
                durability = entry.durability === undefined ?
                    (equip?.slot && stack === 1 ? {...DEFAULT_DURABILITY, loss:[...DEFAULT_DURABILITY.loss]} : null) :
                    entry.durability === null ? null : parseDurability(entry.durability),
                {
                    dose = 1, consumeCost = null, fluid = false, category = null, subcategory = null,
                    autocollect = false, absorbed = false, mixes = true, dissolves = null, loose = false, healsCrit = false,
                    adjective = null,
                    flow = FLUID_FLOW.flow, film = FLUID_FLOW.film, evaporates = FLUID_FLOW.evaporates,
                    soaks = FLUID_FLOW.soaks
                } = entry,
                decay = parseDecay(entry.decay),
                spill = parseSpill(entry.spill, entry.fluid === true),
                effects = Object.fromEntries(CONSUME_EFFECTS.map(e => [e, parseBySpecies(entry[e])])),
                heals = entry.heals ?? 0,
                hurts = entry.hurts ?? null,
                immersion = entry.immersion ?? null,
                swimmable = entry.swimmable ?? true,
                drowning = entry.drowning ?? (entry.fluid === true ? DROWNING : null),
                // (Each that's wrong, why: see Check.js)
                ok = at.all(entry, [
                    ['plural', optString],
                    ['material', material !== undefined, 'should be a material (see environs.json5: materials)'],
                    ['volume', nonNeg],
                    ['weight', entry.weight === undefined || nonNeg(entry.weight), 'should be ' + nonNeg.says],
                    ['capacity', isNatNum(capacity), 'should be ' + check.nat.says],
                    ['stack', isIntOfAtLeast(stack, 1), 'should be a whole number, at least 1'],
                    ['inventory', inventory !== undefined,
                        'should be its limits: {capacity, weight, volume, fluids, withstands}'],
                    ['stack', !(inventory && stack > 1), 'should be 1 for something with an inventory'],
                    ['ammo', ammo !== undefined, 'should be {type, damage (dice by damage type), penetration}'],
                    ['missile', missile !== undefined,
                        'should be {shape ("line", "dot" or "cross"), length, width, size, spin}'],
                    ['treat', treat !== undefined, 'should be {heal (dice by damage type), fumble:[min, max]}'],
                    ['absorbs', absorbs !== undefined, 'should be {ml (above 0), keeps (less than ml), area}'],
                    ['absorbs', !(absorbs && inventory), 'can\'t be on something with an inventory'],
                    ['tool', tool !== undefined,
                        'should be {solids, fixtures, organic: {penetration, damage}, debris:{large, small}, shovel}'],
                    ['durability', durability !== undefined, 'should be {chance (%), loss:[min, max]}, or null'],
                    ['repairKit', repairKit === null || (optString(repairKit) && !!repairKit), 'should be a skill id'],
                    ['durability', !(durability && stack > 1), 'should be null for something that stacks'],
                    ...CONSUME_EFFECTS.map(e => [e, !!effects[e], 'should be a number, or {species id:number}']),
                    ['heals', pkg.Damage.isMap(heals, Number.isFinite, {number:true}),
                        'should be HP, or {damage type:HP} (see Damage.js)'],
                    ['hurts', hurts === null || pkg.Damage.isMap(hurts, v => nonNeg(v), {types:true}),
                        'should be {damage type:points}'],
                    ['immersion', immersion === null || (fluid === true && isDice(immersion)),
                        'should be dice by damage type, on a fluid'],
                    ['swimmable', typeof swimmable === 'boolean', 'should be true or false'],
                    ['drowning', drowning === null || (fluid === true && isDice(drowning)),
                        'should be dice by damage type, on a fluid'],
                    ['dose', isIntOfAtLeast(dose, 1), 'should be a whole number, at least 1'],
                    ['consumeCost', consumeCost === null || (nonNeg(consumeCost) && consumeCost > 0),
                        'should be a number above 0'],
                    ['fluid', typeof fluid === 'boolean', 'should be true or false'],
                    ['category', category === null || optString(category), 'should be a category id'],
                    ['subcategory', subcategory === null || optString(subcategory), 'should be a subcategory id'],
                    ['decay', decay !== undefined, 'should be what it decays into, and when (see Decayable.js)'],
                    ...['autocollect', 'absorbed', 'mixes', 'loose', 'healsCrit'].map(k =>
                        [k, typeof {autocollect, absorbed, mixes, loose, healsCrit}[k] === 'boolean', 'should be true or false']),
                    ['dissolves', dissolves === null || (optString(dissolves) && !!dissolves && !fluid),
                        'should be a fluid\'s id, on something that isn\'t a fluid'],
                    ['adjective', adjective === null || (optString(adjective) && !!adjective), 'should be text'],
                    ['loose', !loose || fluid, 'should be on a fluid'],
                    ['flow', nonNeg(flow) && flow >= 0 && flow <= 1, 'should be a number from 0 to 1'],
                    ['film', nonNeg(film), 'should be ' + nonNeg.says],
                    ['evaporates', nonNeg(evaporates), 'should be ' + nonNeg.says],
                    ['soaks', nonNeg(soaks) && soaks >= 0 && soaks <= 1, 'should be a number from 0 to 1'],
                    ['spill', spill !== undefined, 'should be {color, opacity, full, deep}, on a fluid']
                ]) && equip !== undefined; // (parseEquip says why it isn't)
            return ok ? {
                plural:entry.plural || entry.name + 's',
                material:entry.material ?? null,
                volume,
                weight:entry.weight ?? volume * (material?.density ?? 0),
                capacity, stack, inventory, equip, ammo, missile, treat, absorbs, tool, durability, repairKit, ...effects, heals:structuredClone(heals),
                hurts:structuredClone(hurts), immersion:structuredClone(immersion), swimmable,
                drowning:structuredClone(drowning), dose, consumeCost, fluid, category,
                subcategory, decay, autocollect:autocollect && stack > 1, absorbed, mixes, dissolves, loose, adjective,
                healsCrit, flow, film, evaporates, soaks, spill
            } : null;
        },
        
        // How a fluid lying on the ground runs, wets it and dries, and how much of a liquid a
        // loose material soaks up, if its kind doesn't say (see Flow.js): flow, the share of
        // the way to level it runs in a turn (as water); film, the mm it leaves on a cell
        // (that doesn't run); evaporates, the mm that dries off a cell in a hundred turns
        // (it stays); soaks, the share of a loose material's depth of liquid it holds
        FLUID_FLOW = {flow:1, film:0.2, evaporates:0, soaks:0},
        
        // What eating or drinking an item can do (see parseItem)
        CONSUME_EFFECTS = ['quench', 'satiates', 'rests'],
        DROWNING = {suffocation:[1, 6]}, // what a fluid does to one drowning in it, if it doesn't say
        
        // How deep (mm) the liquid lying on a cell must be to drink or fill from it (see
        // fluidAt)
        SOURCE_DEPTH = 10,
        
        /*  One of them as the data has it, made usable: by species, {id:n, "*":n} (a
            number for any species is {"*":n}; none is {}), or null if it isn't. */
        parseBySpecies = v => v === undefined ? {} : Number.isFinite(v) ? {'*':v} :
            isObj(v) && Object.values(v).every(Number.isFinite) ? {...v} : null,
        
        // Maps by damage type of points (a number: all of them; see Damage.js): one times f,
        // two added together, and the most one gives
        scaleMap = (m, f) => isObj(m) ? Object.fromEntries(Object.entries(m).map(([k, v]) => [k, v * f])) : m * f,
        addMaps = (a, b) => {
            if (!isObj(a) && !isObj(b)) return a + b;
            const out = isObj(a) ? {...a} : a ? {ALL:a} : {};
            for (const [k, v] of Object.entries(isObj(b) ? b : b ? {ALL:b} : {})) out[k] = (out[k] ?? 0) + v;
            return out;
        },
        mostOf = m => isObj(m) ? Math.max(0, ...Object.values(m)) : m ?? 0,
        
        /*  A weapon's attacks as the data has them, made usable (see Attacks.js), or
            undefined if they aren't: {melee:{range:[min, max], close}, thrown:{increment,
            minRange, close}, ranged:{increment, maxIncrements, minRange, close, ammo}},
            each if given (none: melee, at range [1, 1]). close: the accuracy it has
            inside its least range (null: it can't attack that close); increment from 1 to
            MAX_INCREMENT hexes; ammo, the ammo types it shoots. */
        parseAttacks = v => {
            if (v === undefined) return {melee:{range:[1, 1], close:null}};
            const close = c => c === undefined || c === null ? null : nonNeg(Math.abs(c)) ? c : undefined,
                inc = n => Number.isInteger(n) && n >= 1 && n <= MAX_INCREMENT,
                out = {};
            if (!isObj(v)) return undefined;
            if (v.melee) {
                const range = v.melee.range ?? [1, 1];
                out.melee = {range:[...range], close:close(v.melee.close)};
                if (!natRange(range) || range[0] < 1 || out.melee.close === undefined) return undefined;
            }
            if (v.thrown) {
                const t = v.thrown;
                out.thrown = {increment:t.increment, minRange:t.minRange ?? 2, close:close(t.close)};
                if (!inc(out.thrown.increment) || !isIntOfAtLeast(out.thrown.minRange, 1) ||
                    out.thrown.close === undefined) return undefined;
            }
            if (v.ranged) {
                const r = v.ranged;
                out.ranged = {
                    increment:r.increment, maxIncrements:r.maxIncrements ?? 5, minRange:r.minRange ?? 2,
                    close:close(r.close), ammo:r.ammo
                };
                if (!inc(r.increment) || !isIntOfAtLeast(out.ranged.maxIncrements, 1) ||
                    !isIntOfAtLeast(out.ranged.minRange, 1) || out.ranged.close === undefined ||
                    !Array.isArray(r.ammo) || !r.ammo.every(optString)) return undefined;
            }
            // (One thrown, or shot, is melee only as far as it says.)
            return out;
        },
        
        /*  An equip's requires as the data has it, made usable ({stat:{min, max, hardMin,
            hardMax}}, null for no bound: {} if none), or undefined if it isn't: for any of
            STATS, {"min":n, "max":n, "hardMin":n, "hardMax":n}, any left out (no bound that
            way). Outside min and max, using it is harder (see statMisfit); outside hardMin
            and hardMax, it can't be equipped at all. */
        parseRequires = v => {
            if (v === undefined) return {};
            if (!isObj(v)) return undefined;
            const out = {},
                bound = n => n === undefined || n === null ? null : Number.isInteger(n) ? n : undefined,
                ordered = (a, b) => a === null || b === null || a <= b;
            for (const [stat, r] of Object.entries(v)) {
                if (!STATS.includes(stat) || !isObj(r)) return undefined;
                const b = {min:bound(r.min), max:bound(r.max), hardMin:bound(r.hardMin), hardMax:bound(r.hardMax)};
                if (Object.values(b).includes(undefined) || !ordered(b.min, b.max) || !ordered(b.hardMin, b.hardMax) ||
                    Object.keys(r).some(k => !(k in b))) return undefined;
                out[stat] = b;
            }
            return out;
        },
        
        // Dice by damage type ({"slashing":[1, 8]}), and amounts by damage type, or a number
        // for all of them (armor, penetration): see Damage.js
        isDice = v => pkg.Damage.isMap(v, natRange, {types:true}),
        isAmounts = v => pkg.Damage.isMap(v, Number.isFinite, {number:true}),
        
        /*  An item kind's equip as the data has it, made usable ({slot, hands, damage (or
            null), penetration, armor, cost (or null), attacks}), or undefined if it isn't,
            saying why in at (a Problems: see Check.js). hands: 2 for a two-handed weapon
            (equipping it takes the offhand's off: see playerEquip). */
        parseEquip = (v, at = check.problems()) => {
            const equip = isObj(v) ? {
                    slot:v.slot, hands:v.hands ?? 1, damage:v.damage ?? null, penetration:v.penetration ?? 0,
                    armor:v.armor ?? 0, cost:v.cost ?? null, attacks:parseAttacks(v.attacks),
                    requires:parseRequires(v.requires)
                } : null;
            if (!equip) return at.bad('should be an object ({slot, damage, armor, ...})', v), undefined;
            // (No slot: it can't be equipped, but it has what it does: darts, thrown)
            return at.all(v, [
                ['slot', equip.slot === undefined || EQUIP_SLOTS.includes(equip.slot), 'should be one of ' + EQUIP_SLOTS.join(', ')],
                ['damage', equip.damage === null || isDice(equip.damage), 'should be dice by damage type ({"slashing":[1, 8]})'],
                ['hands', equip.hands === 1 || equip.hands === 2, 'should be 1 or 2'],
                ['attacks', equip.attacks !== undefined, 'should be {melee, thrown, ranged}, each as items.json5 says'],
                ['requires', equip.requires !== undefined, 'should be {stat:{min, max, hardMin, hardMax}}'],
                ['penetration', isAmounts(equip.penetration), 'should be a number, or {damage type:number}'],
                ['armor', isAmounts(equip.armor), 'should be a number, or {damage type:number}'],
                ['cost', equip.cost === null || (nonNeg(equip.cost) && equip.cost > 0), 'should be a number above 0']
            ]) ? structuredClone(equip) : undefined;
        },
        
        // A tool (see parseItem): {solids, fixtures, organic, debris, shovel}, each given,
        // else undefined
        parseTool = v => {
            const mult = (o, keys) => o === undefined ? Object.fromEntries(keys.map(k => [k, 1])) :
                    isObj(o) && Object.keys(o).every(k => keys.includes(k)) &&
                    keys.every(k => o[k] === undefined || (nonNeg(o[k]) && o[k] >= 0)) ?
                    Object.fromEntries(keys.map(k => [k, o[k] ?? 1])) : null,
                bonus = ['penetration', 'damage'],
                t = isObj(v) ? {
                    solids:mult(v.solids, bonus), fixtures:mult(v.fixtures, bonus), organic:mult(v.organic, bonus),
                    debris:mult(v.debris, ['large', 'small']), shovel:v.shovel ?? 0
                } : null;
            return t && t.solids && t.fixtures && t.organic && t.debris && nonNeg(t.shovel) && t.shovel >= 0 ? t : undefined;
        },
        
        // How an item wears if it doesn't say (see parseItem: durability), and a durability
        // as the data has it, made usable ({chance, loss}), else undefined
        DEFAULT_DURABILITY = {chance:3, loss:[1, 3]},
        parseDurability = v => isObj(v) && nonNeg(v.chance) && v.chance >= 0 && v.chance <= 100 && natRange(v.loss) ?
            {chance:v.chance, loss:[...v.loss]} : undefined,
        
        // An absorbs (see parseItem): {ml, keeps, area}, else undefined
        parseAbsorbs = v => isObj(v) && nonNeg(v.ml) && v.ml > 0 && nonNeg(v.keeps) && v.keeps >= 0 &&
            v.keeps < v.ml && nonNeg(v.area) && v.area >= 0 ? {ml:v.ml, keeps:v.keeps, area:v.area} : undefined,
        
        /*  What First Aid does with an item (see treat, above), as the data has it, made
            usable, or undefined if it isn't. */
        parseTreat = v => {
            const t = isObj(v) ? {heal:v.heal, fumble:v.fumble ?? [1, 6]} : null;
            return t && pkg.Damage.isMap(t.heal, natRange) && natRange(t.fumble) ? structuredClone(t) : undefined;
        },
        
        /*  An ammo kind's ammo as the data has it, made usable ({type, damage,
            penetration}: what it is for (see parseAttacks: ranged's ammo), and what it
            does), or undefined if it isn't. */
        parseAmmo = v => {
            const ammo = isObj(v) ? {type:v.type, damage:v.damage, penetration:v.penetration ?? 0} : null;
            return ammo && optString(ammo.type) && isDice(ammo.damage) && isAmounts(ammo.penetration) ?
                structuredClone(ammo) : undefined;
        },
        
        /*  What a thrown or shot item looks like in flight, as the data has it, made
            usable ({shape: 'line', 'dot' or 'cross'; length, width, size, in hex sides;
            spin}), or undefined if it isn't (see Animation.missileFx). */
        parseMissile = v => {
            const m = isObj(v) ? {
                shape:v.shape, length:v.length ?? 0.5, width:v.width ?? 0.03, size:v.size ?? 0.1, spin:v.spin ?? false
            } : null;
            return m && ['line', 'dot', 'cross'].includes(m.shape) && typeof m.spin === 'boolean' &&
                [m.length, m.width, m.size].every(n => nonNeg(n) && n > 0) ? m : undefined;
        },
        
        // The limits of what holds nothing
        NO_ROOM = {capacity:0, weight:0, volume:0},
        
        /*  A list of items as the data has it (an enemy profile's items, a fixture's
            contents), made usable ([{kind, count:[min, max], contents}]: it may be none),
            or null if it isn't: item kind ids, or {"kind":id, "count":n or [min, max],
            "contents":a list of what's in each, "chance":% (that there's any at all: 100 if
            not given), "durability":n or [min, max] (what wears starts at: see
            Durability.js)}, e.g. a full canteen: {"kind":"canteen", "contents":[{"kind":"water",
            "count":1000}]}. */
        parseItemList = check.says(v => {
            const countOf = n => Number.isInteger(n) ? [n, n] : n ?? [1, 1],
                items = Array.isArray(v ?? []) ? (v ?? []).map(e => typeof e === 'string' ? {kind:e, count:[1, 1], contents:[]} :
                    isObj(e) && typeof e.kind === 'string' ? {
                        kind:e.kind, count:countOf(e.count), contents:parseItemList(e.contents),
                        ...e.chance === undefined ? {} : {chance:e.chance},
                        ...e.durability === undefined ? {} : {durability:pkg.durability.parseRange(e.durability)}
                    } : null) : [null];
            return items.every(e => e && natRange(e.count) && e.contents && e.durability !== null &&
                (e.chance === undefined || (nonNeg(e.chance) && e.chance >= 0 && e.chance <= 100))) ? items : null;
        }, 'a list of item ids, or {kind, count, contents, chance, durability}'),
        
        // An item of a kind that isn't known: it weighs nothing, and takes a place.
        FALLBACK = {
            plural:'', material:null, volume:0, weight:0, capacity:1, stack:1, inventory:null, equip:null, treat:null,
            absorbs:null, tool:null, durability:null, repairKit:null,
            quench:{}, satiates:{}, heals:0, hurts:null, immersion:null, swimmable:true, drowning:null, rests:{}, dose:1, consumeCost:null, fluid:false, category:null,
            subcategory:null, decay:null, autocollect:false, absorbed:false, mixes:true, dissolves:null, loose:false,
            adjective:null,
            healsCrit:false, ...FLUID_FLOW
        },
        
        // How many of something weighing (or taking) each, whose limit leaves room, fit.
        howMany = (room, each) => each > 0 ? Math.floor(room / each + 1e-9) : Infinity,
        
        // Whether an inventory as saved makes sense: {items:[...]}, each item {id, kind,
        // count, name?, expanded?, equipped?, slot?, autocollect?, left?, searched?,
        // butchered?, decayAt?, decayLeft?, remainsOf?, soaked?, durability?, inventory?}, all
        // the way down.
        isInventory = v => isObj(v) && Array.isArray(v.items) && v.items.every(it => isObj(it) &&
            Number.isInteger(it.id) && typeof it.kind === 'string' && isIntOfAtLeast(it.count, 1) &&
            (it.name === undefined || typeof it.name === 'string') &&
            (it.expanded === undefined || typeof it.expanded === 'boolean') &&
            [it.equipped, it.autocollect, it.left, it.searched, it.butchered].every(optBool) &&
            (it.decayAt === undefined || Number.isInteger(it.decayAt)) &&
            (it.decayLeft === undefined || isIntOfAtLeast(it.decayLeft, 1)) &&
            (it.remainsOf === undefined || (isObj(it.remainsOf) &&
                [it.remainsOf.name, it.remainsOf.species].some(s => typeof s === 'string'))) &&
            (it.soaked === undefined || (isObj(it.soaked) && Object.values(it.soaked).every(v => nonNeg(v) && v >= 0))) &&
            (it.durability === undefined || (Number.isInteger(it.durability) && it.durability >= 0 && it.durability <= 100)) &&
            (it.inventory === undefined || isInventory(it.inventory)));
    
    pkg.items = new Subtypes('item', parseItem);
    
    pkg.Items = new JS.Module('Items', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            isInventory,
            parseLimits,
            parseItemList,
            DEFAULT_CORPSE,
            NO_CORPSE,
            CONSUME_EFFECTS,
            
            /*  The item categories (see category), in the order inventories list them: the
                data's itemCategories, ids. Returns whether they were usable (else there are
                none). */
            defineCategories: list => {
                const ok = Array.isArray(list) && list.every(optString);
                categories = ok ? [...list] : [];
                return ok;
            },
            categories: () => [...categories]
        },
        
        /*  The order to list holder's items in: what's equipped (that its piece wears, or
            wore, on a corpse) first, then by their kinds' categories (see
            defineCategories; those without one last), each in the order they're in.
            Each {item, group}: 'equipped', its category, or '' (none). */
        inventoryOrder: function(holder) {
            const rank = g => g === 'equipped' ? -1 : (i => i < 0 ? categories.length : i)(categories.indexOf(g));
            return (holder.inventory?.items ?? [])
                .map(item => ({item, group:item.equipped ? 'equipped' : this.itemKind(item).category ?? ''}))
                .sort((a, b) => rank(a.group) - rank(b.group));
        },
        
        // ---- Items ----
        /*  Item it's kind (FALLBACK's properties, named for its kind, if that isn't known). */
        itemKind: function(it) {
            return pkg.items.get(it.kind) ?? {...FALLBACK, id:it.kind, name:it.kind, description:'', plural:it.kind};
        },
        
        /*  A new item of the kind with id kind, count of them, holding nothing. (More than
            a stack is made into stacks when it's put somewhere: see addItem.) It starts to
            decay, if its kind does, or, made from item like (part of a stack), decays when
            that does (see Decayable.js). Of a fluid or a mix, it's a liquid of count
            milliliters of it (see Liquids.makeLiquid). */
        makeItem: function(kind, count = 1, like = null) {
            if (kind !== pkg.liquids.LIQUID && pkg.liquids.isLiquidId(kind)) return this.makeLiquid(kind, count);
            const it = {id:this.nextItemId++, kind, count};
            if (this.itemKind(it).inventory) it.inventory = {items:[]};
            if (this.itemKind(it).autocollect) it.autocollect = true; // (see Collect.js)
            if (like) {
                this.keepDecay(like, it);
            } else {
                this.startDecay(it);
            }
            return it;
        },
        
        /*  What item it, someone's remains (remainsOf: {name} or {species}), is called, by
            its kind: "corpse of Tess", "goblin bones"; or undefined (its kind's name). */
        remainsName: function(it) {
            const r = it.remainsOf, kindName = this.itemKind(it).name;
            return r?.name ? i18n('item-remains-of', r.name, kindName) :
                r?.species ? i18n('item-remains', r.species, kindName) : undefined;
        },
        
        /*  What item it is called: its own name, or its kind's (its plural for more
            than one); "butchered" if it's been (see SkillUses.js, Butchering). */
        itemName: function(it) {
            const k = this.itemKind(it),
                name = it.name ?? (this.isLiquid(it) ? this.liquidName(it) : it.count === 1 ? k.name : k.plural);
            // (What it's soaked with: "rag (wet)", "3 sponges (oily)": see Absorbents.js;
            // and its condition, "long sword (fair)": see Durability.js)
            const tags = [this.soakAdjective(it), this.conditionTag(it)].filter(Boolean),
                called = it.butchered ? i18n('item-butchered', name) : name;
            return tags.length ? i18n('item-soaked', called, tags.join(', ')) : called;
        },
        
        /*  Item it in words, as count of it (all of it if not given): "dagger", "12 gold
            coins", "0.25 L water" (a fluid: its volume). */
        itemLabel: function(it, count = it.count) {
            const name = this.itemName({...it, count});
            return this.itemKind(it).fluid ? i18n('item-fluid', formatVolume(this.itemKind(it).volume * count), name) :
                count > 1 ? i18n('item-count', count, name) : name;
        },
        
        /*  What item it weighs, in grams: its kind's weight, times how many (a liquid's,
            its fluids': see Liquids.liquidWeight), what's in it, and what it's soaked with
            (see Absorbents.js). */
        itemWeight: function(it) {
            const inside = (it.inventory?.items ?? []).reduce((n, i) => n + this.itemWeight(i), 0) +
                (it.soaked ? this.liquidWeight({parts:it.soaked}) : 0);
            return (this.isLiquid(it) ? this.liquidWeight(it) : this.itemKind(it).weight * it.count) + inside;
        },
        
        /*  Item it's volume, in cubic centimeters (not counting what's in it). */
        itemVolume: function(it) {return this.itemKind(it).volume * it.count;},
        
        /*  Whether item b can go in item a's stack (decaying near enough together: see
            Decayable.decayStacks; soaked so they're called the same, their liquid pooled:
            see Absorbents.js). (Two liquids mix instead: see addItem.) */
        stacksWith: function(a, b) {
            return a.kind === b.kind && !this.isLiquid(a) && this.itemKind(a).stack > 1 && a.name === undefined && b.name === undefined &&
                !a.equipped && !b.equipped && this.decayStacks(a, b) && this.soakAdjective(a) === this.soakAdjective(b);
        },
        
        /*  Whether item it is target, or holds it (at any depth). */
        holdsItem: function(it, target) {
            return it === target || (it.inventory?.items ?? []).some(i => this.holdsItem(i, target));
        },
        
        // ---- Inventories ----
        /*  The most holder (a piece, a cell's ground, a fixture or an item) can hold:
            {capacity, weight, volume}. */
        inventoryLimits: function(holder) {
            let limits;
            if (holder.kind !== undefined) {
                limits = this.itemKind(holder).inventory ?? NO_ROOM;
            } else if (holder.subtype !== undefined) {
                limits = this.fixtureType(holder).inventory ?? NO_ROOM;
            } else if (holder.owner !== undefined) {
                const vars = this.statVars(holder),
                    rule = (id, names = STAT_VARS, v = vars) =>
                        Math.max(0, evaluate(this.gameMap.rules[id], names, v)) || 0;
                limits = {
                    capacity:Math.floor(rule('carryCapacity', CAPACITY_VARS, {...vars, slots:this.slotsOf(holder)})),
                    weight:rule('carryWeight'),
                    volume:rule('carryVolume')
                };
            } else {
                const rules = this.gameMap.rules;
                limits = {capacity:rules.groundCapacity, weight:rules.groundWeight, volume:rules.groundVolume};
            }
            return limits;
        },
        
        /*  What holder holds comes to: {capacity, weight, volume} (see above). What a piece
            has equipped counts for the equippedWeight and equippedVolume rules' of its
            weight and volume (3/4 and 1/2): worn, it's easier to carry (but see
            carriedWeight); and none of its capacity. */
        inventoryTotals: function(holder) {
            const totals = {capacity:0, weight:0, volume:0},
                worn = holder.owner !== undefined;
            for (const it of holder.inventory?.items ?? []) {
                // (What a piece has equipped takes up none of its capacity)
                if (!(worn && it.equipped)) totals.capacity += this.itemKind(it).capacity;
                totals.weight += worn ? this.carriedWeight(holder, it) : this.itemWeight(it);
                totals.volume += this.itemVolume(it) * (worn && it.equipped ? this.gameMap.rules.equippedVolume : 1);
            }
            return totals;
        },
        
        /*  What item it, carried by piece p itself, weighs on it: its weight, or if it's
            equipped, the equippedWeight rule's of it, and if it's worn (all but a weapon
            and what's to throw: armor, a shield) and p's stats are outside its hardMin or
            hardMax (see statMisfit: it's too weak for it now, say), the misfitWeight
            rule's times that (twice). */
        carriedWeight: function(p, it) {
            const weight = this.itemWeight(it);
            return !it.equipped ? weight :
                weight * this.gameMap.rules.equippedWeight *
                    (this.isWornMisfit(p, it) ? this.gameMap.rules.misfitWeight : 1);
        },
        
        /*  Whether piece p (yours) has item it equipped with its stats outside its hardMin
            or hardMax (see statMisfit): it stays on, but if it's a weapon, it can't attack
            with it (see isUnusable), and if it's worn, it weighs more (see
            carriedWeight). */
        isHardMisfit: function(p, it) {
            return p.owner === 'player' && !!it?.equipped && this.statMisfit(p, it, true).length > 0;
        },
        isWornMisfit: function(p, it) {
            return !!it && this.slotOf(it) !== 'weapon' && this.isHardMisfit(p, it);
        },
        isUnusable: function(p, it) {
            return !!it && this.slotOf(it) === 'weapon' && this.isHardMisfit(p, it);
        },
        
        // ---- Encumbrance ----
        // How much a piece of yours carries weighs on it: the weight it carries, of the
        // most it can (see inventoryLimits; volume doesn't encumber). Low (up to the
        // lowerEncumbrance rule's %), its stats get the unencumberedStats rule; high (from
        // upperEncumbrance), encumberedStats (see encumbranceStats). Its action point
        // recovery is as ever between them, more the less it carries below, less the more
        // above (see encumbranceAPRecoveryFactor, Combat.apRecovery). Carrying more than it
        // can, by weight or volume (as it can, once it unequips something, or its str or
        // con is down), it's overloaded: it can't move (see Movement.js), but it can do
        // anything else, to put it right; its encumbrance is high, all the more.
        
        /*  How encumbered piece p is: the weight it carries over the most it can (1 for all
            it can; more, overloaded), or null if it isn't yours. */
        encumbrance: function(p) {
            if (p?.owner !== 'player') return null;
            const {totals:{weight}, limits:{weight:most}} = this.weighLoad(p);
            return most > 0 ? weight / most : weight > 0 ? Infinity : 0;
        },
        
        /*  Whether piece p (yours) carries more than it can, by weight or volume. */
        isOverloaded: function(p) {
            if (p?.owner !== 'player') return false;
            const {totals, limits} = this.weighLoad(p);
            return totals.weight > limits.weight || totals.volume > limits.volume;
        },
        
        /*  What piece p carries, and the most it can: {totals, limits} (see
            inventoryTotals, inventoryLimits), with its stats as they'd be without what its
            load does to them (see encumbranceStats): what it carries weighs as much with a
            stat its load takes off as without it (a misfit by it isn't weighed double),
            and the most it can carry doesn't go by its load. */
        weighLoad: function(p) {
            const was = this._weighingLoad;
            this._weighingLoad = true;
            try {
                return {totals:this.inventoryTotals(p), limits:this.inventoryLimits(p)};
            } finally {
                this._weighingLoad = was;
            }
        },
        
        /*  Piece p's encumbrance, in a word: 'over' (overloaded), 'high' (from
            upperEncumbrance), 'low' (up to lowerEncumbrance), 'mid', or null (not yours). */
        encumbranceLevel: function(p) {
            const e = this.encumbrance(p),
                upper = this.gameMap.rules.upperEncumbrance / 100;
            return e === null ? null : this.isOverloaded(p) ? 'over' : e >= upper ? 'high' :
                e <= this.gameMap.rules.lowerEncumbrance / 100 ? 'low' : 'mid';
        },
        
        /*  What piece p's action point recovery is times, for its encumbrance: 1 from the
            lowerEncumbrance rule's % to upperEncumbrance's; below, rising to
            unencumberedAPRecovery carrying nothing; above, falling to encumberedAPRecovery
            at all it can carry (and more). Each tail hardly moves near its boundary and
            most near its end: t into it (0 at the boundary, 1 at its end), it's gone
                1 - approach(0, 1, k * (1 - t)) / approach(0, 1, k)
            of the way (hc.approach from the end in; k the encumbranceAPRecoveryCurve rule,
            2: a quarter of the way halfway; 0, a straight line). */
        encumbranceAPRecoveryFactor: function(p) {
            const e = this.encumbrance(p),
                r = this.gameMap.rules,
                lower = r.lowerEncumbrance / 100,
                upper = r.upperEncumbrance / 100,
                k = Math.max(0, r.encumbranceAPRecoveryCurve) || 0,
                along = t => k > 0 ? 1 - approach(0, 1, k * (1 - t)) / approach(0, 1, k) : t;
            if (e === null) return 1;
            if (e < lower) return 1 + (r.unencumberedAPRecovery - 1) * along(1 - e / lower);
            if (e > upper) {
                return 1 + (r.encumberedAPRecovery - 1) * along(upper < 1 ? Math.min(1, (e - upper) / (1 - upper)) : 1);
            }
            return 1;
        },
        
        /*  What piece p's encumbrance does to each of its stats: {stat:n}, the
            unencumberedStats rule's (low) or encumberedStats' (high or overloaded), of its
            level and its own stats; all 0 in the middle, or if it isn't yours. Nothing
            (null) while its load's being weighed (see weighLoad). */
        encumbranceStats: function(p) {
            if (this._weighingLoad) return null;
            const level = this.encumbranceLevel(p),
                rule = level === 'low' ? 'unencumberedStats' :
                    level === 'high' || level === 'over' ? 'encumberedStats' : null,
                vars = {level:p.level, ...p.stats},
                table = rule ? evaluateTable(this.gameMap.rules[rule], STATS, STAT_VARS, vars) : {};
            return Object.fromEntries(STATS.map(s => [s, table[s] || 0]));
        },
        
        /*  Whether piece p's encumbrance does anything now (see encumbranceStats,
            encumbranceAPRecoveryFactor), overloaded always. */
        encumbranceDoes: function(p) {
            const level = this.encumbranceLevel(p);
            if (level === 'over') return true;
            const stats = Object.values(this.encumbranceStats(p) ?? {});
            return level !== null && level !== 'mid' &&
                (this.encumbranceAPRecoveryFactor(p) !== 1 || stats.some(n => n));
        },
        
        /*  How many of item it would fit in holder (from 0 to its count): stacks of its
            kind there take what they have room for, and the rest need new stacks. */
        fitCount: function(holder, it) {
            return Math.min(it.count, ...Object.values(this._fits(holder, it)));
        },
        
        /*  The liquid holder holds (it holds fluids, and there's one in it), or null. */
        liquidIn: function(holder) {
            return this.inventoryLimits(holder).fluids ?
                (holder.inventory?.items ?? []).find(i => this.isLiquid(i)) ?? null : null;
        },
        
        /** @private Whether item it would join what's in holder rather than go in beside it
            (see Liquids.js): a liquid, or something that dissolves, into a liquid there. */
        _joins: function(holder, it) {
            return !!this.liquidIn(holder) && (this.isLiquid(it) || !!this.itemKind(it).dissolves);
        },
        
        /** @private Why item it can't go in holder whatever its limits: 'fluid' (it's a
            liquid, and holder doesn't hold fluids), 'solid' (holder holds only fluids, and
            it isn't a liquid, nor something that dissolves in the one there), or why it
            can't be in or join the liquid there (see Liquids.mixProblem: 'unmixable', or a
            trait holder doesn't withstand, 'hot'), or ''. */
        _misfit: function(holder, it) {
            const k = this.itemKind(it),
                limits = this.inventoryLimits(holder),
                there = this.liquidIn(holder);
            let retval = '';
            if (k.fluid && !limits.fluids) {
                retval = 'fluid';
            } else if (!k.fluid && limits.fluids) {
                retval = k.dissolves && there ? this.mixProblem(there, it, limits.withstands ?? []) : 'solid';
            } else if (k.fluid) {
                retval = this.mixProblem(there, it, limits.withstands ?? []);
            }
            return retval;
        },
        
        /** @private How many of item it fit in holder, by each limit: {capacity, weight,
            volume}. None, if it would go in itself, or can't (see _misfit). What joins the
            liquid there (see _joins) takes no more capacity. */
        _fits: function(holder, it) {
            const k = this.itemKind(it),
                limits = this.inventoryLimits(holder),
                totals = this.inventoryTotals(holder),
                each = this.itemWeight(it) / it.count,
                joins = this._joins(holder, it),
                room = (holder.inventory?.items ?? []).filter(i => this.stacksWith(i, it))
                    .reduce((n, i) => n + k.stack - i.count, 0),
                loop = holder.kind !== undefined && this.holdsItem(it, holder);
            return loop || this._misfit(holder, it) ? {capacity:0, weight:0, volume:0} : {
                capacity:joins ? Infinity : room + howMany(limits.capacity - totals.capacity, k.capacity) * k.stack,
                weight:howMany(limits.weight - totals.weight, each),
                volume:howMany(limits.volume - totals.volume, k.volume)
            };
        },
        
        /*  Why count of item it (all of it if not given) can't go in holder: '' if it can,
            else 'loop' (it would go in itself), why it can't whatever the limits (see
            _misfit: 'fluid', 'solid', 'unmixable', or a trait such as 'hot'), or
            'capacity', 'weight' or 'volume' (the first limit it's over). */
        addProblem: function(holder, it, count = it.count) {
            const fits = this._fits(holder, it);
            return holder.kind !== undefined && this.holdsItem(it, holder) ? 'loop' :
                this._misfit(holder, it) || (['capacity', 'weight', 'volume'].find(limit => fits[limit] < count) ?? '');
        },
        
        /*  Puts item it (all of it) in holder, if it fits (or whatever its limits, with
            force: but never in itself). Stacks of its kind there take what they have room
            for, the rest making new stacks (it, and more if it's more than a stack). A
            liquid, or something that dissolves, joins the liquid there (see _joins), used
            up. Returns why it couldn't (see addProblem), or '' if it did. */
        addItem: function(holder, it, force = false) {
            const loop = holder.kind !== undefined && this.holdsItem(it, holder),
                problem = force ? (loop ? 'loop' : '') : this.addProblem(holder, it);
            if (!problem && this._joins(holder, it)) {
                this.mixInto(this.liquidIn(holder), it);
            } else if (!problem) {
                const k = this.itemKind(it),
                    items = (holder.inventory ??= {items:[]}).items;
                let left = it.count;
                this.decayIn(it, holder); // (its countdown pauses or goes on there: see Decayable.js)
                for (const i of items) {
                    if (left > 0 && this.stacksWith(i, it) && i.count < k.stack) {
                        const n = Math.min(left, k.stack - i.count);
                        this.moveSoaked(it, i, n, left); // (n of left's share of what it's soaked with)
                        i.count += n;
                        left -= n;
                        this.soonerDecay(i, it); // (the stack decays when the sooner would)
                    }
                }
                let next = it;
                while (left > 0) {
                    next.count = Math.min(left, k.stack);
                    left -= next.count;
                    items.push(next);
                    if (left > 0) {
                        // (Each stack with its share of what they're soaked with)
                        const more = this.makeItem(it.kind, left, it);
                        this.moveSoaked(next, more, left, next.count + left);
                        next = more;
                    }
                }
            }
            return problem;
        },
        
        /*  Takes count of item it (all of it if not given) out of holder: it, or for some
            of a stack, a new item of them (of a liquid, so many milliliters of each of its
            fluids: see Liquids.splitLiquid; of what a stack is soaked with, their share: see
            Absorbents.js). */
        takeOut: function(holder, it, count = it.count) {
            const items = holder.inventory.items;
            let retval = it;
            if (count < it.count && this.isLiquid(it)) {
                retval = this.splitLiquid(it, count);
            } else if (count < it.count) {
                retval = this.makeItem(it.kind, count, it);
                this.moveSoaked(it, retval, count);
                it.count -= count;
            } else {
                items.splice(items.indexOf(it), 1);
            }
            return retval;
        },
        
        /*  Item id, wherever it is in holder (at any depth): {item, holder} (holder being
            what holds it directly), or null. */
        findItem: function(holder, id) {
            let retval = null;
            for (const it of holder.inventory?.items ?? []) {
                retval = it.id === id ? {item:it, holder} : this.findItem(it, id);
                if (retval) break;
            }
            return retval;
        },
        
        /*  How many items of the kind with id kind holder holds (at any depth): of a
            fluid, how many milliliters of it there are in its liquids. */
        countOf: function(holder, kind) {
            return kind !== pkg.liquids.LIQUID && pkg.items.get(kind)?.fluid ? this.fluidIn(holder, kind) : (holder.inventory?.items ?? [])
                .reduce((n, it) => n + (it.kind === kind ? it.count : 0) + this.countOf(it, kind), 0);
        },
        
        /*  Takes up to n items of the kind with id kind out of holder (at any depth, what
            it holds directly first). Returns how many it took. */
        removeKind: function(holder, kind, n) {
            let taken = 0;
            for (const it of [...holder.inventory?.items ?? []]) {
                if (taken < n && it.kind === kind) {
                    const m = Math.min(n - taken, it.count);
                    this.takeOut(holder, it, m);
                    taken += m;
                }
            }
            for (const it of holder.inventory?.items ?? []) {
                if (taken < n) taken += this.removeKind(it, kind, n - taken);
            }
            return taken;
        },
        
        /*  Puts in holder (whatever its limits) the items a list of them (see
            parseItemList) gives, how many of each rolled by rng, with what's in them; what
            wears (see Durability.js) at its entry's durability, else worn ([min, max]),
            else perfect (each rolled on its own). */
        rollItems: function(holder, list, rng, worn = null) {
            const wearIn = (it, range) => {
                if (range && this.isDurable(it)) {
                    this.setDurability(it, rollBetween(...range, this.rngFor('durability', it.id)));
                }
                return it;
            };
            for (const {kind, count:[min, max], contents, chance, durability} of list) {
                // (Only one with a chance rolls for it, so the rest roll as they did)
                if (chance !== undefined && rng() * 100 >= chance) continue;
                const n = rollBetween(min, max, rng);
                if (contents.length) {
                    // Each its own, with what's in it
                    for (let i = 0; i < n; i++) {
                        const it = wearIn(this.makeItem(kind), durability ?? worn);
                        this.rollItems(it, contents, rng, worn);
                        this.addItem(holder, it, true);
                    }
                } else if (n > 0) {
                    const it = this.makeItem(kind, n);
                    if (this.isDurable(it)) {
                        // (Each its own: what wears doesn't stack)
                        for (let i = 1; i < n; i++) this.addItem(holder, wearIn(this.makeItem(kind), durability ?? worn), true);
                        it.count = 1;
                    }
                    this.addItem(holder, wearIn(it, durability ?? worn), true);
                }
            }
        },
        
        // ---- The ground ----
        /*  What's on the ground at (x, y), a holder ({x, y, inventory}), or undefined if
            there's nothing; with make, one with nothing in it, kept. */
        groundAt: function(x, y, make = false) {
            const k = this.key(x, y);
            let g = this.gameMap.ground.get(k);
            if (!g && make) this.gameMap.ground.set(k, g = {x, y, inventory:{items:[]}});
            return g;
        },
        
        /*  The ground under piece p and next to it is let go of where there's nothing on it
            (after it's taken something from there). */
        tidyAround: function(p) {
            this.tidyGround(p.x, p.y);
            for (const [x, y] of this.neighbors(p.x, p.y)) this.tidyGround(x, y);
        },
        
        /*  The ground at (x, y) is let go of if there's nothing on it. */
        tidyGround: function(x, y) {
            if (!this.groundAt(x, y)?.inventory.items.length) this.gameMap.ground.delete(this.key(x, y));
        },
        
        /*  Puts item it in piece p's inventory, as much of it as fits: the rest falls on the
            ground under it. Returns how many p took. */
        giveItem: function(p, it) {
            const n = this.fitCount(p, it);
            if (n < it.count) {
                const rest = this.takeOut({inventory:{items:[it]}}, it, it.count - n);
                this.addItem(this.groundAt(p.x, p.y, true), rest, true);
            }
            if (n > 0) this.addItem(p, it, true);
            return n;
        },
        
        /*  Piece p has died: its remains are left on the ground where it was, its corpse
            (its species' corpse: see above) holding all it had, or with no corpse, what it
            had (what it wore still equipped: see _equipItem). Its corpse is named for it:
            by its name, if it has one, or its species'. Where it was is a hole (it fell
            in: see Liquids.currentStep), they're lost with it. */
        leaveRemains: function(p) {
            if (this.isHole(p.x, p.y)) {
                p.inventory = {items:[]};
                return;
            }
            const species = pkg.species.get(p.species),
                corpse = species?.corpse ?? DEFAULT_CORPSE,
                ground = this.groundAt(p.x, p.y, true),
                had = p.inventory?.items ?? [];
            p.inventory = {items:[]};
            if (corpse === NO_CORPSE) {
                for (const it of had) {
                    this._unequip(it);
                    this.addItem(ground, it, true);
                }
            } else {
                const c = this.makeItem(corpse),
                    into = c.inventory ? c : ground;
                c.expanded = true; // (what it had shows)
                // (Its bones are named for it too: see decayItem.)
                if (p.name || species) c.remainsOf = p.name ? {name:p.name} : {species:species.name.toLowerCase()};
                c.name = this.remainsName(c) ?? this.itemKind(c).name;
                if (p.body) c.body = p.body; // (see Liquids.js)
                for (const it of had) this.addItem(into, it, true);
                this.addItem(ground, c, true);
            }
            this.tidyGround(p.x, p.y);
        },
        
        // ---- Decay (see Decayable.js) ----
        /*  What holds things at the top: the pieces, the ground, and the fixtures that hold
            things. */
        itemTops: function() {
            // (Every map's: see GameMap.js, World)
            return [
                ...this.pieces.values(), ...this.world.ground.values(),
                ...[...this.world.fixtures.values()].filter(f => f.inventory)
            ];
        },
        
        /*  Where item it is in the game: {holder (what holds it), top (what holds that, and
            so on: a piece, a cell's ground or a fixture: see itemTops)}, or null. */
        whereItem: function(it) {
            for (const top of this.itemTops()) {
                const found = this.findItem(top, it.id);
                if (found?.item === it) return {holder:found.holder, top};
            }
            return null;
        },
        
        /*  Item it decays (see Decayable.js): it's replaced, where it was, by what its decay
            makes it, if anything: as many of that as there were of it, if that stacks, else
            one, named for whose remains they were if it was (corpse to bones). What was in
            it (unless its decay says not) goes where it was too: unequipped, and for a piece,
            on the ground under it what it can't carry (see giveItem). Says so if you can see
            it. */
        decayItem: function(it, decay) {
            const {holder, top} = this.whereItem(it),
                kind = decay.into ? pkg.items.get(decay.into) : null,
                into = kind ? this.makeItem(decay.into, kind.stack > 1 ? it.count : 1) : null,
                put = thing => {
                    if (holder === top && top.owner !== undefined) {
                        this.giveItem(top, thing);
                    } else {
                        this.addItem(holder, thing, true);
                    }
                },
                label = this.itemLabel(it);
            this.takeOut(holder, it);
            if (into) {
                if (it.remainsOf) {
                    into.remainsOf = it.remainsOf;
                    into.name = this.remainsName(into);
                }
                put(into);
            }
            for (const thing of decay.contentsPreserved ? it.inventory?.items ?? [] : []) {
                this._unequip(thing);
                put(thing);
            }
            if (this.gameMap.ground.get(this.key(top.x, top.y)) === top) this.tidyGround(top.x, top.y);
            if (this.inSight(top.x, top.y)) {
                const text = into ? i18n('fx-decay-into', label, this.itemLabel(into)) : i18n('fx-decay', label);
                this.fx(top.x, top.y, text, '--place-ink', {});
            }
        },
        
        // ---- Gold ----
        /*  The gold your pieces carry. */
        goldHeld: function() {
            return this.piecesOf('player').reduce((n, p) => n + this.countOf(p, ITEM_GOLD), 0);
        },
        
        /*  Spends n of your gold (if you have it), from piece first's first, then from your
            other pieces', in order. Returns whether it did. */
        spendGold: function(n, first) {
            const done = this.goldHeld() >= n;
            if (done) {
                let left = n;
                for (const p of [first, ...this.piecesOf('player').filter(q => q !== first)]) {
                    if (p && left > 0) left -= this.removeKind(p, ITEM_GOLD, left);
                }
            }
            return done;
        },
        
        /*  Your core carries n gold, and your other pieces none (whatever it can carry):
            for tests, and trying things out. */
        setGold: function(n) {
            const core = this.getPlayerCore();
            for (const p of this.piecesOf('player')) this.removeKind(p, ITEM_GOLD, Infinity);
            if (core && n > 0) this.addItem(core, this.makeItem(ITEM_GOLD, n), true);
        },
        
        /*  Shows or hides, in the Inventory dialog, what's in the holder ref names, that
            piece p can get at (see reachHolder; shut or not): a container item (expanded:
            hidden unless it's true; a corpse's is, when it's left), fixture or piece of
            yours next to it (shown unless it's false). Saved with it. Not an action: it
            costs nothing. */
        toggleExpanded: function(p, ref) {
            if (typeof ref === 'number') {
                const it = this.reachItem(p, ref)?.item;
                if (it?.inventory) it.expanded = !it.expanded;
            } else {
                const top = this.reachHolders(p).find(t => t.ref === ref && /^(fixture|party):/.test(t.ref));
                if (top) top.holder.expanded = top.holder.expanded === false;
            }
        },
        
        // ---- Equipment ----
        /*  What piece p has equipped: what it carries (not in something it carries) that's
            equipped (equipped: true, saved). At most one in each slot (see equip). Its
            weapon's damage and penetration and its armor's armor count in a fight (see
            Combat.damageRange, penetrationOf and armorOf). */
        equipment: function(p) {return (p.inventory?.items ?? []).filter(it => it.equipped);},
        
        /*  The slot item it goes in (or is in): its kind's, or undefined (it can't be
            equipped). */
        slotOf: function(it) {return this.itemKind(it).equip?.slot;},
        
        /*  Whether item it can be thrown (its kind has a thrown attack: see Attacks.js). */
        isThrowable: function(it) {return !!this.itemKind(it).equip?.attacks.thrown;},
        
        /*  What piece p has equipped in slot, or undefined. */
        equippedIn: function(p, slot) {return this.equipment(p).find(it => this.slotOf(it) === slot);},
        
        /*  Piece p equips what it carries that it can, each in a slot with nothing in it
            yet, in order (as an enemy does what its profile gives it). */
        equipAll: function(p) {
            // (Not both a two-handed weapon and something in the offhand)
            const twoHanded = x => this.itemKind(x).equip?.hands === 2 && this.slotOf(x) === 'weapon';
            for (const it of p.inventory?.items ?? []) {
                const slot = this.slotOf(it),
                    clash = twoHanded(it) ? this.equippedIn(p, 'offhand') :
                        slot === 'offhand' && this.equipment(p).find(twoHanded);
                if (slot && !this.equippedIn(p, slot) && !clash) it.equipped = true;
            }
        },
        
        /** @private Item it, which piece p carries, is equipped in slot, in place of
            what's there: a two-handed weapon (equip.hands 2) takes what's in the offhand off
            too, and something in the offhand a two-handed weapon. */
        _equipIn: function(p, it, slot) {
            const twoHanded = x => this.itemKind(x).equip?.hands === 2 && this.slotOf(x) === 'weapon',
                off = [this.equippedIn(p, slot)];
            if (slot === 'weapon' && this.itemKind(it).equip.hands === 2) off.push(this.equippedIn(p, 'offhand'));
            if (slot === 'offhand') off.push(this.equipment(p).find(twoHanded));
            for (const x of off) if (x && x !== it) this._unequip(x);
            it.equipped = true;
        },
        
        /** @private Item it isn't equipped. */
        _unequip: function(it) {delete it.equipped;},
        
        /*  What a piece wore when it died stays equipped on its corpse (see leaveRemains),
            and has to be unequipped there before it can be taken (see moveProblem: 'worn'),
            for its equip cost, as if it were the corpse's.
            
            The item id that piece p would equip (or with unequip, unequip): what it
            carries (not in something it carries), or to unequip, what's equipped anywhere
            else it can get at (on a corpse); or null. @private */
        _equipItem: function(p, id, unequip) {
            let it = p?.owner === 'player' ? (p.inventory?.items ?? []).find(i => i.id === id) ?? null : null;
            if (!it && unequip && p?.owner === 'player') {
                // (What's worn on a corpse: not what one of your other pieces has equipped)
                const found = this.reachItem(p, id);
                it = found?.item.equipped && !found.top.ref.startsWith('party:') ? found.item : null;
            }
            return it;
        },
        
        /*  Why piece p can't equip item id (or with unequip, unequip it): '' if it can,
            else 'over', 'player' (not yours), 'missing' (it doesn't carry it, not in
            something it carries; to unequip, nor is it equipped where it can get at it),
            'unequippable' (it can't be equipped: no slot), 'equipped' (or 'unequipped': it
            already is), 'stats' (outside its hardMin or hardMax: see statMisfit), or 'ap'
            (not the points: see Combat.equipCostOf). */
        equipProblem: function(p, id, unequip = false) {
            const it = this._equipItem(p, id, unequip);
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!it) {
                retval = 'missing';
            } else if (!this.slotOf(it)) {
                retval = 'unequippable';
            } else if (!!it.equipped !== unequip) {
                retval = unequip ? 'unequipped' : 'equipped';
            } else if (!unequip && this.statMisfit(p, it, true).length) {
                retval = 'stats';
            } else if (!this.canAfford(p, this.equipCostOf(p, it))) {
                retval = 'ap';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  The stats of piece p (as they are now: see Needs.statVars) outside what item it
            requires (its kind's equip.requires: its min and max, or with hard, its hardMin
            and hardMax): [{stat, min, max, has, by}] (min and max: the bounds it's outside
            of; by: how many points outside), [] if none. */
        statMisfit: function(p, it, hard = false) {
            const requires = this.itemKind(it).equip?.requires ?? {},
                stats = Object.keys(requires).length ? this.statVars(p) : null,
                out = [];
            for (const [stat, r] of Object.entries(requires)) {
                const has = stats[stat],
                    min = hard ? r.hardMin : r.min, max = hard ? r.hardMax : r.max,
                    by = min !== null && has < min ? min - has : max !== null && has > max ? has - max : 0;
                if (by) out.push({stat, min, max, has, by});
            }
            return out;
        },
        
        /*  How many points piece p's stats are outside what item it requires (its min and
            max: see statMisfit), all told: what makes using it harder (see
            Attacks.accuracyOf, Combat.defenseOf). Only for your pieces, for now. */
        misfitOf: function(p, it) {
            return p.owner === 'player' && it ? this.statMisfit(p, it).reduce((n, m) => n + m.by, 0) : 0;
        },
        
        /*  What item requires of piece p's stats that it hasn't (with hard, to be equipped
            at all), in words ('' if nothing): "Strength 14+ (has 12)", say. */
        misfitText: function(p, it, hard = false) {
            return this.statMisfit(p, it, hard).map(({stat, min, max, has}) => i18n(
                min === null ? 'misfit-max' : max === null ? 'misfit-min' : 'misfit-range',
                i18n('stat-' + stat), min ?? max, max, has
            )).join(', ');
        },
        
        /*  Piece p equips item id (in place of what's in its slot: see slotOf), or with
            unequip, unequips it, for its kind's equip cost (see Combat.equipCostOf), if it
            can (see equipProblem). Returns whether it did. */
        playerEquip: function(p, id, unequip = false) {
            const done = !this.equipProblem(p, id, unequip);
            if (done) {
                const it = this._equipItem(p, id, unequip);
                if (unequip) {
                    this._unequip(it);
                } else {
                    this._equipIn(p, it, this.slotOf(it));
                }
                this.fx(p.x, p.y, i18n(unequip ? 'fx-unequip' : 'fx-equip', this.itemLabel(it)), '--place-ink', {});
                this.spend(p, this.equipCostOf(p, it));
                this.afterPlayerAction();
            }
            return done;
        },
        
        // ---- Reach: what your pieces can get at ----
        /*  Whether fixture f's inventory can be got at now: its kind's access (a formula
            of its state) isn't 0 (a shut chest's is). */
        fixtureOpen: function(f) {return !!this.fixtureValue(f, 'access');},
        
        /*  The holders piece p can get at, each {ref, holder, open, dir, down}: itself (ref
            'piece'), the ground under it ('ground': with nothing on it, one that isn't
            kept), and the fixtures you know of with an inventory on its cell or next to it
            ('fixture:x,y'), open if they can be got at now (see fixtureOpen), the ground
            next to it where there's something ('near:x,y': all of it), and your other pieces
            next to it ('party:id': what they carry; what they have equipped stays theirs,
            as what's worn on a corpse: see moveProblem). dir: where it is, an index into
            hex.dirs, or -1 for p's own cell. Not on a cell next to it out of reach (see
            Terrain.reachOf; a piece there by how tall it is, feet to head), but one too far
            down's, with down: only somewhere to put things (nothing in it can be got at),
            its ground too with nothing on it, if it's open (kept once something's put
            there: see _move). */
        reachHolders: function(p) {
            const out = [
                {ref:'piece', holder:p, open:true, dir:-1},
                {ref:'ground', open:true, dir:-1, holder:this.groundAt(p.x, p.y) ?? {x:p.x, y:p.y, inventory:{items:[]}}}
            ];
            // (The cells next to it, each with where it is, as a holder's dir and down, or
            // null where p's hands don't reach: see Terrain.reachOf)
            const where = (dir, reach) => reach ? {dir, ...reach === 'down' ? {down:true} : {}} : null,
                around = this.neighbors(p.x, p.y)
                    .map(([x, y], dir) => ({x, y, dir, at:where(dir, this.reachOf(p, x, y))}));
            for (const {x, y, at} of [{x:p.x, y:p.y, at:{dir:-1}}, ...around]) {
                const f = at ? this.fixtureAt(x, y) : null;
                if (f?.inventory) {
                    out.push({ref:'fixture:' + f.x + ',' + f.y, holder:f, open:this.fixtureOpen(f), ...at});
                }
            }
            // What's on the ground next to it
            for (const {x, y, at} of around) {
                const g = at ? this.groundAt(x, y) : null;
                if (at && (g?.inventory.items.length || (at.down && this.isOpen(x, y)))) {
                    const holder = g ?? {x, y, inventory:{items:[]}};
                    out.push({ref:'near:' + x + ',' + y, holder, open:true, ...at});
                }
            }
            // Your pieces next to it (each by how tall it is, feet to head)
            if (p.owner === 'player') {
                for (const {x, y, dir} of around) {
                    const q = this.pieceAt(x, y),
                        at = q?.owner === 'player' ? where(dir, this.reachOf(p, x, y, this.heightOf(q))) : null;
                    if (at) out.push({ref:'party:' + q.id, holder:q, open:true, ...at});
                }
            }
            return out;
        },
        
        /*  Item id, wherever piece p can get at it (not in a fixture that isn't open, nor
            below it: see reachHolders): {item, holder (what holds it), top (the reachHolders
            entry it's in)}, or null. */
        reachItem: function(p, id) {
            let retval = null;
            for (const top of this.reachHolders(p)) {
                const found = top.open && !top.down ? this.findItem(top.holder, id) : null;
                if (found) {
                    retval = {...found, top};
                    break;
                }
            }
            return retval;
        },
        
        /*  The holder ref names, that piece p can get at (see reachHolders): 'piece',
            'ground', 'fixture:x,y' (one that's open), or an item's id (one with an
            inventory, wherever p can get at it); or null. With taking, not one below it,
            where things can only be put (see reachHolders). */
        reachHolder: function(p, ref, taking = false) {
            let retval;
            if (typeof ref === 'number') {
                const found = this.reachItem(p, ref);
                retval = found?.item.inventory ? found.item : null;
            } else {
                const top = this.reachHolders(p).find(t => t.ref === ref);
                retval = top?.open && !(taking && top.down) ? top.holder : null;
            }
            return retval;
        },
        
        /*  Why piece p can't move item id (as much of it as fits: at least one) into the
            holder ref names (see reachHolder), for cost action points: '' if it can, else
            'over', 'player' (not yours), 'missing' (p can't get at it), 'worn' (it's
            equipped on a corpse, or on another piece of yours: see _equipItem), 'nowhere'
            (or at that), 'there' (that's where it is), 'ap' (not the points), or why it doesn't fit (see addProblem:
            'loop' for into itself; 'weight' too, if it would take the piece of yours that
            would carry it past the most it can: see _carrierRoom). */
        moveProblem: function(p, id, ref, cost) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null,
                to = found ? this.reachHolder(p, ref) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (found.item.equipped && found.holder !== p) {
                retval = 'worn';
            } else if (!to) {
                retval = 'nowhere';
            } else if (to === found.holder) {
                retval = 'there';
            } else if (!this.canAfford(p, cost)) {
                retval = 'ap';
            } else {
                retval = this.addProblem(to, found.item, 1) || (this._carrierRoom(p, found, ref) < 1 ? 'weight' : '');
            }
            return retval;
        },
        
        /** @private The piece of yours that would carry what goes in the holder ref names
            (see reachHolder): p ('piece', or something it carries), one of your pieces next
            to it ('party:id', or something that carries), or null (anywhere else). */
        _carrierOf: function(p, ref) {
            let retval = null;
            if (ref === 'piece') {
                retval = p;
            } else if (typeof ref === 'number') {
                const top = this.reachItem(p, ref)?.top;
                retval = top?.ref === 'piece' || top?.ref.startsWith('party:') ? top.holder : null;
            } else if (ref?.startsWith('party:')) {
                retval = this.reachHolders(p).find(t => t.ref === ref)?.holder ?? null;
            }
            return retval;
        },
        
        /** @private How many of the item found (see reachItem) the piece of yours that
            would carry it, in the holder ref names, has the weight left for (not past its
            most: see encumbrance), or Infinity if none would, or it carries it already (a
            container's weight is what's in it too, so that's for what goes into one). */
        _carrierRoom: function(p, found, ref) {
            const carrier = this._carrierOf(p, ref),
                from = found.top.ref === 'piece' || found.top.ref.startsWith('party:') ? found.top.holder : null;
            if (!carrier || carrier === from) return Infinity;
            const left = this.inventoryLimits(carrier).weight - this.inventoryTotals(carrier).weight,
                each = this.itemWeight(found.item) / found.item.count;
            return each > 0 ? Math.floor(left / each + 1e-9) : Infinity;
        },
        
        /*  How many of item id piece p could move into the holder ref names (see
            moveProblem; 'ground' for the ground under it): {count, fits}, how many there
            are, and how many of them fit there (see fitCount and _carrierRoom); or null if
            it can't get at it. */
        moveCount: function(p, id, ref) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null,
                to = !found ? null : ref === 'ground' ? this.reachHolder(p, 'ground') : this.reachHolder(p, ref);
            return found && to ? {
                count:found.item.count,
                fits:Math.min(found.item.count, this.fitCount(to, found.item), this._carrierRoom(p, found, ref))
            } : null;
        },
        
        /** @private Piece p moves item id into the holder ref names, as much as fits (or no
            more than count, if given), for cost action points (moveProblem has said it
            can). Returns what it moved, in words (see itemLabel). The gold in it is found
            (see goldFound, above) if it goes from anywhere but your pieces into what one of
            them carries, and none of them left it there. */
        _move: function(p, id, ref, cost, count = Infinity) {
            const found = this.reachItem(p, id),
                {item, holder} = found,
                yours = found.top.ref === 'piece' || found.top.ref.startsWith('party:'),
                finds = !yours && !item.left && !!this._carrierOf(p, ref),
                at = ref === 'ground' ? p : String(ref).startsWith('near:') ? this.reachHolder(p, ref) : null,
                // (The ground, kept: one next to it with nothing on it isn't yet, see reachHolders)
                to = at ? this.groundAt(at.x, at.y, true) : this.reachHolder(p, ref),
                n = Math.max(1, Math.min(this.fitCount(to, item), this._carrierRoom(p, found, ref), count)),
                label = this.itemLabel(item, n);
            this._unequip(item); // (it's no longer carried as it was)
            const moved = this.takeOut(holder, item, n);
            if (finds) this.goldFound += this.countOf({inventory:{items:[moved]}}, ITEM_GOLD);
            // (Left where none of your pieces carries it, it isn't auto-collected; taken by
            // one, it can be again: see Collect.js)
            if (this._carrierOf(p, ref)) {
                delete moved.left;
            } else {
                moved.left = true;
                for (const i of to.inventory?.items ?? []) if (this.stacksWith(i, moved)) i.left = true;
            }
            this.addItem(to, moved, true);
            this.tidyAround(p);
            this.spend(p, cost);
            return label;
        },
        
        /** @private Piece p moves item id (as many as fit, or no more than count) into the
            holder ref names, for cost action points, if it can (see moveProblem), saying so
            with text (an I18N key). Returns whether it did. */
        _playerMove: function(p, id, ref, cost, text, count) {
            const done = !this.moveProblem(p, id, ref, cost);
            if (done) {
                this.fx(p.x, p.y, i18n(text, this._move(p, id, ref, cost, count)), '--place-ink', {});
                this.afterPlayerAction();
            }
            return done;
        },
        
        /*  Taking, dropping and transferring: piece p moves item id (wherever it can get
            at it: see reachItem), as much of it as fits, into its own inventory (take),
            onto the ground under it (drop), or into the holder ref names (transfer: see
            reachHolder), for the takeCost, dropCost or transferCost rule's action points
            (however many it moves: with count, no more than that of a stack; see
            moveCount). The problems say why it can't ('' if it can: see moveProblem); the
            rest do it, if it can, and return whether they did. */
        takeProblem: function(p, id) {return this.moveProblem(p, id, 'piece', this.takeCost(p));},
        dropProblem: function(p, id) {return this.moveProblem(p, id, 'ground', this.dropCost(p));},
        transferProblem: function(p, id, ref) {return this.moveProblem(p, id, ref, this.transferCost(p));},
        playerTake: function(p, id, count) {
            return this._playerMove(p, id, 'piece', this.takeCost(p), 'fx-take', count);
        },
        playerDrop: function(p, id, count) {
            return this._playerMove(p, id, 'ground', this.dropCost(p), 'fx-drop', count);
        },
        playerTransfer: function(p, id, ref, count) {
            return this._playerMove(p, id, ref, this.transferCost(p), 'fx-transfer', count);
        },
        
        /*  Why piece p can't take all that's in the holder ref names (see reachHolder; not
            itself): '' if it can take something of it, else 'over', 'player', 'nowhere',
            'empty', 'worn' (all there is in it is: see moveProblem), 'ap', or why the first
            thing in it doesn't fit (see addProblem). What's worn it leaves. */
        takeAllProblem: function(p, ref) {
            const from = p?.owner === 'player' && ref !== 'piece' ? this.reachHolder(p, ref, true) : null,
                all = from?.inventory?.items ?? [],
                items = all.filter(it => !it.equipped);
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!from) {
                retval = 'nowhere';
            } else if (!all.length) {
                retval = 'empty';
            } else if (!items.length) {
                retval = 'worn';
            } else if (!this.canAfford(p, this.takeCost(p))) {
                retval = 'ap';
            } else {
                retval = items.some(it => !this.addProblem(p, it, 1)) ? '' : this.addProblem(p, items[0], 1);
            }
            return retval;
        },
        
        /*  Piece p takes all that's in the holder ref names (not what's in what's in it),
            in order, each as a take (as much as fits, for the takeCost rule's action
            points), for as long as it has the points: what doesn't fit, it leaves. Returns
            whether it took anything. */
        playerTakeAll: function(p, ref) {
            const done = !this.takeAllProblem(p, ref);
            if (done) {
                const from = this.reachHolder(p, ref),
                    cost = this.takeCost(p),
                    took = [];
                for (const it of from.inventory.items.filter(i => !i.equipped)) {
                    if (this.canAfford(p, cost) && !this.addProblem(p, it, 1)) {
                        took.push(this._move(p, it.id, 'piece', cost));
                    }
                }
                this.fx(p.x, p.y, i18n('fx-take', took.join(', ')), '--place-ink', {});
                this.afterPlayerAction();
            }
            return done;
        },
        
        // ---- Eating and drinking ----
        /*  The liquid at (x, y): what a fixture you know of there holds (a font: see
            Fixtures.js, holds), any of it; else the fluids of what lies there (see
            Terrain.mixAt: a stream's water, a pool's, or a lava pool's lava, a hole's), not
            its loose materials, if they're at least SOURCE_DEPTH deep, or with shallow, a
            milliliter (to soak up: see Absorbents.js): {name (the fixture's, or the
            surface's: see Terrain.surfaceAt), shares (of each fluid, {fluid:share}), ml (how
            much there is), fixture (the fixture, or null), shallow (whether it's less than
            SOURCE_DEPTH deep: only to soak up)}; else null. */
        fluidAt: function(x, y, shallow = false) {
            const f = this.fixtureAt(x, y),
                held = f && this.fixtureType(f).holds ? Object.entries(f.liquid ?? {}).filter(([, v]) => v > 0) : null,
                fluids = held ?? Object.entries(this.mixAt(x, y) ?? {}).filter(([part]) => !pkg.items.get(part)?.loose),
                ml = fluids.reduce((n, [, v]) => n + v, 0),
                thin = !held && ml < SOURCE_DEPTH * pkg.TERRAIN_CELL_AREA * 1000;
            return ml < 1 || (thin && !shallow) ? null : {
                name:held ? this.fixtureType(f).name : this.surfaceAt(x, y).name,
                shares:Object.fromEntries(fluids.map(([part, v]) => [part, v / ml])), ml, fixture:held ? f : null,
                shallow:thin
            };
        },
        
        /*  Takes up to ml mL from the fluid source at (x, y) (see fluidAt): what its fixture
            holds, else what lies there (see Terrain.takeFluids). Returns what was taken,
            {fluid:mL}. */
        takeSource: function(x, y, ml) {
            const f = this.fluidAt(x, y)?.fixture;
            return f ? this.takeHeld(f, ml) : this.takeFluids(x, y, ml);
        },
        
        /*  The fluids piece p can get at: on its cell and next to it, in reach (see
            Terrain.reachOf), each {ref ('source:x,y'), x, y, dir (as reachHolders'), surface,
            shares, shallow} (see fluidAt): with shallow, those too thin to drink or fill
            from too, to soak up (see Absorbents.js). */
        fluidSources: function(p, shallow = false) {
            const out = [];
            for (const [dir, [x, y]] of [[-1, [p.x, p.y]], ...this.neighbors(p.x, p.y).map((c, i) => [i, c])]) {
                const at = this.inReach(p, x, y) ? this.fluidAt(x, y, shallow) : null;
                if (at) out.push({ref:'source:' + x + ',' + y, x, y, dir, ...at});
            }
            return out;
        },
        
        /*  Whether a kind can be eaten or drunk: it quenches, satiates or rests (some
            species, at least), heals or hurts; or a liquid (an item: see Liquids.js),
            whether any of its fluids can be, or is absorbed (alcohol). */
        isConsumable: function(kind) {
            return this.isLiquid(kind) ?
                Object.keys(kind.parts).some(f => this.isConsumable(pkg.items.get(f)) || pkg.items.get(f)?.absorbed) :
                !!kind && (CONSUME_EFFECTS.some(e => Object.values(kind[e] ?? {}).some(Boolean)) ||
                    mostOf(kind.heals) > 0 || mostOf(kind.hurts) > 0);
        },
        
        /*  What item it is eaten or drunk as (see isConsumable, consumeEffects): a liquid
            itself, anything else its kind. */
        consumedAs: function(it) {return this.isLiquid(it) ? it : this.itemKind(it);},
        
        /*  How many of item it are eaten or drunk at once: its kind's dose (a liquid's, so
            many milliliters: see Liquids.liquidDose). */
        doseOf: function(it) {return this.isLiquid(it) ? this.liquidDose(it) : this.itemKind(it).dose;},
        
        /** @private What n of a kind does for piece p by its species (see consumeEffects),
            before what its needs make of it: {quench, satiates, rests, heals, hurts,
            healsCrit}. */
        _rawEffects: function(p, kind, n) {
            const lineage = pkg.species.lineage(p.species),
                share = n / kind.dose,
                of = table => (table[lineage.find(id => id in table)] ?? table['*'] ?? 0) * share,
                effects = Object.fromEntries(CONSUME_EFFECTS.map(e => [e, of(kind[e] ?? {})])),
                heals = scaleMap(kind.heals ?? 0, share);
            // (How much of what it heals heals critical wounds too: see healsCrit)
            return {
                ...effects, heals, hurts:scaleMap(kind.hurts ?? {}, share),
                healsCrit:kind.healsCrit ? mostOf(heals) : 0
            };
        },
        
        /*  What eating or drinking n of a kind (a dose of it, if not given) would do for
            piece p now, by its species (see parseItem: its own, else the nearest it
            extends, else "*"): {quench, satiates, rests, heals (points, or a heals map: see
            Vitals.healMap), hurts (by damage type), healsCrit (how much of heals heals
            critical wounds too: see healsCrit)}, in points (as much less
            as n is less than a dose). For a liquid (an item: see Liquids.js), n
            milliliters of it (a dose, if not given), each of its fluids doing as much as
            its share of that is of it. What quench and satiates add counts for more the
            emptier thirst and hunger are (see Needs.consumedGain). */
        consumeEffects: function(p, kind, n = this.isLiquid(kind) ? this.liquidDose(kind) : kind.dose) {
            let effects;
            if (this.isLiquid(kind)) {
                effects = {...Object.fromEntries([...CONSUME_EFFECTS, 'healsCrit', 'heals'].map(e => [e, 0])), hurts:{}};
                for (const [f, share] of Object.entries(this.liquidShares(kind))) {
                    const fluid = pkg.items.get(f);
                    if (fluid) {
                        for (const [e, v] of Object.entries(this._rawEffects(p, fluid, n * share / fluid.volume))) {
                            effects[e] = e === 'heals' || e === 'hurts' ? addMaps(effects[e], v) : effects[e] + v;
                        }
                    }
                }
            } else {
                effects = this._rawEffects(p, kind, n);
            }
            for (const [e, need] of [['quench', 'thirst'], ['satiates', 'hunger']]) {
                effects[e] = this.consumedGain(p, need, VITAL_UNIT * effects[e]) / VITAL_UNIT;
            }
            return effects;
        },
        
        /** @private Piece p eats or drinks n of item it (see consumeEffects): its thirst goes
            by its quench, its hunger by its satiates, its fatigue by its rests (see
            Needs.js); what's absorbed of a liquid goes into its blood (see
            Liquids.absorb); it's healed by its heals (see Vitals.healMap), and hurt by its
            hurts, less its resistance (see Game.harmParts, Needs.changeHp: it can kill it). */
        _consume: function(p, it, n) {
            const {quench, satiates, heals, hurts, rests, healsCrit} = this.consumeEffects(p, this.consumedAs(it), n);
            this.changeNeed(p, 'thirst', VITAL_UNIT * quench);
            this.changeNeed(p, 'hunger', VITAL_UNIT * satiates);
            this.changeNeed(p, 'fatigue', VITAL_UNIT * rests);
            if (this.isLiquid(it)) this.absorb(p, it, n);
            // (Critical wounds first, if it heals those: see Vitals.heal)
            if (mostOf(heals) > 0) {
                const shown = this.healMap(p, heals, {crit:healsCrit > 0});
                if (shown) this.fx(p.x, p.y, `+${shown} HP`, '--heal', {});
            }
            for (const d of this.harmParts(p, hurts).parts) {
                if (this.pieces.has(p.id)) this.changeHp(p, -d.dmg, d.type);
            }
        },
        
        /*  What piece p would eat or drink for item id (wherever it can get at it): it, or
            if it holds fluids (a flask), what's in it (drinking from it), {item, holder};
            {item:null} for an empty flask; or null if p can't get at it. */
        consumeTarget: function(p, id) {
            const found = this.reachItem(p, id);
            return found && this.itemKind(found.item).inventory?.fluids ?
                {item:found.item.inventory.items[0] ?? null, holder:found.item} : found;
        },
        
        /*  Why piece p can't eat or drink item id (wherever it can get at it: a dose of it,
            or what's left; for a flask, what's in it): '' if it can, else 'over', 'player',
            'missing', 'empty' (a flask with nothing in it), 'inedible' (it can't be eaten
            or drunk), 'needless' (p has no needs) or 'ap'. */
        consumeProblem: function(p, id) {
            const found = p?.owner === 'player' ? this.consumeTarget(p, id) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (!found.item) {
                retval = 'empty';
            } else if (!this.isConsumable(this.consumedAs(found.item))) {
                retval = 'inedible';
            } else if (!this.hasNeeds(p)) {
                retval = 'needless';
            } else if (!this.canAfford(p, this.consumeCostOf(p, found.item))) {
                retval = 'ap';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  Piece p eats or drinks item id (a dose of it, or what's left), for its consume
            cost, if it can (see consumeProblem). Returns whether it did. */
        playerConsume: function(p, id) {
            const done = !this.consumeProblem(p, id);
            if (done) {
                const {item, holder} = this.consumeTarget(p, id),
                    n = Math.min(this.doseOf(item), item.count),
                    cost = this.consumeCostOf(p, item);
                this.fx(p.x, p.y, i18n(this.itemKind(item).fluid ? 'fx-drink' : 'fx-eat', this.itemLabel(item, n)),
                    '--heal', {});
                const eaten = this.takeOut(holder, item, n);
                this.tidyAround(p);
                this.spend(p, cost);
                this._consume(p, eaten, n); // (last: it can kill p)
                this.afterPlayerAction();
            }
            return done;
        },
        
        /*  What piece p would drink from the fluid source ref names (see fluidSources): a
            dose of its liquid (see Liquids.liquidOf), no more than there is, or null if it
            isn't in reach. */
        sourceDrink: function(p, ref) {
            const source = p?.owner === 'player' ? this.fluidSources(p).find(s => s.ref === ref) : null,
                sample = source ? this.liquidOfShares(source.shares, 1) : null;
            return sample ? this.liquidOfShares(source.shares, Math.min(source.ml, this.liquidDose(sample))) : null;
        },
        
        /*  Why piece p can't drink from the fluid source ref names (see fluidSources: a
            dose of its liquid): '' if it can, else 'over', 'player', 'nowhere' (it isn't in
            reach), 'inedible', 'needless' or 'ap' (the consumeCost rule's). */
        drinkProblem: function(p, ref) {
            const drink = this.sourceDrink(p, ref);
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!drink) {
                retval = 'nowhere';
            } else if (!this.isConsumable(drink)) {
                retval = 'inedible';
            } else if (!this.hasNeeds(p)) {
                retval = 'needless';
            } else if (!this.canAfford(p, this.consumeCostOf(p, drink))) {
                retval = 'ap';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  Piece p drinks a dose from the fluid source ref names, if it can (see
            drinkProblem), which takes it from what lies there (see Terrain.takeFluids).
            Returns whether it did. */
        playerDrink: function(p, ref) {
            const done = !this.drinkProblem(p, ref);
            if (done) {
                const drink = this.sourceDrink(p, ref),
                    {x, y} = this.fluidSources(p).find(s => s.ref === ref);
                this.takeSource(x, y, drink.count);
                this.fx(p.x, p.y, i18n('fx-drink', this.itemLabel(drink)), '--heal', {});
                this.spend(p, this.consumeCostOf(p, drink));
                this._consume(p, drink, drink.count);
                this.afterPlayerAction();
            }
            return done;
        },
        
        /*  The fluid sources piece p could fill item id from (see fluidSources): those in
            reach whose liquid would go in it (see addProblem), [] if none (or it isn't in
            reach). */
        fillSources: function(p, id) {
            const item = p?.owner === 'player' ? this.reachItem(p, id)?.item : null,
                fits = s => !this.addProblem(item, this.liquidOfShares(s.shares, 1), 1);
            return item ? this.fluidSources(p).filter(fits) : [];
        },
        
        /** @private The fluid source piece p would fill item from: the one ref names (see
            fluidSources), or without one the first whose liquid would go in it (see
            addProblem), else the first; or null if there's none in reach. */
        _fillSource: function(p, item, ref = null) {
            const sources = this.fluidSources(p);
            return ref ? sources.find(s => s.ref === ref) ?? null :
                sources.find(s => !this.addProblem(item, this.liquidOfShares(s.shares, 1), 1)) ?? sources[0] ?? null;
        },
        
        /*  Why piece p can't fill item id (a flask: something that holds fluids, that it can
            get at) from the fluid source ref names, or one it can get at (see _fillSource):
            '' if it can (with at least a milliliter), else 'over', 'player', 'missing',
            'unfillable' (it doesn't hold fluids), 'dry' (there's no source in reach, or none
            such), 'ap' (the fillCost rule's), or why the liquid doesn't fit (see addProblem). */
        fillProblem: function(p, id, ref = null) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null,
                source = found ? this._fillSource(p, found.item, ref) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (!this.itemKind(found.item).inventory?.fluids) {
                retval = 'unfillable';
            } else if (!source) {
                retval = 'dry';
            } else if (!this.canAfford(p, this.fillCost(p))) {
                retval = 'ap';
            } else {
                retval = this.addProblem(found.item, this.liquidOfShares(source.shares, 1), 1);
            }
            return retval;
        },
        
        /*  Why piece p can't pour out what's in item id (a flask, or a liquid, that it can
            get at: see consumeTarget) on cell (x, y), its own or one next to it, or without
            one, on any of them (see pourTargets): '' if it can, else 'over', 'player',
            'missing', 'empty' (no liquid: a flask with nothing in it), 'ap' (the pourCost
            rule's), 'nowhere' (a wall, or out of its reach) or 'unmixable' (it, or what's
            there, has a fluid that doesn't mix: lava; without a cell, wherever it could). */
        pourProblem: function(p, id, x = null, y = null) {
            const found = p?.owner === 'player' ? this.consumeTarget(p, id) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (!this.isLiquid(found.item)) {
                retval = 'empty';
            } else if (!this.canAfford(p, this.pourCost(p))) {
                retval = 'ap';
            } else if (x === null) {
                const whys = this._pourCells(p).map(c => this._pourWhy(c.x, c.y, found.item));
                retval = whys.includes('') ? '' : whys.includes('unmixable') ? 'unmixable' : 'nowhere';
            } else {
                const near = this._pourCells(p).some(c => c.x === x && c.y === y);
                retval = near ? this._pourWhy(x, y, found.item) : 'nowhere';
            }
            return retval;
        },
        
        /** @private The cells piece p can pour something out on: its own, then those next to
            it, but not one too high to reach (any way down: see Terrain.reachOf). [{x, y}] */
        _pourCells: function(p) {
            return [{x:p.x, y:p.y}, ...this.neighbors(p.x, p.y).filter(([x, y]) => this.reachOf(p, x, y))
                .map(([x, y]) => ({x, y}))];
        },
        
        /** @private Why liquid it can't be poured out on cell (x, y): 'nowhere' (a wall),
            'unmixable' (see mixProblem) or ''. A hole holds it, as open ground does. */
        _pourWhy: function(x, y, it) {
            const there = this.mixAt(x, y);
            return !there ? 'nowhere' : this.mixProblem({parts:there}, it, []) === 'unmixable' ? 'unmixable' : '';
        },
        
        /*  The cells piece p could pour out what's in item id on (see pourProblem), its own
            first: [{x, y}]. */
        pourTargets: function(p, id) {
            const it = this.pourProblem(p, id) ? null : this.consumeTarget(p, id).item;
            return it ? this._pourCells(p).filter(c => !this._pourWhy(c.x, c.y, it)) : [];
        },
        
        /*  Piece p pours out all of what's in item id (see pourProblem) on cell (x, y), its
            own or one next to it, where it joins what lies there (see Terrain.addToMix), for
            the pourCost rule's action points, if it can. Returns whether it did. */
        playerPour: function(p, id, x, y) {
            const done = Number.isInteger(x) && Number.isInteger(y) && !this.pourProblem(p, id, x, y);
            if (done) {
                const {item, holder} = this.consumeTarget(p, id);
                this.fx(x, y, i18n('fx-pour', this.itemLabel(item)), '--place-ink', {});
                this.takeOut(holder, item);
                this.addToMix(x, y, item.parts);
                this.tidyAround(p);
                this.spend(p, this.pourCost(p));
                this.afterPlayerAction();
            }
            return done;
        },
        
        /*  Piece p fills item id from the fluid source ref names, or one in reach (see
            _fillSource), as full as it'll go, for the fillCost rule's action points, if it
            can (see fillProblem): what it takes is gone from there (see
            Terrain.takeFluids). What's in it already mixes with what's put in. Returns
            whether it did. */
        playerFill: function(p, id, ref = null) {
            const done = !this.fillProblem(p, id, ref);
            if (done) {
                const {item} = this.reachItem(p, id),
                    {x, y, shares} = this._fillSource(p, item, ref),
                    parts = this.takeSource(x, y, this.fitCount(item, this.liquidOfShares(shares, 1e9))),
                    added = {id:this.nextItemId++, kind:pkg.liquids.LIQUID, parts,
                        count:Object.values(parts).reduce((n, v) => n + v, 0)};
                this.fx(p.x, p.y, i18n('fx-fill', this.itemLabel(item), this.itemLabel(added)), '--heal', {});
                this.addItem(item, added, true);
                this.spend(p, this.fillCost(p));
                this.afterPlayerAction();
            }
            return done;
        }
    });
    
    // Items decay (see Decayable.js).
    pkg.Decayable.handle({
        is:thing => thing.kind !== undefined && thing.count !== undefined,
        decayOf:function(it) {return this.itemKind(it).decay;},
        each:function(fn) {
            const walk = holder => {
                for (const it of holder.inventory?.items ?? []) {
                    fn(it);
                    walk(it);
                }
            };
            for (const top of this.itemTops()) walk(top);
        },
        where:function(it) {return this.whereItem(it)?.top ?? null;},
        decay:function(it, decay) {this.decayItem(it, decay);}
    });
})(hc);
