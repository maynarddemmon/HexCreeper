/* global board, core, q, meet, personOf */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T} from './helpers.mjs';

/*  Adventurers for hire (Maynard, 12-26): see js/hc/model/Recruits.js and People.js. Your
    character, at level 8, with gold, on open ground 3 from a board; those for hire standing
    round it; window.meet(i), it next to the i-th of them: [the person, its record]. */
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
        g.settleBoards();
        window.personOf = n => g.allPiecesOf('person').find(q => q.folk.id === n.id);
        window.meet = i => {
            const n = g.folkAt(board)[i], q = personOf(n),
                [x, y] = g.neighbors(q.x, q.y).find(([nx, ny]) => g.isOpen(nx, ny) && (!g.pieceAt(nx, ny) || g.pieceAt(nx, ny) === c));
            g.gameMap.board.delete(g.key(c.x, c.y));
            Object.assign(c, {x, y});
            g.gameMap.board.set(g.key(x, y), c.id);
            return [q, n];
        };
    }, [level, gold]);
};

test('some of the adventurers there are stand near the board, at levels near yours; they come and go while nobody\'s looking, and are the same once loaded', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, look = o => o.folkAt(o.fixtureAt(board.x, board.y)).map(n => [n.id, n.name, n.level].join(' ')).join(), out = {},
            stand = o => o.allPiecesOf('person').map(q => [q.folk.id, q.x, q.y].join(' ')).sort().join(), first = look(g), all = board.folk.map(n => n.id);
        out.some = g.folkAt(board).length >= 2 && all.length === 8;
        out.near = board.folk.every(n => n.level >= 5 && n.level <= 9);
        out.names = new Set(board.folk.map(n => n.name)).size;
        out.standing = g.folkAt(board).every(n => {
            const q = personOf(n);
            return q.name === n.name && q.level === n.level && g.cellDist(q, board) <= 5;
        }) && g.allPiecesOf('person').length === g.folkAt(board).length;
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.saved = look(copy) === first && stand(copy) === stand(g);
        // In sight, nobody comes or goes
        g.turn += 5000;
        g.settleBoards();
        out.seen = look(g) === first;
        g.turn -= 5000;
        g.inSight = () => false;
        const levels = new Map(board.folk.map(n => [n.id, n.level])), seen = new Set();
        out.always = true;
        for (let i = 0; i < 20; i++) {
            g.turn += 200;
            g.settleBoards();
            const here = g.folkAt(board).map(n => n.id).sort().join();
            seen.add(here);
            if (g.folkAt(board).length < 2 || g.allPiecesOf('person').map(q => q.folk.id).sort().join() !== here) out.always = false;
        }
        out.change = seen.size > 3;
        out.people = board.folk.map(n => n.id).join() === all.join();
        out.up = board.folk.every(n => n.level >= levels.get(n.id)) && board.folk.some(n => n.level > levels.get(n.id));
        return out;
    });
    expect(r).toEqual({some:true, near:true, names:8, standing:true, saved:true, seen:true, always:true, change:true, people:true, up:true});
});

test('nobody fights them, and nothing hurts them: no blow, shot or step into them, no harm, no effect; and the enemies pass them over', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, [q] = meet(0), was = [q.x, q.y, g.hpOf(q)], out = {};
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
        const g = hc.app.game, [n] = g.folkAt(board), at = (level, attitude, cha = 10) => {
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

test('hiring takes the gold, and they join you where they stand, at their level; no more than a quarter of your level of them, nor from afar, nor without the gold, nor one who\'s done with you', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, far = personOf(g.folkAt(board).find(n => g.cellDist(personOf(n), core) > 1));
        out.far = g.hireProblem(core, far);
        const [q, n] = meet(0), gold = g.countOf(core, 'gold_coin'), price = g.hirePrice(core, n), at = [q.x, q.y].join();
        n.attitude = -20;
        out.spurned = [g.hireProblem(core, q), g.persuadeProblem(core, q)];
        n.attitude = 0;
        g.setGold(1);
        out.poor = g.hireProblem(core, q);
        g.setGold(gold);
        out.hired = g.playerHire(core, q);
        out.paid = gold - g.countOf(core, 'gold_coin') === price;
        out.is = [q.owner, [q.x, q.y].join() === at, q.level === n.level, q.parentId === core.id, g.orderOf(q), q.statPoints.available, g.followers().includes(q)];
        out.joined = g.followersJoined;
        out.gone = !board.folk.includes(n);
        g.inSight = () => false;
        g.settleBoards();
        out.replaced = board.folk.length;
        core.ap = 1000;
        const [m] = meet(0);
        out.second = g.playerHire(core, m);
        core.ap = 1000;
        out.most = [g.followersMost(), g.hireProblem(core, meet(0)[0])];
        out.part = [g.partWith(core), g.partWith(q), g.followers().length];
        return out;
    });
    expect(r).toEqual({
        far:'player', spurned:['spurned', 'spurned'], poor:'gold', hired:true, paid:true, is:['player', true, true, true, 'follow', 0, true],
        joined:1, gone:true, replaced:8, second:true, most:[2, 'many'], part:[false, true, 1]
    });
});

test('failing to persuade them, they think less of you, and can\'t be asked again for a while; persuaded, they come for nothing; Influence learns', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [], [q, n] = meet(0), gold = g.countOf(core, 'gold_coin'), xp = () => core.skills.influence?.xp ?? 0,
            r = g.playerPersuade(core, q);
        out.push([r.success, n.attitude, g.persuadeProblem(core, q), g.askAgainIn(n) > 90, g.playerPersuade(core, q), xp() > 0]);
        g.turn += 100;
        core.ap = 1000;
        g.combatRoll = () => 0;
        out.push([g.persuadeProblem(core, q), g.playerPersuade(core, q).success, g.followers()[0] === q, g.countOf(core, 'gold_coin') === gold]);
        return out;
    });
    expect(r).toEqual([[false, -3, 'cooldown', true, null, true], ['', true, true, true]]);
});

test('stepping into one of them talks to them, to hire or persuade; into the board, it lists who\'s here and away, and your followers, to part with', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('Escape');
    const [name, price] = await page.evaluate(() => {
        const g = hc.app.game, [q, n] = meet(0);
        g.selectedId = core.id;
        window.q = q;
        return [q.name, g.hirePrice(core, n)];
    });
    expect(await page.evaluate(() => hc.statusText.statusAt(q.x, q.y))).toContain(T('status-talk'));
    await page.evaluate(() => hc.app.stepInto(core, q.x, q.y));
    await page.getByRole('button', {name:T('btn-hire', price) + ': ' + name}).click();
    await expect(page.getByText(T('hire-hired', name)).filter({visible:true})).toBeVisible();
    await page.keyboard.press('Escape');
    await page.evaluate(() => {
        const g = hc.app.game, [x, y] = g.neighbors(board.x, board.y).find(([nx, ny]) => g.isOpen(nx, ny) && !g.pieceAt(nx, ny));
        g.gameMap.board.delete(g.key(core.x, core.y));
        Object.assign(core, {x, y});
        g.gameMap.board.set(g.key(x, y), core.id);
        hc.app.stepInto(core, board.x, board.y);
    });
    await expect(page.getByText(T('hire-away')).filter({visible:true})).toBeVisible();
    const part = sure => page.getByRole('button', {name:T(sure ? 'btn-part-sure' : 'btn-part') + ': ' + name});
    await part(false).click();
    await part(true).click();
    expect(await page.evaluate(() => hc.app.game.followers().length)).toBe(0);
});

test('a follower\'s name is shown as it was typed, on the board and the character sheet, and what they are past it, however long it is', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('Escape');
    for (const name of ['Lorne <b>&amp;</b> co.', 'Lorne of the <i>Long & Winding</i> Hall, Sworn to the Deep']) {
        const who = await page.evaluate(name => {
            const g = hc.app.game, q = g.followers()[0] ?? meet(0)[0];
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
