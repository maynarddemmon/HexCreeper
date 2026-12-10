/*  Preferences and map rules.
    
    Preferences are the player's, for the whole app (whether pieces' moves are animated,
    the follow margin, whether the combat log shows), and stand in for hc.cfg's values. They're shown in Settings and saved in
    the browser (hc.prefs, {id:value}, only those changed from the default).
    
    Map rules are gameplay values, declared here (RULES: each's type and range) with their
    defaults in rules.json5's "rules" (only there: it must have every one), that a map can
    set: its file's "rules", {id:value}. A game has all of them, its map's over the
    defaults, in game.gameMap.rules. They're never shown to the player. (They're tuned in code, or by a map for
    some special effect of its own.) What a map's tiles and enemies are like is up to its
    components' attrs instead (see MapComponent.js). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        
        {
            isObj, STORAGE_KEYS,
            attrs:{num, bool, choice, expr, exprTable, numTable, normalize, resolve},
            cfg,
            STATS, STAT_VARS, SLEEP_VARS, COOLDOWN_VARS, RANGE_VARS, MISFIT_VARS, CAPACITY_VARS, DAMAGE_VARS, XP_VARS,
            MULTI_KILL_VARS, COST_VARS, NEEDS, SKILL_LEVEL_VARS, SKILL_VALUE_VARS, DEFEND_VARS, ATTACK_VARS,
            DEFENSE_VARS, WORN_VARS, BOUGHT_VARS, FAVORED_VARS, CHECK_VARS, USE_XP_VARS, FIRST_AID_VARS,
            FIRST_AID_BONUS_VARS, LOCK_VARS,
            BLOOD_ALCOHOL_VARS, ALCOHOL_BURN_VARS, BLOOD_LOSS_VARS, CLIMB_VARS, HIGH_GROUND_VARS, FALL_VARS, EYE_VARS,
            INTERACT_VARS, MELEE_HEIGHT_VARS, REACH_CROWDING_VARS, CLIMB_FALL_VARS, STEP_VARS, TRACK_VARS, CRIT_VARS,
            WADE_VARS, SWIM_VARS, CURRENT_VARS, CURRENT_SPEED_VARS, FALL_CUSHION_VARS, WEAR_VARS, WEAR_LOSS_VARS
        } = pkg,
        
        // A map rule (see RULES): a number (between min and max, by step), a formula of
        // the variables names, or formulas for each of keys (see Attrs.js). Their defaults
        // are rules.json5's.
        rnum = (id, min, max, step) => num(id, undefined, min, max, step),
        rexpr = (id, names) => expr(id, undefined, names),
        rexprTable = (id, keys, names) => exprTable(id, undefined, keys, names),
        
        /*  Each need's rules (see Needs.js): its bounds (minThirst, lowerThirst,
            upperThirst, maxThirst), its ticks (thirstTurnTick, thirstApTick), what it does
            low and high (thirstLowAPRecovery, thirstHighAPRecovery, thirstLowHp, thirstHighHp;
            thirstLowStats, thirstHighStats: each a formula for every stat, or
            {stat:formula} for some) and how much more at its min (thirstMinMultiplier). */
        NEED_RULES = NEEDS.flatMap(need => {
            const Need = need[0].toUpperCase() + need.slice(1);
            return [
                ...['min', 'lower', 'upper', 'max'].map(k => rexpr(k + Need, STAT_VARS)),
                ...['TurnTick', 'ApTick', 'LowAPRecovery', 'HighAPRecovery', 'LowHp', 'HighHp']
                    .map(k => rexpr(need + k, STAT_VARS)),
                ...['LowStats', 'HighStats'].map(k => rexprTable(need + k, STATS, STAT_VARS)),
                rexpr(need + 'MinMultiplier', STAT_VARS)
            ];
        }),
        
        PREFS_KEY = STORAGE_KEYS.prefs,
        
        GROUP_DISPLAY = 'display',
        
        UNITS = ['metric', 'imperial'], // what weights, volumes and depths can be shown in (see hc.cfg.UNITS)
        
        // An attr (see Attrs.js) that edits obj[prop], with obj[prop] as its default.
        onto = (obj, prop, make, id, ...rest) => ({...make(id, obj[prop], ...rest), obj, prop}),
        
        // A preference: shown in Settings, in a group, with a label (setting-<id>).
        pref = (group, def) => ({...def, group, label:i18n('setting-' + def.id)}),
        
        /*  Every preference. The SettingsDialog builds its UI from this list, so adding one
            here is enough to make it appear there. */
        PREFERENCES = [
            pref(GROUP_DISPLAY, onto(cfg.ANIM, 'on', bool, 'animate')),
            pref(GROUP_DISPLAY, onto(cfg.ANIM, 'speed', num, 'animSpeed', 25, 200)),
            pref(GROUP_DISPLAY, onto(cfg, 'FOLLOW_MARGIN', num, 'followMargin', 5, 45)),
            pref(GROUP_DISPLAY, onto(cfg, 'COMBAT_LOG', bool, 'combatLog')),
            pref(GROUP_DISPLAY, onto(cfg, 'OTHER_MAPS_GOALS', bool, 'otherMapsGoals')),
            pref(GROUP_DISPLAY, onto(cfg.SHADOW, 'on', bool, 'shadows')),
            pref(GROUP_DISPLAY, onto(cfg.BUBBLES, 'on', bool, 'bubbles')),
            pref(GROUP_DISPLAY, onto(cfg, 'UNITS', choice, 'units',
                () => UNITS.map(value => ({value, label:i18n('units-' + value)}))))
        ],
        
        GROUPS = [GROUP_DISPLAY].map(id => ({
            id, label:i18n('settings-group-' + id), definitions:PREFERENCES.filter(def => def.group === id)
        })),
        
        /*  Every map rule (their defaults are rules.json5's: see above). A piece's rank = max(rankBase, 1 + the lower
            of its two highest-ranked children's) (a missing child counts as 0, so a piece
            needs two children to rank up). */
        RULES = [
            rexpr('visionRadius', STAT_VARS), // how far a piece of yours sees, of its stats (see Sight.visionOf)
            rnum('linkRange', 1, 20),       // the farthest a linked piece can get from the one it's linked to
            rnum('rankBase', 1, 10),        // the rank of a piece without two children (see Skills.awardXp)
            // Character creation (see Combat.characterProblem): the stat points to spend, and
            // how far a stat can go below and above its species' typical value.
            rnum('creationPoints', 0, 30),
            rnum('creationNegAdj', 0, 15),
            rnum('creationPosAdj', 0, 15),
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
            rexpr('meleeAccuracy', ATTACK_VARS),
            rexpr('defense', DEFENSE_VARS),
            rexpr('hitChance', ['accuracy', 'defense']),
            rnum('hitMin', 0, 100),
            rnum('hitMax', 0, 100),
            rexpr('highGround', HIGH_GROUND_VARS), // what standing above its target adds to accuracy
            rexpr('meleeHeightReach', MELEE_HEIGHT_VARS), // how far up or down a melee attack reaches
            rexpr('reachCrowdingPenalty', REACH_CROWDING_VARS), // what a reach weapon loses, crowded
            // Flanking (see Combat.flanking): what each hostile piece next to a piece takes
            // from its defense, when there are two or more: all side by side, two with a
            // cell between them, or two on opposite sides.
            rnum('flankAdjacent', 0, 100, 0.5),
            rnum('flankSplit', 0, 100, 0.5),
            rnum('flankOpposite', 0, 100, 0.5),
            rexpr('damageRoll', DAMAGE_VARS),
            // Critical hits and fumbles (see Combat.critOdds, fumble): how likely each is (in
            // %, of the hit chance and luck), and how likely each thing a fumble does is
            rexpr('critChance', CRIT_VARS),
            rexpr('fumbleChance', CRIT_VARS),
            rnum('fumbleOffBalance', 0, 100),
            rnum('fumbleDrop', 0, 100),
            rnum('fumbleBreak', 0, 100),
            rnum('fumbleWear', 0, 100),
            rexpr('wearChance', WEAR_VARS),
            rexpr('wearLoss', WEAR_LOSS_VARS),
            rexpr('damageBonus', ATTACK_VARS),
            rexpr('penetrationBonus', STAT_VARS),
            // Reach, throws and shots (see Attacks.js): their accuracy and damage bonus,
            // how many increments far a piece throws, what each increment past the first
            // takes from accuracy (of rangeIncrement), what each piece in the way does, and
            // how likely (%) ammo is to break
            rexpr('thrownAccuracy', ATTACK_VARS),
            rexpr('rangedAccuracy', ATTACK_VARS),
            rexpr('thrownDamageBonus', ATTACK_VARS),
            rexpr('rangedDamageBonus', ATTACK_VARS),
            rexpr('throwIncrements', STAT_VARS),
            rexpr('rangePenalty', RANGE_VARS),
            rexpr('pieceInLine', STAT_VARS),
            rexpr('ammoBreak', STAT_VARS),
            // What's taken from accuracy (or defense) when a piece's stats are outside what
            // its equipment requires (see Items.misfitOf), of misfit, how many points
            rexpr('misfitPenalty', MISFIT_VARS),
            rexpr('xpToLevel', STAT_VARS),
            rexpr('xpValue', STAT_VARS),
            rexpr('statPointsPerLevel', STAT_VARS), // stat points to spend, at each level up (of the new level)
            rexpr('multiKillBonusXP', MULTI_KILL_VARS), // a killer's xp from a multi-kill
            rexpr('parentXPShare', XP_VARS),   // passed up to a piece's parent, of what it got
            rexpr('childXPBonus', XP_VARS), // more for a piece with a parent
            // Skills (see Skills.js): the XP a level takes, the level a trained skill starts
            // at, a skill's value, what untrained and favored skills get of what they earn,
            // an enemy's xp shares (damage, defend, kill), and what stopping an attack pays.
            rexpr('skillLevelXp', SKILL_LEVEL_VARS),
            rnum('trainedStartLevel', 0, 100),
            rexpr('baseSkillValue', SKILL_VALUE_VARS),
            rnum('xpMultiplierUntrained', 0, 10, 0.01),
            rnum('xpMultiplierFavored', 0, 10, 0.01),
            rnum('xpDamageShare', 0, 1, 0.01),
            rnum('xpDefendShare', 0, 1, 0.01),
            rnum('xpKillShare', 0, 1, 0.01),
            rexpr('xpDefendStep', DEFEND_VARS),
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
            rexpr('skillBoughtMax', BOUGHT_VARS),
            rnum('skillTrainCost', 0, 100),
            rexpr('favoredSkillsByLevel', FAVORED_VARS),
            // Skill checks (see SkillUses.js): the chance (of value and difficulty), kept from
            // min to max, and the XP a check earns; First Aid's difficulty and what it heals
            rexpr('skillCheck', CHECK_VARS),
            rnum('skillCheckMin', 0, 100),
            rnum('skillCheckMax', 0, 100),
            rexpr('useXp', USE_XP_VARS),
            rexpr('firstAidDifficulty', FIRST_AID_VARS),
            rexpr('firstAidBonus', FIRST_AID_BONUS_VARS),
            rexpr('lockPickBreak', LOCK_VARS), // how likely (%) a lock pick is to break, each try
            rexpr('apPool', STAT_VARS),
            rexpr('apRecovery', STAT_VARS),
            rexpr('apInitiative', STAT_VARS),
            rexpr('actionCost', STAT_VARS),
            // Heights (see Terrain.js): the most a step goes up or down that isn't a climb (in
            // meters, of how tall the piece is), what climbing multiplies a step's cost by,
            // how hard a climb is (a Climbing check's difficulty), how many turns it exhausts
            // the climber for, how much of a failed climb's height it falls (of how far its
            // roll missed), what a fall does (HP), how high a piece's eyes are (meters: see
            // Sight.js), and how far its hands reach up and down (meters: see
            // Terrain.reachOf)
            rexpr('stepHeight', STEP_VARS),
            rexpr('climbCost', CLIMB_VARS),
            rexpr('climbDifficulty', CLIMB_VARS),
            rexpr('climbExhaustion', CLIMB_VARS),
            rexpr('climbFallShare', CLIMB_FALL_VARS),
            rexpr('fallDamage', FALL_VARS),
            rexpr('fallCushion', FALL_CUSHION_VARS),
            // Wading: the deepest liquid (a share of a piece's height) it wades through, and
            // what a step into liquid costs, times its surface's (see Liquids.wadeFactor)
            rnum('wadeDepth', 0, 1, 0.05),
            rexpr('wadeCost', WADE_VARS),
            // Swimming: the check's difficulty, a step's cost, and the turns' exhaustion
            // failing it (see Liquids.swimStep)
            rexpr('swimDifficulty', SWIM_VARS),
            rexpr('swimCost', WADE_VARS),
            rnum('swimExhaustion', 0, 10),
            // A current: the chance a turn it pushes a piece a cell (no more than how fast it
            // runs), and the least share of its height it's in and the least speed (cells a
            // turn) it takes (see Liquids.currentStep)
            rexpr('currentSpeed', CURRENT_SPEED_VARS),
            rexpr('currentPush', CURRENT_VARS),
            rnum('currentPushDepth', 0, 1, 0.05),
            rnum('currentPushSpeed', 0, 10, 0.01),
            // How far (meters) a cell's ground must drop below a spill's for the spill to hold
            // no more than its film toward it, not all its full (see Flow.js)
            rnum('spillHoldDrop', 0, 10, 0.05),
            // How much liquid (mL) a piece carries out of where it walks (see
            // Movement.pickUpTrack)
            rexpr('trackedLiquid', TRACK_VARS),
            rexpr('eyeHeight', EYE_VARS),
            rexpr('interactUp', INTERACT_VARS),
            rexpr('interactDown', INTERACT_VARS),
            rexpr('jumpExhaustion', STAT_VARS),
            rexpr('rallyCost', STAT_VARS),
            rexpr('takeCost', STAT_VARS),
            rexpr('dropCost', STAT_VARS),
            rexpr('transferCost', STAT_VARS),
            rexpr('equipCost', STAT_VARS),
            rexpr('consumeCost', STAT_VARS),
            rexpr('fillCost', STAT_VARS),
            rexpr('pourCost', STAT_VARS),
            rexpr('soakCost', STAT_VARS),
            rexpr('wringCost', STAT_VARS),
            rexpr('shovelCost', STAT_VARS),
            rexpr('repairCost', STAT_VARS),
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
            rexpr('bloodAlcohol', BLOOD_ALCOHOL_VARS), // how drunk a piece is (see Liquids.js: Bodies)
            rexpr('alcoholBurn', ALCOHOL_BURN_VARS),
            rexpr('bloodLoss', BLOOD_LOSS_VARS),       // what a wound bleeds, and healing makes back
            rexpr('rallyTurns', STAT_VARS),
            rexpr('rallyAmount', STAT_VARS),
            rexpr('rallyRefresh', STAT_VARS),
            // What a piece can carry (see Items.js): the most stacks (each its kind's
            // capacity), grams and cubic centimeters, of its level and stats.
            rexpr('carryCapacity', CAPACITY_VARS),
            rexpr('carryWeight', STAT_VARS),
            rexpr('carryVolume', STAT_VARS),
            // What's equipped counts for this much of its weight and volume (see
            // Items.inventoryTotals)
            rnum('equippedWeight', 0, 1, 0.05),
            rnum('equippedVolume', 0, 1, 0.05),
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
            // Costs (see Game.costRule): formulas of your levels (COST_VARS), rounded down.
            rexpr('placeCost', COST_VARS),   // to place a piece
            rnum('corePathLength', 0, 100000), // how many of the core's latest steps the golden path keeps (0: none)
            // how far apart (hexes) a level bridge and its twin on the same map must be (see Bridges.js)
            rnum('bridgeMinSeparation', 1, 1000),
            // how far out of its way (steps) Explore goes for what it would pick up, and heals (see Navigation.js)
            rnum('exploreDetour', 0, 50),
            // turns till the game can be saved again (see Game.canSave; 0: no wait)
            rnum('saveLockout', 0, 1000000)
        ],
        
        PREFERENCES_BY_ID = new Map(PREFERENCES.map(def => [def.id, def])),
        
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
        resolveRules: (rules, where) => ({...defaultRules, ...resolve(RULES, rules, where + ' rules', true)})
    };
})(hc);
