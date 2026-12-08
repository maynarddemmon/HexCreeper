import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, setComponentAttrs} from './helpers.mjs';

test('walls and holes go out to the vision radius; heals and harms only 1 quadrant out', async ({page}) => {
    await startGame(page);
    // Vision radius 12 and quadrant radius 3: terrain out to ceil(12 / 11) = 2 quadrants from
    // the start, a hexagon of 19; heals and harms (fixtures) in the start quadrant and its 6
    // neighbors (a heal and a harm each: the generator's defaults, which the map's file turns
    // off). No gold, or some heals are gold, and no features (doors are features).
    await setComponentAttrs(page, {tile:{
        quadRadius:3, goldChance:0, featureFrequency:0, doorChance:0, healType:'heal', harmPerQuad:1
    }});
    const r = await page.evaluate(() => {
        hc.app.game.reset();
        const g = hc.app.game, n = 7, tiles = [...g.gameMap.fixtures.values()],
            inReach = tiles.every(t => {
                const [i, j] = hc.app.game.gameMap.tileGenerator.quads.of(t.x, t.y);
                return hc.hex.dist({x:i, y:j}, {x:0, y:0}) <= 1; // quadrants are laid out like cells
            });
        return {terrainQuads:g.gameMap.tileGenerator.terrainQuads.size, tiledQuads:g.gameMap.tileGenerator.tiledQuads.size, heal:tiles.filter(t => t.type === 'heal').length === n,
            harm:tiles.filter(t => t.type === 'harm').length === n, inReach, subtypes:tiles.every(t => t.subtype === g.gameMap.tileGenerator.attrs[t.type + 'Type'])};
    });
    expect(r).toEqual({terrainQuads:19, tiledQuads:7, heal:true, harm:true, inReach:true, subtypes:true});
});

// Each kind is checked with the other turned off, since holes may replace walls.
for (const [kind, max, other, what] of [['solid', 5, 'hole', 'walls'], ['hole', 3, 'solid', 'holes']]) {
    test(`each quadrant gets one connected clump of 0-${max} ${what}, there at once`, async ({page}) => {
        await startGame(page);
        const r = await page.evaluate(([kind, max, other]) => {
            const g = hc.app.game, G = hc.hex, Q = g.gameMap.tileGenerator.quads, sizes = new Set(),
                isKind = t => kind === 'solid' ? g.isWallRecord(t) : g.isHoleRecord(t);
            hc.app.game.gameMap.tileGenerator.attrs[other + 'Max'] = hc.app.game.gameMap.tileGenerator.attrs.surfaceMax = 0;
            let ok = true;
            hc.app.game.gameMap.tileGenerator.attrs.wallChance = 0;
            for (let i = 0; i < 40; i++) {
                g.seed = i; // a different map each time
                g.gameMap.terrain.clear();
                g.gameMap.tileGenerator.borders.clear();
                g.gameMap.tileGenerator.terrainQuads.delete('0,0');
                g.gameMap.tileGenerator.generateTerrain(0, 0);
                const clump = [...g.gameMap.terrain.values()].filter(isKind),
                    keys = new Set(clump.map(t => g.key(t.x, t.y)));
                sizes.add(clump.length);
                if (clump.length > max || g.gameMap.terrain.size !== clump.length || clump.some(t => Q.of(t.x, t.y).join() !== '0,0')) ok = false;
                // Connected: everything is reachable from the first one.
                const seen = new Set(), todo = clump.slice(0, 1);
                for (const t of todo) {
                    const k = g.key(t.x, t.y);
                    if (seen.has(k)) continue;
                    seen.add(k);
                    for (const [dx, dy] of G.dirs) if (keys.has(g.key(t.x + dx, t.y + dy))) todo.push({x:t.x + dx, y:t.y + dy});
                }
                if (seen.size !== clump.length) ok = false;
            }
            return {ok, varies:sizes.size > 1};
        }, [kind, max, other]);
        expect(r).toEqual({ok:true, varies:true});
    });
}

// Sets up making quadrant (0,0) and its six neighbors with only border walls (no random
// clumps, no core), with every border a wall. A wall sits on the side of the quadrant whose
// key comes first in the border's key. Helpers go on window.walls.
const wallsOnly = page => page.evaluate(() => {
    const g = hc.app.game, G = hc.hex, Q = g.gameMap.tileGenerator.quads, T = hc.app.game.gameMap.tileGenerator.attrs,
        quads = [[0, 0], ...Q.neighbors(0, 0)],
        touching = (side, other) => Q.cells(...side.split(',').map(Number))
            .filter(c => G.dirs.some(([dx, dy]) => Q.key(c.x + dx, c.y + dy) === other));
    T.solidMax = T.holeMax = T.surfaceMax = 0;
    T.wallChance = 100;
    T.wallHoleChance = 0;
    for (const p of [...g.pieces.values()]) g.removePiece(p); // walls skip cells pieces are on
    window.walls = {
        // Makes the seven quadrants again, in the given order of quadrant indexes.
        regenerate: (order = [0, 1, 2, 3, 4, 5, 6]) => {
            g.gameMap.terrain.clear();
            g.gameMap.fixtures.clear();
            g.gameMap.tileGenerator.terrainQuads.clear();
            g.gameMap.tileGenerator.borders.clear();
            for (const n of order) g.gameMap.tileGenerator.generateTerrain(...quads[n]);
        },
        // (0,0)'s borders, each with the cells of its wall less the two corners, which
        // other walls share.
        borders: () => Q.neighbors(0, 0).map(([i, j]) => {
            const bk = hc.ProximityTileGenerator.borderKey('0,0', i + ',' + j), [side, other] = bk.split('|');
            return {bk, inner:touching(side, other).filter(c => G.dirs.every(([dx, dy]) => {
                const k = Q.key(c.x + dx, c.y + dy);
                return k === side || k === other;
            }))};
        }),
        solid: c => g.isWallRecord(g.gameMap.terrain.get(g.key(c.x, c.y)))
    };
});

test('a wall closes each border but for a door of 1 or 2 cells', async ({page}) => {
    await startGame(page);
    await wallsOnly(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, {regenerate, borders, solid} = window.walls,
            open = new Set();
        for (let t = 0; t < 20; t++) {
            g.seed = t;
            regenerate();
            for (const {inner} of borders()) open.add(inner.filter(c => !solid(c)).length);
        }
        return [...open].sort();
    });
    expect(r).toEqual([1, 2]);
});

test('the walls come out the same whatever order the quadrants are made in', async ({page}) => {
    await startGame(page);
    await wallsOnly(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, {regenerate} = window.walls,
            tiles = () => JSON.stringify([...g.gameMap.terrain.keys()].sort());
        hc.app.game.gameMap.tileGenerator.attrs.doorMin = 0; // so the "never walled in" rule comes into it too
        regenerate([0, 1, 2, 3, 4, 5, 6]);
        const forwards = tiles();
        regenerate([6, 5, 4, 3, 2, 1, 0]);
        return forwards === tiles() && forwards.length > 2;
    });
    expect(r).toBe(true);
});

test('door widths come from the settings; walls with no door never close a quadrant in', async ({page}) => {
    await startGame(page);
    await wallsOnly(page);
    const r = await page.evaluate(() => {
        const {regenerate, borders, solid} = window.walls, T = hc.app.game.gameMap.tileGenerator.attrs,
            openPerBorder = () => borders().map(({bk, inner}) => [bk, inner.filter(c => !solid(c)).length]);
        T.doorMin = T.doorMax = 3;
        regenerate();
        const three = openPerBorder().map(([, n]) => n);
        T.doorMin = T.doorMax = 0;
        regenerate();
        const none = openPerBorder().sort();
        return {three, first:none[0][1], others:none.slice(1).every(([, n]) => n <= 1)};
    });
    // With six walls and no doors, (0,0)'s first border (by key) gets a door of 1. (Some
    // others may get one too, for the neighbor on their far side.)
    expect(r).toEqual({three:[3, 3, 3, 3, 3, 3], first:1, others:true});
});

test('with a wallFixture, walls are that feature, on open ground: in the way, and blocking sight', async ({page}) => {
    await startGame(page);
    await wallsOnly(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, T = g.gameMap.tileGenerator.attrs;
        T.wallFixture = 'hedge';
        T.doorChance = 0;
        window.walls.regenerate();
        const hedges = [...g.gameMap.fixtures.values()];
        return {terrain:g.gameMap.terrain.size, hedges:hedges.length > 0 && hedges.every(f => f.subtype === 'hedge'),
            inTheWay:hedges.every(f => !g.isOpen(f.x, f.y)), opaque:hedges.every(f => g.seeThrough(f.x, f.y) === 0)};
    });
    expect(r).toEqual({terrain:0, hedges:true, inTheWay:true, opaque:true});
});

test('a share of walls are holes', async ({page}) => {
    await startGame(page);
    await wallsOnly(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        hc.app.game.gameMap.tileGenerator.attrs.wallHoleChance = 100;
        window.walls.regenerate();
        return [...new Set([...g.gameMap.terrain.values()]
            .map(t => g.isHoleRecord(t) ? 'hole' : g.isWallRecord(t) ? 'wall' : 'ground'))];
    });
    expect(r).toEqual(['hole']);
});

test('no walls at a 0% chance', async ({page}) => {
    await startGame(page);
    await wallsOnly(page);
    const r = await page.evaluate(() => {
        hc.app.game.gameMap.tileGenerator.attrs.wallChance = 0;
        window.walls.regenerate();
        return hc.app.game.gameMap.terrain.size;
    });
    expect(r).toBe(0);
});

test('holes are placed after walls and may replace them', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, T = hc.app.game.gameMap.tileGenerator.attrs, free = hc.app.game.gameMap.tileGenerator.quads.cells(0, 0).length - 1; // less the core's
        T.wallChance = 0;
        T.solidMin = T.solidMax = 1000; // every free cell of the quadrant
        T.holeMin = T.holeMax = 3;
        g.gameMap.terrain.clear();
        g.gameMap.fixtures.clear();
        g.gameMap.tileGenerator.borders.clear();
        g.gameMap.tileGenerator.terrainQuads.delete('0,0');
        g.gameMap.tileGenerator.generateTerrain(0, 0);
        const records = [...g.gameMap.terrain.values()];
        return {holes:records.filter(t => g.isHoleRecord(t)).length,
            solids:records.filter(t => g.isWallRecord(t)).length === free - 3};
    });
    expect(r).toEqual({holes:3, solids:true});
});

test.describe('rules', () => {
    test.beforeEach(async ({page}) => {
        await startGame(page);
        await clearBoard(page);
    });
    
    test('a harm hurts whoever moves onto it, then is gone', async ({page}) => {
        const d = await page.evaluate(() => hc.hex.dirs[0]);
        await putFixture(page, d[0], d[1], 'harm');
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), d = hc.hex.dirs[0];
            const hp = g.hpOf(c);
            g.playerAct(c, d[0], d[1]);
            return {lost:hp - g.hpOf(c), gone:!g.gameMap.fixtures.has(g.key(d[0], d[1]))};
        });
        expect(r).toEqual({lost:1, gone:true});
    });
    
    for (const kind of ['wall', 'hole']) test(`nothing can move onto or be placed on a ${kind}`, async ({page}) => {
        const r = await page.evaluate(kind => {
            const g = hc.app.game, c = g.getPlayerCore(), [a, b] = hc.hex.dirs,
                block = (x, y) => g.gameMap.terrain.set(g.key(x, y),
                    kind === 'wall' ? g.makeWall(x, y) : g.makeHole(x, y));
            g.setGold(100);
            block(a[0], a[1]);
            const out = {
                move:g.playerAct(c, a[0], a[1]),
                place:g.placeCells().some(q => q.x === a[0] && q.y === a[1]) || g.playerPlace(a[0], a[1], c)
            };
            
            // A group can't move in Fixed if any member would land on one. (A step of yours
            // that can't then tries Follow.)
            g.gameMap.terrain.clear();
            g.playerPlace(a[0], a[1], c);
            block(a[0] + b[0], a[1] + b[1]);
            out.groupMove = !!g._resolveStep(g.boardView(), c.id, b[0], b[1], 'fixed');
            out.coreStayed = c.x === 0 && c.y === 0;
            return out;
        }, kind);
        expect(r).toEqual({move:false, place:false, groupMove:false, coreStayed:true});
    });
    
    test('harms stay once every neighboring quadrant is visited', async ({page}) => {
        const d = await page.evaluate(() => hc.hex.dirs[0]);
        await putFixture(page, d[0], d[1], 'harm');
        const r = await page.evaluate(() => {
            const g = hc.app.game, d = hc.hex.dirs[0];
            for (const [i, j] of hc.app.game.gameMap.tileGenerator.quads.neighbors(0, 0)) g.gameMap.tileGenerator.visitedQuads.add(i + ',' + j);
            g.piecesMoved();
            return g.isHarm(d[0], d[1]);
        });
        expect(r).toBe(true);
    });
    
    test('healing flows up to a damaged ancestor first, then down; it says how much was used', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), D = hc.hex.dirs;
            g.setGold(1000);
            g.playerPlace(D[0][0], D[0][1], c); g.playerPlace(D[3][0], D[3][1], c);
            const a = g.pieceAt(D[0][0], D[0][1]);
            const kids = g.placeCells().filter(q => hc.hexDist(q, a) === 1 && hc.hexDist(q, c) > 1).slice(0, 2);
            for (const q of kids) g.playerPlace(q.x, q.y, a);
            const leaf = g.pieceAt(kids[0].x, kids[0].y);
            for (const p of g.piecesOf('player')) g.setHp(p, Infinity);
            g.setHp(c, g.maxHpOf(c) - 1); g.setHp(leaf, g.maxHpOf(leaf) - 1);
            const used = [g.applyHeal(a, 1)];
            const oneUp = g.hpOf(c) === g.maxHpOf(c) && g.hpOf(leaf) === g.maxHpOf(leaf) - 1;
            g.setHp(c, g.hpOf(c) - 1);
            used.push(g.applyHeal(a, 2));
            const upAndDown = g.hpOf(c) === g.maxHpOf(c) && g.hpOf(leaf) === g.maxHpOf(leaf);
            const gold = g.goldHeld();
            used.push(g.applyHeal(a, 3));
            return {oneUp, upAndDown, used, gold:g.goldHeld() - gold};
        });
        expect(r).toEqual({oneUp:true, upAndDown:true, used:[1, 2, 0], gold:0});
    });
    
    test('eating two heals in one move: each gives its own, with no combo', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), D = hc.hex.dirs;
            g.setGold(100);
            g.playerPlace(D[0][0], D[0][1], c);
            g.playerWait();
            const a = g.pieceAt(D[0][0], D[0][1]), m = D[2];
            for (const p of [c, a]) {
                g.gameMap.fixtures.set(g.key(p.x + m[0], p.y + m[1]), {...g.makeFixture(p.x + m[0], p.y + m[1], 'heal'), pool:1, revealedAt:0});
                g.setHp(p, g.maxHpOf(p) - 1);
            }
            g.playerAct(c, c.x + m[0], c.y + m[1]);
            return [g.hpOf(c) === g.maxHpOf(c), g.hpOf(a) === g.maxHpOf(a), g.gameMap.fixtures.size];
        });
        expect(r).toEqual([true, true, 0]);
    });
    
    test('a heal gives only what\'s needed and keeps the rest; one nobody needs isn\'t used, and gives no gold', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), [d] = hc.hex.dirs, out = [];
            g.gameMap.fixtures.set(g.key(d[0], d[1]), {...g.makeFixture(d[0], d[1], 'heal'), pool:4, revealedAt:0});
            const heal = g.gameMap.fixtures.get(g.key(d[0], d[1])), gold = g.goldHeld();
            g.setHp(c, g.maxHpOf(c) - 1);
            g.playerAct(c, d[0], d[1]);
            out.push(g.hpOf(c) === g.maxHpOf(c), heal.pool, heal.uses);
            g.playerWait();
            g.playerAct(c, 0, 0);
            g.playerWait();
            g.playerAct(c, d[0], d[1]);
            out.push(heal.pool, heal.uses, g.gameMap.fixtures.has(g.key(d[0], d[1])), g.goldHeld() - gold);
            return out;
        });
        expect(r).toEqual([true, 3, 1, 3, 1, true, 0]);
    });
});
