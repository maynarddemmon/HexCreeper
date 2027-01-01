/*  Items and inventories (a module included in Game). An item's kind says what it is, and
    what it can have: see ItemKinds.js.
    
    An item is plain data, saved with the game: {id, kind, count}, count being how many
    there are (a stack: they're one item), and inventory if its kind has one, and name if
    it has its own (a corpse: "goblin corpse"). Item ids are the game's (nextItemId), apart
    from pieces'.
    
    An inventory is {items:[...]}. A holder is what has one: a piece (what it carries), a
    cell's ground (what's on the ground there: GameMap.ground, key -> {x, y, inventory}) or
    an item (what's in it: so inventories nest, a corpse holding a sack holding coins). What
    a holder holds can't come to more than its limits:
        capacity  each stack takes its kind's capacity
        weight    each item's weight, with what's in it
        volume    each item's volume: its kind's, and what's in it times its kind's
                  volumeFactor (1 if not given: a pack's is less, a flask's 0)
    A piece's limits are the carryWeight and carryVolume rules', of its stats, all it
    carries counting in full; it has no capacity of its own: what it carries it wears
    or holds, or carries in what it wears or holds (Maynard, 12-15: see
    Equipment.stow). A cell's are the groundCapacity, groundWeight and groundVolume rules';
    an item's, its kind's. Some things are put in whatever the limits (force): what a
    piece had when it died goes into its corpse, and the corpse onto the ground.
    
    When a piece dies it leaves its remains on its cell: its species' corpse (an item kind:
    "corpse" if it doesn't say), holding all it had, named for it (see leaveRemains). A
    species whose corpse is "none" leaves nothing of itself, only what it had.
    
    Gold is an item (ITEM_GOLD, gold coins): the tile generators leave piles of it on the
    ground, the fallen carry it, chests hold it; any piece of yours picks it up (see
    Collect.js), and shops and adventurers for hire take it. Your gold is all your
    pieces carry (see goldHeld); what they've found (Game.goldFound) is all the gold that's
    gone into what they carry from anywhere else (the ground, a corpse, a chest), but what
    one of them left there (see Reach._move, Collect.collectOnce), spent or not.
    
    What a piece of yours can get at, and taking, dropping and transferring things: see
    Reach.js. Equipping: Equipment.js. Eating and drinking: Eating.js. Fluid sources,
    filling and pouring: Flasks.js. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {
            itemKinds:{DEFAULT_CORPSE, NO_CORPSE}, GROUND_ICONS, STATS, ITEM_GOLD, approach, formatVolume, rollBetween
        } = pkg,
        
        // The weight of a load of the most that can be carried, and whether it's more than can
        // be, by weight or volume (see weighLoad)
        shareOf = ({totals, limits}) => limits.weight > 0 ? totals.weight / limits.weight : totals.weight > 0 ? Infinity : 0,
        isOver = ({totals, limits}) => totals.weight > limits.weight || totals.volume > limits.volume,
        
        // The icon in an inventory of what has none of its own (see inventoryIcon)
        NO_INVENTORY_ICON = 'package',
        
        // The limits of what holds nothing
        NO_ROOM = {capacity:0, weight:0, volume:0},
        
        // How many of something weighing (or taking) each, whose limit leaves room, fit.
        howMany = (room, each) => each > 0 ? Math.floor(room / each + 1e-9) : Infinity;
    
    pkg.Items = new JS.Module('Items', {
        extend:pkg.itemKinds, // (what the data's items are checked and read with)
        
        /*  The order to list holder's items in: what's equipped (that its piece wears, or
            wore, on a corpse) first, then by their kinds' categories (see
            defineCategories; those without one last), each in the order they're in.
            Each {item, group}: 'equipped', its category, or '' (none). */
        inventoryOrder: function(holder) {
            const categories = pkg.Items.categories(),
                rank = g => g === 'equipped' ? -1 : (i => i < 0 ? categories.length : i)(categories.indexOf(g));
            return (holder.inventory?.items ?? [])
                .map(item => ({item, group:item.equipped ? 'equipped' : this.itemKind(item).category ?? ''}))
                .sort((a, b) => rank(a.group) - rank(b.group));
        },
        
        /*  The name of item it's icon in an inventory and the Ragdoll (Maynard, 12-16: an
            SVG in ICON_DIR): its kind's, its category's or subcategory's if it hasn't its
            own (see defineCategories), or a box, for none. */
        inventoryIcon: function(it) {return this.itemKind(it).inventoryIcon ?? NO_INVENTORY_ICON;},
        
        // ---- Items ----
        /*  Item it's kind (the fallback's properties, named for its kind, if that isn't known). */
        itemKind: function(it) {
            return pkg.items.get(it.kind) ?? {...pkg.items.fallback, id:it.kind, name:it.kind, description:'', plural:it.kind};
        },
        
        /*  A new item of the kind with id kind, count of them, holding nothing. (More than
            a stack is made into stacks when it's put somewhere: see addItem.) It starts to
            decay, if its kind does, or, made from item like (part of a stack), decays when
            that does (see Decayable.js). Of a fluid or a mix, it's a liquid of count
            milliliters of it (see Liquids.makeLiquid). */
        makeItem: function(kind, count = 1, like = null) {
            if (kind !== pkg.liquids.LIQUID && pkg.liquids.isLiquidId(kind)) return this.makeLiquid(kind, count);
            const it = {id:this.nextItemId++, kind, count};
            if (this.itemKind(it).inventory) it.inventory = {items:[]};
            this.makeParts(it);
            if (this.itemKind(it).autocollect) it.autocollect = true; // (see Collect.js)
            if (like) {
                if (like.hide !== undefined && like.kind === kind) it.hide = like.hide;
                this.keepDecay(like, it);
            } else {
                this.startDecay(it);
            }
            return it;
        },
        
        /*  What item it, someone's remains (remainsOf: {name} or {species}), is called, by
            its kind: "corpse of Tess", "goblin bones"; or undefined (its kind's name). */
        remainsName: function(it) {
            const r = it.remainsOf, kindName = this.itemKind(it).name;
            return r?.name ? i18n('item-remains-of', r.name, kindName) :
                r?.species ? i18n('item-remains', r.species, kindName) : undefined;
        },
        
        /*  What item it is called: its own name, or its kind's (its plural for more
            than one); "butchered" if it's been (see SkillUses.js, Butchering). */
        itemName: function(it) {
            const k = this.itemKind(it),
                // (And how well it's made, "fine long sword", and what of, "ogre skin gloves": see
                // Quality.js, Hides.js)
                name = it.name ?? (this.isLiquid(it) ? this.liquidName(it) : this.qualityName(it, this.hideName(it, it.count === 1 ? k.name : k.plural)));
            // (What it's soaked with: "rag (wet)", "3 sponges (oily)": see Absorbents.js;
            // its condition, "long sword (fair)": see Durability.js;
            // and a lamp, "lantern (off)": see Lamps.js)
            const tags = [it.off ? i18n('item-off') : null, this.cookTag(it), this.soakAdjective(it), this.conditionTag(it),
                it.keen ? i18n('item-keen') : null, it.special ? i18n('item-special') : null].filter(Boolean),
                called = it.butchered ? i18n('item-butchered', name) : name;
            return tags.length ? i18n('item-soaked', called, tags.join(', ')) : called;
        },
        
        /*  Item it in words, as count of it (all of it if not given): "dagger", "12 gold
            coins", "0.25 L water" (a fluid: its volume). */
        itemLabel: function(it, count = it.count) {
            const name = this.itemName({...it, count});
            return this.itemKind(it).fluid ? i18n('item-fluid', formatVolume(this.itemKind(it).volume * count), name) :
                count > 1 ? i18n('item-count', count, name) : name;
        },
        
        /*  What item it weighs, in grams: its kind's weight, times how many (a liquid's,
            its fluids': see Liquids.liquidWeight), what's in it, and what it's soaked with
            (see Absorbents.js). */
        itemWeight: function(it) {
            const inside = (it.inventory?.items ?? []).reduce((n, i) => n + this.itemWeight(i), 0) +
                (it.soaked ? this.liquidWeight({parts:it.soaked}) : 0);
            return (this.isLiquid(it) ? this.liquidWeight(it) : this.itemKind(it).weight * it.count) + inside;
        },
        
        /*  Item it's volume, in cubic centimeters: its kind's, times how many, and what's
            in it (or on it) times its kind's volumeFactor (Maynard, 12-15: what's in a
            pack counts for less, packed; a flask's doesn't change). Packed (in something
            that packs, see packsItems), a container that packs (a sack in a backpack) packs
            nothing more: what's in it counts in full, as it does for what it's in (Maynard,
            12-20: so packing doesn't compound, a sack's half of a pack's quarter; a flask's
            0 stays, its own volume allowing for what's in it). */
        itemVolume: function(it, packed = false) {
            const kind = this.itemKind(it),
                factor = kind.inventory?.volumeFactor ?? 1,
                packs = factor > 0 && factor < 1,
                inside = (it.inventory?.items ?? []).reduce((n, i) => n + this.itemVolume(i, packed || packs), 0);
            return kind.volume * it.count + (inside && (packed && packs ? 1 : factor) * inside);
        },
        
        /*  Whether what's in holder is packed (see itemVolume): it's an item whose
            volumeFactor packs (between 0 and 1: a backpack, a sack, a pocket; not a flask's
            0); not a piece, a fixture or the ground (Maynard, 12-20). */
        packsItems: function(holder) {
            const factor = holder?.kind !== undefined ? this.itemKind(holder).inventory?.volumeFactor ?? 1 : 1;
            return factor > 0 && factor < 1;
        },
        
        /*  Whether item b can go in item a's stack (decaying near enough together: see
            Decayable.decayStacks; soaked so they're called the same, their liquid pooled:
            see Absorbents.js; of the same hide: see Hides.js). (Two liquids mix instead: see
            addItem.) */
        stacksWith: function(a, b) {
            return a.kind === b.kind && !this.isLiquid(a) && this.itemKind(a).stack > 1 && a.name === undefined && b.name === undefined && a.hide === b.hide &&
                !a.equipped && !b.equipped && !a.cooking && !b.cooking && this.decayStacks(a, b) && this.soakAdjective(a) === this.soakAdjective(b);
        },
        
        /*  Whether item it is target, or holds it (at any depth). */
        holdsItem: function(it, target) {
            return it === target || (it.inventory?.items ?? []).some(i => this.holdsItem(i, target));
        },
        
        // ---- Inventories ----
        /*  The most holder (a piece, a cell's ground, a fixture or an item) can hold:
            {capacity, weight, volume}; a piece no capacity of its own (see stow), and more
            with a trait for it (see Traits.js, carry). */
        inventoryLimits: function(holder) {
            let limits;
            if (holder.kind !== undefined) {
                limits = this.itemKind(holder).inventory ?? NO_ROOM;
            } else if (holder.subtype !== undefined) {
                limits = this.fixtureType(holder).inventory ?? NO_ROOM;
            } else if (holder.owner !== undefined) {
                const vars = this.statVars(holder),
                    carry = this.traitTimes(holder, 'carry'),
                    limit = (id, v = vars) => Math.max(0, this.rule(id, v) * carry) || 0;
                limits = {
                    capacity:Infinity,
                    weight:limit('carryWeight'),
                    volume:limit('carryVolume')
                };
            } else {
                const rules = this.gameMap.rules;
                limits = {capacity:rules.groundCapacity, weight:rules.groundWeight, volume:rules.groundVolume};
            }
            return limits;
        },
        
        /*  What holder holds comes to: {capacity, weight, volume} (see above): all of it
            in full (Maynard, 12-15: what a piece wears too); a piece's capacity, what it
            holds in its hands (see stow). */
        inventoryTotals: function(holder) {
            const totals = {capacity:0, weight:0, volume:0},
                worn = holder.owner !== undefined;
            for (const it of holder.inventory?.items ?? []) {
                // (What's on an item isn't in it: Maynard, 12-15, see Dolls.attachedTo)
                if (holder.kind !== undefined && it.at) continue;
                totals.capacity += this.itemKind(it).capacity;
                totals.weight += worn ? this.carriedWeight(holder, it) : this.itemWeight(it);
                totals.volume += this.itemVolume(it, this.packsItems(holder));
            }
            return totals;
        },
        
        /*  What item it, carried by piece p itself, weighs on it: its weight, and if it's
            worn (all but a weapon and what's to throw: armor, a shield) and p's stats are
            outside its hardMin or hardMax (see statMisfit: it's too weak for it now, say),
            the misfitWeight rule's times that. */
        carriedWeight: function(p, it) {
            const weight = this.itemWeight(it);
            return it.equipped && this.isWornMisfit(p, it) ? weight * this.gameMap.rules.misfitWeight : weight;
        },
        
        /*  The entry of pick (see parseItemList: [{when, entry}]) that's for a piece whose
            stats are vars (null for none: only an entry that's always): the first whose
            when holds, or null. */
        pickEntry: function(pick, vars) {
            return pick.find(({when}) => when === null || (vars && pkg.attrs.evaluate(when, pkg.STAT_VARS, vars) > 0))?.entry ?? null;
        },
        
        /*  Whether piece p (yours) has item it equipped with its stats outside its hardMin
            or hardMax (see statMisfit): it stays on, but if it's a weapon, it can't attack
            with it (see isUnusable), and if it's worn, it weighs more (see
            carriedWeight). */
        isHardMisfit: function(p, it) {
            return p.owner === 'player' && !!it?.equipped && this.statMisfit(p, it, true).length > 0;
        },
        isWornMisfit: function(p, it) {
            return !!it && !it.held && this.slotOf(it) !== 'weapon' && this.isHardMisfit(p, it);
        },
        isUnusable: function(p, it) {
            return !!it && this.slotOf(it) === 'weapon' && this.isHardMisfit(p, it);
        },
        
        // ---- Encumbrance ----
        // How much a piece of yours carries weighs on it: the weight it carries, of the
        // most it can (see inventoryLimits; volume doesn't encumber). Low (up to the
        // lowerEncumbrance rule's %), its stats get the unencumberedStats rule; high (from
        // upperEncumbrance), encumberedStats (see encumbranceStats). Its action point
        // recovery is as ever between them, more the less it carries below, less the more
        // above (see encumbranceAPRecoveryFactor, Combat.apRecovery). Carrying more than it
        // can, by weight or volume (as it can, once it unequips something, or its str or
        // con is down), it's overloaded: it can't move (see Movement.js), but it can do
        // anything else, to put it right; its encumbrance is high, all the more.
        
        /*  How encumbered piece p is: the weight it carries over the most it can (1 for all
            it can; more, overloaded), or null if it isn't yours. */
        encumbrance: function(p) {return p?.owner === 'player' ? shareOf(this.weighLoad(p)) : null;},
        
        /*  Whether piece p (yours) carries more than it can, by weight or volume. */
        isOverloaded: function(p) {return p?.owner === 'player' && isOver(this.weighLoad(p));},
        
        /*  What piece p carries, and the most it can: {totals, limits} (see
            inventoryTotals, inventoryLimits), with its stats as they'd be without what its
            load does to them (see encumbranceStats): what it carries weighs as much with a
            stat its load takes off as without it (a misfit by it isn't weighed double),
            and the most it can carry doesn't go by its load. */
        weighLoad: function(p) {
            const was = this._weighingLoad;
            this._weighingLoad = true;
            try {
                return {totals:this.inventoryTotals(p), limits:this.inventoryLimits(p)};
            } finally {
                this._weighingLoad = was;
            }
        },
        
        /*  Piece p's encumbrance, in a word: 'over' (overloaded), 'high' (from
            upperEncumbrance), 'low' (up to lowerEncumbrance), 'mid', or null (not yours). */
        encumbranceLevel: function(p) {
            if (p?.owner !== 'player') return null;
            const load = this.weighLoad(p), share = shareOf(load), {lowerEncumbrance, upperEncumbrance} = this.gameMap.rules;
            return isOver(load) ? 'over' : share >= upperEncumbrance / 100 ? 'high' : share <= lowerEncumbrance / 100 ? 'low' : 'mid';
        },
        
        /*  What piece p's action point recovery is times, for its encumbrance: 1 from the
            lowerEncumbrance rule's % to upperEncumbrance's; below, rising to
            unencumberedAPRecovery carrying nothing; above, falling to encumberedAPRecovery
            at all it can carry (and more). Each tail hardly moves near its boundary and
            most near its end: t into it (0 at the boundary, 1 at its end), it's gone
                1 - approach(0, 1, k * (1 - t)) / approach(0, 1, k)
            of the way (hc.approach from the end in; k the encumbranceAPRecoveryCurve rule,
            2: a quarter of the way halfway; 0, a straight line). */
        encumbranceAPRecoveryFactor: function(p) {
            const e = this.encumbrance(p),
                r = this.gameMap.rules,
                lower = r.lowerEncumbrance / 100,
                upper = r.upperEncumbrance / 100,
                k = Math.max(0, r.encumbranceAPRecoveryCurve) || 0,
                along = t => k > 0 ? 1 - approach(0, 1, k * (1 - t)) / approach(0, 1, k) : t;
            if (e === null) return 1;
            if (e < lower) return 1 + (r.unencumberedAPRecovery - 1) * along(1 - e / lower);
            if (e > upper) {
                return 1 + (r.encumberedAPRecovery - 1) * along(upper < 1 ? Math.min(1, (e - upper) / (1 - upper)) : 1);
            }
            return 1;
        },
        
        /*  What piece p's encumbrance does to each of its stats: {stat:n}, the
            unencumberedStats rule's (low) or encumberedStats' (high or overloaded), of its
            level and its own stats; all 0 in the middle, or if it isn't yours. Nothing
            (null) while its load's being weighed (see weighLoad). */
        encumbranceStats: function(p) {
            if (this._weighingLoad) return null;
            const level = this.encumbranceLevel(p),
                rule = level === 'low' ? 'unencumberedStats' :
                    level === 'high' || level === 'over' ? 'encumberedStats' : null,
                vars = {level:p.level, ...p.stats},
                table = rule ? this.ruleTable(rule, vars) : {};
            return Object.fromEntries(STATS.map(s => [s, table[s] || 0]));
        },
        
        /*  Whether piece p's encumbrance does anything now (see encumbranceStats,
            encumbranceAPRecoveryFactor), overloaded always. */
        encumbranceDoes: function(p) {
            const level = this.encumbranceLevel(p);
            if (level === 'over') return true;
            const stats = Object.values(this.encumbranceStats(p) ?? {});
            return level !== null && level !== 'mid' &&
                (this.encumbranceAPRecoveryFactor(p) !== 1 || stats.some(n => n));
        },
        
        /*  How many of item it would fit in holder (from 0 to its count): stacks of its
            kind there take what they have room for, and the rest need new stacks. */
        fitCount: function(holder, it) {
            return Math.min(it.count, ...Object.values(this.fitsByLimit(holder, it)));
        },
        
        /*  The liquid holder holds (it holds fluids, and there's one in it), or null. */
        liquidIn: function(holder) {
            return this.inventoryLimits(holder).fluids ?
                (holder.inventory?.items ?? []).find(i => this.isLiquid(i)) ?? null : null;
        },
        
        /** @private Whether item it would join what's in holder rather than go in beside it
            (see Liquids.js): a liquid, or something that dissolves, into a liquid there. */
        _joins: function(holder, it) {
            return !!this.liquidIn(holder) && (this.isLiquid(it) || !!this.itemKind(it).dissolves);
        },
        
        /*  Item it gets its kind's parts (Maynard, 12-15: see ItemKinds.js, parts), each in it,
            equipped into the first of its slots free for it (see Dolls.js); none, if
            there's no slot for it. */
        makeParts: function(it) {
            const kind = this.itemKind(it);
            if (!kind.parts?.length) return;
            const made = {inventory:{items:[]}};
            this.rollItems(made, kind.parts, this.rngFor('parts', it.id));
            const slots = pkg.Slots.itemSlots(kind, 'item:' + it.id), taken = new Set();
            for (const part of made.inventory.items) {
                const into = pkg.Slots.fit(this.itemKind(part).equipsInto ?? [], slots.filter(s => !taken.has(s.ref)));
                if (!into) continue;
                for (const s of into) taken.add(s.ref);
                part.equipped = true;
                part.at = into.map(s => s.ref);
                (it.inventory ??= {items:[]}).items.push(part);
            }
        },
        
        /*  What item it will melt to in holder (Maynard, 12-22: ice in a flask), a liquid
            ({kind, parts}) of so much of its decay's into: something that decays to a fluid
            in what holds fluids (see Decayable.decaysIn, which goes in beside the liquid
            there, if any, till it does); null if it won't. */
        meltsTo: function(it, holder) {
            const {decay} = this.itemKind(it),
                fluid = decay?.into ? pkg.items.get(decay.into) : null;
            return fluid?.fluid && !fluid.loose && this.inventoryLimits(holder).fluids && this.decaysIn(decay, holder) ?
                {kind:pkg.liquids.LIQUID, parts:{[decay.into]:this.itemVolume(it) * decay.share}} : null;
        },
        
        /** @private Whether holder is something things are put in (an item, a chest), not a
            piece or a cell's ground. */
        _isInside: holder => holder.kind !== undefined || holder.subtype !== undefined,
        
        /** @private Why item it can't go in holder whatever its limits: 'lit' (it's burning),
            'kind' (holder
            takes only some things, and it isn't one: see ItemKinds.js, inventory), 'bulky' (it's
            too bulky for a pack, a sack or the like: see ItemKinds.js; Maynard, 12-29), 'fluid' (it's a
            liquid, and holder doesn't hold fluids), 'solid' (holder holds only fluids, and
            it isn't a liquid, nor something that dissolves in the one there, nor melts:
            see meltsTo), or why it can't be in or join the liquid there, or what's to melt
            there (see Liquids.mixProblem: 'unmixable', or a
            trait holder doesn't withstand, 'hot'), or ''. */
        _misfit: function(holder, it) {
            const k = this.itemKind(it),
                limits = this.inventoryLimits(holder),
                there = this.liquidIn(holder);
            let retval = '';
            // (A liquid's by its main fluid, Maynard, 12-15: blood with a little alcohol in it
            // is blood)
            const main = this.isLiquid(it) ? this.mainFluid(it) : null,
                of = main ? pkg.items.get(main) ?? {id:main} : k;
            // (A lamp takes what it burns, and nothing else: Maynard, 12-23, see Lamps.js)
            // (Nor does what leaks take any more: worn out, see Durability.js)
            if (main && holder.kind !== undefined && limits.fluids && this.isWornOut(holder)) return 'leaks';
            // (Nor does anything take a burning torch: Maynard, 12-23, see Lighting.js)
            if (k.lit && this._isInside(holder)) return 'lit';
            const {burns = null} = holder.kind !== undefined ? this.itemKind(holder) : {};
            if (burns && (!main || Object.keys(it.parts).some(f => f !== burns.fluid))) {
                retval = 'kind';
            } else if (limits.only && !limits.only.some(id => id === of.id || id === of.category || id === of.subcategory || (id === 'bulky' && of.bulky) || (main && this.isMixOf(it, id)))) {
                retval = 'kind';
            } else if (k.bulky && !limits.only && holder.kind !== undefined && this.itemKind(holder).category !== 'remains') {
                retval = 'bulky';
            } else if (k.fluid && !limits.fluids) {
                retval = 'fluid';
            } else if (!k.fluid && limits.fluids) {
                const melted = this.meltsTo(it, holder);
                retval = melted || (k.dissolves && there) ? this.mixProblem(there, melted ?? it, limits.withstands ?? []) : 'solid';
            } else if (k.fluid) {
                const melting = (holder.inventory?.items ?? []).map(i => this.meltsTo(i, holder)).find(Boolean);
                retval = this.mixProblem(there, it, limits.withstands ?? []) ||
                    (melting ? this.mixProblem(melting, it, limits.withstands ?? []) : '');
            }
            return retval;
        },
        
        /*  How many of item it fit in holder, by each limit: {capacity, weight, volume}.
            None, if it would go in itself, or can't (see _misfit). What joins the liquid
            there (see _joins), or goes in what holds fluids at all (its liquid, and what's to
            melt there), takes no more capacity. In a piece, by capacity, as many as
            it has room for in what it wears or holds, or hands for (Maynard, 12-15: see
            stowCount). (See fitCount, for how many fit.) */
        fitsByLimit: function(holder, it) {
            const k = this.itemKind(it),
                limits = this.inventoryLimits(holder),
                totals = this.inventoryTotals(holder),
                each = this.itemWeight(it) / it.count,
                bulk = this.itemVolume(it, this.packsItems(holder)) / it.count,
                piece = holder.owner !== undefined && holder.kind === undefined,
                joins = this._joins(holder, it),
                room = (holder.inventory?.items ?? []).filter(i => this.stacksWith(i, it))
                    .reduce((n, i) => n + k.stack - i.count, 0),
                loop = holder.kind !== undefined && this.holdsItem(it, holder);
            return loop || this._misfit(holder, it) ? {capacity:0, weight:0, volume:0} : {
                capacity:piece ? this.stowCount(holder, it) :
                    joins || limits.fluids ? Infinity : room + howMany(limits.capacity - totals.capacity, k.capacity) * k.stack,
                weight:howMany(limits.weight - totals.weight, each),
                volume:howMany(limits.volume - totals.volume, bulk)
            };
        },
        
        /*  How many of item it holders, each in the last (your piece, its pack, a sack in
            that: it goes in the sack), have room for by weight and volume: {weight, volume}.
            One that has it already has room for it, and what's on an item (its pockets) isn't
            in it. */
        fitsIn: function(holders, it) {
            const out = {weight:Infinity, volume:Infinity};
            holders.forEach((holder, i) => {
                const within = holders.slice(i + 1);
                if (this.holdsItem(holder, it) || (holder.kind !== undefined && within[0]?.at)) return;
                // (Packed once, whatever's in what: see itemVolume)
                let packed = this.packsItems(holder), share = 1;
                for (const x of within) {
                    const packs = this.packsItems(x);
                    share *= packed && packs ? 1 : this.itemKind(x).inventory?.volumeFactor ?? 1;
                    packed ||= packs;
                }
                const limits = this.inventoryLimits(holder), totals = this.inventoryTotals(holder);
                out.weight = Math.min(out.weight, howMany(limits.weight - totals.weight, this.itemWeight(it) / it.count));
                out.volume = Math.min(out.volume, howMany(limits.volume - totals.volume, share * this.itemVolume(it, packed) / it.count));
            });
            return out;
        },
        
        /*  Why count of item it (all of it if not given) can't go in holder: '' if it can,
            else 'loop' (it would go in itself), why it can't whatever the limits (see
            _misfit: 'bulky', 'fluid', 'solid', 'unmixable', or a trait such as 'hot'), or
            'capacity', 'weight' or 'volume' (the first limit it's over); for a piece with
            nowhere for it, 'bulky' if that's why. */
        addProblem: function(holder, it, count = it.count) {
            const fits = this.fitsByLimit(holder, it),
                over = ['capacity', 'weight', 'volume'].find(limit => fits[limit] < count) ?? '';
            return holder.kind !== undefined && this.holdsItem(it, holder) ? 'loop' :
                this._misfit(holder, it) || (over === 'capacity' && holder.owner !== undefined && this.itemKind(it).bulky ? 'bulky' : over);
        },
        
        /*  Puts item it (all of it) in holder, if it fits (or whatever its limits, with
            force: but never in itself). Stacks of its kind there take what they have room
            for, the rest making new stacks (it, and more if it's more than a stack). A
            liquid, or something that dissolves, joins the liquid there (see _joins), used
            up. (Into a piece, as it is: see putItem, for where it carries things.) Returns
            why it couldn't (see addProblem), or '' if it did. */
        addItem: function(holder, it, force = false) {
            this.rememberGround(holder);
            const loop = holder.kind !== undefined && this.holdsItem(it, holder),
                problem = force ? (loop ? 'loop' : '') : this.addProblem(holder, it);
            if (!problem && this._joins(holder, it)) {
                this.mixInto(this.liquidIn(holder), it);
            } else if (!problem) {
                const k = this.itemKind(it),
                    items = (holder.inventory ??= {items:[]}).items;
                let left = it.count;
                // (A burning torch, put in something all the same, goes out)
                if (k.lit && this._isInside(holder)) this.snuff(it);
                this.decayIn(it, holder); // (its countdown pauses or goes on there: see Decayable.js)
                for (const i of items) {
                    if (left > 0 && this.stacksWith(i, it) && i.count < k.stack) {
                        const n = Math.min(left, k.stack - i.count);
                        this.joinStack(holder, i, it, n, left);
                        left -= n;
                    }
                }
                let next = it;
                while (left > 0) {
                    next.count = Math.min(left, k.stack);
                    left -= next.count;
                    items.push(next);
                    if (left > 0) {
                        // (Each stack with its share of what they're soaked with)
                        const more = this.makeItem(it.kind, left, it);
                        this.moveSoaked(next, more, left, next.count + left);
                        next = more;
                    }
                }
            }
            return problem;
        },
        
        /*  N of item it (all of it, if not given; of: as many as it stands for, if not its
            count) join stack, which is in holder, whatever its room: what they're soaked with
            pooled (see Absorbents.js), to decay when the sooner of the two would there (see
            Decayable.js). (What becomes of it is the caller's to see to.) */
        joinStack: function(holder, stack, it, n = it.count, of = it.count) {
            this.decayIn(it, holder);
            this.moveSoaked(it, stack, n, of);
            stack.count += n;
            this.soonerDecay(stack, it);
        },
        
        /*  Takes count of item it (all of it if not given) out of holder: it, or for some
            of a stack, a new item of them (of a liquid, so many milliliters of each of its
            fluids: see Liquids.splitLiquid; of what a stack is soaked with, their share: see
            Absorbents.js). */
        takeOut: function(holder, it, count = it.count) {
            this.rememberGround(holder);
            const items = holder.inventory.items;
            let retval = it;
            if (count < it.count && this.isLiquid(it)) {
                retval = this.splitLiquid(it, count);
            } else if (count < it.count) {
                retval = this.makeItem(it.kind, count, it);
                this.moveSoaked(it, retval, count);
                it.count -= count;
            } else {
                items.splice(items.indexOf(it), 1);
                delete it.cooking; // (off the fire: see Cooking.js)
                // (What it was in no longer collects its kind, with none left; it does, itself:
                // see Collect.js, and useUp there, for what's used)
                if (holder.collects?.includes(it.kind) && !items.some(i => i.kind === it.kind)) {
                    it.autocollect = true;
                    this.forgetCollecting(holder, it.kind);
                }
            }
            return retval;
        },
        
        /*  Item id, wherever it is in holder (at any depth): {item, holder} (holder being
            what holds it directly), or null. */
        findItem: function(holder, id) {
            let retval = null;
            for (const it of holder.inventory?.items ?? []) {
                retval = it.id === id ? {item:it, holder} : this.findItem(it, id);
                if (retval) break;
            }
            return retval;
        },
        
        /*  The items item it is in, in holder, the outermost first (a pack, then the sack in
            it), or null if holder hasn't got it. */
        itemsRound: function(holder, it) {
            for (const x of holder.inventory?.items ?? []) {
                if (x === it) return [];
                const within = this.itemsRound(x, it);
                if (within) return [x, ...within];
            }
            return null;
        },
        
        /*  How many items of the kind with id kind holder holds (at any depth): of a
            fluid, how many milliliters of it there are in its liquids. With hide (an id, or
            null for none), only those of it (see Hides.js). */
        countOf: function(holder, kind, hide) {
            return kind !== pkg.liquids.LIQUID && pkg.items.get(kind)?.fluid ? this.fluidIn(holder, kind) : (holder.inventory?.items ?? [])
                .reduce((n, it) => n + (it.kind === kind && (hide === undefined || (it.hide ?? null) === hide) ? it.count : 0) + this.countOf(it, kind, hide), 0);
        },
        
        /*  Takes up to n items of the kind with id kind out of holder (at any depth, what
            it holds directly first), used by piece by (see Collect.useUp); with hide, only
            those of it (see countOf). Returns how many it took. */
        removeKind: function(holder, kind, n, by = holder, hide = undefined) {
            let taken = 0;
            for (const it of [...holder.inventory?.items ?? []]) {
                if (taken < n && it.kind === kind && (hide === undefined || (it.hide ?? null) === hide)) {
                    const m = Math.min(n - taken, it.count);
                    this.useUp(by, holder, it, m);
                    taken += m;
                }
            }
            for (const it of holder.inventory?.items ?? []) {
                if (taken < n) taken += this.removeKind(it, kind, n - taken, by, hide);
            }
            return taken;
        },
        
        /*  Takes up to n items of the kind with id kind from piece p, to hand to somebody:
            those it carries in something first, then those in its hands, or on it. What's in
            them, but a liquid, p keeps (what it can't carry at its feet). Returns how many it
            took. */
        takeFrom: function(p, kind, n) {
            const found = [];
            let taken = 0;
            // (Those in others of the kind before those they're in)
            this.eachItem(p, (it, holder) => {if (it.kind === kind) found.unshift({it, holder});});
            for (const {it, holder} of found.sort((a, b) => (a.holder === p) - (b.holder === p))) {
                const got = taken < n ? this.useUp(p, holder, it, Math.min(n - taken, it.count)) : null;
                taken += got?.count ?? 0;
                for (const inner of got?.inventory?.items ?? []) if (!this.isLiquid(inner)) this.giveItem(p, inner);
            }
            return taken;
        },
        
        /*  Puts in holder (whatever its limits) the items a list of them (see
            parseItemList) gives, how many of each rolled by rng, with what's in them; what
            is well made (see Quality.js) by its entry's quality, else quality ([[id, %]]);
            what wears (see Durability.js) at its entry's durability, else worn ([min, max]),
            else perfect (each rolled on its own). A pick gives its first entry whose when
            holds for holder's stats as they are now (a piece's: see Needs.statVars), or
            that's always; with none, nothing (see pickEntry). A oneOf gives one of its
            entries, rolled by rng. */
        rollItems: function(holder, list, rng, worn = null, quality = null) {
            if (list.some(e => e.pick || e.oneOf)) {
                const vars = holder.stats ? this.statVars(holder) : null;
                list = list.flatMap(e => e.pick ? [this.pickEntry(e.pick, vars)].filter(Boolean) :
                    !e.oneOf ? [e] : e.chance !== undefined && rng() * 100 >= e.chance ? [] :
                        [e.oneOf[Math.floor(rng() * e.oneOf.length)]]);
                // (A pick may give a pick, or a oneOf)
                return this.rollItems(holder, list, rng, worn, quality);
            }
            const wearIn = (it, range) => {
                // (Not what only fire wears: a flask)
                if (range && this.isDurable(it) && this.itemKind(it).durability.chance > 0) {
                    this.setDurability(it, rollBetween(...range, this.rngFor('durability', it.id)));
                }
                return it;
            };
            // (Its entry's grade, else quality's: see Quality.js)
            const made = (it, own) => this.rollQuality(it, own ?? quality);
            for (const {kind, count:[min, max], contents, chance, durability, quality:own} of list) {
                // (Only one with a chance rolls for it, so the rest roll as they did)
                if (chance !== undefined && rng() * 100 >= chance) continue;
                const n = rollBetween(min, max, rng);
                if (contents.length) {
                    // Each its own, with what's in it
                    for (let i = 0; i < n; i++) {
                        const it = made(wearIn(this.makeItem(kind), durability ?? worn), own);
                        this.rollItems(it, contents, rng, worn, quality);
                        this.addItem(holder, it, true);
                    }
                } else if (n > 0) {
                    const it = this.makeItem(kind, n);
                    if (this.isDurable(it)) {
                        // (Each its own: what wears doesn't stack)
                        for (let i = 1; i < n; i++) this.addItem(holder, made(wearIn(this.makeItem(kind), durability ?? worn), own), true);
                        it.count = 1;
                    }
                    this.addItem(holder, made(wearIn(it, durability ?? worn), own), true);
                }
            }
        },
        
        // ---- The ground ----
        /*  What items (on a cell's ground) are drawn as there (Maynard, 12-13; see each
            kind's groundIcon, RenderCells.drawGround): {icons:[{shape, position, picture,
            marks:[{size, color, sprite}], piles}], plain}. What has the same shape is drawn
            together, whatever its kind (coins of any metal in one stack), what has none
            with what has the same sprite; each shape in GROUND_ICONS's order, then the
            rest as they come. Where (position), and the one picture for all of them if
            there is one, are those of the kind there's most of among them: picture,
            {path, size, color}, its sprite's path for how many there are all told (see
            groundIcon), or null. marks are as many as groundIconCount of how many there
            are, the biggest first, each its own kind's size, color and sprite (a path, or
            null): what's drawn without the picture, or till it's loaded. piles: what
            there's of each material among them, [{material (a material, or null for
            none), volume (mL)}], the most first (the pyramids: Maynard, 12-13). flat: what
            has no groundIcon, by its inventory icon (Maynard, 12-18: drawn lying flat, a
            stack of them, see RenderCells.planGround), [{icon (its name), count (how many
            there are all told), marks (how many the stack draws: groundIconCount of
            count)}], the most first (by count, then as they come). plain: whether
            anything there has neither (a fluid, what's innate) and is drawn as the
            diamond. */
        groundIcons: function(items) {
            const groups = new Map(), flats = new Map();
            let plain = false;
            for (const it of items) {
                const kind = this.itemKind(it), icon = kind.groundIcon;
                if (icon) {
                    const key = icon.shape ?? JSON.stringify(icon.sprite);
                    groups.set(key, [...groups.get(key) ?? [], {icon, kind, count:it.count}]);
                } else if (!kind.fluid && !kind.innate) {
                    const name = this.inventoryIcon(it);
                    flats.set(name, (flats.get(name) ?? 0) + it.count);
                } else {
                    plain = true;
                }
            }
            const keys = [...GROUND_ICONS.filter(shape => groups.has(shape)),
                ...[...groups.keys()].filter(k => !GROUND_ICONS.includes(k))];
            const icons = keys.map(key => {
                const all = groups.get(key),
                    total = all.reduce((t, e) => t + e.count, 0),
                    piles = new Map(),
                    // (How many of each kind, by its icon: the one with the most, the first if
                    // it's a tie)
                    byKind = all.reduce((m, {icon, count}) => m.set(icon, (m.get(icon) ?? 0) + count), new Map()),
                    lead = [...byKind].reduce((a, b) => b[1] > a[1] ? b : a)[0],
                    path = Array.isArray(lead.sprite) ? lead.sprite.findLast(([n]) => n <= total)?.[1] ?? null : null,
                    n = pkg.groundIconCount(total),
                    marks = [];
                for (const {kind, count} of all) {
                    const id = kind.material ?? null;
                    if (!piles.has(id)) piles.set(id, {material:id === null ? null : pkg.solids.getMaterial(id) ?? null, volume:0});
                    piles.get(id).volume += kind.volume * count;
                }
                for (const {icon, count} of [...all].sort((a, b) => b.icon.size - a.icon.size)) {
                    const sprite = typeof icon.sprite === 'string' ? icon.sprite : null;
                    for (let i = 0; i < count && marks.length < n; i++) marks.push({size:icon.size, color:icon.color, sprite});
                }
                return {
                    shape:lead.shape, position:lead.position,
                    picture:path && {path, size:lead.size, color:lead.color}, marks,
                    piles:[...piles.values()].sort((a, b) => b.volume - a.volume)
                };
            });
            const flat = [...flats].map(([icon, count]) => ({icon, count, marks:pkg.groundIconCount(count)}))
                .sort((a, b) => b.count - a.count);
            return {icons, flat, plain};
        },
        
        /*  What lies on the ground at (x, y) as your pieces last saw it (Maynard, 12-13: a
            corpse rotting to bones while they slept): out of sight, with fog of war, as it
            was then if it's changed since (see rememberGround), so it's drawn and named as
            it was till it's seen again (undefined if there was nothing); else as it is (see
            groundAt). Out of sight as the view last worked it out (see
            Sight.cellsInSight). k: its key, if it's at hand. */
        seenGroundAt: function(x, y, k = this.key(x, y)) {
            const w = this.world, rg = w.rememberedGround, sight = this._sight;
            if (rg.size && rg.has(k) && pkg.cfg.VISION.fog && !this.over && sight && !sight.has(k)) {
                const g = rg.get(k);
                return g.inventory.items.length ? g : undefined;
            }
            return w.ground.get(k);
        },
        
        /*  What lies on a cell's ground (holder: anything else, nothing) is about to change
            (see addItem, takeOut): out of your pieces' sight but seen before, with fog of
            war, what was there is kept, unless it already is (see seenGroundAt): the things
            there (not what's in them), or nothing. Once it's in sight again, it's let go
            (see Sight.cellsInSight). */
        rememberGround: function(holder) {
            if (holder.owner !== undefined || holder.kind !== undefined || holder.x === undefined ||
                !pkg.cfg.VISION.fog || this.over) return;
            const w = this.world, k = this.key(holder.x, holder.y);
            if (w.rememberedGround.has(k) || w.ground.get(k) !== holder || !w.seenCells.has(k)) return;
            const sight = this.cellsInSight();
            if (!sight || sight.has(k)) return;
            w.rememberedGround.set(k, {
                x:holder.x, y:holder.y,
                // (A lamp there, lit as it was: see Lamps.js)
                inventory:{items:holder.inventory.items.map(item => {
                    const {inventory:_inside, ...it} = item;
                    return structuredClone(this.itemKind(item).burns || this.isLit(item) ? {...it, glowSeen:this.itemGlow(item)} : it);
                })}
            });
        },
        
        /*  What's on the ground at (x, y), a holder ({x, y, inventory}), or undefined if
            there's nothing; with make, one with nothing in it, kept. */
        groundAt: function(x, y, make = false) {
            const k = this.key(x, y);
            let g = this.gameMap.ground.get(k);
            if (!g && make) this.gameMap.ground.set(k, g = {x, y, inventory:{items:[]}});
            return g;
        },
        
        /*  The ground under piece p and next to it is let go of where there's nothing on it
            (after it's taken something from there). */
        tidyAround: function(p) {
            this.tidyGround(p.x, p.y);
            for (const [x, y] of this.neighbors(p.x, p.y)) this.tidyGround(x, y);
        },
        
        /*  What list gives (see rollItems), rolled by rng, lies on the ground at (x, y). */
        rollGround: function(x, y, list, rng) {
            this.rollItems(this.groundAt(x, y, true), list, rng);
            this.tidyGround(x, y); // (it may give nothing)
        },
        
        /*  The ground at (x, y) is let go of if there's nothing on it. */
        tidyGround: function(x, y) {
            if (!this.groundAt(x, y)?.inventory.items.length) this.gameMap.ground.delete(this.key(x, y));
        },
        
        /*  Puts item it in piece p's inventory, as much of it as fits (where it carries
            things: see stow): the rest falls on the ground under it. Returns how many p
            took. */
        giveItem: function(p, it) {
            const n = this.fitCount(p, it);
            if (n < it.count) {
                const rest = this.takeOut({inventory:{items:[it]}}, it, it.count - n);
                this.addItem(this.groundAt(p.x, p.y, true), rest, true);
            }
            if (n > 0) this.putItem(p, it);
            return n;
        },
        
        /*  Puts item it in holder whatever its limits (see addItem): in a piece, where it
            carries things (Maynard, 12-15: see stow), anything left over carried as it is. */
        putItem: function(holder, it) {
            return holder.owner !== undefined && holder.kind === undefined ? (this.stow(holder, it, {force:true}), '') :
                this.addItem(holder, it, true);
        },
        
        /*  Piece p has died: its remains are left on the ground where it was, its corpse
            (its species' corpse: see above) holding all it had, or with no corpse, what it
            had (what it wore still equipped: see _equipItem). Its corpse is named for it:
            by its name, if it has one, or its species'. It, and every container in it,
            starts open (expanded: Maynard, 12-20, so what it had shows without a click each
            to see it). Where it was is a hole (it fell in: see Swimming.currentStep),
            they're lost with it. */
        leaveRemains: function(p) {
            if (this.isBottomless(p.x, p.y)) {
                p.inventory = {items:[]};
                return;
            }
            // (Its species', or its traits': see Characters.templateOf)
            const species = pkg.species.get(p.species),
                corpse = this.templateOf(p).corpse ?? DEFAULT_CORPSE,
                ground = this.groundAt(p.x, p.y, true),
                // (And what one that eats what lies about was making of it: see Devourers.js)
                had = [...p.inventory?.items ?? [], ...this.unfinished(p)];
            p.inventory = {items:[]};
            // (An enemy's torch goes out as it falls, or each would burn its bearer: Maynard,
            // 12-30, see CaveLights.js)
            if (p.owner === 'enemy') for (const it of had) if (this.isLit(it)) this.snuff(it);
            if (corpse === NO_CORPSE) {
                for (const it of had) {
                    this.unequip(it);
                    this.addItem(ground, it, true);
                }
            } else {
                const c = this.makeItem(corpse),
                    into = c.inventory ? c : ground;
                // (Its bones are named for it too: see decayItem.)
                if (p.name || species) c.remainsOf = p.name ? {name:p.name} : {species:species.name.toLowerCase()};
                c.name = this.remainsName(c) ?? this.itemKind(c).name;
                if (p.body) c.body = p.body; // (see Bodies.js)
                // (What it only held, to carry it, it let go of: Maynard, 12-15)
                for (const it of had) if (it.held) this.unequip(it);
                // (A burning torch falls beside it, still lit: see Lighting.js)
                for (const it of had) if (this.isLit(it)) this.unequip(it);
                for (const it of p.owner === 'player' ? had : this.tearUp(p, had)) this.addItem(this.isLit(it) ? ground : into, it, true);
                const open = it => {
                    if (!it.inventory) return;
                    it.expanded = true;
                    for (const i of it.inventory.items) open(i);
                };
                open(c);
                this.addItem(ground, c, true);
            }
            this.tidyGround(p.x, p.y);
        },
        
        /*  What's left of items, what piece p had, now it's dead: each of its plain bags,
            clothes and gear (what its kind's tatters say, but for one that's well made, of a
            creature's hide, or has a name) may be broken, what was in it or on it lying loose,
            and what they come to is left: a rag for all that's cloth, a scrap or more for each
            that's leather or metal (Maynard, 12-27: fewer things to look through, and scraps to
            make things of: see Crafts.js). */
        tearUp: function(p, items) {
            const rng = this.rngFor('tatters', p.id), loose = [], left = new Map();
            const empty = it => {
                    for (const x of it.inventory?.items ?? []) {
                        if (this.itemKind(x).innate) {
                            empty(x); // (a pocket goes with what it's in)
                        } else {
                            this.unequip(x);
                            loose.push(...whole([x]));
                        }
                    }
                },
                whole = list => list.filter(it => {
                    const {tatters} = this.itemKind(it);
                    if (tatters && !it.quality && !it.hide && it.name === undefined && rng() * 100 < tatters.chance) {
                        left.set(tatters.into, tatters.count ? (left.get(tatters.into) ?? 0) + rollBetween(...tatters.count, rng) : 1);
                        empty(it);
                        return false;
                    }
                    if (it.inventory) it.inventory.items = whole(it.inventory.items);
                    return true;
                }),
                kept = whole(items);
            return [...kept, ...loose, ...[...left].filter(([, n]) => n > 0).map(([kind, n]) => this.makeItem(kind, n))];
        },
        
        // ---- Decay (see Decayable.js) ----
        /*  What holds things at the top: the pieces, the ground, and the fixtures that hold
            things; in every map (see GameMap.js, World), or with maps, only in those. */
        itemTops: function(maps = null) {
            const {ground, fixtures} = this.world, all = store => maps ? maps.flatMap(m => [...m.own(store)]) : [...store.values()];
            return [
                ...[...this.pieces.values()].filter(p => !maps || maps.includes(this.maps.get(p.mapId))),
                ...all(ground), ...all(fixtures).filter(f => f.inventory)
            ];
        },
        
        /*  Calls fn(it, holder) for each item holder holds, at any depth: each before what's
            in it. */
        eachItem: function(holder, fn) {
            for (const it of holder?.inventory?.items ?? []) {
                fn(it, holder);
                this.eachItem(it, fn);
            }
        },
        
        /*  Where item it is in the game: {holder (what holds it), top (what holds that, and
            so on: a piece, a cell's ground or a fixture: see itemTops)}, or null. */
        whereItem: function(it) {
            for (const top of this.itemTops()) {
                const found = this.findItem(top, it.id);
                if (found?.item === it) return {holder:found.holder, top};
            }
            return null;
        },
        
        /*  Item it decays (see Decayable.js): it's replaced, where it was, by what its decay
            makes it, if anything: as many of that as there were of it, if that stacks, else
            one, named for whose remains they were if it was (corpse to bones). What was in
            it (unless its decay says not) goes where it was too: unequipped, and for a piece,
            on the ground under it what it can't carry (see giveItem). What it makes may lie
            on the ground (dust, dirt, slime: a loose material or a fluid, so it only decays
            on the ground): its decay's share of its volume of that joins what lies on its
            cell (see Terrain.addToMix; Maynard, 12-13), or, in what holds fluids, the liquid
            there (ice in a flask, melting: see meltsTo). Says so if you can see it. An egg
            hatches (see Devourers.hatch). */
        decayItem: function(it, decay) {
            if (this.itemKind(it).hatches) {
                const {holder:nest, top:at} = this.whereItem(it);
                this.hatch(it, nest, at);
                return;
            }
            if (this.lightsAnother(it)) return; // (an enemy's torch: see CaveLights.js)
            const {holder, top} = this.whereItem(it),
                melted = this.meltsTo(it, holder),
                kind = decay.into ? pkg.items.get(decay.into) : null,
                // (What lies on the ground, a loose material or a fluid: so much of it on
                // its cell, if it's on the ground, as it only decays there: see decaysIn)
                lies = kind?.fluid ? this.placeOf(holder).sort === 'hex' ? this.itemVolume(it) * decay.share : 0 : null,
                into = kind && lies === null ? this.makeItem(decay.into, kind.stack > 1 ? it.count : 1) : null,
                put = thing => {
                    if (holder === top && top.owner !== undefined) {
                        this.giveItem(top, thing);
                    } else {
                        this.addItem(holder, thing, true);
                    }
                },
                label = this.itemLabel(it), wasLit = this.isLit(it);
            // (One of yours holding a torch as it burns out is told so)
            if (wasLit && top.owner === 'player') this.logCombat({kind:'torch-out', a:this.whoOf(top), what:label});
            this.takeOut(holder, it);
            if (into) {
                if (it.remainsOf) {
                    into.remainsOf = it.remainsOf;
                    into.name = this.remainsName(into);
                }
                put(into);
            }
            // (Not its innate parts, which go with it: what's in them; Maynard, 12-15)
            const contents = (it.inventory?.items ?? []).flatMap(x => this.itemKind(x).innate ? x.inventory?.items ?? [] : [x]);
            for (const thing of decay.contentsPreserved ? contents : []) {
                this.unequip(thing);
                put(thing);
            }
            if (melted) {
                // (Whole milliliters: at least one)
                this.addItem(holder, this.makeLiquid(decay.into, Math.max(1, Math.round(pkg.Parts.total(melted.parts)))), true);
            }
            if (lies > 0) this.addToMix(top.x, top.y, {[decay.into]:lies});
            if (this.gameMap.ground.get(this.key(top.x, top.y)) === top) this.tidyGround(top.x, top.y);
            if (this.inSight(top.x, top.y)) {
                const text = melted ? i18n('fx-melt', label, kind.name) : into ? i18n('fx-decay-into', label, this.itemLabel(into)) :
                    lies > 0 ? i18n('fx-decay-into', label, kind.name) : i18n(wasLit ? 'fx-burnt-out' : 'fx-decay', label);
                this.fx(top.x, top.y, text, '--place-ink', {});
            }
        },
        
        // ---- Gold ----
        /*  The gold your pieces carry. */
        goldHeld: function() {
            return this.piecesOf('player').reduce((n, p) => n + this.countOf(p, ITEM_GOLD), 0);
        },
        
        /*  Your core carries n gold, and your other pieces none (whatever it can carry):
            for tests, and trying things out. */
        setGold: function(n) {
            const core = this.getPlayerCore();
            for (const p of this.piecesOf('player')) this.removeKind(p, ITEM_GOLD, Infinity);
            if (core && n > 0) this.putItem(core, this.makeItem(ITEM_GOLD, n));
        },
        
        /*  Shows or hides, in the Inventory dialog, what's in the holder ref names, that
            piece p can get at (see reachHolder; shut or not): a container item (expanded:
            hidden unless it's true; a corpse's is, when it's left), fixture or piece of
            yours next to it (shown unless it's false). Saved with it. Not an action: it
            costs nothing. */
        toggleExpanded: function(p, ref) {
            if (typeof ref === 'number') {
                const it = this.reachItem(p, ref)?.item;
                if (it?.inventory) it.expanded = !it.expanded;
            } else {
                const top = this.reachHolders(p).find(t => t.ref === ref && /^(fixture|party):/.test(t.ref));
                if (top) top.holder.expanded = top.holder.expanded === false;
            }
        }
    });
    
    // Items decay (see Decayable.js).
    pkg.Decayable.handle({
        is:thing => thing.kind !== undefined && thing.count !== undefined,
        decayOf:function(it) {return this.itemKind(it).decay;},
        each:function(fn) {
            for (const top of this.itemTops()) this.eachItem(top, it => fn(it));
        },
        where:function(it) {return this.whereItem(it)?.top ?? null;},
        decay:function(it, decay) {this.decayItem(it, decay);}
    });
})(hc);
