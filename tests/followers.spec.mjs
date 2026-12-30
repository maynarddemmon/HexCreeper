/* global a, core, foe */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T} from './helpers.mjs';

/*  Your followers' auto-pilot (Maynard, 12-25): see js/hc/model/AutoFight.js. The core at
    (0, 0) with a at (1, 0) linked to it, on open ground, sure to hit, 2 action points each
    turn, a new turn begun. */
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore(), {rules} = g.gameMap;
        rules.apPool = rules.apRecovery = '2';
        g.setGold(1000);
        g.playerPlace(1, 0, core);
        g.playerWait();
        window.a = g.pieceAt(1, 0);
        window.core = core;
        a.fixedHp = 20;
        g.updateMaxHp(a);
        g.setHp(a, 20);
        g.selectedId = core.id;
        window.foe = (x, y, hp = 40) => {
            const e = g.addPiece('core', 'enemy', x, y);
            e.fixedHp = hp;
            g.updateMaxHp(e);
            g.setHp(e, hp);
            e.ap = 0;
            g.addEffect(e, 'exhausted', 50);
            return e;
        };
    });
};

test('a follower with a leader follows, unless it\'s told not to; your character, and one with no leader, does nothing till it\'s told', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [g.orderOf(core), g.orderOf(a), g.setOrder(core, 'fight'), g.setOrder(a, 'dance')];
        g.playerDetach(a);
        out.push(g.orderOf(a), g.setOrder(a, 'follow'), g.orderOf(a), g.guideOf(a) === core);
        return out;
    });
    expect(r).toEqual(['off', 'follow', false, false, 'off', true, 'follow', true]);
});

test('told to stay, it stays; told to follow again, or with no leader but told to, it comes', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [],
            walk = (dx, n) => {
                for (let i = 0; i < n; i++) {
                    g.playerAct(core, core.x + dx, core.y);
                    g.playerWait();
                }
                return g.cellDist(core, a);
            };
        g.setOrder(a, 'off');
        out.push(walk(-1, 4));
        g.setOrder(a, 'follow');
        for (let i = 0; i < 4; i++) g.playerWait();
        out.push(g.cellDist(core, a));
        g.playerDetach(a);
        g.playerWait();
        g.setOrder(a, 'follow');
        out.push(walk(-1, 3) <= 2);
        return out;
    });
    expect(r).toEqual([5, 1, true]);
});

test('one that fights strikes what it can as your turn ends, with the points it has left; one that only follows doesn\'t', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = foe(2, 0), out = [];
        g.playerWait();
        out.push(g.hpOf(e));
        g.setOrder(a, 'fight');
        g.playerWait();
        out.push(g.hpOf(e) < 40, [a.x, a.y]);
        return out;
    });
    expect(r).toEqual([40, true, [1, 0]]);
});

test('it goes to an enemy near its leader, but no further from it than its leader\'s boons reach, and back when there\'s none', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [], e = foe(4, 0);
        g.setOrder(a, 'fight');
        for (let i = 0; i < 4; i++) g.playerWait();
        out.push([a.x, a.y], g.hpOf(e) < 40);
        g.removePiece(e);
        foe(9, 0);
        for (let i = 0; i < 4; i++) g.playerWait();
        out.push(g.cellDist(core, a));
        return out;
    });
    expect(r).toEqual([[3, 0], true, 1]);
});

test('badly hurt, it backs off', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = foe(2, 0);
        g.setOrder(a, 'fight');
        g.setHp(a, 1);
        g.playerWait();
        return [g.hpOf(e), g.cellDist(a, e) > 1];
    });
    expect(r).toEqual([40, true]);
});

test('one seeing to itself doesn\'t keep your turn from ending by itself; one waiting for you does', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, turns = order => {
            g.setOrder(a, order);
            const was = g.turn;
            g.playerAct(core, core.x, core.y + (g.pieceAt(core.x, core.y + 1) ? -1 : 1));
            g.playerAct(core, core.x, core.y + (g.pieceAt(core.x, core.y + 1) ? -1 : 1));
            const now = g.turn - was;
            g.playerWait();
            return now;
        };
        g.setGold(0);
        return [turns('off'), turns('follow'), turns('fight'), turns('defend')];
    });
    expect(r).toEqual([0, 1, 1, 1]);
});

test('what a follower does by itself is after its name in the info panel, and a menu of them under it changes it, or Shift+A; it\'s saved (Maynard, 12-29: it was Auto in its menu)', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('Escape');
    const order = page.locator('.myt-OrderBtn'), party = page.locator('.myt-PartyBtn'), turn = page.locator('.myt-TurnBtn'),
        choices = page.getByRole('menuitem').filter({visible:true}),
        name = id => T('info-party', T('order-' + id));
    await expect(party).toBeVisible();
    await page.evaluate(() => {
        hc.app.game.selectedId = a.id;
        hc.view.draw();
    });
    await expect(order).toHaveText(name('follow'));
    // (Between its name and the turn)
    const [n, o, t] = [await party.boundingBox(), await order.boundingBox(), await turn.boundingBox()];
    expect(o.x).toBeGreaterThanOrEqual(n.x + n.width);
    expect(t.x).toBeGreaterThanOrEqual(o.x + o.width);
    await order.click();
    await expect(choices).toHaveText(['follow', 'fight', 'defend', 'off'].map(id => T('order-' + id)));
    const box = await choices.first().boundingBox();
    expect(box.y).toBeGreaterThan(o.y + o.height - 3);
    expect(Math.abs(box.x - o.x)).toBeLessThan(10);
    // (The one it has, off)
    expect(await choices.evaluateAll(els => els.map(e => e.classList.contains('disabled')))).toEqual([true, false, false, false]);
    await choices.filter({hasText:T('order-defend')}).click();
    await expect(order).toHaveText(name('defend'));
    await expect(choices).toHaveCount(0);
    const saved = await page.evaluate(() => {
        const g = hc.app.game, copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return [g.orderOf(a), copy.orderOf(copy.pieces.get(a.id))];
    });
    expect(saved).toEqual(['defend', 'defend']);
    for (const id of ['off', 'follow']) {
        await page.keyboard.press('Shift+A');
        await expect(order).toHaveText(name(id));
    }
    // Esc closes it; and going to another piece
    await order.click();
    await page.keyboard.press('Escape');
    await expect(choices).toHaveCount(0);
    await order.click();
    await page.keyboard.press('Tab');
    await expect(choices).toHaveCount(0);
    await expect(order).toHaveText(name('all-each'));
});

test('your character\'s has all the others do one thing, or each its own, as at first; one then given its own leaves the rest with that; it\'s saved (Maynard, 12-29)', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('Escape');
    const order = page.locator('.myt-OrderBtn'), choices = page.getByRole('menuitem').filter({visible:true}),
        orders = () => page.evaluate(() => [a, window.b].map(p => hc.app.game.orderOf(p)));
    await page.evaluate(() => {
        const g = hc.app.game;
        window.b = g.addPiece('core', 'player', 0, 1, core.id);
        g.setOrder(window.b, 'fight');
        hc.view.draw();
    });
    await expect(order).toHaveText(T('info-party', T('order-all-each')));
    await order.click();
    await expect(choices).toHaveText(['each', 'follow', 'fight', 'defend', 'off'].map(id => T('order-all-' + id)));
    await choices.filter({hasText:T('order-all-defend')}).click();
    await expect(order).toHaveText(T('info-party', T('order-all-defend')));
    expect(await orders()).toEqual(['defend', 'defend']);
    expect(await page.evaluate(() => {
        const g = hc.app.game, copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return [g.orderOf(core), copy.partyOrder, copy.orderOf(copy.pieces.get(a.id))];
    })).toEqual(['off', 'defend', 'defend']);
    // (Each its own again: what they were told)
    await order.click();
    await choices.filter({hasText:T('order-all-each')}).click();
    expect(await orders()).toEqual(['follow', 'fight']);
    // (Shift+A, the next)
    await page.keyboard.press('Shift+A');
    await expect(order).toHaveText(T('info-party', T('order-all-follow')));
    expect(await orders()).toEqual(['follow', 'follow']);
    await page.evaluate(() => {
        hc.app.game.setOrder(a, 'off');
        hc.view.draw();
    });
    await expect(order).toHaveText(T('info-party', T('order-all-each')));
    expect(await orders()).toEqual(['off', 'follow']);
});

test('one that fights or defends itself comes along while no enemy\'s noticed you, and comes back once a fight is over; one that only follows waits, with one in sight', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, e = foe(9, 0),
            put = (p, x, y) => {
                g.world.board.delete(g.key(p.x, p.y));
                [p.x, p.y] = [x, y];
                g.world.board.set(g.key(x, y), p.id);
                g.piecesMoved();
            };
        g.setUnaware([e], 'post');
        g.noticeChance = () => 0;
        for (const order of ['follow', 'fight', 'defend']) {
            put(core, 0, 0);
            put(a, 1, 0);
            g.setOrder(a, order);
            for (let i = 0; i < 4; i++) {
                core.ap = 200;
                g.playerAct(core, core.x - 1, core.y);
                g.playerWait();
            }
            out[order] = [g.enemyInSight(), g.foesOf().length, g.cellDist(a, core)];
        }
        // (A fight, away from its leader, and over)
        put(core, 0, 0);
        put(a, 1, 0);
        g.removePiece(e);
        const f = foe(4, 0, 1);
        g.setOrder(a, 'fight');
        delete a.trailing;
        for (let i = 0; i < 3; i++) g.playerWait();
        out.won = !g.pieces.has(f.id);
        for (let i = 0; i < 4; i++) g.playerWait();
        out.back = g.cellDist(a, core);
        return out;
    });
    expect(r).toMatchObject({follow:[true, 0, 5], fight:[true, 0, 1], defend:[true, 0, 1], won:true, back:1});
});

test('one on the defensive shoots from where nothing can strike it; near enough for one to come at it, it moves off first', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore();
        return [['short_bow', 6], ['spear', 3], ['short_sword', 6]].map(([weapon, x]) => {
            const a = g.addPiece('core', 'player', 1, 0, core.id), e = g.addPiece('core', 'enemy', x, 0, null, 'goblin');
            g.giveNeeds(a);
            a.stats = {...a.stats, str:14, dex:14, agl:14};
            a.inventory.items = [g.makeItem(weapon), g.makeItem('arrow', 10)];
            g.equipAll(a);
            e.inventory.items = [];
            e.ap = 0;
            g.setUnaware([e], null);
            g.setOrder(a, 'defend');
            a.ap = g.apMax(a);
            const n = g.combatLog.length;
            g.fightAlone();
            const did = g.combatLog.slice(n).some(q => ['hit', 'miss', 'soak'].includes(q.kind)), near = g.cellDist(a, e);
            g.removePiece(a);
            if (g.pieces.has(e.id)) g.removePiece(e);
            return [weapon, did, near > 1];
        });
    });
    expect(r).toEqual([['short_bow', true, true], ['spear', false, true], ['short_sword', false, true]]);
});

test('one on the defensive gets out of an enemy\'s reach, near its leader, and doesn\'t strike first; attacked, with nowhere better, it strikes back', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, e = foe(2, 0);
        g.setOrder(a, 'defend');
        out.itself = g.seesToItself(a);
        g.playerWait();
        out.clear = [g.hpOf(e), g.cellDist(a, e) > 2, g.cellDist(a, core) <= 3];
        // (Hemmed in: walls all round but where the enemy is)
        g.removePiece(e);
        const put = (x, y) => {
            g.world.board.delete(g.key(a.x, a.y));
            [a.x, a.y] = [x, y];
            g.world.board.set(g.key(x, y), a.id);
            g.piecesMoved();
        };
        put(2, 2);
        const f = foe(3, 2);
        for (const [x, y] of g.neighbors(2, 2)) if (x !== 3 || y !== 2) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'wall_of_stone'));
        g.playerWait();
        out.waits = [g.hpOf(f), a.x, a.y];
        // (Attacked, though it missed)
        g.hitChance = () => 0;
        g.strike(f, a);
        delete g.hitChance;
        out.hurt = g.hpOf(a);
        g.playerWait();
        out.struck = g.hpOf(f) < 40;
        // (Two turns on, not attacked again, it's done)
        g.playerWait();
        const hp = g.hpOf(f);
        g.playerWait();
        out.done = g.hpOf(f) === hp;
        return out;
    });
    expect(r).toEqual({itself:true, clear:[40, true, true], waits:[40, 2, 2], hurt:20, struck:true, done:true});
});

test('one on the defensive sees to its own wounds, out of reach or with no enemy about: a bandage, or badly hurt in a fight, something that heals; one that only fights doesn\'t', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore(), a = g.addPiece('core', 'player', 1, 0, core.id), out = {},
            hurt = left => {
                a.wounds = [];
                g.setHp(a, 1000);
                g.damage(a, 20 - left, null);
            },
            pack = (...kinds) => {
                a.inventory.items = [];
                for (const [kind, ml] of kinds) {
                    const it = g.makeItem(kind);
                    if (ml) g.addItem(it, g.makeItem(ml, 50), true);
                    g.addItem(a, it, true);
                }
                a.ap = g.apMax(a);
            },
            turn = order => {
                g.setOrder(a, order);
                const n = g.combatLog.length, was = g.hpOf(a);
                g.fightAlone();
                return [g.combatLog.slice(n).map(e => e.kind), g.hpOf(a) > was];
            };
        g.giveNeeds(a);
        g.fixMaxHp(a, 20);
        g.gameMap.rules.untrainedBandaging ||= 25;
        g.gameMap.rules.apPool = '4';
        pack(['bandage']);
        hurt(10);
        out.fights = turn('fight');
        out.bandage = turn('defend');
        out.used = g.countOf(a, 'bandage');
        pack(['bandage']);
        hurt(17);
        out.scratch = turn('defend');
        // (In a fight, out of reach of it)
        const e = g.addPiece('core', 'enemy', 7, 0, null, 'goblin');
        e.inventory.items = [];
        g.noticeEnemies();
        e.unaware = null;
        pack(['vial', 'healing_draught'], ['vial', 'oil']);
        hurt(14);
        out.keeps = [g.foesOf().length, ...turn('defend')];
        pack(['vial', 'healing_draught'], ['vial', 'oil']);
        hurt(6);
        out.drinks = turn('defend')[1];
        out.left = a.inventory.items.map(it => !!g.liquidIn(it));
        g.removePiece(e);
        pack(['vial', 'healing_draught']);
        hurt(6);
        out.saved = turn('defend')[1];
        return out;
    });
    expect(r).toEqual({
        fights:[[], false], bandage:[['treat'], true], used:0, scratch:[[], false],
        keeps:[1, [], false], drinks:true, left:[false, true], saved:false
    });
});

test('a follower\'s needs are of its con as it joins you, at its level: the same once it\'s saved and loaded', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.addFollower(core, -1, 0, {species:'human', backgrounds:['urchin'], level:9}),
            now = (game, q) => ['thirst', 'hunger', 'fatigue'].map(n => [game.needBounds(q, n).upper, game.needLevel(q, n)]), copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return {con:p.stats.con > g.baselineStats('human', g.backgroundIds(p)).con, before:now(g, p), after:now(copy, copy.pieces.get(p.id))};
    });
    expect(r.con).toBe(true);
    expect(r.before).toEqual(r.after);
});

test('told to do something it can\'t, a follower on its way still comes', async ({page}) => {
    await setUp(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.setOrder(a, 'follow');
        const was = a.trailing, did = g.playerCollect(a); // (nothing to collect)
        return [was, did, a.trailing];
    })).toEqual([true, false, true]);
});
