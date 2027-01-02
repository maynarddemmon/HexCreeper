/*  Quests (Maynard, 12-29; claude/dialog-quests-plan.md in the project): one directed graph
    of nodes for the whole game, and one or more pointers into it. The nodes pointed at are
    what's active: they say what you're doing. A pointer moves along one of its node's exits
    once that exit's condition holds. There are no separate quests, and nothing's won or lost:
    whatever of that there is falls out of the nodes.
    
    The graph is the data's: init.json5's "quests" lists its files, data/quests/<id>.json5
    (see Maps.js), each
        {scratch:{name:value}, start:[node id], nodes:{id:node}, lore:{id:{title, text}}}
    all their nodes one graph, their ids one set (lower case letters, digits and _).
    
    Lore (Maynard, 12-30: "entries on various topics you've uncovered or learned about") is
    what you've learned, an entry a topic: its title and text are text (see below), read as
    things stand when it's shown, so one can say more once more's happened. A node, an exit
    or something said gives one (lore, below); the sheet's Lore & Personae tab lists them.
    
    A node:
        title       what it's called: text (see below). One with no title is never shown or
                    logged: somewhere to wait, or to split and join at.
        text        what it's about: text.
        objectives  [{name, done}]: things to do there, each shown as done or not: name is
                    text, done a condition. They're only shown: its exits say when it's left
                    (but see when, below).
        exits       [{when, to, log}]: the ways on, tried in order, the first whose when (a
                    condition) holds taken as soon as it does. Without a when, a node with
                    objectives is left once they're all done. to is a node's id, or a list of
                    them (the pointer splits; none, [], and it's gone), and log text for the
                    quest log, why it was left. What a node does as it's reached, an exit can
                    as it's taken (see below). A node with no exits is the end of a thread
                    (Maynard, 12-29: it needn't say so): a pointer reaching it is done with at
                    once. (One to stay at for good has an exit that never opens,
                    {"when":"false"}.)
    What reaching a node, or taking an exit, does (to your character; in a conversation, what's
    said does as much to whoever's talking: see Talks.js), all of it if there's any:
        xp          XP.
        gold        gold it's given, or below 0, that's taken: a number, or an expression.
        give        things it's given: a list of items (see Items.parseItemList); what it
                    can't carry is at its feet.
        take        things taken from it: {item id:how many}, as many as it has; how many is a
                    number, or an expression (6 of either of two kinds, say; 0 for none).
        hand        (a conversation's) things the person hands over out of what they have on
                    them: {item id:how many}, as take's; as many as they have.
        stow        (a quest's) things put into what stands at a place: {map, place, items: a
                    list of items}; into the fixture there (a chest, a cache), or with none, on
                    the ground there. Nothing, if the map isn't in play.
        set         scratch values set, {"scratch.<name>":expression}, in order.
        message     what's shown, in a dialog: text, or {title, text} (Maynard, 12-29: "start
                    the game with a narrative message"). The quest log keeps it, with the
                    node it was shown at, to read again (Maynard, 12-30).
        heard       text, a line in the game's log: what's heard, say (Maynard, 12-30).
        lore        lore learned: an entry's id, or a list of them.
        talk        a person's id (see Talks.js): a conversation with them opens, your
                    character's, after any message.
    
    Scratch (Maynard: "a shared scratch space that can hold booleans, numbers, strings") is
    somewhere for the data to keep state of its own: each entry declared, with the value it
    starts as, in any file's "scratch"; one set of names (start each with what it's about).
    Conversations share it (see Talks.js).
    
    Text is a string, or a list of phrases joined by spaces, each a string or {text, shown}
    (or hidden: one or the other), there only while its condition holds. A string may have
    expressions in braces: "{min(offered('caverns_1', 'temple/altar', 'blood'), 50)}/50 mL".
    
    Conditions and expressions are Expr.js's, over (see VALUES and FUNCTIONS):
        scratch.<name>                      a scratch entry
        quests.<id>.active, .done, .count   a node: pointed at now; reached and since left;
                                            how many times it's been reached
        party.size, party.level, party.room how many are yours, the highest level of them, and
                                            how many more followers you can have
        party.followers, party.most         how many followers you have, and how many you can (one
                                            who came whatever room there was may be over it)
        pc.name, .level, .species, .background, .gold, .str...   your character
        pc.core                             whether that's who it is: in a conversation, pc is
                                            whoever of yours is talking (see Talks.js)
        turn, day, gold, kills, piecesLost, followersJoined, goldFound
        on(map)                             whether your character's on that map
        seen(map, name)                     whether you've seen what's named on a map: a level
                                            bridge or a teleporter by its id, or a place
        distance(map, name)                 how many hexes your character is from it (the nearest
                                            cell of it): distance('town', 'cave_mouth') <= 5
        offered(map, place, liquid)         mL of it poured on the fixture at a place
        sanctified(map, place)              whether the altar there is
        found(map, place)                   whether what's hidden at a place has been found (see
                                            Secrets.js), or nothing's hidden there
        knows(lore)                         whether that lore's been learned
        lost(person)                        whether that person joined you, and is no more
        along(person)                       whether that person is one of your followers now
        holds(person, item)                 how many of that item that person has on them
        destroyed(map, place)               whether the fixture there has been: there's none, or
                                            only what one leaves (a broken door, a stump)
        carried(kind)                       how many of an item kind your pieces carry
        has(kind), skill(id), trait(id)     how many of an item kind your character carries, its
                                            value with a skill, and whether it has a trait
        min, max, abs
    
    They're worked out, for the active nodes only, after everything you do and as each turn
    ends (Game.settleQuests): Maynard, "quests will change at random times in response to
    changes in the game world", so a node's state is kept current while it's sat at. (TimeCorps
    watches what an expression reads; this game's state is plain data, so it's asked.)
    
    A game keeps only state: each node's (questNodes: {id:{active, done, count, at}}), the
    scratch values (scratch), and the log (questLog: [{node, title, at, left, why, told}],
    each node reached that has a title, with when and, once left, why, as it was said; told, the
    messages shown there, [{title, text, at}]: see questStory). The graph stays
    the data's, so a node put right reaches a saved game; a node a save has that's gone is
    dropped, and a start node it hasn't reached is started. */
(pkg => {
    'use strict';
    
    const {isObj, isNatNum, XP_UNIT, ITEM_GOLD} = pkg,
        
        ID = /^[a-z0-9_]+$/,
        SET_KEY = /^(scratch|npc)\.([A-Za-z_]\w*)$/,
        SCRATCH_TYPES = ['boolean', 'number', 'string'], // what a scratch entry can be
        BEEN = ['been', 'beenNow'],   // (a conversation's functions: see Talks.js)
        
        // How many times over the active nodes' exits are tried in one go (see settleQuests):
        // more than any thread is long at once; past it, the graph is going round in circles.
        PASSES = 50,
        
        // The values an expression can use, from the game.
        VALUES = {
            scratch:g => g.scratch,
            quests:g => g.questNodes,
            party:g => {
                const mine = g.allPiecesOf('player');
                return {
                    size:mine.length, level:Math.max(0, ...mine.map(p => p.level ?? 0)),
                    // (How many more followers you can have: see Recruits.js)
                    room:Math.max(0, g.followersMost() - g.followers().length),
                    followers:g.followers().length, most:g.followersMost()
                };
            },
            pc:g => pcOf(g, g.getPlayerCore()),
            turn:g => g.turn,
            day:g => pkg.dayOf(g.turn).day,
            gold:g => g.goldHeld(),
            kills:g => g.kills,
            piecesLost:g => g.piecesLost,
            followersJoined:g => g.followersJoined,
            goldFound:g => g.goldFound
        },
        // The functions one can call: each has the game, the character it's asked of (yours, or
        // in a conversation the one talking), and its arguments
        FUNCTIONS = {
            on:(g, _p, map) => g.getPlayerCore()?.mapId === map,
            // (Without fog, what's there is seen)
            seen:(g, _p, map, name) => namedOn(g, map, name)
                .some(c => !pkg.cfg.VISION.fog || g.maps.get(map).seenCells.has(g.key(c.x, c.y))),
            // (Infinity, if there's nothing by that name, or its map isn't in play)
            distance:(g, p, map, name) => p ? Math.min(...namedOn(g, map, name).map(c => g.cellDist(p, c))) : Infinity,
            offered:(g, _p, map, place, liquid) => fixtureAt(g, map, place)?.offered?.[liquid] ?? 0,
            sanctified:(g, _p, map, place) => !!fixtureAt(g, map, place)?.state?.sanctified,
            // (Not if there's no such place, or its map isn't in play)
            destroyed:(g, _p, map, place) => {
                const f = fixtureAt(g, map, place);
                return !!g.maps.get(map)?.placeOf(place) && (!f || pkg.fixtures.list().some(kind => kind.destroyInto === f.subtype));
            },
            // (Nor then)
            found:(g, _p, map, place) => {
                const c = g.maps.get(map)?.placeOf(place);
                return !!c && !g.secretAt(c.x, c.y);
            },
            knows:(g, _p, id) => Object.hasOwn(g.lore, id),
            // (One for hire who was yours as they died: see Recruits.js)
            lost:(g, _p, id) => !!g.talks[id]?.joined && !g.personaPiece(id),
            along:(g, _p, id) => g.personaPiece(id)?.owner === 'player',
            holds:(g, _p, id, kind) => (q => q ? g.countOf(q, kind) : 0)(g.personaPiece(id)),
            carried:(g, _p, kind) => g.allPiecesOf('player').reduce((n, q) => n + g.countOf(q, kind), 0),
            has:(g, p, kind) => p ? g.countOf(p, kind) : 0,
            skill:(g, p, id) => p ? g.skillValue(p, id) : 0,
            trait:(g, p, id) => !!p && g.hasTrait(p, id),
            min:(_g, _p, ...a) => Math.min(...a),
            max:(_g, _p, ...a) => Math.max(...a),
            abs:(_g, _p, a) => Math.abs(a)
        },
        // What there is for the first argument of those that take the id of something of the
        // data's, and what it is, if it's written out: one there isn't is a mistake
        IDS = {
            carried:[id => pkg.items.get(id), 'item'], has:[id => pkg.items.get(id), 'item'],
            skill:[id => pkg.skills.get(id), 'skill'], trait:[id => pkg.traitById(id), 'trait'],
            knows:[id => loreIds.has(id), 'lore']
        },
        // A character, as an expression reads it (pc: yours, or in a conversation the one
        // talking): whether it's your own, not a follower; its name, level, species and first
        // background (their ids), the gold it carries, and its stats
        pcOf = (g, p) => ({
            core:!!p && p === g.getPlayerCore(), name:p?.name ?? '', level:p?.level ?? 0, species:p?.species ?? '', background:p?.backgrounds?.[0]?.id ?? '',
            gold:p ? g.countOf(p, ITEM_GOLD) : 0,
            // (As they are now, with what its needs, its load and what it wears do to them)
            ...(vars => Object.fromEntries(pkg.STATS.map(s => [s, vars?.[s] ?? 0])))(p ? g.statVars(p) : null)
        }),
        NAMES = Object.keys(VALUES),
        FUNCTION_NAMES = Object.keys(FUNCTIONS),
        // What a path may go on with after each of the names that are objects: any of a
        // node's, by its id (see pathProblem)
        FIELDS = {
            party:['size', 'level', 'room', 'followers', 'most'], pc:['core', 'name', 'level', 'species', 'background', 'gold', ...pkg.STATS],
            quests:['active', 'done', 'count'],
            npc:['talks', 'name', 'level', 'attitude', 'price', 'chance', 'wait', 'spurned', 'home', 'yours', 'shop']
        },
        
        /*  What compiles the data's conditions (expression), text (phrases), numbers (amount)
            and what a node or an exit does (effects), with what they name checked: scratch
            entries (declared: {name:value}), nodes (hasNode(id)), items, skills and traits,
            and in a conversation (see Talks.js: talking, {scratch, hasNode(id)}; null, in the
            quests' graph), the person's own scratch and nodes. Each throws an Error saying
            what's wrong. */
        reader = (declared, hasNode, talking = null) => {
            const names = talking ? [...NAMES, 'npc'] : NAMES,
                functions = talking ? [...FUNCTION_NAMES, ...BEEN] : FUNCTION_NAMES,
                ids = talking ? {...IDS, ...Object.fromEntries(BEEN.map(name => [name, [talking.hasNode, 'node']]))} : IDS,
                stores = {scratch:declared, ...talking ? {npc:talking.scratch} : {}},
                known = path => {
                    const [root, a, b, ...more] = path;
                    if (root === 'scratch') return a !== undefined && b === undefined && Object.hasOwn(declared, a);
                    if (root === 'npc') {
                        return a !== undefined && b === undefined && (Object.hasOwn(talking.scratch, a) || FIELDS.npc.includes(a));
                    }
                    if (root === 'quests') return hasNode(a) && FIELDS.quests.includes(b) && !more.length;
                    return FIELDS[root] ? FIELDS[root].includes(a) && b === undefined : a === undefined;
                },
                checked = fn => {
                    const bad = fn.paths.find(path => !known(path));
                    if (bad) throw new Error('nothing is called ' + bad.join('.'));
                    for (const [name, [id]] of fn.calls) {
                        const [there, what] = ids[name] ?? [];
                        if (there && typeof id === 'string' && !there(id)) throw new Error(`there's no ${what} ${id}`);
                    }
                    return fn;
                },
                expression = src => checked(pkg.expr.compile(src, names, functions)),
                // Text (see above) as [{text(scope), shown(scope) or null}]
                phrases = text => [text ?? []].flat().map(phrase => {
                    const {text:words, shown, hidden} = isObj(phrase) ? phrase : {text:phrase};
                    if (shown !== undefined && hidden !== undefined) throw new Error('a phrase has shown or hidden, not both');
                    const when = shown ?? (hidden === undefined ? undefined : '!(' + hidden + ')');
                    return {
                        text:checked(pkg.expr.template(words, names, functions)),
                        shown:when === undefined ? null : expression(typeof when === 'boolean' ? String(when) : when)
                    };
                }),
                // A number, or an expression that gives one, as a function of a scope: what it
                // comes to, 0 if that's no number; what's what it is
                amount = (v, what) => {
                    if (!(typeof v === 'string' || Number.isFinite(v))) throw new Error(what + ' should be a number, or an expression');
                    const n = expression(String(v));
                    return scope => (k => Number.isFinite(k) ? k : 0)(n(scope));
                },
                // What reaching a node or taking an exit does (see above, and for attitude and
                // quest, which only a conversation's does, Talks.js): {xp, gold and attitude (each
                // (scope) => n), give (a list of items, parsed), take:[[item id, how many (scope) => n]],
                // quest:[node id], set:[[store, name, value(scope)]], message:{title, text} or
                // null, talk: a person's id or null}
                effects = ({xp = 0, gold = 0, give = [], take = {}, hand = {}, stow = null, attitude = 0, quest = [], set = {}, message = null, talk = null, lore = [], heard = null}) => {
                    const things = pkg.Items.parseItemList(give), [none] = things ? pkg.Items.unknownIn(things) : [],
                        taken = isObj(take) ? Object.entries(take) : [[]], handed = isObj(hand) ? Object.entries(hand) : [[]],
                        points = [quest].flat(), learned = [lore].flat(),
                        counted = list => list.every(([id, n]) => pkg.items.get(id) && !pkg.items.get(id).fluid && (typeof n === 'string' || isNatNum(n) && n > 0));
                    if (!learned.every(id => loreIds.has(id))) throw new Error('lore should be the id of a lore entry, or a list of them');
                    if (!(Number.isFinite(xp) && xp >= 0)) throw new Error('xp should be a number, 0 or more');
                    if (!things) throw new Error('give should be ' + pkg.Items.parseItemList.says);
                    if (none !== undefined) throw new Error('there\'s no item ' + none);
                    // (Fluids aren't handed over: see Items.takeFrom)
                    if (!counted(taken)) throw new Error('take should be {an item\'s id (not a fluid\'s):how many, a number or an expression}');
                    if (!counted(handed)) throw new Error('hand should be {an item\'s id (not a fluid\'s):how many, a number or an expression}');
                    if (!talking && handed.length) throw new Error('hand is a conversation\'s');
                    const stowed = stow === null ? null : isObj(stow) ? pkg.Items.parseItemList(stow.items) : undefined;
                    if (stow !== null && (talking || !stowed || typeof stow.map !== 'string' || typeof stow.place !== 'string' ||
                        pkg.Items.unknownIn(stowed).length)) {
                        throw new Error('stow should be {map, place, items: ' + pkg.Items.parseItemList.says + '}, and is a quest\'s');
                    }
                    if (!isObj(set)) throw new Error('set should be {"scratch.<name>":expression}');
                    if (!(talk === null || typeof talk === 'string')) throw new Error('talk should be a person\'s id');
                    if (talking ? message !== null || talk !== null : attitude !== 0 || points.length) {
                        throw new Error(talking ? 'message and talk are a quest\'s' : 'attitude and quest are a conversation\'s');
                    }
                    if (!points.every(hasNode)) throw new Error('quest should be the id of a quest\'s node, or a list of them');
                    return {
                        xp, gold:amount(gold, 'gold'), give:things, take:taken.map(([id, n]) => [id, amount(n, 'take')]),
                        hand:handed.map(([id, n]) => [id, amount(n, 'hand')]),
                        stow:stow && {map:stow.map, place:stow.place, items:stowed}, attitude:amount(attitude, 'attitude'), quest:points,
                        lore:learned, heard:phrases(heard),
                        set:Object.entries(set).map(([key, src]) => {
                            const [, store, name] = SET_KEY.exec(key) ?? [];
                            if (!stores[store] || !Object.hasOwn(stores[store], name)) {
                                throw new Error(key + ' isn\'t a scratch entry that\'s declared');
                            }
                            return [store, name, expression(typeof src === 'string' ? src : JSON.stringify(src))];
                        }),
                        message:message === null ? null :
                            {title:phrases(message?.title), text:phrases(isObj(message) ? message.text : message)},
                        talk
                    };
                };
            return {expression, phrases, amount, effects};
        },
        
        // The cells of what's named on a map in play: a level bridge's, or a teleporter's, by its
        // id, or a place's (see GameMap.placeOf); none if there's nothing by that name.
        namedOn = (g, map, name) => {
            const m = g.maps.get(map), b = m?.bridges.byId.get(name), t = m?.teleporters.byId.get(name);
            return b?.cells?.length ? b.cells : t && t.x !== null ? [t] : [m?.placeOf(name)].filter(Boolean);
        },
        
        // The fixture at a place (see GameMap.placeOf) of a map in play, if any: one hidden
        // there, if one is (see Secrets.js).
        fixtureAt = (g, map, place) => {
            const m = g.maps.get(map), c = m?.placeOf(place), s = c && g.secretAt(c.x, c.y);
            return s ? s.fixture : c ? m.fixtures.get(g.key(c.x, c.y)) ?? null : null;
        },
        
        // A node's state before it's reached (see Game.questNodes).
        fresh = () => ({active:false, done:false, count:0, at:null});
    
    // The graph, as defined (see define)
    let loreIds = new Set(), // the lore entries' ids (for what names them: see reader)
        lore = new Map(),   // id -> {id, title, text}, parsed
        nodes = new Map(),  // id -> node, parsed
        conditions = new Map(), // what fixtures' states follow, compiled (see condition)
        start = [],         // the ids of the nodes a game starts at
        scratch = {};       // name -> the value it starts as
    
    pkg.quests = {
        NAMES, FUNCTION_NAMES, SCRATCH_TYPES, reader, pcOf,
        
        /*  Defines the graph from its files' data ({file id:data}: see above). Returns what's
            wrong with it, a list (said by Maps.js): a node with something wrong is left out,
            and an exit to one that isn't there. */
        define: files => {
            const problems = [],
                declared = {},
                raw = new Map(),
                begin = [];
            // Scratch first, and the nodes' ids: expressions name both
            for (const [file, data] of Object.entries(isObj(files) ? files : {})) {
                if (!isObj(data)) {
                    problems.push(file + ' should be {scratch, start, nodes}');
                    continue;
                }
                for (const [name, value] of Object.entries(isObj(data.scratch) ? data.scratch : {})) {
                    if (!/^[A-Za-z_]\w*$/.test(name) || !SCRATCH_TYPES.includes(typeof value)) {
                        problems.push(`${file}: scratch ${name} should be a name with a boolean, number or string`);
                    } else if (Object.hasOwn(declared, name)) {
                        problems.push(`${file}: scratch ${name} is declared twice: the first is kept`);
                    } else {
                        declared[name] = value;
                    }
                }
                for (const [id, node] of Object.entries(isObj(data.nodes) ? data.nodes : {})) {
                    if (!ID.test(id) || !isObj(node)) {
                        problems.push(`${file}: node ${id} should be an object, its id lower case letters, digits and _`);
                    } else if (raw.has(id)) {
                        problems.push(`${file}: node ${id} is in ${raw.get(id).file} too: the first is kept`);
                    } else {
                        raw.set(id, {file, node});
                    }
                }
                if (data.start !== undefined) begin.push(...[data.start].flat().map(id => ({file, id})));
            }
            // (And the lore's ids)
            const topics = Object.entries(isObj(files) ? files : {}).flatMap(([file, data]) =>
                Object.entries(isObj(data?.lore) ? data.lore : {}).map(([id, entry]) => ({file, id, entry})));
            loreIds = new Set(topics.filter(({id, entry}) => ID.test(id) && isObj(entry)).map(t => t.id));
            
            const {expression, phrases, effects} = reader(declared, id => raw.has(id));
            
            lore = new Map();
            for (const {file, id, entry} of topics) {
                try {
                    if (!loreIds.has(id)) throw new Error('should be {title, text}, its id lower case letters, digits and _');
                    if (lore.has(id)) throw new Error('is there twice: the first is kept');
                    const title = phrases(entry.title);
                    if (!title.length) throw new Error('needs a title');
                    lore.set(id, {id, title, text:phrases(entry.text)});
                } catch (err) {
                    problems.push(`${file}: lore ${id}: ${err.message}`);
                }
            }
            loreIds = new Set(lore.keys());
            
            const made = new Map();
            for (const [id, {file, node}] of raw) {
                try {
                    const objectives = (node.objectives ?? []).map(o => ({name:phrases(o?.name), done:expression(o?.done)}));
                    made.set(id, {
                        id, file,
                        title:phrases(node.title),
                        text:phrases(node.text),
                        objectives,
                        exits:(node.exits ?? []).map(exit => {
                            if (!isObj(exit)) throw new Error('an exit should be {when, to, log}');
                            if (exit.when === undefined && !objectives.length) {
                                throw new Error('an exit needs a when (its node has no objectives)');
                            }
                            const to = [exit.to ?? []].flat(),
                                lost = to.find(t => !raw.has(t));
                            if (lost !== undefined) throw new Error('an exit goes to ' + lost + ', which isn\'t a node');
                            return {
                                when:exit.when === undefined ? null : expression(exit.when),
                                to, log:phrases(exit.log), ...effects(exit)
                            };
                        }),
                        ...effects(node)
                    });
                } catch (err) {
                    problems.push(`${file}: node ${id}: ${err.message}: left out`);
                }
            }
            // (Exits to those left out go too, and what starts at one; then, with no exits, a
            // node's the end of its thread)
            for (const node of made.values()) {
                node.exits = node.exits.filter(exit => exit.to.every(t => made.has(t)) ||
                    void problems.push(`${node.file}: node ${node.id}: an exit to a node left out is left out too`));
                node.ends = !node.exits.length;
            }
            nodes = made;
            scratch = declared;
            conditions.clear();
            start = begin.filter(({file, id}) => made.has(id) || void problems.push(`${file}: start ${id} isn't a node`))
                .map(b => b.id);
            return problems;
        },
        
        /*  Condition src (see above), of the graph as it's defined: scope => what it comes to
            (see questScope). Throws an Error saying what's wrong with it. Kept, once compiled.
            What a fixture's state follows, say (see Bound.js). */
        condition: src => {
            if (!conditions.has(src)) conditions.set(src, reader(scratch, id => nodes.has(id)).expression(src));
            return conditions.get(src);
        },
        
        get: id => nodes.get(id) ?? null,
        ids: () => [...nodes.keys()],
        lore: id => lore.get(id) ?? null,
        start: () => [...start],
        scratch: () => ({...scratch})
    };
    
    pkg.Quests = new JS.Module('Quests', {
        /*  The quests as a new game has them: every node not reached, the scratch as it's
            declared, an empty log. Its start nodes are reached as it's first settled (see
            settleQuests). */
        resetQuests: function() {
            this.scratch = pkg.quests.scratch();
            this.questNodes = Object.fromEntries(pkg.quests.ids().map(id => [id, fresh()]));
            this.questLog = [];
            this.lore = {}; // what's been learned: a lore entry's id -> the turn it was
            // What's to be shown since the view last looked: [{kind:'message', title, text}
            // or {kind:'talk', person}], in order (see _questEffects; App.js shows them)
            this.prompts = [];
        },
        
        /*  What an expression of the quests' reads, of the game as it is (see Expr.js), and
            of piece p (your character); with more ({name:value}: a conversation's npc and pc,
            and been(node), see Talks.js), those first. */
        questScope: function(more = {}, p = this.getPlayerCore()) {
            return {
                value:name => Object.hasOwn(more, name) ? more[name] : VALUES[name](this),
                call:(name, args) => Object.hasOwn(more, name) ? more[name](...args) : FUNCTIONS[name](this, p, ...args)
            };
        },
        
        /*  Text (a node's title or text, an objective's name, an exit's log: as defined) in
            words: its phrases that are shown, joined by spaces. */
        questText: function(phrases, scope = this.questScope()) {
            return phrases.filter(p => !p.shown || p.shown(scope)).map(p => p.text(scope)).join(' ');
        },
        
        /*  What's been learned (see above, Lore), in the order it was: [{id, title, text, at}],
            in words, as things stand; at is the turn it was. */
        loreKnown: function() {
            const scope = this.questScope();
            return Object.entries(this.lore).map(([id, at]) => ({entry:pkg.quests.lore(id), at})).filter(({entry}) => entry)
                .sort((a, b) => a.at - b.at)
                .map(({entry, at}) => ({id:entry.id, title:this.questText(entry.title, scope), text:this.questText(entry.text, scope), at}));
        },
        
        /** @private The nodes pointed at that have a title (see quests.define), in the order
            they were reached. */
        _activeNodes: function() {
            return pkg.quests.ids().filter(id => this.questNodes[id]?.active)
                .sort((a, b) => this.questNodes[a].at - this.questNodes[b].at)
                .map(id => pkg.quests.get(id)).filter(node => node.title.length);
        },
        
        /*  The titles of the nodes pointed at (those that have one), in the order they were
            reached, in words. */
        questTitles: function() {
            const scope = this.questScope();
            return this._activeNodes().map(node => this.questText(node.title, scope));
        },
        
        /*  The nodes pointed at that have a title, in the order they were reached:
            [{id, title, text, objectives:[{name, done}]}], in words, as things stand. */
        activeQuests: function() {
            const scope = this.questScope();
            return this._activeNodes().map(node => ({
                id:node.id,
                title:this.questText(node.title, scope),
                text:this.questText(node.text, scope),
                objectives:node.objectives.map(o => ({name:this.questText(o.name, scope), done:!!o.done(scope)}))
            }));
        },
        
        /*  What's happened, as a story, oldest first (Maynard, 1-2: "the screen reads like a
            story, not a text exchange"): [{at, node, title, texts}], of each node in the log,
            the turn it was left, with why and what was shown as it was; and the turn it was
            reached, if something was shown then. One that's only been reached is no part of it
            yet: that's what you're doing (see activeQuests). */
        questStory: function() {
            const out = [];
            for (const e of this.questLog) {
                // (When each message was shown; not known in a game saved before 1-2: the first
                // as it was reached, if the node has one, the rest as it was left)
                const first = pkg.quests.get(e.node)?.message ? 1 : 0,
                    when = (m, i) => m.at ?? (e.left === null || i < first ? e.at : e.left);
                for (const at of new Set([e.at, e.left ?? e.at])) {
                    const texts = [at === e.left ? e.why : '', ...e.told.filter((m, i) => when(m, i) === at).map(m => m.text)].filter(Boolean);
                    if (at === e.left || texts.length) out.push({at, node:e.node, title:e.title, texts});
                }
            }
            // (Those of one turn as the log has them)
            return out.sort((a, b) => a.at - b.at);
        },
        
        /*  Moves the pointers on: reaches the start nodes not reached yet (a new game's, or
            ones the data has since a game was saved), then takes the first exit that's open
            of each active node, and of those reached by that, till none is. Called when a
            game starts or is loaded, after everything you do, and as each turn ends. */
        settleQuests: function() {
            if (this.over) return;
            // (A game made before the data was loaded has none of it yet)
            for (const id of pkg.quests.ids()) this.questNodes[id] ??= fresh();
            for (const [name, value] of Object.entries(pkg.quests.scratch())) this.scratch[name] ??= value;
            const scope = this.questScope(),
                open = node => node.exits.find(exit => exit.when ? exit.when(scope) :
                    node.objectives.every(o => o.done(scope)));
            for (const id of pkg.quests.start()) if (!this.questNodes[id].count) this._reachQuest(id, scope);
            let moved = true;
            for (let pass = 0; moved && pass < PASSES; pass++) {
                moved = false;
                for (const id of pkg.quests.ids()) {
                    const node = pkg.quests.get(id), exit = this.questNodes[id].active ? open(node) : null;
                    if (!exit) continue;
                    moved = true;
                    this._leaveQuest(node, exit, scope);
                    for (const to of exit.to) this._reachQuest(to, scope);
                }
            }
            this.settleBound(); // (what fixtures' states follow: see Bound.js)
            if (moved) console.warn('Quests: still moving after', PASSES, 'passes: do some nodes lead round in a circle?');
        },
        
        /** @private A pointer reaches the node id: it's active (or, one with no exits, done
            with), what it does is done, and it's in the log, and said. One already pointed
            at stays as it is: two pointers there are one. */
        _reachQuest: function(id, scope) {
            const node = pkg.quests.get(id), state = this.questNodes[id];
            if (state.active) return;
            state.count++;
            state.at = this.turn;
            state.active = !node.ends;
            state.done = node.ends;
            const shown = this._questMessage(node, scope);
            this._questEffects(node, scope);
            if (!node.title.length) return;
            const title = this.questText(node.title, scope);
            this.questLog.push({node:id, title, at:this.turn, left:node.ends ? this.turn : null, why:'', told:shown ? [{...shown, at:this.turn}] : []});
            if (!node.ends) this.logCombat({kind:'quest', what:title});
        },
        
        /** @private The pointer at node leaves it by exit: it's done, why is in the log (the
            exit's log, as it reads now), and said, and what the exit does is done. */
        _leaveQuest: function(node, exit, scope) {
            const state = this.questNodes[node.id],
                why = this.questText(exit.log, scope),
                entry = this.questLog.findLast(e => e.node === node.id && e.left === null);
            state.active = false;
            state.done = true;
            const shown = this._questMessage(exit, scope);
            if (entry) {
                entry.left = this.turn;
                entry.why = why;
                if (shown) entry.told.push({...shown, at:this.turn});
            }
            if (why) this.logCombat({kind:'quest-left', text:why});
            this._questEffects(exit, scope);
        },
        
        /** @private The message reaching a node or taking an exit shows (see reader's effects),
            in words: {title, text}, or null. */
        _questMessage: function({message}, scope) {
            return message ? {title:this.questText(message.title, scope), text:this.questText(message.text, scope)} : null;
        },
        
        /** @private What reaching a node or taking an exit does (see reader's effects): its
            xp, and what it gives and takes (see _goods), to piece to (your character, unless
            a conversation's: the one talking, to the person called from); its set, into the
            scratch or a person's own (npc: a conversation's); its lore, learned if it wasn't;
            a message, and a conversation to open, for the view (see prompts). Returns what
            _goods does. */
        _questEffects: function(effects, scope, to = this.getPlayerCore(), npc = null, from = null) {
            const {xp, set, message, talk} = effects;
            if (xp > 0 && to) this.gainXp(to, Math.round(xp * XP_UNIT));
            const goods = to ? this._goods(effects, scope, to, from) : {taken:[], given:[]};
            for (const [store, name, value] of set) {
                const v = value(scope);
                if (SCRATCH_TYPES.includes(typeof v) && !Number.isNaN(v)) {
                    (store === 'npc' ? npc : this.scratch)[name] = v;
                } else {
                    console.warn('Quests:', store + '.' + name, 'can\'t be set to', v);
                }
            }
            for (const id of effects.lore) {
                if (Object.hasOwn(this.lore, id)) continue;
                this.lore[id] = this.turn;
                this.logCombat({kind:'lore', what:this.questText(pkg.quests.lore(id).title, scope)});
            }
            if (effects.stow) this._stow(effects.stow);
            const heard = this.questText(effects.heard, scope);
            if (heard) this.logCombat({kind:'heard', text:heard});
            if (message) this.prompts.push({kind:'message', ...this._questMessage(effects, scope)});
            if (talk) this.prompts.push({kind:'talk', person:talk});
            return goods;
        },
        
        /** @private Things are put into what stands at a place of a map (see reader's effects,
            stow): the fixture there, or with none, the ground. */
        _stow: function({map, place, items}) {
            const m = this.maps.get(map), c = m?.placeOf(place);
            if (!c) return;
            this.withMap(m, () => {
                const f = fixtureAt(this, map, place), got = {inventory:{items:[]}};
                this.rollItems(got, items, () => this.combatRoll());
                for (const it of got.inventory.items) {
                    if (f) (f.inventory ??= {items:[]}).items.push(it); else this.addItem(this.groundAt(c.x, c.y, true), it, true);
                }
            });
        },
        
        /** @private What effects (see reader's) take: [[item id, how many]], the gold too, if
            it's below 0, as scope has it. */
        _takes: function({gold, take}, scope) {
            const coins = Math.round(gold(scope)),
                things = take.map(([id, n]) => [id, Math.round(n(scope))]).filter(([, n]) => n > 0);
            return coins < 0 ? [[ITEM_GOLD, -coins], ...things] : things;
        },
        
        /** @private Piece p loses what effects take (see _takes), as many as it has, and gets
            the gold (if it's above 0) and the things they give, what it can't carry at its
            feet: to, and from, the person called from (null: nobody in particular). Logged.
            Returns {taken, given}: each a list of what, in words. */
        _goods: function(effects, scope, p, from) {
            const coins = Math.round(effects.gold(scope)),
                gets = coins > 0 ? [{kind:ITEM_GOLD, count:[coins, coins], contents:[]}, ...effects.give] : effects.give,
                taken = this._takes(effects, scope).map(([kind, n]) => ({kind, count:this.takeFrom(p, kind, n)}))
                    .filter(({count}) => count > 0).map(it => this.itemLabel(it)),
                given = gets.length ? this.giveRolled(p, gets, () => this.combatRoll()) : [];
            for (const [kind, what] of [['taken', taken], ['given', given]]) {
                if (what.length) this.logCombat({kind, a:this.whoOf(p), what:what.join(', '), from});
            }
            return {taken, given};
        },
        
        /*  The quests' state as plain data, for a save. */
        questsToObj: function() {
            return {
                scratch:{...this.scratch},
                nodes:Object.fromEntries(Object.entries(this.questNodes).map(([id, s]) => [id, {...s}])),
                log:this.questLog.map(e => ({...e, told:e.told.map(m => ({...m}))})),
                lore:{...this.lore}
            };
        },
        
        /*  The quests' state from a save's (o: questsToObj's, or nothing, a game saved before
            there were quests: as a new game's). The graph is the data's as it is now: scratch
            entries and nodes that are gone are dropped, new ones as a new game has them. */
        questsFromObj: function(o) {
            this.resetQuests();
            if (!isObj(o)) return;
            for (const [name, v] of Object.entries(isObj(o.scratch) ? o.scratch : {})) {
                if (Object.hasOwn(this.scratch, name) && SCRATCH_TYPES.includes(typeof v)) this.scratch[name] = v;
            }
            for (const [id, s] of Object.entries(isObj(o.nodes) ? o.nodes : {})) {
                if (!Object.hasOwn(this.questNodes, id) || !isObj(s) || !Number.isInteger(s.count) || s.count < 0) continue;
                this.questNodes[id] = {active:!!s.active, done:!!s.done, count:s.count, at:Number.isInteger(s.at) ? s.at : null};
            }
            this.questLog = (Array.isArray(o.log) ? o.log : []).filter(e => isObj(e) && typeof e.node === 'string' &&
                typeof e.title === 'string' && Number.isInteger(e.at) && (e.left === null || Number.isInteger(e.left)))
                .map(e => ({
                    node:e.node, title:e.title, at:e.at, left:e.left, why:typeof e.why === 'string' ? e.why : '',
                    told:(Array.isArray(e.told) ? e.told : []).filter(m => typeof m?.text === 'string')
                        .map(m => ({title:typeof m.title === 'string' ? m.title : '', text:m.text, ...Number.isInteger(m.at) ? {at:m.at} : {}}))
                }));
            for (const [id, at] of Object.entries(isObj(o.lore) ? o.lore : {})) {
                if (pkg.quests.lore(id) && Number.isInteger(at)) this.lore[id] = at;
            }
        }
    });
})(hc);
