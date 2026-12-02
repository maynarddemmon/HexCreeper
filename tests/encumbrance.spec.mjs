import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, INVENTORY_TITLE} from './helpers.mjs';

/*  An empty board, the core carrying nothing, able to carry 1 kg and 1 L (carryWeight and
    carryVolume pinned; placing free, so it has no gold to carry), encumbrance doing what
    the data has it do (1.1 to 1.25: the tests' rules have it do nothing), and three kinds
    of known weight and volume:
    a "weight" (iron helm: 500 g, 100 mL), a "bulk" (belt pouch: 100 g, 500 mL) and a
    "blade" (dagger: 400 g, 200 mL, which equips). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        Object.assign(g.gameMap.rules, {
            carryWeight:'1000', carryVolume:'1000', carryCapacity:'10', equippedWeight:0.75, equippedVolume:0.5,
            lowerEncumbrance:25, upperEncumbrance:75,
            unencumberedRecovery:1.1, unencumberedMaxRecovery:1.25, encumberedCost:1.1, encumberedMaxCost:1.25,
            apPool:'10', apRecovery:'1', actionCost:'1', takeCost:'0.25', placeCost:'0'
        });
        Object.assign(hc.items.get('iron_helm'), {weight:500, volume:100});
        Object.assign(hc.items.get('belt_pouch'), {weight:100, volume:500});
        Object.assign(hc.items.get('dagger'), {weight:400, volume:200});
        c.inventory = {items:[]};
        c.ap = 1000;
        g.gameMap.tileGenerator.piecesMoved = () => {};
        g.selectedId = c.id;
    });
});

// Gives the core count of a kind, equipped or not; returns the item's id
const give = (page, kind, equipped = false) => page.evaluate(([kind, equipped]) => {
    const g = hc.app.game, it = g.makeItem(kind);
    if (equipped) it.equipped = true;
    g.addItem(g.getPlayerCore(), it, true);
    return it.id;
}, [kind, equipped]);

test('what\'s equipped weighs 3/4 and takes 1/2 the room, on a piece (not on a corpse)', async ({page}) => {
    await give(page, 'dagger', true);
    await give(page, 'dagger');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), corpse = g.makeItem('corpse');
        corpse.inventory = {items:c.inventory.items.map(it => ({...it}))};
        return [g.inventoryTotals(c), g.inventoryTotals(corpse)];
    });
    expect(r[0]).toMatchObject({weight:300 + 400, volume:100 + 200});
    expect(r[1]).toMatchObject({weight:800, volume:400});
});

test('encumbrance is by weight only: low gets more back each turn, high costs more, each in a line to its most', async ({page}) => {
    const at = async kinds => {
        await page.evaluate(() => {hc.app.game.getPlayerCore().inventory = {items:[]};});
        for (const k of kinds) await give(page, k);
        return page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            return {
                e:g.encumbrance(c), level:g.encumbranceLevel(c),
                cost:g.encumberedCostFactor(c), back:g.unencumberedRecoveryFactor(c),
                action:g.actionCost(c), take:g.takeCost(c), recovery:g.apRecovery(c)
            };
        });
    };
    // Nothing: 1.25 back; a quarter less of the way to the lower: in a line
    const none = await at([]);
    expect(none).toMatchObject({e:0, level:'low', cost:1, back:1.25, action:100, take:25, recovery:125});
    // 100 g: 10%, 1.25 - 0.15 × 10/25
    const pouch = await at(['belt_pouch']);
    expect(pouch.level).toBe('low');
    expect(pouch.back).toBeCloseTo(1.19, 6);
    // 500 g: half, in the middle; volume (500 mL more) doesn't count
    expect(await at(['iron_helm', 'belt_pouch']))
        .toMatchObject({e:0.6, level:'mid', cost:1, back:1, action:100, recovery:100});
    // 900 g: 90%, high: 1.1 + 0.15 × 15/25
    const heavy = await at(['iron_helm', 'dagger']);
    expect(heavy.level).toBe('high');
    expect(heavy.cost).toBeCloseTo(1.19, 6);
    expect(heavy).toMatchObject({action:119, take:30, recovery:100});
    // All it can: 1.25
    const full = await at(['iron_helm', 'iron_helm']);
    expect(full).toMatchObject({e:1, cost:1.25, action:125});
});

test('overloaded (once something\'s unequipped, say): it can\'t step, jump or swap, but can attack; dropping puts it right', async ({page}) => {
    // Worn, the dagger counts for 300 g: 800 in all
    await give(page, 'iron_helm');
    const dagger = await give(page, 'dagger', true);
    const r = await page.evaluate(id => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        g.playerPlace(1, 0, c);
        g.getPlayerCore().ap = 1000;
        g.pieceAt(1, 0).ap = 1000;
        out.before = [g.isOverloaded(c), g.legalMoves(c).length > 0];
        out.unequip = g.playerEquip(c, id, true);    // 900 g: still fits
        g.addItem(c, g.makeItem('belt_pouch'), true);  // 1000 g, 800 mL; and another
        g.addItem(c, g.makeItem('belt_pouch'), true);  // 1100 g, 1300 mL: overloaded
        c.ap = 1000;
        out.over = [g.isOverloaded(c), g.encumbranceLevel(c), g.encumberedCostFactor(c)];
        out.moves = g.legalMoves(c).filter(m => !m.attack).length;
        out.jumps = g.jumpTargets(c).length;
        out.swap = g.swapTargets(g.pieceAt(1, 0)).length;
        g.addPiece('core', 'enemy', -1, 0);
        out.attacks = g.legalMoves(c).filter(m => m.attack).length;
        out.attack = g.playerAttack(c, -1, 0);
        c.ap = 1000;
        g.playerDrop(c, c.inventory.items.find(it => it.kind === 'belt_pouch').id);  // 1000 g, 800 mL: fits
        out.after = [g.isOverloaded(c), g.legalMoves(c).filter(m => !m.attack).length > 0];
        return out;
    }, dagger);
    expect(r).toEqual({
        before:[false, true], unequip:true, over:[true, 'over', 1.25], moves:0, jumps:0, swap:0, attacks:1, attack:true,
        after:[false, true]
    });
});

test('an overloaded piece stays where it is in its swarm\'s step, with what\'s below it; its link breaks only if it must', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        // The core at (0, 0), a east of it, and b east of a: a overloaded
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.playerPlace(2, 0, a);
        const b = g.pieceAt(2, 0);
        for (const p of g.piecesOf('player')) p.ap = 1000;
        g.addItem(a, g.makeItem('iron_helm'), true);
        g.addItem(a, g.makeItem('iron_helm'), true);
        g.addItem(a, g.makeItem('iron_helm'), true);
        out.over = g.isOverloaded(a);
        const step = (dx, dy) => {
            const r = g.resolveStep(g.boardView(), c.id, dx, dy, 'fixed');
            g.moveGroup(c, dx, dy, 'fixed');
            const name = id => g.pieces.get(id) === a ? 'a' : 'b';
            return r && r.breaks.map(({id, left}) => [name(id), name(left)]);
        };
        // West, twice: the link stays in range (3)
        out.steps = [step(-1, 0), step(-1, 0)];
        out.kept = [c.x, a.x, b.x, a.parentId === c.id];
        // Once more, and it would be 4 away: it breaks
        out.broke = step(-1, 0);
        out.after = [c.x, a.x, b.x, a.parentId, b.parentId === a.id, g.combatLog.at(-1).kind, g.leftBehind];
        return out;
    });
    expect(r).toEqual({
        over:true, steps:[[], []], kept:[-2, 1, 2, true],
        broke:[['a', 'a']], after:[-3, 1, 2, null, true, 'left', 1]
    });
});

test('Go to stops when a piece of the swarm is left behind, and an overloaded piece can\'t go', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        for (let i = 0; i < 3; i++) g.addItem(a, g.makeItem('iron_helm'), true);
        for (const p of g.piecesOf('player')) p.ap = 1000;
        hc.app.goTo({x:-8, y:0});
    });
    const status = text => page.getByText(text, {exact:true}).filter({visible:true});
    await expect(status(T('nav-left-behind'))).toBeVisible({timeout:10000});
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return [g.getPlayerCore().x < -1, g.pieceAt(1, 0).parentId];
    })).toEqual([true, null]);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.pieceAt(1, 0).id;
        hc.app.goTo({x:4, y:0});
    });
    await expect(status(T('nav-overloaded'))).toBeVisible({timeout:10000});
});

test('the load shows: a bar in the info panel and the Inventory dialog, a line in the sheet, a word in the status', async ({page}) => {
    await give(page, 'iron_helm');
    await give(page, 'dagger');
    await page.evaluate(() => hc.view.draw());
    // 900 g of 1 kg: 90%, high
    const bar = page.getByText(T('info-bar-encumbrance'), {exact:true}).locator('xpath=..');
    await expect(bar).toContainText(T('encumbrance-value', 90));
    await page.keyboard.press('i');
    await expect(page.getByText(INVENTORY_TITLE, {exact:true})).toBeVisible();
    await expect(page.locator('[data-load]')).toHaveText(T('encumbrance-value', 90));
    await page.keyboard.press('h');
    const line = page.getByText(T('sheet-encumbrance'), {exact:true}).locator('xpath=..');
    await expect(line).toContainText(T('encumbrance-high'));
    const status = page.getByText(T('sheet-effects'), {exact:true}).locator('xpath=..');
    await expect(status).toContainText(T('encumbrance-high'));
});
