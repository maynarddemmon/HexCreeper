import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, sheetTab, pick} from './helpers.mjs';

/*  How well weapons and armor are made (Maynard, 12-24: "quality grades before we introduce
    'magic' weapons"; see js/hc/model/Quality.js), and the chests that hold them, better the
    further down (see Fixtures.addLoot). */
const CAVES = ['caverns', 'ice_caverns', 'basalt_caverns', 'fire_caverns', 'obsidian_passages', 'crystal_caverns', 'eolian_caves', 'wind_caverns'],
    SEEDS = (process.env.SEEDS ?? '3,8').split(',').map(Number);

test('a grade adds to a weapon\'s damage, to what armor stops (of what it stops any of) and to its value, and goes before its name; a broken weapon\'s is no use', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            problems = hc.qualities.define([{id:'fine', name:'fine', damage:1, armor:1, value:80}, {id:'best', name:'masterwork', damage:3, armor:2, value:300}]),
            wear = (kind, quality) => {
                c.inventory.items.length = 0;
                const it = g.makeItem(kind);
                if (quality) it.quality = quality;
                g.addItem(c, it, true);
                g.equipAll(c);
                return it;
            },
            hits = (quality, d = 100) => {
                const it = wear('long_sword', quality);
                g.setDurability(it, d);
                return [g.damageParts(c).map(p => [p.type, p.min, p.max]), g.itemName(it), g.itemValue(it)];
            },
            stops = quality => {
                const it = wear('leather_armor', quality);
                g.setDurability(it, 80); // (good: just what it says)
                return [g.armorFor(c, 'slashing'), g.armorFor(c, 'fire'), g.itemName(it)];
            };
        return {problems, plain:hits(), fine:hits('fine'), best:hits('best'), broken:[hits(null, 0), hits('best', 0)], armor:[stops(), stops('fine'), stops('best')]};
    });
    const [[[type, lo, hi]], name, value] = r.plain;
    expect(r.problems).toEqual([]);
    expect(r.fine).toEqual([[[type, lo + 1, hi + 1]], 'fine ' + name, value + 80]);
    expect(r.best).toEqual([[[type, lo + 3, hi + 3]], 'masterwork ' + name, value + 300]);
    expect(r.broken[1][0]).toEqual(r.broken[0][0]);
    const [[s, f, armor], ...better] = r.armor;
    expect(better).toEqual([[s + 1, f, armor.replace('leather', 'fine leather')], [s + 2, f, armor.replace('leather', 'masterwork leather')]]);
});

test('what\'s rolled: an entry\'s grade, or each grade\'s chance; not what stacks, or neither hits nor stops anything; kept with a save; what isn\'t one is an error', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        hc.qualities.define([{id:'fine', name:'fine', damage:1, armor:1, value:80}, {id:'best', name:'best', damage:3}]);
        const parse = list => hc.Items.parseItemList(list),
            roll = (list, quality) => {
                const h = {inventory:{items:[]}};
                g.rollItems(h, parse(list), Math.random, null, quality);
                return h.inventory.items.map(it => it.quality ?? null);
            },
            many = roll([{kind:'dagger', count:2000, quality:{fine:30, best:10}}]),
            share = id => many.filter(q => q === id).length / 2000;
        g.addItem(c, Object.assign(g.makeItem('dagger'), {quality:'best', name:undefined}), true);
        const save = JSON.parse(JSON.stringify(g.exportToObj()));
        g.importFromObj(save);
        return {
            own:roll([{kind:'dagger', quality:'fine'}, 'dagger']), all:roll([{kind:'dagger', quality:'fine'}, 'dagger'], [['best', 100]]),
            not:roll([{kind:'arrow', count:5, quality:'fine'}, {kind:'lantern', quality:'fine'}, {kind:'vial', quality:'fine'}]),
            fine:share('fine'), best:share('best'),
            saved:g.getPlayerCore().inventory.items.some(it => it.kind === 'dagger' && it.quality === 'best'),
            bad:[parse([{kind:'dagger', quality:{fine:80, best:30}}]), parse([{kind:'dagger', quality:5}])],
            unknown:hc.Items.unknownIn(parse([{kind:'dagger', quality:'nice'}, {oneOf:['no_such', {kind:'dagger', quality:{fine:5}}]}])),
            define:hc.qualities.define([{id:'a', name:'a', damage:'x'}, 5]).length
        };
    });
    expect(r).toMatchObject({own:['fine', null], all:['fine', 'best'], saved:true, bad:[null, null], unknown:['nice', 'no_such']});
    expect(r.not.every(q => q === null)).toBe(true);
    expect(r.fine).toBeGreaterThan(0.25);
    expect(r.fine).toBeLessThan(0.35);
    expect(r.best).toBeGreaterThan(0.07);
    expect(r.best).toBeLessThan(0.13);
    expect(r.define).toBeGreaterThan(1);
});

test('picked in the Inventory, a weapon says its damage and armor what it stops, a fine one\'s more', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const [plain, fine, armor] = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        hc.qualities.define([{id:'fine', name:'fine', damage:1, armor:1}]);
        c.inventory.items.length = 0;
        Object.assign(hc.items.get('long_sword').equip, {damage:{slashing:[2, 8]}});
        Object.assign(hc.items.get('iron_helm').equip, {armor:{PHYSICAL:2}});
        return [['long_sword'], ['long_sword', 'fine'], ['iron_helm', 'fine']].map(([kind, quality]) => {
            const it = g.makeItem(kind);
            if (quality) it.quality = quality;
            g.addItem(c, it, true);
            return it.id;
        });
    });
    await page.keyboard.press('i');
    await sheetTab(page, 'inventory');
    const card = id => page.locator(`[data-card="${id}"]`);
    await pick(page, plain);
    await expect(card(plain)).toContainText('Damage: 2–8 slashing');
    await pick(page, fine);
    await expect(card(fine)).toContainText('Damage: 3–9 slashing');
    await pick(page, armor);
    await expect(card(armor)).toContainText('Armor: physical 3');
});

test('the data\'s: each cave\'s first map has plain chests, its second iron-bound, its third ornate, with something of its own; and the blacksmith sells fine work, never masterwork (but to a merchant: see trait-trees.spec)', async ({page}) => {
    await startGame(page, {realData:true});
    for (const cave of CAVES) {
        for (const n of [1, 2, 3]) {
            const map = readData(`gamemap/${cave}_${n}.json5`, {real:true}), tg = map.tileGenerator,
                chests = Object.keys({...tg.featureTable, ...tg.deadEndTable}).filter(k => k.endsWith('chest'));
            expect([cave, n, chests]).toEqual([cave, n, cave === 'caverns' && n === 1 ? [] : [['chest', 'iron_bound_chest', 'ornate_chest'][n - 1]]]);
            expect(map.loot.length).toBeGreaterThan(1);
        }
    }
    const r = await page.evaluate(() => {
        const g = hc.app.game, grades = new Set();
        for (let i = 0; i < 40; i++) for (const it of g.makeFixture(0, 0, 'blacksmith_counter').inventory.items.filter(it => !it.special)) grades.add(it.quality ?? 'plain');
        const worth = kind => {
            let sum = 0;
            for (let i = 0; i < 300; i++) for (const it of g.makeFixture(0, 0, kind).inventory.items) sum += g.itemValue(it) ?? 0;
            return sum / 300;
        };
        return {grades:[...grades].sort(), worth:['chest', 'iron_bound_chest', 'ornate_chest'].map(worth)};
    });
    expect(r.grades).toEqual(['fine', 'plain']);
    expect(r.worth[1]).toBeGreaterThan(r.worth[0] * 1.5);
    expect(r.worth[2]).toBeGreaterThan(r.worth[1] * 1.5);
});

for (const id of CAVES.map(c => c + '_3')) {
    test(`${id}: its hoard, whatever the seed: an ornate chest, locked, with what its map says; reached on foot; and its chests hold its loot`, async ({page}) => {
        test.setTimeout(120000);
        await startGame(page, {realData:true});
        const rows = await page.evaluate(([id, seeds]) => new Promise(done => hc.maps.loadMap(id, m => done(seeds.map(seed => {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game, map = g.gameMap, c = g.getPlayerCore(), at = map.placeOf('hoard') ?? map.placeOf('temple/hoard'),
                f = at && map.fixtures.get(g.key(at.x, at.y)),
                seen = new Set([g.key(c.x, c.y)]), queue = [[c.x, c.y]];
            for (const [ax, ay] of queue) {
                for (const [x, y] of g.neighbors(ax, ay)) {
                    const k = g.key(x, y), there = map.fixtures.get(k);
                    // (Through a door, and what can be broken or dug)
                    if (seen.has(k) || !(g.isOpen(x, y) || there?.hp) || k === g.key(at.x, at.y)) continue;
                    seen.add(k);
                    queue.push([x, y]);
                }
            }
            return {
                seed, kind:f?.subtype, locked:f?.state?.locked, lock:f?.lockDifficulty >= 35,
                gold:f?.inventory.items.some(it => it.kind === 'gold_coin' && it.count >= 100),
                made:f?.inventory.items.filter(it => it.quality).length > 0, holy:f?.inventory.items.filter(it => it.kind === 'vial').length,
                // (The obsidian's takes a jump: see passages.spec.mjs, which has it)
                reached:!!map.tileGenerator.tubes || !!at && g.neighbors(at.x, at.y).some(([x, y]) => seen.has(g.key(x, y))),
                others:[...map.own(map.fixtures)].filter(o => o !== f && o.subtype.endsWith('chest')).length
            };
        })))), [id, SEEDS]);
        for (const row of rows) expect(row).toMatchObject({kind:'ornate_chest', locked:true, lock:true, gold:true, made:true, holy:2, reached:true});
        expect(rows.some(r => r.others > 0)).toBe(true);
    });
}
