import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/*  Decay (see Decayable.js): corpses rot to bones, bones and mold cakes to dust, lying on
    the ground; food goes rotten, then rots into the dirt, or slime (Maynard, 12-13); stacks
    that decay near enough together are one. */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('the data: corpses rot to bones, bones and mold cake to dust on the ground; food rots; jerky keeps', async ({page}) => {
    const r = await page.evaluate(() => {
        const d = id => hc.items.get(id).decay,
            to = id => [d(id).into, d(id).share];
        return [
            d('corpse'), d('small_corpse').into, to('husk'), to('bones'), to('mold_cake'),
            [hc.items.get('dust').loose, d('dust')], d('mushroom_jerky'),
            to('raw_meat'), to('rotten_meat'), to('cave_mushroom'), to('rotten_mushroom'), to('giblets'),
            to('rotten_giblets'),
            ['rotten_meat', 'rotten_mushroom'].map(id => hc.items.get(id).hurts),
            // (Their carrion_eater trait's: see Traits.js)
            ['goblin', 'hobgoblin', 'ogre', 'human'].map(id =>
                hc.app.game.speciesTraits(id).reduce((n, t) => n + (t.resistance?.['poison.rotten'] ?? 0), 0))
        ];
    });
    // (The countdowns as items.json5 has them)
    const items = readData('items.json5').items,
        countdown = id => ({min:items[id].decay.byCountdown[0], max:items[id].decay.byCountdown[1]});
    expect(r).toEqual([
        {...countdown('corpse'), into:'bones', share:1, contentsPreserved:true, insideOf:null, notInsideOf:null},
        'bones', ['dust', 0.05], ['dust', 0.1], ['dust', 0.5], [true, null], null,
        ['rotten_meat', 1], ['dirt', 0.5], ['rotten_mushroom', 1], ['slime', 0.5], ['rotten_giblets', 1], ['dirt', 0.5],
        [{'poison.rotten':2}, {'poison.rotten':1}],
        [2, 2, 2, 0]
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
        // (What it had left whole: see items.spec for what's broken up)
        for (const k of hc.items.list()) k.tatters = null;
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

test('a stack decays into as many of what it becomes, if that stacks: carried meat goes rotten; dropped, it rots into the dirt (Maynard, 12-13)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), meat = g.makeItem('raw_meat', 5);
        g.enemyPhase = () => {};
        g.addItem(c, meat, true);
        g.setDecayAt(meat, g.turn + 1);
        g.playerWait();
        const rotten = c.inventory.items.find(it => it.kind === 'rotten_meat'),
            out = [c.inventory.items.some(it => it.kind === 'raw_meat'), rotten?.count, rotten?.decayAt, rotten?.decayLeft > 0];
        // (Carried, it stays rotten meat; on the ground, it goes on: 5 of 300 mL, half of
        // it dirt)
        g.takeOut(c, rotten);
        g.addItem(g.groundAt(1, 0, true), rotten, true);
        g.setDecayAt(rotten, g.turn + 1);
        g.playerWait();
        out.push(g.groundAt(1, 0)?.inventory.items.length ?? 0, g.mixAt(1, 0).dirt, g.surfaceAt(1, 0).name);
        return out;
    });
    expect(r).toEqual([false, 5, undefined, true, 0, 750, 'Stone floor']);
});

test('bones crumble to a layer of dust where they lay, a tenth of their volume; a rotten mushroom to slime, which runs (Maynard, 12-13)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, bones = g.makeItem('bones'), mush = g.makeItem('rotten_mushroom', 3);
        g.enemyPhase = () => {};
        g.addItem(g.groundAt(2, 0, true), bones, true);
        g.addItem(g.groundAt(-2, 0, true), mush, true);
        g.setDecayAt(bones, g.turn + 1);
        g.setDecayAt(mush, g.turn + 1);
        g.playerWait();
        return [g.groundAt(2, 0)?.inventory.items.length ?? 0, g.mixAt(2, 0), g.surfaceAt(2, 0).name,
            g.mixAt(-2, 0), g.world.settling.has(g.key(-2, 0))];
    });
    // (3 of 40 mL, half of it slime)
    expect(r).toEqual([0, {dust:500}, 'Dusty floor', {slime:60}, true]);
});

test('rotten food can be eaten, but it hurts, by its poison.rotten: not a goblin or an ogre (Maynard, 12-13)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            gob = g.addPiece('core', 'enemy', 3, 0, null, 'goblin'),
            rot = p => p.wounds.filter(w => w.type === 'poison.rotten').reduce((n, w) => n + w.amount, 0);
        g.combatRoll = () => 0.99;
        g.consume(c, g.makeItem('rotten_meat'), 1);
        g.consume(gob, g.makeItem('rotten_meat'), 1);
        return [rot(c), rot(gob)];
    });
    expect(r).toEqual([2, 0]);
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
        const g = hc.app.game, c = g.getPlayerCore(), cakes = g.makeItem('raw_meat', 2);
        g.addItem(c, cakes, true);
        g.setDecayAt(cakes, g.turn + 1);
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        copy.enemyPhase = () => {};
        const cake = copy.getPlayerCore().inventory.items.find(it => it.kind === 'raw_meat');
        const out = [copy.dueThen(g.turn + 1, 'decay').has(cake)];
        copy.playerWait();
        out.push(copy.getPlayerCore().inventory.items.find(it => it.kind === 'rotten_meat')?.count);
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

test('what turns to something lying on the ground (bones, mold cake: dust) keeps anywhere but the ground: a pack, a pouch, a chest, a corpse; on an enemy too', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = g.addPiece('core', 'enemy', 3, 0, null, 'goblin'), cake = g.makeItem('mold_cake', 3),
            holders = [g.groundAt(0, 0, true), e, g.makeItem('belt_pouch'), g.makeFixture(5, 5, 'chest', () => 0, 'feature'),
                g.makeItem('corpse')];
        g.addItem(e, cake, true);
        return [...['bones', 'mold_cake', 'raw_meat'].map(id => holders.map(h => g.decaysIn(hc.items.get(id).decay, h))),
            cake.decayAt, cake.decayLeft > 0];
    });
    expect(r).toEqual([
        [true, false, false, false, false], [true, false, false, false, false], [true, true, true, true, true],
        undefined, true
    ]);
});

test('put with a stack of it that\'s carried, taken by hand or auto-collected, it keeps too: the stack has the fewer turns left', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), own = g.makeItem('mold_cake', 2), out = [],
            lying = left => {
                const it = g.makeItem('mold_cake');
                g.addItem(g.groundAt(0, 0, true), it, true);
                g.setDecayAt(it, g.turn + left);
                return it;
            }, now = () => [own.count, own.decayAt ?? null, own.decayLeft];
        g.gameMap.rules.apPool = '100';
        c.ap = g.apMax(c);
        c.inventory = {items:[]};
        g.setDecayAt(own, g.turn + 90);
        g.addItem(c, own, true);
        out.push(now());
        out.push(g.playerTake(c, lying(70).id), now());
        own.autocollect = true;
        lying(60);
        out.push(g.collectOnce(c), now());
        return out;
    });
    expect(r).toEqual([[2, null, 90], true, [3, null, 70], true, [4, null, 60]]);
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

test('ice shavings go in what holds drink, and melt to water there after a while; not in a pack, nor on the ground (Maynard, 12-22)', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            pack = g.makeItem('backpack'), can = g.makeItem('canteen'), pot = g.makeItem('ceramic_flask'), ice = g.makeItem('ice_shavings', 50),
            turns = n => {
                for (let i = 0; i < n; i++) {
                    g.turn++;
                    g.tickSchedule();
                }
            },
            inside = it => it.inventory.items.map(i => g.isLiquid(i) ? {...i.parts} : [i.kind, i.count]);
        g.gameMap.rules.apPool = '10';
        for (const it of [pack, can, pot, ice]) g.addItem(c, it, true);
        g.playerEquip(c, pack.id);
        const move = (it, to, n) => {
            c.ap = g.apMax(c);
            return g.playerTransfer(c, it.id, to.id, n);
        };
        // In the pack it keeps; so does what's on the ground
        const left = g.makeItem('ice_shavings', 3);
        g.addItem(g.groundAt(1, 0, true), left, true);
        out.pack = move(ice, pack);
        turns(200);
        out.kept = [ice.count, left.count, g.mixAt(1, 0).water ?? 0];
        // Some into an empty canteen, a full stack at a time; not yet water to drink
        out.into = [g.addProblem(can, ice), move(ice, can, 20), inside(can), g.consumeProblem(c, can.id)];
        turns(39);
        out.yet = inside(can);
        // (Water can be put in with it)
        g.addItem(can, g.makeLiquid('water', 100));
        out.both = [inside(can).length, g.liquidIn(can).count];
        turns(21);
        out.melted = [inside(can), g.consumeProblem(c, can.id), g.itemName(g.liquidIn(can))];
        // No more than there's room for; none with what doesn't mix with water
        const more = g.makeItem('ice_shavings', 50);
        out.fits = [g.fitCount(can, more), g.fitCount(pot, more)];
        g.addItem(pot, g.makeLiquid('lava', 50), true);
        out.lava = g.addProblem(pot, more);
        const cold = g.makeItem('ceramic_flask');
        g.addItem(cold, g.makeItem('ice_shavings', 5));
        out.onIce = g.addProblem(cold, g.makeLiquid('lava', 50));
        // Other solids, as ever
        out.rock = g.addProblem(can, g.makeItem('pebble'));
        return out;
    });
    expect(r).toEqual({
        pack:true, kept:[50, 3, 0], into:['', true, [['ice_shavings', 20]], 'empty'], yet:[['ice_shavings', 20]],
        both:[2, 100], melted:[[{water:284}], '', 'water'], fits:[50, 25], lava:'unmixable', onIce:'unmixable', rock:'solid'
    });
});
