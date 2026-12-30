/* global board, core, q, meet, ways, wayTo, sayTo, lastSaid */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, sayBtn, readData, T} from './helpers.mjs';

/*  People for hire (Maynard, 12-26; 12-29, each somebody in particular, talked to: see
    js/hc/model/Recruits.js, Talks.js and People.js). Your character, at level 8, with gold,
    on open ground, with a board 3 off; three of the data's for hire standing about it (Dirk,
    Brannoc and Pell); window.meet(id), it next to one of them: [the person, what's kept of
    them]. */
const setUp = async (page, level = 8, gold = 5000) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(([level, gold]) => {
        const g = hc.app.game, c = window.core = g.getPlayerCore();
        g.raiseLevel(c, level - c.level);
        c.stats.cha = 10;
        g.setGold(gold);
        const f = window.board = g.makeFixture(c.x + 3, c.y, 'hiring_board');
        f.revealedAt = 0;
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        c.ap = 1000;
        g.combatRoll = () => 0.99; // (rolls 100)
        [['dirk', 4, 3], ['brannoc', -4, 3], ['pell', 0, -5]].forEach(([id, x, y]) => {
            const {name, species, background, level} = hc.personae.get(id);
            g.addPerson(x, y, {name, species, backgrounds:[background], level}).persona = id;
        });
        g.scaleHirelings();
        window.meet = id => {
            const q = g.personaPiece(id),
                [x, y] = g.neighbors(q.x, q.y).find(([nx, ny]) => g.isOpen(nx, ny) && (!g.pieceAt(nx, ny) || g.pieceAt(nx, ny) === c));
            g.gameMap.board.delete(g.key(c.x, c.y));
            Object.assign(c, {x, y});
            g.gameMap.board.set(g.key(x, y), c.id);
            g.piecesMoved();
            return [q, g.forHireOf(q).n];
        };
    }, [level, gold]);
};

test('the eighteen for hire are each somebody, one of each background, about the town from the start, within 20 hexes of the fire; their levels go with yours, within 3 till you\'re level 10, and never over 12', async ({page}) => {
    const problems = await startGame(page, {realData:true});
    expect(problems.warnings.filter(w => /People|people/.test(w))).toEqual([]);
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
        hc.app.startMap(m, 5, null);
        const g = hc.app.game, c = g.getPlayerCore(), fire = [...g.gameMap.fixtures.values()].find(f => f.subtype === 'fire_pit'),
            folk = () => g.folkForHire(), levels = () => folk().map(n => n.level - c.level),
            out = {
                n:folk().length, names:new Set(folk().map(n => n.name)).size,
                backgrounds:new Set(folk().map(n => n.backgrounds.at(-1).id)).size,
                // (Their lanterns off: Maynard, 12-29, the square was much too bright)
                dark:g.allPiecesOf('person').every(q => q.inventory.items.filter(it => g.itemKind(it).burns).every(it => it.off)),
                near:folk().every(n => hc.hexDist(n.piece, fire) <= 20), tavern:folk().filter(n => hc.hexDist(n.piece, fire) > 6).length,
                levels:[]
            },
            at = level => {
                g.raiseLevel(c, level - c.level);
                g.playerWait();
                for (const p of g.piecesOf('enemy')) g.removePiece(p);
                const ls = levels();
                out.levels.push([c.level, Math.min(...ls), Math.max(...ls), Math.max(...folk().map(n => n.level))]);
            };
        out.levels.push([c.level, Math.min(...levels()), Math.max(...levels()), Math.max(...folk().map(n => n.level))]);
        for (const level of [5, 10, 20]) at(level);
        done(out);
    })));
    expect(r).toMatchObject({n:18, names:18, backgrounds:18, near:true, dark:true});
    expect(r.tavern).toBeGreaterThan(4);
    // (At level 1 none's below it; then from 3 under to 2 over; then 12 at most: all of them, in time)
    expect(r.levels).toEqual([[1, 0, 2, 3], [5, -3, 2, 7], [10, -3, 2, 12], [20, -8, -8, 12]]);
});

test('nobody fights them, and nothing hurts them: no blow, shot or step into them, no harm, no effect; and the enemies pass them over', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, [q] = meet('dirk'), was = [q.x, q.y, g.hpOf(q)], out = {};
        out.targets = g.attackTargets(core).some(t => t.target === q);
        out.at = [g.attackAt(core, q.x, q.y), g.thingAt(core, q.x, q.y), g.attackOption(core, q)];
        out.step = [g.legalMoves(core).some(m => m.x === q.x && m.y === q.y), g.playerAct(core, q.x, q.y)];
        g.damage(q, 99, core);
        g.dealHarm(q, {parts:[{type:'fire', crit:0, dmg:99}], total:99});
        g.addEffect(q, 'exhausted', 5);
        out.sight = g.enemyInSight();
        const e = g.addPiece('core', 'enemy', ...g.neighbors(q.x, q.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y)));
        out.foes = [g.isFoe(e, q), g.isFoe(q, core), g.isFoe(e, core), g.attackOption(e, q)];
        for (let i = 0; i < 5; i++) g.playerWait();
        out.same = [q.x, q.y, g.hpOf(q)].join() === was.join() && g.pieces.has(q.id) && !(q.effects ?? []).length;
        return out;
    });
    expect(r).toEqual({
        targets:false, at:[null, null, null], step:[false, false], sight:false, foes:[false, false, true, null], same:true
    });
});

test('what one thinks of you goes by your level next to theirs and how it\'s gone before; it sets the price, 150 gold a level, and how likely they are to be persuaded', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, [, n] = meet('dirk'), at = (level, attitude, cha = 10) => {
            Object.assign(n, {level, attitude});
            core.stats.cha = cha;
            const out = [g.attitudeOf(core, n).attitude, g.persuadeChance(core, n), g.hirePrice(core, n) / g.rule('hirePrice', {level:1, attitude:0, haggle:g.skillValue(core, 'haggle')})];
            return out.map(v => Math.round(v * 10) / 10);
        };
        return {even:at(8, 0), below:at(6, 0), above:at(9, 0), failed:at(8, -3), charming:at(8, 0, 14), done:at(8, -10), devoted:at(8, 10)};
    });
    // (Untrained in Influence: nothing for its level)
    expect(r).toEqual({even:[0, 25, 8], below:[2, 35, 4.8], above:[-1, 20, 9.9], failed:[-3, 10, 10.4], charming:[0, 45, 8], done:[-10, 0, 16], devoted:[10, 100, 0]});
});

test('hiring takes the gold, and no action points, and they join you where they stand, at their level; no more than a quarter of your level of them, nor from afar, nor without the gold, nor one who\'s done with you; one who\'s joined isn\'t put back in town, till you part', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {};
        meet('dirk');
        out.far = g.hireProblem(core, g.personaPiece('pell'));
        const [q, n] = meet('dirk'), gold = g.countOf(core, 'gold_coin'), price = g.hirePrice(core, n), at = [q.x, q.y].join(), level = q.level;
        n.attitude = -20;
        out.spurned = [g.hireProblem(core, q), g.persuadeProblem(core, q)];
        n.attitude = 0;
        g.setGold(1);
        out.poor = g.hireProblem(core, q);
        g.setGold(gold);
        core.ap = 0;
        out.hired = g.playerHire(core, q);
        out.paid = gold - g.countOf(core, 'gold_coin') === price;
        out.is = [q.owner, [q.x, q.y].join() === at, q.level === level, q.parentId === core.id, g.orderOf(q), q.statPoints.available, g.followers().includes(q)];
        out.joined = [g.followersJoined, g.talks.dirk.joined, g.folkForHire().map(o => o.id).sort()];
        const [m] = meet('brannoc');
        out.second = g.playerHire(core, m);
        out.most = [g.followersMost(), g.hireProblem(core, meet('pell')[0])];
        // (One who's joined isn't put in town again; saved so)
        g.settlePersonae();
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.kept = [g.personaPiece('dirk').owner, g.talks.dirk.joined, g.allPiecesOf('person').filter(o => o.persona === 'dirk').length];
        // Parted with away from home (the town isn't in play here): gone, thinking the less
        // of you, to be for hire again once they're back there
        const d = g.personaPiece('dirk');
        out.part = [g.partWith(g.getPlayerCore()), g.partWith(d), g.followers().length, g.pieces.has(d.id), g.talks.dirk.joined, g.talks.dirk.attitude];
        return out;
    });
    expect(r).toEqual({
        far:'player', spurned:['spurned', 'spurned'], poor:'gold', hired:true, paid:true, is:['player', true, true, true, 'follow', 0, true],
        joined:[1, true, ['brannoc', 'pell']], second:true, most:[2, 'many'], kept:['player', true, 0],
        part:[false, true, 1, false, false, -4]
    });
});

test('failing to persuade them, they think less of you, and can\'t be asked again for a while; persuaded, they come for nothing; Influence learns', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [], [q, n] = meet('dirk'), gold = g.countOf(core, 'gold_coin'), xp = () => core.skills.influence?.xp ?? 0,
            r = g.playerPersuade(core, q);
        out.push([r.success, n.attitude, g.persuadeProblem(core, q), g.askAgainIn(n) > 90, g.playerPersuade(core, q), xp() > 0]);
        g.turn += 100;
        g.combatRoll = () => 0;
        out.push([g.persuadeProblem(core, q), g.playerPersuade(core, q).success, g.followers()[0] === q, g.countOf(core, 'gold_coin') === gold]);
        return out;
    });
    expect(r).toEqual([[false, -3, 'cooldown', true, null, true], ['', true, true, true]]);
});

test('stepping into one of them talks to them: what they are and think of you, and what you can say; asked, they say what they\'d come for; turned down when asked to come for nothing, they can still be paid, and join; the board lists who\'s for hire, and your followers, to part with', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('Escape');
    const [name, price, who] = await page.evaluate(() => {
        const g = hc.app.game, [q, n] = meet('dirk');
        g.selectedId = core.id;
        window.q = q;
        return [q.name, g.hirePrice(core, n), hc.hireText.whoText(q)];
    });
    expect(await page.evaluate(() => hc.statusText.statusAt(q.x, q.y))).toContain(T('status-talk'));
    await page.evaluate(() => hc.app.stepInto(core, q.x, q.y));
    // (What's said, and where that leads; and what they say to it, there to be read)
    const say = async (way, node) => {
        await (await sayBtn(page, 'dirk', way)).click();
        const [at, text] = await page.evaluate(() => [hc.app.game.talks.dirk.node, lastSaid('dirk')]);
        expect(at).toBe(node);
        await expect(page.getByText(name + ': ' + text, {exact:true}).filter({visible:true}).last()).toBeVisible();
        return text;
    };
    await expect(page.getByText(who, {exact:true}).filter({visible:true})).toBeVisible();
    await expect(page.getByText(/^Attitude: /).filter({visible:true})).toBeVisible();
    expect(await say('terms', 'terms')).toContain(String(price));
    // (Short of it, it's offered, but can't be said)
    expect(await page.evaluate(() => {
        const g = hc.app.game, had = g.countOf(core, 'gold_coin');
        g.setGold(7);
        const short = wayTo('dirk', 'hire').why;
        g.setGold(had);
        return [short, wayTo('dirk', 'hire').why];
    })).toEqual([expect.stringContaining('7'), null]);
    // (It rolls 100: not persuaded, and not to be asked again yet)
    await say('persuade', 'refused');
    await say('terms', 'terms');
    expect(await page.evaluate(() => ways('dirk'))).not.toContain('persuade');
    const [dearer, asked] = await page.evaluate(() => [hc.app.game.hirePrice(core, hc.app.game.forHireOf(q).n), wayTo('dirk', 'hire').say]);
    expect(dearer).toBeGreaterThan(price);
    expect(asked).toContain(String(dearer));
    // (Their answer, and nothing more to say)
    await say('hire', 'joined');
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(page.locator('.myt-ConverseDialog').filter({visible:true})).toHaveCount(0);
    expect(await page.evaluate(() => q.owner)).toBe('player');
    await page.evaluate(() => {
        const g = hc.app.game, [x, y] = g.neighbors(board.x, board.y).find(([nx, ny]) => g.isOpen(nx, ny) && !g.pieceAt(nx, ny));
        g.gameMap.board.delete(g.key(core.x, core.y));
        Object.assign(core, {x, y});
        g.gameMap.board.set(g.key(x, y), core.id);
        hc.app.stepInto(core, board.x, board.y);
    });
    await expect(page.getByText(T('hire-here')).filter({visible:true})).toBeVisible();
    await expect(page.getByText(/^Brannoc: /).filter({visible:true})).toBeVisible();
    const part = sure => page.getByRole('button', {name:T(sure ? 'btn-part-sure' : 'btn-part') + ': ' + name});
    await part(false).click();
    await part(true).click();
    expect(await page.evaluate(() => hc.app.game.followers().length)).toBe(0);
});

test('your character can talk to a follower who was for hire, from two hexes off, to part ways: in town they\'re for hire again where they stand, thinking no less of you; left anywhere else they think 4 less, and are back in town', async ({page}) => {
    await startGame(page, {realData:true});
    await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
        hc.app.startMap(m, 5, null);
        // (Next to Dirk, on the tavern's floor: not up on its wall)
        const g = hc.app.game, c = window.core = g.getPlayerCore(), q = window.q = g.personaPiece('dirk'),
            [x, y] = g.neighbors(q.x, q.y).find(([nx, ny]) => g.isOpen(nx, ny) && !g.pieceAt(nx, ny) && Math.abs(g.riseOf(q.x, q.y, nx, ny)) < 0.5);
        g.raiseLevel(c, 7);
        g.setGold(9000);
        g.gameMap.board.delete(g.key(c.x, c.y));
        Object.assign(c, {x, y});
        g.gameMap.board.set(g.key(x, y), c.id);
        g.piecesMoved();
        g.scaleHirelings();
        g.selectedId = c.id;
        hc.view.draw();
        done();
    })));
    const hired = await page.evaluate(() => {
        const g = hc.app.game;
        g.playerTalk(core, q);
        sayTo('dirk', 'terms');
        // Yours: your character talks to them, and they to nobody of yours (to others for
        // hire, as anybody of yours does: from near enough)
        const other = g.personaPiece('brannoc');
        return [sayTo('dirk', 'hire'), q.owner, ways('dirk'),
            !!g.talkerOf(core, q), !!g.talkerOf(q, core), !!g.talkerOf(q, other) !== g.nearToTalk(q, other)];
    });
    expect(hired).toEqual([{close:false, over:true, open:null}, 'player', ['parting'], true, false, false]);
    // The follower's menu has Talk (M), which opens it; your character's hasn't
    const talkItem = () => page.evaluate(() => {
        hc.view.draw();
        return [...document.querySelectorAll('[role=menuitem]')].filter(e => e.textContent.startsWith('Talk')).map(e => [e.textContent, e.checkVisibility({visibilityProperty:true})]);
    });
    await page.keyboard.press('Enter');
    expect(await talkItem()).toEqual([[T('btn-talk') + ' (M)', false]]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('m');
    await page.evaluate(() => {
        hc.app.game.selectedId = q.id;
        hc.view.draw();
    });
    await page.keyboard.press('Enter');
    expect(await talkItem()).toEqual([[T('btn-talk') + ' (M)', true]]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('m');
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveCount(1);
    await expect(await sayBtn(page, 'dirk', 'parting')).toBeVisible();
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        hc.app.game.selectedId = core.id;
        hc.view.draw();
    });
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, level = q.level, at = [q.x, q.y].join();
        g.playerTalk(core, q);
        sayTo('dirk', 'parting');
        out.asked = lastSaid('dirk');
        out.parted = [sayTo('dirk', 'part'), q.owner, [q.x, q.y].join() === at, q.level === level, g.talks.dirk.attitude, g.talks.dirk.joined,
            lastSaid('dirk'), g.folkForHire().some(n => n.id === 'dirk')];
        // Hired again, and left in the caverns: back in the tavern, the same Dirk
        g.playerTalk(core, q);
        sayTo('dirk', 'terms');
        sayTo('dirk', 'hire');
        const b = g.world.bridges.byId.get('caverns_1/town:cave_mouth'), [cx, cy] = [b.cells[0].x + hc.hex.dirs[b.face[0]][0], b.cells[0].y + hc.hex.dirs[b.face[0]][1]];
        g.world.board.delete(g.key(q.x, q.y));
        [q.x, q.y] = [cx, cy];
        g.world.board.set(g.key(cx, cy), q.id);
        g.placed(q);
        // (Your character out of the tavern, so there's room for him in it)
        g.world.board.delete(g.key(core.x, core.y));
        [core.x, core.y] = [-2, 5];
        g.world.board.set(g.key(-2, 5), core.id);
        g.piecesMoved();
        const board = [...g.gameMap.fixtures.values()].find(f => f.subtype === 'bar_counter');
        out.away = [q.mapId, g.partWith(q), q.owner, q.mapId, hc.hexDist(q, board) <= 4, q.level === level, g.talks.dirk.attitude, g.pieces.get(q.id) === q];
        return out;
    });
    // (What they say of it in town)
    const inTown = node => readData('people/hireling.json5', {real:true}).nodes[node].says.find(s => s.shown === 'npc.home').text;
    expect(r.asked).toBe(inTown('parting'));
    expect(r.parted).toEqual([{close:false, over:true, open:null}, 'person', true, true, 0, false, inTown('parted'), true]);
    expect(r.away).toEqual(['caverns_1', true, 'person', 'town', true, true, -4, true]);
});

test('one you part with, selected, isn\'t any more: your character is; nothing affects them any longer, nor do they take orders; and a game saved with one selected loads with your character', async ({page}) => {
    await startGame(page, {realData:true});
    const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
        hc.app.startMap(m, 5, null);
        const g = hc.app.game, out = {}, core = g.getPlayerCore(), q = g.personaPiece('dirk'),
            who = () => g.getSelected()?.id === core.id ? 'core' : g.getSelected()?.name;
        Object.assign(q, {owner:'player', parentId:core.id});
        g.talks.dirk = {...g.talks.dirk, joined:true, attitude:0, scratch:{}, talks:0, transcript:[]};
        g.recomputeRanks();
        g.startSleeping(q);
        g.setOrder(q, 'fight');
        g.selectedId = q.id;
        out.before = [who(), g.isAsleep(q), g.orderOf(q)];
        out.after = [g.partWith(q), who(), g.pieces.get(q.id) === q, q.owner, g.isDown(q), q.effects, 'order' in q, 'trailing' in q];
        g.selectedId = q.id;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.loaded = who();
        done(out);
    })));
    expect(r).toEqual({
        before:['Dirk', true, 'fight'], after:[true, 'core', true, 'person', false, [], false, false], loaded:'core'
    });
});

test('a follower\'s name is shown as it was typed, on the board and the character sheet, and what they are past it, however long it is', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('Escape');
    for (const name of ['Lorne <b>&amp;</b> co.', 'Lorne of the <i>Long & Winding</i> Hall, Sworn to the Deep']) {
        const who = await page.evaluate(name => {
            const g = hc.app.game, q = g.followers()[0] ?? meet('dirk')[0];
            if (!g.followers().length) g.playerHire(core, q);
            q.name = name;
            g.selectedId = core.id;
            const [x, y] = g.neighbors(board.x, board.y).find(([nx, ny]) => g.isOpen(nx, ny) && (!g.pieceAt(nx, ny) || g.pieceAt(nx, ny) === core));
            g.gameMap.board.delete(g.key(core.x, core.y));
            Object.assign(core, {x, y});
            g.gameMap.board.set(g.key(x, y), core.id);
            hc.app.stepInto(core, board.x, board.y);
            return hc.hireText.whoText(q);
        }, name);
        const part = page.getByRole('button', {name:T('btn-part') + ': ' + name}), [a, b, c] = await Promise.all([
            page.getByText(name, {exact:true}).filter({visible:true}), page.getByText(who, {exact:true}).filter({visible:true}), part
        ].map(at => at.boundingBox()));
        expect(b.x).toBeGreaterThan(a.x + a.width);
        expect(c.x).toBeGreaterThan(b.x + b.width);
        await page.keyboard.press('Escape');
    }
    // (With only one of yours, the sheet's title is its name)
    const name = 'Tess <b>& co.';
    await page.evaluate(name => {
        const g = hc.app.game;
        for (const q of g.followers()) g.partWith(q);
        core.name = name;
        hc.view.draw();
    }, name);
    await page.keyboard.press('h');
    await expect(page.getByText(name, {exact:true}).filter({visible:true}).first()).toBeVisible();
});
