import {test, expect} from '@playwright/test';
import {startGame, clearBoard, invBtn, pick, T} from './helpers.mjs';

/* global pack, hold, roll, has */

// Crafts (Maynard, 12-27; see js/hc/model/Crafts.js): things fashioned out of scraps.
const setUp = async page => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        g.selectedId = p.id;
        p.ap = 100000;
        window.pack = g.makeItem('backpack');
        p.inventory.items = [];
        g.addItem(p, pack, true);
        g.equipAll(p);
        window.hold = (kind, n = 1) => {
            const it = g.makeItem(kind, n);
            g.addItem(pack, it, true);
            return it;
        };
        window.roll = n => {g.combatRoll = () => (n - 0.5) / 100;};
        window.has = (...kinds) => kinds.map(k => g.countOf(p, k));
    });
};

test('a craft takes its skill, trained, all it\'s made of and an action; all of it\'s used up, well or badly, and only a success is learned from', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, last = () => g.combatLog.filter(e => e.kind === 'craft').at(-1),
            earned = f => {
                const was = p.skills.lockpicking.xp ?? 0;
                f();
                return p.skills.lockpicking.xp > was;
            };
        for (const s of ['lockpicking', 'armorsmithing']) delete p.skills[s];
        const metal = hold('metal_scraps', 5);
        out.untrained = [g.craftsWith(p, 'metal_scraps').some(c => c.id === 'lock_pick'), g.craftProblem(p, 'lock_pick'), g.playerCraft(p, 'lock_pick')];
        g.trainSkill(p, 'lockpicking');
        g.trainSkill(p, 'armorsmithing');
        const ap = p.ap;
        roll(1);
        out.wellXp = earned(() => g.playerCraft(p, 'lock_pick'));
        out.well = [has('lock_pick', 'metal_scraps', 'metal_splinters'), ap - p.ap === g.actionCost(p), last().success];
        roll(100);
        out.badXp = earned(() => g.playerCraft(p, 'lock_pick'));
        out.bad = [has('lock_pick', 'metal_scraps', 'metal_splinters'), last().success];
        // A kit takes leather too, gone if it goes wrong
        out.short = g.craftProblem(p, 'armorsmith_kit');
        hold('leather_scraps', 2);
        g.playerCraft(p, 'armorsmith_kit');
        out.badKit = has('armorsmith_kit', 'metal_scraps', 'leather_scraps', 'metal_splinters');
        roll(1);
        g.playerCraft(p, 'armorsmith_kit');
        out.kit = has('armorsmith_kit', 'metal_scraps', 'leather_scraps', 'metal_splinters');
        p.ap = 0;
        out.ap = g.craftProblem(p, 'lock_pick');
        out.metal = metal.count;
        return out;
    });
    expect(r).toEqual({
        untrained:[false, 'untrained', false],
        wellXp:true, well:[[1, 4, 0], true, true], badXp:false, bad:[[1, 3, 1], false],
        short:'short', badKit:[0, 2, 1, 2], kit:[1, 1, 0, 2], ap:'ap', metal:1
    });
});

test('a weaponsmith makes kits, a fletcher arrows and bolts; a newly trained one of any goes well more often than not', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {};
        roll(1);
        for (const k of Object.keys(p.stats)) p.stats[k] = 10;
        for (const s of ['lockpicking', 'armorsmithing', 'weaponsmithing', 'leatherworking', 'fletching']) {
            delete p.skills[s];
            g.trainSkill(p, s);
        }
        // (Armor-piercing ones are harder: Maynard, 1-1)
        out.chances = hc.crafts.list().filter(c => !c.workshop && c.id !== 'piercing_arrow').map(c => g.checkChance(p, c.skills[0], c.difficulty)).every(n => n > 50 && n < 70);
        out.harder = g.checkChance(p, 'fletching', hc.crafts.get('piercing_arrow').difficulty);
        hold('metal_scraps', 6);
        hold('wood_scraps', 3);
        out.made = ['weaponsmith_kit', 'arrow', 'bolt', 'piercing_arrow', 'arrow'].map(id => g.playerCraft(p, id));
        out.has = has('weaponsmith_kit', 'arrow', 'bolt', 'piercing_arrow', 'metal_scraps', 'wood_scraps');
        return out;
    });
    expect(r).toMatchObject({chances:true, made:[true, true, true, true, false], has:[1, 5, 5, 5, 0, 0]});
    expect(r.harder).toBeGreaterThan(20);
    expect(r.harder).toBeLessThan(55);
});

test('Feyruda, three, is refined into Feyrugda at a forge, by a weaponsmith or an armorsmith; gone wrong, one of the three\'s lost (Maynard, 12-28)', async ({page}) => {
    await setUp(page);
    const id = await page.evaluate(() => {
        for (const s of ['weaponsmithing', 'armorsmithing']) delete hc.app.game.getPlayerCore().skills[s];
        return hold('feyruda', 7).id;
    });
    expect(await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, craft = hc.crafts.get('feyrugda');
        out.untrained = [g.craftsWith(p, 'feyruda').length, g.craftProblem(p, 'feyrugda')];
        g.trainSkill(p, 'armorsmithing');
        out.one = g.craftSkill(p, craft);
        g.trainSkill(p, 'weaponsmithing');
        p.skills.weaponsmithing.level = 10;
        out.better = g.craftSkill(p, craft);
        out.away = [g.craftProblem(p, 'feyrugda'), g.playerCraft(p, 'feyrugda')];
        const f = g.makeFixture(p.x + 1, p.y, 'forge');
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        f.revealedAt = g.turn;
        g.world.changed();
        roll(100);
        out.bad = [g.playerCraft(p, 'feyrugda'), has('feyruda', 'feyrugda')];
        roll(1);
        out.well = [g.playerCraft(p, 'feyrugda'), g.playerCraft(p, 'feyrugda'), has('feyruda', 'feyrugda'), g.craftProblem(p, 'feyrugda')];
        g.addItem(pack, g.makeItem('feyruda', 3), true);
        return out;
    })).toEqual({
        untrained:[0, 'untrained'], one:'armorsmithing', better:'weaponsmithing', away:['forge', false],
        bad:[true, [6, 0]], well:[true, true, [0, 2], 'short']
    });
    expect(id).toBeTruthy();
    const ore = await page.evaluate(() => pack.inventory.items.find(i => i.kind === 'feyruda').id);
    await page.keyboard.press('i');
    await pick(page, ore);
    const btn = invBtn(page, ore, 'craft');
    await expect(btn).toHaveText(T('btn-rag-refine', 'Feyrugda'));
    await btn.click();
    expect(await page.evaluate(() => has('feyruda', 'feyrugda')[0])).toBeLessThan(3);
});

test('a scrap\'s card has a button for each thing it can be fashioned into, and says what\'s missing', async ({page}) => {
    await setUp(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        for (const s of ['weaponsmithing', 'fletching']) delete p.skills[s];
        for (const s of ['lockpicking', 'armorsmithing']) if (!p.skills[s]) g.trainSkill(p, s);
        roll(1);
        return hold('metal_scraps', 2).id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    const btns = invBtn(page, id, 'craft');
    await expect(btns).toHaveCount(3); // (and a wooden shield)
    await expect(btns.nth(0)).toHaveText(T('btn-rag-craft', 'lock pick'));
    await expect(btns.nth(1)).toHaveAttribute('title', new RegExp(T('inv-why-short', '1 metal scrap, 1 leather scrap').replace(/1 /g, '(1 )?')));
    await btns.nth(0).click();
    expect(await page.evaluate(() => has('lock_pick', 'metal_scraps'))).toEqual([1, 1]);
});
