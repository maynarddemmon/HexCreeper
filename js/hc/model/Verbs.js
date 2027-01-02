/*  Verbs (a module included in Game; Maynard, 12-19): what a piece of yours does with one
    thing to another, said one way whatever the things are, so it can be begun from either
    end ("I have this flask of water and want to pour it out" or "I need water in this
    flask") and what could be the other end asked of everything in reach.
    
    A thing is named by its key: 'item:<id>' (an item the piece can get at),
    'cell:<x>,<y>' (its own cell or one next to it: its ground, to pour onto, and what lies
    there, to take from), or 'use:<x>,<y>' (a fixture there, Maynard, 12-22: to pour onto,
    and what it holds, a font's, to take from; named as what's there to Use is, see
    RagdollControl). What kind of thing it is (see verbThing)
    comes from what it can do: 'flask' (it holds fluids), 'absorbent' (a rag or sponge the
    piece carries), 'food' (what can be eaten), 'liquid' (what's in a flask, itself),
    'cell', 'fixture', and for fire (Maynard, 12-23; see Lighting.js) 'lighter' (flint and
    steel), 'torch' (one that isn't lit) and 'flame' (one that is); and 'herb', what one of its
    recipes steeps (see Recipes.js); and 'bedroll' (Maynard, 1-2: see Beds.js).
    
    A verb (see VERBS) has a source (src) and a target (tgt), each of some kinds of thing;
    Eat and Drink have only a source (Maynard, 12-19: the piece itself is what they're done
    to, so they're done at once). Each pair of kinds is a rule there already was, which
    this only names (see _verbCase): its problem, its cost, and doing it are Flasks.js's,
    Absorbents.js's, Eating.js's, Lighting.js's and
    Cooking.js's. So far the liquids' (pour, fill, soak,
    wring, drink), eat, and fire's (light, snuff: put out; cook): the rest (putting things, using
    fixtures) are to come.
    
    Pour and Fill between two flasks are one rule, named for the end it's begun from. */
(pkg => {
    'use strict';
    
    const ITEM = 'item:', CELL = 'cell:', USE = 'use:', SOURCE = 'source:', UNDER = 'under:', FLASK = 'flask:',
        
        // Each verb's ends: the kinds of thing its source and its target can be (see
        // verbThing), tgt null if it has none
        VERBS = {
            pour:{src:['flask'], tgt:['flask', 'cell', 'fixture']},
            fill:{src:['flask', 'cell', 'fixture'], tgt:['flask']},
            soak:{src:['flask', 'cell', 'fixture'], tgt:['absorbent']},
            wring:{src:['absorbent'], tgt:['flask', 'cell', 'fixture']},
            drink:{src:['flask', 'cell', 'fixture', 'absorbent', 'liquid'], tgt:null},
            eat:{src:['food'], tgt:null},
            // (A cell's fire, or lava, only a torch is lit at: see _paired)
            light:{src:['lighter', 'flame', 'cell'], tgt:['torch', 'cell', 'fixture']},
            snuff:{src:['flame', 'lying-flame'], tgt:null},
            // (Itself, for its blood: Maynard, 12-31, see Bodies.cutProblem)
            cut:{src:['blade'], tgt:['flask', 'cell', 'fixture']},
            // (See Cooking.js)
            cook:{src:['food'], tgt:['cell']},
            // (See Recipes.js: over the fire next to the piece)
            steep:{src:['herb', 'food'], tgt:['flask']},
            // (Where the piece stands: see Beds.js)
            lay:{src:['bedroll'], tgt:null}
        },
        
        // Why it can't, when no other end would do: which of the reasons says most (the
        // first there is of these, else the first given)
        TELLING = ['over', 'player', 'missing', 'cut-bloodless', 'cut-weak', 'empty', 'wrung', 'full', 'worn-tool', 'nofire', 'steep-more', 'steep-little', 'steep-burns', 'ap', 'hands', 'airless', 'torch-water', 'alight', 'here'];
    
    pkg.verbs = {VERBS, ids:Object.keys(VERBS), itemKey:id => ITEM + id, cellKey:(x, y) => CELL + x + ',' + y, useKey:(x, y) => USE + x + ',' + y};
    
    pkg.Verbs = new JS.Module('Verbs', {
        /*  The things piece p (a player's) could do a verb with or to: the flasks it can
            get at (see Absorbents._flasksInReach), the rags and sponges it carries, and what
            makes fire (see Lighting.js), what it
            can get at that can be eaten, and what's in each of those flasks, itself (Maynard,
            12-19: to drink it from its own row), and its own cell and those next to it that
            its hands reach, or reach down to (see Terrain.cellsAround), and the fixture you
            know of on each that's in the way, or takes offerings, or holds a liquid, but
            not one that holds things (a chest: what's poured on it is on its ground): each
            {key, kind ('flask', 'absorbent', 'food', 'liquid', 'cell', 'fixture'), item (an
            item's), x, y (a cell's or a fixture's), fixture (a fixture's)}. And 'lighter',
            'torch', 'flame', and 'lying-flame', a burning torch on the ground its hands reach,
            which can only be put out (Maynard, 12-30). And 'blade' (see Bodies.isBlade), and
            'bedroll', one it carries or that lies in its reach (see Beds.bedsOf). */
        verbThings: function(p) {
            const out = [];
            if (p?.owner !== 'player') return out;
            for (const item of this._flasksInReach(p)) {
                out.push({key:ITEM + item.id, kind:'flask', item});
                const liquid = this.liquidIn(item);
                if (liquid) out.push({key:ITEM + liquid.id, kind:'liquid', item:liquid});
            }
            this.eachItem(p, item => {
                const {lighter, lights, lit} = this.itemKind(item),
                    kind = this.absorbsOf(item) ? 'absorbent' : lighter ? 'lighter' : lights ? 'torch' : lit ? 'flame' : this.isHerbFor(p, item) ? 'herb' :
                        this.isBlade(item) ? 'blade' : null;
                if (kind) out.push({key:ITEM + item.id, kind, item});
            });
            for (const {item} of this.bedsOf(p)) out.push({key:ITEM + item.id, kind:'bedroll', item});
            // (What can be eaten, wherever it can get at it, as Eat's always been: not a
            // shop's stock, not your other pieces')
            for (const top of this.reachHolders(p)) {
                if (top.shop || top.ref.startsWith('party:')) continue;
                this.eachItem(this.inTop(top), item => {
                    if (this.isLit(item) && /^(ground|near:)/.test(top.ref)) out.push({key:ITEM + item.id, kind:'lying-flame', item});
                    if (!this.isLiquid(item) && !this.itemKind(item).inventory?.fluids && this.isConsumable(this.itemKind(item))) {
                        out.push({key:ITEM + item.id, kind:'food', item});
                    }
                });
            }
            for (const {x, y} of this.cellsAround(p, 'down')) {
                const f = this.verbFixtureAt(x, y);
                if (f) out.push({key:USE + x + ',' + y, kind:'fixture', x, y, fixture:f});
                out.push({key:CELL + x + ',' + y, kind:'cell', x, y});
            }
            return out;
        },
        
        /*  The fixture at (x, y) that's a thing of its own (see verbThings), or null. */
        verbFixtureAt: function(x, y) {
            const f = this.fixtureAt(x, y), type = f ? this.fixtureType(f) : null;
            return f && !f.inventory && (type.offerings || type.holds || this.fixtureBlocks(x, y)) ? f : null;
        },
        
        /*  The thing key names, for piece p (see verbThings), or null if it's none. */
        verbThing: function(p, key) {
            return key ? this.verbThings(p).find(t => t.key === key) ?? null : null;
        },
        
        /*  Whether thing (see verbThings) could ever be the role end ('src' or 'tgt') of
            verb for piece p: it's a kind of thing that can be, and, a cell or a fixture as
            a source, there's liquid there (on its ground; in it) its hands reach (deep enough
            to drink; a film too thin to only to soak a rag in, or if it has one to say so: see
            Flasks.fluidAt). */
        verbFits: function(p, verb, role, thing) {
            const fits = !!thing && !!VERBS[verb]?.[role]?.includes(thing.kind);
            // (Something to light there, with something to light it; a fire there, with a torch
            // to light at it: Maynard, 12-23, see Lighting.js)
            if (fits && verb === 'light' && !thing.item) {
                return this.inReach(p, thing.x, thing.y) && (role === 'src' ? this.isFlameAt(thing.x, thing.y) && this.hasTorch(p) :
                    this.canStrike(p) && !!this.lightable(thing.x, thing.y, this._litPart(thing)));
            }
            // (Its blood onto its own ground, or what takes offerings, an altar)
            if (fits && verb === 'cut' && role === 'tgt' && !thing.item) {
                return thing.kind === 'cell' ? thing.x === p.x && thing.y === p.y : !!this.fixtureType(thing.fixture).offerings;
            }
            // (What a recipe of its own steeps, and in what: see Recipes.js)
            if (fits && verb === 'steep') return role === 'src' ? this.isHerbFor(p, thing.item) : this.isSteepable(p, thing.item);
            // (Food that cooks; a fire to cook on, with something to: see Cooking.js)
            if (fits && verb === 'cook') {
                return role === 'src' ? this.isCookable(thing.item) :
                    this.inReach(p, thing.x, thing.y) && this.cooksAt(thing.x, thing.y);
            }
            return fits && role === 'src' && (thing.kind === 'cell' || thing.kind === 'fixture') ?
                (thing.kind === 'cell' ? this.reachesLiquid(p, thing.x, thing.y) : this.inReach(p, thing.x, thing.y)) &&
                    !!this.verbFluid(thing, verb === 'soak' || this.hasAbsorbent(p) ? 'soak' : 'drink') : fits;
        },
        
        /*  The liquid thing (a cell, or a fixture: see verbThings) has to take from, for use
            (see Flasks.fluidAt): what lies on the ground there, or what the fixture holds;
            or null. And the ref of that as a source (see Flasks.fluidSources). */
        verbFluid: function({kind, x, y}, use = 'soak') {
            return kind === 'fixture' && !this.holdsAt(x, y) ? null : this.fluidAt(x, y, use, kind === 'cell');
        },
        verbSource: function({kind, x, y}) {
            return (kind === 'cell' && this.holdsAt(x, y) ? UNDER : SOURCE) + x + ',' + y;
        },
        
        /** @private The rule for verb from thing s to thing t (t null for a verb with no
            target), for piece p: {problem() (why it can't, or ''), cost() (its action
            points), liquid() (the liquid it takes from: a liquid item, or null), most() (how
            many milliliters it would move, at most), run(ml) (does it, no more than ml if
            given; returns whether it did)}; or null if there's none for such things. */
        _verbCase: function(p, verb, s, t) {
            const g = this,
                at = c => g.verbFluid(c),
                // (Something on the board: its ground, or a fixture)
                there = q => q?.kind === 'cell' || q?.kind === 'fixture',
                lying = c => {
                    const a = at(c);
                    return a ? g.liquidOfShares(a.shares, a.ml) : null;
                },
                from = c => g.verbSource(c);
            let rule = null;
            if ((verb === 'pour' || verb === 'fill') && s.kind === 'flask' && t?.kind === 'flask') {
                // (One flask into another: as much as fits)
                rule = {
                    problem:() => g.pourIntoProblem(p, s.item.id, t.item.id), cost:() => g.transferCost(p),
                    liquid:() => g.liquidIn(s.item),
                    most:() => {
                        const liquid = g.liquidIn(s.item);
                        return liquid ? g.fitCount(t.item, liquid) : 0;
                    },
                    run:ml => g.playerPourInto(p, s.item.id, t.item.id, ml)
                };
            } else if (verb === 'pour' && s.kind === 'flask' && there(t)) {
                rule = {
                    problem:() => g.pourProblem(p, s.item.id, t.x, t.y), cost:() => g.pourCost(p),
                    liquid:() => g.liquidIn(s.item), most:() => g.liquidIn(s.item)?.count ?? 0,
                    run:ml => g.playerPour(p, s.item.id, t.x, t.y, ml, t.kind === 'cell')
                };
            } else if (verb === 'fill' && there(s) && t?.kind === 'flask') {
                rule = {
                    // (What's too thin to fill from says so: 'thin')
                    problem:() => at(s)?.shallow ? 'thin' : g.fillProblem(p, t.item.id, from(s)), cost:() => g.fillCost(p),
                    liquid:() => lying(s),
                    most:() => {
                        const a = at(s);
                        return a ? Math.min(a.ml, g.fitCount(t.item, g.liquidOfShares(a.shares, 1e9))) : 0;
                    },
                    run:ml => g.playerFill(p, t.item.id, from(s), ml)
                };
            } else if (verb === 'soak' && t?.kind === 'absorbent') {
                const ref = s.kind === 'flask' ? FLASK + s.item.id : from(s),
                    liquid = () => s.kind === 'flask' ? g.liquidIn(s.item) : lying(s);
                rule = {
                    problem:() => g.soakProblem(p, t.item.id, ref), cost:() => g.soakCost(p), liquid,
                    // (One of a stack is soaked: see Absorbents.playerSoak)
                    most:() => Math.max(0, Math.min(liquid()?.count ?? 0, g.absorbsOf(t.item).ml - g.soakedEach(t.item))),
                    run:ml => g.playerSoak(p, t.item.id, ref, ml)
                };
            } else if (verb === 'wring' && s.kind === 'absorbent' && t) {
                const to = t.kind === 'flask' ? FLASK + t.item.id : {x:t.x, y:t.y, ground:t.kind === 'cell'},
                    all = () => g._wringable(s.item);
                rule = {
                    problem:() => g.wringProblem(p, s.item.id, to), cost:() => g.wringCost(p),
                    liquid:() => all() >= 1 ? g._soakedLiquid(s.item, all()) : null,
                    most:() => t.kind === 'flask' && all() >= 1 ?
                        Math.min(all(), g.fitCount(t.item, g._soakedLiquid(s.item, 1e9))) : all(),
                    run:ml => g.playerWring(p, s.item.id, to, ml)
                };
            } else if (verb === 'drink' && !t) {
                // (A dose of it: see Eating.js; a flask's, or its liquid's itself, the same)
                const own = s.kind === 'flask' || s.kind === 'liquid',
                    liquidOf = () => s.kind === 'flask' ? g.liquidIn(s.item) : s.item,
                    dose = own ? () => {
                        const liquid = liquidOf();
                        return liquid ? g.liquidOfShares(g.liquidShares(liquid), Math.min(g.doseOf(liquid), liquid.count)) : null;
                    } : there(s) ? () => g.sourceDrink(p, from(s)) : () => g.suckDrink(p, s.item.id);
                rule = {
                    problem:own ? () => g.consumeProblem(p, s.item.id) :
                        there(s) ? () => at(s)?.film ? 'shallow' : g.drinkProblem(p, from(s)) :
                        () => g.suckProblem(p, s.item.id),
                    cost:() => g.consumeCostOf(p, dose() ?? {kind:''}),
                    liquid:dose, most:() => dose()?.count ?? 0,
                    run:own ? () => g.playerConsume(p, s.item.id) :
                        there(s) ? () => g.playerDrink(p, from(s)) : () => g.playerSuck(p, s.item.id)
                };
            } else if (verb === 'light' && t && this._paired(verb, s, t)) {
                const to = {...t, kind:this._litPart(t)};
                rule = {
                    problem:() => g.lightProblem(p, s, to), cost:() => g.actionCost(p),
                    liquid:() => null, most:() => 0, run:() => g.playerLight(p, s, to)
                };
            } else if (verb === 'cook' && t) {
                rule = {
                    problem:() => g.cookProblem(p, s.item.id, t.x, t.y), cost:() => g.actionCost(p),
                    liquid:() => null, most:() => 0, run:() => g.playerCook(p, s.item.id, t.x, t.y)
                };
            } else if (verb === 'steep' && t) {
                rule = {
                    problem:() => g.steepProblem(p, s.item.id, t.item.id), cost:() => g.actionCost(p),
                    liquid:() => null, most:() => 0, run:() => g.playerSteep(p, s.item.id, t.item.id)
                };
            } else if (verb === 'cut' && t) {
                rule = {
                    problem:() => g.cutProblem(p, s.item, t), cost:() => g.actionCost(p), liquid:() => g.cutOf(p)?.liquid ?? null,
                    most:() => {
                        const liquid = g.cutOf(p)?.liquid;
                        return !liquid ? 0 : t.item ? Math.min(liquid.count, g.fitCount(t.item, liquid)) : liquid.count;
                    },
                    run:() => g.playerCut(p, s.item, t)
                };
            } else if (verb === 'snuff' && !t) {
                rule = {
                    problem:() => g.snuffProblem(p, s.item), cost:() => g.transferCost(p),
                    liquid:() => null, most:() => 0, run:() => g.playerSnuff(p, s.item)
                };
            } else if (verb === 'lay' && !t) {
                rule = {
                    problem:() => g.layBedProblem(p, s.item), cost:() => g.actionCost(p),
                    liquid:() => null, most:() => 0, run:() => g.playerLayBed(p, s.item)
                };
            } else if (verb === 'eat' && !t) {
                // (A bite of it: see Eating.js)
                rule = {
                    problem:() => g.consumeProblem(p, s.item.id), cost:() => g.consumeCostOf(p, s.item),
                    liquid:() => null, most:() => 0, run:() => g.playerConsume(p, s.item.id)
                };
            }
            return rule;
        },
        
        /** @private Whether verb is ever done from thing s to thing t, each of which it can be
            done with: a fire on a cell only lights a torch. */
        _paired: (verb, s, t) => verb !== 'light' || !s || !t || !!s.item || t.kind === 'torch',
        
        /** @private What of what's there is lit as thing t is (see Lighting.lightable): a
            cell's fixture, if it's no thing of its own (a chest), too. */
        _litPart: function(t) {
            const own = t.kind === 'cell' && this.verbFixtureAt(t.x, t.y);
            return t.kind === 'cell' && !own ? 'any' : t.kind;
        },
        
        /** @private The rule for verb between the things src and tgt name (see _verbCase),
            for piece p, if both are things that fit it and aren't the same; else null. */
        _verbRule: function(p, verb, src, tgt) {
            const def = VERBS[verb], s = this.verbThing(p, src), t = def?.tgt ? this.verbThing(p, tgt) : null;
            return def && s && this.verbFits(p, verb, 'src', s) && (!def.tgt || (t && src !== tgt && this.verbFits(p, verb, 'tgt', t))) ?
                this._verbCase(p, verb, s, t) : null;
        },
        
        /*  What could be the role end ('src' or 'tgt') of verb for piece p, the other end
            (its key) given or not: every thing that fits it (see verbFits) but that one,
            [{key, thing, problem (why it can't be, with that other end; '' if it can, or
            if there's no other end yet)}]. */
        verbEnds: function(p, verb, role, other = null) {
            const end = this.verbThing(p, other);
            return this.verbThings(p).filter(t => t.key !== other && this.verbFits(p, verb, role, t) &&
                this._paired(verb, ...role === 'src' ? [t, end] : [end, t])).map(thing => {
                const [src, tgt] = role === 'src' ? [thing.key, other] : [other, thing.key];
                return {key:thing.key, thing, problem:other || !VERBS[verb].tgt ? this.verbProblem(p, verb, src, tgt) : ''};
            });
        },
        
        /*  Why piece p can't do verb from the thing src names to the one tgt names (their
            keys: see verbThings): '' if it can, else 'over', 'player', 'missing' (no such
            verb or thing), 'nowhere' (not such things as it's done with), 'there' (to
            itself), or the rule's reason (see _verbCase: 'empty', 'full', 'ap', 'unmixable',
            'thin', 'shallow'...). With only one end (the other null, of a verb that has
            both), whether it could be done with anything in reach: '' if so, else the
            reason that says most (see TELLING), or with nothing to try, 'nowhere' (nowhere
            to put it), 'dry' (nothing to fill from), 'noliquid' (to soak in), 'nofire' (to cook
            on) or 'nofood' (to cook). */
        verbProblem: function(p, verb, src, tgt = null) {
            const def = VERBS[verb];
            let retval;
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (!def || (!src && !tgt)) {
                retval = 'missing';
            } else if (def.tgt && (!src || !tgt)) {
                const role = src ? 'src' : 'tgt', key = src ?? tgt, thing = this.verbThing(p, key);
                if (!thing) {
                    retval = 'missing';
                } else if (!this.verbFits(p, verb, role, thing)) {
                    retval = 'nowhere';
                } else {
                    const whys = this.verbEnds(p, verb, src ? 'tgt' : 'src', key).map(e => e.problem);
                    retval = whys.includes('') ? '' : TELLING.find(why => whys.includes(why)) ?? whys[0] ??
                        (verb === 'steep' ? src ? 'steep-in' : 'noherb' : verb === 'cook' ? src ? 'nofire' : 'nofood' : src ? 'nowhere' : verb === 'soak' ? 'noliquid' : 'dry');
                }
            } else if (!this.verbThing(p, src) || (def.tgt && !this.verbThing(p, tgt))) {
                retval = 'missing';
            } else if (src === tgt) {
                retval = 'there';
            } else {
                retval = this._verbRule(p, verb, src, tgt)?.problem() ?? 'nowhere';
            }
            return retval;
        },
        
        /*  How much verb would move for piece p from the thing src names, to the one tgt
            names if it's given: {most (milliliters, at most: what fits where it's going, a
            dose drunk; to nowhere yet, all there is to take), liquid (what's taken from, a
            liquid item: see Liquids.js; its name is what's moved's)}, or null if there's
            nothing there to move. */
        verbAmount: function(p, verb, src, tgt = null) {
            const def = VERBS[verb], s = this.verbThing(p, src);
            if (!def || !s || !this.verbFits(p, verb, 'src', s)) return null;
            let liquid, most;
            if (def.tgt && !tgt) {
                const a = s.kind === 'cell' || s.kind === 'fixture' ? this.verbFluid(s) : null,
                    ml = s.kind === 'absorbent' ? this._wringable(s.item) : 0;
                liquid = s.kind === 'flask' ? this.liquidIn(s.item) : a ? this.liquidOfShares(a.shares, a.ml) :
                    ml >= 1 ? this._soakedLiquid(s.item, ml) : null;
                most = liquid?.count ?? 0;
            } else {
                const rule = this._verbRule(p, verb, src, tgt);
                liquid = rule?.liquid() ?? null;
                most = rule?.most() ?? 0;
            }
            return liquid ? {most, liquid} : null;
        },
        
        /*  What verb costs piece p from the thing src names to the one tgt names, in action
            points (0 if there's no such rule). */
        verbCost: function(p, verb, src, tgt = null) {
            return this._verbRule(p, verb, src, tgt)?.cost() ?? 0;
        },
        
        /*  Piece p does verb from the thing src names to the one tgt names (see
            verbProblem), if it can: with ml, no more than that many milliliters (but a
            drink is a dose). Returns whether it did. */
        playerVerb: function(p, verb, src, tgt = null, ml = null) {
            return !this.verbProblem(p, verb, src, tgt) && !!this._verbRule(p, verb, src, tgt).run(ml);
        }
    });
})(hc);
