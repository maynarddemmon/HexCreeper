/* global g, c, q, give */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T} from './helpers.mjs';

/*  Who keeps a shop: the town's smith, who mends things for gold (Maynard, 12-28; see
    js/hc/model/Keepers.js, view/KeeperDialog.js), with the game's own data. Your character, on
    open ground, 2 from a blacksmith's counter; the smith by it, and your character next to
    him, with 1000 gold. On window: g, c (your character), q (the smith), and give(kind,
    durability, p), something for it (or p) to carry. */
const setUp = async page => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore(), f = g.makeFixture(c.x + 2, c.y, 'blacksmith_counter');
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
    });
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

test('in the town, he\'s there after the first turn, and the counter and the forge can still be got to', async ({page}) => {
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
        done([smiths.length, ...[...['blacksmith_counter', 'forge'].map(k => all.find(f => f.subtype === k)), smiths[0]].map(a => g.neighbors(a.x, a.y).some(([x, y]) => seen.has(g.key(x, y))))]);
    })))).toEqual([1, true, true, true]);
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
    await expect(page.getByText(T('mend-none'))).toBeVisible();
});
