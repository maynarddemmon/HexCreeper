import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  Layouts at places (Maynard, 12-12): a layout laid out by hand, as the town is (see
    js/hc/model/map/tile/LayoutKit.js), put at a place in the caverns, apart from its
    cavern (in the rock, a tunnel to its entrance) or within it (see
    js/hc/model/map/tile/CavernsLayouts.js); in a map's own file, or a file of its own
    (data/layouts/<id>.json5, listed in data/init.json5). */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// A shrine: walls round a room, its altar on a dais (half a meter), an entrance in its
// south wall; and a room of chests and a trap, with no walls.
const SHRINE = {
    rows:[
        '# # # # #',
        ' # . A . #',
        '# . . . . #',
        ' # # E # #'
    ],
    legend:{'#':{wall:'stone_wall'}, '.':{}, A:{place:'altar', height:0.5}, E:{entrance:true}}
};
const HOARD = {
    rows:[
        '  . . .',
        ' . c . .',
        '. . t . .',
        ' . . c .',
        '  . . .'
    ],
    legend:{'.':{}, c:{fixture:'chest'}, t:{fixture:'trap'}}
};

// Starts a caverns map, without enemies (but its layouts'), with the tile generator's attrs,
// places, layouts and streams given (as a map's file has them), the fixtures it puts at
// places, and the seed; and gives what fn (run in the page, with the game and its tile
// generator) returns.
const inCaverns = (page, {attrs = {maxSize:1500}, places = {}, layouts = {}, streams, fixtures = [], seed = 7}, fn) =>
    page.evaluate(([attrs, places, layouts, streams, fixtures, seed, fnText]) => {
        const C = hc.CavernsTileGenerator, g = hc.app.game,
            own = C.parseLayouts(layouts, 'Test');
        g.mapDef = {
            ...g.mapDef, fixtures,
            tileGenerator:{type:'caverns', attrs, places:C.parsePlaces(places, 'Test', own), layouts:own,
                streams:streams ? C.parseStreams(streams, 'Test') : []},
            spawnGenerator:{type:'none', attrs:{}}
        };
        g.seed = seed;
        g.reset();
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        return new Function('g', 'T', 'return (' + fnText + ')(g, T);')(g, g.gameMap.tileGenerator);
    }, [attrs, places, layouts, streams ?? null, fixtures, seed, fn.toString()]);

test('a placed layout\'s file is read as a map\'s is, but for what a placed one has: its entrances, turn and mirror', async ({page}) => {
    const r = await page.evaluate(() => {
        const warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        const K = hc.layoutKit,
            good = K.parseLayout({rows:['. E', ' # .'], legend:{'.':{}, E:{entrance:true}, '#':{wall:'stone_wall'}}, turn:2, mirror:true}, 'Test', true),
            odd = K.parseLayout({
                rows:['. S W', ' x .'],
                legend:{'.':{}, S:{start:true, stream:'river'}, W:{wall:'stone_wall', entrance:true}, x:{place:'a/b'}},
                outside:{wall:'stone_wall'}, turn:7, mirror:'yes'
            }, 'Test', true),
            empty = K.parseLayout({rows:['? ?'], legend:{}}, 'Test', true),
            // (A map laid out isn't turned)
            map = K.parseLayout({rows:['.'], legend:{'.':{}}, turn:1}, 'Test');
        console.warn = warn;
        return {good, odd, empty, map, warnings};
    });
    expect(r.good).toEqual({
        rows:['. E', ' # .'],
        legend:{'.':{chance:100}, E:{entrance:true, chance:100}, '#':{wall:'stone_wall', chance:100}},
        heights:null, turn:2, mirror:true
    });
    // (Its entries that don't make sense left out, and its turn and mirror: one cell's left)
    expect(r.odd).toEqual({rows:['. S W', ' x .'], legend:{'.':{chance:100}}, heights:null, turn:null, mirror:null});
    expect(r.empty).toBe(null);
    expect(r.map).toEqual({rows:['.'], legend:{'.':{chance:100}}, outside:null, heights:null});
    expect(r.warnings.sort()).toEqual([
        'Test layout has no cells: left out',
        'Test layout: legend "S": start: isn\'t something a placed layout\'s entry has',
        'Test layout: legend "S": stream: isn\'t something a placed layout\'s entry has',
        'Test layout: legend "W": entrance: should be true or false, on open ground (not with a wall or a hole)',
        'Test layout: legend "x": place: can\'t have a "/" in it',
        'Test layout: mirror: should be true or false: left out',
        'Test layout: outside: left out (at a place, its spaces are its map\'s own cells)',
        'Test layout: rows[0][0]: "?" isn\'t in the legend (no cell of it)',
        'Test layout: rows[0][2]: "?" isn\'t in the legend (no cell of it)',
        'Test layout: rows[0][2]: "S" isn\'t in the legend (no cell of it)',
        'Test layout: rows[0][4]: "W" isn\'t in the legend (no cell of it)',
        'Test layout: rows[1][1]: "x" isn\'t in the legend (no cell of it)',
        'Test layout: turn: left out (a map laid out isn\'t turned)',
        'Test layout: turn: should be a whole number from 0 to 5: left out'
    ]);
});

test('a place may put a layout (or one of several, by weight), within its cavern or apart, turned and mirrored; bad ones are left out', async ({page}) => {
    const r = await page.evaluate(([shrine, hoard]) => {
        const warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        const C = hc.CavernsTileGenerator,
            layouts = C.parseLayouts({shrine, hoard, bad:{rows:'no'}}, 'Test'),
            places = C.parsePlaces({
                a:{cavern:'next', when:'size >= 500', layout:'shrine', depth:[4, 8], tangle:2},
                b:{cavern:'start', layout:{shrine:1, hoard:3}, within:true, turn:3, mirror:false},
                c:{cavern:'next', when:'size >= 900', layout:{shrine:1, hoard:2}},  // (apart: hoard has no entrance)
                d:{cavern:'start', layout:'nowhere'},
                e:{cavern:'start', layout:{shrine:0}},
                f:{cavern:'start', within:true},
                g:{cavern:'start', layout:'shrine', turn:6},
                h:{cavern:'start', layout:'shrine', mirror:1},
                i:{cavern:'start', layout:'hoard'}
            }, 'Test', layouts),
            none = hc.TileGenerator.parseLayouts({shrine}, 'Test');
        console.warn = warn;
        return {layouts:Object.keys(layouts), places, none, warnings};
    }, [SHRINE, HOARD]);
    expect(r.layouts).toEqual(['shrine', 'hoard']);
    expect(r.places).toEqual({
        a:{cavern:'next', when:'size >= 500', surfaces:null, depth:[4, 8], tangle:2, layout:{shrine:1}, within:false, turn:null, mirror:null},
        b:{cavern:'start', when:null, surfaces:null, layout:{shrine:1, hoard:3}, within:true, turn:3, mirror:false},
        c:{cavern:'next', when:'size >= 900', surfaces:null, layout:{shrine:1}, within:false, turn:null, mirror:null}
    });
    expect(r.none).toEqual({});
    expect(r.warnings.sort()).toEqual([
        'Test layout bad should be a layout ({rows, legend}): left out',
        'Test left out its layouts: this generator puts none',
        'Test place c layout hoard left out: apart, it needs an entrance',
        'Test place d layout nowhere left out: there\'s no such layout',
        'Test place d left out: it has no layout it can put',
        'Test place e left out: layout must be a layout\'s id, or {id:weight} (each above 0)',
        'Test place f left out: within must be true or false, with a layout',
        'Test place g left out: turn must be a whole number from 0 to 5, with a layout',
        'Test place h left out: mirror must be true or false, with a layout',
        'Test place i layout hoard left out: apart, it needs an entrance',
        'Test place i left out: it has no layout it can put'
    ]);
});

test('a layout is turned 60° clockwise as drawn, each turn, and mirrored left to right first; its facings too', async ({page}) => {
    const r = await page.evaluate(() => {
        const K = hc.layoutKit,
            // (A row: a cell, its middle, and one to its right; below, south-east of the middle,
            // another)
            layout = K.parseLayout({rows:['a m b', '   c'], legend:{a:{}, m:{}, b:{facing:1}, c:{}}}, 'Test', true),
            cells = (turn, mirror) => K.orient(layout, 10, 20, turn, mirror).map(([x, y, e]) => [x - 10, y - 20, e.facing ?? null]);
        return {
            footprint:K.footprint(layout).map(([x, y]) => [x, y]),
            asDrawn:cells(0, false), once:cells(1, false), twice:cells(2, false), six:cells(6 % 6, false),
            mirrored:cells(0, true), mirroredOnce:cells(1, true),
            dirs:hc.hex.dirs, around:[0, 1, 2, 3, 4, 5].map(t => K.turnCell(1, 0, t, false))
        };
    });
    // (Its middle, (0, 0), the cell nearest the middle of them all: m)
    expect(r.footprint).toEqual([[-1, 0], [0, 0], [1, 0], [0, 1]]);
    expect(r.asDrawn).toEqual([[-1, 0, null], [0, 0, null], [1, 0, 1], [0, 1, null]]);
    // (East goes south-east, then south-west: each of the six ways in turn, clockwise)
    expect(r.around).toEqual([r.dirs[1], r.dirs[2], r.dirs[3], r.dirs[4], r.dirs[5], r.dirs[0]]);
    expect(r.once).toEqual([[0, -1, null], [0, 0, null], [0, 1, 2], [-1, 1, null]]);
    expect(r.twice).toEqual([[1, -1, null], [0, 0, null], [-1, 1, 3], [-1, 0, null]]);
    expect(r.six).toEqual(r.asDrawn);
    // (Mirrored: east and west swap, south-east and south-west; then turned)
    expect(r.mirrored).toEqual([[1, 0, null], [0, 0, null], [-1, 0, 4], [-1, 1, null]]);
    expect(r.mirroredOnce).toEqual([[0, 1, null], [0, 0, null], [0, -1, 5], [-1, 0, null]]);
});

test('a layout apart: in the rock past its cavern, the rock round it but in front of its entrance, a tunnel to it; its places, a fixture at one', async ({page}) => {
    const r = await inCaverns(page, {
        places:{shrine:{cavern:'next', when:'size >= 400', layout:'shrine'}},
        layouts:{shrine:SHRINE},
        fixtures:[{fixture:'font', place:'shrine/altar'}]
    }, (g, T) => {
        const cells = g.gameMap.mapCells, rec = T.placedLayouts.get('shrine'),
            [i, j] = rec.site.split(',').map(Number), cavern = T.cavern(i, j),
            laid = hc.layoutKit.orient(T.layouts.shrine, rec.x, rec.y, rec.turn, rec.mirror),
            has = new Set(laid.map(([x, y]) => x + ',' + y)),
            kind = (x, y) => cells.isWall(x, y) ? cells.terrain(x, y).solid : cells.isHole(x, y) ? 'hole' : 'open',
            entrance = laid.find(([, , e]) => e.entrance),
            altar = T.placeOf('shrine/altar'),
            // (The cells round it: rock, but in front of its entrance)
            round = [...new Set(laid.flatMap(([x, y]) => hc.hex.dirs.map(([dx, dy]) => (x + dx) + ',' + (y + dy))))]
                .filter(k => !has.has(k)).map(k => k.split(',').map(Number)),
            front = round.filter(([x, y]) => hc.hexDist({x, y}, {x:entrance[0], y:entrance[1]}) === 1),
            // (From its cavern's middle, over what isn't a wall or a hole)
            s = T.site(i, j), mid = hc.hex.cellAtWorld(s.wx, s.wy),
            seen = new Set([mid.x + ',' + mid.y]), todo = [[mid.x, mid.y]];
        for (const [x, y] of todo) {
            for (const [dx, dy] of hc.hex.dirs) {
                const k = (x + dx) + ',' + (y + dy);
                if (!seen.has(k) && !cells.isWall(x + dx, y + dy) && !cells.isHole(x + dx, y + dy) && hc.hexDist({x, y}, mid) < 60) {
                    seen.add(k);
                    todo.push([x + dx, y + dy]);
                }
            }
        }
        return {
            inCavern:laid.filter(([x, y]) => cavern.has(x + ',' + y)).length,
            asLaid:laid.every(([x, y, e]) => kind(x, y) === (e.wall ?? 'open')),
            altar:[altar.x, altar.y, laid.find(([, , e]) => e.place === 'altar').slice(0, 2), cells.fixture(altar.x, altar.y)?.subtype,
                cells.terrain(altar.x, altar.y)?.top],
            place:T.placeOf('shrine'),
            rock:round.filter(c => !front.some(f => f.join() === c.join())).every(([x, y]) => kind(x, y) === T.attrs.rockSolid),
            front:front.map(([x, y]) => kind(x, y)),
            reached:seen.has(altar.x + ',' + altar.y)
        };
    });
    expect(r.inCavern).toBe(0);
    expect(r.asLaid).toBe(true);
    // (The altar's cell as laid, the font put there, on its dais, 5 steps up)
    expect(r.altar.slice(3)).toEqual(['font', 5]);
    expect(r.altar.slice(0, 2)).toEqual(r.altar[2]);
    // (Its place: the open cell nearest its middle)
    expect(r.place).toMatchObject({x:expect.any(Number), y:expect.any(Number)});
    expect(r.rock).toBe(true);
    expect(r.front).toEqual(['open', 'open']);
    expect(r.reached).toBe(true);
});

test('a layout within: over its cavern\'s floor, the cells round it plain, its ways in still joined; off the streams', async ({page}) => {
    const rows = [];
    for (const seed of [3, 7, 11]) {
        rows.push(await inCaverns(page, {
            seed, attrs:{maxSize:2000},
            places:{hoard:{cavern:'next', when:'size >= 600', layout:'hoard', within:true}},
            layouts:{hoard:HOARD},
            streams:[{name:'stream', liquid:'water', buffer:100000}]
        }, (g, T) => {
            const cells = g.gameMap.mapCells, rec = T.placedLayouts.get('hoard'),
                cavern = T.cavern(...rec.site.split(',').map(Number)),
                laid = hc.layoutKit.orient(T.layouts.hoard, rec.x, rec.y, rec.turn, rec.mirror),
                has = new Set(laid.map(([x, y]) => x + ',' + y)),
                round = [...new Set(laid.flatMap(([x, y]) => hc.hex.dirs.map(([dx, dy]) => (x + dx) + ',' + (y + dy))))]
                    .filter(k => !has.has(k) && cavern.has(k)).map(k => k.split(',').map(Number)),
                // (From the start, over what isn't a wall or a hole)
                seen = new Set(['0,0']), todo = [[0, 0]];
            for (const [x, y] of todo) {
                for (const [dx, dy] of hc.hex.dirs) {
                    const k = (x + dx) + ',' + (y + dy);
                    if (!seen.has(k) && T.isMade(x + dx, y + dy) && !cells.isWall(x + dx, y + dy) && !cells.isHole(x + dx, y + dy)) {
                        seen.add(k);
                        todo.push([x + dx, y + dy]);
                    }
                }
            }
            return {
                inCavern:laid.every(([x, y]) => cavern.has(x + ',' + y)),
                fixtures:laid.map(([x, y, e]) => (cells.fixture(x, y)?.subtype ?? '') === (e.fixture ?? '')).every(Boolean),
                plain:round.every(([x, y]) => cells.isOpen(x, y) && !cells.fixture(x, y) && !cells.hasGround(x, y) &&
                    !Object.keys(cells.terrain(x, y)?.mix ?? {}).length),
                // (The cavern's cells all joined to the start, as it is to its neighbors)
                joined:[...cavern].every(k => has.has(k) || cells.isWall(...k.split(',').map(Number)) ||
                    cells.isHole(...k.split(',').map(Number)) || seen.has(k)),
                // (Neither it nor what's round it a stream's water: it's put once they're laid)
                dry:![...has, ...round.map(c => c.join())].some(k => T.water.has(k)),
                streams:T.network.wetEdges.size > 0
            };
        }));
    }
    expect(rows).toEqual(Array(3).fill({inCavern:true, fixtures:true, plain:true, joined:true, dry:true, streams:true}));
});

test('a layout is turned as its place says, else as it says itself, else at random', async ({page}) => {
    const turns = [];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
        turns.push(await inCaverns(page, {
            seed,
            places:{
                fixed:{cavern:'next', when:'size >= 200', layout:'shrine', turn:2, mirror:true},
                own:{cavern:'next', when:'size >= 400', layout:'turned'},
                over:{cavern:'next', when:'size >= 600', layout:'turned', turn:1},
                random:{cavern:'next', when:'size >= 800', layout:'shrine'}
            },
            layouts:{shrine:SHRINE, turned:{...SHRINE, turn:4, mirror:false}}
        }, (g, T) => Object.fromEntries(['fixed', 'own', 'over', 'random'].map(name => {
            const p = T.placedLayouts.get(name);
            return [name, p ? [p.turn, p.mirror] : null];
        }))));
    }
    for (const t of turns) expect(t).toMatchObject({fixed:[2, true], own:[4, false], over:[1, false]});
    expect(new Set(turns.map(t => t.random.join())).size).toBeGreaterThan(2);
});

test('a layout\'s cells come out the same whatever order the blocks are made in, and a saved game carries on the same', async ({page}) => {
    // (Without a maxSize, so the blocks are made as your pieces go: the layout at the start's
    // cavern, apart)
    const spec = {
        attrs:{reliefHeight:2},
        places:{shrine:{cavern:'start', layout:'shrine'}},
        layouts:{shrine:SHRINE}
    };
    const made = async (order, save) => {
        await inCaverns(page, spec, () => null);
        return page.evaluate(([order, save]) => {
            const g = hc.app.game, blocks = hc.hex.disk(0, 0, 5),
                T = () => g.gameMap.tileGenerator,
                list = order === 'out' ? blocks : [...blocks].reverse(),
                half = list.length >> 1;
            g.gameMap.terrain.clear();
            g.gameMap.fixtures.clear();
            T().madeBlocks.clear();
            for (const b of list.slice(0, half)) T().makeBlock(b.x, b.y);
            if (save) g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
            for (const b of list.slice(half)) T().makeBlock(b.x, b.y);
            const rec = T().placedLayouts.get('shrine');
            return {
                rec:[rec.x, rec.y, rec.turn, rec.mirror],
                altar:T().placeOf('shrine/altar'),
                cells:[...g.gameMap.terrain.values(), ...g.gameMap.fixtures.values()]
                    .map(t => JSON.stringify([t.x, t.y, t.type, t.subtype, t.solid, t.top, t.mix, t.surface])).sort()
            };
        }, [order, save]);
    };
    const out = await made('out', false), back = await made('in', false), saved = await made('in', true);
    expect(back).toEqual(out);
    expect(saved).toEqual(out);
    // (Laid out: its walls among them)
    expect(out.cells.filter(c => c.includes('"stone_wall"')).length).toBeGreaterThan(10);
});

test('layouts in files of their own, listed in init.json5, loaded with a map whose places put them; a map\'s own win', async ({page}) => {
    const hits = {};
    for (const id of ['shrine', 'vault']) {
        await page.route(`**/data/layouts/${id}.json5`, route => {
            hits[id] = (hits[id] ?? 0) + 1;
            return route.fulfill({status:200, body:JSON.stringify(SHRINE)});
        });
    }
    const map = (places, layouts) => ({
        tileGenerator:{type:'caverns', maxSize:1500, places, ...layouts ? {layouts} : {}},
        spawnGenerator:{type:'none'}, enemyAI:{type:'squad'}
    });
    // (Two maps: one with a shrine of its own, then one that has it from its file)
    await page.route('**/data/gamemap/warrens.json5', route => route.fulfill({status:200, body:JSON.stringify(map({
        a:{cavern:'next', when:'size >= 400', layout:'shrine'},
        b:{cavern:'next', when:'size >= 800', layout:'vault'}
    }, {shrine:{...SHRINE, turn:5}}))}));
    await page.route('**/data/gamemap/hedge_maze.json5', route => route.fulfill({status:200, body:JSON.stringify(map({
        a:{cavern:'next', when:'size >= 400', layout:'shrine'},
        c:{cavern:'start', layout:'unlisted'}
    }))}));
    const r = await page.evaluate(() => {
        const warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        return new Promise(done => hc.maps.loadIndex(idx => {
            idx.layouts.push({id:'shrine', name:'Shrine', description:'A shrine.'}, {id:'vault', name:'Vault', description:'A vault.'});
            hc.maps.loadMap('warrens', own => hc.maps.loadMap('hedge_maze', filed => {
                hc.app.startMap(filed, 3, null);
                const T = hc.app.game.gameMap.tileGenerator;
                console.warn = warn;
                done({
                    own:[Object.keys(own.tileGenerator.layouts).sort(), own.tileGenerator.layouts.shrine.turn],
                    filed:[Object.keys(filed.tileGenerator.layouts), filed.tileGenerator.layouts.shrine.turn, Object.keys(filed.tileGenerator.places)],
                    placed:!!T.placedLayouts.get('a') && !!T.placeOf('a/altar'),
                    warnings
                });
            }));
        }));
    });
    expect(r.own).toEqual([['shrine', 'vault'], 5]);
    expect(r.filed).toEqual([['shrine'], null, ['a']]);
    expect(r.placed).toBe(true);
    // (The map's own shrine wasn't loaded from its file: the second map's was)
    expect(hits).toEqual({shrine:1, vault:1});
    expect(r.warnings).toEqual([
        'Unknown layout unlisted (it isn\'t in init.json5\'s layouts)',
        'Map hedge_maze tile generator place c layout unlisted left out: there\'s no such layout',
        'Map hedge_maze tile generator place c left out: it has no layout it can put'
    ]);
});

test('a placed layout\'s entry may give its fixture\'s contents and lock, and an enemy there, with its leash', async ({page}) => {
    const r = await page.evaluate(() => {
        const warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        const K = hc.layoutKit,
            good = K.parseLayout({rows:['c g G'], legend:{
                c:{fixture:'chest', contents:['dagger', {kind:'gold_coin', count:[10, 20]}], locked:true},
                g:{enemy:'goblin'},
                G:{enemy:{goblin:2, goblin_pair:1}, enemyChance:50, wander:3, aggro:[4, 6]}
            }}, 'Test', true),
            bad = K.parseLayout({rows:['. a b d e f h i j'], legend:{
                '.':{},
                a:{fixture:'chest', contents:'gold'},
                b:{fixture:'chest', contents:['no_such_thing']},
                d:{fixture:'trap', contents:['dagger']},
                e:{fixture:'trap', locked:true},
                f:{enemy:'no_such_enemy'},
                h:{wall:'stone_wall', enemy:'goblin'},
                i:{enemy:'goblin', enemyChance:120, wander:-1},
                j:{aggro:4}
            }}, 'Test', true);
        console.warn = warn;
        return {good:good.legend, bad:Object.keys(bad.legend), warnings};
    });
    expect(r.good).toEqual({
        c:{fixture:'chest', locked:true, chance:100, contents:[
            {kind:'dagger', count:[1, 1], contents:[]}, {kind:'gold_coin', count:[10, 20], contents:[]}
        ]},
        g:{enemy:{goblin:1}, chance:100, enemyChance:100, wander:[0, 2], aggro:[8, 12]},
        G:{enemy:{goblin:2, goblin_pair:1}, chance:100, enemyChance:50, wander:[3, 3], aggro:[4, 6]}
    });
    expect(r.bad).toEqual(['.']);
    expect(r.warnings.filter(w => !w.includes('isn\'t in the legend')).sort()).toEqual([
        'Test layout: legend "a": contents: should be a list of item ids, or {kind, count, contents, chance, durability, quality, enemy}, ' +
            'or {pick:[[a formula of stats, or "*", one of those], ...]}, or {oneOf:[any of those, ...], chance}',
        'Test layout: legend "b": contents: has things that aren\'t known: no_such_thing',
        'Test layout: legend "d": contents: needs a fixture that holds things (a chest)',
        'Test layout: legend "e": locked: should be true or false, with a fixture that has a lock',
        'Test layout: legend "f": enemy: has ones that aren\'t known: no_such_enemy',
        'Test layout: legend "h": enemy: can\'t be with a wall or a hole',
        'Test layout: legend "i": enemyChance: should be a number from 0 to 100, with an enemy',
        'Test layout: legend "i": wander: should be a whole number of cells, or [min, max], with an enemy',
        'Test layout: legend "j": aggro: should be a whole number of cells, or [min, max], with an enemy'
    ]);
});

// A treasure room: a chest of its own loot, locked, another with its kind's, never locked,
// two goblins leashed close, and a place an enemy never is (its chance 0).
const TREASURY = {
    rows:[
        '  . . .',
        ' . c . g',
        '. . k . .',
        ' g . . n',
        '  . . .'
    ],
    legend:{
        '.':{},
        c:{fixture:'chest', contents:[{kind:'gold_coin', count:25}, 'dagger'], locked:true},
        k:{fixture:'chest', locked:false},
        g:{enemy:'goblin', wander:1, aggro:[5, 5]},
        n:{enemy:'goblin', enemyChance:0}
    }
};

test('a layout\'s chest holds the loot it gives, locked or not as it says, whatever its kind\'s', async ({page}) => {
    const r = await inCaverns(page, {
        places:{hoard:{cavern:'next', when:'size >= 500', layout:'treasury', within:true}},
        layouts:{treasury:TREASURY}, seed:4
    }, (g, T) => {
        const cells = g.gameMap.mapCells,
            lock = hc.fixtures.get('chest').lock.difficulty;
        return T.layoutCells.get('hoard').filter(([, , e]) => e.fixture === 'chest').map(([x, y, e]) => {
            const f = cells.fixture(x, y);
            return {
                own:!!e.contents, locked:f.state.locked,
                difficulty:f.lockDifficulty === undefined ? null : f.lockDifficulty >= lock.min && f.lockDifficulty <= lock.max,
                items:f.inventory.items.map(it => it.kind + ' ' + it.count)
            };
        });
    });
    expect(r.find(c => c.own)).toEqual({own:true, locked:true, difficulty:true, items:['gold_coin 25', 'dagger 1']});
    // (Its kind's contents, rolled)
    expect(r.find(c => !c.own)).toMatchObject({own:false, locked:false, difficulty:null});
});

test('a layout\'s enemies spawn the first time your pieces see into it, leashed to their cells, and only then', async ({page}) => {
    const r = await inCaverns(page, {
        places:{hoard:{cavern:'next', when:'size >= 500', layout:'treasury', within:true}},
        layouts:{treasury:TREASURY}, seed:4
    }, (g, T) => {
        const cells = g.gameMap.mapCells, core = g.getPlayerCore(),
            leashed = () => g.piecesOf('enemy').filter(p => p.leash).map(p => ({id:p.enemyId, leash:p.leash})),
            homes = T.layoutCells.get('hoard').filter(([, , e]) => e.enemy && e.enemyChance).map(([x, y]) => cells.at(x, y)),
            before = leashed().length,
            // (The core to its place's cell, next to it: it sees in)
            place = T.placeOf('hoard'),
            [nx, ny] = hc.hex.dirs.map(([dx, dy]) => [place.x + dx, place.y + dy])
                .find(([x, y]) => cells.isOpen(x, y) && !cells.pieceAt(x, y));
        g.gameMap.board.delete(g.key(core.x, core.y));
        [core.x, core.y] = cells.at(nx, ny);
        g.placed(core);
        g.piecesMoved();
        const after = leashed();
        // (Saved, and moved again: none again)
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        g.piecesMoved();
        return {before, after, homes, again:leashed().length, woken:[...g.gameMap.tileGenerator.woken]};
    });
    expect(r.before).toBe(0);
    expect(r.after.map(p => p.id)).toEqual(['goblin', 'goblin']);
    expect(r.after.map(p => [p.leash.x, p.leash.y]).sort()).toEqual(r.homes.sort());
    for (const p of r.after) expect(p.leash).toMatchObject({wander:1, aggro:5, guard:false});
    expect(r.again).toBe(2);
    expect(r.woken).toEqual(['hoard']);
});

// The Caverns' temple and treasure room (Maynard, 12-12): data/layouts.
test('the Caverns\' temple and treasure room are layouts of their own, listed in init.json5, read without a warning', async ({page}) => {
    const r = await page.evaluate(() => {
        const warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        return new Promise(done => hc.maps.loadIndex(idx => hc.maps.loadMap('caverns_1', m => {
            console.warn = warn;
            done({
                listed:idx.layouts.map(l => l.id),
                layouts:Object.keys(m.tileGenerator.layouts).sort(),
                places:Object.entries(m.tileGenerator.places).filter(([, p]) => p.layout).map(([n, p]) => [n, Object.keys(p.layout), p.within]),
                warnings
            });
        })));
    });
    expect(r).toEqual({
        listed:['temple', 'temple_court', 'temple_steps', 'temple_great', 'treasure_room'], layouts:['temple', 'treasure_room'],
        places:[['temple', ['temple'], false], ['treasure_room', ['treasure_room'], true]],
        warnings:[]
    });
});

test('in the Caverns: the temple out in the rock, its altar on a dais, its treasure locked; a treasure room on a cavern\'s floor; both reached', async ({page}) => {
    const rows = [];
    for (const seed of [1, 2, 3]) {
        rows.push(await page.evaluate(seed => new Promise(done => hc.maps.loadMap('caverns_1', m => {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game, T = g.gameMap.tileGenerator, cells = g.gameMap.mapCells,
                MAGIC = ['ring_of_fire', 'ring_of_ice', 'necklace_of_acid_resistance'],
                temple = T.placedLayouts.get('temple'), room = T.placedLayouts.get('treasure_room'),
                site = p => T.cavern(...p.site.split(',').map(Number)),
                altar = T.placeOf('temple/altar'),
                chests = name => T.layoutCells.get(name).filter(([, , e]) => e.fixture === 'chest').map(([x, y]) => cells.fixture(x, y)),
                // (From the start, over what isn't a wall or a hole)
                seen = new Set(['0,0']), todo = [[0, 0]];
            for (const [x, y] of todo) {
                for (const [dx, dy] of hc.hex.dirs) {
                    const k = (x + dx) + ',' + (y + dy);
                    if (!seen.has(k) && T.isMade(x + dx, y + dy) && !cells.isWall(x + dx, y + dy) && !cells.isHole(x + dx, y + dy)) {
                        seen.add(k);
                        todo.push([x + dx, y + dy]);
                    }
                }
            }
            const reached = ({x, y}) => hc.hex.dirs.some(([dx, dy]) => seen.has((x + dx) + ',' + (y + dy)));
            done({
                apart:T.layoutCells.get('temple').every(([x, y]) => !site(temple).has(x + ',' + y)),
                altar:[cells.fixture(altar.x, altar.y)?.subtype, cells.terrain(altar.x, altar.y)?.top, reached(altar)],
                treasure:chests('temple').map(f => [f.state.locked, f.inventory.items.some(it => it.kind === 'gold_coin')]).sort(),
                within:!!room && T.layoutCells.get('treasure_room').some(([x, y]) => site(room).has(x + ',' + y)),
                roomChests:chests('treasure_room').map(f => reached(f) || reached(cells.where(f))).every(Boolean),
                // (One magic thing in its locked one, none in the other: Maynard, 12-23)
                magic:chests('treasure_room').map(f => [f.state.locked, f.inventory.items.filter(it => MAGIC.includes(it.kind)).length]).sort()
            });
        })), seed));
    }
    expect(rows).toEqual(Array(3).fill({
        apart:true, altar:['altar', 3, true], treasure:[[false, true], [true, true]], within:true, roomChests:true,
        magic:[[false, 0], [true, 1]]
    }));
});

test('in the Caverns, the layouts are put once its streams are laid: the streams go as they would without them, at the same levels', async ({page}) => {
    // (Its relief as the map has it: so the sites' levels differ. Seeds with the temple and the
    // treasure room each in a cavern of its own, with no other place, that a stream runs
    // through, as it does without them.)
    const {reliefHeight, reliefRoughness} = readData('gamemap/caverns_1.json5', {real:true}).tileGenerator,
        rows = await page.evaluate(([reliefHeight, reliefRoughness]) => new Promise(done => hc.maps.loadMap('caverns_1', m => {
            const out = [];
            for (const seed of [9, 18]) {
                // (Its layouts' sites: those it puts them in, or sites)
                const make = (layouts, sites) => {
                    const tile = {...m.tileGenerator, reliefHeight, reliefRoughness,
                        places:Object.fromEntries(Object.entries(m.tileGenerator.places).filter(([, p]) => layouts || !p.layout))};
                    hc.app.startMap({...m, tileGenerator:tile}, seed, null);
                    const T = hc.app.game.gameMap.tileGenerator,
                        wet = new Set([...T.network.wetEdges].flatMap(tk => tk.split('|'))),
                        at = sites ?? ['temple', 'treasure_room'].map(name => T.placedLayouts.get(name)?.site ?? null);
                    return {sites:at, wet:at.map(site => wet.has(site)), water:JSON.stringify([...T.water].map(([k, w]) => k + ':' + w.top).sort()),
                        levels:at.map(site => site && T.levelOf(...site.split(',').map(Number)))};
                };
                const laid = make(true), without = make(false, laid.sites);
                out.push([laid.sites.every(Boolean), without.wet, laid.water === without.water && laid.water !== '[]',
                    laid.levels.map((v, i) => v === without.levels[i] && v !== 0)]);
            }
            done(out);
        })), [reliefHeight, reliefRoughness]);
    expect(rows).toEqual(Array(2).fill([true, [true, true], true, [true, true]]));
});

test('a goal in the Caverns: find the altar in the temple (25 xp), met once you\'ve seen it', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_1', m => {
        hc.app.startMap(m, 1, null);
        const g = hc.app.game, map = g.gameMap, T = map.tileGenerator, cells = map.mapCells, core = g.getPlayerCore(),
            i = map.def.objectives.findIndex(o => o.name === 'Find the altar in the temple'),
            o = map.def.objectives[i], state = () => ({...map.objectives[i]});
        g.evaluateObjectives();
        const before = state(),
            // (The core onto the dais, beside the altar: it sees it)
            altar = T.placeOf('temple/altar'),
            [nx, ny] = hc.hex.dirs.map(([dx, dy]) => [altar.x + dx, altar.y + dy]).find(([x, y]) => cells.isOpen(x, y) && !cells.pieceAt(x, y));
        // (Blood on the altar is hidden till then: Maynard, 12-12)
        const blood = () => map.objectives[map.def.objectives.findIndex(q => q.id === 'blood_on_altar')].shown,
            hidden = blood();
        map.board.delete(g.key(core.x, core.y));
        [core.x, core.y] = cells.at(nx, ny);
        g.placed(core);
        g.piecesMoved();
        g.evaluateObjectives();
        done({kind:o.kind, xp:o.xp, description:o.description, before, after:state(), blood:[hidden, blood()]});
    })));
    expect(r).toMatchObject({kind:'goal', xp:25, before:{value:false, rewarded:false}, after:{value:true, locked:true, rewarded:true},
        blood:[false, true]});
    expect(r.description).toMatch(/temple/);
});

test('blood on the Caverns\' altar: poured or wrung out over it, it takes in the blood (not the rest), and at 50 mL the goal is met (50 xp)', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_1', m => {
        hc.app.startMap(m, 1, null);
        const g = hc.app.game, map = g.gameMap, T = map.tileGenerator, cells = map.mapCells, c = g.getPlayerCore(),
            i = map.def.objectives.findIndex(o => o.name === 'Blood on the altar'),
            o = map.def.objectives[i], state = () => ({...map.objectives[i]}),
            altar = T.placeOf('temple/altar'), f = map.fixtures.get(g.key(altar.x, altar.y)),
            blood = () => g.mixAt(altar.x, altar.y).blood ?? 0,
            round = v => Math.round(v * 10) / 10,
            out = {kind:o.kind, xp:o.xp};
        // (The core onto the dais, beside the altar)
        const [nx, ny] = hc.hex.dirs.map(([dx, dy]) => [altar.x + dx, altar.y + dy]).find(([x, y]) => cells.isOpen(x, y) && !cells.pieceAt(x, y));
        map.board.delete(g.key(c.x, c.y));
        [c.x, c.y] = cells.at(nx, ny);
        g.placed(c);
        // (It sees the altar: found, so this goal's shown)
        g.piecesMoved();
        Object.assign(map.rules, {apPool:'10', pourCost:'0.5', wringCost:'0.5'});
        c.ap = g.apMax(c);
        // A vial of blood, 30 mL, poured over it: it takes it all in
        // (Given it as it is: its hands are full, Maynard, 12-15)
        const vial = g.makeItem('vial'), rag = g.makeItem('rag');
        g.addItem(c, vial, true);
        g.addItem(vial, g.makeLiquid('blood', 30));
        g.evaluateObjectives();
        out.before = state();
        out.pour = [g.pourProblem(c, vial.id, altar.x, altar.y), g.playerPour(c, vial.id, altar.x, altar.y), round(f.offered?.blood), blood()];
        g.evaluateObjectives();
        out.part = state();
        // A rag of blood and water wrung out over it: the blood it takes in, the water lies there
        rag.soaked = {blood:50, water:50};
        g.addItem(c, rag, true);
        out.wring = [g.playerWring(c, rag.id, {x:altar.x, y:altar.y}), round(f.offered.blood), blood(), round(g.mixAt(altar.x, altar.y).water ?? 0)];
        g.evaluateObjectives();
        out.after = state();
        // (Kept with a saved game)
        const data = JSON.parse(JSON.stringify(g.exportToObj()));
        g.importFromObj(data);
        out.saved = round(g.gameMap.fixtures.get(g.key(altar.x, altar.y)).offered.blood);
        done(out);
    })));
    expect(r).toEqual({
        kind:'goal', xp:50,
        before:expect.objectContaining({value:false, progress:'0/50 mL', shown:true}),
        pour:['', true, 30, 0],
        part:expect.objectContaining({value:false, progress:'30/50 mL', rewarded:false}),
        wring:[true, 70, 0, 40],
        after:expect.objectContaining({value:true, locked:true, rewarded:true, progress:'50/50 mL'}),
        saved:70
    });
});
