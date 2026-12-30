/*  Characters: what a creature is, its species, backgrounds and profile, and character
    creation (a module included in Game).
    
    Every piece has a species, its backgrounds and, for an enemy, a profile, from
    data/entities.json5.
    
    A species (`species`) is what a creature is, a template for it: in "stats", for each
    stat, the range it can be in and its base value, [min, base, max], or [min,
    max] for a base value half way (rounded); [3, 10, 18] if not given (a species
    that goes down to 0 should say so). It has a base "damage", [min, max] ([1, 4] if
    not given), "attackSkill", the skill it attacks with without a weapon (Unarmed if not
    given: Bite, say; see Skills.js), "butchered" (what butchering its corpse gives: see
    SkillUses.js), is "playable" (true or false: false if not given) if you can choose it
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
    It may have "trained" and "favored", skills every one of it trains and favors, on top of
    its traits', its backgrounds' and its profile's (see Skills.giveSkills), and "morale", as a
    profile's, for the enemies of it whose profile doesn't say (Maynard, 12-28: the Ixskaru's).
    A field it has that none of this is, is warned of (see SPECIES_FIELDS): it would do
    nothing.
    
    A background (`backgrounds`) is where a creature comes from: a trait of type
    "background" (Maynard, 12-14: see Traits.js; its statsAdj, trained,
    favored, traits and the rest as any trait's), with what only a background has:
    "playable" (false if not given) if you can choose it for a character, and maybe
    "species", the ids of the species it can go with (any, if not given). Its "items"
    are a trait's (Maynard, 12-14: see giveTraitItems).
    A species and a background fit if each allows the other (see backgroundFits).
    
    A creature has backgrounds (piece.backgrounds: [{id, picked}], in order), as a
    background block says: a list of [count, what], what being
        an id        that background, given (if count isn't 0), whether it fits or not
        [ids]        count of those, picked (whether they fit or not)
        "*"          count picked from every background that fits the species (and is
                     playable, for a character) that the block doesn't name
    For a character, `character`'s "backgrounds" (in entities.json5, or a map's own
    "character", which replaces it: see characterBlock); you pick, in character
    creation. For an enemy, its profile's; picked at random. A pick from fewer than its
    count gets as many as there are. They're among its traits (see Traits.js), and what each
    gives is rolled and equipped in turn (see giveTraitItems). Only picked ones show in a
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
                     base values for any it doesn't give (and it must be within every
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
    and a piece gets a copy (so it can change: a level, and later more), with its xp. */
(pkg => {
    'use strict';
    
    const {
            Subtypes, isObj, Items:{parseItemList},
            XP_UNIT, STATS,
            CHARACTER_NAME_MAX:NAME_MAX, CHARACTER_DESCRIPTION_MAX:DESCRIPTION_MAX,
            isNatNum, isIntOfAtLeast, isIntBetween, pickFits,
            check
        } = pkg,
        {says, nat, natRange, pos, optBool, optText, listOf, string, text} = check,
        
        // What wears starts at (see Durability.js, Items.rollItems): what your piece's
        // backgrounds give it, and an enemy's
        WORN = {background:[75, 100], enemy:[50, 90]},
        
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
        
        // Every field a species can have (see above)
        SPECIES_FIELDS = ['name', 'description', 'extends', 'traits', 'stats', 'statsAdj', 'height', 'heightAdj', 'size', 'doll',
            'damage', 'attackSkill', 'resistance', 'immunities', 'playable', 'backgrounds', 'trained', 'favored', 'morale',
            'corpse', 'butchered', 'hide', 'body', 'image', 'material'],
        // (The % of its band's HP below which a squad flees: see SquadAI.stanceOf)
        isMorale = says(v => v === undefined || check.percent(v), 'a number from 0 to 100, if given'),
        
        /*  A species as the data has it, made usable ({ranges:{stat:[min, max]},
            base:{stat:n}, damage (dice by damage type: {type:[min, max]}), resistance
            and immunities (by damage type, or null: see Damage.js), traits (a list: see
            Traits.js), height (meters, typical: half way in its range) and heightRange
            ([min, max]: Maynard, 12-14), playable, backgrounds:[ids] or null,
            raw: the entry as the data has it, for creatures with more traits (see
            templateFor),
            corpse:id or undefined, attackSkill:id or null, butchered:{difficulty, items} or
            null, hide: whose hide it gives, the id of one, or null (see Hides.js), body: an
            item list, what's in its body: see Bodies.js}, material: what it's made of, a
            material's id (flesh, if not given: an iron golem's, iron; its hardness is how hard
            it is to what's thrown at it, see Attacks.hardnessAt), images: the paths of its
            pictures under SPRITE_DIR, [] for none: see above), or null if it isn't, saying why
            in at (a Problems: see Check.js). Its height and stats are what its own and its
            traits' bases and adjustments come to (Maynard, 12-14: see Traits.composeAttrs),
            with those of more (lists of traits: a creature's from elsewhere, see templateFor)
            too. */
        parseSpecies = (entry, id, at = check.problems(), more = []) => {
            const raw = entry;
            // (As the data has it, not again for a creature with more traits)
            if (!more.length) {
                for (const k of Object.keys(entry)) if (!SPECIES_FIELDS.includes(k)) console.warn('Species', id, 'has', k + ', which no species does: it does nothing');
            }
            // (Its bases and adjustments, and each stat it gives, as the data has them)
            let good = at.all(entry, [...pkg.traitAttrChecks(entry, {stats:false}), ['traits', pkg.isTraitList],
                ['stats', entry.stats === undefined || isObj(entry.stats), 'should be {stat:[min, max] or [min, base, max]}']]);
            for (const [s, v] of isObj(entry.stats) ? Object.entries(entry.stats) : []) {
                if (!STATS.includes(s) || !pkg.isStatRange(v)) {
                    good = at.at('stats').at(s).bad('should be [min, max] or [min, base, max]: whole numbers, ' +
                        'at least 0, in order', v);
                }
            }
            if (!good) return null;
            entry = pkg.composeAttrs(entry, more, {height:DEFAULT_HEIGHT, stat:DEFAULT_STAT});
            const ranges = {},
                base = {},
                damage = entry.damage ?? DEFAULT_DAMAGE,
                butchered = entry.butchered === undefined ? null : isObj(entry.butchered) &&
                    isNatNum(entry.butchered.difficulty ?? 0) && parseItemList(entry.butchered.items) ?
                    {difficulty:entry.butchered.difficulty ?? 0, items:parseItemList(entry.butchered.items)} : undefined,
                body = parseItemList(entry.body),
                images = pkg.imagePaths(entry.image, 'creature/', id),
                // (Its height: a number, or a range each creature's is rolled in: see giveProfile)
                height = entry.height ?? DEFAULT_HEIGHT,
                heightRange = Array.isArray(height) ? height : [height, height];
            // (Each that's wrong, why: see Check.js)
            let ok = at.all(entry, [
                ['body', !!body, 'should be ' + parseItemList.says],
                ['image', !!images, 'should be true, or {name, count (a whole number, at least 1), tint ("#rrggbb")}'],
                ['damage', isDice(damage), 'should be ' + isDice.says],
                ['playable', optBool],
                ['backgrounds', isIds],
                ['resistance', isAmounts],
                ['immunities', isImmunities],
                ['butchered', butchered !== undefined, 'should be {difficulty, items}'],
                ['height', heightRange.length === 2 && heightRange.every(pos) && heightRange[0] <= heightRange[1],
                    'should be ' + pos.says + ', or [min, max] of them'],
                ['corpse', optText], ['hide', optText],
                ['attackSkill', optText],
                ['trained', isSkillIds], ['favored', isSkillIds], ['morale', isMorale],
                ['material', optText]
            ]);
            for (const s of STATS) {
                const v = entry.stats?.[s] ?? DEFAULT_STAT,
                    [min, mid, max] = Array.isArray(v) && v.length === 2 ? [v[0], Math.round((v[0] + v[1]) / 2), v[1]] : Array.isArray(v) ? v : [];
                if (Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(isNatNum) && min <= mid && mid <= max) {
                    ranges[s] = [min, max];
                    base[s] = mid;
                } else {
                    ok = at.at('stats').at(s).bad('should be [min, max] or [min, base, max]: whole numbers, ' +
                        'at least 0, in order', v);
                }
            }
            return ok ? {
                ranges, base, damage:structuredClone(damage), resistance:structuredClone(entry.resistance ?? null),
                immunities:structuredClone(entry.immunities ?? null),
                playable:entry.playable === true,
                backgrounds:entry.backgrounds ? [...entry.backgrounds] : null, corpse:entry.corpse,
                attackSkill:entry.attackSkill ?? null, trained:[...entry.trained ?? []], favored:[...entry.favored ?? []],
                morale:entry.morale ?? null, butchered, hide:entry.hide ?? null, body, images,
                height:(heightRange[0] + heightRange[1]) / 2, heightRange:[...heightRange],
                material:entry.material ?? 'flesh', traits:[...entry.traits ?? []], raw,
                // (Its body's parts and its size: see Dolls.js)
                doll:entry.doll ?? pkg.Slots.DEFAULT_DOLL, size:entry.size ?? pkg.Slots.DEFAULT_SIZE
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
        
        /*  A background as the data has it, made usable: a trait of type "background"
            (see Traits.parseTrait: Maynard, 12-14; its items too), and {playable,
            species:[ids] or null}; or null if it isn't, saying why in at (a Problems: see
            Check.js). */
        parseBackground = (entry, id, at = check.problems()) => {
            const trait = pkg.parseTrait(entry, id, at),
                // (Each that's wrong, why: see Check.js)
                ok = at.all(entry, [
                    ['type', entry.type === undefined || entry.type === 'background', 'should be "background", if given'],
                    ['playable', optBool],
                    ['species', isIds]
                ]);
            return trait && ok ? {
                ...trait, type:'background',
                playable:entry.playable === true, species:entry.species ? [...entry.species] : null
            } : null;
        },
        
        DEFAULT_STAT = [3, 10, 18], // a species' stat it doesn't give: [min, base, max]
        DEFAULT_DAMAGE = {bludgeoning:[1, 4]}, // a species' base damage, if it doesn't give one
        DEFAULT_HEIGHT = 1.7,       // how tall a species stands (meters), if it doesn't say
        // A species for a profile with none (only the fallback profile below)
        FALLBACK_SPECIES = {id:'', name:'', description:'', ...parseSpecies({}, '')},
        
        // What templateFor has made: traits' table (the Map: a new one when they're
        // defined) → species → its lists of more traits (as JSON) → the template
        templates = new WeakMap(),
        
        /*  The species with this id (the fallback's, if there's none) as a creature with
            more traits than its own is (more: lists of them, its backgrounds', its
            profile's, its own: see Traits.js): its height and stats with theirs
            worked in (see parseSpecies); the species itself if none of them (named, or
            taken away) gives a base or adjustment, or it doesn't make sense. */
        templateFor = (speciesId, more) => {
            const species = pkg.species.get(speciesId) ?? FALLBACK_SPECIES,
                lists = more.filter(l => l?.length),
                // (Each a step at a time, the traits each gives worked in: see Traits.js)
                steps = lists.map(pkg.expandTraits);
            if (!steps.some(l => l.some(s => Object.keys(pkg.traitById(s.replace(/^-/, ''))?.attrs ?? {}).length))) {
                return species;
            }
            let bySpecies = templates.get(pkg.traits.byId);
            if (!bySpecies) templates.set(pkg.traits.byId, bySpecies = new WeakMap());
            let byLists = bySpecies.get(species);
            if (!byLists) bySpecies.set(species, byLists = new Map());
            const k = JSON.stringify(steps);
            if (!byLists.has(k)) {
                const made = parseSpecies(species.raw ?? {}, species.id, undefined, lists);
                byLists.set(k, made ? {...species, ...made} : species);
            }
            return byLists.get(k);
        },
        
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
                quality = pkg.qualities.parse(entry.quality), // (see Quality.js)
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
                ['quality', quality !== undefined, pkg.qualities.SAYS],
                ['trained', isSkillIds], ['favored', isSkillIds], ['traits', pkg.isTraitList],
                ['skills', entry.skills === undefined || (isObj(entry.skills) && Object.values(entry.skills).every(isNatNum)),
                    'should be {skill id:level (a whole number, at least 0)}'],
                ['morale', isMorale],
                ['backgrounds', !!backgrounds, 'should be a background block: [[count, a background id, a list of them, or "*"], ...]']
            ]) && ok;
            if (!ok) return null;
            return {species:species.map(sp => sp.id), backgrounds,
                stats:{...stats}, level, damage:damage ? structuredClone(damage) : null,
                penetration:structuredClone(entry.penetration ?? 0), armor:structuredClone(entry.armor ?? 0),
                resistance:structuredClone(entry.resistance ?? null), immunities:structuredClone(entry.immunities ?? null),
                hp:entry.hp, xp:entry.xp, items, quality,
                trained:[...entry.trained ?? []], favored:[...entry.favored ?? []], skills:{...entry.skills},
                morale:entry.morale ?? null, traits:[...entry.traits ?? []]};
        },
        
        // What a profile is if the data doesn't say (or has no such one), and yours
        // (nothing of its own: all from its species)
        DEFAULT_ENEMTY = 'creeper',
        DEFAULT_ENEMY_BACKGROUNDS = [[1, 'denizen']],
        // A character's background block if the data has none: one picked
        DEFAULT_CHARACTER = {backgrounds:parsePicks([[1, '*']])},
        FALLBACK = parseProfile({}, '', undefined, [FALLBACK_SPECIES]);
    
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
    
    pkg.Characters = new JS.Module('Characters', {
        /*  The stats a creature of the species with this id and the backgrounds with these
            ids starts from: the species' base ones, with its backgrounds (traits: their
            statsAdj, Maynard, 12-14) and more's (lists of traits: an enemy's profile's)
            worked in (see templateFor), each in its range. */
        baselineStats: function(speciesId, backgroundIds, more = []) {
            return {...templateFor(speciesId, [...backgroundIds.map(id => [id]), ...more]).base};
        },
        
        /*  Piece p's species as it is for p, with the traits it has from elsewhere (its
            backgrounds', its profile's, its own: Maynard, 12-14) worked into its height
            and stats (see templateFor, Traits.js). */
        templateOf: function(p) {
            return this.keptOf(p).template ??= templateFor(p.species, [
                ...(p.backgrounds ?? []).map(b => [b.id]),
                p.owner === 'enemy' ? pkg.enemies.get(p.enemyId ?? DEFAULT_ENEMTY)?.traits : null,
                p.traits
            ]);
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
            more, one at random with rng, else the first left; one it has already counts, but
            adds nothing (Maynard, 12-25: every enemy's a denizen, some a pit fighter too). */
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
                    if (!out.some(b => b.id === id)) out.push({id, picked:true});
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
        // characterBlock), and its stats: from its baseline (its species' base ones
        // with all its backgrounds' adjustments: see baselineStats), each at most
        // creationNegAdj below and creationPosAdj above (its value, not the points: and in
        // its species' range), costing no more than the creationPoints it starts with (see
        // creationCost: lowering one gives points to raise another). What it doesn't
        // spend it keeps, to spend when it likes (Maynard, 12-18: see makeCharacter).
        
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
            }) && this.creationCost(species.id, ids, ch.stats) <= this.creationPoints())) {
                retval = 'stats';
            } else {
                const can = this.creationSkills(ids, ch.train, species.id);
                if (!pickFits(can.train, ch.train) || !pickFits(can.favor, ch.favor)) retval = 'skills';
            }
            return retval;
        },
        
        /*  The skills a character with the backgrounds with these ids can pick in creation
            (see Skills.js), ids in the data's order: {train, favor}. It trains one it isn't
            (not npcOnly, nor innate), then favors one it's trained in, that one (train) or
            one its species (speciesId) or its traits train (its species' and its backgrounds':
            see Traits.traitSkills), that they don't favor. */
        creationSkills: function(backgroundIds, train = null, speciesId = null) {
            const {trained, favored} = this.traitSkills(this.traitIdsIn([pkg.species.get(speciesId)?.traits,
                    ...backgroundIds.map(id => [id])]), speciesId),
                pickable = pkg.skills.list().filter(s => !s.npcOnly && !s.innate),
                can = pickable.filter(s => !trained.has(s.id)).map(s => s.id),
                trains = id => trained.has(id) || (id === train && can.includes(train));
            return {train:can, favor:pickable.filter(s => trains(s.id) && !favored.has(s.id)).map(s => s.id)};
        },
        
        /*  The stat points a character starts with, to spend creating it or later. */
        creationPoints: function() {return Math.max(0, Math.round(this.gameMap.rules.creationPoints)) || 0;},
        
        /*  What a created character of the species and backgrounds with these ids having
            stats costs, in stat points: each stat's change from its baseline (see
            baselineStats, Combat.statChangeCost: a point up costing the statCost rule's,
            a point down giving back what raising it back would), less than 0 if more are
            lowered than raised. */
        creationCost: function(speciesId, backgroundIds, stats) {
            const base = this.baselineStats(speciesId, backgroundIds);
            return STATS.reduce((n, s) => n + this.statChangeCost(base[s], base[s], stats[s]), 0);
        },
        
        /*  The range a created character of the species and backgrounds with these ids
            can have stat in: [min, max], its baseline value less creationNegAdj to it plus
            creationPosAdj, within the species' range. */
        creationRange: function(speciesId, backgroundIds, stat) {
            const species = templateFor(speciesId, backgroundIds.map(id => [id])),
                base = this.baselineStats(speciesId, backgroundIds)[stat],
                [min, max] = species.ranges[stat];
            const {creationNegAdj, creationPosAdj} = this.gameMap.rules;
            return [Math.max(min, base - creationNegAdj), Math.min(max, base + creationPosAdj)];
        },
        
        /*  Makes piece p (yours) character ch (see characterProblem) in block
            (characterBlock, if not given): its species, backgrounds, the skill it trains and
            the one it favors, stats, name and description, at full HP, carrying what its
            traits give it (its backgrounds' too), with what it can equipped. */
        makeCharacter: function(p, ch, block = this.characterBlock()) {
            this.giveProfile(p, undefined, ch.species, this.characterBackgrounds(ch, block));
            if (ch.train) this.trainSkill(p, ch.train);
            if (ch.favor) this.favorSkill(p, ch.favor);
            this.noteFavorBase(p);
            this.giveTraitItems(p);
            p.stats = {...ch.stats};
            // (The points it didn't spend, to spend later: Maynard, 12-18)
            const spent = this.creationCost(p.species, this.backgroundIds(p), p.stats);
            p.statPoints = {available:Math.max(0, this.creationPoints() - spent), spent:Math.max(0, spent)};
            p.pointsSeen = {character:true, skills:true, traits:true}; // (Kept on purpose: see Skills.hasUnseenPoints)
            p.name = ch.name.trim();
            p.description = ch.description;
            this.giveVitals(p);
            this.giveNeeds(p);
        },
        
        /*  Piece p gets what its traits give it that isn't innate (Maynard, 12-14: its
            gear; what's innate is in its body, see Traits.bodyItems), each trait in turn
            (its species', its backgrounds, its profile's, its own: see Traits.js), then
            more (a list of items: an enemy's profile's own), each of them maybe well made, by
            quality (an enemy's profile's: see Quality.js), equipping what it can (its
            best weapon: see Equipment.js) of all of them at the end (as your character
            does, and enemies: see giveProfile). An enemy gets what an entry says is an
            enemy's (see Items.parseItemList), and keeps only its best melee weapon (Maynard,
            12-27), besides what it shoots or throws by the handful. */
        giveTraitItems: function(p, more = [], quality = null) {
            // (What wears starts worn: an enemy's more than yours, see Durability.js)
            const worn = p.owner === 'player' ? WORN.background : WORN.enemy,
                enemy = p.owner === 'enemy',
                gear = list => list.filter(e => e.pick || !pkg.items.get(e.kind)?.innate).map(e => enemy && e.enemy ? {...e, ...e.enemy} : e);
            for (const id of this.traitIds(p)) {
                const items = gear(pkg.traitById(id)?.items ?? []);
                if (items.length) this.rollItems(p, items, this.rngFor('items', p.id, 'background', id), worn, quality);
            }
            this.rollItems(p, more, this.rngFor('items', p.id), worn, quality);
            if (enemy) {
                const melee = p.inventory.items.filter(it => {
                        const {category, stack, equip} = this.itemKind(it);
                        return category === 'weapon' && stack === 1 && !equip?.attacks?.ranged;
                    }),
                    best = this.bestWeapon(p, melee) ?? melee[0];
                p.inventory.items = p.inventory.items.filter(it => it === best || !melee.includes(it));
            }
            this.equipAll(p);
            // (The rest where it carries things, in hand if there's nowhere else: Maynard, 12-15)
            this.settleCarried(p);
        },
        
        /*  A piece of yours as character ch would be in block (characterBlock, if not
            given), not on the board: for the character sheet to show. */
        characterPiece: function(ch, block = this.characterBlock()) {
            const p = {
                type:'core', owner:'player', x:0, y:0, parentId:null, rank:this.gameMap.rules.rankBase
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
            // (An enemy's profile, for its traits: see Traits.traitLists)
            if (enemy && id) p.enemyId = id;
            p.species = species.id;
            backgrounds ??= enemy ?
                this.fillSlots(this.backgroundSlots(profile.backgrounds, species.id, false), [], this.rngFor('background', p.id)) :
                this.characterBackgrounds({species:species.id});
            p.backgrounds = backgrounds.map(b => ({id:b.id, picked:b.picked}));
            // (Where its height is in its species' range, and its traits' values: see
            // Traits.js; none of its own yet. Maynard, 12-14)
            p.heightShare = Math.round(100 * this.rngFor('height', p.id)()) / 100;
            p.traits = [];
            p.traitRolls = {};
            this.rollTraits(p);
            p.stats = {...this.baselineStats(species.id, this.backgroundIds(p), enemy ? [profile.traits] : []), ...profile.stats};
            p.level = profile.level;
            p.xp = 0;
            delete p.xpPaid;
            p.statPoints = {available:0, spent:0};
            p.skillPoints = {available:0, spent:0};
            // (Its own: its species' resistance and immunities go with them, see Combat.resistanceFor)
            // (Its species', or its traits': see templateOf)
            p.damage = structuredClone(profile.damage ?? this.templateOf(p).damage);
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
            this.giveBody(p); // (its blood: see Bodies.js)
            this.bodyItems(p); // (what its traits give that's innate: see Traits.js)
            if (enemy) {
                this.giveTraitItems(p, profile.items, profile.quality);
                this.noteMissiles(p); // (see Attacks.js)
            } else {
                this.giveNeeds(p);
            }
        },
        
        /*  Makes piece p, just made, n levels higher (Maynard, 12-25: an enemy than its
            profile has it, the deeper a map, the higher its enemies: see
            SpawnGenerator.spawnGroup; or a follower of yours: see Follow.addFollower): with
            what a character gets for them: skills (see Skills.levelSkills) and stat points,
            spent on whichever costs least of what it attacks with (dex with a bow or a sling
            in hand, else str), con and agl, with more besides (points); and its profile's HP
            and XP up by as much as a character's max HP would be (the maxHp rule's). */
        raiseLevel: function(p, n, more = 0) {
            if (!(n > 0 || more > 0)) return;
            // (Its trait points, one of yours', are for you to spend: see TraitPoints.js)
            const from = p.level, was = this.statRule('maxHp', p), base = {...p.stats}, needs = this.needsBounds(p),
                held = this.equippedIn(p, 'weapon'),
                attacks = held && this.itemKind(held).equip?.attacks?.ranged ? 'dex' : 'str',
                cost = s => p.stats[s] < this.statRange(p, s)[1] ? this.statPointCost(p.stats[s] + 1, base[s]) : Infinity;
            let points = more;
            for (let i = 0; i < n; i++) {
                p.level++;
                points += Math.max(0, this.statRule('statPointsPerLevel', p));
            }
            for (;;) {
                const s = [attacks, 'con', 'agl'].reduce((a, b) => cost(b) < cost(a) ? b : a);
                if (cost(s) > points) break;
                points -= cost(s);
                p.stats[s]++;
            }
            this.levelSkills(p, from);
            if (p.traitPoints) p.traitPoints.available += this.traitPointsFor(p, from);
            const by = Math.max(1, this.statRule('maxHp', p) / Math.max(1, was));
            if (p.fixedHp != null) p.fixedHp = Math.round(p.fixedHp * by);
            p.xpValue = Math.round(p.xpValue * by);
            this.rescaleNeeds(p, needs); // (a follower's, of its con: see Needs.js)
            this.updateMaxHp(p);
            this.setHp(p, Infinity);
        },
        
        /*  The range piece p's stat can be in: [min, max], from its species (with its
            traits: see templateOf). */
        statRange: function(p, stat) {return this.templateOf(p).ranges[stat];},
        
        /*  How tall piece p is (anything with a species: an id), in meters: as far into
            its species' range (with its traits: see templateOf) as its heightShare
            (rolled, 0 to 1, saved: half way if it has none), to the cm (see Terrain.js,
            Heights), standing (standingHeightOf); lying prone, the proneHeight rule's
            share of that (see Prone.js). And the tallest an enemy of profile id's (the
            default's, without one) could be, as it would be made: its first species',
            with its profile's traits (see giveProfile). */
        heightOf: function(p) {
            const height = this.standingHeightOf(p);
            return this.isProne(p) ? height * this.proneShare() : height;
        },
        standingHeightOf: function(p) {
            const [short, tall] = this.templateOf(p).heightRange;
            return Math.round(100 * (short + (p.heightShare ?? 0.5) * (tall - short))) / 100;
        },
        enemyHeight: function(id) {
            const profile = pkg.enemies.get(id ?? DEFAULT_ENEMTY) ?? FALLBACK;
            return templateFor(profile.species[0], [profile.traits]).heightRange[1];
        }
    });
})(hc);
