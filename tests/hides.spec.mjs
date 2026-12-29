import {test, expect} from '@playwright/test';
import {startGame, clearBoard, invBtn, pick, readData, T} from './helpers.mjs';

/* global g, p, pack, hold, roll, has, stand */

/*  Hides (Maynard, 12-28; see js/hc/model/Hides.js, Crafts.js): butchering gives them at times,
    a tannery makes leather of them, and what's made of that is of the same hide; with the
    game's own data. */

/*  Your core alone, trained in Leatherworking and Butchering, with an empty backpack. On window:
    g, p (your core), pack, hold(kind, n, hide), which puts that in it, and gives its id,
    has(kind, hide), how many of it it carries, roll(n), which makes every d100 that, and
    stand(kind), which stands a fixture next to it. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, p = window.p = g.getPlayerCore();
        g.selectedId = p.id;
        p.ap = 100000;
        p.stats = {...p.stats, str:40, con:40, int:10, dex:10};
        p.skills = {};
        for (const s of ['leatherworking', 'butchering']) g.trainSkill(p, s);
        window.pack = g.makeItem('backpack');
        p.inventory.items = [];
        g.addItem(p, pack, true);
        g.equipAll(p);
        window.hold = (kind, n = 1, hide = null) => {
            const it = g.setHide(g.makeItem(kind, n), hide);
            g.addItem(pack, it, true);
            return pack.inventory.items.find(i => i.kind === kind && i.hide === it.hide).id;
        };
        window.has = (kind, hide) => g.countOf(p, kind, hide);
        window.roll = n => {g.combatRoll = () => (n - 0.5) / 100;};
        window.stand = kind => {
            const f = g.makeFixture(p.x + 1, p.y, kind, hc.makeRng(1));
            f.revealedAt = g.turn;
            g.gameMap.fixtures.set(g.key(f.x, f.y), f);
            g.world.changed();
        };
    });
});

test('the data: what\'s butchered gives a hide, of its own, at times; an exotic one\'s armor resists 1, a Skarumam\'s 2 acid, a Skagolir\'s 2 poison', async ({page}) => {
    const {hides} = readData('items.json5', {real:true}),
        resists = id => hides[id].resistance ?? null,
        r = await page.evaluate(() => hc.species.list().filter(s => s.butchered).map(s => [s.id, s.hide,
            s.butchered.items.filter(e => /_hide$/.test(e.kind) && e.chance > 0 && e.chance < 100).length]));
    for (const [id, hide, n] of r) expect([id, !!hides[hide], n]).toEqual([id, true, 1]);
    expect(r.map(([id]) => id)).toEqual(expect.arrayContaining(['goblin', 'kobold', 'hobgoblin', 'orc', 'ogre', 'fire_ogre', 'wind_orc', 'skarumam', 'skagolir']));
    expect(Object.fromEntries(r)).toMatchObject({fire_ogre:'fire_ogre', wind_orc:'orc'});
    expect(['goblin', 'fire_orc', 'ice_ogre', 'shock_orc', 'sonic_ogre', 'skarumam', 'skagolir'].map(resists))
        .toEqual([null, {fire:1}, {cold:1}, {shock:1}, {sonic:1}, {acid:2}, {poison:2}]);
});

test('butchering a corpse gives its species\' hide, raw; its meat\'s of none', async ({page}) => {
    expect(await page.evaluate(() => {
        const S = hc.species, ogre = S.get('ogre');
        S.byId.set('ogre', {...ogre, butchered:{...ogre.butchered, items:ogre.butchered.items.map(e => ({...e, chance:undefined}))}});
        roll(1);
        const corpse = g.makeItem('large_corpse');
        corpse.remainsOf = {species:'ogre'};
        g.addItem(g.groundAt(p.x, p.y, true), corpse, true);
        return [g.playerButcher(p, p.x, p.y, corpse.id), has('large_hide', 'ogre'), has('raw_meat', null) > 1,
            g.combatLog.findLast(e => e.kind === 'butcher').got.at(-1)];
    })).toEqual([true, 1, true, 'raw ogre skin']);
});

test('a hide\'s tanned at a tannery, not a forge or the leather shop, into leather of it; gone wrong, half as much; what\'s made of that is of the hide, and of one hide only', async ({page}) => {
    expect(await page.evaluate(() => {
        const out = [], away = () => {
            g.gameMap.fixtures.delete(g.key(p.x + 1, p.y));
            g.world.changed();
        }, names = () => pack.inventory.items.map(i => g.itemLabel(i));
        roll(50);
        hold('large_hide', 1, 'ogre');
        hold('small_hide', 2, 'goblin');
        for (const f of ['forge', 'leather_counter']) {
            stand(f);
            out.push(g.craftProblem(p, 'large_leather'));
            away();
        }
        stand('tannery');
        out.push(g.playerCraft(p, 'large_leather', 'ogre'), g.combatLog.findLast(e => e.kind === 'craft').tans, g.playerCraft(p, 'small_leather', 'goblin'));
        roll(100);
        out.push(g.playerCraft(p, 'small_leather', 'goblin'), names());
        // (Boots take 4: there are 3 of goblin, and never some of each)
        hold('leatherworker_kit');
        roll(50);
        out.push(g.craftProblem(p, 'leather_boots', 'goblin'), g.craftProblem(p, 'leather_boots', null), g.playerCraft(p, 'leather_gloves', 'goblin'),
            g.playerCraft(p, 'leather_boots', 'ogre'), g.playerCraft(p, 'belt_pouch', 'ogre'), names());
        return out;
    })).toEqual(['place', 'place', true, true, true, true, ['10 pieces of tanned ogre skin', '3 pieces of tanned goblin hide'],
        'short', 'short', true, true, true,
        ['4 pieces of tanned ogre skin', 'piece of tanned goblin hide', 'leatherworker\'s kit', 'goblin hide gloves', 'ogre skin boots', 'ogre skin belt pouch']]);
});

test('from a metal scrap\'s card, plain leather\'s used before a hide\'s, and that if there\'s no other; a kit made of it is of none', async ({page}) => {
    expect(await page.evaluate(() => {
        g.trainSkill(p, 'armorsmithing');
        roll(1);
        hold('metal_scraps', 3);
        hold('leather_scraps', 1);
        hold('leather_scraps', 1, 'orc');
        const out = [];
        for (let i = 0; i < 3; i++) out.push(g.playerCraft(p, 'armorsmith_kit'), has('leather_scraps', null), has('leather_scraps', 'orc'));
        return [...out, pack.inventory.items.find(i => i.kind === 'armorsmith_kit').hide ?? null];
    })).toEqual([true, 0, 1, true, 0, 0, false, 0, 0, null]);
});

test('armor made of a hide gives its resistance, each piece; a belt or a pack of it none; it\'s worth more, and it\'s saved', async ({page}) => {
    expect(await page.evaluate(() => {
        const out = [], wear = (kind, hide) => {
            const id = hold(kind, 1, hide);
            return g.playerEquip(p, id) && (g.resistanceOf(p).acid ?? 0);
        };
        out.push(wear('leather_boots', 'skarumam'), wear('leather_gloves', 'skarumam'), wear('leather_belt', 'skarumam'), wear('leather_armor', 'skagolir'), g.resistanceOf(p));
        out.push(g.itemValue(g.setHide(g.makeItem('leather_boots'), 'skarumam')) > g.itemValue(g.makeItem('leather_boots')) + 50);
        // (Only leather can be of one)
        out.push('hide' in g.setHide(g.makeItem('long_sword'), 'ogre'), 'hide' in g.setHide(g.makeItem('leatherworker_kit'), 'ogre'));
        const saved = JSON.parse(JSON.stringify(p.inventory));
        out.push(hc.Items.isInventory(saved), JSON.stringify(saved).match(/"hide":"skarumam"/g).length);
        // (Stacks of two hides are kept apart, and a part of one's of the same)
        hold('leather_scraps', 4, 'orc');
        hold('leather_scraps', 4, 'ogre');
        const it = pack.inventory.items.find(i => i.kind === 'leather_scraps' && i.hide === 'orc');
        out.push(pack.inventory.items.filter(i => i.kind === 'leather_scraps').map(i => i.count), g.takeOut(pack, it, 1).hide);
        return out;
    })).toEqual([2, 4, 4, 4, {acid:4, poison:2}, true, false, false, true, 3, [4, 4], 'orc']);
});

test('a hide\'s card tans it, and says what armor of it resists; the leather\'s lists what it makes, by short names', async ({page}) => {
    const [hide, leather] = await page.evaluate(() => {
        roll(50);
        return [hold('medium_hide', 1, 'skarumam'), hold('leather_scraps', 5, 'skarumam')];
    });
    await page.keyboard.press('i');
    await pick(page, hide);
    const card = page.locator(`.hc-rag-card[data-card="${hide}"]`), btn = invBtn(page, hide, 'craft');
    await expect(btn).toHaveText(T('btn-rag-tan', '4 pieces of tanned Skarumam hide'));
    await expect(btn).toHaveAttribute('title', new RegExp(T('inv-why-place', 'Tannery')));
    await expect(card).toContainText(T('rag-hide-resists', 'acid 2'));
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        stand('tannery');
        hold('leatherworker_kit');
    });
    await page.keyboard.press('i');
    await pick(page, hide);
    await btn.click();
    expect(await page.evaluate(() => [has('medium_hide'), has('leather_scraps', 'skarumam')])).toEqual([0, 9]);
    await pick(page, leather);
    await invBtn(page, leather, 'make').click();
    const boots = page.locator('.hc-rag-makes > div').filter({hasText:/^\s*Boots/});
    await expect(boots.locator('span')).toContainText(T('rag-craft-these', 4));
    await boots.locator('button').click();
    expect(await page.evaluate(() => [has('leather_boots', 'skarumam'), has('leather_scraps', 'skarumam')])).toEqual([1, 5]);
});

test('the tannery buys hides and leather, the leather shop leather', async ({page}) => {
    expect(await page.evaluate(() => ['tannery', 'leather_counter'].map(f => {
        stand(f);
        return ['small_hide', 'large_hide', 'leather_scraps', 'wood_scraps', 'leather_boots'].map(k => !!g.shopFor(p, g.setHide(g.makeItem(k), 'orc')));
    }))).toEqual([[true, true, true, false, false], [false, false, true, false, true]]);
});
