/* global br, pinIce */
import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  Level bridges to other maps (see Bridges.js, a bridge at a place; and GameMap.js, World):
    each map's generator makes room for its row at a place, the two are joined (each the
    other's twin, in the world), and everything goes through as on one map: steps, links,
    attacks, sight. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    // The Caverns (caverns_2) with only their bridge to the Upper Ice Caverns, 5 long, facing
    // se, not rolled for the game (see Bridges.resolve), and both maps laid out as they were
    // when the tests of what's drawn through it were written (Maynard, 12-20: the Caverns
    // got bridges on down to the Lower Caverns, the ice ones on down to theirs, and the ice
    // a tenth the size; and an altar, through which the Upper Caverns are loaded with it,
    // their bridges into it too): window.pinIce(m), m the Caverns' map as loaded.
    await page.evaluate(() => {
        window.pinIce = m => {
            const ice = m.linked.ice_caverns_1;
            // (Nor the Upper Caverns' bridges into it, nor its altar: Maynard, 12-20)
            if (m.linked.caverns_1) m.linked.caverns_1.bridges = [];
            delete m.tileGenerator.places.altar;
            m.fixtures = m.fixtures.filter(f => f.fixture !== 'altar');
            m.bridges = m.bridges.filter(b => b.id === 'ice_bridge').map(b => ({...b, length:5, face:'se'}));
            for (const id of ['c3_bridge_a', 'c3_bridge_b']) delete m.tileGenerator.places[id];
            ice.bridges = [];
            for (const id of ['down_a', 'down_b']) delete ice.tileGenerator.places[id];
            ice.tileGenerator.attrs.maxSize = 10000;
            // (And both laid out as they were: Maynard, 12-20, gave them sprawl, and changed
            // their crowding)
            delete m.tileGenerator.attrs.sprawl;
            m.tileGenerator.attrs.crowding = 25;
            Object.assign(ice.tileGenerator.attrs, {sprawl:0, crowding:100});
        };
    });
});

// Map 'a' (caverns, 1500 cells), with a bridge, 4 long, facing se, at its place 'bd' (the
// first cavern past 300 cells), to map 'b''s place 'bu' (its start cavern). No enemies
// spawn. Your core 3 in front of a's bridge's second cell. window.br: {a, b, ab, bb}.
const bridged = async (page, {chain = false} = {}) => page.evaluate(chain => {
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
    // (With chain, b has a bridge on to map c, off its start cavern too)
    if (chain) {
        Object.assign(g.mapDefs.b, {
            tileGenerator:cav({bu:{cavern:'start'}, bc:{cavern:'start'}}),
            bridges:hc.bridges.parse([{id:'on', at:{place:'bc'}, length:3, face:'e', to:{map:'c', place:'cu'}}], 'B')
        });
        g.mapDefs.c = {...base, id:'c', name:'C', tileGenerator:cav({cu:{cavern:'start'}}), spawnGenerator:none};
    }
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
}, chain);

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

test('a bridge at a place may have a range of lengths, and no face: each game rolls them, the same for its twin', async ({page}) => {
    const r = await page.evaluate(() => {
        const B = hc.bridges, warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        const ok = {id:'a', at:{place:'p'}, length:[1, 5], to:{map:'q', place:'p'}},
            parsed = B.parse([
                ok,
                {...ok, id:'b', length:3, face:'sw'},
                {...ok, id:'c', length:[3, 2]},
                {...ok, id:'d', length:[0, 2]},
                {...ok, id:'e', length:[1, 2, 3]},
                {...ok, id:'f', face:'up'}
            ], 'Map test');
        console.warn = warn;
        // Over 300 games: the lengths a comes out, and the ways its row runs (its axis, and
        // which side its face is), b as it is; each game's the same again; and their twins on
        // map q (see Bridges.incoming) as long, along the same axis, facing the other way
        const def = {id:'m', bridges:parsed},
            way = b => {
                const {d, sign} = B.shape({...b, from:[0, 0], dir:b.dir ?? B.dirFor(b.face), to:{}});
                return [d, sign];
            },
            lengths = new Set(),
            ways = new Set(),
            out = {same:true, kept:true, twins:true};
        for (let seed = 1; seed <= 300; seed++) {
            const rolled = B.resolve(def, seed),
                [a, b] = rolled.bridges,
                twins = B.incoming({m:rolled, q:{id:'q'}}, 'q');
            lengths.add(a.length);
            ways.add(way(a).join());
            out.same &&= JSON.stringify(B.resolve(def, seed)) === JSON.stringify(rolled);
            out.kept &&= b === parsed[1];
            out.twins &&= twins.length === 2 && twins.every((t, i) => {
                const [d, sign] = way([a, b][i]), [td, tsign] = way(t);
                return t.length === [a, b][i].length && td === d && tsign === -sign;
            });
        }
        return {ids:parsed.map(b => b.id), a:parsed[0], warnings:warnings.length, lengths:[...lengths].sort(),
            ways:ways.size, ...out};
    });
    expect(r.ids).toEqual(['a', 'b']);
    expect(r.a).toEqual({id:'a', place:'p', length:[1, 5], face:null, to:{map:'q', place:'p'}});
    expect(r.warnings).toBe(4);
    expect(r.lengths).toEqual([1, 2, 3, 4, 5]);
    expect(r.ways).toBe(6);
    expect(r.same).toBe(true);
    expect(r.kept).toBe(true);
    expect(r.twins).toBe(true);
});

test('the Lower Caverns\' bridge is down a tunnel on both maps: rock all round its row but its opening, and the tunnel\'s first rows as wide, rock either side', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_2', m => {
        const g = hc.app.game, B = hc.bridges, key = g.key, out = [];
        for (let seed = 1; seed <= 6; seed++) {
            hc.app.startMap(m, seed, null);
            const ab = g.gameMap.bridges.byId.get('ice_bridge');
            for (const [b, place] of [[ab, 'ice_bridge'], [ab.twin, 'bridge_up']]) {
                const map = g.mapAt(b.cells[0].x, b.cells[0].y), gen = map.tileGenerator, [ox, oy] = map.origin;
                // (Made round it)
                g.withMap(map, () => gen.makeRegion({
                    cells:b.cells.flatMap(c => hc.hex.disk(c.x - ox, c.y - oy, 12).map(q => q.x + ',' + q.y))
                }));
                const [mx, my] = b.move, n = b.cells.length,
                    has = (cells, q) => cells.some(c => c.x === q.x && c.y === q.y),
                    rock = q => map.terrain.get(key(q.x, q.y))?.solid === gen.attrs.rockSolid,
                    open = q => g.withMap(map, () => g.isOpen(q.x, q.y)),
                    across = q => B.acrossOf(b, q.x, q.y),
                    along = q => B.alongOf(b, ...hc.hex.center(q.x, q.y)),
                    // Round its row; its opening, those in front of it with an edge through its
                    // face (see Bridges.cross)
                    round = [...new Map(b.cells.flatMap(c => hc.hex.disk(c.x, c.y, 1)).map(q => [key(q.x, q.y), q]))
                        .values()].filter(q => !has(b.cells, q)),
                    opening = round.filter(q => across(q) === 1 && has(b.twin.cells, {x:q.x + mx, y:q.y + my})),
                    mid = opening.reduce((sum, q) => sum + along(q), 0) / opening.length,
                    // Its tunnel's first rows, straight back from its opening, as wide (see
                    // CavernsTileGenerator.placeBridge), and those either side
                    rows = q => across(q) >= 1 && across(q) <= 2,
                    tunnel = hc.hex.disk(b.cells[0].x, b.cells[0].y, n + 4)
                        .filter(q => rows(q) && Math.abs(along(q) - mid) <= n / 2 + 1e-6),
                    sides = tunnel.flatMap(q => hc.hex.disk(q.x, q.y, 1)).filter(q => rows(q) && !has(tunnel, q)),
                    // How many steps on from its opening its cavern is, through open cells
                    site = gen.placesFound.get(place).site.split(',').map(Number),
                    cavern = new Set([...gen.cavern(...site)].map(k => k.split(',').map(Number))
                        .map(([x, y]) => key(x + ox, y + oy))),
                    reached = new Set(opening.map(q => key(q.x, q.y)));
                let ring = opening, steps = 0;
                while (ring.length && !ring.some(q => cavern.has(key(q.x, q.y))) && steps < 40) {
                    ring = ring.flatMap(q => hc.hex.disk(q.x, q.y, 1)).filter(q => !reached.has(key(q.x, q.y)) &&
                        !has(b.cells, q) && open(q) && reached.add(key(q.x, q.y)));
                    steps++;
                }
                out.push({opening:opening.length === n, rock:round.every(q => has(opening, q) || rock(q)),
                    tunnel:tunnel.length > n && tunnel.every(open), sides:sides.length > 0 && sides.every(rock), steps});
            }
        }
        done(out);
    })));
    expect(r.length).toBe(12);
    for (const side of r) expect(side).toMatchObject({opening:true, rock:true, tunnel:true, sides:true});
    // (Not in its cavern, nor by it: down a tunnel at least its first rows long)
    expect(Math.min(...r.map(side => side.steps))).toBeGreaterThanOrEqual(2);
    expect(Math.max(...r.map(side => side.steps))).toBeLessThan(40);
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

test('stepping through a bridge into a map, the maps bridged to that one are in play, their bridges joined', async ({page}) => {
    await bridged(page, {chain:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {b} = br,
            // (b's bridge on to c, and its twin there)
            on = () => {
                const bc = b.bridges.byId.get('on');
                return [!!bc, g.maps.get('c')?.bridges.byId.get('b:on') === bc?.twin && !!bc?.twin];
            },
            before = {maps:[...g.maps.keys()], on:on()};
        // (Up to the face and through it, into b)
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, ...g.step(c.x, c.y, 0, -1));
        return {before, core:c.mapId, maps:[...g.maps.keys()], live:g.liveMaps().map(m => m.id).sort(), on:on()};
    });
    expect(r.before).toEqual({maps:['a', 'b'], on:[true, false]});
    expect(r.core).toBe('b');
    expect(r.maps).toEqual(['a', 'b', 'c']);
    expect(r.live).toEqual(['a', 'b', 'c']);
    expect(r.on).toEqual([true, true]);
});

test('a game saved in a map whose bridged maps weren\'t in play has them once it\'s loaded', async ({page}) => {
    await bridged(page, {chain:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {b} = br;
        // (Your core put in b as a game could be, before a step through a bridge made c)
        g.gameMap.board.delete(g.key(c.x, c.y));
        [c.x, c.y] = b.origin;
        g.placed(c);
        g.gameMap.board.set(g.key(c.x, c.y), c.id);
        const data = JSON.parse(JSON.stringify(g.exportToObj())), copy = new hc.Game();
        copy.importFromObj(data);
        const bc = copy.maps.get('b').bridges.byId.get('on');
        return {saved:data.maps.map(m => m.def.id), maps:[...copy.maps.keys()],
            joined:!!bc?.twin && copy.maps.get('c').bridges.byId.get('b:on') === bc.twin};
    });
    expect(r.saved).toEqual(['a', 'b']);
    expect(r.maps).toEqual(['a', 'b', 'c']);
    expect(r.joined).toBe(true);
});

test('a loaded game has the maps it was saved with: not those bridged to the ones next to yours, made when you get there', async ({page}) => {
    await bridged(page, {chain:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game, copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        g.makeBridged();
        return [[...g.maps.keys()], [...copy.maps.keys()]];
    });
    expect(r).toEqual([['a', 'b'], ['a', 'b']]);
});

test('a link across the face holds, and one linked below comes through after its leader (Maynard, 12-25)', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        // A piece linked behind your core (east of it, down the tunnel), then up to the face
        // and through
        g.playerPlace(c.x + 1, c.y, c);
        const kid = g.pieceAt(c.x + 1, c.y);
        kid.ap = 1000;
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        const through = g.playerAct(c, ...g.step(c.x, c.y, 0, -1)),
            split = [c.mapId, kid.mapId, kid.parentId === c.id];
        // Your core on, and the kid through
        g.playerAct(kid, ...g.step(kid.x, kid.y, 0, -1));
        g.playerAct(c, ...g.step(c.x, c.y, 0, -1));
        g.playerAct(kid, ...g.step(kid.x, kid.y, 0, -1));
        return {through, split, kid:[kid.mapId, kid.parentId === c.id]};
    });
    expect(r.through).toBe(true);
    expect(r.split[0]).toBe('b');
    expect(r.split[1]).toBe('a');
    expect(r.split[2]).toBe(true);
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

test('a strike through the face lunges toward its target as seen from this side, not where it is over there', async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore();
        g.playerAct(c, c.x, c.y - 1);
        g.playerAct(c, c.x, c.y - 1);
        const step = g.step(c.x, c.y, 0, -1),
            e = g.addPiece('core', 'enemy', ...step, null, 'goblin');
        hc.cfg.ANIM.on = true;
        g.effects.length = 0;
        g.playerAct(c, ...step);
        V.panTo(...hc.hex.center(c.x, c.y), false, 40);
        V.stopPan();
        const f = g.effects.find(fx => fx.bump?.from === c);
        // (Halfway through it)
        if (f) V.render(f.t0 + hc.animMs(hc.cfg.ANIM.BUMP_MS) / 2);
        return {at:f && hc.hexDist(f, c), to:f?.bump.to && hc.hexDist(f.bump.to, c), target:f && [f.x, f.y],
            e:[e.x, e.y]};
    });
    // (Its target over there, far off as the world has it; the lunge toward it next to your core)
    expect(r.target).toEqual(r.e);
    expect(r.at).toBeGreaterThan(100);
    expect(r.to).toBe(1);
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
            // (The cells kept open, a way in to its bridge, and those kept rock round it)
            kept:['forced', 'sealed'].map(set => br.a.tileGenerator[set].size > 0 &&
                copy.maps.get('a').tileGenerator[set].size === br.a.tileGenerator[set].size),
            core:[saved.mapId, copy.mapAt(saved.x, saved.y)?.id, saved.x === c.x && saved.y === c.y]};
    });
    expect(r.cells).toEqual(r.was);
    expect(r.joined).toEqual([true, true]);
    expect(r.kept).toEqual([true, true]);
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

test('from in front, a bridge\'s row is drawn as the way through, all of it, though nothing\'s seen through it; from behind, it isn\'t', {tag:'@webgl'}, async ({page}) => {
    await bridged(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), {a, ab} = br, seenThrough = g.seenThrough,
            // How many of its row's cells are drawn as the cells over there (see
            // Render.drawWindows), your core where it is
            drawn = () => {
                g.piecesMoved();
                V.panTo(...hc.hex.center(c.x, c.y), false, 30);
                V.stopPan();
                V.render(performance.now());
                return ab.cells.filter(q => V.portalCells.has(g.key(q.x, q.y))).length;
            };
        // (Seeing nothing through it, its row known)
        g.seenThrough = function() {
            return {...seenThrough.call(this), from:new Map()};
        };
        for (const q of ab.cells) a.seenCells.add(g.key(q.x, q.y));
        const front = drawn();
        // Behind it (in the rock there)
        a.board.delete(g.key(c.x, c.y));
        c.y -= 6;
        a.board.set(g.key(c.x, c.y), c.id);
        const behind = drawn();
        g.seenThrough = seenThrough;
        return {n:ab.cells.length, across:hc.bridges.acrossOf(ab, c.x, c.y), front, behind};
    });
    expect(r.front).toBe(r.n);
    expect(r.across).toBe(-3);
    expect(r.behind).toBe(0);
});

test('through the Lower Caverns\' bridge, the Ice Caverns are drawn: their tiles, not the Caverns\'', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_2', m => {
        const g = hc.app.game, V = hc.view;
        // (Its bridge 5 long, facing se, not rolled for the game: see Bridges.resolve)
        pinIce(m);
        // (With no lichen, torches or braziers, whose light colors what's round it: see CaveLights.js)
        m.lights = [];
        g.bringTorches = () => {};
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
            // (Nor anything lying there, which is drawn at its center: see Litter.js)
            bare = (bx, by) => !g.pieceAt(bx, by) && !g.fixtureAt(bx, by) && !g.gameMap.terrain.has(g.key(bx, by)) &&
                !g.groundAt(bx, by)?.inventory.items.length,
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

test('through the Lower Caverns\' bridge, what you haven\'t seen of the Ice Caverns shows as never seen, not the Caverns behind its row, however far; what you have, dimmed', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_2', m => {
        const g = hc.app.game, V = hc.view;
        hc.cfg.VISION.fog = true;
        // (Its bridge 5 long, facing se, not rolled for the game: see Bridges.resolve)
        pinIce(m);
        hc.app.startMap(m, 1, null); // (a seed whose ice, behind the row, is open where it's looked at)
        const c = g.getPlayerCore(), ab = g.gameMap.bridges.byId.get('ice_bridge'), [mx, my] = ab.move,
            x = ab.cells[2].x, y = ab.cells[2].y + 2,
            seen = (sx, sy) => g.gameMap.seenCells.has(g.key(sx, sy));
        g.gameMap.board.delete(g.key(c.x, c.y));
        c.x = x;
        c.y = y;
        g.gameMap.board.set(g.key(x, y), c.id);
        g.piecesMoved();
        g.cellsInSight();
        // As if you'd been round behind its row here, and seen a few cells over there, out of
        // sight now: 10 behind its face from the core, 9 to 12 away
        const behind = q => hc.bridges.acrossOf(ab, q.x, q.y) <= 0 && hc.bridges.route(ab, c, {x:q.x + mx, y:q.y + my}),
            far = hc.hex.disk(x, y, 12).filter(q => hc.hexDist(q, c) >= 9 && behind(q) && !seen(q.x + mx, q.y + my))
                .slice(0, 10);
        for (const q of hc.hex.disk(x, y, 30)) {
            if (hc.bridges.acrossOf(ab, q.x, q.y) < 0) g.gameMap.seenCells.add(g.key(q.x, q.y));
        }
        for (const q of far) g.gameMap.seenCells.add(g.key(q.x + mx, q.y + my));
        g._sightKey = null;
        V.panTo(...hc.hex.center(x, y), false, 30);
        V.stopPan();
        V.render(performance.now());
        const ctx = V.canvas.getContext('2d'),
            color = ([sx, sy]) => [...ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data],
            // (Clear of the arrows at its edges)
            onScreen = ([sx, sy]) => sx > 60 && sx < V.W - 60 && sy > 60 && sy < V.H - 60,
            same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2),
            // (Never seen on either side: as the fog is drawn)
            fog = color(V.cellCenter(...hc.hex.disk(x, y, 30).map(q => [q.x, q.y]).find(([qx, qy]) =>
                !seen(qx, qy) && !V.portalCells.has(g.key(qx, qy)) && onScreen(V.cellCenter(qx, qy))))),
            // Behind its face from the core, on the screen, here known, over there never seen
            hidden = hc.hex.disk(x, y, 25).filter(q => behind(q) && seen(q.x, q.y) && !seen(q.x + mx, q.y + my) &&
                !g.pieceAt(q.x, q.y) && onScreen(V.cellCenter(q.x, q.y)));
        const out = {
            hidden:hidden.length,
            // Seen over there before: dimmed, the Ice Caverns' blue (not fog, nor the Caverns' brown)
            far:far.length, blue:far.map(q => color(V.cellCenter(q.x, q.y))).filter(([cr, , cb]) => cb > cr + 8).length
        };
        // Drawn as never seen, where those are at the ground (those with nothing seen over
        // there within 2, which might stand over it, nor a wall on this side by its middle,
        // in front of it)
        const inFront = q => {
            const [sx, sy] = V.worldToScreen(...hc.hex.center(q.x, q.y));
            return [[0, 0], [3, 0], [-3, 0], [0, 3], [0, -3]].some(([ox, oy]) => {
                const d = hc.glBoard.pick(sx + ox, sy + oy);
                return d && !d.over && !V.portalCells.has(g.key(d.x, d.y));
            });
        };
        const clear = hidden.filter(q => hc.hex.disk(q.x + mx, q.y + my, 2).every(n => !seen(n.x, n.y)) && !inFront(q));
        out.clear = clear.length;
        out.clearFogged = clear.filter(q => same(color(V.worldToScreen(...hc.hex.center(q.x, q.y))), fog)).length;
        // (The pointer there means the cell over there)
        out.pointer = clear.every(q => {
            const at = V.cellAt(...V.worldToScreen(...hc.hex.center(q.x, q.y)));
            return at.x === q.x + mx && at.y === q.y + my;
        });
        done(out);
    })));
    expect(r.hidden).toBeGreaterThan(50);
    expect(r.pointer).toBe(true);
    expect(r.far).toBe(10);
    expect(r.blue).toBe(10);
    expect(r.clear).toBeGreaterThan(30);
    expect(r.clearFogged).toBe(r.clear);
});

test('in perspective, through the Lower Caverns\' bridge, a wall on this side next to where the Ice Caverns are drawn covers what\'s behind it over there, as on one map', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_2', m => {
        const g = hc.app.game, V = hc.view;
        hc.cfg.VISION.fog = true;
        // (Its bridge 5 long, facing se, not rolled for the game: see Bridges.resolve)
        pinIce(m);
        hc.app.startMap(m, 5, null);
        const c = g.getPlayerCore(), ab = g.gameMap.bridges.byId.get('ice_bridge'), [mx, my] = ab.move,
            x = ab.cells[2].x, y = ab.cells[2].y + 2;
        g.gameMap.board.delete(g.key(c.x, c.y));
        c.x = x;
        c.y = y;
        g.gameMap.board.set(g.key(x, y), c.id);
        g.piecesMoved();
        // As if you'd been round behind its row here, so its walls are known all along it
        for (const q of hc.hex.disk(x, y, 30)) {
            if (hc.bridges.acrossOf(ab, q.x, q.y) < 0) g.gameMap.seenCells.add(g.key(q.x, q.y));
        }
        g._sightKey = null;
        const seenThrough = g.seenThrough,
            // How far off from the camera a cell's drawn (one over there, where it's drawn here)
            far = q => {
                const here = q.over ? V.portalFrom.get(g.key(q.x, q.y)) ?? [q.x - mx, q.y - my] : [q.x, q.y],
                    [wx, wy] = hc.hex.center(...here);
                return (wx - V.cam.x) ** 2 + (wy - V.cam.y) ** 2;
            },
            out = {kept:0, covered:0};
        for (const [dx, dy, zoom] of [[0, 0, 56], [-4, 3, 80], [6, 2, 40]]) {
            V.panTo(...hc.hex.center(x + dx, y + dy), false, zoom);
            V.stopPan();
            // The cell on top at each point (clear of the arrows at the edges) with nothing seen
            // through it...
            g.seenThrough = function() {
                return {...seenThrough.call(this), from:new Map()};
            };
            V.render(performance.now());
            const alone = [];
            for (let sx = 60; sx < V.W - 60; sx += 8) {
                for (let sy = 60; sy < V.H - 60; sy += 8) alone.push([sx, sy, hc.glBoard.pick(sx, sy)]);
            }
            g.seenThrough = seenThrough;
            V.render(performance.now());
            // ...where that's a wall or a rise on this side (not a cell the other side's drawn
            // in): with it, still on top (counted where the other side's drawn), unless what's
            // on top is nearer
            for (const [sx, sy, h] of alone) {
                if (!h || V.portalCells.has(g.key(h.x, h.y)) || !(V.heightOf(h.x, h.y) > 0)) continue;
                const top = hc.glBoard.pick(sx, sy),
                    ground = hc.hex.cellAtWorld(...V.screenToWorld(sx, sy));
                if (top?.over) {
                    if (far(top) >= far(h)) out.covered++;
                } else if (top?.x === h.x && top.y === h.y && V.portalCells.has(g.key(ground.x, ground.y))) {
                    out.kept++;
                }
            }
        }
        done(out);
    })));
    expect(r.kept).toBeGreaterThan(100);
    expect(r.covered).toBe(0);
});

test('in perspective, through the Lower Caverns\' bridge, only what\'s seen through it is drawn there, and nothing of this side: walls behind or beside a row don\'t lean into it, or out of it', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_2', m => {
        const g = hc.app.game, V = hc.view;
        hc.cfg.VISION.fog = true;
        // (Its bridge 5 long, facing se, not rolled for the game: see Bridges.resolve)
        pinIce(m);
        hc.app.startMap(m, 5, null);
        const c = g.getPlayerCore(), ab = g.gameMap.bridges.byId.get('ice_bridge'), tw = ab.twin,
            x = ab.cells[2].x, y = ab.cells[2].y + 2;
        g.gameMap.board.delete(g.key(c.x, c.y));
        c.x = x;
        c.y = y;
        g.gameMap.board.set(g.key(x, y), c.id);
        g.piecesMoved();
        // As if you'd been round behind its row here, and over there round its twin's
        for (const q of hc.hex.disk(x, y, 30)) {
            if (hc.bridges.acrossOf(ab, q.x, q.y) < 0) g.gameMap.seenCells.add(g.key(q.x, q.y));
        }
        for (const q of hc.hex.disk(tw.cells[2].x, tw.cells[2].y, 14)) g.gameMap.seenCells.add(g.key(q.x, q.y));
        g._sightKey = null;
        const out = {over:0, stray:0, under:0};
        for (const [dx, dy, zoom] of [[6, 1, 45], [3, -4, 70], [4, -6, 90], [-4, 2, 90]]) {
            V.panTo(...hc.hex.center(x + dx, y + dy), false, zoom);
            V.stopPan();
            V.render(performance.now());
            // What's at each point (see RenderGL.pick): through it, a cell seen through it (not
            // a stray); on this side, not one it's drawn in (under it)
            for (let sx = 4; sx < V.W; sx += 8) {
                for (let sy = 4; sy < V.H; sy += 8) {
                    const at = hc.glBoard.pick(sx, sy), k = at && g.key(at.x, at.y);
                    if (at?.over) {
                        out.over++;
                        if (!V.portalFrom.has(k)) out.stray++;
                    } else if (at && V.portalCells.has(k)) {
                        out.under++;
                    }
                }
            }
        }
        done(out);
    })));
    expect(r.over).toBeGreaterThan(100);
    expect(r.stray).toBe(0);
    expect(r.under).toBe(0);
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

test('a bridge at a place may say which way its row runs, with its face: its twin runs the same way, facing the other', async ({page}) => {
    const r = await page.evaluate(() => {
        const B = hc.bridges, warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        const ok = {id:'a', at:{place:'p'}, length:8, face:'se', to:{map:'q', place:'p'}},
            parsed = B.parse([
                {...ok, dir:'e'}, {...ok, id:'b'},
                {...ok, id:'c', dir:'up'}, {...ok, id:'d', dir:'e', face:undefined}, {...ok, id:'e', dir:'se'}
            ], 'Map test'),
            way = b => B.shape({...b, from:[0, 0], dir:b.dir ?? B.dirFor(b.face), to:{}}).d,
            twin = B.incoming({m:{id:'m', bridges:[parsed[0]]}, q:{id:'q'}}, 'q')[0];
        console.warn = warn;
        return {ids:parsed.map(b => b.id), dir:parsed[0].dir, ways:[way(parsed[0]), way(parsed[1]), way(twin)],
            twin:[twin.dir, twin.face], warnings:warnings.length};
    });
    // (An "e" row, its axis 1; with no dir, "se" is out of an "ne" row first, axis 0)
    expect(r).toEqual({ids:['a', 'b'], dir:'e', ways:[1, 0, 1], twin:['e', 'nw'], warnings:3});
});

test('those you lead come after you through a level bridge to another map (Maynard, 12-26: they stopped at it), and through more than one; one told to stay doesn\'t, nor through no bridge', async ({page}) => {
    await bridged(page, {chain:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game, {a, b, ab, bb} = br, c = g.getPlayerCore(), out = {},
            put = (p, x, y) => {
                g.world.board.delete(g.key(p.x, p.y));
                [p.x, p.y] = [x, y];
                g.placed(p);
                g.world.board.set(g.key(x, y), p.id);
                g.piecesMoved();
            },
            // (In front of its face, and further out)
            before = (br, n = 1) => {
                const [dx, dy] = hc.hex.dirs[br.face[0]];
                return [br.cells[1].x + n * dx, br.cells[1].y + n * dy];
            },
            fresh = () => { for (const p of g.allPiecesOf('player')) p.ap = 900; };
        // (All of it seen)
        for (const m of g.maps.values()) for (const {x, y} of hc.hex.disk(...m.origin, 40)) if (m.has(x, y)) g.world.seenCells.add(g.key(x, y));
        const kid = g.addFollower(c, ...before(ab, 3), {species:'human', backgrounds:['soldier']}),
            far = g.addFollower(c, ...before(ab, 5), {species:'human', backgrounds:['soldier']});
        put(c, ...before(ab));
        g.setOrder(far, 'off');
        fresh();
        // Through it, and on
        const [dx, dy] = hc.hex.dirs[(ab.face[0] + 3) % 6];
        out.went = g.playerAct(c, ...g.step(c.x, c.y, dx, dy));
        out.now = [c.mapId, g.gameMap.id];
        for (let i = 0; i < 4; i++) {
            fresh();
            g.getSelected();
            g.playerAct(c, ...g.step(c.x, c.y, ...hc.hex.dirs[bb.face[0]]));
        }
        for (let i = 0; i < 6; i++) {
            fresh();
            g.followLeaders();
        }
        out.came = [c.mapId, kid.mapId, g.cellDist(c, kid), !!kid.trailing, far.mapId];
        // Left in the first, your core in the third: through both
        const m = g.mapFor('c'), cu = m.bridges.byId.get('b:on');
        put(kid, ...before(ab, 3));
        put(c, ...before(cu));
        g.selectedId = c.id;
        g.getSelected();
        for (const {x, y} of [...hc.hex.disk(cu.cells[0].x, cu.cells[0].y, 6)]) if (m.has(x, y)) g.world.seenCells.add(g.key(x, y));
        g.leads(c);
        out.behind = [g.gameMap.id, kid.mapId, g.bridgedTo('a', 'c'), g.isBehind(kid)];
        for (let i = 0; i < 60 && g.isBehind(kid); i++) {
            fresh();
            g.followLeaders();
        }
        out.both = [kid.mapId, g.cellDist(c, kid), g.gameMap.id];
        out.none = g.bridgedTo('a', 'elsewhere');
        // One that fights, its leader and an enemy on the other side: it goes to them
        put(kid, ...before(ab, 3));
        put(c, ...before(bb));
        g.getSelected();
        g.setOrder(kid, 'fight');
        const [ex, ey] = before(bb, 2);
        g.withMap(b, () => g.addPiece('core', 'enemy', ex, ey));
        fresh();
        const was = g.cellDist(kid, c);
        out.fights = [g.enemyInSight(), g.withMap(a, () => g.fightOnce(kid)), was - g.cellDist(kid, c)];
        return out;
    });
    expect(r).toEqual({went:true, now:['b', 'a'], came:['b', 'b', 1, false, 'a'], behind:['c', 'a', true, true], both:['b', 1, 'c'], none:false, fights:[true, true, 1]});
});
