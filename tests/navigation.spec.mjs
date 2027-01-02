import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, cameraStill, putFixture, framing, T} from './helpers.mjs';

// The status line, saying this.
const status = (page, text) => page.getByText(text, {exact:typeof text === 'string'}).filter({visible:true});

// An empty board that stays empty (no more tiles are made), the core selected, the view on it.
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.tileGenerator.piecesMoved = () => {};
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
    });
});

test('a route keeps off solids and harms you know of, and may go through cells you haven\'t seen', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore(), put = (x, y, solid) => g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, solid));
        // A wall across the way east, with a gap at (2, -2) on a harm and one at (2, 2).
        for (let y = -2; y <= 2; y++) put(2, y, 'boulder');
        g.gameMap.terrain.delete(g.key(2, -2));
        g.gameMap.fixtures.set(g.key(2, -2), {...g.makeFixture(2, -2, 'harm'), revealedAt:1}); // known
        g.gameMap.terrain.delete(g.key(2, 2));
        hc.cfg.VISION.fog = false;
        const around = g.routeTo(core, 4, 0),
            walled = (() => {
                put(2, 2, 'boulder');
                put(2, -2, 'boulder');
                for (let y = -3; y >= -12; y--) put(2, y, 'boulder');
                for (let y = 3; y <= 12; y++) put(2, y, 'boulder');
                return g.routeTo(core, 4, 0);
            })(),
            onSolid = g.routeTo(core, 2, 0);
        // With fog: a cell far off you haven't seen can be routed to, through the unknown.
        hc.cfg.VISION.fog = true;
        g.cellsInSight();
        const unseen = g.routeTo(core, 0, 30);
        return {
            around:around?.at(-1), viaGap:around?.some(([x, y]) => x === 2 && y === 2), offHarm:!around?.some(([x, y]) => x === 2 && y === -2),
            walled:walled === null || walled.length > 20, onSolid, unseen:unseen?.at(-1)
        };
    });
    expect(r).toEqual({around:[4, 0], viaGap:true, offHarm:true, walled:true, onSolid:null, unseen:[0, 30]});
});

test('a route goes through your own pieces, which it swaps with, but not enemies', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        hc.cfg.VISION.fog = false;
        g.setGold(1000);
        // A tunnel east from the core, with a piece of its swarm in it.
        for (let x = -2; x <= 6; x++) {
            for (let y = -2; y <= 2; y++) {
                if (y !== 0 || x < 0) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
            }
        }
        g.playerPlace(1, 0, core);
        g.playerWait();
        const through = g.routeTo(core, 4, 0),
            swaps = g.swapTargets(core).length;
        // An enemy blocks it (one too tall to jump).
        g.gameMap.rules.jumpHeight = '0.1';
        g.removePiece(g.pieceAt(1, 0));
        g.addPiece('core', 'enemy', 1, 0);
        return {through:through?.length, swaps, enemy:g.routeTo(core, 4, 0)};
    });
    expect(r).toEqual({through:4, swaps:1, enemy:null});
});

test('exploring heads for the nearest cell you\'ve seen next to one you haven\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        g.cellsInSight();
        const route = g.exploreRoute(core), [x, y] = route.at(-1);
        return {
            seen:g.gameMap.seenCells.has(g.key(x, y)),
            edge:hc.hex.dirs.some(([dx, dy]) => !g.gameMap.seenCells.has(g.key(x + dx, y + dy))),
            steps:route.length === hc.hexDist({x, y}, core)
        };
    });
    expect(r).toEqual({seen:true, edge:true, steps:true});
});

test('Go to: G, then a cell; the piece goes there a step a turn, its swarm following, and stops there', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(-1, 0, core);
        g.playerWait();
        g.selectedId = core.id;
        hc.view.draw();
    });
    await page.keyboard.press('g');
    await expect(status(page, /^Go to: click/)).toBeVisible();
    await page.mouse.click(...await cellOnPage(page, 3, 0));
    await expect(status(page, 'Arrived.')).toBeVisible({timeout:10000});
    expect(await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore(), other = g.piecesOf('player').find(p => p !== core);
        return {core:[core.x, core.y], follows:hc.hexDist(core, other) === 1, turn:g.turn};
    })).toEqual({core:[3, 0], follows:true, turn:5}); // each step ended its turn, both having spent their points
    // Pointing at another cell then says what's there.
    await page.mouse.move(...await cellOnPage(page, 1, -2));
    await expect(status(page, 'Stone floor\nPlain stone.')).toBeVisible();
    await expect(status(page, 'Arrived.')).toHaveCount(0);
});

test('a double click on a cell is Go to there (Maynard, 12-20), the camera following on if it was; not on a cell of your own piece, nor with a menu open', async ({page}) => {
    const at = () => page.evaluate(() => [hc.app.game.getPlayerCore().x, hc.app.game.getPlayerCore().y]);
    await page.evaluate(() => hc.view.follow(true));
    await page.mouse.dblclick(...await cellOnPage(page, 3, 0));
    await expect(status(page, 'Arrived.')).toBeVisible({timeout:10000});
    expect(await at()).toEqual([3, 0]);
    expect(await page.evaluate(() => hc.view.following())).toBe(true);
    // (Not following before: not after)
    await page.evaluate(() => hc.view.follow(false));
    await cameraStill(page);
    await page.mouse.dblclick(...await cellOnPage(page, 3, 2));
    await expect.poll(at, {timeout:10000}).toEqual([3, 2]);
    expect(await page.evaluate(() => hc.view.following())).toBe(false);
    // (On your own piece: its menu; then, its menu open, the first click closes it, and
    // that's all)
    await page.mouse.dblclick(...await cellOnPage(page, 3, 2));
    await page.waitForTimeout(300);
    expect(await at()).toEqual([3, 2]);
    expect(await page.evaluate(() => hc.view.menuOpen)).toBe(true);
    await page.mouse.dblclick(...await cellOnPage(page, 3, -3));
    await page.waitForTimeout(300);
    expect(await at()).toEqual([3, 2]);
    expect(await page.evaluate(() => hc.view.menuOpen)).toBe(false);
});

// A person (nobody in particular) at (x, y), who stays there; page.evaluate's
const personAt = (x, y) => {
    const q = hc.app.game.addPerson(x, y, {name:'Ann', species:'human', backgrounds:['hermit'], level:1});
    hc.view.draw();
    return q.id;
};
const coreAt = page => page.evaluate(() => [hc.app.game.getPlayerCore().x, hc.app.game.getPlayerCore().y]);

test('Go to a cell it can\'t enter goes as near as it can (Maynard, 12-30): a wall, double clicked, the middle of a thicker one, an enemy\'s; there already, it stays', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.enemyAI.takeTurn = () => {};
        const wall = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
        wall(4, 0);
        for (const [x, y] of [[-6, 0], ...g.neighbors(-6, 0)]) wall(x, y);
        g.world.changed();
        hc.view.draw();
    });
    await cameraStill(page);
    // (Once the wall's drawn: a click is on what was last drawn there, see View.cellAt, which
    // for a frame yet is the floor behind it)
    await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
    await page.mouse.dblclick(...await cellOnPage(page, 4, 0));
    await expect(status(page, T('nav-near'))).toBeVisible({timeout:10000});
    expect(await coreAt(page)).toEqual([3, 0]);
    const turn = await page.evaluate(() => {
        hc.app.goTo({x:4, y:0});
        return hc.app.game.turn;
    });
    await page.waitForTimeout(300);
    expect([await coreAt(page), await page.evaluate(() => hc.app.game.turn)]).toEqual([[3, 0], turn]);
    // (The middle of a ring of wall: two off is as near as there is)
    await page.evaluate(() => {hc.app.goTo({x:-6, y:0});});
    await expect.poll(() => coreAt(page), {timeout:10000}).toEqual([-4, 0]);
    await expect(status(page, T('nav-near'))).toBeVisible({timeout:10000});
    // (An enemy in sight as it sets out)
    await page.evaluate(() => {
        hc.app.game.addPiece('core', 'enemy', 0, 0);
        hc.app.goTo({x:0, y:0});
    });
    // (Where it is first: the words of the last trip can be there yet as this one sets out)
    await expect.poll(() => coreAt(page), {timeout:10000}).toEqual([-1, 0]);
    await expect(status(page, T('nav-near'))).toBeVisible({timeout:10000});
    expect(await coreAt(page)).toEqual([-1, 0]);
});

test('Go to isn\'t stopped by somebody on the cell it\'s going to (Maynard, 12-30): gone by the time it\'s there, it arrives; still there, it stops next to them', async ({page}) => {
    await page.evaluate(() => {hc.app.goTo({x:9, y:0});});
    await expect.poll(async () => (await coreAt(page))[0], {timeout:10000}).toBeGreaterThan(0);
    const id = await page.evaluate(`(${personAt})(9, 0)`), from = (await coreAt(page))[0];
    await expect.poll(async () => (await coreAt(page))[0], {timeout:10000}).toBeGreaterThan(from + 1);
    await page.evaluate(id => hc.app.game.removePiece(hc.app.game.pieces.get(id)), id);
    await expect(status(page, 'Arrived.')).toBeVisible({timeout:10000});
    expect(await coreAt(page)).toEqual([9, 0]);
    await page.evaluate(`(${personAt})(0, 0)`);
    await page.evaluate(() => {hc.app.goTo({x:0, y:0});});
    await expect(status(page, T('nav-near'))).toBeVisible({timeout:10000});
    expect(await coreAt(page)).toEqual([1, 0]);
});

test('a double click on somebody near enough to talk to is only the conversation: it doesn\'t set the piece off to them', async ({page}) => {
    const r = await page.evaluate(`(() => {
        (${personAt})(2, 0);
        hc.dialogUtil.openAckMsgDialog('t', 'm');
        const view = hc.app.gameView, busy = view.handleDoubleClick({x:2, y:0});
        return busy;
    })()`);
    expect(r).toBe(false);
});

test('Go to goes round somebody in the way, or, with no way round, waits for them to move on; not for ever', async ({page}) => {
    const r = await page.evaluate(`(() => {
        const g = hc.app.game, core = g.getPlayerCore(), ann = (${personAt})(2, 0);
        hc.cfg.VISION.fog = false;
        const round = g.routeTo(core, 4, 0, true).some(([x, y]) => x === 2 && y === 0);
        for (let x = -2; x <= 6; x++) {
            for (let y = -2; y <= 2; y++) if (y !== 0 || x < 0 || x > 5) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
        }
        g.gameMap.rules.jumpHeight = '0.1';
        g.world.changed();
        window.ann = ann;
        const out = {round, past:g.routeTo(core, 4, 0, true)?.length, firm:g.routeTo(core, 4, 0)};
        hc.app.goTo({x:4, y:0});
        return out;
    })()`);
    expect(r).toEqual({round:false, past:4, firm:null});
    // Next to them, it waits, the turns going by; they go, and it goes on
    await expect.poll(() => coreAt(page), {timeout:10000}).toEqual([1, 0]);
    const turn = await page.evaluate(() => hc.app.game.turn);
    await expect.poll(() => page.evaluate(() => hc.app.game.turn), {timeout:10000}).toBeGreaterThan(turn + 1);
    await page.evaluate(() => hc.app.game.removePiece(hc.app.game.pieces.get(window.ann)));
    await expect(status(page, 'Arrived.')).toBeVisible({timeout:10000});
    // Somebody who stays: it gives up, as near as it can get
    await page.evaluate(`(${personAt})(2, 0)`);
    await page.evaluate(() => {hc.app.goTo({x:0, y:0});});
    await expect(status(page, T('nav-near'))).toBeVisible({timeout:20000});
    expect(await coreAt(page)).toEqual([3, 0]);
});

test('Go to: a piece that slips and falls gets up and goes on (Maynard, 12-12); one that can\'t stand, stops', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        // A band of blood, x = 1 to 3 (no way round it), and every step onto a slick cell slips
        for (let x = 1; x <= 3; x++) {
            for (let y = -12; y <= 12; y++) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:{blood:5000}, still:true}));
        }
        g.gameMap.rules.slipChance = '100';
        const goProne = g.goProne;
        window.falls = 0;
        g.goProne = p => {
            window.falls++;
            goProne.call(g, p);
        };
        hc.view.draw();
    });
    await page.keyboard.press('g');
    await page.mouse.click(...await cellOnPage(page, 4, 0));
    await expect(status(page, 'Arrived.')).toBeVisible({timeout:15000});
    expect(await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        return {at:[core.x, core.y], prone:g.isProne(core), falls:window.falls};
    })).toEqual({at:[4, 0], prone:false, falls:3});
    // Lying down under a low ceiling (no room to stand): it doesn't crawl off by itself
    await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        g.goProne(core);
        g.roomToStand = () => false;
    });
    await page.keyboard.press('g');
    await page.mouse.click(...await cellOnPage(page, 6, 0));
    await expect(status(page, 'Stopped: it\'s lying down, with no room to stand up.')).toBeVisible();
});

test('Go to swaps with one of your own pieces in the way, waiting for its points', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        hc.cfg.VISION.fog = false;
        for (let x = -3; x <= 6; x++) {
            for (let y = -2; y <= 2; y++) if (y !== 0 || x < 0) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
        }
        g.addPiece('core', 'player', 1, 0, core.id).ap = 0;
        hc.app.goTo({x:3, y:0});
    });
    await expect(status(page, 'Arrived.')).toBeVisible({timeout:10000});
    expect(await page.evaluate(() => hc.app.game.piecesOf('player').map(p => p.x).sort())).toEqual([2, 3]);
});

test('going stops when an enemy comes into view, or one of your pieces is hurt', async ({page}) => {
    const go = async () => {
        await page.keyboard.press('g');
        await page.mouse.click(...await cellOnPage(page, 3, 0));
    };
    // An enemy just out of sight to the east: one step east brings it into view.
    await page.evaluate(() => {
        const g = hc.app.game, R = g.visionOf(g.getPlayerCore());
        g.addPiece('core', 'enemy', R + 1, 0);
        g.gameMap.enemyAI.takeTurn = () => {};
        hc.view.draw();
    });
    await go();
    await expect(status(page, 'Stopped: an enemy came into view.')).toBeVisible({timeout:10000});
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().x)).toBe(1);
    // The view frames the core and the enemy: centered between them, zoomed so they just fit
    // inside the follow margin (side to side, here).
    const R = await page.evaluate(() => hc.app.game.visionOf(hc.app.game.getPlayerCore())),
        f = await framing(page, [[1, 0], [R + 1, 0]]);
    expect(f.off).toBeLessThan(1e-6);
    for (const side of ['left', 'right', 'top', 'bottom']) expect(f[side]).toBeGreaterThan(-0.5);
    expect(Math.abs(f.left)).toBeLessThan(0.5);
    expect(Math.abs(f.right)).toBeLessThan(0.5);
    // A hidden trap on the way.
    await page.evaluate(() => {
        const g = hc.app.game;
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        g.gameMap.fixtures.set(g.key(2, 0), g.makeFixture(2, 0, 'trap'));
        g.fixMaxHp(g.getPlayerCore(), 10);
        hc.view.draw();
    });
    await go();
    await expect(status(page, 'Stopped: one of your pieces was hurt.')).toBeVisible({timeout:10000});
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().x)).toBe(2);
});

test('an enemy stopping a piece other than the core frames that piece with it', async ({page}) => {
    // A piece of yours on its own far to the west, an enemy just out of its sight east of
    // it (and far out of the core's)
    const R = await page.evaluate(() => {
        const g = hc.app.game, p = g.addPiece('core', 'player', -30, 0), R = g.visionOf(p);
        g.addPiece('core', 'enemy', -30 + R + 1, 0);
        g.gameMap.enemyAI.takeTurn = () => {};
        g.selectedId = p.id;
        return R;
    });
    await page.evaluate(() => {hc.app.goTo({x:-27, y:0});});
    await expect(status(page, 'Stopped: an enemy came into view.')).toBeVisible({timeout:10000});
    const f = await framing(page, [[-29, 0], [-30 + R + 1, 0]]);
    expect(f.off).toBeLessThan(1e-6);
    expect(Math.abs(f.left)).toBeLessThan(0.5);
});

test('a creature generator coming into view stops it too, and is framed with it', async ({page}) => {
    const R = await page.evaluate(() => {
        const g = hc.app.game, R = g.visionOf(g.getPlayerCore());
        g.gameMap.fixtures.set(g.key(R + 1, 0), g.makeFixture(R + 1, 0, 'creeper_fissure'));
        hc.app.goTo({x:3, y:0});
        return R;
    });
    await expect(status(page, 'Stopped: an enemy came into view.')).toBeVisible({timeout:10000});
    const f = await framing(page, [[1, 0], [R + 1, 0]]);
    expect(f.off).toBeLessThan(1e-6);
    expect(Math.abs(f.left)).toBeLessThan(0.5);
    expect(Math.abs(f.right)).toBeLessThan(0.5);
});

test('going, a step onto cheaper going (a dirt path) waits for an action\'s points, as any step does', async ({page}) => {
    // The core with the points for its step onto the path (three quarters of an action)
    // but not for an action, which a piece needs to move at all (as stepping off a bridge
    // in the town onto its path, a turn in four): the turn ends, and it steps in the next,
    // not stopping as blocked.
    const r = await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {solid:'path', top:0}));
        core.ap = 80;
        return [g.surfaceAt(1, 0)?.id, g.moveCost(core, g.findMove(core, 1, 0, false)), g.canMove(core)];
    });
    expect(r).toEqual(['dirt_path', 75, false]);
    await page.evaluate(() => {hc.app.goTo({x:1, y:0});});
    await expect(status(page, 'Arrived.')).toBeVisible({timeout:10000});
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [c.x, c.y, g.turn > 1];
    })).toEqual([1, 0, true]);
});

test('Explore: O sends the piece off a step a turn; a key stops it and does nothing else', async ({page}) => {
    const start = await page.evaluate(() => hc.app.game.turn);
    await page.keyboard.press('o');
    await expect.poll(() => page.evaluate(() => hc.app.game.turn), {timeout:10000}).toBeGreaterThan(start + 1);
    await page.keyboard.press('d');
    const [turn, at] = await page.evaluate(() => [hc.app.game.turn, [hc.app.game.getPlayerCore().x, hc.app.game.getPlayerCore().y]]);
    await page.waitForTimeout(100);     // (many turns' beats, as the tests have them: see noAnimation)
    expect(await page.evaluate(() => [hc.app.game.turn, [hc.app.game.getPlayerCore().x, hc.app.game.getPlayerCore().y]])).toEqual([turn, at]);
    expect(at).not.toEqual([0, 0]);
});

test('Explore: S recenters on your core and doesn\'t stop it', async ({page}) => {
    const start = await page.evaluate(() => hc.app.game.turn);
    await page.keyboard.press('o');
    await expect.poll(() => page.evaluate(() => hc.app.game.turn), {timeout:10000}).toBeGreaterThan(start + 1);
    // (Off somewhere else first)
    await page.evaluate(() => {hc.view.panTo(...hc.hex.center(40, 40), false);});
    await page.keyboard.press('s');
    const [turn, cam, core] = await page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        return [hc.app.game.turn, hc.view.camTarget().slice(0, 2), hc.hex.center(c.x, c.y)];
    });
    expect(Math.hypot(cam[0] - core[0], cam[1] - core[1])).toBeLessThan(200);
    await expect.poll(() => page.evaluate(() => hc.app.game.turn), {timeout:10000}).toBeGreaterThan(turn + 1);
});

test('with nothing left to see, exploring says so', async ({page}) => {
    await page.evaluate(() => {hc.cfg.VISION.fog = false;});
    await page.keyboard.press('o');
    await expect(status(page, 'There\'s nothing more to explore nearby.')).toBeVisible();
    expect(await page.evaluate(() => hc.app.game.turn)).toBe(1);
});

test('while going (or exploring), pointing at a cell says what\'s there, as ever', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
    });
    await page.keyboard.press('g');
    await page.mouse.click(...await cellOnPage(page, 8, 0));
    await page.mouse.move(...await cellOnPage(page, 1, -2));
    await expect(status(page, 'Stone floor\nPlain stone.')).toBeVisible();
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().x)).toBeLessThan(8);   // (still going)
});

// ---- Explore's detours (see Navigation.detoursFor) ----
// Fog on, nothing seen but round the core, so the nearest edge is a step or two away; a
// fixture you know of (or gold on the ground you've seen) further off, within the detour.
const seeAround = page => page.evaluate(() => {
    const g = hc.app.game;
    hc.cfg.VISION.fog = true;
    g.gameMap.seenCells = new Set(hc.hex.disk(0, 0, 5).map(c => g.key(c.x, c.y)));
    g.cellsInSight = () => g.gameMap.seenCells;
});
const firstStep = page => page.evaluate(() => hc.app.game.exploreRoute(hc.app.game.getPlayerCore())?.at(-1));

test('exploring goes for a heal tile only if it would heal somebody hurt: itself, or, one that heals round it, one of its swarm near it', async ({page}) => {
    await seeAround(page);
    await putFixture(page, -4, 0, 'heal', {pool:3});
    expect(await firstStep(page)).not.toEqual([-4, 0]);
    const hurt = by => page.evaluate(by => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setHp(c, g.hpOf(c) - by);
    }, by);
    await hurt(1);
    expect(await firstStep(page)).toEqual([-4, 0]);
    await hurt(-1);
    // (One of its swarm: entering the tile heals who enters it, so it'd go to and fro by it
    // for ever)
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const q = window.q = g.pieceAt(1, 0);
        g.setHp(q, g.hpOf(q) - 1);
    });
    const goes = (x, y, radius) => page.evaluate(([x, y, radius]) => {
        const g = hc.app.game, {q} = window;
        g.applyMoves(q, [[q.id, x, y]]);
        g.fixtureType(g.fixtureAt(-4, 0)).area.radius = radius;
        return g.exploreRoute(g.getPlayerCore()).at(-1).join() === '-4,0';
    }, [x, y, radius]);
    expect([await goes(1, 0, 0), await goes(-4, 1, 0), await goes(1, 0, 1), await goes(-4, 1, 1)]).toEqual([false, false, false, true]);
});

test('Explore stops when it goes round and round, finding nothing new', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        hc.cfg.ANIM.on = false;
        hc.cfg.ANIM.speed = 100;
        window.steps = [];
        g.exploreRoute = p => {
            window.steps.push(p.x);
            return [[p.x ? 0 : 1, 0]];
        };
        g.selectedId = c.id;
    });
    await page.keyboard.press('o');
    await expect(status(page, T('nav-round'))).toBeVisible();
    expect(await page.evaluate(() => window.steps.length)).toBeLessThan(12);
});

test('exploring goes out of its way for gold it sees, within exploreDetour steps, carrying none or a stack it collects onto, and collects it from next to it; Go to doesn\'t', async ({page}) => {
    await seeAround(page);
    const goal = () => page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.exploreRoute(c)?.at(-1), g.routeTo(c, 3, 0)?.at(-1)];
    });
    await page.evaluate(() => {
        const g = hc.app.game;
        g.removeKind(g.getPlayerCore(), 'gold_coin', Infinity);
        g.addItem(g.groundAt(-4, 0, true), g.makeItem('gold_coin', 7), true);
    });
    // Carrying none, it goes for it (next to it is near enough), but not past exploreDetour
    expect(await goal()).toEqual([[-3, 0], [3, 0]]);
    await page.evaluate(() => {hc.app.game.gameMap.rules.exploreDetour = 2;});
    expect((await goal())[0]).not.toEqual([-3, 0]);      // too far: the edge
    await page.evaluate(() => {hc.app.game.gameMap.rules.exploreDetour = 8;});
    // Carrying gold it doesn't collect onto, it leaves it; collecting onto that, it goes again
    await page.evaluate(() => {
        const g = hc.app.game, it = g.makeItem('gold_coin', 1);
        delete it.autocollect;
        g.addItem(g.getPlayerCore(), it);
    });
    expect((await goal())[0]).not.toEqual([-3, 0]);
    await page.evaluate(() => {
        hc.app.game.getPlayerCore().inventory.items.find(it => it.kind === 'gold_coin').autocollect = true;
    });
    expect(await goal()).toEqual([[-3, 0], [3, 0]]);
    const gold = () => page.evaluate(() => hc.app.game.goldHeld());
    const before = await gold();
    await page.keyboard.press('o');
    await expect.poll(gold, {timeout:15000}).toBe(before + 7);
    expect(await page.evaluate(() => hc.app.game.groundAt(-4, 0))).toBeFalsy();
});

test('exploring, it doesn\'t go in and out of sight of a creature generator for ever (12-30), for what lies there, which it doesn\'t collect while the generator\'s in sight: it goes on elsewhere', async ({page}) => {
    // A tunnel: a generator (which makes nothing) just out of sight to the east, the end of
    // it, with gold this side of it, and more to see to the west
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), R = g.visionOf(c);
        hc.cfg.VISION.fog = true;
        g.tickSpawners = () => {};
        for (let x = -40; x <= R + 3; x++) {
            for (const y of [-1, 0, 1]) {
                if (y || x > R + 1) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
                if (x > -R) g.gameMap.seenCells.add(g.key(x, y));
            }
        }
        g.world.changed();
        g.gameMap.fixtures.set(g.key(R + 1, 0), g.makeFixture(R + 1, 0, 'creeper_fissure'));
        g.removeKind(c, 'gold_coin', Infinity);
        g.addItem(g.groundAt(4, 0, true), g.makeItem('gold_coin', 7), true);
    });
    const off = () => page.evaluate(() => hc.hexDist(hc.app.game.getPlayerCore(), {x:0, y:0}));
    // Off for the gold, it stops as the generator comes into view
    await page.keyboard.press('o');
    await expect(status(page, 'Stopped: an enemy came into view.')).toBeVisible({timeout:10000});
    expect(await off()).toBe(1);
    // From there it leaves the gold be, and goes on to what's not been seen
    await page.keyboard.press('o');
    await expect.poll(off, {timeout:10000}).toBeGreaterThan(12);
});

// A line of holes across the board at x = 3, all of it seen, the far side of it too, in
// sight or not; your core alone at (0, 0), with 2 points a turn, a jump exhausting it for 1
const acrossChasm = (page, {ends = 32} = {}) => page.evaluate(ends => {
    const g = hc.app.game, c = g.getPlayerCore(), T = g.gameMap.tileGenerator.attrs;
    for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
    Object.assign(g.gameMap.rules, {apPool:'2', apRecovery:'2', jumpExhaustion:'1'});
    for (let y = -ends; y <= ends; y++) g.gameMap.terrain.set(g.key(3, y), g.makeHole(3, y, T.clumpHole));
    for (const {x, y} of hc.hex.disk(0, 0, 28)) g.gameMap.seenCells.add(g.key(x, y));
    g.world.changed();
}, ends);

test('Go to jumps a chasm if there\'s no way round it, waiting out its exhaustion; round it, it walks (Maynard, 12-23)', async ({page}) => {
    await acrossChasm(page);
    const jumps = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), route = g.routeTo(c, 6, 0),
            jumped = r => r.filter(([x, y], i) => !g.adjacent({x, y}, i ? {x:r[i - 1][0], y:r[i - 1][1]} : c)).length,
            out = {over:jumped(route), last:route.at(-1)};
        // (A gap in it 6 off: a walk round, further)
        g.gameMap.terrain.delete(g.key(3, 6));
        out.round = [jumped(g.routeTo(c, 6, 0)), g.routeTo(c, 6, 0).some(([x, y]) => x === 3 && y === 6)];
        g.gameMap.terrain.set(g.key(3, 6), g.makeHole(3, 6, g.gameMap.tileGenerator.attrs.clumpHole));
        // (Two holes wide, it can't)
        for (let y = -32; y <= 32; y++) g.gameMap.terrain.set(g.key(4, y), g.makeHole(4, y, g.gameMap.tileGenerator.attrs.clumpHole));
        out.wide = g.routeTo(c, 6, 0)?.every(([x, y]) => g.hasSeen(g.key(x, y))) ?? false;
        for (let y = -32; y <= 32; y++) g.gameMap.terrain.delete(g.key(4, y));
        return out;
    });
    expect(jumps).toEqual({over:1, last:[6, 0], round:[0, true], wide:false});
    await page.evaluate(() => {hc.app.goTo({x:6, y:0});});
    await expect(status(page, T('nav-arrived'))).toBeVisible({timeout:20000});
    expect(await page.evaluate(() => [hc.app.game.getPlayerCore().x, hc.app.game.getPlayerCore().y])).toEqual([6, 0]);
});

test('Go to doesn\'t jump with an enemy in sight: it stops there, and says so', async ({page}) => {
    await acrossChasm(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.enemyAI.takeTurn = () => {};
        g.addPiece('core', 'enemy', 7, 0);
        hc.app.goTo({x:5, y:0});
    });
    await expect(status(page, T('nav-jump-enemy'))).toBeVisible({timeout:20000});
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().x)).toBeLessThan(3);
});

test('Explore jumps a chasm once there\'s nothing left to walk to', async ({page}) => {
    await acrossChasm(page, {ends:34});
    // (All this side of it seen, and far past where it goes; only past it, more to see)
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const {x, y} of hc.hex.disk(0, 0, 29)) if (hc.hexDist({x, y}, {x:0, y:0}) === 29 && x <= 3) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
        for (const {x, y} of hc.hex.disk(0, 0, 32)) if (x <= 3) g.gameMap.seenCells.add(g.key(x, y));
        g.world.changed();
        const route = g.exploreRoute(c);
        return [route?.some(([x, y], i) => i && !g.adjacent({x, y}, {x:route[i - 1][0], y:route[i - 1][1]})), route?.at(-1)[0] > 3];
    });
    expect(r).toEqual([true, true]);
});
