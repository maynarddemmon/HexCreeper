/* global g, c, put, add, haul */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, openMenu, menuItem, cellOnPage, cameraStill, readData, T} from './helpers.mjs';

/*  Pushing and pulling fixtures (Maynard, 12-31; see js/hc/model/Hauling.js): something loose, a hex
    for an action, by a roll of strength against what it weighs with what's in it.

    On window, on a cleared board (flat stone), your core, c, at (0, 0), of game g: add(x, y, kind),
    a fixture there you know of (a chest of 40 kg with nothing in it, if not given); haul(f, x, y,
    success), what your core does with f, choosing (x, y), its roll made so. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        window.g = hc.app.game;
        window.c = g.getPlayerCore();
        for (const kind of ['chest', 'table']) Object.assign(hc.fixtures.get(kind), {loose:true, weight:40000}); // (as the data has them)
        window.put = (x, y, p = c) => {
            g.world.board.delete(g.key(p.x, p.y));
            [p.x, p.y] = [x, y];
            g.world.board.set(g.key(x, y), p.id);
            g.world.changed();
        };
        put(0, 0);
        window.add = (x, y, kind = 'chest') => {
            const f = g.makeFixture(x, y, kind, hc.makeRng(1));
            f.revealedAt = 0;
            f.inventory = {items:[]};
            g.gameMap.fixtures.set(g.key(x, y), f);
            return f;
        };
        window.haul = (f, x, y, success = true) => {
            g.gameMap.rules.haulChance = success ? '100' : '0';
            c.ap = 200;
            const did = g.playerHaul(c, f, x, y);
            return [did, [f.x, f.y], [c.x, c.y], g.gameMap.fixtures.get(g.key(f.x, f.y)) === f];
        };
    });
});

test('the chance goes by strength, and by what it weighs with what\'s in it, how far up it goes and how slick it is there; pulled, a quarter less', async ({page}) => {
    const r = await page.evaluate(rule => {
        g.gameMap.rules.haulChance = rule;
        const f = add(1, 0), vars = g.statVars, at = (str, how = 'push', to = {x:2, y:0}) => {
                g.statVars = () => ({...vars.call(g, c), str});
                return g.haulChance(c, f, {how, to});
            }, out = {weight:g.fixtureWeight(f), by:[5, 10, 16].map(s => at(s)), pull:at(10, 'pull', {x:0, y:0})};
        f.inventory.items = [g.makeItem('rock', 1)];
        const rock = g.itemWeight(f.inventory.items[0]);
        f.inventory.items[0].count = Math.round(60000 / rock);
        out.full = [Math.round(g.fixtureWeight(f) / 1000), Math.round(at(10) / 5) * 5];
        f.inventory.items = [];
        g.world.terrain.set(g.key(2, 0), g.makeTerrain(2, 0, {top:3}));
        out.up = at(10) < out.by[1];
        g.world.terrain.set(g.key(2, 0), g.makeTerrain(2, 0, {mix:{oil:1000}}));
        out.oiled = at(8) > (g.world.terrain.delete(g.key(2, 0)), at(8));
        g.statVars = vars;
        return out;
    }, readData('rules.json5', {real:true}).rules.haulChance);
    expect(r).toEqual({weight:40000, by:[45, 85, 95], pull:63, full:[100, 25], up:true, oiled:true});
});

test('pushed, it goes to one of three hexes past it, and the piece after it; pulled, the piece backs off one of three ways, and it comes along; for an action, done or not', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, f = add(1, 0), rock = g.makeItem('rock', 1);
        f.inventory.items = [rock];
        out.targets = g.haulTargets(c, f).map(t => [t.how, t.x, t.y, t.to.x, t.to.y]).sort();
        out.push = haul(f, 2, 0);
        out.spent = c.ap;
        out.kept = f.inventory.items[0] === rock;
        out.pull = haul(f, 0, 0);
        const log = g.combatLog.length;
        out.fails = haul(f, 2, 0, false);
        out.cost = c.ap;
        out.log = g.combatLog.slice(log).filter(l => l.kind === 'haul').map(l => [l.how, l.success]);
        return out;
    });
    expect(r.targets).toEqual([
        ['pull', -1, 0, 0, 0], ['pull', -1, 1, 0, 0], ['pull', 0, -1, 0, 0], ['push', 1, 1, 1, 1], ['push', 2, -1, 2, -1], ['push', 2, 0, 2, 0]
    ]);
    expect(r.push).toEqual([true, [2, 0], [1, 0], true]);
    expect(r.pull).toEqual([true, [1, 0], [0, 0], true]);
    expect(r.fails).toEqual([true, [1, 0], [0, 0], true]);
    expect(r).toMatchObject({spent:100, cost:100, kept:true, log:[['push', false]]});
});

test('not what\'s built in, nor onto somebody, something, a wall or more than a step up; down any way; into a hole it\'s gone; onto a slide, and it goes down that', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, f = add(1, 0), pushes = () => g.haulTargets(c, f).filter(t => t.how === 'push').map(t => [t.x, t.y].join()).sort(),
            ground = (x, y, o) => g.world.terrain.set(g.key(x, y), g.makeTerrain(x, y, o));
        add(0, 1, 'wooden_door');
        out.door = g.haulables(c).map(q => q.subtype);
        g.gameMap.fixtures.delete(g.key(0, 1));
        add(2, 0, 'table');
        const e = g.addPiece('core', 'enemy', 2, -1);
        g.world.terrain.set(g.key(1, 1), g.makeWall(1, 1, 'stone_wall'));
        out.blocked = pushes();
        g.removePiece(e);
        g.gameMap.fixtures.delete(g.key(2, 0));
        ground(2, 0, {top:8});
        ground(1, 1, {top:-5});
        ground(2, -1, {top:3});
        g.world.changed();
        out.ground = pushes();
        // (Onto a slide that's half a meter down: followed only to its edge)
        ground(1, 1, {top:-5, slide:5});
        ground(1, 2, {top:-10});
        g.world.changed();
        put(0, 0);
        out.slide = haul(f, 1, 1);
        g.turn++;
        g.tickSlides();
        out.after = [f.x, f.y];
        const h = add(1, 0);
        g.world.terrain.set(g.key(2, 0), g.makeHole(2, 0, 'chasm'));
        g.world.changed();
        put(0, 0);
        out.hole = [haul(h, 2, 0)[0], [...g.gameMap.fixtures.values()].includes(h), g.combatLog.at(-1).kind];
        // (Somebody lying down can't, nor one without the points)
        const k = add(0, 1);
        out.can = g.haulables(c).includes(k);
        g.goProne(c);
        out.prone = g.canHaul(c);
        g.standUp(c);
        c.ap = 0;
        out.tired = g.canHaul(c);
        return out;
    });
    expect(r.door).toEqual(['chest']);
    expect(r.blocked).toEqual([]);
    expect(r.ground).toEqual(['1,1', '2,-1']);
    expect(r.slide).toEqual([true, [1, 1], [1, 0], true]);
    expect(r.after).toEqual([1, 2]);
    expect(r.hole).toEqual([true, false, 'fixture-lost']);
    expect([r.can, r.prone, r.tired]).toEqual([true, false, false]);
});

test('what\'s hidden where it\'s going is found, and stops it', async ({page}) => {
    const r = await page.evaluate(() => {
        const f = add(1, 0), trap = add(2, 0, 'table');
        trap.revealedAt = null;
        const offered = g.haulTargets(c, f).some(t => t.x === 2 && t.y === 0);
        return {offered, did:haul(f, 2, 0), found:trap.revealedAt != null};
    });
    expect(r).toEqual({offered:true, did:[true, [1, 0], [0, 0], true], found:true});
});

// Where a cell is on the page, once the camera's still and what's there has been drawn: what's
// pointed at is what was last drawn there (see View.cellAt), and it isn't asked again till the
// pointer moves
const shownAt = async (page, x, y) => {
    await cameraStill(page);
    await page.evaluate(() => new Promise(ok => requestAnimationFrame(() => requestAnimationFrame(ok))));
    return cellOnPage(page, x, y);
};

test('from the piece\'s menu, only with something to move: P, then where to; with two, which first', async ({page}) => {
    await openMenu(page);
    await expect(menuItem(page, T('btn-haul'))).toHaveCount(0);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        add(1, 0);
        g.gameMap.rules.haulChance = '100';
        c.ap = 200;
        hc.view.draw();
    });
    await page.keyboard.press('p');
    expect(await page.evaluate(() => hc.view.mode)).toEqual({id:'haul', from:{x:1, y:0}});
    const at = await shownAt(page, 2, 0);
    await page.mouse.move(...at);
    await expect(page.getByText(T('status-haul-push', 'chest', 100, '40.0 kg').slice(0, 30))).toBeVisible();
    await page.mouse.click(...at);
    await expect.poll(() => page.evaluate(() => [c.x, c.y, g.gameMap.fixtures.has(g.key(2, 0))])).toEqual([1, 0, true]);
    await page.evaluate(() => {
        add(1, 1, 'table');
        c.ap = 200;
        hc.view.draw();
    });
    await page.keyboard.press('p');
    expect(await page.evaluate(() => hc.view.mode)).toEqual({id:'haul'});
    await page.mouse.click(...await shownAt(page, 1, 1));
    expect(await page.evaluate(() => hc.view.mode)).toEqual({id:'haul', from:{x:1, y:1}});
});

test('everything loose has a weight', () => {
    const {fixtures} = readData('environs.json5', {real:true});
    const loose = Object.entries(fixtures).filter(([, f]) => f.loose);
    expect(loose.length).toBeGreaterThan(3);
    for (const [id, f] of loose) expect([id, f.weight > 0]).toEqual([id, true]);
});
