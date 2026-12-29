import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T} from './helpers.mjs';

/*  Currents (see js/hc/model/Swimming.js, currentStep): a piece in liquid that's running
    is pushed a cell the way it runs, at the currentPush rule's chance (the tests' "0":
    each test sets its own), never more than how fast it runs, and not at all in it no
    deeper than currentPushDepth (0.2) of its height, or slower than currentPushSpeed
    (0.05 cells a turn).

    On a cleared board (flat stone), with an enemy (a creeper) in water east of your core,
    its current set by hand (World.currents: mm a turn, the way it runs). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

// Sets up: water `depth` (a share of the creeper's height) on the row from 2 to 9 east of
// your core, the current at each [x, y] mm a turn (world units), the creeper at 4 east, and
// the currentPush rule (and currentBrinkPush), and the currentSpeed rule ("rate": as fast as the flow moves the
// water); then runs fn(g, e, at) in the page (at(dx, dy): the cell dx, dy from your core),
// returning what it does.
const inWater = (page, {depth = 0.6, current = [2000, 0], rule = '1', speed = 'rate'}, fn) => page.evaluate(([depth, current, rule, speed, fn]) => {
    const g = hc.app.game, c = g.getPlayerCore(),
        at = (dx, dy = 0) => [c.x + dx, c.y + dy],
        e = g.addPiece('core', 'enemy', ...at(4)),
        mm = depth * g.heightOf(e) * 1000;
    for (let dx = 2; dx <= 9; dx++) {
        for (const dy of [-1, 0, 1]) {
            const [x, y] = at(dx, dy);
            g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:{water:mm * hc.TERRAIN_CELL_AREA * 1000}}));
            g.world.currents.set(g.key(x, y), current);
        }
    }
    g.gameMap.rules.currentPush = rule;
    g.gameMap.rules.currentBrinkPush = rule;
    g.gameMap.rules.currentSpeed = speed;
    return new Function('g', 'e', 'at', `return (${fn})(g, e, at);`)(g, e, at);
}, [depth, current, rule, speed, fn.toString()]);

test('a current runs faster than the flow moves deep water: the currentSpeed rule (half its square root, up to a cell a turn); none with nothing running', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        // (40 mm a turn through a meter deep, 0.04 cells a turn; 4 cells a turn; none)
        return [g.currentSpeed(40, 1000), g.currentSpeed(4000, 1000), g.currentSpeed(0, 1000)];
    });
    expect(r).toEqual([0.1, 1, 0]);
});

test('a piece in a current is pushed a cell the way it runs, logged; no further than one a turn', async ({page}) => {
    const r = await inWater(page, {}, (g, e, at) => {
        const before = [e.x, e.y], log = g.combatLog.length;
        g.currentStep(e);
        return {from:before, to:[e.x, e.y], at:[at(4), at(5)], log:g.combatLog.slice(log).map(l => l.kind),
            board:g.pieceAt(...at(5)) === e && !g.pieceAt(...at(4))};
    });
    expect(r.from).toEqual(r.at[0]);
    expect(r.to).toEqual(r.at[1]);
    expect(r).toMatchObject({log:['swept'], board:true});
});

test('never at or below currentPushDepth of its height, nor in a current slower than currentPushSpeed; never likelier than its speed', async ({page}) => {
    const r = await inWater(page, {depth:0.6}, (g, e, at) => {
        const chance = () => g.currentOn(e)?.chance ?? 0,
            key = g.key(...at(4)),
            mm = 0.6 * g.heightOf(e) * 1000;
        const out = {deep:chance()};
        // (Slower: 0.5 cells a turn, then 0.04)
        g.world.currents.set(key, [0.5 * mm, 0]);
        out.half = chance();
        g.world.currents.set(key, [0.04 * mm, 0]);
        out.slow = chance();
        // (Shallow: 0.2 of its height, running fast)
        g.world.currents.set(key, [2000, 0]);
        const [x, y] = at(4);
        g.gameMap.terrain.set(key, g.makeTerrain(x, y, {mix:{water:0.2 * g.heightOf(e) * 1e6}}));
        out.shallow = chance();
        return out;
    });
    expect(r).toEqual({deep:1, half:0.5, slow:0, shallow:0});
});

test('the currentPush rule: deeper, denser, thicker and lighter, likelier', async ({page}) => {
    // (Running a cell a turn, so the rule's chance is under it; scaled down to keep it so)
    const r = await inWater(page, {depth:0.4,
        rule:'min(1, depth / 0.75) ^ 2 * density * (2 - flow) * 2 / weight'}, (g, e, at) => {
        const chance = () => g.currentOn(e)?.chance ?? 0,
            key = g.key(...at(4)), [x, y] = at(4), h = g.heightOf(e),
            lay = (mix, share) => {
                g.gameMap.terrain.set(key, g.makeTerrain(x, y,
                    {mix:Object.fromEntries(Object.entries(mix).map(([f, s]) => [f, s * share * h * 1e6]))}));
                g.world.currents.set(key, [share * h * 1000, 0]);
            };
        lay({water:1}, 0.4);
        const water = chance();
        lay({water:1}, 0.6);
        const deeper = chance();
        lay({honey:1}, 0.4);
        const honey = chance();
        lay({water:1}, 0.4);
        const light = g.weightOf(e);
        for (let i = 0; i < 5; i++) g.addItem(e, g.makeItem('pike'), true);
        const heavier = chance();
        return {water, deeper, honey, heavier, weight:g.weightOf(e) - light};
    });
    expect(r.water).toBeGreaterThan(0);
    expect(r.honey).toBeLessThan(1);
    expect(r.deeper).toBeGreaterThan(r.water);
    expect(r.honey).toBeGreaterThan(r.water);
    expect(r.weight).toBeCloseTo(15);
    expect(r.heavier).toBeLessThan(r.water);
});

test('blocked the way it runs, pushed the other way round it; blocked both ways, not at all; never up a climb', async ({page}) => {
    const r = await inWater(page, {current:[2000, 500]}, (g, e, at) => {
        const wall = (dx, dy) => {
            const [x, y] = at(dx, dy);
            g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'stone_wall', g.gameMap));
        };
        // (Mostly east, a little south-east: east first)
        g.currentStep(e);
        const first = [e.x, e.y];
        wall(6, 0);
        g.currentStep(e);
        const second = [e.x, e.y];
        // (Both ways blocked: east by a piece, south-east up a climb)
        g.addPiece('core', 'enemy', ...at(6, 1));
        const [x, y] = at(5, 2);
        g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:10}));
        g.currentStep(e);
        return {first, second, third:[e.x, e.y], at:[at(5), at(5, 1)]};
    });
    expect(r.first).toEqual(r.at[0]);
    expect(r.second).toEqual(r.at[1]);
    expect(r.third).toEqual(r.at[1]);
});

test('swept into a hole, it falls to its death, and what it had is lost with it; swept off, its links stay (Maynard, 12-25)', async ({page}) => {
    const r = await inWater(page, {}, (g, e, at) => {
        const child = g.addPiece('core', 'enemy', ...at(1), e.id);
        const far = g.cellDist(e, child), log = g.combatLog.length;
        g.currentStep(e);
        const apart = {far, linked:child.parentId === e.id, log:g.combatLog.slice(log).map(l => l.kind)};
        const [x, y] = at(6);
        g.gameMap.terrain.set(g.key(x, y), g.makeHole(x, y, 'chasm', g.gameMap));
        const log2 = g.combatLog.length;
        g.currentStep(e);
        return {apart, gone:!g.pieces.has(e.id), log:g.combatLog.slice(log2).map(l => l.kind),
            remains:g.world.ground.get(g.key(x, y))?.inventory.items.length ?? 0};
    });
    expect(r.apart).toEqual({far:3, linked:true, log:['swept']});
    expect(r.gone).toBe(true);
    expect(r.log).toEqual(['swept-in', 'destroyed']);
    expect(r.remains).toBe(0);
});

test('at the end of the turn, a piece in a current is swept along; the turn\'s log says so', async ({page}) => {
    // (One of your pieces, linked to your core, which stays where it is)
    const r = await inWater(page, {}, (g, e, at) => {
        g.removePiece(e);
        const p = g.addPiece('core', 'player', ...at(2), g.playerCoreId),
            // (The water's laid down by hand, not running: its current kept through the flow)
            currents = new Map(g.world.currents), flowStep = g.flowStep;
        g.flowStep = function(live) {
            const n = flowStep.call(this, live);
            for (const [k, v] of currents) this.world.currents.set(k, v);
            return n;
        };
        g.endPlayerTurn();
        return {moved:p.x !== at(2)[0] || p.y !== at(2)[1], swept:g.combatLog.some(l => l.kind === 'swept')};
    });
    expect(r).toEqual({moved:true, swept:true});
});

test('the combat log says a piece was swept along, and into a hole', async ({page}) => {
    await inWater(page, {}, (g, e, at) => {
        g.currentStep(e);
        const [x, y] = at(6);
        g.gameMap.terrain.set(g.key(x, y), g.makeHole(x, y, 'chasm', g.gameMap));
        g.currentStep(e);
        hc.app.update();
    });
    await expect(page.getByText(T('log-swept', 'Creeper', 'water'))).toBeVisible();
    await expect(page.getByText(new RegExp(T('log-swept-in', 'Creeper', 'water', '\\w+')))).toBeVisible();
});

test('at the brink (running into a hole), the current pushes at any depth, at the currentBrinkPush rule\'s chance, into the hole', async ({page}) => {
    const r = await inWater(page, {depth:0.05, rule:'0'}, (g, e, at) => {
        // (Too shallow to push, a cell from the brink; then at it, a hole ahead)
        const before = g.currentOn(e);
        const [x, y] = at(5);
        g.gameMap.terrain.set(g.key(x, y), g.makeHole(x, y, 'chasm', g.gameMap));
        const none = g.currentOn(e);
        g.gameMap.rules.currentBrinkPush = '1';
        const brink = g.currentOn(e), log = g.combatLog.length;
        g.currentStep(e);
        return {before, none, brink:brink && [brink.brink, brink.chance], gone:!g.pieces.has(e.id),
            log:g.combatLog.slice(log).map(l => l.kind)};
    });
    expect(r).toEqual({before:null, none:null, brink:[true, 1], gone:true, log:['swept-in', 'destroyed']});
});

test('what floats drifts with the current a cell a turn, at the chance of how fast it runs; what\'s sunk stays; not in a film; into a hole, lost', async ({page}) => {
    const r = await inWater(page, {}, (g, e, at) => {
        const put = kind => {
                const it = g.makeItem(kind);
                g.addItem(g.groundAt(...at(2), true), it, true);
                return it;
            },
            staff = put('quarterstaff'), dagger = put('dagger'), out = {},
            where = it => (w => w && w.top.x - at(0)[0])(g.whereItem(it));
        g.removePiece(e);
        g.combatRoll = () => 0;
        g.drift();
        out.one = [where(staff), where(dagger)];
        g.combatRoll = () => 0.999;
        g.gameMap.rules.currentSpeed = '0.5';
        g.drift();
        out.slow = where(staff);
        g.combatRoll = () => 0;
        // (A film: 1 cm)
        const [x, y] = at(3), was = g.terrainAt(x, y);
        g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:{water:10000}}));
        g.drift();
        out.film = where(staff);
        g.gameMap.terrain.set(g.key(x, y), was);
        // Up onto a bank higher than the water, no
        g.gameMap.terrain.set(g.key(...at(4)), g.makeTerrain(...at(4), {top:20}));
        g.gameMap.terrain.set(g.key(...at(4, -1)), g.makeTerrain(...at(4, -1), {top:20}));
        g.gameMap.terrain.set(g.key(...at(3, 1)), g.makeTerrain(...at(3, 1), {top:20}));
        g.drift();
        out.bank = where(staff);
        // (And over the brink)
        g.gameMap.terrain.set(g.key(...at(4)), g.makeHole(...at(4), 'chasm', g.gameMap));
        out.hole = g.isHole(...at(4));
        g.drift();
        out.lost = [g.whereItem(staff), g.inSight(...at(3)), g.combatLog.at(-1)?.kind ?? null, !!g.whereItem(dagger)];
        return out;
    });
    expect(r).toEqual({one:[3, 2], slow:3, film:3, bank:3, hole:true, lost:[null, true, 'drift-in', true]});
});

test('what drifts goes under a bridge, to its far side', async ({page}) => {
    const r = await inWater(page, {}, (g, e, at) => {
        const it = g.makeItem('quarterstaff');
        g.removePiece(e);
        g.addItem(g.groundAt(...at(2), true), it, true);
        for (const x of [3, 4]) {
            const f = g.makeFixture(...at(x), 'wooden_bridge', () => 0, 'feature');
            Object.assign(f, {revealedAt:g.turn, low:20, high:20});
            g.gameMap.fixtures.set(g.key(...at(x)), f);
        }
        g.combatRoll = () => 0;
        const ramp = !!g.rampAt(...at(3));
        g.drift();
        return [ramp, g.whereItem(it).top.x - at(0)[0]];
    });
    expect(r).toEqual([true, 5]);
});
