import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putFixture} from './helpers.mjs';

/*  Out of sight, a fixture is as your pieces last saw it (Maynard, 12-20; see
    Fixtures.seenFixtureOn, rememberFixture): a door an enemy opens, or breaks, where
    they can't see shows shut till it's seen again, as the terrain and the ground do. The
    game goes by what's there. */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await putFixture(page, 2, 0, 'wooden_door');
    await putFixture(page, 2, 1, 'wooden_door');
});

test('a door opened or broken out of sight shows as it was till it\'s seen again; in sight, nothing\'s kept', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            seen = (x, y) => {
                const f = g.seenFixtureAt(x, y);
                return f ? [f.subtype, ...g.fixtureDescription(f)] : null;
            },
            there = (x, y) => {
                const f = g.fixtureAt(x, y);
                return f ? [f.subtype, ...g.fixtureDescription(f)] : null;
            },
            door = g.fixtureAt(2, 0), other = g.fixtureAt(2, 1),
            status = () => hc.statusText.statusAt(2, 0),
            out = {};
        g.cellsInSight();
        out.before = [seen(2, 0), seen(2, 1)];
        const shutStatus = status();
        // Asleep, it sees nothing: an enemy opens one door and breaks the other
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        g.actOnFixture(door, 'open');
        // (Broken: see damageFixture)
        g.removeFixture(other);
        g.cellsInSight();
        out.asleep = {seen:[seen(2, 0), seen(2, 1)], there:[there(2, 0), there(2, 1)],
            status:status() === shutStatus, kept:g.world.rememberedFixtures.size};
        // (A copy, not the door itself: closing it again keeps it as it was seen)
        g.actOnFixture(door, 'close');
        g.actOnFixture(door, 'open');
        out.copy = [g.world.rememberedFixtures.get(g.key(2, 0)) !== door, seen(2, 0)];
        // Awake, as they are, and nothing's kept
        g.removeEffect(c, hc.EFFECT_SLEEPING);
        g.cellsInSight();
        out.awake = {seen:[seen(2, 0), seen(2, 1)], status:status() === shutStatus, kept:g.world.rememberedFixtures.size};
        // In sight, nothing's kept
        g.actOnFixture(door, 'close');
        out.inSight = [seen(2, 0), g.world.rememberedFixtures.size];
        return out;
    });
    expect(r.before).toEqual([['wooden_door', 'shut'], ['wooden_door', 'shut']]);
    expect(r.asleep).toEqual({
        seen:[['wooden_door', 'shut'], ['wooden_door', 'shut']], there:[['wooden_door', 'open'], ['broken_door']],
        status:true, kept:2
    });
    expect(r.copy).toEqual([true, ['wooden_door', 'shut']]);
    expect(r.awake).toEqual({seen:[['wooden_door', 'open'], ['broken_door']], status:false, kept:0});
    expect(r.inSight).toEqual([['wooden_door', 'shut'], 0]);
});

test('a fixture put where there was none, out of sight, isn\'t there as seen; one never seen isn\'t kept; with fog of war off, as it is', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), out = {};
        g.cellsInSight();
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        // (Nothing on (3, 0) when it was seen: a door's broken into a broken door there,
        // as a door that was there before; and one far off, never seen)
        g.rememberFixture(3, 0);
        g.world.fixtures.set(g.key(3, 0), {...g.makeFixture(3, 0, 'broken_door'), revealedAt:g.turn});
        g.rememberFixture(40, 0);
        out.none = [g.seenFixtureAt(3, 0), g.fixtureAt(3, 0)?.subtype, g.world.rememberedFixtures.has(g.key(40, 0))];
        hc.cfg.VISION.fog = false;
        out.noFog = g.seenFixtureAt(3, 0)?.subtype;
        return out;
    });
    expect(r.none).toEqual([null, 'broken_door', false]);
    expect(r.noFog).toBe('broken_door');
});

test('the fixtures as last seen are saved', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        g.cellsInSight();
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        g.actOnFixture(g.fixtureAt(2, 0), 'open');
        g.rememberFixture(3, 0);
        g.world.fixtures.set(g.key(3, 0), {...g.makeFixture(3, 0, 'broken_door'), revealedAt:g.turn});
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        g.cellsInSight();
        const f = g.seenFixtureAt(2, 0);
        return [g.isAsleep(g.getPlayerCore()), g.fixtureDescription(f), g.fixtureDescription(g.fixtureAt(2, 0)),
            g.seenFixtureAt(3, 0), g.fixtureAt(3, 0)?.subtype];
    });
    expect(r).toEqual([true, ['shut'], ['open'], null, 'broken_door']);
});

test('asleep, turns go by, and nothing it saw changes: a font filling, a spill spreading over plain floor and drying (Maynard, 12-23)', async ({page}) => {
    await putFixture(page, -2, 0, 'font');
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), font = g.fixtureAt(-2, 0),
            {fluid} = g.fixtureType(font).holds,
            near = hc.hex.disk(0, 0, 4),
            look = () => near.map(({x, y}) => [hc.statusText.statusAt(x, y), g.seenFixtureAt(x, y)?.liquid?.[fluid] ?? null, g.seenTerrainAt(x, y)?.mix ?? null]);
        g.wake = () => {};
        font.liquid = {[fluid]:100};
        g.addToMix(1, 1, {water:60000});
        g.cellsInSight();
        g.addEffect(c, hc.EFFECT_SLEEPING, 1000);
        g.cellsInSight();
        const before = structuredClone(look());
        for (let i = 0; i < 12; i++) g.endPlayerTurn();
        g.cellsInSight();
        const after = structuredClone(look()), filled = font.liquid[fluid], spread = near.filter(({x, y}) => g.mixAt(x, y)?.water > 0).length;
        g.removeEffect(c, hc.EFFECT_SLEEPING);
        g.cellsInSight();
        return {before, after, filled, spread, awake:g.seenFixtureAt(-2, 0).liquid[fluid]};
    });
    expect(r.after).toEqual(r.before);
    expect(r.filled).toBeGreaterThan(100);
    expect(r.spread).toBeGreaterThan(1);
    expect(r.awake).toBe(r.filled);
});

test('drawn as last seen: out of sight, the door opened there is drawn as it was, shut', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view,
            // (The pixels round (2, 0)'s middle, as one string)
            draw = () => {
                V.panTo(...hc.hex.center(2, 0), false, 120);
                V.stopPan();
                V.render(performance.now());
                const [cx, cy] = V.cellCenter(2, 0), s = 60 * V.dpr;
                return String(V.canvas.getContext('2d').getImageData(Math.round(cx * V.dpr - s / 2),
                    Math.round(cy * V.dpr - s / 2), s, s).data);
            };
        g.cellsInSight();
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        const shut = draw();
        g.actOnFixture(g.fixtureAt(2, 0), 'open');
        const asSeen = draw();
        g.world.rememberedFixtures.clear();
        const asIs = draw();
        return [asSeen === shut, asIs === shut];
    });
    expect(r).toEqual([true, false]);
});
