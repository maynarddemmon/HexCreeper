import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, menuItem, openMenu, T} from './helpers.mjs';

/*  Slipping, and lying prone (Maynard, 12-12): a step onto a thin film of liquid, or ice,
    may slip, leaving the piece prone; prone, it's a third as tall, attacks at a penalty
    (but with a crossbow), is easier to hit in melee and harder at range, can't jump, and
    crawling gets back half its action points; it stands up for an action. See
    js/hc/model/Prone.js. */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('the data: each fluid\'s slip, ice\'s dry and wet, the rules, the prone effect, the crossbow', () => {
    const {items} = readData('items.json5', {real:true}),
        {rules, effects} = readData('rules.json5', {real:true}),
        slip = ids => ids.map(id => items[id].slip);
    expect(slip(['oil', 'fat', 'slime'])).toEqual([30, 30, 30]);
    expect(slip(['blood', 'ichor', 'quicksilver'])).toEqual([15, 15, 15]);
    expect(slip(['water', 'holy_water', 'alcohol', 'grape', 'malt', 'milk', 'vinegar_powder', 'acid_powder'])).toEqual(Array(8).fill(6));
    expect(slip(['honey', 'lava', 'sap', 'tar'])).toEqual([3, 0, 0, 0]);
    expect([items.ice.slip, items.ice.wetSlip, items.ice.slipDepth]).toEqual([30, 45, 20]);
    expect([rules.slipMinDepth, rules.slipMaxDepth, rules.slipChance, rules.proneHeight, rules.crawlAPRecovery,
        rules.standUpCost, rules.layDownCost, rules.proneAttackPenalty, rules.proneMeleeDefense, rules.proneRangedDefense]).toEqual([
        0.5, 20, 'slip * Math.max(0, 1 - agl / 40)', 0.33, 0.5, '1', '0.5', 'Math.min(-1, -Math.ceil(Math.abs(skill * 0.35)))', -10, 10
    ]);
    expect([effects.prone.lasts, effects.prone.icon]).toEqual([true, 'prone']);
    expect([items.crossbow.subcategory, items.crossbow.equip.attacks.ranged, items.bolt.ammo.type])
        .toEqual(['crossbow', {increment:5, ammo:['bolt'], prone:true}, 'bolt']);
});

test('a cell is slick by its film\'s fluids, by their shares, from 0.5 to 20 mm deep; by its ice, more so wet; frost isn\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {},
            at = mix => {
                g.gameMap.terrain.set(g.key(2, 0), g.makeTerrain(2, 0, {mix}));
                return Math.round(g.slipAt(2, 0) * 100) / 100;
            };
        // (A cell is a square meter: a liter is a millimeter deep)
        Object.assign(out, {
            blood:at({blood:1000}), oilWater:at({oil:500, water:500}), honey:at({honey:1000}), lava:at({lava:1000}),
            thin:at({blood:300}), deep:at({water:30000}), justDeep:at({water:20000}),
            ice:at({ice:30000}), wetIce:at({ice:30000, water:1000}), deepOnIce:at({ice:30000, water:30000}),
            frost:at({ice:2000}), wetFrost:at({ice:2000, water:1000})
        });
        // A piece's chance: the slipChance rule's, of the slip and its stats (agility helps)
        const c = g.getPlayerCore();
        g.gameMap.rules.slipChance = 'slip * Math.max(0, 1 - agl / 40)';
        at({blood:1000});
        out.chance = [g.slipChanceAt(c, 2, 0), Math.round(15 * Math.max(0, 1 - g.statVars(c).agl / 40))];
        return out;
    });
    expect(r).toEqual({
        blood:15, oilWater:18, honey:3, lava:0, thin:0, deep:0, justDeep:6,
        ice:30, wetIce:45, deepOnIce:0, frost:0, wetFrost:6,
        chance:[r.chance[1], r.chance[1]]
    });
});

test('a step onto a slick cell may slip: prone, said and logged; prone, it crawls, for half its recovery, and can\'t jump or slip', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules, out = {};
        Object.assign(rules, {apPool:'10', apRecovery:'2', slipChance:'slip >= 15 ? 100 : 0'});
        c.ap = g.apMax(c);
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{blood:1000}}));
        g.gameMap.terrain.set(g.key(2, 0), g.makeTerrain(2, 0, {mix:{water:1000}}));
        // Onto the water (6: never, here), then the blood (always)
        g.playerAct(c, 1, 1);
        out.water = g.isProne(c);
        g.playerAct(c, 1, 0);
        out.blood = [g.isProne(c), c.x, c.y, g.combatLog.filter(e => e.kind === 'slip').map(e => hc.logText.logLine(e))];
        // Prone: no jumps; it crawls on (as it would step), and doesn't slip again
        out.jumps = g.jumpCells(g.boardView(), c.id).length;
        const ap = c.ap;
        g.playerAct(c, 2, 0);
        out.crawl = [c.x, c.y, g.isProne(c), (ap - c.ap) / hc.AP_UNIT, !!c.crawled];
        // The turn's end: half its recovery back; the next, all of it (it didn't crawl)
        c.ap = 0;
        g.playerWait();
        out.recovered = [c.ap / hc.AP_UNIT, !!c.crawled];
        c.ap = 0;
        g.playerWait();
        out.after = c.ap / hc.AP_UNIT;
        // (It lasts: no countdown)
        out.still = [g.isProne(c), g.effectOn(c, 'prone').countdown];
        return out;
    });
    expect(r.blood[3]).toHaveLength(1);
    expect(r.blood[3][0]).toMatch(/^1\.\d{3} · Tess slips on the bloodstain and falls \(\d+ vs 100%\)\.$/);
    expect(r).toEqual({
        water:false, blood:[true, 1, 0, r.blood[3]], jumps:0,
        crawl:[2, 0, true, 1, true], recovered:[1, false], after:2, still:[true, 1]
    });
});

test('lay down and stand up (Shift+L): for half an action, and an action; prone, a third as tall; not standing under a low ceiling, nor lying where it would swim', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        const tall = g.heightOf(c);
        out.lay = [g.proneProblem(c), g.playerToggleProne(c), g.isProne(c), (g.apMax(c) - c.ap) / hc.AP_UNIT,
            Math.round(g.heightOf(c) / tall * 100) / 100, g.standingHeightOf(c) === tall];
        // (A low ceiling: no room to stand)
        const head = g.headroomAt;
        g.headroomAt = () => 1;
        out.low = [g.proneProblem(c), g.playerToggleProne(c), g.isProne(c)];
        g.headroomAt = head;
        const ap = c.ap;
        out.stand = [g.playerToggleProne(c), g.isProne(c), (ap - c.ap) / hc.AP_UNIT, g.heightOf(c) === tall];
        // (Water 60 cm deep: a human wades in it standing, but would swim lying down)
        g.gameMap.terrain.set(g.key(c.x, c.y), g.makeTerrain(c.x, c.y, {mix:{water:600000}}));
        out.deep = [g.proneProblem(c), g.playerToggleProne(c), g.isProne(c)];
        return out;
    });
    expect(r).toEqual({
        lay:['', true, true, 0.5, 0.33, true], low:['room', false, true], stand:[true, false, 1, true], deep:['deep', false, false]
    });
    // The menu's item, by its key: Lay down, then Stand up
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.terrain.delete(g.key(0, 0));
        g.getPlayerCore().ap = g.apMax(g.getPlayerCore());
    });
    await openMenu(page);
    await expect(menuItem(page, T('btn-lay-down'))).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+L');
    expect(await page.evaluate(() => hc.app.game.isProne(hc.app.game.getPlayerCore()))).toBe(true);
    await openMenu(page);
    await expect(menuItem(page, T('btn-stand-up'))).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('Shift+L');
    expect(await page.evaluate(() => hc.app.game.isProne(hc.app.game.getPlayerCore()))).toBe(false);
    // (z is still a step, down and to the left)
    const at = () => page.evaluate(() => [hc.app.game.getPlayerCore().x, hc.app.game.getPlayerCore().y]);
    const before = await at();
    await page.keyboard.press('z');
    await expect.poll(at).not.toEqual(before);
    expect(await page.evaluate(() => hc.app.game.isProne(hc.app.game.getPlayerCore()))).toBe(false);
});

test('prone in a fight: its attacks lose proneAttackPenalty\'s (with reach crowding\'s), but a crossbow\'s; it\'s easier to hit in melee, harder at range', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules, out = {};
        Object.assign(rules, {hitChance:'50 + accuracy - defense', hitMin:0, hitMax:100, proneAttackPenalty:'-7',
            reachCrowdingPenalty:'-2', proneMeleeDefense:-10, proneRangedDefense:10});
        const near = g.addPiece('core', 'enemy', 1, 0), far = g.addPiece('core', 'enemy', 4, 0),
            // (What lying prone does to the chance: who's prone, and who attacks whom, how)
            change = (who, a, d, attack) => {
                const standing = g.hitChance(a, d, attack ? {attack} : null);
                g.goProne(who);
                const prone = g.hitChance(a, d, attack ? {attack} : null);
                g.standUp(who);
                return prone - standing;
            },
            wield = (kind, ammo) => {
                for (const it of c.inventory.items) it.equipped = false;
                const it = g.makeItem(kind);
                g.addItem(c, it);
                if (ammo) g.addItem(c, g.makeItem(ammo, 10));
                it.equipped = true;
            };
        out.melee = change(c, c, near);
        wield('short_bow', 'arrow');
        out.bow = change(c, c, far, g.attackOption(c, far));
        wield('crossbow', 'bolt');
        const bolt = g.attackOption(c, far);
        out.crossbow = [bolt.kind, change(c, c, far, bolt)];
        // Prone, it's easier to hit in melee, and harder with a shot
        out.defense = [change(c, near, c), change(far, c, far, bolt)];
        // (A spear, crowded by a wall next to it: both penalties)
        wield('spear');
        g.gameMap.terrain.set(g.key(0, 1), g.makeWall(0, 1, 'cave_rock'));
        out.crowded = [change(c, c, near), g.reachCrowdingAdj(c, c.x, c.y, null, 0)];
        return out;
    });
    expect(r).toEqual({melee:-7, bow:-7, crossbow:['ranged', 0], defense:[10, -10], crowded:[-7, -2]});
});

test('an enemy lying prone stands up as its turn starts, if it has the points; prone is saved', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {},
            e = g.addPiece('core', 'enemy', 3, 3), f = g.addPiece('core', 'enemy', -3, 3);
        g.goProne(e);
        g.goProne(f);
        e.ap = g.apMax(e);
        f.ap = 0;
        const data = JSON.parse(JSON.stringify(g.exportToObj())), copy = new hc.Game();
        copy.importFromObj(data);
        out.saved = [copy.isProne(copy.pieces.get(e.id)), copy.isProne(copy.pieces.get(f.id))];
        g.standEnemiesUp();
        out.up = [g.isProne(e), g.isProne(f)];
        return out;
    });
    expect(r).toEqual({saved:[true, true], up:[false, true]});
});

test('what\'s equipped can add to its wearer\'s stats (Maynard, 12-30): the moonstone shard, in the doll\'s floating slot, 1 to will, wisdom and charisma', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), shard = g.makeItem('moonstone_shard'),
            now = () => ['wil', 'wis', 'cha', 'str'].map(s => g.statVars(c)[s] - c.stats[s]);
        // (Nothing else changing its stats)
        g.hasNeeds = () => false;
        g.encumbranceStats = () => null;
        g.addItem(c, shard, true);
        c.ap = g.apMax(c);
        // (Only carried, it does nothing)
        const out = {kind:[g.itemKind(shard).equipsInto, g.itemKind(shard).equip.stats], carried:[now(), g.gearStats(c)]};
        out.on = [g.playerEquip(c, shard.id), shard.equipped, shard.at, now(), g.gearStats(c)];
        return out;
    });
    expect(r.kind).toEqual([[['floating']], {wil:1, wis:1, cha:1}]);
    expect(r.carried).toEqual([[0, 0, 0, 0], null]);
    expect(r.on).toEqual([true, true, expect.anything(), [1, 1, 1, 0], {wil:1, wis:1, cha:1}]);
});

test('crampons, strapped under boots: a quarter the chance to slip, steps a quarter dearer but onto ice or frost, routes and all; a little better at climbing (Maynard, 12-22)', async ({page}) => {
    const {items} = readData('items.json5', {real:true}), {surfaces} = readData('environs.json5', {real:true});
    expect([items.crampons.equipsInto, items.crampons.equip, items.leather_boots.slots])
        .toEqual([['crampons'], {grip:{slip:0.25, moveCost:1.25}, skills:{climbing:5}, cost:1}, {crampons:1}]);
    expect(Object.keys(surfaces).filter(id => surfaces[id].icy)).toEqual(['ice', 'frozen_floor']);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            lay = (x, y, mix) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix})),
            now = () => ({
                slip:[g.slipChanceAt(c, 1, 0), g.slipChanceAt(c, 0, 1)],
                // (Ice, blood on stone, frost, bare stone, as so many actions)
                cost:[[1, 0], [0, 1], [-1, 0], [0, -1]].map(([x, y]) => g.moveCost(c, {moves:[[c.id, x, y]]}) / g.actionCost(c)),
                climb:g.skillValue(c, 'climbing'),
                // (By itself, a route's step onto each: as a step costs)
                route:[[1, 0], [0, -1]].map(([x, y]) => g._stepCosts(c, false, 1)(x, y, 1))
            });
        g.gameMap.rules.slipChance = 'slip';
        g.gameMap.rules.apPool = '10';
        lay(1, 0, {ice:30000});
        lay(0, 1, {blood:1000});
        lay(-1, 0, {ice:2000});
        for (const q of hc.hex.disk(0, 0, 3)) g.gameMap.seenCells.add(g.key(q.x, q.y));
        out.bare = now();
        const boots = g.makeItem('leather_boots'), crampons = g.makeItem('crampons'),
            put = it => {
                c.ap = g.apMax(c);
                return g.playerEquip(c, it.id);
            };
        for (const it of [boots, crampons]) g.addItem(c, it, true);
        // (Nowhere for them without boots)
        out.barefoot = put(crampons);
        out.on = [put(boots), put(crampons), crampons.at];
        out.worn = now();
        out.boots = boots.id;
        // Broken, they do nothing
        crampons.durability = 0;
        out.broken = [g.isBroken(crampons), g.slipChanceAt(c, 1, 0), g.skillValue(c, 'climbing') === out.bare.climb];
        return out;
    });
    expect(r.barefoot).toBe(false);
    expect(r.on).toEqual([true, true, [`item:${r.boots}|crampons|0`]]);
    expect([r.bare.slip, r.worn.slip]).toEqual([[30, 15], [8, 4]]);
    expect([r.bare.cost, r.worn.cost]).toEqual([[1.5, 1, 1, 1], [1.5, 1.25, 1, 1.25]]);
    expect(r.worn.climb - r.bare.climb).toBe(5);
    // (Onto ice a route counts less now: it's less likely to slip)
    expect(r.worn.route[0]).toBeLessThan(r.bare.route[0]);
    // (In tenths of a step)
    expect([r.bare.route[1], r.worn.route[1]]).toEqual([10, 13]);
    expect(r.broken).toEqual([true, 30, true]);
});
