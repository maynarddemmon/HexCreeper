/*  Equipment: what a piece has equipped, and equipping and unequipping (a module
    included in Game). What can be equipped, where, and what it does: its kind's equip
    (see Items.js). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt;
    
    pkg.Equipment = new JS.Module('Equipment', {
        /*  What piece p has equipped: what it carries (not in something it carries) that's
            equipped (equipped: true, saved). At most one in each slot (see equip). Its
            weapon's damage and penetration and its armor's armor count in a fight (see
            Combat.damageRange, penetrationOf and armorOf). */
        equipment: function(p) {return (p.inventory?.items ?? []).filter(it => it.equipped);},
        
        /*  The slot item it goes in (or is in): its kind's, or undefined (it can't be
            equipped). */
        slotOf: function(it) {return this.itemKind(it).equip?.slot;},
        
        /*  Whether item it can be thrown (its kind has a thrown attack: see Attacks.js). */
        isThrowable: function(it) {return !!this.itemKind(it).equip?.attacks.thrown;},
        
        /*  What piece p has equipped in slot, or undefined. */
        equippedIn: function(p, slot) {return this.equipment(p).find(it => this.slotOf(it) === slot);},
        
        /*  Piece p equips what it carries that it can, each in a slot with nothing in it
            yet, in order (as an enemy does what its profile gives it); in the weapon slot,
            the best weapon it carries (see bestWeapon: Maynard, 12-12), in place of what's
            there. */
        equipAll: function(p) {
            // (Not both a two-handed weapon and something in the offhand)
            const twoHanded = x => this.itemKind(x).equip?.hands === 2 && this.slotOf(x) === 'weapon',
                best = this.bestWeapon(p);
            if (best && !best.equipped) this._equipIn(p, best, 'weapon');
            for (const it of p.inventory?.items ?? []) {
                const slot = this.slotOf(it),
                    clash = twoHanded(it) ? this.equippedIn(p, 'offhand') :
                        slot === 'offhand' && this.equipment(p).find(twoHanded);
                if (slot && !this.equippedIn(p, slot) && !clash) it.equipped = true;
            }
        },
        
        /*  The best weapon piece p carries (in its own inventory) that its stats let it use
            (not outside its hardMin or hardMax: see statMisfit): a weapon over a digging
            tool (a shovel: see Digging.js), then one that fits its stats (within its min
            and max) over one that doesn't, then a bow or sling it has ammo for (it keeps to
            shooting: see weaponDamage), then the one that does the most damage on average,
            the first of those that tie; or null. */
        bestWeapon: function(p) {
            const rank = it => {
                const kind = this.itemKind(it),
                    types = kind.equip?.attacks?.ranged?.ammo;
                return [kind.tool ? 0 : 1, this.statMisfit(p, it).length ? 0 : 1, types && this.findAmmo(p, types) ? 1 : 0,
                    this.weaponDamage(p, it)];
            };
            let best = null, bestRank = null;
            for (const it of p.inventory?.items ?? []) {
                if (this.slotOf(it) !== 'weapon' || this.statMisfit(p, it, true).length) continue;
                const r = rank(it),
                    i = r.findIndex((v, k) => v !== bestRank?.[k]);
                if (!best || (i >= 0 && r[i] > bestRank[i])) [best, bestRank] = [it, r];
            }
            return best;
        },
        
        /*  The damage weapon it does on average (its dice's middles, added: see Damage.js),
            for piece p: a bow's or sling's, its ammo's, if p carries some (see
            Attacks.findAmmo); else its own. */
        weaponDamage: function(p, it) {
            const equip = this.itemKind(it).equip,
                types = equip?.attacks?.ranged?.ammo,
                ammo = types ? this.findAmmo(p, types) : null,
                dice = ammo ? this.itemKind(ammo.item).ammo?.damage : equip?.damage;
            return Object.values(dice ?? {}).reduce((n, [min, max]) => n + (min + max) / 2, 0);
        },
        
        /** @private Item it, which piece p carries, is equipped in slot, in place of
            what's there: a two-handed weapon (equip.hands 2) takes what's in the offhand off
            too, and something in the offhand a two-handed weapon. */
        _equipIn: function(p, it, slot) {
            const twoHanded = x => this.itemKind(x).equip?.hands === 2 && this.slotOf(x) === 'weapon',
                off = [this.equippedIn(p, slot)];
            if (slot === 'weapon' && this.itemKind(it).equip.hands === 2) off.push(this.equippedIn(p, 'offhand'));
            if (slot === 'offhand') off.push(this.equipment(p).find(twoHanded));
            for (const x of off) if (x && x !== it) this.unequip(x);
            it.equipped = true;
        },
        
        /*  Item it isn't equipped. */
        unequip: function(it) {delete it.equipped;},
        
        /*  What a piece wore when it died stays equipped on its corpse (see leaveRemains),
            and has to be unequipped there before it can be taken (see moveProblem: 'worn'),
            for its equip cost, as if it were the corpse's.
            
            The item id that piece p would equip (or with unequip, unequip): what it
            carries (not in something it carries), or to unequip, what's equipped anywhere
            else it can get at (on a corpse); or null. @private */
        _equipItem: function(p, id, unequip) {
            let it = p?.owner === 'player' ? (p.inventory?.items ?? []).find(i => i.id === id) ?? null : null;
            if (!it && unequip && p?.owner === 'player') {
                // (What's worn on a corpse: not what one of your other pieces has equipped)
                const found = this.reachItem(p, id);
                it = found?.item.equipped && !found.top.ref.startsWith('party:') ? found.item : null;
            }
            return it;
        },
        
        /*  Why piece p can't equip item id (or with unequip, unequip it): '' if it can,
            else 'over', 'player' (not yours), 'missing' (it doesn't carry it, not in
            something it carries; to unequip, nor is it equipped where it can get at it),
            'unequippable' (it can't be equipped: no slot), 'equipped' (or 'unequipped': it
            already is), 'stats' (outside its hardMin or hardMax: see statMisfit), or 'ap'
            (not the points: see Combat.equipCostOf). */
        equipProblem: function(p, id, unequip = false) {
            const it = this._equipItem(p, id, unequip);
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!it) {
                retval = 'missing';
            } else if (!this.slotOf(it)) {
                retval = 'unequippable';
            } else if (!!it.equipped !== unequip) {
                retval = unequip ? 'unequipped' : 'equipped';
            } else if (!unequip && this.statMisfit(p, it, true).length) {
                retval = 'stats';
            } else if (!this.canAfford(p, this.equipCostOf(p, it))) {
                retval = 'ap';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  The stats of piece p (as they are now: see Needs.statVars) outside what item it
            requires (its kind's equip.requires: its min and max, or with hard, its hardMin
            and hardMax): [{stat, min, max, has, by}] (min and max: the bounds it's outside
            of; by: how many points outside), [] if none. */
        statMisfit: function(p, it, hard = false) {
            const requires = this.itemKind(it).equip?.requires ?? {},
                stats = Object.keys(requires).length ? this.statVars(p) : null,
                out = [];
            for (const [stat, r] of Object.entries(requires)) {
                const has = stats[stat],
                    min = hard ? r.hardMin : r.min, max = hard ? r.hardMax : r.max,
                    by = min !== null && has < min ? min - has : max !== null && has > max ? has - max : 0;
                if (by) out.push({stat, min, max, has, by});
            }
            return out;
        },
        
        /*  How many points piece p's stats are outside what item it requires (its min and
            max: see statMisfit), all told: what makes using it harder (see
            Attacks.accuracyOf, Combat.defenseOf). Only for your pieces, for now. */
        misfitOf: function(p, it) {
            return p.owner === 'player' && it ? this.statMisfit(p, it).reduce((n, m) => n + m.by, 0) : 0;
        },
        
        /*  What item requires of piece p's stats that it hasn't (with hard, to be equipped
            at all), in words ('' if nothing): "Strength 14+ (has 12)", say. */
        misfitText: function(p, it, hard = false) {
            return this.statMisfit(p, it, hard).map(({stat, min, max, has}) => i18n(
                min === null ? 'misfit-max' : max === null ? 'misfit-min' : 'misfit-range',
                i18n('stat-' + stat), min ?? max, max, has
            )).join(', ');
        },
        
        /*  Piece p equips item id (in place of what's in its slot: see slotOf), or with
            unequip, unequips it, for its kind's equip cost (see Combat.equipCostOf), if it
            can (see equipProblem). Returns whether it did. */
        playerEquip: function(p, id, unequip = false) {
            const it = this._equipItem(p, id, unequip);
            return this.doAction(p, !this.equipProblem(p, id, unequip), () => this.equipCostOf(p, it), () => {
                if (unequip) {
                    this.unequip(it);
                } else {
                    this._equipIn(p, it, this.slotOf(it));
                }
                this.fx(p.x, p.y, i18n(unequip ? 'fx-unequip' : 'fx-equip', this.itemLabel(it)), '--place-ink', {});
            });
        }
    });
})(hc);
