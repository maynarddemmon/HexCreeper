// Kryzaroth's altar in the Caverns (Maynard, 1-1): an altar that wants a fire as well as blood
// (js/hc/model/tile/Fixtures.js: altarWants, tendAltars), in a cave with a hidden way in (data/
// layouts/pale_flame_cave.json5), a trail of chalk marks leading to it (js/hc/model/Trails.js),
// and a cache under its floor that comes to light once it's sanctified.
/* global g, c */

import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, readData} from './helpers.mjs';

// A game in the Caverns, by seed, the enemies gone: window.g, c (your core), cave (its places:
// door, bowl, cache) and stand(x, y), which puts your core there
const inCaverns = (page, seed) => page.evaluate(seed => new Promise(done => hc.maps.loadMap('caverns_2', m => {
    hc.app.startMap(m, seed, null);
    const g = window.g = hc.app.game, c = window.c = g.getPlayerCore();
    for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
    window.cave = Object.fromEntries(['door', 'bowl', 'cache'].map(name => [name, g.gameMap.placeOf('altar/' + name)]));
    window.stand = (x, y) => {
        g.world.board.delete(g.key(c.x, c.y));
        [c.x, c.y] = [x, y];
        g.world.board.set(g.key(x, y), c.id);
        g.piecesMoved();
        c.ap = 900;
    };
    done();
})), seed);

test('an altar that wants a fire: blood alone leaves it cold, and says so; with something lit in it, or a fire, it\'s sanctified as the turn ends', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await putFixture(page, 1, 0, 'flame_altar', {god:'kryzaroth'});
    await putFixture(page, -1, 0, 'flame_altar', {god:'kryzaroth'});
    await putFixture(page, 0, 2, 'altar', {god:'kryzaroth'});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), [a, b, plain] = [[1, 0], [-1, 0], [0, 2]].map(([x, y]) => g.fixtureAt(x, y)), out = {},
            logged = [], log = g.logCombat;
        g.logCombat = function(e) {logged.push(e.kind); return log.call(this, e);};
        out.way = [g.fixtureBlocks(1, 0), g.fixtureBlocks(0, 2)];
        out.wants = [g.altarWants(a), g.altarWants(plain)];
        g.offerAt(1, 0, {blood:30});
        out.some = g.altarWants(a);
        g.offerAt(1, 0, {blood:30});
        out.cold = [g.altarWants(a), a.state.sanctified, logged.includes('wants-fire')];
        g.offerAt(0, 2, {blood:60});
        out.plain = plain.state.sanctified;
        // A burning torch laid in it
        g.addItem(g.groundAt(1, 0, true), g.makeItem('burning_torch'), true);
        out.lit = [g.altarWants(a), a.state.sanctified];
        c.ap = 900;
        g.playerWait();
        out.torch = [a.state.sanctified, logged.filter(k => k === 'sanctified').length];
        // The other: three wood scraps burning in it, then the blood
        g.addItem(g.groundAt(-1, 0, true), g.makeItem('wood_scraps', 3), true);
        g.kindle(-1, 0, hc.solids.getMaterial('pinewood').burns);
        for (let i = 0; i < 3; i++) g.playerWait();
        out.fire = g.fireOn(-1, 0) >= hc.fixtures.get('flame_altar').portal.fire;
        g.offerAt(-1, 0, {blood:50});
        out.scraps = b.state.sanctified;
        return out;
    });
    expect(r).toEqual({
        way:[false, true], wants:['offering', 'offering'], some:'offering', cold:['fire', false, true], plain:true,
        lit:[null, false], torch:[true, 2], fire:true, scraps:true
    });
});

for (const seed of [2, 7]) {
    test(`the Caverns' altar is Kryzaroth's, a bowl in a cave whose way in looks like rock; chalk marks lead to it from the ways in (seed ${seed})`, async ({page}) => {
        await startGame(page, {realData:true});
        await inCaverns(page, seed);
        const r = await page.evaluate(() => {
            const {door, bowl, cache} = window.cave, map = g.gameMap, altar = map.fixtures.get(g.key(bowl.x, bowl.y)),
                marks = [...map.own(map.fixtures)].filter(f => f.subtype === 'chalk_mark'),
                mouth = g.neighbors(door.x, door.y).map(([x, y]) => ({x, y})).filter(q => g.isOpen(q.x, q.y)),
                far = g.distanceField(mouth, 400, true), of = f => Math.round(far.get(g.key(f.x, f.y))),
                last = marks.find(f => g.cellDist(f, door) === 1), [dx, dy] = hc.hex.dirs[last?.facing ?? 0],
                // (Each but the last points at a cell nearer the cave than its own)
                on = marks.filter(f => f !== last).map(f => {
                    const [ux, uy] = hc.hex.dirs[f.facing];
                    return far.get(g.key(f.x + ux, f.y + uy)) < far.get(g.key(f.x, f.y));
                });
            return {
                altar:[altar?.subtype, altar?.god, altar?.state.sanctified, altar?.to], wall:[g.isWall(door.x, door.y), !!g.secretAt(door.x, door.y)],
                cache:[!!g.secretAt(cache.x, cache.y), map.fixtures.has(g.key(cache.x, cache.y))],
                marks:marks.length, far:marks.map(of).sort((a, b) => a - b), last:!!last && last.x + dx === door.x && last.y + dy === door.y,
                on:on.filter(Boolean).length / Math.max(1, on.length), runes:new Set(marks.map(f => f.rune % 8)).size, ways:new Set(marks.map(f => f.facing)).size, flat:marks.every(f => !g.fixtureBlocks(f.x, f.y))
            };
        });
        expect(r).toMatchObject({
            altar:['flame_altar', 'kryzaroth', false, {map:'undercroft', place:'altar_caverns_2'}], wall:[true, true], cache:[true, false], last:true, flat:true
        });
        expect(r.marks).toBeGreaterThanOrEqual(4);
        expect(r.marks).toBeLessThanOrEqual(8);
        // (Each a rune of its own, Maynard, 1-1; and not all pointing one way)
        expect(r.runes).toBe(r.marks);
        expect(r.ways).toBeGreaterThan(1);
        // (The last at the mouth, the rest about 30 steps apart on the way there, some on ways that join)
        expect(r.far[0]).toBeLessThanOrEqual(1);
        expect(r.far[1]).toBeGreaterThan(24);
        expect(r.far.at(-1)).toBeGreaterThan(55);
        expect(r.on).toBeGreaterThan(0.6);
    });
}

test('the way in is found by searching at the mouth; the cache under the floor by nothing, till the altar\'s sanctified: a claw dagger, and a scroll', async ({page}) => {
    await startGame(page, {realData:true});
    await inCaverns(page, 2);
    const r = await page.evaluate(() => {
        const {door, bowl, cache} = window.cave, out = {}, altar = g.gameMap.fixtures.get(g.key(bowl.x, bowl.y)),
            mouth = g.neighbors(door.x, door.y).map(([x, y]) => ({x, y})).find(q => g.isOpen(q.x, q.y) && g.cellDist(q, bowl) > 2),
            roll = g.combatRoll;
        window.stand(mouth.x, mouth.y);
        g.combatRoll = () => 0.001;
        out.searched = [g.playerSearch(c), g.isWall(door.x, door.y), !!g.secretAt(door.x, door.y)];
        // In it, next to the cache: searching finds nothing
        const by = g.neighbors(cache.x, cache.y).map(([x, y]) => ({x, y})).find(q => g.isOpen(q.x, q.y) && g.cellDist(q, bowl) === 1);
        window.stand(by.x, by.y);
        c.ap = 900;
        g.playerSearch(c);
        out.hidden = !!g.secretAt(cache.x, cache.y);
        g.combatRoll = roll;
        // Blood, and a torch in the bowl
        g.offerAt(bowl.x, bowl.y, {blood:50});
        g.addItem(g.groundAt(bowl.x, bowl.y, true), g.makeItem('burning_torch'), true);
        c.ap = 900;
        g.playerWait();
        const chest = g.gameMap.fixtures.get(g.key(cache.x, cache.y));
        out.after = [altar.state.sanctified, !!g.secretAt(cache.x, cache.y), chest?.subtype, chest?.state.locked, chest?.inventory.items.map(i => i.kind).sort()];
        // Prayed at, it opens, and a step into the bowl goes through to the undercroft
        c.ap = 900;
        g.playerPray(c, 'kryzaroth');
        c.ap = 900;
        out.through = [altar.state.open, g.playerAct(c, bowl.x, bowl.y), c.mapId];
        return out;
    });
    expect(r).toEqual({
        searched:[true, false, false], hidden:true, after:[true, false, 'cache', false, ['ashurakai_notes', 'claw_dagger']],
        through:[true, true, 'undercroft']
    });
});

test('the claw dagger is a better dagger, and not metal; Kryzaroth is a god to pray to; the undercroft\'s altar for the Caverns is his', () => {
    const {items} = readData('items.json5', {real:true}), {gods} = readData('gods.json5', {real:true}),
        {materials} = readData('environs.json5', {real:true}), under = readData('gamemap/undercroft.json5', {real:true}).fixtures;
    expect(items.claw_dagger.equip.damage.piercing[1]).toBeGreaterThan(items.dagger.equip.damage.piercing[1]);
    expect(items.claw_dagger.equip.penetration.PHYSICAL).toBeGreaterThan(items.dagger.equip.penetration.PHYSICAL);
    expect(!!materials[items.claw_dagger.material].metal).toBe(false);
    expect([gods.kryzaroth.name, !!gods.kryzaroth.description]).toEqual(['Kryzaroth', true]);
    expect(under.find(f => f.at.place === 'altar_caverns_2')).toMatchObject({god:'kryzaroth', sanctified:true, to:{map:'caverns_2', place:'altar/bowl'}});
});
