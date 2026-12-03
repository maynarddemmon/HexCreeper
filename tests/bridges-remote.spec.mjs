/* global br */
import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  Level bridges to other maps (see Bridges.js, a bridge at a place; and B in the campaign
    design): each map's generator makes room for its row at a place, the two are joined
    (remote), a step through the face goes to the other map, and what's past it is seen. */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// Map 'a' (caverns, 1500 cells), with a bridge, 4 long, facing se, at its place 'bd' (the
// first cavern past 300 cells), to map 'b''s place 'bu' (its start cavern). No enemies
// spawn. Your core 3 in front of a's bridge's second cell. window.br: {a, b, ab, bb}.
const bridged = async page => page.evaluate(() => {
    const g = hc.app.game, base = g.mapDef,
        none = {type:'caverns', attrs:{cavernSpawnChance:0, tunnelSpawnChance:0}},
        cav = places => ({type:'caverns', attrs:{maxSize:1500}, places:hc.CavernsTileGenerator.parsePlaces(places, 'T')});
    g.mapDef = {...base, id:'a', name:'A', tileGenerator:cav({bd:{cavern:'next', when:'size >= 300'}}), spawnGenerator:none,
        bridges:hc.bridges.parse([{id:'down', at:{place:'bd'}, length:4, face:'se', to:{map:'b', place:'bu'}}], 'A')};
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
            solid:ab.cells.every(cell => a.tiles.get(g.key(cell.x, cell.y))?.subtype === 'level_bridge') &&
                bb.cells.every(cell => b.tiles.get(g.key(cell.x, cell.y))?.subtype === 'level_bridge'),
            open:front.every(([x, y]) => g.withMap(a, () => g.isOpen(x, y))),
            remote:[ab.remote?.mapId, bb?.remote?.mapId, ab.remote?.move.map((v, i) => v + bb.remote.move[i])],
            // (Not joined on its own map: nothing there goes through it)
            twin:[ab.twin, bb.twin]
        };
    });
    expect(r.maps).toEqual(['a', 'b']);
    expect(r.live).toEqual(['a', 'b']);
    expect(r.rows).toEqual([4, 4, true, true]);
    expect(r.solid).toBe(true);
    expect(r.open).toBe(true);
    expect(r.remote).toEqual(['b', 'a', [0, 0]]);
    expect(r.twin).toEqual([null, null]);
});

test('a step through the face goes to the other map, in front of the twin; the camera moves by the offset', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), {ab} = br,
            [mx, my] = ab.remote.move;
        // (Up to the face: north-west twice, then through it)
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        const at = [c.x, c.y], into = [c.x, c.y - 1];
        V.panTo(...hc.hex.center(c.x, c.y), false, 40);
        const cam = V.camTarget();
        const went = g.playerAct(c, ...into);
        hc.app.gameView.afterTurn();
        const after = V.camTarget(), [ox, oy] = hc.hex.center(mx, my);
        return {at, went, core:[c.mapId, c.x, c.y], expected:[into[0] + mx, into[1] + my], current:g.gameMap.id,
            cam:[after[0] - cam[0] - ox, after[1] - cam[1] - oy].map(v => Math.round(v * 1000) / 1000)};
    });
    expect(r.went).toBe(true);
    expect(r.core).toEqual(['b', ...r.expected]);
    expect(r.current).toBe('b');
    expect(r.cam).toEqual([0, 0]);
});

test('the cell past the face taken, it\'s a wall; to enemies it\'s a wall', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {ab, b} = br, [mx, my] = ab.remote.move;
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        const into = [c.x, c.y - 1],
            e = g.withMap(b, () => g.addPiece('core', 'enemy', into[0] + mx, into[1] + my, null, 'goblin'));
        const blocked = [g.playerAct(c, ...into), c.mapId];
        g.withMap(b, () => g.removePiece(e));
        // Any other step into it (an enemy's, Go to's...) is into its row: a wall
        const step = g.step(c.x, c.y, 0, -1);
        return {blocked, wall:[step[0] === into[0] && step[1] === into[1], g.isOpen(...step)]};
    });
    expect(r.blocked).toEqual([false, 'a']);
    expect(r.wall).toEqual([true, false]);
});

test('what your pieces see through the face is seen on the other map, and made there', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {b, bb} = br;
        g.playerAct(c, c.x, c.y - 1);
        g._sightKey = null;
        const seen = g.seenThrough().remote.get('down') ?? new Set(),
            inB = g.withMap(b, () => g.cellsInSight()),
            cells = [...seen].map(k => k.split(',').map(Number));
        return {
            seen:seen.size,
            // (On b, in front of its twin; and in b's sight, as made)
            front:cells.every(([x, y]) => hc.bridges.acrossOf(bb, x, y) >= 1),
            sight:cells.every(([x, y]) => inB.has(g.key(x, y))),
            made:cells.some(([x, y]) => b.tileGenerator.madeBlocks.has(b.tileGenerator.blocks.key(x, y)))
        };
    });
    expect(r.seen).toBeGreaterThan(5);
    expect(r).toMatchObject({front:true, sight:true, made:true});
});

test('a game with bridged maps is saved and loaded with its bridges joined', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const ab = copy.maps.get('a').bridges.byId.get('down'), bb = copy.maps.get('b').bridges.byId.get('a:down');
        return {cells:ab.cells, was:br.ab.cells, joined:[ab.remote?.mapId, bb.remote?.mapId],
            forced:copy.maps.get('a').tileGenerator.forced.size === br.a.tileGenerator.forced.size};
    });
    expect(r.cells).toEqual(r.was);
    expect(r.joined).toEqual(['b', 'a']);
    expect(r.forced).toBe(true);
});
