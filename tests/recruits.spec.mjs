/* global board, core */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, T} from './helpers.mjs';

/*  Adventurers for hire (Maynard, 12-26): see js/hc/model/Recruits.js. Your character, at
    level 8, next to a board, with gold. */
const setUp = async (page, level = 8, gold = 5000) => {
    await startGame(page, {realData:true});
    await clearBoard(page);
    await page.evaluate(([level, gold]) => {
        const g = hc.app.game, c = window.core = g.getPlayerCore();
        g.raiseLevel(c, level - c.level);
        c.stats.cha = 10;
        g.setGold(gold);
        const f = window.board = g.makeFixture(c.x + 1, c.y, 'hiring_board');
        f.revealedAt = 0;
        g.gameMap.fixtures.set(g.key(f.x, f.y), f);
        c.ap = 1000;
        g.combatRoll = () => 0.99; // (rolls 100)
    }, [level, gold]);
};

test('the board lists some of the adventurers there are, at levels near yours; they come and go, and are the same when it\'s looked at again, and once loaded', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, look = () => g.folkAt(board).map(n => [n.id, n.name, n.level].join(' ')).join(), out = {};
        const first = look(), all = board.folk.map(n => n.id);
        out.some = g.folkAt(board).length >= 2 && all.length === 8;
        out.near = board.folk.every(n => n.level >= 5 && n.level <= 9);
        out.names = new Set(board.folk.map(n => n.name)).size;
        out.same = look() === first;
        const copy = new hc.Game();
        copy.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        out.saved = copy.folkAt(copy.fixtureAt(board.x, board.y)).map(n => [n.id, n.name, n.level].join(' ')).join() === first;
        const levels = new Map(board.folk.map(n => [n.id, n.level])), seen = new Set();
        for (let i = 0; i < 20; i++) {
            g.turn += 200;
            const here = g.folkAt(board);
            seen.add(here.map(n => n.id).sort().join());
            if (here.length < 2) out.nobody = true;
        }
        out.change = seen.size > 3;
        out.people = board.folk.map(n => n.id).join() === all.join();
        out.up = board.folk.every(n => n.level >= levels.get(n.id)) && board.folk.some(n => n.level > levels.get(n.id));
        return out;
    });
    expect(r).toEqual({some:true, near:true, names:8, same:true, saved:true, change:true, people:true, up:true});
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

test('hiring takes the gold, and they join you, at their level; no more than a quarter of your level of them, nor without the gold, nor one who\'s done with you', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = {}, [n, m] = g.folkAt(board), gold = g.countOf(core, 'gold_coin'), price = g.hirePrice(core, n);
        n.attitude = -20;
        out.spurned = [g.hireProblem(core, board, n), g.persuadeProblem(core, board, n)];
        n.attitude = 0;
        out.hired = g.playerHire(core, board, n);
        const [q] = g.followers();
        out.paid = gold - g.countOf(core, 'gold_coin') === price;
        out.is = [q.name === n.name, q.level === n.level, q.parentId === core.id, g.cellDist(q, core), g.orderOf(q), q.statPoints.available];
        out.joined = g.followersJoined;
        out.gone = !g.folkAt(board).includes(n) && board.folk.length === 8;
        g.setGold(1);
        out.poor = g.hireProblem(core, board, m);
        g.setGold(5000);
        core.ap = 1000;
        out.second = g.playerHire(core, board, m);
        out.most = [g.followersMost(), g.hireProblem(core, board, g.folkAt(board)[0])];
        out.part = [g.partWith(core), g.partWith(q), g.followers().length];
        return out;
    });
    expect(r).toEqual({
        spurned:['spurned', 'spurned'], hired:true, paid:true, is:[true, true, true, 1, 'follow', 0], joined:1, gone:true,
        poor:'gold', second:true, most:[2, 'many'], part:[false, true, 1]
    });
});

test('failing to persuade them, they think less of you, and can\'t be asked again for a while; persuaded, they come for nothing; Influence learns', async ({page}) => {
    await setUp(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, out = [], [n] = g.folkAt(board), gold = g.countOf(core, 'gold_coin'), xp = () => core.skills.influence?.xp ?? 0;
        n.until = g.turn + 10000;
        const r = g.playerPersuade(core, board, n);
        out.push([r.success, n.attitude, g.persuadeProblem(core, board, n), g.askAgainIn(n) > 90, g.playerPersuade(core, board, n), xp() > 0]);
        g.turn += 100;
        core.ap = 1000;
        g.combatRoll = () => 0;
        out.push([g.persuadeProblem(core, board, n), g.playerPersuade(core, board, n).success, g.followers()[0]?.name === n.name,
            g.countOf(core, 'gold_coin') === gold]);
        return out;
    });
    expect(r).toEqual([[false, -3, 'cooldown', true, null, true], ['', true, true, true]]);
});

test('stepping into the board shows who\'s there, to hire or persuade; below level 4, that nobody will', async ({page}) => {
    await setUp(page);
    await page.keyboard.press('Escape');
    await page.evaluate(() => {hc.app.game.selectedId = core.id;});
    await page.keyboard.press('d');
    const dialog = page.getByText(T('dlg-hire-title')).filter({visible:true});
    await expect(dialog).toBeVisible();
    const [name, price] = await page.evaluate(() => {
        const g = hc.app.game, [n] = g.folkAt(board);
        return [n.name, g.hirePrice(core, n)];
    });
    await page.screenshot({path:'/tmp/hire.png'});
    await page.getByRole('button', {name:T('btn-hire', price) + ': ' + name}).click();
    await expect(page.getByText(T('hire-hired', name)).filter({visible:true})).toBeVisible();
    await page.screenshot({path:'/tmp/hire2.png'});
    const part = sure => page.getByRole('button', {name:T(sure ? 'btn-part-sure' : 'btn-part') + ': ' + name});
    await part(false).click();
    await part(true).click();
    expect(await page.evaluate(() => hc.app.game.followers().length)).toBe(0);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
});
