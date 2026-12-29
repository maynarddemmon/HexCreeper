import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Creature generators (Maynard, 12-11, after Gauntlet's: see Spawners.js and
    LocalizedSpawnGenerator.js): a fixture whose kind has a spawner makes enemies near it
    while one of your pieces is near, and what it makes stays near it. */

// (A spawner's defaults (see FixtureKinds.js: spawner), parsed)
const DEFAULTS = {
    spawns:{creeper:1}, spawnRate:4, maxSpawned:0, free:false, crumbles:false, inTurn:null, maxActive:3, spawnDistance:{min:0, max:1},
    wanderRange:{min:3, max:6}, aggroRange:{min:8, max:12}, protectGenerator:50, activeRange:15,
    destroyXp:0, xpProgression:'xp * 0.75 ^ spawnCount'
};

// (A board with nothing on it but your core, made hard to kill (see clearBoard), and the
// tests' creature generator dx cells east of it: a creeper fissure with the defaults, and
// what's in spawner over them, whatever the creeper fissure's tuned to (Maynard, 12-11:
// it's his to tune). What fn (run in the page, with the game and the generator's cell, and
// turns(n), which ends n turns and gives how many enemies there are after each) gives.)
const withFissure = async (page, dx, fn, spawner = {}) => {
    await clearBoard(page);
    return page.evaluate(([dx, fnText, spawner]) => {
        const g = hc.app.game, core = g.getPlayerCore(), fx = core.x + dx, fy = core.y;
        hc.fixtures.byId.set('test_fissure', {...hc.fixtures.get('creeper_fissure'), id:'test_fissure', spawner});
        g.fixMaxHp(core, 1000);
        core.fixedHp = 1000;
        g.gameMap.fixtures.set(g.key(fx, fy), {...g.makeFixture(fx, fy, 'test_fissure'), revealedAt:g.turn, shown:true});
        const turns = n => {
            const out = [];
            for (let i = 0; i < n; i++) {
                g.endPlayerTurn();
                out.push(g.piecesOf('enemy').length);
            }
            return out;
        };
        return new Function('g', 'fissure', 'turns', 'return (' + fnText + ')(g, fissure, turns);')(g, {x:fx, y:fy}, turns);
    }, [dx, fn.toString(), {...DEFAULTS, ...spawner}]);
};

test('a creature generator\'s kind: its spawner, with its defaults; one that doesn\'t make sense is refused, saying why; the creeper fissure spawns creepers', async ({page}) => {
    const problems = await startGame(page);
    const r = await page.evaluate(() => {
        const fissure = hc.fixtures.get('creeper_fissure');
        hc.fixtures.define({
            plain:{name:'plain', type:'feature', spawner:{spawns:'creeper'}},
            table:{name:'table', type:'feature', spawner:{spawns:{creeper:1, goblin:2}, spawnRate:'4 + activeCount * 2'}},
            bad:{name:'bad', type:'feature', spawner:{spawns:'creeper', spawnRate:'4 + nobody'}},
            backward:{name:'backward', type:'feature', spawner:{spawns:'creeper', wanderRange:[6, 3]}},
            none:{name:'none', type:'feature', spawner:{spawns:{creeper:0}}}
        });
        return {
            fissure:{name:fissure.name, spawner:fissure.spawner},
            plain:hc.fixtures.get('plain')?.spawner, table:hc.fixtures.get('table')?.spawner,
            kinds:hc.fixtures.list().map(f => f.id)
        };
    });
    // (The creeper fissure's numbers are Maynard's to tune: only what it spawns)
    expect(r.fissure).toMatchObject({name:'Creeper fissure', spawner:{spawns:{creeper:1}}});
    expect(Object.keys(r.fissure.spawner).sort()).toEqual(Object.keys(DEFAULTS).sort());
    expect(r.plain).toEqual(DEFAULTS);
    expect(r.table).toEqual({...DEFAULTS, spawns:{creeper:1, goblin:2}, spawnRate:'4 + activeCount * 2'});
    expect(r.kinds).toEqual(['plain', 'table']);
    expect(problems.errors.filter(e => e.startsWith('Bad fixture')).map(e => e.split(':')[0])).toEqual([
        'Bad fixture bad', 'Bad fixture backward', 'Bad fixture none'
    ]);
    expect(problems.errors.find(e => e.startsWith('Bad fixture bad'))).toMatch(/spawner: should be \{spawns/);
});

test('a creature generator spawns every spawnRate turns while one of your pieces is within its activeRange, as many alive as its maxActive, and again once one\'s dead', async ({page}) => {
    await startGame(page);
    const r = await withFissure(page, 14, (g, fissure, turns) => {
        const core = g.getPlayerCore(),
            f = () => g.gameMap.fixtures.get(g.key(fissure.x, fissure.y)),
            out = {};
        // (Out of its activeRange, 15)
        core.x -= 10;
        g.placed(core);
        out.far = turns(6);
        out.farState = {spawned:f().spawned, spawnIn:f().spawnIn};
        core.x += 10;
        g.placed(core);
        out.near = turns(18);
        const enemies = g.piecesOf('enemy');
        out.spots = enemies.map(e => g.cellDist(e, fissure));
        g.removePiece(enemies[0]);
        out.again = turns(4);
        out.spawned = f().spawned;
        return out;
    });
    expect(r.far).toEqual([0, 0, 0, 0, 0, 0]);
    expect(r.farState).toEqual({spawned:undefined, spawnIn:undefined});
    expect(r.near).toEqual([0, 0, 0, 1, 1, 1, 1, 2, 2, 2, 2, 3, 3, 3, 3, 3, 3, 3]);
    expect(r.again).toEqual([2, 2, 2, 3]);
    expect(r.spawned).toBe(4);
});

test('a creature generator\'s spawnRate can be a formula of what it\'s made; it makes no more than its maxSpawned', async ({page}) => {
    await startGame(page);
    const r = await withFissure(page, 14, (g, fissure, turns) => ({
        counts:turns(8), spawned:g.gameMap.fixtures.get(g.key(fissure.x, fissure.y)).spawned
    }), {maxSpawned:2, maxActive:0, spawnRate:'1 + spawnCount * 2'});
    // (1 turn to the first, then 1 + 1 * 2; then no more)
    expect(r).toEqual({counts:[1, 1, 1, 2, 2, 2, 2, 2], spawned:2});
});

test('once it\'s made its last, one that crumbles is gone (by default, if it\'s free); any other stands there spent, and says so, and gives no xp broken, as it does with any left in it (Maynard, 12-28)', async ({page}) => {
    await startGame(page);
    for (const crumbles of [true, false]) {
        const r = await withFissure(page, 14, (g, fissure, turns) => {
            const k = g.key(fissure.x, fissure.y), f = g.gameMap.fixtures.get(k), from = g.combatLog.length, core = g.getPlayerCore(), out = {};
            turns(8);
            out.stands = g.gameMap.fixtures.has(k);
            out.said = g.combatLog.slice(from).filter(l => l.kind === 'generator-spent').map(l => l.crumbles);
            out.words = g.fixtureDescription(f).length;
            if (out.stands) {
                // (Paid as the action's done: see Skills.earnXp)
                const paid = spawned => {
                    f.spawned = spawned;
                    f.hp = 1;
                    g.gameMap.fixtures.set(k, f);
                    g.pendingXp.clear();
                    g.damageFixture(f, core);
                    return [!g.gameMap.fixtures.has(k), g.pendingXp.has(core.id)];
                };
                Object.assign(core, {damage:{bludgeoning:[20, 20]}});
                out.broken = [paid(2), paid(1)];
            }
            return out;
        }, {maxSpawned:2, maxActive:0, spawnRate:1, destroyXp:20, crumbles});
        expect(r).toEqual(crumbles ? {stands:false, said:[true], words:1} : {stands:true, said:[false], words:1, broken:[[true, false], [true, true]]});
    }
    // (Defining these leaves no others, so last)
    expect(await page.evaluate(() => {
        hc.fixtures.define({
            free:{name:'free', type:'feature', spawner:{spawns:'creeper', free:true}},
            stays:{name:'stays', type:'feature', spawner:{spawns:'creeper', free:true, crumbles:false}},
            bad:{name:'bad', type:'feature', spawner:{spawns:'creeper', crumbles:'no'}}
        });
        return ['free', 'stays', 'bad'].map(id => hc.fixtures.get(id)?.spawner.crumbles);
    })).toEqual([true, false, undefined]);
});

test('what a creature generator spawns is leashed to it: it wanders near it, goes after your pieces only near it, and goes back when they\'ve gone', async ({page}) => {
    await startGame(page);
    const r = await withFissure(page, 14, (g, fissure, turns) => {
        const core = g.getPlayerCore(),
            fromIt = () => g.piecesOf('enemy').map(e => g.cellDist(e, fissure) - e.leash.wander),
            out = {};
        out.counts = turns(16);
        // (Each its own: rolled from the kind's ranges)
        out.leashes = g.piecesOf('enemy').map(e => ({...e.leash}));
        let furthest = -Infinity, nearest = Infinity;
        for (let i = 0; i < 20; i++) {
            turns(1);
            furthest = Math.max(furthest, ...fromIt());
            nearest = Math.min(nearest, ...g.piecesOf('enemy').map(e => g.cellDist(e, core)));
        }
        Object.assign(out, {furthest, nearest});
        // (Your core within every one's aggro of it: they come for it)
        core.x += 7;
        g.placed(core);
        turns(8);
        out.chasing = g.piecesOf('enemy').map(e => g.cellDist(e, core));
        // (And out of every one's: they go back)
        core.x -= 30;
        g.placed(core);
        turns(16);
        out.back = fromIt();
        return out;
    });
    expect(r.counts.at(-1)).toBe(3);
    for (const l of r.leashes) {
        expect(l).toMatchObject({x:expect.any(Number), y:expect.any(Number), guard:expect.any(Boolean)});
        expect(l.wander).toBeGreaterThanOrEqual(3);
        expect(l.wander).toBeLessThanOrEqual(6);
        expect(l.aggro).toBeGreaterThanOrEqual(8);
        expect(l.aggro).toBeLessThanOrEqual(12);
    }
    // (Never further from it than its wander, never near your core, 14 away)
    expect(r.furthest).toBeLessThanOrEqual(0);
    expect(r.nearest).toBeGreaterThan(5);
    expect(Math.min(...r.chasing)).toBe(1);
    expect(Math.max(...r.back)).toBeLessThanOrEqual(0);
});

test('a guard goes after what threatens its generator, however far; the rest only near it; a broken generator makes no more', async ({page}) => {
    await startGame(page);
    const r = await withFissure(page, 14, (g, fissure) => {
        const core = g.getPlayerCore(),
            f = g.gameMap.fixtures.get(g.key(fissure.x, fissure.y)),
            leashed = guard => {
                const e = g.addPiece('core', 'enemy', fissure.x + 1, fissure.y);
                e.leash = {x:fissure.x, y:fissure.y, wander:3, aggro:8, guard};
                g.placed(e);
                return e;
            },
            guard = leashed(true),
            other = leashed(false),
            targets = () => [guard, other].map(e => g.leashTargets(e).map(p => p.id)),
            out = {before:targets()};
        // (Struck by your core, 14 away)
        g.damageFixture(f, core);
        out.hit = {by:f.hitBy === core.id, at:f.hitAt === g.turn};
        out.struck = targets();
        g.turn += 2;
        out.later = targets();
        // (Your core right by it)
        core.x = fissure.x - 2;
        g.placed(core);
        out.byIt = targets();
        core.x = fissure.x - 14;
        g.placed(core);
        // (Broken: no more, and nothing to guard)
        g.removeFixture(f);
        f.hitAt = g.turn;
        const before = g.piecesOf('enemy').length;
        for (let i = 0; i < 8; i++) g.endPlayerTurn();
        out.gone = {spawned:g.piecesOf('enemy').length - before, guarding:g.leashTargets(guard).length};
        return out;
    });
    const core = await page.evaluate(() => hc.app.game.getPlayerCore().id);
    expect(r).toEqual({
        before:[[], []], hit:{by:true, at:true}, struck:[[core], []], later:[[], []], byIt:[[core], [core]],
        gone:{spawned:0, guarding:0}
    });
});

test('a step of yours into a creature generator attacks it, as into an enemy, if it can hurt it; broken, it gives its destroyXp; an enemy\'s step doesn\'t, nor do they break it on their way', async ({page}) => {
    await startGame(page);
    const r = await withFissure(page, 1, (g, fissure) => {
        const core = g.getPlayerCore(),
            k = g.key(fissure.x, fissure.y),
            out = {blocks:g.fixtureBlocks(fissure.x, fissure.y), weak:g.findMove(core, fissure.x, fissure.y)};
        // (Hard enough to break it in a hit: rubble's DR 2, 15 HP)
        Object.assign(core, {damage:{bludgeoning:[20, 20]}});
        const e = g.addPiece('core', 'enemy', fissure.x + 1, fissure.y);
        g.placed(e);
        const m = g.findMove(core, fissure.x, fissure.y);
        Object.assign(out, {
            attack:m?.attack, hits:m?.hits?.map(h => [h.target === g.gameMap.fixtures.get(k), !!h.fixture]),
            enemy:g.findMove(e, fissure.x, fissure.y)?.attack ?? null, barrier:g.barrierAt(fissure.x, fissure.y)
        });
        const xp = core.xp;
        out.acted = g.playerAct(core, fissure.x, fissure.y);
        out.gone = !g.gameMap.fixtures.has(k);
        out.xp = core.xp - xp;
        out.log = g.combatLog.filter(l => l.kind === 'generator-broken').map(l => l.what);
        return out;
    }, {destroyXp:10});
    expect(r).toEqual({
        blocks:true, weak:null, attack:true, hits:[[true, true]], enemy:null, barrier:null, acted:true, gone:true,
        xp:expect.any(Number), log:['Creeper fissure']
    });
    // (10 xp, in hundredths: its skill's share of it, and Luck's, see Skills.gainXp)
    expect(r.xp).toBeGreaterThanOrEqual(1000);
});

test('what a creature generator spawns is worth less each time, by its xpProgression (xp * 0.75 ^ spawnCount by default)', async ({page}) => {
    await startGame(page);
    const r = await withFissure(page, 14, (g, fissure, turns) => {
        turns(12);
        return {
            unit:hc.XP_UNIT, base:hc.enemies.get('creeper').xp * hc.XP_UNIT,
            worth:g.piecesOf('enemy').sort((a, b) => a.id - b.id).map(e => e.xpValue)
        };
    });
    expect(r.base).toBeGreaterThan(0);
    expect(r.worth).toEqual([0, 1, 2].map(n => Math.round(r.base * 0.75 ** n)));
    const floored = await withFissure(page, 14, (g, fissure, turns) => {
        turns(24);
        return g.piecesOf('enemy').sort((a, b) => a.id - b.id).map(e => e.xpValue);
    }, {maxActive:0, xpProgression:'Math.floor(xp * Math.pow(0.75, spawnCount))'});
    // (In whole points, as Maynard wrote it, the floor round all of it: 4, 3, 2, 1, 1, 0 for a creeper's 4)
    expect(floored).toEqual([0, 1, 2, 3, 4, 5].map(n => Math.floor(r.base / r.unit * 0.75 ** n) * r.unit));
});

test('a creature generator coming into sight is logged, and counts as an enemy in sight: no collecting', async ({page}) => {
    await startGame(page);
    const r = await withFissure(page, 3, g => {
        const f = [...g.gameMap.fixtures.values()][0],
            core = g.getPlayerCore();
        f.revealedAt = null;
        const before = {seen:g.generatorsInSight().length, enemy:g.enemyInSight(), collect:g.canCollect(core)};
        g.revealFixtures();
        return {before, after:{seen:g.generatorsInSight().length, enemy:g.enemyInSight(), collect:g.canCollect(core)},
            log:g.combatLog.filter(l => l.kind === 'generator-seen').map(l => l.what)};
    });
    expect(r).toEqual({
        before:{seen:0, enemy:false, collect:true}, after:{seen:1, enemy:true, collect:false}, log:['Creeper fissure']
    });
    // (Not a free one, a black stalagmite: Maynard, 12-28)
    expect(await withFissure(page, 3, g => {
        const f = [...g.gameMap.fixtures.values()][0], from = g.combatLog.length;
        f.revealedAt = null;
        g.revealFixtures();
        return [f.revealedAt === g.turn, g.combatLog.slice(from).filter(l => l.kind === 'generator-seen').length, g.enemyInSight()];
    }, {free:true})).toEqual([true, 0, false]);
});

test('a creature generator\'s count and countdown, and what it spawned\'s leashes, are saved', async ({page}) => {
    await startGame(page);
    const r = await withFissure(page, 14, (g, fissure, turns) => {
        turns(6);
        const f = () => g.gameMap.fixtures.get(g.key(fissure.x, fissure.y)),
            state = () => ({spawned:f().spawned, spawnIn:f().spawnIn, leashes:g.piecesOf('enemy').map(e => e.leash)});
        const before = JSON.parse(JSON.stringify(state()));
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return {before, after:JSON.parse(JSON.stringify(state()))};
    });
    expect(r.before.spawned).toBe(1);
    expect(r.before.leashes).toHaveLength(1);
    expect(r.after).toEqual(r.before);
});
