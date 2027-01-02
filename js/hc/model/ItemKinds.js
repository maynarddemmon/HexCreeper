/*  The kinds of item, hc.items, from data/items.json5's "items" (see Subtypes.js), made
    usable; their categories; and lists of items, as the data has them (see parseItemList).
    What the game does with items, and what holds them: see Items.js.
    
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
                   hold (each without limit if not given); only (Maynard, 12-15): what
                   alone goes in it, ids of categories, subcategories or kinds (a
                   bandolier's ["flask"]; a liquid by its main fluid), or null for anything;
                   quick: what's in it is to hand, worn (thrown from it, as from what's carried:
                   a bandolier). One that holds things doesn't stack.
        parts      what it's made with, that's innate to it (Maynard, 12-15: the pockets
                   of breeches), as an enemy's items: each is in it, equipped into its
                   slots (see Dolls.js), and goes where it goes. What's put in it goes into
                   the first of them that holds things that it fits in (see
                   Reach.partFor); shown together, as if it held it itself
        equip      what it does equipped (where: see equipsInto): {damage, penetration,
                   armor}. damage: a
                   weapon's [min, max], which replaces the piece's own (its species' or
                   profile's: unarmed) while it's equipped as its weapon; penetration: a
                   weapon's (it replaces the piece's own too; 0 if not given); armor: what
                   it adds to the piece's (0 if not given); cost: the action points
                   equipping it (or unequipping it) takes, in place of the equipCost
                   rule's (at least 0.1); skills: what it adds to the value of each of its
                   piece's skills, by id (see Skills.gearBonus); untrained (true):
                   those can be used untrained too, with it equipped (a hand scythe:
                   Maynard, 12-31; see Skills.canUseSkill); grip: how it holds the
                   ground (crampons: Maynard, 12-22; see Prone.gripOf), {slip (what it
                   multiplies the chance to slip by), moveCost (what it multiplies a step's
                   cost by, but onto ice: a surface that's icy)}. One that's equipped
                   doesn't stack.
        quench, satiates, rests  if it can be drunk or eaten: what a dose of it adds
                   to thirst, hunger and fatigue (in points: below 0 takes away; see
                   Needs.js). Each a number (for any species), or by species: {"goblin":100,
                   "hobgoblin":90, "*":5}, a species' own, else that of the nearest it
                   extends (a hobgoblin would have a goblin's), else "*"'s, else 0 (see
                   consumeEffects)
        heals      what a dose of it heals: points, or a heals map by damage type of
                   amounts ({"ALL":[5, 5, "crit"], "radiant":0}: see Damage.js, isAmount;
                   Vitals.healMap): each points, [min, max] (rolled), or [min, max, "crit"],
                   healing critical wounds too (holy water; Maynard, 12-12)
        hurts      what a dose of it does to the piece, by damage type, of amounts
                   ({"poison.mold":1}, {"acid":[1, 5]}, {"fire":[0, 12, "crit"]}: a critical
                   wound), less its resistance (a goblin's to mold: none); an amount may
                   have a save, a formula of the piece's stats (blood's {"disease":[1, 5,
                   "crit", "25 + con"]}: a d100 roll at or under it, none of it; Maynard,
                   12-12)
        infects    what a dose of it may give the piece (raw meat, parasites: Maynard, 12-23;
                   see Ailments.js): {effect, the effect's id; chance, %, a formula of its
                   stats}, or null
        cooks      for food that can be cooked on a fire (Maynard, 12-23; see Cooking.js): {into,
                   burnt (the ids of what it is done well, and not), turns ([min, max]),
                   difficulty}, or null
        tatters    what's left of it when an enemy that has it dies (Maynard, 12-27: a bag,
                   breeches, a sword): {into, an item's id (a rag, a metal scrap); chance,
                   %, how often that is; count, how many, a number or [min, max], or null
                   for one for all it had that come to into}, or null (it's left as it is:
                   see tearUp)
        cures      the ailments (effects' ids) a dose of it cures ([] if not given)
        swimmable, drowning
                   for a fluid, whether a piece can swim in it (true if not given), and what
                   it does to one in over its head that fails to stay afloat, or can't swim
                   in it (by damage type: DROWNING, if not given; see Swimming.swimStep)
        solubility, crust
                   for what dissolves in water (salt, acid powder: Maynard, 12-13; see
                   Liquids.balance), how much of it a milliliter of water holds, in
                   milliliters, and the id of the loose material the rest lies as on the
                   ground (salt crust): water drying off leaves what it can't hold as that,
                   and water on it dissolves it again. Both or neither
        residue    for a fluid that dries (see evaporates), what it leaves as it does, one
                   way (blood, dried blood; Maynard, 12-13): {kind, the loose material's id;
                   share, how many milliliters of it each milliliter dried leaves}, or null
        immersion  for a fluid, what it does to a piece in it, by damage type ({"fire":[1,
                   10]}: dice, rolled once for each tenth of the piece's height in it, a part
                   of a tenth as much of a roll: see Swimming.immerse), or null
        touch      for a fluid with an immersion, the least of a roll of it a piece on it
                   takes at each turn's end, however thin it lies, so long as it covers its
                   cell (its spill's full; less of it, as much less): ichor's, 0.25
                   (Maynard, 12-22; see Heat.js); 0 if not given
        radiates   for a fluid, what it does each turn to a piece beside it, for each cell
                   of it round the piece, by damage type ({"fire":0.1}: lava's heat; see
                   Heat.js), or null
        hatches    an enemy's id: as it decays, one comes out of it (see Devourers.hatch)
        shatters   thrown, the % chance it breaks where it lands (Maynard, 12-12; see
                   Attacks.shatterChance): a formula of targetHardness (the hardest of what
                   it lands on: the ground, a wall or fixture it strikes, a piece there and
                   its armor) and projectileHardness (its material's), 0 to 100 ("100 - 10 *
                   (projectileHardness - targetHardness)": glass); or null, it never does
        splash     broken, how what it held spreads: the % of it on the cell it lands on,
                   then on each ring of cells round it (a flask's [40, 30, 30]; [100] if not
                   given: see Attacks.splash)
        burns      for what gives light (glow) by burning a fluid held in it (a lantern's
                   oil): {fluid, rate, low} (see Lamps.js), or null
        lighter    whether it lights fires (flint and steel: Maynard, 12-23, see Lighting.js;
                   false if not given)
        lights     for what can be lit and carried (a torch): {into, the id of the kind it is
                   lit; catches, how readily it does, from 0 to 1}, or null
        lit        for that, lit (a burning torch): {out, the id of what it is put out; low,
                   with fewer turns than this left (see decay), it dims}, or null. It goes in
                   nothing, only in a hand or on the ground
        combusts   for a fluid, how it burns: {catches, heat, smoke, share} (see Fires.js), or
                   null
        fire       for a fluid, how hot a fire what covers its cell is (lava: 150; %), or 0
        boils      for a fluid, the gas it goes up as where something sears it: {gas, ml (how
                   much of it makes 1%)}, or null: it only burns away (see Liquids.sear)
        sears      for a fluid (lava), that it boils away other liquids it meets on the ground:
                   {boils (how much of them each milliliter of it does), into (the loose
                   material it cools to)}, or null
        blows      for a loose material, what a gust raises where it lies deep and dry (sand):
                   {gas, amount (%)} (see Gases.raiseDust), or null
        inventoryIcon its icon in an inventory and the Ragdoll (Maynard, 12-16; see
                   inventoryIcon): an icon's name (an SVG in ICON_DIR, its .svg left out),
                   usually its category's or subcategory's (see defineCategories), or null
        groundIcon how it's drawn lying on the ground (Maynard, 12-13; see groundIcons and
                   RenderCells.drawGround), usually its category's (see defineCategories):
                   {shape (one of GROUND_ICONS: coins, a cylinder;
                   pyramid, one for each material, by how much of it there is: see piles in
                   groundIcons),
                   sprite (a picture, in place of the shape, which is drawn till it's
                   loaded, or if it can't be: a path under SPRITE_DIR, as a species' image's,
                   one for each icon; or {"<n>":path...}, one picture for all there are of
                   the shape, the path with the most n no more than how many: {"1":"coin",
                   "2":"coins", "3":"coin_pile"}), at least one of the two; position (where
                   in the cell: 0 its middle, the default; 1 to 6 toward its corners, top,
                   top right, bottom right, bottom, bottom left, top left), size (1 if not
                   given: a shape's, or a sprite's, SPRITE_ACROSS of a cell across at 1),
                   color (the shape's own if not given; a sprite's, if greyscale, tinted
                   it)}, or none (or null): what has none is drawn as a diamond in the
                   cell's top left, together with the rest
        splashHit  broken, what it held does at once to those it splashes: the % of a roll
                   of each fluid's immersion (for its share) on the cell it lands on, then
                   on each ring (a flask's [100, 50, 25]; [100] if not given: see
                   Swimming.splashOn)
        treat      what First Aid does with it, if anything (a bandage: see SkillUses.js):
                   {heal, by damage type ({"KINETIC":[1, 6]}: see Damage.js), the range of
                   HP a success heals a wound of it ([min, max], rolled as damage is: a
                   type it heals nothing it doesn't treat); fumble, the range a fumble adds
                   to a critical wound ([1, 6] if not given)}
        durability how it wears, if it does (see Durability.js): {chance, % a use; loss,
                   [min, max]}; what can be equipped (has a slot) and doesn't stack wears
                   (3% and [1, 3]) if it doesn't say, and so does what else is metal and
                   doesn't stack, but only in a fire (0%: a lantern, a flask); null, it doesn't
        ofHide     what it's called, of a creature's hide (see Hides.js): a name with {hide} (or
                   {hides}) where the hide's goes, or [for one, for more]; if not given, the
                   hide's name before its own
        repairKit  a repair kit's: the id of the skill it's for (Weaponsmithing...), a try
                   at a repair using one up (see Repair.js)
        innate     whether it's part of what it's equipped into, not carried (Maynard,
                   12-14, 12-15: a doll's parts; claws, teeth, a tail): it isn't equipped
                   or unequipped as other things are, and goes with what it's in. A
                   trait's (see Traits.js) goes in the creature's body (see Bodies.js)
                   while it has the trait, in a slot if there's one for it, and is gone
                   when it loses it; never a fluid (false if not given)
        equipsInto the slots it's equipped into, all at once (Maynard, 12-15: see
                   Dolls.js): ["hold"], ["hold", "hold"] (two hands), ["chest.armor",
                   "back.armor"]; each can give alternatives, "[chest|back].[clothing|
                   belt]". Parsed: [[the ids it could be]...]; [] if it can't be equipped
        slots      the slots it exposes, for other things to equip into: {id:how many}
                   ({"hold":1}, {"chest.*":1}: see Dolls.js), or null
        sizes      the sizes of creature it fits (["small", "medium"], or ["-tiny"]: see
                   Dolls.js), or null for any
        role       (worked out) what it is, equipped: 'weapon' (it's held, and attacks or
                   digs), 'offhand' (held: a shield), else the part its first slot is of
                   ('chest'); null if it can't be equipped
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
        bulky      whether it's too bulky for a pack, a sack or the like, whatever it weighs
                   (Maynard, 12-29: a spear): it goes only in what's made for it (only,
                   above: a strap's "bulky", for anything that is; a scabbard)
        pole       whether it's one to vault with, in a hand (see Vaulting.js)
        ladder     the kind of fixture it is set up, or null if it's no ladder (see Ladders.js)
        bed        the kind of fixture it is laid out, or null if it's no bedroll (see Beds.js)
        fluid      whether it's a fluid (water): it goes only in what holds fluids (an
                   inventory with "fluids":true: a flask), and nothing else goes there. It's
                   counted in its volume (a milliliter of water is one).
        loose      (with fluid) whether it's a loose material (gravel, dirt, ice): it lies
                   on the ground in what's on a cell, as a fluid does (see Solids.js:
                   surfaceMixes), but isn't drunk or filled from it
        slip, wetSlip, slipDepth
                   (with fluid) the chance (%, 0 to 100) a step onto a thin film of it
                   slips (0 if not given: see Prone.js); a loose material's (ice), where it
                   lies at least slipDepth mm deep (0 if not given), and wetSlip with a film
                   of liquid on it (its slip if not given)
        adjective  what something soaked with it (most of it, or all) is ("wet" for water,
                   "bloody", "oily": see Absorbents.soakAdjective), if anything
        category   what sort of thing it is (weapon, food...): one of the data's
                   "itemCategories", which an inventory lists in that order, after what's
                   equipped (see inventoryOrder); last, if not given. What its category
                   gives every kind in it, it has under its own (see defineCategories)
        subcategory  what sort of weapon, armor or ammo it is (short_blade, bow, shield, arrow...):
                   one of its category's subcategories (see defineCategories), whose
                   defaults it has too. The skill using it uses is the one with it (see
                   Skills.js). Everything with equip needs one a skill has.
        decay      if it decays, when and into what (see Decayable.js): an item decayed
                   into a kind that stacks is as many of it, else one; what was in it goes
                   into what held it (a piece's, or the ground under it, if it can't
                   carry it)
        value      what one is worth, in coins (a gold coin's is 1), or for a fluid, a
                   liter of it: what a shop buys and sells it by (see Trade.js). Without
                   one, it can't be bought or sold (a fluid's is 0)
    Entries can extend others (see Subtypes.js). */
(pkg => {
    'use strict';
    
    let categories = [],          // the item categories' ids, in order (see defineCategories)
        subcategoriesOf = new Map(), // category id -> its subcategories' ids, in order
        categoryOf = new Map(),      // subcategory id -> its category's
        kindBases = new Map();       // category or subcategory id -> what each kind in it has under its own
    
    const {
            Subtypes, isObj, Decayable:{parseDecay},
            STATS, MAX_INCREMENT,
            isNatNum, isIntOfAtLeast,
            check
        } = pkg,
        {optString, nonNeg, natRange, optBool} = check,
        
        DEFAULT_CORPSE = 'corpse', // what a species leaves when it dies, if it doesn't say
        NO_CORPSE = 'none',        // a species that leaves no corpse
        
        // The shapes an item kind can be drawn as on the ground (see groundIcon, above)
        // (No skull or bone: Maynard, 12-20, corpses and bones lie as their inventory
        // icons, in the heap)
        GROUND_ICONS = ['coins', 'pyramid'],
        
        // The most icons of a shape a cell draws (see groundIconCount), and the most a
        // groundIcon's position can be (its corners: see groundIcon, above)
        GROUND_ICON_MAX = 10,
        GROUND_POSITIONS = 6,
        
        // What a category or subcategory (see defineCategories) has of its own, not
        // given to its kinds, and what it can't give them
        CATEGORY_OWN = ['id', 'subcategories'],
        CATEGORY_NOT = ['extends', 'category', 'subcategory'],
        
        // A text with something in it
        isText = s => typeof s === 'string' && s !== '',
        
        /*  A kind's groundIcon as the data has it, made usable ({shape (or null), sprite
            (null, a path, or [[n, path]...], n going up, for a picture by count), position,
            size, color}), or null for none, or undefined if it isn't one. */
        parseGroundIcon = v => {
            if (v === undefined || v === null) return null;
            if (!isObj(v)) return undefined;
            const {shape = null, sprite = null, position = 0, size = 1, color = null} = v,
                byCount = isObj(sprite) ? Object.entries(sprite).map(([n, path]) => [Number(n), path]) : null,
                spriteOk = sprite === null || isText(sprite) || (byCount?.length > 0 &&
                    byCount.every(([n, path]) => isIntOfAtLeast(n, 1) && isText(path)));
            return (shape === null || GROUND_ICONS.includes(shape)) && spriteOk && (shape !== null || sprite !== null) &&
                isIntOfAtLeast(position, 0) && position <= GROUND_POSITIONS && nonNeg(size) && size > 0 &&
                (color === null || isText(color)) ?
                {shape, sprite:byCount ? byCount.sort((a, b) => a[0] - b[0]) : sprite, position, size, color} : undefined;
        },
        
        // How many, as the data has it (a number, or [min, max]), as [min, max]
        spanOf = n => Array.isArray(n) ? [...n] : [n, n],
        
        // A list of ids (a fluid's traits, what holds fluids withstands), or null
        isIdList = v => Array.isArray(v) && v.every(id => optString(id) && id),
        
        // An inventory's limits as the data has them, made usable ({capacity, weight,
        // volume}, Infinity for none; fluids: whether it holds fluids, and only them;
        // withstands: the fluid traits it can hold, ids; only, quick; volumeFactor, how
        // much of what's in it counts towards its volume, 1 if not given; and equipFactor,
        // what equipping what's in it, or putting it back, costs, times its equip cost: a
        // scabbard's, Maynard, 12-16, see Combat.equipCostOf; 1 if not given), or null.
        parseLimits = v => {
            const limits = {
                capacity:v?.capacity ?? Infinity,
                weight:v?.weight ?? Infinity,
                volume:v?.volume ?? Infinity
            };
            return isObj(v) && Object.values(limits).every(n => n === Infinity || nonNeg(n)) &&
                (v.fluids === undefined || typeof v.fluids === 'boolean') && isIdList(v.withstands ?? []) &&
                (v.only === undefined || isIdList(v.only)) && (v.quick === undefined || typeof v.quick === 'boolean') &&
                (v.volumeFactor === undefined || nonNeg(v.volumeFactor)) && (v.equipFactor === undefined || nonNeg(v.equipFactor)) ?
                {...limits, fluids:v.fluids === true, withstands:[...v.withstands ?? []], only:v.only ? [...v.only] : null,
                    quick:v.quick === true, volumeFactor:v.volumeFactor ?? 1, equipFactor:v.equipFactor ?? 1} : null;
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
        
        /*  The light an item gives off as the data has it (see items.json5: glow), {color (any
            CSS color), radius (m, above 0), strength}; null for none; or undefined if it isn't
            one. */
        parseGlow = v => {
            if (v === undefined || v === null) return null;
            if (!isObj(v)) return undefined;
            const {color, radius = 2, strength = 0.6} = v;
            return isText(color) && !!color && nonNeg(radius) && radius > 0 && nonNeg(strength) ? {color, radius, strength} : undefined;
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
                innate = entry.innate ?? false,
                parts = entry.parts === undefined ? [] : parseItemList(entry.parts),
                // (Where it's equipped: see Dolls.js)
                equipsInto = (Array.isArray(entry.equipsInto) ? entry.equipsInto : []).map(pkg.Slots.expand),
                slots = entry.slots ?? null,
                sizes = entry.sizes ?? null,
                held = equipsInto.length > 0 && equipsInto.every(alts => alts?.every(t => t === pkg.Slots.HOLD)),
                role = !equipsInto.length || equipsInto.includes(null) ? null :
                    !held ? equipsInto[0][0].split('.')[0] :
                    equip && (equip.damage || entry.equip?.attacks) || tool ? 'weapon' : 'offhand',
                durability = entry.durability === undefined ?
                    (equip && entry.equipsInto?.length && stack === 1 ?
                        {...DEFAULT_DURABILITY, loss:[...DEFAULT_DURABILITY.loss]} :
                        // (What else is metal, a fire wears: Maynard, 12-23, see Durability.js)
                        material?.metal && stack === 1 && !entry.innate ? {chance:0, loss:[1, 1]} : null) :
                    entry.durability === null ? null : parseDurability(entry.durability),
                {
                    dose = 1, consumeCost = null, fluid = false, category = null, subcategory = null,
                    autocollect = false, absorbed = false, mixes = true, dissolves = null, loose = false, bulky = false, pole = false, ladder = null, bed = null,
                    adjective = null,
                    flow = FLUID_FLOW.flow, film = FLUID_FLOW.film, evaporates = FLUID_FLOW.evaporates,
                    soaks = FLUID_FLOW.soaks, value = null, slip = 0
                } = entry,
                solubility = entry.solubility ?? null,
                crust = entry.crust ?? null,
                residue = entry.residue ?? null,
                wetSlip = entry.wetSlip ?? slip,
                slipDepth = entry.slipDepth ?? 0,
                percent = n => Number.isFinite(n) && n >= 0 && n <= 100,
                decay = parseDecay(entry.decay),
                spill = parseSpill(entry.spill, entry.fluid === true),
                glow = parseGlow(entry.glow),
                burns = pkg.parseBurns(entry.burns),
                lights = pkg.parseLights(entry.lights),
                lit = pkg.parseLit(entry.lit),
                lighter = entry.lighter ?? false,
                blows = entry.blows ?? null,
                boils = entry.boils ?? null,
                combusts = pkg.parseBurnable(entry.combusts),
                fire = entry.fire ?? 0,
                sears = entry.sears ?? null,
                effects = Object.fromEntries(CONSUME_EFFECTS.map(e => [e, parseBySpecies(entry[e])])),
                heals = entry.heals ?? 0,
                hurts = entry.hurts ?? null,
                infects = pkg.parseInfects(entry.infects),
                cures = entry.cures ?? [],
                cooks = pkg.parseCooks(entry.cooks),
                tatters = entry.tatters ?? null,
                ofHide = entry.ofHide === undefined ? null : [entry.ofHide].flat(),
                immersion = entry.immersion ?? null,
                touch = entry.touch ?? 0,
                radiates = entry.radiates ?? null,
                swimmable = entry.swimmable ?? true,
                shatters = entry.shatters ?? null,
                hatches = entry.hatches ?? null,
                splash = entry.splash ?? [100],
                splashHit = entry.splashHit ?? [100],
                groundIcon = parseGroundIcon(entry.groundIcon),
                inventoryIcon = entry.inventoryIcon ?? null,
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
                        'should be its limits: {capacity, weight, volume, fluids, withstands, only, quick, volumeFactor, equipFactor}'],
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
                    ['ofHide', ofHide === null || (ofHide.length > 0 && ofHide.length <= 2 && ofHide.every(s => typeof s === 'string' && /\{hides?\}/.test(s))),
                        'should be a name with {hide} in it, or [for one, for more]'],
                    ['repairKit', repairKit === null || (optString(repairKit) && !!repairKit), 'should be a skill id'],
                    ['durability', !(durability && stack > 1), 'should be null for something that stacks'],
                    ...CONSUME_EFFECTS.map(e => [e, !!effects[e], 'should be a number, or {species id:number}']),
                    ['heals', pkg.Damage.isAmount(heals) || pkg.Damage.isMap(heals, v => pkg.Damage.isAmount(v)),
                        'should be HP, [min, max] or [min, max, "crit"], or {damage type:any of those} (see Damage.js)'],
                    ['hurts', hurts === null || pkg.Damage.isHarm(hurts), 'should be ' + pkg.Damage.isHarm.says],
                    ['infects', infects !== undefined, 'should be {effect (an id), chance (a formula of its stats)}'],
                    ['cooks', cooks !== undefined, 'should be {into, burnt (item ids), turns:[min, max], difficulty}'],
                    ['tatters', tatters === null || (isObj(tatters) && isText(tatters.into) && !!tatters.into && percent(tatters.chance) &&
                        (tatters.count === undefined || natRange(spanOf(tatters.count))) && stack === 1),
                        'should be {into (an item id), chance (0 to 100), count (a number, or [min, max])}, on what doesn\'t stack'],
                    ['cures', isIdList(cures), 'should be a list of effects\' ids'],
                    ['healsCrit', entry.healsCrit === undefined, 'is gone: give heals [min, max, "crit"] (Maynard, 12-12)'],
                    ['immersion', immersion === null || (fluid === true && pkg.Damage.isHarm(immersion)),
                        'should be a harm, on a fluid: ' + pkg.Damage.isHarm.says],
                    ['touch', nonNeg(touch) && (!touch || immersion !== null), 'should be how much of a roll, on a fluid with an immersion'],
                    ['radiates', radiates === null || (fluid === true && pkg.Damage.isHarm(radiates)),
                        'should be a harm, on a fluid: ' + pkg.Damage.isHarm.says],
                    ['swimmable', typeof swimmable === 'boolean', 'should be true or false'],
                    ['hatches', hatches === null || (typeof hatches === 'string' && !!hatches && !!decay), 'should be an enemy\'s id, on what decays'],
                    ['shatters', shatters === null ||
                        (typeof shatters === 'string' && !pkg.attrs.formulaProblem(shatters, SHATTER_VARS)),
                        'should be a formula of ' + SHATTER_VARS.join(' and ')],
                    ['splash', Array.isArray(splash) && splash.length > 0 && splash.every(nonNeg) &&
                        Math.abs(splash.reduce((a, b) => a + b, 0) - 100) < 0.01,
                        'should be a list of %s, adding up to 100: on the cell, then each ring round it'],
                    ['groundIcon', groundIcon !== undefined,
                        'should be {shape (' + GROUND_ICONS.join(', ') + '), sprite (a path, or {"<n>":path...}), ' +
                        'at least one of them, position (0 to ' + GROUND_POSITIONS + '), size (more than 0), color}'],
                    ['inventoryIcon', inventoryIcon === null || (isText(inventoryIcon) && /^[a-z0-9-]+$/.test(inventoryIcon)),
                        'should be an icon\'s name: an SVG in img/icons, its .svg left out (lower case letters, digits, -)'],
                    ['splashHit', Array.isArray(splashHit) && splashHit.length > 0 && splashHit.every(nonNeg),
                        'should be a list of %s of a roll: on the cell, then each ring round it'],
                    ['drowning', drowning === null || (fluid === true && pkg.Damage.isHarm(drowning)),
                        'should be a harm, on a fluid: ' + pkg.Damage.isHarm.says],
                    ['dose', isIntOfAtLeast(dose, 1), 'should be a whole number, at least 1'],
                    ['consumeCost', consumeCost === null || (nonNeg(consumeCost) && consumeCost > 0),
                        'should be a number above 0'],
                    ['fluid', typeof fluid === 'boolean', 'should be true or false'],
                    ['category', category === null || optString(category), 'should be a category id'],
                    ['subcategory', subcategory === null || optString(subcategory), 'should be a subcategory id'],
                    ['decay', decay !== undefined, 'should be what it decays into, and when (see Decayable.js)'],
                    ['ladder', ladder === null || typeof ladder === 'string', 'should be a kind of fixture\'s id (a ladder, set up)'],
                    ['bed', bed === null || typeof bed === 'string', 'should be a kind of fixture\'s id (a bedroll, laid out)'],
                    ...['autocollect', 'absorbed', 'mixes', 'loose', 'bulky', 'pole'].map(k =>
                        [k, typeof {autocollect, absorbed, mixes, loose, bulky, pole}[k] === 'boolean', 'should be true or false']),
                    ['dissolves', dissolves === null || (optString(dissolves) && !!dissolves && !fluid),
                        'should be a fluid\'s id, on something that isn\'t a fluid'],
                    ['adjective', adjective === null || (optString(adjective) && !!adjective), 'should be text'],
                    ['loose', !loose || fluid, 'should be on a fluid'],
                    ['innate', typeof innate === 'boolean' && (!innate || !fluid), 'should be true or false: not on a fluid'],
                    ['parts', !!parts && (!parts.length || (stack === 1 && !!entry.slots)),
                        'should be ' + parseItemList.says + ', on what doesn\'t stack, and has slots for them'],
                    ['equipsInto', entry.equipsInto === undefined || (Array.isArray(entry.equipsInto) && !equipsInto.includes(null)),
                        'should be a list of slots: "a", "a.b", or with alternatives "[a|b].[c|d]" (letters, digits, _)'],
                    ['slots', slots === null || pkg.Slots.isSlots(slots),
                        'should be {slot id:how many}: an id "a", "a.b" or "a.*" (letters, digits, _)'],
                    ['sizes', sizes === null || pkg.Slots.isSizes(sizes),
                        'should be a list of ' + pkg.Slots.SIZES.join(', ') + ' ("-small" for not that)'],
                    ['stack', !(equipsInto.length && innate && stack > 1), 'should be 1 for what\'s innate'],
                    ['solubility', solubility === null ? crust === null : nonNeg(solubility) && solubility > 0 && !loose,
                        'should be a number above 0, with a crust, on what isn\'t loose'],
                    ['crust', crust === null ? solubility === null : optString(crust) && !!crust,
                        'should be a loose material\'s id, with a solubility'],
                    ['residue', residue === null || (isObj(residue) && optString(residue.kind) && !!residue.kind &&
                        nonNeg(residue.share) && evaporates > 0), 'should be {kind, share}, on a fluid that dries'],
                    ['flow', nonNeg(flow) && flow >= 0 && flow <= 1, 'should be a number from 0 to 1'],
                    ['film', nonNeg(film), 'should be ' + nonNeg.says],
                    ['evaporates', nonNeg(evaporates), 'should be ' + nonNeg.says],
                    ['soaks', nonNeg(soaks) && soaks >= 0 && soaks <= 1, 'should be a number from 0 to 1'],
                    ['spill', spill !== undefined, 'should be {color, opacity, full, deep}, on a fluid'],
                    ['glow', glow !== undefined, 'should be {color, radius (m, above 0), strength}'],
                    ['burns', burns !== undefined && (!burns || (!!glow && entry.inventory?.fluids === true)),
                        'should be {fluid (an id), rate (mL a turn, above 0), low (mL)}, on what glows and holds fluids'],
                    ['lighter', typeof lighter === 'boolean', 'should be true or false'],
                    ['lights', lights !== undefined && (!lights || stack === 1),
                        'should be {into (an id), catches (0 to 1)}, on what doesn\'t stack'],
                    ['lit', lit !== undefined && (!lit || (stack === 1 && !!glow)),
                        'should be {out (an id), low (turns)}, on what glows and doesn\'t stack'],
                    ['blows', blows === null || (entry.loose === true && isText(blows.gas) && nonNeg(blows.amount)), 'should be {gas, amount (%)}, on a loose material'],
                    ['combusts', combusts !== undefined && (!combusts || (fluid === true && !loose)), 'should be {catches (above 0, at most 1), heat, smoke, share, keeps (true or false)}, on a fluid'],
                    ['fire', nonNeg(fire) && fire <= 200 && (!fire || fluid === true), 'should be a % (0 to 200), on a fluid'],
                    ['boils', boils === null || (fluid === true && !loose && isText(boils.gas) && nonNeg(boils.ml) && boils.ml > 0), 'should be {gas, ml (above 0)}, on a fluid'],
                    ['sears', sears === null || (fluid === true && !loose && isText(sears.into) && nonNeg(sears.boils) && sears.boils > 0),
                        'should be {boils (mL, above 0), into}, on a fluid'],
                    ['value', value === null || nonNeg(value), 'should be ' + nonNeg.says],
                    ['slip', percent(slip) && (!slip || fluid === true), 'should be a chance (0 to 100), on a fluid'],
                    ...[['wetSlip', wetSlip, percent], ['slipDepth', slipDepth, nonNeg]].map(([k, v, ok]) =>
                        [k, entry[k] === undefined || (ok(v) && loose === true), 'should be ' +
                            (k === 'wetSlip' ? 'a chance (0 to 100)' : nonNeg.says) + ', on a loose material'])
                ]) && equip !== undefined; // (parseEquip says why it isn't)
            return ok ? {
                plural:entry.plural || entry.name + 's',
                material:entry.material ?? null,
                volume,
                weight:entry.weight ?? volume * (material?.density ?? 0),
                capacity, stack, inventory, equip, ammo, missile, treat, absorbs, tool, durability, repairKit, ofHide:ofHide && [ofHide[0], ofHide[1] ?? ofHide[0]], ...effects, heals:structuredClone(heals),
                hurts:structuredClone(hurts), infects, cures:[...cures], cooks,
                tatters:tatters && {into:tatters.into, chance:tatters.chance, count:tatters.count === undefined ? null : spanOf(tatters.count)}, immersion:structuredClone(immersion), touch, radiates:structuredClone(radiates), swimmable, shatters, hatches, splash:[...splash],
                splashHit:[...splashHit], groundIcon:groundIcon && structuredClone(groundIcon), inventoryIcon,
                drowning:structuredClone(drowning), dose, consumeCost, fluid, category,
                subcategory, decay, autocollect:autocollect && stack > 1, absorbed, mixes, dissolves, loose, bulky, pole, ladder, bed, adjective,
                flow, film, evaporates, soaks, spill, glow, burns, lights, lit, lighter, blows:blows && {gas:blows.gas, amount:blows.amount},
                combusts, fire, boils:boils && {gas:boils.gas, ml:boils.ml}, sears:sears && {boils:sears.boils, into:sears.into}, value, slip, wetSlip, slipDepth, solubility, crust,
                residue:residue && {kind:residue.kind, share:residue.share}, innate,
                equipsInto, slots:slots && {...slots}, sizes:sizes && [...sizes], role, parts:parts ?? [],
                hands:equipsInto.filter(alts => alts.includes(pkg.Slots.HOLD)).length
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
        // What an item's shatters formula goes by (see parseItem)
        SHATTER_VARS = ['targetHardness', 'projectileHardness'],
        DROWNING = {suffocation:[1, 6]}, // what a fluid does to one drowning in it, if it doesn't say
        
        /*  One of them as the data has it, made usable: by species, {id:n, "*":n} (a
            number for any species is {"*":n}; none is {}), or null if it isn't. */
        parseBySpecies = v => v === undefined ? {} : Number.isFinite(v) ? {'*':v} :
            isObj(v) && Object.values(v).every(Number.isFinite) ? {...v} : null,
        
        /*  A weapon's attacks as the data has them, made usable (see Attacks.js), or
            undefined if they aren't: {melee:{range:[min, max], close, prone}, thrown:{increment,
            minRange, close, prone}, ranged:{increment, maxIncrements, minRange, close, ammo,
            prone}}, each if given (none: melee, at range [1, 1]). close: the accuracy it has
            inside its least range (null: it can't attack that close); increment from 1 to
            MAX_INCREMENT hexes; ammo, the ammo types it shoots; prone, whether it's made
            from prone without the proneAttackPenalty rule's (a crossbow's: see Prone.js;
            false if not given). */
        parseAttacks = v => {
            if (v === undefined) return {melee:{range:[1, 1], close:null}};
            const close = c => c === undefined || c === null ? null : nonNeg(Math.abs(c)) ? c : undefined,
                inc = n => Number.isInteger(n) && n >= 1 && n <= MAX_INCREMENT,
                out = {};
            if (!isObj(v)) return undefined;
            // (From prone, without its penalty: see Prone.js)
            if (['melee', 'thrown', 'ranged'].some(k => v[k] && v[k].prone !== undefined && typeof v[k].prone !== 'boolean')) {
                return undefined;
            }
            if (v.melee) {
                const range = v.melee.range ?? [1, 1];
                out.melee = {range:[...range], close:close(v.melee.close), prone:v.melee.prone === true};
                if (!natRange(range) || range[0] < 1 || out.melee.close === undefined) return undefined;
            }
            if (v.thrown) {
                const t = v.thrown;
                out.thrown = {increment:t.increment, minRange:t.minRange ?? 2, close:close(t.close), prone:t.prone === true};
                if (!inc(out.thrown.increment) || !isIntOfAtLeast(out.thrown.minRange, 1) ||
                    out.thrown.close === undefined) return undefined;
            }
            if (v.ranged) {
                const r = v.ranged;
                out.ranged = {
                    increment:r.increment, maxIncrements:r.maxIncrements ?? 5, minRange:r.minRange ?? 2,
                    close:close(r.close), ammo:r.ammo, prone:r.prone === true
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
        
        // How it holds the ground (see equip, above): {slip, moveCost}, or null for nothing
        parseGrip = v => {
            if (v === undefined) return null;
            const {slip = 1, moveCost = 1} = isObj(v) ? v : {slip:null};
            return nonNeg(slip) && slip <= 1 && nonNeg(moveCost) && moveCost >= 0.1 ? {slip, moveCost} : undefined;
        },
        
        /*  An item kind's equip as the data has it, made usable ({damage (or null),
            penetration, armor, cost (or null), attacks, skills (or null), stats (or null), grip (or
            null)}), or
            undefined if it isn't, saying why in at (a Problems: see Check.js). Where it's
            equipped is its kind's equipsInto (Maynard, 12-15: its old slot and hands are
            errors). */
        parseEquip = (v, at = check.problems()) => {
            const equip = isObj(v) ? {
                    damage:v.damage ?? null, penetration:v.penetration ?? 0,
                    armor:v.armor ?? 0, resistance:v.resistance ?? 0, cost:v.cost ?? null, attacks:parseAttacks(v.attacks),
                    requires:parseRequires(v.requires), skills:v.skills ?? null, stats:v.stats ?? null, grip:parseGrip(v.grip),
                    ...v.untrained === undefined ? {} : {untrained:v.untrained}
                } : null;
            if (!equip) return at.bad('should be an object ({damage, armor, ...})', v), undefined;
            // (Without its kind's equipsInto, it can't be equipped, but it has what it does:
            // darts, thrown)
            return at.all(v, [
                ['slot', v.slot === undefined, 'is the kind\'s "equipsInto" now (["hold"])'],
                ['hands', v.hands === undefined, 'is the kind\'s "equipsInto" now (["hold", "hold"])'],
                ['damage', equip.damage === null || isDice(equip.damage), 'should be dice by damage type ({"slashing":[1, 8]})'],
                ['attacks', equip.attacks !== undefined, 'should be {melee, thrown, ranged}, each as items.json5 says'],
                ['requires', equip.requires !== undefined, 'should be {stat:{min, max, hardMin, hardMax}}'],
                ['penetration', isAmounts(equip.penetration), 'should be a number, or {damage type:number}'],
                ['armor', isAmounts(equip.armor), 'should be a number, or {damage type:number}'],
                ['resistance', isAmounts(equip.resistance), 'should be a number, or {damage type:number}'],
                ['skills', equip.skills === null || (isObj(equip.skills) && Object.values(equip.skills).every(Number.isFinite)),
                    'should be {skill id:number}'],
                ['untrained', equip.untrained === undefined || typeof equip.untrained === 'boolean' && isObj(equip.skills),
                    'should be true or false, with "skills"'],
                ['stats', equip.stats === null || (isObj(equip.stats) && Object.entries(equip.stats).every(([s, n]) => STATS.includes(s) && Number.isFinite(n))),
                    'should be {stat:number}'],
                ['grip', equip.grip !== undefined, 'should be {slip (0 to 1), moveCost (at least 0.1)}'],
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
        
        /*  A list of items as the data has it (an enemy profile's items, a fixture's
            contents), made usable ([{kind, count:[min, max], contents}]: it may be none),
            or null if it isn't: item kind ids, or {"kind":id, "count":n or [min, max],
            "contents":a list of what's in each, "chance":% (that there's any at all: 100 if
            not given), "durability":n or [min, max] (what wears starts at: see
            Durability.js), "quality":a grade's id, or {id:%} (how well it's made: see
            Quality.js), "enemy":{"count" and "chance"} (Maynard, 12-27: in place of its own
            for an enemy, in a trait's items: see Characters.giveTraitItems)}, e.g. a full
            canteen: {"kind":"canteen", "contents":[{"kind":"water", "count":1000}]}; or
            {"pick":[[when, entry], ...]} (Maynard, 12-12), the first entry (an item id or one
            of those) whose when, a formula of the stats of the piece it's for (STAT_VARS: "str
            >= 14"), holds, or that's "*" (always: a container's, which no piece is for, has
            only those): {pick:[{when (null for "*"), entry}]}; or {"oneOf":[entry, ...]}
            (Maynard, 12-23: a treasure chest's magic ring, or necklace), one of them, each as
            likely, with a "chance" too, if it's to be none at times: {oneOf:[entry...],
            chance}; see rollItems. */
        parseItemList = check.says(v => {
            const countOf = n => Number.isInteger(n) ? [n, n] : n ?? [1, 1],
                parseEntry = e => typeof e === 'string' ? {kind:e, count:[1, 1], contents:[]} :
                    isObj(e) && Array.isArray(e.pick) ? parsePick(e.pick) :
                    isObj(e) && Array.isArray(e.oneOf) ? parseOneOf(e) :
                    isObj(e) && typeof e.kind === 'string' ? {
                        kind:e.kind, count:countOf(e.count), contents:parseItemList(e.contents),
                        ...e.chance === undefined ? {} : {chance:e.chance},
                        ...e.durability === undefined ? {} : {durability:pkg.durability.parseRange(e.durability)},
                        ...e.quality === undefined ? {} : {quality:pkg.qualities.parse(e.quality)},
                        ...e.enemy === undefined ? {} : {enemy:parseFor(e.enemy)}
                    } : null,
                parseFor = o => isObj(o) ? {
                    ...o.count === undefined ? {} : {count:countOf(o.count)}, ...o.chance === undefined ? {} : {chance:o.chance}
                } : null,
                parsePick = list => {
                    const pick = list.length && list.every(o => Array.isArray(o) && o.length === 2 && typeof o[0] === 'string' &&
                        (o[0] === '*' || !pkg.attrs.formulaProblem(o[0], pkg.STAT_VARS))) ?
                        list.map(([when, e]) => ({when:when === '*' ? null : when, entry:parseEntry(e)})) : null;
                    return pick && pick.every(o => ok(o.entry)) ? {pick} : null;
                },
                parseOneOf = ({oneOf, chance}) => {
                    const some = oneOf.map(parseEntry);
                    return some.length && some.every(ok) ? {oneOf:some, ...chance === undefined ? {} : {chance}} : null;
                },
                isChance = n => n === undefined || (nonNeg(n) && n <= 100),
                isFor = o => o === undefined || (!!o && isChance(o.chance) && (o.count === undefined || natRange(o.count))),
                ok = e => !!e && (!!e.pick || (isChance(e.chance) && isFor(e.enemy) &&
                    (!!e.oneOf || (natRange(e.count) && e.contents && e.durability !== null && !('quality' in e && !e.quality))))),
                items = Array.isArray(v ?? []) ? (v ?? []).map(parseEntry) : [null];
            return items.every(ok) ? items : null;
        }, 'a list of item ids, or {kind, count, contents, chance, durability, quality, enemy}, or {pick:[[a formula of stats, or "*", ' +
            'one of those], ...]}, or {oneOf:[any of those, ...], chance}'),
        
        // An item of a kind that isn't known: it weighs nothing, and takes a place.
        FALLBACK = {
            plural:'', material:null, volume:0, weight:0, capacity:1, stack:1, inventory:null, equip:null, treat:null,
            absorbs:null, tool:null, durability:null, repairKit:null, ofHide:null,
            quench:{}, satiates:{}, heals:0, hurts:null, infects:null, cures:[], cooks:null, tatters:null, immersion:null, touch:0, radiates:null, swimmable:true, shatters:null, hatches:null, splash:[100], splashHit:[100],
            groundIcon:null, inventoryIcon:null,
            drowning:null, rests:{}, dose:1, consumeCost:null, fluid:false, category:null,
            subcategory:null, decay:null, autocollect:false, absorbed:false, mixes:true, dissolves:null, loose:false, bulky:false, pole:false, ladder:null, bed:null,
            adjective:null,
            ...FLUID_FLOW, slip:0, wetSlip:0, slipDepth:0, solubility:null, crust:null, residue:null
        },
        
        // Whether an inventory as saved makes sense: {items:[...]}, each item {id, kind,
        // count, name?, expanded?, equipped?, held?, at?, autocollect?, left?, searched?,
        // picked?, keen?, special?, butchered?, off?, cooking?, decayAt?, decayLeft?,
        // remainsOf?, soaked?, durability?, quality?, hide?, collects?, inventory?}, all the
        // way down.
        isInventory = v => isObj(v) && Array.isArray(v.items) && v.items.every(it => isObj(it) &&
            Number.isInteger(it.id) && typeof it.kind === 'string' &&
            // (A liquid's milliliters needn't be whole: what a puddle had left, say)
            (it.kind === pkg.liquids.LIQUID ? nonNeg(it.count) && it.count > 0 : isIntOfAtLeast(it.count, 1)) &&
            (it.name === undefined || typeof it.name === 'string') &&
            (it.expanded === undefined || typeof it.expanded === 'boolean') &&
            [it.equipped, it.held, it.autocollect, it.left, it.searched, it.picked, it.keen, it.special, it.butchered, it.off].every(optBool) &&
            (it.at === undefined || (Array.isArray(it.at) && it.at.every(s => typeof s === 'string'))) &&
            (it.cooking === undefined || pkg.isCooking(it.cooking)) &&
            (it.decayAt === undefined || Number.isInteger(it.decayAt)) &&
            (it.decayLeft === undefined || isIntOfAtLeast(it.decayLeft, 1)) &&
            (it.remainsOf === undefined || (isObj(it.remainsOf) &&
                [it.remainsOf.name, it.remainsOf.species].some(s => typeof s === 'string'))) &&
            (it.soaked === undefined || (isObj(it.soaked) && Object.values(it.soaked).every(v => nonNeg(v) && v >= 0))) &&
            (it.durability === undefined || (Number.isInteger(it.durability) && it.durability >= 0 && it.durability <= 100)) &&
            optString(it.quality) && optString(it.hide) &&
            (it.collects === undefined || (Array.isArray(it.collects) && it.collects.every(k => typeof k === 'string'))) &&
            (it.inventory === undefined || isInventory(it.inventory)));
    
    pkg.items = new Subtypes('item', parseItem);
    pkg.items.baseOf = entry => pkg.itemKinds.kindBase(entry);
    pkg.items.fallback = FALLBACK;
    
    /*  How many icons of a shape a cell draws for n things drawn as it (see groundIcon):
        1 + log2(n) rounded down, at most GROUND_ICON_MAX (Maynard, 12-13: a coin 1, 2 or 3
        coins 2, 4 to 7 3, 100 7); none for none. */
    pkg.groundIconCount = n => n >= 1 ? Math.min(GROUND_ICON_MAX, 1 + Math.floor(Math.log2(n))) : 0;
    pkg.GROUND_ICONS = GROUND_ICONS;
    
    // (hc.Items has all this too: Items.parseItemList, say)
    pkg.itemKinds = {
        isInventory,
        parseLimits,
        parseItemList,
        DEFAULT_CORPSE,
        NO_CORPSE,
        CONSUME_EFFECTS,
        SHATTER_VARS,
        
        /*  The entries of an item list (see parseItemList) it can give, a pick's or
            a oneOf's each: [{kind, ...}] (for checking the data). */
        listEntries: list => list.flatMap(e => e.pick || e.oneOf ?
            pkg.itemKinds.listEntries(e.oneOf ?? e.pick.map(o => o.entry)) : [e]),
        
        /*  What an item list (see parseItemList) has, all the way down, that isn't known:
            kinds of item, and grades (see Quality.js), by their ids. */
        unknownIn: list => pkg.itemKinds.listEntries(list).flatMap(e => [
            ...pkg.items.get(e.kind) ? [] : [e.kind],
            ...(e.quality ?? []).map(([id]) => id).filter(id => !pkg.qualities.get(id)),
            ...pkg.itemKinds.unknownIn(e.contents)
        ]),
        
        /*  The item categories (see category), in the order inventories list them: the
            data's itemCategories (before the item kinds: see Maps.js), each its id, or
            {id, subcategories, ...}: what else it has, every kind in it has under its
            own, as if it extended it (Maynard, 12-13: its groundIcon, say), and its
            subcategories (see subcategory) are each an id or {id, ...} in turn, with
            what each kind of it has over its category's. Their ids are the categories'
            own, and their subcategories' each one category's. Returns what's wrong with
            them ([text...]): what's wrong is left out. */
        defineCategories: list => {
            const problems = [],
                seen = new Set(),
                // (An entry made usable, {id, base}, or null, saying why in problems)
                parse = (e, what) => {
                    const id = isObj(e) ? e.id : e;
                    if (!isText(id) || seen.has(id)) {
                        problems.push(what + ' ' + JSON.stringify(id) + (isText(id) ?
                            ': there\'s another with that id' : ' should be an id, or {id, ...}'));
                        return null;
                    }
                    seen.add(id);
                    const base = isObj(e) ? Object.fromEntries(Object.entries(e).filter(([k]) => !CATEGORY_OWN.includes(k))) : {},
                        not = CATEGORY_NOT.filter(k => k in base);
                    if (not.length) {
                        problems.push(what + ' ' + id + ' can\'t give its kinds ' + not.join(', ') + ': left out');
                        for (const k of not) delete base[k];
                    }
                    return {id, base:structuredClone(base)};
                };
            categories = [];
            subcategoriesOf = new Map();
            categoryOf = new Map();
            kindBases = new Map();
            if (!Array.isArray(list)) return ['itemCategories should be a list'];
            for (const e of list) {
                const c = parse(e, 'Category');
                if (!c) continue;
                categories.push(c.id);
                kindBases.set(c.id, c.base);
                const subs = isObj(e) ? e.subcategories ?? [] : [];
                if (!Array.isArray(subs)) problems.push('Category ' + c.id + ': subcategories should be a list');
                subcategoriesOf.set(c.id, []);
                for (const s of Array.isArray(subs) ? subs : []) {
                    const sub = parse(s, 'Subcategory (of ' + c.id + ')');
                    if (!sub) continue;
                    subcategoriesOf.get(c.id).push(sub.id);
                    categoryOf.set(sub.id, c.id);
                    kindBases.set(sub.id, sub.base);
                }
            }
            return problems;
        },
        categories: () => [...categories],
        
        /*  The ids of category id's subcategories (see defineCategories), in order: none
            for none, or for no such category. */
        subcategories: id => [...subcategoriesOf.get(id) ?? []],
        
        /*  The id of the category subcategory id is of, or null for none. */
        subcategoryCategory: id => categoryOf.get(id) ?? null,
        
        /*  What an item kind as the data has it (its "extends" worked out) has under its
            own: its category's, its subcategory's over that (see defineCategories), or
            null for nothing. */
        kindBase: entry => {
            const cat = kindBases.get(entry.category),
                sub = categoryOf.get(entry.subcategory) === entry.category ? kindBases.get(entry.subcategory) : null;
            if (!cat && !sub) return null;
            const merge = (base, over) => Object.fromEntries([...Object.keys(base), ...Object.keys(over)].map(k =>
                [k, k in over ? (isObj(over[k]) && isObj(base[k]) ? merge(base[k], over[k]) : over[k]) : base[k]]));
            return structuredClone(merge(cat ?? {}, sub ?? {}));
        }
    };
})(hc);
