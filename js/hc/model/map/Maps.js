(pkg => {
    'use strict';
    
    const {cfg:{DATA_BASE_DIR}, isObj} = pkg,
        
        MAPS_DIR = DATA_BASE_DIR + 'gamemap/',
        LAYOUTS_DIR = DATA_BASE_DIR + 'layouts/',
        QUESTS_DIR = DATA_BASE_DIR + 'quests/',
        PEOPLE_DIR = DATA_BASE_DIR + 'people/',
        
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
    
    /*  Loads the files init.json5 (data) lists under name (a list of ids: lower case
        letters, digits and _), each dir + id + '.json5'. Calls back with {id:its data}, in
        the order listed: one that couldn't be loaded is left out, with a warning. */
    const loadListed = (data, name, dir, callback) => {
        const listed = data[name],
            ids = Array.isArray(listed) ? listed.filter(id => typeof id === 'string' && /^[a-z0-9_]+$/.test(id)) : [],
            files = {};
        if (listed !== undefined && ids.length !== listed?.length) {
            console.warn('init.json5:', name, 'should be a list of ids (lower case letters, digits and _): the rest are left out');
        }
        // (In the order they're listed, whichever is loaded first: who's put on a map
        // first stands where another might have)
        const inOrder = () => Object.fromEntries(ids.filter(id => Object.hasOwn(files, id)).map(id => [id, files[id]]));
        let left = ids.length;
        if (!left) callback(files);
        for (const id of ids) {
            loadJSON5(dir + id + '.json5', file => {
                if (file) {
                    files[id] = file;
                } else {
                    console.warn(dir + id + '.json5 couldn\'t be loaded: left out');
                }
                if (--left === 0) callback(inOrder());
            });
        }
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
            and optionally a seed.
        
        The layouts placed at places (see LayoutKit.js and CavernsLayouts.js: a temple, a
        room with traps and treasure...). data/init.json5 lists every one that has a file
        of its own, data/layouts/<id>.json5 ({id, name, description}), loaded when a map
        whose places put it is (a map's tile generator may have its own, "layouts", which
        win over a file's).
        
        A map, once loaded, is its entry in init.json5 merged with its file:
            {id, name, origin, description, seed, rules:{id:value}, tileGenerator:{type,
            attrs}, spawnGenerator:{type, attrs}, enemyAI:{type, attrs}}.
        Rules and attrs are only those the file gives, made usable (any that can't be are
        skipped with a warning). A map whose components can't be used isn't loaded. */
    pkg.maps = {
        /*  Calls back with the game's data (init.json5 and what it includes),
            {defaultMap, maps:[...], rules, materials, solids, surfaces, surfaceMixes, fixtures,
            items, species, enemies, enemyGroups, ...}, or null if it couldn't be loaded. It's
            loaded once, and its rules become the defaults; its materials and solids go to
            pkg.solids, its surfaces to pkg.surfaces and its surface mixes to pkg.surfaceMix
            (see Solids.js), its fixtures to pkg.fixtures (see Fixtures.js), its items to
            pkg.items (see Items.js), its species and backgrounds to pkg.species and
            pkg.backgrounds (see Characters.js), its skills to pkg.skills (see Skills.js), and
            its enemies and groups to pkg.enemies and pkg.enemyGroups (see Enemies.js). */
        loadIndex: callback => {
            if (index) {
                callback(index);
            } else {
                loadData('init.json5', data => {
                    if (data && Array.isArray(data.maps)) {
                        // Layouts placed at places (see loadLayout): those listed, each
                        // {id, name, description}
                        if (data.layouts !== undefined && !Array.isArray(data.layouts)) {
                            console.warn('init.json5: layouts should be a list: there are none');
                        }
                        const listed = Array.isArray(data.layouts) ? data.layouts : [];
                        data.layouts = listed.filter((l, i) => {
                            const ok = isObj(l) && typeof l.id === 'string' && /^[a-z0-9_]+$/.test(l.id) &&
                                listed.findIndex(o => o?.id === l.id) === i;
                            if (!ok) {
                                console.warn('init.json5: layouts[' + i + '] should be {id (its own: lower case letters, digits and _), name, description}: left out');
                            }
                            return ok;
                        });
                        
                        // What's wrong with what's being defined (problems: a list), said
                        const say = (what, problems) => {
                            for (const problem of problems) console.warn(what + ':', problem);
                        };
                        // Rules
                        pkg.settings.setDefaultRules(data.rules);
                        // Damage types and their categories (before anything that does or stops damage)
                        pkg.damageTypes.define(data.damageTypes);
                        say('Damage', pkg.Damage.defineCategories(data.damageCategories));
                        // Environs
                        pkg.solids.define(data.materials, data.solids);
                        pkg.surfaces.define(data.surfaces);
                        pkg.defineShadow(data.shadow);
                        pkg.defineDay(data.day);
                        pkg.gases.define(data.gases);
                        pkg.fixtures.define(data.fixtures);
                        pkg.effects.define(data.effects);
                        // Gods (see Prayer.js: Maynard, 12-20)
                        pkg.gods.define(data.gods);
                        pkg.recipes.define(data.recipes);
                        pkg.crafts.define(data.crafts);
                        // Items (after the materials they're made of; their categories first, what
                        // they give their kinds): what wears (see Durability.js), how well what's worn
                        // and wielded is made (see Quality.js), what leather's the hide of (see
                        // Hides.js)
                        say('itemCategories', pkg.Items.defineCategories(data.itemCategories ?? []));
                        pkg.items.define(data.items);
                        say('Durability', pkg.durability.define(data));
                        say('Quality', pkg.qualities.define(data.itemQualities));
                        say('Hides', pkg.hides.define(data.hides));
                        // Liquids (see Liquids.js: after the items, their fluids), and surface mixes
                        // (see Solids.js: after the liquids, their parts)
                        say('Liquids', pkg.liquids.define(data));
                        pkg.addMasterworks(); // (see Crafts.js)
                        say('Surfaces', pkg.defineSurfaceMixes(data));
                        // Skills (after the items they're used with)
                        pkg.defineSkills(data.skills, data.skillGroups);
                        // What lies about, by the items there are (see Litter.js)
                        pkg.litter.define(data.litter);
                        // Entities (their traits first: see Traits.js; and their bodies' parts: see
                        // Dolls.js)
                        pkg.traits.define(data.traits);
                        pkg.species.define(data.species);
                        pkg.dolls.define(data.dolls);
                        pkg.backgrounds.define(data.backgrounds);
                        // (Backgrounds are traits too, one set of ids: none giving itself)
                        pkg.checkTraitLoops();
                        pkg.checkTraitLiquids();
                        pkg.character = (data.character !== undefined && pkg.parseCharacter(data.character, 'The data')) ||
                            pkg.parseCharacter({}, '');
                        pkg.defineEnemies(data.enemies, data.enemyGroups);
                        
                        pkg.checkData(data); // (whether all that they name is there: see DataCheck.js)
                        
                        // The quests' graph (see Quests.js) and the people with something to
                        // say (see Talks.js: after it, which their conditions read), each file
                        // listed its own, data/quests/<id>.json5 and data/people/<id>.json5:
                        // all of them, before anything's played
                        loadListed(data, 'quests', QUESTS_DIR, quests => {
                            say('Quests', pkg.quests.define(quests));
                            loadListed(data, 'people', PEOPLE_DIR, people => {
                                say('People', pkg.personae.define(people));
                                index = data;
                                callback(index);
                            });
                        });
                        return;
                    }
                    callback(index);
                });
            }
        },
        
        /*  Calls back with the map, or null if it isn't in init.json5 or its file couldn't
            be loaded. Each map is loaded once. Its linked ({id:map}) are the maps a game in
            it may go to, through teleporters and level bridges to other maps (and altars,
            Maynard, 12-20: see Prayer.js), and through theirs, and so on (itself too, if one
            comes back), loaded first: a map one goes to that can't be loaded is left out, with
            a warning (its teleporters go nowhere). linked isn't enumerable, so it isn't saved
            or copied with the map. */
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
                    bridges:pkg.bridges.parse(data.bridges, where),
                    teleporters:pkg.teleporters.parse(data.teleporters, where),
                    fixtures:pkg.parsePlacedFixtures(data.fixtures, where),
                    buffers:pkg.parseBuffers(data.buffers, where),
                    // (The ground that moves: see Elevators.js)
                    elevators:pkg.parseElevators(data.elevators, where),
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
                    // (Marks on its floor that lead somewhere: see Trails.js)
                    trails:pkg.parseTrails(data.trails, where),
                    // (What lights it, standing about it: see CaveLights.js)
                    lights:pkg.parseLightsOf(data.lights, where),
                    // (Its gusts of wind: see Gusts.js)
                    gusts:pkg.parseGusts(data.gusts) === undefined ?
                        (console.warn(where, 'gusts should be {every:[least, most] (turns, 2 at the least), cells (1 or more)}'), null) : pkg.parseGusts(data.gusts),
                    // (How light it is: see GameMap.light)
                    light:data.light === undefined ? 1 : Number.isFinite(data.light) && data.light >= 0 && data.light <= 1 ? data.light :
                        (console.warn(where, 'light should be a number from 0 to 1'), 1),
                    // (What color, and whether the time of day lights it: see GameMap)
                    tint:data.tint === undefined ? [1, 1, 1] : pkg.tintOf(data.tint) ?? (console.warn(where, 'tint should be "#rrggbb"'), [1, 1, 1]),
                    daylight:data.daylight === undefined ? false :
                        typeof data.daylight === 'boolean' ? data.daylight : (console.warn(where, 'daylight should be true or false'), false),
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
