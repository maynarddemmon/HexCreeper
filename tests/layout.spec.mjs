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

test('a tree: each its own height, 4.5 to 7.5 m, in the way; chopped down, it leaves a stump, and wood', async ({page}) => {
    const r = await play(page, layoutMap({rows:['@ T'], legend:{'@':{start:true}, T:{fixture:'tree'}}}), (g, cells) => {
        const heights = Array.from({length:40}, (_, i) => g.makeFixture(0, 0, 'tree', g.rngFor('test', i)).height),
            core = g.getPlayerCore(),
            [x, y] = cells.at(1, 0),
            tree = g.fixtureAt(x, y),
            blocks = g.fixtureBlocks(x, y);
        g.hitDamage = () => ({total:1000});
        const broken = g.damageFixture(tree, core);
        return {
            range:[Math.min(...heights) >= 4.5, Math.max(...heights) <= 7.5, heights.every(h => Math.round(h * 10) === h * 10),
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
