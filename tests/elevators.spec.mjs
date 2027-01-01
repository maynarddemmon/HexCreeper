/* global g, c, m, put, lift, turn, top_ */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage, hexBtn, T, readData} from './helpers.mjs';

/*  Elevators (Maynard, 12-31: "a hex that goes up/down based on a timing pattern and/or a
    trigger"; see js/hc/model/Elevators.js).

    On window, on a cleared board (flat stone), your core, c, at (0, 0), of game g, its map m:
    put(x, y); lift(spec, cells, plates), an elevator of those hexes, and its pressure plates, as
    a map's file would have it;
    turn(n), n turns' ends for what moves (only that); top_(x, y), how high it is there, m. */
// (From the start, not resized: a cell's place on the page is wrong till the view's seen it)
test.use({viewport:{width:1400, height:850}});

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        window.g = hc.app.game;
        window.c = g.getPlayerCore();
        window.m = g.gameMap;
        window.put = (x, y, p = c) => {
            g.world.board.delete(g.key(p.x, p.y));
            [p.x, p.y] = [x, y];
            g.world.board.set(g.key(x, y), p.id);
            g.world.changed();
        };
        put(0, 0);
        window.lift = (spec, cells = [[1, 0]], plates = [], id = 'lift') => {
            m.def = {...m.def, elevators:{...m.def?.elevators, [id]:spec}};
            const e = hc.elevatorsOf(hc.parseElevators({[id]:spec}, 'test'), m.frame()).get(id);
            m.elevators.set(id, e);
            for (const [x, y] of cells) new hc.MapCells(g, m).setElevator(x - m.origin[0], y, id);
            for (const [x, y] of plates) new hc.MapCells(g, m).setPlate(x - m.origin[0], y, id);
            g.world.changed();
            return e;
        };
        window.turn = (n = 1) => {for (let i = 0; i < n; i++) g.tickElevators();};
        window.top_ = (x, y) => g.standingTop(x, y) / 10;
    });
});

test('a timing pattern: it stands so many turns at each stop, then goes on, so far a turn, to the last and back; what\'s on it with it', async ({page}) => {
    const r = await page.evaluate(() => {
        const e = lift({stops:[0, 2, 5], speed:2, waits:[2, 1, 3]}, [[1, 0], [2, 0]]), out = [];
        put(1, 0);
        g.addItem(g.groundAt(2, 0, true), g.makeItem('dagger', 1), true);
        const hp = g.hpOf(c);
        for (let i = 0; i < 16; i++) {
            turn();
            out.push(top_(1, 0));
        }
        return {out, both:top_(2, 0) === top_(1, 0), still:[c.x, c.y, g.hpOf(c) === hp, g.groundAt(2, 0).inventory.items.length], words:g.elevatorWords(e)};
    });
    expect(r.out).toEqual([0, 0, 2, 2, 4, 5, 5, 5, 5, 3, 2, 2, 0, 0, 0, 2]);
    expect(r).toMatchObject({both:true, still:[1, 0, true, 1], words:{name:'platform', up:true, moves:0, turns:1, weight:null}});
});

test('a lever: on it, it sends it on, or back as it goes; off it, it calls it to where the lever is, or sends it on; an action; with a wait, it comes back by itself', async ({page}) => {
    const r = await page.evaluate(() => {
        const e = lift({stops:[0, 6], speed:2, waits:[null, 2]}, [[1, 0], [2, 0]]), out = {},
            lever = (x, y, works = 'lift') => {
                const f = g.makeFixture(x, y, 'lever', hc.makeRng(1));
                Object.assign(f, {works, revealedAt:0, facing:1});
                m.fixtures.set(g.key(x, y), f);
                g.world.changed();
                return f;
            }, tops = n => Array.from({length:n}, () => (turn(), top_(1, 0)));
        const f = lever(2, 0);
        lever(0, 1);
        out.far = g.useActions(c, 2, 0);
        out.near = g.useActions(c, 0, 1);
        out.still = tops(5);
        put(2, 0);
        c.ap = 1000;
        out.on = [g.useActions(c, 2, 0), g.playerUse(c, 2, 0, 'pull-lever'), c.ap, f.state.thrown];
        out.up = tops(2);
        g.playerPullLever(c, 2, 0);
        out.back = tops(3);
        g.playerPullLever(c, 2, 0);
        out.all = tops(9);
        // (Called, from the ground: it's there, so it goes; then back to it, though it's on its way up)
        put(0, 0);
        g.playerPullLever(c, 0, 1);
        out.sent = tops(2);
        g.playerPullLever(c, 0, 1);
        out.called = tops(3);
        // (Coming already, it still comes)
        g.playerPullLever(c, 0, 1);
        turn(3);
        g.playerPullLever(c, 0, 1);
        turn();
        g.playerPullLever(c, 0, 1);
        out.comes = [e.to, tops(1)];
        // (One that works nothing isn't one)
        lever(0, 1, 'none');
        out.none = g.useActions(c, 0, 1);
        return out;
    });
    expect(r).toEqual({far:[], near:['pull-lever'], still:[0, 0, 0, 0, 0], on:[['pull-lever'], true, 900, true], up:[2, 4], back:[2, 0, 0],
        all:[2, 4, 6, 6, 6, 4, 2, 0, 0], sent:[2, 4], called:[2, 0, 0], comes:[0, [2]], none:[]});
});

test('a weight: it goes to its last stop with so much on it, and back without; a piece with what it carries, what lies there, a chest with what\'s in it', async ({page}) => {
    const r = await page.evaluate(() => {
        Object.assign(hc.fixtures.get('chest'), {loose:true, weight:40000});
        const e = lift({stops:[0, -3], speed:3, weight:45}), out = [];
        out.push(g.elevatorLoad(e));
        turn();
        out.push(top_(1, 0));
        put(1, 0);
        turn();
        out.push(top_(1, 0), Math.round(g.elevatorLoad(e)) === Math.round(g.weightOf(c)));
        put(0, 0);
        turn();
        out.push(top_(1, 0));
        const f = g.makeFixture(1, 0, 'chest', hc.makeRng(1));
        f.inventory = {items:[]};
        m.fixtures.set(g.key(1, 0), f);
        turn();
        out.push(Math.round(g.elevatorLoad(e)), top_(1, 0));
        g.addItem(f, g.makeItem('rock', 20), true);
        turn(2);
        out.push(g.elevatorLoad(e) >= 45, top_(1, 0));
        return out;
    });
    expect(r).toEqual([0, 0, -3, true, 0, 40, 0, true, -3]);
});

test('a pressure plate (Maynard, 1-1): what\'s on it, and its others, sends the platform, not what\'s on that; anyone\'s weight; saved; can\'t be dug; says so', async ({page}) => {
    const r = await page.evaluate(() => {
        const e = lift({stops:[5, 0], speed:5, weight:60}, [[3, 0]], [[1, 0], [-1, 0]]), out = {}, kg = g.weightOf(c);
        put(3, 0);
        turn();
        out.onIt = [top_(3, 0), g.elevatorLoad(e)];
        put(1, 0);
        out.load = Math.abs(g.elevatorLoad(e) - kg) < 1e-6 && kg >= 60;
        turn();
        out.down = [top_(3, 0), g.standingTop(1, 0)];
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const e2 = copy.gameMap.elevators.get('lift');
        out.same = [e2.plates.length, e2.top, copy.plateAt(1, 0) === e2, copy.elevatorAt(1, 0)];
        // (Off it: up again; half on each, down)
        put(0, 0);
        turn();
        out.up = top_(3, 0);
        out.dig = g.digProblem(c, 1, 0);
        for (const x of [1, -1]) {
            const it = g.makeItem('rock', 1);
            it.count = Math.ceil(31000 / g.itemWeight(it));
            g.addItem(g.groundAt(x, 0, true), it, true);
            turn();
            (out.each ??= []).push(top_(3, 0));
        }
        // (Out of sight of it, in sight of its plate: heard)
        const sight = g.inSight;
        g.inSight = (x, y) => x !== 3 && sight.call(g, x, y);
        g.world.ground.clear();
        turn();
        out.heard = g.combatLog.at(-1).kind;
        g.inSight = sight;
        hc.view.draw();
        return out;
    });
    expect(r).toEqual({onIt:[5, 0], load:true, down:[0, 0], same:[2, 0, true, null], up:5, dig:'fixed', each:[5, 0], heard:'elevator-heard'});
    const at = await cellOnPage(page, 1, 0);
    await page.mouse.move(at[0] + 2, at[1]);
    await page.mouse.move(...at);
    await expect(page.getByText(T('status-plate', 60, 0))).toBeVisible();
});

test('the weighing room, in the Lower Caverns (Maynard, 1-1): its pillar shuts its vault till there\'s enough on its plate; its block pushed there does it; saved and loaded, the same', async ({page}) => {
    test.setTimeout(120000);
    for (const seed of [1, 2, 3, 4]) {
        const r = await page.evaluate(seed => new Promise(done => hc.maps.loadMap('caverns_3', def => {
            hc.app.startMap(def, seed, null);
            const g = hc.app.game, c = g.getPlayerCore(), m = g.gameMap, T = m.tileGenerator, cells = m.mapCells, out = {}, id = 'weighing_room/pillar',
                laid = T.layoutCells.get('weighing_room'), of = f => laid.filter(([, , e]) => f(e)).map(([x, y]) => cells.at(x, y)),
                [pillar] = of(e => e.elevator), [plate] = of(e => e.plate), [block] = of(e => e.fixture === 'stone_block'), [chest] = of(e => e.fixture === 'ornate_chest'),
                put = (x, y) => {
                    g.world.board.delete(g.key(c.x, c.y));
                    [c.x, c.y] = [x, y];
                    g.world.board.set(g.key(x, y), c.id);
                    g.piecesMoved();
                },
                // (Where one could walk from there, with no climb)
                reach = ([x, y]) => {
                    const seen = new Set([g.key(x, y)]), todo = [[x, y]];
                    for (const q of todo) {
                        for (const n of g.neighbors(...q)) {
                            if (!seen.has(g.key(...n)) && g.isOpen(...n) && !g.isClimb(g.riseOf(...q, ...n), c)) {
                                seen.add(g.key(...n));
                                todo.push(n);
                            }
                        }
                    }
                    return q => g.neighbors(...q).some(n => seen.has(g.key(...n)));
                },
                e = m.elevators.get(id);
            out.there = [e.cells, e.plates].map(v => v.length);
            out.high = g.standingTop(...pillar) / 10;
            out.way = reach(cells.at(0, 0))(plate);
            out.shut = reach(plate)(chest);
            // (The block's two hexes from the plate, in a line)
            const d = [(plate[0] - block[0]) / 2, (plate[1] - block[1]) / 2], f = g.fixtureAt(...block) ?? g.world.fixtures.get(g.key(...block));
            f.revealedAt ??= 0;
            m.rules.haulChance = '100';
            put(block[0] - d[0], block[1] - d[1]);
            for (let i = 1; i <= 2; i++) {
                c.ap = 1000;
                g.playerHaul(c, f, block[0] + d[0] * i, block[1] + d[1] * i);
            }
            out.on = [f.x === plate[0] && f.y === plate[1], g.elevatorLoad(e) >= 70];
            g.tickElevators();
            const copy = new hc.Game();
            copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
            out.half = [g.standingTop(...pillar), copy.standingTop(...pillar)];
            copy.tickElevators();
            g.tickElevators();
            out.open = [g.standingTop(...pillar), copy.standingTop(...pillar), reach(plate)(chest)];
            done(out);
        })), seed);
        expect([seed, r]).toEqual([seed, {there:[1, 1], high:5, way:true, shut:false, on:[true, true], half:[25, 25], open:[0, 0, true]}]);
    }
});

test('saved and loaded, it\'s as it was, and goes on; can\'t be dug; a file\'s that makes no sense is left out', async ({page}) => {
    const r = await page.evaluate(() => {
        lift({stops:[0, 7], speed:2, waits:3}, [[1, 0], [2, 0]]);
        turn(5);
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const e = copy.gameMap.elevators.get('lift'), was = m.elevators.get('lift'), out = {};
        out.same = JSON.stringify({...e, cells:[...e.cells].sort()}) === JSON.stringify({...was, cells:[...was.cells].sort()});
        out.top = [copy.standingTop(1, 0), g.standingTop(1, 0)];
        copy.tickElevators();
        turn();
        out.next = [copy.standingTop(2, 0), g.standingTop(2, 0)];
        g.moveElevator(was, 0);
        out.dig = g.digProblem(c, 1, 0);
        const warn = console.warn, said = [];
        console.warn = (...a) => said.push(a.join(' '));
        out.left = Object.keys(hc.parseElevators({
            one:{stops:[1]}, same:{stops:[1, 1]}, slow:{stops:[0, 1], speed:0}, waits:{stops:[0, 1], waits:[1]}, light:{stops:[0, 1], weight:0}, odd:{stops:[0, 1], goes:1}, ok:{stops:[0, 1], waits:[null, 4]}
        }, 'Map x'));
        console.warn = warn;
        out.said = [said.length, said.at(-1)];
        return out;
    });
    expect(r).toEqual({same:true, top:[40, 40], next:[60, 60], dig:'fixed', left:['ok'], said:[6, 'Map x elevator odd left out: has goes, which isn\'t something an elevator has']});
});

test('the status line says what it\'s doing, the log that it starts and stops, in sight; its lever from the Inventory too', async ({page}) => {
    await page.evaluate(() => {
        lift({stops:[0, 6], speed:3, waits:[3, null], name:'lift'}, [[1, 0], [2, 0]]);
        hc.view.draw();
    });
    const at = await cellOnPage(page, 1, 0), says = async key => {
        await page.mouse.move(at[0] + 2, at[1]);
        await page.mouse.move(...at);
        await expect(page.getByText(key)).toBeVisible();
    };
    await says(T('status-elevator-up-in', 'Lift', 3));
    const logs = await page.evaluate(() => {
        turn(5);
        g.addItem(c, g.makeItem('dagger', 1), true);
        const f = g.makeFixture(0, 1, 'lever', hc.makeRng(1));
        Object.assign(f, {works:'lift', revealedAt:0, facing:1});
        m.fixtures.set(g.key(0, 1), f);
        c.ap = 200;
        g.world.changed();
        hc.view.draw();
        return g.combatLog.filter(e => e.kind === 'elevator').map(e => [e.what, e.up, e.ends]);
    });
    expect(logs).toEqual([['lift', true, false], ['lift', true, true]]);
    await page.keyboard.press('i');
    await hexBtn(page, 2).click();
    await page.locator('.hc-rag-card [data-act="use"][data-name="pull-lever"]').click();
    expect(await page.evaluate(() => [m.elevators.get('lift').to, g.fixtureAt(0, 1).state.thrown, c.ap])).toEqual([0, true, 100]);
});

test('it\'s drawn going there, not all at once (Maynard, 1-1), with what\'s on it and the camera over it; the next turn goes on from where it\'s drawn; not with animation off', async ({page}) => {
    const r = await page.evaluate(() => {
        const V = hc.view, {ANIM} = hc.cfg, out = {}, e = lift({stops:[0, 6], speed:3, waits:[1, null]}, [[1, 0], [2, 0]]),
            at = f => {
                const q = g.glides.get(g.key(1, 0));
                V.render(q.t0 + q.dur * f);
                return [V.heightOf(1, 0), V.tokens.find(t => t.p === c).z, V.heightOf(0, 0)].map(v => Math.round(v * 1000) / 1000);
            };
        put(1, 0);
        V.draw();
        ANIM.on = false;
        turn(2);
        out.off = [g.glides.size, top_(1, 0)];
        Object.assign(e, {to:0, way:-1, top:0, rested:0});
        g.moveElevator(e, 0);
        ANIM.on = true;
        turn(2);
        out.top = top_(1, 0);
        out.goes = [0, 0.25, 0.5, 0.75].map(at);
        // (From halfway: where it's drawn now, to the next turn's)
        const q = g.glides.get(g.key(1, 0)), now = performance.now;
        performance.now = () => q.t0 + q.dur / 2;
        turn();
        out.next = [0, 0.5].map(at);
        performance.now = now;
        // (Done: at rest, where it is)
        g.glides.forEach(v => {v.t0 -= 10000;});
        V.render(performance.now());
        out.rest = [V.heightOf(1, 0), g.glides.size];
        return out;
    });
    expect(r).toEqual({off:[0, 3], top:3, goes:[[0, 0, 0], [0.469, 0.469, 0], [1.5, 1.5, 0], [2.531, 2.531, 0]], next:[[1.5, 1.5, 0], [4.875, 4.875, 0]], rest:[6, 0]});
});

test('the chasm\'s cave has one, by the foot of the slide to level 5, its lever on it', async () => {
    const map = readData('gamemap/chasm_cave.json5', {real:true}), legend = Object.values(map.tileGenerator.layout.legend);
    expect(map.elevators.lift.stops).toEqual([-42.9, 0.3]);
    expect(legend.filter(e => e.elevator === 'lift').map(e => e.works ?? null).sort()).toEqual(['lift', null]);
});
