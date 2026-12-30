/*  Talks (Maynard, 12-29; see Talks.js): conversations with people who have something of
    their own to say, each a graph with one pointer that stays put between talks; what's said
    sets scratch values, which move the quests on; and how the game starts, with the elder
    Zem. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, cellOnPage, sheetTab, tabBtn, CLOSE, T} from './helpers.mjs';

const QUESTS = {
    q:{
        scratch:{asked:false, told:false},
        start:['hear'],
        nodes:{
            hear:{title:'Hear her out', exits:[{when:'scratch.asked', to:'look'}]},
            look:{title:'Look about', exits:[{when:'turn >= 3', to:'report'}]},
            report:{title:'Tell her', exits:[{when:'scratch.told', to:'done', xp:5}]},
            done:{title:'Done'}
        }
    }
};

const PEOPLE = {
    ada:{
        name:'Ada', species:'human', background:'hermit', level:2, at:{map:'endless', place:'nowhere'},
        scratch:{greeted:0, mood:'wary'},
        start:'hello',
        nodes:{
            hello:{
                says:['Hello, {pc.name}.', {text:'Again.', shown:'npc.talks > 1'}],
                exits:[
                    {say:'Who are you?', to:'who'},
                    {say:'I\'m strong.', shown:'pc.str >= 99', to:'who'},
                    {say:'Any work?', to:'work', set:{'npc.greeted':'npc.greeted + 1'}}
                ]
            },
            who:{says:'Ada. Level {pc.level}, are you?', exits:[{say:'Any work?', to:'work'}]},
            work:{
                says:'Look about, and tell me what you see.',
                exits:[{say:'I will.', set:{'scratch.asked':true, 'npc.mood':'\'glad\''}, xp:3, to:'waiting', close:true}, {say:'No.', close:true}]
            },
            // (Says nothing; moved on by the quest, as a conversation opens)
            waiting:{exits:[{when:'quests.report.active', to:'well'}, {say:'What was it again?', to:'work'}]},
            well:{says:'Well? I\'m {npc.mood} you\'re back.', exits:[{say:'All quiet.', set:{'scratch.told':true}, to:'thanks'}]},
            thanks:{says:'Good.'}
        }
    }
};

/*  A new game with these quests and people, nothing else on the board, your character Tess
    at (0, 0) and Ada (if she's defined) at (1, 0). Returns what's wrong with the people. */
const playWith = async (page, quests = QUESTS, people = PEOPLE) => {
    const problems = await page.evaluate(([quests, people]) => {
        hc.quests.define(quests);
        const problems = hc.personae.define(people);
        hc.app.newGame();
        return problems;
    }, [quests, people]);
    await clearBoard(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.name = 'Tess';
        if (hc.personae.get('ada')) g.addPerson(1, 0, {name:'Ada', species:'human', backgrounds:['hermit'], level:2}).persona = 'ada';
        g.selectedId = c.id;
        hc.view.draw();
    });
    return problems;
};

// A conversation as it stands, in short: its lines as "by: text", and what can be said
const short = talk => talk && [talk.lines.map(l => l.by + ': ' + l.text), talk.options.map(o => o.say), talk.from];

// (Those of the game's own start it themselves, with the real data: started twice, the
// first's would still be served)
const OWN = 'the game\'s own';
test.beforeEach(async ({page}, info) => {
    if (!info.titlePath.includes(OWN)) await startGame(page);
});

test('a conversation: what they say as the pointer gets to a node, what you can say there by its conditions, and what saying it does; the pointer stays put between talks, and the quests move it on', async ({page}) => {
    expect(await playWith(page)).toEqual([]);
    const r = await page.evaluate(fn => {
        const short = new Function('return ' + fn)(),
            g = hc.app.game, c = g.getPlayerCore(), ada = g.personaPiece('ada'), out = {},
            say = text => g.playerSay(c, ada, g.talkView(c, ada).options.find(o => o.say === text).index);
        out.start = [short(g.playerTalk(c, ada)), g.questTitles()];
        // What isn't shown can't be said
        out.hidden = g.playerSay(c, ada, 1);
        out.who = [say('Who are you?'), short(g.talkView(c, ada))];
        out.work = [say('Any work?'), short(g.talkView(c, ada))[1]];
        const xp = c.xp;
        out.will = [say('I will.'), {...g.scratch}, {...g.talks.ada.scratch}, g.talks.ada.node, g.questTitles(), c.xp > xp];
        // Again: where it was, nothing new said, till the quest moves it on
        out.again = short(g.playerTalk(c, ada));
        out.what = [say('What was it again?'), short(g.talkView(c, ada, 6))];
        g.playerSay(c, ada, 0); // (I will, again: back to waiting)
        g.playerWait();
        g.playerWait();
        for (const p of g.piecesOf('enemy')) g.removePiece(p);
        out.report = [g.questTitles(), short(g.playerTalk(c, ada)).slice(1), g.talks.ada.transcript.at(-1)];
        out.told = [say('All quiet.'), short(g.talkView(c, ada))[1], g.questTitles(), g.talks.ada.node, g.talks.ada.talks];
        return out;
    }, short.toString());
    expect(r.start).toEqual([[['npc: Hello, Tess.'], ['Who are you?', 'Any work?'], 0], ['Hear her out']]);
    expect(r.hidden).toBe(null);
    expect(r.who).toEqual([{close:false}, [['npc: Hello, Tess.', 'pc: Who are you?', 'npc: Ada. Level 1, are you?'], ['Any work?'], 0]]);
    expect(r.work).toEqual([{close:false}, ['I will.', 'No.']]);
    expect(r.will).toEqual([{close:true}, {asked:true, told:false}, {greeted:0, mood:'glad'}, 'waiting', ['Look about'], true]);
    expect(r.again).toEqual([
        ['npc: Hello, Tess.', 'pc: Who are you?', 'npc: Ada. Level 1, are you?', 'pc: Any work?', 'npc: Look about, and tell me what you see.', 'pc: I will.'],
        ['What was it again?'], 6
    ]);
    expect(r.what[0]).toEqual({close:false});
    expect(r.what[1][0].slice(6)).toEqual(['pc: What was it again?', 'npc: Look about, and tell me what you see.']);
    expect(r.report).toEqual([['Tell her'], [['All quiet.'], 9], {by:'npc', pc:expect.any(Number), name:'Ada', text:'Well? I\'m glad you\'re back.', at:3}]);
    // (The quest's last node has no exits: done with)
    expect(r.told).toEqual([{close:false}, [], [], 'thanks', 3]);
});

test('near enough to talk is next to them, or two hexes off and seeing them; further, or with a wall between, there\'s no conversation', async ({page}) => {
    await playWith(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ada = g.personaPiece('ada'),
            put = (p, x, y) => {
                g.gameMap.board.delete(g.key(p.x, p.y));
                [p.x, p.y] = [x, y];
                g.gameMap.board.set(g.key(x, y), p.id);
                g.piecesMoved();
            },
            can = () => [g.personAt(c, ada.x, ada.y) === ada, !!g.playerTalk(c, ada)];
        const out = [can()];
        put(ada, 2, 0);
        out.push(can());
        put(ada, 3, 0);
        out.push(can());
        put(ada, 2, 0);
        g.gameMap.terrain.set(g.key(1, 0), g.makeWall(1, 0));
        g.piecesMoved();
        out.push(can());
        return out;
    });
    expect(r).toEqual([[true, true], [true, true], [false, false], [false, false]]);
});

test('what\'s wrong with a person\'s file is said, and left out: who they are, a node, an exit', async ({page}) => {
    const good = {name:'Bo', species:'human', background:'hermit', level:1, at:{map:'endless', place:'x'}, start:'a'};
    const problems = await playWith(page, QUESTS, {
        bo:{...good, scratch:{n:1, talks:2}, nodes:{
            a:{says:'{npc.n} {npc.talks} {scratch.asked} {quests.hear.done}', exits:[{say:'x', to:'b'}, {say:'y', to:'c'}, {when:'npc.n > 1', to:'a'}]},
            b:{says:'{npc.missing}'},
            c:{exits:[{say:'x', when:'true', to:'a'}]},
            d:{exits:[{to:'a'}]},
            e:{exits:[{say:'x', to:'nowhere'}]},
            f:{exits:[{when:'true'}]},
            g:{exits:[{say:'x', set:{'npc.nope':1}}]},
            h:{exits:[{say:'x', shown:'scratch.nope'}]}
        }},
        nobody:{name:'No', nodes:{a:{}}},
        lost:{...good, start:'gone', nodes:{a:{}}},
        'Bad Id':{...good, nodes:{a:{}}}
    });
    expect(await page.evaluate(() => [hc.personae.ids(), [...hc.personae.get('bo').nodes.keys()], hc.personae.get('bo').nodes.get('a').exits.length, hc.personae.get('bo').scratch]))
        .toEqual([['bo'], ['a'], 1, {n:1}]);
    for (const part of [/bo: scratch talks should be/, /node b: nothing is called npc\.missing/, /node c: an exit has a say/, /node d: an exit has a say/,
        /node e: an exit goes to nowhere/, /node f: an exit with a when needs a to/, /node g: npc\.nope isn't a scratch entry/, /node h: nothing is called scratch\.nope/,
        /nobody should be/, /lost should be/, /Bad Id should be/]) {
        expect(problems.filter(p => part.test(p)).length, String(part)).toBe(1);
    }
    // (And a's two exits to nodes left out)
    expect(problems.filter(p => /node a: an exit to a node left out/.test(p)).length).toBe(2);
    expect(problems.length).toBe(13);
});

test('a game keeps where each person\'s pointer is, their scratch and everything said; and the person, who\'s put at their place once its map\'s in play', async ({page}) => {
    await playWith(page);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ada = g.personaPiece('ada');
        g.playerTalk(c, ada);
        g.playerSay(c, ada, 2);
        g.playerSay(c, ada, 0);
        const data = JSON.parse(JSON.stringify(g.exportToObj()));
        g.importFromObj(JSON.parse(JSON.stringify(data)));
        const back = g.personaPiece('ada'), talk = g.playerTalk(g.getPlayerCore(), back);
        // (Nobody's put where there's no such place)
        const before = g.allPiecesOf('person').length;
        g.settlePersonae();
        return [data.talks, [back.x, back.y, back.persona], talk.lines.length, talk.from, talk.options.map(o => o.say), g.allPiecesOf('person').length - before];
    });
    expect(r[0]).toEqual({ada:{
        node:'waiting', scratch:{greeted:1, mood:'glad'}, talks:1, attitude:0, askedAt:null, joined:false,
        transcript:[
            {by:'npc', pc:expect.any(Number), name:'Ada', text:'Hello, Tess.', at:1},
            {by:'pc', pc:expect.any(Number), name:'Tess', text:'Any work?', at:1},
            {by:'npc', pc:expect.any(Number), name:'Ada', text:'Look about, and tell me what you see.', at:1},
            {by:'pc', pc:expect.any(Number), name:'Tess', text:'I will.', at:1}
        ]
    }});
    expect(r.slice(1)).toEqual([[1, 0, 'ada'], 4, 4, ['What was it again?'], 0]);
});

test('a step into them, or a click on them from two hexes off, opens the conversation: everything said, then what you can say, each a button with its number\'s key; one that closes it does', async ({page}) => {
    await playWith(page);
    const lines = () => page.locator('.myt-ConverseDialog .myt-PlainText:not(.hc-Btn)').filter({visible:true}).allTextContents(),
        options = () => page.locator('[data-say]').filter({visible:true}).allTextContents();
    await page.keyboard.press('d'); // (east: into her)
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveCount(2);
    // (Its title, her name, first)
    expect(await lines()).toEqual(['Ada', 'Day 1.001', 'Ada: Hello, Tess.']);
    expect(await options()).toEqual(['1. Who are you?', '2. Any work?']);
    await page.locator('[data-say]').filter({hasText:'Who are you?'}).click();
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveCount(1);
    expect(await lines()).toEqual(['Ada', 'Day 1.001', 'Ada: Hello, Tess.', 'Tess: Who are you?', 'Ada: Ada. Level 1, are you?']);
    // Its number's key; then one that ends the conversation
    await page.keyboard.press('1');
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveText(['1. I will.', '2. No.']);
    await page.keyboard.press('2');
    await expect(page.locator('.myt-ConverseDialog').filter({visible:true})).toHaveCount(0);
    expect(await page.evaluate(() => hc.app.game.talks.ada.node)).toBe('work');
    // From two hexes off, a click on her: where it was, the old lines there, and again said
    await page.evaluate(() => {
        const g = hc.app.game, ada = g.personaPiece('ada');
        g.gameMap.board.delete(g.key(ada.x, ada.y));
        ada.x = 2;
        g.gameMap.board.set(g.key(2, 0), ada.id);
        g.piecesMoved();
        hc.view.draw();
    });
    const at = await cellOnPage(page, 2, 0);
    await page.mouse.click(...at);
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveText(['1. I will.', '2. No.']);
    expect((await lines()).length).toBe(8);
    await button(page, CLOSE).click();
    await expect(page.locator('.myt-ConverseDialog').filter({visible:true})).toHaveCount(0);
});

test('the sheet\'s Personae tab (P there): everybody the piece it\'s of has talked to, and what was said in its conversations, not the rest of yours\'', async ({page}) => {
    await playWith(page);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ada = g.personaPiece('ada'),
            bo = g.addPiece('core', 'player', 0, 1, c.id);
        bo.name = 'Bo';
        g.playerTalk(c, ada);
        g.playerSay(c, ada, 0); // Who are you?
        g.playerWait();
        for (const p of g.piecesOf('enemy')) g.removePiece(p);
        g.playerTalk(bo, ada);
        g.playerSay(bo, ada, 0); // Any work?
        hc.view.draw();
    });
    expect(await page.evaluate(() => hc.app.game.talkedWith(hc.app.game.getPlayerCore()).map(w => [w.id, w.name, w.lines.length]))).toEqual([['ada', 'Ada', 3]]);
    const lines = () => page.locator('[data-said]').filter({visible:true}).allTextContents();
    // Tess's: nobody on the Character page; P, and hers with Ada
    await page.keyboard.press('h');
    await expect(sheetTab(page, 'character')).toBeVisible();
    await page.keyboard.press('p');
    await expect(sheetTab(page, 'personae')).toBeVisible();
    await expect(page.locator('[data-persona]').filter({visible:true})).toHaveText(['Ada']);
    expect(await lines()).toEqual(['Ada: Hello, Tess.', 'Tess: Who are you?', 'Ada: Ada. Level 1, are you?']);
    // Bo's, picked in the sheet: his, a turn later
    await page.locator('.hc-sheet-picker').selectOption({label:'Bo'});
    await expect(sheetTab(page, 'personae')).toBeVisible();
    await expect.poll(lines).toEqual(['Bo: Any work?', 'Ada: Look about, and tell me what you see.']);
    await expect(page.getByText('Day 1.002', {exact:true}).filter({visible:true})).toBeVisible();
    // P again closes it; one who's talked to nobody says so
    await page.keyboard.press('p');
    await expect(sheetTab(page, 'personae')).toBeHidden();
    await page.evaluate(() => {
        hc.app.game.talks = {};
    });
    await page.keyboard.press('h');
    await tabBtn(page, 'personae').click();
    await expect(page.getByText(T('sheet-personae-none'), {exact:true}).filter({visible:true})).toBeVisible();
});

test.describe(OWN, () => {
    let problems;
    test.beforeEach(async ({page}) => {
        problems = await startGame(page, {realData:true});
    });
    
    test('a game in the town starts in the elder\'s house, south of the store, just you and Zem; a message, then he speaks; hearing him out gives you the cave to find', async ({page}) => {
        expect(problems.warnings.filter(w => /People|Quests|quests|people/.test(w))).toEqual([]);
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, c = g.getPlayerCore(), zem = g.personaPiece('zem'),
                // The room: the floor reached from where you start without going through a
                // door, or up a wall
                room = new Set([g.key(c.x, c.y)]), queue = [[c.x, c.y]], floor = g.openTop(c.x, c.y),
                store = [...g.gameMap.fixtures.values()].find(f => f.subtype === 'store_counter');
            while (queue.length) {
                for (const [x, y] of g.neighbors(...queue.shift())) {
                    if (room.has(g.key(x, y)) || g.gameMap.fixtures.has(g.key(x, y)) || !(Math.abs(g.openTop(x, y) - floor) < 1)) continue;
                    room.add(g.key(x, y));
                    queue.push([x, y]);
                }
            }
            done({
                zem:[zem.name, hc.hexDist(c, zem), room.has(g.key(zem.x, zem.y))], room:room.size,
                inRoom:[...g.pieces.values()].filter(p => room.has(g.key(p.x, p.y))).length,
                south:store.y < c.y && Math.abs(store.x + store.y / 2 - c.x - c.y / 2) <= 3 && hc.hexDist(c, store) <= 6,
                path:g.gameMap.corePath,
                prompts:g.prompts.map(p => p.kind + ':' + (p.title ?? p.person)), titles:g.questTitles(),
                // (Your lantern: not on you, but lying in a corner of the room, with its oil)
                lantern:[g.countOf(c, 'lantern'), ...(at => [room.has(g.key(at.x, at.y)), hc.hexDist(at, c),
                    (g.groundAt(at.x, at.y)?.inventory.items ?? []).map(it => [it.kind, g.countOf(it, 'oil') > 0])])(g.gameMap.placeOf('lantern'))]
            });
        })));
        expect(r).toEqual({
            zem:['Zem', 1, true], room:6, inRoom:2, south:true, path:[[-2, 5]], prompts:['message:Waking', 'talk:zem'],
            titles:['Hear the old man out'], lantern:[0, true, 2, [['lantern', true]]]
        });
        // The message, then the conversation (the tests' quick start doesn't show them by itself)
        await page.evaluate(() => hc.app.showPrompts());
        await expect(page.getByText(/^You awake from a deep sleep/).filter({visible:true})).toBeVisible();
        await page.keyboard.press('Enter');
        await expect(page.locator('[data-say]').filter({visible:true})).toHaveText(['1. Who are you?', '2. Where am I?']);
        for (const say of ['Who are you?', 'What do you want of me?', 'I\'ll find it.']) {
            await page.locator('[data-say]').filter({hasText:say}).click();
        }
        await expect(page.locator('.myt-ConverseDialog').filter({visible:true})).toHaveCount(0);
        expect(await page.evaluate(() => hc.app.game.talks.zem.transcript.at(-1).text)).toMatch(/take the lantern/);
        expect(await page.evaluate(() => [hc.app.game.questTitles(), hc.app.game.questLog.map(e => e.why)]))
            .toEqual([['Find the cave north of town'], ['Zem, an elder of the town, asked you to find the cave.', '']]);
        await expect(page.getByText(T('log-quest', 'Find the cave north of town'))).toBeVisible();
    });
});
