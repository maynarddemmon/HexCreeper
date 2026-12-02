import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage} from './helpers.mjs';

/*  Flanking (see Combat.flanking): a piece with two or more hostile pieces next to it loses
    flankAdjacent (3), flankSplit (4) or flankOpposite (5) defence for each. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

// The core's flanking with enemies on the cells round it in the directions given (indexes
// into hex.dirs, which go round in order).
const flankedBy = (page, dirs) => page.evaluate(dirs => {
    const g = hc.app.game, c = g.getPlayerCore();
    for (const e of g.piecesOf('enemy')) g.removePiece(e);
    for (const i of dirs) g.addPiece('core', 'enemy', c.x + hc.hex.dirs[i][0], c.y + hc.hex.dirs[i][1]);
    const {count, per, adj} = g.flanking(c);
    return [count, per, adj];
}, dirs);

test('one doesn\'t flank; side by side, a cell apart, opposite; the best pair counts for all', async ({page}) => {
    expect(await flankedBy(page, [0])).toEqual([1, 0, 0]);
    expect(await flankedBy(page, [0, 1])).toEqual([2, 3, -6]);
    expect(await flankedBy(page, [0, 2])).toEqual([2, 4, -8]);
    expect(await flankedBy(page, [0, 3])).toEqual([2, 5, -10]);
    expect(await flankedBy(page, [0, 1, 2])).toEqual([3, 4, -12]);
    expect(await flankedBy(page, [0, 1, 3])).toEqual([3, 5, -15]);
    expect(await flankedBy(page, [0, 1, 2, 3, 4, 5])).toEqual([6, 5, -30]);
});

test('its own side next to it doesn\'t count; the rules set what each takes', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), D = hc.hex.dirs;
        g.setGold(100);
        g.playerPlace(D[3][0], D[3][1], c);                          // yours, opposite
        g.addPiece('core', 'enemy', D[0][0], D[0][1]);
        const out = [g.flanking(c).adj];
        g.addPiece('core', 'enemy', D[1][0], D[1][1]);
        g.gameMap.rules.flankAdjacent = 2.5;
        out.push(g.flanking(c).adj);
        return out;
    });
    expect(r).toEqual([0, -5]);
});

test('being flanked lowers the defence the hit chance goes by', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), D = hc.hex.dirs;
        Object.assign(g.gameMap.rules, {hitChance:'50 + 3 * (accuracy - defence)', hitMin:0, hitMax:100});
        const a = g.addPiece('core', 'enemy', D[0][0], D[0][1]), alone = g.hitChance(a, c);
        g.addPiece('core', 'enemy', D[3][0], D[3][1]);
        return g.hitChance(a, c) - alone;
    });
    expect(r).toBe(30);      // defence -10, 3% a point
});

test('pointing at an enemy says who\'s flanked, with the odds', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, D = hc.hex.dirs;
        g.addPiece('core', 'enemy', D[0][0], D[0][1]);
        g.addPiece('core', 'enemy', D[3][0], D[3][1]);
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
    });
    const [dx, dy] = await page.evaluate(() => hc.hex.dirs[0]);
    await page.mouse.move(...await cellOnPage(page, dx, dy));
    await expect(page.getByText(/you're flanked by 2: defence −10/)).toBeVisible();
});
