/*  Where things go in the Inventory (split out of RagdollControl.js): what dragging, or putting, one of
    piece p's things, or one in its reach, somewhere would do, for how many action points, or
    why it can't; and doing it.
    
    pkg.ragdollPlans(ctx, words): ctx, {p, snap (what there is to show: see RagdollSnapshot.js),
    why, cost, did (see RagdollControl)}; words, ragdollWords'. A thing's its info (see
    RagdollSnapshot's infoOf); where it goes, a target's key (see planFor). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:{game}, capitalize:cap} = pkg;
    
    pkg.ragdollPlans = ({p, snap, why, cost, did}, {phrase}) => {
        const
            /*  The name of the hole whose ground is ref, if it's one, or null. */
            holeAt = ref => snap.hexes.find(h => h.ground === ref)?.hole ?? null,
            
            /*  Where the holder ref names is, in words, as somewhere to put something: "in
                the backpack", "on the ground here", "on the ground (east)" (not a piece of
                yours: see moveTo). */
            placeName = ref => {
                const holder = snap.holders.get(ref);
                return typeof ref === 'number' ? i18n('rag-place-in', snap.items.get(ref)?.name ?? '') :
                    ref === 'ground' ? i18n('rag-place-here') :
                    ref.startsWith('near:') ? i18n(holeAt(ref) ? 'rag-place-hole' : 'rag-place-ground', snap.hexes.find(h => h.ground === ref)?.label ?? '', holeAt(ref)) :
                    i18n('rag-place-in', (holder?.title ?? '').replace(/^./, c => c.toLowerCase()));
            },
            
            /*  What dragging the thing info is (see infoOf) into the holder ref names would
                do (ref: 'ground', 'near:x,y', a fixture's, a piece of yours', or a
                container's id): {problem (see Reach.js and Equipment.js), cost, text(name)
                (what it would do to what's named name, in words), notes ([] here),
                run(count) (does it: no more than count of a stack, if given; returns whether
                it did), action (for how many: 'drop' or 'transfer', if it asks), ref, how
                (what it is, for its sentence, Maynard, 12-19, see the verbs' put: 'off',
                'offGive', 'drop', 'give', 'put')}. What p wears comes off for it, and what it
                holds is let go of. */
            moveTo = (info, ref) => {
                const {id} = info,
                    // (To a piece of yours, given: Maynard, 12-26, said so)
                    to = typeof ref === 'string' && ref.startsWith('party:') ? snap.holders.get(ref)?.name ?? '' : null;
                let plan;
                if (info.worn) {
                    plan = {
                        problem:game.takeOffProblem(p, id, ref), cost:game.takeOffCost(p, id, ref), how:to === null ? 'off' : 'offGive',
                        text:name => to === null ? i18n('rag-to-off', name, placeName(ref)) : i18n('rag-to-off-give', name, to), run:() => game.playerTakeOff(p, id, ref)
                    };
                } else if (ref === 'ground' && info.mine) {
                    plan = {
                        problem:game.dropProblem(p, id), cost:game.dropCost(p), text:name => i18n('rag-to-drop', name),
                        run:n => game.playerDrop(p, id, n), action:'drop', how:'drop'
                    };
                } else {
                    plan = {
                        problem:game.transferProblem(p, id, ref), cost:game.transferCost(p),
                        text:name => to === null ? i18n('rag-to-put', name, placeName(ref)) : i18n('rag-to-give', name, to),
                        run:n => game.playerTransfer(p, id, ref, n), action:'transfer', how:to === null ? 'put' : 'give'
                    };
                }
                return {notes:holeAt(ref) ? [i18n('rag-note-hole')] : [], ref, ...plan};
            },
            
            /*  What equipping the thing info is into the slot ref (see
                Equipment.equipPlan) would do, as moveTo's: with notes, saying where what
                comes off for it goes (Maynard, 12-15: over to where else it can be worn,
                put away, or dropped). What's in a shop is bought and equipped at once
                (Maynard, 12-16: see Trade's buyEquipProblem), how many of a stack asked. */
            equipTo = (info, ref) => {
                const {id, item:it} = info, buying = info.actions.buy != null,
                    problem = buying ? game.buyEquipProblem(p, id, ref) : game.equipAtProblem(p, id, ref),
                    plan = problem && problem !== 'ap' ? null : game.equipPlan(p, it, ref),
                    where = plan ? game.slotLabel({kind:it.kind, at:plan.slots.map(s => s.ref)}) : '',
                    avoid = new Set(plan?.slots.map(s => s.ref) ?? []);
                return {
                    problem, ref, ...buying ? {
                        cost:game.buyEquipCost(p, id), run:n => game.playerBuyEquip(p, id, ref, n), action:'buyEquip',
                        how:plan?.hold ? 'buyHold' : 'buyEquip',
                        text:name => i18n(plan?.hold ? 'rag-to-buy-hold' : 'rag-to-buy-equip', name, where, info.price)
                    } : {
                        cost:game.equipAtCost(p, id), run:() => game.playerEquipAt(p, id, ref), how:plan?.hold ? 'hold' : 'equip',
                        text:name => i18n(plan?.hold ? 'rag-to-hold' : 'rag-to-equip', name, where)
                    },
                    notes:(plan?.off ?? []).map(x => {
                        const over = game.moveOverFor(p, x, avoid), name = cap(game.itemLabel(x));
                        return over ? i18n('rag-off-over', name, game.slotLabel({kind:x.kind, at:over.map(s => s.ref)})) :
                            game.stowCount(p, x, {hands:true, avoid, leaving:it}) >= x.count ? i18n('rag-off-away', name) :
                            i18n('rag-off-drop', name);
                    })
                };
            },
            
            /*  What dropping the thing info is on the box for the slot ref would do (as
                moveTo's): into what's there, if that holds things and it fits (Maynard,
                12-15: a container fills by default), else equipped there, in its place;
                if neither, why it doesn't fit in it. */
            slotPlan = (info, ref, replace = false) => {
                const there = snap.items.get(snap.doll.use.get(ref));
                // (What's in a shop is only equipped there: bought, see equipTo. With replace,
                // one thing, not a stack, is equipped there in place of what's there: Maynard,
                // 12-16, Shift as it's dropped)
                if (there && there.id !== info.id && there.stores && info.actions.buy == null && !(replace && !info.stack)) {
                    const into = moveTo(info, there.id);
                    if (!into.problem) {
                        // (Saying Shift would equip it there instead, if it would)
                        if (!info.stack && !equipTo(info, ref).problem) into.hint = i18n('rag-shift-replace', there.name);
                        return into;
                    }
                    const equip = equipTo(info, ref);
                    return equip.problem ? into : equip;
                }
                return equipTo(info, ref);
            },
            
            /*  What dropping the thing info is on what p carries (Maynard, 12-16: its list,
                Carrying) would do, as moveTo's: what's in a shop, buy it (as Buy does: see
                Trade.js); what's anywhere else round it, take it (as Take does); what it
                wears or holds, put it away (as Unequip or Put away do: Maynard, 12-16); or
                null, for what it has put away already. */
            carryPlan = info => {
                const {id} = info;
                return info.actions.buy != null ? {
                    problem:game.buyProblem(p, id), cost:game.takeCost(p), notes:[], ref:'piece', action:'buy', how:'buy',
                    text:name => i18n('rag-to-buy', name, info.price), run:n => game.playerBuy(p, id, n)
                } : info.mine ? (info.item.equipped ? {
                    problem:game.equipProblem(p, id, true), cost:game.equipCostOf(p, info.item), notes:[], ref:'piece', how:'stow',
                    text:name => i18n(info.held ? 'rag-to-stow' : 'rag-to-unequip', name), run:() => game.playerEquip(p, id, true)
                } : null) : {
                    problem:game.takeProblem(p, id), cost:game.takeCost(p), notes:game.diveItem(p, id) ? [i18n('tip-dive', game.diveChance(p))] : [], ref:'piece', action:'take', how:'take',
                    text:name => i18n('rag-to-take', name), run:n => game.playerTake(p, id, n)
                };
            },
            
            /*  What dropping the thing info is on the shop ref names would do, as moveTo's
                (Maynard, 12-19: sell it, as Sell does, there, see Trade.js; a shop that buys
                it, the one Sell sells to), or null. */
            sellPlan = (info, ref) => {
                const {id} = info;
                return info.mine && info.actions.sell != null && game.shopFor(p, info.item)?.ref === ref ? {
                    problem:game.sellProblem(p, id), cost:game.transferCost(p), notes:[], ref, action:'sell', how:'sell',
                    text:name => i18n('rag-to-sell', name, info.price), run:n => game.playerSell(p, id, n)
                } : null;
            },
            
            /*  What dropping the thing info is on the stack onto (its id) would do, as
                moveTo's (Maynard, 12-20: the two combined, as many as that has room for, see
                Reach.playerStack): for another of its kind, not a container, not equipped,
                not in a shop; else null. (Of a kind, but not to stack, soaked or going off
                sooner, or full: why not.) */
            stackPlan = (info, onto) => {
                const {id} = info, there = snap.items.get(onto);
                return there && there.id !== id && there.kind === info.kind && there.stackable && !there.stores && !there.item.equipped &&
                    !snap.holders.get(there.top)?.shop ? {
                        problem:game.stackProblem(p, id, onto), cost:game.stackCost(p, id, onto), notes:[], ref:onto, action:'stack',
                        how:'stack', text:name => i18n('rag-to-stack', name, phrase('item:' + onto, 'tgt')),
                        run:n => game.playerStack(p, id, onto, n)
                    } : null;
            },
            
            /*  What dropping the thing info is on the target key names would do (see
                Ragdoll: 'slot:<ref>', a box; 'hex:<dir>', a hex's ground; 'item:<id>',
                a container, or a stack of its kind (Maynard, 12-20: see stackPlan);
                'holder:<ref>', a chest, a shop (to sell it: Maynard, 12-19) or a
                piece of yours; 'holder:piece', what p carries, see carryPlan), as moveTo's;
                or null if there's nothing there. What's in a shop goes only to what p
                carries, bought, or onto a box, bought and equipped (Maynard, 12-16: see
                equipTo). */
            planFor = (info, key, replace = false) => {
                const i = key.indexOf(':'), type = i < 0 ? key : key.slice(0, i), v = key.slice(i + 1);
                let plan = null;
                if (key === 'holder:piece') {
                    plan = carryPlan(info);
                } else if (type === 'holder' && snap.holders.get(v)?.shop) {
                    plan = sellPlan(info, v);
                } else if (info.actions.buy != null && type !== 'slot') {
                    plan = null;
                } else if (type === 'slot') {
                    plan = slotPlan(info, v, replace);
                } else if (type === 'hex') {
                    const ground = snap.hexes.find(h => h.dir === +v)?.ground;
                    plan = ground ? moveTo(info, ground) : null;
                } else if (type === 'item') {
                    plan = snap.items.get(+v)?.stores ? moveTo(info, +v) : stackPlan(info, +v);
                } else if (type === 'holder') {
                    plan = moveTo(info, v);
                }
                return plan;
            },
            
            /*  A plan's feedback, for the thing info is: {ok, warn (something comes off for
                it), text (what it would do, and for how many points: its tooltip; what Shift
                would do instead, if it says)}. */
            feedback = (info, plan) => plan.problem ? {ok:false, warn:false, text:why(plan.problem, info.item)} : {
                ok:true, warn:plan.notes.length > 0,
                text:[i18n('rag-tip', plan.text(info.name), cost(plan.cost)), ...plan.notes, plan.hint ?? ''].join(' ').trim()
            },
            
            /*  Every place there is to put something (see planFor's keys): what p carries,
                each box, each hex's ground, each container, each stack (Maynard, 12-20: to
                put more of its kind with, see stackPlan), and each chest, shop (to sell to)
                and piece of yours round it. */
            putPlaces = () => {
                const out = ['holder:piece'];
                for (const r of snap.doll.regions) if (!r.lost) for (const b of r.boxes) out.push('slot:' + b.ref);
                for (const b of snap.doll.added) out.push('slot:' + b.ref);
                for (const h of snap.hexes) if (h.ground) out.push('hex:' + h.dir);
                for (const [ref, holder] of snap.holders) {
                    // (Not what's in a shop's stock: what holds things there's for sale)
                    if (typeof ref === 'number' ? snap.items.get(ref)?.stores && !snap.holders.get(snap.items.get(ref).top)?.shop :
                        holder.shop || holder.place &&
                        (ref.startsWith('fixture:') || ref.startsWith('party:'))) {
                        out.push(typeof ref === 'number' ? 'item:' + ref : 'holder:' + ref);
                    }
                }
                for (const [id, info] of snap.items) {
                    if (info.stackable && !info.stores && !info.item.equipped && !snap.holders.get(info.top)?.shop) out.push('item:' + id);
                }
                return out;
            },
            
            /*  The piece of yours next to p the place key names is ('holder:party:<id>'), or null. */
            partyAt = key => key?.startsWith('holder:party:') ? game.reachHolders(p).find(t => t.ref === key.slice(7))?.holder ?? null : null,
            
            /*  What kind of place key names is (see putPlaces): 'piece', 'slot', 'hex',
                'item' (a container), 'stack' (Maynard, 12-20: see stackPlan), 'shop', 'party',
                'holder' (a chest); or null if it isn't there. */
            placeKind = key => {
                const i = key.indexOf(':'), type = key.slice(0, i), v = key.slice(i + 1),
                    holder = type === 'holder' ? snap.holders.get(v) : null;
                return key === 'holder:piece' ? (snap.holders.has('piece') ? 'piece' : null) :
                    type === 'slot' ? (snap.doll.regions.some(r => !r.lost && r.boxes.some(b => b.ref === v)) ||
                        snap.doll.added.some(b => b.ref === v) ? 'slot' : null) :
                    type === 'hex' ? (snap.hexes.find(h => h.dir === +v)?.ground ? 'hex' : null) :
                    type === 'item' ? (snap.items.get(+v)?.stores ? 'item' : snap.items.get(+v)?.stackable ? 'stack' : null) :
                    !holder ? null : holder.shop ? 'shop' : holder.party ? 'party' :
                    v.startsWith('fixture:') && holder.place ? 'holder' : null;
            },
            
            /*  Drops the thing id on the target key names (see planFor), no more than count
                of a stack, if given (with replace, one thing on a box in place of what's
                there: see slotPlan): {done (whether it did), text (what it did, or why it
                couldn't, in words)}. */
            dropAt = (id, key, count, replace = false) => {
                const info = snap.items.get(id), plan = info ? planFor(info, key, replace) : null;
                if (!plan) return {done:false, text:''};
                if (plan.problem) return {done:false, text:why(plan.problem, info.item)};
                // (Of a stack, how many go: no more than count, nor than fit)
                const fits = plan.action === 'stack' ? game.stackCount(p, id, plan.ref)?.fits :
                        plan.action ? game.moveCount(p, id, plan.ref)?.fits : null,
                    text = plan.text(game.itemLabel(info.item, Math.min(count ?? Infinity, fits ?? info.item.count))),
                    done = did(plan.run(count));
                return {done, text:done ? [text + '.', ...plan.notes].join(' ') : ''};
            };
        
        return {holeAt, planFor, feedback, putPlaces, partyAt, placeKind, dropAt};
    };
})(hc);
