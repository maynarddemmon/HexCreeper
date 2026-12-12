import {test, expect} from '@playwright/test';
import {startGame, clearBoard, setComponentAttrs} from './helpers.mjs';

// Gold on the ground (see Items.js, Collect.js): the piles the tile generators leave, any
// piece of yours picking it up, and the gold your pieces find (Game.goldFound).

// The fixtures, and the gold on the ground, made when the game is restarted with these
// proximity tile generator attrs (and a fixed seed), heals and harms of the generator's
// default kinds (which the map's file turns off).
const madeWith = async (page, attrs) => {
    await setComponentAttrs(page, {tile:{healPerQuad:3, harmPerQuad:2, healType:'heal', harmType:'harm', ...attrs}});
    return page.evaluate(() => {
        const g = hc.app.game;
        g.seed = 99;
        g.reset();
        return {
            fixtures:[...g.gameMap.fixtures.values()].map(f => ({...f})),
            gold:[...g.gameMap.ground.values()]
                .map(p => ({x:p.x, y:p.y, items:p.inventory.items.map(it => [it.kind, it.count])}))
        };
    });
};

test('goldChance turns heals into piles of goldMin to goldMax gold coins on the ground, from the seed', async ({page}) => {
    await startGame(page);
    const none = await madeWith(page, {goldChance:0}),
        all = await madeWith(page, {goldChance:100, goldMin:7, goldMax:9});
    expect(none.gold).toEqual([]);
    expect(all.fixtures.some(t => t.type === 'heal')).toBe(false);
    expect(all.gold.length).toBe(none.fixtures.filter(t => t.type === 'heal').length);
    expect(all.gold.every(({items}) => items.length === 1 && items[0][0] === 'gold_coin' && items[0][1] >= 7 &&
        items[0][1] <= 9)).toBe(true);
    expect(new Set(all.gold.map(p => p.items[0][1])).size).toBeGreaterThan(1);
    // Gold doesn't move the rest: the same cells, heal or gold, and the same harms
    const cells = ({fixtures, gold}) => [
        ...fixtures.map(t => t.x + ',' + t.y + (t.type === 'harm' ? 'h' : '')), ...gold.map(p => p.x + ',' + p.y)
    ].sort();
    expect(cells(all)).toEqual(cells(none));
    
    const some = await madeWith(page, {goldChance:50}),
        again = await madeWith(page, {goldChance:50});
    expect(again).toEqual(some); // from the seed
    
    // With no kind of heal (as the maps have it now), a heal's place is only its chance of
    // gold: as many piles, no heals; and no kind of harm, no harms.
    const noHeals = await madeWith(page, {goldChance:50, healType:'', harmType:''});
    expect(noHeals.fixtures.filter(t => t.type === 'heal' || t.type === 'harm')).toEqual([]);
    expect(noHeals.gold.length).toBe(some.gold.length);
    expect(noHeals.gold.length).toBeGreaterThan(0);
});

test.describe('on a cleared board', () => {
    test.beforeEach(async ({page}) => {
        await startGame(page);
        await clearBoard(page);
        await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            g.removeKind(c, 'gold_coin', Infinity);
            g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '20';
            c.ap = g.apMax(c);
        });
    });
    
    test('any piece of yours picks up gold on or next to its cell, starting a stack if it carries none, as much as it can carry; not one carrying gold it doesn\'t collect onto', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [],
                coin = hc.items.get('gold_coin').weight,
                stacks = p => p.inventory.items.filter(it => it.kind === 'gold_coin')
                    .map(it => [it.count, !!it.autocollect]);
            // Carrying none, it starts a stack (flagged), with as much as it can carry: the rest stays
            g.gameMap.rules.carryWeight = String(g.inventoryTotals(c).weight + coin * 20.5);   // 20 coins more
            g.addItem(g.groundAt(1, 0, true), g.makeItem('gold_coin', 50), true);
            g.autoCollect();
            out.push(stacks(c), g.countOf(g.groundAt(1, 0), 'gold_coin'));
            // Carrying gold it doesn't collect onto, it leaves it
            g.gameMap.rules.carryWeight = '1000000000';
            delete c.inventory.items.find(it => it.kind === 'gold_coin').autocollect;
            g.autoCollect();
            out.push(stacks(c), g.countOf(g.groundAt(1, 0), 'gold_coin'));
            // Another piece of yours, carrying none, picks it up (at the start of the turn,
            // with the points)
            g.playerPlace(0, 1, c);                          // (costs 5)
            g.playerWait();
            out.push(stacks(g.pieceAt(0, 1)), g.groundAt(1, 0) ?? null, g.goldFound);
            return out;
        });
        expect(r).toEqual([[[20, true]], 30, [[20, false]], 30, [[30, true]], null, 50]);
    });
    
    test('the gold your pieces find counts (goldFound): taken from the ground, a corpse or a chest, spent or not; not what one of them left, nor what passes between them; saved; a goal value', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), out = [],
                gold = n => g.makeItem('gold_coin', n),
                coinsIn = holder => holder.inventory.items.find(it => it.kind === 'gold_coin'),
                goal = () => [g.goldFound, g.gameMap.objectives[0].progress, g.outcome];
            g.gameMap.def = {...g.gameMap.def, objectives:hc.goals.fromMap({goals:[
                {id:'finder', name:'Finder', expression:'goldFound >= 18', progress:'{goldFound}/18', ends:true}
            ]})};
            g.gameMap.objectives = [{value:false, locked:false, progress:'', shown:true}];
            // Off the ground, by hand
            g.addItem(g.groundAt(0, 0, true), gold(4), true);
            g.playerTake(c, coinsIn(g.groundAt(0, 0)).id);
            out.push(goal());
            // What it drops (left, so not picked up again by itself), and takes back, isn't found again
            g.playerDrop(c, coinsIn(c).id, 3);
            out.push(g.countOf(c, 'gold_coin'));
            g.playerTake(c, coinsIn(g.groundAt(0, 0)).id);
            out.push(goal());
            // In a pouch in a corpse: the pouch, and what's in it
            const corpse = g.makeItem('corpse'), pouch = g.makeItem('belt_pouch');
            g.addItem(pouch, gold(6), true);
            g.addItem(corpse, pouch, true);
            g.addItem(g.groundAt(1, 0, true), corpse, true);
            g.playerTake(c, pouch.id);
            out.push(goal());
            // Spent (placing a piece costs 5 of its 10), it's still found; the rest (in the
            // pouch) given to that piece isn't found again
            g.playerPlace(0, 1, c);
            const q = g.pieceAt(0, 1);
            g.playerTransfer(c, pouch.id, 'party:' + q.id);
            out.push([g.countOf(q, 'gold_coin'), g.goldFound]);
            // In a chest, open
            const chest = {...g.makeFixture(-1, 0, 'chest'), revealedAt:g.turn, shown:true};
            chest.state = {...chest.state, open:true, locked:false};
            chest.inventory = {items:[gold(8)]};
            g.gameMap.fixtures.set(g.key(-1, 0), chest);
            g.playerTake(c, coinsIn(chest).id);
            out.push(goal());
            const copy = new hc.Game();
            copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
            out.push(copy.goldFound);
            return out;
        });
        expect(r).toEqual([
            [4, '4/18', null], 1, [4, '4/18', null], [10, '10/18', null], [5, 10], [18, '18/18', 'won'], 18
        ]);
    });
});
