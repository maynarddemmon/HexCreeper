import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTile, readData} from './helpers.mjs';

/*  Liquids: what holds which (a fluid's traits, a container's withstands), what mixes
    (fluidMixes: see js/hc/model/Items.js), pools and lava to fill from, and drink (the
    intoxication effects: see js/hc/model/Effects.js). */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('the data: the liquids, what they mix into, the drink effects and the salt', () => {
    const {items, fluidMixes} = readData('items.json5', {real:true}),
        {materials, solids, holes, floors} = readData('environs.json5', {real:true}),
        {effects, rules} = readData('rules.json5', {real:true});
    for (const id of ['water', 'salt_water', 'brackish_water', 'blood', 'oil', 'slime', 'wine', 'ale', 'mead', 'whisky',
        'lava', 'honey', 'vinegar', 'milk', 'sap', 'tar', 'fat', 'ichor', 'quicksilver']) {
        expect(items[id]?.fluid, id).toBe(true);
    }
    expect(items.lava.traits).toEqual(['hot']);
    expect(items.vial.inventory).toMatchObject({fluids:true, volume:50});
    expect(items.vial.inventory.withstands).toBeUndefined();
    expect(items.ceramic_vessel.inventory.withstands).toEqual(['hot']);
    for (const {mix, into} of fluidMixes) {
        for (const id of [...mix, into]) expect(items[id], id).toBeTruthy();
        expect(items[into].fluid).toBe(true);
    }
    for (const id of ['wine', 'ale', 'mead', 'whisky']) expect(items[id].intoxicates, id).toBe('tipsy');
    expect([effects.tipsy.worse, effects.drunk.worse, effects.smashed.worse]).toEqual(['drunk', 'smashed', 'passed_out']);
    expect([effects.drunk.wearsInto, effects.smashed.wearsInto, effects.passed_out.wearsInto]).toEqual(['tipsy', 'drunk', 'tipsy']);
    expect(effects.passed_out.sleeps).toBe(true);
    expect(rules.intoxicationTurns).toBe('100 - con');
    expect(materials.halite.debris.map(d => d.kind)).toEqual(['salt_crystal', 'salt_granules']);
    expect([solids.halite_wall.composition, solids.salt_formation.composition]).toEqual(['halite', 'halite']);
    expect(holes.lava_pool.fluid).toBe('lava');
    for (const id of ['brine_pool', 'brackish_pool', 'blood_pool', 'oil_pool', 'slime_pool', 'tar_pool']) {
        expect(floors[id].extends, id).toBe('pool');
        expect(items[floors[id].fluid]?.fluid, id).toBe(true);
    }
});

test('a vial holds any liquid but lava; a ceramic vessel holds lava too; one liquid at a time', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, vial = g.makeItem('vial'), pot = g.makeItem('ceramic_vessel'),
            lava = () => g.makeItem('lava', 10), out = [];
        out.push(g.addProblem(vial, lava()), g.addProblem(pot, lava()), g.addProblem(vial, g.makeItem('wine', 10)));
        out.push(g.addItem(pot, lava()), g.addProblem(pot, g.makeItem('wine', 10)), g.addProblem(pot, g.makeItem('salt_granules')));
        return out;
    });
    expect(r).toEqual(['hot', '', '', '', 'unmixable', 'solid']);
});

test('what mixes: salt in water makes brine (one at a time, used up); slime in water, brackish water', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, vial = g.makeItem('vial'), out = [],
            salt = g.makeItem('salt_granules', 10);
        // (Nothing to mix with: only a fluid goes in)
        out.push(g.addProblem(vial, salt));
        g.addItem(vial, g.makeItem('water', 30));
        out.push(g.fitCount(vial, salt), g.addProblem(vial, salt, 1), g.addProblem(vial, salt));
        out.push(g.addItem(vial, g.makeItem('salt_granules', 1)), vial.inventory.items.map(i => [i.kind, i.count]));
        // Brine and salt don't mix again
        out.push(g.addProblem(vial, salt, 1));
        const flask = g.makeItem('flask');
        g.addItem(flask, g.makeItem('water', 100));
        out.push(g.addProblem(flask, g.makeItem('slime', 20)), g.addItem(flask, g.makeItem('slime', 20)));
        out.push(flask.inventory.items.map(i => [i.kind, i.count]));
        // Either way round
        const flask2 = g.makeItem('flask');
        g.addItem(flask2, g.makeItem('slime', 20));
        g.addItem(flask2, g.makeItem('water', 5));
        out.push(flask2.inventory.items.map(i => [i.kind, i.count]));
        return out;
    });
    expect(r).toEqual([
        'solid', 1, '', 'capacity', '', [['salt_water', 30]], 'solid',
        '', '', [['brackish_water', 120]], [['brackish_water', 25]]
    ]);
});

test('moving salt into a flask of water uses up one, and the water is brine', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask'), salt = g.makeItem('salt_granules', 5);
        g.gameMap.rules.placeCost = '0';
        g.addItem(c, flask);
        g.addItem(c, salt);
        g.addItem(flask, g.makeItem('water', 100));
        c.ap = g.apMax(c);
        const out = [g.moveCount(c, salt.id, flask.id)];
        g.playerTransfer(c, salt.id, flask.id);
        out.push(g.countOf(c, 'salt_granules'), flask.inventory.items.map(i => [i.kind, i.count]));
        return out;
    });
    expect(r).toEqual([{count:5, fits:1}, 4, [['salt_water', 100]]]);
});

test('a lava pool is a source: a flask fills from the water beside it, a ceramic vessel from the lava', async ({page}) => {
    await putTile(page, 1, 0, 'hole', 'lava_pool');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask'), pot = g.makeItem('ceramic_vessel'), out = [];
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        g.addItem(c, flask);
        g.addItem(c, pot);
        out.push(g.fluidSources(c).map(s => s.fluid), g.fillProblem(c, flask.id), g.drinkProblem(c, 'source:1,0'));
        g.gameMap.tiles.set(g.key(0, 1), {x:0, y:1, kind:'floor', subtype:'pool'});
        out.push(g.fillProblem(c, flask.id), g.playerFill(c, flask.id), g.countOf(flask, 'water'));
        c.ap = g.apMax(c);
        out.push(g.playerFill(c, pot.id), g.countOf(pot, 'lava'));
        return out;
    });
    expect(r).toEqual([['lava'], 'hot', 'inedible', '', true, 250, true, 1000]);
});

test('drink: tipsy, drunk, smashed, passed out, each worse and for 100 - con turns; it wears off a stage at a time', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], wine = hc.items.get('wine'),
            turns = 100 - c.stats.con,
            stage = () => {
                const e = g.intoxicationOn(c);
                return e ? [e.id, e.countdown === turns ? 'turns' : e.countdown] : null;
            },
            dex = () => g.statVars(c).dex - c.stats.dex,
            tickTo = () => {
                g.intoxicationOn(c).countdown = 1;
                g.tickEffects();
                return [stage()?.[0] ?? null, g.isAsleep(c)];
            };
        if (!g.hasNeeds(c)) g.giveNeeds(c);
        out.push(g.isConsumable(wine), turns > 1);
        for (let i = 0; i < 4; i++) {
            g._consume(c, wine, 250);
            out.push([...stage(), dex()]);
        }
        // Passed out: asleep, and nothing wakes it
        out.push(g.isAsleep(c), g.isSleeping(c), g.canAfford(c, 0));
        g.breakRest(c);
        g.wake(c);
        out.push(g.isAsleep(c));
        // Drinking more, passed out, is more of the same
        g._consume(c, wine, 250);
        out.push(stage()[0]);
        // Wearing off: passed out → tipsy (awake) → gone; smashed → drunk
        out.push(tickTo(), tickTo());
        g.intoxicate(c, 'tipsy');
        g.intoxicate(c, 'tipsy');
        g.intoxicate(c, 'tipsy');
        out.push(tickTo(), dex());
        return out;
    });
    expect(r).toEqual([
        true, true,
        ['tipsy', 'turns', -1], ['drunk', 'turns', -2], ['smashed', 'turns', -4], ['passed_out', 'turns', -4],
        true, true, false, true, 'passed_out',
        ['tipsy', false], [null, false],
        ['drunk', false], -2
    ]);
});

test('a rouse can\'t wake a passed-out piece', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const q = g.pieceAt(1, 0);
        g.playerWait();
        g.intoxicate(q, 'tipsy');
        g.intoxicate(q, 'tipsy');
        g.intoxicate(q, 'tipsy');
        g.intoxicate(q, 'tipsy');
        return [g.isAsleep(q), g.canRouse(c, q), g.useActions(c, 1, 0)];
    });
    expect(r).toEqual([true, false, []]);
});
