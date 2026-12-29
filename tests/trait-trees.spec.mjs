/* global g, c, foe, mine, corpseAt, kindsIn */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture, hexBtn, invRow, cellOnPage} from './helpers.mjs';

/*  The crafting and travelling backgrounds' trees (Maynard, 12-27: see Traits.js, what it can
    do that others can't), with the game's own data. */

/*  Your core alone on open ground, with no background. On window: g, c (your core),
    foe(x, y, hp) and mine(x, y, traits), an enemy and another of yours, x and y from it. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore(), {rules} = g.gameMap;
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        const bare = p => {
            p.backgrounds = [];
            p.traits = [];
            p.effects = [];
            p.inventory.items = [];
            return p;
        };
        bare(c);
        g.fixMaxHp(c, 100);
        c.ap = 300;
        Object.assign(rules, {apPool:'3', critChance:'0', fumbleChance:'0', hitMin:100, hitMax:100});
        window.mine = (x, y, traits = []) => Object.assign(bare(g.addPiece('core', 'player', c.x + x, c.y + y)), {traits, ap:300});
        window.foe = (x, y, hp = 1000) => {
            const e = bare(g.addPiece('core', 'enemy', c.x + x, c.y + y));
            g.fixMaxHp(e, hp);
            return e;
        };
    });
});

// What fn gives in the page without trait id, then with it
const both = async (page, id, fn) => {
    const out = [];
    for (const t of [[], [id]]) {
        out.push(await page.evaluate(([t, text]) => {
            c.traits = t;
            return new Function('return (' + text + ')();')();
        }, [t, fn.toString()]));
    }
    return out;
};

test('every trait that\'s sold requires traits there are, and can be come to from one that needs nothing', async ({page}) => {
    expect(await page.evaluate(() => {
        const sold = hc.traits.list().filter(t => t.cost), can = new Set();
        for (let n = -1; n !== can.size;) {
            n = can.size;
            for (const t of sold) if (t.requires.every(r => r.split('|').some(id => can.has(id)))) can.add(t.id);
        }
        return [sold.length > 40, sold.filter(t => !can.has(t.id) || t.requires.some(r => r.split('|').some(id => !hc.traits.get(id)))).map(t => t.id)];
    })).toEqual([true, []]);
});

// ---- Urchin ----

// A goblin's corpse on the ground by the core, with things in it
const corpse = page => page.evaluate(() => {
    window.corpseAt = (x, y, ...kinds) => {
        const it = g.makeItem('corpse');
        it.remainsOf = {species:'goblin'};
        it.inventory.items = kinds.map(k => g.makeItem(k));
        g.addItem(g.groundAt(c.x + x, c.y + y, true), it, true);
        return it;
    };
    window.kindsIn = it => it.inventory.items.map(i => i.kind);
});

test('Scrounger: some of the time, a scrap in a corpse it\'s first to look in is something of its kind, worn', async ({page}) => {
    await corpse(page);
    const {found, ofKind, worn, dear} = await page.evaluate(() => {
        c.traits = ['scrounger'];
        const got = [];
        for (let i = 0; i < 1000; i++) {
            const it = corpseAt(1, 0, 'metal_scraps', 'dagger');
            g.autoCollect();
            if (kindsIn(it).join() !== 'metal_scraps,dagger') got.push(it.inventory.items.at(-1));
            g.groundAt(c.x + 1, c.y).inventory.items = [];
        }
        return {
            found:got.length / 10, ofKind:got.every(it => g.itemKind(it).tatters.into === 'metal_scraps'),
            worn:got.every(it => it.durability >= 35 && it.durability <= 65),
            dear:got.filter(it => g.itemKind(it).value >= 60).length / got.length
        };
    });
    expect(Math.abs(found - 15)).toBeLessThan(4);
    expect([ofKind, worn]).toEqual([true, true]);
    expect(dear).toBeLessThan(0.15);
});

test('Scrounger: not in one another\'s taken from, nor twice, nor without it; one taking from it looks first', async ({page}) => {
    await corpse(page);
    expect(await page.evaluate(() => {
        const out = [], look = it => {
            g.autoCollect();
            out.push(kindsIn(it).includes('leather_scraps'));
        };
        hc.traits.get('scrounger').scrounges = 100;
        const q = mine(2, 0), a = corpseAt(1, 0, 'leather_scraps', 'dagger');
        // (Without it, nothing's looked for, nor marked)
        g.autoCollect();
        out.push(!!a.picked);
        g.playerTake(q, a.inventory.items[1].id);
        out.push(!!a.picked);
        c.traits = ['scrounger'];
        look(a);
        g.groundAt(c.x + 1, c.y).inventory.items = [];
        const b = corpseAt(1, 0, 'leather_scraps');
        look(b);
        b.inventory.items = [g.makeItem('leather_scraps')];
        look(b);
        // (With an enemy about too)
        g.groundAt(c.x + 1, c.y).inventory.items = [];
        foe(4, 0);
        look(corpseAt(1, 0, 'leather_scraps', 'dagger'));
        return out;
    })).toEqual([false, true, true, false, true, false]);
});

test('Scrounger: taking the last scrap from a corpse before it\'s looked in takes that, and nothing else with it; Take All takes what\'s found', async ({page}) => {
    await corpse(page);
    expect(await page.evaluate(() => {
        hc.traits.get('scrounger').scrounges = 100;
        c.traits = ['scrounger'];
        c.inventory.items = [g.makeItem('backpack')];
        g.equipAll(c);
        const a = corpseAt(1, 0, 'leather_scraps', 'dagger', 'dart'), out = [];
        g.playerTake(c, a.inventory.items[0].id);
        out.push(g.countOf(c, 'leather_scraps'), kindsIn(a));
        g.groundAt(c.x + 1, c.y).inventory.items = [];
        c.ap = 300;
        const b = corpseAt(1, 0, 'leather_scraps', 'dagger');
        g.playerTakeAll(c, b.id);
        out.push(g.countOf(c, 'leather_scraps'), g.countOf(c, 'dagger'), kindsIn(b));
        return out;
    })).toEqual([1, ['dagger', 'dart'], 1, 1, []]);
});

// ---- Acolyte ----

test('Second Dressing: a wound treated can be treated once more, not again', async ({page}) => {
    const treat = () => {
        c.skills.first_aid = {trained:true, level:50, xp:0};
        c.wounds = [];
        g.setHp?.(c, 100);
        g.addWound(c, 'slashing', 60);
        c.inventory.items = [g.makeItem('bandage', 5)];
        const w = c.wounds.at(-1), out = [];
        for (let i = 0; i < 3; i++) {
            c.ap = 300;
            for (let n = 0; n < 60 && g.treatable(c, 'bandage', c).length && !(i ? w.retreated : w.treated); n++) {
                c.ap = 300;
                if (!g.playerTreat(c, c, 'bandage', w.id)) break;
                if (!g.countOf(c, 'bandage')) c.inventory.items = [g.makeItem('bandage', 5)];
            }
            out.push([!!w.treated, !!w.retreated, g.canTreat(c, c, 'bandage', w.id)]);
        }
        return out;
    };
    const [was, now] = await both(page, 'second_dressing', treat);
    expect(was[0]).toEqual([true, false, false]);
    expect(now).toEqual([[true, false, true], [true, true, false], [true, true, false]]);
});

test('Vigil: one resting next to it gets its fatigue back twice as fast; not it, nor one further off', async ({page}) => {
    expect(await page.evaluate(() => {
        const q = mine(1, 0), gain = p => {
            p.vitals.fatigue.value = 1000;
            const was = g.needValue(p, 'fatigue');
            g.restTurn(p);
            return g.needValue(p, 'fatigue') - was;
        };
        const plain = gain(q), own = gain(c);
        c.traits = ['vigil'];
        const out = [gain(q) / plain, gain(c) / own];
        q.x += 2;
        out.push(gain(q) / plain);
        return out;
    })).toEqual([2, 1, 1]);
});

// ---- Artisan and clan smith ----

test('Waste Not: a craft or a repair that fails uses nothing up; one that works does', async ({page}) => {
    const tries = () => {
        for (const s of ['lockpicking', 'weaponsmithing']) c.skills[s] = {trained:true, level:1, xp:0};
        const out = [];
        for (const chance of [0, 100]) {
            g.skillCheck = () => ({success:chance === 100, roll:50, chance});
            c.inventory.items = [g.makeItem('metal_scraps', 2), g.makeItem('weaponsmith_kit'), g.makeItem('dagger')];
            g.setDurability(c.inventory.items[2], 55);
            c.ap = 300;
            g.playerCraft(c, 'lock_pick');
            c.ap = 300;
            g.playerRepair(c, c.inventory.items.find(it => it.kind === 'dagger').id);
            out.push(['metal_scraps', 'metal_splinters', 'lock_pick', 'weaponsmith_kit'].map(k => g.countOf(c, k)));
        }
        delete g.skillCheck;
        return out;
    };
    expect(await both(page, 'waste_not', tries)).toEqual([[[1, 1, 0, 0], [1, 0, 1, 0]], [[2, 0, 0, 1], [1, 0, 1, 0]]]);
});

test('Master\'s Hand: with a kit, up to perfect, or back from broken, with no workshop; not without a kit', async ({page}) => {
    expect(await both(page, 'masters_hand', () => {
        c.skills.weaponsmithing = {trained:true, level:1, xp:0};
        return [80, 0].flatMap(d => [true, false].map(kit => {
            const it = g.makeItem('dagger');
            g.setDurability(it, d);
            c.inventory.items = [it, ...kit ? [g.makeItem('weaponsmith_kit')] : []];
            return g.repairProblem(c, it.id);
        }));
    })).toEqual([['workshop', 'workshop', 'workshop', 'workshop'], ['', 'nokit', '', 'nokit']]);
});

test('Keen Edge: a weapon it brings to perfect does 1 more damage till it\'s worn below good; saved', async ({page}) => {
    const mend = () => {
        c.skills.weaponsmithing = {trained:true, level:1, xp:0};
        c.traits = [...c.traits, 'masters_hand'];
        const it = g.makeItem('long_sword'), out = [], dmg = () => g.damageRange(c, null)[0];
        c.inventory.items = [it, g.makeItem('weaponsmith_kit')];
        g.equipAll(c);
        const plain = dmg();
        g.setDurability(it, 80);
        g.skillCheck = () => ({success:true, roll:1, chance:100});
        g.playerRepair(c, it.id);
        delete g.skillCheck;
        out.push(it.durability ?? 100, dmg() - plain, g.itemName(it).includes('keen'));
        g.setDurability(it, 75);
        out.push(dmg() - plain);
        g.setDurability(it, 74);
        g.setDurability(it, 100);
        out.push(dmg() - plain);
        return out;
    };
    expect(await both(page, 'keen_edge', mend)).toEqual([[100, 0, false, 0, 0], [100, 1, true, 1, 0]]);
});

test('Sunder: its critical blows wear what they hit\'s armor; not plain ones, nor shots', async ({page}) => {
    const strike = () => {
        const e = foe(1, 0), out = [], arm = () => {
            const it = g.makeItem('chain_shirt');
            e.inventory.items = [it];
            g.equipAll(e);
            return it;
        };
        // (Nothing worn by the blow itself)
        g.wearArmor = () => {};
        for (const [crit, attack] of [['100', null], ['0', null]]) {
            const it = arm();
            g.gameMap.rules.critChance = crit;
            g.strike(c, e, attack);
            out.push(g.durabilityOf(it));
        }
        delete g.wearArmor;
        g.removePiece(e);
        return out;
    };
    expect(await both(page, 'sunder', strike)).toEqual([[100, 100], [70, 100]]);
});

// ---- Miner ----

test('Tunneler: breaking a wall gives back a point, once it\'s paid for; a blow that doesn\'t, none', async ({page}) => {
    expect(await both(page, 'tunneler', () => [1, 1e6].map(hp => {
        const [x, y] = [c.x + 1, c.y];
        g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'granite'));
        const t = g.terrainAt(x, y);
        t.hp = hp;
        c.ap = 300;
        const was = g.guardOf;
        g.guardOf = (...a) => typeof a[0] === 'number' ? Object.assign(() => ({armor:0, resistance:0, immunity:0}), {scale:1}) : was.apply(g, a);
        g.applyHits(c, [{attacker:c, target:t, solid:true}]);
        delete g.guardOf;
        g.spend(c);
        g.gameMap.terrain.delete(g.key(x, y));
        return c.ap;
    }))).toEqual([[200, 200], [300, 200]]);
});

test('Stone Sense: it knows the cells 4 round it through walls, but not what lies there', async ({page}) => {
    expect(await both(page, 'stone_sense', () => {
        const {seenCells, terrain, ground} = g.gameMap, out = [];
        for (const [dx, dy] of hc.hex.dirs) {
            terrain.set(g.key(c.x + dx, c.y + dy), g.makeWall(c.x + dx, c.y + dy, 'granite'));
        }
        g.world.changed();
        g.cellsInSight();
        seenCells.clear();
        g._sightKey = null;
        g.cellsInSight();
        g.addItem(g.groundAt(c.x + 3, c.y, true), g.makeItem('dagger'), true);
        g.piecesMoved();
        for (const d of [1, 3, 4, 5]) out.push(seenCells.has(g.key(c.x + d, c.y)));
        out.push(g.inSight(c.x + 3, c.y), !!g.seenGroundAt(c.x + 3, c.y) && g.hasSeen(g.key(c.x + 3, c.y)));
        for (const [dx, dy] of hc.hex.dirs) terrain.delete(g.key(c.x + dx, c.y + dy));
        ground.delete(g.key(c.x + 3, c.y));
        return out;
    })).toEqual([[true, false, false, false, false, false], [true, true, true, false, false, false]]);
});

// ---- Farmhand and hermit ----

test('Good Harvest: half as many again, a part by its chance', async ({page}) => {
    const [was, now] = await both(page, 'good_harvest', () => {
        const list = hc.Items.parseItemList([{kind:'raw_meat', count:1}, {kind:'cave_mushroom', count:4}]), rng = hc.makeRng(5);
        let meat = 0, shrooms = 0;
        for (let i = 0; i < 400; i++) {
            c.inventory.items = [];
            const it = g.giveItem;
            g.giveItem = (p, x) => {
                if (x.kind === 'raw_meat') meat += x.count; else shrooms += x.count;
            };
            g.giveRolled(c, list, rng, g.traitTimes(c, 'gathers'));
            g.giveItem = it;
        }
        return [meat / 400, shrooms / 400];
    });
    expect(was).toEqual([1, 4]);
    expect(Math.abs(now[0] - 1.5)).toBeLessThan(0.1);
    expect(now[1]).toBe(6);
});

test('Tireless: its fatigue goes down half as fast; its thirst as ever', async ({page}) => {
    const [was, now] = await both(page, 'tireless', () => ['fatigue', 'thirst'].map(n => {
        const v = g.needValue(c, n);
        g.tickNeed(c, n, -100);
        return v - g.needValue(c, n);
    }));
    expect([was, now]).toEqual([[100, 100], [50, 100]]);
});

test('Iron Stomach: rotten meat and mold don\'t hurt it, nor raw meat give it parasites', async ({page}) => {
    const [was, now] = await both(page, 'iron_stomach', () => {
        c.stats.con = 3;
        return [
            g.immunityFor(c, 'poison.rotten'), g.immunityFor(c, 'poison.mold'), g.immunityFor(c, 'poison.oil'),
            g.infectChance(c, hc.items.get('raw_meat')) > 0
        ];
    });
    expect([was, now]).toEqual([[0, 0, 0, true], [100, 100, 0, false]]);
});

test('Solitary: it can\'t be flanked with none of its side within 3 hexes', async ({page}) => {
    expect(await both(page, 'solitary', () => {
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        const D = hc.hex.dirs, out = [];
        foe(...D[0]);
        foe(...D[3]);
        out.push(g.flanking(c).adj < 0);
        const q = mine(3, 0);
        out.push(g.flanking(c).adj < 0);
        g.removePiece(q);
        mine(4, 0);
        out.push(g.flanking(c).adj < 0);
        return out;
    })).toEqual([[true, true, true], [false, true, false]]);
});

// ---- Sailor ----

test('Strong Swimmer: water costs it no more than ground, and no current takes it', async ({page}) => {
    const [was, now] = await both(page, 'strong_swimmer', () => {
        const [x, y] = [c.x + 1, c.y];
        g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {top:-40, solid:'granite', mix:{water:2 * hc.TERRAIN_CELL_AREA * 1e6}}));
        g.world.currents.set(g.key(x, y), [800, 0]);
        const out = [g.liquidShare(x, y) > 1, g.moveCostAt(x, y, 1.7, false, g.traitHas(c, 'swims')), !!g.currentOn(c, x, y)];
        g.gameMap.terrain.delete(g.key(x, y));
        g.world.currents.delete(g.key(x, y));
        return out;
    });
    expect([was[0], was[1] > 1, was[2]]).toEqual([true, true, true]);
    expect(now).toEqual([true, 1, false]);
});

test('Deep Breath: the first failed check of a swim does it no harm, till it\'s been out of deep water; 2 less of drowning, and thin air none', async ({page}) => {
    const [was, now] = await both(page, 'deep_breath', () => {
        const {x, y} = c, k = g.key(x, y), dry = g.gameMap.terrain.get(k),
            pool = () => g.gameMap.terrain.set(k, g.makeTerrain(x, y, {mix:{water:1.5 * hc.TERRAIN_CELL_AREA * 1e6}, still:true})),
            // (What the end of a turn there does it, treading water)
            turn = () => {
                const n = c.wounds.reduce((sum, w) => sum + w.amount, 0);
                g.tickBodies();
                return c.wounds.reduce((sum, w) => sum + w.amount, 0) - n;
            },
            {skillCheckMin, skillCheckMax} = g.gameMap.rules, roll = g.rollRange, out = [];
        Object.assign(g.gameMap.rules, {skillCheckMin:0, skillCheckMax:0});
        g.fixMaxHp(c, 100);
        g.rollRange = (min, max) => max;
        pool();
        out.push(turn(), turn());
        if (dry) g.gameMap.terrain.set(k, dry); else g.gameMap.terrain.delete(k);
        turn();
        pool();
        out.push(turn(), g.harmParts(c, {suffocation:1}).total);
        if (dry) g.gameMap.terrain.set(k, dry); else g.gameMap.terrain.delete(k);
        turn();
        g.rollRange = roll;
        Object.assign(g.gameMap.rules, {skillCheckMin, skillCheckMax});
        return out;
    });
    expect(was).toEqual([6, 6, 6, 1]);
    expect(now).toEqual([0, 4, 0, 0]);
});

test('Rigging Climber: a jump doesn\'t exhaust it', async ({page}) => {
    expect(await both(page, 'rigging_climber', () => {
        c.effects = [];
        c.ap = 300;
        const {x, y} = g.jumpTargets(c)[0];
        return [g.playerJump(c, x, y), !!g.effectOn(c, 'exhausted')];
    })).toEqual([[true, true], [true, false]]);
});

// ---- Merchant ----

test('Connections: a shop\'s special is only for one with it: first, bought as anything is, and plain after', async ({page}) => {
    expect(await both(page, 'connections', () => {
        c.inventory.items = [];
        const f = g.makeFixture(c.x + 1, c.y, 'blacksmith_counter', hc.makeRng(1)), out = [];
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        f.revealedAt = 0;
        const its = f.inventory.items.filter(it => it.special), [it] = its;
        out.push(its.length, !!it.quality, g.stockFor(c, f)[0] === it, g.stockFor(c, f).length === f.inventory.items.length);
        g.giveItem(c, g.makeItem('gold_coin', 900));
        c.inventory.items.push(g.makeItem('backpack'));
        g.equipAll(c);
        c.ap = 300;
        const problem = g.buyProblem(c, it.id);
        out.push(problem);
        // (And once bought, a thing like any other)
        out.push(g.playerBuy(c, it.id), !!g.findItem(c, it.id)?.item.special);
        g.gameMap.fixtures.delete(g.key(f.x, f.y));
        return out;
    })).toEqual([[1, true, false, false, 'missing', false, false], [1, true, true, true, '', true, false]]);
});

test('Connections: the Inventory lists a shop\'s special only for one with it, and says so', async ({page}) => {
    await putFixture(page, 1, 0, 'leather_counter');
    const id = await page.evaluate(() => {
        c.x = 0;
        c.y = 0;
        return g.fixtureAt(1, 0).inventory.items.find(it => it.special).id;
    });
    for (const has of [false, true]) {
        await page.evaluate(has => {c.traits = has ? ['connections'] : [];}, has);
        await page.keyboard.press('i');
        await hexBtn(page, 1).click();
        await expect(invRow(page, id)).toHaveCount(has ? 1 : 0);
        if (has) await expect(invRow(page, id)).toContainText('special');
        await page.keyboard.press('Escape');
    }
});

test('Connections: every shop has a special, new each time it restocks, and it\'s kept in a save', async ({page}) => {
    expect(await page.evaluate(() => ['store_counter', 'blacksmith_counter', 'leather_counter', 'apothecary_counter'].map(id => {
        const f = g.makeFixture(c.x + 1, c.y, id, hc.makeRng(1)), had = f.inventory.items.filter(it => it.special), ids = had.map(it => it.id);
        g.restock(f);
        const now = f.inventory.items.filter(it => it.special);
        return [had.length > 0, now.length > 0, now.some(it => ids.includes(it.id)), had.every(it => g.itemValue(it) > 0)];
    }))).toEqual(Array(4).fill([true, true, false, true]));
});

test('Retinue: one more follower, with it your character\'s', async ({page}) => {
    const [was, now] = await both(page, 'retinue', () => g.followersMost());
    expect(now).toBe(was + 1);
});

// ---- Forest warden ----

test('Light Sleeper: it wakes as an enemy comes within 8 hexes, and wakes those next to it, none of them wakeful; not for one already there', async ({page}) => {
    expect(await both(page, 'light_sleeper', () => {
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        const q = mine(1, 0), near = foe(5, 0), far = foe(12, 0), out = [],
            down = () => {
                for (const p of [c, q]) {
                    p.effects = [];
                    p.vitals.fatigue.value = 100;
                    g.playerSleep(p);
                    g.removeEffect(p, 'nodding_off');
                    g.startSleeping(p);
                    p.sleptTurns = 40;
                }
            }, how = () => [c, q].map(p => g.isAsleep(p) ? 'asleep' : g.effectOn(p, 'wakeful') ? 'wakeful' : 'awake');
        down();
        g.stirred(c);
        out.push(how());
        far.x = c.x + 9;
        g.stirred(c);
        out.push(how());
        far.x = c.x + 8;
        g.stirred(c);
        out.push(how());
        // (Gone, and back)
        down();
        near.x = c.x + 20;
        g.stirred(c);
        near.x = c.x + 6;
        g.stirred(c);
        out.push(how());
        return out;
    })).toEqual([Array(4).fill(['asleep', 'asleep']), [['asleep', 'asleep'], ['asleep', 'asleep'], ['awake', 'awake'], ['awake', 'awake']]]);
});

test('Silent Shot: killing one that hasn\'t noticed you with a shot leaves its band unaware; not one that lives, a miss, nor a blow', async ({page}) => {
    const shots = () => {
        const shot = {kind:'ranged', dist:3, adj:0, ammo:{item:g.makeItem('arrow'), holder:c}};
        g.spendMissile = () => {};
        const out = [[1, shot, 100], [1000, shot, 100], [1, null, 100], [1000, shot, 0]].map(([hp, attack, hit]) => {
            for (const e of g.piecesOf('enemy')) g.removePiece(e);
            Object.assign(g.gameMap.rules, {hitMin:hit, hitMax:hit});
            const a = foe(attack ? 3 : 1, 0, hp), b = foe(6, 0);
            a.band = b.band = 7;
            g.setUnaware([a, b], 'post');
            g.strike(c, a, attack);
            return [g.pieces.has(a.id), g.isUnaware(b)];
        });
        delete g.spendMissile;
        return out;
    };
    expect(await both(page, 'silent_shot', shots)).toEqual([
        [[false, false], [true, false], [false, false], [true, false]], [[false, true], [true, false], [false, false], [true, false]]
    ]);
});

// ---- Pick Pocket, Tumble and Distraction ----

test('Pick Pocket: next to an enemy that hasn\'t noticed you, a check for one thing it hasn\'t equipped; caught, its band notices', async ({page}) => {
    const pick = () => {
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        c.inventory.items = [g.makeItem('backpack')];
        g.equipAll(c);
        const e = foe(1, 0), b = foe(6, 0), quiver = g.makeItem('quiver'), out = [],
            uses = () => g.useActions(c, e.x, e.y).filter(n => n === 'pick-pocket').length;
        g.addItem(quiver, g.makeItem('arrow', 9), true);
        e.inventory.items = [quiver, g.makeItem('short_bow')];
        g.equipAll(e);
        g.addItem(e, g.makeItem('gold_coin', 5), true);
        e.band = b.band = 7;
        out.push(uses());
        g.setUnaware([e, b], 'post');
        out.push(uses());
        if (!uses()) return out;
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 100;
        const found = g.goldFound;
        for (let i = 0; i < 2; i++) {
            c.ap = 300;
            g.playerUse(c, e.x, e.y, 'pick-pocket');
        }
        out.push(g.countOf(c, 'arrow'), g.countOf(c, 'gold_coin'), g.goldFound - found, g.countOf(e, 'arrow'), e.inventory.items.length, g.isUnaware(e), uses());
        g.addItem(e, g.makeItem('dagger'), true);
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 0;
        c.ap = 300;
        g.playerUse(c, e.x, e.y, 'pick-pocket');
        out.push(g.countOf(c, 'dagger'), g.isUnaware(e), g.isUnaware(b), g.combatLog.filter(l => l.kind === 'pick-pocket').map(l => l.success));
        return out;
    };
    expect(await both(page, 'pick_pocket', pick)).toEqual([[0, 0], [0, 1, 9, 5, 5, 0, 2, true, 0, 0, false, false, [true, true, false]]]);
});

test('Pick Pocket: one that\'s noticed you too, while it\'s flanking it', async ({page}) => {
    expect(await both(page, 'pick_pocket', () => {
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        c.inventory.items = [];
        const e = foe(1, 0), out = [], can = () => g.canPickPocket(c, e);
        g.addItem(e, g.makeItem('dagger'), true);
        out.push(can());
        mine(2, 0);
        out.push(can());
        g.gameMap.rules.skillCheckMin = g.gameMap.rules.skillCheckMax = 100;
        c.ap = 300;
        g.playerPickPocket(c, e);
        out.push(g.countOf(c, 'dagger'), can());
        return out;
    })).toEqual([[false, false, 0, false], [false, true, 1, false]]);
});

test('Tumble: past an enemy to the cell straight beyond, for an action, not exhausted; not onto a wall or somebody, nor past one of yours', async ({page}) => {
    expect(await both(page, 'tumble', () => {
        const home = [c.x, c.y], out = [];
        c.effects = [];
        foe(1, 0);
        foe(-1, 0);
        foe(-2, 0);
        foe(0, 1);
        mine(0, -1);
        g.gameMap.terrain.set(g.key(c.x, c.y + 2), g.makeWall(c.x, c.y + 2, 'granite'));
        c.ap = 300;
        out.push(g.tumbleCells(c).map(({x, y}) => [x - c.x, y - c.y]));
        out.push(g.playerTumble(c, c.x + 2, c.y), c.x - home[0], c.ap, !!g.effectOn(c, 'exhausted'));
        return out;
    })).toEqual([[[], false, 0, 300, false], [[[2, 0]], true, 2, 200, false]]);
});

test('Tumble: Y offers the cells, only with it; or a click on one does it', async ({page}) => {
    await page.evaluate(() => {
        g.playerCoreId = c.id;
        g.selectedId = c.id;
        foe(1, 0);
        c.traits = [];
        hc.view.draw();
    });
    await page.keyboard.press('y');
    expect(await page.evaluate(() => hc.view.mode?.id ?? null)).toBe(null);
    await page.evaluate(() => {c.traits = ['tumble'];});
    await page.keyboard.press('y');
    expect(await page.evaluate(() => [hc.view.mode?.id, hc.boardModes.tumble.cells(c).length])).toEqual(['tumble', 1]);
    await page.keyboard.press('Escape');
    const at = await page.evaluate(() => [c.x + 2, c.y]);
    await page.mouse.click(...await cellOnPage(page, ...at));
    expect(await page.evaluate(() => [c.x, c.y, !!g.effectOn(c, 'exhausted')])).toEqual([...at, false]);
});

test('Distraction: one next to it is flanked for the others, a shooter too, and however they stand; not for it; Backstabber counts', async ({page}) => {
    expect(await both(page, 'distraction', () => {
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        const D = hc.hex.dirs, e = foe(1, 0), far = mine(4, 0, ['backstabber']), out = [],
            adj = by => g.flanking(e, {by}).adj;
        out.push(adj(far) + 0, adj(c) + 0, g.flankExtra(far, e), g.flankExtra(c, e));
        // (Another, side by side with it)
        const [x, y] = g.neighbors(e.x, e.y).find(([x, y]) => g.cellDist(c, {x, y}) === 1),
            near = mine(x - c.x, y - c.y);
        out.push(adj(near), adj(c), D.length);
        return out;
    })).toEqual([[0, 0, 0, 0, -6, -6, 6], [-5, 0, 1, 0, -10, -6, 6]]);
});

test('what they leave is saved: a keen edge, a corpse picked over, a shop\'s special, a wound treated twice, who was heard', async ({page}) => {
    await corpse(page);
    expect(await page.evaluate(() => {
        const it = Object.assign(g.makeItem('dagger'), {keen:true}), dead = corpseAt(1, 0, 'dagger');
        dead.picked = true;
        c.inventory.items = [it];
        g.addWound(c, 'slashing', 5);
        Object.assign(c.wounds.at(-1), {treated:true, retreated:true});
        c.heard = [3, 5];
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const d = g.getPlayerCore();
        return [d.inventory.items[0].keen, d.wounds.at(-1).retreated, d.heard, g.groundAt(d.x + 1, d.y).inventory.items[0].picked];
    })).toEqual([true, true, [3, 5], true]);
});
