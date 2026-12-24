/*  Ailments (Maynard, 12-23; see Ailments.js): raw meat may give parasites, which take a point
    off the most hunger can be every 3 turns till it starves; wormwood tonic cures them, and
    gives it back; goblinoids and the undead don't catch them. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, pick} from './helpers.mjs';

/* global eat, roll */ // (the page's: see beforeEach)

test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore();
        g.fixMaxHp(p, 100);
        Object.assign(p.stats, {con:10});
        g.syncVitals(p);
        window.roll = n => {g.combatRoll = () => (n - 0.5) / 100;};
        window.eat = (kind, n = 1) => g.consume(p, g.makeItem(kind, n), n);
    });
});

test('raw meat, and rotten, may give parasites, the less likely the more con; jerky doesn\'t; goblinoids and the undead are immune', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, has = () => !!g.effectOn(p, 'parasites'), {infectChance:chance} = g,
            kind = id => hc.items.get(id);
        out.chance = [chance.call(g, p, kind('raw_meat')), chance.call(g, p, kind('rotten_meat')), chance.call(g, p, kind('mushroom_jerky'))];
        p.stats.con = 18;
        out.tough = chance.call(g, p, kind('raw_meat'));
        p.stats.con = 10;
        roll(16);
        eat('raw_meat');
        out.spared = has();
        roll(15);
        eat('raw_meat');
        out.caught = [has(), g.combatLog.at(-1).kind, chance.call(g, p, kind('raw_meat'))];
        eat('raw_meat');
        out.once = p.effects.filter(e => e.id === 'parasites').length;
        g.cure(p, 'parasites');
        const of = id => g.immunityFor({species:id, traits:hc.species.get(id).traits}, 'disease.parasite');
        out.goblin = of('goblin');
        out.human = of('human');
        out.undead = ['disease.parasite', 'disease', 'poison.mold', 'poison', 'necrotic', 'slashing']
            .map(t => hc.Damage.valueOf(hc.traits.get('undead').immunities, t));
        return out;
    });
    expect(r.chance).toEqual([15, 15, 0]);
    expect(r.tough).toBe(7);
    expect(r.spared).toBe(false);
    expect(r.caught).toEqual([true, 'ail', 0]);
    expect(r.once).toBe(1);
    expect(r.undead).toEqual([100, 100, 100, 100, 100, 0]);
    expect(r.goblin).toBe(100);
    expect(r.human).toBe(0);
});

test('parasites take a point off hunger\'s most every 3 turns, saved, till it starves however much it eats; a dose of wormwood tonic gives it back, less doesn\'t', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), out = {}, hunger = p.vitals.hunger, most = () => hunger.effectiveMax / hc.VITAL_UNIT,
            turns = n => {
                for (let i = 0; i < n; i++) {
                    g.turn++;
                    g.tickAilments(p);
                }
            };
        out.most = most();
        g.ail(p, 'parasites');
        turns(300);
        out.after = most();
        const saved = JSON.parse(JSON.stringify(g.vitalsToData(p)));
        out.saved = saved.hunger.modifiers;
        // It can't eat past it
        for (let i = 0; i < 200; i++) eat('mushroom_jerky');
        out.full = hunger.value / hc.VITAL_UNIT <= 900;
        // Too little of the tonic, then a dose
        g.consume(p, g.makeLiquid('wormwood_tonic', 20), 20);
        out.little = !!g.effectOn(p, 'parasites');
        g.consume(p, g.makeLiquid('wormwood_tonic', 50), 50);
        out.cured = [!!g.effectOn(p, 'parasites'), most(), hunger.value / hc.VITAL_UNIT <= 900, g.combatLog.at(-1).kind];
        // Left alone, eating all it can, it dies of it
        g.ail(p, 'parasites');
        g.fixMaxHp(p, 12);
        g.combatLog.length = 0;
        let n = 0;
        // (The log's cut off after so many turns)
        const told = new Set();
        for (; n < 6000 && g.pieces.has(p.id) && !g.over; n++) {
            g.turn++;
            hunger.setValue(Infinity);
            p.vitals.thirst.setValue(50000);
            p.vitals.fatigue.setValue(50000);
            g.tickNeeds();
            for (const e of g.combatLog) if (e.kind === 'wasting') told.add(e.left);
        }
        out.turns = n;
        out.told = [...told];
        return out;
    });
    expect(r.most).toBe(1000);
    expect(r.after).toBe(900);
    expect(r.saved).toEqual([{type:'wasted', value:-10000, description:expect.any(String)}]);
    expect(r.full).toBe(true);
    expect(r.little).toBe(true);
    expect(r.cured).toEqual([false, 1000, true, 'cured']);
    expect(r.turns).toBeGreaterThan(2000);
    expect(r.turns).toBeLessThan(3500);
    expect(r.told).toEqual([75, 50, 25]);
});

test('the Inventory says how likely raw meat is to give them, and what the tonic cures; the general store sells it', async ({page}) => {
    const ids = await page.evaluate(() => {
        const g = hc.app.game, p = g.getPlayerCore(), meat = g.makeItem('raw_meat'), vial = g.makeItem('vial');
        g.addItem(vial, g.makeLiquid('wormwood_tonic', 50), true);
        p.inventory.items = [];
        g.stow(p, meat, {hold:true, force:true});
        g.stow(p, vial, {hold:true, force:true});
        return {meat:meat.id, vial:vial.id};
    });
    await page.keyboard.press('i');
    const tip = async (id, verb) => {
        await pick(page, id);
        return page.locator(`.hc-rag-card[data-card="${id}"] [data-verb="${verb}"]`).first().getAttribute('title');
    };
    expect(await tip(ids.meat, 'eat')).toMatch(/15% chance of parasites/);
    expect(await tip(ids.vial, 'drink')).toMatch(/cures parasites/);
    expect(await page.evaluate(() => hc.fixtures.list().some(f => f.shop && f.contents.some(c => c.contents?.some(i => i.kind === 'wormwood_tonic'))))).toBe(true);
});
