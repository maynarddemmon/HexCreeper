import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, T, readData} from './helpers.mjs';

/*  Weariness and sleep (see Needs.js). Rules pinned: fatigue 0, 25, 75, 100 points (con 10),
    a tick of 1 a turn (thirst too, hunger none) and 0.5 an action point, weariness a tenth of
    it; nodding off from 1 at the lower to 25 at the upper, sleeping 20 turns, 4 fatigue and 1
    weariness a turn, thirst and hunger at half the rate. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT;
        Object.assign(g.gameMap.rules, {
            fatigueTurnTick:'-1', thirstTurnTick:'-1', hungerTurnTick:'0', fatigueApTick:'-0.5', thirstApTick:'0',
            hungerApTick:'0', minFatigue:'0', lowerFatigue:'25', upperFatigue:'75', maxFatigue:'100',
            fatigueWeariness:'0.1', sleepTurns:20, sleepingEffectFatigue:'4', sleepingEffectWeariness:'1',
            sleepingNeedsFactor:'0.5'
        });
        c.stats.con = 10;
        g.syncVitals(c);
        g.setNeed(c, 'fatigue', 50 * N);
        g.enemyPhase = () => {};
        g.selectedId = c.id;
        hc.view.draw();
    });
});

test('fatigue ticking down at or below its upper builds up weariness (a tenth of it) off its max', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT, out = [];
        g.playerWait();                         // a turn: -1, so 0.1
        out.push(g.weariness(c), g.needBounds(c, 'fatigue').max);
        g.spend(c, 30);                         // 0.3 of a point: -0.15, so 0.015, up to 0.02
        out.push(g.weariness(c), c.vitals.fatigue.modifiers.length);
        g.setNeed(c, 'fatigue', 80 * N);        // above its upper: none
        g.playerWait();
        out.push(g.weariness(c), g.needBounds(c, 'fatigue').baseMax);
        return out;
    });
    expect(r).toEqual([10, 9990, 12, 1, 12, 10000]);
});

test('rest stops at the effective max, if weariness has brought that below the upper', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT;
        Object.assign(g.gameMap.rules, {settleTurns:1, restTurns:50, restingEffectFatigue:'10'});
        g.changeWeariness(c, 30 * N);           // max 70: below the upper, 75
        g.playerRest(c);
        for (let i = 0; i < 6 && g.isResting(c); i++) g.playerWait();
        return [g.isResting(c), g.needValue(c, 'fatigue') / N, g.needBounds(c, 'fatigue').max / N];
    });
    expect(r).toEqual([false, 70, 70]);
});

test('a piece can sleep unless its fatigue\'s above its upper; less tired, it nods off longer', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT, out = [];
        for (const f of [10, 25, 50, 75, 76]) {
            g.setNeed(c, 'fatigue', f * N);
            out.push([g.sleepProblem(c), g.canSleep(c) ? g.nodOffTurns(c) : 0]);
        }
        g.setNeed(c, 'fatigue', 50 * N);
        out.push(g.playerSleep(c), g.sleepProblem(c), g.effectOn(c, 'nodding_off')?.countdown);
        return out;
    });
    expect(r).toEqual([['', 1], ['', 1], ['', 13], ['', 25], ['rested', 0], true, 'asleep', 13]);
});

test('nodding off holds fatigue; sleep raises it, lifting weariness, till it\'s none and full', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT, out = [];
        g.setNeed(c, 'fatigue', 25 * N);
        g.setNeed(c, 'thirst', 50 * N);
        g.changeWeariness(c, 3 * N);
        g.playerSleep(c);                       // nods off for a turn
        g.playerWait();
        out.push([g.effectOn(c, 'sleeping')?.countdown, g.needValue(c, 'fatigue') / N, g.weariness(c) / N,
            g.needValue(c, 'thirst') / N]);     // thirst at half the rate
        g.playerWait();
        out.push([g.needValue(c, 'fatigue') / N, g.weariness(c) / N]);
        let turns = 1;
        while (g.isAsleep(c) && turns < 30) {
            g.playerWait();
            turns++;
        }
        // 3 turns to lift the weariness, 19 (25 to 100, 4 a turn) to be full
        out.push([turns, g.needValue(c, 'fatigue') / N, g.weariness(c), c.vitals.fatigue.modifiers.length]);
        return out;
    });
    expect(r).toEqual([[20, 25, 3, 49.5], [29, 2], [19, 100, 0, 0]]);
});

test('sleeping, a piece sees nothing, can\'t act or be moved, and being hurt wakes it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.setNeed(a, 'fatigue', 25 * hc.VITAL_UNIT);
        g.playerWait();
        g.playerSleep(a);                       // nods off for a turn, then sleeps
        g.playerWait();
        out.push(g.isSleeping(a));
        // (Only the core sees: as far as its vision radius, 12, and no further, as a would.)
        const sight = g.cellsInSight();
        out.push(sight.has(g.key(12, 0)), sight.has(g.key(13, 0)), g.canAfford(a), g.canRest(a));
        // The core steps away: a stays
        for (let i = 0; i < 4; i++) {
            g.playerAct(c, c.x - 1, 0);
            g.playerWait();
        }
        out.push([a.x, a.y], a.parentId === c.id);
        g.damage(a, 1, null);
        out.push(g.isAsleep(a));
        return out;
    });
    expect(r).toEqual([true, true, false, false, false, [1, 0], true, false]);
});

test('nodding off can be called off: acting, being moved or resting wakes it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.setNeed(a, 'fatigue', 50 * hc.VITAL_UNIT);
        g.playerWait();
        // Acting
        g.playerSleep(c);
        out.push(g.canAfford(c));
        g.playerAct(c, c.x - 1, 0);
        out.push(g.isAsleep(c));
        // Being moved: a nods off, and the core swaps with it
        g.playerWait();
        g.playerSleep(a);
        const was = a.x;
        g.playerSwap(c, a);
        out.push(g.isAsleep(a), a.x !== was);
        // Resting
        g.playerWait();
        g.playerSleep(c);
        out.push(g.playerRest(c), g.isAsleep(c), g.isResting(c));
        return out;
    });
    expect(r).toEqual([true, false, false, true, true, false, true]);
});

test('sleeping, HP comes back as if hunger were high (no more if it is)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT, out = [];
        g.gameMap.rules.hungerHighHp = '0.5';
        g.fixMaxHp(c, 10, 5);
        g.setNeed(c, 'fatigue', 25 * N);
        const hunger = g.needBounds(c, 'hunger');
        g.setNeed(c, 'hunger', (hunger.lower + hunger.upper) / 2);   // mid: no HP of its own
        g.playerSleep(c);
        g.playerWait();                         // (nodding off: none)
        out.push(g.hpOf(c));
        g.playerWait();
        out.push(g.hpOf(c));
        g.setNeed(c, 'hunger', hunger.max);     // high: its own 0.5, and no more
        g.playerWait();
        out.push(g.hpOf(c));
        return out;
    });
    expect(r).toEqual([5, 5.5, 6]);
});

test('sleeping, the piece menu has only the character sheet\'s tabs', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, c);
        g.setNeed(c, 'fatigue', 25 * hc.VITAL_UNIT);
        g.playerWait();
        g.playerSleep(c);
        g.playerWait();
        g.selectedId = c.id;
        hc.view.draw();
    });
    await page.keyboard.press('Enter');
    const items = page.getByRole('menuitem').filter({visible:true});
    await expect(items.first()).toBeVisible();
    const enabled = await items.evaluateAll(els => els.filter(e => !e.classList.contains('disabled'))
        .map(e => e.textContent));
    expect(enabled).toEqual([T('btn-sheet') + ' (H)', T('btn-skills') + ' (⇧K)', T('btn-traits') + ' (⇧T)', T('btn-inventory') + ' (I)',
        T('btn-quests') + ' (⇧Q)']);
});

test('a piece of yours next to one asleep can rouse it with Use, for an action', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.setOrder(a, 'off');
        g.setNeed(a, 'fatigue', 50 * hc.VITAL_UNIT);
        g.playerWait();
        out.push(g.useActions(c, 1, 0));
        g.playerSleep(a);
        out.push(g.useActions(c, 1, 0), g.useTargets(c), g.useActions(a, 0, 0));
        const ap = c.ap;
        out.push(g.playerUse(c, 1, 0, 'rouse'), g.isAsleep(a), ap - c.ap);
        return out;
    });
    expect(r).toEqual([[], ['rouse'], [{x:1, y:0}], [], true, false, 100]);
});

test('nodding off, an enemy in its own sight rouses it; sleeping, it doesn\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.playerSleep(c);                       // 13 turns nodding off
        g.playerWait();
        const e = g.addPiece('core', 'enemy', 3, 0);
        g.playerWait();
        out.push(g.isAsleep(c));
        g.removePiece(e);
        g.setNeed(c, 'fatigue', 25 * hc.VITAL_UNIT);
        g.playerSleep(c);                       // a turn nodding off
        g.playerWait();
        g.addPiece('core', 'enemy', 3, 0);
        g.playerWait();
        out.push(!!g.effectOn(c, 'sleeping'));
        return out;
    });
    expect(r).toEqual([false, true]);
});

test('the turns go by by themselves only while all your pieces are down', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, c);
        g.setNeed(g.pieceAt(1, 0), 'fatigue', 50 * hc.VITAL_UNIT);
        g.playerWait();
        g.selectedId = c.id;
    });
    const turn = () => page.evaluate(() => hc.app.game.turn), t0 = await turn();
    await page.keyboard.press('Shift+S');
    await page.waitForTimeout(300);
    expect(await turn()).toBe(t0);
    // The other piece too: now all are down, and the turns go by till one is up again.
    await page.evaluate(() => {hc.app.game.selectedId = hc.app.game.pieceAt(1, 0).id;});
    await page.keyboard.press('Shift+R');
    await expect(page.getByText(T('rest-done'))).toBeVisible({timeout:20000});
    expect(await turn()).toBeGreaterThan(t0 + 5);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return [g.isAsleep(g.getPlayerCore()), g.isDown(g.pieceAt(1, 0))];
    })).toEqual([true, false]);
});

test('a click doesn\'t stop the turns going by while all your pieces are down; a key does', async ({page}) => {
    const turn = () => page.evaluate(() => hc.app.game.turn);
    await page.keyboard.press('Shift+S');
    await expect.poll(turn).toBeGreaterThan(2);
    const [x, y] = await cellOnPage(page, 3, -2);
    await page.mouse.click(x, y);
    const t = await turn();
    await expect.poll(turn).toBeGreaterThan(t + 2);
    await page.keyboard.press('k');
    await page.waitForTimeout(100);
    const stopped = await turn();
    await page.waitForTimeout(200);
    expect(await turn()).toBe(stopped);
});

test('the bars show what a lowered max is short of the base one, and what a raised one is over it', async ({page}) => {
    // (The widths of the fatigue bar's lost and extra parts: its track's first two)
    const widths = () => page.evaluate(() => {
        const bar = [...document.querySelectorAll('.myt-HudBar')].find(e => e.textContent.includes('Fatigue')),
            track = [...bar.querySelectorAll('div')].find(d => d.style.backgroundColor === 'var(--grid)');
        return [...track.children].slice(0, 2).map(d => Math.round(d.getBoundingClientRect().width));
    });
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.changeWeariness(c, 2500);
        hc.view.draw();
    });
    await expect.poll(async () => (await widths())[0]).toBeGreaterThan(0);
    const lowered = await widths();
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.changeWeariness(c, -2500);
        c.vitals.fatigue.addModifier({type:'blessing', value:2500, description:''});
        hc.view.draw();
    });
    await expect.poll(async () => (await widths())[1]).toBeGreaterThan(0);
    const raised = await widths();
    expect(lowered[0]).toBeGreaterThan(0);
    expect(lowered[1]).toBe(0);
    expect(raised[0]).toBe(0);
    expect(raised[1]).toBeGreaterThan(0);
});

test('after a rest a piece is restless, and after a sleep wakeful, for half the turns it rested or slept', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT, out = [];
        Object.assign(g.gameMap.rules, {settleTurns:1, restTurns:5, restingEffectFatigue:'0', sleepTurns:4});
        // Settling called off: nothing
        g.playerRest(c);
        g.breakRest(c);
        out.push(c.effects.length);
        // A rest of 5 turns, run out: restless for 3
        g.playerRest(c);
        for (let i = 0; i < 6; i++) g.playerWait();
        out.push(g.isResting(c), g.effectOn(c, 'restless')?.countdown, g.restProblem(c));
        // A sleep of 4 turns, cut short after 2 by being hurt: wakeful for 1
        g.setNeed(c, 'fatigue', 25 * N);
        g.playerSleep(c);
        for (let i = 0; i < 3; i++) g.playerWait();
        g.damage(c, 1);
        out.push(g.effectOn(c, 'wakeful')?.countdown, g.sleepProblem(c));
        g.playerWait();
        g.playerWait();
        out.push(g.sleepProblem(c));
        return out;
    });
    expect(r).toEqual([0, false, 3, 'restless', 1, 'wakeful', '']);
});

test('hovering a status effect\'s icon says what it is, and for how many more turns', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.addEffect(c, 'exhausted', 3);
        // (A weapon in hand, so it has no fist over it: see RenderPieces.drawIcons)
        const dagger = g.makeItem('dagger');
        g.addItem(c, dagger);
        dagger.equipped = true;
        hc.view.draw();
    });
    // (Its icon is drawn once it's loaded: then it's in effectHits. A draw is put off till
    // the next frame, so effectHits may still be the last one's, with the fist over the core
    // before it had the dagger: the effect's, by its words.)
    const where = () => page.evaluate(() => {
        hc.view.draw();
        const name = hc.effects.get('exhausted').name,
            h = hc.view.effectHits?.find(e => e.text.startsWith(name + ':')), r = hc.view.canvas.getBoundingClientRect();
        return h ? [r.left + h.x + h.size / 2, r.top + h.y + h.size / 2] : null;
    });
    await expect.poll(where).not.toBeNull();
    const hit = await where();
    await page.mouse.move(...hit);
    const kind = await page.evaluate(() => hc.effects.get('exhausted'));
    await expect.poll(() => page.evaluate(() => hc.view.canvas.title))
        .toBe(T('effect-tip-turns', kind.name, kind.description, 3));
});

test('an icon\'s tooltip follows what\'s drawn under the pointer, though it hasn\'t moved: the effect gone and the weapon put away, the fist\'s', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.addEffect(c, 'exhausted', 3);
        // (A weapon in hand, so it has no fist over it: see RenderPieces.drawIcons)
        const dagger = g.makeItem('dagger');
        g.addItem(c, dagger);
        dagger.equipped = true;
    });
    const kind = await page.evaluate(() => hc.effects.get('exhausted'));
    // (The effect's icon drawn: then where it is)
    const where = () => page.evaluate(name => {
        hc.view.render(performance.now());
        const h = hc.view.effectHits?.find(e => e.text.startsWith(name + ':')), r = hc.view.canvas.getBoundingClientRect();
        return h ? [r.left + h.x + h.size / 2, r.top + h.y + h.size / 2] : null;
    }, kind.name);
    await expect.poll(where).not.toBeNull();
    await page.mouse.move(...await where());
    await expect.poll(() => page.evaluate(() => hc.view.canvas.title)).toBe(T('effect-tip-turns', kind.name, kind.description, 3));
    // Its effect over and its weapon put away, the pointer still: the fist's, once drawn
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.removeEffect(c, 'exhausted');
        for (const it of c.inventory.items) it.equipped = false;
        hc.view.draw();
    });
    await expect.poll(() => page.evaluate(() => hc.view.canvas.title)).toBe(T('effect-tip-unarmed'));
});

test('a bar\'s fill narrower than the bar is tall is no taller than it\'s wide', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setNeed(c, 'fatigue', 50);  // half a point of a hundred
        hc.view.draw();
    });
    const fill = () => page.evaluate(() => {
        const bar = [...document.querySelectorAll('.myt-HudBar')].find(e => e.textContent.includes('Fatigue')),
            track = [...bar.querySelectorAll('div')].find(d => d.style.backgroundColor === 'var(--grid)'),
            {width, height} = track.children[3].getBoundingClientRect();
        return [width, height];
    });
    await expect.poll(async () => (await fill())[0]).toBeGreaterThan(0);
    const [width, height] = await fill();
    expect(height).toBeLessThanOrEqual(width + 0.01);
});

test('a rest that ends with fatigue at its upper (nothing else on the piece) makes it restless too', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT;
        Object.assign(g.gameMap.rules, {settleTurns:1, restTurns:50, restingEffectFatigue:'10'});
        g.setNeed(c, 'fatigue', 50 * N);
        g.playerRest(c);
        for (let i = 0; i < 6 && g.isResting(c); i++) g.playerWait();
        return [g.isResting(c), g.needValue(c, 'fatigue') / N, g.effectOn(c, 'restless')?.countdown];
    });
    // 3 turns resting (50 to 75, 10 a turn): restless for 2
    expect(r).toEqual([false, 75, 2]);
});

test('effects with the same icon (the cooldowns\' hourglass) share one, its tooltip a line for each', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.addEffect(c, 'restless', 3);
        g.addEffect(c, 'wakeful', 1);
        // (A weapon in hand, so it has no fist over it: see RenderPieces.drawIcons)
        const dagger = g.makeItem('dagger');
        g.addItem(c, dagger);
        dagger.equipped = true;
        hc.view.draw();
    });
    // (Once the hourglass is drawn, by its words: effectHits may still be the last draw's,
    // with the fist over the core before it had the dagger)
    await expect.poll(() => page.evaluate(() => {
        hc.view.draw();
        const hits = hc.view.effectHits ?? [];
        return hits.some(h => h.text.startsWith(hc.effects.get('restless').name + ':')) ? hits.length : 0;
    })).toBe(1);
    const [restless, wakeful] = await page.evaluate(() => [hc.effects.get('restless'), hc.effects.get('wakeful')]);
    expect(await page.evaluate(() => hc.view.effectHits[0].text)).toBe(
        T('effect-tip-turns', restless.name, restless.description, 3) + '\n' +
        T('effect-tip-turn', wakeful.name, wakeful.description, 1)
    );
});

test('the data: weariness lifts twice as fast in sleep once fatigue is above its upper', async ({page}) => {
    const rule = readData('rules.json5', {real:true}).rules.sleepingEffectWeariness,
        r = await page.evaluate(rule => {
            const g = hc.app.game, c = g.getPlayerCore(), N = hc.VITAL_UNIT;
            g.gameMap.rules.sleepingEffectWeariness = rule;
            return [50, 75, 76].map(f => {
                g.setNeed(c, 'fatigue', f * N);
                return g.sleepRule('sleepingEffectWeariness', c);
            });
        }, rule);
    expect(r).toEqual([0.2, 0.2, 0.4]);
});
