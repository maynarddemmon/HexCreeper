/* global g, c, slide, put, turns, slope, was */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, T, CONFIRM, CANCEL} from './helpers.mjs';

/*  Slides (Maynard, 12-31; see js/hc/model/Slides.js): ground that slopes, down which pieces, items
    and liquids go at a turn's end, the steeper the further.

    On window, on a cleared board (flat stone): g, c (your core); slope(cells), ground laid by hand,
    each [x, y, top (meters), slide (an hour, or null), mix, hole]; slide(n, drop, {hour, from, mix,
    end}), a slide straight down from your core's cell, n hexes, each drop m lower than the last, the
    first as much below the core, to open floor as far below again (or end, its top): its cells'
    [x, y], the core's first and the floor's last; put(x, y, p), a piece there (your core) from
    nowhere; turns(n, p), where p is after each of n turns' ends. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        window.g = hc.app.game;
        window.c = g.getPlayerCore();
        Object.assign(g.gameMap.rules, {slideHurts:45, slideFalls:64, slideLeast:15, slideSlip:1});
        c.fixedHp = 50;
        g.syncVitals(c);
        g.setHp(c, Infinity);
        window.slope = cells => {
            for (const [x, y, top, hour = null, mix = null, hole = false] of cells) {
                g.world.terrain.set(g.key(x, y), hole ? g.makeHole(x, y, 'chasm') : g.makeTerrain(x, y, {top:Math.round(top * 10), slide:hour, mix}));
            }
            g.world.changed();
        };
        // (Which way an hour goes: an even one down a corner, left and right in turn)
        const ways = {1:[[1, -1]], 3:[[1, 0]], 5:[[0, 1]], 7:[[-1, 1]], 9:[[-1, 0]], 11:[[0, -1]], 6:[[0, 1], [-1, 1]], 12:[[0, -1], [1, -1]]};
        window.slide = (n, drop, {hour = 5, top = 2.5, mix = null, end = null, hole = false} = {}) => {
            const cells = [[c.x, c.y]];
            for (let i = 0; i <= n; i++) {
                const [dx, dy] = ways[hour][i % ways[hour].length], [x, y] = cells.at(-1);
                cells.push([x + dx, y + dy]);
            }
            slope(cells.map(([x, y], i) => i === 0 ? [x, y, top] : i > n ? [x, y, end ?? top - drop * i, null, null, hole] : [x, y, top - drop * i, hour, mix]));
            return cells;
        };
        window.put = (x, y, p = c) => {
            g.world.board.delete(g.key(p.x, p.y));
            [p.x, p.y] = [x, y];
            delete p.slid;
            g.world.board.set(g.key(x, y), p.id);
            g.world.changed();
        };
        window.turns = (n, p = c) => Array.from({length:n}, () => {
            g.turn++;
            g.tickSlides();
            return [p.x, p.y];
        });
    });
});

test('steeper, faster: a hex a turn at 15 degrees, 2 at 30, 3 at 45, 5 at 75, 6 from 82.5; nothing under 15; and as steep as the drop to the next hex is over a meter', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, [, a] = slide(3, 1);
        out.rule = [14.9, 15, 22, 23, 30, 45, 60, 75, 82, 82.5, 90].map(degrees => degrees < 15 ? 0 : g.rule('slideHexes', {degrees}));
        out.steep = [1, 0.6, 0.3, 0.2, 0].map(drop => {
            slide(3, drop);
            return [Math.round(g.slideSteep(...a)), g.slideSpeed(...a)];
        });
        out.flat = [g.slideSpeed(c.x, c.y), g.slideAt(c.x, c.y)];
        return out;
    });
    expect(r.rule).toEqual([0, 1, 1, 2, 2, 3, 4, 5, 5, 6, 6]);
    expect(r.steep).toEqual([[45, 3], [31, 2], [17, 1], [11, 0], [0, 0]]);
    expect(r.flat).toEqual([0, 0]);
});

test('onto it, it\'s no climb; at the turn\'s end it takes you down, as far as it\'s steep, off its end and no further, and does you no harm; every hex of it shown', async ({page}) => {
    const r = await page.evaluate(() => {
        const cells = slide(5, 1, {top:2}), out = {}, log = g.combatLog.length, hp = g.hpOf(c);
        c.ap = 1e6;
        out.climb = g.climbsOf([[c.id, ...cells[1]]]).length;
        out.step = g.act(c, ...cells[1]);
        const at = turns(4);
        out.at = at.map(p => cells.findIndex(q => q[0] === p[0] && q[1] === p[1]));
        out.log = g.combatLog.slice(log).filter(l => l.kind === 'slid').map(l => l.cells);
        out.unhurt = g.hpOf(c) === hp;
        out.board = g.pieceAt(...cells.at(-1)) === c && !g.pieceAt(...cells[1]);
        return out;
    });
    expect(r).toEqual({climb:0, step:true, at:[4, 6, 6, 6], log:[3, 2], unhurt:true, board:true});
});

test('each hex takes as much of the turn as it\'s steep: one that flattens out slows it down, and what\'s left of the turn takes it on', async ({page}) => {
    const r = await page.evaluate(() => {
        const [a, b, d, e, f, h] = slide(4, 0.3);
        // (Two at 45 degrees, 3.3 tenths each, then 17, a whole turn's worth: begun, it's made)
        slope([[...a, 2.6], [...b, 1.6, 5], [...d, 0.6, 5], [...e, -0.4, 5], [...f, -0.7, 5], [...h, -1]]);
        put(...b);
        return turns(3).map(p => [a, b, d, e, f, h].findIndex(q => q[0] === p[0] && q[1] === p[1]));
    });
    expect(r).toEqual([4, 5, 5]);
});

test('toward a corner, it goes out on the side it came in from: so straight down, left and right in turn; from neither side, either', async ({page}) => {
    const r = await page.evaluate(() => {
        const {x, y} = c, out = {}, at = (dx, dy) => [x + dx, y + dy],
            lay = () => slope([...hc.hex.disk(x, y + 2, 4).map(q => [q.x, q.y, 2 - (q.y - y), 6])]),
            // (One hex of it, then flat floor)
            one = () => slope([...hc.hex.disk(x, y, 3).map(q => [q.x, q.y, 0]), [x, y, 0.4, 6]]);
        g.gameMap.rules.slideHexes = '1';
        // (In from the left, out on the left, which is in from the right of the next)
        const go = from => {
            lay();
            put(...at(...from));
            c.slid = 0;
            g.applyMoves(c, [[c.id, x, y]]);
            return turns(4).map(([px, py]) => [px - x, py - y]);
        };
        out.left = go([0, -1]);
        out.right = go([1, -1]);
        const sides = new Set();
        for (let i = 0; i < 40 && sides.size < 2; i++) {
            one();
            put(x, y);
            sides.add(turns(1)[0].join());
        }
        out.either = [...sides].map(s => s.split(',').map(Number)).map(([px]) => px - x).sort();
        return out;
    });
    expect(r.left).toEqual([[-1, 1], [-1, 2], [-2, 3], [-2, 4]]);
    expect(r.right).toEqual([[0, 1], [-1, 2], [-1, 3], [-2, 4]]);
    expect(r.either).toEqual([-1, 0]);
});

test('a lip no more than a step is no matter at its foot; a higher one isn\'t gone over, but to one side if that\'s lower; walled in, it stays, till it climbs out', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, e0 = {x:c.x, y:c.y}, cells = slide(3, 0.6, {end:0.9}), foot = cells[3], end = cells[4], [fx, fy] = foot, is = (p, q) => p[0] === q[0] && p[1] === q[1];
        // (Its last hex at 0.7, the floor past it 0.2 up)
        put(...foot);
        out.step = is(turns(1)[0], end);
        // (A meter up: and all round it but one beside it)
        const ring = g.neighbors(fx, fy), side = [fx + 1, fy], low = [fx - 1, fy + 1];
        slope([...ring.filter(q => !is(q, cells[2])).map(q => [...q, 2]), [...low, 0.5]]);
        put(...foot);
        out.aside = is(turns(1)[0], low);
        slope([[...low, 2]]);
        put(...foot);
        out.stuck = is(turns(3)[2], foot);
        // (It's a climb out)
        out.climbs = g.climbsOf([[c.id, ...side]]).length;
        // (Somebody at its foot: it waits behind, and goes on once they've gone)
        put(e0.x, e0.y);
        slide(3, 0.6);
        slope(ring.filter(q => !is(q, cells[2]) && !is(q, end)).map(q => [...q, 2]));
        const e = g.addPiece('core', 'enemy', ...end);
        put(...foot);
        out.behind = is(turns(1)[0], foot);
        put(e0.x + 8, e0.y, e);
        out.on = is(turns(1)[0], end);
        return out;
    });
    expect(r).toEqual({step:true, aside:true, stuck:true, climbs:1, behind:true, on:true});
});

test('two that slope into each other keep what\'s in them; several pieces on one go down together, in order', async ({page}) => {
    const r = await page.evaluate(() => {
        const {x, y} = c, out = {};
        slope([...hc.hex.disk(x, y, 4).map(q => [q.x, q.y, 3]), [x, y, 0, 3], [x + 1, y, 0, 9], [x - 1, y, 1, 3]]);
        put(x - 1, y);
        out.pit = turns(3).map(([px]) => px - x);
        const cells = slide(6, 0.6), is = p => cells.findIndex(q => q[0] === p.x && q[1] === p.y),
            [a, b] = [1, 2].map(i => g.addPiece('core', 'enemy', ...cells[i + 1]));
        put(...cells[1]);
        out.train = Array.from({length:4}, () => {
            turns(1);
            return [is(b), is(a), is(c)];
        });
        return out;
    });
    expect(r.pit).toEqual([0, 0, 0]);
    // (2 hexes a turn; the first off the end is in the way of the rest, or they're put to one side)
    expect(r.train[0]).toEqual([5, 4, 3]);
    expect(r.train[1]).toEqual([7, 6, 5]);
});

test('what lies on it makes it steeper by how slick it is, however thin; crampons and sure feet make less of that; a gentle ramp, oiled, is a slide', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, [, a] = slide(3, 0.2), wet = mix => {
                slide(3, 0.2, {mix});
                return [Math.round(g.slideSlick(...a, c)), g.slideSpeed(...a, c)];
            };
        out.dry = wet(null);
        out.water = wet({water:200}); // (0.2 mm: too thin to slip on, anywhere else)
        out.oil = wet({oil:200});
        const grip = g.gripOf;
        g.gripOf = () => ({slip:0.25, moveCost:1});
        out.crampons = wet({oil:200});
        g.gripOf = grip;
        const has = g.traitHas;
        g.traitHas = (p, what) => what === 'sureFooted' || has.call(g, p, what);
        out.sure = wet({oil:200});
        out.things = g.slideSpeed(...a);
        g.traitHas = has;
        // (And harder to climb back up: 30 for the oil)
        const cells = slide(3, 1), up = () => g.climbsOf([[c.id, ...cells[1]]])[0].difficulty;
        put(...cells[2]);
        const dry = up();
        slide(3, 1, {mix:{oil:200}});
        slope([[c.x, c.y, 0.5, 5, {oil:200}], [...cells[1], 1.5, 5, {oil:200}]]);
        out.harder = up() - dry;
        return out;
    });
    expect(r).toEqual({dry:[0, 0], water:[6, 1], oil:[30, 3], crampons:[8, 1], sure:[0, 0], things:3, harder:30});
});

test('past 45 degrees of its own, a Climbing check for the turn: made, unhurt; failed, it falls some of it and ends up prone; slick makes that harder, but no gentle slope hurts for being slick', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, go = (drop, success, mix = null) => {
            const cells = slide(4, drop, {top:3, mix}), asked = [], check = g.skillCheck, log = g.combatLog.length;
            put(...cells[1]);
            g.standUp(c);
            g.setHp(c, Infinity);
            const hp = g.hpOf(c);
            g.skillCheck = (p, skill, difficulty) => {
                asked.push([skill, Math.round(difficulty)]);
                return {success, roll:success ? 1 : 90, chance:50};
            };
            g.gameMap.rules.climbFallShare = 'miss / 100';
            g.gameMap.rules.fallDamage = 'Math.floor(1.5 * height)';
            turns(1);
            g.skillCheck = check;
            return {asked, lost:hp - g.hpOf(c), prone:g.isProne(c), log:g.combatLog.slice(log).map(l => l.kind).filter(k => ['slid', 'fall'].includes(k))};
        };
        g.gameMap.rules.slideDifficulty = 'degrees / 3 - 40 + slip';
        out.gentle = go(0.9, false);
        out.oiled = go(0.4, false, {oil:200});
        out.made = go(1.2, true);
        out.failed = go(1.2, false);
        out.slick = go(1.2, true, {oil:200}).asked;
        return out;
    });
    expect(r.gentle).toEqual({asked:[], lost:0, prone:false, log:['slid']});
    expect(r.oiled).toEqual({asked:[], lost:0, prone:false, log:['slid']});
    expect(r.made).toEqual({asked:[['climbing', -23]], lost:0, prone:false, log:['slid']});
    // (3 hexes at 50 degrees, 3.6 m down; missed by 40, so it falls 1.44 m of that, for 2)
    expect(r.failed).toEqual({asked:[['climbing', -23]], lost:2, prone:true, log:['slid', 'fall']});
    expect(r.slick).toEqual([['climbing', 7]]);
});

test('climbing up it is a check for each hex, however low; made, it holds on and isn\'t slid back that turn; failed, or the turn after, it slides as usual', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, cells = slide(6, 0.3), is = () => cells.findIndex(q => q[0] === c.x && q[1] === c.y), check = g.skillCheck;
        let made = true;
        g.skillCheck = () => ({success:made, roll:made ? 1 : 90, chance:50});
        g.gameMap.rules.slideHolds = 1;
        const climb = i => {
            c.ap = 1e6;
            g.act(c, ...cells[i]);
            return is();
        };
        put(...cells[7]);
        // (0.3 m up: no climb, anywhere else)
        out.asks = [g.isClimb(0.3, c), g.climbsOf([[c.id, ...cells[6]]]).length];
        out.up = [climb(6), climb(5)];
        // (A hex a turn: held, then not)
        out.held = Array.from({length:2}, () => {
            turns(1);
            return is();
        });
        // (Two in a turn, the second failed: it stays where the first got it, and slides)
        put(...cells[6]);
        out.two = [climb(5), (made = false, climb(4))];
        turns(1);
        out.slid = is();
        // (More turns of it, by the rule)
        g.gameMap.rules.slideHolds = 3;
        made = true;
        put(...cells[5]);
        climb(4);
        out.longer = Array.from({length:4}, () => {
            turns(1);
            return is();
        });
        g.skillCheck = check;
        return out;
    });
    expect(r).toEqual({asks:[false, 1], up:[6, 5], held:[5, 6], two:[5, 5], slid:6, longer:[4, 4, 4, 5]});
});

test('steeper than 2 m a hex it\'s a fall, with no check; and into a hole, the end of it', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, cells = slide(2, 0.6, {end:-1.7}), hp = g.hpOf(c);
        g.gameMap.rules.fallDamage = 'Math.floor(1.5 * height)';
        put(...cells[2]);
        out.at = turns(1)[0].join() === cells[3].join();
        out.lost = hp - g.hpOf(c);
        const e = g.addPiece('core', 'enemy', ...slide(2, 0.6, {hole:true})[1]), log = g.combatLog.length;
        turns(1, e);
        out.gone = !g.pieces.has(e.id);
        out.log = g.combatLog.slice(log).filter(l => l.kind === 'slid-in').map(l => l.hole);
        return out;
    });
    expect(r).toEqual({at:true, lost:4, gone:true, log:['chasm']});
});

test('what lies on it slides, as fast, and into a hole is gone; not over a lip', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, cells = slide(4, 1), lie = (x, y) => g.groundAt(x, y)?.inventory.items.map(i => [i.kind, i.count]) ?? [],
            drop = (x, y) => g.addItem(g.groundAt(x, y, true), g.makeItem('rock', 3), true);
        put(c.x + 5, c.y);
        drop(...cells[1]);
        turns(1);
        out.first = [lie(...cells[1]), lie(...cells[4])];
        turns(1);
        out.then = lie(...cells[5]);
        g.gameMap.ground.clear();
        slide(2, 1, {hole:true});
        return out;
    });
    expect(r.first).toEqual([[], [['rock', 3]]]);
    expect(r.then).toEqual([['rock', 3]]);
});

test('a loose fixture slides with what\'s in it, in the way of who\'s behind it; what\'s built in, or another in its way, stops it; into a hole it\'s gone', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, {x, y} = c, fixtures = g.gameMap.fixtures, at = f => cells.findIndex(q => q[0] === f.x && q[1] === f.y),
            add = ([fx, fy], kind) => {
                const f = g.makeFixture(fx, fy, kind, hc.makeRng(1));
                f.revealedAt = 0;
                fixtures.set(g.key(fx, fy), f);
                return f;
            };
        for (const kind of ['chest', 'table']) hc.fixtures.get(kind).loose = true; // (as the data has them)
        let cells = slide(6, 0.6);
        const chest = add(cells[2], 'chest'), rock = g.makeItem('rock', 2);
        chest.inventory.items = [rock];
        put(...cells[1]);
        // (2 hexes a turn, each: your core behind it, all the way)
        out.both = Array.from({length:2}, () => {
            turns(1);
            return [at(chest), at(c)];
        });
        out.kept = [fixtures.get(g.key(...cells[6])) === chest, fixtures.has(g.key(...cells[2])), chest.inventory.items[0] === rock];
        fixtures.clear();
        put(x, y);
        // (A door stays; and a table stops short of it)
        const door = add(cells[4], 'wooden_door'), table = add(cells[1], 'table');
        for (const q of [3, 4].flatMap(i => g.neighbors(...cells[i]))) if (!cells.some(p => p[0] === q[0] && p[1] === q[1])) slope([[...q, 3]]);
        turns(3);
        out.stopped = [at(door), at(table)];
        fixtures.clear();
        cells = slide(2, 0.6, {hole:true});
        add(cells[1], 'chest');
        const log = g.combatLog.length;
        turns(2);
        out.gone = [[...fixtures.values()].length, g.combatLog.slice(log).map(l => l.kind)];
        return out;
    });
    expect(r).toEqual({both:[[4, 3], [6, 5]], kept:[true, false, true], stopped:[4, 3], gone:[0, ['fixture-lost']]});
    const {fixtures} = readData('environs.json5', {real:true});
    expect(['chest', 'table', 'wooden_door', 'altar', 'wall_torch'].map(id => !!fixtures[id].loose)).toEqual([true, true, false, false, false]);
});

test('liquid runs down it and nowhere else, as far in a turn as it\'s steep, leaving its film; none of it\'s lost', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, cells = slide(4, 1), [, a] = cells, ml = (x, y) => Math.round(g.mixAt(x, y)?.water ?? 0);
        // (The floor round it as low as its foot, so there's lower ground beside it all the way)
        const on = new Set(cells.map(q => g.key(...q)));
        slope(hc.hex.disk(...a, 7).filter(q => !on.has(g.key(q.x, q.y))).map(q => [q.x, q.y, -2.5]));
        g.addToMix(...a, {water:20000});
        g.flowStep([g.gameMap]);
        out.slide = cells.map(q => ml(...q));
        out.beside = hc.hex.disk(...a, 7).filter(q => !on.has(g.key(q.x, q.y))).reduce((n, q) => n + ml(q.x, q.y), 0);
        out.all = Math.abs(out.slide.reduce((n, v) => n + v, 0) - 20000) < 30; // (but what dried)
        return out;
    });
    expect(r.beside).toBe(0);
    expect(r.all).toBe(true);
    // (Poured on its first hex: three on, in a turn; its film on those it ran over)
    expect(r.slide[4]).toBeGreaterThan(18000);
    expect(r.slide.slice(1, 4).every(v => v > 100 && v < 1000)).toBe(true);
    expect([r.slide[0], r.slide[5]]).toEqual([0, 0]);
});

test('routes: Go to keeps off it; no way is up one; a follower comes down it after its leader; enemies go down, not up', async ({page}) => {
    const r = await page.evaluate(() => {
        const cells = slide(3, 1, {top:2}), out = {}, top = cells[0], foot = cells.at(-1);
        // (A cliff nobody can climb either side: the slide's the only way)
        const on = new Set(cells.map(q => g.key(...q)));
        for (const q of hc.hex.disk(...cells[2], 9)) {
            const k = g.key(q.x, q.y);
            if (!on.has(k) && q.y >= cells[1][1] && q.y <= cells[3][1]) g.world.terrain.set(k, g.makeWall(q.x, q.y, 'stone_wall'));
            else if (!on.has(k) && q.y > cells[3][1]) slope([[q.x, q.y, -2]]);
            else if (!on.has(k)) slope([[q.x, q.y, 2]]);
        }
        for (const q of hc.hex.disk(...cells[2], 12)) if (hc.hexDist(q, {x:cells[2][0], y:cells[2][1]}) > 9) g.world.terrain.set(g.key(q.x, q.y), g.makeWall(q.x, q.y, 'stone_wall'));
        g.world.changed();
        for (const q of hc.hex.disk(...cells[2], 12)) g.gameMap.seenCells.add(g.key(q.x, q.y));
        out.goTo = g.searchRoute(c, (x, y) => x === foot[0] && y === foot[1], false);
        out.after = g.downSlides(() => g.searchRoute(c, (x, y) => x === foot[0] && y === foot[1], false))?.length;
        put(...foot);
        out.up = g.downSlides(() => g.searchRoute(c, (x, y) => x === top[0] && y === top[1], false));
        // (How far each end is from your core, for an enemy)
        out.toFoot = g.distanceField([{x:foot[0], y:foot[1]}], 20).has(g.key(...top));
        out.toTop = g.distanceField([{x:top[0], y:top[1]}], 20).has(g.key(...foot));
        return out;
    });
    expect(r).toEqual({goTo:null, after:4, up:null, toFoot:true, toTop:false});
});

test('a layout\'s "slide", turned and mirrored with it; kept in a save; dug into, gone; a bad one left out with a warning', async ({page}) => {
    const r = await page.evaluate(() => {
        const K = hc.layoutKit, out = {},
            layout = K.parseLayout({rows:['a'], legend:{a:{height:1, slide:5}}}, 'test', true),
            hour = (turn, mirror) => K.orient(layout, 0, 0, turn, mirror)[0][2].slide;
        out.turned = [0, 1, 2, 3, 4, 5].map(t => hour(t, false));
        out.mirrored = [0, 1].map(t => hour(t, true));
        out.corners = [12, 2, 6].map(h => [hc.slides.turnHour(h, 1, false), hc.slides.turnHour(h, 0, true)]);
        const warned = [], warn = console.warn;
        console.warn = (...args) => warned.push(args.join(' '));
        out.bad = [{slide:13}, {slide:0}, {slide:5, hole:'chasm'}].map(e => K.parseLayout({rows:['a b'], legend:{a:e, b:{}}}, 'test', true).legend.a ?? null);
        console.warn = warn;
        out.warned = warned.filter(w => w.includes('slide')).length;
        const [, a] = slide(2, 1), copy = new hc.Game();
        c.slid = -1;
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.saved = [copy.slideAt(...a), copy.getPlayerCore().slid];
        g.lowerFloor(...a, 1e6);
        out.dug = g.slideAt(...a);
        return out;
    });
    expect(r).toEqual({
        turned:[5, 7, 9, 11, 1, 3], mirrored:[7, 9], corners:[[2, 12], [4, 10], [8, 6]], bad:[null, null, null], warned:3, saved:[5, -1], dug:0
    });
});

test('its status says how steep and how fast it is; one that ends in a hole asks before you go', async ({page}) => {
    const r = await page.evaluate(() => {
        const text = (drop, mix) => {
            const [, a] = slide(3, drop, {mix});
            return hc.statusText.statusAt(...a);
        };
        return [text(0.5), text(0.2), text(0.2, {oil:200}), text(1.2)];
    });
    expect(r[0]).toContain(T('status-slide', T('status-slide-degrees', 27), 2));
    expect(r[1]).toContain(T('status-slide-gentle', T('status-slide-degrees', 11)));
    expect(r[2]).toContain(T('status-slide', T('status-slide-slick', 11, 30), 3));
    expect(r[3]).toContain(T('status-slide', T('status-slide-degrees', 50), 3));
    expect(r[3]).toMatch(new RegExp(T('status-slide-steep', '\\d+')));
    const before = await page.evaluate(() => {
        const cells = slide(3, 0.6, {hole:true});
        for (const q of cells) g.gameMap.seenCells.add(g.key(...q));
        window.was = [c.x, c.y];
        c.ap = 1e6;
        hc.app.stepInto(c, ...cells[1]);
        return c.x === was[0] && c.y === was[1];
    });
    expect(before).toBe(true);
    await expect(page.getByText(T('dlg-slide-hole'))).toBeVisible();
    await page.getByText(CANCEL).click();
    expect(await page.evaluate(() => [c.x, c.y].join() === was.join())).toBe(true);
    await page.evaluate(() => {hc.app.stepInto(c, was[0], was[1] + 1);});
    await page.getByText(CONFIRM).click();
    await expect.poll(() => page.evaluate(() => [c.x, c.y].join() === was.join())).toBe(false);
});
