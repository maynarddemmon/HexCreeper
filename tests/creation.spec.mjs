import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, TEST_CHARACTER, T, sheetTab, sheetTitle, CANCEL, CONFIRM, START} from './helpers.mjs';

// Creation as the code has it: 2 points, 2 below and 3 above a species' typical value.
const pinRules = page => page.evaluate(() => new Promise(done => hc.maps.loadIndex(data => {
    hc.settings.setDefaultRules({...data.rules, creationPoints:2, creationNegAdj:2, creationPosAdj:3});
    Object.assign(hc.app.game.gameMap.rules, {creationPoints:2, creationNegAdj:2, creationPosAdj:3});
    done();
})));

test.beforeEach(async ({page}) => {
    await startGame(page);
    await pinRules(page);
});

test('a character must have a name, a playable species, a pick for each of its block\'s picks, and its stats within limits, costing no more than its points (Maynard, 12-18: they needn\'t all be spent)', async ({page}) => {
    const r = await page.evaluate(ch => {
        const g = hc.app.game,
            problem = changes => g.characterProblem({...ch, ...changes}),
            stats = changes => ({...ch.stats, ...changes});
        return {
            ok:problem({}),
            name:[problem({name:''}), problem({name:'   '}), problem({name:'x'.repeat(65)}), problem({name:'x'.repeat(64)})],
            description:[problem({description:'x'.repeat(1025)}), problem({description:'x'.repeat(1024)})],
            species:[problem({species:'goblin'}), problem({species:'nobody'})],
            background:[
                problem({backgrounds:['denizen']}), problem({backgrounds:[]}), problem({backgrounds:['urchin', 'reaver']}),
                problem({backgrounds:'urchin'})
            ],
            stats:[
                // (From the urchin's baseline: int and cha 9, str 10; the tests' 2 points,
                // a point up costing 1 up to 2 above the base, then 2 for the next two)
                problem({stats:stats({int:9})}),                     // a point not spent: fine
                problem({stats:stats({int:11, cha:9})}),             // spent another way
                problem({stats:stats({str:7, int:13, cha:10})}),     // 3 below: too far
                problem({stats:stats({str:8, int:13, cha:9})}),      // 2 below, 4 above: too far
                problem({stats:stats({str:8, int:12, cha:10})}),     // 2 back, 4 (1, 1, 2) and 1: 3, too many
                problem({stats:stats({str:8, int:12, cha:9})}),      // 2 back, 4: 2
                problem({stats:stats({int:12, cha:9})})              // 4: too many
            ],
            range:g.creationRange('human', ['urchin'], 'str')
        };
    }, TEST_CHARACTER);
    expect(r).toEqual({
        ok:'',
        name:['name', 'name', 'name', ''],
        description:['description', ''],
        species:['species', 'species'],
        background:['background', 'background', 'background', 'background'],
        stats:['', '', 'stats', 'stats', 'stats', '', 'stats'],
        range:[8, 13]
    });
});

test('a new game\'s core is the character created; pieces placed are of its species and background, without its skill picks', async ({page}) => {
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        delete g.giveProfile;    // (clearBoard's)
        g.character = {name:' Brin ', description:'Short and stubborn.', species:'dwarf', backgrounds:['reaver'],
            stats:{...g.baselineStats('dwarf', ['reaver']), str:g.baselineStats('dwarf', ['reaver']).str + 2},
            train:'axes', favor:'axes'};
        g.reset();
        const c = g.getPlayerCore();
        g.setGold(100);
        // (Wherever there's room: the new game's map is random.)
        const {x, y} = g.placeCells(c)[0];
        g.playerPlace(x, y, c);
        const p = g.pieceAt(x, y);
        return {
            core:[
                c.name, c.description, c.species, g.backgroundIds(c), c.stats.str - g.baselineStats('dwarf', ['reaver']).str,
                g.hpOf(c) === g.maxHpOf(c), c.skills
            ],
            placed:[p.name, p.species, p.backgrounds, p.skills], who:g.whoOf(c).name
        };
    });
    // (The tests' reaver trains nothing.)
    expect(r).toEqual({
        core:[
            'Brin', 'Short and stubborn.', 'dwarf', ['reaver'], 2, true,
            {axes:{xp:0, trained:true, favored:true, bought:0}}
        ],
        placed:[undefined, 'dwarf', [{id:'reaver', picked:true}], {}], who:'Brin'
    });
});

// New game, Start: the creation sheet.
const openCreation = async page => {
    await button(page, T('lbl-new-game')).click();
    await button(page, START).click();
    await expect(page.getByText(T('dlg-create-title'))).toBeVisible();
};

test('creating a character: from the last made, + and − within the limits, each point up costing the statCost rule\'s, Confirm once named, the points not spent kept (Maynard, 12-18)', async ({page}) => {
    await openCreation(page);
    const name = page.getByRole('textbox', {name:T('sheet-name'), exact:true}),
        raise = stat => page.getByRole('button', {name:T('sheet-raise', stat)}),
        lower = stat => page.getByRole('button', {name:T('sheet-lower', stat)}),
        confirm = button(page, CONFIRM),
        points = page.getByText(T('sheet-points')).locator('xpath=..');
    // The last made (TEST_CHARACTER): int and cha a point up, so none left.
    await expect(name).toHaveValue('Tess');
    await expect(points).toContainText('0');
    await expect(confirm).not.toHaveClass(/disabled/);
    await name.fill('  ');
    await expect(confirm).toHaveClass(/disabled/);
    await name.fill('Wren');
    await expect(confirm).not.toHaveClass(/disabled/);
    // Lowering gives points back, two at most below the typical value; with points left,
    // it can still be made
    await lower('Agility').click();
    await lower('Agility').click();
    await expect(lower('Agility')).toHaveClass(/disabled/);
    await expect(points).toContainText('2');
    await expect(confirm).not.toHaveClass(/disabled/);
    // Raising: 1 a point up to 2 above, then 2 for the third
    await raise('Strength').click();
    await raise('Strength').click();
    await expect(raise('Strength')).toHaveClass(/disabled/);   // none left
    await lower('Intelligence').click();
    await expect(points).toContainText('1');
    await expect(raise('Strength')).toHaveClass(/disabled/);   // the third costs 2
    await lower('Charisma').click();
    await expect(raise('Strength')).not.toHaveClass(/disabled/);
    await raise('Strength').click();
    await expect(points).toContainText('0');
    await lower('Intelligence').click();
    await expect(points).toContainText('1');
    await expect(raise('Strength')).toHaveClass(/disabled/);   // three above
    await page.getByRole('textbox', {name:T('sheet-description'), exact:true}).fill('Quick to anger.');
    await confirm.click();
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [c.name, c.description, c.stats.str, c.stats.agl, c.stats.int, c.stats.cha, c.statPoints.available,
            g.hasPointsToSpend(c), JSON.parse(localStorage.getItem('hc.character')).name];
    });
    // (An urchin's int and cha are 9 to start with; the point left is its to spend)
    expect(r).toEqual(['Wren', 'Quick to anger.', 13, 8, 8, 9, 1, true, 'Wren']);
});

test('a species with a pick it has nothing to pick from is disabled; a pick shows what fits the species', async ({page}) => {
    await page.evaluate(() => {
        hc.species.define({
            human:{name:'Human', playable:true},
            gnome:{name:'Gnome', playable:true, backgrounds:['tinker'], stats:{int:[3, 13, 18]}},
            ogre:{name:'Ogre', playable:true, backgrounds:['nobody']}
        });
        hc.backgrounds.define({
            urchin:{name:'Urchin', playable:true, species:['human']},
            tinker:{name:'Tinker', playable:true},
            hermit:{name:'Hermit', playable:true, species:['ogre', 'elf']}
        });
    });
    await openCreation(page);
    const species = page.getByRole('combobox', {name:T('sheet-species')}),
        background = page.getByRole('combobox', {name:T('sheet-background')}),
        disabled = select => select.evaluate(s => [...s.options].filter(o => o.disabled).map(o => o.value));
    expect(await disabled(species)).toEqual(['ogre']);
    await expect(species).toHaveValue('human');
    await expect(background).toHaveValue('urchin');
    const options = () => background.evaluate(s => [...s.options].map(o => o.value));
    expect(await options()).toEqual(['urchin', 'tinker']);
    // A gnome isn't an urchin: the first background that fits it. Its stats are a gnome's.
    await species.selectOption('gnome');
    await expect(background).toHaveValue('tinker');
    expect(await options()).toEqual(['tinker']);
    await expect(page.getByText(T('stat-int'), {exact:true}).locator('xpath=..')).toContainText('13');
    await expect(page.getByText(T('sheet-points')).locator('xpath=..')).toContainText('2');
});

test('Cancel goes back to the map\'s brief, and the game goes on as it was', async ({page}) => {
    await page.evaluate(() => {hc.app.game.turn = 5;});
    await openCreation(page);
    await button(page, CANCEL).click();
    await expect(button(page, START)).toBeVisible();
    await button(page, CANCEL).click();
    expect(await page.evaluate(() => hc.app.game.turn)).toBe(5);
});

test('the character sheet shows your name and description', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        g.getPlayerCore().description = 'Fond of <b>tags</b>.';
        g.selectedId = g.playerCoreId;
    });
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeVisible();
    await expect(page.getByRole('textbox', {name:T('sheet-description'), exact:true})).toHaveValue('Fond of <b>tags</b>.');
});

test('the first time, with no character made before: no name, the first species and background, typical stats', async ({page}) => {
    await page.evaluate(() => {localStorage.removeItem('hc.character');});
    await openCreation(page);
    await expect(page.getByRole('textbox', {name:T('sheet-name'), exact:true})).toHaveValue('');
    await expect(page.getByRole('combobox', {name:T('sheet-species')})).toHaveValue('human');
    await expect(page.getByRole('combobox', {name:T('sheet-background')})).toHaveValue('urchin');
    await expect(page.getByText(T('sheet-points')).locator('xpath=..')).toContainText('2');
    await expect(page.getByText(T('stat-str'), {exact:true}).locator('xpath=..')).toContainText('10');
    await expect(button(page, CONFIRM)).toHaveClass(/disabled/);
});

test('the sheet\'s name can be edited after creation: a placed piece can be named, and your core renamed', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game;
        g.setGold(100);
        const {x, y} = g.placeCells(g.getPlayerCore())[0];
        g.playerPlace(x, y, g.getPlayerCore());
        g.selectedId = g.pieceAt(x, y).id;
        hc.view.draw();
        return g.selectedId;
    });
    await page.keyboard.press('h');
    const name = page.getByRole('textbox', {name:T('sheet-name'), exact:true}).filter({visible:true});
    await expect(name).toHaveValue('');
    await name.fill('Pip');
    // (Its title its name, as it's typed: Maynard, 12-18)
    await expect.poll(() => sheetTitle(page)).toBe('Pip');
    await page.keyboard.press('Escape');
    await expect(page.getByText(T('info-party', 'Pip'), {exact:true})).toBeVisible();   // the info panel (a button, there being two: see PartyBtn)
    // Emptied, it has none again; your core keeps its own.
    await page.keyboard.press('h');
    await name.fill('  ');
    await page.keyboard.press('Escape');
    const r = await page.evaluate(id => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        return g.pieces.get(id).name;
    }, id);
    expect(r).toBeUndefined();
    await page.keyboard.press('h');
    await name.fill('Tessa');
    await name.fill('');
    await page.keyboard.press('Escape');
    expect(await page.evaluate(() => hc.app.game.getPlayerCore().name)).toBe('Tessa');
});

test('a block with two picks: two rows; picking one the other has changes that one to the first not taken', async ({page}) => {
    await page.evaluate(() => {hc.character = hc.parseCharacter({backgrounds:[[2, '*']]}, 'Test');});
    await openCreation(page);
    const rows = page.getByRole('combobox', {name:T('sheet-background')});
    await expect(rows).toHaveCount(2);
    // From the last made (an urchin), then the next one that's to choose
    const choices = await rows.first().evaluate(s => [...s.options].map(o => o.value));
    expect(choices.slice(0, 2)).toEqual(['urchin', 'reaver']);
    await expect(rows.nth(0)).toHaveValue('urchin');
    await expect(rows.nth(1)).toHaveValue('reaver');
    await rows.nth(1).selectOption('urchin');
    await expect(rows.nth(0)).toHaveValue('reaver');
    // (Its stats start again from the new baseline: the points to put in.)
    const raise = page.getByRole('button', {name:T('sheet-raise', T('stat-int'))});
    await raise.click();
    await raise.click();
    await button(page, CONFIRM).click();
    expect(await page.evaluate(() => [
        hc.app.game.getPlayerCore().backgrounds, JSON.parse(localStorage.getItem('hc.character')).backgrounds
    ])).toEqual([[{id:'reaver', picked:true}, {id:'urchin', picked:true}], ['reaver', 'urchin']]);
});
