import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, readData} from './helpers.mjs';

/*  Praying, the gods and altars (Maynard, 12-20; see js/hc/model/Prayer.js). Anyone can
    pray, to a god they name: an action point, then focusing for 5 turns, their fatigue
    going faster. An altar sanctified by blood, prayed at to its god, opens for 25 to 50
    turns: a step into it goes to beside the altar it opens onto, if that's sanctified too.
    The undercroft, under the town (down a stair by a building, through a door and a level
    bridge), has an altar for each of the caverns', sanctified from the start. */

const MAPS = ['caverns_1', 'caverns_2', 'caverns_3', 'basalt_caverns_1', 'basalt_caverns_2', 'basalt_caverns_3', 'obsidian_passages_1', 'obsidian_passages_2', 'obsidian_passages_3',
        'eolian_caves_1', 'eolian_caves_2', 'eolian_caves_3',
        'ice_caverns_1', 'ice_caverns_2', 'ice_caverns_3', 'fire_caverns_1', 'fire_caverns_2', 'fire_caverns_3', 'crystal_caverns_1', 'crystal_caverns_2', 'crystal_caverns_3', 'wind_caverns_1', 'wind_caverns_2', 'wind_caverns_3', 'undercroft'],
    file = id => readData('gamemap/' + id + '.json5', {real:true});

test('the gods; each altar has one, and the undercroft\'s and the caverns\' open onto each other', async () => {
    const gods = readData('gods.json5', {real:true}).gods;
    expect(Object.keys(gods).length).toBe(56);
    expect(['thazul_na_zhur', 'charthex', 'yadultha'].map(id => [gods[id].name, gods[id].power, !!gods[id].description]))
        .toEqual([['Thazul-na-Zhur', 'major', true], ['Charthex', 'minor', true], ['Yadultha', 'major', true]]);
    const altars = MAPS.flatMap(id => (file(id).fixtures ?? []).filter(f => f.fixture.endsWith('altar')).map(f => ({...f, map:id})));
    expect(altars.map(a => [a.map, a.god, a.to.map, a.sanctified ?? false])).toEqual([
        ['caverns_1', 'thazul_na_zhur', 'undercroft', false],
        ['caverns_2', 'kryzaroth', 'undercroft', false],
        ['caverns_3', 'yadultha', 'undercroft', false],
        ['basalt_caverns_1', 'thallidus', 'undercroft', false],
        ['basalt_caverns_2', 'pyron', 'undercroft', false],
        ['basalt_caverns_3', 'titanea_na_talos', 'undercroft', false],
        ['obsidian_passages_1', 'moander', 'undercroft', false],
        ['obsidian_passages_2', 'hecate', 'undercroft', false],
        ['obsidian_passages_3', 'yarbazaphor', 'undercroft', false],
        ['eolian_caves_1', 'vorthalith', 'undercroft', false],
        ['eolian_caves_2', 'akemi_ra_mora', 'undercroft', false],
        ['eolian_caves_3', 'ourea', 'undercroft', false],
        ['ice_caverns_1', 'ilythra', 'undercroft', false],
        ['ice_caverns_2', 'ythil_ka_oth', 'undercroft', false],
        ['ice_caverns_3', 'illithu_na_sephron', 'undercroft', false],
        ['fire_caverns_1', 'mazoku', 'undercroft', false],
        ['fire_caverns_2', 'belial', 'undercroft', false],
        ['fire_caverns_3', 'tiamat', 'undercroft', false],
        ['crystal_caverns_1', 'c_thalpa', 'undercroft', false],
        ['crystal_caverns_2', 'thorus', 'undercroft', false],
        ['crystal_caverns_3', 'caethu_na_kethra', 'undercroft', false],
        ['wind_caverns_1', 'ixea', 'undercroft', false],
        ['wind_caverns_2', 'yidhra', 'undercroft', false],
        ['wind_caverns_3', 'hastur', 'undercroft', false],
        ['undercroft', 'thazul_na_zhur', 'caverns_1', true],
        ['undercroft', 'kryzaroth', 'caverns_2', true],
        ['undercroft', 'yadultha', 'caverns_3', true],
        ['undercroft', 'thallidus', 'basalt_caverns_1', true],
        ['undercroft', 'pyron', 'basalt_caverns_2', true],
        ['undercroft', 'titanea_na_talos', 'basalt_caverns_3', true],
        ['undercroft', 'moander', 'obsidian_passages_1', true],
        ['undercroft', 'hecate', 'obsidian_passages_2', true],
        ['undercroft', 'yarbazaphor', 'obsidian_passages_3', true],
        ['undercroft', 'vorthalith', 'eolian_caves_1', true],
        ['undercroft', 'akemi_ra_mora', 'eolian_caves_2', true],
        ['undercroft', 'ourea', 'eolian_caves_3', true],
        ['undercroft', 'ilythra', 'ice_caverns_1', true],
        ['undercroft', 'ythil_ka_oth', 'ice_caverns_2', true],
        ['undercroft', 'illithu_na_sephron', 'ice_caverns_3', true],
        ['undercroft', 'mazoku', 'fire_caverns_1', true],
        ['undercroft', 'belial', 'fire_caverns_2', true],
        ['undercroft', 'tiamat', 'fire_caverns_3', true],
        ['undercroft', 'c_thalpa', 'crystal_caverns_1', true],
        ['undercroft', 'thorus', 'crystal_caverns_2', true],
        ['undercroft', 'caethu_na_kethra', 'crystal_caverns_3', true],
        ['undercroft', 'ixea', 'wind_caverns_1', true],
        ['undercroft', 'yidhra', 'wind_caverns_2', true],
        ['undercroft', 'hastur', 'wind_caverns_3', true]
    ]);
    // (Each opens onto the other: the one at the place it names, its own god's)
    for (const a of altars) {
        const back = altars.find(b => b.map === a.to.map && b.at.place === a.to.place);
        expect([back?.to.map, back?.to.place, back?.god]).toEqual([a.map, a.at.place, a.god]);
    }
});

test('an altar glows its god\'s color once sanctified, brighter open; defiled, a sickly green that writhes (Maynard, 12-22); every god has a color of its own', async ({page}) => {
    const gods = readData('gods.json5', {real:true}).gods, colors = Object.values(gods).map(g => g.color);
    expect(colors.every(c => /^#[0-9a-f]{6}$/.test(c))).toBe(true);
    expect(new Set(colors).size).toBe(colors.length);
    await startGame(page, {realData:true});
    await clearBoard(page);
    await putFixture(page, 1, 0, 'altar', {god:'charthex'});
    const r = await page.evaluate(() => {
        const g = hc.app.game, f = g.fixtureAt(1, 0), now = () => (q => q && [q.color, q.restless, q.strength])(g.glowOf(f)), out = {},
            version = g.world.version;
        out.defiled = now();
        g.offerAt(1, 0, {blood:60});
        out.sanctified = now();
        // (Drawn again for it)
        out.changed = g.world.version !== version;
        g.openAltar(f);
        out.open = now();
        out.none = g.glowOf(g.makeFixture(3, 0, 'chest'));
        return out;
    });
    expect(r.defiled.slice(0, 2)).toEqual(['#a6c22a', true]);
    expect(r.sanctified.slice(0, 2)).toEqual([gods.charthex.color, false]);
    expect(r.open.slice(0, 2)).toEqual([gods.charthex.color, false]);
    expect(r.open[2]).toBeGreaterThan(r.sanctified[2]);
    expect([r.changed, r.none]).toEqual([true, null]);
});

test('an altar\'s glow lights the ground round it in its color, less further off, none past its reach; the board\'s drawn again for it only with animation on', {tag:'@webgl'}, async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await putFixture(page, 0, -3, 'altar', {god:'pyron', state:{sanctified:true, open:false}, revealedAt:0});
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, f = g.fixtureAt(0, -3), out = {},
            // How much redder than blue the ground is 1, 2 and 4 cells west of it
            look = () => {
                g.world.changed();
                V.draw();
                V.render(1000);
                V.render(1000);
                return [1, 2, 4].map(n => {
                    const [sx, sy] = V.cellCenter(-n, -3), d = V.ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data;
                    return d[0] - d[2];
                });
            };
        V.follow(false);
        V.panTo(...hc.hex.center(-2, -3), false, 70);
        V.stopPan();
        const glow = g.fixtureType(f).glow.find(q => q.when === 'sanctified'), {strength} = glow;
        glow.strength = 0;
        out.off = look();
        glow.strength = strength;
        out.on = look();
        out.still = hc.renderKit.turning.glow;
        hc.cfg.ANIM.on = true;
        look();
        out.moving = hc.renderKit.turning.glow;
        return out;
    });
    const more = r.on.map((v, i) => v - r.off[i]);
    expect(more[0]).toBeGreaterThan(15);
    expect(more[1]).toBeGreaterThan(1);
    expect(more[0]).toBeGreaterThan(more[1]);
    expect(Math.abs(more[2])).toBeLessThan(2);
    expect([r.still, r.moving]).toEqual([false, true]);
});

test('praying: an action point, then focusing for 5 turns, fatigue going faster; with none, it can\'t', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        c.ap = 500;
        out.gods = g.prayGods(c).slice(0, 3);
        out.unknown = g.playerPray(c, 'nobody');
        out.pray = [g.playerPray(c, 'tia_ra_khet'), c.ap, g.effectOn(c, 'focusing')?.countdown];
        out.log = g.combatLog.at(-1)?.kind;
        // (Its fatigue each turn, focusing and then not)
        const tick = () => {
            const before = g.needValue(c, 'fatigue');
            g.tickNeeds();
            return before - g.needValue(c, 'fatigue');
        };
        const focused = tick();
        g.removeEffect(c, 'focusing');
        out.faster = focused - tick();
        c.ap = 50;
        out.tired = [g.prayProblem(c), g.playerPray(c, 'tia_ra_khet')];
        return out;
    });
    expect(r.gods).toEqual(['tia_ra_khet', 'ish_kharuun', 'aleth_ea']);
    expect(r.unknown).toBe(false);
    expect(r.pray).toEqual([true, 400, 5]);
    expect(r.log).toBe('pray');
    expect(r.faster).toBeCloseTo(25, 5);
    expect(r.tired).toEqual(['ap', false]);
});

test('an altar: defiled, praying does nothing; blood sanctifies it; prayed to its god, it opens for 25 to 50 turns, then shuts', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await putFixture(page, 1, 0, 'altar', {god:'charthex'});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), f = g.fixtureAt(1, 0), out = {};
        const pray = god => {
            c.ap = 500;
            return g.playerPray(c, god);
        };
        out.name = g.fixtureName(f);
        out.gods = g.prayGods(c).slice(0, 2);
        out.defiled = [pray('charthex'), f.state];
        // (Blood poured on it: it takes it in, and at 50 mL it's sanctified)
        g.offerAt(1, 0, {blood:30});
        out.some = f.state.sanctified;
        g.offerAt(1, 0, {blood:20});
        out.sanctified = [f.state.sanctified, g.combatLog.at(-1)?.kind];
        out.wrong = [pray('yadultha'), f.state.open];
        out.right = [pray('charthex'), f.state.open, f.openUntil - g.turn >= 25 && f.openUntil - g.turn <= 50];
        out.status = hc.statusText.statusAt(1, 0);
        // (It shuts when it's due)
        g.turn = f.openUntil;
        g.tickSchedule();
        out.shut = [f.state.open, f.openUntil];
        return out;
    });
    expect(r.name).toBe('Altar of Charthex');
    expect(r.gods).toEqual(['charthex', 'tia_ra_khet']);
    expect(r.defiled).toEqual([true, {sanctified:false, open:false}]);
    expect(r.some).toBe(false);
    expect(r.sanctified).toEqual([true, 'sanctified']);
    expect(r.wrong).toEqual([true, false]);
    expect(r.right).toEqual([true, true, true]);
    expect(r.status).toContain('Altar of Charthex');
    expect(r.status).toContain('sanctified, open');
    expect(r.status).toMatch(/Open for \d+ more turns/);
    expect(r.shut).toEqual([false, undefined]);
});

// A game in the town, your core in the undercroft, next to its altar of god's, the enemies
// gone: window.at = {altar (the undercroft's), far (the one in the caverns it opens onto, made
// so the caverns are in play)}.
const inUndercroft = (page, god, map) => page.evaluate(([god, map]) => new Promise(done => hc.maps.loadMap('town', m => {
    hc.app.startMap(m, 3, null);
    const g = hc.app.game, c = g.getPlayerCore(), u = g.maps.get('undercroft'),
        altar = [...u.own(u.fixtures)].find(f => f.god === god),
        [x, y] = g.neighbors(altar.x, altar.y).find(([nx, ny]) => g.isOpen(nx, ny));
    for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
    g.gameMap.board.delete(g.key(c.x, c.y));
    g.gameMap = u;
    Object.assign(c, {x, y, mapId:u.id});
    u.board.set(g.key(x, y), c.id);
    g.piecesMoved();
    const cav = g.mapFor(map), at = cav.placeOf(altar.to.place);
    window.at = {altar, far:g.world.fixtures.get(g.key(at.x, at.y))};
    done();
})), [god, map]);

test('through an open altar: to the one it opens onto, once that one\'s sanctified, and back', async ({page}) => {
    await startGame(page, {realData:true});
    // (The Lower Caverns': the Caverns' wants a fire too, see pale-flame.spec.mjs)
    await inUndercroft(page, 'yadultha', 'caverns_3');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), {altar, far} = window.at, out = {},
            glows = () => (({color, radius}) => [color, radius])(g.glowOf(altar)),
            other = [...g.gameMap.own(g.gameMap.fixtures)].find(f => f.god === 'thallidus');
        out.start = [altar.state.sanctified, far.subtype, far.god, far.state.sanctified];
        c.ap = 900;
        // (No way through, the far one defiled: it doesn't open, and hardly glows: Maynard,
        // 12-26; nor does one whose far one's map isn't in play yet)
        g.playerPray(c, 'yadultha');
        out.shut = [!!altar.state.open, g.hasWay(altar), g.maps.has(other.to.map), g.hasWay(other)];
        out.dim = [glows(), g.glowOf(other).radius];
        out.says = hc.statusText.statusAt(altar.x, altar.y);
        // (Open all the same, a step into it goes nowhere)
        g.openAltar(altar);
        c.ap = 900;
        out.closed = [g.playerAct(c, altar.x, altar.y), c.mapId];
        altar.state = {...altar.state, open:false};
        delete altar.openUntil;
        g.offerAt(far.x, far.y, {blood:60});
        out.bright = [glows(), g.hasWay(altar)];
        c.ap = 900;
        g.playerPray(c, 'yadultha');
        out.open = altar.state.open;
        c.ap = 900;
        out.went = [g.playerAct(c, altar.x, altar.y), c.mapId, g.gameMap.id, hc.hexDist(c, far)];
        // (Back: the caverns' altar prayed at, open, the undercroft's sanctified as ever)
        c.ap = 900;
        g.playerPray(c, 'yadultha');
        c.ap = 900;
        out.back = [far.state.open, g.playerAct(c, far.x, far.y), c.mapId, hc.hexDist(c, altar)];
        // (Saved and loaded: open still, and shuts when due)
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        const u = g.maps.get('undercroft'), a = u.fixtures.get(g.key(altar.x, altar.y));
        out.loaded = [a.state.open, a.openUntil === altar.openUntil];
        g.turn = a.openUntil;
        g.tickSchedule();
        out.loadedShut = a.state.open;
        return out;
    });
    expect(r.start).toEqual([true, 'altar', 'yadultha', false]);
    expect(r.shut).toEqual([false, false, false, false]);
    expect(r.says).toContain('no way through yet');
    expect(r.closed).toEqual([false, 'undercroft']);
    expect(r.open).toBe(true);
    // (Its god's color either way, but reaching half as far)
    expect(r.dim[0][0]).toBe(r.bright[0][0]);
    expect(r.dim[0][1]).toBe(r.dim[1]);
    expect(r.dim[0][1]).toBeLessThanOrEqual(r.bright[0][1] / 2);
    expect(r.bright[1]).toBe(true);
    expect(r.went).toEqual([true, 'caverns_3', 'caverns_3', 1]);
    expect(r.back).toEqual([true, true, 'undercroft', 1]);
    expect(r.loaded).toEqual([true, true]);
    expect(r.loadedShut).toBe(false);
});

// (However it's laid out: Maynard, 12-24, gave it a bend)
test('the way down: a stair by a building in the town, a step at a time, through a door and a level bridge into the undercroft', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
        hc.app.startMap(m, 3, null);
        const g = hc.app.game, b = g.world.bridges.byId.get('town/undercroft'), k = b.cells[0], c = g.getPlayerCore(),
            door = [k.x - 1, k.y], from = new Map([[g.key(c.x, c.y), null]]), queue = [[c.x, c.y]];
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        // (On foot from where you start, no step more than 0.3 m, through doors and over bridges)
        for (const [x, y] of queue) {
            for (const [nx, ny] of g.neighbors(x, y)) {
                const q = g.key(nx, ny);
                if (from.has(q) || g.mapAt(nx, ny) !== g.gameMap || !(g.isOpen(nx, ny) || g.gameMap.fixtures.get(q)?.subtype.endsWith('_door')) ||
                    Math.abs(g.riseOf(x, y, nx, ny)) > 0.31) continue;
                from.set(q, [x, y]);
                queue.push([nx, ny]);
            }
        }
        const path = [];
        for (let at = from.has(g.key(...door)) ? door : null; at; at = from.get(g.key(...at))) path.unshift(at);
        const way = path.slice(-11), tops = way.map(([x, y]) => (g.terrainAt(x, y)?.top ?? 0) / 10);
        // (Down it, from a few steps before)
        g.gameMap.board.delete(g.key(c.x, c.y));
        [c.x, c.y] = way[0];
        g.gameMap.board.set(g.key(c.x, c.y), c.id);
        g.piecesMoved();
        // (Its door's barred from the other side till you've been through: see the next test)
        g.gameMap.fixtures.get(g.key(...door)).state.barred = false;
        for (let i = 1, n = 0; n < 24 && c.mapId === 'town'; n++) {
            c.ap = 900;
            const through = i >= way.length ? hc.bridges.cross(g.world.bridges, c.x, c.y, 1, 0) : null,
                [x, y] = through ? [through.x, through.y] : way[i] ?? [c.x + 1, c.y];
            if (!g.playerAct(c, x, y)) break;
            // (A shut door opens, and it stays put)
            if (c.x === x && c.y === y) i++;
        }
        done({map:c.mapId, b:[b.cells.length, b.twin?.mapId], found:path.length > 0, down:tops.at(-9) - tops.at(-1), high:tops.at(-1),
            door:g.maps.get('town').fixtures.get(g.key(...door))?.subtype});
    })));
    expect(r.b).toEqual([1, 'undercroft']);
    expect(r.door).toBe('undercroft_door');
    expect(r.found).toBe(true);
    // (Down 2 m and more over its last eight steps, the door at its foot, at the undercroft's level)
    expect(r.down).toBeGreaterThan(2);
    expect(r.high).toBeCloseTo(-6.9);
    expect(r.map).toBe('undercroft');
});

test('the door down there is barred from inside (Maynard, 1-1): no way in from the town, nor for what you start with to break; out of the undercroft, you unbar it, and it stays so', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
        hc.app.startMap(m, 3, null);
        const g = hc.app.game, k = g.world.bridges.byId.get('town/undercroft').cells[0], c = g.getPlayerCore(), town = g.maps.get('town'),
            door = town.fixtures.get(g.key(k.x - 1, k.y)), out = {state:{...door.state}},
            to = (x, y) => {
                g.world.board.delete(g.key(c.x, c.y));
                [c.x, c.y] = [x, y];
                c.mapId = g.mapAt(x, y).id;
                g.world.board.set(g.key(x, y), c.id);
                g.piecesMoved();
                c.ap = 900;
            },
            acts = () => g.useActions(c, door.x, door.y).map(a => a.action ?? a);
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        // From the stair's foot: nothing to do to it, a step does nothing, and nothing any
        // background starts with but a pickaxe gets through it, but for a lucky blow
        to(k.x - 2, k.y);
        out.outside = [acts(), g.playerAct(c, door.x, door.y), g.stepOpens(door.x, door.y)];
        out.broken = hc.backgrounds.list().filter(b => b.playable).filter(({id}) => {
            const p = g.addPiece('core', 'player', k.x - 3, k.y, null, 'human');
            g.makeCharacter(p, {name:'X', description:'', species:'human', backgrounds:[id], stats:g.baselineStats('human', [id])});
            g.equipAll(p);
            const can = g.canBreakFixture(p, door);
            g.removePiece(p);
            return can;
        }).map(b => b.id);
        // From the undercroft, at the end of its bridge
        const {x, y} = g.world.bridges.byId.get('town/undercroft').twin.cells[0];
        to(x + 1, y);
        out.map = c.mapId;
        out.inside = acts();
        out.unbarred = g.playerUse(c, door.x, door.y, 'unbar');
        c.ap = 900;
        out.opened = [g.playerAct(c, door.x, door.y), door.state.open];
        c.ap = 900;
        out.through = [g.playerAct(c, door.x, door.y), c.x === door.x && c.y === door.y && c.mapId === 'town'];
        to(k.x - 2, k.y);
        out.after = [acts().length > 0, door.state.barred];
        done(out);
    })));
    expect(r).toEqual({
        state:{open:false, barred:true, locked:false}, outside:[[], false, false], broken:['miner'], map:'undercroft',
        inside:['unbar'], unbarred:true, opened:[true, true], through:[true, true], after:[true, false]
    });
});

test('the undercroft\'s end of the bridge, seen from in front with the view off to its side, doesn\'t hide the piece there (Maynard, 12-21)', {tag:'@webgl'}, async ({page}) => {
    await page.setViewportSize({width:1000, height:700});
    await startGame(page, {realData:true});
    await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
        hc.app.startMap(m, 3, null);
        const g = hc.app.game, c = g.getPlayerCore(), u = g.maps.get('undercroft'),
            t = g.world.bridges.byId.get('town/undercroft').twin, tc = t.cells[0],
            [dx, dy] = hc.hex.dirs[t.face[0]], [x, y] = [tc.x + dx, tc.y + dy];
        for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
        g.gameMap.board.delete(g.key(c.x, c.y));
        g.gameMap = u;
        Object.assign(c, {x, y, mapId:u.id});
        u.board.set(g.key(x, y), c.id);
        g.piecesMoved();
        g.world.changed();
        // (The middle of the view a cell and a half from the piece, on the far side of the
        // bridge: the town's side drawn through it leaned over the piece, its floor taken
        // for 0 m, the undercroft's being 6.9 m down)
        window.at = [x, y, tc.x, tc.y];
        done();
    })));
    // (Drawn as the game draws it, a few frames on)
    await page.waitForTimeout(300);
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, [x, y, tx, ty] = window.at,
            [wx, wy] = hc.hex.center(x, y), [bx] = hc.hex.center(tx, ty);
        V.follow(false);
        V.panTo(wx + Math.sign(bx - wx) * 1.5, wy, false, 200);
        V.stopPan();
        V.render(performance.now());
        const [sx, sy] = V.cellCenter(x, y),
            [cr, cg, cb] = V.canvas.getContext('2d').getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data;
        return {map:g.getPlayerCore().mapId, window:V.portalCells.size > 0, piece:V.portalCells.has(g.key(x, y)), color:[cr, cg, cb]};
    });
    expect(r).toMatchObject({map:'undercroft', window:true, piece:false});
    // (The core's fill, an orange: not the dark of the window over it)
    expect(r.color[0]).toBeGreaterThan(200);
    expect(r.color[1]).toBeGreaterThan(120);
});

test('Pray… in the piece menu: the gods by the altar next to it first; one clicked, it prays', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await putFixture(page, 1, 0, 'altar', {god:'yadultha', state:{sanctified:true, open:false}});
    await page.evaluate(() => {
        const g = hc.app.game;
        g.getPlayerCore().ap = 500;
        g.selectedId = g.getPlayerCore().id;
    });
    await page.keyboard.press('Shift+P');
    const god = name => page.locator('.hc-Btn').filter({visible:true, hasText:new RegExp('^' + name + '$')});
    await expect(god('Yadultha')).toBeVisible();
    const names = await page.locator('.hc-Btn').filter({visible:true}).allTextContents();
    expect(names.indexOf('Yadultha')).toBeLessThan(names.indexOf('Tia’ra’khet'));
    await god('Yadultha').click();
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        return [g.fixtureAt(1, 0).state.open, g.effectOn(g.getPlayerCore(), 'focusing')?.countdown];
    });
    expect(r).toEqual([true, 5]);
});

test('an altar lies across the way its map\'s file says it faces, or without one, along the walls round it (Maynard, 12-22)', async ({page}) => {
    const warned = [];
    page.on('console', m => {if (/fixture left out/.test(m.text())) warned.push(m.text());});
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), entry = {fixture:'altar', at:{place:'x'}},
            [x, y] = [c.x + 3, c.y],
            // The way its long side lies, degrees (0 to 180), of the altar with own
            lies = own => {
                const f = Object.assign(g.makeFixture(x, y, 'altar'), {revealedAt:0}, own),
                    a = hc.renderKit.axisOf(f, g.fixtureType(f)) * 180 / Math.PI;
                return Math.round((a % 180 + 180) % 180) % 180;
            };
        for (const q of hc.hex.disk(x, y, 1)) g.gameMap.terrain.set(g.key(q.x, q.y), g.makeTerrain(q.x, q.y, {}));
        return {
            own:hc.parsePlacedFixtures([{...entry, facing:2}, entry, {...entry, facing:6}, {...entry, facing:'e'}], 'Test').map(f => f.own ?? null),
            ways:hc.hex.dirs.map(([dx, dy]) => {
                const [ax, ay] = hc.hex.center(0, 0), [bx, by] = hc.hex.center(dx, dy);
                return Math.round(Math.atan2(by - ay, bx - ax) * 180 / Math.PI);
            }),
            lie:[0, 1, 2, 3, 4, 5].map(facing => lies({facing})), without:lies({})
        };
    });
    expect(r.own).toEqual([{facing:2}, null]);
    expect(warned.length).toBe(2);
    expect(r.lie).toEqual(r.ways.map(a => ((a + 90) % 180 + 180) % 180));
    expect(r.without).toBe(0);
});
