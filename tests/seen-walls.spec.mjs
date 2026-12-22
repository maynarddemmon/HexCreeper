import {test, expect} from '@playwright/test';
import {startGame, clearBoard, putTerrain} from './helpers.mjs';

/*  Out of sight, a wall is as your pieces last saw it (Maynard, 12-20; see
    Terrain.seenTerrainAt, rememberSeen, damageWall): one struck, or broken through (an
    enemy breaking through where you can't see), shows as it was, its HP too, till it's
    seen again, drawn so and named so. The game goes by what's there. */

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await putTerrain(page, 2, 0, 'wall', 'stone_wall');
});

test('a wall struck or broken out of sight shows as it was till it\'s seen again; in sight, nothing\'s kept', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view, k = g.key(2, 0),
            wall = g.terrainAt(2, 0),
            seen = () => {
                const t = g.seenTerrainAt(2, 0);
                return [g.isWallRecord(t), t?.hp ?? null];
            },
            there = () => {
                const t = g.terrainAt(2, 0);
                return [g.isWallRecord(t), t?.hp ?? null];
            },
            status = () => hc.statusText.statusAt(2, 0),
            out = {};
        g.gameMap.rules.damageRoll = '21';       // (granite's DR is 13: 8 a blow)
        g.cellsInSight();
        const hp = wall.hp, shown = status(), z = V.cellZ(2, 0);
        out.before = seen()[1] === hp;
        // Asleep, it sees nothing: the wall's struck, then broken through
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        g.damageWall(wall, c);
        out.struck = {seen:seen()[1] === hp, there:there()[1] === hp - 8, status:status() === shown,
            copy:g.world.remembered.get(k) !== wall};
        wall.hp = 8;
        out.broken = {done:g.damageWall(wall, c), seen:[seen()[0], seen()[1] === hp], there:there()[0], status:status() === shown,
            z:V.cellZ(2, 0) === z, kept:g.world.remembered.size};
        // Awake, as it is, and nothing's kept
        g.removeEffect(c, hc.EFFECT_SLEEPING);
        g.cellsInSight();
        out.awake = {seen:seen()[0], status:status() === shown, z:V.cellZ(2, 0) === z, kept:g.world.remembered.size};
        // In sight, nothing's kept
        const next = g.makeWall(3, 0, 'stone_wall');
        g.gameMap.terrain.set(g.key(3, 0), next);
        g.cellsInSight();
        g.damageWall(next, c);
        out.inSight = [g.seenTerrainAt(3, 0).hp === next.hp, g.world.remembered.size];
        return out;
    });
    expect(r.before).toBe(true);
    expect(r.struck).toEqual({seen:true, there:true, status:true, copy:true});
    expect(r.broken).toEqual({done:true, seen:[true, true], there:false, status:true, z:true, kept:1});
    expect(r.awake).toEqual({seen:false, status:false, z:false, kept:0});
    expect(r.inSight).toEqual([true, 0]);
});

test('a wall broken out of sight is saved as last seen; with fog of war off, as it is', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), wall = g.terrainAt(2, 0);
        g.gameMap.rules.damageRoll = '21';
        g.cellsInSight();
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        wall.hp = 8;
        g.damageWall(wall, c);
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        g.cellsInSight();
        const out = [g.isAsleep(g.getPlayerCore()), g.isWallRecord(g.seenTerrainAt(2, 0)), g.isWallRecord(g.terrainAt(2, 0))];
        hc.cfg.VISION.fog = false;
        out.push(g.isWallRecord(g.seenTerrainAt(2, 0)));
        return out;
    });
    expect(r).toEqual([true, true, false, false]);
});

test('drawn as last seen: out of sight, the wall broken there is drawn as it was', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), V = hc.view, wall = g.terrainAt(2, 0),
            // (The pixels round (2, 0)'s middle, as one string)
            draw = () => {
                V.panTo(...hc.hex.center(2, 0), false, 120);
                V.stopPan();
                V.render(performance.now());
                const [cx, cy] = V.cellCenter(2, 0), s = 60 * V.dpr;
                return String(V.canvas.getContext('2d').getImageData(Math.round(cx * V.dpr - s / 2),
                    Math.round(cy * V.dpr - s / 2), s, s).data);
            };
        g.gameMap.rules.damageRoll = '21';
        // (One blow from broken, as it's seen: its cracks drawn as they are)
        wall.hp = 8;
        g.cellsInSight();
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.cellsInSight();
        const standing = draw();
        g.damageWall(wall, c);
        // (Not the blow's number and burst, nor the bump: only the cell)
        g.effects.length = 0;
        const asSeen = draw();
        g.world.remembered.clear();
        const asIs = draw();
        return [asSeen === standing, asIs === standing];
    });
    expect(r).toEqual([true, false]);
});
