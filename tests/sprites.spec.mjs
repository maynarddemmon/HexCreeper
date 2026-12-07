import {test, expect} from '@playwright/test';
import {startGame, clearBoard, readData} from './helpers.mjs';

/*  Pictures on the board (see Sprites.js): a species' "image" (Combat.js), the picture
    each of its pieces' tokens shows (PieceTypes.js). */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// Waits (in the page) till the pictures at paths are loaded, or can't be.
const loaded = paths => new Promise(done => {
    const wait = () => paths.every(p => hc.sprites.get(p, 64) || window.missing?.includes(p)) ?
        done() : setTimeout(wait, 20);
    wait();
});

test('a species\' image: its pictures numbered from 0 with a count, one with no number without; a sub-species has its parent\'s, or none with null', async ({page}) => {
    const r = await page.evaluate(() => {
        const errors = [], error = console.error;
        console.error = (...args) => errors.push(args.join(' '));
        hc.species.define({
            a:{name:'A', image:{count:3}},
            b:{name:'B', image:true},
            c:{name:'C', image:{name:'shared'}},
            d:{name:'D', extends:'a'},                    // (a's count, its own name)
            e:{name:'E', extends:'a', image:{name:'a'}},  // (a's pictures)
            f:{name:'F', extends:'a', image:null},
            g:{name:'G'},
            zero:{name:'X', image:{count:0}},
            text:{name:'X', image:'a'},
            blank:{name:'X', image:{name:''}}
        });
        console.error = error;
        return {
            images:Object.fromEntries(hc.species.list().map(s => [s.id, s.images])),
            errors:errors.filter(e => e.startsWith('Bad species')).length
        };
    });
    const a = ['creature/a_0', 'creature/a_1', 'creature/a_2'];
    expect(r.images).toEqual({
        a, b:['creature/b'], c:['creature/shared'], d:['creature/d_0', 'creature/d_1', 'creature/d_2'], e:a, f:[], g:[]
    });
    expect(r.errors).toBe(3);
});

test('each piece shows one of its species\' pictures, always the same one, by its id; the goblins and hobgoblins have 4 each, their own', async ({page}) => {
    const r = await page.evaluate(species => {
        const paths = ['p_0', 'p_1', 'p_2', 'p_3'], counts = [0, 0, 0, 0];
        for (let id = 1; id <= 200; id++) counts[paths.indexOf(hc.pickImage(paths, id))]++;
        // (The data's, not the tests')
        hc.species.define(species);
        return {
            counts, same:hc.pickImage(paths, 17) === hc.pickImage(paths, 17), none:hc.pickImage([], 17),
            goblin:hc.species.get('goblin').images, hobgoblin:hc.species.get('hobgoblin').images
        };
    }, readData('entities.json5', {real:true}).species);
    expect(Math.min(...r.counts)).toBeGreaterThan(30);
    expect(r.same).toBe(true);
    expect(r.none).toBe(null);
    expect(r.goblin).toEqual(['creature/goblin_0', 'creature/goblin_1', 'creature/goblin_2', 'creature/goblin_3']);
    expect(r.hobgoblin).toEqual(['creature/hobgoblin_0', 'creature/hobgoblin_1', 'creature/hobgoblin_2', 'creature/hobgoblin_3']);
});

test('a picture is made the size it\'s drawn at (in steps), halving down from the full size; no bigger than that', async ({page}) => {
    const r = await page.evaluate(async () => {
        const path = 'creature/goblin_0';
        hc.sprites.get(path, 64);
        while (!hc.sprites.isLoaded(path)) await new Promise(done => setTimeout(done, 20));
        const at = px => {
            const s = hc.sprites.get(path, px);
            return [s.constructor.name, s.width];
        };
        return {small:at(3), mid:at(50), again:hc.sprites.get(path, 50) === hc.sprites.get(path, 49), big:at(600)};
    });
    expect(r.small).toEqual(['HTMLCanvasElement', 8]);
    expect(r.mid).toEqual(['HTMLCanvasElement', 56]);
    expect(r.again).toBe(true);
    expect(r.big).toEqual(['HTMLImageElement', 512]);
});

test('a picture made bigger after a smaller one is as sharp as if it were made first: from a half at least its size', async ({page}) => {
    const r = await page.evaluate(async () => {
        const path = 'creature/goblin_1';
        hc.sprites.get(path, 64);
        while (!hc.sprites.isLoaded(path)) await new Promise(done => setTimeout(done, 20));
        const pixels = c => c.getContext('2d').getImageData(0, 0, c.width, c.height).data,
            // (What it should be: halved once from 512, then to 200)
            img = hc.sprites.get(path, 600),
            scaled = (src, w) => {
                const c = document.createElement('canvas');
                c.width = c.height = w;
                const ctx = c.getContext('2d');
                ctx.imageSmoothingQuality = 'high';
                ctx.drawImage(src, 0, 0, w, w);
                return c;
            },
            want = pixels(scaled(scaled(img, 256), 200));
        // (Small first, so the halves are made down past it)
        hc.sprites.get(path, 16);
        const got = hc.sprites.get(path, 200);
        let most = 0;
        pixels(got).forEach((v, i) => most = Math.max(most, Math.abs(v - want[i])));
        return {size:got.width, most};
    });
    expect(r.size).toBe(200);
    expect(r.most).toBeLessThanOrEqual(2);
});

test('a token shows its species\' picture inside its border; without one, or if it can\'t be loaded, it\'s as it was', async ({page}) => {
    await clearBoard(page);
    const r = await page.evaluate(async loaded => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), error = console.error;
        window.missing = [];
        console.error = (...args) => {
            if (args[0] === 'Missing picture') window.missing.push('creature/none');
        };
        hc.species.get('goblin').images = ['creature/goblin_0'];
        hc.species.get('creeper').images = ['creature/none'];
        // A goblin, a creeper (its picture missing) and a kobold (none), level 1 (no symbol)
        const pieces = ['goblin', 'creeper', 'kobold'].map((species, i) => {
            const p = g.addPiece('core', 'enemy', c.x + 2 + i, c.y);
            p.species = species;
            p.level = 1;
            return p;
        });
        hc.cfg.VISION.fog = false;
        g.piecesMoved();
        await new Function('return (' + loaded + ')')()(['creature/goblin_0', 'creature/none']);
        V.panTo(...hc.hex.center(c.x + 3, c.y), false, 80);
        V.stopPan();
        V.render(performance.now());
        console.error = error;
        const ctx = V.canvas.getContext('2d'),
            color = ([sx, sy]) => [...ctx.getImageData(Math.round(sx * V.dpr), Math.round(sy * V.dpr), 1, 1).data],
            [goblin, creeper, kobold] = pieces.map(p => color(V.cellCenter(p.x, p.y)));
        return {goblin, creeper, kobold, missing:window.missing.length};
    }, loaded.toString());
    const same = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
    // (The plain token's fill, the enemies' blue; the goblin's picture, green)
    expect(same(r.creeper, r.kobold)).toBe(true);
    expect(r.kobold[2]).toBeGreaterThan(r.kobold[0]);
    expect(same(r.goblin, r.kobold)).toBe(false);
    expect(r.goblin[1]).toBeGreaterThan(r.goblin[2]);
    expect(r.missing).toBe(1);
});

test('a fluid\'s spill: blood\'s 16 pictures; drawn on a cell with it over the surface it would have without it, bigger the more there is, none in a pool', async ({page}) => {
    await clearBoard(page);
    const r = await page.evaluate(async items => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), path = 'decals/blood_2',
            blood = hc.items.get('blood'),
            perMm = hc.TERRAIN_CELL_AREA * 1000;
        hc.sprites.get(path, 64);
        while (!hc.sprites.isLoaded(path)) await new Promise(done => setTimeout(done, 20));
        // (Given one picture)
        blood.spill = {images:[path], min:0.1, max:50};
        hc.cfg.VISION.fog = false;
        // Blood, 0.2 and 2 mm deep; 2 mm on loose stone; and a pool of it, 60 mm
        const cells = [[2, {blood:0.2}], [4, {blood:2}], [6, {blood:2, gravel:30}], [8, {blood:60}]];
        const shot = () => {
            // (New records each time: what's spilled is worked out once for each, see
            // Render.spillOf)
            for (const [dx, mms] of cells) {
                const x = c.x + dx, y = c.y;
                g.gameMap.terrain.set(g.key(x, y), g.makeTerrain(x, y, {
                    mix:Object.fromEntries(Object.entries(mms).map(([part, mm]) => [part, mm * perMm]))
                }));
            }
            g.world.changed();
            V.panTo(...hc.hex.center(c.x + 5, c.y), false, 60);
            V.stopPan();
            V.render(performance.now());
            const ctx = V.canvas.getContext('2d');
            // (Its pixels round its middle, inside its top: how many are red; and the color
            // at its edge, between the hex's corners)
            return cells.map(([dx]) => {
                const [sx, sy] = V.cellCenter(c.x + dx, c.y), d = V.dpr, half = Math.round(15 * d),
                    px = ctx.getImageData(Math.round(sx * d) - half, Math.round(sy * d) - half, 2 * half, 2 * half).data,
                    edge = ctx.getImageData(Math.round(sx * d), Math.round((sy - 22) * d), 1, 1).data;
                let red = 0;
                for (let i = 0; i < px.length; i += 4) if (px[i] > 120 && px[i] > 2 * px[i + 1]) red++;
                return {red, edge:[...edge].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('')};
            });
        };
        const drawn = shot();
        blood.spill = null;
        const plain = shot();
        // (The data's: 16 of them)
        hc.items.define(items);
        return {drawn, plain, spill:hc.items.get('blood').spill};
    }, readData('items.json5', {real:true}).items);
    const [little, more, stone, pool] = r.drawn;
    expect(r.spill).toEqual({images:Array.from({length:16}, (_, i) => 'decals/blood_' + i), min:0.1, max:50});
    // (A picture: some of it red, more the more there is)
    expect(little.red).toBeGreaterThan(0);
    expect(more.red).toBeGreaterThan(little.red * 1.5);
    // (Round it, the surface without the blood: the plain floor, loose stone; not the
    // bloodstain's color, as with no pictures)
    expect(r.plain[0].edge).toBe('5c1a1a');
    expect(little.edge).not.toBe(r.plain[0].edge);
    expect(stone.edge).toBe('4e4b47');
    // (A pool: its own color, as with no pictures)
    expect(pool).toEqual(r.plain[3]);
});
