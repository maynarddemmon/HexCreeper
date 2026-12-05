import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage} from './helpers.mjs';

/*  Floors' footing (see Solids.js, floors): noJump, offenseAdj and defenseAdj. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

const floor = (page, x, y, subtype) => page.evaluate(([x, y, subtype]) => {
    const g = hc.app.game;
    g.gameMap.terrain.set(g.key(x, y), g.makeGround(x, y, subtype));
}, [x, y, subtype]);

test('the data: mud and water can\'t be jumped from; bad footing takes from accuracy and defense', async ({page}) => {
    const r = await page.evaluate(() => Object.fromEntries(
        ['stone_floor', 'loose_stone', 'frozen_floor', 'mud', 'ice', 'stream_frozen', 'stream', 'pool']
            .map(id => [id, [hc.surfaces.get(id).noJump, hc.surfaces.get(id).offenseAdj, hc.surfaces.get(id).defenseAdj]])
    ));
    expect(r).toEqual({
        stone_floor:[false, 0, 0], loose_stone:[false, -1, -1], frozen_floor:[false, -1, -1], mud:[true, -3, -3],
        ice:[false, -3, -3], stream_frozen:[false, -3, -3], stream:[true, -8, -8], pool:[true, -8, -8]
    });
});

test('a piece on a noJump floor can\'t jump', async ({page}) => {
    await floor(page, 0, 0, 'mud');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.apPool = '2';
        c.ap = 200;
        const stuck = g.jumpTargets(c).length;
        g.gameMap.terrain.delete(hc.cellKey(0, 0));
        return [stuck, g.jumpTargets(c).length > 0];
    });
    expect(r).toEqual([0, true]);
});

test('the floor a piece stands on adds its offenseAdj to its accuracy and its defenseAdj to its defense', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 1, 0), out = [];
        g.gameMap.rules.hitChance = '50 + 3 * (accuracy - defense)';
        g.gameMap.rules.hitMin = 0;
        g.gameMap.rules.hitMax = 100;
        const base = [g.hitChance(c, e), g.hitChance(e, c)];
        g.gameMap.terrain.set(hc.cellKey(0, 0), g.makeGround(0, 0, 'mud'));            // c: -3 both
        out.push(g.hitChance(c, e) - base[0], g.hitChance(e, c) - base[1]);
        g.gameMap.terrain.set(hc.cellKey(1, 0), g.makeGround(1, 0, 'stream'));         // e: -8 both
        out.push(g.hitChance(c, e) - base[0], g.hitChance(e, c) - base[1]);
        return out;
    });
    // c in mud: hits 9 less, is hit 9 more; e in a stream too: c hits 9 - 24 more, e 9 - 24
    expect(r).toEqual([-9, 9, 15, -15]);
});

test('pointing at a floor says what its footing does', async ({page}) => {
    await floor(page, 1, 0, 'mud');
    await page.evaluate(() => hc.app.centerOn(false));
    await page.mouse.move(...await cellOnPage(page, 1, 0));
    // (After what lies on it)
    await expect(page.getByText(
        /Mud \(a step onto it costs ×1\.75\) · 8 mm of water, 4 cm of dirt · accuracy −3, defense −3, no jumping from it/
    )).toBeVisible();
});
