import {test, expect} from '@playwright/test';
import {startGame, clearBoard, invBtn, pick, readData, T} from './helpers.mjs';

/* global g, p, pack, hold, roll, has, forge */

/*  Refining ore at a forge, alloys, and the charcoal a wood fire leaves (Maynard, 12-28; see
    js/hc/model/Crafts.js, Fires.js, and data/recipes.json5), with the game's own data. */

/*  Your core alone, trained in Armorsmithing, with an empty backpack. On window: g, p (your core),
    pack, hold(kind, n), which puts that in it, has(...kinds), how many of each it carries,
    roll(n), which makes every d100 that, and forge(), which stands one next to it. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, p = window.p = g.getPlayerCore();
        g.selectedId = p.id;
        p.ap = 100000;
        p.stats = {...p.stats, str:40, con:40, int:10, dex:10};
        p.skills = {};
        g.trainSkill(p, 'armorsmithing');
        window.pack = g.makeItem('backpack');
        p.inventory.items = [];
        g.addItem(p, pack, true);
        g.equipAll(p);
        window.hold = (kind, n = 1) => {
            g.addItem(pack, g.makeItem(kind, n), true);
            return pack.inventory.items.find(i => i.kind === kind);
        };
        window.roll = n => {g.combatRoll = () => (n - 0.5) / 100;};
        window.has = (...kinds) => kinds.map(k => g.countOf(p, k));
        window.forge = () => {
            const f = g.makeFixture(p.x + 1, p.y, 'forge', hc.makeRng(1));
            f.revealedAt = g.turn;
            g.gameMap.fixtures.set(g.key(f.x, f.y), f);
            g.world.changed();
        };
    });
});

test('every ore has a craft that refines it, by Weaponsmithing or Armorsmithing, at a forge; what it makes weighs no more than went in', async () => {
    const {crafts} = readData('recipes.json5', {real:true}), {materials} = readData('environs.json5', {real:true}), {items} = readData('items.json5', {real:true}),
        ores = Object.keys(items).filter(k => materials[items[k].material]?.ore > 0), refining = Object.values(crafts).filter(c => c.refines),
        listed = v => v.map(e => typeof e === 'string' ? [e, 1] : [e.kind, e.count ?? 1]),
        weighs = ([k, n]) => n * (items[k].weight ?? (items[k].volume ?? 0) * (materials[items[k].material]?.density ?? 0));
    expect(ores.length).toBe(8);
    for (const o of ores) expect([o, refining.filter(c => c.from[o]).length]).toEqual([o, 1]);
    for (const c of refining) {
        expect(c).toMatchObject({skill:['weaponsmithing', 'armorsmithing'], workshop:true});
        const sum = list => list.map(weighs).reduce((a, b) => a + b, 0);
        expect([c.name, sum(listed(c.into)) <= sum(Object.entries(c.from)) + 1]).toEqual([c.name, true]);
    }
});

test('ore\'s refined into ingots next to a forge, by either skill, a chunk an action; gone wrong, it\'s left to try again; untrained, or away from one, it can\'t be', async ({page}) => {
    expect(await page.evaluate(() => {
        const out = [];
        hold('iron_ore', 3);
        out.push(g.craftProblem(p, 'iron_ingot'));
        forge();
        roll(1);
        out.push(g.playerCraft(p, 'iron_ingot'), has('iron_ore', 'iron_ingot'), g.combatLog.at(-1).refines);
        roll(100);
        out.push(g.playerCraft(p, 'iron_ingot'), has('iron_ore', 'iron_ingot'));
        p.skills = {};
        out.push(g.craftProblem(p, 'iron_ingot'));
        g.trainSkill(p, 'weaponsmithing');
        roll(1);
        out.push(g.playerCraft(p, 'iron_ingot'), has('iron_ore', 'iron_ingot'));
        return out;
    })).toEqual(['forge', true, [2, 1], true, true, [2, 1], 'untrained', true, [1, 2]]);
});

test('gone wrong, an alloy loses one of what goes into it, no more', async ({page}) => {
    expect(await page.evaluate(() => {
        forge();
        roll(100);
        for (const [k, n] of [['iron_ingot', 1], ['charcoal', 2], ['copper_ingot', 5], ['tin_ingot', 1], ['zinc_ingot', 1]]) hold(k, n);
        const out = [], left = () => has('iron_ingot', 'charcoal', 'copper_ingot', 'tin_ingot', 'zinc_ingot');
        for (const id of ['steel_ingot', 'bronze_ingot', 'brass_ingot']) out.push(g.playerCraft(p, id), left());
        return out;
    })).toEqual([true, [1, 1, 5, 1, 1], true, [1, 1, 4, 1, 1], true, [1, 1, 3, 1, 1]]);
});

test('steel is iron and charcoal, bronze copper and tin, brass copper and zinc; silver ore gives lead too', async ({page}) => {
    expect(await page.evaluate(() => {
        forge();
        roll(1);
        for (const [k, n] of [['iron_ingot', 1], ['copper_ingot', 5], ['tin_ingot', 1], ['zinc_ingot', 1], ['silver_ore', 1]]) hold(k, n);
        const out = [g.craftProblem(p, 'steel_ingot')];
        hold('charcoal', 2);
        for (const id of ['steel_ingot', 'bronze_ingot', 'brass_ingot', 'silver_ingot']) out.push(g.playerCraft(p, id));
        return [...out, has('steel_ingot', 'bronze_ingot', 'brass_ingot', 'silver_ingot', 'lead_ingot'), has('iron_ingot', 'charcoal', 'copper_ingot', 'tin_ingot', 'zinc_ingot')];
    })).toEqual(['short', true, true, true, true, [1, 4, 3, 1, 1], [0, 0, 0, 0, 0]]);
});

test('cinnabar gives quicksilver, into something empty to drink from, or with some in it; with nothing that has the room, it can\'t be refined', async ({page}) => {
    expect(await page.evaluate(() => {
        forge();
        roll(1);
        hold('cinnabar', 4);
        const out = [g.craftProblem(p, 'quicksilver')], ml = () => pack.inventory.items.map(i => g.liquidIn(i)?.parts ?? null).filter(Boolean),
            flask = parts => {
                const f = g.makeItem('flask');
                if (parts) g.addItem(f, g.makeLiquid(...parts), true);
                pack.inventory.items.push(f);
            };
        flask(['water', 250]);
        flask(['water', 10]);
        out.push(g.craftProblem(p, 'quicksilver'));
        flask();
        out.push(g.playerCraft(p, 'quicksilver'), ml());
        out.push(g.craftProblem(p, 'quicksilver'));
        flask();
        out.push(g.playerCraft(p, 'quicksilver'), ml(), has('cinnabar'));
        return out;
    })).toEqual(['vessel', 'vessel', true, [{water:250}, {water:10}, {quicksilver:200}], 'vessel', true,
        [{water:250}, {water:10}, {quicksilver:250}, {quicksilver:150}], [2]]);
});

test('ore\'s card has a button that says it\'s refined, and why it can\'t be', async ({page}) => {
    const id = await page.evaluate(() => {
        roll(1);
        return hold('copper_ore', 2).id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    const btn = invBtn(page, id, 'craft');
    await expect(btn).toHaveText(T('btn-rag-refine', 'copper ingot'));
    await expect(btn).toHaveAttribute('title', new RegExp(T('inv-why-forge')));
    await page.keyboard.press('Escape');
    await page.evaluate(() => forge());
    await page.keyboard.press('i');
    await pick(page, id);
    await expect(btn).toHaveAttribute('title', /you still have: chunk of copper ore\./);
    await btn.click();
    expect(await page.evaluate(() => has('copper_ore', 'copper_ingot'))).toEqual([1, 1]);
});

test('wood burned through may leave charcoal, by its size, a splinter seldom; not leather or cloth', async ({page}) => {
    expect(await page.evaluate(() => {
        const out = {}, at = [p.x + 3, p.y], left = () => {
            const n = g.groundAt(...at)?.inventory.items.find(i => i.kind === 'charcoal')?.count ?? 0;
            g.world.ground.delete(g.key(...at));
            return n;
        }, burn = (kind, n) => {
            const it = g.makeItem(kind, n);
            g.addItem(g.groundAt(...at, true), it, true);
            g._burnUp(...at, it, n);
            return left();
        };
        roll(20);
        Object.assign(out, {scraps:burn('wood_scraps', 3), club:burn('great_club', 1) >= 1, splinters:burn('wood_splinters', 5), leather:burn('leather_scraps', 3), rag:burn('breeches', 1)});
        const f = g.makeFixture(...at, 'wooden_door', hc.makeRng(1));
        g.gameMap.fixtures.set(g.key(...at), f);
        g._charFixture(f, 1000);
        out.door = left() > 3;
        roll(99);
        out.none = burn('wood_scraps', 3);
        return out;
    })).toEqual({scraps:3, club:true, splinters:0, leather:0, rag:0, door:true, none:0});
});

test('the town\'s blacksmith buys ore and ingots, not other materials, and has charcoal', async ({page}) => {
    expect(await page.evaluate(() => {
        const f = g.makeFixture(p.x + 1, p.y, 'blacksmith_counter', hc.makeRng(1));
        f.revealedAt = g.turn;
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        g.world.changed();
        const buys = k => !!g.shopFor(p, g.makeItem(k));
        return [['iron_ore', 'cinnabar', 'steel_ingot', 'gold_ingot', 'feyruda', 'feyrugda', 'long_sword'].every(buys), ['rock', 'wood_scraps', 'raw_meat'].some(buys),
            hc.fixtures.get('blacksmith_counter').contents.some(e => e.kind === 'charcoal')];
    })).toEqual([true, false, true]);
});
