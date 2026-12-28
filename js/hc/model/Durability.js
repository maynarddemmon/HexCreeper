/*  Durability (a module included in Game): what can be equipped that doesn't stack (a
    weapon, armor, a shield, a digging tool: a kind with a durability, see
    Items.parseItem) wears with use.
    
    Each such item has a durability (its durability, saved; 100 if it has none), 100 down
    to 0, and is in a condition (items.json5's itemConditions: the first whose min it's
    at least): perfect, good, fair, poor, battered, broken. A condition adds its accuracy
    to the attacks it's used in (see Attacks.accuracyOf) and its damage to their damage
    (see Combat.damageParts), multiplies its armor by its armor (see Combat.armorFor),
    and its kind's value by its value (see Trade.itemValue). It's in the item's name but for the first ("long sword (fair)": see
    Items.itemName). A broken weapon is an improvised one (items.json5's brokenWeapon:
    its damage, no penetration, reach or shots, the skill of its subcategory: see
    weaponOf, Attacks.attackingWith, Skills.attackSkill); a broken digging tool is no
    longer one (see Combat.toolBonus, Digging.shovelOf).
    
    Each hit with a weapon (what's swung, thrown or shoots: see Attacks.attackingWith) on
    a piece, a wall, a fixture or the ground (see Digging.js), and each blow its armor
    stops some of (one piece of what it wears, by how much it stops: see wearArmor), it
    may wear (see wear): the wearChance rule's % (of the kind's chance, how hard what it
    hit is and what it's made of, whether that's a wall or floor, and whether it's a
    digging tool's work: so a sword wears fast digging, and a pickaxe hardly at all), by
    the wearLoss rule's (of a roll of the kind's loss). A fumble may wear a weapon badly
    (see Combat.fumble). Each change of condition, and breaking, is logged.
    
    What's neither a weapon nor armor has none of those penalties (a lantern, a flask, a ring):
    in a condition that's "unusable" (poor or worse; broken always is), it's no use instead
    (Maynard, 12-23): it can't be equipped, a lantern's dark, a ring no help, a flask leaks, so
    nothing more goes in it, till it's repaired (see isWornOut, Repair.js). Only a fire wears
    most of those (see Fires.js): what's metal and doesn't stack.

    A blow that harms a chest (or a cabinet, a table: a fixture that holds things) jars what's
    in it (Maynard, 12-26: so there's a reason to pick its lock): what wears loses
    durability, metal a little, what's softer than the chest more, and the rest that's softer
    than it may be destroyed; but not coins, worth as much dinged (see jarInside).
    
    What's rolled (see Items.rollItems) starts worn: a background's [75, 100], an
    enemy's [50, 90], what's in a fixture [25, 100], or what its entry says. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {check, isObj, rollBetween} = pkg,
        // (What each of these checks: see Check.js)
        {text, num, nonNeg, intBetween, range} = check,
        
        MONEY = 'money', // the item category that's worth as much however dinged
        
        // The most and least durability
        WHOLE = 100,
        KEEN = 75,  // less durability than this, and a keen edge is gone (see keenDamage)
        
        // [min, max] of durabilities (0 to WHOLE)
        isRange = range(intBetween(0, WHOLE));
    
    let conditions = [],        // [{name, min, accuracy, damage, armor, value, broken, unusable}], from the best
        brokenWeapon = null;    // {damage, subcategory}
    
    pkg.durability = {
        WHOLE,
        
        /*  The data's itemConditions and brokenWeapon (see above), made usable. Returns
            what's wrong with them, in words ([] if nothing). */
        define: data => {
            const problems = [],
                list = Array.isArray(data.itemConditions) ? data.itemConditions : [];
            conditions = [];
            for (const [i, c] of list.entries()) {
                const at = check.problems(`itemConditions[${i}]`),
                    ok = isObj(c) ? at.all(c, [
                        ['name', text],
                        ['min', intBetween(0, WHOLE)],
                        ['accuracy', num(c.accuracy ?? 0), 'should be ' + num.says],
                        ['damage', num(c.damage ?? 0), 'should be ' + num.says],
                        ['armor', nonNeg(c.armor ?? 1), 'should be ' + nonNeg.says],
                        ['value', nonNeg(c.value ?? 1), 'should be ' + nonNeg.says],
                        ['unusable', check.optBool]
                    ]) : at.bad('should be {name, min, accuracy, damage, armor, value, broken, unusable, repair}', c);
                if (!ok) {
                    problems.push(...at.list);
                } else {
                    const r = c.repair;
                    conditions.push({
                        name:c.name, min:c.min, accuracy:c.accuracy ?? 0, damage:c.damage ?? 0, armor:c.armor ?? 1,
                        value:c.value ?? 1, broken:!!c.broken, unusable:!!c.unusable || !!c.broken,
                        // (How hard it is to repair something up to it: see Repair.js)
                        repair:isObj(r) && Number.isFinite(r.difficulty) ? {difficulty:r.difficulty, workshop:!!r.workshop} :
                            {difficulty:10, workshop:false}
                    });
                }
            }
            conditions.sort((a, b) => b.min - a.min);
            if (conditions.length && conditions.at(-1).min !== 0) problems.push('no item condition has a "min" of 0');
            const b = data.brokenWeapon,
                at = check.problems('brokenWeapon');
            brokenWeapon = (isObj(b) ? at.all(b, [
                ['damage', pkg.Damage.isMap(b.damage, isRange, {types:true}), 'should be dice by damage type ({"bludgeoning":[1, 2]})'],
                ['subcategory', text]
            ]) : at.bad('should be {damage, subcategory}', b)) ? {damage:structuredClone(b.damage), subcategory:b.subcategory} : null;
            problems.push(...at.list);
            return problems;
        },
        
        /*  The conditions (see above), from the best. */
        conditions: () => conditions.map(c => ({...c})),
        
        /*  The condition of a durability (see above), or null if there are none. */
        conditionAt: d => conditions.find(c => d >= c.min) ?? conditions.at(-1) ?? null,
        
        /*  An item list entry's durability, as the data has it (see Items.parseItemList): a
            number or a range, as [min, max], or null if it isn't one. */
        parseRange: v => Number.isInteger(v) ? (isRange([v, v]) ? [v, v] : null) : isRange(v) ? [...v] : null,
        
        brokenWeapon: () => brokenWeapon
    };
    
    pkg.Durability = new JS.Module('Durability', {
        /*  Whether item it wears (its kind has a durability: see Items.parseItem). */
        isDurable: function(it) {return !!it && !!this.itemKind(it).durability;},
        
        /*  Item it's durability (see above), or null if it doesn't wear. */
        durabilityOf: function(it) {return this.isDurable(it) ? it.durability ?? WHOLE : null;},
        
        /*  Item it's condition (see above), or null if it doesn't wear. */
        conditionOf: function(it) {
            const d = this.durabilityOf(it);
            return d === null ? null : pkg.durability.conditionAt(d);
        },
        
        /*  Whether item it is no use, for its condition (unusable: see above): no weapon or
            armor, which have its penalties instead. */
        isWornOut: function(it) {
            const c = this.conditionOf(it), {role, category} = c?.unusable ? this.itemKind(it) : {};
            return !!c?.unusable && role !== 'weapon' && category !== 'armor';
        },
        
        /*  Whether item it is broken (see above), or as good as: worn out. */
        isBroken: function(it) {return !!this.conditionOf(it)?.broken || this.isWornOut(it);},
        
        
        /*  What item it's condition adds to its name, or null: none for the best (see
            Items.itemName). */
        conditionTag: function(it) {
            const c = this.conditionOf(it);
            return c && c.min < WHOLE ? c.name : null;
        },
        
        /*  Item it's durability set to d (0 to 100, whole), or worn perfect (100: none
            kept). */
        setDurability: function(it, d) {
            const v = Math.max(0, Math.min(WHOLE, Math.round(d)));
            if (v >= WHOLE) {
                delete it.durability;
            } else {
                it.durability = v;
            }
            if (v < KEEN) delete it.keen;
        },
        
        /*  What a weapon's keen edge adds to its damage (Maynard, 12-27): 1, if somebody with
            a trait for it (see Traits.js, hones) brought it to perfect (it.keen, saved: see
            Repair.playerRepair), till it's worn below good (KEEN: see setDurability). */
        keenDamage: function(it) {return it?.keen ? 1 : 0;},
        
        /*  Item it, which piece p has (or had) equipped, may wear (see above): {hard (the DR
            of what it hit: 0 for a piece), solid (whether that's a wall or the ground), tool
            (whether that's what it's a digging tool for: see Combat.toolBonus), fumble
            (whether it's a fumble: it wears, by the wearLoss rule's of that)}. Returns how
            much it lost. */
        wear: function(p, it, {hard = 0, solid = false, tool = false, fumble = false} = {}) {
            const kind = it ? this.itemKind(it) : null, d = this.durabilityOf(it);
            if (!kind?.durability || !(d > 0)) return 0;
            // (Its own rolls, so the fight's aren't changed: each roll this turn its own)
            const n = this._wearRolls(it),
                rng = this.rngFor('wear', it.id, this.turn, d, n),
                own = pkg.solids.getMaterial(kind.material)?.hardness ?? 0,
                chance = fumble ? 100 :
                    this.rule('wearChance', {chance:kind.durability.chance, hard, own, solid:+solid, tool:+tool}) || 0;
            // (Less often, with a trait for it: see Traits.js, wear)
            if (!(rng() * 100 < chance * this.traitTimes(p, 'wear'))) return 0;
            const rolled = rollBetween(...kind.durability.loss, rng),
                loss = Math.max(0, Math.round(this.rule('wearLoss', {loss:rolled, solid:+solid, tool:+tool, fumble:+fumble}) || 0));
            return this.wearBy(p, it, loss);
        },
        
        /*  Item it, which piece p has (or had) equipped, loses loss durability; said, if its
            condition's another now. Returns loss. */
        wearBy: function(p, it, loss) {
            if (!(loss > 0)) return 0;
            const was = this.conditionOf(it);
            this.setDurability(it, this.durabilityOf(it) - loss);
            const now = this.conditionOf(it);
            if (now !== was && now.name !== was.name) {
                const label = this.itemName({...it, count:1, durability:WHOLE});
                this.logCombat({kind:now.broken ? 'broke' : 'worn', a:this.whoOf(p), item:label, condition:now.name});
                if (now.broken) this.fx(p.x, p.y, i18n('fx-broke', label), '--miss', {follow:p.id});
            }
            return loss;
        },
        
        /*  Attacker a's critical blow in melee has landed on piece d: with a trait for it (see
            Traits.js, sunders), one of the pieces of armor, shields too, d has equipped, any
            as likely, loses that much durability. Returns it, or null. */
        sunder: function(a, d) {
            const loss = this.traitSum(a, 'sunders'),
                worn = loss > 0 ? this.equipment(d).filter(it => this.itemKind(it).category === 'armor' && this.durabilityOf(it) > 0) : [],
                it = worn[Math.floor(this.rngFor('sunder', d.id, this.turn, this.combatRolls)() * worn.length)] ?? null;
            if (it) {
                this.fx(d.x, d.y, i18n('fx-sundered', this.itemName({...it, durability:undefined})), '--dmg', {});
                this.wearBy(d, it, loss);
            }
            return it;
        },
        
        /** @private How many times item it has rolled to wear this turn, counting this one
            (so each roll's its own). */
        _wearRolls: function(it) {
            if (this._wearTurn !== this.turn) {
                this._wearTurn = this.turn;
                this._wearCounts = new Map();
            }
            const n = (this._wearCounts.get(it.id) ?? 0) + 1;
            this._wearCounts.set(it.id, n);
            return n;
        },
        
        /*  Piece d's armor stopped some of a blow of damage type type: one of what it wears
            that has armor against it may wear (see wear), picked by how much it gives. */
        wearArmor: function(d, type) {
            const worn = this.equipment(d).map(it => [it, Math.max(0, pkg.Damage.valueOf(this.itemKind(it).equip?.armor, type))])
                    .filter(([it, a]) => a > 0 && this.durabilityOf(it) > 0),
                total = worn.reduce((n, [, a]) => n + a, 0);
            if (!total) return;
            // (Its own roll for which, as wear's)
            let r = this.rngFor('wear-armor', d.id, this.turn, this._wearRolls(d))() * total;
            for (const [it, a] of worn) {
                if (r < a) {
                    this.wear(d, it);
                    return;
                }
                r -= a;
            }
        },
        
        /*  Fixture f, which holds things, is losing dealt HP, to attacker (null for a burst: see
            Fixtures.hurtFixture): everything in it (and in that) but money is jarred, by
            the jarHarm rule's %: what wears loses up to that much durability, half of it at
            least (what's past a whole one, the chance of one more, so many light blows wear
            it as a few heavy ones do), and of the rest, that's the chance each is destroyed,
            what was in it left in f, or if it's liquid, spilled. Logged, what's destroyed by
            name. */
        jarInside: function(f, dealt, attacker = null) {
            const {hardness, hp, name} = this.fixtureType(f),
                rng = this.rngFor('jar', this.key(f.x, f.y), this.turn, f.hp),
                lost = [],
                jar = holder => {
                    for (const it of [...holder.inventory?.items ?? []]) {
                        const kind = this.itemKind(it), own = pkg.solids.getMaterial(kind.material)?.hardness ?? 0,
                            wears = this.isDurable(it),
                            harm = kind.fluid || this.isLiquid(it) || kind.innate || kind.category === MONEY ? 0 :
                                Math.max(0, Math.min(100, this.rule('jarHarm', {dealt, hp, hard:hardness, own, wears:+wears}) || 0));
                        jar(it);
                        if (!harm) continue;
                        if (wears) {
                            this.setDurability(it, this.durabilityOf(it) - Math.floor(harm * (1 + rng()) / 2 + rng()));
                            continue;
                        }
                        let n = 0;
                        for (let i = 0; i < it.count; i++) if (rng() * 100 < harm) n++;
                        if (!n) continue;
                        lost.push(this.itemLabel(it, n));
                        for (const q of this.takeOut(holder, it, n).inventory?.items ?? []) {
                            if (this.isLiquid(q)) this.addToMix(f.x, f.y, q.parts); else this.addItem(f, q, true);
                        }
                    }
                };
            jar(f);
            if (lost.length && (attacker?.owner === 'player' || this.inSight(f.x, f.y))) {
                this.logCombat({kind:'jarred', a:attacker && this.whoOf(attacker), what:name, items:lost});
                this.fx(f.x, f.y, i18n('fx-jarred'), '--miss', {});
            }
        },
        
        /*  What a hit by piece a (with attack) on what against says (see Combat.toolBonus;
            null, a piece) wears: its weapon (or what it threw), of hard DR. */
        wearWeapon: function(a, attack, hard = 0, against = null) {
            const it = this.attackingWith(a, attack);
            if (!it) return;
            const bonus = this.toolBonus(a, attack, against);
            this.wear(a, it, {hard, solid:!!against?.solid, tool:bonus.penetration > 1 || bonus.damage > 1});
        }
    });
})(hc);
