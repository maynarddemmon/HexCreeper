// The time of day (see js/hc/model/Daytime.js: Maynard, 12-29): how a turn's told, how the
// day lights the maps under the sky, and the maps' tints.
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData, T} from './helpers.mjs';

test('a day is so many turns from dawn: a turn is its day, its turn of the day and the time', async ({page}) => {
    await startGame(page, {realData:true});
    const {turns, times} = readData('environs.json5', {real:true}).day,
        r = await page.evaluate(turns => ({
            first:hc.dayText(1), last:hc.dayText(turns - 1), next:[hc.dayText(turns), hc.dayText(turns + 345)],
            days:[1, turns - 1, turns, 3 * turns].map(t => hc.dayOf(t).day),
            names:Array.from({length:turns}, (_, t) => hc.dayOf(t).time).filter((n, i, all) => n !== all[i - 1])
        }), turns);
    expect(turns).toBe(1000); // (Maynard: so the first number's a day)
    expect(r).toEqual({first:'1.001', last:'1.999', next:['2.000', '2.345'], days:[1, 1, 2, 4], names:times.filter(t => t.name).map(t => t.name)});
    const end = page.getByRole('button', {name:T('btn-end-turn')});
    await expect(end).toHaveText(T('info-turn-value', '1.001', 'Dawn'));
    await page.evaluate(() => {
        hc.app.game.turn = 1560;
        hc.view.draw();
    });
    await expect(end).toHaveText('Day 2.560 Dusk');
});

test('the sky\'s light goes smoothly round the day, lightest at midday; its shadows turn all day, and are gone whenever they jump', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => {
        const all = Array.from({length:1001}, (_, t) => hc.skyOf(t)), out = {light:0, jump:0, turned:0, length:0};
        for (let i = 1; i < all.length; i++) {
            const a = all[i - 1], b = all[i], by = Math.abs(a.angle - b.angle);
            out.light = Math.max(out.light, ...a.light.map((v, k) => Math.abs(v - b.light[k])));
            if (by > 2) out.jump = Math.max(out.jump, a.strength, b.strength, a.up, b.up); else out.turned += by;
            if (Math.min(a.strength, b.strength) > 0.1) out.length = Math.max(out.length, Math.abs(a.length - b.length));
        }
        out.sums = [300, 800].map(t => all[t].light.reduce((n, v) => n + v, 0));
        out.noon = all[300].light;
        out.lengths = [all[60].length > 1.5 * all[300].length, all[550].length > 1.5 * all[300].length];
        out.moon = all[800].strength < all[300].strength && all[800].light[2] > all[800].light[0];
        out.warm = [40, 550].map(t => all[t].light[0] > all[t].light[2]);
        return out;
    });
    expect(r.light).toBeLessThan(0.02);
    expect(r.jump).toBeLessThan(0.05);
    expect(r.turned).toBeGreaterThan(250);
    expect(r.length).toBeLessThan(0.01);
    expect(r.noon).toEqual([1, 1, 1]);
    expect(r.sums[1]).toBeLessThan(0.6 * r.sums[0]);
    expect(r).toMatchObject({lengths:[true, true], moon:true, warm:[true, true]});
});

test('a day that can\'t be is warned of, and the last one kept', async ({page}) => {
    const {warnings} = await startGame(page, {realData:true});
    expect(await page.evaluate(() => {
        const time = {at:0, name:'Dawn', light:1, tint:'#ffffff'};
        for (const bad of [{turns:0, times:[time]}, {turns:10, times:[]}, {turns:10, times:[{...time, tint:'red'}]}, {turns:10, times:[time], lights:[{from:5, to:2}]}]) hc.defineDay(bad);
        return hc.dayText(1345);
    })).toBe('2.345');
    expect(warnings.filter(w => w.includes('day cannot be'))).toHaveLength(4);
});

test('the town alone is under the sky; every map\'s tint is a color, and what\'s under the ground has one', () => {
    const under = [];
    for (const {id} of readData('init.json5', {real:true}).maps) {
        const {light, tint, daylight = false} = readData('gamemap/' + id + '.json5', {real:true});
        if (daylight) under.push(id);
        if (light !== undefined) expect(tint, id).toMatch(/^#[0-9a-f]{6}$/);
    }
    expect(under).toEqual(['town']);
});

test('the board: a tint colors it, as far as the darkness preference has it; under the sky it goes by the time of day, and elsewhere it doesn\'t', {tag:'@webgl'}, async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    const color = (turn, {tint = [1, 1, 1], daylight = false, darkness = 100} = {}) => page.evaluate(([turn, tint, daylight, darkness]) => {
            const g = hc.app.game, V = hc.view;
            Object.assign(g.gameMap, {light:1, tint, daylight});
            g.turn = turn;
            hc.cfg.DARKNESS = darkness;
            V.follow(false);
            V.panTo(...hc.hex.center(0, 0), false, 60);
            V.stopPan();
            // (Drawn again for the time alone: nothing in the world has changed)
            V.render(1000);
            V.render(1000);
            const [sx, sy] = V.cellCenter(4, 0);
            return [...V.ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data].slice(0, 3);
        }, [turn, tint, daylight, darkness]),
        plain = await color(300);
    await page.evaluate(() => hc.app.game.world.changed());
    const blue = await color(300, {tint:[0.5, 0.75, 1]});
    expect(Math.abs(blue[0] - plain[0] / 2)).toBeLessThan(3);
    expect(Math.abs(blue[2] - plain[2])).toBeLessThan(3);
    await page.evaluate(() => hc.app.game.world.changed());
    expect(await color(300, {tint:[0.5, 0.75, 1], darkness:0})).toEqual(plain);
    await page.evaluate(() => hc.app.game.world.changed());
    expect(await color(300)).toEqual(plain);
    expect(await color(800)).toEqual(plain);
    await page.evaluate(() => hc.app.game.world.changed());
    const noon = await color(300, {daylight:true}), dusk = await color(560, {daylight:true}), night = await color(800, {daylight:true});
    expect(noon).toEqual(plain);
    expect(dusk[0] / dusk[2]).toBeGreaterThan(1.1 * noon[0] / noon[2]);
    expect(night[0]).toBeLessThan(0.5 * noon[0]);
    expect(night[2] / night[0]).toBeGreaterThan(1.1 * noon[2] / noon[0]);
});
