/* global g, c, band, turns, lurk, logged */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, cellOnPage, T} from './helpers.mjs';

/*  Who's noticed whom (Maynard, 12-27: see Stealth.js): enemies that haven't noticed your
    pieces don't come after them, and each turn may notice one they see, more likely the
    nearer it is, less the better its Stealth. */

const RULES = readData('rules.json5', {real:true}).rules;

/*  Your core alone on open ground, hard to kill, with rules over the tests' (the real
    noticing ones, if real). On window: g, c (your core), band(spots, how), which adds
    enemies ([[x, y] from your core]) of one band, unaware (unless how's null), each its own
    squad, and gives them; and turns(n), which ends n turns. */
const alone = async (page, {real = true, ...rules} = {}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(rules => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore();
        Object.assign(g.gameMap.rules, rules);
        g.fixMaxHp(c, 1000);
        c.fixedHp = 1000;
        window.band = (spots, how) => {
            const id = g.newBand(), ps = spots.map(([x, y]) => g.addPiece('core', 'enemy', c.x + x, c.y + y));
            for (const p of ps) p.band = id;
            if (how) g.setUnaware(ps, how);
            return ps;
        };
        window.turns = n => {
            for (let i = 0; i < n; i++) g.endPlayerTurn();
        };
    }, {...real ? {perceptionRadius:RULES.perceptionRadius, noticeChance:RULES.noticeChance, stealthXp:RULES.stealthXp} : {}, ...rules});
};

test('the chance goes by how far off it is, how far the enemy sees, and Stealth; none past that, or behind a wall', async ({page}) => {
    await alone(page);
    const r = await page.evaluate(() => {
        const [e] = band([[1, 0]], 'post'), out = {}, real = g.skillValue;
        let stealth = 0;
        e.stats.wis = 8;
        g.skillValue = function(p, id, m) {return id === 'stealth' ? stealth : real.call(g, p, id, m);};
        const at = x => {
            g.gameMap.board.delete(g.key(e.x, e.y));
            e.x = c.x + x;
            g.gameMap.board.set(g.key(e.x, e.y), e.id);
            return g.noticeChance(e, c);
        };
        out.range = g.perceptionOf(e);
        out.none = [1, 2, 4, 6, 8, 11, 12].map(at);
        stealth = 5;
        out.some = [1, 2, 4, 6, 8, 11, 12].map(at);
        stealth = 10;
        out.ten = [1, 2, 4, 6, 8, 11, 12].map(at);
        stealth = 30;
        out.good = [1, 2, 4, 6, 8, 11, 12].map(at);
        stealth = 0;
        at(4);
        g.skillValue = real;
        return out;
    });
    // (With none, all that see it; then the less for how far off it is, the more Stealth: Maynard, 12-28)
    expect(r).toEqual({range:11, none:[100, 100, 100, 100, 100, 100, 0], some:[95, 89, 77, 64, 49, 18, 0], ten:[90, 79, 58, 38, 19, 0, 0], good:[70, 56, 32, 10, 0, 0, 0]});
    // (An opaque wall between)
    expect(await page.evaluate(() => {
        const [e] = g.piecesOf('enemy'), chance = g.noticeChance(e, c);
        g.gameMap.terrain.set(g.key(c.x + 2, c.y), g.makeWall(c.x + 2, c.y));
        return [chance, g.noticeChance(e, c)];
    })).toEqual([58, 0]); // (its own Stealth: agility 10)
});

test('it goes by the enemy\'s eyes: a piece of yours asleep, that sees nothing, can be noticed', async ({page}) => {
    await alone(page);
    expect(await page.evaluate(() => {
        const [e] = band([[3, 0]], 'post'), awake = g.noticeChance(e, c);
        g.isAsleep = p => p === c;
        const out = [g.inSight(e.x, e.y), g.noticeChance(e, c) === awake, awake > 0];
        delete g.isAsleep;
        return out;
    })).toEqual([false, true, true]);
});

test('one that hasn\'t noticed you stays put; one that has comes, with all its band; noticing\'s in the log', async ({page}) => {
    await alone(page, {noticeChance:'0'});
    const r = await page.evaluate(() => {
        const near = () => Math.min(...ps.map(p => g.cellDist(p, c))), ps = band([[6, 0], [6, 2], [7, -1]], 'post'), out = [];
        turns(8);
        out.push(near(), ps.map(p => g.isUnaware(p)));
        // (Only one of them can)
        g.noticeChance = (e, p) => e === ps[1] && p === c ? 100 : 0;
        turns(1);
        out.push(ps.map(p => g.isUnaware(p)), g.combatLog.some(e => e.kind === 'noticed'));
        turns(8);
        out.push(near());
        return out;
    });
    expect(r).toEqual([6, [true, true, true], [false, false, false], true, 1]);
});

test('attacking one, hit or miss, lets all its band know, not others', async ({page}) => {
    await alone(page, {noticeChance:'0', hitChance:'0', hitMin:0});
    expect(await page.evaluate(() => {
        const ps = band([[1, 0], [3, 0]], 'post'), others = band([[0, 3]], 'post');
        g.strike(c, ps[0]);
        return [...ps, ...others].map(p => g.isUnaware(p));
    })).toEqual([false, false, true]);
});

test('a roaming band goes about; one looking for a place of its own stays where there\'s nobody else; one kept to a place doesn\'t move', async ({page}) => {
    await alone(page, {noticeChance:'0'});
    const r = await page.evaluate(() => {
        g.gameMap.isMade = () => true; // (the open ground of clearBoard isn't, to its generator)
        const [roamer] = band([[12, 0]], 'roam'), [settler] = band([[-12, 0]], 'settle'), [post] = band([[0, 12]], 'post'),
            been = {roam:new Set(), post:new Set()};
        let settled = 0;
        for (let i = 0; i < 80; i++) {
            turns(1);
            been.roam.add(g.key(roamer.x, roamer.y));
            been.post.add(g.key(post.x, post.y));
            if (!settled && settler.unaware === 'post') settled = [settler.x, settler.y];
        }
        return {
            roam:been.roam.size > 10, post:been.post.size, still:[roamer, settler, post].map(p => p.unaware),
            settled:settled && settled[0] === settler.x && settled[1] === settler.y,
            alone:!g.piecesOf('enemy').some(e => e !== settler && e !== roamer && g.cellDist(e, settler) <= 10)
        };
    });
    expect(r).toEqual({roam:true, post:1, still:['roam', 'post', 'post'], settled:true, alone:true});
});

test('a leashed one that has noticed you forgets once you\'re out of its range; a guard knows who threatens its generator', async ({page}) => {
    await alone(page, {noticeChance:'100'});
    expect(await page.evaluate(() => {
        const [e] = band([[3, 0]], 'leash'), out = [];
        e.leash = {x:e.x, y:e.y, wander:1, aggro:4, guard:false};
        turns(1);
        out.push(g.isUnaware(e));
        e.leash.aggro = 0;
        e.leash.x += 20;
        turns(1);
        out.push(g.isUnaware(e));
        // (Can't see you, but you're at its generator)
        g.gameMap.rules.noticeChance = '0';
        e.leash.guard = true;
        turns(1);
        out.push(g.isUnaware(e));
        g.threatsTo = () => [c];
        turns(1);
        out.push(g.isUnaware(e));
        return out;
    })).toEqual([false, true, true, false]);
});

test('Stealth earns for each step nearer unnoticed, not for waiting; an untrained one\'s 10 worse', async ({page}) => {
    await alone(page, {noticeChance:'1', stealthXp:'2'});
    expect(await page.evaluate(() => {
        const [e] = band([[6, 0]], 'post'), got = [], was = g.earnXp;
        g.earnXp = (p, id, xp) => {
            if (id === 'stealth') got.push(xp);
            return was.call(g, p, id, xp);
        };
        g.rngFor = (rng => (what, ...more) => what === 'notice' ? () => 0.99 : rng.call(g, what, ...more))(g.rngFor);
        const to = d => {
            g.gameMap.board.delete(g.key(c.x, c.y));
            c.x = e.x - d;
            g.gameMap.board.set(g.key(c.x, c.y), c.id);
            g.enemiesLook([e]);
        };
        for (const d of [6, 6, 5, 6, 5, 4]) to(d);
        return got;
    })).toEqual([200, 200, 200]);
    expect(RULES.untrainedPenalties.stealth).toBe(-10);
});

test('what the caverns spawn hasn\'t noticed you, and does as its weights say; saved and loaded', async ({page}) => {
    await alone(page);
    expect(await page.evaluate(() => {
        const how = {post:0, roam:0, settle:0}, was = g.gameMap.spawnGenerator, out = [];
        const sp = new hc.CavernsSpawnGenerator(g, {}), region = {kind:'cavern', id:'x', cells:new Set(), size:10};
        sp.mapCells = {map:{tileGenerator:{makeRegion() {}}}, nearPlayers:() => [], sighted:() => () => false};
        sp.spawnGroup = () => [{owner:'enemy'}];
        const made = [], set = g.setUnaware;
        g.setUnaware = (ps, h) => {
            made.push(h);
            set.call(g, ps, h);
        };
        sp.chance = {cavern:100, tunnel:100};
        for (let i = 0; i < 60; i++) {
            sp.chance.cavern = 100;
            sp.roll({...region, id:'x' + i}, c);
        }
        for (const h of made) how[h]++;
        out.push(Object.values(how).every(n => n > 5));
        made.length = 0;
        sp.attrs = {...sp.attrs, bandsPost:0, bandsRoam:0, bandsSettle:0};
        sp.chance.cavern = 100;
        sp.roll({...region, id:'y'}, c);
        out.push(made.length, !!was);
        delete g.setUnaware;
        const [e] = band([[9, 0]], 'roam'), id = e.id;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.push(g.pieces.get(id).unaware);
        return out;
    })).toEqual([true, 0, true, 'roam']);
});

test('pointing at it says so, with the chance; a follower told to fight leaves it be', async ({page}) => {
    await alone(page, {noticeChance:'37'});
    const at = await page.evaluate(() => {
        const [e] = band([[2, 0]], 'post'), f = g.addPiece('core', 'player', c.x + 1, c.y - 1, c.id);
        g.setOrder(f, 'fight');
        f.ap = 500;
        g.fightAlone();
        const out = [g.isUnaware(e), g.combatLog.some(l => l.kind === 'hit' || l.kind === 'miss')];
        g.selectedId = c.id;
        hc.app.centerOn(false);
        return {out, cell:[e.x, e.y]};
    });
    expect(at.out).toEqual([true, false]);
    await page.mouse.move(...await cellOnPage(page, ...at.cell));
    await expect(page.getByText(T('status-unaware-chance', 37))).toBeVisible();
});

test('a follower fighting one that\'s after you leaves be another next to it that isn\'t yet, however easy to kill', async ({page}) => {
    await alone(page);
    expect(await page.evaluate(() => {
        const f = g.addPiece('core', 'player', c.x + 1, c.y, c.id), [after] = band([[2, 0]], null), [other] = band([[2, -1]], 'post');
        g.fixMaxHp(after, 1000);
        g.fixMaxHp(other, 1);
        g.setOrder(f, 'fight');
        f.ap = 500;
        const best = p => (({x, y}) => g.pieceAt(x, y).id)(g.bestAttack(f, ...p ? [p] : []));
        const out = [best() === other.id, best([after]) === after.id];
        g.fightAlone();
        return [...out, g.isUnaware(other), g.hpOf(other), after.struckOn === g.turn];
    })).toEqual([true, true, true, 1, true]);
});

// ---- Enemies that hide (Maynard, 12-28) ----
/*  With alone: lurk(x, y, more), an enemy lurking there (from your core), one that hasn't
    noticed you if unaware; and what's logged since. */
const lurking = async (page, rules = {}) => {
    await alone(page, rules);
    await page.evaluate(() => {
        window.lurk = (x, y, unaware = null) => {
            const e = g.addPiece('core', 'enemy', c.x + x, c.y + y);
            e.traits = ['test_lurker'];
            if (unaware) e.unaware = unaware;
            e.lurking = true;
            g.fixMaxHp(e, 100);
            return e;
        };
        if (!hc.traits.get('test_lurker')) hc.traits.define({test_lurker:{name:'Lurker', lurks:14, sneakDamage:2, sneakCrit:0}});
        window.logged = kind => g.combatLog.filter(l => l.kind === kind).length;
    });
};

test('the kobolds and creepers have a trait for it; what\'s spawned out of sight lurks, in sight doesn\'t, nor what can\'t', async ({page}) => {
    const has = readData('entities.json5', {real:true}).species;
    expect(['creeper', 'kobold', 'goblin'].map(id => (has[id].traits ?? []).includes('lurker'))).toEqual([true, true, false]);
    await lurking(page);
    expect(await page.evaluate(() => {
        const near = lurk(3, 0, 'post'), far = lurk(40, 0, 'post'), plain = lurk(41, 0, 'post'), aware = lurk(42, 0);
        plain.traits = [];
        for (const e of [near, far, plain, aware]) delete e.lurking;
        g.goLurking([near, far, plain, aware]);
        return [near, far, plain, aware].map(e => g.isLurking(e));
    })).toEqual([false, true, false, false]);
});

test('one lurking in sight isn\'t known of: not an enemy in sight, nothing to attack, or to point at; one spotted is, and logged', async ({page}) => {
    await lurking(page, {noticeChance:'0'});
    const r = await page.evaluate(() => {
        const e = lurk(1, 0), out = {}, look = () => [
            g.enemyInSight(), g.attackTargets(c).some(t => t.target === e), g.canAttack(c), !!g.knownAt(e.x, e.y), g.foesOf().length,
            !!g.findMove(c, e.x, e.y)?.attack, !!g.whoOf(e).hidden, !!e.noticed
        ];
        g.playersLook();
        out.lurks = look();
        g.fx(e.x, e.y, 'x', '--dmg', {});
        out.fx = g.effects.filter(f => f.text === 'x').length;
        g.gameMap.rules.noticeChance = '100';
        g.playersLook();
        g.noticeEnemies();
        out.seen = look();
        out.log = [logged('spotted'), logged('ambush')];
        return out;
    });
    expect(r).toEqual({
        lurks:[false, false, false, false, 0, false, true, false], fx:0, seen:[true, true, true, true, 1, true, false, true], log:[1, 0]
    });
});

test('the chance to spot one goes by how far off it is, your wisdom, and its Stealth; none asleep, or behind a wall; the turn\'s end rolls it', async ({page}) => {
    await lurking(page);
    const r = await page.evaluate(() => {
        const e = lurk(4, 0, 'post'), out = {}, real = g.skillValue;
        g.skillValue = function(p, id, m) {return id === 'stealth' ? 2 : real.call(g, p, id, m);};
        c.stats.wis = 10;
        out.wise = g.spotChance(c, e);
        c.stats.wis = 6;
        out.dull = g.spotChance(c, e);
        c.stats.wis = 10;
        e.traits = [];
        out.plain = g.spotChance(c, e);
        e.traits = ['test_lurker'];
        g.isAsleep = p => p === c;
        out.asleep = g.spotChance(c, e);
        delete g.isAsleep;
        g.skillValue = real;
        g.gameMap.rules.noticeChance = '100';
        const wall = [c.x + 2, c.y];
        g.gameMap.terrain.set(g.key(...wall), g.makeWall(...wall));
        out.wall = g.spotChance(c, e);
        g.gameMap.terrain.delete(g.key(...wall));
        g.world.changed();
        turns(1);
        out.turn = g.isLurking(e);
        return out;
    });
    // (Seeing 14 and 9 hexes, against 16; 100 * (1 - 3 / 14) ^ 1.5 - 16)
    expect(r).toMatchObject({wise:53, dull:38, asleep:0, wall:0, turn:false});
    expect(r.plain).toBeGreaterThan(r.wise);
});

test('walking into one finds it, for nothing, and goes nowhere; so does jumping onto one; its band knows of you', async ({page}) => {
    await lurking(page, {noticeChance:'0'});
    expect(await page.evaluate(() => {
        const out = [];
        for (const [x, jump] of [[1, false], [2, true]]) {
            const e = lurk(x, 0, 'post'), at = [c.x, c.y], ap = c.ap = 200, m = g.findMove(c, e.x, e.y),
                did = jump ? g.playerJump(c, e.x, e.y) : g.playerAct(c, e.x, e.y);
            out.push([did, jump || !!m && !m.attack, c.x === at[0] && c.y === at[1], ap === c.ap, g.isLurking(e), g.isUnaware(e), g.enemyInSight()]);
            g.removePiece(e);
        }
        return [...out, logged('spotted')];
    })).toEqual([[true, true, true, true, false, false, true], [true, true, true, true, false, false, true], 2]);
});

test('attacking, it shows itself, and that blow does what its trait adds; the next doesn\'t; hurt, it shows itself too', async ({page}) => {
    await lurking(page, {noticeChance:'0', hitChance:'100', critChance:'0', hitMax:100});
    expect(await page.evaluate(() => {
        const e = lurk(1, 0), hurts = [];
        e.damage = {slashing:[3, 3]};
        for (let i = 0; i < 2; i++) {
            const was = g.hpOf(c);
            g.combatRoll = () => 0.5;
            g.strike(e, c, null);
            hurts.push(was - g.hpOf(c));
        }
        const d = lurk(2, 0);
        g.damage(d, 1, null);
        return [hurts[0] - hurts[1], g.isLurking(e), e.ambush ?? null, logged('ambush'), g.isLurking(d), logged('spotted')];
    })).toEqual([2, false, null, 1, false, 1]);
});

test('it comes for you lurking once it\'s noticed you, strikes as it gets to you, and isn\'t told of till then; it\'s saved', async ({page}) => {
    await lurking(page, {noticeChance:'0'});
    expect(await page.evaluate(() => {
        const e = lurk(6, 0), was = g.cellDist(e, c);
        turns(1);
        const came = g.cellDist(e, c) < was, hid = g.isLurking(e), moved = g.motions.filter(m => m.id === e.id).length;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const q = g.piecesOf('enemy')[0], saved = g.isLurking(q);
        for (let i = 0; i < 6 && g.isLurking(q); i++) g.endPlayerTurn();
        return [came, hid, moved, saved, g.isLurking(q), logged('ambush'), logged('noticed')];
    })).toEqual([true, true, 0, true, false, 1, 0]);
});
