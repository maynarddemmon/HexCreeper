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

test('a name may go on with others after dots, a path: only plain data\'s own properties, never what every object has', async ({page}) => {
    await startGame(page);
    const values = {scratch:{told:true, n:3, deep:{er:'x'}}, turn:7, list:[4, 5]};
    const cases = [
        ['scratch.told', true], ['scratch.n + turn', 10], ["scratch.deep.er == 'x'", true], ['!scratch.missing', true],
        ['scratch.missing.further == 1', false], ['turn.n > 0', false], ['list.length', 2],
        // (Not what it has from its prototype, nor a function's)
        ['!scratch.constructor && !scratch.hasOwnProperty && !scratch.__proto__', true]
    ];
    for (const [src, want] of cases) expect([src, await evaluate(page, src, values)]).toEqual([src, want]);
    expect(await evaluate(page, 'scratch.', values)).toMatch(/^error: Expected a name/);
    expect(await evaluate(page, 'scratch.1', values)).toMatch(/^error: /);
    expect(await evaluate(page, 'missing.told', values)).toMatch(/^error: Unknown name "missing"/);
    expect(await evaluate(page, 'twice.name', values)).toMatch(/^error: Unknown name "twice"/);
    // What it reads, for whoever checks it
    expect(await page.evaluate(() => hc.expr.compile('a.b.c > turn && twice(scratch.n)', ['a', 'turn', 'scratch'], ['twice']).paths))
        .toEqual([['a', 'b', 'c'], ['turn'], ['scratch', 'n']]);
});

test('text with expressions in braces: each filled in with what it comes to', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const scope = {value:name => ({n:30.26, who:'Dirk', done:true})[name], call:(name, args) => Math.min(...args)},
            fill = text => {
                try {
                    return hc.expr.template(text, ['n', 'who', 'done'], ['min'])(scope);
                } catch (err) {
                    return 'error: ' + err.message;
                }
            };
        return [fill('{min(n, 50)}/50 mL'), fill('Tell {who}: {done}.'), fill('No braces'), fill(''), fill('{n +}'), fill('{nobody}'), fill(7),
            hc.expr.template('{n} and {who}', ['n', 'who'], []).paths];
    });
    expect(r).toEqual(['30.3/50 mL', 'Tell Dirk: true.', 'No braces', '', expect.stringMatching(/^error: Unexpected/),
        expect.stringMatching(/^error: Unknown name "nobody"/), 'error: Text must be a string', [['n'], ['who']]]);
});
