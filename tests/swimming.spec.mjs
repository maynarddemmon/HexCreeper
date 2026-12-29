/* global deep */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, hexBtn, invBtn, pick} from './helpers.mjs';

// Swimming (stage 4c, patch 3: see claude/terrain-stage4c-running-water.md;
// js/hc/model/Liquids.js, In liquid): over wadeDepth of its height, a piece swims (a
// Swimming check each step, or at the end of a turn without one; failing, drowning damage,
// but it moves) in what can be swum, and sinks (the damage, no check) in what
// can't. Your core alone on a cleared board (see clearBoard), max HP 1000, not bleeding;
// 1.5 m of still water at (1, 0), every die its most.

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        g.fixMaxHp(c, 1000);
        Object.assign(g.gameMap.rules, {apPool:'10', bloodLoss:'0', skillCheckMin:100, skillCheckMax:100});
        c.ap = g.apMax(c);
        g.rollRange = (min, max) => max;
        window.deep = (x, y, parts) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:parts, still:true}));
        deep(1, 0, {water:1500000});
    });
});

// (Piece p's wounds, plain: [type, amount])
const WOUNDS = 'p => p.wounds.map(w => [w.type, w.amount])';

test('in over its wading depth it swims: a step there costs swimCost; a check that keeps it afloat earns Swimming XP', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        // (1.5 m on a 1.7 m human is over 0.75 of it; 1 m isn't)
        deep(-1, 0, {water:1000000});
        out.push(g.mustSwim(1, 0, g.heightOf(c)), g.mustSwim(-1, 0, g.heightOf(c)), g.wadeFactor(1, 0), g.canSwimIn(1, 0));
        // (Twice the pinned pool's own moveCost, 2)
        out.push(g.moveCost(c, {moves:[[c.id, 1, 0]]}) / g.actionCost(c));
        g.playerAct(c, 1, 0);
        out.push([c.x, c.y], wounds(c), g.combatLog.findLast(e => e.kind === 'swim')?.tread ?? null,
            (c.skills.swimming?.xp ?? 0) > 0);
        return out;
    }, WOUNDS);
    expect(r).toEqual([true, false, 2, true, 4, [1, 0], [], false, true]);
});

test('failing it, it moves anyway, and takes drowning damage (suffocation), not exhausted; treading at the end of a turn it hasn\'t swum in, again', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 0;
        g.playerAct(c, 1, 0);
        out.push([c.x, c.y], wounds(c), g.effectOn(c, 'exhausted')?.countdown ?? null, g.combatLog.findLast(e => e.kind === 'swim-fail').hp);
        // (That turn's end, nothing more: it swam; the next, treading)
        g.tickBodies();
        out.push(wounds(c));
        g.tickBodies();
        out.push(wounds(c), (c.skills.swimming?.xp ?? 0) > 0);
        // A creature that needn't breathe takes nothing
        hc.species.get('human').immunities = {suffocation:100};
        g.tickBodies();
        out.push(wounds(c));
        hc.species.get('human').immunities = null;
        return out;
    }, WOUNDS);
    expect(r).toEqual([[1, 0], [['suffocation', 6]], null, 6, [['suffocation', 6]], [['suffocation', 12]], false, [['suffocation', 12]]]);
});

test('in what can\'t be swum (tar), over its head it sinks: the drowning damage, no check, each step and each turn\'s end', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        deep(1, 0, {tar:1500000});
        out.push(g.canSwimIn(1, 0), hc.items.get('tar').swimmable, hc.items.get('water').drowning);
        g.playerAct(c, 1, 0);
        out.push([c.x, c.y], wounds(c), g.combatLog.findLast(e => e.kind === 'sink')?.liquid);
        g.tickBodies();
        out.push(wounds(c));
        // Mostly water, a little tar: swum
        deep(1, 0, {tar:500000, water:1000000});
        out.push(g.canSwimIn(1, 0));
        return out;
    }, WOUNDS);
    expect(r).toEqual([false, false, {suffocation:[1, 6]}, [1, 0], [['suffocation', 6]], 'tar', [['suffocation', 12]], true]);
});

test('the check is harder for what it carries (swimDifficulty, of load); routes and the enemies keep off where they\'d swim', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.swimDifficulty = '5 + 30 * load';
        c.x = 1;
        out.push(g.swimDifficulty(c));
        g.encumbrance = () => 0.5;
        out.push(g.swimDifficulty(c));
        c.x = 0;
        // Where it would hurt the piece, failing to swim (see Risks.hurtsAt): not with a sure
        // check, with an even chance yes
        out.push(g.boardView(c).open(1, 0));
        Object.assign(g.gameMap.rules, {skillCheckMin:50, skillCheckMax:50});
        out.push(g.boardView(c).open(1, 0), g.boardView().open(1, 0));
        return out;
    });
    expect(r).toEqual([5, 20, true, false, true]);
});

test('a swimmer can only attack another, in melee; what\'s on land can attack it; a Strong Swimmer can, for swimAttackPenalty', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            e = g.addPiece('core', 'enemy', 2, 0, null, 'goblin'),
            it = g.makeItem('dagger', 1),
            kinds = () => [g.attackOption(c, e)?.kind ?? null, g.attackOption(c, e, it)?.kind ?? null, g.attackOption(e, c)?.kind ?? null];
        Object.assign(g.gameMap.rules, {hitChance:'50 + accuracy - defense', hitMin:0, hitMax:100});
        g.addItem(c, it, true);
        c.x = 1;
        g.gameMap.board.delete(g.key(0, 0));
        g.gameMap.board.set(g.key(1, 0), c.id);
        // On land, both; swimming, only the enemy, and it isn't flanked by c
        g.gameMap.terrain.delete(g.key(1, 0));
        out.land = kinds();
        out.dry = g.hitChance(c, e);
        deep(1, 0, {water:1500000});
        out.swims = kinds();
        out.step = g.legalMoves(c, false).some(m => m.attack);
        // With the trait, both, at -3 (and the pool's own offenseAdj)
        c.traits = ['strong_swimmer'];
        out.strong = kinds();
        out.loses = g.hitChance(c, e) - out.dry - (g.surfaceAt(1, 0)?.offenseAdj ?? 0);
        c.traits = [];
        // Both swimming: melee, not a throw, and nothing lost by it
        deep(2, 0, {water:1500000});
        out.both = kinds();
        out.adj = g.swimAttackAdj(0, c, e);
        return out;
    });
    expect(r).toEqual({land:['melee', 'thrown', 'melee'], dry:r.dry, swims:[null, null, 'melee'], step:false,
        strong:['melee', 'thrown', 'melee'], loses:-3, both:['melee', null, 'melee'], adj:0});
});

test('a swimmer\'s at the surface, however deep it is: in a sword\'s reach from the bank, and its eyes above it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 1, 0, null, 'goblin'), out = [];
        // (A lake 6 m deep, its surface level with the bank)
        const lake = mix => g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {top:-60, solid:'granite', mix, still:true}));
        lake({});
        out.push(g.floatOf(e), g.meleeReaches(c, 0, 0, e));
        lake({water:6000000});
        out.push(g.meleeReaches(c, 0, 0, e), Math.abs(g.eyeOf(e) + 0.75 * g.heightOf(e) - g.eyeHeightOf(e)) < 1e-6);
        return out;
    });
    expect(r).toEqual([0, false, true, true]);
});

test('from the bank, deep water\'s in reach by its surface, not its bottom, to drink, fill and soak; one far below isn\'t; a swimmer reaches the bank', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], flask = g.makeItem('flask'),
            lake = (x, y, top, water) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top, solid:'granite', mix:{water}, still:true})),
            refs = use => g.fluidSources(c, use).map(s => s.ref);
        g.addItem(c, flask, true);
        // 4 m of water, to 20 cm below the bank; and 1 m of it, 3 m below
        lake(1, 0, -42, 4000000);
        lake(0, 1, -40, 1000000);
        out.push(refs('drink'), refs('soak'), g.reachOf(c, 1, 0));
        out.push(g.playerFill(c, flask.id, 'source:1,0'), g.playerDrink(c, 'source:1,0'));
        // What lies on its bottom, no
        const it = g.makeItem('pebble');
        g.addItem(g.groundAt(1, 0, true), it);
        out.push(g.takeProblem(c, it.id));
        // In it, the bank's in reach, and it is from there
        const e = g.addPiece('core', 'player', 1, 0);
        out.push(g.inReach(e, 0, 0), g.reachesPiece(c, e), g.inReach(e, 0, 0, 0) && !g.inReach({...e, x:0, y:0}, 1, 0));
        return out;
    });
    expect(r).toEqual([['source:1,0'], ['source:1,0'], 'down', true, true, 'missing', true, true, true]);
});

test('in a liquid, what\'s less dense than it floats, in reach from the bank; what\'s as dense or denser is at the bottom', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            lake = mix => g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {top:-42, solid:'granite', mix, still:true})),
            put = kind => {
                const it = g.makeItem(kind);
                g.addItem(g.groundAt(1, 0, true), it, true);
                return it;
            },
            // (Oak; steel; rock; a leather pack, with a dagger in it)
            all = ['quarterstaff', 'dagger', 'rock', 'backpack'].map(put),
            [staff, , , pack] = all,
            inside = g.makeItem('dagger'),
            taken = () => [...all, inside].map(it => g.takeProblem(c, it.id)),
            kinds = items => items.map(it => it.kind);
        g.addItem(pack, inside, true);
        lake({water:4000000});
        out.push(taken(), kinds(g.lyingInReach(c, 1, 0)));
        const apart = g.lyingApart(1, 0, g.groundAt(1, 0).inventory.items);
        out.push(kinds(apart.over), kinds(apart.under));
        // Steel floats on quicksilver; what's as dense as the liquid sinks in it
        lake({quicksilver:4000000});
        out.push(kinds(g.lyingInReach(c, 1, 0)));
        const water = {fluids:{water:1}, mm:1000}, was = hc.solids.getMaterial('oakwood').density;
        hc.solids.getMaterial('oakwood').density = 1;
        out.push(g.floatsIn(staff, water));
        hc.solids.getMaterial('oakwood').density = was;
        out.push(g.floatsIn(staff, water));
        // In a puddle, all of it's in reach, and none under it
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{water:50000}, still:true}));
        out.push(taken(), g.lyingApart(1, 0, all));
        return out;
    });
    expect(r).toEqual([['', 'missing', 'missing', '', ''], ['quarterstaff', 'backpack'], ['quarterstaff', 'backpack'], ['dagger', 'rock'],
        ['quarterstaff', 'dagger', 'rock', 'backpack'], false, true, ['', '', '', '', ''], null]);
});

test('from the bank, the Inventory lists what floats in deep water, to take, and pointing at it says what\'s at the bottom', async ({page}) => {
    const dir = await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {top:-42, solid:'granite', mix:{water:4000000}, still:true}));
        for (const kind of ['quarterstaff', 'dagger']) g.addItem(g.groundAt(1, 0, true), g.makeItem(kind), true);
        return g.neighbors(0, 0).findIndex(([x, y]) => x === 1 && y === 0);
    });
    await page.keyboard.press('i');
    await hexBtn(page, dir).click();
    await expect(page.locator('.hc-rag-list, .hc-rag').first()).toContainText('quarterstaff');
    await expect(page.locator('.hc-rag').first()).not.toContainText('dagger');
});

test('swimming over deep water, what\'s sunk under it takes a dive to take: a Swimming check, harder the deeper; failing, it drowns some and comes up without it', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = {},
            lake = m => g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {top:-10 * m, solid:'granite', mix:{water:m * 1e6}, still:true})),
            chance = n => Object.assign(g.gameMap.rules, {skillCheckMin:n, skillCheckMax:n}),
            [dagger, staff] = ['dagger', 'quarterstaff'].map(kind => {
                const it = g.makeItem(kind);
                g.addItem(g.groundAt(1, 0, true), it, true);
                return it;
            });
        lake(4);
        g.playerAct(c, 1, 0);
        const down = g.diveDepth(c);
        out.down = Math.abs(down - (4 - 0.75 * g.heightOf(c))) < 1e-9;
        out.hard = g.diveDifficulty(c) === 10 * down;
        // Only to take, and only what's sunk: not put away somewhere else, nor collected
        out.dives = [dagger, staff].map(it => !!g.diveItem(c, it.id));
        out.reach = [dagger, staff].map(it => !!g.reachItem(c, it.id));
        out.put = g.transferProblem(c, dagger.id, 'near:2,0');
        c.wounds = [];
        chance(0);
        c.ap = g.apMax(c);
        out.fails = [g.playerTake(c, dagger.id), !!g.findItem(c, dagger.id), wounds(c), g.combatLog.findLast(e => e.kind.startsWith('dive')).kind];
        chance(100);
        c.ap = g.apMax(c);
        out.gets = [g.playerTake(c, dagger.id), !!g.findItem(c, dagger.id), g.combatLog.findLast(e => e.kind.startsWith('dive')).kind];
        // In water its hands reach the bottom of, no dive
        lake(1.5);
        out.shallow = [g.mustSwim(1, 0, g.heightOf(c)), g.diveDepth(c)];
        return out;
    }, WOUNDS);
    expect(r).toEqual({down:true, hard:true, dives:[true, false], reach:[false, true], put:'missing',
        fails:[true, false, [['suffocation', 6]], 'dive-fail'], gets:[true, true, 'dive'], shallow:[true, 0]});
});

test('diving, by the Inventory: what\'s at the bottom is there to take, with its chance', async ({page}) => {
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), it = g.makeItem('dagger');
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {top:-40, solid:'granite', mix:{water:4000000}, still:true}));
        g.addItem(g.groundAt(1, 0, true), it, true);
        g.playerAct(c, 1, 0);
        c.ap = g.apMax(c);
        return it.id;
    });
    await page.keyboard.press('i');
    await hexBtn(page, -1).click();
    await expect(page.locator('.hc-rag').first()).toContainText('100% from here');
    await pick(page, id);
    await invBtn(page, id, 'take').click();
    await expect.poll(() => page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'dagger'))).toBe(1);
});
