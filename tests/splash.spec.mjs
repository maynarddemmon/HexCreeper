/* global give, foe, q, lying */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain} from './helpers.mjs';

/*  Throws that miss land astray, and what's thrown can break where it lands, splashing what
    it held (Maynard, 12-12: see Attacks.landingOf, shatterChance, splash). Your core alone
    at (0, 0), its throws hitting 40% of the time; a creeper at (3, 0) if a test puts one
    there. q holds the rolls to come (see Combat.combatRoll), each a share of 1; past them,
    0.5. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        Object.assign(g.gameMap.rules, {hitMin:'40', hitMax:'40', fumbleChance:'0', apPool:'100', bloodLoss:'0'});
        c.stats.str = 11;
        c.ap = g.apMax(c);
        window.q = [];
        g.combatRoll = () => window.q.length ? window.q.shift() : 0.5;
        // (Gives the core n of kind; one holding ml of fluid, if given)
        window.give = (kind, count = 1, fluid = null, ml = 0) => {
            const it = g.makeItem(kind, count);
            if (fluid) g.addItem(it, g.makeLiquid(fluid, ml));
            g.addItem(c, it, true);
            return it;
        };
        window.foe = () => {
            const e = g.addPiece('core', 'enemy', 3, 0, null, 'creeper');
            g.fixMaxHp(e, 1000);
            return e;
        };
        // (Where what's on the ground lies: [[x, y, kind]])
        window.lying = () => [...g.gameMap.ground.values()].flatMap(h =>
            h.inventory.items.map(it => [h.x, h.y, it.kind]));
    });
});

test('a missed throw lands 1, 2 or 3 hexes off, by how much it missed (throwStray), a direction at random', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], D = hc.hex.dirs,
            darts = give('dart', 5),
            at = d => g.gameMap.ground.get(g.key(...d))?.inventory.items.length ?? 0;
        foe();
        out.push(g.gameMap.rules.throwStray);
        // Missed by 6, 20 and 40 (the rolls 46, 60, 80 against 40), each its way
        const go = (roll, dir) => {
            q.push(roll / 100 - 0.005, (dir + 0.5) / 6);
            c.ap = g.apMax(c);
            g.playerAttack(c, 3, 0, darts);
        };
        go(46, 0);
        go(60, 1);
        go(80, 2);
        out.push([1, 2, 3].map(n => [3 + n * D[n - 1][0], n * D[n - 1][1]]).map(([x, y]) => at([x, y])), lying().length);
        return out;
    });
    expect(r).toEqual(['missBy <= 10 ? 1 : missBy <= 25 ? 2 : 3', [1, 1, 1], 3]);
});

test('a wall in the way stops a stray short; a fumbled throw lands 1 to 3 hexes from the thrower', async ({page}) => {
    await putTerrain(page, 4, 0, 'wall', 'stone_wall');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [], D = hc.hex.dirs,
            darts = give('dart', 5),
            east = D.findIndex(([dx, dy]) => dx === 1 && dy === 0),
            west = D.findIndex(([dx, dy]) => dx === -1 && dy === 0);
        foe();
        // Missed by 40 (3 hexes) east: the wall at (4, 0) stops it on (3, 0), under the creeper
        q.push(0.795, (east + 0.5) / 6);
        g.playerAttack(c, 3, 0, darts);
        out.push(lying());
        g.gameMap.ground.clear();
        // A fumble: 2 hexes (the roll 0.5: 1 + floor(1.5)) west of the core, and off balance
        Object.assign(g.gameMap.rules, {fumbleChance:'100', hitMin:'0', hitMax:'0'});
        c.ap = g.apMax(c);
        q.push(0.99, 0.5, (west + 0.5) / 6);
        g.playerAttack(c, 3, 0, darts);
        out.push(lying(), g.effectOn(c, 'off_balance') ? 'off balance' : null);
        return out;
    });
    expect(r[0]).toEqual([[3, 0, 'dart']]);
    expect(r[1]).toEqual([[-2, 0, 'dart']]);
    expect(r[2]).toBe('off balance');
});

test('what\'s thrown breaks by its shatters, of the hardest of the ground, a fixture, a piece (its material, its armor) and what it struck', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {},
            kinds = ['vial', 'flask', 'ceramic_flask', 'glass_flask', 'crystal_flask'],
            one = id => g.makeItem(id);
        out.data = kinds.map(id => [hc.items.get(id).material, hc.items.get(id).shatters !== null, hc.items.get(id).splash,
            hc.items.get(id).splashHit, g.isThrowable(one(id))]);
        // Glass (3), crystal (9) and ceramic (4: breaking on 2 and harder), on 1, 2, 9 and 20
        out.chances = ['glass_flask', 'crystal_flask', 'ceramic_flask', 'flask'].map(id =>
            [1, 2, 9, 20].map(h => g.shatterChance(one(id), h)));
        // On the ground; a creeper there (flesh, 0); an iron golem (iron, 17); one in an
        // iron helm (17), not counting its dagger (steel, 20)
        const ground = g.hardnessAt(3, 0), e = g.addPiece('core', 'enemy', 3, 0, null, 'creeper');
        out.ground = [ground, g.floorSolidAt(3, 0)?.material?.hardness ?? 0];
        out.creeper = g.hardnessAt(3, 0);
        hc.species.get('creeper').material = 'iron';
        out.golem = g.hardnessAt(3, 0);
        hc.species.get('creeper').material = 'flesh';
        const helm = g.makeItem('iron_helm'), sword = g.makeItem('dagger');
        g.addItem(e, helm);
        g.addItem(e, sword);
        helm.equipped = sword.equipped = true;
        out.armored = [g.hardnessAt(3, 0), hc.solids.getMaterial(hc.items.get('dagger').material).hardness];
        return out;
    });
    expect(r.data).toEqual([
        ['glass', true, [100], [100], true], ['tin', false, [100], [100], true],
        ['ceramic', true, [50, 50], [100, 50], true], ['glass', true, [50, 50], [100, 50], true],
        ['crystal', true, [50, 50], [100, 50], true]
    ]);
    expect(r.chances).toEqual([[80, 90, 100, 100], [20, 30, 100, 100], [0, 100, 100, 100], [0, 0, 0, 0]]);
    expect(r.ground[0]).toBe(r.ground[1]);
    expect(r.creeper).toBe(r.ground[0]);
    expect(r.golem).toBe(17);
    expect(r.armored[0]).toBe(Math.max(r.ground[0], 17));
    expect(r.armored[1]).toBeGreaterThan(17);
});

test('a broken flask splashes 40% on its cell, 30% on the ring round it, 30% on the next; those there are hit at once, by its splashHit', async ({page}) => {
    await putTerrain(page, 4, 0, 'wall', 'stone_wall');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            flask = give('glass_flask', 1, 'acid', 250),
            e = foe(),
            near = g.addPiece('core', 'enemy', 2, 0, null, 'creeper'),
            round = (n, k = 100) => Math.round(n * k) / k,
            // (Acid is half acid powder: Maynard, 12-13)
            acid = (x, y) => round(g.mixAt(x, y)?.acid_powder ?? 0, 1000);
        // (Three rings, so the numbers don't move with the data's: see items.json5)
        Object.assign(hc.items.get('glass_flask'), {splash:[40, 30, 30], splashHit:[100, 50, 25]});
        g.fixMaxHp(near, 1000);
        hc.species.get('creeper').material = 'iron';     // (so it breaks: see shatterChance)
        g.rollRange = (min, max) => max;                    // (immersion's dice, their most)
        q.push(0);                                          // (a hit)
        g.playerAttack(c, 3, 0, flask);
        hc.species.get('creeper').material = 'flesh';
        const cells = [[3, 0], [2, 0], [5, 0], [1, 0]];
        out.ground = lying();
        out.held = c.inventory.items.some(it => it.kind === 'glass_flask');
        out.cells = cells.map(([x, y]) => acid(x, y));
        // All of it splashed: 250 mL, 125 of acid powder; none behind the wall at (4, 0): (5, 0) is a corner of
        // the second ring that only (4, 0) is next to in the first
        let total = 0;
        for (let x = -1; x <= 7; x++) {
            for (let y = -4; y <= 4; y++) total += g.mixAt(x, y)?.acid_powder ?? 0;
        }
        out.total = round(total);
        // At once (splashHit [100, 50, 25] of a roll): the creeper under it, the whole of
        // acid's 4; the one next to it, half
        const hurt = p => round(p.wounds.filter(w => w.type === 'acid').reduce((n, w) => n + w.amount, 0));
        out.hit = [hurt(e), hurt(near)];
        // Then, at the turn's end, in 0.1 mm: next to nothing, under minHarm
        g.immerse(e);
        out.after = hurt(e);
        return out;
    });
    expect(r.ground).toEqual([]);
    expect(r.held).toBe(false);
    expect(r.cells).toEqual([50, 7.5, 0, r.cells[3]]);
    expect(r.cells[3]).toBeCloseTo(37.5 / 11, 2);
    expect(r.total).toBe(125);
    expect(r.hit).toEqual([4, 2]);
    expect(r.after).toBe(4);
});

test('a vial splashes it all on its cell; a tin flask doesn\'t break, landing with what it holds; nor a crystal one, mostly, on earth', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            vial = give('vial', 1, 'water', 50), tin = give('flask', 1, 'water', 250),
            crystal = give('crystal_flask', 1, 'water', 250);
        // (The board's granite, 13; earth, dirt: 1)
        g.gameMap.terrain.set(g.key(-2, 0), g.makeTerrain(-2, 0, {solid:'earth'}));
        const hardness = [g.hardnessAt(2, 0), g.hardnessAt(-2, 0)];
        // At nothing, so no roll to hit: what lands, and the roll to break (0, then 0.99)
        g.combatRoll = () => 0;
        g.playerAttack(c, 2, 0, vial);
        out.vial = [g.mixAt(2, 0).water, g.mixAt(1, 0).water ?? 0];
        g.combatRoll = () => 0.99;
        c.ap = g.apMax(c);
        g.playerAttack(c, 0, 2, tin);
        c.ap = g.apMax(c);
        g.playerAttack(c, -2, 0, crystal);
        out.lying = lying().sort();
        out.whole = [g.fluidIn(g.groundAt(0, 2).inventory.items[0], 'water'), hardness,
            g.shatterChance(crystal, hardness[1])];
        return out;
    });
    expect(r.vial).toEqual([50, 0]);
    expect(r.whole).toEqual([250, [13, 1], 20]);
    expect(r.lying).toEqual([[-2, 0, 'crystal_flask'], [0, 2, 'flask']]);
});

test('immersion rolls go by depth: one a tenth of the piece\'s height, at most ten, a part of a tenth as much of a roll', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = [];
        g.rollRange = (min, max) => max;
        g.fixMaxHp(c, 1000);
        // (The core 1.7 m: a tenth, 170 mm)
        for (const ml of [2000000, 340000, 170000, 85000, 1000]) {
            c.wounds = [];
            g.syncHp(c, true);
            g.gameMap.terrain.set(g.key(0, 0), g.makeTerrain(0, 0, {mix:{water:ml / 2, acid_powder:ml / 2}}));
            out.push(Math.round(100 * g.immerse(c)) / 100);
        }
        return out;
    });
    // 2 m: ten rolls; 340 mm, two; 170 mm, one; 85 mm, half; 1 mm, under minHarm (0.02)
    expect(r).toEqual([40, 8, 4, 2, 0]);
});
