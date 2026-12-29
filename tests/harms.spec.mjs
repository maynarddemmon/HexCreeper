/* global q */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Harms (see Harms.js; Maynard, 12-12): what hurts a piece that isn't an attack (food and
    drink, gases, effects, a liquid's immersion and drowning, a harm fixture), one way. Your
    core alone at (0, 0), its max HP 1000, a human (no resistance, no immunities, but as a
    test sets them), with q the rolls to come (each a share of 1; past them, 0.5). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.fixMaxHp(c, 1000);
        g.gameMap.rules.bloodLoss = '0';
        window.q = [];
        g.combatRoll = () => window.q.length ? window.q.shift() : 0.5;
    });
});

test('every harm takes the same amounts: points, [min, max], "crit" and a save (items\' hurts, immersion and drowning; gases; effects)', async ({page}) => {
    const r = await page.evaluate(() => {
        const harms = [{acid:2}, {acid:[1, 4]}, {fire:[0, 12, 'crit']}, {disease:[1, 5, 'crit', '25 + con']}],
            bad = [{acid:-1}, {acid:[4, 1]}, {acid:[1, 4, 'nope']}, {ALL:2}],
            item = e => !!hc.items.parse({name:'x', volume:1, weight:1, dose:1, ...e}, 'x'),
            gas = hurts => !!hc.gases.parse({name:'g', color:'#fff', hurts}, 'g'),
            effect = hurts => !!hc.effects.parse({name:'e', description:'', hurts}, 'e');
        return [harms, bad].map(list => list.map(h => [item({hurts:h}), item({fluid:true, immersion:h}),
            item({fluid:true, drowning:h}), gas(h), effect(h)]));
    });
    expect(r[0]).toEqual([[true, true, true, true, true], [true, true, true, true, true], [true, true, true, true, true],
        [true, true, true, true, true]]);
    expect(r[1]).toEqual([[false, false, false, false, false], [false, false, false, false, false],
        [false, false, false, false, false], [false, false, false, false, false]]);
});

test('a harm rolled: as dice (or between its ends), times times, times scale; "crit" its own part; a save shrugged; immunity, resistance (the critical part first; less than none, more, not critical), minHarm', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), human = hc.species.get('human'), out = {};
        g.rollRange = (min, max) => max;
        out.plain = g.harmParts(c, {acid:[1, 4]});
        // Two sources of fire, one twice and a half (4 + 4 + 2), at a quarter; one critical, 6
        out.sources = g.harmParts(c, [{hurts:{fire:4}, scale:0.25, times:2.5}, {hurts:{fire:[1, 6, 'crit']}}]);
        // (Not whole numbers: between the ends, by the roll: 0.5)
        out.between = g.harmParts(c, {acid:[0.5, 1.5]}).total;
        // Resistance 2 comes off the critical part first; immune to acid
        human.resistance = {fire:2};
        human.immunities = {acid:100};
        out.guarded = [g.harmParts(c, {fire:[1, 3, 'crit'], acid:5}).parts, g.harmParts(c, {fire:[0, 1, 'crit'], poison:4}).parts];
        // Less than none (a Skagolir's to fire) does more, none of that critical
        human.resistance = {fire:-3};
        out.worse = [g.harmParts(c, {fire:5}).parts, g.harmParts(c, {fire:[1, 3, 'crit']}).parts];
        human.resistance = human.immunities = null;
        // A save: 31 makes "25 + con" (con 10), 51 doesn't
        c.stats.con = 10;
        q.push(0.305);
        out.saved = g.harmParts(c, {disease:[1, 5, '25 + con'], poison:1});
        q.push(0.505);
        out.failed = g.harmParts(c, {disease:[1, 5, '25 + con']}).total;
        out.slight = g.harmParts(c, {acid:0.05});
        return out;
    });
    expect(r.plain).toEqual({parts:[{type:'acid', crit:0, dmg:4}], total:4, slight:false, shrugged:[]});
    expect(r.sources).toEqual({parts:[{type:'fire', crit:6, dmg:2.5}], total:8.5, slight:false, shrugged:[]});
    expect(r.between).toBe(1);
    expect(r.guarded).toEqual([[{type:'fire', crit:1, dmg:0}], [{type:'poison', crit:0, dmg:4}]]);
    expect(r.worse).toEqual([[{type:'fire', crit:0, dmg:8}], [{type:'fire', crit:3, dmg:3}]]);
    expect(r.saved).toEqual({parts:[{type:'poison', crit:0, dmg:1}], total:1, slight:false, shrugged:['disease']});
    expect(r.failed).toBe(5);
    expect(r.slight).toEqual({parts:[], total:0, slight:true, shrugged:[]});
});

test('dealt: what it shrugged off logged; a critical part a critical wound; bleeding, unless from within', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            wounds = () => c.wounds.map(w => [w.type, w.amount, w.isCrit]),
            blood = () => Math.round(g.mixAt(c.x, c.y)?.blood ?? 0);
        g.gameMap.rules.bloodLoss = 'hp * 10';
        g.dealHarm(c, {parts:[{type:'fire', crit:2, dmg:1}], total:3, slight:false, shrugged:['disease']});
        out.outside = [wounds(), blood(), g.combatLog.filter(e => e.kind === 'shrug').map(e => hc.logText.logLine(e).replace(/^.* shrugs/, 'X shrugs'))];
        c.wounds = [];
        g.syncHp(c, true);
        g.dealHarm(c, {parts:[{type:'poison', crit:0, dmg:3}], total:3, slight:false, shrugged:[]}, {bleeds:false});
        out.within = [wounds(), blood()];
        return out;
    });
    expect(r.outside).toEqual([[['fire', 2, true], ['fire', 1, false]], 30, ['X shrugs off the disease.']]);
    expect(r.within).toEqual([[['poison', 3, false]], 30]);
});

test('what a harm does on average, unrolled (for the AI): its odds, less resistance, its save, immunity; scale and times; minHarm', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), human = hc.species.get('human'), out = [],
            e = (hurts, opts) => Math.round(1000 * g.expectedHarm(c, hurts, opts)) / 1000;
        c.stats.con = 25;      // ("25 + con": 50%)
        // 1-4: 2.5; less 1 resistance: (0 + 1 + 2 + 3) / 4, 1.5; a save half the time: 1.25
        out.push(e({acid:[1, 4]}), e({acid:4}, {scale:0.5, times:3}), e({acid:[0.5, 1.5]}), e({disease:[1, 4, '25 + con']}));
        human.resistance = {acid:1};
        out.push(e({acid:[1, 4]}));
        human.resistance = null;
        human.immunities = {acid:50};
        out.push(e({acid:[1, 4]}));
        human.immunities = null;
        // Two of a type together: their averages, less what stops them
        out.push(e([{hurts:{fire:[1, 4]}}, {hurts:{fire:2}, scale:0.5}]), e({acid:0.05}));
        return out;
    });
    expect(r).toEqual([2.5, 6, 1, 1.25, 1.5, 1.25, 3.5, 0]);
});
