import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T, pick, putTerrain, verbBtn, endBtn, said, saidText, sayClosed, pourAll, atOnce, hexBtn, putBtn, invRow, invBtn, putFixture, sheetTab, cellOnPage} from './helpers.mjs';

// Verbs (Maynard, 12-19: see Verbs.js): what's done with one thing to another, begun from
// either end; and the Inventory's sentence and Action column for them (see Ragdoll.js,
// _renderSay; RagdollControl's verbs). The liquids': pour, fill, soak, wring, drink; and
// Put (Move… as was; Take, Drop, Equip, Buy, Sell and the rest are Put with one end
// implied: see RagdollControl's planFor).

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
        // (The canteen's water, itself: to drink from its own row, Maynard, 12-19)
        const W = 'item:' + g.liquidIn(canteen).id, out = {
            things:g.verbThings(c).map(t => t.key.replace(W, 'W').replace(C, 'C').replace(F, 'F').replace(R, 'R') + ' ' + t.kind),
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
    expect(r.things).toEqual(['C flask', 'W liquid', 'F flask', 'R absorbent', 'cell:0,0 cell', 'cell:1,-1 cell', 'cell:1,0 cell', 'cell:0,1 cell',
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
    await hexBtn(page, 0).click();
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
    await points(ids.lying, 'into the flask on the ground north-east of you.');
    await points('cell:1,-1', 'Pour 0.9 L of water from your canteen (0.9 L water) onto the ground north-east of you.');
    // (Marked, as where something dragged could go is: the held flask's box, and every hex)
    const marked = await page.evaluate(() => [...document.querySelector('.hc-rag').model._endFb.keys()].sort());
    expect(marked).toEqual(['slot:' + RIGHT, ...[-1, 0, 1, 2, 3, 4, 5].map(dir => 'hex:' + dir)].sort());
    // (A row clicked while it's being done only selects, it goes on; a box or a hex that's
    // marked is chosen: Maynard, 12-22)
    await invRow(page, ids.held).click();
    await expect(said(page)).toContainText('[somewhere]');
    await page.locator(`[data-box="${RIGHT}"]`).click();
    await pourAll(page);
    expect(await page.evaluate(id => hc.app.game.liquidIn(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item)?.count, ids.held)).toBe(250);
});

test('begun from where it goes: a hex\'s ground, Pour onto…, what to pour chosen; with only one thing it could be, only how much asked; Drink, done at once, At once or not', async ({page}) => {
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), canteen = g.makeItem('canteen'), flask = g.makeItem('flask');
        g.addItem(canteen, g.makeItem('water', 900), true);
        g.addItem(flask, g.makeItem('water', 100), true);
        g.addItem(c, canteen, true);
        g.addItem(c, flask, true);
        return canteen.id;
    });
    await page.keyboard.press('i');
    // (A hex with nothing on it: its cell itself selected, its ground's card)
    await hexBtn(page, 2).click();
    await expect(page.locator('.hc-rag-lrow.cell.sel[data-side="b"]')).toContainText(T('inv-ground-name'));
    await expect(verbBtn(page, 'pour', 'hex-item')).toHaveText(T('btn-verb-pour-tgt'));
    await expect(verbBtn(page, 'fill', 'hex-item')).toHaveCount(0);
    await verbBtn(page, 'pour', 'hex-item').click();
    await expect(said(page)).toContainText('Pour [something] onto the ground south-east of you.');
    await expect(endBtn(page, id)).toHaveText(T('btn-end-pour-src'));
    await endBtn(page, id).hover();
    await expect(said(page)).toContainText('Pour 0.9 L of water from your canteen onto the ground south-east of you.');
    await endBtn(page, id).click();
    await pourAll(page);
    expect(await page.evaluate(() => hc.app.game.mixAt(0, 1))).toEqual({water:900});
    // (The flask's all that's left to pour: only how much is asked, At once or not)
    await atOnce(page, false);
    await verbBtn(page, 'pour', 'hex-item').click();
    await pourAll(page);
    expect(await page.evaluate(() => hc.app.game.mixAt(0, 1))).toEqual({water:1000});
    // Drink: done to the piece itself, so at once, At once or not; a dose
    await page.evaluate(id => hc.app.game.addItem(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item, hc.app.game.makeItem('water', 900), true), id);
    await page.keyboard.press('i');
    await page.keyboard.press('i');
    await pick(page, id);
    const of = () => page.evaluate(id => hc.app.game.liquidIn(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item).count, id);
    await verbBtn(page, 'drink').click();
    await sayClosed(page);
    expect(await of()).toBe(650);
    await atOnce(page, true);
    await verbBtn(page, 'drink').click();
    expect(await of()).toBe(400);
});

test('the sentence is hidden while nothing\'s being done, opening and closing over half a second over the areas, which give it its room as it does, the doll still (Maynard, 12-19); as high as what it says; its Do it and Cancel in its flow, no help in words', async ({page}) => {
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), canteen = g.makeItem('canteen');
        g.addItem(canteen, g.makeItem('water', 900), true);
        g.addItem(c, canteen, true);
        return canteen.id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    const say = page.locator('.hc-rag-say'),
        at = () => page.evaluate(() => {
            const r = el => document.querySelector(el).getBoundingClientRect();
            const say = r('.hc-rag-say'), areas = r('.hc-rag-area'), sent = document.querySelector('.hc-rag-sent');
            return {say:say.height, sayTop:say.top, areas:areas.top, areasH:areas.height, list:r('.hc-rag-area').top,
                right:r('.hc-rag-right').top, bottom:r('.hc-rag-right').bottom, stage:r('.hc-rag-stage').top,
                page:r('.hc-rag').height, sent:sent?.offsetHeight ?? 0};
        }),
        closed = await at();
    expect(closed.say).toBe(0);
    expect(await say.evaluate(el => el.inert)).toBe(true);
    // Opening: on its way (not there at once), the areas under it moving down with it as it
    // does (Maynard's bug: they didn't, till the window was resized), shorter by as much;
    // then as high as what it says (two lines at least) and the gap under it. The doll doesn't
    // move; it's all as high as it was.
    await verbBtn(page, 'pour').click();
    await page.waitForTimeout(120);
    const between = await at();
    expect(between.say).toBeGreaterThan(0);
    expect(between.sent).toBeGreaterThanOrEqual(22);
    expect(between.say).toBeLessThan(Math.max(44, between.sent) + 12);
    expect(between.sayTop).toBeCloseTo(closed.right, 0);
    expect(between.areas - between.sayTop).toBeCloseTo(between.say, 0);
    expect(between.areasH).toBeCloseTo(closed.areasH - between.say, 0);
    expect(between.stage).toBeCloseTo(closed.stage, 0);
    await expect.poll(async () => { const a = await at(); return a.say - Math.max(44, a.sent); }).toBe(12);
    await expect(page.locator('.hc-rag.sliding')).toHaveCount(0);
    const open = await at();
    expect(open.right).toBeCloseTo(closed.right, 0);
    expect(open.list - closed.list).toBeCloseTo(open.say, 0);
    expect(open.areasH).toBeCloseTo(closed.areasH - open.say, 0);
    expect(open.stage).toBeCloseTo(closed.stage, 0);
    expect(open.bottom).toBeCloseTo(closed.bottom, 0);
    expect(open.page).toBeCloseTo(closed.page, 0);
    // Only the sentence and Cancel, Cancel in its flow, right after the words, on their
    // last line: no help in words
    await expect(said(page)).toHaveText(/^Pour 0\.9 L of water from your canteen into or onto \[somewhere\]\.\s*Cancel$/);
    const sent = await said(page).boundingBox(), cancel = await page.locator('[data-say="cancel"]').boundingBox();
    expect(Math.abs(cancel.y + cancel.height / 2 - (sent.y + sent.height - 11))).toBeLessThan(4);
    // Open, it only grows (Maynard, 12-19: what's under it not moving back and forth): an
    // end pointed at, said, and not, it's as high as it was
    const high = open.say;
    await page.locator('.hc-rag-abtn').first().hover();
    await expect(said(page)).not.toContainText('[somewhere]');
    await page.locator('.hc-rag-top').hover();
    await expect(said(page)).toContainText('[somewhere]');
    await expect(page.locator('.hc-rag.sliding')).toHaveCount(0);
    expect((await at()).say).toBeGreaterThanOrEqual(high);
    // Closing (Cancel): its words left in it till it's gone; then all as it was
    await page.locator('[data-say="cancel"]').click();
    await page.waitForTimeout(120);
    expect((await at()).say).toBeGreaterThan(0);
    await expect(said(page)).toContainText('Pour');
    await expect.poll(async () => (await at()).say).toBe(0);
    await sayClosed(page);
    const again = await at();
    expect(again.list).toBeCloseTo(closed.list, 0);
    expect(again.areasH).toBeCloseTo(closed.areasH, 0);
    expect(again.page).toBeCloseTo(closed.page, 0);
});

// Your piece with a small backpack on, a long sword and a dagger, a chest north-east with a
// club in it, open; what's laid on the ground under it, given
const putSetUp = (page, lay = []) => page.evaluate(lay => {
    const g = hc.app.game, c = g.getPlayerCore(), give = kind => {
            const it = g.makeItem(kind);
            g.addItem(c, it, true);
            return it;
        },
        pack = give('small_backpack'), sword = give('long_sword'), dagger = give('dagger');
    c.stats.str = c.stats.con = 18;
    g.equipAll(c);
    const [x, y] = g.neighbors(c.x, c.y)[0], chest = g.makeFixture(x, y, 'chest', () => 0, 'feature'), club = g.makeItem('club');
    chest.revealedAt = g.turn;
    chest.state.open = true;
    g.gameMap.fixtures.set(g.key(x, y), chest);
    g.addItem(chest, club, true);
    const laid = lay.map(([kind, n]) => {
        const it = g.makeItem(kind, n);
        g.addItem(g.groundAt(c.x, c.y, true), it, true);
        return it.id;
    });
    return {pack:pack.id, sword:sword.id, dagger:dagger.id, club:club.id, laid};
}, lay);
const where = (page, id) => page.evaluate(id => {
    const g = hc.app.game, found = g.reachItem(g.getPlayerCore(), id);
    return found ? found.top.ref === 'piece' ? (found.holder === g.getPlayerCore() ? 'piece' : found.holder.id) : found.top.ref : null;
}, id);

test('Put… (Maynard, 12-19: Move… as a verb): said, every place it could go lit, Put in on what holds things, a box or a hex clicked; At once off, Do it', async ({page}) => {
    const ids = await putSetUp(page);
    await page.keyboard.press('i');
    await pick(page, ids.dagger);
    await putBtn(page, ids.dagger).click();
    await expect(putBtn(page, ids.dagger)).toHaveClass(/\blit\b/);
    await expect(said(page)).toContainText('Put your dagger [somewhere].');
    // (Somewhere it could go, pointed at, a hex: what it would do said in the sentence, no
    // tip by the pointer, Maynard, 12-19; away, as it was)
    await hexBtn(page, 1).hover();
    await expect(said(page)).toContainText(/^Put your dagger onto the ground .+ of you\. .*action point/);
    await expect(page.locator('.hc-rag-tip')).toBeHidden();
    await page.locator('.hc-rag-top').hover();
    await expect(said(page)).toContainText('Put your dagger [somewhere].');
    // (The pack's row: Put in; your list's headings' Action: Put away not, the dagger being
    // put away)
    await expect(endBtn(page, ids.pack)).toHaveText(T('btn-end-put-in'));
    await expect(page.locator('.hc-rag-ltot[data-side="a"] [data-end]')).toHaveCount(0);
    // (Pointed at: what it would be)
    await endBtn(page, ids.pack).hover();
    await expect(said(page)).toContainText('Put your dagger into the small backpack on your back.');
    await endBtn(page, ids.pack).click();
    await sayClosed(page);
    expect(await where(page, ids.dagger)).toBe(ids.pack);
    // (Still selected, the pack opened to show it, opened in its row: Maynard, 12-19)
    await expect(page.locator(`[data-toggle="${ids.pack}"]`)).toHaveAttribute('aria-expanded', 'true');
    await expect(page.locator(`.hc-rag-lrow[data-item="${ids.dagger}"] + .hc-rag-card`)).toHaveCount(1);
    // A hex clicked: there; At once off, waiting for Do it
    await atOnce(page, false);
    await putBtn(page, ids.dagger).click();
    await hexBtn(page, 1).click();
    await expect(said(page)).toContainText(/^Put the dagger in your small backpack onto the ground .+ of you\./);
    expect(await where(page, ids.dagger)).toBe(ids.pack);
    await page.locator('[data-say="do"]').click();
    await sayClosed(page);
    expect(await where(page, ids.dagger)).toMatch(/^near:/);
});

test('begun from where it goes: Put into… a container, Put onto… a hex\'s ground, Put into… a chest (Maynard, 12-19); with one thing it could be, done at once; Put…, then your list\'s headings\' Action, Take', async ({page}) => {
    const ids = await putSetUp(page, [['rock', 1], ['iron_helm', 1]]);
    const [rock, helm] = ids.laid;
    await page.keyboard.press('i');
    // The pack: Put into…, what could go in it under Action (not itself, nor what's worn
    // that can't come off)
    await pick(page, ids.pack);
    await verbBtn(page, 'put', 'item', 'tgt').click();
    await expect(said(page)).toContainText('Put [something] into the small backpack on your back.');
    await expect(endBtn(page, ids.pack)).toHaveCount(0);
    await expect(endBtn(page, ids.sword)).toHaveText(T('btn-end-put-put'));
    await expect(endBtn(page, rock)).toHaveText(T('btn-end-put-put'));
    await endBtn(page, rock).click();
    await sayClosed(page);
    expect(await where(page, rock)).toBe(ids.pack);
    // The helm: Put…, then your list's headings' Action (Maynard, 12-19: no Carrying, no
    // Take… on it), Take
    await pick(page, helm);
    await putBtn(page, helm).click();
    const take = page.locator('.hc-rag-ltot[data-side="a"] [data-end="holder:piece"]');
    await expect(take).toHaveText(T('btn-end-put-take'));
    await take.click();
    const carried = id => page.evaluate(id => hc.app.game.findItem(hc.app.game.getPlayerCore(), id) != null, id);
    expect(await carried(helm)).toBe(true);
    await sayClosed(page);
    // The ground east, its cell's card (nothing else there: selected, opened): Put onto…,
    // the sword chosen
    await hexBtn(page, 1).click();
    await expect(page.locator('.hc-rag-lrow.cell[data-side="b"]')).toHaveClass(/\bsel\b/);
    await verbBtn(page, 'put', 'hex-item').click();
    await expect(said(page)).toContainText(/^Put \[something\] onto the ground .+ of you\./);
    await endBtn(page, ids.sword).click();
    expect(await where(page, ids.sword)).toMatch(/^near:/);
    // The chest, north-east: Put into… on its heading
    await hexBtn(page, 0).click();
    await page.locator('[data-side="b"] .hc-rag-hacts [data-verb="put"]').click();
    await expect(said(page)).toContainText(/^Put \[something\] into the chest north-east of you\./);
    await endBtn(page, ids.dagger).click();
    expect(await where(page, ids.dagger)).toMatch(/^fixture:/);
});

test('a shop: Sell… on its heading, Sell on what it buys; dragged onto its list, sold; a stack, how many said (Maynard, 12-19)', async ({page}) => {
    const ids = await putSetUp(page);
    await putFixture(page, 1, 0, 'store_counter');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), darts = g.makeItem('dart', 6);
        g.addItem(c, darts, true);
        return {darts:darts.id, east:g.neighbors(0, 0).findIndex(([x, y]) => x === 1 && y === 0), gold:g.countOf(c, 'gold_coin')};
    });
    const gold = () => page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'gold_coin'));
    await page.keyboard.press('i');
    await hexBtn(page, r.east).click();
    const sell = page.locator('[data-side="b"] .hc-rag-hacts [data-verb="put"]');
    await expect(sell).toHaveText(T('btn-verb-put-tgt-shop'));
    await sell.click();
    await expect(said(page)).toContainText('Sell [something].');
    await expect(endBtn(page, ids.dagger)).toHaveText(T('btn-end-put-sell'));
    await endBtn(page, ids.dagger).click();
    await sayClosed(page);
    expect(await where(page, ids.dagger)).toBe(null);
    expect(await gold()).toBeGreaterThan(r.gold);
    // The darts' row, dragged onto the shop's list (its title: Maynard, 12-20, the hex's list
    // one grid, its parts' titles rows of it): how many?
    const before = await gold(), from = await invRow(page, r.darts).boundingBox(),
        to = await page.locator('[data-side="b"] .hc-rag-sech').last().boundingBox();
    await page.mouse.move(from.x + 40, from.y + from.height / 2);
    await page.mouse.down();
    await page.mouse.move(from.x + 50, from.y + from.height / 2 + 10, {steps:3});
    await page.mouse.move(to.x + 60, to.y + to.height / 2, {steps:6});
    await page.mouse.up();
    await expect.poll(() => saidText(page)).toMatch(/^Sell 6 of your darts for \d+ gold\./);
    // (Too few to fetch a coin: why, and Do it off)
    await page.locator('[data-say="ml"]').fill('2');
    await expect.poll(() => saidText(page)).toContain('Sell 2 of your darts for 0 gold. ' + T('inv-why-worthless'));
    await expect(page.locator('[data-say="do"]')).toHaveClass(/disabled/);
    await page.locator('[data-say="ml"]').fill('6');
    await page.locator('[data-say="do"]').click();
    await expect.poll(() => page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'dart'))).toBe(0);
    expect(await gold()).toBeGreaterThan(before);
});

test('the sentence\'s [somewhere] opens a menu of what could be it (Maynard, 12-19), grouped, each once, only what could; pointed at, said; chosen, done; Esc closes it, then stops; ▸ still opens a container while putting', async ({page}) => {
    const ids = await putSetUp(page, [['rock', 1]]);
    const [rock] = ids.laid;
    await page.keyboard.press('i');
    await pick(page, rock);
    await putBtn(page, rock).click();
    // (▸ on the pack's row, while putting: it opens, the rock not put there)
    await page.locator(`[data-toggle="${ids.pack}"]`).click();
    await expect(page.locator(`[data-toggle="${ids.pack}"]`)).toHaveAttribute('aria-expanded', 'true');
    expect(await where(page, rock)).toBe('ground');
    await page.locator('.hc-rag-top').hover();
    await expect(said(page)).toContainText('[somewhere]');
    // The menu: its groups, in order; only places it could go, each once
    const hole = page.locator('[data-say="menu"]'), menu = page.locator('.hc-rag-menu'), item = text => menu.getByRole('menuitem', {name:text, exact:true});
    await expect(hole).toHaveText('[somewhere]');
    await hole.click();
    await expect(menu).toBeVisible();
    // (The pack once, by its box, not again as a thing; the chest north-east, on another hex)
    await expect(menu.locator('.hc-rag-mgroup')).toHaveText([T('rag-menu-you'), T('rag-menu-slot'), T('rag-menu-holder'), T('rag-menu-hex')]);
    await expect(item('Into the small backpack on your back')).toHaveCount(1);
    await expect(item('Into the chest north-east of you')).toHaveCount(1);
    await expect(item('Onto the ground under you')).toHaveCount(0);
    // (Pointed at: the sentence as it would be)
    await item('Into the small backpack on your back').hover();
    await expect(said(page)).toContainText('Put the rock on the ground under you into the small backpack on your back.');
    // (Esc: the menu closed, what's being done not)
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await page.locator('.hc-rag-top').hover();
    await expect(said(page)).toContainText('[somewhere]');
    // Chosen: done
    await hole.click();
    await item('Into the small backpack on your back').click();
    await sayClosed(page);
    expect(await where(page, rock)).toBe(ids.pack);
    // From the keyboard: its first item focused, the arrows through them, Enter chooses
    await pick(page, rock);
    await putBtn(page, rock).click();
    await hole.focus();
    await page.keyboard.press('Enter');
    await expect(menu.locator('.hc-rag-mitem').first()).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await page.keyboard.press('Escape');
    await sayClosed(page);
    await expect(sheetTab(page, 'inventory')).toBeVisible();
});

test('how much is a field in the sentence\'s words (Maynard, 12-20: was a slider): focused when a stack\'s count is asked, only figures, no more than fit, ↑ and ↓ (Shift: ten steps), Enter; liquids in mL, or fl oz', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), canteen = g.makeItem('canteen'), flask = g.makeItem('flask'),
            darts = g.makeItem('dart', 12);
        g.addItem(canteen, g.makeItem('water', 900), true);
        for (const it of [canteen, flask, darts]) g.addItem(c, it, true);
        return {canteen:canteen.id, flask:flask.id, darts:darts.id};
    });
    const field = page.locator('[data-say="ml"]'), doIt = page.locator('[data-say="do"]'),
        darts = () => page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'dart')),
        inFlask = () => page.evaluate(id => hc.app.game.liquidIn(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item)?.count ?? 0, ids.flask);
    await page.keyboard.press('i');
    // Drop: how many, all of them, focused (its caret at the end, nothing chosen, no ring:
    // Maynard, 12-20), three figures wide at least
    await pick(page, ids.darts);
    await invBtn(page, ids.darts, 'drop').click();
    await expect(field).toHaveValue('12');
    await expect(field).toBeFocused();
    await expect(field).toHaveAttribute('aria-label', T('say-how-many'));
    expect(await field.evaluate(el => [el.selectionStart, el.selectionEnd, getComputedStyle(el).outlineStyle])).toEqual([2, 2, 'none']);
    expect(await field.evaluate(el => el.style.width)).toBe('3ch');
    await expect.poll(() => saidText(page)).toBe('Drop 12 of your darts.');
    await page.keyboard.press('Backspace');
    await page.keyboard.press('Backspace');
    await page.keyboard.type('5');
    await expect.poll(() => saidText(page)).toBe('Drop 5 of your darts.');
    // (↑ and ↓ by one; with Shift, to the next ten, no more than all of them; at least 1)
    await page.keyboard.press('ArrowUp');
    await expect(field).toHaveValue('6');
    await page.keyboard.press('Shift+ArrowUp');
    await expect(field).toHaveValue('10');
    await page.keyboard.press('Shift+ArrowUp');
    await expect(field).toHaveValue('12');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(field).toHaveValue('10');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(field).toHaveValue('1');
    await page.keyboard.press('ArrowDown');
    await expect(field).toHaveValue('1');
    // (Only figures, no more than all of them)
    await field.fill('');
    await page.keyboard.type('x9');
    await expect(field).toHaveValue('9');
    await field.fill('');
    await page.keyboard.type('99');
    await expect(field).toHaveValue('12');
    // (Nothing: Do it off till something is; left so, it's put back)
    await field.fill('');
    await expect(doIt).toHaveClass(/disabled/);
    await page.keyboard.press('Tab');
    await expect(field).toHaveValue('12');
    await expect(doIt).not.toHaveClass(/disabled/);
    // (Enter: done)
    await field.fill('4');
    await field.press('Enter');
    await expect.poll(darts).toBe(8);
    await sayClosed(page);
    // Pour, At once off: in mL, as wide as the most (250: what the flask holds); ↑ and ↓
    // by 10; Do it
    await atOnce(page, false);
    await pick(page, ids.canteen);
    await verbBtn(page, 'pour', 'item', 'src').click();
    await endBtn(page, ids.flask).click();
    await expect(field).toHaveValue('250');
    await expect(field).toBeFocused();
    await expect.poll(() => saidText(page)).toBe('Pour 250 mL of water from your canteen into your flask.');
    await field.focus();
    await page.keyboard.press('ArrowDown');
    await expect(field).toHaveValue('240');
    await field.fill('245');
    await page.keyboard.press('ArrowDown');
    await expect(field).toHaveValue('240');
    await page.keyboard.press('Shift+ArrowDown');
    await expect(field).toHaveValue('200');
    await expect.poll(() => saidText(page)).toBe('Pour 200 mL of water from your canteen into your flask.');
    await doIt.click();
    await expect.poll(inFlask).toBe(200);
    await sayClosed(page);
    // (Imperial units: US fl oz, by one; 1 of them about 30 mL)
    await page.evaluate(() => {
        hc.cfg.UNITS = 'imperial';
    });
    await pick(page, ids.canteen);
    await verbBtn(page, 'pour', 'item', 'src').click();
    await endBtn(page, ids.flask).click();
    await expect(field).toHaveValue('2');
    await expect.poll(() => saidText(page)).toMatch(/^Pour 2 fl oz of water from your canteen into your flask/);
    await field.focus();
    await page.keyboard.press('ArrowDown');
    await expect(field).toHaveValue('1');
    await doIt.click();
    await expect.poll(inFlask).toBe(230);
});

test('Pour asks how much, At once or not (Maynard, 12-30: it poured all of it): typed, that much, the rest kept; Esc, none', async ({page}) => {
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), canteen = g.makeItem('canteen');
        g.addItem(canteen, g.makeItem('water', 900), true);
        g.addItem(c, canteen, true);
        c.ap = 1000;
        return canteen.id;
    });
    const field = page.locator('[data-say="ml"]'),
        now = () => page.evaluate(id => [hc.app.game.liquidIn(hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item).count, hc.app.game.mixAt(0, 0).water ?? 0], id);
    expect(await page.evaluate(() => hc.cfg.ACT_AT_ONCE)).toBe(true);
    await page.keyboard.press('i');
    await pick(page, id);
    await verbBtn(page, 'pour').click();
    await hexBtn(page, -1).click();
    await expect(field).toHaveValue('900');
    await expect(field).toBeFocused();
    expect(await now()).toEqual([900, 0]);
    await page.keyboard.press('Escape');
    await sayClosed(page);
    expect(await now()).toEqual([900, 0]);
    await verbBtn(page, 'pour').click();
    await hexBtn(page, -1).click();
    await field.fill('50');
    await page.keyboard.press('Enter');
    await sayClosed(page);
    expect(await now()).toEqual([850, 50]);
    // (The Inventory's keys still its own, focus not lost with the field: I closes it)
    await page.keyboard.press('i');
    await expect(page.locator('.hc-rag-stage')).toBeHidden();
});

// The Inventory open, your core with these flasks of blood or water in its pack or a hand,
// and an altar (defiled, Charthex's) east of it, a shut door west; the flasks' ids
const byAltar = async page => {
    await putFixture(page, 1, 0, 'altar', {god:'charthex', to:{map:'endless', place:'x'}});
    await putFixture(page, -1, 0, 'town_door');
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), blood = g.makeItem('flask'), water = g.makeItem('flask');
        g.addItem(blood, g.makeItem('blood', 200), true);
        g.addItem(water, g.makeItem('water', 200), true);
        g.addItem(c, blood, true);
        g.addItem(c, water, true);
        c.ap = 1000;
        return {blood:blood.id, water:water.id};
    });
    await page.keyboard.press('i');
    return ids;
};

test('a fixture in the way can be poured onto, by its name: an altar, which takes in the blood, a shut door (Maynard, 12-22: an altar wasn\'t a place to pour)', async ({page}) => {
    const ids = await byAltar(page);
    // (Its hex: its row, with Pour onto…, though nothing can be put there; then its ground's)
    await hexBtn(page, 1).click();
    await expect(page.locator('.hc-rag-lrow[data-side="b"]')).toHaveText(['Altar of Charthex (east) · defiled', 'Ground (east)']);
    await expect(page.locator('.hc-rag-lrow.use.sel[data-side="b"]')).toHaveCount(1);
    await expect(verbBtn(page, 'pour', 'hex-item')).toHaveText(T('btn-verb-pour-tgt'));
    await expect(verbBtn(page, 'pour', 'hex-item')).toHaveAttribute('title', T('tip-verb-pour-tgt', 'altar of Charthex'));
    // (The door's: its row, with what's there to Use, and its ground's, with no other title)
    await hexBtn(page, 4).click();
    await expect(page.locator('.hc-rag-lrow[data-side="b"]')).toHaveText(['Door (west) · shut', 'Ground (west)']);
    await expect(page.locator('.hc-rag-card[data-card-use="use:-1,0"] [data-act]')).toHaveText(['Open', T('btn-verb-pour-tgt'), T('btn-verb-wring-tgt')]);
    await expect(page.locator('.hc-rag-sech[data-side="b"], [data-side="b"] h3')).toHaveCount(0);
    // The blood poured, the altar's hex clicked for where: as it would be, pointed at
    await pick(page, ids.blood);
    await verbBtn(page, 'pour').click();
    await expect(said(page)).toContainText('[somewhere]');
    await hexBtn(page, 4).hover();
    await expect.poll(() => said(page).textContent()).toContain('onto the door west of you.');
    await hexBtn(page, 1).hover();
    await expect.poll(() => said(page).textContent()).toContain('onto the altar of Charthex east of you.');
    await hexBtn(page, 1).click();
    await pourAll(page);
    expect(await page.evaluate(() => {
        const f = hc.app.game.fixtureAt(1, 0);
        return [f.offered, f.state.sanctified, hc.app.game.mixAt(1, 0)];
    })).toEqual([{blood:200}, true, {}]);
});

test('a hex or a box lit for what\'s being done, clicked, is chosen for it (Maynard, 12-22: it did nothing); not one there\'s more than one in, which is shown', async ({page}) => {
    const ids = await byAltar(page), ground = () => page.evaluate(() => hc.app.game.mixAt(0, 1));
    await atOnce(page, false);
    // Where to: the hex south-east, ground
    await pick(page, ids.water);
    await verbBtn(page, 'pour').click();
    await hexBtn(page, 2).click();
    await expect(said(page)).toContainText('onto the ground south-east of you.');
    expect(await ground()).toEqual({});
    await page.locator('[data-say="do"]').click();
    await sayClosed(page);
    expect(await ground()).toEqual({water:200});
    // What into: two flasks in the pack on its back, one in a hand (its box)
    await page.keyboard.press('i');
    await page.evaluate(() => hc.app.game.addToMix(0, 1, {water:50000}));
    const put = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), pack = g.makeItem('backpack'), held = g.makeItem('canteen');
        c.inventory.items.length = 0;
        c.ap = 1000;
        g.addItem(c, pack, true);
        g.playerEquip(c, pack.id);
        for (let i = 0; i < 2; i++) g.addItem(pack, g.makeItem('flask'), true);
        g.stow(c, held, {hold:true});
        return {held:held.id, hand:held.at?.[0], pack:pack.at?.[0]};
    });
    await page.keyboard.press('i');
    await hexBtn(page, 2).click();
    await verbBtn(page, 'fill', 'hex-item').click();
    await expect(said(page)).toContainText('[something]');
    // (The pack's box: more than one there, so it's opened, to choose from; the hand's, that)
    await page.locator(`[data-box="${put.pack}"]`).click();
    await expect(said(page)).toContainText('[something]');
    await expect(page.locator('.hc-rag-lrow.sel[data-side="a"]')).toHaveAttribute('data-pick', 'a');
    await page.locator(`[data-box="${put.hand}"]`).hover();
    await expect.poll(() => said(page).textContent()).toContain('canteen');
    await page.locator(`[data-box="${put.hand}"]`).click();
    await expect(said(page)).not.toContainText('[something]');
    await page.locator('[data-say="do"]').click();
    await sayClosed(page);
    expect(await page.evaluate(id => {
        const g = hc.app.game;
        return g.liquidIn(g.findItem(g.getPlayerCore(), id).item)?.count;
    }, put.held)).toBeGreaterThan(0);
    // Nothing being done, a hex is only looked at
    await hexBtn(page, 1).click();
    await expect(page.locator('.hc-rag-lrow.use.sel[data-side="b"]')).toHaveText('Altar of Charthex (east) · defiled');
});

test('into a hole next to it: Put waits, saying it\'ll be gone, and it is (Maynard, 12-31); only what\'s in reach', async ({page}) => {
    // (Its own ground well below the map's base, as the town's houses are)
    await putTerrain(page, 1, 0, 'hole', 'chasm');
    await putTerrain(page, 0, 0, 'ground', null, {top:-20});
    const id = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), it = g.makeItem('dagger');
        g.stow(p, it, {force:true});
        p.ap = 100000;
        return it.id;
    });
    const r = await page.evaluate(id => {
        const g = hc.app.game, p = g.getPlayerCore();
        return [g.isHole(p.x + 1, p.y), g.reachHolders(p).some(t => t.hole), g.transferProblem(p, id, `near:${p.x + 1},${p.y}`), g.transferProblem(p, id, `near:${p.x + 2},${p.y}`)];
    }, id);
    expect(r).toEqual([true, false, '', 'nowhere']);
    await page.keyboard.press('i');
    await pick(page, id);
    await verbBtn(page, 'put').click();
    await hexBtn(page, 1).click();
    await expect(said(page)).toContainText(/into the chasm .*east of you/);
    await expect(said(page)).toContainText('gone for good');
    const has = () => page.evaluate(id => !!hc.app.game.findItem(hc.app.game.getPlayerCore(), id), id);
    expect(await has()).toBe(true);
    await page.locator('[data-say="do"]').click();
    await expect.poll(has).toBe(false);
    expect(await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        return [!!g.groundAt(p.x + 1, p.y), g.combatLog.at(-1).kind, g.combatLog.at(-1).hole];
    })).toEqual([false, 'put-in', 'chasm']);
});

test('Draw blood… with a blade (Maynard, 12-31): into a flask, the rest on the ground, or onto its own ground; for HP, never the last of it; not till Do it', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), [blade, club, vial] = ['dagger', 'club', 'vial'].map(k => g.makeItem(k));
        for (const it of [blade, club, vial]) g.stow(p, it, {force:true});
        g.gameMap.rules.bloodLoss = 'hp / maxHp * blood * 0.4';
        g.fixMaxHp(p, 15);
        p.ap = 100000;
        return {blade:blade.id, club:club.id, vial:vial.id};
    });
    const state = () => page.evaluate(({vial}) => {
        const g = hc.app.game, p = g.getPlayerCore(), {hp} = p.vitals;
        return {hp:(hp.effectiveMax - hp.value) / hc.VITAL_UNIT, vial:Math.round(g.liquidIn(g.findItem(p, vial).item)?.parts.blood ?? 0),
            ground:(g.mixAt(p.x, p.y)?.blood ?? 0) > 0, wounds:p.wounds.map(w => [w.type, w.amount])};
    }, ids);
    await page.keyboard.press('i');
    await pick(page, ids.club);
    await expect(verbBtn(page, 'cut')).toHaveCount(0);
    await pick(page, ids.blade);
    await verbBtn(page, 'cut').click();
    await endBtn(page, ids.vial).click();
    await expect(said(page)).toContainText('It takes 1 HP.');
    expect((await state()).hp).toBe(0);
    await page.locator('[data-say="do"]').click();
    await expect.poll(state).toEqual({hp:1, vial:50, ground:true, wounds:[['slashing', 1]]});
    // Over an altar
    await byAltar(page);
    expect(await page.evaluate(({blade}) => {
        const g = hc.app.game, p = g.getPlayerCore(), {itemKey, useKey} = hc.verbs;
        p.inventory.items.push(g.makeItem('dagger'));
        p.ap = 100000;
        const it = g.findItem(p, blade)?.item ?? p.inventory.items.at(-1), f = g.fixtureAt(1, 0);
        return [g.playerVerb(p, 'cut', itemKey(it.id), useKey(1, 0)), Math.round(f.offered.blood) >= 50, f.state.sanctified];
    }, ids)).toEqual([true, true, true]);
    ids.blade = await page.evaluate(() => hc.app.game.getPlayerCore().inventory.items.find(it => it.kind === 'dagger').id);
    // (With the last of its HP, no)
    expect(await page.evaluate(({blade}) => {
        const g = hc.app.game, p = g.getPlayerCore(), {itemKey, cellKey} = hc.verbs,
            cut = (x, y) => g.verbProblem(p, 'cut', itemKey(blade), cellKey(x, y)),
            out = [cut(p.x, p.y), cut(p.x + 1, p.y)];
        p.vitals.hp.value = hc.VITAL_UNIT;
        return [...out, cut(p.x, p.y)];
    }, ids)).toEqual(['', 'nowhere', 'cut-weak']);
});

test('a font and the ground under it are each a row: drunk from and filled from, poured onto, its own (Maynard, 12-22: its ground couldn\'t be selected)', async ({page}) => {
    await putFixture(page, 1, 0, 'font', {liquid:{holy_water:1000}});
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), water = g.makeItem('flask'), empty = g.makeItem('vial');
        g.addItem(water, g.makeItem('water', 200), true);
        g.addItem(c, water, true);
        g.addItem(c, empty, true);
        c.ap = 1000;
        return {water:water.id, empty:empty.id};
    });
    await page.keyboard.press('i');
    await hexBtn(page, 1).click();
    const rows = page.locator('.hc-rag-lrow[data-side="b"]');
    await expect(rows).toHaveText(['Font (east) · holy water1 L', 'Ground (east)']);
    await expect(rows.first()).toHaveClass(/sel/);
    await expect(verbBtn(page, 'drink', 'hex-item')).toHaveCount(1);
    // (Its ground, selected: nothing there to drink)
    await rows.nth(1).click();
    await expect(rows.nth(1)).toHaveClass(/sel/);
    await expect(verbBtn(page, 'drink', 'hex-item')).toHaveCount(0);
    // Water poured on the ground there; then that's there to take from, apart from the font's
    await verbBtn(page, 'pour', 'hex-item').click();
    await pourAll(page);
    expect(await page.evaluate(() => [hc.app.game.mixAt(1, 0), hc.app.game.heldMl(hc.app.game.fixtureAt(1, 0))])).toEqual([{water:200}, 1000]);
    await page.evaluate(() => {hc.app.game.addToMix(1, 0, {water:50000});});
    await page.keyboard.press('i');
    await page.keyboard.press('i');
    await hexBtn(page, 1).click();
    await expect(rows.nth(1)).toContainText('water');
    await rows.nth(1).click();
    await verbBtn(page, 'fill', 'hex-item').click();
    await endBtn(page, ids.empty).click();
    const got = () => page.evaluate(id => {
        const g = hc.app.game;
        return [g.liquidIn(g.findItem(g.getPlayerCore(), id).item)?.parts, g.heldMl(g.fixtureAt(1, 0))];
    }, ids.empty);
    await expect.poll(async () => Object.keys((await got())[0] ?? {})).toEqual(['water']);
    expect((await got())[1]).toBe(1000);
    // (The hex clicked for where to fill from: the font)
    await pick(page, ids.water);
    await verbBtn(page, 'fill').click();
    await hexBtn(page, 1).hover();
    await expect.poll(() => said(page).textContent()).toContain('from the font east of you.');
});

test('a click on a font or an altar next to your piece opens the Inventory at it, it selected (Maynard, 12-22); Pray… there is to the altar\'s god, or another', async ({page}) => {
    await putFixture(page, 1, 0, 'font', {liquid:{holy_water:1000}});
    await putFixture(page, -1, 0, 'altar', {god:'yadultha', to:{map:'endless', place:'x'}, state:{sanctified:true, open:false}});
    await page.evaluate(() => {
        hc.app.game.getPlayerCore().ap = 1000;
        // (As if the altar it opens onto, which there isn't, were sanctified)
        hc.app.game.hasWay = () => true;
        hc.app.centerOn(false);
        hc.view.draw();
    });
    const sel = page.locator('.hc-rag-lrow.use.sel[data-side="b"]');
    await page.mouse.click(...await cellOnPage(page, 1, 0));
    await expect(sel).toContainText('Font (east)');
    await page.keyboard.press('i');
    await expect(sel).toBeHidden();
    // (By the keys too, a step into it)
    await page.keyboard.press('a');
    await expect(sel).toHaveText('Altar of Yadultha (west) · sanctified');
    expect(await page.evaluate(() => [hc.app.game.getPlayerCore().ap, hc.app.game.getPlayerCore().x])).toEqual([1000, 0]);
    await page.locator('.hc-rag-card[data-card-use="use:-1,0"] [data-verb="pray"]').click();
    // (To its god; clicked, any other, its own the first; it waits for Do it)
    await expect(said(page)).toContainText('Pray to Yadultha.');
    await page.locator('[data-say="clear"][data-role="tgt"]').click();
    await expect(said(page)).toContainText('Pray to [someone].');
    await page.locator('[data-say="menu"]').click();
    const gods = page.locator('.hc-rag-mitem');
    await expect(gods.first()).toHaveText('Yadultha');
    await expect(gods.first()).toHaveAttribute('title', /the god of the altar here/);
    await gods.nth(1).hover();
    await expect.poll(() => said(page).textContent()).not.toContain('Yadultha');
    await gods.first().click();
    await expect(said(page)).toContainText('Pray to Yadultha.');
    expect(await page.evaluate(() => hc.app.game.fixtureAt(-1, 0).state.open)).toBe(false);
    await page.locator('[data-say="do"]').click();
    await sayClosed(page);
    expect(await page.evaluate(() => hc.app.game.fixtureAt(-1, 0).state.open)).toBe(true);
    await expect(sel).toHaveText('Altar of Yadultha (west) · sanctified, open');
    // (Open, a step into it is a way through: it doesn't open the Inventory)
    expect(await page.evaluate(() => hc.app.game.lookStep(hc.app.game.getPlayerCore(), -1, 0))).toBe(false);
});
