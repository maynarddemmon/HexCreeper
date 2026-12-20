import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, pick, T, verbBtn, endBtn, said, sayClosed, hexBtn, invRow} from './helpers.mjs';

// What the board's Use does, done from the Inventory (Maynard, 12-19; see Ragdoll.js,
// _useRow, _useCard, and RagdollControl's uses and Treat): a row and card for what's there
// to Use on a hex (a door, a chest, a mushroom patch), its actions done at once; Butcher on
// a corpse's card; Rouse on a piece of yours' heading; and Treat, a verb, its wound chosen in
// the sentence. On a cleared board, your core alone, every skill check a success.

test.beforeEach(async ({page}) => {
    await page.setViewportSize({width:1400, height:850});
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        Object.assign(g.gameMap.rules, {apPool:'10', skillCheckMin:100, skillCheckMax:100, critChance:'0', fumbleChance:'0'});
        c.inventory.items.length = 0;
        c.ap = g.apMax(c);
        g.keepsTurn = () => true;
        // (Trained in what can't be used untrained: Maynard, 12-20)
        for (const id of ['first_aid', 'butchering', 'harvesting']) g.trainSkill(c, id);
    });
});

// The dir of the hex at (x, y), next to your core at (0, 0)
const dirOf = (page, x, y) => page.evaluate(([x, y]) => hc.app.game.neighbors(0, 0).findIndex(([a, b]) => a === x && b === y), [x, y]);
const stateOf = (page, x, y) => page.evaluate(([x, y]) => ({...hc.app.game.fixtureAt(x, y).state}), [x, y]);
const useBtn = (page, label) => page.locator('.hc-rag-card[data-side="b"] [data-act="use"]', {hasText:label});

test('what\'s there to Use is a row on its hex, its card\'s buttons done at once: a door (in the way, its own list), a chest (over its note), a mushroom patch', async ({page}) => {
    await putFixture(page, 1, 0, 'wooden_door', {state:{open:false, barred:false, locked:false}});
    await putFixture(page, -1, 0, 'chest', {state:{open:false, locked:false}});
    await putFixture(page, 0, 1, 'mushroom_patch', {state:{grown:true}});
    const [east, west, se] = [await dirOf(page, 1, 0), await dirOf(page, -1, 0), await dirOf(page, 0, 1)];
    await page.keyboard.press('i');
    // The door, east: in the way, its row in a list of its own, selected, nothing else there
    await hexBtn(page, east).click();
    const row = page.locator('.hc-rag-lrow.use[data-side="b"]');
    await expect(row).toHaveClass(/\bsel\b/);
    await expect(row).toContainText('Wooden door');
    await expect(row).toContainText('shut');
    // (Opened under its row, Maynard, 12-19: what can be done to it)
    await expect(page.locator('.hc-rag-lrow.use[data-side="b"] + .hc-rag-card')).toHaveAttribute('data-card-use', 'use:1,0');
    await useBtn(page, 'Open').click();
    expect((await stateOf(page, 1, 0)).open).toBe(true);
    await expect(useBtn(page, 'Close')).toBeVisible();
    await expect(row).toContainText('open');
    // The chest, west: shut, its row over the note that says so; opened, what's in it
    await hexBtn(page, west).click();
    await expect(page.getByText(T('inv-shut'), {exact:true})).toBeVisible();
    await expect(row).toContainText('Chest');
    await expect(row).toHaveClass(/\bsel\b/);
    await useBtn(page, 'Open').click();
    expect((await stateOf(page, -1, 0)).open).toBe(true);
    await expect(page.getByText(T('inv-shut'), {exact:true})).toHaveCount(0);
    // The mushroom patch, south-east: Harvest, what's grown given
    await hexBtn(page, se).click();
    await expect(row).toHaveClass(/\bsel\b/);
    await useBtn(page, T('btn-harvest')).click();
    expect((await stateOf(page, 0, 1)).grown).toBe(false);
    expect(await page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'cave_mushroom'))).toBeGreaterThan(0);
    await expect(page.locator('.hc-rag-card[data-side="b"]')).toContainText(T('rag-use-none'));
});

test('Butcher on a corpse\'s card, at once; Rouse on a piece of yours\' heading, asleep', async ({page}) => {
    const ids = await page.evaluate(() => {
        const S = hc.species, g = hc.app.game, c = g.getPlayerCore(), corpse = g.makeItem('corpse');
        S.byId.set('goblin', {...S.get('goblin'), butchered:{difficulty:10, items:[{kind:'raw_meat', count:[2, 2], contents:[]}]}});
        corpse.remainsOf = {species:'goblin'};
        corpse.name = g.remainsName(corpse);
        g.addItem(g.groundAt(0, 0, true), corpse, true);
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.setNeed(a, 'fatigue', 50 * hc.VITAL_UNIT);
        g.playerSleep(a);
        return {corpse:corpse.id, a:a.id};
    });
    await page.keyboard.press('i');
    await pick(page, ids.corpse);
    const butcher = page.locator(`.hc-rag-card[data-card="${ids.corpse}"] [data-act="use"]`);
    await expect(butcher).toHaveText(/^Butcher /);
    await butcher.click();
    expect(await page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'raw_meat'))).toBe(2);
    await expect(page.locator(`.hc-rag-card[data-card="${ids.corpse}"] [data-act="use"]`)).toHaveCount(0);
    await hexBtn(page, await dirOf(page, 1, 0)).click();
    const rouse = page.locator('[data-side="b"] .hc-rag-hacts [data-act="use"]');
    await expect(rouse).toHaveText(T('btn-rouse'));
    await rouse.click();
    expect(await page.evaluate(id => hc.app.game.isAsleep(hc.app.game.pieces.get(id)), ids.a)).toBe(false);
    await expect(rouse).toHaveCount(0);
});

test('Treat… (Maynard, 12-19): a bandage to yourself or a piece of yours, the worst wound first, another chosen in the sentence; with one wound and one end, one click', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), bandages = g.makeItem('bandage', 3);
        Object.assign(hc.items.get('bandage').treat, {heal:{KINETIC:[3, 3], MATERIAL:[3, 3]}});
        g.addItem(c, bandages, true);
        g.fixMaxHp(c, 20, 15);              // (one wound, 5 HP)
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.fixMaxHp(a, 20, 18);
        g.addWound(a, 'slashing', 4);       // (two: 2 HP and a cut of 4, the worse)
        c.ap = g.apMax(c);
        return {bandages:bandages.id, a:a.id};
    });
    const treated = who => page.evaluate(who => {
        const g = hc.app.game, q = who === 'c' ? g.getPlayerCore() : g.pieces.get(who);
        return q.wounds.map(w => [Math.round(w.amount), !!w.treated]);
    }, who);
    await page.keyboard.press('i');
    // Yourself (Maynard, 12-19: no Carrying heading to begin it from; the bandage's Treat…,
    // then your list's headings' Action, Treat): one wound, done
    await pick(page, ids.bandages);
    await verbBtn(page, 'treat').click();
    const self = page.locator('.hc-rag-ltot[data-side="a"] [data-end="holder:piece"]');
    await expect(self).toHaveText(T('btn-end-treat-tgt'));
    await self.click();
    await sayClosed(page);
    expect((await treated('c'))[0][1]).toBe(true);
    await expect(self).toHaveCount(0);
    // The bandage's card: Treat…, the piece east the one it could be, two wounds: which?, the
    // worse first; the other chosen, then Do it
    await pick(page, ids.bandages);
    await verbBtn(page, 'treat').click();
    await expect(said(page)).toContainText(/'s cut, 4 HP, with your bandages\./);
    await expect(said(page)).toContainText(/% to heal it by 3–3 HP\./);
    const choices = page.locator('[data-say="choose"]');
    await expect(choices).toHaveCount(2);
    await choices.nth(1).click();
    await expect(said(page)).toContainText(/'s \w+, 2 HP, with your bandages\./);
    await page.locator('[data-say="do"]').click();
    await sayClosed(page);
    // (The 2 HP healed away; the cut left, not treated)
    expect(await treated(ids.a)).toEqual([[4, false]]);
    expect(await page.evaluate(() => hc.app.game.countOf(hc.app.game.getPlayerCore(), 'bandage'))).toBe(1);
    await expect(invRow(page, ids.bandages)).toBeVisible();
    // (Its heading, east: Treat… for the cut left, one wound, one click)
    await hexBtn(page, await dirOf(page, 1, 0)).click();
    await page.locator('[data-side="b"] .hc-rag-hacts [data-verb="treat"]').click();
    await sayClosed(page);
    expect((await treated(ids.a)).every(w => w[1])).toBe(true);
    await expect(endBtn(page, ids.bandages)).toHaveCount(0);
});
