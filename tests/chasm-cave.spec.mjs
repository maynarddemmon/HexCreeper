/* global g, c, put, cave, way, ways, sayTo */
import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  The cave across the town's chasm (Maynard, 12-31; see data/gamemap/chasm_cave.json5): its mouth
    hidden in the mountain till it's found or told of, a winding way down to a platform in a chasm,
    jumps, and a tunnel into the Caverns; and what lets a map's ground be lower than it says (see
    js/hc/model/Bridges.js, lower). On window, in the town (seed 5): g, c (your core); put(x, y), c
    there; cave(name), where its place of that name is, its map made; way(from, to), the shortest way
    from one cell to another, by steps and jumps over holes: [[x, y]], or null. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
        hc.app.startMap(m, 5, null);
        // (Each asked for as it's used: a test may start the town again)
        window.g = hc.app.game;
        window.c = g.getPlayerCore();
        g.prompts.length = 0;
        g.gameMap.rules.searchChance = '0';
        window.put = (x, y) => {
            g.world.board.delete(g.key(c.x, c.y));
            [c.x, c.y] = [x, y];
            g.placed(c);
            g.world.board.set(g.key(x, y), c.id);
            g.gameMap = g.mapAt(x, y);
            g.makeBridged();
            g.piecesMoved();
            g.settleQuests();
        };
        window.cave = name => {
            const at = g.maps.get('town').placeOf('chasm_cave');
            if (!g.maps.has('chasm_cave')) put(at.x - 1, at.y);
            return g.maps.get('chasm_cave').placeOf(name);
        };
        window.way = (from, to) => {
            const last = new Map([[g.key(from.x, from.y), null]]), todo = [[from.x, from.y]];
            for (const [x, y] of todo) {
                if (x === to.x && y === to.y) {
                    const out = [];
                    for (let k = g.key(x, y); k !== null; k = last.get(k)) out.unshift(hc.keyCell(k));
                    return out;
                }
                const on = (nx, ny) => {
                    if (last.has(g.key(nx, ny)) || !g.isOpen(nx, ny) || g.climbBarred(c, x, y, nx, ny)) return;
                    last.set(g.key(nx, ny), g.key(x, y));
                    todo.push([nx, ny]);
                };
                for (const [nx, ny] of g.neighbors(x, y)) on(nx, ny);
                for (const j of g.jumpsFrom(x, y)) {
                    if (j.over.every(([a, b]) => g.isHole(a, b)) && Math.abs(g.riseOf(x, y, j.x, j.y)) <= g.stepHeightOf(c)) on(j.x, j.y);
                }
            }
            return null;
        };
        done();
    })));
});

test('its mouth looks like the rest of the mountain till it\'s found; then there\'s a way in, level with the ledge', async ({page}) => {
    const r = await page.evaluate(() => {
        const at = g.gameMap.placeOf('chasm_cave'), out = {}, look = () => [g.terrainAt(at.x, at.y).solid, g.isClimb(g.riseOf(at.x - 1, at.y, at.x, at.y), c), !!g.secretAt(at.x, at.y)];
        put(at.x - 1, at.y);
        out.before = [look(), g.climbBarred(c, at.x - 1, at.y, at.x, at.y)];
        g.scratch.isaura_cave = true;
        g.settleQuests();
        out.after = look();
        c.ap = 1e6;
        out.went = [[1, 0], [1, 0]].map(([dx, dy]) => [g.playerAct(c, ...g.step(c.x, c.y, dx, dy)), c.mapId]);
        return out;
    });
    expect(r.before).toEqual([['mountain', true, true], true]);
    expect(r.after).toEqual(['granite_boulder', false, false]);
    expect(r.went).toEqual([[true, 'town'], [true, 'chasm_cave']]);
});

test('a winding way down, a cell wide; a platform of 25 to 30 hexes with chasm round it; two or three jumps; a tunnel into the Caverns; no step of it a climb, there or back', async ({page}) => {
    const r = await page.evaluate(() => {
        const mouth = cave('mouth'), end = cave('way_down'), m = g.maps.get('chasm_cave');
        put(mouth.x + 1, mouth.y);
        const [ax, ay] = [mouth.x + 1, mouth.y], b = {x:end.x - 1, y:end.y}, w = way({x:ax, y:ay}, b), out = {},
            rises = w.slice(1).map(([x, y], i) => g.riseOf(...w[i], x, y)),
            jumps = w.slice(1).map((q, i) => i).filter(i => hc.hexDist({x:w[i][0], y:w[i][1]}, {x:w[i + 1][0], y:w[i + 1][1]}) > 1),
            floor = ([x, y]) => g.neighbors(x, y).filter(([nx, ny]) => m.has(nx, ny) && g.isOpen(nx, ny) && g.climbableAt(nx, ny)),
            // (The platform: what's walked to from where the first jump's made, nearer than the passage's foot)
            first = w[jumps[0]], on = new Set([g.key(...first)]), todo = [first];
        for (const q of todo) {
            for (const n of floor(q)) {
                // (Not up the passage, a cell wide)
                if (on.has(g.key(...n)) || g.riseOf(...q, ...n) > 0.1) continue;
                on.add(g.key(...n));
                todo.push(n);
            }
        }
        out.jumps = jumps.length;
        out.platform = on.size;
        out.chasm = [...on].map(k => hc.keyCell(k)).some(q => g.neighbors(...q).some(([x, y]) => g.isHole(x, y)));
        const start = w.findIndex(q => on.has(g.key(...q)));
        out.passage = start;
        out.narrow = w.slice(1, start - 1).every(q => floor(q).length === 2);
        // (Winding: how many of its steps turn, and how much longer it is than straight)
        const turns = w.slice(2, start).filter((q, i) => q[0] - w[i + 1][0] !== w[i + 1][0] - w[i][0] || q[1] - w[i + 1][1] !== w[i + 1][1] - w[i][1]).length;
        out.winds = [turns / start > 0.5, start / hc.hexDist({x:ax, y:ay}, {x:w[start][0], y:w[start][1]}) > 1.3];
        out.down = [rises.slice(0, start).every(n => n <= 0), Math.round(-rises.slice(0, start).reduce((a, n) => a + n, 0))];
        out.climbs = rises.filter(n => g.isClimb(n, c)).length;
        out.stays = way(b, {x:ax, y:ay})?.length === w.length;
        // (On foot, no further than the platform)
        const jumpsFrom = g.jumpsFrom;
        g.jumpsFrom = () => [];
        out.onFoot = way({x:ax, y:ay}, b);
        g.jumpsFrom = jumpsFrom;
        put(b.x, b.y);
        const [nx, ny] = g.step(b.x, b.y, 1, 0);
        out.into = [g.mapAt(nx, ny).id, Math.round(10 * g.riseOf(b.x, b.y, nx, ny)) / 10];
        return out;
    });
    expect(r.jumps).toBeGreaterThanOrEqual(2);
    expect(r.jumps).toBeLessThanOrEqual(3);
    expect(r.platform).toBeGreaterThanOrEqual(25);
    expect(r.platform).toBeLessThanOrEqual(31); // (the passage's last cells may be level with it)
    expect(r.passage).toBeGreaterThan(30);
    expect(r.down[1]).toBeGreaterThan(10);
    expect({...r, jumps:0, platform:0, passage:0, down:r.down[0]}).toEqual({
        jumps:0, platform:0, chasm:true, passage:0, narrow:true, winds:[true, true], down:true, climbs:0, stays:true, onFoot:null,
        into:['caverns_2', 0]
    });
});

test('its ground is lower than it says from the town (lower): a step between is level, seen and struck as if it were; enemies\' ways too; saved and loaded, the same', async ({page}) => {
    const r = await page.evaluate(() => {
        const at = g.gameMap.placeOf('chasm_cave'), out = {}, mouth = cave('mouth');
        g.scratch.isaura_cave = true;
        put(at.x, at.y);
        const inside = {x:mouth.x + 1, y:mouth.y}, top = (x, y) => g.terrainAt(x, y)?.top ?? 0, S = hc.TERRAIN_STEPS_PER_METER,
            look = game => [
                game.riseOf(at.x, at.y, inside.x, inside.y), game.riseOf(inside.x, inside.y, at.x, at.y),
                game.canSee(c, inside), game.canSee({...c, ...inside}, {x:at.x - 1, y:at.y}), !!game.lineOfFire({...c, x:at.x - 1}, inside)
            ];
        out.raw = (top(inside.x, inside.y) - top(at.x, at.y)) / S;
        out.look = look(g);
        // (From the town, to one inside: a step is a step)
        const field = g.distanceField([inside], 12);
        out.field = [at.x, at.x - 1].map(x => Math.round(field.get(g.key(x, at.y))));
        // (Nobody has the high ground)
        out.high = [g.hitChance({...c, x:at.x, y:at.y}, {...c, ...inside}, {}), g.hitChance({...c, ...inside}, {...c, x:at.x, y:at.y}, {})];
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.loaded = look(copy);
        return out;
    });
    expect(r.raw).toBeGreaterThan(10);
    expect(r.look).toEqual([0, 0, true, true, true]);
    expect(r.field).toEqual([1, 2]);
    expect(r.high[0]).toBe(r.high[1]);
    expect(r.loaded).toEqual(r.look);
});

test('as you bring Isaura her stalks she asks of the cave: where it is, if you didn\'t notice it, and you do from then on; where it goes, if you did, a lore entry', async ({page}) => {
    for (const noticed of [false, true]) {
        const r = await page.evaluate(noticed => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = window.g = hc.app.game, c = window.c = g.getPlayerCore(), her = g.personaPiece('isaura'), out = {}, at = g.gameMap.placeOf('chasm_cave');
            g.gameMap.rules.searchChance = '0';
            g.prompts.length = 0;
            if (noticed) g.findSecret(g.secretAt(at.x, at.y));
            g.addItem(c, g.makeItem('crawler_stalk', 4), true);
            g._reachQuest('gather_stalks', g.questScope());
            put(...g.neighbors(her.x, her.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y) && Math.abs(g.riseOf(her.x, her.y, x, y)) < 0.5));
            g.playerTalk(c, her);
            sayTo('isaura', 'stalks');
            out.asked = [g.talks.isaura.node, ways('isaura')];
            if (!noticed) {
                sayTo('isaura', 'cave_where');
                g.settleQuests();
                out.told = [g.scratch.isaura_cave, !!g.secretAt(at.x, at.y), ways('isaura')];
            }
            sayTo('isaura', 'cave');
            out.lore = Object.keys(g.lore).includes('chasm_cave');
            out.after = ways('isaura').filter(id => id?.startsWith('cave'));
            put(at.x - 1, at.y);
            out.found = !g.secretAt(at.x, at.y);
            done(out);
        })), noticed);
        expect(r).toEqual(noticed ? {asked:['cave_ask', ['cave']], lore:true, after:[], found:true} :
            {asked:['cave_ask', ['cave_where']], told:[true, true, ['cave', 'usual']], lore:true, after:['cave_where'], found:true});
    }
});

test('a slide to level 3, three jumps the other way across the chasm: fast, harmless but for a short steep stretch, and no way back up it', async ({page}) => {
    const r = await page.evaluate(() => {
        const mouth = cave('mouth'), m = g.maps.get('chasm_cave'), out = {};
        put(mouth.x + 1, mouth.y);
        const slides = [...g.world.terrain.values()].filter(t => t.slide && g.mapAt(t.x, t.y) === m).sort((a, b) => b.top - a.top), [first] = slides,
            ledge = {x:first.x - 1, y:first.y}, foot = slides.at(-1), end = m.placeOf('way_deep'), b = {x:end.x - 1, y:end.y},
            w = way({x:mouth.x + 1, y:mouth.y}, ledge),
            rises = w.slice(1).map(([x, y], i) => g.riseOf(...w[i], x, y));
        // (Jumps off the platform: those over holes)
        out.jumps = w.slice(1).filter(([x, y], i) => hc.hexDist({x, y}, {x:w[i][0], y:w[i][1]}) > 1).length;
        out.climbs = rises.filter(n => g.isClimb(n, c)).length;
        const down = g.slideEnd(c, first.x, first.y, [ledge.x, ledge.y]), steep = slides.map(t => g.slideSteep(t.x, t.y));
        out.all = [down.cells === slides.length, down.hole, down.falls];
        out.steep = [steep.filter(n => n > 45).length, Math.max(...steep) < 55];
        out.speeds = [...new Set(slides.map(t => g.slideSpeed(t.x, t.y, c)))];
        out.up = g.downSlides(() => {
            for (const q of hc.hex.disk(foot.x, foot.y, 30)) g.gameMap.seenCells.add(g.key(q.x, q.y));
            put(b.x, b.y);
            return g.searchRoute(c, (x, y) => x === ledge.x && y === ledge.y, false);
        });
        const [nx, ny] = g.step(b.x, b.y, 1, 0);
        out.into = [g.mapAt(nx, ny).id, Math.round(10 * g.riseOf(b.x, b.y, nx, ny)) / 10];
        // (Down it, a turn at a time)
        put(ledge.x, ledge.y);
        c.ap = 1e6;
        out.warned = g.slideWarning(c, first.x, first.y);
        g.playerAct(c, first.x, first.y);
        let turns = 0;
        while (g.slideSpeed(c.x, c.y, c) && turns < 20) {
            g.turn++;
            g.tickSlides();
            turns++;
        }
        out.turns = turns;
        out.foot = g.standingTop(c.x, c.y) === g.standingTop(b.x, b.y);
        return out;
    });
    expect(r).toEqual({
        jumps:3, climbs:0, all:[true, false, 0], steep:[3, true], speeds:[3], up:null, into:['caverns_3', 0], warned:'', turns:6, foot:true
    });
});
