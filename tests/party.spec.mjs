import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, INVENTORY_TITLE} from './helpers.mjs';

/*  Your pieces next to one another: what each carries, in reach of the other (see
    Items.reachHolders), and the Inventory dialog's Nearby Party. */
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

test('the Inventory dialog shows your pieces next to it under Nearby Party, each with what it carries', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, a = g.pieceAt(1, 0);
        g.addItem(a, g.makeItem('dagger'), true);
        g.addItem(g.getPlayerCore(), g.makeItem('club'), true);
    });
    await page.keyboard.press('i');
    await expect(page.getByText(INVENTORY_TITLE)).toBeVisible();
    await expect(page.getByText(T('inv-party'), {exact:true})).toBeVisible();
    await expect(page.getByText(T('inv-party-member'), {exact:true})).toBeVisible();
    // Names in your pieces' colour: what the piece and its party carry
    const colors = await page.locator('.myt-ItemRow [data-label]').evaluateAll(els => els.map(e => e.style.color));
    expect(colors.length).toBe(4);   // (its club and gold, the piece next to it and its dagger)
    expect(colors.every(c => c === 'var(--core)')).toBe(true);
    // The dagger can be taken from it
    const dagger = await page.evaluate(() => hc.app.game.pieceAt(1, 0).inventory.items[0].id);
    await page.locator(`[data-item="${dagger}"][data-action="take"]`).click();
    expect(await page.evaluate(id => hc.app.game.getPlayerCore().inventory.items.some(i => i.id === id), dagger))
        .toBe(true);
});
