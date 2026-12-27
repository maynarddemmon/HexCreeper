/* global shop, stock, carry, easyPrices */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, readData, T, sheetTab, invRow, invBtn, pick} from './helpers.mjs';

/*  Buying and selling at a shop: what things are worth, the price rules, a store
    counter's stock, and Buy and Sell in the Inventory. See js/hc/model/Trade.js. On a
    cleared board, with the data's conditions, the values a test needs pinned, a store
    counter east of your core (its stock a test's own) and points to spare. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const {itemConditions, brokenWeapon} = readData('items.json5', {real:true});
    await putFixture(page, 1, 0, 'store_counter');
    await page.evaluate(([itemConditions, brokenWeapon]) => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules;
        hc.durability.define({itemConditions, brokenWeapon});
        for (const [kind, value] of Object.entries({
            dagger:4, arrow:0.5, cave_mushroom:0.25, mushroom_jerky:1, belt_pouch:2, vial:0.5, holy_water:60, gold_coin:1
        })) hc.items.get(kind).value = value;
        rules.apPool = '100';
        c.ap = g.apMax(c);
        c.inventory.items.length = 0;
        window.shop = g.fixtureAt(1, 0);
        // (The shop's stock: these, and nothing else)
        window.stock = (...kinds) => {
            shop.inventory.items = kinds.map(([kind, n = 1]) => g.makeItem(kind, n));
            return shop.inventory.items;
        };
        // (Something your core carries)
        window.carry = (kind, n = 1) => {
            const it = g.makeItem(kind, n);
            g.addItem(c, it, true);
            return it;
        };
        // (Prices easy to work out: twice what it's worth to buy, half to sell)
        window.easyPrices = () => {
            rules.buyPrice = 'value * 2';
            rules.sellPrice = 'value / 2';
        };
    }, [itemConditions, brokenWeapon]);
});

test('what a thing is worth: its kind\'s value, times how many and its condition\'s; with what\'s in it; a liquid\'s by the liter', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game,
            worn = d => {
                const it = g.makeItem('dagger');
                g.setDurability(it, d);
                return g.itemValue(it);
            },
            vial = g.makeItem('vial'),
            pouch = g.makeItem('belt_pouch');
        g.addItem(vial, g.makeItem('holy_water', 50), true);
        g.addItem(pouch, g.makeItem('gold_coin', 2), true);
        return [
            worn(100), worn(80), worn(60), worn(0), g.itemValue(g.makeItem('arrow', 20)),
            g.itemValue(vial), g.itemValue(pouch), g.itemValue(g.makeItem('corpse'))
        ];
    })).toEqual([4, 4 * 0.85, 4 * 0.6, 0, 10, 0.5 + 3, 2 + 2, null]);
});

test('the price rules: buying costs half as much again, less up to a quarter with Haggle; selling fetches 40%, more up to a quarter; never as much as buying', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            at = haggle => [g.rule('buyPrice', {value:10, haggle}), g.rule('sellPrice', {value:10, haggle})];
        return [at(-20), at(0), at(50), at(100), at(150)];
    });
    expect(r).toEqual([[15, 4], [15, 4], [13.125, 4.5], [11.25, 5], [11.25, 5]]);
    expect(r.every(([buy, sell]) => sell < buy)).toBe(true);
});

test('a price is rounded, for as many as are traded; buying costs at least 1', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), price = (kind, count, n, way) => g.tradePrice(c, g.makeItem(kind, count), n, way);
        easyPrices();
        return [
            price('dagger', 1, 1, 'buy'), price('dagger', 1, 1, 'sell'), price('arrow', 20, 20, 'buy'), price('arrow', 20, 3, 'buy'),
            price('cave_mushroom', 1, 1, 'buy'), price('cave_mushroom', 1, 1, 'sell'), price('cave_mushroom', 10, 10, 'sell'),
            price('corpse', 1, 1, 'buy')
        ];
    })).toEqual([8, 2, 20, 3, 1, 0, 1, null]);
});

test('a store counter: its stock new, rolled again every 500 turns (what was there gone); it can\'t be broken or walked through', async ({page}) => {
    const {fixtures} = readData('environs.json5', {real:true});
    expect([fixtures.store_counter.shop.restock, fixtures.store_counter.hp ?? null, fixtures.store_counter.moveCost])
        .toEqual([500, null, 0]);
    expect(await page.evaluate(() => {
        const g = hc.app.game,
            durable = shop.inventory.items.filter(it => g.isDurable(it)),
            out = [durable.length > 0, durable.every(it => g.durabilityOf(it) === hc.durability.WHOLE), shop.restockAt - g.turn];
        // (Something it doesn't stock, that doesn't rot meanwhile)
        stock(['rock']);
        g.turn = shop.restockAt - 1;
        g.tickSchedule();
        out.push(shop.inventory.items.map(it => it.kind));
        g.turn++;
        g.tickSchedule();
        out.push(shop.inventory.items.some(it => it.kind === 'rock'), shop.inventory.items.length > 10, shop.restockAt - g.turn);
        return out;
    })).toEqual([true, true, 500, ['rock'], false, true, 500]);
});

test('what\'s in a shop can\'t be got at but by buying: not taken, eaten, taken all of, or put in', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            [jerky] = stock(['mushroom_jerky', 3]),
            own = carry('dagger');
        g.setGold(10);
        return [
            g.takeProblem(c, jerky.id), g.consumeProblem(c, jerky.id), g.takeAllProblem(c, 'fixture:1,0'),
            g.transferProblem(c, own.id, 'fixture:1,0'), g.buyProblem(c, jerky.id)
        ];
    })).toEqual(['missing', 'missing', 'nowhere', 'nowhere', '']);
});

test('buying: paid from the piece\'s own coins (not another\'s), into what it carries, for a take\'s points; as many as it has the gold for', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            [dagger, arrows] = stock(['dagger'], ['arrow', 20]);
        easyPrices();
        // (Something to carry what it buys in: Maynard, 12-15)
        g.addItem(c, g.makeItem('backpack'), true);
        g.equipAll(c);
        // (Another piece of yours, next to it, with plenty)
        g.setGold(100);
        const {x, y} = g.placeCells(c).find(q => q.x !== 1 || q.y !== 0);
        g.playerPlace(x, y, c);
        g.setGold(10);
        g.addItem(g.pieceAt(x, y), g.makeItem('gold_coin', 100), true);
        c.ap = g.apMax(c);
        const ap = c.ap,
            out = [g.buyProblem(c, dagger.id), g.playerBuy(c, dagger.id), g.countOf(c, 'gold_coin'), g.countOf(c, 'dagger'),
                g.countOf(shop, 'dagger'), ap - c.ap === g.takeCost(c)];
        // 2 gold left: 2 arrows of the 20
        out.push(g.buyCount(c, arrows.id), g.playerBuy(c, arrows.id), g.countOf(c, 'arrow'), g.countOf(shop, 'arrow'),
            g.countOf(c, 'gold_coin'));
        out.push(g.buyProblem(c, arrows.id), g.buyProblem(c, 999999), g.goldHeld());
        return out;
    })).toEqual([
        '', true, 2, 1, 0, true,
        {count:20, fits:2}, true, 2, 18, 0,
        'gold', 'missing', 100
    ]);
});

test('selling: what it carries, to the shop that buys its kind, for coins given to the piece (not gold found), for a transfer\'s points', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        stock();
        easyPrices();
        const dagger = carry('dagger'),
            found = g.goldFound,
            ap = c.ap,
            out = [g.sellProblem(c, dagger.id), g.playerSell(c, dagger.id), g.countOf(c, 'gold_coin'), g.countOf(c, 'dagger'),
                g.countOf(shop, 'dagger'), g.goldFound === found, ap - c.ap === g.transferCost(c)];
        // A stack: as many as chosen
        const arrows = carry('arrow', 20);
        out.push(g.playerSell(c, arrows.id, 8), g.countOf(c, 'arrow'), g.countOf(shop, 'arrow'), g.countOf(c, 'gold_coin'));
        return out;
    })).toEqual(['', true, 2, 0, 1, true, true, true, 12, 8, 4]);
});

test('what can\'t be sold: what\'s worn, what the shop doesn\'t buy, what holds something, what fetches nothing', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        easyPrices();
        const worn = carry('dagger');
        g.playerEquip(c, worn.id);
        const corpse = carry('corpse'),
            pouch = carry('belt_pouch'),
            mushroom = carry('cave_mushroom');
        g.addItem(pouch, g.makeItem('gold_coin', 2), true);
        const out = [g.sellProblem(c, worn.id), g.sellProblem(c, corpse.id), g.sellProblem(c, pouch.id), g.sellProblem(c, mushroom.id)];
        // Ten of them fetch a coin, one none: selling just one of the ten does nothing
        mushroom.count = 10;
        const coins = g.countOf(c, 'gold_coin');
        out.push(g.sellProblem(c, mushroom.id), g.playerSell(c, mushroom.id, 1), mushroom.count, g.countOf(c, 'gold_coin') === coins);
        return out;
    })).toEqual(['worn', 'shop', 'holding', 'worthless', '', false, 10, true]);
});

test('away from a shop, nothing can be bought or sold', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            [dagger] = stock(['dagger']),
            own = carry('dagger');
        g.setGold(50);
        // (The counter, three cells further east)
        g.gameMap.fixtures.delete(g.key(1, 0));
        shop.x = 4;
        g.gameMap.fixtures.set(g.key(4, 0), shop);
        return [g.shopsInReach(c).length, g.buyProblem(c, dagger.id), g.sellProblem(c, own.id)];
    })).toEqual([0, 'missing', 'shop']);
});

test('Haggle earns XP the first time a kind of thing is traded at a shop, by its price', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            xp = () => c.skills.haggle?.xp ?? 0,
            [d1, d2] = stock(['dagger'], ['dagger']);
        easyPrices();
        g.setGold(50);
        const out = [xp()];
        g.playerBuy(c, d1.id);
        out.push(xp() > out[0]);
        const once = xp();
        g.playerBuy(c, d2.id);
        out.push(xp() === once, [...shop.haggled]);
        return out;
    })).toEqual([0, true, true, ['dagger']]);
});

test('the Inventory: a shop\'s stock with Buy and its price, Sell on what the piece carries; Buy buys', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game,
            [dagger] = stock(['dagger']);
        easyPrices();
        g.setGold(10);
        const own = carry('mushroom_jerky', 4);
        hc.view.draw();
        return {dagger:dagger.id, own:own.id};
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    const east = await page.evaluate(() => hc.hex.dirs.findIndex(([dx, dy]) => dx === 1 && dy === 0));
    await page.locator(`[data-hex="${east}"]`).click();
    await expect(page.getByText(T('inv-fixture-near', 'General store', T('dir-' + east)), {exact:true})).toBeVisible();
    await pick(page, ids.dagger);
    await pick(page, ids.own);
    const buy = invBtn(page, ids.dagger, 'buy'), sell = invBtn(page, ids.own, 'sell');
    await expect(buy).toHaveText(T('btn-buy-price', 8));
    await expect(sell).toHaveText(T('btn-sell-price', 2));
    // (Nothing else offered for what's in the shop)
    await expect(page.locator(`.hc-rag-card[data-card="${ids.dagger}"] [data-act]:not([data-act="buy"])`)).toHaveCount(0);
    await buy.click();
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.countOf(c, 'dagger'), g.countOf(c, 'gold_coin'), g.countOf(shop, 'dagger')];
    })).toEqual([1, 2, 0]);
});

test('a shop\'s stock is named with what\'s in it, not its parts (Maynard, 12-16: not "breeches (pocket, pocket, pocket, pocket)")', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, items = stock(['breeches'], ['robe'], ['backpack']);
        g.addItem(items[2], g.makeItem('dagger'), true);
        hc.view.draw();
        return items.map(it => it.id);
    });
    await page.keyboard.press('i');
    await expect(sheetTab(page, 'inventory')).toBeVisible();
    await page.locator('[data-hex="1"]').click();
    const names = [];
    for (const id of ids) names.push(await invRow(page, id).locator('.label').textContent());
    expect(names).toEqual(['breeches', 'robe', 'backpack (dagger)']);
});

test('what\'s sold out of a hand is only stock: bought back, it\'s put away as anything is', async ({page}) => {
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pack = carry('small_backpack'), pouch = g.makeItem('belt_pouch');
        easyPrices();
        stock();
        g.playerEquip(c, pack.id);
        g.stow(c, pouch, {hold:true, force:true});
        const held = [!!pouch.held, g.sellProblem(c, pouch.id), g.playerSell(c, pouch.id)],
            sold = shop.inventory.items.find(it => it.id === pouch.id), kept = ['equipped', 'held', 'at'].filter(k => k in (sold ?? {}));
        carry('gold_coin', 20);
        const bought = g.playerBuy(c, pouch.id), it = g.findItem(c, pouch.id);
        return [held, kept, bought, it.holder === pack, !!it.item.held];
    })).toEqual([[true, '', true], [], true, true, false]);
});
