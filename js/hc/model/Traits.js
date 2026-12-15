/*  Traits (Maynard, 12-14): what a creature is like, apart from its species, that can be
    mixed and matched: "creature_medium" (its height, stats and how much it carries),
    "build_stout", "mold_eater" (mold doesn't hurt it)... Each is defined once
    (entities.json5's "traits": {id:{name, description, ...what it gives}}) and named by
    the species, backgrounds and enemy profiles that have it, and by a piece itself
    (p.traits, saved: one gained on leveling, a quest's reward, later an item's).
    
    What a trait can give:
      - Bases for a creature's attributes, as a species gives them (see Characters.js):
            height       meters, or [min, max] (each creature's somewhere in it)
            slots        the stacks it can carry
            stats        {stat:[min, base, max] (or [min, max])}, stat by stat
        A species' own are over its traits' (a later trait's over an earlier one's), and
        the traits a creature has from elsewhere (its backgrounds', its profile's, its
        own) over its species' (see composeAttrs).
      - Adjustments to those, added to whatever the bases come to (a species can have
        them too: a dwarf's heightAdj):
            heightAdj    meters, or [to min, to max]
            slotsAdj     a whole number
            statsAdj     {stat:n (to each of min, base and max), or [to min, to
                         base, to max]}: build_stout's {"str":[0, 1, 0]}
        A creature's base stats are where it starts (its creation points and stat
        points on top); a trait gained or lost once it's made moves its stats as far as
        it moves their bases (Maynard, 12-14: a Ring of Strength's {"str":[0, 2, 2]}, 2
        more str while it has it: see changeTraits).
      - What adds to what the creature has otherwise (its species', its profile's, its
        other traits'):
            resistance   by damage type (as a species': {"poison.mold":1}; see Combat.js,
                         resistanceFor)
            armor        by damage type, as natural armor (see Combat.armorFor)
            immunities   the % chance it ignores damage, by damage type: these don't
                         add, but combine as chances do (50% and 90% are 95%: 1 − 0.5 ×
                         0.1; see Combat.immunityFor)
        Any number in these can be a range, [min, max], rolled for each piece that has it
        once (each on its own: whole numbers if both ends are, else to the hundredth),
        and kept (p.traitRolls, {id:the trait's values rolled}, saved): one fire-born
        kobold 3 against fire, another 5.
    
    A list of traits (a species', a background's, a profile's, a piece's own) names each
    it adds by its id; "-id" takes one away, "--id" two (as many as the dashes). A
    piece's are those of its species, then its backgrounds' (in order), then its
    profile's (an enemy's), then its own, counted as they go (never below 0): a trait
    counted at least once it has, once, however many times it's named (in the order it
    came to have them: one taken away and given again, last). A sub-species'
    list follows its parent's (see Subtypes.js). */
(pkg => {
    'use strict';
    
    const {Subtypes, STATS, isObj, rollBetween, check:{nat, pos}} = pkg,
        
        // What a trait adds to (see above), its numbers rolled
        FIELDS = ['resistance', 'armor', 'immunities'],
        // The attributes a trait (or a species) can give a base for, and adjust
        BASES = ['height', 'slots', 'stats'],
        ADJS = ['heightAdj', 'slotsAdj', 'statsAdj'],
        
        // Whether v is a range of numbers ok says are good ([min, max], in order)
        isRange = (v, ok) => Array.isArray(v) && v.length === 2 && v.every(n => Number.isFinite(n) && ok(n)) && v[0] <= v[1],
        // Whether v is a number ok says is good, or a range of them
        isValue = (v, ok = () => true) => Number.isFinite(v) ? ok(v) : isRange(v, ok),
        // Whether v ({key:value}) is a map of values (see isValue) by damage type
        isTypeMap = (v, ok) => v === undefined || pkg.Damage.isMap(v, x => isValue(x, ok)),
        // Whether v has a range in it, anywhere
        hasRange = v => Array.isArray(v) || (isObj(v) && Object.values(v).some(hasRange)),
        // Whether v is {stat:what ok says is good}, of the stats
        isStatMap = (v, ok) => isObj(v) && Object.entries(v).every(([s, x]) => STATS.includes(s) && ok(x)),
        
        /*  What's wrong with the bases and adjustments (see above) entry gives, as the
            entries for a Problems' all (see Check.js): a trait's or a species' (not its
            stats, without stats: it says what's wrong with each itself). */
        attrChecks = (entry, {stats = true} = {}) => [
            ['height', entry.height === undefined || isValue(entry.height, pos), 'should be ' + pos.says + ', or [min, max]'],
            ['slots', entry.slots === undefined || nat(entry.slots), 'should be ' + nat.says],
            ['stats', !stats || entry.stats === undefined || isStatMap(entry.stats, pkg.isStatRange),
                'should be {stat:[min, max] or [min, base, max]}: whole numbers, at least 0, in order'],
            ['heightAdj', entry.heightAdj === undefined || Number.isFinite(entry.heightAdj) ||
                (Array.isArray(entry.heightAdj) && entry.heightAdj.length === 2 && entry.heightAdj.every(Number.isFinite)),
            'should be a number (meters), or [to min, to max]'],
            ['slotsAdj', entry.slotsAdj === undefined || Number.isInteger(entry.slotsAdj), 'should be a whole number'],
            ['statsAdj', entry.statsAdj === undefined || isStatMap(entry.statsAdj, v => Number.isInteger(v) ||
                (Array.isArray(v) && v.length === 3 && v.every(Number.isInteger))),
            'should be {stat:a whole number, or [to min, to base, to max]}']
        ],
        
        // [min, base, max] for a stat as the data has it (see above)
        statTriple = v => v.length === 2 ? [v[0], Math.round((v[0] + v[1]) / 2), v[1]] : [...v],
        // [to min, to base, to max] for a stat's adjustment
        adjTriple = v => Array.isArray(v) ? v : [v, v, v],
        // Meters, to the millionth (so 1.5 − 0.4 is 1.1)
        meters = n => Math.round(n * 1e6) / 1e6,
        
        /*  v (a value, or a map of them: see above) with each range in it rolled with rng:
            whole numbers if both its ends are, else to the hundredth. */
        roll = (v, rng) => Array.isArray(v) ?
            Number.isInteger(v[0]) && Number.isInteger(v[1]) ? rollBetween(v[0], v[1], rng) :
                Math.round((v[0] + rng() * (v[1] - v[0])) * 100) / 100 :
            isObj(v) ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, roll(x, rng)])) : v,
        
        /*  A trait as the data has it, made usable ({resistance, armor, immunities (by
            damage type), each or null; ranged: whether any has a range; attrs: the bases
            and adjustments it gives, as the data has them (see above), {} for none}), or
            null if it isn't, saying why in at (a Problems: see Check.js). */
        parseTrait = (entry, id, at) => {
            const {resistance, armor, immunities} = entry,
                ok = at.all(entry, [
                    ['resistance', isTypeMap(resistance, Number.isFinite), 'should be {damage type:n, or [min, max]}'],
                    ['armor', isTypeMap(armor, Number.isFinite), 'should be {damage type:n, or [min, max]}'],
                    ['immunities', isTypeMap(immunities, n => n >= 0 && n <= 100),
                        'should be {damage type:% (0 to 100), or [min, max]}'],
                    ...attrChecks(entry)
                ]);
            return ok ? {
                resistance:structuredClone(resistance ?? null), armor:structuredClone(armor ?? null),
                immunities:structuredClone(immunities ?? null), ranged:FIELDS.some(f => hasRange(entry[f])),
                attrs:Object.fromEntries([...BASES, ...ADJS].filter(f => entry[f] !== undefined)
                    .map(f => [f, structuredClone(entry[f])]))
            } : null;
        },
        
        /*  Counts (a Map, id → n, in the order they came to be had) with list (a list of
            traits: see above) worked in, in order (never below 0: one taken away
            altogether is left out, and given again, comes last); returns counts. */
        countTraits = (counts, list) => {
            for (const s of list ?? []) {
                const dashes = /^-*/.exec(s)[0].length, id = s.slice(dashes),
                    n = Math.max(0, (counts.get(id) ?? 0) + (dashes ? -dashes : 1));
                if (n) {
                    counts.set(id, n);
                } else {
                    counts.delete(id);
                }
            }
            return counts;
        },
        
        // The ids of the traits there are with a count in counts, in its order
        idsOf = counts => [...counts].filter(([id, n]) => n > 0 && pkg.traits.get(id)).map(([id]) => id);
    
    pkg.traits = new Subtypes('trait', parseTrait);
    
    /*  What's wrong with the bases and adjustments (see above) entry gives (a trait or a
        species), as the entries for a Problems' all (see Check.js). */
    pkg.traitAttrChecks = attrChecks;
    
    /*  Whether v is a stat's range as the data has it: [min, max] or [min, base, max],
        whole numbers, at least 0, in order. */
    pkg.isStatRange = v => Array.isArray(v) && (v.length === 2 || v.length === 3) && v.every(nat) &&
        v.every((n, i) => !i || n >= v[i - 1]);
    
    /*  entry (a species as the data has it, its "extends" worked out, its bases and
        adjustments good: see traitAttrChecks) with those of its traits and of more's
        (lists of traits a creature of it has from elsewhere: its backgrounds', its
        profile's, its own) worked in (see above): the bases its traits give under its
        own (a later trait's over an earlier one's), more's over them; then every
        adjustment (its own too) added, to defaults' ({height, slots, stat}) where
        nothing gives a base. Its adjustments are gone from what it gives. */
    pkg.composeAttrs = (entry, more = [], defaults) => {
        const own = countTraits(new Map(), entry.traits), all = new Map(own);
        for (const l of more) countTraits(all, l);
        const ids = idsOf(all),
            attrs = id => pkg.traits.get(id).attrs,
            // (Under its own: its species' traits; over them: the rest)
            layers = [...ids.filter(id => own.has(id)).map(attrs), entry, ...ids.filter(id => !own.has(id)).map(attrs)],
            adjs = [entry, ...ids.map(attrs)],
            {heightAdj:_h, slotsAdj:_s, statsAdj:_st, ...out} = entry;
        for (const f of ['height', 'slots']) {
            const from = layers.findLast(a => a[f] !== undefined);
            if (from) out[f] = from[f];
        }
        const stats = Object.assign({}, ...layers.map(a => a.stats ?? {}));
        if (Object.keys(stats).length) out.stats = stats;
        // (Adjustments: meters, to each end; stacks; to each of a stat's three)
        if (adjs.some(a => a.heightAdj !== undefined)) {
            const h = out.height ?? defaults.height, [short, tall] = Array.isArray(h) ? h : [h, h],
                [toShort, toTall] = adjs.reduce(([a, b], x) => (v => [a + v[0], b + v[1]])(
                    Array.isArray(x.heightAdj) ? x.heightAdj : [x.heightAdj ?? 0, x.heightAdj ?? 0]), [0, 0]);
            out.height = [meters(short + toShort), meters(tall + toTall)].sort((a, b) => a - b);
        }
        if (adjs.some(a => a.slotsAdj !== undefined)) {
            out.slots = Math.max(0, (out.slots ?? defaults.slots) + adjs.reduce((n, a) => n + (a.slotsAdj ?? 0), 0));
        }
        for (const s of STATS) {
            const by = adjs.map(a => a.statsAdj?.[s]).filter(v => v !== undefined).map(adjTriple);
            if (!by.length) continue;
            const [min, base, max] = statTriple(out.stats?.[s] ?? defaults.stat)
                    .map((n, i) => n + by.reduce((m, v) => m + v[i], 0)),
                low = Math.max(0, min), high = Math.max(low, max);
            out.stats = {...out.stats, [s]:[low, Math.min(high, Math.max(low, base)), high]};
        }
        return out;
    };
    
    /*  Whether v is a list of traits (see above), if given: ids, each after as many
        dashes as it likes. */
    pkg.isTraitList = Object.assign(v => v === undefined || (Array.isArray(v) &&
        v.every(s => typeof s === 'string' && /^-*[^-]/.test(s))), {says:'a list of trait ids ("-id" to take one away), if given'});
    
    /*  Warns of the traits a list (see above) names that there are none of, saying whose
        list it is. */
    pkg.warnTraits = (list, whose) => {
        for (const s of list ?? []) {
            const id = s.replace(/^-*/, '');
            if (!pkg.traits.get(id)) console.warn(whose, 'names trait', id, 'which there is none of');
        }
    };
    
    pkg.Traits = new JS.Module('Traits', {
        /*  The lists of traits piece p's come from (see above), in order: its species',
            its backgrounds', its profile's (an enemy's), its own. */
        traitLists: function(p) {
            return [
                pkg.species.get(p.species)?.traits,
                ...(p.backgrounds ?? []).map(b => pkg.backgrounds.get(b.id)?.traits),
                p.owner === 'enemy' ? pkg.enemies.get(p.enemyId ?? 'creeper')?.traits : null,
                p.traits
            ].filter(l => l?.length);
        },
        
        /*  The ids of the traits piece p has (see above), each once, in the order it came
            to have them: those there are. */
        traitIds: function(p) {
            const lists = this.traitLists(p);
            if (!lists.length) return [];
            const counts = new Map();
            for (const l of lists) countTraits(counts, l);
            return idsOf(counts);
        },
        
        /*  Whether piece p has the trait with this id (see traitIds). */
        hasTrait: function(p, id) {return this.traitIds(p).includes(id);},
        
        /*  The traits piece p has (see traitIds), each as the data has it with its
            values as they were rolled for p (see rolledTrait): [{id, name, description,
            resistance, ...}]. */
        traitsOf: function(p) {return this.traitIds(p).map(id => this.rolledTrait(p, id));},
        
        /*  The trait with this id, its values (see above) as they were rolled for piece p
            (rolled now, and kept, if they weren't). */
        rolledTrait: function(p, id) {
            const t = pkg.traits.get(id);
            if (!t?.ranged) return t;
            let rolled = p.traitRolls?.[id];
            if (!rolled) {
                const rng = this.rngFor('trait', p.id, id);
                rolled = Object.fromEntries(FIELDS.map(f => [f, roll(t[f], rng)]));
                (p.traitRolls ??= {})[id] = rolled;
            }
            return {...t, ...rolled};
        },
        
        /*  Piece p's traits' values are rolled (see above), those that weren't. */
        rollTraits: function(p) {
            for (const id of this.traitIds(p)) this.rolledTrait(p, id);
        },
        
        /*  Piece p gains the trait with this id, as its own (if it has it already, it
            has it as it was); or loses one (see above: "-id" in its own list). Its stats
            go up or down as far as its base ones do (Maynard, 12-14: see changeTraits). */
        gainTrait: function(p, id) {
            this.changeTraits(p, () => {p.traits = [...p.traits ?? [], id];});
            this.rolledTrait(p, id);
        },
        loseTrait: function(p, id) {this.changeTraits(p, () => {p.traits = [...p.traits ?? [], '-' + id];});},
        
        /*  Piece p's traits change as change() changes them: each of its stats goes up or
            down as far as its base one does (Maynard, 12-14: a Ring of Strength's
            statsAdj {"str":[0, 2, 2]}, worn, 2 more str, and 2 more at most; taken off,
            2 less), so it's as if it had started with them (see Characters.templateOf;
            its creation points and stat points stay on top). */
        changeTraits: function(p, change) {
            const was = this.templateOf(p).base;
            change();
            const now = this.templateOf(p).base;
            if (p.stats) for (const s of STATS) p.stats[s] += (now[s] ?? 0) - (was[s] ?? 0);
        },
        
        /*  The traits a creature of the species with this id has from it (see above), as
            the data has them (ranges and all): [{id, name, description, ...}]. For
            describing the species. */
        speciesTraits: function(speciesId) {
            return idsOf(countTraits(new Map(), pkg.species.get(speciesId)?.traits)).map(id => pkg.traits.get(id));
        },
        
        /*  What piece p's traits give, by damage type, for field (resistance, armor,
            immunities: see above): [maps]. */
        traitMaps: function(p, field) {return this.traitsOf(p).map(t => t[field]).filter(Boolean);}
    });
})(hc);
