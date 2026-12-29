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
                   hold (each without limit if not given); only (Maynard, 12-15): what
                   alone goes in it, ids of categories, subcategories or kinds (a
                   bandolier's ["flask"]; a liquid by its main fluid), or null for anything; quick: what's in it is to
                   hand, worn (thrown from it, as from what's carried: a bandolier). One
                   that holds things doesn't stack.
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
                   piece's skills, by id (see Skills.gearBonus); grip: how it holds the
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
        volume    each item's volume: its kind's, and what's in it times its kind's
                  volumeFactor (1 if not given: a pack's is less, a flask's 0)
    A piece's limits are the carryWeight and carryVolume rules', of its stats, all it
    carries counting in full; it has no capacity of its own: what it carries it wears
    or holds, or carries in what it wears or holds (Maynard, 12-15: see
    Equipment.stow). A cell's are the groundCapacity, groundWeight and groundVolume rules';
    an item's, its kind's. Some things are put in whatever the limits (force): what a
    piece had when it died goes into its corpse, and the corpse onto the ground.
    
    When a piece dies it leaves its remains on its cell: its species' corpse (an item kind:
    "corpse" if it doesn't say), holding all it had, named for it (see leaveRemains). A
    species whose corpse is "none" leaves nothing of itself, only what it had.
    
    Gold is an item (ITEM_GOLD, gold coins): the tile generators leave piles of it on the
    ground, the fallen carry it, chests hold it; any piece of yours picks it up (see
    Collect.js), and shops and adventurers for hire take it. Your gold is all your
    pieces carry (see goldHeld); what they've found (Game.goldFound) is all the gold that's
    gone into what they carry from anywhere else (the ground, a corpse, a chest), but what
    one of them left there (see Reach._move, Collect.collectOnce), spent or not.
    
    What a piece of yours can get at, and taking, dropping and transferring things: see
    Reach.js. Equipping: Equipment.js. Eating and drinking: Eating.js. Fluid sources,
    filling and pouring: Flasks.js. */
(pkg => {
    'use strict';
    
    let categories = [],          // the item categories' ids, in order (see Items.defineCategories)
        subcategoriesOf = new Map(), // category id -> its subcategories' ids, in order
        categoryOf = new Map(),      // subcategory id -> its category's
        kindBases = new Map();       // category or subcategory id -> what each kind in it has under its own
    
    const {I18N:{get:i18n}} = myt,
        {
            Subtypes, isObj, Decayable:{parseDecay}, approach,
            STATS, ITEM_GOLD, MAX_INCREMENT,
            formatVolume,
            isNatNum, isIntOfAtLeast, rollBetween,
            check
        } = pkg,
        {optString, nonNeg, natRange, optBool} = check,
        
        // The weight of a load of the most that can be carried, and whether it's more than can
        // be, by weight or volume (see weighLoad)
        shareOf = ({totals, limits}) => limits.weight > 0 ? totals.weight / limits.weight : totals.weight > 0 ? Infinity : 0,
        isOver = ({totals, limits}) => totals.weight > limits.weight || totals.volume > limits.volume,
        
        DEFAULT_CORPSE = 'corpse', // what a species leaves when it dies, if it doesn't say
        NO_CORPSE = 'none',        // a species that leaves no corpse
        
        // The shapes an item kind can be drawn as on the ground (see groundIcon, above)
        // (No skull or bone: Maynard, 12-20, corpses and bones lie as their inventory
        // icons, in the heap)
        GROUND_ICONS = ['coins', 'pyramid'],
        
        // The icon in an inventory of what has none of its own (see inventoryIcon, above)
        NO_INVENTORY_ICON = 'package',
        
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
                    autocollect = false, absorbed = false, mixes = true, dissolves = null, loose = false,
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
                    ...['autocollect', 'absorbed', 'mixes', 'loose'].map(k =>
                        [k, typeof {autocollect, absorbed, mixes, loose}[k] === 'boolean', 'should be true or false']),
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
                subcategory, decay, autocollect:autocollect && stack > 1, absorbed, mixes, dissolves, loose, adjective,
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
            penetration, armor, cost (or null), attacks, skills (or null), grip (or null)}), or undefined if it isn't,
            saying why in at (a Problems: see Check.js). Where it's equipped is its kind's
            equipsInto (Maynard, 12-15: its old slot and hands are errors). */
        parseEquip = (v, at = check.problems()) => {
            const equip = isObj(v) ? {
                    damage:v.damage ?? null, penetration:v.penetration ?? 0,
                    armor:v.armor ?? 0, resistance:v.resistance ?? 0, cost:v.cost ?? null, attacks:parseAttacks(v.attacks),
                    requires:parseRequires(v.requires), skills:v.skills ?? null, grip:parseGrip(v.grip)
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
        
        // The limits of what holds nothing
        NO_ROOM = {capacity:0, weight:0, volume:0},
        
        /*  A list of items as the data has it (an enemy profile's items, a fixture's
            contents), made usable ([{kind, count:[min, max], contents}]: it may be none),
            or null if it isn't: item kind ids, or {"kind":id, "count":n or [min, max],
            "contents":a list of what's in each, "chance":% (that there's any at all: 100 if
            not given), "durability":n or [min, max] (what wears starts at: see
            Durability.js), "quality":a grade's id, or {id:%} (how well it's made: see
            Quality.js), "enemy":{"count" and "chance"} (Maynard, 12-27: in place of its own
            for an enemy, in a trait's items: see Characters.giveTraitItems)}, e.g. a full canteen: {"kind":"canteen", "contents":[{"kind":"water",
            "count":1000}]}; or {"pick":[[when, entry], ...]} (Maynard, 12-12), the first
            entry (an item id or one of those) whose when, a formula of the stats of the
            piece it's for (STAT_VARS: "str >= 14"), holds, or that's "*" (always: a
            container's, which no piece is for, has only those): {pick:[{when (null for
            "*"), entry}]}; or {"oneOf":[entry, ...]} (Maynard, 12-23: a treasure chest's
            magic ring, or necklace), one of them, each as likely, with a "chance" too, if
            it's to be none at times: {oneOf:[entry...], chance}; see rollItems. */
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
            subcategory:null, decay:null, autocollect:false, absorbed:false, mixes:true, dissolves:null, loose:false,
            adjective:null,
            ...FLUID_FLOW, slip:0, wetSlip:0, slipDepth:0, solubility:null, crust:null, residue:null
        },
        
        // How many of something weighing (or taking) each, whose limit leaves room, fit.
        howMany = (room, each) => each > 0 ? Math.floor(room / each + 1e-9) : Infinity,
        
        // Whether an inventory as saved makes sense: {items:[...]}, each item {id, kind,
        // count, name?, expanded?, equipped?, held?, at?, autocollect?, left?, searched?, picked?, keen?, special?,
        // butchered?, off?, cooking?, decayAt?, decayLeft?, remainsOf?, soaked?, durability?, quality?, hide?,
        // collects?, inventory?}, all the way down.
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
    pkg.items.baseOf = entry => pkg.Items.kindBase(entry);
    
    /*  How many icons of a shape a cell draws for n things drawn as it (see groundIcon):
        1 + log2(n) rounded down, at most GROUND_ICON_MAX (Maynard, 12-13: a coin 1, 2 or 3
        coins 2, 4 to 7 3, 100 7); none for none. */
    pkg.groundIconCount = n => n >= 1 ? Math.min(GROUND_ICON_MAX, 1 + Math.floor(Math.log2(n))) : 0;
    pkg.GROUND_ICONS = GROUND_ICONS;
    
    pkg.Items = new JS.Module('Items', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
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
                pkg.Items.listEntries(e.oneOf ?? e.pick.map(o => o.entry)) : [e]),
            
            /*  What an item list (see parseItemList) has, all the way down, that isn't known:
                kinds of item, and grades (see Quality.js), by their ids. */
            unknownIn: list => pkg.Items.listEntries(list).flatMap(e => [
                ...pkg.items.get(e.kind) ? [] : [e.kind],
                ...(e.quality ?? []).map(([id]) => id).filter(id => !pkg.qualities.get(id)),
                ...pkg.Items.unknownIn(e.contents)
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
        
        /*  The name of item it's icon in an inventory and the Ragdoll (Maynard, 12-16: an
            SVG in ICON_DIR): its kind's, its category's or subcategory's if it hasn't its
            own (see defineCategories), or a box, for none. */
        inventoryIcon: function(it) {return this.itemKind(it).inventoryIcon ?? NO_INVENTORY_ICON;},
        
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
            this.makeParts(it);
            if (this.itemKind(it).autocollect) it.autocollect = true; // (see Collect.js)
            if (like) {
                if (like.hide !== undefined && like.kind === kind) it.hide = like.hide;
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
                // (And how well it's made, "fine long sword", and what of, "ogre skin gloves": see
                // Quality.js, Hides.js)
                name = it.name ?? (this.isLiquid(it) ? this.liquidName(it) : this.qualityName(it, this.hideName(it, it.count === 1 ? k.name : k.plural)));
            // (What it's soaked with: "rag (wet)", "3 sponges (oily)": see Absorbents.js;
            // its condition, "long sword (fair)": see Durability.js;
            // and a lamp, "lantern (off)": see Lamps.js)
            const tags = [it.off ? i18n('item-off') : null, this.cookTag(it), this.soakAdjective(it), this.conditionTag(it),
                it.keen ? i18n('item-keen') : null, it.special ? i18n('item-special') : null].filter(Boolean),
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
        
        /*  Item it's volume, in cubic centimeters: its kind's, times how many, and what's
            in it (or on it) times its kind's volumeFactor (Maynard, 12-15: what's in a
            pack counts for less, packed; a flask's doesn't change). Packed (in something
            that packs, see packsItems), a container that packs (a sack in a backpack) packs
            nothing more: what's in it counts in full, as it does for what it's in (Maynard,
            12-20: so packing doesn't compound, a sack's half of a pack's quarter; a flask's
            0 stays, its own volume allowing for what's in it). */
        itemVolume: function(it, packed = false) {
            const kind = this.itemKind(it),
                factor = kind.inventory?.volumeFactor ?? 1,
                packs = factor > 0 && factor < 1,
                inside = (it.inventory?.items ?? []).reduce((n, i) => n + this.itemVolume(i, packed || packs), 0);
            return kind.volume * it.count + (inside && (packed && packs ? 1 : factor) * inside);
        },
        
        /*  Whether what's in holder is packed (see itemVolume): it's an item whose
            volumeFactor packs (between 0 and 1: a backpack, a sack, a pocket; not a flask's
            0); not a piece, a fixture or the ground (Maynard, 12-20). */
        packsItems: function(holder) {
            const factor = holder?.kind !== undefined ? this.itemKind(holder).inventory?.volumeFactor ?? 1 : 1;
            return factor > 0 && factor < 1;
        },
        
        /*  Whether item b can go in item a's stack (decaying near enough together: see
            Decayable.decayStacks; soaked so they're called the same, their liquid pooled:
            see Absorbents.js; of the same hide: see Hides.js). (Two liquids mix instead: see addItem.) */
        stacksWith: function(a, b) {
            return a.kind === b.kind && !this.isLiquid(a) && this.itemKind(a).stack > 1 && a.name === undefined && b.name === undefined && a.hide === b.hide &&
                !a.equipped && !b.equipped && !a.cooking && !b.cooking && this.decayStacks(a, b) && this.soakAdjective(a) === this.soakAdjective(b);
        },
        
        /*  Whether item it is target, or holds it (at any depth). */
        holdsItem: function(it, target) {
            return it === target || (it.inventory?.items ?? []).some(i => this.holdsItem(i, target));
        },
        
        // ---- Inventories ----
        /*  The most holder (a piece, a cell's ground, a fixture or an item) can hold:
            {capacity, weight, volume}; a piece no capacity of its own (see stow), and more
            with a trait for it (see Traits.js, carry). */
        inventoryLimits: function(holder) {
            let limits;
            if (holder.kind !== undefined) {
                limits = this.itemKind(holder).inventory ?? NO_ROOM;
            } else if (holder.subtype !== undefined) {
                limits = this.fixtureType(holder).inventory ?? NO_ROOM;
            } else if (holder.owner !== undefined) {
                const vars = this.statVars(holder),
                    carry = this.traitTimes(holder, 'carry'),
                    limit = (id, v = vars) => Math.max(0, this.rule(id, v) * carry) || 0;
                limits = {
                    capacity:Infinity,
                    weight:limit('carryWeight'),
                    volume:limit('carryVolume')
                };
            } else {
                const rules = this.gameMap.rules;
                limits = {capacity:rules.groundCapacity, weight:rules.groundWeight, volume:rules.groundVolume};
            }
            return limits;
        },
        
        /*  What holder holds comes to: {capacity, weight, volume} (see above): all of it
            in full (Maynard, 12-15: what a piece wears too); a piece's capacity, what it
            holds in its hands (see stow). */
        inventoryTotals: function(holder) {
            const totals = {capacity:0, weight:0, volume:0},
                worn = holder.owner !== undefined;
            for (const it of holder.inventory?.items ?? []) {
                // (What's on an item isn't in it: Maynard, 12-15, see Dolls.attachedTo)
                if (holder.kind !== undefined && it.at) continue;
                totals.capacity += this.itemKind(it).capacity;
                totals.weight += worn ? this.carriedWeight(holder, it) : this.itemWeight(it);
                totals.volume += this.itemVolume(it, this.packsItems(holder));
            }
            return totals;
        },
        
        /*  What item it, carried by piece p itself, weighs on it: its weight, and if it's
            worn (all but a weapon and what's to throw: armor, a shield) and p's stats are
            outside its hardMin or hardMax (see statMisfit: it's too weak for it now, say),
            the misfitWeight rule's times that. */
        carriedWeight: function(p, it) {
            const weight = this.itemWeight(it);
            return it.equipped && this.isWornMisfit(p, it) ? weight * this.gameMap.rules.misfitWeight : weight;
        },
        
        /*  The entry of pick (see parseItemList: [{when, entry}]) that's for a piece whose
            stats are vars (null for none: only an entry that's always): the first whose
            when holds, or null. */
        pickEntry: function(pick, vars) {
            return pick.find(({when}) => when === null || (vars && pkg.attrs.evaluate(when, pkg.STAT_VARS, vars) > 0))?.entry ?? null;
        },
        
        /*  Whether piece p (yours) has item it equipped with its stats outside its hardMin
            or hardMax (see statMisfit): it stays on, but if it's a weapon, it can't attack
            with it (see isUnusable), and if it's worn, it weighs more (see
            carriedWeight). */
        isHardMisfit: function(p, it) {
            return p.owner === 'player' && !!it?.equipped && this.statMisfit(p, it, true).length > 0;
        },
        isWornMisfit: function(p, it) {
            return !!it && !it.held && this.slotOf(it) !== 'weapon' && this.isHardMisfit(p, it);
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
        encumbrance: function(p) {return p?.owner === 'player' ? shareOf(this.weighLoad(p)) : null;},
        
        /*  Whether piece p (yours) carries more than it can, by weight or volume. */
        isOverloaded: function(p) {return p?.owner === 'player' && isOver(this.weighLoad(p));},
        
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
            if (p?.owner !== 'player') return null;
            const load = this.weighLoad(p), share = shareOf(load), {lowerEncumbrance, upperEncumbrance} = this.gameMap.rules;
            return isOver(load) ? 'over' : share >= upperEncumbrance / 100 ? 'high' : share <= lowerEncumbrance / 100 ? 'low' : 'mid';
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
                table = rule ? this.ruleTable(rule, vars) : {};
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
            return Math.min(it.count, ...Object.values(this.fitsByLimit(holder, it)));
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
        
        /*  Item it gets its kind's parts (Maynard, 12-15: see parts, above), each in it,
            equipped into the first of its slots free for it (see Dolls.js); none, if
            there's no slot for it. */
        makeParts: function(it) {
            const kind = this.itemKind(it);
            if (!kind.parts?.length) return;
            const made = {inventory:{items:[]}};
            this.rollItems(made, kind.parts, this.rngFor('parts', it.id));
            const slots = pkg.Slots.itemSlots(kind, 'item:' + it.id), taken = new Set();
            for (const part of made.inventory.items) {
                const into = pkg.Slots.fit(this.itemKind(part).equipsInto ?? [], slots.filter(s => !taken.has(s.ref)));
                if (!into) continue;
                for (const s of into) taken.add(s.ref);
                part.equipped = true;
                part.at = into.map(s => s.ref);
                (it.inventory ??= {items:[]}).items.push(part);
            }
        },
        
        /*  What item it will melt to in holder (Maynard, 12-22: ice in a flask), a liquid
            ({kind, parts}) of so much of its decay's into: something that decays to a fluid
            in what holds fluids (see Decayable.decaysIn, which goes in beside the liquid
            there, if any, till it does); null if it won't. */
        meltsTo: function(it, holder) {
            const {decay} = this.itemKind(it),
                fluid = decay?.into ? pkg.items.get(decay.into) : null;
            return fluid?.fluid && !fluid.loose && this.inventoryLimits(holder).fluids && this.decaysIn(decay, holder) ?
                {kind:pkg.liquids.LIQUID, parts:{[decay.into]:this.itemVolume(it) * decay.share}} : null;
        },
        
        /** @private Whether holder is something things are put in (an item, a chest), not a
            piece or a cell's ground. */
        _isInside: holder => holder.kind !== undefined || holder.subtype !== undefined,
        
        /** @private Why item it can't go in holder whatever its limits: 'lit' (it's burning),
            'kind' (holder
            takes only some things, and it isn't one: see only, above), 'fluid' (it's a
            liquid, and holder doesn't hold fluids), 'solid' (holder holds only fluids, and
            it isn't a liquid, nor something that dissolves in the one there, nor melts:
            see meltsTo), or why it can't be in or join the liquid there, or what's to melt
            there (see Liquids.mixProblem: 'unmixable', or a
            trait holder doesn't withstand, 'hot'), or ''. */
        _misfit: function(holder, it) {
            const k = this.itemKind(it),
                limits = this.inventoryLimits(holder),
                there = this.liquidIn(holder);
            let retval = '';
            // (A liquid's by its main fluid, Maynard, 12-15: blood with a little alcohol in it is blood)
            const main = this.isLiquid(it) ? this.mainFluid(it) : null,
                of = main ? pkg.items.get(main) ?? {id:main} : k;
            // (A lamp takes what it burns, and nothing else: Maynard, 12-23, see Lamps.js)
            // (Nor does what leaks take any more: worn out, see Durability.js)
            if (main && holder.kind !== undefined && limits.fluids && this.isWornOut(holder)) return 'leaks';
            // (Nor does anything take a burning torch: Maynard, 12-23, see Lighting.js)
            if (k.lit && this._isInside(holder)) return 'lit';
            const {burns = null} = holder.kind !== undefined ? this.itemKind(holder) : {};
            if (burns && (!main || Object.keys(it.parts).some(f => f !== burns.fluid))) {
                retval = 'kind';
            } else if (limits.only && !limits.only.some(id => id === of.id || id === of.category || id === of.subcategory || (main && this.isMixOf(it, id)))) {
                retval = 'kind';
            } else if (k.fluid && !limits.fluids) {
                retval = 'fluid';
            } else if (!k.fluid && limits.fluids) {
                const melted = this.meltsTo(it, holder);
                retval = melted || (k.dissolves && there) ? this.mixProblem(there, melted ?? it, limits.withstands ?? []) : 'solid';
            } else if (k.fluid) {
                const melting = (holder.inventory?.items ?? []).map(i => this.meltsTo(i, holder)).find(Boolean);
                retval = this.mixProblem(there, it, limits.withstands ?? []) ||
                    (melting ? this.mixProblem(melting, it, limits.withstands ?? []) : '');
            }
            return retval;
        },
        
        /*  How many of item it fit in holder, by each limit: {capacity, weight, volume}.
            None, if it would go in itself, or can't (see _misfit). What joins the liquid
            there (see _joins), or goes in what holds fluids at all (its liquid, and what's to
            melt there), takes no more capacity. In a piece, by capacity, as many as
            it has room for in what it wears or holds, or hands for (Maynard, 12-15: see
            stowCount). (See fitCount, for how many fit.) */
        fitsByLimit: function(holder, it) {
            const k = this.itemKind(it),
                limits = this.inventoryLimits(holder),
                totals = this.inventoryTotals(holder),
                each = this.itemWeight(it) / it.count,
                bulk = this.itemVolume(it, this.packsItems(holder)) / it.count,
                piece = holder.owner !== undefined && holder.kind === undefined,
                joins = this._joins(holder, it),
                room = (holder.inventory?.items ?? []).filter(i => this.stacksWith(i, it))
                    .reduce((n, i) => n + k.stack - i.count, 0),
                loop = holder.kind !== undefined && this.holdsItem(it, holder);
            return loop || this._misfit(holder, it) ? {capacity:0, weight:0, volume:0} : {
                capacity:piece ? this.stowCount(holder, it) :
                    joins || limits.fluids ? Infinity : room + howMany(limits.capacity - totals.capacity, k.capacity) * k.stack,
                weight:howMany(limits.weight - totals.weight, each),
                volume:howMany(limits.volume - totals.volume, bulk)
            };
        },
        
        /*  Why count of item it (all of it if not given) can't go in holder: '' if it can,
            else 'loop' (it would go in itself), why it can't whatever the limits (see
            _misfit: 'fluid', 'solid', 'unmixable', or a trait such as 'hot'), or
            'capacity', 'weight' or 'volume' (the first limit it's over). */
        addProblem: function(holder, it, count = it.count) {
            const fits = this.fitsByLimit(holder, it);
            return holder.kind !== undefined && this.holdsItem(it, holder) ? 'loop' :
                this._misfit(holder, it) || (['capacity', 'weight', 'volume'].find(limit => fits[limit] < count) ?? '');
        },
        
        /*  Puts item it (all of it) in holder, if it fits (or whatever its limits, with
            force: but never in itself). Stacks of its kind there take what they have room
            for, the rest making new stacks (it, and more if it's more than a stack). A
            liquid, or something that dissolves, joins the liquid there (see _joins), used
            up. (Into a piece, as it is: see putItem, for where it carries things.) Returns
            why it couldn't (see addProblem), or '' if it did. */
        addItem: function(holder, it, force = false) {
            this.rememberGround(holder);
            const loop = holder.kind !== undefined && this.holdsItem(it, holder),
                problem = force ? (loop ? 'loop' : '') : this.addProblem(holder, it);
            if (!problem && this._joins(holder, it)) {
                this.mixInto(this.liquidIn(holder), it);
            } else if (!problem) {
                const k = this.itemKind(it),
                    items = (holder.inventory ??= {items:[]}).items;
                let left = it.count;
                // (A burning torch, put in something all the same, goes out)
                if (k.lit && this._isInside(holder)) this.snuff(it);
                this.decayIn(it, holder); // (its countdown pauses or goes on there: see Decayable.js)
                for (const i of items) {
                    if (left > 0 && this.stacksWith(i, it) && i.count < k.stack) {
                        const n = Math.min(left, k.stack - i.count);
                        this.joinStack(holder, i, it, n, left);
                        left -= n;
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
        
        /*  N of item it (all of it, if not given; of: as many as it stands for, if not its
            count) join stack, which is in holder, whatever its room: what they're soaked with
            pooled (see Absorbents.js), to decay when the sooner of the two would there (see
            Decayable.js). (What becomes of it is the caller's to see to.) */
        joinStack: function(holder, stack, it, n = it.count, of = it.count) {
            this.decayIn(it, holder);
            this.moveSoaked(it, stack, n, of);
            stack.count += n;
            this.soonerDecay(stack, it);
        },
        
        /*  Takes count of item it (all of it if not given) out of holder: it, or for some
            of a stack, a new item of them (of a liquid, so many milliliters of each of its
            fluids: see Liquids.splitLiquid; of what a stack is soaked with, their share: see
            Absorbents.js). */
        takeOut: function(holder, it, count = it.count) {
            this.rememberGround(holder);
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
                delete it.cooking; // (off the fire: see Cooking.js)
                // (What it was in no longer collects its kind, with none left; it does, itself:
                // see Collect.js, and useUp there, for what's used)
                if (holder.collects?.includes(it.kind) && !items.some(i => i.kind === it.kind)) {
                    it.autocollect = true;
                    this.forgetCollecting(holder, it.kind);
                }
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
            fluid, how many milliliters of it there are in its liquids. With hide (an id, or
            null for none), only those of it (see Hides.js). */
        countOf: function(holder, kind, hide) {
            return kind !== pkg.liquids.LIQUID && pkg.items.get(kind)?.fluid ? this.fluidIn(holder, kind) : (holder.inventory?.items ?? [])
                .reduce((n, it) => n + (it.kind === kind && (hide === undefined || (it.hide ?? null) === hide) ? it.count : 0) + this.countOf(it, kind, hide), 0);
        },
        
        /*  Takes up to n items of the kind with id kind out of holder (at any depth, what
            it holds directly first), used by piece by (see Collect.useUp); with hide, only
            those of it (see countOf). Returns how many it took. */
        removeKind: function(holder, kind, n, by = holder, hide = undefined) {
            let taken = 0;
            for (const it of [...holder.inventory?.items ?? []]) {
                if (taken < n && it.kind === kind && (hide === undefined || (it.hide ?? null) === hide)) {
                    const m = Math.min(n - taken, it.count);
                    this.useUp(by, holder, it, m);
                    taken += m;
                }
            }
            for (const it of holder.inventory?.items ?? []) {
                if (taken < n) taken += this.removeKind(it, kind, n - taken, by, hide);
            }
            return taken;
        },
        
        /*  Puts in holder (whatever its limits) the items a list of them (see
            parseItemList) gives, how many of each rolled by rng, with what's in them; what
            is well made (see Quality.js) by its entry's quality, else quality ([[id, %]]);
            what wears (see Durability.js) at its entry's durability, else worn ([min, max]),
            else perfect (each rolled on its own). A pick gives its first entry whose when
            holds for holder's stats as they are now (a piece's: see Needs.statVars), or
            that's always; with none, nothing (see pickEntry). A oneOf gives one of its
            entries, rolled by rng. */
        rollItems: function(holder, list, rng, worn = null, quality = null) {
            if (list.some(e => e.pick || e.oneOf)) {
                const vars = holder.stats ? this.statVars(holder) : null;
                list = list.flatMap(e => e.pick ? [this.pickEntry(e.pick, vars)].filter(Boolean) :
                    !e.oneOf ? [e] : e.chance !== undefined && rng() * 100 >= e.chance ? [] :
                        [e.oneOf[Math.floor(rng() * e.oneOf.length)]]);
                // (A pick may give a pick, or a oneOf)
                return this.rollItems(holder, list, rng, worn, quality);
            }
            const wearIn = (it, range) => {
                // (Not what only fire wears: a flask)
                if (range && this.isDurable(it) && this.itemKind(it).durability.chance > 0) {
                    this.setDurability(it, rollBetween(...range, this.rngFor('durability', it.id)));
                }
                return it;
            };
            // (Its entry's grade, else quality's: see Quality.js)
            const made = (it, own) => this.rollQuality(it, own ?? quality);
            for (const {kind, count:[min, max], contents, chance, durability, quality:own} of list) {
                // (Only one with a chance rolls for it, so the rest roll as they did)
                if (chance !== undefined && rng() * 100 >= chance) continue;
                const n = rollBetween(min, max, rng);
                if (contents.length) {
                    // Each its own, with what's in it
                    for (let i = 0; i < n; i++) {
                        const it = made(wearIn(this.makeItem(kind), durability ?? worn), own);
                        this.rollItems(it, contents, rng, worn, quality);
                        this.addItem(holder, it, true);
                    }
                } else if (n > 0) {
                    const it = this.makeItem(kind, n);
                    if (this.isDurable(it)) {
                        // (Each its own: what wears doesn't stack)
                        for (let i = 1; i < n; i++) this.addItem(holder, made(wearIn(this.makeItem(kind), durability ?? worn), own), true);
                        it.count = 1;
                    }
                    this.addItem(holder, made(wearIn(it, durability ?? worn), own), true);
                }
            }
        },
        
        // ---- The ground ----
        /*  What items (on a cell's ground) are drawn as there (Maynard, 12-13; see each
            kind's groundIcon, RenderCells.drawGround): {icons:[{shape, position, picture,
            marks:[{size, color, sprite}], piles}], plain}. What has the same shape is drawn
            together, whatever its kind (coins of any metal in one stack), what has none
            with what has the same sprite; each shape in GROUND_ICONS's order, then the
            rest as they come. Where (position), and the one picture for all of them if
            there is one, are those of the kind there's most of among them: picture,
            {path, size, color}, its sprite's path for how many there are all told (see
            groundIcon), or null. marks are as many as groundIconCount of how many there
            are, the biggest first, each its own kind's size, color and sprite (a path, or
            null): what's drawn without the picture, or till it's loaded. piles: what
            there's of each material among them, [{material (a material, or null for
            none), volume (mL)}], the most first (the pyramids: Maynard, 12-13). flat: what
            has no groundIcon, by its inventory icon (Maynard, 12-18: drawn lying flat, a
            stack of them, see RenderCells.planGround), [{icon (its name), count (how many
            there are all told), marks (how many the stack draws: groundIconCount of
            count)}], the most first (by count, then as they come). plain: whether
            anything there has neither (a fluid, what's innate) and is drawn as the
            diamond. */
        groundIcons: function(items) {
            const groups = new Map(), flats = new Map();
            let plain = false;
            for (const it of items) {
                const kind = this.itemKind(it), icon = kind.groundIcon;
                if (icon) {
                    const key = icon.shape ?? JSON.stringify(icon.sprite);
                    groups.set(key, [...groups.get(key) ?? [], {icon, kind, count:it.count}]);
                } else if (!kind.fluid && !kind.innate) {
                    const name = this.inventoryIcon(it);
                    flats.set(name, (flats.get(name) ?? 0) + it.count);
                } else {
                    plain = true;
                }
            }
            const keys = [...GROUND_ICONS.filter(shape => groups.has(shape)),
                ...[...groups.keys()].filter(k => !GROUND_ICONS.includes(k))];
            const icons = keys.map(key => {
                const all = groups.get(key),
                    total = all.reduce((t, e) => t + e.count, 0),
                    piles = new Map(),
                    // (How many of each kind, by its icon: the one with the most, the first if
                    // it's a tie)
                    byKind = all.reduce((m, {icon, count}) => m.set(icon, (m.get(icon) ?? 0) + count), new Map()),
                    lead = [...byKind].reduce((a, b) => b[1] > a[1] ? b : a)[0],
                    path = Array.isArray(lead.sprite) ? lead.sprite.findLast(([n]) => n <= total)?.[1] ?? null : null,
                    n = pkg.groundIconCount(total),
                    marks = [];
                for (const {kind, count} of all) {
                    const id = kind.material ?? null;
                    if (!piles.has(id)) piles.set(id, {material:id === null ? null : pkg.solids.getMaterial(id) ?? null, volume:0});
                    piles.get(id).volume += kind.volume * count;
                }
                for (const {icon, count} of [...all].sort((a, b) => b.icon.size - a.icon.size)) {
                    const sprite = typeof icon.sprite === 'string' ? icon.sprite : null;
                    for (let i = 0; i < count && marks.length < n; i++) marks.push({size:icon.size, color:icon.color, sprite});
                }
                return {
                    shape:lead.shape, position:lead.position,
                    picture:path && {path, size:lead.size, color:lead.color}, marks,
                    piles:[...piles.values()].sort((a, b) => b.volume - a.volume)
                };
            });
            const flat = [...flats].map(([icon, count]) => ({icon, count, marks:pkg.groundIconCount(count)}))
                .sort((a, b) => b.count - a.count);
            return {icons, flat, plain};
        },
        
        /*  What lies on the ground at (x, y) as your pieces last saw it (Maynard, 12-13: a
            corpse rotting to bones while they slept): out of sight, with fog of war, as it
            was then if it's changed since (see rememberGround), so it's drawn and named as
            it was till it's seen again (undefined if there was nothing); else as it is (see
            groundAt). Out of sight as the view last worked it out (see
            Sight.cellsInSight). k: its key, if it's at hand. */
        seenGroundAt: function(x, y, k = this.key(x, y)) {
            const w = this.world, rg = w.rememberedGround, sight = this._sight;
            if (rg.size && rg.has(k) && pkg.cfg.VISION.fog && !this.over && sight && !sight.has(k)) {
                const g = rg.get(k);
                return g.inventory.items.length ? g : undefined;
            }
            return w.ground.get(k);
        },
        
        /*  What lies on a cell's ground (holder: anything else, nothing) is about to change
            (see addItem, takeOut): out of your pieces' sight but seen before, with fog of
            war, what was there is kept, unless it already is (see seenGroundAt): the things
            there (not what's in them), or nothing. Once it's in sight again, it's let go
            (see Sight.cellsInSight). */
        rememberGround: function(holder) {
            if (holder.owner !== undefined || holder.kind !== undefined || holder.x === undefined ||
                !pkg.cfg.VISION.fog || this.over) return;
            const w = this.world, k = this.key(holder.x, holder.y);
            if (w.rememberedGround.has(k) || w.ground.get(k) !== holder || !w.seenCells.has(k)) return;
            const sight = this.cellsInSight();
            if (!sight || sight.has(k)) return;
            w.rememberedGround.set(k, {
                x:holder.x, y:holder.y,
                // (A lamp there, lit as it was: see Lamps.js)
                inventory:{items:holder.inventory.items.map(item => {
                    const {inventory:_inside, ...it} = item;
                    return structuredClone(this.itemKind(item).burns || this.isLit(item) ? {...it, glowSeen:this.itemGlow(item)} : it);
                })}
            });
        },
        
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
        
        /*  Puts item it in piece p's inventory, as much of it as fits (where it carries
            things: see stow): the rest falls on the ground under it. Returns how many p
            took. */
        giveItem: function(p, it) {
            const n = this.fitCount(p, it);
            if (n < it.count) {
                const rest = this.takeOut({inventory:{items:[it]}}, it, it.count - n);
                this.addItem(this.groundAt(p.x, p.y, true), rest, true);
            }
            if (n > 0) this.putItem(p, it);
            return n;
        },
        
        /*  Puts item it in holder whatever its limits (see addItem): in a piece, where it
            carries things (Maynard, 12-15: see stow), anything left over carried as it is. */
        putItem: function(holder, it) {
            return holder.owner !== undefined && holder.kind === undefined ? (this.stow(holder, it, {force:true}), '') :
                this.addItem(holder, it, true);
        },
        
        /*  Piece p has died: its remains are left on the ground where it was, its corpse
            (its species' corpse: see above) holding all it had, or with no corpse, what it
            had (what it wore still equipped: see _equipItem). Its corpse is named for it:
            by its name, if it has one, or its species'. It, and every container in it,
            starts open (expanded: Maynard, 12-20, so what it had shows without a click each
            to see it). Where it was is a hole (it fell in: see Swimming.currentStep),
            they're lost with it. */
        leaveRemains: function(p) {
            if (this.isBottomless(p.x, p.y)) {
                p.inventory = {items:[]};
                return;
            }
            // (Its species', or its traits': see Characters.templateOf)
            const species = pkg.species.get(p.species),
                corpse = this.templateOf(p).corpse ?? DEFAULT_CORPSE,
                ground = this.groundAt(p.x, p.y, true),
                // (And what one that eats what lies about was making of it: see Devourers.js)
                had = [...p.inventory?.items ?? [], ...this.unfinished(p)];
            p.inventory = {items:[]};
            if (corpse === NO_CORPSE) {
                for (const it of had) {
                    this.unequip(it);
                    this.addItem(ground, it, true);
                }
            } else {
                const c = this.makeItem(corpse),
                    into = c.inventory ? c : ground;
                // (Its bones are named for it too: see decayItem.)
                if (p.name || species) c.remainsOf = p.name ? {name:p.name} : {species:species.name.toLowerCase()};
                c.name = this.remainsName(c) ?? this.itemKind(c).name;
                if (p.body) c.body = p.body; // (see Bodies.js)
                // (What it only held, to carry it, it let go of: Maynard, 12-15)
                for (const it of had) if (it.held) this.unequip(it);
                // (A burning torch falls beside it, still lit: see Lighting.js)
                for (const it of had) if (this.isLit(it)) this.unequip(it);
                for (const it of p.owner === 'player' ? had : this.tearUp(p, had)) this.addItem(this.isLit(it) ? ground : into, it, true);
                const open = it => {
                    if (!it.inventory) return;
                    it.expanded = true;
                    for (const i of it.inventory.items) open(i);
                };
                open(c);
                this.addItem(ground, c, true);
            }
            this.tidyGround(p.x, p.y);
        },
        
        /*  What's left of items, what piece p had, now it's dead: each of its plain bags,
            clothes and gear (what its kind's tatters say, but for one that's well made, of a creature's hide, or has
            a name) may be broken, what was in it or on it lying loose, and what they come to
            is left: a rag for all that's cloth, a scrap or more for each that's leather or
            metal (Maynard, 12-27: fewer things to look through, and scraps to make things of:
            see Crafts.js). */
        tearUp: function(p, items) {
            const rng = this.rngFor('tatters', p.id), loose = [], left = new Map();
            const empty = it => {
                    for (const x of it.inventory?.items ?? []) {
                        if (this.itemKind(x).innate) {
                            empty(x); // (a pocket goes with what it's in)
                        } else {
                            this.unequip(x);
                            loose.push(...whole([x]));
                        }
                    }
                },
                whole = list => list.filter(it => {
                    const {tatters} = this.itemKind(it);
                    if (tatters && !it.quality && !it.hide && it.name === undefined && rng() * 100 < tatters.chance) {
                        left.set(tatters.into, tatters.count ? (left.get(tatters.into) ?? 0) + rollBetween(...tatters.count, rng) : 1);
                        empty(it);
                        return false;
                    }
                    if (it.inventory) it.inventory.items = whole(it.inventory.items);
                    return true;
                }),
                kept = whole(items);
            return [...kept, ...loose, ...[...left].filter(([, n]) => n > 0).map(([kind, n]) => this.makeItem(kind, n))];
        },
        
        // ---- Decay (see Decayable.js) ----
        /*  What holds things at the top: the pieces, the ground, and the fixtures that hold
            things; in every map (see GameMap.js, World), or with maps, only in those. */
        itemTops: function(maps = null) {
            const tops = [
                ...this.pieces.values(), ...this.world.ground.values(),
                ...[...this.world.fixtures.values()].filter(f => f.inventory)
            ];
            return maps ? tops.filter(t => maps.includes(t.mapId !== undefined ? this.maps.get(t.mapId) :
                this.world.mapAt(t.x, t.y))) : tops;
        },
        
        /*  Calls fn(it, holder) for each item holder holds, at any depth: each before what's
            in it. */
        eachItem: function(holder, fn) {
            for (const it of holder?.inventory?.items ?? []) {
                fn(it, holder);
                this.eachItem(it, fn);
            }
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
            on the ground under it what it can't carry (see giveItem). What it makes may lie
            on the ground (dust, dirt, slime: a loose material or a fluid, so it only decays
            on the ground): its decay's share of its volume of that joins what lies on its
            cell (see Terrain.addToMix; Maynard, 12-13), or, in what holds fluids, the liquid
            there (ice in a flask, melting: see meltsTo). Says so if you can see it. An egg
            hatches (see Devourers.hatch). */
        decayItem: function(it, decay) {
            if (this.itemKind(it).hatches) {
                const {holder:nest, top:at} = this.whereItem(it);
                this.hatch(it, nest, at);
                return;
            }
            const {holder, top} = this.whereItem(it),
                melted = this.meltsTo(it, holder),
                kind = decay.into ? pkg.items.get(decay.into) : null,
                // (What lies on the ground, a loose material or a fluid: so much of it on
                // its cell, if it's on the ground, as it only decays there: see decaysIn)
                lies = kind?.fluid ? this.placeOf(holder).sort === 'hex' ? this.itemVolume(it) * decay.share : 0 : null,
                into = kind && lies === null ? this.makeItem(decay.into, kind.stack > 1 ? it.count : 1) : null,
                put = thing => {
                    if (holder === top && top.owner !== undefined) {
                        this.giveItem(top, thing);
                    } else {
                        this.addItem(holder, thing, true);
                    }
                },
                label = this.itemLabel(it), wasLit = this.isLit(it);
            // (One of yours holding a torch as it burns out is told so)
            if (wasLit && top.owner === 'player') this.logCombat({kind:'torch-out', a:this.whoOf(top), what:label});
            this.takeOut(holder, it);
            if (into) {
                if (it.remainsOf) {
                    into.remainsOf = it.remainsOf;
                    into.name = this.remainsName(into);
                }
                put(into);
            }
            // (Not its innate parts, which go with it: what's in them; Maynard, 12-15)
            const contents = (it.inventory?.items ?? []).flatMap(x => this.itemKind(x).innate ? x.inventory?.items ?? [] : [x]);
            for (const thing of decay.contentsPreserved ? contents : []) {
                this.unequip(thing);
                put(thing);
            }
            if (melted) {
                // (Whole milliliters: at least one)
                this.addItem(holder, this.makeLiquid(decay.into, Math.max(1, Math.round(pkg.Parts.total(melted.parts)))), true);
            }
            if (lies > 0) this.addToMix(top.x, top.y, {[decay.into]:lies});
            if (this.gameMap.ground.get(this.key(top.x, top.y)) === top) this.tidyGround(top.x, top.y);
            if (this.inSight(top.x, top.y)) {
                const text = melted ? i18n('fx-melt', label, kind.name) : into ? i18n('fx-decay-into', label, this.itemLabel(into)) :
                    lies > 0 ? i18n('fx-decay-into', label, kind.name) : i18n(wasLit ? 'fx-burnt-out' : 'fx-decay', label);
                this.fx(top.x, top.y, text, '--place-ink', {});
            }
        },
        
        // ---- Gold ----
        /*  The gold your pieces carry. */
        goldHeld: function() {
            return this.piecesOf('player').reduce((n, p) => n + this.countOf(p, ITEM_GOLD), 0);
        },
        
        /*  Your core carries n gold, and your other pieces none (whatever it can carry):
            for tests, and trying things out. */
        setGold: function(n) {
            const core = this.getPlayerCore();
            for (const p of this.piecesOf('player')) this.removeKind(p, ITEM_GOLD, Infinity);
            if (core && n > 0) this.putItem(core, this.makeItem(ITEM_GOLD, n));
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
        }
    });
    
    // Items decay (see Decayable.js).
    pkg.Decayable.handle({
        is:thing => thing.kind !== undefined && thing.count !== undefined,
        decayOf:function(it) {return this.itemKind(it).decay;},
        each:function(fn) {
            for (const top of this.itemTops()) this.eachItem(top, it => fn(it));
        },
        where:function(it) {return this.whereItem(it)?.top ?? null;},
        decay:function(it, decay) {this.decayItem(it, decay);}
    });
})(hc);
