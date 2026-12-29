import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, readData, T, invBtn, pick} from './helpers.mjs';

/*  Repairing what wears: Weaponsmithing, Armorsmithing and Tinkering, with a kit as far as
    good, at a forge from broken and up to perfect. See js/hc/model/Repair.js. With the
    data's conditions, on a cleared board; checks always succeed unless a test says. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const {itemConditions, brokenWeapon} = readData('items.json5', {real:true});
    await page.evaluate(([itemConditions, brokenWeapon]) => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules;
        hc.durability.define({itemConditions, brokenWeapon});
        rules.skillCheckMin = rules.skillCheckMax = 100;
        rules.apPool = '100';
        c.ap = g.apMax(c);
        c.inventory.items.length = 0;
        // (Trained in what can't be used untrained: Maynard, 12-20)
        for (const id of ['weaponsmithing', 'armorsmithing', 'tinkering']) g.trainSkill(c, id);
        // (Something it carries, so worn)
        window.carry = (kind, d = 100, count = 1) => {
            const it = g.makeItem(kind, count);
            g.setDurability(it, d);
            g.addItem(c, it);
            return it;
        };
    }, [itemConditions, brokenWeapon]);
});

test('the data: four skills, four kits, a forge for all four; how hard each condition is to repair up to; who starts with them', () => {
    const {items, itemConditions} = readData('items.json5', {real:true}),
        {skills} = readData('skills.json5', {real:true}),
        {fixtures} = readData('environs.json5', {real:true}),
        {backgrounds} = readData('entities.json5', {real:true}),
        kinds = list => (list ?? []).map(e => typeof e === 'string' ? e : e.kind),
        has = (id, skill) => [...backgrounds[id].trained ?? [], ...backgrounds[id].favored ?? []].includes(skill);
    expect(['weaponsmithing', 'armorsmithing', 'leatherworking', 'tinkering'].map(id => !!skills[id])).toEqual([true, true, true, true]);
    expect(['weaponsmith_kit', 'armorsmith_kit', 'leatherworker_kit', 'tinker_kit'].map(id => [items[id].repairKit, items[id].stack > 1])).toEqual([
        ['weaponsmithing', true], ['armorsmithing', true], ['leatherworking', true], ['tinkering', true]
    ]);
    expect(fixtures.forge.workshop).toEqual(['weaponsmithing', 'armorsmithing', 'leatherworking', 'tinkering']);
    expect(itemConditions.map(c => c.repair ?? null)).toEqual([
        {difficulty:22, workshop:true}, {difficulty:14}, {difficulty:10}, {difficulty:8}, {difficulty:18, workshop:true}, null
    ]);
    // (Maynard, 12-20: the clan smith both smithing skills and their kits, the soldier neither; the artisan
    // and the miner Tinkering, and a tinker's kit)
    expect([has('clan_smith', 'weaponsmithing'), has('clan_smith', 'armorsmithing'),
        ['weaponsmith_kit', 'armorsmith_kit'].every(k => kinds(backgrounds.clan_smith.items).includes(k)),
        has('artisan', 'tinkering'), kinds(backgrounds.artisan.items).includes('tinker_kit'),
        has('miner', 'tinkering'), kinds(backgrounds.miner.items).includes('tinker_kit'),
        has('soldier', 'armorsmithing'), kinds(backgrounds.soldier.items).includes('armorsmith_kit')])
        .toEqual([true, true, true, true, true, true, true, false, false]);
});

test('what repairs what, and up to what', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        return ['long_sword', 'chain_shirt', 'wooden_shield', 'pickaxe', 'rag'].map(k => g.repairSkillOf(g.makeItem(k)))
            .concat([[60, 'good'], [30, 'fair'], [10, 'poor'], [0, 'battered'], [80, 'perfect'], [100, null]].map(([d]) => {
                const it = g.makeItem('long_sword');
                g.setDurability(it, d);
                return g.repairTarget(it)?.name ?? null;
            }));
    });
    expect(r).toEqual(['weaponsmithing', 'armorsmithing', 'armorsmithing', 'tinkering', null,
        'good', 'fair', 'poor', 'battered', 'perfect', null]);
});

test('with a kit: up to the next condition\'s least, a kit used a try, as far as good; not from broken, nor to perfect', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], rules = g.gameMap.rules,
            sword = window.carry('long_sword', 60);
        out.push(g.repairProblem(c, sword.id));
        const kits = window.carry('weaponsmith_kit', 100, 3);
        out.push(g.repairProblem(c, sword.id), g.playerRepair(c, sword.id), g.durabilityOf(sword), kits.count,
            g.repairProblem(c, sword.id));
        // (A failure uses a kit up too, and changes nothing.)
        g.setDurability(sword, 30);
        rules.skillCheckMin = rules.skillCheckMax = 0;
        out.push(g.playerRepair(c, sword.id), g.durabilityOf(sword), kits.count);
        const broken = window.carry('short_sword', 0), shirt = window.carry('chain_shirt', 40);
        out.push(g.repairProblem(c, broken.id), g.repairProblem(c, shirt.id), g.repairProblem(c, g.makeItem('rag').id));
        return out;
    });
    expect(r).toEqual(['nokit', '', true, 75, 2, 'workshop', true, 30, 1, 'workshop', 'nokit', 'missing']);
});

test('at a forge: no kit, from broken, and up to perfect', async ({page}) => {
    await putFixture(page, 1, 0, 'forge');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            broken = window.carry('short_sword', 0), good = window.carry('pickaxe', 80), shirt = window.carry('chain_shirt', 40);
        out.push(g.fixtureType(g.repairOdds(c, broken.id).workshop).name, g.playerRepair(c, broken.id), g.durabilityOf(broken),
            g.itemName(broken));
        out.push(g.playerRepair(c, good.id), g.durabilityOf(good), good.durability, g.playerRepair(c, shirt.id),
            g.durabilityOf(shirt));
        return out;
    });
    expect(r).toEqual(['Forge', true, 1, 'short sword (battered)', true, 100, undefined, true, 50]);
});

test('the Inventory repairs, saying how likely and with what', async ({page}) => {
    const id = await page.evaluate(() => {
        window.carry('weaponsmith_kit', 100, 2);
        return window.carry('long_sword', 60).id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    const btn = invBtn(page, id, 'repair');
    await expect(btn).toHaveAttribute('title', T('tip-repair', 'long sword (fair)', 'good', 100, 'Weaponsmithing',
        T('repair-using', "weaponsmith's kit"), 1));
    await btn.click();
    expect(await page.evaluate(id => hc.app.game.durabilityOf(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item), id))
        .toBe(75);
    await expect(invBtn(page, id, 'repair')).toHaveCount(1);
});
