/* global g, c, foe, on, lie, clear */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';
import fs from 'node:fs';

/*  What eats what was alive (Maynard, 12-28): the Skagolir, its larva the Ixskagol, the egg it
    lays and the slime puddle they come from (see js/hc/model/Devourers.js), with the game's own
    data. (What they share with the Skarumam: devourers.spec.mjs.) */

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
        window.clear = () => {for (const h of [...g.world.ground.values()]) g.world.ground.delete(g.key(h.x, h.y));};
    });
});

test('it eats corpses, food, cloth, leather and wood; not metal, bone, stone, what\'s liquid, a lit torch, or its own eggs; the Skarumam only metal', async ({page}) => {
    expect(await page.evaluate(() => {
        const kinds = ['corpse', 'raw_meat', 'cave_mushroom', 'breeches', 'leather_belt', 'wood_scraps', 'torch', 'dagger', 'bones', 'rock', 'slime', 'lit_torch', 'skagolir_egg']
                .filter(k => hc.items.get(k)),
            eaten = id => kinds.filter(k => g.isEaten(g.eatsOf(foe(id, 5, 0)), g.makeItem(k)));
        const out = [eaten('skagolir')];
        g.removePiece(g.piecesOf('enemy')[0]);
        out.push(eaten('ixskagol'));
        g.removePiece(g.piecesOf('enemy')[0]);
        out.push(eaten('skarumam'));
        return out;
    })).toEqual([...Array(2).fill(['corpse', 'raw_meat', 'cave_mushroom', 'breeches', 'leather_belt', 'wood_scraps', 'torch']), ['dagger']]);
});

test('a corpse takes it a mouthful an action; its bones are left, and what was in it that it doesn\'t eat; bitten into, it goes on from there', async ({page}) => {
    const r = await page.evaluate(() => {
        clear();
        const e = foe('skagolir', 5, 0), corpse = g.makeItem('small_corpse'), kinds = () => g.groundAt(e.x, e.y)?.inventory.items.map(i => i.kind).sort() ?? [];
        corpse.remainsOf = {species:'goblin'};
        for (const k of ['dagger', 'raw_meat']) g.addItem(corpse, g.makeItem(k), true);
        g.addItem(g.groundAt(e.x, e.y, true), corpse, true);
        const eats = g.eatsOf(e), all = g.eatenGrams(eats, corpse), out = {all, most:eats.mouthful, first:g.eatLoose(e), left:g.eatenGrams(eats, corpse), kinds:[kinds()], ate:e.eaten, bites:1};
        const saved = structuredClone(corpse.bitten);
        while (g.groundAt(e.x, e.y).inventory.items.includes(corpse) && out.bites < 100) {g.eatLoose(e); out.bites++;}
        return {...out, saved, kinds:[...out.kinds, kinds()], done:e.eaten, bones:g.groundAt(e.x, e.y).inventory.items.find(i => i.kind === 'bones').name, rest:[g.eatLoose(e), kinds(), g.eatLoose(e)]};
    });
    expect(r.all).toBe(19000);
    expect([r.first, r.left, r.ate, r.saved]).toEqual([true, r.all - r.most, r.most, r.most]);
    expect(r.kinds).toEqual([['small_corpse'], ['bones', 'dagger', 'raw_meat']]);
    expect(r.bites).toBe(Math.ceil(r.all / r.most));
    expect(r.done).toBeCloseTo(r.all);
    expect(r.bones).toContain('goblin');
    expect(r.rest).toEqual([true, ['bones', 'dagger'], false]);
});

test('attacked, it doesn\'t stop for a corpse, only for what it can eat at once', async ({page}) => {
    expect(await page.evaluate(() => {
        clear();
        const e = foe('skagolir', 5, 0), out = [];
        lie(5, 0, 'corpse');
        e.provoked = true;
        out.push(g.eatLoose(e));
        lie(5, 0, 'breeches');
        out.push(g.eatLoose(e), g.groundAt(e.x, e.y).inventory.items.map(i => i.kind), g.eatLoose(e));
        e.provoked = false;
        out.push(g.eatLoose(e));
        return out;
    })).toEqual([false, true, ['corpse'], false, true]);
});

test('it smells cloth, leather and wood on you from 10 hexes, not metal; its bite wears one of those, or takes what you carry of them', async ({page}) => {
    expect(await page.evaluate(() => {
        clear();
        const e = foe('skagolir', 8, 0), out = [];
        on('iron_helm');
        out.push(g.preyOf(e).length);
        const [helm, boots] = on('iron_helm', 'leather_boots'), was = g.durabilityOf(boots);
        out.push(g.preyOf(e).length, g.corrode(e, c)?.kind, was - g.durabilityOf(boots) >= 10, g.durabilityOf(helm) === 100);
        // (Clothes and bags, that don't wear, it leaves; not what's in them)
        const [, , pack] = on('iron_helm', 'breeches', 'backpack');
        out.push(g.preyOf(e).length, g.corrode(e, c));
        g.addItem(pack, g.makeItem('raw_meat', 3), true);
        out.push(g.corrode(e, c)?.kind, g.countOf(c, 'raw_meat'), c.inventory.items.map(i => i.kind));
        return out;
    })).toEqual([0, 1, 'leather_boots', true, true, 1, null, 'raw_meat', 2, ['iron_helm', 'breeches', 'backpack']]);
});

test('a grown one lays an egg for every 60 kg; a larva grows into one on 25', async ({page}) => {
    expect(await page.evaluate(() => {
        clear();
        const e = foe('skagolir', 5, 0), eggs = () => g.groundAt(e.x, e.y)?.inventory.items.filter(i => i.kind === 'skagolir_egg').length ?? 0, out = [];
        g.fed(e, 59000);
        out.push(eggs());
        g.fed(e, 1000);
        out.push(eggs(), g.combatLog.at(-1).kind);
        g.fed(e, 120000);
        out.push(eggs());
        const l = foe('ixskagol', -5, 0);
        g.fed(l, 24000);
        out.push(l.enemyId);
        g.fed(l, 1000);
        out.push(l.enemyId, l.species);
        return out;
    })).toEqual([0, 1, 'laid-egg', 3, 'ixskagol', 'skagolir', 'skagolir']);
});

test('an egg hatches into a larva 50 turns after it\'s laid, on the ground, or in your pack; not on a safe map', async ({page}) => {
    expect(await page.evaluate(() => {
        clear();
        const out = [], larvae = () => g.piecesOf('enemy').filter(p => p.enemyId === 'ixskagol');
        g.addItem(g.groundAt(c.x + 4, c.y, true), g.makeItem('skagolir_egg'), true);
        const pass = n => {for (let i = 0; i < n; i++) {g.turn++; g.tickSchedule();}};
        pass(49);
        out.push(larvae().length);
        pass(1);
        const [l] = larvae();
        out.push(larvae().length, [l.x - c.x, l.y - c.y], l.unaware, !!g.groundAt(c.x + 4, c.y)?.inventory.items.length, g.combatLog.at(-1).kind);
        g.removePiece(l);
        on('backpack');
        g.addItem(c.inventory.items[0], g.makeItem('skagolir_egg'), true);
        pass(50);
        out.push(larvae().map(p => g.cellDist(p, c)), c.inventory.items[0].inventory.items.length);
        g.removePiece(larvae()[0]);
        g.addItem(c.inventory.items[0], g.makeItem('skagolir_egg'), true);
        g.gameMap.safe = true;
        pass(50);
        out.push(larvae().length, c.inventory.items[0].inventory.items.length);
        return out;
    })).toEqual([0, 1, [4, 0], 'roam', false, 'hatched', [1], 0, 0, 0]);
});

test('a corpse it\'s bitten into, and an egg\'s turns left, are saved', async ({page}) => {
    expect(await page.evaluate(() => {
        clear();
        const e = foe('skagolir', 5, 0);
        lie(5, 0, 'corpse', 'skagolir_egg');
        g.eatLoose(e);
        g.turn += 10;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const items = g.groundAt(c.x + 5, c.y).inventory.items;
        return [items.find(i => i.kind === 'corpse').bitten, g.decayTurnsLeft(items.find(i => i.kind === 'skagolir_egg'))];
    })).toEqual([5000, 40]);
});

test('an egg thrown breaks', async ({page}) => {
    expect(await page.evaluate(() => {
        const egg = g.makeItem('skagolir_egg');
        return [g.shatterChance(egg, 0), g.shatterChance(egg, 20)];
    })).toEqual([100, 100]);
});

test('poison does nothing to them, nor ichor; fire does 3 more; they\'ve more HP than the Skarumam, and less armor', async ({page}) => {
    const {enemies} = readData('entities.json5', {real:true});
    for (const [a, b] of [['skagolir', 'skarumam'], ['ixskagol', 'ixskaru']]) {
        expect(enemies[a].hp).toBeGreaterThan(enemies[b].hp);
        expect(enemies[a].armor.KINETIC).toBeLessThan(enemies[b].armor.KINETIC);
    }
    expect(await page.evaluate(() => ['skagolir', 'ixskagol'].map((id, i) => {
        const e = foe(id, 5 + i, 0), did = hurts => g.harmParts(e, hurts).total;
        return [did({'poison.slime':5}), did({poison:5}), did({necrotic:5}), did({fire:5}), g.liquidIn?.(e.body) ? Object.keys(g.liquidIn(e.body).parts) : JSON.stringify(e.body).includes('ichor')];
    }))).toEqual(Array(2).fill([0, 0, 0, 8, true]));
});

test('it spits slime, which poisons what it bursts on and all round, half as much, and leaves the ground slimy', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {};
        for (const id of ['skagolir', 'ixskagol']) {
            const e = foe(id, 3, 0), own = g.innateAttacks?.(e)?.[0] ?? null, {splash} = g.traitsWith(e, 'attack')[0].attack,
                hp = g.hpOf(c), at = g.combatLog.length;
            g.splashLiquid(c.x, c.y, {slime:splash.ml}, splash.shares, splash.hits, splash.damage);
            const near = hp - g.hpOf(c);
            g.splashLiquid(c.x + 1, c.y, {slime:splash.ml}, splash.shares, splash.hits, splash.damage);
            out[id] = {near, ring:hp - near - g.hpOf(c), log:g.combatLog.slice(at).map(l => l.gas), wound:c.wounds.at(-1).type,
                slime:!!g.liquidOn(c.x, c.y)?.fluids.slime, bomb:g.isBomb({splash}), own:!!own,
                expects:g.expectedHarm(c, g.splashHarm({slime:splash.ml}, 1, splash.damage)).hp ?? null};
            g.removePiece(e);
        }
        return out;
    });
    for (const id of ['skagolir', 'ixskagol']) {
        expect(r[id].near).toBeGreaterThanOrEqual(1);
        expect(r[id].near).toBeLessThanOrEqual(4);
        expect(r[id].ring).toBeGreaterThan(0);
        expect(r[id].ring).toBeLessThanOrEqual(2);
        expect(r[id]).toMatchObject({log:['slime', 'slime'], wound:'poison.slime', slime:true, bomb:true});
    }
});

test('the AI spits it at you as it comes', async ({page}) => {
    expect(await page.evaluate(() => {
        clear();
        on('leather_boots');
        return ['skagolir', 'ixskagol'].map(id => {
            const e = foe(id, 3, 0), trait = g.innateAttacks(e)[0].id;
            g.wake?.(e);
            e.ap = 100;
            g.gameMap.enemyAI.takeTurn();
            g.removePiece(e);
            return (e.cooldowns?.[trait] ?? 0) > g.turn;
        });
    })).toEqual([true, true]);
});

test('each cavern level but the first and the fire caverns\' has a slime puddle, with a grown one and a larva in turn; the second\'s, two larvae first; flat, with no HP bar or word of it', async ({page}) => {
    const maps = fs.readdirSync('data/gamemap').filter(n => /_[123]\.json5$/.test(n)).map(n => n.replace('.json5', ''));
    for (const id of maps) {
        const kinds = [readData(`gamemap/${id}.json5`, {real:true}).nests].flat().map(n => n.kind).filter(k => /slime/.test(k));
        expect([id, kinds]).toEqual([id, id === 'caverns_1' || /^fire/.test(id) ? [] : [id === 'caverns_2' ? 'young_slime_puddle' : 'slime_puddle']]);
    }
    const r = await page.evaluate(() => new Promise(ok => hc.maps.loadMap('caverns_3', def => {
        Object.assign(g, {mapDef:def, mapDefs:def.linked ?? {}, seed:5, character:null});
        g.reset();
        const fs = [...g.gameMap.own(g.gameMap.fixtures)], f = fs.find(x => x.subtype === 'slime_puddle'), black = fs.filter(x => x.subtype === 'black_stalagmite');
        for (let i = 0; i < 3; i++) g.tickSpawners();
        ok({n:fs.filter(x => x.subtype === 'slime_puddle').length, black:black.length, apart:black.every(b => hc.hexDist(b, f) > 10), top:g.fixtureHeight(f),
            out:[...g.pieces.values()].filter(p => p.from?.x === f.x && p.from.y === f.y).map(p => p.enemyId)});
    })));
    expect(r).toEqual({n:1, black:2, apart:true, top:0, out:['skagolir']});
});
