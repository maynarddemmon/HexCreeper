/* global put, NW */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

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
                key = (x, y) => x + ',' + y,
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
                    // Two ways through from one cell, at neighbouring directions, come out at
                    // neighbouring cells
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
        const m = g.gameMap, tile = () => m.tiles.get('1,-10')?.subtype ?? null, out = {};
        out.made = [tile(), m.tiles.get('61,-10')?.subtype, g.isOpen(1, -10)];
        // Generators and breaking can't change them
        m.tiles.set('1,-10', g.makeTile(1, -10, 'floor', 'mud'));
        m.tiles.delete('1,-10');
        out.kept = tile();
        const c = g.getPlayerCore();
        out.breakable = g.canBreak(c, m.tiles.get('1,-10'));
        // Saved and loaded, still locked
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        g.gameMap.tiles.delete('1,-10');
        out.saved = [g.gameMap.tiles.get('1,-10')?.subtype, !!g.gameMap.bridges.byId.get('a').twin];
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
        g.gameMap.stampBridges(g);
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
        g.gameMap.tiles.set('62,-6', g.makeTile(62, -6, 'solid', 'stone_wall'));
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

test('the Bridge Test map: a pair north of where you start and 52 hexes east, joined', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('bridge_test', m => {
        const g = hc.app.game;
        g.mapDef = m;
        g.reset();
        done({
            joined:[...g.gameMap.bridges.byId.values()].map(b => [b.id, !!b.twin]),
            row:g.gameMap.tiles.get('0,-4')?.subtype,
            across:g.step(0, -3, 0, -1)
        });
    })));
    expect(r).toEqual({joined:[['near', true], ['far', true]], row:'level_bridge', across:[53, -5]});
});

test('drawn through a bridge: what\'s seen through it shows behind its face, and the pointer there means the cell over there', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        put(c, 1, -2);
        g._sightKey = null;
        const {via, direct} = g.seenThrough();
        V.panTo(...hc.hex.center(1, -2), false, 40);
        V.render(performance.now());
        // The bridge's row (1, -3) shows (62, -4), in front of its twin; (1, -5), (62, -6)
        const at = (x, y) => {
            const [sx, sy] = V.cellCenter(x, y), c2 = V.cellAt(sx, sy);
            return [c2.x, c2.y];
        };
        return {
            via:[via.get('a')?.has('62,-6'), via.get('b')?.size ?? 0], direct:direct.has('62,-6'),
            row:at(1, -3), beyond:at(1, -5), here:at(1, -1)
        };
    });
    expect(r).toEqual({via:[true, 0], direct:false, row:[62, -4], beyond:[62, -6], here:[1, -1]});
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
        return {at:[c.x, c.y], cam:hc.view.camTarget(), from:g.motions.find(m => m.id === c.id)?.from};
    });
    expect(after.at).toEqual([62, -4]);
    expect(after.cam[0] - r.cam[0]).toBeCloseTo(r.move[0]);
    expect(after.cam[1] - r.cam[1]).toBeCloseTo(r.move[1]);
    expect(after.from).toEqual([62, -3]);
});
