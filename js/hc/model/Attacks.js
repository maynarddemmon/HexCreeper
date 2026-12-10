/*  Attacks past the cells next to a piece (a module included in Game): reach, throws and
    shots, for your pieces and the enemies' (see Enemy attacks, below).
    
    A weapon's attacks (its kind's equip.attacks: see Items.js) are melee, thrown and
    ranged, each if it has it; one without any is melee at range 1, as a piece without a
    weapon is (with its own damage).
        melee   reach: range [min, max] hexes (a spear's [2, 3]); inside min, its close
                accuracy (-30, say), or none (null: it can't)
        thrown  something the piece carries that can be thrown (darts, a spear: chosen
                with T, see throwables), out to its increment times the throwIncrements
                rule's (of the piece's str): one of it goes, and lands by the target
        ranged  a bow or sling: out to its increment times its maxIncrements (5), shooting
                ammo the piece carries (anywhere: a quiver too) of one of its ammo types
                (an ammo kind's ammo.type), which lands by the target unless it breaks
                (the ammoBreak rule's %)
    Thrown and ranged attacks have a minRange (2) inside which their close accuracy goes
    (none: they can't), and lose the rangePenalty rule's accuracy (-2 for each increment
    past the first: rangeIncrement is which increment the target is in, from 1).
    
    Melee reaches only so far up or down (see meleeReaches): the gap between the
    attacker's body and its target's (each from the ground it stands on up as tall as it
    is) can be no more than the meleeHeightReach rule's meters, of its weapon's reach (a
    meter a hex), so a piece in a deep pit is out of a dagger's reach from its rim. Throws
    and shots go by their line of fire.
    
    Past the cells next to it, an attack needs a line of fire (Sight.lineOfFire: no solid
    in the way, nothing that can't be seen through), and loses the pieceInLine rule's
    accuracy (-2) for each piece in the way, and each fixture's cover. The enemy's end of
    it has to be in your sight: your piece's target, or the enemy attacking (the enemies
    see everything, but don't strike from out of your sight: you see who strikes you).
    
    Accuracy: melee's the meleeAccuracy rule's, thrown's thrownAccuracy, ranged's
    rangedAccuracy, each of the attack's skill (its weapon's, Throwing, its bow's or
    sling's: see Skills.attackRule). Damage: melee's the weapon's (or the piece's own) with
    damageBonus (str); thrown, what's thrown with thrownDamageBonus (str and dex); ranged,
    the ammo's with rangedDamageBonus (dex), each with what the attack's skill
    adds. Penetration: melee's and thrown's the
    weapon's (or what's thrown) with penetrationBonus; ranged's the ammo's.
    
    Which attack: on a target, the weapon's (melee, then ranged); throwing (with an item
    to throw), only that. */
(pkg => {
    'use strict';
    
    const {
            attrs:{evaluate},
            STAT_VARS, RANGE_VARS, MISFIT_VARS, DEFENSE_VARS, MELEE_HEIGHT_VARS, REACH_CROWDING_VARS, rollD100,
            OUTCOME_CRIT, OUTCOME_MISS, OUTCOME_FUMBLE
        } = pkg,
        {I18N:{get:i18n}} = myt,
        
        // The accuracy rule each kind of attack has
        ACCURACY = {melee:'meleeAccuracy', thrown:'thrownAccuracy', ranged:'rangedAccuracy'},
        
        // What's thrown does, if it isn't a weapon (a rock): nothing but its damage bonus
        THROWN_DAMAGE = {bludgeoning:[0, 0]};
    
    pkg.Attacks = new JS.Module('Attacks', {
        /*  Piece p's weapon's attacks (see above): its melee range at least. */
        weaponAttacks: function(p) {
            return this.weaponOf(p)?.attacks ?? {melee:{range:[1, 1], close:null}};
        },
        
        /*  What piece p has to throw: what it carries itself (not in something it
            carries) that can be thrown (see Items.isThrowable; its weapon too, a spear),
            and, for your piece, that its stats aren't past the hard limits of (see
            Items.statMisfit). */
        throwables: function(p) {
            return (p.inventory?.items ?? []).filter(it => this.isThrowable(it) &&
                (p.owner !== 'player' || !this.statMisfit(p, it, true).length));
        },
        
        /*  How many increments far piece p throws: the throwIncrements rule's, at least 1. */
        throwIncrements: function(p) {return Math.max(1, this.statRule('throwIncrements', p));},
        
        /*  Ammo piece p carries (anywhere: in what it carries too) of one of types:
            {item, holder}, or null. What it carries itself first. */
        findAmmo: function(p, types) {
            const look = holder => {
                const items = holder.inventory?.items ?? [],
                    it = items.find(i => types.includes(this.itemKind(i).ammo?.type));
                if (it) return {item:it, holder};
                for (const i of items) {
                    const found = i.inventory ? look(i) : null;
                    if (found) return found;
                }
                return null;
            };
            return look(p);
        },
        
        /*  How many of the ammo of one of types piece p carries, all told (see findAmmo). */
        ammoCount: function(p, types) {
            const count = holder => (holder.inventory?.items ?? []).reduce((n, it) =>
                n + (types.includes(this.itemKind(it).ammo?.type) ? it.count : 0) + (it.inventory ? count(it) : 0), 0);
            return count(p);
        },
        
        /*  How piece p would attack d (an enemy, a solid or a fixture, or a cell: where it
            is): {kind ('melee', 'thrown' or 'ranged'), dist, adj (what's added to its
            accuracy: see above), item (what's thrown), ammo ({item, holder}: what's shot)},
            or null if it can't. With throwing (an item it has to throw: see throwables),
            only a throw of that. kit: see attackKit. */
        attackOption: function(p, d, throwing = null, kit = this.attackKit(p, throwing)) {
            // (Straight, or through a bridge if that's nearer: see Terrain.wayTo)
            const way = this.wayTo(p, d),
                dist = way.dist,
                // (Past the cells next to it, the enemy's end in your sight)
                end = p.owner === 'player' ? d : p;
            if (dist < 1 || d.owner === p.owner || (dist > 1 && !(kit.sight?.has(this.key(end.x, end.y)) ?? true))) return null;
            // (Inside its least range, its close accuracy, if it has one)
            const within = (min, close) => dist >= min ? 0 : close,
                ranged = (increment, max, min, close) => {
                    const near = within(min, close);
                    return dist > increment * max || near === null ? null : near + kit.rangePenalty(Math.ceil(dist / increment));
                },
                options = [],
                {melee, shot, ammo, item, thrown} = kit;
            if (melee && dist <= melee.range[1]) {
                const near = within(melee.range[0], melee.close),
                    // (Not too far up or down to reach: see meleeReaches)
                    reaches = near !== null && this.meleeReaches(p, p.x, p.y, d, d.x, d.y, kit.meleeHeight);
                if (reaches) options.push({kind:'melee', dist, adj:near});
            }
            if (ammo) {
                const adj = ranged(shot.increment, shot.maxIncrements, shot.minRange, shot.close);
                if (adj !== null) options.push({kind:'ranged', dist, adj, ammo});
            }
            if (thrown) {
                const adj = ranged(thrown.increment, kit.throwIncrements, thrown.minRange, thrown.close);
                if (adj !== null) options.push({kind:'thrown', dist, adj, item});
            }
            // (Past the cells next to it, the line of fire: last, as it's the most work)
            const option = options[0] ?? null,
                line = option && dist > 1 ? this.lineOfFire(p, d, way) : {pieces:0, cover:0};
            if (!line) return null;
            if (option && dist > 1) option.adj += kit.pieceInLine * line.pieces - line.cover;
            return option;
        },
        
        /*  What piece p attacks with (throwing, an item it has to throw), for attackOption:
            {sight (what's in your sight: see Sight.cellsInSight), melee (its
            weapon's reach, or its own: none if it can't use its weapon, or
            throwing), meleeHeight (how far up or down it reaches: see meleeHeightReachOf),
            shot and ammo (with what's shot, if it has any), item and thrown
            (throwing: what), throwIncrements, pieceInLine (the rule's), rangePenalty(n)
            (the rule's, for range increment n)}. Worked out once for many targets (see
            Game.attackTargets). */
        attackKit: function(p, throwing = null) {
            const penalties = new Map(),
                {melee, ranged:shot} = this.weaponAttacks(p),
                // (With a weapon its stats are past the hard limits of, it can't attack but
                // by throwing: see Items.isUnusable)
                armed = !throwing && !this.isUnusable(p, this.equippedIn(p, 'weapon')),
                item = throwing && this.throwables(p).includes(throwing) ? throwing : null;
            return {
                sight:this.cellsInSight(), // (null with fog of war off)
                melee:armed ? melee ?? {range:[1, 1], close:null} : null,
                meleeHeight:armed ? this.meleeHeightReachOf(p, melee?.range[1] ?? 1) : 0,
                shot, ammo:armed && shot ? this.findAmmo(p, shot.ammo) : null,
                item, thrown:item ? this.itemKind(item).equip.attacks.thrown : null,
                throwIncrements:item ? this.throwIncrements(p) : 0,
                pieceInLine:evaluate(this.gameMap.rules.pieceInLine, STAT_VARS, this.statVars(p)) || 0,
                rangePenalty:n => {
                    if (!penalties.has(n)) {
                        const rule = this.gameMap.rules.rangePenalty;
                        penalties.set(n, evaluate(rule, RANGE_VARS, {rangeIncrement:n}) || 0);
                    }
                    return penalties.get(n);
                }
            };
        },
        
        /*  How far piece p's melee reaches up or down past its own body, in meters (see
            meleeReaches): the meleeHeightReach rule's, of reach, the most hexes its weapon
            reaches (see weaponAttacks; 1 without one), and how tall it is (see
            Combat.heightOf). */
        meleeHeightReachOf: function(p, reach = this.weaponAttacks(p).melee?.range[1] ?? 1) {
            const height = this.heightOf(p),
                v = evaluate(this.gameMap.rules.meleeHeightReach, MELEE_HEIGHT_VARS, {reach, height});
            return Number.isFinite(v) ? Math.max(0, v) : 0;
        },
        
        /*  Whether piece p, standing at (ax, ay), can reach t (a piece, a solid or a fixture,
            or a cell) at (tx, ty) in melee for their heights: the gap between their bodies,
            each from the ground it stands on up as tall as it is (a piece: see
            Combat.heightOf; a fixture or a cell, its ground; 0 if they overlap), is no more
            than by, how far p's melee reaches past its body (see meleeHeightReachOf). A wall
            goes the whole way up: always. */
        meleeReaches: function(p, ax, ay, t, tx = t.x, ty = t.y, by = this.meleeHeightReachOf(p)) {
            if (this.isWall(tx, ty)) return true;
            const rise = this.riseOf(ax, ay, tx, ty),
                tall = t?.owner != null ? this.heightOf(t) : 0;
            return Math.max(0, rise - this.heightOf(p), -(rise + tall)) <= by + 1e-9;
        },
        
        /*  What piece p loses in accuracy, at (x, y), attacking in melee (attack: see
            attackOption; melee if not given) with a weapon that reaches past the cells next
            to it (its melee range's far end past 1: see weaponAttacks), crowded (see
            crowdedAt): the reachCrowdingPenalty rule's, of skill (its accuracy otherwise);
            0 if it isn't. */
        reachCrowdingAdj: function(p, x, y, attack, skill) {
            if ((attack?.kind ?? 'melee') !== 'melee' || !((this.weaponAttacks(p).melee?.range[1] ?? 1) > 1) ||
                !this.crowdedAt(p, x, y)) return 0;
            return evaluate(this.gameMap.rules.reachCrowdingPenalty, REACH_CROWDING_VARS, {skill}) || 0;
        },
        
        /*  Whether piece p, at (x, y), has something next to it at least half as tall as it
            (see Combat.heightOf), from the ground it stands on: a wall; a cell whose ground
            is that much higher (a column, a ledge: see Terrain.riseOf); or a fixture that
            tall (its kind's height: see Fixtures.js), with the ground it's on. Next to it
            through a bridge too (see Terrain.neighbors). */
        crowdedAt: function(p, x, y) {
            const half = this.heightOf(p) / 2 - 1e-9;
            return this.neighbors(x, y).some(([nx, ny]) => {
                if (this.isWall(nx, ny)) return true;
                const f = this.gameMap.fixtures.get(this.key(nx, ny));
                return this.riseOf(x, y, nx, ny) + (f ? this.fixtureType(f).height : 0) >= half;
            });
        },
        
        /*  Piece p's accuracy with attack (see attackOption; melee if none), before the
            target's defense: its kind's accuracy rule (of its skill: see
            Skills.attackRule), with its adj, and, for your piece,
            the misfitPenalty rule's (of misfit: how many points its stats are outside what
            it attacks with requires, see Items.misfitOf; none, nothing). */
        accuracyOf: function(p, attack) {
            // (And what its weapon's condition adds: see Durability.js)
            const with_ = this.attackingWith(p, attack);
            return this.attackRule(ACCURACY[attack?.kind ?? 'melee'], p, attack) + (attack?.adj ?? 0) +
                this.misfitAdj(this.misfitOf(p, with_)) + (this.conditionOf(with_)?.accuracy ?? 0);
        },
        
        /*  Piece p's defense: the defense rule's (of dodge, its Dodge's value, as well as its
            level and stats), rounded down, what its skills with what it wears add to it (a
            shield: see Skills.wornBonuses), and for what it wears (all it has equipped
            but its weapon: armor, a shield), the misfitPenalty
            rule's (of how many points its stats are outside what they require, all told: see
            Items.misfitOf). */
        defenseOf: function(p) {
            const misfit = this.equipment(p).filter(it => this.slotOf(it) !== 'weapon')
                    .reduce((n, it) => n + this.misfitOf(p, it), 0),
                vars = {...this.statVars(p), dodge:this.skillValue(p, pkg.Skills.SKILL_DODGE)},
                defense = Math.floor(evaluate(this.gameMap.rules.defense, DEFENSE_VARS, vars)) || 0;
            return defense + this.wornBonus(p, 'defense') + this.misfitAdj(misfit) + this.effectDefense(p);
        },
        
        /*  The misfitPenalty rule's for misfit points (see above): 0 for none. */
        misfitAdj: function(misfit) {
            return misfit ? evaluate(this.gameMap.rules.misfitPenalty, MISFIT_VARS, {misfit}) || 0 : 0;
        },
        
        /*  The item piece p attacks with in attack (see attackOption; melee if none): what's
            thrown, the weapon shooting, or the weapon it reaches or strikes with (none if
            it attacks with its own, as with a bow next to it); or null. */
        attackingWith: function(p, attack) {
            const weapon = this.equippedIn(p, 'weapon'),
                // (A broken one is swung, whatever it was: see Durability.js)
                attacks = weapon && (this.isBroken(weapon) ? null : this.itemKind(weapon).equip.attacks);
            return attack?.kind === 'thrown' ? attack.item : attack?.kind === 'ranged' ? weapon :
                weapon && (!attacks || attacks.melee || !attacks.ranged) ? weapon : null;
        },
        
        /*  Piece p's attack's damage, before armor, and its damage bonus rule: [dice (by
            damage type: {type:[min, max]}, see Damage.js), rule] (see Combat.damageParts). */
        attackDamage: function(p, attack) {
            let retval;
            if (attack?.kind === 'thrown') {
                retval = [this.itemKind(attack.item).equip.damage ?? THROWN_DAMAGE, 'thrownDamageBonus'];
            } else if (attack?.kind === 'ranged') {
                retval = [this.itemKind(attack.ammo.item).ammo.damage, 'rangedDamageBonus'];
            } else {
                retval = [this.weaponOf(p)?.damage ?? p.damage, 'damageBonus'];
            }
            return retval;
        },
        
        /*  Piece p's attack's penetration (see Combat.penetrationFor): [its own (by damage
            type: see Damage.js), what it adds to each type (its penetrationBonus, if more
            than 0; a shot's, nothing)]. */
        attackPenetration: function(p, attack) {
            const bonus = Math.max(0, this.statRule('penetrationBonus', p));
            return attack?.kind === 'thrown' ? [this.itemKind(attack.item).equip.penetration, bonus] :
                attack?.kind === 'ranged' ? [this.itemKind(attack.ammo.item).ammo.penetration, 0] :
                [this.weaponOf(p) ? this.weaponOf(p).penetration : p.penetration, bonus];
        },
        
        /*  The range of the attack piece p would make past the cells next to it: with
            throwing (an item it has to throw), a throw of that; else a shot, if its weapon
            shoots and it has the ammo, else its weapon's reach if past 1: {kind, close,
            bands}, or null if it has none (it reaches only the cells next to it). bands: [{from, to}], the distances (inclusive) in
            each range increment it can attack at, nearest first (one, for a reach); close:
            {to, blocked} for the distances (from 1) inside its least range, where it's
            harder (or with blocked, it can't attack at all), or null if there are none.
            For the board's range lines and tint (see Render.drawRange). */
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
        // are only for your pieces (see Items.statMisfit). The enemy AI picks
        // its attacks from its kits (see enemyKits: see SquadAI.js). What it has to throw or
        // shoot it remembers (missiles: the kinds it started with), and picks them up off the
        // ground on its cell or next to it (see enemyPickUp).
        
        /*  The ways enemy p can attack past the cells next to it, in the order it would use
            them: [{kit (see attackKit), src (what it uses up: 'ammo', a thrown item's id,
            'weapon', or null for a reach), count (how many it has: Infinity for a reach),
            item (what's thrown), weaponThrow (it's its weapon), reach (the most hexes
            off)}]: its weapon's shot (with the ammo for it) or reach, what it has to throw,
            then its weapon thrown (a spear), last. */
        enemyKits: function(p) {
            const out = [],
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
            for (const it of this.throwables(p)) {
                const t = this.attackKit(p, it),
                    weaponThrow = it === weapon;
                out.push({
                    kit:t, src:weaponThrow ? 'weapon' : it.id, count:weaponThrow ? 1 : it.count, item:it, weaponThrow,
                    reach:t.thrown.increment * t.throwIncrements
                });
            }
            return out.sort((a, b) => a.weaponThrow - b.weaponThrow);
        },
        
        /*  Enemy p attacks your piece at (x, y) past the cells next to it, for an action:
            with its weapon (a reach or a shot), or by throwing item itemId, if it can (see
            attackOption). Returns whether it did. */
        enemyAttack: function(p, x, y, itemId = null) {
            const d = this.pieceAt(x, y),
                throwing = itemId != null ? (p.inventory?.items ?? []).find(it => it.id === itemId) ?? null : null,
                can = d && (itemId == null || throwing) && this.canAfford(p),
                attack = can ? this.attackOption(p, d, throwing) : null,
                done = !!attack && attack.dist > 1;
            if (done) {
                this.applyHits(p, [{attacker:p, target:d, attack}]);
                if (this.pieces.has(p.id)) this.spend(p);
            }
            return done;
        },
        
        /*  The kinds of what enemy p has to throw or shoot (see enemyKits), remembered (as
            missiles) so it picks them up again once it has used them. */
        noteMissiles: function(p) {
            const kinds = new Set(this.throwables(p).map(it => it.kind)),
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
            missilesNear), as many as it has room for (in what it carries first: a quiver),
            for a take's points (the takeCost rule's), if it has them; a weapon, with none,
            it equips. Returns how many it took. */
        enemyPickUp: function(p) {
            let took = 0;
            const cost = this.takeCost(p);
            if (p.owner === 'enemy' && this.canAfford(p, cost)) {
                const into = [...(p.inventory?.items ?? []).filter(it => it.inventory), p];
                for (const {holder, item} of this.missilesNear(p)) {
                    // (A part of the stack taken leaves the rest there, item: so its count is
                    // what's left)
                    const all = item.count;
                    let left = all;
                    for (const h of into) {
                        const n = left ? this.fitCount(h, item) : 0;
                        if (n > 0) {
                            this.addItem(h, this.takeOut(holder, item, n), true);
                            left -= n;
                        }
                    }
                    const got = all - left;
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
        // (its material's hardness), after penetration (see Terrain.damageWall,
        // Fixtures.damageFixture), whether or not that could do it any harm. A step into one
        // attacks it only if it could (see Terrain.canBreak).
        
        /*  What piece p could attack at (x, y): {target, solid, fixture}, an enemy there, else
            a fixture with HP, else a wall (of a solid that's known: solid, its terrain
            record); or null. */
        thingAt: function(p, x, y) {
            const q = this.pieceAt(x, y),
                f = this.fixtureAt(x, y),
                wall = this.wallAt(x, y);
            return q ? (q.owner !== p.owner ? {target:q} : null) :
                f && f.hp != null ? {target:f, fixture:true} :
                this.solidOf(wall) ? {target:wall, solid:true} : null;
        },
        
        /*  Wall or fixture t's defense (see above), and its DR. */
        thingDefense: function(t, solid) {
            return solid ? this.solidOf(t)?.defense ?? 0 : this.fixtureValue(t, 'defense') || 0;
        },
        thingDr: function(t, solid) {
            return solid ? this.solidOf(t)?.dr ?? Infinity : this.fixtureType(t).material?.hardness ?? 0;
        },
        
        /*  What wall or fixture t is, for a digging tool's bonus against it (see
            Combat.toolBonus). */
        thingAgainst: function(t, solid) {
            return solid ? {solid:true, material:this.solidOf(t)?.material} : {fixture:true};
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
            // (What a throw or a shot does shows once it lands: see Animation.flight)
            const [lx, ly] = solid && attack && attack.kind !== 'melee' ? this.cellBefore(a, t) : [t.x, t.y];
            return this.flight(a, attack, lx, ly, () => {
                const roll = rollD100(() => this.combatRoll()),
                    chance = this.thingHitChance(a, t, solid, attack),
                    // (A critical hit, or a fumble: see Combat.critOdds, outcomeOf)
                    outcome = this.outcomeOf(roll, chance, this.critOdds(a, null, chance)),
                    {x, y} = t;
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
                if (attack && attack.kind !== 'melee') this.spendMissile(a, attack, lx, ly, lost);
                return broken;
            });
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
            Combat.fumble), it's gone. */
        spendMissile: function(p, attack, x, y, broken = false) {
            let one = null;
            if (attack.kind === 'thrown') {
                one = this.takeOut(p, attack.item, 1);
                this._unequip(one);
            } else if (attack.kind === 'ranged') {
                const {item, holder} = attack.ammo,
                    odds = evaluate(this.gameMap.rules.ammoBreak, STAT_VARS, this.statVars(p)) || 0;
                one = this.takeOut(holder, item, 1);
                if (this.combatRoll() * 100 < odds) one = null; // (it breaks)
            }
            if (broken && one) {
                this.fx(x, y, i18n('fx-broken', this.itemLabel(one)), '--miss', {});
                one = null;
            }
            // (Into a hole, it's lost: for now, gone)
            if (one && this.isHole(x, y)) {
                this.fx(x, y, i18n('fx-lost', this.itemLabel(one)), '--miss', {});
            } else if (one) {
                this.addItem(this.groundAt(x, y, true), one, true);
            }
        }
    });
})(hc);
