import {test, expect} from '@playwright/test';
import {startGame, button, waitForGame, pressStart, readData, T, CANCEL, CONFIRM} from './helpers.mjs';

const mapsTitle = page => page.getByText(T('dlg-maps-title'), {exact:true}).filter({visible:true});

test('with no save, the default map from init.json5 is played', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => {
        const {id, name, rules, tileGenerator, spawnGenerator} = hc.app.game.gameMap.def;
        return [id, name, rules, tileGenerator, spawnGenerator, hc.app.game.gameMap.tileGenerator.type];
    })).toEqual(['endless', 'Endless Play', {}, {type:'proximity', attrs:{
        surfaceMax:3, surfaceType:'loose_stone', healType:'', harmPerQuad:0,
        featureTable:{barricade:3, chest:1, cabinet:1, table:1, healing_puffball:1, choking_puffball:1}
    }, layouts:{}, places:{}, streams:[], layout:null},
        {type:'proximity', attrs:{}}, 'proximity']);
});

test('the Maps dialog lists the maps a game starts in (origin) and marks the one being played', async ({page}) => {
    await startGame(page);
    await button(page, T('lbl-maps')).click();
    await expect(mapsTitle(page)).toBeVisible();
    const home = readData('init.json5', {real:true}).maps.find(m => m.id === 'town').name;
    for (const name of [home, 'Endless Play (playing)', 'Open Ground', 'The Warrens', 'Hedge Maze']) {
        await expect(page.getByText(name, {exact:true}).filter({visible:true})).toBeVisible();
    }
    // Not those reached from another
    for (const name of ['Upper Caverns', 'Caverns', 'Lower Caverns', 'Ice Caverns', 'Lower Ice Caverns']) {
        await expect(page.getByText(name, {exact:true}).filter({visible:true})).toHaveCount(0);
    }
    // Each map's name is the button that plays it; there's no separate Play button.
    await expect(button(page, 'Play The Warrens')).toHaveText('The Warrens');
    await expect(page.getByRole('button', {name:T('btn-play'), exact:true}).filter({visible:true})).toHaveCount(0);
});

test('the header has no Maps button with only one map to start in (Maynard, 1-1), as the game\'s own data has, and no gap for it; testing, it does', async ({page}) => {
    expect(readData('init.json5', {real:true}).maps.filter(m => m.origin).map(m => m.id)).toEqual(['town']);
    await startGame(page);
    const maps = button(page, T('lbl-maps')), boxes = () => Promise.all([T('lbl-import'), T('lbl-new-game')].map(async label => (await button(page, label).boundingBox()).x)),
        [from, to] = await boxes();
    await expect(maps).toBeVisible();
    // The tests' own, but for where a game can start
    const index = readData('init.json5', {real:true});
    for (const m of index.maps) m.origin = m.id === 'town';
    await page.route('**/data/init.json5', route => route.fulfill({status:200, contentType:'application/json', body:JSON.stringify(index)}));
    await page.goto('/');
    await expect(button(page, T('lbl-new-game'))).toBeVisible();
    await page.waitForFunction(() => window.hc?.app?.ready);
    await expect(maps).toHaveCount(0);
    const [a, b] = await boxes();
    expect(b - a).toBeLessThan(0.7 * (to - from));
    await page.goto('/?testing=true');
    await page.waitForFunction(() => window.hc?.app?.ready);
    await expect(maps).toBeVisible();
});

test('testing (?testing=true): the Maps dialog lists every map', async ({page}) => {
    await startGame(page);
    await page.goto('/?testing=true');
    await page.waitForFunction(() => window.hc?.app?.game); // (hc may not be there yet)
    expect(await page.evaluate(() => hc.cfg.TESTING)).toBe(true);
    await button(page, T('lbl-maps')).click();
    await expect(mapsTitle(page)).toBeVisible();
    for (const name of ['Upper Caverns', 'Caverns', 'Lower Caverns', 'Upper Ice Caverns', 'Ice Caverns', 'Lower Ice Caverns']) {
        await expect(page.getByText(name, {exact:true}).filter({visible:true})).toBeVisible();
    }
});

test('playing a map starts a new game with its values in effect, and the save keeps them', async ({page}) => {
    await startGame(page);
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play The Warrens').click();
    await pressStart(page);
    await page.waitForFunction(() => hc.app.game.gameMap?.id === 'warrens');
    const seed = await page.evaluate(() => hc.app.game.seed);
    const inWarrens = () => page.evaluate(() => ({
        gameMap:hc.app.game.gameMap.id, turn:hc.app.game.turn, seed:hc.app.game.seed,
        wallChance:hc.app.game.gameMap.tileGenerator.attrs.wallChance, quadRadius:hc.app.game.gameMap.tileGenerator.quads.radius, vision:hc.app.game.gameMap.rules.visionRadius
    }));
    expect(await inWarrens()).toEqual({gameMap:'warrens', turn:1, seed, wallChance:90, quadRadius:4, vision:'4'});
    
    // Saved, then reloaded: the map and its values come back with the game.
    await page.evaluate(() => {hc.app.game.playerWait();});
    await button(page, T('lbl-save')).click();
    await button(page, CONFIRM).click();
    await button(page, T('btn-acknowledge')).click();
    await page.reload();
    await waitForGame(page);
    expect(await inWarrens()).toEqual({gameMap:'warrens', turn:2, seed, wallChance:90, quadRadius:4, vision:'4'});
});

const seedInput = page => page.getByRole('textbox', {name:T('brief-seed'), exact:true}).filter({visible:true}),
    // The map as made so far: terrain, and where the enemies are.
    mapOf = page => page.evaluate(() => {
        const g = hc.app.game;
        return {terrain:[...g.gameMap.terrain].sort(), enemies:g.piecesOf('enemy').map(e => e.x + ',' + e.y).sort()};
    });

test('the brief shows the map\'s description and a seed (no settings), and starts with them', async ({page}) => {
    await startGame(page);
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play Open Ground').click();
    await expect(page.getByText('Open Ground', {exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.getByText('Wide open country with nowhere to hide, and the enemy comes often.').filter({visible:true})).toBeVisible();
    await expect(page.locator('[data-setting]').filter({visible:true})).toHaveCount(0);
    await expect(seedInput(page)).toHaveValue(/^\d+$/);
    
    await seedInput(page).fill('1234');
    await pressStart(page);
    await page.waitForFunction(() => hc.app.game.gameMap?.id === 'open_ground');
    expect(await page.evaluate(() => [hc.app.game.seed, hc.app.game.gameMap.spawnGenerator.attrs.spawnEvery])).toEqual([1234, 2]);
    await expect(page.getByText('Open Ground', {exact:true}).filter({visible:true})).toBeVisible(); // the info panel
    await button(page, T('tip-settings')).click();
    await expect(page.locator('[data-seed]').filter({visible:true})).toHaveText('1234'); // and its seed, in Settings
});

test('the same seed makes the same map; an empty seed makes a random one', async ({page}) => {
    await startGame(page);
    const play = async seed => {
        await button(page, T('lbl-new-game')).click();
        await seedInput(page).fill(seed);
        await pressStart(page);
        return mapOf(page);
    };
    const first = await play('42');
    expect(first.terrain.length).toBeGreaterThan(0);
    expect(await play('42')).toEqual(first);
    expect(await play('43')).not.toEqual(first);
    await play('');
    expect(await page.evaluate(() => Number.isInteger(hc.app.game.seed))).toBe(true);
});

test('a map\'s own seed fills in the brief', async ({page}) => {
    await startGame(page);
    await page.route('**/data/gamemap/warrens.json5', route => route.fulfill({status:200, body:'{"seed":777, "tileGenerator":{"type":"proximity"}, "spawnGenerator":{"type":"proximity"}, "enemyAI":{"type":"squad"}}'}));
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play The Warrens').click();
    await expect(seedInput(page)).toHaveValue('777');
});

test('canceling the brief keeps the game, and its map\'s values', async ({page}) => {
    await startGame(page);
    await page.evaluate(() => {hc.app.game.playerWait();});
    const now = () => page.evaluate(() => [hc.app.game.gameMap.id, hc.app.game.seed, hc.app.game.turn, hc.app.game.gameMap.tileGenerator.attrs.wallChance, hc.app.game.gameMap.rules.visionRadius]),
        before = await now();
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play The Warrens').click();
    await expect(seedInput(page)).toBeVisible();
    expect(await now()).toEqual(before); // nothing of the brief's map is in effect till it starts
    await button(page, CANCEL).click();
    expect(await now()).toEqual(before);
});

test('switching maps mid-game warns in the brief; values the new map doesn\'t set go back', async ({page}) => {
    await startGame(page);
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play The Warrens').click();
    await pressStart(page);
    await page.waitForFunction(() => hc.app.game.gameMap?.id === 'warrens');
    await page.evaluate(() => {hc.app.game.playerWait();});
    
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play Open Ground').click();
    await expect(page.getByText(T('brief-abandons'))).toBeVisible();
    await pressStart(page);
    await page.waitForFunction(() => hc.app.game.gameMap?.id === 'open_ground');
    expect(await page.evaluate(() => [hc.app.game.gameMap.tileGenerator.attrs.wallChance, hc.app.game.gameMap.spawnGenerator.attrs.spawnEvery, hc.app.game.gameMap.rules.visionRadius, hc.app.game.turn])).toEqual([0, 2, '12', 1]);
});

test('a map file that can\'t be loaded says so and the game carries on', async ({page}) => {
    await startGame(page);
    await page.route('**/data/gamemap/open_ground.json5', route => route.fulfill({status:404, body:''}));
    await page.evaluate(() => {hc.app.game.playerWait();});
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play Open Ground').click();
    await expect(page.getByText(T('dlg-map-failed-title'), {exact:true}).filter({visible:true})).toBeVisible();
    expect(await page.evaluate(() => [hc.app.game.gameMap.id, hc.app.game.turn])).toEqual(['endless', 2]);
});

const playMap = async (page, name, id) => {
    await button(page, T('lbl-maps')).click();
    await button(page, 'Play ' + name).click();
    await pressStart(page);
    await page.waitForFunction(id => hc.app.game.gameMap?.id === id, id);
};

test('Settings shows only the preferences, whatever the map', async ({page}) => {
    await startGame(page);
    await playMap(page, 'Open Ground', 'open_ground');
    await button(page, T('tip-settings')).click();
    await expect(page.getByText(T('setting-animate'), {exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.getByText(T('setting-followMargin'), {exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.getByText(T('setting-animSpeed'), {exact:true}).filter({visible:true})).toBeVisible();
    // The number rows (auto-eat, auto-drink, animation speed, follow margin, darkness) and the
    // choice of units
    await expect(page.locator('[data-setting]').filter({visible:true})).toHaveCount(6);
    await expect(page.getByText('Fog of war', {exact:true}).filter({visible:true})).toHaveCount(0);
    await expect(button(page, 'Reset to Defaults')).toHaveCount(0);
});

test('a map\'s rules and component attrs are rounded and clamped, those it can\'t use are skipped, and the rest are at their defaults', async ({page}) => {
    const problems = await startGame(page);
    expect(await page.evaluate(() => {
        const rules = hc.settings.cleanRules({corePathLength:1e9, hitMin:2.4, fog:false, spawnEvery:2}, 'Map test'),
            spawn = hc.SpawnGenerator.cleanAttrs('proximity', {spawnEvery:2.4, linkRange:2}, 'Map test spawn generator'),
            ai = hc.EnemyAI.cleanAttrs('squad', {approach:0.26, beam:0, spawnEvery:2}, 'Map test enemy AI');
        const all = hc.settings.resolveRules(rules, 'Map test'),
            gen = hc.SpawnGenerator.make('proximity', hc.app.game, spawn),
            squad = hc.EnemyAI.make('squad', hc.app.game, ai);
        return [rules, spawn, ai, all.corePathLength === rules.corePathLength, all.hitMin, gen.attrs.spawnEvery, gen.attrs.initial, squad.attrs.approach, squad.attrs.expose];
    })).toEqual([{corePathLength:expect.any(Number), hitMin:2}, {spawnEvery:2}, {approach:0.3, beam:1}, true, 2, 2, 3, 0.3, 12]);
    expect(problems.warnings.filter(w => /^Map test/.test(w)).map(w => w.split(' cannot')[0]).sort()).toEqual([
        'Map test enemy AI attr spawnEvery', 'Map test rules attr fog', 'Map test rules attr spawnEvery', 'Map test spawn generator attr linkRange'
    ]);
});

test('a game started in any map has all its file says, its loot and buffers too', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => new Promise(done => hc.maps.loadMap('open_ground', m => {
        hc.app.startMap({...m, buffers:{pool:{fluid:'water', ml:5000}}, loot:[{kind:'dagger'}], linked:{warrens:{id:'warrens'}}}, 5, null);
        const g = hc.app.game, {def, buffers} = g.gameMap;
        done([def.loot, [...buffers], Object.keys(g.mapDefs), 'linked' in def]);
    })))).toEqual([[{kind:'dagger'}], [['pool', {fluid:'water', ml:5000}]], ['warrens'], false]);
});

test('a map file without a known tile generator, spawn generator or enemy AI isn\'t loaded', async ({page}) => {
    const problems = await startGame(page);
    await page.route('**/data/gamemap/warrens.json5', route => route.fulfill({status:200, body:'{"tileGenerator":{"type":"nowhere"}, "spawnGenerator":{"type":"proximity"}, "enemyAI":{"type":"squad"}}'}));
    await page.route('**/data/gamemap/open_ground.json5', route => route.fulfill({status:200, body:'{"tileGenerator":{"type":"proximity"}, "enemyAI":{"type":"squad"}}'}));
    await page.route('**/data/gamemap/hedge_maze.json5', route => route.fulfill({status:200, body:'{"tileGenerator":{"type":"proximity"}, "spawnGenerator":{"type":"proximity"}}'}));
    expect(await page.evaluate(() => Promise.all(['warrens', 'open_ground', 'hedge_maze'].map(id => new Promise(done => hc.maps.loadMap(id, done)))))).toEqual([null, null, null]);
    expect(problems.errors.filter(e => /^Bad map/.test(e)).sort()).toEqual([
        'Bad map hedge_maze Map hedge_maze enemy AI is missing',
        'Bad map open_ground Map open_ground spawn generator is missing',
        'Bad map warrens Map warrens tile generator has an unknown type: nowhere'
    ]);
});

