import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, putFixture} from './helpers.mjs';

/*  Fixtures (heals and harms): their kinds' properties (Fixtures.js). Most tests use
    kinds of their own, so editing the game's data doesn't break them. */

// Makes the fixtures these kinds of the type ('heal' or 'harm'), with the others
// this test has defined (but none of the game's).
const define = (page, type, data) => page.evaluate(([type, data]) => {
    window.testFixtures = {...window.testFixtures, ...Object.fromEntries(Object.entries(data).map(([id, e]) => [id, {type, ...e}]))};
    hc.fixtures.define(window.testFixtures);
}, [type, data]);

// A fixture of the kind at (x, y), made as the game makes them but not yet revealed.
const putHidden = (page, x, y, subtype) => page.evaluate(([x, y, subtype]) => {
    const g = hc.app.game;
    g.gameMap.fixtures.set(g.key(x, y), g.makeFixture(x, y, subtype));
}, [x, y, subtype]);

// The fixture at (x, y), or null.
const fixtureAt = (page, x, y) => page.evaluate(([x, y]) => hc.app.game.gameMap.fixtures.get(hc.app.game.key(x, y)) ?? null, [x, y]);

// Moves the core by (dx, dy) as its move, and the turn ends (by itself, once there's
// nothing left to do, or else here).
const step = (page, dx, dy, mode) => page.evaluate(([dx, dy, mode]) => {
    const g = hc.app.game, c = g.getPlayerCore(), turn = g.turn,
        ok = g.playerAct(c, c.x + dx, c.y + dy, mode ?? undefined);
    if (g.turn === turn) g.playerWait();
    return ok;
}, [dx, dy, mode ?? null]);

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('the game\'s fixtures load, each with its type; bad ones are refused', async ({page}) => {
    const problems = await startGame(page);
    expect(await page.evaluate(() => hc.FIXTURE_TYPES.map(type => hc.fixtures.list().filter(f => f.type === type).map(s => s.id)))).toEqual([
        ['heal', 'salve'], ['harm', 'trap', 'mine'],
        ['barricade', 'broken_barricade', 'iron_bars', 'portcullis', 'net', 'hedge', 'wooden_door', 'town_door', 'undercroft_door', 'broken_door', 'chest', 'iron_bound_chest', 'ornate_chest', 'cabinet',
            'forge', 'brazier', 'wall_torch', 'glowing_lichen', 'scratched_rock', 'ladder', 'bedroll', 'stone_block', 'lever', 'table', 'store_counter', 'blacksmith_counter', 'bar_counter', 'hiring_board', 'leather_counter', 'tannery', 'apothecary_counter', 'signpost', 'mushroom_patch', 'stalk_clump', 'wormwood_patch', 'fire_pit', 'tree', 'young_tree', 'old_tree', 'stump', 'font', 'basin', 'altar', 'flame_altar', 'cache', 'chalk_mark', 'spring', 'drain', 'creeper_fissure', 'wooden_bridge', 'stone_bridge', 'healing_puffball',
            'healing_puffball_spent', 'choking_puffball', 'choking_puffball_spent', 'steam_vent', 'fumarole', 'stalagmite', 'black_stalagmite', 'young_black_stalagmite', 'small_black_stalagmite', 'slime_puddle', 'young_slime_puddle', 'ice_spike', 'basalt_column', 'spatter_spire',
            'purple_crystal', 'blue_crystal', 'glass_bridge', 'broken_glass_bridge', 'sandstone_pillar', 'sandstone_arch', 'steady_wind', 'updraft', 'fitful_updraft', 'scoured_pillar', 'scoured_arch', 'tall_crystal', 'sonic_crystal', 'shock_crystal', 'acid_crystal', 'blast_crystal']
    ]);
    await define(page, 'heal', {
        ok:{name:'ok', pool:3},
        wholeOfInfinite:{name:'a', pool:'infinite'},       // magnitude "pool" needs a pool
        noPool:{name:'b', magnitude:1},
        shape:{name:'c', pool:1, area:{radius:1, shape:'square'}},
        count:{name:'d', pool:1, duration:{count:0}},
        reveal:{name:'e', pool:1, revealMode:'soon'},
        range:{name:'f', pool:{min:3, max:2}},
        type:{name:'g', pool:1, type:'teleport'}
    });
    expect(await page.evaluate(() => hc.fixtures.list().map(s => s.id))).toEqual(['ok']);
    // (Each saying what's wrong, and why: see Check.js)
    expect(problems.errors.filter(e => /^Bad /.test(e))).toEqual([
        'Bad fixture wholeOfInfinite: magnitude: should be n or {min, max}, for an infinite pool',
        'Bad fixture noPool: pool: should be n, {min, max} or "infinite"',
        'Bad fixture shape: area: should be a radius, or {radius, shape ("flat", "ring" or "fade")} (it\'s {"radius":1,"shape":"square"})',
        'Bad fixture count: duration: should be "exhausted", "once", {count:n} or {countdown:n} (n at least 1) (it\'s {"count":0})',
        'Bad fixture reveal: revealMode: should be "instant", "hidden" or {proximity:n} (it\'s "soon")',
        'Bad fixture range: pool: should be n, {min, max} or "infinite" (it\'s {"min":3,"max":2})',
        'Bad fixture type: type: should be one of heal, harm, feature (it\'s "teleport")'
    ]);
});

test('each use gives the magnitude while the pool lasts, then the fixture is gone', async ({page}) => {
    await define(page, 'harm', {
        some:{name:'Some', pool:5, magnitude:2},
        endless:{name:'Endless', pool:'infinite', magnitude:3},
        twice:{name:'Twice', pool:100, magnitude:1, duration:{count:2}},
        once:{name:'Once', pool:100, magnitude:1, duration:'once'}
    });
    // What the core is given (here, the damage it takes), with the HP to take it all
    await page.evaluate(() => {
        const g = hc.app.game, effect = g.fixtureEffect;
        g.fixMaxHp(g.getPlayerCore(), 100);
        window.got = 0;
        g.fixtureEffect = function(t, p, amount) {
            window.got += amount;
            return effect.call(this, t, p, amount);
        };
    });
    const run = async subtype => {
        await putFixture(page, 1, 0, subtype);
        const out = [];
        for (let i = 0; i < 3; i++) {
            const before = await page.evaluate(() => window.got);
            await step(page, 1, 0);
            out.push(await page.evaluate(b => window.got - b, before));
            await step(page, -1, 0);
        }
        const fixture = await fixtureAt(page, 1, 0);
        return {gained:out, left:fixture ? fixture.pool : 'gone'};
    };
    expect(await run('some')).toEqual({gained:[2, 2, 1], left:'gone'});
    expect(await run('endless')).toEqual({gained:[3, 3, 3], left:null});
    expect(await run('twice')).toEqual({gained:[1, 1, 0], left:'gone'});
    expect(await run('once')).toEqual({gained:[1, 0, 0], left:'gone'});
});

test('an area: flat, ring or fade, nearest first while the pool lasts; harm hits enemies too', async ({page}) => {
    await define(page, 'harm', {
        flat:{name:'Flat', pool:4, magnitude:3, area:1},
        ring:{name:'Ring', pool:'infinite', magnitude:1, area:{radius:1, shape:'ring'}, duration:'once'},
        fade:{name:'Fade', pool:'infinite', magnitude:4, area:{radius:1, shape:'fade'}, duration:'once'}
    });
    await define(page, 'harm', {blast:{name:'Blast', pool:'infinite', magnitude:1, area:1, duration:'once'}});
    // The core at (0, 0), a at (2, 0) linked to it, and an enemy at (1, 1): the fixture goes at (1, 0).
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, c);
        g.playerPlace(2, 0, g.pieceAt(1, 0));
        g.removePiece(g.pieceAt(1, 0));
        g.pieceAt(2, 0).parentId = c.id;
        g.addPiece('core', 'enemy', 1, 1);
        g.enemyPhase = () => {};            // so the enemy stays put
        g.recomputeRanks();
        for (const p of g.pieces.values()) g.fixMaxHp(p, 20);
        g.playerWait();
        // What each piece gets.
        const effect = g.fixtureEffect;
        window.got = {};
        g.fixtureEffect = function(t, p, amount) {
            window.got[p.id] = (window.got[p.id] ?? 0) + amount;
            return effect.call(this, t, p, amount);
        };
    });
    const scores = () => page.evaluate(() => {
        const g = hc.app.game;
        return [window.got[g.getPlayerCore().id] ?? 0, window.got[g.pieceAt(2, 0).id] ?? 0];
    });
    const use = async subtype => {
        const before = await scores();
        await putFixture(page, 1, 0, subtype);
        await step(page, 1, 0, 'free');     // (so a stays put when the core moves)
        const after = await scores();
        await step(page, -1, 0, 'free');
        return after.map((s, i) => s - before[i]);
    };
    expect(await use('flat')).toEqual([3, 1]);   // the core, on it, first; a gets what's left
    expect(await use('ring')).toEqual([0, 1]);   // not the center
    expect(await use('fade')).toEqual([4, 2]);   // 4 x 2/2, then 4 x 1/2
    await putFixture(page, 1, 0, 'blast');
    const hp = () => page.evaluate(() => {
        const g = hc.app.game;
        return [g.hpOf(g.getPlayerCore()), g.hpOf(g.pieceAt(2, 0)), g.hpOf(g.pieceAt(1, 1))];
    });
    const before = await hp();
    await page.evaluate(() => hc.app.game.playerAct(hc.app.game.getPlayerCore(), 1, 0, 'free'));
    expect((await hp()).map((h, i) => before[i] - h)).toEqual([1, 1, 1]);
});

test('reveal: instant once in sight, hidden only once entered, proximity within range even out of sight', async ({page}) => {
    await define(page, 'heal', {
        instant:{name:'Instant', pool:1},
        hidden:{name:'Hidden', pool:1, revealMode:'hidden'},
        near:{name:'Near', pool:1, revealMode:{proximity:2}}
    });
    await page.evaluate(() => {
        hc.cfg.VISION.fog = true;
        hc.app.game.gameMap.rules.visionRadius = '6';
    });
    await putHidden(page, 0, -3, 'instant');   // in sight
    await putHidden(page, 0, -9, 'instant');   // out of sight
    await putHidden(page, 1, 0, 'hidden');
    await putHidden(page, -3, 0, 'near');
    // A wall between the core and (0, 2), with a "near" fixture behind it.
    await putTerrain(page, 0, 1, 'wall', 'stone_wall');
    await putTerrain(page, -1, 2, 'wall', 'stone_wall');
    await putTerrain(page, 1, 1, 'wall', 'stone_wall');
    await putHidden(page, 0, 2, 'near');
    const revealed = () => page.evaluate(() => {
        const g = hc.app.game;
        g.revealFixtures();
        return Object.fromEntries(['0,-3', '0,-9', '1,0', '-3,0', '0,2'].map(k => [k,
            g.gameMap.fixtures.get(hc.cellKey(...k.split(',').map(Number)))?.revealedAt != null]));
    });
    expect(await revealed()).toEqual({'0,-3':true, '0,-9':false, '1,0':false, '-3,0':false, '0,2':true});
    expect(await page.evaluate(() => hc.app.game.canSee(hc.app.game.getPlayerCore(), {x:0, y:2}))).toBe(false);
    await step(page, -1, 0);                            // within 2 of (-3, 0)
    expect((await revealed())['-3,0']).toBe(true);
    await step(page, 1, 0);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.setHp(g.getPlayerCore(), g.hpOf(g.getPlayerCore()) - 1); // so it's needed
    });
    await step(page, 1, 0);                             // onto the hidden one: found, and used
    expect(await revealed()).toMatchObject({'0,-9':false});
    expect(await page.evaluate(() => hc.app.game.gameMap.fixtures.has(hc.cellKey(1, 0)))).toBe(false);
});

test('a magnitude shows as showMagnitude says; the pool shows with showPool', async ({page}) => {
    await define(page, 'heal', {
        near:{name:'Near', pool:9, magnitude:3, showMagnitude:{proximity:1}, showPool:true},
        secret:{name:'Secret', pool:9, magnitude:3, showMagnitude:'hidden'}
    });
    await putHidden(page, 3, 0, 'near');
    await putHidden(page, 0, 3, 'secret');
    const shown = () => page.evaluate(() => {
        const g = hc.app.game;
        g.revealFixtures();
        const at = k => g.gameMap.fixtures.get(hc.cellKey(...k.split(',').map(Number)));
        return ['3,0', '0,3'].map(k => [at(k).revealedAt != null, at(k).shown]);
    });
    expect(await shown()).toEqual([[true, false], [true, false]]);
    await step(page, 1, 0);
    await step(page, 1, 0);                              // next to "near"
    expect(await shown()).toEqual([[true, true], [true, false]]);
    expect(await page.evaluate(() => hc.app.game.fixtureType(hc.app.game.gameMap.fixtures.get(hc.cellKey(3, 0))).showPool)).toBe(true);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.gameMap.board.delete(g.key(c.x, c.y));
        c.x = 0;
        c.y = 2;
        g.gameMap.board.set(g.key(0, 2), c.id);
    });
    await step(page, 0, 1);                              // onto "secret": used, so shown
    expect(await page.evaluate(() => hc.app.game.gameMap.fixtures.get(hc.cellKey(0, 3)).shown)).toBe(true);
});

test('a countdown runs from when the fixture is revealed', async ({page}) => {
    await define(page, 'heal', {brief:{name:'Brief', pool:'infinite', magnitude:1, revealMode:{proximity:1}, duration:{countdown:2}}});
    await putHidden(page, 3, 0, 'brief');
    for (let i = 0; i < 3; i++) await page.evaluate(() => hc.app.game.playerWait());
    expect(await fixtureAt(page, 3, 0)).not.toBeNull();  // not revealed, so not counting
    await step(page, 1, 0);
    await step(page, 1, 0);                              // 1 away: revealed
    const at = (await fixtureAt(page, 3, 0)).revealedAt;
    // Turns since it was revealed, and whether it's still there, until it's gone.
    expect(await page.evaluate(at => {
        const g = hc.app.game, out = [];
        while (g.turn - at < 3) {
            out.push([g.turn - at, g.gameMap.fixtures.has(hc.cellKey(3, 0))]);
            g.playerWait();
        }
        return out;
    }, at)).toEqual([[1, true], [2, false]]);
});

