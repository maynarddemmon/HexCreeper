/*  God mode, for development: tools for the browser's console, as gm, with nothing in the
    game's own UI. Only loaded with ?dev in the page's address (see index.html).
    
    gm.help()                 lists these
    gm.revealMap(id)          map id (the current one if not given) all seen: in the caves,
                              their whole network, made and seen, and every fixture in it
                              revealed; elsewhere, everything within REVEAL_RADIUS of your
                              pieces there (or its start). Puts it in play if it isn't.
    gm.to(id, x, y)           quick travel (Maynard, 12-23): your selected piece (or your
                              core), with everything linked below it, to cell (x, y) of map
                              id (the current one if null), or its start, (0, 0), if not
                              given. The map's own cells, as its file and gm.checkReach have
                              them. Costs nothing; puts the map in play (loading it first) if
                              it isn't. Not where it couldn't stand (a solid, a hole,
                              something in the way, another piece): says why, and nothing
                              moves.
    gm.follower(background, species)  a new piece of yours next to your selected one (or
                              your core), which leads it (Maynard, 12-25: till there are
                              followers to recruit): of that background and species (your
                              core's, if not given), at its level. Returns it.
    gm.dumpObj(kind, id)      logs one of the game's objects (console.dir), and returns it,
                              to look into: "map" (a map in play, by id; the current one if
                              not given), "def" (its definition), "generator" (its tile
                              generator), "spawner" (its spawn generator), "rules" (its
                              rules), "piece" (by id; your core if not given), "bridge"
                              ("map/id", or an id on the current map), "game"
    gm.checkReach(id)         what of map id (the current one if not given) can't be reached
                              on foot from where your pieces are on it (or its start), walls
                              and holes in the way (doors, barricades and climbs aren't): its
                              bridges, teleporters and places, as a table (each at its cell of
                              the map's own), and returned. Makes
                              the cells it needs (see revealMap), without showing them. */
(pkg => {
    'use strict';
    
    const REVEAL_RADIUS = 60,
        
        game = () => pkg.app.game,
        
        // Map id in play (made if it isn't: see Game.mapFor), or the current one; or null,
        // with a warning.
        mapOf = id => {
            const g = game(),
                m = id == null ? g.gameMap : g.mapFor(id);
            if (!m) console.warn('gm: no map', id);
            return m;
        },
        
        // Where to start from on map m: your pieces there, or its cell (0, 0).
        startsOf = m => {
            const g = game(),
                mine = g.allPiecesOf('player').filter(p => p.mapId === m.id).map(p => [p.x, p.y]);
            return mine.length ? mine : [m.mapCells.at(0, 0)];
        },
        
        // Makes map m's cells (in the caves, every block over its whole network; elsewhere
        // as they're read) and returns the keys of those to look at.
        cellsOf = m => {
            const g = game(),
                T = m.tileGenerator,
                [ox, oy] = m.origin,
                keys = new Set();
            if (T.network) {
                let [x0, y0, x1, y1] = [Infinity, Infinity, -Infinity, -Infinity];
                for (const site of T.network.sites.keys()) {
                    for (const k of T.cavern(...site.split(',').map(Number))) {
                        const [x, y] = k.split(',').map(Number);
                        [x0, y0, x1, y1] = [Math.min(x0, x), Math.min(y0, y), Math.max(x1, x), Math.max(y1, y)];
                    }
                }
                // (Past the caverns, for the tunnels and bridges round them)
                const pad = 16,
                    blocks = new Set();
                for (let x = x0 - pad; x <= x1 + pad; x++) {
                    for (let y = y0 - pad; y <= y1 + pad; y++) blocks.add(T.blocks.of(x, y).join());
                }
                g.withMap(m, () => {
                    for (const b of blocks) T.makeBlock(...b.split(',').map(Number));
                });
                for (const b of blocks) {
                    for (const {x, y} of T.blocks.cells(...b.split(',').map(Number))) keys.add(g.key(x + ox, y + oy));
                }
            } else {
                for (const [sx, sy] of startsOf(m)) {
                    for (const {x, y} of pkg.hex.disk(sx, sy, REVEAL_RADIUS)) keys.add(g.key(x, y));
                }
            }
            return keys;
        },
        
        pieceOf = id => {
            const g = game();
            return id == null ? g.getPlayerCore() : g.pieces.get(Number(id)) ?? null;
        },
        
        bridgeOf = id => {
            const g = game();
            if (typeof id === 'string' && id.includes('/')) return g.world.bridges.byId.get(id) ?? null;
            return g.gameMap.bridges.byId.get(id) ?? null;
        },
        
        // Why piece p, going with group, can't stand on cell (x, y) (the world's) of map m,
        // which is made round there, or null if it can.
        noRoom = (p, group, m, x, y) => {
            const g = game();
            return g.withMap(m, () => {
                // (Past the edge of it, there's nothing to make)
                if (g.mapAt(x, y) !== m) return 'it\'s off the map';
                g.arrival = {x, y, piece:p};
                m.tileGenerator.piecesMoved();
                g.arrival = null;
                const there = g.pieceAt(x, y);
                return g.isWall(x, y) ? 'it\'s solid' : g.isHole(x, y) ? 'it\'s a hole' :
                    g.teleporterAt(x, y) ? 'there\'s a teleporter there' :
                    !g.isOpen(x, y) ? 'there\'s something in the way' :
                    there && !group.includes(there) ? 'there\'s a piece there' :
                    !g.roomFor(p, x, y) ? 'the ceiling\'s too low' : null;
            });
        },
        
        // Sends your selected piece to cell (x, y) of map m (its own), as gm.to does, m in
        // play. Returns whether it went.
        travel = (m, x, y) => {
            const g = game(),
                sel = g.getSelected(),
                p = sel?.owner === 'player' ? sel : g.getPlayerCore(),
                where = m.id + ' (' + x + ', ' + y + ')',
                group = p ? g.group(p) : [],
                [wx, wy] = m.mapCells.at(x, y),
                why = !p || g.over ? 'the game\'s over' : noRoom(p, group, m, wx, wy);
            if (why) {
                console.warn('gm: can\'t go to', where + ':', why);
                return false;
            }
            pkg.app.interrupt(); // (whatever it was doing by itself)
            const went = g.doAction(p, true, false, () => g.sendTo(p, group, m, {x:wx, y:wy}, 0, 0));
            pkg.app.gameView.afterTurn();
            if (went) console.log('gm: at', where);
            return went;
        },
        
        // A follower for your selected piece, as gm.follower says; or null.
        follower = (background, species) => {
            const g = game(),
                sel = g.getSelected(), core = g.getPlayerCore(),
                leader = sel?.owner === 'player' ? sel : core,
                kind = species ?? core?.species,
                cell = leader && !g.over ? g.placeCells(leader)[0] : null,
                why = !leader || g.over ? 'the game\'s over' : !cell ? 'there\'s no room next to it' :
                    !pkg.species.get(kind) ? 'there\'s no species ' + kind :
                    background && !pkg.backgrounds.get(background) ? 'there\'s no background ' + background : null;
            if (why) {
                console.warn('gm: no follower:', why);
                return null;
            }
            const p = g.addPiece('core', 'player', cell.x, cell.y, leader.id);
            const ch = {species:kind, backgrounds:background ? [background] : g.backgroundIds(core)},
                ids = g.characterBackgrounds(ch).map(b => b.id);
            g.makeCharacter(p, {...ch, name:pkg.species.get(kind).name + ' ' + g.pieces.size, description:'', stats:g.baselineStats(kind, ids)});
            p.level = leader.level;
            g.levelSkills(p);
            g.updateMaxHp(p);
            g.setHp(p, Infinity);
            g.recomputeRanks();
            g.piecesMoved();
            pkg.app.gameView.afterTurn();
            return p;
        },
        
        kinds = {
            map:id => mapOf(id),
            def:id => mapOf(id)?.def,
            generator:id => mapOf(id)?.tileGenerator,
            spawner:id => mapOf(id)?.spawnGenerator,
            rules:id => mapOf(id)?.rules,
            piece:pieceOf,
            bridge:bridgeOf,
            game:() => game()
        };
    
    pkg.godMode = {
        help: () => {
            console.log([
                'gm.revealMap(id)      map id (the current one if not given) all made and seen',
                'gm.to(id, x, y)       your selected piece goes to cell (x, y) of map id (its start, if not given)',
                'gm.follower(background, species)  a new follower next to your selected piece, linked to it',
                'gm.dumpObj(kind, id)  logs and returns: ' + Object.keys(kinds).join(', '),
                'gm.checkReach(id)     what of map id can\'t be reached on foot from your pieces (or its start)'
            ].join('\n'));
        },
        
        revealMap: id => {
            const g = game(),
                m = mapOf(id);
            if (!m) return;
            const keys = cellsOf(m);
            for (const k of keys) m.seenCells.add(k);
            for (const f of m.fixtures.values()) {
                if (!keys.has(g.key(f.x, f.y)) || g.mapAt(f.x, f.y) !== m) continue;
                f.revealedAt ??= g.turn;
                f.shown = true;
            }
            g._sightKey = null;
            g.world.changed();
            pkg.view?.draw?.();
            console.log('gm: revealed', keys.size, 'cells of', m.id);
        },
        
        to: (id, x = 0, y = 0) => {
            if (![x, y].every(Number.isInteger)) {
                console.warn('gm: x and y must be whole numbers');
                return;
            }
            const g = game(),
                m = id == null ? g.gameMap : g.maps.get(id) ?? (g.allMapDefs()[id] ? g.mapFor(id) : null);
            if (m) {
                travel(m, x, y);
                return;
            }
            // (Not one this game's maps go to, by any way: its file, and those of the maps it
            // goes to, first)
            pkg.maps.loadMap(id, def => {
                if (game() !== g) return;
                if (!def) {
                    console.warn('gm: no map', id);
                    return;
                }
                g.mapDefs = {...def.linked ?? {}, [id]:def, ...g.mapDefs};
                travel(g.mapFor(id), x, y);
            });
        },
        
        follower,
        
        dumpObj: (kind = 'game', id) => {
            const get = kinds[kind];
            if (!get) {
                console.warn('gm: no such kind', kind, '(' + Object.keys(kinds).join(', ') + ')');
                return undefined;
            }
            const obj = get(id);
            if (obj == null) console.warn('gm: no', kind, id ?? '');
            else console.dir(obj);
            return obj;
        },
        
        checkReach: id => {
            const g = game(),
                m = mapOf(id);
            if (!m) return [];
            const keys = cellsOf(m),
                passable = (x, y) => keys.has(g.key(x, y)) && g.mapAt(x, y) === m &&
                    g.withMap(m, () => !g.isWall(x, y) && !g.isHole(x, y)),
                reached = new Set(),
                todo = [];
            for (const [x, y] of startsOf(m)) {
                reached.add(g.key(x, y));
                todo.push([x, y]);
            }
            // (Step by step, in this map, not through its bridges)
            while (todo.length) {
                const [x, y] = todo.pop();
                for (const [dx, dy] of pkg.hex.dirs) {
                    const nx = x + dx, ny = y + dy, k = g.key(nx, ny);
                    if (reached.has(k) || !passable(nx, ny)) continue;
                    reached.add(k);
                    todo.push([nx, ny]);
                }
            }
            const near = cells => cells.some(([x, y]) => reached.has(g.key(x, y))),
                around = (x, y) => pkg.hex.dirs.map(([dx, dy]) => [x + dx, y + dy]),
                rows = [],
                [ox, oy] = m.origin; // (what's at them: the map's own cells, as gm.to has them)
            for (const b of m.bridges.byId.values()) {
                // (Its opening: the cells in front of it, next to its row)
                const front = b.cells.flatMap(c => around(c.x, c.y))
                    .filter(([x, y]) => pkg.bridges.acrossOf(b, x, y) === 1);
                rows.push({
                    what:'bridge', id:b.id, x:b.cells[0].x - ox, y:b.cells[0].y - oy, joined:!!b.twin, reached:near(front)
                });
            }
            for (const t of m.teleporters.byId.values()) {
                if (t.x === null) continue;
                rows.push({what:'teleporter', id:t.id, x:t.x - ox, y:t.y - oy, reached:near([[t.x, t.y], ...around(t.x, t.y)])});
            }
            for (const name of m.tileGenerator.placesFound?.keys() ?? []) {
                const c = m.placeOf(name);
                if (!c || c.from) continue;
                rows.push({what:'place', id:name, x:c.x - ox, y:c.y - oy, reached:near([[c.x, c.y], ...around(c.x, c.y)])});
            }
            console.log('gm:', reached.size, 'cells of', m.id, 'reached on foot,', rows.filter(r => !r.reached).length,
                'not reached');
            console.table(rows);
            return rows;
        }
    };
    
    globalThis.gm = pkg.godMode;
})(hc);
