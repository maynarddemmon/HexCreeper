/*  The Inventory's workings as a figure (Maynard, 12-16: the Ragdoll, see
    Ragdoll.js), for your piece p: what it wears and holds, as its doll (each part a
    region with a box for each of its slots, where its doll's layout puts it: see Dolls.js,
    dollParts), the seven hexes (its own cell and the six next to it) and what's in each,
    and what's in each thing; where each thing can be dragged (what it would do there, for
    how many action points, or why it can't), and doing it. Each thing's actions, their
    tooltips and doing them are InventoryControl's (see optionsFor).
    
    pkg.ragdollOptions(p, opts) gives what Ragdoll's open takes: opts are
    InventoryControl's for p (see optionsFor; viewOnly, no hexes). What there is to show is
    RagdollSnapshot.js's; what it's called, RagdollWords.js's; where things go, RagdollPlans.js's;
    what's done that isn't one of the game's verbs, RagdollActs.js's; and here, the game's verbs,
    Use, and the rest put together. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:{game}} = pkg,
        {VERBS, cellKey} = pkg.verbs,
        
        // What can be begun with a kind of thing (see Verbs.verbThing), on its card: each
        // [verb, the end it would be] (Maynard, 12-19)
        CELL_STARTS = [['fill', 'src'], ['soak', 'src'], ['drink', 'src'], ['pour', 'tgt'], ['wring', 'tgt'], ['light', 'tgt'], ['light', 'src'], ['cook', 'tgt']],
        STARTS = {
            flask:[['pour', 'src'], ['fill', 'tgt'], ['drink', 'src'], ['steep', 'tgt']],
            absorbent:[['soak', 'tgt'], ['wring', 'src'], ['drink', 'src']],
            cell:CELL_STARTS,
            fixture:CELL_STARTS,
            // (Maynard, 12-19: done to the piece itself, at once)
            food:[['eat', 'src'], ['cook', 'src'], ['steep', 'src']],
            // (Maynard, 12-23: see Recipes.js)
            herb:[['steep', 'src']],
            // (Maynard, 12-23: see Lighting.js)
            lighter:[['light', 'src']], torch:[['light', 'tgt']], flame:[['light', 'src'], ['snuff', 'src']],
            'lying-flame':[['snuff', 'src']], blade:[['cut', 'src']],
            // (Maynard, 1-2: see Beds.js)
            bedroll:[['lay', 'src']],
            liquid:[['drink', 'src']]
        };
    
    pkg.ragdollOptions = (p, opts) => {
        const {why, afterAction, afterTurn, cost, logName} = opts.shared,
            
            // What describe found last (see RagdollSnapshot.js), which the rest goes by
            snap = {doll:null, hexes:[], items:new Map(), holders:new Map(), sources:new Map(), cells:new Map(), uses:new Map()},
            
            /*  Something's been done, or tried (done, whether it was): what goes with that.
                Returns done. */
            did = done => {
                if (done) afterTurn();
                afterAction();
                return done;
            },
            ctx = {p, opts, snap, why, cost, logName, did},
            words = pkg.ragdollWords(ctx), plans = pkg.ragdollPlans(ctx, words), acts = pkg.ragdollActs(ctx, words, plans),
            {hexOf, cellName, litName, soaksOne, phrase, askOf, partsOf, textOf, slotOf, fieldOf, FIELD} = words,
            {planFor, feedback, putPlaces, partyAt, dropAt} = plans,
            
            /*  Light… on the card of what lies on a hex and burns, or of a chest that does
                (Maynard, 12-23): its cell's, as the verbs' starts says (see them). */
            litStarts = key => {
                const info = key.startsWith('item:') ? snap.items.get(+key.slice(5)) : null,
                    h = info ? snap.hexes.find(x => x.ground !== null && x.ground === info.top && info.parent === info.top) :
                        key.startsWith('use:') && !game.verbThing(p, key) ? hexOf(key) : null,
                    burns = h && game.fuelOn(h.x, h.y).some(({it}) => it === (info?.item ?? game.fixtureAt(h.x, h.y))),
                    cell = burns ? cellKey(h.x, h.y) : null;
                return cell && game.verbFits(p, 'light', 'tgt', game.verbThing(p, cell)) ? [{
                    verb:'light', role:'tgt', key:cell, label:i18n('btn-verb-light-tgt'), tip:i18n('tip-verb-light-tgt', litName(cell)),
                    problem:why(game.verbProblem(p, 'light', null, cell))
                }] : [];
            },
            
            // ---- Use (Maynard, 12-19: what the board's Use does, done from the Inventory,
            // each at once, nothing to choose) ----
            
            /*  Where the thing key names is, and what can be done to it with Use (see
                Fixtures.useActions): {x, y, names}: what's there to Use ('use:x,y': a
                fixture's actions, Pick Lock, Harvest, a teleporter switched), a corpse
                ('item:<id>': Butcher), a piece of yours ('holder:party:<id>': Rouse); or null. */
            useAt = key => {
                if (opts.viewOnly) return null;
                const {SkillUses} = pkg;
                let at = null;
                if (key.startsWith('use:')) {
                    const [x, y] = pkg.hex.cellOf(key.slice(4));
                    at = {x, y, names:game.useActions(p, x, y)
                        .filter(n => n !== 'rouse' && n !== 'pick-pocket' && !game.treatOf(n) && !n.startsWith(SkillUses.BUTCHER))};
                } else if (key.startsWith('item:')) {
                    const info = snap.items.get(+key.slice(5)), h = info && !info.mine ?
                        snap.hexes.find(x => x.dir === snap.holders.get(info.top)?.dir) : null;
                    at = h ? {x:h.x, y:h.y, names:game.useActions(p, h.x, h.y).filter(n => n === SkillUses.BUTCHER + info.id)} : null;
                } else if (key.startsWith('holder:party:')) {
                    const q = partyAt(key);
                    at = q ? {x:q.x, y:q.y, names:game.useActions(p, q.x, q.y).filter(n => n === 'rouse')} : null;
                }
                return at;
            };
        
        return {
            ...opts,
            describe:pkg.ragdollSnapshot(ctx, words),
            
            /*  Where the thing id could be dropped: a Map, each target's key (see planFor) →
                its feedback (see feedback), for every box, hex, container and holder there is
                (see describe). */
            targets:id => {
                const info = snap.items.get(id), out = new Map();
                if (!info) return out;
                // (What p carries, its list: Maynard, 12-16, what's in a shop bought there; a
                // shop, what's yours sold there, Maynard, 12-19)
                for (const key of putPlaces()) {
                    const plan = planFor(info, key);
                    if (plan) out.set(key, feedback(info, plan));
                }
                return out;
            },
            
            /*  What giving the thing id, which p carries, to each of your pieces next to it
                would do (Maynard, 12-26: "a way to transfer items between party members
                directly"): [{key (its target's: see planFor), label ("Give to Ana"), tip,
                problem (why it can't, in words, or '')}]; with none next to it, but others of
                yours somewhere, one, key null, saying so; [] for what can't be given. */
            gives:id => {
                const info = snap.items.get(id),
                    near = [...snap.holders.values()].filter(h => h.party);
                return !info?.mine || info.innate || info.isLiquid || opts.viewOnly ? [] :
                    near.length ? near.map(h => {
                        const key = 'holder:' + h.ref, {ok, text} = feedback(info, planFor(info, key));
                        return {key, label:i18n('btn-give-to', h.name), tip:text, problem:ok ? '' : text};
                    }) : game.allPiecesOf('player').length > 1 ?
                        [{key:null, label:i18n('btn-give'), tip:'', problem:i18n('inv-why-give-near')}] : [];
            },
            
            /*  What dropping the thing id on the target key names would do: its feedback
                (see feedback), or null. */
            target:(id, key, replace = false) => {
                const info = snap.items.get(id), plan = info ? planFor(info, key, replace) : null;
                return plan ? feedback(info, plan) : null;
            },
            
            drop:dropAt,
            
            /*  What the board's Use does, from the Inventory (Maynard, 12-19): of(key), what
                can be done to the thing key names now (see useAt: 'use:x,y', a fixture or
                teleporter; 'item:<id>', a corpse; 'holder:party:<id>', a piece of yours),
                each {name, label, tip} (see useWords); run(key, name) does it (see
                Fixtures.playerUse), returning whether it did. */
            uses:{
                of:key => {
                    const at = useAt(key);
                    return at ? at.names.map(name => ({name, ...pkg.useWords(p, at.x, at.y, name)})) : [];
                },
                run:(key, name) => {
                    const at = useAt(key);
                    return did(!!at && at.names.includes(name) && game.playerUse(p, at.x, at.y, name));
                }
            },
            
            /*  Verbs (Maynard, 12-19: see Verbs.js): what's done with one thing to another,
                begun from either end, said as a sentence as it's chosen (see Ragdoll's
                _renderSay), what could be its other end asked of everything in reach (its
                Action column). A thing's key is 'item:<id>' or 'cell:<x>,<y>'; what's being
                done is act, {verb, src, tgt (the keys of its ends, null till chosen), ml (how
                much, if it's been changed)}. */
            verbs:{
                /*  What can be begun with the thing key names, for its card: [{verb, role
                    (the end it would be: 'src', 'tgt'), label, tip, problem (why it can't,
                    in words, or '')}]. */
                starts:key => {
                    const thing = /^(item|cell|use):/.test(key) ? game.verbThing(p, key) : null;
                    return [...acts.pray.starts(key), ...acts.ladder.starts(key), ...!thing ? [] : STARTS[thing.kind].filter(([verb, role]) => game.verbFits(p, verb, role, thing))
                        .map(([verb, role]) => {
                            // (A cell, to pour onto: its ground; to take from, what's there; or
                            // a fixture, itself)
                            const name = thing.item ? game.itemName(thing.item) :
                                    verb === 'cook' ? i18n('say-fire') : verb === 'light' ? role === 'src' ? i18n('say-fire') : litName(key) :
                                    thing.kind === 'cell' && role === 'tgt' ? i18n('inv-ground-name').toLowerCase() : cellName(key),
                                tip = verb === 'eat' ? opts.tips.eat(name, thing.item.id) :
                                    verb !== 'drink' ? i18n(`tip-verb-${verb}-${role}` + (soaksOne(verb, role, thing.item) ? '-one' : ''), name) :
                                    thing.kind === 'flask' || thing.kind === 'liquid' ? opts.tips.drink(name, thing.item.id) :
                                    thing.kind === 'absorbent' ? opts.tips.suck(name, thing.item.id) :
                                    opts.tips.drinkFrom(phrase(key, 'src'), game.verbSource(thing));
                            return {
                                verb, role, key, label:i18n(`btn-verb-${verb}-${role}`), tip,
                                problem:why(game.verbProblem(p, verb, role === 'src' ? key : null, role === 'tgt' ? key : null))
                            };
                        }), ...litStarts(key), ...acts.put.starts(key), ...acts.treat.starts(key)];
                },
                
                /*  What could be the end act still lacks: {role ('src' or 'tgt'), map (each
                    thing's key → {ok, text (why it can't be, in words), label (its
                    button's: "Pour into", "Fill from")})}; or null if it lacks none. */
                ends:act => {
                    const ask = askOf(act);
                    if (!ask) return null;
                    if (acts[act.verb]) return acts[act.verb].ends(act);
                    const map = new Map();
                    for (const e of game.verbEnds(p, act.verb, ask, ask === 'src' ? act.tgt : act.src)) {
                        map.set(e.key, {
                            ok:!e.problem, text:why(e.problem),
                            label:i18n(`btn-end-${act.verb}-${ask}` + (ask === 'tgt' && !e.thing.item && !['light', 'cook'].includes(act.verb) ? '-cell' :
                                soaksOne(act.verb, ask, e.thing.item) ? '-one' : ''))
                        });
                    }
                    return {role:ask, map};
                },
                
                /*  act as a sentence, or as it would be with the thing pre names as the end
                    it lacks (a button of the Action column's, pointed at): {parts (in
                    order: {text}, or a slot's, {slot ('src', 'tgt', 'amt'), text, filled, ask
                    (it's the end to choose next), pre (it's only pointed at)}), text (all
                    of it), ask (the end to choose next, or null), complete (both ends
                    chosen), problem (why it can't be done as it
                    is, in words, or ''), cost (its action points, in words, if it's
                    complete), most and ml (milliliters: the most it could move, and how much
                    it would), canAmount (how much can be changed: then the 'amt' part's
                    field, see fieldOf, is how it's typed, in mL or US fl oz, Maynard, 12-20:
                    see hc.fineVolume), asks (it's whole, but how much is to be said first, At
                    once or not: pouring)}; or null if what it names isn't there any more. */
                say:(act, pre = null) => {
                    if (acts[act.verb]) return acts[act.verb].say(act, pre);
                    const def = VERBS[act.verb], ask = askOf(act),
                        a = pre && ask ? {...act, [ask]:pre, ml:null} : act,
                        gone = key => !!key && !game.verbThing(p, key);
                    if (!def || gone(a.src) || gone(a.tgt)) return null;
                    const complete = !!a.src && (!def.tgt || !!a.tgt), problem = complete ? why(game.verbProblem(p, a.verb, a.src, a.tgt)) : '',
                        [src, tgt] = [a.src, a.tgt].map(key => key ? game.verbThing(p, key) : null),
                        odds = !complete || problem ? null : a.verb === 'light' ? game.lightChance(p, src, tgt) :
                            a.verb === 'cook' ? game.cookOdds(p, src.item, tgt.x, tgt.y) :
                            a.verb === 'steep' ? game.steepOdds(p, src.item, tgt.item) : null,
                        amount = a.src ? game.verbAmount(p, a.verb, a.src, a.tgt) : null,
                        most = amount?.most ?? 0, ml = Math.max(0, Math.min(most, a.ml ?? most)),
                        slot = (role, hole) => slotOf(role, a[role] ? phrase(a[role], role, a.verb) : null, !!pre && ask === role, hole, ask === role),
                        unit = amount ? game.itemKind(amount.liquid).volume : 1, fine = pkg.fineVolume(),
                        fills = {
                            amt:{slot:'amt', filled:true, pre:!!pre, text:amount && ml > 0 ? i18n('say-amount',
                                pkg.formatVolume(unit * ml), game.liquidName(amount.liquid)) : i18n('say-nothing'),
                            field:amount && ml > 0 && a.verb !== 'cut' ?
                                fieldOf(i18n('say-amount-field', FIELD, fine.unit, game.liquidName(amount.liquid)), fine.cm3 / unit, fine.step) :
                                null},
                            src:slot('src', 'say-something'),
                            tgt:slot('tgt', a.verb === 'pour' || a.verb === 'wring' ? 'say-somewhere' : 'say-something'),
                            // (How likely, with flint and steel: Maynard, 12-23, see Lighting.js)
                            odds:{text:odds === null ? '' : a.verb === 'cook' ? i18n('say-cook-odds', odds.n, odds.chance, ...odds.turns) :
                                a.verb === 'steep' ? i18n('say-steep-odds', odds.makes, odds.n, odds.chance, ...odds.turns) :
                                i18n('say-light-odds', odds)},
                            prep:{text:i18n(!a.tgt ? 'say-prep' : !a.tgt.startsWith('item:') && !hexOf(a.tgt)?.hole ? 'say-onto' : 'say-into')}
                        },
                        // (Its words, by what's known: without a source, or a rag's without
                        // both ends, no amount yet)
                        key = 'say-' + a.verb + (!a.src || (['soak', 'cut'].includes(a.verb) && !a.tgt) ? '-open' : ''),
                        parts = partsOf(i18n(key), fills),
                        canAmount = complete && !pre && !!def.tgt && a.verb !== 'cut' && most >= 2,
                        cut = a.verb === 'cut' && !problem ? game.cutOf(p) : null;
                    return {
                        parts, text:textOf(parts), ask:askOf(a), complete, problem,
                        cost:complete ? cost(game.verbCost(p, a.verb, a.src, a.tgt)) : '',
                        most:Math.floor(most), ml:Math.round(ml), canAmount,
                        // (How much to pour, as how many of a stack: Maynard, 12-30; and a cut
                        // isn't made till it's said to)
                        asks:(canAmount && a.verb === 'pour' || complete && !pre && !!cut) && !problem,
                        note:cut ? i18n('say-cut-hurts', cut.hp) : ''
                    };
                },
                
                /*  act with what it lacks filled in, if that's clear (Maynard, 12-19: then it's
                    done at once, nothing to choose, as Drop is): a verb with no target (Eat,
                    Drink: the piece itself), or with only one thing that could be the end it
                    lacks (Fill… with one source in reach); else null. */
                implied:act => {
                    const ask = askOf(act);
                    if (!ask) return act;
                    const own = acts[act.verb];
                    if (own?.implied) return own.implied(act);
                    const ok = own ? [...own.ends(act).map].filter(([, e]) => e.ok).map(([key]) => ({key})) :
                        [...game.verbEnds(p, act.verb, ask, ask === 'src' ? act.tgt : act.src)].filter(e => !e.problem);
                    return ok.length === 1 ? {...act, [ask]:ok[0].key} : null;
                },
                
                /*  Where Take, Drop, Buy or Sell (action) puts the thing id (Maynard, 12-19:
                    Put, with its other end implied, to say how many of a stack): what p
                    carries, the ground under it, the shop that buys it; or null. */
                putTo:(action, id) => {
                    const info = snap.items.get(id), shop = action === 'sell' && info ? game.shopFor(p, info.item) : null;
                    return action === 'take' || action === 'buy' ? 'holder:piece' : action === 'drop' ? 'hex:-1' :
                        shop ? 'holder:' + shop.ref : null;
                },
                
                /*  Does act (see Verbs.playerVerb), if it can; returns whether it did. */
                run:act => acts[act.verb] ? acts[act.verb].run(act) :
                    did(game.playerVerb(p, act.verb, act.src, act.tgt ?? null, act.ml ?? null))
            }
        };
    };
})(hc);
