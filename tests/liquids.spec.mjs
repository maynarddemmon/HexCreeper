import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, readData, cellOnPage, T} from './helpers.mjs';

/*  Liquids (mixes of fluids: what they're called, what holds them, what joins them, what
    drinking them does) and bodies (blood, and blood alcohol: how drunk a piece is). See
    js/hc/model/Liquids.js. */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('the data: fluids, mixes, names, traits, the drink effects, blood and salt', () => {
    const {items, liquidMixes, liquidNames, liquidTraits} = readData('items.json5', {real:true}),
        {effects, rules} = readData('rules.json5', {real:true}),
        {species} = readData('entities.json5', {real:true});
    for (const id of ['water', 'alcohol', 'malt', 'grape', 'blood', 'oil', 'slime', 'honey', 'milk', 'sap', 'vinegar_powder',
        'acid_powder', 'tar', 'fat', 'ichor', 'quicksilver', 'lava', 'liquid']) {
        expect(items[id]?.fluid, id).toBe(true);
    }
    // (Drinks are mixes now, not items)
    for (const id of ['wine', 'ale', 'mead', 'whisky', 'salt_water', 'brackish_water', 'acid', 'vinegar']) {
        expect(items[id], id).toBeUndefined();
        expect(liquidMixes[id], id).toBeTruthy();
    }
    expect(liquidMixes.ale).toEqual({water:93, alcohol:5, malt:2});
    expect(liquidNames.at(-1)).toMatchObject({when:'*', name:'mystery liquid'});
    expect(liquidTraits).toEqual({hot:'lava > 0.5'});
    expect([items.alcohol.absorbed, items.lava.mixes, items.salt_granules.dissolves, items.salt_crystal.dissolves])
        .toEqual([true, false, 'salt_granules', 'salt_granules']);
    expect(items.ceramic_vessel.inventory.withstands).toEqual(['hot']);
    const drink = ['tipsy', 'drunk', 'smashed', 'passed_out', 'alcohol_poisoning'];
    expect(drink.map(id => effects[id].bloodAlcohol)).toEqual([0.02, 0.08, 0.11, 0.16, 0.3]);
    expect(drink.map(id => !!effects[id].sleeps)).toEqual([false, false, false, true, true]);
    expect([effects.passed_out.wakesAt, effects.passed_out.rousableAt, effects.alcohol_poisoning.hurts])
        .toEqual(['tipsy', 'drunk', {poison:1}]);
    expect([rules.bloodAlcohol, rules.alcoholBurn]).toEqual(['alcohol / blood * 8', 'blood * con / 400000']);
    expect([species.human.body, species.ogre.body, species.creeper.body]).toEqual([
        [{kind:'blood', count:5000}], [{kind:'blood', count:15000}], [{kind:'ichor', count:2000}]
    ]);
});

test('acid and vinegar are powders dissolved in water, named by how much; acid burns as it did, weak acid less (Maynard, 12-13)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            name = parts => g.liquidName({kind:'liquid', count:hc.Parts.total(parts), parts}),
            acid = g.makeItem('acid', 250);
        g.rollRange = (min, max) => max;
        g.combatRoll = () => 0.99; // (no save)
        return {
            parts:[acid.parts, g.makeItem('vinegar', 100).parts],
            names:[g.itemName(acid), g.liquidDose(acid), name({water:950, acid_powder:50}), name({water:999, acid_powder:1}),
                name({water:990, vinegar_powder:10})],
            // (A roll of immersion, at its most: acid's 4, as before; a twentieth of acid
            // powder, a tenth of that)
            burns:[{water:125, acid_powder:125}, {water:950, acid_powder:50}].map(fluids =>
                Math.round(100 * g.harmParts(c, g.immersionOf(fluids, 1)).total) / 100),
            solutes:['salt_granules', 'acid_powder', 'vinegar_powder'].map(id => [hc.items.get(id).solubility, hc.items.get(id).crust])
        };
    });
    expect(r).toEqual({
        parts:[{water:125, acid_powder:125}, {water:94, vinegar_powder:6}],
        names:['acid', 250, 'acidic water', 'cloudy water', 'sour water'],
        burns:[4, 0.4],
        solutes:[[0.15, 'salt_crust'], [2, 'acid_crust'], [1, 'vinegar_crust']]
    });
});

test('a liquid is named for its one fluid, or by the first name whose formula holds', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, name = (...parts) => {
                const it = g.makeItem(parts[0][0], parts[0][1]);
                for (const [id, ml] of parts.slice(1)) g.mixInto(it, g.makeItem(id, ml));
                return [g.itemName(it), g.liquidDose(it)];
            };
        return {
            water:name(['water', 250]),
            ale:name(['ale', 250]),
            wine:name(['wine', 250]),
            mead:name(['mead', 250]),
            whisky:name(['whisky', 50]),
            brine:name(['salt_water', 250]),
            brackish:name(['brackish_water', 250]),
            watered:name(['water', 200], ['wine', 200]),
            cloudy:name(['water', 990], ['blood', 10]),
            mystery:name(['oil', 100], ['water', 100]),
            aleParts:g.makeItem('ale', 250).parts
        };
    });
    expect(r).toEqual({
        water:['water', 250], ale:['ale', 250], wine:['wine', 250], mead:['mead', 250], whisky:['whisky', 50],
        brine:['salt water', 250], brackish:['brackish water', 250], watered:['watered-down drink', 250],
        cloudy:['cloudy water', 250], mystery:['mystery liquid', 250],
        aleParts:{water:232.5, alcohol:12.5, malt:5}
    });
});

test('what holds a liquid: any mix that doesn\'t have a trait it can\'t withstand; lava mixes with nothing', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, vial = g.makeItem('vial'), pot = g.makeItem('ceramic_vessel'), pouch = g.makeItem('flask'),
            out = [];
        out.push(g.addProblem(vial, g.makeItem('lava', 10)), g.addProblem(pot, g.makeItem('lava', 10)),
            g.addProblem(vial, g.makeItem('ale', 10)), g.addProblem(vial, g.makeItem('salt_granules')));
        g.addItem(pot, g.makeItem('lava', 100));
        out.push(g.addProblem(pot, g.makeItem('water', 10)), g.addProblem(pot, g.makeItem('salt_granules')));
        // (Wine in water: the two together)
        g.addItem(pouch, g.makeItem('water', 100));
        out.push(g.addProblem(pouch, g.makeItem('wine', 100)), g.addItem(pouch, g.makeItem('wine', 100)),
            pouch.inventory.items.length, g.itemName(pouch.inventory.items[0]), pouch.inventory.items[0].count);
        return out;
    });
    expect(r).toEqual(['hot', '', '', 'solid', 'unmixable', 'unmixable', '', '', 1, 'watered-down drink', 200]);
});

test('salt dissolves into what holds a liquid, all that fits, as so much of it; then it\'s salt water', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask'), salt = g.makeItem('salt_granules', 5);
        g.addItem(c, flask);
        g.addItem(c, salt);
        g.addItem(flask, g.makeItem('water', 240));
        c.ap = g.apMax(c);
        const out = [g.moveCount(c, salt.id, flask.id)];
        g.playerTransfer(c, salt.id, flask.id);
        const liquid = flask.inventory.items[0];
        out.push(g.countOf(c, 'salt_granules'), liquid.count, liquid.parts, g.itemName(liquid));
        return out;
    });
    expect(r).toEqual([{count:5, fits:5}, 0, 250, {water:240, salt_granules:10}, 'salt water']);
});

test('some of a liquid poured into something else takes each fluid in its share', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask'), vial = g.makeItem('vial');
        g.addItem(c, flask);
        g.addItem(c, vial);
        g.addItem(flask, g.makeItem('ale', 200));
        const ale = flask.inventory.items[0];
        c.ap = g.apMax(c);
        const out = [g.moveCount(c, ale.id, vial.id)];
        g.playerTransfer(c, ale.id, vial.id);
        out.push(ale.count, ale.parts, vial.inventory.items[0].parts, g.countOf(c, 'alcohol'));
        return out;
    });
    expect(r).toEqual([
        {count:200, fits:50}, 150, {water:139.5, alcohol:7.5, malt:3}, {water:46.5, alcohol:2.5, malt:1}, 10
    ]);
});

test('drinking a liquid does what each of its fluids does for its share; its alcohol goes into the blood', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('canteen');
        g.addItem(c, flask);
        g.addItem(flask, g.makeItem('ale', 500));
        // (Points to spare, so drinking doesn't end the turn, when some alcohol would go)
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        const effects = what => Object.fromEntries(Object.entries(g.consumeEffects(c, g.liquidOf(what, 250)))
                .map(([e, v]) => [e, Math.round(v * 100) / 100])),
            out = [{...g.bloodOf(c).parts}, effects('ale'), effects('whisky').quench];
        out.push(g.playerConsume(c, flask.id), flask.inventory.items[0].count, g.bloodOf(c).parts.alcohol,
            g.bloodAlcohol(c), g.intoxicationOn(c)?.id);
        return out;
    });
    // (Thirst and hunger are full in a new game, so what they gain counts for less: see
    // Needs.consumedGain)
    expect(r[0]).toEqual({blood:5000});
    expect(r[1].satiates).toBeGreaterThan(0);
    expect(r[1].quench).toBeGreaterThan(r[2]);
    expect(r.slice(3)).toEqual([true, 250, 12.5, 0.02, 'tipsy']);
});

test('blood alcohol: tipsy, drunk, smashed, passed out (asleep, and nothing wakes it), alcohol poisoning', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            set = ml => {
                g.bloodOf(c).parts.alcohol = ml;
                g.updateDrink(c);
                return [g.bloodAlcohol(c), g.intoxicationOn(c)?.id ?? null, g.isAsleep(c)];
            };
        out.push(set(5), set(15), set(55), set(72), set(105));
        // Out cold: being hurt, or rested, doesn't wake it; nor does its blood alcohol
        // coming down to drunk (but a rouse could)
        g.breakRest(c);
        g.wake(c);
        out.push(g.isAsleep(c), set(60), g.drinkRousable(c), set(72), g.drinkRousable(c));
        // Down to tipsy, it wakes
        out.push(set(45));
        // Poisoned: it loses HP each turn (see tickBodies), and is out cold
        out.push(set(200));
        const hp = g.hpShown(c);
        g.tickBodies();
        out.push(hp - g.hpShown(c), set(180));
        return out;
    });
    expect(r).toEqual([
        [0.008, null, false], [0.024, 'tipsy', false], [0.088, 'drunk', false], [0.1152, 'smashed', false],
        [0.168, 'passed_out', true],
        true, [0.096, 'passed_out', true], true, [0.1152, 'passed_out', true], false,
        [0.072, 'tipsy', false],
        [0.32, 'alcohol_poisoning', true],
        1, [0.288, 'passed_out', true]
    ]);
});

test('each turn the alcoholBurn rule\'s alcohol goes; a drink effect lasts till its blood alcohol drops below it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), blood = g.bloodOf(c);
        blood.parts.alcohol = 20;
        g.updateDrink(c);
        const burn = g.alcoholBurn(c), out = [burn === 5000 * g.statVars(c).con / 400000, g.intoxicationOn(c).countdown];
        g.tickBodies();
        out.push(Math.round((20 - blood.parts.alcohol) * 1e6) / 1e6 === Math.round(burn * 1e6) / 1e6);
        // (Till it's gone)
        for (let i = 0; i < 1000 && g.intoxicationOn(c); i++) {
            g.tickBodies();
            g.tickEffects();
        }
        // (Not all of it: the last of it is too little to count)
        out.push(g.intoxicationOn(c) ?? null, blood.parts.alcohol > 0 && blood.parts.alcohol < 12.5);
        // Its countdown, then: how long till 0.02% (12.5 ml) at that rate, plus the turn
        return {out, expected:Math.max(2, Math.ceil(7.5 / burn) + 1)};
    });
    expect(r.out[0]).toBe(true);
    expect(r.out[1]).toBe(r.expected);
    expect(r.out.slice(2)).toEqual([true, null, true]);
});

test('alcohol poisoning can kill', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.bloodOf(c).parts.alcohol = 250;
        g.updateDrink(c);
        g.changeHp(c, -(g.hpShown(c) - 1));
        g.tickBodies();
        return [g.pieces.has(c.id), g.bloodOf(c) !== null];
    });
    expect(r).toEqual([false, true]);
});

test('a piece passed out can be roused once its blood alcohol is down to drunk', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const q = g.pieceAt(1, 0);
        g.playerWait();
        g.bloodOf(q).parts.alcohol = 105;
        g.updateDrink(q);
        const out = [g.intoxicationOn(q).id, g.canRouse(c, q)];
        g.bloodOf(q).parts.alcohol = 60;
        g.updateDrink(q);
        c.ap = g.apMax(c);
        out.push(g.intoxicationOn(q).id, g.canRouse(c, q), g.playerRouse(c, q), g.isAsleep(q), g.intoxicationOn(q).id);
        return out;
    });
    expect(r).toEqual(['passed_out', false, 'passed_out', true, true, false, 'drunk']);
});

test('pools and lava pools are sources of their liquids: what will go in a flask, or a ceramic vessel', async ({page}) => {
    await putTerrain(page, 1, 0, 'ground', 'lava_pool');
    await putTerrain(page, 0, 1, 'ground', 'brine_pool');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask'), pot = g.makeItem('ceramic_vessel'), out = [];
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        g.addItem(c, flask);
        g.addItem(c, pot);
        out.push(g.fluidSources(c).map(s => g.liquidName(g.liquidOfShares(s.shares, 1))).sort(), g.drinkProblem(c, 'source:1,0'),
            g.drinkProblem(c, 'source:0,1'));
        out.push(g.playerFill(c, flask.id), g.itemName(flask.inventory.items[0]), g.countOf(flask, 'water'));
        c.ap = g.apMax(c);
        // (The vessel fills from the first source in reach whose liquid it could take:
        // the lava, next to it that way first)
        out.push(g.playerFill(c, pot.id), g.itemName(pot.inventory.items[0]));
        return out;
    });
    // (Lava can be drunk now, as it hurts: see items.json5, hurts)
    expect(r).toEqual([['lava', 'salt water'], '', '', true, 'salt water', 241.25, true, 'lava']);
});

test('drinking and filling take what lies on the cell, till there\'s too little to be a source', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            flask = g.makeItem('flask'), other = g.makeItem('flask'),
            water = () => g.mixAt(1, 0).water;
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        g.addItem(c, flask);
        g.addItem(c, other);
        // (12 mm: a puddle on stone, wet floor, and a source)
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{water:12000}}));
        out.push(g.surfaceAt(1, 0).id, g.playerFill(c, flask.id), water());
        const dose = g.sourceDrink(c, 'source:1,0').count;
        out.push(g.playerDrink(c, 'source:1,0'), 11750 - water() === dose);
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{water:10100}}));
        out.push(g.playerFill(c, other.id), water(), g.fluidSources(c).length, g.drinkProblem(c, 'source:1,0'));
        return out;
    });
    // (Under 10 mm, 10,000 mL, it isn't a source.)
    expect(r).toEqual(['wet_floor', true, 11750, true, true, true, 9850, 0, 'nowhere']);
});

test('with more than one source in reach, a flask fills from the one chosen', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask'), out = [];
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        g.addItem(c, flask);
        g.gameMap.terrain.set(g.key(0, 0), g.makeGround(0, 0, 'brine_pool'));
        g.gameMap.terrain.set(g.key(1, 0), g.makeGround(1, 0, 'pool'));
        const brine = {...g.mixAt(0, 0)};
        out.push(g.fillSources(c, flask.id).map(s => s.ref), g.fillProblem(c, flask.id, 'source:1,0'),
            g.fillProblem(c, flask.id, 'source:2,0'));
        out.push(g.playerFill(c, flask.id, 'source:1,0'), g.itemName(flask.inventory.items[0]), g.mixAt(1, 0).water,
            JSON.stringify(g.mixAt(0, 0)) === JSON.stringify(brine));
        return out;
    });
    // (Its own cell's first; there's none two cells off.)
    expect(r).toEqual([['source:0,0', 'source:1,0'], '', 'dry', true, 'water', 399750, true]);
});

test('pouring a flask out puts what\'s in it on a cell, its own or one next to it: on dirt, mud', async ({page}) => {
    await putTerrain(page, 1, 0, 'wall', 'stone_wall');
    await putTerrain(page, -1, 0, 'hole', 'pit');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            canteen = g.makeItem('canteen'), pot = g.makeItem('ceramic_vessel'), flask = g.makeItem('flask'),
            cells = list => list.map(q => q.x + ',' + q.y);
        g.gameMap.rules.apPool = '10';
        g.gameMap.rules.pourCost = '0.5';
        c.ap = g.apMax(c);
        for (const it of [canteen, pot, flask]) g.addItem(c, it);
        g.addItem(canteen, g.makeLiquid('water', 1000));
        g.addItem(pot, g.makeLiquid('lava', 500));
        g.addItem(flask, g.makeLiquid('water', 250));
        g.gameMap.terrain.set(g.key(0, 0), g.makeTerrain(0, 0, {solid:'earth'}));
        const ap = c.ap;
        // (Not the wall east, nor two cells off)
        out.push(cells(g.pourTargets(c, canteen.id)), g.pourProblem(c, canteen.id, 1, 0),
            g.pourProblem(c, canteen.id, 2, 0));
        out.push(g.surfaceAt(0, 0).id, g.playerPour(c, canteen.id, 0, 0));
        out.push(canteen.inventory.items.length, g.mixAt(0, 0), g.surfaceAt(0, 0).id, (ap - c.ap) / hc.AP_UNIT);
        out.push(g.pourProblem(c, canteen.id), g.playerPour(c, canteen.id, 0, 0));
        // Lava mixes with none: not on the mud, but on bare stone (or into the pit).
        out.push(g.pourProblem(c, pot.id, 0, 0), cells(g.pourTargets(c, pot.id)));
        // Into a hole: it holds it, as open ground does.
        out.push(g.playerPour(c, flask.id, -1, 0), g.mixAt(-1, 0), g.isHoleRecord(g.terrainAt(-1, 0)));
        return out;
    });
    // (A liter on a square meter is a millimeter: mud's least.)
    expect(r).toEqual([
        ['0,0', '1,-1', '0,1', '-1,1', '-1,0', '0,-1'], 'nowhere', 'nowhere',
        'dirt_floor', true, 0, {water:1000}, 'mud', 0.5, 'empty', false,
        'unmixable', ['1,-1', '0,1', '-1,1', '-1,0', '0,-1'],
        true, {water:250}, true
    ]);
});

test('a creeper\'s ichor makes a puddle, once there\'s enough of it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            creeper = g.addPiece('core', 'enemy', 2, 0, null, 'creeper');
        g.damage(creeper, 1000, c);
        out.push(g.pieces.has(creeper.id), g.mixAt(2, 0), g.surfaceAt(2, 0).id);
        g.addToMix(3, 0, {ichor:400});
        out.push(g.surfaceAt(3, 0).id);
        g.addToMix(3, 0, {ichor:100});
        out.push(g.surfaceAt(3, 0).id);
        // (Before a bloodstain)
        g.addToMix(2, 0, {blood:500});
        out.push(g.surfaceAt(2, 0).id);
        return out;
    });
    // (A creeper killed loses 0.4 of its 2 L of ichor: 0.8 mm, over the half a millimeter a
    // puddle takes.)
    expect(r).toEqual([false, {ichor:800}, 'ichor_puddle', 'stone_floor', 'ichor_puddle', 'ichor_puddle']);
});

test('the Inventory dialog asks where a flask is to fill from, if there\'s a choice, and pours it', async ({page}) => {
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask');
        g.gameMap.rules.apPool = '10';
        g.gameMap.rules.fillCost = '0.5';
        g.gameMap.rules.pourCost = '0.5';
        c.ap = g.apMax(c);
        c.inventory.items.length = 0;
        g.addItem(c, flask);
        flask.expanded = true;
        g.gameMap.terrain.set(g.key(1, 0), g.makeGround(1, 0, 'pool'));
        g.gameMap.terrain.set(g.key(-1, 0), g.makeGround(-1, 0, 'stream'));
        return flask.id;
    });
    await page.keyboard.press('i');
    const btn = (attrs, action) => page.locator(`[${attrs}][data-action="${action}"]`),
        asking = page.getByText(T('inv-filling', 'flask'));
    // Fill asks which (Esc doesn't fill it); each source has a Fill, in place of its Drink.
    await btn(`data-item="${id}"`, 'fill').click();
    await expect(asking).toBeVisible();
    await expect(btn('data-holder="source:-1,0"', 'fill'))
        .toHaveAttribute('title', T('tip-fill-from', 'flask', 'Stream (west)', 0.5));
    await expect(btn('data-holder="source:1,0"', 'drink')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(asking).toHaveCount(0);
    await btn(`data-item="${id}"`, 'fill').click();
    await btn('data-holder="source:1,0"', 'fill').click();
    await expect(page.getByText('0.25 L water')).toBeVisible();
    // Pour asks where; Onto the ground, where on the board: the dialog goes; Esc leaves it.
    const pouring = page.getByText(T('status-pour', 'flask')), ground = page.locator('[data-action="pourGround"]');
    await expect(btn(`data-item="${id}"`, 'pour')).toHaveAttribute('title', T('tip-pour', 'flask', 0.5));
    await btn(`data-item="${id}"`, 'pour').click();
    await ground.click();
    await expect(pouring).toBeVisible();
    await expect(page.getByText('0.25 L water')).toBeHidden();
    await page.keyboard.press('Escape');
    await expect(pouring).toHaveCount(0);
    await page.keyboard.press('i');
    await btn(`data-item="${id}"`, 'pour').click();
    await ground.click();
    await page.evaluate(() => hc.app.centerOn(false));
    await page.mouse.click(...await cellOnPage(page, 0, 1));
    await expect(pouring).toHaveCount(0);
    expect(await page.evaluate(() => [hc.app.game.mixAt(1, 0).water, hc.app.game.mixAt(0, 1),
        hc.app.game.getPlayerCore().inventory.items[0].inventory.items.length]))
        .toEqual([399750, {water:250}, 0]);
});

test('Pour: into another flask, as a transfer (as much as fits), or onto the ground', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            canteen = g.makeItem('canteen'), flask = g.makeItem('flask'), pouch = g.makeItem('belt_pouch');
        g.gameMap.rules.apPool = '10';
        g.gameMap.rules.pourCost = '0.5';
        g.gameMap.rules.transferCost = '0.25';
        c.ap = g.apMax(c);
        c.inventory.items.length = 0;
        g.addItem(canteen, g.makeItem('water', 900), true);
        for (const it of [canteen, flask, pouch]) g.addItem(c, it, true);
        canteen.expanded = flask.expanded = true;
        return {canteen:canteen.id, flask:flask.id, pouch:pouch.id};
    });
    // (The model: into a flask, not into itself, nor into what doesn't hold fluids, nor
    // from what's empty)
    const r = await page.evaluate(({canteen, flask, pouch}) => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.pourIntoProblem(c, canteen, flask), g.pourIntoProblem(c, canteen, canteen), g.pourIntoProblem(c, canteen, pouch),
            g.pourIntoProblem(c, flask, canteen), g.pourIntoTargets(c, canteen).map(f => f.id === flask)];
    }, ids);
    expect(r).toEqual(['', 'there', 'fluid', 'empty', [true]]);
    await page.keyboard.press('i');
    const btn = (attrs, action) => page.locator(`[${attrs}][data-action="${action}"]`),
        asking = page.getByText(T('inv-pouring', 'canteen'));
    // Pour asks: into the flask (its Here), Here on the ground, or Onto the ground; Esc doesn't
    // pour it
    await btn(`data-item="${ids.canteen}"`, 'pour').click();
    await expect(asking).toBeVisible();
    await expect(btn(`data-item="${ids.flask}"`, 'here')).toHaveAttribute('title', T('tip-pour-into', 'canteen', 'flask', 0.25));
    await expect(btn(`data-item="${ids.canteen}"`, 'pour')).toHaveCount(0);
    await expect(btn(`data-item="${ids.canteen}"`, 'here')).toHaveCount(0);
    await expect(btn(`data-item="${ids.pouch}"`, 'here')).toHaveCount(0);
    await expect(page.locator('[data-action="pourGround"]')).toHaveAttribute('title', T('tip-pour-ground', 'canteen', 0.5));
    await page.keyboard.press('Escape');
    await expect(asking).toHaveCount(0);
    await btn(`data-item="${ids.canteen}"`, 'pour').click();
    await btn(`data-item="${ids.flask}"`, 'here').click();
    await expect(asking).toHaveCount(0);
    expect(await page.evaluate(({canteen, flask}) => {
        const g = hc.app.game, c = g.getPlayerCore(), of = id => g.liquidIn(g.findItem(c, id).item)?.count;
        return [of(canteen), of(flask), c.ap];
    }, ids)).toEqual([650, 250, 975]);
    // Here, on the ground under the piece or next to it, empty too (the flask full: nowhere
    // to pour into, but still asking where): poured out there at once
    await btn(`data-item="${ids.canteen}"`, 'pour').click();
    await expect(asking).toBeVisible();
    await expect(btn(`data-item="${ids.flask}"`, 'here')).toHaveAttribute('title', T('inv-why-volume'));
    await expect(btn('data-holder="ground"', 'here')).toHaveAttribute('title', T('tip-pour-here', 'canteen', 0.5));
    await expect(page.locator('[data-holder^="near:"][data-action="here"]')).toHaveCount(6);
    await btn('data-holder="near:1,0"', 'here').click();
    await expect(asking).toHaveCount(0);
    expect(await page.evaluate(({canteen}) => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.liquidIn(g.findItem(c, canteen).item)?.count ?? 0, g.mixAt(1, 0), c.ap];
    }, ids)).toEqual([0, {water:650}, 925]);
    // Onto the ground: where, on the board, as before
    await page.evaluate(({canteen}) => {
        const g = hc.app.game;
        g.addItem(g.findItem(g.getPlayerCore(), canteen).item, g.makeItem('water', 100), true);
    }, ids);
    await page.keyboard.press('i');
    await page.keyboard.press('i');
    await btn(`data-item="${ids.canteen}"`, 'pour').click();
    await page.locator('[data-action="pourGround"]').click();
    await expect(page.getByText(T('status-pour', 'canteen'))).toBeVisible();
});

test('Pour from a flask in a chest: Here on any cell it could pour on, the chest\'s too', async ({page}) => {
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), canteen = g.makeItem('canteen'),
            chest = g.makeFixture(1, 0, 'chest', () => 0, 'feature');
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        chest.revealedAt = g.turn;
        chest.state.open = true;
        g.gameMap.fixtures.set(g.key(1, 0), chest);
        g.addItem(canteen, g.makeItem('water', 500), true);
        g.addItem(chest, canteen, true);
        return canteen.id;
    });
    await page.keyboard.press('i');
    await page.locator(`[data-item="${id}"][data-action="pour"]`).click();
    // (The ground under the piece, then round it in order: the chest's, east, where nothing
    // can be put, too)
    expect(await page.locator('[data-action="here"]').evaluateAll(es => es.map(e => e.dataset.holder)))
        .toEqual(['ground', 'near:1,-1', 'near:1,0', 'near:0,1', 'near:-1,1', 'near:-1,0', 'near:0,-1']);
    await page.locator('[data-holder="near:1,0"][data-action="here"]').click();
    expect(await page.evaluate(id => {
        const g = hc.app.game;
        return [g.mixAt(1, 0), g.liquidIn(g.findItem(g.fixtureAt(1, 0), id).item) ?? null];
    }, id)).toEqual([{water:500}, null]);
});

test('what\'s spilled on a cell is in its section of the Inventory, under its title, before what lies there: one section a cell', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory.items.length = 0;
        g.addItem(c, g.makeItem('rag'), true);
        g.addItem(g.groundAt(1, 0, true), g.makeItem('dagger'), true);
        g.addToMix(1, 0, {blood:200});     // (a film: only to soak a rag in)
        g.addToMix(0, 1, {blood:200});     // (nothing lies there)
        g.gameMap.terrain.set(g.key(-1, 0), g.makeGround(-1, 0, 'stream'));
    });
    await page.keyboard.press('i');
    const title = dir => page.getByText(T('inv-fixture-near', T('inv-ground'), T('dir-' + dir)), {exact:true}),
        film = T('inv-source-named', 'Bloodstain', T('inv-source-shallow', 'blood'));
    // Each cell once; what's spilled under its title, then the grid (its headings), then
    // what lies there
    for (const dir of [1, 2, 4]) await expect(title(dir)).toHaveCount(1);
    await expect(page.getByText(film, {exact:true})).toHaveCount(2);
    const east = await title(1).boundingBox(),
        note = await page.getByText(film, {exact:true}).first().boundingBox(),
        dagger = await page.getByText('dagger', {exact:true}).boundingBox();
    expect(note.y).toBeGreaterThan(east.y);
    expect(dagger.y).toBeGreaterThan(note.y);
    // (Its Drink or Soak in its heading, as before)
    await expect(page.locator('[data-holder="source:-1,0"][data-action="drink"]')).toHaveCount(1);
    await expect(page.getByText(T('inv-nothing'), {exact:true})).toHaveCount(1); // (only under the piece)
});

test('a wound bleeds onto the cell (its alcohol too); healing makes the blood back, up to whole', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            round = parts => Object.fromEntries(Object.entries(parts).map(([f, v]) => [f, Math.round(v * 100) / 100]));
        g.gameMap.rules.bloodLoss = 'hp * 200';
        g.bloodOf(c).parts.alcohol = 50;
        const bac = g.bloodAlcohol(c), max = g.maxHpOf(c);
        g.damage(c, 1, null);
        out.push(max, round(g.bloodOf(c).parts), round(g.mixAt(0, 0)), g.surfaceAt(0, 0).id,
            Math.abs(g.bloodAlcohol(c) - bac) < 1e-9);
        g.heal(c, 10);
        out.push(g.hpOf(c) === max, round(g.bloodOf(c).parts));
        // A killing blow bleeds for the HP it had (1.5), no more; what's left goes with its
        // remains.
        g.setHp(c, 1.5);
        g.damage(c, 1000, null);
        const corpse = g.groundAt(0, 0)?.inventory.items.find(it => it.body);
        out.push(g.pieces.has(c.id), round(corpse.body.inventory.items[0].parts), round(g.mixAt(0, 0)));
        return out;
    });
    // 200 mL of the 5050, in their shares (0.2 mm of blood: a stain); healing the HP back
    // would make 200 back, but only 198.02 more makes it whole (the alcohol isn't made
    // back); then 300 of the 5048.02.
    expect(r).toEqual([
        2, {blood:4801.98, alcohol:48.02}, {blood:198.02, alcohol:1.98}, 'bloodstain', true,
        true, {blood:5000, alcohol:48.02},
        false, {blood:4702.85, alcohol:45.17}, {blood:495.17, alcohol:4.83}
    ]);
});

test('a piece\'s body is its own: its blood, saved with it, and left in its remains', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [{...g.bloodOf(c).parts}, g.countOf(c, 'blood')];
        g.bloodOf(c).parts.alcohol = 10;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const again = g.getPlayerCore();
        out.push(g.bloodOf(again).parts);
        g.changeHp(again, -1000);
        const corpse = g.groundAt(again.x, again.y)?.inventory.items.find(it => it.body);
        out.push(corpse?.body.inventory.items[0].parts.blood);
        return out;
    });
    expect(r).toEqual([{blood:5000}, 0, {blood:5000, alcohol:10}, 5000]);
});
