/*  Skills and experience (a module included in Game).
    
    A skill (`skills`, in data/skills.json5) is something a creature can learn to do. It
    has a name, a description, and
        group          one of the data's "skillGroups" (each {name}), which the character
                       sheet lists skills under, in their order
        abilityExpr    what a creature's stats add to it (a formula of its level and stats,
                       as a rule's: "0" if not given; see skillValue)
        useUntrained   whether it can be used, and learned, untrained (false if not given)
        npcOnly        for enemies only: no character can train or favor it
        innate         every creature has it trained, and it can't be trained or favored
                       (Luck)
        subcategories  the item subcategories it's the skill of (see items.json5): using a
                       weapon of one, or wearing armor of one, is using it. No two skills
                       can have the same one (see defineSkills).
        worn           "armor" or "defense": what it adds to while a piece wears something
                       of its subcategories (see wornBonuses)
        trainCost      the skill points training it takes (the skillTrainCost rule's if not
                       given: see spendSkillPoints)
    Entries can extend others (see Subtypes.js).
    
    A creature's skills (piece.skills, saved) are {id:{xp, trained, favored, bought}}, for
    each it has anything in: untrained, then trained, then favored (favored is trained
    too). xp is what it has earned (in hundredths: XP_UNIT a point, as a piece's xp);
    bought is levels it has from elsewhere (bought with points, later; an enemy's
    profile's). What its backgrounds say it's trained in and favors, it is (see
    giveSkills); an enemy's profile can add more, and levels. Your character also trains
    a skill and favors one in character creation (see Characters.characterProblem).
    
    A skill's level (skillLevel): the trainedStartLevel rule's if it's trained, else the
    untrainedPenalties rule's for it (0 or below), its levels from XP (the skillLevelXp
    rule's XP each, of the level it's at: see earnedLevel) and its bought ones, at most
    SKILL_MAX. Its value (skillValue): the baseSkillValue rule's, of skill (its level),
    ability (its abilityExpr's, of the creature's stats) and modifiers (what the situation
    adds).
    
    Skill points (piece.skillPoints: {available, spent}, saved): each level up gives a
    piece the skillPointsPerLevel rule's (of the new level: see Combat.levelUp), kept till
    they're spent (see spendSkillPoints): training a skill its trainCost, and a point a
    level bought in a trained one, at most the skillBoughtMax rule's bought (of its level
    from XP). A piece can favor the favoredSkillsByLevel rule's skills (of base, how many it
    favored when it was made, piece.favorBase, and its level): what's over how many it
    favors it picks (favorSlots). An enemy is given and spends its level's points itself
    (see levelSkills).
    
    In combat: an attack's accuracy and damage bonus rules are of its skill's level and
    value (attackRule: see attackSkill), and defense of the piece's Dodge's value (see
    Attacks.defenseOf); a skill that's worn adds to armor or defense (wornBonuses).
    
    Experience: all of it is earned by skills, and a piece's XP is all its skills' XP
    together (piece.xp being what it has towards its next level: see gainXp). What a
    skill earns, it gets times the xpMultiplierUntrained rule's if it's untrained, and the
    xpMultiplierFavored rule's if it's favored; an untrained skill that can't be used
    untrained earns nothing. XP that's for no skill (a leader's share)
    goes to its favored skills, equally, or if it has none, to Luck (SKILL_LUCK).
    
    An enemy's xp (piece.xpValue) is paid in three shares, the xpDamageShare,
    xpDefendShare and xpKillShare rules' of it:
        damage   each hit on it by a piece of yours pays the skill it hit with the HP it
                 took over its max HP of this share (see Game.damage)
        defend   each attack of its on a piece of yours that it stops pays the
                 xpDefendStep rule's of this share (of stopped: how much it stopped, 1 for
                 a miss): Dodge for a miss, the skills of the armor it wears for what
                 that took off a hit (see defended)
        kill     the skill that struck the blow that killed it gets this share (with
                 what was linked below it: see Game.hurt): none if it died of something
                 else (a harm)
    What's been paid of its damage and defend shares (piece.xpPaid, saved) is gone for
    good, healed or not; what's left of them when it dies is lost. Only your pieces earn:
    enemies' skills are what they're built with (see levelSkills).
    
    What's earned in an action is kept (pendingXp, and Game.pendingKills) and given once
    it's over (settleXp: after each of your actions, at the end of your turn and after the
    enemies'), the kills as one multi-kill, and shared with those that lead it (awardXp). */
(pkg => {
    'use strict';
    
    const {
            Subtypes, isObj, attrs:{evaluate, formulaProblem},
            XP_UNIT, STAT_VARS, VAR_XP, isNatNum, formatXp, clamp,
            SKILL_LUCK, SKILL_THROWING, SKILL_UNARMED
        } = pkg,
        
        SKILL_MAX = 100,           // the highest a skill's level goes
        
        // (What each of these checks: see Check.js)
        {optBool, text, listOf} = pkg.check,
        isIds = v => v === undefined || listOf(text)(v),
        
        // What a worn skill adds to (see wornBonuses), and the rule saying how much
        WORN = ['armor', 'defense'],
        WORN_RULES = {armor:'wornArmorBonus', defense:'wornDefenseBonus'},
        
        /*  A skill as the data has it, made usable ({group, abilityExpr, useUntrained,
            npcOnly, innate, subcategories, worn}), or null if it isn't, saying why in at (a
            Problems: see Check.js). */
        parseSkill = (entry, id, at = pkg.check.problems()) => {
            const {group, abilityExpr = '0', subcategories = [], worn = null, trainCost = null} = entry,
                ok = at.all(entry, [
                    ['group', text],
                    ['abilityExpr', typeof abilityExpr === 'string' && !formulaProblem(abilityExpr, STAT_VARS),
                        'should be a formula of the stats' + (typeof abilityExpr === 'string' ?
                            ': ' + formulaProblem(abilityExpr, STAT_VARS) : '')],
                    ['subcategories', isIds(subcategories), 'should be a list of subcategory ids'],
                    ['useUntrained', optBool], ['npcOnly', optBool], ['innate', optBool],
                    ['worn', [null, ...WORN].includes(worn), 'should be one of ' + WORN.join(', ')],
                    ['trainCost', trainCost === null || isNatNum(trainCost), 'should be ' + pkg.check.nat.says]
                ]);
            return ok ? {
                group, abilityExpr, useUntrained:entry.useUntrained === true, npcOnly:entry.npcOnly === true,
                innate:entry.innate === true, subcategories:[...subcategories], worn, trainCost
            } : null;
        },
        
        LEVEL_XP = new Map(),      // skillLevelXp rule -> the XP (hundredths) to be at each level, 0 to SKILL_MAX
        
        /*  The XP (hundredths) a skill must have earned to be at each level from XP, 0 to
            SKILL_MAX, by rules' skillLevelXp rule (a map's rules): [0, ...], going up by at
            least a hundredth a level. */
        levelXp = rules => {
            let table = LEVEL_XP.get(rules.skillLevelXp);
            if (!table) {
                table = [0];
                for (let level = 0; level < SKILL_MAX; level++) {
                    const step = Math.round(XP_UNIT * pkg.settings.evaluateRule(rules, 'skillLevelXp', {level}));
                    table.push(table[level] + (step > 0 ? step : 1));
                }
                LEVEL_XP.set(rules.skillLevelXp, table);
            }
            return table;
        },
        
        /*  xp (hundredths) split into n, as equal as whole hundredths go, the first ones a
            hundredth more for what's left over. */
        splitXp = (xp, n) => Array.from({length:n}, (_, i) => Math.floor(xp / n) + (i < xp % n ? 1 : 0)),
        
        /*  Adds xp to gains (Map: skill id, or null for none -> hundredths). */
        addGain = (gains, skill, xp) => {
            if (xp > 0) gains.set(skill, (gains.get(skill) ?? 0) + xp);
        };
    
    let groups = [],                // [{id, name}], in order (see defineSkills)
        bySubcategory = new Map();  // item subcategory -> skill id
    
    pkg.skills = new Subtypes('skill', parseSkill);
    
    /*  Defines the skills (data's "skills": see above) and their groups ("skillGroups":
        {id:{name}}, in order), warning of a skill in no group there is, and of an item
        subcategory two skills have (the first keeps it). */
    pkg.defineSkills = (skills, skillGroups) => {
        pkg.skills.define(skills);
        groups = isObj(skillGroups) ? Object.entries(skillGroups)
            .filter(([, g]) => isObj(g) && typeof g.name === 'string')
            .map(([id, g]) => ({id, name:g.name})) : [];
        if (skillGroups !== undefined && groups.length !== Object.keys(skillGroups ?? {}).length) {
            console.warn('skillGroups should be {id:{name}}:', skillGroups);
        }
        bySubcategory = new Map();
        for (const s of pkg.skills.list()) {
            if (!groups.some(g => g.id === s.group)) {
                console.warn('Skill', s.id, 'is in group', s.group, 'which there is none of');
            }
            for (const sub of s.subcategories) {
                if (bySubcategory.has(sub)) {
                    console.warn('Skill', s.id, 'has subcategory', sub, 'which skill', bySubcategory.get(sub),
                        'has already');
                } else {
                    bySubcategory.set(sub, s.id);
                }
            }
        }
        // (The skills the code uses: see hc.js)
        for (const [name, id] of Object.entries(pkg)) {
            if (name.startsWith('SKILL_') && !pkg.skills.get(id)) console.warn('The code uses skill', id, 'which there is none of');
        }
    };
    
    /*  The skill groups, [{id, name}], in order. */
    pkg.skillGroups = () => groups;
    
    /*  The id of the skill an item subcategory is used with, or null for none. */
    pkg.subcategorySkill = sub => bySubcategory.get(sub) ?? null;
    
    /*  Whether an item kind (see ItemKinds.js) should have a skill it's used with: what has an
        equip, but for what's only worn, and doesn't armor (Maynard, 12-22: a ring of fire's
        resistance takes no skill). So what's held or thrown does, and armor. */
    pkg.needsSkill = kind => {
        const {equip, role} = kind;
        if (!equip) return false;
        const isWorn = !!role && role !== 'weapon' && role !== 'offhand',
            armor = typeof equip.armor === 'number' ? [equip.armor] : Object.values(equip.armor);
        return !isWorn || armor.some(n => n !== 0);
    };
    
    /*  Warns of the skills a list names (trained and favored, of whose: a background's
        or a profile's) that there are none of, and for a playable background, any npcOnly
        or innate one. */
    pkg.warnSkills = (ids, whose, playable = false) => {
        for (const id of ids) {
            const s = pkg.skills.get(id);
            if (!s) {
                console.warn(whose, 'names skill', id, 'which there is none of');
            } else if (playable && (s.npcOnly || s.innate)) {
                console.warn(whose, 'is playable, and names skill', id, 'which can\'t be trained');
            }
        }
    };
    
    pkg.Skills = new JS.Module('Skills', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {SKILL_MAX, levelXp},
        
        // ---- A piece's skills ----
        /*  Piece p's own state for the skill with this id ({xp, trained, favored, bought}),
            made if it has none (and make). */
        skillState: function(p, id, make = false) {
            let s = p.skills?.[id];
            if (!s && make) {
                p.skills ??= {};
                s = p.skills[id] = {xp:0, trained:false, favored:false, bought:0};
            }
            return s ?? null;
        },
        
        // Whether piece p is trained in, and favors, the skill with this id (an innate one:
        // trained, and not favored).
        isTrained: function(p, id) {return !!pkg.skills.get(id)?.innate || !!p.skills?.[id]?.trained;},
        isFavored: function(p, id) {return !pkg.skills.get(id)?.innate && !!p.skills?.[id]?.favored;},
        
        /*  The ids of the skills piece p favors, in the data's order. */
        favoredSkills: function(p) {
            return pkg.skills.list().filter(s => this.isFavored(p, s.id)).map(s => s.id);
        },
        
        /*  Whether piece p can use the skill with this id: it's trained, or can be used
            untrained (or one that leads it lets it, see Boons.js, or what it has equipped:
            a hand scythe, Maynard, 12-31), and for your piece isn't
            npcOnly. */
        canUseSkill: function(p, id) {
            const s = pkg.skills.get(id);
            return !!s && (this.isTrained(p, id) || s.useUntrained || this.boonLetsUse(p, id) || this.gearLetsUse(p, id)) && !(s.npcOnly && p.owner === 'player');
        },
        
        /*  Piece p is trained in the skill with this id (not an innate one: it is already). */
        trainSkill: function(p, id) {
            if (pkg.skills.get(id) && !pkg.skills.get(id).innate) this.skillState(p, id, true).trained = true;
        },
        
        /*  Piece p favors the skill with this id, and is trained in it. */
        favorSkill: function(p, id) {
            if (pkg.skills.get(id) && !pkg.skills.get(id).innate) {
                Object.assign(this.skillState(p, id, true), {trained:true, favored:true});
            }
        },
        
        /*  Piece p gets the skills its species (Maynard, 12-28) and its traits (its backgrounds
            too: Maynard, 12-14, see Traits.traitSkills) train and favor, and profile's
            ({trained, favored, skills:{id:levels}}: an enemy's), and nothing else. */
        giveSkills: function(p, profile) {
            const {trained, favored} = this.traitSkills(this.traitIds(p), p.species);
            p.skills = {};
            for (const id of [...trained, ...profile?.trained ?? []]) this.trainSkill(p, id);
            for (const id of [...favored, ...profile?.favored ?? []]) this.favorSkill(p, id);
            for (const [id, n] of Object.entries(profile?.skills ?? {})) {
                if (pkg.skills.get(id)) {
                    const s = this.skillState(p, id, true);
                    s.trained = true;
                    s.bought += n;
                }
            }
            this.noteFavorBase(p);
        },
        
        /*  Piece p, as it's made, favors as many as it can without levels (see
            favorSlots). */
        noteFavorBase: function(p) {p.favorBase = this.favoredSkills(p).length;},
        
        /*  An enemy, p, is built as a character of its level would be: it has the XP a
            character takes to get there (the xpToLevel rule's for each level below it),
            shared by its trained skills (not innate ones), a favored one getting two shares
            (Luck, if it has none), and the skill points it would have had (the
            skillPointsPerLevel rule's for each level up to it), spent (see
            autoSpendSkillPoints). from: the level its skills are at already (see
            Characters.raiseLevel). */
        levelSkills: function(p, from = 1) {
            const vars = this.statVars(p);
            let xp = 0, points = 0;
            for (let level = from; level < p.level; level++) {
                xp += Math.max(0, Math.round(XP_UNIT * this.rule('xpToLevel', {...vars, level}))) || 0;
                const n = this.rule('skillPointsPerLevel', {...vars, level:level + 1});
                points += Math.max(0, Math.floor(n) || 0);
            }
            if (xp > 0) {
                const ids = pkg.skills.list().filter(s => !s.innate && this.isTrained(p, s.id)).map(s => s.id),
                    shares = ids.flatMap(id => this.isFavored(p, id) ? [id, id] : [id]);
                if (!shares.length) shares.push(SKILL_LUCK);
                splitXp(xp, shares.length).forEach((n, i) => {this.skillState(p, shares[i], true).xp += n;});
            }
            p.skillPoints ??= {available:0, spent:0};
            p.skillPoints.available += points;
            this.autoSpendSkillPoints(p);
        },
        
        // ---- Skill points ----
        /*  What training the skill with this id takes: its trainCost, else the
            skillTrainCost rule's. */
        trainCost: function(id) {return pkg.skills.get(id)?.trainCost ?? this.gameMap.rules.skillTrainCost;},
        
        /*  The most levels piece p can have bought in the skill with this id: the
            skillBoughtMax rule's, of earned (its level from XP), not below 0. */
        boughtMax: function(p, id) {
            const n = this.rule('skillBoughtMax', {earned:this.earnedLevel(p, id)});
            return Math.max(0, Math.floor(n) || 0);
        },
        
        /*  How many more skills piece p can favor: the favoredSkillsByLevel rule's (of
            base, how many it favored when it was made, and its level), less how many it
            favors; not below 0. */
        favorSlots: function(p) {
            const favored = this.favoredSkills(p).length,
                vars = {base:p.favorBase ?? favored, level:p.level},
                n = Math.floor(this.rule('favoredSkillsByLevel', vars)) || 0;
            return Math.max(0, n - favored);
        },
        
        /*  Whether piece p (yours) has a choice its character sheet calls for (see Render's
            arrow up): stat points to spend, or a skill to favor. Skill points it can keep. */
        hasChoices: function(p) {
            return p?.owner === 'player' && (p.statPoints?.available > 0 || this.favorSlots(p) > 0);
        },
        
        /*  Whether piece p (yours) has anything to spend on its character sheet (Maynard,
            12-18: the piece menu's Character lit while it has): stat points, skill points,
            trait points or a skill to favor (see hasChoices). */
        hasPointsToSpend: function(p) {
            return this.hasChoices(p) || (p?.owner === 'player' && (p.skillPoints?.available > 0 || this.traitPoints(p).available > 0));
        },
        
        /*  Whether piece p (yours) has points for its sheet's page ('character': stat
            points; 'skills': skill points or a skill to favor; 'traits': trait points) that
            page hasn't shown it since it went up a level (Maynard, 12-20: Character and Skills
            each pulse only till then, and its arrow up shows only till then, so it can keep
            them without being nagged; see seePoints; piece.pointsSeen, {character, skills,
            traits}, saved: none at a level up, see Combat.levelUp; true, all). */
        hasUnseenPoints: function(p, page) {
            if (!page) return ['character', 'skills', 'traits'].some(t => this.hasUnseenPoints(p, t));
            if (p?.owner !== 'player' || p.pointsSeen === true || p.pointsSeen?.[page]) return false;
            return page === 'character' ? p.statPoints?.available > 0 : page === 'traits' ? this.traitPoints(p).available > 0 :
                p.skillPoints?.available > 0 || this.favorSlots(p) > 0;
        },
        
        /*  Whether piece p (yours) has a choice (see hasChoices) its sheet hasn't shown it
            (see hasUnseenPoints), or trait points: its arrow up (see Render). */
        hasUnseenChoices: function(p) {
            return this.hasUnseenPoints(p, 'character') || this.hasUnseenPoints(p, 'traits') || (this.favorSlots(p) > 0 && this.hasUnseenPoints(p, 'skills'));
        },
        
        /*  Piece p's sheet has shown its page ('character', 'skills' or 'traits') with its points to
            spend (see hasUnseenPoints). */
        seePoints: function(p, page) {
            const seen = p.pointsSeen === true ? {character:true, skills:true, traits:true} : p.pointsSeen ?? {};
            p.pointsSeen = {...seen, [page]:true};
        },
        
        /*  The ids of the skills piece p could train with points: not trained (nor innate),
            and for yours, not npcOnly; in the data's order. */
        trainableSkills: function(p) {
            return pkg.skills.list().filter(s => !this.isTrained(p, s.id) && !(s.npcOnly && p.owner === 'player'))
                .map(s => s.id);
        },
        
        /*  The level piece p's skill with this id would be at trained: its level if it is. */
        trainedLevel: function(p, id) {
            return this.isTrained(p, id) ? this.skillLevel(p, id) : Math.min(SKILL_MAX,
                this.gameMap.rules.trainedStartLevel + this.earnedLevel(p, id) + (p.skills?.[id]?.bought ?? 0));
        },
        
        /*  What a plan for piece p's skill points ({train:[ids], raise:{id:levels},
            favor:[ids]}, each optional) costs: its trains' costs and a point a level. */
        planCost: function(plan) {
            return (plan.train ?? []).reduce((n, id) => n + this.trainCost(id), 0) +
                Object.values(plan.raise ?? {}).reduce((n, v) => n + v, 0);
        },
        
        /*  What's wrong with plan (see planCost) for piece p, or '' if nothing: 'train' (a
            skill it can't train, or twice), 'raise' (one it isn't trained in, or past its
            boughtMax, or SKILL_MAX), 'favor' (one it isn't trained in or favors, or more
            than it can: see favorSlots) or 'points' (more than it has). What it trains, it
            can raise and favor in the same plan. */
        skillPlanProblem: function(p, plan) {
            const train = plan.train ?? [], raise = Object.entries(plan.raise ?? {}), favor = plan.favor ?? [],
                can = this.trainableSkills(p),
                trained = id => this.isTrained(p, id) || train.includes(id),
                raisable = ([id, n]) => isNatNum(n) && !!pkg.skills.get(id) && !pkg.skills.get(id).innate && (n === 0 ||
                    (trained(id) && (p.skills?.[id]?.bought ?? 0) + n <= this.boughtMax(p, id) &&
                        this.trainedLevel(p, id) + n <= SKILL_MAX));
            let retval = '';
            if (!train.every((id, i) => can.includes(id) && train.indexOf(id) === i)) {
                retval = 'train';
            } else if (!raise.every(raisable)) {
                retval = 'raise';
            } else if (favor.length > this.favorSlots(p) || !favor.every((id, i) =>
                !!pkg.skills.get(id) && trained(id) && !this.isFavored(p, id) && !pkg.skills.get(id).innate &&
                    favor.indexOf(id) === i)) {
                retval = 'favor';
            } else if (this.planCost(plan) > (p.skillPoints?.available ?? 0)) {
                retval = 'points';
            }
            return retval;
        },
        
        /** @private Carries out plan on piece p (no checks: see spendSkillPoints). */
        applySkillPlan: function(p, plan) {
            for (const id of plan.train ?? []) this.trainSkill(p, id);
            for (const [id, n] of Object.entries(plan.raise ?? {})) {
                if (n > 0) this.skillState(p, id, true).bought += n;
            }
            for (const id of plan.favor ?? []) this.favorSkill(p, id);
            const cost = this.planCost(plan);
            p.skillPoints.available -= cost;
            p.skillPoints.spent += cost;
        },
        
        /*  Your piece p spends skill points as plan says (see skillPlanProblem). Returns
            whether it did. */
        spendSkillPoints: function(p, plan) {
            const done = p?.owner === 'player' && this.pieces.has(p.id) && !this.skillPlanProblem(p, plan);
            if (done) this.applySkillPlan(p, plan);
            return done;
        },
        
        /*  Piece p as it would be with plan carried out (a copy: for the character sheet's
            preview). */
        withSkillPlan: function(p, plan) {
            const q = {...p, skills:structuredClone(p.skills ?? {}), skillPoints:{...p.skillPoints}};
            this.applySkillPlan(q, plan);
            return q;
        },
        
        /*  Piece p (an enemy) spends its skill points by itself: a point at a time on each of
            its favored skills in turn (its trained ones, if it favors none), as long as one
            can take one. */
        autoSpendSkillPoints: function(p) {
            const favored = this.favoredSkills(p),
                ids = favored.length ? favored :
                    pkg.skills.list().filter(s => !s.innate && this.isTrained(p, s.id)).map(s => s.id);
            for (let spent = true; spent && p.skillPoints.available > 0;) {
                spent = false;
                for (const id of ids) {
                    if (p.skillPoints.available > 0 && !this.skillPlanProblem(p, {raise:{[id]:1}})) {
                        this.applySkillPlan(p, {raise:{[id]:1}});
                        spent = true;
                    }
                }
            }
        },
        
        // ---- Levels and values ----
        /*  The level piece p's skill with this id is at from its XP alone (see levelXp): 0
            to SKILL_MAX. */
        earnedLevel: function(p, id) {
            const xp = p.skills?.[id]?.xp ?? 0,
                table = levelXp(this.gameMap.rules);
            let lo = 0, hi = SKILL_MAX;
            while (lo < hi) {
                const mid = (lo + hi + 1) >> 1;
                if (table[mid] <= xp) {
                    lo = mid;
                } else {
                    hi = mid - 1;
                }
            }
            return lo;
        },
        
        /*  The level piece p's skill with this id is at: the trainedStartLevel rule's if
            it's trained, else the untrainedPenalties rule's for it (0 or below), its levels
            from XP and those bought, at most SKILL_MAX (see skillLevelParts), and what
            those that lead it add (see Boons.js). */
        skillLevel: function(p, id) {
            const {start, earned, bought, boon} = this.skillLevelParts(p, id);
            return Math.min(SKILL_MAX, start + earned + bought) + boon;
        },
        
        /*  What piece p's skill with this id's level is made of (see skillLevel): {start
            (trainedStartLevel or its untrainedPenalties), earned (from XP), bought, boon (see
            Boons.js)}. */
        skillLevelParts: function(p, id) {
            const rules = this.gameMap.rules;
            return {
                start:this.isTrained(p, id) ? rules.trainedStartLevel : rules.untrainedPenalties?.[id] ?? 0,
                earned:this.earnedLevel(p, id),
                bought:p.skills?.[id]?.bought ?? 0,
                boon:this.boonOf(p, 'skill:' + id)
            };
        },
        
        /*  How far piece p's skill with this id is towards its next level from XP: {xp, need}
            (hundredths: what it has of what that level takes), or null at its last. */
        skillProgress: function(p, id) {
            const earned = this.earnedLevel(p, id),
                table = levelXp(this.gameMap.rules);
            return earned >= SKILL_MAX ? null :
                {xp:(p.skills?.[id]?.xp ?? 0) - table[earned], need:table[earned + 1] - table[earned]};
        },
        
        /*  What piece p's stats add to its skill with this id: its abilityExpr's. */
        skillAbility: function(p, id) {
            const s = pkg.skills.get(id);
            return s ? evaluate(s.abilityExpr, STAT_VARS, this.statVars(p)) || 0 : 0;
        },
        
        /*  What piece p has equipped adds to the value of its skill with this id (its equip's
            skills: crampons to Climbing, Maynard, 12-22), but what's broken. */
        gearBonus: function(p, id) {
            return this.equipment(p).reduce((n, it) => {
                const adds = this.itemKind(it).equip?.skills?.[id];
                return adds && !this.isBroken(it) ? n + adds : n;
            }, 0);
        },
        
        /*  Whether something piece p has equipped lets it use the skill with this id untrained
            (its equip's untrained), but what's broken. */
        gearLetsUse: function(p, id) {
            return this.equipment(p).some(it => {
                const {equip} = this.itemKind(it);
                return !!equip?.untrained && Object.hasOwn(equip.skills, id) && !this.isBroken(it);
            });
        },
        
        /*  What piece p has equipped adds to its stats (its equip's stats: the moonstone
            shard, Maynard, 12-30), but what's broken: {stat:n}, or null for nothing. */
        gearStats: function(p) {
            let out = null;
            for (const it of p.inventory?.items.length ? this.equipment(p) : []) {
                const adds = this.itemKind(it).equip?.stats;
                if (adds && !this.isBroken(it)) for (const [s, n] of Object.entries(adds)) (out ??= {})[s] = (out[s] ?? 0) + n;
            }
            return out;
        },
        
        /*  The value of piece p's skill with this id, with modifiers (what the situation
            adds) and what it wears (see gearBonus): the baseSkillValue rule's. */
        skillValue: function(p, id, modifiers = 0) {
            return this.rule('baseSkillValue', {
                skill:this.skillLevel(p, id), ability:this.skillAbility(p, id), modifiers:modifiers + this.gearBonus(p, id)
            }) || 0;
        },
        
        /*  The skills piece p has anything in (trained, innate, or with XP or levels), in
            the data's order: ids. */
        shownSkills: function(p) {
            return pkg.skills.list().filter(s => s.innate || p.skills?.[s.id] && (p.skills[s.id].trained ||
                p.skills[s.id].xp > 0 || p.skills[s.id].bought > 0)).map(s => s.id);
        },
        
        // ---- What's used ----
        /*  The id of the skill an item is used with (its kind's subcategory's), or null. */
        itemSkill: function(it) {return pkg.subcategorySkill(this.itemKind(it).subcategory);},
        
        /*  The id of the skill piece p attacks with in attack (see Attacks.attackOption; melee
            if none): Throwing for a throw, or an attack of its own (see Traits.js, attack),
            else what it attacks with's (see Attacks.attackingWith), or with nothing (or nothing
            with a skill), its species' attackSkill (Bite, say), or Unarmed. */
        attackSkill: function(p, attack) {
            if (attack?.kind === 'thrown' || attack?.kind === 'innate') return SKILL_THROWING;
            const it = this.attackingWith(p, attack),
                // (A broken weapon's improvised's: see Durability.js)
                skill = it && (this.isBroken(it) ? pkg.subcategorySkill(pkg.durability.brokenWeapon()?.subcategory) :
                    this.itemSkill(it));
            return skill ?? this.templateOf(p).attackSkill ?? SKILL_UNARMED;
        },
        
        /*  What a rule of an attack's (the accuracy and damage bonus rules: see Settings.js)
            comes to for piece p's attack (see attackSkill), rounded down: of its level and
            stats, and skill and value, its skill's level and value. */
        attackRule: function(rule, p, attack) {
            const id = this.attackSkill(p, attack),
                vars = {...this.statVars(p), skill:this.skillLevel(p, id), value:this.skillValue(p, id)};
            return Math.floor(this.rule(rule, vars)) || 0;
        },
        
        /*  What piece p's skills add to kind ('armor' or 'defense') for what it wears: [[skill
            id, n]], each skill that's worn for kind of which it has something equipped, n
            its rule's (wornArmorBonus or wornDefenseBonus, of its level), rounded down, if
            more than 0. */
        wornBonuses: function(p, kind) {
            const out = [];
            for (const it of this.equipment(p)) {
                const id = this.itemSkill(it);
                if (pkg.skills.get(id)?.worn === kind && !out.some(([s]) => s === id)) {
                    const n = Math.floor(this.rule(WORN_RULES[kind], {skill:this.skillLevel(p, id)}));
                    if (n > 0) out.push([id, n]);
                }
            }
            return out;
        },
        
        /*  All piece p's skills add to kind for what it wears (see wornBonuses). */
        wornBonus: function(p, kind) {return this.wornBonuses(p, kind).reduce((n, [, b]) => n + b, 0);},
        
        /*  What takes the damage of type type (bludgeoning, if not given: see Damage.js)
            off a hit on piece d: [[skill id, armor]], its own armor (no skill: null), each
            thing it has equipped with armor against it (its skill's) and, if any, what its
            skills add to it (see wornBonuses). */
        armorSkills: function(d, type = pkg.DAMAGE_BLUDGEONING) {
            const {valueOf} = pkg.Damage,
                own = valueOf(d.armor, type),
                out = own > 0 ? [[null, own]] : [];
            for (const it of this.equipment(d)) {
                const armor = valueOf(this.itemKind(it).equip?.armor, type);
                if (armor > 0) out.push([this.itemSkill(it), armor]);
            }
            return [...out, ...out.some(([s]) => s !== null) ? this.wornBonuses(d, 'armor') : []];
        },
        
        // ---- Earning ----
        /*  Piece p (yours) earns xp (hundredths) with the skill with this id (null: for
            none), given once the action is over (see settleXp). */
        earnXp: function(p, skill, xp) {
            if (p?.owner !== 'player' || !(xp > 0)) return;
            let gains = this.pendingXp.get(p.id);
            if (!gains) this.pendingXp.set(p.id, gains = new Map());
            addGain(gains, skill, xp);
        },
        
        /*  Enemy e's damage or defend share (kind): hundredths. */
        xpShare: function(e, kind) {
            const share = this.gameMap.rules[kind === 'damage' ? 'xpDamageShare' : 'xpDefendShare'];
            return Math.max(0, Math.round((e.xpValue ?? 0) * share)) || 0;
        },
        
        /*  What enemy e has left of its damage or defend share (kind): hundredths. */
        xpLeft: function(e, kind) {return Math.max(0, this.xpShare(e, kind) - (e.xpPaid?.[kind] ?? 0));},
        
        /*  Pays from enemy e's damage or defend share (kind) frac of it (but no more than
            it has left): what it paid (hundredths). */
        payXp: function(e, kind, frac) {
            const pay = Math.min(this.xpLeft(e, kind), Math.max(0, Math.round(this.xpShare(e, kind) * frac)) || 0);
            if (pay > 0) e.xpPaid = {damage:0, defend:0, ...e.xpPaid, [kind]:(e.xpPaid?.[kind] ?? 0) + pay};
            return pay;
        },
        
        /*  Attacker a hit piece d with the skill with this id, taking frac of its max HP: a
            piece of yours earns that of an enemy's damage share. */
        damaged: function(a, d, skill, frac) {
            if (a?.owner === 'player' && d.owner !== 'player' && frac > 0) {
                this.earnXp(a, skill, this.payXp(d, 'damage', frac));
            }
        },
        
        /*  Piece d stopped stopped (0 to 1) of attacker a's attack with skills ([[skill id,
            weight]]): a piece of yours earns the xpDefendStep rule's of an enemy's defend
            share, split among them by weight (a null skill's part is lost). */
        defended: function(d, a, skills, stopped) {
            if (d.owner !== 'player' || a.owner === 'player' || !(stopped > 0) || !skills.length) return;
            const step = this.rule('xpDefendStep', {stopped}) || 0,
                pay = this.payXp(a, 'defend', clamp(step, 0, 1)),
                total = skills.reduce((n, [, w]) => n + w, 0);
            let left = pay;
            skills.forEach(([skill, w], i) => {
                const n = i === skills.length - 1 ? left : Math.round(pay * w / total);
                left -= n;
                if (skill) this.earnXp(d, skill, n);
            });
        },
        
        /*  What killing enemy e pays: its kill share (hundredths). */
        killXp: function(e) {return Math.max(0, Math.round((e.xpValue ?? 0) * this.gameMap.rules.xpKillShare)) || 0;},
        
        // ---- Giving it ----
        // A rule's formula (of a piece's level and stats) for piece p, in hundredths of an
        // xp point, rounded, and not below 0.
        xpRule: function(rule, p) {
            const xp = this.rule(rule, this.statVars(p));
            return Math.max(0, Math.round(XP_UNIT * xp)) || 0;
        },
        
        /*  Gives what was earned since it was last called (in one action: see above), unless
            the game's over: the kills (Game.pendingKills) as one multi-kill, killCount
            being all the enemy pieces they destroyed (what was linked below a killed piece
            too), by any of your pieces; each piece of yours that killed some, if it's still
            there, gets the multiKillBonusXP rule's of their xp (the xp itself for one
            kill), each skill its part; then each piece's earnings, shared (see awardXp).
            The rule's variables: xp (in points), killCount and level (the killer's). */
        settleXp: function() {
            const kills = this.pendingKills,
                pending = this.pendingXp; // (piece id -> gains, as earnXp keeps them)
            this.pendingKills = [];
            this.pendingXp = new Map();
            if (this.over) return;
            const killCount = kills.reduce((n, k) => n + k.count, 0),
                byKiller = new Map();
            for (const k of kills) {
                if (!byKiller.has(k.killerId)) byKiller.set(k.killerId, new Map());
                addGain(byKiller.get(k.killerId), k.skill, k.xp);
            }
            const killers = [...byKiller.keys()].map(id => this.pieces.get(id)).filter(Boolean);
            if (killCount > 1 && killers.length) {
                const p = killers[0];
                this.logCombat({kind:'multikill', count:killCount});
                this.fx(p.x, p.y, `${killCount}× multi-kill!`, '--gain', {delay:300, follow:p.id});
            }
            for (const p of killers) {
                const gains = byKiller.get(p.id),
                    xp = [...gains.values()].reduce((n, v) => n + v, 0),
                    vars = {xp:xp / XP_UNIT, killCount, level:p.level},
                    bonus = Math.max(0, Math.round(XP_UNIT * this.rule('multiKillBonusXP', vars))) || 0;
                if (!pending.has(p.id)) pending.set(p.id, new Map());
                // (Each skill its part of it)
                let left = bonus;
                [...gains].forEach(([skill, n], i) => {
                    const part = i === gains.size - 1 ? left : Math.round(bonus * n / xp);
                    left -= part;
                    addGain(pending.get(p.id), skill, part);
                });
            }
            for (const [id, gains] of pending) {
                const p = this.pieces.get(id);
                if (p) this.awardXp(p, gains);
            }
        },
        
        /*  Piece p earns gains (Map: skill id, or null for none -> hundredths; or
            hundredths, for no skill): with more, for no skill, if one that leads it helps it
            learn (see Boons.js, xp); then each above it that has a share of what those it
            leads earn (share), and is near enough, gets that % of it all, for no skill. */
        awardXp: function(p, gains) {
            const got = typeof gains === 'number' ? new Map([[null, gains]]) : new Map(gains),
                total = () => [...got.values()].reduce((n, v) => n + v, 0),
                part = pct => Math.round(total() * pct / 100);
            if (!(total() > 0)) return;
            addGain(got, null, part(this.boonOf(p, 'xp')));
            const all = total(),
                shares = this.boonLeaders(p, 'share').map(a => [a, Math.round(all * this.boonsGiven(a).get('share') * this.boonSize(a) / 100)]);
            this.gainXp(p, got);
            for (const [a, n] of shares) if (n > 0) this.gainXp(a, new Map([[null, n]]));
        },
        
        /*  Piece p gains gains (Map: skill id, or null for none -> hundredths; or
            hundredths, for no skill), each skill what it gets of it (see skillGain), and
            what's for no skill split among its favored skills (or Luck); its xp goes up by
            all they got, and it up a level (or more) at the xpToLevel rule's xp. */
        gainXp: function(p, gains) {
            const bySkill = new Map(),
                list = typeof gains === 'number' ? [[null, gains]] : [...gains];
            for (const [skill, xp] of list) {
                if (skill !== null) {
                    addGain(bySkill, skill, xp);
                } else {
                    const favored = this.favoredSkills(p),
                        to = favored.length ? favored : [SKILL_LUCK];
                    splitXp(xp, to.length).forEach((n, i) => addGain(bySkill, to[i], n));
                }
            }
            let total = 0;
            const got = [];
            for (const [id, xp] of bySkill) {
                const n = this.skillGain(p, id, xp);
                if (n <= 0) continue;
                const was = this.skillLevel(p, id);
                this.skillState(p, id, true).xp += n;
                total += n;
                got.push([id, n]);
                const now = this.skillLevel(p, id);
                if (now > was) {
                    const name = pkg.skills.get(id).name;
                    this.logCombat({kind:'skill', a:this.whoOf(p), skill:id, level:now});
                    this.fx(p.x, p.y, `${name} ${now}`, '--gain', {delay:330, follow:p.id});
                }
            }
            if (total <= 0) return;
            this.logCombat({kind:VAR_XP, a:this.whoOf(p), xp:total, skills:got});
            this.fx(p.x, p.y, `+${formatXp(total)} XP`, '--gain', {delay:160, follow:p.id});
            p.xp += total;
            this.levelUp(p);
        },
        
        /*  What piece p's skill with this id gets of xp (hundredths) it earns: times the
            xpMultiplierUntrained rule's if it's untrained, and the xpMultiplierFavored
            rule's if it's favored, rounded; none if p can't use it. */
        skillGain: function(p, id, xp) {
            if (!this.canUseSkill(p, id)) return 0;
            const rules = this.gameMap.rules,
                mult = (this.isTrained(p, id) ? 1 : rules.xpMultiplierUntrained) *
                    (this.isFavored(p, id) ? rules.xpMultiplierFavored : 1);
            return Math.max(0, Math.round(xp * mult)) || 0;
        }
    });
})(hc);
