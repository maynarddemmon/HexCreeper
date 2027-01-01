/* global g, c, at, hide, look, found, perceives, roll, ally */
import {test, expect} from '@playwright/test';
import {startGame} from './helpers.mjs';

/*  Secrets (Maynard, 12-31; see js/hc/model/Secrets.js): a cell that's what it appears as till
    it's found. On window: g, c (your core, alone on open ground); at(n), the cell n east of it ([dx, dy], that far);
    hide(n, real, spec), the cell n east of it made what real says ({fixture, wall}: a kind's id,
    or none) and hidden as spec says; look(n), what's there: {wall, fixture, open}; found(), what
    the log says was. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await page.evaluate(() => {
        hc.quests.define({t:{scratch:{told:false}, nodes:{idle:{exits:[{when:'false', to:[]}]}}}});
        hc.app.newGame();
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore();
        g.gameMap.spawnGenerator.piecesMoved = g.gameMap.spawnGenerator.endTurn = () => {};
        for (const p of g.piecesOf('enemy')) g.removePiece(p);
        for (const {x, y} of hc.hex.disk(c.x, c.y, 8).map(q => Array.isArray(q) ? {x:q[0], y:q[1]} : q)) {
            g.gameMap.terrain.delete(g.key(x, y));
            g.gameMap.fixtures.delete(g.key(x, y));
        }
        window.at = n => Array.isArray(n) ? {x:c.x + n[0], y:c.y + n[1]} : {x:c.x + n, y:c.y};
        window.hide = (n, {fixture = null} = {}, spec = {}) => {
            const {x, y} = at(n);
            if (fixture) g.gameMap.fixtures.set(g.key(x, y), g.makeFixture(x, y, fixture, () => 0.5));
            g.hideCell(x, y, spec, () => 0.5);
        };
        window.look = n => {
            const {x, y} = at(n), f = g.gameMap.fixtures.get(g.key(x, y));
            return {wall:g.solidOf(g.terrainAt(x, y)) ? g.terrainAt(x, y).solid : null, fixture:f?.subtype ?? null, known:f?.revealedAt != null, open:g.isOpen(x, y)};
        };
        window.found = () => g.combatLog.filter(e => e.kind === 'secret').map(e => hc.logText.logLine(e).replace(/^\S+ · /, ''));
    });
});

test('a wall that\'s a door, a wall that\'s a way through, a floor with a chest in it, a rock that\'s a chest: each is what it appears as till it\'s found, for everything that looks', async ({page}) => {
    const r = await page.evaluate(() => {
        const all = [[2, 0], [0, 2], [-2, 0], [0, -2]]; // (none behind another)
        hide(all[0], {fixture:'wooden_door'}, {appearsAs:'stone_wall'});
        hide(all[1], {}, {appearsAs:'earth'});
        hide(all[2], {fixture:'chest'});
        hide(all[3], {fixture:'chest'}, {appearsAs:'stalagmite'});
        const before = all.map(look), hidden = all.map(n => !!g.secretAt(at(n).x, at(n).y));
        for (const n of all) g.findSecret(g.secretAt(at(n).x, at(n).y), c);
        return {before, hidden, after:all.map(look), left:g.world.secrets.size, log:found()};
    });
    expect(r.before).toEqual([
        {wall:'stone_wall', fixture:null, known:false, open:false},
        {wall:'earth', fixture:null, known:false, open:false},
        {wall:null, fixture:null, known:false, open:true},
        {wall:null, fixture:'stalagmite', known:expect.any(Boolean), open:false}
    ]);
    expect(r.hidden).toEqual([true, true, true, true]);
    expect(r.after).toEqual([
        {wall:null, fixture:'wooden_door', known:true, open:false},
        {wall:null, fixture:null, known:false, open:true},
        {wall:null, fixture:'chest', known:true, open:false},
        {wall:null, fixture:'chest', known:true, open:false}
    ]);
    expect(r.left).toBe(0);
    expect(r.log.map(s => s.replace(/^.* finds/, 'finds'))).toEqual([
        'finds a hidden wooden door.', 'finds a hidden passage.', 'finds a hidden chest.', 'finds a hidden chest.'
    ]);
});

test('told of it (when), one in sight is found at the turn\'s end, and one out of sight once it\'s seen; saved and loaded meanwhile, it\'s still hidden', async ({page}) => {
    const r = await page.evaluate(() => {
        hc.cfg.VISION.fog = true;
        hide(2, {fixture:'wooden_door'}, {appearsAs:'stone_wall', when:'scratch.told'});
        hide(3, {}, {appearsAs:'stone_wall', when:'scratch.told'});
        g.noticeEnemies();
        g.playerWait();
        const out = {untold:[look(2).wall, look(3).wall]}, copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.kept = [...copy.world.secrets.values()].map(s => [s.x - c.x, s.solid, s.fixture?.subtype ?? null, s.when]);
        out.same = JSON.stringify(copy.exportToObj()) === JSON.stringify(g.exportToObj());
        g.scratch.told = true;
        g.playerWait();
        // (The one behind it's out of sight: a wall, then a shut door, in the way)
        out.told = [look(2).fixture, look(3).wall];
        const door = g.fixtureAt(at(2).x, at(2).y);
        door.state = {...door.state, open:true};
        g.world.changed();
        g.playerWait();
        out.opened = look(3);
        out.log = found().length;
        return out;
    });
    expect(r.untold).toEqual(['stone_wall', 'stone_wall']);
    expect(r.kept).toEqual([[2, true, 'wooden_door', 'scratch.told'], [3, true, null, 'scratch.told']]);
    expect(r.same).toBe(true);
    expect(r.told).toEqual(['wooden_door', 'stone_wall']);
    expect(r.opened).toEqual({wall:null, fixture:null, known:false, open:true});
    expect(r.log).toBe(2);
});

test('struck, dug into or burnt, what hides it gives it up, whole; a trap hidden in the floor goes off all the same', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, rolls = n => {g.combatRoll = () => n;};
        rolls(0.5);
        hide(1, {fixture:'wooden_door'}, {appearsAs:'stone_wall'});
        out.broke = g.damageWall(g.wallAt(at(1).x, at(1).y), c);
        const door = g.fixtureAt(at(1).x, at(1).y);
        out.door = [door.subtype, door.hp === g.fixtureType(door).hp];
        g.gameMap.fixtures.clear();
        hide(1, {fixture:'chest'}, {appearsAs:'tree'});
        g.removeFixture(g.gameMap.fixtures.get(g.key(at(1).x, at(1).y)), null);
        out.tree = look(1).fixture;
        g.gameMap.fixtures.clear();
        hide(1, {fixture:'wooden_door'});
        out.dug = [g.damageFloor(at(1).x, at(1).y, c), look(1).fixture];
        g.gameMap.fixtures.clear();
        hide(1, {fixture:'trap'});
        const before = g.hpOf(c), to = at(1);
        out.stepped = g.playerAct(c, to.x, to.y);
        out.hurt = g.hpOf(c) < before;
        out.there = c.x === to.x && !g.world.secrets.size;
        return out;
    });
    expect(r).toEqual({broke:false, door:['wooden_door', true], tree:'chest', dug:[0, 'wooden_door'], stepped:true, hurt:true, there:true});
});

test('what\'s in the way, found under a piece, waits till it\'s gone', async ({page}) => {
    const r = await page.evaluate(() => {
        hide(1, {fixture:'chest'});
        const s = g.secretAt(at(1).x, at(1).y), home = {x:c.x, y:c.y}, kind = () => g.gameMap.fixtures.get(g.key(home.x + 1, home.y))?.subtype ?? null;
        g.playerAct(c, home.x + 1, home.y);
        const out = [g.findSecret(s, c), kind()];
        g.playerWait();
        out.push(kind());
        g.playerAct(c, home.x, home.y);
        out.push(kind());
        return out;
    });
    expect(r).toEqual([false, null, null, 'chest']);
});

test('nor does it take the place of what\'s been put there since: a ladder set up on it, a chest slid onto it, or pushed; found as it is, it\'s there once that\'s gone', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = [], kind = n => look(n).fixture, k = n => g.key(at(n).x, at(n).y),
            put = (n, subtype) => g.gameMap.fixtures.set(k(n), Object.assign(g.makeFixture(at(n).x, at(n).y, subtype, () => 0.5), {revealedAt:0}));
        // (A hidden chest, a hidden way through, and a chest that looks like a rock, which is no more in its own way)
        hide(1, {fixture:'chest'});
        hide(2, {});
        hide(3, {fixture:'chest'}, {appearsAs:'stalagmite'});
        for (const n of [1, 2]) put(n, 'table');
        out.push([1, 2, 3].map(n => g.findSecret(g.secretAt(at(n).x, at(n).y), c)), [1, 2, 3].map(kind));
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        for (const q of [g, copy]) {
            for (const n of [1, 2]) q.gameMap.fixtures.delete(k(n));
            q.settleSecrets();
            out.push([[1, 2, 3].map(n => q.gameMap.fixtures.get(k(n))?.subtype ?? null), q.world.secrets.size]);
        }
        // (What's pushed onto one finds it, and goes no further: see Hauling.js)
        g.gameMap.fixtures.clear();
        hide(2, {fixture:'chest'});
        put(1, 'table');
        c.stats.str = 100;
        g.combatRoll = () => 0;
        g.gameMap.rules.haulChance = '100';
        g.playerHaul(c, g.fixtureAt(at(1).x, at(1).y), at(2).x, at(2).y);
        out.push([1, 2].map(kind));
        return out;
    });
    expect(r).toEqual([
        [false, false, true], ['table', 'table', 'chest'],
        [['chest', null, 'chest'], 0], [['chest', null, 'chest'], 0],
        ['table', 'chest']
    ]);
});

test('in a file: an entry of a layout\'s legend, and a fixture at a place, can be secret; a quest can ask if it\'s found; what makes no sense is left out, said why', async ({page}) => {
    const r = await page.evaluate(() => {
        const warnings = [], warn = console.warn;
        console.warn = (...a) => warnings.push(a.join(' '));
        const layout = hc.layoutKit.parseLayout({rows:['a b d e f'], legend:{
                a:{fixture:'wooden_door', secret:{appearsAs:'stone_wall'}}, b:{solid:'earth', secret:{appearsAs:'earth', height:4}},
                d:{wall:'earth', secret:{appearsAs:'stone_wall'}}, e:{secret:{appearsAs:'nothing_known'}}, f:{secret:{when:'scratch.nobody'}}
            }}, 'Test', true),
            rng = () => 0.5;
        hc.layoutKit.rowCells(layout).forEach(([, , e], i) => {
            if (e) hc.layoutKit.makeCell(g.gameMap.mapCells, at(2 + i).x, at(2 + i).y, e, rng, {bottom:-10, ceiling:10});
        });
        const placed = hc.parsePlacedFixtures([
            {fixture:'chest', at:{place:'hoard'}, secret:{appearsAs:'stalagmite'}},
            {fixture:'chest', at:{place:'hoard'}, secret:{height:3}}
        ], 'Test');
        console.warn = warn;
        const m = g.gameMap, hoard = at(6), ask = () => hc.quests.condition(`found('${m.id}', 'hoard')`)(g.questScope());
        m.placeOf = name => name === 'hoard' ? hoard : null;
        m._placeFixture(g, placed[0], hoard);
        const out = {
            a:look(2), b:look(3), high:g.terrainAt(at(3).x, at(3).y).top, hoard:look(6).fixture, asked:[ask()], placed:placed.length,
            destroyed:hc.quests.condition(`destroyed('${m.id}', 'hoard')`)(g.questScope())
        };
        g.findSecret(g.secretAt(hoard.x, hoard.y));
        out.asked.push(ask());
        out.now = look(6).fixture;
        out.warnings = warnings;
        return out;
    });
    expect(r.a).toEqual({wall:'stone_wall', fixture:null, known:false, open:false});
    expect([r.b.wall, r.b.open, r.high]).toEqual([null, true, 40]);
    expect([r.hoard, r.now, r.asked, r.placed, r.destroyed]).toEqual(['stalagmite', 'chest', [false, true], 1, false]);
    expect(r.warnings.filter(w => !w.includes('rows['))).toEqual([
        'Test layout: legend "d": secret: should be on open ground (not with a wall, a hole, a stream, a bridge, the start or an entrance)',
        'Test layout: legend "e": secret: appearsAs should be a solid\'s or a fixture\'s id (it\'s "nothing_known")',
        'Test layout: legend "f": secret: when scratch.nobody: nothing is called scratch.nobody',
        'Test a fixture\'s secret height should be a number (meters), with a solid',
        expect.stringContaining('Test fixture left out:')
    ]);
});

/*  With looks(perception, rules): your core's Perception is that, and the rules changed so;
    chance is the searchChance rule's, as 100 less 10 a hex past the first, half of it passing by;
    roll(n), what every roll for what's hidden comes to. */
const looking = page => page.evaluate(() => {
    g.gameMap.rules.searchChance = 'perception * (searching ? 2 : 1) - 10 * (distance - 1)';
    window.perceives = (p, n) => {
        const real = window.real ??= g.skillValue;
        (window.values ??= new Map()).set(p.id, n);
        g.skillValue = function(q, id) {return id === 'perception' ? window.values.get(q.id) ?? 0 : real.call(this, q, id);};
    };
    window.roll = n => {
        const rng = g.rngFor;
        g.rngFor = function(what, ...more) {return what === 'secret' ? () => (n - 0.5) / 100 : rng.call(this, what, ...more);};
        g.combatRoll = () => (n - 0.5) / 100;
    };
    window.ally = (dx, dy) => {
        const p = g.addPiece('core', 'player', c.x + dx, c.y + dy, c.id);
        g.piecesMoved();
        return p;
    };
});

test('passing by: one roll for all of yours, kept; whoever\'s chance comes to it finds it, near enough, whatever the sharpest eye far off makes of it; short of it by a little, something\'s off', async ({page}) => {
    await looking(page);
    const r = await page.evaluate(() => {
        const out = {}, near = ally(0, 1);
        roll(25);
        perceives(c, 50);
        perceives(near, 12);
        hide(6, {fixture:'wooden_door'}, {appearsAs:'stone_wall'});
        const s = g.secretAt(at(6).x, at(6).y), log = kind => g.combatLog.filter(e => e.kind === kind).length;
        // (The sharp one, 6 off: 0; the other can't either)
        for (let i = 0; i < 5; i++) g.playerWait();
        out.far = [look(6).wall, s.looks?.party?.roll ?? null, log('feels-off')];
        perceives(c, 70);
        g.playerWait();
        // (20 of the 25: near enough to feel it, told once)
        out.off = [look(6).wall, s.looks.party.roll, log('feels-off')];
        g.playerWait();
        out.once = log('feels-off');
        // (The dull one, next to it: 30)
        perceives(near, 30);
        g.world.board.delete(g.key(near.x, near.y));
        [near.x, near.y] = [at(5).x, at(5).y];
        g.world.board.set(g.key(near.x, near.y), near.id);
        g.playerWait();
        const e = g.combatLog.find(q => q.kind === 'secret');
        out.found = [look(6).fixture, e.a.id ?? null, near.id];
        return out;
    });
    expect(r.far).toEqual(['stone_wall', null, 0]);
    expect(r.off).toEqual(['stone_wall', 25, 1]);
    expect(r.once).toBe(1);
    expect(r.found[0]).toBe('wooden_door');
    if (r.found[1] !== null) expect(r.found[1]).toBe(r.found[2]);
});

test('the roll\'s kept while it\'s in sight; out of it for resetPassiveCheck turns, there\'s a new one; a hidden trap is found the same way, and kept off', async ({page}) => {
    await looking(page);
    const r = await page.evaluate(() => {
        const out = {};
        roll(90);
        perceives(c, 50);
        hide(2, {fixture:'wooden_door'}, {appearsAs:'stone_wall', resetPassiveCheck:20});
        const s = g.secretAt(at(2).x, at(2).y);
        for (let i = 0; i < 3; i++) g.playerWait();
        out.kept = [s.looks.party.roll, s.looks.party.at === g.turn];
        roll(30);
        for (let i = 0; i < 3; i++) g.playerWait();
        out.still = [s.looks.party.roll, look(2).wall];
        s.looks.party.at -= 20;
        g.playerWait();
        out.again = look(2).fixture;
        const {x, y} = at([0, 2]), trap = g.makeFixture(x, y, 'trap', () => 0.5);
        g.gameMap.fixtures.set(g.key(x, y), trap);
        out.hidden = [g.isHarm(x, y), g.hiddenThings().length];
        g.playerWait();
        out.trap = [g.isHarm(x, y), g.hiddenThings().length, found().at(-1).replace(/^.* finds/, 'finds')];
        return out;
    });
    expect(r.kept).toEqual([90, true]);
    expect(r.still).toEqual([90, 'stone_wall']);
    expect(r.again).toBe('wooden_door');
    expect(r.hidden).toEqual([false, 1]);
    expect(r.trap.slice(0, 2)).toEqual([true, 0]);
    expect(r.trap[2]).toMatch(/^finds a hidden .*trap/);
});

test('searching: an action, its own hex and those round it, a new roll each time, likelier than passing by; its key, and Explore stops for what\'s found', async ({page}) => {
    await looking(page);
    const r = await page.evaluate(() => {
        const out = {}, all = [[1, 0], [0, 1], [2, 0]];
        g.gameMap.rules.apPool = g.gameMap.rules.apRecovery = '5';
        roll(50);
        perceives(c, 20);
        for (const n of all) hide(n, {fixture:'chest'}, {appearsAs:'stone_wall'});
        const ap = c.ap = 500;
        out.did = [g.playerSearch(c), ap - c.ap, all.map(n => look(n).fixture), g.combatLog.at(-1).kind];
        roll(35);
        out.again = [g.playerSearch(c), all.map(n => look(n).fixture)];
        c.ap = 0;
        out.none = [g.canSearch(c), g.playerSearch(c)];
        return out;
    });
    expect(r.did).toEqual([true, 100, [null, null, null], 'feels-off']);
    expect(r.again).toEqual([true, ['chest', 'chest', null]]);
    expect(r.none).toEqual([false, false]);
    await page.evaluate(() => {
        c.ap = 500;
        g.selectedId = c.id;
        g.combatLog.length = 0;
        hc.view.draw();
    });
    await page.keyboard.press('Shift+F');
    await expect.poll(() => page.evaluate(() => g.combatLog.map(e => e.kind))).toContain('search');
});

test('enemies take it for what it looks like too, till a squad\'s own roll finds it; then it comes through, and it\'s found for all', async ({page}) => {
    await looking(page);
    const r = await page.evaluate(() => {
        // A walled ring round an enemy, a passage through it hidden as wall
        const out = {}, home = {x:c.x + 5, y:c.y}, ring = hc.hex.dirs.map(([dx, dy]) => [home.x + dx, home.y + dy]);
        for (const [x, y] of ring) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'town_wall'));
        const way = [home.x - 1, home.y];
        g.gameMap.terrain.delete(g.key(...way));
        g.hideCell(...way, {appearsAs:'town_wall'});
        const e = g.addPiece('core', 'enemy', home.x, home.y, null, 'goblin');
        g.meanDamageThrough = () => 0;
        roll(40);
        perceives(e, 30);
        const turns = n => {for (let i = 0; i < n; i++) g.playerWait();}, s = g.secretAt(...way);
        turns(3);
        out.unknown = [e.x === home.x, g.secretAt(...way) === s, s.looks[e.id].roll, !!s.looks[e.id].knows, s.looks.party?.roll ?? null];
        perceives(e, 45);
        turns(1);
        out.found = [!g.secretAt(...way) || !!s.looks[e.id].knows];
        turns(3);
        out.through = [!g.secretAt(...way), e.x !== home.x || e.y !== home.y];
        return out;
    });
    expect(r.unknown).toEqual([true, true, 40, false, null]);
    expect(r.found).toEqual([true]);
    expect(r.through).toEqual([true, true]);
});
