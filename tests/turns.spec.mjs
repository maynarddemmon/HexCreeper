import {test, expect} from '@playwright/test';
import {startGame, clearBoard, openMenu} from './helpers.mjs';

/*  Ending turns, and the board keeping up (see App.endTurn). */

test('a turn doesn\'t end while the board is still moving; with animation off, it does at once', async ({page}) => {
    await startGame(page, {animate:true});
    await clearBoard(page);
    const turn = () => page.evaluate(() => hc.app.game.turn),
        busy = () => page.evaluate(() => hc.app.game.animationEnd() > performance.now());
    // An enemy a way off, which moves on its turn
    await page.evaluate(() => hc.app.game.addPiece('core', 'enemy', 5, 0));
    const t0 = await turn();
    await page.keyboard.press(' ');
    await expect.poll(busy).toBe(true);
    await page.keyboard.press(' ');
    expect(await turn()).toBe(t0 + 1);
    await expect.poll(busy, {timeout:10000}).toBe(false);
    await page.keyboard.press(' ');
    expect(await turn()).toBe(t0 + 2);
});

test('the piece menu stays open as turns go by (while all your pieces are down), kept up to date', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.sleepTurns = 200;
        g.setNeed(c, 'fatigue', g.needBounds(c, 'fatigue').lower);
    });
    await page.keyboard.press('Shift+S');
    const turn = () => page.evaluate(() => hc.app.game.turn);
    await expect.poll(turn).toBeGreaterThan(3);
    await openMenu(page);
    const menu = page.getByRole('menu').filter({visible:true}),
        t = await turn();
    await expect.poll(turn).toBeGreaterThan(t + 3);
    await expect(menu).toBeVisible();
    // A key for the menu doesn't stop the turns going by.
    await page.keyboard.press('ArrowDown');
    const t2 = await turn();
    await expect.poll(turn).toBeGreaterThan(t2 + 2);
    await expect(menu).toBeVisible();
});
