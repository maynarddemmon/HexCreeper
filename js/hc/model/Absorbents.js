/*  Absorbents (a module included in Game): rags and sponges (a kind with absorbs: see
    Items.parseItem), soaking up liquid and wringing it out.

    An absorbent holds what it's soaked with (soaked, saved: {fluid:mL}, for its whole
    stack), each of a stack up to its kind's absorbs.ml. It weighs that much more (see
    Items.itemWeight), and is called by it ("rag (wet)", "3 sponges (oily)": see
    soakAdjective): absorbents stack only with those called the same, what they're soaked
    with pooled, and split by their share of it (see moveSoaked; Items.addItem, takeOut).

    Soak (playerSoak, for the soakCost rule's action points) soaks one of a stack your piece
    carries in a liquid in reach (see soakSources): one lying on its cell or one next to it,
    however thin, at least a milliliter (see Items.fluidAt, shallow), a font's, or a flask's
    (a flask in reach), taking as much as it has room for, what it's soaked with already
    mixing with it. Wring out (playerWring, wringCost) wrings a stack out into a flask in
    reach, or onto a cell (its own, or one next to it, as Pour pours: see
    Items.pourProblem), all but what its kind keeps (absorbs.keeps, each), so what it was
    soaked with lingers in it, mixing with what it soaks up next (a bloody rag soaked in
    water and wrung out a few times comes clean). Drinking from it (playerSuck, the
    consumeCost rule's) sucks a dose out of it, down to what it keeps, so a rag can get a
    drink out of a puddle too thin to drink from.

    Each turn what it's soaked with dries as the ground does (see Flow.js: each fluid's
    evaporates, mm a hundred turns, over its kind's absorbs.area square meters each), what
    doesn't evaporate (blood, salt) staying. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        
        // Less than this many milliliters in each of a stack, it isn't called soaked (see
        // soakAdjective); less than TRACE in all, it isn't soaked at all.
        DAMP_ML = 1,
        TRACE = 1e-6,
        
        // At least this share of one fluid, it's called by that fluid's adjective, if no
        // liquid name but the catch-all ("*") fits (see soakAdjective)
        MAIN_SHARE = 0.9,
        
        // A flask's soak or wring ref (see soakSources, wringProblem): 'flask:<id>'
        FLASK = 'flask:',
        
        // Parts added together ({fluid:mL})
        addParts = (a, b) => {
            const out = {...a};
            for (const [f, v] of Object.entries(b ?? {})) out[f] = (out[f] ?? 0) + v;
            return out;
        },
        // Parts, each times f
        scaleParts = (parts, f) => Object.fromEntries(Object.entries(parts ?? {}).map(([k, v]) => [k, v * f])),
        totalOf = parts => Object.values(parts ?? {}).reduce((n, v) => n + v, 0);
    
    pkg.Absorbents = new JS.Module('Absorbents', {
        // ---- What it's soaked with ----
        /*  Item it's kind's absorbs (see Items.parseItem): {ml, keeps, area}, or null if it
            doesn't soak anything up. */
        absorbsOf: function(it) {return it ? this.itemKind(it).absorbs ?? null : null;},
        
        /*  How many milliliters item it is soaked with: all its stack, or each of it. */
        soakedTotal: function(it) {return totalOf(it?.soaked);},
        soakedEach: function(it) {return it?.count > 0 ? this.soakedTotal(it) / it.count : 0;},
        
        /*  What item it is soaked with, in a word ("wet", "oily", "bloody"): its liquid's
            name's adjective (see items.json5: liquidNames), but the catch-all's ("*":
            "stained") only if no fluid is MAIN_SHARE of it, else that fluid's (a little
            water in oil is still oily); else "damp"; or null if each of it has less than
            DAMP_ML in it. */
        soakAdjective: function(it) {
            if (!it?.soaked || this.soakedEach(it) < DAMP_ML) return null;
            const liquid = {parts:it.soaked},
                shares = this.liquidShares(liquid),
                named = pkg.liquids.nameFor(shares),
                mainId = this._mainFluid(liquid),
                main = pkg.items.get(mainId),
                caught = named?.when === '*' && shares[mainId] >= MAIN_SHARE;
            return (caught ? null : named?.adjective) ?? main?.adjective ?? named?.adjective ?? i18n('soaked-damp');
        },
        
        /*  Moves n of item from's share (as if it were of so many) of what it's soaked with
            to item to (n of a stack going from one to the other). */
        moveSoaked: function(from, to, n, of = from.count) {
            if (!from.soaked || !(of > 0)) return;
            const moved = scaleParts(from.soaked, Math.min(1, n / of));
            to.soaked = addParts(to.soaked, moved);
            for (const [f, v] of Object.entries(moved)) from.soaked[f] -= v;
            this._tidySoaked(from);
            this._tidySoaked(to);
        },
        
        /** @private Item it with nothing much in it isn't soaked (nor each fluid it has
            none of). */
        _tidySoaked: function(it) {
            if (!it.soaked) return;
            for (const [f, v] of Object.entries(it.soaked)) if (!(v > TRACE)) delete it.soaked[f];
            if (!Object.keys(it.soaked).length) delete it.soaked;
        },
        
        /*  Whether piece p carries anything that soaks up liquid (anywhere in what it
            carries). */
        hasAbsorbent: function(p) {
            const has = holder => (holder?.inventory?.items ?? []).some(it => !!this.absorbsOf(it) || has(it));
            return p?.owner === 'player' && has(p);
        },
        
        /** @private Item id, if piece p (a player's) carries it and it soaks up liquid:
            {item, holder}, else null. */
        _absorbent: function(p, id) {
            const found = p?.owner === 'player' ? this.findItem(p, id) : null;
            return found && this.absorbsOf(found.item) ? found : null;
        },
        
        /** @private The flasks (that hold fluids) piece p can get at (see
            Items.reachHolders), its own first, not what its party carries; with liquid,
            only those with a liquid in them. */
        _flasksInReach: function(p, liquid = false) {
            const out = [],
                walk = holder => {
                    for (const it of holder?.inventory?.items ?? []) {
                        if (this.itemKind(it).inventory?.fluids && (!liquid || this.liquidIn(it))) out.push(it);
                        walk(it);
                    }
                };
            for (const top of this.reachHolders(p)) {
                if (top.open && !top.down && !top.ref.startsWith('party:')) walk(top.holder);
            }
            return out;
        },
        
        /** @private What what it's soaked with would be as a liquid of ml milliliters (in
            its shares), or of all of it. */
        _soakedLiquid: function(it, ml = this.soakedTotal(it)) {
            return this.liquidOfShares(this.liquidShares({parts:it.soaked ?? {}}), ml);
        },
        
        // ---- Soaking ----
        // (What soaking something up costs, and wringing it out: soakCost and wringCost,
        // see Combat.js, ACTION_COSTS.)
        
        /*  The liquids piece p could soak something in: those lying on its cell and next to
            it, however thin, and fonts' (see Items.fluidSources: shallow), then the flasks
            it can get at with a liquid in them, each {ref ('source:x,y', 'flask:<id>'),
            name, shares, ml, and a lying one's x, y, dir, shallow, fixture; a flask's
            flask}. */
        soakSources: function(p) {
            return p?.owner === 'player' ? [
                ...this.fluidSources(p, true),
                ...this._flasksInReach(p, true).map(flask => {
                    const liquid = this.liquidIn(flask);
                    return {
                        ref:FLASK + flask.id, name:this.itemName(flask), flask,
                        shares:this.liquidShares(liquid), ml:liquid.count
                    };
                })
            ] : [];
        },
        
        /** @private The liquid item it would soak in (see soakSources): the one ref names,
            or without one the first it would mix with (see _soakWhy), else the first; or
            null if there's none. */
        _soakSource: function(p, it, ref = null) {
            const sources = this.soakSources(p);
            return ref ? sources.find(s => s.ref === ref) ?? null :
                sources.find(s => !this._soakWhy(it, s)) ?? sources[0] ?? null;
        },
        
        /** @private Why item it can't soak up the liquid of source: what it's soaked with
            doesn't mix with it ('unmixable'), or it's something it can't withstand ('hot':
            see Liquids.mixProblem); else ''. */
        _soakWhy: function(it, source) {
            return this.mixProblem(it.soaked ? {parts:it.soaked} : null, this.liquidOfShares(source.shares, 1), []);
        },
        
        /*  Why piece p can't soak item id (one of its stack: a rag or sponge it carries)
            in the liquid ref names (see soakSources), or the first it can: '' if it can,
            else 'over', 'player', 'missing', 'unabsorbent' (it doesn't soak anything up),
            'full' (it's soaked as much as it can be), 'noliquid' (there's no liquid in
            reach, or none such), 'ap' (the soakCost rule's), 'unmixable' or 'hot' (see _soakWhy),
            or 'capacity' (one taken from its stack, soaked, wouldn't fit where it is). */
        soakProblem: function(p, id, ref = null) {
            const found = this._absorbent(p, id),
                item = found?.item ?? (p?.owner === 'player' ? this.findItem(p, id)?.item : null),
                source = found ? this._soakSource(p, found.item, ref) : null;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!item) {
                retval = 'missing';
            } else if (!found) {
                retval = 'unabsorbent';
            } else if (this.absorbsOf(item).ml - this.soakedEach(item) < 1) {
                retval = 'full';
            } else if (!source) {
                retval = 'noliquid';
            } else if (!this.canAfford(p, this.soakCost(p))) {
                retval = 'ap';
            } else {
                retval = this._soakWhy(item, source);
                if (!retval && item.count > 1) {
                    // (One of the stack, soaked, goes back where it was: as a stack of its
                    // own, if it isn't called the same as one there)
                    const one = {...item, id:-1, count:1, soaked:this._soakedLiquid(item, this.soakedEach(item)).parts};
                    this._soakInto(one, source, true);
                    if (this.addProblem(found.holder, one) === 'capacity') retval = 'capacity';
                }
            }
            return retval;
        },
        
        /** @private Item it (one) soaks up as much of source's liquid as it has room for
            (see soakSources): taken from there (unless only trying). */
        _soakInto: function(it, source, trying = false) {
            const room = Math.min(source.ml, this.absorbsOf(it).ml * it.count - this.soakedTotal(it));
            let taken;
            if (trying) {
                taken = this.liquidOfShares(source.shares, room).parts;
            } else if (source.flask) {
                const liquid = this.liquidIn(source.flask);
                taken = this.takeOut(source.flask, liquid, Math.min(room, liquid.count)).parts;
            } else {
                taken = this.takeSource(source.x, source.y, room);
            }
            it.soaked = addParts(it.soaked, taken);
            this._tidySoaked(it);
            return taken;
        },
        
        /*  Piece p soaks one of item id (a rag or sponge it carries) in the liquid ref
            names, or the first it can (see soakProblem), for the soakCost rule's action
            points, if it can: as much as it has room for, taken from there (see
            Items.takeSource; a flask's, out of it), mixing with what it's soaked with. One
            taken from a stack goes back where it was, stacking with any called the same
            (see soakAdjective). Returns whether it did. */
        playerSoak: function(p, id, ref = null) {
            const done = !this.soakProblem(p, id, ref);
            if (done) {
                const {item, holder} = this._absorbent(p, id),
                    source = this._soakSource(p, item, ref),
                    one = item.count > 1 ? this.takeOut(holder, item, 1) : item,
                    taken = this._soakInto(one, source),
                    label = this.itemLabel(one);
                if (one !== item) this.addItem(holder, one, true);
                this.fx(p.x, p.y, i18n('fx-soak', label, this.itemLabel(this.liquidOfShares(
                    this.liquidShares({parts:taken}), totalOf(taken)
                ))), '--heal', {});
                this.tidyAround(p);
                this.spend(p, this.soakCost(p));
                this.afterPlayerAction();
            }
            return done;
        },
        
        // ---- Wringing out ----
        /** @private How many milliliters wringing out item it would wring out of it (all
            its stack): all but what its kind keeps of each. */
        _wringable: function(it) {
            return Math.max(0, this.soakedTotal(it) - (this.absorbsOf(it)?.keeps ?? 0) * it.count);
        },
        
        /*  Why piece p can't wring out item id (a rag or sponge it carries: all its
            stack) into what to names ('flask:<id>', a flask it can get at; or {x, y}, its
            own cell or one next to it, as Pour pours: see Items.pourProblem), or anywhere,
            without it: '' if it can, else 'over', 'player', 'missing', 'unabsorbent',
            'wrung' (there's nothing in it to wring out: no more than it keeps), 'ap' (the
            wringCost rule's), 'nowhere' (there, or anywhere), or why the liquid wouldn't
            go there (see Items.addProblem, pourProblem: 'unmixable', 'capacity'...). */
        wringProblem: function(p, id, to = null) {
            const found = p?.owner === 'player' ? this.findItem(p, id) : null,
                it = found?.item;
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (!this.absorbsOf(it)) {
                retval = 'unabsorbent';
            } else if (this._wringable(it) < 1) {
                retval = 'wrung';
            } else if (!this.canAfford(p, this.wringCost(p))) {
                retval = 'ap';
            } else if (to === null) {
                const {flasks, cells} = this.wringTargets(p, id, true);
                retval = flasks.length || cells.length ? '' : 'nowhere';
            } else {
                retval = this._wringWhy(p, it, to);
            }
            return retval;
        },
        
        /** @private Why what's in item it can't be wrung out into to (see wringProblem),
            or ''. */
        _wringWhy: function(p, it, to) {
            const sample = this._soakedLiquid(it, 1);
            if (typeof to === 'string') {
                const flask = to.startsWith(FLASK) ? this._flasksInReach(p).find(f => FLASK + f.id === to) : null;
                return flask ? this.addProblem(flask, sample, 1) : 'nowhere';
            }
            const near = Number.isInteger(to?.x) && Number.isInteger(to?.y) &&
                this._pourCells(p).some(c => c.x === to.x && c.y === to.y);
            return near ? this._pourWhy(to.x, to.y, sample) : 'nowhere';
        },
        
        /*  Where piece p could wring out item id (see wringProblem): {flasks (their refs,
            'flask:<id>'), cells ([{x, y}], its own first)}; with any, whatever its points
            and what's in it. */
        wringTargets: function(p, id, any = false) {
            const it = p?.owner === 'player' ? this.findItem(p, id)?.item : null,
                ok = it && this.absorbsOf(it) && (any || !this.wringProblem(p, id));
            return ok ? {
                flasks:this._flasksInReach(p).map(f => FLASK + f.id).filter(to => !this._wringWhy(p, it, to)),
                cells:this._pourCells(p).filter(c => !this._wringWhy(p, it, c))
            } : {flasks:[], cells:[]};
        },
        
        /*  Piece p wrings out item id (a rag or sponge it carries: all its stack) into
            what to names (see wringProblem), for the wringCost rule's action points, if it
            can: all but what it keeps of each (see absorbs.keeps), or as much as a flask
            has room for, joining what's there (a cell's: see Terrain.addToMix). Returns
            whether it did. */
        playerWring: function(p, id, to) {
            const done = !this.wringProblem(p, id, to);
            if (done) {
                const {item} = this.findItem(p, id),
                    flask = typeof to === 'string' ? this._flasksInReach(p).find(f => FLASK + f.id === to) : null,
                    ml = flask ? Math.min(this._wringable(item), this.fitCount(flask, this._soakedLiquid(item, 1e9))) :
                        this._wringable(item),
                    out = this._soakedLiquid(item, ml);
                for (const [f, v] of Object.entries(out.parts)) item.soaked[f] -= v;
                this._tidySoaked(item);
                this.fx(p.x, p.y, i18n('fx-wring', this.itemLabel(item), this.itemLabel(out)), '--place-ink', {});
                if (flask) {
                    this.addItem(flask, {id:this.nextItemId++, ...out}, true);
                } else {
                    this.addToMix(to.x, to.y, out.parts);
                }
                this.spend(p, this.wringCost(p));
                this.afterPlayerAction();
            }
            return done;
        },
        
        // ---- Drinking from it ----
        /*  What piece p would drink sucking item id dry (a rag or sponge it carries: its
            stack's): a dose of what it's soaked with, no more than it has past what it
            keeps (see Liquids.liquidDose), or null if there's nothing to get out of it. */
        suckDrink: function(p, id) {
            const it = this._absorbent(p, id)?.item, ml = it ? this._wringable(it) : 0;
            return ml >= 1 ? this._soakedLiquid(it, Math.min(ml, this.liquidDose(this._soakedLiquid(it, 1)))) : null;
        },
        
        /*  Why piece p can't drink from item id (see suckDrink): '' if it can, else 'over',
            'player', 'missing', 'unabsorbent', 'wrung' (nothing to get out of it),
            'inedible', 'needless' or 'ap' (the consumeCost rule's). */
        suckProblem: function(p, id) {
            const found = p?.owner === 'player' ? this.findItem(p, id) : null,
                drink = this.suckDrink(p, id);
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!found) {
                retval = 'missing';
            } else if (!this.absorbsOf(found.item)) {
                retval = 'unabsorbent';
            } else if (!drink) {
                retval = 'wrung';
            } else if (!this.isConsumable(drink)) {
                retval = 'inedible';
            } else if (!this.hasNeeds(p)) {
                retval = 'needless';
            } else if (!this.canAfford(p, this.consumeCostOf(p, drink))) {
                retval = 'ap';
            } else {
                retval = '';
            }
            return retval;
        },
        
        /*  Piece p drinks from item id (see suckDrink), if it can (see suckProblem): it
            sucks a dose out of it. Returns whether it did. */
        playerSuck: function(p, id) {
            const done = !this.suckProblem(p, id);
            if (done) {
                const {item} = this.findItem(p, id), drink = this.suckDrink(p, id);
                for (const [f, v] of Object.entries(drink.parts)) item.soaked[f] -= v;
                this._tidySoaked(item);
                this.fx(p.x, p.y, i18n('fx-drink', this.itemLabel(drink)), '--heal', {});
                this.spend(p, this.consumeCostOf(p, drink));
                this._consume(p, drink, drink.count); // (last: it can kill p)
                this.afterPlayerAction();
            }
            return done;
        },
        
        // ---- Drying ----
        /*  What every rag and sponge (in every map, wherever it is) is soaked with dries a
            turn's worth: each fluid its evaporates (mm a hundred turns) over its kind's
            area (m²) for each of its stack, so a liter a hundred turns for each millimeter
            and square meter. */
        drySoaked: function() {
            const walk = holder => {
                for (const it of holder.inventory?.items ?? []) {
                    const absorbs = it.soaked ? this.absorbsOf(it) : null;
                    if (absorbs) {
                        for (const f of Object.keys(it.soaked)) {
                            const rate = pkg.items.get(f)?.evaporates ?? 0;
                            if (rate > 0) it.soaked[f] -= Math.min(it.soaked[f], rate * absorbs.area * 10 * it.count);
                        }
                        this._tidySoaked(it);
                    }
                    if (it.inventory) walk(it);
                }
            };
            for (const top of this.itemTops()) walk(top);
        }
    });
})(hc);
