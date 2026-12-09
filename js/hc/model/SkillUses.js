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
    
    First Aid ('bandage:<wound id>', with Use: see Fixtures.useActions): a piece of yours
    carrying a bandage (an item of kind ITEM_BANDAGE, anywhere in what it carries)
    bandages a wound of a piece of yours next to it, or of itself, one of a type a bandage
    treats (see Vitals.js: Wounds) that isn't bandaged yet (wound.bandaged), for an
    action: a First Aid check against the firstAidDifficulty rule's, and it heals that
    wound (a critical one too) by the firstAidHeal rule's HP (of value, its First Aid's
    value), half that on a failure; the bandage is used either way. Each wound is
    bandaged once.
    
    Lockpicking ('pick-lock', with Use): a piece of yours trained in Lockpicking, carrying a
    lock pick (ITEM_LOCK_PICK), picks the lock of a locked fixture you know of next to it
    (a door or a chest: see Fixtures.js, lock), for an action: a check against its
    lockDifficulty; on a success it's unlocked. A failure can be tried again, so only a
    success earns XP. Success or not, the pick may break: the lockPickBreak rule's % (of
    skill, its level).
    
    Butchering ('butcher:<item id>', with Use): a piece of yours butchers a corpse on the
    ground on its cell or next to it (an item with remainsOf.species, not yet butchered)
    whose species has a butchered table (see Combat.js), for an action: a check against its
    difficulty, and on a success, what its items roll to, given to the piece (what it
    can't carry falls under it). Either way, the corpse is butchered (item.butchered).
    
    Harvesting ('harvest', with Use): a piece of yours harvests a fixture you know of with a
    harvest (see Fixtures.js) that's grown, on its cell or next to it, for an action: a
    check against its difficulty, and on a success, what its items roll to, given to the
    piece. Either way it's picked (not grown), and grows back regrow turns later (rolled:
    regrowAt); only its first harvest earns XP (harvested).
    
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
            attrs:{evaluate},
            XP_UNIT, ITEM_BANDAGE, ITEM_LOCK_PICK, CHECK_VARS, USE_XP_VARS, FIRST_AID_VARS, LOCK_VARS,
            CLIMB_FALL_VARS, clamp, rollBetween, rollD100
        } = pkg,
        {I18N:{get:i18n}} = myt,
        
        SKILL_FIRST_AID = 'first_aid',
        SKILL_LOCKPICKING = 'lockpicking',
        SKILL_BUTCHERING = 'butchering',
        SKILL_HARVESTING = 'harvesting',
        SKILL_CLIMBING = 'climbing',
        BUTCHER = 'butcher:', // a Use action's name's start: then the corpse's item id
        BANDAGE = 'bandage:'; // a Use action's name's start: then the wound's id
    
    pkg.SkillUses = new JS.Module('SkillUses', {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {SKILL_FIRST_AID, SKILL_LOCKPICKING, SKILL_BUTCHERING, SKILL_HARVESTING, SKILL_CLIMBING, BUTCHER, BANDAGE},
        
        // ---- Checks ----
        /*  How likely (in %) piece p is to succeed at a task of difficulty with the skill with
            this id: the skillCheck rule's, kept from skillCheckMin to skillCheckMax. */
        checkChance: function(p, id, difficulty) {
            const rules = this.gameMap.rules,
                vars = {value:this.skillValue(p, id), difficulty},
                chance = Math.floor(evaluate(rules.skillCheck, CHECK_VARS, vars)) || 0;
            return Math.min(rules.skillCheckMax, Math.max(rules.skillCheckMin, chance));
        },
        
        /*  Piece p tries a task of difficulty with the skill with this id: a d100 roll
            against its chance (see checkChance), earning the skill the useXp rule's XP
            (with learn 'success', only if it succeeds; 'none', none). Returns {success,
            roll, chance}. */
        skillCheck: function(p, id, difficulty, learn = 'always') {
            const chance = this.checkChance(p, id, difficulty),
                roll = rollD100(() => this.combatRoll()),
                success = roll <= chance,
                vars = {difficulty, value:this.skillValue(p, id), success},
                xp = evaluate(this.gameMap.rules.useXp, USE_XP_VARS, vars);
            if (learn === 'always' || (learn === 'success' && success)) {
                this.earnXp(p, id, Math.max(0, Math.round(XP_UNIT * xp)) || 0);
            }
            return {success, roll, chance};
        },
        
        /** @private Rolls list (an item list: see Items.parseItemList) with rng, giving
            what comes of it to piece p (what it can't carry falls under it). Returns the
            labels of what it got. */
        giveRolled: function(p, list, rng) {
            const got = {inventory:{items:[]}};
            this.rollItems(got, list, rng);
            const labels = got.inventory.items.map(it => this.itemLabel(it));
            for (const it of got.inventory.items) this.giveItem(p, it);
            return labels;
        },
        
        /** @private Piece p has done a skill's thing (see above): logged (entry, with a and
            the turn), shown over (x, y) as text, then its action spent. */
        usedSkill: function(p, entry, x, y, text) {
            this.logCombat({a:this.whoOf(p), ...entry});
            this.fx(x, y, text, entry.success ? '--gain' : '--miss', {});
            this.spend(p);
            this.afterPlayerAction();
        },
        
        // ---- First Aid ----
        /*  Piece q's wounds a bandage could treat: of a type a bandage treats (see
            Vitals.js, Wounds), not bandaged yet. */
        bandageable: function(q) {
            return (q?.wounds ?? []).filter(w => pkg.woundTypes.get(w.type)?.bandage && !w.bandaged);
        },
        
        /*  Whether piece p (yours) can bandage piece q (wound id woundId of it, if given,
            else any): q is yours, it or next to it (in reach, any of it, feet to head: see
            Terrain.reachOf), with a wound a bandage could treat (see bandageable); p has a
            bandage and the points, and isn't asleep. */
        canBandage: function(p, q, woundId = null) {
            return !this.over && p?.owner === 'player' && q?.owner === 'player' &&
                this.inReach(p, q.x, q.y, this.heightOf(q)) &&
                this.bandageable(q).some(w => woundId === null || w.id === woundId) &&
                this.countOf(p, ITEM_BANDAGE) > 0 && this.canAfford(p);
        },
        
        /*  What bandaging would heal piece p's patient: the firstAidHeal rule's HP, of its
            First Aid's value (half on a failure). */
        firstAidHeal: function(p) {
            return Math.max(0, evaluate(this.gameMap.rules.firstAidHeal, FIRST_AID_VARS, {
                value:this.skillValue(p, SKILL_FIRST_AID)
            })) || 0;
        },
        
        /*  Piece p of yours bandages wound woundId of piece q (see canBandage), for an
            action: a First Aid check, a bandage used, and that wound healed, a critical one
            too (all of firstAidHeal, or half on a failure), and bandaged. Returns whether
            it did. */
        playerBandage: function(p, q, woundId) {
            const done = this.canBandage(p, q, woundId);
            if (done) {
                const difficulty = this.gameMap.rules.firstAidDifficulty,
                    {success, roll, chance} = this.skillCheck(p, SKILL_FIRST_AID, difficulty),
                    wound = q.wounds.find(w => w.id === woundId),
                    hp = this.heal(q, this.firstAidHeal(p) * (success ? 1 : 0.5), {crit:true, treats:w => w === wound});
                this.removeKind(p, ITEM_BANDAGE, 1);
                wound.bandaged = true;
                this.logCombat({kind:'bandage', a:this.whoOf(p), d:this.whoOf(q), self:p === q, roll, chance, hp});
                this.fx(q.x, q.y, `+${hp} HP`, '--heal', {});
                this.spend(p);
                this.afterPlayerAction();
            }
            return done;
        },
        
        // ---- Lockpicking ----
        /*  Whether piece p (yours) can pick fixture f's lock: f is one you know of next to
            it (in reach: see Terrain.reachOf), locked; p is trained in Lockpicking, has a
            lock pick and the points. */
        canPickLock: function(p, f) {
            return !this.over && p?.owner === 'player' && f?.revealedAt != null && !!f.state?.locked &&
                this.adjacent(p, f) && this.inReach(p, f.x, f.y) && this.canUseSkill(p, SKILL_LOCKPICKING) &&
                this.countOf(p, ITEM_LOCK_PICK) > 0 &&
                this.canAfford(p);
        },
        
        /*  How likely (%) piece p's lock pick is to break, each try: the lockPickBreak rule's,
            of its Lockpicking's level, from 0 to 100. */
        lockPickBreak: function(p) {
            const n = evaluate(this.gameMap.rules.lockPickBreak, LOCK_VARS, {skill:this.skillLevel(p, SKILL_LOCKPICKING)});
            return clamp(n || 0, 0, 100);
        },
        
        /*  Piece p of yours tries to pick fixture f's lock (see canPickLock), for an action:
            a check against its lockDifficulty (XP only on a success), unlocking it on a
            success; then its pick may break (see lockPickBreak). Returns whether it tried. */
        playerPickLock: function(p, f) {
            const done = this.canPickLock(p, f);
            if (done) {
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
            }
            return done;
        },
        
        // ---- Butchering ----
        /*  The corpses piece p (yours) could butcher on the ground at (x, y), its cell or one
            next to it (in reach: see Terrain.reachOf): items with remainsOf.species, not
            butchered, whose species has a butchered table, if p has the points. */
        butcherables: function(p, x, y) {
            if (this.over || p?.owner !== 'player' || !this.canAfford(p) || !this.inReach(p, x, y)) return [];
            return (this.groundAt(x, y)?.inventory.items ?? [])
                .filter(it => !it.butchered && pkg.species.get(it.remainsOf?.species)?.butchered);
        },
        
        /*  Piece p of yours butchers the corpse with this item id at (x, y) (see
            butcherables), for an action: a check against its species' difficulty, and on a
            success, what its butchered table rolls to, given to p. The corpse is butchered
            either way. Returns whether it did. */
        playerButcher: function(p, x, y, id) {
            const it = this.butcherables(p, x, y).find(i => i.id === id),
                done = !!it;
            if (done) {
                const table = pkg.species.get(it.remainsOf.species).butchered,
                    what = this.itemName(it),
                    {success, roll, chance} = this.skillCheck(p, SKILL_BUTCHERING, table.difficulty),
                    got = success ? this.giveRolled(p, table.items, this.rngFor('butcher', it.id)) : [];
                it.butchered = true;
                this.usedSkill(p, {kind:'butcher', what, success, roll, chance, got}, x, y,
                    got.length ? got.join(', ') : i18n('fx-nothing'));
            }
            return done;
        },
        
        // ---- Harvesting ----
        /*  Whether piece p (yours) can harvest fixture f: one you know of with a harvest
            (see Fixtures.js), grown, on its cell or next to it (in reach: see
            Terrain.reachOf), and p has the points. */
        canHarvest: function(p, f) {
            return !this.over && p?.owner === 'player' && f?.revealedAt != null && !!this.fixtureType(f).harvest &&
                !!f.state?.grown && this.inReach(p, f.x, f.y) && this.canAfford(p);
        },
        
        /*  Piece p of yours harvests fixture f (see canHarvest), for an action: a check
            against its difficulty (XP only the first time: f.harvested), and on a success,
            what its items roll to, given to p. Either way it's picked, and grows back
            regrow turns later (regrowAt). Returns whether it did. */
        playerHarvest: function(p, f) {
            const done = this.canHarvest(p, f);
            if (done) {
                const harvest = this.fixtureType(f).harvest,
                    rng = this.rngFor('harvest', this.key(f.x, f.y), this.turn),
                    {success, roll, chance} = this.skillCheck(p, SKILL_HARVESTING, harvest.difficulty,
                        f.harvested ? 'none' : 'always'),
                    got = success ? this.giveRolled(p, harvest.items, rng) : [],
                    {min, max} = harvest.regrow;
                f.state = {...f.state, grown:false};
                f.regrowAt = this.turn + rollBetween(min, max, rng);
                f.harvested = true;
                this.usedSkill(p, {kind:'harvest', what:this.fixtureType(f).name, success, roll, chance, got}, f.x, f.y,
                    got.length ? got.join(', ') : i18n('fx-nothing'));
            }
            return done;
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
                share = clamp(evaluate(this.gameMap.rules.climbFallShare, CLIMB_FALL_VARS, {miss}) || 0, 0, 1);
            return Math.abs(climb.rise) * (climb.rise > 0 ? 1 - share : share);
        },
        
        /*  Piece p has fallen height meters, failing a climb (check, its Climbing check:
            see climbCheck, fallHeight) where it is now: it takes the fallDamage rule's HP
            (see Terrain.fallDamage, Game.damage), shown and logged. */
        fall: function(p, height, check) {
            const hp = this.fallDamage(height);
            this.logCombat({kind:'fall', a:this.whoOf(p), height, hp, roll:check.roll, chance:check.chance});
            this.fx(p.x, p.y, i18n('fx-fell'), '--miss', {});
            if (hp > 0) this.damage(p, hp, null, null, {type:pkg.WOUND_CRUSH});
        }
    });
})(hc);
