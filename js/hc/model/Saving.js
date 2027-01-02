/*  Saving a game (a module included in Game): the whole game as plain data, to be
    saved or exported (exportToObj), and back (importFromObj); and the save lockout, against
    save scumming (canSave). Storing it, in the browser or a file, is Persistence.js's.
    The game's own state, its pieces (each with the id of its map), and each map in play
    with its state (see GameMap.js), the current one first, and with what's on its cells
    (see World: each where it is in the world, as the pieces are); the map it began in;
    and the defs of those it may go to (Game.mapDefs). */
(pkg => {
    'use strict';
    
    const {FIXTURE_TYPES, PIECE_TYPES, cellKey, keyCell} = pkg,
        
        isArr = Array.isArray,
        
        /*  Cell keys (see Grid.js: cellKey), kept small: in order, each the difference from
            the one before (mostly 1, for the next cell in a column), and back. */
        packKeys = keys => {
            const sorted = [...keys].sort((a, b) => a - b);
            return sorted.map((k, i) => i ? k - sorted[i - 1] : k);
        },
        unpackKeys = deltas => {
            let k = 0;
            return deltas.map((d, i) => k = i ? k + d : d);
        },
        
        /*  Terrain records (see Terrain.js), kept small: {types ([solid, top, mix, surface,
            hp, still], each once: null for what one hasn't, hp 1 if it has HP, a wall, and
            still 1 if it's still), keys
            (their cells', packed: see packKeys), of (for each, its type's index), hp ([i,
            hp] for each whose HP isn't its solid's whole: see Solids.js), more ([i, {...}]
            for anything else one has)}, and back (made by makeTerrain: see game), or null if
            it's malformed. */
        packTerrain = records => {
            const types = [], index = new Map(), sorted = [...records].map(t => [cellKey(t.x, t.y), t])
                    .sort((a, b) => a[0] - b[0]),
                of = [], hp = [], more = [];
            sorted.forEach(([, t], i) => {
                const {x:_x, y:_y, solid = null, top = null, hp:h, mix = null, surface = null, still, ...rest} = t,
                    type = [solid, top, mix, surface, h === undefined ? 0 : 1, still ? 1 : 0],
                    key = JSON.stringify(type);
                if (!index.has(key)) {
                    index.set(key, types.length);
                    types.push(type);
                }
                of.push(index.get(key));
                if (h !== undefined && h !== (pkg.solids.get(solid)?.hp ?? 1)) hp.push([i, h]);
                if (Object.keys(rest).length) more.push([i, structuredClone(rest)]);
            });
            return {types, keys:packKeys(sorted.map(([k]) => k)), of, hp, more};
        },
        unpackTerrain = (o, game) => {
            const isInt = Number.isInteger,
                isId = v => v === null || (typeof v === 'string' && v !== ''),
                isMix = v => v === null ||
                    (pkg.isObj(v) && Object.values(v).every(ml => Number.isFinite(ml) && ml >= 0)),
                isBit = v => v === 0 || v === 1,
                isType = t => isArr(t) && t.length === 6 && isId(t[0]) && (t[1] === null || isInt(t[1])) &&
                    isMix(t[2]) && isId(t[3]) && isBit(t[4]) && isBit(t[5]);
            if (!pkg.isObj(o) || ![o.types, o.keys, o.of, o.hp, o.more].every(isArr) || o.keys.length !== o.of.length ||
                !o.types.every(isType) || !o.keys.every(isInt) || !o.of.every(i => isInt(i) && o.types[i]) ||
                !o.hp.every(e => isArr(e) && isInt(e[0]) && Number.isFinite(e[1])) ||
                !o.more.every(e => isArr(e) && isInt(e[0]) && pkg.isObj(e[1]))) return null;
            const records = unpackKeys(o.keys).map((k, i) => {
                const [solid, top, mix, surface, walled, still] = o.types[o.of[i]];
                return game.makeTerrain(...keyCell(k), {
                    solid, top, mix:mix ? {...mix} : null, surface, hp:walled ? pkg.solids.get(solid)?.hp ?? 1 : null,
                    still:still === 1 || null
                });
            });
            for (const [i, h] of o.hp) if (records[i]) records[i].hp = h;
            for (const [i, rest] of o.more) if (records[i]) Object.assign(records[i], structuredClone(rest));
            return records;
        };
    
    pkg.Saving = new JS.Module('Saving', {
        // Everything needed to carry on with this game later, as plain data for JSON.
        // Effects aren't kept, and the board and sight are worked out again on import.
        exportToObj: function() {
            return {
                turn:this.turn,
                nextId:this.nextId,
                nextItemId:this.nextItemId,
                seed:this.seed,
                rules:{...this.rules}, // (the game's, every map's: see Game.rules)
                over:this.over,
                kills:this.kills,
                combatRolls:this.combatRolls,
                piecesLost:this.piecesLost,
                followersJoined:this.followersJoined,
                goldFound:this.goldFound,
                quests:this.questsToObj(), // (see Quests.js)
                talks:this.talksToObj(), // (see Talks.js)
                pieces:[...this.pieces.values()].map(p => ({
                    ...p, inventory:structuredClone(p.inventory), body:structuredClone(p.body ?? null),
                    skills:structuredClone(p.skills ?? {}), ...p.traitPoints ? {traitPoints:{...p.traitPoints}} : {}, wounds:structuredClone(p.wounds ?? []),
                    traits:[...p.traits ?? []], traitRolls:structuredClone(p.traitRolls ?? {}),
                    vitals:this.vitalsToData(p)
                })),
                lastSaveTurn:this.lastSaveTurn,
                partyOrder:this.partyOrder,
                playerCoreId:this.playerCoreId,
                selectedId:this.selectedId,
                // Every map in play, the current one first; the map the game began in; and
                // the maps it may yet go to (see Game.mapDefs)
                maps:[this.gameMap, ...[...this.maps.values()].filter(m => m !== this.gameMap)]
                    .map(m => this.mapToObj(m)),
                startMap:this.mapDef?.id ?? null,
                mapDefs:structuredClone(this.mapDefs ?? {})
            };
        },
        
        /*  Map in play m's fixtures as plain data (see mapToObj): {fixtures, laid}. Those its
            tile generator lays at the start and can make again from the seed (see
            TileGenerator.laidFixtures: the town's trees, hundreds of them) are left out while
            they're as they were made, but for whether they're revealed and shown, and laid
            says how to make them again: {seed, gone (packed keys of those that aren't
            there), revealed ({turn: packed keys}, those revealed that turn), shown (packed
            keys)}. With none, every fixture's in fixtures, and laid is null. */
        fixturesToObj: function(m) {
            const seed = m.seed ?? this.seed,
                laid = m.tileGenerator?.laidFixtures(seed) ?? null,
                fixtures = [],
                revealed = {},
                shown = [];
            for (const f of m.own(m.fixtures)) {
                const k = this.key(f.x, f.y), made = laid?.get(k);
                if (made && made.json === JSON.stringify({...f, revealedAt:null, shown:false})) {
                    if (f.revealedAt != null) (revealed[f.revealedAt] ??= []).push(k);
                    if (f.shown) shown.push(k);
                } else {
                    fixtures.push(structuredClone(f));
                }
            }
            return {
                fixtures,
                laid:laid && {
                    seed, gone:packKeys([...laid.keys()].filter(k => !m.fixtures.has(k))),
                    revealed:Object.fromEntries(Object.entries(revealed).map(([turn, ks]) => [turn, packKeys(ks)])),
                    shown:packKeys(shown)
                }
            };
        },
        
        /*  Puts back map m's fixtures its tile generator laid that a save left out, as they
            were made, from laid (see fixturesToObj), into world. */
        laidFromObj: function(laid, m, world) {
            if (!pkg.isObj(laid)) return;
            const keysOf = v => isArr(v) && v.every(Number.isInteger) ? unpackKeys(v) : [],
                made = m.tileGenerator?.laidFixtures(Number.isInteger(laid.seed) ? laid.seed : null);
            if (!made) return;
            const gone = new Set(keysOf(laid.gone)),
                shown = new Set(keysOf(laid.shown)),
                revealedAt = new Map();
            for (const [turn, ks] of Object.entries(pkg.isObj(laid.revealed) ? laid.revealed : {})) {
                if (Number.isInteger(Number(turn))) for (const k of keysOf(ks)) revealedAt.set(k, Number(turn));
            }
            world.fixtures.load([...made].filter(([k, {f}]) => !gone.has(k) && !world.fixtures.has(k) && m.has(f.x, f.y))
                .map(([k, {f}]) => [k, {...structuredClone(f), revealedAt:revealedAt.get(k) ?? null, shown:shown.has(k)}]));
        },
        
        /*  Map in play m (see GameMap.js) as plain data, for exportToObj. */
        mapToObj: function(m) {
            return {
                def:m.def,
                slot:m.slot,
                seed:m.seed,
                ...m.exportComponents(),
                // (Kept small: they're most of what's saved)
                terrain:packTerrain(m.own(m.terrain)),
                ...this.fixturesToObj(m),
                ground:[...m.own(m.ground)].map(g => structuredClone(g)),
                seenCells:packKeys([...m.seenCells].filter(k => m.has(...keyCell(k)))),
                // (What's spilled there still running or drying: see Flow.js)
                settling:packKeys([...this.world.settling].filter(k => m.has(...keyCell(k)))),
                // (Its streams gone quiet, and what they do on paper: see Flow.js)
                quiet:[...this.world.quiet].filter(r => r.slot === m.slot)
                    .map(r => ({cells:packKeys(r.cells), works:packKeys(r.works), net:{...r.net}})),
                // (What your pieces last saw on cells out of sight that have changed since,
                // records, and those that were plain ground: see Terrain.seenTerrainAt)
                ...this.rememberedToObj(m),
                // (And what lay on the ground there: see Items.seenGroundAt)
                rememberedGround:[...this.world.of(this.world.rememberedGround, m)].map(g => structuredClone(g)),
                // (And the fixtures there, {x, y, fixture (null: none)}: see Fixtures.seenFixtureOn)
                rememberedFixtures:[...this.world.rememberedFixtures].filter(([k]) => m.has(...keyCell(k)))
                    .map(([k, f]) => {
                        const [x, y] = keyCell(k);
                        return {x, y, fixture:f && structuredClone(f)};
                    }),
                // (What ran through its cells, for the view: see World.currents)
                currents:this.currentsToObj(m),
                // (The clouds in the air: see Gases.js)
                gases:this.gasesToObj(m),
                // (What's hidden on its cells: see Secrets.js)
                secrets:[...this.world.of(this.world.secrets, m)].map(s => structuredClone(s)),
                // (What's in its buffers now: see Flow.js, Running water)
                buffers:Object.fromEntries([...m.buffers].map(([name, b]) => [name, {...b}])),
                corePath:m.corePath.map(c => [...c]),
                initiativeTurn:m.initiativeTurn,
                ...m.gust ? {gust:{...m.gust}} : {}, // (its wind: see Gusts.js)
                // (Where its elevators are: see Elevators.js; the rest is its file's, and its cells')
                ...m.elevators.size ? {elevators:Object.fromEntries([...m.elevators].map(([id, {to, way, top, rested}]) => [id, {to, way, top, rested}]))} : {},
                // (Whether each switchable teleporter is on: the rest is its file's)
                teleportersOn:Object.fromEntries([...m.teleporters.byId.values()].filter(t => t.switchable)
                    .map(t => [t.id, t.on]))
            };
        },
        
        /*  What's remembered of map m's cells (see World.remembered), for mapToObj:
            {remembered (their records: see packTerrain), rememberedPlain (the keys of
            those that were plain ground)}. */
        rememberedToObj: function(m) {
            const mine = [...this.world.remembered].filter(([k]) => m.has(...keyCell(k)));
            return {
                remembered:packTerrain(mine.filter(([, t]) => t).map(([, t]) => t)),
                rememberedPlain:packKeys(mine.filter(([, t]) => !t).map(([k]) => k))
            };
        },
        
        /*  What ran through map m's cells (see World.currents), for mapToObj: {keys (packed:
            see packKeys), v ([x, y, x, y...], each to a thousandth, in the keys' order)}. */
        currentsToObj: function(m) {
            const mine = [...this.world.currents].filter(([k]) => m.has(...keyCell(k))).sort((a, b) => a[0] - b[0]),
                round = n => Math.round(n * 1000) / 1000;
            return {keys:packKeys(mine.map(([k]) => k)), v:mine.flatMap(([, [x, y]]) => [round(x), round(y)])};
        },
        
        /*  What ran through map m's cells (see currentsToObj), from mapToObj's currents, into
            world: none from a save from before it, or one that makes no sense. */
        currentsFromObj: function(o, m, world) {
            if (!pkg.isObj(o) || !isArr(o.keys) || !o.keys.every(Number.isInteger) || !isArr(o.v) ||
                o.v.length !== 2 * o.keys.length || !o.v.every(Number.isFinite)) return;
            unpackKeys(o.keys).forEach((k, i) => {
                if (m.has(...keyCell(k))) world.currents.set(k, [o.v[2 * i], o.v[2 * i + 1]]);
            });
        },
        
        /*  Map m's quiet streams (see World.quiet) from mapToObj's quiet, into world: those
            that make sense (a save from before them has none). */
        quietFromObj: function(quiet, m, world) {
            const isKeys = v => isArr(v) && v.every(Number.isInteger);
            for (const q of isArr(quiet) ? quiet : []) {
                if (!pkg.isObj(q) || !isKeys(q.cells) || !isKeys(q.works) || !pkg.isObj(q.net) ||
                    !Object.values(q.net).every(Number.isFinite)) continue;
                const r = {slot:m.slot, cells:new Set(unpackKeys(q.cells)), works:unpackKeys(q.works), net:{...q.net}};
                world.quiet.add(r);
                for (const k of [...r.cells, ...r.works]) world.quietAt.set(k, r);
            }
        },
        
        /*  What's remembered of map m's cells (see rememberedToObj), from mapToObj's data o,
            into world: none from a save from before it, or one that makes no sense. */
        rememberedFromObj: function(o, m, world) {
            const records = o.remembered === undefined ? null : unpackTerrain(o.remembered, this);
            for (const t of records ?? []) if (m.has(t.x, t.y)) world.remembered.set(this.key(t.x, t.y), t);
            if (isArr(o.rememberedPlain) && o.rememberedPlain.every(Number.isInteger)) {
                for (const k of unpackKeys(o.rememberedPlain)) if (m.has(...keyCell(k))) world.remembered.set(k, null);
            }
        },
        
        /*  A map in play (see GameMap.js) from mapToObj's data o, in world (see World),
            with the game's rules (its own, in a save from before the game's were saved
            once); with what's on its cells; throws if it's malformed. The board is the
            game's to fill in. */
        mapFromObj: function(o, allDefs = {}, world = new pkg.World(),
            rules = pkg.settings.resolveRules(o?.rules ?? o?.def?.rules, 'Saved game')) {
            const {num:isNum} = pkg.check, // (any number: see Check.js)
                {isInventory} = pkg.Items,
                terrain = unpackTerrain(o?.terrain, this);
            if (!pkg.isObj(o) || !(o.def === null || pkg.isObj(o.def)) || !terrain ||
                ![o.seenCells, o.settling, o.corePath].every(isArr) ||
                ![o.seenCells, o.settling].every(ks => ks.every(Number.isInteger)) || !this.isGasList(o.gases) ||
                !Number.isInteger(o.slot) || o.slot < 0 || world.maps[o.slot] ||
                !isArr(o.ground) || !o.ground.every(g => isNum(g?.x) && isNum(g.y) && isInventory(g.inventory)) ||
                !isArr(o.fixtures) || !o.fixtures.every(f => isNum(f?.x) && isNum(f.y) && FIXTURE_TYPES.includes(f.type) &&
                    (f.inventory === undefined || isInventory(f.inventory)) &&
                    [f.lockDifficulty, f.regrowAt, f.readyAt, f.spentAt, f.burstAt].every(v => v === undefined || Number.isInteger(v)) &&
                    (f.harvested === undefined || typeof f.harvested === 'boolean') &&
                    // (What's been offered on it: see Fixtures.offerAt)
                    (f.offered === undefined || (pkg.isObj(f.offered) &&
                        Object.values(f.offered).every(ml => Number.isFinite(ml) && ml >= 0))))
            ) throw new Error('Malformed game data');
            const m = new pkg.GameMap(o.def, pkg.bridges.incoming(allDefs, o.def?.id ?? null), world, o.slot, rules);
            m.seed = Number.isInteger(o.seed) ? o.seed : null;
            // (Its components, with what they keep)
            try {
                m.makeComponents(this, o);
            } catch (err) {
                throw new Error('Malformed game data: ' + err.message, {cause:err});
            }
            // (Each on a cell of its own: see World)
            const mine = list => list.filter(v => m.has(v.x, v.y));
            world.terrain.load(mine(terrain).map(t => [this.key(t.x, t.y), t]));
            world.fixtures.load(mine(o.fixtures).map(f => [this.key(f.x, f.y), structuredClone(f)]));
            this.laidFromObj(o.laid, m, world);
            world.ground.load(mine(o.ground).filter(g => g.inventory.items.length)
                .map(g => [this.key(g.x, g.y), structuredClone(g)]));
            for (const k of unpackKeys(o.seenCells)) world.seenCells.add(k);
            for (const k of unpackKeys(o.settling)) world.settling.add(k);
            this.quietFromObj(o.quiet, m, world);
            this.rememberedFromObj(o, m, world);
            // (What's hidden: see Secrets.js; none in a save from before it, Maynard, 12-31)
            for (const s of isArr(o.secrets) ? o.secrets : []) {
                if (pkg.secrets.isSecret(s) && m.has(s.x, s.y)) world.secrets.set(this.key(s.x, s.y), structuredClone(s));
            }
            // (What your pieces last saw on the ground out of sight: see Items.seenGroundAt;
            // none from a save from before it)
            for (const g of isArr(o.rememberedGround) ? o.rememberedGround : []) {
                if (isNum(g?.x) && isNum(g.y) && isInventory(g.inventory) && m.has(g.x, g.y)) {
                    world.rememberedGround.set(this.key(g.x, g.y), structuredClone(g));
                }
            }
            // (And the fixtures there: see Fixtures.seenFixtureOn; none from a save from
            // before it, Maynard, 12-20)
            for (const r of isArr(o.rememberedFixtures) ? o.rememberedFixtures : []) {
                const f = r?.fixture;
                if (Number.isInteger(r?.x) && Number.isInteger(r.y) && m.has(r.x, r.y) &&
                    (f === null || (pkg.isObj(f) && FIXTURE_TYPES.includes(f.type) && f.x === r.x && f.y === r.y))) {
                    world.rememberedFixtures.set(this.key(r.x, r.y), f && structuredClone(f));
                }
            }
            this.currentsFromObj(o.currents, m, world);
            this.gasesFromObj(o.gases, m, world);
            m.initiativeTurn = Number.isInteger(o.initiativeTurn) ? o.initiativeTurn : null;
            m.gust = Number.isInteger(o.gust?.at) && (o.gust.from === null || pkg.hex.dirs[o.gust.from]) ? {at:o.gust.at, from:o.gust.from} : null;
            for (const [id, {to, way, top, rested}] of Object.entries(pkg.isObj(o.elevators) ? o.elevators : {})) {
                const e = m.elevators.get(id);
                if (e && e.stops[to] !== undefined && [1, -1].includes(way) && [top, rested].every(Number.isInteger)) Object.assign(e, {to, way, top, rested});
            }
            if (m.elevators.size) {
                for (const t of terrain) {
                    if (t.elevator && m.has(t.x, t.y)) m.elevators.get(t.elevator)?.cells.push([t.x, t.y]);
                    if (t.plate && m.has(t.x, t.y)) m.elevators.get(t.plate)?.plates.push([t.x, t.y]);
                }
            }
            for (const [name, b] of Object.entries(pkg.isObj(o.buffers) ? o.buffers : {})) {
                if (typeof b?.fluid === 'string' && Number.isFinite(b.ml) && b.ml >= 0) m.buffers.set(name, {fluid:b.fluid, ml:b.ml});
            }
            for (const [id, on] of Object.entries(pkg.isObj(o.teleportersOn) ? o.teleportersOn : {})) {
                const t = m.teleporters.byId.get(id);
                if (t?.switchable) t.on = !!on;
            }
            // (Teleporters at places: where the tile generator picked them, as saved)
            m.placeWaiting(this);
            return m;
        },
        
        // Replaces this game with one from exportToObj(). Throws, leaving this game as it
        // was, if the data is malformed.
        importFromObj: function(o) {
            const {num:isNum} = pkg.check, // (any number: see Check.js)
                isArr = Array.isArray;
            const {isInventory} = pkg.Items,
                {isVitals, isWounds} = pkg.Vitals,
                // A piece's skills (see Skills.js): {id:{xp, trained, favored, bought}}
                isSkills = v => pkg.isObj(v) && Object.values(v).every(s => pkg.isObj(s) && pkg.isNatNum(s.xp) &&
                    typeof s.trained === 'boolean' && typeof s.favored === 'boolean' && pkg.isNatNum(s.bought));
            if (!isNum(o?.turn) || !isNum(o.nextId) || !isNum(o.nextItemId) ||
                !isNum(o.kills) || !isNum(o.piecesLost) || !isNum(o.goldFound) ||
                !isArr(o.maps) || !o.maps.length || !isArr(o.pieces) ||
                // (The game's rules; in a save from before they were saved once, the first map
                // listed's, the current one's: the same as the rest's, unless a map's file had
                // its own)
                !(pkg.isObj(o.rules) || pkg.isObj(o.maps[0]?.rules)) ||
                !(o.mapDefs === undefined || pkg.isObj(o.mapDefs)) ||
                !o.pieces.every(p => isNum(p?.id) && isNum(p.x) && isNum(p.y) && PIECE_TYPES[p.type] && isNum(p.ap) && isArr(p.effects) && isNum(p.statPoints?.available) && isNum(p.statPoints.spent) && isNum(p.skillPoints?.available) && isNum(p.skillPoints.spent) && typeof p.species === 'string' &&
                    isArr(p.backgrounds) &&
                    p.backgrounds.every(b => typeof b?.id === 'string' && typeof b.picked === 'boolean') &&
                    (p.name === undefined || typeof p.name === 'string') && (p.description === undefined || typeof p.description === 'string') &&
                    isInventory(p.inventory) && isVitals(p.vitals) && isSkills(p.skills) &&
                    (p.traitPoints === undefined || (isNum(p.traitPoints?.available) && isNum(p.traitPoints.spent))) &&
                    (p.favorBase === undefined || Number.isInteger(p.favorBase)) &&
                    isWounds(p.wounds) && (p.woundSeq === undefined || Number.isInteger(p.woundSeq)) &&
                    (p.xpPaid === undefined ||
                        (pkg.isObj(p.xpPaid) && isNum(p.xpPaid.damage) && isNum(p.xpPaid.defend))))
            ) throw new Error('Malformed game data');
            // The maps in play, in a world of their own (made before anything here changes),
            // the current one first: each piece in one of them (and their bridges as rolled
            // for the game: see Bridges.resolve)
            const allDefs = Object.fromEntries(Object.entries({
                    ...pkg.isObj(o.mapDefs) ? o.mapDefs : {},
                    ...Object.fromEntries(o.maps.filter(m => m?.def?.id).map(m => [m.def.id, m.def]))
                }).map(([id, def]) => [id, pkg.bridges.resolve(def, Number.isInteger(o.seed) ? o.seed : null)])),
                world = new pkg.World(),
                rules = pkg.settings.resolveRules(pkg.isObj(o.rules) ? o.rules : o.maps[0].rules, 'Saved game'),
                maps = o.maps.map(m => this.mapFromObj(m, allDefs, world, rules)),
                byId = new Map(maps.map(m => [m.id, m]));
            if (byId.size !== maps.length || !o.pieces.every(p => world.mapAt(p.x, p.y))) {
                throw new Error('Malformed game data');
            }
            
            this.turn = o.turn;
            this.nextId = o.nextId;
            this.nextItemId = o.nextItemId;
            this.seed = Number.isInteger(o.seed) ? o.seed : null;
            this.over = !!o.over;
            this.kills = o.kills;
            this.combatRolls = Number.isInteger(o.combatRolls) ? o.combatRolls : 0;
            this.combatLog = [];
            this.piecesLost = o.piecesLost;
            this.followersJoined = isNum(o.followersJoined) ? o.followersJoined : 0; // (since 12-26)
            this.goldFound = o.goldFound;
            this.questsFromObj(o.quests); // (none, in a game saved before 12-29: as a new game's)
            this.talksFromObj(o.talks);
            this.effects = [];
            this.pendingKills = [];
            this.pendingXp = new Map();
            this.clearAnimation();
            this.pieces = new Map();
            for (const p of o.pieces) {
                const piece = {
                        ...p, effects:p.effects.map(e => ({...e})), statPoints:{...p.statPoints},
                        skillPoints:{...p.skillPoints}, ...p.traitPoints ? {traitPoints:{...p.traitPoints}} : {},
                        inventory:structuredClone(p.inventory), wounds:p.wounds.map(w => ({...w})),
                        body:structuredClone(p.body ?? {inventory:{items:[]}}),
                        // (Skills there are none of now are dropped)
                        skills:Object.fromEntries(Object.entries(p.skills).filter(([id]) => pkg.skills.get(id))
                            .map(([id, s]) => [id, {...s}]))
                    };
                if (p.xpPaid) piece.xpPaid = {damage:p.xpPaid.damage, defend:p.xpPaid.defend};
                // A named enemy's id, band (see newBand) and parentDeath (see Game.parentDeathOf),
                // if it has them and they're usable
                if (typeof piece.enemyId !== 'string') delete piece.enemyId;
                if (!Number.isInteger(piece.band)) delete piece.band;
                // (What eats metal, and what a creature generator let go: see Devourers.js,
                // LocalizedSpawnGenerator.js)
                if (!isNum(piece.eaten)) delete piece.eaten;
                if (!pkg.isObj(piece.from) || ![piece.from.x, piece.from.y].every(Number.isInteger)) delete piece.from; else piece.from = {...piece.from};
                // (Where one who wanders is walking to: see Wander.js)
                if (Array.isArray(piece.goingTo) && piece.goingTo.length === 2 && piece.goingTo.every(Number.isInteger)) {
                    piece.goingTo = [...piece.goingTo];
                } else {
                    delete piece.goingTo;
                }
                if (!Number.isInteger(piece.leaving)) delete piece.leaving; // (one going home: see Recruits.sendHome)
                if (Array.isArray(piece.heard)) piece.heard = [...piece.heard]; else delete piece.heard; // (see Needs.stirred)
                if (!pkg.ORDERS.includes(piece.order)) delete piece.order; // (see AutoFight.js)
                if (!pkg.PARENT_DEATHS.includes(piece.parentDeath)) delete piece.parentDeath;
                if (typeof piece.ammo !== 'string') delete piece.ammo; // (see Attacks.switchAmmo)
                // (An enemy's missiles: see Attacks.noteMissiles)
                if (Array.isArray(piece.missiles) && piece.missiles.every(k => typeof k === 'string')) {
                    piece.missiles = [...piece.missiles];
                } else {
                    delete piece.missiles;
                }
                piece.mapId = world.mapAt(p.x, p.y).id;
                this.pieces.set(p.id, piece);
                world.board.set(this.key(p.x, p.y), p.id);
            }
            this.nextBand = 1 + Math.max(0, ...[...this.pieces.values()].map(p => p.band ?? 0));
            this.world = world;
            this.gameMap = maps[0];
            this.rules = maps[0].rules;
            this.maps = byId;
            this.mapDepth = 0;
            this.offView = false;
            this.mapDefs = structuredClone(o.mapDefs ?? {});
            this.mapDef = byId.get(o.startMap ?? this.gameMap.id)?.def ?? this.mapDefs[o.startMap] ?? this.gameMap.def;
            this.lastSaveTurn = Number.isInteger(o.lastSaveTurn) ? o.lastSaveTurn : null;
            this.partyOrder = pkg.ORDERS.includes(o.partyOrder) ? o.partyOrder : null;
            this.playerCoreId = o.playerCoreId;
            // (Not one that's not yours any more: a game saved before 12-30 could have one you'd
            // parted with)
            this.selectedId = this.pieces.get(o.selectedId)?.owner === 'player' ? o.selectedId : this.playerCoreId;
            this.joinBridges();
            // (Their vitals' bounds are the rules', so once they're in; and how far off those that
            // lead them are comes into it, through bridges too: see Boons.js)
            this.vitalsFromData(o.pieces.map(p => [this.pieces.get(p.id), p.vitals]));
            // (The golden path, as long as its map's rules keep it: see extendCorePath)
            for (const [i, m] of maps.entries()) {
                m.corePath = o.maps[i].corePath.filter(c => isArr(c) && c.length === 2 && c.every(Number.isInteger))
                    .map(c => [...c]).slice(-(m.rules.corePathLength + 1));
            }
            // (The maps bridged to those with a piece of yours, if they weren't in play: a
            // game saved before stepping through a bridge made them, see Movement.applyMoves)
            this.makeBridged();
            this.rebuildSchedule();
            // (What the data has had added since it was saved is started: see Quests.js; and
            // who it has, there: see Talks.js)
            this.settlePersonae();
            this.settleQuests();
        },
        
        /*  A saved game keeps its maps' files as they were when it began. Of those as they are
            now (defs, {id:def}: see Maps.loadMap), its maps get how they're lit (light, tint,
            daylight: only for looks), and the veins they've been given since, laid in those
            already in play (Maynard, 12-29: the town's). */
        freshenMaps: function(defs) {
            const kept = new Set([this.mapDef, ...Object.values(this.mapDefs ?? {}), ...[...this.maps.values()].map(m => m.def)]);
            for (const def of kept) {
                const now = defs[def?.id];
                if (!now) continue;
                const {light, tint, daylight} = now, m = [...this.maps.values()].find(q => q.def === def), veins = !def.veins && now.veins;
                Object.assign(def, {light, tint, daylight}, veins ? {veins} : {});
                if (!m) continue;
                Object.assign(m, {light, tint, daylight});
                if (veins) {
                    delete m._ore;
                    this.withMap(m, () => this.layVeins(m));
                }
            }
            this.world.changed();
        },
        
        // ---- Save lockout ----
        // Against save scumming, a game can be saved (or exported) again only once the
        // saveLockout rule's turns (250; 0 for no wait) have gone by since it last was. A
        // save loaded or imported carries its turn, so it can't be saved again straight away
        // either.
        
        /*  How many more turns till the game can be saved again: 0 if it can now. */
        saveTurnsLeft: function() {
            const lockout = this.gameMap.rules.saveLockout ?? 0;
            return this.lastSaveTurn == null ? 0 : Math.max(0, this.lastSaveTurn + lockout - this.turn);
        },
        canSave: function() {return !this.over && this.saveTurnsLeft() === 0;},
        
        /*  The game is being saved now (or exported): sets lastSaveTurn, returning what it
            was (to put back if the saving fails). */
        markSaved: function() {
            const was = this.lastSaveTurn;
            this.lastSaveTurn = this.turn;
            return was;
        }
    });
})(hc);
