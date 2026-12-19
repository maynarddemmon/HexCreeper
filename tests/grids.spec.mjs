/*  The Inventory's lists (Maynard, 12-20: grids, as the character sheet's skills are, see
    hc.Grid in component/Grid.js, and Ragdoll.js), seen with their scrollbars (which
    Playwright hides: so the room a grid leaves for them shows): its headings' row apart from
    the rows it scrolls, and the scrollbar beside them, not over them or the headings; and
    something dragged near the top or bottom of a list scrolls it (myt's AutoScroller). */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/* global give */

test.use({launchOptions:{ignoreDefaultArgs:['--hide-scrollbars']}});

// The core carrying nothing, strong, keeping the turn; give(kind) gives it something,
// lay(kind) puts something on the ground under it (as ragdoll.spec's)
const setUp = async page => {
    await page.setViewportSize({width:1280, height:900});
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory.items = [];
        c.stats.str = c.stats.con = 18;
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        g.keepsTurn = () => true;
        window.give = kind => {
            const it = g.makeItem(kind);
            g.addItem(c, it, true);
            return it;
        };
        window.lay = kind => {
            const it = g.makeItem(kind);
            g.addItem(g.groundAt(c.x, c.y, true), it, true);
            return it;
        };
    });
};

// Where something is: on the core ('piece'), or on the ground under it ('ground')
const whereIs = (page, id) => page.evaluate(id => {
    const g = hc.app.game, c = g.getPlayerCore(), found = g.findItem(c, id) ?? g.reachItem(c, id);
    return !found ? null : found.holder === c ? 'piece' : found.holder === g.groundAt(c.x, c.y) ? 'ground' : found.holder.id;
}, id);

test('your list\'s rows and headings end where its scrollbar begins (Maynard, 12-20: a grid\'s, as the skills\' is, its scrollbar beside its rows, not over them or its headings); something dragged near its bottom scrolls it down, near its top up', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, pack = give('small_backpack');
        g.equipAll(g.getPlayerCore());
        for (let i = 0; i < 40; i++) g.addItem(pack, g.makeItem('dagger'), true);
        return {pack:pack.id};
    });
    await page.keyboard.press('i');
    await page.locator(`[data-toggle="${ids.pack}"]`).click();
    const rows = page.locator('.hc-rag-area .hc-rag-scroll'),
        widths = await page.evaluate(() => {
            const area = document.querySelector('.hc-rag-area'), scroller = area.querySelector('.hc-rag-scroll');
            return {
                area:area.clientWidth, scroller:scroller.offsetWidth, inside:scroller.clientWidth,
                head:area.querySelector('.hc-rag-lhead').offsetWidth, row:area.querySelector('.hc-rag-lrow').offsetWidth,
                scrolls:scroller.scrollHeight > scroller.clientHeight
            };
        });
    expect(widths).toEqual({...widths, scrolls:true, scroller:widths.area, row:widths.inside, head:widths.inside});
    // (The pack's row, at the top, held near the bottom of the list, then its top; let go of
    // with Esc)
    const from = await page.locator(`.hc-rag-lrow[data-item="${ids.pack}"]`).boundingBox(), to = await rows.boundingBox();
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 50, from.y + from.height / 2 + 10, {steps:3});
    await page.mouse.move(to.x + 100, to.y + to.height - 6, {steps:6});
    await expect.poll(() => rows.evaluate(el => el.scrollTop)).toBeGreaterThan(100);
    await page.mouse.move(to.x + 100, to.y + 6, {steps:4});
    await expect.poll(() => rows.evaluate(el => el.scrollTop)).toBe(0);
    await page.keyboard.press('Escape');
    await page.mouse.up();
    await expect.poll(() => whereIs(page, ids.pack)).toBe('piece');
});
