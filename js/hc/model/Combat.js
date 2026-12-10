/*  Stats, levels and combat (a module included in Game).
    
    Every piece has a species, its backgrounds and, for an enemy, a profile, from
    data/entities.json5.
    
    A species (`species`) is what a creature is, a template for it: in "stats", for each
    stat, the range it can be in and its typical value, [min, typical, max], or [min,
    max] for a typical value half way (rounded); [3, 10, 18] if not given (a species
    that goes down to 0 should say so). It has a base "damage", [min, max] ([1, 4] if
    not given), "attackSkill", the skill it attacks with without a weapon (Unarmed if not
    given: Bite, say; see Skills.js), "butchered" (what butchering its corpse gives: see
    SkillUses.js), "slots", how many stacks it can carry (15 if not given: see
    Items.inventoryLimits), is "playable" (true or false: false if not given) if you can choose it
    for a character, and may have "backgrounds", the ids of the backgrounds it can go
    with (any, if not given), and "corpse", the item kind it leaves when it dies ("corpse"
    if not given; "none" for nothing: see Items.js). Entries can extend others (a sub-species: see
    Subtypes.js), a stat's whole entry replacing the other's. Stats can't go outside the
    range (spending stat points can't raise one above its max). It may have an "image",
    the picture its pieces' tokens show (see PieceTypes.js): {"name", "count"}, or true for
    {}: name, the file's, in img/sprites/creature/ (its id if not given); count, how many
    there are, numbered from 0 after an underscore ("goblin_0.webp" to "goblin_3.webp" for
    4), or if not given, one with no number ("goblin.webp"). A sub-species has its parent's
    unless it says otherwise (null for none), its own id the name if it doesn't give one.
    
    A background (`backgrounds`) is where a creature comes from: for now a name and a
    description, "playable" (false if not given) if you can choose it for a character,
    and maybe "species", the ids of the species it can go with (any, if not given),
    "statAdj", "slotAdj" (what it adds to its species' slots, up or down), "items", and
    "trained" and "favored", the skills it trains and favors (see Skills.js). Later it
    will give abilities. A species and a
    background fit if each allows the other (see backgroundFits).
    
    A creature has backgrounds (piece.backgrounds: [{id, picked}], in order), as a
    background block says: a list of [count, what], what being
        an id        that background, given (if count isn't 0), whether it fits or not
        [ids]        count of those, picked (whether they fit or not)
        "*"          count picked from every background that fits the species (and is
                     playable, for a character) that the block doesn't name
    For a character, `character`'s "backgrounds" (in entities.json5, or a map's own
    "character", which replaces it: see characterBlock); you pick, in character
    creation. For an enemy, its profile's; picked at random. A pick from fewer than its
    count gets as many as there are. Their statAdjs add up, and what each gives is rolled
    and equipped in turn (see giveBackgroundItems). Only picked ones show in a
    character sheet's title.
    
    Your pieces are, until character creation, the first playable species (a human)
    with the block's backgrounds, each pick its first choice. An enemy's profile is
    what it is in a fight, from `enemies` (its enemyId, or "creeper" for one without).
    A profile has
        species      the id of the species it's for, or a list of them (it must have at
                     least one). A piece is the first, unless it's given another of them
                     (see giveProfile)
        backgrounds  its background block (see above: [[1, "denizen"]] if not given),
                     picked at random for each piece
        stats        str, agl, con, dex, int, wis, wil, cha, its own: its species'
                     typical values for any it doesn't give (and it must be within every
                     one of its species' ranges)
        level        1 if not given
        damage       [min, max], what it does unarmed (before its str bonus): its
                     species' base damage if not given; a weapon it has equipped
                     replaces it (see Items.js)
        penetration  how much of a target's damage reduction it goes through, unarmed (a
                     weapon's replaces it)
        armor        its damage reduction: taken off each hit's damage (what it has
                     equipped adds to it)
        hp           its max HP, if fixed (else the maxHp rule works it out)
        xp           (enemies) what killing it is worth (the xpValue rule's if not given)
        items        what it carries, whatever it can (see Items.js): item kind ids, or
                     {"kind":id, "count":n or [min, max]} for more than one (rolled for
                     each piece: it may have none)
        trained, favored  the skills it trains and favors, with its backgrounds' (see
                     Skills.js)
        skills       {id:n}: levels it has in skills (trained), on top of what it earned
                     getting to its level (see Skills.levelSkills)
    and a piece gets a copy (so it can change: a level, and later more), with its xp.
    
    The rules this uses are formulas (expr attrs: see Settings.js), their defaults in
    rules.json5's "rules", to tune them there (or a map, for itself).
    
    An attack: a d100 roll; it hits if that's no more than the hit chance (the hitChance
    rule, of the attacker's accuracy and the target's defense, kept from hitMin to hitMax;
    accuracy of the attack's skill, defense of the target's Dodge: see Skills.js).
    Then its damage, by damage type (see Damage.js; damageParts, hitDamage): each of its
    weapon's (or its own) types rolled apart (the damageRoll rule, of the range and two
    rolls from 0 up to 1), the first with the damageBonus rule (of the attack's skill too);
    each less the target's armor for it after the attacker's penetration for it (its
    weapon's plus the penetrationBonus rule), and its resistance (which penetration doesn't
    touch), not below 0 (armor and resistance below 0 add to it); a type the target has an
    immunity to, rolled for, does nothing (see guardOf). Each type is a wound of its own.
    
    Critical hits and fumbles are on the same roll (see critOdds, outcomeOf): a roll at or
    under the critChance rule's is a critical hit, and one in the top
    fumbleChance rule's a fumble (see fumble: off balance, a dropped weapon, or what's
    thrown or shot broken), both of the hit chance and the attacker's Luck less its
    target's (see Skills.js: Luck). A critical hit's damage comes in two parts, each
    type's (see hitDamage): its range rolled, without its damage bonus (the first at
    least 1), less resistance, a critical wound that armor doesn't stop (see Vitals.js:
    Wounds); then its most, with its damage bonus (the first), less armor and resistance,
    a wound as any hit's.
    Rolls come from the game's seed, in turn, so a game plays the same again.
    
    Fighting enemies earns their xp, by skill, and shares some up the links (see
    Skills.js); at the xpToLevel rule's xp a piece goes up a level, and its max HP
    with it (and its HP by as much: see levelUp). XP is kept in hundredths (XP_UNIT a
    point), as whole numbers, so small shares aren't lost.
    
    Stat points: each level up gives a piece the statPointsPerLevel rule's points to
    spend on its stats (and skill points: see Skills.js) (piece.statPoints: {available, spent}, spent being all it has
    spent in all). The character sheet spends them (see spendStatPoints); a stat can only
    go up by them, never down.
    
    What happens is kept in the combat log (Game.combatLog, the last LOG_MAX entries, not
    saved), as plain data for the view to put into words: {turn, kind, ...}, kind one of
    'hit' (a, d, roll, chance, dmg), 'soak' and 'miss' (a, d, roll, chance), 'harm' (d,
    dmg: from a harm tile), 'destroyed' (d, linked: how many linked below it went too),
    'xp' (a, xp: in hundredths, skills: [[id, xp]], what each skill got), 'skill' (a,
    skill, level: a skill up a level), 'level' (a, level), 'left' (d: overloaded, left behind:
    see Movement.breakLinks), 'teleport' (a, links: how many links broke; see
    Movement.teleportStep), 'enter-map' (a, map: the name of the map it went into) and
    'multikill' (count: the kills of one action, when more than
    one).
    a and d (attacker, defender) are who they were (see whoOf), so an entry still reads
    the same once the piece is gone.
    
    Action points: a piece acts (moves, attacks, swaps, detaches, attaches...) by spending
    them, the actionCost rule's an action (at least MIN_COST; a jump too, but it exhausts
    the piece; a step onto dear going more: see moveCost), so only with that many. They're kept in hundredths (AP_UNIT a point), as
    whole numbers, so they add up exactly. At the end of each turn, after the enemies',
    every piece but an exhausted one (see Effects.js) gets back the apRecovery rule's points, up to its pool, the apPool rule's
    (but at least a point, and an action, so everything can act). A new piece starts with
    none (but your core starts a game with an action's). When an enemy first comes into your sight it gets the apInitiative
    rule's points, how quick it is to notice you and act, and your pieces theirs too (once a
    turn), up to their pools. The rules are of a piece's level and stats, not rounded. */
(pkg => {
    'use strict';
    
    const {
            Subtypes, isObj, Items:{parseItemList},
            AP_UNIT, XP_UNIT, STATS,
            VAR_LEVEL,
            EFFECT_EXHAUSTED, EFFECT_RALLYING, EFFECT_RALLIED,
            CHARACTER_NAME_MAX:NAME_MAX, CHARACTER_DESCRIPTION_MAX:DESCRIPTION_MAX,
            isNatNum, isIntOfAtLeast, isIntBetween, pickFits, rollD100, clamp,
            TERRAIN_STEPS_PER_METER,
            OUTCOME_CRIT, OUTCOME_HIT, OUTCOME_MISS, OUTCOME_FUMBLE, EFFECT_OFF_BALANCE, SKILL_LUCK, SKILL_DODGE,
            check
        } = pkg,
        {says, nat, natRange, pos, optBool, optText, listOf, string, text} = check,
        
        {I18N:{get:i18n}} = myt,
        
        // What a fumble does (see fumble)
        FUMBLE_OFF_BALANCE = 'off_balance',
        FUMBLE_DROP = 'drop',
        FUMBLE_BREAK = 'break',
        FUMBLE_WEAR = 'wear',
        
        // What wears starts at (see Durability.js, Items.rollItems): what your piece's
        // backgrounds give it, and an enemy's
        WORN = {background:[75, 100], enemy:[50, 90]},
        
        /*  What the damageRoll rule (of rules) comes to for a range of min to max and the
            rolls roll and roll2: a whole number, not below 0. */
        rolled = (rules, min, max, roll, roll2) =>
            Math.max(0, Math.floor(pkg.settings.evaluateRule(rules, 'damageRoll', {min, max, roll, roll2})) || 0),
        
        // A creature's damage (dice by damage type), and armor, penetration, resistance (n:
        // less than 0, a vulnerability) and immunities (%) by damage type: see Damage.js
        isDice = says(v => pkg.Damage.isMap(v, natRange, {types:true}), 'dice by damage type ({"slashing":[1, 8]})'),
        isAmounts = says(v => v === undefined || pkg.Damage.isMap(v, Number.isFinite, {number:true}),
            'a number, or {damage type:number}, if given'),
        isImmunities = says(v => v === undefined || pkg.Damage.isMap(v, n => Number.isFinite(n) && n >= 0 && n <= 100),
            '{damage type:% (0 to 100)}, if given'),
        isIds = says(v => v === undefined || listOf(string)(v), 'a list of ids, if given'),
        // Skills a background or profile trains or favors (see Skills.js): a list of ids
        isSkillIds = says(v => v === undefined || listOf(text)(v), 'a list of skill ids, if given'),
        
        /*  A species as the data has it, made usable ({ranges:{stat:[min, max]},
            typical:{stat:n}, damage (dice by damage type: {type:[min, max]}), resistance
            and immunities (by damage type, or null: see Damage.js), slots, playable, backgrounds:[ids] or null,
            corpse:id or undefined, attackSkill:id or null, butchered:{difficulty, items} or
            null, body: an item list, what's in its body: see Liquids.js}, images: the paths
            of its pictures under SPRITE_DIR, [] for none: see above), or null if it isn't,
            saying why in at (a Problems: see Check.js). */
        parseSpecies = (entry, id, at = check.problems()) => {
            const ranges = {},
                typical = {},
                damage = entry.damage ?? DEFAULT_DAMAGE,
                butchered = entry.butchered === undefined ? null : isObj(entry.butchered) &&
                    isNatNum(entry.butchered.difficulty ?? 0) && parseItemList(entry.butchered.items) ?
                    {difficulty:entry.butchered.difficulty ?? 0, items:parseItemList(entry.butchered.items)} : undefined,
                body = parseItemList(entry.body),
                images = pkg.imagePaths(entry.image, 'creature/', id);
            // (Each that's wrong, why: see Check.js)
            let ok = at.all(entry, [
                ['body', !!body, 'should be ' + parseItemList.says],
                ['image', !!images, 'should be true, or {name, count (a whole number, at least 1)}'],
                ['damage', isDice(damage), 'should be ' + isDice.says],
                ['playable', optBool],
                ['backgrounds', isIds],
                ['resistance', isAmounts],
                ['immunities', isImmunities],
                ['butchered', butchered !== undefined, 'should be {difficulty, items}'],
                ['slots', entry.slots === undefined || isNatNum(entry.slots), 'should be ' + nat.says],
                ['height', entry.height === undefined || pos(entry.height), 'should be ' + pos.says],
                ['corpse', optText],
                ['attackSkill', optText]
            ]);
            for (const s of STATS) {
                const v = entry.stats?.[s] ?? DEFAULT_STAT,
                    [min, mid, max] = Array.isArray(v) && v.length === 2 ? [v[0], Math.round((v[0] + v[1]) / 2), v[1]] : Array.isArray(v) ? v : [];
                if (Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(isNatNum) && min <= mid && mid <= max) {
                    ranges[s] = [min, max];
                    typical[s] = mid;
                } else {
                    ok = at.at('stats').at(s).bad('should be [min, max] or [min, typical, max]: whole numbers, ' +
                        'at least 0, in order', v);
                }
            }
            return ok ? {
                ranges, typical, damage:structuredClone(damage), resistance:structuredClone(entry.resistance ?? null),
                immunities:structuredClone(entry.immunities ?? null), slots:entry.slots ?? DEFAULT_SLOTS,
                playable:entry.playable === true,
                backgrounds:entry.backgrounds ? [...entry.backgrounds] : null, corpse:entry.corpse,
                attackSkill:entry.attackSkill ?? null, butchered, body, height:entry.height ?? DEFAULT_HEIGHT, images
            } : null;
        },
        
        /*  A background block as the data has it ([[count, what], ...]: see above), made
            usable ([{count, ids, fixed}]: ids a list, or null for "*"; fixed for a single
            id), or null if it isn't. */
        isPickId = s => typeof s === 'string' && !!s,
        parsePicks = v => Array.isArray(v) && v.every(e => Array.isArray(e) && e.length === 2 && isNatNum(e[0]) &&
            (isPickId(e[1]) || (Array.isArray(e[1]) && e[1].every(s => isPickId(s) && s !== '*')))) ?
            v.map(([count, what]) => ({
                count,
                ids:what === '*' ? null : typeof what === 'string' ? [what] : [...what],
                fixed:typeof what === 'string' && what !== '*'
            })) : null,
        
        /*  A background as the data has it, made usable ({playable, species:[ids] or
            null, statAdj:{stat:n}, slotAdj, items, trained, favored}), or null if it isn't,
            saying why in at (a Problems: see Check.js). */
        parseBackground = (entry, id, at = check.problems()) => {
            const adj = entry.statAdj ?? {},
                items = parseItemList(entry.items),
                // (Each that's wrong, why: see Check.js)
                ok = at.all(entry, [
                    ['playable', optBool],
                    ['species', isIds],
                    ['statAdj', isObj(adj) && Object.entries(adj).every(([s, v]) => STATS.includes(s) && Number.isInteger(v)),
                        'should be {stat:a whole number (below 0 too)}, of the stats: ' + STATS.join(', ')],
                    ['items', !!items, 'should be ' + parseItemList.says],
                    ['slotAdj', entry.slotAdj === undefined || Number.isInteger(entry.slotAdj), 'should be a whole number'],
                    ['trained', isSkillIds],
                    ['favored', isSkillIds]
                ]);
            return ok ? {
                playable:entry.playable === true, species:entry.species ? [...entry.species] : null, statAdj:{...adj},
                slotAdj:entry.slotAdj ?? 0, items, trained:[...entry.trained ?? []], favored:[...entry.favored ?? []]
            } : null;
        },
        
        DEFAULT_STAT = [3, 10, 18], // a species' stat it doesn't give: [min, typical, max]
        DEFAULT_DAMAGE = {bludgeoning:[1, 4]}, // a species' base damage, if it doesn't give one
        DEFAULT_SLOTS = 8,          // a species' slots, if it doesn't give them
        DEFAULT_HEIGHT = 1.7,       // how tall a species stands (meters), if it doesn't say
        // A species for a profile with none (only the fallback profile below)
        FALLBACK_SPECIES = {id:'', name:'', description:'', ...parseSpecies({}, '')},
        
        /*  The species a profile's "species" names (an id, or a list of them), or null if
            it names none, or any that isn't there. */
        speciesOf = v => {
            const ids = typeof v === 'string' ? [v] : Array.isArray(v) && v.length && v.every(s => typeof s === 'string') ? v : [],
                list = ids.map(s => pkg.species.get(s));
            return list.length && list.every(Boolean) ? list : null;
        },
        
        /*  A profile as the data has it, made usable ({species:[ids], stats:{its own},
            damage (or null: its species'), items, ...}), or null if it isn't (its species
            must be in pkg.species), saying why in at (a Problems: see Check.js). */
        parseProfile = (entry, id, at = check.problems(), species = speciesOf(entry.species)) => {
            const stats = entry.stats ?? {}, level = entry.level ?? 1, damage = entry.damage,
                items = parseItemList(entry.items),
                backgrounds = parsePicks(entry.backgrounds ?? DEFAULT_ENEMY_BACKGROUNDS),
                statsAt = at.at('stats');
            if (!species) {
                return at.at('species').bad('should be a species id, or a list of them, that there is', entry.species), null;
            }
            // (Each stat: one of them, and within every one of its species' ranges)
            let ok = isObj(stats) || statsAt.bad('should be {stat:n}', stats);
            for (const [s, v] of isObj(stats) ? Object.entries(stats) : []) {
                const outOf = STATS.includes(s) && isNatNum(v) ? species.find(sp => v < sp.ranges[s][0] || v > sp.ranges[s][1]) : null;
                if (!STATS.includes(s)) {
                    ok = statsAt.at(s).bad('isn\'t a stat (' + STATS.join(', ') + ')');
                } else if (!isNatNum(v)) {
                    ok = statsAt.at(s).bad('should be ' + nat.says, v);
                } else if (outOf) {
                    ok = statsAt.at(s).bad(`should be from ${outOf.ranges[s][0]} to ${outOf.ranges[s][1]} (${outOf.id}'s range)`, v);
                }
            }
            // (Each that's wrong, why: see Check.js)
            ok = at.all(entry, [
                ['level', isIntOfAtLeast(level, 1), 'should be a whole number, at least 1'],
                ['damage', damage === undefined || isDice(damage), 'should be ' + isDice.says],
                ['penetration', isAmounts], ['armor', isAmounts], ['resistance', isAmounts],
                ['immunities', isImmunities],
                ['hp', entry.hp === undefined || isIntOfAtLeast(entry.hp, 1), 'should be a whole number, at least 1'],
                ['xp', isNatNum(entry.xp ?? 0), 'should be ' + nat.says],
                ['items', !!items, 'should be ' + parseItemList.says],
                ['trained', isSkillIds], ['favored', isSkillIds],
                ['skills', entry.skills === undefined || (isObj(entry.skills) && Object.values(entry.skills).every(isNatNum)),
                    'should be {skill id:level (a whole number, at least 0)}'],
                ['backgrounds', !!backgrounds, 'should be a background block: [[count, a background id, a list of them, or "*"], ...]']
            ]) && ok;
            if (!ok) return null;
            return {species:species.map(sp => sp.id), backgrounds,
                stats:{...stats}, level, damage:damage ? structuredClone(damage) : null,
                penetration:structuredClone(entry.penetration ?? 0), armor:structuredClone(entry.armor ?? 0),
                resistance:structuredClone(entry.resistance ?? null), immunities:structuredClone(entry.immunities ?? null),
                hp:entry.hp, xp:entry.xp, items,
                trained:[...entry.trained ?? []], favored:[...entry.favored ?? []], skills:{...entry.skills}};
        },
        
        // What a profile is if the data doesn't say (or has no such one), and yours
        // (nothing of its own: all from its species)
        DEFAULT_ENEMTY = 'creeper',
        DEFAULT_ENEMY_BACKGROUNDS = [[1, 'denizen']],
        // A character's background block if the data has none: one picked
        DEFAULT_CHARACTER = {backgrounds:parsePicks([[1, '*']])},
        FALLBACK = parseProfile({}, '', undefined, [FALLBACK_SPECIES]),
        
        LOG_MAX = 200,         // combat log entries kept
        ROLL_ODDS = new Map(), // damageRoll rule|min|max -> each roll's odds, before armor (see damageOdds)
        ODDS_STEPS = 60,       // rolls tried each way in damageOdds (exact for ranges of 1 to 6, 10, 12... values)
        
        MIN_COST = 10,         // the least an action can cost (so there's an end to them)
        
        /*  What doing these costs: each the rule of its id (of the piece's level and stats:
            see Settings.js), and a method of the same name, its cost to piece p in action
            points (see apRule), at least MIN_COST (see costing). An action (a step, an
            attack, a jump: a move's cost is by it, see moveCost); a rally (see below);
            taking an item, dropping one, transferring one, and equipping or unequipping one
            (but for a kind with its own cost: see equipCostOf); filling a flask and pouring
            one out (see Liquids.js); soaking something up and wringing it out (see
            Absorbents.js); shovelling (see Digging.js); and repairing (see Repair.js). */
        ACTION_COSTS = ['actionCost', 'rallyCost', 'takeCost', 'dropCost', 'transferCost', 'equipCost', 'fillCost',
            'pourCost', 'soakCost', 'wringCost', 'shovelCost', 'repairCost'],
        LEVEL_UP_MS = 1400;    // how long the rings of a level up animation take to play
    
    pkg.species = new Subtypes('species', parseSpecies);
    pkg.backgrounds = new Subtypes('background', parseBackground);
    pkg.enemies = new Subtypes('enemy', parseProfile);
    
    /*  A "character" block as the data has it ({backgrounds}: see above), made usable, or
        null (with an error, saying where) if it isn't. */
    pkg.parseCharacter = (v, where) => {
        const backgrounds = isObj(v) && parsePicks(v.backgrounds ?? [[1, '*']]);
        if (!backgrounds) console.error(where, 'has a "character" that isn\'t one:', JSON.stringify(v));
        return backgrounds ? {backgrounds} : null;
    };
    pkg.character = DEFAULT_CHARACTER; // the data's (see Maps.loadIndex)
    
    /*  Warns of the backgrounds a background block (parsed) names that there are none of,
        saying whose block it is. */
    pkg.warnBackgrounds = (picks, whose) => {
        for (const id of picks.flatMap(p => p.ids ?? [])) {
            if (!pkg.backgrounds.get(id)) console.warn(whose, 'names background', id, 'which there is none of');
        }
    };
    
    pkg.Combat = new JS.Module('Combat', {
        /*  The stats a creature of the species with this id and the backgrounds with these
            ids starts from: the species' typical ones, with the backgrounds' statAdjs
            added, each kept in the species' range. */
        baselineStats: function(speciesId, backgroundIds) {
            const species = pkg.species.get(speciesId) ?? FALLBACK_SPECIES,
                adjs = backgroundIds.map(id => pkg.backgrounds.get(id)?.statAdj ?? {});
            return Object.fromEntries(STATS.map(s => {
                const [min, max] = species.ranges[s],
                    adj = adjs.reduce((n, a) => n + (a[s] ?? 0), 0);
                return [s, Math.min(max, Math.max(min, species.typical[s] + adj))];
            }));
        },
        
        /*  How many stacks piece p can carry, by its kind (the carryCapacity rule's slots:
            see Items.inventoryLimits): its species' slots, with its backgrounds' slotAdj
            added (not below 0). */
        slotsOf: function(p) {
            const species = pkg.species.get(p.species) ?? FALLBACK_SPECIES,
                adj = (p.backgrounds ?? []).reduce((n, b) => n + (pkg.backgrounds.get(b.id)?.slotAdj ?? 0), 0);
            return Math.max(0, species.slots + adj);
        },
        
        /*  Whether the species and background with these ids fit: each is there, and
            allows the other (if it says which it allows). */
        backgroundFits: function(speciesId, backgroundId) {
            const s = pkg.species.get(speciesId),
                b = pkg.backgrounds.get(backgroundId);
            return !!s && !!b && (!s.backgrounds || s.backgrounds.includes(b.id)) && (!b.species || b.species.includes(s.id));
        },
        
        // ---- Backgrounds ----
        /*  What a background block (picks, parsed: see parsePicks) comes to for a creature
            of the species with this id, in its order: {fixed:id, count} for a given one,
            or {count, choices:[ids]} for a pick ("*" being every background that fits the
            species, and is playable if playable, that the block doesn't name). */
        backgroundSlots: function(picks, speciesId, playable) {
            const named = new Set(picks.flatMap(p => p.ids ?? [])),
                any = pkg.backgrounds.list()
                    .filter(b => !named.has(b.id) && (!playable || b.playable) && this.backgroundFits(speciesId, b.id))
                    .map(b => b.id);
            return picks.map(({count, ids, fixed}) => fixed ? {fixed:ids[0], count} :
                {count, choices:(ids ?? any).filter(id => pkg.backgrounds.get(id))});
        },
        
        /*  The backgrounds slots (from backgroundSlots) come to, [{id, picked}], in their
            order: a given one (if its count isn't 0, and there is one), and for a pick of
            count n, n of its choices (as many as it has, each once): picked's next ones
            (the ids picked, in order), or where one isn't a choice left, or there are no
            more, one at random with rng, else the first left. */
        fillSlots: function(slots, picked = [], rng = null) {
            const out = [], next = [...picked];
            for (const s of slots) {
                if (s.fixed) {
                    if (s.count > 0 && pkg.backgrounds.get(s.fixed)) out.push({id:s.fixed, picked:false});
                    continue;
                }
                const left = [...s.choices];
                for (let n = Math.min(s.count, left.length); n > 0; n--) {
                    let id = next.shift();
                    if (!left.includes(id)) id = rng ? left[Math.floor(rng() * left.length)] : left[0];
                    left.splice(left.indexOf(id), 1);
                    out.push({id, picked:true});
                }
            }
            return out;
        },
        
        /*  The background block characters have in the map whose file says def (the one
            in play's, if not given: see GameMap.js): its own "character", or the data's. */
        characterBlock: function(def = this.gameMap?.def) {return def?.character ?? pkg.character;},
        
        /*  The background slots of a character of the species with this id, in block
            (characterBlock, if not given): see backgroundSlots. */
        characterSlots: function(speciesId, block = this.characterBlock()) {
            return this.backgroundSlots(block.backgrounds, speciesId, true);
        },
        
        /*  The backgrounds ([{id, picked}]) character ch has, in block (characterBlock, if
            not given): what its block gives, with ch.backgrounds (the ids picked) in its
            picks. */
        characterBackgrounds: function(ch, block = this.characterBlock()) {
            const picked = Array.isArray(ch.backgrounds) ? ch.backgrounds : [];
            return this.fillSlots(this.characterSlots(ch.species, block), picked);
        },
        
        /*  The ids of piece p's backgrounds, in order. */
        backgroundIds: function(p) {return (p.backgrounds ?? []).map(b => b.id);},
        
        // ---- Character creation ----
        // Your core is created at the start of a game (see Game.reset, and the character
        // sheet): a name (1 to NAME_MAX letters, not all space), a description (up to
        // DESCRIPTION_MAX), a playable species, a pick for each of its block's picks (see
        // characterBlock), and its stats: from its baseline (its species' typical ones
        // with all its backgrounds' adjustments: see baselineStats), each at most
        // creationNegAdj below and
        // creationPosAdj above (and in its species' range), and creationPoints more in all
        // (lowering one gives a point to raise another).
        
        /*  What's wrong with character ch ({name, description, species, backgrounds (the
            ids picked), stats, train, favor}) in block (characterBlock, if not given): ''
            if nothing, else 'name', 'description', 'species', 'background', 'stats' or
            'skills' (the skill it trains and the one it favors must be ones it can: see
            creationSkills; none, if it can't). */
        characterProblem: function(ch, block = this.characterBlock()) {
            const species = pkg.species.get(ch?.species),
                full = species ? this.characterBackgrounds(ch, block) : [],
                ids = full.map(b => b.id),
                picked = full.filter(b => b.picked).map(b => b.id);
            let retval = '';
            if (typeof ch?.name !== 'string' || !ch.name.trim() || ch.name.length > NAME_MAX) {
                retval = 'name';
            } else if (typeof ch.description !== 'string' || ch.description.length > DESCRIPTION_MAX) {
                retval = 'description';
            } else if (!species?.playable) {
                retval = 'species';
            } else if (!Array.isArray(ch.backgrounds) || ch.backgrounds.length !== picked.length ||
                picked.some((id, i) => ch.backgrounds[i] !== id)) {
                retval = 'background';
            } else if (!(ch.stats && STATS.every(s => {
                const [min, max] = this.creationRange(species.id, ids, s);
                return isIntBetween(ch.stats[s], min, max);
            }) && STATS.reduce((n, s) => n + ch.stats[s] - this.baselineStats(species.id, ids)[s], 0) ===
                this.creationPoints())) {
                retval = 'stats';
            } else {
                const can = this.creationSkills(ids, ch.train);
                if (!pickFits(can.train, ch.train) || !pickFits(can.favor, ch.favor)) retval = 'skills';
            }
            return retval;
        },
        
        /*  The skills a character with the backgrounds with these ids can pick in creation
            (see Skills.js), ids in the data's order: {train, favor}. It trains one it isn't
            (not npcOnly, nor innate), then favors one it's trained in, that one (train) or
            one its backgrounds train, that they don't favor. */
        creationSkills: function(backgroundIds, train = null) {
            const {trained, favored} = this.backgroundSkills(backgroundIds),
                pickable = pkg.skills.list().filter(s => !s.npcOnly && !s.innate),
                can = pickable.filter(s => !trained.has(s.id)).map(s => s.id),
                trains = id => trained.has(id) || (id === train && can.includes(train));
            return {train:can, favor:pickable.filter(s => trains(s.id) && !favored.has(s.id)).map(s => s.id)};
        },
        
        /*  The stat points to spend creating a character. */
        creationPoints: function() {return Math.max(0, Math.round(this.gameMap.rules.creationPoints)) || 0;},
        
        /*  The range a created character of the species and backgrounds with these ids
            can have stat in: [min, max], its baseline value less creationNegAdj to it plus
            creationPosAdj, within the species' range. */
        creationRange: function(speciesId, backgroundIds, stat) {
            const species = pkg.species.get(speciesId) ?? FALLBACK_SPECIES,
                base = this.baselineStats(speciesId, backgroundIds)[stat],
                [min, max] = species.ranges[stat];
            const {creationNegAdj, creationPosAdj} = this.gameMap.rules;
            return [Math.max(min, base - creationNegAdj), Math.min(max, base + creationPosAdj)];
        },
        
        /*  Makes piece p (yours) character ch (see characterProblem) in block
            (characterBlock, if not given): its species, backgrounds, the skill it trains and
            the one it favors, stats, name and description, at full HP, carrying what its
            backgrounds give it, with what it can equipped. */
        makeCharacter: function(p, ch, block = this.characterBlock()) {
            this.giveProfile(p, undefined, ch.species, this.characterBackgrounds(ch, block));
            if (ch.train) this.trainSkill(p, ch.train);
            if (ch.favor) this.favorSkill(p, ch.favor);
            this.noteFavorBase(p);
            this.giveBackgroundItems(p);
            p.stats = {...ch.stats};
            p.name = ch.name.trim();
            p.description = ch.description;
            this.giveVitals(p);
            this.giveNeeds(p);
        },
        
        /*  Piece p gets what its backgrounds give it (see items), each in turn, equipping
            what it can of each before the next (as your character does, and enemies, after
            their own: see giveProfile). */
        giveBackgroundItems: function(p) {
            // (What wears starts worn: an enemy's more than yours, see Durability.js)
            const worn = p.owner === 'player' ? WORN.background : WORN.enemy;
            for (const id of this.backgroundIds(p)) {
                this.rollItems(p, pkg.backgrounds.get(id)?.items ?? [], this.rngFor('items', p.id, 'background', id), worn);
                this.equipAll(p);
            }
        },
        
        /*  A piece of yours as character ch would be in block (characterBlock, if not
            given), not on the board: for the character sheet to show. */
        characterPiece: function(ch, block = this.characterBlock()) {
            const p = {
                type:'core', owner:'player', x:0, y:0, parentId:null, rank:this.gameMap.rules.rankBase, trail:[]
            };
            this.makeCharacter(p, {name:'', description:'', ...ch}, block);
            return p;
        },
        
        /*  Gives piece p its species, backgrounds and profile, at full HP, with no status
            effects; an enemy carrying what its profile and then its backgrounds give it
            (and nothing else), with what it can equipped, and one of yours nothing (your
            character gets what its backgrounds give it: see makeCharacter), with its
            needs (see Needs.js). An enemy's profile is its table's for id (its enemyId's;
            "creeper" if none), and its species speciesId if that's one of the profile's
            (else its first). Yours are the species speciesId if there is one (else the
            first playable one). Its backgrounds are backgrounds ([{id, picked}]), if
            given; else an enemy's are its profile's block's, picked at random, and yours
            the character block's, each pick its first choice. */
        giveProfile: function(p, id, speciesId, backgrounds) {
            const enemy = p.owner === 'enemy',
                profile = enemy ? pkg.enemies.get(id ?? DEFAULT_ENEMTY) ?? FALLBACK : FALLBACK,
                species = (enemy ? pkg.species.get(profile.species.includes(speciesId) ? speciesId : profile.species[0]) :
                    pkg.species.get(speciesId) ?? pkg.species.list().find(s => s.playable)) ?? FALLBACK_SPECIES;
            delete p.vitals; // (what its needs would do to its stats isn't its profile's)
            delete p.background;
            p.species = species.id;
            backgrounds ??= enemy ?
                this.fillSlots(this.backgroundSlots(profile.backgrounds, species.id, false), [], this.rngFor('background', p.id)) :
                this.characterBackgrounds({species:species.id});
            p.backgrounds = backgrounds.map(b => ({id:b.id, picked:b.picked}));
            p.stats = {...this.baselineStats(species.id, this.backgroundIds(p)), ...profile.stats};
            p.level = profile.level;
            p.xp = 0;
            delete p.xpPaid;
            p.statPoints = {available:0, spent:0};
            p.skillPoints = {available:0, spent:0};
            // (Its own: its species' resistance and immunities go with them, see Combat.resistanceFor)
            p.damage = structuredClone(profile.damage ?? species.damage);
            p.penetration = structuredClone(profile.penetration);
            p.armor = structuredClone(profile.armor);
            p.resistance = structuredClone(profile.resistance);
            p.immunities = structuredClone(profile.immunities);
            p.fixedHp = profile.hp;
            p.xpValue = profile.xp != null ? profile.xp * XP_UNIT : this.xpRule('xpValue', p);
            // (An enemy's are what a character of its level would have: see Skills.js)
            this.giveSkills(p, profile);
            if (enemy) this.levelSkills(p);
            this.giveVitals(p);
            p.ap = 0;
            p.effects = [];
            p.inventory = {items:[]};
            this.giveBody(p); // (its blood: see Liquids.js)
            if (enemy) {
                this.rollItems(p, profile.items, this.rngFor('items', p.id), WORN.enemy);
                this.equipAll(p);
                this.giveBackgroundItems(p);
                this.noteMissiles(p); // (see Attacks.js)
            } else {
                this.giveNeeds(p);
            }
        },
        
        // ---- Action points ----
        // A rule's formula (of a piece's level and stats) for piece p, in hundredths of a
        // point, rounded, and not below 0.
        apRule: function(rule, p) {
            const ap = this.rule(rule, this.statVars(p));
            return Math.max(0, Math.round(AP_UNIT * ap)) || 0;
        },
        
        /*  The most action points piece p can have (its pool: at least a point, so it can
            act), and what it gets back a turn. */
        apMax: function(p) {return Math.max(AP_UNIT, this.actionCost(p), this.apRule('apPool', p));},
        // (What its needs add to its recovery too: see Needs.js.)
        // (And what it carries: more for little, less for a lot: see
        // Items.encumbranceAPRecoveryFactor.)
        apRecovery: function(p) {
            const base = this.apRule('apRecovery', p) + Math.round(AP_UNIT * this.needsEffect(p, 'APRecovery'));
            return Math.max(0, Math.round(base * this.encumbranceAPRecoveryFactor(p)));
        },
        
        // (What each of ACTION_COSTS costs piece p: see above)
        ...Object.fromEntries(ACTION_COSTS.map(id => [id, function(p) {return this.costing(this.apRule(id, p));}])),
        
        /*  What an action costing cost (hundredths) costs, rounded: at least MIN_COST.
            Every action point cost is (a move's, by its action's). */
        costing: function(cost) {return Math.max(MIN_COST, Math.round(cost));},
        
        /*  What piece p spends on move m (from legalMoves or resolveStep): an action for an
            attack; for a step, an action times the dearest step of the pieces it moves (see
            Terrain.stepCost: onto dear going, and climbing; a group goes at its slowest), but
            never more than its pool, so dear going and climbs are slow but never a wall.
            posOf(id): where each piece steps from, [x, y] (where it is, if not given: the
            enemies' planning gives where it would be). */
        moveCost: function(p, m, posOf = id => {
            const q = this.pieces.get(id);
            return [q.x, q.y];
        }) {
            const action = this.actionCost(p);
            if (m.attack || !m.moves?.length) return action;
            // (Each by its own height, for wading: see Liquids.wadeFactor)
            const mult = Math.max(...m.moves.map(([id, x, y]) => this.stepCost(...posOf(id), x, y,
                this.heightOf(this.pieces.get(id)))));
            return Math.max(MIN_COST, Math.min(this.apMax(p), Math.round(action * mult)));
        },
        
        /*  Whether piece p has the points for an action costing cost (an action's if not
            given), and the game's on. */
        // (Sleeping, it can't do anything: see Needs.js, Sleep. Nodding off, it can, and
        // that wakes it.)
        canAfford: function(p, cost) {
            return !this.over && !!p && p.ap >= (cost ?? this.actionCost(p)) && !this.isSleeping(p);
        },
        
        /*  Whether piece p is yours and can act now: the game's on, it isn't asleep, and it
            has the points for an action, or for what cost costs it (the id of one of
            ACTION_COSTS: 'rallyCost'...). What a piece of yours can do is checked with this
            (the can* and *Targets methods), or by naming why not, 'over', 'player' or 'ap'
            (the *Problem methods). See Game.doAction. */
        canAct: function(p, cost = 'actionCost') {
            return p?.owner === 'player' && this.canAfford(p, this[cost](p));
        },
        
        /*  Piece p spends cost action points (an action's if not given), and its needs go
            down for them (see Needs.needsSpend). */
        spend: function(p, cost) {
            cost ??= this.actionCost(p);
            p.ap = Math.max(0, p.ap - cost);
            this.breakRest(p); // (any action ends a rest: see Needs.js)
            if (this.hasNeeds(p)) this.needsSpend(p, cost);
        },
        
        /*  Piece p gets ap more action points, up to its pool (but never loses any). */
        giveAp: function(p, ap) {p.ap = Math.max(p.ap, Math.min(this.apMax(p), p.ap + ap));},
        
        /*  The end of a turn: every piece but an exhausted one gets back its recovery, up
            to its pool. */
        recoverAp: function() {
            for (const p of this.mapPieces()) {
                if (!this.effectOn(p, EFFECT_EXHAUSTED)) this.giveAp(p, this.apRecovery(p));
            }
        },
        
        // ---- Rally ----
        // A piece of yours that's hurt can rally, for the rallyCost rule's action points
        // (at least MIN_COST): it's rallying (see Effects.js) for the rallyTurns rule's
        // turns (at least 1), and gets back the rallyAmount rule's HP at the end of each
        // (housekeeping, before the countdown), up to its max. It has rallied for the
        // rallyRefresh rule's turns (counting from then), and can't rally again until both
        // are over. (What it costs: rallyCost, see ACTION_COSTS.)
        
        // ---- Items ----
        // (What taking an item, dropping one, transferring one and equipping one cost a
        // piece: takeCost, dropCost, transferCost and equipCost, see ACTION_COSTS.)
        // What equipping (or unequipping) item it costs piece p: its kind's equip cost, if
        // it has one (at least MIN_COST), else the equipCost rule's.
        equipCostOf: function(p, it) {
            const cost = this.itemKind(it).equip?.cost;
            return cost == null ? this.equipCost(p) : this.costing(cost * AP_UNIT);
        },
        // What eating or drinking item it costs piece p: its kind's consumeCost, if it has
        // one (at least MIN_COST), else the consumeCost rule's. (What filling a flask costs,
        // and pouring one out: fillCost and pourCost, see ACTION_COSTS.)
        consumeCostOf: function(p, it) {
            const cost = this.itemKind(it).consumeCost;
            return this.costing(cost == null ? this.apRule('consumeCost', p) : cost * AP_UNIT);
        },
        rallyRefresh: function(p) {return Math.max(0, this.statRule('rallyRefresh', p));},
        canRally: function(p) {
            return this.canAct(p, 'rallyCost') && this.isHurt(p) && !this.effectOn(p, EFFECT_RALLYING) &&
                !this.effectOn(p, EFFECT_RALLIED) && !p.rallied;
        },
        playerRally: function(p) {
            // (It spends first, then it rallies)
            return this.doAction(p, this.canRally(p), false, () => {
                this.spend(p, this.rallyCost(p));
                // (Rallied, its cooldown, once it's over: see Needs.startCooldowns)
                this.addEffect(p, EFFECT_RALLYING, Math.max(1, this.statRule('rallyTurns', p)));
                p.rallied = true;
            });
        },
        
        /*  Housekeeping: every rallying piece gets back its rallyAmount in HP, up to its max. */
        rallyHeal: function() {
            for (const p of this.mapPieces()) {
                if (this.effectOn(p, EFFECT_RALLYING)) {
                    const n = this.heal(p, Math.max(0, this.statRule('rallyAmount', p)));
                    if (n > 0) this.fx(p.x, p.y, `+${n} HP`, '--heal', {});
                }
            }
        },
        
        /*  Enemies coming into your sight for the first time (piece.noticed): each gets its
            initiative's points, and if any did, your pieces get theirs, once a turn
            (GameMap.initiativeTurn). */
        noticeEnemies: function() {
            const sight = this.cellsInSight(),
                seen = this.piecesOf('enemy').filter(e => !e.noticed && (!sight || sight.has(this.key(e.x, e.y))));
            for (const e of seen) {
                e.noticed = true;
                this.giveAp(e, this.apRule('apInitiative', e));
            }
            if (seen.length && this.gameMap.initiativeTurn !== this.turn) {
                this.gameMap.initiativeTurn = this.turn;
                for (const p of this.piecesOf('player')) {
                    this.giveAp(p, this.apRule('apInitiative', p));
                }
            }
        },
        
        // A rule's formula (of a piece's level and stats) for piece p, rounded down.
        statRule: function(rule, p) {
            return Math.floor(this.rule(rule, this.statVars(p))) || 0;
        },
        
        /*  How likely (in %) attacker a's attack on piece d is to hit. With at ({a, d: [x, y],
            where each would be; flank, what d's flanking would add: see flanking}), as it
            would be there (for the enemies' planning: see SquadAI.js; and accuracy and defense,
            a's and d's own, if they're known already; and attack, a's reach, throw or shot:
            see Attacks.js, accuracyOf). */
        hitChance: function(a, d, at = null) {
            // (Each with what the surface it's on adds: see Terrain.surfaceAt; a's accuracy
            // with what standing higher adds, see highGroundAdj, and what being crowded with
            // a reach weapon takes, see Attacks.reachCrowdingAdj; and d's defense with what
            // being flanked takes: see flanking.)
            const [ax, ay] = at?.a ?? [a.x, a.y],
                [dx, dy] = at?.d ?? [d.x, d.y],
                accuracy = at?.accuracy ?? this.accuracyOf(a, at?.attack),
                chance = Math.floor(this.rule('hitChance', {
                    accuracy:accuracy + (this.surfaceAt(ax, ay)?.offenseAdj ?? 0) + this.highGroundAdj(ax, ay, dx, dy) +
                        this.reachCrowdingAdj(a, ax, ay, at?.attack, accuracy),
                    defense:(at?.defense ?? this.defenseOf(d)) + (this.surfaceAt(dx, dy)?.defenseAdj ?? 0) +
                        (at?.flank ?? this.flanking(d).adj)
                })) || 0;
            return Math.min(this.gameMap.rules.hitMax, Math.max(this.gameMap.rules.hitMin, chance));
        },
        
        /*  What an attacker at (ax, ay) gains in accuracy against (dx, dy) by where it stands:
            the highGround rule's, of how many meters higher it stands (see
            Terrain.standingTop; lower, negative); nothing against a wall, which goes up to the
            ceiling. */
        highGroundAdj: function(ax, ay, dx, dy) {
            if (this.isWall(dx, dy)) return 0;
            const height = (this.standingTop(ax, ay) - this.standingTop(dx, dy)) / TERRAIN_STEPS_PER_METER;
            return this.rule('highGround', {height}) || 0;
        },
        
        /*  Flanking: piece d with two or more hostile pieces next to it is flanked, and
            loses defense for each of them (any hostile piece next to it, acting or not, that
            could reach it in melee for their heights: see Attacks.meleeReaches; its own
            side's next to it don't help): the flankAdjacent rule's (3) if they're all side
            by side, the flankSplit rule's (4) if two of them have a cell between them round
            it, and the flankOpposite rule's (5) if two are on opposite sides of it. So from
            2 x 3 = 6 to 6 x 5 = 30. Returns {count (how many are next to it), per (what each
            takes), adj (what's added to its defense: 0, or below)}. With where ({x, y,
            hostileAt(x, y)}), as it would be at (x, y), with hostile pieces where hostileAt
            says (for the enemies' planning: see SquadAI.js). */
        flanking: function(d, where = {}) {
            const dirs = pkg.hex.dirs,
                {x = d.x, y = d.y} = where,
                hostileAt = where.hostileAt ?? ((hx, hy) => {
                    const q = this.pieceAt(hx, hy);
                    return !!q && q.owner !== d.owner && this.meleeReaches(q, hx, hy, d, x, y);
                }),
                // (Next to it through a bridge too: see Terrain.step)
                at = this.neighbors(x, y).map(([hx, hy], i) => hostileAt(hx, hy) ? i : -1).filter(i => i >= 0),
                count = at.length;
            let gap = 0;
            for (const i of at) {
                for (const j of at) gap = Math.max(gap, Math.min(Math.abs(i - j), dirs.length - Math.abs(i - j)));
            }
            const {flankOpposite, flankSplit, flankAdjacent} = this.gameMap.rules,
                per = count < 2 ? 0 : gap >= 3 ? flankOpposite : gap === 2 ? flankSplit : flankAdjacent;
            return {count, per, adj:per ? -per * count : 0};
        },
        
        /*  The damage attacker a's hit does, before armor, by damage type (see Damage.js):
            [{type, min, max, raw:[min, max]}], in the dice's order: its weapon's (what it
            has equipped as its weapon: see Items.equipment), or if it has none (or one
            without damage), its own; or with attack (a throw or shot: see Attacks.js),
            what's thrown or shot. Its damage bonus (its rule's) goes on the first; none
            below 0. */
        damageParts: function(a, attack) {
            const [dice, rule] = this.attackDamage(a, attack),
                // (And what its weapon's condition adds: see Durability.js)
                bonus = this.attackRule(rule, a, attack) + (this.conditionOf(this.attackingWith(a, attack))?.damage ?? 0);
            return Object.entries(dice ?? {}).map(([type, raw], i) => ({
                type, raw, min:Math.max(0, raw[0] + (i ? 0 : bonus)), max:Math.max(0, raw[1] + (i ? 0 : bonus))
            }));
        },
        
        /*  The damage attacker a's hit does, before armor, all its types together (see
            damageParts): [min, max]. */
        damageRange: function(a, attack) {
            return this.damageParts(a, attack).reduce(([lo, hi], d) => [lo + d.min, hi + d.max], [0, 0]);
        },
        
        /*  What piece p has equipped as its weapon (its kind's equip: {damage,
            penetration, ...}), or for a broken one an improvised weapon's (see
            Durability.js: items.json5's brokenWeapon's damage, no penetration, reach or
            shots), or undefined. */
        weaponOf: function(p) {
            const it = this.equippedIn(p, 'weapon'), equip = it && this.itemKind(it).equip;
            if (!equip || !this.isBroken(it)) return equip;
            const {attacks:_attacks, ...rest} = equip;
            return {...rest, damage:pkg.durability.brokenWeapon()?.damage ?? {bludgeoning:[1, 1]}, penetration:0};
        },
        
        // ---- What stops damage (see Damage.js) ----
        /*  Piece p's armor against damage type type: its own (its profile's), what it has
            equipped (each its own: see Damage.valueOf), and, if that's more than 0, what its
            skills with what it wears add (see Skills.wornBonuses). Less than 0, it takes
            more. */
        armorFor: function(p, type) {
            // (Each times what its condition multiplies it by, rounded: see Durability.js)
            const {valueOf} = pkg.Damage,
                worn = Math.round(this.equipment(p).reduce((n, it) =>
                    n + valueOf(this.itemKind(it).equip?.armor, type) * (this.conditionOf(it)?.armor ?? 1), 0));
            return valueOf(p.armor, type) + worn + (worn > 0 ? this.wornBonus(p, 'armor') : 0);
        },
        
        /*  Piece p's armor, by damage type, for each it has any against: {type:n} (see
            armorFor). */
        armorOf: function(p) {
            return Object.fromEntries(pkg.Damage.typesIn().map(t => [t, this.armorFor(p, t)]).filter(([, n]) => n));
        },
        
        /*  Piece p's resistance to damage type type (damage reduction no penetration gets
            through: less than 0, it takes more): its species' and its own (its profile's). */
        resistanceFor: function(p, type) {
            return pkg.Damage.sumOf([pkg.species.get(p.species)?.resistance, p.resistance], type);
        },
        
        /*  The % chance piece p ignores damage of type type: its species' or its own (its
            profile's), the more, from 0 to 100. */
        immunityFor: function(p, type) {
            const {valueOf} = pkg.Damage;
            return clamp(Math.max(valueOf(pkg.species.get(p.species)?.immunities, type), valueOf(p.immunities, type)), 0, 100);
        },
        
        /*  Attacker a's penetration (with attack, if given: see Attacks.attackPenetration)
            against damage type type. */
        penetrationFor: function(a, attack, type) {
            const [own, bonus] = this.attackPenetration(a, attack);
            return pkg.Damage.valueOf(own, type) + bonus;
        },
        
        /*  Attacker a's penetration (with attack), for each type of its damage: {type:n}. */
        penetrationOf: function(a, attack) {
            return Object.fromEntries(this.damageParts(a, attack).map(d => [d.type, this.penetrationFor(a, attack, d.type)]));
        },
        
        /*  What attacker a's weapon, swung (no throw or shot), multiplies its penetration
            and damage by against what against says ({solid:true, material}, a wall's or a
            floor's, or {fixture:true}; or null: a piece), a digging tool's (see
            Items.parseItem, tool): {penetration, damage}, each 1 if it isn't one. */
        toolBonus: function(a, attack, against) {
            // (Not a broken one: see Durability.js)
            const weapon = against && a && (!attack || attack.kind === 'melee') ? this.equippedIn(a, 'weapon') : null,
                tool = weapon && !this.isBroken(weapon) ? this.itemKind(weapon).tool : null,
                parts = !tool ? [] : against.solid ? [tool.solids, against.material?.organic ? tool.organic : null] :
                    against.fixture ? [tool.fixtures] : [];
            return parts.filter(Boolean).reduce((b, m) => ({penetration:b.penetration * m.penetration, damage:b.damage * m.damage}),
                {penetration:1, damage:1});
        },
        
        /*  What stops attacker a's damage (with attack) on d: a piece, or a number (a wall's
            or a fixture's DR, against every type alike): type => {armor (after a's
            penetration: not below 0, unless it was), resistance, immunity} (see above). With
            against (what d is, a number: see toolBonus), a's digging tool's penetration
            against it (rounded down), and what it multiplies its damage by (the guard's
            scale: see rangeThrough, hitDamage). */
        guardOf: function(d, a = null, attack = null, against = null) {
            const bonus = this.toolBonus(a, attack, against),
                through = (armor, type) => armor > 0 && a ?
                    Math.max(0, armor - Math.floor(this.penetrationFor(a, attack, type) * bonus.penetration)) : armor;
            if (typeof d === 'number') {
                const guard = type => ({armor:through(d, type), resistance:0, immunity:0});
                guard.scale = bonus.damage;
                return guard;
            }
            return type => ({
                armor:through(this.armorFor(d, type), type), resistance:this.resistanceFor(d, type),
                immunity:this.immunityFor(d, type)
            });
        },
        
        /** @private Attacker a's damage parts (with attack: see damageParts), each times
            guard's scale (a digging tool's, against what it's for: see guardOf), rounded. */
        _scaledParts: function(a, attack, guard) {
            const s = guard.scale ?? 1, parts = this.damageParts(a, attack);
            return s === 1 ? parts : parts.map(d => ({
                ...d, min:Math.round(d.min * s), max:Math.round(d.max * s),
                raw:[Math.round(d.raw[0] * s), Math.round(d.raw[1] * s)]
            }));
        },
        
        /*  The damage attacker a's hit (with attack) does through guard (see guardOf), all
            its types together, a type it's sure to ignore doing nothing: [min, max]. */
        rangeThrough: function(a, attack, guard) {
            return this._scaledParts(a, attack, guard).reduce(([lo, hi], d) => {
                const g = guard(d.type), stop = g.armor + g.resistance;
                return g.immunity >= 100 ? [lo, hi] : [lo + Math.max(0, d.min - stop), hi + Math.max(0, d.max - stop)];
            }, [0, 0]);
        },
        
        /*  The damage attacker a's hits (with attack) can be expected to do through guard,
            each value of each type's damage alike. */
        meanThrough: function(a, attack, guard) {
            return this._scaledParts(a, attack, guard).reduce((n, d) => {
                const g = guard(d.type), stop = g.armor + g.resistance;
                let sum = 0;
                for (let v = d.min; v <= d.max; v++) sum += Math.max(0, v - stop);
                return n + (d.max >= d.min ? sum / (d.max - d.min + 1) * (1 - g.immunity / 100) : 0);
            }, 0);
        },
        
        /*  The damage attacker a's hit (with attack, if given) does to piece d, after what
            stops it: [min, max]. */
        damageAgainst: function(a, d, attack) {return this.rangeThrough(a, attack, this.guardOf(d, a, attack));},
        
        /*  A roll of min to max (the damageRoll rule's, of two rolls: as damage is rolled),
            a whole number, not below 0. */
        rollRange: function(min, max) {
            return rolled(this.gameMap.rules, min, max, this.combatRoll(), this.combatRoll());
        },
        
        /*  What a hit by attacker a (with attack) does through guard (see guardOf), critical
            if crit, each type of its damage apart (see damageParts): first, if its target
            has an immunity to the type, a d100 roll, at or under it, and it does nothing of
            that type. A hit's rolled, less armor and resistance. A critical hit's in two
            parts: its range rolled without its damage bonus (the first at least 1), a
            critical part that armor doesn't stop (resistance still does); then the most it
            does (with the bonus, for the first), less armor and resistance. None below 0.
            Returns {parts:[{type, crit, dmg, immune}], crit and dmg (theirs together),
            total, rolled (what came to armor that had any: for armor skills, see Skills.
            defended), stopped (what armor took of it)}. */
        hitDamage: function(a, attack, crit, guard) {
            const out = {parts:[], crit:0, dmg:0, total:0, rolled:0, stopped:0};
            this._scaledParts(a, attack, guard).forEach((d, i) => {
                const g = guard(d.type),
                    immune = g.immunity > 0 && rollD100(() => this.combatRoll()) <= g.immunity;
                let c = 0, rest = 0;
                if (!immune) {
                    if (crit) {
                        c = Math.max(0, Math.max(i ? 0 : 1, this.rollRange(...d.raw)) - g.resistance);
                        rest = d.max;
                    } else {
                        rest = this.rollRange(d.min, d.max);
                    }
                }
                const dmg = immune ? 0 : Math.max(0, rest - g.armor - g.resistance);
                if (!immune && g.armor > 0 && rest > 0) {
                    out.rolled += rest;
                    out.stopped += Math.min(rest, g.armor);
                }
                out.parts.push({type:d.type, crit:c, dmg, immune});
                out.crit += c;
                out.dmg += dmg;
            });
            out.total = out.crit + out.dmg;
            return out;
        },
        
        /*  Piece p's luck, for criticals and fumbles: its Luck's value (see Skills.js); a
            wall's or a fixture's (anything with no species), 0. */
        luckOf: function(p) {return p?.species !== undefined ? this.skillValue(p, SKILL_LUCK) : 0;},
        
        /*  How likely attacker a's attack on d (a piece, or null for a wall or a fixture)
            is to be a critical hit and to be a fumble, given how likely it is to hit
            (chance, in %): {crit, fumble}, in %, the critChance and fumbleChance rules',
            of chance and their luck (a's less d's, from -100 to 100: see luckOf), no more
            than the hit chance and the miss chance. */
        critOdds: function(a, d, chance) {
            const vars = {chance, luck:clamp(this.luckOf(a) - this.luckOf(d), -100, 100)};
            return {
                crit:clamp(this.rule('critChance', vars) || 0, 0, chance),
                fumble:clamp(this.rule('fumbleChance', vars) || 0, 0, 100 - chance)
            };
        },
        
        /*  What an attack's d100 roll comes to, against its hit chance (chance, in %) and
            its odds (see critOdds): OUTCOME_CRIT (no more than odds.crit), OUTCOME_HIT (no
            more than chance), OUTCOME_FUMBLE (in the top odds.fumble) or OUTCOME_MISS. */
        outcomeOf: function(roll, chance, odds) {
            return roll <= odds.crit ? OUTCOME_CRIT : roll <= chance ? OUTCOME_HIT :
                roll > 100 - odds.fumble ? OUTCOME_FUMBLE : OUTCOME_MISS;
        },
        
        /*  Attacker a fumbles its attack (with attack, if given: see Attacks.attackOption):
            one of these, picked by the rules' weights (fumbleOffBalance, fumbleDrop,
            fumbleBreak, fumbleWear) from those that can happen: it's off balance
            (EFFECT_OFF_BALANCE, till its next turn: through the enemies' turn for one of
            yours, through yours for an enemy); a melee attacker with a weapon drops it, onto
            its own cell; what's thrown or shot breaks; a melee attacker's weapon that wears,
            and isn't broken, wears badly (see Durability.wear). Logged, and shown. Returns whether what's thrown or shot
            broke (see Attacks.spendMissile). */
        fumble: function(a, attack) {
            const rules = this.gameMap.rules,
                melee = !attack || attack.kind === 'melee',
                weapon = melee ? this.equippedIn(a, 'weapon') : null,
                options = [
                    [FUMBLE_OFF_BALANCE, rules.fumbleOffBalance], [FUMBLE_DROP, weapon ? rules.fumbleDrop : 0],
                    [FUMBLE_BREAK, melee ? 0 : rules.fumbleBreak],
                    [FUMBLE_WEAR, weapon && this.durabilityOf(weapon) > 0 ? rules.fumbleWear : 0]
                ].filter(([, w]) => w > 0),
                total = options.reduce((n, [, w]) => n + w, 0);
            let r = this.combatRoll() * total,
                what = FUMBLE_OFF_BALANCE;
            for (const [id, w] of options) {
                if (r < w) {
                    what = id;
                    break;
                }
                r -= w;
            }
            if (what === FUMBLE_OFF_BALANCE) {
                this.addEffect(a, EFFECT_OFF_BALANCE, a.owner === 'player' ? 1 : 2);
            } else if (what === FUMBLE_DROP) {
                const it = this.takeOut(a, weapon, weapon.count ?? 1);
                this.unequip(it);
                this.addItem(this.groundAt(a.x, a.y, true), it, true);
            } else if (what === FUMBLE_WEAR) {
                this.wear(a, weapon, {fumble:true});
            }
            this.logCombat({kind:OUTCOME_FUMBLE, a:this.whoOf(a), what, item:weapon ? this.itemLabel(weapon) : null});
            this.fx(a.x, a.y, i18n('fx-fumble'), '--miss', {follow:a.id});
            return what === FUMBLE_BREAK;
        },
        
        /*  How likely each amount of damage is when attacker a hits piece d (with attack,
            if given: see Attacks.js), after what stops it: an array, [k] the chance (0 to
            1) that a hit does k. Worked out from the damageRoll rule over an even grid of
            ODDS_STEPS by ODDS_STEPS rolls for each type of its damage (see hitDamage), so
            it's exact for one roll over a range whose size divides ODDS_STEPS, and close
            otherwise. With critShare (0 to 1), that share of the hits are critical hits. */
        damageOdds: function(a, d, attack, critShare = 0) {
            const rules = this.gameMap.rules,
                guard = this.guardOf(d, a, attack),
                // (How likely each roll of min to max is, worked out once)
                rollOdds = (min, max) => {
                    const memo = rules.damageRoll + '|' + min + '|' + max;
                    let raw = ROLL_ODDS.get(memo);
                    if (!raw) {
                        const each = 1 / (ODDS_STEPS * ODDS_STEPS);
                        raw = [];
                        for (let i = 0; i < ODDS_STEPS; i++) {
                            for (let j = 0; j < ODDS_STEPS; j++) {
                                const k = rolled(rules, min, max, (i + 0.5) / ODDS_STEPS, (j + 0.5) / ODDS_STEPS);
                                raw[k] = (raw[k] ?? 0) + each;
                            }
                        }
                        ROLL_ODDS.set(memo, raw);
                    }
                    return raw;
                },
                // (Odds of each amount, from the odds of each roll: k => what it does, and immune
                // that share of the time)
                mapOdds = (raw, does, immune) => {
                    const out = [];
                    out[0] = immune;
                    raw.forEach((v, k) => {
                        const at = does(k);
                        out[at] = (out[at] ?? 0) + (v ?? 0) * (1 - immune);
                    });
                    return Array.from(out, v => v ?? 0);
                },
                // (Two types' odds together)
                convolve = (x, y) => {
                    const out = [];
                    x.forEach((u, i) => y.forEach((v, j) => {out[i + j] = (out[i + j] ?? 0) + u * v;}));
                    return out;
                },
                parts = this.damageParts(a, attack),
                hit = parts.reduce((odds, part) => {
                    const g = guard(part.type);
                    return convolve(odds, mapOdds(rollOdds(part.min, part.max),
                        k => Math.max(0, k - g.armor - g.resistance), g.immunity / 100));
                }, [1]),
                critical = critShare > 0 ? parts.reduce((odds, part, i) => {
                    const g = guard(part.type),
                        rest = Math.max(0, part.max - g.armor - g.resistance);
                    return convolve(odds, mapOdds(rollOdds(...part.raw),
                        k => Math.max(0, Math.max(i ? 0 : 1, k) - g.resistance) + rest, g.immunity / 100));
                }, [1]) : [],
                out = [];
            hit.forEach((v, k) => {out[k] = (out[k] ?? 0) + v * (1 - critShare);});
            critical.forEach((v, k) => {out[k] = (out[k] ?? 0) + v * critShare;});
            return Array.from(out, v => v ?? 0);
        },
        
        // ---- The combat log ----
        /*  Who piece p is, for the log: {owner, core (whether it's your core), enemyId}. */
        whoOf: function(p) {
            const who = {owner:p.owner, core:p.id === this.playerCoreId};
            if (p.name) who.name = p.name;
            if (p.enemyId) who.enemyId = p.enemyId;
            return who;
        },
        
        /*  Adds entry ({kind, ...}) to the combat log, for this turn. */
        logCombat: function(entry) {
            const log = this.combatLog;
            log.push({turn:this.turn, ...entry});
            if (log.length > LOG_MAX) log.splice(0, log.length - LOG_MAX);
        },
        
        /*  The next roll for combat, from 0 up to (not including) 1, in turn from the seed
            (combatRolls, saved with the game). */
        combatRoll: function() {
            return this.rngFor('combat', this.combatRolls++)();
        },
        
        /*  Attacker a attacks piece d: a hit roll, then damage, less its armor (see above).
            With attack (see Attacks.attackOption), as that: reach, a throw or a shot (what's
            thrown or shot lands by d, hit or miss: see Attacks.spendMissile). Returns the
            pieces destroyed (see damage), or [] if none. */
        strike: function(a, d, attack) {
            // (What a throw or a shot does shows once it lands: see Animation.flight)
            return this.flight(a, attack, d.x, d.y, () => {
                let lost = [], broken = false;
                const roll = rollD100(() => this.combatRoll()),
                    chance = this.hitChance(a, d, attack ? {attack} : null),
                    // (A critical hit, or a fumble: see critOdds, outcomeOf)
                    outcome = this.outcomeOf(roll, chance, this.critOdds(a, d, chance)),
                    crit = outcome === OUTCOME_CRIT,
                    entry = {a:this.whoOf(a), d:this.whoOf(d), roll, chance, ...crit ? {crit} : {}},
                    {x, y} = d;
                // (What a stops and what it does earns xp: see Skills.js)
                if (outcome === OUTCOME_MISS || outcome === OUTCOME_FUMBLE) {
                    this.logCombat({kind:'miss', ...entry});
                    this.fx(d.x, d.y, 'miss', '--miss', {bump:{from:a}});
                    this.defended(d, a, [[SKILL_DODGE, 1]], 1);
                    if (outcome === OUTCOME_FUMBLE) broken = this.fumble(a, attack);
                } else {
                    if (crit) this.fx(d.x, d.y, i18n('fx-crit'), '--dmg', {});
                    // (A critical hit's critical part gets through armor: see hitDamage)
                    const hit = this.hitDamage(a, attack, crit, this.guardOf(d, a, attack));
                    if (hit.rolled > 0) {
                        this.defended(d, a, this.armorSkills(d, hit.parts[0]?.type), hit.stopped / hit.rolled);
                    }
                    // (What hit wears, and what stopped some of it: see Durability.js)
                    this.wearWeapon(a, attack);
                    if (hit.stopped > 0) this.wearArmor(d, hit.parts[0]?.type);
                    if (hit.parts.some(h => h.immune)) this.fx(d.x, d.y, i18n('fx-immune'), '--miss', {});
                    if (hit.total > 0) {
                        this.logCombat({kind:'hit', ...entry, dmg:hit.total});
                        lost = this.damage(d, hit.parts, a, this.attackSkill(a, attack));
                    } else {
                        this.logCombat({kind:'soak', ...entry});
                        this.fx(d.x, d.y, '0', '--miss', {bump:{from:a}});
                    }
                }
                if (attack && attack.kind !== 'melee') this.spendMissile(a, attack, x, y, broken);
                return lost;
            });
        },
        
        // ---- Levels ----
        // (What earns XP, and gives it: see Skills.js.)
        /*  Piece p goes up a level (or more) while its xp is at the xpToLevel rule's: its
            stat points, skill points (see Skills.js) and max HP with it. */
        levelUp: function(p) {
            for (let need = this.xpRule('xpToLevel', p); need > 0 && p.xp >= need; need = this.xpRule('xpToLevel', p)) {
                p.xp -= need;
                p.level++;
                p.statPoints.available += Math.max(0, this.statRule('statPointsPerLevel', p));
                p.skillPoints.available += Math.max(0, this.statRule('skillPointsPerLevel', p));
                this.updateMaxHp(p);
                this.logCombat({kind:VAR_LEVEL, a:this.whoOf(p), level:p.level});
                // (After its "+n XP" has risen out of the way.)
                this.fx(p.x, p.y, 'Level ' + p.level + '!', '--gain', {delay:500, follow:p.id});
                this.fx(p.x, p.y, '', '--level-up', {levelUp:true, core:p.id === this.playerCoreId, delay:500, dur:LEVEL_UP_MS, follow:p.id});
            }
        },
        
        /*  Piece p's max HP worked out again (after a level or stats changed), its HP going
            with it: its max less its wounds (see Vitals.js, Wounds). */
        updateMaxHp: function(p) {
            p.vitals.hp.setBounds(this.vitalBounds(p, 'hp'));
            this.syncHp(p);
        },
        
        /*  The range piece p's stat can be in: [min, max], from its species. */
        statRange: function(p, stat) {
            return (pkg.species.get(p.species) ?? FALLBACK_SPECIES).ranges[stat];
        },
        
        /*  How tall piece p stands (anything with a species: an id), in meters: its
            species' height (see Terrain.js, Heights). And an enemy of profile id's (the
            default's, without one), as it would be made: its first species' (see
            giveProfile). */
        heightOf: function(p) {return (pkg.species.get(p.species) ?? FALLBACK_SPECIES).height;},
        enemyHeight: function(id) {
            const profile = pkg.enemies.get(id ?? DEFAULT_ENEMTY) ?? FALLBACK;
            return (pkg.species.get(profile.species[0]) ?? FALLBACK_SPECIES).height;
        },
        
        /*  Piece p as it would be with the points of adds ({stat:n}) put into its stats: a
            copy, its max HP (and HP) worked out again. For the character sheet to show
            what spending them would do. */
        withStats: function(p, adds) {
            const q = {...p, stats:{...p.stats}, vitals:this.cloneVitals(p)};
            this.changeStats(q, adds);
            return q;
        },
        
        /** @private Piece p's stats change by adds ({stat:n}): its max HP follows, and its
            needs keep where they were between their bounds (see Needs.rescaleNeeds). */
        changeStats: function(p, adds) {
            const was = this.needsBounds(p);
            for (const [s, v] of Object.entries(adds)) p.stats[s] += v;
            // (Its needs first: its max HP is of what they do to its stats.)
            this.rescaleNeeds(p, was);
            this.updateMaxHp(p);
        },
        
        /*  Your piece p spends stat points: adds, {stat:n}, says how many on each stat (none
            below 0, none taking a stat over its species' max, and in all no more than it
            has available). Its max HP, its needs and the rest follow its stats. Returns
            whether it did. */
        spendStatPoints: function(p, adds) {
            const entries = Object.entries(adds),
                total = entries.reduce((n, [, v]) => n + v, 0);
            let retval = false;
            if (p?.owner === 'player' && this.pieces.has(p.id) && total <= p.statPoints.available &&
                entries.every(([s, v]) => STATS.includes(s) && isNatNum(v) && p.stats[s] + v <= this.statRange(p, s)[1])) {
                this.changeStats(p, adds);
                p.statPoints.available -= total;
                p.statPoints.spent += total;
                retval = true;
            }
            return retval;
        },
        
        // Your highest level, and the total of your pieces' levels
        maxLevel: function() {return Math.max(0, ...this.piecesOf('player').map(p => p.level));},
        totalLevels: function() {return this.piecesOf('player').reduce((n, p) => n + p.level, 0);}
    });
})(hc);
