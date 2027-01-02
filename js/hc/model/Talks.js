/*  Talks: conversations with people who have something of their own to say (Maynard, 12-29;
    claude/dialog-quests-plan.md in the project). Each such person is a file of their own,
    data/people/<id>.json5, listed in init.json5's "people" (see Maps.js):
        {name, species, background, level, at:{map, place or fixture, within}, hire:{level},
        wanders:{fixture, within}, like, scratch:{name:value}, start, nodes:{id:node}}
    who they are; where they stand: at a place of a map's (see GameMap.placeOf), or by the
    first fixture of a kind it has (or of the first of several kinds), and with within,
    anywhere that many hexes from there, in the same room; for one to hire (see Recruits.js),
    how their level stands to yours (their own level is then only what they'd be at level 1);
    for one who wanders (see Wander.js), how far from the first fixture of a kind (or of the
    first of several) their map has; a scratch space of their own; and what they say: a
    directed graph of nodes, as the quests' is (see Quests.js), with one pointer in it. A
    conversation shows the node pointed at: what's been said, and what you can say now. The
    pointer stays where it is between conversations, so what's been told isn't told again
    unless an exit leads back to it. Unless the file has "restarts":true (Maynard, 12-31): then
    each conversation begins at the start node.
    
    like names a template: a file with "template":true, which is nobody, only scratch and
    nodes for others to start from (those for hire share what's said to take one on), and
    maybe wanders and restarts. A person like one has its scratch entries and nodes, with their own over
    them: a node of the same id has the template's says and exits unless it gives its own;
    and wanders as it does, unless they've their own (null: they don't).
    
    A node:
        says    what they say as the pointer gets there: text (see Quests.js).
        exits   the ways on, each something you say, or taken by itself.
    
    Something you say has a say (text), and any of:
        shown       a condition: it's only offered while this holds.
        available   a condition: while this doesn't hold, it's offered, but can't be said, for
                    why (text).
        xp, gold, give, take, set   what saying it does, to whoever's talking (see Quests.js;
                    set, of "scratch.<name>" or the person's own, "npc.<name>"). What it
                    takes, gold too, they must have, or it can't be said.
        attitude    how much better the person thinks of you from then on (below 0, worse): a
                    number, or an expression.
        quest       a node of the quests' to point at (or a list), if it isn't already.
        to          the node it leads to: without one, the pointer stays where it is.
        close       true, if it ends the conversation.
        open        what it opens: "shop", their shop's stock, the Inventory there; "work",
                    what they do for gold, as a fixture's keeper (see Keepers.js).
        check       {skill, difficulty}: it's a check of the talker's skill (an id), against a
                    difficulty (a number, or an expression): how likely it is shows as it's
                    offered (see SkillUses.checkChance).
        do          of one for hire (see Recruits.js), what's tried: "hire", "persuade" or
                    "part".
        pass, fail  where one with a check or a do leads, by how it went, in place of to: a
                    node, or {to:node}, with what that does besides (xp, gold, give, take,
                    set, attitude, quest: as above, but it takes no more than they have).
    One taken by itself has a when (a condition) and a to, and what taking it does (xp, gold
    and the rest, as pass's): the first that holds is taken as the pointer gets there, or a
    conversation opens: how the world moves them on while you're away.
    
    Conditions and text are the quests', which they share the scratch with: that's how what's
    said moves a quest on, and a quest changes what's said. Here pc is the character talking
    (pc.core: your own, not a follower), as are has(kind), skill(id) and trait(id)'s, and
    there's also
        npc.<name>      an entry of the person's own scratch
        npc.talks       how many conversations they've had with yours
        npc.name, npc.level
        npc.attitude    what they think of the one talking (see Recruits.attitudeOf)
        npc.price, .chance, .wait, .spurned   one for hire: the gold they'd come for, how
                        likely they are to be talked into it (%), how many turns till they
                        can be asked again, and whether they'll have nothing to do with you
        npc.home, npc.yours   whether they're on the map they're from, and one of your
                        followers (your character can talk to those: see talkerOf)
        npc.shop        whether the one talking is next to the shop they keep (see shopOf)
        been(node)      how many times the pointer's got to a node of theirs
        beenNow(node)   the same, since this conversation opened (Maynard, 12-31: for a
                        greeting said once a conversation); the node it was left at, and
                        opens at, doesn't count, but the start node, begun at, does
    They're worked out as the pointer gets to a node, not kept current (Maynard: "a dialog is
    an immediate thing").
    
    A game keeps, for each person (Game.talks: {id:{node, scratch, talks, been, attitude,
    transcript}}), where their pointer is, their scratch, how many times each node's been
    reached, what they think of you for how it's gone, and the transcript: every line said,
    [{by:'npc' or 'pc', pc, name, text, at}], by them or by one of yours (pc: the piece
    talking, or talked to; name: the speaker's), in the words of the time, and by 'note', what
    came of it: a check's roll, what changed hands. A conversation shows all of it, whoever of
    yours was talking.
    
    The person is a piece (see People.js; piece.persona, their id), put at their place once
    its map's in play (settlePersonae). */
(pkg => {
    'use strict';
    
    const {isObj, isNatNum} = pkg,
        {I18N:{get:i18n}} = myt,
        ID = /^[a-z0-9_]+$/,
        NAME = /^[A-Za-z_]\w*$/,
        // What npc has besides a person's scratch entries (see above), and what's kept with
        // them of one for hire (see Recruits.js): not names for those
        RESERVED = [
            'talks', 'name', 'level', 'attitude', 'price', 'chance', 'wait', 'spurned', 'home', 'yours', 'shop', 'askedAt', 'joined', 'node',
            'transcript', 'been'
        ],
        DOES = ['hire', 'persuade', 'part', 'join', 'along', 'leave'],
        OPENS = ['shop', 'work'],
        BY = ['npc', 'pc', 'note'], // whose each line of a transcript is (see above)
        // What only something you say can have
        SAID = ['shown', 'available', 'why', 'close', 'open', 'check', 'do', 'pass', 'fail'],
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
                        start:tpl.start, wanders:tpl.wanders, restarts:tpl.restarts, ...own,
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
                const isNode = nid => typeof nid === 'string' && Object.hasOwn(data.nodes, nid),
                    {expression, phrases, amount, effects} = pkg.quests.reader(
                        pkg.quests.scratch(), n => !!pkg.quests.get(n), {scratch, hasNode:isNode}
                    ),
                    nodes = new Map(),
                    // (A node an exit leads to, if it says one: what of it)
                    leads = to => {
                        if (!(to === undefined || isNode(to))) throw new Error('an exit goes to ' + to + ', which isn\'t a node');
                        return to ?? null;
                    },
                    // (How one with a check or a do went: see above, pass)
                    outcome = v => {
                        const {to, ...does} = isObj(v) ? v : {to:v};
                        if (to === undefined) throw new Error('an exit\'s pass and fail are each a node, or {to:a node, and what that does}');
                        return {to:leads(to), ...effects(does)};
                    },
                    parseCheck = v => {
                        if (!isObj(v) || !pkg.skills.get(v.skill)) {
                            throw new Error('an exit\'s check should be {skill:a skill\'s id, difficulty:a number, or an expression}');
                        }
                        return {skill:v.skill, difficulty:amount(v.difficulty, 'a check\'s difficulty')};
                    },
                    parseExit = exit => {
                        if (!isObj(exit) || (exit.say === undefined) === (exit.when === undefined)) {
                            throw new Error('an exit has a say (something you say) or a when (taken by itself), not both');
                        }
                        const only = exit.say === undefined && SAID.find(k => exit[k] !== undefined), {check, do:does} = exit,
                            tries = check !== undefined || does !== undefined;
                        if (only) throw new Error('an exit with a when has no ' + only);
                        if (exit.when !== undefined && exit.to === undefined) throw new Error('an exit with a when needs a to');
                        if (check !== undefined && does !== undefined) throw new Error('an exit has a check or a do, not both');
                        if (does !== undefined && !(DOES.includes(does) && hire)) {
                            throw new Error('an exit\'s do is "hire", "persuade", "part", "join", "along" or "leave", of one for hire');
                        }
                        if (tries ? exit.to !== undefined : exit.pass !== undefined || exit.fail !== undefined) {
                            throw new Error('an exit with a check or a do leads to its pass or its fail, others to their to');
                        }
                        if (!(exit.open === undefined || OPENS.includes(exit.open))) {
                            throw new Error('an exit\'s open is "shop" or "work"');
                        }
                        return {
                            say:exit.say === undefined ? null : phrases(exit.say),
                            shown:exit.shown === undefined ? null : expression(exit.shown),
                            available:exit.available === undefined ? null : expression(exit.available), why:phrases(exit.why),
                            when:exit.when === undefined ? null : expression(exit.when),
                            check:check === undefined ? null : parseCheck(check), do:does ?? null,
                            pass:tries ? outcome(exit.pass) : null, fail:tries ? outcome(exit.fail) : null,
                            to:leads(exit.to), close:!!exit.close, open:exit.open ?? null, ...effects(exit)
                        };
                    };
                for (const [nid, node] of Object.entries(data.nodes)) {
                    try {
                        if (!ID.test(nid) || !isObj(node)) {
                            throw new Error('should be an object, its id lower case letters, digits and _');
                        }
                        nodes.set(nid, {id:nid, says:phrases(node.says), exits:(node.exits ?? []).map(parseExit)});
                    } catch (err) {
                        problems.push(`${id}: node ${nid}: ${err.message}: left out`);
                    }
                }
                // (Exits to those left out go too)
                for (const node of nodes.values()) {
                    node.exits = node.exits.filter(exit => [exit, exit.pass, exit.fail].every(e => !e?.to || nodes.has(e.to)) ||
                        void problems.push(`${id}: node ${node.id}: an exit to a node left out is left out too`));
                }
                if (!nodes.has(start)) {
                    problems.push(id + ': its start node is left out, so it is too');
                    continue;
                }
                made.set(id, {
                    id, name, species, background, level, scratch, start, restarts:data.restarts === true, nodes,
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
        
        /*  The name of piece q, if it's somebody with something to say that any of yours has
            talked with (one who's joined you since, too), to show over it (Maynard, 12-30:
            see RenderPieces.drawName); else null. */
        metName: function(q) {
            return typeof q?.persona === 'string' && this.talks[q.persona]?.talks > 0 ?
                q.name || pkg.personae.get(q.persona)?.name || null : null;
        },
        
        /*  Puts each person who isn't there yet where they stand (see above), once its map's
            in play and the place is found, or the fixture's there (and there's room): as a
            game starts or loads, and as each turn ends (so one the data has since a game was
            saved turns up in it). Not one who's joined you (see Recruits.js). Then those for
            hire come up to the level they'd be at (see scaleHirelings). */
        settlePersonae: function() {
            // (Those for hire of a game saved before 12-29, nobody in particular: gone)
            for (const q of this.allPiecesOf('person')) if (q.folk) this.withMap(this.mapOf(q), () => this.removePiece(q));
            const there = new Set([...this.pieces.values()].map(q => q.persona));
            // (One whose name the data's changed since a game was saved: Tibb's Tibbs, 1-1)
            for (const q of this.pieces.values()) {
                const who = typeof q.persona === 'string' ? pkg.personae.get(q.persona) : null;
                if (who && q.name !== who.name) q.name = who.name;
            }
            for (const id of pkg.personae.ids()) {
                const who = pkg.personae.get(id), m = this.maps.get(who.at.map);
                if (!m || there.has(id) || this.talks[id]?.joined) continue;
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
                state = this.talks[id] ??= {node:null, scratch:{}, talks:0, been:{}, attitude:0, transcript:[]};
            // (Entries the data has that it hasn't: as declared)
            for (const [name, value] of Object.entries(who.scratch)) state.scratch[name] ??= value;
            return state;
        },
        
        /** @private What a conversation's conditions and text read: the quests' (see
            Quests.questScope), with the person's own (who they are; one for hire, what it'd
            take: see above) and the piece talking, p. */
        _talkScope: function(who, state, p) {
            const q = this.personaPiece(who.id), hire = q && this.forHireOf(q), level = q?.level ?? who.level,
                // (Whose level's above whose counts only with those for hire: see Recruits.js)
                {attitude} = this.attitudeOf(p, {level:who.hire ? level : p.level, attitude:state.attitude ?? 0});
            return this.questScope({
                npc:{
                    ...state.scratch, talks:state.talks, name:who.name, level, attitude,
                    price:hire ? this.hirePrice(p, hire.n) : 0, chance:hire ? this.persuadeChance(p, hire.n) : 0,
                    wait:hire ? this.askAgainIn(hire.n) : 0, spurned:!!hire && this.isSpurned(attitude),
                    // (On the map they're from; and one of yours: a follower)
                    home:!!q && this.mapOf(q).id === who.at.map, yours:q?.owner === 'player',
                    // (Whether the one talking can trade at the shop they stand by, now)
                    shop:!!this.shopOf(p, who)
                },
                pc:pkg.quests.pcOf(this, p),
                been:id => state.been?.[id] ?? 0,
                beenNow:id => state.now?.[id] ?? 0
            }, p);
        },
        
        /** @private Adds a line to what's been said with your piece p (see above), now: text, by
            'npc' or 'pc' (its speaker's name name), or 'note'. */
        _talkLine: function(state, p, by, text, name = '') {
            state.transcript.push({by, pc:p.id, name, text, at:this.turn});
        },
        
        /** @private Person who's pointer gets to node id (null: it stays where it is): what they
            say there is said (to your piece p), then what came of what led there (notes, see
            _talkDo), and its exits that are taken by themselves are, the first that holds, on
            and on. */
        _talkReach: function(who, state, p, id, notes = []) {
            for (let hops = 0; id !== null && hops < HOPS; hops++) {
                for (const been of [state.been ??= {}, state.now ??= {}]) been[id] = (been[id] ?? 0) + 1;
                state.node = id;
                const says = this.questText(who.nodes.get(id).says, this._talkScope(who, state, p));
                if (says) this._talkLine(state, p, 'npc', says, who.name);
                for (const note of notes) this._talkLine(state, p, 'note', note);
                ({to:id, notes} = this._talkAuto(who, state, p));
            }
            for (const note of notes) this._talkLine(state, p, 'note', note);
            if (id !== null) console.warn('Talks:', who.id, 'still moving after', HOPS, 'nodes: do some lead round in a circle?');
        },
        
        /** @private Takes the first of the exits of who's node that are taken by themselves, if
            one's open: {to: the node it leads to, or null, notes: what came of it (see
            _talkDo)}. */
        _talkAuto: function(who, state, p) {
            const scope = this._talkScope(who, state, p),
                exit = who.nodes.get(state.node).exits.find(e => e.when?.(scope));
            return exit ? {to:exit.to, notes:this._talkDo(who, state, p, exit, scope)} : {to:null, notes:[]};
        },
        
        /** @private What's said to person who by your piece p, or how that went, does what it
            does (effects: see Quests.js, reader), as scope has it. Returns what came of it, in
            words, for the transcript: what changed hands, and what they think of you now. */
        _talkDo: function(who, state, p, effects, scope = this._talkScope(who, state, p)) {
            const change = effects.attitude(scope), q = this._theirOwn(who),
                // (What p is short of, of what's taken: see _theirOwn)
                short = this._takes(effects, scope).map(([kind, n]) => [kind, n - this.countOf(p, kind)]),
                {taken, given} = this._questEffects(effects, scope, p, state.scratch, who.name);
            for (const [kind, n] of short) {
                const count = n > 0 && kind !== pkg.ITEM_GOLD && q ? this.takeFrom(q, kind, n) : 0;
                if (count > 0) taken.push(this.itemLabel({kind, count}));
            }
            // (What they hand over, of what they have on them: see Quests.js, hand)
            for (const [kind, n] of q ? (effects.hand ?? []) : []) {
                const count = this.takeFrom(q, kind, Math.round(n(scope)));
                if (count > 0) given.push(...this.giveRolled(p, [{kind, count:[count, count], contents:[]}], () => this.combatRoll()));
            }
            state.attitude = (state.attitude ?? 0) + change;
            // (What a quest's node does is your character's, whoever's talking)
            for (const id of effects.quest) this._reachQuest(id, this.questScope());
            return [
                taken.length && i18n('talk-note-taken', taken.join(', ')),
                given.length && i18n('talk-note-given', given.join(', ')),
                change && i18n(change > 0 ? 'talk-note-better' : 'talk-note-worse', who.name)
            ].filter(Boolean);
        },
        
        /** @private Person who's piece, whose own things count toward what's given them: as
            one of yours their pack is open to you, so what you'd hand them they may be carrying
            already (Maynard, 1-1: "the main character may give it to him before the
            conversation or tibbs may be the one to pick it up"), and may still be, parted
            with. What's said takes from the one talking first, and what that one's short of,
            from them. Null, if they aren't anywhere. */
        _theirOwn: function(who) {
            return this.personaPiece(who.id);
        },
        
        /** @private Why your piece p can't say what's said at exit, though it's offered (see
            above), in words ('' for no reason given): it isn't available, p hasn't what it
            takes (nor has who, the person it's said to: see _theirOwn), or
            p can't use the skill it's a check of; or null, if it can. */
        _sayProblem: function(exit, p, scope, who) {
            if (exit.available && !exit.available(scope)) return this.questText(exit.why, scope);
            const q = this._theirOwn(who),
                [kind, count] = this._takes(exit, scope)
                    .find(([kind, n]) => this.countOf(p, kind) + (q && kind !== pkg.ITEM_GOLD ? this.countOf(q, kind) : 0) < n) ?? [];
            return kind ? i18n('talk-why-short', this.itemLabel({kind, count})) :
                exit.check && !this.canUseSkill(p, exit.check.skill) ? i18n('talk-why-skill', pkg.skills.get(exit.check.skill).name) : null;
        },
        
        /*  Your piece p starts a conversation with person q (one with something to say, near
            enough: see People.personAt): their pointer goes to where they start, the first
            time (each time, for one whose file restarts: see above), and moves on if an exit that's taken by itself has come open since. Returns
            the conversation as it stands (see talkView), or null if there's none to have. */
        playerTalk: function(p, q) {
            const who = this.talkerOf(p, q);
            if (!who) return null;
            const state = this._talkOf(who.id), from = state.transcript.length;
            state.talks++;
            state.now = {}; // (where the pointer's got to in this conversation; not saved)
            const {to, notes} = !who.restarts && who.nodes.has(state.node) ? this._talkAuto(who, state, p) : {to:who.start, notes:[]};
            this._talkReach(who, state, p, to, notes);
            this.settleQuests();
            return this.talkView(p, q, from);
        },
        
        /*  The conversation between your piece p and person q as it stands: {id, name,
            lines, from, options}: every line said (the transcript's: see above), from the
            index of the first of this conversation's (given: playerTalk's, or a talkView's
            before), and what p can say now, [{index, say, check, why}] (the exits of the node
            pointed at that are shown, index theirs in it): in words; for a check, {skill (its
            name), chance (%)}, else null; and why it can't be said (see _sayProblem), or null.
            Null if q has nothing to say. */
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
                    .map(({exit, index}) => ({
                        index, say:this.questText(exit.say, scope), why:this._sayProblem(exit, p, scope, who),
                        check:exit.check && {
                            skill:pkg.skills.get(exit.check.skill).name,
                            chance:this.checkChance(p, exit.check.skill, exit.check.difficulty(scope))
                        }
                    }))
            };
        },
        
        /*  Your piece p says to person q what's at index among the exits of the node their
            pointer's at (one that's shown, and can be said: see talkView): it's in the
            transcript, what it does is done, its check or its do is tried, if it has one, and
            the pointer goes where it leads, if anywhere. The quests are settled after, for what
            it changed. Returns {close: whether it ends the conversation at once, over: whether
            that's that, once their answer's been read (they've joined you, or left), open: what
            it opens, for the view ('shop': their shop's stock, see shopOf; 'work': what they do
            as a keeper, see Keepers.js) or null}, or null if p can't say that. */
        playerSay: function(p, q, index) {
            const who = this.talkerOf(p, q), state = who ? this._talkOf(who.id) : null,
                exit = who?.nodes.get(state?.node)?.exits[index],
                scope = exit ? this._talkScope(who, state, p) : null;
            if (!exit?.say || (exit.shown && !exit.shown(scope)) || this._sayProblem(exit, p, scope, who) !== null) return null;
            this._talkLine(state, p, 'pc', this.questText(exit.say, scope), p.name ?? '');
            // (As hard as it was when it was offered)
            const difficulty = exit.check?.difficulty(scope),
                notes = this._talkDo(who, state, p, exit, scope),
                // (One for hire, taken on, or asked to come for nothing; or one of yours, parted
                // with: see Recruits.js)
                did = exit.check ? this._talkCheck(who, state, p, exit.check.skill, difficulty) :
                    exit.do === 'hire' ? this.playerHire(p, q) :
                    exit.do === 'persuade' ? !!this.playerPersuade(p, q)?.success :
                    exit.do === 'part' ? this.partWith(q) :
                    exit.do === 'join' ? this.playerBring(p, q) :
                    exit.do === 'along' ? this.playerBring(p, q, true) :
                    exit.do === 'leave' ? this.sendHome(q) : null,
                went = did === null ? null : did ? exit.pass : exit.fail;
            if (went) notes.push(...this._talkDo(who, state, p, went));
            this._talkReach(who, state, p, (went ?? exit).to, notes);
            this.settleQuests();
            return {close:exit.close, over:!!exit.do && did, open:exit.open};
        },
        
        /** @private Your piece p tries its skill on person who, for what it said: how it went's
            in the transcript, and the log. Returns whether it worked. */
        _talkCheck: function(who, state, p, skill, difficulty) {
            const {success, roll, chance} = this.skillCheck(p, skill, difficulty), {name} = pkg.skills.get(skill);
            this._talkLine(state, p, 'note', i18n(success ? 'talk-note-pass' : 'talk-note-fail', name, roll, chance));
            this.logCombat({kind:'talk-check', a:this.whoOf(p), who:who.name, skill, success, roll, chance});
            this.settleXp(); // (no action it's part of gives it: see Skills.js)
            return success;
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
                node:s.node, scratch:{...s.scratch}, talks:s.talks, been:{...s.been}, transcript:s.transcript.map(line => ({...line})),
                attitude:s.attitude ?? 0,
                // (One for hire: see Recruits.forHireOf)
                askedAt:s.askedAt ?? null, joined:!!s.joined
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
                    talks:isNatNum(s.talks) ? s.talks : 0,
                    // (Not kept before 12-30)
                    been:Object.fromEntries(Object.entries(isObj(s.been) ? s.been : {}).filter(([, n]) => isNatNum(n))),
                    attitude:Number.isFinite(s.attitude) ? s.attitude : 0, askedAt:Number.isInteger(s.askedAt) ? s.askedAt : null,
                    joined:!!s.joined,
                    transcript:(Array.isArray(s.transcript) ? s.transcript : []).filter(line => isObj(line) &&
                        BY.includes(line.by) && typeof line.text === 'string' && Number.isInteger(line.at))
                        .map(({by, pc, name, text, at}) => ({by, pc, name:typeof name === 'string' ? name : '', text, at}))
                };
            }
        }
    });
})(hc);
