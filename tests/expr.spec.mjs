import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

// The small expression language conditions in the data are written in (see Expr.js).

/*  Evaluates an expression with the given values (and a "twice" function), or returns the
    message it was refused with. */
const evaluate = (page, src, values = {}) => page.evaluate(([src, values]) => {
    try {
        const fn = hc.expr.compile(src, Object.keys(values), ['twice']);
        return fn({value:name => values[name], call:(name, args) => args[0] * 2});
    } catch (err) {
        return 'error: ' + err.message;
    }
}, [src, values]);

test('expressions: arithmetic, comparisons, logic, ternaries and calls', async ({page}) => {
    await startGame(page);
    const cases = [
        ['1 + 2 * 3', 7], ['(1 + 2) * 3', 9], ['10 % 4 - -1', 3], ['7 / 2', 3.5],
        ['a >= 3 && b < 2', true], ['a == 3 || b == 99', true], ['a === 3 && a !== 4', true], ['!(a > 2)', false],
        ['a > 5 ? 1 : b > 0 ? 2 : 3', 2], ['true && !false', true], ['a && 0', false],
        ['twice(a + 1) == 8', true], ['.5 + 1.25', 1.75],
        // (Strings, for a function's ids: Maynard, 12-20)
        ["'cave_mouth'", 'cave_mouth'], ['"a b" == "a b"', true], ["'x' != 'y'", true]
    ];
    for (const [src, want] of cases) expect([src, await evaluate(page, src, {a:3, b:1})]).toEqual([src, want]);
});

test('expressions refuse bad syntax and any name or function they aren\'t given', async ({page}) => {
    await startGame(page);
    expect(await evaluate(page, 'a +', {a:1})).toMatch(/^error: Unexpected at 3/);
    expect(await evaluate(page, '(a', {a:1})).toMatch(/^error: Expected "\)"/);
    expect(await evaluate(page, 'a = 1', {a:1})).toMatch(/^error: Unexpected "="/);
    expect(await evaluate(page, 'a b', {a:1, b:1})).toMatch(/^error: Unexpected at 2/);
    expect(await evaluate(page, "'a", {a:1})).toMatch(/^error: Unexpected "'" at 0/);
    expect(await evaluate(page, "'a\\'b'", {a:1})).toMatch(/^error: Unexpected/);
    for (const src of ['window', 'constructor', 'alert(1)', 'twice.constructor', 'hc']) {
        expect(await evaluate(page, src, {a:1})).toMatch(/^error: /);
    }
});
