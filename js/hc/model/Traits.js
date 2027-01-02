/*  Traits (Maynard, 12-14): what a creature is like, apart from its species, that can be
    mixed and matched: "creature_medium" (its height, stats and how much it carries),
    "build_stout", "mold_eater" (mold doesn't hurt it)... Each is defined once
    (entities.json5's "traits": {id:{name, description, ...what it gives}}) and named by
    the species, backgrounds and enemy profiles that have it, and by a piece itself
    (p.traits, saved: one gained on leveling, a quest's reward, later an item's).
    
    What a trait can give:
      - Bases for a creature's attributes, as a species gives them (see Characters.js):
            height       meters, or [min, max] (each creature's somewhere in it)
            stats        {stat:[min, base, max] (or [min, max])}, stat by stat
            damage       its natural attack, dice by damage type (Maynard, 12-14: a
                         goblinoid's bite, {"piercing":[1, 4]}), whole
            attackSkill  the skill it attacks with, unarmed (bite, claws)
            corpse       the item it leaves when it dies (small_corpse)
            doll         its body's parts, a doll's id (Maynard, 12-15: see Dolls.js)
            size         how big it is (small, medium, large: what fits it, see Dolls.js)
        A species' own are over its traits' (a later trait's over an earlier one's), and
        the traits a creature has from elsewhere (its backgrounds', its profile's, its
        own) over its species' (see composeAttrs).
      - Adjustments to those, added to whatever the bases come to (a species can have
        them too: a dwarf's heightAdj):
            heightAdj    meters, or [to min, to max]
            statsAdj     {stat:n (to each of min, base and max), or [to min, to
                         base, to max]}: build_stout's {"str":[0, 1, 0]}
        A creature's base stats are where it starts (its creation points and stat
        points on top); a trait gained or lost once it's made moves its stats as far as
        it moves their bases (Maynard, 12-14: a Ring of Strength's {"str":[0, 2, 2]}, 2
        more str while it has it: see changeTraits).
      - What adds to what the creature has otherwise (its species', its profile's, its
        other traits'):
            resistance   by damage type (as a species': {"poison.mold":1}; see Combat.js,
                         resistanceFor)
            armor        by damage type, as natural armor (see Combat.armorFor)
            immunities   the % chance it ignores damage, by damage type: these don't
                         add, but combine as chances do (50% and 90% are 95%: 1 − 0.5 ×
                         0.1; see Combat.immunityFor)
        Any number in these can be a range, [min, max], rolled for each piece that has it
        once (each on its own: whole numbers if both ends are, else to the hundredth),
        and kept (p.traitRolls, {id:the trait's values rolled}, saved): one fire-born
        kobold 3 against fire, another 5.
      - More damage when it strikes in melee, with a weapon or without ("strikes", dice
        by damage type: Maynard, 12-23, a storm orc's {"shock":[1, 2]}), each stopped as
        that type is (see Attacks.attackDamage).
      - What it can do that others can't (Maynard, 12-27: backgrounds' starting traits, and
        those bought with levels), asked for as it's done, so a leader's boon can lend it
        (see Boons.js, traitsWith). Numbers, those of several traits added up:
            flankDamage  more damage to a piece it's flanking: one that's flanked, by it
                         and at least one more (see Combat.flankExtra)
            sneakDamage  more damage to one that hasn't noticed it (see Combat.sneakExtra,
                         Stealth.js); and
            sneakCrit    a higher chance (in %) of a critical hit on it. Both an enemy's too,
                         with its first blow from hiding; and
            lurks        an enemy that hides (Maynard, 12-28): what's added to its Stealth's
                         value for that (see Stealth.js, lurking); nothing to yours
            killAp       action points back for killing an enemy, the first it kills in a
                         turn (see Game.hurt)
            treatHeal    more HP healed treating a wound (see SkillUses.firstAidBonus)
            penetration  more penetration in melee and throwing (see
                         Attacks.attackPenetration)
            attitude     how much better people think of it (see Recruits.attitudeOf)
            boonReach    how many hexes further its boons reach (see Boons.boonRange)
            guards       the chance (in %) it takes a blow meant for one of its side next to
                         it (see Combat.guardedBy)
            scrounges    the chance (in %) it finds something better than scraps in a corpse
                         it's the first of yours to look through (see Collect.scrounge)
            sunders      durability its critical blows in melee take off what their target
                         wears (see Durability.sunder)
            breakAp      action points back for breaking a wall or a fixture (see
                         Game.applyHits)
            stoneSense   how many hexes round it it knows the shape of, through walls (see
                         Sight.senseStone)
            solitary     it can't be flanked with none of its side within so many hexes (see
                         Combat.holdsLine)
            followers    more followers you can have, your character's (see
                         Recruits.followersMost)
            wakesAt      asleep, it wakes as an enemy comes within so many hexes (see
                         Needs.stirred)
            darkSight    how light the darkest place is to it, % (Maynard, 12-30: see
                         Light.js)
            vaultStep    with a pole, how many more times as high a step takes no climb;
            vaultFar     how many hexes further it vaults; and
            vaultOver    how many more times as high (Maynard, 12-29: see Vaulting.js)
        What something of its is times, multiplied together:
            seenFrom     how far an enemy sees it from (see Stealth.noticeChance)
            handling     what equipping, taking, dropping and transferring cost it, and
                         getting out what's packed (see Combat.js, ACTION_COSTS)
            treating     what treating a wound costs it (see SkillUses.treatCost)
            wear         the chance what it has equipped wears (see Durability.wear)
            appetite     how fast its thirst and hunger go down (see Needs.needsSpend)
            smallThrow   what throwing something small costs it (see Attacks.throwCost)
            carry        how much it can carry (see Items.inventoryLimits)
            breaks       its damage to walls and fixtures (see Combat.toolBonus)
            farAim       what range takes off its aim (see Attacks.attackKit)
            tiring       how fast its fatigue goes down (see Needs.tickNeed)
            restful      how fast those of its side next to it get their fatigue back,
                         resting or asleep (the most of any: see Needs.restFactor)
            gathers      how much it gets harvesting and butchering (see
                         SkillUses.giveRolled)
            dimSight     how bright what light there is is to it (see Light.js)
        A share:
            shareShield  of what its shield gives it, that those of its side next to it
                         get (see Attacks.sharedShield; the most of any)
        And whether (true):
            rally        it can rally (anyone could before; see Combat.canRally)
            clearShot    pieces in the way don't spoil its aim (see Attacks.attackKit)
            sureFooted   it never slips (see Prone.slipChanceAt), nor is pushed by the
                         wind (see Gusts.windWay)
            roughGround  dear going costs it no more than plain ground (see
                         Terrain.moveCostAt)
            floors       its critical hits unarmed knock what they hit down (see
                         Combat.strike)
            shoves       its hits unarmed shove what they hit back a hex, unless it stands
                         firm (see Knockback.js)
            cleaves      killing one in melee, it strikes another next to it for nothing,
                         once a turn (see Game.cleave)
            pins         its critical shots pin what they hit where it is for a turn (see
                         Effects.js, pinned)
            holdsLine    it can't be flanked with one of its side next to it (see
                         Combat.flanking)
            inspires     rallying, it rallies those of its side next to it that are hurt
                         (see Combat.playerRally)
            redresses    it can treat a wound that's been treated once more (see
                         SkillUses.treatable)
            thrifty      a repair or a craft of its that fails uses nothing up (see
                         Repair.js, Crafts.js)
            masterly     it needs no workshop for a repair that takes one (see Repair.js)
            hones        a weapon it repairs to perfect is keen (see Durability.keenDamage)
            swims        swimming and wading cost it no more than walking, no current carries
                         it off, and it can attack from the water, less accurately (see
                         Swimming.js: swimHinders)
            holdsBreath  the first Swimming check it fails, each swim, does it no harm (see
                         Swimming.swimStep)
            unwinded     a climb or a jump doesn't exhaust it (see Effects.js)
            special      shops sell it what they keep for a few (see Trade.js)
            tumbles      it can tumble past an enemy, to the hex beyond (see
                         Movement.tumbleCells)
            distracts    an enemy next to it is flanked, for the rest of its side, however
                         they stand (see Combat.distracted)
            pickpocket   it can take what an enemy that hasn't noticed your pieces carries,
                         but what it has equipped (see Stealth.playerPickPocket)
            silentShot   what it kills with a shot or a throw, that hadn't noticed your
                         pieces, doesn't rouse its band (see Combat.strike)
        And "fists", what it strikes with unarmed, dice by damage type, if that's more than
        its own (see Attacks.attackDamage).
        And for an enemy that eats what lies about (Maynard, 12-27: see Devourers.js), "eats",
        {of (what: materials' ids, or "metal", any that is, or "ore"), smells (how far off it knows of
        some, hexes), near (how far off it notices one of your pieces with none on), mouthful
        (the most it eats in an action, grams; a whole thing or stack if not given), grows
        ({into (an enemy's id), grams}, if it does), leaves ({item (its id), grams}: one for
        every so many it eats)}; and "corrodes", the durability its blows take off something
        it eats, [least, most].
      - What buying it costs, in trait points ("cost"; it can't be bought, if not given),
        and the traits it takes first ("requires": see TraitPoints.js).
      - An attack of its own past the cells next to it ("attack": Maynard, 12-23, a
        howling orc's), {name, damage (dice by damage type), increment, minRange (2),
        close (null: it can't), apCost (1), cooldown ([least, most] turns), color}: aimed
        and ranged as a dart is (thrown: see Attacks.js, innate), adding nothing for its
        stats, for apCost's points, and not again till it's ready (p.cooldowns, {trait
        id:the turn it is}, saved). With a "splash" (Maynard, 12-27, a Skarumam's acid),
        {liquid (a fluid's id, or a mix's), ml, shares (% of it on the cell it lands on, then
        each ring round it: [40, 60] if not given), hits (% of a roll of its immersion it does
        at once to those there, for each: [100, 50])}, it bursts where it lands, as a flask of
        it would (see Attacks.splash), and like one lands astray if it misses; its damage, what
        it does besides to what it's aimed at, may be none.
      - A leap ("leap": Maynard, 12-23, "some sort of flight ability", the wind-born's),
        {name, range (hexes), apCost (1), cooldown}: a jump up to that far, over anything
        but a solid (a wall), up onto anything it has room to stand on or down to anything
        it could, unhurt and not exhausted; then not again till it's ready, as an attack
        (see leapOf, Movement.leapCells, leapPiece). The wind doesn't push one that has
        one (see Gusts.js).
    
      - What it does for those the creature leads ("boon": Maynard, 12-25; a background's,
        mostly): see Boons.js.
    
      - Items ("items", as an enemy's: Maynard, 12-14): a creature made with it is
        given what isn't innate (its gear, carried, equipped if it can be: see
        Characters.giveTraitItems), once, and never loses it; what's innate (claws,
        teeth: see Items.js) goes in its body while it has the trait, at once if it
        gains it later, and is gone when it loses it (see bodyItems).
      - Skills it trains and favors ("trained", "favored": as a background's did; see
        Skills.giveSkills): a creature made with it is trained in them (favored ones
        too), and one that gains it later is then (see gainTrait); one that loses it
        keeps what it learned.
      - Other traits ("traits": a list, see below), that having it gives (Maynard,
        12-14: an "orcish" trait of what makes an orc); taking it away takes them away
        too. A loop of them (a trait that gives itself, by way of others) is an error,
        and those in it are left out (see checkTraitLoops).
    A trait can have a "type": a background is a trait of type "background" (Maynard,
    12-14), written in its own table ("backgrounds": see Characters.js, with what only
    a background has, playable, species and items), but had, looked up and counted as
    any other: traits and backgrounds are one set of ids (see traitById).
    
    A list of traits (a species', a profile's, a trait's, a piece's own) names each it
    adds by its id; "-id" takes one away, "--id" two (as many as the dashes); each
    named, with the traits it gives worked in after it (see expand). A piece's are those
    of its species, then its backgrounds (in order), then its profile's (an enemy's),
    then its own, counted as they go (never below 0): a trait counted at least once it
    has, once, however many times it's named (in the order it came to have them: one
    taken away and given again, last). A sub-species' list follows its parent's (see
    Subtypes.js). */
(pkg => {
    'use strict';
    
    const {Subtypes, STATS, AP_UNIT, isObj, rollBetween, check:{nat, pos, nonNeg, natRange, optBool}} = pkg,
        
        // What a trait adds to (see above), its numbers rolled
        FIELDS = ['resistance', 'armor', 'immunities'],
        // What it can do that others can't (see above): numbers added, factors multiplied (and
        // a share), and whether
        SUMS = ['flankDamage', 'sneakDamage', 'sneakCrit', 'lurks', 'killAp', 'treatHeal', 'penetration', 'attitude', 'boonReach', 'guards',
            'scrounges', 'sunders', 'breakAp', 'stoneSense', 'solitary', 'followers', 'wakesAt', 'darkSight',
            'vaultStep', 'vaultFar', 'vaultOver'],
        FACTORS = ['seenFrom', 'handling', 'treating', 'wear', 'appetite', 'smallThrow', 'carry', 'breaks', 'farAim', 'shareShield', 'tiring', 'restful',
            'gathers', 'dimSight'],
        FLAGS = ['rally', 'clearShot', 'sureFooted', 'roughGround', 'floors', 'shoves', 'cleaves', 'pins', 'holdsLine', 'inspires',
            'redresses', 'thrifty', 'masterly', 'hones', 'swims', 'holdsBreath', 'unwinded', 'special', 'silentShot',
            'tumbles', 'distracts', 'pickpocket'],
        // The attributes a trait (or a species) can give a base for, and adjust
        BASES = ['height', 'stats', 'damage', 'attackSkill', 'corpse', 'doll', 'size'],
        ADJS = ['heightAdj', 'statsAdj'],
        
        // Whether v is a range of numbers ok says are good ([min, max], in order)
        isRange = (v, ok) => Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n) && ok(n)) && v[0] <= v[1],
        // Whether v is a number ok says is good, or a range of them
        isValue = (v, ok = () => true) => Number.isFinite(v) ? ok(v) : isRange(v, ok),
        // Whether v ({key:value}) is a map of values (see isValue) by damage type
        isTypeMap = (v, ok) => v === undefined || pkg.Damage.isMap(v, x => isValue(x, ok)),
        // Whether v has a range in it, anywhere
        hasRange = v => Array.isArray(v) || (isObj(v) && Object.values(v).some(hasRange)),
        // Whether v is {stat:what ok says is good}, of the stats
        isStatMap = (v, ok) => isObj(v) && Object.entries(v).every(([s, x]) => STATS.includes(s) && ok(x)),
        
        /*  What's wrong with the bases and adjustments (see above) entry gives, as the
            entries for a Problems' all (see Check.js): a trait's or a species' (not its
            stats, without stats: it says what's wrong with each itself). */
        attrChecks = (entry, {stats = true} = {}) => [
            ['damage', entry.damage === undefined || pkg.Damage.isMap(entry.damage, natRange, {types:true}),
                'should be dice by damage type ({"slashing":[1, 8]})'],
            ['attackSkill', entry.attackSkill === undefined || (typeof entry.attackSkill === 'string' && !!entry.attackSkill),
                'should be a skill\'s id'],
            ['corpse', entry.corpse === undefined || (typeof entry.corpse === 'string' && !!entry.corpse),
                'should be an item\'s id (or "none")'],
            ['doll', entry.doll === undefined || pkg.Slots.isId(entry.doll), 'should be a doll\'s id (or "none")'],
            ['size', entry.size === undefined || pkg.Slots.SIZES.includes(entry.size),
                'should be one of ' + pkg.Slots.SIZES.join(', ')],
            ['height', entry.height === undefined || isValue(entry.height, pos), 'should be ' + pos.says + ', or [min, max]'],
            // (What a creature carries is in what it wears or holds: Maynard, 12-15)
            ['slots', entry.slots === undefined, 'is gone: what a creature carries is in what it wears or holds'],
            ['stats', !stats || entry.stats === undefined || isStatMap(entry.stats, pkg.isStatRange),
                'should be {stat:[min, max] or [min, base, max]}: whole numbers, at least 0, in order'],
            ['heightAdj', entry.heightAdj === undefined || Number.isFinite(entry.heightAdj) ||
                (Array.isArray(entry.heightAdj) && entry.heightAdj.length === 2 && entry.heightAdj.every(Number.isFinite)),
            'should be a number (meters), or [to min, to max]'],
            ['slotsAdj', entry.slotsAdj === undefined, 'is gone: what a creature carries is in what it wears or holds'],
            ['statsAdj', entry.statsAdj === undefined || isStatMap(entry.statsAdj, v => Number.isInteger(v) ||
                (Array.isArray(v) && v.length === 3 && v.every(Number.isInteger))),
            'should be {stat:a whole number, or [to min, to base, to max]}']
        ],
        
        // [min, base, max] for a stat as the data has it (see above)
        statTriple = v => v.length === 2 ? [v[0], Math.round((v[0] + v[1]) / 2), v[1]] : [...v],
        // [to min, to base, to max] for a stat's adjustment
        adjTriple = v => Array.isArray(v) ? v : [v, v, v],
        // Meters, to the millionth (so 1.5 − 0.4 is 1.1)
        meters = n => Math.round(n * 1e6) / 1e6,
        
        /*  v (a value, or a map of them: see above) with each range in it rolled with rng:
            whole numbers if both its ends are, else to the hundredth. */
        roll = (v, rng) => Array.isArray(v) ?
            Number.isInteger(v[0]) && Number.isInteger(v[1]) ? rollBetween(v[0], v[1], rng) :
                Math.round((v[0] + rng() * (v[1] - v[0])) * 100) / 100 :
            isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roll(x, rng)])) : v,
        
        /*  An attack's splash as the data has it (see above), made usable, or null if it isn't.
            (Whether there's such a liquid: see checkTraitLiquids.) */
        parseSplash = v => {
            if (!isObj(v)) return null;
            const {liquid, ml, shares = [40, 60], hits = [100, 50], damage = null} = v,
                list = a => Array.isArray(a) && a.length > 0 && a.every(nonNeg);
            return typeof liquid === 'string' && !!liquid && pos(ml) && list(shares) && list(hits) && (damage === null || pkg.Damage.isMap(damage, natRange, {types:true})) &&
                Math.abs(shares.reduce((a, b) => a + b, 0) - 100) < 0.01 ? {liquid, ml, shares:[...shares], hits:[...hits], damage:structuredClone(damage)} : null;
        },
        
        /*  A trait's attack as the data has it (see above), made usable, or null if it
            isn't. */
        parseAttack = v => {
            if (!isObj(v)) return null;
            const {name, damage = v.splash ? {} : undefined, increment, minRange = 2, close = null, apCost = 1, cooldown = [1, 1], color = null} = v,
                splash = v.splash === undefined ? null : parseSplash(v.splash);
            return typeof name === 'string' && !!name && pkg.Damage.isMap(damage, natRange, {types:true}) && pos(increment) &&
                (v.splash === undefined || !!splash) &&
                nat(minRange) && minRange >= 1 && (close === null || Number.isFinite(close)) && pos(apCost) &&
                natRange(cooldown) && cooldown[0] >= 1 && (color === null || typeof color === 'string') ?
                {name, damage:structuredClone(damage), increment, minRange, close, apCost, cooldown:[...cooldown], color, splash} : null;
        },
        
        /*  A trait's leap as the data has it (see above), made usable, or null if it isn't. */
        parseLeap = v => {
            if (!isObj(v)) return null;
            const {name = 'leap', range, apCost = 1, cooldown = [1, 1]} = v;
            return typeof name === 'string' && !!name && nat(range) && range >= 1 && range <= 10 && pos(apCost) &&
                natRange(cooldown) && cooldown[0] >= 1 ? {name, range, apCost, cooldown:[...cooldown]} : null;
        },
        
        /*  A trait's eats as the data has it (see above), made usable, or null if it isn't. */
        parseEats = v => isObj(v) && Array.isArray(v.of) && v.of.length > 0 && v.of.every(id => typeof id === 'string' && !!id) && nat(v.smells) && nat(v.near) &&
            (v.mouthful === undefined || pos(v.mouthful)) &&
            (v.leaves === undefined || (isObj(v.leaves) && typeof v.leaves.item === 'string' && !!v.leaves.item && pos(v.leaves.grams))) &&
            (v.grows === undefined || (isObj(v.grows) && typeof v.grows.into === 'string' && !!v.grows.into && pos(v.grows.grams))) ?
            {of:[...v.of], smells:v.smells, near:v.near, mouthful:v.mouthful ?? null, grows:v.grows ? {into:v.grows.into, grams:v.grows.grams} : null,
                leaves:v.leaves ? {item:v.leaves.item, grams:v.leaves.grams} : null} : null,
        
        // Whether v is a list of skill ids, if given
        isSkillIds = v => v === undefined || (Array.isArray(v) && v.every(s => typeof s === 'string' && !!s)),
        
        /*  A trait as the data has it, made usable ({type (or null), resistance, armor,
            immunities (by damage type), each or null; ranged: whether any has a range;
            attrs: the bases and adjustments it gives, as the data has them (see above),
            {} for none; strikes, attack and leap (see above), each or null; what it can do
            (SUMS, 0 for none, FACTORS, null, and FLAGS); cost (0: it can't be bought),
            requires; boon (see Boons.parseBoon), or null; trained, favored: skill ids; traits:
            those it gives, a list}), or null if it isn't, saying why in at (a Problems: see
            Check.js). */
        parseTrait = (entry, id, at) => {
            const {resistance, armor, immunities} = entry,
                attack = entry.attack === undefined ? null : parseAttack(entry.attack),
                leap = entry.leap === undefined ? null : parseLeap(entry.leap),
                eats = entry.eats === undefined ? null : parseEats(entry.eats),
                boon = entry.boon === undefined ? null : pkg.parseBoon(entry.boon),
                items = pkg.Items.parseItemList(entry.items),
                ok = at.all(entry, [
                    ['items', !!items, 'should be ' + pkg.Items.parseItemList.says],
                    ['type', entry.type === undefined || entry.type === null || typeof entry.type === 'string',
                        'should be text, if given'],
                    ['trained', isSkillIds, 'should be a list of skill ids, if given'],
                    ['favored', isSkillIds, 'should be a list of skill ids, if given'],
                    ['traits', pkg.isTraitList],
                    // (Their old names: Maynard, 12-14)
                    ['statAdj', entry.statAdj === undefined, 'is "statsAdj" now'],
                    ['slotAdj', entry.slotAdj === undefined, 'is gone: what a creature carries is in what it wears or holds'],
                    ['resistance', isTypeMap(resistance, Number.isFinite), 'should be {damage type:n, or [min, max]}'],
                    ['armor', isTypeMap(armor, Number.isFinite), 'should be {damage type:n, or [min, max]}'],
                    ['immunities', isTypeMap(immunities, n => n >= 0 && n <= 100),
                        'should be {damage type:% (0 to 100), or [min, max]}'],
                    ['strikes', entry.strikes === undefined || pkg.Damage.isMap(entry.strikes, natRange, {types:true}),
                        'should be dice by damage type ({"shock":[1, 2]})'],
                    ['fists', entry.fists === undefined || pkg.Damage.isMap(entry.fists, natRange, {types:true}),
                        'should be dice by damage type ({"bludgeoning":[2, 6]})'],
                    ...SUMS.map(f => [f, entry[f] === undefined || (f === 'killAp' ? pos(entry[f]) : Number.isInteger(entry[f])),
                        'should be ' + (f === 'killAp' ? pos.says : 'a whole number') + ', if given']),
                    ...FACTORS.map(f => [f, entry[f] === undefined || pos(entry[f]), 'should be ' + pos.says + ', if given']),
                    ...FLAGS.map(f => [f, optBool]),
                    ['cost', entry.cost === undefined || (nat(entry.cost) && entry.cost > 0), 'should be a whole number, at least 1, if given'],
                    ['requires', pkg.isTraitRequires],
                    ['attack', entry.attack === undefined || !!attack,
                        'should be {name, damage, increment, minRange, close, apCost, cooldown, color}, as Traits.js says'],
                    ['leap', entry.leap === undefined || !!leap, 'should be {name, range (1 to 10), apCost, cooldown}, as Traits.js says'],
                    ['eats', entry.eats === undefined || !!eats, 'should be {of (materials\' ids, or "metal"), smells, near (hexes), mouthful (grams), grows:{into (an enemy\'s id), grams}, leaves:{item (its id), grams}}, as Traits.js says'],
                    ['corrodes', entry.corrodes === undefined || natRange(entry.corrodes), 'should be [least, most]'],
                    ['boon', entry.boon === undefined || !!boon, 'should be {skills:{id:n}, untrained, damage, hp, xp, share, traits:[ids]}, as Boons.js says'],
                    ...attrChecks(entry)
                ]);
            return ok ? {
                type:entry.type || null, trained:[...entry.trained ?? []], favored:[...entry.favored ?? []], items,
                traits:[...entry.traits ?? []],
                resistance:structuredClone(resistance ?? null), armor:structuredClone(armor ?? null),
                immunities:structuredClone(immunities ?? null), ranged:FIELDS.some(f => hasRange(entry[f])),
                strikes:structuredClone(entry.strikes ?? null), fists:structuredClone(entry.fists ?? null),
                ...Object.fromEntries([...SUMS.map(f => [f, entry[f] ?? 0]), ...FACTORS.map(f => [f, entry[f] ?? null]),
                    ...FLAGS.map(f => [f, entry[f] === true])]),
                cost:entry.cost ?? 0, requires:[...entry.requires ?? []], attack, leap, eats, boon,
                corrodes:entry.corrodes === undefined ? null : Array.isArray(entry.corrodes) ? [...entry.corrodes] : [entry.corrodes, entry.corrodes],
                attrs:Object.fromEntries([...BASES, ...ADJS].filter(f => entry[f] !== undefined)
                    .map(f => [f, structuredClone(entry[f])]))
            } : null;
        },
        
        /*  List (a list of traits: see above) as one step at a time, "id" or "-id": each
            named, and after it the traits it gives (theirs too, but not round a loop:
            see checkTraitLoops); one taken away, those it gives taken away, last first,
            then it, as many times as its dashes. */
        expand = (list, through = []) => {
            const out = [];
            for (const s of list ?? []) {
                const dashes = /^-*/.exec(s)[0].length, id = s.slice(dashes),
                    gives = pkg.traitById(id)?.traits,
                    inner = gives?.length && !through.includes(id) ? expand(gives, [...through, id]) : [];
                if (!dashes) {
                    out.push(id, ...inner);
                } else {
                    const undo = [...inner].reverse().map(x => x.startsWith('-') ? x.slice(1) : '-' + x);
                    for (let i = 0; i < dashes; i++) out.push(...undo, '-' + id);
                }
            }
            return out;
        },
        
        /*  Counts (a Map, id → n, in the order they came to be had) with list (a list of
            traits: see above) worked in, in order (never below 0: one taken away
            altogether is left out, and given again, comes last); returns counts. */
        countTraits = (counts, list) => {
            for (const s of expand(list)) {
                const minus = s.startsWith('-'), id = minus ? s.slice(1) : s,
                    n = Math.max(0, (counts.get(id) ?? 0) + (minus ? -1 : 1));
                if (n) {
                    counts.set(id, n);
                } else {
                    counts.delete(id);
                }
            }
            return counts;
        },
        
        // The ids of the traits there are with a count in counts, in its order
        idsOf = counts => [...counts].filter(([id, n]) => n > 0 && pkg.traitById(id)).map(([id]) => id),
        
        // piece → what's kept of its traits, and where they came from then (see keptOf)
        kept = new WeakMap();
    
    pkg.traits = new Subtypes('trait', parseTrait);
    
    /*  A trait as the data has it, made usable (see parseTrait): for backgrounds,
        traits of their own type (see Characters.js). */
    pkg.parseTrait = parseTrait;
    
    /*  A list of traits (see above) as one step at a time (see expand): "id" or "-id". */
    pkg.expandTraits = list => expand(list);
    
    /*  The trait with this id, of any type: a trait's, or a background's (one set of
        ids: see above), or undefined. */
    pkg.traitById = id => pkg.traits.get(id) ?? pkg.backgrounds?.get(id);
    
    /*  Leaves out (with an error) the traits and backgrounds that give themselves, by
        way of the traits they give (see above), and warns of ids that are both a trait
        and a background (the trait's wins). */
    pkg.checkTraitLoops = () => {
        const sets = [pkg.traits, pkg.backgrounds],
            bad = new Map(),    // id → why
            visit = (id, path) => {
                if (path.includes(id)) {
                    // (Each in the loop, said from it round)
                    const loop = path.slice(path.indexOf(id));
                    loop.forEach((l, i) => {
                        if (!bad.has(l)) bad.set(l, 'it gives itself, by way of ' + [...loop.slice(i), ...loop.slice(0, i), l].join(' > '));
                    });
                    return;
                }
                for (const s of pkg.traitById(id)?.traits ?? []) visit(s.replace(/^-*/, ''), [...path, id]);
            };
        for (const t of pkg.traits.list()) {
            if (pkg.backgrounds.get(t.id)) console.warn('Trait', t.id, 'is a background\'s id too: a trait and a background can\'t share one');
        }
        for (const set of sets) for (const t of set.list()) visit(t.id, []);
        for (const [id, why] of bad) {
            const set = sets.find(s => s.get(id));
            console.error('Bad ' + set.kind, id + ':', why);
            set.byId.delete(id);
        }
    };
    
    /*  Warns of the traits whose attack splashes a liquid there isn't (see above, "splash"),
        once they and the liquids are loaded, and takes the attack from them. */
    pkg.checkTraitLiquids = () => {
        for (const set of [pkg.traits, pkg.backgrounds]) {
            for (const t of set.list()) {
                const liquid = t.attack?.splash?.liquid;
                if (liquid && !pkg.liquids.isLiquidId(liquid)) {
                    console.warn(set.kind, t.id + ':', 'its attack splashes', liquid + ', which isn\'t a liquid');
                    t.attack = null;
                }
            }
        }
    };
    
    /*  What's wrong with the bases and adjustments (see above) entry gives (a trait or a
        species), as the entries for a Problems' all (see Check.js). */
    pkg.traitAttrChecks = attrChecks;
    
    /*  Whether v is a stat's range as the data has it: [min, max] or [min, base, max],
        whole numbers, at least 0, in order. */
    pkg.isStatRange = v => Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(nat) &&
        v.every((n, i) => !i || n >= v[i - 1]);
    
    /*  entry (a species as the data has it, its "extends" worked out, its bases and
        adjustments good: see traitAttrChecks) with those of its traits and of more's
        (lists of traits a creature of it has from elsewhere: its backgrounds', its
        profile's, its own) worked in (see above): the bases its traits give under its
        own (a later trait's over an earlier one's), more's over them; then every
        adjustment (its own too) added, to defaults' ({height, stat}) where
        nothing gives a base. Its adjustments are gone from what it gives. */
    pkg.composeAttrs = (entry, more = [], defaults) => {
        const own = countTraits(new Map(), entry.traits), all = new Map(own);
        for (const l of more) countTraits(all, l);
        const ids = idsOf(all),
            attrs = id => pkg.traitById(id).attrs,
            // (Under its own: its species' traits; over them: the rest)
            layers = [...ids.filter(id => own.has(id)).map(attrs), entry, ...ids.filter(id => !own.has(id)).map(attrs)],
            adjs = [entry, ...ids.map(attrs)],
            {heightAdj:_h, statsAdj:_st, ...out} = entry;
        for (const f of ['height', 'damage', 'attackSkill', 'corpse', 'doll', 'size']) {
            const from = layers.findLast(a => a[f] !== undefined);
            if (from) out[f] = from[f];
        }
        const stats = Object.assign({}, ...layers.map(a => a.stats ?? {}));
        if (Object.keys(stats).length) out.stats = stats;
        // (Adjustments: meters, to each end; to each of a stat's three)
        if (adjs.some(a => a.heightAdj !== undefined)) {
            const h = out.height ?? defaults.height, [short, tall] = Array.isArray(h) ? h : [h, h],
                [toShort, toTall] = adjs.reduce(([a, b], x) => (v => [a + v[0], b + v[1]])(
                    Array.isArray(x.heightAdj) ? x.heightAdj : [x.heightAdj ?? 0, x.heightAdj ?? 0]), [0, 0]);
            out.height = [meters(short + toShort), meters(tall + toTall)].sort((a, b) => a - b);
        }
        for (const s of STATS) {
            const by = adjs.map(a => a.statsAdj?.[s]).filter(v => v !== undefined).map(adjTriple);
            if (!by.length) continue;
            const [min, base, max] = statTriple(out.stats?.[s] ?? defaults.stat)
                    .map((n, i) => n + by.reduce((m, v) => m + v[i], 0)),
                low = Math.max(0, min), high = Math.max(low, max);
            out.stats = {...out.stats, [s]:[low, Math.min(high, Math.max(low, base)), high]};
        }
        return out;
    };
    
    /*  Whether v is a list of traits (see above), if given: ids, each after as many
        dashes as it likes. */
    pkg.isTraitList = Object.assign(v => v === undefined || (Array.isArray(v) &&
        v.every(s => typeof s === 'string' && /^-*[^-]/.test(s))), {says:'a list of trait ids ("-id" to take one away), if given'});
    
    /*  Warns of the traits a list (see above) names that there are none of, saying whose
        list it is. */
    pkg.warnTraits = (list, whose) => {
        for (const s of list ?? []) {
            const id = s.replace(/^-*/, '');
            if (!pkg.traitById(id)) console.warn(whose, 'names trait', id, 'which there is none of');
        }
    };
    
    pkg.Traits = new JS.Module('Traits', {
        /*  The lists of traits piece p's come from (see above), in order: its species',
            its backgrounds (each a trait), its profile's (an enemy's), its own. */
        traitLists: function(p) {
            return [
                pkg.species.get(p.species)?.traits,
                ...(p.backgrounds ?? []).map(b => [b.id]),
                p.owner === 'enemy' ? pkg.enemies.get(p.enemyId ?? 'creeper')?.traits : null,
                p.traits
            ].filter(l => l?.length);
        },
        
        /*  What's made of piece p's traits, each by what asks for it, the first time: {ids
            (see traitIds), template (see Characters.templateOf), boons (see
            Boons.boonsGiven), with and lends (by field: see traitsWith)}. It's kept for as
            long as they come from the same (see traitLists: each list of its own is made
            anew, not changed), and the data's the same. Asked for all the time, as nearly
            all of a piece goes by its traits: so nothing's made here to look it up. */
        keptOf: function(p) {
            const {traits, backgrounds, species, enemies} = pkg;
            let c = kept.get(p);
            if (!c || c.species !== p.species || c.owner !== p.owner || c.enemyId !== p.enemyId || c.backgrounds !== p.backgrounds || c.traits !== p.traits ||
                c.data[0] !== traits.byId || c.data[1] !== backgrounds.byId || c.data[2] !== species.byId || c.data[3] !== enemies.byId) {
                kept.set(p, c = {
                    species:p.species, owner:p.owner, enemyId:p.enemyId, backgrounds:p.backgrounds, traits:p.traits,
                    data:[traits.byId, backgrounds.byId, species.byId, enemies.byId],
                    ids:null, template:null, boons:null, with:{}, lends:{}
                });
            }
            return c;
        },
        
        /*  The ids of the traits piece p has (see above), each once, in the order it came
            to have them: those there are. (Kept: not to be changed.) */
        traitIds: function(p) {
            return this.keptOf(p).ids ??= Object.freeze(idsOf(this.traitLists(p).reduce(countTraits, new Map())));
        },
        
        /*  Whether piece p has the trait with this id (see traitIds). */
        hasTrait: function(p, id) {return this.traitIds(p).includes(id);},
        
        /*  The traits piece p has (see traitIds), each as the data has it with its
            values as they were rolled for p (see rolledTrait): [{id, name, description,
            resistance, ...}]. */
        traitsOf: function(p) {return this.traitIds(p).map(id => this.rolledTrait(p, id));},
        
        /*  The trait with this id, its values (see above) as they were rolled for piece p
            (rolled now, and kept, if they weren't). */
        rolledTrait: function(p, id) {
            const t = pkg.traitById(id);
            if (!t?.ranged) return t;
            let rolled = p.traitRolls?.[id];
            if (!rolled) {
                const rng = this.rngFor('trait', p.id, id);
                rolled = Object.fromEntries(FIELDS.map(f => [f, roll(t[f], rng)]));
                (p.traitRolls ??= {})[id] = rolled;
            }
            return {...t, ...rolled};
        },
        
        /*  Piece p's traits' values are rolled (see above), those that weren't. */
        rollTraits: function(p) {
            for (const id of this.traitIds(p)) this.rolledTrait(p, id);
        },
        
        /*  Piece p gains the trait with this id, as its own (if it has it already, it
            has it as it was); or loses one (see above: "-id" in its own list). Its stats
            go up or down as far as its base ones do (Maynard, 12-14: see changeTraits);
            gaining, it's trained in (and favors) what the traits it didn't have train
            (and favor: see traitSkills); losing, it keeps what it learned. */
        gainTrait: function(p, id) {
            const had = new Set(this.traitIds(p));
            this.changeTraits(p, () => {p.traits = [...p.traits ?? [], id];});
            const now = this.traitIds(p).filter(t => !had.has(t)), {trained, favored} = this.traitSkills(now);
            for (const t of now) this.rolledTrait(p, t);
            if (p.skills) {
                for (const s of trained) this.trainSkill(p, s);
                for (const s of favored) this.favorSkill(p, s);
            }
        },
        loseTrait: function(p, id) {this.changeTraits(p, () => {p.traits = [...p.traits ?? [], '-' + id];});},
        
        /*  Piece p's traits change as change() changes them: each of its stats goes up or
            down as far as its base one does (Maynard, 12-14: a Ring of Strength's
            statsAdj {"str":[0, 2, 2]}, worn, 2 more str, and 2 more at most; taken off,
            2 less), so it's as if it had started with them (see Characters.templateOf;
            its creation points and stat points stay on top), its max HP and its needs
            following (see Combat.changeStats). */
        changeTraits: function(p, change) {
            const was = this.templateOf(p).base, had = this.traitIds(p);
            change();
            const now = this.templateOf(p).base, has = this.traitIds(p);
            this.changeStats(p, Object.fromEntries(STATS.map(s => [s, (now[s] ?? 0) - (was[s] ?? 0)])));
            // (What's innate comes and goes with its trait: see bodyItems)
            if (p.body) {
                const gone = new Set(had.filter(id => !has.includes(id)));
                p.body.inventory.items = p.body.inventory.items.filter(it => !gone.has(it.fromTrait));
                for (const id of has.filter(id => !had.includes(id))) this.bodyItems(p, id);
                // (What was equipped on what's gone, or on a doll it no longer has, isn't)
                this.tidySlots(p);
            }
        },
        
        /*  Piece p's body (see Bodies.js) gets what's innate (see ItemKinds.js) of what the
            trait with this id gives (see above), each marked as its (fromTrait), that it
            goes with, and equipped where there's a slot free for it (see Dolls.js: claws
            in a hand's "hand.*"; nowhere, if there's none). Of every trait it has, without
            an id. */
        bodyItems: function(p, id = null) {
            for (const t of id ? [id] : this.traitIds(p)) {
                const items = pkg.traitById(t)?.items ?? [];
                if (!items.length) continue;
                const held = {inventory:{items:[]}};
                this.rollItems(held, items, this.rngFor('innate', p.id, t));
                for (const it of held.inventory.items) {
                    if (!this.itemKind(it).innate) continue;
                    it.fromTrait = t;
                    p.body.inventory.items.push(it);
                    const place = this.placeFor(p, it);
                    if (place) it.at = place.slots.map(s => s.ref);
                }
            }
        },
        
        /*  The traits a creature of the species with this id has from it (see above), as
            the data has them (ranges and all): [{id, name, description, ...}]. For
            describing the species. */
        speciesTraits: function(speciesId) {
            return this.traitIdsIn([pkg.species.get(speciesId)?.traits]).map(pkg.traitById);
        },
        
        /*  The ids of the traits these lists (see above) come to, in order, each once. */
        traitIdsIn: function(lists) {
            const counts = new Map();
            for (const l of lists) countTraits(counts, l);
            return idsOf(counts);
        },
        
        /*  What the traits with these ids train and favor, and the species with speciesId, if
            given (see Characters.js): {trained:Set, favored:Set} of skill ids (favored ones are
            trained too). */
        traitSkills: function(ids, speciesId = null) {
            const trained = new Set(), favored = new Set();
            for (const t of [pkg.species.get(speciesId), ...ids.map(pkg.traitById)]) {
                for (const s of t?.trained ?? []) trained.add(s);
                for (const s of t?.favored ?? []) {
                    trained.add(s);
                    favored.add(s);
                }
            }
            return {trained, favored};
        },
        
        /*  The traits piece p has as it stands that give field (one of those it does something
            with as it's done: strikes, fists, eats, corrodes, SUMS, FACTORS or FLAGS, see
            above), as the data has them: its own, and those lent to it by whoever leads it,
            near enough (see Boons.js), each once. */
        traitsWith: function(p, field) {
            const own = this.keptOf(p).with[field] ??= this.traitIds(p).map(pkg.traitById).filter(t => t[field]);
            let lent = null;
            for (let a = p.parentId ? this.parent(p) : null; a; a = this.parent(a)) {
                const lends = this.keptOf(a).lends[field] ??= pkg.boonTraits(this.boonsGiven(a)).map(pkg.traitById).filter(t => t?.[field]);
                // (Whether it's near enough last, as it's the most work)
                if (lends.some(t => !own.includes(t) && !lent?.includes(t)) && this.boonSize(a) > 0 && this.inBoonRange(a, p)) {
                    lent = [...new Set([...lent ?? [], ...lends.filter(t => !own.includes(t))])];
                }
            }
            return lent ? [...own, ...lent] : own;
        },
        
        /*  What piece p's traits (see traitsWith) come to for field: added up (one of SUMS),
            multiplied (one of FACTORS), or whether any has it (one of FLAGS). */
        traitSum: function(p, field) {return this.traitsWith(p, field).reduce((n, t) => n + t[field], 0);},
        traitTimes: function(p, field) {return this.traitsWith(p, field).reduce((n, t) => n * t[field], 1);},
        traitHas: function(p, field) {return this.traitsWith(p, field).length > 0;},
        
        /*  The attacks of its own piece p has past the cells next to it, its traits' (see
            above): [{id (the trait's), cost (what it costs: its apCost's points, in
            hundredths, see Combat.costing), name, damage...}]. */
        innateAttacks: function(p) {
            return this.traitIds(p).map(id => [id, pkg.traitById(id).attack]).filter(([, a]) => a)
                .map(([id, a]) => ({id, cost:this.costing(a.apCost * AP_UNIT), ...a}));
        },
        
        /*  Whether piece p's own attack with this id (see innateAttacks) is ready: it hasn't
            used it, or it has been its cooldown's turns. */
        innateReady: function(p, id) {return !(this.turn < (p.cooldowns?.[id] ?? 0));},
        
        /*  Piece p has used its own attack a (see innateAttacks): it isn't ready again for
            some of its cooldown's turns. */
        useInnate: function(p, a) {
            (p.cooldowns ??= {})[a.id] = this.turn + rollBetween(...a.cooldown, () => this.combatRoll());
        },
        
        /*  Piece p's leap (see above), {id (for its cooldown: see innateReady, useInnate), cost
            (in hundredths), name, range, cooldown...}: its traits' that goes furthest; null
            without one. */
        leapOf: function(p) {
            let best = null;
            for (const id of this.traitIds(p)) {
                const leap = pkg.traitById(id).leap;
                if (leap && !(best?.range >= leap.range)) best = {id:id + ':leap', cost:this.costing(leap.apCost * AP_UNIT), ...leap};
            }
            return best;
        },
        
        /*  What piece p's traits give, by damage type, for field (resistance, armor,
            immunities: see above): [maps]. */
        traitMaps: function(p, field) {return this.traitsOf(p).map(t => t[field]).filter(Boolean);}
    });
})(hc);
