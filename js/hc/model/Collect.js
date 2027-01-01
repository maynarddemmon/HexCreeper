/*  Auto-collect (a module included in Game): a stack one of your pieces carries (anywhere:
    in a quiver too) can be flagged (autocollect, saved; toggled in the Inventory dialog,
    for nothing), and then more of its kind on the ground on the piece's cell or next to
    it (in reach: see Terrain.reachOf), loose or in a corpse (or in what's in one), or in a
    container there that's open (a table, an open chest or cabinet: see Reach.fixtureOpen;
    not a shop's stock; Maynard, 12-12), goes onto it, as much as it has room
    for, for a take's points each time (the takeCost rule's). A new stack of a kind with
    autocollect (gold, arrows, darts) starts flagged. It takes nothing that's equipped (worn
    on a corpse). The gold it takes is found (Game.goldFound: see Items.js).
    
    What a flagged stack can't take, being full, starts another in what it's in, if that's
    a quiver or the like (quick: see Items.js) or something you flagged it in yourself, while
    there's room there, and nowhere else (Maynard, 12-26: "only the quiver or bag where you
    marked the item", not all through the pack, as it did from 12-20). The thing you flagged
    it in remembers it: collects, saved, the ids of the kinds it collects. So does one the
    last of a flagged stack is used from (thrown, shot, eaten: Maynard, 12-26, so Explore
    gathers the darts you threw), or, used straight from a hand, what it'd have been put
    away in (see Equipment.stowTargets): it goes on collecting them with none in it, till
    that's turned off on its card (see stopCollecting), or the last of the kind is taken out
    of it for something else (moved, dropped, sold).
    
    Of gold, a piece of yours that carries none picks it up too, starting a stack (one that
    carries gold it hasn't flagged doesn't), and what its flagged gold has no room for goes
    wherever the piece carries things.
    
    It happens after each of your actions and at the start of your turn, for each of your
    pieces with the points that isn't resting or asleep, while no enemy is in sight.

    What one of your pieces leaves on the ground (drops, or transfers to where none of your
    pieces carries it) is marked left, and isn't collected till one of your pieces takes it
    again. A corpse is marked searched once one of your pieces has been on or next to it
    while it could collect (so Explore detours to the corpses it hasn't looked in yet: see
    Navigation.detoursFor). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {ITEM_GOLD, rollBetween} = pkg,
        
        SCROUNGED = [35, 65], // how worn what's found among scraps is (see scrounge)
        
        // The kinds of item that come to scraps of kind on a corpse (see ItemKinds.js, tatters)
        scrapKinds = kind => pkg.items.list().filter(k => k.tatters?.into === kind);
    
    pkg.Collect = new JS.Module('Collect', {
        /*  Whether item it can be flagged to auto-collect (it stacks). */
        canAutocollect: function(it) {return this.itemKind(it).stack > 1;},
        
        /*  Whether item it, in holder, auto-collects: it's flagged, or holder collects its
            kind (see above). */
        isCollecting: function(holder, it) {
            return !!it.autocollect || !!holder?.collects?.includes(it.kind);
        },
        
        /*  Item it, and its pockets (see Reach.holdingParts), which its card stands for:
            [items]. */
        _collectors: function(it) {return [it, ...this.holdingParts(it)];},
        
        /*  The kinds that item it's card says it goes on collecting (or its pockets: those
            that have none of them now): [ids]. */
        kindsCollected: function(it) {
            return [...new Set(this._collectors(it).flatMap(x => this.collectsUnheld(x)))];
        },
        
        /*  The kinds holder (an item) collects that it has none of now: [ids]. */
        collectsUnheld: function(holder) {
            return (holder.collects ?? []).filter(kind => pkg.items.get(kind) &&
                !(holder.inventory?.items ?? []).some(it => it.kind === kind));
        },
        
        /*  Holder no longer collects kind (see above). */
        forgetCollecting: function(holder, kind) {
            if (!holder.collects) return;
            holder.collects = holder.collects.filter(k => k !== kind);
            if (!holder.collects.length) delete holder.collects;
        },
        
        /*  Piece p stops item id, which it carries, from collecting kind (see
            kindsCollected), for nothing. Returns whether it did. */
        stopCollecting: function(p, id, kind) {
            const found = p?.owner === 'player' && !this.over ? this.reachItem(p, id) : null,
                done = found?.top.ref === 'piece' && this.kindsCollected(found.item).includes(kind);
            if (done) {
                for (const x of this._collectors(found.item)) {
                    if (this.collectsUnheld(x).includes(kind)) this.forgetCollecting(x, kind);
                }
            }
            return done;
        },
        
        /** @private Holder (if it's an item) collects kind (see above; not gold,
            which goes anywhere). */
        _keepCollecting: function(holder, kind) {
            if (holder.kind !== undefined && kind !== ITEM_GOLD && !holder.collects?.includes(kind)) {
                (holder.collects ??= []).push(kind);
            }
        },
        
        /*  Piece p takes count of item it out of holder, as takeOut does, to use it (throw,
            shoot, eat it): if that's the last of a stack of yours that auto-collects, what it
            was in goes on collecting its kind (see above). Returns what was taken. */
        useUp: function(p, holder, it, count = it.count) {
            const on = p?.owner === 'player' && count >= it.count && this.canAutocollect(it) && this.isCollecting(holder, it),
                taken = this.takeOut(holder, it, count),
                to = !on ? null : holder === p ? this.stowTargets(p, taken).find(t => this.fitCount(t, taken) > 0) : holder;
            if (to) this._keepCollecting(to, it.kind);
            return taken;
        },
        
        /*  Piece p flags (or unflags) a stack it carries, item id, to auto-collect, for
            nothing. Returns whether it did. */
        toggleAutocollect: function(p, id) {
            const found = p?.owner === 'player' && !this.over ? this.reachItem(p, id) : null,
                done = found?.top.ref === 'piece' && this.canAutocollect(found.item);
            if (done) {
                if (this.isCollecting(found.holder, found.item)) {
                    delete found.item.autocollect;
                    this.forgetCollecting(found.holder, found.item.kind);
                } else {
                    found.item.autocollect = true;
                    this._keepCollecting(found.holder, found.item.kind);
                }
            }
            return done;
        },
        
        /*  What piece p collects onto: the stacks it has flagged with room for more: [{item,
            holder}], in the order it carries them (what's in a thing after it); then the
            stacks it could start (start), in a thing it carries that collects them (see
            above): one of the like of each flagged there (full or not, one for those that
            stack together: item the first of them), and of each kind it has none of (item a
            stand-in, with none in it); then, of gold, one of the like of what it has flagged
            wherever it carries things (holder p, like), or if it carries none, one to start
            (a stand-in, holder p). */
        collectingStacks: function(p) {
            const out = [], starts = [], anywhere = [],
                bare = it => ({...it, equipped:false}),
                look = holder => {
                    const likes = [];
                    for (const it of holder.inventory?.items ?? []) {
                        if (this.canAutocollect(it) && this.isCollecting(holder, it)) {
                            if (it.count < this.itemKind(it).stack) out.push({item:it, holder});
                            if (!likes.some(x => this.stacksWith(bare(x), bare(it)))) likes.push(it);
                        }
                        if (it.inventory) look(it);
                    }
                    if (holder !== p) {
                        starts.push(...likes.filter(it => holder.collects?.includes(it.kind) || this.inventoryLimits(holder).quick)
                            .map(item => ({item, holder, start:true})),
                            ...this.collectsUnheld(holder).map(kind => ({item:{kind, count:0}, holder, start:true})));
                    }
                    anywhere.push(...likes.filter(it => it.kind === ITEM_GOLD)
                        .map(item => ({item, holder:p, start:true, like:true})));
                };
            look(p);
            out.push(...starts, ...anywhere);
            if (!this.countOf(p, ITEM_GOLD)) out.push({item:{kind:ITEM_GOLD, count:0}, holder:p, start:true});
            return out;
        },
        
        /*  Whether item it, on the ground, is what's collected onto stack (one of
            collectingStacks'): it stacks with it, or a stand-in, it's of its kind (one that
            stacks, that isn't soaked). */
        collectsOnto: function(stack, it) {
            return stack.item.count > 0 ? this.stacksWith({...stack.item, equipped:false}, it) :
                stack.item.kind === it.kind && this.stacksWith(it, it) && !this.soakAdjective(it);
        },
        
        /*  How many of what's at from ({item, holder}, on the ground) piece p could put
            onto stack (one of collectingStacks'), now (see nextCollect): as many as there
            are, but no more than the stack, and what it's in, have room for (a new stack
            where p carries things: than there's room for there, like's not in a hand), nor
            more than p can carry, or what it's in is in (a pouch in a pack: see
            Reach.carrierRoom). */
        collectCount: function(p, stack, from) {
            const it = from.item,
                k = this.itemKind(it),
                room = this.carrierRoom(p, {...from, top:{ref:'ground'}}, stack.holder === p ? 'piece' : stack.holder.id);
            if (stack.start) {
                // (A stack to start needs room for one, as well: see Items.fitCount)
                return Math.min(it.count, k.stack, this.fitCount(stack.holder, it), room,
                    stack.like ? this.stowCount(p, it, {hands:false}) : Infinity);
            }
            const fits = this.fitsByLimit(stack.holder, it);
            return Math.min(it.count, k.stack - stack.item.count, fits.weight, fits.volume, room);
        },
        
        /*  What's on the ground on (x, y), loose or in what's there (a corpse, or a pouch
            in one), that isn't equipped, in piece p's reach (see Swimming.lyingInReach), and
            with containers, what's in an open container there (see Reach.fixtureOpen; not a
            shop's), if that is: [{item, holder}]. */
        _groundItems: function(p, x, y, containers = false) {
            const out = [],
                look = (holder, items = holder.inventory?.items ?? []) => {
                    for (const it of items) {
                        if (!it.equipped) out.push({item:it, holder});
                        if (it.inventory) look(it);
                    }
                },
                g = this.groundAt(x, y),
                f = containers && this.inReach(p, x, y) ? this.fixtureAt(x, y) : null;
            if (g) look(g, this.lyingInReach(p, x, y));
            if (f?.inventory && !this.fixtureType(f).shop && this.fixtureOpen(f)) look(f);
            return out;
        },
        
        /*  What piece p would collect next (see above, but whether it can now): {stack
            ({item, holder}: the flagged stack), from ({item, holder}: where it comes from),
            count}, or null. */
        nextCollect: function(p) {
            const stacks = p?.owner === 'player' ? this.collectingStacks(p) : [];
            if (!stacks.length) return null;
            for (const {x, y} of this.cellsAround(p)) {
                for (const from of this._groundItems(p, x, y, true)) {
                    if (from.item.left) continue;
                    // (Each flagged stack it could go onto, in turn, till one has room for some:
                    // one may be full, or in something full, a quiver, say)
                    // (then a new stack, if there's room for one: see collectingStacks)
                    for (const stack of stacks) {
                        if (!this.collectsOnto(stack, from.item)) continue;
                        const count = this.collectCount(p, stack, from);
                        if (count >= 1) return {stack, from, count};
                    }
                }
            }
            return null;
        },
        
        /*  Whether piece p could collect now (see above): yours, not resting or asleep, no
            enemy in sight (nor a creature generator: see Spawners.generatorsInSight), and the
            points for a take. */
        canCollect: function(p) {
            return this.canAct(p, 'takeCost') && !this.isDown(p) && !this.enemyInSight();
        },
        
        /*  Whether there's an enemy in your sight, or a creature generator (see
            Spawners.generatorsInSight), near enough to matter (see Stealth.enemiesNear). */
        enemyInSight: function() {
            return this.enemiesNear().length > 0 || this.generatorsInSight().length > 0;
        },
        
        /*  Piece p collects what it would next (see nextCollect), for a take's points, if
            it can. Returns whether it did. */
        collectOnce: function(p) {
            const c = this.canCollect(p) ? this.nextCollect(p) : null;
            if (c) {
                const {stack, from, count} = c,
                    label = this.itemLabel(from.item, count),
                    taken = this.takeOut(from.holder, from.item, count);
                if (stack.like) {
                    // (Where it carries things, not in a hand: see Equipment.stow, and above)
                    taken.autocollect = true;
                    this.stow(p, taken, {hands:false, force:true});
                } else if (stack.start) {
                    taken.autocollect = true;
                    // (In what collects it; or p, where it carries things: see Equipment.stow)
                    this.putItem(stack.holder, taken);
                } else {
                    this.joinStack(stack.holder, stack.item, taken);
                }
                if (taken.kind === ITEM_GOLD) this.goldFound += count;
                this.tidyAround(p);
                this.spend(p, this.takeCost(p));
                this.fx(p.x, p.y, '+' + label, '--place-ink', {});
                this.logCombat({kind:'collect', a:this.whoOf(p), what:label, ...taken.kind === ITEM_GOLD ? {gold:true} : {}});
            }
            return !!c;
        },
        
        /*  Piece p of yours collects what it would next (see collectOnce), as an action of
            yours (see Game.doAction): Explore's. Returns whether it did. */
        playerCollect: function(p) {
            // (It spends as it collects)
            return this.doAction(p, true, false, () => this.collectOnce(p));
        },
        
        /*  Marks the corpses on piece p's cell or next to it (in reach: see
            Terrain.reachOf) searched (see above). */
        searchAround: function(p) {
            for (const {x, y} of this.cellsAround(p)) {
                for (const {item} of this._groundItems(p, x, y)) {
                    if (item.remainsOf && item.inventory) item.searched = true;
                }
            }
        },
        
        /*  Piece p looks through corpse (Maynard, 12-27: Scrounger), if it has a trait for it
            (see Traits.js, scrounges) and none of yours has yet (corpse.picked, saved: nor
            taken anything out of it, see Reach._takeFound; what's collected by itself
            doesn't count): by that chance, one of the scraps loose in it turns out to be
            something of what comes to such scraps (see scrapKinds), the cheaper the likelier,
            worn. Not of taking, what p has its hands on just now. Logged, and shown. Returns
            what it found, or null. */
        scrounge: function(p, corpse, taking = null) {
            const chance = corpse.picked ? 0 : this.traitSum(p, 'scrounges');
            if (!(chance > 0)) return null;
            corpse.picked = true;
            const rng = this.rngFor('scrounge', corpse.id),
                scraps = corpse.inventory.items.filter(it => it !== taking && !it.equipped && scrapKinds(it.kind).length);
            if (!scraps.length || rng() * 100 >= chance) return null;
            const scrap = scraps[Math.floor(rng() * scraps.length)], kinds = scrapKinds(scrap.kind),
                odds = kinds.map(k => 1 / (1 + (k.value ?? 0)));
            let r = rng() * odds.reduce((a, b) => a + b, 0), i = 0;
            while (i < kinds.length - 1 && r >= odds[i]) r -= odds[i++];
            this.takeOut(corpse, scrap, 1);
            const it = this.makeItem(kinds[i].id);
            if (this.isDurable(it)) this.setDurability(it, rollBetween(...SCROUNGED, rng));
            this.addItem(corpse, it, true);
            const label = this.itemLabel(it);
            this.logCombat({kind:'scrounged', a:this.whoOf(p), what:label, corpse:this.itemName(corpse)});
            this.fx(p.x, p.y, i18n('fx-scrounged', label), '--gain', {follow:p.id});
            return it;
        },
        
        /*  Piece p looks through each corpse on its cell or next to it, in reach (see
            scrounge). */
        scroungeAround: function(p) {
            if (!(this.traitSum(p, 'scrounges') > 0)) return;
            for (const {x, y} of this.cellsAround(p)) {
                for (const {item} of this._groundItems(p, x, y)) if (item.remainsOf && item.inventory) this.scrounge(p, item);
            }
        },
        
        /*  Piece p is taking something (taking, if given) out of holder, or something in it, at
            the top of which is ground: any corpse it's in has been picked over (see scrounge),
            by p first, if it can. */
        pickOver: function(p, holder, ground, taking = null) {
            for (const it of ground?.inventory?.items ?? []) {
                if (it.remainsOf && it.inventory && !it.picked && (it === holder || this.findItem(it, holder.id))) {
                    this.scrounge(p, it, taking);
                    it.picked = true;
                }
            }
        },
        
        /*  Each of your pieces collects all it can (see above), and looks in the corpses
            round it. */
        autoCollect: function() {
            if (this.over) return;
            // (Those who look for more, before anything's taken, enemies about or not: see
            // scrounge)
            for (const p of this.piecesOf('player')) if (!this.isDown(p)) this.scroungeAround(p);
            if (this.enemyInSight()) return;
            for (const p of this.piecesOf('player')) {
                if (this.isDown(p)) continue;
                this.searchAround(p);
                while (this.collectOnce(p));
            }
        }
    });
})(hc);
