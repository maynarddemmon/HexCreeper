/* global g, c, q, give */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T} from './helpers.mjs';

/*  Who keeps a shop: the town's smith and leatherworker, who mend things for gold, and the
    apothecary, who makes medicine (Maynard, 12-28; see
    js/hc/model/Keepers.js, view/KeeperDialog.js), with the game's own data. Your character, on
    open ground, 2 from a blacksmith's counter (or another's); the smith by it, and your
    character next to him, with 1000 gold. On window: g, c (your character), q (the smith), and give(kind,
    durability, p), something for it (or p) to carry. */
const setUp = async (page, counter = 'blacksmith_counter') => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(counter => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore(), f = g.makeFixture(c.x + 2, c.y, counter);
        f.revealedAt = 0;
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        g.world.changed();
        g.selectedId = c.id;
        c.ap = 1000;
        c.inventory.items = [];
        c.skills = {};
        g.addItem(c, g.makeItem('backpack'), true);
        g.equipAll(c);
        g.setGold(1000);
        g.settleKeepers();
        const q = window.q = g.allPiecesOf('person')[0], [x, y] = g.neighbors(q.x, q.y).find(([x, y]) => g.isOpen(x, y) && (!g.pieceAt(x, y) || g.pieceAt(x, y) === c));
        g.gameMap.board.delete(g.key(c.x, c.y));
        Object.assign(c, {x, y});
        g.gameMap.board.set(g.key(x, y), c.id);
        window.give = (kind, d, p = c) => {
            const it = g.makeItem(kind);
            g.setDurability(it, d);
            g.addItem(p === c ? c.inventory.items[0] : p, it, true);
            return it;
        };
    }, counter);
};

test('the smith\'s by the counter, a level 15 dwarf clan smith, once, and still when it\'s loaded', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        g.settleKeepers();
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        copy.settleKeepers();
        const who = o => o.allPiecesOf('person').map(p => [p.level, p.species, p.backgrounds.some(b => b.id === 'clan_smith'), o.keeperOf(p)?.name === p.name, o.adjacent(p, o.gameMap.fixtures.get(o.key(p.keeps.x, p.keeps.y)))]);
        return [who(g), who(copy)];
    })).toEqual(Array(2).fill([[15, 'dwarf', true, true, true]]));
});

test('in the town, each of them\'s there after the first turn, and can be got to, as can their counters and the forge', async ({page}) => {
    await startGame(page, {realData:true});
    expect(await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', def => {
        const g = hc.app.game;
        Object.assign(g, {mapDef:def, mapDefs:def.linked ?? {}, seed:3, character:null});
        g.reset();
        g.endPlayerTurn();
        const smiths = g.allPiecesOf('person').filter(p => p.keeps), all = [...g.gameMap.fixtures.values()].filter(f => g.gameMap.has(f.x, f.y)),
            core = g.getPlayerCore(), seen = new Set([g.key(core.x, core.y)]), queue = [[core.x, core.y]];
        for (const [x, y] of queue) {
            for (const [nx, ny] of g.neighbors(x, y)) {
                const k = g.key(nx, ny);
                if (seen.has(k) || !(g.isOpen(nx, ny) || g.gameMap.fixtures.get(k)?.subtype === 'town_door') || g.pieceAt(nx, ny)?.owner === 'person' || seen.size > 6000) continue;
                seen.add(k);
                queue.push([nx, ny]);
            }
        }
        const got = a => g.neighbors(a.x, a.y).some(([x, y]) => seen.has(g.key(x, y)));
        done([smiths.length, ['blacksmith_counter', 'forge', 'leather_counter', 'apothecary_counter'].every(k => got(all.find(f => f.subtype === k))), smiths.every(got)]);
    })))).toEqual([3, true, true]);
});

test('he mends weapons, armor and metal things, equipped or packed, broken or worn, to perfect, for gold and no action points; not leather', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const sword = give('long_sword', 60), axe = give('battle_axe', 0), shield = give('wooden_shield', 80);
        give('leather_boots', 40);
        give('dagger', 100);
        g.playerEquip(c, sword.id);
        c.ap = 1000;
        const out = [], items = () => g.mendable(c, q).flatMap(o => o.items), gold = g.countOf(c, 'gold_coin'), price = [sword, axe, shield].reduce((n, it) => n + g.mendPrice(c, it), 0);
        out.push(items().map(it => it.kind), g.playerMend(c, q, [axe]), g.durabilityOf(axe), g.playerMend(c, q, items()), g.durabilityOf(sword), items(),
            gold - g.countOf(c, 'gold_coin') === price, c.ap, g.combatLog.at(-1).what);
        return out;
    })).toEqual([['long_sword', 'battle_axe', 'wooden_shield'], true, 100, true, 100, [], true, 1000, 'long sword, wooden shield']);
});

test('it costs more the more it\'s worn, and the better it is, less with Haggle, and more than mending it adds to what it sells for', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const at = (kind, d, quality) => {
                const it = Object.assign(give(kind, d), quality ? {quality} : {}), before = g.itemValue(it), price = g.mendPrice(c, it), sold = () => g.tradePrice(c, it, 1, 'sell'), was = sold();
                g.setDurability(it, 100);
                return {price, gain:sold() - was, more:g.itemValue(it) > before};
            }, all = [90, 74, 50, 49, 24, 0].map(d => at('breastplate', d)), prices = all.map(o => o.price);
        const out = [prices.every((n, i) => !i || n > prices[i - 1]), all.every(o => o.price >= o.gain), at('long_sword', 50, 'masterwork').price > 5 * at('long_sword', 50).price];
        const before = at('plate_armor', 0).price;
        g.trainSkill(c, 'haggle');
        c.skills.haggle.level = 80;
        return [...out, at('plate_armor', 0).price < before];
    })).toEqual([true, true, true, true]);
});

test('it can\'t be done without the gold, from further off, or for what isn\'t there; a follower by him has its things mended too, out of the talker\'s purse', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const [x, y] = g.neighbors(c.x, c.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y)), s = g.addFollower(c, x, y, {species:'human', backgrounds:['soldier'], level:2, name:'Osric'});
        s.inventory.items = [];
        const sword = give('long_sword', 20), helm = give('iron_helm', 20, s), out = [g.mendable(c, q).map(o => [o.p === c || o.p.name, o.items.length])];
        g.setGold(0);
        out.push(g.mendProblem(c, q, [sword]), g.playerMend(c, q, [sword]), g.durabilityOf(sword));
        g.setGold(1000);
        out.push(g.mendProblem(c, q, []), g.mendProblem(c, q, [g.makeItem('long_sword')]), g.playerMend(c, q, [helm]), g.durabilityOf(helm));
        c.x += 20;
        out.push(g.mendProblem(c, q, [sword]));
        return out;
    })).toEqual([[[true, 1], ['Osric', 1]], 'gold', false, 20, 'missing', 'missing', true, 100, 'player']);
});

test('stepping into him opens his dialog: what\'s worn, and what each costs; Repair, Repair equipped and Repair all', async ({page}) => {
    await setUp(page);
    const key = await page.evaluate(() => {
        g.playerEquip(c, give('long_sword', 60).id);
        give('battle_axe', 0);
        give('iron_helm', 30);
        c.ap = 1000;
        return ['e', 'd', 'c', 'z', 'a', 'q'][g.neighbors(c.x, c.y).findIndex(([x, y]) => x === q.x && y === q.y)];
    });
    const button = name => page.getByRole('button', {name}), durabilities = () => page.evaluate(() => c.inventory.items.concat(c.inventory.items[0].inventory.items)
        .filter(i => ['long_sword', 'battle_axe', 'iron_helm'].includes(i.kind)).map(i => g.durabilityOf(i)).sort((a, b) => a - b));
    await page.keyboard.press(key);
    await expect(page.getByText('Hargrim', {exact:true})).toBeVisible();
    await expect(page.getByText(T('mend-on', 'long sword'))).toBeVisible();
    await expect(page.getByText(T('mend-worn', 'broken', 0, 100))).toBeVisible();
    await button(/: battle axe$/).click();
    expect(await durabilities()).toEqual([30, 60, 100]);
    await button(/^Repair equipped/).click();
    expect(await durabilities()).toEqual([30, 100, 100]);
    // (One thing left: its own button does)
    await expect(button(/^Repair all/)).toHaveCount(0);
    await button(/: iron helm$/).click();
    expect(await durabilities()).toEqual([100, 100, 100]);
    await expect(page.getByText(T('mend-none', 'Hargrim'))).toBeVisible();
});

test('the leatherworker mends leather, and nothing else', async ({page}) => {
    await setUp(page, 'leather_counter');
    expect(await page.evaluate(() => {
        for (const k of ['leather_boots', 'long_sword', 'chain_shirt', 'wooden_shield', 'sling']) give(k, 40);
        const items = g.mendable(c, q).flatMap(o => o.items);
        return [items.map(it => it.kind).sort(), g.playerMend(c, q, items), items.map(it => g.durabilityOf(it))];
    })).toEqual([['leather_boots', 'sling'], true, [100, 100]]);
});

test('the apothecary makes medicine of what you carry, for gold: more than it sells for, less than the shop asks', async ({page}) => {
    await setUp(page, 'apothecary_counter');
    expect(await page.evaluate(() => {
        const add = (kind, n) => g.addItem(c.inventory.items[0], g.makeItem(kind, n), true), {makes} = g.keeperOf(q), [tonic, draught, bandages] = makes,
            has = (...kinds) => kinds.map(k => g.countOf(c, k)), out = [];
        // (None of it does what it hasn't the makings of)
        out.push(makes.map(m => g.makeProblem(c, q, m)));
        add('wormwood', 1);
        add('dried_wormwood', 2);
        add('crawler_stalk', 5);
        add('rag', 3);
        out.push(makes.map(m => g.makeCount(c, m)), g.makeProblem(c, q, draught, 3));
        const gold = g.countOf(c, 'gold_coin'), price = 2 * g.makePrice(c, tonic) + g.makePrice(c, draught) + 3 * g.makePrice(c, bandages);
        out.push(g.playerMake(c, q, tonic, 2), has('wormwood', 'dried_wormwood', 'vial', 'wormwood_tonic'), g.playerMake(c, q, draught), has('crawler_stalk', 'healing_draught'),
            g.playerMake(c, q, bandages, 3), has('rag', 'bandage'), gold - g.countOf(c, 'gold_coin') === price, c.ap);
        const vial = c.inventory.items[0].inventory.items.find(i => g.liquidIn(i)?.parts.wormwood_tonic), fee = g.makePrice(c, tonic);
        out.push(fee > g.tradePrice(c, vial, 1, 'sell'), fee < g.tradePrice(c, vial, 1, 'buy'));
        g.setGold(0);
        out.push(g.makeProblem(c, q, tonic), g.playerMake(c, q, tonic));
        return out;
    })).toEqual([['short', 'short', 'short'], [3, 2, 3], 'short', true, [0, 1, 2, 100], true, [3, 50], true, [0, 6], true, 1000, true, true, 'gold', false]);
});

test('a healing draught heals 8 HP, but no critical wound', async ({page}) => {
    await setUp(page, 'apothecary_counter');
    expect(await page.evaluate(() => {
        const dose = n => g.consumeEffects(c, g.makeLiquid('healing_draught', n), n).heals;
        return [dose(50), dose(25)];
    })).toEqual([8, 4]);
});

test('the apothecary\'s dialog: what each takes, how much of it you have, and Make, once or as many as you can', async ({page}) => {
    await setUp(page, 'apothecary_counter');
    const key = await page.evaluate(() => {
        g.addItem(c.inventory.items[0], g.makeItem('rag', 3), true);
        g.setGold(4);
        return ['e', 'd', 'c', 'z', 'a', 'q'][g.neighbors(c.x, c.y).findIndex(([x, y]) => x === q.x && y === q.y)];
    });
    await page.keyboard.press(key);
    await expect(page.getByText('Isaura', {exact:true})).toBeVisible();
    await expect(page.getByText(T('make-takes', 'a rag', 3))).toBeVisible();
    await expect(page.getByRole('button', {name:/tonic$/})).toHaveClass(/disabled/);
    // (4 gold: enough for two, at 2 each)
    await page.getByRole('button', {name:/^Make 2 .*bandages$/}).click();
    expect(await page.evaluate(() => [g.countOf(c, 'bandage'), g.countOf(c, 'rag'), g.countOf(c, 'gold_coin')])).toEqual([4, 1, 0]);
});

test('the leatherworker tans raw hides, and makes leather into things of the hide, for gold, with no kit or skill of yours; dearer for an exotic one, and dearer than what it adds to what it sells for', async ({page}) => {
    await setUp(page, 'leather_counter');
    expect(await page.evaluate(() => {
        const add = (kind, n, hide) => g.addItem(c.inventory.items[0], g.setHide(g.makeItem(kind, n), hide), true), craft = id => hc.crafts.get(id),
            boots = craft('leather_boots'), tan = craft('medium_leather'), out = [];
        out.push(g.leatherWork(c, q), g.orderProblem(c, q, boots, null));
        add('medium_hide', 2, 'skarumam');
        add('leather_scraps', 3);
        out.push(g.leatherWork(c, q).tans.map(o => [o.kind, o.hide, o.count, o.crafts.map(k => k.id)]), g.orderProblem(c, q, boots, null), g.orderProblem(c, q, boots, 'skarumam'));
        const gold = g.countOf(c, 'gold_coin'), price = 2 * g.orderPrice(c, tan, 'skarumam') + g.orderPrice(c, boots, 'skarumam');
        out.push(g.playerOrder(c, q, tan, 'skarumam', 2), g.countOf(c, 'medium_hide'), g.countOf(c, 'leather_scraps', 'skarumam'),
            g.playerOrder(c, q, boots, 'skarumam'), g.countOf(c, 'leather_scraps', 'skarumam'), g.countOf(c, 'leather_scraps', null), g.countOf(c, 'leather_boots', 'skarumam'),
            gold - g.countOf(c, 'gold_coin') === price, c.ap);
        // (Not a kit, which takes metal; nor anything masterwork)
        const ids = g.leatherWork(c, q).works[0].crafts.map(k => k.id);
        out.push(ids.includes('leather_armor'), ids.some(id => /kit|masterwork/.test(id)));
        const sells = (kind, n, hide) => g.tradePrice(c, g.setHide(g.makeItem(kind, n), hide), n, 'sell');
        out.push(g.orderPrice(c, boots, 'skarumam') > 5 * g.orderPrice(c, boots, 'ogre'),
            g.leatherWork(c, q).works[0].crafts.every(k => ['ogre', 'skarumam'].every(h => g.orderPrice(c, k, h) >= sells(k.into[0].kind, 1, h) - sells('leather_scraps', k.from.leather_scraps, h))));
        g.setGold(0);
        out.push(g.orderProblem(c, q, boots, 'skarumam'), g.playerOrder(c, q, boots, 'skarumam'));
        return out;
    })).toEqual([{tans:[], works:[]}, 'short', [['medium_hide', 'skarumam', 2, ['medium_leather']]], 'short', 'short',
        true, 0, 8, true, 4, 3, 1, true, 1000, true, false, true, true, 'gold', false]);
});

test('the smith and the apothecary do none of that', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        g.addItem(c.inventory.items[0], g.makeItem('leather_scraps', 9), true);
        return [g.leatherWork(c, q), g.orderProblem(c, q, hc.crafts.get('leather_boots'), null)];
    })).toEqual([{tans:[], works:[]}, 'missing']);
});

test('the leatherworker\'s dialog: Tan for a raw hide; Make… for a leather opens what it can be made into, and stays open', async ({page}) => {
    await setUp(page, 'leather_counter');
    const key = await page.evaluate(() => {
        const add = (kind, n, hide) => g.addItem(c.inventory.items[0], g.setHide(g.makeItem(kind, n), hide), true);
        add('large_hide', 1, 'ogre');
        add('leather_scraps', 8, 'goblin');
        return ['e', 'd', 'c', 'z', 'a', 'q'][g.neighbors(c.x, c.y).findIndex(([x, y]) => x === q.x && y === q.y)];
    });
    const button = name => page.getByRole('button', {name}), has = (kind, hide) => page.evaluate(([k, h]) => g.countOf(c, k, h), [kind, hide]);
    await page.keyboard.press(key);
    await button(/^Tan .*ogre skin$/).click();
    expect(await has('leather_scraps', 'ogre')).toBe(10);
    const boots = button(/^Make · .*goblin hide boots$/);
    await expect(boots).toHaveCount(0);
    await button(/^Make….*goblin hide$/).click();
    await boots.click();
    expect(await has('leather_boots', 'goblin')).toBe(1);
    await boots.click();
    expect([await has('leather_boots', 'goblin'), await has('leather_scraps', 'goblin')]).toEqual([2, 0]);
    // (None of it's left, so nor is its list; the ogre's is there to open)
    await expect(boots).toHaveCount(0);
    await expect(button(/^Make….*ogre skin$/)).toBeVisible();
});
