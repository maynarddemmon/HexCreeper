/*  Equipment: what a piece has equipped, and equipping and unequipping (a module
    included in Game). What can be equipped and what it does: its kind's equipsInto and
    equip (see Items.js); where: the slots of the piece's doll, and of what it has
    equipped (see Dolls.js: Maynard, 12-15). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt;
    
    pkg.Equipment = new JS.Module('Equipment', {
        /*  What piece p has equipped: what it wears or holds (equipped: true, and at: the
            slots it's in, saved: see Dolls.js), what's on its doll and what's on that (a
            tabard on a chain shirt: Maynard, 12-15; see Dolls.wornItems), not what's innate
            to it (a pocket of breeches), nor what it only holds, to carry it (held: see
            stow), nor what's on that. Its weapon's damage and penetration and its armor's
            armor count in a fight (see Combat.damageRange, penetrationOf and armorOf). */
        equipment: function(p) {
            const out = [], add = it => {
                if (it.held) return;
                if (!this.itemKind(it).innate) out.push(it);
                for (const x of this.attachedTo(it)) add(x);
            };
            for (const it of p.inventory?.items ?? []) if (it.equipped) add(it);
            return out;
        },
        
        /*  The light what piece p wears or holds gives off (Maynard, 12-22: a lantern on its
            belt, or in its hand; none packed away; Maynard, 12-23, nor one with no oil: see
            Lamps.itemGlow), {color, radius, strength, flickers}, the
            furthest reaching if there's more than one, or null. Only for looks, so far. */
        lightOf: function(p) {
            return this.wornItems(p).reduce((most, it) => {
                const glow = this.itemGlow(it);
                return glow && !(most?.radius >= glow.radius) ? glow : most;
            }, null);
        },
        
        // ---- Carrying (Maynard, 12-15) ----
        // A piece has no room of its own to carry things (only the most it can carry, by
        // weight and volume: see Items.inventoryLimits): what it has it wears or holds, or
        // carries in what it wears or holds (a pack, a pouch, pockets, a sack). Anything can
        // be held, in a free hand (held: carried, of no other use there: a helm held
        // gives no armor, a sword held isn't wielded till it's equipped).
        
        /*  What piece p carries things in: what holds things that it wears or holds (see
            Dolls.wornItems: a pack, a pouch, each pocket of its breeches, a sack), not
            what holds only fluids; for item it, if given, the sheath it was drawn from
            first (Maynard, 12-16: put back in its scabbard, see sheathFor); then what
            keeps things to hand (quick: a quiver, a bandolier, for what they take), then
            the least roomy (by volume): [items]. */
        stowTargets: function(p, it = null) {
            const limits = x => this.inventoryLimits(x),
                targets = this.wornItems(p).filter(x => this.itemKind(x).inventory && !this.itemKind(x).inventory.fluids)
                    .map((x, i) => ({x, i})).sort((a, b) => limits(b.x).quick - limits(a.x).quick ||
                        (limits(a.x).volume - limits(b.x).volume || 0) || a.i - b.i).map(({x}) => x),
                sheath = it?.sheath != null ? targets.find(x => x.id === it.sheath) : null;
            return sheath ? [sheath, ...targets.filter(x => x !== sheath)] : targets;
        },
        
        /*  The sheath (Maynard, 12-16: what holds things with an equipFactor, a scabbard, a
            holster: see items.json5) that equipping item it, which piece p carries, would
            draw it from, or that unequipping it would put it back in (where p would put it
            away: see stow, the sheath it was drawn from first), whose equipFactor its
            equip cost is multiplied by (see Combat.equipCostOf); or null. */
        sheathFor: function(p, it) {
            const found = p?.owner !== undefined ? this.findItem(p, it.id) : null,
                into = !found ? null : !it.equipped ? found.holder :
                    (p.inventory?.items ?? []).some(x => this._joinsHeld(x, it)) ? null :
                        this.stowTargets(p, it).find(t => this.fitCount(t, it) >= it.count) ?? null;
            return into?.kind !== undefined && this.inventoryLimits(into).equipFactor !== 1 ? into : null;
        },
        
        /*  Piece p's hands that hold nothing (their hold slots: see Dolls.js), not those in
            avoid (refs), the last first (the left: the right's for a weapon). */
        freeHands: function(p, avoid = new Set()) {
            const use = this.slotUse(p);
            return this.slotTable(p).filter(s => s.id === pkg.Slots.HOLD && !use.has(s.ref) && !avoid.has(s.ref)).reverse();
        },
        
        /*  Whether item it is on its piece as far as equipping it goes: worn or held
            where it's equipped, or held, if it can't be equipped. */
        isOn: function(it) {return !!it.equipped && (!it.held || !this.slotOf(it));},
        
        /*  Whether item it is equipped in a hand, and only that: held (a weapon, a shield,
            a sack, or anything held to carry it). */
        inHand: function(it) {
            return !!it.at?.length && it.at.every(ref => pkg.Slots.parse(ref).id === pkg.Slots.HOLD);
        },
        
        /** @private Whether item it would join stack x that a piece holds (to carry it), or
            carries as it is (see stow). */
        _joinsHeld: function(x, it) {
            return x !== it && (!!x.held || !x.at) && this.stacksWith({...x, equipped:undefined}, it);
        },
        
        /*  How many of item it piece p has room for where it carries things (see above): in
            the stacks of it it holds, what it carries things in (see stowTargets), and with
            hands, its free hands (a stack in each; not those in avoid). None of a liquid.
            leaving: something that comes out of what it carries things in first (see
            _equipInto), its room there free. */
        stowCount: function(p, it, {hands = true, avoid = new Set(), leaving = null} = {}) {
            const k = this.itemKind(it);
            if (k.fluid) return 0;
            let n = (p.inventory?.items ?? []).filter(x => this._joinsHeld(x, it)).reduce((m, x) => m + k.stack - x.count, 0);
            for (const t of this.stowTargets(p, it)) {
                const items = t.inventory?.items ?? [];
                n += this.fitCount(items.includes(leaving) ? {...t, inventory:{...t.inventory, items:items.filter(x => x !== leaving)}} : t, it);
            }
            if (hands) n += this.freeHands(p, avoid).length * k.stack;
            return Math.min(it.count, n);
        },
        
        /*  Piece p puts item it (not anywhere yet) where it carries things (see stowCount):
            onto the stacks of it it holds (or carries as it is), then into what it carries things in, as many as
            fit in each, then into its free hands (held), a stack in each; with hold, only
            the last. Returns how many were left over: with force, none, those carried as
            they are. */
        stow: function(p, it, {hands = true, avoid = new Set(), force = false, hold = false} = {}) {
            const k = this.itemKind(it),
                // (n of it, to put somewhere: it, if that's all of it)
                part = n => n >= it.count ? it : this.takeOut({inventory:{items:[it]}}, it, n);
            if (!k.fluid) {
                for (const x of hold ? [] : (p.inventory?.items ?? []).filter(x => this._joinsHeld(x, it))) {
                    const n = Math.min(it.count, k.stack - x.count);
                    if (n <= 0) continue;
                    const one = part(n);
                    this.joinStack(p, x, one);
                    if (one === it) return 0;
                }
                for (const t of hold ? [] : this.stowTargets(p, it)) {
                    const n = Math.min(it.count, this.fitCount(t, it));
                    if (n <= 0) continue;
                    const one = part(n);
                    this.addItem(t, one, true);
                    if (one === it) return 0;
                }
                for (const s of hands ? this.freeHands(p, avoid) : []) {
                    const one = part(Math.min(it.count, k.stack));
                    this.decayIn(one, p);
                    (p.inventory ??= {items:[]}).items.push(one);
                    Object.assign(one, {equipped:true, held:true, at:[s.ref]});
                    if (one === it) return 0;
                }
            }
            if (!force) return it.count;
            this.addItem(p, it, true);
            return 0;
        },
        
        /*  Piece p puts what it carries as it is (not worn, held, or in anything: as it has
            it, given it, see Characters.giveTraitItems) where it carries things (see stow),
            what it can. What's left, one of yours on the map drops at its feet (Maynard,
            12-16: nothing of yours is carried loose on the map, where the Ragdoll has
            nowhere to show it), left there (not auto-collected again: see Collect.js); any
            other piece carries it as it is. */
        settleCarried: function(p) {
            const drops = p.owner === 'player' && this.pieces?.get(p.id) === p;
            for (const it of (p.inventory?.items ?? []).filter(x => !x.at)) {
                p.inventory.items.splice(p.inventory.items.indexOf(it), 1);
                if (this.stow(p, it, {force:!drops}) > 0) {
                    it.left = true;
                    this.addItem(this.groundAt(p.x, p.y, true), it, true);
                }
            }
        },
        
        /*  What item it is, equipped (its kind's role: see ItemKinds.js): 'weapon' (held, and
            it attacks, or digs), 'offhand' (held: a shield), else the part it goes on
            ('chest', 'head'); undefined if it can't be equipped. */
        slotOf: function(it) {return this.itemKind(it).role ?? undefined;},
        
        /*  Whether item it can be thrown (its kind has a thrown attack: see Attacks.js). */
        isThrowable: function(it) {return !!this.itemKind(it).equip?.attacks.thrown;},
        
        /*  What piece p has equipped as slot (see slotOf: 'weapon'), or undefined. */
        equippedIn: function(p, slot) {return this.equipment(p).find(it => this.slotOf(it) === slot);},
        
        /*  Piece p equips what it carries that it can, each where there are slots free for
            it, in order (as an enemy does what its profile gives it; not what doesn't fit
            its size: see Dolls.js), what has room for other things first (breeches before
            the pouch that goes on them); first the best weapon it carries (see bestWeapon:
            Maynard, 12-12), in place of what it holds. */
        equipAll: function(p) {
            // (What it only holds, it can equip: a spear picked up, Maynard, 12-15)
            const best = this.bestWeapon(p);
            if (best && (!best.equipped || best.held)) this._equipIn(p, best);
            // (A copy: what goes on something goes into it)
            const items = [...p.inventory?.items ?? []], room = it => this.itemKind(it).slots ? 0 : 1;
            for (const it of items.sort((a, b) => room(a) - room(b))) {
                if ((it.equipped && !it.held) || !this.slotOf(it) || this.isWornOut(it) || !pkg.Slots.fitsSize(this.itemKind(it).sizes, this.sizeOf(p))) continue;
                const place = this.placeFor(p, it);
                if (place) this.equipAt(p, it, place.slots);
            }
        },
        
        /*  The best weapon piece p carries (in its own inventory) that its stats let it use
            (not outside its hardMin or hardMax: see statMisfit): a weapon over a digging
            tool (a shovel: see Digging.js), then one that fits its stats (within its min
            and max) over one that doesn't, then a bow or sling it has ammo for (it keeps to
            shooting: see weaponDamage), then the one that does the most damage on average,
            the first of those that tie; or null. Of items, if given, not all it carries. */
        bestWeapon: function(p, items = p.inventory?.items ?? []) {
            const rank = it => {
                const kind = this.itemKind(it),
                    types = kind.equip?.attacks?.ranged?.ammo;
                return [kind.tool ? 0 : 1, this.statMisfit(p, it).length ? 0 : 1, types && this.findAmmo(p, types) ? 1 : 0,
                    this.weaponDamage(p, it)];
            };
            let best = null, bestRank = null;
            for (const it of items) {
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
        
        /** @private Item it, which piece p carries, is equipped (see Dolls.placeFor), in
            place of what has to come off for it (a two-handed weapon takes a shield off, a
            shield a two-handed weapon, a weapon the one held: see _equipInto). Returns
            whether there was anywhere for it. */
        _equipIn: function(p, it) {return this._equipInto(p, it, this.placeFor(p, it, true));},
        
        /** @private Item it, which piece p carries, is equipped at place ({slots, off,
            hold}: where it goes, what comes off for it, and whether it's only held there,
            to carry it; see placeFor, equipPlan), what comes off for it moving over to
            where else it can be worn, if there's somewhere free (a quiver from the back
            onto a belt: see moveOverFor; Maynard, 12-16, not a robe for armor, which share
            the body's slots), or put where p
            carries things (see stow: not where it goes), or if there's nowhere, dropped
            (Maynard, 12-15; carried as it is, by one not on the map: given its kit).
            Returns whether there was a place. */
        _equipInto: function(p, it, place) {
            if (!place) return false;
            // (Drawn from a sheath, it goes back in it: Maynard, 12-16, see stowTargets)
            const from = this.findItem(p, it.id)?.holder;
            if (from?.kind !== undefined && this.inventoryLimits(from).equipFactor !== 1) it.sheath = from.id;
            // (Out of what it's in first, if something comes off for it: that may go where it was, a
            // spear on the strap a pike was on; Maynard, 12-29. And if that's what comes off, a sack
            // held in the hand a sword in it goes in, the sword would be dropped with it)
            if (place.off.length && from?.kind !== undefined) this._relocate(p, it, p);
            const avoid = new Set(place.slots.map(s => s.ref)), onMap = this.pieces?.get(p.id) === p;
            for (const x of place.off) {
                const over = this.moveOverFor(p, x, avoid);
                if (over) {
                    this.equipAt(p, x, over);
                } else if (this.detach(p, x, {hands:true, avoid, force:!onMap})) {
                    this.addItem(this.groundAt(p.x, p.y, true), x, true);
                }
            }
            this.equipAt(p, it, place.slots);
            if (place.hold) it.held = true;
            return true;
        },
        
        // ---- Equipping into a slot (Maynard, 12-16: the Ragdoll, dropped on a box) ----
        
        /*  How item it (which piece p carries, or would take to equip) would go into the
            slot ref at: {slots (the slots it would take: see Dolls.placeFor, must), off
            (what would come off for it), hold (whether it would only be held there, to
            carry it: what goes nowhere in a hand but a hand's slot, in place of what's in
            it: Maynard, 12-15, anything can be held)}; or why it can't, 'nowhere' (p has
            no such slot), 'kind' (it doesn't go in that slot), 'slots' (not with what's
            there: see placeFor) or 'there' (it's there already, as it would be). */
        equipPlan: function(p, it, at) {
            const slot = this.slotTable(p).find(s => s.ref === at),
                needs = this.itemKind(it).equipsInto ?? [];
            let plan;
            if (!slot) {
                plan = 'nowhere';
            } else if (needs.some(alts => alts.some(target => pkg.Slots.accepts(slot.id, target)))) {
                plan = this.placeFor(p, it, true, at) ?? 'slots';
            } else if (slot.id === pkg.Slots.HOLD) {
                const there = this.slotUse(p).get(at),
                    off = there && there !== it ? [there] : [];
                plan = off.some(x => this.itemKind(x).innate || this.isCovered(p, x)) ? 'slots' :
                    {slots:[slot], off, hold:true};
            } else {
                plan = 'kind';
            }
            if (typeof plan === 'object' && it.equipped && !!it.held === !!plan.hold &&
                it.at?.length === plan.slots.length && plan.slots.every(s => it.at.includes(s.ref))) {
                plan = 'there';
            }
            return plan;
        },
        
        /** @private The item id piece p would equip into a slot (see equipAtProblem): what
            it carries, or else what it can get at (see Reach.reachItem: on the ground, in a
            chest), which it would take first: {item, found (where it is, if it would take
            it)}; or null. */
        _atItem: function(p, id) {
            if (p?.owner !== 'player') return null;
            const carried = this.findItem(p, id)?.item, found = carried ? null : this.reachItem(p, id);
            return carried ? {item:carried, found:null} : found ? {item:found.item, found} : null;
        },
        
        /*  What it costs piece p to equip item id into a slot (see equipAtProblem): its
            equip cost (see Combat.equipCostOf), and to take it first, the takeCost
            rule's; 0 if there's nothing to equip. */
        equipAtCost: function(p, id) {
            const got = this._atItem(p, id);
            return got ? this.equipCostOf(p, got.item) + (got.found ? this.takeCost(p) : 0) : 0;
        },
        
        /*  Why piece p can't equip item id into the slot ref at (see equipPlan), for its
            equipAtCost: '' if it can, else as equipProblem's ('missing' if it can't get at
            it at all), 'worn' (it's worn on a corpse: unequip it first), why it can't go
            there (see equipPlan), 'covered' (it's worn, and something on it is on
            something else too), or to take it first, 'weight' or 'volume' (the most p can
            carry). What it doesn't carry (on the ground, in a chest) it takes first. */
        equipAtProblem: function(p, id, at) {
            const got = this._atItem(p, id);
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !got ? 'missing' :
                this._equipItemProblem(p, got.item, at, !!got.found) ||
                (!this.canAfford(p, this.equipAtCost(p, id)) ? 'ap' : '');
        },
        
        /** @private Why piece p can't equip count of item it (all of it if not given)
            into the slot at, whatever it costs (see equipAtProblem): with getting, what
            it doesn't carry, which it would get first (taken, or bought: see Trade's
            buyEquipProblem), within the most it can carry; '' if it can. */
        _equipItemProblem: function(p, it, at, getting, count = it.count) {
            const kind = this.itemKind(it);
            let retval, plan, fits;
            if (kind.innate || kind.fluid) {
                retval = 'unequippable';
            } else if (getting && it.equipped) {
                retval = 'worn';
            } else if (typeof (plan = this.equipPlan(p, it, at)) === 'string') {
                retval = plan;
            } else if (!plan.hold && this.statMisfit(p, it, true).length) {
                retval = 'stats';
            } else if (!plan.hold && this.isWornOut(it)) {
                retval = 'worn-out';
            } else if (!plan.hold && !pkg.Slots.fitsSize(kind.sizes, this.sizeOf(p))) {
                retval = 'size';
            } else if (it.equipped && !it.held && this.isCovered(p, it)) {
                retval = 'covered';
            } else if (getting && (fits = this.fitsByLimit(p, it)).weight < count) {
                retval = 'weight';
            } else if (getting && fits.volume < count) {
                retval = 'volume';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  Piece p equips item id into the slot ref at (taking it first, if it doesn't
            carry it), in place of what comes off for it (see _equipInto), for its
            equipAtCost, if it can (see equipAtProblem). Returns whether it did. */
        playerEquipAt: function(p, id, at) {
            // (What it costs, as it is now: once it's taken, there's no take in it)
            const got = this._atItem(p, id), cost = this.equipAtCost(p, id);
            return this.doAction(p, !this.equipAtProblem(p, id, at), () => cost, () => {
                const it = got.found ? this._takeToEquip(p, got.found) : got.item,
                    plan = this.equipPlan(p, it, at);
                this._equipInto(p, it, plan);
                this.fx(p.x, p.y, i18n(plan.hold ? 'fx-hold' : 'fx-equip', this.itemLabel(it)), '--place-ink', {});
            });
        },
        
        /** @private Piece p takes all of the item found (see Reach.reachItem: something it
            can get at, which it doesn't carry) to equip it, carried as it is for now.
            Returns it. */
        _takeToEquip: function(p, found) {
            const moved = this._takeFound(found, found.item.count, true, p);
            delete moved.left;
            this.decayIn(moved, p);
            (p.inventory ??= {items:[]}).items.push(moved);
            this.tidyAround(p);
            return moved;
        },
        
        /** @private Whether piece p would have nowhere to put item it to unequip it (see
            detach; what comes off for something else is dropped, if there's nowhere: see
            _equipIn). */
        _nowhere: function(p, it, unequip) {
            return unequip && p.owner !== undefined && this.stowCount(p, it, {hands:!this.inHand(it)}) < it.count;
        },
        
        /*  Item it isn't equipped (nor held). */
        unequip: function(it) {
            delete it.equipped;
            delete it.held;
            delete it.at;
        },
        
        /*  What a piece wore when it died stays equipped on its corpse (see leaveRemains),
            and has to be unequipped there before it can be taken (see moveProblem: 'worn'),
            for its equip cost, as if it were the corpse's.
            
            The item id that piece p would equip (or with unequip, unequip): what it
            carries (anywhere), or to unequip, what it has equipped, or what's equipped
            anywhere else it can get at (on a corpse); or null. @private */
        _equipItem: function(p, id, unequip) {
            // (Wherever it carries it, Maynard, 12-15: in a pack, say)
            const found = p?.owner === 'player' ? this.findItem(p, id) : null;
            let it = found?.item ?? null;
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
            'unequippable' (it can't be equipped: it goes into no slots), 'equipped' (or
            'unequipped': it already is), 'worn-out' (its condition's unusable: see
            Durability.isWornOut), 'stats' (outside its hardMin or hardMax: see
            statMisfit), 'size' (it doesn't fit a creature its size), 'slots' (it has
            nowhere to equip it: see Dolls.placeFor), 'covered' (to unequip: something on
            it is on something else too, and has to come off first), 'room' (to unequip,
            nowhere to put it: see stow; for what's held, a hand won't do),
            or 'ap' (not the points: see Combat.equipCostOf). Anything else can be held
            (Maynard, 12-15): to equip it is to take it in a free hand, and to unequip it, to
            put it away (see isOn); what can be equipped, but is only held, can be. */
        equipProblem: function(p, id, unequip = false) {
            const it = this._equipItem(p, id, unequip);
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!it) {
                retval = 'missing';
            } else if (this.itemKind(it).innate || this.itemKind(it).fluid) {
                retval = 'unequippable';
            } else if (this.isOn(it) !== unequip) {
                retval = unequip ? 'unequipped' : 'equipped';
            } else if (!unequip && this.slotOf(it) && this.statMisfit(p, it, true).length) {
                retval = 'stats';
            } else if (!unequip && this.slotOf(it) && this.isWornOut(it)) {
                retval = 'worn-out';
            } else if (!unequip && this.slotOf(it) && !pkg.Slots.fitsSize(this.itemKind(it).sizes, this.sizeOf(p))) {
                retval = 'size';
            } else if (!unequip && (this.slotOf(it) ? !this.placeFor(p, it, true) : !this.freeHands(p).length)) {
                retval = 'slots';
            } else if (unequip && this.isCovered(this._wearerOf(p, it), it)) {
                retval = 'covered';
            } else if (this._nowhere(this._wearerOf(p, it), it, unequip)) {
                retval = 'room';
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
        
        /** @private Who has item it (to unequip) equipped: piece p, or what holds it
            (a corpse: see _equipItem). */
        _wearerOf: function(p, it) {
            const top = this.reachItem(p, it.id)?.top;
            if (!top || top.ref === 'piece') return p;
            // (The corpse it's on: what holds it in what p can get at)
            return (top.holder.inventory?.items ?? []).find(x => this.holdsItem(x, it)) ?? p;
        },
        
        /*  Piece p equips item id (in place of what has to come off for it: see
            Dolls.placeFor), or with unequip, unequips it (where its wearer carries things,
            or into what a corpse holds, with what's on it still on it: Maynard, 12-15, see
            Dolls.detach), for
            its kind's equip cost (see Combat.equipCostOf), if it can (see equipProblem).
            Returns whether it did. */
        playerEquip: function(p, id, unequip = false) {
            // (What it costs, as it is now: from a sheath, or back into one, see sheathFor)
            const it = this._equipItem(p, id, unequip), cost = it ? this.equipCostOf(p, it) : 0;
            return this.doAction(p, !this.equipProblem(p, id, unequip), () => cost, () => {
                if (unequip) {
                    this.detach(this._wearerOf(p, it), it);
                } else if (this.slotOf(it)) {
                    this._equipIn(p, it);
                } else {
                    // (In a free hand, to carry it: Maynard, 12-15)
                    const from = this.findItem(p, it.id).holder;
                    from.inventory.items.splice(from.inventory.items.indexOf(it), 1);
                    this.stow(p, it, {hold:true, force:true});
                }
                this.fx(p.x, p.y, i18n(unequip ? 'fx-unequip' : 'fx-equip', this.itemLabel(it)), '--place-ink', {});
            });
        }
    });
})(hc);
