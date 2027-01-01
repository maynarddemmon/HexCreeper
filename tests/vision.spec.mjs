import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, putFixture, steepPerspective} from './helpers.mjs';

test.describe('fog of war', () => {
    test.beforeEach(async ({page}) => {
        await startGame(page);
        await clearBoard(page);
    });
    
    test('cells within the vision radius are in sight', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, sight = g.cellsInSight(), R = g.visionOf(g.getPlayerCore());
            return {edge:sight.has(hc.cellKey(R, 0)), beyond:sight.has(hc.cellKey(R + 1, 0)),
                count:sight.size === 3*R*R + 3*R + 1};
        });
        expect(r).toEqual({edge:true, beyond:false, count:true});
    });
    
    test('walls block sight but can be seen themselves', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, solid = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y));
            for (let y = -3; y <= 3; y++) solid(2, y);
            const sight = g.cellsInSight();
            return {wall:sight.has(hc.cellKey(2, 0)), behind:sight.has(hc.cellKey(3, 0)),
                farBehind:sight.has(hc.cellKey(6, 0)), beside:sight.has(hc.cellKey(0, 3))};
        });
        expect(r).toEqual({wall:true, behind:false, farBehind:false, beside:true});
    });
    
    test('holes don\'t block sight', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game;
            for (let y = -3; y <= 3; y++) g.gameMap.terrain.set(g.key(2, y), g.makeHole(2, y));
            const sight = g.cellsInSight();
            return {hole:sight.has(hc.cellKey(2, 0)), behind:sight.has(hc.cellKey(3, 0)),
                farBehind:sight.has(hc.cellKey(6, 0))};
        });
        expect(r).toEqual({hole:true, behind:true, farBehind:true});
    });
    
    test('a line along an edge is blocked only when both cells beside it are solid', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, solid = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y)),
                target = {x:2, y:-1}; // the line from (0,0) runs between (1,-1) and (1,0)
            solid(1, -1);
            const one = g.canSee(g.getPlayerCore(), target);
            solid(1, 0);
            return {one, both:g.canSee(g.getPlayerCore(), target)};
        });
        expect(r).toEqual({one:true, both:false});
    });
    
    test('cells stay seen once in sight', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game;
            g.cellsInSight();
            hc.app.game.gameMap.rules.visionRadius = '1';
            return {inSight:g.cellsInSight().has(hc.cellKey(3, 0)), seen:g.gameMap.seenCells.has(hc.cellKey(3,
                0)), neverSeen:g.gameMap.seenCells.has(hc.cellKey(13, 0))};
        });
        expect(r).toEqual({inSight:false, seen:true, neverSeen:false});
    });
    
    test('a squad you can see but that\'s off the board has a red arrow at the edge, pointing at its leader', {tag:'@webgl'}, async ({page}) => {
        // The canvas's color where the arrow for cell (x, y) goes: at the edge of the
        // board (below the header, which lies over it), 22px in, towards it
        // from the middle (see Render.js).
        // (Drawn first, and with no pan going on, so the arrow is where it's looked for.)
        const arrowColor = (x, y) => page.evaluate(([x, y]) => {
            const V = hc.view, {HEADER_HEIGHT} = hc.cfg;
            V.stopPan();
            V.render(performance.now());
            const [sx, sy] = V.cellCenter(x, y), pad = 22,
                ax = Math.min(V.W - pad, Math.max(pad, sx)),
                ay = Math.min(V.H - pad, Math.max(HEADER_HEIGHT + pad, sy));
            return [...V.canvas.getContext('2d').getImageData(Math.round(ax * V.dpr), Math.round(ay * V.dpr), 1, 1).data].join();
        }, [x, y]);
        const RED = '255,51,51,255';
        // Zoomed in, so a cell 6 away is off the board, but in sight.
        await page.evaluate(() => {
            const g = hc.app.game;
            hc.view.cam.size = hc.view.W / 6;
            hc.app.centerOn(false);
            const lead = g.addPiece('core', 'enemy', 6, 0);
            g.addPiece('core', 'enemy', 7, 0, lead.id);
            g.recomputeRanks();
        });
        expect(await page.evaluate(() => [hc.app.game.inSight(6, 0), hc.view.cellCenter(6, 0)[0] > hc.view.W])).toEqual([true, true]);
        expect(await arrowColor(6, 0)).toBe(RED);
        // Not once a piece of it is on the board,
        await page.evaluate(() => {
            const g = hc.app.game, kid = g.pieceAt(7, 0);
            g.removePiece(kid);
            g.addPiece('core', 'enemy', 1, 0, g.pieceAt(6, 0).id);
        });
        expect(await arrowColor(6, 0)).not.toBe(RED);
        // nor for a squad out of sight.
        await page.evaluate(() => {
            const g = hc.app.game;
            for (const e of g.piecesOf('enemy')) g.removePiece(e);
            g.addPiece('core', 'enemy', 0, -40);
        });
        expect(await arrowColor(0, -40)).not.toBe(RED);
        // Above the board, the arrow is under the header; and a squad behind the header
        // is off the board.
        await page.evaluate(() => {
            const g = hc.app.game;
            for (const e of g.piecesOf('enemy')) g.removePiece(e);
            g.addPiece('core', 'enemy', 2, -4);
        });
        expect(await page.evaluate(() => hc.view.cellCenter(2, -4)[1] < 0)).toBe(true);
        expect(await arrowColor(2, -4)).toBe(RED);
        const behind = await page.evaluate(() => {
            const g = hc.app.game, V = hc.view;
            for (const e of g.piecesOf('enemy')) g.removePiece(e);
            g.addPiece('core', 'enemy', 1, -2);
            // The camera moved down until the piece is half way up the header.
            V.cam.y += (V.cellCenter(1, -2)[1] - hc.cfg.HEADER_HEIGHT / 2) / V.cam.size;
            return [V.cellCenter(1, -2)[1], hc.cfg.HEADER_HEIGHT / 2];
        });
        expect(behind[0]).toBeCloseTo(behind[1], 0);
        expect(await page.evaluate(() => hc.app.game.inSight(1, -2))).toBe(true);
        expect(await arrowColor(1, -2)).toBe(RED);
    });
    
    test('an enemy\'s link to a piece out of sight shows as a stub, either way round', {tag:'@webgl'}, async ({page}) => {
        // The canvas's color a third of the way from the cell (x, y) to (x + 1, y)
        const colorAt = async (x, y) => {
            const [ax, ay] = await cellOnPage(page, x, y), [bx, by] = await cellOnPage(page, x + 1, y);
            return page.evaluate(([px, py]) => {
                const c = hc.view.canvas, r = c.getBoundingClientRect(), dpr = hc.view.dpr;
                return [...c.getContext('2d').getImageData(Math.round((px - r.left) * dpr), Math.round((py - r.top) * dpr), 1, 1).data].join();
            }, [ax + (bx - ax) / 3, ay + (by - ay) / 3]);
        };
        await page.evaluate(() => {
            hc.app.game.gameMap.rules.visionRadius = '3';
            hc.app.centerOn(false);
        });
        const floor = await colorAt(3, 0);
        // An enemy at the edge of sight, linked to one beyond it; then the other way round.
        for (const [child, parent] of [[3, 4], [4, 3]]) {
            await page.evaluate(([cx, px]) => {
                const g = hc.app.game;
                for (const e of g.piecesOf('enemy')) g.removePiece(e);
                const par = g.addPiece('core', 'enemy', px, 0);
                g.addPiece('core', 'enemy', cx, 0, par.id);
                g.recomputeRanks();
                hc.view.draw();
            }, [child, parent]);
            await expect.poll(() => colorAt(3, 0)).not.toBe(floor);
        }
    });
});

test('once the game is over, every cell seen is in sight, and every enemy shows', async ({page}) => {
    await startGame(page);
    const before = await page.evaluate(() => {
        const g = hc.app.game, sight = g.cellsInSight();
        g.addPiece('core', 'enemy', 30, 0);
        g.gameMap.seenCells.add(hc.cellKey(40, 0));
        return [sight.has(hc.cellKey(40, 0)), sight.has(hc.cellKey(30, 0)), g.gameMap.seenCells.has(hc.cellKey(30, 0))];
    });
    expect(before).toEqual([false, false, false]);
    await page.evaluate(() => {hc.app.game.damage(hc.app.game.getPlayerCore(), 999, null);});
    expect(await page.evaluate(() => {
        const sight = hc.app.game.cellsInSight();
        return [sight.has(hc.cellKey(40, 0)), sight.has(hc.cellKey(30, 0))];
    })).toEqual([true, false]);
});

test('a map sets the vision radius; fog of war can be turned off in hc.cfg', async ({page}) => {
    await startGame(page);
    await clearBoard(page); // so no random solid tile blocks the cells checked below
    expect(await page.evaluate(() => {
        hc.app.game.gameMap.rules.visionRadius = '5';
        return hc.app.game.cellsInSight().has(hc.cellKey(5, 0)) && !hc.app.game.cellsInSight().has(hc.cellKey(6, 0));
    })).toBe(true);
    expect(await page.evaluate(() => {
        hc.cfg.VISION.fog = false;
        return hc.app.game.cellsInSight();
    })).toBe(null);
});

test('grid lines round open ground show only in sight, and none zoomed out past GRID_MIN_SIZE', {tag:'@webgl'}, async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // The color on the line between cells (20, 0) and (21, 0), seen once (in the middle of the
    // view, on the middle of a pixel), and a little way into (20, 0)
    const colors = (size, fog) => page.evaluate(([size, fog]) => {
        const g = hc.app.game, V = hc.view, [wx, wy] = hc.hex.center(20, 0);
        for (const {x, y} of hc.hex.disk(20, 0, 3)) g.gameMap.seenCells.add(g.key(x, y));
        g.gameMap.tileGenerator.visitedQuads?.clear();
        hc.cfg.VISION.fog = fog;
        V.panTo(wx + 0.5 - 0.5 / size, wy, false, size);
        V.render(performance.now());
        const at = sx => [...V.ctx.getImageData(Math.floor(sx * V.dpr), Math.floor(V.H / 2 * V.dpr), 1, 1).data.slice(0, 3)];
        return {line:at(V.W / 2 + 0.5), inside:at(V.W / 2 + 0.5 - 0.25 * size)};
    }, [size, fog]);
    const grid = await page.evaluate(() => {
            const c = document.createElement('canvas').getContext('2d');
            c.fillStyle = getComputedStyle(document.documentElement).getPropertyValue('--grid').trim();
            c.fillRect(0, 0, 1, 1);
            return [...c.getImageData(0, 0, 1, 1).data.slice(0, 3)];
        }),
        near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 3),
        min = await page.evaluate(() => hc.cfg.GRID_MIN_SIZE);
    expect(min).toBe(12);
    const lit = await colors(40, false), dimmed = await colors(40, true), far = await colors(min - 2, false);
    expect([near(lit.line, grid), near(lit.inside, grid)]).toEqual([true, false]);
    expect(near(dimmed.line, dimmed.inside)).toBe(true);
    expect(near(far.line, far.inside)).toBe(true);
});

test('out of sight, a feature is dimmed all over, its outline too, where it leans past its cell in perspective', {tag:'@webgl'}, async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await steepPerspective(page);
    await putFixture(page, 14, 0, 'stalagmite');
    // (A point on its middle, most of the way up, off to the side of the view: past its
    // cell. How light it is there, and the lightest round its top (its edge, a light
    // ring), with fog of war (seen, out of sight), then without.)
    const shaft = fog => page.evaluate(fog => {
        const g = hc.app.game, V = hc.view;
        hc.cfg.VISION.fog = fog;
        g.fixtureType(g.gameMap.fixtures.get(g.key(14, 0))).height = 5; // (tall, to lean far)
        for (const q of hc.hex.disk(0, 0, 16)) g.gameMap.seenCells.add(g.key(q.x, q.y));
        V.stopPan();
        V.cam.size = 55;
        [V.cam.x, V.cam.y] = hc.hex.center(9, -2);
        V.render(performance.now());
        const [wx, wy] = hc.hex.center(14, 0), z0 = V.cellZ(14, 0),
            [sx, sy] = V.worldToScreen(wx, wy, z0 + 0.8 * (Math.min(z0 + 5, V.cutZ()) - z0)),
            [cx, cy] = V.cellCenter(14, 0),
            ctx = V.canvas.getContext('2d'),
            [r, gr, b] = ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data,
            zt = Math.min(z0 + 5, V.cutZ()),
            [tx, ty] = V.worldToScreen(wx, wy, zt),
            half = Math.ceil(Math.hypot(...V.worldToScreen(wx + 0.6, wy, zt).map((v, i) => v - [tx, ty][i])) * V.dpr),
            box = ctx.getImageData(Math.round(tx * V.dpr) - half, Math.round(ty * V.dpr) - half, 2 * half, 2 * half).data;
        let ring = 0;
        for (let i = 0; i < box.length; i += 4) ring = Math.max(ring, box[i] + box[i + 1] + box[i + 2]);
        return {past:Math.hypot(sx - cx, sy - cy) > V.cam.size, inSight:g.cellsInSight()?.has(hc.cellKey(14, 0)) ?? true,
            light:r + gr + b, ring};
    }, fog);
    const dim = await shaft(true), lit = await shaft(false);
    expect([dim.past, dim.inSight]).toEqual([true, false]);
    expect(dim.light).toBeLessThan(0.6 * lit.light);
    expect(dim.ring).toBeLessThan(0.6 * lit.ring);
});

test('a white arrow at the edge points to the map\'s origin while it\'s off the board', {tag:'@webgl'}, async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const colorAt = (x, y) => page.evaluate(([x, y]) => {
        const V = hc.view, {HEADER_HEIGHT} = hc.cfg;
        V.stopPan();
        V.render(performance.now());
        const [sx, sy] = V.cellCenter(x, y), pad = 22,
            ax = Math.min(V.W - pad, Math.max(pad, sx)),
            ay = Math.min(V.H - pad, Math.max(HEADER_HEIGHT + pad, sy));
        return [...V.canvas.getContext('2d').getImageData(Math.round(ax * V.dpr), Math.round(ay * V.dpr), 1, 1).data].join();
    }, [x, y]);
    const WHITE = '255,255,255,255';
    expect(await colorAt(0, 0)).not.toBe(WHITE);    // (on the board: none)
    // The core, and the camera, far to the east: the origin's off the board to the west.
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.board.delete(g.key(c.x, c.y));
        c.x = 60;
        g.gameMap.board.set(g.key(c.x, c.y), c.id);
        hc.app.centerOn(false);
    });
    expect(await page.evaluate(() => hc.view.cellCenter(0, 0)[0] < 0)).toBe(true);
    expect(await colorAt(0, 0)).toBe(WHITE);
});

test('an edge arrow says how far, in hexes, what it points at is from the board', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const V = hc.view;
        V.stopPan();
        // The board's right edge runs through a cell; one 5 cells further east is 5 away.
        const [, cy] = V.cellCenter(0, 0),
            edge = V.cellAt(V.W - 1, cy),
            far = {x:edge.x + 5, y:edge.y},
            [sx, sy] = V.cellCenter(far.x, far.y);
        return [sx > V.W, V.edgeDistance(far, sx, sy)];
    });
    expect(r[0]).toBe(true);
    expect(Math.abs(r[1] - 5)).toBeLessThanOrEqual(1);
});

test('how far a piece sees is the visionRadius rule\'s, of its stats (at least 1), each its own', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            p = g.addPiece('core', 'player', -40, 0);
        g.gameMap.rules.visionRadius = '1 + Math.floor(4 * (wis / 3))';
        c.stats.wis = 10;
        p.stats.wis = 4;
        const out = [g.visionOf(c), g.visionOf(p)],
            sight = g.cellsInSight();
        out.push(sight.has(hc.cellKey(14, 0)), sight.has(hc.cellKey(15, 0)), sight.has(hc.cellKey(-34, 0)),
            sight.has(hc.cellKey(-33, 0)));
        g.gameMap.rules.visionRadius = '0';
        out.push(g.visionOf(c));
        return out;
    });
    expect(r).toEqual([14, 6, true, false, true, false, 1]);
});

test('a piece\'s vision radius is remembered till its level, stats, needs or the rule change', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.visionRadius = '1 + Math.floor(4 * (wis / 3))';
        c.stats.wis = 10;
        out.push(g.visionOf(c));
        c.stats.wis = 4;
        out.push(g.visionOf(c));
        c.level = 3;
        g.gameMap.rules.visionRadius = '2 + level';
        out.push(g.visionOf(c));
        return out;
    });
    expect(r).toEqual([14, 6, 5]);
});

test('what your pieces see is worked out again only for those it may have changed for, and is as it is worked out afresh', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), kid = g.addFollower(c, 0, 2, {species:'human', backgrounds:['reaver']}), {terrain} = g.gameMap,
            set = (x, y, t) => terrain.set(g.key(x, y), t), out = {looked:[], same:[]};
        // (How many of them it's worked out for, each time something's done; and whether a game
        // loaded from this one, which has nothing kept, sees the same)
        const {seenFrom} = g;
        let n = 0;
        g.seenFrom = function(...args) {
            n++;
            return seenFrom.apply(this, args);
        };
        const look = (did, does) => {
            n = 0;
            does();
            const sight = g.cellsInSight(), copy = new hc.Game();
            g.cellsInSight();
            out.looked.push([did, n]);
            copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
            const afresh = copy.cellsInSight();
            out.same.push(sight.size === afresh.size && [...afresh].every(k => sight.has(k)) && sight.size > 50);
        };
        look('a wall', () => {
            for (let y = -6; y <= 6; y++) if (y) set(3, y, g.makeWall(3, y));
        });
        look('one moved', () => g.applyMoves(kid, [[kid.id, 1, 2]]));
        look('blood spilled', () => g.addToMix(4, 0, {blood:200}));
        look('walled up', () => set(3, 0, g.makeWall(3, 0)));
        look('a wall gone', () => set(3, 2, g.makeTerrain(3, 2, {top:2})));
        look('smoke', () => g.addGas(2, 1, 'smoke', 90));
        look('nothing but done', () => g.relight());
        look('a turn gone by', () => {g.turn++;});
        look('one asleep', () => c.effects.push({id:'sleeping', turns:5}));
        return {...out, fog:hc.cfg.VISION.fog};
    });
    expect(r.fog).toBe(true);
    expect(r.same).toEqual(r.same.map(() => true));
    expect(r.looked).toEqual([['a wall', 2], ['one moved', 1], ['blood spilled', 0], ['walled up', 2], ['a wall gone', 2], ['smoke', 2],
        ['nothing but done', 0], ['a turn gone by', 0], ['one asleep', 0]]);
});
