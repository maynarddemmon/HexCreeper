/*  Stats, levels and combat (a module included in Game).
    
    What a creature is (its species, backgrounds and profile), and character creation:
    see Characters.js.
    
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
    
    Fighting enemies earns their xp, by skill, and shares some with those that lead it (see
    Skills.js); at the xpToLevel rule's xp a piece goes up a level, and its max HP
    with it (and its HP by as much: see levelUp). XP is kept in hundredths (XP_UNIT a
    point), as whole numbers, so small shares aren't lost.
    
    Stat points: each level up gives a piece the statPointsPerLevel rule's points to
    spend on its stats (and skill points: see Skills.js) (piece.statPoints: {available, spent},
    spent being all it has spent in all); your character starts with the creationPoints rule's
    (Maynard, 12-18: see Characters.makeCharacter). The character sheet spends them when you
    like (see spendStatPoints), each point up a stat costing the statCost rule's (see
    statPointCost: more the further above its base it goes); a stat can only go up by them,
    never down (but at creation: see Characters.creationCost).
    
    What happens is kept in the combat log (Game.combatLog, the entries of the last
    logTurns rule's turns, not saved: Maynard, 12-19; nothing of a piece you can't see,
    see logCombat), as plain data for the view to put into words: {turn, kind, ...}, kind one of
    'hit' (a, d, roll, chance, dmg), 'soak' and 'miss' (a, d, roll, chance), 'harm' (d,
    dmg: from a harm tile), 'destroyed' (d, linked: how many linked below it went too),
    'xp' (a, xp: in hundredths, skills: [[id, xp]], what each skill got), 'skill' (a,
    skill, level: a skill up a level), 'level' (a, level), 'teleport' (a, carried: how many
    linked below it went with it; see Movement.teleportStep), 'enter-map' (a, map: the name of
    the map it went into) and 'multikill' (count: the kills of one action, when more than one).
    a and d (attacker, defender) are who they were (see whoOf), so an entry still reads the same
    once the piece is gone.
    
    Action points: a piece acts (moves, attacks, swaps, detaches, attaches...) by spending
    them, the actionCost rule's an action (at least MIN_COST; a jump too, but it exhausts
    the piece; a step onto dear going more: see moveCost), so only with that many. They're kept
    in hundredths (AP_UNIT a point), as whole numbers, so they add up exactly. At the end of
    each turn, after the enemies', every piece but an exhausted one (see Effects.js) gets back
    the apRecovery rule's points, up to its pool, the apPool rule's (but at least a point, and
    an action, so everything can act). A new piece starts with none (but your core starts a game
    with an action's). When an enemy first comes into your sight it gets the apInitiative rule's
    points, how quick it is to notice you and act, and your pieces theirs too (once a turn), up
    to their pools. The rules are of a piece's level and stats, not rounded. */
(pkg => {
    'use strict';
    
    const {
            AP_UNIT, STATS,
            VAR_LEVEL,
            EFFECT_EXHAUSTED, EFFECT_RALLYING, EFFECT_RALLIED,
            isNatNum, rollD100, clamp,
            TERRAIN_STEPS_PER_METER,
            OUTCOME_CRIT, OUTCOME_HIT, OUTCOME_MISS, OUTCOME_FUMBLE, EFFECT_OFF_BALANCE, EFFECT_PINNED, SKILL_LUCK, SKILL_DODGE, SKILL_UNARMED
        } = pkg,
        
        {I18N:{get:i18n}} = myt,
        
        // What a fumble does (see fumble)
        FUMBLE_OFF_BALANCE = 'off_balance',
        FUMBLE_DROP = 'drop',
        FUMBLE_BREAK = 'break',
        FUMBLE_WEAR = 'wear',
        
        /*  What the damageRoll rule (of rules) comes to for a range of min to max and the
            rolls roll and roll2: a whole number, not below 0. */
        rolled = (rules, min, max, roll, roll2) =>
            Math.max(0, Math.floor(pkg.settings.evaluateRule(rules, 'damageRoll', {min, max, roll, roll2})) || 0),
        
        ROLL_ODDS = new Map(), // damageRoll rule|min|max -> each roll's odds, before armor (see damageOdds)
        ODDS_STEPS = 60,       // rolls tried each way in damageOdds (exact for ranges of 1 to 6, 10, 12... values)
        
        GUARD_HP = 0.25,       // the least of its HP one takes a blow for another with (see guardedBy)
        MIN_COST = 10,         // the least an action can cost (so there's an end to them)
        
        /*  What doing these costs: each the rule of its id (of the piece's level and stats:
            see Settings.js), and a method of the same name, its cost to piece p in action
            points (see apRule), at least MIN_COST (see costing). An action (a step, an
            attack, a jump: a move's cost is by it, see moveCost); a rally (see below);
            taking an item, dropping one, transferring one, and equipping or unequipping one
            (but for a kind with its own cost: see equipCostOf); filling a flask and pouring
            one out (see Liquids.js); soaking something up and wringing it out (see
            Absorbents.js); shovelling (see Digging.js); repairing (see Repair.js); standing
            up and lying down (see Prone.js); praying (see Prayer.js); and getting out what's
            thrown, if it's packed (see Attacks.throwCost). Of HANDLING, times what p's
            traits make handling things cost (see Traits.js, handling). */
        ACTION_COSTS = ['actionCost', 'rallyCost', 'takeCost', 'dropCost', 'transferCost', 'equipCost', 'fillCost',
            'pourCost', 'soakCost', 'wringCost', 'shovelCost', 'repairCost', 'standUpCost', 'layDownCost',
            'prayCost', 'unpackCost'],
        HANDLING = new Set(['takeCost', 'dropCost', 'transferCost', 'equipCost', 'unpackCost']),
        LEVEL_UP_MS = 1400;    // how long the rings of a level up animation take to play
    
    pkg.Combat = new JS.Module('Combat', {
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
        ...Object.fromEntries(ACTION_COSTS.map(id => [id, HANDLING.has(id) ?
            function(p) {return this.costing(this.apRule(id, p) * this.traitTimes(p, 'handling'));} :
            function(p) {return this.costing(this.apRule(id, p));}])),
        
        /*  What an action costing cost (hundredths) costs, rounded: at least MIN_COST.
            Every action point cost is (a move's, by its action's). */
        costing: function(cost) {return Math.max(MIN_COST, Math.round(cost));},
        
        /*  What piece p spends on move m (from legalMoves or resolveStep): an action for an
            attack; for a step, an action times what the step costs (see Terrain.stepCost:
            onto dear going, and climbing, and Prone.gripCost: in crampons), but
            never more than its pool, so dear going and climbs are slow but never a wall.
            posOf(id): where each piece steps from, [x, y] (where it is, if not given: the
            enemies' planning gives where it would be). */
        moveCost: function(p, m, posOf = id => {
            const q = this.pieces.get(id);
            return [q.x, q.y];
        }) {
            const action = this.actionCost(p);
            if (m.attack || !m.moves?.length) return action;
            // (Each by its own height, for wading: see Swimming.wadeFactor)
            const mult = Math.max(...m.moves.map(([id, x, y]) => {
                const q = this.pieces.get(id);
                return this.stepCost(...posOf(id), x, y, this.heightOf(q), this.traitHas(q, 'roughGround'), this.traitHas(q, 'swims')) * this.gripCost(this.gripOf(q), x, y);
            }));
            const cost = Math.round(action * mult);
            // (Its pool's never less than an action: see apMax)
            return Math.max(MIN_COST, cost > action ? Math.min(this.apMax(p), cost) : cost);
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
            // (What killing gave it back, once what it did is paid for: see Game.hurt)
            if (p.killAp) {
                this.giveAp(p, p.killAp);
                delete p.killAp;
            }
        },
        
        /*  Piece p gets ap more action points, up to its pool (but never loses any). */
        giveAp: function(p, ap) {p.ap = Math.max(p.ap, Math.min(this.apMax(p), p.ap + ap));},
        
        /*  The end of a turn: every piece but an exhausted one gets back its recovery, up
            to its pool; one that crawled this turn (stepped while prone: see Prone.js), the
            crawlAPRecovery rule's share of it. */
        recoverAp: function() {
            const crawl = Math.max(0, this.gameMap.rules.crawlAPRecovery ?? 1);
            for (const p of this.mapPieces()) {
                if (!this.effectOn(p, EFFECT_EXHAUSTED)) this.giveAp(p, Math.round(this.apRecovery(p) * (p.crawled ? crawl : 1)));
                delete p.crawled;
            }
        },
        
        // ---- Rally ----
        // A piece of yours that's hurt can rally, if it has a trait for it (Maynard, 12-27: see
        // Traits.js, rally), for the rallyCost rule's action points
        // (at least MIN_COST): it's rallying (see Effects.js) for the rallyTurns rule's
        // turns (at least 1), and gets back the rallyAmount rule's HP at the end of each
        // (housekeeping, before the countdown), up to its max. It has rallied for the
        // rallyRefresh rule's turns (counting from then), and can't rally again until both
        // are over. (What it costs: rallyCost, see ACTION_COSTS.)
        
        // ---- Items ----
        // (What taking an item, dropping one, transferring one and equipping one cost a
        // piece: takeCost, dropCost, transferCost and equipCost, see ACTION_COSTS.)
        // What equipping (or unequipping) item it costs piece p: its kind's equip cost, if
        // it has one (at least MIN_COST), else the equipCost rule's; drawn from a sheath,
        // or put back in one (Maynard, 12-16: a scabbard; see Equipment.sheathFor, unless
        // sheath is given, or null for none), times its equipFactor.
        equipCostOf: function(p, it, sheath = this.sheathFor(p, it)) {
            const cost = this.itemKind(it).equip?.cost,
                factor = sheath ? this.inventoryLimits(sheath).equipFactor : 1;
            return this.costing((cost == null ? this.equipCost(p) : cost * AP_UNIT * this.traitTimes(p, 'handling')) * factor);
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
            return this.canAct(p, 'rallyCost') && this.traitHas(p, 'rally') && this.isHurt(p) && !this.effectOn(p, EFFECT_RALLYING) &&
                !this.effectOn(p, EFFECT_RALLIED) && !p.rallied;
        },
        playerRally: function(p) {
            // (It spends first, then it rallies)
            return this.doAction(p, this.canRally(p), false, () => {
                this.spend(p, this.rallyCost(p));
                const by = this.traitHas(p, 'inspires') ? this.neighbors(p.x, p.y).map(([x, y]) => this.pieceAt(x, y)) : [];
                // (With a trait for it, those next to it that are hurt too, whether or not they
                // could themselves: see Traits.js, inspires)
                for (const q of [p, ...by]) {
                    if (q !== p && (q?.owner !== p.owner || !this.isHurt(q) || q.rallied || this.effectOn(q, EFFECT_RALLIED))) continue;
                    // (Rallied, its cooldown, once it's over: see Needs.startCooldowns)
                    this.addEffect(q, EFFECT_RALLYING, Math.max(1, this.statRule('rallyTurns', q)));
                    q.rallied = true;
                }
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
        
        /*  Enemies coming into your sight, near enough to matter (see Stealth.enemiesNear), for the
            first time (piece.noticed): each gets its
            initiative's points, and if any did, your pieces get theirs, once a turn
            (GameMap.initiativeTurn). */
        noticeEnemies: function() {
            const seen = this.enemiesNear().filter(e => !e.noticed);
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
            // a reach weapon takes, see Attacks.reachCrowdingAdj, and attacking from prone,
            // see Prone.proneAttackAdj, or from the water, see Swimming.swimAttackAdj; and d's
            // defense with what being flanked takes, see flanking, and lying prone adds, see
            // Prone.proneDefenseAdj.)
            const [ax, ay] = at?.a ?? [a.x, a.y],
                [dx, dy] = at?.d ?? [d.x, d.y],
                accuracy = at?.accuracy ?? this.accuracyOf(a, at?.attack),
                chance = Math.floor(this.rule('hitChance', {
                    accuracy:accuracy + (this.surfaceAt(ax, ay)?.offenseAdj ?? 0) + this.highGroundAdj(ax, ay, dx, dy, this.floatOf(a, ax, ay) - this.floatOf(d, dx, dy)) +
                        this.reachCrowdingAdj(a, ax, ay, at?.attack, accuracy) + this.proneAttackAdj(a, at?.attack, accuracy) +
                        this.swimAttackAdj(accuracy, a, d, at?.attack?.kind, ax, ay, dx, dy),
                    defense:(at?.defense ?? this.defenseOf(d)) + (this.surfaceAt(dx, dy)?.defenseAdj ?? 0) +
                        (at?.flank ?? this.flanking(d, {by:a}).adj) + this.proneDefenseAdj(d, at?.attack)
                })) || 0;
            return Math.min(this.gameMap.rules.hitMax, Math.max(this.gameMap.rules.hitMin, chance));
        },
        
        /*  What an attacker at (ax, ay) gains in accuracy against (dx, dy) by where it stands:
            the highGround rule's, of how many meters higher it stands (see
            Terrain.standingTop; lower, negative), and floats, meters more (see
            Swimming.floatOf); nothing against a wall, which goes up to the ceiling. */
        highGroundAdj: function(ax, ay, dx, dy, floats = 0) {
            if (this.isWall(dx, dy)) return 0;
            const height = (this.standingTop(ax, ay) - this.standingTop(dx, dy) - this.world.liftTo(ax, dx)) / TERRAIN_STEPS_PER_METER + floats;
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
            says (for the enemies' planning: see SquadAI.js). One with a trait for it can't
            be, with one of its side next to it (see Traits.js, holdsLine). by: the attacker, if
            that matters: for all but one that distracts d (see distracted), it's flanked as if
            from opposite sides, by that one alone too. */
        flanking: function(d, where = {}) {
            const dirs = pkg.hex.dirs,
                {x = d.x, y = d.y} = where,
                hostileAt = where.hostileAt ?? ((hx, hy) => {
                    const q = this.pieceAt(hx, hy);
                    return !!q && this.isFoe(q, d) && this.meleeReaches(q, hx, hy, d, x, y);
                }),
                // (Next to it through a bridge too: see Terrain.step)
                at = this.neighbors(x, y).map(([hx, hy], i) => hostileAt(hx, hy) ? i : -1).filter(i => i >= 0),
                count = at.length;
            let gap = 0;
            for (const i of at) {
                for (const j of at) gap = Math.max(gap, Math.min(Math.abs(i - j), dirs.length - Math.abs(i - j)));
            }
            const {flankOpposite, flankSplit, flankAdjacent} = this.gameMap.rules,
                per = !count || this.holdsLine(d, x, y) ? 0 :
                    !where.hostileAt && this.distracted(d, where.by) ? flankOpposite :
                    count < 2 ? 0 : gap >= 3 ? flankOpposite : gap === 2 ? flankSplit : flankAdjacent;
            return {count, per, adj:per ? -per * count : 0};
        },
        
        /*  Whether piece d has its mind on one next to it with a trait for it (Maynard, 12-27: see
            Traits.js, distracts), awake, that could strike it, other than by (whom it's no help
            to itself). */
        distracted: function(d, by = null) {
            return this.neighbors(d.x, d.y).some(([x, y]) => {
                const q = this.pieceAt(x, y);
                return !!q && q !== by && this.isFoe(q, d) && this.traitHas(q, 'distracts') && !this.isAsleep(q) && this.meleeReaches(q, x, y, d);
            });
        },
        
        /*  Whether piece d, at (x, y), can't be flanked there, with traits for it (see
            flanking, Traits.js): with one of its side next to it, or with none within so many
            hexes. */
        holdsLine: function(d, x = d.x, y = d.y) {
            const alone = this.traitSum(d, 'solitary');
            if (alone > 0 && !this.nearPieces().some(q => q !== d && q.owner === d.owner && this.cellDist(q, {x, y}) <= alone)) return true;
            return this.traitHas(d, 'holdsLine') && this.neighbors(x, y).some(([nx, ny]) => {
                const q = this.pieceAt(nx, ny);
                return !!q && q !== d && q.owner === d.owner;
            });
        },
        
        /*  Whether attacker a is flanking piece d (see flanking): d's flanked, and a is one of
            those next to it doing it; or from anywhere, if another distracts it (see
            distracted). */
        isFlanking: function(a, d) {
            return this.isFoe(a, d) && (this.adjacent(a, d) && this.meleeReaches(a, a.x, a.y, d) || this.distracted(d, a)) &&
                this.flanking(d, {by:a}).adj < 0;
        },
        
        /*  What attacker a's traits (and those lent to it: see Traits.traitsWith) add to its
            damage against a piece it's flanking (Maynard, 12-27: see Traits.js, flankDamage). */
        flankDamage: function(a) {return this.traitSum(a, 'flankDamage');},
        
        /*  What flanking piece d adds to attacker a's damage as they stand: 0 if it isn't. */
        flankExtra: function(a, d) {
            const n = this.flankDamage(a);
            return n && this.isFlanking(a, d) ? n : 0;
        },
        
        /*  What attacker a's traits (and those lent to it) add up to of field (sneakDamage,
            sneakCrit: see Traits.js) against piece d: 0 if d has noticed your pieces (see
            Stealth.isUnaware), or for an enemy, but for its first blow from hiding (see
            Stealth.strikesFromHiding). */
        sneakExtra: function(a, d, field) {
            return d && (this.isUnaware(d) || a.ambush) && this.isFoe(a, d) ? this.traitSum(a, field) : 0;
        },
        
        /*  The damage attacker a's hit does, before armor, by damage type (see Damage.js):
            [{type, min, max, raw:[min, max]}], in the dice's order: its weapon's (what it
            has equipped as its weapon: see Equipment.equipment), or if it has none (or one
            without damage), its own; or with attack (a throw or shot: see Attacks.js),
            what's thrown or shot. Its damage bonus (its rule's), and extra (see
            flankExtra), go on the first; none below 0. */
        damageParts: function(a, attack, extra = 0) {
            const [dice, rule] = this.attackDamage(a, attack),
                // (And what its weapon's condition adds, and how well it's made: see
                // Durability.js, Quality.js)
                weapon = this.attackingWith(a, attack),
                bonus = extra + (rule ? this.attackRule(rule, a, attack) : 0) + (this.conditionOf(weapon)?.damage ?? 0) + this.qualityDamage(weapon) + this.keenDamage(weapon) +
                    this.boonOf(a, 'damage'); // (what one that leads it adds: see Boons.js)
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
        /*  Piece p's armor against damage type type: its own (its profile's), its
            traits' (see Traits.js), what a shield next to it gives it (see
            Attacks.sharedShield), what it has equipped (each its own: see Damage.valueOf), and,
            if that's more than 0, what its skills with what it wears add (see
            Skills.wornBonuses). Less than 0, it takes more. */
        armorFor: function(p, type) {
            // (Each times what its condition multiplies it by, rounded: see Durability.js; and
            // more, the better it's made: see Quality.js)
            const worn = Math.round(this.equipment(p).reduce((n, it) =>
                    n + this.itemArmor(it, type) * (this.conditionOf(it)?.armor ?? 1), 0));
            return pkg.Damage.sumOf([p.armor, ...this.traitMaps(p, 'armor')], type) + this.sharedShield(p).armor(type) + worn +
                (worn > 0 ? this.wornBonus(p, 'armor') : 0);
        },
        
        /*  Piece p's armor, by damage type, for each it has any against: {type:n} (see
            armorFor). */
        armorOf: function(p) {
            return Object.fromEntries(pkg.Damage.typesIn().map(t => [t, this.armorFor(p, t)]).filter(([, n]) => n));
        },
        
        /*  Piece p's resistance to damage type type (damage reduction no penetration gets
            through: less than 0, it takes more): its species', its own (its profile's),
            its traits' (see Traits.js) and what it has equipped (Maynard, 12-22: a ring of
            fire), added up. */
        resistanceFor: function(p, type) {
            return pkg.Damage.sumOf([pkg.species.get(p.species)?.resistance, p.resistance, ...this.traitMaps(p, 'resistance'),
                ...this.equipment(p).filter(it => !this.isWornOut(it)).map(it => this.itemResistance(it)).filter(Boolean)], type);
        },
        
        /*  Piece p's resistance, by damage type, for each it has any to: {type:n} (see
            resistanceFor). */
        resistanceOf: function(p) {
            return Object.fromEntries(pkg.Damage.typesIn().map(t => [t, this.resistanceFor(p, t)]).filter(([, n]) => n));
        },
        
        /*  The % chance piece p ignores damage of type type, from 0 to 100: its species',
            its own (its profile's) and its traits' (see Traits.js), combined as chances
            (Maynard, 12-14: 50% and 90%, 95%, 1 − 0.5 × 0.1). */
        immunityFor: function(p, type) {
            const {valueOf} = pkg.Damage,
                through = [pkg.species.get(p.species)?.immunities, p.immunities, ...this.traitMaps(p, 'immunities')]
                    .reduce((n, m) => n * (1 - clamp(valueOf(m, type), 0, 100) / 100), 1);
            return clamp(Math.round(100 * (1 - through) * 1e6) / 1e6, 0, 100);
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
            ItemKinds.js, tool), and its damage by what a's traits do (see Traits.js,
            breaks): {penetration, damage}, each 1 if it isn't one. */
        toolBonus: function(a, attack, against) {
            // (Not a broken one: see Durability.js)
            const weapon = against && a && (!attack || attack.kind === 'melee') ? this.equippedIn(a, 'weapon') : null,
                tool = weapon && !this.isBroken(weapon) ? this.itemKind(weapon).tool : null,
                parts = !tool ? [] : against.solid ? [tool.solids, against.material?.organic ? tool.organic : null] :
                    against.fixture ? [tool.fixtures] : [];
            return parts.filter(Boolean).reduce((b, m) => ({penetration:b.penetration * m.penetration, damage:b.damage * m.damage}),
                {penetration:1, damage:against && a ? this.traitTimes(a, 'breaks') : 1});
        },
        
        /*  What stops attacker a's damage (with attack) on d: a piece, or a number (a wall's
            or a fixture's DR, against every type alike): type => {armor (after a's
            penetration: not below 0, unless it was), resistance, immunity} (see above). With
            against (what d is, a number: see toolBonus; with a fixture's immunities, by type),
            a's digging tool's penetration against it (rounded down), and what it multiplies its damage by (the guard's
            scale: see rangeThrough, hitDamage). Against a piece, what flanking it, or its not
            having noticed a, adds to a's damage goes with it (the guard's extra: see
            flankExtra, sneakExtra). */
        guardOf: function(d, a = null, attack = null, against = null) {
            const bonus = this.toolBonus(a, attack, against),
                through = (armor, type) => armor > 0 && a ?
                    Math.max(0, armor - Math.floor(this.penetrationFor(a, attack, type) * bonus.penetration)) : armor;
            if (typeof d === 'number') {
                const guard = type => ({armor:through(d, type), resistance:0, immunity:pkg.Damage.valueOf(against?.immunities, type)});
                guard.scale = bonus.damage;
                return guard;
            }
            const guard = type => ({
                armor:through(this.armorFor(d, type), type), resistance:this.resistanceFor(d, type),
                immunity:this.immunityFor(d, type)
            });
            guard.extra = a ? this.flankExtra(a, d) + this.sneakExtra(a, d, 'sneakDamage') : 0;
            return guard;
        },
        
        /** @private Attacker a's damage parts (with attack, and guard's extra: see
            damageParts), each times guard's scale (a digging tool's, against what it's for: see
            guardOf), rounded. */
        _scaledParts: function(a, attack, guard) {
            const s = guard.scale ?? 1, parts = this.damageParts(a, attack, guard.extra);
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
        
        /*  How likely each roll of min to max (see rollRange) is: [odds], by what it comes
            to (none, for one it can't), worked out once for each damageRoll rule. */
        rollOdds: function(min, max) {
            const rules = this.gameMap.rules,
                memo = rules.damageRoll + '|' + min + '|' + max;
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
            of chance and their luck (a's less d's, from -100 to 100: see luckOf), crit with
            what a's traits add against one that hasn't noticed it (see sneakExtra), no more
            than the hit chance and the miss chance. */
        critOdds: function(a, d, chance) {
            const vars = {chance, luck:clamp(this.luckOf(a) - this.luckOf(d), -100, 100)};
            return {
                crit:clamp((this.rule('critChance', vars) || 0) + this.sneakExtra(a, d, 'sneakCrit'), 0, chance),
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
            its own cell; what's shot breaks (what's thrown lands astray instead: see
            Attacks.landingOf; Maynard, 12-12); a melee attacker's weapon that wears, and isn't
            broken, wears badly (see Durability.wear). Logged, and shown. Returns whether
            what's shot broke (see Attacks.spendMissile). */
        fumble: function(a, attack) {
            const rules = this.gameMap.rules,
                melee = !attack || attack.kind === 'melee',
                weapon = melee ? this.equippedIn(a, 'weapon') : null,
                options = [
                    [FUMBLE_OFF_BALANCE, rules.fumbleOffBalance], [FUMBLE_DROP, weapon ? rules.fumbleDrop : 0],
                    [FUMBLE_BREAK, attack?.kind === 'ranged' ? rules.fumbleBreak : 0],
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
            otherwise. With critShare (0 to 1), that share of the hits are critical hits. With
            extra, that's what flanking d adds to it (for the enemies' planning: see
            flankDamage), not what it does as they stand. */
        damageOdds: function(a, d, attack, critShare = 0, extra = null) {
            const guard = this.guardOf(d, a, attack),
                rollOdds = (min, max) => this.rollOdds(min, max),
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
                parts = this.damageParts(a, attack, extra ?? guard.extra),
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
        /*  Who piece p is, for the log: {owner, core (whether it's your core), enemyId,
            hidden (Maynard, 12-19: not one of yours, and out of your sight, or lurking: see Sight.js,
            inSight; unless seen, it was in sight where it started, so that a fall or a
            current that takes it out of sight is told: Maynard, 12-19)}. */
        whoOf: function(p, seen = false) {
            const who = {owner:p.owner, core:p.id === this.playerCoreId};
            if (p.name) who.name = p.name;
            if (p.enemyId) who.enemyId = p.enemyId;
            if (p.owner !== 'player' && (this.isLurking(p) || !seen && !this.inSight(p.x, p.y))) who.hidden = true;
            return who;
        },
        
        /*  Adds entry ({kind, ...}) to the combat log, for this turn; but not if every
            piece it names (a, d) is hidden, out of your sight (Maynard, 12-19: what you
            couldn't have seen isn't told you; one that hurts a piece of yours is, unnamed:
            see LogText.logName). What's older than the logTurns rule's turns goes. */
        logCombat: function(entry) {
            const who = [entry.a, entry.d].filter(Boolean);
            if (who.length && who.every(w => w.hidden)) return;
            const log = this.combatLog, keep = this.gameMap.rules.logTurns ?? 1000;
            log.push({turn:this.turn, ...entry});
            // (The first still recent enough: there's always one, this)
            const first = log.findIndex(e => e.turn > this.turn - keep);
            if (first > 0) log.splice(0, first);
        },
        
        /*  The next roll for combat, from 0 up to (not including) 1, in turn from the seed
            (combatRolls, saved with the game). */
        combatRoll: function() {
            return this.rngFor('combat', this.combatRolls++)();
        },
        
        /*  Whom attacker a's blow at piece d falls on: d, or one of its side next to it with a
            trait to take it (see Traits.js, guards), by its chance: on its feet, awake, and
            with a quarter of its HP left. */
        guardedBy: function(a, d) {
            if (!this.isFoe(a, d)) return d;
            for (const [x, y] of this.neighbors(d.x, d.y)) {
                const q = this.pieceAt(x, y), chance = q && q !== d && q.owner === d.owner ? this.traitSum(q, 'guards') : 0;
                if (chance > 0 && !this.isDown(q) && !this.isProne(q) && this.hpOf(q) >= GUARD_HP * this.baseMaxHpOf(q) &&
                    rollD100(() => this.combatRoll()) <= chance) {
                    this.logCombat({kind:'guarded', a:this.whoOf(q), d:this.whoOf(d)});
                    this.fx(q.x, q.y, i18n('fx-guarded'), '--gain', {follow:q.id});
                    return q;
                }
            }
            return d;
        },
        
        /*  Attacker a attacks piece d: a hit roll, then damage, less its armor (see above).
            Another may take it (see guardedBy). With attack (see Attacks.attackOption), as
            that: reach, a throw or a shot (what's shot lands by d, hit or miss, and what's
            thrown, hitting it; missing, a throw lands astray: see Attacks.landingOf,
            spendMissile). Returns the pieces destroyed (see damage), or [] if none. */
        strike: function(a, d, attack) {
            d = this.guardedBy(a, d);
            // (For a follower on the defensive, hit or not: see AutoFight.js)
            if (d.owner === 'player' && a.owner !== 'player') d.attackedOn = this.turn;
            this.strikesFromHiding(a); // (see Stealth.js)
            const roll = rollD100(() => this.combatRoll()),
                chance = this.hitChance(a, d, attack ? {attack} : null),
                // (A critical hit, or a fumble: see critOdds, outcomeOf)
                outcome = this.outcomeOf(roll, chance, this.critOdds(a, d, chance)),
                [x, y] = this.landingOf(a, attack, [d.x, d.y], roll, chance, outcome);
            // (What a throw or a shot does shows once it lands: see Animation.flight)
            return this.flight(a, attack, x, y, () => {
                // (What stops it, before d's band knows of a, hit or miss: see sneakExtra,
                // Stealth.js)
                const guard = this.guardOf(d, a, attack),
                    // (Killed unawares by one with a trait for it, its band's none the wiser: see
                    // Traits.js, silentShot)
                    quiet = !!attack && attack.kind !== 'melee' && this.isUnaware(d) && this.traitHas(a, 'silentShot');
                if (!quiet) this.alertBand(d);
                let lost = [], broken = false;
                const crit = outcome === OUTCOME_CRIT,
                    entry = {a:this.whoOf(a), d:this.whoOf(d), roll, chance, ...crit ? {crit} : {}};
                // (What a stops and what it does earns xp: see Skills.js)
                if (outcome === OUTCOME_MISS || outcome === OUTCOME_FUMBLE) {
                    this.logCombat({kind:'miss', ...entry});
                    this.fx(d.x, d.y, 'miss', '--miss', {bump:{from:a}});
                    this.defended(d, a, [[SKILL_DODGE, 1]], 1);
                    if (outcome === OUTCOME_FUMBLE) broken = this.fumble(a, attack);
                } else {
                    if (crit) this.fx(d.x, d.y, i18n('fx-crit'), '--dmg', {});
                    // (A critical hit's critical part gets through armor: see hitDamage)
                    const hit = this.hitDamage(a, attack, crit, guard);
                    if (hit.rolled > 0) {
                        this.defended(d, a, this.armorSkills(d, hit.parts[0]?.type), hit.stopped / hit.rolled);
                    }
                    // (What hit wears, and what stopped some of it: see Durability.js)
                    this.wearWeapon(a, attack);
                    if (hit.stopped > 0) this.wearArmor(d, hit.parts[0]?.type);
                    if (!attack || attack.kind === 'melee') this.corrode(a, d); // (its bite, one that eats metal: see Devourers.js)
                    if (hit.parts.some(h => h.immune)) this.fx(d.x, d.y, i18n('fx-immune'), '--miss', {});
                    if (hit.total > 0) {
                        this.logCombat({kind:'hit', ...entry, dmg:hit.total});
                        lost = this.damage(d, hit.parts, a, this.attackSkill(a, attack), {quiet});
                        this._hitAlso(a, d, attack, hit.parts, crit);
                    } else if (!attack?.innate?.splash || hit.rolled > 0) {
                        // (What only splashes does nothing here)
                        this.logCombat({kind:'soak', ...entry});
                        this.fx(d.x, d.y, '0', '--miss', {bump:{from:a}});
                    }
                }
                delete a.ambush;
                if (quiet && this.pieces.has(d.id)) this.alertBand(d);
                if (attack && attack.kind !== 'melee') this.spendMissile(a, attack, x, y, broken);
                return lost;
            });
        },
        
        /** @private What attacker a's hit (with attack: see strike) does to piece d besides its
            damage, parts by type, that it's just taken: blast and sonic throw it back (see
            Knockback.js); and with traits for them (see Traits.js), any unarmed hit moves it a hex
            (shoves), and a critical one, in melee, wears its armor (sunders), unarmed, knocks it
            down (floors), or shot, pins it (pins), through the enemies' turn for one of yours,
            through yours for an enemy's. */
        _hitAlso: function(a, d, attack, parts, crit) {
            const melee = !attack || attack.kind === 'melee', fists = melee && this.attackSkill(a, attack) === SKILL_UNARMED,
                there = () => crit && this.pieces.has(d.id);
            if (melee && there()) this.sunder(a, d);
            this.knockBack(d, a, parts, fists && this.traitHas(a, 'shoves') ? [1, 1] : null);
            if (attack?.kind === 'ranged' && there() && this.traitHas(a, 'pins')) {
                this.extendEffect(d, EFFECT_PINNED, a.owner === 'player' ? 1 : 2);
                this.fx(d.x, d.y, i18n('fx-pinned'), '--miss', {});
            }
            if (fists && there() && !this.isProne(d) && this.traitHas(a, 'floors')) {
                this.goProne(d);
                this.logCombat({kind:'floored', a:this.whoOf(a), d:this.whoOf(d)});
                this.fx(d.x, d.y, i18n('fx-floored'), '--miss', {});
            }
        },
        
        // ---- Levels ----
        // (What earns XP, and gives it: see Skills.js.)
        /*  Piece p goes up a level (or more) while its xp is at the xpToLevel rule's: its
            stat points, skill points (see Skills.js), trait points (see TraitPoints.js) and max
            HP with it. */
        levelUp: function(p) {
            const traitPoints = p.owner === 'player' ? this.traitPoints(p) : null;
            for (let need = this.xpRule('xpToLevel', p); need > 0 && p.xp >= need; need = this.xpRule('xpToLevel', p)) {
                p.xp -= need;
                p.level++;
                p.statPoints.available += Math.max(0, this.statRule('statPointsPerLevel', p));
                p.skillPoints.available += Math.max(0, this.statRule('skillPointsPerLevel', p));
                if (traitPoints) traitPoints.available += this.traitPointsFor(p, p.level - 1);
                p.pointsSeen = {character:false, skills:false, traits:false}; // (till its sheet shows them: see Skills.hasUnseenPoints)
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
        
        /*  What raising a stat to value costs in stat points, its base (its species' with
            its traits': see Characters.templateOf) being base: the statCost rule's, of
            newValue and base (Maynard, 12-18), rounded down, at least 1. */
        statPointCost: function(value, base) {
            return Math.max(1, Math.floor(this.rule('statCost', {newValue:value, base})) || 0);
        },
        
        /*  What taking a stat whose base is base from the value from to to costs: each point
            up, what raising it to that costs (see statPointCost); each point down (at
            creation only: see Characters.creationCost), what raising it back would,
            given back (less than 0). */
        statChangeCost: function(base, from, to) {
            let n = 0;
            for (let v = from + 1; v <= to; v++) n += this.statPointCost(v, base);
            for (let v = from; v > to; v--) n -= this.statPointCost(v, base);
            return n;
        },
        
        /*  What putting adds ({stat:n}) into piece p's stats would cost, in stat points. */
        statAddsCost: function(p, adds) {
            const base = this.templateOf(p).base;
            return Object.entries(adds).reduce((n, [s, v]) => n + this.statChangeCost(base[s], p.stats[s], p.stats[s] + v), 0);
        },
        
        /*  Your piece p spends stat points: adds, {stat:n}, says how many points up each
            stat goes (none below 0, none taking a stat over its species' max, and costing
            in all no more than it has available: see statAddsCost). Its max HP, its needs
            and the rest follow its stats. Returns whether it did. */
        spendStatPoints: function(p, adds) {
            const fine = p?.owner === 'player' && this.pieces.has(p.id) && Object.entries(adds)
                    .every(([s, v]) => STATS.includes(s) && isNatNum(v) && p.stats[s] + v <= this.statRange(p, s)[1]),
                total = fine ? this.statAddsCost(p, adds) : Infinity;
            let retval = false;
            if (total <= p.statPoints.available) {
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
