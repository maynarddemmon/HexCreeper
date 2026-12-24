import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, cellOnPage, menuItem, openMenu, T} from './helpers.mjs';

/*  Digging tools (a pickaxe, a sledgehammer, a shovel), digging down, and shoveling. See
    js/hc/model/Digging.js. On a cleared board (granite plain ground at 0), your core at
    (0, 0); every blow hits, for its most, and none is critical. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rules = g.gameMap.rules;
        rules.damageRoll = 'max';
        rules.critChance = rules.fumbleChance = '0';
        rules.apPool = '100';
        c.ap = g.apMax(c);
        c.stats.str = 16;
        // (What it carries: only kind, equipped)
        window.wield = kind => {
            c.inventory.items.length = 0;
            const it = kind ? g.makeItem(kind) : null;
            if (it) {
                g.addItem(c, it);
                g.equipAll(c);
            }
            return it;
        };
        // (A floor of solid at (x, y), top steps up)
        window.floor = (x, y, solid, top = 0, mix = null) =>
            g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {solid, top, mix}));
        window.kinds = (x, y) => (g.groundAt(x, y)?.inventory.items ?? [])
            .reduce((o, it) => ({...o, [it.kind]:(o[it.kind] ?? 0) + it.count}), {});
    });
});

test('the data: three digging tools, weapons too; organic materials; cave rock 10 a block; a miner; in cabinets and on tables', () => {
    const {items} = readData('items.json5', {real:true}),
        {materials, solids, fixtures} = readData('environs.json5', {real:true}),
        {backgrounds} = readData('entities.json5', {real:true}),
        kindsOf = list => (list ?? []).map(e => typeof e === 'string' ? e : e.kind);
    expect(['pickaxe', 'sledgehammer', 'shovel'].map(id => [items[id].subcategory, items[id].equipsInto.join(), items[id].tool]))
        .toEqual([
            // (Held, in two hands or one: Maynard, 12-15)
            ['axe', 'hold,hold', {solids:{penetration:2}, fixtures:{penetration:1.5}, debris:{large:2, small:0.5}}],
            ['club', 'hold,hold', {fixtures:{penetration:2}, solids:{penetration:1.5}, debris:{large:0.5, small:2}}],
            ['staff', 'hold,hold', {organic:{damage:2}, shovel:9000}]
        ]);
    expect(Object.keys(materials).filter(id => materials[id].organic)).toEqual(['flesh', 'fungus', 'dust', 'ash', 'vegetable', 'dirt']);
    expect([solids.cave_rock.hp, solids.cave_rock.digHp]).toEqual([40, undefined]);
    expect([kindsOf(backgrounds.farmhand.items).includes('shovel'), kindsOf(backgrounds.clan_smith.items).includes('sledgehammer'),
        backgrounds.miner.playable, kindsOf(backgrounds.miner.items).includes('pickaxe')]).toEqual([true, true, true, true]);
    for (const f of ['cabinet', 'table']) {
        expect(fixtures[f].contents.filter(e => ['pickaxe', 'sledgehammer', 'shovel'].includes(e.kind)).every(e => e.chance > 0))
            .toBe(true);
    }
});

test('each tool\'s bonus: a pickaxe\'s through rock, a sledgehammer\'s through fixtures, a shovel\'s damage on earth', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        window.floor(1, 0, 'cave_rock');
        window.floor(-1, 0, 'earth');
        const f = g.makeFixture(0, 1, 'barricade');
        g.gameMap.fixtures.set(g.key(0, 1), f);
        for (const kind of ['long_sword', 'pickaxe', 'sledgehammer', 'shovel']) {
            window.wield(kind);
            out[kind] = [g.digDamage(c, 1, 0)[1], g.damageAgainstThing(c, {target:f, fixture:true})[1], g.digDamage(c, -1, 0)[1]];
        }
        out.blocks = [hc.solids.get('cave_rock').digHp, hc.solids.get('earth').digHp, hc.solids.get('stone_wall').digHp];
        return out;
    });
    // (Cave rock, limestone: 8; a barricade, pine: 4; earth: 1. A long sword's slashing 2-8,
    // penetration 2; a pickaxe's piercing 1-8, 3, twice against rock, half as much again (4,
    // rounded down) against a fixture; a sledgehammer's bludgeoning 2-8, 3, 4 against rock and
    // 6 against a fixture; a shovel's bludgeoning 1-6, 1, its damage twice on earth.)
    expect(r).toEqual({
        long_sword:[2, 6, 8], pickaxe:[6, 8, 8], sledgehammer:[4, 8, 8], shovel:[0, 3, 12], blocks:[10, 2.5, 7.5]
    });
});

test('digging: 10 cm a block of the floor\'s digHp, a blow\'s leftover going on; rock and pebbles knocked off, a pickaxe\'s more rocks', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], top = (x, y) => g.terrainAt(x, y)?.top ?? 0;
        window.floor(1, 0, 'cave_rock');
        window.wield('pickaxe');
        out.push(g.digTargets(c).length, g.digProblem(c, 1, 0), g.digProblem(c, 2, 0));
        // (6 a blow, 10 a block)
        out.push(g.playerDig(c, 1, 0), top(1, 0), g.digLeft(1, 0), window.kinds(1, 0));
        out.push(g.playerDig(c, 1, 0), top(1, 0), g.digLeft(1, 0).left);
        // (A sledgehammer: fewer rocks, more pebbles)
        window.wield('sledgehammer');
        g.gameMap.ground.clear();
        g.playerDig(c, 1, 0);
        out.push(window.kinds(1, 0).pebbles, (window.kinds(1, 0).rock ?? 0) <= 1);
        // (A shovel on earth: 12 a blow, 2.5 a block, 4 blocks and 2 into the fifth)
        window.floor(-1, 0, 'earth');
        window.wield('shovel');
        out.push(g.playerDig(c, -1, 0), top(-1, 0), g.digLeft(-1, 0).left);
        // (Its own cell: it goes down with it)
        window.floor(0, 0, 'earth');
        const stood = g.standingTop(c.x, c.y);
        out.push(g.playerDig(c, 0, 0), stood - g.standingTop(c.x, c.y));
        return out;
    });
    // (Granite's DR 13 less 6: it digs that too, 1 a blow.)
    expect(r).toEqual([
        7, '', 'nowhere',
        true, 0, {left:4, block:10}, {rock:3, pebbles:3},
        true, -1, 8,
        8, true,
        true, -4, 0.5,
        true, 4
    ]);
});

test('not where more than 20 cm of liquid stands, under a fixture, another piece, on a wall or a hole, nor what it can\'t harm', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), perMm = hc.TERRAIN_CELL_AREA * 1000;
        window.wield('pickaxe');
        window.floor(1, 0, 'cave_rock', 0, {water:250 * perMm});
        window.floor(1, -1, 'cave_rock', 0, {water:150 * perMm});
        g.gameMap.terrain.set(g.key(0, 1), g.makeWall(0, 1, 'stone_wall'));
        g.gameMap.terrain.set(g.key(-1, 1), g.makeHole(-1, 1, 'chasm'));
        g.gameMap.fixtures.set(g.key(-1, 0), g.makeFixture(-1, 0, 'barricade'));
        g.addPiece('core', 'enemy', 0, -1);
        const out = [[1, 0], [1, -1], [0, 1], [-1, 1], [-1, 0], [0, -1]].map(([x, y]) => g.digProblem(c, x, y));
        // (Its fists can't harm granite.)
        window.wield(null);
        out.push(g.digProblem(c, 0, 0));
        return out;
    });
    expect(r).toEqual(['deep', '', 'wall', 'hole', 'fixture', 'piece', 'hard']);
});

test('dug down, water round it runs in; a bridge\'s bank dug away, its row falls', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), perMm = hc.TERRAIN_CELL_AREA * 1000, out = [];
        window.wield('pickaxe');
        window.floor(1, 0, 'cave_rock');
        g.gameMap.terrain.set(g.key(2, 0), g.makeTerrain(2, 0, {mix:{water:50 * perMm}}));
        g.playerDig(c, 1, 0);
        g.playerDig(c, 1, 0);
        for (let i = 0; i < 5; i++) g.flowStep(g.liveMaps());
        out.push(g.mixAt(1, 0).water > 0);
        // (A bridge over a chasm at 3 to 5, west, resting on the ground at 2 and 6: dug 4
        // steps down at 6, past RAMP_REST, it falls.)
        for (const x of [3, 4, 5]) {
            g.gameMap.terrain.set(g.key(x, 0), g.makeHole(x, 0, 'chasm'));
            const f = g.makeFixture(x, 0, 'wooden_bridge');
            Object.assign(f, {facing:4, low:0, high:0, revealedAt:0});
            g.gameMap.fixtures.set(g.key(x, 0), f);
        }
        g.gameMap.terrain.set(g.key(6, 0), g.makeTerrain(6, 0, {solid:'earth'}));
        const at = () => [3, 4, 5].map(x => !!g.rampAt(x, 0));
        out.push(at());
        window.wield('shovel');
        g.damageFloor(6, 0, c);
        out.push(g.terrainAt(6, 0).top, at());
        return out;
    });
    expect(r).toEqual([true, [true, true, true], -4, [false, false, false]]);
});

test('shoveling: what lies on one cell onto another, up to 9 kg, split as needed, left there', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        window.wield('pickaxe');
        // (Rocks weigh 480 g: 18 of 25 go; a corpse is too heavy)
        g.addItem(g.groundAt(1, 0, true), g.makeItem('rock', 25));
        out.push(g.canShovel(c), g.shovelProblem(c, 1, 0, -1, 0));
        window.wield('shovel');
        out.push(g.canShovel(c), g.shovelSources(c), g.shovelProblem(c, 2, 0, 1, 0), g.shovelProblem(c, 1, 0, 1, 0),
            g.shovelProblem(c, 1, 0, 3, 0));
        out.push(g.playerShovel(c, 1, 0, -1, 0), window.kinds(1, 0), window.kinds(-1, 0), g.groundAt(-1, 0).inventory.items[0].left);
        return out;
    });
    expect(r).toEqual([
        false, 'noshovel',
        true, [{x:1, y:0}], 'empty', 'nowhere', 'nowhere',
        true, {rock:7}, {rock:18}, true
    ]);
});

test('Dig (Shift+D), and with a shovel, Shovel too: what lies loose is shovelled, bare ground dug', async ({page}) => {
    // (Maynard, 12-12: one action, its label by what's equipped)
    await page.evaluate(() => {
        const g = hc.app.game;
        window.floor(1, 0, 'earth');
        g.addItem(g.groundAt(0, 1, true), g.makeItem('rock', 2));
    });
    await page.evaluate(() => hc.app.centerOn(false));
    await openMenu(page);
    await expect(menuItem(page, T('btn-dig'))).toBeVisible();
    await page.keyboard.press('Escape');
    await page.evaluate(() => window.wield('shovel'));
    await openMenu(page);
    await expect(menuItem(page, T('btn-shovel'))).toBeVisible();
    await page.keyboard.press('Escape');
    const most = await page.evaluate(() => hc.formatWeight(9000));
    await page.keyboard.press('Shift+D');
    await expect(page.getByText(T('status-dig-shovel', most))).toBeVisible();
    await page.mouse.click(...await cellOnPage(page, 1, 0));
    expect(await page.evaluate(() => hc.app.game.terrainAt(1, 0).top)).toBe(-4);
    await page.keyboard.press('Shift+D');
    await page.mouse.click(...await cellOnPage(page, 0, 1));
    await expect(page.getByText(T('status-shovel-to'))).toBeVisible();
    await page.mouse.click(...await cellOnPage(page, 1, 0));
    expect(await page.evaluate(() => window.kinds(1, 0))).toEqual({rock:2});
});
