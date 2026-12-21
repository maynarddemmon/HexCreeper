import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  Terrain stage 4c, part 5: streams in the map file. A caverns map with a maxSize lays the
    streams its file gives (its tile generator's "streams"): each from its springs down the
    tunnels to a trunk and on to its sinks, in a bed carved a step or two into a valley drawn
    to its line, which falls all the way; with pools in some caverns it runs through, a
    buffer of its own, springs and drains (or chasms); a frozen one laid still. See
    js/hc/model/map/tile/CavernsTileGenerator.js: Streams. (The tests' maps are flat.) */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// Starts a new game in caverns, with these attrs for the tile generator, these streams (as
// a map file has them) and places, and the given seed, and no enemies. Returns the warnings.
const inCaverns = (page, attrs = {}, streams = [], {seed = 7, places} = {}) => page.evaluate(([attrs, streams, seed, places]) => {
    const g = hc.app.game, CTG = hc.CavernsTileGenerator, warn = console.warn, warned = [];
    console.warn = (...a) => warned.push(a.join(' '));
    try {
        g.mapDef = {...g.mapDef, tileGenerator:{type:'caverns', attrs:{maxSize:3000, ...attrs},
            streams:CTG.parseStreams(streams, 'Test'), places:CTG.parsePlaces(places, 'Test')}};
        g.seed = seed;
        g.reset();
    } finally {
        console.warn = warn;
    }
    for (const e of g.piecesOf('enemy')) g.removePiece(e);
    return warned;
}, [attrs, streams, seed, places]);

test('a map\'s streams come from its tile generator\'s file, with their defaults; those that make no sense are left out', async ({page}) => {
    const r = await page.evaluate(() => {
        const CTG = hc.CavernsTileGenerator, warn = console.warn, warned = [];
        console.warn = (...a) => warned.push(a.join(' '));
        try {
            return {
                one:CTG.parseStreams([{liquid:'water'}], 'T'),
                some:CTG.parseStreams([
                    {liquid:'water', generators:[2, 3], sinkKinds:['drain', 'chasm'], sinkRate:500, name:'brook'},
                    {liquid:'water', surface:'stream_frozen'}, {}, {liquid:'gravel'}, {liquid:'water', sinkKinds:['font']},
                    {liquid:'water', generators:[3, 1]}, {liquid:'water', name:'brook'}, {surface:'nothing'},
                    {surface:'stream_frozen', poolSurface:'ice'}, 'water'
                ], 'T').map(s => s.name),
                none:CTG.parseStreams(undefined, 'T'),
                // (Only the caverns lay streams)
                proximity:hc.ProximityTileGenerator.parseStreams([{liquid:'water'}], 'T'),
                warned
            };
        } finally {
            console.warn = warn;
        }
    });
    expect(r.one).toEqual([{
        name:'stream_1', liquid:'water', surface:null, poolSurface:null, buffer:100000, generators:[1, 1],
        generatorRate:[500, 2000], sinks:[1, 1], sinkKinds:['drain'], sinkRate:null, width:70, carve:[1, 2], pools:40,
        poolSize:[15, 40], poolDepth:400, bankSteps:1
    }]);
    expect(r.some).toEqual(['brook', 'stream_9']);
    expect(r.none).toEqual([]);
    expect(r.proximity).toEqual([]);
    expect(r.warned.length).toBe(9);
});

test('a stream runs from its springs down the tunnels to its sinks, never rising, in a bed its banks are above; it\'s a stream, and none of its water\'s lost', async ({page}) => {
    expect(await inCaverns(page, {}, [{liquid:'water', buffer:50000, generators:2, generatorRate:1000, sinks:2, pools:0}])).toEqual([]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, T = m.tileGenerator, C = T.mapCells, n = T.network,
            CTG = hc.CavernsTileGenerator,
            local = f => C.where(f).x + ',' + C.where(f).y,
            top = k => C.terrain(...k.split(',').map(Number))?.top ?? 0,
            works = [...m.own(m.fixtures)].filter(f => ['spring', 'drain'].includes(f.subtype)),
            springs = works.filter(f => f.subtype === 'spring'),
            drains = works.filter(f => f.subtype === 'drain'),
            // (The sites its wet tunnels join, all joined up)
            wet = [...n.wetEdges].map(tk => tk.split('|')),
            sites = new Set(wet.flat()),
            reached = new Set([wet[0][0]]);
        for (let more = true; more;) {
            more = false;
            for (const [a, b] of wet) {
                if (reached.has(a) !== reached.has(b)) {
                    reached.add(a);
                    reached.add(b);
                    more = true;
                }
            }
        }
        // Each bed cell (not a sink's): one round it in the bed no higher; and every open cell
        // round it out of the bed at least as high
        let downhill = true, banks = true;
        for (const k of T.water.keys()) {
            const [x, y] = k.split(',').map(Number);
            if (!C.isOpen(x, y) || drains.some(f => local(f) === k)) continue;
            const round = hc.hex.dirs.map(([dx, dy]) => [x + dx, y + dy]).filter(([qx, qy]) => C.isOpen(qx, qy));
            downhill &&= round.some(q => T.water.has(q.join()) && top(q.join()) <= top(k)) || round.length === 0;
            banks &&= round.every(q => T.water.has(q.join()) || top(q.join()) >= top(k));
        }
        const water = () => [...m.own(m.terrain)].reduce((sum, t) => sum + (t.mix?.water ?? 0), 0) +
            m.buffers.get('stream_1').ml;
        const before = water();
        for (let i = 0; i < 30; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        const beds = [...T.water.keys()].filter(k => C.isOpen(...k.split(',').map(Number)));
        return {
            springs:springs.map(f => [f.buffer, f.rate, T.water.has(local(f))]),
            // (A quarter more than the springs' together, shared)
            drains:drains.map(f => [f.buffer, f.rate === Math.ceil(2000 * 1.25 / drains.length), T.water.has(local(f))]),
            buffer:m.buffers.get('stream_1').fluid,
            joined:reached.size === sites.size && wet.every(([a, b]) => n.edges.has(CTG.tunnelKey(a, b))),
            downhill, banks,
            // (Bed records, a stream: what's run down it, and what it was wet with)
            streams:beds.filter(k => C.terrain(...k.split(',').map(Number))?.bed &&
                g.surfaceAt(...C.at(...k.split(',').map(Number)))?.id === 'stream').length / beds.length,
            kept:Math.abs(water() - before) < 1,
            bed:[g.surfaceFrom(null, {water:100}, m, true)?.id, g.surfaceFrom(null, {water:100}, m)?.id]
        };
    });
    expect(r.springs).toEqual([['stream_1', 1000, true], ['stream_1', 1000, true]]);
    expect(r.drains.length).toBeGreaterThan(0);
    expect(r.drains.every(d => d.join() === 'stream_1,true,true')).toBe(true);
    expect(r).toMatchObject({buffer:'water', joined:true, downhill:true, banks:true, kept:true, bed:['stream', 'wet_floor']});
    expect(r.streams).toBeGreaterThan(0.8);
});

test('a stream has a pool in each cavern it runs through (at pools%: not its sinks\'), a basin full to the bed where it leaves, shallower toward its edge, the ground round it as high', async ({page}) => {
    // (A trickle, so its pools stand no higher than they're dug: see the next)
    await inCaverns(page, {junctionChance:0}, [{liquid:'water', generators:2, generatorRate:20, sinks:1, pools:100, poolSize:30}]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, T = m.tileGenerator, C = T.mapCells,
            top = (x, y) => C.terrain(x, y)?.top ?? 0,
            pools = [...T.water].filter(([, w]) => w.pool).map(([key]) => key.split(',').map(Number)),
            // (Its surface: its floor and how deep the water is, mm)
            surface = (x, y) => top(x, y) * 100 + C.terrain(x, y).mix.water / 1000,
            pool = new Set(pools.map(c => c.join()));
        return {
            pools:pools.length,
            // (Up to 400 mm, four steps, a step at least, full to one level, less what's
            // dried and more run in)
            full:pools.every(([x, y]) => C.terrain(x, y).mix.water > 99000 && C.terrain(x, y).mix.water < 420000) &&
                pools.every(([x, y]) => hc.hex.dirs.every(([dx, dy]) => !pool.has([x + dx, y + dy].join()) ||
                    Math.abs(surface(x + dx, y + dy) - surface(x, y)) < 5)),
            graded:pools.some(([x, y]) => C.terrain(x, y).mix.water < 350000) &&
                pools.some(([x, y]) => C.terrain(x, y).mix.water > 390000),
            rim:pools.every(([x, y]) => hc.hex.dirs.every(([dx, dy]) => {
                const [qx, qy] = [x + dx, y + dy];
                return !C.isOpen(qx, qy) || T.water.has(qx + ',' + qy) || top(qx, qy) * 100 >= surface(x, y) - 50;
            })),
            sinks:[...m.own(m.fixtures)].filter(f => f.subtype === 'drain').every(f => {
                const {x, y} = C.where(f);
                return !T.water.get(x + ',' + y)?.pool;
            })
        };
    });
    expect(r.pools).toBeGreaterThan(20);
    expect(r).toMatchObject({full:true, graded:true, rim:true, sinks:true});
});

test('a stream starts out running steadily: its bed and pools as full as what its springs put out needs, its sinks taking it all from the first, its bed wet all along', async ({page}) => {
    await inCaverns(page, {junctionChance:0}, [{liquid:'water', buffer:100000, generators:2, generatorRate:1000, sinks:1, pools:100, poolSize:30}]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, T = m.tileGenerator, C = T.mapCells,
            beds = [...T.water.keys()].map(k => k.split(',').map(Number)).filter(([x, y]) => C.isOpen(x, y)),
            buffer = () => m.buffers.get('stream_1').ml,
            bed = () => beds.reduce((sum, [x, y]) => sum + (C.terrain(x, y).mix?.water ?? 0), 0),
            wet = () => beds.filter(([x, y]) => (C.terrain(x, y).mix?.water ?? 0) >= 200).length,
            pools = [...T.water.values()].filter(w => w.pool),
            start = {bed:bed(), wet:wet()},
            // (What its sinks take less what its springs put out, the turn's: what else runs
            // into its buffer, from holes and drying, does so in the flow)
            net = [];
        let lowWet = Infinity;
        for (let i = 0; i < 100; i++) {
            const before = buffer();
            g.waterworksStep(g.liveMaps());
            net.push(buffer() - before);
            g.flowStep(g.liveMaps());
            lowWet = Math.min(lowWet, wet());
        }
        return {start, lowWet, end:{bed:bed()}, first:net.slice(0, 10).reduce((s, v) => s + v, 0),
            all:net.reduce((s, v) => s + v, 0),
            // (Its pools standing over their basins, at their outflow's level)
            deeper:pools.some(w => w.mix.water > 400000 + 1000)};
    });
    // (Its springs put out 2 L a turn: unfilled, its sinks took none of it for hundreds of
    // turns, and its buffer ran dry; its sink takes up to a quarter more than they put out)
    expect(r.first).toBeGreaterThan(-10 * 2000 * 0.3);
    expect(r.all).toBeGreaterThan(-100 * 2000 * 0.1);
    expect(Math.abs(r.end.bed - r.start.bed)).toBeLessThan(r.start.bed * 0.02);
    expect(r.lowWet).toBeGreaterThan(r.start.wet * 0.95);
    expect(r.deeper).toBe(true);
});

test('with bankSteps, a stream\'s banks step down to its bed and pools, its full carve that many cells in: no sheer drop', async ({page}) => {
    const drops = async bankSteps => {
        await inCaverns(page, {junctionChance:0}, [{liquid:'water', generators:1, sinks:1, width:100, carve:6, bankSteps,
            pools:100, poolSize:30, poolDepth:600}]);
        return page.evaluate(() => {
            const g = hc.app.game, T = g.gameMap.tileGenerator, C = T.mapCells,
                top = (x, y) => C.terrain(x, y)?.top ?? 0;
            // (The most a step from open ground by it down into it drops, steps; and the
            // deepest any of it is below that ground)
            let most = 0, deepest = 0;
            for (const [k, w] of T.water) {
                if (w.hole) continue;
                const [x, y] = k.split(',').map(Number);
                for (const [dx, dy] of hc.hex.dirs) {
                    const [qx, qy] = [x + dx, y + dy];
                    if (T.water.has(qx + ',' + qy) || !C.isOpen(qx, qy)) continue;
                    most = Math.max(most, top(qx, qy) - top(x, y));
                }
            }
            for (const [k, w] of T.water) {
                const [x, y] = k.split(',').map(Number);
                if (!w.hole && !w.pool) deepest = Math.max(deepest, T.reliefAt(x, y) - top(x, y));
            }
            return {most, deepest};
        });
    };
    const sheer = await drops(1), stepped = await drops(3);
    // (A carve of 6 steps: a sheer drop of at least that; stepped, 2 a cell, give or take
    // the ground's relief and the line's rounding; its middle still the whole carve down)
    expect(sheer.most).toBeGreaterThanOrEqual(6);
    expect(stepped.most).toBeLessThanOrEqual(4);
    expect(stepped.deepest).toBeGreaterThanOrEqual(5);
});

test('bridges are laid across a stream, bank to bank, resting on both, where walking round is far; none without bridgeCount; the same seed, the same', async ({page}) => {
    const lay = async bridgeCount => {
        await inCaverns(page, {junctionChance:0, bridgeCount, bridgeTable:{wooden_bridge:1, stone_bridge:1}},
            [{liquid:'water', generators:2, sinks:1, width:100}]);
        return page.evaluate(() => {
            const g = hc.app.game, m = g.gameMap, T = m.tileGenerator, C = T.mapCells,
                ramps = [...m.own(m.fixtures)].filter(f => g.fixtureType(f).ramp),
                rows = [], seen = new Set();
            for (const f of ramps) {
                if (seen.has(f)) continue;
                const chain = g.rampChain(f);
                chain.forEach(c => seen.add(c));
                const local = chain.map(c => C.where(c)),
                    // (Over water or a hole, each; its ends on open ground that isn't)
                    over = local.every(({x, y}) => C.isHole(x, y) || !!T.water.get(x + ',' + y));
                rows.push({n:chain.length, over, held:g.rampSupported(chain), kinds:[...new Set(chain.map(c => c.subtype))].length,
                    key:local.map(({x, y}) => x + ',' + y).join('|')});
            }
            return rows;
        });
    };
    const none = await lay(0), some = await lay(3), again = await lay(3);
    expect(none).toEqual([]);
    expect(some.length).toBeGreaterThan(0);
    expect(some.length).toBeLessThanOrEqual(3);
    for (const r of some) expect(r).toMatchObject({over:true, held:true, kinds:1});
    expect(again.map(r => r.key)).toEqual(some.map(r => r.key));
});

test('a frozen stream is laid still, its bed and pools its surfaces, with no springs, sinks or buffer', async ({page}) => {
    await inCaverns(page, {}, [{surface:'stream_frozen', poolSurface:'ice', generators:2, sinks:2, pools:100}]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, T = m.tileGenerator, C = T.mapCells,
            cells = [...T.water.keys()].map(k => k.split(',').map(Number)).filter(([x, y]) => C.isOpen(x, y)),
            mixes = new Set(cells.map(([x, y]) => JSON.stringify(C.terrain(x, y).mix)));
        return {
            mixes:[...mixes].sort(),
            // (Nothing on it runs)
            still:cells.every(([x, y]) => !g.world.settling.has(g.key(...C.at(x, y)))),
            works:[...m.own(m.fixtures)].filter(f => ['spring', 'drain'].includes(f.subtype)).length,
            buffers:m.buffers.size
        };
    });
    expect(r).toEqual({mixes:['{"ice":100000}', '{"ice":30000}'], still:true, works:0, buffers:0});
});

test('a stream keeps out of the start\'s and the places\' caverns if it can, and never has a spring or sink there; its tunnels never collapse or have doors', async ({page}) => {
    await inCaverns(page, {collapseChance:100, doorChance:100}, [{liquid:'water', generators:[2, 3], sinks:[1, 2]}],
        {places:{p:{cavern:'next', when:'size >= 500'}}});
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, T = m.tileGenerator, C = T.mapCells, n = T.network,
            place = T.placeOf('p'),
            avoided = ['0,0', place.site],
            siteOf = f => {
                const {x, y} = C.where(f);
                return n.order.find(k => {
                    const s = T.site(...k.split(',').map(Number)), c = hc.hex.cellAtWorld(s.wx, s.wy);
                    return c.x === x && c.y === y;
                });
            };
        return {
            works:[...m.own(m.fixtures)].filter(f => ['spring', 'drain'].includes(f.subtype)).map(siteOf)
                .every(k => k && !avoided.includes(k)),
            rubble:[...n.wetEdges].every(tk => [...T.tunnel(tk).plug].every(k => !C.isWall(...k.split(',').map(Number)) ||
                T.cavern(...tk.split('|')[0].split(',').map(Number)).has(k))),
            doors:[...n.wetEdges].every(tk => tk.split('|').every(end => T.doorway(tk, end) === null)),
            // (And some tunnel did collapse, and has a door)
            others:[...n.edges].some(tk => !n.wetEdges.has(tk) && [...T.tunnel(tk).plug].some(k => C.isWall(...k.split(',').map(Number))))
        };
    });
    expect(r).toEqual({works:true, rubble:true, doors:true, others:true});
});

test('a stream gone steady goes quiet: its cells stop running, its springs and drains stop, what they do done on paper, none made or lost; saved so; it wakes when liquid\'s poured on it or taken from it, or a spring\'s buffer runs short', async ({page}) => {
    await inCaverns(page, {junctionChance:0}, [{liquid:'water', buffer:100000, generators:2, generatorRate:1000, sinks:1, pools:100, poolSize:30}]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, w = g.world,
            step = (game = g) => {
                game.waterworksStep(game.liveMaps());
                game.flowStep(game.liveMaps());
            },
            water = (game = g) => {
                const gm = game.gameMap;
                return [...gm.own(gm.terrain)].reduce((s, t) => s + (t.mix?.water ?? 0), 0) +
                    [...gm.buffers.values()].reduce((s, b) => s + b.ml, 0);
            };
        let turns = 0;
        while (!w.quiet.size && turns < 3000) {
            step();
            turns++;
        }
        const [q] = w.quiet,
            cells = [...q.cells],
            springs = q.works.filter(k => w.fixtures.get(k)?.subtype === 'spring'),
            // (Its springs' cells among them, so they put nothing out)
            records = cells.map(k => w.terrain.get(k)),
            currents = new Map(w.currents),
            before = water();
        for (let i = 0; i < 50; i++) step();
        const quiet = {
            settling:cells.some(k => w.settling.has(k)),
            unchanged:cells.every((k, i) => w.terrain.get(k) === records[i]),
            springsOn:springs.every(k => q.cells.has(k)),
            // (What ran through it as it was: see World.currents)
            currents:cells.some(k => w.currents.has(k)) && cells.every(k => w.currents.get(k) === currents.get(k)),
            // (What its springs and sinks do on paper, and drying elsewhere: none made or lost)
            kept:Math.abs(water() - before) < 1
        };
        // A save carries on with it
        const saved = JSON.stringify(g.exportToObj()),
            load = () => {
                const copy = new hc.Game();
                copy.importFromObj(JSON.parse(saved));
                return copy;
            },
            copy = load(),
            [cq] = copy.world.quiet;
        const save = !!cq && [...cq.cells].sort().join() === cells.sort().join() &&
            cq.works.sort().join() === [...q.works].sort().join() && JSON.stringify(cq.net) === JSON.stringify(q.net) &&
            cells.every(k => copy.world.quietAt.get(k) === cq) &&
            cells.every(k => copy.world.currents.get(k)?.join() === w.currents.get(k)?.map(v => Math.round(v * 1000) / 1000).join());
        // Poured on, it wakes, all of it; drunk from, too; and with a spring's buffer short
        const [x, y] = hc.keyCell(cells[0]);
        g.addToMix(x, y, {water:100});
        const poured = !w.quiet.size && cells.every(k => w.settling.has(k)) && !w.quietAt.size;
        copy.takeFluids(x, y, 100);
        const drunk = !copy.world.quiet.size && cells.every(k => copy.world.settling.has(k));
        const short = load();
        short.gameMap.buffers.get(short.world.fixtures.get(springs[0]).buffer).ml = 0;
        step(short);
        return {turns, springs:springs.length, quiet, save, poured, drunk, short:!short.world.quiet.size};
    });
    expect(r.turns).toBeLessThan(3000);
    expect(r.springs).toBeGreaterThan(0);
    expect(r).toMatchObject({quiet:{settling:false, unchanged:true, springsOn:true, currents:true, kept:true}, save:true,
        poured:true, drunk:true, short:true});
});

test('the same seed lays the same streams; a save carries on with them, its bed and buffer', async ({page}) => {
    const streams = [{liquid:'water', generators:[1, 3], sinks:[1, 2], sinkKinds:['chasm']}],
        laid = () => page.evaluate(() => {
            const T = hc.app.game.gameMap.tileGenerator;
            return {wet:[...T.network.wetEdges].sort(), cells:[...T.water.keys()].sort()};
        });
    await inCaverns(page, {}, streams, {seed:11});
    const a = await laid();
    await inCaverns(page, {}, streams, {seed:11});
    expect(await laid()).toEqual(a);
    expect(a.wet.length).toBeGreaterThan(1);
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = g.gameMap, T = m.tileGenerator,
            copy = new hc.Game();
        m.buffers.get('stream_1').ml = 1234;
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const cm = copy.gameMap, beds = () => [...cm.own(cm.terrain)].filter(r => r.bed).length;
        return {
            wet:[...cm.tileGenerator.network.wetEdges].sort().join() === [...T.network.wetEdges].sort().join(),
            buffer:cm.buffers.get('stream_1'),
            beds:beds() === [...m.own(m.terrain)].filter(r => r.bed).length && beds() > 0,
            // (Its bed's and its chasm's records name it, so what dries there or falls in
            // goes back to its buffer, saved so)
            named:[...cm.own(cm.terrain)].filter(r => r.bed || r.surface === 'chasm' && r.stream)
                .map(r => r.stream).filter((s, i, all) => all.indexOf(s) === i),
            // (Its sinks that are holes)
            chasm:[...T.water].filter(([, w]) => w.hole).map(([k]) => cm.mapCells.terrain(...k.split(',').map(Number)))
                .map(t => [t?.surface, t?.stream])
        };
    });
    expect(r).toMatchObject({wet:true, buffer:{fluid:'water', ml:1234}, beds:true, named:['stream_1']});
    expect(r.chasm.length).toBeGreaterThan(0);
    expect(r.chasm.every(c => c.join() === 'chasm,stream_1')).toBe(true);
});

test('the Caverns and Lower Caverns have a stream of water, the Ice Caverns two frozen ones; the old random streams are gone', async ({page}) => {
    const r = await page.evaluate(() => Promise.all(['caverns_1', 'caverns_2', 'ice_caverns_1'].map(id => new Promise(ok => {
        hc.maps.loadMap(id, m => ok([m.tileGenerator.streams.map(s => s.liquid ?? s.surface), 'streamChance' in m.tileGenerator.attrs]));
    }))));
    expect(r).toEqual([[['water'], false], [['water'], false], [['stream_frozen', 'stream_frozen'], false]]);
});
