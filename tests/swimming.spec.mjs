/* global deep */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

// Swimming (stage 4c, patch 3: see claude/terrain-stage4c-running-water.md;
// js/hc/model/Liquids.js, In liquid): over wadeDepth of its height, a piece swims (a
// Swimming check each step and at each turn's end; failing, drowning damage and
// exhaustion, but it moves) in what can be swum, and sinks (the damage, no check) in what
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

test('failing it, it moves anyway, takes drowning damage (suffocation) and a turn of exhaustion; again treading at the turn\'s end', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 0;
        g.playerAct(c, 1, 0);
        out.push([c.x, c.y], wounds(c), g.effectOn(c, 'exhausted')?.countdown ?? null, g.combatLog.findLast(e => e.kind === 'swim-fail').hp);
        g.tickBodies();
        out.push(wounds(c), (c.skills.swimming?.xp ?? 0) > 0);
        // A creature that needn't breathe takes nothing
        hc.species.get('human').immunities = {suffocation:100};
        g.tickBodies();
        out.push(wounds(c));
        hc.species.get('human').immunities = null;
        return out;
    }, WOUNDS);
    expect(r).toEqual([[1, 0], [['suffocation', 6]], 1, 6, [['suffocation', 12]], false, [['suffocation', 12]]]);
});

test('in what can\'t be swum (tar), over its head it sinks: the drowning damage, no check, no exhaustion', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        deep(1, 0, {tar:1500000});
        out.push(g.canSwimIn(1, 0), hc.items.get('tar').swimmable, hc.items.get('water').drowning);
        g.playerAct(c, 1, 0);
        out.push([c.x, c.y], wounds(c), g.effectOn(c, 'exhausted'), g.combatLog.findLast(e => e.kind === 'sink')?.liquid);
        // Mostly water, a little tar: swum
        deep(1, 0, {tar:500000, water:1000000});
        out.push(g.canSwimIn(1, 0));
        return out;
    }, WOUNDS);
    expect(r).toEqual([false, false, {suffocation:[1, 6]}, [1, 0], [['suffocation', 6]], undefined, 'tar', true]);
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
