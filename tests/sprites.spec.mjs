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
        for (let n = 0; !hc.sprites.isLoaded(path); n++) {
            // (Not forever: one that isn't there never is)
            if (n > 250) throw new Error('No picture ' + path);
            await new Promise(done => setTimeout(done, 20));
        }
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
        for (let n = 0; !hc.sprites.isLoaded(path); n++) {
            // (Not forever: one that isn't there never is)
            if (n > 250) throw new Error('No picture ' + path);
            await new Promise(done => setTimeout(done, 20));
        }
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

test('a fluid\'s spill: blood\'s puddles, colored; drawn on a cell with it over the surface it would have without it, the one for how deep it is, never turned, none in a pool', async ({page}) => {
    await clearBoard(page);
    const r = await page.evaluate(async data => {
        const g = hc.app.game, V = hc.view, c = g.getPlayerCore(), paths = ['decals/puddle_0', 'decals/puddle_1'],
            blood = hc.items.get('blood'),
            perMm = hc.TERRAIN_CELL_AREA * 1000,
            get = hc.sprites.get,
            asked = [];
        for (const path of paths) {
            hc.sprites.get(path, 64);
            for (let n = 0; !hc.sprites.isLoaded(path); n++) {
                // (Not forever: one that isn't there never is)
                if (n > 250) throw new Error('No picture ' + path);
                await new Promise(done => setTimeout(done, 20));
            }
        }
        // (Given two pictures, the less covering first, in red; and which are drawn)
        blood.spill = {images:paths, color:'#c02020', opacity:1, min:0.1, max:50};
        hc.sprites.get = (path, ...rest) => {
            asked.push(path);
            return get(path, ...rest);
        };
        hc.cfg.VISION.fog = false;
        // Blood, 0.2 and 2 mm deep (twice); 0.2 mm on loose stone; and a pool of it, 60 mm
        const cells = [[2, {blood:0.2}], [4, {blood:2}], [6, {blood:0.2, gravel:30}], [8, {blood:60}], [10, {blood:2}]];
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
            asked.length = 0;
            V.panTo(...hc.hex.center(c.x + 6, c.y), false, 50);
            V.stopPan();
            V.render(performance.now());
            const ctx = V.canvas.getContext('2d');
            // (Its pixels round its middle, inside its top: how many are red; and the color
            // by its top corner, past where a puddle reaches)
            const [ax] = V.cellCenter(c.x, c.y), [bx] = V.cellCenter(c.x + 1, c.y),
                corner = 0.9 * (bx - ax) / Math.sqrt(3);
            return cells.map(([dx]) => {
                const [sx, sy] = V.cellCenter(c.x + dx, c.y), d = V.dpr, half = Math.round(15 * d),
                    px = ctx.getImageData(Math.round(sx * d) - half, Math.round(sy * d) - half, 2 * half, 2 * half).data,
                    edge = ctx.getImageData(Math.round(sx * d), Math.round((sy - corner) * d), 1, 1).data;
                let red = 0;
                for (let i = 0; i < px.length; i += 4) if (px[i] > 120 && px[i] > 2 * px[i + 1]) red++;
                return {red, edge:[...edge].slice(0, 3).map(v => v.toString(16).padStart(2, '0')).join('')};
            });
        };
        const drawn = shot(),
            used = [...new Set(asked.filter(p => paths.includes(p)))].sort();
        blood.spill = null;
        const plain = shot();
        hc.sprites.get = get;
        // (The data's: its spillImages' puddles)
        hc.Items.defineSpillImages(data.spillImages);
        hc.items.define(data.items);
        return {drawn, plain, used, spill:hc.items.get('blood').spill, puddles:data.spillImages.puddle};
    }, readData('items.json5', {real:true}));
    const [little, more, stone, pool, again] = r.drawn;
    expect(r.spill).toEqual({images:Array.from({length:r.puddles}, (_, i) => 'decals/puddle_' + i), color:'#7a1010',
        opacity:1, min:0.1, max:50});
    // (Pictures: the first for a little, the second for more; the same, not turned, for as
    // much on the same floor)
    expect(r.used).toEqual(['decals/puddle_0', 'decals/puddle_1']);
    expect(little.red).toBeGreaterThan(0);
    expect(more.red).toBeGreaterThan(0);
    // (Its red within a few pixels: drawn at another fraction of a pixel)
    expect(Math.abs(again.red - more.red)).toBeLessThan(more.red * 0.06);
    // (Round it, the surface without the blood: the plain floor, loose stone; not the
    // bloodstain's color, as with no pictures)
    expect(r.plain[0].edge).toBe('5c1a1a');
    expect(little.edge).not.toBe(r.plain[0].edge);
    expect(stone.edge).toBe('4e4b47');
    // (A pool: its own color, as with no pictures)
    expect(pool).toEqual(r.plain[3]);
});

test('a greyscale picture colored: its body\'s grey the color, darker greys darker, lighter ones lighter; its shape as it was', async ({page}) => {
    const r = await page.evaluate(async () => {
        const path = 'decals/puddle_0';
        hc.sprites.get(path, 64);
        for (let n = 0; !hc.sprites.isLoaded(path); n++) {
            // (Not forever: one that isn't there never is)
            if (n > 250) throw new Error('No picture ' + path);
            await new Promise(done => setTimeout(done, 20));
        }
        const pixels = c => c.getContext ? c.getContext('2d').getImageData(0, 0, c.width, c.height).data : null,
            plain = hc.sprites.get(path, 128),
            grey = (() => {
                const c = document.createElement('canvas');
                c.width = c.height = plain.width;
                c.getContext('2d').drawImage(plain, 0, 0);
                return pixels(c);
            })(),
            red = pixels(hc.sprites.get(path, 128, '#c02020')),
            out = {same:hc.sprites.get(path, 128, '#c02020') === hc.sprites.get(path, 125, '#c02020'),
                alpha:true, order:true, body:null};
        // (Its solid pixels' greys: the middle one, its body, comes out the color)
        const solid = [];
        for (let i = 0; i < grey.length; i += 4) {
            out.alpha &&= grey[i + 3] === red[i + 3];
            if (grey[i + 3] > 200) solid.push(i);
        }
        solid.sort((a, b) => grey[a] - grey[b]);
        const mid = solid[solid.length >> 1], dark = solid[0], light = solid.at(-1);
        out.body = [red[mid], red[mid + 1], red[mid + 2]];
        out.order = red[dark] < red[mid] && red[mid] <= red[light] && red[light + 1] > red[mid + 1];
        return out;
    });
    expect(r.same).toBe(true);
    expect(r.alpha).toBe(true);
    expect(r.order).toBe(true);
    expect(r.body.map(v => Math.round(v / 8))).toEqual([0xc0, 0x20, 0x20].map(v => Math.round(v / 8)));
});
