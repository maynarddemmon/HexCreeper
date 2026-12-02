/* global enemy, hits, kinds */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTile} from './helpers.mjs';

/*  Enemies that strike past the cells next to them: reaches, throws and shots (see
    Attacks.js: Enemy attacks; SquadAI.js). Your core is at (0, 0), sturdy, with nothing else
    on the board; every hit hits, and nothing breaks. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.ammoBreak = '0';
        g.fixMaxHp(c, 200);
        g.setHp(c, Infinity);
        // (An enemy of profile id at (x, y), its items as they're rolled; hits on your core)
        window.enemy = (id, x, y) => g.addPiece('core', 'enemy', x, y, null, id);
        window.hits = () => g.combatLog.filter(e => e.kind === 'hit' && e.a.owner === 'enemy').length;
        window.kinds = p => (p.inventory?.items ?? []).map(it => it.kind);
    });
});

test('an enemy\'s kits: its reach, what it has to throw, then its weapon thrown; it remembers its missiles', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = enemy('hobgoblin_spearman', 5, 0),
            darts = e.inventory.items.find(it => it.kind === 'dart');
        return {
            kits:g.enemyKits(e).map(k => [
                k.src === null ? null : k.weaponThrow ? 'weapon' : g.itemKind(k.item).id, k.count, k.reach
            ]),
            incs:g.throwIncrements(e),
            missiles:[...e.missiles].sort(),
            weapon:g.equippedIn(e, 'weapon').kind,
            dartId:darts.id === g.enemyKits(e)[1].src
        };
    });
    // (A spear reaches 2, and is thrown 2 an increment; darts too)
    expect(r).toEqual({
        kits:[[null, Infinity, 2], ['dart', 3, 2 * r.incs], ['weapon', 1, 2 * r.incs]],
        incs:r.incs, missiles:['dart', 'spear'], weapon:'spear', dartId:true
    });
});

test('an archer shoots from where it is, from past the plan range too, and its arrow lands by the target', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [];
        for (const x of [5, 10]) {
            for (const e of g.piecesOf('enemy')) g.removePiece(e);
            g.gameMap.ground.clear();
            const e = enemy('goblin_archer', x, 0), before = g.ammoCount(e, ['arrow']), h = hits();
            g.playerWait();
            out.push({
                at:[e.x, e.y], shot:hits() - h, used:before - g.ammoCount(e, ['arrow']),
                landed:g.groundAt(0, 0)?.inventory.items[0]?.kind ?? null
            });
        }
        return out;
    });
    expect(r).toEqual([
        {at:[5, 0], shot:1, used:1, landed:'arrow'},
        {at:[10, 0], shot:1, used:1, landed:'arrow'}
    ]);
});

test('an archer out of your sight doesn\'t shoot: it comes into sight to', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = enemy('goblin_archer', 10, 0), out = [];
        g.gameMap.rules.visionRadius = '8';
        out.push(g.inSight(e.x, e.y));
        for (let t = 0; t < 6 && !hits(); t++) {
            const seen = g.inSight(e.x, e.y);
            g.playerWait();
            if (hits()) out.push(seen || g.inSight(e.x, e.y), hc.hexDist(e, g.getPlayerCore()) <= 8);
        }
        return out;
    });
    expect(r).toEqual([false, true, true]);
});

test('an archer with no line of fire steps to get one, and shoots; one in a wall\'s shadow closes in', async ({page}) => {
    await putTile(page, 3, 0, 'solid', 'stone_wall');
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = enemy('goblin_archer', 5, 0), c = g.getPlayerCore(), out = [];
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '2';
        e.ap = g.apMax(e);
        out.push(g.lineOfFire(e, c));
        g.playerWait();
        out.push(hits(), hc.hexDist(e, c) >= 4);
        // (Behind a longer wall, no cell it could step to has a line of fire)
        for (const [x, y] of [[3, -1], [2, 1]]) g.gameMap.tiles.set(g.key(x, y), g.makeTile(x, y, 'solid', 'stone_wall'));
        g.removePiece(e);
        const f = enemy('goblin_archer', 5, 0), h = hits();
        f.ap = g.apMax(f);
        g.playerWait();
        out.push(hits() - h, hc.hexDist(f, c) < 5);
        return out;
    });
    expect(r).toEqual([null, 1, true, 0, true]);
});

test('a pike strikes from 2 or 3 hexes off, not stepping next to you', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [];
        for (const x of [2, 3]) {
            for (const e of g.piecesOf('enemy')) g.removePiece(e);
            const e = enemy('hobgoblin_pikeman', x, 0), h = hits();
            g.playerWait();
            out.push([e.x, e.y, hits() - h]);
        }
        return out;
    });
    expect(r).toEqual([[2, 0, 1], [3, 0, 1]]);
});

test('a spearman throws its darts first, and its spear only once it has none', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = enemy('hobgoblin_spearman', 4, 0), out = [],
            darts = () => e.inventory.items.find(it => it.kind === 'dart')?.count ?? 0,
            had = darts();
        g.playerWait();
        out.push([had - darts(), g.equippedIn(e, 'weapon')?.kind ?? null]);
        g.takeOut(e, e.inventory.items.find(it => it.kind === 'dart'));
        e.ap = g.apMax(e);
        g.playerWait();
        out.push([kinds(e).includes('spear'), hc.hexDist(e, g.getPlayerCore()) > 1]);
        return out;
    });
    expect(r).toEqual([[1, 'spear'], [false, true]]);
});

test('an enemy picks up its missiles next to it, and equips its weapon again', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = enemy('hobgoblin_spearman', 4, 0),
            spear = g.equippedIn(e, 'weapon'), darts = e.inventory.items.find(it => it.kind === 'dart');
        g.takeOut(e, spear);
        g._unequip(spear);
        g.addItem(g.groundAt(5, 0, true), spear, true);
        g.takeOut(e, darts);
        g.addItem(g.groundAt(4, 0, true), darts, true);
        g.addItem(g.groundAt(4, 1, true), g.makeItem('arrow', 3), true);  // (not its)
        const near = g.missilesNear(e).map(m => m.item.kind).sort(),
            took = g.enemyPickUp(e);
        return {
            near, took:took === darts.count + 1, weapon:g.equippedIn(e, 'weapon')?.kind,
            left:g.groundAt(4, 1)?.inventory.items.length, log:g.combatLog.filter(l => l.kind === 'pickup').length
        };
    });
    expect(r).toEqual({near:['dart', 'spear'], took:true, weapon:'spear', left:1, log:2});
});

test('a slinger that has run out goes after its stones, and picks them up', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = enemy('goblin_slinger', 6, 0);
        g.takeOut(e, e.inventory.items.find(it => it.kind === 'sling_stone'));
        g.addItem(g.groundAt(6, 4, true), g.makeItem('sling_stone', 5), true);
        for (let t = 0; t < 6 && !g.ammoCount(e, ['stone']); t++) g.playerWait();
        return g.ammoCount(e, ['stone']);
    });
    expect(r).toBe(5);
});

test('an enemy\'s missiles are saved with it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        enemy('goblin_archer', 5, 0);
        const o = JSON.parse(JSON.stringify(g.exportToObj()));
        g.importFromObj(o);
        return g.piecesOf('enemy')[0].missiles;
    });
    expect(r).toEqual(['arrow']);
});
