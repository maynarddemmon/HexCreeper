/*  Saving a game (a module included in Game): the whole game as plain data, to be
    saved or exported (exportToObj), and back (importFromObj); and the save lockout, against
    save scumming (canSave). Storing it, in localStorage or a file, is Persistence.js's.
    The game's own state, its pieces (each with the id of its map), and each map in play
    with its state (see GameMap.js), the current one first, and with what's on its cells
    (see World: each where it is in the world, as the pieces are); the map it began in;
    and the defs of those it may go to (Game.mapDefs). */
(pkg => {
    'use strict';
    
    const {FIXTURE_TYPES, PIECE_TYPES} = pkg;
    
    pkg.Saving = new JS.Module('Saving', {
        // Everything needed to carry on with this game later, as plain data for JSON.
        // Effects aren't kept, and the board and sight are worked out again on import.
        exportToObj: function() {
            return {
                turn:this.turn,
                nextId:this.nextId,
                nextItemId:this.nextItemId,
                seed:this.seed,
                over:this.over,
                outcome:this.outcome,
                lostBy:this.lostBy,
                kills:this.kills,
                combatRolls:this.combatRolls,
                piecesLost:this.piecesLost,
                piecesPlaced:this.piecesPlaced,
                lootOpened:this.lootOpened,
                lootTaken:this.lootTaken,
                pieces:[...this.pieces.values()].map(p => ({
                    ...p, inventory:structuredClone(p.inventory), vitals:this.vitalsToData(p)
                })),
                lastSaveTurn:this.lastSaveTurn,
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
        
        /*  Map in play m (see GameMap.js) as plain data, for exportToObj. */
        mapToObj: function(m) {
            return {
                def:m.def,
                slot:m.slot,
                seed:m.seed,
                rules:{...m.rules},
                ...m.exportComponents(),
                tiles:[...m.own(m.tiles)].map(t => ({...t})),
                fixtures:[...m.own(m.fixtures)].map(f => structuredClone(f)),
                ground:[...m.own(m.ground)].map(g => structuredClone(g)),
                seenCells:[...m.seenCells].filter(k => m.has(...k.split(',').map(Number))),
                objectives:m.objectives.map(s => ({...s})),
                corePath:m.corePath.map(c => [...c]),
                initiativeTurn:m.initiativeTurn,
                // (Whether each switchable teleporter is on: the rest is its file's)
                teleportersOn:Object.fromEntries([...m.teleporters.byId.values()].filter(t => t.switchable)
                    .map(t => [t.id, t.on]))
            };
        },
        
        /*  A map in play (see GameMap.js) from mapToObj's data o, in world (see World),
            with what's on its cells; throws if it's malformed. The board is the game's to
            fill in. */
        mapFromObj: function(o, allDefs = {}, world = new pkg.World()) {
            const isNum = v => Number.isFinite(v),
                isArr = Array.isArray,
                {isInventory} = pkg.Items;
            if (!pkg.isObj(o) || !(o.def === null || pkg.isObj(o.def)) || !pkg.isObj(o.rules) ||
                ![o.tiles, o.seenCells, o.corePath].every(isArr) ||
                !Number.isInteger(o.slot) || o.slot < 0 || world.maps[o.slot] ||
                !isArr(o.ground) || !o.ground.every(g => isNum(g?.x) && isNum(g.y) && isInventory(g.inventory)) ||
                !o.tiles.every(t => isNum(t?.x) && isNum(t.y) && typeof t.kind === 'string') ||
                !isArr(o.fixtures) || !o.fixtures.every(f => isNum(f?.x) && isNum(f.y) && FIXTURE_TYPES.includes(f.type) &&
                    (f.inventory === undefined || isInventory(f.inventory)))
            ) throw new Error('Malformed game data');
            const defs = o.def?.objectives ?? [];
            try {
                for (const obj of defs) {
                    pkg.goals.compile(obj.expression);
                    pkg.goals.compileTemplate(obj.progress ?? '');
                }
            } catch (err) {
                throw new Error('Malformed goal: ' + err.message, {cause:err});
            }
            const m = new pkg.GameMap(o.def, pkg.bridges.incoming(allDefs, o.def?.id ?? null), world, o.slot);
            m.seed = Number.isInteger(o.seed) ? o.seed : null;
            // (Its components, with what they keep)
            try {
                m.makeComponents(this, o);
            } catch (err) {
                throw new Error('Malformed game data: ' + err.message, {cause:err});
            }
            m.rules = pkg.settings.resolveRules(o.rules, 'Saved game');
            // (Each on a cell of its own: see World)
            const mine = list => list.filter(v => m.has(v.x, v.y));
            world.tiles.load(mine(o.tiles).map(t => [this.key(t.x, t.y), {...t}]));
            world.fixtures.load(mine(o.fixtures).map(f => [this.key(f.x, f.y), structuredClone(f)]));
            world.ground.load(mine(o.ground).filter(g => g.inventory.items.length)
                .map(g => [this.key(g.x, g.y), structuredClone(g)]));
            for (const k of o.seenCells) if (typeof k === 'string') world.seenCells.add(k);
            m.objectives = defs.map((obj, i) => {
                const s = o.objectives?.[i];
                return {
                    value:!!s?.value, locked:!!s?.locked, progress:typeof s?.progress === 'string' ? s.progress : '',
                    rewarded:!!s?.rewarded
                };
            });
            m.initiativeTurn = Number.isInteger(o.initiativeTurn) ? o.initiativeTurn : null;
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
            const isNum = v => Number.isFinite(v),
                isArr = Array.isArray;
            const {isInventory} = pkg.Items,
                {isVitals} = pkg.Vitals;
            if (!isNum(o?.turn) || !isNum(o.nextId) || !isNum(o.nextItemId) ||
                !isNum(o.kills) || !isNum(o.piecesLost) || !isNum(o.piecesPlaced) || !isNum(o.lootOpened) || !isNum(o.lootTaken) ||
                !isArr(o.maps) || !o.maps.length || !isArr(o.pieces) ||
                !(o.mapDefs === undefined || pkg.isObj(o.mapDefs)) ||
                !o.pieces.every(p => isNum(p?.id) && isNum(p.x) && isNum(p.y) && PIECE_TYPES[p.type] && isNum(p.ap) && isArr(p.effects) && isNum(p.statPoints?.available) && isNum(p.statPoints.spent) && typeof p.species === 'string' &&
                    isArr(p.backgrounds) &&
                    p.backgrounds.every(b => typeof b?.id === 'string' && typeof b.picked === 'boolean') &&
                    (p.name === undefined || typeof p.name === 'string') && (p.description === undefined || typeof p.description === 'string') &&
                    isInventory(p.inventory) && isVitals(p.vitals))
            ) throw new Error('Malformed game data');
            // The maps in play, in a world of their own (made before anything here changes),
            // the current one first: each piece in one of them
            const allDefs = {
                    ...pkg.isObj(o.mapDefs) ? o.mapDefs : {},
                    ...Object.fromEntries(o.maps.filter(m => m?.def?.id).map(m => [m.def.id, m.def]))
                },
                world = new pkg.World(),
                maps = o.maps.map(m => this.mapFromObj(m, allDefs, world)),
                byId = new Map(maps.map(m => [m.id, m]));
            if (byId.size !== maps.length || !o.pieces.every(p => world.mapAt(p.x, p.y))) {
                throw new Error('Malformed game data');
            }
            
            this.turn = o.turn;
            this.nextId = o.nextId;
            this.nextItemId = o.nextItemId;
            this.seed = Number.isInteger(o.seed) ? o.seed : null;
            this.over = !!o.over;
            this.outcome = this.over ? (o.outcome === 'won' ? 'won' : 'lost') : null;
            this.lostBy = Number.isInteger(o.lostBy) ? o.lostBy : null;
            this.kills = o.kills;
            this.combatRolls = Number.isInteger(o.combatRolls) ? o.combatRolls : 0;
            this.combatLog = [];
            this.piecesLost = o.piecesLost;
            this.piecesPlaced = o.piecesPlaced;
            this.lootOpened = o.lootOpened;
            this.lootTaken = o.lootTaken;
            this.effects = [];
            this.pendingKills = [];
            this.clearAnimation();
            this.pieces = new Map();
            for (const p of o.pieces) {
                const trail = isArr(p.trail) && p.trail.every(c => isArr(c) && c.length === 2 && c.every(Number.isInteger)) ? p.trail : [],
                    piece = {
                        ...p, trail, effects:p.effects.map(e => ({...e})), statPoints:{...p.statPoints},
                        inventory:structuredClone(p.inventory)
                    };
                // A named enemy's id and band (see newBand), if it has them and they're usable
                if (typeof piece.enemyId !== 'string') delete piece.enemyId;
                if (!Number.isInteger(piece.band)) delete piece.band;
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
            this.maps = byId;
            this.mapDepth = 0;
            this.offView = false;
            this.mapDefs = structuredClone(o.mapDefs ?? {});
            this.mapDef = byId.get(o.startMap ?? this.gameMap.id)?.def ?? this.mapDefs[o.startMap] ?? this.gameMap.def;
            this.lastSaveTurn = Number.isInteger(o.lastSaveTurn) ? o.lastSaveTurn : null;
            this.playerCoreId = o.playerCoreId;
            this.selectedId = o.selectedId;
            // (Their vitals' bounds are the rules', so once they're in.)
            for (const p of o.pieces) this.vitalsFromData(this.pieces.get(p.id), p.vitals);
            // (The golden path, as long as its map's rules keep it: see extendCorePath)
            for (const [i, m] of maps.entries()) {
                m.corePath = o.maps[i].corePath.filter(c => isArr(c) && c.length === 2 && c.every(Number.isInteger))
                    .map(c => [...c]).slice(-(m.rules.corePathLength + 1));
            }
            this._sightKey = null;
            this.joinBridges();
            this.rebuildDecay();
        },
        
        // ---- Save lockout ----
        // Against save scumming, a game can be saved (or exported) again only once the
        // saveLockout rule's turns (500; 0 for no wait) have gone by since it last was. A save loaded or imported carries its turn, so it can't be saved
        // again straight away either.
        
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
