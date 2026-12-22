/* global put, pixel, heapLines */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard} from './helpers.mjs';

/*  What lies on the ground, drawn (Maynard, 12-13; see Items.groundIcons, an item kind's
    groundIcon, Items.defineCategories, and RenderCells.drawGround): coins a stack in a
    cell's top right, as many as 1 + log2 of how many there are (at most 10), or a
    picture; what has no groundIcon, its inventory icons lying flat in a heap (Maynard,
    12-18; corpses and bones too, their skull and bone, Maynard, 12-20: they were drawn); the
    diamond, top left, only for what has neither (a fluid, what's innate), or a heap on a
    cell drawn small. Item categories give their kinds what they have (their
    groundIcons). */
test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, V = hc.view;
        // (n of kind on the ground at (x, y))
        window.put = (x, y, kind, n = 1) => {
            const it = g.makeItem(kind, n);
            g.addItem(g.groundAt(x, y, true), it, true);
            return it;
        };
        // (The color on the screen where cell (x, y)'s drawing has a point at (dx, dy), in
        // cells from its middle: [r, g, b])
        window.pixel = (x, y, [dx, dy]) => {
            const [cx, cy] = V.cellCenter(x, y), s = hc.renderKit.sizeAt(x, y);
            return [...V.canvas.getContext('2d').getImageData(Math.round((cx + dx * s) * V.dpr),
                Math.round((cy + dy * s) * V.dpr), 1, 1).data].slice(0, 3);
        };
    });
});

test('how many icons: 1 + log2 of how many, rounded down, at most 10', async ({page}) => {
    const r = await page.evaluate(() => [0, 1, 2, 3, 4, 7, 8, 100, 1000, 100000].map(hc.groundIconCount));
    expect(r).toEqual([0, 1, 2, 2, 3, 3, 4, 7, 10, 10]);
});

test('the data\'s icons, from the categories: coins in the top right; corpses and bones none (Maynard, 12-20: they lie as their icons); debris pyramids in the middle', async ({page}) => {
    const r = await page.evaluate(() => Object.fromEntries(['gold_coin', 'small_corpse', 'corpse', 'large_corpse', 'husk', 'bones', 'rock', 'wood_scraps', 'dagger']
        .map(id => [id, hc.items.get(id).groundIcon])));
    const icon = (shape, position, size, color = null) => ({shape, sprite:null, position, size, color});
    expect(r).toEqual({
        gold_coin:icon('coins', 2, 1), small_corpse:null, corpse:null, large_corpse:null, husk:null, bones:null,
        rock:icon('pyramid', 0, 1), wood_scraps:icon('pyramid', 0, 1), dagger:null
    });
});

test('a groundIcon\'s sprite: a path, or a picture by count; position 0 to 6; a shape or a sprite', async ({page}) => {
    const r = await page.evaluate(() => {
        const bad = [];
        const one = (groundIcon, id = 'x') => {
            hc.items.define({[id]:{name:id, volume:1, groundIcon}});
            return hc.items.get(id)?.groundIcon;
        };
        const errors = console.error;
        console.error = (...a) => bad.push(a.join(' '));
        try {
            return {
                path:one({sprite:'skull'}),
                byCount:one({shape:'coins', sprite:{'3':'pile', '1':'coin', '2':'coins'}, position:6}),
                nulled:one(null),
                bad:[{}, {shape:'coins', position:7}, {sprite:{'0':'a'}}, {sprite:{}}, {sprite:''}, {shape:'skull'}]
                    .map(v => one(v)),
                said:bad.length
            };
        } finally {
            console.error = errors;
        }
    });
    expect(r.path).toEqual({shape:null, sprite:'skull', position:0, size:1, color:null});
    expect(r.byCount).toEqual({shape:'coins', sprite:[[1, 'coin'], [2, 'coins'], [3, 'pile']], position:6, size:1, color:null});
    expect(r.nulled).toBe(null);
    expect(r.bad).toEqual([undefined, undefined, undefined, undefined, undefined, undefined]);
    expect(r.said).toBe(6);
});

test('categories: what a kind has under its own, its category\'s and its subcategory\'s over that; and their subcategories', async ({page}) => {
    const r = await page.evaluate(() => {
        const problems = hc.Items.defineCategories([
            {id:'c', value:5, groundIcon:{shape:'coins', size:2}, subcategories:[{id:'s', value:7, groundIcon:{position:3}}, 't']},
            'd',
            {id:'e', extends:'c', category:'d'},
            'd',
            7
        ]);
        hc.items.define({
            a:{name:'a', category:'c', volume:1},
            b:{name:'b', category:'c', subcategory:'s', volume:1},
            k:{name:'k', extends:'b', value:9, groundIcon:{color:'#123'}},
            n:{name:'n', category:'c', volume:1, groundIcon:null},
            w:{name:'w', category:'d', subcategory:'s', volume:1},
            f:{name:'f', category:'d', volume:1}
        });
        const kind = id => {
            const {value, groundIcon} = hc.items.get(id);
            return {value, groundIcon};
        };
        return {
            problems:problems.length, categories:hc.Items.categories(),
            subs:[hc.Items.subcategories('c'), hc.Items.subcategories('d'), hc.Items.subcategoryCategory('t'),
                hc.Items.subcategoryCategory('z')],
            kinds:Object.fromEntries(['a', 'b', 'k', 'n', 'w', 'f'].map(id => [id, kind(id)]))
        };
    });
    // (e can't give extends or category, but is kept; d twice, and 7, can't be)
    expect(r.problems).toBe(3);
    expect(r.categories).toEqual(['c', 'd', 'e']);
    expect(r.subs).toEqual([['s', 't'], [], 'c', null]);
    const coins = (position, color = null) => ({shape:'coins', sprite:null, position, size:2, color});
    expect(r.kinds).toEqual({
        a:{value:5, groundIcon:coins(0)},
        b:{value:7, groundIcon:coins(3)},
        k:{value:9, groundIcon:coins(3, '#123')},
        n:{value:5, groundIcon:null},
        // (s isn't d's: nothing of it)
        w:{value:null, groundIcon:null},
        f:{value:null, groundIcon:null}
    });
});

test('what a cell\'s ground is drawn as: each shape together, as many as its count says, the biggest first, where the kind there\'s most of says; what has no groundIcon, its inventory icon (Maynard, 12-18; corpses and bones, Maynard, 12-20); and whether anything has neither', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, at = (x, y) => g.groundIcons(g.groundAt(x, y).inventory.items),
            show = ({icons, flat, plain}) => ({icons:icons.map(i => [i.shape, i.position, i.marks.map(m => m.size)]), flat, plain});
        // (Coins bigger, and others colored, put elsewhere: two corpses' kinds, here)
        const coins = (position, size, color = null) => ({shape:'coins', sprite:null, position, size, color});
        hc.items.get('large_corpse').groundIcon = coins(5, 2);
        hc.items.get('small_corpse').groundIcon = coins(3, 1.5, '#4b3f8a');
        put(1, 0, 'gold_coin', 100);
        put(2, 0, 'corpse');
        put(2, 0, 'large_corpse');
        put(2, 0, 'husk');
        put(2, 0, 'bones');
        put(2, 0, 'bones');
        put(2, 0, 'gold_coin', 3);
        put(3, 0, 'small_corpse');
        put(3, 0, 'husk');
        put(3, 0, 'dagger');
        put(4, 0, 'small_corpse', 1);
        put(4, 0, 'bones', 1);
        put(4, 0, 'small_corpse', 1);
        const raw = ({icons, flat, plain}) => ({
            icons:icons.map(({piles, ...i}) => ({...i, piles:piles.map(q => [q.material?.id ?? null, q.volume])})), flat, plain
        });
        return [show(at(1, 0)), show(at(2, 0)), raw(at(3, 0)), show(at(4, 0))];
    });
    expect(r[0]).toEqual({icons:[['coins', 2, [1, 1, 1, 1, 1, 1, 1]]], flat:[], plain:false});
    // (Four coins, of two kinds: 3, the biggest first, where the gold, the most, says; a
    // corpse and a husk, their skulls in the heap, 2; two bones, theirs, 2)
    expect(r[1]).toEqual({icons:[['coins', 2, [2, 1, 1]]], flat:[{icon:'skull', count:2, marks:2}, {icon:'bone', count:2, marks:2}],
        plain:false});
    // (The husk and the dagger, their inventory icons)
    expect(r[2]).toEqual({icons:[{shape:'coins', position:3, picture:null, marks:[{size:1.5, color:'#4b3f8a', sprite:null}],
        piles:[['flesh', 30000]]}], flat:[{icon:'skull', count:1, marks:1}, {icon:'dagger', count:1, marks:1}], plain:false});
    // (Two of a kind of coins, both drawn; the bones, their icon)
    expect(r[3]).toEqual({icons:[['coins', 3, [1.5, 1.5]]], flat:[{icon:'bone', count:1, marks:1}], plain:false});
});

test('a picture by count: the one for the most no more than how many there are all told; none below the least', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        hc.items.get('gold_coin').groundIcon.sprite = [[2, 'coins'], [3, 'pile'], [50, 'hoard']];
        hc.items.get('large_corpse').groundIcon = {shape:'coins', sprite:'bone', position:5, size:2, color:null};
        hc.items.get('small_corpse').groundIcon = {shape:'coins', sprite:null, position:5, size:1, color:null};
        const picture = n => g.groundIcons([g.makeItem('gold_coin', n)]).icons[0].picture?.path ?? null;
        return {
            pictures:[1, 2, 3, 49, 50, 1000].map(picture),
            marks:g.groundIcons([g.makeItem('large_corpse'), g.makeItem('small_corpse')]).icons[0].marks.map(m => m.sprite)
        };
    });
    expect(r.pictures).toEqual([null, 'coins', 'pile', 'pile', 'hoard', 'hoard']);
    // (A path: each icon's own)
    expect(r.marks).toEqual(['bone', null]);
});

test('materials have colors, which their solids are drawn in unless they say; a material\'s debris is a pyramid of it, one for each material, by volume, the most first', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, m = id => hc.solids.getMaterial(id), s = id => hc.solids.get(id);
        put(1, 0, 'wood_scraps', 2);
        put(1, 0, 'rock', 1);
        put(1, 0, 'wood_splinters', 10);
        put(1, 0, 'metal_scraps', 3);
        const {icons} = g.groundIcons(g.groundAt(1, 0).inventory.items);
        return {
            colors:[m('granite').color, m('glass').color, m('ice').opacity],
            // (The ice wall says no color: its material's; salt formations their own; basalt
            // walls the usual stone's)
            fills:[s('ice_wall').fillColor, s('salt_formation').fillColor, m('halite').color, s('wall_of_stone').fillColor],
            everyMaterial:hc.solids.getMaterials().filter(x => !x.color).map(x => x.id),
            icons:icons.map(i => [i.shape, i.piles.map(q => [q.material.id, q.volume])])
        };
    });
    expect(r.colors).toEqual(['#888', '#9cc8d8', 50]);
    expect(r.fills).toEqual(['#9cf', '#cfc7ba', '#d8d0c4', '--solid']);
    expect(r.everyMaterial).toEqual([]);
    // (Pine, 400 + 100 mL; rubble 300; iron 90)
    expect(r.icons).toEqual([['pyramid', [['pinewood', 500], ['rubble', 300], ['iron', 90]]]]);
});

test('pyramids are laid out clear of each other, foot and shadow, in their cell, drawn smaller if they must be', async ({page}) => {
    const r = await page.evaluate(() => {
        const {pyramidLayout, shadowDir} = hc.renderKit, [ux, uy] = shadowDir(),
            pile = volume => ({material:null, volume}),
            // (How far apart two are: r round the line from each one's middle to its point's
            // shadow, a cell a meter for each meter it stands)
            apart = (p, q) => {
                const dx = q.x - p.x, dy = q.y - p.y, along = dx * ux + dy * uy,
                    off = Math.max(0, along - p.h, -(along + q.h));
                return Math.hypot(Math.abs(dx * uy - dy * ux), off) - p.r - q.r;
            },
            check = (piles, turn) => {
                const laid = pyramidLayout(piles, [0, 0], turn);
                let least = Infinity;
                for (const [i, p] of laid.entries()) {
                    for (const q of laid.slice(i + 1)) least = Math.min(least, apart(p, q));
                }
                return {
                    n:laid.length, least, reach:Math.max(...laid.map(p => Math.hypot(p.x, p.y) + p.r)),
                    first:[laid[0].x, laid[0].y], biggest:laid[0].a
                };
            };
        return [
            check([pile(2400), pile(200), pile(60)], 0.3),
            check([pile(700), pile(300), pile(120), pile(90), pile(40)], 0.7),
            // (A stalagmite's worth and more: too big to lay out as big as they'd be)
            check([pile(9000), pile(3000), pile(3000)], 0.1)
        ];
    });
    for (const {n, least, reach} of r) {
        expect(n).toBeGreaterThan(2);
        expect(least).toBeGreaterThanOrEqual(0.0099);
        expect(reach).toBeLessThanOrEqual(0.4501);
    }
    // (The biggest in the middle, as big as it is, unless they had to be drawn smaller)
    expect(r[0].first).toEqual([0, 0]);
    expect(r[2].biggest).toBeLessThan(0.38 * 0.9);
});

test('shadows merge: what lies in a wall\'s shadow casts none darker there; out of it, it does', {tag:'@webgl'}, async ({page}) => {
    const shade = wall => page.evaluate(async wall => {
        const g = hc.app.game, V = hc.view;
        // (The light from the left, shadows long: a wall's covers the cell next to it)
        Object.assign(hc.cfg.SHADOW, {angle:0, color:'#0006', length:2});
        if (wall) g.gameMap.terrain.set(g.key(2, 0), g.makeWall(2, 0, 'stone_wall'));
        V.panTo(...hc.hex.center(3, 0), false, 120);
        V.stopPan();
        const at = () => {
            V.render(performance.now());
            // (Right of a stalagmite pile's foot, in its shadow)
            return pixel(3, 0, [0.26, 0]);
        };
        const bare = at();
        put(3, 0, 'stalagmite', 5);
        const lying = at();
        g.gameMap.ground.delete(g.key(3, 0));
        return {bare, lying};
    }, wall);
    const near = (a, b) => a.every((v, i) => Math.abs(v - b[i]) <= 2);
    // (Without the wall first: it's left standing)
    const inLight = await shade(false);
    expect(inLight.lying[0]).toBeLessThan(inLight.bare[0] - 10);
    const inShadow = await shade(true);
    expect(inShadow.bare[0]).toBeLessThan(inLight.bare[0] - 10);
    expect(near(inShadow.lying, inShadow.bare)).toBe(true);
});

test('shadows of different strengths merge: as strong as the strongest where they overlap', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(() => {
        const V = hc.view, ctx = V.canvas.getContext('2d'), {fillShades} = hc.renderKit,
            px = (x, y) => [...ctx.getImageData(Math.round(x * V.dpr), Math.round(y * V.dpr), 1, 1).data].slice(0, 3);
        V.render(performance.now());
        const before = [px(110, 110), px(150, 110), px(190, 110)];
        // (Two squares, a weak one and a strong one, overlapping in the middle)
        fillShades(new Map([[1, [[[130, 90], [210, 90], [210, 130], [130, 130]]]], [0.4, [[[90, 90], [170, 90], [170, 130], [90, 130]]]]]),
            p => p, '#000');
        return {before, after:[px(110, 110), px(150, 110), px(190, 110)]};
    });
    // (The weak alone lighter than the strong; where they overlap, as the strong alone)
    expect(r.after[0][0]).toBeGreaterThan(r.after[2][0]);
    expect(r.after[1]).toEqual(r.after[2]);
});

test('drawn: a rock\'s pyramid in the middle of its cell, its material\'s color', {tag:'@webgl'}, async ({page}) => {
    const r = await page.evaluate(async () => {
        // (Drawn: the middle of a rock's pyramid is its material's color, more or less)
        put(4, 0, 'rock', 1);
        hc.view.panTo(...hc.hex.center(5, 1), false, 120);
        hc.view.stopPan();
        hc.view.render(performance.now());
        return {pixel:pixel(4, 0, [0, 0.03])};
    });
    const [red, green, blue] = r.pixel;
    // (Rubble, #7a6f63, lit or shaded a little: brownish grey, not the floor's #444)
    expect(red).toBeGreaterThan(green);
    expect(green).toBeGreaterThan(blue);
    expect(red).toBeGreaterThan(0x55);
});

test('out of sight, what lies on the ground is as your pieces last saw it: a corpse that rots while they sleep is a corpse till they wake', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(),
            shown = () => (g.seenGroundAt(2, 0)?.inventory.items ?? []).map(it => it.kind),
            there = () => (g.groundAt(2, 0)?.inventory.items ?? []).map(it => it.kind),
            corpse = put(2, 0, 'corpse');
        g.addItem(corpse, g.makeItem('dagger'), true);
        g.cellsInSight();
        const out = {seen:shown()};
        // Asleep, it sees nothing: the corpse rots to bones, a rock's dropped there, and
        // something lands where it's never seen
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.decayItem(corpse, g.itemKind(corpse).decay);
        put(2, 0, 'rock');
        put(30, 0, 'rock');
        g.cellsInSight();
        out.asleep = {shown:shown(), there:there(), never:g.world.rememberedGround.has(g.key(30, 0))};
        // (What's kept is what lay there, not what was in it)
        out.kept = g.world.rememberedGround.get(g.key(2, 0)).inventory.items.map(it => [it.kind, !!it.inventory]);
        // Awake, as it is
        g.removeEffect(c, hc.EFFECT_SLEEPING);
        g.cellsInSight();
        out.awake = shown();
        out.left = g.world.rememberedGround.size;
        // In sight, nothing's kept
        put(2, 0, 'rock');
        out.inSight = g.world.rememberedGround.size;
        return out;
    });
    expect(r.seen).toEqual(['corpse']);
    expect(r.asleep.shown).toEqual(['corpse']);
    expect(r.asleep.there).toEqual(['bones', 'dagger', 'rock']);
    expect(r.asleep.never).toBe(false);
    expect(r.kept).toEqual([['corpse', false]]);
    expect(r.awake).toEqual(['bones', 'dagger', 'rock']);
    expect(r.left).toBe(0);
    expect(r.inSight).toBe(0);
});

test('what lies on the ground as last seen is saved', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), corpse = put(2, 0, 'corpse');
        g.cellsInSight();
        g.addEffect(c, hc.EFFECT_SLEEPING, 5);
        g.decayItem(corpse, g.itemKind(corpse).decay);
        const saved = JSON.parse(JSON.stringify(g.exportToObj()));
        g.reset();
        g.importFromObj(saved);
        g.cellsInSight();
        return [g.isAsleep(g.getPlayerCore()), (g.seenGroundAt(2, 0)?.inventory.items ?? []).map(it => it.kind),
            g.groundAt(2, 0).inventory.items.map(it => it.kind)];
    });
    expect(r).toEqual([true, ['corpse'], ['bones']]);
});

test('drawn: coins in a cell\'s top right, a heap of what has no groundIcon (Maynard, 12-18; a corpse\'s, its skull, Maynard, 12-20), and the diamond only beside what has neither, or a heap on a cell drawn small', {tag:'@webgl'}, async ({page}) => {
    // (Out of your core's reach, so nothing's tinted over them; drawn once, so the dagger's
    // icon is loaded: see Sprites.icon)
    await page.evaluate(() => {
        put(4, 0, 'gold_coin', 5);
        put(4, 2, 'corpse');
        put(6, 0, 'gold_coin', 5);
        put(6, 0, 'dagger', 1);
        put(6, 2, 'water', 100);
        hc.view.panTo(...hc.hex.center(5, 1), false, 120);
        hc.view.stopPan();
        hc.view.render(performance.now());
    });
    // (Where the heap's white lines are, round the middle of cell (x, y): how many points)
    await page.evaluate(() => {
        window.heapLines = (x, y, r = 0.25) => {
            let n = 0;
            for (let dx = -r; dx <= r; dx += 0.02) {
                for (let dy = -r; dy <= r; dy += 0.02) {
                    const [pr, pg, pb] = pixel(x, y, [dx, dy]);
                    if (pr > 240 && pg > 240 && pb > 240) n++;
                }
            }
            return n;
        };
    });
    await expect.poll(() => page.evaluate(() => {
        hc.view.render(performance.now());
        return Math.min(heapLines(6, 0), heapLines(4, 2));
    })).toBeGreaterThan(5);
    const r = await page.evaluate(() => {
        const V = hc.view;
        const draw = size => {
                V.panTo(...hc.hex.center(5, 1), false, size);
                V.stopPan();
                V.render(performance.now());
            },
            lines = (x, y) => heapLines(x, y);
        draw(120);
        // (The diamond's middle; the stack's foot, toward the top right corner (position
        // 2), under its top coin, near the middle of the view; a corpse, its skull's white
        // lines in a heap, with no diamond)
        const diamond = [-0.3, -0.32], coins = [0.25, -0.144],
            out = {
                coins:pixel(4, 0, coins), noDiamond:pixel(4, 0, diamond), corpse:lines(4, 2), corpseDiamond:pixel(4, 2, diamond),
                heap:lines(6, 0), bare:pixel(5, 0, diamond), daggerDiamond:pixel(6, 0, diamond), noHeap:lines(4, 0),
                water:pixel(6, 2, diamond)
            };
        // (Drawn small: the diamond in place of the heap)
        draw(24);
        out.small = pixel(6, 0, diamond);
        return out;
    });
    const near = (a, hex, by = 12) => {
        const want = hex.match(/\w\w/g).map(h => parseInt(h, 16));
        return a.every((v, i) => Math.abs(v - want[i]) <= by);
    };
    expect(near(r.coins, 'e8b93a')).toBe(true);
    expect(r.corpse).toBeGreaterThan(5);
    expect(near(r.corpseDiamond, 'ccaa77')).toBe(false);
    // (Without anything with no icon, no diamond: the ground there, as on a bare cell)
    expect(r.noDiamond).toEqual(r.bare);
    expect(near(r.daggerDiamond, 'ccaa77')).toBe(false);
    // (The dagger's heap: its white lines; none beside the coins alone)
    expect(r.heap).toBeGreaterThan(5);
    expect(r.noHeap).toBe(0);
    expect(near(r.water, 'ccaa77')).toBe(true);
    expect(near(r.small, 'ccaa77')).toBe(true);
});

test('a heap (Maynard, 12-18): what has no groundIcon by its inventory icon, what shares one together, as many as 1 + log2 of how many there are (10 at most), the most first; a fluid or what\'s innate is the diamond', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, at = (x, y) => g.groundIcons(g.groundAt(x, y).inventory.items);
        put(1, 0, 'dagger', 1);
        put(1, 0, 'dagger', 1);
        put(1, 0, 'short_sword', 1);
        put(1, 0, 'arrow', 12);
        put(1, 0, 'long_sword', 1);
        put(2, 0, 'arrow', 3000);
        put(3, 0, 'water', 100);
        put(3, 0, 'pocket');
        return [at(1, 0), at(2, 0), at(3, 0)].map(({flat, plain}) => ({flat, plain}));
    });
    expect(r).toEqual([
        // (A short sword's icon is a dagger's)
        {flat:[{icon:'arrow', count:12, marks:4}, {icon:'dagger', count:3, marks:2}, {icon:'sword', count:1, marks:1}], plain:false},
        {flat:[{icon:'arrow', count:3000, marks:10}], plain:false},
        {flat:[], plain:true}
    ]);
});
