/* global P, put, foe, more */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, stayPut, openMenu, menuItem, T} from './helpers.mjs';

/*  Boons (see Boons.js): what a leader's backgrounds do for those it leads. */

const RULES = readData('rules.json5', {real:true}).rules, REAL = readData('entities.json5', {real:true});

/*  The boons these backgrounds had till 12-27, for the tests of what a boon can do besides
    lend a trait (the data's own only lend, but the denizen's and the adventurer's): with
    old:true for the core (see line). */
const OLD = {
    noble:{skills:{shields:1}}, hunter:{skills:{bows:1}}, pit_fighter:{skills:{unarmed:1}}, hermit:{hp:1}, scholar:{xp:5},
    acolyte:{skills:{first_aid:1}, untrained:true}
};

/*  Your core at (0, 0), and pieces linked in a line below it, each {bg: its backgrounds
    (none), cha (10)}, at (1, 0), (2, 0)... as humans of level 1; the
    data as it is. On window: P(i), the i-th of them (0, your core), and put(p, x, y). */
const line = async (page, core, ...rest) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await stayPut(page);
    await page.evaluate(([core, rest, old]) => {
        for (const [id, boon] of Object.entries(old)) hc.backgrounds.get(id).boon = hc.parseBoon(boon);
        const g = hc.app.game, ps = [g.getPlayerCore()], as = (p, {bg = [], cha = 10}) => {
            p.backgrounds = bg.map(id => ({id, picked:false}));
            p.stats.cha = cha;
        };
        for (const [i] of rest.entries()) ps.push(g.addPiece('core', 'player', i + 1, 0, ps[i].id));
        [core, ...rest].forEach((spec, i) => as(ps[i], spec));
        window.P = i => ps[i];
        window.put = (p, x, y) => {
            g.gameMap.board.delete(g.key(p.x, p.y));
            Object.assign(p, {x, y});
            g.gameMap.board.set(g.key(x, y), p.id);
            g.settleBoons();
        };
        g.recomputeRanks();
    }, [core, rest, core.old ? OLD : {}]);
};

test('every background does something for those it leads, as Maynard has them (12-25); a trait\'s boon is checked', async ({page}) => {
    await startGame(page);
    // (All but the scholar's, to come, lend the trait they start with)
    const own = Object.fromEntries(Object.entries(REAL.backgrounds).map(([id, b]) => [id, [b.traits ?? [], b.boon]])),
        lends = id => [[id], {traits:[id]}];
    expect(own).toEqual({
        denizen:[[], {damage:1}], adventurer:[[], {share:5}], scholar:[[], undefined],
        urchin:lends('quick_hands'), reaver:lends('bloodlust'), soldier:lends('rally'), acolyte:lends('healers_touch'), noble:lends('shield_bearer'),
        hunter:lends('clear_shot'), thief:lends('backstabber'), artisan:lends('good_care'), hermit:lends('hardy'), sailor:lends('sea_legs'),
        entertainer:lends('juggler'), merchant:lends('silver_tongue'), farmhand:lends('strong_back'), clan_smith:lends('armor_breaker'),
        miner:lends('breaker'), forest_warden:lends('woodsman'), pit_fighter:lends('brawler')
    });
    // (Each a root, dearer than what grows from it)
    for (const [[id]] of Object.values(own)) if (id) expect([id, REAL.traits[id].cost, REAL.traits[id].requires]).toEqual([id, 2, undefined]);
    expect(await page.evaluate(() => [
        {damage:1}, {skills:{bows:2}, untrained:true}, {luck:1}, {damage:-1}, {skills:{bows:'x'}}, 5,
        {traits:['a', 'b']}, {traits:'a'}, {traits:['-a']}
    ].map(b => {
        const m = hc.parseBoon(b);
        return m && Object.fromEntries(m);
    }))).toEqual([{damage:1}, {'skill:bows':2, 'use:bows':1}, null, null, null, null, {'trait:a':1, 'trait:b':1}, null, null]);
    // (The skills and traits they name are there)
    expect(await page.evaluate(() => hc.backgrounds.list().flatMap(b => [...b.boon ?? []].map(([k]) => k.split(':')).filter(([, id]) => id))
        .filter(([kind, id]) => !(kind === 'trait' ? hc.traits : hc.skills).get(id)))).toEqual([]);
});

test('every enemy\'s a denizen (Maynard, 12-25), and one that would pick it again just is', async ({page}) => {
    await startGame(page, {realData:true});
    expect(await page.evaluate(() => {
        const g = hc.app.game, out = [];
        for (const e of hc.enemies.list()) {
            for (let i = 0; i < 4; i++) {
                const p = g.probeOf ? {owner:'enemy', id:1000 + i, stats:{}} : null;
                p.backgrounds = g.fillSlots(g.backgroundSlots(e.backgrounds, e.species[0], false), [], hc.makeRng(i));
                const ids = g.backgroundIds(p);
                if (!ids.includes('denizen') || new Set(ids).size !== ids.length) out.push([e.id, ids]);
            }
        }
        return out;
    })).toEqual([]);
});

test('a boon\'s size and reach go by the leader\'s charisma, its reach by its rank too', async ({page}) => {
    await line(page, {});
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = P(0);
        return [3, 11, 12, 14, 18].map(cha => {
            c.stats.cha = cha;
            return [1, 2].map(rank => {
                c.rank = rank;
                return [g.boonSize(c), g.boonRange(c)];
            });
        });
    })).toEqual([[[1, 2], [1, 3]], [[1, 2], [1, 3]], [[2, 3], [2, 4]], [[3, 4], [3, 5]], [[5, 6], [5, 7]]]);
});

test('it reaches every one below, straight from the leader, not link by link; the best of one kind, different ones all; the top has none', async ({page}) => {
    // A noble (cha 16, 5 hexes), a noble and denizen (cha 10, 2 hexes) under it, and one under that
    await line(page, {old:true, bg:['noble'], cha:16}, {bg:['noble', 'denizen']}, {});
    const boons = () => page.evaluate(() => [0, 1, 2].map(i =>
        Object.fromEntries(hc.app.game.boonsHad(P(i)).map(b => [b.key, [b.n, b.from === P(0) ? 0 : 1]]))));
    expect(await boons()).toEqual([{}, {'skill:shields':[4, 0]}, {'skill:shields':[4, 0], damage:[1, 1]}]);
    // Out of its leader's range, but in that one's
    await page.evaluate(() => {
        put(P(1), 5, 0);
        put(P(2), 0, 3);
    });
    expect((await boons())[2]).toEqual({'skill:shields':[4, 0]});
    // Out of the top one's, but in its leader's: the lesser
    await page.evaluate(() => {
        put(P(1), 5, 0);
        put(P(2), 7, 0);
    });
    expect((await boons())[2]).toEqual({'skill:shields':[1, 1], damage:[1, 1]});
    // Out of both
    await page.evaluate(() => put(P(2), 9, 0));
    expect((await boons())[2]).toEqual({});
});

test('what they do: damage to any attack, a skill\'s level, its use untrained, and max HP, gone out of range without killing', async ({page}) => {
    await line(page, {old:true, bg:['denizen', 'pit_fighter', 'acolyte', 'hermit'], cha:14}, {});
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = P(1), out = {},
            look = () => ({damage:g.damageRange(p), dart:g.damageRange(p, {kind:'thrown', item:g.makeItem('dart'), dist:2, adj:0}),
                unarmed:g.skillLevel(p, 'unarmed'), hit:g.accuracyOf(p), aid:g.canUseSkill(p, 'first_aid'), max:g.maxHpOf(p), hp:g.hpOf(p)});
        out.near = look();
        g.damage(p, 4, null);
        out.hurt = g.hpOf(p);
        put(p, 9, 0);
        out.far = look();
        out.alive = g.pieces.has(p.id);
        put(p, 1, 0);
        out.back = look();
        return out;
    });
    const {near, far} = r;
    expect(near.damage).toEqual(far.damage.map(n => n + 3));
    expect(near.dart).toEqual(far.dart.map(n => n + 3));
    expect([near.unarmed - far.unarmed, near.hit - far.hit]).toEqual([3, 3]);
    expect([near.aid, far.aid]).toEqual([true, false]);
    // (2 HP, with clearBoard: 5 near it, 1 left of them, and out of range as little as can be)
    expect([near.max, near.hp, r.hurt, far.max]).toEqual([5, 5, 1, 2]);
    expect(r.alive).toBe(true);
    expect(far.hp).toBeGreaterThan(0);
    expect(far.hp).toBeLessThan(1);
    expect([r.back.max, r.back.hp]).toEqual([5, 1]);
});

test('XP: a scholar\'s followers earn more; each adventurer above gets its share, the earner losing none, no share of a share', async ({page}) => {
    await line(page, {old:true, bg:['adventurer'], cha:12}, {bg:['adventurer', 'scholar']}, {});
    const xp = async far => page.evaluate(far => {
        const g = hc.app.game;
        g.gameMap.rules.xpToLevel = '1000';
        g.gameMap.rules.xpMultiplierFavored = g.gameMap.rules.xpMultiplierUntrained = 1;
        if (far) put(P(0), -9, 0);
        for (let i = 0; i < 3; i++) P(i).xp = 0;
        g.awardXp(P(2), 1000);
        return [0, 1, 2].map(i => P(i).xp);
    }, far);
    // 10 XP, 5% more for the scholar's: 10.5. 5% of that for the scholar, 10% for the core (cha 12)
    expect(await xp(false)).toEqual([105, 53, 1050]);
    expect(await xp(true)).toEqual([0, 53, 1050]);
});

test('the enemies plan with them: a goblin strikes from where its leader\'s boon reaches it', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(rules => {
        const g = hc.app.game, c = g.getPlayerCore(), ai = g.gameMap.enemyAI;
        Object.assign(g.gameMap.rules, rules);
        g.fixMaxHp(c, 50);
        const lead = g.addPiece('core', 'enemy', 4, 0), kid = g.addPiece('core', 'enemy', 2, 0, lead.id);
        lead.backgrounds = [{id:'denizen', picked:false}];
        lead.stats.cha = 10;
        g.recomputeRanks();
        g.gameMap.rules.apPool = '3';
        lead.ap = 100;
        kid.ap = 200;
        const plan = ai.planSquad([lead, kid], 3, g.distanceField([c]), 0),
            // (Where each is when kid strikes)
            at = new Map([[lead.id, [4, 0]], [kid.id, [2, 0]]]);
        for (const a of plan) {
            if (a.attack) break;
            at.set(a.id, g.step(...at.get(a.id), a.dx, a.dy));
        }
        const [x, y] = at.get(kid.id), [lx, ly] = at.get(lead.id);
        return {strikes:plan.some(a => a.id === kid.id && a.attack), next:hc.hexDist({x, y}, c), led:hc.hexDist({x, y}, {x:lx, y:ly}) <= g.boonRange(lead)};
    }, {boonSize:RULES.boonSize, boonRange:RULES.boonRange});
    expect(r).toEqual({strikes:true, next:1, led:true});
});

test('links are drawn strong in range, faint out of it, and not at all far past it; the range round the selected leader', async ({page}) => {
    await line(page, {}, {});
    const drawn = x => page.evaluate(x => {
        const V = hc.view, ctx = V.ctx, fills = new Set(), strokes = new Set(), css = name => {
            const t = document.createElement('canvas').getContext('2d');
            t.fillStyle = getComputedStyle(document.documentElement).getPropertyValue(name).trim();
            return t.fillStyle;
        };
        put(P(1), x, 0);
        hc.app.game.selectedId = P(0).id;
        ctx.fill = function(...a) {
            fills.add(this.fillStyle);
            return CanvasRenderingContext2D.prototype.fill.apply(this, a);
        };
        ctx.stroke = function(...a) {
            strokes.add(this.strokeStyle);
            return CanvasRenderingContext2D.prototype.stroke.apply(this, a);
        };
        try {
            V.render(performance.now());
        } finally {
            delete ctx.fill;
            delete ctx.stroke;
        }
        return ['--sel-link', '--sel-link-faint'].map(c => fills.has(css(c))).concat(strokes.has(css('--range')));
    }, x);
    expect(await drawn(2)).toEqual([true, false, true]);
    expect(await drawn(3)).toEqual([false, true, true]);
    expect(await drawn(7)).toEqual([false, true, true]);
    expect(await drawn(8)).toEqual([false, false, true]);
});

test('the sheet says what it gives, how far, and what it has from whom; Attach and Detach are in the menu once you\'ve more than one piece', async ({page}) => {
    await line(page, {});
    await openMenu(page);
    await expect(menuItem(page, T('btn-swap'))).toBeVisible();
    await expect(menuItem(page, T('btn-detach'))).toBeHidden();
    await page.keyboard.press('Escape');
    await line(page, {old:true, bg:['noble', 'acolyte'], cha:14}, {bg:['hunter']});
    await page.evaluate(() => {
        P(0).name = 'Ana';
        hc.app.game.selectedId = P(1).id;
        hc.view.draw();
    });
    await openMenu(page);
    await expect(menuItem(page, T('btn-detach'))).toBeVisible();
    await page.keyboard.press('Escape');
    await page.keyboard.press('h');
    await expect(page.getByText('+1 Bows', {exact:true})).toBeVisible();
    await expect(page.getByText(T('sheet-boons-range-value', 2, 1), {exact:true})).toBeVisible();
    await expect(page.getByText('Ana: +3 Shields, +3 First Aid (untrained too)', {exact:true})).toBeVisible();
});

// Your core at (0, 0), its one below at (1, 0), and an enemy (no armor) at (0, 1), next to both
const addFoe = page => page.evaluate(() => {
    const e = hc.app.game.addPiece('core', 'enemy', 0, 1);
    Object.assign(e, {armor:{}, resistance:{}});
    window.foe = e;
    // What piece i's hits would do to it more than what it does to any
    window.more = i => {
        const g = hc.app.game, [lo, hi] = g.damageAgainst(P(i), foe), [a, b] = g.damageRange(P(i));
        return [lo - a, hi - b];
    };
});

test('a thief does 1 more damage to an enemy it\'s flanking, and so does one it leads, near enough: 1, whatever its charisma, and once', async ({page}) => {
    await line(page, {bg:['thief'], cha:18}, {bg:['soldier']});
    await addFoe(page);
    const both = () => page.evaluate(() => [0, 1].map(more));
    expect(await both()).toEqual([[1, 1], [1, 1]]);
    // In the odds shown, a hit rolled, and the odds worked out for the enemies' plans
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = P(1), [lo, hi] = g.damageRange(c),
            most = Math.max(...Array.from({length:60}, () => g.hitDamage(c, null, false, g.guardOf(foe, c)).total));
        return [most - hi, g.damageOdds(c, foe).length - g.damageOdds(c, foe, null, 0, 0).length, lo > 0];
    })).toEqual([1, 1, true]);
    // The one led a thief too: no more than 1
    await page.evaluate(() => {P(1).backgrounds = [{id:'thief', picked:false}];});
    expect(await both()).toEqual([[1, 1], [1, 1]]);
    // Not flanking (nobody else next to it), nor one further off
    await page.evaluate(() => {
        P(1).backgrounds = [{id:'soldier', picked:false}];
        put(P(1), 2, 0);
    });
    expect(await both()).toEqual([[0, 0], [0, 0]]);
    // (Two others flank it: the one off at (3, 0) doesn't)
    expect(await page.evaluate(() => {
        const g = hc.app.game;
        g.addPiece('core', 'player', 1, 0);
        return [0, 1].map(more);
    })).toEqual([[1, 1], [0, 0]]);
});

test('out of the thief\'s range, or not led by it, it has no more damage flanking', async ({page}) => {
    await line(page, {bg:['thief']}, {bg:['soldier']});
    await addFoe(page);
    expect(await page.evaluate(() => {
        const g = hc.app.game, out = [], helper = g.addPiece('core', 'player', -1, 1);
        // (At (1, 0) still, the enemy flanked by it and the helper; the thief 6 off)
        put(P(0), -5, 0);
        out.push(g.traitsWith(P(1), 'flankDamage').map(t => t.id), more(1));
        put(P(0), 0, 0);
        out.push(g.traitsWith(P(1), 'flankDamage').map(t => t.id), more(1));
        g.setParent?.(P(1), null);
        P(1).parentId = null;
        out.push(g.traitsWith(P(1), 'flankDamage').map(t => t.id), more(1), !!helper);
        return out;
    })).toEqual([[], [0, 0], ['backstabber'], [1, 1], [], [0, 0], true]);
});

test('the enemies plan with it: a strike\'s damage is worked out with 1 more for one with the trait that would be flanking', async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    // What each plan works out strikes on your core with: by whether they've the trait, and
    // whether there's another to flank it with
    expect(await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ai = g.gameMap.enemyAI, was = g.damageOdds, out = [];
        g.fixMaxHp(c, 50);
        for (const [traits, n] of [[[], 2], [['backstabber'], 1], [['backstabber'], 2]]) {
            const squad = [[1, 0], [-1, 0]].slice(0, n).map(([x, y]) => g.addPiece('core', 'enemy', x, y)), seen = new Set();
            for (const e of squad) Object.assign(e, {traits, ap:100});
            g.damageOdds = (...args) => {
                if (args[1] === c) seen.add(args[4]);
                return was.apply(g, args);
            };
            ai.planSquad(squad, 3, g.distanceField([c]), 0);
            delete g.damageOdds;
            for (const e of squad) g.removePiece(e);
            out.push(Math.max(...seen));
        }
        return out;
    })).toEqual([0, 0, 1]);
});

test('the sheet names the trait, and what it\'s lent', async ({page}) => {
    await line(page, {bg:['thief'], cha:18}, {bg:['soldier']});
    await page.evaluate(() => {
        P(0).name = 'Ana';
        hc.app.game.selectedId = P(1).id;
        hc.view.draw();
    });
    await page.keyboard.press('h');
    await expect(page.getByText('Ana: Backstabber (+1 damage flanking)', {exact:true})).toBeVisible();
});
