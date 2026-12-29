/*  Fire (Maynard, 12-23; see Fires.js): what lies in it burns, by what it's made of, and makes
    more of it, smoke and ash; metal wears; a strong one sets light to what's next to it; water,
    or no air, puts it out; lava's fire too. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/* global hot, lay, fixture, turns, there, near, lava */ // (the page's: see beforeEach)

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.fixMaxHp(g.getPlayerCore(), 100);
        window.near = n => Math.round(100 * n) / 100;
        window.hot = (x = 4, y = 0) => g.gasAt(x, y)?.fire ?? 0;
        window.lay = (kind, n = 1, x = 4, y = 0) => {
            const it = g.makeItem(kind, n);
            g.addItem(g.groundAt(x, y, true), it, true);
            return it;
        };
        window.there = (kind, x = 4, y = 0) => (g.groundAt(x, y)?.inventory.items ?? []).filter(i => i.kind === kind).reduce((n, i) => n + i.count, 0);
        window.fixture = (kind, x = 4, y = 0) => {
            const f = {...g.makeFixture(x, y, kind), revealedAt:g.turn, shown:true};
            g.world.fixtures.set(g.key(x, y), f);
            return f;
        };
        window.turns = n => {for (let i = 0; i < n; i++) g.gasStep([g.gameMap]);};
        window.lava = (x, y) => g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {mix:{lava:1000000}, still:true}));
    });
});

test('what burns: wood, cloth, leather, flesh, oil, strong drink; not metal, stone, honey or ale; a heap of scraps burns, and makes ash', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, burns = id => !!hc.solids.getMaterial(id).burns;
        out.burn = ['oakwood', 'cloth', 'leather', 'flesh', 'fungus', 'bone', 'rope'].every(burns);
        out.not = ['iron', 'granite', 'glass', 'dirt', 'dust', 'water'].some(burns);
        out.metal = ['iron', 'gold', 'oakwood'].map(id => hc.solids.getMaterial(id).metal);
        const spilled = (x, parts) => {
            g.addToMix(x, 5, parts);
            return g.fuelOn(x, 5).map(f => f.it);
        };
        out.liquids = [{oil:500}, {honey:500}, {alcohol:300, water:300}, {alcohol:50, water:950}, {tar:500}].map((parts, i) => spilled(-6 + 2 * i, parts));
        lay('wood_scraps', 15);
        g.addGas(4, 0, 'fire', 60);
        turns(8);
        out.heap = [hot() > 60, there('wood_scraps') < 15, g.gasAt(4, 0).smoke > 0 || g.gasAt(5, 0).smoke > 0];
        turns(200);
        out.done = [hot(), there('wood_scraps'), hc.hex.disk(4, 0, 3).some(({x, y}) => g.mixAt(x, y)?.ash > 0)];
        return out;
    });
    expect(r.burn).toBe(true);
    expect(r.not).toBe(false);
    expect(r.metal).toEqual([true, true, false]);
    expect(r.liquids).toEqual([['oil'], [], ['alcohol'], [], ['tar']]);
    expect(r.heap).toEqual([true, true, true]);
    expect(r.done).toEqual([0, 0, true]);
});

test('what keeps itself alight, once lit, burns till it\'s gone: wood, however little, cloth, oil; not leather or meat; water puts a small fire out', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, pine = hc.solids.getMaterial('pinewood').burns,
            // Lit, and burned till it's out: what's left, how many turns, the hottest at the end
            burn = items => {
                g.world.gases.clear();
                g.gameMap.ground.clear();
                for (const [kind, n] of items) lay(kind, n);
                g.kindle(4, 0, pine);
                let n = 0;
                const was = [];
                for (; n < 400 && hot() > 0; n++) {
                    was.push(hot());
                    turns(1);
                }
                // (But for charcoal: see refining.spec.mjs)
                return {left:(g.groundAt(4, 0)?.inventory.items ?? []).map(i => i.kind).filter(k => k !== 'charcoal'), n, end:was[Math.max(0, was.length - 12)]};
            };
        // (What a broken table leaves, ten times: Maynard's)
        out.table = [];
        for (let i = 0; i < 10; i++) out.table.push(...burn([['wood_scraps', 2], ['wood_splinters', 10]]).left);
        const one = burn([['wood_splinters', 1]]);
        out.one = [one.left, one.n < 100, one.end < 60];
        out.rag = burn([['rag', 1]]).left;
        out.not = [burn([['raw_meat', 1]]).left, burn([['leather_gloves', 1]]).left];
        // Oil, to the last of it
        g.gameMap.ground.clear();
        g.addToMix(-4, 0, {oil:200});
        g.kindle(-4, 0, hc.items.get('oil').combusts);
        for (let i = 0; i < 200 && hot(-4, 0) > 0; i++) turns(1);
        out.oil = [hot(-4, 0), (g.mixAt(-4, 0)?.oil ?? 0) < 1];
        // Three scraps alight, and half a liter of water
        g.world.gases.clear();
        lay('wood_scraps', 3);
        g.kindle(4, 0, pine);
        turns(3);
        out.before = hot() > 20;
        g.addToMix(4, 0, {water:500});
        turns(6);
        out.doused = [hot(), there('wood_scraps') > 0];
        return out;
    });
    expect(r.table).toEqual([]);
    expect(r.one).toEqual([[], true, true]);
    expect(r.rag).toEqual([]);
    expect(r.not).toEqual([['raw_meat'], ['leather_gloves']]);
    expect(r.oil).toEqual([0, true]);
    expect(r.before).toBe(true);
    expect(r.doused).toEqual([0, true]);
});

test('a burning chest\'s gone for good, what was in it left in the fire; a corpse, to its bones; metal wears, the more the hotter, stone doesn\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, chest = fixture('chest');
        chest.inventory.items = [];
        g.addItem(chest, g.makeItem('gold_coin', 7), true);
        g.addGas(4, 0, 'fire', 80);
        turns(5);
        out.burning = [hot() > 60, chest.hp <= g.fixtureType(chest).hp, there('gold_coin')];
        chest.hp = 1;
        for (let i = 0; i < 60 && g.fixtureAt(4, 0); i++) turns(1);
        out.gone = [g.world.fixtures.get(g.key(4, 0)) ?? null, there('gold_coin')];
        // Metal, held in as hot a fire, and half as hot
        g.world.gases.clear();
        g.gameMap.ground.clear();
        const wears = n => {
            const sword = lay('long_sword', 1, -4, 0), rock = lay('rock', 1, -4, 0);
            g.setDurability(sword, 100);
            for (let i = 0; i < 40; i++) {
                g.world.gases.clear();
                g.addGas(-4, 0, 'fire', n);
                g.burnFires();
            }
            const lost = 100 - g.durabilityOf(sword);
            g.gameMap.ground.clear();
            return [lost, rock.count];
        };
        const [full, half] = [wears(100), wears(30)];
        out.wears = [full[0] === 40, half[0] > 2 && half[0] < 25, full[1]];
        // A corpse, with a dagger on it
        const q = lay('small_corpse', 1, -4, 0);
        g.addItem(q, g.makeItem('dagger'), true);
        for (let i = 0; i < 600 && there('small_corpse', -4, 0); i++) {
            g.world.gases.clear();
            g.addGas(-4, 0, 'fire', 100);
            g.burnFires();
        }
        out.corpse = [there('small_corpse', -4, 0), g.groundAt(-4, 0).inventory.items.some(i => i.kind === 'dagger') || there('dagger', -4, 0) > 0];
        return out;
    });
    expect(r.burning).toEqual([true, true, 0]);
    expect(r.gone).toEqual([null, 7]);
    expect(r.wears).toEqual([true, true, 1]);
    expect(r.corpse).toEqual([0, true]);
});

test('a strong fire sets light to what\'s next to it, a weak one doesn\'t; a shut door burns, both sides of it smoky', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {};
        fixture('wooden_door', 4, 0);
        fixture('wooden_door', 5, 0);
        g.addGas(4, 0, 'fire', 80, true);
        out.notAiry = g.isAiry(4, 0);
        turns(60);
        out.spread = [hot(4, 0) > 60, hot(5, 0) > 60, g.gasAt(3, 0)?.smoke > 0];
        // (Kept weak)
        lay('wood_scraps', 20, -4, 0);
        for (let i = 0; i < 60; i++) {
            const c = g.world.gases.get(g.key(-5, 0));
            if (c) delete c.parts.fire;
            g.addGas(-5, 0, 'fire', 50);
            turns(1);
        }
        out.weak = hot(-4, 0) < 1;
        return out;
    });
    expect(r).toEqual({notAiry:false, spread:[true, true, true], weak:true});
});

test('water puts a fire out, boiling off as steam, and what\'s wet doesn\'t burn; nor with no air', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {};
        lay('wood_scraps', 10);
        g.addGas(4, 0, 'fire', 80);
        turns(2);
        const left = there('wood_scraps');
        g.addToMix(4, 0, {water:1000});
        out.doused = [hot(), g.gasAt(4, 0).steam > 0, g.mixAt(4, 0).water < 1000];
        g.addToMix(4, 0, {water:2000});
        g.addGas(4, 0, 'fire', 60);
        turns(3);
        out.wet = [hot() < 5, there('wood_scraps') === left];
        // Smothered
        lay('wood_scraps', 10, -4, 0);
        g.addGas(-4, 0, 'fire', 15);
        g.world.gases.get(g.key(-4, 0)).parts.steam = 80;
        turns(1);
        out.smothered = hot(-4, 0);
        return out;
    });
    expect(r.doused).toEqual([0, true, true]);
    expect(r.wet).toEqual([true, true]);
    expect(r.smothered).toBe(0);
});

test('it burns who\'s in it, and who steps in, half as much; hot beside it as beside lava; harm to routes; kept with the game', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
        g.addGas(1, 0, 'fire', 100);
        out.harm = [g.isHarm(1, 0), near(g.riskAt(c, 1, 0).stay) === 4, near(g.riskAt(c, 1, 0).enter) === 2];
        out.beside = g.heatOn(0, 0).map(h => [h.name, h.scale, h.hurts]);
        g.world.gases.clear();
        lava(0, 1);
        g.addGas(1, 0, 'fire', 50);
        out.both = g.heatOn(0, 0).map(h => [h.name, h.scale, h.hurts]).sort();
        g.gameMap.terrain.clear();
        g.world.gases.clear();
        g.addGas(1, 0, 'fire', 100);
        const hp = g.hpOf(c);
        g.playerAct(c, 1, 0);
        const stepped = hp - g.hpOf(c);
        g.gasStep([g.gameMap]);
        const stayed = hp - stepped - g.hpOf(c);
        out.burnt = [c.x, stepped >= 1 && stepped <= 3, stayed >= 2 && stayed <= 6.5];
        g.addGas(4, 0, 'fire', 70);
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.importFromObj(saved);
        out.saved = hot() > 60;
        return out;
    });
    expect(r.harm).toEqual([true, true, true]);
    expect(r.beside).toEqual([['fire', 1, {fire:0.1}]]);
    expect(r.both).toEqual([['fire', 0.5, {fire:0.1}], ['lava', 1, {fire:0.1}]]);
    expect(r.burnt).toEqual([1, true, true]);
    expect(r.saved).toBe(true);
});

test('what lies on lava, or beside it, burns; metal on it wears faster than in a fire, and melts; not two hexes off; oil on it flares', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, sword = lay('long_sword');
        lava(4, 0);
        g.setDurability(sword, 100);
        lay('rag', 3);
        lay('gold_coin', 200);
        lay('metal_scraps', 5);
        lay('rag', 3, 3, 0);
        lay('wood_scraps', 8, 4, -1);
        const near = lay('long_sword', 1, 5, -1);
        g.setDurability(near, 5);
        lay('rag', 3, 2, 0);
        fixture('wooden_door', 5, 0);
        out.hot = g.fireOn(4, 0);
        turns(20);
        const worn = 100 - g.durabilityOf(sword);
        out.worn = worn >= 25 && worn <= 35;
        // (Of what stacks, one a turn)
        out.stacks = [there('gold_coin'), there('metal_scraps')];
        turns(120);
        out.on = [there('rag'), there('long_sword'), there('gold_coin')];
        out.beside = [there('rag', 3, 0), there('wood_scraps', 4, -1) < 3, hot(5, 0) > 60 || !g.fixtureAt(5, 0), there('rag', 2, 0)];
        // (Beside it, no fire of its own to wear it)
        out.metal = [there('long_sword', 5, -1), g.durabilityOf(near) >= 0];
        g.gameMap.ground.clear();
        g.world.fixtures.clear();
        g.world.gases.clear();
        g.addToMix(4, 0, {oil:250});
        out.oil = [hot() > 60, g.gasAt(4, 0).smoke > 0, g.mixAt(4, 0).oil ?? 0, g.mixAt(4, 0).lava];
        // Metal worn to nothing in a lesser fire: broken, there still
        const helm = lay('iron_helm', 1, -4, 0);
        g.setDurability(helm, 1);
        lay('gold_coin', 5, -4, 0);
        const flask = lay('flask', 1, -4, 0);
        for (let i = 0; i < 10; i++) {
            g.world.gases.clear();
            g.addGas(-4, 0, 'fire', 100);
            g.burnFires();
        }
        out.broken = [there('iron_helm', -4, 0), g.durabilityOf(helm), there('gold_coin', -4, 0), g.durabilityOf(flask)];
        return out;
    });
    expect(r.hot).toBe(150);
    expect(r.worn).toBe(true);
    expect(r.stacks).toEqual([180, 0]);
    expect(r.on).toEqual([0, 0, 60]);
    expect(r.beside).toEqual([0, true, true, 3]);
    expect(r.metal).toEqual([1, true]);
    expect(r.oil).toEqual([true, true, 0, 1000000]);
    expect(r.broken).toEqual([1, 0, 5, 90]);
});

test('a map made has nothing by its lava that would have burned: chests are moved off, the rest is gone', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('fire_caverns_1', m => {
        const out = {by:0, chests:0};
        for (const seed of [1, 2, 3, 4, 5]) {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game;
            for (const f of g.gameMap.fixtures.values()) {
                if (!g.fixtureType(f).material?.burns) continue;
                if (Math.max(g.fireOn(f.x, f.y), g.lavaBeside(f.x, f.y)) > 60) out.by++;
                if (g.world.fixtures.get(g.key(f.x, f.y)) !== f) out.lost = true;
                if (f.subtype.endsWith('chest')) out.chests++;
            }
        }
        done(out);
    })));
    expect(r.by).toBe(0);
    expect(r.lost).toBe(undefined);
    expect(r.chests).toBeGreaterThan(0);
});

test('it\'s drawn, and lights what\'s round it in the dark', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(),
            at = (x, y) => {
                V.panTo(...hc.hex.center(0, 0), false, 60);
                V.stopPan();
                V.asked = true;
                V.render(performance.now());
                const [sx, sy] = V.cellCenter(x, y), d = V.canvas.getContext('2d').getImageData(Math.round(sx * V.dpr) - 6, Math.round(sy * V.dpr) - 6, 13, 13).data;
                return [0, 1, 2].map(i => d.reduce((n, v, j) => j % 4 === i ? n + v : n, 0) / 169);
            };
        c.inventory.items = [];
        g.gameMap.light = 0.3;
        const dark = [at(4, 0), at(4, 2)];
        g.addGas(4, 0, 'fire', 90);
        const lit = [at(4, 0), at(4, 2)];
        return {dark, lit, error:hc.glBoard.state.error};
    });
    expect(r.error).toBe(null);
    expect(r.lit[0][0]).toBeGreaterThan(r.dark[0][0] + 100);
    expect(r.lit[0][0]).toBeGreaterThan(r.lit[0][2] + 60);
    expect(r.lit[1][0]).toBeGreaterThan(r.dark[1][0] + 10);
});
