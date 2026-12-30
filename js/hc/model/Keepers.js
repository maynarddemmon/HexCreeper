/*  Keepers (Maynard, 12-28; a module included in Game): somebody who's always by a fixture, a
    shop's counter (its kind's "keeper": see Fixtures.js), a person (see People.js) who does
    something for gold there: the town's smith and its leatherworker, who mend what your pieces
    have, and its apothecary, who makes medicine of what they bring. (To come: making weapons
    and armor better.)
    
    A keeper is {name, species, background, level, says (what they say when you talk to them,
    if anything), does (what they do, for the status), mends (the ids of the skills whose
    repairs they do: see Repair.repairSkillOf), makes (what they make: [{name, takes (what of,
    in words), with ([item ids]: one or another of them, those first used first), n (how many
    of those), into (a list of items: see Items.parseItemList)}]), crafts (the ids of the skills
    whose work with leather they do: see below)}. They stand in the room their fixture's in, as
    near it as leaves
    everybody a way through (see Recruits._spotFor), there from the first turn that ends on its
    map (see settleKeepers: so in a game saved before there were any too), and don't leave
    (piece.keeps, {x, y}: their fixture's place).
    
    A keeper can be somebody with something to say (Maynard, 12-29: see Talks.js), a person
    with a file of their own who stands by the fixture (its at): who they are is then that
    file's, and what they do there is asked for in their conversation (an exit that opens
    it: "open":"work"). The kind's own name and the rest are for where there's no such
    person (a map of its own, the tests).
    
    Mending: a piece of yours next to them has what it, and any of yours within PARTY of them,
    carries, equipped or packed, made perfect, from any condition, without fail, for the
    mendPrice rule's gold each (of what it's worth as new and as it is, its durability and the
    piece's Haggle value), out of its own. It's their work, so it takes none of its action
    points, and teaches it nothing.
    
    Making: of what a piece of yours next to them carries (anywhere in what it carries), for the
    makePrice rule's gold each (of what's made, and what it's made of, are worth, and Haggle),
    with what it comes in (a vial). The same: it takes no points, and never goes wrong.
    
    Crafts (Maynard, 12-28: the leatherworker): what the crafts of their skills make of leather
    alone, and the leather a hide's tanned into (see Crafts.js, Hides.js), of what the piece
    carries, for the makePrice rule's gold too: the crafts' own, but with no workshop, kit or
    skill of the piece's, and never better than plain. What's made is of the hide it's made of. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {ITEM_GOLD, SKILL_HAGGLE} = pkg,
        {text} = pkg.check,
        PARTY = 5; // how far from a keeper those of yours can be whose things they'll mend
    
    const isTexts = v => Array.isArray(v) && v.every(text),
        
        // One of what a keeper makes, as the data has it (see above), made usable, or null
        parseMake = v => {
            const into = pkg.isObj(v) ? pkg.Items.parseItemList(v.into) : null, n = v?.n ?? 1;
            return into?.length && into.every(e => e.kind) && text(v.name) && text(v.takes) && isTexts(v.with) && v.with.length &&
                Number.isInteger(n) && n >= 1 ? {name:v.name, takes:v.takes, with:[...v.with], n, into} : null;
        },
        
        // What's made, times over, in words
        timesOf = (times, what) => times > 1 ? i18n('keeper-times', times, what) : what,
        
        // What a list of items (see Items.parseItemList) is worth, as new, the most of each
        worthOf = list => list.reduce((sum, {kind, count, contents}) => {
            const k = pkg.items.get(kind);
            return sum + count[1] * ((k?.value ?? 0) / (k?.fluid ? 1000 : 1) + worthOf(contents));
        }, 0);
    
    /*  A fixture kind's keeper as the data has it, made usable; null for none, undefined if it
        doesn't make sense. */
    pkg.parseKeeper = v => {
        if (v === undefined || v === null) return null;
        const {name, species, background, level, says, does} = v, mends = v.mends ?? [], crafts = v.crafts ?? [],
            makes = Array.isArray(v.makes ?? []) ? (v.makes ?? []).map(parseMake) : [null];
        return pkg.isObj(v) && [name, species, background].every(text) && Number.isInteger(level) && level >= 1 &&
            [says, does].every(s => s === undefined || text(s)) && isTexts(mends) && isTexts(crafts) && makes.every(Boolean) &&
            mends.length + makes.length + crafts.length > 0 ?
            {name, species, background, level, says:says ?? '', does:does ?? '', mends:[...mends], makes, crafts:[...crafts]} : undefined;
    };
    
    pkg.Keepers = new JS.Module('Keepers', {
        /*  As a turn ends: each of the current map's fixtures with a keeper has them there (see
            above). */
        settleKeepers: function() {
            const {keepers} = this.fixturesToTick();
            if (!keepers.length) return;
            const people = this.allPiecesOf('person');
            // (Those kept by somebody with something to say, a person with a file of their
            // own, who's put there as those are: see Talks.settlePersonae)
            let theirs = null;
            for (const f of keepers) {
                if (people.some(q => q.keeps?.x === f.x && q.keeps.y === f.y)) continue;
                theirs ??= pkg.personae.ids().map(id => this.keptBy(pkg.personae.get(id))).filter(Boolean);
                if (theirs.some(t => t.x === f.x && t.y === f.y)) continue;
                const {name, species, background, level} = this.fixtureType(f).keeper, at = this.keeperSpot(f);
                if (at) this.addPerson(...at, {name, species, backgrounds:[background], level}).keeps = {x:f.x, y:f.y};
            }
        },
        
        /*  Where the keeper of fixture f stands (see above), [x, y], or null if there's
            nowhere. */
        keeperSpot: function(f) {
            return this._spotFor(f, {id:0, until:0}, this._spots(f), ([x, y]) => this.cellDist(f, {x, y}));
        },
        
        /*  The fixture person who (as defined: see Talks.js) keeps: the one they stand by, if
            its kind has a keeper (who they are is then their file's, not its: only what
            they do there is the kind's); or null. */
        keptBy: function(who) {
            const f = this._personaAt(who);
            return f?.subtype !== undefined && this.fixtureType(f)?.keeper ? f : null;
        },
        
        /*  What person q is the keeper of (a fixture kind's keeper: see above), or null if
            they're none. */
        keeperOf: function(q) {
            const f = q?.keeps && this.isPerson(q) ? this.gameMap.fixtures.get(this.key(q.keeps.x, q.keeps.y)) : null;
            return f ? this.fixtureType(f).keeper : null;
        },
        
        // ---- What they do for gold ----
        /** @private Why piece p can't have keeper q do anything: 'over', 'player' (not yours, or
            not next to them), or ''. */
        _keeperWhy: function(p, q) {
            return this.over ? 'over' : !this.keeperOf(q) || this.personAt(p, q.x, q.y) !== q ? 'player' : '';
        },
        
        /** @private What a keeper asks piece p for something, in gold: the rule with this id's, of
            vars and what p's Haggle comes to; at least 1. */
        _keeperPrice: function(p, rule, vars) {
            return Math.max(1, Math.round(this.rule(rule, {...vars, haggle:this.skillValue(p, SKILL_HAGGLE)})) || 0);
        },
        
        /** @private Piece p has keeper q do job(), if there's no problem (why not, or ''): {price,
            what (what's done or made, in words), does() (does it)}; paid for first, and logged,
            as kind. Returns whether it was done. */
        _commission: function(p, q, problem, kind, job) {
            return this.doAction(p, !problem, false, () => {
                const {price, what, does} = job();
                this.removeKind(p, ITEM_GOLD, price);
                does();
                this.logCombat({kind, a:this.whoOf(p), who:q.name, what, price});
            });
        },
        
        // ---- Mending ----
        /*  What keeper q could mend for piece p of yours: [{p (whose it is: p first), items (what
            it has that's worn, equipped first, then the most worn first)}], those with any. */
        mendable: function(p, q) {
            const mends = this.keeperOf(q)?.mends ?? [],
                worn = holder => (holder.inventory?.items ?? []).flatMap(it => [
                    ...this.repairTarget(it) && mends.includes(this.repairSkillOf(it)) ? [it] : [], ...worn(it)
                ]),
                rank = it => (this.isOn(it) ? 0 : 1000) + this.durabilityOf(it);
            return [p, ...this.allPiecesOf('player').filter(o => o !== p && o.mapId === q.mapId && this.cellDist(o, q) <= PARTY)]
                .map(o => ({p:o, items:worn(o).sort((a, b) => rank(a) - rank(b) || a.id - b.id)})).filter(({items}) => items.length);
        },
        
        /*  What mending item it (as good as new) costs piece p, in gold. */
        mendPrice: function(p, it) {
            const own = {...it, inventory:undefined}, // (not what's in it)
                [value, worth] = [{...own, durability:undefined}, own].map(i => this.itemValue(i) ?? 0);
            return this._keeperPrice(p, 'mendPrice', {value, worth, durability:this.durabilityOf(it)});
        },
        
        /*  What mending items costs piece p, all of them. */
        mendCost: function(p, items) {return items.reduce((n, it) => n + this.mendPrice(p, it), 0);},
        
        /*  Why piece p can't have keeper q mend items (some of mendable's, all of them or
            none): '' if it can, else 'over', 'player' (not yours, or not next to them), 'missing'
            (nothing, or something that isn't there to mend) or 'gold'. */
        mendProblem: function(p, q, items) {
            const why = this._keeperWhy(p, q), all = why ? null : new Set(this.mendable(p, q).flatMap(o => o.items));
            return why || (!items.length || !items.every(it => all.has(it)) ? 'missing' :
                this.countOf(p, ITEM_GOLD) < this.mendCost(p, items) ? 'gold' : '');
        },
        
        /*  Piece p has keeper q mend items, if it can (see above). Returns whether it did. */
        playerMend: function(p, q, items) {
            return this._commission(p, q, this.mendProblem(p, q, items), 'mend', () => ({
                price:this.mendCost(p, items), what:items.map(it => this.itemName({...it, durability:undefined})).join(', '),
                does:() => {
                    for (const it of items) this.setDurability(it, pkg.durability.WHOLE);
                }
            }));
        },
        
        // ---- Making ----
        /*  How many times over piece p has what make (one of a keeper's makes) takes. */
        makeCount: function(p, make) {return Math.floor(make.with.reduce((n, kind) => n + this.countOf(p, kind), 0) / make.n);},
        
        /*  What having make made once costs piece p, in gold. */
        makePrice: function(p, make) {
            return this._keeperPrice(p, 'makePrice', {value:worthOf(make.into), worth:(pkg.items.get(make.with[0])?.value ?? 0) * make.n});
        },
        
        /*  Why piece p can't have keeper q make make, times over: '' if it can, else 'over',
            'player' (not yours, or not next to them), 'missing' (they don't make it), 'short'
            (it hasn't what it takes) or 'gold'. */
        makeProblem: function(p, q, make, times = 1) {
            return this._keeperWhy(p, q) || (!this.keeperOf(q).makes.includes(make) ? 'missing' :
                !(times >= 1) || this.makeCount(p, make) < times ? 'short' :
                this.countOf(p, ITEM_GOLD) < times * this.makePrice(p, make) ? 'gold' : '');
        },
        
        /*  Piece p has keeper q make make, times over, if it can (see above): it's given to p
            (what it can't carry falls under it). Returns whether it did. */
        playerMake: function(p, q, make, times = 1) {
            return this._commission(p, q, this.makeProblem(p, q, make, times), 'made', () => ({
                price:times * this.makePrice(p, make), what:timesOf(times, make.name),
                does:() => {
                    let left = times * make.n;
                    for (const kind of make.with) left -= this.removeKind(p, kind, left);
                    // (All at once, so they stack)
                    this.giveRolled(p, Array(times).fill(make.into).flat(), () => 0);
                }
            }));
        },
        
        // ---- Crafts ----
        /*  What keeper q can do with the leather piece p carries: {tans, works}, each a list of
            {kind, hide (an id, or null), count (how many of it p has), crafts}, one for each
            kind of thing of each hide: raw hides, with what tans them, and leather, with all
            that's made of it. */
        leatherWork: function(p, q) {
            const skills = this.keeperOf(q)?.crafts ?? [],
                crafts = pkg.crafts.list().filter(c => !c.best && c.skills.some(s => skills.includes(s)) &&
                    Object.keys(c.from).every(pkg.hides.takes) && c.into.every(e => pkg.hides.takes(e.kind))),
                of = list => [...new Set(list.flatMap(c => Object.keys(c.from)))].flatMap(kind =>
                    [null, ...pkg.hides.list().map(h => h.id)].map(hide => ({kind, hide, count:this.countOf(p, kind, hide), crafts:list.filter(c => c.from[kind])}))
                        .filter(o => o.count > 0));
            return {tans:of(crafts.filter(c => c.tans)), works:of(crafts.filter(c => !c.tans))};
        },
        
        /*  What having craft done once, with leather of hide (an id, or null), costs piece p, in
            gold. */
        orderPrice: function(p, craft, hide) {
            const worth = (kind, count) => this.itemValue(this.setHide({kind, count}, hide)) ?? 0;
            return this._keeperPrice(p, 'makePrice', {
                value:craft.into.reduce((n, e) => n + worth(e.kind, e.count[1]), 0),
                worth:Object.entries(craft.from).reduce((n, [kind, count]) => n + worth(kind, count), 0)
            });
        },
        
        /*  Why piece p can't have keeper q do craft with leather of hide, times over: '' if it
            can, else as makeProblem. */
        orderProblem: function(p, q, craft, hide, times = 1) {
            const why = this._keeperWhy(p, q);
            if (why) return why;
            const {tans, works} = this.leatherWork(p, q);
            return !(times >= 1) || !Object.entries(craft.from).every(([kind, n]) => this.countOf(p, kind, hide) >= times * n) ? 'short' :
                ![...tans, ...works].some(o => o.hide === hide && o.crafts.includes(craft)) ? 'missing' :
                this.countOf(p, ITEM_GOLD) < times * this.orderPrice(p, craft, hide) ? 'gold' : '';
        },
        
        /*  Piece p has keeper q do craft with leather of hide, times over, if it can (see above):
            it's given what's made. Returns whether it did. */
        playerOrder: function(p, q, craft, hide, times = 1) {
            return this._commission(p, q, this.orderProblem(p, q, craft, hide, times), 'made', () => ({
                price:times * this.orderPrice(p, craft, hide), what:timesOf(times, this.craftLabels(craft, hide).into),
                does:() => {
                    for (const [kind, n] of Object.entries(craft.from)) this.removeKind(p, kind, times * n, p, hide);
                    this.giveRolled(p, Array(times).fill(craft.into).flat(), () => 0, 1, null, hide);
                }
            }));
        }
    });
})(hc);
