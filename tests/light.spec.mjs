// How the board's lit (Maynard, 12-22): dark maps, what gives off light (fixtures, lava, a
// carried lantern: see RenderGL.js, GLOW_LIGHT), and the pieces' tokens as tall as they are.
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, readData} from './helpers.mjs';

// How bright the board is drawn at each of these cells, 0 to 765, the view on (0, 0)
const bright = (page, cells, {light = 1, darkness = 100} = {}) => page.evaluate(([cells, light, darkness]) => {
    const g = hc.app.game, V = hc.view;
    g.gameMap.light = light;
    hc.cfg.DARKNESS = darkness;
    V.follow(false);
    V.panTo(...hc.hex.center(0, 0), false, 60);
    V.stopPan();
    V.hover = null;
    g.world.changed();
    V.draw();
    V.render(1000);
    V.render(1000);
    return cells.map(([x, y]) => {
        const [sx, sy] = V.cellCenter(x, y), d = V.ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data;
        return d[0] + d[1] + d[2];
    });
}, [cells, light, darkness]);

test('a dark map is drawn darker, as dark as its light says and the darkness preference has it', {tag:'@webgl'}, async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const at = [[4, 0], [-2, 3]],
        day = await bright(page, at), dark = await bright(page, at, {light:0.5}), half = await bright(page, at, {light:0.5, darkness:50}),
        off = await bright(page, at, {light:0.5, darkness:0});
    dark.forEach((v, i) => {
        // (Lighter than it is, so what can be seen there is told apart: see RenderKit.lightOf)
        expect(v / day[i]).toBeGreaterThan(0.65);
        expect(v / day[i]).toBeLessThan(0.8);
        expect(half[i]).toBeGreaterThan(v);
        expect(half[i]).toBeLessThan(day[i]);
    });
    expect(off).toEqual(day);
});

test('a lantern a piece of yours wears or holds lights the dark round it, not one packed away', {tag:'@webgl'}, async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const worn = async (on, ml = 500) => page.evaluate(([on, ml]) => {
            const g = hc.app.game, c = g.getPlayerCore();
            c.inventory.items = [];
            if (on === null) return null;
            const it = g.makeItem('lantern');
            g.addItem(it, g.makeItem('oil', ml), true);
            c.inventory.items.push(it);
            if (on) {
                it.equipped = true;
                it.at = {hold:1};
            }
            return g.lightOf(c)?.radius ?? null;
        }, [on, ml]),
        at = [[2, 0], [5, 0], [9, 0]];
    await worn(null);
    const without = await bright(page, at, {light:0.4});
    expect(await worn(false)).toBe(null);
    expect(await bright(page, at, {light:0.4})).toEqual(without);
    expect(await worn(true)).toBe(readData('items.json5', {real:true}).items.lantern.glow.radius);
    const lit = await bright(page, at, {light:0.4});
    expect(lit[0]).toBeGreaterThan(without[0] + 40);
    expect(lit[1]).toBeGreaterThan(without[1] + 5);
    expect(lit[0] - without[0]).toBeGreaterThan(lit[1] - without[1]);
    expect(lit[2]).toBe(without[2]);
    // (Steady: the board isn't drawn again and again for it)
    expect(await page.evaluate(() => {
        hc.cfg.ANIM.on = true;
        hc.view.render(2000);
        return hc.renderKit.turning.glow;
    })).toBe(false);
    // (Low on oil, it's dimmer, and flickers: Maynard, 12-23)
    await page.evaluate(() => {hc.cfg.ANIM.on = false;});
    await worn(true, 10);
    const low = await bright(page, at, {light:0.4});
    expect(low[0]).toBeGreaterThan(without[0]);
    expect(low[0]).toBeLessThan(lit[0]);
    expect(await page.evaluate(() => {
        hc.cfg.ANIM.on = true;
        hc.view.render(2000);
        return hc.renderKit.turning.glow;
    })).toBe(true);
});

test('lanterns next to each other are hardly brighter than one, and what\'s between them keeps its color (Maynard, 1-1: it was washed out)', {tag:'@webgl'}, async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    // Yours round (0, 0), so many of them (the core first) with a lantern lit: how bright it is
    // drawn there, just out of their ring and far from them, and how much redder than blue
    const shown = lit => page.evaluate(lit => {
            const g = hc.app.game, V = hc.view, c = g.getPlayerCore();
            if (g.pieces.size === 1) {
                g.world.board.delete(g.key(c.x, c.y));
                [c.x, c.y] = [1, 0];
                g.world.board.set(g.key(1, 0), c.id);
                for (const [x, y] of [[-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) g.addPiece('core', 'player', x, y, null, 'human');
            }
            [...g.pieces.values()].forEach((p, i) => {
                p.inventory.items = [];
                if (i >= lit) return;
                const it = g.makeItem('lantern');
                g.addItem(it, g.makeItem('oil', 500), true);
                p.inventory.items.push(Object.assign(it, {equipped:true, at:{hold:1}}));
            });
            g.relight();
            g.gameMap.light = 0.3;
            g.piecesMoved();
            g.world.changed();
            V.follow(false);
            V.panTo(...hc.hex.center(0, 0), false, 60);
            V.stopPan();
            V.hover = null;
            V.draw();
            V.render(1000);
            V.render(1000);
            return [[0, 0], [2, -1], [5, 0]].map(([x, y]) => {
                // (Off its middle: there's a cross on (0, 0)'s)
                const [sx, sy] = V.cellCenter(x, y), [r, green, b] = V.ctx.getImageData(Math.round((sx + 10) * V.dpr), Math.round((sy - 14) * V.dpr), 1, 1).data;
                return {bright:r + green + b, warm:r - b};
            });
        }, lit),
        none = await shown(0), one = await shown(1), three = await shown(3), six = await shown(6);
    none.forEach((dark, i) => {
        expect(one[i].bright).toBeGreaterThan(dark.bright + 40);
        // (A hair less off to one side, maybe: each one's haze is thinned all over, by how much
        // of the others' there is over its middle)
        for (const more of [three[i], six[i]]) {
            expect(more.bright).toBeGreaterThan(one[i].bright - 15);
            expect(more.bright).toBeLessThan(1.4 * one[i].bright);
            expect(more.warm).toBeGreaterThan(one[i].warm - 5);
        }
    });
    expect(six[0].bright).toBeGreaterThan(one[0].bright + 20);
});

test('in the Inventory, a lantern lights the hexes, not the dialog round them', {tag:'@webgl'}, async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    // How bright the Inventory's hexes are drawn on black, on the one to the east, and past it
    const drawn = lit => page.evaluate(lit => {
            const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), own = document.createElement('canvas'), size = 60;
            c.inventory.items = [];
            if (lit) {
                const it = g.makeItem('lantern');
                g.addItem(it, g.makeItem('oil', 500), true);
                c.inventory.items.push(Object.assign(it, {equipped:true, at:{hold:1}}));
            }
            g.relight();
            g.gameMap.light = 0.3;
            g.world.changed();
            own.width = own.height = 400;
            const ctx = own.getContext('2d');
            ctx.fillRect(0, 0, 400, 400);
            ctx.translate(200 - V.W / 2, 200 - V.H / 2);
            V.renderCells(ctx, {x:0, y:0, cells:[[0, 0], ...g.neighbors(0, 0)].map(([x, y]) => ({x, y})), size, dpr:1});
            return [1, 2].map(n => ctx.getImageData(200 + n * size, 200, 1, 1).data.slice(0, 3).reduce((a, b) => a + b));
        }, lit),
        dark = await drawn(false), lit = await drawn(true);
    expect(lit[0]).toBeGreaterThan(dark[0] + 100);
    expect([dark[1], lit[1]]).toEqual([0, 0]);
});

test('lava isn\'t dark itself, and lights what\'s round it, less further off', {tag:'@webgl'}, async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const at = [[4, 0], [6, 0], [-6, 0]],
        // (So much of it that it covers its cell)
        pour = () => page.evaluate(() => {
            const g = hc.app.game;
            for (const {x, y} of hc.hex.disk(4, 0, 1)) {
                g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:{lava:50000}, still:true, top:0}));
            }
        }),
        before = await bright(page, at, {light:0.4});
    await pour();
    const day = await bright(page, at), dark = await bright(page, at, {light:0.4});
    expect(Math.abs(dark[0] - day[0])).toBeLessThan(6);
    expect(dark[1]).toBeGreaterThan(before[1] + 30);
    expect(dark[2]).toBe(before[2]);
});

test('every map\'s light is from 0 to 1, the town\'s all the sky\'s', () => {
    for (const {id} of readData('init.json5', {real:true}).maps) {
        const {light = 1} = readData('gamemap/' + id + '.json5', {real:true});
        expect(light, id).toBeGreaterThanOrEqual(0);
        expect(light, id).toBeLessThanOrEqual(1);
        if (id === 'town') expect(light).toBe(1);
    }
});

test('a brazier glows; a fixture\'s glow can be steady', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await putFixture(page, 2, 0, 'brazier');
    await putFixture(page, 3, 0, 'font');
    await putFixture(page, 4, 0, 'choking_puffball');
    const r = await page.evaluate(() => [2, 3, 4].map(x => {
        const g = hc.app.game, glow = g.glowOf(g.fixtureAt(x, 0));
        return glow && glow.steady;
    }));
    expect(r).toEqual([false, true, null]);
});

test('a piece\'s token stands as tall as it is, leaning away from the middle of the view, lower prone; the pointer finds the piece on all of it', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, out = {},
            token = p => {
                const {x, y, r, fx, fy, fr} = V.tokens.find(q => q.p === p);
                return {x, y, r, fx, fy, fr, lean:Math.hypot(x - fx, y - fy)};
            },
            show = () => {
                g.world.changed();
                V.render(1000);
            };
        V.follow(false);
        V.panTo(...hc.hex.center(0, 0), false, 60);
        V.stopPan();
        const ogre = g.addPiece('core', 'enemy', 7, 0, null, 'ogre'), kobold = g.addPiece('core', 'enemy', -7, 0, null, 'kobold');
        g.piecesMoved();
        show();
        const a = token(ogre), b = token(kobold);
        out.heights = [g.heightOf(ogre), g.heightOf(kobold)];
        out.leans = [a.lean, b.lean];
        out.away = [a.x > a.fx, b.x < b.fx, a.r > a.fr];
        // (Its foot's in the middle of its cell; its top reaches over the next one)
        const [cx, cy] = V.cellCenter(7, 0);
        out.foot = [a.fx - cx, a.fy - cy].map(Math.abs);
        out.found = [[a.x + a.r * 0.9, a.y], [(a.x + a.fx) / 2, a.y], [a.fx, a.fy]].map(p => V.cellAt(...p)).map(c => [c.x, c.y]);
        out.past = V.tokenAt(a.x + a.r + 2, a.y);
        g.goProne(ogre);
        show();
        out.prone = token(ogre).lean;
        return out;
    });
    expect(r.heights[0]).toBeGreaterThan(r.heights[1]);
    expect(r.leans[0]).toBeGreaterThan(2 * r.leans[1]);
    expect(r.away).toEqual([true, true, true]);
    for (const d of r.foot) expect(d).toBeLessThan(0.5);
    expect(r.found).toEqual([[7, 0], [7, 0], [7, 0]]);
    expect(r.past).toBe(null);
    expect(r.prone).toBeLessThan(r.leans[0] / 2);
});

test('the pointer finds the cell, not a piece still drawn where it was, or on its way (Maynard, 12-22: a click after a swap chose the wrong one)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), out = {},
            // The cell found at the middle of each of these
            found = cells => cells.map(q => V.cellAt(...V.cellCenter(...q))).map(q => [q.x, q.y]),
            both = [[0, 0], [1, 0]];
        g.setGold(100);
        g.playerPlace(1, 0, c);
        g.playerWait();
        V.follow(false);
        V.panTo(...hc.hex.center(0, 0), false, 60);
        V.stopPan();
        V.render(performance.now());
        out.before = found(both);
        hc.cfg.ANIM.on = true;
        g.motions = [];
        out.swapped = g.playerSwap(c, g.pieceAt(1, 0));
        // Not drawn again yet; then half way
        out.stale = found(both);
        const m = g.motions[0];
        out.moving = !!m;
        if (m) V.render(m.t0 + m.dur / 2);
        out.half = found(both);
        V.render(performance.now() + 60000);
        out.after = found(both);
        return out;
    });
    const cells = [[0, 0], [1, 0]];
    expect(r).toEqual({before:cells, swapped:true, stale:cells, moving:true, half:cells, after:cells});
});
