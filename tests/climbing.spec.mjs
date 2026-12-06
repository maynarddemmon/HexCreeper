import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, setComponentAttrs, readData} from './helpers.mjs';

/*  Depth and climbing (terrain stage 3c): pits and sinkholes are hollows, open ground 2 m and
    1.5 m down (chasms and lava pools stay holes), and a climb, a step up or down more than
    stepHeight, is a Climbing check: failing one up wastes the step, failing one down is a
    fall. See js/hc/model/SkillUses.js: Climbing, and Terrain.js: Heights.
    
    On a cleared board (see clearBoard): your core alone, its Climbing 10 (untrained, str and
    agl 10), max HP 20, and the points for a few climbs; XP from skills as it comes. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        Object.assign(g.gameMap.rules, {
            skillCheck:'100 / (1 + Math.exp(-0.07 * (value - difficulty)))', skillCheckMin:5, skillCheckMax:95,
            useXp:'Math.max(0, 10 + difficulty - value) / (success ? 4 : 8)',
            xpMultiplierUntrained:1, xpMultiplierFavored:1, xpToLevel:'1000', apPool:'9'
        });
        c.skills = {};
        c.xp = 0;
        c.stats = {...c.stats, str:10, agl:10};
        g.fixMaxHp(c, 20, 20);
        c.ap = 900;
    });
});

// Open ground at each [x, y, top] (steps of 10 cm).
const putTops = (page, tops) => page.evaluate(tops => {
    const g = hc.app.game;
    for (const [x, y, top] of tops) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top}));
}, tops);

// Every check succeeds (or with false, fails).
const checksGo = (page, well = true) => page.evaluate(well => {
    Object.assign(hc.app.game.gameMap.rules, {skillCheckMin:well ? 100 : 0, skillCheckMax:well ? 100 : 0});
}, well);

// Pits and sinkholes as deep as the real data has them (the tests' are holes: see helpers)
const hollows = page => page.evaluate(() => {
    hc.surfaces.get('pit').depth = 2;
    hc.surfaces.get('sinkhole').depth = 1.5;
});

test('pits and sinkholes are hollows, open ground 2 m and 1.5 m down; chasms and lava pools stay holes', async ({page}) => {
    const real = readData('environs.json5', {real:true}).surfaces;
    expect(['pit', 'sinkhole', 'chasm', 'lava_pool'].map(id => real[id].depth ?? null)).toEqual([2, 1.5, null, null]);
    await hollows(page);
    for (const [i, id] of ['pit', 'sinkhole', 'chasm', 'lava_pool'].entries()) {
        await putTerrain(page, i + 1, 0, 'hole', id);
    }
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return [1, 2, 3, 4].map(x => [g.isHole(x, 0), g.isOpen(x, 0), g.standingTop(x, 0), g.surfaceAt(x, 0).name]);
    })).toEqual([
        [false, true, -20, 'Stone floor'], [false, true, -15, 'Stone floor'],
        [true, false, 0, 'Chasm'], [true, false, 0, 'Lava pool']
    ]);
});

test('a generator\'s pits are hollows in its relief: 2 m below the ground around them', async ({page}) => {
    await setComponentAttrs(page, {tile:{reliefHeight:1.5, clumpHole:'pit', holeMin:3, holeMax:3}});
    await hollows(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        g.seed = 5;
        g.reset();
        const T = g.gameMap.tileGenerator, offs = new Map();
        for (const {x, y} of hc.hex.disk(0, 0, 20)) {
            if (T.terrainQuads.has(T.quads.key(x, y)) && !g.isWall(x, y) && !g.isHole(x, y)) {
                const off = g.standingTop(x, y) - T.reliefAt(x, y);
                offs.set(off, (offs.get(off) ?? 0) + 1);
            }
        }
        return [...offs.keys()].sort((a, b) => a - b).map(off => [off, offs.get(off) > 2]);
    });
    expect(r).toEqual([[-20, true], [0, true]]);
});

test('a climb\'s difficulty is the climbDifficulty rule\'s, of up and down; a fall does the fallDamage rule\'s HP', async ({page}) => {
    const rules = readData('rules.json5', {real:true}).rules;
    expect([rules.climbDifficulty, rules.fallDamage])
        .toEqual(['-35 + 15 * up + 10 * down', 'Math.floor(1.5 * height)']);
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        return [
            [0.6, 1, 2, 3, -2].map(rise => g.climbDifficulty(rise)),
            // (Climbing 10: up 1 m, 2 m and 3 m; down 2 m)
            [1, 2, 3, -2].map(rise => g.climbChance(c, rise)),
            [0.6, 1, 2, 3].map(height => g.fallDamage(height))
        ];
    })).toEqual([[-26, -20, -5, 10, -15], [89, 74, 50, 85], [0, 1, 3, 4]]);
});

test('a climb up is a check: made, the piece goes up; failed, it stays and the step\'s points are spent', async ({page}) => {
    await putTops(page, [[1, 0, 10], [2, 0, 5]]);
    await checksGo(page, false);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        out.push(g.playerAct(c, 1, 0), [c.x, c.y], c.ap);
        out.push(g.combatLog.filter(e => e.kind === 'climb').map(e => [e.success, e.rise, e.chance]));
        // Made (every check succeeds now)
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 100;
        out.push(g.playerAct(c, 1, 0), [c.x, c.y], c.ap);
        // A step of half a meter (no climb) is no check
        let rolls = 0;
        const roll = g.combatRoll;
        g.combatRoll = function() {
            rolls++;
            return roll.call(this);
        };
        out.push(g.playerAct(c, 2, 0), [c.x, c.y], rolls);
        return out;
    });
    // (1 m up costs ×2; down half a meter ×1.25)
    expect(r).toEqual([true, [0, 0], 700, [[false, 1, 0]], true, [1, 0], 500, true, [2, 0], 0]);
});

test('a failed climb down is a fall: the piece gets down, and takes the fallDamage rule\'s HP', async ({page}) => {
    await putTops(page, [[0, 0, 20], [1, 0, 20], [2, 0, 34]]);
    await checksGo(page, false);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        // Off a 2 m drop: 3 HP
        out.push(g.playerAct(c, -1, 0), [c.x, c.y], g.hpOf(c));
        out.push(g.combatLog.filter(e => e.kind === 'fall').map(e => [e.height, e.hp]));
        // Made, no harm
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 100;
        out.push(g.playerAct(c, 0, 0), g.playerAct(c, 1, 0), [c.x, c.y], g.hpOf(c));
        return out;
    });
    expect(r).toEqual([true, [-1, 0], 17, [[2, 3]], true, true, [1, 0], 17]);
});

test('climbing teaches Climbing only when the climb\'s made, as the useXp rule gives (easy ones nothing)', async ({page}) => {
    await putTops(page, [[1, 0, 40], [0, 1, 10]]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            xp = () => c.skills.climbing?.xp ?? 0,
            go = (well, x, y) => {
                g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = well ? 100 : 0;
                const was = xp();
                c.ap = 900;
                g.playerAct(c, x, y);
                return xp() - was;
            };
        // 4 m up (difficulty 25): failed, then made; then down and up 1 m (difficulty -20)
        out.push(go(false, 1, 0), go(true, 1, 0));
        g.gameMap.terrain.delete(g.key(1, 0));
        out.push(go(true, 0, 1));
        return out;
    });
    // (Made: (10 + 25 - 10) / 4 XP, in hundredths)
    expect(r).toEqual([0, 625, 0]);
});

test('a step\'s pieces climb as one: one check, for its hardest climb, by the piece making it', async ({page}) => {
    await putTops(page, [[1, 0, 10], [1, 1, 20]]);
    await checksGo(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(0, 1, c);
        const kid = g.pieceAt(0, 1);
        let rolls = 0;
        const roll = g.combatRoll;
        g.combatRoll = function() {
            rolls++;
            return roll.call(this);
        };
        // (Fixed: the core and what's below it go by the same step)
        g.playerAct(c, 1, 0, 'fixed');
        const climbs = g.combatLog.filter(e => e.kind === 'climb');
        // (By the piece below it, not your core)
        return [[c.x, c.y], [kid.x, kid.y], rolls, climbs.map(e => [e.rise, e.a.core])];
    });
    expect(r).toEqual([[1, 0], [1, 1], 1, [[2, false]]]);
});

test('a swap isn\'t a climb, and your piece doesn\'t advance up a climb after a kill', async ({page}) => {
    await putTops(page, [[1, 0, 10], [-1, 0, 5]]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.setGold(100);
        g.playerPlace(1, 0, c);
        g.playerPlace(-1, 0, c);
        const up = g.pieceAt(1, 0), level = g.pieceAt(-1, 0), view = g.boardView();
        out.push(g.swapOk(view, c.id, up.id), g.swapOk(view, c.id, level.id));
        g.removePiece(up);
        g.removePiece(level);
        // A kill up a climb: it stays; on the level, it advances
        const e = g.addPiece('core', 'enemy', 1, 0);
        g.recomputeRanks();
        out.push(g.playerAct(c, 1, 0), !g.pieces.has(e.id), [c.x, c.y]);
        g.addPiece('core', 'enemy', -1, 0);
        g.recomputeRanks();
        out.push(g.playerAct(c, -1, 0), [c.x, c.y]);
        return out;
    });
    expect(r).toEqual([false, true, true, true, [0, 0], true, [-1, 0]]);
});

test('the enemies climb as you do, weighing the chance of failing, and plan again after a failed climb', async ({page}) => {
    await putTops(page, [[1, 0, 10]]);
    // (Your core walled in but for (1, 0))
    for (const [x, y] of [[-1, 0], [0, 1], [0, -1], [1, -1], [-1, 1]]) {
        await putTerrain(page, x, y, 'wall', 'stone_wall');
    }
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), AI = g.gameMap.enemyAI, out = [];
        g.gameMap.rules.apPool = '4';
        const e = g.addPiece('core', 'enemy', 2, 0);
        g.recomputeRanks();
        // What a step risks: a climb's chance of failing, times climbFail; down, the fall's HP
        // at exposeHit too; nothing on the level
        const from = id => id === e.id ? [e.x, e.y] : [c.x, c.y],
            up = 1 - g.climbChance(e, 1) / 100,
            down = 1 - g.climbChance(e, -1) / 100;
        out.push([
            AI.climbRisk({moves:[[e.id, 1, 0]]}, from) === up * AI.attrs.climbFail,
            AI.climbRisk({moves:[[e.id, 2, 0]]}, () => [1, 0]) ===
                down * (AI.attrs.climbFail + AI.attrs.exposeHit * g.fallDamage(1)),
            AI.climbRisk({moves:[[e.id, 3, 0]]}, from)
        ]);
        // Its only way to your core is up onto (1, 0): every climb failing, it stays put,
        // its points spent on trying
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 0;
        e.ap = 400;
        g.enemyPhase();
        out.push([e.x, e.y], e.ap < 400, g.combatLog.some(l => l.kind === 'climb' && !l.success), g.hpOf(c));
        // Every climb made, it goes up and strikes
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 100;
        e.ap = 400;
        g.enemyPhase();
        out.push([e.x, e.y], g.hpOf(c) < 20);
        return out;
    });
    expect(r).toEqual([[true, true, 0], [2, 0], true, true, 20, [1, 0], true]);
});
