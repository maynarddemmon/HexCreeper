import {test, expect} from '@playwright/test';
import {startGame, waitForGame} from './helpers.mjs';

test('the combat simulator is only loaded with ?dev', async ({page}) => {
    await startGame(page);
    expect(await page.evaluate(() => typeof hc.simulate)).toBe('undefined');
});

test('the combat simulator plays fights out and sums them up', async ({page}) => {
    await startGame(page);
    await page.goto('/index.html?dev');
    await waitForGame(page);
    await page.waitForFunction(() => typeof hc.simulate === 'function');
    const rows = await page.evaluate(() => new Promise(done => hc.simulate({groups:['goblin', 'goblin_horde'], fights:6, level:4}, done)));
    expect(rows.map(r => [r.name, r.fights, r.wins + r.losses + r.timeouts, r.groups])).toEqual([
        ['goblin', 6, 6, {goblin:6}],
        ['goblin_horde', 6, 6, {goblin_horde:6}]
    ]);
    // A level-4 hero beats a lone goblin, and fights hit and miss both ways.
    expect(rows[0].wins).toBeGreaterThan(3);
    expect(rows[0].dealt).toBeGreaterThan(0);
    expect(rows[1].taken).toBeGreaterThan(rows[0].taken);
    // The game you're playing is left as it was.
    expect(await page.evaluate(() => hc.app.game.piecesOf('player').length)).toBe(1);
});

test('the simulator can give you followers, mixed terrain and other AI attrs, and times the AI', async ({page}) => {
    await startGame(page);
    await page.goto('/index.html?dev');
    await waitForGame(page);
    await page.waitForFunction(() => typeof hc.simulate === 'function');
    const rows = await page.evaluate(() => new Promise(done => hc.simulate({
        groups:['goblin_pair'], fights:3, level:3, followers:['soldier', 'hunter'], terrain:'mixed', ai:{flankSetup:2}
    }, done)));
    expect(rows[0].fights).toBe(3);
    expect(rows[0].followersLeft).toBeGreaterThanOrEqual(0);
    expect(rows[0].aiMs).toBeGreaterThan(0);
});

test('the simulator\'s hero can have any background: a hunter shoots, a thief throws, and so do enemies', async ({page}) => {
    await startGame(page);
    await page.goto('/index.html?dev');
    await waitForGame(page);
    await page.waitForFunction(() => typeof hc.simulate === 'function');
    const run = opts => page.evaluate(opts => new Promise(done => hc.simulate(opts, done)), opts),
        hunter = await run({groups:['goblin'], fights:3, level:3, background:'hunter', distance:6}),
        thief = await run({
            groups:['goblin_slinger'], fights:3, level:3, background:'thief', stats:{dex:14}, distance:6
        });
    expect(hunter[0].hero).toMatch(/^human .*hunter: .*short bow/);
    expect(hunter[0].shots).toBeGreaterThan(0);
    // (Its dagger in a small scabbard: Maynard, 12-16)
    expect(thief[0].hero).toMatch(/^human .*thief: .*small scabbard/);
    expect(thief[0].shots).toBeGreaterThan(0);
    expect(thief[0].theirShots).toBeGreaterThan(0);
    await expect(run({groups:['goblin'], fights:1, background:'clan_smith'})).rejects.toThrow(/clan_smith/);
    // Gear for its level, in place of its background's; its weapon's skill trained and favored
    // (starred), and its skills built from its level (the tests' urchin trains nothing)
    const geared = await run({groups:['goblin'], fights:1, level:5, items:['long_sword', 'leather_armor', 'dart:4']});
    expect(geared[0].hero).toMatch(/: long sword, leather armor \(long_blades (\d+)\*\)$/);
    expect(Number(geared[0].hero.match(/long_blades (\d+)/)[1])).toBeGreaterThan(5);
});
