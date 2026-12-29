import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, T, invRow, pick, verbBtn, endBtn, said, sayClosed, hexBtn} from './helpers.mjs';

/*  Rags and sponges: soaking them in a liquid, wringing them out, drinking from them, and
    what they're soaked with drying. See js/hc/model/Absorbents.js. */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        c.inventory.items.length = 0;
        // (What a rag is soaked with, rounded: {fluid:mL})
        window.soaked = it => Object.fromEntries(Object.entries(it.soaked ?? {}).map(([f, v]) => [f, Math.round(v * 1000) / 1000]));
        window.carried = kind => c.inventory.items.filter(it => it.kind === kind);
    });
});

test('the data: rags (cloth) and sponges absorb and stack, fluids have adjectives, every character starts with rags (the adventurer\'s; Maynard, 12-20, no longer each background\'s)', () => {
    const {items, liquidNames} = readData('items.json5', {real:true}),
        {materials} = readData('environs.json5', {real:true}),
        {backgrounds} = readData('entities.json5', {real:true}),
        withRags = Object.keys(backgrounds).filter(id => (backgrounds[id].items ?? []).some(e => e.kind === 'rag'));
    expect([items.rag.material, items.rag.category, items.rag.stack > 1, items.rag.absorbs])
        .toEqual(['cloth', 'tool', true, {ml:100, keeps:20, area:0.25}]);
    expect([items.sponge.material, items.sponge.category, items.sponge.stack > 1, items.sponge.absorbs])
        .toEqual(['sponge', 'tool', true, {ml:250, keeps:10, area:0.15}]);
    expect(materials.sponge).toBeTruthy();
    expect(withRags).toEqual(['adventurer', 'scholar']);
    for (const [id, it] of Object.entries(items)) {
        if (it.fluid && !it.loose && !['lava', 'liquid'].includes(id)) expect(it.adjective, id).toBeTruthy();
    }
    expect([items.water.adjective, items.blood.adjective, items.oil.adjective]).toEqual(['wet', 'bloody', 'oily']);
    for (const n of liquidNames) expect(n.adjective, n.name).toBeTruthy();
});

test('soaking one of a stack in a puddle too thin to fill from: it holds what it soaked up, weighs it, is called by it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], rags = g.makeItem('rag', 3);
        g.addItem(c, rags);
        // (5 mm: too thin to fill from)
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{water:5000}}));
        out.push(g.fluidSources(c).length, g.soakSources(c).map(s => [s.ref, s.shallow]), g.soakProblem(c, rags.id));
        const weight = g.itemWeight(rags) / 3;
        out.push(g.playerSoak(c, rags.id), g.mixAt(1, 0).water, window.carried('rag').map(it => g.itemLabel(it)));
        const wet = window.carried('rag')[1];
        out.push(window.soaked(wet), g.itemWeight(wet) - weight, g.soakProblem(c, wet.id));
        // (Another of the stack, soaked, joins it: what they're soaked with pooled)
        out.push(g.playerSoak(c, rags.id), window.carried('rag').map(it => g.itemLabel(it)), window.soaked(wet));
        // (One taken off a stack takes its share)
        const one = g.takeOut(c, wet, 1);
        out.push(window.soaked(one), window.soaked(wet), g.itemLabel(one));
        return out;
    });
    expect(r).toEqual([
        0, [['source:1,0', true]], '',
        true, 4900, ['2 rags', 'rag (wet)'],
        {water:100}, 100, 'full',
        true, ['rag', '2 rags (wet)'], {water:200},
        {water:100}, {water:100}, 'rag (wet)'
    ]);
});

test('wringing out: into a flask or onto the ground, all but what each keeps', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [],
            rags = g.makeItem('rag', 2), canteen = g.makeItem('canteen'), vial = g.makeItem('vial');
        rags.soaked = {water:200};
        g.addItem(c, rags);
        g.addItem(c, canteen);
        out.push(g.wringTargets(c, rags.id).flasks.length, g.wringTargets(c, rags.id).cells.length,
            g.wringProblem(c, rags.id, 'flask:' + canteen.id));
        out.push(g.playerWring(c, rags.id, 'flask:' + canteen.id), window.soaked(rags), canteen.inventory.items[0].count,
            g.itemLabel(rags), g.wringProblem(c, rags.id), g.suckProblem(c, rags.id));
        // (A vial takes only what it has room for.)
        const sponge = g.makeItem('sponge');
        sponge.soaked = {oil:250};
        g.addItem(c, sponge);
        g.addItem(c, vial);
        out.push(g.itemLabel(sponge), g.playerWring(c, sponge.id, 'flask:' + vial.id), window.soaked(sponge), vial.inventory.items[0].count);
        // (Onto the ground: its own cell, or one next to it)
        out.push(g.wringProblem(c, sponge.id, {x:2, y:0}), g.playerWring(c, sponge.id, {x:0, y:1}),
            window.soaked(sponge), g.mixAt(0, 1));
        return out;
    });
    expect(r).toEqual([
        1, 7, '',
        true, {water:40}, 160, '2 rags (wet)', 'wrung', 'wrung',
        'sponge (oily)', true, {oil:200}, 50,
        'nowhere', true, {oil:10}, {oil:190}
    ]);
});

test('what lingers mixes with what it soaks up next: soaked in water and wrung out, a bloody rag comes clean', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], rag = g.makeItem('rag');
        rag.soaked = {blood:20};
        g.addItem(c, rag);
        g.gameMap.terrain.set(g.key(1, 0), g.makeGround(1, 0, 'pool'));
        out.push(g.itemLabel(rag));
        for (let i = 0; i < 3; i++) {
            g.playerSoak(c, rag.id, 'source:1,0');
            out.push(g.itemLabel(rag));
            g.playerWring(c, rag.id, {x:0, y:1});
        }
        out.push(window.soaked(rag));
        return out;
    });
    // (A fifth blood is a mystery liquid; a twenty-fifth, cloudy water.)
    expect(r).toEqual(['rag (bloody)', 'rag (stained)', 'rag (wet)', 'rag (wet)', {blood:0.16, water:19.84}]);
});

test('drinking from a rag: a dose of what it\'s soaked with, down to what it keeps; it can\'t soak up what\'s hot', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], rag = g.makeItem('rag'), canteen = g.makeItem('canteen');
        g.addItem(c, rag);
        g.addItem(c, canteen);
        g.addItem(canteen, g.makeLiquid('water', 500));
        // (In a flask too)
        out.push(g.soakSources(c).map(s => s.ref).join() === 'flask:' + canteen.id,
            g.playerSoak(c, rag.id, 'flask:' + canteen.id), canteen.inventory.items[0].count, window.soaked(rag));
        const thirst = g.needValue(c, 'thirst');
        out.push(g.suckDrink(c, rag.id).count, g.playerSuck(c, rag.id), window.soaked(rag), g.needValue(c, 'thirst') > thirst,
            g.suckProblem(c, rag.id));
        // (Lava: a dry rag can't take the heat, and what's in a wet one doesn't mix with it)
        g.gameMap.terrain.set(g.key(1, 0), g.makeGround(1, 0, 'lava_pool'));
        const dry = g.makeItem('rag');
        g.addItem(c, dry);
        out.push(g.soakProblem(c, rag.id, 'source:1,0'), g.soakProblem(c, dry.id, 'source:1,0'));
        return out;
    });
    expect(r).toEqual([true, true, 400, {water:100}, 80, true, {water:20}, true, 'wrung', 'unmixable', 'hot']);
});

test('what a rag is soaked with dries as the ground does, over its area; blood stays', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], rags = g.makeItem('rag', 2);
        rags.soaked = {water:200, blood:4};
        g.addItem(c, rags);
        // (Water: 0.2 mm a hundred turns, over a quarter of a square meter, each: half a
        // milliliter a turn)
        for (let i = 0; i < 10; i++) g.drySoaked();
        out.push(window.soaked(rags));
        for (let i = 0; i < 200; i++) g.drySoaked();
        out.push(window.soaked(rags), g.itemLabel(rags));
        return out;
    });
    expect(r).toEqual([{water:190, blood:4}, {blood:4}, '2 rags (bloody)']);
});

test('the Inventory soaks a rag, wrings it out into a flask, or onto the ground, and drinks from it', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rag = g.makeItem('rag'), canteen = g.makeItem('canteen');
        g.addItem(c, rag);
        g.addItem(c, canteen);
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{water:5000}}));
        return {rag:rag.id, canteen:canteen.id};
    });
    await page.keyboard.press('i');
    // (A puddle to drink from, too thin to fill a flask: its hex's section says so)
    await hexBtn(page, 1).click();
    await expect(page.getByText(T('inv-source-shallow', 'water'))).toBeVisible();
    // (The rag's card: Soak; dry, Wring out and Drink are off, saying why)
    await pick(page, ids.rag);
    const rag = verb => verbBtn(page, verb),
        // Soaks it in the puddle, east: begun from the rag, the puddle's cell chosen
        fromPuddle = async () => {
            await rag('soak').click();
            await endBtn(page, 'cell:1,0').click();
        };
    await expect(rag('wring')).toHaveClass(/disabled/);
    await expect(rag('wring')).toHaveAttribute('title', T('inv-why-wrung'));
    await expect(rag('drink')).toHaveClass(/disabled/);
    // (The puddle's the only thing to soak it in, the canteen being empty: Maynard, 12-19,
    // so one click does it)
    await rag('soak').click();
    await sayClosed(page);
    await expect(invRow(page, ids.rag)).toContainText('rag (wet)');
    // Wring out: where to, the canteen, or a hex's ground
    await rag('wring').click();
    await expect(said(page)).toContainText('Wring 0.08 L of water out of your rag (wet) into or onto [somewhere].');
    await expect(endBtn(page, ids.canteen)).toHaveText(T('btn-end-wring-tgt'));
    await expect(endBtn(page, 'cell:1,0')).toHaveText(T('btn-end-wring-tgt-cell'));
    await endBtn(page, ids.canteen).click();
    expect(await page.evaluate(id => hc.app.game.findItem(hc.app.game.getPlayerCore(), id).item.inventory.items[0].count,
        ids.canteen)).toBeCloseTo(80, 6);
    // (Now the canteen's a liquid to soak it in too; and begun from the puddle, the rag's
    // to choose)
    await rag('soak').click();
    await expect(endBtn(page, ids.canteen)).not.toHaveClass(/disabled/);
    await page.keyboard.press('Escape');
    // (The cell, nothing else there, selected, opened, at first: Maynard, 12-19)
    await expect(page.locator('.hc-rag-lrow.cell[data-side="b"]')).toHaveClass(/\bsel\b/);
    await verbBtn(page, 'soak', 'hex-item').click();
    await sayClosed(page);
    await expect(invRow(page, ids.rag)).toContainText('rag (wet)');
    // Drink, from the rag
    await rag('drink').click();
    await fromPuddle();
    // Onto the ground, south-east, (0, 1)
    await rag('wring').click();
    await hexBtn(page, 2).hover();
    await expect(said(page)).toContainText('onto the ground south-east of you.');
    await hexBtn(page, 2).click();
    expect(await page.evaluate(() => Math.round(hc.app.game.mixAt(0, 1).water))).toBe(80);
});

test('of a stack, one rag\'s soaked, and it says so (Maynard, 12-26)', async ({page}) => {
    const id = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rags = g.makeItem('rag', 5), canteen = g.makeItem('canteen');
        g.addItem(c, rags);
        g.addItem(canteen, g.makeItem('water', 500), true);
        g.addItem(c, canteen);
        g.addItem(c, g.makeItem('sponge'));
        g.gameMap.terrain.set(g.key(1, 0), g.makeTerrain(1, 0, {mix:{water:5000}}));
        return rags.id;
    });
    await page.keyboard.press('i');
    await pick(page, id);
    const soak = verbBtn(page, 'soak');
    await expect(soak).toHaveAttribute('title', T('tip-verb-soak-tgt-one', 'rags'));
    await soak.click();
    await expect(said(page)).toContainText('Soak one of your rags in [something].');
    await hexBtn(page, 1).click(); // (lit: the puddle there, chosen)
    await sayClosed(page);
    await expect(invRow(page, id)).toContainText('4 rags');
    await expect(page.locator('.hc-rag-lrow', {hasText:'rag (wet)'})).toHaveCount(1);
    // Begun from the puddle: which, the sponge, or one of the rags
    await verbBtn(page, 'soak', 'hex-item').click();
    await expect(endBtn(page, id)).toHaveText(T('btn-end-soak-tgt-one'));
});

test('what a rag is soaked with is saved', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), rag = g.makeItem('rag');
        rag.soaked = {oil:50, water:5};
        g.addItem(c, rag);
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        const it = g.getPlayerCore().inventory.items.find(i => i.kind === 'rag');
        return [it.soaked, g.itemLabel(it)];
    });
    expect(r).toEqual([{oil:50, water:5}, 'rag (oily)']);
});

test('what a rag is soaked with dries only in the maps in play, as what\'s spilled does', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, rag = g.makeItem('rag');
        rag.soaked = {water:100};
        g.addItem(g.groundAt(1, 0, true), rag);
        const out = [g.itemTops([]).length, g.itemTops([g.gameMap]).includes(g.groundAt(1, 0))];
        // (No maps in play: nothing dries; this one in play, it does)
        g.drySoaked([]);
        out.push(rag.soaked.water);
        g.drySoaked();
        out.push(rag.soaked.water < 100);
        return out;
    });
    expect(r).toEqual([0, true, 100, true]);
});

test('lying in a liquid, a rag soaks it up by itself, soakRate of what it holds a turn, and what it held leaks out; not one that doesn\'t mix; on dry ground nothing', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {},
            lay = (x, y, parts, soaked) => {
                const it = g.makeItem('rag');
                if (soaked) it.soaked = soaked;
                if (parts) g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:parts, still:true}));
                g.addItem(g.groundAt(x, y, true), it, true);
                return it;
            },
            turn = () => g.drySoaked(undefined, g.steepSoaked()),
            // Spilled blood: 50 mL a turn (the tests' 0.5), 70 mL in all; then none's left
            rag = lay(1, 0, {blood:70});
        out.blood = [1, 2, 3].map(() => {
            turn();
            return [window.soaked(rag).blood, Math.round(g.mixAt(1, 0).blood ?? 0)];
        });
        // In a pool, a bloody one: half of it out, and as much water in, a turn; none's lost
        const bloody = lay(2, 0, {water:1e6}, {blood:100});
        turn();
        out.pool = [Math.round(bloody.soaked.blood), Math.round(g.soakedTotal(bloody)), Math.round(g.mixAt(2, 0).blood)];
        for (let i = 0; i < 12; i++) turn();
        out.clean = [g.itemLabel(bloody), Math.round(bloody.soaked.blood + g.mixAt(2, 0).blood)];
        // (Alike now: it's left as it is, the ground too)
        const was = g.terrainAt(2, 0);
        turn();
        out.still = g.terrainAt(2, 0) === was;
        // Lava doesn't mix with what it holds; and on dry ground, it only dries
        const wet = lay(3, 0, {lava:1e5}, {water:50}), dry = lay(0, 1, null, {water:50});
        turn();
        out.other = [window.soaked(wet), window.soaked(dry).water < 50 && window.soaked(dry).water > 40];
        return out;
    });
    expect(r).toEqual({blood:[[50, 20], [70, 0], [70, 0]], pool:[50, 100, 50], clean:['rag (wet)', 100], still:true, other:[{water:50}, true]});
});
