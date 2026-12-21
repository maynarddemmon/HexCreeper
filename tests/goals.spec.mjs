import {test, expect} from '@playwright/test';
import {startGame, button, clearBoard, pressStart, T, ICONS} from './helpers.mjs';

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

/*  Plays the current map again with these goals and penalties in place of its own, on
    an empty board so nothing gets in the way. */
const playWith = (page, goals, penalties = []) => page.evaluate(([goals, penalties]) => {
    const g = hc.app.game;
    g.mapDef = {...g.mapDef, objectives:hc.goals.fromMap({goals, penalties})};
    hc.app.newGame();
    for (const p of g.piecesOf('enemy')) g.removePiece(p);
}, [goals, penalties]);

const wait = page => page.evaluate(() => {
    hc.app.game.playerWait();
    for (const p of hc.app.game.piecesOf('enemy')) hc.app.game.removePiece(p);
});

const state = page => page.evaluate(() => {
    const g = hc.app.game;
    return {over:g.over, outcome:g.outcome, lostBy:g.lostBy, objectives:g.gameMap.objectives.map(({value, locked}) => ({value, locked}))};
});

// (One that can end the game, unless more says not: see Goals.evaluateObjectives; each with
// an id of its own)
let goals = 0;
const goal = (expression, more = {}) => ({id:'g' + ++goals, name:expression, expression, ends:true, ...more});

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

test('a map\'s goals and penalties get their defaults, and a bad one is refused', async ({page}) => {
    await startGame(page);
    const read = data => page.evaluate(data => {
        try {
            return hc.goals.fromMap(data);
        } catch (err) {
            return 'error: ' + err.message;
        }
    }, data);
    expect(await read({goals:[{id:'g', name:'G', expression:'turn > 1'}], penalties:[{id:'p', name:'P', description:'d', expression:'kills > 1', lockOnSuccess:true, required:false, ends:true}]})).toEqual([
        {kind:'goal', id:'g', name:'G', description:'', expression:'turn > 1', progress:'', lockOnSuccess:false, lockOnFailure:false, required:true, ends:false, xp:0, after:[]},
        {kind:'penalty', id:'p', name:'P', description:'d', expression:'kills > 1', progress:'', lockOnSuccess:true, lockOnFailure:false, required:false, ends:true, xp:0, after:[]}
    ]);
    expect(await read({goals:[{id:'g', name:'G', expression:'turn', ends:1}]})).toMatch(/must be true or false/);
    expect(await read({goals:[{id:'g', name:'G', expression:'turn', xp:-1}]})).toMatch(/xp must be a whole number/);
    expect(await read({penalties:[{id:'p', name:'P', expression:'turn', xp:5}]})).toMatch(/only a goal's/);
    expect(await read({})).toEqual([]);
    expect(await read({goals:[{id:'g', expression:'turn'}]})).toBe('error: The goal 1 needs a name');
    expect(await read({penalties:[{id:'p', name:'P', expression:'tunr > 1'}]})).toBe('error: The penalty 1\'s expression: Unknown name "tunr" at 0');
    expect(await read({goals:[{id:'g', name:'G', expression:'turn', required:'yes'}]})).toMatch(/must be true or false/);
    expect(await read({goals:{}})).toBe('error: "goals" must be a list');
    expect(await read({goals:[{id:'g', name:'G', expression:'turn', progress:'{turn'}]})).toBe('error: The goal 1\'s progress: Unmatched "{" at 0');
    expect(await read({goals:[{id:'g', name:'G', expression:'turn', progress:'turn}'}]})).toBe('error: The goal 1\'s progress: Unmatched "}" at 4');
    expect(await read({goals:[{id:'g', name:'G', expression:'turn', progress:'{tunr}/3'}]})).toBe('error: The goal 1\'s progress: In "{tunr}": Unknown name "tunr" at 0');
    expect(await read({goals:[{id:'g', name:'G', expression:'turn', progress:3}]})).toBe('error: The goal 1\'s progress must be text');
    // Every one has an id of its own (Maynard, 12-12)
    expect(await read({goals:[{name:'G', expression:'turn'}]})).toBe('error: The goal 1 needs an id (lower case letters, digits and _)');
    expect(await read({goals:[{id:'Big', name:'G', expression:'turn'}]})).toMatch(/needs an id/);
    expect(await read({goals:[{id:'g', name:'G', expression:'turn'}], penalties:[{id:'g', name:'P', expression:'turn'}]}))
        .toBe('error: The penalty 1\'s id, g, is another\'s too');
    // after: another (of this map, or another's), locked that way
    const after = (a, more = {}) => read({goals:[{id:'a', name:'A', expression:'turn', lockOnSuccess:true, ...more}, {id:'b', name:'B', expression:'turn', after:a}]});
    expect((await after('a.succeeded'))[1].after).toEqual([{map:null, id:'a', state:'succeeded'}]);
    expect((await after(['caverns.x.failed', 'a.succeeded']))[1].after).toEqual([{map:'caverns', id:'x', state:'failed'}, {map:null, id:'a', state:'succeeded'}]);
    expect(await after('a.done')).toMatch(/after must be "<map id>.<id>.succeeded" or ".failed"/);
    expect(await after(3)).toMatch(/after must be/);
    expect(await after('c.succeeded')).toBe('error: b is after c.succeeded, but there\'s no other c');
    expect(await after('b.succeeded')).toBe('error: b is after b.succeeded, but there\'s no other b');
    expect(await after('a.failed')).toBe('error: b is after a.failed, but a doesn\'t lock when it\'s failed');
    expect(await after('a.succeeded', {lockOnSuccess:false})).toMatch(/a doesn't lock when it's succeeded/);
    // (A penalty avoided locks when it's false: lockOnFailure)
    expect(await read({penalties:[{id:'a', name:'A', expression:'turn', lockOnFailure:true}], goals:[{id:'b', name:'B', expression:'turn', after:'a.succeeded'}]}))
        .toHaveLength(2);
});

test('every value an expression can use is a number, at the start of a game', async ({page}) => {
    await startGame(page);
    const names = await page.evaluate(() => hc.goals.NAMES);
    expect([...names].sort()).toEqual(['altarsFound', 'bloodOffered', 'bridgesFound', 'coreDist', 'coreHp', 'coreLevel', 'coreMaxHp', 'coreX', 'coreY', 'enemies', 'gold', 'goldFound', 'kills', 'maxLevel', 'pieces', 'piecesLost', 'piecesPlaced', 'quadsVisited', 'teleportersFound', 'teleportersOn', 'totalLevels', 'turn']);
    // n == n is false for NaN and undefined. Optional, so they don't end the game.
    await playWith(page, names.map(name => goal(`${name} == ${name} && ${name} * 0 == 0`, {required:false})));
    expect((await state(page)).objectives.every(s => s.value)).toBe(true);
    // (A bridge by its id, Maynard, 12-20: one the map hasn't isn't found)
    expect(await page.evaluate(() => hc.goals.FUNCTION_NAMES)).toContain('bridgeFound');
    await playWith(page, [goal("bridgeFound('nowhere')", {required:false}), goal("!bridgeFound(\"nowhere\")", {required:false})]);
    expect((await state(page)).objectives.map(s => s.value)).toEqual([false, true]);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return [hc.goals.compile('turn + coreHp + coreDist + quadsVisited')({value:n => ({turn:g.turn, coreHp:g.hpOf(g.getPlayerCore()), coreDist:0, quadsVisited:g.gameMap.tileGenerator.visitedQuads.size})[n]})];
    })).toEqual([await page.evaluate(() => 1 + hc.app.game.hpOf(hc.app.game.getPlayerCore()) + hc.app.game.gameMap.tileGenerator.visitedQuads.size)]);
});

test('kills, pieces lost and placed, and the core\'s distance are counted', async ({page}) => {
    await startGame(page);
    await playWith(page, [goal('kills == 1 && piecesLost == 1 && piecesPlaced == 1 && pieces == 1 && dist(3, 0) == 3 && coreDist == 0')]);
    await clearBoard(page); // so (1, 0) is open
    const done = await page.evaluate(() => {
        const g = hc.app.game;
        g.setGold(1000);
        g.playerPlace(1, 0, g.getPlayerCore());
        g.damage(g.pieceAt(1, 0), 99, null);
        g.damage(g.addPiece('core', 'enemy', 4, 4), 99, null);
        g.afterPlayerAction();
        return [g.kills, g.piecesLost, g.piecesPlaced, g.outcome];
    });
    expect(done).toEqual([1, 1, 1, 'won']);
});

test('progress text fills in its expressions as play goes on, and stops once locked', async ({page}) => {
    await startGame(page);
    await playWith(page, [
        goal('turn >= 3', {progress:'Turn {turn} of 3 ({turn / 3 * 100}%)', lockOnSuccess:true, required:false}),
        goal('kills > 0', {progress:'{max(kills, 7)} {kills > 0 ? 1 : 0}', required:false}),
        goal('turn > 50', {progress:'no braces'})
    ]);
    const progress = () => page.evaluate(() => hc.app.game.gameMap.objectives.map(s => s.progress));
    expect(await progress()).toEqual(['Turn 1 of 3 (33.3%)', '7 0', 'no braces']);
    await wait(page);
    await wait(page);
    expect(await progress()).toEqual(['Turn 3 of 3 (100%)', '7 0', 'no braces']);
    await wait(page);
    expect(await progress()).toEqual(['Turn 3 of 3 (100%)', '7 0', 'no braces']); // locked
    
    const kept = await page.evaluate(() => {
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(hc.app.game.exportToObj())));
        return copy.gameMap.objectives.map(s => s.progress);
    });
    expect(kept).toEqual(['Turn 3 of 3 (100%)', '7 0', 'no braces']);
});

test('a map is won once every required goal is met and no required penalty is', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await playWith(page, [goal('turn >= 3'), goal('kills > 100', {required:false})], [goal('turn == 3')]);
    await wait(page);
    expect(await state(page)).toEqual({over:false, outcome:null, lostBy:null, objectives:[{value:false, locked:false}, {value:false, locked:false}, {value:false, locked:false}]});
    await wait(page);  // turn 3: the goal's met, but so is the penalty
    expect((await state(page)).over).toBe(false);
    await wait(page);
    expect(await state(page)).toMatchObject({over:true, outcome:'won', lostBy:null});
    await expect(page.getByText(T('dlg-won-title'))).toBeVisible();
    await expect(page.getByText('You completed Endless Play on turn 4.', {exact:false})).toBeVisible();
    await button(page, T('btn-maps')).filter({hasText:'Maps'}).click(); // the dialog's, not the header's
    await expect(button(page, 'Play Open Ground')).toBeVisible();
});

test('lockOnSuccess keeps a goal met once it has been', async ({page}) => {
    await startGame(page);
    await playWith(page, [goal('turn == 2', {lockOnSuccess:true}), goal('turn >= 3')]);
    await wait(page);
    expect((await state(page)).objectives[0]).toEqual({value:true, locked:true});
    await wait(page);
    expect((await state(page)).outcome).toBe('won');
    
    await playWith(page, [goal('turn == 2'), goal('turn >= 3')]);
    await wait(page);
    await wait(page);
    expect(await state(page)).toMatchObject({over:false, objectives:[{value:false, locked:false}, {value:true, locked:false}]});
});

test('a required goal locked unmet, or penalty locked incurred, loses the map', async ({page}) => {
    await startGame(page);
    await playWith(page, [goal('turn < 2', {lockOnFailure:true}), goal('turn > 50')]);
    await wait(page);
    expect(await state(page)).toMatchObject({over:true, outcome:'lost', lostBy:0, objectives:[{value:false, locked:true}, {value:false, locked:false}]});
    await expect(page.getByText(T('dlg-lost-title'))).toBeVisible();
    await expect(page.getByText('"turn < 2" can no longer be achieved.', {exact:false})).toBeVisible();
    await button(page, T('btn-close')).click();
    
    await playWith(page, [goal('turn > 50')], [goal('turn >= 2', {lockOnSuccess:true})]);
    await wait(page);
    expect(await state(page)).toMatchObject({over:true, outcome:'lost', lostBy:1});
    await expect(page.getByText('"turn >= 2" can no longer be avoided.', {exact:false})).toBeVisible();
});

test('optional goals and penalties neither win nor lose; with nothing required, nothing does', async ({page}) => {
    await startGame(page);
    await playWith(page, [goal('turn < 2', {lockOnFailure:true, required:false}), goal('turn >= 2', {required:false})], [goal('turn >= 2', {lockOnSuccess:true, required:false})]);
    await wait(page);
    await wait(page);
    expect(await state(page)).toMatchObject({over:false, outcome:null});
});

test('losing the core loses the map', async ({page}) => {
    await startGame(page);
    await playWith(page, [goal('turn > 50')]);
    await page.evaluate(() => {hc.app.game.damage(hc.app.game.getPlayerCore(), 999, null);});
    expect(await state(page)).toMatchObject({over:true, outcome:'lost', lostBy:null});
    await expect(page.getByText(T('dlg-game-over-title'))).toBeVisible();
});

test('goals, their state and the outcome are saved with the game', async ({page}) => {
    await startGame(page);
    await playWith(page, [goal('turn == 2', {lockOnSuccess:true}), goal('turn > 50')]);
    await wait(page);
    const kept = await page.evaluate(() => {
        const g = hc.app.game, data = JSON.parse(JSON.stringify(g.exportToObj())), copy = new hc.Game();
        copy.importFromObj(data);
        return [copy.getMapObjectives().map(o => o.expression), copy.gameMap.objectives, copy.outcome];
    });
    expect(kept).toEqual([['turn == 2', 'turn > 50'], [
        {value:true, locked:true, progress:'', rewarded:true, shown:true}, {value:false, locked:false, progress:'', rewarded:false, shown:true}
    ], null]);
    
    const refused = await page.evaluate(() => {
        const data = hc.app.game.exportToObj();
        data.maps[0].def = {...data.maps[0].def, objectives:[{kind:'goal', id:'x', name:'x', expression:'alert(1)'}]};
        try {
            new hc.Game().importFromObj(data);
            return null;
        } catch (err) {
            return err.message;
        }
    });
    expect(refused).toBe('Malformed goal: Unknown function "alert" at 0');
});

test('the brief and the info panel show the map\'s goals and penalties', async ({page}) => {
    await startGame(page);
    await expect(page.getByText(T('brief-no-goals')).filter({visible:true})).toHaveCount(0); // the brief is closed
    await expect(page.getByText('Goals', {exact:true}).filter({visible:true})).toHaveCount(0);   // no goals in Endless
    
    await button(page, T('btn-maps')).click();
    await button(page, 'Play Open Ground').click();
    const visible = text => page.getByText(text, {exact:true}).filter({visible:true});
    await expect(visible('Far Afield')).toBeVisible();
    await expect(visible('Take your core 30 steps from where it started.')).toBeVisible();
    await expect(visible('Cull (optional)')).toBeVisible();
    await expect(visible('Penalty: Attrition')).toBeVisible();
    await pressStart(page);
    
    // (The info panel lists them with no heading.)
    await expect(visible('○ Far Afield')).toBeVisible();
    await expect(visible('○ Cull (optional)')).toBeVisible();
    await expect(visible('○ Penalty: Attrition')).toBeVisible();
    await expect(visible('Destroy 40 enemy pieces.')).toBeVisible();
    await expect(visible('0/40 destroyed')).toBeVisible();
    await expect(visible('0/30 steps')).toBeVisible();
    await page.evaluate(() => {
        const g = hc.app.game;
        g.kills = 40;
        g.evaluateObjectives();
    });
    // (Met and locked: green; Maynard, 12-12)
    await expect(visible(ICONS.ICON_CHECKED + ' Cull (optional)')).toHaveCSS('color', await page.evaluate(() => {
        const probe = document.body.appendChild(document.createElement('span'));
        probe.style.color = 'var(--gain)'; // (colorSuccess: see hc.js)
        const color = getComputedStyle(probe).color;
        probe.remove();
        return color;
    }));
    await expect(visible('40/40 destroyed')).toBeVisible();
});

test('a map whose goals are bad isn\'t loaded', async ({page}) => {
    await startGame(page);
    await page.route('**/data/gamemap/warrens.json5', route => route.fulfill({status:200, body:'{"goals":[{"id":"g", "name":"G", "expression":"turn >"}]}'}));
    await button(page, T('btn-maps')).click();
    await button(page, 'Play The Warrens').click();
    await expect(page.getByText(T('dlg-map-failed-title'))).toBeVisible();
});

test('goals that don\'t end the game (the default) don\'t: a goal\'s xp goes to your core, once', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await playWith(page, [goal('turn == 2', {ends:false, xp:3}), goal('turn >= 2', {ends:false})],
        [goal('turn >= 9', {ends:false})]);
    const xp = () => page.evaluate(() => hc.app.game.getPlayerCore().xp);
    const before = await xp();
    await wait(page);
    // Met: the xp (in hundredths), and the game goes on
    expect(await xp()).toBe(before + 300);
    expect(await state(page)).toMatchObject({over:false, objectives:[{value:true}, {value:true}, {value:false}]});
    // Unmet and met again: not again
    await wait(page);
    expect((await state(page)).objectives[0].value).toBe(false);
    await page.evaluate(() => {hc.app.game.turn = 2; hc.app.game.evaluateObjectives();});
    expect(await xp()).toBe(before + 300);
    expect(await state(page)).toMatchObject({over:false});
});

test('one after another is hidden till that one locks so: not evaluated, listed or counted; then shown, said in the log, and saved so', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // (Maynard, 12-12: hidden, it's as if it weren't there; the second would win the map)
    await playWith(page, [goal('turn >= 2', {id:'first', name:'First', lockOnSuccess:true, ends:false}),
        goal('turn >= 1', {id:'second', name:'Second', after:'first.succeeded'})]);
    const visible = text => page.getByText(text, {exact:true}).filter({visible:true});
    const shown = () => page.evaluate(() => {
        const g = hc.app.game;
        return {over:g.over, outcome:g.outcome, objectives:g.gameMap.objectives.map(({value, locked, shown}) => ({value, locked, shown})),
            log:g.combatLog.filter(e => e.kind === 'objective-shown').map(e => hc.logText.logLine(e))};
    });
    expect(await shown()).toEqual({over:false, outcome:null, log:[],
        objectives:[{value:false, locked:false, shown:true}, {value:false, locked:false, shown:false}]});
    await expect(visible(ICONS.ICON_OPEN + ' First')).toBeVisible();
    await expect(visible(ICONS.ICON_OPEN + ' Second')).toHaveCount(0);
    const kept = await page.evaluate(() => {
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(hc.app.game.exportToObj())));
        return copy.gameMap.objectives.map(s => s.shown);
    });
    expect(kept).toEqual([true, false]);
    // First met and locked: Second shown, and evaluated at once, so the map's won
    await wait(page);
    expect(await shown()).toMatchObject({over:true, outcome:'won', log:['2 · New goal: Second.'],
        objectives:[{value:true, locked:true, shown:true}, {value:true, locked:false, shown:true}]});
});

test('one after another map\'s is shown once that one locks so, that map in play; a reference that can\'t hold is warned of', async ({page}) => {
    await startGame(page);
    await playWith(page, [goal('turn >= 2', {id:'here', name:'Here', lockOnSuccess:true, ends:false})]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, here = g.gameMap, out = [];
        g.mapDefs = {other:{...g.mapDef, id:'other', name:'Elsewhere', objectives:hc.goals.fromMap({goals:[
            {id:'there', name:'There', expression:'turn > 0', after:here.id + '.here.succeeded'}
        ]})}};
        const other = g.makeMap('other');
        g.evaluateObjectives();
        out.push(other.objectives[0].shown);
        g.playerWait();
        out.push(here.objectives[0].locked, other.objectives[0].shown,
            g.combatLog.filter(e => e.kind === 'objective-shown').map(e => hc.logText.logLine(e)));
        // (Evaluated only on its own map, as ever)
        out.push(other.objectives[0].value);
        // Warned of: a map a game there can't get to, an objective it hasn't, one that doesn't lock so
        const map = (id, goals) => ({id, objectives:hc.goals.fromMap({goals})}),
            a = map('a', [{id:'x', name:'X', expression:'turn', lockOnFailure:true}]);
        out.push(hc.goals.checkAfter({a, b:map('b', [
            {id:'y', name:'Y', expression:'turn', after:['c.x.succeeded', 'a.z.failed', 'a.x.succeeded', 'a.x.failed', 'b.y2.failed']},
            {id:'y2', name:'Y2', expression:'turn', lockOnFailure:true}
        ])}));
        return out;
    });
    expect(r).toEqual([false, true, true, ['2 · New goal in Elsewhere: There.'], false, [
        'Map b\'s y is after c.x.succeeded, but a game there can\'t get to map c',
        'Map b\'s y is after a.z.failed, but there\'s no other z there',
        'Map b\'s y is after a.x.succeeded, but it doesn\'t lock when it\'s succeeded'
    ]]);
});
