/* global give, foe, opt */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain, putFixture, cellOnPage, T, TEST_RULES} from './helpers.mjs';

/*  Reach, throws and shots (see Attacks.js), for your pieces. The core is at (0, 0), with
    nothing else on the board; enemies go along +x, where the line of fire is the cells
    between. Each test gives the core what it needs, and the rules at the test rules'. */
const setUp = async page => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(rules => {
        const g = hc.app.game;
        for (const id of ['thrownAccuracy', 'rangedAccuracy', 'meleeAccuracy', 'thrownDamageBonus', 'rangedDamageBonus',
            'throwIncrements', 'rangePenalty', 'pieceInLine', 'ammoBreak']) {
            g.gameMap.rules[id] = rules[id];
        }
        g.gameMap.rules.hitMin = '0';
        g.gameMap.rules.hitMax = '100';
        g.gameMap.rules.apPool = '100';
        const c = g.getPlayerCore();
        c.ap = g.apMax(c);
        // (Enough to equip a spear and a bow: see Equipment.statMisfit)
        c.stats.str = 11;
        c.stats.dex = 12;
        // (Gives the core n of kind, equipped in slot if given; returns it)
        window.give = (kind, count = 1, slot = null) => {
            const it = g.makeItem(kind, count);
            g.addItem(c, it, true);
            if (slot) g._equipIn(c, it, slot);
            return it;
        };
        window.foe = x => g.addPiece('core', 'enemy', x, 0, null, 'creeper');
        // (How the core would attack e: throwing, an item it throws)
        window.opt = (e, throwing) => {
            const o = g.attackOption(c, e, throwing);
            return o && [o.kind, o.adj];
        };
    }, TEST_RULES);
};

test('reach: a pike from 2 to 3 hexes, at -6 next to it; a greatsword at 1 or 2; not past a solid', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {};
        give('pike', 1, 'weapon');
        out.pike = [1, 2, 3, 4].map(x => {
            const e = foe(x), o = opt(e);
            g.removePiece(e);
            return o;
        });
        give('greatsword', 1, 'weapon');
        out.sword = [1, 2, 3].map(x => {
            const e = foe(x), o = opt(e);
            g.removePiece(e);
            return o;
        });
        // A piece in the way: -2
        const near = foe(1), far = foe(2);
        out.past = opt(far);
        out.targets = g.attackTargets(g.getPlayerCore()).map(t => [t.x, t.y, t.attack?.kind ?? null]);
        g.removePiece(near);
        return out;
    });
    expect(r.pike).toEqual([['melee', -6], ['melee', 0], ['melee', 0], null]);
    expect(r.sword).toEqual([['melee', 0], ['melee', 0], null]);
    expect(r.past).toEqual(['melee', -2]);
    expect(r.targets).toEqual([[1, 0, 'melee'], [2, 0, 'melee']]);
    await putTerrain(page, 1, 0, 'wall', 'stone_wall');
    expect(await page.evaluate(() => opt(hc.app.game.pieceAt(2, 0)))).toBe(null);
});

test('a weapon reaching past the cells next to you, crowded (next to something at least half your height), loses a quarter of its accuracy, at least 1', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = foe(2), key = g.key(0, -1),
            spear = give('spear', 1, 'weapon');
        g.gameMap.rules.reachCrowdingPenalty = 'Math.min(-1, -Math.ceil(Math.abs(skill * 0.25)))';
        const acc = g.accuracyOf(c),
            // (What it loses, attacking e, with what's north-west of it; and how its chance changes)
            loses = (attack = null) => g.reachCrowdingAdj(c, c.x, c.y, attack, acc),
            put = (t, f = null) => {
                g.gameMap.terrain.delete(key);
                g.gameMap.fixtures.delete(key);
                if (t) g.gameMap.terrain.set(key, t);
                if (f) g.gameMap.fixtures.set(key, {...g.makeFixture(0, -1, f), revealedAt:g.turn, shown:true});
            },
            out = {acc, spear:g.equippedIn(c, 'weapon') === spear, open:[loses(), g.hitChance(c, e)]};
        put(g.makeWall(0, -1, 'stone_wall'));
        out.wall = [loses(), g.hitChance(c, e)];
        // (A ledge: Tess is 1.7 m, so 0.9 m up crowds her, 0.8 m doesn't)
        out.ledge = [9, 8].map(top => {
            put(g.makeTerrain(0, -1, {top}));
            return loses();
        });
        // (Fixtures by their height (the tests' have none): a chest 0.6 m, a barricade 1.2 m)
        hc.fixtures.get('chest').height = 0.6;
        hc.fixtures.get('barricade').height = 1.2;
        out.fixtures = ['chest', 'barricade'].map(f => {
            put(null, f);
            return loses();
        });
        // (Of what skill it has: a quarter, rounded up, at least 1, below 0 too)
        out.skills = [2, 9, -6].map(skill => g.reachCrowdingAdj(c, c.x, c.y, null, skill));
        // (Crowded: thrown, nothing lost; a pike, as a spear; a dagger, nothing)
        out.thrown = loses({kind:'thrown'});
        give('pike', 1, 'weapon');
        out.pike = [g.equippedIn(c, 'weapon')?.kind, loses()];
        give('dagger', 1, 'weapon');
        out.dagger = [g.equippedIn(c, 'weapon')?.kind, loses()];
        return out;
    });
    const lose = -Math.max(1, Math.ceil(Math.abs(r.acc * 0.25)));
    expect(r.open[0]).toBe(0);
    expect(r.wall[0]).toBe(lose);
    // (The tests' hitChance: 3 a point of accuracy)
    expect(r.wall[1]).toBe(r.open[1] + 3 * lose);
    expect(r.ledge).toEqual([lose, 0]);
    expect(r.fixtures).toEqual([0, lose]);
    expect(r.thrown).toBe(0);
    expect(r.spear).toBe(true);
    expect(r.pike).toEqual(['pike', lose]);
    expect(r.dagger).toEqual(['dagger', 0]);
    expect(r.skills).toEqual([-1, -3, -2]);
});

test('throwing (T): what it carries, as far as its increment times throwIncrements, less each increment', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            darts = give('dart', 5),
            out = {slot:[g.slotOf(darts) ?? null, g.equipProblem(c, darts.id)], incs:g.throwIncrements(c)};
        out.range = [1, 2, 3, 4, 5, 6].map(x => {
            const e = foe(x), o = opt(e, darts);
            g.removePiece(e);
            return o;
        });
        // Thrown at a creeper 3 off: one goes, and lands there; the core spent an action
        const e = foe(3);
        g.fixMaxHp(e, 1000);
        const ap = c.ap;
        out.weapon = opt(e);                     // (not without throwing: its fists don't reach)
        g.combatRoll = () => 0;                  // (a hit: a miss lands astray, see Attacks.landingOf)
        out.thrown = g.playerAttack(c, 3, 0, darts);
        out.after = [darts.count, g.groundAt(3, 0)?.inventory.items.map(it => [it.kind, it.count]), c.ap < ap];
        return out;
    });
    // (Darts can only be held: Maynard, 12-15)
    expect(r.slot).toEqual([null, '']);
    expect(r.incs).toBe(2);          // str 11: floor(11 / 4)
    // Increment 2, twice: -2 for each past the first; next to it, its close (-2)
    expect(r.range).toEqual([['thrown', -2], ['thrown', 0], ['thrown', -2], ['thrown', -2], null, null]);
    expect(r.weapon).toBe(null);
    expect(r.after).toEqual([4, [['dart', 1]], true]);
});

test('throwing its weapon (a spear): it goes, unequipped; what it can throw, and not', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            spear = give('spear', 1, 'weapon'), sword = give('greatsword'), darts = give('dart', 2);
        out.throwables = g.throwables(c).map(it => it.kind);
        const e = foe(3);
        g.fixMaxHp(e, 1000);
        out.choice = [opt(e), opt(e, spear), opt(e, sword)];
        out.can = [g.throwables(c).includes(spear), g.attackTargets(c, spear).filter(t => t.target).map(t => [t.x, t.attack.kind])];
        out.thrown = g.playerAttack(c, 3, 0, spear);
        out.after = [c.inventory.items.includes(spear), !!spear.equipped, g.equippedIn(c, 'weapon') ?? null, darts.count];
        return out;
    });
    expect(r.throwables).toEqual(['spear', 'dart']);
    expect(r.choice).toEqual([null, ['thrown', -2], null]);
    expect(r.can).toEqual([true, [[3, 'thrown']]]);
    expect(r.thrown).toBe(true);
    expect(r.after).toEqual([false, false, null, 2]);
});

test('shooting: ammo from anywhere it carries, its own damage, landing by the target unless it breaks', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        give('short_bow', 1, 'weapon');
        const e = foe(8);
        g.fixMaxHp(e, 1000);
        out.none = opt(e);
        const quiver = give('quiver'), arrows = g.makeItem('arrow', 3);
        g.addItem(quiver, arrows);
        out.some = opt(e);
        out.next = opt(foe(1));
        out.damage = [g.damageRange(c, g.attackOption(c, e)), g.statRule('rangedDamageBonus', c)];
        g.gameMap.rules.ammoBreak = '0';
        g.playerAttack(c, 8, 0);
        g.gameMap.rules.ammoBreak = '100';
        g.playerAttack(c, 8, 0);
        out.after = [arrows.count, g.groundAt(8, 0)?.inventory.items.map(it => it.kind + ':' + it.count)];
        return out;
    });
    expect(r.none).toBe(null);
    expect(r.some).toEqual(['ranged', -2]);     // 8 off: the second increment of 6
    expect(r.next).toEqual(['melee', 0]);       // (next to it: its fists)
    expect(r.damage).toEqual([[2, 7], 1]);      // the arrow's, and dex 12's bonus
    expect(r.after).toEqual([1, ['arrow:1']]);
});

test('the line of fire: each piece in the way -2, and a fixture\'s cover', async ({page}) => {
    await setUp(page);
    await putFixture(page, 2, 0, 'table');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        const darts = give('dart', 5);
        foe(1);
        const e = foe(4);
        return [g.lineOfFire(c, e), opt(e, darts)];
    });
    expect(r).toEqual([{pieces:1, cover:4}, ['thrown', -2 - 2 - 4]]);
});

test('two-handed weapons: equipping one takes off what\'s in the offhand, and the other way round', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            shield = give('wooden_shield', 1, 'offhand'), bow = give('short_bow'), strap = give('carrying_strap');
        // (Somewhere to put what comes off: Maynard, 12-15; too bulky for a pack, 12-29)
        g._equipIn(c, strap);
        const kinds = () => g.equipment(c).map(it => it.kind).filter(k => k !== 'carrying_strap');
        g.playerEquip(c, bow.id);
        const one = [kinds(), g.findItem(c, shield.id).holder === strap];
        g.playerEquip(c, shield.id);
        return [one, kinds(), g.findItem(c, bow.id).holder === strap];
    });
    expect(r).toEqual([[['short_bow'], true], ['wooden_shield'], true]);
});

test('T: a menu of what it can throw (none for one thing), then a click throws', async ({page}) => {
    await setUp(page);
    const ids = await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
        const e = foe(3);
        g.fixMaxHp(e, 1000);
        g.gameMap.enemyAI.takeTurn = () => {};
        g.combatRoll = () => 0;     // (hits: a miss lands astray, see Attacks.landingOf)
        return {spear:give('spear').id, darts:give('dart', 2).id};
    });
    const mode = () => page.evaluate(() => [hc.view.mode?.id === 'attack', hc.view.mode?.throwingId ?? null, hc.view.mode?.id === 'throwChoice']);
    await page.keyboard.press('t');
    expect(await mode()).toEqual([false, null, true]);
    await page.getByText('2 darts', {exact:true}).click();
    expect(await mode()).toEqual([true, ids.darts, false]);
    await expect(page.getByText('2 darts', {exact:true})).toHaveCount(0); // (the menu gone from over the board)
    const [x, y] = await cellOnPage(page, 3, 0);
    await page.mouse.move(x, y);
    const odds = await page.evaluate(id => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.pieceAt(3, 0),
            a = g.attackOption(c, e, c.inventory.items.find(it => it.id === id));
        return [g.hitChance(c, e, {attack:a}), g.damageAgainst(c, e, a).join('–')];
    }, ids.darts);
    await expect(page.getByText(T('status-attack-thrown', T('status-chance', odds[0]), odds[1], 3))).toBeVisible();
    await page.mouse.click(x, y);
    expect(await mode()).toEqual([false, null, false]);
    expect(await page.evaluate(() => hc.app.game.groundAt(3, 0)?.inventory.items.map(it => it.kind))).toEqual(['dart']);
    // With just one thing to throw (the spear, the last dart dropped), straight to throwing it; Esc cancels
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.removeKind(c, 'dart', Infinity);
        c.ap = g.apMax(c);
    });
    await page.keyboard.press('t');
    expect(await mode()).toEqual([true, ids.spear, false]);
    await page.keyboard.press('Escape');
    expect(await mode()).toEqual([false, null, false]);
});

test('the range the board shows: a shot\'s increments, else a reach past 1; throwing, the throw\'s', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            bands = force => {
                const range = g.rangeBands(c, force);
                return range && [range.kind, range.close, range.bands.map(b => [b.from, b.to])];
            };
        out.fists = bands();
        const darts = give('dart', 5);
        out.darts = [bands(), bands(darts)];     // (increment 2, twice: str 11)
        const pike = give('pike', 1, 'weapon');
        out.pike = [bands(), bands(darts)];
        g.unequip(pike);
        give('spear', 1, 'weapon');
        out.spear = bands();
        give('short_bow', 1, 'weapon');
        out.noAmmo = bands();                    // (its fists)
        give('arrow', 3);
        out.bow = bands();
        // Drawn without trouble, in attack mode and out of it
        hc.view.mode = {id:'attack'};
        hc.view.render(performance.now());
        hc.view.mode = {id:'attack', throwingId:darts.id};
        hc.view.render(performance.now());
        hc.view.mode = null;
        hc.view.render(performance.now());
        return out;
    });
    expect(r.fists).toBe(null);
    expect(r.darts).toEqual([null, ['thrown', {to:1, blocked:false}, [[2, 2], [3, 4]]]]);
    expect(r.pike).toEqual([
        ['melee', {to:1, blocked:false}, [[2, 3]]], ['thrown', {to:1, blocked:false}, [[2, 2], [3, 4]]]
    ]);
    expect(r.spear).toEqual(['melee', null, [[1, 2]]]);
    expect(r.noAmmo).toBe(null);
    expect(r.bow).toEqual(['ranged', {to:1, blocked:true}, [[2, 6], [7, 12], [13, 18], [19, 24], [25, 30]]]);
});

test('T with nothing to throw says so; with nothing in range, it still shows the range', async ({page}) => {
    await setUp(page);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        g.gameMap.enemyAI.takeTurn = () => {};
    });
    await page.keyboard.press('t');
    await expect(page.getByText(T('throw-nothing'))).toBeVisible();
    const id = await page.evaluate(() => give('dart', 2).id);
    await page.keyboard.press('t');
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return [hc.view.mode?.id === 'attack', hc.view.mode?.throwingId ?? null,
            g.attackTargets(g.getPlayerCore(), hc.view.throwing()).filter(t => t.target).length];
    })).toEqual([true, id, 0]);
});

test('solids and fixtures: a target anywhere in range, a hit roll against their defense, what\'s thrown landing short of a solid', async ({page}) => {
    await setUp(page);
    await putTerrain(page, 3, 0, 'wall', 'stone_wall');
    await putFixture(page, 0, 2, 'barricade');
    await putFixture(page, -1, 0, 'barricade');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {},
            darts = give('dart', 5), spear = give('spear'),
            at = (x, y, throwing) => g.attackTargets(c, throwing).find(t => t.x === x && t.y === y),
            wall = at(3, 0, darts), barricade = at(0, 2, spear), empty = at(2, -2, darts);
        out.found = [wall?.solid, barricade?.fixture, empty && empty.target];
        out.defense = [g.thingDefense(wall.target, true), g.thingDefense(barricade.target, false)];
        out.chance = [g.thingHitChance(c, wall.target, true, wall.attack),
            g.hitChance(c, wall.target, {attack:wall.attack, defense:0, flank:0})];
        out.harm = [g.couldHarm(c, wall), g.couldHarm(c, barricade)];
        // Hits: the barricade takes the spear's damage (darts couldn't harm it); the dart at
        // the wall lands short of it
        // (Each roll in turn: to hit, low, then damage, high)
        let n = 0;
        g.combatRoll = () => n++ % 2 ? 0.99 : 0;
        const hp = barricade.target.hp;
        g.playerAttack(c, 0, 2, spear);
        out.barricade = [barricade.target.hp < hp, g.countOf(g.groundAt(0, 2), 'spear')];
        n = 0;      // (a hit again: a miss lands astray, see Attacks.landingOf)
        g.playerAttack(c, 3, 0, darts);
        out.wall = [g.countOf(g.groundAt(2, 0), 'dart'), g.groundAt(3, 0) ?? null];
        // At nothing: it lands there
        g.playerAttack(c, 2, -2, darts);
        out.empty = g.countOf(g.groundAt(2, -2), 'dart');
        // A miss, next to it, with its fists: melee rolls to hit too
        g.combatRoll = () => 0.99;
        g.gameMap.rules.hitMax = '50';
        const f = g.gameMap.fixtures.get(g.key(-1, 0)), before = f.hp;
        out.miss = [g.playerAttack(c, -1, 0), f.hp === before];
        return out;
    });
    expect(r.found).toEqual([true, true, null]);
    expect(r.defense).toEqual([0, 2]);
    expect(r.chance[0]).toBe(r.chance[1]);
    expect(r.harm).toEqual([false, true]);
    expect(r.barricade).toEqual([true, 1]);
    expect(r.wall).toEqual([1, null]);
    expect(r.empty).toBe(1);
    expect(r.miss).toEqual([true, true]);
});

test('shooting at nothing lands the ammo there; what lands in a hole is lost', async ({page}) => {
    await setUp(page);
    await putTerrain(page, 0, 3, 'hole', 'pit');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            at = (x, y, throwing) => g.attackTargets(c, throwing).find(t => t.x === x && t.y === y) ?? null;
        give('short_bow', 1, 'weapon');
        const arrows = give('arrow', 3), darts = give('dart', 2), out = {};
        g.gameMap.rules.ammoBreak = '0';
        out.empty = [at(3, -3)?.attack.kind, at(1, 0)];    // (next to it, a bow can't: nothing to reach)
        g.playerAttack(c, 3, -3);
        out.shot = [arrows.count, g.countOf(g.groundAt(3, -3), 'arrow')];
        out.hole = at(0, 3, darts)?.attack.kind;
        g.playerAttack(c, 0, 3, darts);
        out.lost = [darts.count, g.groundAt(0, 3) ?? null];
        return out;
    });
    expect(r).toEqual({empty:['ranged', null], shot:[2, 1], hole:'thrown', lost:[1, null]});
});

test('Space in attack mode (or throwing) ends the turn and stays in it', async ({page}) => {
    await setUp(page);
    const id = await page.evaluate(() => {
        const g = hc.app.game;
        g.selectedId = g.playerCoreId;
        g.gameMap.enemyAI.takeTurn = () => {};
        return give('dart', 2).id;
    });
    const state = () => page.evaluate(() => [hc.app.game.turn, hc.view.mode?.id === 'attack', hc.view.mode?.throwingId ?? null]);
    const [turn] = await state();
    await page.keyboard.press('t');
    await page.keyboard.press(' ');
    await expect.poll(state).toEqual([turn + 1, true, id]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('f');
    await page.keyboard.press(' ');
    await expect.poll(state).toEqual([turn + 2, true, null]);
});

test('F in attack mode and T throwing leave it, as Esc does; T in attack mode throws, F throwing attacks', async ({page}) => {
    await setUp(page);
    const id = await page.evaluate(() => {
        hc.app.game.selectedId = hc.app.game.playerCoreId;
        return give('dart', 2).id;
    });
    const mode = () => page.evaluate(() => [hc.view.mode?.id === 'attack', hc.view.mode?.throwingId ?? null]);
    await page.keyboard.press('f');
    expect(await mode()).toEqual([true, null]);
    await page.keyboard.press('f');
    expect(await mode()).toEqual([false, null]);
    await page.keyboard.press('t');
    expect(await mode()).toEqual([true, id]);
    await page.keyboard.press('t');
    expect(await mode()).toEqual([false, null]);
    await page.keyboard.press('f');
    await page.keyboard.press('t');
    expect(await mode()).toEqual([true, id]);
    await page.keyboard.press('f');
    expect(await mode()).toEqual([true, null]);
});

test('T throws what\'s to hand in a quiver or a scabbard (Maynard, 12-26: picked, nothing came of it), and for more, what\'s in a pack', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), wear = kind => {
                const it = g.makeItem(kind);
                g.addItem(c, it, true);
                g.playerEquip(c, it.id);
                return it;
            },
            into = (holder, kind, n = 1) => g.addItem(holder, g.makeItem(kind, n), true);
        c.backgrounds = []; // (no Quick Hands, which make getting it out cheaper: see Traits.js)
        g.gameMap.rules.apPool = '100';
        g.combatRoll = () => 0;     // (hits: a miss lands astray, see Attacks.landingOf)
        g.gameMap.enemyAI.takeTurn = () => {};
        c.ap = 9000;
        c.inventory.items = [];
        const pack = wear('small_backpack'), quiver = wear('quiver'), scabbard = wear('small_scabbard');
        into(pack, 'dagger');
        into(quiver, 'dart', 2);
        into(scabbard, 'dagger');
        c.ap = 9000;    // (after what wearing them took)
        const e = g.addPiece('core', 'enemy', 2, 0);
        e.ap = 0;
        e.fixedHp = 100;
        g.updateMaxHp(e);
        g.setHp(e, 100);
        g.addEffect(e, 'exhausted', 50);
        g.selectedId = c.id;
        hc.app.centerOn(false);
        hc.view.draw();
    });
    const choices = page.getByRole('menuitem').filter({visible:true}),
        thrown = () => page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore();
            return ['dart', 'dagger'].map(k => g.countOf(c, k));
        }),
        throwing = () => page.evaluate(() => {
            const it = hc.view.throwing();
            return it && it.kind;
        }),
        // (What each throw took, in hundredths of a point)
        ap = n => page.evaluate(n => {
            const c = hc.app.game.getPlayerCore(), was = c.ap;
            if (n != null) c.ap = n;
            hc.view.draw();
            return was;
        }, n);
    await page.keyboard.press('t');
    await expect(choices).toHaveText([/dart/, /^[^(]*dagger[^(]*$/, /dagger.*\(packed\)/]);
    await choices.nth(1).click();
    await expect.poll(throwing).toBe('dagger');
    await expect(choices).toHaveCount(0); // (the menu gone from over it)
    await page.mouse.click(...await cellOnPage(page, 2, 0));
    await expect.poll(thrown).toEqual([2, 1]);
    expect(await ap()).toBe(8900);
    // (Thrown, the throwing ends)
    await expect.poll(throwing).toBe(null);
    await page.keyboard.press('t');
    await expect(choices).toHaveText([/dart/, /dagger.*\(packed\)/]);
    await choices.nth(0).click();
    await expect.poll(throwing).toBe('dart');
    await expect(choices).toHaveCount(0);
    await page.mouse.click(...await cellOnPage(page, 2, 0));
    await expect.poll(thrown).toEqual([1, 1]);
    expect(await ap()).toBe(8800);
    // The dagger in the pack takes half a point more: not with a point left
    await ap(140);
    await page.keyboard.press('t');
    await expect(choices.nth(1)).toHaveClass(/disabled/);
    await ap(150);
    await expect(choices.nth(1)).not.toHaveClass(/disabled/);
    await choices.nth(1).click();
    await expect.poll(throwing).toBe('dagger');
    await expect(choices).toHaveCount(0);
    // (Short of it once chosen, there's nowhere to throw it)
    await ap(140);
    await expect(page.getByText(T('status-throw-ap', 'dagger', '1.5'))).toBeVisible();
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        return g.attackTargets(g.getPlayerCore(), hc.view.throwing()).length;
    })).toBe(0);
    await ap(1000);
    await page.mouse.click(...await cellOnPage(page, 2, 0));
    await expect.poll(thrown).toEqual([1, 0]);
    expect(await ap()).toBe(850);
    // With only that to throw, straight on to where, or without the points, the menu
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory.items = c.inventory.items.filter(it => it.kind === 'small_backpack');
        g.addItem(c.inventory.items[0], g.makeItem('dagger'), true);
    });
    await ap(140);
    await page.keyboard.press('t');
    await expect(choices).toHaveCount(1);
    await expect(choices).toHaveClass(/disabled/);
    await page.keyboard.press('Escape');
    await expect(choices).toHaveCount(0);
    await ap(150);
    await page.keyboard.press('t');
    await expect.poll(throwing).toBe('dagger');
    // An enemy, or a follower fighting by itself, throws only what's to hand
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.pieceAt(2, 0),
            pack = c.inventory.items.find(it => it.kind === 'small_backpack');
        const mine = g.packedThrowables(c).map(it => it.kind);
        c.inventory.items = c.inventory.items.filter(it => it !== pack);
        e.inventory.items = [pack];
        return [mine, g.packedThrowables(e), g.throwables(e)];
    })).toEqual([['dagger'], [], []]);
});
