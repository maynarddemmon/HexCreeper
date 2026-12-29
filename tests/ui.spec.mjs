import {readdirSync, readFileSync} from 'node:fs';
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, button, waitForGame, pressStart, T, TEST_CHARACTER, CANCEL, CLOSE, sheetTab} from './helpers.mjs';

// Turn n (of the first morning's), as the info panel has it
const dayTurn = n => T('info-turn-value', '1.' + String(n).padStart(3, '0'), 'Dawn');

const settingsTitle = page => page.getByText(T('tip-settings'), {exact:true}).filter({visible:true});

test('every color the code names is one of index.html\'s: one that isn\'t draws in whatever was last drawn in', () => {
    const files = dir => readdirSync(dir, {withFileTypes:true}).flatMap(f => f.isDirectory() ? files(`${dir}/${f.name}`) : [`${dir}/${f.name}`]),
        namesIn = (s, re) => new Set([...s.matchAll(re)].map(m => m[1])),
        defined = namesIn(readFileSync('index.html', 'utf8'), /(--[a-z][\w-]*)\s*:/g),
        // (Not those the code sets, nor those put together from parts: '--solid-' + id)
        named = files('js/hc').flatMap(f => [...namesIn(readFileSync(f, 'utf8').replace(/setProperty\('[^']*'/g, ''), /['(](--[a-z][\w-]*\w)[')]/g)]);
    expect(named.length).toBeGreaterThan(30);
    expect([...new Set(named)].filter(n => !defined.has(n))).toEqual([]);
});

test('the header has every button; the turn, in the info panel, is End Turn', async ({page}) => {
    await startGame(page);
    const headerHeight = await page.evaluate(() => hc.cfg.HEADER_HEIGHT);
    // (The combat log's at the board's bottom left: Maynard, 12-20, see combat-ui.spec)
    for (const name of ['Center', 'Save', 'Export', 'Import', 'New game', 'Settings', 'Help']) {
        await expect(button(page, name)).toBeVisible();
        expect((await button(page, name).boundingBox()).y).toBeLessThan(headerHeight);
    }
    // The turn, after the selected piece, in the info panel (Maynard, 12-13: End Turn was in
    // the header); "End Turn" under the pointer, or focused
    const endTurn = button(page, T('btn-end-turn')),
        selected = page.getByText(T('info-selected-value', TEST_CHARACTER.name, 1), {exact:true});
    await expect(selected).toBeVisible();
    await expect(endTurn).toHaveText(dayTurn(1));
    const [a, b] = [await selected.boundingBox(), await endTurn.boundingBox()];
    expect(b.y).toBeGreaterThan(headerHeight);
    expect(Math.abs(a.y - b.y)).toBeLessThan(5);
    expect(b.x).toBeGreaterThan(a.x + 20);
    await endTurn.hover();
    await expect(endTurn).toHaveText(T('btn-end-turn'));
    await endTurn.click();
    expect(await page.evaluate(() => hc.app.game.turn)).toBe(2);
    await page.mouse.move(600, 600);
    await expect(endTurn).toHaveText(dayTurn(2));
    // Focused (Tab, say), "End Turn" too; Enter ends the turn
    await endTurn.focus();
    await expect(endTurn).toHaveText(T('btn-end-turn'));
    await page.keyboard.press('Enter');
    await expect.poll(() => page.evaluate(() => hc.app.game.turn)).toBe(3);
    await endTurn.blur();
    await expect(endTurn).toHaveText(dayTurn(3));
    // With nothing selected, just the turn
    await page.evaluate(() => {
        hc.app.game.selectedId = null;
        hc.view.draw();
    });
    await expect(selected).toHaveCount(0);
    await expect(endTurn).toHaveText(dayTurn(3));
});

test('End Turn takes up as much as the turn it takes the place of, so a pointer at the far end of that stays over it (Maynard, 12-29: it flickered)', async ({page}) => {
    await startGame(page);
    const endTurn = button(page, T('btn-end-turn')), was = await endTurn.boundingBox();
    // (Every label it's had from here on)
    await page.evaluate(name => {
        const el = document.querySelector(`[aria-label="${name}"]`), said = window.said = [];
        new MutationObserver(() => {if (said.at(-1) !== el.textContent) said.push(el.textContent);}).observe(el, {childList:true, characterData:true, subtree:true});
    }, T('btn-end-turn'));
    for (let i = 0; i < 6; i++) {
        await page.mouse.move(was.x + was.width - 3 + i % 2, was.y + was.height / 2);
        await page.waitForTimeout(40);
    }
    await expect(endTurn).toHaveText(T('btn-end-turn'));
    expect(Math.abs((await endTurn.boundingBox()).width - was.width)).toBeLessThan(1);
    expect(await page.evaluate(() => window.said)).toEqual([T('btn-end-turn')]);
    // (Underlined only as far as its words go)
    await expect.poll(() => endTurn.evaluate(el => {
        const words = document.createRange();
        words.selectNodeContents(el);
        const {right} = words.getBoundingClientRect(), {left, width} = el.getBoundingClientRect(), line = parseFloat(getComputedStyle(el, '::after').width);
        return line < width - 10 && line > right - left - 1 && line < right - left + 12;
    })).toBe(true);
    // Gone from it, it's the turn's own width again
    await page.mouse.move(600, 600);
    await expect(endTurn).toHaveText(dayTurn(1));
    expect(Math.abs((await endTurn.boundingBox()).width - was.width)).toBeLessThan(1);
});

test('the Inventory shows the piece\'s gold and all your pieces\', "held / total", at the top right, level with the load bar', async ({page}) => {
    await startGame(page);
    // (37 on your core, 5 on another piece of yours)
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), q = g.addPiece('core', 'player', 1, 0, c.id);
        g.setGold(37);
        g.addItem(q, g.makeItem(hc.ITEM_GOLD, 5), true);
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    const gold = page.locator('[data-gold]'), load = page.locator('[data-load]');
    await expect(gold).toHaveText('37 / 42');
    const [g, l] = [await gold.boundingBox(), await load.boundingBox()];
    expect(Math.abs(g.y - l.y)).toBeLessThan(1);
    expect(g.x).toBeGreaterThan(l.x + l.width);
});

test('help opens on a first visit only, loaded from data/help.txt', async ({page}) => {
    await startGame(page, {skipHelp:false});
    const title = page.getByText(T('dlg-help-title'), {exact:true}).filter({visible:true});
    await expect(title).toBeVisible();
    await expect(page.getByText(/You play an adventurer in a town beside the mountains/)).toBeVisible();
    await button(page, CLOSE).click();
    await expect(title).toHaveCount(0);

    await page.reload();
    await waitForGame(page);
    await page.waitForTimeout(300);
    await expect(title).toHaveCount(0);

    await button(page, T('lbl-help')).click();
    await expect(title).toBeVisible();
});

test('keys are ignored while a dialog is open', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await button(page, T('tip-settings')).click();
    await expect(settingsTitle(page)).toBeVisible();
    await page.keyboard.press('Enter');   // closes the dialog (its default button), not the turn
    expect(await page.evaluate(() => hc.app.game.turn)).toBe(1);
});

test('Settings shows the game\'s seed, and its button copies it (or says it couldn\'t)', async ({page}) => {
    await startGame(page);
    // (A clipboard that keeps what it's given, or refuses)
    await page.evaluate(() => {
        window.copied = [];
        window.refuse = false;
        Object.defineProperty(navigator, 'clipboard', {configurable:true, value:{
            writeText: text => window.refuse ? Promise.reject(new Error('no')) : Promise.resolve(window.copied.push(text))
        }});
    });
    const seed = String(await page.evaluate(() => hc.app.game.seed));
    await button(page, T('tip-settings')).click();
    await expect(page.getByText(T('settings-game'), {exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.locator('[data-seed]').filter({visible:true})).toHaveText(seed);
    
    await button(page, T('lbl-copy-seed')).click();
    await expect(page.getByText(T('settings-seed-copied'), {exact:true}).filter({visible:true})).toBeVisible();
    expect(await page.evaluate(() => window.copied)).toEqual([seed]);
    await expect(page.getByText(T('settings-seed-copied'), {exact:true}).filter({visible:true})).toHaveCount(0); // (after a while)
    
    await page.evaluate(() => {window.refuse = true;});
    await button(page, T('lbl-copy-seed')).click();
    await expect(page.getByText(T('settings-seed-not-copied'), {exact:true}).filter({visible:true})).toBeVisible();
    expect(await page.evaluate(() => window.copied)).toEqual([seed]);
});

test('New Game shows the map\'s brief, which warns once the game has started', async ({page}) => {
    await startGame(page);
    const warning = page.getByText(T('brief-abandons')).filter({visible:true});
    await button(page, T('lbl-new-game')).click();
    await expect(page.getByRole('textbox', {name:T('brief-seed'), exact:true}).filter({visible:true})).toBeVisible();
    await expect(warning).toHaveCount(0);
    await button(page, CANCEL).click();
    
    await button(page, T('btn-end-turn')).click();
    await button(page, T('lbl-new-game')).click();
    await expect(warning).toBeVisible();
    await pressStart(page);
    expect(await page.evaluate(() => hc.app.game.turn)).toBe(1);
});

test('losing the core offers to play again', async ({page}) => {
    await startGame(page);
    await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 50, 50);
        g.damage(g.getPlayerCore(), 99, e);
        hc.view.draw();
    });
    await expect(page.getByText(T('dlg-game-over-title'), {exact:true}).filter({visible:true})).toBeVisible();
    await button(page, T('btn-play-again')).click();
    await pressStart(page);
    expect(await page.evaluate(() => [hc.app.game.over, hc.app.game.turn])).toEqual([false, 1]);
});

test('after losing, recentering goes to the start cell', async ({page}) => {
    await startGame(page);
    await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 50, 50);
        g.damage(g.getPlayerCore(), 99, e);
        hc.view.cam.x = 40; hc.view.cam.y = -30;
        hc.view.draw();
    });
    await button(page, CLOSE).click();
    await button(page, T('lbl-center')).click();
    await expect.poll(() => page.evaluate(() => [hc.view.cam.x, hc.view.cam.y])).toEqual([0, 0]); // after the pan
    
    await page.evaluate(() => {hc.view.cam.x = 40; hc.view.cam.y = -30;});
    await page.keyboard.press('s');
    await expect.poll(() => page.evaluate(() => [hc.view.cam.x, hc.view.cam.y])).toEqual([0, 0]); // after the pan
});

test('S follows the selected piece as it moves, or Tab\'s, till a click that lets go of it', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // A second piece of yours, selected, the view off somewhere else (each with AP to move)
    await page.evaluate(() => {
        const g = hc.app.game, p = g.addPiece('core', 'player', 4, 0);
        g.selectedId = p.id;
        p.ap = g.getPlayerCore().ap = 300;
        hc.view.panTo(...hc.hex.center(20, 20), false);
        hc.view.draw();
    });
    // (Whether the camera's centered on the selected piece, once its pan is done)
    const onSelected = () => expect.poll(() => page.evaluate(() => {
        const p = hc.app.game.getSelected(), [wx, wy] = hc.hex.center(p.x, p.y);
        return [Math.hypot(hc.view.cam.x - wx, hc.view.cam.y - wy) < 1e-6, hc.view.following()];
    })).toEqual([true, true]);
    await page.keyboard.press('s');
    await onSelected();
    const at = () => page.evaluate(() => {
        const p = hc.app.game.getSelected();
        return [p.id, p.x, p.y];
    });
    const before = await at();
    await page.keyboard.press('d');   // east
    expect((await at())[1]).toBe(before[1] + 1);
    await onSelected();
    // Tab: your core, followed
    await page.keyboard.press('Tab');
    const core = await at();
    expect(core[0]).not.toBe(before[0]);
    await onSelected();
    // A click that moves it: still following
    await page.mouse.click(...await cellOnPage(page, core[1] - 1, core[2]));
    expect((await at())[1]).toBe(core[1] - 1);
    await onSelected();
    // A click on it: still following. (It opens its menu: Esc closes it.)
    await page.mouse.click(...await cellOnPage(page, core[1] - 1, core[2]));
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => hc.view.following())).toBe(true);
    // A click that does nothing: no longer; the camera stays where it is as it moves.
    await page.mouse.click(...await cellOnPage(page, -4, 4));
    expect(await page.evaluate(() => hc.view.following())).toBe(false);
    const cam = await page.evaluate(() => hc.view.camTarget());
    await page.keyboard.press('a');   // west
    await page.waitForTimeout(100);
    expect(await page.evaluate(() => hc.view.camTarget())).toEqual(cam);
});

test('the Center button turns following on and off, and shows which; S turns it on', async ({page}) => {
    await startGame(page);
    const center = button(page, T('lbl-center')),
        state = async () => [await page.evaluate(() => hc.view.following()),
            await center.evaluate(e => e.classList.contains('on'))];
    expect(await state()).toEqual([false, false]);
    await center.click();
    await expect.poll(state).toEqual([true, true]);
    await center.click();
    await expect.poll(state).toEqual([false, false]);
    for (let i = 0; i < 2; i++) {
        await page.keyboard.press('s');
        await expect.poll(state).toEqual([true, true]);
    }
});

test('click on one of your pieces selects it', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), [dx, dy] = hc.hex.dirs[1];
        g.setGold(100); g.playerPlace(dx, dy, c); g.playerWait();
        g.selectedId = c.id;
        hc.app.centerOn(false);
    });
    const [dx, dy] = await page.evaluate(() => hc.hex.dirs[1]),
        pt = await cellOnPage(page, dx, dy);
    await page.mouse.click(pt[0], pt[1]);
    expect(await page.evaluate(() => hc.app.game.selectedId !== hc.app.game.playerCoreId && hc.app.game.getPlayerCore().x === 0)).toBe(true);
});

test('clicking a cell the selected piece can jump to jumps it there', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.apPool = '2';
        g.getPlayerCore().ap = 200;
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
    });
    const core = () => page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        return [c.x, c.y, c.ap];
    });
    // Hovering shows it there, as a ghost, and a click jumps.
    await page.mouse.move(...await cellOnPage(page, 2, -1));
    expect(await page.evaluate(() => hc.view.jumpAt(hc.app.game.getPlayerCore(), hc.view.hover))).toEqual({x:2, y:-1});
    await page.mouse.click(...await cellOnPage(page, 2, -1));
    // (Spent, so the turn ended, and it got a point back.)
    expect(await core()).toEqual([2, -1, 100]);
});

test('alt-click on a piece the selected one can swap with swaps them; a click selects it', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, c);
        g.playerWait();
        g.selectedId = c.id;
        hc.app.centerOn(false);
    });
    const state = () => page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return {core:[c.x, c.y], selected:[g.getSelected().x, g.getSelected().y]};
    });
    // Alt held over it: shown as the pair swapped
    await page.mouse.move(...await cellOnPage(page, 1, 0));
    await page.keyboard.down('Alt');
    expect(await page.evaluate(() => [hc.view.alt, !!hc.view.swapAt(hc.app.game.getSelected(), hc.view.hover)])).toEqual([true, true]);
    await page.mouse.click(...await cellOnPage(page, 1, 0));
    await page.keyboard.up('Alt');
    expect(await state()).toEqual({core:[1, 0], selected:[1, 0]});
    // A plain click on the other piece selects it.
    await page.mouse.click(...await cellOnPage(page, 0, 0));
    expect(await state()).toEqual({core:[1, 0], selected:[0, 0]});
});

test('keyboard moves the selected piece, but not the arrow keys; Space ends the turn', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const at = () => page.evaluate(() => [hc.app.game.getPlayerCore().x, hc.app.game.getPlayerCore().y, hc.app.game.turn]);
    await page.keyboard.press('ArrowRight');
    expect(await at()).toEqual([0, 0, 1]);
    await page.keyboard.press('d');   // east
    expect(await at()).toEqual([1, 0, 2]);
    await page.keyboard.press('Space');
    expect(await at()).toEqual([1, 0, 3]);
});

test('W and X go up and down, zigzagging, and to the other side when the next is blocked', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // (With one piece, each move ends the turn.)
    const core = () => page.evaluate(() => [hc.app.game.getPlayerCore().x, hc.app.game.getPlayerCore().y]),
        press = key => page.keyboard.press(key);
    // Up-left (Q), then up-right (E): straight up two rows.
    await press('w');
    expect(await core()).toEqual([0, -1]);
    await press('w');
    expect(await core()).toEqual([1, -2]);
    // Down, which goes left (Z) next, back the way it came; then right (C).
    await press('x');
    expect(await core()).toEqual([0, -1]);
    await press('x');
    expect(await core()).toEqual([0, 0]);
    // Up-left is next, but blocked, so up-right.
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.terrain.set(g.key(0, -1), g.makeWall(0, -1, 'boulder'));
    });
    await press('w');
    expect(await core()).toEqual([1, -1]);
});

test('Enter opens the selected piece\'s menu; the arrow keys move between its items, and Enter picks one', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {hc.app.game.setGold(100); hc.view.draw();});
    const focused = () => page.evaluate(() => document.activeElement?.textContent ?? '');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => hc.view.menuOpen)).toBe(true);
    expect(await focused()).toMatch(/^Character/);
    await page.keyboard.press('ArrowUp');     // wraps round to the last item that can be used
    expect(await focused()).toMatch(/^Lay down/);
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toMatch(/^Character/);
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toMatch(/^Skills/);
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toMatch(/^Traits/);
    await page.keyboard.press('ArrowDown');
    expect(await focused()).toMatch(/^Inventory/);
    for (let i = 0; i < 12 && !/^Go to/.test(await focused()); i++) await page.keyboard.press('ArrowDown');
    expect(await focused()).toMatch(/^Go to/);
    // Its focus looks as hovering does (see .hc-Btn:focus-visible).
    const [focusedBg, blurredBg] = await page.evaluate(() => {
        const btn = document.activeElement, focused = getComputedStyle(btn).backgroundColor;
        btn.blur();
        return [focused, getComputedStyle(btn).backgroundColor];
    });
    expect(focusedBg).not.toBe(blurredBg);
    await page.evaluate(() => {
        const V = hc.view;
        V.menuOpen = false;
        hc.view.draw();
    });
    await page.keyboard.press('Enter');
    for (let i = 0; i < 12 && !/^Go to/.test(await focused()); i++) await page.keyboard.press('ArrowDown');
    await page.keyboard.press('Enter');       // the focused item's
    await expect(page.getByText(T('status-goto'))).toBeVisible();
    expect(await page.evaluate(() => [hc.view.menuOpen, hc.app.game.turn])).toEqual([false, 1]);
    // Space, with the menu open, ends the turn (no button takes it), and the menu stays open.
    await page.keyboard.press('Escape');
    await page.keyboard.press('Enter');
    expect(await page.evaluate(() => hc.view.menuOpen)).toBe(true);
    await page.keyboard.press('Space');
    await expect.poll(() => page.evaluate(() => [hc.view.menuOpen, hc.app.game.turn])).toEqual([true, 2]);
});

test('nearing the edge of the board pans it by one hex; elsewhere it stays put', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // The core 20px outside the follow margin on the right, so one step east brings it in.
    const start = await page.evaluate(() => {
        const V = hc.view;
        hc.app.centerOn(false);
        V.cam.x -= (V.W / 2 - (V.W / 2 * hc.cfg.FOLLOW_MARGIN / 100 + 20)) / V.cam.size;
        V.draw();
        return V.cam.x;
    });
    await page.keyboard.press('a'); // west: away from the edge, so no pan
    expect(await page.evaluate(() => hc.view.cam.x)).toBe(start);
    await page.keyboard.press('Space');
    await page.keyboard.press('d'); // back east
    await page.keyboard.press('Space');
    await page.keyboard.press('d'); // east, within the margin
    expect(await page.evaluate(() => hc.view.camTarget()[0])).toBe(start + 1); // panning there...
    await expect.poll(() => page.evaluate(() => hc.view.cam.x)).toBe(start + 1); // ...and there
});

test('the follow margin is a preference, kept from 5 to 45%', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => {
        const out = [hc.cfg.FOLLOW_MARGIN];
        hc.settings.set('followMargin', 99);
        out.push(hc.cfg.FOLLOW_MARGIN, JSON.parse(localStorage.getItem('hc.prefs')).followMargin);
        hc.settings.set('followMargin', 2);
        return [...out, hc.cfg.FOLLOW_MARGIN];
    })).toEqual([30, 45, 45, 5]);
});

test('the canvas keeps its pixels matched to its size on the page as the window resizes', async ({page}) => {
    await startGame(page);
    // Its size on the page times the pixel ratio, and its backing store's
    const sizes = () => page.evaluate(() => {
        const c = hc.view.canvas, r = c.getBoundingClientRect();
        return [[Math.round(r.width * devicePixelRatio), Math.round(r.height * devicePixelRatio)], [c.width, c.height]];
    });
    for (const [width, height] of [[1280, 500], [900, 700], [1280, 720]]) {
        await page.setViewportSize({width, height});
        await expect.poll(async () => {
            const [shown, store] = await sizes();
            return shown.join() === store.join();
        }).toBe(true);
    }
});

test('the selection stays on a piece after it moves', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, core);
        g.playerPlace(-1, 0, core);
        g.playerWait();
        const a = g.pieceAt(1, 0);
        g.selectedId = a.id;
        g.playerAct(a, 2, 0);
        return [g.selectedId === a.id, g.canMove(a), g.turn];
    });
    expect(r).toEqual([true, false, 2]); // a can't move again, but stays selected
});

test('the info panel: the map on a line (its seed is in Settings), then the selected piece\'s name, level and bars', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setNeed(c, 'thirst', 0);
        g.setHp(c, 1);
        hc.view.draw();
        return [g.gameMap.name, g.maxHpOf(c), g.needBounds(c, 'thirst').max / 100];
    });
    const [map, maxHp, maxThirst] = r;
    await expect(page.getByText(map, {exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.getByText(/seed/i).filter({visible:true})).toHaveCount(0);
    await expect(page.getByText(T('info-selected-value', TEST_CHARACTER.name, 1), {exact:true})).toBeVisible();
    const bar = label => page.locator('.myt-HudBar').filter({has:page.getByText(label, {exact:true})});
    for (const label of ['AP', 'HP', 'Thirst', 'Hunger', 'Fatigue', 'XP']) await expect(bar(label)).toBeVisible();
    await expect(bar('HP')).toContainText(`1/${maxHp}`);
    await expect(bar('Thirst')).toContainText(`0/${maxThirst}`);
    await expect(bar('AP')).toContainText('1/1');
    // Another piece, selected: its own
    await page.evaluate(() => {
        const g = hc.app.game;
        g.setGold(100);
        const {x, y} = g.placeCells(g.getPlayerCore())[0];
        g.playerPlace(x, y, g.getPlayerCore());
        g.selectedId = g.pieceAt(x, y).id;
        g.pieceAt(x, y).parentId = null;
        hc.view.draw();
    });
    // (Its name a button, there being two: Maynard, 12-26)
    await expect(page.getByText(T('info-party', T('info-detached')), {exact:true})).toBeVisible();
    await expect(page.getByText(T('info-selected-rest', 1), {exact:true})).toBeVisible();
});

test('the info panel: a need\'s value is green while it does the piece good, red while it harms it; AP past whole points is lighter', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const bar = label => page.locator('.myt-HudBar').filter({has:page.getByText(label, {exact:true})});
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), b = n => g.needBounds(c, n);
        g.gameMap.rules.thirstHighAPRecovery = '0.1';
        g.gameMap.rules.hungerLowHp = '-0.25';
        g.gameMap.rules.fatigueLowStats = '0';
        g.gameMap.rules.fatigueLowAPRecovery = '0';
        g.gameMap.rules.fatigueLowHp = '0';
        g.setNeed(c, 'thirst', b('thirst').max);
        g.setNeed(c, 'hunger', b('hunger').min);
        g.setNeed(c, 'fatigue', b('fatigue').min);    // low, but it does nothing
        c.ap = 150;
        g.gameMap.rules.apPool = '2';
        hc.view.draw();
    });
    const color = async label => (await bar(label).locator('.myt-PlainText').last().evaluate(e => e.style.color));
    // (Polled: draw waits for the next frame.)
    await expect.poll(() => color('Thirst')).toBe('var(--gain)');
    await expect.poll(() => color('Hunger')).not.toBe('var(--ink)');
    expect(await color('Hunger')).toContain('var(--');
    expect(await color('Hunger')).not.toBe('var(--gain)');
    expect(await color('Fatigue')).toBe(await color('XP'));
    // The AP bar: a whole point in white, the half past it lighter
    const widths = await bar('AP').evaluate(e => [...e.querySelectorAll('div')].filter(d => d.style.backgroundColor.includes('ap-bar'))
        .map(d => [d.style.backgroundColor, parseFloat(d.style.width)]));
    const full = widths.find(([c]) => c === 'var(--ap-bar)')[1], partial = widths.find(([c]) => c.includes('partial'))[1];
    expect(partial).toBeCloseTo(full * 1.5, 0);
});

test('with more than one piece of yours, the name in the info panel opens a menu of them (Maynard, 12-26): one picked is selected, and brought into view', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const party = page.locator('.myt-PartyBtn'), turn = button(page, T('btn-end-turn')),
        choices = page.getByRole('menuitem').filter({visible:true}),
        selected = () => page.evaluate(() => hc.app.game.getSelected().name);
    // (Alone, only its name, as it was)
    await expect(party).toBeHidden();
    await expect(page.getByText(T('info-selected-value', TEST_CHARACTER.name, 1), {exact:true})).toBeVisible();
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.name = 'Tess';
        for (const [name, x] of [['Bram', 1], ['Ana', 40]]) g.addPiece('core', 'player', x, 0, c.id).name = name;
        g.selectedId = c.id;
        hc.app.centerOn(false);
        hc.view.draw();
    });
    await expect(party).toHaveText('Tess ▾');
    await expect(page.getByText(T('info-selected-rest', 1), {exact:true})).toBeVisible();
    // (The level and the turn after it)
    const [a, b, c] = [await party.boundingBox(), await page.getByText(T('info-selected-rest', 1), {exact:true}).boundingBox(), await turn.boundingBox()];
    expect(b.x).toBeGreaterThan(a.x + a.width - 2);
    expect(c.x).toBeGreaterThan(b.x + 20);
    // Clicked, the menu, under it; again, or Esc, or a click on the board, it closes
    await party.click();
    await expect(choices).toHaveText([/^Tess · HP \d+\/\d+$/, /^Bram · HP/, /^Ana · HP/]);
    expect((await choices.first().boundingBox()).y).toBeGreaterThan(a.y + a.height - 2);
    await party.click();
    await expect(choices).toHaveCount(0);
    await party.click();
    await expect(choices).toHaveCount(3);
    await page.keyboard.press('Escape');
    await expect(choices).toHaveCount(0);
    await party.click();
    await page.mouse.click(...await cellOnPage(page, -3, 3));
    await expect(choices).toHaveCount(0);
    expect(await selected()).toBe('Tess');
    // Picked, it's selected, the camera where it was
    const cam = () => page.evaluate(() => hc.view.camTarget()), was = await cam();
    await party.click();
    await choices.filter({hasText:'Bram'}).click();
    await expect.poll(selected).toBe('Bram');
    await expect(party).toHaveText('Bram ▾');
    await expect(choices).toHaveCount(0);
    expect(await cam()).toEqual(was);
    // (The board's keys still its own: Space ends the turn)
    const n = await page.evaluate(() => hc.app.game.turn);
    await page.keyboard.press('Space');
    await expect.poll(() => page.evaluate(() => hc.app.game.turn)).toBe(n + 1);
    // One off the screen: the board goes to it
    await party.click();
    await choices.filter({hasText:'Ana'}).click();
    await expect.poll(selected).toBe('Ana');
    await expect.poll(() => page.evaluate(() => {
        const V = hc.view, q = hc.app.game.getSelected(), [x, y] = V.cellCenter(q.x, q.y);
        return x > 0 && x < V.W && y > 0 && y < V.H;
    })).toBe(true);
    // As Tab does
    await page.keyboard.press('Tab');
    await expect.poll(selected).toBe('Tess');
    await expect.poll(() => page.evaluate(() => {
        const V = hc.view, q = hc.app.game.getSelected(), [x, y] = V.cellCenter(q.x, q.y);
        return x > 0 && x < V.W && y > 0 && y < V.H;
    })).toBe(true);
});
