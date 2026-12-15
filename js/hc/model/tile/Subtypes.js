/*  A set of subtypes from the game's data (data/environs.json5, entities.json5): the kinds of a kind of thing (solids,
    surfaces, fixtures), or the materials solids are made of. Every entry has a
    name and optionally a description; parse(entry, id, at) makes the rest of it usable, or
    gives null if it isn't, and the entry is left out with a console error ("Bad <kind>
    <id>"), saying why if parse said, at being a Problems (see Check.js) to record that
    in: "Bad item pickaxe: volume: should be a number, at least 0 (it's -1)". Solids.js
    and Fixtures.js make the sets (and Characters.js and Enemies.js, for characters, enemies
    and enemy groups).
    
    An entry may extend another of the same set: "extends":"<id>" makes it that entry,
    with its own properties over it. Objects (like a profile's stats) merge a property at
    a time, all the way down; a list of traits ("traits": see Traits.js) follows the
    parent's (so "-id" takes one of its away: Maynard, 12-14); anything else (text,
    numbers, arrays like damage) replaces the parent's. Parents can extend others in turn. It's all worked out once, as the set
    is defined, so lookups cost nothing more; an entry whose parent isn't there, or is
    bad, or that's in a loop (a extends b extends a), is left out with an error. Sets made
    with extendable false (enemy groups) don't do this.
    
    A set can also give each entry a base (baseOf: item kinds, their category's and
    subcategory's: see Items.defineCategories): what it has under all of that, worked out
    entry and all, merged the same way. */
(pkg => {
    'use strict';
    
    const {isObj, check} = pkg,
        
        // over on top of base: objects merged a property at a time, all the way down;
        // lists of traits one after the other (see above)
        merge = (base, over) => {
            const out = {...base};
            for (const [k, v] of Object.entries(over)) {
                out[k] = isObj(v) && isObj(base[k]) ? merge(base[k], v) :
                    k === 'traits' && Array.isArray(v) && Array.isArray(base[k]) ? [...base[k], ...v] : v;
            }
            return out;
        },
        
        /*  data ({id:entry}) with every "extends" worked out (see above): {entries:{id:entry},
            bad:{id:why}}. Entries keep the data's order. */
        resolveExtends = data => {
            const done = new Map(),  // id -> the entry worked out
                bad = new Map(),     // id -> why it can't be
                resolve = (id, chain) => {
                    if (done.has(id) || bad.has(id)) return;
                    const entry = data[id],
                        parent = isObj(entry) ? entry.extends : undefined;
                    let why = '';
                    if (parent === undefined) {
                        done.set(id, entry);
                        return;
                    }
                    if (typeof parent !== 'string' || !Object.hasOwn(data, parent)) {
                        why = 'it extends ' + JSON.stringify(parent) + ', which isn\'t there';
                    } else if (parent === id || chain.includes(parent)) {
                        // Everything in the loop is bad, for the same reason.
                        const loop = [...chain, id].slice([...chain, id].indexOf(parent));
                        for (const l of loop) {
                            bad.set(l, 'it extends in a loop: ' + [...loop, parent].join(' > '));
                        }
                        return;
                    } else {
                        resolve(parent, [...chain, id]);
                        if (bad.has(id)) return; // (in a loop)
                        if (bad.has(parent)) why = 'it extends ' + parent + ', which is bad';
                    }
                    if (why) {
                        bad.set(id, why);
                    } else {
                        const {extends:_parent, ...own} = entry;
                        done.set(id, merge(done.get(parent), own));
                    }
                };
            for (const id of Object.keys(data)) resolve(id, []);
            return {entries:Object.fromEntries(Object.keys(data).filter(id => done.has(id)).map(id => [id, done.get(id)])), bad};
        };
    
    pkg.Subtypes = new JS.Class('Subtypes', {
        /*  kind: what the subtypes are of, for error messages. parse(entry, id, at): the
            subtype's own properties, {...}, or null (saying why in at, a Problems: see
            Check.js). extendable: whether entries may extend others (see above). */
        initialize: function(kind, parse, extendable=true) {
            this.kind = kind;
            this.parse = parse;
            this.extendable = extendable;
            this.byId = new Map();
            this.parentOf = new Map();
            
            // entry (with its "extends" worked out) -> what it has under it, {...} or null
            this.baseOf = null;
        },
        
        /*  Replaces the subtypes with those given, as the data has them: {id:entry},
            with any "extends" worked out. Each is {id, name, description, ...parse(entry,
            id, at)}: one that isn't usable is left out, with an error saying why. */
        define: function(data) {
            this.byId = new Map();
            this.parentOf = new Map();
            if (this.extendable && isObj(data)) {
                for (const [id, entry] of Object.entries(data)) {
                    if (typeof entry?.extends === 'string') this.parentOf.set(id, entry.extends);
                }
                const {entries, bad} = resolveExtends(data);
                for (const [id, why] of bad) console.error('Bad ' + this.kind, id + ':', why);
                data = entries;
            }
            for (let [id, entry] of Object.entries(data ?? {})) {
                const base = this.baseOf && isObj(entry) ? this.baseOf(entry) : null;
                if (base) entry = merge(base, entry);
                const at = check.problems(),
                    own = at.all(entry, [['name', check.string], ['description', check.optString]]) ?
                        this.parse(entry, id, at) : null;
                if (own) {
                    this.byId.set(id, {id, name:entry.name, description:entry.description ?? '', ...own});
                } else {
                    console.error('Bad ' + this.kind, id + (at.ok ? '' : ': ' + at));
                }
            }
        },
        
        /*  The ids of the subtype with id and those it extends, nearest first: [id, its
            parent's, its parent's parent's, ...]. */
        lineage: function(id) {
            const out = [];
            for (let at = id; at !== undefined && !out.includes(at); at = this.parentOf.get(at)) out.push(at);
            return out;
        },
        
        /*  A subtype by id, or undefined. */
        get: function(id) {return this.byId.get(id);},
        
        /*  Every subtype, in the order the data lists them. */
        list: function() {return [...this.byId.values()];}
    });
})(hc);
