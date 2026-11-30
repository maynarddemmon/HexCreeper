/*  Preferences and map rules.
    
    Preferences are the player's, for the whole app (whether pieces' moves are animated,
    the follow margin, whether the combat log shows), and stand in for hc.cfg's values. They're shown in Settings and saved in
    the browser (hc.prefs, {id:value}, only those changed from the default).
    
    Map rules are gameplay values, with their defaults here (RULES), that a map can set:
    its file's "rules", {id:value}. A game has all of them, its map's over the defaults, in
    game.rules. They're never shown to the player. (They're tuned in code, or by a map for
    some special effect of its own.) What a map's tiles and enemies are like is up to its
    components' attrs instead (see MapComponent.js). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        
        {
            isObj,
            attrs:{num, bool, choice, expr, exprTable, normalize, resolve},
            cfg,
            STATS, STAT_VARS, SLEEP_VARS, DAMAGE_VARS, XP_VARS, MULTI_KILL_VARS, COST_VARS, NEEDS
        } = pkg,
        
        /*  Each need's rules (see Needs.js), with their defaults: its bounds (minThirst,
            lowerThirst, upperThirst, maxThirst), its ticks (thirstTurnTick, thirstApTick),
            what it does low and high (thirstLowRecovery, thirstHighRecovery, thirstLowHp,
            thirstHighHp; thirstLowStats, thirstHighStats: each a formula for every stat, or
            {stat:formula} for some) and how much more at its min (thirstMinMultiplier).
            Defaults not given are 0. */
        NEED_DEFAULTS = {
            thirst:{TurnTick:'-0.25', ApTick:'-0.05', LowRecovery:'-0.25', HighRecovery:'0.1'},
            hunger:{TurnTick:'-0.25', ApTick:'-0.05', LowHp:'-0.25', HighHp:'0.1'},
            fatigue:{
                TurnTick:'-0.1', ApTick:'-0.15',
                LowStats:{str:'-1', agl:'-1', dex:'-1', con:'-1', wil:'-1'}
            }
        },
        NEED_RULES = NEEDS.flatMap(need => {
            const Need = need[0].toUpperCase() + need.slice(1),
                defaults = NEED_DEFAULTS[need] ?? {};
            return [
                expr('min' + Need, '0', STAT_VARS),
                expr('lower' + Need, '25 * (con / 10)', STAT_VARS),
                expr('upper' + Need, '75 * (con / 10)', STAT_VARS),
                expr('max' + Need, '100 * (con / 10)', STAT_VARS),
                ...['TurnTick', 'ApTick', 'LowRecovery', 'HighRecovery', 'LowHp', 'HighHp']
                    .map(k => expr(need + k, defaults[k] ?? '0', STAT_VARS)),
                ...['LowStats', 'HighStats'].map(k => exprTable(need + k, defaults[k] ?? '0', STATS, STAT_VARS)),
                expr(need + 'MinMultiplier', '2', STAT_VARS)
            ];
        }),
        
        PREFS_KEY = 'hc.prefs',
        
        GROUP_DISPLAY = 'display',
        
        UNITS = ['metric', 'imperial'], // what weights and volumes can be shown in (see hc.cfg.UNITS)
        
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
            pref(GROUP_DISPLAY, onto(cfg.SHADOW, 'on', bool, 'shadows')),
            pref(GROUP_DISPLAY, onto(cfg, 'UNITS', choice, 'units',
                () => UNITS.map(value => ({value, label:i18n('units-' + value)}))))
        ],
        
        GROUPS = [GROUP_DISPLAY].map(id => ({
            id, label:i18n('settings-group-' + id), definitions:PREFERENCES.filter(def => def.group === id)
        })),
        
        /*  Every map rule, with its default. A piece's rank = max(rankBase, 1 + the lower
            of its two highest-ranked children's) (a missing child counts as 0, so a piece
            needs two children to rank up). */
        RULES = [
            num('visionRadius', 12, 1, 30),   // how far your pieces see (see hc.cfg.VISION)
            num('linkRange', 3, 1, 20),       // the farthest a linked piece can get from the one it's linked to
            num('rankBase', 1, 1, 10),        // the rank of a piece without two children (it sets how XP is shared: see Combat.awardXp)
            // Character creation (see Combat.characterProblem): the stat points to spend, and
            // how far a stat can go below and above its species' typical value.
            num('creationPoints', 2, 0, 30),
            num('creationNegAdj', 2, 0, 15),
            num('creationPosAdj', 3, 0, 15),
            // Combat and action points (see Combat.js). Their defaults are in rules.json5's
            // "rules", to tune them there; these are only for if it hasn't them. Formulas of
            // a piece's level and stats (STAT_VARS), rounded down, but the hit chance,
            // of accuracy and defence, the damage roll, and action points and xp (kept in
            // hundredths).
            expr('maxHp', '10 + con / 2 + (level - 1) * (2 + con / 5)', STAT_VARS),
            // HP's other bounds (see Vitals.js): its min, in points, and its lower and upper,
            // fractions of its max (of a piece's level and its own stats).
            expr('minHp', '0', STAT_VARS),
            expr('lowerHp', '0.25', STAT_VARS),
            expr('upperHp', '0.75', STAT_VARS),
            expr('meleeAccuracy', 'str + level', STAT_VARS),
            expr('defence', 'agl + level', STAT_VARS),
            expr('hitChance', '50 + 3 * (accuracy - defence)', ['accuracy', 'defence']),
            num('hitMin', 5, 0, 100),
            num('hitMax', 95, 0, 100),
            // Flanking (see Combat.flanking): what each hostile piece next to a piece takes
            // from its defence, when there are two or more: all side by side, two with a
            // cell between them, or two on opposite sides.
            num('flankAdjacent', 3, 0, 100, 0.5),
            num('flankSplit', 4, 0, 100, 0.5),
            num('flankOpposite', 5, 0, 100, 0.5),
            expr('damageRoll', 'min + floor(roll * (max - min + 1))', DAMAGE_VARS),
            expr('damageBonus', '(str - 10) / 2', STAT_VARS),
            expr('penetrationBonus', '(str - 10) / 4', STAT_VARS),
            expr('xpToLevel', '20 * level', STAT_VARS),
            expr('xpValue', '5 * level', STAT_VARS),
            expr('statPointsPerLevel', '2', STAT_VARS), // stat points to spend, at each level up (of the new level)
            expr('multiKillBonusXP', 'xp + xp * Math.min(20, killCount - 1) / 20', MULTI_KILL_VARS), // a killer's xp from a multi-kill
            expr('parentXPShare', 'xp * rank / 20', XP_VARS),   // passed up to a piece's parent, of what it got
            expr('childXPBonus', 'xp * parentRank / 20', XP_VARS), // more for a piece with a parent
            expr('apPool', '1 + con / 10', STAT_VARS),
            expr('apRecovery', '0.5 + agl / 40', STAT_VARS),
            expr('apInitiative', '(wis + agl) / 40', STAT_VARS),
            expr('actionCost', '1', STAT_VARS),
            expr('jumpExhaustion', '2', STAT_VARS),
            expr('rallyCost', '0.5', STAT_VARS),
            expr('takeCost', '0.25', STAT_VARS),
            expr('dropCost', '0.15', STAT_VARS),
            expr('transferCost', '0.25', STAT_VARS),
            expr('equipCost', '0.5', STAT_VARS),
            expr('consumeCost', '0.25', STAT_VARS),
            expr('fillCost', '0.5', STAT_VARS),
            // Thirst, hunger and fatigue (see NEED_RULES), and how much more drinking and
            // eating do the emptier thirst and hunger are (see Needs.consumedGain)
            ...NEED_RULES,
            num('consumeEmptyFactor', 2, 0, 100, 0.1),
            // Rest (see Needs.js): settling's turns, then resting's, and what resting adds to
            // fatigue each turn
            num('settleTurns', 10, 1, 1000),
            num('restTurns', 40, 1, 1000),
            expr('restingEffectFatigue', 'Math.ceil(con / 5)', STAT_VARS),
            // Weariness and sleep (see Needs.js): the share of fatigue's ticks that builds up
            // as weariness; nodding off's turns, sleeping's, and what sleeping adds to fatigue
            // and takes off weariness each turn; and how fast thirst and hunger go asleep
            expr('fatigueWeariness', '0.1', STAT_VARS),
            expr('nodOffTurns', '25 * (fatigue - lowerFatigue) / (upperFatigue - lowerFatigue)', SLEEP_VARS),
            num('sleepTurns', 250, 1, 10000),
            expr('sleepingEffectFatigue', 'Math.ceil(con / 3)', SLEEP_VARS),
            expr('sleepingEffectWeariness', 'con / 10', SLEEP_VARS),
            expr('sleepingNeedsFactor', '0.5', STAT_VARS),
            expr('rallyTurns', '5', STAT_VARS),
            expr('rallyAmount', '(con / 10) * level', STAT_VARS),
            expr('rallyRefresh', 'Math.max(10, 150 - level)', STAT_VARS),
            // What a piece can carry (see Items.js): the most stacks (each its kind's
            // capacity), grams and cubic centimetres, of its level and stats.
            expr('carryCapacity', '10 + str / 2', STAT_VARS),
            expr('carryWeight', '2500 * str', STAT_VARS),
            expr('carryVolume', '2000 * con', STAT_VARS),
            // What's equipped counts for this much of its weight and volume (see
            // Items.inventoryTotals)
            num('equippedWeight', 0.75, 0, 1, 0.05),
            num('equippedVolume', 0.5, 0, 1, 0.05),
            // Encumbrance, the weight a piece carries of the most it can (see Items.js): up to
            // lowerEncumbrance (%) its recovery is unencumberedMaxRecovery times as much with
            // nothing, falling to unencumberedRecovery at lowerEncumbrance; from
            // upperEncumbrance its costs are encumberedCost times as much, rising to
            // encumberedMaxCost at its most.
            num('lowerEncumbrance', 25, 0, 100),
            num('upperEncumbrance', 75, 0, 100),
            num('unencumberedRecovery', 1.1, 0, 10, 0.05),
            num('unencumberedMaxRecovery', 1.25, 0, 10, 0.05),
            num('encumberedCost', 1.1, 0, 10, 0.05),
            num('encumberedMaxCost', 1.25, 0, 10, 0.05),
            // And what the ground of a cell can hold.
            num('groundCapacity', 1000, 0, 1000000),
            num('groundWeight', 10000000, 0, 1000000000),  // 10 tonnes
            num('groundVolume', 10000000, 0, 1000000000),  // 10 cubic metres
            // Two stacks of a kind that decays are one only if the one with longer to go has
            // no more than this times as long as the other (see Decayable.decayStacks).
            num('decayStackFactor', 2, 1, 1000, 0.1),
            // Costs (see Game.costRule): formulas of your levels (COST_VARS), rounded down.
            // (Not in rules.json5: a map can set them, as any rule.)
            expr('placeCost', '4 + ceil(levels / 2)', COST_VARS),   // to place a piece
            num('corePathLength', 250, 0, 100000), // how many of the core's latest steps the golden path keeps (0: none)
            // how far out of its way (steps) Explore goes for loot and heals (see Navigation.js)
            num('exploreDetour', 8, 0, 50),
            // turns till the game can be saved again (see Game.canSave; 0: no wait)
            num('saveLockout', 500, 0, 1000000)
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
    
    // The rules' defaults: rules.json5's (see setDefaultRules), else the ones above.
    let defaultRules = resolve(RULES, undefined, '');
    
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
        
        /*  Sets the rules' defaults from rules.json5's "rules" (those it has, made usable as
            cleanRules does), over the ones here. */
        setDefaultRules: rules => {
            defaultRules = {...resolve(RULES, undefined, ''), ...resolve(RULES, rules, 'rules.json5 rules', true)};
        },
        
        /*  Every rule, {id:value}: those given, made usable as cleanRules does, and the
            rest at their defaults (see setDefaultRules). */
        resolveRules: (rules, where) => ({...defaultRules, ...resolve(RULES, rules, where + ' rules', true)})
    };
})(hc);
