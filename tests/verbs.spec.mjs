import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, pick, verbBtn, endBtn, said, hexBtn} from './helpers.mjs';

// Verbs (Maynard, 12-19: see Verbs.js): what's done with one thing to another, begun from
// either end; and the Inventory's sentence and Action column for them (see Ragdoll.js,
// _renderSay; RagdollControl's verbs). The liquids': pour, fill, soak, wring, drink.

test.beforeEach(async ({page}) => {
    await page.setViewportSize({width:1400, height:850});
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        Object.assign(g.gameMap.rules, {apPool:'10', pourCost:'0.5', transferCost:'0.25', fillCost:'0.5', soakCost:'0.5', wringCost:'0.5'});
        c.ap = g.apMax(c);
        c.inventory.items.length = 0;
    });
});

test('the things, what fits each end of a verb, why it can\'t be done, how much it moves, and doing it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), canteen = g.makeItem('canteen'), flask = g.makeItem('flask'), rag = g.makeItem('rag'),
            C = 'item:' + canteen.id, F = 'item:' + flask.id, R = 'item:' + rag.id,
            of = it => g.liquidIn(it)?.count ?? 0, thing = key => g.verbThing(c, key);
        g.addItem(canteen, g.makeItem('water', 900), true);
        for (const it of [canteen, flask, rag]) g.addItem(c, it, true);
        g.gameMap.terrain.set(g.key(1, 0), g.makeGround(1, 0, 'stream'));
        g.addToMix(0, 1, {water:200});      // (a film: only to soak a rag in)
        const out = {
            things:g.verbThings(c).map(t => t.key.replace(C, 'C').replace(F, 'F').replace(R, 'R') + ' ' + t.kind),
            fits:[
                g.verbFits(c, 'fill', 'src', thing('cell:1,0')), g.verbFits(c, 'fill', 'src', thing('cell:0,1')),
                g.verbFits(c, 'fill', 'src', thing('cell:0,0')), g.verbFits(c, 'pour', 'tgt', thing('cell:0,0')),
                g.verbFits(c, 'pour', 'src', thing(R)), g.verbFits(c, 'soak', 'tgt', thing(R)), g.verbFits(c, 'drink', 'src', thing(F))
            ],
            whys:[
                g.verbProblem(c, 'pour', C, F), g.verbProblem(c, 'pour', C, C), g.verbProblem(c, 'pour', F, C),
                g.verbProblem(c, 'pour', F, null), g.verbProblem(c, 'pour', C, null), g.verbProblem(c, 'fill', null, F),
                g.verbProblem(c, 'fill', 'cell:0,1', F), g.verbProblem(c, 'drink', 'cell:0,1'), g.verbProblem(c, 'wring', R, null),
                g.verbProblem(c, 'soak', null, R), g.verbProblem(c, 'pour', R, F), g.verbProblem(c, 'zap', C, F),
                g.verbProblem(c, 'pour', C, 'item:999')
            ],
            most:[
                g.verbAmount(c, 'pour', C).most, g.verbAmount(c, 'pour', C, F).most, g.verbAmount(c, 'pour', C, 'cell:0,0').most,
                g.verbAmount(c, 'fill', 'cell:1,0', F).most, g.verbAmount(c, 'soak', C, R).most,
                g.verbAmount(c, 'drink', C).most === g.doseOf(g.liquidIn(canteen)), g.verbAmount(c, 'pour', F), g.verbAmount(c, 'wring', R)
            ],
            costs:[g.verbCost(c, 'pour', C, F), g.verbCost(c, 'pour', C, 'cell:0,0'), g.verbCost(c, 'fill', 'cell:1,0', F)],
            // (What could be Pour's other end from the canteen; and Fill's, into the flask)
            ends:[
                g.verbEnds(c, 'pour', 'tgt', C).map(e => e.key.replace(F, 'F') + (e.problem ? '!' + e.problem : '')),
                g.verbEnds(c, 'fill', 'src', F).map(e => e.key.replace(C, 'C') + (e.problem ? '!' + e.problem : ''))
            ],
            did:[]
        };
        // Doing it: no more than so many milliliters, if said
        out.did.push(g.playerVerb(c, 'pour', C, F, 100), [of(canteen), of(flask)]);
        out.did.push(g.playerVerb(c, 'pour', C, 'cell:0,0', 50), [of(canteen), g.mixAt(0, 0)]);
        out.did.push(g.playerVerb(c, 'fill', 'cell:1,0', F, 20), of(flask));
        out.did.push(g.playerVerb(c, 'fill', C, F), [of(canteen), of(flask)]);
        out.did.push(g.playerVerb(c, 'soak', C, R, 30), [of(canteen), Math.round(g.soakedTotal(rag))]);
        out.did.push(g.playerVerb(c, 'wring', R, 'cell:-1,0', 4), [Math.round(g.soakedTotal(rag)), g.mixAt(-1, 0)]);
        out.did.push(g.playerVerb(c, 'pour', F, F), g.playerVerb(c, 'drink', F), of(flask) < 250, c.ap);
        return out;
    });
    expect(r.things).toEqual(['C flask', 'F flask', 'R absorbent', 'cell:0,0 cell', 'cell:1,-1 cell', 'cell:1,0 cell', 'cell:0,1 cell',
        'cell:-1,1 cell', 'cell:-1,0 cell', 'cell:0,-1 cell']);
    // (A cell's a source only with liquid there, a film too, having a rag; any cell in reach's
    // ground is a target)
    expect(r.fits).toEqual([true, true, false, true, false, true, true]);
    expect(r.whys).toEqual(['', 'there', 'empty', 'empty', '', '', 'thin', 'shallow', 'wrung', '', 'nowhere', 'missing', 'missing']);
    expect(r.most).toEqual([900, 250, 900, 250, 100, true, null, null]);
    expect(r.costs).toEqual([25, 50, 50]);
    expect(r.ends[0]).toEqual(['F', 'cell:0,0', 'cell:1,-1', 'cell:1,0', 'cell:0,1', 'cell:-1,1', 'cell:-1,0', 'cell:0,-1']);
    expect(r.ends[1]).toEqual(['C', 'cell:1,0', 'cell:0,1!thin']);
    expect(r.did).toEqual([
        true, [800, 100], true, [750, {water:50}], true, 120, true, [620, 250], true, [590, 30],
        true, [26, {water:4}], false, true, true, 1000 - 25 - 50 - 50 - 25 - 50 - 50 - 25
    ]);
});

test('the sentence tells two of a kind apart by where they are, or what\'s in them; what could be chosen is marked on the doll and the hexes', async ({page}) => {
    const RIGHT = 'doll/chest/arm#0/hand|hold|0';
    const ids = await page.evaluate(RIGHT => {
        const g = hc.app.game, c = g.getPlayerCore(), mk = kind => g.makeItem(kind),
            pack = mk('small_backpack'), canteen = mk('canteen'), other = mk('canteen'), held = mk('flask'), vial = mk('vial'), lying = mk('flask');
        g.addItem(canteen, g.makeItem('water', 900), true);
        for (const it of [pack, canteen, other, held]) g.addItem(c, it, true);
        g.equipAll(c);
        g.playerEquipAt(c, held.id, RIGHT);
        g.addItem(pack, vial, true);
        g.addItem(g.groundAt(1, -1, true), lying, true);
        c.ap = g.apMax(c);
        return {canteen:canteen.id, other:other.id, held:held.id, vial:vial.id, lying:lying.id};
    }, RIGHT);
    await page.keyboard.press('i');
    await pick(page, ids.canteen);
    await verbBtn(page, 'pour').click();
    const points = async (key, words) => {
        await endBtn(page, key).hover();
        await expect(said(page)).toContainText(words);
    };
    // (Two canteens carried as they are: what's in each)
    await expect(said(page)).toContainText('from your canteen (0.9 L water) into or onto');
    await points(ids.other, 'into your canteen (empty).');
    await points(ids.held, 'into the flask in your right hand.');
    await page.locator(`[data-toggle="${await page.evaluate(() => hc.app.game.getPlayerCore().inventory.items.find(it => it.kind === 'small_backpack').id)}"]`).click();
    await points(ids.vial, 'Pour 0.05 L of water from your canteen (0.9 L water) into the vial in your small backpack.');
    await hexBtn(page, 0).click();
    await points(ids.lying, 'into the flask on the ground north-east of you.');
    await points('cell:1,-1', 'Pour 0.9 L of water from your canteen (0.9 L water) onto the ground north-east of you.');
    // (Marked, as where something dragged could go is: the held flask's box, and every hex)
    const marked = await page.evaluate(() => [...document.querySelector('.hc-rag').model._endFb.keys()].sort());
    expect(marked).toEqual(['slot:' + RIGHT, ...[-1, 0, 1, 2, 3, 4, 5].map(dir => 'hex:' + dir)].sort());
    // (A row, a box or a hex clicked while it's being done only selects: it goes on)
    await page.locator(`[data-box="${RIGHT}"]`).click();
    await expect(said(page)).toContainText('[somewhere]');
    await endBtn(page, ids.held).click();
    expect(await page.evaluate(id => hc.app.game.liquidIn(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item)?.count, ids.held)).toBe(250);
});

test('begun from where it goes: a hex\'s ground, Pour onto…, what to pour chosen; Drink, not at once, waits for Do it', async ({page}) => {
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), canteen = g.makeItem('canteen');
        g.addItem(canteen, g.makeItem('water', 900), true);
        g.addItem(c, canteen, true);
        return canteen.id;
    });
    await page.keyboard.press('i');
    // (A hex with nothing on it: its cell itself selected, its ground's card)
    await hexBtn(page, 2).click();
    await expect(page.locator('.hc-rag-area.hex-items .hc-rag-lrow.cell.sel')).toContainText(T('inv-ground-name'));
    await expect(verbBtn(page, 'pour', 'hex-item')).toHaveText(T('btn-verb-pour-tgt'));
    await expect(verbBtn(page, 'fill', 'hex-item')).toHaveCount(0);
    await verbBtn(page, 'pour', 'hex-item').click();
    await expect(said(page)).toContainText('Pour [something] onto the ground south-east of you.');
    await expect(endBtn(page, id)).toHaveText(T('btn-end-pour-src'));
    await endBtn(page, id).hover();
    await expect(said(page)).toContainText('Pour 0.9 L of water from your canteen onto the ground south-east of you.');
    await endBtn(page, id).click();
    expect(await page.evaluate(() => hc.app.game.mixAt(0, 1))).toEqual({water:900});
    // Not at once: Drink is said, with what it costs on Do it; a dose, so not to be changed
    await page.evaluate(id => hc.app.game.addItem(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item, hc.app.game.makeItem('water', 900), true), id);
    await page.keyboard.press('i');
    await page.keyboard.press('i');
    await pick(page, id);
    await page.locator('[data-say="once"]').uncheck();
    await verbBtn(page, 'drink').click();
    await expect(said(page)).toContainText('Drink 0.25 L of water from your canteen.');
    await expect(page.locator('[data-say="amount"]')).toHaveCount(0);
    await expect(page.locator('[data-say="do"]')).toHaveText(T('btn-say-do', 0.25));
    const of = () => page.evaluate(id => hc.app.game.liquidIn(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item).count, id);
    expect(await of()).toBe(900);
    await page.locator('[data-say="cancel"]').click();
    await expect(said(page)).toHaveText(T('say-idle'));
    await verbBtn(page, 'drink').click();
    await page.locator('[data-say="do"]').click();
    expect(await of()).toBe(650);
    // (At once again: a preference, kept)
    await page.locator('[data-say="once"]').check();
    expect(await page.evaluate(() => hc.cfg.ACT_AT_ONCE)).toBe(true);
    await verbBtn(page, 'drink').click();
    expect(await of()).toBe(400);
});
