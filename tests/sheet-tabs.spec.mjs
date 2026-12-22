/*  The character sheet's tabs (Maynard, 12-18: one dialog, the Inventory's size, its
    Character, Skills and Inventory a tab each, titled with the piece's name; see
    CharacterSheet.js). */
import {test, expect} from '@playwright/test';
import {
    startGame, clearBoard, button, openMenu, menuItem, sheetTab, tabBtn, sheetTitle, T, START, CANCEL, CLOSE, CONFIRM
} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        hc.view.draw();
    });
});

// The core's stat and skill points
// (As a level up gives them: not yet shown, see Skills.hasUnseenPoints)
const givePoints = (page, stat, skill = 0) => page.evaluate(([stat, skill]) => {
    const c = hc.app.game.getPlayerCore();
    c.statPoints.available = stat;
    c.skillPoints.available = skill;
    c.pointsSeen = {character:false, skills:false};
}, [stat, skill]);

test('H, Shift+K and I open the sheet at Character, Skills and Inventory; in it, H, K and I switch tabs, the showing one\'s closing it; a tab clicked shows its page', async ({page}) => {
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeVisible();
    expect(await sheetTitle(page)).toBe(await page.evaluate(() => hc.app.game.getPlayerCore().name));
    await expect(page.getByText(T('stat-str'), {exact:true})).toBeVisible();
    await page.keyboard.press('k');
    await expect(sheetTab(page, 'skills')).toBeVisible();
    await expect(page.getByText(T('stat-str'), {exact:true})).toBeHidden();
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await expect(page.locator('.hc-rag')).toBeVisible();
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeVisible();
    await expect(page.locator('.hc-rag')).toBeHidden();
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeHidden();
    // (Shift+K: K is the combat log's)
    await page.keyboard.press('Shift+K');
    await expect(sheetTab(page, 'skills')).toBeVisible();
    await page.keyboard.press('k');
    await expect(sheetTab(page, 'skills')).toBeHidden();
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await tabBtn(page, 'skills').click();
    await expect(sheetTab(page, 'skills')).toBeVisible();
    await tabBtn(page, 'character').click();
    await expect(sheetTab(page, 'character')).toBeVisible();
    // (Close, alone in the footer, showing)
    await expect(button(page, CANCEL)).toBeHidden();
    await button(page, CLOSE).click();
    await expect(sheetTab(page, 'character')).toBeHidden();
    // (The menu's Skills, between Character and Inventory)
    await openMenu(page);
    await expect(page.getByRole('menuitem').filter({visible:true}).nth(1)).toHaveText(T('btn-skills') + ' (⇧K)');
    await menuItem(page, T('btn-skills')).click();
    await expect(sheetTab(page, 'skills')).toBeVisible();
});

test('what\'s put into stats stays so across tabs (Maynard, 12-18), Confirm spending it; Esc puts it back', async ({page}) => {
    await givePoints(page, 2);
    await page.keyboard.press('h');
    const str = page.getByText(T('stat-str'), {exact:true}).locator('xpath=..');
    await page.getByRole('button', {name:T('sheet-raise', T('stat-str'))}).click();
    await expect(str).toContainText('10 11');
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (Confirm, under every page)
    await expect(button(page, CONFIRM)).toBeVisible();
    await page.keyboard.press('k');
    await expect(sheetTab(page, 'skills')).toBeVisible();
    await page.keyboard.press('h');
    await expect(str).toBeVisible();
    await expect(str).toContainText('10 11');
    await page.keyboard.press('Escape');
    await expect(sheetTab(page, 'character')).toBeHidden();
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().stats.str)).toBe(10);
    await page.keyboard.press('h');
    await page.getByRole('button', {name:T('sheet-raise', T('stat-str'))}).click();
    await tabBtn(page, 'skills').click();
    await button(page, CONFIRM).click();
    await expect(sheetTab(page, 'skills')).toBeHidden();
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().stats.str)).toBe(11);
});

test('Character and Skills pulse, as tabs and in the menu, while there are points to spend (Maynard, 12-18), each for its own, till its page shows (12-20)', async ({page}) => {
    const attention = () => page.locator('.hc-Btn.tab').evaluateAll(els => els.filter(e => e.classList.contains('attention'))
        .map(e => e.dataset.tab));
    await page.keyboard.press('h');
    expect(await attention()).toEqual([]);
    await button(page, CLOSE).click();
    // (The menu's brought up to date as a frame's drawn, which may be after it's clicked
    // open, so polled)
    const pulsing = async () => {
        const out = [];
        for (const t of ['sheet', 'skills', 'inventory']) {
            if (await menuItem(page, T('btn-' + t)).evaluate(e => e.classList.contains('attention'))) out.push(t);
        }
        return out;
    };
    // Skill points only: Skills alone
    await givePoints(page, 0, 1);
    await openMenu(page);
    await expect.poll(pulsing).toEqual(['skills']);
    await page.keyboard.press('Escape');
    // Stat points too: both; opened at the Inventory, both tabs
    await givePoints(page, 1, 1);
    await openMenu(page);
    await expect.poll(pulsing).toEqual(['sheet', 'skills']);
    await menuItem(page, T('btn-inventory')).click();
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    expect(await attention()).toEqual(['character', 'skills']);
    // The Skills page shown: Skills stops, Character doesn't, here and in the menu
    await tabBtn(page, 'skills').click();
    await expect.poll(attention).toEqual(['character']);
    await page.keyboard.press('Escape');
    await openMenu(page);
    await expect.poll(pulsing).toEqual(['sheet']);
    await page.keyboard.press('Escape');
    // The Character page shown: neither, and kept, opened again, still neither
    await page.keyboard.press('h');
    await expect.poll(attention).toEqual([]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    expect(await attention()).toEqual([]);
    await page.keyboard.press('Escape');
    await openMenu(page);
    await expect.poll(pulsing).toEqual([]);
    await page.keyboard.press('Escape');
    // More (a level up): again, each till its page shows
    await givePoints(page, 1, 1);
    await page.keyboard.press('i');
    expect(await attention()).toEqual(['character', 'skills']);
    await tabBtn(page, 'character').click();
    await expect.poll(attention).toEqual(['skills']);
});

test('creating a character, its Inventory shows what its backgrounds give it, only to see (Maynard, 12-18): no hexes, no actions; H, K and I only switch tabs', async ({page}) => {
    await button(page, T('lbl-new-game')).click();
    await button(page, START).click();
    await expect(page.getByText(T('dlg-create-title'))).toBeVisible();
    await expect(sheetTab(page, 'character')).toBeVisible();
    await tabBtn(page, 'inventory').click();
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (The urchin's dagger, held)
    const dagger = page.locator('.hc-rag-lrow[data-side="a"]', {hasText:'dagger'});
    await expect(dagger).toBeVisible();
    // (Nothing of the hex's in the list: Maynard, 12-20, one list, yours and then the hex's)
    await expect(page.locator('.hc-rag-area [data-side="b"]')).toHaveCount(0);
    await expect(page.locator('.hc-rag-hit.hex')).toHaveCount(0);
    // (Held, selected at first, opened under its row: Maynard, 12-19; nothing to do there)
    await expect(dagger).toHaveClass(/\bsel\b/);
    await expect(page.locator('.hc-rag-lrow.sel[data-side="a"] + .hc-rag-card')).toHaveCount(1);
    await expect(page.locator('.hc-rag-card [data-act]')).toHaveCount(0);
    // (A background changed, what it gives changes)
    await tabBtn(page, 'character').click();
    await page.getByRole('combobox', {name:T('sheet-background')}).selectOption({index:1});
    await page.locator('.hc-rag').evaluate(el => el.focus());
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await page.keyboard.press('k');
    await expect(sheetTab(page, 'skills')).toBeVisible();
    await button(page, CANCEL).click();
    await expect(sheetTab(page, 'skills')).toBeHidden();
});

test('the sheet sits on the right, 8 px from the window\'s edge (Maynard, 12-18: more of the HUD\'s bars showing)', async ({page}) => {
    const edges = () => page.evaluate(() => {
        const r = document.querySelector('.myt-CharacterSheet .myt-Panel').getBoundingClientRect();
        return [Math.round(r.left), Math.round(innerWidth - r.right)];
    });
    await page.setViewportSize({width:1600, height:900});
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (900 wide, Maynard, 12-18: the rest on the left)
    await expect.poll(edges).toEqual([1600 - 900 - 8, 8]);
    // (Narrower than that, as wide as the window lets it be)
    await page.setViewportSize({width:900, height:700});
    await expect.poll(edges).toEqual([8, 8]);
});
