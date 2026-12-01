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
        // (How the core would attack e: throwing, an item it throws)
        window.opt = (e, throwing) => {
            const o = g.attackOption(c, e, throwing);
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

test('throwing (T): what it carries, as far as its increment times throwIncrements, less each increment', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            darts = give('dart', 5),
            out = {slot:[g.slotOf(darts) ?? null, g.equipProblem(c, darts.id)], incs:g.throwIncrements(c)};
        out.range = [1, 2, 3, 4, 5, 6].map(x => {
            const e = foe(x), o = opt(e, darts);
            g.removePiece(e);
            return o;
        });
        // Thrown at a creeper 3 off: one goes, and lands there; the core spent an action
        const e = foe(3);
        g.fixMaxHp(e, 1000);
        const ap = c.ap;
        out.weapon = opt(e);                     // (not without throwing: its fists don't reach)
        out.thrown = g.playerAttack(c, 3, 0, darts);
        out.after = [darts.count, g.groundAt(3, 0)?.inventory.items.map(it => [it.kind, it.count]), c.ap < ap];
        return out;
    });
    expect(r.slot).toEqual([null, 'unequippable']);
    expect(r.incs).toBe(2);          // str 11: floor(11 / 4)
    // Increment 2, twice: -2 for each past the first; next to it, its close (-2)
    expect(r.range).toEqual([['thrown', -2], ['thrown', 0], ['thrown', -2], ['thrown', -2], null, null]);
    expect(r.weapon).toBe(null);
    expect(r.after).toEqual([4, [['dart', 1]], true]);
});

test('throwing its weapon (a spear): it goes, unequipped; what it can throw, and not', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            spear = give('spear', 1, 'weapon'), sword = give('greatsword'), darts = give('dart', 2);
        out.throwables = g.throwables(c).map(it => it.kind);
        const e = foe(3);
        g.fixMaxHp(e, 1000);
        out.choice = [opt(e), opt(e, spear), opt(e, sword)];
        out.can = [g.throwables(c).includes(spear), g.attackTargets(c, spear).map(t => [t.x, t.attack.kind])];
        out.thrown = g.playerAttack(c, 3, 0, spear);
        out.after = [c.inventory.items.includes(spear), !!spear.equipped, g.equippedIn(c, 'weapon') ?? null, darts.count];
        return out;
    });
    expect(r.throwables).toEqual(['spear', 'dart']);
    expect(r.choice).toEqual([null, ['thrown', -2], null]);
    expect(r.can).toEqual([true, [[3, 'thrown']]]);
    expect(r.thrown).toBe(true);
    expect(r.after).toEqual([false, false, null, 2]);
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
        const darts = give('dart', 5);
        foe(1);
        const e = foe(4);
        return [g.lineOfFire(c, e), opt(e, darts)];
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

test('T: a menu of what it can throw (none for one thing), then a click throws', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
        const e = foe(3);
        g.fixMaxHp(e, 1000);
        g.enemyAI.takeTurn = () => {};
        return {spear:give('spear').id, darts:give('dart', 2).id};
    });
    const mode = () => page.evaluate(() => [hc.view.attackMode, hc.view.throwingId, hc.view.throwChoice]);
    await page.keyboard.press('t');
    expect(await mode()).toEqual([false, null, true]);
    await page.getByText('2 darts', {exact:true}).click();
    expect(await mode()).toEqual([true, ids.darts, false]);
    const [x, y] = await cellOnPage(page, 3, 0);
    await page.mouse.move(x, y);
    const odds = await page.evaluate(id => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.pieceAt(3, 0),
            a = g.attackOption(c, e, c.inventory.items.find(it => it.id === id));
        return [g.hitChance(c, e, {attack:a}), g.damageAgainst(c, e, a).join('–')];
    }, ids.darts);
    await expect(page.getByText(T('status-attack-thrown', odds[0], odds[1], 3))).toBeVisible();
    await page.mouse.click(x, y);
    expect(await mode()).toEqual([false, null, false]);
    expect(await page.evaluate(() => hc.app.game.groundAt(3, 0)?.inventory.items.map(it => it.kind))).toEqual(['dart']);
    // With just one thing to throw (the spear, the last dart dropped), straight to throwing it; Esc cancels
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.removeKind(c, 'dart', Infinity);
        c.ap = g.apMax(c);
    });
    await page.keyboard.press('t');
    expect(await mode()).toEqual([true, ids.spear, false]);
    await page.keyboard.press('Escape');
    expect(await mode()).toEqual([false, null, false]);
});

test('the range the board shows: a shot\'s increments, else a reach past 1; throwing, the throw\'s', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            bands = force => {
                const range = g.rangeBands(c, force);
                return range && [range.kind, range.close, range.bands.map(b => [b.from, b.to])];
            };
        out.fists = bands();
        const darts = give('dart', 5);
        out.darts = [bands(), bands(darts)];     // (increment 2, twice: str 11)
        const pike = give('pike', 1, 'weapon');
        out.pike = [bands(), bands(darts)];
        g._unequip(pike);
        give('spear', 1, 'weapon');
        out.spear = bands();
        give('short_bow', 1, 'weapon');
        out.noAmmo = bands();                    // (its fists)
        give('arrow', 3);
        out.bow = bands();
        // Drawn without trouble, in attack mode and out of it
        hc.view.attackMode = true;
        hc.view.render(performance.now());
        hc.view.throwingId = darts.id;
        hc.view.render(performance.now());
        hc.view.throwingId = null;
        hc.view.attackMode = false;
        hc.view.render(performance.now());
        return out;
    });
    expect(r.fists).toBe(null);
    expect(r.darts).toEqual([null, ['thrown', {to:1, blocked:false}, [[2, 2], [3, 4]]]]);
    expect(r.pike).toEqual([
        ['melee', {to:1, blocked:false}, [[2, 3]]], ['thrown', {to:1, blocked:false}, [[2, 2], [3, 4]]]
    ]);
    expect(r.spear).toEqual(['melee', null, [[1, 2]]]);
    expect(r.noAmmo).toBe(null);
    expect(r.bow).toEqual(['ranged', {to:1, blocked:true}, [[2, 6], [7, 12], [13, 18], [19, 24], [25, 30]]]);
});

test('T with nothing to throw says so; with nothing in range, it still shows the range', async ({page}) => {
    await setUp(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        g.enemyAI.takeTurn = () => {};
    });
    await page.keyboard.press('t');
    await expect(page.getByText(T('throw-nothing'))).toBeVisible();
    const id = await page.evaluate(() => give('dart', 2).id);
    await page.keyboard.press('t');
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return [hc.view.attackMode, hc.view.throwingId, g.attackTargets(g.getPlayerCore(), hc.view.throwing()).length];
    })).toEqual([true, id, 0]);
});
