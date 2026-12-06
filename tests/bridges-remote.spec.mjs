/* global br */
import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  Level bridges to other maps (see Bridges.js, a bridge at a place; and GameMap.js, World):
    each map's generator makes room for its row at a place, the two are joined (each the
    other's twin, in the world), and everything goes through as on one map: steps, links,
    attacks, sight. */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// Map 'a' (caverns, 1500 cells), with a bridge, 4 long, facing se, at its place 'bd' (the
// first cavern past 300 cells), to map 'b''s place 'bu' (its start cavern). No enemies
// spawn. Your core 3 in front of a's bridge's second cell. window.br: {a, b, ab, bb}.
const bridged = async page => page.evaluate(() => {
    const g = hc.app.game, base = g.mapDef,
        none = {type:'caverns', attrs:{cavernSpawnChance:0, tunnelSpawnChance:0}},
        cav = places => ({
            type:'caverns', attrs:{maxSize:1500}, places:hc.CavernsTileGenerator.parsePlaces(places, 'T'),
        });
    g.mapDef = {
        ...base, id:'a', name:'A', tileGenerator:cav({bd:{cavern:'next', when:'size >= 300'}}), spawnGenerator:none,
        bridges:hc.bridges.parse([{id:'down', at:{place:'bd'}, length:4, face:'se', to:{map:'b', place:'bu'}}], 'A'),
    };
    g.mapDefs = {b:{...base, id:'b', name:'B', tileGenerator:cav({bu:{cavern:'start'}}), spawnGenerator:none}};
    g.seed = 3;
    g.reset();
    const a = g.maps.get('a'), b = g.maps.get('b'), ab = a.bridges.byId.get('down'), bb = b?.bridges.byId.get('a:down'),
        c = g.getPlayerCore(), x = ab.cells[1].x, y = ab.cells[1].y + 3;
    a.board.delete(g.key(c.x, c.y));
    c.x = x;
    c.y = y;
    a.board.set(g.key(x, y), c.id);
    c.ap = 900;
    g.piecesMoved();
    window.br = {a, b, ab, bb};
});

test('a bridge at a place: room made for it on its map, its twin made on the other, joined', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, {a, b, ab, bb} = br,
            front = ab.cells.map(cell => [cell.x, cell.y + 1]);
        a.tileGenerator.makeBlock(...a.tileGenerator.blocks.of(...front[0]));
        return {
            maps:[...g.maps.keys()], live:g.liveMaps().map(m => m.id),
            rows:[ab.cells.length, bb?.cells.length, ab.d === bb?.d, ab.sign === -bb?.sign],
            solid:ab.cells.every(cell => a.terrain.get(g.key(cell.x, cell.y))?.solid === 'level_bridge') &&
                bb.cells.every(cell => b.terrain.get(g.key(cell.x, cell.y))?.solid === 'level_bridge'),
            open:front.every(([x, y]) => g.withMap(a, () => g.isOpen(x, y))),
            joined:[ab.twin === bb, bb?.twin === ab, ab.move?.map((v, i) => v + bb.move[i]), ab.mapId, bb?.mapId],
            // (Each where its map is in the world: see GameMap.js, World)
            where:[a, b].map((m, i) => [ab, bb][i].cells.every(cell => g.mapAt(cell.x, cell.y) === m))
        };
    });
    expect(r.maps).toEqual(['a', 'b']);
    expect(r.live).toEqual(['a', 'b']);
    expect(r.rows).toEqual([4, 4, true, true]);
    expect(r.solid).toBe(true);
    expect(r.open).toBe(true);
    expect(r.joined).toEqual([true, true, [0, 0], 'a', 'b']);
    expect(r.where).toEqual([true, true]);
});

test('a step through the face goes to the other map, in front of the twin; the camera moves', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), {ab} = br,
            [mx, my] = ab.move;
        // (Up to the face: north-west twice, then through it, as a step would: into b)
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        const into = [c.x, c.y - 1], step = g.step(c.x, c.y, 0, -1);
        V.panTo(...hc.hex.center(c.x, c.y), false, 40);
        V.render(performance.now());
        const cam = V.camTarget();
        const went = g.playerAct(c, ...step);
        hc.app.gameView.afterTurn();
        const after = V.camTarget(), [ox, oy] = hc.hex.center(mx, my);
        return {went, core:[c.mapId, c.x, c.y], expected:[into[0] + mx, into[1] + my], current:g.gameMap.id,
            cam:[after[0] - cam[0] - ox, after[1] - cam[1] - oy].map(v => Math.round(v * 1000) / 1000)};
    });
    expect(r.went).toBe(true);
    expect(r.core).toEqual(['b', ...r.expected]);
    expect(r.current).toBe('b');
    expect(r.cam).toEqual([0, 0]);
});

test('a link across the face holds, and a group steps through together', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        // A piece linked behind your core (south-east of it), then up to the face and through
        g.playerPlace(c.x, c.y + 1, c);
        const kid = g.pieceAt(c.x, c.y + 1);
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        const through = g.playerAct(c, ...g.step(c.x, c.y, 0, -1)),
            split = [c.mapId, kid.mapId, kid.parentId === c.id, g.cellDist(c, kid)];
        // Your core on (in free, alone), and the kid after it, through
        kid.ap = 500;
        g.playerAct(c, ...g.step(c.x, c.y, 0, -1), 'free');
        g.playerAct(kid, ...g.step(kid.x, kid.y, 0, -1), 'free');
        return {through, split, kid:[kid.mapId, kid.parentId === c.id]};
    });
    expect(r.through).toBe(true);
    expect(r.split[0]).toBe('b');
    expect(r.split[1]).toBe('a');
    expect(r.split[2]).toBe(true);
    expect(r.split[3]).toBeLessThanOrEqual(3);
    expect(r.kid).toEqual(['b', true]);
});

test('the cell past the face taken, the step there is an attack on what\'s there', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        const step = g.step(c.x, c.y, 0, -1),
            e = g.addPiece('core', 'enemy', ...step, null, 'goblin'),
            move = g.findMove(c, ...step);
        return {mapId:e.mapId, attack:!!move?.attack, sees:g.inSight(...step),
            targets:g.attackTargets(c, null).some(t => t.x === step[0] && t.y === step[1])};
    });
    // (In b, seen, and next to your core through the face)
    expect(r).toEqual({mapId:'b', attack:true, sees:true, targets:true});
});

test('what your pieces see through the face is seen on the other map, and made there', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {b, ab} = br;
        g.playerAct(c, c.x, c.y - 1);
        const seen = g.seenThrough().via.get(ab) ?? new Set(),
            cells = [...seen].map(k => hc.keyCell(k)),
            // (Its blocks, as b's cells: see MapCells.js)
            tg = b.tileGenerator;
        return {
            seen:seen.size,
            inB:cells.every(([x, y]) => g.mapAt(x, y) === b),
            front:cells.every(([x, y]) => hc.bridges.acrossOf(ab.twin, x, y) >= 1),
            remembered:cells.every(([x, y]) => g.world.seenCells.has(g.key(x, y))),
            made:cells.map(([x, y]) => b.mapCells.where({x, y})).some(c => tg.madeBlocks.has(tg.blocks.key(c.x, c.y)))
        };
    });
    expect(r.seen).toBeGreaterThan(5);
    expect(r).toMatchObject({inB:true, front:true, remembered:true, made:true});
});

test('a game with bridged maps is saved and loaded with its bridges joined, each piece where it is', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, ...g.step(c.x, c.y, 0, -1));
        const data = JSON.parse(JSON.stringify(g.exportToObj())), copy = new hc.Game();
        copy.importFromObj(data);
        const ab = copy.maps.get('a').bridges.byId.get('down'), bb = copy.maps.get('b').bridges.byId.get('a:down'),
            saved = data.pieces.find(p => p.id === c.id);
        return {cells:ab.cells, was:br.ab.cells, joined:[ab.twin === bb, bb.twin === ab],
            forced:copy.maps.get('a').tileGenerator.forced.size === br.a.tileGenerator.forced.size,
            core:[saved.mapId, copy.mapAt(saved.x, saved.y)?.id, saved.x === c.x && saved.y === c.y]};
    });
    expect(r.cells).toEqual(r.was);
    expect(r.joined).toEqual([true, true]);
    expect(r.forced).toBe(true);
    expect(r.core).toEqual(['b', 'b', true]);
});

test('an enemy on the other map sees your piece through the face, and comes at it there', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {b} = br;
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        // A goblin two steps past the face from your core, in b
        const [sx, sy] = g.step(c.x, c.y, 0, -1),
            e = g.addPiece('core', 'enemy', sx, sy - 1, null, 'goblin'),
            hp = g.hpOf(c),
            // In b's turn, your core's there to see, near
            seen = g.withMap(b, () => [g.piecesOf('player').some(p => p.id === c.id), g.cellDist(c, e)]);
        let turns = 0;
        while (turns < 6 && g.hpOf(c) === hp && !g.over) {
            g.playerWait();
            turns++;
        }
        return {mapId:e.mapId, seen, hurt:g.hpOf(c) < hp || g.over, enemyMap:g.pieces.get(e.id)?.mapId ?? 'gone'};
    });
    expect(r.mapId).toBe('b');
    expect(r.seen[0]).toBe(true);
    expect(r.seen[1]).toBeLessThanOrEqual(3);
    expect(r.hurt).toBe(true);
});

test('through the Caverns\' bridge, the Ice Caverns are drawn: their tiles, not the Caverns\'', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns', m => {
        const g = hc.app.game, V = hc.view;
        hc.app.startMap(m, 5, null);
        const c = g.getPlayerCore(), ab = g.gameMap.bridges.byId.get('ice_bridge'),
            x = ab.cells[2].x, y = ab.cells[2].y + 2;
        g.gameMap.board.delete(g.key(c.x, c.y));
        c.x = x;
        c.y = y;
        g.gameMap.board.set(g.key(x, y), c.id);
        g.piecesMoved();
        V.panTo(...hc.hex.center(x, y), false, 40);
        V.stopPan();
        V.render(performance.now());
        // Each cell's color at its center, on the screen: [r, g, b, a] (a 0 off it); those
        // with no tile, with the map's base floor (the Ice Caverns' blue, the Caverns' brown)
        const hexDist = (a, bx, by) => hc.hexDist(a, {x:bx, y:by}),
            ctx = V.canvas.getContext('2d'),
            color = ([sx, sy]) => [...ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data],
            blue = ([cr, , cb]) => cb > cr,
            bare = (bx, by) => !g.pieceAt(bx, by) && !g.fixtureAt(bx, by) && !g.gameMap.terrain.has(g.key(bx, by)),
            onScreen = q => q[3] === 255,
            {via, direct} = g.seenThrough(),
            through = [...via.get(ab) ?? []].map(k => hc.keyCell(k))
                .filter(([tx, ty]) => bare(tx, ty) && V.portalFrom.has(g.key(tx, ty)))
                .map(([tx, ty]) => color(V.cellCenter(...V.portalFrom.get(g.key(tx, ty))))).filter(onScreen),
            // (And on this side, the Caverns' own: brown)
            here = [...direct].map(k => hc.keyCell(k))
                .filter(([hx, hy]) => bare(hx, hy) && !V.portalCells.has(g.key(hx, hy)) && hexDist(c, hx, hy) > 1)
                .map(([hx, hy]) => color(V.cellCenter(hx, hy))).filter(onScreen);
        done({
            n:through.length, blue:through.filter(blue).length,
            here:here.length, brown:here.filter(q => !blue(q)).length,
        });
    })));
    expect(r.n).toBeGreaterThan(20);
    expect(r.blue).toBe(r.n);
    expect(r.here).toBeGreaterThan(20);
    expect(r.brown).toBe(r.here);
});

test('throws and shots reach across: a solid on the other map a target, what lands on its ground', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, {a, b, ab} = br, c = g.getPlayerCore(), out = {},
            // (Seen through the face: in b, two cells apart, open, within 4)
            across = [...g.seenThrough().via.get(ab)].map(k => hc.keyCell(k))
                .filter(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y) && g.cellDist(c, {x, y}) <= 4),
            [wx, wy] = across.find(([x, y]) => across.some(([ox, oy]) => g.cellDist({x, y}, {x:ox, y:oy}) === 2 &&
                g.cellDist(c, {x:ox, y:oy}) < g.cellDist(c, {x, y}))),
            [ex, ey] = across.find(([x, y]) => g.cellDist({x, y}, {x:wx, y:wy}) >= 2);
        g.gameMap.rules.ammoBreak = '0';
        g.world.terrain.set(g.key(wx, wy), g.makeWall(wx, wy, 'stone_wall'));
        g._sightKey = null;
        const darts = g.makeItem('dart', 5);
        g.addItem(c, darts, true);
        // The wall: a target, where it is
        const wall = g.attackTargets(c, darts).find(t => t.x === wx && t.y === wy);
        out.wall = [wall?.solid, wall && [wall.target.x, wall.target.y]];
        out.at = [wx, wy];
        // At it, a dart lands short of it, on b's ground; at nothing, there
        c.ap = 900;
        g.playerAttack(c, wx, wy, darts);
        const [bx, by] = g.cellBefore(c, wall.target);
        out.short = [g.countOf(g.groundAt(bx, by), 'dart'), g.mapAt(bx, by) === b];
        g.playerAttack(c, ex, ey, darts);
        out.there = [g.countOf(g.groundAt(ex, ey), 'dart'), g.mapAt(ex, ey) === b];
        // (None on a's ground: what's there is its own, its gold, say)
        out.mine = [...a.own(a.ground)].reduce((n, here) => n + g.countOf(here, 'dart'), 0);
        return out;
    });
    expect(r.wall).toEqual([true, [r.at[0], r.at[1]]]);
    expect(r.short).toEqual([1, true]);
    expect(r.there).toEqual([1, true]);
    expect(r.mine).toBe(0);
});

test('what happens across the face is animated: the other map\'s turn, and a step through it', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), out = {};
        hc.cfg.ANIM.on = true;
        hc.cfg.ANIM.speed = 1;
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        // A goblin four steps past the face from your core, in b: in b's turn, its moves
        // play, where it's seen
        const [sx, sy] = g.step(c.x, c.y, 0, -1),
            e = g.addPiece('core', 'enemy', sx, sy - 3, null, 'goblin');
        g.motions = [];
        g.effects = [];
        // (Till it moves)
        const before = [e.x, e.y];
        for (let n = 0; n < 6 && e.x === before[0] && e.y === before[1]; n++) g.playerWait();
        V.render(performance.now());
        const moves = g.motions.filter(m => m.id === e.id);
        out.enemy = [moves.length > 0, moves.some(m => m.to[0] === e.x && m.to[1] === e.y), g.gameMap.id];
        // Your core steps through: its move plays, ending where it is
        g.motions = [];
        c.ap = 900;
        const step = g.step(c.x, c.y, 0, -1);
        if (!g.pieceAt(...step)) g.playerAct(c, ...step);
        hc.app.gameView.afterTurn();
        V.render(performance.now());
        const mine = g.motions.filter(m => m.id === c.id);
        out.core = [c.mapId, g.gameMap.id, mine.length, mine.every(m => m.to[0] === c.x && m.to[1] === c.y)];
        return out;
    });
    expect(r.enemy).toEqual([true, true, 'a']);
    expect(r.core).toEqual(['b', 'b', 1, true]);
});
