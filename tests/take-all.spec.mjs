/* global g, c, corpse */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, hexBtn, T, pick} from './helpers.mjs';

/*  Take All in the Inventory (Maynard, 12-27): a corpse's, on its card, and an open chest's, by
    its name (see Reach.playerTakeAll; items.spec has what it does). */

// The Inventory's Take All buttons
const takeAll = page => page.locator('[data-act="takeAll"]');

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore();
        g.gameMap.rules.apPool = '9';
        c.ap = 900;
        c.inventory.items = [];
        g.addItem(c, g.makeItem('small_backpack'), true);
        g.equipAll(c);
    });
});

test('a corpse\'s card has it: everything comes along but what it wears, a take each; gone with nothing left to take', async ({page}) => {
    const id = await page.evaluate(() => {
        const it = window.corpse = g.makeItem('corpse');
        it.remainsOf = {species:'goblin'};
        it.inventory.items = ['dagger', 'arrow', 'vial'].map(k => g.makeItem(k));
        g.addItem(g.groundAt(c.x + 1, c.y, true), it, true);
        return it.id;
    });
    await page.keyboard.press('i');
    await hexBtn(page, 1).click();
    await pick(page, id);
    await expect(takeAll(page)).toHaveText(T('btn-takeAll'));
    await takeAll(page).click();
    expect(await page.evaluate(() => [['dagger', 'arrow', 'vial'].map(k => g.countOf(c, k)), corpse.inventory.items.length, c.ap])).toEqual([[1, 1, 1], 0, 825]);
    await expect(takeAll(page)).toHaveCount(0);
});

test('an open chest has it by its name; a shut one, an empty one, a shop, your own things and the ground don\'t; without the points, it\'s off', async ({page}) => {
    await putFixture(page, 1, 0, 'chest');
    await page.evaluate(() => {
        const f = g.fixtureAt(1, 0);
        f.state = {...f.state, open:false, locked:false};
        f.inventory.items = [g.makeItem('dagger'), g.makeItem('gold_coin', 5)];
        g.addItem(c, g.makeItem('dart', 2), true);
        g.addItem(g.groundAt(c.x, c.y, true), g.makeItem('dagger'), true);
    });
    await page.keyboard.press('i');
    await hexBtn(page, -1).click();
    await expect(takeAll(page)).toHaveCount(0);
    await hexBtn(page, 1).click();
    await expect(takeAll(page)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        const f = g.fixtureAt(1, 0);
        f.state = {...f.state, open:true};
        c.ap = 10;
        g.keepsTurn = () => true;
    });
    await page.keyboard.press('i');
    await hexBtn(page, 1).click();
    await expect(takeAll(page)).toHaveClass(/disabled/);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {c.ap = 900;});
    await page.keyboard.press('i');
    await hexBtn(page, 1).click();
    await takeAll(page).click();
    expect(await page.evaluate(() => [g.fixtureAt(1, 0).inventory.items.length, g.countOf(c, 'gold_coin'), g.countOf(c, 'dagger')])).toEqual([0, 5, 1]);
    await expect(takeAll(page)).toHaveCount(0);
});
