import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

const adjacentToPlayer = `(g, e) => g.piecesOf('player').some(q => hc.hexDist(q, e) === 1)`;

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test.describe('waves', () => {
    test('wave size and squad size follow the highest player level, not the turn', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, out = [];
            out.push([g.gameMap.spawnGenerator.waveSize(), g.gameMap.spawnGenerator.squadCap()]);
            g.turn = 300;
            out.push([g.gameMap.spawnGenerator.waveSize(), g.gameMap.spawnGenerator.squadCap()]);
            g.getPlayerCore().level = 2;
            out.push([g.gameMap.spawnGenerator.waveSize(), g.gameMap.spawnGenerator.squadCap()]);
            return out;
        });
        expect(r).toEqual([[1, 2], [1, 2], [3, 3]]);
    });
    
    test('squads spawn as binary link trees, of creepers', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game;
            const sizes = [3, 7].map(n => { const root = g.gameMap.spawnGenerator.spawnSquad(n); return [g.group(root).length, root.rank, g.hpOf(root)]; });
            return sizes;
        });
        expect(r).toEqual([[3, 2, 1], [7, 3, 1]]); // (a creeper has 1 HP, with clearBoard)
    });
});

for (const kind of ['harm', 'wall', 'hole']) {
    test(`enemies path around a line of ${kind}s`, async ({page}) => {
        const r = await page.evaluate(kind => {
            const g = hc.app.game;
            // (A harm is a fixture; walls and holes are terrain.)
            const layer = kind === 'harm' ? g.gameMap.fixtures : g.gameMap.terrain,
                make = x => kind === 'harm' ? g.makeFixture(x, -2, 'harm') :
                    kind === 'wall' ? g.makeWall(x, -2) : g.makeHole(x, -2);
            for (let x = -4; x <= 4; x++) layer.set(g.key(x, -2), {...make(x), revealedAt:g.turn});
            const e = g.addPiece('core', 'enemy', 1, -6);
            let stepped = false, hit = false;
            for (let i = 0; i < 20 && !hit; i++) {
                g.playerWait();
                if (g.pieces.has(e.id) && e.y === -2 && e.x >= -4 && e.x <= 4) stepped = true;
                hit = g.over || g.hpOf(g.getPlayerCore()) < g.maxHpOf(g.getPlayerCore());
            }
            return {stepped, hit};
        }, kind);
        expect(r).toEqual({stepped:false, hit:true});
    });
}

test('a squad facing a wall of your pieces steps in, strikes and steps back out of reach, with the points to, if it minds its exposure', async ({page}) => {
    const r = await page.evaluate(adjSrc => {
        const adj = eval(adjSrc), g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '3';
        // (Minding its exposure, even fighting)
        Object.assign(g.gameMap.enemyAI.attrs, {fight:1, expose:30});
        g.setGold(1000);
        let L = c, R = c;
        for (let k = 1; k <= 3; k++) { g.playerPlace(-k, 0, L); L = g.pieceAt(-k, 0); g.playerPlace(k, 0, R); R = g.pieceAt(k, 0); }
        g.setGold(0);
        for (const p of g.piecesOf('player')) {
            p.fixedHp = 25;     // (a sturdy wall, so the test is about the AI, not survival)
            g.fixMaxHp(p, 25);
            g.setHp(p, Infinity);
        }
        const lead = g.addPiece('core', 'enemy', 0, -4), A = g.addPiece('core', 'enemy', -1, -4, lead.id), B = g.addPiece('core', 'enemy', 1, -4, lead.id);
        g.addPiece('core', 'enemy', -2, -4, A.id); g.addPiece('core', 'enemy', -1, -5, A.id);
        g.addPiece('core', 'enemy', 2, -4, B.id); g.addPiece('core', 'enemy', 1, -5, B.id);
        g.recomputeRanks();
        const total = () => g.piecesOf('player').reduce((a, p) => a + g.hpOf(p), 0);
        let hp = total(), dealt = 0, safeStrikes = 0;
        for (let t = 0; t < 12; t++) {
            g.playerWait();
            const d = hp - total(); hp = total(); dealt += d;
            if (d > 0 && !g.piecesOf('enemy').some(e => adj(g, e))) safeStrikes++;
        }
        return {rank:lead.rank, dealt, safeStrikes};
    }, adjacentToPlayer);
    expect(r.rank).toBe(3);
    expect(r.dealt).toBeGreaterThan(0);
    expect(r.safeStrikes).toBeGreaterThan(0);
});

// A creeper two steps from your core, with the points to step in and strike (but not to
// pull back), and 3 HP, so standing next to you (who hit it for sure) costs it: it steps in
// only if the strike is worth more, at its hit chance (hit 10 per HP it can expect to do).
for (const [chance, strikes] of [[100, true], [5, false]]) {
    test(`a squad strikes by its odds: at ${chance}% a creeper ${strikes ? 'steps in to strike' : 'keeps its distance'}`, async ({page}) => {
        const r = await page.evaluate(chance => {
            const g = hc.app.game, c = g.getPlayerCore();
            g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '2';
            g.hitChance = a => a.owner === 'enemy' ? chance : 100;
            hc.enemies.byId.set('creeper', {...hc.enemies.get('creeper'), hp:3});
            g.addPiece('core', 'enemy', c.x, c.y - 2);
            g.playerWait();
            return g.combatLog.filter(e => e.a?.owner === 'enemy').length;
        }, chance);
        expect(r > 0).toBe(strikes);
    });
}

test('a plan gone stale is made again: once a strike kills a piece, the next one planned on it isn\'t a step into its cell', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(c.x, c.y - 1, c);
        const p = g.pieceAt(c.x, c.y - 1);
        // Two creepers next to that piece (2 HP), but not the core: each hit does 1 or 2
        // as they plan it (so the second strike is worth making), but does 2.
        hc.enemies.byId.set('creeper', {...hc.enemies.get('creeper'), damage:{bludgeoning:[1, 2]}, hp:3});
        const a = g.addPiece('core', 'enemy', c.x, c.y - 2);
        g.addPiece('core', 'enemy', c.x + 1, c.y - 2, a.id);
        g.recomputeRanks();
        g.rollRange = () => 2;
        g.playerWait();
        return {
            gone:!g.pieces.has(p.id),
            strikes:g.combatLog.filter(e => e.a?.owner === 'enemy').length,
            inItsCell:!!g.pieceAt(c.x, c.y - 1)
        };
    });
    expect(r).toEqual({gone:true, strikes:1, inItsCell:false});
});

test('patience: a squad that can only wait commits within a few turns', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.maxHp = '25'; g.recomputeRanks(); g.setHp(c, Infinity);
        const lead = g.addPiece('core', 'enemy', 0, -4);
        g.addPiece('core', 'enemy', -1, -4, lead.id); g.addPiece('core', 'enemy', 1, -4, lead.id);
        g.recomputeRanks();
        for (let t = 1; t <= 8; t++) { g.playerWait(); if (g.hpOf(c) < g.maxHpOf(c)) return t; }
        return null;
    });
    expect(r).not.toBeNull();
    expect(r).toBeLessThanOrEqual(6);
});

// ---- Footing and flanking, where the plan puts them ----
test('a squad won\'t step into a stream to fight; on stone it does', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [];
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '2';
        // (0, -1) is the only cell next to both the creeper and your core.
        for (const floor of ['stone_floor', 'stream']) {
            for (const e of g.piecesOf('enemy')) g.removePiece(e);
            g.gameMap.terrain.set(hc.cellKey(0, -1), g.makeGround(0, -1, floor));
            const e = g.addPiece('core', 'enemy', 0, -2);
            g.playerWait();
            out.push([e.x, e.y]);
        }
        return out;
    });
    expect(r[0]).toEqual([0, -1]);
    expect(r[1]).not.toEqual([0, -1]);
});

test('two squads close in on opposite sides, flanking your piece', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '2';
        g.fixMaxHp(c, 50);     // (it won't die of it)
        g.addPiece('core', 'enemy', -2, 0);
        g.addPiece('core', 'enemy', 2, -1);
        g.playerWait();
        return g.flanking(c);
    });
    expect(r).toEqual({count:2, per:5, adj:-10});
});

test('a planned strike\'s odds go by where the plan has the striker, and the flank then', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 0, -1);
        Object.assign(g.gameMap.rules, {hitChance:'50 + 3 * (accuracy - defense)', hitMin:0, hitMax:100});
        const here = g.hitChance(e, c),
            inStream = (() => {
                g.gameMap.terrain.set(hc.cellKey(5, 5), g.makeGround(5, 5, 'stream'));
                return g.hitChance(e, c, {a:[5, 5], d:[c.x, c.y], flank:0});
            })(),
            flanked = g.hitChance(e, c, {a:[e.x, e.y], d:[c.x, c.y], flank:-10});
        return [inStream - here, flanked - here];
    });
    expect(r).toEqual([-24, 30]);
});

// ---- Barriers (see Game.barrierAt) ----
test('a barrier: a solid, a barricade or a barred door; not a chest, nor a door a step opens', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            put = (x, subtype, state) => {
                const f = g.makeFixture(x, 5, subtype, () => 0, 'feature');
                if (state) f.state = {...f.state, ...state};
                g.gameMap.fixtures.set(g.key(x, 5), f);
            };
        g.gameMap.terrain.set(hc.cellKey(0, 5), g.makeWall(0, 5, 'boulder'));
        put(1, 'barricade');
        put(2, 'wooden_door', {barred:true});
        put(3, 'wooden_door');
        put(4, 'chest');
        return [0, 1, 2, 3, 4].map(x => g.barrierAt(x, 5)?.hp ?? null);
    });
    expect(r).toEqual([12, 10, 15, null, null]);
});

/*  An enemy walled in at (5, 0) (iron, which it can't damage), a barricade the only way out
    at (4, 0), and your core at (0, 0), or further off for a march. */
const walledIn = (page, coreX) => page.evaluate(coreX => {
    const g = hc.app.game, c = g.getPlayerCore();
    g.gameMap.board.delete(g.key(c.x, c.y));
    c.x = coreX;
    g.gameMap.board.set(g.key(c.x, c.y), c.id);
    g.fixMaxHp(c, 100);
    for (const [dx, dy] of hc.hex.dirs) g.gameMap.terrain.set(g.key(5 + dx, dy), g.makeWall(5 + dx, dy, 'wall_of_iron'));
    g.gameMap.terrain.delete(hc.cellKey(4, 0));
    const f = g.makeFixture(4, 0, 'barricade', () => 0, 'feature');
    g.gameMap.fixtures.set(hc.cellKey(4, 0), f);
    const e = g.addPiece('core', 'enemy', 5, 0);
    e.damage = {bludgeoning:[12, 12]};       // (through pine, DR 4: 8 a hit; not through iron, DR 17)
    window.e = e;
    return g.distanceField([c], 30, true, [e]).get(hc.cellKey(5, 0));
}, coreX);

for (const [what, coreX] of [['close by, its plan', 0], ['far off, its march', -14]]) {
    test(`an enemy breaks through a barricade in its way (${what})`, async ({page}) => {
        const d = await walledIn(page, coreX);
        // (Through the barricade, 2 hits dearer)
        expect(d).toBe(4 - coreX + 1 + 2);
        const r = await page.evaluate(() => {
            const g = hc.app.game;
            for (let t = 0; t < 4 && g.gameMap.fixtures.has(hc.cellKey(4, 0)); t++) g.playerWait();
            return [g.gameMap.fixtures.get(hc.cellKey(4, 0))?.subtype ?? null, g.pieces.has(window.e.id)];
        });
        expect(r).toEqual(['broken_barricade', true]);
    });
}

test('with nothing it can damage in the way, there\'s no way through', async ({page}) => {
    await walledIn(page, 0);
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        window.e.damage = {bludgeoning:[3, 3]};
        return g.distanceField([g.getPlayerCore()], 30, true, [window.e]).get(hc.cellKey(5, 0));
    })).toBeUndefined();
});
