/*  Attacks past the cells next to a piece (a module included in Game): reach, throws and
    shots, for your pieces (enemies attack only the cells next to them, for now).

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

    Past the cells next to it, an attack needs a line of fire (Sight.lineOfFire: no solid
    in the way, nothing that can't be seen through), and loses the pieceInLine rule's
    accuracy (-2) for each piece in the way, and each fixture's cover. The target has to
    be an enemy you can see.

    Accuracy: melee's the meleeAccuracy rule's, thrown's thrownAccuracy (dex), ranged's
    rangedAccuracy (dex). Damage: melee's the weapon's (or the piece's own) with
    damageBonus (str); thrown, what's thrown with thrownDamageBonus (str and dex); ranged,
    the ammo's with rangedDamageBonus (dex). Penetration: melee's and thrown's the
    weapon's (or what's thrown) with penetrationBonus; ranged's the ammo's.

    Which attack: on a target, the weapon's (melee, then ranged); throwing (with an item
    to throw), only that. */
(pkg => {
    'use strict';
    
    const {
            attrs:{evaluate}, hexDist,
            STAT_VARS, RANGE_VARS, MISFIT_VARS
        } = pkg,
        
        // The accuracy rule each kind of attack has
        ACCURACY = {melee:'meleeAccuracy', thrown:'thrownAccuracy', ranged:'rangedAccuracy'};
    
    pkg.Attacks = new JS.Module('Attacks', {
        /*  Piece p's weapon's attacks (see above): its melee range at least. */
        weaponAttacks: function(p) {
            return this.weaponOf(p)?.attacks ?? {melee:{range:[1, 1], close:null}};
        },
        
        /*  What piece p has to throw: what it carries itself (not in something it
            carries) that can be thrown (see Items.isThrowable; its weapon too, a spear),
            and that its stats aren't past the hard limits of (see Items.statMisfit). */
        throwables: function(p) {
            return (p.inventory?.items ?? []).filter(it => this.isThrowable(it) && !this.statMisfit(p, it, true).length);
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
        
        /*  How piece p would attack piece d (an enemy, where it is): {kind ('melee',
            'thrown' or 'ranged'), dist, adj (what's added to its accuracy: see above), item
            (what's thrown), ammo ({item, holder}: what's shot)}, or null if it can't. With
            throwing (an item it has to throw: see throwables), only a throw of that. */
        attackOption: function(p, d, throwing = null) {
            const dist = hexDist(p, d);
            if (dist < 1 || d.owner === p.owner || (dist > 1 && !this.inSight(d.x, d.y))) return null;
            const line = dist > 1 ? this.lineOfFire(p, d) : {pieces:0, cover:0};
            if (!line) return null;
            const lineAdj = dist > 1 ?
                    (evaluate(this.rules.pieceInLine, STAT_VARS, this.statVars(p)) || 0) * line.pieces - line.cover : 0,
                // (Inside its least range, its close accuracy, if it has one)
                within = (min, close) => dist >= min ? 0 : close,
                ranged = (increment, max, min, close) => {
                    const near = within(min, close);
                    if (dist > increment * max || near === null) return null;
                    return near + (evaluate(this.rules.rangePenalty, RANGE_VARS, {
                        rangeIncrement:Math.ceil(dist / increment)
                    }) || 0);
                },
                options = [],
                {melee, ranged:shot} = this.weaponAttacks(p);
            // (With a weapon its stats are past the hard limits of, it can't attack but by
            // throwing: see Items.isUnusable)
            if (!throwing && !this.isUnusable(p, this.equippedIn(p, 'weapon'))) {
                const m = melee ?? {range:[1, 1], close:null},
                    near = within(m.range[0], m.close);
                if (dist <= m.range[1] && near !== null) options.push({kind:'melee', dist, adj:near + lineAdj});
                const ammo = shot ? this.findAmmo(p, shot.ammo) : null,
                    adj = ammo ? ranged(shot.increment, shot.maxIncrements, shot.minRange, shot.close) : null;
                if (adj !== null) options.push({kind:'ranged', dist, adj:adj + lineAdj, ammo});
            }
            const item = throwing && this.throwables(p).includes(throwing) ? throwing : null,
                thrown = item && this.itemKind(item).equip.attacks.thrown,
                adj = thrown ? ranged(thrown.increment, this.throwIncrements(p), thrown.minRange, thrown.close) : null;
            if (adj !== null) options.push({kind:'thrown', dist, adj:adj + lineAdj, item});
            return options[0] ?? null;
        },
        
        /*  Piece p's accuracy with attack (see attackOption; melee if none), before the
            target's defence: its kind's accuracy rule, with its adj, and, for your piece,
            the misfitPenalty rule's (of misfit: how many points its stats are outside what
            it attacks with requires, see Items.misfitOf; none, nothing). */
        accuracyOf: function(p, attack) {
            return this.statRule(ACCURACY[attack?.kind ?? 'melee'], p) + (attack?.adj ?? 0) +
                this.misfitAdj(this.misfitOf(p, this.attackingWith(p, attack)));
        },
        
        /*  Piece p's defence: the defence rule's, and for what it wears (all it has equipped
            but its weapon: armour, a shield), the misfitPenalty
            rule's (of how many points its stats are outside what they require, all told: see
            Items.misfitOf). */
        defenceOf: function(p) {
            const misfit = this.equipment(p).filter(it => this.slotOf(it) !== 'weapon')
                .reduce((n, it) => n + this.misfitOf(p, it), 0);
            return this.statRule('defence', p) + this.misfitAdj(misfit);
        },
        
        /*  The misfitPenalty rule's for misfit points (see above): 0 for none. */
        misfitAdj: function(misfit) {
            return misfit ? evaluate(this.rules.misfitPenalty, MISFIT_VARS, {misfit}) || 0 : 0;
        },
        
        /*  The item piece p attacks with in attack (see attackOption; melee if none): what's
            thrown, the weapon shooting, or the weapon it reaches or strikes with (none if
            it attacks with its own, as with a bow next to it); or null. */
        attackingWith: function(p, attack) {
            const weapon = this.equippedIn(p, 'weapon'),
                attacks = weapon && this.itemKind(weapon).equip.attacks;
            return attack?.kind === 'thrown' ? attack.item : attack?.kind === 'ranged' ? weapon :
                attacks && (attacks.melee || !attacks.ranged) ? weapon : null;
        },
        
        /*  Piece p's attack's damage, before armor, and its damage bonus rule: [[min, max],
            rule] (see Combat.damageRange). */
        attackDamage: function(p, attack) {
            let retval;
            if (attack?.kind === 'thrown') {
                retval = [this.itemKind(attack.item).equip.damage ?? [0, 0], 'thrownDamageBonus'];
            } else if (attack?.kind === 'ranged') {
                retval = [this.itemKind(attack.ammo.item).ammo.damage, 'rangedDamageBonus'];
            } else {
                retval = [this.weaponOf(p)?.damage ?? p.damage, 'damageBonus'];
            }
            return retval;
        },
        
        /*  Piece p's attack's penetration (see Combat.penetrationOf). */
        attackPenetration: function(p, attack) {
            const bonus = Math.max(0, this.statRule('penetrationBonus', p));
            return attack?.kind === 'thrown' ? this.itemKind(attack.item).equip.penetration + bonus :
                attack?.kind === 'ranged' ? this.itemKind(attack.ammo.item).ammo.penetration :
                (this.weaponOf(p) ? this.weaponOf(p).penetration : p.penetration) + bonus;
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
        
        /*  After piece p's throw or shot (attack) at (x, y): one of what was thrown (no
            longer equipped, if it was: a spear), or of the ammo, lands there (ammo that
            doesn't break: see above). */
        spendMissile: function(p, attack, x, y) {
            if (attack.kind === 'thrown') {
                const one = this.takeOut(p, attack.item, 1);
                this._unequip(one);
                this.addItem(this.groundAt(x, y, true), one, true);
            } else if (attack.kind === 'ranged') {
                const {item, holder} = attack.ammo,
                    one = this.takeOut(holder, item, 1),
                    odds = evaluate(this.rules.ammoBreak, STAT_VARS, this.statVars(p)) || 0,
                    breaks = this.combatRoll() * 100 < odds;
                if (!breaks) this.addItem(this.groundAt(x, y, true), one, true);
            }
        }
    });
})(hc);
