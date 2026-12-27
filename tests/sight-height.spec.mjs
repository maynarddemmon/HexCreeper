import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, cellOnPage, readData} from './helpers.mjs';

/*  Sight by height (terrain stage 3d): species have heights, a piece's eyes are near the top
    of it, and a cell is seen if the line from them to its ground passes above the ground
    of every cell between; a line of fire goes over the ground to the middle of what it's
    aimed at; and a piece can't stand where the ceiling is lower above the ground than it
    is tall. See js/hc/model/Sight.js and Terrain.js: Heights.
    
    On a cleared board (see clearBoard): your core (a human, 1.7 m: its eyes 1.53 m up) at
    (0, 0), seeing 12 cells. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
    });
});

// Open ground at each [x, y, top] (steps of 10 cm).
const putTops = (page, tops) => page.evaluate(tops => {
    const g = hc.app.game;
    for (const [x, y, top] of tops) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top}));
}, tops);

// Whether each cell ([x, y]) is in your sight.
const seen = (page, cells) => page.evaluate(cells => cells.map(([x, y]) => hc.app.game.inSight(x, y)), cells);

// A ridge across the way east, at x = 2, top high.
const ridge = (page, top) => putTops(page, [-3, -2, -1, 0, 1, 2].map(y => [2, y, top]));

test('species have heights, and a piece\'s eyes are the eyeHeight rule\'s of its height above its ground', async ({page}) => {
    // (The data's species, each with a range of heights, from its own or its traits':
    // Maynard, 12-14; each creature's somewhere in it)
    const real = readData('entities.json5', {real:true}).species,
        ranges = await page.evaluate(real => new Promise(done => hc.maps.loadIndex(data => {
            hc.species.define({...data.species, ...real});
            done(Object.keys(real).map(id => [id, hc.species.get(id)?.heightRange]));
        })), real);
    expect(ranges.filter(([, r]) => !(r && r[0] > 0 && r[0] <= r[1] && r[1] <= 4))).toEqual([]);
    expect(ranges.length).toBeGreaterThan(10);
    await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => done(hc.species.define(data.species)))));
    expect(readData('rules.json5', {real:true}).rules.eyeHeight).toBe('height * 0.9');
    await putTops(page, [[0, 0, 20]]);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            round = n => Math.round(n * 100) / 100;
        return [
            g.heightOf(c), round(g.eyeHeightOf(c)), round(g.eyeOf(c)),
            // (A sub-species, as its species; an enemy's profile, as its species)
            hc.species.get('mountain_dwarf').height, g.heightOf({species:'ogre'}), g.enemyHeight('goblin_archer'),
            g.enemyHeight(), g.heightOf({species:'no such'})
        ];
    // (A piece without a height share: half way)
    })).toEqual([1.7, 1.53, 3.53, 1.3, 2.9, 1.1, 1, 1.7]);
});

test('a rise hides what\'s behind it, and what stands there; the rise itself is seen', async ({page}) => {
    const behind = [[2, 0], [3, 0], [5, 0], [4, 1], [6, -3]];
    expect(await seen(page, behind)).toEqual([true, true, true, true, true]);
    await ridge(page, 30);
    expect(await seen(page, behind)).toEqual([true, false, false, false, false]);
    expect(await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 5, 0);
        g.recomputeRanks();
        return [g.inSight(e.x, e.y), g.seesEnemy(g.getPlayerCore())];
    })).toEqual([false, false]);
});

test('along an edge, a cell too high on one side and an opaque one on the other block the line between them (a building\'s wall and its shut door)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), map = g.gameMap, L = [0, 0], R = [0, 0];
        // (A cell 2 off whose line passes along the edge between two cells)
        const b = [[1, 1], [2, -1], [1, -2], [-1, -1], [-2, 1], [-1, 2]].map(([x, y]) => ({x, y})).find(b => {
            hc.hex.lineCellInto(c, b, 2, 1, 1, L);
            hc.hex.lineCellInto(c, b, 2, 1, -1, R);
            return L[0] !== R[0] || L[1] !== R[1];
        });
        const [lx, ly] = L, [rx, ry] = R,
            put = (wall, door) => {
                map.terrain.set(g.key(lx, ly), g.makeTerrain(lx, ly, {top:wall ? 25 : 0, solid:'town_wall'}));
                map.fixtures.delete(g.key(rx, ry));
                if (door) map.fixtures.set(g.key(rx, ry), {...g.makeFixture(rx, ry, 'town_door', () => 0.5, 'feature'), revealedAt:g.turn});
                g.world.changed();
                return g.canSee(c, b);
            };
        return {found:!!b, open:put(false, false), wall:put(true, false), door:put(false, true), both:put(true, true),
            shut:g.seeThrough(rx, ry)};
    });
    expect(r).toEqual({found:true, open:true, wall:true, door:true, both:false, shut:0});
});

test('high ground sees over a lower rise, and a taller piece over a rise a shorter one can\'t', async ({page}) => {
    // (Each a line over the 1.5 m ridge a third of the way or so, but (4, 1), three fifths)
    const cells = [[5, 0], [6, -1], [4, 1]];
    await ridge(page, 15);
    expect(await seen(page, cells)).toEqual([false, false, false]);
    // An ogre's eyes, 2.7 m up (3 m tall: half way in its range is 2.9)
    await page.evaluate(() => Object.assign(hc.app.game.getPlayerCore(), {species:'ogre', heightShare:0.75}));
    expect(await seen(page, cells)).toEqual([true, true, false]);
    // A human again, on a 3 m rise of its own
    await page.evaluate(() => {hc.app.game.getPlayerCore().species = 'human';});
    await putTops(page, [[0, 0, 30]]);
    expect(await seen(page, cells)).toEqual([true, true, true]);
});

test('a hollow hides what\'s in it from afar; from next to it, it\'s seen', async ({page}) => {
    await putTops(page, [[4, 0, -20]]);
    expect(await seen(page, [[4, 0], [3, 0], [5, 0]])).toEqual([false, true, true]);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.board.delete(g.key(c.x, c.y));
        [c.x, c.y] = [3, 0];
        g.gameMap.board.set(g.key(3, 0), c.id);
    });
    expect(await seen(page, [[4, 0]])).toEqual([true]);
});

test('walls are seen over a rise (they\'re tall) and block by their opacity as ever; holes don\'t block sight', async ({page}) => {
    await ridge(page, 30);
    await putTerrain(page, 5, 0, 'wall', 'stone_wall');
    await putTerrain(page, 1, -3, 'hole', 'chasm');
    await putTerrain(page, -3, 0, 'hole', 'chasm');
    // (Past the chasm at (-3, 0), and the chasm itself, on the level)
    expect(await seen(page, [[5, 0], [4, 0], [-3, 0], [-5, 0]])).toEqual([true, false, true, true]);
});

test('a line of fire goes over the ground to the middle of its target: a rise stops a shot at a short one', async ({page}) => {
    await putTops(page, [[2, 0, 10]]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            short = g.addPiece('core', 'enemy', 4, 0),
            tall = g.addPiece('core', 'enemy', 4, 1, null, 'ogre'),
            fire = q => g.lineOfFire(c, q);
        g.recomputeRanks();
        // (Its middle 0.3 m up; an ogre's 1.5 m: over a 1 m rise half way)
        const out = [[short.species, tall.species], fire(short), fire(tall)];
        g.gameMap.terrain.delete(g.key(2, 0));
        out.push(fire(short));
        return out;
    });
    expect(r).toEqual([['creeper', 'ogre'], null, {pieces:0, cover:0}, {pieces:0, cover:0}]);
});

test('a piece can\'t stand where the ceiling is lower above the ground than it is tall', async ({page}) => {
    // 2 m of room below the map's ceiling at (0, 0), (0, 1) and (-1, 0); 1.5 m at (1, 0) and
    // (2, 0) (in steps, a tenth of a meter: see GameMap.frame)
    const ceiling = await page.evaluate(() => hc.app.game.gameMap.frame().ceiling);
    await putTops(page, [[0, 0, ceiling - 20], [0, 1, ceiling - 20], [1, 0, ceiling - 15], [2, 0, ceiling - 15],
        [-1, 0, ceiling - 20]]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), mc = g.gameMap.mapCells, out = [];
        g.gameMap.rules.apPool = '4';
        c.ap = 400;
        g.setGold(100);
        out.push([g.headroomAt(1, 0), g.headroomAt(0, 0), g.headroomAt(5, 5)]);
        out.push([g.roomFor(c, 1, 0), g.roomFor({species:'goblin'}, 1, 0), g.roomFor(c, 0, 1)]);
        // Not a step, a jump or a place there
        out.push(!!g.findMove(c, 1, 0), !!g.findMove(c, 0, 1), g.jumpTargets(c).some(t => t.x === 2 && t.y === 0),
            g.placeCells(c).some(t => t.x === 1 && t.y === 0), g.playerPlace(1, 0, c), g.playerPlace(-1, 0, c));
        // Nor a swap with a shorter piece that has room there
        const kid = g.pieceAt(-1, 0);
        g.gameMap.board.delete(g.key(-1, 0));
        [kid.x, kid.y] = [1, 0];
        g.gameMap.board.set(g.key(1, 0), kid.id);
        kid.species = 'goblin';
        out.push(g.swapOk(g.boardView(), c.id, kid.id));
        // Nor does an enemy spawn where it hasn't room (an ogre needs 3 m)
        out.push([mc.roomFor(2, 0, 'goblin'), mc.roomFor(2, 0, 'ogre'), mc.roomFor(5, 5, 'ogre')]);
        return out;
    });
    expect(r).toEqual([
        [1.5, 2, ceiling / 10], [false, true, true], false, true, false, false, false, true, false, [true, false, true]
    ]);
});

test('pointing at a cell with little room above it says how much', async ({page}) => {
    // 1.5 m below the map's ceiling (in steps, a tenth of a meter: see GameMap.frame)
    const top = await page.evaluate(() => hc.app.game.gameMap.frame().ceiling - 15);
    await putTops(page, [[2, 0, top]]);
    const up = await page.evaluate(top => {
        hc.app.centerOn(false);
        hc.view.draw();
        return hc.formatHeight(top / 10);
    }, top);
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    await expect(page.getByText(`Stone floor · ${up} up · 1.5 m headroom\nPlain stone.`, {exact:true}))
        .toBeVisible();
});

test('each piece\'s eyes are as high as it is tall now: two of a species apart, and lying prone', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], p = g.addPiece('unit', 'player', 1, 0);
        // (Of a species whose heights range: the tests' humans are all as tall)
        for (const q of [c, p]) q.species = 'ogre';
        [c.heightShare, p.heightShare] = [0, 1];
        const eyes = () => [c, p].map(q => Math.abs(g.eyeHeightOf(q) - 0.9 * g.heightOf(q)) < 1e-9);
        out.push(eyes(), g.eyeHeightOf(c) < g.eyeHeightOf(p));
        const standing = g.eyeHeightOf(c);
        g.goProne(c);
        out.push(eyes(), g.eyeHeightOf(c) < standing / 2);
        return out;
    });
    expect(r).toEqual([[true, true], true, [true, true], true]);
});
