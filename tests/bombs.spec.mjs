/* global enemy, acidFlask, yours, planOf */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/*  Bombs (Maynard, 12-13): flasks of acid that break where they land and splash what's round
    it (see Attacks.splash), thrown by the enemies that carry them, the kobold and goblin
    bombers (see SquadAI.js: planSquad, flasks that splash). Your core is at (0, 0), sturdy,
    with nothing else on the board; every hit hits. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.fixMaxHp(c, 200);
        g.setHp(c, Infinity);
        // (An enemy of profile id at (x, y), its items as they're rolled)
        window.enemy = (id, x, y) => g.addPiece('core', 'enemy', x, y, null, id);
        // (A glass flask of 250 mL of acid)
        window.acidFlask = () => {
            const f = g.makeItem('glass_flask');
            g.addItem(f, g.makeItem('acid', 250), true);
            return f;
        };
        // (A piece of yours at (x, y), on its own, sturdy)
        window.yours = (x, y) => {
            const p = g.addPiece('core', 'player', x, y);
            g.fixMaxHp(p, 50);
            g.setHp(p, Infinity);
            return p;
        };
        // (What enemy e's squad would do this turn: its actions)
        window.planOf = e => {
            const ai = g.gameMap.enemyAI, squad = g.group(e);
            e.ap = g.apMax(e);
            return ai.planSquad(squad, 1, g.distanceField(g.piecesOf('player'), 30, true, squad, ai.hazardCost(squad)));
        };
    });
});

test('the bombers: a kobold and a goblin with glass flasks of acid; kobolds in packs, in the lower caverns', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            out = ['kobold_bomber', 'goblin_bomber'].map(id => {
                const e = enemy(id, 5, 0),
                    // (To hand: in a bandolier, a kobold's, Maynard, 12-15)
                    bombs = g.throwables(e).filter(it => g.isBomb(it)),
                    kit = g.enemyKits(e).find(k => k.item && g.isBomb(k.item));
                g.removePiece(e);
                return {
                    species:e.species, bombs:bombs.length,
                    kinds:[...new Set(bombs.map(it => it.kind + ' ' + JSON.stringify(g.fluidsIn(it))))],
                    // (A flask isn't a missile to pick up again: see Attacks.noteMissiles)
                    missiles:e.missiles, reach:kit.reach
                };
            }),
            // (A goblin's tin flask of water is no bomb, nor a missile)
            goblin = enemy('goblin', 5, 0),
            flask = g.makeItem('flask');
        g.addItem(flask, g.makeItem('water', 100), true);
        g.addItem(goblin, flask, true);
        g.noteMissiles(goblin);
        return {
            out, water:g.isBomb(flask), missiles:goblin.missiles,
            pack:hc.enemyTrees('kobold_pack').map(t => [t.enemyId, t.below.map(b => b.enemyId)])
        };
    });
    expect(r.out.map(o => o.species)).toEqual(['kobold', 'goblin']);
    expect(r.out[0].bombs).toBeGreaterThanOrEqual(2);
    expect(r.out[1].bombs).toBeGreaterThanOrEqual(1);
    // (Acid: half water, half acid powder, Maynard, 12-13)
    const acid = 'glass_flask {"water":125,"acid_powder":125}';
    expect(r.out.map(o => o.kinds)).toEqual([[acid], [acid]]);
    expect(r.out.map(o => o.missiles)).toEqual([['dagger'], ['dagger']]);
    // (str 8: two increments of 2)
    expect(r.out.map(o => o.reach)).toEqual([4, 4]);
    expect([r.water, r.missiles.includes('flask')]).toEqual([false, false]);
    expect(r.pack).toEqual([['kobold', ['kobold', 'kobold', 'kobold_bomber']]]);
    const tables = readData('gamemap/caverns_2.json5', {real:true}).spawnGenerator.challengeTable.map(t => Object.keys(t.table)).flat();
    expect(['kobold', 'kobold_pair', 'kobold_pack', 'kobold_bombers', 'kobold_bomber'].every(id => tables.includes(id))).toBe(true);
});

test('where a throw could land, and how likely: by its target, hitting; astray, missing, each way as far as throwStray says; fumbling, by the thrower', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = enemy('kobold_bomber', 10, 0),
            chance = 60;
        g.gameMap.rules.fumbleChance = '5';
        const
            landings = g.throwLandings(e, c, chance),
            {fumble} = g.critOdds(e, c, chance),
            // (What the rolls that miss and fumble come to: each roll 1 in 100)
            want = new Map(),
            add = ([x, y], odds) => want.set(x + ',' + y, (want.get(x + ',' + y) ?? 0) + odds);
        let fumbles = 0;
        for (let roll = chance + 1; roll <= 100; roll++) {
            if (roll > 100 - fumble) {
                fumbles++;
                continue;
            }
            const n = Math.max(1, Math.round(g.rule('throwStray', {missBy:roll - chance})));
            for (const dir of hc.hex.dirs) add(g.strayAlong(0, 0, dir, n), 0.01 / 6);
        }
        for (const dir of hc.hex.dirs) {
            for (let n = 1; n <= 3; n++) add(g.strayAlong(10, 0, dir, n), fumbles / 100 / 18);
        }
        const astray = landings.filter(l => !l.hit);
        return {
            total:landings.reduce((n, l) => n + l.odds, 0),
            hits:landings.filter(l => l.hit).map(l => [l.x, l.y, Math.round(l.odds * 1000) / 1000]),
            fumbles,
            astray:astray.length === want.size && astray.every(l => Math.abs((want.get(l.x + ',' + l.y) ?? -1) - l.odds) < 1e-9)
        };
    });
    expect(r.total).toBeCloseTo(1, 9);
    expect(r.hits).toEqual([[0, 0, 0.6]]);
    expect(r.fumbles).toBeGreaterThan(0);
    expect(r.astray).toBe(true);
});

test('what a flask would splash where it lands: the cell and the ring round it, by its splashHit, short of walls; the chance it breaks there', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game,
            flask = acidFlask(),
            show = s => s && {chance:s.chance, fluids:s.fluids, hits:s.cells.map(c => c.hit).sort().reverse(), n:s.cells.length},
            open = show(g.splashOf(flask, 0, 0));
        g.gameMap.terrain.set(g.key(1, 0), g.makeWall(1, 0));
        const walled = show(g.splashOf(flask, 0, 0)),
            tin = g.makeItem('flask');
        g.addItem(tin, g.makeItem('acid', 100), true);
        return {open, walled, tin:g.splashOf(tin, 3, 0), bomb:[g.isBomb(flask), g.isBomb(tin)]};
    });
    // (Glass on your core, on granite: it breaks)
    expect(r.open).toEqual({chance:1, fluids:{water:125, acid_powder:125}, hits:[1, 0.5, 0.5, 0.5, 0.5, 0.5, 0.5], n:7});
    expect(r.walled.n).toBe(6);
    // (A tin flask doesn't break)
    expect(r.tin).toBe(null);
    expect(r.bomb).toEqual([true, false]);
});

test('a bomber throws a flask of acid at your piece from out of reach: it breaks, splashing it, and leaves the acid round it', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = enemy('kobold_bomber', 4, 0),
            before = g.throwables(e).filter(it => g.isBomb(it)).length,
            hp = g.hpOf(c);
        g.playerWait();
        return {
            at:[e.x, e.y], thrown:before - g.throwables(e).filter(it => g.isBomb(it)).length,
            burnt:g.combatLog.some(l => l.kind === 'gas' && l.d.core && l.gas === 'acid'), lost:hp - g.hpOf(c),
            acid:[[0, 0], [1, 0], [-1, 0]].map(([x, y]) => (g.liquidOn(x, y)?.fluids.acid_powder ?? 0) > 0)
        };
    });
    expect(r.at).toEqual([4, 0]);
    expect(r.thrown).toBe(1);
    expect(r.burnt).toBe(true);
    expect(r.lost).toBeGreaterThan(0);
    expect(r.acid).toEqual([true, true, true]);
});

test('a bomber throws where the splash does most: at two of your pieces side by side, over one alone', async ({page}) => {
    const r = await page.evaluate(() => {
        const e = enemy('kobold_bomber', 10, 0);
        // (Both 4 off; the one by the first, 5 off, out of its reach; your core 10 off)
        yours(6, 0);
        yours(5, 0);
        yours(10, -4);
        return planOf(e).filter(a => a.splash).map(a => [a.x, a.y]);
    });
    expect(r).toEqual([[6, 0]]);
});

test('a bomber keeps its own out of the splash: of two of your pieces, it throws at the one none of them is next to; with two of them hurt next to your only one, it holds its flask', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, e = enemy('kobold_bomber', 10, 0), out = [];
        yours(6, 0);
        const lone = yours(10, -4);
        // (A kobold of another band, next to the first: it may be splashed)
        const k = enemy('kobold', 6, 1);
        out.push(planOf(e).filter(a => a.splash).map(a => [a.x, a.y]));
        // Your one there with two kobolds next to it, down to 1 HP: the chance of losing
        // them (see expose) is more than the splash on yours is worth (one of them, or one
        // hale, isn't: they come cheaper, at harm, than yours do, at hit)
        g.removePiece(lone);
        g.setHp(k, 1);
        g.setHp(enemy('kobold', 6, -1), 1);
        out.push(planOf(e).filter(a => a.splash).map(a => [a.x, a.y]));
        return out;
    });
    expect(r).toEqual([[[10, -4]], []]);
});
