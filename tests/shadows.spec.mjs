import {test, expect} from '@playwright/test';
import {startGame, clearBoard, steepPerspective} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

/*  How bright the canvas is (r + g + b) at a point of cell (x, y): fy of the way from the
    middle of its top edge (0) to the middle of its bottom edge (1), or past either, at the
    ground (where it is, at 0), across from its middle as it's drawn (in perspective, a wall
    leaning out, a hole in); or, with dx, dx hexes across from its middle at the ground (so
    on the floor round a wall, clear of its leaning top); with shadows on and off. */
const brightness = (page, x, y, fy, dx = null) => page.evaluate(([x, y, fy, dx]) => {
    const V = hc.view,
        // (Drawn first, and with no pan going on, so the cell is where it's looked for.)
        at = () => {
            V.stopPan();
            V.render(performance.now());
            const ys = hc.hex.corners(x, y).map(([wx, wy]) => V.worldToScreen(wx, wy)[1]),
                top = Math.min(...ys), bottom = Math.max(...ys),
                [cx] = dx === null ? V.cellCenter(x, y) :
                    (([sx, sy]) => [sx + dx * V.cam.size, sy])(V.worldToScreen(...hc.hex.center(x, y))),
                d = V.canvas.getContext('2d').getImageData(Math.round(cx * V.dpr), Math.round((top + fy * (bottom - top)) * V.dpr), 1, 1).data;
            return d[0] + d[1] + d[2];
        },
        on = at();
    hc.cfg.SHADOW.on = false;
    const off = at();
    hc.cfg.SHADOW.on = true;
    return {on, off};
}, [x, y, fy, dx]);

test('the light comes from init.json5\'s "shadow"', async ({page}) => {
    expect(await page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
        const {on, ...light} = hc.cfg.SHADOW;
        done([on, Object.keys(light).sort(), Object.keys(light).every(k => light[k] === data.shadow[k])]);
    })))).toEqual([true, ['angle', 'color', 'length', 'minSize'], true]);
});

test('shadows at any zoom (past minSize too, which is the canvas\'s: Maynard, 12-21); none on a cell that isn\'t known', {tag:'@webgl'}, async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        Object.assign(hc.cfg.SHADOW, {angle:90, color:'#0003', length:0.2, minSize:12});
        // Fog of war, and two solids far out of sight, known, one with what's below it
        // known and the other not
        hc.cfg.VISION.fog = true;
        for (const x of [40, 44]) {
            g.gameMap.terrain.set(g.key(x, 0), g.makeWall(x, 0, 'stone_wall'));
            g.gameMap.seenCells.add(g.key(x, 0));
        }
        for (const c of hc.hex.disk(40, 0, 1)) g.gameMap.seenCells.add(g.key(c.x, c.y));
        hc.view.panTo(...hc.hex.center(42, 0), false);
    });
    const seen = await brightness(page, 40, 0, 1.15), unseen = await brightness(page, 44, 0, 1.15);
    expect(seen.on).toBeLessThan(seen.off);
    expect(unseen.on).toBe(unseen.off);
    await page.evaluate(() => {hc.view.cam.size = 10;});
    const zoomedOut = await brightness(page, 40, 0, 1.15);
    expect(zoomedOut.on).toBeLessThan(zoomedOut.off);
});

test('with the light above, a solid casts a shadow on the floor below it, and a hole one into it from its top rim', {tag:'@webgl'}, async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        // A light straight above (whatever init.json5 has), a wall's shadow about half a
        // hex long (it's drawn up to where the board's cut off, about 5 m at this zoom: see
        // View.cutZ), a hole's rim's 0.3 into it (3 m deep)
        Object.assign(hc.cfg.SHADOW, {angle:90, color:'#0003', length:0.1});
        g.gameMap.terrain.set(g.key(2, 0), g.makeWall(2, 0, 'stone_wall'));
        g.gameMap.terrain.set(g.key(-2, 0), g.makeHole(-2, 0, 'pit'));
        hc.app.centerOn(false);
    });
    // Just below the solid: darker with shadows; just above it: the same. (On the floor a
    // little toward the middle of the view from below its middle, clear of its leaning top.)
    const below = await brightness(page, 2, 0, 1.15, -0.1),
        above = await brightness(page, 2, 0, -0.15, -0.1);
    expect(below.on).toBeLessThan(below.off);
    expect(above.on).toBe(above.off);
    // In the hole, near its top rim: darker; near its bottom: the same.
    // (In from the rim as it's drawn, deep down: clear of the sides of the cells round it)
    const top = await brightness(page, -2, 0, 0.2),
        bottom = await brightness(page, -2, 0, 0.8);
    expect(top.on).toBeLessThan(top.off);
    expect(bottom.on).toBe(bottom.off);
});

test('a shadow is as long as what casts it is high: a wall\'s (as drawn) longer than a column\'s', {tag:'@webgl'}, async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        // A light straight above, a shadow a fifth of a hex a meter: the wall's about a hex
        // long (cut off about 5 m up), the 1 m column's a fifth
        Object.assign(hc.cfg.SHADOW, {angle:90, color:'#0003', length:0.2});
        hc.solids.get('rubble').height = 1;
        g.gameMap.terrain.set(g.key(2, 0), g.makeWall(2, 0, 'stone_wall'));
        g.gameMap.terrain.set(g.key(-2, 0), g.makeWall(-2, 0, 'rubble'));
        hc.app.centerOn(false);
    });
    // A third of a hex below each: in the wall's shadow, past the column's (on the floor,
    // a little toward the middle of the view from below its middle)
    const wall = await brightness(page, 2, 0, 1.3, -0.1),
        column = await brightness(page, -2, 0, 1.3, 0.1);
    expect(wall.on).toBeLessThan(wall.off);
    expect(column.on).toBe(column.off);
});

test('a wall\'s shadow is as long as it\'s drawn: shorter zoomed in, where the board\'s cut off lower', {tag:'@webgl'}, async ({page}) => {
    await steepPerspective(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        // A light straight above, a shadow a fifth of a hex a meter: at the default zoom the
        // wall's cut off about 5 m up, its shadow a hex long; zoomed all the way in, about 2 m
        // up, two fifths of a hex
        Object.assign(hc.cfg.SHADOW, {angle:90, color:'#0003', length:0.2});
        g.gameMap.terrain.set(g.key(1, 0), g.makeWall(1, 0, 'stone_wall'));
        hc.app.centerOn(false);
    });
    // Two thirds of a hex below it: in its shadow, and then not
    const near = await brightness(page, 1, 0, 1.65);
    await page.evaluate(() => {hc.view.cam.size = hc.cfg.ZOOM_MAX;});
    const zoomedIn = await brightness(page, 1, 0, 1.65);
    expect(near.on).toBeLessThan(near.off);
    expect(zoomedIn.on).toBe(zoomedIn.off);
});

test('Shadows is a preference in Settings', async ({page}) => {
    expect(await page.evaluate(() => {
        hc.settings.set('shadows', false);
        const out = [hc.cfg.SHADOW.on, JSON.parse(localStorage.getItem('hc.prefs')).shadows];
        hc.settings.set('shadows', true);
        return out;
    })).toEqual([false, false]);
});

test('a feature casts a shadow as long as it\'s high', {tag:'@webgl'}, async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, F = hc.fixtures;
        // A light straight above, a shadow a fifth of a hex a meter: a post 3 m high casts
        // one 0.6 hex long, past its cell; one 0.5 m high, 0.1, inside it
        Object.assign(hc.cfg.SHADOW, {angle:90, color:'#0003', length:0.2});
        for (const [id, height] of [['tall', 3], ['short', 0.5]]) {
            const entry = {type:'feature', description:'', name:id, moveCost:0, shape:'circle', size:0.5, height};
            F.byId.set(id, {id, name:id, description:'', ...F.parse(entry, id)});
        }
        for (const [x, id] of [[2, 'tall'], [-2, 'short']]) {
            g.gameMap.fixtures.set(g.key(x, 0), {...g.makeFixture(x, 0, id), revealedAt:g.turn});
        }
        hc.app.centerOn(false);
    });
    // Just below each (on the floor, a little toward the middle of the view from below its
    // middle): in the tall one's shadow, past the short one's; above it, in neither.
    const tall = await brightness(page, 2, 0, 1.15, -0.1),
        short = await brightness(page, -2, 0, 1.15, 0.1),
        above = await brightness(page, 2, 0, -0.15, -0.1);
    expect(tall.on).toBeLessThan(tall.off);
    expect(short.on).toBe(short.off);
    expect(above.on).toBe(above.off);
});

test('a tapered feature\'s shadow tapers too', {tag:'@webgl'}, async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, F = hc.fixtures;
        // A light straight above, a shadow a fifth of a hex a meter: a post and a cone, each
        // 3 m high and half a hex across, cast shadows 0.6 hex long, the cone's to a point
        Object.assign(hc.cfg.SHADOW, {angle:90, color:'#0003', length:0.2});
        for (const [id, taper] of [['post', 0], ['cone', 1]]) {
            const entry = {type:'feature', description:'', name:id, moveCost:0, shape:'circle', size:0.5, height:3,
                taper};
            F.byId.set(id, {id, name:id, description:'', ...F.parse(entry, id)});
        }
        for (const [x, id] of [[2, 'post'], [-2, 'cone']]) {
            g.gameMap.fixtures.set(g.key(x, 0), {...g.makeFixture(x, 0, id), revealedAt:g.turn});
        }
        hc.app.centerOn(false);
    });
    // Just below each, off to the side (toward the middle of the view): in the post's
    // shadow, beside the cone's.
    const post = await brightness(page, 2, 0, 1.05, -0.18),
        cone = await brightness(page, -2, 0, 1.05, 0.18);
    expect(post.on).toBeLessThan(post.off);
    expect(cone.on).toBe(cone.off);
});
