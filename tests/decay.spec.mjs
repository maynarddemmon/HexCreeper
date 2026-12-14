import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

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
    // (The countdowns as items.json5 has them)
    const items = readData('items.json5').items,
        countdown = id => ({min:items[id].decay.byCountdown[0], max:items[id].decay.byCountdown[1]});
    expect(r).toEqual([
        {...countdown('corpse'), into:'bones', contentsPreserved:true, insideOf:null, notInsideOf:null},
        'bones', 'dust', 'dust', 'dust',
        {...countdown('dust'), into:null, contentsPreserved:true, insideOf:null, notInsideOf:null}, null
    ]);
});

test('a new thing that decays gets its turn, within its countdown, and is listed for that turn', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, cake = g.makeItem('mold_cake'), jerky = g.makeItem('mushroom_jerky');
        return [cake.decayAt - g.turn, g.dueThen(cake.decayAt, 'decay').has(cake), jerky.decayAt];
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
        // (Carried, they're paused: what counts is the turns they have left.)
        const left = () => c.inventory.items.map(it => [it.count, g.decayTurnsLeft(it)]), out = [left()];
        g.gameMap.rules.decayStackFactor = 3;
        g.addItem(c, cakes(30), true);      // three times 10
        out.push(left());
        // Part of a stack decays when it did.
        const part = g.takeOut(c, c.inventory.items[0], 1);
        out.push(g.decayTurnsLeft(part));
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
            g.gameMap.fixtures.set(g.key(x, 0), f);
        }
        g.playerWait();
        for (const x of [2, -2]) {
            out.push(
                g.gameMap.fixtures.get(g.key(x, 0))?.subtype ?? null, g.groundAt(x, 0)?.inventory.items.map(it => it.kind) ?? []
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
        const out = [copy.dueThen(g.turn + 1, 'decay').has(cake)];
        copy.playerWait();
        out.push(copy.getPlayerCore().inventory.items.find(it => it.kind === 'dust')?.count);
        return out;
    });
    expect(r).toEqual([true, 2]);
});

test('insideOf, notInsideOf: a countdown runs only where its holder is allowed, paused elsewhere', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ground = g.groundAt(0, 0, true), pouch = g.makeItem('belt_pouch'),
            flask = g.makeItem('flask'), out = [];
        g.enemyPhase = () => {};
        // Mold cake: not carried, nor in a container (category) item
        const cake = g.makeItem('mold_cake');
        g.addItem(ground, cake, true);
        const at = cake.decayAt;
        out.push(g.dueThen(at, 'decay').has(cake));
        g.takeOut(ground, cake);
        g.addItem(c, cake, true);                       // carried: paused
        out.push(cake.decayAt, cake.decayLeft === at - g.turn);
        g.playerWait();
        g.playerWait();
        out.push(cake.decayLeft === at - g.turn + 2);   // (it kept its turns left)
        g.takeOut(c, cake);
        g.addItem(c, pouch, true);
        g.addItem(pouch, cake, true);                   // in a pouch: still paused
        out.push(cake.decayAt);
        g.takeOut(pouch, cake);
        g.addItem(ground, cake, true);                  // on the ground: going on, from where it was
        out.push(cake.decayAt === at + 2);
        // Named places: by kind ("item.flask") and by fixture kind
        const parse = places => hc.Decayable.parseDecay({byCountdown:1, insideOf:places}).insideOf,
            inside = (places, holder) => g.decaysIn({insideOf:parse(places), notInsideOf:null}, holder),
            fixture = subtype => g.makeFixture(5, 5, subtype, () => 0, 'feature');
        out.push(
            inside(['item.flask'], flask), inside(['item.flask'], pouch),
            inside(['hex', 'fixture.chest'], fixture('chest')),
            inside(['fixture.feature'], fixture('table')), inside(['hex'], c)
        );
        return out;
    });
    expect(r).toEqual([true, undefined, true, true, undefined, true, true, false, true, true, false]);
});

test('the data: bones and mold cake keep in a pack, or a container in it; on an enemy too', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 3, 0, null, 'goblin'), cake = g.makeItem('mold_cake', 3),
            places = id => [hc.items.get(id).decay.notInsideOf.map(p => p.sort + (p.id ? '.' + p.id : ''))];
        g.addItem(e, cake, true);
        return [places('bones'), places('mold_cake'), cake.decayAt, cake.decayLeft > 0];
    });
    expect(r).toEqual([[['piece', 'item.container']], [['piece', 'item.container']], undefined, true]);
});

test('parsing places: a sort, or item or fixture with what after a dot; nothing else', async ({page}) => {
    const r = await page.evaluate(() => {
        const p = places => hc.Decayable.parseDecay({byCountdown:5, insideOf:places})?.insideOf;
        return [
            p(['hex', 'piece', 'item.drink', 'fixture.chest', 'fixture']),
            p(['hex.x']), p(['cave']), p(['item.']), p('hex')
        ];
    });
    expect(r).toEqual([
        [{sort:'hex', id:null}, {sort:'piece', id:null}, {sort:'item', id:'drink'}, {sort:'fixture', id:'chest'},
            {sort:'fixture', id:null}],
        undefined, undefined, undefined, undefined
    ]);
});
