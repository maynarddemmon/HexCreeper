import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, readData} from './helpers.mjs';

/*  The passages (Maynard, 12-23: the Obsidian Passages, obsidian_passages_1 to 3; see
    js/hc/model/map/tile/PassagesTileGenerator.js): long straight tubes side by side,
    crossing at hard angles and soon dead-ending, the whole a long jagged line; chasms across
    them to jump, some with a bridge of glass, or what's left of one; crystals that wax and
    wane as the turns go; and broken obsidian, sharp underfoot. */
const MAPS = ['obsidian_passages_1', 'obsidian_passages_2', 'obsidian_passages_3'],
    SEEDS = (process.env.SEEDS ?? '1,2,3,7,11,42').split(',').map(Number);

for (const id of MAPS) {
    test(`${id}: it can all be got to, walking and jumping, without a cut; there are jumps that have to be made; whatever the seed`, async ({page}) => {
        test.setTimeout(120000);
        const warned = [];
        page.on('console', m => m.type() === 'warning' && /left out/.test(m.text()) && warned.push(m.text()));
        await startGame(page, {realData:true});
        const rows = await page.evaluate(([id, seeds]) => new Promise(done => hc.maps.loadMap(id, m => done(seeds.map(seed => {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game, map = g.gameMap, tg = map.tileGenerator, plan = tg.plan(), c = g.getPlayerCore(),
                [ox, oy] = map.origin,
                cells = [...plan.floor.keys()].map(k => k.split(',').map(Number)).map(([x, y]) => [x + ox, y + oy]),
                ok = (x, y) => g.mapAt(x, y) === map && g.isOpen(x, y) && g.riskAt(c, x, y).enter < 0.01,
                level = (x1, y1, x2, y2) => Math.abs(g.riseOf(x1, y1, x2, y2)) <= g.stepHeightOf(c) * hc.TERRAIN_STEPS_PER_METER + 1e-6,
                high = g.jumpHeightOf(c),
                reach = jumping => {
                    const seen = new Set([g.key(c.x, c.y)]), queue = [[c.x, c.y]];
                    for (const [ax, ay] of queue) {
                        const jumps = jumping ? g.jumpsFrom(ax, ay).filter(j => g.jumpClears(high, ax, ay, j.over, () => undefined)) : [];
                        for (const [x, y] of [...g.neighbors(ax, ay), ...jumps.map(j => [j.x, j.y])]) {
                            const k = g.key(x, y);
                            if (!seen.has(k) && ok(x, y) && level(ax, ay, x, y)) {
                                seen.add(k);
                                queue.push([x, y]);
                            }
                        }
                    }
                    return seen;
                },
                open = cells.filter(c => ok(...c)), all = reach(true), walked = reach(false),
                [ex, ey] = tg.tubes().spine.at(-1), kinds = new Set([...map.own(map.fixtures)].map(f => f.subtype));
            return {
                seed, size:plan.floor.size, left:open.filter(([x, y]) => !all.has(g.key(x, y))).length,
                // (By each place: its bridge's face, or its altar)
                cut:Object.keys(tg.places).filter(p => {
                    const q = map.placeOf(p);
                    return !q || !g.neighbors(q.x, q.y).some(([x, y]) => all.has(g.key(x, y)));
                }),
                end:hc.hex.disk(ex + ox, ey + oy, 2).some(q => all.has(g.key(q.x, q.y))),
                walkedTo:hc.hex.disk(ex + ox, ey + oy, 2).some(q => walked.has(g.key(q.x, q.y))),
                jumps:plan.jumps, broken:plan.broken.size, altar:[...map.own(map.fixtures)].filter(f => f.subtype === 'altar').length,
                kinds:['purple_crystal', 'blue_crystal', 'glass_bridge', 'broken_glass_bridge', ['chest', 'iron_bound_chest', 'ornate_chest'][id.at(-1) - 1]].filter(k => !kinds.has(k)),
                // (Nothing in the way on a bridge's bank, nor on what's left of one)
                blocked:plan.decks.filter(d => map.fixtures.get(g.key(d.x + ox, d.y + oy))?.subtype.endsWith('glass_bridge') !== true).length
            };
        })))), [id, SEEDS]);
        const {maxSize, jumpsMin} = readData('gamemap/' + id + '.json5', {real:true}).tileGenerator;
        for (const row of rows) {
            expect(row).toMatchObject({cut:[], end:true, walkedTo:false, altar:1, kinds:[], blocked:0});
            expect(row.size).toBeGreaterThan(maxSize * 0.9);
            expect(row.size).toBeLessThan(maxSize * 1.2);
            expect(row.left).toBeLessThanOrEqual(12);
            expect(row.jumps).toBeGreaterThanOrEqual(jumpsMin);
            expect(row.broken).toBeGreaterThan(0);
        }
        expect(warned).toEqual([]);
    });
}

test('a map of passages comes out the same from the same seed, and keeps its places and its tubes when it\'s loaded', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('obsidian_passages_2', m => {
        const look = () => {
                const g = hc.app.game, map = g.gameMap, tg = map.tileGenerator, [ox, oy] = map.origin;
                return JSON.stringify([
                    Object.keys(tg.places).map(p => map.placeOf(p)), tg.regionAt(0, 0).size, tg.regionAt(0, 0).start,
                    [...map.own(map.terrain)].map(t => [t.x - ox, t.y - oy, t.top, t.solid ?? null]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
                    [...map.own(map.fixtures)].map(f => [f.x - ox, f.y - oy, f.subtype]).sort((a, b) => a[0] - b[0] || a[1] - b[1])
                ]);
            },
            start = seed => (hc.app.startMap(m, seed, null), look()),
            first = start(5), other = start(6), again = start(5), g = hc.app.game;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        done({again:again === first, other:other === first, loaded:look() === first});
    })));
    expect(r).toEqual({again:true, other:false, loaded:true});
});

test('a passages map\'s places: those that make no sense left out, with a warning', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const warned = [], warn = console.warn;
        console.warn = (...a) => warned.push(a.join(' '));
        const out = hc.PassagesTileGenerator.parsePlaces({a:{along:0.5}, b:{along:0.2, deadEnd:true}, c:{along:2}, d:{along:0, deadEnd:1}, e:3}, 'T');
        console.warn = warn;
        return {out, warned:warned.length};
    });
    expect(r).toEqual({out:{a:{along:0.5, deadEnd:false}, b:{along:0.2, deadEnd:true}}, warned:3});
});

test('a crystal waxes and wanes, dark to its full strength and back, in 5 to 20 turns, each in its own time', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, waves = [];
        for (let x = -6; x <= 6; x++) waves.push(g.glowOf(g.makeFixture(x, 4, x % 2 ? 'purple_crystal' : 'blue_crystal')));
        return waves.map(({wave, color, steady}) => {
            const levels = Array.from({length:wave.turns}, (_, t) => hc.glowLevel(wave, t)),
                fine = Array.from({length:200}, (_, i) => hc.glowLevel(wave, i * wave.turns / 200));
            return {
                color, steady, turns:wave.turns, from:wave.from,
                again:levels.every((v, t) => Math.abs(v - hc.glowLevel(wave, t + wave.turns)) < 1e-9),
                least:Math.min(...fine), most:Math.max(...fine),
                // (Dark for a while, and lit for one)
                dark:fine.filter(v => v === 0).length / 200, lit:fine.filter(v => v === 1).length / 200
            };
        });
    });
    for (const w of r) {
        expect(w.turns).toBeGreaterThanOrEqual(5);
        expect(w.turns).toBeLessThanOrEqual(20);
        expect([w.again, w.least, w.most, w.steady]).toEqual([true, 0, 1, true]);
        expect(w.dark).toBeGreaterThan(0.2);
        expect(w.lit).toBeGreaterThan(0.2);
    }
    expect(new Set(r.map(w => w.turns + ' ' + w.from)).size).toBe(r.length);
    expect(new Set(r.map(w => w.color)).size).toBe(2);
});

test('a crystal lights the ground round it when it\'s bright, and not when it\'s dark; the light fades from one turn\'s to the next\'s', {tag:'@webgl'}, async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await putFixture(page, 0, -3, 'blue_crystal', {revealedAt:0});
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, {wave} = g.glowOf(g.fixtureAt(0, -3)), level = t => hc.glowLevel(wave, t),
            turns = Array.from({length:40}, (_, i) => i + 1),
            // How blue the ground is by it, drawn at time now
            blue = now => {
                V.render(now);
                const [sx, sy] = V.cellCenter(-1, -3), d = V.ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data;
                return d[2] - d[0];
            };
        g.gameMap.light = 0.4;
        V.follow(false);
        V.panTo(...hc.hex.center(0, -2), false, 60);
        V.stopPan();
        V.hover = null;
        const at = t => {
            g.turn = t;
            g.world.changed();
            V.draw();
            return blue(1e6);
        };
        const dark = at(turns.find(t => level(t) === 0 && level(t - 1) === 0) ?? turns.find(t => level(t) === 0)),
            bright = at(turns.find(t => level(t) > 0.9));
        // (From one turn to the next, with animation on)
        const next = turns.find(t => level(t) < 0.1 && level(t + 1) > 0.2);
        hc.cfg.ANIM.on = true;
        g.turn = next;
        g.world.changed();
        V.draw();
        blue(2e6);
        g.turn = next + 1;
        const start = blue(3e6), half = blue(3e6 + 450), end = blue(3e6 + 2000);
        return {dark, bright, start, half, end};
    });
    expect(r.bright).toBeGreaterThan(r.dark + 40);
    expect(r.half).toBeGreaterThanOrEqual(r.start);
    expect(r.end).toBeGreaterThan(r.start);
});

test('broken obsidian cuts what steps or lands on it, less its armor, not what stays there; routes go round it; from a bridge over it, nothing', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            glass = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeGround(x, y, hc.surfaceMix('broken_obsidian'), {still:true})),
            hp = () => c.vitals.hp.value,
            put = (x, y) => {
                g.gameMap.board.delete(g.key(c.x, c.y));
                [c.x, c.y] = [x, y];
                g.gameMap.board.set(g.key(x, y), c.id);
                c.ap = 900;
            };
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        // (Nothing worn)
        g.armorFor = () => 0;
        glass(1, 0);
        g.world.changed();
        out.surface = g.surfaceAt(1, 0).id;
        out.risk = [g.riskAt(c, 1, 0).enter > 0, g.riskAt(c, 2, 0).enter];
        put(0, 0);
        let was = hp();
        g.playerAct(c, 1, 0);
        out.step = [c.x, c.y, was - hp() > 0];
        out.stays = g.heatOn(1, 0, c).length;
        // (Landed on, from a jump)
        put(-1, 0);
        was = hp();
        g.jumpPiece(c, 1, 0);
        out.jump = [c.x, c.y, was - hp() > 0];
        // (Armored against it)
        g.armorFor = () => 5;
        put(0, 0);
        was = hp();
        g.playerAct(c, 1, 0);
        out.armor = [c.x, was - hp(), g.riskAt(c, 1, 0).enter];
        g.armorFor = () => 0;
        put(0, 0);
        const route = g.routeTo(c, 2, 0);
        out.route = [route?.length, route?.some(([x, y]) => x === 1 && y === 0)];
        g.gameMap.fixtures.set(g.key(1, 0), g.makeFixture(1, 0, 'glass_bridge'));
        out.bridge = g.riskAt(c, 1, 0).enter;
        return out;
    });
    expect(r).toEqual({
        surface:'broken_obsidian', risk:[true, 0], step:[1, 0, true], stays:0, jump:[1, 0, true], armor:[1, 0, 0],
        route:[3, false], bridge:0
    });
});

test('what\'s left of a broken bridge rests on one bank, and goes when that does; a whole one needs both', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, hole = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeHole(x, y, 'chasm')),
            deck = (x, kind) => {
                const f = g.makeFixture(x, 0, kind);
                Object.assign(f, {facing:1, low:-1, high:0});
                g.gameMap.fixtures.set(g.key(x, 0), f);
                return f;
            };
        for (const x of [2, 3, 4]) for (let y = -4; y <= 4; y++) hole(x, y);
        const left = deck(2, 'broken_glass_bridge'), out = {rests:g.rampSupported(g.rampChain(left))};
        g.gameMap.terrain.set(g.key(1, 0), g.makeHole(1, 0, 'chasm'));
        out.gone = g.rampSupported(g.rampChain(left));
        g.gameMap.fixtures.delete(g.key(2, 0));
        g.gameMap.terrain.delete(g.key(1, 0));
        out.whole = g.rampSupported(g.rampChain(deck(2, 'glass_bridge')));
        return out;
    });
    expect(r).toEqual({rests:true, gone:false, whole:false});
});
