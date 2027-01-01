/*  Attacks past the cells next to a piece (a module included in Game): reach, throws and
    shots, for your pieces and the enemies' (see Enemy attacks, below).
    
    A weapon's attacks (its kind's equip.attacks: see ItemKinds.js) are melee, thrown and
    ranged, each if it has it; one without any is melee at range 1, as a piece without a
    weapon is (with its own damage).
        melee   reach: range [min, max] hexes (a spear's [2, 3]); inside min, its close
                accuracy (-30, say), or none (null: it can't)
        thrown  something the piece carries that can be thrown (darts, a spear, a flask:
                chosen with T, see throwables), out to its increment times the
                throwIncrements rule's (of the piece's str): one of it goes, and lands by
                the target, hitting; missing, astray (see landingOf), and it may break
                where it lands, splashing what it held (see spendMissile)
        ranged  a bow or sling: out to its increment times its maxIncrements (5), shooting
                ammo the piece carries (anywhere: a quiver too) of one of its ammo types
                (with more than one kind, the plainest, or the one it's told to: see switchAmmo)
                (an ammo kind's ammo.type), which lands by the target unless it breaks
                (the ammoBreak rule's %)
        innate  a piece's own (a trait's attack: see Traits.js, attack; Maynard, 12-23, a
                howling orc's): as a throw, out to its increment times the throwIncrements
                rule's, but nothing's used up: it isn't ready again for some turns
    Thrown and ranged attacks have a minRange (2) inside which their close accuracy goes
    (none: they can't), and lose the rangePenalty rule's accuracy (-2 for each increment
    past the first: rangeIncrement is which increment the target is in, from 1).
    
    Melee reaches only so far up or down (see meleeReaches): the gap between the
    attacker's body and its target's (each from the ground it stands on up as tall as it
    is) can be no more than the meleeHeightReach rule's meters, of its weapon's reach (a
    meter a hex), so a piece in a deep pit is out of a dagger's reach from its rim. Throws
    and shots go by their line of fire.
    A piece swimming can only attack another that is, in melee, but with a trait for it (see
    Swimming.swimHinders); what's on land can attack it.
    
    Past the cells next to it, an attack needs a line of fire (Sight.lineOfFire: no solid
    in the way, nothing that can't be seen through), and loses the pieceInLine rule's
    accuracy (-2) for each piece in the way, and each fixture's cover. The enemy's end of
    it has to be in your sight: your piece's target, or the enemy attacking (the enemies
    see everything, but don't strike from out of your sight: you see who strikes you).
    
    Accuracy: melee's the meleeAccuracy rule's, thrown's thrownAccuracy, ranged's
    rangedAccuracy, an innate one's thrownAccuracy, each of the attack's skill (its weapon's,
    Throwing for an innate one's too, its bow's or sling's: see Skills.attackRule). Damage:
    melee's the weapon's (or the piece's own) with damageBonus (str), and what its traits add to
    a strike (Traits.js, strikes); thrown, what's thrown with thrownDamageBonus (str and dex);
    ranged, the ammo's with rangedDamageBonus (dex); innate, its own, nothing added; each with
    what the attack's skill adds. Penetration: melee's and thrown's the weapon's (or what's
    thrown) with penetrationBonus; ranged's the ammo's.
    
    Which attack: on a target, the weapon's (melee, then ranged); throwing (with an item
    to throw), only that. */
(pkg => {
    'use strict';
    
    const {
            rollD100, SKILL_DODGE,
            OUTCOME_CRIT, OUTCOME_MISS, OUTCOME_FUMBLE
        } = pkg,
        {I18N:{get:i18n}} = myt,
        
        // The accuracy rule each kind of attack has
        ACCURACY = {melee:'meleeAccuracy', thrown:'thrownAccuracy', ranged:'rangedAccuracy', innate:'thrownAccuracy'},
        
        // What's thrown does, if it isn't a weapon (a rock): nothing but its damage bonus
        THROWN_DAMAGE = {bludgeoning:[0, 0]},
        
        SMALL_THROW = 100,  // the most something small to throw takes up, mL: a dagger, a dart (see throwCost)
        NO_SHIELD = {armor:() => 0, defense:0}; // (see sharedShield)
    
    pkg.Attacks = new JS.Module('Attacks', {
        /*  Piece p's weapon's attacks (see above): its melee range at least. */
        weaponAttacks: function(p) {
            return this.weaponOf(p)?.attacks ?? {melee:{range:[1, 1], close:null}};
        },
        
        /*  What piece p has to throw: what it carries itself (not in something it
            carries), and what's in what it wears that keeps things to hand (Maynard,
            12-15: a bandolier's flasks; see ItemKinds.js, quick), that can be thrown (see
            Equipment.isThrowable; its weapon too, a spear), and, for your piece, that its
            stats aren't past the hard limits of (see Equipment.statMisfit). */
        throwables: function(p) {
            const quick = this.wornItems(p).filter(it => this.itemKind(it).inventory?.quick)
                .flatMap(it => it.inventory.items.filter(x => !x.at));
            return [...(p.inventory?.items ?? []), ...quick].filter(it => this.isThrowable(it) &&
                (p.owner !== 'player' || !this.statMisfit(p, it, true).length));
        },
        
        /*  What your piece p has to throw that isn't to hand (Maynard, 12-26: a dagger in
            its pack): in anything it carries, at any depth, but what throwables gives. Got
            out as it's thrown, for more points (see throwCost). The enemies, and your
            pieces fighting by themselves (see AutoFight.js), throw only what's to hand. */
        packedThrowables: function(p) {
            if (p.owner !== 'player') return [];
            const hand = new Set(this.throwables(p)),
                all = holder => (holder.inventory?.items ?? []).flatMap(it => [it, ...all(it)]);
            // (Not what it carries itself: that's to hand, or past its hard limits)
            return (p.inventory?.items ?? []).flatMap(all).filter(it => !hand.has(it) && this.isThrowable(it) &&
                !this.statMisfit(p, it, true).length);
        },
        
        /*  Whether piece p can throw item it: it's to hand, or packed (see above). */
        hasToThrow: function(p, it) {return this.throwables(p).includes(it) || this.packedThrowables(p).includes(it);},
        
        /*  What throwing item it costs piece p: an action (less, for something small, with a
            trait for it: see Traits.js, smallThrow), and if it isn't to hand (see
            packedThrowables), the unpackCost rule's more. */
        throwCost: function(p, it) {
            const small = this.itemKind(it).volume <= SMALL_THROW ? this.traitTimes(p, 'smallThrow') : 1;
            return this.costing(this.actionCost(p) * small) + (this.packedThrowables(p).includes(it) ? this.unpackCost(p) : 0);
        },
        
        /*  Whether piece p can still throw something small at an enemy, for less than an action
            (see throwCost), so its turn doesn't end by itself (see Game.keepsTurn). */
        canThrowSmall: function(p) {
            return this.traitHas(p, 'smallThrow') && this.throwables(p).some(it => !it.equipped && this.canAfford(p, this.throwCost(p, it)) &&
                this.throwCost(p, it) < this.actionCost(p) && this.attackTargets(p, it).some(t => t.target?.owner === 'enemy'));
        },
        
        /*  How many increments far piece p throws: the throwIncrements rule's, at least 1. */
        throwIncrements: function(p) {return Math.max(1, this.statRule('throwIncrements', p));},
        
        /*  Each kind of ammo of one of types that piece p carries (anywhere: in what it carries
            too), the plainest (the cheapest) first: [{item, holder}], the first there is of
            each, what it carries itself before what's in something. */
        ammoKinds: function(p, types) {
            const found = new Map(),
                look = holder => {
                    const items = holder.inventory?.items ?? [];
                    for (const item of items) {
                        if (types.includes(this.itemKind(item).ammo?.type) && !found.has(item.kind)) found.set(item.kind, {item, holder});
                    }
                    for (const i of items) if (i.inventory) look(i);
                };
            look(p);
            return [...found.values()].sort((a, b) => this.itemKind(a.item).value - this.itemKind(b.item).value);
        },
        
        /*  The ammo of one of types that piece p shoots: the kind it was told to (p.ammo, a
            kind's id, saved: see switchAmmo), while it has any, else the plainest it has:
            {item, holder}, or null. */
        findAmmo: function(p, types) {
            const kinds = this.ammoKinds(p, types);
            return kinds.find(({item}) => item.kind === p.ammo) ?? kinds[0] ?? null;
        },
        
        /*  What else piece p (yours) could shoot with what it's holding (Maynard, 1-1: with
            armor-piercing arrows, which to shoot is worth choosing): {now, next, left}, the
            items, and how many it has of next; or null, if there's nothing to choose. */
        otherAmmo: function(p) {
            const weapon = p?.owner === 'player' ? this.equippedIn(p, 'weapon') : null,
                types = weapon && !this.isUnusable(p, weapon) ? this.weaponAttacks(p).ranged?.ammo : null,
                kinds = types ? this.ammoKinds(p, types).map(({item}) => item) : [],
                i = kinds.length > 1 ? kinds.indexOf(this.findAmmo(p, types).item) : -1,
                next = kinds[(i + 1) % kinds.length];
            return i < 0 ? null : {now:kinds[i], next, left:this.countOf(p, next.kind)};
        },
        
        /*  Piece p goes on to the next kind of ammo it has for what it's holding (see otherAmmo),
            and shoots that from now on. Costs nothing. Returns whether there was one. */
        switchAmmo: function(p) {
            const other = this.otherAmmo(p);
            if (other) {
                p.ammo = other.next.kind;
                this.world.changed();
            }
            return !!other;
        },
        
        /*  How many of the ammo of one of types piece p carries, all told (see findAmmo). */
        ammoCount: function(p, types) {
            const count = holder => (holder.inventory?.items ?? []).reduce((n, it) =>
                n + (types.includes(this.itemKind(it).ammo?.type) ? it.count : 0) + (it.inventory ? count(it) : 0), 0);
            return count(p);
        },
        
        /*  How piece p would attack d (an enemy, a solid or a fixture, or a cell: where it
            is): {kind ('melee', 'thrown', 'ranged' or 'innate'), dist, adj (what's added to its
            accuracy: see above), item (what's thrown), ammo ({item, holder}: what's shot),
            innate (its own attack: see Traits.innateAttacks)}, or null if it can't. With
            throwing (an item it has to throw: see throwables), only a throw of that. kit: see
            attackKit. */
        attackOption: function(p, d, throwing = null, kit = this.attackKit(p, throwing)) {
            // (Straight, or through a bridge if that's nearer: see Terrain.wayTo)
            const way = this.wayTo(p, d),
                dist = way.dist,
                // (Past the cells next to it, the enemy's end in your sight)
                end = p.owner === 'player' ? d : p;
            if (dist < 1 || d.owner === p.owner || this.isPerson(d) || (dist > 1 && !(kit.sight?.has(this.key(end.x, end.y)) ?? true))) return null;
            // (Inside its least range, its close accuracy, if it has one)
            const within = (min, close) => dist >= min ? 0 : close,
                ranged = (increment, max, min, close) => {
                    const near = within(min, close);
                    return dist > increment * max || near === null ? null : near + kit.rangePenalty(Math.ceil(dist / increment));
                },
                options = [],
                {melee, shot, ammo, item, thrown, innate} = kit,
                // (Not out of the water: see Swimming.swimStops)
                afloat = (ammo || thrown) && this.swimStops(p, d, 'thrown');
            if (melee && dist <= melee.range[1]) {
                const near = within(melee.range[0], melee.close),
                    // (Not too far up or down to reach: see meleeReaches)
                    reaches = near !== null && this.meleeReaches(p, p.x, p.y, d, d.x, d.y, kit.meleeHeight);
                if (reaches) options.push({kind:'melee', dist, adj:near});
            }
            if (ammo && !afloat) {
                const adj = ranged(shot.increment, shot.maxIncrements, shot.minRange, shot.close);
                if (adj !== null) options.push({kind:'ranged', dist, adj, ammo});
            }
            if (thrown && !afloat) {
                const adj = ranged(thrown.increment, kit.throwIncrements, thrown.minRange, thrown.close);
                if (adj !== null) options.push({kind:'thrown', dist, adj, item});
            }
            if (innate) {
                const adj = ranged(innate.increment, kit.throwIncrements, innate.minRange, innate.close);
                if (adj !== null) options.push({kind:'innate', dist, adj, innate});
            }
            // (Past the cells next to it, the line of fire: last, as it's the most work)
            const option = options[0] ?? null,
                line = option && dist > 1 ? this.lineOfFire(p, d, way) : {pieces:0, cover:0};
            // (An enemy that can't see it for the smoke; yours go by what's in your sight, above)
            if (!line || (option && p.owner === 'enemy' && this.isHiddenByAir(p, d, way))) return null;
            if (option && dist > 1) option.adj += kit.pieceInLine * line.pieces - line.cover;
            // (And the steady winds a shot or a throw goes through: see Winds.js)
            if (option && line.winds && (option.kind === 'ranged' || option.kind === 'thrown')) {
                const [ax, ay] = pkg.hex.center(p.x, p.y), [bx, by] = pkg.hex.center(way.to.x, way.to.y);
                option.adj += this.windOnShot(line.winds, [bx - ax, by - ay]);
            }
            return option;
        },
        
        /*  What piece p attacks with (throwing, an item it has to throw), for attackOption:
            {sight (what's in your sight: see Sight.cellsInSight), melee (its
            weapon's reach, or its own: none if it can't use its weapon, or
            throwing), meleeHeight (how far up or down it reaches: see meleeHeightReachOf),
            shot and ammo (with what's shot, if it has any), item and thrown
            (throwing: what), innate (given one of its own attacks, only that: see
            Traits.innateAttacks), throwIncrements, pieceInLine (the rule's; 0 with a trait for
            it: Traits.js, clearShot), rangePenalty(n) (the rule's, for range increment n, times
            its traits' farAim)}. Worked out once for many targets (see Game.attackTargets). */
        attackKit: function(p, throwing = null, innate = null) {
            const penalties = new Map(), farAim = this.traitTimes(p, 'farAim'),
                {melee, ranged:shot} = this.weaponAttacks(p),
                // (With a weapon its stats are past the hard limits of, it can't attack but
                // by throwing: see Items.isUnusable)
                armed = !throwing && !innate && !this.isUnusable(p, this.equippedIn(p, 'weapon')),
                item = throwing && this.hasToThrow(p, throwing) ? throwing : null;
            return {
                sight:this.cellsInSight(), // (null with fog of war off)
                melee:armed ? melee ?? {range:[1, 1], close:null} : null,
                meleeHeight:armed ? this.meleeHeightReachOf(p, melee?.range[1] ?? 1) : 0,
                shot, ammo:armed && shot ? this.findAmmo(p, shot.ammo) : null,
                item, thrown:item ? this.itemKind(item).equip.attacks.thrown : null, innate,
                throwIncrements:item || innate ? this.throwIncrements(p) : 0,
                pieceInLine:this.traitHas(p, 'clearShot') ? 0 : this.rule('pieceInLine', this.statVars(p)) || 0,
                rangePenalty:n => {
                    if (!penalties.has(n)) penalties.set(n, Math.round((this.rule('rangePenalty', {rangeIncrement:n}) || 0) * farAim));
                    return penalties.get(n);
                }
            };
        },
        
        /*  How far piece p's melee reaches up or down past its own body, in meters (see
            meleeReaches): the meleeHeightReach rule's, of reach, the most hexes its weapon
            reaches (see weaponAttacks; 1 without one), and how tall it is (see
            Characters.heightOf). */
        meleeHeightReachOf: function(p, reach = this.weaponAttacks(p).melee?.range[1] ?? 1) {
            const height = this.heightOf(p),
                v = this.rule('meleeHeightReach', {reach, height});
            return Number.isFinite(v) ? Math.max(0, v) : 0;
        },
        
        /*  Whether piece p, standing at (ax, ay), can reach t (a piece, a solid or a fixture,
            or a cell) at (tx, ty) in melee for their heights: the gap between their bodies,
            each from the ground it stands on, or where it floats, up as tall as it is (a piece:
            see Characters.heightOf; a fixture or a cell, its ground; 0 if they overlap), is no
            more than by, how far p's melee reaches past its body (see meleeHeightReachOf). A
            wall goes the whole way up: always. And not from the water at what's out of it (see
            Swimming.swimStops). */
        meleeReaches: function(p, ax, ay, t, tx = t.x, ty = t.y, by = this.meleeHeightReachOf(p)) {
            if (this.isWall(tx, ty)) return true;
            const rise = this.bodyRise(p, ax, ay, t, tx, ty),
                tall = t?.owner != null ? this.heightOf(t) : 0;
            return Math.max(0, rise - this.heightOf(p), -(rise + tall)) <= by + 1e-9 && !this.swimStops(p, t, 'melee', ax, ay, tx, ty);
        },
        
        /*  How far up (down: negative) t's body starts from p's, in meters, as meleeReaches
            has them: from the ground each stands on, or where it floats (see
            Swimming.floatOf). */
        bodyRise: function(p, ax, ay, t, tx = t.x, ty = t.y) {
            return this.riseOf(ax, ay, tx, ty) + this.floatOf(t, tx, ty) - this.floatOf(p, ax, ay);
        },
        
        /*  What piece p loses in accuracy, at (x, y), attacking in melee (attack: see
            attackOption; melee if not given) with a weapon that reaches past the cells next
            to it (its melee range's far end past 1: see weaponAttacks), crowded (see
            crowdedAt): the reachCrowdingPenalty rule's, of skill (its accuracy otherwise);
            0 if it isn't. */
        reachCrowdingAdj: function(p, x, y, attack, skill) {
            if ((attack?.kind ?? 'melee') !== 'melee' || !((this.weaponAttacks(p).melee?.range[1] ?? 1) > 1) ||
                !this.crowdedAt(p, x, y)) return 0;
            return this.rule('reachCrowdingPenalty', {skill}) || 0;
        },
        
        /*  Whether piece p, at (x, y), has something next to it at least half as tall as it
            (see Characters.heightOf), from the ground it stands on: a wall; a cell whose ground
            is that much higher (a column, a ledge: see Terrain.riseOf); or a fixture that
            tall (see Fixtures.fixtureHeight), with the ground it's on. Next to it
            through a bridge too (see Terrain.neighbors). */
        crowdedAt: function(p, x, y) {
            const half = this.heightOf(p) / 2 - 1e-9;
            return this.neighbors(x, y).some(([nx, ny]) => {
                if (this.isWall(nx, ny)) return true;
                const f = this.gameMap.fixtures.get(this.key(nx, ny));
                return this.riseOf(x, y, nx, ny) + (f ? this.fixtureHeight(f) : 0) >= half;
            });
        },
        
        /*  Piece p's accuracy with attack (see attackOption; melee if none), before the
            target's defense: its kind's accuracy rule (of its skill: see
            Skills.attackRule), with its adj, and, for your piece,
            the misfitPenalty rule's (of misfit: how many points its stats are outside what
            it attacks with requires, see Equipment.misfitOf; none, nothing). */
        accuracyOf: function(p, attack) {
            // (And what its weapon's condition adds: see Durability.js)
            const with_ = this.attackingWith(p, attack);
            return this.attackRule(ACCURACY[attack?.kind ?? 'melee'], p, attack) + (attack?.adj ?? 0) +
                this.misfitAdj(this.misfitOf(p, with_)) + (this.conditionOf(with_)?.accuracy ?? 0);
        },
        
        /*  Piece p's defense: the defense rule's (of dodge, its Dodge's value, as well as its
            level and stats), rounded down, what its skills with what it wears add to it (a
            shield: see Skills.wornBonuses), what a shield next to it does (see
            sharedShield), and for what it wears (all it has equipped
            but its weapon: armor, a shield), the misfitPenalty
            rule's (of how many points its stats are outside what they require, all told: see
            Equipment.misfitOf). */
        defenseOf: function(p) {
            const misfit = this.equipment(p).filter(it => this.slotOf(it) !== 'weapon')
                    .reduce((n, it) => n + this.misfitOf(p, it), 0),
                vars = {...this.statVars(p), dodge:this.skillValue(p, SKILL_DODGE)},
                defense = Math.floor(this.rule('defense', vars)) || 0;
            return defense + this.wornBonus(p, 'defense') + this.sharedShield(p).defense + this.misfitAdj(misfit) + this.effectDefense(p);
        },
        
        /*  What piece p gets of the shield of one of its side next to it with a trait to share
            it (Maynard, 12-27: see Traits.js, shareShield), the best of them: {armor(type)
            (its armor's share, against damage type type), defense (of what that one's skill
            with it adds: see Skills.wornBonuses)}, each rounded down. */
        sharedShield: function(p) {
            let best = NO_SHIELD, most = 0;
            for (const [x, y] of this.neighbors(p.x, p.y)) {
                const q = this.pieceAt(x, y);
                if (!q || q === p || q.owner !== p.owner || !this.traitHas(q, 'shareShield')) continue;
                const share = Math.max(...this.traitsWith(q, 'shareShield').map(t => t.shareShield)),
                    shield = this.equipment(q).find(it => pkg.skills.get(this.itemSkill(it))?.worn === 'defense' && !this.isBroken(it));
                if (!shield) continue;
                const armor = type => Math.floor(share * this.itemArmor(shield, type) * (this.conditionOf(shield)?.armor ?? 1)),
                    defense = Math.floor(share * this.wornBonus(q, 'defense')), worth = 1 + armor(pkg.DAMAGE_BLUDGEONING) + defense;
                if (worth > most) {
                    most = worth;
                    best = {armor, defense};
                }
            }
            return best;
        },
        
        /*  The misfitPenalty rule's for misfit points (see above): 0 for none. */
        misfitAdj: function(misfit) {
            return misfit ? this.rule('misfitPenalty', {misfit}) || 0 : 0;
        },
        
        /*  The item piece p attacks with in attack (see attackOption; melee if none): what's
            thrown, the weapon shooting, or the weapon it reaches or strikes with (none if
            it attacks with its own, as with a bow next to it); or null. */
        attackingWith: function(p, attack) {
            const weapon = this.equippedIn(p, 'weapon'),
                // (A broken one is swung, whatever it was: see Durability.js)
                attacks = weapon && (this.isBroken(weapon) ? null : this.itemKind(weapon).equip.attacks);
            return attack?.kind === 'thrown' ? attack.item : attack?.kind === 'innate' ? null : attack?.kind === 'ranged' ? weapon :
                weapon && (!attacks || attacks.melee || !attacks.ranged) ? weapon : null;
        },
        
        /*  Piece p's attack's damage, before armor, and its damage bonus rule: [dice (by
            damage type: {type:[min, max]}, see Damage.js), rule (null: no bonus)] (see
            Combat.damageParts). In melee, what its traits add to its strikes too (see
            Traits.js, strikes). */
        attackDamage: function(p, attack) {
            let retval;
            if (attack?.kind === 'thrown') {
                retval = [this.itemKind(attack.item).equip.damage ?? THROWN_DAMAGE, 'thrownDamageBonus'];
            } else if (attack?.kind === 'ranged') {
                retval = [this.itemKind(attack.ammo.item).ammo.damage, 'rangedDamageBonus'];
            } else if (attack?.kind === 'innate') {
                retval = [attack.innate.damage, null];
            } else {
                // (Unarmed, its fists' of its traits, the most of them, if that's more: see
                // Traits.js, fists)
                const held = this.weaponOf(p)?.damage, most = dice => Object.values(dice ?? {}).reduce((n, [, hi]) => n + hi, 0),
                    fists = held || this.attackSkill(p, attack) !== pkg.SKILL_UNARMED ? [] : this.traitsWith(p, 'fists').map(t => t.fists),
                    own = held ?? fists.reduce((best, dice) => most(dice) > most(best) ? dice : best, p.damage),
                    more = this.traitsWith(p, 'strikes').map(t => t.strikes);
                retval = [more.length && own ? more.reduce((dice, m) => {
                    const sum = {...dice};
                    for (const [type, [lo, hi]] of Object.entries(m)) sum[type] = [(dice[type]?.[0] ?? 0) + lo, (dice[type]?.[1] ?? 0) + hi];
                    return sum;
                }, own) : own, 'damageBonus'];
            }
            return retval;
        },
        
        /*  Piece p's attack's penetration (see Combat.penetrationFor): [its own (by damage
            type: see Damage.js), what it adds to each type (its penetrationBonus, if more
            than 0, and its traits' penetration; a shot's, and an innate attack's, nothing)]. */
        attackPenetration: function(p, attack) {
            const bonus = Math.max(0, this.statRule('penetrationBonus', p)) + this.traitSum(p, 'penetration');
            return attack?.kind === 'innate' ? [0, 0] :
                attack?.kind === 'thrown' ? [this.itemKind(attack.item).equip.penetration, bonus] :
                attack?.kind === 'ranged' ? [this.itemKind(attack.ammo.item).ammo.penetration, 0] :
                [this.weaponOf(p) ? this.weaponOf(p).penetration : p.penetration, bonus];
        },
        
        /*  The range of the attack piece p would make past the cells next to it: with
            throwing (an item it has to throw), a throw of that; else a shot, if its weapon
            shoots and it has the ammo, else its weapon's reach if past 1: {kind, close,
            bands}, or null if it has none (it reaches only the cells next to it). bands:
            [{from, to}], the distances (inclusive) in each range increment it can attack at,
            nearest first (one, for a reach); close: {to, blocked} for the distances (from 1)
            inside its least range, where it's harder (or with blocked, it can't attack at all),
            or null if there are none. For the board's range lines and tint (see
            RenderMarks.drawRange). */
        rangeBands: function(p, throwing = null) {
            const weapon = this.equippedIn(p, 'weapon'),
                {melee, ranged:shot} = this.isUnusable(p, weapon) ? {} : this.weaponAttacks(p),
                close = (min, near) => min > 1 ? {to:min - 1, blocked:near === null} : null,
                increments = (kind, increment, count, minRange, near) => {
                    const bands = [];
                    for (let k = 1; k <= count; k++) {
                        const from = Math.max(minRange, (k - 1) * increment + 1), to = k * increment;
                        if (from <= to) bands.push({from, to});
                    }
                    return bands.length ? {kind, close:close(minRange, near), bands} : null;
                },
                t = throwing && this.isThrowable(throwing) ? this.itemKind(throwing).equip.attacks.thrown : null;
            if (throwing) return t ? increments('thrown', t.increment, this.throwIncrements(p), t.minRange, t.close) : null;
            if (shot && this.findAmmo(p, shot.ammo)) {
                return increments('ranged', shot.increment, shot.maxIncrements, shot.minRange, shot.close);
            }
            if (melee && melee.range[1] > 1) {
                return {kind:'melee', close:close(melee.range[0], melee.close), bands:[{from:melee.range[0], to:melee.range[1]}]};
            }
            return null;
        },
        
        // ---- Enemy attacks ----
        // An enemy attacks as your pieces do (see above), but it sees everything (it strikes
        // past the cells next to it only from where you can see it), and stat requirements
        // are only for your pieces (see Equipment.statMisfit). The enemy AI picks
        // its attacks from its kits (see enemyKits: see SquadAI.js). What it has to throw or
        // shoot it remembers (missiles: the kinds it started with), and picks them up off the
        // ground on its cell or next to it (see enemyPickUp).
        
        /*  The ways enemy p can attack past the cells next to it, in the order it would use
            them: [{kit (see attackKit), src (what it uses up: 'ammo', a thrown item's id,
            'weapon', 'innate:' and its trait's id, or null for a reach), count (how many it
            has: Infinity for a reach), item (what's thrown), weaponThrow (it's its weapon),
            innate (its own attack), cost (its points, if not an action's), least (the fewest
            hexes off: 2 if not given), reach (the most)}]: its own attacks that are ready (see
            Traits.innateReady: cheap, and soon ready again, so first), its weapon's shot (with
            the ammo for it) or reach, what it has to throw (but what holds things, a flask,
            unless it's a bomb: see isBomb; Maynard, 12-13: a goblin threw its flask of water),
            then its weapon thrown (a spear), last. */
        enemyKits: function(p) {
            const out = this.innateAttacks(p).filter(a => this.innateReady(p, a.id)).map(a => {
                    const own = this.attackKit(p, null, a);
                    return {kit:own, src:'innate:' + a.id, count:1, innate:a, cost:a.cost, weaponThrow:false, least:a.minRange === 1 ? 1 : 2, reach:a.increment * own.throwIncrements};
                }),
                kit = this.attackKit(p),
                weapon = this.equippedIn(p, 'weapon');
            if (kit.ammo) {
                out.push({
                    kit, src:'ammo', count:this.ammoCount(p, kit.shot.ammo),
                    reach:kit.shot.increment * kit.shot.maxIncrements
                });
            }
            if (kit.melee && kit.melee.range[1] > 1) {
                out.push({kit:{...kit, ammo:null}, src:null, count:Infinity, reach:kit.melee.range[1]});
            }
            for (const it of this.throwables(p).filter(i => !i.inventory || this.isBomb(i))) {
                const t = this.attackKit(p, it),
                    weaponThrow = it === weapon;
                out.push({
                    kit:t, src:weaponThrow ? 'weapon' : it.id, count:weaponThrow ? 1 : it.count, item:it, weaponThrow,
                    reach:t.thrown.increment * t.throwIncrements
                });
            }
            return out.sort((a, b) => a.weaponThrow - b.weaponThrow);
        },
        
        /*  Enemy p attacks your piece at (x, y) past the cells next to it (or next to it, with an
            attack of its own whose minRange is 1), for an action:
            with its weapon (a reach or a shot), or by throwing item itemId, or with its own
            attack innateId (for its points, if it's ready: see Traits.js, attack), if it can
            (see attackOption). Returns whether it did. */
        enemyAttack: function(p, x, y, itemId = null, innateId = null) {
            const d = this.pieceAt(x, y),
                // (What it carries, or has to hand: a bandolier's flask, Maynard, 12-15)
                throwing = itemId != null ? this.throwables(p).find(it => it.id === itemId) ?? null : null,
                innate = innateId != null ? this.innateAttacks(p).find(a => a.id === innateId && this.innateReady(p, a.id)) ?? null : null,
                cost = innate?.cost,
                can = d && (itemId == null || throwing) && (innateId == null || innate) && this.canAfford(p, cost),
                attack = can ? this.attackOption(p, d, throwing, ...innate ? [this.attackKit(p, null, innate)] : []) : null,
                done = !!attack && (attack.dist > 1 || innate?.minRange === 1);
            if (done) {
                this.strikesFromHiding(p); // (see Stealth.js)
                if (innate) {
                    this.useInnate(p, innate);
                    this.fx(p.x, p.y, innate.name, '--place-ink', {follow:p.id});
                }
                this.applyHits(p, [{attacker:p, target:d, attack}]);
                if (this.pieces.has(p.id)) this.spend(p, cost);
            }
            return done;
        },
        
        /*  The kinds of what enemy p has to throw or shoot (see enemyKits), remembered (as
            missiles) so it picks them up again once it has used them. */
        noteMissiles: function(p) {
            // (Not what holds things: a flask that didn't break is just a flask, Maynard,
            // 12-13)
            const kinds = new Set(this.throwables(p).filter(it => !it.inventory).map(it => it.kind)),
                look = holder => {
                    for (const it of holder.inventory?.items ?? []) {
                        if (this.itemKind(it).ammo) kinds.add(it.kind);
                        if (it.inventory) look(it);
                    }
                };
            look(p);
            p.missiles = [...kinds];
        },
        
        /*  What enemy p would pick up off the ground at (x, y) or next to it: the
            missiles it uses (see noteMissiles), loose (not in a corpse): [{holder, item}]. */
        missilesNear: function(p, x = p.x, y = p.y) {
            const out = [],
                kinds = p.missiles ?? [];
            if (kinds.length) {
                for (const [cx, cy] of [[x, y], ...this.neighbors(x, y)]) {
                    const g = this.groundAt(cx, cy);
                    for (const it of g?.inventory.items ?? []) {
                        if (kinds.includes(it.kind)) out.push({holder:g, item:it});
                    }
                }
            }
            return out;
        },
        
        /*  Enemy p picks up the missiles it uses on its cell and next to it (see
            missilesNear), as many as it has room for (where it carries things: see stow),
            for a take's points (the takeCost rule's), if it has them; a weapon, with none,
            it equips. Returns how many it took. */
        enemyPickUp: function(p) {
            let took = 0;
            const cost = this.takeCost(p);
            if (p.owner === 'enemy' && this.canAfford(p, cost)) {
                for (const {holder, item} of this.missilesNear(p)) {
                    // (Where it carries things, its quiver first: Maynard, 12-15, see
                    // Equipment.stow)
                    const got = this.fitCount(p, item);
                    if (got > 0) this.putItem(p, this.takeOut(holder, item, got));
                    if (got) {
                        const label = this.itemLabel(item, got);
                        this.fx(p.x, p.y, '+' + label, '--place-ink', {});
                        this.logCombat({kind:'pickup', a:this.whoOf(p), what:label});
                        took += got;
                    }
                }
                if (took) {
                    this.equipAll(p);
                    this.tidyAround(p);
                    this.spend(p, cost);
                }
            }
            return took;
        },
        
        // ---- Walls and fixtures ----
        // In attack mode (or throwing), a wall or a fixture with HP (a barricade, a chest)
        // can be attacked as an enemy is, anywhere in range: its defense (its solid's, or a
        // fixture's: see Solids.js, Fixtures.js) for the hit roll, then damage less its DR
        // (its material's hardness, or a fixture's own), after penetration (see Terrain.damageWall,
        // Fixtures.damageFixture), whether or not that could do it any harm. A step into one
        // attacks it only if it could (see Terrain.canBreak).
        
        /*  What piece p could attack at (x, y): {target, solid, fixture}, an enemy there, else
            a fixture with HP, else a wall (of a solid that's known: solid, its terrain
            record); or null. */
        thingAt: function(p, x, y) {
            const q = this.knownAt(x, y, p),
                f = this.fixtureAt(x, y),
                wall = this.wallAt(x, y);
            return q ? (this.isFoe(q, p) ? {target:q} : null) :
                f && f.hp != null ? {target:f, fixture:true} :
                this.solidOf(wall) ? {target:wall, solid:true} : null;
        },
        
        /*  Wall or fixture t's defense (see above), and its DR. */
        thingDefense: function(t, solid) {
            return solid ? this.solidOf(t)?.defense ?? 0 : this.fixtureValue(t, 'defense') || 0;
        },
        thingDr: function(t, solid) {
            return solid ? this.solidOf(t)?.dr ?? Infinity : this.fixtureType(t).hardness;
        },
        
        /*  What wall or fixture t is, for a digging tool's bonus against it (see
            Combat.toolBonus), and a fixture's immunities (see Combat.guardOf). */
        thingAgainst: function(t, solid) {
            return solid ? {solid:true, material:this.solidOf(t)?.material} : {fixture:true, immunities:this.fixtureType(t).immunities};
        },
        
        /*  Whether piece p's attack (t.attack: see attackOption) on a solid or a fixture
            (t, an attack target: see Game.attackTargets) could do it any harm. */
        couldHarm: function(p, t) {return this.damageAgainstThing(p, t)[1] > 0;},
        
        /*  The damage piece p's attack on a solid or a fixture (t, an attack target: see
            Game.attackTargets) would do, after its DR (against every damage type alike):
            [min, max]. */
        damageAgainstThing: function(p, t) {
            return this.rangeThrough(p, t.attack, this.guardOf(this.thingDr(t.target, t.solid), p, t.attack,
                this.thingAgainst(t.target, t.solid)));
        },
        
        /*  How likely (in %) piece a's attack on solid or fixture t is to hit. */
        thingHitChance: function(a, t, solid, attack) {
            return this.hitChance(a, t, {attack, defense:this.thingDefense(t, solid), flank:0});
        },
        
        /*  Piece a attacks solid or fixture t (with attack, if given: see attackOption): a
            hit roll (see thingHitChance), then its damage (see above); what's thrown or shot
            lands by it (in the cell before it, on the way, for a wall). Returns whether it
            broke it. */
        strikeThing: function(a, t, solid, attack) {
            const roll = rollD100(() => this.combatRoll()),
                chance = this.thingHitChance(a, t, solid, attack),
                // (A critical hit, or a fumble: see Combat.critOdds, outcomeOf)
                outcome = this.outcomeOf(roll, chance, this.critOdds(a, null, chance)),
                missed = outcome === OUTCOME_MISS || outcome === OUTCOME_FUMBLE,
                by = solid && attack && attack.kind !== 'melee' ? this.cellBefore(a, t) : [t.x, t.y],
                [lx, ly] = this.landingOf(a, attack, by, roll, chance, outcome);
            // (What a throw or a shot does shows once it lands: see Animation.flight)
            return this.flight(a, attack, lx, ly, () => {
                const {x, y} = t;
                let broken = false, lost = false;
                if (outcome === OUTCOME_MISS || outcome === OUTCOME_FUMBLE) {
                    this.fx(x, y, 'miss', '--miss', {bump:{from:a}});
                    if (outcome === OUTCOME_FUMBLE) lost = this.fumble(a, attack);
                } else {
                    const crit = outcome === OUTCOME_CRIT;
                    if (crit) this.fx(x, y, i18n('fx-crit'), '--dmg', {});
                    broken = solid ? this.damageWall(t, a, attack, crit) : this.damageFixture(t, a, attack, crit);
                    // (What hit it wears, the harder it is the more: see Durability.js)
                    this.wearWeapon(a, attack, this.thingDr(t, solid), this.thingAgainst(t, solid));
                }
                if (attack && attack.kind !== 'melee') this.spendMissile(a, attack, lx, ly, lost, missed ? null : {t, solid});
                return broken;
            });
        },
        
        /*  Where what piece a throws or shoots (attack) at what's by (x, y) lands, by the
            outcome of its roll (against chance): there, but for a throw (or an attack of its
            own that splashes: see Traits.js) that misses
            (Maynard, 12-12), which lands astray (see strayCell): from (x, y), as many
            hexes as the throwStray rule's (of missBy, how much the roll missed by); a
            fumble, from a, 1 to 3. [x, y]. */
        landingOf: function(a, attack, [x, y], roll, chance, outcome) {
            if ((attack?.kind !== 'thrown' && !attack?.innate?.splash) || (outcome !== OUTCOME_MISS && outcome !== OUTCOME_FUMBLE)) return [x, y];
            if (outcome === OUTCOME_FUMBLE) return this.strayCell(a.x, a.y, 1 + Math.floor(this.combatRoll() * 3));
            const n = Math.round(this.rule('throwStray', {missBy:Math.max(1, roll - chance)}));
            return this.strayCell(x, y, Number.isFinite(n) ? Math.max(1, n) : 1);
        },
        
        /*  The cell n hexes from (x, y) in one of the six directions, at random (see
            strayAlong). [x, y]. */
        strayCell: function(x, y, n) {
            return this.strayAlong(x, y, pkg.hex.dirs[Math.min(5, Math.floor(this.combatRoll() * 6))], n);
        },
        
        /*  The cell n hexes from (x, y) by [dx, dy] (one of the six directions): as far as it
            gets that way, a wall (or the map's edge) stopping it short. [x, y]. */
        strayAlong: function(x, y, [dx, dy], n) {
            for (let i = 0; i < n; i++) {
                const nx = x + dx, ny = y + dy;
                if (!this.mapAt(nx, ny) || this.isWall(nx, ny)) break;
                [x, y] = [nx, ny];
            }
            return [x, y];
        },
        
        /*  Where what piece a throws at d (a piece, or a cell: {x, y}), with chance (%) to
            hit it, could land, and how likely each is, without rolling (Maynard, 12-13: for
            the enemies' plans, see SquadAI.js): by d, hitting (see landingOf); each roll
            that misses (each 1 in 100), the throwStray rule's hexes from d, each of the six
            ways; fumbling (see Combat.critOdds), 1 to 3 hexes from a, each way. [{x, y,
            odds (of 1), hit (whether it hit d)}], each cell once for hits and once for
            the rest. */
        throwLandings: function(a, d, chance) {
            const {crit, fumble} = this.critOdds(a, d.owner != null ? d : null, chance),
                out = new Map(),
                add = ([x, y], odds, hit = false) => {
                    const k = this.key(x, y) + (hit ? '!' : ''),
                        e = out.get(k);
                    if (e) {
                        e.odds += odds;
                    } else {
                        out.set(k, {x, y, odds, hit});
                    }
                },
                strays = new Map(); // hexes astray -> the chance of it (of 1)
            let fumbles = 0;
            for (let roll = 1; roll <= 100; roll++) {
                const outcome = this.outcomeOf(roll, chance, {crit, fumble});
                if (outcome === OUTCOME_MISS) {
                    const n = Math.round(this.rule('throwStray', {missBy:Math.max(1, roll - chance)})),
                        far = Number.isFinite(n) ? Math.max(1, n) : 1;
                    strays.set(far, (strays.get(far) ?? 0) + 0.01);
                } else if (outcome === OUTCOME_FUMBLE) {
                    fumbles += 0.01;
                } else {
                    add([d.x, d.y], 0.01, true);
                }
            }
            for (const dir of pkg.hex.dirs) {
                for (const [n, odds] of strays) add(this.strayAlong(d.x, d.y, dir, n), odds / 6);
                for (let n = 1; fumbles > 0 && n <= 3; n++) add(this.strayAlong(a.x, a.y, dir, n), fumbles / 18);
            }
            return [...out.values()];
        },
        
        /*  How hard what's thrown finds what it lands on at (x, y) (see ItemKinds.js: shatters):
            the hardest of the ground there (its floor's material: see Digging.floorSolidAt),
            a fixture on it, a piece on it (its species' material, and what it wears that
            isn't a weapon: its armor), and struck, the wall or fixture it hit ({t, solid}:
            see strikeThing), if any (Maynard, 12-12). */
        hardnessAt: function(x, y, struck = null) {
            const hard = id => pkg.solids.getMaterial(id)?.hardness ?? 0,
                f = this.gameMap.fixtures.get(this.key(x, y)),
                q = this.pieceAt(x, y),
                all = [this.floorSolidAt(x, y)?.dr ?? 0, f ? this.fixtureType(f).hardness : 0];
            if (q) {
                all.push(hard(pkg.species.get(q.species)?.material),
                    ...this.equipment(q).filter(it => this.slotOf(it) !== 'weapon').map(it => hard(this.itemKind(it).material)));
            }
            if (struck) all.push(this.thingDr(struck.t, struck.solid));
            return Math.max(0, ...all);
        },
        
        /*  The % chance item it, thrown, breaks landing on what's hardness hard (see
            hardnessAt): its kind's shatters formula (see ItemKinds.js), 0 to 100; 0 for one
            that doesn't say. */
        shatterChance: function(it, hardness) {
            const kind = this.itemKind(it);
            if (!kind.shatters) return 0;
            const n = pkg.attrs.evaluate(kind.shatters, pkg.Items.SHATTER_VARS,
                {targetHardness:hardness, projectileHardness:pkg.solids.getMaterial(kind.material)?.hardness ?? 0});
            return Number.isNaN(n) ? 0 : Math.max(0, Math.min(100, n));
        },
        
        /*  Item it, broken at (x, y), splashes what it held (Maynard, 12-12): what's liquid
            onto (x, y) and the rings of cells round it, its kind's splash shares (% of it
            on the cell, then each ring: see Items.js), each ring's share split evenly
            between its cells, those next to the last ring's that aren't walls (so it doesn't
            splash past one), and a ring with none giving its share to the one inside it;
            the rest of it on the ground at (x, y). Each piece on the cell or a ring is hit
            by it at once, its kind's splashHit for that ring (% of a roll of each fluid's
            immersion: see Swimming.splashOn). by: the piece that threw it. Returns the cells it
            splashed: [[x, y]]. */
        splash: function(x, y, it, by = null) {
            const kind = this.itemKind(it), parts = {};
            for (const c of it.inventory?.items ?? []) {
                if (this.isLiquid(c)) {
                    for (const [f, ml] of Object.entries(c.parts)) parts[f] = (parts[f] ?? 0) + ml;
                } else {
                    this.addItem(this.groundAt(x, y, true), c, true);
                }
            }
            return this.splashLiquid(x, y, parts, kind.splash ?? [100], kind.splashHit ?? [100], null, by);
        },
        
        /*  Liquid of these parts ({fluid:mL}) bursts at (x, y): shares of it (%) on the cell
            and each ring round it, doing hits (% of a roll) at once to those there (see
            splash), and as much of damage (dice by damage type), if given. A flask's, or an
            attack's of a piece's own (see Traits.js, splash). A fixture there takes in what it
            does of what's poured on it (see Fixtures.offerAt; by: whose doing it is). Returns
            the cells it splashed: [[x, y]]. */
        splashLiquid: function(x, y, parts, shareList, hits, damage = null, by = null) {
            if (!Object.keys(parts).length) return [];
            const shares = [...shareList];
            const rings = this.splashRings(x, y, shares.length);
            for (let r = shares.length - 1; r > 0; r--) {
                if (!rings[r].length) {
                    shares[r - 1] += shares[r];
                    shares[r] = 0;
                }
            }
            const splashed = rings.flatMap((cells, r) => cells.map(([cx, cy]) => {
                const share = shares[r] / 100 / cells.length;
                this.addToMix(cx, cy, this.offerAt(cx, cy, Object.fromEntries(Object.entries(parts).map(([f, ml]) => [f, ml * share])), by));
                return [cx, cy, r];
            }));
            for (const [cx, cy, r] of splashed) {
                const q = this.pieceAt(cx, cy);
                if (q) this.splashOn(q, parts, (hits[r] ?? 0) / 100, damage);
            }
            return splashed.map(([cx, cy]) => [cx, cy]);
        },
        
        /*  The fluids of the liquid item it holds (see Items.liquidIn): {fluid:mL}, {} if
            none. Or those of the splash of it, a piece's own attack (see Traits.js). */
        fluidsIn: function(it) {
            if (it.splash) {
                return Object.fromEntries(Object.entries(pkg.liquids.sharesOf(it.splash.liquid) ?? {}).map(([f, s]) => [f, s * it.splash.ml]));
            }
            return {...this.liquidIn(it)?.parts ?? {}};
        },
        
        /*  Whether item it, thrown, could break and splash something that hurts (a glass
            flask of acid: a fluid with an immersion, see splash, Swimming.immersionOf); or
            whether it, a piece's own attack, does (see Traits.js, splash). */
        isBomb: function(it) {
            return !!it.splash?.damage || (!!it.splash || !!this.itemKind(it).shatters) && Object.keys(this.fluidsIn(it)).some(f => pkg.items.get(f)?.immersion);
        },
        
        /*  The cells a splash at (x, y) reaches (see splash): (x, y), then each ring round
            it, up to n in all, the cells next to the last ring's that aren't walls (so it
            doesn't splash past one), each once. [[[x, y]], ...], a ring's cells each. */
        splashRings: function(x, y, n) {
            const rings = [[[x, y]]],
                used = new Set([this.key(x, y)]);
            for (let r = 1; r < n; r++) {
                const ring = [];
                for (const [cx, cy] of rings[r - 1]) {
                    for (const [nx, ny] of this.neighbors(cx, cy)) {
                        const k = this.key(nx, ny);
                        if (!used.has(k) && this.mapAt(nx, ny) && !this.isWall(nx, ny)) {
                            used.add(k);
                            ring.push([nx, ny]);
                        }
                    }
                }
                rings.push(ring);
            }
            return rings;
        },
        
        /*  What item it, thrown, would do landing at (x, y), without rolling (Maynard,
            12-13: for the enemies' plans, see SquadAI.js): the chance (of 1) it breaks on
            what's there now (see shatterChance, hardnessAt), what liquid it holds
            ({fluid:mL}), and the cells it would splash, each with its share of a roll of
            the fluids' immersion for a piece there (its kind's splashHit: see splash):
            {chance, fluids, cells:[{x, y, hit}]}; or null if it holds no liquid, or can't
            break. */
        splashOf: function(it, x, y) {
            // (A piece's own attack that splashes always does)
            const own = it.splash, kind = own ? {splash:own.shares, splashHit:own.hits} : this.itemKind(it),
                fluids = this.fluidsIn(it);
            if (!(own || kind.shatters) || !Object.keys(fluids).length) return null;
            const hits = kind.splashHit ?? [100],
                cells = this.splashRings(x, y, (kind.splash ?? [100]).length)
                    .flatMap((ring, r) => ring.map(([cx, cy]) => ({x:cx, y:cy, hit:(hits[r] ?? 0) / 100})))
                    .filter(c => c.hit > 0);
            return {chance:own ? 1 : this.shatterChance(it, this.hardnessAt(x, y)) / 100, fluids, cells};
        },
        
        /*  The cell next to t on the way from piece a: next to t (through a bridge too), a
            step nearer a, and not a wall (a's own, if there's none). */
        cellBefore: function(a, t) {
            const dist = this.cellDist(a, t),
                near = this.neighbors(t.x, t.y).map(([x, y]) => ({x, y}))
                    .find(c => this.cellDist(a, c) === dist - 1 && !this.isWall(c.x, c.y));
            return near ? [near.x, near.y] : [a.x, a.y];
        },
        
        /*  After piece p's throw or shot (attack) at (x, y): one of what was thrown (no
            longer equipped, if it was: a spear), or of the ammo, lands there (ammo that
            doesn't break: see above); into a hole, it's lost; broken (a fumble's: see
            Combat.fumble), it's gone. What's thrown may break as it lands, by its shatters
            (see shatterChance: on what's at (x, y), and struck, the wall or fixture it hit,
            if any: see hardnessAt), splashing what it held (see splash). An attack of its
            own that splashes does there. */
        spendMissile: function(p, attack, x, y, broken = false, struck = null) {
            let one = null;
            const own = attack.innate?.splash;
            if (own && !this.isBottomless(x, y)) this.splashLiquid(x, y, this.fluidsIn(attack.innate), own.shares, own.hits, own.damage);
            if (attack.kind === 'thrown') {
                // (From what it carries, or what it's in: a bandolier)
                one = this.useUp(p, this.findItem(p, attack.item.id)?.holder ?? p, attack.item, 1);
                this.unequip(one);
            } else if (attack.kind === 'ranged') {
                const {item, holder} = attack.ammo,
                    odds = this.rule('ammoBreak', this.statVars(p)) || 0;
                one = this.useUp(p, holder, item, 1);
                if (this.combatRoll() * 100 < odds) one = null; // (it breaks)
            }
            if (broken && one) {
                this.fx(x, y, i18n('fx-broken', this.itemLabel(one)), '--miss', {});
                one = null;
            }
            if (one && attack.kind === 'thrown' && !this.isBottomless(x, y)) {
                const chance = this.shatterChance(one, this.hardnessAt(x, y, struck));
                if (chance > 0 && this.combatRoll() * 100 < chance) {
                    this.fx(x, y, i18n('fx-broken', this.itemLabel(one)), '--miss', {});
                    this.splash(x, y, one, p);
                    one = null;
                }
            }
            // (Into a hole, it's lost: for now, gone)
            if (one && this.isBottomless(x, y)) {
                this.fx(x, y, i18n('fx-lost', this.itemLabel(one)), '--miss', {});
            } else if (one) {
                this.addItem(this.groundAt(x, y, true), one, true);
            }
        }
    });
})(hc);
