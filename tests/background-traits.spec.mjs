/* global g, c, give, near */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  What the backgrounds' starting traits do (Maynard, 12-27: see Traits.js, what it can do
    that others can't), each one's own, and lent by whoever leads it (see Traits.traitsWith). */

/*  Your core alone on open ground, with no background. On window: g, c (your core),
    give(...ids), which makes those its traits, and near(x, y, traits), another of yours there
    with traits. */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore();
        c.backgrounds = [];
        c.traits = [];
        g.fixMaxHp(c, 100);
        c.ap = 200;
        g.gameMap.rules.apPool = '3';
        window.give = (...ids) => {c.traits = ids;};
        window.near = (x, y, traits = []) => {
            const p = g.addPiece('core', 'player', c.x + x, c.y + y);
            p.backgrounds = [];
            p.traits = traits;
            return p;
        };
    });
});

// What fn gives in the page without the trait, then with it
const both = async (page, id, fn) => {
    const out = [];
    for (const t of [[], [id]]) {
        out.push(await page.evaluate(([t, text]) => {
            give(...t);
            return new Function('return (' + text + ')();')();
        }, [t, fn.toString()]));
    }
    return out;
};

test('one lent to what it leads does the same for it, near enough; not twice', async ({page}) => {
    expect(await page.evaluate(() => {
        g.gameMap.rules.boonSize = '1';
        const p = near(1, 0), out = [], cost = () => g.takeCost(p), plain = cost();
        c.backgrounds = [{id:'urchin', picked:false}];
        hc.backgrounds.get('urchin').boon = hc.parseBoon({traits:['quick_hands']});
        out.push(cost() / plain);
        p.parentId = c.id;
        out.push(cost() / plain);
        p.traits = ['quick_hands'];
        out.push(cost() / plain);
        p.traits = [];
        p.x = 20;
        out.push(cost() / plain);
        return out;
    })).toEqual([1, 0.52, 0.52, 1]); // (0.25 points, half of it to the hundredth)
});

test('Quick Hands: handling things costs half; other things don\'t', async ({page}) => {
    const [was, now] = await both(page, 'quick_hands', () => [g.takeCost(c), g.dropCost(c), g.equipCostOf(c, g.makeItem('dagger'), null), g.actionCost(c)]);
    expect(now).toEqual([...was.slice(0, 3).map(n => Math.max(10, Math.round(n / 2))), was[3]]);
});

test('Bloodlust: killing an enemy gives back half a point, once the blow\'s paid for; hitting one doesn\'t', async ({page}) => {
    const blow = () => {
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        const out = [];
        g.addPiece('core', 'enemy', 9, 9);
        for (const hp of [100, 1]) {
            const e = g.addPiece('core', 'enemy', c.x + 1, c.y);
            g.fixMaxHp(e, hp);
            c.ap = 300;
            g.playerAttack(c, e.x, e.y);
            out.push(c.ap, g.pieces.has(e.id));
            if (g.pieces.has(e.id)) g.removePiece(e);
        }
        return out;
    };
    expect(await both(page, 'bloodlust', blow)).toEqual([[200, true, 200, false], [200, true, 250, false]]);
});

test('Healer\'s Touch: treating costs half, and heals 2 more', async ({page}) => {
    const [was, now] = await both(page, 'healers_touch', () => {
        g.trainSkill(c, 'first_aid');
        c.wounds = [];
        g.setHp(c, 100);
        g.addWound(c, 'slashing', 20);
        Object.assign(g.gameMap.rules, {skillCheckMin:100, skillCheckMax:100});
        g.giveItem(c, g.makeItem('bandage'));
        const out = [g.treatHeal(c, 'bandage', 'slashing')];
        c.ap = 60;
        out.push(g.canTreat(c, c));
        c.ap = 300;
        out.push(g.playerTreat(c, c, 'bandage', c.wounds[0].id), c.ap);
        return out;
    });
    expect(was.slice(1)).toEqual([false, true, 200]);
    expect(now).toEqual([was[0].map(n => n + 2), true, true, 250]);
});

test('Shield-bearer: those of yours next to it get half its shield\'s armor and defense; not itself, nor further off, nor enemies', async ({page}) => {
    expect(await page.evaluate(() => {
        g.gameMap.rules.wornDefenseBonus = '7';
        const p = near(1, 0), far = near(3, 0), e = g.addPiece('core', 'enemy', c.x - 1, c.y), out = [],
            all = () => [c, p, far, e].map(q => [g.armorFor(q, 'slashing'), g.defenseOf(q)]), was = all(),
            more = () => all().map(([a, d], i) => [a - was[i][0], d - was[i][1]]);
        give('shield_bearer');
        out.push(more());
        const it = g.makeItem('wooden_shield');
        c.inventory.items.push(it);
        g.gameMap.rules.misfitPenalty = '0';
        g.equipAll(c);
        const [, ...others] = more();
        out.push(others);
        return out;
    })).toEqual([[[0, 0], [0, 0], [0, 0], [0, 0]], [[1, 3], [0, 0], [0, 0]]]);
});

test('Clear Shot: a piece in the way doesn\'t spoil a throw', async ({page}) => {
    const throwAt = () => {
        for (const p of g.pieces.values()) if (p !== c) g.removePiece(p);
        const e = g.addPiece('core', 'enemy', c.x + 2, c.y), it = c.inventory.items.find(i => i.kind === 'dart') ?? g.makeItem('dart', 5);
        if (!c.inventory.items.includes(it)) c.inventory.items.push(it);
        const clear = g.attackOption(c, e, it).adj;
        near(1, 0);
        return g.attackOption(c, e, it).adj - clear;
    };
    expect(await both(page, 'clear_shot', throwAt)).toEqual([-2, 0]);
});

test('Good Care: what it has wears half as often', async ({page}) => {
    const [was, now] = await both(page, 'good_care', () => {
        g.gameMap.rules.wearChance = '80';
        let n = 0;
        for (let i = 0; i < 400; i++) {
            const it = g.makeItem('dagger');
            it.id = 5000 + i;
            if (g.wear(c, it) > 0) n++;
        }
        return n / 4;
    });
    expect(Math.abs(was - 80)).toBeLessThan(8);
    expect(Math.abs(now - 40)).toBeLessThan(8);
});

test('Hardy: thirst and hunger go down a quarter slower, fatigue as ever', async ({page}) => {
    const [was, now] = await both(page, 'hardy', () => {
        const ticks = {}, tick = g.tickNeed;
        g.tickNeed = (p, n, d) => {ticks[n] = (ticks[n] ?? 0) + d;};
        g.needsSpend(c, 100);
        g.tickNeeds();
        g.tickNeed = tick;
        return ticks;
    });
    expect(now.thirst).toBeCloseTo(was.thirst * 0.75, 6);
    expect(now.hunger).toBeCloseTo(was.hunger * 0.75, 6);
    expect(now.fatigue).toBe(was.fatigue);
    expect(was.thirst).toBeLessThan(0);
});

test('Sea Legs: it never slips, nor does the wind push it', async ({page}) => {
    expect(await both(page, 'sea_legs', () => {
        g.gameMap.rules.slipChance = '100';
        g.slipAt = () => 1;
        const out = [g.slipChanceAt(c, 1, 0), !!g.windWay(c, 0, 5, true)];
        delete g.slipAt;
        return out;
    })).toEqual([[100, true], [0, false]]);
});

test('Juggler: throwing a dart costs half an action, a spear a whole one; with half left, its turn goes on', async ({page}) => {
    expect(await both(page, 'juggler', () => {
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        g.addPiece('core', 'enemy', c.x + 2, c.y);
        c.inventory.items = [g.makeItem('dart', 5), g.makeItem('spear')];
        const [dart, spear] = c.inventory.items, out = [g.throwCost(c, dart), g.throwCost(c, spear)];
        c.ap = 50;
        out.push(g.attackTargets(c, dart).length > 0, g.canThrowSmall(c), g.keepsTurn());
        return out;
    })).toEqual([[100, 100, false, false, false], [50, 100, true, true, true]]);
});

test('Silver Tongue: people think 2 better of it', async ({page}) => {
    expect(await both(page, 'silver_tongue', () => g.attitudeOf(c, {level:c.level, attitude:-1})))
        .toEqual([{attitude:-1, why:[['past', -1]]}, {attitude:1, why:[['past', -1], ['trait', 2]]}]);
});

test('Strong Back: it can carry a quarter more', async ({page}) => {
    const [was, now] = await both(page, 'strong_back', () => {
        const {weight, volume} = g.inventoryLimits(c);
        return [weight, volume];
    });
    expect(now).toEqual(was.map(n => n * 1.25));
});

test('Armor Breaker: 2 more penetration, struck or thrown, not shot', async ({page}) => {
    const [was, now] = await both(page, 'armor_breaker', () => [
        g.penetrationFor(c, null, 'slashing'), g.penetrationFor(c, {kind:'thrown', item:g.makeItem('dart')}, 'piercing'),
        g.penetrationFor(c, {kind:'ranged', ammo:{item:g.makeItem('arrow')}}, 'piercing')
    ]);
    expect(now).toEqual([was[0] + 2, was[1] + 2, was[2]]);
});

test('Breaker: twice the damage to a wall or a door, not to a piece', async ({page}) => {
    const [was, now] = await both(page, 'breaker', () => {
        c.stats.str = 18;
        const e = g.piecesOf('enemy')[0] ?? g.addPiece('core', 'enemy', c.x + 1, c.y);
        return [g.rangeThrough(c, null, g.guardOf(0, c, null, {solid:true})), g.rangeThrough(c, null, g.guardOf(0, c, null, {fixture:true})), g.damageAgainst(c, e)];
    });
    expect(now).toEqual([was[0].map(n => 2 * n), was[1].map(n => 2 * n), was[2]]);
    expect(was[0][1]).toBeGreaterThan(0);
});

test('Woodsman: loose stone costs it no more than plain ground', async ({page}) => {
    expect(await both(page, 'woodsman', () => {
        g.gameMap.terrain.set(g.key(c.x + 1, c.y), g.makeGround(c.x + 1, c.y, 'loose_stone'));
        const cost = dx => g.moveCost(c, {moves:[[c.id, c.x + dx, c.y]]});
        return [cost(1) > cost(-1), cost(1) === cost(-1)];
    })).toEqual([[true, false], [false, true]]);
});

test('Brawler: a critical hit with its fists knocks what it hit down; one with a weapon doesn\'t', async ({page}) => {
    const hit = () => {
        g.gameMap.rules.critChance = '100';
        const out = [], unarmed = g.attackSkill;
        for (const skill of ['unarmed', 'clubs']) {
            for (const e of g.piecesOf('enemy')) g.removePiece(e);
            const e = g.addPiece('core', 'enemy', c.x + 1, c.y);
            g.fixMaxHp(e, 1000);
            g.attackSkill = () => skill;
            g.strike(c, e, null);
            out.push(g.isProne(e));
        }
        g.attackSkill = unarmed;
        return out;
    };
    expect(await both(page, 'brawler', hit)).toEqual([[false, false], [true, false]]);
});

// ---- What's bought after them ----

test('Cleave: killing one in melee, it strikes the weakest other next to it for nothing, once; not one that hasn\'t noticed it', async ({page}) => {
    const kill = () => {
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        const foe = (i, hp) => {
                const [dx, dy] = hc.hex.dirs[i], e = g.addPiece('core', 'enemy', c.x + dx, c.y + dy);
                g.fixMaxHp(e, hp);
                return e;
            }, es = [foe(0, 1), foe(1, 1000), foe(2, 1), foe(3, 1)];
        g.setUnaware([es[3]], 'post');
        es[3].band = 99;
        c.ap = 300;
        g.playerAttack(c, es[0].x, es[0].y);
        return [es.map(e => g.pieces.has(e.id)), g.hpOf(es[1]), c.ap];
    };
    expect(await both(page, 'cleave', kill)).toEqual([[[false, true, true, true], 1000, 200], [[false, true, false, true], 1000, 200]]);
});

test('Relentless: with Bloodlust, a kill gives back a whole point', async ({page}) => {
    expect(await page.evaluate(() => {
        give('bloodlust', 'relentless');
        const e = g.addPiece('core', 'enemy', c.x + 1, c.y);
        g.fixMaxHp(e, 1);
        c.ap = 150;
        g.playerAttack(c, e.x, e.y);
        return c.ap;
    })).toBe(150);
});

test('Bloodlust, Relentless and Cleave work once a turn each: points back for the first kill only, one free strike; and again the next turn', async ({page}) => {
    expect(await page.evaluate(() => {
        give('bloodlust', 'cleave', 'relentless');
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        g.addPiece('core', 'enemy', c.x + 9, c.y); // (one far off, so there's always an enemy)
        const ring = () => hc.hex.dirs.map(([dx, dy]) => {
                const e = g.pieceAt(c.x + dx, c.y + dy) ?? g.addPiece('core', 'enemy', c.x + dx, c.y + dy);
                g.fixMaxHp(e, 1);
                return e;
            }),
            blow = es => {
                const e = es.find(q => g.pieces.has(q.id));
                g.playerAttack(c, e.x, e.y);
                return [es.filter(q => g.pieces.has(q.id)).length, c.ap];
            },
            out = [];
        for (let i = 0; i < 2; i++) {
            const es = ring();
            c.ap = 300;
            out.push(blow(es), blow(es));
            g.turn++;
        }
        // A kill with nobody else next to it doesn't use up the turn's free strike
        const [a, b, d] = ring();
        for (const e of g.piecesOf('enemy')) if (e !== a && g.cellDist(e, c) === 1) g.removePiece(e);
        c.ap = 300;
        g.playerAttack(c, a.x, a.y);
        const two = [b, d].map(({x, y}) => g.addPiece('core', 'enemy', x, y));
        for (const e of two) g.fixMaxHp(e, 1);
        g.playerAttack(c, two[0].x, two[0].y);
        out.push(two.some(e => g.pieces.has(e.id)));
        return out;
    })).toEqual([[4, 300], [3, 200], [4, 300], [3, 200], false]);
});

test('Hold the Line: it can\'t be flanked with one of its side next to it, nor struck as if it were', async ({page}) => {
    expect(await both(page, 'hold_the_line', () => {
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        const D = hc.hex.dirs, a = g.addPiece('core', 'enemy', c.x + D[0][0], c.y + D[0][1]);
        g.addPiece('core', 'enemy', c.x + D[3][0], c.y + D[3][1]);
        const out = [g.flanking(c).adj];
        near(D[1][0], D[1][1]);
        out.push(g.flanking(c).adj, g.isFlanking(a, c));
        return out;
    })).toEqual([[-10, -10, true], [-10, 0, false]]);
});

test('Inspire: rallying rallies those next to it that are hurt, whether or not they could', async ({page}) => {
    const rally = () => {
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        c.effects = [];
        delete c.rallied;
        c.traits = [...c.traits, 'rally'];
        c.ap = 300;
        g.setHp(c, 50);
        const ps = [near(1, 0), near(0, 1), near(3, 0)];
        for (const p of ps) g.fixMaxHp(p, 10, 5);
        g.setHp(ps[1], 10);
        g.playerRally(c);
        return [c, ...ps].map(p => !!g.effectOn(p, 'rallying'));
    };
    expect(await both(page, 'inspire', rally)).toEqual([[true, false, false, false], [true, true, false, false]]);
});

test('Long Shot: range takes half as much off its aim', async ({page}) => {
    expect(await both(page, 'long_shot', () => [1, 2, 4].map(n => g.attackKit(c).rangePenalty(n) + 0))).toEqual([[0, -2, -6], [0, -1, -3]]);
});

test('Pin Down: a critical shot pins what it hits through the enemies\' turn: it can\'t move, but strikes; not a blow, nor a plain hit', async ({page}) => {
    expect(await page.evaluate(() => {
        give('pin_down');
        const out = [], shot = {kind:'ranged', dist:2, adj:0, ammo:{item:g.makeItem('arrow'), holder:c}}, spend = g.spendMissile;
        g.spendMissile = () => {};
        const foe = (x, y) => {
            const e = g.addPiece('core', 'enemy', c.x + x, c.y + y);
            g.fixMaxHp(e, 1000);
            e.ap = 200;
            return e;
        };
        const hit = (e, attack, crit) => {
            g.gameMap.rules.critChance = crit;
            g.strike(c, e, attack);
            return g.isPinned(e);
        };
        const a = foe(2, 0);
        out.push(hit(a, shot, '0'), hit(a, null, '100'), hit(a, shot, '100'), g.legalMoves(a).length);
        const at = [a.x, a.y], b = foe(1, 0);
        hit(b, shot, '100');
        const was = g.combatLog.length;
        g.endPlayerTurn();
        out.push(a.x === at[0] && a.y === at[1], g.combatLog.slice(was).some(e => e.kind === 'hit' || e.kind === 'soak' || e.kind === 'miss'), g.isPinned(a));
        g.endPlayerTurn();
        out.push(a.x === at[0] && a.y === at[1]);
        g.spendMissile = spend;
        return out;
    })).toEqual([false, false, true, 0, true, true, false, false]);
});

test('Bodyguard: it takes a blow meant for one next to it a quarter of the time; not lying down, nor nearly dead', async ({page}) => {
    const r = await page.evaluate(() => {
        give();
        const q = near(1, 0, ['bodyguard']), e = g.addPiece('core', 'enemy', c.x, c.y + 1), took = () => {
            let n = 0;
            for (let i = 0; i < 400; i++) if (g.guardedBy(e, c) === q) n++;
            return n / 4;
        };
        g.fixMaxHp(q, 100);
        const out = [took()];
        g.gameMap.rules.hitMin = 100;
        q.traits = [];
        c.traits = [];
        q.traits = ['bodyguard'];
        g.traitSum = (was => (p, f) => f === 'guards' && p === q ? 100 : was.call(g, p, f))(g.traitSum);
        const hp = [g.hpOf(c), g.hpOf(q)];
        g.strike(e, c, null);
        out.push(g.hpOf(c) === hp[0], g.hpOf(q) < hp[1]);
        g.goProne(q);
        out.push(took());
        g.standUp(q);
        g.setHp(q, 20);
        out.push(took());
        return out;
    });
    expect(Math.abs(r[0] - 25)).toBeLessThan(8);
    expect(r.slice(1)).toEqual([true, true, 0, 0]);
});

test('Commander: its boons reach 2 hexes further', async ({page}) => {
    const [was, now] = await both(page, 'commander', () => g.boonRange(c));
    expect(now).toBe(was + 2);
});

test('Iron Fists: unarmed, it hits for 2 to 6; with a weapon, as the weapon does', async ({page}) => {
    const [was, now] = await both(page, 'iron_fists', () => {
        c.inventory.items = [];
        const bare = g.attackDamage(c, null)[0];
        c.inventory.items.push(g.makeItem('short_sword'));
        g.equipAll(c);
        const armed = g.attackDamage(c, null)[0];
        c.inventory.items = [];
        return [bare, armed];
    });
    expect(now).toEqual([{bludgeoning:[2, 6]}, was[1]]);
    expect(was[0].bludgeoning[1]).toBeLessThan(6);
});

test('Throw Down: what its fists hit goes back a hex, unless it stands firm', async ({page}) => {
    const shove = () => [0, 100].map(firm => {
        for (const e of g.piecesOf('enemy')) g.removePiece(e);
        Object.assign(g.gameMap.rules, {knockResist:String(firm), knockBack:'cells', knockProne:'0'});
        const e = g.addPiece('core', 'enemy', c.x + 1, c.y);
        g.fixMaxHp(e, 1000);
        g.strike(c, e, null);
        return g.cellDist(c, e);
    });
    expect(await both(page, 'throw_down', shove)).toEqual([[1, 1], [2, 1]]);
});
