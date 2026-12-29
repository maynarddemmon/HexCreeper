/*  Keepers (Maynard, 12-28; a module included in Game): somebody who's always by a fixture, a
    shop's counter (its kind's "keeper": see Fixtures.js), a person (see People.js) who does
    something for gold there: the town's smith and its leatherworker, who mend what your pieces
    have, and its apothecary, who makes medicine of what they bring. (To come: making weapons
    and armor better.)
    
    A keeper is {name, species, background, level, says (what they say when you talk to them,
    if anything), does (what they do, for the status), mends (the ids of the skills whose
    repairs they do: see Repair.repairSkillOf), makes (what they make: [{name, takes (what of,
    in words), with ([item ids]: one or another of them, those first used first), n (how many
    of those), into (a list of items: see Items.parseItemList)}])}. They stand in the room their fixture's in, as near it as leaves
    everybody a way through (see Recruits._spotFor), there from the first turn that ends on its
    map (see settleKeepers: so in a game saved before there were any too), and don't leave
    (piece.keeps, {x, y}: their fixture's place).
    
    Mending: a piece of yours next to them has what it, and any of yours within PARTY of them,
    carries, equipped or packed, made perfect, from any condition, without fail, for the
    mendPrice rule's gold each (of what it's worth as new and as it is, its durability and the
    piece's Haggle value), out of its own. It's their work, so it takes none of its action
    points, and teaches it nothing.
    
    Making: of what a piece of yours next to them carries (anywhere in what it carries), for the
    makePrice rule's gold each (of what's made, and what it's made of, are worth, and Haggle),
    with what it comes in (a vial). The same: it takes no points, and never goes wrong. */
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
            return into?.length && into.every(e => e.kind) && text(v.name) && text(v.takes) && isTexts(v.with) && v.with.length && Number.isInteger(n) && n >= 1 ?
                {name:v.name, takes:v.takes, with:[...v.with], n, into} : null;
        },
        
        // What a list of items (see Items.parseItemList) is worth, as new, the most of each
        worthOf = list => list.reduce((sum, {kind, count, contents}) => {
            const k = pkg.items.get(kind);
            return sum + count[1] * ((k?.value ?? 0) / (k?.fluid ? 1000 : 1) + worthOf(contents));
        }, 0);
    
    /*  A fixture kind's keeper as the data has it, made usable; null for none, undefined if it
        doesn't make sense. */
    pkg.parseKeeper = v => {
        if (v === undefined || v === null) return null;
        const mends = v.mends ?? [], makes = Array.isArray(v.makes ?? []) ? (v.makes ?? []).map(parseMake) : [null];
        return pkg.isObj(v) && [v.name, v.species, v.background].every(text) && Number.isInteger(v.level) && v.level >= 1 &&
            [v.says, v.does].every(s => s === undefined || text(s)) && isTexts(mends) && makes.every(Boolean) && mends.length + makes.length > 0 ?
            {name:v.name, species:v.species, background:v.background, level:v.level, says:v.says ?? '', does:v.does ?? '', mends:[...mends], makes} : undefined;
    };
    
    pkg.Keepers = new JS.Module('Keepers', {
        /*  As a turn ends: each of the current map's fixtures with a keeper has them there (see
            above). */
        settleKeepers: function() {
            const {keepers} = this.fixturesToTick();
            if (!keepers.length) return;
            const people = this.allPiecesOf('person');
            for (const f of keepers) {
                if (people.some(q => q.keeps?.x === f.x && q.keeps.y === f.y)) continue;
                const {name, species, background, level} = this.fixtureType(f).keeper,
                    at = this._spotFor(f, {id:0, until:0}, this._spots(f), ([x, y]) => this.cellDist(f, {x, y}));
                if (at) this.addPerson(...at, {name, species, backgrounds:[background], level}).keeps = {x:f.x, y:f.y};
            }
        },
        
        /*  What person q is the keeper of (a fixture kind's keeper: see above), or null if
            they're none. */
        keeperOf: function(q) {
            const f = q?.keeps && this.isPerson(q) ? this.gameMap.fixtures.get(this.key(q.keeps.x, q.keeps.y)) : null;
            return f ? this.fixtureType(f).keeper : null;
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
            return Math.max(1, Math.round(this.rule('mendPrice', {
                value, worth, durability:this.durabilityOf(it), haggle:this.skillValue(p, SKILL_HAGGLE)
            })) || 0);
        },
        
        /*  Why piece p can't have keeper q mend items (some of mendable's, all of them or
            none): '' if it can, else 'over', 'player' (not yours, or not next to them), 'missing'
            (nothing, or something that isn't there to mend) or 'gold'. */
        mendProblem: function(p, q, items) {
            if (this.over) return 'over';
            if (!this.keeperOf(q) || this.personAt(p, q.x, q.y) !== q) return 'player';
            const all = new Set(this.mendable(p, q).flatMap(o => o.items));
            return !items.length || !items.every(it => all.has(it)) ? 'missing' :
                this.countOf(p, ITEM_GOLD) < items.reduce((n, it) => n + this.mendPrice(p, it), 0) ? 'gold' : '';
        },
        
        /*  Piece p has keeper q mend items, if it can (see above). Returns whether it did. */
        playerMend: function(p, q, items) {
            return this.doAction(p, !this.mendProblem(p, q, items), false, () => {
                const price = items.reduce((n, it) => n + this.mendPrice(p, it), 0),
                    names = items.map(it => this.itemName({...it, durability:undefined}));
                this.removeKind(p, ITEM_GOLD, price);
                for (const it of items) this.setDurability(it, pkg.durability.WHOLE);
                this.logCombat({kind:'mend', a:this.whoOf(p), who:q.name, what:names.join(', '), price});
            });
        },
        
        // ---- Making ----
        /*  How many times over piece p has what make (one of a keeper's makes) takes. */
        makeCount: function(p, make) {return Math.floor(make.with.reduce((n, kind) => n + this.countOf(p, kind), 0) / make.n);},
        
        /*  What having make made once costs piece p, in gold. */
        makePrice: function(p, make) {
            return Math.max(1, Math.round(this.rule('makePrice', {
                value:worthOf(make.into), worth:(pkg.items.get(make.with[0])?.value ?? 0) * make.n, haggle:this.skillValue(p, SKILL_HAGGLE)
            })) || 0);
        },
        
        /*  Why piece p can't have keeper q make make, times over: '' if it can, else 'over',
            'player' (not yours, or not next to them), 'missing' (they don't make it), 'short'
            (it hasn't what it takes) or 'gold'. */
        makeProblem: function(p, q, make, times = 1) {
            return this.over ? 'over' : !this.keeperOf(q) || this.personAt(p, q.x, q.y) !== q ? 'player' :
                !this.keeperOf(q).makes.includes(make) ? 'missing' : !(times >= 1) || this.makeCount(p, make) < times ? 'short' :
                this.countOf(p, ITEM_GOLD) < times * this.makePrice(p, make) ? 'gold' : '';
        },
        
        /*  Piece p has keeper q make make, times over, if it can (see above): it's given to p
            (what it can't carry falls under it). Returns whether it did. */
        playerMake: function(p, q, make, times = 1) {
            return this.doAction(p, !this.makeProblem(p, q, make, times), false, () => {
                const price = times * this.makePrice(p, make);
                this.removeKind(p, ITEM_GOLD, price);
                let left = times * make.n;
                for (const kind of make.with) left -= this.removeKind(p, kind, left);
                // (All at once, so they stack)
                this.giveRolled(p, Array(times).fill(make.into).flat(), () => 0);
                this.logCombat({kind:'made', a:this.whoOf(p), who:q.name, what:times > 1 ? i18n('keeper-times', times, make.name) : make.name, price});
            });
        }
    });
})(hc);
