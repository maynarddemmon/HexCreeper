import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, INVENTORY_TITLE} from './helpers.mjs';

/*  An empty board, the core carrying nothing, able to carry 1 kg and 1 L (carryWeight and
    carryVolume pinned; placing free, so it has no gold to carry), encumbrance doing what
    the data has it do (recovery 1.25 to 0.5, agl and dex 1 up or down: the tests' rules
    have it do nothing), and three kinds
    of known weight and volume:
    a "weight" (iron helm: 500 g, 100 mL), a "bulk" (belt pouch: 100 g, 500 mL) and a
    "blade" (dagger: 400 g, 200 mL, which equips). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        Object.assign(g.gameMap.rules, {
            carryWeight:'1000', carryVolume:'1000',
            lowerEncumbrance:25, upperEncumbrance:75,
            unencumberedAPRecovery:1.25, encumberedAPRecovery:0.5, encumbranceAPRecoveryCurve:2,
            unencumberedStats:{agl:'1', dex:'1'}, encumberedStats:{agl:'-1', dex:'-1'},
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

test('what\'s equipped weighs and takes as much room as anything (Maynard, 12-15); what\'s in a container, its volumeFactor of its own', async ({page}) => {
    await give(page, 'dagger', true);
    await give(page, 'dagger');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), corpse = g.makeItem('corpse'),
            sack = g.makeItem('small_sack'), pouch = g.makeItem('belt_pouch'), flask = g.makeItem('flask'),
            water = g.makeItem('water', 250);
        corpse.inventory = {items:c.inventory.items.map(it => ({...it}))};
        // (A sack's things count for half their room, a pouch's 0.35, a flask's none: it's as
        // big full as empty; empty, its own)
        const empty = [sack, pouch, flask].map(it => g.itemVolume(it));
        g.addItem(sack, g.makeItem('dagger'), true);
        g.addItem(pouch, g.makeItem('dagger'), true);
        g.addItem(flask, water, true);
        return [g.inventoryTotals(c), g.inventoryTotals(corpse), empty, [sack, pouch, flask].map(it => g.itemVolume(it)),
            ['small_sack', 'belt_pouch', 'flask'].map(id => hc.items.get(id).volume)];
    });
    expect(r[0]).toMatchObject({weight:800, volume:400});
    expect(r[1]).toMatchObject({weight:800, volume:400});
    expect(r[2]).toEqual(r[4]);
    expect(r[3]).toEqual([r[4][0] + 100, r[4][1] + 70, r[4][2]]);
});

test('encumbrance is by weight only: low adds to stats and gets more back each turn, high takes from them and gets less, along a curve', async ({page}) => {
    const at = async kinds => {
        await page.evaluate(() => {hc.app.game.getPlayerCore().inventory = {items:[]};});
        for (const k of kinds) await give(page, k);
        return page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), vars = g.statVars(c);
            return {
                e:g.encumbrance(c), level:g.encumbranceLevel(c), back:g.encumbranceAPRecoveryFactor(c),
                action:g.actionCost(c), take:g.takeCost(c), recovery:g.apRecovery(c),
                stats:[vars.agl - c.stats.agl, vars.dex - c.stats.dex, vars.str - c.stats.str], does:g.encumbranceDoes(c)
            };
        });
    };
    // How far along a tail is at t into it, with the curve 2: from its end in, by hc.approach
    const along = t => 1 - (1 - Math.exp(-2 * (1 - t))) / (1 - Math.exp(-2));
    // Nothing: 1.25 back, agl and dex 1 up; costs as ever
    const none = await at([]);
    expect(none).toMatchObject({e:0, level:'low', back:1.25, action:100, take:25, recovery:125, stats:[1, 1, 0], does:true});
    // 100 g: 10%, 0.6 into the low tail: hardly a third of the way from 1 (a straight line'd be 0.6)
    const pouch = await at(['belt_pouch']);
    expect(pouch).toMatchObject({level:'low', stats:[1, 1, 0]});
    expect(pouch.back).toBeCloseTo(1 + 0.25 * along(0.6), 9);
    expect(along(0.6)).toBeCloseTo(0.363, 3);
    // 600 g: in the middle, as ever; volume (500 mL more) doesn't count
    expect(await at(['iron_helm', 'belt_pouch']))
        .toMatchObject({e:0.6, level:'mid', back:1, action:100, recovery:100, stats:[0, 0, 0], does:false});
    // 900 g: 90%, high, 0.6 into the high tail; agl and dex 1 down; costs as ever
    const heavy = await at(['iron_helm', 'dagger']);
    expect(heavy).toMatchObject({level:'high', action:100, take:25, recovery:82, stats:[-1, -1, 0], does:true});
    expect(heavy.back).toBeCloseTo(1 - 0.5 * along(0.6), 9);
    // All it can: half back
    expect(await at(['iron_helm', 'iron_helm'])).toMatchObject({e:1, back:0.5, recovery:50, stats:[-1, -1, 0]});
    // With no curve, a straight line
    await page.evaluate(() => {hc.app.game.gameMap.rules.encumbranceAPRecoveryCurve = 0;});
    expect((await at(['iron_helm', 'dagger'])).back).toBeCloseTo(0.7, 9);
});

test('what the load does to stats goes by its stats without it: a misfit it makes doesn\'t weigh more', async ({page}) => {
    // A helm worn that needs 10 dex at the least (its hardMin; worn past it, it weighs
    // double): the core has 10, so it fits, weighing 825 g, 82.5% of what it can carry:
    // encumbered, dex 1 down to 9. Weighed with that, it'd be a misfit, weighing twice
    // that, and overloaded; it's weighed with dex as it is without its load.
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), kind = hc.items.get('iron_helm');
        c.stats.dex = 10;
        Object.assign(kind, {weight:825, equip:{...kind.equip, requires:{dex:{min:10, max:null, hardMin:10, hardMax:null}}}});
        const it = g.makeItem('iron_helm');
        it.equipped = true;
        g.addItem(c, it, true);
        return {dex:g.statVars(c).dex, e:g.encumbrance(c), level:g.encumbranceLevel(c), over:g.isOverloaded(c)};
    });
    expect(r).toEqual({dex:9, e:0.825, level:'high', over:false});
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
        out.over = [g.isOverloaded(c), g.encumbranceLevel(c), g.encumbranceAPRecoveryFactor(c)];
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
        before:[false, true], unequip:true, over:[true, 'over', 0.5], moves:0, jumps:0, swap:0, attacks:1, attack:true,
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

test('the load shows: a bar in the info panel and the Inventory, a line in the sheet, a word in the status', async ({page}) => {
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
