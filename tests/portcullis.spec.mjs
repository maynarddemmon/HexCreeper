/* global g, c, gatesOf, front, through, put */
import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  Portcullises (Maynard, 12-30): the two in front of the ways down from the Upper Caverns, shut
    till the altar's quest is done, and what follows the quests' state and hums (see
    js/hc/model/Bound.js), with the game's own data. On window: g, c (your core), load(seed), the
    Upper Caverns made whole; gatesOf(id), the portcullises in front of its bridge with that id;
    front(id), the cells they should be on. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await page.evaluate(() => {
        window.load = seed => new Promise(ok => hc.maps.loadMap('caverns_1', def => {
            const g = window.g = hc.app.game;
            Object.assign(g, {mapDef:def, mapDefs:def.linked ?? {}, seed, character:null});
            g.reset();
            window.c = g.getPlayerCore();
            c.hp = c.maxHp = 9999;
            ok();
        }));
        window.front = id => {
            const b = g.gameMap.bridges.byId.get(id);
            return hc.bridges.frontOf(b);
        };
        window.gatesOf = id => front(id).map(q => g.gameMap.fixtures.get(g.key(q.x, q.y))).filter(f => f?.subtype === 'portcullis');
        // Your core put on (x, y)
        window.put = (x, y) => {
            const at = g.pieceAt(x, y);
            if (at && at !== c) g.removePiece(at);
            g.world.board.delete(g.key(c.x, c.y));
            [c.x, c.y] = [x, y];
            g.world.board.set(g.key(x, y), c.id);
            g.piecesMoved();
        };
        // Whether there's a way on foot from cell a to one in front of the twin of bridge id
        window.through = (id, a) => {
            const b = g.gameMap.bridges.byId.get(id), from = new Set([g.key(a.x, a.y)]), row = new Set(b.cells.map(q => g.key(q.x, q.y)));
            for (const k of from) {
                const [x, y] = hc.keyCell(k);
                for (const [nx, ny] of g.neighbors(x, y)) {
                    if (!g.gameMap.has(nx, ny)) return true;
                    const n = g.key(nx, ny);
                    if (from.has(n) || row.has(n) || from.size > 3000 || !g.isOpen(nx, ny)) continue;
                    from.add(n);
                }
            }
            return false;
        };
    });
});

test('each way down from the Upper Caverns has a portcullis across it, on every cell that opens onto it, shut: no way through, in any game; and with them open, there is', async ({page}) => {
    for (const seed of [1, 2, 3, 4, 5, 6]) {
        await page.evaluate(seed => window.load(seed), seed);
        const r = await page.evaluate(() => ['c2_bridge_a', 'c2_bridge_b'].map(id => {
            const b = g.gameMap.bridges.byId.get(id), gates = gatesOf(id), [dx, dy] = hc.hex.dirs[b.face[0]],
                back = {x:gates[0].x + dx, y:gates[0].y + dy}, back2 = {x:gates[0].x + hc.hex.dirs[b.face[1]][0], y:gates[0].y + hc.hex.dirs[b.face[1]][1]},
                from = [back, back2].find(q => g.isOpen(q.x, q.y)),
                way = () => through(id, from), out = {
                    all:gates.length === b.cells.length && gates.length === front(id).length, joined:!!b.twin,
                    shut:gates.every(f => !f.state.open && f.hp === 50 && g.fixtureType(f).hardness === 17 && g.fixtureBlocks(f.x, f.y)),
                    level:gates.every(f => (g.terrainAt(f.x, f.y)?.top ?? 0) === (g.terrainAt(gates[0].x, gates[0].y)?.top ?? 0)),
                    way:way()
                };
            g.questNodes.altar_sanctified.done = true;
            g.settleQuests();
            out.open = gates.every(f => f.state.open && !g.fixtureBlocks(f.x, f.y));
            out.opened = way();
            g.questNodes.altar_sanctified.done = false;
            g.settleQuests();
            return out;
        }));
        expect([seed, r]).toEqual([seed, Array(2).fill({all:true, joined:true, shut:true, level:true, way:false, open:true, opened:true})]);
    }
});

test('sanctifying the altar opens them, out of sight: a grinding heard, in the log and at the vision\'s end; one seen shut looks so till it\'s seen again; saved and loaded, they\'re still open', async ({page}) => {
    await page.evaluate(() => window.load(3));
    const r = await page.evaluate(() => {
        const [f] = gatesOf('c2_bridge_a'), out = {}, at = {x:c.x, y:c.y};
        hc.cfg.VISION.fog = true;
        const b = g.gameMap.bridges.byId.get('c2_bridge_a'), [dx, dy] = hc.hex.dirs[b.face[0]];
        put(f.x + dx, f.y + dy);
        g.noticeEnemies();
        g.settleQuests();
        out.seen = !g.fixtureAt(f.x, f.y).state.open;
        out.hums = g.combatLog.filter(e => e.kind === 'hums').length;
        put(at.x, at.y);
        g.noticeEnemies();
        for (const n of Object.values(g.questNodes)) n.active = false;
        g.questNodes.sanctify_altar.active = true;
        const a = g.gameMap.placeOf('temple/altar');
        g.offerAt(a.x, a.y, {blood:50}, c);
        g.prompts.length = 0;
        g.settleQuests();
        const words = 'A metal grinding echoes through the caverns, as if somewhere, far off, something has shifted.';
        out.log = g.combatLog.filter(e => e.kind === 'heard').map(e => e.text === words);
        out.vision = g.prompts.map(p => p.text.endsWith(words));
        out.open = ['c2_bridge_a', 'c2_bridge_b'].flatMap(gatesOf).every(q => q.state.open);
        out.looks = g.seenFixtureAt(f.x, f.y).state.open;
        const data = JSON.parse(JSON.stringify(g.exportToObj()));
        g.importFromObj(data);
        const kept = ['c2_bridge_a', 'c2_bridge_b'].flatMap(gatesOf);
        out.kept = kept.length > 1 && kept.every(q => q.state.open && q.follows.open === 'quests.altar_sanctified.done' && q.hums.startsWith('Thazul'));
        return out;
    });
    expect(r).toMatchObject({seen:true, hums:1, log:[true], vision:[true], open:true, looks:false, kept:true});
});

test('what follows the quests\' state can be a scratch entry; it won\'t shut on a piece, but once that\'s gone; it hums as you come up to it, once till you\'ve gone, not while it\'s open; no beginner breaks it', async ({page}) => {
    await page.evaluate(() => window.load(3));
    const r = await page.evaluate(() => {
        const [f] = gatesOf('c2_bridge_a'), b = g.gameMap.bridges.byId.get('c2_bridge_a'), out = {},
            near = hc.hex.dirs.map(([dx, dy]) => ({x:f.x + dx, y:f.y + dy})).filter(q => g.isOpen(q.x, q.y) && hc.bridges.acrossOf(b, q.x, q.y) === 2)[0],
            away = {x:c.x, y:c.y}, hums = () => g.combatLog.filter(e => e.kind === 'hums').length,
            go = q => {
                put(q.x, q.y);
                g.gameMap.fixtures.get(g.key(f.x, f.y)).revealedAt = 0;
                g.settleQuests();
            };
        f.follows = {open:'scratch.zem_asked'};
        g.world.changed();
        go(near);
        out.hums = [hums()];
        go(near);
        out.hums.push(hums());
        go(away);
        go(near);
        out.hums.push(hums());
        c.inventory.items = [g.makeItem('longsword')];
        g.equipAll(c);
        out.breaks = g.canBreakFixture(c, f);
        g.scratch.zem_asked = true;
        g.settleQuests();
        out.open = f.state.open;
        go(away);
        go(near);
        out.hums.push(hums());
        go(f);
        g.scratch.zem_asked = false;
        g.settleQuests();
        out.under = f.state.open;
        go(near);
        out.gone = f.state.open;
        return out;
    });
    // (Shutting again with you by it, it hums)
    expect(r).toEqual({hums:[1, 1, 2, 2], breaks:false, open:true, under:true, gone:false});
});

test('a map file\'s fixture in front of a bridge, following a condition, humming, is parsed; one following nothing there is, or that its kind hasn\'t, or at a place and a bridge both, is left out', async ({page}) => {
    const r = await page.evaluate(() => {
        const one = more => hc.parsePlacedFixtures([{fixture:'portcullis', at:{bridge:'b'}, ...more}], 'Test');
        return [one({follows:{open:'scratch.zem_asked && turn > 3'}, hums:'Hm.', facing:2}),
            one({follows:{open:'scratch.nowhere'}}), one({follows:{ajar:'true'}}), one({follows:{open:'(('}}), one({hums:3}), one({at:{bridge:'b', place:'p'}}), one({at:{}})];
    });
    expect(r[0]).toEqual([{fixture:'portcullis', bridge:'b', own:{facing:2, follows:{open:'scratch.zem_asked && turn > 3'}, hums:'Hm.'}}]);
    expect(r.slice(1)).toEqual(Array(6).fill([]));
});
