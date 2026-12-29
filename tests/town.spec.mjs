import {test, expect} from '@playwright/test';
import {startGame, readData} from './helpers.mjs';

/*  The town (data/gamemap/town.json5): where a new game starts, laid out by hand (see
    js/hc/model/map/tile/LayoutTileGenerator.js), its cave mouth a level bridge to the
    Caverns, a creeper fissure below it (see Spawners.js). It isn't safe from enemies any
    more (Maynard, 12-11; see GameMap.js: safe). */
test.beforeEach(async ({page}) => {
    await startGame(page);
});

// (Starts the town with seed 5, and gives what fn (run in the page, with the game, and the
// cave mouth's two sides, each {bridge, front: the open cells in front of its face, step:
// the way into it from there}) returns)
const inTown = (page, fn) => page.evaluate(fnText => new Promise(done => hc.maps.loadMap('town', m => {
    hc.app.startMap(m, 5, null);
    const g = hc.app.game, byId = g.world.bridges.byId,
        side = id => {
            const b = byId.get(id), f = b.face[0];
            return {
                bridge:b, step:hc.hex.dirs[(f + 3) % 6],
                front:b.cells.map(c => [c.x + hc.hex.dirs[f][0], c.y + hc.hex.dirs[f][1]]).filter(([x, y]) => g.openTop(x, y) !== null)
            };
        };
    done(new Function('g', 'town', 'caverns', 'return (' + fnText + ')(g, town, caverns);')(
        g, side('town/cave_mouth'), side('caverns_1/town:cave_mouth')));
})), fn.toString());

test('a goal: find the cave entrance (25 xp), met once you\'ve seen the cave mouth, not the undercroft\'s stair (Maynard, 12-20)', async ({page}) => {
    const r = await inTown(page, (g, town) => {
        const map = g.gameMap, i = map.def.objectives.findIndex(o => o.name === 'Find the cave entrance'),
            o = map.def.objectives[i], state = () => ({...map.objectives[i]}),
            see = b => b.cells.forEach(c => map.seenCells.add(g.key(c.x, c.y)));
        g.evaluateObjectives();
        const before = state();
        see(map.bridges.byId.get('undercroft'));
        g.evaluateObjectives();
        const stair = state();
        see(town.bridge);
        g.evaluateObjectives();
        return {kind:o.kind, xp:o.xp, expression:o.expression, description:o.description, before, stair, after:state()};
    });
    expect(r).toMatchObject({kind:'goal', xp:25, expression:"bridgeFound('cave_mouth')", before:{value:false, rewarded:false},
        stair:{value:false, rewarded:false}, after:{value:true, locked:true, rewarded:true}});
    expect(r.description).toMatch(/north/);
});

test('six creeper fissures (Maynard, 12-11): below the cave mouth, by the chasm, past the lake, three in the west; each well away from where you start, off the paths, with ground all round it', async ({page}) => {
    const r = await inTown(page, (g, town) => {
        const map = g.gameMap, core = g.getPlayerCore(),
            fissures = [...map.fixtures.values()].filter(f => f.subtype === 'creeper_fissure' && map.has(f.x, f.y)),
            cells = [...map.terrain.values()].filter(t => map.has(t.x, t.y)),
            [sx] = hc.hex.center(core.x, core.y),
            near = (f, test) => Math.min(...cells.filter(test).map(t => g.cellDist(f, t))),
            // (The lake: water all round each cell of it, 2 out, as the river, 3 across,
            // hasn't; not the chasm)
            water = new Set(cells.filter(t => t.stream === 'river' && !g.isHoleRecord(t)).map(t => g.key(t.x, t.y))),
            lakeEast = Math.max(...cells.filter(t => hc.hex.disk(t.x, t.y, 2).every(c => water.has(g.key(c.x, c.y))))
                .map(t => hc.hex.center(t.x, t.y)[0]));
        return {
            count:fissures.length,
            each:fissures.map(f => ({
                fromStart:g.cellDist(f, core),
                onPath:g.surfaceAt(f.x, f.y)?.id === 'dirt_path',
                ringOpen:hc.hex.dirs.every(([dx, dy]) => g.isOpen(f.x + dx, f.y + dy)),
                blocks:g.fixtureBlocks(f.x, f.y)
            })),
            mouth:Math.min(...fissures.map(f => g.cellDist(f, town.bridge.cells[0]))),
            chasm:Math.min(...fissures.map(f => near(f, t => g.isHoleRecord(t)))),
            pastLake:fissures.filter(f => hc.hex.center(f.x, f.y)[0] > lakeEast).length,
            west:fissures.filter(f => hc.hex.center(f.x, f.y)[0] < sx - 20).length
        };
    });
    expect(r.count).toBe(6);
    for (const f of r.each) expect(f).toEqual({fromStart:expect.any(Number), onPath:false, ringOpen:true, blocks:true});
    expect(Math.min(...r.each.map(f => f.fromStart))).toBeGreaterThanOrEqual(25);
    expect(r.mouth).toBeLessThan(8);
    expect(r.chasm).toBeLessThan(10);
    expect(r.pastLake).toBe(1);
    expect(r.west).toBe(3);
});

test('a creeper fissure below the cave mouth: creepers crawl out of it once you\'re near, as many as it lets be alive, and keep near it', async ({page}) => {
    // (By its own spawner, whatever Maynard's tuned it to: see FixtureKinds.js, spawner)
    const r = await inTown(page, (g, town) => {
        const map = g.gameMap, core = g.getPlayerCore(),
            mouth = town.bridge.cells[0],
            fissures = [...map.fixtures.values()].filter(f => f.subtype === 'creeper_fissure' && map.has(f.x, f.y)),
            f = fissures.reduce((a, b) => g.cellDist(a, mouth) <= g.cellDist(b, mouth) ? a : b),
            s = g.fixtureType(f).spawner,
            turns = n => {
                for (let i = 0; i < n; i++) g.endPlayerTurn();
            },
            out = {fromMouth:g.cellDist(f, mouth), started:g.cellDist(core, f) > s.activeRange};
        turns(6);
        out.far = g.piecesOf('enemy').filter(e => map.has(e.x, e.y)).length;
        // (Your core at the edge of its activeRange: near enough to stir it, and out of their
        // reach if that's further than their aggro)
        const spot = hc.hex.disk(f.x, f.y, s.activeRange).find(c => g.cellDist(c, f) === s.activeRange &&
            g.isOpen(c.x, c.y) && !g.pieceAt(c.x, c.y));
        [core.x, core.y] = [spot.x, spot.y];
        g.placed(core);
        // (Long enough for as many as it lets be alive: with a formula, 40 turns)
        turns(typeof s.spawnRate === 'number' ? s.spawnRate * Math.max(1, s.maxActive) + 1 : 40);
        const creepers = g.piecesOf('enemy').filter(e => e.enemyId === 'creeper' && e.leash?.x === f.x && e.leash.y === f.y);
        return {...out, creepers:creepers.length, most:s.maxActive,
            strayed:s.activeRange > s.aggroRange.max ? creepers.filter(e => g.cellDist(e, f) > e.leash.wander).length : 0};
    });
    expect(r).toMatchObject({started:true, far:0, strayed:0});
    expect(r.fromMouth).toBeLessThan(8);
    expect(r.creepers).toBeGreaterThan(0);
    // (Its maxActive, if it has one: 0, no limit)
    if (r.most) expect(r.creepers).toBe(r.most);
});

test('the town is where a game starts: the default map, and the first a game can start in; the Caverns are reached from it', async ({page}) => {
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadIndex(idx => done({
        first:idx.maps.find(m => m.origin)?.id, caverns:idx.maps.find(m => m.id === 'caverns_1').origin ?? false
    }))));
    expect(r).toEqual({first:'town', caverns:false});
    const text = (await import('fs')).readFileSync('data/init.json5', 'utf8');
    expect(text).toMatch(/"defaultMap":"town"/);
});

test('a new game in the town: your core at the general store\'s counter; no enemies, not a safe map, its forge and font', async ({page}) => {
    const r = await inTown(page, g => {
        const c = g.getPlayerCore(), map = g.gameMap,
            near = hc.hex.dirs.map(([dx, dy]) => map.mapCells.fixture(c.x + dx, c.y + dy)?.subtype).filter(Boolean),
            kinds = new Set([...map.fixtures.values()].filter(f => map.has(f.x, f.y)).map(f => f.subtype));
        return {map:map.id, safe:map.safe, near, enemies:g.piecesOf('enemy').filter(e => e.mapId === 'town').length,
            forge:kinds.has('forge'), font:kinds.has('font'), trees:kinds.has('tree'), bridge:kinds.has('wooden_bridge')};
    });
    expect(r).toEqual({map:'town', safe:false, near:['store_counter'], enemies:0, forge:true, font:true, trees:true, bridge:true});
});

test('the apothecary, in the building north-east of the general store: its counter, reached from the door; it has the medicine, the store only bandages (Maynard, 12-23)', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await inTown(page, g => {
        const map = g.gameMap, c = g.getPlayerCore(), all = [...map.fixtures.values()].filter(f => map.has(f.x, f.y)),
            of = kind => all.filter(f => f.subtype === kind), [apothecary] = of('apothecary_counter'), [store] = of('store_counter'),
            [ax, ay] = hc.hex.center(apothecary.x, apothecary.y), [sx, sy] = hc.hex.center(store.x, store.y),
            // (What's in each vial, or the thing)
            stock = f => [...new Set(f.inventory.items.filter(it => !it.special).map(it => Object.keys(g.liquidIn(it)?.parts ?? {})[0] ?? it.kind))].sort(),
            medical = ['bandage', 'holy_water', 'wormwood_tonic'];
        // (From the door, over open floor, to beside it)
        const door = of('town_door').sort((a, b) => g.cellDist(a, apothecary) - g.cellDist(b, apothecary))[0],
            walked = new Map([[g.key(door.x, door.y), 0]]), queue = [[door.x, door.y]];
        for (const [x, y] of queue) {
            for (const [nx, ny] of g.neighbors(x, y)) {
                if (walked.has(g.key(nx, ny)) || !g.isOpen(nx, ny) || walked.get(g.key(x, y)) > 3) continue;
                walked.set(g.key(nx, ny), walked.get(g.key(x, y)) + 1);
                queue.push([nx, ny]);
            }
        }
        return {
            one:of('apothecary_counter').length, way:[ax > sx, ay < sy], near:g.cellDist(apothecary, store) < 15,
            sells:stock(apothecary), store:stock(store).filter(id => medical.includes(id)),
            steps:Math.min(...g.neighbors(apothecary.x, apothecary.y).map(([x, y]) => walked.get(g.key(x, y)) ?? Infinity)),
            buys:g.fixtureType(apothecary).shop.buys, core:c.mapId
        };
    });
    expect(r).toEqual({one:1, way:[true, true], near:true, sells:['bandage', 'dried_wormwood', 'holy_water', 'vial', 'wormwood_tonic'], store:['bandage'],
        steps:2, buys:['medical', 'drink'], core:'town'});
});

test('the blacksmith, by the forge, has the metal armor and weapons, the leather shop, in the building north-west of it, the leather; the general store none of them; the tannery\'s south of the leather shop (12-28); each counter\'s reached from its door (Maynard, 12-24)', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await inTown(page, g => {
        const map = g.gameMap, all = [...map.fixtures.values()].filter(f => map.has(f.x, f.y)), of = kind => all.filter(f => f.subtype === kind),
            [smith, leather, store, forge, tannery] = ['blacksmith_counter', 'leather_counter', 'store_counter', 'forge', 'tannery'].map(k => of(k)[0]),
            kinds = f => hc.Items.listEntries(hc.fixtures.get(f.subtype).contents).map(c => c.kind),
            made = (list, ...materials) => list.filter(k => materials.includes(hc.items.get(k).material)),
            arms = list => list.filter(k => ['weapon', 'armor', 'clothing'].includes(hc.items.get(k).category)),
            METAL = ['steel', 'iron', 'bronze'], [sx, sy] = hc.hex.center(smith.x, smith.y), [lx, ly] = hc.hex.center(leather.x, leather.y),
            // (On foot from where you start, through its door)
            core = g.getPlayerCore(), seen = new Set([g.key(core.x, core.y)]), queue = [[core.x, core.y]];
        for (const [x, y] of queue) {
            for (const [nx, ny] of g.neighbors(x, y)) {
                const k = g.key(nx, ny), f = map.fixtures.get(k);
                if (seen.has(k) || !(g.isOpen(nx, ny) || f?.subtype === 'town_door') || seen.size > 6000) continue;
                seen.add(k);
                queue.push([nx, ny]);
            }
        }
        return {
            one:[of('blacksmith_counter').length, of('leather_counter').length], byForge:g.cellDist(smith, forge) <= 4, way:[lx < sx, ly < sy, g.cellDist(smith, leather) < 16],
            reached:[smith, leather, tannery].map(f => g.neighbors(f.x, f.y).some(([x, y]) => seen.has(g.key(x, y)))),
            smith:kinds(smith).every(k => METAL.includes(hc.items.get(k).material) || ['spear', 'pike', 'charcoal'].includes(k)),
            has:['dagger', 'short_sword', 'long_sword', 'spear', 'iron_helm', 'chain_shirt'].every(k => kinds(smith).includes(k)),
            leather:kinds(leather).every(k => hc.items.get(k).material === 'leather'), hides:['leather_armor', 'leather_gloves', 'leather_boots', 'leather_belt'].every(k => kinds(leather).includes(k)),
            store:[made(arms(kinds(store)), ...METAL), made(arms(kinds(store)), 'leather').filter(k => hc.items.get(k).category !== 'weapon'), kinds(store).includes('spear')]
        };
    });
    expect(r).toEqual({one:[1, 1], byForge:true, way:[true, true, true], reached:[true, true, true], smith:true, has:true, leather:true, hides:true, store:[[], [], false]});
});

test('the tavern, across the square from the store, has its board of adventurers for hire (Maynard, 12-26), that can be walked to, some there from the start', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await inTown(page, g => {
        const boards = [...g.gameMap.fixtures.values()].filter(f => f.subtype === 'hiring_board'), [f] = boards,
            core = g.getPlayerCore(), seen = new Set([g.key(core.x, core.y)]), queue = [[core.x, core.y]];
        for (const [x, y] of queue) {
            for (const [nx, ny] of g.neighbors(x, y)) {
                const k = g.key(nx, ny), t = g.gameMap.fixtures.get(k);
                if (seen.has(k) || !(g.isOpen(nx, ny) || t?.subtype === 'town_door') || seen.size > 6000) continue;
                seen.add(k);
                queue.push([nx, ny]);
            }
        }
        const folk = g.folkAt(f), people = g.allPiecesOf('person');
        return {
            one:boards.length, near:g.cellDist(f, core) < 25, reached:g.neighbors(f.x, f.y).filter(([x, y]) => seen.has(g.key(x, y))).length > 1,
            some:folk.length >= 2, low:folk.every(n => n.level <= 2), none:g.followersMost(),
            // (The room, its floor but for the board, within its walls; each standing in it, with a way to it)
            room:g._spots(f).length,
            standing:people.length === folk.length && people.every(q => g._spots(f).some(([x, y]) => x === q.x && y === q.y) &&
                g.neighbors(q.x, q.y).some(([x, y]) => seen.has(g.key(x, y)) && !g.pieceAt(x, y))),
            hp:people.every(q => g.maxHpShown(q) >= 8)
        };
    });
    expect(r).toEqual({one:1, near:true, reached:true, some:true, low:true, none:0, room:14, standing:true, hp:true});
});

// (Where they point, and in what colors, is his to change: Maynard, 12-24)
test('a signpost at the edge of the square, by the bridge: the cave, the undercroft and the lake (Maynard, 12-24)', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await inTown(page, g => {
        const map = g.gameMap, all = [...map.fixtures.values()].filter(f => map.has(f.x, f.y)), posts = all.filter(f => f.subtype === 'signpost'), [post] = posts,
            pit = all.find(f => f.subtype === 'fire_pit');
        return {
            posts:posts.length, path:g.neighbors(post.x, post.y).some(([x, y]) => g.surfaceAt(x, y)?.id === 'dirt_path'), square:g.cellDist(post, pit) <= 6,
            bridge:Math.min(...all.filter(f => f.subtype === 'wooden_bridge').map(f => g.cellDist(f, post))) <= 4,
            signs:g.signsOf(post).map(s => s.text).sort()
        };
    });
    expect(r).toEqual({posts:1, path:true, square:true, bridge:true, signs:['cave', 'lake', 'undercroft']});
});

test('a fire in the middle of the square, that never goes out, hot enough to cook on and not to spread; wormwood along the road to the chasm (Maynard, 12-23)', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await inTown(page, g => {
        const map = g.gameMap, all = [...map.fixtures.values()].filter(f => map.has(f.x, f.y)), of = kind => all.filter(f => f.subtype === kind),
            [pit] = of('fire_pit'), hot = () => Math.round(g.fireOn(pit.x, pit.y)), out = {pits:of('fire_pit').length, start:hot(), cooks:g.cooksAt(pit.x, pit.y)},
            path = ([x, y]) => g.surfaceAt(x, y)?.id === 'dirt_path';
        for (let i = 0; i < 5; i++) g.gasStep([map]);
        out.kept = hot();
        // (All round it, the square)
        out.square = hc.hex.disk(pit.x, pit.y, 2).every(c => path([c.x, c.y]));
        // Put out, it's lit again
        g.addToMix(pit.x, pit.y, {water:300});
        g.douse(pit.x, pit.y);
        out.doused = hot() < 20;
        for (let i = 0; i < 3; i++) g.gasStep([map]);
        out.again = hot();
        out.round = g.neighbors(pit.x, pit.y).every(([x, y]) => g.fireOn(x, y) < 5);
        const wormwood = of('wormwood_patch'), core = g.getPlayerCore(), hole = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && g.isHoleRecord(t));
        out.wormwood = [wormwood.length, wormwood.every(f => g.neighbors(f.x, f.y).some(path)), wormwood.every(f => f.state.grown),
            // (Off the way there: nearer the chasm than the square is)
            wormwood.every(f => Math.min(...hole.map(h => g.cellDist(f, h))) < Math.min(...hole.map(h => g.cellDist(core, h))))];
        return out;
    });
    expect(r).toEqual({pits:1, start:35, cooks:true, kept:35, square:true, doused:true, again:35, round:true, wormwood:[8, true, true, true]});
});

test('the cave mouth: a level bridge, 2 long, to the Caverns\' entrance, far out from their start down a winding tunnel; your core walks through it', async ({page}) => {
    const r = await inTown(page, (g, town, caverns) => {
        const c = g.getPlayerCore(), [x, y] = town.front[0], cav = g.maps.get('caverns_1'), [ox, oy] = cav.origin,
            [bx, by] = [caverns.bridge.cells[0].x - ox, caverns.bridge.cells[0].y - oy];
        g.gameMap.rules.apPool = '10';
        [c.x, c.y] = [x, y];
        g.placed(c);
        c.ap = g.apMax(c);
        // (Straight in: the step into the row lands in front of its twin, in the Caverns)
        const [sx, sy] = g.step(x, y, ...town.step),
            m = g.legalMoves(c).find(q => q.dx === town.step[0] && q.dy === town.step[1]);
        g.playerAct(c, m.x, m.y);
        return {lengths:[town.bridge.cells.length, caverns.bridge.cells.length], front:town.front.length,
            lands:g.mapAt(sx, sy)?.id, now:c.mapId, out:hc.hexDist({x:bx, y:by}, {x:0, y:0}),
            place:cav.tileGenerator.places.entrance};
    });
    expect(r).toMatchObject({lengths:[2, 3], front:2, lands:'caverns_1', now:'caverns_1',
        place:{cavern:'start', depth:[26, 32], tangle:2.5}});
    // (26 to 32 rows past the start cavern's edge)
    expect(r.out).toBeGreaterThan(26);
});

test('the cave mouth can be walked through by every edge of its face, both ways, whatever the seed (Maynard, 12-27: not from its south-east, or back that way)', async ({page}) => {
    const seen = [];
    for (const seed of [1, 2, 3, 4, 5, 6]) {
        seen.push(await page.evaluate(seed => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game, B = g.world.bridges.byId, a = B.get('town/cave_mouth'), b = B.get('caverns_1/town:cave_mouth'),
                open = (x, y) => g.isOpen(x, y) && !g.fixtureBlocks(x, y),
                // The steps into a bridge's row from open ground in front of it: [how many,
                // how many come out on open ground across it, and how many of those lead back]
                through = x => {
                    const steps = x.cells.flatMap(c => x.face.map(f => [c.x + hc.hex.dirs[f][0], c.y + hc.hex.dirs[f][1], -hc.hex.dirs[f][0], -hc.hex.dirs[f][1]]))
                            .filter(([cx, cy]) => open(cx, cy)),
                        out = steps.map(([cx, cy, dx, dy]) => [cx, cy, dx, dy, ...g.step(cx, cy, dx, dy)])
                            .filter(([, , , , tx, ty]) => g.mapAt(tx, ty)?.id === x.twin.mapId && open(tx, ty)),
                        back = out.filter(([cx, cy, dx, dy, tx, ty]) => g.step(tx, ty, -dx, -dy).slice(0, 2).join() === cx + ',' + cy);
                    return [steps.length, out.length, back.length];
                };
            done([through(a), through(b)]);
        })), seed));
    }
    expect(seen).toEqual(seen.map(() => [[4, 4, 4], [4, 4, 4]]));
});

test('a follower comes after your core through the cave mouth (Maynard, 12-26)', async ({page}) => {
    const r = await inTown(page, (g, town, caverns) => {
        const c = g.getPlayerCore(), [x, y] = town.front[0], out = caverns.step.map(n => -n),
            [bx, by] = [x - town.step[0], y - town.step[1]],
            fresh = () => { for (const p of g.allPiecesOf('player')) p.ap = 900; };
        // (It'd hold still with one in sight: there may be some past the mouth)
        g.enemyInSight = () => false;
        g.world.board.delete(g.key(c.x, c.y));
        [c.x, c.y] = [x, y];
        g.world.board.set(g.key(x, y), c.id);
        g.placed(c);
        g.piecesMoved();
        const kid = g.addFollower(c, bx, by, {species:'human', backgrounds:['soldier']});
        fresh();
        const went = g.playerAct(c, ...g.step(x, y, ...town.step));
        for (let i = 0; i < 3; i++) {
            for (const e of g.allPiecesOf('enemy')) g.removePiece(e);
            fresh();
            g.getSelected();
            g.playerAct(c, ...g.step(c.x, c.y, ...out));
        }
        return [went, c.mapId, kid.mapId, g.cellDist(c, kid)];
    });
    expect(r.slice(0, 3)).toEqual([true, 'caverns_1', 'caverns_1']);
    expect(r[3]).toBeLessThanOrEqual(2);
});

test('the cave mouth\'s tunnel gets to the Caverns\' start, walked without a climb, whatever the seed (Maynard, 12-11: with these it dead-ended)', async ({page}) => {
    const walked = [];
    for (const seed of [1, 3, 4, 6, 11]) {
        walked.push(await page.evaluate(seed => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, seed, null);
            const g = hc.app.game, core = g.getPlayerCore(), cav = g.maps.get('caverns_1'), gen = cav.tileGenerator,
                [ox, oy] = cav.origin, b = g.world.bridges.byId.get('caverns_1/town:cave_mouth'), f = b.face[0],
                // (Every block from the start to the bridge made)
                b0 = gen.blocks.of(0, 0), b1 = gen.blocks.of(b.cells[0].x - ox, b.cells[0].y - oy);
            for (const c of hc.hex.disk(b0[0], b0[1], hc.hexDist({x:b0[0], y:b0[1]}, {x:b1[0], y:b1[1]}) + 2)) gen.makeBlock(c.x, c.y);
            // Out from in front of the bridge, a step at a time, as your core steps without climbing
            const H = g.heightOf(core),
                walk = (x, y) => cav.has(x, y) && g.isOpen(x, y) && !g.fixtureBlocks(x, y),
                front = b.cells.map(c => [c.x + hc.hex.dirs[f][0], c.y + hc.hex.dirs[f][1]]).filter(([x, y]) => walk(x, y)),
                seen = new Set(front.map(([x, y]) => g.key(x, y))),
                queue = [...front];
            for (let i = 0; i < queue.length; i++) {
                const [x, y] = queue[i];
                for (const [dx, dy] of hc.hex.dirs) {
                    const nx = x + dx, ny = y + dy;
                    if (!seen.has(g.key(nx, ny)) && walk(nx, ny) && !g.isClimb(g.climbRiseOf(x, y, nx, ny, H), core)) {
                        seen.add(g.key(nx, ny));
                        queue.push([nx, ny]);
                    }
                }
            }
            done(seen.has(g.key(ox, oy)));
        })), seed));
    }
    expect(walked).toEqual([true, true, true, true, true]);
});

test('a safe map: no enemy steps or jumps into it, or goes after what\'s there; your pieces can, and a map that isn\'t, they can', async ({page}) => {
    const r = await inTown(page, (g, town, caverns) => {
        // (The town, made safe: it isn't any more, Maynard, 12-11)
        g.gameMap.safe = true;
        const core = g.getPlayerCore(), [ex, ey] = caverns.front[0],
            e = g.addPiece('core', 'enemy', ex, ey),
            into = p => g.legalMoves(p, 'fixed', false).filter(m => g.mapAt(m.x, m.y)?.id === 'town').length,
            jumps = p => g.jumpCells(g.boardView(), p.id).filter(q => g.mapAt(q.x, q.y)?.id === 'town').length;
        e.ap = g.apMax(e);
        // (Your core in the town, in front of the mouth: how far the enemy is from it)
        [core.x, core.y] = town.front[1];
        g.placed(core);
        const far = () => g.distanceField([core], 30, true, [e]).get(g.key(e.x, e.y)) ?? null,
            out = {steps:into(e), jumps:jumps(e), field:far(), kept:g.keptOut(e, ...town.front[0]), mine:g.keptOut(core, ...town.front[0])};
        g.gameMap.safe = false;
        Object.assign(out, {unsafeSteps:into(e), unsafeField:far() !== null});
        return out;
    });
    expect(r).toEqual({steps:0, jumps:0, field:null, kept:true, mine:false, unsafeSteps:expect.any(Number), unsafeField:true});
    expect(r.unsafeSteps).toBeGreaterThan(0);
});

test('the river runs steadily in its banks, its middle too deep to wade; the brook, a fork of it, into the cave mouth\'s drain', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap,
            spilt = () => [...map.terrain.values()].filter(t => map.has(t.x, t.y) && (t.mix?.water ?? 0) > 0 && !t.stream).length,
            drain = [...map.fixtures.values()].find(f => f.subtype === 'drain' && map.has(f.x, f.y)),
            springs = [...map.fixtures.values()].filter(f => f.subtype === 'spring' && map.has(f.x, f.y)).map(f => f.buffer);
        for (let i = 0; i < 100; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        const PER_MM = hc.TERRAIN_CELL_AREA * 1000, c = g.getPlayerCore(),
            deep = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && t.stream === 'river' &&
                (t.mix?.water ?? 0) / PER_MM / 1000 > g.gameMap.rules.wadeDepth * g.heightOf(c)).length;
        return {spilt:spilt(), drain:drain?.buffer, springs, deep, buffers:[...map.buffers.keys()].filter(b => map.buffers.get(b).ml > 0),
            drained:(map.terrain.get(g.key(drain.x, drain.y)).mix?.water ?? 0) / PER_MM / 1000};
    });
    expect(r.spilt).toBe(0);
    // (One stream, one spring: the brook's water is the river's)
    expect(r).toMatchObject({drain:'river', springs:['river'], buffers:['river']});
    expect(r.drained).toBeGreaterThan(0.1);
    // (Its deep middle, a swim, a good part of the way)
    expect(r.deep).toBeGreaterThan(40);
});

test('the town\'s doors are never locked; an adventurer starts with 30 to 50 coins to spend', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, locked = [];
        for (let i = 0; i < 300; i++) locked.push(g.makeFixture(0, 0, 'town_door', hc.makeRng(i), 'feature').state.locked);
        return {locked:locked.some(l => l), kind:hc.fixtures.get('town_door').name};
    });
    expect(r).toEqual({locked:false, kind:'Door'});
    const {backgrounds} = readData('entities.json5', {real:true});
    expect(backgrounds.adventurer.items).toContainEqual({kind:'gold_coin', count:[30, 50]});
});

test('the river pours into the chasm: at the brink, the current sweeps a swimmer over, however shallow it is there', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, rules = map.rules;
        for (let i = 0; i < 60; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        // (The game's own pushes, not the tests' none)
        Object.assign(rules, {currentPush:'min(1, depth / 0.75) ^ 2 * density * (2 - flow) * 80 / weight',
            currentBrinkPush:'density * (2 - flow) * 80 / weight'});
        const c = g.getPlayerCore(),
            p = g.addPiece('core', 'player', c.x + 1, c.y, c.id),
            put = (x, y) => {
                map.board.delete(g.key(p.x, p.y));
                [p.x, p.y] = [x, y];
                map.board.set(g.key(x, y), p.id);
                g.placed(p);
            },
            brinks = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && t.stream === 'river').map(t => {
                put(t.x, t.y);
                return [t.x, t.y, g.currentOn(p)];
            }).filter(([, , cur]) => cur?.brink).sort((a, b) => b[2].chance - a[2].chance),
            [x, y, best] = brinks[0];
        put(x, y);
        let turns = 0;
        while (g.pieces.has(p.id) && turns < 40) {
            g.currentStep(p);
            turns++;
        }
        return {chance:best.chance, gone:!g.pieces.has(p.id), log:g.combatLog.slice(-3).map(l => l.kind)};
    });
    expect(r.chance).toBeGreaterThan(0.3);
    expect(r.gone).toBe(true);
    expect(r.log).toEqual(['swept-in', 'destroyed']);
});

test('dirt paths join every building\'s door, the bridges and the cave mouth; the doors open onto the town\'s square, by the store, wall either side of each; trees part way up the rocky slopes', async ({page}) => {
    const r = await inTown(page, (g, town) => {
        const map = g.gameMap,
            open = (x, y) => {
                const f = map.fixtures.get(g.key(x, y));
                return g.surfaceAt(x, y)?.id === 'dirt_path' || f?.subtype === 'wooden_bridge' || f?.subtype === 'town_door';
            },
            // (The buildings' doors: not the one at the foot of the stair down to the
            // undercroft, by its level bridge, Maynard, 12-20: see prayer.spec.mjs)
            stairFoot = f => hc.hex.dirs.some(([dx, dy]) => g.world.bridges.at.has(g.key(f.x + dx, f.y + dy))),
            doors = [...map.fixtures.values()].filter(f => f.subtype === 'town_door' && map.has(f.x, f.y) && !stairFoot(f)),
            // (From the cave mouth, along the paths and bridges: which doors it reaches)
            seen = new Set(), queue = [town.front[0]];
        while (queue.length) {
            const [x, y] = queue.pop(), k = g.key(x, y);
            if (seen.has(k)) continue;
            seen.add(k);
            for (const [dx, dy] of hc.hex.dirs) if (open(x + dx, y + dy)) queue.push([x + dx, y + dy]);
        }
        const rockTrees = [...map.fixtures.values()].filter(f => f.subtype === 'tree' && map.has(f.x, f.y) &&
            map.terrain.get(g.key(f.x, f.y))?.solid === 'granite_boulder').length;
        const planks = [...map.fixtures.values()].filter(f => f.subtype === 'wooden_bridge' && map.has(f.x, f.y)),
            plankKeys = new Set(planks.map(f => g.key(f.x, f.y))), rows = new Set(), bridges = [];
        for (const f of planks) {
            if (rows.has(g.key(f.x, f.y))) continue;
            const queue = [f];
            rows.add(g.key(f.x, f.y));
            for (let i = 0; i < queue.length; i++) {
                for (const [dx, dy] of hc.hex.dirs) {
                    const k = g.key(queue[i].x + dx, queue[i].y + dy);
                    if (plankKeys.has(k) && !rows.has(k)) {
                        rows.add(k);
                        queue.push(map.fixtures.get(k));
                    }
                }
            }
            bridges.push(queue.length);
        }
        // (Each door's front, the cell it faces; the square: the dirt path with dirt path all
        // round it but a cell, and where the store's door opens onto it)
        const front = d => [d.x + hc.hex.dirs[d.facing][0], d.y + hc.hex.dirs[d.facing][1]],
            dirt = (x, y) => g.surfaceAt(x, y)?.id === 'dirt_path',
            square = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && dirt(t.x, t.y) &&
                hc.hex.dirs.filter(([dx, dy]) => dirt(t.x + dx, t.y + dy)).length >= 5),
            [mx, my] = [0, 1].map(i => square.reduce((s, t) => s + hc.hex.center(t.x, t.y)[i], 0) / square.length),
            far = ([x, y]) => Math.hypot(hc.hex.center(x, y)[0] - mx, hc.hex.center(x, y)[1] - my),
            // (Where you start, just inside the store's door)
            start = g.getPlayerCore(),
            storeDoor = doors.reduce((a, b) => hc.hex.dist(a, start) <= hc.hex.dist(b, start) ? a : b),
            ontoSquare = square.some(t => hc.hex.dist(t, {x:front(storeDoor)[0], y:front(storeDoor)[1]}) <= 2);
        // (Wall straight through a door's cell, as the door's drawn: either side of it, the
        // ways next but one back from its facing and next but one on (see
        // RenderCells.axisOf); the building's floor behind it)
        const next = (d, i) => map.terrain.get(g.key(d.x + hc.hex.dirs[(d.facing + i + 6) % 6][0], d.y + hc.hex.dirs[(d.facing + i + 6) % 6][1])),
            framed = doors.filter(d => next(d, -1)?.solid === 'town_wall' && next(d, 2)?.solid === 'town_wall' &&
                next(d, 3)?.solid !== 'town_wall').length;
        return {framed, square:square.length, ontoSquare, toward:doors.filter(d => far(front(d)) < far([d.x, d.y])).length,
            fronts:doors.filter(d => g.openTop(...front(d)) !== null && !g.isWall(...front(d))).length,
            bridges:bridges.length, doors:doors.length, reached:doors.filter(d => seen.has(g.key(d.x, d.y))).length,
            locked:doors.filter(d => d.state.locked).length, rockTrees, facing:[...new Set(doors.map(d => d.facing))]};
    });
    expect(r.doors).toBeGreaterThan(8);
    expect(r).toMatchObject({reached:r.doors, locked:0, fronts:r.doors, framed:r.doors});
    // (Facing several ways, most toward the square)
    expect(r.facing.length).toBeGreaterThan(2);
    expect(r.toward / r.doors).toBeGreaterThan(0.75);
    expect(r.square).toBeGreaterThan(19);
    expect(r.ontoSquare).toBe(true);
    // (Wooden bridges: across the river by the town, two more in the north, one in the
    // south, and the island's)
    expect(r.bridges).toBeGreaterThan(4);
    expect(r.rockTrees).toBeGreaterThan(20);
});

test('the mountains: ground nothing climbs, rising and falling, at least 3 m above every open cell next to them', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, STEPS = hc.TERRAIN_STEPS_PER_METER, c = g.getPlayerCore(),
            at = (x, y) => map.has(x, y) ? map.terrain.get(g.key(x, y)) : null,
            mountains = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && t.solid === 'mountain' && !g.isWall(t.x, t.y)),
            tops = mountains.map(t => t.top);
        let next = 0, under = 0, climbed = 0;
        for (const m of mountains) {
            for (const [dx, dy] of hc.hex.dirs) {
                const n = at(m.x + dx, m.y + dy);
                if (!n || n.solid === 'mountain' || g.isWall(n.x, n.y) || g.isHole(n.x, n.y)) continue;
                next++;
                if (m.top - n.top < 3 * STEPS) under++;
                if (!g.climbBarred(c, n.x, n.y, m.x, m.y)) climbed++;
            }
        }
        return {mountains:mountains.length, heights:new Set(tops).size, span:(Math.max(...tops) - Math.min(...tops)) / STEPS,
            next, under, climbed, climbable:hc.solids.get('mountain').climbable};
    });
    expect(r.mountains).toBeGreaterThan(3000);
    expect(r.next).toBeGreaterThan(500);
    expect(r).toMatchObject({under:0, climbed:0, climbable:false});
    expect(r.heights).toBeGreaterThan(40);
    expect(r.span).toBeGreaterThan(12);
});

test('the lake: the river runs through it, its surface level once it\'s settled and most of it deep; an island of 11 cells, 4 or 5 out, a wooden bridge to it', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, PER_MM = hc.TERRAIN_CELL_AREA * 1000,
            at = (x, y) => map.has(x, y) ? map.terrain.get(g.key(x, y)) : null,
            water = t => !!t && t.stream === 'river' && !g.isHole(t.x, t.y),
            depth = t => (t.mix?.water ?? 0) / PER_MM / 1000,
            within = (x, y, d) => {
                const out = [];
                for (let dx = -d; dx <= d; dx++) for (let dy = -d; dy <= d; dy++) if (Math.abs(dx + dy) <= d) out.push([x + dx, y + dy]);
                return out;
            },
            bridgeAt = (x, y) => map.fixtures.get(g.key(x, y))?.subtype === 'wooden_bridge';
        for (let i = 0; i < 300; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        // (The lake: its water two cells in from its shore all round, and that near it. The
        // river's three across: none of it is)
        const all = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && water(t)),
            core = all.filter(t => within(t.x, t.y, 2).every(([x, y]) => water(at(x, y)))),
            coreKeys = new Set(core.map(t => g.key(t.x, t.y))),
            lake = all.filter(t => within(t.x, t.y, 2).some(([x, y]) => coreKeys.has(g.key(x, y)))),
            // (Its surface where it's two cells in from its shore all round: the river's
            // mouth by it stands higher)
            surface = core.map(t => t.top / hc.TERRAIN_STEPS_PER_METER + depth(t));
        // (The island: open ground with only water round it)
        const open = t => !!t && !water(t) && !g.isWall(t.x, t.y) && !g.isHole(t.x, t.y),
            seen = new Set(), islands = [];
        for (const t of lake) {
            for (const [x, y] of within(t.x, t.y, 1)) {
                const s = at(x, y);
                if (!open(s) || seen.has(g.key(x, y))) continue;
                const part = [], queue = [s];
                seen.add(g.key(x, y));
                while (queue.length) {
                    const u = queue.pop();
                    part.push(u);
                    for (const [nx, ny] of within(u.x, u.y, 1)) {
                        const n = at(nx, ny);
                        if (open(n) && !seen.has(g.key(nx, ny))) {
                            seen.add(g.key(nx, ny));
                            queue.push(n);
                        }
                    }
                }
                if (part.length < 50) islands.push(part);
            }
        }
        const island = islands[0] ?? [],
            // (How far out it is: the water crossed to the nearest shore)
            out = (() => {
                const done = new Set(island.map(t => g.key(t.x, t.y)));
                let ring = island, steps = 0;
                while (ring.length && steps < 20) {
                    const next = [];
                    for (const t of ring) {
                        for (const [x, y] of within(t.x, t.y, 1)) {
                            const n = at(x, y), k = g.key(x, y);
                            if (!n || done.has(k)) continue;
                            if (open(n)) return steps;
                            done.add(k);
                            if (water(n)) next.push(n);
                        }
                    }
                    ring = next;
                    steps++;
                }
                return null;
            })(),
            bridge = all.filter(t => bridgeAt(t.x, t.y) && within(t.x, t.y, 6).some(([x, y]) => island.some(s => s.x === x && s.y === y)));
        return {lake:lake.length, level:Math.max(...surface) - Math.min(...surface),
            deep:lake.filter(t => depth(t) > 1).length / lake.length, islands:islands.length, island:island.length, out,
            bridge:bridge.length, joined:bridge.some(b => within(b.x, b.y, 1).some(([x, y]) => island.some(s => s.x === x && s.y === y)))};
    });
    expect(r.lake).toBeGreaterThan(300);
    expect(r.level).toBeLessThan(0.1);
    expect(r.deep).toBeGreaterThan(0.75);
    expect(r).toMatchObject({islands:1, island:11, joined:true});
    expect([4, 5]).toContain(r.out);
    expect([4, 5]).toContain(r.bridge);
});

test('the river\'s banks step down to its water: hardly any higher than all the ground further out, and the outlet from the lake as deep as the rest', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, PER_MM = hc.TERRAIN_CELL_AREA * 1000, c = g.getPlayerCore(),
            at = (x, y) => map.has(x, y) ? map.terrain.get(g.key(x, y)) : null,
            ground = t => !!t && !t.stream && !g.isWall(t.x, t.y) && !g.isHole(t.x, t.y),
            water = t => !!t && t.stream === 'river' && !g.isHole(t.x, t.y),
            round = t => hc.hex.dirs.map(([dx, dy]) => at(t.x + dx, t.y + dy));
        for (let i = 0; i < 100; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        let banks = 0, walls = 0;
        for (const t of map.terrain.values()) {
            if (!map.has(t.x, t.y) || !ground(t) || !round(t).some(water)) continue;
            const out = round(t).filter(n => ground(n) && !round(n).some(water));
            if (!out.length) continue;
            banks++;
            if (t.top > Math.max(...out.map(n => n.top))) walls++;
        }
        // (The river's last 20 cells up from the chasm, and how deep the deepest at each)
        const holes = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && t.stream === 'river' && g.isHole(t.x, t.y)),
            dist = new Map(holes.map(t => [g.key(t.x, t.y), 0])), queue = [...holes], deepest = [];
        for (let i = 0; i < queue.length; i++) {
            const t = queue[i], d = dist.get(g.key(t.x, t.y));
            if (d) deepest[d] = Math.max(deepest[d] ?? 0, (t.mix?.water ?? 0) / PER_MM / 1000);
            if (d >= 20) continue;
            for (const n of round(t)) {
                if (water(n) && !dist.has(g.key(n.x, n.y))) {
                    dist.set(g.key(n.x, n.y), d + 1);
                    queue.push(n);
                }
            }
        }
        const wade = map.rules.wadeDepth * g.heightOf(c);
        return {banks, walls, swim:deepest.slice(6, 21).filter(d => d > wade).length};
    });
    expect(r.banks).toBeGreaterThan(300);
    expect(r.walls / r.banks).toBeLessThan(0.1);
    expect(r.swim).toBeGreaterThan(9);
});

test('the canyon: a stone bridge 5 long high over where the river starts, and trails up to it from the cave mouth and from the forest, walked without climbing', async ({page}) => {
    const r = await inTown(page, (g, town) => {
        const map = g.gameMap, c = g.getPlayerCore(), S = hc.TERRAIN_STEPS_PER_METER, step = g.stepHeightOf(c),
            at = (x, y) => map.has(x, y) ? map.terrain.get(g.key(x, y)) : null,
            stone = [...map.fixtures.values()].filter(f => f.subtype === 'stone_bridge' && map.has(f.x, f.y)),
            isStone = new Set(stone.map(f => g.key(f.x, f.y))),
            // (Where a piece can walk from cells, step by step, neither climbing nor wading;
            // over the stone bridge, or not)
            walk = (from, over) => {
                const seen = new Set(from.map(([x, y]) => g.key(x, y))), queue = [...from];
                for (let i = 0; i < queue.length; i++) {
                    const [x, y] = queue[i], h = g.standingTop(x, y) / S;
                    for (const [dx, dy] of hc.hex.dirs) {
                        const nx = x + dx, ny = y + dy, k = g.key(nx, ny), t = at(nx, ny);
                        if (seen.has(k) || !t || g.isWall(nx, ny) || g.isHole(nx, ny) || (t.stream && !g.rampAt(nx, ny)) ||
                                (!over && isStone.has(k)) || Math.abs(g.standingTop(nx, ny) / S - h) > step + 1e-9) continue;
                        seen.add(k);
                        queue.push([nx, ny]);
                    }
                }
                return seen;
            },
            fromCave = walk([town.front[0]], true),
            // (Its landings: the ends of its row, past it)
            row = stone.map(f => [f.x, f.y]).sort((a, b) => a[0] - b[0] || a[1] - b[1]),
            [dx, dy] = [row[1][0] - row[0][0], row[1][1] - row[0][1]],
            landings = [[row[0][0] - dx, row[0][1] - dy], [row.at(-1)[0] + dx, row.at(-1)[1] + dy]],
            // (From each landing, not over the bridge: down its trail, to the store)
            down = landings.map(l => walk([l], false).has(g.key(c.x, c.y)));
        return {length:stone.length, over:Math.min(...stone.map(f => (g.standingTop(f.x, f.y) - at(f.x, f.y).top) / S)),
            water:stone.filter(f => at(f.x, f.y).stream === 'river').length, reached:stone.every(f => fromCave.has(g.key(f.x, f.y))),
            down, climbable:hc.solids.get('mountain').climbable};
    });
    expect(r).toMatchObject({length:5, reached:true, down:[true, true], climbable:false});
    expect(r.water).toBeGreaterThan(1);
    expect(r.over).toBeGreaterThan(6);
});

test('the brook runs from the river to its drain: its current that way, none back, and full all the way', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, S = hc.TERRAIN_STEPS_PER_METER,
            at = (x, y) => map.has(x, y) ? map.terrain.get(g.key(x, y)) : null,
            drain = [...map.fixtures.values()].find(f => f.subtype === 'drain' && map.has(f.x, f.y)),
            // (Its cells, cut less deep than the river's, by how far each is from the drain)
            brook = t => !!t && t.stream === 'river' && map.reliefAt(t.x, t.y) / S - t.top / S < 0.5,
            dist = new Map([[g.key(drain.x, drain.y), 0]]), queue = [at(drain.x, drain.y)];
        for (let i = 0; i < queue.length; i++) {
            for (const [dx, dy] of hc.hex.dirs) {
                const t = queue[i], n = at(t.x + dx, t.y + dy);
                if (brook(n) && !dist.has(g.key(n.x, n.y))) {
                    dist.set(g.key(n.x, n.y), dist.get(g.key(t.x, t.y)) + 1);
                    queue.push(n);
                }
            }
        }
        // (Once the river by its head has fallen to running steadily: it's laid higher in
        // its rapids than it runs, and while it falls, some of what ran into the brook's
        // head runs back out)
        for (let i = 0; i < 300; i++) {
            g.waterworksStep(g.liveMaps());
            g.flowStep(g.liveMaps());
        }
        let toward = 0, back = 0;
        for (const t of queue) {
            const v = g.world.currents.get(g.key(t.x, t.y)), d = dist.get(g.key(t.x, t.y)),
                next = hc.hex.dirs.find(([dx, dy]) => dist.get(g.key(t.x + dx, t.y + dy)) === d - 1);
            if (!v || !next) continue;
            const [ax, ay] = hc.hex.center(t.x, t.y), [bx, by] = hc.hex.center(t.x + next[0], t.y + next[1]),
                along = v[0] * (bx - ax) + v[1] * (by - ay);
            if (along > 0) toward++;
            if (along < 0) back++;
        }
        // (Its head too: Maynard, 12-11, where it left the river was a dry sill)
        const PER_MM = hc.TERRAIN_CELL_AREA * 1000,
            shallow = queue.filter(t => (g.mixAt(t.x, t.y)?.water ?? 0) / PER_MM < 300).length;
        return {cells:queue.length, toward, back, shallow, river:hc.hex.dirs.some(([dx, dy]) => queue.some(t => {
            const n = at(t.x + dx, t.y + dy);
            return n?.stream === 'river' && !brook(n);
        }))};
    });
    expect(r.cells).toBeGreaterThan(20);
    expect(r).toMatchObject({back:0, river:true, shallow:0});
    expect(r.toward).toBeGreaterThan(r.cells / 2);
});

test('the town\'s buildings\' walls, its rocks and its mountains are called what they are, not by the floor they\'re of', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, names = {};
        for (const t of map.terrain.values()) {
            if (!map.has(t.x, t.y) || !g.isGroundRecord(t)) continue;
            const name = g.namedOf(t)?.name ?? g.surfaceOf(t)?.name;
            (names[t.solid ?? ''] ??= new Set()).add(name);
        }
        return Object.fromEntries(Object.entries(names).map(([s, n]) => [s, [...n]]));
    });
    expect(r).toMatchObject({town_wall:['Building wall'], granite_boulder:['Granite Boulder'], mountain:['Mountain']});
    expect(r['']).toContain('Dirt floor');
    expect(r.path).toContain('Dirt path');
});

test('cliffs: one round the town\'s south edge, the forest rising behind it, and a few in the forest', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, S = hc.TERRAIN_STEPS_PER_METER, c = g.getPlayerCore(),
            earth = t => !!t && !t.stream && !t.solid && !g.isWall(t.x, t.y) && !g.isHole(t.x, t.y),
            faces = [];
        for (const t of map.terrain.values()) {
            if (!map.has(t.x, t.y) || !earth(t)) continue;
            for (const [dx, dy] of hc.hex.dirs.slice(0, 3)) {
                const n = map.terrain.get(g.key(t.x + dx, t.y + dy));
                if (earth(n) && map.has(n.x, n.y) && Math.abs(n.top - t.top) >= 2.4 * S) faces.push(t);
            }
        }
        // (South of the store's counter, below it on the screen, from 8 to 30 cells off)
        const south = faces.filter(t => t.y > c.y && hc.hex.dist(t, c) >= 8 && hc.hex.dist(t, c) <= 30);
        return {faces:faces.length, south:south.length};
    });
    expect(r.faces).toBeGreaterThan(60);
    expect(r.south).toBeGreaterThan(20);
});

test('the chasm is drawn below the ground round it: as high as the lowest of its rim, less a hole\'s depth', async ({page}) => {
    const r = await inTown(page, g => {
        const map = g.gameMap, holes = [...map.terrain.values()].filter(t => map.has(t.x, t.y) && t.surface === 'chasm');
        hc.cfg.VISION.fog = false;
        let above = 0;
        for (const t of holes) {
            const drawn = hc.view.cellZ(t.x, t.y);
            for (const [dx, dy] of hc.hex.dirs) {
                const n = map.terrain.get(g.key(t.x + dx, t.y + dy));
                if (n && !g.isWall(n.x, n.y) && !g.isHole(n.x, n.y) && drawn >= hc.view.cellZ(n.x, n.y)) above++;
            }
        }
        return {holes:holes.length, above};
    });
    expect(r.holes).toBeGreaterThan(50);
    expect(r.above).toBe(0);
});
