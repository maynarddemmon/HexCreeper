/*  What eats metal (Maynard, 12-27: the Skarumam, the "rust monster", and its larva, the
    Ixskaru; a module included in Game).
    
    An enemy with a trait's "eats" (see Traits.js), {smells, near, grows:{into, grams}},
    wanders its map eating the metal that's left lying about: loose, in a corpse, in a sack
    or whatever else is on the ground (what's in a chest is safe). Metal is anything made of
    one (its kind's material: environs.json5's "metal"), coins too.
    
    It goes by smell, not by sight, so neither walls nor Stealth are any use (see preyOf):
    within smells hexes it knows of metal on the ground, and of those of your pieces that
    have some equipped; the rest it notices within near. What's only carried, in a pack or a
    purse, it doesn't smell. It goes for what's lying about before it goes for you, and for
    you, but not for scraps (Maynard, 12-28: there are bits of it all over: see Litter.js):
    with one of yours to go for, only for BAIT grams of it or more on a cell (a dagger, an
    armful of scraps). It goes for those with metal equipped first; once one of yours has
    attacked it (p.provoked, saved), it's after all of them, however far, and only stops for
    as much where it is. Every other enemy leaves it be, and it them. (What it does with its turn:
    SquadAI.graze.)
    
    Eating what's within its reach is an action, a thing (or a stack) at a time (see
    eatLoose), and it counts what it's eaten (p.eaten, grams, saved): one that grows, into
    another kind of enemy, does at grows' grams (see fed); one that leaves something (Maynard,
    12-28: a Skarumam's ore, Feyruda), an item for each so many grams, drops it where it is
    as it's eaten them, and killed, the one it was making is in it, if it was half done (see
    unfinished).
    
    Its bite ("corrodes", [least, most]: see corrode) takes that much durability off
    something metal its target has equipped, any as likely. If it has nothing metal
    equipped, something metal it carries: durability, or one of a stack, or as many coins. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {ITEM_GOLD} = pkg,
        NEST_FAR = 20,  // how many steps from where a map's come into its nest is, at least (see placeNests)
        NEST_APART = 30, // how many hexes apart its nests are, if there's room
        ANYWHERE = 400, // ...and at most
        BAIT = 500;     // how much metal on a cell (grams) draws it off one of your pieces
    
    pkg.MetalEaters = new JS.Module('MetalEaters', {
        /*  What piece p's trait has it eat (see above): {smells, near, grows, leaves (null each if not)}, or
            null for one that doesn't. */
        eatsOf: function(p) {return p ? this.traitsWith(p, 'eats')[0]?.eats ?? null : null;},
        
        /*  Whether item it's made of metal (see above). */
        isMetal: function(it) {
            const kind = this.itemKind(it);
            return !kind.fluid && !this.isLiquid(it) && !!pkg.solids.getMaterial(kind.material)?.metal;
        },
        
        /*  What piece p has equipped that's metal (see Equipment.equipment). */
        metalOn: function(p) {return this.equipment(p).filter(it => this.isMetal(it));},
        
        /*  The metal in holder, at any depth, but in what's metal itself: [{item, holder}]. */
        metalIn: function(holder) {
            return (holder?.inventory?.items ?? []).flatMap(item => !this.itemKind(item).innate && this.isMetal(item) ?
                [{item, holder}] : this.metalIn(item));
        },
        
        // ---- Who it goes for ----
        /*  Those of your pieces enemy e, which eats metal, goes for (see above), but on a safe
            map: once it's been attacked, all of them; else those with metal on within smells
            of it, or with none, those within near. */
        preyOf: function(e) {
            const {smells, near} = this.eatsOf(e),
                players = this.piecesOf('player').filter(p => !this.mapAt(p.x, p.y)?.safe);
            if (e.provoked) return players;
            const metal = players.filter(p => this.cellDist(p, e) <= smells && this.metalOn(p).length);
            return metal.length ? metal : players.filter(p => this.cellDist(p, e) <= near);
        },
        
        // ---- Eating ----
        /*  How much metal there is in holder (see metalIn), grams. */
        metalWeight: function(holder) {return this.metalIn(holder).reduce((n, {item}) => n + this.itemKind(item).weight * item.count, 0);},
        
        /*  The least on a cell piece p stops for, grams, as things are: BAIT, with one of your
            pieces to go for (see preyOf), else any. */
        stopsFor: function(p) {return this.preyOf(p).length ? BAIT : 0;},
        
        /*  The cells with metal on the ground (see metalIn), least grams of it or more, within n
            of piece p, on its map: [{x, y}]. */
        metalNear: function(p, n, least = 0) {
            const m = this.mapOf(p);
            return [...this.world.ground.values()].filter(g => this.cellDist(p, g) <= n && this.mapAt(g.x, g.y) === m &&
                (w => w > 0 && w >= least)(this.metalWeight(g))).map(({x, y}) => ({x, y}));
        },
        
        /*  Piece p eats something metal lying within its reach (on its cell first), if there
            is any: a thing, or a stack, what was in it left there. Shown, and logged. (What it
            costs is the caller's to spend.) Only off a cell with least grams of it or more.
            Returns whether it did. */
        eatLoose: function(p, least = 0) {
            for (const [x, y] of [[p.x, p.y], ...this.neighbors(p.x, p.y)]) {
                const found = this.inReach(p, x, y) ? this.metalIn(this.groundAt(x, y))[0] : null;
                if (!found || this.metalWeight(this.groundAt(x, y)) < least) continue;
                const {item, holder} = found, what = this.itemLabel(item);
                this.rememberGround(this.groundAt(x, y));
                this.unequip(item);
                this.takeOut(holder, item);
                for (const q of [...item.inventory?.items ?? []]) {
                    if (this.isLiquid(q)) this.addToMix(x, y, q.parts); else if (!this.itemKind(q).innate) this.addItem(this.groundAt(x, y, true), q, true);
                }
                this.tidyGround(x, y);
                this.logCombat({kind:'ate-metal', a:this.whoOf(p), what});
                this.fx(p.x, p.y, i18n('fx-ate'), '--miss', {follow:p.id});
                this.fed(p, this.itemKind(item).weight * item.count);
                return true;
            }
            return false;
        },
        
        /*  Piece p has eaten grams of metal (see above): it may grow, or leave something. */
        fed: function(p, grams) {
            const {grows, leaves} = this.eatsOf(p) ?? {};
            p.eaten = (p.eaten ?? 0) + Math.max(0, grams);
            if (grows && p.eaten >= grows.grams && this.pieces.has(p.id)) this.growInto(p, grows.into);
            const n = leaves ? Math.floor(p.eaten / leaves.grams) : 0;
            if (n > 0 && this.pieces.has(p.id)) {
                const it = this.makeItem(leaves.item, n), what = this.itemLabel(it);
                p.eaten -= n * leaves.grams;
                this.addItem(this.groundAt(p.x, p.y, true), it, true);
                this.world.changed();
                this.logCombat({kind:'left-ore', a:this.whoOf(p), what});
                this.fx(p.x, p.y, i18n('fx-left-ore', what), '--gain', {});
            }
        },
        
        /*  What piece p, dead, was making of what it's eaten (see above): a list of it, if it
            was half done, or an empty one (see Items.leaveRemains). */
        unfinished: function(p) {
            const leaves = this.eatsOf(p)?.leaves;
            return leaves && (p.eaten ?? 0) >= leaves.grams / 2 ? [this.makeItem(leaves.item, 1)] : [];
        },
        
        /*  Enemy p becomes another kind of enemy, with id into, as many levels over its kind's
            as it was over its own, whole again. Shown, and logged. */
        growInto: function(p, into) {
            const was = this.whoOf(p), over = p.level - (pkg.enemies.get(p.enemyId)?.level ?? 1), {ap} = p;
            this.giveProfile(p, into);
            this.raiseLevel(p, over);
            Object.assign(p, {ap, eaten:0});
            delete p.might; // (see SquadAI.noteSquad)
            this.logCombat({kind:'grew', a:was, into:pkg.enemies.get(into)?.name ?? into});
            this.fx(p.x, p.y, i18n('fx-grew'), '--alert', {follow:p.id});
        },
        
        // ---- Its bite ----
        /*  Piece a's blow has landed on piece d: with a trait for it (see Traits.js, corrodes),
            it eats at something metal d has (see above). Shown, and logged. Returns what it
            bit, or null. */
        corrode: function(a, d) {
            const range = this.traitsWith(a, 'corrodes')[0]?.corrodes;
            if (!range) return null;
            const on = this.metalOn(d).filter(it => this.durabilityOf(it) !== 0),
                all = on.length ? on.map(item => ({item, holder:null})) : this.metalIn(d).filter(({item}) => this.durabilityOf(item) !== 0);
            if (!all.length) return null;
            const {item} = all[Math.floor(this.combatRoll() * all.length)],
                n = this.rollRange(...range), kind = this.itemKind(item), wears = this.isDurable(item),
                lost = wears ? Math.min(n, this.durabilityOf(item)) : Math.min(item.count, item.kind === ITEM_GOLD ? n : 1),
                what = wears ? this.itemName({...item, durability:undefined}) : this.itemLabel(item, lost);
            this.logCombat({kind:wears ? 'corroded' : 'ate-carried', a:this.whoOf(a), d:this.whoOf(d), what, n:lost});
            this.fx(d.x, d.y, i18n(wears ? 'fx-corroded' : 'fx-ate-carried', what, lost), '--dmg', {});
            if (wears) {
                this.wearBy(d, item, lost);
            } else {
                const found = this.findItem(d, item.id);
                this.takeOut(found.holder, item, lost);
            }
            this.fed(a, wears ? kind.weight * lost / pkg.durability.WHOLE : kind.weight * lost);
            return item;
        },
        
        // ---- Where they come from ----
        /*  Map m has just been made: the nests its file has (its def's nests, {kind, count}, a
            fixture kind's id: a creature generator, mostly, and how many) stand somewhere in it
            (Maynard, 12-27: a black stalagmite on every cavern level; 12-28: two): out in the
            open, so they're in nobody's way, NEST_FAR steps at least from where it's come
            into, and NEST_APART hexes from each other, or as near that as there is. Returns
            them. */
        placeNests: function(m) {
            const {kind, count} = m.def?.nests ?? {}, out = [];
            if (!kind) return out;
            const home = {x:m.origin[0], y:m.origin[1]},
                clear = (x, y) => m.has(x, y) && m.isMade(x, y) && this.isOpen(x, y) && !this.world.fixtures.has(this.key(x, y)) &&
                    !this.liquidOn(x, y) && !this.groundAt(x, y)?.inventory.items.length,
                all = [...this.distanceField([home], ANYWHERE)].map(([k, d]) => [...pkg.keyCell(k), d]),
                cells = all.filter(([x, y]) => clear(x, y) && this.neighbors(x, y).every(([nx, ny]) => clear(nx, ny))),
                far = cells.filter(([,, d]) => d >= NEST_FAR),
                apart = ([x, y]) => Math.min(NEST_APART, ...out.map(f => pkg.hexDist(f, {x, y})));
            let from = far.length ? far : cells;
            for (let i = 0; i < count && from.length; i++) {
                const most = from.reduce((n, c) => Math.max(n, apart(c)), 0), best = from.filter(c => apart(c) >= most),
                    [x, y] = best[Math.floor(this.rngFor('nest', i)() * best.length)], f = this.makeFixture(x, y, kind, this.rngFor('nest', i, 'made'));
                this.gameMap.fixtures.set(this.key(x, y), f);
                out.push(f);
                from = from.filter(c => pkg.hexDist({x:c[0], y:c[1]}, f) > 2);
            }
            m._walkable = all.map(([x, y]) => [x, y]); // (see Spawners.cellsAbroad)
            this.world.changed();
            return out;
        }
    });
})(hc);
