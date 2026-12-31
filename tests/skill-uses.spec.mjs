import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, putFixture, menuItem, T, readData, pick, invBtn} from './helpers.mjs';

// Using skills outside a fight (see js/hc/model/SkillUses.js), on a cleared board (see
// clearBoard): your core alone, with no skills, its max HP 20 and HP 10 (a bludgeoning
// wound, a crush, of 10: see Vitals.js, Wounds), three bandages, First Aid's difficulty 10 whatever the wound,
// a bandage healing 3 plus a bonus of 1 (4 in all) and a fumble worsening a critical wound
// by 2, and XP from skills as it comes (no multipliers).
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        Object.assign(g.gameMap.rules, {
            skillCheck:'100 / (1 + Math.exp(-0.07 * (value - difficulty)))', skillCheckMin:5, skillCheckMax:95,
            useXp:'Math.max(0, 10 + difficulty - value) / (success ? 4 : 8)', firstAidDifficulty:'10', firstAidBonus:'1',
            xpMultiplierUntrained:1, xpMultiplierFavored:1, xpToLevel:'1000', apPool:'3', trainedStartLevel:0
        });
        Object.assign(hc.items.get('bandage').treat, {heal:{KINETIC:[3, 3], MATERIAL:[3, 3]}, fumble:[2, 2]});
        c.skills = {};
        // (Trained in what can't be used untrained, Maynard, 12-20, from level 0, as if not)
        for (const id of ['first_aid', 'butchering', 'harvesting']) g.trainSkill(c, id);
        c.xp = 0;
        c.stats = {...c.stats, int:10, wis:10};           // (First Aid's value: 10)
        g.fixMaxHp(c, 20, 10);
        g.giveItem(c, g.makeItem('bandage', 3));
        c.ap = 300;
    });
});

// Every check succeeds (or with false, fails).
const checksGo = (page, well = true) => page.evaluate(well => {
    Object.assign(hc.app.game.gameMap.rules, {skillCheckMin:well ? 100 : 0, skillCheckMax:well ? 100 : 0});
}, well);

test('a skill check\'s chance is the skillCheck rule\'s (an S-curve of value and difficulty), kept from skillCheckMin to skillCheckMax', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            at = d => g.checkChance(c, 'first_aid', d);
        return [at(10), at(0), at(25), at(-100), at(200)];
    });
    expect(r).toEqual([50, 66, 25, 95, 5]);
});

// Every First Aid roll a success (or a miss, a critical success, a fumble: see
// SkillUses.playerTreat).
const treatGoes = (page, how = 'hit') => page.evaluate(how => {
    const sure = how === 'hit' || how === 'crit';
    Object.assign(hc.app.game.gameMap.rules, {
        skillCheckMin:sure ? 100 : 0, skillCheckMax:sure ? 100 : 0,
        critChance:how === 'crit' ? '100' : '0', fumbleChance:how === 'fumble' ? '100' : '0'
    });
}, how);

test('treating (Use): a wound of a piece of yours, or its own, with a bandage, for an action; a success heals the bandage\'s heal plus firstAidBonus, once a wound; a miss keeps the bandage', async ({page}) => {
    await treatGoes(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            // (Its wounds' Use actions, and whether they're treated)
            uses = q => q.wounds.map(w => 'treat:bandage:' + w.id),
            treated = q => q.wounds.map(w => !!w.treated);
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.fixMaxHp(a, 20, 15);
        c.ap = 300;
        // Its own cell and a's: both hurt
        out.push(g.useTargets(c).map(t => [t.x, t.y]).sort(), g.useActions(c, 1, 0).join() === uses(a).join(),
            g.useActions(c, 0, 0).join() === uses(c).join(), g.treatOf(uses(a)[0]).woundId === a.wounds[0].id);
        out.push(g.playerUse(c, 1, 0, uses(a)[0]), g.hpOf(a), g.countOf(c, 'bandage'), c.ap, treated(a));
        // Once a wound: another wound can be
        out.push(g.canTreat(c, a));
        g.damage(a, 1, null);
        out.push(g.canTreat(c, a), g.useActions(c, 1, 0).join() === uses(a)[1], treated(a));
        // A miss: nothing, the bandage kept, the wound not treated (but the action spent)
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 0;
        out.push(g.playerUse(c, 0, 0, uses(c)[0]), g.hpOf(c), g.countOf(c, 'bandage'), treated(c), c.ap);
        // With no bandages left, none
        g.removeKind(c, 'bandage', 10);
        out.push(g.canTreat(c, a), g.useActions(c, 1, 0));
        return out;
    });
    expect(r).toEqual([
        [[0, 0], [1, 0]], true, true, true,
        true, 19, 2, 200, [true],
        false,
        true, true, [true, false],
        true, 10, 2, [false], 100,
        false, []
    ]);
});

test('a bandage treats only the types of wound it says, a critical one too, and heals only the one it treats', async ({page}) => {
    await treatGoes(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.fixMaxHp(c, 20);
        g.addWound(c, 'slashing', 3);
        g.addWound(c, 'hunger', 2);
        g.addWound(c, 'bludgeoning', 5, true);
        const [cut, hunger, crit] = c.wounds;
        out.push(g.treatRange('bandage', 'fire'), g.treatRange('bandage', 'poison'), g.hpOf(c), g.maxHpOf(c), g.useActions(c, 0, 0).length);
        // The critical one: 4 of its 5 closed, still critical; the rest as they were
        g.playerTreat(c, c, 'bandage', crit.id);
        out.push(c.wounds.map(w => [w.amount, w.isCrit]), g.maxHpOf(c), g.hpOf(c));
        out.push(g.canTreat(c, c, 'bandage', hunger.id), g.playerTreat(c, c, 'bandage', hunger.id),
            g.canTreat(c, c, 'bandage', cut.id));
        // A small wound: what's more than it is lost
        g.playerTreat(c, c, 'bandage', cut.id);
        out.push(c.wounds.map(w => w.type), g.hpOf(c));
        return out;
    });
    expect(r).toEqual([
        [3, 3], null, 10, 15, 2,
        [[3, false], [2, false], [1, true]], 19, 14,
        false, false, true,
        ['hunger', 'bludgeoning'], 17
    ]);
});

test('a critical success heals the most, and makes a critical wound a wound first', async ({page}) => {
    await treatGoes(page, 'crit');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.fixMaxHp(c, 20);
        g.addWound(c, 'bludgeoning', 7, true);
        hc.items.get('bandage').treat.heal = {KINETIC:[1, 3]};
        out.push(g.hpOf(c), g.maxHpOf(c));
        g.playerTreat(c, c, 'bandage', c.wounds[0].id);
        out.push(c.wounds.map(w => [w.amount, w.isCrit, w.treated]), g.hpOf(c), g.maxHpOf(c), g.combatLog.findLast(e => e.kind === 'treat').outcome);
        return out;
    });
    // (3 and the bonus of 1: 4 of its 7 closed, the rest no longer critical)
    expect(r).toEqual([13, 13, [[3, false, true]], 17, 20, 'crit']);
});

test('a fumble uses the bandage: a wound made critical, a critical one worse (which can kill); it\'s not treated', async ({page}) => {
    await treatGoes(page, 'fumble');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.fixMaxHp(c, 20);
        g.addWound(c, 'slashing', 4);
        out.push(g.playerTreat(c, c, 'bandage', c.wounds[0].id), c.wounds.map(w => [w.amount, w.isCrit, !!w.treated]),
            g.hpOf(c), g.maxHpOf(c), g.countOf(c, 'bandage'));
        // Again: critical, it's worse by the fumble's 2
        g.playerTreat(c, c, 'bandage', c.wounds[0].id);
        out.push(c.wounds.map(w => [w.amount, w.isCrit]), g.hpOf(c), g.maxHpOf(c), g.combatLog.findLast(e => e.kind === 'treat').worse);
        // A piece of yours with 1 HP left, a critical wound: killed
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.fixMaxHp(a, 10);
        g.addWound(a, 'bludgeoning', 9, true);
        c.ap = 300;
        g.playerTreat(c, a, 'bandage', a.wounds[0].id);
        out.push(g.pieces.has(a.id));
        return out;
    });
    expect(r).toEqual([
        true, [[4, true, false]], 16, 16, 2,
        [[6, true]], 14, 14, 2,
        false
    ]);
});

test('First Aid\'s difficulty is of the wound (firstAidDifficulty); only a success earns XP', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules, out = [],
            treat = () => {
                g.damage(c, 1, null);
                c.ap = 300;
                const was = c.skills.first_aid?.xp ?? 0;
                g.playerTreat(c, c, 'bandage', c.wounds.at(-1).id);
                return (c.skills.first_aid?.xp ?? 0) - was;
            };
        rules.firstAidDifficulty = '5 + amount + 10 * crit';
        out.push(g.treatDifficulty({amount:3, isCrit:false}), g.treatDifficulty({amount:4, isCrit:true}));
        rules.firstAidDifficulty = '10';
        rules.skillCheckMin = rules.skillCheckMax = 100;
        out.push(treat());                           // difficulty 10, value 10: 10 / 4
        rules.skillCheckMin = rules.skillCheckMax = 0;
        out.push(treat());                           // a miss: nothing
        rules.skillCheckMin = rules.skillCheckMax = 100;
        g.trainSkill(c, 'first_aid');
        c.skills.first_aid.xp = 1e6;                 // (far above it)
        out.push(treat());
        return out;
    });
    expect(r).toEqual([8, 19, 250, 0, 0]);
});

test('Use on your own piece treats it; the menu names the bandage and the wound; the log says how it went', async ({page}) => {
    await treatGoes(page);
    const at = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.selectedId = c.id;
        return {x:c.x, y:c.y};
    });
    await page.keyboard.press('u');
    const [x, y] = await cellOnPage(page, at.x, at.y);
    await page.mouse.click(x, y);
    await expect(page.getByText(/Tess treats their crush with a bandage for 4 HP \(\d+ vs 100%\)\./)).toBeVisible();
    expect(await page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        return [hc.app.game.hpOf(c), c.wounds.map(w => [w.amount, w.treated])];
    })).toEqual([14, [[6, true]]]);
    expect(T('btn-treat', 'Bandage', T('wound', 'cut', 4.5))).toBe('Bandage: cut, 4.5 HP');
    expect(T('wound-treated', T('wound-crit', 'cut', 4.5))).toBe('critical cut, 4.5 HP (treated)');
});


// ---- Lockpicking ----
const LOCKED_DOOR = {state:{open:false, barred:false, locked:true}, lockDifficulty:12, facing:0};

test('a fixture kind\'s lock makes that many of them locked, its difficulty rolled; a locked one won\'t open, and enemies break through it', async ({page}) => {
    await putFixture(page, 1, 0, 'wooden_door', LOCKED_DOOR);
    await putFixture(page, 0, 1, 'chest', {state:{open:false, locked:true}, lockDifficulty:12});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), F = hc.fixtures, out = [],
            door = g.gameMap.fixtures.get(g.key(1, 0)),
            chest = g.gameMap.fixtures.get(g.key(0, 1)),
            kind = F.get('chest'),
            made = chance => {
                F.byId.set('chest', {...kind, lock:{chance, difficulty:{min:12, max:20}}});
                const f = g.makeFixture(5, 5, 'chest', () => 0.5, 'feature');
                return [f.state.locked, f.lockDifficulty ?? null];
            };
        out.push(made(100), made(50), made(0));
        F.byId.set('chest', kind);
        // A step into either does nothing
        out.push(g.playerAct(c, 1, 0), door.state.open, g.containerStep(c, 0, 1), chest.state.open, c.ap);
        // Enemies can't open it: it's in their way, to break
        out.push(g.stepOpens(1, 0), !!g.barrierAt(1, 0));
        door.state.locked = false;
        out.push(g.stepOpens(1, 0), !!g.barrierAt(1, 0));
        return out;
    });
    expect(r).toEqual([
        [true, 16], [false, null], [false, null],
        false, false, false, false, 300,
        false, true,
        true, false
    ]);
});

test('Pick Lock (Use): trained in Lockpicking, with a lock pick, next to a locked one, for an action; a success unlocks it, and the pick may break', async ({page}) => {
    await putFixture(page, 1, 0, 'wooden_door', LOCKED_DOOR);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules, out = [],
            door = g.gameMap.fixtures.get(g.key(1, 0)),
            can = () => g.useActions(c, 1, 0).includes('pick-lock'),
            xp = () => c.skills.lockpicking?.xp ?? 0;
        g.giveItem(c, g.makeItem('lock_pick', 2));
        out.push(can());                             // (untrained)
        g.trainSkill(c, 'lockpicking');
        g.removeKind(c, 'lock_pick', 2);
        out.push(can());                             // (no pick)
        g.giveItem(c, g.makeItem('lock_pick', 2));
        out.push(can());
        // A failure: still locked, no XP (it can be tried again); this pick holds
        rules.lockPickBreak = '0';
        rules.skillCheckMin = rules.skillCheckMax = 0;
        out.push(g.playerUse(c, 1, 0, 'pick-lock'), door.state.locked, xp(), c.ap, g.countOf(c, 'lock_pick'));
        // A success: unlocked, with XP; this one breaks
        rules.lockPickBreak = '100';
        rules.skillCheckMin = rules.skillCheckMax = 100;
        out.push(g.playerUse(c, 1, 0, 'pick-lock'), door.state.locked, xp() > 0, c.ap, g.countOf(c, 'lock_pick'));
        out.push(can(), g.playerAct(c, 1, 0), door.state.open);
        // How likely a pick is to break: the lockPickBreak rule's, of Lockpicking's level
        rules.lockPickBreak = 'Math.max(5, 30 - skill)';
        const level = g.skillLevel(c, 'lockpicking');
        out.push(g.lockPickBreak(c) === Math.max(5, 30 - level));
        rules.lockPickBreak = '150';
        out.push(g.lockPickBreak(c));
        return out;
    });
    expect(r).toEqual([
        false, false, true,
        true, true, 0, 200, 2,
        true, false, true, 100, 1,
        false, true, true,
        true, 100
    ]);
});

// ---- Butchering ----
// (Goblins butcher, at difficulty 10, into 2 raw meat; a corpse of one on the ground at
// (x, y), holding a dagger; returns it)
const butcherable = page => page.evaluate(() => {
    const S = hc.species;
    S.byId.set('goblin', {...S.get('goblin'), butchered:{difficulty:10, items:[{kind:'raw_meat', count:[2, 2], contents:[]}]}});
    S.byId.set('human', {...S.get('human'), butchered:null});
});
const corpseAt = (page, x, y, species = 'goblin') => page.evaluate(([x, y, species]) => {
    const g = hc.app.game, it = g.makeItem('corpse');
    it.remainsOf = {species};
    it.name = g.remainsName(it);
    g.addItem(it, g.makeItem('dagger'), true);
    g.addItem(g.groundAt(x, y, true), it, true);
    return it.id;
}, [x, y, species]);

test('Butcher (Use): a corpse on its cell or next to it, of a species with a butchered table, for an action; a success gives what the table rolls to', async ({page}) => {
    await butcherable(page);
    const ids = [await corpseAt(page, 1, 0), await corpseAt(page, 0, 0), await corpseAt(page, -1, 0, 'human'),
        await corpseAt(page, 2, 0)];
    const r = await page.evaluate(ids => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules, out = [],
            [near, under] = ids.map(id => g.groundAt(1, 0)?.inventory.items.find(it => it.id === id) ??
                g.groundAt(0, 0)?.inventory.items.find(it => it.id === id)),
            xp = () => c.skills.butchering?.xp ?? 0;
        // Not a human's (no table), nor one two cells off (it's hurt: it could bandage itself)
        out.push(g.useActions(c, 1, 0), g.useActions(c, 0, 0), g.useActions(c, -1, 0), g.useActions(c, 2, 0));
        rules.skillCheckMin = rules.skillCheckMax = 100;
        out.push(g.playerUse(c, 1, 0, 'butcher:' + ids[0]), g.countOf(c, 'raw_meat'), xp() > 0, c.ap,
            near.butchered, g.itemName(near), near.inventory.items.map(it => it.kind), c.wounds[0].id);
        // Once per corpse; a failure gives nothing, but earns XP, and it's butchered all the same
        out.push(g.useActions(c, 1, 0));
        rules.skillCheckMin = rules.skillCheckMax = 0;
        const was = xp();
        out.push(g.playerUse(c, 0, 0, 'butcher:' + ids[1]), g.countOf(c, 'raw_meat'), xp() > was, under.butchered,
            g.useActions(c, 0, 0));
        return out;
    }, ids);
    expect(r).toEqual([
        ['butcher:' + ids[0]], ['treat:bandage:' + r[11], 'butcher:' + ids[1]], [], [],
        true, 2, true, 200, true, 'butchered goblin corpse', ['dagger'], r[11],
        [],
        true, 2, true, true, ['treat:bandage:' + r[11]]
    ]);
});

// ---- Harvesting ----
// (A mushroom patch at (x, y): difficulty 10, 3 cave mushrooms, back in 100 turns)
const patchAt = async (page, x, y) => {
    await page.evaluate(() => {
        const F = hc.fixtures;
        F.byId.set('mushroom_patch', {...F.get('mushroom_patch'),
            harvest:{difficulty:10, items:[{kind:'cave_mushroom', count:[3, 3], contents:[]}], regrow:{min:100, max:100}}});
    });
    return putFixture(page, x, y, 'mushroom_patch');
};

test('Harvest: to no avail, it grows back in its regrowOnFail turns, if it has them, else in its regrow (Maynard, 12-31)', async ({page}) => {
    await patchAt(page, 1, 0);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {rules} = g.gameMap, F = hc.fixtures, kind = F.get('mushroom_patch'),
            patch = g.gameMap.fixtures.get(g.key(1, 0)),
            harvest = (chance, regrowOnFail) => {
                rules.skillCheckMin = rules.skillCheckMax = chance;
                F.byId.set('mushroom_patch', {...kind, harvest:{...kind.harvest, regrowOnFail}});
                patch.state.grown = true;
                c.ap = 100;
                const {turn} = g; // (it may end with it)
                g.playerHarvest(c, patch);
                return patch.regrowAt - turn;
            };
        return [harvest(100, {min:20, max:20}), harvest(0, {min:20, max:20}), harvest(0, null)];
    })).toEqual([100, 20, 100]);
    // (As the data has it)
    const {fixtures} = readData('environs.json5', {real:true});
    expect(fixtures.wormwood_patch.harvest.regrowOnFail).toEqual([50, 100]);
});

test('Harvest (Use): a grown patch on its cell or next to it, for an action; a success gives its yield; it grows back, but earns XP only once', async ({page}) => {
    await patchAt(page, 1, 0);
    await patchAt(page, 0, 0);
    await patchAt(page, 2, 0);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules, out = [],
            patch = g.gameMap.fixtures.get(g.key(1, 0)),
            xp = () => c.skills.harvesting?.xp ?? 0;
        out.push(g.useActions(c, 1, 0), g.useActions(c, 0, 0).join() === 'treat:bandage:' + c.wounds[0].id + ',harvest',
            g.useActions(c, 2, 0));
        rules.skillCheckMin = rules.skillCheckMax = 100;
        out.push(g.playerUse(c, 1, 0, 'harvest'), g.countOf(c, 'cave_mushroom'), xp() > 0, c.ap,
            patch.state.grown, patch.regrowAt - g.turn, g.useActions(c, 1, 0));
        // Back after its regrow turns
        g.turn += 99;
        g.tickSchedule();
        out.push(patch.state.grown);
        g.turn += 1;
        g.tickSchedule();
        out.push(patch.state.grown, patch.regrowAt);
        // Again: the yield, but no XP
        let was = xp();
        out.push(g.playerUse(c, 1, 0, 'harvest'), g.countOf(c, 'cave_mushroom'), xp() - was);
        // A failure: picked, for nothing (its first time earns XP all the same)
        rules.skillCheckMin = rules.skillCheckMax = 0;
        was = xp();
        out.push(g.playerUse(c, 0, 0, 'harvest'), g.countOf(c, 'cave_mushroom'), xp() > was,
            g.gameMap.fixtures.get(g.key(0, 0)).state.grown);
        return out;
    });
    expect(r).toEqual([
        ['harvest'], true, [],
        true, 3, true, 200, false, 100, [],
        false,
        true, undefined,
        true, 6, 0,
        true, 6, true, false
    ]);
});

// ---- Trained only (Maynard, 12-20) ----
test('the data: the crafts, Harvesting, Butchering, Camping, Cooking and First Aid can\'t be used untrained (Maynard, 12-20); First Aid isn\'t every adventurer\'s, an Acolyte\'s and a Scholar\'s, with their bandages; training a skill costs 4', () => {
    const {skills} = readData('skills.json5', {real:true}), {backgrounds} = readData('entities.json5', {real:true}),
        {rules} = readData('rules.json5', {real:true});
    expect(Object.keys(skills).filter(id => !skills[id].useUntrained && !skills[id].innate && !skills[id].npcOnly).sort()).toEqual([
        'armorsmithing', 'butchering', 'camping', 'cooking', 'first_aid', 'fletching', 'harvesting', 'leatherworking', 'lockpicking', 'tinkering',
        'weaponsmithing'
    ]);
    const kinds = id => (backgrounds[id].items ?? []).map(e => typeof e === 'string' ? e : e.kind);
    expect(backgrounds.adventurer.trained ?? []).not.toContain('first_aid');
    expect(Object.keys(backgrounds).filter(id => [...backgrounds[id].trained ?? [], ...backgrounds[id].favored ?? []].includes('first_aid')))
        .toEqual(['acolyte', 'scholar']);
    expect(Object.keys(backgrounds).filter(id => kinds(id).includes('bandage'))).toEqual(['acolyte', 'scholar']);
    expect(rules.skillTrainCost).toBe(4);
});

test('without First Aid, a bandage heals untrainedBandaging % of what it would, rounded up, with no roll, bonus or XP, once a wound; a critical wound too, still critical; at 0 it can\'t be used (Maynard, 12-28)', async ({page}) => {
    expect(readData('rules.json5', {real:true}).rules.untrainedBandaging).toBe(33);
    await treatGoes(page, 'fumble'); // (which it can't)
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {rules} = g.gameMap, out = {}, [w] = c.wounds;
        hc.items.get('bandage').treat.heal = {KINETIC:[1, 6]};
        c.skills = {};
        out.none = [g.canBind(c), g.useActions(c, 0, 0).length];
        rules.untrainedBandaging = 33;
        out.range = g.treatHeal(c, 'bandage', w.type);
        out.offered = g.useActions(c, 0, 0);
        // (Each roll a bandage can make)
        out.heals = [1, 2, 3, 4, 5, 6].map(n => g.bound(n, 0.33));
        g.setCritical(c, w, true);
        g.rollRange = () => 6;
        const hp = g.hpOf(c), done = g.playerTreat(c, c, 'bandage', w.id);
        delete g.rollRange;
        out.did = [done, g.hpOf(c) - hp, w.isCrit, w.treated, g.countOf(c, 'bandage'), c.xp, c.skills.first_aid?.xp ?? 0, g.combatLog.at(-1).outcome, g.canTreat(c, c)];
        g.trainSkill(c, 'first_aid');
        out.trained = [g.bindShare(c), g.treatHeal(c, 'bandage', w.type)];
        return out;
    });
    expect(r).toEqual({
        none:[false, 0], range:[1, 2], offered:[expect.stringMatching(/^treat:bandage:/)], heals:[1, 1, 1, 2, 2, 2],
        did:[true, 2, true, true, 2, 0, 0, 'bound', false], trained:[null, [2, 7]]
    });
});

test('untrained, what can\'t be used untrained isn\'t offered (Maynard, 12-20): no Treat (with untrainedBandaging 0), Butcher, Harvest or Repair; trained, it is', async ({page}) => {
    await butcherable(page);
    const corpse = await corpseAt(page, 1, 0);
    await patchAt(page, 0, 1);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), sword = g.makeItem('long_sword');
        g.setDurability(sword, 40);
        g.addItem(c, sword);
        g.addItem(c, g.makeItem('weaponsmith_kit'));
        c.skills = {};
        return {sword:sword.id};
    });
    const offered = () => page.evaluate(id => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.useActions(c, 0, 0), g.useActions(c, 1, 0), g.useActions(c, 0, 1), g.treatKinds(c), g.repairProblem(c, id)];
    }, ids.sword);
    expect(await offered()).toEqual([[], [], [], [], 'untrained']);
    // (In the Inventory too: no Treat… on the bandages, no Repair on the sword)
    await page.keyboard.press('i');
    const bandages = await page.evaluate(() => hc.app.game.getPlayerCore().inventory.items.find(i => i.kind === 'bandage').id);
    await pick(page, bandages);
    await expect(page.locator(`.hc-rag-card[data-card="${bandages}"] [data-verb="treat"]`)).toHaveCount(0);
    await pick(page, ids.sword);
    await expect(invBtn(page, ids.sword, 'repair')).toHaveCount(0);
    await page.keyboard.press('i');
    // Trained in them, all of it
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const id of ['first_aid', 'butchering', 'harvesting', 'weaponsmithing']) g.trainSkill(c, id);
    });
    const r = await offered();
    expect(r[0][0]).toMatch(/^treat:bandage:/);
    expect([r[1], r[2], r[3], r[4]]).toEqual([['butcher:' + corpse], ['harvest'], ['bandage'], '']);
    await page.keyboard.press('i');
    await pick(page, ids.sword);
    await expect(invBtn(page, ids.sword, 'repair')).toHaveCount(1);
});

test('locks, harvests and butchering are saved', async ({page}) => {
    await putFixture(page, 1, 0, 'wooden_door', LOCKED_DOOR);
    await patchAt(page, 0, 1);
    await butcherable(page);
    await corpseAt(page, -1, 0);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules;
        rules.skillCheckMin = rules.skillCheckMax = 100;
        g.playerHarvest(c, g.gameMap.fixtures.get(g.key(0, 1)));
        c.ap = 300;
        g.playerButcher(c, -1, 0, g.groundAt(-1, 0).inventory.items[0].id);
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        const door = g.gameMap.fixtures.get(g.key(1, 0)),
            patch = g.gameMap.fixtures.get(g.key(0, 1));
        return [door.state.locked, door.lockDifficulty, patch.state.grown, patch.regrowAt - g.turn, patch.harvested,
            g.groundAt(-1, 0).inventory.items[0].butchered];
    });
    expect(r).toEqual([true, 12, false, 100, true, true]);
});

test('Use on its own cell offers to harvest or butcher what\'s there; the log says how it went', async ({page}) => {
    await patchAt(page, 0, 0);
    await butcherable(page);
    await corpseAt(page, 0, 0);
    await checksGo(page);
    const at = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.selectedId = c.id;
        return {x:c.x, y:c.y};
    });
    await page.keyboard.press('u');
    await page.mouse.click(...await cellOnPage(page, at.x, at.y));
    await expect(menuItem(page, T('btn-harvest'))).toBeVisible();
    await menuItem(page, T('btn-butcher', 'goblin corpse')).click();
    await expect(page.getByText(/Tess butchers goblin corpse for 2 raw meat \(\d+ vs 100%\)\./)).toBeVisible();
    // (It's hurt: Bandage, too)
    await page.keyboard.press('u');
    await page.mouse.click(...await cellOnPage(page, at.x, at.y));
    await expect(menuItem(page, T('btn-treat', 'Bandage', T('wound', 'crush', 10)))).toBeVisible();
    await expect(menuItem(page, T('btn-butcher', 'goblin corpse'))).toHaveCount(0);
    await menuItem(page, T('btn-harvest')).click();
    await expect(page.getByText(/Tess harvests the Mushroom patch for 3 cave mushrooms \(\d+ vs 100%\)\./)).toBeVisible();
    expect(T('btn-pick-lock')).toBe('Pick Lock');
});
