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
        g.damage(c, 0, null, null, {crit:4});
        out.push(wounds(c), g.hpOf(c), g.maxHpOf(c));
        // Hunger aggregates; a fall's a crush
        g.changeHp(c, -1, 'starvation');
        g.changeHp(c, -1.5, 'starvation');
        g.damage(c, 1, null, null, {type:'crush'});
        out.push(wounds(c), g.hpOf(c), c.wounds.map(w => w.id).every((id, i, a) => !i || id > a[i - 1]));
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        [], false,
        [['injury', 3, false], ['injury', 4, true]], 13, 16,
        [['injury', 3, false], ['injury', 4, true], ['starvation', 2.5, false], ['crush', 1, false]], 9.5, true
    ]);
});

test('healing closes wounds oldest first, partly too; only healing that heals critical wounds closes those, and them first', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.damage(c, 3, null);
        g.damage(c, 0, null, null, {crit:4});
        g.changeHp(c, -2, 'starvation');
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
        [['injury', 4, true], ['starvation', 1, false]], 15, 16,
        [['injury', 4, true]], 16, false, true,
        [['injury', 1, true], ['injury', 2, false]], 17, 19
    ]);
});

test('holy water heals critical wounds too; food and sleep don\'t', async ({page}) => {
    await putFixture(page, 1, 0, 'font');
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.damage(c, 0, null, null, {crit:3});
        g.damage(c, 4, null);
        out.push(hc.items.get('holy_water').healsCrit, hc.items.get('water').healsCrit);
        // A dose heals 5: the critical wound's 3, then 2 of the other
        out.push(g.playerDrink(c, 'source:1,0'), wounds(c), g.hpOf(c), g.maxHpOf(c));
        g.damage(c, 0, null, null, {crit:2});
        g.changeHp(c, 5);
        out.push(wounds(c), g.hpOf(c));
        return out;
    }, WOUNDS);
    expect(r).toEqual([
        true, false,
        true, [['injury', 2, false]], 18, 20,
        [['injury', 2, true]], 18
    ]);
});

test('HP is the max less the wounds: a higher max raises it; wounds are saved', async ({page}) => {
    const r = await page.evaluate(WOUNDS => {
        const g = hc.app.game, c = g.getPlayerCore(), wounds = eval(WOUNDS), out = [];
        g.damage(c, 5, null);
        g.damage(c, 0, null, null, {crit:2});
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
        [['injury', 5, false], ['injury', 2, true]], true, 23, 28,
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
        g.damage(a, 0, null, null, {crit:6});
        return [g.pieces.has(a.id), a.wounds.at(-1).amount];
    });
    expect(r).toEqual([false, 4]);
});

test('the character sheet lists the wounds, newest first', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.damage(c, 2, null, null, {type:'cut'});
        g.damage(c, 0, null, null, {crit:4});
        c.wounds[0].treated = true;
        g.selectedId = c.id;
    });
    await page.keyboard.press('h');
    await expect(page.locator('.myt-SheetRow').filter({has:page.getByText('Wounds', {exact:true})}))
        .toContainText('critical injury, 4 HP, cut, 2 HP (treated)');
});

test('a need\'s wound is its own type: thirst\'s dehydration, hunger\'s starvation, fatigue\'s exhaustion', async ({page}) => {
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
        return [['thirst', 'hunger', 'fatigue'].map(n => g.needWound(n)), once.map(w => w[0]),
            once[0][1] > 0 && once[0][1] === once[1][1], wounds(c).map(([type, n]) => [type, n / once[0][1]])];
    }, WOUNDS);
    expect(r).toEqual([
        ['dehydration', 'starvation', 'exhaustion'],
        ['dehydration', 'starvation'], true,
        [['dehydration', 2], ['starvation', 2]]
    ]);
});
