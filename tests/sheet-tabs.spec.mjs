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

// Where the sheet is, left and right, from the window's edges
const edges = page => page.evaluate(() => {
    const r = document.querySelector('.myt-CharacterSheet .myt-Panel').getBoundingClientRect();
    return [Math.round(r.left), Math.round(innerWidth - r.right)];
});

test('the sheet sits on the right, 8 px from the window\'s edge, and 325 from the left (Maynard, 12-26: the HUD\'s bars showing), 900 wide at least while the window allows', async ({page}) => {
    await page.setViewportSize({width:1600, height:900});
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await expect.poll(() => edges(page)).toEqual([325, 8]);
    // (The room over 900, the list's: the doll as wide as it was)
    const widths = () => page.evaluate(() => ['.hc-rag-canvas', '.hc-rag-area'].map(s => document.querySelector(s).offsetWidth));
    const [doll, list] = await widths();
    await page.setViewportSize({width:1800, height:900});
    await expect.poll(() => edges(page)).toEqual([325, 8]);
    expect(await widths()).toEqual([doll, list + 200]);
    // (Narrower, 900 wide, the rest on the left; then as wide as the window lets it be)
    await page.setViewportSize({width:1100, height:700});
    await expect.poll(() => edges(page)).toEqual([1100 - 900 - 8, 8]);
    await page.setViewportSize({width:900, height:700});
    await expect.poll(() => edges(page)).toEqual([8, 8]);
});

test('the Character page\'s three columns share the room over 900 equally (Maynard, 12-26), the skills\' grid taking it all', async ({page}) => {
    await page.setViewportSize({width:1533, height:900}); // the sheet 1200 wide
    await page.keyboard.press('h');
    const widths = () => page.evaluate(() => {
        let v = document.querySelector('.hc-rag').model;
        while (!v.isA?.(hc.CharacterSheet)) v = v.parent;
        return [v._who.width, v._left.width, v._right.width, v._columns.x, v._right.x, v._skillGrid.width];
    });
    await expect.poll(widths).toEqual([550, 325, 325, 550, 325, 1184]);
    await page.setViewportSize({width:1000, height:900});
    await expect.poll(widths).toEqual([450, 225, 225, 450, 225, 884]);
});

test('with followers, the name is a drop-down of all your pieces (Maynard, 12-26): one chosen is selected and shown at the same tab', async ({page}) => {
    const picker = page.locator('select.hc-sheet-picker'),
        selected = () => page.evaluate(() => hc.app.game.getSelected().name);
    // (Alone, only its name)
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await expect(picker).toBeHidden();
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(1000);
        g.playerPlace(c.x + 1, c.y, c);
        c.name = 'Tess';
        const q = g.pieceAt(c.x + 1, c.y);
        q.name = 'Lorne <b>';
        g.addItem(q, g.makeItem('torch', 1), true);
        hc.view.draw();
    });
    await page.keyboard.press('i');
    await expect(picker).toBeVisible();
    expect(await picker.locator('option').allTextContents()).toEqual(['Tess', 'Lorne <b>']);
    await picker.selectOption({label:'Lorne <b>'});
    expect(await selected()).toBe('Lorne <b>');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await expect(page.locator('.hc-rag-lrow[data-side="a"]', {hasText:'torch'})).toBeVisible();
    // (The sheet's keys still work, and what's done there is the one shown's)
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeVisible();
    await expect(page.getByRole('textbox', {name:T('sheet-name')})).toHaveValue('Lorne <b>');
    await page.getByRole('textbox', {name:T('sheet-name')}).fill('Bram');
    expect(await selected()).toBe('Bram');
    expect(await picker.locator('option').allTextContents()).toEqual(['Tess', 'Bram']);
    await picker.selectOption({label:'Tess'});
    expect(await selected()).toBe('Tess');
    await expect(page.getByRole('textbox', {name:T('sheet-name')})).toHaveValue('Tess');
    // (Closed, the board has the keys again)
    await page.keyboard.press('Escape');
    await expect(sheetTab(page, 'character')).toBeHidden();
    await page.keyboard.press('Tab');
    expect(await selected()).toBe('Bram');
});

test('points put in and not confirmed, the drop-down is off, so they aren\'t lost by choosing another', async ({page}) => {
    const picker = page.locator('select.hc-sheet-picker');
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(1000);
        g.playerPlace(c.x + 1, c.y, c);
    });
    await givePoints(page, 2);
    await page.keyboard.press('h');
    await expect(picker).toBeEnabled();
    await page.getByRole('button', {name:T('sheet-raise', T('stat-str'))}).click();
    await expect(picker).toBeDisabled();
    await page.getByRole('button', {name:T('sheet-lower', T('stat-str'))}).click();
    await expect(picker).toBeEnabled();
});
