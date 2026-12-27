import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, openMenu, menuItem, T, sheetTab, CANCEL, CLOSE, CONFIRM} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.rules.statPointsPerLevel = '2';
        g.gameMap.rules.xpToLevel = '20 * level';
        g.gameMap.rules.maxHp = '10 + con / 2';
        g.selectedId = g.playerCoreId;
        hc.view.draw();
    });
});

// The core gains xp (in points) and reaches the next level.
const levelUp = page => page.evaluate(() => {
    const g = hc.app.game, c = g.getPlayerCore();
    g.gainXp(c, g.xpRule('xpToLevel', c) - c.xp);
});

test('a level up gives the statPointsPerLevel rule\'s stat points, of the new level', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [{...c.statPoints}];
        g.gameMap.rules.statPointsPerLevel = 'level';
        g.gainXp(c, 2000);    // to level 2
        out.push({...c.statPoints});
        g.gainXp(c, 4000);    // to level 3
        out.push({...c.statPoints});
        return out;
    });
    expect(r).toEqual([{available:0, spent:0}, {available:2, spent:0}, {available:5, spent:0}]);
});

test('spending stat points raises the stats, with max HP and HP following; never more than there are, nor less than 0', async ({page}) => {
    await levelUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 3, 0);
        delete c.fixedHp;                 // (clearBoard fixes it)
        g.updateMaxHp(c);
        g.setHp(c, Infinity);
        const hp = [g.hpOf(c), g.maxHpOf(c)],
            refused = [
                g.spendStatPoints(c, {con:3}),
                g.spendStatPoints(c, {con:3, str:-1}),
                g.spendStatPoints(c, {luck:1}),
                g.spendStatPoints(c, {con:0.5}),
                g.spendStatPoints(e, {con:1})
            ],
            done = g.spendStatPoints(c, {con:2});
        return {hp, refused, done, con:c.stats.con, after:[g.hpOf(c), g.maxHpOf(c)], points:{...c.statPoints}};
    });
    // 10 + con / 2, rounded down: 15, then 16 with con 12.
    expect(r).toEqual({hp:[15, 15], refused:[false, false, false, false, false], done:true, con:12, after:[16, 16], points:{available:0, spent:2}});
});

test('the sheet spends stat points: + and −, what would change in green, Confirm any time (Maynard, 12-18: points can be kept); Cancel and Confirm only once a point\'s put in, till then Close (Maynard, 12-20)', async ({page}) => {
    await levelUp(page);
    await page.keyboard.press('h');
    const raise = stat => page.getByRole('button', {name:T('sheet-raise', stat)}),
        lower = stat => page.getByRole('button', {name:T('sheet-lower', stat)}),
        confirm = button(page, CONFIRM),
        points = page.getByText(T('sheet-points')).locator('xpath=..');
    await expect(points).toContainText('2');
    await expect(lower('Strength')).toHaveClass(/disabled/);   // not below what it was
    await expect(button(page, CLOSE)).toBeVisible();
    await expect(button(page, CANCEL)).toBeHidden();
    await raise('Strength').click();
    await expect(button(page, CANCEL)).toBeVisible();
    await expect(confirm).not.toHaveClass(/disabled/);
    await lower('Strength').click();
    await expect(button(page, CLOSE)).toBeVisible();
    await expect(button(page, CANCEL)).toBeHidden();
    await raise('Strength').click();
    await raise('Strength').click();
    await expect(raise('Agility')).toHaveClass(/disabled/);    // none left
    await expect(points).toContainText('0');
    await expect(confirm).not.toHaveClass(/disabled/);
    // Strength 10, would be 12, in green; and melee accuracy (str + level) 12, would be 14.
    const green = await page.locator('span').filter({hasText:/^1[24]$/}).evaluateAll(els => els.map(e => [e.textContent, getComputedStyle(e).color]));
    expect(green.map(([t]) => t).sort()).toEqual(['12', '14']);
    expect(new Set(green.map(([, c]) => c)).size).toBe(1);
    await lower('Strength').click();
    await raise('Constitution').click();
    await confirm.click();
    expect(await page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        return [c.stats.str, c.stats.con, c.statPoints];
    })).toEqual([11, 11, {available:0, spent:2}]);
});

test('a point up a stat costs the statCost rule\'s (Maynard, 12-18): 1 up to 2 above its base, then 1 more every 2; 1 below it; spent only if there are enough, some kept', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), base = g.templateOf(c).base.str;
        c.stats.str = base;
        c.statPoints.available = 5;
        const costs = [-1, 0, 1, 2, 3, 4, 5, 6].map(d => g.statPointCost(base + d, base)),
            three = g.statAddsCost(c, {str:3});
        return {costs, three, back:g.statChangeCost(base, base, base - 2), spent:[g.spendStatPoints(c, {str:5}),
            g.spendStatPoints(c, {str:3}), c.stats.str - base, c.statPoints.available, g.hasPointsToSpend(c)]};
    });
    expect(r).toEqual({costs:[1, 1, 1, 1, 2, 2, 3, 3], three:4, back:-2, spent:[false, true, 3, 1, true]});
});

test('Cancel puts the points back; without points the sheet only shows, with Close', async ({page}) => {
    await levelUp(page);
    const wil = await page.evaluate(() => hc.app.game.getPlayerCore().stats.wil);
    await page.keyboard.press('h');
    await page.getByRole('button', {name:T('sheet-raise', T('stat-wil'))}).click();
    await button(page, CANCEL).click();
    expect(await page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        return [c.stats.wil, c.statPoints];
    })).toEqual([wil, {available:2, spent:0}]);
    // (Nor skill points: see skills.spec)
    await page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        c.statPoints.available = c.skillPoints.available = 0;
    });
    await page.keyboard.press('h');
    await expect(page.getByText(T('sheet-points'))).toBeHidden();
    await expect(page.getByRole('button', {name:T('sheet-raise', T('stat-wil'))})).toBeHidden();
    await expect(button(page, CANCEL)).toBeHidden();
    await button(page, CLOSE).click();
    await expect(page.getByText(T('stat-str'), {exact:true})).toBeHidden();
});

test('Character is first in the menu, and pulses while the piece has stat points to spend (Maynard, 12-18), till its Character page has shown them; skill points pulse Skills (12-20)', async ({page}) => {
    await openMenu(page);
    const item = menuItem(page, T('btn-sheet'));
    await expect(page.getByRole('menuitem').filter({visible:true}).first()).toHaveText(T('btn-sheet') + ' (H)');
    await expect(item).not.toHaveClass(/attention/);
    await levelUp(page);
    await expect(item).toHaveClass(/attention/);
    await item.click();
    await expect(page.getByText(T('sheet-points'))).toBeVisible();
    // Shown, kept: no longer, but its tooltip still says there are points
    await button(page, CLOSE).click();
    await openMenu(page);
    await expect(item).not.toHaveClass(/attention/);
    await expect(item).toHaveAttribute('title', T('tip-sheet-points') + ' (H)');
    await page.keyboard.press('Escape');
    // Skill points only, from the next level up: Skills, not Character (its tooltip still
    // says there are points)
    await levelUp(page);
    await page.evaluate(() => {hc.app.game.getPlayerCore().statPoints.available = 0;});
    await openMenu(page);
    await expect(menuItem(page, T('btn-skills'))).toHaveClass(/attention/);
    await expect(item).not.toHaveClass(/attention/);
    await expect(item).toHaveAttribute('title', T('tip-sheet-points') + ' (H)');
    // (Saved with it, a page each: see Skills.hasUnseenPoints)
    expect(await page.evaluate(() => [hc.app.game.getPlayerCore().pointsSeen, hc.app.game.hasUnseenPoints(hc.app.game.getPlayerCore())]))
        .toEqual([{character:false, skills:false, traits:false}, true]);
});

test('a piece of yours with points to spend has an arrow up over it, in the level up color, till its sheet has shown them (Maynard, 12-20)', async ({page}) => {
    // Level up color pixels where the first icon above the core goes.
    const marker = () => page.evaluate(() => {
        const V = hc.view;
        V.cam.size = 80;
        hc.app.centerOn(false);
        V.stopPan();
        hc.app.game.effects = [];
        V.render(performance.now());
        const s = V.cam.size, [sx, sy] = V.cellCenter(0, 0),
            size = Math.max(8, s * 0.2),
            top = sy - s * (0.37 + hc.cfg.CORE_BORDER) - size,
            d = V.canvas.getContext('2d').getImageData(Math.round((sx - s / 2) * V.dpr), Math.round(top * V.dpr), Math.round(size * V.dpr), Math.round(size * V.dpr)).data;
        let n = 0;
        for (let i = 0; i < d.length; i += 4) if (d[i] > 240 && d[i + 1] > 200 && d[i + 2] < 120) n++;
        return n;
    });
    expect(await marker()).toBe(0);
    await levelUp(page);
    // (Drawn again till its icon has loaded)
    await expect.poll(async () => {
        await page.evaluate(() => hc.view.render(performance.now()));
        return marker();
    }).toBeGreaterThan(5);
    // Its stat points shown on its Character page (and a skill to favor on its Skills
    // page, if it had one): no more, though they're kept
    await page.keyboard.press('h');
    await expect(page.getByText(T('sheet-points'))).toBeVisible();
    await button(page, CLOSE).click();
    expect(await marker()).toBe(0);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [c.statPoints.available > 0, g.hasChoices(c), g.hasUnseenChoices(c)];
    })).toEqual([true, true, false]);
    // A skill to favor, not yet shown on its Skills page: the arrow again
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.favorSlots = () => 1;
        return g.hasUnseenChoices(c);
    })).toBe(true);
});

test('a level up plays rings out from the piece, which stay on it (with its texts) as it moves', async ({page}) => {
    // A kill that levels the core up, by stepping onto the enemy: it moves on into the cell.
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 1, 0);
        g.gameMap.rules.bloodLoss = '0';    // (No ichor spilled: a creeper's would be a harm now, and keep the attacker back)
        e.xpValue = 500;
        c.xp = g.xpRule('xpToLevel', c) - 100;
        g.playerAct(c, 1, 0);
        return {at:[c.x, c.y, c.level], fx:g.effects.filter(f => f.follow != null).map(({text, levelUp, follow, core}) => ({text, levelUp, core, follows:follow === c.id}))};
    });
    expect(r.at).toEqual([1, 0, 2]);
    expect(r.fx).toEqual([
        {text:'+5 XP', levelUp:undefined, core:undefined, follows:true},
        {text:'Level 2!', levelUp:undefined, core:undefined, follows:true},
        {text:'', levelUp:true, core:true, follows:true}
    ]);
});

test('the sheet: level, XP and status across it, then stats beside combat (HP and action points in it); Close is red, as Cancel is', async ({page}) => {
    await page.evaluate(() => Object.assign(hc.app.game.gameMap.rules, {apPool:'1 + con / 10', apRecovery:'0.5 + agl / 40', apInitiative:'(wis + agl) / 40'}));
    await levelUp(page);
    await page.keyboard.press('h');
    await page.getByRole('button', {name:T('sheet-raise', T('stat-con'))}).click();
    // (The sheet's line, not the info panel's, nor the skills grid's heading)
    const line = label => page.locator('.myt-SheetRow').filter({has:page.getByText(label, {exact:true})}),
        x = label => line(label).evaluate(row => row.parentNode.getBoundingClientRect().x),
        y = label => line(label).evaluate(row => row.getBoundingClientRect().y);
    // The level is a line of its own, above XP, not in the title.
    await expect(sheetTab(page, 'character')).toBeVisible();
    await expect(line('Level')).toContainText('2');
    expect(await y('Level')).toBeLessThan(await y('XP'));
    // Action points in three lines: the pool (going up with con, beside in green), recovery
    // and initiative.
    await expect(line('Action points')).toContainText('1/2.1');
    await expect(line('Recovery')).toContainText('+0.75 a turn');
    await expect(line('Initiative')).toContainText('0.5');
    // Stats in one column, combat in the other, HP and action points with combat.
    expect(await x('Strength')).toBeLessThan(await x('HP'));
    expect(await x('HP')).toBe(await x('Action points'));
    expect(await x('HP')).toBe(await x('Melee accuracy'));
    expect(await y('Strength')).toBe(await y('Action points'));
    const color = locator => locator.evaluate(e => getComputedStyle(e).color),
        cancelColor = await color(button(page, CANCEL));
    await button(page, CANCEL).click();
    await page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        c.statPoints.available = c.skillPoints.available = 0;
    });
    await page.keyboard.press('h');
    expect(await color(button(page, CLOSE))).toBe(cancelColor);
});

test('opening the character sheet closes the menu', async ({page}) => {
    const menuOpen = () => page.evaluate(() => hc.view.menuOpen);
    await openMenu(page);
    await page.keyboard.press('h');
    await expect(page.getByText(T('stat-str'), {exact:true})).toBeVisible();
    expect(await menuOpen()).toBe(false);
    await expect(page.getByRole('menu').filter({visible:true})).toHaveCount(0);
});

test('the description can always be edited; Enter there is a new line, not Close', async ({page}) => {
    await page.keyboard.press('h');
    const description = page.getByRole('textbox', {name:T('sheet-description'), exact:true});
    await description.fill('Small but fierce.');
    await description.press('Enter');
    await description.pressSequentially('Afraid of spiders.');
    await expect(button(page, CLOSE)).toBeVisible();
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().description)).toBe('Small but fierce.\nAfraid of spiders.');
    await button(page, CLOSE).click();
    await page.keyboard.press('h');
    await expect(page.getByRole('textbox', {name:T('sheet-description'), exact:true})).toHaveValue('Small but fierce.\nAfraid of spiders.');
});
