import {test, expect} from '@playwright/test';
import {
    startGame, clearBoard, cellOnPage, putFixture, sheetTab, T, readName, readData, TEST_CHARACTER, button
} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('attacks, kills, xp and harm go into the combat log, which shows its last lines', async ({page}) => {
    const log = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.apPool = '3';               // (so the turn doesn't end in between)
        c.ap = 300;
        g.addPiece('core', 'enemy', 1, 0);
        g.gameMap.rules.hitMax = 0;                 // a miss
        g.playerAct(c, 1, 0);
        g.gameMap.rules.hitMax = 100;               // then a kill
        g.playerAct(c, 1, 0);
        hc.view.draw();                             // (as the app does after an action: the log's drawn with the board)
        return g.combatLog.map(({turn, ...e}) => [turn === g.turn, e]);
    });
    const you = {owner:'player', core:true, name:'Tess'}, it = {owner:'enemy', core:false};
    expect(log).toEqual([
        [true, {kind:'miss', a:you, d:it, roll:expect.any(Number), chance:0}],
        [true, {kind:'hit', a:you, d:it, roll:expect.any(Number), chance:100, dmg:1}],
        [true, {kind:'destroyed', d:it, linked:0}],
        [true, {kind:'xp', a:you, xp:400, skills:[['unarmed', 400]]}]   // (clearBoard's core has no weapon)
    ]);
    // (Your core by the name you gave it: see TEST_CHARACTER.)
    await expect(page.getByText(/Tess hits Creeper for 1 \(\d+ vs 100%\)\./)).toBeVisible();
    await expect(page.getByText(T('log-destroyed', readName('entities.json5', 'enemies', 'creeper')))).toBeVisible();
    const xp = readData('entities.json5').enemies.creeper.xp;
    await expect(page.getByText(T('log-xp-skills', TEST_CHARACTER.name, xp,
        T('log-xp-skill', readName('skills.json5', 'skills', 'unarmed'), xp)))).toBeVisible();
    
    await putFixture(page, 0, 1, 'harm', {magnitude:1});
    await page.evaluate(() => hc.app.game.playerAct(hc.app.game.getPlayerCore(), 0, 1));
    expect(await page.evaluate(() => hc.app.game.combatLog.at(-1).kind)).toBe('harm');
});

test('K shows and hides the combat log, and it stays that way', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.addPiece('core', 'enemy', 1, 0);
        g.playerAct(c, 1, 0);
        hc.view.draw();
    });
    const line = page.getByText(T('log-destroyed', readName('entities.json5', 'enemies', 'creeper')));
    await expect(line).toBeVisible();
    await page.keyboard.press('k');
    await expect(line).toBeHidden();
    expect(await page.evaluate(() => [hc.cfg.COMBAT_LOG, JSON.parse(localStorage.getItem('hc.prefs')).combatLog])).toEqual([false, false]);
    await page.keyboard.press('k');
    await expect(line).toBeVisible();
});

test('the combat log or, hidden, a button in its place, at the board\'s bottom left (Maynard, 12-20); a ✕ at its top right while pointed at hides it', async ({page}) => {
    const box = page.locator('.hc-logbox'), close = page.locator('.hc-log-close'), show = button(page, T('lbl-log'));
    // Nothing in it yet, it says so
    await page.evaluate(() => {
        hc.app.game.combatLog.length = 0;
        hc.view.draw();
    });
    const none = box.locator('.hc-log-none');
    await expect(box).toBeVisible();
    await expect(none).toBeVisible();
    await expect(none).toHaveText(T('log-none'));
    await expect(show).toBeHidden();
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.addPiece('core', 'enemy', 1, 0);
        g.playerAct(c, 1, 0);
        hc.view.draw();
    });
    await expect(none).toBeHidden();
    // Its ✕ only while it's pointed at, at its top right
    await page.mouse.move(600, 300);
    await expect(close).toBeHidden();
    const b = await box.boundingBox();
    await page.mouse.move(b.x + 40, b.y + b.height - 8);
    await expect(close).toBeVisible();
    const x = await close.boundingBox(), view = page.viewportSize();
    expect(x.x + x.width).toBeGreaterThan(b.x + b.width - 30);
    expect(x.y).toBeLessThan(b.y + 10);
    expect(b.x).toBeLessThan(20);
    expect(b.y + b.height).toBeGreaterThan(view.height - 20);
    await close.click();
    await expect(box).toBeHidden();
    expect(await page.evaluate(() => hc.cfg.COMBAT_LOG)).toBe(false);
    // The button, where it was, in the header no longer
    await expect(show).toBeVisible();
    const s = await show.boundingBox();
    expect([s.x < 20, s.y + s.height > view.height - 20]).toEqual([true, true]);
    await show.click();
    await expect(box).toBeVisible();
    await expect(show).toBeHidden();
    expect(await page.evaluate(() => hc.cfg.COMBAT_LOG)).toBe(true);
});

test('pointing at an enemy with your piece selected shows how each would do against the other', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        g.addEffect(g.addPiece('core', 'enemy', 2, 0), 'exhausted', 2);
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
    });
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    // What it is, its status effects, then the odds (sure combat: see clearBoard), a line
    // each.
    await expect(page.getByText(
        /^Creeper \(level 1\)\nSomething .*\n.*Undead.*\nExhausted \(2 more turns\)\nyou: 100% to hit, 1 damage · it: 100%, 1$/
    )).toBeVisible();
});

test('a piece\'s HP bar shows what critical wounds have taken off its max at its right end, dimmer (Maynard, 12-27)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view, fill = V.ctx.fillRect, out = [];
        g.gameMap.rules.maxHp = '20';
        c.wounds = [];
        g.refreshVitals?.(c);
        // The parts of its HP bar as drawn: [red, green, blue, from (% of its length), length (%)]
        const bar = () => {
            const drawn = [];
            V.ctx.fillRect = function(x, y, w, h) {
                drawn.push([this.fillStyle, x, y, w]);
                return fill.call(this, x, y, w, h);
            };
            V.render(performance.now());
            V.ctx.fillRect = fill;
            const i = drawn.findIndex(d => d[0] === '#ee3333'), [, x0, y0, all] = drawn[i - 1];
            return drawn.slice(i).filter(d => d[2] === y0).map(([color, x, , w]) => [color, Math.round(100 * (x - x0) / all), Math.round(100 * w / all)]);
        };
        const max = g.maxHpOf(c);
        out.push(bar());
        g.addWound(c, 'slashing', max / 4);
        out.push(bar());
        g.addWound(c, 'slashing', max / 4, true);
        out.push(bar(), g.maxHpOf(c) / max);
        return out;
    });
    expect(r[0]).toEqual([['#ee3333', 0, 100]]);
    expect(r[1]).toEqual([['#ee3333', 0, 75]]);
    expect(r[2]).toEqual([['#ee3333', 0, 50], [expect.any(String), 75, 25]]);
    expect(r[2][1][0]).not.toBe('#ee3333');
    expect(r[3]).toBe(0.75);
});

test('a piece\'s status effects show as icons above it, where its bars are below', async ({page}) => {
    // How many white pixels (the icon's strokes: --effect-icon) are in the square where the
    // first icon goes above the piece at (x, y) (see RenderPieces.js: drawIcons).
    // (Drawn first, and with no pan going on, so the piece is where it's looked for.)
    const whiteAbove = (x, y) => page.evaluate(([x, y]) => {
        const V = hc.view, g = hc.app.game, s = V.cam.size,
            p = g.pieceAt(x, y),
            [sx, sy] = V.cellCenter(x, y),
            size = Math.max(8, s * 0.2),
            top = sy - s * (0.37 + (p.id === g.playerCoreId ? hc.cfg.CORE_BORDER : 0)) - size,
            left = sx - s / 2;
        V.stopPan();
        V.render(performance.now());
        const d = V.canvas.getContext('2d').getImageData(Math.round(left * V.dpr), Math.round(top * V.dpr), Math.round(size * V.dpr), Math.round(size * V.dpr)).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) n++;
        return n;
    }, [x, y]);
    await page.evaluate(() => {
        const g = hc.app.game;
        hc.view.cam.size = 80;
        hc.app.centerOn(false);
        g.addEffect(g.getPlayerCore(), 'exhausted', 1);
        // (A weapon in hand, so the icon there is the effect's, not the fist: see below)
        const dagger = g.makeItem('dagger');
        g.addItem(g.getPlayerCore(), dagger);
        dagger.equipped = true;
        g.addPiece('core', 'enemy', 2, 0);
        g.addEffect(g.addPiece('core', 'enemy', -2, 0), 'exhausted', 1);
    });
    // (Once its icon has loaded.)
    await expect.poll(() => whiteAbove(0, 0)).toBeGreaterThan(5);
    expect(await whiteAbove(-2, 0)).toBeGreaterThan(5);
    expect(await whiteAbove(2, 0)).toBe(0);
});

test('a piece of yours with no weapon in hand has a fist over it', async ({page}) => {
    // (Maynard, 12-12: so a weapon dropped doesn't go unnoticed. White pixels where the first
    // icon goes above the core: see the test before.)
    const white = () => page.evaluate(() => {
        const V = hc.view, s = V.cam.size, [sx, sy] = V.cellCenter(0, 0),
            size = Math.max(8, s * 0.2),
            top = sy - s * (0.37 + hc.cfg.CORE_BORDER) - size;
        V.stopPan();
        V.render(performance.now());
        const d = V.canvas.getContext('2d').getImageData(Math.round((sx - s / 2) * V.dpr), Math.round(top * V.dpr),
            Math.round(size * V.dpr), Math.round(size * V.dpr)).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) n++;
        return n;
    });
    await page.evaluate(() => {
        hc.view.cam.size = 80;
        hc.app.centerOn(false);
        hc.app.game.selectedId = hc.app.game.playerCoreId;
    });
    // A dagger in hand: nothing; put away: the fist
    await page.evaluate(() => {
        const g = hc.app.game, dagger = g.makeItem('dagger');
        g.addItem(g.getPlayerCore(), dagger);
        dagger.equipped = true;
    });
    expect(await white()).toBe(0);
    await page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        hc.app.game.equippedIn(c, 'weapon').equipped = false;
    });
    await expect.poll(white).toBeGreaterThan(5);
});

test('a muted status effect shows in the character sheet, but has no icon; a hidden one shows in neither', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view,
            effects = hc.effects.byId;
        effects.set('cursed', {id:'cursed', name:'Cursed', description:'', icon:'battery-low', muted:true, hidden:false});
        effects.set('marked', {id:'marked', name:'Marked', description:'', icon:'battery-low', muted:false, hidden:true});
        V.cam.size = 80;
        hc.app.centerOn(false);
        g.addEffect(c, 'cursed', 5);
        g.addEffect(c, 'marked', 5);
        g.selectedId = c.id;
        // (A weapon in hand: no fist over it, see the test before)
        const dagger = g.makeItem('dagger');
        g.addItem(c, dagger);
        dagger.equipped = true;
    });
    // Drawn once, and time for an icon drawn there to load, then look where they would go.
    await page.evaluate(() => hc.view.render(performance.now()));
    await page.waitForTimeout(300);
    const white = await page.evaluate(() => {
        const V = hc.view, s = V.cam.size, [sx, sy] = V.cellCenter(0, 0),
            size = Math.max(8, s * 0.2),
            top = sy - s * (0.37 + hc.cfg.CORE_BORDER) - size;
        V.stopPan();
        V.render(performance.now());
        const d = V.canvas.getContext('2d').getImageData(Math.round((sx - s / 2) * V.dpr), Math.round(top * V.dpr), Math.round(size * 2 * V.dpr), Math.round(size * V.dpr)).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 240 && d[i + 2] > 240) n++;
        return n;
    });
    expect(white).toBe(0);
    await page.keyboard.press('h');
    await expect(page.getByText('Cursed (5 more turns)', {exact:true})).toBeVisible();
    await expect(page.getByText(/Marked/)).toHaveCount(0);
});

test('H opens the selected piece\'s character sheet', async ({page}) => {
    // (The XP to level up, as the data tunes it)
    const xp = await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        g.addEffect(g.getPlayerCore(), 'exhausted', 1);
        hc.view.draw();
        return '0/' + g.xpRule('xpToLevel', g.getPlayerCore()) / hc.XP_UNIT;
    });
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeVisible();
    for (const text of ['Strength', 'Charisma', 'Melee accuracy', xp, '1/1', '+1 a turn', 'Exhausted (1 more turn)']) {
        await expect(page.getByText(text, {exact:true}).last()).toBeVisible(); // (the sheet's: the info panel shows XP too)
    }
});
