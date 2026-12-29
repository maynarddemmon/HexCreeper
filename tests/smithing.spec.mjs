import {test, expect} from '@playwright/test';
import {startGame, clearBoard, invBtn, pick, readData, T} from './helpers.mjs';

/* global g, p, pack, hold, roll, has, forge */

/*  Making weapons and armor of ingots, and things of leather (Maynard, 12-28; see
    js/hc/model/Crafts.js and data/recipes.json5), with the game's own data. */

/*  Your core alone, trained in Weaponsmithing, Armorsmithing and Leatherworking, with an empty
    backpack. On window: g, p (your core), pack, hold(kind, n), which puts that in it,
    has(...kinds), how many of each it carries, roll(n), which makes every d100 that, and
    forge(kind), which stands one (or another fixture) next to it. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, p = window.p = g.getPlayerCore();
        g.selectedId = p.id;
        p.ap = 100000;
        p.stats = {...p.stats, str:40, con:40, int:10, dex:10};
        p.skills = {};
        for (const s of ['weaponsmithing', 'armorsmithing', 'leatherworking']) g.trainSkill(p, s);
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
        window.forge = (kind = 'forge') => {
            const f = g.makeFixture(p.x + 1, p.y, kind, hc.makeRng(1));
            f.revealedAt = g.turn;
            g.gameMap.fixtures.set(g.key(f.x, f.y), f);
            g.world.changed();
        };
    });
});

test('weapons are Weaponsmithing\'s to make, armor and shields Armorsmithing\'s, what else is of metal Tinkering\'s, what\'s of leather Leatherworking\'s; each metal thing at a forge, out of its own metal, no heavier than went in', async () => {
    const {crafts} = readData('recipes.json5', {real:true}), {items} = readData('items.json5', {real:true}), {materials} = readData('environs.json5', {real:true}),
        of = (k, f) => items[k][f] ?? (items[k].extends ? of(items[k].extends, f) : undefined),
        weighs = (k, n) => n * (of(k, 'weight') ?? of(k, 'volume') * materials[of(k, 'material')].density), seen = new Set();
    for (const [id, c] of Object.entries(crafts)) {
        const [made] = c.into, kind = made.kind ?? made, ingot = Object.keys(c.from).find(k => /_ingot$/.test(k)), category = of(kind, 'category');
        if (c.refines || !(ingot || c.from.leather_scraps)) continue;
        if (ingot) {
            seen.add(kind);
            expect([id, c.workshop]).toEqual([id, true]);
            expect([id, [c.skill].flat()[0]]).toEqual([id, category === 'armor' ? 'armorsmithing' : of(kind, 'equip') ? 'weaponsmithing' : 'tinkering']);
            if (!c.from.wood_scraps) expect([id, of(kind, 'material')]).toEqual([id, ingot.replace('_ingot', '')]);
            expect([id, weighs(kind, made.count ?? 1) <= Object.entries(c.from).reduce((n, [k, m]) => n + weighs(k, m), 0) * 2]).toEqual([id, true]);
        } else if (of(kind, 'material') === 'leather' && !/_kit$/.test(kind)) {
            seen.add(kind);
            expect(c).toMatchObject({skill:'leatherworking', workshop:true, kit:true});
        }
    }
    for (const k of ['long_sword', 'battle_axe', 'greatsword', 'dagger', 'spear', 'pike', 'plate_armor', 'chain_shirt', 'iron_helm', 'leather_boots', 'leather_belt', 'leather_armor']) expect(seen).toContain(k);
});

test('a success makes it plain, a critical one fine, what can be; a failure leaves some of the metal', async ({page}) => {
    expect(await page.evaluate(() => {
        const out = [], swords = () => p.inventory.items.concat(pack.inventory.items).filter(i => i.kind === 'long_sword').map(i => i.quality ?? 'plain');
        hold('steel_ingot', 3);
        out.push(g.craftProblem(p, 'long_sword'));
        forge();
        g.gameMap.rules.critChance = '5';
        roll(6);
        out.push(g.playerCraft(p, 'long_sword'), swords());
        roll(5);
        out.push(g.playerCraft(p, 'long_sword'), swords(), /fine/.test(g.combatLog.at(-1).got));
        roll(100);
        out.push(g.playerCraft(p, 'long_sword'), swords().length, has('steel_ingot', 'metal_scraps'));
        // (Darts can't be fine: they stack)
        hold('steel_ingot', 1);
        roll(1);
        out.push(g.playerCraft(p, 'dart'), has('dart'), p.inventory.items.concat(pack.inventory.items).find(i => i.kind === 'dart').quality ?? null);
        return out;
    })).toEqual(['forge', true, ['plain'], true, ['plain', 'fine'], true, true, 2, [0, 3], true, [20], null]);
});

test('masterwork takes a Feyrugda as well, and it\'s harder; it\'s on the Feyrugda\'s card, not the ingots\'; gone wrong, the Feyrugda\'s left', async ({page}) => {
    expect(await page.evaluate(() => {
        forge();
        hold('steel_ingot', 8);
        hold('feyrugda', 2);
        const ids = k => g.craftsWith(p, k).map(c => c.id), plain = hc.crafts.get('plate_armor'), best = hc.crafts.get('plate_armor_masterwork'),
            out = [ids('steel_ingot').some(id => /masterwork/.test(id)), ids('feyrugda').every(id => /masterwork/.test(id)), ids('feyrugda').includes('long_sword_masterwork'),
                best.difficulty > plain.difficulty, hc.crafts.get('leather_boots_masterwork') ?? null];
        roll(100);
        out.push(g.playerCraft(p, 'long_sword_masterwork'), has('steel_ingot', 'feyrugda', 'long_sword'));
        roll(1);
        out.push(g.playerCraft(p, 'plate_armor_masterwork'), has('steel_ingot', 'feyrugda', 'plate_armor'),
            p.inventory.items.concat(pack.inventory.items, g.groundAt(p.x, p.y)?.inventory.items ?? []).find(i => i.kind === 'plate_armor').quality);
        return out;
    })).toEqual([false, true, true, true, null, true, [7, 2, 0], true, [0, 1, 1], 'masterwork']);
});

test('leather\'s worked with a leatherworker\'s kit to hand, not used up, or at a forge or the leather shop; it mends what\'s of leather, using one up', async ({page}) => {
    expect(await page.evaluate(() => {
        hold('leather_scraps', 12);
        roll(1);
        const out = [g.craftProblem(p, 'leather_boots')];
        hold('leatherworker_kit', 2);
        out.push(g.playerCraft(p, 'leather_boots'), has('leather_boots', 'leather_scraps', 'leatherworker_kit'));
        g.removeKind(p, 'leatherworker_kit', 2);
        out.push(g.craftProblem(p, 'leather_belt'));
        forge('leather_counter');
        out.push(g.playerCraft(p, 'leather_belt'), has('leather_belt'));
        g.gameMap.fixtures.delete(g.key(p.x + 1, p.y));
        forge();
        out.push(g.craftProblem(p, 'leather_belt'));
        g.gameMap.fixtures.delete(g.key(p.x + 1, p.y));
        g.world.changed();
        const boots = hold('leather_boots');
        g.setDurability(boots, 40);
        out.push(['leather_boots', 'leather_armor', 'sling', 'chain_shirt', 'pickaxe'].map(k => g.repairSkillOf(g.makeItem(k))), g.repairProblem(p, boots.id));
        hold('leatherworker_kit', 2);
        out.push(g.playerRepair(p, boots.id), has('leatherworker_kit'), g.durabilityOf(boots) > 40);
        return out;
    })).toEqual(['kit', true, [1, 8, 2], 'kit', true, [1], '', ['leatherworking', 'leatherworking', 'leatherworking', 'armorsmithing', 'tinkering'], 'nokit', true, [1], true]);
});

test('a battle axe is an axe, one-handed, deeper into armor than a long sword; the blacksmith may have one', async ({page}) => {
    expect(await page.evaluate(() => {
        const axe = hc.items.get('battle_axe'), sword = hc.items.get('long_sword');
        return [axe.subcategory, axe.equipsInto.length, axe.equip.penetration.PHYSICAL > sword.equip.penetration.PHYSICAL,
            hc.fixtures.get('blacksmith_counter').contents.some(e => e.kind === 'battle_axe')];
    })).toEqual(['axe', 1, true, true]);
});

test('more than three things to make of a thing are in a list Make… opens, each with what it takes and how likely it is', async ({page}) => {
    const id = await page.evaluate(() => {
        roll(50);
        forge();
        return hold('steel_ingot', 2).id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    await expect(invBtn(page, id, 'craft')).toHaveCount(0);
    await invBtn(page, id, 'make').click();
    const rows = page.locator('.hc-rag-makes > div'), sword = rows.filter({hasText:'Long sword'});
    expect(await rows.count()).toBeGreaterThan(3);
    await expect(sword.locator('span')).toHaveText(T('rag-craft-needs', 'steel ingot', await page.evaluate(() => g.checkChance(p, 'weaponsmithing', hc.crafts.get('long_sword').difficulty))));
    await expect(rows.filter({hasText:'Plate armor'}).locator('button')).toHaveAttribute('aria-disabled', 'true');
    await sword.locator('button').click();
    expect(await page.evaluate(() => has('long_sword', 'steel_ingot'))).toEqual([1, 1]);
    // (Still open; and shut again)
    await expect(rows.first()).toBeVisible();
    await invBtn(page, id, 'make').click();
    await expect(rows).toHaveCount(0);
});
