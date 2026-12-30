/*  Talks: conversations with people who have something of their own to say (Maynard, 12-29;
    claude/dialog-quests-plan.md in the project). Each such person is a file of their own,
    data/people/<id>.json5, listed in init.json5's "people" (see Maps.js):
        {name, species, background, level, at:{map, place or fixture, within}, hire:{level},
        wanders:{fixture, within}, like, scratch:{name:value}, start, nodes:{id:node}}
    who they are; where they stand: at a place of a map's (see GameMap.placeOf), or by the
    first fixture of a kind it has (or of the first of several kinds), and with within, anywhere that many hexes from there, in
    the same room; for one to hire (see Recruits.js), how their level stands to yours (their
    own level is then only what they'd be at level 1); for one who wanders (see Wander.js),
    how far from the first fixture of a kind (or of the first of several) their map has; a
    scratch space of their own; and
    what they say: a directed graph of nodes, as the quests' is (see
    Quests.js), with one pointer in it. A conversation shows the node pointed at: what's been
    said, and what you can say now. The pointer stays where it is between conversations, so
    what's been told isn't told again unless an exit leads back to it.
    
    like names a template: a file with "template":true, which is nobody, only scratch and
    nodes for others to start from (those for hire share what's said to take one on), and
    maybe wanders. A person like one has its scratch entries and nodes, with their own over
    them: a node of the same id has the template's says and exits unless it gives its own;
    and wanders as it does, unless they've their own (null: they don't).
    
    A node:
        says    what they say as the pointer gets there: text (see Quests.js).
        exits   [{say, shown, to, close, xp, set} or {when, to, xp, set}]. One with a say is
                something you can say: text, offered while shown (a condition) holds, or
                always. Saying it does what it does (xp, to whoever's talking; set, of
                "scratch.<name>" or the person's own, "npc.<name>"), moves the pointer to its
                node to, if it has one, and with close ends the conversation. With a do
                ("hire", "persuade" or "part": see Recruits.js) it's tried, and the pointer goes to its
                node pass or fail by how that went. With open it opens something of
                theirs: "shop", their shop's stock, the Inventory there; "work", what
                they do for gold, as a fixture's keeper (see Keepers.js). One with a when
                and no say is taken by itself, the first that holds, as the pointer gets
                there or a conversation opens: how the world moves them on while you're away.
    
    Conditions and text are the quests', which they share the scratch with: that's how what's
    said moves a quest on, and a quest changes what's said. Here pc is the character talking,
    and there's also
        npc.<name>      an entry of the person's own scratch
        npc.talks       how many conversations they've had with yours
        npc.name, npc.level
        npc.attitude, .price, .chance, .wait, .spurned   one for hire: what they think of the
                        one talking (see Recruits.attitudeOf), the gold they'd come for, how
                        likely they are to be talked into it (%), how many turns till they
                        can be asked again, and whether they'll have nothing to do with you
        npc.home, npc.yours   whether they're on the map they're from, and one of your
                        followers (your character can talk to those: see talkerOf)
        npc.shop        whether the one talking is next to the shop they keep (see shopOf)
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
        // What npc has besides a person's scratch entries (see above), and what's kept with
        // them of one for hire (see Recruits.js): not names for those
        RESERVED = [
            'talks', 'name', 'level', 'attitude', 'price', 'chance', 'wait', 'spurned', 'home', 'yours', 'shop', 'askedAt', 'joined', 'node',
            'transcript'
        ],
        DOES = ['hire', 'persuade', 'part'],
        OPENS = ['shop', 'work'],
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
                {text} = pkg.check,
                all = Object.entries(isObj(files) ? files : {}),
                templates = Object.fromEntries(all.filter(([, data]) => data?.template === true));
            for (const [id, own] of all) {
                if (own?.template === true) continue;
                // (As the template it's like, with its own over it: see above)
                const tpl = isObj(own) && own.like !== undefined ? templates[own.like] : null,
                    data = !tpl ? own : {
                        start:tpl.start, wanders:tpl.wanders, ...own,
                        scratch:{...tpl.scratch, ...own.scratch},
                        nodes:Object.fromEntries(Object.entries({...tpl.nodes, ...own.nodes})
                            .map(([nid, node]) => [nid, isObj(node) && isObj(tpl.nodes?.[nid]) ? {...tpl.nodes[nid], ...node} : node]))
                    },
                    {name, species, background, level, at, start, hire = null, wanders = null} = isObj(data) ? data : {},
                    roams = wanders?.fixture === undefined ? [] : [wanders.fixture].flat(),
                    // (The kinds of fixture they stand by: the first the map has)
                    fixtures = at?.fixture === undefined ? [] : [at.fixture].flat(),
                    scratch = {};
                if (isObj(own) && own.like !== undefined && !tpl) {
                    problems.push(`${id}: it's like ${own.like}, which isn't a template: left out`);
                    continue;
                }
                if (!ID.test(id) || ![name, species, background].every(text) || !(Number.isInteger(level) && level >= 1) ||
                    !isObj(at) || !text(at.map) || text(at.place) === (fixtures.length > 0) || !fixtures.every(text) ||
                    !(at.within === undefined || (Number.isInteger(at.within) && at.within >= 1)) ||
                    !(hire === null || (isObj(hire) && Number.isInteger(hire.level) && Math.abs(hire.level) <= 3)) ||
                    !(wanders === null || (isObj(wanders) && roams.length > 0 && roams.every(text) &&
                        Number.isInteger(wanders.within) && wanders.within >= 1)) ||
                    !isObj(data.nodes) || !Object.hasOwn(data.nodes, start)) {
                    problems.push(id + ' should be {name, species, background, level, at:{map, place or fixture, within},' +
                        ' hire:{level: -3 to 3}, wanders:{fixture, within}, start (a node\'s id), nodes}: left out');
                    continue;
                }
                for (const [key, value] of Object.entries(isObj(data.scratch) ? data.scratch : {})) {
                    if (!NAME.test(key) || RESERVED.includes(key) || !pkg.quests.SCRATCH_TYPES.includes(typeof value)) {
                        problems.push(`${id}: scratch ${key} should be a name (not talks, or another of npc's own) with a` +
                            ' boolean, number or string');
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
                                if (exit.do !== undefined && !(DOES.includes(exit.do) && hire && exit.say !== undefined &&
                                    [exit.pass, exit.fail].every(n => Object.hasOwn(data.nodes, n)))) {
                                    throw new Error('an exit with a do (hire or persuade: of one for hire) has a say, and' +
                                        ' nodes pass and fail');
                                }
                                if (!(exit.open === undefined || (OPENS.includes(exit.open) && exit.say !== undefined))) {
                                    throw new Error('an exit\'s open is "shop" or "work", of something you say');
                                }
                                const {xp, set} = effects(exit);
                                return {
                                    open:exit.open ?? null,
                                    do:exit.do ?? null, pass:exit.pass ?? null, fail:exit.fail ?? null,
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
                    node.exits = node.exits.filter(exit => [exit.to, exit.pass, exit.fail].every(n => n === null || nodes.has(n)) ||
                        void problems.push(`${id}: node ${node.id}: an exit to a node left out is left out too`));
                }
                if (!nodes.has(start)) {
                    problems.push(id + ': its start node is left out, so it is too');
                    continue;
                }
                made.set(id, {
                    id, name, species, background, level, scratch, start, nodes,
                    at:{map:at.map, place:at.place ?? null, fixtures, within:at.within ?? 0},
                    hire:hire && {level:hire.level},
                    wanders:wanders && {fixtures:roams, within:wanders.within}
                });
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
        
        /*  The piece that's person id (see personae), if they're there: one of yours, once
            they've joined you. */
        personaPiece: function(id) {
            return [...this.pieces.values()].find(q => q.persona === id) ?? null;
        },
        
        /*  Puts each person who isn't there yet where they stand (see above), once its map's
            in play and the place is found, or the fixture's there (and there's room): as a
            game starts or loads, and as each turn ends (so one the data has since a game was
            saved turns up in it). Not one who's joined you (see Recruits.js). Then those for
            hire come up to the level they'd be at (see scaleHirelings). */
        settlePersonae: function() {
            // (Those for hire of a game saved before 12-29, nobody in particular: gone)
            for (const q of this.allPiecesOf('person')) if (q.folk) this.withMap(this.mapOf(q), () => this.removePiece(q));
            for (const id of pkg.personae.ids()) {
                const who = pkg.personae.get(id), m = this.maps.get(who.at.map);
                if (!m || this.talks[id]?.joined || this.personaPiece(id)) continue;
                this.withMap(m, () => {
                    // (One who keeps a fixture stands as its keeper does: see Keepers.js. In
                    // a game saved before they'd anything to say, the keeper there is them)
                    const {name, species, background, level} = who, kept = this.keptBy(who),
                        old = kept && this.allPiecesOf('person').find(q => !q.persona && q.keeps?.x === kept.x && q.keeps.y === kept.y),
                        spot = old ? null : kept ? this.keeperSpot(kept) : this._personaSpot(who),
                        q = old ?? (spot && this.addPerson(...spot, {name, species, backgrounds:[background], level}));
                    if (q) q.persona = id;
                    if (q && kept) q.keeps = {x:kept.x, y:kept.y};
                });
            }
            this.scaleHirelings();
        },
        
        /** @private What person who (as defined) stands at or by (see above: their at), the
            place or fixture, {x, y}, if its map's in play and has it; else null. */
        _personaAt: function(who) {
            const {at} = who, m = this.maps.get(at.map),
                all = m && at.place === null ? [...m.own(m.fixtures)] : [];
            return !m ? null : (at.place !== null ? m.placeOf(at.place) :
                at.fixtures.map(kind => all.find(f => f.subtype === kind)).find(Boolean)) ?? null;
        },
        
        /** @private Where person who (as defined) stands (see _personaAt), [x, y], if
            there's room; else null. */
        _personaSpot: function(who) {
            const {at, id} = who, c = this._personaAt(who);
            return !c ? null : this.withMap(this.maps.get(at.map), () =>
                at.within ? this._spotFor(c, {id, until:0}, this._spots(c, at.within)) :
                    this.pieceAt(c.x, c.y) ? null : [c.x, c.y]);
        },
        
        /*  The shop person who (as defined) stands by (a fixture of one of their kinds that's
            a shop: see Trade.js) that piece p of yours can trade at, where it is, as
            Trade.shopsInReach has it; or null. */
        shopOf: function(p, who) {
            return this.shopsInReach(p).find(top => who.at.fixtures.includes(top.holder.subtype)) ?? null;
        },
        
        /*  Who piece q is to piece p of yours, to talk to: a person with something to say,
            near enough (see People.personAt); or one of your own who was one, a follower
            (Maynard, 12-29: "your core piece can start a dialog with any of your
            hirelings"), near enough to your character, who alone talks to them. As defined,
            or null. */
        talkerOf: function(p, q) {
            if (this.over || !q || typeof q.persona !== 'string') return null;
            const near = this.isPerson(q) ? this.personAt(p, q.x, q.y) === q :
                q.owner === 'player' && p?.id === this.playerCoreId && q !== p && this.nearToTalk(p, q);
            return near ? pkg.personae.get(q.persona) : null;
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
            Quests.questScope), with the person's own (who they are; one for hire, what it'd
            take: see above) and the piece talking, p. */
        _talkScope: function(who, state, p) {
            const q = this.personaPiece(who.id), hire = q && this.forHireOf(q),
                attitude = hire ? this.attitudeOf(p, hire.n).attitude : 0;
            return this.questScope({
                npc:{
                    ...state.scratch, talks:state.talks, name:who.name, level:q?.level ?? who.level, attitude,
                    price:hire ? this.hirePrice(p, hire.n) : 0, chance:hire ? this.persuadeChance(p, hire.n) : 0,
                    wait:hire ? this.askAgainIn(hire.n) : 0, spurned:!!hire && this.isSpurned(attitude),
                    // (On the map they're from; and one of yours: a follower)
                    home:!!q && this.mapOf(q).id === who.at.map, yours:q?.owner === 'player',
                    // (Whether the one talking can trade at the shop they stand by, now)
                    shop:!!this.shopOf(p, who)
                },
                pc:pkg.quests.pcOf(this, p)
            });
        },
        
        /** @private Person who's pointer gets to node id: what they say there is said (to
            your piece p), and its exits that are taken by themselves are, the first that
            holds, on and on. */
        _talkReach: function(who, state, p, id) {
            for (let hops = 0; id !== null && hops < HOPS; hops++) {
                const node = who.nodes.get(id), scope = this._talkScope(who, state, p),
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
            const scope = this._talkScope(who, state, p),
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
            const who = this.talkerOf(p, q);
            if (!who) return null;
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
            const who = typeof q?.persona === 'string' ? pkg.personae.get(q.persona) : null, state = who ? this._talkOf(who.id) : null,
                node = who?.nodes.get(state.node);
            if (!node) return null;
            const scope = this._talkScope(who, state, p);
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
            over, open: what it opens, for the view ('shop': their shop's stock, see shopOf;
            'work': what they do as a keeper, see Keepers.js) or null}, or null if p can't say that. */
        playerSay: function(p, q, index) {
            const who = this.talkerOf(p, q), state = who ? this._talkOf(who.id) : null,
                exit = who?.nodes.get(state?.node)?.exits[index],
                scope = exit ? this._talkScope(who, state, p) : null;
            if (!exit?.say || (exit.shown && !exit.shown(scope))) return null;
            state.transcript.push({by:'pc', pc:p.id, name:p.name ?? '', text:this.questText(exit.say, scope), at:this.turn});
            this._questEffects({...exit, message:null, talk:null}, scope, p, state.scratch);
            // (One for hire, taken on, or asked to come for nothing; or one of yours, parted
            // with: see Recruits.js)
            const did = exit.do === 'hire' ? this.playerHire(p, q) :
                    exit.do === 'persuade' ? !!this.playerPersuade(p, q)?.success :
                    exit.do === 'part' ? this.partWith(q) : null,
                to = did === null ? exit.to : did ? exit.pass : exit.fail;
            if (to !== null) this._talkReach(who, state, p, to);
            this.settleQuests();
            // (They've joined you, or left: that's that, for now)
            return {close:exit.close || did === true, open:exit.open};
        },
        
        /*  Everybody your piece p has talked with, in the order they first did, each with
            what was said between them: [{id, name, lines}], lines the transcript's (see
            above) of the conversations p had, not the rest of yours'. */
        talkedWith: function(p) {
            return Object.entries(this.talks)
                .map(([id, state]) => ({id, lines:state.transcript.filter(line => line.pc === p.id).map(line => ({...line}))}))
                .filter(({lines}) => lines.length)
                .sort((a, b) => a.lines[0].at - b.lines[0].at)
                .map(({id, lines}) => ({
                    id, lines, name:pkg.personae.get(id)?.name ?? lines.find(line => line.by === 'npc')?.name ?? id
                }));
        },
        
        /*  The conversations as plain data, for a save. */
        talksToObj: function() {
            return Object.fromEntries(Object.entries(this.talks).map(([id, s]) => [id, {
                node:s.node, scratch:{...s.scratch}, talks:s.talks, transcript:s.transcript.map(line => ({...line})),
                // (One for hire: see Recruits.forHireOf)
                attitude:s.attitude ?? 0, askedAt:s.askedAt ?? null, joined:!!s.joined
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
                    attitude:Number.isFinite(s.attitude) ? s.attitude : 0, askedAt:Number.isInteger(s.askedAt) ? s.askedAt : null,
                    joined:!!s.joined,
                    transcript:(Array.isArray(s.transcript) ? s.transcript : []).filter(line => isObj(line) &&
                        ['npc', 'pc'].includes(line.by) && typeof line.text === 'string' && Number.isInteger(line.at))
                        .map(({by, pc, name, text, at}) => ({by, pc, name:typeof name === 'string' ? name : '', text, at}))
                };
            }
        }
    });
})(hc);
