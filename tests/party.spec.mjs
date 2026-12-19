import {test, expect} from '@playwright/test';
import {startGame, clearBoard, sheetTab, invRow, invBtn, T} from './helpers.mjs';

/*  Your pieces next to one another: what each carries, in reach of the other (see
    Reach.reachHolders), and in the Inventory, each on its hex. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.transferCost = '0';
        g.gameMap.rules.takeCost = '0';
        g.setGold(100);
        g.playerPlace(1, 0, c);
        g.selectedId = c.id;
    });
});

test('a piece of yours can transfer to one next to it, take from it, but not what it has equipped', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), a = g.pieceAt(1, 0), out = [];
        const club = g.makeItem('club'), shirt = g.makeItem('chain_shirt'), dagger = g.makeItem('dagger');
        g.addItem(c, club, true);
        g.addItem(a, shirt, true);
        g.addItem(a, dagger, true);
        shirt.equipped = true;
        out.push(g.reachHolders(c).filter(t => t.ref.startsWith('party:')).map(t => [t.ref, t.dir]));
        out.push(g.playerTransfer(c, club.id, 'party:' + a.id), a.inventory.items.includes(club));
        out.push(g.playerTake(c, dagger.id), c.inventory.items.includes(dagger));
        out.push(g.takeProblem(c, shirt.id), g.transferProblem(c, shirt.id, 'piece'), g.equipProblem(c, shirt.id, true));
        return out;
    });
    // (a is east of it: direction 1)
    expect(r[0]).toEqual([[r[0][0][0], 1]]);
    expect(r.slice(1)).toEqual([true, true, true, true, 'worn', 'worn', 'missing']);
});

test('a transfer can\'t take the piece it goes to past the most it can carry (into what it carries, too)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), a = g.pieceAt(1, 0),
            pouch = g.makeItem('belt_pouch'),
            coins = c.inventory.items.find(i => i.kind === 'gold_coin');   // (its gold: 95)
        g.addItem(a, pouch, true);
        // a can carry no more than what it has, and two coins
        const most = g.inventoryTotals(a).weight + 2.5 * g.itemWeight(coins) / coins.count;
        g.inventoryLimits = (limits => holder => holder === a ? {...limits.call(g, holder), weight:most} :
            limits.call(g, holder))(g.inventoryLimits);
        const out = [g.transferProblem(c, coins.id, pouch.id)];
        g.playerTransfer(c, coins.id, pouch.id);
        out.push(pouch.inventory.items[0]?.count, g.transferProblem(c, coins.id, 'party:' + a.id));
        return out;
    });
    expect(r).toEqual(['', 2, 'weight']);
});

test('the Inventory shows your pieces next to it, each on its hex, with what it carries', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, a = g.pieceAt(1, 0), dagger = g.makeItem('dagger'), club = g.makeItem('club');
        g.addItem(a, dagger, true);
        g.addItem(g.getPlayerCore(), club, true);
        return {dagger:dagger.id, club:club.id};
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    // (East: the piece there, its name its section's title, what it carries under it, after
    // the ground's, whose row is its title: Maynard, 12-20, "Ground (east)")
    await page.locator('[data-hex="1"]').click();
    await expect(page.locator('.hc-rag-lrow.cell[data-side="b"] .label')).toHaveText(T('inv-fixture-near', T('inv-ground-name'), T('dir-1')));
    await expect(page.locator('[data-side="b"] .hc-rag-sech h3')).toHaveText([/\(east\)$/]);
    // (Its rows after its title: Maynard, 12-20, one list, its parts one after another)
    expect(await page.locator('.hc-rag-scroll > *').evaluateAll(els =>
        els.slice(els.findLastIndex(el => el.querySelector('.hc-rag-sech')) + 1).map(el => el.textContent).join(' '))).toContain('dagger');
    // Names in your pieces' color: what the piece and its party carry
    await expect(invRow(page, ids.club).locator('.label')).toHaveClass(/\bgold\b/);
    await expect(invRow(page, ids.dagger).locator('.label')).toHaveClass(/\bgold\b/);
    // The dagger can be taken from it (the first thing there: selected, opened, at first)
    await expect(invRow(page, ids.dagger)).toHaveClass(/\bsel\b/);
    await invBtn(page, ids.dagger, 'take').click();
    expect(await page.evaluate(id => hc.app.game.getPlayerCore().inventory.items.some(i => i.id === id), ids.dagger))
        .toBe(true);
});
