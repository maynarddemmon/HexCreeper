/*  Quests (Maynard, 12-29; claude/dialog-quests-plan.md in the project): one directed graph
    of nodes for the whole game, and one or more pointers into it. The nodes pointed at are
    what's active: they say what you're doing. A pointer moves along one of its node's exits
    once that exit's condition holds. There are no separate quests, and nothing's won or lost:
    whatever of that there is falls out of the nodes.
    
    The graph is the data's: init.json5's "quests" lists its files, data/quests/<id>.json5
    (see Maps.js), each
        {scratch:{name:value}, start:[node id], nodes:{id:node}}
    all their nodes one graph, their ids one set (lower case letters, digits and _).
    
    A node:
        title       what it's called: text (see below). One with no title is never shown or
                    logged: somewhere to wait, or to split and join at.
        text        what it's about: text.
        objectives  [{name, done}]: things to do there, each shown as done or not: name is
                    text, done a condition. They're only shown: its exits say when it's left
                    (but see when, below).
        exits       [{when, to, log, xp, set}]: the ways on, tried in order, the first whose
                    when (a condition) holds taken as soon as it does. Without a when, a node
                    with objectives is left once they're all done. to is a node's id, or a
                    list of them (the pointer splits; none, [], and it's gone), log text for
                    the quest log, why it was left, and xp, set, message and talk as the node's. A node with
                    no exits is the end of a thread (Maynard, 12-29: it needn't say so): a
                    pointer reaching it is done with at once. (One to stay at for good has an
                    exit that never opens, {"when":"false"}.)
        xp, set     what reaching it does: xp to your character, and scratch values set,
                    {"scratch.<name>":expression}, in order.
        message     what reaching it shows, in a dialog: text, or {title, text} (Maynard,
                    12-29: "start the game with a narrative message").
        talk        a person's id (see Talks.js): reaching it opens a conversation with them,
                    your character's, after any message.
    
    Scratch (Maynard: "a shared scratch space that can hold booleans, numbers, strings") is
    somewhere for the data to keep state of its own: each entry declared, with the value it
    starts as, in any file's "scratch"; one set of names (start each with what it's about).
    Conversations are to share it.
    
    Text is a string, or a list of phrases joined by spaces, each a string or {text, shown}
    (or hidden: one or the other), there only while its condition holds. A string may have
    expressions in braces: "{min(offered('caverns_1', 'temple/altar', 'blood'), 50)}/50 mL".
    
    Conditions and expressions are Expr.js's, over (see VALUES and FUNCTIONS):
        scratch.<name>                      a scratch entry
        quests.<id>.active, .done, .count   a node: pointed at now; reached and since left;
                                            how many times it's been reached
        party.size, party.level, party.room how many are yours, the highest level of them, and
                                            how many more followers you can have
        pc.name, .level, .species, .background, .gold, .str...   your character
        turn, day, gold, kills, piecesLost, followersJoined, goldFound
        on(map)                             whether your character's on that map
        seen(map, name)                     whether you've seen what's named on a map: a level
                                            bridge or a teleporter by its id, or a place
        offered(map, place, liquid)         mL of it poured on the fixture at a place
        sanctified(map, place)              whether the altar there is
        carried(kind)                       how many of an item kind your pieces carry
        min, max, abs
    
    They're worked out, for the active nodes only, after everything you do and as each turn
    ends (Game.settleQuests): Maynard, "quests will change at random times in response to
    changes in the game world", so a node's state is kept current while it's sat at. (TimeCorps
    watches what an expression reads; this game's state is plain data, so it's asked.)
    
    A game keeps only state: each node's (questNodes: {id:{active, done, count, at}}), the
    scratch values (scratch), and the log (questLog: [{node, title, at, left, why}], each node
    reached that has a title, with when and, once left, why, as it was said). The graph stays
    the data's, so a node put right reaches a saved game; a node a save has that's gone is
    dropped, and a start node it hasn't reached is started. */
(pkg => {
    'use strict';
    
    const {isObj, XP_UNIT} = pkg,
        
        ID = /^[a-z0-9_]+$/,
        SET_KEY = /^(scratch|npc)\.([A-Za-z_]\w*)$/,
        SCRATCH_TYPES = ['boolean', 'number', 'string'], // what a scratch entry can be
        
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
                    room:Math.max(0, g.followersMost() - g.followers().length)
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
        FUNCTIONS = {
            on:(g, map) => g.getPlayerCore()?.mapId === map,
            seen:(g, map, name) => {
                const m = g.maps.get(map),
                    b = m?.bridges.byId.get(name),
                    t = m?.teleporters.byId.get(name),
                    cells = b?.cells?.length ? b.cells : t && t.x !== null ? [t] : [m?.placeOf(name)].filter(Boolean);
                // (Without fog, what's there is seen)
                return cells.some(c => !pkg.cfg.VISION.fog || m.seenCells.has(g.key(c.x, c.y)));
            },
            offered:(g, map, place, liquid) => fixtureAt(g, map, place)?.offered?.[liquid] ?? 0,
            sanctified:(g, map, place) => !!fixtureAt(g, map, place)?.state?.sanctified,
            carried:(g, kind) => g.allPiecesOf('player').reduce((n, p) => n + g.countOf(p, kind), 0),
            min:(g, ...a) => Math.min(...a),
            max:(g, ...a) => Math.max(...a),
            abs:(g, a) => Math.abs(a)
        },
        // A character, as an expression reads it (pc: yours, or in a conversation the one
        // talking): its name, level, species and first background (their ids), the gold it
        // carries, and its stats
        pcOf = (g, p) => ({
            name:p?.name ?? '', level:p?.level ?? 0, species:p?.species ?? '', background:p?.backgrounds?.[0]?.id ?? '',
            gold:p ? g.countOf(p, pkg.ITEM_GOLD) : 0,
            ...Object.fromEntries(pkg.STATS.map(s => [s, p?.stats?.[s] ?? 0]))
        }),
        NAMES = Object.keys(VALUES),
        FUNCTION_NAMES = Object.keys(FUNCTIONS),
        // What a path may go on with after each of the names that are objects: any of a
        // node's, by its id (see pathProblem)
        FIELDS = {
            party:['size', 'level', 'room'], pc:['name', 'level', 'species', 'background', 'gold', ...pkg.STATS],
            quests:['active', 'done', 'count'],
            npc:['talks', 'name', 'level', 'attitude', 'price', 'chance', 'wait', 'spurned', 'home', 'yours', 'shop']
        },
        
        /*  What compiles the data's conditions (expression), text (phrases) and what a node
            or an exit does (effects), with what they read checked: scratch entries (declared:
            {name:value}), nodes (hasNode(id)) and, in a conversation (see Talks.js), the
            person's own scratch (npc: {name:value}; none, in the quests' graph). Each throws
            an Error saying what's wrong. */
        reader = (declared, hasNode, npc = null) => {
            const names = npc ? [...NAMES, 'npc'] : NAMES,
                stores = {scratch:declared, ...npc ? {npc} : {}},
                known = path => {
                    const [root, a, b, ...more] = path;
                    if (root === 'scratch') return a !== undefined && b === undefined && Object.hasOwn(declared, a);
                    if (root === 'npc') {
                        return a !== undefined && b === undefined && (Object.hasOwn(npc, a) || FIELDS.npc.includes(a));
                    }
                    if (root === 'quests') return hasNode(a) && FIELDS.quests.includes(b) && !more.length;
                    return FIELDS[root] ? FIELDS[root].includes(a) && b === undefined : a === undefined;
                },
                checked = fn => {
                    const bad = fn.paths.find(path => !known(path));
                    if (bad) throw new Error('nothing is called ' + bad.join('.'));
                    return fn;
                },
                expression = src => checked(pkg.expr.compile(src, names, FUNCTION_NAMES)),
                // Text (see above) as [{text(scope), shown(scope) or null}]
                phrases = text => [text ?? []].flat().map(phrase => {
                    const {text:words, shown, hidden} = isObj(phrase) ? phrase : {text:phrase};
                    if (shown !== undefined && hidden !== undefined) throw new Error('a phrase has shown or hidden, not both');
                    const when = shown ?? (hidden === undefined ? undefined : '!(' + hidden + ')');
                    return {
                        text:checked(pkg.expr.template(words, names, FUNCTION_NAMES)),
                        shown:when === undefined ? null : expression(typeof when === 'boolean' ? String(when) : when)
                    };
                }),
                // What reaching a node or taking an exit does: {xp, set:[[store, name,
                // value(scope)]], message:{title, text} or null, talk: a person's id or null}
                effects = ({xp = 0, set = {}, message = null, talk = null}) => {
                    if (!(Number.isFinite(xp) && xp >= 0)) throw new Error('xp should be a number, 0 or more');
                    if (!isObj(set)) throw new Error('set should be {"scratch.<name>":expression}');
                    if (!(talk === null || typeof talk === 'string')) throw new Error('talk should be a person\'s id');
                    return {
                        xp,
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
            return {expression, phrases, effects};
        },
        
        // The fixture at a place (see GameMap.placeOf) of a map in play, if any.
        fixtureAt = (g, map, place) => {
            const m = g.maps.get(map), c = m?.placeOf(place);
            return c ? m.fixtures.get(g.key(c.x, c.y)) ?? null : null;
        },
        
        // A node's state before it's reached (see Game.questNodes).
        fresh = () => ({active:false, done:false, count:0, at:null});
    
    // The graph, as defined (see define)
    let nodes = new Map(),  // id -> node, parsed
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
            
            const {expression, phrases, effects} = reader(declared, id => raw.has(id));
            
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
            start = begin.filter(({file, id}) => made.has(id) || void problems.push(`${file}: start ${id} isn't a node`))
                .map(b => b.id);
            return problems;
        },
        
        get: id => nodes.get(id) ?? null,
        ids: () => [...nodes.keys()],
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
            // What's to be shown since the view last looked: [{kind:'message', title, text}
            // or {kind:'talk', person}], in order (see _questEffects; App.js shows them)
            this.prompts = [];
        },
        
        /*  What an expression of the quests' reads, of the game as it is (see Expr.js); with
            more ({name:value}: a conversation's npc and pc, see Talks.js), those first. */
        questScope: function(more = {}) {
            return {
                value:name => Object.hasOwn(more, name) ? more[name] : VALUES[name](this),
                call:(name, args) => FUNCTIONS[name](this, ...args)
            };
        },
        
        /*  Text (a node's title or text, an objective's name, an exit's log: as defined) in
            words: its phrases that are shown, joined by spaces. */
        questText: function(phrases, scope = this.questScope()) {
            return phrases.filter(p => !p.shown || p.shown(scope)).map(p => p.text(scope)).join(' ');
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
            this._questEffects(node, scope);
            if (!node.title.length) return;
            const title = this.questText(node.title, scope);
            this.questLog.push({node:id, title, at:this.turn, left:node.ends ? this.turn : null, why:''});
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
            if (entry) {
                entry.left = this.turn;
                entry.why = why;
            }
            if (why) this.logCombat({kind:'quest-left', text:why});
            this._questEffects(exit, scope);
        },
        
        /** @private What reaching a node or taking an exit does (see reader's effects): its
            xp, to piece to (your character, unless a conversation's: the one talking); its
            set, into the scratch or a person's own (npc: a conversation's); a message, and
            a conversation to open, for the view (see prompts). */
        _questEffects: function({xp, set, message, talk}, scope, to = this.getPlayerCore(), npc = null) {
            if (xp > 0 && to) this.gainXp(to, Math.round(xp * XP_UNIT));
            for (const [store, name, value] of set) {
                const v = value(scope);
                if (SCRATCH_TYPES.includes(typeof v) && !Number.isNaN(v)) {
                    (store === 'npc' ? npc : this.scratch)[name] = v;
                } else {
                    console.warn('Quests:', store + '.' + name, 'can\'t be set to', v);
                }
            }
            if (message) {
                this.prompts.push({kind:'message', title:this.questText(message.title, scope), text:this.questText(message.text, scope)});
            }
            if (talk) this.prompts.push({kind:'talk', person:talk});
        },
        
        /*  The quests' state as plain data, for a save. */
        questsToObj: function() {
            return {
                scratch:{...this.scratch},
                nodes:Object.fromEntries(Object.entries(this.questNodes).map(([id, s]) => [id, {...s}])),
                log:this.questLog.map(e => ({...e}))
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
                .map(e => ({node:e.node, title:e.title, at:e.at, left:e.left, why:typeof e.why === 'string' ? e.why : ''}));
        }
    });
})(hc);
