/* global ways, wayTo, sayTo */
/*  Quests (Maynard, 12-29; see Quests.js): one graph of nodes, pointers into it that move
    along exits as their conditions come to hold, the log of where they've been, and where
    they show: the info panel's titles and the character sheet's Quests tab. */
import {test, expect} from '@playwright/test';
import {startGame, button, openMenu, menuItem, sheetTab, T, CLOSE, ICONS} from './helpers.mjs';

/*  A new game with files ({id:data}) as the quests' graph. Returns what's wrong with them
    (see quests.define). */
const playWith = (page, files) => page.evaluate(files => {
    const problems = hc.quests.define(files);
    hc.app.newGame();
    for (const p of hc.app.game.piecesOf('enemy')) hc.app.game.removePiece(p);
    return problems;
}, files);

// Where things stand: the active nodes' titles, every node's state as "active done count",
// the scratch, the log, what the combat log said of them, and your character's xp
const state = page => page.evaluate(() => {
    const g = hc.app.game;
    return {
        titles:g.questTitles(),
        nodes:Object.fromEntries(Object.entries(g.questNodes).map(([id, s]) => [id, [s.active, s.done, s.count].join(' ')])),
        scratch:{...g.scratch},
        log:g.questLog.map(e => [e.node, e.at, e.left, e.why]),
        said:g.combatLog.filter(e => e.kind.startsWith('quest')).map(e => hc.logText.logLine(e).replace(/^\S+ · /, '')),
        xp:g.getPlayerCore().xp
    };
});

// Something done (fn, in the page: g is the game), then a turn waited out
const after = (page, fn) => page.evaluate(text => {
    const g = hc.app.game;
    new Function('g', 'return (' + text + ')(g);')(g);
    g.playerWait();
    for (const p of g.piecesOf('enemy')) g.removePiece(p);
}, fn.toString());

const GRAPH = {
    test:{
        scratch:{told:false, steps:0, name:'nobody'},
        start:['wait'],
        nodes:{
            // (No title: never shown or logged)
            wait:{exits:[{when:'turn >= 2', to:'first'}]},
            first:{
                title:'The first thing',
                text:['Do it.', {text:'Soon.', shown:'turn < 4'}, {text:'Now.', hidden:'turn < 4'}],
                exits:[
                    {when:'scratch.told', to:['left', 'right'], log:'You told {scratch.name}.', xp:10, set:{'scratch.steps':'scratch.steps + 1'}}
                ]
            },
            left:{
                title:'The left hand',
                objectives:[{name:'Steps: {scratch.steps}/3', done:'scratch.steps >= 3'}, {name:'Day {day}', done:'true'}],
                // (No when: once its objectives are done)
                exits:[{to:'join'}]
            },
            right:{
                title:'The right hand',
                set:{'scratch.name':"'somebody'"},
                exits:[{when:'quests.left.done && quests.first.count == 1', to:'join', log:'Both hands.'}]
            },
            join:{title:'Joined', xp:5, exits:[{when:'scratch.steps >= 4', to:'end'}, {when:'scratch.steps < 0', to:[]}]},
            // (No exits: the end)
            end:{title:'The end', set:{'scratch.told':'false'}}
        }
    }
};

test.describe('a graph of the test\'s own', () => {
    test.beforeEach(async ({page}) => {
        await startGame(page);
    });
    
    test('pointers move along exits as their conditions come to hold: a node with no title waits unseen, one splits in two, two join in one, and one with no exits is the end', async ({page}) => {
        expect(await playWith(page, GRAPH)).toEqual([]);
        // The start node, reached as the game starts: nothing to show
        expect(await state(page)).toMatchObject({titles:[], nodes:{wait:'true false 1', first:'false false 0'}, log:[], said:[], xp:0});
        // Turn 2: on to the first
        await after(page, () => {});
        expect(await state(page)).toMatchObject({
            titles:['The first thing'], nodes:{wait:'false true 1', first:'true false 1'},
            log:[['first', 2, null, '']], said:['New quest: The first thing.']
        });
        expect(await page.evaluate(() => hc.app.game.activeQuests())).toEqual([
            {id:'first', title:'The first thing', text:'Do it. Soon.', objectives:[]}
        ]);
        // A conversation's to set scratch values: here, by hand. The pointer splits; the exit's
        // xp, set and log (as it reads then); the node reached sets the name after
        await after(page, g => {g.scratch.told = true;});
        let s = await state(page);
        expect(s).toMatchObject({
            titles:['The left hand', 'The right hand'],
            nodes:{first:'false true 1', left:'true false 1', right:'true false 1', join:'false false 0'},
            scratch:{told:true, steps:1, name:'somebody'},
            log:[['first', 2, 3, 'You told nobody.'], ['left', 3, null, ''], ['right', 3, null, '']],
            said:['New quest: The first thing.', 'You told nobody.', 'New quest: The left hand.', 'New quest: The right hand.']
        });
        expect(s.xp).toBeGreaterThan(0); // (the exit's 10 xp, to a skill)
        expect(await page.evaluate(() => hc.app.game.activeQuests()[0])).toEqual({
            id:'left', title:'The left hand', text:'', objectives:[{name:'Steps: 1/3', done:false}, {name:'Day 1', done:true}]
        });
        // Its objectives done, the left is left; the right, which waits on it, then too: both
        // reach the join, which is reached once
        await after(page, g => {g.scratch.steps = 3;});
        s = await state(page);
        expect(s).toMatchObject({
            titles:['Joined'], nodes:{left:'false true 1', right:'false true 1', join:'true false 1'},
            log:[['first', 2, 3, 'You told nobody.'], ['left', 3, 4, ''], ['right', 3, 4, 'Both hands.'], ['join', 4, null, '']]
        });
        expect(s.said.slice(4)).toEqual(['New quest: Joined.', 'Both hands.']);
        // To the end: done with at once, in the log, and what it sets is set
        const xp = s.xp;
        await after(page, g => {g.scratch.steps = 4;});
        s = await state(page);
        expect(s).toMatchObject({
            titles:[], nodes:{join:'false true 1', end:'false true 1'}, scratch:{told:false, steps:4},
            log:[['first', 2, 3, 'You told nobody.'], ['left', 3, 4, ''], ['right', 3, 4, 'Both hands.'], ['join', 4, 5, ''], ['end', 5, 5, '']]
        });
        expect(s.xp).toBe(xp);
        expect(s.said.length).toBe(6); // (nothing said of an end: the exit to it says why)
    });
    
    test('an exit to nowhere ends its pointer; nodes that lead round in a circle stop, with a warning', async ({page}) => {
        const warnings = [];
        page.on('console', m => m.type() === 'warning' && warnings.push(m.text()));
        expect(await playWith(page, {t:{scratch:{go:false}, start:['a', 'gone'], nodes:{
            a:{title:'A', exits:[{when:'scratch.go', to:'b'}]},
            b:{title:'B', exits:[{when:'scratch.go', to:'a'}]},
            gone:{title:'Gone', exits:[{when:'turn >= 2', to:[], log:'No more of that.'}]}
        }}})).toEqual([]);
        await after(page, () => {});
        expect(await state(page)).toMatchObject({titles:['A'], nodes:{gone:'false true 1'}, log:[['a', 1, null, ''], ['gone', 1, 2, 'No more of that.']]});
        expect(warnings.filter(w => /Quests/.test(w))).toEqual([]);
        await after(page, g => {g.scratch.go = true;});
        expect(warnings.filter(w => /Quests: still moving/.test(w)).length).toBe(1);
        expect((await state(page)).titles.length).toBe(1);
    });
    
    test('what\'s wrong with the graph is said, and left out: a bad node, an exit to no node, a name nothing has, a start that isn\'t a node', async ({page}) => {
        const problems = await playWith(page, {
            one:{
                scratch:{ok:true, 'bad name':1, list:[1]},
                start:['fine', 'nowhere'],
                nodes:{
                    fine:{title:'Fine', exits:[{when:'scratch.ok && quests.fine.active && party.size >= 1 && pc.level >= 0 && turn > 99', to:'fine'}]},
                    Bad:{title:'x'},
                    no_when:{title:'x', exits:[{to:'fine'}]},
                    no_node:{title:'x', exits:[{when:'true', to:'elsewhere'}]},
                    no_scratch:{title:'x', exits:[{when:'scratch.missing', to:'fine'}]},
                    no_field:{title:'{quests.fine.gone}'},
                    no_name:{title:'x', text:'{window}'},
                    no_set:{title:'x', set:{'scratch.missing':'1'}},
                    bad_set:{title:'x', set:{'turn':'1'}},
                    bad_xp:{title:'x', xp:-1},
                    both:{title:[{text:'x', shown:'true', hidden:'true'}]},
                    bad_gold:{title:'x', gold:[1]},
                    bad_give:{title:'x', give:[{kind:'gold_coin', count:-1}]},
                    no_item:{title:'x', give:['nothing']},
                    bad_take:{title:'x', take:{gold_coin:0}},
                    no_kind:{title:'x', exits:[{when:"carried('nothing') > 0", to:'fine'}]},
                    minds:{title:'x', attitude:1},
                    leads_out:{title:'x', exits:[{when:'true', to:'no_when'}]}
                }
            },
            two:{scratch:{ok:false}, nodes:{fine:{title:'Again'}}}
        });
        expect(await page.evaluate(() => hc.quests.ids())).toEqual(['fine', 'leads_out']);
        expect(await page.evaluate(() => [hc.quests.start(), hc.quests.scratch(), hc.quests.get('leads_out').exits.length])).toEqual([['fine'], {ok:true}, 0]);
        for (const part of [/scratch bad name/, /scratch list/, /node Bad should/, /no_when: an exit needs a when/, /no_node: an exit goes to elsewhere/,
            /no_scratch: nothing is called scratch\.missing/, /no_field: nothing is called quests\.fine\.gone/, /no_name: Unknown name "window"/,
            /no_set: scratch\.missing isn't a scratch entry/, /bad_set: turn isn't a scratch entry/, /bad_xp: xp should be/, /both: a phrase has shown or hidden/,
            /bad_gold: gold should be a number/, /bad_give: give should be a list/, /no_item: there's no item nothing/, /bad_take: take should be/,
            /no_kind: there's no item nothing/, /minds: attitude and quest are a conversation's/,
            /leads_out: an exit to a node left out/, /start nowhere isn't a node/, /two: scratch ok is declared twice/, /two: node fine is in one too/]) {
            expect(problems.filter(p => part.test(p)).length, String(part)).toBe(1);
        }
        expect(problems.length).toBe(22);
    });
    
    test('reaching a node, or taking an exit, gives your character gold and things, or takes them, as many as it has; what it can\'t carry is at its feet (Maynard, 12-30)', async ({page}) => {
        const problems = await playWith(page, {q:{
            scratch:{owed:30}, start:['paid'],
            nodes:{
                paid:{title:'Paid', gold:'scratch.owed', give:[{kind:'dart', count:2}], exits:[{when:"has('dart') == 0", to:'heavy', gold:-1000}]},
                heavy:{title:'Heavy', give:[{kind:'anvil_of_the_test', count:1}]}
            }
        }});
        // (No such thing: the second node's left out, and the exit to it)
        expect(problems.length).toBe(2);
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(), n = kind => g.countOf(c, kind), out = {},
                lying = kind => (g.gameMap.ground.get(g.key(c.x, c.y))?.inventory.items ?? []).reduce((n, it) => n + (it.kind === kind ? it.count : 0), 0),
                logged = () => g.combatLog.splice(0).filter(e => ['given', 'taken'].includes(e.kind)).map(e => hc.logText.logEntry(e));
            out.paid = [logged(), n('dart') + lying('dart')];
            // Again, with twenty gold, and more than it can carry
            hc.quests.define({q:{start:['gone'], nodes:{
                gone:{exits:[{when:"has('dart') == 0", to:[], gold:-1000, take:{rock:3}, give:[{kind:'plate_armor', count:40}]}]}
            }}});
            c.inventory = {items:[]};
            g.giveItem(c, g.makeItem('gold_coin', 20));
            g.giveItem(c, g.makeItem('rock', 2));
            g.settleQuests();
            out.gone = [logged(), n('gold_coin'), n('rock')];
            out.left = [n('plate_armor') < 40, n('plate_armor') + lying('plate_armor')];
            // What's in a thing that's taken is its own still
            hc.quests.define({q:{start:['handed'], nodes:{handed:{exits:[{when:"has('belt_pouch') > 0", to:[], take:{belt_pouch:1}}]}}}});
            const pouch = g.makeItem('belt_pouch');
            pouch.inventory = {items:[g.makeItem('bandage', 3)]};
            c.inventory = {items:[pouch]};
            g.settleQuests();
            out.pouch = [logged(), n('belt_pouch'), n('bandage') + lying('bandage')];
            return out;
        });
        expect(r.paid).toEqual([['Tess gets 30 gold coins, 2 darts.'], 2]);
        expect(r.gone).toEqual([['Tess parts with 20 gold coins, 2 rocks.', expect.stringMatching(/^Tess gets plate armor/)], 0, 0]);
        expect(r.left).toEqual([true, 40]);
        expect(r.pouch).toEqual([['Tess parts with belt pouch.'], 0, 3]);
    });
    
    test('a game keeps the quests\' state, not their graph: saved and loaded; a node or scratch entry that\'s gone is dropped, a new one is as new, and a start not reached is started', async ({page}) => {
        await playWith(page, GRAPH);
        await after(page, () => {});
        await after(page, g => {g.scratch.told = true;});
        const r = await page.evaluate(graph => {
            const g = hc.app.game, data = JSON.parse(JSON.stringify(g.exportToObj())), out = {saved:data.quests},
                look = () => [g.questTitles(), {...g.scratch}, g.questLog.map(e => e.node)];
            // As it was
            g.importFromObj(JSON.parse(JSON.stringify(data)));
            out.same = look();
            // The graph since changed: the right hand and a scratch entry gone, a new node that
            // starts, and a new entry
            const {right:_, ...nodes} = graph.test.nodes;
            nodes.first = {...nodes.first, exits:[{when:'scratch.told', to:'left'}]};
            // (One to stay at for good: an exit that never opens)
            hc.quests.define({test:{scratch:{told:false, steps:0, fresh:7}, start:['wait', 'extra'],
                nodes:{...nodes, extra:{title:'An extra', exits:[{when:'false', to:[]}]}}}});
            g.importFromObj(JSON.parse(JSON.stringify(data)));
            out.changed = [look(), Object.keys(g.questNodes)];
            // A game saved before there were quests: as a new game's
            const old = JSON.parse(JSON.stringify(data));
            delete old.quests;
            g.importFromObj(old);
            out.old = [look(), g.questNodes.wait.count];
            return out;
        }, GRAPH);
        expect(r.saved).toEqual({
            scratch:{told:true, steps:1, name:'somebody'}, lore:{},
            nodes:{
                wait:{active:false, done:true, count:1, at:1}, first:{active:false, done:true, count:1, at:2},
                left:{active:true, done:false, count:1, at:3}, right:{active:true, done:false, count:1, at:3},
                join:{active:false, done:false, count:0, at:null}, end:{active:false, done:false, count:0, at:null}
            },
            log:[
                {node:'first', title:'The first thing', at:2, left:3, why:'You told nobody.', told:[]},
                {node:'left', title:'The left hand', at:3, left:null, why:'', told:[]},
                {node:'right', title:'The right hand', at:3, left:null, why:'', told:[]}
            ]
        });
        expect(r.same).toEqual([['The left hand', 'The right hand'], {told:true, steps:1, name:'somebody'}, ['first', 'left', 'right']]);
        // (The log keeps what was said of a node that's gone; the new start is started as it loads)
        expect(r.changed).toEqual([
            [['The left hand', 'An extra'], {told:true, steps:1, fresh:7}, ['first', 'left', 'right', 'extra']],
            ['wait', 'first', 'left', 'join', 'end', 'extra']
        ]);
        expect(r.old).toEqual([[['The first thing', 'An extra'], {told:false, steps:0, fresh:7}, ['extra', 'first']], 1]);
    });
    
    test('what a condition can ask of the game: turn, gold, the party, counters, what\'s carried, and what\'s been seen, offered and sanctified on a map', async ({page}) => {
        const r = await page.evaluate(() => {
            const g = hc.app.game, c = g.getPlayerCore(),
                ask = src => hc.expr.compile(src, hc.quests.NAMES, hc.quests.FUNCTION_NAMES)(g.questScope());
            const had = ask("carried('vial')");
            g.addItem(c, g.makeItem('vial'), true);
            g.addItem(c, g.makeItem('gold_coin', 12), true);
            g.kills = 3;
            const mine = g.addPiece('core', 'player', 1, 0);
            mine.level = 4;
            g.addItem(mine, g.makeItem('vial'), true);
            return [
                ask('turn'), ask('day'), ask('gold') >= 12, ask('kills + piecesLost + followersJoined + goldFound'),
                ask('party.size'), ask('party.level'), ask('pc.level') === c.level, ask("carried('vial')") - had, ask("carried('nothing')"),
                ask("on('endless')"), ask("on('town')"), ask("seen('town', 'cave_mouth')"), ask("seen('endless', 'nowhere')"),
                ask("distance('town', 'cave_mouth')"), ask("distance('endless', 'nowhere') <= 5"),
                ask("offered('endless', 'nowhere', 'blood')"), ask("sanctified('endless', 'nowhere')"),
                ask("destroyed('town', 'cave_fissure')"), ask("destroyed('endless', 'nowhere')"), ask('max(min(3, 9), abs(-2))')
            ];
        });
        expect(r).toEqual([1, 1, true, 3, 2, 4, true, 2, 0, true, false, false, false, Infinity, false, 0, false, false, false, 3]);
    });
    
    test('the info panel lists the titles of what you\'re doing; one clicked, Shift+Q or the menu\'s Quests opens the sheet\'s Quests tab: each with its text and objectives, and what\'s happened; Q there closes it', async ({page}) => {
        await playWith(page, GRAPH);
        const title = name => page.getByRole('button', {name, exact:true}).filter({visible:true});
        await expect(page.getByText(T('info-quests'), {exact:true}).filter({visible:true})).toHaveCount(0);
        await after(page, () => {});
        await after(page, g => {g.scratch.told = true;});
        await page.evaluate(() => hc.view.draw());
        await expect(page.getByText(T('info-quests'), {exact:true}).filter({visible:true})).toHaveCount(1);
        await expect(title('The left hand')).toBeVisible();
        await expect(title('The right hand')).toBeVisible();
        // A title clicked: the sheet, at Quests
        await title('The right hand').click();
        await expect(sheetTab(page, 'quests')).toBeVisible();
        const lines = sel => page.locator(sel).filter({visible:true}).allTextContents();
        expect(await lines('[data-quest]')).toEqual(['The left hand', 'The right hand']);
        await expect(page.getByText(ICONS.ICON_OPEN + ' Steps: 1/3', {exact:true})).toBeVisible();
        await expect(page.getByText(ICONS.ICON_CHECKED + ' Day 1', {exact:true})).toBeVisible();
        // (What's only been reached is no recollection yet)
        expect([await lines('[data-quest-day]'), await lines('[data-quest-log]'), await lines('[data-quest-told]')])
            .toEqual([['Day 1.003'], ['The first thing'], ['You told nobody.']]);
        // Q closes it, on its own tab; Shift+Q opens it again; and the menu's Quests
        await page.keyboard.press('q');
        await expect(sheetTab(page, 'quests')).toBeHidden();
        await page.keyboard.press('Shift+Q');
        await expect(sheetTab(page, 'quests')).toBeVisible();
        await page.keyboard.press('h');
        await expect(sheetTab(page, 'character')).toBeVisible();
        await page.keyboard.press('q');
        await expect(sheetTab(page, 'quests')).toBeVisible();
        await button(page, CLOSE).click();
        await openMenu(page);
        await menuItem(page, T('btn-quests')).click();
        await expect(sheetTab(page, 'quests')).toBeVisible();
        await button(page, CLOSE).click();
        // Nothing doing, and nothing done: it says so
        await playWith(page, {});
        await page.keyboard.press('Shift+Q');
        await expect(page.getByText(T('sheet-quests-none'), {exact:true})).toBeVisible();
        await expect(page.getByText(T('sheet-quests-log-none'), {exact:true})).toBeVisible();
    });
});

test('Recollections (Maynard, 1-2): what\'s happened, oldest first, each message on the day it was shown; beside it, Current Objectives; each scrolled by itself, the first opening at the latest and staying where it\'s put', async ({page}) => {
    await startGame(page);
    await playWith(page, {t:{
        start:['wake', 'long'],
        nodes:{
            wake:{title:'Wake', message:'You wake.', exits:[{when:'turn >= 3', to:['walk'], log:'You got up.', message:'The sun rises.'}]},
            walk:{title:'Walk', exits:[{when:'turn >= 4', to:['end'], log:'You walked.'}]},
            end:{title:'The end'},
            long:{title:'A long one', text:'A line.\n'.repeat(200), message:'Once.\n'.repeat(200), exits:[{when:'false', to:[]}]}
        }
    }});
    await after(page, () => {});
    await after(page, () => {});
    await after(page, () => {});
    const story = () => page.evaluate(() => hc.app.game.questStory().map(e => [e.at, e.title, e.texts.map(t => t.slice(0, 20).split('\n')[0])])),
        whole = [[1, 'Wake', ['You wake.']], [1, 'A long one', ['Once.']], [3, 'Wake', ['You got up.', 'The sun rises.']], [4, 'Walk', ['You walked.']], [4, 'The end', []]];
    expect(await story()).toEqual(whole);
    // Saved and loaded, the same; and by a game that didn't keep when a message was shown
    await page.evaluate(() => {
        const g = hc.app.game, o = JSON.parse(JSON.stringify(g.exportToObj()));
        for (const e of o.quests.log) for (const m of e.told) delete m.at;
        g.prompts.length = 0;
        g.importFromObj(o);
        hc.view.draw();
    });
    expect(await story()).toEqual(whole);
    await page.keyboard.press('Shift+Q');
    const lines = sel => page.locator(sel).filter({visible:true}).allTextContents();
    expect([await lines('[data-quest-day]'), await lines('[data-quest-log]'), await lines('[data-quest]')])
        .toEqual([['Day 1.001', 'Day 1.003', 'Day 1.004'], whole.map(([, title]) => title), ['A long one']]);
    // Each pane: where it's scrolled to, and how far it could be
    const panes = top => page.evaluate(top => ['[data-quest-log]', '[data-quest]'].map(sel => {
            let p = document.querySelector(sel);
            while (getComputedStyle(p).overflowY !== 'auto') p = p.parentElement;
            if (top !== null) p.scrollTop = top;
            return [Math.round(p.scrollTop), p.scrollHeight - p.clientHeight, Math.round(p.getBoundingClientRect().left)];
        }), top),
        [was, doing] = await panes(null);
    expect([was[0] === was[1], was[1] > 100, doing[0], doing[1] > 100, was[2] < doing[2]]).toEqual([true, true, 0, true, true]);
    await panes(50);
    await page.keyboard.press('h');
    await page.keyboard.press('q');
    expect((await panes(null)).map(([at]) => at)).toEqual([50, 50]);
});

test('lore (Maynard, 12-30): a node, an exit or something said teaches it, once; it\'s in the sheet\'s Lore & Personae tab, with who\'s been talked to, its words as things stand now; a message shown is kept in the quest log, to read again; what\'s wrong with it is said', async ({page}) => {
    await startGame(page);
    const problems = await playWith(page, {t:{
        scratch:{n:1},
        start:['a'],
        nodes:{
            a:{title:'First', lore:'moon', message:{title:'Seen', text:'A light.\n\nThen dark.'}, exits:[{when:'turn >= 2', to:'b', lore:['moon', 'sea'], message:'Gone.'}]},
            b:{title:'Second', exits:[{when:'knows(\'sea\') && false', to:[]}]},
            c:{lore:'nothing'},
            d:{exits:[{when:'knows(\'nothing\')', to:[]}]}
        },
        lore:{
            moon:{title:'The moon', text:['It is {scratch.n}.', {text:'Risen.', shown:'quests.a.done'}]},
            sea:{title:'The sea', text:'Wide.'},
            untitled:{text:'x'},
            'Bad Id':{title:'x'}
        }
    }});
    expect(problems.map(p => p.replace(/^t: /, ''))).toEqual([
        'lore untitled: needs a title', 'lore Bad Id: should be {title, text}, its id lower case letters, digits and _',
        'node c: lore should be the id of a lore entry, or a list of them: left out', 'node d: there\'s no lore nothing: left out'
    ]);
    const known = () => page.evaluate(() => [hc.app.game.loreKnown(), hc.app.game.questLog.map(e => e.told.map(m => m.text))]);
    expect(await known()).toEqual([[{id:'moon', title:'The moon', text:'It is 1.', at:1}], [['A light.\n\nThen dark.']]]);
    await after(page, g => {g.scratch.n = 2;});
    expect(await known()).toEqual([
        [{id:'moon', title:'The moon', text:'It is 2. Risen.', at:1}, {id:'sea', title:'The sea', text:'Wide.', at:2}],
        [['A light.\n\nThen dark.', 'Gone.'], []]
    ]);
    expect(await page.evaluate(() => hc.app.game.combatLog.filter(e => e.kind === 'lore').map(e => hc.logText.logEntry(e))))
        .toEqual([T('log-lore', 'The moon'), T('log-lore', 'The sea')]);
    // Saved and loaded
    await page.evaluate(() => {
        const g = hc.app.game;
        g.prompts.length = 0;
        g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
        hc.view.draw();
    });
    expect((await known())[0].map(l => [l.id, l.at])).toEqual([['moon', 1], ['sea', 2]]);
    // The Quests tab's log has what was shown; the Lore & Personae tab, the lore
    await page.keyboard.press('Shift+Q');
    await expect(page.locator('[data-quest-told="a"]').filter({visible:true})).toHaveText(['A light.\n\nThen dark.', 'Gone.'], {useInnerText:false});
    await page.keyboard.press('p');
    await expect(sheetTab(page, 'personae')).toHaveText(T('tab-personae'));
    const rows = page.locator('[data-persona]').filter({visible:true});
    await expect(rows).toHaveText(['The moonloreDay 1.001', 'The sealoreDay 1.002']);
    await expect(page.locator('[data-lore]').filter({visible:true})).toHaveText('It is 2. Risen.');
    await rows.nth(1).click();
    await expect(page.locator('[data-lore]').filter({visible:true})).toHaveText('Wide.');
});

test.describe('the game\'s own quests', () => {
    let problems;
    test.beforeEach(async ({page}) => {
        // (With the real data: its quests)
        problems = await startGame(page, {realData:true});
    });
    
    test('nothing\'s wrong with the graph', async ({page}) => {
        expect(problems.warnings.filter(w => /quest/i.test(w))).toEqual([]);
        expect(await page.evaluate(() => [hc.quests.ids().length > 0, hc.quests.start()])).toEqual([true, ['begin', 'pale_flame', 'claw_fate']]);
    });
    
    test('a game begun outside the town has none; in the town, hear the elder out, find the cave north of it, tell him, then the altar in the Upper Caverns', async ({page}) => {
        expect(await state(page)).toMatchObject({titles:[], log:[], said:[]});
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, c = g.getPlayerCore(), xp = c.xp,
                mouth = g.gameMap.bridges.byId.get('cave_mouth'),
                at = () => g.activeQuests().map(q => q.id),
                // Your character on open ground n hexes from the cave mouth
                stand = n => {
                    const to = hc.hex.disk(mouth.cells[0].x, mouth.cells[0].y, n + 1).find(({x, y}) =>
                        Math.min(...mouth.cells.map(q => hc.hexDist(q, {x, y}))) === n && g.isOpen(x, y) && !g.fixtureAt(x, y) && !g.pieceAt(x, y));
                    g.gameMap.board.delete(g.key(c.x, c.y));
                    [c.x, c.y] = [to.x, to.y];
                    g.placed(c);
                    g.settleQuests();
                    return at();
                },
                out = {start:at()};
            // (What's said to Zem sets these: see talks.spec.mjs)
            g.scratch.zem_asked = true;
            g.settleQuests();
            out.asked = [at(), g.activeQuests().map(q => !!q.title && !!q.text)];
            // Seen from a way off it isn't found: it is once your character's close
            mouth.cells.forEach(q => g.gameMap.seenCells.add(g.key(q.x, q.y)));
            out.off = stand(12);
            for (let n = 11; n && at()[0] === 'find_cave'; n--) stand(n);
            out.near = [at(), c.xp > xp];
            g.scratch.zem_told = true;
            g.settleQuests();
            out.told = [at(), g.questLog.map(e => [e.node, !!e.why])];
            done(out);
        })));
        expect(r.start).toEqual(['awake']);
        expect(r.asked).toEqual([['find_cave'], [true]]);
        expect(r.off).toEqual(['find_cave']);
        expect(r.near).toEqual([['report_to_zem'], true]);
        // (Why each was left, but the last)
        expect(r.told).toEqual([['find_altar'], [['awake', true], ['find_cave', true], ['report_to_zem', true], ['find_altar', false]]]);
    });
    
    test('what Tibbs took (Maynard, 12-30): once it\'s remembered he\'s asked about finding you as ever, and told so; or if he\'d denied it before, told from the start; he owns up, and gives it back, asked, paid, or as your follower; with it, the shard\'s to follow down; if he died yours, it\'s found on him', async ({page}) => {
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => done(['ask', 'pay', 'yours', 'dead'].map(how => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, c = g.getPlayerCore(), tibb = g.personaPiece('tibb'), out = {},
                // (But waking, which this game's still at)
                at = () => g.activeQuests().map(q => q.id).filter(id => id !== 'awake'), shards = () => g.countOf(c, 'moonstone_shard'),
                shown = g.prompts.length,
                [x, y] = g.neighbors(tibb.x, tibb.y).find(([nx, ny]) => g.isOpen(nx, ny) && !g.pieceAt(nx, ny) && Math.abs(g.riseOf(tibb.x, tibb.y, nx, ny)) < 0.5);
            g.gameMap.board.delete(g.key(c.x, c.y));
            Object.assign(c, {x, y});
            g.gameMap.board.set(g.key(x, y), c.id);
            g.piecesMoved();
            g.setGold(100);
            g.combatRoll = () => how === 'ask' ? 0 : 0.999;
            // (Talked to before, and left wherever; but dead, never: found on him all the same)
            if (how !== 'dead') {
                g.playerTalk(c, tibb);
                // (Paying, he's been asked already, and said there was nothing)
                if (how === 'pay') for (const way of ['found', 'nothing', 'forgotten']) sayTo('tibb', way);
                sayTo('tibb', 'terms');
            }
            out.before = how !== 'dead' && ways('tibb').includes('owns_up');
            if (how === 'dead') {
                // (Never talked to till it's remembered: he's still where he starts. Asked about finding
                // you, you can say so)
                g._reachQuest('find_shard', g.questScope());
                g.playerTalk(c, tibb);
                out.first = g.talks.tibb.node;
                for (const way of ['found', 'nothing']) sayTo('tibb', way);
                out.asked = [ways('tibb'), g.talks.tibb.transcript.length > 0];
                sayTo('tibb', 'forgotten');
                sayTo('tibb', 'denies');
                out.denied = ways('tibb');
                sayTo('tibb', 'caught');
                out.said = g.talks.tibb.node;
                g.talks.tibb.node = 'terms';
            }
            if (how === 'yours' || how === 'dead') {
                g.raiseLevel(c, 7);
                g.setGold(9000);
                g.scaleHirelings();
                g.playerTalk(c, tibb);
                sayTo('tibb', 'hire');
                g.setGold(0); // (so there's room to carry it)
            }
            g._reachQuest('find_shard', g.questScope());
            g.settleQuests();
            if (how === 'dead') {
                g.removePiece(tibb);
                g.settleQuests();
            } else {
                g.playerTalk(c, tibb);
                if (how !== 'yours') {
                    sayTo('tibb', 'meet');
                    g.playerTalk(c, tibb);
                }
                out.asks = ways('tibb').filter(way => ['found', 'caught'].includes(way));
                for (const way of how === 'pay' ? ['caught'] : ['found', 'nothing', 'caught']) sayTo('tibb', way);
                sayTo('tibb', 'owns_up');
                out.ways = ways('tibb');
                const gold = g.countOf(c, 'gold_coin');
                if (how === 'pay') {
                    // (Asked, he won't: then for gold)
                    sayTo('tibb', 'influence');
                    out.refused = [g.talks.tibb.node, shards()];
                }
                sayTo('tibb', how === 'ask' ? 'influence' : 'returned');
                out.paid = gold - g.countOf(c, 'gold_coin');
            }
            return {...out, how, shards:shards(), at:at(), shown:g.prompts.length - shown, lore:g.loreKnown().map(l => l.id)};
        })))));
        const got = {shards:1, at:['follow_shard'], shown:1, lore:['tir_sulkar']};
        expect(r).toEqual([
            {how:'ask', before:false, asks:['found'], ways:['influence', 'returned'], paid:0, ...got},
            {how:'pay', before:false, asks:['caught'], ways:['influence', 'returned'], refused:['price', 0], paid:40, ...got},
            {how:'yours', before:false, asks:['found'], ways:['returned'], paid:0, ...got},
            {how:'dead', before:false, first:'meet', asked:[['caught', 'forgotten'], true], denied:['caught', 'terms'], said:'caught', ...got}
        ]);
    });
    
    test('the apothecary\'s errands (Maynard, 12-31): asked for by talking to her, wormwood, fresh or dried, for which she lends and then gives a hand scythe, that lets anyone harvest; then crawler stalks, from the ledge across the chasm, that takes jumps to get to', async ({page}) => {
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, c = g.getPlayerCore(), her = g.personaPiece('isaura'), out = {},
                at = () => g.activeQuests().map(q => q.id).filter(id => id !== 'awake'),
                put = (x, y) => {
                    g.world.board.delete(g.key(c.x, c.y));
                    [c.x, c.y] = [x, y];
                    g.world.board.set(g.key(x, y), c.id);
                    g.piecesMoved();
                    g.settleQuests();
                },
                home = () => put(...g.neighbors(her.x, her.y).find(([x, y]) => g.isOpen(x, y) && !g.pieceAt(x, y) && Math.abs(g.riseOf(her.x, her.y, x, y)) < 0.5)),
                // What there is to say to her, and whether it can be
                can = way => g.talkView(c, her).options.find((o, i) => ways('isaura')[i] === way)?.why ?? null;
            delete c.skills.harvesting;
            c.inventory.items = [];
            home();
            g.playerTalk(c, her);
            // (Not till you know who she is)
            out.first = [ways('isaura').includes('errand'), at()];
            sayTo('isaura', 'about');
            sayTo('isaura', 'errand');
            sayTo('isaura', 'where');
            const scythe = g.findItem(c, [...c.inventory.items].find(i => i.kind === 'hand_scythe_isaura')?.id)?.item ?? null;
            out.lent = [!!scythe, at(), g.talks.isaura.node, ways('isaura').slice(0, 2)];
            // In hand, it harvests; put down, not
            const plain = g.skillValue(c, 'harvesting');
            out.held = [false, true].map(held => {
                g.unequip(scythe);
                c.inventory.items = c.inventory.items.filter(i => i !== scythe);
                if (held) {
                    c.inventory.items.push(scythe);
                    Object.assign(scythe, {equipped:true, at:['doll/chest/arm#0/hand|hold|0']});
                }
                return [g.canUseSkill(c, 'harvesting'), g.skillValue(c, 'harvesting') - plain, g.canUseSkill(c, 'butchering')];
            });
            // Five aren't enough; six of either sort are, and only they go
            const give = (kind, n) => g.addItem(c, g.makeItem(kind, n), true);
            give('wormwood', 2);
            give('dried_wormwood', 3);
            out.five = can('wormwood');
            give('dried_wormwood', 5);
            out.eight = can('wormwood');
            sayTo('isaura', 'wormwood');
            out.given = [g.countOf(c, 'wormwood'), g.countOf(c, 'dried_wormwood'), g.countOf(c, 'hand_scythe_isaura'), at(), g.questLog.at(-1).left !== null];
            // The second: asked, she sends you over the chasm
            out.next = ways('isaura')[0];
            sayTo('isaura', 'errand_stalks');
            sayTo('isaura', 'across');
            // (Not with stalks from anywhere else, till you've been across)
            out.sent = [at(), can('stalks')];
            give('crawler_stalk', 4);
            out.sent.push(can('stalks'), !!g.playerSay(c, her, wayTo('isaura', 'stalks').index), g.countOf(c, 'crawler_stalk'));
            c.inventory.items = c.inventory.items.filter(i => i.kind !== 'crawler_stalk');
            const map = g.gameMap, ledge = map.placeOf('chasm_ledge'), clumps = [...map.fixtures.values()].filter(f => map.has(f.x, f.y) && f.subtype === 'stalk_clump'),
                by = hc.hex.disk(ledge.x, ledge.y, 1).find(q => g.isOpen(q.x, q.y));
            // Walked to from where you wake? Not without a jump
            const seen = new Set([g.key(c.x, c.y)]), todo = [[c.x, c.y]];
            while (todo.length) {
                const [x, y] = todo.pop();
                for (const [nx, ny] of g.neighbors(x, y)) {
                    if (seen.has(g.key(nx, ny)) || g.isWall(nx, ny) || g.isHole(nx, ny)) continue;
                    seen.add(g.key(nx, ny));
                    // (Nothing climbs the mountains)
                    if (g.climbableAt(nx, ny)) todo.push([nx, ny]);
                }
            }
            out.ledge = [clumps.length, clumps.every(f => hc.hexDist(f, ledge) <= 4), clumps.some(f => seen.has(g.key(f.x, f.y)))];
            put(by.x, by.y);
            out.over = at();
            give('crawler_stalk', 5);
            home();
            g.playerTalk(c, her);
            sayTo('isaura', 'stalks');
            const vial = [];
            g.eachItem(c, i => {if (g.liquidIn(i)?.parts.healing_draught) vial.push(i.kind);});
            out.done = [g.countOf(c, 'crawler_stalk'), vial, at()];
            done(out);
        })));
        expect(r).toEqual({
            first:[false, []], lent:[true, ['gather_wormwood'], 'usual', ['wormwood', 'where']],
            held:[[false, 0, false], [true, 4, false]], five:expect.stringContaining('5'), eight:null,
            given:[0, 4, 1, [], true], next:'errand_stalks', sent:[['cross_chasm'], expect.stringContaining('0'), expect.stringMatching(/chasm/), false, 4],
            ledge:[9, true, false], over:['gather_stalks'], done:[1, ['vial'], []]
        });
    });
    
    test('the apothecary has no wormwood to sell till you\'ve brought her some (Maynard, 12-31): then, as she next restocks', async ({page}) => {
        expect(await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, f = [...g.gameMap.fixtures.values()].find(q => q.subtype === 'apothecary_counter'),
                has = () => f.inventory.items.some(it => /wormwood$/.test(it.kind)),
                restocked = () => {
                    g.turn = f.restockAt;
                    g.tickSchedule();
                    return has();
                },
                out = [f.inventory.items.length > 3, has(), restocked()];
            g._reachQuest('gather_wormwood', g.questScope());
            out.push(restocked());
            g.scratch.isaura_wormwood = true;
            g.settleQuests();
            out.push(has(), restocked());
            done(out);
        })))).toEqual([true, false, false, false, false, true]);
    });
    
    test('whether the fixture at a place has been destroyed (Maynard, 12-30: the creeper fissure by the cave mouth): gone, or only what it leaves is there', async ({page}) => {
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('town', m => {
            hc.app.startMap(m, 5, null);
            const g = hc.app.game, {x, y} = g.gameMap.placeOf('cave_fissure'), at = g.key(x, y), {fixtures} = g.gameMap,
                there = () => [fixtures.get(at)?.subtype, g.questScope().call('destroyed', ['town', 'cave_fissure'])],
                out = [there()];
            g.removeFixture(fixtures.get(at));
            out.push(there());
            fixtures.set(at, g.makeFixture(x, y, 'wooden_door'));
            out.push(there());
            g.removeFixture(fixtures.get(at));
            out.push(there());
            done(out);
        })));
        expect(r).toEqual([['creeper_fissure', false], [undefined, true], ['wooden_door', false], ['broken_door', true]]);
    });
    
    test('the altar in the Upper Caverns: found once it\'s seen, then to sanctify, the blood on it counted, and done once it\'s sanctified', async ({page}) => {
        const r = await page.evaluate(() => new Promise(done => hc.maps.loadMap('caverns_1', m => {
            hc.app.startMap(m, 1, null);
            const g = hc.app.game, map = g.gameMap, cells = map.mapCells, c = g.getPlayerCore(),
                altar = map.tileGenerator.placeOf('temple/altar'), f = map.fixtures.get(g.key(altar.x, altar.y)),
                at = () => g.activeQuests().map(q => q.id), out = {},
                // What there is to do, as it's told: [whether it says n mL are on it, whether it's done]
                told = n => g.activeQuests()[0].objectives.map(o => [new RegExp(`\\b${n}\\b`).test(o.name), o.done]);
            // (As if come down from the town)
            g._reachQuest('find_altar', g.questScope());
            g.settleQuests();
            out.before = at();
            // The core onto the dais, beside the altar: it sees it
            const [nx, ny] = hc.hex.dirs.map(([dx, dy]) => [altar.x + dx, altar.y + dy]).find(([x, y]) => cells.isOpen(x, y) && !cells.pieceAt(x, y));
            map.board.delete(g.key(c.x, c.y));
            [c.x, c.y] = cells.at(nx, ny);
            g.placed(c);
            g.piecesMoved();
            g.settleQuests();
            out.found = [at(), told(0)];
            // A vial of blood poured over it, 30 mL; then a rag of 50 more wrung out
            Object.assign(map.rules, {apPool:'10', pourCost:'0.5', wringCost:'0.5'});
            c.ap = g.apMax(c);
            const vial = g.makeItem('vial'), rag = g.makeItem('rag');
            g.addItem(c, vial, true);
            g.addItem(vial, g.makeLiquid('blood', 30));
            g.playerPour(c, vial.id, altar.x, altar.y);
            out.part = [told(30), !!f.state.sanctified];
            rag.soaked = {blood:50};
            g.addItem(c, rag, true);
            g.playerWring(c, rag.id, {x:altar.x, y:altar.y});
            // (Its god's: Maynard, 12-30)
            out.god = f.god;
            out.done = [at(), !!f.state.sanctified, g.questLog.map(e => [e.node, !!e.why])];
            // The vision, shown, and kept in the log; what it taught; and the count of altars bound
            const {message} = hc.quests.get('sanctify_altar').exits[0], vision = g.questText(message.text);
            out.vision = [vision.length > 100, g.prompts.filter(p => p.kind === 'message').map(p => p.text === vision),
                g.questLog.find(e => e.node === 'sanctify_altar').told.map(m => m.text === vision),
                g.loreKnown().map(l => l.id), g.scratch.altars_bound];
            g.importFromObj(JSON.parse(JSON.stringify(g.exportToObj())));
            const g2 = hc.app.game;
            out.kept = [g2.questLog.find(e => e.node === 'sanctify_altar').told[0].text === vision, g2.loreKnown().map(l => l.id)];
            done(out);
        })));
        expect(r.before).toEqual(['find_altar']);
        expect(r.found).toEqual([['sanctify_altar'], [[true, false]]]);
        expect(r.part).toEqual([[[true, false]], false]);
        expect(r.god).toBe('thazul_na_zhur');
        expect(r.done).toEqual([['find_shard'], true, [['find_altar', true], ['sanctify_altar', true], ['altar_sanctified', false], ['find_shard', false]]]);
        expect(r.vision).toEqual([true, [true], [true], ['altars', 'thazul_na_zhur', 'white_shard'], 1]);
        expect(r.kept).toEqual([true, ['altars', 'thazul_na_zhur', 'white_shard']]);
    });
});
