/* global g */
import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  What lights the caves from the start, and the torches of those that live there (Maynard, 12-30;
    see js/hc/model/CaveLights.js), with the game's own data. */

// In the page: map id made whole, a game in it with seed
const load = (page, id, seed) => page.evaluate(([id, seed]) => new Promise(ok => hc.maps.loadMap(id, def => {
    const g = window.g = hc.app.game;
    Object.assign(g, {mapDef:def, mapDefs:def.linked ?? {}, seed, character:null});
    g.reset();
    window.c = g.getPlayerCore();
    ok();
})), [id, seed]);

for (const id of ['caverns_1', 'caverns_2', 'caverns_3']) {
    test(`${id}: lichen on the first two levels, torches on the walls, braziers where there's room, shutting no way; most of it still dark, whatever the seed`, async ({page}) => {
        await startGame(page, {realData:true});
        const lights = readData(`gamemap/${id}.json5`, {real:true}).lights;
        expect('glowing_lichen' in lights).toBe(id !== 'caverns_3'); // (Maynard: the first two)
        for (const seed of [1, 2, 3, 4]) {
            await load(page, id, seed);
            const r = await page.evaluate(() => {

                const m = g.gameMap, all = [...m.own(m.fixtures)], of = kind => all.filter(f => f.subtype === kind), walk = m._walkable,
                    again = new Set(g.distanceField([{x:m.origin[0], y:m.origin[1]}], 400).keys()), lit = g._lightsOf(m).at;
                return {
                    lichen:of('glowing_lichen').length, torches:of('wall_torch').length, braziers:of('brazier').filter(f => g.neighbors(f.x, f.y).every(([x, y]) => !g.isWall(x, y))).length,
                    walls:of('wall_torch').every(f => {
                        const [dx, dy] = hc.hex.dirs[f.facing];
                        return g.isWall(f.x + dx, f.y + dy) && !g.fixtureBlocks(f.x, f.y);
                    }),
                    shut:walk.filter(([x, y]) => !g.fixtureBlocks(x, y) && !again.has(g.key(x, y))).length,
                    share:walk.filter(([x, y]) => lit.has(g.key(x, y))).length / walk.length
                };
            });
            expect([seed, r.lichen > 5, r.torches > 1, r.braziers > 0, r.walls, r.shut]).toEqual([seed, id !== 'caverns_3', true, true, true, 0]);
            expect(r.share).toBeLessThan(0.45);
        }
    });
}

test('no light, nor what eats ore, is put on floor that does something: a slide, an elevator, its plate, or what hides something', async ({page}) => {
    await startGame(page, {realData:true});
    await load(page, 'caverns_3', 3);
    const r = await page.evaluate(() => {
        const m = g.gameMap, {terrain} = m, all = m._walkable, own = new Map();
        // (One cell in five of it so, each in one of the ways)
        all.forEach(([x, y], i) => {
            const k = g.key(x, y), t = g.terrainAt(x, y), way = i / 5 % 4;
            g.gameMap.fixtures.delete(k);
            if (i % 5 || g.world.board.has(k) || !g.isOpen(x, y)) return;
            own.set(k, way);
            if (way === 3) g.hideCell(x, y, {}); else terrain.set(k, g.makeTerrain(x, y, {...t, ...[{slide:3}, {elevator:'x'}, {plate:'x'}][way]}));
        });
        const before = new Set(m.fixtures.keys()), n = g.layLights(m), nests = g.placeNests(m), laid = [...m.fixtures.keys()].filter(k => !before.has(k));
        return {some:n > 1, nests:nests.length, laid:laid.length === n + nests.length, on:laid.filter(k => own.has(k)).length, ways:new Set(own.values()).size};
    });
    expect(r).toEqual({some:true, nests:expect.any(Number), laid:true, on:0, ways:4});
});

test('a band of goblins or orcs comes into the dark with a torch among them, that they never let burn out, and that goes out as its bearer falls; kobolds have none, nor goblins by day', async ({page}) => {
    await startGame(page, {realData:true});
    await load(page, 'caverns_2', 2);
    const r = await page.evaluate(() => {
        const m = g.gameMap, c = g.getPlayerCore(), out = {}, free = m._walkable.filter(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y) && hc.hexDist({x, y}, c) > 25),
            come = id => m.spawnGenerator.spawnGroup(id, [...free].map(([x, y]) => [x - m.origin[0], y - m.origin[1]]).reverse()),
            lit = band => band.filter(e => g.lightOf(e)).length;
        for (const id of ['goblin', 'goblin_trio', 'goblin_archer', 'goblin_bomber', 'hobgoblin', 'hobgoblin_pikeman', 'orc', 'kobold_pack']) {
            const n = Array.from({length:4}, () => {
                const band = come(id), k = lit(band);
                for (const e of band) g.removePiece(e);
                return k;
            });
            out[id] = n;
        }
        const [e] = come('goblin'), torch = g.wornItems(e).find(it => g.isLit(it));
        for (let i = 0; i < 3; i++) g.decayItem(torch, g.itemKind(torch).decay);
        out.kept = !!g.lightOf(e) && g.decayTurnsLeft(torch) === 400;
        const {x, y} = e;
        g.damage(e, 1000, c);
        const left = [];
        const look = it => {
            left.push(it.kind);
            for (const i of it.inventory?.items ?? []) look(i);
        };
        for (const it of g.groundAt(x, y).inventory.items) look(it);
        out.fallen = [g.pieces.has(e.id), left.includes('torch'), left.includes('burning_torch')];
        m.light = 1;
        out.day = lit(come('goblin_trio'));
        return out;
    });
    for (const id of ['goblin', 'goblin_trio', 'goblin_bomber', 'hobgoblin', 'orc']) expect([id, r[id]]).toEqual([id, [1, 1, 1, 1]]);
    // (Alone, with a weapon that takes both hands, none)
    expect([r.goblin_archer, r.hobgoblin_pikeman]).toEqual(Array(2).fill([0, 0, 0, 0]));
    expect(r.kobold_pack).toEqual([0, 0, 0, 0]);
    expect([r.kept, r.fallen, r.day]).toEqual([true, [false, true, false], 0]);
});

test('a torch on a wall can be put out, and lit again: its light goes, and comes back', async ({page}) => {
    await startGame(page, {realData:true});
    await load(page, 'caverns_1', 1);
    const r = await page.evaluate(() => {
        const f = [...g.gameMap.own(g.gameMap.fixtures)].find(q => q.subtype === 'wall_torch'), light = () => g.lightAt(f.x, f.y) > 0.6, out = [light()];
        for (const name of ['put_out', 'light']) {
            g.actOnFixture(f, name);
            out.push(light());
        }
        return out;
    });
    expect(r).toEqual([true, false, true]);
});
