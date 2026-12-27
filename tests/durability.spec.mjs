import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/*  Durability: what can be equipped that doesn't stack wears with use, and its condition
    changes what it does. See js/hc/model/Durability.js. With the data's conditions (the
    tests' change nothing), on a cleared board; every blow hits, for its most, and none is
    critical. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const {itemConditions, brokenWeapon} = readData('items.json5', {real:true});
    await page.evaluate(([itemConditions, brokenWeapon]) => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules;
        hc.durability.define({itemConditions, brokenWeapon});
        rules.damageRoll = 'max';
        rules.critChance = rules.fumbleChance = '0';
        rules.apPool = '100';
        c.ap = g.apMax(c);
        c.stats.str = 16;
        // (What it carries: only these, equipped)
        window.wield = (...kinds) => {
            c.inventory.items.length = 0;
            const its = kinds.map(k => g.makeItem(k));
            for (const it of its) g.addItem(c, it);
            g.equipAll(c);
            return its[0];
        };
    }, [itemConditions, brokenWeapon]);
});

test('the data: six conditions; what\'s equipped and doesn\'t stack wears, 3% and 1-3 unless it says; digging tools hardly', () => {
    const {items, itemConditions, brokenWeapon} = readData('items.json5', {real:true}),
        {rules} = readData('rules.json5', {real:true});
    expect(itemConditions.map(c => [c.name, c.min, c.accuracy, c.damage, c.armor])).toEqual([
        ['perfect', 100, 1, 0, 1.1], ['good', 75, -1, 0, 1], ['fair', 50, -2, -1, 0.75], ['poor', 25, -4, -2, 0.5],
        ['battered', 1, -6, -3, 0.25], ['broken', 0, 0, 0, 0]
    ]);
    expect(brokenWeapon).toEqual({damage:{bludgeoning:[1, 3]}, subcategory:'club'});
    for (const id of ['pickaxe', 'sledgehammer', 'shovel']) expect(items[id].durability).toEqual({chance:1, loss:[1, 1]});
    expect([typeof rules.wearChance, typeof rules.wearLoss, rules.fumbleWear]).toEqual(['string', 'string', 2]);
});

test('an item\'s durability and condition: kinds that wear, its name, what\'s saved', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            sword = g.makeItem('long_sword'), darts = g.makeItem('dart', 3), rag = g.makeItem('rag');
        out.push(hc.items.get('long_sword').durability, hc.items.get('dart').durability, hc.items.get('rag').durability,
            hc.items.get('leather_armor').durability);
        out.push(g.durabilityOf(sword), g.itemName(sword), g.durabilityOf(darts));
        for (const d of [99, 75, 74, 50, 25, 1, 0]) {
            g.setDurability(sword, d);
            out.push(g.itemName(sword));
        }
        g.setDurability(sword, 60);
        g.addItem(c, sword);
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        out.push(g.getPlayerCore().inventory.items.find(it => it.kind === 'long_sword')?.durability, g.durabilityOf(rag));
        return out;
    });
    expect(r).toEqual([
        {chance:3, loss:[1, 3]}, null, null, {chance:3, loss:[1, 3]},
        100, 'long sword', null,
        'long sword (good)', 'long sword (good)', 'long sword (fair)', 'long sword (fair)', 'long sword (poor)',
        'long sword (battered)', 'long sword (broken)',
        60, null
    ]);
});

test('a weapon\'s condition adds to its accuracy and damage; armor\'s multiplies its armor; broken, an improvised club', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            sword = window.wield('long_sword'),
            at = d => {
                g.setDurability(sword, d);
                return [g.accuracyOf(c, null), g.damageRange(c, null)];
            };
        out.sword = [100, 80, 60, 30, 10].map(at);
        g.setDurability(sword, 0);
        out.broken = [g.damageRange(c, null), g.penetrationFor(c, null, 'slashing'), g.attackSkill(c, null),
            JSON.stringify(g.weaponAttacks(c))];
        const pike = window.wield('pike');
        out.pike = [JSON.stringify(g.weaponAttacks(c)) !== JSON.stringify({melee:{range:[1, 1], close:null}})];
        g.setDurability(pike, 0);
        out.pike.push(JSON.stringify(g.weaponAttacks(c)));
        const shirt = window.wield('chain_shirt'), base = hc.items.get('chain_shirt').equip.armor.PHYSICAL;
        out.armor = [100, 80, 60, 30, 10, 0].map(d => {
            g.setDurability(shirt, d);
            return g.armorFor(c, 'slashing');
        });
        out.base = base;
        return out;
    });
    const [acc, [lo, hi]] = r.sword[1];
    // (good: -1 to hit; perfect +1; fair -2 and -1 damage; poor -4, -2; battered -6, -3)
    expect(r.sword).toEqual([
        [acc + 2, [lo, hi]], [acc, [lo, hi]], [acc - 1, [lo - 1, hi - 1]], [acc - 3, [lo - 2, hi - 2]],
        [acc - 5, [Math.max(0, lo - 3), hi - 3]]
    ]);
    expect(r.broken[1]).toBe(0);
    expect(r.broken[2]).toBe('clubs');
    expect(r.broken[3]).toBe(JSON.stringify({melee:{range:[1, 1], close:null}}));
    expect(r.broken[0][1] - r.broken[0][0]).toBe(2);
    expect(r.pike).toEqual([true, JSON.stringify({melee:{range:[1, 1], close:null}})]);
    expect(r.armor).toEqual([Math.round(r.base * 1.1), r.base, Math.round(r.base * 0.75), Math.round(r.base * 0.5),
        Math.round(r.base * 0.25), 0]);
});

test('hits wear what hit, and armor that stopped some of a blow; breaking is logged', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules, out = [],
            sword = window.wield('long_sword'),
            e = g.addPiece('core', 'enemy', 1, 0);
        g.fixMaxHp(e, 1000);
        rules.wearChance = '100';
        rules.wearLoss = 'loss';
        g.playerAttack(c, 1, 0);
        out.push(100 - g.durabilityOf(sword) >= 1 && 100 - g.durabilityOf(sword) <= 3);
        // (Its armor: what wears is what stops it)
        const shirt = g.makeItem('chain_shirt');
        g.addItem(c, shirt);
        g.equipAll(c);
        g.wearArmor(c, 'slashing');
        out.push(g.durabilityOf(shirt) < 100);
        // (One more and it breaks: logged, and its name says so)
        g.setDurability(sword, 1);
        const log = g.combatLog.length;
        c.ap = g.apMax(c);
        g.playerAttack(c, 1, 0);
        out.push(g.durabilityOf(sword), g.combatLog.slice(log).filter(l => ['worn', 'broke'].includes(l.kind)).map(l => l.kind),
            g.itemName(sword));
        // (A fumble may wear it badly: five times a roll of its loss)
        g.setDurability(sword, 100);
        rules.fumbleOffBalance = rules.fumbleDrop = 0;
        rules.fumbleWear = 1;
        rules.wearLoss = 'fumble ? loss * 5 : loss';
        g.fumble(c, null);
        out.push(100 - g.durabilityOf(sword) >= 5 && 100 - g.durabilityOf(sword) <= 15);
        return out;
    });
    expect(r).toEqual([true, true, 0, ['broke'], 'long sword (broken)', true]);
});

test('digging wears a sword fast, a pickaxe hardly at all', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules;
        rules.wearChance = 'tool ? chance : chance * (solid ? 4 : 1) * Math.max(1, 1 + (hard - own / 2) / 4)';
        rules.wearLoss = 'fumble ? loss * 5 : (solid && !tool ? loss * 2 : loss)';
        const lost = kind => {
            const it = window.wield(kind);
            g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {solid:'cave_rock'}));
            for (let i = 0; i < 50; i++) {
                c.ap = g.apMax(c);
                g.playerDig(c, 1, 0);
                g.turn++;
            }
            return 100 - g.durabilityOf(it);
        };
        return {sword:lost('long_sword'), pickaxe:lost('pickaxe')};
    });
    // (A sword: 12% a blow, 2-6 a time, about 24 in 50; a pickaxe: 1%, 1)
    expect(r.sword).toBeGreaterThan(10);
    expect(r.pickaxe).toBeLessThanOrEqual(3);
});

test('what\'s rolled starts worn: your background\'s good or better, an enemy\'s 50-90, a cabinet\'s 25-100', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {};
        const e = g.addPiece('core', 'enemy', 3, 0, null, 'goblin_reaver');
        // (Not a flask: only fire wears one)
        out.enemy = e.inventory.items.filter(it => g.isDurable(it) && g.itemKind(it).durability.chance > 0).map(it => g.durabilityOf(it));
        const you = g.groundAt(6, 6, true);
        g.rollItems(you, [{kind:'long_sword', count:[3, 3], contents:[]}], () => 0.5, [75, 100]);
        out.yours = you.inventory.items.map(it => g.durabilityOf(it));
        const f = g.makeFixture(5, 5, 'chest', () => 0.999, 'feature');
        out.chest = f.inventory.items.filter(it => g.isDurable(it)).map(it => g.durabilityOf(it));
        g.rollItems(you, [{kind:'dagger', count:[1, 1], contents:[], durability:[40, 40]}], () => 0.5, [75, 100]);
        out.said = g.durabilityOf(you.inventory.items.at(-1));
        return out;
    });
    expect(r.enemy.length).toBeGreaterThan(0);
    expect(r.enemy.every(d => d >= 50 && d <= 90)).toBe(true);
    expect(r.yours.length).toBe(3);
    expect(r.yours.every(d => d >= 75 && d <= 100)).toBe(true);
    expect(r.chest.length).toBeGreaterThan(0);
    expect(r.chest.every(d => d >= 25 && d <= 100)).toBe(true);
    expect(r.said).toBe(40);
});

test('what\'s neither a weapon nor armor is no use in an unusable condition, poor or worse, and isn\'t equipped, till it\'s repaired (Maynard, 12-23)', async ({page}) => {
    // (The conditions as they are: see above)
    expect(readData('items.json5', {real:true}).itemConditions.filter(c => c.unusable || c.broken).map(c => c.name)).toEqual(['poor', 'battered', 'broken']);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, set = (kind, d) => {
            const it = g.makeItem(kind);
            g.setDurability(it, d);
            g.addItem(c, it);
            return it;
        };
        c.inventory.items = [];
        // (A weapon and armor: only their conditions)
        const sword = set('long_sword', 60), helm = set('iron_helm', 60);
        g.equipAll(c);
        const whole = g.weaponOf(c).damage;
        for (const it of [sword, helm]) g.setDurability(it, 30);
        out.gear = [g.isWornOut(sword), g.isWornOut(helm), g.weaponOf(c).damage === whole, g.itemName(sword), g.isBroken(sword)];
        g.unequip(sword);
        out.gear.push(g.equipProblem(c, sword.id), g.bestWeapon(c)?.kind);
        c.inventory.items = [];
        const ring = set('ring_of_fire', 60), lamp = g.makeItem('lantern');
        g.addItem(lamp, g.makeItem('oil', 200), true);
        g.addItem(c, lamp);
        g.equipAll(c);
        const now = () => [g.resistanceFor(c, 'fire'), !!g.lightOf(c)];
        out.good = now();
        for (const it of [ring, lamp]) g.setDurability(it, 40);
        out.bad = now();
        const oil = g.fuelIn(lamp);
        g.burnLamps();
        out.oil = g.fuelIn(lamp) === oil;
        g.unequip(ring);
        out.equip = g.equipProblem(c, ring.id);
        // (Dropped on its box, in the Inventory, the same)
        const finger = g.slotTable(c).find(s => s.id.startsWith('finger')).ref;
        out.at = [g.equipAtProblem(c, ring.id, finger)];
        g.setDurability(ring, 50);
        out.at.push(g.equipAtProblem(c, ring.id, finger));
        out.mended = g.equipProblem(c, ring.id);
        // A flask: it leaks, but what's in it can be got out
        const flask = set('flask', 100);
        g.addItem(flask, g.makeItem('water', 100), true);
        out.flask = [g.addProblem(flask, g.makeItem('water', 50))];
        g.setDurability(flask, 30);
        out.flask.push(g.addProblem(flask, g.makeItem('water', 50)), g.liquidIn(flask).count);
        out.skills = ['lantern', 'flask', 'ring_of_fire', 'iron_helm', 'long_sword', 'pickaxe', 'wooden_shield'].map(k => g.repairSkillOf(g.makeItem(k)));
        return out;
    });
    expect(r.gear).toEqual([false, false, true, 'long sword (poor)', false, '', 'long_sword']);
    expect(r.good).toEqual([3, true]);
    expect(r.bad).toEqual([0, false]);
    expect(r.oil).toBe(true);
    expect([r.equip, r.mended]).toEqual(['worn-out', '']);
    expect(r.at).toEqual(['worn-out', '']);
    expect(r.flask).toEqual(['', 'leaks', 100]);
    expect(r.skills).toEqual(['tinkering', 'tinkering', 'tinkering', 'armorsmithing', 'weaponsmithing', 'tinkering', 'armorsmithing']);
});

test('a blow that harms a chest jars what\'s in it (Maynard, 12-26): what wears loses durability, metal a little, what\'s softer than it more; the rest that\'s softer may be destroyed, a vial spilling; not coins', async ({page}) => {
    const r = await page.evaluate(jarHarm => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {}, {rules} = g.gameMap,
            [x, y] = g.neighbors(c.x, c.y).find(([x, y]) => g.isOpen(x, y)),
            put = (...items) => {
                const f = g.makeFixture(x, y, 'chest', Math.random);
                f.inventory.items.length = 0;
                f.state.locked = true;
                g.gameMap.fixtures.set(g.key(x, y), f);
                for (const it of items) g.addItem(f, it, true);
                return f;
            },
            inside = f => f.inventory.items.map(it => [it.kind, it.count, g.durabilityOf(it)]);
        // (Its own hardness, not its oak's)
        hc.fixtures.get('chest').hardness = 8;
        const sword = g.makeItem('long_sword'), armor = g.makeItem('leather_armor'), vial = g.makeItem('vial');
        g.addItem(vial, g.makeItem('holy_water', 50), true);
        let f = put(sword, armor, vial, g.makeItem('bandage', 3), g.makeItem('gold_coin', 20));
        out.dr = g.thingDr(f, false);
        rules.jarHarm = 'own < hard ? 100 : 0';
        g.combatLog.length = 0;
        // (Nothing got through: nothing's jarred)
        g.hurtFixture(f, 0, c);
        out.none = inside(f).length;
        g.hurtFixture(f, 5, c);
        out.all = inside(f).map(([kind,, d]) => [kind, d === null || d]);
        out.spilled = g.mixAt(x, y).holy_water;
        out.log = g.combatLog.filter(e => e.kind === 'jarred').map(e => [e.what, e.items]);
        out.text = hc.logText.logLine(g.combatLog.find(e => e.kind === 'jarred'));
        // By the data's rule: all its HP lost, by how much softer than it each is
        rules.jarHarm = jarHarm;
        const helm = g.makeItem('iron_helm'), bow = g.makeItem('short_bow'), hide = g.makeItem('leather_armor');
        f = put(helm, bow, hide, g.makeItem('gold_coin', 4000), g.makeItem('bandage', 1), g.makeItem('lock_pick', 5));
        g.hurtFixture(f, 1000, c);
        out.gone = !g.gameMap.fixtures.has(g.key(x, y));
        const left = k => g.groundAt(x, y)?.inventory.items.find(it => it.kind === k);
        out.left = [100 - g.durabilityOf(helm), 100 - g.durabilityOf(bow), 100 - g.durabilityOf(hide), left('gold_coin').count, !!left('bandage'), left('lock_pick').count];
        // (Many light blows, as a few heavy ones: rounded by chance)
        out.light = 0;
        for (let i = 0; i < 10; i++) {
            const s = g.makeItem('long_sword');
            f = put(s);
            for (let n = 0; n < 20; n++) {
                g.turn++;
                g.hurtFixture(f, 1, c);
            }
            out.light += (100 - g.durabilityOf(s)) / 10;
        }
        return out;
    }, readData('rules.json5', {real:true}).rules.jarHarm);
    expect([r.dr, r.none]).toEqual([8, 5]);
    expect(r.all.map(([k]) => k)).toEqual(['long_sword', 'leather_armor', 'gold_coin']);
    expect(r.all[0][1]).toBe(100);
    expect(r.all[1][1]).toBeLessThanOrEqual(50);
    expect(r.spilled).toBe(50);
    expect(r.log).toHaveLength(1);
    expect(r.log[0][1]).toHaveLength(2);
    expect(r.text).toContain('inside the chest: ');
    expect(r.text).toContain('3 bandages');
    expect(r.gone).toBe(true);
    const [helm, bow, hide, coins, bandage, picks] = r.left;
    // (Iron, harder than the chest: up to 20; oak's 5 of 8, up to 37.5; leather's 1, up to
    // 87.5; cloth's 0, sure; steel that doesn't wear, untouched)
    expect(helm).toBeGreaterThanOrEqual(10);
    expect(helm).toBeLessThanOrEqual(20);
    expect(bow).toBeGreaterThanOrEqual(18);
    expect(bow).toBeLessThanOrEqual(38);
    expect(hide).toBeGreaterThanOrEqual(43);
    expect(hide).toBeLessThanOrEqual(88);
    expect(coins).toBe(4000);
    expect(bandage).toBe(false);
    expect(picks).toBe(5);
    expect(r.light).toBeGreaterThan(10);
    expect(r.light).toBeLessThan(20);
});

test('the data\'s chests are harder than the wood they\'re made of, each kind more than the last (Maynard, 12-26)', () => {
    const {fixtures, materials} = readData('environs.json5', {real:true});
    expect(['chest', 'iron_bound_chest', 'ornate_chest'].map(k => fixtures[k].hardness)).toEqual([8, 10, 12]);
    expect([materials.oakwood.hardness, materials.ironwood.hardness]).toEqual([5, 7]);
});
