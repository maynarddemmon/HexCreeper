import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, readData} from './helpers.mjs';

/*  What a blow that damages a solid or fixture knocks off: its material's debris (see
    js/hc/model/Terrain.js: dropDebris). */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // (What's on the ground at (x, y): {kind:count}, its stacks together)
    await page.evaluate(() => {
        window.groundKinds = (x, y) => (hc.app.game.groundAt(x, y)?.inventory.items ?? [])
            .reduce((o, it) => ({...o, [it.kind]:(o[it.kind] ?? 0) + it.count}), {});
    });
});

test('the data: each material\'s debris is items there are; wood, stone, metal and the rest have theirs', () => {
    const {materials} = readData('environs.json5', {real:true}),
        {items} = readData('items.json5', {real:true}),
        kinds = id => (materials[id].debris ?? []).map(d => d.kind);
    for (const id of Object.keys(materials)) {
        for (const kind of kinds(id)) expect(items[kind], id + ': ' + kind).toBeTruthy();
    }
    expect(kinds('pinewood')).toEqual(['wood_scraps', 'wood_splinters']);
    expect(kinds('granite')).toEqual(['rock', 'pebbles']);
    expect(kinds('iron')).toEqual(['metal_scraps', 'metal_splinters']);
    expect(kinds('crystal')).toEqual(['glass_shards', 'glass_splinters']);
    expect(kinds('ice')).toEqual(['ice_shards', 'ice_shavings']);
    expect(kinds('flesh')).toEqual(['raw_meat', 'giblets']);
    expect(kinds('bone')).toEqual(['bone_shards', 'bone_splinters']);
    expect(kinds('fungus')).toEqual(['fungus_shards']);
    expect(kinds('cloth')).toEqual([]);
});

test('a blow that damages a wooden fixture knocks splinters (one a point) and scraps (a quarter a point) onto its cell', async ({page}) => {
    await putFixture(page, 1, 0, 'barricade', {hp:50});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), f = g.fixtureAt(1, 0), out = [];
        g.gameMap.rules.damageRoll = '12';
        g.damageFixture(f, c);
        out.push(50 - f.hp, window.groundKinds(1, 0));
        // A blow that does no damage knocks nothing off
        g.gameMap.rules.damageRoll = '1';
        g.damageFixture(f, c);
        out.push(window.groundKinds(1, 0));
        return out;
    });
    // Pine's DR is 4: 8 damage, 8 splinters and 2 scraps
    expect(r).toEqual([8, {wood_scraps:2, wood_splinters:8}, {wood_scraps:2, wood_splinters:8}]);
});

test('a part of a point is the chance of one more', async ({page}) => {
    await putFixture(page, 1, 0, 'barricade', {hp:1000});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), f = g.fixtureAt(1, 0);
        g.gameMap.rules.damageRoll = '5';       // (1 damage: a 1-in-4 chance of a scrap each)
        for (let i = 0; i < 400; i++) g.damageFixture(f, c);
        return window.groundKinds(1, 0);
    });
    expect(r.wood_splinters).toBe(400);
    expect(r.wood_scraps).toBeGreaterThan(70);
    expect(r.wood_scraps).toBeLessThan(130);
});

test('a solid still standing drops its debris on the open cell next to it nearest the attacker; broken, on its own', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            wall = g.makeTile(2, 0, hc.TILE_TYPE_SOLID, 'stone_wall');
        g.gameMap.tiles.set(g.key(2, 0), wall);
        g.gameMap.rules.damageRoll = '21';       // (granite's DR is 13: 8 a blow)
        const out = [g.damageSolid(wall, c), window.groundKinds(1, 0), window.groundKinds(2, 0)];
        wall.hp = 8;
        out.push(g.damageSolid(wall, c), window.groundKinds(2, 0));
        return out;
    });
    expect(r).toEqual([false, {rock:2, pebbles:8}, {}, true, {rock:2, pebbles:8}]);
});

test('a broken wooden fixture leaves no Wood Scraps fixture, just what was knocked off it', async ({page}) => {
    await putFixture(page, 1, 0, 'broken_barricade', {hp:2});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.damageRoll = '8';
        return [g.damageFixture(g.fixtureAt(1, 0), c), g.fixtureAt(1, 0)?.subtype ?? null, window.groundKinds(1, 0),
            hc.fixtures.get('wood_scraps') ?? null];
    });
    // (4 damage, as it had 2 HP)
    expect(r).toEqual([true, null, {wood_scraps:1, wood_splinters:4}, null]);
});

test('a stalagmite, stalactite or icicle (a fixture) broken leaves itself on the ground, with its debris', async ({page}) => {
    await putFixture(page, 1, 0, 'stalagmite');
    await putFixture(page, -1, 0, 'stalactite');
    await putFixture(page, 0, 1, 'icicle');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.damageRoll = '50';
        for (const [x, y] of [[1, 0], [-1, 0], [0, 1]]) {
            out.push([g.fixtureBlocks(x, y), g.damageFixture(g.fixtureAt(x, y), c), g.fixtureAt(x, y), window.groundKinds(x, y)]);
        }
        return out;
    });
    expect(r.map(([blocks, broke, left, ground]) => [blocks, broke, left, Object.keys(ground).sort()])).toEqual([
        [true, true, null, ['pebbles', 'rock', 'stalagmite']],
        [true, true, null, ['pebbles', 'rock', 'stalactite']],
        [true, true, null, ['ice_shards', 'ice_shavings', 'icicle']]
    ]);
    expect(r.map(([, , , ground]) => ground.stalagmite ?? ground.stalactite ?? ground.icicle)).toEqual([1, 1, 1]);
});
