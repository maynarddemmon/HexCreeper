/*  Damage types (data/rules.json5's "damageTypes" and "damageCategories"): what kind of
    harm a loss of HP is, slashing, fire, poison, thirst... Each loss of HP is a wound of
    its damage type (see Vitals.js, Wounds), which decides what heals it (see heals maps,
    below), and whether a wound of it adds to the one of its type a piece has (aggregates:
    within so many turns of that one's last, or always, see aggregates below).
    
    A damage type: {name, wound (what a wound of it is called: slashing's a cut),
    aggregates, knock ([min, max]: the cells it knocks what it hurts back, if any: see
    Knockback.js)}. A subtype is the type's id, a ".", and anything ("poison.mold"): it's the
    type, but its own (its wounds apart from the type's other subtypes'), named as the
    data has it if it's there ("poison.mold":{"name":..., "wound":...}), else for its
    type ("poison (mold)").
    
    A category is a name in capitals for a set of types: its types, or categories whose
    types are in it ("KINETIC":["PHYSICAL", "CONCUSSIVE"]). A type is in at most one of
    the smallest ones, as the data has them; the larger ones hold the smaller ones.
    
    Maps, by damage type: what something does or stops of each type, {key:value}, a key a
    type, a subtype or a category. What a map gives a type (see valueOf) is its key for it,
    most specific first: the subtype, then the type, then the smallest category it's in,
    then the next smallest, and so on (PHYSICAL over KINETIC over DAMAGE over ALL); none,
    nothing. A number for a map is all of them that (as "ALL":n would be).
        damage      {type:[min, max]}: an attack's dice, each rolled (see Combat.js); its
                    keys are types or subtypes, not categories
        armor, resistance, penetration
                    {key:n}: damage reduction (less than 0: more damage), and what goes
                    through armor (see Combat.js)
        immunities  {key:n}: the % chance a piece ignores an attack's damage of a type
        heals, hurts
                    {key:amount}: what heals a piece, each wound by its type's (see
                    Vitals.heal); what hurts it, a harm: an item's hurts, a gas's, an
                    effect's, a fluid's immersion and drowning (see Harms.js: isHarm). An
                    amount (Maynard, 12-12; see isAmount) is points, or [min, max] (rolled),
                    and after those, in any order, "crit": critical (healing critical wounds
                    too; hurting, a critical wound); and for what hurts, a save: a formula of
                    the piece's stats (STAT_VARS: "25 + con"), the d100 roll at or under which
                    it takes none of it (see Harms.saveChance) */
(pkg => {
    'use strict';
    
    const {Subtypes, isObj} = pkg,
        isCategory = k => /^[A-Z][A-Z_]*$/.test(k),
        
        // category -> its types (a Set); type -> the categories it's in, smallest first
        CATEGORIES = new Map(),
        TYPE_CATEGORIES = new Map();
    
    // (aggregates: true, Infinity; false, 0; not given, null, its type's for a subtype)
    pkg.damageTypes = new Subtypes('damage type', (e, id, at = pkg.check.problems()) =>
        at.all(e, [
            ['aggregates', pkg.check.says(v => v === undefined || typeof v === 'boolean' || pkg.check.nonNeg(v),
                'true or false, or turns (at least 0), if given')],
            ['wound', pkg.check.optText],
            ['knock', pkg.check.says(v => v === undefined || (Array.isArray(v) && v.length === 2 && pkg.isNatNum(v[0]) &&
                pkg.isIntOfAtLeast(v[1], v[0])), '[min, max], whole numbers, if given')]
        ]) ? {
            wound:e.wound ?? null,
            knock:e.knock ?? null,
            aggregates:e.aggregates === undefined ? null : e.aggregates === true ? Infinity : e.aggregates || 0
        } : null);
    
    const base = type => type.split('.')[0],
        
        /*  Damage type, subtype or category k's keys to look for in a map, most specific
            first (see above). */
        keysOf = type => {
            const b = base(type);
            return [...type === b ? [type] : [type, b], ...TYPE_CATEGORIES.get(b) ?? []];
        };
        
    pkg.Damage = {
        base,
        isCategory,
        
        /*  The categories in data ({NAME:[types or categories]}) made usable, each to its
            types. Returns what's wrong with them (a list of messages: none if all is well). */
        defineCategories: data => {
            const problems = [], raw = isObj(data) ? data : {};
            CATEGORIES.clear();
            TYPE_CATEGORIES.clear();
            const flatten = (name, chain) => {
                if (CATEGORIES.has(name)) return CATEGORIES.get(name);
                const out = new Set();
                if (chain.includes(name)) {
                    problems.push('damage category ' + name + ' holds itself: ' + [...chain, name].join(' > '));
                    return out;
                }
                for (const k of Array.isArray(raw[name]) ? raw[name] : []) {
                    if (typeof k !== 'string') {
                        problems.push('damage category ' + name + ' holds ' + JSON.stringify(k));
                    } else if (isCategory(k)) {
                        if (Object.hasOwn(raw, k)) {
                            for (const t of flatten(k, [...chain, name])) out.add(t);
                        } else {
                            problems.push('damage category ' + name + ' holds ' + k + ', which there is none of');
                        }
                    } else if (pkg.damageTypes.get(k)) {
                        out.add(k);
                    } else {
                        problems.push('damage category ' + name + ' holds ' + k + ', which is no damage type');
                    }
                }
                CATEGORIES.set(name, out);
                return out;
            };
            for (const [name, list] of Object.entries(raw)) {
                if (!isCategory(name) || !Array.isArray(list)) {
                    problems.push('damage category ' + name + ' should be a name in capitals for a list');
                } else {
                    flatten(name, []);
                }
            }
            // (Each type's categories, smallest first; two the same size holding it: a problem)
            for (const t of pkg.Damage.typesIn()) {
                const holding = [...CATEGORIES].filter(([, types]) => types.has(t)).sort(([, a], [, b]) => a.size - b.size);
                holding.forEach(([name, types], i) => {
                    if (i && types.size === holding[i - 1][1].size) {
                        problems.push(`damage type ${t} is in ${holding[i - 1][0]} and ${name}, neither smaller`);
                    }
                });
                TYPE_CATEGORIES.set(t, holding.map(([name]) => name));
            }
            return problems;
        },
        
        /*  Whether k is a key a map can have: a damage type, a subtype of one, or a
            category (unless types, only types and subtypes). */
        isKey: (k, types = false) => typeof k === 'string' && (isCategory(k) ? !types && CATEGORIES.has(k) :
            !!pkg.damageTypes.get(base(k)) && !k.endsWith('.')),
        
        /*  The types in category name (all of them for none): ids. */
        typesIn: name => name ? [...CATEGORIES.get(name) ?? []] : pkg.damageTypes.list().map(e => e.id).filter(t => base(t) === t),
        
        /*  What map (see above: undefined or null for none) gives damage type (or subtype)
            type: its most specific key's value, or dflt if it has none. */
        valueOf: (map, type, dflt = 0) => {
            if (map == null) return dflt;
            if (!isObj(map)) return map;
            const k = keysOf(type).find(k => Object.hasOwn(map, k));
            return k === undefined ? dflt : map[k];
        },
        
        /*  Whether v is an amount (see heals, hurts, above): points, or [min, max] and then,
            in any order, "crit" and (with save) a save formula of STAT_VARS that makes
            sense, each at most once; each points ok says are good (at least 0, if not
            given), min no more than max. */
        isAmount: (v, ok = n => Number.isFinite(n) && n >= 0, {save = false} = {}) => {
            if (typeof v === 'number') return ok(v);
            if (!Array.isArray(v) || v.length < 2 || !ok(v[0]) || !ok(v[1]) || v[0] > v[1]) return false;
            const extras = v.slice(2), saves = extras.filter(e => e !== 'crit');
            return extras.length - saves.length <= 1 && saves.length <= (save ? 1 : 0) &&
                saves.every(e => typeof e === 'string' && !pkg.attrs.formulaProblem(e, pkg.STAT_VARS));
        },
        
        /*  Whether v is a harm (see Harms.js): a map by damage type (types and subtypes, not
            categories) of amounts, each with a save if it likes (see isAmount). */
        isHarm: Object.assign(v => pkg.Damage.isMap(v, x => pkg.Damage.isAmount(x, undefined, {save:true}), {types:true}),
            {says:'{damage type:points, or [min, max] then "crit" and a save formula, if any}'}),
        
        /*  Amount v (see isAmount; nothing, none) as {min, max, crit, save (its formula, or
            null)}. */
        amountOf: v => {
            if (!Array.isArray(v)) return {min:v ?? 0, max:v ?? 0, crit:false, save:null};
            const extras = v.slice(2);
            return {min:v[0], max:v[1], crit:extras.includes('crit'), save:extras.find(e => e !== 'crit') ?? null};
        },
        
        /*  The sum of what each of maps gives type (see valueOf). */
        sumOf: (maps, type) => maps.reduce((n, m) => n + pkg.Damage.valueOf(m, type), 0),
        
        /*  Whether a map's values (dice: see above) make sense: an object of keys (types
            only, with types) and values that ok says are good; or with number, a number
            ok says is. */
        isMap: (v, ok, {types = false, number = false} = {}) => number && typeof v === 'number' ? ok(v) :
            isObj(v) && Object.entries(v).every(([k, x]) => typeof k === 'string' && !!k &&
                (!types || !isCategory(k)) && ok(x)),
        
        /*  The keys of map that aren't damage types, subtypes of them or categories (types
            only, with types): for warnings, once the types are defined. */
        badKeys: (map, types = false) => isObj(map) ? Object.keys(map).filter(k => !pkg.Damage.isKey(k, types)) : [],
        
        /*  For how many turns since a wound of damage type (or subtype) type was last hurt
            new damage of it adds to it (see Vitals.addWound; Maynard, 12-12): its own
            aggregates, a subtype's else its type's (0, never; Infinity, always). */
        aggregates: type => pkg.damageTypes.get(type)?.aggregates ?? pkg.damageTypes.get(base(type))?.aggregates ?? 0,
        
        /*  How many cells harm of a damage type (or subtype) knocks back what it hurts
            ([min, max]: see Knockback.js), or null for none. */
        knockOf: type => pkg.damageTypes.get(type)?.knock ?? pkg.damageTypes.get(base(type))?.knock ?? null,
        
        /*  What a damage type (or subtype) is called, and what a wound of it is: {name,
            wound}. */
        namesOf: type => {
            const own = pkg.damageTypes.get(type), b = pkg.damageTypes.get(base(type)),
                sub = type.slice(base(type).length + 1);
            if (own) return {name:own.name, wound:own.wound ?? b?.wound ?? own.name};
            const name = b?.name ?? type, wound = b?.wound ?? name;
            return sub ? {name:`${name} (${sub})`, wound:`${wound} (${sub})`} : {name, wound};
        },
        
        /*  Map (see above), in words: its values (with format) by key, a category for its
            types where all of them have the same ("physical 4, fire 1"); none, ''. */
        describe: (map, format = String) => {
            if (map == null) return '';
            if (!isObj(map)) return map ? format(map) : '';
            const types = pkg.Damage.typesIn(),
                values = new Map(types.map(t => [t, pkg.Damage.valueOf(map, t)])),
                left = new Set(types.filter(t => values.get(t))),
                parts = [];
            // (Largest categories first, each of whose types gives the same)
            const cats = [...CATEGORIES].filter(([, s]) => s.size > 1).sort(([, a], [, b]) => b.size - a.size);
            for (const [name, set] of cats) {
                const ts = [...set], v = values.get(ts[0]);
                if (v && ts.every(t => left.has(t) && values.get(t) === v)) {
                    parts.push(name.toLowerCase() + ' ' + format(v));
                    for (const t of ts) left.delete(t);
                }
            }
            for (const t of types) if (left.has(t)) parts.push(pkg.Damage.namesOf(t).name + ' ' + format(values.get(t)));
            // (Subtypes, on their own)
            for (const [k, v] of Object.entries(map)) {
                if (k.includes('.') && v) parts.push(pkg.Damage.namesOf(k).name + ' ' + format(v));
            }
            return parts.join(', ');
        }
    };
})(hc);
