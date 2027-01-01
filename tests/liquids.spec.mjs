import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, readData, T, pick, verbBtn, endBtn, pointAtEnd, said, saidText, sayClosed, pourAll, atOnce, hexBtn} from './helpers.mjs';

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
    // (In a blood sac, Maynard, 12-15: in the doll's "body_fluid", holding only blood, ichor or acid)
    const sac = (kind, count) => [{kind:'body_fluid', contents:[{kind, count}]}];
    expect([species.human.body, species.ogre.body, species.creeper.body]).toEqual([sac('blood', 5000), sac('blood', 15000), sac('ichor', 2000)]);
    expect(items.body_fluid.inventory).toEqual({capacity:1, volume:100000, volumeFactor:0, fluids:true, only:['blood', 'ichor', 'acid']});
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
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{water:900}}));
        out.push(g.drinkProblem(c, 'source:1,0'));
        return out;
    });
    // (Under 10 mm, 10,000 mL, it isn't one to fill from; under 1, nor to drink from.)
    expect(r).toEqual(['wet_floor', true, 11750, true, true, true, 9850, 0, '', 'nowhere']);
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
        out.push(g.fluidSources(c).map(s => s.ref).filter(ref => !g.fillProblem(c, flask.id, ref)), g.fillProblem(c, flask.id, 'source:1,0'),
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
            // (The cells it could be poured on)
            onto = it => g.cellsAround(c, 'down').filter(q => !g.pourProblem(c, it.id, q.x, q.y)).map(q => q.x + ',' + q.y);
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
        out.push(onto(canteen), g.pourProblem(c, canteen.id, 1, 0),
            g.pourProblem(c, canteen.id, 2, 0));
        out.push(g.surfaceAt(0, 0).id, g.playerPour(c, canteen.id, 0, 0));
        out.push(canteen.inventory.items.length, g.mixAt(0, 0), g.surfaceAt(0, 0).id, (ap - c.ap) / hc.AP_UNIT);
        out.push(g.pourProblem(c, canteen.id), g.playerPour(c, canteen.id, 0, 0));
        // Lava, on the mud too (what's wet of it boils away)
        out.push(g.pourProblem(c, pot.id, 0, 0), onto(pot));
        // Into a hole: it holds it, as open ground does.
        out.push(g.playerPour(c, flask.id, -1, 0), g.mixAt(-1, 0), g.isHoleRecord(g.terrainAt(-1, 0)));
        return out;
    });
    // (A liter on a square meter is a millimeter: mud's least.)
    expect(r).toEqual([
        ['0,0', '1,-1', '0,1', '-1,1', '-1,0', '0,-1'], 'nowhere', 'nowhere',
        'dirt_floor', true, 0, {water:1000}, 'mud', 0.5, 'empty', false,
        // (On lava, it goes, and boils away: Maynard, 12-23, see gases.spec)
        '', ['0,0', '1,-1', '0,1', '-1,1', '-1,0', '0,-1'],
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

test('the Inventory fills a flask from what\'s chosen, a button on each source, and pours it out where it\'s chosen (Maynard, 12-19)', async ({page}) => {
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
    await pick(page, id);
    const water = page.locator('.hc-rag-lrow[data-side="a"]', {hasText:'0.25 L water'});
    // Nothing being done, the sentence says what to do
    await sayClosed(page);
    // Fill: begun from what's filled, its sentence lacking what from; each source's hex
    // outlined (clicked, it's chosen: Maynard, 12-22), a button on its row (pointed at, the sentence as it would be, and what it
    // costs); Esc doesn't fill it
    await hexBtn(page, 4).click();
    await verbBtn(page, 'fill').click();
    await expect(said(page)).toContainText('Fill your flask with [something].');
    await expect(verbBtn(page, 'fill')).toHaveClass(/lit/);
    await expect(endBtn(page, 'cell:-1,0')).toHaveText(T('btn-end-fill-src'));
    await pointAtEnd(page, 'cell:-1,0');
    await expect(said(page)).toContainText('Fill your flask with 0.25 L of water from the stream west of you.');
    await expect(said(page)).toContainText(T('say-cost', 0.5));
    await page.keyboard.press('Escape');
    await sayClosed(page);
    await expect(endBtn(page, 'cell:-1,0')).toHaveCount(0);
    // (Chosen, it's done at once: see hc.cfg.ACT_AT_ONCE)
    await verbBtn(page, 'fill').click();
    await hexBtn(page, 1).click();
    await expect(water).toBeVisible();
    await sayClosed(page);
    // Pour: begun from what's poured, lacking where; again, it stops
    await expect(verbBtn(page, 'pour')).toHaveAttribute('title', T('tip-verb-pour-src', 'flask'));
    await verbBtn(page, 'pour').click();
    await expect(said(page)).toContainText('Pour 0.25 L of water from your flask into or onto [somewhere].');
    await verbBtn(page, 'pour').click();
    await sayClosed(page);
    await expect(water).toBeVisible();
    // (South-east, (0, 1): its ground, by its row's button)
    await hexBtn(page, 2).click();
    await verbBtn(page, 'pour').click();
    await expect(endBtn(page, 'cell:0,1')).toHaveText(T('btn-end-pour-tgt-cell'));
    await endBtn(page, 'cell:0,1').click();
    await pourAll(page);
    await expect(water).toBeHidden();
    expect(await page.evaluate(() => [hc.app.game.mixAt(1, 0).water, hc.app.game.mixAt(0, 1),
        hc.app.game.getPlayerCore().inventory.items[0].inventory.items.length]))
        .toEqual([399750, {water:250}, 0]);
});

test('Pour: into another flask, as a transfer (as much as fits), or onto the ground; not at once, how much can be changed', async ({page}) => {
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
            g.pourIntoProblem(c, flask, canteen)];
    }, ids);
    expect(r).toEqual(['', 'there', 'fluid', 'empty']);
    await page.keyboard.press('i');
    await pick(page, ids.canteen);
    const pour = verbBtn(page, 'pour');
    // Pour: a button on the flask (not on itself, nor on the pouch), and on the ground of
    // the hex that's shown; pointed at, what it would do; Esc doesn't pour it
    await pour.click();
    await expect(endBtn(page, ids.flask)).toHaveText(T('btn-end-pour-tgt'));
    await expect(endBtn(page, ids.canteen)).toHaveCount(0);
    await expect(endBtn(page, ids.pouch)).toHaveCount(0);
    await expect(endBtn(page, 'cell:0,0')).toHaveText(T('btn-end-pour-tgt-cell'));
    await pointAtEnd(page, ids.flask);
    await expect(said(page)).toContainText('Pour 0.25 L of water from your canteen into your flask.');
    await expect(said(page)).toContainText(T('say-cost', 0.25));
    await page.keyboard.press('Escape');
    await sayClosed(page);
    await pour.click();
    await endBtn(page, ids.flask).click();
    await pourAll(page);
    expect(await page.evaluate(({canteen, flask}) => {
        const g = hc.app.game, c = g.getPlayerCore(), of = id => g.liquidIn(g.findItem(c, id).item)?.count;
        return [of(canteen), of(flask), c.ap];
    }, ids)).toEqual([650, 250, 975]);
    // The flask full: its button's off, and says why; clicked, nothing. The ground of
    // another hex: poured out there
    await pour.click();
    await expect(endBtn(page, ids.flask)).toHaveClass(/disabled/);
    await expect(endBtn(page, ids.flask)).toHaveAttribute('title', T('inv-why-volume'));
    await endBtn(page, ids.flask).click({force:true});
    await expect(said(page)).toContainText('[somewhere]');
    await hexBtn(page, 1).hover();
    await expect(said(page)).toContainText('Pour 0.65 L of water from your canteen onto the ground east of you.');
    await expect(said(page)).toContainText(T('say-cost', 0.5));
    await hexBtn(page, 1).click();
    await pourAll(page);
    expect(await page.evaluate(({canteen}) => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.liquidIn(g.findItem(c, canteen).item)?.count ?? 0, g.mixAt(1, 0), c.ap];
    }, ids)).toEqual([0, {water:650}, 925]);
    // Not at once (a preference, in Settings): whole, it waits for Do it; how much,
    // clicked, can be changed
    await page.evaluate(({canteen}) => {
        const g = hc.app.game;
        g.addItem(g.findItem(g.getPlayerCore(), canteen).item, g.makeItem('water', 100), true);
    }, ids);
    await page.keyboard.press('i');
    await page.keyboard.press('i');
    await pick(page, ids.canteen);
    await atOnce(page, false);
    expect(await page.evaluate(() => hc.cfg.ACT_AT_ONCE)).toBe(false);
    await pour.click();
    await hexBtn(page, -1).click();
    const doIt = page.locator('[data-say="do"]');
    await expect(doIt).toHaveText(T('btn-say-do', 0.5));
    // (How much, in mL, in the words: Maynard, 12-20)
    await expect.poll(() => saidText(page)).toContain('Pour 100 mL of water from your canteen onto the ground under you.');
    await page.locator('[data-say="ml"]').fill('40');
    await expect.poll(() => saidText(page)).toContain('Pour 40 mL of water from your canteen onto the ground under you.');
    // (An end, clicked: chosen again)
    await page.locator('[data-say="clear"][data-role="tgt"]').click();
    await expect(said(page)).toContainText('[somewhere]');
    await endBtn(page, 'cell:0,0').click();
    await page.locator('[data-say="ml"]').fill('40');
    await doIt.click();
    await sayClosed(page);
    expect(await page.evaluate(({canteen}) => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [g.liquidIn(g.findItem(c, canteen).item)?.count, g.mixAt(0, 0)];
    }, ids)).toEqual([60, {water:40}]);
});

test('Pour from a flask in a chest: onto the ground of any cell it could pour on, the chest\'s too', async ({page}) => {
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
    await pick(page, id);
    await verbBtn(page, 'pour', 'hex-item').click();
    await expect(said(page)).toContainText('Pour 0.5 L of water from the canteen in the chest east of you into or onto [somewhere].');
    // (Every cell round it, its own and the chest's, east, where nothing can be put, too)
    expect(await page.evaluate(() => [...document.querySelector('.hc-rag').model._ends.map]
        .filter(([key, end]) => key.startsWith('cell:') && end.ok).map(([key]) => key)))
        .toEqual(['cell:0,0', 'cell:1,-1', 'cell:1,0', 'cell:0,1', 'cell:-1,1', 'cell:-1,0', 'cell:0,-1']);
    await endBtn(page, 'cell:1,0').click();
    await pourAll(page);
    expect(await page.evaluate(id => {
        const g = hc.app.game;
        return [g.mixAt(1, 0), g.liquidIn(g.findItem(g.fixtureAt(1, 0), id).item) ?? null];
    }, id)).toEqual([{water:500}, null]);
});

test('what\'s spilled on a cell is in its hex\'s section of the Inventory, under its title (Maynard, 12-20: its cell\'s row, "Ground (east)"), before what lies there: one section a cell', async ({page}) => {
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
    // (Named for what's spilled there: Maynard, 12-20, its cell's row, in place of the
    // ground's title)
    const title = dir => page.getByText(T('inv-fixture-near', 'Bloodstain', T('dir-' + dir)), {exact:true}),
        film = page.getByText(T('inv-source-named', 'Bloodstain', T('inv-source-film', 'blood')), {exact:true}),
        hex = dir => page.locator(`[data-hex="${dir}"]`).click();
    // Each cell's, once, on its hex: what's spilled under its title, then the grid (its
    // headings), then what lies there
    await hex(1);
    await expect(title(1)).toHaveCount(1);
    await expect(film).toHaveCount(1);
    const east = await title(1).boundingBox(), note = await film.boundingBox(),
        dagger = await page.locator('.hc-rag-lrow[data-side="b"]', {hasText:'dagger'}).boundingBox();
    expect(note.y).toBeGreaterThan(east.y);
    expect(dagger.y).toBeGreaterThan(note.y);
    // (Nothing lies there: no rows, nor "Nothing", only what's spilled)
    await hex(2);
    await expect(title(2)).toHaveCount(1);
    await expect(film).toHaveCount(1);
    // (The Inventory's: Maynard, 12-18, the sheet's Character, hidden, says it has nothing equipped)
    await expect(page.locator('.hc-rag').getByText(T('inv-nothing'), {exact:true})).toHaveCount(0);
    // (Its cell itself the first row there, Maynard, 12-19: the stream, selected, nothing
    // else being there; Drink on its card)
    await hex(4);
    await expect(page.getByText(T('inv-fixture-near', 'Stream', T('dir-4')), {exact:true})).toHaveCount(1);
    await expect(page.locator('.hc-rag-lrow.cell.sel[data-side="b"]')).toContainText('Stream');
    await expect(verbBtn(page, 'drink', 'hex-item')).toHaveCount(1);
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
        out.push(g.pieces.has(c.id), round(g.liquidIn(corpse.body.inventory.items.find(it => it.kind === 'body_fluid')).parts), round(g.mixAt(0, 0)));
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

test('a piece\'s body is its own: its blood, in its blood sac (Maynard, 12-15), saved with it, and left in its remains', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), sac = g.bloodSacOf(c),
            out = [{...g.bloodOf(c).parts}, g.countOf(c, 'blood'), sac.kind, sac.at, sac.full,
                // (Only blood, or ichor, goes in it: a liquid by its main fluid; blood with a
                // little alcohol in it is blood)
                ['blood', 'ichor', 'water'].map(f => g.addProblem({...sac, inventory:{items:[]}}, g.makeLiquid(f, 10))),
                g.addProblem({...sac, inventory:{items:[]}}, {...g.makeLiquid('blood', 10), parts:{blood:9, alcohol:1}})];
        g.bloodOf(c).parts.alcohol = 10;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const again = g.getPlayerCore();
        out.push(g.bloodOf(again).parts);
        g.changeHp(again, -1000);
        const corpse = g.groundAt(again.x, again.y)?.inventory.items.find(it => it.body);
        out.push(g.liquidIn(corpse?.body.inventory.items.find(it => it.kind === 'body_fluid')).parts.blood);
        return out;
    });
    expect(r).toEqual([{blood:5000}, 0, 'body_fluid', ['doll|body_fluid|0'], {blood:5000}, ['', '', 'kind'], '', {blood:5000, alcohol:10}, 5000]);
});

test('a liquid dragged onto another goes into the flask that holds it (Maynard, 12-20), how much in mL', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), canteen = g.makeItem('canteen'), flask = g.makeItem('flask'),
            water = g.makeItem('water', 900), more = g.makeItem('water', 100);
        g.gameMap.rules.apPool = '10';
        g.gameMap.rules.transferCost = '0.25';
        c.ap = g.apMax(c);
        c.inventory.items.length = 0;
        g.addItem(canteen, water, true);
        g.addItem(flask, more, true);
        for (const it of [canteen, flask]) g.addItem(c, it, true);
        canteen.expanded = flask.expanded = true;
        return {canteen:canteen.id, flask:flask.id, water:water.id, more:more.id};
    });
    const row = id => page.locator(`.hc-rag-lrow[data-item="${id}"]`),
        of = id => page.evaluate(id => hc.app.game.liquidIn(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item)?.count, id);
    await page.keyboard.press('i');
    // (The flask's water a target, its flask's: the canteen's water too)
    await expect(row(ids.more)).toHaveAttribute('data-drop', 'item:' + ids.flask);
    await expect(row(ids.water)).toHaveAttribute('data-drop', 'item:' + ids.canteen);
    const a = await row(ids.water).boundingBox(), b = await row(ids.more).boundingBox();
    await page.mouse.move(a.x + 60, a.y + a.height / 2);
    await page.mouse.down();
    await page.mouse.move(a.x + 70, a.y + a.height / 2 + 10, {steps:3});
    await page.mouse.move(b.x + 60, b.y + b.height / 2, {steps:6});
    await expect(page.locator('.hc-rag-tip')).toContainText(T('rag-tip', T('rag-to-put', '0.9 L water', 'in the flask'), 0.25));
    await page.mouse.up();
    // (How much, asked: as much as fits, in mL; 100 of it, then Enter)
    const field = page.locator('[data-say="ml"]');
    await expect(field).toHaveValue('150');
    await expect.poll(() => saidText(page)).toBe('Put 150 mL of the water in your canteen into your flask.');
    await field.fill('100');
    await field.press('Enter');
    await expect.poll(() => of(ids.flask)).toBe(200);
    expect(await of(ids.canteen)).toBe(800);
});

test('salt water leaves you thirstier, as it says (Maynard, 12-29: it had come to quench a little), whatever there is of it', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), water = g.makeItem('water', 250), salt = g.makeItem('salt_water', 250);
        return [10, 50, 90].map(level => {
            g.setNeed(c, 'thirst', g.needBounds(c, 'thirst').max * level / 100);
            return [g.consumeEffects(c, water).quench, g.consumeEffects(c, salt).quench, g.consumeEffects(c, salt, 20).quench];
        });
    });
    for (const [water, salt, sip] of r) {
        expect(water).toBeGreaterThan(0);
        expect(salt).toBeLessThan(0);
        expect(sip).toBeLessThan(0);
    }
});
