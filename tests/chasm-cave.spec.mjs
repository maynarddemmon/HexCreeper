/* global g, c, put, cave, way, ways, sayTo, S, top_, up, down */
import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  The cave across the town's chasm (Maynard, 12-31; see data/gamemap/chasm_cave.json5): its mouth
    hidden in the mountain till it's found or told of, a winding way down to a platform in a chasm,
    jumps, and a tunnel into the Caverns; and what lets a map's ground be lower than it says (see
    js/hc/model/Bridges.js, lower). On window, in the town (seed 5): g, c (your core); put(x, y), c
    there; cave(name), where its place of that name is, its map made; way(from, to), the shortest way
    from one cell to another, by steps and jumps over holes, or what's far below: [[x, y]], or null. */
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
                // (No climbs: a cliff's more than anyone has the points for)
                for (const [nx, ny] of g.neighbors(x, y)) if (!g.isClimb(g.climbRiseOf(x, y, nx, ny, g.heightOf(c)), c)) on(nx, ny);
                for (const j of g.jumpsFrom(x, y)) {
                    if (j.over.every(([a, b]) => g.isHole(a, b) || g.riseOf(x, y, a, b) < -2) && Math.abs(g.riseOf(x, y, j.x, j.y)) <= g.stepHeightOf(c)) on(j.x, j.y);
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

test('from inside, its mouth, not found yet, is found by searching next to it, easily, or passing by (Maynard, 1-1): then there\'s a way out to the town', async ({page}) => {
    const r = await page.evaluate(rule => {
        // (In from the Caverns, as it were: the town's side of it never found)
        const at = g.maps.get('town').placeOf('chasm_cave'), mouth = cave('mouth'), s = g.secretAt(at.x, at.y), out = {};
        put(mouth.x + 1, mouth.y);
        const [tx, ty] = g.step(c.x, c.y, -1, 0);
        out.there = [!!s, tx === at.x && ty === at.y, g.cellDist(c, s), c.mapId];
        out.shut = g.climbBarred(c, c.x, c.y, tx, ty) && g.isClimb(g.riseOf(c.x, c.y, tx, ty), c);
        // (As the rules have it; from the ledge, the same piece, in the same light)
        const looks = g.lightAt;
        g.lightAt = () => 0.04;
        g.gameMap.rules.searchChance = rule;
        out.inside = [g.searchChance(c, s, true), g.searchChance(c, s)];
        out.outside = g.searchChance({...c, x:at.x - 1, y:at.y, mapId:'town'}, s, true);
        g.lightAt = looks;
        g.combatRoll = () => 0.5;
        s.looks = {party:{roll:100, at:g.turn}};
        c.ap = 1e6;
        out.searched = [g.playerSearch(c), !!g.secretAt(at.x, at.y), g.combatLog.filter(e => e.kind === 'secret').length];
        out.out = [g.playerAct(c, tx, ty), c.mapId];
        // (Passing by: one that looks well enough)
        g.world.secrets.set(g.key(at.x, at.y), {...s, found:undefined, looks:{party:{roll:40, at:g.turn}}});
        put(mouth.x + 1, mouth.y);
        out.passed = !!g.secretAt(at.x, at.y);
        return out;
    }, readData('rules.json5', {real:true}).rules.searchChance);
    expect(r.there).toEqual([true, true, 1, 'chasm_cave']);
    expect(r.shut).toBe(true);
    expect(r.inside[0]).toBeGreaterThanOrEqual(75);
    expect(r.inside[1]).toBeGreaterThanOrEqual(50);
    expect(r.outside).toBeLessThan(40);
    expect(r.searched).toEqual([true, false, 1]);
    expect(r.out).toEqual([true, 'town']);
    expect(r.passed).toBe(false);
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
                // (Not up the passage, a cell wide, nor down to the tier below)
                if (on.has(g.key(...n)) || Math.abs(g.riseOf(...q, ...n)) > 0.1) continue;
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

/*  On window too, for the ways down off the platform (see below): S, the cave's slides; top(x, y), how
    high it is there, m; up(x, y), the way up from a foot by the slides and flats that come down to it,
    [[x, y]], to the platform's height; down(x, y), c going down the slide there from above, turn by turn:
    {turns, at}. */
const onSlides = page => page.evaluate(() => {
    const mouth = cave('mouth'), m = g.maps.get('chasm_cave');
    put(mouth.x + 1, mouth.y);
    window.S = [...g.world.terrain.values()].filter(t => t.slide && g.mapAt(t.x, t.y) === m);
    window.top_ = (x, y) => g.standingTop(x, y) / hc.TERRAIN_STEPS_PER_METER;
    window.up = (x, y) => {
        const path = [[x, y]], seen = new Set([g.key(x, y)]);
        while (top_(...path.at(-1)) < 4.2) {
            const at = path.at(-1),
                n = g.neighbors(...at).filter(q => !seen.has(g.key(...q)) && g.isOpen(...q) && g.climbableAt(...q) && g.riseOf(...at, ...q) >= 0 && g.riseOf(...at, ...q) < 1)
                    .sort((p, q) => g.riseOf(...at, ...q) - g.riseOf(...at, ...p))[0];
            if (!n) break;
            path.push(n);
            seen.add(g.key(...n));
        }
        return path;
    };
    window.down = (x, y) => {
        let turns = 0;
        put(x, y);
        while (g.slideSpeed(c.x, c.y, c) && turns < 30) {
            g.turn++;
            g.tickSlides();
            turns++;
        }
        return {turns, at:[c.x, c.y]};
    };
});

// How far in a row the slides on a way go, [[x, y]]
const stretches = `w => w.map(q => g.slideAt(...q) ? 's' : '.').join('').split('.').filter(Boolean).map(s => s.length)`;

test('a slide to level 3, three jumps the other way across the chasm, in stretches of 3 and 4 hexes, none steep enough to hurt: so it can be climbed again', async ({page}) => {
    await onSlides(page);
    const r = await page.evaluate(stretches => {
        const m = g.maps.get('chasm_cave'), out = {}, runs = new Function('return ' + stretches)(), end = m.placeOf('way_deep'), b = [end.x - 1, end.y],
            // (Its lowest slide's the nearest to its end)
            low = S.slice().sort((a, q) => hc.hexDist(a, end) - hc.hexDist(q, end))[0], foot = g.slideDowns(low.x, low.y)[0], w = up(...foot), ledge = w.at(-1),
            mouth = cave('mouth'), there = way({x:mouth.x + 1, y:mouth.y}, {x:ledge[0], y:ledge[1]});
        out.jumps = there.slice(1).filter(([x, y], i) => hc.hexDist({x, y}, {x:there[i][0], y:there[i][1]}) > 1).length;
        out.top = top_(...ledge);
        out.runs = runs(w);
        out.steep = Math.max(...w.filter(q => g.slideAt(...q)).map(q => g.slideSteep(...q))) < 45;
        // (Each stretch ends on its flat)
        const first = w.at(-2);
        out.down = down(...first);
        out.stops = [g.slideAt(...out.down.at), w.some(q => q.join() === out.down.at.join())];
        out.down = out.down.turns;
        out.level = top_(...foot) === top_(...b);
        out.into = [g.mapAt(...g.step(...b, 1, 0)).id, Math.round(10 * g.riseOf(...b, ...g.step(...b, 1, 0))) / 10];
        out.holds = g.gameMap.rules.slideHolds;
        return out;
    }, stretches);
    expect(r).toEqual({jumps:3, top:4.2, runs:[3, 4, 3, 4], steep:true, down:2, stops:[0, true], level:true, into:['caverns_3', 0], holds:3});
});

test('a slide in an S from the platform down to a lower tier under the jumps to level 2, chasm two hexes wide at the least between it and the south wall', async ({page}) => {
    await onSlides(page);
    const r = await page.evaluate(stretches => {
        const out = {}, runs = new Function('return ' + stretches)(), m = g.maps.get('chasm_cave'),
            bones = [...g.world.ground.values()].filter(q => g.mapAt(q.x, q.y) === m && q.inventory.items.some(i => i.kind === 'bone_shards')),
            tier = new Set([g.key(bones[0].x, bones[0].y)]), todo = [[bones[0].x, bones[0].y]];
        for (const q of todo) {
            for (const n of g.neighbors(...q)) {
                if (tier.has(g.key(...n)) || !g.isOpen(...n) || top_(...n) !== top_(...q) || g.slideAt(...n)) continue;
                tier.add(g.key(...n));
                todo.push(n);
            }
        }
        out.size = todo.length;
        out.top = top_(...todo[0]);
        const foot = todo.find(q => g.neighbors(...q).some(n => g.slideDowns(...n).some(d => d.join() === q.join()))), w = up(...foot);
        out.runs = runs(w);
        out.from = top_(...w.at(-1));
        out.turns = new Set(w.filter(q => g.slideAt(...q)).map(q => g.slideAt(...q))).size;
        out.steep = Math.max(...w.filter(q => g.slideAt(...q)).map(q => g.slideSteep(...q))) < 45;
        out.down = tier.has(g.key(...(put(...w.at(-2)), down(...w.at(-2)), [c.x, c.y]))) || g.slideAt(c.x, c.y) === 0;
        // (South of it: chasm, or a pinnacle standing in it, for two rows)
        out.gap = todo.every(([x, y]) => [1, 2].every(k => [0, 1].every(j => {
            const q = [x - Math.floor((k + j) / 2), y + k];
            return tier.has(g.key(...q)) || g.isHole(...q) || top_(...q) >= top_(x, y) && g.neighbors(...q).every(n => g.isHole(...n) || tier.has(g.key(...n)));
        })));
        // (The jumps to level 2 go over it)
        out.over = todo.some(q => g.neighbors(...q).filter(n => g.isOpen(...n) && top_(...n) === 4.2 && g.neighbors(...n).every(k => tier.has(g.key(...k)))).length);
        out.bones = bones.length;
        return out;
    }, stretches);
    expect(r.size).toBeGreaterThan(20);
    expect({...r, size:0}).toEqual({size:0, top:-3, runs:[3, 3], from:4.2, turns:3, steep:true, down:true, gap:true, over:true, bones:2});
});

test('from the lower tier, two jumps to a slide of 30 hexes to level 5, past the marks of who\'s been: a check every turn, and no way back', async ({page}) => {
    await onSlides(page);
    const r = await page.evaluate(() => {
        const m = g.maps.get('chasm_cave'), out = {}, marks = [...g.world.fixtures.values()].find(f => f.subtype === 'scratched_rock'),
            first = g.neighbors(marks.x, marks.y).find(q => g.slideAt(...q)), ledge = g.neighbors(marks.x, marks.y).find(q => top_(...q) === top_(marks.x, marks.y) && !g.slideAt(...q)),
            end = m.placeOf('way_basalt'), all = g.slideEnd(c, ...first, [marks.x, marks.y]);
        // (A pinnacle two hexes from the ledge and from the tier, as high as the tier; down from it)
        const pin = g.jumpsFrom(...ledge).filter(j => !g.isHole(j.x, j.y) && top_(j.x, j.y) === -3)[0];
        out.pin = !!pin && g.jumpsFrom(pin.x, pin.y).some(j => top_(j.x, j.y) === -3 && g.neighbors(j.x, j.y).some(n => top_(...n) === -3 && g.isOpen(...n)));
        put(pin.x, pin.y);
        c.ap = 1e6;
        const can = (x, y) => g.jumpTargets(c).some(q => q.x === x && q.y === y);
        out.there = [can(...ledge), g.jumpDamage(c, ...ledge)];
        put(...ledge);
        out.back = can(pin.x, pin.y);
        out.slide = [all.cells, all.hole, all.falls, all.steep < 60];
        out.steep = all.path.slice(0, -1).every(q => g.slideSteep(...q) > g.gameMap.rules.slideHurts);
        const asked = [], check = g.skillCheck;
        g.skillCheck = (...args) => {
            asked.push(args[1]);
            return {success:true, roll:1, chance:90};
        };
        const {turns} = down(...first);
        g.skillCheck = check;
        out.checks = [asked.length === turns, turns];
        out.stone = [first, all.path.at(-2)].map(q => g.terrainAt(...q).solid);
        const b = [end.x - 1, end.y];
        out.into = [g.mapAt(...g.step(...b, 1, 0)).id, Math.round(10 * g.riseOf(...b, ...g.step(...b, 1, 0))) / 10, top_(...b) === top_(c.x, c.y)];
        return out;
    });
    expect(r).toEqual({
        pin:true, there:[true, 0], back:false, slide:[30, false, 0, true], steep:true, checks:[true, 9], stone:['cave_rock', 'basalt_wall'],
        into:['basalt_caverns_2', 0, true]
    });
});

test('from the bones at its other end, a leap down into a deep pool, which breaks the fall; a swim out, and a tunnel to level 8; nothing of it runs off', async ({page}) => {
    await onSlides(page);
    const r = await page.evaluate(() => {
        const m = g.maps.get('chasm_cave'), out = {}, pool = [...g.world.terrain.values()].filter(t => t.mix?.water > 2e6 && g.mapAt(t.x, t.y) === m),
            end = m.placeOf('way_obsidian'), b = [end.x - 1, end.y],
            bones = [...g.world.ground.values()].filter(q => g.mapAt(q.x, q.y) === m && q.inventory.items.some(i => i.kind === 'bone_shards')),
            leaps = bones.flatMap(q => g.jumpsFrom(q.x, q.y).filter(j => pool.some(t => t.x === j.x && t.y === j.y)).map(j => [q, j]));
        out.pool = [pool.length, pool.every(t => g.mustSwim(t.x, t.y, g.heightOf(c)))];
        const [q, j] = leaps[0], rim = g.neighbors(j.x, j.y).find(n => !g.liquidOn(...n));
        put(q.x, q.y);
        c.ap = 1e6;
        out.can = g.jumpTargets(c).some(t => t.x === j.x && t.y === j.y);
        out.drop = Math.round(top_(q.x, q.y) - top_(j.x, j.y) - g.liquidOn(j.x, j.y).mm / 1000);
        out.hurt = [g.jumpDamage(c, j.x, j.y), g.fallDamage(top_(q.x, q.y) - top_(...rim), ...rim)];
        const ml = () => Math.round(pool.reduce((n, t) => n + g.mixAt(t.x, t.y).water, 0) / 1e5);
        const was = ml();
        for (let i = 0; i < 30; i++) g.flowStep([m]);
        out.stays = ml() === was;
        // (Out of it, by its rim, to the tunnel, with no climb; and no way back up)
        const out_ = way({x:j.x, y:j.y}, {x:b[0], y:b[1]});
        out.walk = [!!out_, out_.slice(1).every(([x, y], i) => !g.isClimb(g.climbRiseOf(...out_[i], x, y, g.heightOf(c)), c))];
        out.into = [g.mapAt(...g.step(...b, 1, 0)).id, Math.round(10 * g.riseOf(...b, ...g.step(...b, 1, 0))) / 10];
        return out;
    });
    expect(r.hurt[0]).toBeLessThan(7);
    expect(r.hurt[1]).toBeGreaterThan(14);
    expect({...r, hurt:0}).toEqual({pool:[7, true], can:true, drop:11, hurt:0, stays:true, walk:[true, true], into:['obsidian_passages_2', 0]});
});

test('the way back up from there: with the ladder that lies on its shelf, three ledges, each 3.6 m over the last, taking it up each time, and a jump down over the chasm to the lower tier; no way down by it', async ({page}) => {
    await onSlides(page);
    const r = await page.evaluate(() => {
        const m = g.maps.get('chasm_cave'), out = {}, lies = [...g.world.ground.values()].find(q => g.mapAt(q.x, q.y) === m && q.inventory.items.some(i => i.kind === 'ladder')),
            it = lies.inventory.items.find(i => i.kind === 'ladder'), high = (x, y) => Math.round(10 * top_(x, y)) / 10, shelf = high(lies.x, lies.y),
            // (Where its ledges are: the ground that's so much higher, by the shelf or the last)
            walk = (x, y) => {
                const seen = new Map([[g.key(x, y), [x, y]]]);
                for (const [qx, qy] of seen.values()) for (const n of g.neighbors(qx, qy)) {
                    if (g.mapAt(...n) === m && g.isOpen(...n) && Math.abs(g.riseOf(qx, qy, ...n)) < 0.4) seen.set(g.key(...n), n);
                }
                return [...seen.values()];
            };
        c.inventory.items = [];
        put(lies.x, lies.y);
        c.ap = 1e6;
        out.took = g.playerTake(c, it.id) && g.ladderOf(c) === it;
        let level = walk(lies.x, lies.y);
        out.up = [];
        for (let n = 0; n < 3; n++) {
            const step = level.filter(q => !g.liquidOn(...q)).flatMap(q => g.neighbors(...q).filter(b => g.isOpen(...b) && Math.abs(g.riseOf(...q, ...b) - 3.6) < 0.05).map(b => [q, b])).find(([q]) => !g.fixtureAt(...q));
            if (!step) return {...out, stuck:n};
            const [q, b] = step;
            put(...q);
            c.ap = 1e6;
            const set = g.playerSetLadder(c, ...b), climb = g.climbsOf([[c.id, ...b]]).map(k => Math.round(10 * k.rise) / 10);
            put(...b);
            c.ap = 1e6;
            out.up.push([set, climb, g.playerTakeLadder(c, ...q), g.ladderOf(c) === it]);
            level = walk(...b);
        }
        // (A jump from there to the tier, a little down; too high to jump back)
        const js = level.flatMap(q => g.jumpsFrom(...q).filter(j => g.isOpen(j.x, j.y) && Math.abs(high(...q) - high(j.x, j.y) - 0.6) < 0.05).map(j => [q, j])), [q, j] = js[0];
        put(...q);
        c.ap = 1e6;
        out.jump = [g.jumpTargets(c).some(t => t.x === j.x && t.y === j.y), g.jumpDamage(c, j.x, j.y) < 3, g.adjacent({x:q[0], y:q[1]}, j)];
        put(j.x, j.y);
        out.back = g.jumpTargets(c).some(t => t.x === q[0] && t.y === q[1]);
        out.shelf = Math.round(10 * (high(j.x, j.y) - shelf)) / 10;
        return out;
    });
    const once = [true, [0.6], true, true];
    expect(r).toEqual({took:true, up:[once, once, once], jump:[true, true, false], back:false, shelf:10.2});
});

test('by the foot of the slide to level 5, a lift: its lever on it, up 43.2 m to a drift to the tunnel to level 2, no step of it a climb; down it again; no other way onto it from above till then', async ({page}) => {
    await onSlides(page);
    const r = await page.evaluate(() => {
        const m = g.maps.get('chasm_cave'), e = m.elevators.get('lift'), out = {cells:e.cells.length}, foot = m.placeOf('way_basalt'), top = m.placeOf('way_down'),
            lever = [...g.world.fixtures.values()].find(f => f.works === 'lift'), on = e.cells.find(([x, y]) => g.adjacent({x, y}, lever)),
            easy = w => !!w && w.slice(1).every(([x, y], i) => !g.isClimb(g.climbRiseOf(...w[i], x, y, g.heightOf(c)), c));
        out.to = easy(way({x:foot.x - 1, y:foot.y}, {x:on[0], y:on[1]}));
        out.above = g.fallDamage(43, ...on) > 50;
        put(...on);
        const hp = g.hpOf(c);
        c.ap = 1e6;
        out.pull = g.playerPullLever(c, lever.x, lever.y);
        out.turns = 0;
        do {
            g.tickElevators();
            out.turns++;
        } while (g.elevatorMoves(e) && out.turns < 50);
        out.at = [top_(c.x, c.y), g.hpOf(c) === hp];
        out.out = easy(way({x:on[0], y:on[1]}, {x:top.x - 1, y:top.y}));
        g.playerPullLever(c, lever.x, lever.y);
        for (let i = 0; i < 8; i++) g.tickElevators();
        out.down = top_(c.x, c.y);
        return out;
    });
    expect(r).toEqual({cells:3, to:true, above:true, pull:true, turns:8, at:[0.3, true], out:true, down:-42.9});
});

test('the slab under some of the bones on the lower tier (Maynard, 1-1): it goes down to the shelf by the pool with whoever steps on it, and up again once they\'re off it; no way up by it', async ({page}) => {
    await onSlides(page);
    const r = await page.evaluate(() => {
        const e = g.maps.get('chasm_cave').elevators.get('slab'), [slab] = e.cells, out = {cells:e.cells.length, bones:g.groundAt(...slab).inventory.items.some(i => i.kind === 'bone_shards')},
            flat = q => g.neighbors(...q).filter(n => g.isOpen(...n) && !g.liquidOn(...n) && Math.abs(g.riseOf(...q, ...n)) < 0.1),
            tier = flat(slab)[0], hp = g.hpOf(c), tick = n => Array.from({length:n}, () => (g.tickElevators(), top_(...slab)));
        put(...tier);
        out.rests = tick(2);
        put(...slab);
        out.down = tick(4);
        out.at = [top_(c.x, c.y), g.hpOf(c) === hp];
        const shelf = flat(slab);
        out.off = shelf.length;
        put(...shelf[0]);
        out.up = tick(1);
        // (Back on it as it goes: down again, never up)
        put(...slab);
        out.again = tick(2);
        put(...shelf[0]);
        out.home = tick(4);
        // (Nor by something put on it: it holds it down)
        out.load = g.elevatorLoad(e) < 2;
        return out;
    });
    expect(r).toEqual({cells:1, bones:true, rests:[-3, -3], down:[-6.4, -9.8, -13.2, -13.2], at:[-13.2, true], off:expect.any(Number),
        up:[-9.8], again:[-13.2, -13.2], home:[-9.8, -6.4, -3, -3], load:true});
    expect(r.off).toBeGreaterThan(0);
});
