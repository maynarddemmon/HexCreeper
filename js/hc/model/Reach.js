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
            there: see _move). */
        reachHolders: function(p, {empty = false} = {}) {
            const out = [
                {ref:'piece', holder:p, open:true, dir:-1},
                {ref:'ground', open:true, dir:-1, holder:this.groundAt(p.x, p.y) ?? {x:p.x, y:p.y, inventory:{items:[]}}}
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
            for (const {x, y, at} of around) {
                const g = at ? this.groundAt(x, y) : null;
                const bare = !g?.inventory.items.length && !at?.down;
                if (at && (g?.inventory.items.length || ((at.down || empty) && this.isOpen(x, y)))) {
                    const holder = g ?? {x, y, inventory:{items:[]}};
                    out.push({ref:'near:' + x + ',' + y, holder, open:true, ...at, ...bare ? {empty:true} : {}});
                }
            }
            // Your pieces next to it (each by how tall it is, feet to head)
            if (p.owner === 'player') {
                for (const {x, y, dir} of around) {
                    const q = this.pieceAt(x, y),
                        at = q?.owner === 'player' ? where(dir, this.reachOf(p, x, y, this.heightOf(q))) : null;
                    if (at) out.push({ref:'party:' + q.id, holder:q, open:true, ...at});
                }
            }
            return out;
        },
        
        /*  Item id, wherever piece p can get at it (not in a fixture that isn't open, nor
            below it: see reachHolders): {item, holder (what holds it), top (the reachHolders
            entry it's in)}, or null. */
        reachItem: function(p, id) {
            let retval = null;
            for (const top of this.reachHolders(p)) {
                const found = top.open && !top.down ? this.findItem(top.holder, id) : null;
                if (found) {
                    retval = {...found, top};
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
                retval = top?.open && !(taking && top.down) ? top.holder : null;
            }
            return retval;
        },
        
        /*  Why piece p can't move item id (as much of it as fits: at least one) into the
            holder ref names (see reachHolder), for cost action points: '' if it can, else
            'over', 'player' (not yours), 'missing' (p can't get at it), 'worn' (it's
            equipped on a corpse, or on another piece of yours: see _equipItem), 'nowhere'
            (or at that), 'there' (that's where it is), 'ap' (not the points), or why it doesn't fit (see addProblem:
            'loop' for into itself; 'weight' too, if it would take the piece of yours that
            would carry it past the most it can: see carrierRoom). */
        moveProblem: function(p, id, ref, cost) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null,
                to = found ? this.reachHolder(p, ref) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (found.item.equipped && found.holder !== p) {
                retval = 'worn';
            } else if (!to) {
                retval = 'nowhere';
            } else if (to === found.holder) {
                retval = 'there';
            } else if (!this.canAfford(p, cost)) {
                retval = 'ap';
            } else {
                retval = this.addProblem(to, found.item, 1) || (this.carrierRoom(p, found, ref) < 1 ? 'weight' : '');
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
                retval = top?.ref === 'piece' || top?.ref.startsWith('party:') ? top.holder : null;
            } else if (ref?.startsWith('party:')) {
                retval = this.reachHolders(p).find(t => t.ref === ref)?.holder ?? null;
            }
            return retval;
        },
        
        /*  How many of the item found (see reachItem) the piece of yours that would carry
            it, in the holder ref names, has the weight left for (not past its most: see
            encumbrance), or Infinity if none would, or it carries it already (a container's
            weight is what's in it too, so that's for what goes into one). */
        carrierRoom: function(p, found, ref) {
            const carrier = this._carrierOf(p, ref),
                from = found.top.ref === 'piece' || found.top.ref.startsWith('party:') ? found.top.holder : null;
            if (!carrier || carrier === from) return Infinity;
            const left = this.inventoryLimits(carrier).weight - this.inventoryTotals(carrier).weight,
                each = this.itemWeight(found.item) / found.item.count;
            return each > 0 ? Math.floor(left / each + 1e-9) : Infinity;
        },
        
        /*  How many of item id piece p could move into the holder ref names (see
            moveProblem; 'ground' for the ground under it): {count, fits}, how many there
            are, and how many of them fit there (see fitCount and carrierRoom); or null if
            it can't get at it. */
        moveCount: function(p, id, ref) {
            const found = p?.owner === 'player' ? this.reachItem(p, id) : null,
                to = !found ? null : ref === 'ground' ? this.reachHolder(p, 'ground') : this.reachHolder(p, ref);
            return found && to ? {
                count:found.item.count,
                fits:Math.min(found.item.count, this.fitCount(to, found.item), this.carrierRoom(p, found, ref))
            } : null;
        },
        
        /** @private Piece p moves item id into the holder ref names, as much as fits (or no
            more than count, if given: moveProblem has said it can; what it costs is spent by
            its caller). Returns what it moved, in words (see itemLabel). The gold in it is
            found (see Items.js: goldFound) if it goes from anywhere but your pieces into what
            one of them carries, and none of them left it there. */
        _move: function(p, id, ref, count = Infinity) {
            const found = this.reachItem(p, id),
                {item, holder} = found,
                yours = found.top.ref === 'piece' || found.top.ref.startsWith('party:'),
                finds = !yours && !item.left && !!this._carrierOf(p, ref),
                at = ref === 'ground' ? p : String(ref).startsWith('near:') ? this.reachHolder(p, ref) : null,
                // (The ground, kept: one next to it with nothing on it isn't yet, see reachHolders)
                to = at ? this.groundAt(at.x, at.y, true) : this.reachHolder(p, ref),
                n = Math.max(1, Math.min(this.fitCount(to, item), this.carrierRoom(p, found, ref), count)),
                label = this.itemLabel(item, n);
            this.unequip(item); // (it's no longer carried as it was)
            const moved = this.takeOut(holder, item, n);
            if (finds) this.goldFound += this.countOf({inventory:{items:[moved]}}, ITEM_GOLD);
            // (Left where none of your pieces carries it, it isn't auto-collected; taken by
            // one, it can be again: see Collect.js)
            if (this._carrierOf(p, ref)) {
                delete moved.left;
            } else {
                moved.left = true;
                for (const i of to.inventory?.items ?? []) if (this.stacksWith(i, moved)) i.left = true;
            }
            this.addItem(to, moved, true);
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
            return this._playerMove(p, id, 'piece', this.takeCost(p), 'fx-take', count);
        },
        playerDrop: function(p, id, count) {
            return this._playerMove(p, id, 'ground', this.dropCost(p), 'fx-drop', count);
        },
        playerTransfer: function(p, id, ref, count) {
            return this._playerMove(p, id, ref, this.transferCost(p), 'fx-transfer', count);
        },
        
        /*  Why piece p can't take all that's in the holder ref names (see reachHolder; not
            itself): '' if it can take something of it, else 'over', 'player', 'nowhere',
            'empty', 'worn' (all there is in it is: see moveProblem), 'ap', or why the first
            thing in it doesn't fit (see addProblem). What's worn it leaves. */
        takeAllProblem: function(p, ref) {
            const from = p?.owner === 'player' && ref !== 'piece' ? this.reachHolder(p, ref, true) : null,
                all = from?.inventory?.items ?? [],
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
                retval = items.some(it => !this.addProblem(p, it, 1)) ? '' : this.addProblem(p, items[0], 1);
            }
            return retval;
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
                for (const it of from.inventory.items.filter(i => !i.equipped)) {
                    if (this.canAfford(p, cost) && !this.addProblem(p, it, 1)) {
                        took.push(this._move(p, it.id, 'piece'));
                        this.spend(p, cost);
                    }
                }
                this.fx(p.x, p.y, i18n('fx-take', took.join(', ')), '--place-ink', {});
            });
        }
    });
})(hc);
