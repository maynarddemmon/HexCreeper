import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, cellOnPage} from './helpers.mjs';

// Fonts and basins of holy water (see FixtureKinds.js: holds; Flasks.fluidAt), and the fixtures a
// map's file puts at places (GameMap.placeWaiting).

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    // (Your core hurt, with room to heal, and the points to act)
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.fixMaxHp(c, 40, 10);
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
    });
});

test('holy water heals 1 HP each 10 mL; a font holds a liter, filling back up 1 mL a turn; a basin less', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, F = hc.fixtures, ok = e => !!F.parse({type:'feature', ...e}, 'x'),
            water = hc.items.get('holy_water');
        return {
            water:[water.fluid, water.dose, water.heals, water.quench],
            font:F.get('font').holds, basin:[F.get('basin').holds, F.get('basin').name],
            made:g.makeFixture(0, 0, 'font').liquid,
            good:ok({holds:{fluid:'water', capacity:10}}),
            bad:[
                {holds:{fluid:'', capacity:10}}, {holds:{fluid:'water', capacity:0}},
                {holds:{fluid:'water', capacity:5, refill:-1}}
            ].map(ok),
            spring:[F.get('spring').holds, F.get('spring').spring]
        };
    });
    expect(r).toEqual({
        water:[true, 50, {ALL:[5, 5, 'crit'], radiant:0}, {'*':100}],
        font:{fluid:'holy_water', capacity:1000, refill:1},
        basin:[{fluid:'holy_water', capacity:250, refill:1}, 'Basin'],
        made:{holy_water:1000},
        good:true, bad:[false, false, false],
        spring:[null, {rate:1000}]
    });
});

test('a font is a fluid source: a drink of it is a sip, healing 5; a vial filled from it heals as much', async ({page}) => {
    await putFixture(page, 1, 0, 'font');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), font = g.fixtureAt(1, 0), out = [],
            vial = g.makeItem('vial');
        g.addItem(c, vial);
        const source = g.fluidSources(c).find(s => s.ref === 'source:1,0');
        out.push(source.name, g.liquidName(g.liquidOfShares(source.shares, 1)), g.sourceDrink(c, 'source:1,0').count);
        let hp = g.hpOf(c);
        out.push(g.playerDrink(c, 'source:1,0'), g.hpOf(c) - hp, g.heldMl(font));
        out.push(g.playerFill(c, vial.id, 'source:1,0'), vial.inventory.items[0].count, g.heldMl(font));
        hp = g.hpOf(c);
        out.push(g.playerConsume(c, vial.id), g.hpOf(c) - hp);
        return out;
    });
    expect(r).toEqual(['Font', 'holy water', 50, true, 5, 950, true, 50, 900, true, 5]);
});

test('a drink takes no more than a font has; dry, it\'s no source; it fills back up, to its capacity', async ({page}) => {
    await putFixture(page, 1, 0, 'basin');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), basin = g.fixtureAt(1, 0), out = [];
        basin.liquid = {holy_water:20};
        out.push(g.sourceDrink(c, 'source:1,0').count);
        g.playerDrink(c, 'source:1,0');
        out.push(g.heldMl(basin), g.fluidSources(c).length, g.drinkProblem(c, 'source:1,0'));
        for (let i = 0; i < 3; i++) g.tickFixtures();
        out.push(g.heldMl(basin));
        basin.liquid = {holy_water:249.5};
        g.tickFixtures();
        g.tickFixtures();
        out.push(g.heldMl(basin));
        return out;
    });
    expect(r).toEqual([20, 0, 0, 'nowhere', 3, 250]);
});

test('a font\'s holy water is drawn on its top, and the pointer says how much it holds; it\'s saved', {tag:'@webgl'}, async ({page}) => {
    await putFixture(page, 0, -2, 'font');
    // (The color drawn in the middle of its top, full and dry)
    const color = () => page.evaluate(() => {
        const V = hc.view, [wx, wy] = hc.hex.center(0, -2);
        V.stopPan();
        V.render(performance.now());
        const [sx, sy] = V.worldToScreen(wx, wy, 1);
        return [...V.canvas.getContext('2d').getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data];
    });
    const full = await color();
    await page.mouse.move(...await cellOnPage(page, 0, -2));
    await expect(page.getByText('Holds 1 L of holy water')).toBeVisible();
    const kept = await page.evaluate(() => {
        const g = hc.app.game;
        g.fixtureAt(0, -2).liquid = {holy_water:640};
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const f = hc.app.game.fixtureAt(0, -2), was = f.liquid.holy_water;
        f.liquid = {};
        return was;
    });
    expect(kept).toBe(640);
    // (Dry: the stone shows)
    expect(await color()).not.toEqual(full);
});

test('a map\'s file puts fixtures at its places once they\'re picked: on open ground, once; not under a piece', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, out = [],
            warn = console.warn;
        out.push(hc.parsePlacedFixtures([
            {fixture:'font', at:{place:'p'}}, {fixture:'nothing', at:{place:'p'}},
            {fixture:'font', at:{x:1, y:2}}, 'font'
        ], 'Test').length);
        console.warn = () => {};
        try {
            m.placedFixtures = [{fixture:'font', place:'p'}, {fixture:'basin', place:'q'}];
            m.placeOf = name => ({p:{x:3, y:0}, q:{x:0, y:0}})[name] ?? null;
            g.gameMap.terrain.set(g.key(3, 0), g.makeWall(3, 0, 'stone_wall'));
            m.placeWaiting(g);
            const font = g.fixtureAt(3, 0) ?? m.fixtures.get(g.key(3, 0));
            out.push(font?.subtype, g.isOpen(3, 0) || m.classOf(g.terrainAt(3, 0)) === 'ground');
            // (Again, as on loading: it's there already, so it stays as it is)
            font.liquid = {holy_water:10};
            m.placeWaiting(g, 'p');
            out.push(m.fixtures.get(g.key(3, 0)).liquid.holy_water);
            // (Your core is on q's cell)
            out.push(m.fixtures.get(g.key(0, 0)) ?? null);
        } finally {
            console.warn = warn;
        }
        return out;
    });
    expect(r).toEqual([1, 'font', true, 10, null]);
});

test('a fixture a map\'s file put at a place, broken since, stays so once the game\'s loaded; one that\'s there is as it was', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_1', m => {
        hc.app.startMap(m, 1, null);
        const g = hc.app.game, at = name => {
                const {x, y} = g.gameMap.placeOf(name);
                return g.gameMap.fixtures.get(g.key(x, y));
            },
            was = [at('font')?.subtype, at('temple/altar')?.subtype];
        g.removeFixture(at('font'));
        at('temple/altar').hp = 7;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        done([was, at('font') ?? null, at('temple/altar').hp]);
    })));
    expect(r).toEqual([['font', 'altar'], null, 7]);
});

test('the Caverns have a font at a place of their own, the Lower Caverns a basin', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_1', m => {
        hc.app.startMap(m, 1, null);
        const g = hc.app.game, c = g.gameMap.placeOf('font'),
            lower = g.mapDefs.caverns_2 ?? null;
        done([g.gameMap.fixtures.get(g.key(c.x, c.y))?.subtype, lower?.fixtures]);
    })));
    // (And an altar: Maynard, 12-20, see prayer.spec.mjs)
    expect(r).toEqual(['font', [{fixture:'basin', place:'basin'},
        {fixture:'flame_altar', place:'altar/bowl', own:{god:'kryzaroth', to:{map:'undercroft', place:'altar_caverns_2'}}}]]);
});
