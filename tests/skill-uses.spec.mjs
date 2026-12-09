import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, putFixture, menuItem, T} from './helpers.mjs';

// Using skills outside a fight (see js/hc/model/SkillUses.js), on a cleared board (see
// clearBoard): your core alone, with no skills, its max HP 20 and HP 10 (an injury of
// 10: see Vitals.js, Wounds), three bandages,
// First Aid healing 4 (2 on a failure), and XP from skills as it comes (no multipliers).
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        Object.assign(g.gameMap.rules, {
            skillCheck:'100 / (1 + Math.exp(-0.07 * (value - difficulty)))', skillCheckMin:5, skillCheckMax:95,
            useXp:'Math.max(0, 10 + difficulty - value) / (success ? 4 : 8)', firstAidDifficulty:10, firstAidHeal:'4',
            xpMultiplierUntrained:1, xpMultiplierFavored:1, xpToLevel:'1000', apPool:'3'
        });
        c.skills = {};
        c.xp = 0;
        c.stats = {...c.stats, int:10, wis:10};           // (First Aid's value: 10, untrained)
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

test('bandaging (Use): a wound of a hurt piece of yours, or itself, with a bandage, for an action; it heals firstAidHeal, half on a failure', async ({page}) => {
    await checksGo(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            // (Its wounds' Use actions, and whether they're bandaged)
            uses = q => q.wounds.map(w => 'bandage:' + w.id),
            bandaged = q => q.wounds.map(w => !!w.bandaged);
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.fixMaxHp(a, 20, 15);
        c.ap = 300;
        // Its own cell and a's: both hurt
        out.push(g.useTargets(c).map(t => [t.x, t.y]).sort(), g.useActions(c, 1, 0).join() === uses(a).join(),
            g.useActions(c, 0, 0).join() === uses(c).join());
        out.push(g.playerUse(c, 1, 0, uses(a)[0]), g.hpOf(a), g.countOf(c, 'bandage'), c.ap, bandaged(a));
        // Once a wound: another wound can be
        out.push(g.canBandage(c, a));
        g.damage(a, 1, null);
        out.push(g.canBandage(c, a), g.useActions(c, 1, 0).join() === uses(a)[1], bandaged(a));
        // A failure heals half
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 0;
        out.push(g.playerUse(c, 0, 0, uses(c)[0]), g.hpOf(c));
        // With no bandages left, none
        g.removeKind(c, 'bandage', 10);
        out.push(g.canBandage(c, a), g.useActions(c, 1, 0));
        return out;
    });
    expect(r).toEqual([
        [[0, 0], [1, 0]], true, true,
        true, 19, 2, 200, [true],
        false,
        true, true, [true, false],
        true, 12,
        false, []
    ]);
});

test('a bandage heals only the wound it treats, a critical one too, and won\'t treat hunger; the menu has one for each', async ({page}) => {
    await checksGo(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.fixMaxHp(c, 20);
        g.addWound(c, 'cut', 3);
        g.addWound(c, 'hunger', 2);
        g.addWound(c, 'injury', 5, true);
        const [cut, hunger, crit] = c.wounds;
        out.push(g.hpOf(c), g.maxHpShown(c), g.useActions(c, 0, 0).length);
        // The critical one: 4 of its 5 closed, the rest left as they were
        g.playerBandage(c, c, crit.id);
        out.push(c.wounds.map(w => w.amount), g.maxHpShown(c), g.hpOf(c));
        out.push(g.canBandage(c, c, hunger.id), g.playerBandage(c, c, hunger.id), g.canBandage(c, c, cut.id));
        return out;
    });
    expect(r).toEqual([
        10, 15, 2,
        [3, 2, 1], 19, 14,
        false, false, true
    ]);
});

test('a check earns its skill useXp: more on success, nothing for a task well below it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            bandage = () => {
                g.damage(c, 1, null);
                c.ap = 300;
                const was = c.skills.first_aid?.xp ?? 0;
                g.playerBandage(c, c, c.wounds.at(-1).id);
                return c.skills.first_aid.xp - was;
            };
        const rules = g.gameMap.rules;
        rules.skillCheckMin = rules.skillCheckMax = 100;
        out.push(bandage());                         // difficulty 10, value 10: 10 / 4
        rules.skillCheckMin = rules.skillCheckMax = 0;
        out.push(bandage());                         // 10 / 8
        rules.firstAidDifficulty = 0;
        g.trainSkill(c, 'first_aid');
        c.skills.first_aid.xp = 1e6;                 // (far above it)
        out.push(bandage());
        return out;
    });
    expect(r).toEqual([250, 125, 0]);
});

test('Use on your own piece bandages it; the log says how it went', async ({page}) => {
    await checksGo(page);
    const at = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.selectedId = c.id;
        return {x:c.x, y:c.y};
    });
    await page.keyboard.press('u');
    const [x, y] = await cellOnPage(page, at.x, at.y);
    await page.mouse.click(x, y);
    await expect(page.getByText(/Tess bandages up for 4 HP \(\d+ vs 100%\)\./)).toBeVisible();
    expect(await page.evaluate(() => {
        const c = hc.app.game.getPlayerCore();
        return [hc.app.game.hpOf(c), c.wounds.map(w => [w.amount, w.bandaged])];
    })).toEqual([14, [[6, true]]]);
    expect(T('btn-bandage', T('wound', 'cut', 4.5))).toBe('Bandage cut, 4.5 HP');
    expect(T('wound-bandaged', T('wound-crit', 'cut', 4.5))).toBe('critical cut, 4.5 HP (bandaged)');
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
        ['butcher:' + ids[0]], ['bandage:' + r[11], 'butcher:' + ids[1]], [], [],
        true, 2, true, 200, true, 'butchered goblin corpse', ['dagger'], r[11],
        [],
        true, 2, true, true, ['bandage:' + r[11]]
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

test('Harvest (Use): a grown patch on its cell or next to it, for an action; a success gives its yield; it grows back, but earns XP only once', async ({page}) => {
    await patchAt(page, 1, 0);
    await patchAt(page, 0, 0);
    await patchAt(page, 2, 0);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules, out = [],
            patch = g.gameMap.fixtures.get(g.key(1, 0)),
            xp = () => c.skills.harvesting?.xp ?? 0;
        out.push(g.useActions(c, 1, 0), g.useActions(c, 0, 0).join() === 'bandage:' + c.wounds[0].id + ',harvest',
            g.useActions(c, 2, 0));
        rules.skillCheckMin = rules.skillCheckMax = 100;
        out.push(g.playerUse(c, 1, 0, 'harvest'), g.countOf(c, 'cave_mushroom'), xp() > 0, c.ap,
            patch.state.grown, patch.regrowAt - g.turn, g.useActions(c, 1, 0));
        // Back after its regrow turns
        g.turn += 99;
        g.tickFixtures();
        out.push(patch.state.grown);
        g.turn += 1;
        g.tickFixtures();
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
    await expect(menuItem(page, T('btn-bandage', T('wound', 'injury', 10)))).toBeVisible();
    await expect(menuItem(page, T('btn-butcher', 'goblin corpse'))).toHaveCount(0);
    await menuItem(page, T('btn-harvest')).click();
    await expect(page.getByText(/Tess harvests the Mushroom patch for 3 cave mushrooms \(\d+ vs 100%\)\./)).toBeVisible();
    expect(T('btn-pick-lock')).toBe('Pick Lock');
});
