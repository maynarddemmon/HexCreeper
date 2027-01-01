/*  Preferences and map rules.
    
    Preferences are the player's, for the whole app (whether pieces' moves are animated,
    the follow margin, whether the combat log shows), and stand in for hc.cfg's values. They're
    shown in Settings and saved in the browser (hc.prefs, {id:value}, only those changed from
    the default).
    
    Map rules are gameplay values, declared here (RULES: each's type and range) with their
    defaults in rules.json5's "rules" (only there: it must have every one), that a map can
    set: its file's "rules", {id:value}. A game has all of them, its map's over the
    defaults, in game.gameMap.rules. They're never shown to the player. (They're tuned in code,
    or by a map for some special effect of its own.) What a map's tiles and enemies are like is
    up to its components' attrs instead (see MapComponent.js).
    
    A formula rule's variables, the names it can use, are declared with it, and only there:
    the code works one out by its id, giving values for them (evaluateRule, and Game.rule
    for the current map's: game.rule('wearChance', {chance, hard, own, solid, tool})). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        
        {
            isObj, STORAGE_KEYS,
            attrs:{num, bool, choice, expr, exprTable, numTable, normalize, resolve, evaluate, evaluateTable},
            cfg,
            STATS, NEEDS, VAR_LEVEL, VAR_XP, STAT_VARS
        } = pkg,
        
        // A map rule (see RULES): a number (between min and max, by step), a formula of
        // the variables names, or formulas for each of keys (see Attrs.js). Their defaults
        // are rules.json5's.
        rnum = (id, min, max, step) => num(id, undefined, min, max, step),
        rexpr = (id, names) => expr(id, undefined, names),
        rexprTable = (id, keys, names) => exprTable(id, undefined, keys, names),
        
        // The variables of rules that share them (each rule's own are given with it, in
        // RULES; most rules' are STAT_VARS, a piece's level and stats). A piece's level and
        // stats, and a skill's level and value (skill, value): an attack's accuracy and
        // damage bonus rules' (see Skills.attackRule), and firstAidBonus's.
        SKILL_USE_VARS = [...STAT_VARS, 'skill', 'value'],
        // The sleep rules' (see Needs.sleepRule): a piece's level and stats, and its
        // fatigue, in points
        SLEEP_VARS = [...STAT_VARS, 'fatigue', 'lowerFatigue', 'upperFatigue'],
        // The cooldown rules' (see Needs.startCooldowns): a piece's level and stats, and the
        // turns it rested and slept
        COOLDOWN_VARS = [...STAT_VARS, 'restTurns', 'sleepTurns'],
        // The climb rules' (see Terrain.js: Heights): the meters a step climbs up, or down
        // (one of them 0)
        CLIMB_VARS = ['up', 'down'],
        // The critChance and fumbleChance rules' (see Combat.critOdds): the hit chance (in %),
        // and the attacker's luck less its target's (-100 to 100)
        CRIT_VARS = ['chance', 'luck'],
        // The boonSize and boonRange rules' (see Boons.js): the leader's level and stats, and
        // its rank
        BOON_VARS = [...STAT_VARS, 'rank'],
        // The wornArmorBonus and wornDefenseBonus rules': a skill's level
        WORN_VARS = ['skill'],
        // The wadeCost and swimCost rules': how deep the liquid is, a share of the piece's
        // height
        WADE_VARS = ['depth'],
        // The interactUp and interactDown rules' (see Terrain.reachOf): how tall a piece is,
        // in meters
        INTERACT_VARS = ['height'],
        
        /*  Each need's rules (see Needs.js): its bounds (minThirst, lowerThirst,
            upperThirst, maxThirst), its ticks (thirstTurnTick, thirstApTick), what it does
            low and high (thirstLowAPRecovery, thirstHighAPRecovery, thirstLowHp, thirstHighHp;
            thirstLowStats, thirstHighStats: each a formula for every stat, or
            {stat:formula} for some) and how much more at its min (thirstMinMultiplier). */
        NEED_RULES = NEEDS.flatMap(need => {
            const Need = pkg.capitalize(need);
            return [
                ...['min', 'lower', 'upper', 'max'].map(k => rexpr(k + Need, STAT_VARS)),
                ...['TurnTick', 'ApTick', 'LowAPRecovery', 'HighAPRecovery', 'LowHp', 'HighHp']
                    .map(k => rexpr(need + k, STAT_VARS)),
                ...['LowStats', 'HighStats'].map(k => rexprTable(need + k, STATS, STAT_VARS)),
                rexpr(need + 'MinMultiplier', STAT_VARS)
            ];
        }),
        
        PREFS_KEY = STORAGE_KEYS.prefs,
        
        GROUP_PIECES = 'pieces',
        GROUP_DISPLAY = 'display',
        
        UNITS = ['metric', 'imperial'], // what weights, volumes and depths can be shown in (see hc.cfg.UNITS)
        
        // An attr (see Attrs.js) that edits obj[prop], with obj[prop] as its default.
        onto = (obj, prop, make, id, ...rest) => ({...make(id, obj[prop], ...rest), obj, prop}),
        
        // A preference: shown in Settings, in a group, with a label (setting-<id>).
        pref = (group, def) => ({...def, group, label:i18n('setting-' + def.id)}),
        
        /*  Every preference. The SettingsDialog builds its UI from this list, so adding one
            here is enough to make it appear there. */
        PREFERENCES = [
            pref(GROUP_PIECES, onto(cfg.AUTO_EAT, 'eat', num, 'autoEat', 0, 75)),
            pref(GROUP_PIECES, onto(cfg.AUTO_EAT, 'drink', num, 'autoDrink', 0, 75)),
            pref(GROUP_DISPLAY, onto(cfg.ANIM, 'on', bool, 'animate')),
            pref(GROUP_DISPLAY, onto(cfg.ANIM, 'speed', num, 'animSpeed', 25, 200)),
            pref(GROUP_DISPLAY, onto(cfg, 'FOLLOW_MARGIN', num, 'followMargin', 5, 45)),
            pref(GROUP_DISPLAY, onto(cfg, 'COMBAT_LOG', bool, 'combatLog')),
            pref(GROUP_DISPLAY, onto(cfg, 'ACT_AT_ONCE', bool, 'actAtOnce')),
            pref(GROUP_DISPLAY, onto(cfg.SHADOW, 'on', bool, 'shadows')),
            pref(GROUP_DISPLAY, onto(cfg, 'DARKNESS', num, 'darkness', 0, 100)),
            pref(GROUP_DISPLAY, onto(cfg.BUBBLES, 'on', bool, 'bubbles')),
            pref(GROUP_DISPLAY, onto(cfg, 'UNITS', choice, 'units',
                () => UNITS.map(value => ({value, label:i18n('units-' + value)}))))
        ],
        
        GROUPS = [GROUP_PIECES, GROUP_DISPLAY].map(id => ({
            id, label:i18n('settings-group-' + id), definitions:PREFERENCES.filter(def => def.group === id)
        })),
        
        /*  Every map rule (their defaults are rules.json5's: see above). A piece's rank =
            max(rankBase, 1 + the lower of its two highest-ranked children's) (a missing child
            counts as 0, so a piece needs two children to rank up). */
        RULES = [
            rexpr('visionRadius', STAT_VARS), // how far a piece of yours sees, of its stats (see Sight.visionOf)
            // How far off a cell can be seen, of how far who's looking sees (vision) and how light
            // it is there, 0 to 1 (light: see Light.js)
            rexpr('sightReach', ['vision', 'light']),
            // How far an unaware enemy sees your pieces, of its stats; how likely (in %) it is
            // to notice one in a turn, of how many hexes off it is (distance), how far it sees
            // (range), its level, and your piece's Stealth's value (stealth); and the XP
            // Stealth earns for getting a step nearer unnoticed, of that chance (see
            // Stealth.js: Maynard, 12-27)
            rexpr('perceptionRadius', STAT_VARS),
            rexpr('noticeChance', ['distance', 'range', 'stealth', VAR_LEVEL]),
            rexpr('stealthXp', ['chance']),
            // How stealthy an enemy that's lurking is to one of yours, for noticeChance, of its
            // Stealth and your piece's Perception; and the XP that earns for spotting one, of how
            // likely it was (see Stealth.js: Maynard, 12-31)
            rexpr('hiddenFrom', ['stealth', 'perception']),
            rexpr('spotXp', ['chance']),
            // How likely (in %) a piece is to find what's hidden (see Secrets.js: Maynard, 12-31)
            rexpr('searchChance', ['perception', 'difficulty', 'distance', 'light', 'searching']),
            rexpr('pickPocketDifficulty', STAT_VARS),
            rnum('rankBase', 1, 10),        // the rank of a piece without two children (see Boons.js)
            // Character creation (see Characters.characterProblem): the stat points a character
            // starts with, and how far a stat can go below and above its species' base value.
            rnum('creationPoints', 0, 30),
            rnum('creationNegAdj', 0, 15),
            rnum('creationPosAdj', 0, 15),
            // What raising a stat to newValue costs, of base (see Combat.statPointCost)
            rexpr('statCost', ['newValue', 'base']),
            // Combat and action points (see Combat.js). Formulas of a piece's level and stats
            // (STAT_VARS), rounded down, but the hit chance, of accuracy and defense, the
            // damage roll, and action points and xp (kept in hundredths).
            rexpr('maxHp', STAT_VARS),
            // HP's other bounds (see Vitals.js): its min, in points, and its lower and upper,
            // fractions of its max (of a piece's level and its own stats).
            rexpr('minHp', STAT_VARS),
            rexpr('lowerHp', STAT_VARS),
            rexpr('upperHp', STAT_VARS),
            // Accuracy and damage bonuses are of the attack's skill too (see Skills.attackRule),
            // and defense of the piece's Dodge (see Attacks.defenseOf)
            rexpr('meleeAccuracy', SKILL_USE_VARS),
            rexpr('defense', [...STAT_VARS, 'dodge']), // (and its Dodge's value)
            rexpr('hitChance', ['accuracy', 'defense']),
            rnum('hitMin', 0, 100),
            rnum('hitMax', 0, 100),
            // What standing above its target adds to accuracy (see Combat.hitChance), of the
            // meters an attacker stands above its target (below: negative)
            rexpr('highGround', ['height']),
            // How far up or down a melee attack reaches (see Attacks.meleeReaches), of the
            // most hexes a piece's melee reaches (its weapon's; 1 without one), and how tall it
            // is, in meters
            rexpr('meleeHeightReach', ['reach', 'height']),
            // What a reach weapon loses, crowded (see Attacks.reachCrowdingAdj), of the
            // attacker's accuracy (skill), its skill's value with what it adds
            rexpr('reachCrowdingPenalty', ['skill']),
            // Prone (see Prone.js): what an attack from prone loses (of the attacker's
            // accuracy, skill), and what lying prone adds to defense against melee, and
            // against throws and shots
            rexpr('proneAttackPenalty', ['skill']),
            rnum('proneMeleeDefense', -100, 100),
            rnum('proneRangedDefense', -100, 100),
            // Flanking (see Combat.flanking): what each hostile piece next to a piece takes
            // from its defense, when there are two or more: all side by side, two with a
            // cell between them, or two on opposite sides.
            rnum('flankAdjacent', 0, 100, 0.5),
            rnum('flankSplit', 0, 100, 0.5),
            rnum('flankOpposite', 0, 100, 0.5),
            // A roll of a damage range (see Combat.rollRange), of its min and max and two rolls
            // (0 to 1)
            rexpr('damageRoll', ['min', 'max', 'roll', 'roll2']),
            // Critical hits and fumbles (see Combat.critOdds, fumble): how likely each is (in
            // %, of the hit chance and luck), and how likely each thing a fumble does is
            rexpr('critChance', CRIT_VARS),
            rexpr('fumbleChance', CRIT_VARS),
            rnum('fumbleOffBalance', 0, 100),
            rnum('fumbleDrop', 0, 100),
            rnum('fumbleBreak', 0, 100),
            rnum('fumbleWear', 0, 100),
            // What wears an item (see Durability.js): the wearChance rule's chance (%) a blow
            // wears it, of its kind's chance (%), the DR of what it hit (hard) and its own
            // material's hardness (own), whether that's a wall or floor (solid), and its
            // digging tool's work (tool: each 1 or 0); and the wearLoss rule's of a roll of its
            // kind's loss (loss), those, and whether it's a fumble (fumble)
            rexpr('wearChance', ['chance', 'hard', 'own', 'solid', 'tool']),
            rexpr('wearLoss', ['loss', 'solid', 'tool', 'fumble']),
            // How a blow on a chest harms what's in it (see Durability.jarInside), in %: of the
            // HP it lost (dealt) of all it has (hp), its hardness (hard), that of what's in it
            // (own), and whether that wears (wears: 1 or 0)
            rexpr('jarHarm', ['dealt', 'hp', 'hard', 'own', 'wears']),
            rexpr('damageBonus', SKILL_USE_VARS),
            rexpr('penetrationBonus', STAT_VARS),
            // Reach, throws and shots (see Attacks.js): their accuracy and damage bonus,
            // how many increments far a piece throws, what each increment past the first
            // takes from accuracy (of rangeIncrement), what each piece in the way does, and
            // how likely (%) ammo is to break
            rexpr('thrownAccuracy', SKILL_USE_VARS),
            rexpr('rangedAccuracy', SKILL_USE_VARS),
            rexpr('thrownDamageBonus', SKILL_USE_VARS),
            rexpr('rangedDamageBonus', SKILL_USE_VARS),
            rexpr('throwIncrements', STAT_VARS),
            rexpr('rangePenalty', ['rangeIncrement']),
            rexpr('pieceInLine', STAT_VARS),
            rexpr('ammoBreak', STAT_VARS),
            // How far a missed throw lands from its target, hexes, of how much it missed by
            // (see Attacks.strayCell)
            rexpr('throwStray', ['missBy']),
            // What's taken from accuracy (or defense) when a piece's stats are outside what
            // its equipment requires (see Equipment.misfitOf), of misfit, how many points
            rexpr('misfitPenalty', ['misfit']),
            rexpr('xpToLevel', STAT_VARS),
            rexpr('xpValue', STAT_VARS),
            rexpr('traitPointsPerLevel', STAT_VARS), // trait points, likewise (see TraitPoints.js)
            rexpr('statPointsPerLevel', STAT_VARS), // stat points to spend, at each level up (of the new level)
            // A killer's xp from a multi-kill (see Skills.js), of the xp the kills got it (in
            // points), how many there were (killCount), and its level
            rexpr('multiKillBonusXP', [VAR_XP, 'killCount', VAR_LEVEL]),
            // What a leader's boons are times, and how far they reach, in hexes (see Boons.js)
            rexpr('boonSize', BOON_VARS),
            rexpr('boonRange', BOON_VARS),
            // Followers (see Recruits.js): the most you can have, what one costs to hire, how
            // likely it is to be talked into it, what failing to costs and how long till it
            // can be tried again
            rexpr('followersMost', STAT_VARS),
            rexpr('hirePrice', [VAR_LEVEL, 'attitude', 'haggle']),
            rexpr('mendPrice', ['value', 'worth', 'durability', 'haggle']),
            rexpr('makePrice', ['value', 'worth', 'haggle']),
            rexpr('persuadeChance', [VAR_LEVEL, 'attitude', 'cha', 'skill', 'value']),
            rnum('persuadeFailure', 0, 20),
            rnum('persuadeCooldown', 0, 100000),
            // Skills (see Skills.js): the XP a level takes, the level a trained skill starts
            // at, a skill's value, what untrained and favored skills get of what they earn,
            // an enemy's xp shares (damage, defend, kill), and what stopping an attack pays.
            rexpr('skillLevelXp', [VAR_LEVEL]), // (of a skill's level)
            rnum('trainedStartLevel', 0, 100),
            // (Of its level, skill; what a piece's stats add, its ability; and what the
            // situation adds, modifiers: see Skills.skillValue)
            rexpr('baseSkillValue', ['skill', 'ability', 'modifiers']),
            rnum('xpMultiplierUntrained', 0, 10, 0.01),
            rnum('xpMultiplierFavored', 0, 10, 0.01),
            rnum('xpDamageShare', 0, 1, 0.01),
            rnum('xpDefendShare', 0, 1, 0.01),
            rnum('xpKillShare', 0, 1, 0.01),
            rexpr('xpDefendStep', ['stopped']), // (of how much of an attack was stopped, 0 to 1)
            // What untrained use takes off a skill's level, {skill:n} (0 for one not given), and
            // what skill with what's worn adds to armor and defense (see Skills.wornBonus)
            numTable('untrainedPenalties', undefined, -100, 0),
            rexpr('wornArmorBonus', WORN_VARS),
            rexpr('wornDefenseBonus', WORN_VARS),
            // Skill points (see Skills.spendSkillPoints): how many each level up gives (of the
            // new level), the most a skill can have bought (of its level from XP), what
            // training one costs (unless it says), and how many a piece can favor (of how many
            // it favored when made, and its level)
            rexpr('skillPointsPerLevel', STAT_VARS),
            rexpr('skillBoughtMax', ['earned']), // (of a skill's level from its XP)
            rnum('skillTrainCost', 0, 100),
            rexpr('favoredSkillsByLevel', ['base', VAR_LEVEL]), // (of how many it favored when made)
            // Skill checks (see SkillUses.js): the chance (of the skill's value and the task's
            // difficulty), kept from min to max, and the XP a check earns (of those, and
            // whether it succeeded: 1 or 0); First Aid's difficulty (of the wound's amount, and
            // whether it's critical: 1 or 0) and what it heals, and how much of that (%)
            // without it; how likely (%) a lock pick is to break, each try (of Lockpicking's
            // level)
            rexpr('skillCheck', ['value', 'difficulty']),
            rnum('skillCheckMin', 0, 100),
            rnum('skillCheckMax', 0, 100),
            rexpr('useXp', ['difficulty', 'value', 'success']),
            rexpr('firstAidDifficulty', ['amount', 'crit']),
            rexpr('firstAidBonus', SKILL_USE_VARS),
            rnum('untrainedBandaging', 0, 100),
            rexpr('lockPickBreak', ['skill']),
            // Lighting a fire (see Lighting.js), of how readily what's lit catches (0 to 1)
            rexpr('lightDifficulty', ['catches']),
            // Cooking (see Cooking.js), of the food's own difficulty and the fire's heat (%)
            rexpr('cookDifficulty', ['difficulty', 'heat']),
            // Trade (see Trade.js): what buying costs and selling fetches (of what it's worth,
            // and Haggle's value), and the XP a trade earns (of its price)
            rexpr('buyPrice', ['value', 'haggle']),
            rexpr('sellPrice', ['value', 'haggle']),
            rexpr('haggleXp', ['price']),
            rexpr('apPool', STAT_VARS),
            rexpr('apRecovery', STAT_VARS),
            rexpr('apInitiative', STAT_VARS),
            rexpr('actionCost', STAT_VARS),
            // Heights (see Terrain.js): the most a step goes up or down that isn't a climb (in
            // meters, of how tall the piece is), what climbing multiplies a step's cost by,
            // how hard a climb is (a Climbing check's difficulty), how many turns it exhausts
            // the climber for, how much of a failed climb's height it falls (of miss, how far
            // its d100 roll was over its chance: see SkillUses.fallHeight), what a fall does
            // (HP, of the meters fallen), and how much of that the liquid fallen into takes off
            // (of how deep it is, m, and its density, water 1: see Swimming.fallCushion)
            rexpr('stepHeight', ['height']),
            rexpr('climbCost', CLIMB_VARS),
            rexpr('climbDifficulty', CLIMB_VARS),
            rexpr('climbExhaustion', CLIMB_VARS),
            rexpr('climbFallShare', ['miss']),
            rexpr('fallDamage', ['height']),
            rexpr('fallCushion', ['depth', 'density']),
            // Wading: the deepest liquid (a share of a piece's height) it wades through, and
            // what a step into liquid costs, times its surface's (see Swimming.wadeFactor)
            rnum('wadeDepth', 0, 1, 0.05),
            rexpr('wadeCost', WADE_VARS),
            // Swimming: the check's difficulty (of the depth, as for wading, and the share of
            // its most the piece carries, load), and a step's cost (see Swimming.swimStep)
            rexpr('swimDifficulty', ['depth', 'load']),
            rexpr('swimCost', WADE_VARS),
            // Diving for what's sunk (see Swimming.dive): the check's difficulty, of how far
            // below where it floats the bottom is (down, m), and load
            rexpr('diveDifficulty', ['down', 'load']),
            // What a Strong Swimmer's attack from the water loses, of its accuracy, skill (see
            // Swimming.swimHinders)
            rexpr('swimAttackPenalty', ['skill']),
            // How deep a current has to be (m) for what floats on it to drift (see
            // Swimming.drift)
            rnum('driftDepth', 0, 10, 0.05),
            // A current: how fast it runs, cells a turn (of rate, how fast the flow moves the
            // liquid: what runs through a cell over how deep it is: see Swimming.currentSpeed);
            // the chance a turn it pushes a piece a cell (no more than how fast it runs: of the
            // depth, as for wading, its speed, the liquid's density, water 1, and flow, how
            // runny, water 1, and how much the piece weighs, kg, with what it carries), and
            // the least share of its height it's in and the least speed (cells a turn) it
            // takes (see Swimming.currentStep)
            rexpr('currentSpeed', ['rate']),
            rexpr('currentPush', ['depth', 'speed', 'density', 'flow', 'weight']),
            rnum('currentPushDepth', 0, 1, 0.05),
            rnum('currentPushSpeed', 0, 10, 0.01),
            // At the brink (a current running into a hole: see Swimming.currentOn), the push,
            // of speed, density, flow and weight, at any depth
            rexpr('currentBrinkPush', ['speed', 'density', 'flow', 'weight']),
            rnum('currentBrinkLeast', 0, 1000, 0.1), // (the least that has to run there, mm a turn)
            // How far (meters) a cell's ground must drop below a spill's for the spill to hold
            // no more than its film toward it, not all its full (see Flow.js)
            rnum('spillHoldDrop', 0, 10, 0.05),
            // How much liquid (mL) a piece carries out of where it walks (see
            // Movement.pickUpTrack), of the liquid lying there (mL) and how tall it is (m)
            rexpr('trackedLiquid', ['ml', 'height']),
            // How high a piece's eyes are (meters: see Sight.js), of how tall it is (meters),
            // and how far its hands reach up and down (meters: see Terrain.reachOf)
            rexpr('eyeHeight', ['height']),
            rexpr('interactUp', INTERACT_VARS),
            rexpr('interactDown', INTERACT_VARS),
            // Slipping and prone (see Prone.js): the thinnest and the deepest film of liquid
            // (mm) a step slips on, the chance (%) it does (of the cell's slip, and the piece's
            // stats), how tall a piece is prone (a share of its height), what it gets back of
            // its recovery having crawled, and what standing up and lying down cost (action
            // points)
            rnum('slipMinDepth', 0, 1000, 0.01),
            rnum('slipMaxDepth', 0, 1000, 0.1),
            rexpr('slipChance', [...STAT_VARS, 'slip']),
            rnum('proneHeight', 0.05, 1, 0.01),
            // Pushing and pulling a fixture (see Hauling.js): the chance (%), of the piece's stats, how
            // much it weighs with what's in it (kg), how far up it goes (m), how slick it is there, and
            // whether it's pulled (pull, 1 or 0)
            rexpr('haulChance', [...STAT_VARS, 'weight', 'up', 'slip', 'pull']),
            // Slides (see Slides.js), in degrees: how many each point of how slick it is adds,
            // the least anything slides at, the steepest that does no harm, and the steepest
            // that isn't a fall; how many hexes a turn it's slid down (of degrees), and how hard
            // coming down a steep one unhurt is (of its own degrees, and what slick adds)
            rnum('slideSlip', 0, 10, 0.1),
            rnum('slideLeast', 0, 90),
            rnum('slideHurts', 0, 90),
            rnum('slideFalls', 0, 90),
            // (And how many turns' ends a piece that's climbed up one holds on for, its own counted)
            rnum('slideHolds', 1, 100),
            rexpr('slideHexes', ['degrees']),
            rexpr('slideDifficulty', ['degrees', 'slip']),
            // Knocked back (see Knockback.js): how many cells (rounded), of those its damage
            // type knocks (cells, rolled) and how much it weighs (kg, with what it carries),
            // the chance (%) it stands firm instead, of its stats and how far it would go (cells),
            // and the chance (%) it ends up prone, of how many it went, and how far it fell (m)
            rexpr('knockBack', ['cells', 'weight']),
            rexpr('knockResist', [...STAT_VARS, 'cells']),
            rexpr('knockProne', ['cells', 'drop']),
            // Steady winds (see Winds.js): what a step costs, as a multiple, of how much it's
            // along the wind (along: 1 straight along it, -1 straight against), and what's added
            // to a shot's or a throw's accuracy, of how many cells of wind it goes through, by how
            // much each blows across it and against it (across, against)
            rexpr('windStep', ['along']),
            rexpr('windShot', ['across', 'against']),
            rnum('crawlAPRecovery', 0, 1, 0.01),
            rexpr('standUpCost', STAT_VARS),
            rexpr('layDownCost', STAT_VARS),
            rexpr('jumpExhaustion', STAT_VARS),
            // (How tall a thing a piece can jump over, m, of how tall it is: see Terrain.jumpHeightOf)
            rexpr('jumpHeight', [...STAT_VARS, 'height']),
            // Vaulting, with a pole (see Vaulting.js): how many times as high a step takes no
            // climb, how many hexes further it jumps, and how many times as high, and the turns
            // before it can again
            rnum('vaultStep', 1, 10, 0.5),
            rnum('vaultFar', 0, 5),
            rnum('vaultOver', 1, 10, 0.5),
            rnum('vaultRefresh', 0, 100),
            rexpr('rallyCost', STAT_VARS),
            rexpr('takeCost', STAT_VARS),
            rexpr('dropCost', STAT_VARS),
            rexpr('transferCost', STAT_VARS),
            rexpr('equipCost', STAT_VARS),
            // (Added to an action's, to throw something that's packed: see Attacks.throwCost)
            rexpr('unpackCost', STAT_VARS),
            rexpr('consumeCost', STAT_VARS),
            rexpr('fillCost', STAT_VARS),
            rexpr('pourCost', STAT_VARS),
            rexpr('soakCost', STAT_VARS),
            rexpr('wringCost', STAT_VARS),
            // How much of what it can hold an absorbent lying in a liquid soaks up a turn, and
            // of what it holds, changes with it (see Absorbents.steepSoaked)
            rnum('soakRate', 0, 1, 0.05),
            rexpr('shovelCost', STAT_VARS),
            rexpr('repairCost', STAT_VARS),
            // Praying (see Prayer.js: Maynard, 12-20): what it costs (action points), how
            // long the piece focuses after, and how much more fatigue it loses a turn while it
            // does
            rexpr('prayCost', STAT_VARS),
            rnum('prayFocusTurns', 0, 1000),
            rexpr('focusingEffectFatigue', STAT_VARS),
            // Thirst, hunger and fatigue (see NEED_RULES), and how much more drinking and
            // eating do the emptier thirst and hunger are (see Needs.consumedGain)
            ...NEED_RULES,
            rnum('consumptionBenefitFactor', 0, 100, 0.1),
            // Rest (see Needs.js): settling's turns, then resting's, and what resting adds to
            // fatigue each turn
            rnum('settleTurns', 1, 1000),
            rnum('restTurns', 1, 1000),
            rexpr('restingEffectFatigue', STAT_VARS),
            // Weariness and sleep (see Needs.js): the share of fatigue's ticks that builds up
            // as weariness; nodding off's turns, sleeping's, and what sleeping adds to fatigue
            // and takes off weariness each turn; and how fast thirst and hunger go asleep
            rexpr('fatigueWeariness', STAT_VARS),
            rexpr('nodOffTurns', SLEEP_VARS),
            rnum('sleepTurns', 1, 10000),
            rexpr('sleepingEffectFatigue', SLEEP_VARS),
            rexpr('sleepingEffectWeariness', SLEEP_VARS),
            rexpr('sleepingNeedsFactor', STAT_VARS),
            // How long a piece is restless after resting, and wakeful after sleeping: of the
            // turns it rested or slept (restTurns, sleepTurns: see Needs.startCooldowns)
            rexpr('restCooldown', COOLDOWN_VARS),
            rexpr('sleepCooldown', COOLDOWN_VARS),
            // Bodies (see Bodies.js): how drunk a piece is, of the alcohol and blood in it,
            // mL; how much of its alcohol goes each turn, of its blood and its level and
            // stats; what a wound bleeds, and healing makes back, of the HP lost (or healed),
            // its max HP, and its whole blood, mL
            rexpr('bloodAlcohol', ['alcohol', 'blood']),
            rexpr('alcoholBurn', ['blood', ...STAT_VARS]),
            rexpr('bloodLoss', ['hp', 'maxHp', 'blood']),
            rexpr('choking', ['air']),
            // The least a harm does (HP: less, nothing; see Harms.harmParts)
            rnum('minHarm', 0, 10, 0.01),
            rexpr('rallyTurns', STAT_VARS),
            rexpr('rallyAmount', STAT_VARS),
            rexpr('rallyRefresh', STAT_VARS),
            // What a piece can carry (see Items.js): the most grams and cubic centimeters,
            // of its level and stats (no stacks: Maynard, 12-15, what it carries is in what
            // it wears or holds)
            rexpr('carryWeight', STAT_VARS),
            rexpr('carryVolume', STAT_VARS),
            // What's worn past its hardMin or hardMax counts for this many times its weight
            // (see Items.carriedWeight)
            rnum('misfitWeight', 1, 10, 0.25),
            // Encumbrance, the weight a piece carries of the most it can (see Items.js): up to
            // lowerEncumbrance (%) its stats get unencumberedStats, from upperEncumbrance
            // encumberedStats (each a formula for every stat, or {stat:formula} for some);
            // its AP recovery is as ever between them, rising to unencumberedAPRecovery times
            // as much carrying nothing, falling to encumberedAPRecovery at its most, along a
            // curve encumbranceAPRecoveryCurve bends (0: a straight line).
            rnum('lowerEncumbrance', 0, 100),
            rnum('upperEncumbrance', 0, 100),
            rnum('unencumberedAPRecovery', 0, 10, 0.05),
            rnum('encumberedAPRecovery', 0, 10, 0.05),
            rnum('encumbranceAPRecoveryCurve', 0, 10, 0.25),
            rexprTable('unencumberedStats', STATS, STAT_VARS),
            rexprTable('encumberedStats', STATS, STAT_VARS),
            // And what the ground of a cell can hold.
            rnum('groundCapacity', 0, 1000000),
            rnum('groundWeight', 0, 1000000000),  // (grams)
            rnum('groundVolume', 0, 1000000000),  // (cubic centimeters)
            // Two stacks of a kind that decays are one only if the one with longer to go has
            // no more than this times as long as the other (see Decayable.decayStacks).
            rnum('decayStackFactor', 1, 1000, 0.1),
            rnum('corePathLength', 0, 100000), // how many of the core's latest steps the golden path keeps (0: none)
            // how far apart (hexes) a level bridge and its twin on the same map must be (see
            // Bridges.js)
            rnum('bridgeMinSeparation', 1, 1000),
            // how far out of its way (steps) Explore goes for what it would pick up, and heals
            // (see Navigation.js)
            rnum('exploreDetour', 0, 50),
            // turns till the game can be saved again (see Game.canSave; 0: no wait)
            rnum('saveLockout', 0, 1000000),
            // how many turns back the combat log goes (see Combat.logCombat: Maynard, 12-19)
            rnum('logTurns', 1, 1000000)
        ],
        
        PREFERENCES_BY_ID = new Map(PREFERENCES.map(def => [def.id, def])),
        RULES_BY_ID = new Map(RULES.map(def => [def.id, def])),
        
        /*  Rule id's definition (see RULES), a formula's (type 'expr') or formulas'
            ('exprTable'); a rule the code names that isn't one is a mistake in the code, so
            it throws. */
        formulaRule = (id, type) => {
            const def = RULES_BY_ID.get(id);
            if (def?.type !== type) throw new Error(`No ${type === 'expr' ? 'formula' : 'formulas'} rule ${id}`);
            return def;
        },
        
        /*  The preferences the player has changed: {id:value}. Unknown or invalid entries
            are dropped when read. */
        prefs = (() => {
            const retval = {};
            try {
                const stored = JSON.parse(localStorage.getItem(PREFS_KEY));
                if (isObj(stored)) {
                    for (const id in stored) {
                        const def = PREFERENCES_BY_ID.get(id),
                            value = def ? normalize(def, stored[id]) : undefined;
                        if (value !== undefined) retval[id] = value;
                    }
                }
            } catch (err) {
                console.warn('Unable to read preferences', err);
            }
            return retval;
        })(),
        
        writePrefs = () => {
            try {
                if (Object.keys(prefs).length) {
                    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
                } else {
                    localStorage.removeItem(PREFS_KEY);
                }
            } catch (err) {
                console.warn('Unable to store preferences', err);
            }
        };
    
    // The preferences in effect from the start.
    for (const def of PREFERENCES) def.obj[def.prop] = prefs[def.id] ?? def.defaultValue;
    
    // The rules' defaults: rules.json5's (see setDefaultRules).
    let defaultRules = {};
    
    pkg.settings = {
        // The preferences, by group, for Settings.
        getGroups: () => GROUPS,
        
        /*  A preference's value. */
        get: id => {
            const def = PREFERENCES_BY_ID.get(id);
            if (!def) console.warn('Unknown preference', id);
            return def ? prefs[id] ?? def.defaultValue : undefined;
        },
        
        /*  Sets a preference. Returns the value set, after rounding and clamping, or
            undefined if it was refused. */
        set: (id, value) => {
            const def = PREFERENCES_BY_ID.get(id),
                normalized = def ? normalize(def, value) : undefined;
            if (normalized === undefined) {
                console.warn('Preference', id, 'cannot be', value);
            } else {
                if (normalized === def.defaultValue) {
                    delete prefs[id];
                } else {
                    prefs[id] = normalized;
                }
                writePrefs();
                def.obj[def.prop] = normalized;
                pkg.app?.notifySettingChanged(id, normalized);
            }
            return normalized;
        },
        
        /*  A map's rules, {id:value}, made usable: only those given, with any that can't be
            used skipped with a warning saying where (e.g. "Map warrens"). */
        cleanRules: (rules, where) => resolve(RULES, rules, where + ' rules', true),
        
        /*  Sets the rules' defaults from rules.json5's "rules" (made usable as cleanRules
            does). It should have every rule: any it hasn't is warned of (and undefined). */
        setDefaultRules: rules => {
            defaultRules = resolve(RULES, rules, 'rules.json5 rules', true);
            const missing = RULES.map(def => def.id).filter(id => defaultRules[id] === undefined);
            if (missing.length) console.warn('rules.json5 rules has no', missing.join(', '));
        },
        
        /*  Every rule, {id:value}: those given, made usable as cleanRules does, and the
            rest at their defaults (see setDefaultRules). */
        resolveRules: (rules, where) => ({...defaultRules, ...resolve(RULES, rules, where + ' rules', true)}),
        
        /*  What formula rule id comes to in rules (a map's, {id:value}: see resolveRules),
            with values for its variables, those RULES gives it ({name:n}): a number, or NaN
            if its formula doesn't make sense (see Attrs.evaluate). */
        evaluateRule: (rules, id, values) => evaluate(rules[id], formulaRule(id, 'expr').names, values),
        
        /*  What formulas rule id (an exprTable) comes to in rules, for each of its keys,
            with values for its variables: {key:n} (see Attrs.evaluateTable). */
        evaluateRuleTable: (rules, id, values) => {
            const def = formulaRule(id, 'exprTable');
            return evaluateTable(rules[id], def.keys, def.names, values);
        }
    };
})(hc);
