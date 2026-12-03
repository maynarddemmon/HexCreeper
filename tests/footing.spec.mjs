import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage} from './helpers.mjs';

/*  Floors' footing (see Solids.js, floors): noJump, offenseAdj and defenseAdj. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

const floor = (page, x, y, subtype) => page.evaluate(([x, y, subtype]) => {
    const g = hc.app.game;
    g.gameMap.tiles.set(g.key(x, y), g.makeTile(x, y, 'floor', subtype));
}, [x, y, subtype]);

test('the data: mud and water can\'t be jumped from; bad footing takes from accuracy and defence', async ({page}) => {
    const r = await page.evaluate(() => Object.fromEntries(
        ['stone_floor', 'loose_stone', 'frozen_floor', 'mud', 'ice', 'stream_frozen', 'stream', 'pool']
            .map(id => [id, [hc.floors.get(id).noJump, hc.floors.get(id).offenseAdj, hc.floors.get(id).defenseAdj]])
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
        g.gameMap.tiles.delete(hc.cellKey(0, 0));
        return [stuck, g.jumpTargets(c).length > 0];
    });
    expect(r).toEqual([0, true]);
});

test('the floor a piece stands on adds its offenseAdj to its accuracy and its defenseAdj to its defence', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 1, 0), out = [];
        g.gameMap.rules.hitChance = '50 + 3 * (accuracy - defence)';
        g.gameMap.rules.hitMin = 0;
        g.gameMap.rules.hitMax = 100;
        const base = [g.hitChance(c, e), g.hitChance(e, c)];
        g.gameMap.tiles.set(hc.cellKey(0, 0), g.makeTile(0, 0, 'floor', 'mud'));            // c: -3 both
        out.push(g.hitChance(c, e) - base[0], g.hitChance(e, c) - base[1]);
        g.gameMap.tiles.set(hc.cellKey(1, 0), g.makeTile(1, 0, 'floor', 'stream'));         // e: -8 both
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
    await expect(page.getByText(/Mud \(a step onto it costs ×1\.75\) · accuracy −3, defence −3, no jumping from it/)).toBeVisible();
});
