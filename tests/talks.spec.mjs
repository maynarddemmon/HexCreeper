/* global core, bess, smith, ways, wayTo, sayTo, lastSaid, talkTill */
/*  Talks (Maynard, 12-29; see Talks.js): conversations with people who have something of
    their own to say, each a graph with one pointer that stays put between talks; what's said
    sets scratch values, which move the quests on, and can change hands, minds and quests, or
    turn on a skill (12-30); and how the game starts, with the elder Zem. */
import {test, expect} from '@playwright/test';
import {startGame, clearBoard, button, cellOnPage, sheetTab, tabBtn, sayBtn, readData, CLOSE, T} from './helpers.mjs';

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
    expect(r.who).toEqual([{close:false, over:false, open:null}, [['npc: Hello, Tess.', 'pc: Who are you?', 'npc: Ada. Level 1, are you?'], ['Any work?'], 0]]);
    expect(r.work).toEqual([{close:false, over:false, open:null}, ['I will.', 'No.']]);
    expect(r.will).toEqual([{close:true, over:false, open:null}, {asked:true, told:false}, {greeted:0, mood:'glad'}, 'waiting', ['Look about'], true]);
    expect(r.again).toEqual([
        ['npc: Hello, Tess.', 'pc: Who are you?', 'npc: Ada. Level 1, are you?', 'pc: Any work?', 'npc: Look about, and tell me what you see.', 'pc: I will.'],
        ['What was it again?'], 6
    ]);
    expect(r.what[0]).toEqual({close:false, over:false, open:null});
    expect(r.what[1][0].slice(6)).toEqual(['pc: What was it again?', 'npc: Look about, and tell me what you see.']);
    expect(r.report).toEqual([['Tell her'], [['All quiet.'], 9], {by:'npc', pc:expect.any(Number), name:'Ada', text:'Well? I\'m glad you\'re back.', at:3}]);
    // (The quest's last node has no exits: done with)
    expect(r.told).toEqual([{close:false, over:false, open:null}, [], [], 'thanks', 3]);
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
            h:{exits:[{say:'x', shown:'scratch.nope'}]},
            i:{exits:[{say:'x', take:{nothing:1}}]},
            j:{exits:[{say:'x', give:['nothing']}]},
            k:{exits:[{say:'x', check:{skill:'nothing', difficulty:1}, pass:'a', fail:'a'}]},
            l:{exits:[{say:'x', check:{skill:'influence', difficulty:1}, to:'a'}]},
            m:{exits:[{say:'x', shown:'has(\'nothing\') || trait(\'nothing\')'}]},
            n:{exits:[{say:'x', shown:'been(\'nowhere\')'}]},
            o:{exits:[{when:'true', shown:'true', to:'a'}]},
            p:{exits:[{say:'x', quest:'nothing'}]},
            q:{exits:[{say:'x', message:'Hi.'}]},
            r:{exits:[{say:'x', take:{water:5}}]},
            s:{exits:[{say:'x', check:{skill:'influence', difficulty:1}, pass:{gold:1}, fail:'a'}]}
        }},
        nobody:{name:'No', nodes:{a:{}}},
        lost:{...good, start:'gone', nodes:{a:{}}},
        'Bad Id':{...good, nodes:{a:{}}}
    });
    expect(await page.evaluate(() => [hc.personae.ids(), [...hc.personae.get('bo').nodes.keys()], hc.personae.get('bo').nodes.get('a').exits.length, hc.personae.get('bo').scratch]))
        .toEqual([['bo'], ['a'], 1, {n:1}]);
    for (const part of [/bo: scratch talks should be/, /node b: nothing is called npc\.missing/, /node c: an exit has a say/, /node d: an exit has a say/,
        /node e: an exit goes to nowhere/, /node f: an exit with a when needs a to/, /node g: npc\.nope isn't a scratch entry/, /node h: nothing is called scratch\.nope/,
        /node i: take should be/, /node j: there's no item nothing/, /node k: an exit's check should be/, /node l: an exit with a check or a do leads to its pass/,
        /node m: there's no item nothing/, /node n: there's no node nowhere/, /node o: an exit with a when has no shown/, /node p: quest should be/,
        /node q: message and talk are a quest's/, /node r: take should be/, /node s: an exit's pass and fail are each a node/,
        /nobody should be/, /lost should be/, /Bad Id should be/]) {
        expect(problems.filter(p => part.test(p)).length, String(part)).toBe(1);
    }
    // (And a's two exits to nodes left out)
    expect(problems.filter(p => /node a: an exit to a node left out/.test(p)).length).toBe(2);
    expect(problems.length).toBe(24);
});

// A person whose talk is all what comes of it (see the next few)
const TRADER = {
    ada:{
        name:'Ada', species:'human', background:'hermit', level:2, at:{map:'endless', place:'nowhere'},
        start:'deal',
        nodes:{
            deal:{
                says:['Well?', {text:'Back again.', shown:'been(\'deal\') > 1'}],
                exits:[
                    {say:'Here\'s {5 * 2} gold.', gold:'-5 * 2', attitude:2, to:'paid'},
                    {say:'Take these.', take:{rock:2}, give:[{kind:'gold_coin', count:3}, 'dart'], to:'paid'},
                    {say:'Work?', shown:'npc.attitude > 0', quest:'hired', attitude:'-npc.attitude', to:'deal'},
                    {say:'Trust me.', available:'been(\'paid\') > 0', why:'She\'s met you {npc.talks} time.', to:'deal'},
                    {say:'Go on.', check:{skill:'influence', difficulty:'scratch.hard'}, gold:-1,
                        pass:{to:'won', gold:7, attitude:1}, fail:{to:'lost', attitude:-1}},
                    {say:'Look, a lock.', check:{skill:'lockpicking', difficulty:0}, pass:'won', fail:'lost'}
                ]
            },
            paid:{says:'That\'ll do.', exits:[{say:'So.', to:'deal'}]},
            won:{says:'All right.', exits:[{when:'has(\'gold_coin\') > 0', gold:1, to:'paid'}]},
            lost:{says:'No.', exits:[{say:'So.', to:'deal'}]}
        }
    }
};
const HIRED = {q:{scratch:{hard:0}, start:[], nodes:{hired:{title:'Work for her', gold:4, exits:[{when:'false', to:[]}]}}}};

test('what\'s said can change hands, minds and quests (Maynard, 12-30): gold and things given and taken, what they think of you, a quest\'s node pointed at; what came of it is in the transcript, after their answer, and the log', async ({page}) => {
    expect(await playWith(page, HIRED, TRADER)).toEqual([]);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ada = g.personaPiece('ada'), out = {},
            gold = () => g.countOf(c, 'gold_coin'), rocks = () => g.countOf(c, 'rock'),
            say = text => {
                const from = g.talks.ada.transcript.length, logged = g.combatLog.length,
                    did = g.playerSay(c, ada, g.talkView(c, ada).options.find(o => o.say === text).index);
                return [did && g.talks.ada.transcript.slice(from).map(l => l.by + ': ' + l.text),
                    g.combatLog.slice(logged).map(e => hc.logText.logEntry(e))];
            };
        c.inventory = {items:[]};
        g.giveItem(c, g.makeItem('gold_coin', 12));
        g.playerTalk(c, ada);
        // Paid: hers, and she thinks the better of you
        out.pay = [say('Here\'s 10 gold.'), gold(), g.talks.ada.attitude];
        say('So.');
        // Not enough left; two rocks short
        out.short = g.talkView(c, ada).options.map(o => [o.say, o.why]);
        out.cant = [g.playerSay(c, ada, 0), g.playerSay(c, ada, 1), gold(), g.talks.ada.node];
        // Traded: those packed go before those in hand
        const pack = g.makeItem('backpack'), held = g.makeItem('rock', 3);
        c.inventory.items.unshift(Object.assign(held, {held:true}), pack);
        g.addItem(pack, g.makeItem('rock', 1));
        out.trade = [say('Take these.'), gold(), rocks(), pack.inventory.items.length, held.count];
        say('So.');
        // Work: a quest's node reached, with what it does; and she thinks no more of you
        out.work = [say('Work?'), g.questTitles(), gold(), g.talks.ada.attitude, g.talkView(c, ada).options.map(o => o.say)];
        return out;
    });
    expect(r.pay).toEqual([[
        ['pc: Here\'s 10 gold.', 'npc: That\'ll do.', 'note: You give: 10 gold coins', 'note: Ada thinks the better of you.'], ['Tess gives Ada 10 gold coins.']
    ], 2, 2]);
    expect(r.short).toEqual([
        ['Here\'s 10 gold.', 'Needs 10 gold coins'], ['Take these.', 'Needs 2 rocks'], ['Work?', null], ['Trust me.', null],
        ['Go on.', null], ['Look, a lock.', 'You can\'t use Lockpicking']
    ]);
    expect(r.cant).toEqual([null, null, 2, 'deal']);
    expect(r.trade).toEqual([[
        ['pc: Take these.', 'npc: That\'ll do.', 'note: You give: 2 rocks', 'note: You get: 3 gold coins, dart'],
        ['Tess gives Ada 2 rocks.', 'Tess gets 3 gold coins, dart from Ada.']
    ], 5, 2, 0, 2]);
    expect(r.work).toEqual([[
        ['pc: Work?', 'npc: Well? Back again.', 'note: Ada thinks the worse of you.'], ['Tess gets 4 gold coins.', 'New quest: Work for her.']
    ], ['Work for her'], 9, 0, ['Here\'s 10 gold.', 'Take these.', 'Trust me.', 'Go on.', 'Look, a lock.']]);
});

test('what\'s said can be a check of a skill (Maynard, 12-30): how likely shows as it\'s offered, it\'s rolled as it\'s said, and leads by how it went, earning the skill XP; a condition can ask what you carry, and where they\'ve been; what isn\'t available says why', async ({page}) => {
    await playWith(page, HIRED, TRADER);
    const r = await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore(), ada = g.personaPiece('ada'), out = {},
            offered = text => g.talkView(c, ada).options.find(o => o.say === text),
            say = text => {
                const from = g.talks.ada.transcript.length, logged = g.combatLog.length, xp = c.skills.influence?.xp ?? 0;
                g.playerSay(c, ada, offered(text).index);
                return [g.talks.ada.transcript.slice(from).map(l => l.by + ': ' + l.text),
                    g.combatLog.slice(logged).map(e => hc.logText.logEntry(e))[0], (c.skills.influence?.xp ?? 0) > xp];
            };
        c.inventory = {items:[]};
        g.giveItem(c, g.makeItem('gold_coin', 12));
        // (She likes nobody the better for who they are)
        c.traits = [];
        g.playerTalk(c, ada);
        const chance = offered('Go on.').check.chance;
        g.scratch.hard = 1000;
        out.offered = [offered('Go on.').check, chance === g.checkChance(c, 'influence', 0), offered('Look, a lock.').check.skill, offered('Take these.').check];
        out.trust = offered('Trust me.').why;
        g.scratch.hard = 0;
        g.combatRoll = () => 0;
        out.pass = [say('Go on.'), g.countOf(c, 'gold_coin'), g.talks.ada.attitude, g.talks.ada.node];
        g.playerSay(c, ada, 0); // (So.)
        out.trusted = offered('Trust me.').why;
        g.combatRoll = () => 0.999;
        out.fail = [say('Go on.'), g.countOf(c, 'gold_coin'), g.talks.ada.attitude, g.talks.ada.node];
        out.chance = chance;
        // (What the character talking has, and can do)
        const read = src => hc.expr.compile(src, hc.quests.NAMES, hc.quests.FUNCTION_NAMES)(g.questScope({}, c));
        out.read = ['has(\'gold_coin\')', 'has(\'rock\')', 'skill(\'influence\')', 'trait(\'lucky\')'].map(read);
        out.skill = g.skillValue(c, 'influence');
        return out;
    });
    expect(r.offered).toEqual([{skill:'Influence', chance:5}, true, 'Lockpicking', null]);
    expect(r.trust).toBe('She\'s met you 1 time.');
    expect(r.trusted).toBe(null);
    expect(r.pass).toEqual([[[
        'pc: Go on.', `note: Influence: it works (1 vs ${r.chance}%).`, 'npc: All right.', 'note: You give: gold coin', 'note: You get: 7 gold coins',
        'note: Ada thinks the better of you.', 'npc: That\'ll do.', 'note: You get: gold coin'
    ], 'Tess gives Ada gold coin.', true], 19, 1, 'paid']);
    expect(r.fail).toEqual([[[
        'pc: Go on.', `note: Influence: it doesn't work (100 vs ${r.chance}%).`, 'npc: No.', 'note: You give: gold coin', 'note: Ada thinks the worse of you.'
    ], 'Tess gives Ada gold coin.', true], 18, 0, 'lost']);
    expect(r.read).toEqual([18, 0, r.skill, false]);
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
        node:'waiting', scratch:{greeted:1, mood:'glad'}, talks:1, been:{hello:1, work:1, waiting:1}, attitude:0, askedAt:null, joined:false,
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
    // (It ends the turn as it closes, if anything was said: Maynard, 12-31)
    const turn = () => page.evaluate(() => hc.app.game.turn);
    const lines = () => page.locator('.myt-ConverseDialog .myt-PlainText:not(.hc-Btn)').filter({visible:true}).allTextContents(),
        options = () => page.locator('[data-say]').filter({visible:true}).allTextContents();
    await page.keyboard.press('d'); // (east: into her)
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveCount(2);
    // (Its title, her name, first)
    expect(await lines()).toEqual(['Ada', 'Day 1.001', 'Ada: Hello, Tess.']);
    expect(await options()).toEqual(['1. Who are you?', '2. Any work?']);
    await button(page, CLOSE).click();
    expect(await turn()).toBe(1);
    await page.keyboard.press('d');
    await page.locator('[data-say]').filter({hasText:'Who are you?'}).click();
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveCount(1);
    expect(await turn()).toBe(1);
    expect(await lines()).toEqual(['Ada', 'Day 1.001', 'Ada: Hello, Tess.', 'Tess: Who are you?', 'Ada. Level 1, are you?']);
    // Its number's key; then one that ends the conversation
    await page.keyboard.press('1');
    await expect(page.locator('[data-say]').filter({visible:true})).toHaveText(['1. I will.', '2. No.']);
    await page.keyboard.press('2');
    await expect(page.locator('.myt-ConverseDialog').filter({visible:true})).toHaveCount(0);
    expect(await page.evaluate(() => hc.app.game.talks.ada.node)).toBe('work');
    expect(await turn()).toBe(2);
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

test('what you can say stays put at the bottom as what\'s been said scrolls (Maynard, 12-31); each day has a rule from it to the right', async ({page}) => {
    await playWith(page);
    await page.evaluate(() => {
        const g = hc.app.game, state = g._talkOf('ada');
        state.transcript = Array.from({length:60}, (_, i) => ({by:i % 2 ? 'pc' : 'npc', pc:0, name:'', text:'Line ' + i, at:1}));
    });
    await page.keyboard.press('d');
    const say = page.locator('[data-say]').filter({visible:true}), close = button(page, CLOSE),
        first = page.getByText('Line 0', {exact:false}).first(), last = page.getByText('Hello, Tess.').filter({visible:true}).last(),
        at = async () => [await say.first().boundingBox(), await say.last().boundingBox()];
    await expect(say).toHaveCount(2);
    await expect(last).toBeInViewport();
    const was = await at(), said = await last.boundingBox(), foot = await close.boundingBox();
    // (Under what's been said, over Close)
    expect(said.y + said.height).toBeLessThanOrEqual(was[0].y);
    expect(was[1].y + was[1].height).toBeLessThanOrEqual(foot.y);
    await page.mouse.move(said.x + 5, said.y - 100);
    await page.mouse.wheel(0, -5000);
    await expect(first).toBeInViewport();
    await expect(last).not.toBeInViewport();
    expect(await at()).toEqual(was);
    const day = page.locator('.hc-talk-day').filter({visible:true});
    await expect(day).toHaveCount(1);
    expect(await day.evaluate(el => getComputedStyle(el, '::after').borderTopStyle)).toBe('solid');
    // One said, it's back at the end
    await say.first().click();
    await expect(page.getByText('Ada. Level').filter({visible:true})).toBeInViewport();
});

test('who\'s speaking is said the first time each does, and when it\'s another of yours than it was; your own lines are in a color of their own, muted as theirs are in what was said before (Maynard, 12-30)', async ({page}) => {
    await playWith(page);
    const r = await page.evaluate(() => {
        const said = (by, name, text, at = 1) => ({by, name, text, at}), out = [],
            {colorText, colorTextMuted, colorAccent, colorAccentMuted} = hc.theme,
            as = {[colorText]:'theirs', [colorTextMuted]:'muted', [colorAccent]:'yours', [colorAccentMuted]:'yours, muted'};
        hc.talkLines([
            said('npc', 'Ada', 'Hello.'), said('npc', 'Ada', 'Again.'), said('pc', 'Tess', 'Who are you?'), said('note', '', 'It works.'),
            said('npc', 'Ada', 'Ada.'), said('pc', 'Tess', 'Any work?'), said('pc', 'Bo', 'And me?', 2), said('npc', 'Ada', 'No.', 2),
            said('pc', 'Tess', 'Oh.', 3), said('pc', '', 'Well.', 3), said('pc', '', 'Bye.', 3)
        ], (text, {textColor}) => out.push([text, as[textColor]]), 6);
        return out;
    });
    expect(r).toEqual([
        ['Day 1.001', 'muted'], ['Ada: Hello.', 'muted'], ['Again.', 'muted'], ['Tess: Who are you?', 'yours, muted'], ['It works.', 'muted'],
        ['Ada.', 'muted'], ['Any work?', 'yours, muted'], ['Day 1.002', 'muted'], ['Bo: And me?', 'yours'], ['No.', 'theirs'],
        ['Day 1.003', 'muted'], ['Tess: Oh.', 'yours'], ['You: Well.', 'yours'], ['Bye.', 'yours']
    ]);
});

test('what\'s said over again straight after is shown once, as it was last said (Maynard, 12-30): not what another of yours said, nor what something came of', async ({page}) => {
    await playWith(page);
    const r = await page.evaluate(() => {
        // What's shown of the lines said, each 'npc: ', 'pc: ' (pc2, another of yours) or
        // 'note: ' and its text; a turn on after a '|'; and this conversation's from a *
        const shown = (...said) => {
            const lines = [], out = [];
            let at = 1, from = Infinity;
            for (const s of said) {
                if (s === '|') {
                    at++;
                    continue;
                }
                const [, now, by, two, text] = /^(\*?)(npc|pc|note)(2?): (.*)$/.exec(s);
                if (now) from = lines.length;
                lines.push({by, pc:two ? 2 : 1, name:by === 'npc' ? 'Zem' : two ? 'Bo' : 'Karl', text, at});
            }
            hc.talkLines(lines, (text, {textColor}) => out.push((['var(--core)', 'var(--ink)'].includes(textColor) ? '*' : '') + text), from);
            return out;
        };
        return [
            shown('pc: Found it?', 'npc: Blood.', 'pc: Yes.', 'pc: Again?', 'npc: Blood.', 'pc: Yes.', 'pc: Again?', 'npc: Blood.', 'pc: Yes.', 'pc: Again?', 'npc: Blood.', 'pc: Yes.'),
            // (The last time's kept, on its day; and it's still so with more said since)
            shown('npc: Hello.', 'pc: Where?', 'npc: There.', '|', '*pc: Where?', 'npc: There.'),
            shown('npc: Hello.', 'pc: Where?', 'npc: There.', 'pc: Where?', 'npc: There.', 'npc: You\'re back.'),
            // (Not till it's all been said again; and the answer to one thing, though it's the
            // same as to another, stays with it)
            shown('pc: Found it?', 'npc: Blood.', 'pc: Yes.', '|', 'pc: Again?', 'npc: Blood.', 'pc: Yes.', '|', '*pc: Again?', 'npc: Blood.'),
            shown('pc: Found it?', 'npc: Blood.', 'pc: Yes.', '|', 'pc: Again?', 'npc: Blood.', 'pc: Yes.', '|', '*pc: Again?', 'npc: Blood.', 'pc: Yes.'),
            shown('pc: Where?', 'npc: There.', 'pc2: Where?', 'npc: There.'),
            shown('pc: Here.', 'npc: Thanks.', 'note: You give: gold coin', 'pc: Here.', 'npc: Thanks.', 'note: You give: gold coin')
        ];
    });
    expect(r).toEqual([
        ['Day 1.001', 'Karl: Found it?', 'Zem: Blood.', 'Yes.', 'Again?', 'Blood.', 'Yes.'],
        ['Day 1.001', 'Zem: Hello.', 'Day 1.002', '*Karl: Where?', '*There.'],
        ['Day 1.001', 'Zem: Hello.', 'Karl: Where?', 'There.', 'You\'re back.'],
        ['Day 1.001', 'Karl: Found it?', 'Zem: Blood.', 'Yes.', 'Day 1.002', 'Again?', 'Blood.', 'Yes.', 'Day 1.003', '*Again?', '*Blood.'],
        ['Day 1.001', 'Karl: Found it?', 'Zem: Blood.', 'Yes.', 'Day 1.003', '*Again?', '*Blood.', '*Yes.'],
        ['Day 1.001', 'Karl: Where?', 'Zem: There.', 'Bo: Where?', 'There.'],
        ['Day 1.001', 'Karl: Here.', 'Zem: Thanks.', 'You give: gold coin', 'Here.', 'Thanks.', 'You give: gold coin']
    ]);
});

test('in the conversation, what can\'t be said is off, with why, its number\'s key too; a check says how likely it is; and what came of what\'s said is under it, in small, there and in the Personae tab, and after a load', async ({page}) => {
    await playWith(page, HIRED, TRADER);
    await page.evaluate(() => {
        const g = hc.app.game, c = g.getPlayerCore();
        c.inventory = {items:[]};
        g.giveItem(c, g.makeItem('gold_coin', 11));
    });
    const options = page.locator('[data-say]').filter({visible:true}),
        lines = () => page.locator('.myt-ConverseDialog .myt-PlainText:not(.hc-Btn)').filter({visible:true}).allTextContents();
    await page.keyboard.press('d'); // (east: into her)
    const chance = await page.evaluate(() => hc.app.game.checkChance(hc.app.game.getPlayerCore(), 'influence', 0));
    await expect(options).toHaveText([
        '1. Here\'s 10 gold.', '2. Take these. (Needs 2 rocks)', '3. Trust me. (She\'s met you 1 time.)', `4. Go on. (Influence, ${chance}%)`,
        '5. Look, a lock. (You can\'t use Lockpicking)'
    ]);
    expect(await options.evaluateAll(els => els.map(el => el.classList.contains('disabled')))).toEqual([false, true, true, false, true]);
    await options.nth(1).click({force:true});
    await page.keyboard.press('3');
    expect(await lines()).toEqual(['Ada', 'Day 1.001', 'Ada: Well?']);
    await page.keyboard.press('1');
    const said = ['Tess: Here\'s 10 gold.', 'That\'ll do.', 'You give: 10 gold coins', 'Ada thinks the better of you.'];
    await expect.poll(lines).toEqual(['Ada', 'Day 1.001', 'Ada: Well?', ...said]);
    await button(page, CLOSE).click();
    await page.evaluate(() => {
        const g = hc.app.game;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        hc.view.draw();
    });
    await page.keyboard.press('h');
    await page.keyboard.press('p');
    await expect(page.locator('[data-said]').filter({visible:true})).toHaveText(['Ada: Well?', ...said]);
});

test('somebody you\'ve talked with has their name over them on the map, once you have, and still when they\'re yours', async ({page}) => {
    await playWith(page);
    // (The names drawn on the board, of what's written on it; a draw is put off till the next
    // frame)
    const drawn = () => page.evaluate(async () => {
        const {ctx} = hc.view, was = ctx.fillText, texts = [];
        ctx.fillText = function(text, ...rest) {
            texts.push(text);
            return was.call(this, text, ...rest);
        };
        hc.view.draw();
        for (let i = 0; i < 3; i++) await new Promise(requestAnimationFrame);
        delete ctx.fillText;
        return [...new Set(texts.filter(text => ['Ada', 'Tess'].includes(text)))];
    });
    expect(await drawn()).toEqual([]);
    await page.evaluate(() => {
        const g = hc.app.game;
        g.playerTalk(g.getPlayerCore(), g.personaPiece('ada'));
    });
    expect(await drawn()).toEqual(['Ada']);
    expect(await page.evaluate(() => {
        const g = hc.app.game, ada = g.personaPiece('ada');
        ada.owner = 'player';
        return [g.metName(ada), g.metName(g.getPlayerCore())];
    })).toEqual(['Ada', null]);
});

test('beenNow (Maynard, 12-31): a greeting each time a conversation opens, by which it is, and not again in the same one', async ({page}) => {
    const {ada} = PEOPLE, usual = {exits:[
        {when:'beenNow(\'greet\') == 0', to:'greet'}, {say:'Who are you?', to:'who'}, {say:'Bye.', close:true}
    ]};
    expect(await playWith(page, QUESTS, {ada:{...ada, start:'usual', nodes:{
        usual,
        greet:{says:[{text:'I\'m Ada.', shown:'npc.talks == 1'}, {text:'You again.', shown:'npc.talks > 1'}], exits:[{when:'true', to:'usual'}]},
        who:{says:'Nobody.', exits:[{when:'true', to:'usual'}]}
    }}})).toEqual([]);
    expect(await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore(), her = g.personaPiece('ada'),
            said = () => g.talks.ada.transcript.splice(0).filter(line => line.by === 'npc').map(line => line.text),
            ask = () => {
                g.playerSay(core, her, 1);
                return said();
            };
        return [1, 2, 3].map(() => {
            g.playerTalk(core, her);
            return [said(), ask(), ask()];
        });
    })).toEqual([
        [['I\'m Ada.'], ['Nobody.'], ['Nobody.']], [['You again.'], ['Nobody.'], ['Nobody.']], [['You again.'], ['Nobody.'], ['Nobody.']]
    ]);
});

test('restarts (Maynard, 12-31): each conversation begins at the start node, wherever the last was left, with its greeting once; what\'s been said is kept', async ({page}) => {
    const {ada} = PEOPLE,
        hello = {
            says:[{text:'I\'m Ada.', shown:'npc.talks == 1'}, {text:'You again.', shown:'npc.talks > 1 && beenNow(\'hello\') == 1'}],
            exits:[{say:'Any work?', shown:'!been(\'work\')', to:'work'}, {say:'Who are you?', to:'who'}]
        };
    expect(await playWith(page, QUESTS, {ada:{...ada, restarts:true, nodes:{
        hello, who:{says:'Nobody.', exits:[{when:'true', to:'hello'}]}, work:{says:'Perhaps.', exits:[{say:'Well?', to:'hello'}]}
    }}})).toEqual([]);
    expect(await page.evaluate(() => {
        const g = hc.app.game, core = g.getPlayerCore(), her = g.personaPiece('ada'), out = [],
            say = i => {
                if (i === null) g.playerTalk(core, her); else g.playerSay(core, her, i);
                const {lines, options} = g.talkView(core, her);
                out.push([g.talks.ada.node, lines.at(-1).text, lines.length, options.length]);
            };
        // (Left at work, waiting for an answer)
        for (const i of [null, 0, null, 1, null]) say(i);
        return out;
    })).toEqual([
        ['hello', 'I\'m Ada.', 1, 2], ['work', 'Perhaps.', 3, 1],
        ['hello', 'You again.', 4, 1], ['hello', 'Nobody.', 6, 1], ['hello', 'You again.', 7, 1]
    ]);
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
    await expect(page.locator('[data-persona]').filter({visible:true})).toHaveText(['AdapersonDay 1.001']);
    expect(await lines()).toEqual(['Ada: Hello, Tess.', 'Tess: Who are you?', 'Ada. Level 1, are you?']);
    // Bo's, picked in the sheet: his, a turn later
    await page.locator('.hc-sheet-picker').selectOption({label:'Bo'});
    await expect(sheetTab(page, 'personae')).toBeVisible();
    await expect.poll(lines).toEqual(['Bo: Any work?', 'Ada: Look about, and tell me what you see.']);
    // (The turn he met her, in the grid, and over what was said then)
    await expect(page.getByText('Day 1.002', {exact:true}).filter({visible:true})).toHaveCount(2);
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

test('the Personae tab\'s grid (Maynard, 12-29): who and the turn met, sorted by either; the one picked, by a click or Enter, has what was said shown beside it, and scrolls alone', async ({page}) => {
    await playWith(page);
    await page.evaluate(() => {
        const g = hc.app.game, pc = g.getPlayerCore().id,
            said = (at, name, n = 1) => ({transcript:Array.from({length:n}, (_, i) => ({at:at + i, by:'npc', name, pc, text:'I am ' + name + ' ' + i})),
                node:null, scratch:{}, talks:1});
        g.talks = {zed:said(5, 'Zed'), cy:said(9, 'Cy', 60), bea:said(20, 'Bea')};
        for (let i = 0; i < 40; i++) g.talks['p' + i] = said(100 + i, 'P' + i);
    });
    await page.keyboard.press('h');
    await page.keyboard.press('p');
    const rows = page.locator('[data-persona]').filter({visible:true}),
        first = async n => (await rows.evaluateAll(els => els.map(el => el.dataset.persona))).slice(0, n),
        lines = page.locator('[data-said]').filter({visible:true}),
        picked = () => page.locator('[data-persona]:has([aria-pressed="true"])').evaluateAll(els => els.map(el => el.dataset.persona));
    await expect(rows).toHaveCount(43);
    expect(await first(3)).toEqual(['zed', 'cy', 'bea']);
    await expect(rows.nth(1)).toHaveText('CypersonDay 1.009');
    expect(await picked()).toEqual(['zed']);
    await expect(lines).toHaveText(['Zed: I am Zed 0']);
    // Cy's, long: opened at its latest, the page itself not scrolled
    await rows.nth(1).click();
    expect(await picked()).toEqual(['cy']);
    await expect(lines).toHaveCount(60);
    await expect(lines.last()).toBeInViewport();
    await expect(lines.first()).not.toBeInViewport();
    await expect(rows.first()).toBeInViewport();
    // By the keyboard
    await rows.nth(2).getByRole('button').press('Enter');
    await expect(lines).toHaveText(['Bea: I am Bea 0']);
    // By name, then the other way: who's picked stays so
    const sort = id => page.locator(`[data-sort="${id}"]`).filter({visible:true});
    await sort('name').click();
    expect(await first(2)).toEqual(['bea', 'cy']);
    await sort('name').click();
    expect(await first(1)).toEqual(['zed']);
    expect(await picked()).toEqual(['bea']);
    // The last of them can be scrolled to
    await rows.last().scrollIntoViewIfNeeded();
    await expect(rows.last()).toBeInViewport();
});

test.describe(OWN, () => {
    test('the shops\' keepers have something to say (Maynard, 12-29): one of each, by their counters from the start; what they do for gold and what they sell are asked for; a keeper of a game saved before is them', async ({page}) => {
        await startGame(page, {realData:true});
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, c = window.core = g.getPlayerCore(), all = [...g.gameMap.fixtures.values()],
                put = ([x, y]) => {
                    g.world.board.delete(g.key(c.x, c.y));
                    [c.x, c.y] = [x, y];
                    g.world.board.set(g.key(x, y), c.id);
                    g.piecesMoved();
                },
                named = name => g.allPiecesOf('person').filter(q => q.name === name),
                out = {};
            out.who = [['hargrim', 'blacksmith_counter'], ['odda', 'leather_counter'], ['isaura', 'apothecary_counter']].map(([id, kind]) => {
                const q = g.personaPiece(id), f = all.find(x => x.subtype === kind);
                return [named(q.name).length, q.level, !!g.keeperOf(q), q.keeps.x === f.x && q.keeps.y === f.y, hc.hexDist(q, f) <= 2];
            });
            // (A turn on, there's still one of each: the counters' own keepers aren't put there too)
            g.playerWait();
            out.still = ['hargrim', 'odda', 'isaura'].map(id => named(hc.personae.get(id).name).length);
            // As in a game saved before 12-29: a keeper with nothing to say is taken as them
            const smith = window.smith = g.personaPiece('hargrim'), was = [smith.id, smith.x, smith.y];
            delete smith.persona;
            g.settlePersonae();
            out.old = [named(smith.name).length, g.personaPiece('hargrim')?.id === was[0], smith.x === was[1] && smith.y === was[2]];
            // Next to him and his counter
            const counter = all.find(x => x.subtype === 'blacksmith_counter');
            put(g.neighbors(counter.x, counter.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y) && hc.hexDist({x, y}, smith) <= 2));
            g.selectedId = c.id;
            hc.view.draw();
            g.playerTalk(c, smith);
            out.ways = ways('hargrim');
            out.about = [sayTo('hargrim', 'about'), ways('hargrim')];
            out.opens = ['work', 'shop'].map(way => sayTo('hargrim', way));
            done(out);
        })));
        expect(r.who).toEqual([[1, 15, true, true, true], [1, 12, true, true, true], [1, 12, true, true, true]]);
        expect(r.still).toEqual([1, 1, 1]);
        expect(r.old).toEqual([1, true, true]);
        expect(r.ways).toEqual(['work', 'shop', 'about', 'below']);
        expect(r.about).toEqual([{close:false, over:false, open:null}, ['work', 'shop', 'below']]);
        expect(r.opens).toEqual([{close:true, over:false, open:'work'}, {close:true, over:false, open:'shop'}]);
        // A step into him is his conversation; asked, his work opens, and from that the Inventory's his counter's
        await page.evaluate(() => hc.app.stepInto(core, smith.x, smith.y));
        await (await sayBtn(page, 'hargrim', 'work')).click();
        await expect(page.locator('.myt-ConverseDialog').filter({visible:true})).toHaveCount(0);
        const {says} = readData('environs.json5', {real:true}).fixtures.blacksmith_counter.keeper;
        await expect(page.getByText(T('keeper-says', says))).toBeVisible();
    });
    

    test('whatever one for hire\'s been asked, they can be asked to come with you, and once they have, to part; what Tibbs\'s asked of finding your character (12-30), only it can', async ({page}) => {
        await startGame(page, {realData:true});
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, c = g.getPlayerCore(), stuck = [],
                folk = hc.personae.ids().map(hc.personae.get).filter(who => who.hire),
                // The nodes that what can be said at node id of who's leads to, and all those from it on
                next = (who, id, p = c) => {
                    g._talkOf(who.id).node = id;
                    return g.talkView(p, g.personaPiece(who.id)).options.flatMap(({index}) => {
                        const {to, pass, fail} = who.nodes.get(id).exits[index];
                        return [to, pass?.to, fail?.to].filter(Boolean);
                    });
                },
                on = (who, id) => {
                    const all = new Set([id]);
                    for (const at of all) for (const to of next(who, at)) all.add(to);
                    return all;
                };
            g.raiseLevel(c, 7); // (There's room for followers)
            for (const who of folk) {
                const q = g.personaPiece(who.id);
                // (For hire, then as if yours; nothing asked before, then everything)
                for (const [owner, start, goal] of [['person', who.start, 'terms'], ['player', 'joined', 'parting']]) {
                    q.owner = owner;
                    for (const been of [0, 1]) {
                        g._talkOf(who.id).been = Object.fromEntries([...who.nodes.keys()].map(id => [id, been]));
                        for (const id of on(who, start)) if (!on(who, id).has(goal)) stuck.push([who.id, owner, id].join(' '));
                    }
                }
                q.owner = 'person';
            }
            const tibb = hc.personae.get('tibb'), other = g.addPiece('core', 'player', c.x + 1, c.y, c.id);
            g.talks.tibb.been = {};
            done({n:folk.length, stuck, asks:[c, other].map(p => next(tibb, tibb.start, p).includes('found'))});
        })));
        expect(r).toEqual({n:18, stuck:[], asks:[true, false]});
    });
    
    test('the barkeep stands by the tavern\'s bar, where the board was: it sells food and drink, opened by asking her from next to it; and she tells you about those for hire', async ({page}) => {
        await startGame(page, {realData:true});
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, c = window.core = g.getPlayerCore(), bess = window.bess = g.personaPiece('barkeep'),
                kinds = [...g.gameMap.fixtures.values()].map(f => f.subtype),
                bar = window.bar = [...g.gameMap.fixtures.values()].find(f => f.subtype === 'bar_counter'),
                put = window.put = ([x, y]) => {
                    g.world.board.delete(g.key(c.x, c.y));
                    [c.x, c.y] = [x, y];
                    g.world.board.set(g.key(x, y), c.id);
                    g.piecesMoved();
                },
                free = at => g.neighbors(at.x, at.y).filter(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y)),
                stock = bar.inventory.items.map(it => g.itemKind(it).category + ':' + it.kind + (it.inventory?.items[0] ? '/' + Object.keys(it.inventory.items[0].parts ?? {})[0] : '')),
                out = {bars:kinds.filter(k => k === 'bar_counter').length, boards:kinds.filter(k => k === 'hiring_board').length,
                    near:hc.hexDist(bess, bar) <= 2, buys:g.fixtureType(bar).shop.buys,
                    food:stock.filter(s => s.startsWith('food:')).length > 2, drink:stock.filter(s => /:(flask|canteen)/.test(s)).length >= 4};
            // Next to her but not the bar: asked, she says to come up to it
            put(free(bess).find(([x, y]) => hc.hexDist({x, y}, bar) > 1) ?? free(bess)[0]);
            g.playerTalk(c, bess);
            out.far = [ways('barkeep'), sayTo('barkeep', 'step_up'), g.talks.barkeep.node];
            for (const way of ['work', 'in_here', 'about_dirk']) sayTo('barkeep', way);
            out.about = g.talks.barkeep.node;
            sayTo('barkeep', 'hello');
            // Next to the bar, within two of her
            put(free(bar).find(([x, y]) => hc.hexDist({x, y}, bess) <= 2));
            g.selectedId = c.id;
            hc.view.draw();
            g.playerTalk(c, bess);
            out.by = [!!g.shopOf(c, hc.personae.get('barkeep')), ways('barkeep')];
            done(out);
        })));
        expect(r).toMatchObject({bars:1, boards:0, near:true, buys:['food', 'drink'], food:true, drink:true});
        expect(r.far).toEqual([['step_up', 'work'], {close:false, over:false, open:null}, 'step_up']);
        expect(r.about).toBe('about_dirk');
        expect(r.by).toEqual([true, ['shop', 'work']]);
        // Asked from there: the conversation closes, and the Inventory opens at the bar
        await page.evaluate(() => hc.app.stepInto(core, bess.x, bess.y));
        await (await sayBtn(page, 'barkeep', 'shop')).click();
        await expect(page.locator('.myt-ConverseDialog').filter({visible:true})).toHaveCount(0);
        await expect(sheetTab(page, 'inventory')).toBeVisible();
        await expect(page.getByText(/^Bar/).filter({visible:true}).first()).toBeVisible();
    });
    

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
                zem:[hc.hexDist(c, zem), room.has(g.key(zem.x, zem.y))], room:room.size,
                inRoom:[...g.pieces.values()].filter(p => room.has(g.key(p.x, p.y))).length,
                south:store.y < c.y && Math.abs(store.x + store.y / 2 - c.x - c.y / 2) <= 3 && hc.hexDist(c, store) <= 6,
                path:g.gameMap.corePath,
                prompts:g.prompts.map(p => p.person ?? p.kind), quests:g.activeQuests().map(q => q.id),
                // (Your lantern: not on you, but lying in a corner of the room, with its oil)
                lantern:[g.countOf(c, 'lantern'), ...(at => [room.has(g.key(at.x, at.y)), hc.hexDist(at, c),
                    (g.groundAt(at.x, at.y)?.inventory.items ?? []).map(it => [it.kind, g.countOf(it, 'oil') > 0])])(g.gameMap.placeOf('lantern'))]
            });
        })));
        expect(r).toEqual({
            zem:[1, true], room:6, inRoom:2, south:true, path:[[-2, 5]], prompts:['message', 'zem'],
            quests:['awake'], lantern:[0, true, 2, [['lantern', true]]]
        });
        // (What's been said last is there to be read, and something to say to it)
        const options = page.locator('[data-say]').filter({visible:true}),
            spoke = async () => {
                await expect(page.getByText(await page.evaluate(() => lastSaid('zem'))).filter({visible:true})).toBeVisible();
                await expect(options.first()).toBeVisible();
            },
            lines = () => page.evaluate(() => hc.app.game.talks.zem.transcript.map(({by, text}) => [by, text]));
        // The message, then the conversation (the tests' quick start doesn't show them by itself)
        await page.evaluate(() => hc.app.showPrompts());
        const {message} = readData('quests/start.json5', {real:true}).nodes.awake;
        await expect(page.getByText(message.text, {exact:true}).filter({visible:true})).toBeVisible();
        await page.keyboard.press('Enter');
        await spoke();
        const first = await lines();
        expect(first.map(([by]) => by)).toEqual(['npc']);
        // (Enter again doesn't close it, with something to say)
        await page.keyboard.press('Enter');
        // By the keyboard: Tab to what's to be said, the last of it that doesn't end it, and
        // Enter says it, but doesn't then close it
        const at = await page.evaluate(() => wayTo('zem', ways('zem').findLast(way => way !== 'close')));
        await expect.poll(async () => {
            await page.keyboard.press('Tab');
            return page.evaluate(() => document.activeElement.dataset.say);
        }).toBe(String(at.index));
        await page.keyboard.press('Enter');
        await expect.poll(async () => (await lines())[1]).toEqual(['pc', at.say]);
        await spoke();
        const after = await lines();
        await page.keyboard.press('Enter');
        expect(await lines()).toEqual(after);
        expect(problems.pageErrors).toEqual([]);
        // Then whatever else there is to say, each once, but goodbye, till he's asked
        for (const said = new Set([at.say]); !await page.evaluate(() => hc.app.game.scratch.zem_asked);) {
            const index = await page.evaluate(said => {
                const {exits} = hc.personae.get('zem').nodes.get(hc.app.game.talks.zem.node);
                return ways('zem').map(way => wayTo('zem', way)).find(o => !exits[o.index].close && !said.includes(o.say))?.index ?? null;
            }, [...said]);
            expect(index, 'something left to say').not.toBe(null);
            const option = page.locator(`[data-say="${index}"]`).filter({visible:true});
            said.add(await page.evaluate(index => hc.app.game.talkView(hc.app.game.getPlayerCore(), hc.app.game.personaPiece('zem'))
                .options.find(o => o.index === index).say, index));
            await option.click();
        }
        await spoke();
        await page.keyboard.press('Escape');
        await expect(page.locator('.myt-ConverseDialog').filter({visible:true})).toHaveCount(0);
        const [titles, log] = await page.evaluate(() => [hc.app.game.questTitles(), hc.app.game.questLog.map(e => [e.node, !!e.why])]);
        expect(log).toEqual([['awake', true], ['find_cave', false]]);
        await expect(page.getByText(T('log-quest', titles[0]))).toBeVisible();
    });
    
    test('back from the cave, what you tell Zem goes by whether the fissure there has been destroyed (Maynard, 12-30), and what he says to it', async ({page}) => {
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => done([false, true].map(broken => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, {x, y} = g.gameMap.placeOf('cave_fissure');
            if (broken) g.removeFixture(g.gameMap.fixtures.get(g.key(x, y)));
            const asked = talkTill('zem', () => g.scratch.zem_asked), from = g.talks.zem.transcript.length;
            g._reachQuest('report_to_zem', g.questScope());
            const told = talkTill('zem', () => g.scratch.zem_told), said = g.talks.zem.transcript.slice(from),
                i = said.findLastIndex(({by}) => by === 'pc');
            return {done:[asked, told], you:said[i].text, he:said.slice(i + 1).map(({text}) => text).join('\n')};
        })))));
        expect(r.map(q => q.done)).toEqual([[true, true], [true, true]]);
        expect(r[0].you).not.toBe(r[1].you);
        expect(r[0].he).not.toBe(r[1].he);
    });
    
    test('however a conversation with Zem goes, goodbyes and all, you can come away with what he asks of you, and back from the cave, with where the temple is', async ({page}) => {
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game;
            done(Array.from({length:30}, () => {
                // (From the first word again, as if you'd never met)
                g.resetTalks();
                g.resetQuests();
                const asked = talkTill('zem', () => g.scratch.zem_asked);
                g._reachQuest('report_to_zem', g.questScope());
                return asked && talkTill('zem', () => g.scratch.zem_told);
            }));
        })));
        expect(r).toEqual(Array(30).fill(true));
    });
    
    test('sent off to find the cave, you can ask Zem for something for the road (12-30): an Influence check, once; gold and bandages if it works', async ({page}) => {
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => done([0, 0.999].map(roll => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, c = g.getPlayerCore(), had = () => [g.countOf(c, 'gold_coin'), g.countOf(c, 'bandage')], before = had();
            g.combatRoll = () => roll;
            const offered = talkTill('zem', () => g.scratch.zem_asked && ways('zem').includes('influence'));
            sayTo('zem', 'influence');
            return [offered, had().map((n, i) => n - before[i]), talkTill('zem', () => ways('zem').includes('influence'))];
        })))));
        const {gold, give:[bandages]} = Object.values(readData('people/zem.json5', {real:true}).nodes)
            .flatMap(node => node.exits ?? []).find(e => e.check?.skill === 'influence').pass;
        expect(r).toEqual([[true, [gold, bandages.count], false], [true, [0, 0], false]]);
    });
});
