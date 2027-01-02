import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

// The data's checks (see Check.js): what passes each, and what's said of what doesn't.

test('each check passes exactly what its name says: optional ones say so, "at least 0" isn\'t "any number"', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const c = hc.check, pass = (test, values) => values.map(v => test(v));
        return {
            text:pass(c.text, ['a', '', undefined]),
            optString:pass(c.optString, ['a', '', undefined, 1]),
            optText:pass(c.optText, ['a', '', undefined]),
            num:pass(c.num, [-1, 0, Infinity, NaN, '1']),
            nonNeg:pass(c.nonNeg, [-1, 0, 2.5, Infinity]),
            pos:pass(c.pos, [0, 0.1]),
            nat:pass(c.nat, [0, 1.5, -1]),
            between:pass(c.between(0, 1), [0, 1, 1.1]),
            intBetween:pass(c.intBetween(0, 100), [0, 100, 101, 5.5]),
            percent:pass(c.percent, [0, 100, 101, undefined]),
            optPercent:pass(c.optPercent, [50, undefined, -1]),
            optBool:pass(c.optBool, [true, undefined, 0]),
            listOf:pass(c.listOf(c.text), [['a'], [], ['a', ''], 'a']),
            oneOf:pass(c.oneOf(['a', 'b']), ['a', 'c']),
            natRange:pass(c.natRange, [[1, 2], [2, 2], [2, 1], [1, 2.5], [1]]),
            range:pass(c.range(c.intBetween(0, 100)), [[0, 100], [0, 101]]),
            says:[c.nonNeg.says, c.optPercent.says, c.listOf(c.text).says, c.intBetween(1, 3).says]
        };
    });
    expect(r).toEqual({
        text:[true, false, false],
        optString:[true, true, true, false],
        optText:[true, false, true],
        num:[true, true, false, false, false],
        nonNeg:[false, true, true, false],
        pos:[false, true],
        nat:[true, false, false],
        between:[true, true, false],
        intBetween:[true, true, false, false],
        percent:[true, true, false, false],
        optPercent:[true, true, false],
        optBool:[true, true, false],
        listOf:[true, true, false, false],
        oneOf:[true, false],
        natRange:[true, true, false, false, false],
        range:[true, false],
        says:['a number, at least 0', 'a percentage (0 to 100), if given', 'a list of text', 'a whole number from 1 to 3']
    });
});

test('problems say where in an entry each is and why, with what it is (cut short), and every one is found', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const {check} = hc, {nonNeg, text} = check,
            at = check.problems(),
            ok = at.all({volume:-1, name:'', tool:{}}, [
                ['volume', nonNeg],
                ['weight', nonNeg],                                     // (missing)
                ['name', text],
                ['tool', false, 'should be {solids, fixtures}'],         // (a check worked out)
                ['plural', false, 'should be text']                     // (not there: nothing shown)
            ]),
            nested = check.problems('tool');
        nested.at('solids').at('penetration').bad('should be a number', 'x');
        nested.at('debris').at(2).bad('should be an item');
        nested.at('long').bad('should be short', 'x'.repeat(100));
        return {ok, said:String(at), nested:nested.list, fine:[check.problems().all({a:1}, [['a', nonNeg]]), check.problems().ok]};
    });
    expect(r.ok).toBe(false);
    expect(r.said.split('; ')).toEqual([
        'volume: should be a number, at least 0 (it\'s -1)',
        'weight: should be a number, at least 0 (it\'s missing)',
        'name: should be text (it\'s "")',
        'tool: should be {solids, fixtures} (it\'s {})',
        'plural: should be text'
    ]);
    expect(r.nested).toEqual([
        'tool.solids.penetration: should be a number (it\'s "x")',
        'tool.debris[2]: should be an item',
        `tool.long: should be short (it's "${'x'.repeat(58)}…)`
    ]);
    expect(r.fine).toEqual([true, true]);
});

test('a bad item, fixture or condition is refused with what\'s wrong with it: each field, and why', async ({page}) => {
    const problems = await startGame(page);
    const r = await page.evaluate(() => {
        hc.items.define({
            pick:{name:'pick', volume:-1, stack:0, equip:{slot:'hand', damage:{piercing:[3, 1]}}},
            fine:{name:'fine', volume:1}
        });
        hc.fixtures.define({chest:{name:'chest', type:'feature', lock:{chance:50, difficulty:[1, 2]}, shape:'blob'}});
        return {
            items:hc.items.list().map(it => it.id),
            fixtures:hc.fixtures.list().length,
            durability:hc.durability.define({itemConditions:[{name:'fine', min:0}, {min:150}, 5], brokenWeapon:{damage:{bludgeoning:[1, 200]}}})
        };
    });
    expect(r.items).toEqual(['fine']);
    expect(r.fixtures).toBe(0);
    expect(problems.errors.filter(e => e.startsWith('Bad '))).toEqual([
        'Bad item pick: equip.slot: is the kind\'s "equipsInto" now (["hold"]) (it\'s "hand"); ' +
            'equip.damage: should be dice by damage type ({"slashing":[1, 8]}) (it\'s {"piercing":[3,1]}); ' +
            'volume: should be a number, at least 0 (it\'s -1); stack: should be a whole number, at least 1 (it\'s 0)',
        'Bad fixture chest: shape: should be one of hex, circle, square, triangle, rect, door, portcullis, sconce, crack, puddle, ladder, lever, chalk, bedroll (it\'s "blob"); ' +
            'lock: needs a state "locked" (true or false) (it\'s {"chance":50,"difficulty":[1,2]})'
    ]);
    expect(r.durability).toEqual([
        'itemConditions[1].name: should be text (it\'s missing)',
        'itemConditions[1].min: should be a whole number from 0 to 100 (it\'s 150)',
        'itemConditions[2]: should be {name, min, accuracy, damage, armor, value, broken, unusable, repair} (it\'s 5)',
        'brokenWeapon.damage: should be dice by damage type ({"bludgeoning":[1, 2]}) (it\'s {"bludgeoning":[1,200]})',
        'brokenWeapon.subcategory: should be text (it\'s missing)'
    ]);
});
