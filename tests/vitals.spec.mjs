import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  Vitals (see Vitals.js and NumericStat.js): HP and needs as stats, in hundredths, and
    what changes their max for a while. */

test('max modifiers make a stat\'s effective max: the value comes down with it, not back up', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const s = new hc.NumericStat({value:900, bounds:{min:0, lower:250, upper:750, max:1000}}), out = [];
        const wound = s.addModifier({type:'wound', value:-300, description:'Your arm has been slashed to the bone.'});
        out.push([s.effectiveMax, s.value, s.lower, s.upper, s.level()]);
        s.addModifier({type:'blessing', value:500, description:''});
        out.push([s.effectiveMax, s.value]);
        s.removeModifier(wound);
        out.push([s.effectiveMax, s.value, s.setValue(5000), s.value]);
        // Never below its min
        s.addModifier({type:'wound', value:-5000, description:''});
        out.push([s.effectiveMax, s.value, s.level(), s.toData().modifiers.length]);
        return out;
    });
    expect(r).toEqual([
        [700, 700, 250, 750, 'mid'],
        [1200, 700],
        [1500, 700, true, 1500],
        [0, 0, 'min', 2]
    ]);
});

test('a unique modifier merges into the one there; one that ticks out goes', async ({page}) => {
    await startGame(page);
    const r = await page.evaluate(() => {
        const {NumericStat, AbsoluteMaxModifier} = hc,
            Weary = new JS.Class('Weary', AbsoluteMaxModifier, {isUnique:() => true}),
            Fading = new JS.Class('Fading', AbsoluteMaxModifier, {
                tick: function() {
                    this.value = Math.min(0, this.value + 100);
                    return this.value < 0;
                }
            });
        AbsoluteMaxModifier.register('test-weary', Weary);
        AbsoluteMaxModifier.register('test-fading', Fading);
        const s = new NumericStat({value:1000, bounds:{min:0, lower:0, upper:0, max:1000}}), out = [];
        s.addModifier({type:'test-weary', value:-100, description:''});
        s.addModifier({type:'test-weary', value:-150, description:''});
        out.push([s.modifiers.length, s.effectiveMax]);
        s.addModifier({type:'test-weary', value:250, description:''});
        out.push([s.modifiers.length, s.effectiveMax]);
        s.addModifier({type:'test-fading', value:-200, description:''});
        out.push(s.modifiers[0] instanceof Fading);
        s.tick();
        out.push(s.effectiveMax);
        s.tick();
        out.push([s.modifiers.length, s.effectiveMax]);
        return out;
    });
    expect(r).toEqual([[1, 750], [0, 1000], true, 900, [0, 1000]]);
});

test('HP is in hundredths, with a min, lower and upper; shown in whole points, at least 1 alive', async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), hp = c.vitals.hp, out = [];
        g.fixMaxHp(c, 20);
        out.push([hp.min, hp.lower, hp.upper, hp.baseMax, hp.value]);
        g.setHp(c, 0.4);
        out.push([g.hpOf(c), g.hpShown(c), g.maxHpShown(c), g.isHurt(c)]);
        out.push(g.heal(c, 2.6), g.hpOf(c));
        g.damage(c, 3);
        out.push(g.over);
        return out;
    });
    expect(r).toEqual([[0, 500, 1500, 2000, 2000], [0.4, 1, 20, true], 2, 3, true]);
});
