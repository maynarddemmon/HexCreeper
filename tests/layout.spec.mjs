import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  The "layout" tile generator: a map laid out by hand in its file. See
    js/hc/model/map/tile/LayoutTileGenerator.js. A test's map is served in place of the
    Warrens' file and started with a seed. */
const layoutMap = (layout, more = {}) => ({
    tileGenerator:{type:'layout', baseSolid:'earth', ceiling:8, layout, ...more},
    spawnGenerator:{type:'none'}, enemyAI:{type:'squad'}
});

// (Serves map, starts it with seed, and gives what fn (run in the page, with the map's cells:
// see MapCells.js) returns)
const play = async (page, map, fn, seed = 1) => {
    await page.route('**/data/gamemap/warrens.json5', route => route.fulfill({status:200, body:JSON.stringify(map)}));
    return page.evaluate(([fnText, seed]) => new Promise(done => hc.maps.loadMap('warrens', m => {
        hc.app.startMap(m, seed, null);
        const g = hc.app.game;
        done(new Function('g', 'cells', 'return (' + fnText + ')(g, cells);')(g, g.gameMap.mapCells));
    })), [fn.toString(), seed]);
};

test.beforeEach(async ({page}) => {
    await startGame(page);
});

test('a layout: two characters a cell, odd rows indented by one; the start cell is (0, 0); places; outside past the rows', async ({page}) => {
    const r = await play(page, layoutMap({
        rows:[
            'A A A',
            ' B @ C',
            'D D D'
        ],
        legend:{
            A:{wall:'stone_wall'},
            B:{hole:'chasm'},
            '@':{start:true, place:'here'},
            C:{surface:'mud'},
            D:{solid:'stone_wall', height:1.5}
        },
        outside:{wall:'mountain'}
    }), (g, cells) => {
        const core = cells.where(g.getPlayerCore()),
            kind = (x, y) => cells.isWall(x, y) ? 'wall:' + cells.terrain(x, y).solid : cells.isHole(x, y) ? 'hole' :
                'ground:' + (cells.terrain(x, y)?.solid ?? '') + ':' + (cells.terrain(x, y)?.top ?? 0);
        return {
            core:[core.x, core.y], here:g.gameMap.tileGenerator.placeOf('here'),
            top:[[-1, -1], [0, -1], [1, -1]].map(c => kind(...c)),
            middle:[kind(-1, 0), Object.keys(cells.terrain(1, 0)?.mix ?? {}).length > 0],
            bottom:[[-2, 1], [-1, 1], [0, 1]].map(c => kind(...c)),
            outside:[kind(2, 0), kind(-2, -2), kind(1, 3), kind(-3, 0)]
        };
    });
    expect(r).toEqual({
        core:[0, 0], here:{x:0, y:0},
        top:['wall:stone_wall', 'wall:stone_wall', 'wall:stone_wall'],
        middle:['hole', true],
        bottom:['ground:stone_wall:15', 'ground:stone_wall:15', 'ground:stone_wall:15'],
        outside:['wall:mountain', 'wall:mountain', 'wall:mountain', 'wall:mountain']
    });
});

test('a legend entry that doesn\'t make sense, a character not in the legend or between two cells, is warned of and left out', async ({page}) => {
    const r = await page.evaluate(() => {
        const warned = [], warn = console.warn;
        console.warn = (...args) => warned.push(args.join(' '));
        const out = hc.LayoutTileGenerator.parseLayout({
            rows:['. ? .', ' x.'],
            legend:{'.':{}, x:{wall:'no_such_solid'}, y:{height:'high', colour:'red'}, zz:{}}
        }, 'Test map');
        console.warn = warn;
        return {legend:Object.keys(out.legend), warned:warned.map(w => w.replace('Test map layout: ', ''))};
    });
    expect(r.legend).toEqual(['.']);
    expect(r.warned).toEqual([
        'legend "x": wall: should be a known id (it\'s "no_such_solid")',
        'legend "y": colour: isn\'t something an entry has',
        'legend "y": height: should be a number (meters)',
        'legend "zz": should be one character, not a space',
        'rows[0][2]: "?" isn\'t in the legend (it\'s outside)',
        'rows[1][1]: "x" isn\'t in the legend (it\'s outside)',
        'rows[1][2]: "." is between two cells (row 1\'s are at its odd characters)'
    ]);
});

test('heights jitter, and fixtures are on chance % of their cells, from the seed: the same seed lays the same', async ({page}) => {
    const map = layoutMap({
        rows:['T T T T T T T T T T', ' T T T T @ T T T T T', 'T T T T T T T T T T'],
        legend:{T:{fixture:'tree', chance:50, height:1, jitter:0.5}, '@':{start:true}}
    });
    const lay = (g, cells) => {
        const out = [];
        for (let y = -1; y <= 1; y++) {
            for (let x = -6; x <= 6; x++) {
                if (cells.isWall(x, y) || (!x && !y)) continue;
                out.push([cells.fixture(x, y)?.height ?? 0, cells.terrain(x, y)?.top ?? 0]);
            }
        }
        return out;
    };
    const a = await play(page, map, lay, 5), b = await play(page, map, lay, 5), c = await play(page, map, lay, 6);
    expect(a).toEqual(b);
    expect(a).not.toEqual(c);
    const trees = a.filter(([h]) => h > 0).length;
    expect(trees).toBeGreaterThan(5);
    expect(trees).toBeLessThan(25);
    expect(a.every(([, top]) => top >= 5 && top <= 15)).toBe(true);
    expect(new Set(a.map(([, top]) => top)).size).toBeGreaterThan(3);
});

test('a tree: each its own height, 4 to 8 m, in the way; chopped down, it leaves a stump, and wood', async ({page}) => {
    const r = await play(page, layoutMap({rows:['@ T'], legend:{'@':{start:true}, T:{fixture:'tree'}}}), (g, cells) => {
        const heights = Array.from({length:40}, (_, i) => g.makeFixture(0, 0, 'tree', g.rngFor('test', i)).height),
            core = g.getPlayerCore(),
            [x, y] = cells.at(1, 0),
            // (Not a young one, or an old: see below)
            tree = Object.assign(g.makeFixture(x, y, 'tree'), {revealedAt:0});
        g.gameMap.fixtures.set(g.key(x, y), tree);
        const
            blocks = g.fixtureBlocks(x, y);
        g.hitDamage = () => ({total:1000});
        const broken = g.damageFixture(tree, core);
        return {
            range:[Math.min(...heights) >= 4, Math.max(...heights) <= 8, heights.every(h => Math.round(h * 10) === h * 10),
                new Set(heights).size > 10],
            blocks, broken, now:g.fixtureAt(x, y)?.subtype, stumpBlocks:g.fixtureBlocks(x, y),
            wood:g.countOf(g.groundAt(x, y) ?? {}, 'wood_scraps') > 0
        };
    });
    expect(r).toEqual({range:[true, true, true, true], blocks:true, broken:true, now:'stump', stumpBlocks:false, wood:true});
});

test('the mountains can\'t be broken; no enemies come to a map with the "none" spawn generator', async ({page}) => {
    const r = await play(page, layoutMap({rows:['@ M'], legend:{'@':{start:true}, M:{wall:'mountain'}}}), (g, cells) => ({
        dr:hc.solids.get('mountain').dr, breakable:g.canBreak(g.getPlayerCore(), cells.terrain(1, 0)),
        spawns:g.gameMap.spawnGenerator.type, enemies:g.piecesOf('enemy').length
    }));
    expect(r).toEqual({dr:1000000, breakable:false, spawns:'none', enemies:0});
    for (let i = 0; i < 5; i++) {
        await page.keyboard.press(' ');
        await page.waitForTimeout(50);
    }
    expect(await page.evaluate(() => [hc.app.game.turn > 3, hc.app.game.piecesOf('enemy').length])).toEqual([true, 0]);
});

/*  A river (see LayoutTileGenerator.js: Streams): three cells wide, from a spring at its head
    over a lip to a chasm, with a bridge across it; its banks 2 m high. */
const RIVER = layoutMap({
    rows:[
        '. . . . . . . . . . .',
        ' . . . . . . . . . . .',
        's r r r b r r r l h .',
        ' s r r r b r r r l h .',
        's r r r r b r r l h .',
        ' . . . . . @ . . . . .',
        '. . . . . . . . . . .'
    ],
    legend:{
        '.':{height:2},
        '@':{start:true, height:2},
        r:{stream:'river', height:2},
        s:{stream:'river', spring:true, height:2},
        l:{stream:'river', depth:0.3, height:2},
        b:{stream:'river', bridge:'wooden_bridge', height:2},
        h:{hole:'chasm', stream:'river'}
    }
}, {streams:[{name:'river', liquid:'water', buffer:50000, rate:1500, depth:1.2}]});

// (Plays the river: fn as play's, given too river(), each of its rows' cells' {bed, level},
// in mm, from its head down, and turns(n), runs n turns of its water)
const playRiver = (page, fn) => play(page, RIVER, new Function('return (g, cells) => {' +
    'const PER_MM = hc.TERRAIN_CELL_AREA * 1000,' +
    '    river = () => [2, 3, 4].map(row => Array.from({length:9}, (_, c) => {' +
    '        const x = c - (row >> 1) - 3, y = row - 5, t = cells.terrain(x, y);' +
    '        return {bed:t.top * 100, level:Math.round(t.top * 100 + (t.mix?.water ?? 0) / PER_MM)};' +
    '    })),' +
    '    turns = n => {for (let i = 0; i < n; i++) {g.waterworksStep(g.liveMaps()); g.flowStep(g.liveMaps());}};' +
    'return (' + fn.toString() + ')(g, cells, river, turns);}')());

test('a river: its bed cut below its banks, deeper in from them, to its lip; laid full, below its banks, higher further up; its own buffer, springs at its head, the chasm its sink', async ({page}) => {
    const r = await playRiver(page, (g, cells, river) => ({
        river:river(),
        buffer:g.gameMap.buffers.get('river'),
        springs:[-3, -2, -1].map(y => {
            const f = cells.fixture(-((y + 5) >> 1) - 3, y);
            return f && [f.subtype, f.buffer, f.rate];
        }),
        chasm:[-3, -2, -1].map(y => {
            const x = 9 - ((y + 5) >> 1) - 3, t = cells.terrain(x, y);
            return [cells.isHole(x, y), t.stream];
        })
    }));
    // (Its banks 2 m up; its edges a cell in, 0.5 m down; its middle 1 m, to its depth of
    // 1.2; its lip 0.3)
    expect(r.river.map(row => row.map(c => c.bed))).toEqual([
        [1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1700],
        [1500, 1000, 1000, 1000, 1000, 1000, 1000, 1000, 1700],
        [1500, 1500, 1500, 1500, 1500, 1500, 1500, 1500, 1700]
    ]);
    for (const row of r.river) {
        for (const [i, c] of row.entries()) {
            expect(c.level).toBeGreaterThanOrEqual(c.bed + 1);
            expect(c.level).toBeLessThan(2000);
            if (i) expect(c.level).toBeLessThanOrEqual(row[i - 1].level);
        }
        // (Held back by its lip: above it all the way up)
        expect(row[7].level).toBeGreaterThan(1700);
    }
    // (Its middle, more than 0.7 m deep)
    expect(r.river[1][1].level - r.river[1][1].bed).toBeGreaterThan(700);
    // (Its 50 L, give or take what the turns a new map settles for ran through it)
    expect(r.buffer.fluid).toBe('water');
    expect(Math.abs(r.buffer.ml - 50000)).toBeLessThan(5000);
    expect(r.springs).toEqual([['spring', 'river', 1500], ['spring', 'river', 1500], ['spring', 'river', 1500]]);
    expect(r.chasm).toEqual([[true, 'river'], [true, 'river'], [true, 'river']]);
});

test('a river runs steadily as it was laid: its springs\' water down it into the chasm, back into its buffer', async ({page}) => {
    const r = await playRiver(page, (g, cells, river, turns) => {
        const laid = river();
        turns(60);
        return {laid, after:river(), buffer:g.gameMap.buffers.get('river').ml};
    });
    r.after.forEach((row, j) => row.forEach((c, i) => expect(Math.abs(c.level - r.laid[j][i].level)).toBeLessThan(15)));
    // (3 springs at 1500 mL a turn for 60 turns would take 270 L: it came back)
    expect(r.buffer).toBeGreaterThan(25000);
});

test('a bridge across a river: its decks from bank to bank, at their height, along its row; your core walks over it', async ({page}) => {
    const r = await playRiver(page, g => {
        const c = g.getPlayerCore(), along = hc.hex.dirs.findIndex(([dx, dy]) => dx === 0 && dy === 1);
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        const decks = [-1, -2, -3].map(y => {
            const f = g.rampAt(0, y);
            return f && [f.subtype, f.low, f.high, f.facing % 3 === along % 3];
        });
        for (const y of [-1, -2, -3, -4]) g.playerAct(c, 0, y);
        return {decks, at:[c.x, c.y], z:c.z ?? null};
    });
    expect(r.decks).toEqual([['wooden_bridge', 20, 20, true], ['wooden_bridge', 20, 20, true], ['wooden_bridge', 20, 20, true]]);
    expect(r.at).toEqual([0, -4]);
});

test('streams and their legend entries that don\'t make sense are warned of and left out', async ({page}) => {
    const r = await page.evaluate(() => {
        const warned = [], warn = console.warn, LTG = hc.LayoutTileGenerator;
        console.warn = (...args) => warned.push(args.join(' '));
        const streams = LTG.parseStreams([
            {name:'river', liquid:'water', buffer:1000, rate:500},
            {name:'river', liquid:'water', buffer:0, rate:0}, {name:'mud', liquid:'gravel', buffer:0, rate:0},
            {name:'dry', liquid:'water', rate:0}, {name:'flat', liquid:'water', buffer:0, rate:0, slope:0}, 'brook'
        ], 'T'),
            out = LTG.parseLayout({rows:['a'], legend:{
                a:{stream:'river', depth:0.5, spring:true},
                b:{depth:1}, c:{stream:'river', wall:'stone_wall'}, d:{hole:'chasm', stream:'river', spring:true},
                e:{bridge:'tree'}, f:{bridge:'wooden_bridge', fixture:'tree'}, g:{drain:true}, h:{stream:'river', spring:true, drain:true}
            }}, 'T');
        console.warn = warn;
        return {streams, legend:Object.keys(out.legend), warned};
    });
    expect(r.streams).toEqual([{name:'river', liquid:'water', buffer:1000, rate:500, drainRate:10000, depth:1, slope:0.5}]);
    expect(r.legend).toEqual(['a']);
    expect(r.warned).toEqual([
        'T streams[1]: name should be a name of its own: left out',
        'T streams[2]: liquid should be a liquid\'s id: left out',
        'T streams[3]: buffer should be mL, at least 0: left out',
        'T streams[4]: slope should be meters, above 0: left out',
        'T streams[5]: should be {name, liquid, buffer, rate, drainRate, depth, slope}: left out',
        'T layout: legend "b": depth: should be a number above 0 (meters), with a stream (not a hole)',
        'T layout: legend "c": stream: can\'t be with a wall',
        'T layout: legend "d": spring: should be true or false, with a stream (not a hole)',
        'T layout: legend "e": bridge: should be a kind of fixture that\'s a ramp (a bridge\'s deck)',
        'T layout: legend "f": bridge: can\'t be with a wall or another fixture',
        'T layout: legend "g": drain: should be true or false, with a stream (not a hole)',
        'T layout: legend "h": drain: can\'t be with a spring'
    ]);
});

test('a stream that runs out at a drain: laid full from the drain up, the drain taking up to its drainRate into its buffer', async ({page}) => {
    const r = await play(page, layoutMap({
        rows:[
            '. . . . . . . .',
            ' . s r r r d . .',
            '. . . . @ . . .'
        ],
        legend:{
            '.':{height:1}, '@':{start:true, height:1},
            s:{stream:'brook', spring:true, height:1}, r:{stream:'brook', height:1}, d:{stream:'brook', drain:true, height:1}
        }
    }, {streams:[{name:'brook', liquid:'water', buffer:10000, rate:300, drainRate:2000, depth:0.4}]}), (g, cells) => {
        const PER_MM = hc.TERRAIN_CELL_AREA * 1000,
            level = (x, y) => Math.round(cells.terrain(x, y).top * 100 + (cells.terrain(x, y).mix?.water ?? 0) / PER_MM),
            row = [-2, -1, 0, 1, 2].map(x => level(x, -1)),
            d = cells.fixture(2, -1);
        return {row, drain:[d?.subtype, d?.buffer, d?.rate], bed:cells.terrain(2, -1).top};
    });
    // (Its bed 0.4 m down, its water standing higher further from the drain, all of it under
    // its banks)
    expect(r.drain).toEqual(['drain', 'brook', 2000]);
    expect(r.bed).toBe(6);
    for (const [i, v] of r.row.entries()) {
        expect(v).toBeLessThan(1000);
        if (i) expect(v).toBeLessThanOrEqual(r.row[i - 1]);
    }
    expect(r.row[0]).toBeGreaterThan(r.row[4]);
});

test('heights: a cell rises by its heights row\'s digit, steps over a base, on top of its entry\'s height', async ({page}) => {
    const r = await play(page, layoutMap({
        rows:[
            '. . . .',
            ' . @ . T'
        ],
        legend:{'.':{height:1}, '@':{start:true}, T:{solid:'stone_wall', height:2}},
        heights:{rows:['0 5 a  ', ' 1 0 Z'], step:0.1, base:0.5}
    }), (g, cells) => [[-1, -1], [0, -1], [1, -1], [2, -1], [-1, 0], [0, 0], [1, 0], [2, 0]]
        .map(([x, y]) => cells.terrain(x, y)?.top ?? 0));
    // (Row 0, over 1 m: 0.5 + 0, 0.5 + 5 steps of 0.1, 0.5 + 10, and none (a space); row 1:
    // 0.5 + 1 over 1 m, 0.5 at the start, 0.5 + 61 (Z) over 1 m, and none past the heights'
    // row, the tree's 2 m)
    expect(r).toEqual([15, 20, 25, 10, 16, 5, 76, 20]);
    const warned = await page.evaluate(() => {
        const out = [], warn = console.warn;
        console.warn = (...args) => out.push(args.join(' '));
        hc.LayoutTileGenerator.parseLayout({rows:['. .'], legend:{'.':{}}, heights:{rows:['0 ?', '1']}}, 'T');
        hc.LayoutTileGenerator.parseLayout({rows:['. .'], legend:{'.':{}}, heights:{rows:['0'], step:0}}, 'T');
        console.warn = warn;
        return out;
    });
    expect(warned).toEqual([
        'T layout: heights.rows[0][2]: "?" isn\'t a digit (0-9, a-z, A-Z): none',
        'T layout: heights.rows[1][0]: "1" is between two cells',
        'T layout: heights: should be {rows (text), step (meters, above 0), base (meters)}: left out'
    ]);
});

test('a path: open ground of the path solid, its floor a dirt path, lighter than dirt', async ({page}) => {
    const r = await play(page, layoutMap({
        rows:['. , @'],
        legend:{'.':{}, ',':{solid:'path'}, '@':{start:true}}
    }), g => [g.surfaceAt(-2, 0)?.id ?? null, g.surfaceAt(-1, 0)?.id, hc.surfaces.get('dirt_path').fillColor]);
    expect(r[1]).toBe('dirt_path');
    expect(r[0]).not.toBe('dirt_path');
    expect(r[2]).toBe('#75674f');
});

test('a save leaves out the fixtures a layout laid while they\'re as made; loading makes them again, with those changed or gone as they were', async ({page}) => {
    const r = await play(page, layoutMap({
        rows:[
            'T T T T T T',
            ' T T @ T T T',
            'T T T T T T'
        ],
        legend:{T:{fixture:'tree'}, '@':{start:true}}
    }), g => {
        const map = g.gameMap,
            trees = () => [...map.fixtures.values()].filter(f => map.has(f.x, f.y))
                .map(f => [f.x, f.y, f.subtype, f.hp, f.height, f.revealedAt, f.shown]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
            at = (x, y) => map.fixtures.get(g.key(x, y));
        // (One hurt, one chopped down (a stump), one gone, one seen)
        at(1, 0).hp -= 5;
        g.removeFixture(at(-1, 0));
        map.fixtures.delete(g.key(2, 0));
        at(0, 1).revealedAt = 3;
        at(0, 1).shown = true;
        const before = trees(),
            data = JSON.parse(JSON.stringify(g.exportToObj())),
            saved = data.maps[0];
        g.importFromObj(data);
        return {before:before.length, same:JSON.stringify(trees()) === JSON.stringify(before),
            saved:saved.fixtures.map(f => f.subtype).sort(), laid:Object.keys(saved.laid).sort(), seen:saved.laid.revealed};
    });
    // (16 trees laid but the start's cell; those still as made aren't saved)
    expect(r.before).toBe(16);
    expect(r.same).toBe(true);
    expect(r.saved).toEqual(['stump', 'tree']);
    expect(r.laid).toEqual(['gone', 'revealed', 'seed', 'shown']);
    // (Those in sight at the start revealed then, and the one seen later)
    expect(r.seen['3']).toHaveLength(1);
});

test('a hole\'s relief (what it\'s drawn below) is its entry\'s height, its heights row\'s too: 0 without', async ({page}) => {
    const r = await play(page, layoutMap({
        rows:['X Y @'],
        legend:{X:{hole:'chasm', height:-2}, Y:{hole:'chasm'}, '@':{start:true}},
        heights:{rows:['5 0'], step:0.2}
    }), g => [g.gameMap.reliefAt(-2, 0), g.gameMap.reliefAt(-1, 0), g.isHole(-2, 0), g.isHole(-1, 0)]);
    expect(r).toEqual([-10, 0, true, true]);
});

test('where a map lays a tree, some are young, and can be walked through, and some old, a little wider than their hex (Maynard, 12-29); each as wide as it\'s tall, of its kind', async ({page}) => {
    const r = await play(page, layoutMap({
        rows:Array.from({length:20}, (_, i) => i === 10 ? 'T T T T T @ T T T T' : (i % 2 ? ' ' : '') + Array(12).fill('T').join(' ')),
        legend:{T:{fixture:'tree'}, '@':{start:true}}
    }), g => {
        const out = {};
        for (const f of g.gameMap.fixtures.values()) {
            const k = out[f.subtype] ??= {n:0, blocks:0, size:[9, 0], height:[99, 0]}, size = g.fixtureSize(f);
            k.n++;
            if (g.fixtureBlocks(f.x, f.y)) k.blocks++;
            k.size = [Math.min(k.size[0], size), Math.max(k.size[1], size)];
            k.height = [Math.min(k.height[0], f.height), Math.max(k.height[1], f.height)];
        }
        return out;
    });
    const {young_tree:young, tree, old_tree:old} = r, all = young.n + tree.n + old.n;
    expect(young.n / all).toBeGreaterThan(0.2);
    expect(young.n / all).toBeLessThan(0.4);
    expect(old.n / all).toBeGreaterThan(0.08);
    expect([young.blocks, tree.blocks, old.blocks]).toEqual([0, tree.n, old.n]);
    expect(young.size[0]).toBeLessThan(0.4);
    expect(young.size[1]).toBeLessThan(tree.size[0] + 0.01);
    expect(tree.size[1]).toBeLessThan(old.size[0]);
    expect(old.size[1]).toBeGreaterThan(1.05);
    expect(young.height[1]).toBeLessThanOrEqual(tree.height[0]);
});
