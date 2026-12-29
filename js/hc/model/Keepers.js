/*  Keepers (Maynard, 12-28; a module included in Game): somebody who's always by a fixture, a
    shop's counter (its kind's "keeper": see Fixtures.js), a person (see People.js) who does
    something for gold there: the town's smith, who mends what your pieces have. (To come:
    making it better.)
    
    A keeper is {name, species, background, level, says (what they say when you talk to them,
    if anything), mends (the ids of the skills whose repairs they do: see
    Repair.repairSkillOf)}. They stand in the room their fixture's in, as near it as leaves
    everybody a way through (see Recruits._spotFor), there from the first turn that ends on its
    map (see settleKeepers: so in a game saved before there were any too), and don't leave
    (piece.keeps, {x, y}: their fixture's place).
    
    Mending: a piece of yours next to them has what it, and any of yours within PARTY of them,
    carries, equipped or packed, made perfect, from any condition, without fail, for the
    mendPrice rule's gold each (of what it's worth as new and as it is, its durability and the
    piece's Haggle value), out of its own. It's their work, so it takes none of its action
    points, and teaches it nothing. */
(pkg => {
    'use strict';
    
    const {ITEM_GOLD, SKILL_HAGGLE} = pkg,
        {text} = pkg.check,
        PARTY = 5; // how far from a keeper those of yours can be whose things they'll mend
    
    /*  A fixture kind's keeper as the data has it, made usable; null for none, undefined if it
        doesn't make sense. */
    pkg.parseKeeper = v => v === undefined || v === null ? null :
        pkg.isObj(v) && [v.name, v.species, v.background].every(text) && Number.isInteger(v.level) && v.level >= 1 &&
            (v.says === undefined || text(v.says)) && Array.isArray(v.mends) && v.mends.length > 0 && v.mends.every(text) ?
            {name:v.name, species:v.species, background:v.background, level:v.level, says:v.says ?? '', mends:[...v.mends]} : undefined;
    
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
        }
    });
})(hc);
