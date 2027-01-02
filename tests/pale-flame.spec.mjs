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

// ---- Tibbs's part in it (Maynard, 1-1; data/people/tibb.json5, data/quests/start.json5) ----

// Tibbs, put next to your core in the Caverns (the village isn't in play there), his
// conversation where it's left once the shard's back: window.tibb
const withTibb = page => page.evaluate(() => {
    const at = g.neighbors(c.x, c.y).map(([x, y]) => ({x, y})).find(q => g.isOpen(q.x, q.y) && !g.pieceAt(q.x, q.y)),
        q = window.tibb = g.addPerson(at.x, at.y, {name:'Tibb', species:'halfling', backgrounds:['thief'], level:1});
    q.persona = 'tibb';
    Object.assign(g._talkOf('tibb'), {node:'returned', been:{returned:1}});
});

test('Tibbs tells of the cave he saw, and comes to show you, whatever your level; home again, he comes for the asking once he has the claw', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
        hc.app.startMap(m, 5, null);
        const g = hc.app.game, c = g.getPlayerCore(), q = g.personaPiece('tibb'), out = {}, node = id => g.questNodes[id]?.active ?? false;
        Object.assign(g._talkOf('tibb'), {node:'returned', been:{returned:1}});
        const near = g.neighbors(q.x, q.y).map(([x, y]) => ({x, y})).find(at => g.isOpen(at.x, at.y) && !g.pieceAt(at.x, at.y));
        g.world.board.delete(g.key(c.x, c.y));
        [c.x, c.y] = [near.x, near.y];
        g.world.board.set(g.key(c.x, c.y), c.id);
        g.piecesMoved();
        out.before = [g.followersMost(), node('pale_flame'), node('find_pale_flame')];
        g.playerTalk(c, q);
        window.sayTo('tibb', 'vision');
        window.sayTo('tibb', 'lizard');
        window.sayTo('tibb', 'way_out');
        out.told = [g.scratch.claw_told, node('find_pale_flame'), window.ways('tibb')];
        out.came = [window.sayTo('tibb', 'along').over, q.owner, g.talks.tibb.scratch.guide, g.talks.tibb.node, g.followers().length];
        // Sent home where he's from: for hire again, where he stands
        out.home = [g.sendHome(q), q.owner, q.leaving === undefined, g.talks.tibb.joined];
        // With the claw his, and room for him: he comes for the asking
        g.scratch.claw_given = true;
        g.talks.tibb.node = 'gone_home';
        out.noRoom = window.wayTo('tibb', 'join').why !== null;
        g.raiseLevel(c, 7);
        c.ap = 900;
        out.asked = [window.wayTo('tibb', 'join').why, window.sayTo('tibb', 'join').over, q.owner, g.talks.tibb.node];
        done(out);
    })));
    expect(r).toEqual({
        before:[0, true, false], told:[true, true, ['along', 'meet']], came:[true, 'player', true, 'guiding', 1],
        home:[true, 'person', true, false], noRoom:true, asked:[null, true, 'player', 'joined']
    });
});

test('with Tibbs along the way in is found on sight; given the claw he thinks the better of you, and goes home by himself: gone, once he\'s out of sight', async ({page}) => {
    await startGame(page, {realData:true});
    await inCaverns(page, 2);
    const r = await page.evaluate(() => {
        const {door, bowl} = window.cave, out = {}, node = id => g.questNodes[id]?.active ?? false,
            mouth = g.neighbors(door.x, door.y).map(([x, y]) => ({x, y})).find(q => g.isOpen(q.x, q.y) && g.cellDist(q, bowl) > 2),
            back = [c.x, c.y];
        // Alone, at the mouth: it's rock
        window.stand(mouth.x, mouth.y);
        g.playerWait();
        out.alone = [!!g.secretAt(door.x, door.y), node('wake_pale_flame')];
        window.stand(...back);
        return out;
    });
    expect(r.alone).toEqual([true, false]);
    await withTibb(page);
    const s = await page.evaluate(() => {
        const {door, bowl} = window.cave, q = window.tibb, out = {}, node = id => g.questNodes[id]?.active ?? false,
            mouth = g.neighbors(door.x, door.y).map(([x, y]) => ({x, y})).find(at => g.isOpen(at.x, at.y) && g.cellDist(at, bowl) > 2);
        g.scratch.claw_told = true;
        out.along = [g.playerBring(c, q, true), q.owner, g.followers().length > g.followersMost()];
        g._talkOf('tibb').scratch.guide = true; // (as when what's said brings him: see tibb.json5)
        window.stand(mouth.x, mouth.y);
        c.ap = 900;
        g.playerWait();
        g.settleQuests();
        out.found = [!!g.secretAt(door.x, door.y), node('wake_pale_flame')];
        // The altar woken: the vision, the lore, and another altar bound
        g.offerAt(bowl.x, bowl.y, {blood:50});
        g.addItem(g.groundAt(bowl.x, bowl.y, true), g.makeItem('burning_torch'), true);
        c.ap = 900;
        g.playerWait();
        out.woken = [node('take_claw'), g.questNodes.pale_flame_sanctified.count, g.scratch.altars_bound, g.loreKnown().some(l => l.id === 'kryzaroth'),
            g.prompts.some(p => p.kind === 'message')];
        g.prompts.length = 0;
        // The claw and the scroll in hand: Tibbs's asked for his answer
        g.addItem(c, g.makeItem('claw_dagger'));
        g.addItem(c, g.makeItem('ashurakai_notes'));
        g.settleQuests();
        out.taken = [node('claw_choice'), g.questNodes.notes_read.count, g.prompts.map(p => p.kind + (p.person ?? '')), g.loreKnown().filter(l => ['claw', 'ashurakai', 'ur_daresh'].includes(l.id)).length];
        g.prompts.length = 0;
        // (He's wherever he got to: next to your core, for this)
        const by = g.neighbors(c.x, c.y).map(([x, y]) => ({x, y})).find(at => g.isOpen(at.x, at.y) && !g.pieceAt(at.x, at.y));
        g.world.board.delete(g.key(q.x, q.y));
        [q.x, q.y] = [by.x, by.y];
        g.world.board.set(g.key(q.x, q.y), q.id);
        g.piecesMoved();
        g.playerTalk(c, q);
        out.asks = [g.talks.tibb.node, window.ways('tibb')];
        window.sayTo('tibb', 'claw_given');
        out.given = [g.countOf(c, 'claw_dagger'), g.scratch.claw_given, g.scratch.claw_kept, g.talks.tibb.attitude, g.questNodes.claw_given.count, window.ways('tibb')];
        out.goes = [window.sayTo('tibb', 'leave').over, q.owner, q.leaving === g.turn, g.talks.tibb.node];
        return out;
    });
    expect(s).toEqual({
        along:[true, 'player', true], found:[false, true], woken:[true, 1, 1, true, true],
        taken:[true, 1, ['talktibb', 'message'], 3], asks:['claw', ['claw_given', 'leave', 'close']],
        given:[0, true, false, 6, 1, ['leave']], goes:[true, 'person', true, 'gone_home']
    });
    // Seen, he walks off; out of sight, he's gone (home, once the village is in play)
    const t = await page.evaluate(() => {
        const q = window.tibb, was = [q.x, q.y], see = g.canSee, out = {}, {bowl, cache} = window.cave,
            // (Out of his way: he doesn't push past, and waits)
            aside = g.neighbors(cache.x, cache.y).map(([x, y]) => ({x, y})).find(at => g.isOpen(at.x, at.y) && !g.pieceAt(at.x, at.y) && g.cellDist(at, bowl) === 1);
        window.stand(aside.x, aside.y);
        g.canSee = () => true;
        c.ap = 900;
        g.playerWait();
        out.walks = [g.pieces.has(q.id), q.x !== was[0] || q.y !== was[1]];
        g.canSee = (a, b, ...rest) => b !== q && see.call(g, a, b, ...rest);
        c.ap = 900;
        g.playerWait();
        out.gone = [g.pieces.has(q.id), !!g.personaPiece('tibb'), g.talks.tibb.joined];
        g.canSee = see;
        return out;
    });
    expect(t).toEqual({walks:[true, true], gone:[false, false, false]});
});

test('kept, the claw costs you Tibbs: he thinks the worse of you, leaves on the spot, and followed, vanishes after 20 turns; it can be given him after all', async ({page}) => {
    await startGame(page, {realData:true});
    await inCaverns(page, 7);
    await withTibb(page);
    const r = await page.evaluate(() => {
        const q = window.tibb, out = {}, logged = [], log = g.logCombat, see = g.canSee;
        g.logCombat = function(e) {logged.push(e.kind); return log.call(this, e);};
        g.scratch.claw_told = true;
        g.playerBring(c, q, true);
        // (In his own pack: handed him, or picked up by him. He hands it over)
        g.addItem(q, g.makeItem('claw_dagger'));
        g.settleQuests();
        g.prompts.length = 0;
        g.playerTalk(c, q);
        out.asks = [g.talks.tibb.node, g.countOf(c, 'claw_dagger'), window.ways('tibb'), hc.app.game.talkView(c, q).options.map(o => o.why)];
        out.kept = [window.sayTo('tibb', 'leave').over, g.scratch.claw_kept, g.scratch.claw_given, g.talks.tibb.attitude, q.owner, g.talks.tibb.node, g.countOf(c, 'claw_dagger'),
            logged.includes('heads-home')];
        // Nothing more to say, but to give it him after all
        out.says = window.ways('tibb');
        // Followed: there for 19 turns more, then gone before your eyes
        g.canSee = () => true;
        for (let i = 0; i < 19; i++) {
            c.ap = 900;
            g.playerWait();
        }
        out.followed = [g.pieces.has(q.id), logged.includes('vanishes')];
        c.ap = 900;
        g.playerWait();
        out.vanished = [g.pieces.has(q.id), logged.includes('vanishes')];
        g.canSee = see;
        return out;
    });
    expect(r).toEqual({
        asks:['claw', 0, ['claw_given', 'leave', 'close'], [null, null, null]], kept:[true, true, false, -6, 'person', 'claw_kept', 1, true], says:['claw_given'],
        followed:[true, false], vanished:[false, true]
    });
});

test('the claw already in Tibbs\'s own pack can be given him: it\'s his, and out of it', async ({page}) => {
    await startGame(page, {realData:true});
    await inCaverns(page, 7);
    await withTibb(page);
    const r = await page.evaluate(() => {
        const q = window.tibb;
        g.scratch.claw_told = true;
        g.playerBring(c, q, true);
        // (The altar woken, so the quest's at what's under the floor)
        const {door, bowl} = window.cave;
        g.findSecret(g.secretAt(door.x, door.y));
        g.offerAt(bowl.x, bowl.y, {blood:50});
        g.addItem(g.groundAt(bowl.x, bowl.y, true), g.makeItem('burning_torch'), true);
        c.ap = 900;
        g.playerWait();
        g.settleQuests();
        g.prompts.length = 0;
        g.addItem(q, g.makeItem('claw_dagger'));
        g.settleQuests();
        const asked = [g.questNodes.claw_choice.active, g.prompts.some(p => p.kind === 'talk' && p.person === 'tibb')];
        g.prompts.length = 0;
        g.playerTalk(c, q);
        const said = window.sayTo('tibb', 'claw_given');
        g.settleQuests();
        return [asked, !!said, g.countOf(q, 'claw_dagger'), g.countOf(c, 'claw_dagger'), g.scratch.claw_given, g.talks.tibb.attitude, q.owner,
            g.questNodes.claw_choice.active, g.questNodes.claw_given.count];
    });
    expect(r).toEqual([[true, true], true, 0, 0, true, 6, 'player', false, 1]);
});

test('Tibbs dead with the claw given him: 400 turns on it\'s under the slab by the bowl again, and taken, it\'s yours', async ({page}) => {
    await startGame(page, {realData:true});
    await inCaverns(page, 7);
    await withTibb(page);
    const r = await page.evaluate(() => {
        const q = window.tibb, {cache} = window.cave, out = {}, inCache = () => {
            const f = g.secretAt(cache.x, cache.y)?.fixture ?? g.fixtureAt(cache.x, cache.y);
            return (f.inventory?.items ?? []).filter(it => it.kind === 'claw_dagger').length;
        };
        // (Tibb, in a game saved before he was Tibbs: as a game's loaded)
        g.settlePersonae();
        out.name = q.name;
        g.playerBring(c, q, true);
        g.scratch.claw_given = true;
        out.before = inCache();
        g.withMap(g.mapOf(q), () => g.removePiece(q));
        g.settleQuests();
        out.dead = [g.questNodes.claw_adrift.active, g.scratch.claw_lost_at === g.turn, inCache() - out.before];
        g.turn += 399;
        g.settleQuests();
        out.waits = [g.questNodes.claw_adrift.active, inCache() - out.before];
        g.turn += 1;
        g.settleQuests();
        out.back = [g.questNodes.claw_back.active, inCache() - out.before];
        g.addItem(c, g.makeItem('claw_dagger'));
        g.settleQuests();
        out.yours = [g.questNodes.claw_back.active, g.scratch.claw_given, g.scratch.claw_kept];
        return out;
    });
    expect(r).toEqual({name:'Tibbs', before:1, dead:[true, true, 0], waits:[true, 0], back:[true, 1], yours:[false, false, true]});
});
