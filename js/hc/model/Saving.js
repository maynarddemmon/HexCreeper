/*  Saving a game (a module included in Game): the whole game as plain data, to be
    saved or exported (exportToObj), and back (importFromObj); and the save lockout, against
    save scumming (canSave). Storing it, in localStorage or a file, is Persistence.js's. */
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
                objectives:this.objectives.map(s => ({...s})),
                pieces:[...this.pieces.values()].map(p => ({
                    ...p, inventory:structuredClone(p.inventory), vitals:this.vitalsToData(p)
                })),
                ground:[...this.ground.values()].map(g => structuredClone(g)),
                tiles:[...this.tiles.values()].map(t => ({...t})),
                fixtures:[...this.fixtures.values()].map(f => structuredClone(f)),
                tileGenerator:{type:this.tileGenerator.type, attrs:{...this.tileGenerator.attrs}, state:this.tileGenerator.exportState()},
                spawnGenerator:{type:this.spawnGenerator.type, attrs:{...this.spawnGenerator.attrs}, state:this.spawnGenerator.exportState()},
                enemyAI:{type:this.enemyAI.type, attrs:{...this.enemyAI.attrs}, state:this.enemyAI.exportState()},
                seenCells:[...this.seenCells],
                initiativeTurn:this.initiativeTurn,
                lastSaveTurn:this.lastSaveTurn,
                playerCoreId:this.playerCoreId,
                selectedId:this.selectedId,
                corePath:this.corePath.map(c => [...c]),
                rules:{...this.rules},
                gameMap:this.gameMap
            };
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
                !pkg.isObj(o.rules) ||
                ![o.pieces, o.tiles, o.seenCells, o.corePath].every(isArr) ||
                !o.pieces.every(p => isNum(p?.id) && isNum(p.x) && isNum(p.y) && PIECE_TYPES[p.type] && isNum(p.ap) && isArr(p.effects) && isNum(p.statPoints?.available) && isNum(p.statPoints.spent) && typeof p.species === 'string' &&
                    isArr(p.backgrounds) &&
                    p.backgrounds.every(b => typeof b?.id === 'string' && typeof b.picked === 'boolean') &&
                    (p.name === undefined || typeof p.name === 'string') && (p.description === undefined || typeof p.description === 'string') &&
                    isInventory(p.inventory) && isVitals(p.vitals)) ||
                !isArr(o.ground) || !o.ground.every(g => isNum(g?.x) && isNum(g.y) && isInventory(g.inventory)) ||
                !o.tiles.every(t => isNum(t?.x) && isNum(t.y) && typeof t.kind === 'string') ||
                !isArr(o.fixtures) || !o.fixtures.every(f => isNum(f?.x) && isNum(f.y) && FIXTURE_TYPES.includes(f.type) &&
                    (f.inventory === undefined || isInventory(f.inventory)))
            ) throw new Error('Malformed game data');
            const rules = pkg.settings.resolveRules(o.rules, 'Saved game'),
                objectives = o.gameMap?.objectives ?? [];
            try {
                for (const obj of objectives) {
                    pkg.goals.compile(obj.expression);
                    pkg.goals.compileTemplate(obj.progress ?? '');
                }
            } catch (err) {
                throw new Error('Malformed goal: ' + err.message, {cause:err});
            }
            // The map's components, with what they keep (made before anything here changes).
            let tileGenerator, spawnGenerator, enemyAI;
            try {
                const make = (Base, c) => {
                    const component = Base.make(c?.type, this, c.attrs);
                    component.importState(c.state);
                    return component;
                };
                tileGenerator = make(pkg.TileGenerator, o.tileGenerator);
                spawnGenerator = make(pkg.SpawnGenerator, o.spawnGenerator);
                enemyAI = make(pkg.EnemyAI, o.enemyAI);
            } catch (err) {
                throw new Error('Malformed game data: ' + err.message, {cause:err});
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
            this.objectives = objectives.map((obj, i) => {
                const s = o.objectives?.[i];
                return {value:!!s?.value, locked:!!s?.locked, progress:typeof s?.progress === 'string' ? s.progress : ''};
            });
            this.effects = [];
            this.pendingKills = [];
            this.clearAnimation();
            this.pieces = new Map();
            this.board = new Map();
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
                this.pieces.set(p.id, piece);
                this.board.set(this.key(p.x, p.y), p.id);
            }
            this.nextBand = 1 + Math.max(0, ...[...this.pieces.values()].map(p => p.band ?? 0));
            this.tiles = new Map(o.tiles.map(t => [this.key(t.x, t.y), {...t}]));
            this.ground = new Map(o.ground.filter(g => g.inventory.items.length)
                .map(g => [this.key(g.x, g.y), structuredClone(g)]));
            this.fixtures = new Map(o.fixtures.map(f => [this.key(f.x, f.y), structuredClone(f)]));
            this.tileGenerator = tileGenerator;
            this.spawnGenerator = spawnGenerator;
            this.enemyAI = enemyAI;
            this.seenCells = new Set(o.seenCells);
            this.initiativeTurn = Number.isInteger(o.initiativeTurn) ? o.initiativeTurn : null;
            this.lastSaveTurn = Number.isInteger(o.lastSaveTurn) ? o.lastSaveTurn : null;
            this.playerCoreId = o.playerCoreId;
            this.selectedId = o.selectedId;
            this.rules = rules;
            // (Their vitals' bounds are the rules', so once they're in.)
            for (const p of o.pieces) this.vitalsFromData(this.pieces.get(p.id), p.vitals);
            this.corePath = [];
            for (const [x, y] of o.corePath) this.extendCorePath(x, y);
            this.gameMap = o.gameMap ?? null;
            this._sightKey = null;
            this.rebuildDecay();
        },
        
        // ---- Save lockout ----
        // Against save scumming, a game can be saved (or exported) again only once the
        // saveLockout rule's turns (500; 0 for no wait) have gone by since it last was. A save loaded or imported carries its turn, so it can't be saved
        // again straight away either.
        
        /*  How many more turns till the game can be saved again: 0 if it can now. */
        saveTurnsLeft: function() {
            const lockout = this.rules.saveLockout ?? 0;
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
