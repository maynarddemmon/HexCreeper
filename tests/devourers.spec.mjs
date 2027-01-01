/* global g, c, foe, on, lie */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';
import fs from 'node:fs';

/*  What eats metal (Maynard, 12-27; the Skagolir, that eat the rest: skagolir.spec.mjs): the Skarumam, its larva the Ixskaru, and the black
    stalagmite they come from (see js/hc/model/Devourers.js), with the game's own data. */

/*  Your core alone on open ground, unhurtable, with nothing. On window: g, c (your core),
    foe(id, x, y), an enemy of that kind (unaware, roaming) x and y from it; on(...kinds), which has
    it wear or wield those; lie(x, y, ...kinds), which puts things on the ground there. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore(), {rules} = g.gameMap;
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        c.backgrounds = [];
        c.traits = [];
        c.inventory.items = [];
        g.fixMaxHp(c, 100000);
        Object.assign(rules, {critChance:'0', fumbleChance:'0'});
        window.foe = (id, x, y) => {
            const e = g.addPiece('core', 'enemy', c.x + x, c.y + y, null, id);
            e.ap = 100;
            g.setUnaware([e], 'roam');
            return e;
        };
        window.on = (...kinds) => {
            c.inventory.items = kinds.map(k => g.makeItem(k));
            g.equipAll(c);
            return c.inventory.items;
        };
        window.lie = (x, y, ...kinds) => {
            const at = g.groundAt(c.x + x, c.y + y, true);
            for (const k of kinds) g.addItem(at, typeof k === 'string' ? g.makeItem(k) : g.makeItem(...k), true);
            return at;
        };
    });
});

test('the data: the grown one\'s medium, with a d6 bite that takes 10 to 25, and leaves ore; the larva\'s small, with a d4 and 5 to 15, and grows; armor stops blows, resistance the rest', async ({page}) => {
    // (How much, and their HP, are Maynard's to tune)
    expect(await page.evaluate(() => ['skarumam', 'ixskaru'].map((id, i) => {
        const e = foe(id, 3 + i, 0), {armor:{KINETIC:armor}, resistance:{MATERIAL:resists}} = hc.enemies.get(id), eats = g.eatsOf(e);
        return [
            g.templateOf(e).size, ['slashing', 'blast', 'fire'].map(t => g.armorFor(e, t) === (t === 'fire' ? 0 : armor)),
            ['fire', 'shock', 'slashing'].map(t => g.resistanceFor(e, t) === (t === 'slashing' ? 0 : resists)), armor > 0 && resists > 0,
            e.damage, g.traitsWith(e, 'corrodes').map(t => t.corrodes), eats.leaves?.item ?? null, eats.grows?.into ?? null
        ];
    }))).toEqual([
        ['medium', [true, true, true], [true, true, true], true, {piercing:[1, 6]}, [[10, 25]], 'feyruda', null],
        ['small', [true, true, true], [true, true, true], true, {piercing:[1, 4]}, [[5, 15]], null, 'skarumam']
    ]);
});

test('its bite takes durability off something metal the target has on; with none, something metal it carries, or its gold; nothing off wood and leather', async ({page}) => {
    const r = await page.evaluate(() => {
        const e = foe('skarumam', 1, 0), out = {}, bites = n => {
            for (let i = 0; i < n; i++) g.corrode(e, c);
        };
        const [helm, club] = on('iron_helm', 'club', 'backpack'), dagger = g.makeItem('dagger');
        g.addItem(c.inventory.items.find(i => i.kind === 'backpack'), dagger, true);
        bites(1);
        out.helm = 100 - g.durabilityOf(helm);
        out.rest = [g.durabilityOf(club), g.durabilityOf(dagger)];
        g.setDurability(helm, 0);
        // (Broken, there's nothing more to it: what's carried, then)
        bites(1);
        out.dagger = 100 - g.durabilityOf(dagger);
        on('club', 'belt_pouch');
        const pouch = c.inventory.items.find(i => i.kind === 'belt_pouch');
        g.addItem(pouch, g.makeItem('gold_coin', 60), true);
        bites(1);
        out.gold = 60 - g.countOf(c, 'gold_coin');
        bites(9);
        out.goldLeft = g.countOf(c, 'gold_coin');
        g.addItem(pouch, g.makeItem('dart', 3), true);
        bites(1);
        out.darts = g.countOf(c, 'dart');
        on('club', 'leather_armor');
        out.none = [g.corrode(e, c), ...c.inventory.items.map(i => g.durabilityOf(i))];
        out.log = [...new Set(g.combatLog.map(l => l.kind))].filter(k => /corroded|ate/.test(k)).sort();
        return out;
    });
    for (const k of ['helm', 'dagger', 'gold']) {
        expect(r[k]).toBeGreaterThanOrEqual(10);
        expect(r[k]).toBeLessThanOrEqual(25);
    }
    expect([r.rest, r.goldLeft, r.darts, r.none, r.log]).toEqual([[100, 100], 0, 2, [null, 100, 100], ['ate-carried', 'corroded']]);
});

test('it bites as it hits, even what armor stops all of', async ({page}) => {
    expect(await page.evaluate(() => {
        Object.assign(g.gameMap.rules, {hitMin:100, hitMax:100});
        const [plate] = on('plate_armor'), e = foe('ixskaru', 1, 0), hp = g.hpOf(c);
        c.armor = 50;
        g.strike(e, c, null);
        const bitten = g.durabilityOf(plate) < 96;
        Object.assign(g.gameMap.rules, {hitMin:0, hitMax:0});
        const was = g.durabilityOf(plate);
        g.strike(e, c, null);
        return [g.hpOf(c) === hp, bitten, g.durabilityOf(plate) === was];
    })).toEqual([true, true, true]);
});

test('it goes for those with metal on within 10 hexes, walls or not; one with none, or only carrying some, within 3; attacked, for all of them however far', async ({page}) => {
    expect(await page.evaluate(() => {
        const e = foe('skarumam', 10, 0), out = [], prey = () => g.preyOf(e).map(p => p === c ? 'core' : 'other');
        c.skills.stealth = {trained:true, level:100, xp:0};
        g.gameMap.terrain.set(g.key(c.x + 5, c.y), g.makeWall(c.x + 5, c.y, 'granite'));
        on('iron_helm');
        out.push(prey(), g.noticeChance(e, c));
        e.x++;
        out.push(prey());
        e.x = c.x + 4;
        on('club', 'backpack');
        g.addItem(c.inventory.items[1], g.makeItem('dagger'), true);
        out.push(prey(), g.noticeChance(e, c));
        e.x--;
        out.push(prey());
        // (The nearer without, the further with: the one with)
        const q = g.addPiece('core', 'player', c.x - 5, c.y);
        q.inventory.items = [g.makeItem('iron_helm')];
        g.equipAll(q);
        out.push(prey());
        g.removePiece(q);
        e.x = c.x + 30;
        out.push(prey());
        g.damage(e, 1, c);
        out.push(prey(), g.isUnaware(e));
        return out;
    })).toEqual([['core'], 100, [], [], 0, ['core'], ['other'], [], ['core'], false]);
});

test('it goes to metal lying about, and eats it, a thing an action, out of a corpse or a sack too, not out of a chest; what\'s not metal it leaves', async ({page}) => {
    expect(await page.evaluate(() => {
        const e = foe('skarumam', 20, 0), sack = g.makeItem('small_sack'), dead = g.makeItem('corpse'), out = [];
        for (const k of ['dagger', 'bandage']) g.addItem(sack, g.makeItem(k), true);
        dead.remainsOf = {species:'goblin'};
        dead.inventory.items = [g.makeItem('iron_helm'), g.makeItem('leather_boots')];
        const at = lie(25, 0, 'club', ['gold_coin', 30]);
        g.addItem(at, sack, true);
        g.addItem(at, dead, true);
        let turns = 0;
        while (g.eatenIn({of:['metal']}, g.groundAt(c.x + 25, c.y)).length && turns < 30) {
            e.ap = 100;
            g.enemyPhase();
            turns++;
        }
        const left = g.groundAt(c.x + 25, c.y);
        // (4 steps to beside it, and 3 things)
        out.push(turns, left.inventory.items.map(i => i.kind).sort(), sack.inventory.items.map(i => i.kind), dead.inventory.items.map(i => i.kind));
        out.push(Math.round(e.eaten) === Math.round(['dagger', 'iron_helm'].reduce((n, k) => n + hc.items.get(k).weight, 30 * hc.items.get('gold_coin').weight)));
        return out;
    })).toEqual([7, ['club', 'corpse', 'small_sack'], ['bandage'], ['leather_boots'], true]);
});

test('what\'s thrown down draws it off you; not once you\'ve attacked it, but for what it can reach', async ({page}) => {
    expect(await page.evaluate(() => {
        on('iron_helm');
        const e = foe('skarumam', 1, 0), out = [], turn = () => {
            e.ap = 100;
            const from = [e.x, e.y], hits = g.combatLog.length;
            g.enemyPhase();
            return [e.x !== from[0] || e.y !== from[1], g.combatLog.slice(hits).some(l => ['hit', 'soak', 'miss'].includes(l.kind))];
        };
        const at = lie(5, 0, 'dagger');
        out.push(turn());
        e.x = c.x + 1;
        e.y = c.y;
        g.gameMap.board.clear?.();
        for (const p of g.pieces.values()) g.gameMap.board.set(g.key(p.x, p.y), p.id);
        g.damage(e, 1, c);
        out.push(turn());
        at.inventory.items = [];
        lie(2, 0, 'dagger');
        out.push(turn(), g.groundAt(c.x + 2, c.y)?.inventory.items.length ?? 0, turn());
        return out;
    })).toEqual([[true, false], [false, true], [false, false], 0, [false, true]]);
});

test('what was in a metal thing is left: a lantern\'s oil spilled, its flask\'s drink too', async ({page}) => {
    expect(await page.evaluate(() => {
        const e = foe('ixskaru', 5, 0), it = g.makeItem('canteen');
        g.addItem(it, g.makeItem('water', 400), true);
        g.addItem(g.groundAt(c.x + 5, c.y, true), it, true);
        const ate = g.eatLoose(e);
        return [ate, g.eatenIn({of:['metal']}, g.groundAt(c.x + 5, c.y)).length, Math.round(g.mixAt(c.x + 5, c.y).water)];
    })).toEqual([true, 0, 400]);
});

test('a larva grows into a grown one on 2.5 kg of metal, as many levels over its kind, whole, the same piece; not before', async ({page}) => {
    expect(await page.evaluate(() => {
        const e = foe('ixskaru', 5, 0), plain = foe('skarumam', 9, 0), {id} = e;
        g.raiseLevel(e, 4);
        e.from = {x:1, y:2};
        g.damage(e, 3, null);
        g.fed(e, 2499);
        const out = [e.enemyId];
        g.fed(e, 1);
        out.push(e.enemyId, e.id === id, e.level - plain.level, g.hpOf(e) === g.maxHpOf(e), g.maxHpOf(e) > g.maxHpOf(plain), e.eaten, e.from, g.templateOf(e).size);
        // (What it bites off you counts too)
        const f = foe('ixskaru', 1, 0);
        on('plate_armor');
        g.corrode(f, c);
        out.push(f.eaten > 100);
        return out;
    })).toEqual(['ixskaru', 'skarumam', true, 4, true, true, 0, {x:1, y:2}, 'medium', true]);
});

test('a grown one leaves a Feyruda for every 3 kg it eats, that none of them eats; killed with one half done, it\'s in its corpse; not a larva\'s (Maynard, 12-28)', async ({page}) => {
    expect(await page.evaluate(() => {
        const out = {}, e = foe('skarumam', 3, 0), at = (x, y) => g.groundAt(x, y)?.inventory.items ?? [],
            ore = list => list.filter(i => i.kind === 'feyruda').reduce((n, i) => n + i.count, 0);
        g.fed(e, 2999);
        out.before = ore(at(e.x, e.y));
        g.fed(e, 1);
        out.after = [ore(at(e.x, e.y)), e.eaten];
        g.fed(e, 7000);
        out.more = [ore(at(e.x, e.y)), e.eaten];
        out.said = g.combatLog.filter(l => l.kind === 'left-ore').length;
        out.eats = g.eatLoose(e);
        const kill = (id, x, grams) => {
            const q = foe(id, x, 0), [qx, qy] = [q.x, q.y];
            q.eaten = grams;
            g.damage(q, 1000, c);
            return ore(at(qx, qy).flatMap(i => i.inventory?.items ?? []));
        };
        out.killed = [kill('skarumam', 5, 1499), kill('skarumam', 7, 1500), kill('ixskaru', 9, 2000)];
        return out;
    })).toEqual({before:0, after:[1, 0], more:[3, 1000], said:2, eats:false, killed:[0, 1, 0]});
});

test('goblins and it leave each other be', async ({page}) => {
    expect(await page.evaluate(() => {
        const e = foe('skarumam', 20, 0), q = foe('goblin', 21, 0), hp = [g.hpOf(e), g.hpOf(q)];
        for (let i = 0; i < 10; i++) {
            e.ap = q.ap = 100;
            g.enemyPhase();
        }
        return [g.isFoe(e, q), hp.join() === [g.hpOf(e), g.hpOf(q)].join()];
    })).toEqual([false, true]);
});

test('the black stalagmite has 3 to 5 in it, a grown one and a larva in turn, one out at a time, wherever you are, roaming; the next 10 to 20 turns after it dies; with the last, it\'s spent, and stays (Maynard, 12-28)', async ({page}) => {
    const r = await page.evaluate(() => {
        const f = g.makeFixture(c.x + 40, c.y, 'black_stalagmite', hc.makeRng(1)), out = {counts:[], made:0};
        f.revealedAt = g.turn;
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        g.world.changed();
        const here = () => [...g.pieces.values()].filter(p => p.from);
        for (let i = 0; i < 4; i++) {
            g.tickSpawners();
            out.counts.push(here().length);
        }
        out.holds = f.holds;
        out.how = here().map(p => [p.unaware, !!p.leash, p.from.x === f.x]);
        out.stops = g.generatorsInSight().length;
        const seen = new Map(here().map(p => [p.id, p.enemyId]));
        out.waits = [];
        while (seen.size < f.holds && here().length) {
            g.removePiece(here()[0]);
            let n = 0;
            while (!here().length && n < 50) {
                g.tickSpawners();
                n++;
            }
            out.waits.push(n);
            for (const p of here()) seen.set(p.id, p.enemyId);
            for (let i = 0; i < 30; i++) g.tickSpawners();
            out.counts.push(here().length);
        }
        out.made = seen.size;
        out.kinds = [...seen.values()].every((k, i) => k === (i % 2 ? 'ixskaru' : 'skarumam'));
        for (const p of here()) g.removePiece(p);
        for (let i = 0; i < 30; i++) g.tickSpawners();
        out.spent = [g.gameMap.fixtures.get(g.key(f.x, f.y)) === f, g.isSpent(f), here().length, g.fixtureDescription(f).length];
        out.said = g.combatLog.filter(l => l.kind === 'generator-spent').length;
        return out;
    });
    expect(r.counts.slice(0, 4)).toEqual([1, 1, 1, 1]);
    expect(r.counts.slice(4).every(n => n === 1)).toBe(true);
    expect(r.waits.length).toBe(r.holds - 1);
    for (const n of r.waits) expect(n >= 10 && n <= 20).toBe(true);
    expect(r.holds).toBeGreaterThanOrEqual(3);
    expect(r.holds).toBeLessThanOrEqual(5);
    expect([r.made, r.kinds, r.spent, r.said, r.how, r.stops]).toEqual([r.holds, true, [true, true, 0, 1], 1, [['roam', false, true]], 0]);
});

test('broken, no more come out of it; those out go on', async ({page}) => {
    expect(await page.evaluate(() => {
        const f = g.makeFixture(c.x + 1, c.y, 'black_stalagmite', hc.makeRng(1));
        f.revealedAt = g.turn;
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        for (let i = 0; i < 3; i++) g.tickSpawners();
        const here = () => [...g.pieces.values()].filter(p => p.from);
        f.hp = 1;
        on('sledgehammer');
        g.damageFixture(f, c);
        const out = [here().length, g.gameMap.fixtures.has(g.key(f.x, f.y))];
        for (let i = 0; i < 30; i++) g.tickSpawners();
        out.push(here().length);
        g.removePiece(here()[0]);
        for (let i = 0; i < 30; i++) g.tickSpawners();
        out.push(here().length);
        return out;
    })).toEqual([1, false, 1, 0]);
});

test('each cavern level has one or two, as its file says, out in the open, well off from the way in and each other, the same each time for a seed', async ({page}) => {
    const maps = fs.readdirSync('data/gamemap').filter(n => /_[123]\.json5$/.test(n)).map(n => n.replace('.json5', ''));
    expect(maps.length).toBe(24);
    const nestsOf = id => [readData(`gamemap/${id}.json5`, {real:true}).nests].flat()[0];
    // (How many is Maynard's to tune)
    for (const id of maps) expect([id, nestsOf(id)]).toEqual([id, {
        kind:id === 'caverns_1' ? 'small_black_stalagmite' : id === 'caverns_2' ? 'young_black_stalagmite' : 'black_stalagmite', count:expect.any(Number)
    }]);
    for (const id of ['caverns_1', 'obsidian_passages_1', 'eolian_caves_1']) {
        const nests = await page.evaluate(id => new Promise(ok => hc.maps.loadMap(id, def => {
            const out = [];
            for (let i = 0; i < 2; i++) {
                Object.assign(g, {mapDef:def, mapDefs:def.linked ?? {}, seed:5, character:null});
                g.reset();
                const at = [...g.gameMap.own(g.gameMap.fixtures)].filter(f => /black_stalagmite$/.test(f.subtype));
                out.push(at.length, at.map(f => [f.x, f.y]), at.length < 2 || hc.hexDist(at[0], at[1]) >= 20,
                    at.every(f => hc.hexDist(f, {x:0, y:0}) >= 10 && g.neighbors(f.x, f.y).every(([x, y]) => g.isOpen(x, y))));
            }
            ok(out);
        })), id);
        expect([id, nests[0], nests[2], nests[3]]).toEqual([id, nestsOf(id).count, true, true]);
        expect(nests.slice(4)).toEqual(nests.slice(0, 4));
    }
});

test('bits of rock and metal lie about each cavern level, by its file\'s litter, on open ground with nothing on it, the same each time for a seed (Maynard, 12-28)', async ({page}) => {
    const maps = fs.readdirSync('data/gamemap').filter(n => /_[123]\.json5$/.test(n)).map(n => n.replace('.json5', '')),
        kinds = Object.keys(readData('environs.json5', {real:true}).litter),
        litterOf = id => {const v = readData(`gamemap/${id}.json5`, {real:true}).litter; return Array.isArray(v) ? v : Object.keys(v ?? {});};
    for (const id of maps) expect([id, litterOf(id).includes('metal'), litterOf(id).length, litterOf(id).every(k => kinds.includes(k))]).toEqual([id, true, 2, true]);
    for (const id of ['caverns_1', 'ice_caverns_1', 'obsidian_passages_1']) {
        const r = await page.evaluate(id => new Promise(ok => hc.maps.loadMap(id, def => {
            const out = [];
            for (let i = 0; i < 3; i++) {
                Object.assign(g, {mapDef:i < 2 ? def : {...def, litter:[]}, mapDefs:def.linked ?? {}, seed:5, character:null});
                g.reset();
                const m = g.gameMap, at = [...m.own(m.ground)].filter(h => h.inventory.items.some(it => it.kind !== 'gold_coin'));
                out.push({
                    piles:at.map(h => [h.x, h.y, ...h.inventory.items.map(it => it.kind + it.count)].join(' ')),
                    kinds:[...new Set(at.flatMap(h => h.inventory.items.map(it => it.kind)))],
                    clear:at.every(h => g.isOpen(h.x, h.y) && !g.world.fixtures.has(g.key(h.x, h.y)) && !g.liquidOn(h.x, h.y)),
                    rest:[...m.own(m.fixtures)].map(f => [f.x, f.y, f.subtype]), pieces:[...g.pieces.values()].map(p => [p.x, p.y, p.enemyId])
                });
            }
            ok(out);
        })), id);
        expect(r[0].piles.length - r[2].piles.length, id).toBeGreaterThan(20);
        expect(r[0].kinds).toEqual(expect.arrayContaining(['metal_shavings', 'metal_splinters', 'metal_scraps', {ca:'rock', ic:'ice_shards', ob:'obsidian_shards'}[id.slice(0, 2)]]));
        expect(r[0].clear).toBe(true);
        expect(r[1]).toEqual(r[0]);
        // (The rest of the map's as it is without)
        expect(r[2].rest).toEqual(r[0].rest);
    }
});

test('a map\'s litter: a list of kinds, or each with its own per; one that\'s wrong is refused', async ({page}) => {
    expect(await page.evaluate(() => {
        const warn = console.warn, said = [];
        console.warn = (...a) => said.push(a.join(' '));
        const out = [hc.litter.parse(undefined, 'm'), hc.litter.parse(['metal'], 'm').map(l => l.id), hc.litter.parse({metal:9, rocks:20}, 'm').map(l => [l.id, l.per]),
            hc.litter.parse(['gems'], 'm'), hc.litter.parse({metal:0}, 'm'), hc.litter.parse('metal', 'm')];
        console.warn = warn;
        return [...out, said.length];
    })).toEqual([[], ['metal'], [['metal', 9], ['rocks', 20]], [], [], [], 3]);
});

test('with one of yours to go for, it doesn\'t stop for a few scraps, only for a good heap; with none, it eats any (Maynard, 12-28)', async ({page}) => {
    expect(await page.evaluate(() => {
        const e = foe('skarumam', 5, 0), out = [], lay = (kind, n) => {
            for (const h of [...g.world.ground.values()]) g.world.ground.delete(g.key(h.x, h.y));
            g.addItem(g.groundAt(e.x + 1, e.y, true), g.makeItem(kind, n), true);
        }, ai = g.gameMap.enemyAI;
        g.preyOf = () => [c];
        const grazes = () => {e.ap = 5 * g.actionCost(e); e.eaten = 0; return [ai.graze(e), e.eaten > 0];};
        lay('metal_scraps', 1);
        out.push(g.eatenNear(e, 10, g.stopsFor(e)).length, grazes());
        lay('metal_scraps', 4);
        out.push(g.eatenNear(e, 10, g.stopsFor(e)).length, grazes());
        g.preyOf = () => [];
        lay('metal_shavings', 1);
        out.push(g.eatenNear(e, 10, g.stopsFor(e)).length, grazes());
        delete g.preyOf;
        return out;
    })).toEqual([0, [false, false], 1, [true, true], 1, [true, true]]);
});

test('the first cavern\'s stalagmites have only larvae in them, 3 to 5 each; the second\'s, two before a grown one, the only one (Maynard, 12-28)', async ({page}) => {
    for (const kind of ['small_black_stalagmite', 'young_black_stalagmite']) {
        const r = await page.evaluate(kind => {
            const f = g.makeFixture(c.x + 40, c.y, kind, hc.makeRng(1)), kinds = [], first = [];
            g.gameMap.fixtures.set(g.key(f.x, f.y), f);
            g.world.changed();
            const here = () => [...g.pieces.values()].filter(q => q.from);
            for (let i = 0; i < 5; i++) g.tickSpawners();
            first.push(...here().map(p => p.enemyId));
            for (let i = 0; i < 20 && here().length; i++) {
                const p = here().sort((a, b) => a.id - b.id)[0];
                kinds.push(p.enemyId);
                g.removePiece(p);
                for (let n = 0; n < 20; n++) g.tickSpawners();
            }
            return {first, kinds, holds:f.holds, spent:g.isSpent(f)};
        }, kind);
        expect(r.first).toEqual(['ixskaru']);
        expect([3, 4, 5]).toContain(r.holds);
        expect(r.kinds.length).toBe(r.holds);
        expect(r.kinds.filter(k => k === 'skarumam').length).toBe(kind === 'young_black_stalagmite' ? 1 : 0);
        expect(r.spent).toBe(true);
    }
});

test('the first out of each are already well off from it, and you; the next comes out of it; they go far afield, wherever you are', async ({page}) => {
    test.setTimeout(60000);
    const r = await page.evaluate(() => new Promise(ok => hc.maps.loadMap('caverns_3', def => {
        Object.assign(g, {mapDef:def, mapDefs:def.linked ?? {}, seed:5, character:null});
        g.reset();
        const me = g.getPlayerCore(), mine = () => [...g.pieces.values()].filter(p => p.from && p.mapId === me.mapId && /skaru/.test(p.enemyId)), out = {};
        g.preyOf = () => [];
        // (Nor any fire: where the level's lava runs into its oil stream, the smoke can kill one,
        // and another comes out)
        g.gasStep = () => {};
        for (const p of [...g.pieces.values()]) if (p.owner === 'enemy') g.removePiece(p);
        for (let i = 0; i < 3; i++) g.tickSpawners();
        out.kinds = mine().map(p => p.enemyId).sort();
        out.off = mine().every(p => g.cellDist(p, me) >= 20 && hc.hexDist(p, p.from) > 1);
        const [first] = mine(), {from} = first;
        g.removePiece(first);
        for (let i = 0; i < 20; i++) g.tickSpawners();
        out.next = mine().filter(p => p.from.x === from.x && p.from.y === from.y).some(p => hc.hexDist(p, from) === 1);
        const was = new Map(mine().map(p => [p.id, {x:p.x, y:p.y}])), far = new Map();
        for (let i = 0; i < 80; i++) {
            g.endPlayerTurn();
            for (const p of mine()) far.set(p.id, Math.max(far.get(p.id) ?? 0, hc.hexDist(p, was.get(p.id) ?? p)));
        }
        out.far = [...far.values()];
        ok(out);
    })));
    expect(r).toMatchObject({kinds:['skarumam', 'skarumam'], off:true, next:true});
    expect(r.far.length).toBe(2);
    for (const n of r.far) expect(n).toBeGreaterThan(10);
});

test('they\'re saved: what one\'s eaten, whether it\'s been attacked, where it\'s from, and how many the stalagmite had in it', async ({page}) => {
    expect(await page.evaluate(() => {
        const f = g.makeFixture(c.x + 9, c.y, 'black_stalagmite', hc.makeRng(1));
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        g.tickSpawners();
        const e = [...g.pieces.values()].find(p => p.from), was = [f.holds, f.spawned, e.from];
        g.fed(e, 700);
        g.damage(e, 1, c);
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const q = g.pieces.get(e.id), k = g.fixtureAt?.(f.x, f.y) ?? g.gameMap.fixtures.get(g.key(f.x, f.y)), h = g.gameMap.fixtures.get(g.key(f.x, f.y));
        return [JSON.stringify([h.holds, h.spawned, q.from]) === JSON.stringify(was), q.eaten, q.provoked, !!(k ?? h)];
    })).toEqual([true, 700, true, true]);
});

// (Maynard, 12-27: acid for blood, immune to it, and a spit that bursts, every 4 to 6 turns)
test('their blood is acid, which does nothing to them, and spills where they\'re wounded; it burns who stands in it', async ({page}) => {
    expect(await page.evaluate(() => ['skarumam', 'ixskaru'].map((id, i) => {
        const e = foe(id, 3 + 2 * i, 0), own = g.liquidName(g.bloodOf(e)), hp = g.hpOf(e), full = g.bloodOf(e).count,
            kin = () => Object.keys(g.mixAt(e.x, e.y) ?? {}).sort();
        g.damage(e, hp / 2, c);
        const spilled = [kin(), g.bloodOf(e).count < full], left = g.hpOf(e);
        g.splashOn(e, {water:500, acid_powder:500}, 1);
        g.feelHeat(e);
        const same = g.hpOf(e) === left;
        // (You, on a millimeter of it)
        g.combatRoll = () => 0.99;
        g.addToMix(c.x, c.y, {water:500, acid_powder:500});
        return [own, full, ...spilled, g.immunityFor(e, 'acid'), same, g.feelHeat(c) > 0];
    }))).toEqual([
        ['acid', 4000, ['acid_powder', 'water'], true, 100, true, true],
        ['acid', 1500, ['acid_powder', 'water'], true, 100, true, true]
    ]);
});

test('its spit bursts on what it\'s at and all round it, leaving acid there; not again for 4 to 6 turns; missing, it lands astray; it takes nothing off gear', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {}, ally = g.addPiece('core', 'player', c.x, c.y + 1), far = g.addPiece('core', 'player', c.x, c.y + 4),
            [helm] = on('iron_helm'), waits = new Set();
        for (const p of [ally, far]) {
            p.backgrounds = [];
            p.traits = [];
            p.inventory.items = [];
            g.fixMaxHp(p, 1000);
        }
        for (const [id, trait] of [['skarumam', 'acid_spitter'], ['ixskaru', 'acid_spitter_small']]) {
            const e = foe(id, 3, 0), kin = foe('goblin', -1, 0), own = foe('ixskaru', 1, 0), was = helm.durability;
            for (const q of [kin, own]) g.fixMaxHp(q, 1000);
            g.rollRange = (lo, hi) => hi;
            g.combatRoll = () => 0.5;
            g.hitChance = () => 100;
            const hp = [c, ally, far, kin, own].map(p => g.hpOf(p));
            e.ap = 100;
            out[id] = {did:g.enemyAttack(e, c.x, c.y, null, trait)};
            out[id].lost = [c, ally, far, kin, own].map((p, i) => Math.round(100 * (hp[i] - g.hpOf(p))) / 100);
            out[id].ap = e.ap;
            out[id].ml = [[0, 0], [0, 1], [0, 2]].map(([x, y]) => Math.round(Object.values(g.mixAt(c.x + x, c.y + y) ?? {}).reduce((a, b) => a + b, 0)));
            out[id].gear = helm.durability === was;
            e.ap = 100;
            out[id].again = g.enemyAttack(e, c.x, c.y, null, trait);
            delete g.rollRange;
            delete g.combatRoll;
            for (let i = 0; i < 60; i++) {
                e.cooldowns = {};
                e.ap = 100;
                g.enemyAttack(e, c.x, c.y, null, trait);
                waits.add(e.cooldowns[trait] - g.turn);
            }
            // (A miss: it lands astray, so not on you, mostly)
            g.hitChance = () => 1;
            g.combatRoll = () => 0.6;
            const at = [];
            g.splashLiquid = (x, y) => {
                at.push([x, y]);
                return [];
            };
            e.cooldowns = {};
            e.ap = 100;
            g.enemyAttack(e, c.x, c.y, null, trait);
            out[id].astray = at.length === 1 && (at[0][0] !== c.x || at[0][1] !== c.y);
            delete g.splashLiquid;
            delete g.hitChance;
            delete g.combatRoll;
            for (const q of [e, kin, own]) g.removePiece(q);
            for (let x = -4; x <= 4; x++) for (let y = -4; y <= 4; y++) g.takeFluids?.(c.x + x, c.y + y);
        }
        return {...out, waits:[...waits].sort()};
    });
    expect(r.waits).toEqual([4, 5, 6]);
    for (const id of ['skarumam', 'ixskaru']) {
        expect(r[id]).toMatchObject({did:true, ap:0, gear:true, again:false, astray:true});
        expect(r[id].lost[2]).toBe(0);
        expect(r[id].lost[4]).toBe(0);
        expect(r[id].lost[1]).toBeGreaterThan(0);
        expect(r[id].lost[0]).toBeGreaterThan(r[id].lost[1]);
    }
});

test('the AI spits as it comes, at the most of you it can; when it can\'t yet, it comes on', async ({page}) => {
    expect(await page.evaluate(() => {
        on('iron_helm');
        const out = [];
        for (const id of ['skarumam', 'ixskaru']) {
            const e = foe(id, 3, 0), trait = g.innateAttacks(e)[0].id;
            g.wake?.(e);
            for (let i = 0; i < 2; i++) {
                const from = [e.x, e.y];
                e.ap = 100;
                g.gameMap.enemyAI.takeTurn();
                out.push([(e.cooldowns?.[trait] ?? 0) > g.turn, e.x !== from[0] || e.y !== from[1]]);
            }
            g.removePiece(e);
        }
        return out;
    })).toEqual([[true, false], [true, true], [true, false], [true, true]]);
});

test('it spits at one next to it too (Maynard, 12-28); a howler doesn\'t howl at one', async ({page}) => {
    expect(await page.evaluate(() => {
        const out = [];
        g.wake?.(c);
        for (const id of ['skarumam', 'ixskaru', 'sonic_orc']) {
            const e = foe(id, 1, 0), a = g.innateAttacks(e)[0];
            e.provoked = true;
            g.setUnaware([e], null);
            e.ap = 100;
            out.push(g.enemyAttack(e, c.x, c.y, null, a.id));
            e.cooldowns = {};
            e.ap = 100;
            g.gameMap.enemyAI.takeTurn();
            out.push((e.cooldowns?.[a.id] ?? 0) > g.turn);
            g.removePiece(e);
        }
        return out;
    })).toEqual([true, true, true, true, false, false]);
});

test('an attack that splashes is any creature\'s, by its trait; one that\'s wrong is refused', async ({page}) => {
    expect(await page.evaluate(() => {
        const ok = splash => {
            const said = [], t = hc.parseTrait({id:'x', name:'x', attack:{name:'spits', increment:2, splash}}, 'x', {all:(e, list) => {
                said.push(...list.filter(([, fine]) => !(typeof fine === 'function' ? true : fine)).map(l => l[0]));
                return !said.length;
            }});
            return said.length ? said : t.attack.splash;
        }, gob = foe('goblin', 3, 0);
        gob.traits = [...gob.traits ?? [], 'acid_spitter'];
        return [
            ok({liquid:'water', ml:100}), ok({liquid:'water'}), ok({liquid:'water', ml:100, shares:[50]}), ok({ml:10}),
            g.innateAttacks(gob).map(a => a.id), g.enemyKits(gob).filter(k => k.innate).map(k => k.src)
        ];
    })).toEqual([
        {liquid:'water', ml:100, shares:[40, 60], hits:[100, 50], damage:null}, ['attack'], ['attack'], ['attack'], ['acid_spitter'], ['innate:acid_spitter']
    ]);
});
