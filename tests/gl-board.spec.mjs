// The WebGL board (see js/hc/view/RenderGL.js: Maynard, 12-21; the only way the board's
// drawn since 12-22): the pointer finds what it draws, and it does what it can without WebGL.
import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

const start = async (page, map) => {
    await page.setViewportSize({width:1000, height:700});
    await startGame(page, {realData:true, webgl:true});
    await page.evaluate(map => new Promise(done => hc.maps.loadMap(map, m => {
        hc.app.startMap(m, 3, null);
        hc.view.follow(false);
        done();
    })), map);
    await page.waitForTimeout(300);
    // (Whether there's WebGL here at all)
    return page.evaluate(() => hc.glBoard.on());
};

test('without WebGL2 the board says so, the pieces are drawn, and the pointer finds the cells all the same', async ({page}) => {
    await page.setViewportSize({width:1000, height:700});
    await startGame(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), said = [], {fillText} = V.ctx;
        V.ctx.fillText = function(text, ...at) {
            said.push(text);
            fillText.call(this, text, ...at);
        };
        V.render(performance.now());
        V.ctx.fillText = fillText;
        const [sx, sy] = V.cellCenter(c.x, c.y), at = V.cellAt(sx, sy), next = V.cellAt(...V.cellCenter(c.x + 2, c.y));
        return {on:hc.glBoard.on(), said:said.some(text => text.includes('WebGL2')), core:g.key(at.x, at.y) === g.key(c.x, c.y), next:next.x === c.x + 2 && next.y === c.y};
    });
    expect(r).toEqual({on:false, said:true, core:true, next:true});
});

for (const map of ['caverns_1', 'caverns_2', 'town']) {
    test(`${map}: the pointer finds the cell that's drawn there`, async ({page}) => {
        const has = await start(page, map);
        test.skip(!has, 'no WebGL2');
        const r = await page.evaluate(() => {
            const V = hc.view, g = hc.app.game, {pick} = hc.glBoard, out = {},
                // (Each cell red, green or blue, so none next to each other are the same)
                TINTS = ['#f00', '#0f0', '#00f'], tintOf = ({x, y}) => (((x - y) % 3) + 3) % 3,
                {drawScene} = hc.glBoard,
                points = [];
            for (let y = 60; y < 690; y += 13) for (let x = 5; x < 1000; x += 13) points.push([x, y]);
            // Only the terrain and what stands on it, marked so
            for (const p of g.allPiecesOf('enemy')) g.removePiece(p);
            hc.cfg.SHADOW.on = false;
            // (In plain light: a side in a warm one would look like a red mark)
            for (const m of g.world.maps) if (m) Object.assign(m, {tint:[1, 1, 1], daylight:false});
            let data = null;
            hc.glBoard.drawScene = (now, windows) => {
                for (const k of g.gameMap.seenCells) {
                    const [x, y] = hc.keyCell(k);
                    V.marks.set(k, [[TINTS[tintOf({x, y})], 1, 0]]);
                }
                for (const q of hc.hex.disk(...Object.values(hc.hex.cellAtWorld(V.cam.x, V.cam.y)), 40)) {
                    V.marks.set(g.key(q.x, q.y), [[TINTS[tintOf(q)], 1, 0]]);
                }
                const drew = drawScene(now, windows);
                data = V.ctx.getImageData(0, 0, V.canvas.width, V.canvas.height);
                return drew;
            };
            for (const fog of [true, false]) {
                hc.cfg.VISION.fog = fog;
                V.stopPan();
                g.world.changed();
                for (let i = 0; i < 2; i++) {
                    V.asked = true;
                    V.render(performance.now());
                }
                let of = 0, off = 0;
                for (const [x, y] of points) {
                    const at = pick(x, y);
                    if (!at) continue;
                    const i = 4 * (Math.round(y * V.dpr) * data.width + Math.round(x * V.dpr)), rgb = [...data.data.slice(i, i + 3)],
                        most = Math.max(...rgb), tint = rgb.indexOf(most);
                    // (What's drawn flat on a cell, or lit nearly white, isn't its mark's color)
                    if (most < 20 || rgb.filter(v => v > most * 0.8).length > 1) continue;
                    of++;
                    if (tint !== tintOf(at)) off++;
                }
                out[fog] = {of, off:off / of};
            }
            return out;
        });
        for (const {of, off} of Object.values(r)) {
            expect(of).toBeGreaterThan(200);
            // (One off at a border: the side of a column there is a pixel wide)
            expect(off).toBeLessThan(0.03);
        }
    });
}

test('panning only moves the camera, with a bridge in view too; a change to the world makes the scene again', async ({page}) => {
    const has = await start(page, 'town');
    test.skip(!has, 'no WebGL2');
    const r = await page.evaluate(() => {
        const V = hc.view, {scene} = hc.glBoard, out = [], g = hc.app.game, c = g.getPlayerCore(),
            k = g.world.bridges.byId.get('town/undercroft').cells[0],
            frame = () => {V.render(performance.now()); return scene.builds;};
        // (In front of the stair's door, unbarred and open, what's through the bridge seen)
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        g.gameMap.board.delete(g.key(c.x, c.y));
        Object.assign(c, {x:k.x - 2, y:k.y});
        g.gameMap.board.set(g.key(c.x, c.y), c.id);
        g.piecesMoved();
        g.fixtureAt(k.x - 1, k.y).state.barred = false;
        c.ap = 900;
        g.playerAct(c, k.x - 1, k.y);
        g.motions = [];
        V.panTo(...hc.hex.center(c.x, c.y), false, 60);
        V.stopPan();
        frame();
        const first = frame();
        for (let i = 1; i < 4; i++) {
            V.cam.x += 0.3;
            V.again();
            out.push(frame() - first);
        }
        g.world.changed();
        out.push(frame() - first);
        return {out, through:scene.portal.size > 0};
    });
    expect(r).toEqual({out:[0, 0, 0, 1], through:true});
});

test('coins and debris on the ground stand up in the scene; icons lie flat on it', async ({page}) => {
    const has = await start(page, 'caverns_1');
    test.skip(!has, 'no WebGL2');
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), {scene} = hc.glBoard, out = {},
            lay = (...kinds) => {
                const at = g.groundAt(c.x + 1, c.y, true);
                at.inventory.items.length = 0;
                for (const [kind, n] of kinds) at.inventory.items.push(g.makeItem(kind, n));
                V.asked = true;
                V.render(performance.now());
                V.asked = true;
                V.render(performance.now());
                return scene.lines;
            };
        V.stopPan();
        const none = lay(['dagger', 1]),
            // (What its tile was last drawn from: a new list each time it's drawn)
            drawn = () => hc.glBoard.tiles.at.get('lies' + hc.cellKey(c.x + 1, c.y)).same;
        out.coins = lay(['gold_coin', 20]) - none;
        const was = drawn(), {builds} = scene;
        out.again = lay(['gold_coin', 20]) - none;
        out.kept = drawn() === was && scene.builds > builds;
        out.rock = lay(['rock', 1]) - none;
        out.anew = drawn() !== was;
        return out;
    });
    // (Six points a line: a cylinder of 24 sides has 3 a side; a pyramid has 6. The scene made
    // again with the same there, its tile's not drawn again)
    expect(r).toEqual({coins:24 * 3 * 6, again:24 * 3 * 6, kept:true, rock:6 * 6, anew:true});
});

test('without its context the board waits for it, then draws again; if drawing goes wrong, it says so, once, and goes on when it can', async ({page}) => {
    const has = await start(page, 'caverns_1'), errors = [];
    test.skip(!has, 'no WebGL2');
    page.on('console', msg => {if (msg.type() === 'error') errors.push(msg.text());});
    const drawn = () => page.evaluate(() => {
        // (Whether the cell 2 from the core, past those it can step to, highlighted all the
        // same, is drawn: not the fog's color; and its own found)
        const V = hc.view, c = hc.app.game.getPlayerCore(), at = (x, y) => [...V.ctx.getImageData(Math.round(x * V.dpr), Math.round(y * V.dpr), 1, 1).data].join();
        V.panTo(...hc.hex.center(c.x, c.y), false, 60);
        V.stopPan();
        V.render(performance.now());
        V.render(performance.now());
        const [x, y] = V.cellCenter(c.x, c.y), found = V.cellAt(x, y);
        return {gl:hc.glBoard.on(), floor:at(x + 120, y + 8) !== at(3, V.H - 60), found:found.x === c.x && found.y === c.y};
    });
    expect(await drawn()).toEqual({gl:true, floor:true, found:true});
    // Lost, then given back
    await page.evaluate(() => {
        window.lose = hc.glBoard.state.it.gl.getExtension('WEBGL_lose_context');
        window.lose.loseContext();
    });
    await expect.poll(() => page.evaluate(() => hc.glBoard.on())).toBe(false);
    expect(await drawn()).toEqual({gl:false, floor:false, found:true});
    await page.evaluate(() => window.lose.restoreContext());
    await expect.poll(() => page.evaluate(() => hc.glBoard.on())).toBe(true);
    expect(await drawn()).toEqual({gl:true, floor:true, found:true});
    // Going wrong, then right
    expect(errors).toEqual([]);
    await page.evaluate(() => {
        const {gl} = hc.glBoard.state.it;
        gl.drawArraysInstanced = () => {throw new Error('no');};
    });
    expect(await drawn()).toMatchObject({gl:true, floor:false});
    await page.evaluate(() => {delete hc.glBoard.state.it.gl.drawArraysInstanced;});
    expect(await drawn()).toEqual({gl:true, floor:true, found:true});
    expect(errors.length).toBe(1);
});

test('the stair\'s open door is whole where it reaches over the bridge, what\'s through it behind it', async ({page}) => {
    const has = await start(page, 'town');
    test.skip(!has, 'no WebGL2');
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, k = g.world.bridges.byId.get('town/undercroft').cells[0], c = g.getPlayerCore();
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        g.gameMap.board.delete(g.key(c.x, c.y));
        Object.assign(c, {x:k.x - 2, y:k.y});
        g.gameMap.board.set(g.key(c.x, c.y), c.id);
        g.piecesMoved();
        // (A wooden one for the iron one there, barred: its brown's easy to tell from the stone.
        // A step opens it, the next goes into its cell)
        const {facing} = g.fixtureAt(k.x - 1, k.y);
        g.gameMap.fixtures.set(g.key(k.x - 1, k.y), {...g.makeFixture(k.x - 1, k.y, 'town_door'), facing, revealedAt:g.turn});
        g.world.changed();
        for (let i = 0; i < 2; i++) {
            c.ap = 900;
            g.playerAct(c, k.x - 1, k.y);
        }
        const door = g.fixtureAt(k.x - 1, k.y), [wx, wy] = hc.hex.center(k.x - 1, k.y),
            [foot] = hc.renderKit.footprintsOf(door, g.fixtureType(door))[0],
            // (The middle of its top, 85% of the way from its hinge)
            [hx, hy] = [0, 1].map(i => (foot[0][i] + foot[3][i]) / 2), [ex, ey] = [0, 1].map(i => (foot[1][i] + foot[2][i]) / 2),
            [px, py] = [wx + hx + 0.85 * (ex - hx), wy + hy + 0.85 * (ey - hy)];
        g.motions = [];
        V.panTo(wx, wy, false, 120);
        V.stopPan();
        V.render(performance.now());
        const [sx, sy] = V.worldToScreen(px, py, V.cellZ(k.x - 1, k.y) + g.fixtureHeight(door)), at = V.cellAt(sx, sy);
        return {open:!!door.state.open, over:hc.hex.cellAtWorld(px, py).x - k.x, door:at.x === door.x && at.y === door.y,
            color:[...V.ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data].slice(0, 3)};
    });
    expect(r).toMatchObject({open:true, over:0, door:true});
    // (Wood: browner than the stone, or the highlight, there)
    expect(r.color[0] - r.color[2]).toBeGreaterThan(40);
});

test('the Inventory\'s hexes are drawn with WebGL too, and only their scene made again (Maynard, 12-21)', async ({page}) => {
    const has = await start(page, 'caverns_1');
    test.skip(!has, 'no WebGL2');
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), {scene, cells} = hc.glBoard,
            mm = hc.TERRAIN_CELL_AREA * 1000, ring = g.neighbors(c.x, c.y), now = performance.now(),
            lay = (i, opts, kind) => {
                const [x, y] = ring[i];
                g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, opts));
                if (kind) g.gameMap.fixtures.set(g.key(x, y), Object.assign(g.makeFixture(x, y, kind), {revealedAt:0}));
            },
            size = 60, w = 400,
            // Drawn alone in the middle of a canvas, see-through round them
            drawn = () => {
                const cv = document.createElement('canvas'), ctx = cv.getContext('2d');
                cv.width = cv.height = w;
                ctx.translate(w / 2 - V.W / 2, w / 2 - V.H / 2);
                V.renderCells(ctx, {x:c.x, y:c.y, cells:hc.hex.disk(c.x, c.y, 1), size, dpr:1, now});
                return ctx.getImageData(0, 0, w, w).data;
            };
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        for (const {x, y} of hc.hex.disk(c.x, c.y, 9)) {
            g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {}));
            g.gameMap.fixtures.delete(g.key(x, y));
            g.gameMap.seenCells.add(g.key(x, y));
        }
        lay(0, {}, 'chest');
        lay(1, {top:-20});
        lay(2, {mix:{water:50 * mm}});
        lay(3, {mix:{blood:0.5 * mm}});
        lay(4, {}, 'tree');
        g.world.changed();
        V.draw();
        V.render(now);
        V.render(now);
        const builds = scene.builds, was = cells.scene.builds ?? 0, data = drawn(), made = cells.scene.builds - was;
        drawn();
        const again = cells.scene.builds - was - made,
            // (The color in the middle of the hex on the i'th side)
            at = i => {
                const [wx, wy] = hc.hex.center(ring[i][0] - c.x, ring[i][1] - c.y), o = 4 * (Math.round(w / 2 + wy * size) * w + Math.round(w / 2 + wx * size));
                return [...data.slice(o, o + 3)];
            };
        let of = 0;
        for (let i = 0; i < data.length; i += 4) if (data[i + 3] >= 128) of++;
        return {of:of / (7 * Math.sqrt(3) / 2 * size * size), corner:data[3], again, board:scene.builds - builds, made, water:at(2), floor:at(5)};
    });
    // (Seven hexes' worth, and a little for what stands up; the water bluer than the floor)
    expect(r.of).toBeGreaterThan(0.95);
    expect(r.of).toBeLessThan(1.3);
    expect(r.water[2] - r.water[0]).toBeGreaterThan(r.floor[2] - r.floor[0] + 20);
    // (Nothing round them; neither scene made again for nothing)
    expect(r).toMatchObject({corner:0, made:1, again:0, board:0});
});

test('a liquid\'s light and dark edges meet round an outside corner, where its cells run on into each other (Maynard, 12-22: there were gaps)', async ({page}) => {
    const has = await start(page, 'caverns_1');
    test.skip(!has, 'no WebGL2');
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), mm = hc.TERRAIN_CELL_AREA * 1000,
            [x, y] = [c.x + 5, c.y], [wx, wy] = hc.hex.center(x, y), depth = 0.2,
            // How far the color at world point (px, py), on the water, is from open water's
            off = (px, py) => {
                const at = (ax, ay) => {
                        const [sx, sy] = V.worldToScreen(ax, ay, depth);
                        return [...V.ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data];
                    },
                    a = at(px, py), b = at(wx + 1, wy);
                return Math.max(...[0, 1, 2].map(i => Math.abs(a[i] - b[i])));
            },
            draw = () => {
                V.draw();
                V.render(performance.now());
                V.render(performance.now());
                // At each corner of the dry cell, a little out along the edge between the two
                // wet cells there, and to either side of it
                return hc.hex.corners(x, y).flatMap(([ax, ay]) => {
                    const l = Math.hypot(ax - wx, ay - wy), ux = (ax - wx) / l, uy = (ay - wy) / l;
                    return [-1, 1].map(s => off(ax + 0.022 * ux - 0.012 * s * uy, ay + 0.022 * uy + 0.012 * s * ux));
                });
            };
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        for (const q of hc.hex.disk(x, y, 3)) {
            const dry = q.x === x && q.y === y;
            g.gameMap.terrain.set(g.key(q.x, q.y), g.makeTerrain(q.x, q.y, {mix:dry ? null : {water:depth * 1000 * mm}}));
            g.gameMap.fixtures.delete(g.key(q.x, q.y));
            g.gameMap.seenCells.add(g.key(q.x, q.y));
        }
        g.world.changed();
        hc.cfg.SHADOW.on = false;
        hc.cfg.VISION.fog = false;
        g._sightKey = null;
        V.follow(false);
        V.panTo(wx, wy, false, 140);
        V.stopPan();
        return draw();
    });
    expect(r.length).toBe(12);
    expect(Math.min(...r)).toBeGreaterThan(12);
});

test('where a weaker shadow falls on a stronger one, the stronger shows: a tree on a bank makes no part of the bank\'s shadow lighter (Maynard, 12-21)', async ({page}) => {
    const has = await start(page, 'caverns_1');
    test.skip(!has, 'no WebGL2');
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), now = performance.now(),
            [x, y] = [c.x + 3, c.y - 1], [ux, uy] = hc.renderKit.shadowDir(),
            // How light the ground is, at points over the low ground the bank's shadow falls on
            shot = () => {
                g.world.changed();
                V.draw();
                V.render(now);
                V.render(now);
                const {data, width} = V.ctx.getImageData(0, 0, V.canvas.width, V.canvas.height), out = [];
                for (const q of low) {
                    const [cx, cy] = V.cellCenter(q.x, q.y);
                    for (let dx = -36; dx <= 36; dx += 2) {
                        for (let dy = -36; dy <= 36; dy += 2) {
                            const i = 4 * (Math.round((cy + dy) * V.dpr) * width + Math.round((cx + dx) * V.dpr));
                            out.push(data[i] + data[i + 1] + data[i + 2]);
                        }
                    }
                }
                return out;
            },
            low = [];
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        // High ground toward the light, low away from it
        for (const q of hc.hex.disk(x, y, 4)) {
            const [wx, wy] = hc.hex.center(q.x, q.y), [ox, oy] = hc.hex.center(x, y),
                down = (wx - ox) * ux + (wy - oy) * uy > 0.3;
            g.gameMap.terrain.set(g.key(q.x, q.y), g.makeTerrain(q.x, q.y, {top:down ? -20 : 0}));
            g.gameMap.fixtures.delete(g.key(q.x, q.y));
            g.gameMap.seenCells.add(g.key(q.x, q.y));
            if (down && hc.hex.disk(x, y, 2).some(d => d.x === q.x && d.y === q.y)) low.push(q);
        }
        V.follow(false);
        V.panTo(...hc.hex.center(x, y), false, 90);
        V.stopPan();
        const bare = shot();
        g.gameMap.fixtures.set(g.key(x, y), Object.assign(g.makeFixture(x, y, 'tree'), {revealedAt:0}));
        const tree = shot();
        return {
            low:low.length, levels:hc.glBoard.scene.levels.length,
            darker:tree.filter((v, i) => v < bare[i] - 6).length, lighter:tree.filter((v, i) => v > bare[i] + 6).length
        };
    });
    expect(r.low).toBeGreaterThan(3);
    expect(r.levels).toBeGreaterThan(1);
    expect(r.darker).toBeGreaterThan(20);
    expect(r.lighter).toBe(0);
});

test('a fixture on a cell you point at to step there is tinted, not black (Maynard, 12-21)', async ({page}) => {
    const has = await start(page, 'caverns_1');
    test.skip(!has, 'no WebGL2');
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), out = {},
            [x, y] = [c.x + 1, c.y],
            // The color a little off the middle of the cell
            seen = hover => {
                V.hover = hover ? {x, y} : null;
                V.draw();
                V.render(performance.now());
                const [sx, sy] = V.cellCenter(x, y);
                return [...V.ctx.getImageData(Math.round((sx + 5) * V.dpr), Math.round((sy + 6) * V.dpr), 1, 1).data].slice(0, 3);
            },
            apart = (a, b) => Math.max(...a.map((v, i) => Math.abs(v - b[i])));
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {}));
        const f = g.makeFixture(x, y, 'wooden_bridge'), at = g.standingTop(c.x, c.y);
        Object.assign(f, {facing:0, low:at, high:at, revealedAt:0});
        g.gameMap.fixtures.set(g.key(x, y), f);
        g.world.changed();
        c.ap = 900;
        V.follow(false);
        V.panTo(...hc.hex.center(c.x, c.y), false, 120);
        V.stopPan();
        const still = seen(false), hover = seen(true), sum = a => a[0] + a[1] + a[2];
        out.step = g.legalMoves(c).some(m => m.x === x && m.y === y);
        out.tinted = apart(still, hover) > 5;
        out.dark = sum(hover) < sum(still) / 2;
        return {...out, hover, still};
    });
    expect(r).toMatchObject({step:true, tinted:true, dark:false});
});

test('spills that change are drawn as they\'d be afresh, run together or not (Maynard, 12-21: it failed, a cell next to a new one taken as alone)', async ({page}) => {
    const has = await start(page, 'caverns_1');
    test.skip(!has, 'no WebGL2');
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), {tiles} = hc.glBoard,
            mm = hc.TERRAIN_CELL_AREA * 1000, cells = hc.hex.disk(c.x, c.y, 3), now = performance.now(),
            shot = () => {
                V.asked = true;
                V.render(now);
                V.render(now);
                return V.ctx.getImageData(0, 0, V.canvas.width, V.canvas.height).data;
            };
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        V.follow(false);
        V.panTo(...hc.hex.center(c.x, c.y), false, 60);
        V.stopPan();
        let seed = 7, differ = 0;
        const random = () => (seed = seed * 16807 % 2147483647) / 2147483647;
        for (let n = 0; n < 20; n++) {
            for (let i = 0; i < 3; i++) {
                const {x, y} = cells[Math.floor(random() * cells.length)], a = random() * 1.3;
                g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, a < 0.15 ? {} : {mix:{blood:a * mm}}));
            }
            g.world.changed();
            const kept = shot();
            // (All its tiles drawn afresh)
            tiles.px = 0;
            const fresh = shot();
            if (kept.some((v, i) => Math.abs(v - fresh[i]) > 8)) differ++;
        }
        return {on:hc.glBoard.on(), differ};
    });
    expect(r).toEqual({on:true, differ:0});
});

test.describe('on a screen with 2 px to a CSS px', () => {
    test.use({deviceScaleFactor:2});
    
    test('zoomed in, liquids are all drawn: what covers its cell with no tile, and puddles on smaller tiles if there are many (Maynard, 12-21: a river was black)', async ({page}) => {
        const has = await start(page, 'caverns_1');
        test.skip(!has, 'no WebGL2');
        const r = await page.evaluate(() => {
            const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), {scene, tiles} = hc.glBoard,
                // Whether the cells 2 from your core (past those it can step to, tinted) that
                // are on the board, clear of what's over it, are bluish, with mix on each cell
                // within 12
                wet = mix => {
                    for (const {x, y} of hc.hex.disk(c.x, c.y, 12)) {
                        g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix}));
                        g.gameMap.seenCells.add(g.key(x, y));
                    }
                    g.world.changed();
                    V.draw();
                    V.render(performance.now());
                    const near = new Set(hc.hex.disk(c.x, c.y, 1).map(q => g.key(q.x, q.y)));
                    let blue = 0, of = 0;
                    for (const {x, y} of hc.hex.disk(c.x, c.y, 2)) {
                        const [sx, sy] = V.cellCenter(x, y);
                        if (near.has(g.key(x, y)) || sx < 300 || sx > V.W - 60 || sy < 60 || sy > V.H - 60) continue;
                        const [pr, , pb] = V.ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data;
                        of++;
                        if (pb > pr + 15) blue++;
                    }
                    return {all:of > 5 && blue === of, used:[...tiles.at.values()].filter(t => t.used === scene.builds).length, px:tiles.px, over:tiles.over};
                };
            for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
            g.world.fixtures?.clear?.();
            // (By day, with no lantern: its light's a warm one)
            g.gameMap.light = 1;
            c.inventory.items = [];
            V.follow(false);
            V.panTo(...hc.hex.center(c.x, c.y), false, 135);
            V.stopPan();
            const mm = hc.TERRAIN_CELL_AREA * 1000;
            return {river:wet({water:50 * mm}), puddles:wet({water:0.6 * mm}), river2:wet({water:50 * mm})};
        });
        expect(r.river).toMatchObject({all:true, over:false});
        expect(r.river.used).toBeLessThan(20);
        expect(r.puddles).toMatchObject({all:true, over:false});
        expect(r.puddles.used).toBeGreaterThan(64);
        expect(r.puddles.px).toBeLessThan(r.river.px);
        // (And big ones again, once there's room)
        expect(r.river2.px).toBe(r.river.px);
    });
});
