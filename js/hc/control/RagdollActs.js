/*  What's done in the Inventory that isn't one of the game's verbs (see Verbs.js), though it's said and
    begun as they are (split out of RagdollControl.js): putting things somewhere, and taking,
    dropping, equipping, giving, buying and selling them (put); treating a wound (treat); praying
    (pray); and setting up a ladder (ladder).
    
    pkg.ragdollActs(ctx, words, plans) gives them, by name, each {
        starts(key)     what can be begun with the thing or place key names, for its card or its
                        heading: [{verb, role (the end it would be: 'src', 'tgt'), key (that
                        end's), label, tip, problem (why it can't, in words, or '')}]
        ends(act)       what could be the end act still lacks: {role, map (each thing's or place's
                        key → {ok, text (why it can't be, in words), label (its button's)})}
        say(act, pre)   act as a sentence, or as it would be with pre as the end it lacks; null, if
                        what it names isn't there any more
        run(act)        does it; returns whether it did
        implied(act)    if it has it, act with the end it lacks, when that's clear (see
                        RagdollControl's verbs, which say more of each of these)
    }.
    ctx, {p, opts, snap, why, cost, logName, did} (see RagdollControl); words, ragdollWords';
    plans, ragdollPlans'. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:{game}, Slots} = pkg;
    
    pkg.ragdollActs = ({p, opts, snap, why, cost, logName, did}, words, plans) => {
        const {ofYou, hexOf, phrase, askOf, partsOf, textOf, slotOf, fieldOf, FIELD} = words,
            {holeAt, planFor, feedback, putPlaces, partyAt, placeKind, dropAt} = plans,
            
            /*  The item the key names ('item:<id>'), as snap has it, or null. */
            infoAt = key => key?.startsWith('item:') ? snap.items.get(+key.slice(5)) ?? null : null,
            
            // ---- Put (Maynard, 12-19: Move… as a verb, said as the rest are; Take, Drop,
            // Equip, Buy, Sell and the rest Put with one end implied) ----
            
            /*  Whether the box for the slot key names ('slot:<ref>') is a hand's, to hold
                things. */
            holdSlot = key => Slots.parse(key.slice(5)).id === Slots.HOLD,
            
            /*  Where the place key names is, as Put's sentence says it, as plan (what's put
                there would do, if it's known) has it: "into the backpack on your back",
                "onto the ground east of you", "into the chest west of you", "your head" (a
                box, to equip on), "Ana" (a piece of yours, to give to). */
            putPhrase = (key, plan = null) => {
                const kind = placeKind(key), v = key.slice(key.indexOf(':') + 1), holder = snap.holders.get(v),
                    hole = kind === 'hex' ? snap.hexes.find(h => h.dir === +v)?.hole : null;
                // (A box with a container in it, filled: into that)
                return kind === 'slot' && typeof plan?.ref === 'number' ? i18n('say-into-it', phrase('item:' + plan.ref, 'tgt')) :
                    kind === 'slot' ? i18n('say-your', game.slotLabel({kind:'', at:[v]})) :
                    hole ? i18n('say-into-it', i18n('say-the', hole, ofYou(+v))) :
                    kind === 'hex' ? i18n('say-onto-it', i18n('say-ground', ofYou(+v))) :
                    kind === 'item' ? i18n('say-into-it', phrase(key, 'tgt')) :
                    kind === 'stack' ? phrase(key, 'tgt') :
                    kind === 'party' ? holder.title :
                    kind === 'holder' ? i18n('say-into-it', i18n('say-the',
                        game.fixtureType(game.fixtureAt(...pkg.hex.cellOf(v.slice(8)))).name.toLowerCase(), ofYou(holder.dir ?? -1))) :
                    '';
            },
            
            /*  Why the thing info can't be put in the place key names (see planFor), to
                leave it out of what could be (what's there already, what can't ever go
                there): true. */
            putNever = (info, key, plan) => !plan || info.innate || info.isLiquid ||
                (placeKind(key) === 'slot' ? !['', 'ap'].includes(plan.problem) || info.corpse :
                    ['there', 'loop', 'nowhere', 'missing', 'worn', 'player', 'over', 'unlike'].includes(plan.problem)),
            
            /*  Where its thing could go (each place's, as targets has them, fb, too), or what
                could go where it is to go (Take…: not what p carries). */
            putEnds = act => {
                const ask = askOf(act), map = new Map();
                if (ask === 'tgt') {
                    const info = infoAt(act.src);
                    for (const key of putPlaces()) {
                        const plan = planFor(info, key), kind = placeKind(key);
                        if (!plan) continue;
                        map.set(key, {
                            ok:!plan.problem, text:plan.problem ? why(plan.problem, info.item) : '', fb:feedback(info, plan),
                            label:i18n(['put', 'off', 'drop'].includes(plan.how) ? (kind === 'hex' ? 'btn-end-put-here' : 'btn-end-put-in') :
                                'btn-end-put-' + plan.how)
                        });
                    }
                } else {
                    const piece = placeKind(act.tgt) === 'piece';
                    for (const info of snap.items.values()) {
                        const plan = 'item:' + info.id === act.tgt || (piece && info.mine) ? null : planFor(info, act.tgt);
                        if (putNever(info, act.tgt, plan)) continue;
                        // (Onto a stack, Add: Maynard, 12-20, on what's added, the stack's Add to…)
                        map.set('item:' + info.id, {
                            ok:!plan.problem, text:plan.problem ? why(plan.problem, info.item) : '',
                            label:i18n('btn-end-put-' + plan.how + (plan.how === 'stack' ? '-src' : ''))
                        });
                    }
                }
                return {role:ask, map};
            },
            
            /*  An item, Put… (Maynard, 12-19, as Move… was), and a container, Put into…, a
                stack, Add to… (Maynard, 12-20: more of its kind, see stackPlan); a place, as what
                it is, "Take…" (what p carries), "Equip here…" (an empty box), "Put onto…" (a
                hex's cell: its ground's key, 'hex:<dir>'), "Sell…", "Give…", "Put into…" (a
                chest); off, if nothing could go there. */
            putStarts = key => {
                const out = [],
                    start = (role, end, kind, problem, what) => out.push({
                        verb:'put', role, key:end, label:i18n('btn-verb-put-' + (role === 'src' ? 'src' : 'tgt-' + kind)),
                        tip:i18n('tip-verb-put-' + (role === 'src' ? 'src' : 'tgt-' + kind), what), problem
                    }),
                    none = end => [...putEnds({verb:'put', src:null, tgt:end}).map.values()].some(e => e.ok) ? '' :
                        i18n('inv-why-put-none');
                if (opts.viewOnly) return out;
                if (key.startsWith('item:')) {
                    const info = infoAt(key);
                    if (!info || info.actions.buy != null) return out;
                    if (!info.innate && !info.isLiquid) start('src', key, null, '', info.name);
                    if (info.stores && !info.corpse) start('tgt', key, 'item', none(key), putPhrase(key));
                    if (placeKind(key) === 'stack' && !info.item.equipped && !snap.holders.get(info.top)?.shop) {
                        start('tgt', key, 'stack', none(key), putPhrase(key));
                    }
                } else if (key.startsWith('cell:')) {
                    const h = hexOf(key), end = h?.ground ? 'hex:' + h.dir : null;
                    if (end) start('tgt', end, 'hex', none(end), putPhrase(end));
                } else {
                    const kind = placeKind(key);
                    if (kind) {
                        start('tgt', key, kind === 'slot' && holdSlot(key) ? 'slot-hold' : kind, none(key),
                            kind === 'slot' ? game.slotLabel({kind:'', at:[key.slice(5)]}) : putPhrase(key));
                    }
                }
                return out;
            },
            
            /*  With ml, of a stack, how many of it (no more than fit: see InventoryControl's
                quantity), and count (it's how many, not how much); asks (it's whole, but how
                many of a stack's to be chosen, so it waits for Do it: Maynard, 12-19, in place
                of the dialog that asked). */
            putSay = (act, pre) => {
                const ask = askOf(act), a = pre && ask ? {...act, [ask]:pre, ml:null} : act, info = infoAt(a.src);
                if ((a.src && !info) || (a.tgt && !placeKind(a.tgt))) return null;
                const plan = info && a.tgt ? planFor(info, a.tgt) : null;
                if (info && a.tgt && !plan) return null;
                const complete = !!plan, kind = a.tgt ? placeKind(a.tgt) : null,
                    // (Of a stack: how many, no more than fit)
                    q = plan?.action && info.stack && !plan.problem ? opts.quantity(plan.action, info.id, plan.ref) : null,
                    most = q ? q.fits : info?.item.count ?? 0, n = Math.max(1, Math.min(most, a.ml ?? most)),
                    unit = info?.isLiquid ? game.itemKind(info.item).volume : 1, fine = pkg.fineVolume(),
                    how = plan ? plan.how : a.src || !kind ? 'put' :
                        {piece:'take', shop:'sell', party:'give', stack:'stack', slot:holdSlot(a.tgt) ? 'hold' : 'equip'}[kind] ?? 'put',
                    gold = plan && ['buy', 'buyEquip', 'buyHold', 'sell'].includes(how) ?
                        game.tradePrice(p, info.item, n, how === 'sell' ? 'sell' : 'buy') : null,
                    // (Equipped in a hand, not on it: a dagger)
                    // (Selling, what's not chosen: no price yet)
                    key = how === 'put' ? 'say-put' : 'say-put-' + how +
                        (['equip', 'buyEquip'].includes(how) && a.tgt && placeKind(a.tgt) === 'slot' && holdSlot(a.tgt) ? '-in' :
                            how === 'sell' && !plan ? '-open' : ''),
                    parts = partsOf(i18n(key), {
                        // (Of a liquid, as much as that: Maynard, 12-20, "Put 0.9 L of the water…",
                        // typed in mL, as Pour's. How many, its own button, the space after it
                        // not: a button's own trailing space doesn't show)
                        amt:!q ? [] : [{
                            slot:'amt', filled:true, pre:!!pre, text:i18n('say-count', info.isLiquid ? pkg.formatVolume(unit * n) : n),
                            field:info.isLiquid ? fieldOf(i18n('say-count', FIELD + ' ' + fine.unit), fine.cm3 / unit, fine.step) :
                                fieldOf(i18n('say-count', FIELD), 1, 1)
                        }, {text:' '}],
                        src:slotOf('src', a.src ? phrase(a.src, 'src') : null, !!pre && ask === 'src', 'say-something', ask === 'src'),
                        tgt:slotOf('tgt', a.tgt ? putPhrase(a.tgt, plan) : null, !!pre && ask === 'tgt', 'say-somewhere', ask === 'tgt'),
                        gold:{text:String(gold ?? '')}
                    }),
                    canAmount = complete && !pre && !!q && most >= 2, hole = complete && !!holeAt(plan.ref),
                    // (Too few to fetch a coin: not sold, see Trade.playerSell)
                    problem = plan?.problem ? why(plan.problem, info.item) : plan && how === 'sell' && gold < 1 ? why('worthless', info.item) : '';
                return {
                    parts, text:textOf(parts), ask:askOf(a), complete, problem, cost:complete ? cost(plan.cost) : '', most, ml:n, canAmount, count:true,
                    // (Into a hole, it's gone: not till it's said to)
                    asks:(canAmount || hole && !pre) && !plan.problem, note:hole && !problem ? i18n('rag-note-hole') : ''
                };
            },
            
            // ---- Treat (Maynard, 12-19: First Aid, see SkillUses.js, as a verb: something
            // that treats, a bandage, to a piece, yourself or one of yours next to you, the
            // wound chosen in the sentence, the worst first) ----
            
            /*  The kind of what the thing key names is, if it's something p carries that
                treats (a bandage's 'bandage'), and p can treat a wound (see SkillUses.canBind),
                else null. */
            treatKindOf = key => {
                const info = infoAt(key);
                return info?.mine && game.itemKind(info.item).treat && game.canBind(p) ? info.item.kind : null;
            },
            
            /*  The piece the place key names is, to treat: p ('holder:piece', what it
                carries), or a piece of yours next to it ('holder:party:<id>'); else null. */
            treatPiece = key => key === 'holder:piece' ? p : partyAt(key),
            
            /*  Piece q's wounds what's of kind could treat (any kind p carries, if none's
                given), the worst first: critical ones, then the most HP. */
            woundsFor = (q, kind = null) => (kind ? game.treatable(q, kind, p) : game.treatKinds(p).flatMap(k => game.treatable(q, k, p)))
                .filter((w, i, all) => all.findIndex(x => x.id === w.id) === i)
                .sort((a, b) => Number(!!b.isCrit) - Number(!!a.isCrit) || b.amount - a.amount),
            
            /*  Who could be treated with it (p, a piece of yours), or what could treat them. */
            treatEnds = act => {
                const ask = askOf(act), map = new Map(),
                    add = (key, q, kind) => {
                        const ok = game.canTreat(p, q, kind);
                        map.set(key, {ok, text:ok ? '' : why('ap'), label:i18n('btn-end-treat-' + ask)});
                    };
                if (ask === 'tgt') {
                    const kind = treatKindOf(act.src);
                    for (const key of ['holder:piece', ...[...snap.holders.values()].filter(h => h.party).map(h => 'holder:' + h.ref)]) {
                        const q = treatPiece(key);
                        if (q && game.treatable(q, kind, p).length) add(key, q, kind);
                    }
                } else {
                    const q = treatPiece(act.tgt), seen = new Set();
                    for (const info of snap.items.values()) {
                        const kind = treatKindOf('item:' + info.id);
                        if (!kind || seen.has(kind) || !q || !game.treatable(q, kind, p).length) continue;
                        seen.add(kind);
                        add('item:' + info.id, q, kind);
                    }
                }
                return {role:ask, map};
            },
            
            /*  Treat… on what treats (off, if no one round it has a wound it treats), and on
                yourself (Carrying) or a piece of yours (its heading), if it has a wound
                something you carry treats. */
            treatStarts = key => {
                if (opts.viewOnly) return [];
                const kind = treatKindOf(key), q = kind ? null : treatPiece(key), out = [];
                if (kind) {
                    out.push({
                        verb:'treat', role:'src', key, label:i18n('btn-verb-treat-src'), tip:i18n('tip-verb-treat-src', game.itemName(infoAt(key).item)),
                        problem:treatEnds({verb:'treat', src:key, tgt:null}).map.size ? '' : i18n('inv-why-treat-none')
                    });
                } else if (q && woundsFor(q).length) {
                    out.push({
                        verb:'treat', role:'tgt', key, label:i18n('btn-verb-treat-tgt'),
                        tip:i18n(q === p ? 'tip-verb-treat-tgt-you' : 'tip-verb-treat-tgt', logName(game.whoOf(q), false)),
                        problem:game.canTreat(p, q) ? '' : why('ap')
                    });
                }
                return out;
            },
            
            /*  "Treat Ana's cut, 4.5 HP, with your bandage."; with ml, the id of the wound to
                treat (the worst, if not chosen), choices (the others it could be: {value, text,
                on}), and note (how likely it is to heal it, and by how much); asks (its wound to
                be chosen, there being more than one, so it waits for Do it). */
            treatSay = (act, pre) => {
                const ask = askOf(act), a = pre && ask ? {...act, [ask]:pre, ml:null} : act,
                    kind = a.src ? treatKindOf(a.src) : null, q = a.tgt ? treatPiece(a.tgt) : null;
                if ((a.src && !kind) || (a.tgt && !q)) return null;
                const wounds = q ? woundsFor(q, kind) : [], w = wounds.find(x => x.id === a.ml) ?? wounds[0] ?? null,
                    complete = !!kind && !!w,
                    parts = partsOf(i18n(a.tgt ? 'say-treat' : 'say-treat-open'), {
                        tgt:slotOf('tgt', !q ? null : q === p ? i18n('say-treat-your') : i18n('say-treat-whose', logName(game.whoOf(q), false)),
                            !!pre && ask === 'tgt', 'say-someone', ask === 'tgt'),
                        amt:{slot:'amt', filled:true, pre:!!pre, text:w ? pkg.woundText(w) : i18n('say-treat-wound')},
                        src:slotOf('src', a.src ? phrase(a.src, 'src') : null, !!pre && ask === 'src', 'say-something', ask === 'src')
                    }),
                    problem = complete && !game.canTreat(p, q, kind, w.id) ? why(game.canAfford(p, game.treatCost(p)) ? 'treat' : 'ap') : '',
                    [min, max] = complete ? game.treatHeal(p, kind, w.type) : [0, 0],
                    canAmount = complete && !pre && wounds.length > 1;
                return {
                    parts, text:textOf(parts), ask:askOf(a), complete, problem, cost:complete ? cost(game.treatCost(p)) : '', most:0, ml:w?.id ?? null,
                    canAmount, asks:canAmount && !problem,
                    choices:canAmount ? wounds.map(x => ({value:x.id, text:pkg.woundText(x), on:x === w})) : null,
                    note:!complete || problem ? '' : game.bindShare(p) !== null ? i18n('say-bind', min, max) : i18n('say-treat-odds', game.treatOdds(p, w).chance, min, max)
                };
            },
            treatRun = act => {
                const q = treatPiece(act.tgt), kind = treatKindOf(act.src), wounds = q && kind ? woundsFor(q, kind) : [],
                    w = wounds.find(x => x.id === act.ml) ?? wounds[0];
                return did(!!w && game.playerTreat(p, q, kind, w.id));
            },
            
            // ---- Pray (Maynard, 12-22: an altar's, as the piece menu's: see Prayer.js) ----
            
            /*  The altar the key names ('use:x,y') p can pray at, or null. */
            altarAt = key => {
                const h = key?.startsWith('use:') ? hexOf(key) : null, f = h ? game.fixtureAt(h.x, h.y) : null;
                return game.isAltar(f) && game.inReach(p, h.x, h.y) ? f : null;
            },
            
            /*  Pray… on an altar. */
            prayStarts = key => !opts.viewOnly && altarAt(key) ? [{
                verb:'pray', role:'src', key, label:i18n('btn-pray'),
                tip:i18n('tip-pray', pkg.formatAp(game.prayCost(p)), game.gameMap.rules.prayFocusTurns),
                problem:game.canPray(p) ? '' : why('ap')
            }] : [],
            
            /*  Who could be prayed to ('god:<id>', the altars' by p first: see
                Prayer.prayGods). */
            prayEnds = () => ({
                role:'tgt',
                map:new Map(game.prayGods(p).map(id => ['god:' + id, {
                    ok:game.canPray(p), text:game.canPray(p) ? '' : why('ap'), label:pkg.gods.get(id).name, tip:pkg.prayTip(p, id)
                }]))
            }),
            
            /*  "Pray to Charthex.": the altar's god, to begin with (see implied), or another,
                chosen; asks (it waits for Do it, so who can be changed). */
            praySay = (act, pre) => {
                const a = pre ? {...act, tgt:pre} : act, god = a.tgt ? pkg.gods.get(a.tgt.slice(4)) : null;
                if (!altarAt(a.src) || (a.tgt && !god)) return null;
                const parts = partsOf(i18n('say-pray'), {tgt:slotOf('tgt', god?.name ?? null, !!pre, 'say-someone', true)});
                return {
                    parts, text:textOf(parts), ask:god ? null : 'tgt', complete:!!god, problem:god && !game.canPray(p) ? why('ap') : '',
                    cost:god ? cost(game.prayCost(p)) : '', most:0, ml:0, asks:!!god && !pre && game.canPray(p)
                };
            },
            
            // ---- Set up a ladder (Maynard, 12-31: "It should be possible to setup and take the
            // ladder from the inventory screen"; see Ladders.js, as the piece menu's. Taking it
            // down is a Use: see RagdollControl's uses) ----
            
            /*  The ladder the key names, something p carries or can get at, or null. */
            ladderAt = key => {
                const it = infoAt(key)?.item;
                return it && game.itemKind(it).ladder ? it : null;
            },
            
            /*  Where the ladder p holds goes, on the hex the key names ('hex:<dir>': see
                Ladders.ladderTargets), or null. */
            ladderTo = key => {
                const h = key?.startsWith('hex:') ? snap.hexes.find(q => q.dir === +key.slice(4)) : null;
                return h ? game.ladderTargets(p, true).find(t => t.x === h.x && t.y === h.y) ?? null : null;
            },
            
            /*  Whether t (see ladderTo) is down from p, where the ladder would be let down to. */
            ladderDown = t => t.at.x === t.x && t.at.y === t.y,
            
            /*  Set up…; off, saying why, if it's not in p's hand, or there's nowhere for it. */
            ladderStarts = key => {
                const it = opts.viewOnly || infoAt(key)?.actions.buy != null ? null : ladderAt(key);
                return it ? [{
                    verb:'ladder', role:'src', key, label:i18n('btn-verb-ladder-src'), tip:i18n('tip-ladder'), problem:why(game.ladderProblem(p, it))
                }] : [];
            },
            
            /*  Where it could go: the hexes round p. */
            ladderEnds = () => ({
                role:'tgt',
                map:new Map(snap.hexes.map(h => ['hex:' + h.dir, ladderTo('hex:' + h.dir)]).filter(([, t]) => t).map(([key, t]) => [key, {
                    ok:game.canSetLadder(p), text:game.canSetLadder(p) ? '' : why('ap'), label:i18n(ladderDown(t) ? 'btn-end-ladder-down' : 'btn-end-ladder'),
                    tip:pkg.ladderText(p, t)
                }]))
            }),
            
            /*  "Lean the ladder in your right hand on the wall east of you." */
            ladderSay = (act, pre) => {
                const a = pre ? {...act, tgt:pre} : act, it = ladderAt(a.src), t = it && a.tgt ? ladderTo(a.tgt) : null;
                if (!it || game.ladderProblem(p, it) || (a.tgt && !t)) return null;
                const down = !!t && ladderDown(t), parts = partsOf(i18n(down ? 'say-ladder-down' : 'say-ladder'), {
                    src:slotOf('src', phrase(a.src, 'src')),
                    tgt:slotOf('tgt', t ? i18n(down ? 'say-ground' : 'say-wall', ofYou(+a.tgt.slice(4))) : null, !!pre, 'say-something', true)
                });
                return {
                    parts, text:textOf(parts), ask:t ? null : 'tgt', complete:!!t, problem:'', cost:t ? cost(game.actionCost(p)) : '', most:0, ml:0,
                    note:t ? pkg.ladderText(p, t) : ''
                };
            },
            ladderRun = act => {
                const t = ladderTo(act.tgt);
                return did(!!t && game.playerSetLadder(p, t.x, t.y));
            };
        
        return {
            put:{starts:putStarts, ends:putEnds, say:putSay, run:act => dropAt(+act.src.slice(5), act.tgt, act.ml ?? undefined).done},
            treat:{starts:treatStarts, ends:treatEnds, say:treatSay, run:treatRun},
            pray:{
                starts:prayStarts, ends:prayEnds, say:praySay, run:act => did(game.playerPray(p, act.tgt.slice(4))),
                // (The altar's god, to begin with)
                implied:act => ({...act, tgt:'god:' + altarAt(act.src)?.god})
            },
            ladder:{starts:ladderStarts, ends:ladderEnds, say:ladderSay, run:ladderRun}
        };
    };
})(hc);
