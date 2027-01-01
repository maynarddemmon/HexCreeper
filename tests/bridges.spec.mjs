/* global put, NW */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, steepPerspective} from './helpers.mjs';

/*  Level bridges (see Bridges.js): a map file's bridges, how they pair, and where a step
    through a face comes out. Pairs here are on the same map, 60 hexes apart. */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// A pair on the same map: a row of n from (0, 0) along dir facing face, and its twin from
// (60, 0) facing the other side (twinFace), as a map file has them.
const PAIR = (dir, face, twinFace, n = 3) => [
    {id:'a', from:[0, 0], dir, length:n, face, to:{bridge:'b'}},
    {id:'b', from:[60, 0], dir, length:n, face:twinFace, to:{bridge:'a'}}
];

test('a map file\'s bridges: each needs an id, a cell, a direction, a length, a face out of a long side and a twin', async ({page}) => {
    const r = await page.evaluate(() => {
        const warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        const ok = {id:'a', from:[0, 0], dir:'e', length:2, face:'ne', to:{bridge:'b'}},
            parsed = hc.bridges.parse([
                ok,
                {...ok, id:'b', to:{map:'deeper', bridge:'a'}},
                {...ok, id:'c', face:'w'},                 // along the row
                {...ok, id:'d', dir:'north'},
                {...ok, id:'e', length:0},
                {...ok, id:'f', from:[0]},
                {...ok, id:'g', to:{}},
                {...ok, id:'a'}                            // taken
            ], 'Map test');
        console.warn = warn;
        return {ids:parsed.map(b => b.id), to:parsed.map(b => b.to), warnings:warnings.length};
    });
    expect(r).toEqual({ids:['a', 'b'], to:[{map:null, bridge:'b'}, {map:'deeper', bridge:'a'}], warnings:6});
});

test('a row runs along its axis whichever end it\'s given from; its face is the side its face is out of', async ({page}) => {
    const r = await page.evaluate(() => {
        const s = b => {
            const out = hc.bridges.shape({id:'x', length:3, to:{}, ...b});
            return out && [out.cells.map(c => [c.x, c.y]), out.d, out.sign];
        };
        return [
            s({from:[0, 0], dir:'e', face:'ne'}), s({from:[2, 0], dir:'w', face:'nw'}),
            s({from:[0, 0], dir:'e', face:'se'}), s({from:[0, 0], dir:'e', face:'e'})
        ];
    });
    const row = [[0, 0], [1, 0], [2, 0]];
    expect(r).toEqual([[row, 1, -1], [row, 1, -1], [row, 1, 1], null]);
});

test('a pair is joined only if it\'s as long, along the same axis, facing the other way, and far enough apart', async ({page}) => {
    const r = await page.evaluate(pair => {
        const warn = console.warn, rules = {bridgeMinSeparation:40};
        console.warn = () => {};
        const joined = list => [...hc.bridges.index(hc.bridges.parse(list, 'T'), 'm', rules).byId.values()]
            .map(b => [b.id, !!b.twin]),
            out = {
                ok:joined(pair),
                same:joined([pair[0], {...pair[1], face:'ne'}]),
                shorter:joined([pair[0], {...pair[1], length:2}]),
                axis:joined([pair[0], {...pair[1], dir:'se', face:'sw'}]),
                near:joined([pair[0], {...pair[1], from:[30, 0]}]),
                missing:joined([pair[0]]),
                // (on another map: kept, not joined yet)
                elsewhere:joined([{...pair[0], to:{map:'deeper', bridge:'b'}}])
            },
            {byId} = hc.bridges.index(hc.bridges.parse(pair, 'T'), 'm', rules);
        console.warn = warn;
        out.moves = [byId.get('a').move, byId.get('b').move];
        return out;
    }, PAIR('e', 'ne', 'se'));
    expect(r.ok).toEqual([['a', true], ['b', true]]);
    for (const k of ['same', 'shorter', 'axis', 'near']) expect(r[k], k).toEqual([['a', false], ['b', false]]);
    expect(r.missing).toEqual([['a', false]]);
    expect(r.elsewhere).toEqual([['a', false]]);
    expect(r.moves[0]).toEqual(r.moves[1].map(n => -n));
});

// For pairs along each axis, each way round: every step through a face, and back.
for (const [dir, face, twinFace] of [['e', 'ne', 'se'], ['e', 'sw', 'nw'], ['se', 'e', 'w'], ['se', 'sw', 'ne'],
    ['ne', 'nw', 'e'], ['ne', 'se', 'w']]) {
    test(`a step through a face comes out in front of the twin, and back the way it came (${dir} row facing ${face})`, async ({page}) => {
        const r = await page.evaluate(pair => {
            const {dirs} = hc.hex,
                bridges = hc.bridges.index(hc.bridges.parse(pair, 'T'), 'm', {bridgeMinSeparation:40}),
                key = (x, y) => hc.cellKey(x, y),
                inRow = (b, x, y) => b.cells.some(c => c.x === x && c.y === y),
                out = {through:{a:0, b:0}, back:0, inFront:0, wall:0, adjacent:0, pairs:0};
            // Every cell next to a row (not in one), every direction into the row
            for (const b of bridges.byId.values()) {
                const near = new Map();
                for (const c of b.cells) {
                    for (const [dx, dy] of dirs) {
                        const x = c.x + dx, y = c.y + dy;
                        if (!bridges.at.has(key(x, y))) near.set(key(x, y), [x, y]);
                    }
                }
                for (const [x, y] of near.values()) {
                    const arrivals = [];
                    dirs.forEach(([dx, dy], i) => {
                        if (!inRow(b, x + dx, y + dy)) return;
                        const to = hc.bridges.cross(bridges, x, y, dx, dy);
                        if (!to) {
                            out.wall++;
                            return;
                        }
                        out.through[b.id]++;
                        arrivals.push([i, to]);
                        // In front of the twin: next to its row, not in it
                        if (!inRow(b.twin, to.x, to.y) && dirs.some(([ex, ey]) => inRow(b.twin, to.x + ex, to.y + ey))) out.inFront++;
                        // And the step back the other way comes back here
                        const back = hc.bridges.cross(bridges, to.x, to.y, -dx, -dy);
                        if (back && back.x === x && back.y === y) out.back++;
                    });
                    // Two ways through from one cell, at neighboring directions, come out at
                    // neighboring cells
                    for (const [i, p] of arrivals) {
                        for (const [j, q] of arrivals) {
                            if (i < j && (j - i === 1 || j - i === 5)) {
                                out.pairs++;
                                if (hc.hexDist(p, q) === 1) out.adjacent++;
                            }
                        }
                    }
                }
            }
            return out;
        }, PAIR(dir, face, twinFace, 4));
        // A face of 4 has 8 edges, one at an end without a partner (wall); the back and the
        // ends are wall too.
        expect(r.through).toEqual({a:7, b:7});
        expect(r.back).toBe(14);
        expect(r.inFront).toBe(14);
        expect(r.adjacent).toBe(r.pairs);
        expect(r.pairs).toBe(6);
        expect(r.wall).toBe(2 * (4 * 4 + 2 - 7));
    });
}

test('a map\'s bridges are the level_bridge solid, which nothing makes anything else, breaks or saves away', async ({page}) => {
    const r = await page.evaluate(pair => {
        const g = hc.app.game;
        g.mapDef = {...g.mapDef, bridges:hc.bridges.parse(pair, 'T')};
        g.reset();
        const m = g.gameMap, tile = () => m.terrain.get(hc.cellKey(1, -10))?.solid ?? null, out = {};
        out.made = [tile(), m.terrain.get(hc.cellKey(61, -10))?.solid, g.isOpen(1, -10)];
        // Generators and breaking can't change them
        m.terrain.set(hc.cellKey(1, -10), g.makeGround(1, -10, 'mud'));
        m.terrain.delete(hc.cellKey(1, -10));
        out.kept = tile();
        const c = g.getPlayerCore();
        out.breakable = g.canBreak(c, m.terrain.get(hc.cellKey(1, -10)));
        // Saved and loaded, still locked
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        g.gameMap.terrain.delete(hc.cellKey(1, -10));
        out.saved = [g.gameMap.terrain.get(hc.cellKey(1, -10))?.solid, !!g.gameMap.bridges.byId.get('a').twin];
        return out;
    }, [
        {id:'a', from:[0, -10], dir:'e', length:3, face:'ne', to:{bridge:'b'}},
        {id:'b', from:[60, -10], dir:'e', length:3, face:'se', to:{bridge:'a'}}
    ]);
    expect(r).toEqual({
        made:['level_bridge', 'level_bridge', false], kept:'level_bridge', breakable:false,
        saved:['level_bridge', true]
    });
});

// ---- Through a bridge ----
// A pair on an empty board: a's row from (0, -3) along e, facing south (se); b's from (60,
// -3), facing north (nw). So in front of a is the row y = -2, and a step into a from
// there comes out at y = -4 in front of b, 61 to the east (and one up).
const bridged = async page => {
    await page.evaluate(() => {
        const g = hc.app.game;
        g.mapDef = {...g.mapDef, bridges:hc.bridges.parse([
            {id:'a', from:[0, -3], dir:'e', length:4, face:'se', to:{bridge:'b'}},
            {id:'b', from:[60, -3], dir:'e', length:4, face:'nw', to:{bridge:'a'}}
        ], 'T')};
        g.reset();
    });
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.stampFixed(g);
        // (Puts piece p at (x, y))
        window.put = (p, x, y) => {
            g.gameMap.board.delete(g.key(p.x, p.y));
            p.x = x;
            p.y = y;
            g.gameMap.board.set(g.key(x, y), p.id);
        };
        window.NW = [0, -1];
    });
};

test('a step into a bridge\'s face comes out in front of its twin, and steps back; links reach across it', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        put(c, 1, -2);
        out.across = g.step(1, -2, ...NW);
        out.moves = g.legalMoves(c).filter(m => m.dy < 0).map(m => [m.x, m.y]).sort();
        out.near = [g.adjacent(c, {x:62, y:-4}), g.cellDist(c, {x:62, y:-5}), g.placeCells(c).some(q => q.x === 62 && q.y === -4)];
        // A piece linked below it, south of it: the core steps through, it follows (fixed)
        g.setGold(100);
        g.playerPlace(1, -1, c);
        const kid = g.pieceAt(1, -1);
        c.ap = kid.ap = 500;
        out.went = g.playerAct(c, 62, -4);
        out.after = [[c.x, c.y], [kid.x, kid.y], kid.parentId === c.id];
        out.again = g.playerAct(c, ...g.step(c.x, c.y, ...NW));
        out.then = [[c.x, c.y], [kid.x, kid.y]];
        // And back the other way
        out.back = g.step(62, -4, 0, 1);
        return out;
    });
    expect(r.across).toEqual([62, -4]);
    expect(r.moves).toEqual([[62, -4], [63, -4]]);
    expect(r.near).toEqual([true, 2, true]);
    expect(r.went).toBe(true);
    expect(r.after).toEqual([[62, -4], [1, -2], true]);
    expect(r.again).toBe(true);
    expect(r.then).toEqual([[62, -5], [62, -4]]);
    expect(r.back).toEqual([1, -2]);
});

test('far from a bridge, what\'s next to a cell is worked out without it, and comes to the same: steps, jumps, how far', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, {dirs} = hc.hex, {nearBridges, bridges} = g.world, wrong = [], out = {near:0, far:0},
            cells = [[1, -2], [60, -3]].flatMap(([x, y]) => hc.hex.disk(x, y, 7)).filter(({x, y}) => !bridges.at.has(g.key(x, y))),
            all = () => cells.map(({x, y}) => JSON.stringify([g.neighbors(x, y), g.jumpsFrom(x, y).map(j => [j.x, j.y, j.over]),
                dirs.map(([dx, dy]) => g.adjacent({x, y}, {x:x + dx, y:y + dy}))])),
            // (The long way through each joined bridge, however far)
            longWay = (a, t) => Math.min(hc.hexDist(a, t), ...[...bridges.byId.values()].map(q => hc.bridges.route(q, a, t)?.dist ?? Infinity));
        for (const {x, y} of cells) out[nearBridges.has(g.key(x, y)) ? 'near' : 'far']++;
        const quick = all();
        g.nearBridge = () => true;
        all().forEach((slow, i) => {if (slow !== quick[i]) wrong.push([cells[i], quick[i], slow]);});
        for (const a of cells) for (const t of cells) {
            const d = longWay(a, t);
            if (g.cellDist(a, t) !== d || g.wayTo(a, t).dist !== d) wrong.push([a, t, d, g.cellDist(a, t), g.wayTo(a, t).dist]);
        }
        return {...out, wrong:wrong.slice(0, 5)};
    });
    expect(r.wrong).toEqual([]);
    expect(r.near).toBeGreaterThan(20);
    expect(r.far).toBeGreaterThan(100);
});

test('through a bridge: flanking, jumps, reach and the enemies\' distance field', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        put(c, 1, -2);
        // Enemies on either side of it, one across the bridge: opposite
        const e1 = g.addPiece('core', 'enemy', 62, -4), e2 = g.addPiece('core', 'enemy', 1, -1);
        out.flank = g.flanking(c);
        g.removePiece(e1);
        g.removePiece(e2);
        // Something on the ground across it is within reach
        g.addItem(g.groundAt(62, -4, true), g.makeItem('dart', 2), true);
        out.reach = g.reachHolders(c).some(h => h.ref === 'near:62,-4');
        // A jump from two rows back lands across it
        put(c, 1, -1);
        out.jump = g.jumpsFrom(1, -1).some(j => j.x === 62 && j.y === -4);
        // The enemies' way to your core: from across the bridge it's 3 steps, not 60
        const field = g.distanceField([c], 30);
        out.field = field.get(g.key(62, -6));
        return out;
    });
    expect(r.flank).toEqual({count:2, per:5, adj:-10});
    expect(r).toMatchObject({reach:true, jump:true, field:4});
});

test('an enemy next to your piece across a bridge strikes it through the bridge', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        put(c, 1, -2);
        g.fixMaxHp(c, 50);
        g.setHp(c, Infinity);
        // (Sturdy enough that striking is worth standing next to your core: see enemies.spec)
        hc.enemies.byId.set('creeper', {...hc.enemies.get('creeper'), hp:3});
        const e = g.addPiece('core', 'enemy', 62, -4);
        g.playerWait();
        return [g.combatLog.filter(l => l.a?.owner === 'enemy').length, [e.x, e.y]];
    });
    expect(r).toEqual([1, [62, -4]]);
});

test('sight and the line of fire go through a bridge; a solid past its face blocks them', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        put(c, 1, -2);
        g._sightKey = null;
        // 3 and 5 out beyond the twin's face; one behind the twin's row, not
        out.seen = [g.inSight(62, -6), g.inSight(62, -8), g.inSight(62, -2)];
        out.way = (({dist, bridge}) => [dist, bridge?.id])(g.wayTo(c, {x:62, y:-8}));
        out.fire = !!g.lineOfFire(c, {x:62, y:-8});
        g.gameMap.terrain.set(hc.cellKey(62, -6), g.makeWall(62, -6, 'stone_wall'));
        g._sightKey = null;
        out.blocked = [g.lineOfFire(c, {x:62, y:-8}), g.inSight(62, -8)];
        return out;
    });
    expect(r).toEqual({seen:[true, true, false], way:[5, 'a'], fire:true, blocked:[null, false]});
});

test('attacks reach through a bridge: a throw at an enemy across it, and an archer across it shooting back', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        g.gameMap.rules.ammoBreak = '0';
        put(c, 1, -2);
        g.fixMaxHp(c, 100);
        g.setHp(c, Infinity);
        g._sightKey = null;
        const darts = g.makeItem('dart', 3);
        g.addItem(c, darts, true);
        const e = g.addPiece('core', 'enemy', 62, -6, null, 'creeper');
        g.fixMaxHp(e, 50);
        g.setHp(e, Infinity);
        out.option = (o => o && [o.kind, o.dist])(g.attackOption(c, e, darts));
        out.target = g.attackTargets(c, darts).some(t => t.x === 62 && t.y === -6);
        c.ap = g.apMax(c);
        out.threw = g.playerAttack(c, 62, -6, darts);
        out.landed = g.groundAt(62, -6)?.inventory.items[0]?.kind ?? null;
        g.removePiece(e);
        // An archer across the bridge, in sight through it, shoots your core
        g.addPiece('core', 'enemy', 62, -8, null, 'goblin_archer');
        const hits = () => g.combatLog.filter(l => l.kind === 'hit' && l.a.owner === 'enemy').length;
        g.playerWait();
        out.shot = hits();
        return out;
    });
    expect(r).toEqual({option:['thrown', 3], target:true, threw:true, landed:'dart', shot:1});
});

test('drawn through a bridge: what\'s seen through it shows behind its face, and the pointer there means the cell over there', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        put(c, 1, -2);
        g._sightKey = null;
        const {via, direct} = g.seenThrough(),
            // (Seen through bridge id: see Sight.seenThrough, by bridge)
            through = id => [...via].find(([b]) => b.id === id)?.[1];
        V.panTo(...hc.hex.center(1, -2), false, 40);
        V.render(performance.now());
        // The bridge's row (1, -3) shows (62, -4), in front of its twin; (1, -5), (62, -6)
        const at = (x, y) => {
            const [sx, sy] = V.cellCenter(x, y), c2 = V.cellAt(sx, sy);
            return [c2.x, c2.y];
        };
        return {
            via:[through('a')?.has(hc.cellKey(62, -6)), through('b')?.size ?? 0], direct:direct.has(hc.cellKey(62, -6)),
            row:at(1, -3), beyond:at(1, -5), here:at(1, -1)
        };
    });
    expect(r).toEqual({via:[true, 0], direct:false, row:[62, -4], beyond:[62, -6], here:[1, -1]});
});

test('in perspective, a bridge\'s row is at the ground, and what\'s over there shows whole through it, where the pointer means it', async ({page}) => {
    await bridged(page);
    await steepPerspective(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        put(c, 1, -2);
        // A wall over there, (62, -7), seen through the bridge where (1, -6) is; and one here
        for (const [x, y] of [[62, -7], [5, 3]]) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'stone_wall'));
        g._sightKey = null;
        // (Zoomed in, so the camera's low and it leans far)
        V.panTo(...hc.hex.center(1, -2), false, 80);
        V.render(performance.now());
        // (What the pointer means at screen point (sx, sy))
        const at = (sx, sy) => {
                const c2 = V.cellAt(sx, sy);
                return [c2.x, c2.y];
            },
            // The middle of the wall over there's top, as high as it's drawn (where it's cut
            // off: see View.cutZ): past (1, -6)'s hex, leaning out from the middle of the view
            [tx, ty] = V.worldToScreen(...hc.hex.center(1, -6), V.cutZ());
        return {heights:[V.cellZ(1, -3), V.cellZ(5, 3) === V.cutZ()], top:at(tx, ty), row:at(...V.cellCenter(1, -3)),
            leans:Math.hypot(tx - V.cellCenter(1, -6)[0], ty - V.cellCenter(1, -6)[1]) > 0.5 * V.cam.size};
    });
    expect(r).toEqual({heights:[0, true], top:[62, -7], row:[62, -4], leans:true});
});

test('your core stepping through a bridge takes the camera with it, and its move comes out of the twin\'s face', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        hc.cfg.ANIM.on = true;
        hc.cfg.ANIM.speed = 1;   // (so the move's still playing)
        put(c, 1, -2);
        c.ap = 500;
        g.selectedId = c.id;
        V.panTo(...hc.hex.center(1, -2), false, 40);
        const cam = V.camTarget();
        return {cam, move:hc.hex.center(61, -1)};
    });
    await page.keyboard.press('q');
    const after = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        const m = g.motions.find(q => q.id === c.id);
        return {at:[c.x, c.y], cam:hc.view.camTarget(), from:m?.from, cross:m?.cross};
    });
    expect(after.at).toEqual([62, -4]);
    expect(after.cam[0] - r.cam[0]).toBeCloseTo(r.move[0]);
    expect(after.cam[1] - r.cam[1]).toBeCloseTo(r.move[1]);
    expect(after.from).toEqual([62, -3]);
    // (Drawn over what's drawn through the bridge, from the cell it left: see drawCrossings)
    expect(after.cross).toEqual([1, -2]);
});

test('a cell behind a bridge\'s face, as your piece sees it, is the cell over there (for its range)', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), seen = (x, y) => {
            const s = g.seenAs(c, x, y);
            return [s.x, s.y, s.way.dist, s.way.bridge?.id ?? null];
        };
        put(c, 1, -2);
        // Behind its face: its row, and on; in front, and off past its end: themselves
        return [seen(1, -3), seen(1, -5), seen(1, 0), seen(-10, -4)];
    });
    expect(r).toEqual([[62, -4, 1, 'a'], [62, -6, 3, 'a'], [1, 0, 2, null], [-10, -4, 13, null]]);
});

test('bars and effect icons by a bridge\'s face aren\'t hidden by what\'s drawn through it', async ({page}) => {
    await bridged(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        put(c, 1, -2);
        g.addEffect(c, 'exhausted', 3);
        // (A weapon in hand, so it has no fist over it: see RenderPieces.drawIcons)
        const dagger = g.makeItem('dagger');
        g.addItem(c, dagger);
        dagger.equipped = true;
        g.addEffect(g.addPiece('core', 'enemy', 63, -5), 'exhausted', 3);
        g._sightKey = null;
        hc.view.panTo(...hc.hex.center(1, -3), false, 70);
        hc.view.render(performance.now());
    });
    // (Once the icon's loaded)
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
        const V = hc.view;
        V.render(performance.now());
        // Each icon above its piece: your core's, and the enemy's, drawn through the bridge
        // at (2, -4)
        const near = (x, y) => V.effectHits.some(h => {
            const [sx, sy] = V.cellCenter(x, y);
            return Math.abs(h.x - sx) < 70 && h.y < sy && sy - h.y < 70;
        });
        return [V.effectHits.length, near(1, -2), near(2, -4)];
    });
    expect(r).toEqual([2, true, true]);
});

test('a piece seen through a bridge: its menu opens where it\'s drawn, and placing by it links to it there', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        put(c, 1, -2);
        g.setGold(100);
        g.playerPlace(1, -1, c);
        const p = g.pieceAt(1, -1);
        put(p, 62, -4);
        g._sightKey = null;
        V.panTo(...hc.hex.center(1, -2), false, 50);
        V.render(performance.now());
        g.selectedId = p.id;
        V.draw();
        // (62, -4) is drawn on the bridge's row at (1, -3); (1, -2) is just where it is
        return {shown:V.shownAt(62, -4), at:V.cellCenter(1, -3), core:[V.shownAt(1, -2), V.cellCenter(1, -2)]};
    });
    expect(r.shown).toEqual(r.at);
    expect(r.core[0]).toEqual(r.core[1]);
    await page.keyboard.press('Enter');
    await page.waitForTimeout(100);
    const box = await page.getByText('Character (H)').boundingBox();
    expect(Math.abs(box.y + box.height / 2 - r.at[1])).toBeLessThan(300);
    expect(Math.abs(box.x - r.at[0])).toBeLessThan(120);
});

test('the map is made where your pieces could see through a bridge before they go through it', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), tg = g.gameMap.tileGenerator,
            made = (x, y) => tg.terrainQuads.has(tg.quads.of(x, y).join(','));
        // (From where your core would be over there; the quadrants visited are only where
        // it is)
        return {made:made(62, -12), from:g.lookouts().map(l => [l.x, l.y]), at:[c.x, c.y],
            visited:tg.visitedQuads.has(tg.quads.of(61, -1).join(','))};
    });
    expect(r).toEqual({made:true, from:[[0, 0], [61, -1]], at:[0, 0], visited:false});
});

test('the link range round a piece by a bridge goes through it, each cell where it is', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const cells = hc.view.regionCells({x:1, y:-1}, 2);
        // (Two steps on, through the face, is (62, -4) over there, not the row's (1, -3); one
        // more, (62, -5), is too far; nor is (1, -4) behind the row in it)
        return [[1, 0], [1, -2], [62, -4], [62, -5], [1, -3], [1, -4]].map(([x, y]) => cells.has(hc.cellKey(x, y)));
    });
    expect(r).toEqual([true, true, true, false, false, false]);
});

test('the way through a bridge is the same both ways', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        // (The faces are staggered half a cell: near their ends, a line could cross one within
        // its row one way and not the other)
        let asym = 0;
        for (let x = -3; x <= 6; x++) for (let y = -2; y <= 1; y++) {
            for (let u = 58; u <= 66; u++) for (let v = -7; v <= -4; v++) {
                if (g.cellDist({x, y}, {x:u, y:v}) !== g.cellDist({x:u, y:v}, {x, y})) asym++;
            }
        }
        return asym;
    });
    expect(r).toBe(0);
});

test('selecting a piece seen through a bridge takes the camera to its side; your core, back', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        put(c, 1, -2);
        g.setGold(100);
        g.playerPlace(1, -1, c);
        const p = g.pieceAt(1, -1);
        put(p, 62, -4);
        g._sightKey = null;
        V.panTo(...hc.hex.center(1, -2), false, 50);
        V.render(performance.now());
        const cam = () => V.camTarget().slice(0, 2),
            before = cam(),
            shownBefore = V.shownAt(62, -4);
        g.selectedId = p.id;
        V.render(performance.now());
        // (Drawn where it was, but where it is: the camera moved by the bridge's offset)
        const there = cam(), shown = V.shownAt(62, -4), at = V.cellCenter(62, -4);
        g.selectedId = c.id;
        V.render(performance.now());
        return {move:hc.hex.center(61, -1), before, there, back:cam(), shownBefore, shown, at};
    });
    expect(r.there[0] - r.before[0]).toBeCloseTo(r.move[0]);
    expect(r.there[1] - r.before[1]).toBeCloseTo(r.move[1]);
    expect(r.shown).toEqual(r.at);
    expect(r.shown[0]).toBeCloseTo(r.shownBefore[0]);
    expect(r.shown[1]).toBeCloseTo(r.shownBefore[1]);
    expect(r.back[0]).toBeCloseTo(r.before[0]);
    expect(r.back[1]).toBeCloseTo(r.before[1]);
});

test('selecting a piece where it is, panned over to it, doesn\'t move the camera', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        put(c, 1, -2);
        g.setGold(100);
        g.playerPlace(1, -1, c);
        const p = g.pieceAt(1, -1);
        put(p, 62, -4);
        g._sightKey = null;
        g.selectedId = p.id;
        V.panTo(...hc.hex.center(62, -4), false, 50);
        V.render(performance.now());
        // Panned to your core, where it is, over there (from your piece), and it's clicked
        V.panTo(...hc.hex.center(1, -2), false, 50);
        V.render(performance.now());
        const before = V.camTarget();
        g.selectedId = c.id;
        V.render(performance.now());
        return [before, V.camTarget()];
    });
    expect(r[1]).toEqual(r[0]);
});
