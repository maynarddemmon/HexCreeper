import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage} from './helpers.mjs';

// Critical hits and fumbles (see Combat.js: critOdds, outcomeOf, rollDamage, fumble). The
// test rules have neither (critChance and fumbleChance 0): these tests set them.

// The game's rules for them (data/rules.json5's)
const CRIT = 'Math.max(1, chance / 10) * (luck >= 0 ? 1 + luck / 100 : 1 + luck / 200)',
    FUMBLE = 'Math.max(1, (100 - chance) / 20) * (luck >= 0 ? 1 - luck / 200 : 1 - luck / 100)';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('a tenth of the hit chance criticals, a twentieth of the miss chance fumbles; luck scales them', async ({page}) => {
    const r = await page.evaluate(([CRIT, FUMBLE]) => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 2, 0),
            luck = {};
        Object.assign(g.gameMap.rules, {critChance:CRIT, fumbleChance:FUMBLE});
        g.luckOf = p => luck[p?.id] ?? 0;
        const odds = chance => {
            const {crit, fumble} = g.critOdds(c, e, chance);
            return [Math.round(crit * 100) / 100, Math.round(fumble * 100) / 100];
        };
        const out = {even:[95, 50, 5].map(odds)};
        luck[c.id] = 100;
        out.lucky = odds(50);
        luck[c.id] = 0;
        luck[e.id] = 100;
        out.unlucky = odds(50);
        // (Luck less the target's, no more than 100 either way)
        luck[c.id] = 250;
        luck[e.id] = 50;
        out.capped = odds(50);
        // (A wall or a fixture has none)
        luck[c.id] = 100;
        out.thing = g.critOdds(c, null, 50).crit;
        return out;
    }, [CRIT, FUMBLE]);
    expect(r).toEqual({
        even:[[9.5, 1], [5, 2.5], [1, 4.75]],
        lucky:[10, 1.25], unlucky:[2.5, 5], capped:[10, 1.25], thing:10
    });
});

test('a critical hit is a roll at or under its chance, a fumble one in the top of the misses', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        return [1, 9, 10, 95, 96, 99, 100].map(roll => g.outcomeOf(roll, 95, {crit:9.5, fumble:1}));
    });
    expect(r).toEqual(['crit', 'crit', 'hit', 'hit', 'miss', 'miss', 'fumble']);
});

test('a critical hit does its weapon\'s most on top of what\'s rolled, and says so', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), club = g.makeItem('club');
        g.addItem(c, club);
        g.playerEquip(c, club.id);
        const [range] = g.attackDamage(c), n = g.combatRolls, plain = g.rollDamage(c);
        g.combatRolls = n;
        const crit = g.rollDamage(c, null, true),
            e = g.addPiece('core', 'enemy', 1, 0);
        e.fixedHp = 50;
        g.fixMaxHp(e, 50);
        g.gameMap.rules.critChance = '100';
        g.strike(c, e);
        return {extra:crit - plain, most:range[1], log:g.combatLog.at(-2) ?? null, last:g.combatLog.at(-1)};
    });
    expect(r.extra).toBe(r.most);
    const hit = [r.log, r.last].find(e => e?.kind === 'hit');
    expect(hit.crit).toBe(true);
});

test('a fumble: off balance till its next turn, a dropped weapon, or what\'s thrown broken', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), e = g.addPiece('core', 'enemy', 1, 0),
            rules = g.gameMap.rules, club = g.makeItem('club'), out = {};
        g.addItem(c, club);
        g.playerEquip(c, club.id);
        // (Every attack a miss, and every miss a fumble)
        Object.assign(rules, {hitMin:0, hitMax:0, fumbleChance:'100'});
        const set = (off, drop, brk) => Object.assign(rules, {fumbleOffBalance:off, fumbleDrop:drop, fumbleBreak:brk});
        const defense = g.defenseOf(c);
        set(1, 0, 0);
        g.strike(c, e);
        out.offBalance = [g.effectOn(c, 'off_balance')?.countdown, defense - g.defenseOf(c), g.combatLog.at(-1).kind,
            g.combatLog.at(-1).what];
        // (An enemy's lasts through your next turn)
        g.strike(e, c);
        out.enemy = g.effectOn(e, 'off_balance')?.countdown;
        set(0, 1, 0);
        g.strike(c, e);
        out.drop = [g.equippedIn(c, 'weapon') ?? null, g.groundAt(c.x, c.y)?.inventory.items.map(it => it.kind)];
        // (Not with no weapon: off balance instead; a melee attack can't break anything)
        set(0, 1, 1);
        out.unarmed = g.fumble(c, null);
        out.unarmedWhat = g.combatLog.at(-1).what;
        set(0, 0, 1);
        out.thrown = g.fumble(c, {kind:'thrown'});
        return out;
    });
    expect(r.offBalance).toEqual([1, 10, 'fumble', 'off_balance']);
    expect(r.enemy).toBe(2);
    expect(r.drop).toEqual([null, ['club']]);
    expect([r.unarmed, r.unarmedWhat]).toEqual([false, 'off_balance']);
    expect(r.thrown).toBe(true);
});

test('pointing at an enemy gives each side\'s chance of a critical hit with its chance to hit', async ({page}) => {
    await page.evaluate(CRIT => {
        const g = hc.app.game;
        g.gameMap.rules.critChance = CRIT;
        g.addPiece('core', 'enemy', 2, 0);
        g.selectedId = g.playerCoreId;
        hc.app.centerOn(false);
    }, CRIT);
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    // (Sure combat: 100% to hit, so 10% critical, with no luck either way)
    await expect(page.getByText(/you: 100% \(10% critical\) to hit, 1 damage · it: 100% \(10% critical\), 1$/))
        .toBeVisible();
});
