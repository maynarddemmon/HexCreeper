/* global put */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, T, CLOSE} from './helpers.mjs';

/*  Teleporters (see Teleporters.js): a map file's teleporters, where a step into one lands,
    and what it does to a piece of yours that goes through. */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

test('a map file\'s teleporters: each needs an id, a cell or place, and somewhere to go', async ({page}) => {
    const r = await page.evaluate(() => {
        const warnings = [], warn = console.warn;
        console.warn = (...args) => warnings.push(args.join(' '));
        const parsed = hc.teleporters.parse([
            {id:'a', at:[1, 2], to:{at:[5, 6]}},
            {id:'b', at:[3, 4], to:{teleporter:'a'}, carries:'alone'},
            {id:'c', at:[0], to:{at:[5, 6]}},
            {id:'d', at:[7, 7], to:{}},
            {id:'e', at:[8, 8], to:{at:[1, 1], teleporter:'a'}},   // one or the other
            {id:'f', at:[9, 9], to:{at:[1, 1]}, carries:'herd'},  // alone or tree
            {id:'a', at:[10, 10], to:{at:[1, 1]}},                 // id taken
            {id:'g', at:[1, 2], to:{at:[1, 1]}},                   // cell taken
            {id:'i', at:[11, 11], to:{at:[1, 1]}, on:false},       // only a switchable one starts off
            {id:'j', at:[12, 12], to:{at:[1, 1]}, switchable:'yes'},
            {id:'k', at:[13, 13], to:{at:[1, 1]}, switchable:true, on:false},
            {id:'l', at:{place:'p'}, to:{place:'q'}},
            {id:'m', at:{place:'p'}, to:{at:[1, 1]}},              // place taken
            {id:'n', at:{}, to:{at:[1, 1]}},
            {id:'o', at:[14, 14], to:{place:'q', at:[1, 1]}}       // one or the other
        ], 'Map test');
        console.warn = warn;
        // Indexed: each to a cell (b to a's); on a bridge's cell, left out; at a place, not
        // there (and l going nowhere) till the place is picked
        const onBridge = hc.teleporters.parse([{id:'h', at:[0, 0], to:{at:[1, 1]}}], 'T'),
            index = hc.teleporters.index([...parsed, ...onBridge], 'm', new Map([[hc.cellKey(0, 0), {}]])),
            places = {},
            dests = () => [...index.byId.values()].map(t => [t.id, t.x, t.y,
                hc.teleporters.destOf(t, index, 'm', name => places[name] ?? null)]);
        console.warn = warn;
        const before = dests();
        places.q = {x:20, y:20};
        const placed = hc.teleporters.place(index, index.byId.get('l'), 30, 30);
        return {
            ids:parsed.map(t => t.id), b:parsed[1], l:parsed[3], warnings:warnings.length, before, placed, after:dests()
        };
    });
    expect(r.ids).toEqual(['a', 'b', 'k', 'l']);
    expect(r.b).toEqual({id:'b', at:[3, 4], to:{map:null, teleporter:'a'}, carries:'alone', switchable:false, on:true});
    expect(r.l).toEqual({id:'l', at:{place:'p'}, to:{map:null, place:'q'}, carries:'alone', switchable:false, on:true});
    expect(r.warnings).toBe(11);
    expect(r.before).toEqual([
        ['a', 1, 2, {x:5, y:6}], ['b', 3, 4, {x:1, y:2}], ['k', 13, 13, {x:1, y:1}], ['l', null, null, null]
    ]);
    expect(r.placed).toBe(true);
    expect(r.after[3]).toEqual(['l', 30, 30, {x:20, y:20}]);
});

test('where a step into a teleporter lands: its destination, else round it ring by ring', async ({page}) => {
    const r = await page.evaluate(() => {
        const {landing} = hc.teleporters,
            // (Free: all but the cells given)
            but = (...keys) => (x, y) => !keys.includes(x + ',' + y),
            d = {x:10, y:10};
        return {
            free:landing(d, 1, 0, but()),
            // East into it: east of it, then south-east (clockwise), north-east, south-west,
            // north-west, west; then the next ring
            ring:['', '11,10', '10,11', '11,9', '9,11', '10,9'].map((_, i, a) => {
                const blocked = ['10,10', ...a.slice(1, i + 1)];
                return landing(d, 1, 0, but(...blocked)).join(',');
            }),
            // All the first ring blocked: the second, east first
            second:landing(d, 1, 0, but('10,10', '11,10', '10,11', '11,9', '9,11', '10,9', '9,10')),
            // Going north-west: north-west of it first
            nw:landing(d, 0, -1, but('10,10')),
            // Nothing free within three rings: nowhere
            none:landing(d, 1, 0, () => false)
        };
    });
    expect(r.free).toEqual([10, 10]);
    expect(r.ring).toEqual(['11,10', '10,11', '11,9', '9,11', '10,9', '9,10']);
    expect(r.second).toEqual([12, 10]);
    expect(r.nw).toEqual([10, 9]);
    expect(r.none).toBeNull();
});

// A board with teleporters: 'a' at (2, 0) to 'b' at (-30, 20), and back; 'c' at (-2, 0) to the
// cell (0, 15); 'd' at (0, -3), to the same cell, switchable, off. Your core at (0, 0). The
// map's made round where they go, and cleared there.
const teleporting = async page => {
    await page.evaluate(() => {
        const g = hc.app.game;
        g.mapDef = {...g.mapDef, teleporters:hc.teleporters.parse([
            {id:'a', at:[2, 0], to:{teleporter:'b'}},
            {id:'b', at:[-30, 20], to:{teleporter:'a'}},
            {id:'c', at:[-2, 0], to:{at:[0, 15]}},
            {id:'d', at:[0, -3], to:{at:[0, 15]}, switchable:true, on:false}
        ], 'T')};
        g.reset();
    });
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.stampFixed(g);
        window.put = (p, x, y) => {
            g.gameMap.board.delete(g.key(p.x, p.y));
            p.x = x;
            p.y = y;
            g.gameMap.board.set(g.key(x, y), p.id);
        };
        for (const [x, y] of [[-30, 20], [2, 0], [0, 15]]) {
            g.arrival = {x, y, piece:g.getPlayerCore()};
            g.gameMap.tileGenerator.piecesMoved();
            g.arrival = null;
            for (const q of hc.hex.disk(x, y, 4)) {
                g.gameMap.terrain.delete(g.key(q.x, q.y));
                g.gameMap.fixtures.delete(g.key(q.x, q.y));
            }
        }
    });
};

test('a step into a teleporter lands beyond the other, the way it went; or on a cell it goes to', async ({page}) => {
    await teleporting(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        put(c, 1, 0);
        c.ap = 500;
        const ap = c.ap;
        out.east = [g.playerAct(c, 2, 0), c.x, c.y, ap - c.ap === g.actionCost(c), g.takeTeleported()];
        // Back, west into b: out west of a
        out.back = [g.playerAct(c, -30, 20), c.x, c.y];
        // Into c, going west: onto (0, 15) itself
        put(c, -1, 0);
        out.cell = [g.playerAct(c, -2, 0), c.x, c.y];
        // Nothing stands on a teleporter, or makes a solid, hole or fixture there
        const m = g.gameMap;
        m.terrain.set(hc.cellKey(2, 0), g.makeWall(2, 0, 'granite'));
        m.terrain.set(hc.cellKey(-2, 0), g.makeHole(-2, 0, 'pit'));
        m.fixtures.set(hc.cellKey(2, 0), {x:2, y:0, type:'feature', subtype:'chest'});
        out.kept = [m.terrain.has(hc.cellKey(2, 0)), m.terrain.has(hc.cellKey(-2, 0)), m.fixtures.has(hc.cellKey(2,
            0)), g.isOpen(2, 0), g.isOpen(3, 0)];
        return out;
    });
    expect(r.east).toEqual([true, -29, 20, true, {id:1, from:[1, 0], to:[-29, 20], mapId:'endless'}]);
    expect(r.back).toEqual([true, 1, 0]);
    expect(r.cell).toEqual([true, 0, 15]);
    expect(r.kept).toEqual([false, false, false, false, true]);
});

test('a piece goes alone, its links staying (Maynard, 12-25); somewhere taken, it lands beside; nowhere, it can\'t', async ({page}) => {
    await teleporting(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        put(c, 1, 0);
        g.setGold(1000);
        g.playerPlace(1, 1, c);
        const kid = g.pieceAt(1, 1);
        g.playerPlace(0, 1, kid);
        const grandkid = g.pieceAt(0, 1);
        kid.ap = c.ap = 500;
        // The kid goes, from (1, 1) north-east into a
        out.kid = [
            g.playerAct(kid, 2, 0), kid.x, kid.y, kid.parentId === c.id, grandkid.parentId === kid.id, [c.x, c.y], [grandkid.x, grandkid.y]
        ];
        // The core into c, going west, but (0, 15) is taken (a solid): it lands beside it, west
        g.gameMap.terrain.set(hc.cellKey(0, 15), g.makeWall(0, 15, 'granite'));
        put(c, -1, 0);
        out.beside = [g.playerAct(c, -2, 0), c.x, c.y];
        // Everything round (0, 15) three rings out taken: it can't go, and it's had nothing
        put(c, -1, 0);
        for (const q of hc.hex.disk(0, 15, 3)) {
            g.gameMap.terrain.set(g.key(q.x, q.y), g.makeWall(q.x, q.y, 'granite'));
        }
        const ap = c.ap;
        out.none = [g.playerAct(c, -2, 0), c.x, c.y, c.ap === ap];
        return out;
    });
    expect(r.kid).toEqual([true, -29, 19, true, true, [1, 0], [0, 1]]);
    expect(r.beside).toEqual([true, -1, 15]);
    expect(r.none).toEqual([false, -1, 0, true]);
});

test('only your pieces use teleporters: to enemies, to Go to, and to throws, they\'re walls', async ({page}) => {
    await teleporting(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        put(c, 1, 0);
        const e = g.addPiece('core', 'enemy', 3, 0, null, 'goblin');
        return {
            enemy:g.teleportStep(e, 2, 0),
            open:g.isOpen(2, 0),
            moves:g.legalMoves(c).some(m => m.x === 2 && m.y === 0),
            throws:g.attackTargets(c, null).some(m => m.x === 2 && m.y === 0)
        };
    });
    expect(r.enemy).toBeNull();
    expect(r.open).toBe(false);
    expect(r.moves).toBe(false);
    expect(r.throws).toBe(false);
});

test('going through a teleporter, the camera cuts to where it lands', async ({page}) => {
    await teleporting(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        put(c, 1, 0);
        c.ap = 500;
        V.panTo(...hc.hex.center(1, 0), false, 50);
        g.selectedId = c.id;
        V.render(performance.now());
    });
    // (East)
    await page.keyboard.press('d');
    await page.waitForTimeout(100);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view;
        return {cam:V.camTarget().slice(0, 2), at:hc.hex.center(c.x, c.y), where:[c.x, c.y]};
    });
    expect(r.where).toEqual([-29, 20]);
    expect(r.cam[0]).toBeCloseTo(r.at[0]);
    expect(r.cam[1]).toBeCloseTo(r.at[1]);
});

test('a switchable teleporter: Use turns it on and off, for an action; off, it\'s a wall; saved', async ({page}) => {
    await teleporting(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), d = g.teleporterAt(0, -3), out = {};
        put(c, 0, -2);
        c.ap = 500;
        // Off: a step into it does nothing; Use can turn it on (not 'a', which can't be)
        out.off = [g.playerAct(c, 0, -3), c.x, c.y, g.useActions(c, 0, -3)];
        put(c, 1, 0);
        out.always = g.useActions(c, 2, 0);
        put(c, 0, -2);
        let ap = c.ap;
        out.on = [g.playerUse(c, 0, -3, 'teleporter-on'), d.on, ap - c.ap === g.actionCost(c), g.useActions(c, 0, -3)];
        // Saved on, and loaded so
        const saved = g.exportToObj();
        out.saved = saved.maps[0].teleportersOn;
        g.importFromObj(JSON.parse(JSON.stringify(saved)));
        out.loaded = g.teleporterAt(0, -3).on;
        // On, it goes
        const c2 = g.getPlayerCore();
        c2.ap = 500;
        out.went = [g.playerAct(c2, 0, -3), c2.x, c2.y];
        // And off again
        put(c2, 0, -2);
        out.offAgain = [g.playerUse(c2, 0, -3, 'teleporter-off'), g.teleporterAt(0, -3).on];
        return out;
    });
    expect(r.off).toEqual([false, 0, -2, ['teleporter-on']]);
    expect(r.always).toEqual([]);
    expect(r.on).toEqual([true, true, true, ['teleporter-off']]);
    expect(r.saved).toEqual({d:true});
    expect(r.loaded).toBe(true);
    expect(r.went).toEqual([true, 0, 15]);
    expect(r.offAgain).toEqual([true, false]);
});

test('the Lower Caverns map\'s way down: at a place deep in the caverns, off, to the ice caverns; a goal', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_2', m => {
        const g = hc.app.game;
        g.mapDef = m;
        g.reset();
        const tg = g.gameMap.tileGenerator, t = g.gameMap.teleporters.byId.get('way_down'),
            k = g.key(t.x, t.y);
        done({
            places:Object.keys(tg.places), at:tg.placeOf('downstairs'), t:[t.x, t.y, t.on], to:t.to,
            linked:Object.keys(m.linked).sort(),
            // (On open ground, nothing else there (it's off: in the way); picked once the network
            // had 1500 open cells)
            open:g.isOpen(t.x, t.y) === false && (!g.gameMap.terrain.has(k) || g.isGroundRecord(g.gameMap.terrain.get(k))) &&
                !g.gameMap.fixtures.has(k),
            far:hc.hexDist(t, {x:0, y:0}) > 10,
            goal:g.getMapObjectives().map(o => [o.name, o.expression, o.ends, o.xp]),
            // (Saved and loaded: there still)
            loaded:(() => {
                g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
                const u = g.gameMap.teleporters.byId.get('way_down');
                return [u.x, u.y, g.teleporterAt(u.x, u.y) === u];
            })()
        });
    })));
    expect(r.places).toEqual(['downstairs', 'bridge_up_a', 'bridge_up_b', 'ice_bridge', 'c3_bridge_a', 'c3_bridge_b', 'altar',
        'basin']);
    expect(r.t).toEqual([r.at.x, r.at.y, false]);
    expect(r.to).toEqual({map:'ice_caverns_1', place:'entry'});
    // (The maps it may go to, loaded with it, and theirs: the Lower Caverns, the ice caverns,
    // all three, and back; and through its altar the undercroft, and through that the
    // Upper Caverns: Maynard, 12-20)
    expect(r.linked).toEqual(['basalt_caverns_1', 'basalt_caverns_2', 'basalt_caverns_3', 'caverns_1', 'caverns_2', 'caverns_3',
        'crystal_caverns_1', 'crystal_caverns_2', 'crystal_caverns_3', 'eolian_caves_1', 'eolian_caves_2', 'eolian_caves_3', 'fire_caverns_1', 'fire_caverns_2', 'fire_caverns_3', 'ice_caverns_1', 'ice_caverns_2', 'ice_caverns_3', 'obsidian_passages_1', 'obsidian_passages_2', 'obsidian_passages_3',
        'undercroft', 'wind_caverns_1', 'wind_caverns_2', 'wind_caverns_3']);
    expect(r.open).toBe(true);
    expect(r.far).toBe(true);
    expect(r.goal[0]).toEqual(['The Way Down', 'teleportersOn >= 1', false, 25]); // (then its altar's: see temples.spec.mjs)
    expect(r.loaded).toEqual([r.at.x, r.at.y, true]);
});

test('down from the lower caverns to the ice caverns and back, by their teleporters', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_2', m => {
        const g = hc.app.game;
        hc.app.startMap(m, 5, null);
        const c = g.getPlayerCore(), down = g.gameMap.teleporters.byId.get('way_down'),
            put = (x, y) => {
                g.gameMap.board.delete(g.key(c.x, c.y));
                c.x = x;
                c.y = y;
                g.gameMap.board.set(g.key(x, y), c.id);
            },
            // (Next to it, open, and the way into it from there)
            beside = t => g.neighbors(t.x, t.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y)),
            out = {defs:Object.keys(g.mapDefs).sort()};
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        put(...beside(down));
        c.ap = 900;
        out.off = g.playerAct(c, down.x, down.y);
        g.playerUse(c, down.x, down.y, 'teleporter-on');
        out.goal = g.gameMap.objectives[0].value;
        out.down = g.playerAct(c, down.x, down.y);
        const ice = g.maps.get('ice_caverns_1'), up = ice?.teleporters.byId.get('way_up');
        out.ice = [g.gameMap.id, c.mapId, !!up && up.x !== null,
            !!up && hc.hexDist(c, up) === 1, ice?.placeOf('entry')?.x === up?.x];
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        c.ap = 900;
        const [bx, by] = beside(up);
        put(bx, by);
        out.up = g.playerAct(c, up.x, up.y);
        out.back = [g.gameMap.id, c.mapId, hc.hexDist(c, down) === 1, [...g.maps.keys()].sort()];
        done(out);
    })));
    expect(r.defs).toEqual(['basalt_caverns_1', 'basalt_caverns_2', 'basalt_caverns_3', 'caverns_1', 'caverns_2', 'caverns_3',
        'crystal_caverns_1', 'crystal_caverns_2', 'crystal_caverns_3', 'eolian_caves_1', 'eolian_caves_2', 'eolian_caves_3', 'fire_caverns_1', 'fire_caverns_2', 'fire_caverns_3', 'ice_caverns_1', 'ice_caverns_2', 'ice_caverns_3', 'obsidian_passages_1', 'obsidian_passages_2', 'obsidian_passages_3',
        'undercroft', 'wind_caverns_1', 'wind_caverns_2', 'wind_caverns_3']);
    expect(r.off).toBe(false);
    expect(r.goal).toBe(true);
    expect(r.down).toBe(true);
    expect(r.ice).toEqual(['ice_caverns_1', 'ice_caverns_1', true, true, true]);
    expect(r.up).toBe(true);
    // (In play: the maps bridged to those you've been in, and to those, see Game.makeBridged)
    expect(r.back).toEqual(['caverns_2', 'caverns_2', true,
        ['basalt_caverns_1', 'caverns_1', 'caverns_2', 'caverns_3', 'ice_caverns_1', 'ice_caverns_2', 'ice_caverns_3']]);
});

test('in the ice caverns, the info panel shows their name, and Settings the game\'s seed; the lower caverns\' goal only with the preference', async ({page}) => {
    await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_2', m => {
        const g = hc.app.game;
        hc.app.startMap(m, 5, null);
        const c = g.getPlayerCore(), down = g.gameMap.teleporters.byId.get('way_down'),
            [x, y] = g.neighbors(down.x, down.y).find(([nx, ny]) => g.isOpen(nx, ny) && !g.pieceAt(nx, ny));
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        g.gameMap.board.delete(g.key(c.x, c.y));
        c.x = x;
        c.y = y;
        g.gameMap.board.set(g.key(x, y), c.id);
        c.ap = 900;
        g.playerUse(c, down.x, down.y, 'teleporter-on');
        g.playerAct(c, down.x, down.y);
        hc.view.draw();
        done();
    })));
    const r = await page.evaluate(() => [hc.app.game.gameMap.id, hc.app.game.seed,
        hc.app.game.combatLog.map(e => e.kind).includes('enter-map')]);
    expect(r[0]).toBe('ice_caverns_1');
    expect(r[2]).toBe(true);
    await expect(page.getByText('Upper Ice Caverns', {exact:true}).filter({visible:true})).toBeVisible();
    await button(page, T('tip-settings')).click();
    await expect(page.locator('[data-seed]').filter({visible:true})).toHaveText(String(r[1])); // (the game's, 5)
    await button(page, CLOSE).click();
    const elsewhere = page.getByText(/^Caverns: .*The Way Down/).filter({visible:true});
    await expect(elsewhere).toHaveCount(0);
    await page.evaluate(() => hc.settings.set('otherMapsGoals', true));
    await expect(elsewhere).toBeVisible();
});

test('carries "tree": the piece and those linked below it close to it go, keeping their shape; the links stay', async ({page}) => {
    await teleporting(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.teleporterAt(-2, 0).carries = 'tree';
        // A piece east of the teleporter (mid), linked below another (top); below it, your
        // core east of it, with one east of that, and one south-east of mid
        put(c, 0, 0);
        const top = g.addPiece('core', 'player', 1, -1),
            mid = g.addPiece('core', 'player', -1, 0, top.id),
            east = g.addPiece('core', 'player', -1, 1, mid.id),
            far = g.addPiece('core', 'player', 1, 0, c.id),
            // (Too far off to be carried)
            off = g.addPiece('core', 'player', 2, 0, c.id);
        c.parentId = mid.id;
        g.recomputeRanks();
        mid.ap = 500;
        // Mid steps west into it, to (0, 15): the rest where they were from it
        const went = g.playerAct(mid, -2, 0);
        return {
            went, mid:[mid.x, mid.y], at:[c, far, east].map(p => [p.x - mid.x, p.y - mid.y]),
            links:[mid.parentId === top.id, off.parentId === c.id, c.parentId === mid.id, far.parentId === c.id, east.parentId === mid.id],
            top:[top.x, top.y], off:[off.x, off.y]
        };
    });
    expect(r.went).toBe(true);
    expect(r.mid).toEqual([0, 15]);
    expect(r.at).toEqual([[1, 0], [2, 0], [0, 1]]);
    expect(r.links).toEqual([true, true, true, true, true]);
    expect(r.top).toEqual([1, -1]);
    expect(r.off).toEqual([2, 0]);
});

test('carries "tree": one that can\'t land where it would lands as near as it can, linked if near', async ({page}) => {
    await teleporting(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.teleporterAt(-2, 0).carries = 'tree';
        put(c, -1, 0);
        const kid = g.addPiece('core', 'player', 0, 0, c.id),
            grandkid = g.addPiece('core', 'player', 1, 0, kid.id);
        g.recomputeRanks();
        // Where kid would land, taken: it lands as near as it can, next to c
        g.addPiece('core', 'enemy', 1, 15);
        c.ap = 500;
        const went = g.playerAct(c, -2, 0);
        return {went, c:[c.x, c.y], kid:[kid.x, kid.y, kid.parentId === c.id, hc.hexDist(kid, c)],
            grandkid:[grandkid.x, grandkid.y, grandkid.parentId === kid.id]};
    });
    expect(r.went).toBe(true);
    expect(r.c).toEqual([0, 15]);
    expect(r.kid[2]).toBe(true);
    expect(r.kid[3]).toBe(1);
    expect(r.grandkid).toEqual([2, 15, true]);
});
