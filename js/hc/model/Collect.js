/*  Auto-collect (a module included in Game): a stack one of your pieces carries (anywhere:
    in a quiver too) can be flagged (autocollect, saved; toggled in the Inventory dialog,
    for nothing), and then more of its kind on the ground on the piece's cell or next to
    it (in reach: see Terrain.reachOf), loose or in a corpse (or in what's in one), or in a
    container there that's open (a table, an open chest or cabinet: see Reach.fixtureOpen;
    not a shop's stock; Maynard, 12-12), goes onto it, as much as it has room
    for, for a take's points each time (the takeCost rule's). What a flagged stack can't
    take (it's full, or what it's in is: a quiver with no room left) starts a new stack,
    flagged too, where the piece carries things (Maynard, 12-20: see Equipment.stow; not in
    a hand), if there's room for it there. Of gold, a piece of yours that carries none
    picks it up too, starting a stack (one that carries gold it hasn't flagged doesn't).
    Nothing else starts a stack. It takes nothing that's equipped (worn on a corpse). A new
    stack of a kind with autocollect (gold) starts flagged. The gold it takes is found
    (Game.goldFound: see Items.js).

    It happens after each of your actions and at the start of your turn, for each of your
    pieces with the points that isn't resting or asleep, while no enemy is in sight.

    What one of your pieces leaves on the ground (drops, or transfers to where none of your
    pieces carries it) is marked left, and isn't collected till one of your pieces takes it
    again. A corpse is marked searched once one of your pieces has been on or next to it
    while it could collect (so Explore detours to the corpses it hasn't looked in yet: see
    Navigation.exploreGoal). */
(pkg => {
    'use strict';
    
    const {ITEM_GOLD} = pkg;
    
    pkg.Collect = new JS.Module('Collect', {
        /*  Whether item it can be flagged to auto-collect (it stacks). */
        canAutocollect: function(it) {return this.itemKind(it).stack > 1;},
        
        /*  Piece p flags (or unflags) a stack it carries, item id, to auto-collect, for
            nothing. Returns whether it did. */
        toggleAutocollect: function(p, id) {
            const found = p?.owner === 'player' && !this.over ? this.reachItem(p, id) : null,
                done = found?.top.ref === 'piece' && this.canAutocollect(found.item);
            if (done) {
                if (found.item.autocollect) {
                    delete found.item.autocollect;
                } else {
                    found.item.autocollect = true;
                }
            }
            return done;
        },
        
        /*  The stacks piece p has flagged with room for more: [{item, holder}], in the
            order it carries them (what's in a thing after it); then a new stack of each
            like of them (full or not, one for those that stack together: item the first of
            them, holder p, start, like: see above); then, if it carries no gold, a stack of
            it to start (item a stand-in, with none in it; holder p; start). */
        collectingStacks: function(p) {
            const out = [], likes = [],
                look = holder => {
                    for (const it of holder.inventory?.items ?? []) {
                        if (it.autocollect && it.count < this.itemKind(it).stack) out.push({item:it, holder});
                        if (it.autocollect && !likes.some(x => this.stacksWith({...x, equipped:false}, {...it, equipped:false}))) {
                            likes.push(it);
                        }
                        if (it.inventory) look(it);
                    }
                };
            look(p);
            for (const it of likes) out.push({item:it, holder:p, start:true, like:true});
            if (!this.countOf(p, ITEM_GOLD)) out.push({item:{kind:ITEM_GOLD, count:0}, holder:p, start:true});
            return out;
        },
        
        /*  How many of what's at from ({item, holder}, on the ground) piece p could put
            onto stack (one of collectingStacks'), now (see nextCollect): as many as there
            are, but no more than the stack, and what it's in, have room for (a new stack:
            than there's room for where p carries things, like's not in a hand), nor more
            than p can carry (see Reach.carrierRoom). */
        collectCount: function(p, stack, from) {
            const it = from.item,
                k = this.itemKind(it),
                room = this.carrierRoom(p, {...from, top:{ref:'ground'}}, 'piece');
            if (stack.start) {
                // (A stack to start needs room for one, as well: see Items.fitCount)
                return Math.min(it.count, this.fitCount(p, it), room,
                    stack.like ? this.stowCount(p, it, {hands:false}) : Infinity);
            }
            const fits = this.fitsByLimit(stack.holder, it);
            return Math.min(it.count, k.stack - stack.item.count, fits.weight, fits.volume, room);
        },
        
        /*  What's on the ground on (x, y), loose or in what's there (a corpse, or a pouch
            in one), that isn't equipped, and with containers, what's in an open container
            there (see Reach.fixtureOpen; not a shop's): [{item, holder}]. */
        _groundItems: function(x, y, containers = false) {
            const out = [],
                look = holder => {
                    for (const it of holder.inventory?.items ?? []) {
                        if (!it.equipped) out.push({item:it, holder});
                        if (it.inventory) look(it);
                    }
                },
                g = this.groundAt(x, y),
                f = containers ? this.fixtureAt(x, y) : null;
            if (g) look(g);
            if (f?.inventory && !this.fixtureType(f).shop && this.fixtureOpen(f)) look(f);
            return out;
        },
        
        /*  What piece p would collect next (see above, but whether it can now): {stack
            ({item, holder}: the flagged stack), from ({item, holder}: where it comes from),
            count}, or null. */
        nextCollect: function(p) {
            const stacks = p?.owner === 'player' ? this.collectingStacks(p) : [];
            if (!stacks.length) return null;
            // (Only in reach: see Terrain.cellsAround)
            for (const {x, y} of this.cellsAround(p, 'hand')) {
                for (const from of this._groundItems(x, y, true)) {
                    if (from.item.left) continue;
                    // (Each flagged stack it could go onto, in turn, till one has room for some:
                    // one may be full, or in something full, a quiver, say)
                    // (then a new stack of its like, where p carries things, if there's room)
                    for (const stack of stacks) {
                        if (!this.stacksWith({...stack.item, equipped:false}, from.item)) continue;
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
            Spawners.generatorsInSight). */
        enemyInSight: function() {
            return this.piecesOf('enemy').some(e => this.inSight(e.x, e.y)) || this.generatorsInSight().length > 0;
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
                    this.putItem(p, taken); // (where it carries things: see Equipment.stow)
                } else {
                    this.moveSoaked(taken, stack.item, count); // (see Absorbents.js)
                    stack.item.count += count;
                    this.soonerDecay(stack.item, taken);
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
            for (const {x, y} of this.cellsAround(p, 'hand')) {
                for (const {item} of this._groundItems(x, y)) {
                    if (item.remainsOf && item.inventory) item.searched = true;
                }
            }
        },
        
        /*  Each of your pieces collects all it can (see above), and looks in the corpses
            round it. */
        autoCollect: function() {
            if (this.over || this.enemyInSight()) return;
            for (const p of this.piecesOf('player')) {
                if (this.isDown(p)) continue;
                this.searchAround(p);
                while (this.collectOnce(p));
            }
        }
    });
})(hc);
