import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, TEST_CHARACTER, TEST_RULES} from './helpers.mjs';

// The combat log's view (see App.js, logTxt; Maynard, 12-19): a row an entry, its turn, a
// dot, and what happened, wrapping in its own column, colored by what it's about; scrolled
// back to see more. And what goes into it: nothing of a piece you can't see, and only the
// last logTurns rule's turns.

test.beforeEach(async ({page}) => {
    await page.setViewportSize({width:1280, height:800});
    await startGame(page);
    await clearBoard(page);
});

// Puts n turns of entries into the log, from turn 100: each a hit and a miss, XP every 5th,
// gold every 7th. Its core is the attacker.
const fill = (page, n) => page.evaluate(n => {
    const g = hc.app.game, c = g.getPlayerCore(), it = {owner:'enemy', core:false, enemyId:'goblin'};
    for (let t = 0; t < n; t++) {
        g.turn = 100 + t;
        g.logCombat({kind:'hit', a:g.whoOf(c), d:it, roll:12, chance:55, dmg:3});
        g.logCombat({kind:'miss', a:it, d:g.whoOf(c), roll:80, chance:45});
        if (t % 5 === 0) g.logCombat({kind:'xp', a:g.whoOf(c), xp:250, skills:[['short_blades', 100], ['dodge', 50], ['throwing', 50], ['light_armor', 50]]});
        if (t % 7 === 0) g.logCombat({kind:'collect', a:g.whoOf(c), what:'3 gold coins', gold:true});
    }
    g.logCombat({kind:'treat', a:g.whoOf(c), d:g.whoOf(c), healed:1});
    hc.view.draw();
}, n).then(() => page.waitForFunction(() => document.querySelectorAll('.hc-log .hc-log-row').length === hc.app.game.combatLog.length));

// (Its rows' texts: a row itself has no box, its parts being the grid's cells)
const rows = page => page.locator('.hc-log .hc-log-row'),
    texts = page => page.locator('.hc-log .hc-log-row .text');

test('a row is its turn, a dot, then what happened, wrapping in its own column, colored by what it\'s about', async ({page}) => {
    await fill(page, 2);
    const r = await page.evaluate(() => {
        const color = v => {
                const el = document.createElement('span');
                el.style.color = `var(${v})`;
                document.body.append(el);
                const c = getComputedStyle(el).color;
                el.remove();
                return c;
            },
            rows = [...document.querySelectorAll('.hc-log .hc-log-row')].map(row => {
                const [turn, sep, text] = [...row.children], at = el => el.getBoundingClientRect();
                return {
                    turn:turn.textContent, sep:sep.textContent, text:text.textContent,
                    color:getComputedStyle(text).color, kind:row.className.replace('hc-log-row', '').trim(),
                    left:Math.round(at(text).left), lines:Math.round(at(text).height / 16),
                    sepRight:at(sep).right, turnTop:at(turn).top, textTop:at(text).top
                };
            });
        return {rows, dmg:color('--dmg'), gain:color('--gain'), coin:color('--coin'), ink:color('--ink')};
    });
    const tess = TEST_CHARACTER.name;
    expect(r.rows.map(row => [row.turn, row.sep, row.kind])).toEqual([
        ['1.100', '·', 'combat'], ['1.100', '·', 'combat'], ['1.100', '·', 'xp'], ['1.100', '·', 'gold'],
        ['1.101', '·', 'combat'], ['1.101', '·', 'combat'], ['1.101', '·', '']
    ]);
    expect(r.rows[0].text).toBe(T('log-hit', tess, 'Goblin', 12, 55, 3));
    expect(r.rows.map(row => row.color)).toEqual([r.dmg, r.dmg, r.gain, r.coin, r.dmg, r.dmg, r.ink]);
    // Every entry starts in the same column, past the dot, on its turn's line; the XP one
    // is two lines, its second under its first, not under the turn
    expect(new Set(r.rows.map(row => row.left)).size).toBe(1);
    for (const row of r.rows) {
        expect(row.left).toBeGreaterThan(row.sepRight);
        expect(Math.abs(row.textTop - row.turnTop)).toBeLessThan(1);
    }
    expect(r.rows[2].lines).toBe(2);
    expect(r.rows[0].lines).toBe(1);
});

test('it scrolls back, under the wheel, not the board; an entry coming scrolls it to the bottom, even scrolled back', async ({page}) => {
    await fill(page, 30);
    const log = page.locator('.hc-log'), at = () => log.evaluate(el => ({
        top:el.scrollTop, end:el.scrollHeight - el.clientHeight, height:el.clientHeight
    }));
    let s = await at();
    // (As high as 8 lines, and some, at most; at the bottom, newest last)
    expect(s.height).toBeLessThanOrEqual(8 * 16 + 8);
    expect(s.end).toBeGreaterThan(0);
    expect(s.top).toBe(s.end);
    await expect(texts(page).last()).toBeInViewport();
    await expect(texts(page).first()).not.toBeInViewport();
    const zoom = await page.evaluate(() => hc.view.cam.size), box = await log.boundingBox();
    await page.mouse.move(box.x + 40, box.y + 20);
    await page.mouse.wheel(0, -200);
    await expect.poll(async () => (await at()).top).toBeLessThan(s.end);
    expect(await page.evaluate(() => hc.view.cam.size)).toBe(zoom);
    // Scrolled back, an entry coming scrolls it to the bottom, the entry showing
    await fill(page, 1);
    s = await at();
    expect(s.top).toBe(s.end);
    await expect(texts(page).last()).toBeInViewport();
    // (And it's clickable: the pointer is its)
    expect(await log.evaluate(el => getComputedStyle(el).pointerEvents)).not.toBe('none');
});

test('nothing of a piece you can\'t see goes into the log; one that does something to yours is "something unseen"', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        hc.cfg.VISION.fog = true;
        const sight = new Set(hc.hex.disk(0, 0, 3).map(q => g.key(q.x, q.y)));
        g.cellsInSight = () => sight;
        const near = g.addPiece('core', 'enemy', 2, 0), far = g.addPiece('core', 'enemy', 8, 0),
            far2 = g.addPiece('core', 'enemy', 9, 0);
        g.combatLog.length = 0;
        g.logCombat({kind:'hit', a:g.whoOf(far), d:g.whoOf(far2), roll:1, chance:50, dmg:1});
        g.logCombat({kind:'destroyed', d:g.whoOf(far2), linked:0});
        g.logCombat({kind:'swept', a:g.whoOf(far)});
        g.logCombat({kind:'hit', a:g.whoOf(far), d:g.whoOf(c), roll:1, chance:50, dmg:1});
        g.logCombat({kind:'miss', a:g.whoOf(near), d:g.whoOf(c), roll:90, chance:50});
        g.logCombat({kind:'hit', a:g.whoOf(c), d:g.whoOf(far), roll:1, chance:50, dmg:1});
        return g.combatLog.map(e => [e.kind, hc.logText.logEntry(e)]);
    });
    const tess = TEST_CHARACTER.name;
    expect(r).toEqual([
        ['hit', T('log-hit', 'Something unseen', tess, 1, 50, 1)],
        ['miss', T('log-miss', 'Creeper', tess, 90, 50)],
        ['hit', T('log-hit', tess, T('log-unseen'), 1, 50, 1)]
    ]);
});

test('a piece seen where it started is told of, falling or swept out of sight', async ({page}) => {
    // (A bridge broken under one, out of sight below: ramps.spec)
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        hc.cfg.VISION.fog = true;
        const sight = new Set(hc.hex.disk(0, 0, 3).map(q => g.key(q.x, q.y)));
        g.cellsInSight = () => sight;
        const e = g.addPiece('core', 'enemy', 8, 0), check = {roll:90, chance:50};
        g.combatLog.length = 0;
        g.fall(e, 2, check, true);
        g.fall(e, 2, check);
        return [g.whoOf(e, true).hidden, g.whoOf(e).hidden, g.combatLog.map(l => [l.kind, hc.logText.logEntry(l)])];
    });
    expect(r[0]).toBeUndefined();
    expect(r[1]).toBe(true);
    expect(r[2]).toHaveLength(1);
    expect(r[2][0][0]).toBe('fall');
    expect(r[2][0][1]).toMatch(/^Creeper /);
});

test('it goes back only the logTurns rule\'s turns', async ({page}) => {
    expect(TEST_RULES.logTurns).toBe(1000);
    const turns = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.logTurns = 5;
        g.combatLog.length = 0;
        for (let t = 1; t <= 12; t++) {
            g.turn = t;
            g.logCombat({kind:'treat', a:g.whoOf(c), d:g.whoOf(c), healed:1});
            g.logCombat({kind:'treat', a:g.whoOf(c), d:g.whoOf(c), healed:1});
        }
        hc.view.draw();
        return g.combatLog.map(e => e.turn);
    });
    expect(turns).toEqual([8, 8, 9, 9, 10, 10, 11, 11, 12, 12]);
    await expect(rows(page)).toHaveCount(10);
    await expect(rows(page).first().locator('.turn')).toHaveText('1.008');
});
