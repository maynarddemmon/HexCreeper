import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture} from './helpers.mjs';

// Damage types (see js/hc/model/Damage.js): what a loss of HP is, and maps by damage type
// (dice, armor, penetration, resistance, immunities, heals, hurts), each type's value its
// most specific key's. On a cleared board (see clearBoard): every attack hits; your core
// unarmed, its max HP 20; an enemy next to it with 50.

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 1, 0);
        for (const it of g.equipment(c)) delete it.equipped;
        g.fixMaxHp(c, 20);
        e.fixedHp = 50;
        g.fixMaxHp(e, 50);
    });
});

// (Piece p's wounds, plain: [type, amount, isCrit])
const WOUNDS = 'p => p.wounds.map(w => [w.type, w.amount, w.isCrit])';

test('a map gives a type its own key, a subtype\'s type\'s, else the smallest category it\'s in; a number, all of them', async ({page}) => {
    const r = await page.evaluate(() => {
        const {valueOf, typesIn, namesOf, aggregates, describe} = hc.Damage,
            map = {PHYSICAL:4, slashing:2, KINETIC:3, ALL:1, poison:3, 'poison.mold':5};
        return [
            ['slashing', 'piercing', 'blast', 'fire', 'poison', 'poison.mold', 'poison.spider', 'thirst'].map(t => valueOf(map, t)),
            valueOf(7, 'cold'), valueOf(null, 'cold'), valueOf({fire:1}, 'cold', null),
            typesIn('PHYSICAL').sort(), typesIn('KINETIC').length, typesIn('ALL').length === typesIn().length,
            [namesOf('slashing'), namesOf('poison.mold'), namesOf('poison.spider')],
            [aggregates('poison.mold'), aggregates('hunger'), aggregates('slashing')],
            describe({PHYSICAL:4, fire:1}), describe({ALL:2}), describe(3)
        ];
    });
    expect(r).toEqual([
        [2, 4, 3, 1, 3, 5, 3, 1],
        7, 0, null,
        ['bludgeoning', 'piercing', 'slashing'], 5, true,
        [{name:'slashing', wound:'cut'}, {name:'mold', wound:'mold poisoning'},
            {name:'poison (spider)', wound:'poison (spider)'}],
        [true, true, false],
        'physical 4, fire 1', 'all 2', '3'
    ]);
});

test('a hit\'s each damage type is rolled apart, less its armor (after penetration) and resistance; a negative one adds; each its own wound', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.pieceAt(1, 0), wounds = eval(WOUNDS), out = [];
        c.damage = {slashing:[3, 3], fire:[2, 2]};
        out.push(g.damageRange(c), g.damageParts(c).map(d => d.type));
        e.armor = {PHYSICAL:2, fire:-1};
        e.resistance = {fire:1};
        c.penetration = {slashing:1};
        // slashing: 3 less 1 (2 less 1 through); fire: 2 and 1 more, less 1
        out.push(g.damageAgainst(c, e), g.armorOf(e));
        g.strike(c, e);
        out.push(wounds(e));
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        [5, 5], ['slashing', 'fire'],
        [4, 4], {bludgeoning:2, piercing:2, slashing:2, fire:-1},
        [['slashing', 2, false], ['fire', 2, false]]
    ]);
});

test('an immunity is the chance a type does nothing; a critical hit\'s critical part goes through armor, not resistance', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.pieceAt(1, 0), wounds = eval(WOUNDS), out = [];
        c.damage = {slashing:[3, 3], fire:[2, 2]};
        e.immunities = {fire:100};
        out.push(g.damageAgainst(c, e));
        g.strike(c, e);
        out.push(wounds(e));
        e.wounds = [];
        g.syncHp(e);
        e.immunities = null;
        e.armor = {PHYSICAL:2};
        e.resistance = {fire:1};
        g.gameMap.rules.critChance = '100';
        g.strike(c, e);
        out.push(wounds(e));
        return out;
    }, WOUNDS);
    // (Critical: slashing's 3 through armor, then 3 less 2; fire's 2 less 1, then 2 less 1)
    expect(r).toEqual([
        [3, 3],
        [['slashing', 3, false]],
        [['slashing', 3, true], ['fire', 1, true], ['slashing', 1, false], ['fire', 1, false]]
    ]);
});

test('what hurts, not an attack (food, gas, effects), goes by resistance: a goblin\'s to mold; a harm is split by its shares', async ({page}) => {
    await putFixture(page, 0, -2, 'mine');
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [],
            gob = g.addPiece('core', 'enemy', 3, 0, null, 'goblin'),
            cake = {'poison.mold':1};
        out.push(g.harmParts(c, cake).total, g.harmParts(gob, cake).total, g.harmParts(gob, {poison:2}).total);
        // A mine: blast and fire, alike
        g.fixtureEffect(g.fixtureAt(0, -2), c, 4);
        out.push(hc.fixtures.get('mine').damage, wounds(c));
        return out;
    }, WOUNDS);
    expect(r).toEqual([1, 0, 2, {blast:1, fire:1}, [['blast', 2, false], ['fire', 2, false]]]);
});

test('healing by a map: each wound by its type\'s, none of one it gives nothing (holy water\'s radiant)', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.damage(c, [{type:'radiant', crit:0, dmg:3}, {type:'bludgeoning', crit:0, dmg:3}, {type:'fire', crit:0, dmg:3}], null);
        out.push(hc.items.get('holy_water').heals);
        g.healMap(c, {ALL:5, radiant:0});
        out.push(wounds(c));
        // Each by no more than its type's: the radiant one's 3, then fire's 1
        g.healMap(c, {ALL:4, fire:1});
        out.push(wounds(c));
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        {ALL:[5, 5, 'crit'], radiant:0},
        [['radiant', 3, false], ['fire', 1, false]],
        []
    ]);
});
