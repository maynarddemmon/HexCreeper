/*  What eats what lies about (a module included in Game): the Skarumam (Maynard, 12-27: the
    "rust monster"), which eats metal, and the Skagolir (Maynard, 12-28), which eats what was
    alive or made of it, corpses, food, cloth, leather and wood; and their larvae, the Ixskaru
    and the Ixskagol.
    
    An enemy with a trait's "eats" (see Traits.js), {of, smells, near, mouthful, grows:{into,
    grams}, leaves:{item, grams}}, wanders its map eating what it eats that's left lying about:
    loose, in a corpse, in a sack or whatever else is on the ground (what's in a chest is
    safe). What it eats is what's made of one of its of, materials' ids (environs.json5), or
    "metal", any that's a metal (coins too), or "ore", any that's an ore (counting only the
    metal in it), and veins of it too, with nothing better about (see Veins.js); not what's
    liquid, burning (a torch), or about to hatch.
    
    It goes by smell, not by sight, so neither walls nor Stealth are any use (see preyOf):
    within smells hexes it knows of what it eats on the ground, and of those of your pieces
    that have some equipped; the rest it notices within near. What's only carried, in a pack or
    a purse, it doesn't smell. It goes for what's lying about before it goes for you, but not
    for scraps (Maynard, 12-28: there are bits of metal all over: see Litter.js): with one of
    yours to go for, only for BAIT grams of it or more on a cell (a dagger, an armful of
    scraps). It goes for those with some equipped first; once one of yours has attacked it
    (p.provoked, saved), it's after all of them, however far, and only stops for as much where
    it is, that it can eat at once. Every other enemy leaves it be, and it them. (What it does
    with its turn: SquadAI.graze.)
    
    Eating what's within its reach is an action, a thing (or a stack) at a time (see
    eatLoose); with a mouthful, no more than that many grams: as many of a stack, and what's
    heavier (a corpse) takes it an action for each (how much is gone: the item's bitten,
    saved). What it doesn't eat of what the thing would have come to in time is left (a
    corpse's bones), and what was in it. It counts what it's eaten (p.eaten, grams, saved): one
    that grows, into another kind of enemy, does at grows' grams (see fed); one that leaves
    something (Maynard, 12-28: a Skarumam's ore, a Skagolir's egg), an item for each so many
    grams, drops it where it is as it's eaten them, and killed, the one it was making is in it,
    if it was half done (see unfinished).
    
    Its bite ("corrodes", [least, most]: see corrode) takes that much durability off
    something it eats that its target has equipped, any as likely. If it has none equipped,
    something of the kind it carries: durability, or one of a stack, or as many coins. (Not
    clothes and bags, that don't wear: see isSpared.)
    
    What hatches (an item kind's "hatches", an enemy's id; Maynard, 12-28: a Skagolir's egg)
    does where it is as its decay's countdown runs out, carried or in a chest too: see hatch. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {ITEM_GOLD} = pkg,
        NEST_FAR = 20,  // how many steps from where a map's come into its nest is, at least (see placeNests)
        ANYWHERE = 400, // ...and at most
        NEST_APART = 30, // how many hexes apart its nests are, if there's room
        BAIT = 500,     // how much of what it eats on a cell (grams) draws it off one of your pieces
        SATED = 150,    // for how many turns, having left something, it's not after a vein (see Veins.gnaws)
        METAL = 'metal', ORE = 'ore'; // (Among what it eats: anything that's a metal; or an ore)
    
    pkg.EATS_ORE = ORE;
    
    pkg.Devourers = new JS.Module('Devourers', {
        /*  What piece p's trait has it eat (see above): {of, smells, near, mouthful, grows, leaves (the
            last three null if it has none)}, or null for one that doesn't. */
        eatsOf: function(p) {return p ? this.traitsWith(p, 'eats')[0]?.eats ?? null : null;},
        
        /*  Whether one that eats (eatsOf's) eats item it (see above). */
        isEaten: function(eats, it) {
            const kind = this.itemKind(it), m = pkg.solids.getMaterial(kind.material);
            return !!m && !kind.fluid && !this.isLiquid(it) && !kind.hatches && !(m.burns && this.isLit(it)) &&
                (eats.of.includes(kind.material) || (!!m.metal && eats.of.includes(METAL)) || (m.ore > 0 && eats.of.includes(ORE)));
        },
        
        /*  What piece p has equipped (see Equipment.equipment) that eats has it eat. */
        eatenOn: function(eats, p) {return this.equipment(p).filter(it => this.isEaten(eats, it));},
        
        /*  What eats has one eat in holder, at any depth, but in what's eaten itself: [{item,
            holder}]. */
        eatenIn: function(eats, holder) {
            return (holder?.inventory?.items ?? []).flatMap(item => !this.itemKind(item).innate && this.isEaten(eats, item) ?
                [{item, holder}] : this.eatenIn(eats, item));
        },
        
        /*  What's left of item it once it's eaten: what it would have come to in time, if that's
            a thing that isn't eaten (a corpse's bones), a kind's id, or null. */
        restOf: function(eats, it) {
            const into = this.itemKind(it).decay?.into, kind = into ? pkg.items.get(into) : null;
            return kind && !kind.fluid && !kind.loose && !this.isEaten(eats, {kind:into, count:1}) ? into : null;
        },
        
        /*  How much there is to eat of item it (all of it), grams: less what's left of it, and
            what's gone already (see above); of an ore, the metal in it. */
        eatenGrams: function(eats, it) {
            const rest = this.restOf(eats, it), {ore} = pkg.solids.getMaterial(this.itemKind(it).material) ?? {};
            return (ore > 0 ? ore / 100 : 1) * Math.max(0, (this.itemKind(it).weight - (rest ? pkg.items.get(rest).weight : 0)) * it.count - (it.bitten ?? 0));
        },
        
        // ---- Who it goes for ----
        /*  Those of your pieces enemy e, which eats, goes for (see above), but on a safe map:
            once it's been attacked, all of them; else those with some of what it eats on
            within smells of it, or with none, those within near. */
        preyOf: function(e) {
            const eats = this.eatsOf(e), {smells, near} = eats,
                players = this.piecesOf('player').filter(p => !this.mapAt(p.x, p.y)?.safe);
            if (e.provoked) return players;
            const smelled = players.filter(p => this.cellDist(p, e) <= smells && this.eatenOn(eats, p).length);
            return smelled.length ? smelled : players.filter(p => this.cellDist(p, e) <= near);
        },
        
        // ---- Eating ----
        /*  How much there is in holder of what eats has one eat (see eatenIn), grams. */
        eatenWeight: function(eats, holder) {return this.eatenIn(eats, holder).reduce((n, {item}) => n + this.eatenGrams(eats, item), 0);},
        
        /*  The least on a cell piece p stops for, grams, as things are: BAIT, with one of your
            pieces to go for (see preyOf), else any. */
        stopsFor: function(p) {return this.preyOf(p).length ? BAIT : 0;},
        
        /*  The cells with something piece p eats on the ground (see eatenIn), least grams of it or
            more, within n of it, on its map: [{x, y}]. */
        eatenNear: function(p, n, least = 0) {
            const m = this.mapOf(p), eats = this.eatsOf(p);
            return [...m.own(m.ground)].filter(g => this.cellDist(p, g) <= n &&
                (w => w > 0 && w >= least)(this.eatenWeight(eats, g))).map(({x, y}) => ({x, y}));
        },
        
        /*  Piece p eats something it eats lying within its reach (on its cell first), if there
            is any: a thing, or a stack, or a mouthful of it (see above), what was in it left
            there, and its bones. Shown, and logged as it's finished. (What it costs is the
            caller's to spend.) Only off a cell with least grams of it or more; and once it's been
            attacked, not what would take it longer. Returns whether it did. */
        eatLoose: function(p, least = 0) {
            const eats = this.eatsOf(p), most = eats.mouthful ?? Infinity;
            for (const [x, y] of [[p.x, p.y], ...this.neighbors(p.x, p.y)]) {
                const near = this.lyingInReach(p, x, y),
                    all = this.eatenIn(eats, this.groundAt(x, y)).filter(({item}) => near.some(it => it === item || this.findItem(it, item.id))),
                    found = all.find(({item}) => this.eatenGrams(eats, item) / item.count <= most) ?? (p.provoked ? null : all[0]);
                if (!found || this.eatenWeight(eats, this.groundAt(x, y)) < least) continue;
                const {item, holder} = found, each = this.eatenGrams(eats, item) / item.count,
                    n = Math.min(item.count, Math.max(1, Math.floor(most / each))), whole = n === item.count;
                this.rememberGround(this.groundAt(x, y));
                this.fx(p.x, p.y, i18n('fx-ate'), '--miss', {follow:p.id});
                if (each > most) {
                    item.bitten = (item.bitten ?? 0) + most;
                    this.fed(p, most);
                    return true;
                }
                const what = this.itemLabel(item, n), rest = this.restOf(eats, item);
                this.unequip(item);
                this.takeOut(holder, item, n);
                if (whole) {
                    if (rest) {
                        const left = this.makeItem(rest, n);
                        if (item.remainsOf) {
                            left.remainsOf = item.remainsOf;
                            left.name = this.remainsName(left);
                        }
                        this.addItem(this.groundAt(x, y, true), left, true);
                    }
                    for (const q of [...item.inventory?.items ?? []]) {
                        if (this.isLiquid(q)) {
                            this.addToMix(x, y, q.parts);
                        } else if (!this.itemKind(q).innate) {
                            this.unequip(q);
                            this.addItem(this.groundAt(x, y, true), q, true);
                        }
                    }
                }
                this.tidyGround(x, y);
                this.logCombat({kind:'ate-loose', a:this.whoOf(p), what});
                this.fed(p, each * n);
                return true;
            }
            return false;
        },
        
        /*  Piece p has eaten so many grams (see above): it may grow, or leave something. */
        fed: function(p, grams) {
            const {grows, leaves} = this.eatsOf(p) ?? {};
            p.eaten = (p.eaten ?? 0) + Math.max(0, grams);
            if (grows && p.eaten >= grows.grams && this.pieces.has(p.id)) this.growInto(p, grows.into);
            const n = leaves ? Math.floor(p.eaten / leaves.grams) : 0;
            if (n > 0 && this.pieces.has(p.id)) {
                const its = this.makeLeft(leaves.item, n), it = its[0], what = this.itemLabel(it, n);
                p.eaten -= n * leaves.grams;
                p.sated = this.turn + SATED;
                for (const i of its) this.addItem(this.groundAt(p.x, p.y, true), i, true);
                this.world.changed();
                this.logCombat({kind:this.itemKind(it).hatches ? 'laid-egg' : 'left-ore', a:this.whoOf(p), what});
                this.fx(p.x, p.y, i18n('fx-left-ore', what), '--gain', {});
            }
        },
        
        /** @private N things of kind: a list, a stack of them, or one by one if they don't. */
        makeLeft: function(kind, n) {
            return (pkg.items.get(kind)?.stack ?? 1) > 1 ? [this.makeItem(kind, n)] : Array.from({length:n}, () => this.makeItem(kind));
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
        
        /*  Item it, an egg, on cell (x, y) or in what is (what held it: holder), hatches (see
            above): it's gone, and an enemy, its kind's hatches, comes out as near as there's
            room, roaming, as many levels over its kind's as its map's other enemies are; none on
            a safe map. Shown, and logged if you'd know of it. Returns the piece, or null. */
        hatch: function(it, holder, {x, y}) {
            const id = this.itemKind(it).hatches, m = this.mapAt(x, y), known = this.inSight(x, y), what = this.itemLabel(it),
                at = m?.safe ? null : pkg.hex.disk(x, y, 3).sort((a, b) => pkg.hexDist(a, {x, y}) - pkg.hexDist(b, {x, y}))
                    .find(c => this.mapAt(c.x, c.y) === m && this.isOpen(c.x, c.y) && !this.pieceAt(c.x, c.y) && !this.isBottomless(c.x, c.y));
            this.takeOut(holder, it);
            this.tidyGround(x, y);
            if (!at) return null;
            const p = this.addPiece('core', 'enemy', at.x, at.y, null, id);
            p.band = this.newBand();
            this.raiseLevel(p, m.spawnGenerator?.attrs?.enemyLevels ?? 0);
            this.setUnaware([p], 'roam');
            this.world.changed();
            if (known) {
                this.logCombat({kind:'hatched', what, into:pkg.enemies.get(id)?.name ?? id});
                this.fx(at.x, at.y, i18n('fx-hatched'), '--alert', {follow:p.id});
            }
            return p;
        },
        
        // ---- Its bite ----
        /*  Whether item it's left alone by a bite: clothes and bags that don't wear, that it'd
            otherwise have off you whole, with all that's in them. Not what's metal. */
        isSpared: function(it) {
            const kind = this.itemKind(it);
            return !this.isDurable(it) && !pkg.solids.getMaterial(kind.material)?.metal && (!!kind.inventory || (!!it.equipped && kind.category === 'clothing'));
        },
        
        /*  What a bite can have of what holder has, that eats has it eat (as eatenIn, but into
            bags that are spared): [{item, holder}]. */
        bitten: function(eats, holder) {
            return (holder?.inventory?.items ?? []).flatMap(item => !this.itemKind(item).innate && this.isEaten(eats, item) && !this.isSpared(item) ?
                [{item, holder}] : this.bitten(eats, item));
        },
        
        /*  Piece a's blow has landed on piece d: with a trait for it (see Traits.js, corrodes),
            it eats at something d has that it eats (see above). Shown, and logged. Returns what it
            bit, or null. */
        corrode: function(a, d) {
            const range = this.traitsWith(a, 'corrodes')[0]?.corrodes;
            if (!range) return null;
            const eats = this.eatsOf(a) ?? {of:[METAL]}, on = this.eatenOn(eats, d).filter(it => !this.isSpared(it) && this.durabilityOf(it) !== 0),
                all = on.length ? on.map(item => ({item, holder:null})) : this.bitten(eats, d).filter(({item}) => this.durabilityOf(item) !== 0);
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
        /*  Map m has just been made: the nests its file has (its def's nests, a list of {kind,
            count}, a fixture kind's id: a creature generator, mostly, and how many) stand
            somewhere in it (Maynard, 12-27: a black stalagmite on every cavern level; 12-28:
            two): out in the open, so they're in nobody's way, NEST_FAR steps at least from
            where it's come into, and NEST_APART hexes from each other, or as near that as there
            is. Returns them. */
        placeNests: function(m) {
            const kinds = (m.def?.nests ?? []).flatMap(({kind, count}) => Array(count).fill(kind)), out = [];
            if (!kinds.length) return out;
            const home = {x:m.origin[0], y:m.origin[1]},
                clear = (x, y) => m.has(x, y) && m.isMade(x, y) && this.isOpen(x, y) && !this.floorDoes(x, y) && !this.world.fixtures.has(this.key(x, y)) &&
                    !this.liquidOn(x, y) && !this.groundAt(x, y)?.inventory.items.length,
                all = [...this.distanceField([home], ANYWHERE)].map(([k, d]) => [...pkg.keyCell(k), d]),
                cells = all.filter(([x, y]) => clear(x, y) && this.neighbors(x, y).every(([nx, ny]) => clear(nx, ny))),
                far = cells.filter(([,, d]) => d >= NEST_FAR),
                apart = ([x, y]) => Math.min(NEST_APART, ...out.map(f => pkg.hexDist(f, {x, y})));
            let from = far.length ? far : cells;
            for (let i = 0; i < kinds.length && from.length; i++) {
                const most = from.reduce((n, c) => Math.max(n, apart(c)), 0), best = from.filter(c => apart(c) >= most),
                    [x, y] = best[Math.floor(this.rngFor('nest', i)() * best.length)], f = this.makeFixture(x, y, kinds[i], this.rngFor('nest', i, 'made'));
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
