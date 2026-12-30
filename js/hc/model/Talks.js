/*  Talks: conversations with people who have something of their own to say (Maynard, 12-29;
    claude/dialog-quests-plan.md in the project). Each such person is a file of their own,
    data/people/<id>.json5, listed in init.json5's "people" (see Maps.js):
        {name, species, background, level, at:{map, place}, scratch:{name:value}, start,
        nodes:{id:node}}
    who they are and where they stand (a place of a map's: see GameMap.placeOf), a scratch
    space of their own, and what they say: a directed graph of nodes, as the quests' is (see
    Quests.js), with one pointer in it. A conversation shows the node pointed at: what's been
    said, and what you can say now. The pointer stays where it is between conversations, so
    what's been told isn't told again unless an exit leads back to it.
    
    A node:
        says    what they say as the pointer gets there: text (see Quests.js).
        exits   [{say, shown, to, close, xp, set} or {when, to, xp, set}]. One with a say is
                something you can say: text, offered while shown (a condition) holds, or
                always. Saying it does what it does (xp, to whoever's talking; set, of
                "scratch.<name>" or the person's own, "npc.<name>"), moves the pointer to its
                node to, if it has one, and with close ends the conversation. One with a when
                and no say is taken by itself, the first that holds, as the pointer gets
                there or a conversation opens: how the world moves them on while you're away.
    
    Conditions and text are the quests', which they share the scratch with: that's how what's
    said moves a quest on, and a quest changes what's said. Here pc is the character talking,
    and there's also
        npc.<name>      an entry of the person's own scratch
        npc.talks       how many conversations they've had with yours
    They're worked out as the pointer gets to a node, not kept current (Maynard: "a dialog is
    an immediate thing").
    
    A game keeps, for each person (Game.talks: {id:{node, scratch, talks, transcript}}), where
    their pointer is, their scratch, and the transcript: every line said, [{by:'npc' or
    'pc', pc, name, text, at}], by them or by one of yours (pc: the piece talking, or talked
    to; name: the speaker's), in the words of the time. A conversation shows all of it,
    whoever of yours was talking.
    
    The person is a piece (see People.js; piece.persona, their id), put at their place once
    its map's in play (settlePersonae). */
(pkg => {
    'use strict';
    
    const {isObj} = pkg,
        ID = /^[a-z0-9_]+$/,
        NAME = /^[A-Za-z_]\w*$/,
        // How many exits are taken by themselves in a row, at most: past it, they lead round
        // in a circle
        HOPS = 20;
    
    let personae = new Map(); // id -> the person, as defined
    
    pkg.personae = {
        /*  Defines the people from their files' data ({id:data}: see above), the quests'
            graph already defined (their conditions read it). Returns what's wrong, a list:
            a person with something wrong about who they are is left out, as is a node with
            something wrong, and an exit to one. */
        define: files => {
            const problems = [], made = new Map(),
                {text} = pkg.check;
            for (const [id, data] of Object.entries(isObj(files) ? files : {})) {
                const {name, species, background, level, at, start} = isObj(data) ? data : {},
                    scratch = {};
                if (!ID.test(id) || ![name, species, background].every(text) || !(Number.isInteger(level) && level >= 1) ||
                    !isObj(at) || ![at.map, at.place].every(text) || !isObj(data.nodes) || !Object.hasOwn(data.nodes, start)) {
                    problems.push(id + ' should be {name, species, background, level, at:{map, place}, start (a node\'s id),' +
                        ' nodes}: left out');
                    continue;
                }
                for (const [key, value] of Object.entries(isObj(data.scratch) ? data.scratch : {})) {
                    if (!NAME.test(key) || key === 'talks' || !pkg.quests.SCRATCH_TYPES.includes(typeof value)) {
                        problems.push(`${id}: scratch ${key} should be a name (not talks) with a boolean, number or string`);
                    } else {
                        scratch[key] = value;
                    }
                }
                const {expression, phrases, effects} = pkg.quests.reader(pkg.quests.scratch(), n => !!pkg.quests.get(n), scratch),
                    nodes = new Map();
                for (const [nid, node] of Object.entries(data.nodes)) {
                    try {
                        if (!ID.test(nid) || !isObj(node)) {
                            throw new Error('should be an object, its id lower case letters, digits and _');
                        }
                        nodes.set(nid, {
                            id:nid,
                            says:phrases(node.says),
                            exits:(node.exits ?? []).map(exit => {
                                if (!isObj(exit) || (exit.say === undefined) === (exit.when === undefined)) {
                                    throw new Error('an exit has a say (something you say) or a when (taken by itself),' +
                                        ' not both');
                                }
                                if (!(exit.to === undefined || Object.hasOwn(data.nodes, exit.to))) {
                                    throw new Error('an exit goes to ' + exit.to + ', which isn\'t a node');
                                }
                                if (exit.when !== undefined && exit.to === undefined) {
                                    throw new Error('an exit with a when needs a to');
                                }
                                const {xp, set} = effects(exit);
                                return {
                                    say:exit.say === undefined ? null : phrases(exit.say),
                                    shown:exit.shown === undefined ? null : expression(exit.shown),
                                    when:exit.when === undefined ? null : expression(exit.when),
                                    to:exit.to ?? null, close:!!exit.close, xp, set
                                };
                            })
                        });
                    } catch (err) {
                        problems.push(`${id}: node ${nid}: ${err.message}: left out`);
                    }
                }
                // (Exits to those left out go too)
                for (const node of nodes.values()) {
                    node.exits = node.exits.filter(exit => exit.to === null || nodes.has(exit.to) ||
                        void problems.push(`${id}: node ${node.id}: an exit to a node left out is left out too`));
                }
                if (!nodes.has(start)) {
                    problems.push(id + ': its start node is left out, so it is too');
                    continue;
                }
                made.set(id, {id, name, species, background, level, at:{map:at.map, place:at.place}, scratch, start, nodes});
            }
            personae = made;
            return problems;
        },
        
        get: id => personae.get(id) ?? null,
        ids: () => [...personae.keys()]
    };
    
    pkg.Talks = new JS.Module('Talks', {
        /*  No conversations yet: a new game's. */
        resetTalks: function() {
            this.talks = {};
        },
        
        /*  Who person q is, of those with something to say (see above), or null. */
        personaOf: function(q) {
            return this.isPerson(q) && typeof q.persona === 'string' ? pkg.personae.get(q.persona) : null;
        },
        
        /*  The piece that's person id (see personae), if they're there. */
        personaPiece: function(id) {
            return this.allPiecesOf('person').find(q => q.persona === id) ?? null;
        },
        
        /*  Puts each person who isn't there yet at their place, once its map's in play and
            the place is found (and nothing's on it): as a game starts, and as each turn ends
            (so one the data has since a game was saved turns up in it, if its map has their
            place). */
        settlePersonae: function() {
            for (const id of pkg.personae.ids()) {
                const who = pkg.personae.get(id), m = this.maps.get(who.at.map), c = m?.placeOf(who.at.place);
                if (!c || this.pieceAt(c.x, c.y) || this.personaPiece(id)) continue;
                this.withMap(m, () => {
                    const {name, species, background, level} = who;
                    this.addPerson(c.x, c.y, {name, species, backgrounds:[background], level}).persona = id;
                });
            }
        },
        
        /** @private Person id's state (see above), made if there's none yet. */
        _talkOf: function(id) {
            const who = pkg.personae.get(id),
                state = this.talks[id] ??= {node:null, scratch:{}, talks:0, transcript:[]};
            // (Entries the data has that it hasn't: as declared)
            for (const [name, value] of Object.entries(who.scratch)) state.scratch[name] ??= value;
            return state;
        },
        
        /** @private What a conversation's conditions and text read: the quests' (see
            Quests.questScope), with the person's own and the piece talking. */
        _talkScope: function(state, p) {
            return this.questScope({npc:{...state.scratch, talks:state.talks}, pc:pkg.quests.pcOf(p)});
        },
        
        /** @private Person who's pointer gets to node id: what they say there is said (to
            your piece p), and its exits that are taken by themselves are, the first that
            holds, on and on. */
        _talkReach: function(who, state, p, id) {
            for (let hops = 0; id !== null && hops < HOPS; hops++) {
                const node = who.nodes.get(id), scope = this._talkScope(state, p),
                    says = this.questText(node.says, scope);
                state.node = id;
                if (says) state.transcript.push({by:'npc', pc:p.id, name:who.name, text:says, at:this.turn});
                id = this._talkAuto(who, state, p);
            }
            if (id !== null) console.warn('Talks:', who.id, 'still moving after', HOPS, 'nodes: do some lead round in a circle?');
        },
        
        /** @private The node the first of the exits of who's node that are taken by
            themselves leads to, if one's open (what it does, done), or null. */
        _talkAuto: function(who, state, p) {
            const scope = this._talkScope(state, p),
                exit = who.nodes.get(state.node).exits.find(e => e.when?.(scope));
            if (!exit) return null;
            this._questEffects({...exit, message:null, talk:null}, scope, p, state.scratch);
            return exit.to;
        },
        
        /*  Your piece p starts a conversation with person q (one with something to say, near
            enough: see People.personAt): their pointer goes to where they start, the first
            time, and moves on if an exit that's taken by itself has come open since. Returns
            the conversation as it stands (see talkView), or null if there's none to have. */
        playerTalk: function(p, q) {
            const who = this.personaOf(q);
            if (!who || this.personAt(p, q.x, q.y) !== q) return null;
            const state = this._talkOf(who.id), from = state.transcript.length;
            state.talks++;
            if (state.node === null || !who.nodes.has(state.node)) {
                this._talkReach(who, state, p, who.start);
            } else {
                const to = this._talkAuto(who, state, p);
                if (to !== null) this._talkReach(who, state, p, to);
            }
            this.settleQuests();
            return this.talkView(p, q, from);
        },
        
        /*  The conversation between your piece p and person q as it stands: {id, name,
            lines, from, options}: every line said (the transcript's: see above), from the
            index of the first of this conversation's (given: playerTalk's, or a talkView's
            before), and what p can say now, [{index, say}] (the exits of the node pointed at
            that are shown, index theirs in it), in words. Null if q has nothing to say. */
        talkView: function(p, q, from = 0) {
            const who = this.personaOf(q), state = who ? this._talkOf(who.id) : null,
                node = who?.nodes.get(state.node);
            if (!node) return null;
            const scope = this._talkScope(state, p);
            return {
                id:who.id, name:who.name, from,
                lines:state.transcript.map(line => ({...line})),
                options:node.exits.map((exit, index) => ({exit, index}))
                    .filter(({exit}) => exit.say && (!exit.shown || exit.shown(scope)))
                    .map(({exit, index}) => ({index, say:this.questText(exit.say, scope)}))
            };
        },
        
        /*  Your piece p says to person q what's at index among the exits of the node their
            pointer's at (one that's shown: see talkView): it's in the transcript, what it
            does is done, and the pointer goes where it leads, if anywhere. The quests are
            settled after, for what it changed. Returns {close: whether the conversation's
            over}, or null if p can't say that. */
        playerSay: function(p, q, index) {
            const who = this.personaOf(q), state = who && this.personAt(p, q.x, q.y) === q ? this._talkOf(who.id) : null,
                exit = who?.nodes.get(state?.node)?.exits[index],
                scope = exit ? this._talkScope(state, p) : null;
            if (!exit?.say || (exit.shown && !exit.shown(scope))) return null;
            state.transcript.push({by:'pc', pc:p.id, name:p.name ?? '', text:this.questText(exit.say, scope), at:this.turn});
            this._questEffects({...exit, message:null, talk:null}, scope, p, state.scratch);
            if (exit.to !== null) this._talkReach(who, state, p, exit.to);
            this.settleQuests();
            return {close:exit.close};
        },
        
        /*  Everybody your piece p has talked with, in the order they first did, each with
            what was said between them: [{id, name, lines}], lines the transcript's (see
            above) of the conversations p had, not the rest of yours'. */
        talkedWith: function(p) {
            return Object.entries(this.talks)
                .map(([id, state]) => ({id, lines:state.transcript.filter(line => line.pc === p.id).map(line => ({...line}))}))
                .filter(({lines}) => lines.length)
                .sort((a, b) => a.lines[0].at - b.lines[0].at)
                .map(({id, lines}) => ({id, name:pkg.personae.get(id)?.name ?? lines.find(line => line.by === 'npc')?.name ?? id, lines}));
        },
        
        /*  The conversations as plain data, for a save. */
        talksToObj: function() {
            return Object.fromEntries(Object.entries(this.talks).map(([id, s]) => [id, {
                node:s.node, scratch:{...s.scratch}, talks:s.talks, transcript:s.transcript.map(line => ({...line}))
            }]));
        },
        
        /*  The conversations from a save's (o: talksToObj's, or nothing). Those with people
            the data hasn't any more are kept: they may be back. */
        talksFromObj: function(o) {
            const {SCRATCH_TYPES} = pkg.quests;
            this.talks = {};
            for (const [id, s] of Object.entries(isObj(o) ? o : {})) {
                if (!isObj(s)) continue;
                this.talks[id] = {
                    node:typeof s.node === 'string' ? s.node : null,
                    scratch:Object.fromEntries(Object.entries(isObj(s.scratch) ? s.scratch : {})
                        .filter(([, v]) => SCRATCH_TYPES.includes(typeof v))),
                    talks:Number.isInteger(s.talks) && s.talks >= 0 ? s.talks : 0,
                    transcript:(Array.isArray(s.transcript) ? s.transcript : []).filter(line => isObj(line) &&
                        ['npc', 'pc'].includes(line.by) && typeof line.text === 'string' && Number.isInteger(line.at))
                        .map(({by, pc, name, text, at}) => ({by, pc, name:typeof name === 'string' ? name : '', text, at}))
                };
            }
        }
    });
})(hc);
