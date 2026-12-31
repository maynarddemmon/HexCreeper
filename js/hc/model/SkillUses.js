/*  Using skills outside a fight (a module included in Game): skill checks, the XP they
    earn, and what each skill does (see Skills.js for the skills themselves).
    
    A skill check (skillCheck): a d100 roll (from the game's seed, in turn, as combat's:
    see Combat.combatRoll) that succeeds if it's no more than the chance, the skillCheck
    rule's (in %, of value, the skill's value, and difficulty, the task's: the same S-curve
    as a hit's), kept from skillCheckMin to skillCheckMax. Success or not, it earns the
    skill the useXp rule's XP (of difficulty, value, and success, 1 or 0: a task well
    below it earns nothing), given once the action is over (see
    Skills.earnXp). What a check is for can be done once (a wound, a lock, a corpse), so
    it can't be repeated for XP.
    
    Butchering, Harvesting, First Aid (and the smithing skills: see Repair.js) can't be
    used untrained (Maynard, 12-20: skills.json5's useUntrained): untrained, a piece isn't
    offered them (see butcherables, canHarvest, treatKinds), but for bandaging, less well (see
    First Aid).
    
    First Aid ('treat:<item kind>:<wound id>', with Use: see Fixtures.useActions): a piece
    of yours that can use First Aid, carrying an item that treats (its kind's treat: a bandage, say; see
    Items.js), anywhere in what it carries, treats a wound of a piece of yours next to it,
    or of itself, one of a type the item treats (see Vitals.js: Wounds) and not treated
    yet, for an action, rolled as an attack is (a d100 against its chance, the skillCheck
    rule's of the firstAidDifficulty rule's, of the wound: see treatOdds; and critical
    successes and fumbles, the critChance and fumbleChance rules', of its own luck: see
    Combat.critOdds). A success heals that wound, a critical one too, by the item's heal
    range rolled, plus the firstAidBonus rule's; a critical success by the most of it,
    and a critical wound becomes a wound. Either way, the item is used, and the wound is
    treated (wound.treated): no more First Aid for it, other healing still. A miss does
    nothing, the item kept, so it can be tried again; a fumble uses the item, and makes
    the wound critical, or a critical one worse by the item's fumble range (which can
    kill). Only a success earns XP (see playerTreat). One that can't use First Aid binds it
    all the same (Maynard, 12-28), if the untrainedBandaging rule's over 0: no roll, it heals
    that % of the item's heal range rolled, rounded up, and nothing else (no bonus, no critical
    success or fumble, no XP); the item's used, the wound treated.
    
    Lockpicking ('pick-lock', with Use): a piece of yours trained in Lockpicking, carrying a
    lock pick (ITEM_LOCK_PICK), picks the lock of a locked fixture you know of next to it
    (a door or a chest: see FixtureKinds.js, lock), for an action: a check against its
    lockDifficulty; on a success it's unlocked. A failure can be tried again, so only a
    success earns XP. Success or not, the pick may break: the lockPickBreak rule's % (of
    skill, its level).
    
    Butchering ('butcher:<item id>', with Use): a piece of yours that can use Butchering
    butchers a corpse on the
    ground on its cell or next to it (an item with remainsOf.species, not yet butchered)
    whose species has a butchered table (see Characters.js), for an action: a check against its
    difficulty, and on a success, what its items roll to, given to the piece (what it
    can't carry falls under it). Either way, the corpse is butchered (item.butchered).
    
    Harvesting ('harvest', with Use): a piece of yours that can use Harvesting harvests a
    fixture you know of with a
    harvest (see Fixtures.js) that's grown, on its cell or next to it, for an action: a
    check against its difficulty, and on a success, what its items roll to, given to the
    piece. Either way it's picked (not grown), and grows back regrow turns later (rolled:
    regrowAt), or regrowOnFail, if it has that and the check failed (Maynard, 12-31); only its first harvest earns XP (harvested).
    
    Climbing (any piece's step that's a climb: see Terrain.js, Heights, and Game.act): a
    check against the climbDifficulty rule's, harder the higher, by the piece making the
    step's hardest climb (one check for all its pieces: see Terrain.hardestClimb). A
    failure can be tried again, so only a success earns XP. Failing either way is a fall,
    the further the closer it came: up, nothing moves (the step's points spent all the
    same), the piece falling from as far up as it got; down, the step happens, the piece
    falling from as far above the bottom as it still was (see fallHeight); the fallDamage
    rule's HP, of the meters fallen (see fall). Every piece whose step is a climb, made or
    not, is exhausted for the climbExhaustion rule's turns (see Terrain.climbExhaustion,
    Game.act). */
(pkg => {
    'use strict';
    
    const {
            XP_UNIT, ITEM_LOCK_PICK, OUTCOME_CRIT, OUTCOME_HIT, OUTCOME_FUMBLE, clamp, rollBetween, rollD100,
            SKILL_FIRST_AID, SKILL_LOCKPICKING, SKILL_BUTCHERING, SKILL_HARVESTING, SKILL_CLIMBING
        } = pkg,
        {I18N:{get:i18n}} = myt,
        
        BUTCHER = 'butcher:', // a Use action's name's start: then the corpse's item id
        BOUND = 'bound', // how a wound treated without First Aid came out, in the log
        TREAT = 'treat:'; // a Use action's name's start: then the item's kind and the wound's id
    
    pkg.SkillUses = new JS.Module('SkillUses', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {BUTCHER, TREAT},
        
        // ---- Checks ----
        /*  How likely (in %) piece p is to succeed at a task of difficulty with the skill with
            this id: the skillCheck rule's, kept from skillCheckMin to skillCheckMax. */
        checkChance: function(p, id, difficulty) {return this.chanceOf(this.skillValue(p, id), difficulty);},
        
        /*  How likely (in %) a skill whose value is value is to succeed at a task of difficulty
            (see checkChance). */
        chanceOf: function(value, difficulty) {
            const rules = this.gameMap.rules,
                chance = Math.floor(this.rule('skillCheck', {value, difficulty})) || 0;
            return Math.min(rules.skillCheckMax, Math.max(rules.skillCheckMin, chance));
        },
        
        /*  Piece p tries a task of difficulty with the skill with this id: a d100 roll
            against its chance (see checkChance), earning the skill the useXp rule's XP
            (with learn 'success', only if it succeeds; 'none', none). Returns {success,
            roll, chance}. */
        skillCheck: function(p, id, difficulty, learn = 'always') {
            const chance = this.checkChance(p, id, difficulty),
                roll = rollD100(() => this.combatRoll()),
                success = roll <= chance;
            if (learn === 'always' || (learn === 'success' && success)) this.earnUseXp(p, id, difficulty, success);
            return {success, roll, chance};
        },
        
        /*  Piece p's skill with this id earns the useXp rule's XP for a task of difficulty,
            done or not (success). */
        earnUseXp: function(p, id, difficulty, success) {
            const vars = {difficulty, value:this.skillValue(p, id), success},
                xp = this.rule('useXp', vars);
            this.earnXp(p, id, Math.max(0, Math.round(XP_UNIT * xp)) || 0);
        },
        
        /** @private Rolls list (an item list: see Items.parseItemList) with rng, giving
            what comes of it to piece p (what it can't carry falls under it), each times as
            many as times says (a part of one, by its chance), and of a grade, if given, if it
            can be (see Quality.js), and of a hide, the same (see Hides.js). Returns the labels
            of what it got. */
        giveRolled: function(p, list, rng, times = 1, grade = null, hide = null) {
            const got = {inventory:{items:[]}};
            this.rollItems(got, list, rng);
            if (times !== 1) for (const it of got.inventory.items) if (!this.isDurable(it)) it.count = Math.max(1, Math.floor(it.count * times + rng()));
            if (grade) for (const it of got.inventory.items) if (it.quality === undefined && this.takesQuality(it)) it.quality = grade;
            if (hide) for (const it of got.inventory.items) this.setHide(it, hide);
            const labels = got.inventory.items.map(it => this.itemLabel(it));
            for (const it of got.inventory.items) this.giveItem(p, it);
            return labels;
        },
        
        /** @private Piece p has done a skill's thing (see above): logged (entry, with a and
            the turn), and shown over (x, y) as text. */
        usedSkill: function(p, entry, x, y, text) {
            this.logCombat({a:this.whoOf(p), ...entry});
            this.fx(x, y, text, entry.success ? '--gain' : '--miss', {});
        },
        
        // ---- First Aid ----
        /*  Whether piece p can treat a wound at all: it can use First Aid, or bind one without
            (see bindShare). */
        canBind: function(p) {return this.canUseSkill(p, SKILL_FIRST_AID) || this.bindShare(p) > 0;},
        
        /*  How much (of 1) of what an item heals piece p gets out of it, without First Aid: the
            untrainedBandaging rule's %; or null, if it can use First Aid (see above). */
        bindShare: function(p) {return this.canUseSkill(p, SKILL_FIRST_AID) ? null : (this.gameMap.rules.untrainedBandaging ?? 0) / 100;},
        
        /*  The kinds of item piece p carries (anywhere in what it carries) that First Aid
            treats with (see ItemKinds.js, treat): their ids; none if it can't (see canBind), so
            it's offered nothing to treat with. */
        treatKinds: function(p) {
            if (!this.canBind(p)) return [];
            return pkg.items.list().filter(k => k.treat && this.countOf(p, k.id) > 0).map(k => k.id);
        },
        
        /*  The range the kind of item with id kind heals a wound of damage type type by
            (see ItemKinds.js, treat), or null if it doesn't treat it. */
        treatRange: (kind, type) => {
            const range = pkg.Damage.valueOf(pkg.items.get(kind)?.treat?.heal, type, null);
            return range?.[1] > 0 ? range : null;
        },
        
        /*  Piece q's wounds the kind of item with id kind could treat: of a type it treats,
            not treated yet (see above); or by piece p, with a trait for it (see Traits.js,
            redresses), treated only once (w.retreated: twice). */
        treatable: function(q, kind, p = null) {
            const again = !!p && this.traitHas(p, 'redresses');
            return (q?.wounds ?? []).filter(w => this.treatRange(kind, w.type) && (!w.treated || again && !w.retreated));
        },
        
        /*  Whether piece p (yours) can treat piece q (wound id woundId of it, with the kind
            of item with id kind, if given, else any): q is yours, it or next to it (in
            reach: see Terrain.reachesPiece), with a wound something p
            carries could treat (see treatKinds, treatable); p has the points, and isn't
            asleep. */
        canTreat: function(p, q, kind = null, woundId = null) {
            return this.canAct(p, 'treatCost') && q?.owner === 'player' && this.reachesPiece(p, q) &&
                this.treatKinds(p).some(k => (kind === null || k === kind) &&
                    this.treatable(q, k, p).some(w => woundId === null || w.id === woundId));
        },
        
        /*  What treating a wound costs piece p: an action, times its traits' treating (see
            Traits.js). */
        treatCost: function(p) {return this.costing(this.actionCost(p) * this.traitTimes(p, 'treating'));},
        
        /*  The Use actions of piece p treating piece q (see canTreat): TREAT + '<kind>:<wound
            id>' for each kind of item it carries that treats, and each wound of q's it
            could. */
        treatActions: function(p, q) {
            return this.canTreat(p, q) ?
                this.treatKinds(p).flatMap(k => this.treatable(q, k, p).map(w => TREAT + k + ':' + w.id)) : [];
        },
        
        /*  A treat Use action's name (see treatActions) as {kind, woundId}, or null if it
            isn't one. */
        treatOf: name => {
            const m = /^treat:(.+):(\d+)$/.exec(name);
            return m ? {kind:m[1], woundId:Number(m[2])} : null;
        },
        
        /*  How hard wound w is to treat: the firstAidDifficulty rule's, of its amount and
            whether it's critical. */
        treatDifficulty: function(w) {
            return this.rule('firstAidDifficulty', {amount:w.amount, crit:w.isCrit ? 1 : 0}) || 0;
        },
        
        /*  How likely piece p is to treat wound w, as an attack is to hit (see
            Combat.critOdds, with its own luck): {chance, crit, fumble}, in %. */
        treatOdds: function(p, w) {
            const chance = this.checkChance(p, SKILL_FIRST_AID, this.treatDifficulty(w));
            return {chance, ...this.critOdds(p, null, chance)};
        },
        
        /*  What piece p adds to what it heals treating: the firstAidBonus rule's, rounded
            down, and its traits' treatHeal (see Traits.js). */
        firstAidBonus: function(p) {
            const vars = {
                ...this.statVars(p), skill:this.skillLevel(p, SKILL_FIRST_AID), value:this.skillValue(p, SKILL_FIRST_AID)
            };
            return (Math.floor(this.rule('firstAidBonus', vars)) || 0) + this.traitSum(p, 'treatHeal');
        },
        
        /*  What piece p treating a wound of damage type type with the kind of item with id
            kind heals on a success: [min, max], its heal range for it plus p's
            firstAidBonus, not below 0; or without First Aid, its share of it (see bound). */
        treatHeal: function(p, kind, type) {
            const [min, max] = this.treatRange(kind, type) ?? [0, 0], share = this.bindShare(p);
            if (share !== null) return [this.bound(min, share), this.bound(max, share)];
            const bonus = this.firstAidBonus(p);
            return [Math.max(0, min + bonus), Math.max(0, max + bonus)];
        },
        
        /*  What n HP of healing comes to without First Aid, share of it (see bindShare): whole
            points, rounded up. */
        bound: (n, share) => Math.ceil(n * share - 1e-9),
        
        /*  Piece p of yours treats wound woundId of piece q with the kind of item with id
            kind (see canTreat), for its treatCost: a d100 roll as an attack's (see treatOdds,
            Combat.outcomeOf). A success heals that wound (a critical one too) by kind's
            heal range, rolled as damage is (see Combat.rollRange), plus p's firstAidBonus;
            a critical success, by the most of that, and a critical wound is made a wound
            first (see Vitals.setCritical). Either way the item is used, the wound treated
            (wound.treated: no more First Aid for it), and First Aid earns its useXp. A
            miss does nothing (the item's kept). A fumble uses the item and makes the wound
            critical, or a critical one worse by kind's fumble range, rolled (see
            Vitals.worsenWound: that can kill). Without First Aid, there's no roll (see above).
            Logged, and shown. Returns whether it did. */
        playerTreat: function(p, q, kind, woundId) {
            return this.doAction(p, this.canTreat(p, q, kind, woundId), () => this.treatCost(p), () => {
                const wound = q.wounds.find(w => w.id === woundId),
                    item = pkg.items.get(kind), share = this.bindShare(p),
                    // (It's treated with the item, healing n)
                    treated = n => {
                        entry.hp = this.heal(q, n, {crit:true, treats:w => w === wound});
                        if (wound.treated) wound.retreated = true;
                        wound.treated = true;
                        this.removeKind(p, kind, 1);
                        this.fx(q.x, q.y, `+${entry.hp} HP`, '--heal', {});
                    };
                let entry = {kind:'treat', outcome:BOUND, a:this.whoOf(p), d:this.whoOf(q), self:p === q, item:item.name, wound:pkg.Damage.namesOf(wound.type).wound};
                if (share !== null) {
                    treated(this.bound(this.rollRange(...this.treatRange(kind, wound.type)), share));
                    this.logCombat(entry);
                    return;
                }
                const difficulty = this.treatDifficulty(wound),
                    {chance, crit, fumble} = this.treatOdds(p, wound),
                    roll = rollD100(() => this.combatRoll()),
                    outcome = this.outcomeOf(roll, chance, {crit, fumble});
                entry = {...entry, outcome, roll, chance};
                let lost = 0;
                if (outcome === OUTCOME_CRIT || outcome === OUTCOME_HIT) {
                    const bonus = this.firstAidBonus(p),
                        [min, max] = this.treatRange(kind, wound.type),
                        n = Math.max(0, (outcome === OUTCOME_CRIT ? max : this.rollRange(min, max)) + bonus);
                    if (outcome === OUTCOME_CRIT && wound.isCrit) this.setCritical(q, wound, false);
                    treated(n);
                    this.earnUseXp(p, SKILL_FIRST_AID, difficulty, true);
                } else if (outcome === OUTCOME_FUMBLE) {
                    this.removeKind(p, kind, 1);
                    entry.worse = wound.isCrit ? this.worsenWound(q, wound, this.rollRange(...item.treat.fumble)) : 0;
                    if (!wound.isCrit) this.setCritical(q, wound, true);
                    lost = entry.worse;
                    this.fx(p.x, p.y, i18n('fx-fumble'), '--miss', {follow:p.id});
                } else {
                    this.fx(q.x, q.y, 'miss', '--miss', {});
                }
                this.logCombat(entry);
                // (What a fumble did, as a wound's: a kill, then: see Game.hurt)
                if (lost > 0) {
                    this.bleed(q, lost);
                    this.hurt(q, Math.ceil(lost), null);
                }
            });
        },
        
        // ---- Lockpicking ----
        /*  Whether piece p (yours) can pick fixture f's lock: f is one you know of next to
            it (in reach: see Terrain.reachOf), locked; p is trained in Lockpicking, has a
            lock pick and the points. */
        canPickLock: function(p, f) {
            return this.canAct(p) && f?.revealedAt != null && !!f.state?.locked && this.adjacent(p, f) &&
                this.inReach(p, f.x, f.y) && this.canUseSkill(p, SKILL_LOCKPICKING) && this.countOf(p, ITEM_LOCK_PICK) > 0;
        },
        
        /*  How likely (%) piece p's lock pick is to break, each try: the lockPickBreak rule's,
            of its Lockpicking's level, from 0 to 100. */
        lockPickBreak: function(p) {
            const n = this.rule('lockPickBreak', {skill:this.skillLevel(p, SKILL_LOCKPICKING)});
            return clamp(n || 0, 0, 100);
        },
        
        /*  Piece p of yours tries to pick fixture f's lock (see canPickLock), for an action:
            a check against its lockDifficulty (XP only on a success), unlocking it on a
            success; then its pick may break (see lockPickBreak). Returns whether it tried. */
        playerPickLock: function(p, f) {
            return this.doAction(p, this.canPickLock(p, f), null, () => {
                const {success, roll, chance} = this.skillCheck(p, SKILL_LOCKPICKING, f.lockDifficulty ?? 0, 'success'),
                    broke = this.combatRoll() * 100 < this.lockPickBreak(p),
                    what = this.fixtureType(f).name;
                if (success) {
                    f.state = {...f.state, locked:false};
                    this.world.changed(); // (the enemies' ways through may change: see World.version)
                }
                if (broke) this.removeKind(p, ITEM_LOCK_PICK, 1);
                this.usedSkill(p, {kind:'pick-lock', what, success, roll, chance, broke}, f.x, f.y,
                    i18n(success ? 'fx-unlocked' : 'fx-still-locked') + (broke ? ' ' + i18n('fx-pick-broke') : ''));
            });
        },
        
        // ---- Butchering ----
        /*  The corpses piece p (yours) could butcher on the ground at (x, y), its cell or one
            next to it (in reach: see Swimming.lyingInReach): items with remainsOf.species, not
            butchered, whose species has a butchered table, if p can use Butchering (Maynard,
            12-20: it's trained) and has the points. */
        butcherables: function(p, x, y) {
            if (!this.canAct(p) || !this.canUseSkill(p, SKILL_BUTCHERING)) return [];
            return this.lyingInReach(p, x, y).filter(it => !it.butchered && pkg.species.get(it.remainsOf?.species)?.butchered);
        },
        
        /*  Piece p of yours butchers the corpse with this item id at (x, y) (see
            butcherables), for an action: a check against its species' difficulty, and on a
            success, what its butchered table rolls to, given to p (a raw hide, its species'
            own: see Hides.js). The corpse is butchered
            either way. Returns whether it did. */
        playerButcher: function(p, x, y, id) {
            const it = this.butcherables(p, x, y).find(i => i.id === id);
            return this.doAction(p, !!it, null, () => {
                const {butchered:table, hide} = pkg.species.get(it.remainsOf.species),
                    what = this.itemName(it),
                    {success, roll, chance} = this.skillCheck(p, SKILL_BUTCHERING, table.difficulty),
                    got = success ? this.giveRolled(p, table.items, this.rngFor('butcher', it.id), this.traitTimes(p, 'gathers'), null, hide) : [];
                it.butchered = true;
                this.usedSkill(p, {kind:'butcher', what, success, roll, chance, got}, x, y,
                    got.length ? got.join(', ') : i18n('fx-nothing'));
            });
        },
        
        // ---- Harvesting ----
        /*  Whether piece p (yours) can harvest fixture f: one you know of with a harvest
            (see Fixtures.js), grown, on its cell or next to it (in reach: see
            Terrain.reachOf), and p can use Harvesting (Maynard, 12-20: it's trained) and has
            the points. */
        canHarvest: function(p, f) {
            return this.canAct(p) && f?.revealedAt != null && !!this.fixtureType(f).harvest && !!f.state?.grown &&
                this.canUseSkill(p, SKILL_HARVESTING) && this.inReach(p, f.x, f.y);
        },
        
        /*  Piece p of yours harvests fixture f (see canHarvest), for an action: a check
            against its difficulty (XP only the first time: f.harvested), and on a success,
            what its items roll to, given to p. Either way it's picked, and grows back
            regrow turns later (regrowAt), or regrowOnFail, sooner, if it came to nothing. Returns whether it did. */
        playerHarvest: function(p, f) {
            return this.doAction(p, this.canHarvest(p, f), null, () => {
                const harvest = this.fixtureType(f).harvest,
                    rng = this.rngFor('harvest', this.key(f.x, f.y), this.turn),
                    {success, roll, chance} = this.skillCheck(p, SKILL_HARVESTING, harvest.difficulty,
                        f.harvested ? 'none' : 'always'),
                    got = success ? this.giveRolled(p, harvest.items, rng, this.traitTimes(p, 'gathers')) : [],
                    {min, max} = !success && harvest.regrowOnFail || harvest.regrow;
                f.state = {...f.state, grown:false};
                f.regrowAt = this.turn + rollBetween(min, max, rng);
                this.schedule('regrow', f);
                f.harvested = true;
                this.usedSkill(p, {kind:'harvest', what:this.fixtureType(f).name, success, roll, chance, got}, f.x, f.y,
                    got.length ? got.join(', ') : i18n('fx-nothing'));
            });
        },
        
        // ---- Climbing ----
        /*  How likely (in %) piece p is to make a climb of rise meters (see above). */
        climbChance: function(p, rise) {return this.checkChance(p, SKILL_CLIMBING, this.climbDifficulty(rise));},
        
        /*  The Climbing check for climb, a step's hardest ({id, rise, difficulty}: see
            Terrain.hardestClimb), by the piece making it, which earns XP only if it makes
            it. Returns {success, roll, chance}. Logged if it's made; a failure is a fall
            (see fall, fallHeight). */
        climbCheck: function(climb) {
            const p = this.pieces.get(climb.id),
                check = this.skillCheck(p, SKILL_CLIMBING, climb.difficulty, 'success');
            if (check.success) this.logCombat({kind:'climb', a:this.whoOf(p), rise:climb.rise, ...check});
            return check;
        },
        
        /*  How far a piece falls failing climb ({rise}: up, above 0) with check ({roll,
            chance}), in meters: the climbFallShare rule's share (of miss, how far its roll
            was over its chance; from 0 to 1) of the climb's height, from where it was
            still to go: up, it got the rest of the way up, so falls (1 - share) of it; down,
            it's share of it above the bottom, so falls that. */
        fallHeight: function(climb, check) {
            const miss = Math.max(0, check.roll - check.chance),
                share = clamp(this.rule('climbFallShare', {miss}) || 0, 0, 1);
            return Math.abs(climb.rise) * (climb.rise > 0 ? 1 - share : share);
        },
        
        /*  Piece p has fallen height meters, failing a climb (check, its Climbing check:
            see climbCheck, fallHeight) where it is now: it takes the fallDamage rule's HP
            (see Terrain.fallDamage, Game.damage; less, into a liquid there, see
            Swimming.fallCushion), shown and logged (seen: it was in sight where it started,
            so it's logged even if it fell out of sight, see Combat.whoOf). */
        fall: function(p, height, check, seen = false) {
            const hp = this.fallDamage(height, p.x, p.y);
            this.logCombat({kind:'fall', a:this.whoOf(p, seen), height, hp, roll:check.roll, chance:check.chance});
            this.fx(p.x, p.y, i18n('fx-fell'), '--miss', {});
            if (hp > 0) this.damage(p, hp, null, null, {type:pkg.DAMAGE_BLUDGEONING});
        }
    });
})(hc);
