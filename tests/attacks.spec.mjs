/* global give, foe, opt */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTile, putFixture, cellOnPage, T, TEST_RULES} from './helpers.mjs';

/*  Reach, throws and shots (see Attacks.js), for your pieces. The core is at (0, 0), with
    nothing else on the board; enemies go along +x, where the line of fire is the cells
    between. Each test gives the core what it needs, and the rules at the test rules'. */
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(rules => {
        const g = hc.app.game;
        for (const id of ['thrownAccuracy', 'rangedAccuracy', 'meleeAccuracy', 'thrownDamageBonus', 'rangedDamageBonus',
            'throwIncrements', 'rangePenalty', 'pieceInLine', 'ammoBreak']) {
            g.rules[id] = rules[id];
        }
        g.rules.hitMin = '0';
        g.rules.hitMax = '100';
        g.rules.apPool = '100';
        const c = g.getPlayerCore();
        c.ap = g.apMax(c);
        // (Enough to equip a spear and a bow: see Items.statMisfit)
        c.stats.str = 11;
        c.stats.dex = 12;
        // (Gives the core n of kind, equipped in slot if given; returns it)
        window.give = (kind, count = 1, slot = null) => {
            const it = g.makeItem(kind, count);
            g.addItem(c, it, true);
            if (slot) g._equipIn(c, it, slot);
            return it;
        };
        window.foe = x => g.addPiece('core', 'enemy', x, 0, null, 'creeper');
        window.opt = (e, force) => {
            const o = g.attackOption(c, e, force);
            return o && [o.kind, o.adj];
        };
    }, TEST_RULES);
};

test('reach: a pike from 2 to 3 hexes, at -6 next to it; a greatsword at 1 or 2; not past a solid', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {};
        give('pike', 1, 'weapon');
        out.pike = [1, 2, 3, 4].map(x => {
            const e = foe(x), o = opt(e);
            g.removePiece(e);
            return o;
        });
        give('greatsword', 1, 'weapon');
        out.sword = [1, 2, 3].map(x => {
            const e = foe(x), o = opt(e);
            g.removePiece(e);
            return o;
        });
        // A piece in the way: -2
        const near = foe(1), far = foe(2);
        out.past = opt(far);
        out.targets = g.attackTargets(g.getPlayerCore()).map(t => [t.x, t.y, t.attack?.kind ?? null]);
        g.removePiece(near);
        return out;
    });
    expect(r.pike).toEqual([['melee', -6], ['melee', 0], ['melee', 0], null]);
    expect(r.sword).toEqual([['melee', 0], ['melee', 0], null]);
    expect(r.past).toEqual(['melee', -2]);
    expect(r.targets).toEqual([[1, 0, 'melee'], [2, 0, 'melee']]);
    await putTile(page, 1, 0, 'solid', 'stone_wall');
    expect(await page.evaluate(() => opt(hc.app.game.pieceAt(2, 0)))).toBe(null);
});

test('throwing: from the throw slot, as far as its increment times throwIncrements, less for each increment', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            darts = give('dart', 5),
            first = foe(3),
            out = {before:opt(first)};
        g.removePiece(first);
        out.unready = g.equipProblem(c, darts.id, false, false) === '' && g.slotOf(darts);  // (its own slot: throw)
        g.playerEquip(c, darts.id);
        out.incs = g.throwIncrements(c);
        out.range = [1, 2, 3, 4, 5, 6].map(x => {
            const e = foe(x), o = opt(e);
            g.removePiece(e);
            return o;
        });
        // Thrown at a creeper 3 off: one goes, and lands there; the core spent an action
        const e = foe(3);
        g.fixMaxHp(e, 1000);
        const ap = c.ap;
        out.close = opt(foe(1), true);   // (close: -2)
        out.thrown = g.playerAttack(c, 3, 0);
        out.after = [darts.count, g.groundAt(3, 0)?.inventory.items.map(it => [it.kind, it.count, !!it.equipped]),
            c.ap < ap];
        return out;
    });
    expect(r.before).toBe(null);
    expect(r.unready).toBe('throw');
    expect(r.incs).toBe(2);          // str 11: floor(11 / 4)
    // Increment 2, twice: -2 for each past the first; next to it, melee (its fists)
    expect(r.range).toEqual([['melee', 0], ['thrown', 0], ['thrown', -2], ['thrown', -2], null, null]);
    expect(r.close).toEqual(['thrown', -2]);
    expect(r.after).toEqual([4, [['dart', 1, false]], true]);
});

test('throwing the last one readies another of its kind; Alt (forceThrow) throws in place of the weapon', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            pike = give('pike', 1, 'weapon'), one = give('spear'), two = give('spear');
        out.problem = [g.equipProblem(c, one.id, false, true), g.equipProblem(c, pike.id, false, true)];
        g.playerEquip(c, one.id, false, true);
        out.slots = [g.slotOf(one), g.equippedIn(c, 'weapon') === pike, g.equipProblem(c, one.id, false, true)];
        const e = foe(2);
        g.fixMaxHp(e, 1000);
        out.choice = [opt(e), opt(e, true)];
        out.thrown = g.playerAttack(c, 2, 0, true);
        out.after = [c.inventory.items.includes(one), g.equippedIn(c, 'throw') === two, !!one.equipped];
        return out;
    });
    expect(r.problem).toEqual(['', 'unequippable']);
    expect(r.slots).toEqual(['throw', true, 'equipped']);
    expect(r.choice).toEqual([['melee', 0], ['thrown', 0]]);
    expect(r.thrown).toBe(true);
    expect(r.after).toEqual([false, true, false]);
});

test('shooting: ammo from anywhere it carries, its own damage, landing by the target unless it breaks', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        give('short_bow', 1, 'weapon');
        const e = foe(8);
        g.fixMaxHp(e, 1000);
        out.none = opt(e);
        const quiver = give('quiver'), arrows = g.makeItem('arrow', 3);
        g.addItem(quiver, arrows);
        out.some = opt(e);
        out.next = opt(foe(1));
        out.damage = [g.damageRange(c, g.attackOption(c, e)), g.statRule('rangedDamageBonus', c)];
        g.rules.ammoBreak = '0';
        g.playerAttack(c, 8, 0);
        g.rules.ammoBreak = '100';
        g.playerAttack(c, 8, 0);
        out.after = [arrows.count, g.groundAt(8, 0)?.inventory.items.map(it => it.kind + ':' + it.count)];
        return out;
    });
    expect(r.none).toBe(null);
    expect(r.some).toEqual(['ranged', -2]);     // 8 off: the second increment of 6
    expect(r.next).toEqual(['melee', 0]);       // (next to it: its fists)
    expect(r.damage).toEqual([[2, 7], 1]);      // the arrow's, and dex 12's bonus
    expect(r.after).toEqual([1, ['arrow:1']]);
});

test('the line of fire: each piece in the way -2, and a fixture\'s cover', async ({page}) => {
    await setUp(page);
    await putFixture(page, 2, 0, 'table');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        give('dart', 5, 'throw');
        foe(1);
        const e = foe(4);
        return [g.lineOfFire(c, e), opt(e)];
    });
    expect(r).toEqual([{pieces:1, cover:4}, ['thrown', -2 - 2 - 4]]);
});

test('two-handed weapons: equipping one takes off what\'s in the offhand, and the other way round', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            shield = give('wooden_shield', 1, 'offhand'), bow = give('short_bow');
        g.playerEquip(c, bow.id);
        const one = g.equipment(c).map(it => it.kind);
        g.playerEquip(c, shield.id);
        return [one, g.equipment(c).map(it => it.kind)];
    });
    expect(r).toEqual([['short_bow'], ['wooden_shield']]);
});

test('Ready equips a spear to throw; in attack mode a target says how it\'d be attacked; Alt-click throws', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
        const e = foe(3);
        g.fixMaxHp(e, 1000);
        return {spear:give('spear').id, sword:give('greatsword', 1, 'weapon').id};
    });
    await page.keyboard.press('i');
    const btn = (id, action) => page.locator(`[data-item="${id}"][data-action="${action}"]`);
    await expect(btn(ids.sword, 'ready')).toHaveCount(0);   // (it can't be thrown)
    await btn(ids.spear, 'ready').click();
    await expect(page.getByText('spear (to throw)')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('f');
    const [x, y] = await cellOnPage(page, 3, 0);
    await page.mouse.move(x, y);
    const odds = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.pieceAt(3, 0), a = g.attackOption(c, e, true);
        return [g.hitChance(c, e, {attack:a}), g.damageAgainst(c, e, a).join('–')];
    });
    await page.keyboard.down('Alt');
    await page.mouse.move(x + 1, y);
    await expect(page.getByText(T('status-attack-thrown', odds[0], odds[1], 3))).toBeVisible();
    await page.mouse.click(x + 1, y);
    await page.keyboard.up('Alt');
    expect(await page.evaluate(() => [hc.app.game.equippedIn(hc.app.game.getPlayerCore(), 'throw'),
        hc.app.game.groundAt(3, 0)?.inventory.items.map(it => it.kind)])).toEqual([undefined, ['spear']]);
});
