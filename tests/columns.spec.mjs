import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, cellOnPage, setComponentAttrs, readData} from './helpers.mjs';

/*  Short solids as columns (terrain stage 3e): a solid with a height (boulders 1.5 m, rubble
    and ice boulders 1 m, salt formations 2 m) makes open ground that high, climbed onto,
    never broken, drawn in the solid's colors. See js/hc/model/Terrain.js: makeWall, and
    Solids.js.
    
    On a cleared board (see clearBoard): your core alone at (0, 0), with the points for a
    climb or two, every check made; and the short solids as tall as the real data has
    them (the tests' are walls: see helpers). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        Object.assign(g.gameMap.rules, {apPool:'4', skillCheckMin:100, skillCheckMax:100});
        c.ap = 400;
        for (const [id, height] of [['boulder', 1.5], ['rubble', 1], ['ice_boulder', 1], ['salt_formation', 2]]) {
            hc.solids.get(id).height = height;
        }
    });
});

test('boulders, rubble, ice boulders and salt formations are columns, open ground that high; other solids walls', async ({page}) => {
    const real = readData('environs.json5', {real:true}).solids,
        ids = ['boulder', 'rubble', 'ice_boulder', 'salt_formation', 'stone_wall', 'ice_wall'];
    expect(ids.map(id => real[id].height ?? null)).toEqual([1.5, 1, 1, 2, null, null]);
    for (const [i, id] of ids.entries()) await putTerrain(page, i + 1, 0, 'wall', id);
    expect(await page.evaluate(ids => {
        const g = hc.app.game;
        return ids.map((id, i) => {
            const t = g.terrainAt(i + 1, 0);
            return [g.isWall(i + 1, 0), g.isOpen(i + 1, 0), g.standingTop(i + 1, 0), g.columnOf(t)?.id ?? null];
        });
    }, ids)).toEqual([
        [false, true, 15, 'boulder'], [false, true, 10, 'rubble'], [false, true, 10, 'ice_boulder'],
        [false, true, 20, 'salt_formation'], [true, false, 0, null], [true, false, 0, null]
    ]);
});

test('a column is climbed onto, never attacked or broken, and can\'t be jumped over', async ({page}) => {
    await putTerrain(page, 1, 0, 'wall', 'boulder');
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), t = g.terrainAt(1, 0), m = g.findMove(c, 1, 0);
        return [
            !!m && !m.attack, g.hardestClimb(m.moves)?.rise, g.thingAt(c, 1, 0), g.canBreak(c, t),
            g.jumpTargets(c).some(j => j.x === 2 && j.y === 0), g.playerAct(c, 1, 0), [c.x, c.y]
        ];
    })).toEqual([true, 1.5, null, false, false, true, [1, 0]]);
});

test('a column hides what\'s behind it, and from the top of one you see farther', async ({page}) => {
    await putTerrain(page, 2, 0, 'wall', 'boulder');
    const seen = () => page.evaluate(() => [[2, 0], [3, 0], [6, 0]].map(([x, y]) => hc.app.game.inSight(x, y)));
    expect(await seen()).toEqual([true, false, false]);
    // (On a boulder of its own: its eyes 3.03 m up)
    await putTerrain(page, 0, 0, 'wall', 'boulder');
    expect(await seen()).toEqual([true, false, true]);
});

test('a generator\'s boulder clumps are columns in its relief, and a tunnel\'s collapse is rubble to climb over', async ({page}) => {
    await setComponentAttrs(page, {tile:{reliefHeight:1.5, solidMin:5, solidMax:5}});
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        g.seed = 5;
        g.reset();
        const T = g.gameMap.tileGenerator, quads = new Set(), counts = new Map(), offs = new Set();
        for (const {x, y} of hc.hex.disk(0, 0, 30)) quads.add(T.quads.key(x, y));
        for (const k of quads) {
            for (const {x, y} of T.quads.cells(...k.split(',').map(Number))) {
                if (g.columnOf(g.terrainAt(x, y))?.id === 'boulder') {
                    counts.set(k, (counts.get(k) ?? 0) + 1);
                    offs.add(g.standingTop(x, y) - T.reliefAt(x, y));
                }
            }
        }
        // A collapse in every tunnel that can have one
        g.mapDef = {...g.mapDef, tileGenerator:{type:'caverns', attrs:{collapseChance:100}}};
        g.reset();
        const C = g.gameMap.tileGenerator, rubble = [];
        for (const b of hc.hex.disk(0, 0, 6)) C.makeBlock(b.x, b.y);
        for (const {x, y} of hc.hex.disk(0, 0, 60)) {
            const t = g.terrainAt(x, y);
            if (t?.solid === 'rubble') rubble.push([g.isWall(x, y), g.standingTop(x, y)]);
        }
        return {
            most:Math.max(...counts.values()), offs:[...offs],
            rubble:rubble.length > 0, columns:rubble.every(([wall, top]) => !wall && top === 10)
        };
    });
    expect(r).toEqual({most:5, offs:[15], rubble:true, columns:true});
});

test('pointing at a column names its solid, and says how high it is', async ({page}) => {
    await putTerrain(page, 2, 0, 'wall', 'boulder');
    await putTerrain(page, 3, 0, 'wall', 'rubble');
    await page.evaluate(() => {
        hc.app.centerOn(false);
        hc.view.draw();
    });
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    await expect(page.getByText('Boulder · 1.5 m up', {exact:true})).toBeVisible();
    await page.mouse.move(...await cellOnPage(page, 3, 0));
    await expect(page.getByText('Rubble · 1 m up\nLoose broken rock, as from a collapse', {exact:true}))
        .toBeVisible();
});

test('a column is drawn in its solid\'s color (a little lighter for its height), not as plain ground', {tag:'@webgl'}, async ({page}) => {
    await putTerrain(page, 2, 0, 'wall', 'rubble');
    await putTerrain(page, 2, -1, 'wall', 'boulder');
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.terrain.set(g.key(-2, 0), g.makeTerrain(-2, 0, {top:10}));
        hc.app.centerOn(false);
        hc.view.render(performance.now());
    });
    const color = cell => page.evaluate(([x, y]) => {
        const V = hc.view, [sx, sy] = V.cellCenter(x, y);
        return [...V.canvas.getContext('2d').getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data];
    }, cell);
    // (Rubble's #7a6f63, a boulder's the usual wall gray, #888; plain ground 1 m up, neither)
    const near = (c, rgb) => rgb.every((v, i) => Math.abs(c[i] - v) <= 12);
    expect([near(await color([2, 0]), [122, 111, 99]), near(await color([2, -1]), [136, 136, 136]),
        near(await color([-2, 0]), [122, 111, 99])]).toEqual([true, true, false]);
});
