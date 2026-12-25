import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  The elemental caves' temples (Maynard, 12-24: "Create a few larger variants of the temple so
    each has its own unique look"): three plans (data/layouts/temple_court, _steps, _great), one
    for each of a cave's three maps, dressed by its map (see LayoutKit.dress) in its cave's
    stone; each with an altar, its god's, opening onto the undercroft's; and in every one of the
    Caves' maps, a quest to find its altar and sanctify it. */
const CAVES = ['ice_caverns', 'fire_caverns', 'crystal_caverns', 'wind_caverns'], MAIN = ['caverns', 'basalt_caverns', 'obsidian_passages', 'eolian_caves'],
    STONE = {ice_caverns:'blue_marble', fire_caverns:'black_marble', crystal_caverns:'violet_marble', wind_caverns:'gold_marble'},
    PLANS = ['temple_court', 'temple_steps', 'temple_great'],
    maps = caves => caves.flatMap(c => [1, 2, 3].map(n => `${c}_${n}`)),
    file = id => readData(`gamemap/${id}.json5`, {real:true}),
    SEEDS = (process.env.SEEDS ?? '2,9').split(',').map(Number);

test('each of the Caves\' twenty-four maps has an altar, a god\'s no other has, that opens onto the undercroft\'s of the same god, and that onto it; and a quest to find it, then sanctify it', () => {
    const under = file('undercroft').fixtures.filter(f => f.fixture === 'altar'), gods = [];
    for (const id of maps([...MAIN, ...CAVES])) {
        const map = file(id), altars = map.fixtures.filter(f => f.fixture === 'altar'), [altar] = altars,
            back = under.find(f => f.at.place === altar.to.place);
        expect([id, altars.length, altar.to.map, back?.god, back?.sanctified, back?.to]).toEqual([id, 1, 'undercroft', altar.god, true, {map:id, place:altar.at.place}]);
        gods.push(altar.god);
        const find = map.goals.find(g => g.id === 'find_altar'), bless = map.goals.find(g => g.after === 'find_altar.succeeded');
        expect([id, find?.expression, bless?.expression]).toEqual([id, 'altarsFound >= 1', 'bloodOffered >= 50']);
        expect(bless.xp).toBeGreaterThan(find.xp);
    }
    expect(new Set(gods).size).toBe(24);
    expect(under.length).toBe(24);
    // (No two temples alike)
    const looks = maps(CAVES).map(id => {
        const {layout, legend} = file(id).tileGenerator.places.temple;
        return JSON.stringify([layout, legend]);
    });
    expect(new Set(looks).size).toBe(12);
    expect(maps(CAVES).map(id => file(id).tileGenerator.places.temple.layout)).toEqual(CAVES.flatMap(() => PLANS));
});

test('a layout dressed: an entry goes over the layout\'s own, key by key; what a cell\'s of puts out what it was of; a new fixture isn\'t filled as the old was; the layout itself is as it was', async ({page}) => {
    const warnings = [];
    page.on('console', m => m.type() === 'warning' && /Test/.test(m.text()) && warnings.push(m.text()));
    await startGame(page);
    const r = await page.evaluate(() => {
        const kit = hc.layoutKit, plain = kit.parseLayout({rows:['P w c .'], legend:{
                P:{wall:'marble_wall'}, w:{solid:'marble_wall', surface:'pool', height:-0.6}, c:{fixture:'chest', contents:['dagger'], locked:true}, '.':{height:0.3, entrance:true}
            }}, 'Test plain', true),
            keys = l => Object.fromEntries(Object.entries(l.legend).map(([ch, e]) => [ch, Object.fromEntries(Object.entries(e).filter(([k]) => k !== 'chance' && k !== 'contents'))])),
            was = JSON.stringify(plain),
            dressed = kit.dress(plain, {P:{solid:'ice_wall', fixture:'ice_spike'}, w:{hole:'chasm'}, c:{fixture:'cabinet'}, '.':{solid:'ice_wall'}}, 'Test');
        return {
            dressed:keys(dressed), contents:[!!plain.legend.c.contents, !!dressed.legend.c.contents], same:JSON.stringify(plain) === was,
            wall:keys(kit.dress(plain, {'.':{wall:'ice_wall', entrance:false}}, 'Test')).at?.('.') ?? keys(kit.dress(plain, {w:{wall:'ice_wall'}}, 'Test')).w,
            bad:kit.dress(plain, 5, 'Test')
        };
    });
    expect(r).toEqual({
        dressed:{P:{solid:'ice_wall', fixture:'ice_spike'}, w:{solid:'marble_wall', hole:'chasm', height:-0.6}, c:{fixture:'cabinet', locked:true}, '.':{solid:'ice_wall', height:0.3, entrance:true}},
        contents:[true, false], same:true, wall:{wall:'ice_wall', height:-0.6}, bad:null
    });
    expect(warnings.filter(w => /legend should be/.test(w)).length).toBe(1);
});

for (const id of maps(CAVES)) {
    test(`${id}: its temple, whatever the seed: of its own stone, its altar (and hoard) reached from the start; what's in its moat stays in it; its keepers come when it's seen`, async ({page}) => {
        test.setTimeout(120000);
        const warned = [];
        page.on('console', m => m.type() === 'warning' && /temple|layout|left out/.test(m.text()) && warned.push(m.text()));
        await startGame(page, {realData:true});
        const rows = await page.evaluate(([id, seeds]) => new Promise(done => hc.maps.loadMap(id, m => done(seeds.map(seed => {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game, map = g.gameMap, tg = map.tileGenerator, c = g.getPlayerCore(), [ox, oy] = map.origin,
                cells = tg.layoutCells.get('temple') ?? [], at = (x, y) => [x + ox, y + oy],
                hot = () => cells.filter(([x, y, e]) => {
                    const mix = g.mixAt(...at(x, y));
                    return !e.surface && (mix?.lava > 5 || mix?.vitriol > 5);
                }).length,
                seen = new Set([g.key(c.x, c.y)]), queue = [[c.x, c.y]];
            for (const [ax, ay] of queue) {
                for (const [x, y] of g.neighbors(ax, ay)) {
                    const k = g.key(x, y), there = map.fixtures.get(k);
                    // (Through a door, or what can be broken; not by an updraft)
                    if (seen.has(k) || g.liftAt(x, y) || !(g.isOpen(x, y) || there?.hp)) continue;
                    seen.add(k);
                    queue.push([x, y]);
                }
            }
            const reached = p => (q => !!q && g.neighbors(q.x, q.y).some(([x, y]) => seen.has(g.key(x, y))))(map.placeOf(p)),
                altar = map.placeOf('temple/altar'), f = altar && map.fixtures.get(g.key(altar.x, altar.y)),
                walls = new Set(cells.filter(([, , e]) => e.wall).map(([x, y]) => g.terrainAt(...at(x, y))?.solid)),
                keepers = () => [...g.pieces.values()].filter(p => p.owner !== 'player' && p.leash).length;
            const out = {
                cells:cells.length, altar:[f?.subtype, !!f?.god, f?.to?.map, !!f?.state?.sanctified], reached:[reached('temple/altar'), !/_3$/.test(id) || reached('temple/hoard')],
                hoard:!/_3$/.test(id) || (q => map.fixtures.get(g.key(q.x, q.y))?.subtype === 'ornate_chest')(map.placeOf('temple/hoard')),
                walls:[...walls], hot:hot(), moat:cells.filter(([x, y, e]) => e.surface && (g.mixAt(...at(x, y))?.lava ?? g.mixAt(...at(x, y))?.vitriol ?? 1000) > 500).length === cells.filter(([, , e]) => e.surface).length
            };
            // (Stood by its altar, its keepers are there)
            const [sx, sy] = g.neighbors(altar.x, altar.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y));
            g.applyMoves(c, [[c.id, sx, sy]], true);
            const before = keepers();
            tg.woken.delete('temple');
            tg.wakeLayouts();
            out.keepers = keepers() - before;
            for (let i = 0; i < 25; i++) g.flowStep([map]);
            out.later = hot();
            return out;
        })))), [id, SEEDS]);
        const cave = id.slice(0, -2);
        for (const row of rows) {
            expect(row).toMatchObject({altar:['altar', true, 'undercroft', false], reached:[true, true], hoard:true, walls:[STONE[cave] + '_wall'], moat:true, hot:0, later:0});
            expect(row.cells).toBeGreaterThan(280);
            expect(row.keepers).toBeGreaterThan(1);
        }
        expect(warned).toEqual([]);
    });
}
