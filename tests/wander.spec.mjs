/* global fire, bar, doors, folk, put */
/*  People who wander (Maynard, 12-29; see Wander.js): those for hire walk about the town,
    no further than 20 hexes from the fire in its square, through doors, which they shut
    behind them, and never stop next to one. In the game's own town. */
import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

// The game's own town, by seed 5, with what the tests look at: the fire, the doors, everybody
// with something to say (folk()), and put(p, x, y), which puts a piece somewhere.
const town = page => page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
    hc.app.startMap(m, 5, null);
    const g = hc.app.game, all = [...g.gameMap.fixtures.values()];
    Object.assign(window, {
        fire:all.find(f => f.subtype === 'fire_pit'),
        bar:all.find(f => f.subtype === 'bar_counter'),
        doors:all.filter(f => f.subtype === 'town_door'),
        folk:() => g.allPiecesOf('person').filter(q => q.persona),
        put:(p, x, y) => {
            g.world.board.delete(g.key(p.x, p.y));
            Object.assign(p, {x, y});
            g.world.board.set(g.key(x, y), p.id);
        }
    });
    done();
})));

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await town(page);
});

test('those for hire shift and walk about, a hex a turn, within 20 hexes of the fire; through doors, shut behind them; nobody stops in a doorway, on a bridge, next to a door or across the way; Zem and the barkeep stay where they are', async ({page}) => {
    test.setTimeout(120000);
    const r = await page.evaluate(() => {
        const g = hc.app.game, doorAt = (x, y) => doors.some(d => d.x === x && d.y === y),
            wanders = q => !!hc.personae.get(q.persona).wanders,
            tavern = new Set(g._spots(bar, 6).map(([x, y]) => g.key(x, y))),
            out = {n:folk().filter(wanders).length, doors:doors.length > 5, far:0, jumps:0, badStop:0, leftOpen:0, inDoor:0, walking:0, wet:0, home:0, across:0};
        const moved = new Set();
        let was = new Map(folk().map(q => [q.id, [q.x, q.y]]));
        for (let i = 0; i < 400; i++) {
            g.playerWait();
            for (const q of folk()) {
                const [x, y] = was.get(q.id), d = hc.hexDist(q, {x, y});
                if (d > 1) out.jumps++;
                if (d) moved.add(q.persona);
                if (!wanders(q)) continue;
                if (hc.hexDist(q, fire) > 20) out.far++;
                if (q.goingTo) out.walking++;
                if (doorAt(q.x, q.y)) out.inDoor++;
                if (g.liquidOn(q.x, q.y)?.mm > 50) out.wet++;
                // (Across the way, with somebody who's come to stand by them: till their turn comes)
                if (!q.goingTo && g._acrossWay(q.x, q.y, new Map(), q)) out.across++;
                if (!q.goingTo && (g.gameMap.fixtures.has(g.key(q.x, q.y)) || g.neighbors(q.x, q.y).some(([nx, ny]) => doorAt(nx, ny)))) out.badStop++;
                // (Those from the tavern, back in it after a while)
                if (i > 200 && ['dirk', 'brannoc', 'odalys', 'tibb', 'skaga'].includes(q.persona) && tavern.has(g.key(q.x, q.y))) out.home++;
            }
            // (An open door has whoever opened it, or is going through, next to it or in it)
            for (const d of doors) if (d.state.open && !folk().some(q => hc.hexDist(q, d) <= 1)) out.leftOpen++;
            was = new Map(folk().map(q => [q.id, [q.x, q.y]]));
        }
        return {...out, moved:moved.size, stayed:['zem', 'barkeep'].filter(id => !moved.has(id)).length};
    });
    expect(r).toMatchObject({n:18, doors:true, far:0, jumps:0, badStop:0, leftOpen:0, wet:0, moved:18, stayed:2});
    expect(r.inDoor).toBeGreaterThan(5);
    expect(r.walking).toBeGreaterThan(300);
    expect(r.walking).toBeLessThan(3000); // (of 7,200: they mostly stand about)
    expect(r.home).toBeGreaterThan(100); // (of 1,000)
    expect(r.across).toBeLessThan(20);
});

test('with one of yours three hexes off or less, they only shift about, a step or two; one put in a doorway moves on at once, and shuts the door; where one\'s going is saved', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), dirk = g.personaPiece('dirk'),
            tavern = new Set(g._spots(bar, 6).map(([x, y]) => g.key(x, y))),
            free = at => g.neighbors(at.x, at.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y) && Math.abs(g.riseOf(at.x, at.y, x, y)) < 0.5),
            out = {steps:0, walks:0};
        // (Your character next to them, turn after turn)
        for (let i = 0; i < 150; i++) {
            const to = free(dirk), was = [dirk.x, dirk.y];
            if (to) put(c, ...to);
            g.playerWait();
            if (dirk.x !== was[0] || dirk.y !== was[1]) out.steps++;
            if (dirk.goingTo && hc.hexDist(dirk, {x:dirk.goingTo[0], y:dirk.goingTo[1]}) > 1) out.walks++;
        }
        out.home = tavern.has(g.key(dirk.x, dirk.y));
        // (Into the tavern's doorway, its door open, your character still next to them)
        const door = doors.sort((a, b) => hc.hexDist(a, dirk) - hc.hexDist(b, dirk))[0];
        g.actOnFixture(door, 'open');
        put(dirk, door.x, door.y);
        delete dirk.goingTo;
        put(c, ...free(door));
        g.playerWait();
        out.moved = [hc.hexDist(dirk, door), door.state.open, Array.isArray(dirk.goingTo)];
        // Where they're going is saved with them, and they go on from there
        const to = [...dirk.goingTo], copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const twin = copy.personaPiece('dirk');
        out.saved = [twin.goingTo, twin !== dirk];
        copy.playerWait();
        out.went = [twin.x !== dirk.x || twin.y !== dirk.y, twin.goingTo ?? [twin.x, twin.y]];
        out.to = to;
        // One taken on isn't going anywhere of their own
        g._comesAlong(c, dirk);
        out.yours = [dirk.owner, dirk.goingTo ?? null];
        return out;
    });
    expect(r.steps).toBeGreaterThan(5);
    expect(r).toMatchObject({walks:0, home:true});
    expect(r.moved).toEqual([1, false, true]);
    expect(r.saved).toEqual([r.to, true]);
    expect(r.went).toEqual([true, r.to]);
    expect(r.yours).toEqual(['player', null]);
});

test('two of them standing just inside the tavern\'s door are across the way in (Maynard, 12-29): one moves at once, though your character\'s there; nobody stands across the way', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), dirk = g.personaPiece('dirk'), brannoc = g.personaPiece('brannoc'),
            tavern = new Set(g._spots(bar, 6).map(([x, y]) => g.key(x, y))),
            door = doors.sort((a, b) => hc.hexDist(a, bar) - hc.hexDist(b, bar))[0],
            // (The cell inside the door, and the two cells on from it)
            entry = g.neighbors(door.x, door.y).find(([x, y]) => tavern.has(g.key(x, y))),
            on = g.neighbors(...entry).filter(([x, y]) => tavern.has(g.key(x, y))),
            stood = () => on.filter(([x, y]) => (q => g.isPerson(q) && !q.goingTo)(g.pieceAt(x, y))).length,
            out = {on:on.length};
        // (Whoever's there, out by the fire)
        for (const [x, y] of on) {
            const q = g.pieceAt(x, y);
            if (q) put(q, ...g._spots(fire, 4).find(at => !g.pieceAt(...at)));
        }
        put(dirk, ...on[0]);
        put(brannoc, ...on[1]);
        put(c, ...entry);
        out.across = [stood(), g._acrossWay(dirk.x, dirk.y, new Map(), dirk), g._acrossWay(brannoc.x, brannoc.y, new Map(), brannoc)];
        g.playerWait();
        out.after = [stood() < 2, [dirk, brannoc].some(q => g._acrossWay(q.x, q.y, new Map(), q) && !q.goingTo)];
        return out;
    });
    expect(r.on).toBe(2);
    expect(r.across).toEqual([2, true, true]);
    expect(r.after).toEqual([true, false]);
});

test('a person\'s file says whether they wander, and how far from what; one like a template wanders as it does, unless it says otherwise', async ({page}) => {
    const r = await page.evaluate(() => {
        const who = more => ({name:'A', species:'human', background:'hermit', level:1, at:{map:'town', place:'start'}, start:'a', nodes:{a:{says:'Hm.'}}, ...more}),
            problems = hc.personae.define({
                plain:who(),
                roams:who({wanders:{fixture:'fire_pit', within:20}}),
                either:who({wanders:{fixture:['font', 'fire_pit'], within:3}}),
                tpl:{template:true, wanders:{fixture:'forge', within:5}, start:'a', nodes:{a:{says:'Hm.'}}},
                like_it:who({like:'tpl'}),
                not_like_it:who({like:'tpl', wanders:null}),
                bad1:who({wanders:{within:20}}),
                bad2:who({wanders:{fixture:'fire_pit', within:0}}),
                bad3:who({wanders:true})
            });
        return {problems:problems.length, ids:hc.personae.ids(), wanders:hc.personae.ids().map(id => hc.personae.get(id).wanders)};
    });
    expect(r.problems).toBe(3);
    expect(r.ids).toEqual(['plain', 'roams', 'either', 'like_it', 'not_like_it']);
    expect(r.wanders).toEqual([null, {fixtures:['fire_pit'], within:20}, {fixtures:['font', 'fire_pit'], within:3}, {fixtures:['forge'], within:5}, null]);
});
