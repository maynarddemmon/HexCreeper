/*  Reach: what a piece of yours can get at, and taking, dropping and transferring what's
    there (a module included in Game).
    
    A fixture can be a holder too: a container (a chest, a table: see Fixtures.js). What a
    piece of yours can get at (its reach: see reachHolders) is what it carries, the ground
    under it, and the containers you know of on its cell or next to it (what's in one only
    while its access allows: an open chest; never what's in a shop, which is only bought:
    see Trade.js), and what's in all those, all the way down;
    only so far up and down (see Terrain.reachOf), but further down, it can put things
    there.
    Whatever it can get at it can take (into what it carries), drop (onto the ground under
    it), or transfer (into any other holder it can get at), as much of it as fits, for the
    takeCost, dropCost and transferCost rules' action points; and it can take all that's in
    a holder, a thing at a time, while its points last (see playerTake, playerDrop,
    playerTransfer and playerTakeAll). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {ITEM_GOLD} = pkg;
    
    pkg.Reach = new JS.Module('Reach', {
        /*  Whether fixture f's inventory can be got at now: its kind's access (a formula
            of its state) isn't 0 (a shut chest's is). */
        fixtureOpen: function(f) {return !!this.fixtureValue(f, 'access');},
        
        /*  The holders piece p can get at, each {ref, holder, open, dir, down}: itself (ref
            'piece'), the ground under it ('ground': with nothing on it, one that isn't
            kept), and the fixtures you know of with an inventory on its cell or next to it
            ('fixture:x,y'), open if they can be got at now (see fixtureOpen; a shop, with
            shop, never: what's in it is bought, see Trade.js), the ground
            next to it where there's something ('near:x,y': all of it; with empty, the open
            ground with nothing on it too, marked empty, somewhere to put things: Maynard,
            12-13, see InventoryControl, Transfer), and your other pieces
            next to it ('party:id': what they carry; what they have equipped stays theirs,
            as what's worn on a corpse: see moveProblem). dir: where it is, an index into
            hex.dirs, or -1 for p's own cell. Not on a cell next to it out of reach (see
            Terrain.reachOf; a piece there by how tall it is, feet to head), but one too far
            down's, with down: only somewhere to put things (nothing in it can be got at),
            its ground too with nothing on it, if it's open (kept once something's put
            there: see _move); but what floats there, in reach, can be got at (afloat, those
            items: see Swimming.lyingInReach, inTop); as on the ground under one swimming far
            over it (deep: what's sunk there it can only take, see Swimming.diveItem). With
            empty, a hole next to it too (Maynard, 12-31), with hole: what's put there is
            gone (see _move). */
        reachHolders: function(p, {empty = false} = {}) {
            const out = [
                {ref:'piece', holder:p, open:true, dir:-1},
                {
                    ref:'ground', open:true, dir:-1, holder:this.groundAt(p.x, p.y) ?? {x:p.x, y:p.y, inventory:{items:[]}},
                    ...this.diveDepth(p) ? {deep:true, afloat:this.lyingInReach(p, p.x, p.y)} : {}
                }
            ];
            // (The cells next to it, each with where it is, as a holder's dir and down, or
            // null where p's hands don't reach: see Terrain.reachOf)
            const where = (dir, reach) => reach ? {dir, ...reach === 'down' ? {down:true} : {}} : null,
                around = this.neighbors(p.x, p.y)
                    .map(([x, y], dir) => ({x, y, dir, at:where(dir, this.reachOf(p, x, y))}));
            for (const {x, y, at} of [{x:p.x, y:p.y, at:{dir:-1}}, ...around]) {
                const f = at ? this.fixtureAt(x, y) : null;
                if (f?.inventory) {
                    const shop = !!this.fixtureType(f).shop;
                    out.push({
                        ref:'fixture:' + f.x + ',' + f.y, holder:f, open:!shop && this.fixtureOpen(f),
                        ...shop ? {shop} : {}, ...at
                    });
                }
            }
            // What's on the ground next to it
            for (const {x, y, dir, at} of around) {
                const g = at ? this.groundAt(x, y) : null;
                const bare = !g?.inventory.items.length && !at?.down;
                // (However high it's taken to be: that means nothing for a hole)
                if (this.isBottomless(x, y) && !this.fixtureBlocks(x, y)) {
                    if (empty) out.push({ref:'near:' + x + ',' + y, holder:{x, y, inventory:{items:[]}}, open:true, dir, hole:true, empty:true});
                } else if (at && (g?.inventory.items.length || ((at.down || empty) && this.isOpen(x, y)))) {
                    const holder = g ?? {x, y, inventory:{items:[]}};
                    const afloat = at.down ? this.lyingInReach(p, x, y, holder.inventory.items) : [];
                    out.push({ref:'near:' + x + ',' + y, holder, open:true, ...at, ...bare ? {empty:true} : {}, ...afloat.length ? {afloat} : {}});
                }
            }
            // Your pieces next to it (each by how tall it is, feet to head)
            if (p.owner === 'player') {
                for (const {x, y, dir} of around) {
                    const q = this.pieceAt(x, y),
                        at = q?.owner === 'player' ? where(dir, this.reachOf(p, x, y, this.floatOf(q) + this.heightOf(q))) : null;
                    if (at) out.push({ref:'party:' + q.id, holder:q, open:true, ...at});
                }
            }
            return out;
        },
        
        /*  What top (one of a piece's reachHolders) holds that the piece can get at, as a
            holder: top's; below it, with only what floats there in it (see reachHolders);
            nothing, if it isn't open. */
        inTop: ({holder, open, down, deep, afloat = []}) => open && !down && !deep ? holder :
            {...holder, inventory:{...holder.inventory, items:open ? afloat : []}},
        
        /*  Whether what top (one of a piece's reachHolders) holds is yours: carried by it, or by
            another of your pieces next to it. */
        isYours: top => top.ref === 'piece' || top.ref.startsWith('party:'),
        
        /*  Item id, wherever piece p can get at it (not in a fixture that isn't open, nor
            below it: see reachHolders): {item, holder (what holds it), top (the reachHolders
            entry it's in)}, or null. */
        reachItem: function(p, id) {
            let retval = null;
            for (const top of this.reachHolders(p)) {
                const from = this.inTop(top), found = this.findItem(from, id);
                if (found) {
                    retval = {item:found.item, holder:found.holder === from ? top.holder : found.holder, top};
                    break;
                }
            }
            return retval;
        },
        
        /*  The holder ref names, that piece p can get at (see reachHolders): 'piece',
            'ground', 'fixture:x,y' (one that's open), or an item's id (one with an
            inventory, wherever p can get at it); or null. With taking, not one below it,
            where things can only be put (see reachHolders). */
        reachHolder: function(p, ref, taking = false) {
            let retval;
            if (typeof ref === 'number') {
                const found = this.reachItem(p, ref);
                retval = found?.item.inventory ? found.item : null;
            } else {
                // (The empty ground next to it too: somewhere to put things)
                const top = this.reachHolders(p, {empty:true}).find(t => t.ref === ref);
                retval = top?.open && !(taking && (top.down || top.deep)) ? top.holder : null;
            }
            return retval;
        },
        
        /*  What item it goes into, put in holder (Maynard, 12-15): holder, or for an item
            that holds things only in its parts (breeches, in their pockets: see Items.js,
            parts), the first of them it fits in (at least one of it), else the first of
            them (to say why it doesn't fit). */
        partFor: function(holder, it) {
            const parts = this.holdingParts(holder);
            if (!parts.length || this.itemKind(holder).inventory) return holder;
            // (None will do: the emptiest says why, not a full one)
            const room = part => this.inventoryLimits(part).capacity - this.inventoryTotals(part).capacity;
            return parts.find(part => !this.addProblem(part, it, 1)) ?? parts.reduce((a, b) => room(b) > room(a) ? b : a);
        },
        
        /*  What holder holds, and the most it can: {totals, limits} (see
            Items.inventoryTotals, inventoryLimits); of an item that holds things only in
            its parts (breeches), theirs, all told (Maynard, 12-15). */
        holdingLimits: function(holder) {
            const parts = holder.kind !== undefined && !this.itemKind(holder).inventory ? this.holdingParts(holder) : [];
            if (!parts.length) return {totals:this.inventoryTotals(holder), limits:this.inventoryLimits(holder)};
            const sum = f => ['capacity', 'weight', 'volume'].reduce((o, k) => ({...o, [k]:parts.reduce((n, x) => n + f(x)[k], 0)}), {});
            return {totals:sum(x => this.inventoryTotals(x)), limits:sum(x => this.inventoryLimits(x))};
        },
        
        /*  The parts of item it that hold things (see ItemKinds.js, parts: pockets), in order:
            [items]. */
        holdingParts: function(it) {
            return it?.kind === undefined ? [] :
                this.attachedTo(it).filter(x => this.itemKind(x).innate && this.itemKind(x).inventory);
        },
        
        /** @private Item id, that piece p could move into the holder ref names, as
            reachItem's: to itself, one it would dive for too (see Swimming.diveItem). */
        _toMove: function(p, id, ref) {
            return this.reachItem(p, id) ?? (ref === 'piece' ? this.diveItem(p, id) : null);
        },
        
        /*  Why piece p can't move item id (as much of it as fits: at least one) into the
            holder ref names (see reachHolder), for cost action points: '' if it can, else
            'over', 'player' (not yours), 'missing' (p can't get at it), 'worn' (it's
            equipped on a corpse, or on another piece of yours: see _equipItem), 'nowhere'
            (or at that), 'there' (that's where it is; to p, something p carries already),
            'ap' (not the points), or why it doesn't fit (see addProblem:
            'loop' for into itself; 'weight' too, if it would take the piece of yours that
            would carry it, or something the holder's in, past the most it can: see roomToCarry).
            With worn, what p wears itself can go (it comes off: see takeOffProblem), not only
            what's in a hand. */
        moveProblem: function(p, id, ref, cost, worn = false) {
            const found = p?.owner === 'player' ? this._toMove(p, id, ref) : null,
                to = found ? this.partFor(this.reachHolder(p, ref), found.item) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (found.item.equipped && found.holder !== p && !(worn && found.top.ref === 'piece')) {
                retval = 'worn';
            } else if (!to) {
                retval = 'nowhere';
            } else if (to === found.holder || (found.holder.kind !== undefined && this.reachHolder(p, ref) === this.whoseParts(found)) ||
                (to === p && found.top.ref === 'piece')) {
                retval = 'there';
            } else if (!this.canAfford(p, cost)) {
                retval = 'ap';
            } else if (ref === 'ground' && this.liftAt(p.x, p.y)) {
                retval = 'lift'; // (it'd fall: see Winds.js)
            } else {
                retval = this.addProblem(to, found.item, 1) || this.roomProblem(p, found, ref);
            }
            return retval;
        },
        
        /** @private The piece of yours that would carry what goes in the holder ref names
            (see reachHolder): p ('piece', or something it carries), one of your pieces next
            to it ('party:id', or something that carries), or null (anywhere else). */
        _carrierOf: function(p, ref) {
            let retval = null;
            if (ref === 'piece') {
                retval = p;
            } else if (typeof ref === 'number') {
                const top = this.reachItem(p, ref)?.top;
                retval = top && this.isYours(top) ? top.holder : null;
            } else if (ref?.startsWith('party:')) {
                retval = this.reachHolders(p).find(t => t.ref === ref)?.holder ?? null;
            }
            return retval;
        },
        
        /*  How many of the item found (see reachItem), put in the holder ref names, there's
            room for by weight and volume ({weight, volume}: see Items.fitsIn) with the piece of
            yours that would carry it (not past its most: see encumbrance), if one would that
            doesn't already, and with what that holder's in, if it's an item (a sack's pack, a
            chest). carrierRoom: how many by either. roomProblem: why there's none, 'weight' or
            'volume', or ''. */
        roomToCarry: function(p, found, ref) {
            const {item} = found, at = typeof ref === 'number' ? this.reachItem(p, ref) : null,
                carrier = at ? null : this._carrierOf(p, ref),
                // (In breeches, it goes in a pocket)
                part = at ? this.partFor(at.item, item) : null;
            return this.fitsIn(!at ? carrier ? [carrier] : [] :
                [at.top.holder, ...this.itemsRound(at.top.holder, at.item), at.item, ...part === at.item ? [] : [part]], item);
        },
        carrierRoom: function(p, found, ref) {
            const {weight, volume} = this.roomToCarry(p, found, ref);
            return Math.min(weight, volume);
        },
        roomProblem: function(p, found, ref) {
            const {weight, volume} = this.roomToCarry(p, found, ref);
            return weight < 1 ? 'weight' : volume < 1 ? 'volume' : '';
        },
        
        /*  How many of item id piece p could move into the holder ref names (see
            moveProblem; 'ground' for the ground under it): {count, fits}, how many there
            are, and how many of them fit there (see fitCount and carrierRoom); or null if
            it can't get at it. */
        moveCount: function(p, id, ref) {
            const found = p?.owner === 'player' ? this._toMove(p, id, ref) : null,
                to = !found ? null : this.partFor(ref === 'ground' ? this.reachHolder(p, 'ground') : this.reachHolder(p, ref), found.item);
            return found && to ? {
                count:found.item.count,
                fits:Math.min(found.item.count, this.fitCount(to, found.item), this.carrierRoom(p, found, ref))
            } : null;
        },
        
        /** @private N of the item found (see reachItem) are taken out of where they are, to go
            somewhere else, no longer equipped or held (the rest of a stack held still is).
            The gold in them is found (see Items.js: goldFound) if none of your pieces had it,
            nor left it there, and one will carry it now (carried). p: who's taking them. Returns
            them. */
        _takeFound: function({item, holder, top}, n, carried, p = null) {
            if (p && !this.isYours(top)) this.pickOver(p, holder, top.holder, item); // (see Collect.js)
            const finds = carried && !this.isYours(top) && !item.left, taken = this.takeOut(holder, item, n);
            this.unequip(taken);
            if (finds) this.goldFound += this.countOf({inventory:{items:[taken]}}, ITEM_GOLD);
            return taken;
        },
        
        /*  What the hole at (x, y) is called, in a sentence: "chasm", "lava". */
        holeName:function(x, y) {return this.surfaceOf(this.terrainAt(x, y))?.name?.toLowerCase() ?? '';},
        
        /** @private Piece p moves item id into the holder ref names, as much as fits (or no
            more than count, if given: moveProblem has said it can; what it costs is spent by
            its caller). Returns what it moved, in words (see itemLabel). */
        _move: function(p, id, ref, count = Infinity) {
            const found = this._toMove(p, id, ref), {item} = found, carried = !!this._carrierOf(p, ref),
                at = ref === 'ground' ? p : String(ref).startsWith('near:') ? this.reachHolder(p, ref) : null,
                hole = !!at && at !== p && this.isBottomless(at.x, at.y),
                // (The ground, kept: one next to it with nothing on it isn't yet, see reachHolders)
                to = hole ? at : at ? this.groundAt(at.x, at.y, true) : this.partFor(this.reachHolder(p, ref), item),
                n = Math.max(1, Math.min(this.fitCount(to, item), this.carrierRoom(p, found, ref), count)),
                label = this.itemLabel(item, n), moved = this._takeFound(found, n, carried, p);
            // (Into a hole, it's lost, as what's thrown there is: see Attacks.js)
            if (hole) {
                this.fx(at.x, at.y, i18n('fx-lost', label), '--miss', {});
                this.logCombat({kind:'put-in', a:this.whoOf(p), what:label, hole:this.holeName(at.x, at.y)});
                this.tidyAround(p);
                return label;
            }
            // (Left where none of your pieces carries it, it isn't auto-collected; taken by
            // one, it can be again: see Collect.js)
            if (carried) {
                delete moved.left;
            } else {
                moved.left = true;
                for (const i of to.inventory?.items ?? []) if (this.stacksWith(i, moved)) i.left = true;
            }
            this.putItem(to, moved); // (into a piece, where it carries things: see Equipment.stow)
            this.tidyAround(p);
            return label;
        },
        
        /** @private Piece p moves item id (as many as fit, or no more than count) into the
            holder ref names, for cost action points, if it can (see moveProblem), saying so
            with text (an I18N key). Returns whether it did. */
        _playerMove: function(p, id, ref, cost, text, count) {
            return this.doAction(p, !this.moveProblem(p, id, ref, cost), () => cost, () => {
                this.fx(p.x, p.y, i18n(text, this._move(p, id, ref, count)), '--place-ink', {});
            });
        },
        
        /*  Taking, dropping and transferring: piece p moves item id (wherever it can get
            at it: see reachItem), as much of it as fits, into its own inventory (take),
            onto the ground under it (drop), or into the holder ref names (transfer: see
            reachHolder), for the takeCost, dropCost or transferCost rule's action points
            (however many it moves: with count, no more than that of a stack; see
            moveCount). The problems say why it can't ('' if it can: see moveProblem); the
            rest do it, if it can, and return whether they did. */
        takeProblem: function(p, id) {return this.moveProblem(p, id, 'piece', this.takeCost(p));},
        dropProblem: function(p, id) {return this.moveProblem(p, id, 'ground', this.dropCost(p));},
        transferProblem: function(p, id, ref) {return this.moveProblem(p, id, ref, this.transferCost(p));},
        playerTake: function(p, id, count) {
            // (Diving for it, it may come up without it: see Swimming.dive)
            const dives = this.diveItem(p, id), cost = this.takeCost(p);
            return dives ? this.doAction(p, !this.takeProblem(p, id), () => cost, () => {
                if (this.dive(p, dives.item)) this.fx(p.x, p.y, i18n('fx-take', this._move(p, id, 'piece', count)), '--place-ink', {});
            }) : this._playerMove(p, id, 'piece', cost, 'fx-take', count);
        },
        playerDrop: function(p, id, count) {
            return this._playerMove(p, id, 'ground', this.dropCost(p), 'fx-drop', count);
        },
        playerTransfer: function(p, id, ref, count) {
            return this._playerMove(p, id, ref, this.transferCost(p), 'fx-transfer', count);
        },
        
        /*  Stacking (Maynard, 12-20: a stack dragged onto another of its kind, or Put with
            it, the two combined): piece p moves item id onto the stack onto (another, of a
            kind with it: see Items.stacksWith; not one that's equipped), wherever p can get
            at each, as many as that stack has room for (and what holds it, by weight and
            volume, if it's somewhere else: see fitsByLimit), or no more than count, for
            what moving it there would cost: the dropCost rule's onto one on the ground
            under p of what p carries, the takeCost rule's onto one p carries of what it
            doesn't, else the transferCost rule's (see stackCost). stackProblem says why it
            can't ('' if it can): as moveProblem's (see it: 'over', 'player', 'missing',
            'worn', 'ap', 'weight', 'volume'), or 'there' (that's the stack it is),
            'unlike' (they don't stack: one's soaked, or going off sooner), 'stacked' (that
            stack's full). stackCount: {count, fits}, as moveCount's, or null. playerStack
            does it, if it can, and returns whether it did. */
        stackProblem: function(p, id, onto) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null,
                place = found ? this._stackPlace(p, onto) : null,
                it = found?.item, there = place?.at.item;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found || !place) {
                retval = 'missing';
            } else if (it === there) {
                retval = 'there';
            } else if (it.equipped && !(found.top.ref === 'piece' && (it.held || this.inHand(it)))) {
                retval = 'worn';
            } else if (there.equipped || !this.stacksWith(there, {...it, equipped:undefined})) {
                retval = 'unlike';
            } else if (this.itemKind(there).stack - there.count < 1) {
                retval = 'stacked';
            } else if (!this.canAfford(p, this.stackCost(p, id, onto))) {
                retval = 'ap';
            } else {
                const fits = found.holder === place.at.holder ? null : this.fitsByLimit(place.at.holder, it);
                retval = fits?.weight < 1 ? 'weight' : fits?.volume < 1 ? 'volume' : this.roomProblem(p, found, place.ref);
            }
            return retval;
        },
        
        stackCost: function(p, id, onto) {
            const found = this.reachItem(p, id), place = this._stackPlace(p, onto),
                mine = found?.top.ref === 'piece';
            return place?.ref === 'ground' && mine ? this.dropCost(p) :
                found && place && !mine && this._carrierOf(p, place.ref) === p ? this.takeCost(p) : this.transferCost(p);
        },
        
        stackCount: function(p, id, onto) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null,
                place = found ? this._stackPlace(p, onto) : null;
            if (!place) return null;
            const it = found.item, there = place.at.item,
                fits = found.holder === place.at.holder ? null : this.fitsByLimit(place.at.holder, it);
            return {
                count:it.count,
                fits:Math.max(0, Math.min(it.count, this.itemKind(there).stack - there.count, fits?.weight ?? Infinity,
                    fits?.volume ?? Infinity, this.carrierRoom(p, found, place.ref)))
            };
        },
        
        playerStack: function(p, id, onto, count) {
            const cost = this.stackCost(p, id, onto);
            return this.doAction(p, !this.stackProblem(p, id, onto), () => cost, () => {
                this.fx(p.x, p.y, i18n('fx-transfer', this._stack(p, id, onto, count)), '--place-ink', {});
            });
        },
        
        /** @private The stack onto, wherever piece p can get at it (see reachItem): {at
            (as reachItem's), ref (what holds it, as reachHolder has it: the top of where
            it is, or the item it's in)}, or null. */
        _stackPlace: function(p, onto) {
            const at = this.reachItem(p, onto);
            return at ? {at, ref:at.holder === at.top.holder ? at.top.ref : at.holder.id} : null;
        },
        
        /** @private Piece p moves item id onto the stack onto, as many as it can (see
            stackCount), no more than count (stackProblem has said it can; what it costs is
            spent by its caller), the two one stack (see joinStack). Returns what it moved,
            in words. */
        _stack: function(p, id, onto, count = Infinity) {
            const found = this.reachItem(p, id), place = this._stackPlace(p, onto), there = place.at.item,
                carried = !!this._carrierOf(p, place.ref),
                n = Math.max(1, Math.min(this.stackCount(p, id, onto).fits, count)),
                label = this.itemLabel(found.item, n);
            this.joinStack(place.at.holder, there, this._takeFound(found, n, carried));
            // (Left where none of your pieces carries it: see _move)
            if (!carried) there.left = true;
            this.tidyAround(p);
            return label;
        },
        
        /*  Taking off what's worn and putting it somewhere, at once (Maynard, 12-16: the
            Ragdoll, dragged from its box): piece p takes off item id, which it wears (on
            its doll, or on what's on that: not what's in a hand, which moves as it is, nor
            what's only held), with what's on it, and puts it in the holder ref names (see
            reachHolder: 'ground' for the ground under it), for its equip cost (see
            Combat.equipCostOf) and the dropCost rule's points ('ground') or the
            transferCost rule's. takeOffProblem says why it can't ('' if it can): as
            Equipment.equipProblem's to unequip it ('unequipped' if it isn't worn so;
            'covered'; not 'room', as it isn't put away), else as moveProblem's;
            playerTakeOff does it, if it can, and returns whether it did. */
        takeOffCost: function(p, id, ref) {
            const it = this.findItem(p, id)?.item;
            // (Not put away: no sheath, see Combat.equipCostOf)
            return (it ? this.equipCostOf(p, it, null) : 0) + (ref === 'ground' ? this.dropCost(p) : this.transferCost(p));
        },
        takeOffProblem: function(p, id, ref) {
            const it = p?.owner === 'player' ? this.findItem(p, id)?.item : null;
            let retval = this.equipProblem(p, id, true);
            // (The points for both, below)
            if (retval === 'room' || retval === 'ap') retval = '';
            // (Worn on a corpse, it's unequipped there first)
            if (!retval && !it) {
                retval = 'worn';
            } else if (!retval && (it.held || this.inHand(it))) {
                retval = 'unequipped';
            }
            return retval || this.moveProblem(p, id, ref, this.takeOffCost(p, id, ref), true);
        },
        playerTakeOff: function(p, id, ref) {
            // (What it costs, as it is now: once it's moved, it isn't worn)
            const cost = this.takeOffCost(p, id, ref);
            return this.doAction(p, !this.takeOffProblem(p, id, ref), () => cost, () => {
                this.fx(p.x, p.y, i18n('fx-take-off', this._move(p, id, ref)), '--place-ink', {});
            });
        },
        
        /*  Why piece p can't take all that's in the holder ref names (see reachHolder; not
            itself): '' if it can take something of it, else 'over', 'player', 'nowhere',
            'empty', 'worn' (all there is in it is: see moveProblem), 'ap', or why the first
            thing in it can't be taken (see takeProblem). What's worn it leaves. */
        takeAllProblem: function(p, ref) {
            const from = p?.owner === 'player' && ref !== 'piece' ? this.reachHolder(p, ref, true) : null,
                all = from ? this.takeAllFrom(from) : [],
                items = all.filter(it => !it.equipped);
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!from) {
                retval = 'nowhere';
            } else if (!all.length) {
                retval = 'empty';
            } else if (!items.length) {
                retval = 'worn';
            } else if (!this.canAfford(p, this.takeCost(p))) {
                retval = 'ap';
            } else {
                retval = items.some(it => !this.takeProblem(p, it.id)) ? '' : this.takeProblem(p, items[0].id);
            }
            return retval;
        },
        
        /*  What's in holder, to take all of: what's in it (what's worn on a corpse too,
            which is left), and in its parts that hold things (Maynard, 12-15: breeches'
            pockets), not its parts themselves. */
        takeAllFrom: function(holder) {
            return [...(holder.inventory?.items ?? []).filter(it => it.kind === undefined || !this.itemKind(it).innate),
                ...this.holdingParts(holder).flatMap(part => part.inventory.items)];
        },
        
        /*  What found (see reachItem) is in, as one would see it: the item whose part
            holds it (breeches, for what's in a pocket), or what holds it. */
        whoseParts: function(found) {
            const holder = found.holder;
            return holder.kind !== undefined && holder.at && this.itemKind(holder).innate ?
                this.whereItem(holder)?.holder ?? holder : holder;
        },
        
        /*  Piece p takes all that's in the holder ref names (not what's in what's in it),
            in order, each as a take (as much as fits, for the takeCost rule's action
            points), for as long as it has the points: what doesn't fit, it leaves. Returns
            whether it took anything. */
        playerTakeAll: function(p, ref) {
            // (It spends a take's points on each thing, as it takes it)
            return this.doAction(p, !this.takeAllProblem(p, ref), false, () => {
                const from = this.reachHolder(p, ref),
                    cost = this.takeCost(p),
                    took = [];
                // (Looked through first, so what's found there is taken too: see Collect.scrounge)
                for (const top of this.reachHolders(p)) if (!this.isYours(top)) this.pickOver(p, from, top.holder);
                for (const it of this.takeAllFrom(from).filter(i => !i.equipped)) {
                    if (!this.takeProblem(p, it.id)) {
                        took.push(this._move(p, it.id, 'piece'));
                        this.spend(p, cost);
                    }
                }
                this.fx(p.x, p.y, i18n('fx-take', took.join(', ')), '--place-ink', {});
            });
        }
    });
})(hc);
