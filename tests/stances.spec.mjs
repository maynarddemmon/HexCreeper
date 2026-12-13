/* global enemy, aiOf */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Fight or flight (Maynard, 12-13: see SquadAI.js, stanceOf): a squad is wary till it has
    struck one of your pieces, been struck or run out of patience, then fights, minding its
    exposure less, and flees once its band's morale breaks. And a piece doesn't keep its
    distance for a strike from further off that's worth much less than one next to its target.
    Your core is at (0, 0), sturdy, with nothing else on the board; every hit hits. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.fixMaxHp(c, 200);
        g.setHp(c, Infinity);
        // (An enemy of profile id at (x, y), its items as they're rolled, and its id, as
        // one spawned has; the enemy AI)
        window.enemy = (id, x, y) => {
            const e = g.addPiece('core', 'enemy', x, y, null, id);
            e.enemyId = id;
            return e;
        };
        window.aiOf = () => g.gameMap.enemyAI;
    });
});

test('a piece with a strike from further off worth much less than one next to its target doesn\'t keep its distance for it: it comes on, and strikes', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            // (A piece of yours in leather, armor 2: a dart does a third of an HP to it, the
            // club 1.7; your core out of the way)
            p = g.addPiece('core', 'player', 8, 0),
            armor = g.makeItem('leather_armor'),
            e = enemy('hobgoblin', 12, 0);
        g.fixMaxHp(p, 50);
        g.setHp(p, Infinity);
        g.gameMap.rules.thrownDamageBonus = '0';
        g.addItem(p, armor, true);
        armor.equipped = true;
        e.inventory.items = [];
        g.addItem(e, g.makeItem('club'), true);
        g.equipAll(e);
        g.addItem(e, g.makeItem('dart'), true);
        g.noteMissiles(e);
        const hp = g.hpOf(p), out = [];
        for (let t = 0; t < 10 && g.hpOf(p) > hp - 1; t++) {
            g.playerWait();
            out.push(g.cellDist(p, e));
        }
        return {at:out.at(-1), lost:hp - g.hpOf(p)};
    });
    // (It used to stay 4 off, keeping its dart for a strike next turn)
    expect(r.at).toBe(1);
    expect(r.lost).toBeGreaterThanOrEqual(1);
});

test('a squad is wary till it\'s struck or strikes: then its band fights, the rest of it too once its leader\'s gone', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ai = aiOf(), out = [],
            // (A pair, as one spawns: the second linked to the first, one band)
            lead = enemy('goblin', 1, 0),
            kid = g.addPiece('core', 'enemy', 2, 0, lead.id, 'goblin'),
            stance = () => ai.stanceOf(lead, g.group(lead));
        lead.band = kid.band = 99;
        out.push(stance());
        // Your core strikes the leader: their turn, they're fighting
        const turn = g.turn;
        g.playerAct(c, lead.x, lead.y);
        if (g.turn === turn) g.playerWait();
        out.push(stance(), !!lead.engaged && !!kid.engaged);
        // The leader gone, the other fights on
        g.damage(lead, 100, c);
        out.push(g.pieces.has(lead.id), ai.stanceOf(kid, g.group(kid)));
        return out;
    });
    expect(r).toEqual(['wary', 'fight', true, false, 'fight']);
});

test('a squad whose band is down to under its morale, and worse off than your pieces, flees: away from yours, striking only when cornered; once it has got away, it rallies', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ai = aiOf(), out = {},
            // (A goblin down to a tenth of its HP, its band just itself; nothing to throw)
            hurt = (x, y) => {
                const e = enemy('goblin', x, y);
                e.inventory.items = [];
                e.might = g.maxHpOf(e);
                g.setHp(e, g.maxHpOf(e) / 10);
                return e;
            };
        let e = hurt(2, 0);
        out.stance = ai.stanceOf(e, [e]);
        const from = g.cellDist(c, e);
        g.playerWait();
        out.fled = [from, g.cellDist(c, e)];

        // With something to throw, it doesn't stop to: it can get away
        g.removePiece(e);
        e = hurt(2, 0);
        g.addItem(e, g.makeItem('dart', 3), true);
        g.playerWait();
        out.thrown = [g.cellDist(c, e), e.inventory.items.find(it => it.kind === 'dart')?.count];
        // Got away, further off than planRange: it rallies, what it has left all it has,
        // and holds its ground there
        g.removePiece(e);
        e = hurt(10, 0);
        g.playerWait();
        out.far = [e.might === g.hpOf(e), ai.stanceOf(e, [e]), e.x, e.y];
        // Your core worse off than it: it fights
        g.removePiece(e);
        e = hurt(2, 0);
        g.setHp(c, 10);
        out.yoursWorse = ai.stanceOf(e, [e]);
        g.setHp(c, Infinity);
        // A creeper never flees (its profile's morale: 0); nor any, with morale 0
        const k = enemy('creeper', 5, 5);
        k.might = 4;
        g.setHp(k, 0.1);
        out.creeper = ai.stanceOf(k, [k]);
        ai.attrs.morale = 0;
        out.none = ai.stanceOf(e, [e]);
        ai.attrs.morale = 20;
        // Cornered next to your core, walls all round: it strikes
        for (const p of [e, k]) g.removePiece(p);
        e = hurt(1, 0);
        for (const [x, y] of g.neighbors(1, 0).filter(([x, y]) => x !== 0 || y !== 0)) {
            g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y));
        }
        const hp = g.hpOf(c);
        g.playerWait();
        out.cornered = [g.cellDist(c, e), hp - g.hpOf(c)];
        return out;
    });
    expect(r.stance).toBe('flight');
    expect(r.fled[1]).toBeGreaterThan(r.fled[0]);
    expect(r.thrown).toEqual([3, 3]);
    expect(r.far).toEqual([true, 'wary', 10, 0]);
    expect([r.yoursWorse, r.creeper, r.none]).toEqual(['wary', 'wary', 'wary']);
    expect(r.cornered[0]).toBe(1);
    expect(r.cornered[1]).toBeGreaterThan(0);
});

test('a fleeing squad your pieces close in on, that can\'t shake them off, turns and fights', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ai = aiOf(), out = [],
            e = enemy('goblin', 2, 0);
        e.inventory.items = [];
        e.might = g.maxHpOf(e);
        g.setHp(e, g.maxHpOf(e) / 10);
        g.playerWait();
        out.push(ai.stanceOf(e, [e]), g.cellDist(c, e));
        // Your core steps after it
        const toward = g.legalMoves(c, 'fixed').filter(m => !m.attack)
            .reduce((a, m) => !a || g.cellDist(m, e) < g.cellDist(a, e) ? m : a, null),
            turn = g.turn;
        g.playerAct(c, toward.x, toward.y, 'fixed');
        if (g.turn === turn) g.playerWait();
        out.push(ai.stanceOf(e, [e]), e.might === g.hpOf(e), g.cellDist(c, e) <= 2);
        return out;
    });
    // (Rallied, what it has left all it has, it comes at your core, and strikes)
    expect(r).toEqual(['flight', 3, 'fight', true, true]);
});

test('struck from further off, a squad doesn\'t hang back: it comes on at once', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        for (const shoot of [false, true]) {
            for (const p of g.piecesOf('enemy')) g.removePiece(p);
            const e = enemy('goblin', 2, 0);
            e.inventory.items = [];
            if (shoot) {
                const dart = g.makeItem('dart');
                g.addItem(c, dart, true);
                const turn = g.turn;
                g.playerAttack(c, e.x, e.y, dart);
                if (g.turn === turn) g.playerWait();
            } else {
                g.playerWait();
            }
            out.push(g.cellDist(c, e));
        }
        return out;
    });
    // (Not struck, it waits 2 off for you to come: see poise)
    expect(r).toEqual([2, 1]);
});
