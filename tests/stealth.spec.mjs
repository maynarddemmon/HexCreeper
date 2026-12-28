/* global g, c, band, turns */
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
        sp.mapCells = {map:{tileGenerator:{makeRegion() {}}}, nearPlayers:() => [], inSight:() => false};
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
