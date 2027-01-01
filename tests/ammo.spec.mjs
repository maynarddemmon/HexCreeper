// Which of its arrows a piece shoots (js/hc/model/Attacks.js: findAmmo, switchAmmo; Maynard, 1-1:
// armor-piercing arrows), and the hunter that starts with a dagger too

/* global g, c, quiver, shoots, enemy */

import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, menuItem, T} from './helpers.mjs';

// Your core with a short bow and a quiver of armor-piercing arrows and arrows, in that order
const setUp = async page => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore(), quiver = window.quiver = g.makeItem('quiver');
        c.stats.dex = 14;
        c.inventory.items = [];
        g.addItem(quiver, g.makeItem('piercing_arrow', 2), true);
        g.addItem(quiver, g.makeItem('arrow', 3), true);
        g.addItem(c, g.makeItem('short_bow'), true);
        g.addItem(c, quiver, true);
        g.equipAll(c);
        window.enemy = (kind, x, y) => {
            const e = g.addPiece('leaf', 'enemy', x, y, null, kind);
            g.recomputeRanks();
            g.piecesMoved();
            return e;
        };
        window.shoots = () => g.attackKit(c).ammo?.item.kind ?? null;
        g.selectedId = c.id;
        hc.view.draw();
    });
};

test('a bow shoots the plainest arrows there are, till it\'s told to shoot others; then those, while there are any, and again once there are', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const out = {first:shoots()}, e = enemy('skarumam', 3, 0), ap = c.ap = 900;
        out.plain = g.damageAgainst(c, e, g.attackOption(c, e));
        out.switched = [g.switchAmmo(c), shoots(), c.ap === ap];
        out.piercing = g.damageAgainst(c, e, g.attackOption(c, e));
        e.hp = e.maxHp = 9999;
        out.shot = [g.playerAttack(c, 3, 0), g.countOf(c, 'piercing_arrow'), g.countOf(c, 'arrow')];
        // (The last of them gone, plain ones; some found again, those again)
        const left = quiver.inventory.items.find(i => i.kind === 'piercing_arrow');
        g.takeOut(quiver, left, left.count);
        out.out = [shoots(), g.otherAmmo(c), g.switchAmmo(c)];
        g.addItem(quiver, g.makeItem('piercing_arrow', 4), true);
        out.again = [shoots(), g.otherAmmo(c).left];
        out.back = [g.switchAmmo(c), shoots()];
        // (With nothing to shoot with, there's nothing to choose)
        g.unequip(g.equippedIn(c, 'weapon'));
        out.none = g.otherAmmo(c);
        return out;
    });
    expect(r.first).toBe('arrow');
    expect(r.switched).toEqual([true, 'piercing_arrow', true]);
    // (4 more penetration: 4 more harm to what's in armor as thick as that)
    expect(r.piercing[1] - r.plain[1]).toBe(4);
    expect(r.shot).toEqual([true, 1, 3]);
    expect(r.out).toEqual(['arrow', null, false]);
    expect(r.again).toEqual(['piercing_arrow', 3]);
    expect(r.back).toEqual([true, 'arrow']);
    expect(r.none).toBe(null);
});

test('Shift+B, or the piece\'s menu, switches them, in attack mode too, which it stays in; it\'s saved; not offered with one kind', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('f');
    await page.keyboard.press('Shift+B');
    expect(await page.evaluate(() => [shoots(), hc.view.mode?.id])).toEqual(['piercing_arrow', 'attack']);
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => {
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const p = g.getPlayerCore();
        return [p.ammo, g.attackKit(p).ammo.item.kind];
    })).toEqual(['piercing_arrow', 'piercing_arrow']);
    await page.evaluate(() => {
        g.selectedId = g.getPlayerCore().id;
        hc.view.draw();
    });
    await page.keyboard.press('Enter');
    const item = menuItem(page, T('btn-ammo'));
    await expect(item).toBeVisible();
    await item.click();
    expect(await page.evaluate(() => g.attackKit(g.getPlayerCore()).ammo.item.kind)).toBe('arrow');
    await page.evaluate(() => {
        const q = g.getPlayerCore().inventory.items.find(i => i.kind === 'quiver');
        q.inventory.items = q.inventory.items.filter(i => i.kind === 'arrow');
        g.world.changed();
        hc.view.draw();
    });
    await expect(item).toHaveCount(0);
});

test('armor-piercing arrows are an arrow\'s like, but for what they go through, and dearer; the general store has some, and the caverns\' second and third levels may', () => {
    const {piercing_arrow:own, arrow} = readData('items.json5', {real:true}).items ?? {},
        store = JSON.stringify(readData('environs.json5', {real:true}).fixtures.store_counter);
    expect([own.ammo.type, own.ammo.damage]).toEqual([arrow.ammo.type, arrow.ammo.damage]);
    expect(own.ammo.penetration.PHYSICAL).toBeGreaterThan(arrow.ammo.penetration.PHYSICAL);
    expect(own.value).toBeGreaterThan(arrow.value);
    expect(store).toContain('"piercing_arrow"');
    expect([1, 2, 3].map(n => readData(`gamemap/caverns_${n}.json5`, {real:true}).loot.some(e => e.kind === 'piercing_arrow'))).toEqual([false, true, true]);
});

test('a hunter starts with a dagger in a scabbard, its bow in hand; an enemy hunter hasn\'t one', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.addFollower(g.getPlayerCore(), 1, 0, {species:'human', backgrounds:['hunter']}),
            daggers = Array.from({length:12}, (_, i) => {
                const e = g.addPiece('leaf', 'enemy', 3 + i % 4, Math.floor(i / 4), null, 'orc_archer');
                return g.countOf(e, 'dagger');
            });
        return {bow:g.equippedIn(p, 'weapon')?.kind, dagger:g.countOf(p, 'dagger'), hand:g.throwables(p).map(i => i.kind), enemies:daggers.reduce((a, b) => a + b)};
    });
    expect(r).toEqual({bow:'short_bow', dagger:1, hand:['dagger'], enemies:0});
});
