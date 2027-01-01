/* global g, c, dim, far, foe */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/*  How far off things are seen by how light it is there (Maynard, 12-30; see
    js/hc/model/Light.js), with the game's own rules. Your core alone in the open, a human of
    average wisdom, with nothing. On window: g, c (your core), dim(light), the map's own light set;
    far(), how far off the furthest cell it sees is; give(kind), it wears or wields one (a
    lantern full); foe(id, x, y), an enemy there from it, unaware. */
test.beforeEach(async ({page}) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(() => {
        const g = window.g = hc.app.game, c = window.c = g.getPlayerCore();
        for (const p of [...g.pieces.values()]) if (p !== c) g.removePiece(p);
        c.species = 'human';
        c.traits = [];
        c.backgrounds = [];
        c.stats.wis = 10;
        c.inventory.items = [];
        hc.cfg.VISION.fog = true;
        for (const {x, y} of hc.hex.disk(c.x, c.y, 34)) {
            const k = g.key(x, y);
            g.gameMap.terrain.set(k, g.makeTerrain(x, y, {top:null}));
            g.gameMap.fixtures.delete(k);
            g.gameMap.ground.delete(k);
        }
        window.dim = light => {
            g.gameMap.light = light;
            g.relight();
        };
        window.far = () => Math.max(...[...g.cellsInSight()].map(k => {
            const [x, y] = hc.keyCell(k);
            return hc.hexDist({x, y}, c);
        }));
        window.give = kind => {
            const it = g.makeItem(kind);
            if (kind === 'lantern') g.addItem(it, g.makeItem('oil', 500), true);
            c.inventory.items = [it];
            g.equipAll(c);
            g.relight();
        };
        window.foe = (id, x, y) => {
            const e = g.addPiece('core', 'enemy', c.x + x, c.y + y, null, id);
            g.setUnaware([e], 'post');
            return e;
        };
    });
});

test('the lighter it is, the further you see: 2 hexes in pitch black, twice your vision in broad day', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {vision:g.visionOf(c), at:[0, 0.2, 0.3, 0.5, 0.7, 1].map(light => {
            dim(light);
            return far();
        })};
        return out;
    });
    expect(r).toEqual({vision:14, at:[2, 3, 4, 8, 14, 28]});
});

test('a lantern, or a burning torch, lets you see in the dark; put out, packed or dropped behind you, no more; low light and dark vision do without', async ({page}) => {
    const r = await page.evaluate(() => {
        const out = {};
        dim(0);
        for (const kind of ['lantern', 'burning_torch']) {
            window.give(kind);
            out[kind] = far();
        }
        window.give('lantern');
        c.inventory.items[0].off = true;
        g.relight();
        out.off = far();
        c.inventory.items = [];
        for (const [light, trait] of [[0, 'dark_vision'], [0, 'low_light_vision'], [0.3, 'low_light_vision'], [0.3, 'dark_vision']]) {
            dim(light);
            c.traits = [trait];
            (out.eyes ??= []).push(far());
        }
        return out;
    });
    expect(r.lantern).toBe(7);
    expect(r.burning_torch).toBe(6);
    expect(r.off).toBe(2);
    expect(r.eyes).toEqual([6, 2, 11, 6]);
});

test('what\'s lit is seen from far across the dark, and not what\'s between; its light goes round corners, not through walls', async ({page}) => {
    const r = await page.evaluate(() => {
        dim(0);
        const put = (kind, x, y) => {
                const f = g.makeFixture(c.x + x, c.y + y, kind, () => 0);
                f.revealedAt = 0;
                g.gameMap.fixtures.set(g.key(f.x, f.y), f);
            }, seen = (x, y) => g.cellsInSight().has(g.key(c.x + x, c.y + y)), light = (x, y) => g.lightAt(c.x + x, c.y + y);
        put('brazier', 16, 0);
        const out = {fire:seen(16, 0), by:seen(14, 0), between:seen(8, 0), dark:light(5, 0), near:light(14, 0) > 0.5};
        // (A wall across, two hexes past it, and round its end)
        for (let i = -4; i <= 4; i++) g.gameMap.terrain.set(g.key(c.x + 18 , c.y + i), g.makeWall(c.x + 18, c.y + i, 'granite'));
        g.world.changed();
        out.wall = [light(18, 0) > 0, light(19, 0)];
        return out;
    });
    expect(r).toEqual({fire:true, by:true, between:false, dark:0, near:true, wall:[true, 0]});
});

test('what lights a place is worked out again only as one of the lights changes, or what\'s in its way; and it\'s as it is then, and in a saved game', async ({page}) => {
    const r = await page.evaluate(() => {
        dim(0);
        const at = (x, y) => [c.x + x, c.y + y], k = (x, y) => g.key(...at(x, y)), out = [],
            {_shine} = g, lit = q => [[6, 0], [-6, 0], [0, -14]].map(([x, y]) => q.lightAt(...at(x, y)) > 0);
        let shone = 0;
        g._shine = function(...args) {
            shone++;
            return _shine.apply(this, args);
        };
        // (Each as something a piece does, which may have changed any light: see Game.doAction)
        const look = (did, does) => {
            does();
            g.relight();
            shone = 0;
            g.cellsInSight();
            const copy = new hc.Game(), now = lit(g);
            out.push([did, shone > 0, ...now]);
            copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
            copy.gameMap.light = 0;
            if (lit(copy).join() !== now.join()) out.push('not so, saved');
        };
        look('nothing', () => {});
        look('a brazier', () => g.gameMap.fixtures.set(k(6, 1), g.makeFixture(...at(6, 1), 'brazier')));
        look('nothing more', () => {});
        look('a turn gone by', () => {g.turn++;});
        look('blood spilled', () => g.addToMix(...at(2, 2), {blood:300}));
        look('lava poured', () => g.gameMap.terrain.set(k(-6, 1), g.makeTerrain(...at(-6, 1), {mix:{lava:90000}, still:true})));
        look('a torch dropped', () => g.addItem(g.groundAt(...at(0, -15), true), g.makeItem('burning_torch'), true));
        look('the lava gone', () => g.gameMap.terrain.set(k(-6, 1), g.makeTerrain(...at(-6, 1), {})));
        look('the brazier gone', () => g.gameMap.fixtures.delete(k(6, 1)));
        return out;
    });
    expect(r).toEqual([
        ['nothing', false, false, false, false],
        ['a brazier', true, true, false, false],
        ['nothing more', false, true, false, false],
        ['a turn gone by', false, true, false, false],
        ['blood spilled', false, true, false, false],
        ['lava poured', true, true, true, false],
        ['a torch dropped', true, true, true, true],
        ['the lava gone', true, true, false, true],
        ['the brazier gone', true, false, false, true]
    ]);
});

test('a torch that goes out, or a lamp, as a turn ends gives no light from then on', async ({page}) => {
    const r = await page.evaluate(() => {
        dim(0);
        const out = {}, lay = (kind, x) => {
                const it = g.makeItem(kind);
                if (kind === 'lantern') g.addItem(it, g.makeItem('oil', hc.items.get(kind).burns.rate), true);
                g.addItem(g.groundAt(c.x + x, c.y, true), it, true);
                return it;
            },
            lights = () => [9, -9].map(x => +g.lightAt(c.x + x, c.y).toFixed(2)),
            torch = lay('burning_torch', 9);
        // (Something looks by them, early in the new turn)
        const {tickFixtures} = g;
        g.tickFixtures = function() {
            tickFixtures.call(this);
            this.lightAt(c.x, c.y);
        };
        lay('lantern', -9);
        g.relight();
        out.was = lights();
        g.addToMix(c.x + 9, c.y, {water:20000});
        g.endPlayerTurn();
        out.now = [torch.kind, ...lights()];
        return out;
    });
    expect(r.was[0]).toBeGreaterThan(0.5);
    expect(r.was[1]).toBeGreaterThan(0.1);
    expect(r.now).toEqual(['torch', 0, 0]);
});

test('enemies see by the light too: you with a lantern from further than without, one of them with a torch far off', async ({page}) => {
    const r = await page.evaluate(() => {
        dim(0);
        g.skillValue = () => 0;
        const e = foe('goblin', 10, 0), out = {};
        out.unlit = g.noticeChance(e, c) > 0;
        window.give('lantern');
        out.lit = g.noticeChance(e, c) > 0;
        c.inventory.items = [];
        g.relight();
        out.dark = g.enemiesSeen().length;
        e.inventory.items = [g.makeItem('burning_torch')];
        g.equipAll(e);
        g.relight();
        out.torch = [!!g.lightOf(e), g.enemiesSeen().length];
        // (It goes with it: the light where it was is gone, where it is, there)
        const was = {x:e.x, y:e.y};
        g.world.board.delete(g.key(e.x, e.y));
        e.x += 12;
        g.world.board.set(g.key(e.x, e.y), e.id);
        out.moved = [g.lightAt(was.x, was.y), g.lightAt(e.x, e.y) > 0.5];
        g.removePiece(e);
        out.gone = g.lightAt(e.x, e.y);
        return out;
    });
    expect(r).toEqual({unlit:false, lit:true, dark:0, torch:[true, 1], moved:[0, true], gone:0});
});

test('carrying a light that shows, a piece has no Stealth: what sees it notices it; put out, or by broad day, it has; a friend\'s lantern doesn\'t give away the one ahead (Maynard, 12-30)', async ({page}) => {
    const r = await page.evaluate(() => {
        g.skillValue = (p, id) => id === 'stealth' ? 40 : 0;
        const e = foe('goblin', 5, 0), now = () => [g.stealthOf(c), g.noticeChance(e, c)], out = {};
        dim(0.2);
        window.give('lantern');
        out.lit = now();
        const [lamp] = c.inventory.items;
        lamp.off = true;
        g.relight();
        out.off = now()[0];
        delete lamp.off;
        dim(1);
        out.day = [now()[0], now()[1] < 100];
        dim(0.2);
        c.inventory.items = [];
        const q = g.addPiece('core', 'player', c.x - 1, c.y);
        q.inventory.items = [lamp];
        g.equipAll(q);
        g.relight();
        out.friend = [g.stealthOf(c), g.stealthOf(q)];
        return out;
    });
    expect(r).toEqual({lit:[0, 100], off:40, day:[40, true], friend:[40, 0]});
});

test('the caves are dark, the deeper the darker; everybody down there but people sees in the dark', async ({page}) => {
    const light = id => readData(`gamemap/${id}.json5`, {real:true}).light;
    expect(light('caverns_1')).toBeLessThanOrEqual(0.2); // (Maynard: the lantern should matter there)
    for (const set of ['caverns', 'basalt_caverns', 'fire_caverns', 'ice_caverns', 'crystal_caverns', 'eolian_caves', 'wind_caverns', 'obsidian_passages']) {
        const all = [1, 2, 3].map(n => light(set + '_' + n));
        expect([set, all]).toEqual([set, [...all].sort((a, b) => b - a)]);
    }
    const blind = await page.evaluate(() => [...new Set(hc.enemies.list().flatMap(e => e.species))].filter(Boolean)
        .filter(id => !hc.species.get(id)?.playable && !(g.nightEyes({species:id, traits:[]}).dark > 0 || g.nightEyes({species:id, traits:[]}).dim > 1)));
    expect(blind).toEqual([]);
});
