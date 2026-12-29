(pkg => {
    'use strict';
    
    const {cfg:{DATA_BASE_DIR}, isObj, ITEM_GOLD, FIXTURE_TYPES} = pkg,
        
        MAPS_DIR = DATA_BASE_DIR + 'gamemap/',
        LAYOUTS_DIR = DATA_BASE_DIR + 'layouts/',
        
        /*  A map file's "tileGenerator", "spawnGenerator" or "enemyAI", {type, ...attrs},
            made usable: {type, attrs}, its attrs cleaned (see MapComponent.cleanAttrs).
            Base is TileGenerator, SpawnGenerator or EnemyAI. Throws if it isn't an object
            whose type is registered with Base. A tile generator's also has its places,
            streams, layout and layouts (see below), with the layouts from their own files
            its places have, layouts ({id:layout}, as parseLayout makes them). */
        componentOf = (Base, config, where, layouts = {}) => {
            if (!isObj(config)) throw new Error(where + ' is missing');
            if (!Base.has(config.type)) {
                throw new Error(where + ' has an unknown type: ' + config.type);
            }
            const {type, places, streams, layout, layouts:own, ...attrs} = config,
                out = {type, attrs:Base.cleanAttrs(type, attrs, where)};
            // (A tile generator's places, streams, layout and the layouts its places put: see
            // TileGenerator.parsePlaces, parseStreams, parseLayout, parseLayouts)
            if (Base === pkg.TileGenerator) {
                out.layouts = Base.types[type].parseLayouts(own, where, layouts);
                out.places = Base.types[type].parsePlaces(places, where, out.layouts);
                out.streams = Base.types[type].parseStreams(streams, where);
                out.layout = Base.types[type].parseLayout(layout, where);
            }
            return out;
        },
        
        // A map file's loot (a list of items: see Fixtures.addLoot), made usable, or null for
        // none, or with a warning (where says whose) if it isn't one.
        lootOf = (v, where) => {
            const list = v === undefined ? null : pkg.Items.parseItemList(v),
                unknown = list ? pkg.Items.unknownIn(list) : [];
            if (v !== undefined && !list) console.warn(where, 'loot should be ' + pkg.Items.parseItemList.says);
            if (unknown.length) console.warn(where, 'loot has things that aren\'t known: ' + unknown.join(', '));
            return unknown.length ? null : list;
        },
        
        /*  The ids of the layouts a map file's places put (see parsePlaces) that it doesn't
            have of its own (its tile generator's layouts): those from their own files. */
        layoutsWanted = data => {
            const tg = isObj(data?.tileGenerator) ? data.tileGenerator : {},
                own = isObj(tg.layouts) ? tg.layouts : {},
                out = new Set();
            for (const spec of Object.values(isObj(tg.places) ? tg.places : {})) {
                const l = spec?.layout,
                    ids = typeof l === 'string' ? [l] : isObj(l) ? Object.keys(l) : [];
                for (const id of ids) if (!Object.hasOwn(own, id)) out.add(id);
            }
            return [...out];
        },
        
        // Loads a JSON5 file. Calls back with the parsed data, or null if it couldn't be
        // loaded or parsed.
        loadJSON5 = (url, callback) => {
            pkg.loadTxt(url, (success, txt) => {
                let data = null;
                if (success) {
                    try {
                        data = JSON5.parse(txt);
                    } catch (err) {
                        console.error('Unable to parse', url, err);
                    }
                }
                callback(data);
            });
        },
        
        /*  Loads the data file at path (from the data directory) and those it includes, in
            turn: its "include", a list of paths. Calls back with all their tables (their
            top-level properties, but "include") in one object, or null if any file couldn't
            be loaded, isn't an object, or has a bad include. A table in more than one file
            is an error: the first is kept (this file's, then its includes' in order). A file
            included twice (a loop, say) is an error too. seen is the paths loaded so far. */
        loadData = (path, callback, seen=new Set()) => {
            seen.add(path);
            loadJSON5(DATA_BASE_DIR + path, data => {
                const {include = [], ...tables} = isObj(data) ? data : {},
                    includes = Array.isArray(include) && include.every(p => typeof p === 'string') ? include : null,
                    found = new Array(includes?.length ?? 0);
                let left = found.length,
                    ok = isObj(data) && !!includes;
                if (data && !ok) {
                    console.error('Data file', path, 'is not an object, or has an include that isn\'t a list of paths');
                }
                const done = () => {
                    let merged = null;
                    if (ok) {
                        merged = tables;
                        for (const more of found) {
                            for (const [table, value] of Object.entries(more)) {
                                if (table in merged) {
                                    console.error('Table', table, 'is in more than one data file (see', path + '): the first is kept');
                                } else {
                                    merged[table] = value;
                                }
                            }
                        }
                    }
                    callback(merged);
                };
                if (!ok || left === 0) {
                    done();
                } else {
                    includes.forEach((p, i) => {
                        const got = more => {
                            found[i] = more ?? {};
                            if (!more) ok = false;
                            if (--left === 0) done();
                        };
                        if (seen.has(p)) {
                            console.error('Data file', p, 'is included more than once (by', path + ')');
                            got(null);
                        } else {
                            loadData(p, got, seen);
                        }
                    });
                }
            });
        };
    
    let index = null; // init.json5 and what it includes, once loaded
    const loaded = new Map(), // map id -> map, once loaded
        loadedLayouts = new Map(); // layout id -> layout, or null if it couldn't be (see loadLayout)
    
    /*  The game's data is data/init.json5 and the files it includes (rules.json5,
        environs.json5, items.json5 and entities.json5, which could include more in turn:
        see loadData),
        their tables merged into one.
        
        The maps. data/init.json5 lists every map with what a list of maps needs (its
        id, name and description, and origin: whether a new game can start in it, which the
        Maps dialog lists), and names the map played when there's no saved game. Each map's
        own file, data/gamemap/<id>.json5, holds what's needed to play it, and is loaded
        only when it's played.
        
        A map's file has (see docs/design/maps.md):
            rules: gameplay values in place of their defaults, {id:value} (see Settings.js);
            tileGenerator: {type, ...attrs}: what makes its tiles: a type registered with
                TileGenerator, and values for that type's attrs (see Generators.js);
            spawnGenerator: {type, ...attrs}: what makes its enemies, likewise;
            enemyAI: {type, ...attrs}: what plays the enemies' turn, likewise (see
                EnemyAI.js);
            goals and penalties, and optionally a seed.
        
        The layouts placed at places (see LayoutKit.js and CavernsLayouts.js: a temple, a
        room with traps and treasure...). data/init.json5 lists every one that has a file
        of its own, data/layouts/<id>.json5 ({id, name, description}), loaded when a map
        whose places put it is (a map's tile generator may have its own, "layouts", which
        win over a file's).
        
        A map, once loaded, is its entry in init.json5 merged with its file:
            {id, name, origin, description, seed, rules:{id:value}, tileGenerator:{type,
            attrs}, spawnGenerator:{type, attrs}, enemyAI:{type, attrs}, objectives:[...]}
        where objectives are its goals and penalties (see goals.fromMap). Rules and attrs
        are only those the file gives, made usable (any that can't be are skipped with a
        warning). A map whose goals or components can't be used isn't loaded. */
    pkg.maps = {
        /*  Calls back with the game's data (init.json5 and what it includes),
            {defaultMap, maps:[...], rules, materials, solids, surfaces, surfaceMixes, fixtures,
            items, species, enemies, enemyGroups, ...}, or null if it couldn't be loaded. It's loaded once,
            and its rules become the defaults; its materials and solids go to pkg.solids, its
            surfaces to pkg.surfaces and its surface mixes to pkg.surfaceMix (see Solids.js), its
            fixtures to pkg.fixtures (see Fixtures.js), its items to pkg.items (see
            Items.js), its species and backgrounds to
            pkg.species and pkg.backgrounds (see Characters.js), its skills to pkg.skills (see
            Skills.js), and its enemies and groups to pkg.enemies and pkg.enemyGroups (see
            Enemies.js). */
        loadIndex: callback => {
            if (index) {
                callback(index);
            } else {
                loadData('init.json5', data => {
                    if (data && Array.isArray(data.maps)) {
                        index = data;
                        
                        // Layouts placed at places (see loadLayout): those listed, each
                        // {id, name, description}
                        if (data.layouts !== undefined && !Array.isArray(data.layouts)) {
                            console.warn('init.json5: layouts should be a list: there are none');
                        }
                        const listed = Array.isArray(data.layouts) ? data.layouts : [];
                        index.layouts = listed.filter((l, i) => {
                            const ok = isObj(l) && typeof l.id === 'string' && /^[a-z0-9_]+$/.test(l.id) &&
                                listed.findIndex(o => o?.id === l.id) === i;
                            if (!ok) {
                                console.warn('init.json5: layouts[' + i + '] should be {id (its own: lower case letters, digits and _), name, description}: left out');
                            }
                            return ok;
                        });
                        
                        // Rules
                        pkg.settings.setDefaultRules(data.rules);
                        
                        // Damage types and their categories (before anything that does or stops damage)
                        pkg.damageTypes.define(data.damageTypes);
                        for (const problem of pkg.Damage.defineCategories(data.damageCategories)) {
                            console.warn('Damage:', problem);
                        }
                        
                        // Environs
                        pkg.solids.define(data.materials, data.solids);
                        pkg.surfaces.define(data.surfaces);
                        pkg.defineShadow(data.shadow);
                        pkg.gases.define(data.gases);
                        pkg.fixtures.define(data.fixtures);
                        for (const f of pkg.fixtures.list()) {
                            if (f.spores && !pkg.gases.get(f.spores.gas)) {
                                console.warn('Fixture', f.id, 'releases gas', f.spores.gas, 'which there is none of');
                            }
                            if (f.emits && !pkg.gases.get(f.emits.gas)) {
                                console.warn('Fixture', f.id, 'gives off gas', f.emits.gas, 'which there is none of');
                            }
                            if (f.destroyInto && !pkg.fixtures.get(f.destroyInto)) {
                                console.warn('Fixture', f.id, 'leaves fixture', f.destroyInto, 'which there is none of');
                            }
                            if (f.decay?.into && !pkg.fixtures.get(f.decay.into)) {
                                console.warn('Fixture', f.id, 'decays into', f.decay.into, 'which there is none of');
                            }
                        }
                        pkg.effects.define(data.effects);
                        // Gods (see Prayer.js: Maynard, 12-20)
                        pkg.gods.define(data.gods);
                        pkg.recipes.define(data.recipes);
                        pkg.crafts.define(data.crafts);
                        
                        // Items (after the materials they're made of; their categories first,
                        // what they give their kinds)
                        for (const problem of pkg.Items.defineCategories(data.itemCategories ?? [])) {
                            console.warn('itemCategories:', problem);
                        }
                        pkg.items.define(data.items);
                        for (const it of pkg.items.list()) {
                            if (it.boils && !pkg.gases.get(it.boils.gas)) {
                                console.warn('Item', it.id, 'boils to gas', it.boils.gas, 'which there is none of');
                            }
                            if (it.sears && !pkg.items.get(it.sears.into)?.loose) {
                                console.warn('Item', it.id, 'cools to', it.sears.into, 'which isn\'t a loose material');
                            }
                            if (it.blows && !pkg.gases.get(it.blows.gas)) {
                                console.warn('Item', it.id, 'blows as gas', it.blows.gas, 'which there is none of');
                            }
                        }
                        for (const g of pkg.gases.list()) {
                            if (g.leaves && !pkg.items.get(g.leaves.kind)?.fluid) {
                                console.warn('Gas', g.id, 'leaves', g.leaves.kind, 'which isn\'t a loose material or a fluid');
                            }
                        }
                        // (What wears: see Durability.js)
                        for (const problem of pkg.durability.define(data)) console.warn('Durability:', problem);
                        // (How well what's worn and wielded is made: see Quality.js)
                        for (const problem of pkg.qualities.define(data.itemQualities)) console.warn('Quality:', problem);
                        // (What leather's the hide of: see Hides.js)
                        for (const problem of pkg.hides.define(data.hides)) console.warn('Hides:', problem);
                        // Liquids (see Liquids.js: after the items, their fluids)
                        for (const problem of pkg.liquids.define(data)) console.warn('Liquids:', problem);
                        for (const f of pkg.fixtures.list()) {
                            for (const fluid of Object.keys(f.discharge?.pours ?? {})) {
                                if (!pkg.items.get(fluid)?.fluid) console.warn('Fixture', f.id, 'pours', fluid, 'which is no fluid');
                            }
                            if (f.holds && !pkg.items.get(f.holds.fluid)?.fluid) {
                                console.warn('Fixture', f.id, 'holds', f.holds.fluid, 'which is no fluid');
                            }
                            for (const id of f.offerings ?? []) {
                                if (!pkg.items.get(id)?.fluid) console.warn('Fixture', f.id, 'takes offerings of', id, 'which is no fluid');
                            }
                        }
                        for (const it of pkg.items.list()) {
                            if (it.dissolves && !pkg.items.get(it.dissolves)) {
                                console.warn('Item', it.id, 'dissolves as', it.dissolves, 'which there is none of');
                            }
                        }
                        // What decays where (see Decayable.js: insideOf): each item category or
                        // kind, fixture type or kind named, there is.
                        const placeKnown = ({sort, id}) => id === null ||
                                (sort === 'item' ? pkg.Items.categories().includes(id) || !!pkg.items.get(id) :
                                    FIXTURE_TYPES.includes(id) || !!pkg.fixtures.get(id)),
                            warnPlaces = (what, k) => {
                                for (const p of [...k.decay?.insideOf ?? [], ...k.decay?.notInsideOf ?? []]) {
                                    if (!placeKnown(p)) {
                                        const place = p.sort + '.' + p.id;
                                        console.warn(what, k.id, 'decays (or not) inside', place, 'which there is none of');
                                    }
                                }
                            };
                        for (const f of pkg.fixtures.list()) warnPlaces('Fixture', f);
                        for (const it of pkg.items.list()) {
                            warnPlaces('Item', it);
                            if (it.decay?.into && !pkg.items.get(it.decay.into)) {
                                console.warn('Item', it.id, 'decays into', it.decay.into, 'which there is none of');
                            }
                            // (What it gives, or cures: see Ailments.js)
                            for (const id of [it.infects?.effect, ...it.cures].filter(Boolean)) {
                                if (!pkg.effects.get(id)) console.warn('Item', it.id, 'gives or cures', id, 'which there is no effect of');
                            }
                            // (Cooked, and burnt: see Cooking.js)
                            if (it.tatters && !pkg.items.get(it.tatters.into)) {
                                console.error('Item ' + it.id + ' is left in tatters as no item', it.tatters.into);
                            }
                            for (const id of it.cooks ? [it.cooks.into, it.cooks.burnt] : []) {
                                if (!pkg.items.get(id)) console.warn('Item', it.id, 'cooks into', id, 'which there is none of');
                            }
                            // (A torch, lit and put out: see Lighting.js)
                            if (it.lights && !pkg.items.get(it.lights.into)?.lit) {
                                console.warn('Item', it.id, 'lights into', it.lights.into, 'which isn\'t something lit');
                            }
                            if (it.lit && !pkg.items.get(it.lit.out)?.lights) {
                                console.warn('Item', it.id, 'goes out into', it.lit.out, 'which isn\'t something to light');
                            }
                            if (it.category && !pkg.Items.categories().includes(it.category)) {
                                console.warn('Item', it.id, 'has category', it.category, 'not in itemCategories');
                            } else if (it.subcategory && pkg.Items.subcategoryCategory(it.subcategory) !== it.category) {
                                console.warn('Item', it.id, 'has subcategory', it.subcategory, 'not one of its category\'s,',
                                    it.category, '(see itemCategories)');
                            }
                        }
                        // (What a recipe takes and makes: see Recipes.js)
                        for (const r of pkg.recipes.list()) {
                            for (const id of r.with) if (!pkg.items.get(id)) console.warn('Recipe', r.id, 'takes', id, 'which there is none of');
                            for (const id of [r.in, r.into, r.spoiled]) {
                                if (!pkg.items.get(id)?.fluid) console.warn('Recipe', r.id, 'takes or makes', id, 'which is no fluid');
                            }
                        }
                        pkg.addMasterworks(); // (see Crafts.js)
                        for (const r of pkg.crafts.list()) {
                            const unknown = [...Object.keys(r.from).filter(id => !pkg.items.get(id)), ...pkg.Items.unknownIn(r.into),
                                ...pkg.Items.unknownIn(r.spoiled)];
                            if (unknown.length) console.warn('Craft', r.id, 'takes or makes', unknown.join(', '), 'which there is none of');
                            if (typeof r.workshop === 'string' && !pkg.fixtures.get(r.workshop)) {
                                console.warn('Craft', r.id, 'takes fixture', r.workshop, 'which there is none of');
                            }
                        }
                        for (const e of pkg.effects.list()) {
                            for (const id of [e.wakesAt, e.rousableAt].filter(Boolean)) {
                                if ((pkg.effects.get(id)?.bloodAlcohol ?? null) === null) {
                                    console.warn('Effect', e.id, 'wakes at', id, 'which is no drink effect');
                                }
                            }
                        }
                        if (!pkg.items.get(ITEM_GOLD)) {
                            console.warn('There is no gold: no item', ITEM_GOLD);
                        }
                        if (!pkg.items.get(pkg.ITEM_BANDAGE)) {
                            console.warn('There are no bandages (for First Aid): no item', pkg.ITEM_BANDAGE);
                        }
                        if (!pkg.items.get(pkg.ITEM_LOCK_PICK)) {
                            console.warn('There are no lock picks (for Lockpicking): no item', pkg.ITEM_LOCK_PICK);
                        }
                        for (const m of pkg.solids.getMaterials()) {
                            for (const {kind} of m.debris) {
                                if (!pkg.items.get(kind)) {
                                    console.warn('Material', m.id, 'leaves debris', kind, 'which there is none of');
                                }
                            }
                        }
                        for (const f of pkg.fixtures.list()) {
                            for (const {kind} of pkg.Items.listEntries(f.breaksInto ?? [])) {
                                if (!pkg.items.get(kind)) {
                                    console.warn('Fixture', f.id, 'breaks into item', kind, 'which there is none of');
                                }
                            }
                            for (const {kind} of pkg.Items.listEntries(f.harvest?.items ?? [])) {
                                if (!pkg.items.get(kind)) {
                                    console.warn('Fixture', f.id, 'is harvested for item', kind, 'which there is none of');
                                }
                            }
                        }
                        // Surface mixes (see Solids.js: after the liquids, their parts), and what
                        // leaves one or is made holding one
                        for (const problem of pkg.defineSurfaceMixes(data)) console.warn('Surfaces:', problem);
                        for (const [what, list, key] of [['Solid', pkg.solids.list(), 'leaves'],
                            ['Fixture', pkg.fixtures.list(), 'leaves'], ['Surface', pkg.surfaces.list(), 'mix']]) {
                            for (const s of list) {
                                if (s[key] && !pkg.surfaceMix(s[key])) {
                                    console.warn(what, s.id, key === 'mix' ? 'holds' : 'leaves', 'surface mix', s[key],
                                        'which there is none of');
                                }
                            }
                        }
                        
                        // Skills (after the items they're used with)
                        pkg.defineSkills(data.skills, data.skillGroups);
                        pkg.warnSkills(Object.keys(data.rules?.untrainedPenalties ?? {}),
                            'The untrainedPenalties rule');
                        for (const r of [...pkg.recipes.list(), ...pkg.crafts.list()]) {
                            for (const id of r.skills ?? [r.skill]) {
                                if (!pkg.skills.get(id)) console.warn(pkg.crafts.get(r.id) === r ? 'Craft' : 'Recipe', r.id, 'takes the skill', id, 'which there is none of');
                            }
                        }
                        for (const s of pkg.skills.list()) {
                            for (const sub of s.subcategories) {
                                if (!pkg.Items.subcategoryCategory(sub)) {
                                    console.warn('Skill', s.id, 'has subcategory', sub, 'which no item category has');
                                }
                            }
                        }
                        if (pkg.durability.brokenWeapon() &&
                            !pkg.Items.subcategoryCategory(pkg.durability.brokenWeapon().subcategory)) {
                            console.warn('A broken weapon has subcategory', pkg.durability.brokenWeapon().subcategory,
                                'which no item category has');
                        }
                        for (const it of pkg.items.list()) {
                            if (pkg.needsSkill(it) && !pkg.subcategorySkill(it.subcategory)) {
                                console.warn('Item', it.id, 'can be equipped, and has subcategory', it.subcategory,
                                    'which no skill has');
                            }
                        }
                        
                        // (What lies about, by the items there are: see Litter.js)
                        pkg.litter.define(data.litter);
                        // Entities (their traits first: see Traits.js)
                        pkg.traits.define(data.traits);
                        for (const tr of pkg.traits.list()) {
                            for (const field of ['resistance', 'armor', 'immunities']) {
                                const bad = pkg.Damage.badKeys(tr[field]);
                                if (bad.length) console.warn('Trait', tr.id, 'has', field, 'for', bad.join(', '), 'which are no damage types');
                            }
                        }
                        pkg.species.define(data.species);
                        // (Their bodies' parts: see Dolls.js)
                        pkg.dolls.define(data.dolls);
                        for (const problem of pkg.Slots.dollProblems()) console.warn(problem);
                        // (An item's parts: innate, each with a slot of it to go in: Maynard, 12-15)
                        for (const k of pkg.items.list()) {
                            for (const {kind} of pkg.Items.listEntries(k.parts ?? [])) {
                                if (!pkg.items.get(kind)?.innate) console.warn('Item', k.id, 'has part', kind, 'which isn\'t innate');
                            }
                        }
                        for (const s of pkg.species.list()) {
                            if (s.doll !== pkg.Slots.NO_DOLL && !pkg.dolls.get(s.doll)) {
                                console.warn('Species', s.id, 'has doll', s.doll, 'which there is none of');
                            }
                        }
                        pkg.backgrounds.define(data.backgrounds);
                        // (Backgrounds are traits too, one set of ids: none giving itself)
                        pkg.checkTraitLoops();
                        pkg.checkTraitLiquids();
                        for (const s of pkg.species.list()) pkg.warnTraits(s.traits, 'Species ' + s.id);
                        for (const t of [...pkg.traits.list(), ...pkg.backgrounds.list()]) {
                            const whose = (t.type === 'background' ? 'Background ' : 'Trait ') + t.id;
                            pkg.warnTraits(t.traits, whose);
                            pkg.warnTraits(pkg.boonTraits(t.boon), whose + '\'s boon');
                            pkg.warnTraits(pkg.traitsRequired(t), whose + '\'s requires');
                        }
                        for (const sp of pkg.species.list()) {
                            for (const {kind} of pkg.Items.listEntries(sp.body ?? [])) {
                                if (!pkg.items.get(kind)) {
                                    console.warn('Species', sp.id, 'has in its body', kind, 'which there is none of');
                                }
                            }
                        }
                        for (const s of pkg.species.list()) {
                            for (const b of s.backgrounds ?? []) {
                                if (!pkg.backgrounds.get(b)) console.warn('Species', s.id, 'allows background', b, 'which there is none of');
                            }
                            pkg.warnSkills([...s.trained, ...s.favored, ...s.attackSkill ? [s.attackSkill] : []], 'Species ' + s.id, s.playable);
                            const {DEFAULT_CORPSE, NO_CORPSE} = pkg.Items,
                                corpse = s.corpse ?? DEFAULT_CORPSE;
                            if (corpse !== NO_CORPSE && !pkg.items.get(corpse)?.inventory) {
                                console.warn('Species', s.id, 'leaves corpse', corpse, 'which there is none of that holds things');
                            }
                            if (s.hide && !pkg.hides.get(s.hide)) console.warn('Species', s.id, 'has hide', s.hide, 'which there is none of');
                            for (const {kind} of pkg.Items.listEntries(s.butchered?.items ?? [])) {
                                if (!pkg.items.get(kind)) {
                                    console.warn('Species', s.id, 'is butchered for item', kind, 'which there is none of');
                                }
                            }
                        }
                        for (const b of pkg.backgrounds.list()) {
                            for (const s of b.species ?? []) {
                                if (!pkg.species.get(s)) console.warn('Background', b.id, 'allows species', s, 'which there is none of');
                            }
                        }
                        pkg.character = (data.character !== undefined && pkg.parseCharacter(data.character, 'The data')) ||
                            pkg.parseCharacter({}, '');
                        pkg.warnBackgrounds(pkg.character.backgrounds, 'The character block');
                        pkg.defineEnemies(data.enemies, data.enemyGroups);
                        // (Who's always by one: see Keepers.js)
                        for (const f of pkg.fixtures.list().filter(k => k.keeper)) {
                            const {species, background, mends, makes, crafts} = f.keeper;
                            if (!pkg.species.get(species)) console.warn('Fixture', f.id, 'is kept by species', species, 'which there is none of');
                            if (!pkg.backgrounds.get(background)) console.warn('Fixture', f.id, 'is kept by background', background, 'which there is none of');
                            for (const s of [...mends, ...crafts]) if (!pkg.skills.get(s)) console.warn('Fixture', f.id, 'has skill', s, 'to mend or make with, which there is none of');
                            for (const id of makes.flatMap(m => [...m.with.filter(k => !pkg.items.get(k)), ...pkg.Items.unknownIn(m.into)])) {
                                console.warn('Fixture', f.id, 'has things made of or into', id, 'which there is none of');
                            }
                        }
                        // (What creature generators spawn: see Fixtures.js, spawner)
                        for (const f of pkg.fixtures.list()) {
                            for (const id of Object.keys(f.spawner?.spawns ?? {})) {
                                if (!pkg.enemyTrees(id)) console.warn('Fixture', f.id, 'spawns', id, 'which is no enemy or group');
                            }
                        }
                        // (What's by damage type, keyed by what there is: see Damage.js)
                        const damageKeys = (what, id, maps, types = []) => {
                            for (const [name, map] of Object.entries(maps)) {
                                for (const k of pkg.Damage.badKeys(map, types.includes(name))) {
                                    console.warn(what, id, 'has', name, 'for', k, 'which is no damage type or category');
                                }
                            }
                        };
                        for (const it of pkg.items.list()) {
                            damageKeys('Item', it.id, {
                                damage:it.equip?.damage, armor:it.equip?.armor, penetration:it.equip?.penetration, resistance:it.equip?.resistance,
                                ammo:it.ammo?.damage, ammoPenetration:it.ammo?.penetration, heals:it.heals, hurts:it.hurts,
                                treat:it.treat?.heal
                            }, ['damage', 'ammo', 'hurts']);
                        }
                        for (const sp of pkg.species.list()) {
                            damageKeys('Species', sp.id, {damage:sp.damage, resistance:sp.resistance, immunities:sp.immunities},
                                ['damage']);
                        }
                        for (const e of pkg.enemies.list()) {
                            damageKeys('Enemy', e.id, {
                                damage:e.damage, armor:e.armor, penetration:e.penetration, resistance:e.resistance,
                                immunities:e.immunities
                            }, ['damage']);
                        }
                        for (const g of pkg.gases.list()) {
                            if (g.gives && !pkg.effects.get(g.gives.effect)) {
                                console.warn('Gas', g.id, 'gives effect', g.gives.effect, 'which there is none of');
                            }
                        }
                        for (const g of pkg.gases.list()) damageKeys('Gas', g.id, {heals:g.heals, hurts:g.hurts}, ['hurts']);
                        for (const e of pkg.effects.list()) damageKeys('Effect', e.id, {hurts:e.hurts}, ['hurts']);
                        for (const f of pkg.fixtures.list()) damageKeys('Fixture', f.id, {damage:f.damage}, ['damage']);
                        for (const it of pkg.items.list()) {
                            for (const e of pkg.Items.CONSUME_EFFECTS) {
                                for (const s of Object.keys(it[e])) {
                                    if (s !== '*' && !pkg.species.get(s) && !pkg.traitById(s)) {
                                        console.warn('Item', it.id, 'has', e, 'for species', s, 'which there is none of (nor a trait)');
                                    }
                                }
                            }
                        }
                        for (const b of pkg.backgrounds.list()) {
                            for (const {kind} of pkg.Items.listEntries(b.items)) {
                                if (!pkg.items.get(kind)) {
                                    console.warn('Background', b.id, 'gives item', kind, 'which there is none of');
                                }
                            }
                            pkg.warnSkills([...b.trained, ...b.favored], 'Background ' + b.id, b.playable);
                        }
                        for (const t of pkg.traits.list()) {
                            pkg.warnSkills([...t.trained, ...t.favored, ...t.attrs.attackSkill ? [t.attrs.attackSkill] : []],
                                'Trait ' + t.id);
                            const corpse = t.attrs.corpse;
                            if (corpse && corpse !== pkg.Items.NO_CORPSE && !pkg.items.get(corpse)?.inventory) {
                                console.warn('Trait', t.id, 'leaves corpse', corpse, 'which there is none of that holds things');
                            }
                            if (pkg.Damage.badKeys(t.attrs.damage ?? null, true).length) {
                                console.warn('Trait', t.id, 'has damage of', pkg.Damage.badKeys(t.attrs.damage, true).join(', '),
                                    'which are no damage types');
                            }
                        }
                        for (const e of pkg.enemies.list()) {
                            for (const {kind} of pkg.Items.listEntries(e.items)) {
                                if (!pkg.items.get(kind)) {
                                    console.warn('Enemy', e.id, 'carries item', kind, 'which there is none of');
                                }
                            }
                            pkg.warnSkills([...e.trained, ...e.favored, ...Object.keys(e.skills)], 'Enemy ' + e.id);
                        }
                    }
                    callback(index);
                });
            }
        },
        
        /*  Calls back with the map, or null if it isn't in init.json5 or its file couldn't
            be loaded. Each map is loaded once. Its linked ({id:map}) are the maps a game in
            it may go to, through teleporters and level bridges to other maps (and altars,
            Maynard, 12-20: see Prayer.js), and through theirs, and so on (itself too, if one comes back), loaded first: a map one goes to that can't be
            loaded is left out, with a warning (its teleporters go nowhere). linked isn't
            enumerable, so it isn't saved or copied with the map. */
        loadMap: (id, callback) => {
            pkg.maps.loadOne(id, gameMap => {
                if (!gameMap) {
                    callback(null);
                    return;
                }
                const linked = {},
                    todo = [gameMap],
                    next = () => {
                        const m = todo.shift();
                        if (!m) {
                            // (Not enumerable, so it isn't saved or copied with the map: maps
                            // link to each other)
                            Object.defineProperty(gameMap, 'linked', {value:linked, configurable:true, writable:true});
                            // (Its goals and theirs after others' on another map: see Goals.js)
                            for (const problem of pkg.goals.checkAfter({...linked, [gameMap.id]:gameMap})) console.warn(problem);
                            callback(gameMap);
                            return;
                        }
                        const ids = [...new Set([...m.teleporters, ...m.bridges].map(t => t.to.map)
                            .concat(m.fixtures.map(f => f.own?.to?.map))
                            .filter(to => to && to !== m.id))];
                        let left = ids.length;
                        if (!left) next();
                        for (const to of ids) {
                            pkg.maps.loadOne(to, other => {
                                if (!other) {
                                    console.warn('Map', m.id, 'has teleporters to map', to,
                                        'which couldn\'t be loaded');
                                } else if (!linked[to]) {
                                    linked[to] = other;
                                    todo.push(other);
                                }
                                if (--left === 0) next();
                            });
                        }
                    };
                next();
            });
        },
        
        /*  Calls back with layout id (placed at places: see CavernsLayouts.js), from its own
            file, data/layouts/<id>.json5 (see LayoutKit.js), made usable (see
            LayoutKit.parseLayout); or null, with a warning, if init.json5 doesn't list it or
            its file couldn't be loaded or used. Each is loaded once. */
        loadLayout: (id, callback) => {
            if (loadedLayouts.has(id)) {
                callback(loadedLayouts.get(id));
                return;
            }
            pkg.maps.loadIndex(idx => {
                if (!idx?.layouts.some(l => l.id === id)) {
                    console.warn('Unknown layout', id, '(it isn\'t in init.json5\'s layouts)');
                    callback(null);
                    return;
                }
                loadJSON5(LAYOUTS_DIR + id + '.json5', data => {
                    const layout = data ? pkg.layoutKit.parseLayout(data, 'Layout ' + id, true) : null;
                    loadedLayouts.set(id, layout);
                    callback(layout);
                });
            });
        },
        
        /*  Calls back with the map, without the maps it's linked to (see loadMap), and with
            the layouts its places put from their own files (see loadLayout). */
        loadOne: (id, callback) => {
            if (loaded.has(id)) {
                callback(loaded.get(id));
                return;
            }
            pkg.maps.loadIndex(idx => {
                const entry = idx?.maps.find(m => m.id === id);
                if (!entry) {
                    console.error('Unknown map', id);
                    callback(null);
                    return;
                }
                loadJSON5(MAPS_DIR + id + '.json5', data => {
                    if (!data) {
                        callback(null);
                        return;
                    }
                    const wanted = layoutsWanted(data),
                        layouts = {}; // id -> layout, those of wanted that could be loaded
                    let left = wanted.length;
                    if (!left) pkg.maps.makeOne(id, entry, data, layouts, callback);
                    for (const lid of wanted) {
                        pkg.maps.loadLayout(lid, layout => {
                            if (layout) layouts[lid] = layout;
                            if (--left === 0) pkg.maps.makeOne(id, entry, data, layouts, callback);
                        });
                    }
                });
            });
        },
        
        /*  Calls back with map id, from its entry in init.json5 and its file's data, the
            layouts its places put from their own files (see loadOne) given: made usable, and
            kept as loaded; or null if it can't be. */
        makeOne: (id, entry, data, layouts, callback) => {
            const where = 'Map ' + id;
            let gameMap = null;
            try {
                gameMap = {
                    ...entry, ...data, id,
                    rules:pkg.settings.cleanRules(data.rules, where),
                    tileGenerator:componentOf(pkg.TileGenerator, data.tileGenerator, where + ' tile generator', layouts),
                    spawnGenerator:componentOf(pkg.SpawnGenerator, data.spawnGenerator, where + ' spawn generator'),
                    enemyAI:componentOf(pkg.EnemyAI, data.enemyAI, where + ' enemy AI'),
                    objectives:pkg.goals.fromMap(data),
                    bridges:pkg.bridges.parse(data.bridges, where),
                    teleporters:pkg.teleporters.parse(data.teleporters, where),
                    fixtures:pkg.parsePlacedFixtures(data.fixtures, where),
                    buffers:pkg.parseBuffers(data.buffers, where),
                    // (Whether enemies are kept out: see GameMap.safe)
                    safe:data.safe === undefined ? false :
                        typeof data.safe === 'boolean' ? data.safe : (console.warn(where, 'safe should be true or false'), false),
                    // (What its chests hold besides: see Fixtures.addLoot)
                    loot:lootOf(data.loot, where),
                    // (What stands somewhere in it, and how many of them, {kind (a fixture kind's
                    // id), count}, or a list of those: see Devourers.placeNests)
                    nests:(data.nests === undefined ? [] : [data.nests].flat()).map(n =>
                        pkg.isObj(n) && pkg.fixtures.get(n.kind) && Number.isInteger(n.count ?? 1) && (n.count ?? 1) > 0 ? {kind:n.kind, count:n.count ?? 1} :
                            (console.warn(where, 'nests should be {kind (a fixture kind\'s id that there is), count (at least 1)}, or a list of those'), null)
                    ).filter(Boolean),
                    // (The veins of ore in its rock: see Veins.js)
                    veins:pkg.parseVeins(data.veins, where),
                    // (What lies about its floor from the start: see Litter.js)
                    litter:pkg.litter.parse(data.litter, where),
                    // (Its gusts of wind: see Gusts.js)
                    gusts:pkg.parseGusts(data.gusts) === undefined ?
                        (console.warn(where, 'gusts should be {every:[least, most] (turns, 2 at the least), cells (1 or more)}'), null) : pkg.parseGusts(data.gusts),
                    // (How light it is: see GameMap.light)
                    light:data.light === undefined ? 1 : Number.isFinite(data.light) && data.light >= 0 && data.light <= 1 ? data.light :
                        (console.warn(where, 'light should be a number from 0 to 1'), 1),
                    // (Its own background block for characters, if it has one: else the data's)
                    character:(data.character !== undefined && pkg.parseCharacter(data.character, where)) || undefined
                };
                loaded.set(id, gameMap);
            } catch (err) {
                console.error('Bad map', id, err.message);
            }
            callback(gameMap);
        }
    };
})(hc);
