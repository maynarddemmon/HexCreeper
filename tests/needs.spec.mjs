import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, invBtn, pick, tabBtn, verbBtn, hexBtn} from './helpers.mjs';

/*  Thirst, hunger and fatigue (see Needs.js), and eating and drinking (Items.js). The tests
    pin the rules and items they're written for (base 100: 25, 75, 100; ticks, effects, food
    and water), whatever the data's tuning. */

const pinNeeds = page => page.evaluate(() => {
    const g = hc.app.game, r = g.gameMap.rules,
        set = (need, v) => Object.entries(v).forEach(([k, f]) => r[need + k] = f);
    for (const n of ['Thirst', 'Hunger', 'Fatigue']) {
        Object.assign(r, {['min' + n]:'0', ['lower' + n]:'25 * (con / 10)', ['upper' + n]:'75 * (con / 10)', ['max' + n]:'100 * (con / 10)'});
    }
    set('thirst', {TurnTick:'-0.25', ApTick:'-0.05', LowAPRecovery:'-0.25', HighAPRecovery:'0.1', LowHp:'0', HighHp:'0', MinMultiplier:'2'});
    set('hunger', {TurnTick:'-0.25', ApTick:'-0.05', LowAPRecovery:'0', HighAPRecovery:'0', LowHp:'-0.25', HighHp:'0.1', MinMultiplier:'2'});
    set('fatigue', {TurnTick:'-0.1', ApTick:'-0.15', LowStats:'0', HighStats:'0'});
    Object.assign(hc.items.get('mushroom_jerky'), {satiates:{'*':10}, quench:{'*':-2}, heals:{}, rests:{}});
    Object.assign(hc.items.get('centipede_jerky'), {satiates:{'*':15}, quench:{'*':-3}, heals:{}, rests:{}});
    Object.assign(hc.items.get('water'), {quench:{'*':25}, satiates:{}, heals:{}, rests:{}});
    for (const p of g.piecesOf('player')) g.giveNeeds(p);
});

test('your pieces have needs, starting at their upper; enemies don\'t; the bounds scale with con', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            e = g.addPiece('core', 'enemy', 4, 4, null, 'goblin'),
            tough = {level:1, stats:{...c.stats, con:20}},
            needsOf = (g, p) => Object.fromEntries(['thirst', 'hunger', 'fatigue'].map(n => [n, g.needValue(p, n)]));
        return [
            needsOf(g, c), g.hasNeeds(e), g.needBounds(c, 'thirst'), g.needRuleBounds(tough, 'hunger'),
            g.needLevel(c, 'fatigue')
        ];
    });
    expect(r).toEqual([{thirst:7500, hunger:7500, fatigue:7500}, false,
        {min:0, lower:2500, upper:7500, max:10000, baseMax:10000}, {min:0, lower:5000, upper:15000, max:20000}, 'mid']);
});

test('needs go down each turn, and for each action point spent, kept within their bounds', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            needsOf = (g, p) => Object.fromEntries(['thirst', 'hunger', 'fatigue'].map(n => [n, g.needValue(p, n)]));
        g.gameMap.rules.placeCost = '0';
        g.playerWait();
        out.push(needsOf(g, c));                // a turn: -0.25, -0.25, -0.1
        g.spend(c, 200);                        // 2 points: -0.1, -0.1, -0.3
        out.push(needsOf(g, c));
        g.changeNeed(c, 'thirst', -100000);
        g.changeNeed(c, 'hunger', 100000);
        out.push(needsOf(g, c));
        return out;
    });
    expect(r).toEqual([
        {thirst:7475, hunger:7475, fatigue:7490}, {thirst:7465, hunger:7465, fatigue:7460}, {thirst:0, hunger:10000, fatigue:7460}
    ]);
});

test('thirst: low, less AP back; high, more; at its min, twice as little', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), base = g.apRecovery(c), out = [];
        for (const v of [8000, 2500, 0]) {
            g.setNeed(c, 'thirst', v);
            out.push([g.needLevel(c, 'thirst'), g.apRecovery(c) - base, g.needWords(c)]);
        }
        return out;
    });
    expect(r).toEqual([['high', 10, 'Hydrated'], ['low', -25, 'Parched'], ['min', -50, 'Dehydrated']]);
});

test('hunger: low, HP lost each turn (in hundredths, and it can kill); high, HP back', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.placeCost = '0';
        g.gameMap.rules.hungerTurnTick = '0';
        g.fixMaxHp(c, 10);
        g.setNeed(c, 'hunger', 2000);                  // low: -0.25 a turn
        for (let i = 0; i < 4; i++) g.playerWait();
        out.push(g.hpOf(c));
        g.setNeed(c, 'hunger', 9000);                  // high: +0.1
        for (let i = 0; i < 10; i++) g.playerWait();
        out.push(g.hpOf(c));
        g.setNeed(c, 'hunger', 0);                     // starving: -0.5
        g.setHp(c, 1);
        g.playerWait();
        g.playerWait();
        out.push(g.over);
        return out;
    });
    expect(r).toEqual([9, 10, true]);
});

test('needs can change stats (fatigue\'s rules, 0 for now)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [g.statVars(c).str];
        g.setNeed(c, 'fatigue', 1000);
        out.push(g.statVars(c).str);
        g.gameMap.rules.fatigueLowStats = '-2';
        out.push(g.statVars(c).str, g.statRule('defense', c));
        return out;
    });
    expect(r).toEqual([10, 10, 8, 9]);
});

test('eating and drinking: a dose (what\'s left, if less, does less), for the consume cost', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.placeCost = '0';
        g.gameMap.rules.apPool = '10';
        c.inventory.items.length = 0;
        const jerky = g.makeItem('centipede_jerky', 2), flask = g.makeItem('flask');
        g.addItem(c, jerky);
        g.addItem(c, flask);
        g.addItem(flask, g.makeItem('water', 100));
        c.ap = g.apMax(c);
        out.push(g.playerConsume(c, jerky.id), jerky.count, g.needValue(c, 'hunger'), g.needValue(c, 'thirst'), c.ap);
        const water = flask.inventory.items[0];
        out.push(g.playerConsume(c, water.id), flask.inventory.items.length, g.needValue(c, 'thirst'));
        out.push(g.consumeProblem(c, flask.id));
        return out;
    });
    // Jerky: hunger +15, thirst -3; 100 mL of a 250 mL dose: thirst +10. A gain counts for
    // less the fuller the need (see Needs.consumedGain): from 75 of 100, +15 comes to
    // 25 × (1 - e^(-2 × 15/100)) = 6.48; from 71.99, +10 to 5.08. What takes from it (the
    // jerky's thirst) is as it is. Each less a hundredth for the 0.25 points it took (0.05
    // a point, rounded). (The flask, empty now, has nothing to drink.)
    expect(r).toEqual([true, 1, 8147, 7199, 975, true, 0, 7706, 'empty']);
});

test('fluids go only in what holds fluids; flasks fill from a stream or pool, and pieces drink from one', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.placeCost = '0';
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        const flask = g.makeItem('flask'), pouch = g.makeItem('belt_pouch'), water = g.makeItem('water', 10);
        g.addItem(c, flask);
        g.addItem(c, pouch);
        out.push(g.addProblem(c, water), g.addProblem(pouch, water), g.addProblem(flask, g.makeItem('dagger')), g.addProblem(flask, water));
        out.push(g.fillProblem(c, flask.id), g.fillProblem(c, pouch.id));
        g.gameMap.terrain.set(g.key(1, 0), g.makeGround(1, 0, 'pool'));
        out.push(g.fluidSources(c).map(s => s.ref + '@' + s.dir));
        out.push(g.playerFill(c, flask.id), g.countOf(flask, 'water'), g.itemLabel(flask.inventory.items[0]));
        g.setNeed(c, 'thirst', 1000);
        out.push(g.playerDrink(c, 'source:1,0'), g.needValue(c, 'thirst'));
        return out;
    });
    // (A drink: +25 from 9.99 (less a hundredth for the points it took): 90.01 × (1 - e^(-0.5)) = 35.42.)
    expect(r).toEqual(['fluid', 'fluid', 'solid', '', 'dry', 'unfillable', ['source:1,0@1'], true, 250, '0.25 L water', true, 4541]);
});

test('vitals are saved: needs, HP in hundredths, and what changes their max', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setNeed(c, 'thirst', 1234);
        g.setHp(c, 1.25);
        c.vitals.hp.addModifier({type:'wound', value:-50, description:'A cut.'});
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        const again = g.getPlayerCore();
        saved.pieces.find(p => p.id === again.id).vitals.thirst.value = 1;    // (a copy)
        return [g.needValue(again, 'thirst'), g.hpOf(again), again.vitals.hp.modifiers.map(m => m.toData()),
            g.maxHpOf(again)];
    });
    // (Its max HP is 2: less the modifier's half a point; its HP that less its wounds' 0.75:
    // see Vitals.js, Wounds)
    expect(r).toEqual([1234, 0.75, [{type:'wound', value:-50, description:'A cut.'}], 1.5]);
});

test('the Inventory eats, drinks and fills; the sheet shows needs', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask'), jerky = g.makeItem('mushroom_jerky');
        c.inventory.items.length = 0;
        g.addItem(c, flask);
        g.addItem(c, jerky);
        flask.expanded = true;
        g.gameMap.terrain.set(g.key(1, 0), g.makeGround(1, 0, 'stream'));
        g.setNeed(c, 'thirst', 2000);
        return {flask:flask.id, jerky:jerky.id};
    });
    await page.keyboard.press('i');
    // (The stream, in its cell's section, on its hex: see InventoryControl, sourceOf; its
    // cell's row named for it, Maynard, 12-20, in place of the ground's title)
    await page.locator('[data-hex="1"]').click();
    await expect(page.getByText(T('inv-fixture-near', 'Stream', T('dir-1')), {exact:true})).toBeVisible();
    await expect(page.getByText(T('inv-source-named', 'Stream', T('inv-source', 'water')), {exact:true})).toBeVisible();
    await pick(page, ids.jerky);
    await expect(invBtn(page, ids.jerky, 'eat')).toHaveAttribute('title', 'Eat mushroom jerky (a bite: thirst -2, hunger +4.53), for 0.25 action points.');
    // (Fill, begun from the flask: the stream's cell, east, the only thing it could be filled
    // from, so done at once, Maynard, 12-19; then Drink, from the stream itself, its cell
    // selected, nothing else being there: see Verbs.js)
    await pick(page, ids.flask);
    await verbBtn(page, 'fill').click();
    await expect(page.locator('.hc-rag-lrow[data-side="a"]', {hasText:'0.25 L water'})).toBeVisible();
    await expect(verbBtn(page, 'drink', 'hex-item')).toHaveAttribute('title', /^Drink from the stream east of you \(thirst \+/);
    await verbBtn(page, 'drink', 'hex-item').click();
    await tabBtn(page, 'character').click();
    await expect(page.getByText(T('sheet-hunger'), {exact:true}).last()).toBeVisible(); // (the sheet's: the info panel has a Hunger bar)
    // 20, less the ticks for the points spent (0.5 fill, 0.25 drink: 0.04), then +25 from the
    // stream, which from 19.96 of 100 comes to 80.04 × (1 - e^(-0.5)) = 31.49
    await expect(page.getByText('51/100', {exact:true}).last()).toBeVisible();
});

test('food by species: a species\' own value, else the nearest it extends, else "*", else 0', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            cake = hc.items.get('mold_cake'),
            as = species => g.consumeEffects({species}, cake).satiates;
        cake.satiates = {dwarf:100, orc:50, '*':5};
        const out = [hc.species.lineage('mountain_dwarf'), as('dwarf'), as('mountain_dwarf'), as('orc'), as('human')];
        cake.satiates = {dwarf:100, mountain_dwarf:90};
        out.push(as('mountain_dwarf'), as('human'), g.isConsumable(cake));
        // As a number: for any species. Less than a dose does as much less.
        // (pinned: the data tunes them)
        const stalk = Object.assign(hc.items.get('crawler_stalk'), {satiates:{'*':50}, heals:2.5});
        out.push(g.consumeEffects(c, stalk), g.consumeEffects(c, hc.items.get('water'), 100).quench);
        return out;
    });
    // (Not for a piece, as it is; for yours, with hunger and thirst at 75 of 100, what a
    // gain counts for then: see Needs.consumedGain.)
    const [effects, quench] = r.splice(-2);
    expect(r).toEqual([['mountain_dwarf', 'dwarf'], 100, 100, 50, 5, 90, 0, true]);
    expect(effects).toMatchObject({quench:0, heals:2.5, rests:0});
    expect(effects.satiates).toBeCloseTo(25 * (1 - Math.exp(-1)), 9);
    expect(quench).toBeCloseTo(25 * (1 - Math.exp(-0.2)), 9);
});

test('heals, hurts and rests: food can mend (or hurt, less resistance) and rest (or tire)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.gameMap.rules.placeCost = '0';
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        g.fixMaxHp(c, 10, 1);   // (fixed, as its max HP is worked out again: see syncMaxHp)
        const stalk = hc.items.get('crawler_stalk');
        stalk.rests = {'*':-20};
        const a = g.makeItem('crawler_stalk', 2);
        g.addItem(c, a);
        g.playerConsume(c, a.id);
        out.push(g.hpOf(c), g.needValue(c, 'fatigue'));
        // Hurting, by damage type: less the piece's resistance (as a goblin's to mold)
        stalk.heals = 0;
        stalk.hurts = {'poison.mold':5};
        hc.species.get('human').resistance = {'poison.mold':4};
        g.addItem(c, g.makeItem('crawler_stalk', 2));
        c.ap = g.apMax(c);
        out.push(g.consumeProblem(c, a.id));
        g.playerConsume(c, a.id);
        out.push(g.hpOf(c), c.wounds.map(w => w.type));
        hc.species.get('human').resistance = null;
        c.ap = g.apMax(c);
        g.playerConsume(c, a.id);
        out.push(g.over);
        return out;
    });
    // 2.5 HP; fatigue -20, less the eating's tick; 1 of mold poisoning's 5; the rest of it
    expect(r).toEqual([3.5, 7500 - 2000 - 4, '', 2.5, ['bludgeoning', 'poison.mold'], true]);
});

test('heals and hurts take ranges, rolled, and "crit": a critical wound, or healing critical ones too (Maynard, 12-12)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            wounds = () => c.wounds.map(w => [w.type, Math.round(100 * w.amount) / 100, w.isCrit]),
            ok = e => !!hc.items.parse({name:'x', volume:1, weight:1, dose:1, ...e}, 'x'),
            stalk = hc.items.get('crawler_stalk'),
            eat = () => {
                const a = g.makeItem('crawler_stalk', 1);
                g.addItem(c, a);
                c.ap = g.apMax(c);
                g.playerConsume(c, a.id);
            };
        out.push([
            {heals:[2, 5]}, {heals:{ALL:[5, 5, 'crit'], radiant:0}}, {hurts:{acid:[1, 5]}}, {hurts:{fire:[0, 12, 'crit']}},
            {hurts:{fire:[5, 1]}}, {hurts:{fire:[1, 5, true]}}, {heals:{ALL:[-1, 5]}}, {hurts:{PHYSICAL:[1, 2]}},
            {heals:5, healsCrit:true}
        ].map(ok));
        g.gameMap.rules.placeCost = '0';
        g.gameMap.rules.apPool = '10';
        g.fixMaxHp(c, 20, 20);
        g.combatRoll = () => 0.5;
        stalk.rests = {};
        // Hurts: 3 of acid's 1–5, a wound; 6 of fire's 0–12, a critical one (taking off the max)
        stalk.heals = 0;
        stalk.hurts = {acid:[1, 5], fire:[0, 12, 'crit']};
        out.push(g.consumeEffects(c, stalk, stalk.dose / 2).hurts);
        eat();
        out.push(wounds(), g.maxHpOf(c));
        // Heals: 3 of 2–4, not critical, only the acid wound; critical, the fire one first
        stalk.hurts = {};
        stalk.heals = {ALL:[2, 4]};
        eat();
        out.push(wounds());
        stalk.heals = {ALL:[2, 4, 'crit']};
        eat();
        out.push(wounds(), g.maxHpOf(c));
        // Critical for one type only: a fire wound's, not a cut's
        g.damage(c, [{type:'slashing', crit:2, dmg:0}], null);
        stalk.heals = {ALL:1, fire:[1, 1, 'crit']};
        eat();
        out.push(wounds());
        return out;
    });
    expect(r).toEqual([
        [true, true, true, true, false, false, false, false, false],
        {acid:[0.5, 2.5], fire:[0, 6, 'crit']},
        [['acid', 3, false], ['fire', 6, true]], 14,
        [['fire', 6, true]],
        [['fire', 3, true]], 17,
        [['fire', 2, true], ['slashing', 2, true]]
    ]);
});

test('the Inventory says a range, and what\'s critical: "HP +2–4 (critical)", "burn 1–5"', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), stalk = hc.items.get('crawler_stalk'), a = g.makeItem('crawler_stalk');
        stalk.rests = {};
        stalk.heals = {ALL:[2, 4, 'crit'], radiant:0};
        stalk.hurts = {acid:[1, 5], disease:[1, 5, 'crit', '25 + con']};
        c.stats.con = 10;
        c.inventory.items.length = 0;
        g.addItem(c, a);
        return a.id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    await expect(invBtn(page, id, 'eat')).toHaveAttribute('title',
        'Eat crawler stalk (a bite: hunger +15.8, HP +2–4 (critical), burn 1–5, disease 1–5 (critical, 35% to avoid)), for 0.25 action points.');
});

test('a hurt can have a save, a formula of stats: a d100 roll at or under it, none of it (blood\'s disease; Maynard, 12-12)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            wounds = () => c.wounds.map(w => [w.type, Math.round(100 * w.amount) / 100, w.isCrit]),
            ok = (hurts, heals = 0) => !!hc.items.parse({name:'x', volume:1, weight:1, dose:1, hurts, heals}, 'x'),
            shrugs = () => g.combatLog.filter(e => e.kind === 'shrug').map(e => hc.logText.logLine(e).replace(/^.* shrugs/, 'X shrugs')),
            liquid = (shares, ml) => ({id:g.nextItemId++, ...g.liquidOfShares(shares, ml)});
        out.push(hc.items.get('blood').hurts, [
            ok({disease:[1, 5, 'crit', '25 + con']}), ok({disease:[1, 5, '25 + con', 'crit']}), ok({disease:[1, 5, '25 + con']}),
            ok({disease:[1, 5, '25 + bogus']}), ok({disease:[1, 5, '25', '30']}), ok({disease:[1, 5, 'crit', 'crit']}),
            ok(null, [1, 5, '25'])
        ]);
        g.fixMaxHp(c, 20, 20);
        c.stats.con = 10;
        out.push(g.saveChance(c, '25 + con'), g.saveChance(c, '200'), g.saveChance(c, 'con - 50'));
        // A d100 of 51 doesn't make 35: 3 of 1–5, critical; 31 does: none, and it shrugs it off
        g.combatRoll = () => 0.5;
        g.consume(c, liquid({blood:1}, 250), 250);
        out.push(wounds(), shrugs());
        g.combatRoll = () => 0.3;
        g.consume(c, liquid({blood:1}, 250), 250);
        out.push(wounds(), shrugs());
        // Its stats as they are: con 4, 29, it doesn't (2 more, rolled as dice: disease aggregates)
        c.stats.con = 4;
        g.consume(c, liquid({blood:1}, 250), 250);
        out.push(wounds());
        // In a mix, blood's own, at its share
        out.push(g.consumeEffects(c, liquid({blood:0.5, water:0.5}, 250)).hurts);
        return out;
    });
    expect(r).toEqual([
        {disease:[1, 5, 'crit', '25 + con']},
        [true, true, true, false, false, false, false],
        35, 100, 0,
        [['disease', 3, true]], [],
        [['disease', 3, true]], ['X shrugs off the disease.'],
        [['disease', 5, true]],
        {disease:[0.5, 2.5, 'crit', '25 + con']}
    ]);
});

test('raising or lowering con scales the needs with their bounds (and the levelling sheet shows it)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.stats.con = 10;
        g.giveNeeds(c);
        g.setNeed(c, 'thirst', 5000);                  // half of 0 to 100
        g.setNeed(c, 'hunger', 10000);                 // full
        c.statPoints.available = 2;
        const preview = g.withStats(c, {con:2});
        const unchanged = g.needValue(c, 'thirst');
        g.spendStatPoints(c, {con:2});          // 0 to 120
        return [
            g.needValue(preview, 'thirst'), unchanged, g.needValue(c, 'thirst'), g.needValue(c, 'hunger'),
            g.needValue(c, 'fatigue'), g.needBounds(c, 'thirst').max
        ];
    });
    expect(r).toEqual([6000, 5000, 6000, 12000, 9000, 12000]);
});

test('a need\'s Stats: per stat ({stat:formula}) or one formula for all; max HP follows con', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), b = g.needBounds(c, 'fatigue'), out = [];
        g.gameMap.rules.maxHp = '10 + con';
        delete c.fixedHp;   // (the test core's)
        g.gameMap.rules.fatigueLowStats = {str:'-1', con:'-2'};
        g.gameMap.rules.thirstLowStats = '-1';
        c.stats.str = c.stats.con = c.stats.cha = 10;
        g.syncVitals(c);    // (its stats and rules changed)
        g.setHp(c, Infinity);
        const vars = () => {
            const v = g.statVars(c);
            return [v.str, v.con, v.cha];
        };
        out.push(vars(), g.maxHpOf(c));
        // Fatigue low: str -1, con -2, and max HP (and HP) down with con
        g.changeNeed(c, 'fatigue', b.lower - g.needValue(c, 'fatigue'));
        out.push(vars(), g.maxHpOf(c), g.hpOf(c));
        // At its min, twice as much; thirst low too, 1 off every stat
        g.changeNeed(c, 'fatigue', -g.needValue(c, 'fatigue'));
        g.changeNeed(c, 'thirst', g.needBounds(c, 'thirst').lower - g.needValue(c, 'thirst'));
        out.push(vars(), g.maxHpOf(c));
        // Rested again: max HP back up, HP not given back
        g.changeNeed(c, 'fatigue', b.upper);
        g.changeNeed(c, 'thirst', g.needBounds(c, 'thirst').upper);
        out.push(vars(), g.maxHpOf(c), g.hpOf(c));
        // The need's own bounds don't move with it.
        out.push(g.needBounds(c, 'fatigue').upper === b.upper);
        return out;
    });
    expect(r).toEqual([[10, 10, 10], 20, [9, 8, 10], 18, 18, [7, 5, 9], 15, [10, 10, 10], 20, 15, true]);
});

test('the data: fatigue, low, takes 1 from str, agl, dex, con and wil', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => hc.app.game.gameMap.rules.fatigueLowStats))
        .toEqual({str:'-1', agl:'-1', dex:'-1', con:'-1', wil:'-1'});
});

test('a Stats rule from a map: a formula, or {stat:formula} of known stats only', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const def = hc.attrs.exprTable('fatigueLowStats', '0', hc.STATS, hc.STAT_VARS),
            n = v => hc.attrs.normalize(def, v);
        return [n('-1'), n(-2), n({str:-1, con:'-con / 10'}), n({luck:-1}), n({str:'nope('}), n([1])];
    });
    expect(r).toEqual(['-1', '-2', {str:'-1', con:'-con / 10'}, undefined, undefined, undefined]);
});

test('the character sheet shows a stat its needs change as it is now, in red, its own in brackets', async ({page}) => {
    await startGame(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.fatigueLowStats = {str:'-1'};
        c.stats.str = 10;
        g.changeNeed(c, 'fatigue', g.needBounds(c, 'fatigue').lower - g.needValue(c, 'fatigue'));
        g.selectedId = c.id;
    });
    await page.keyboard.press('h');
    const row = page.locator('.myt-CharacterSheet .myt-SheetRow').filter({hasText:'Strength'});
    await expect(row).toContainText('9 (10)');
    expect(await row.locator('span').first().evaluate(e => e.style.color)).toBe('var(--dmg)');   // (red: colorError)
    // Not a stat it doesn't change
    await expect(page.locator('.myt-CharacterSheet .myt-SheetRow').filter({hasText:'Charisma'})).not.toContainText('(');
});

test('food and drink count for more the emptier hunger and thirst are: twice at the min, nothing at the max', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await pinNeeds(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            // What a gain of n hundredths of thirst does from thirst v, per hundredth
            per = (v, n) => {
                g.setNeed(c, 'thirst', v);
                return g.consumedGain(c, 'thirst', n) / n;
            },
            // Thirst after drinking quench points from v, at once or in sips
            drunk = (v, ...sips) => {
                g.setNeed(c, 'thirst', v);
                for (const n of sips) g.changeNeed(c, 'thirst', g.consumedGain(c, 'thirst', 100 * n));
                return g.needValue(c, 'thirst');
            };
        const out = {
            empty:per(0, 1), half:per(5000, 1), full:per(10000, 1),
            gulp:drunk(2000, 40), sips:drunk(2000, 10, 10, 10, 10),
            flood:drunk(9000, 1000),
            // Taking from it is as it is, however full
            salt:(() => {
                g.setNeed(c, 'thirst', 10000);
                return g.consumeEffects(c, hc.items.get('mushroom_jerky')).quench;
            })(),
            // No needs: as it is
            none:g.consumedGain({}, 'thirst', 500)
        };
        g.gameMap.rules.consumptionBenefitFactor = 3;
        out.three = per(0, 1);
        // 0: as it is, however full
        g.gameMap.rules.consumptionBenefitFactor = 0;
        out.zero = [per(0, 100), per(5000, 100), per(9000, 100)];
        return out;
    });
    expect(r.empty).toBeCloseTo(2, 3);
    expect(r.half).toBeCloseTo(1, 3);
    expect(r.full).toBe(0);
    // Sips add up to the gulp (but for rounding); and a flood never goes past the max
    expect(Math.abs(r.gulp - r.sips)).toBeLessThanOrEqual(2);
    expect(r.gulp).toBe(Math.round(2000 + 8000 * (1 - Math.exp(-0.8))));
    expect(r.flood).toBe(10000);
    expect(r.salt).toBe(-2);
    expect(r.none).toBe(500);
    expect(r.three).toBeCloseTo(3, 3);
    expect(r.zero).toEqual([1, 1, 1]);
});

test('a puddle a millimeter deep is enough to drink from, not to fill a flask; less is neither; mud takes as much as to fill (Maynard, 12-22)', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), flask = g.makeItem('flask'), key = 'cell:1,0',
            lay = mix => g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix, still:true})),
            now = () => [g.drinkProblem(c, 'source:1,0'), g.fillProblem(c, flask.id, 'source:1,0'),
                g.verbFits(c, 'drink', 'src', g.verbThing(c, key)), g.verbProblem(c, 'fill', key, 'item:' + flask.id)],
            out = {};
        c.inventory.items.length = 0;
        g.addItem(c, flask, true);
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        lay({water:1000});
        out.puddle = now();
        const thirst = c.vitals.thirst.value;
        out.drank = [g.playerDrink(c, 'source:1,0'), g.mixAt(1, 0).water, c.vitals.thirst.value > thirst];
        out.after = now();
        lay({water:8000, dirt:40000});
        out.mud = [g.surfaceAt(1, 0).id, ...now()];
        lay({water:10000});
        out.deep = now();
        lay({water:3000});
        return out;
    });
    expect(r).toEqual({
        puddle:['', 'dry', true, 'thin'], drank:[true, 750, true], after:['nowhere', 'dry', false, 'nowhere'],
        mud:['mud', 'nowhere', 'dry', false, 'nowhere'], deep:['', '', true, '']
    });
    // The Inventory: its hex says so, and Drink's there, Fill's off
    await page.keyboard.press('i');
    await hexBtn(page, 1).click();
    await expect(page.getByText(T('inv-source-shallow', 'water'))).toBeVisible();
    await verbBtn(page, 'drink', 'hex-item').click();
    expect(await page.evaluate(() => hc.app.game.mixAt(1, 0).water)).toBe(2750);
});
