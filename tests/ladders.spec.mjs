/* global g, c, put, ground, hold */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, openMenu, menuItem, cellOnPage, pick, verbBtn, hexBtn, said, sayClosed, readData, T} from './helpers.mjs';

/*  Ladders (Maynard, 12-31; see js/hc/model/Ladders.js): "what it does is ... cut 3m off the climb
    check. You can put it against a wall that is at least one third it's height. You can't combine
    the benefits of a ladder with those of a pole used for climbing."

    On window, on a cleared board (flat stone), your core, c, at (0, 0), of game g: put(x, y);
    ground(x, y, m), the ground there m meters up; hold(kind), one of a kind of item in its hand
    (the last one gone). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        window.g = hc.app.game;
        window.c = g.getPlayerCore();
        window.put = (x, y, p = c) => {
            g.world.board.delete(g.key(p.x, p.y));
            [p.x, p.y] = [x, y];
            g.world.board.set(g.key(x, y), p.id);
            g.world.changed();
        };
        put(0, 0);
        window.ground = (x, y, m) => {
            g.world.terrain.set(g.key(x, y), g.makeTerrain(x, y, {solid:'limestone_wall', top:Math.round(m * 10)}));
            g.world.changed();
        };
        window.hold = (kind, p = c) => {
            p.inventory.items = [];
            const it = g.makeItem(kind, 1);
            g.giveItem(p, it);
            return p.inventory.items[0];
        };
    });
});

test('set up against a wall a third of its height or more, where there\'s nothing else, or let down; the same one taken down again, from its foot or its top', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, at = () => g.ladderTargets(c).map(t => [t.x, t.y, t.at.x, t.at.y]);
        ground(1, 0, 3.6);
        ground(0, 1, 0.9);
        ground(-1, 0, 1);
        out.none = at();
        const it = hold('ladder');
        out.held = [g.inHand(it), g.ladderOf(c) === it, g.itemKind(it).bulky];
        out.at = at();
        out.flat = g.playerSetLadder(c, 0, 1);
        c.ap = 200;
        out.set = [g.playerSetLadder(c, 1, 0), c.ap, !!g.ladderOf(c)];
        const f = g.world.fixtures.get(g.key(0, 0));
        out.f = [f.subtype, f.facing, g.fixtureHeight(f), f.item === it, g.isOpen(0, 0)];
        // (Saved and loaded, it's there still, and the item it is)
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const same = copy.world.fixtures.get(copy.key(0, 0));
        out.saved = [same.subtype, same.facing, same.item.kind, same.item.id === it.id];
        // (No other there; from above, its top's in reach; from two hexes off, not)
        out.words = [g.useActions(c, 0, 0)];
        put(1, 0);
        c.ap = 200;
        out.words.push(g.useActions(c, 0, 0));
        out.up = [g.playerUse(c, 0, 0, 'take-ladder'), g.ladderOf(c) === it, g.world.fixtures.has(g.key(0, 0))];
        // (Let down again, it faces up here)
        out.downs = at();
        c.ap = 200;
        out.down = [g.playerSetLadder(c, 0, 0), g.world.fixtures.get(g.key(0, 0)).facing];
        ground(1, 0, 4);
        c.ap = 200;
        out.far = [g.useActions(c, 0, 0), !!g.ladderToTake(c, 0, 0)];
        // (With no hand free, it's laid down where it stands)
        put(0, 0);
        for (let i = 0; i < 4; i++) g.giveItem(c, g.makeItem('ten_foot_pole', 1));
        g.world.ground.clear();
        c.ap = 200;
        out.laid = [g.playerUse(c, 0, 0, 'take-ladder'), !!g.ladderOf(c), g.world.ground.get(g.key(0, 0))?.inventory.items.map(i => i.kind)];
        return out;
    });
    expect(r).toEqual({none:[], held:[true, true, true], at:[[1, 0, 0, 0], [-1, 0, 0, 0]], flat:false, set:[true, 100, false],
        f:['ladder', 1, 3, true, true], saved:['ladder', 1, 'ladder', true], words:[['take-ladder'], ['take-ladder']], up:[true, true, false],
        downs:expect.arrayContaining([[0, 0, 0, 0]]), down:[true, 1], far:[[], false], laid:[true, false, ['ladder']]});
});

test('it takes 3 m off the climb by it, up or down: the chance, what it costs and a fall; no climb at all with no more than a step left; nothing off any other way', async ({page}) => {
    const r = await page.evaluate(() => {
        const climbs = (x, y) => g.climbsOf([[c.id, x, y]]).map(q => Math.round(10 * q.rise) / 10),
            at = (x, y) => [climbs(x, y), g.stepCost(c.x, c.y, x, y, g.heightOf(c))], out = {};
        ground(1, 0, 4);
        ground(0, 1, 4);
        out.before = at(1, 0);
        hold('ladder');
        c.ap = 200;
        g.playerSetLadder(c, 1, 0);
        out.up = at(1, 0);
        out.other = at(0, 1);
        put(1, 0);
        out.down = at(0, 0);
        put(0, 0);
        ground(1, 0, 3.3);
        out.reaches = at(1, 0);
        ground(1, 0, 2);
        out.over = at(1, 0);
        // (Enemies' way up goes by it too; and up a wall that can't be climbed, by one that reaches its top)
        ground(1, 0, 3);
        const d = (x, y) => g.distanceField([{x:1, y:0}], 9).get(g.key(x, y));
        out.field = [d(0, 0), d(2, 0)];
        // (Round by it, from the other side)
        g.climbableAt = (x, y) => x !== 1 || y !== 0;
        out.glass = [[0, 0], [2, 0]].map(q => g.climbBarred(c, ...q, 1, 0));
        out.glassField = [d(0, 0), d(2, 0)];
        delete g.climbableAt;
        return out;
    });
    expect(r).toEqual({before:[[4], 5], up:[[1], 2], other:[[4], 5], down:[[-1], 1.5], reaches:[[], 1.3], over:[[], 1], field:[1, 4], glass:[false, true], glassField:[1, 4]});
});

test('what it leaned on gone down past its foot, an elevator say, it\'s no help getting down there; up again, it is', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = [], cut = m => {
            ground(1, 0, m);
            return [g.ladderCut(g.riseOf(0, 0, 1, 0), 0, 0, 1, 0), g.ladderCut(g.riseOf(1, 0, 0, 0), 1, 0, 0, 0)].map(n => Math.round(10 * n) / 10);
        };
        ground(1, 0, 4);
        hold('ladder');
        c.ap = 200;
        out.push(g.playerSetLadder(c, 1, 0));
        for (const m of [4, -4, 0, 4]) out.push(cut(m));
        return out;
    });
    expect(r).toEqual([true, [1, -1], [-4, 4], [0, 0], [1, -1]]);
});

test('not with a pole too: whichever\'s better', async ({page}) => {
    const r = await page.evaluate(() => {
        const pole = [...hc.items.byId.values()].find(k => k.pole).id, out = {}, climbs = () => g.climbsOf([[c.id, 1, 0]]).map(q => Math.round(10 * q.rise) / 10), step = g.stepHeightOf(c);
        g.gameMap.rules.vaultHeight = '2';
        hold(pole);
        out.step = [g.vaultStepOf(c), Math.round(g.stepHeightOf(c) / step)];
        const up = Math.round(10 * step * 1.5) / 10;
        // (3 m and a step and a half: by the ladder, still a climb; by the pole alone, one of all of it)
        ground(1, 0, 3 + up);
        out.pole = climbs();
        const f = g.makeFixture(0, 0, 'ladder', hc.makeRng(1));
        Object.assign(f, {facing:1, revealedAt:0});
        g.world.fixtures.set(g.key(0, 0), f);
        out.both = climbs();
        out.up = up;
        // (A step and a half up: by the pole, no climb, as by the ladder)
        ground(1, 0, up);
        out.low = climbs();
        return out;
    });
    expect(r.both).toEqual([r.up]);
    expect(r.low).toEqual([]);
    expect(r.pole.length).toBe(1);
    expect(r.step[0]).toBeGreaterThan(1);
});

test('the menu\'s, only holding one; its mode lights the walls, says what\'s left to climb, and sets it up with a click; taken down by the piece\'s own hex', async ({page}) => {
    await openMenu(page);
    await expect(menuItem(page, T('btn-ladder'))).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        ground(1, 0, 4);
        hold('ladder');
        c.ap = 200;
        hc.view.draw();
    });
    await page.keyboard.press('Shift+U');
    expect(await page.evaluate(() => hc.view.mode)).toEqual({id:'ladder'});
    const at = await cellOnPage(page, 1, 0);
    await page.mouse.move(...at);
    await expect(page.getByText(T('status-ladder-left', '4 m', '1 m', 0).slice(0, 40))).toBeVisible();
    await page.mouse.click(...at);
    expect(await page.evaluate(() => [g.world.fixtures.get(g.key(0, 0))?.subtype, !!g.ladderOf(c), hc.view.mode?.id ?? null])).toEqual(['ladder', false, null]);
});

test('from the Inventory too (Maynard, 12-31): Set up… on the ladder, the hexes it could go to lit, said as a sentence, one of them clicked; and its row on its hex, to take it down', async ({page}) => {
    await page.setViewportSize({width:1400, height:850});
    const pickLadder = async () => pick(page, await page.evaluate(() => g.ladderOf(c).id));
    await page.evaluate(() => {
        g.gameMap.rules.apPool = '10';
        ground(1, 0, 4);
        ground(-1, 0, 2);
        hold('ladder');
        c.ap = g.apMax(c);
        hc.view.draw();
    });
    const at = () => page.evaluate(() => [g.world.fixtures.get(g.key(0, 0))?.facing ?? null, !!g.ladderOf(c), g.apMax(c) - c.ap]);
    await page.keyboard.press('i');
    await pickLadder();
    await verbBtn(page, 'ladder').click();
    await expect(said(page)).toContainText('on [something].');
    // (East; it says so, pointed at)
    await hexBtn(page, 1).hover();
    await expect.poll(() => said(page).textContent()).toContain('on the higher ground east of you.');
    await hexBtn(page, 1).click();
    await sayClosed(page);
    expect(await at()).toEqual([1, false, 100]);
    // (Its own hex: a row there, and its card)
    await hexBtn(page, -1).click();
    const row = page.locator('.hc-rag-lrow.use');
    await expect(row).toContainText('Ladder');
    await page.locator('.hc-rag-card [data-act="use"][data-name="take-ladder"]').click();
    await expect.poll(at).toEqual([null, true, 200]);
    // (Only one way it could go: at once)
    await page.evaluate(() => {
        ground(-1, 0, 0);
        hc.app.refresh?.();
    });
    await page.keyboard.press('i');
    await page.keyboard.press('i');
    await pickLadder();
    await verbBtn(page, 'ladder').click();
    await expect.poll(at).toEqual([1, false, 300]);
    // (Nowhere: why)
    const why = await page.evaluate(() => {
        g.takeOut(c, hold('ladder'));
        g.world.fixtures.clear();
        ground(1, 0, 0);
        const it = hold('ladder'), none = g.ladderProblem(c, it);
        ground(1, 0, 4);
        const ok = g.ladderProblem(c, it);
        c.ap = 0;
        const ap = g.ladderProblem(c, it);
        g.unequip(it);
        return [none, ok, ap, g.ladderProblem(c, it)];
    });
    expect(why).toEqual(['ladder-wall', '', 'ap', 'ladder-hold']);
});

test('from above too, its foot too far down to reach (Maynard, 1-1: it wasn\'t there): its row on its hex in the Inventory, to take it up by its top', async ({page}) => {
    await page.setViewportSize({width:1400, height:850});
    await page.evaluate(() => {
        g.gameMap.rules.apPool = '10';
        ground(0, 0, 3.6);
        hold('ladder');
        c.ap = g.apMax(c);
        g.playerSetLadder(c, 1, 0);
        hc.view.draw();
    });
    await page.keyboard.press('i');
    await hexBtn(page, 1).click();
    await expect(page.locator('.hc-rag-lrow.use')).toContainText('Ladder');
    await expect(page.getByText(T('inv-below'))).toBeVisible();
    await page.locator('.hc-rag-card [data-act="use"][data-name="take-ladder"]').click();
    await expect.poll(() => page.evaluate(() => [g.world.fixtures.has(g.key(1, 0)), !!g.ladderOf(c)])).toEqual([false, true]);
    await expect(page.locator('.hc-rag-lrow.use')).toHaveCount(0);
});

test('the data\'s: 3 m tall, for a hand, too bulky for a pack; one lies by the pool in the chasm\'s cave', async () => {
    const {items} = readData('items.json5', {real:true}), it = items.ladder, {fixtures} = readData('environs.json5', {real:true});
    expect([it.bulky, it.pole, it.equipsInto, it.ladder]).toEqual([true, undefined, ['hold'], 'ladder']);
    expect([fixtures.ladder.height, fixtures.ladder.ladder, fixtures.ladder.orientable]).toEqual([3, 'ladder', true]);
});
