import {test, expect} from '@playwright/test';
import {startGame, clearBoard, cellOnPage} from './helpers.mjs';

test.beforeEach(async ({page}) => {
    await startGame(page);
    await clearBoard(page);
});

test('a group stands for its trees of enemies, groups in it included', async ({page}) => {
    const r = await page.evaluate(() => {
        // A tree as text: enemy(below, ...)
        const text = n => n.enemyId + (n.below.length ? '(' + n.below.map(text).join(',') + ')' : '');
        return ['goblin', 'goblin_trio', 'goblin_pack', 'nothing'].map(id => hc.enemyTrees(id)?.map(text) ?? null);
    });
    expect(r).toEqual([
        ['goblin'],
        ['goblin_reaver(goblin,goblin)'],
        ['goblin_reaver(goblin_reaver(goblin,goblin),goblin_reaver(goblin,goblin),goblin_reaver(goblin,goblin))'],
        null
    ]);
});

test('groups that can\'t be used are left out, with an error', async ({page}) => {
    const errors = [];
    page.on('console', m => {if (m.type() === 'error') errors.push(m.text());});
    const kept = await page.evaluate(() => {
        hc.defineEnemies({a:{name:'A', species:'human'}, b:{name:'B', species:'human'}}, {
            ok:{name:'OK', members:['a', {b:['a', 'pair']}]},
            pair:{name:'Pair', members:['a', 'b']},
            unknown:{name:'Unknown', members:['c']},
            below:{name:'Below', members:[{pair:['a']}]},
            self:{name:'Self', members:[{a:['loop']}]},
            loop:{name:'Loop', members:['self']},
            a:{name:'Clash', members:['b']},
            shape:{name:'Shape', members:[{a:'b'}]},
            empty:{name:'Empty', members:[]}
        });
        const out = hc.enemyGroups.list().map(g => g.id);
        // Back to init.json5's
        return new Promise(done => hc.maps.loadIndex(data => {
            hc.defineEnemies(data.enemies, data.enemyGroups);
            done(out);
        }));
    });
    expect(kept.sort()).toEqual(['ok', 'pair']);
    for (const id of ['unknown', 'below', 'self', 'loop', 'a', 'shape', 'empty']) {
        expect(errors.some(e => e.includes(id))).toBe(true);
    }
});

test('a group spawns at the first spot it fits at, as one band, and keeps its ids when saved', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game;
        // No room at (20, 0): walled round.
        for (const {x, y} of hc.hex.disk(20, 0, 2)) if (x !== 20 || y !== 0) g.gameMap.terrain.set(g.key(x, y), g.makeWall(x, y, 'boulder'));
        const pieces = g.gameMap.spawnGenerator.spawnGroup('goblin_pack', [[20, 0], [-20, 0]]),
            leader = pieces[0],
            copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        return {
            count:pieces.length,
            at:[leader.x, leader.y],
            leaderKids:g.children(leader).length,
            rank:leader.rank,
            ids:[...new Set(pieces.map(p => p.enemyId))],
            bands:[...new Set(pieces.map(p => p.band))].length,
            saved:[copy.pieces.get(leader.id).enemyId, copy.pieces.get(leader.id).band === leader.band],
            nextBand:copy.newBand() > leader.band,
            nowhere:g.gameMap.spawnGenerator.spawnGroup('goblin_pack', [[20, 0]])
        };
    });
    expect(r).toEqual({count:10, at:[-20, 0], leaderKids:3, rank:3, ids:['goblin_reaver', 'goblin'], bands:1, saved:['goblin_reaver', true], nextBand:true, nowhere:null});
});

test('hovering over a named enemy you can see says what it is', async ({page}) => {
    await page.evaluate(() => {
        const g = hc.app.game;
        g.gameMap.spawnGenerator.spawnGroup('goblin', [[2, 0]]);
        hc.app.centerOn(false);
    });
    await page.mouse.move(...await cellOnPage(page, 2, 0));
    await expect(page.getByText(/^Goblin \(level 1\)\nA small humanoid/).filter({visible:true})).toBeVisible();
});

test('a map can have its enemies some levels higher than their kind (Maynard, 12-25): stronger, more skilled, with more HP and worth more, as a character of that level would be', async ({page}) => {
    const r = await page.evaluate(() => {
        const g = hc.app.game, spawns = g.gameMap.spawnGenerator, was = spawns.attrs,
            made = (id, enemyLevels, x) => {
                spawns.attrs = {...was, enemyLevels};
                const [p] = spawns.spawnGroup(id, [[x, 0]]);
                spawns.attrs = was;
                const {str, dex, con, agl} = p.stats;
                return {level:p.level, hp:g.hpShown(p), max:g.maxHpShown(p), xp:p.xpValue, str, dex, con, agl,
                    hits:g.skillLevel(p, g.attackSkill(p, null)), dodge:g.skillLevel(p, 'dodge')};
            };
        return {orc:made('orc', 0, -20), up:made('orc', 6, -26), archer:made('goblin_archer', 0, -32), upArcher:made('goblin_archer', 6, -38)};
    });
    expect(r.up.level).toBe(r.orc.level + 6);
    expect(r.up.hp).toBe(r.up.max);
    for (const k of ['max', 'xp', 'str', 'con', 'agl', 'hits', 'dodge']) expect([k, r.up[k] > r.orc[k]]).toEqual([k, true]);
    expect(r.up.dex).toBe(r.orc.dex);
    expect(r.upArcher.dex).toBeGreaterThan(r.archer.dex);
    expect(r.upArcher.str).toBe(r.archer.str);
});
