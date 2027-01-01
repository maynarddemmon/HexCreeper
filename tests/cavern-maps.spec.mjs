import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  The caverns under the town (Maynard, 12-20): three of plain rock, one under another
    (the Upper Caverns, the Caverns and the Lower Caverns: caverns_1 to 3), three of basalt
    under those (12-22: basalt_caverns_1 to 3, lava running through them), under those three of obsidian
    (12-23: obsidian_passages_1 to 3: see passages.spec.mjs), off the middle one
    of those three of crystal and under them three of sandstone (12-23: eolian_caves_1 to 3: see
    eolian-caves.spec.mjs), off the middle one of those the wind's (12-23: wind_caverns_1 to 3: see
    wind-caverns.spec.mjs; crystal: crystal_caverns_1 to 3: see crystal-caverns.spec.mjs), off the
    middle one of basalt three of fire (12-22: fire_caverns_1 to 3, lakes of lava), and off the plain
    middle one three of ice (the Upper Ice Caverns, the Ice Caverns and the Lower Ice
    Caverns: ice_caverns_1 to 3), each a bit bigger than the one above. Each is joined to
    the next by two level bridges; the ice is reached from the Caverns by their way down
    (a teleporter) and a bridge. */
const ROCK = ['caverns_1', 'caverns_2', 'caverns_3'], BASALT = ['basalt_caverns_1', 'basalt_caverns_2', 'basalt_caverns_3'],
    WIND = ['wind_caverns_1', 'wind_caverns_2', 'wind_caverns_3'],
    EOLIAN = ['eolian_caves_1', 'eolian_caves_2', 'eolian_caves_3'],
    CRYSTAL = ['crystal_caverns_1', 'crystal_caverns_2', 'crystal_caverns_3'],
    OBSIDIAN = ['obsidian_passages_1', 'obsidian_passages_2', 'obsidian_passages_3'],
    FIRE = ['fire_caverns_1', 'fire_caverns_2', 'fire_caverns_3'], ICE = ['ice_caverns_1', 'ice_caverns_2', 'ice_caverns_3'],
    file = id => readData('gamemap/' + id + '.json5', {real:true});

test('the twenty-four caverns: their names, their sizes, and each way from one to another goes to a place the other has', async () => {
    const listed = new Map(readData('init.json5', {real:true}).maps.map(m => [m.id, m]));
    expect([...ROCK, ...BASALT, ...OBSIDIAN, ...EOLIAN, ...WIND, ...CRYSTAL, ...FIRE, ...ICE].map(id => [listed.get(id)?.name, listed.get(id)?.origin ?? false, file(id).tileGenerator.maxSize])).toEqual([
        ['Upper Caverns', false, 2000], ['Caverns', false, 3000], ['Lower Caverns', false, 3000],
        ['Upper Basalt Caverns', false, 3000], ['Basalt Caverns', false, 3000], ['Lower Basalt Caverns', false, 3000],
        ['Upper Obsidian Passages', false, 1800], ['Obsidian Passages', false, 1800], ['Lower Obsidian Passages', false, 1800],
        ['Upper Eolian Caves', false, 2000], ['Eolian Caves', false, 2000], ['Lower Eolian Caves', false, 2000],
        ['Upper Wind Caverns', false, 1500], ['Wind Caverns', false, 2000], ['Lower Wind Caverns', false, 2500],
        ['Upper Crystal Caverns', false, 1500], ['Crystal Caverns', false, 2000], ['Lower Crystal Caverns', false, 2500],
        ['Upper Fire Caverns', false, 1500], ['Fire Caverns', false, 2000], ['Lower Fire Caverns', false, 2500],
        ['Upper Ice Caverns', false, 1500], ['Ice Caverns', false, 2000], ['Lower Ice Caverns', false, 2500]
    ]);
    // (The old ids are gone)
    expect([listed.has('caverns'), listed.has('ice_caverns')]).toEqual([false, false]);
    const ways = [], bad = [];
    for (const id of ['town', ...ROCK, ...BASALT, ...OBSIDIAN, ...EOLIAN, ...WIND, ...CRYSTAL, ...FIRE, ...ICE]) {
        const m = file(id), places = m.tileGenerator.places ?? {};
        for (const w of [...m.bridges ?? [], ...m.teleporters ?? []]) {
            if (!w.to?.map) continue;
            const there = listed.has(w.to.map) ? file(w.to.map) : null;
            ways.push(id + ' > ' + w.to.map);
            // (The town's places are its layout's)
            if (id !== 'town' && w.at?.place && !(w.at.place in places)) bad.push(id + '/' + w.id + ': no place ' + w.at.place);
            if (!there) {
                bad.push(id + '/' + w.id + ': no map ' + w.to.map);
            } else if (w.to.place && there.tileGenerator.type !== 'layout' && !(w.to.place in (there.tileGenerator.places ?? {}))) {
                bad.push(id + '/' + w.id + ': ' + w.to.map + ' has no place ' + w.to.place);
            } else if (w.to.teleporter && !(there.teleporters ?? []).some(t => t.id === w.to.teleporter)) {
                bad.push(id + '/' + w.id + ': ' + w.to.map + ' has no teleporter ' + w.to.teleporter);
            }
        }
    }
    expect(bad).toEqual([]);
    expect(ways).toEqual([
        'town > caverns_1', 'town > undercroft', 'town > chasm_cave',
        'caverns_1 > caverns_2', 'caverns_1 > caverns_2',
        'caverns_2 > ice_caverns_1', 'caverns_2 > caverns_3', 'caverns_2 > caverns_3', 'caverns_2 > ice_caverns_1',
        'caverns_3 > basalt_caverns_1', 'caverns_3 > basalt_caverns_1',
        'basalt_caverns_1 > basalt_caverns_2', 'basalt_caverns_1 > basalt_caverns_2',
        'basalt_caverns_2 > basalt_caverns_3', 'basalt_caverns_2 > basalt_caverns_3',
        'basalt_caverns_2 > fire_caverns_1', 'basalt_caverns_2 > fire_caverns_1',
        'basalt_caverns_3 > obsidian_passages_1', 'basalt_caverns_3 > obsidian_passages_1',
        'obsidian_passages_1 > obsidian_passages_2', 'obsidian_passages_1 > obsidian_passages_2',
        'obsidian_passages_2 > obsidian_passages_3', 'obsidian_passages_2 > obsidian_passages_3',
        'obsidian_passages_2 > crystal_caverns_1', 'obsidian_passages_2 > crystal_caverns_1',
        'obsidian_passages_3 > eolian_caves_1', 'obsidian_passages_3 > eolian_caves_1',
        'eolian_caves_1 > eolian_caves_2', 'eolian_caves_1 > eolian_caves_2',
        'eolian_caves_2 > eolian_caves_3', 'eolian_caves_2 > eolian_caves_3',
        'eolian_caves_2 > wind_caverns_1', 'eolian_caves_2 > wind_caverns_1',
        'wind_caverns_1 > wind_caverns_2', 'wind_caverns_1 > wind_caverns_2',
        'wind_caverns_2 > wind_caverns_3', 'wind_caverns_2 > wind_caverns_1', 'wind_caverns_2 > wind_caverns_3',
        'wind_caverns_3 > wind_caverns_2',
        'crystal_caverns_1 > crystal_caverns_2', 'crystal_caverns_1 > crystal_caverns_2',
        'crystal_caverns_2 > crystal_caverns_3', 'crystal_caverns_2 > crystal_caverns_3',
        'fire_caverns_1 > fire_caverns_2', 'fire_caverns_1 > fire_caverns_2',
        'fire_caverns_2 > fire_caverns_3', 'fire_caverns_2 > fire_caverns_3',
        'ice_caverns_1 > ice_caverns_2', 'ice_caverns_1 > ice_caverns_2', 'ice_caverns_1 > caverns_2',
        'ice_caverns_2 > ice_caverns_3', 'ice_caverns_2 > ice_caverns_3'
    ]);
});

test('deeper is harder: the Lower Caverns, the basalt, the obsidian, the wind, the crystal, the fire and the lower two of the ice add to the challenge of what\'s waiting', async () => {
    expect([...ROCK, ...BASALT, ...OBSIDIAN, ...EOLIAN, ...WIND, ...CRYSTAL, ...FIRE, ...ICE].map(id => file(id).spawnGenerator.enemyChallenge?.match(/\+ (\d+)$/)?.[1] ?? null))
        .toEqual([null, null, '3', '4', '5', '6', '7', '8', '9', '10', '11', '12', '12', '13', '14', '9', '10', '11', '6', '7', '8', null, '2', '4']);
});

test('and the deepest have higher enemies than their kind, more each map down', async () => {
    expect([ROCK, ICE, BASALT, FIRE, OBSIDIAN, CRYSTAL, EOLIAN, WIND].map(ids => ids.map(id => file(id).spawnGenerator.enemyLevels ?? 0)))
        .toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0], [0, 1, 2], [0, 1, 2], [0, 1, 2], [5, 6, 7], [7, 8, 9]]);
});

for (const id of [...BASALT, ...FIRE]) {
    test(`${id}: there's lava all through it, and it cuts nothing off: every place is reached without touching it, whatever the seed, and still is once it's run a while; none by the start, nor over a bridge`, async ({page}) => {
        test.setTimeout(120000);
        await startGame(page, {realData:true});
        const r = await page.evaluate(([id, seeds]) => new Promise(done => hc.maps.loadMap(id, m => {
            const out = [];
            for (const seed of seeds) {
                hc.app.startMap(m, seed, null);
                const g = hc.app.game, map = g.gameMap, c = g.getPlayerCore(), {places} = map.tileGenerator,
                    lava = k => (map.terrain.get(k)?.mix?.lava ?? 0) / hc.TERRAIN_CELL_AREA / 1000,
                    // (The way across the map: open, a deck over whatever's under it, or a door,
                    // seen or not; not where it would hurt)
                    safe = (x, y) => {
                        const f = map.fixtures.get(g.key(x, y));
                        return /door|barricade/.test(f?.subtype) ||
                            g.isOpen(x, y) && (!!g.rampAt(x, y) || g.riskAt(c, x, y).enter < 0.5);
                    },
                    cut = () => {
                        const seen = new Set([g.key(c.x, c.y)]), queue = [[c.x, c.y]];
                        for (const [ax, ay] of queue) {
                            for (const [dx, dy] of hc.hex.dirs) {
                                const x = ax + dx, y = ay + dy, k = g.key(x, y);
                                if (seen.has(k) || !safe(x, y) || Math.abs(g.riseOf(ax, ay, x, y)) > 2) continue;
                                seen.add(k);
                                queue.push([x, y]);
                            }
                        }
                        // (Reached: next to it. Each a wall or an altar)
                        return Object.keys(places).filter(p => {
                            const q = map.placeOf(p);
                            return !q || !hc.hex.dirs.some(([dx, dy]) => seen.has(g.key(q.x + dx, q.y + dy)));
                        });
                    },
                    row = {
                        seed, cut:cut(), altar:(q => q && map.fixtures.get(g.key(q.x, q.y))?.subtype)(map.placeOf('altar')) ?? null,
                        lava:[...map.terrain.values()].filter(t => t.mix?.lava > 50000).length,
                        start:hc.hex.disk(c.x, c.y, 2).filter(q => lava(g.key(q.x, q.y)) > 5).length
                    };
                for (let i = 0; i < 40; i++) {
                    for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
                    c.hp = g.maxHp?.(c) ?? c.hp;
                    g.endPlayerTurn();
                }
                row.ran = Math.abs([...map.terrain.values()].filter(t => t.mix?.lava > 50000).length - row.lava) > row.lava * 0.2;
                delete row.lava;
                row.later = cut();
                row.sunk = [...map.fixtures].filter(([k, f]) => f.subtype === 'stone_bridge' && lava(k) > 0 &&
                    (map.terrain.get(k).top ?? 0) + lava(k) * hc.TERRAIN_STEPS_PER_METER / 1000 > Math.min(f.low, f.high)).length;
                out.push(row);
                out.lava = Math.max(out.lava ?? 0, [...map.terrain.values()].filter(t => t.mix?.lava > 50000).length);
            }
            done({rows:out, lava:out.lava});
        })), [id, (process.env.SEEDS ?? '1,2,3,7,11').split(',').map(Number)]);
        for (const row of r.rows) expect(row).toEqual({seed:row.seed, cut:[], altar:BASALT.includes(id) ? 'altar' : null, start:0, ran:false, later:[], sunk:0});
        expect(r.lava).toBeGreaterThan(FIRE.includes(id) ? 400 : 50);
    });
}

for (const [from, others] of [['caverns_2', ['caverns_1', 'caverns_3', 'ice_caverns_1']],
    ['basalt_caverns_2', ['basalt_caverns_1', 'basalt_caverns_3', 'fire_caverns_1']],
    ['obsidian_passages_2', ['crystal_caverns_1', 'obsidian_passages_1', 'obsidian_passages_3']], ['eolian_caves_2', ['eolian_caves_1', 'eolian_caves_3', 'wind_caverns_1']], ['crystal_caverns_2', ['crystal_caverns_1', 'crystal_caverns_3']],
    ['wind_caverns_2', ['wind_caverns_1', 'wind_caverns_3']], ['fire_caverns_2', ['fire_caverns_1', 'fire_caverns_3']], ['ice_caverns_2', ['ice_caverns_1', 'ice_caverns_3']]]) {
    test(`a game in ${from}: every place is found, with its fixture, and its bridges are joined to the maps next to it, whatever the seed`, async ({page}) => {
        const warned = [];
        page.on('console', m => /left out/.test(m.text()) && warned.push(m.text()));
        await startGame(page);
        const r = await page.evaluate(([from, seeds]) => new Promise(done => hc.maps.loadMap(from, m => {
            const out = [];
            for (const seed of seeds) {
                hc.app.startMap(m, seed, null);
                const g = hc.app.game, missing = [], unjoined = [];
                for (const [id, map] of g.maps) {
                    const gen = map.tileGenerator;
                    for (const p of Object.keys(gen.places ?? {})) if (!map.placeOf(p)) missing.push(id + '/' + p);
                    // (Each fixture at a place there: Maynard, 12-20, the Caverns' altar was
                    // left out in some seeds, put on the way down's teleporter)
                    for (const pf of map.placedFixtures ?? []) {
                        const c = map.placeOf(pf.place);
                        if (c && map.fixtures.get(g.key(c.x, c.y))?.subtype !== pf.fixture) missing.push(id + '/' + pf.place + ' ' + pf.fixture);
                    }
                }
                for (const b of g.gameMap.bridges.byId.values()) if (!b.twin) unjoined.push(b.id);
                out.push({
                    missing, unjoined, waiting:g.gameMap.bridges.waiting.length,
                    near:g.nearMaps().map(n => n.id).filter(id => id !== from).sort()
                });
            }
            done(out);
        })), [from, [1, 2, 3, 4, 5, 6]]);
        // (Started here, not come to by a bridge, the bridges into it from above are there too: the
        // map above is loaded with it, through the altars and the undercroft, Maynard, 12-20 and 12-24)
        for (const row of r) expect(row).toEqual({missing:[], unjoined:[], waiting:0, near:others});
        expect(warned).toEqual([]);
    });
}

test('games where a bridge\'s way in wound back into its own rock, shut in, and where no cavern came up for a temple: each has a way on foot to every bridge, and its temple (Maynard, 12-29)', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(games => new Promise(done => {
        const out = [];
        const next = () => {
            const [id, seed] = games[out.length] ?? [];
            if (!id) {
                done(out);
                return;
            }
            hc.maps.loadMap(id, m => {
                hc.app.startMap(m, seed, null);
                const g = hc.app.game, map = g.gameMap, c = g.getPlayerCore(), reached = new Set([g.key(c.x, c.y)]), todo = [[c.x, c.y]];
                while (todo.length) {
                    for (const [x, y] of g.neighbors(...todo.pop())) {
                        const k = g.key(x, y);
                        if (reached.has(k) || g.mapAt(x, y) !== map || !map.tileGenerator.isMade(x - map.origin[0], y - map.origin[1]) || g.isWall(x, y) || g.isHole(x, y)) continue;
                        reached.add(k);
                        todo.push([x, y]);
                    }
                }
                out.push([
                    [...map.bridges.byId.values()].filter(b => !b.cells.some(q => g.neighbors(q.x, q.y).some(([x, y]) => reached.has(g.key(x, y))))).map(b => b.id),
                    map.placeOf('temple/altar') !== null
                ]);
                next();
            });
        };
        next();
    }), [['ice_caverns_2', 1048], ['ice_caverns_1', 1007]]);
    expect(r).toEqual([[[], true], [[], true]]);
});

test('reavers have the swords they\'re meant to: goblins short ones, hobgoblins long, orcs great', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        return ['goblin_reaver', 'hobgoblin_reaver', 'orc_reaver'].map((id, i) =>
            g.equippedIn(g.addPiece('core', 'enemy', -20 - 3 * i, 0, null, id), 'weapon').kind);
    });
    expect(r).toEqual(['short_sword', 'long_sword', 'greatsword']);
});
