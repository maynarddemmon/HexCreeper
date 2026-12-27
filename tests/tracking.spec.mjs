import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  A piece walking out of a cell carries some of the liquid lying there on its feet into
    the cell it comes to, which carries some on in turn, less each time (see
    js/hc/model/Movement.js: pickUpTrack). On a cleared board (flat stone), with the data's
    trackedLiquid rule (a tenth of what's there, at most a quarter of a liter, none from
    less than 10 mL), your core given points enough to walk on. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.trackedLiquid = 'ml < 10 ? 0 : Math.min(ml * 0.1, 250)';
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        g.gameMap.board.delete(g.key(c.x, c.y));
        Object.assign(c, {x:0, y:0});
        g.gameMap.board.set(g.key(0, 0), c.id);
    });
});

test('walking out of a cell of blood carries a tenth of it on, and so on, less each step, till there\'s too little', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            blood = x => Math.round((g.mixAt(x, 0).blood ?? 0) * 100) / 100;
        g.addToMix(0, 0, {blood:1000, alcohol:10});
        for (let x = 1; x <= 5; x++) g.playerAct(c, x, 0);
        return {trail:[0, 1, 2, 3, 4, 5].map(blood), alcohol:Math.round(g.mixAt(1, 0).alcohol * 100) / 100,
            at:[c.x, c.y], settling:g.world.settling.has(g.key(1, 0))};
    });
    // (Of 1010 mL, 101 carried, each part in its share; from the 101, 10.1; from 10.1, 1.01;
    // from 1.01, none)
    expect(r.trail).toEqual([900, 90, 9, 1, 0, 0]);
    expect(r.alcohol).toBe(0.9);
    expect(r.at).toEqual([5, 0]);
    expect(r.settling).toBe(true);
});

test('nothing off a bridge: what\'s under its deck isn\'t touched (Maynard, 12-27)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), water = x => Math.round(g.mixAt(x, 0).water ?? 0), out = [];
        for (const x of [1, 2]) {
            g.gameMap.terrain.set(g.key(x, 0), g.makeGround(x, 0, 'pool'));
            const f = g.makeFixture(x, 0, 'wooden_bridge');
            Object.assign(f, {facing:0, low:0, high:0, revealedAt:0});
            g.gameMap.fixtures.set(g.key(x, 0), f);
        }
        out.push(!!g.rampAt(1, 0), [1, 2, 3].map(water));
        for (const x of [1, 2, 3, 4]) {
            g.playerAct(c, x, 0);
            if (c.x !== x) out.push('stopped at ' + c.x);
        }
        out.push([1, 2, 3, 4].map(water));
        // (Off its feet, wading, it does)
        g.gameMap.fixtures.delete(g.key(2, 0));
        if (g.pickUpTrack(c, 2, 0)) out.push('wet');
        return out;
    });
    expect(r).toEqual([true, [400000, 400000, 0], [400000, 400000, 0, 0], 'wet']);
});

test('no more than a quarter of a liter, out of a pool laid down too', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.terrain.set(g.key(0, 0), g.makeGround(0, 0, 'pool'));
        g.playerAct(c, 1, 0);
        return [g.mixAt(0, 0).water, g.mixAt(1, 0).water, g.terrainAt(0, 0).still];
    });
    expect(r).toEqual([399750, 250, true]);
});

test('out of mud it carries dirt too: what lies there, in its share; on a dirt floor, as much again from the floor', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        // (Water on a dirt floor: mud, the dirt the floor's)
        g.gameMap.terrain.set(g.key(0, 0), g.makeTerrain(0, 0, {solid:'earth', mix:{water:3000}}));
        out.push(g.surfaceAt(0, 0).id);
        g.playerAct(c, 1, 0);
        out.push(g.mixAt(0, 0), g.mixAt(1, 0));
        // (Mud laid down, its dirt lying there: 40 mm of it, 8 of water)
        g.gameMap.terrain.set(g.key(2, 0), g.makeGround(2, 0, 'mud'));
        g.playerAct(c, 2, 0);
        g.playerAct(c, 3, 0);
        const round = mix => Object.fromEntries(Object.entries(mix).map(([k, v]) => [k, Math.round(v)]));
        out.push(round(g.mixAt(1, 0)), g.surfaceAt(1, 0).id, round(g.mixAt(2, 0)), round(g.mixAt(3, 0)));
        return out;
    });
    // (Out of the print it left, not mud, a tenth of its water and its dirt; out of the
    // mud laid down, a quarter of a liter of its water and dirt, in their shares)
    expect(r).toEqual(['mud', {water:2750}, {water:250, dirt:250},
        {water:225, dirt:225}, 'wet_floor', {dirt:39817, water:7983}, {water:42, dirt:208}]);
});

test('a dirt mark is carried on as a liquid is; gravel and ice aren\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.addToMix(0, 0, {dirt:1000});
        g.playerAct(c, 1, 0);
        const dirt = [g.mixAt(0, 0), g.mixAt(1, 0)];
        g.addToMix(1, 0, {gravel:30000, ice:2000});
        g.playerAct(c, 2, 0);
        return {dirt, dry:[g.mixAt(1, 0), g.mixAt(2, 0)]};
    });
    expect(r).toEqual({dirt:[{dirt:900}, {dirt:100}], dry:[{dirt:90, gravel:30000, ice:2000}, {dirt:10}]});
});

test('a jump and a swap carry it too, each piece what was where it was; a teleport doesn\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            water = (x, y) => g.mixAt(x, y).water ?? 0;
        // (A jump: straight there, two cells on)
        g.addToMix(0, 0, {water:1000});
        g.applyMoves(c, [[c.id, 2, 0]], true);
        const jump = [water(0, 0), water(1, 0), water(2, 0)];
        // (A swap with another of yours, each from its own cell)
        const p = g.addPiece('drone', 'player', 3, 0, c.id);
        g.addToMix(3, 0, {water:500});
        g.swapPieces(c, p);
        const swap = [water(2, 0), water(3, 0), [c.x, p.x]];
        // (Through a teleporter: nothing)
        g.applyMoves(c, [[c.id, 6, 0]], 'teleport');
        return {jump, swap, teleport:[water(3, 0), water(6, 0)]};
    });
    expect(r.jump).toEqual([900, 0, 100]);
    // (Your core takes 10 of its 100 to where the other was, which brings 50 of its 500 back)
    expect(r.swap).toEqual([140, 460, [3, 2]]);
    expect(r.teleport).toEqual([460, 0]);
});
