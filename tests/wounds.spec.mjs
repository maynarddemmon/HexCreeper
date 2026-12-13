import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture} from './helpers.mjs';

// Wounds (see js/hc/model/Vitals.js: Wounds): each loss of HP is one, of a type; a critical
// one takes its points off HP's max till healing that heals critical wounds closes it.
// Your core alone on a cleared board (see clearBoard), its max HP 20 and unhurt.

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        for (const p of g.piecesOf('player')) if (p !== c) g.removePiece(p);
        g.fixMaxHp(c, 20);
        g.gameMap.rules.apPool = '10';
        c.ap = g.apMax(c);
    });
});

// (Piece p's wounds, plain: [type, amount, isCrit])
const WOUNDS = 'p => p.wounds.map(w => [w.type, w.amount, w.isCrit])';

test('each loss of HP is a wound of its type, oldest first; a critical one lowers the max; a need\'s adds to the one of its type', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        out.push(wounds(c), g.isHurt(c));
        g.damage(c, 3, null);
        g.damage(c, [{type:'bludgeoning', crit:4, dmg:0}], null);
        out.push(wounds(c), g.hpOf(c), g.maxHpOf(c));
        // Hunger aggregates; a fall's a crush
        g.changeHp(c, -1, 'hunger');
        g.changeHp(c, -1.5, 'hunger');
        g.damage(c, 1, null, null, {type:'blast'});
        out.push(wounds(c), g.hpOf(c), c.wounds.map(w => w.id).every((id, i, a) => !i || id > a[i - 1]));
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        [], false,
        [['bludgeoning', 3, false], ['bludgeoning', 4, true]], 13, 16,
        [['bludgeoning', 3, false], ['bludgeoning', 4, true], ['hunger', 2.5, false], ['blast', 1, false]], 9.5, true
    ]);
});

test('a type that aggregates adds to its wound, as critical, untreated, last hurt within its turns; subtypes apart (Maynard, 12-12)', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [],
            hurt = (type, n, crit = false) => g.addWound(c, type, n, crit);
        g.fixMaxHp(c, 1000);
        out.push(['fire', 'acid', 'poison', 'poison.mold', 'poison.sap', 'disease', 'hunger', 'slashing', 'blast']
            .map(t => hc.Damage.aggregates(t)));
        // Acid: within 10 turns, one burn (and a critical one apart); 11 after its last, another
        hurt('acid', 2);
        g.turn += 5;
        hurt('acid', 1);
        hurt('acid', 2, true);
        g.turn += 10;
        hurt('acid', 1, true);
        out.push(wounds(c));
        g.turn += 11;
        hurt('acid', 1);
        out.push(wounds(c).slice(2));
        c.wounds.length = 0;
        g.syncHp(c, true);
        // Each poison its own: sap, mold and poison apart, each adding to its own
        for (const t of ['poison', 'poison.sap', 'poison.mold', 'poison.sap', 'poison']) hurt(t, 1);
        out.push(wounds(c));
        c.wounds.length = 0;
        // Treated (First Aid), no more: a new one; saved before (no hitAt), only the needs
        hurt('fire', 1);
        c.wounds[0].treated = true;
        hurt('fire', 1);
        hurt('fire', 1);
        delete c.wounds[1].hitAt;
        hurt('fire', 1);
        hurt('hunger', 1);
        delete c.wounds[3].hitAt;
        g.turn += 100;
        hurt('hunger', 1);
        // Cuts, never
        hurt('slashing', 1);
        hurt('slashing', 1);
        out.push(wounds(c));
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        [10, 10, 10, 10, 10, 10, Infinity, 0, 0],
        [['acid', 3, false], ['acid', 3, true]],
        [['acid', 1, false]],
        [['poison', 2, false], ['poison.sap', 2, false], ['poison.mold', 1, false]],
        [['fire', 1, false], ['fire', 2, false], ['fire', 1, false], ['hunger', 2, false], ['slashing', 1, false], ['slashing', 1, false]]
    ]);
});

test('healing closes wounds oldest first, partly too; only healing that heals critical wounds closes those, and them first', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.damage(c, 3, null);
        g.damage(c, [{type:'bludgeoning', crit:4, dmg:0}], null);
        g.changeHp(c, -2, 'hunger');
        g.heal(c, 4);
        out.push(wounds(c), g.hpOf(c), g.maxHpOf(c));
        // Healed to its lowered max: hurt only to what heals critical wounds
        g.heal(c, 10);
        out.push(wounds(c), g.hpOf(c), g.isHurt(c), g.isHurt(c, {crit:true}));
        g.damage(c, 2, null);
        g.heal(c, 3, {crit:true});
        out.push(wounds(c), g.hpOf(c), g.maxHpOf(c));
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        [['bludgeoning', 4, true], ['hunger', 1, false]], 15, 16,
        [['bludgeoning', 4, true]], 16, false, true,
        [['bludgeoning', 1, true], ['bludgeoning', 2, false]], 17, 19
    ]);
});

test('holy water heals critical wounds too; food and sleep don\'t', async ({page}) => {
    await putFixture(page, 1, 0, 'font');
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.damage(c, [{type:'bludgeoning', crit:3, dmg:0}], null);
        g.damage(c, 4, null);
        out.push(hc.items.get('holy_water').heals.ALL, hc.items.get('water').heals);
        // A dose heals 5: the critical wound's 3, then 2 of the other
        out.push(g.playerDrink(c, 'source:1,0'), wounds(c), g.hpOf(c), g.maxHpOf(c));
        g.damage(c, [{type:'bludgeoning', crit:2, dmg:0}], null);
        g.changeHp(c, 5);
        out.push(wounds(c), g.hpOf(c));
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        [5, 5, 'crit'], 0,
        true, [['bludgeoning', 2, false]], 18, 20,
        [['bludgeoning', 2, true]], 18
    ]);
});

test('HP is the max less the wounds: a higher max raises it; wounds are saved', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.damage(c, 5, null);
        g.damage(c, [{type:'bludgeoning', crit:2, dmg:0}], null);
        c.fixedHp = 30;
        g.updateMaxHp(c);
        out.push(g.hpOf(c), g.maxHpOf(c));
        c.wounds[0].treated = true;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        const d = hc.app.game.getPlayerCore();
        out.push(wounds(d), d.wounds[0].treated, hc.app.game.hpOf(d), hc.app.game.maxHpOf(d));
        // Its next wound numbered after them
        hc.app.game.damage(d, 1, null);
        out.push(d.wounds[2].id > d.wounds[1].id);
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        23, 28,
        [['bludgeoning', 5, false], ['bludgeoning', 2, true]], true, 23, 28,
        true
    ]);
});

test('a critical wound can kill', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.setGold(100);
        g.playerPlace(1, 0, c);
        const a = g.pieceAt(1, 0);
        g.fixMaxHp(a, 10, 4);
        g.damage(a, [{type:'bludgeoning', crit:6, dmg:0}], null);
        return [g.pieces.has(a.id), a.wounds.at(-1).amount];
    });
    expect(r).toEqual([false, 4]);
});

test('the character sheet lists the wounds, newest first', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.damage(c, 2, null, null, {type:'slashing'});
        g.damage(c, [{type:'bludgeoning', crit:4, dmg:0}], null);
        c.wounds[0].treated = true;
        g.selectedId = c.id;
    });
    await page.keyboard.press('h');
    await expect(page.locator('.myt-SheetRow').filter({has:page.getByText('Wounds', {exact:true})}))
        .toContainText('critical crush, 4 HP, cut, 2 HP (treated)');
});

test('a need\'s wound is of its own damage type: thirst\'s a dehydration, hunger\'s a starvation', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), rules = g.gameMap.rules;
        // (Parched and starving: HP lost each turn, as much each; nothing for the rest)
        Object.assign(rules, {thirstLowHp:'-1', hungerLowHp:'-1', fatigueLowHp:'0', thirstHighHp:'0', hungerHighHp:'0',
            fatigueHighHp:'0', thirstTurnTick:'0', hungerTurnTick:'0', fatigueTurnTick:'0'});
        g.setNeed(c, 'thirst', 0);
        g.setNeed(c, 'hunger', 0);
        g.tickNeeds();
        const once = wounds(c);
        g.tickNeeds();
        return [['thirst', 'hunger', 'fatigue'].map(n => hc.Damage.namesOf(n).wound), once.map(w => w[0]),
            once[0][1] > 0 && once[0][1] === once[1][1], wounds(c).map(([type, n]) => [type, n / once[0][1]])];
    }, WOUNDS);
    expect(r).toEqual([
        ['dehydration', 'starvation', 'exhaustion'],
        ['thirst', 'hunger'], true,
        [['thirst', 2], ['hunger', 2]]
    ]);
});
