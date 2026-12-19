import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, cellOnPage, menuItem, openMenu, T} from './helpers.mjs';

// The items' ids, each with its key; and their labels, as the game words them (Lay down, as a
// piece standing has it). (Maynard, 12-12: Place, Attach, Detach, Snake and Tree are out of
// the menu for now; Dig is Shovel too, with a shovel.)
const IDS = [
    ['sheet', 'H'], ['skills', '⇧K'], ['inventory', 'I'], ['goto', 'G'], ['explore', 'O'], ['swap', 'V'], ['jump', 'J'],
    ['attack', 'F'], ['throw', 'T'], ['use', 'U'], ['dig', '⇧D'], ['rally', 'R'], ['rest', '⇧R'], ['sleep', '⇧S'],
    ['prone', '⇧L']
], ITEMS = IDS.map(([id, key]) => T(id === 'prone' ? 'btn-lay-down' : 'btn-' + id) + ` (${key})`);

/*  The core at (0, 0) with a at (1, 0) linked to it, in a new turn, a selected. Pools are
    2 action points, all of it back each turn, so a can jump. */
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '2';
        g.setGold(1000);
        g.playerPlace(1, 0, core);
        g.playerWait();
        g.setGold(100);
        g.selectedId = g.pieceAt(1, 0).id;
        hc.view.draw();
    });
};

const items = page => page.getByRole('menuitem').filter({visible:true});

test('clicking the selected piece again opens its menu beside it, with what it can do enabled', async ({page}) => {
    await setUp(page);
    await expect(items(page)).toHaveCount(0);
    await openMenu(page);
    await expect(items(page)).toHaveText(ITEMS);
    const disabled = await items(page).evaluateAll(els => els.map(e => e.classList.contains('disabled')));
    // It always has a character sheet (first), its skills (Maynard, 12-18) and an inventory, and can always go to a cell or explore. a
    // can swap with the core and jump; there's nothing to use (Attack and Throw are there
    // anyway: with nothing to throw, it says so); its fists can't dig granite, and it has no
    // shovel; it isn't hurt, so
    // it can't rally, but can rest and sleep (a turn has gone by: its fatigue's under its
    // upper), and lie down.
    expect(disabled).toEqual([
        false, false, false, false, false, false, false, false, false, true, true, true, false, false, false
    ]);
    // Beside the piece.
    const [px, py] = await cellOnPage(page, 1, 0),
        box = await page.getByRole('menu').filter({visible:true}).boundingBox();
    expect(box.x).toBeGreaterThan(px);
    expect(Math.abs(box.y + box.height / 2 - py)).toBeLessThan(box.height / 2);
});

test('the actions are no longer in the footer', async ({page}) => {
    await setUp(page);
    for (const name of ['Place · 5', 'Swap', 'Jump', 'Attach', 'Detach', 'Rally']) {
        await expect(button(page, name)).toHaveCount(0);
    }
});

test('a click anywhere on the board just closes the menu, as does Esc', async ({page}) => {
    await setUp(page);
    const selected = () => page.evaluate(() => hc.app.game.getSelected().id === hc.app.game.pieceAt(1, 0).id);
    await openMenu(page);
    await openMenu(page);                                        // the piece again
    await expect(items(page)).toHaveCount(0);
    await openMenu(page);
    await page.mouse.click(...await cellOnPage(page, 0, 0));    // another piece: not selected
    await expect(items(page)).toHaveCount(0);
    expect(await selected()).toBe(true);
    await openMenu(page);
    await page.mouse.click(...await cellOnPage(page, 2, -1));   // a cell a could move to: it doesn't
    await expect(items(page)).toHaveCount(0);
    expect(await page.evaluate(() => hc.app.game.pieceAt(1, 0) !== null)).toBe(true);
    await openMenu(page);
    await page.mouse.click(...await cellOnPage(page, -3, 2));   // empty board
    await expect(items(page)).toHaveCount(0);
    await openMenu(page);
    await page.keyboard.press('Escape');
    await expect(items(page)).toHaveCount(0);
});

test('picking Swap closes the menu and asks for the piece to swap with', async ({page}) => {
    await setUp(page);
    await openMenu(page);
    await menuItem(page, T('btn-swap')).click();
    await expect(items(page)).toHaveCount(0);
    await expect(page.getByText(T('status-swap'))).toBeVisible();
    await page.mouse.click(...await cellOnPage(page, 0, 0));
    expect(await page.evaluate(() => [hc.app.game.pieceAt(0, 0).id !== hc.app.game.playerCoreId, hc.app.game.getPlayerCore().x])).toEqual([true, 1]);
});

test('Rally in the menu (or R) rallies the selected piece, if it\'s hurt', async ({page}) => {
    await setUp(page);
    const rallying = () => page.evaluate(() => [...hc.app.game.pieces.values()].map(p => !!hc.app.game.effectOn(p, 'rallying')));
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.rallyCost = '0.5';
        g.fixMaxHp(g.pieceAt(1, 0), 3, 1);
    });
    await openMenu(page);
    await menuItem(page, T('btn-rally')).click();
    expect(await rallying()).toEqual([false, true]);
    expect(await page.evaluate(() => hc.app.game.pieceAt(1, 0).ap)).toBe(150);
    // The core isn't hurt: R does nothing.
    await page.evaluate(() => {
        hc.app.game.selectedId = hc.app.game.playerCoreId;
    });
    await page.keyboard.press('r');
    expect(await rallying()).toEqual([false, true]);
});

// (Maynard, 12-12: Place is out of the menu for now, its key too: re-enable this with it)
test.skip('Place in the menu (or P) offers only the empty cells next to the selected piece, and links the new piece to it', async ({page}) => {
    await setUp(page);
    await openMenu(page);
    await menuItem(page, 'Place · 5').click();
    await expect(page.getByText(T('status-place'))).toBeVisible();
    await page.mouse.click(...await cellOnPage(page, -1, 0));   // next to the core, not a: cancels
    expect(await page.evaluate(() => [hc.app.game.pieceAt(-1, 0), hc.view.mode?.id === 'place'])).toEqual([null, false]);
    await page.keyboard.press('p');
    await page.mouse.click(...await cellOnPage(page, 2, 0));
    expect(await page.evaluate(() => {
        const g = hc.app.game, p = g.pieceAt(2, 0);
        return p && p.parentId === g.pieceAt(1, 0).id;
    })).toBe(true);
});

test('each board mode (see BoardModes.js) says what it\'s choosing, and Esc, or a click where it can do nothing, ends it', async ({page}) => {
    await setUp(page);
    // (Pour's flask on a; Go to by Esc only, as a click sets it off)
    const modes = await page.evaluate(() => {
        const g = hc.app.game, flask = g.makeItem('flask', 1);
        g.addItem(g.getSelected(), flask, true);
        return [{id:'place'}, {id:'attach'}, {id:'swap'}, {id:'jump'}, {id:'goto'}, {id:'attack'}, {id:'use'}, {id:'dig'},
            {id:'shovel'}, {id:'shovel', from:{x:1, y:0}}, {id:'pour', itemId:flask.id, wring:false}];
    });
    // (The status in the mode: something, and not what it says without one)
    const start = mode => page.evaluate(mode => {
        const without = hc.statusText.statusText('');
        hc.view.mode = mode;
        const shown = hc.statusText.statusText('');
        return shown !== '' && shown !== without;
    }, mode);
    const now = () => page.evaluate(() => {
        const g = hc.app.game, a = g.getSelected();
        return [hc.view.mode, g.turn, a.x, a.y, a.ap, g.pieces.size];
    });
    const before = await now();
    for (const mode of modes) {
        expect(await start(mode)).toBe(true);
        await page.keyboard.press('Escape');
        expect(await now()).toEqual(before);
        if (mode.id === 'goto') continue;
        await start(mode);
        await page.mouse.click(...await cellOnPage(page, 5, 5));
        expect(await now()).toEqual(before);
    }
});

test('the menu\'s items are what a piece can do on the board, as the game has it (but a move), and its own', async ({page}) => {
    await startGame(page);
    const actions = await page.evaluate(() => Object.keys(hc.Game.PIECE_ACTIONS));
    // (The menu's own: looking at the piece, going by itself, throwing. Not Attach and
    // Detach, out of the menu for now, as Place, Snake and Tree are: Maynard, 12-12; and
    // Shovel's in Dig, with a shovel.)
    const own = ['sheet', 'skills', 'inventory', 'goto', 'explore', 'throw'], out = ['move', 'attach', 'detach', 'shovel'];
    expect([...actions.filter(id => !out.includes(id)), ...own].sort()).toEqual(IDS.map(([id]) => id).sort());
});

test('each menu item with a key shows it after its label', async ({page}) => {
    await startGame(page);
    await page.keyboard.press('Enter');
    const labels = await page.locator('[role=menuitem]').evaluateAll(els => els.map(e => e.textContent));
    expect(labels).toContain(T('btn-sheet') + ' (H)');
    expect(labels).toContain('Inventory (I)');
    expect(labels).toContain('Jump (J)');
    expect(labels).toContain('Rally (R)');
    expect(labels).toContain(T('btn-rest') + ' (⇧R)');     // (Shift+R)
    expect(labels.every(l => /\(⇧?[A-Z]\)$/.test(l))).toBe(true);
});

test('each menu item\'s tooltip ends with its key, from the same table as the key itself (Shift spelled out)', async ({page}) => {
    await startGame(page);
    await page.keyboard.press('Enter');
    const tips = Object.fromEntries(await page.locator('[role=menuitem]').evaluateAll(els => els.map(e => [e.textContent, e.title])));
    expect(tips['Jump (J)']).toBe(T('tip-jump') + ' (J)');
    expect(tips[T('btn-rest') + ' (⇧R)']).toMatch(/ \(Shift\+R\)$/);
    expect(tips[T('btn-lay-down') + ' (⇧L)']).toMatch(/ \(Shift\+L\)$/);
    expect(tips[T('btn-dig') + ' (⇧D)']).toMatch(/ \(Shift\+D\)$/);
    // (Each has its key once: a tooltip's text names none of its own)
    expect(Object.values(tips).every(t => / \((Shift\+)?[A-Z]\)$/.test(t) && !/\((Shift\+)?[A-Z]\) \(\S+\)$/.test(t))).toBe(true);
});
