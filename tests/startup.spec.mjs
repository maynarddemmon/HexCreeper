import {test, expect} from '@playwright/test';
import {startGame, button, START, CONFIRM} from './helpers.mjs';

test('loads with no errors or warnings', async ({page}) => {
    const problems = await startGame(page);
    await page.waitForTimeout(300);
    expect(problems.pageErrors).toEqual([]);
    expect(problems.errors).toEqual([]);
    expect(problems.warnings).toEqual([]);
});

test('starts with the core at the origin, centered in its quadrant, and 3 enemies', async ({page}) => {
    await startGame(page);
    const s = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return {x:c.x, y:c.y, rank:c.rank, hp:g.hpOf(c), chunk:hc.app.game.gameMap.tileGenerator.quads.of(0, 0).join(), enemies:g.piecesOf('enemy').length};
    });
    expect(s).toEqual({x:0, y:0, rank:1, hp:15, chunk:'0,0', enemies:3}); // an adventurer at level 1: 15 HP
});

test('the info panel isn\'t there till there\'s a game: not while the first map\'s brief, or your character\'s creation, shows', async ({page}) => {
    await startGame(page, {quickStart:false});
    await page.reload();
    const panel = page.locator('.myt-InfoPanel');
    await button(page, START).click();
    await expect(button(page, CONFIRM)).toBeVisible();
    await expect(panel).toBeHidden();
    await button(page, CONFIRM).click();
    await expect(panel).toBeVisible();
});
