import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Decay (see Decayable.js): corpses rot to bones, bones and mold cakes to dust, and dust
    blows away; stacks that decay near enough together are one. */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('the data: corpses rot to bones, bones and mold cake to dust, dust to nothing; jerky keeps', async ({page}) => {
    const r = await page.evaluate(() => {
        const d = id => hc.items.get(id).decay;
        return [
            d('corpse'), d('small_corpse').into, d('husk').into, d('bones').into, d('mold_cake').into, d('dust'),
            d('mushroom_jerky')
        ];
    });
    expect(r).toEqual([
        {min:100, max:200, into:'bones', contentsPreserved:true}, 'bones', 'dust', 'dust', 'dust',
        {min:50, max:100, into:null, contentsPreserved:true}, null
    ]);
});

test('a new thing that decays gets its turn, within its countdown, and is listed for that turn', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, cake = g.makeItem('mold_cake'), jerky = g.makeItem('mushroom_jerky');
        return [cake.decayAt - g.turn, g.decaying.get(cake.decayAt)?.has(cake), jerky.decayAt];
    });
    expect(r[0]).toBeGreaterThanOrEqual(150);
    expect(r[0]).toBeLessThanOrEqual(300);
    expect(r.slice(1)).toEqual([true, undefined]);
});

test('a corpse rots to bones named for it, and what it had falls on the ground, unequipped', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            e = g.addPiece('core', 'enemy', 2, 0, null, 'hobgoblin_reaver');
        g.enemyPhase = () => {};
        g.damage(e, 100, c);
        const ground = g.groundAt(2, 0), corpse = ground.inventory.items[0];
        g.setDecayAt(corpse, g.turn + 1);
        g.playerWait();
        const items = g.groundAt(2, 0).inventory.items;
        return [corpse.name, items[0].name, items[0].kind, items.some(it => it.kind === 'long_sword' && !it.equipped),
            items.some(it => it.kind === 'corpse')];
    });
    expect(r).toEqual(['hobgoblin corpse', 'hobgoblin bones', 'bones', true, false]);
});

test('a stack decays into as many of what it becomes, if that stacks; dust blows away', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), cakes = g.makeItem('mold_cake', 5);
        g.enemyPhase = () => {};
        g.addItem(c, cakes, true);
        g.setDecayAt(cakes, g.turn + 1);
        g.playerWait();
        const dust = c.inventory.items.find(it => it.kind === 'dust'),
            out = [c.inventory.items.some(it => it.kind === 'mold_cake'), dust?.count];
        g.setDecayAt(dust, g.turn + 1);
        g.playerWait();
        out.push(c.inventory.items.some(it => it.kind === 'dust'));
        return out;
    });
    expect(r).toEqual([false, 5, false]);
});

test('stacks merge only within decayStackFactor of each other; the sooner counts', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            cakes = left => {
                const it = g.makeItem('mold_cake');
                g.setDecayAt(it, g.turn + left);
                return it;
            };
        c.inventory = {items:[]};
        g.addItem(c, cakes(20), true);
        g.addItem(c, cakes(10), true);      // 20 is twice 10: one stack, decaying in 10
        g.addItem(c, cakes(21), true);      // over twice 10: a stack of its own
        const out = [c.inventory.items.map(it => [it.count, it.decayAt - g.turn])];
        g.rules.decayStackFactor = 3;
        g.addItem(c, cakes(30), true);      // three times 10
        out.push(c.inventory.items.map(it => [it.count, it.decayAt - g.turn]));
        // Part of a stack decays when it did.
        const part = g.takeOut(c, c.inventory.items[0], 1);
        out.push(part.decayAt - g.turn);
        return out;
    });
    expect(r).toEqual([[[2, 10], [1, 21]], [[3, 10], [1, 21]], 10]);
});

test('a fixture decays into its decay\'s into, keeping what was in it on the ground, or not', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, F = hc.fixtures, out = [];
        g.enemyPhase = () => {};
        const like = (id, decay) => F.byId.set(id, {...F.get('chest'), id, decay});
        like('rotting_chest', {min:1, max:1, into:'table', contentsPreserved:true});
        like('vanishing_chest', {min:1, max:1, into:null, contentsPreserved:false});
        for (const [x, subtype] of [[2, 'rotting_chest'], [-2, 'vanishing_chest']]) {
            const f = g.makeFixture(x, 0, subtype, () => 0, 'feature');
            g.addItem(f, g.makeItem('dagger'), true);
            g.fixtures.set(g.key(x, 0), f);
        }
        g.playerWait();
        for (const x of [2, -2]) {
            out.push(
                g.fixtures.get(g.key(x, 0))?.subtype ?? null, g.groundAt(x, 0)?.inventory.items.map(it => it.kind) ?? []
            );
        }
        return out;
    });
    expect(r).toEqual(['table', ['dagger'], null, []]);
});

test('what\'s due is found again from the things when a game is loaded', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), cakes = g.makeItem('mold_cake', 2);
        g.addItem(c, cakes, true);
        g.setDecayAt(cakes, g.turn + 1);
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        copy.enemyPhase = () => {};
        const cake = copy.getPlayerCore().inventory.items.find(it => it.kind === 'mold_cake');
        const out = [copy.decaying.get(g.turn + 1)?.has(cake)];
        copy.playerWait();
        out.push(copy.getPlayerCore().inventory.items.find(it => it.kind === 'dust')?.count);
        return out;
    });
    expect(r).toEqual([true, 2]);
});
