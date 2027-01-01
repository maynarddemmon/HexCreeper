/*  The Inventory's workings, for your piece p:
    what it shows (what p carries, what's on the ground under it and next to it, what's
    in the containers it can get at, the shops it can trade with, and the streams and
    pools it can drink from: see Items.js, Trade.js), each thing's actions and why it
    can't do one, their tooltips, and doing them (see Ragdoll.js for how it's shown,
    and RagdollControl for the rest of what it goes by: Maynard, 12-16, the Ragdoll is
    the Inventory now, the list it took the place of gone; 12-18, a page of the
    character sheet's, its Inventory tab).
    
    pkg.InventoryControl(deps) makes one, for the App: deps are endTurn() (Space, on the page)
    and afterTurn() (after an action: GameView.afterTurn). It gives options(p, host, at), what
    the sheet's Inventory opens with (see Ragdoll's open), and viewOptions(q), the same only to
    see, for a character being created. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {
            view:V, formatAp, formatWeight, formatVolume, ITEM_GOLD,
            statusText:{encumbranceShown}, logText:{logName}
        } = pkg,
        {game} = V;
    
    pkg.InventoryControl = ({endTurn, afterTurn}) => {
        const
            /*  What the Inventory shows of your piece p, and does (see Ragdoll's open, opts),
                in host (the character sheet: {hide(), refresh()}, of its Inventory), and
                shared: what RagdollControl goes by. viewOnly: only to see what p carries
                (a character being created: no actions, none of what's round it). */
            optionsFor = (p, host, viewOnly = false) => {
                // (What item needs of p's stats that it hasn't, in words: see Equipment.statMisfit)
                const misfit = it => game.misfitText(p, it),
                    why = (problem, it) => problem === 'stats' ? i18n('inv-why-stats', game.misfitText(p, it, true)) :
                        problem ? i18n('inv-why-' + problem) : '',
                    // After an action or a turn: it closes if the game's over or p is gone.
                    afterAction = () => {
                        if (game.over || !game.pieces.has(p.id)) {
                            host.hide();
                        } else {
                            host.refresh();
                        }
                    },
                    // Whose hide item it is, for what it's made into (see Crafts.craftHide): an id, or
                    // null for plain leather, or undefined if it couldn't be of any
                    ownHide = it => it && game.takesHide(it) ? it.hide ?? null : undefined,
                    // A category, in words (its id, if there are none), or '' for none
                    typeName = c => {
                        const key = 'cat-' + c, text = c ? i18n(key) : '';
                        return text === key ? c : text;
                    },
                    // What p could fashion of item it, which it carries (Maynard, 12-27: see Crafts.js)
                    craftsOf = it => game.craftsWith(p, it.kind).map(craft => {
                        const hide = game.craftHide(p, craft, ownHide(it)), {from, into} = game.craftLabels(craft, hide),
                            problem = game.craftProblem(p, craft.id, hide),
                            // (On a Feyrugda's card, what else the best takes; on a hide's, so many
                            // of these, its name being long)
                            rest = Object.fromEntries(Object.entries(craft.from).filter(([k]) => !(craft.best || hide) || k !== it.kind)),
                            needs = [
                                hide && craft.from[it.kind] ? i18n('rag-craft-these', craft.from[it.kind]) : null,
                                Object.keys(rest).length ? game.craftLabels({...craft, from:rest}, hide).from : null
                            ].filter(Boolean).join(', ');
                        return {
                            id:craft.id, name:into, refines:craft.refines, tans:craft.tans, needs, short:hide ? game.bareName(craft.into[0].kind) : into,
                            chance:game.checkChance(p, game.craftSkill(p, craft), craft.difficulty),
                            problem:problem === 'short' ? i18n('inv-why-short', from) :
                                problem === 'place' ? i18n('inv-why-place', pkg.fixtures.get(craft.workshop)?.name ?? craft.workshop) : why(problem)
                        };
                    }),
                    // The rows for what holder holds (and what's in each, as its rows), as
                    // Items.inventoryOrder has them; an action's problem, or null when it isn't
                    // offered.
                    // (party: what another piece of yours carries, which stays its own:
                    // nothing of it equipped or unequipped)
                    // (What's in the parts of a thing that hold things is shown as in it,
                    // together: a pair of breeches', in its pockets, Maynard, 12-15; and its
                    // other parts not at all)
                    rows = (holder, carried, party = false) => game.inventoryOrder(holder).flatMap(({item:it}) =>
                        game.itemKind(it).innate ? (game.itemKind(it).inventory ? rows(it, carried, party) : []) :
                            [row(holder, it, carried, party)]),
                    row = (holder, it, carried, party) => {
                        const kind = game.itemKind(it),
                            category = kind.category ?? '',
                            weight = carried && !party ? game.carriedWeight(p, it) : game.itemWeight(it),
                            // (As it counts where it is: a sack in a pack, packed only once)
                            volume = game.itemVolume(it, game.packsItems(holder)),
                            // (What it only holds, to carry it: Maynard, 12-15, see Equipment.stow)
                            held = !!it.held,
                            worn = !!it.equipped && !held,
                            // (What's in a container, against its limits; where it has no limit,
                            // its own weight or volume, with what's in it)
                            holds = !!kind.inventory || game.holdingParts(it).length > 0,
                            inside = holds ? totals(it, true) : null,
                            limits = holds ? game.holdingLimits(it).limits : {},
                            insideWeight = limits.weight < Infinity,
                            insideVolume = limits.volume < Infinity,
                            name = game.itemLabel(it),
                            // (What's worn on a corpse has to be unequipped before it goes anywhere.)
                            onCorpse = it.equipped && holder !== p && !party,
                            // (A fluid can't be taken or dropped: it's poured from one flask to
                            // another.)
                            // (Nor is what's worn dropped, or transferred, below: it's unequipped
                            // first; what's in a hand is let go of.)
                            // (Viewing only, none)
                            actions = kind.fluid || viewOnly ? {} :
                                carried ? (worn && !game.inHand(it) ? {} : {drop:why(game.dropProblem(p, it.id))}) :
                                {take:why(game.takeProblem(p, it.id))},
                            // (Anything can be held, Maynard, 12-15: what goes nowhere else only that)
                            slot = !kind.innate && !kind.fluid && (carried || !!kind.role),
                            holdOnly = !kind.role;
                        // (Filling and pouring out what holds fluids, soaking and wringing out a
                        // rag, and drinking from either, aren't here: Maynard, 12-19, they're
                        // verbs, begun from either end; see Verbs.js, and RagdollControl's verbs)
                        // What wears that it carries, worn, can be repaired (see Repair.js), if it
                        // can use the skill for it (Maynard, 12-20: not offered untrained).
                        if (carried && !party && !viewOnly && game.isDurable(it) && game.durabilityOf(it) < pkg.durability.WHOLE &&
                            game.canUseSkill(p, game.repairSkillOf(it))) {
                            actions.repair = why(game.repairProblem(p, it.id));
                        }
                        // (A lamp it wears or holds, or on the ground, turned off or on: Maynard,
                        // 12-26, see Lamps.js)
                        if (!party && !viewOnly && game.lampAt(p, it.id)) actions.lamp = why(game.lampProblem(p, it.id));
                        // (Eating and drinking aren't here either: Maynard, 12-19, they're verbs,
                        // done to the piece itself, at once)
                        // What it carries can be equipped (or unequipped), wherever it is (in a
                        // pack, held), and what's worn on a corpse, unequipped.
                        if (slot && !party && !viewOnly && (carried || onCorpse)) {
                            actions.equip = why(game.equipProblem(p, it.id, game.isOn(it)), it);
                        }
                        // A stack it carries can be flagged to auto-collect (see Collect.js).
                        if (carried && !party && !viewOnly && game.canAutocollect(it)) {
                            actions.collect = why(game.over ? 'over' : '');
                        }
                        // What it carries that goes on collecting a kind it's out of can stop.
                        if (carried && !party && !viewOnly && game.kindsCollected(it).length) {
                            actions.uncollect = why(game.over ? 'over' : '');
                        }
                        // (What it would dive for can only be taken: see Swimming.diveItem)
                        const dives = !carried && !party && !viewOnly && !!game.diveItem(p, it.id);
                        if (!worn && !viewOnly && !dives) {
                            actions.transfer = why(
                                game.over ? 'over' : game.canAfford(p, game.transferCost(p)) ? '' : 'ap'
                            );
                        }
                        // All that's in one that isn't yours, a corpse or a sack, at once (see
                        // Reach.playerTakeAll).
                        if (!carried && !party && !viewOnly && !dives && game.takeAllFrom(it).length) {
                            actions.takeAll = why(game.takeAllProblem(p, it.id));
                        }
                        // What it carries that a shop it can trade with buys can be sold (see
                        // Trade.js), for what all of it fetches.
                        const sells = carried && !party && !worn && !kind.fluid && !viewOnly && !!game.shopFor(p, it);
                        if (sells) actions.sell = why(game.sellProblem(p, it.id));
                        return {
                            // (Its icon before its name: Maynard, 12-16, its type, which is its
                            // tooltip)
                            id:it.id, item:it, name, type:typeName(category), icon:game.inventoryIcon(it), stack:it.count > 1,
                            weight, volume, count:inside?.count ?? null,
                            // (What it carries that its stats are outside what it requires: in red;
                            // past its hard limits, worn, weighing more, or a weapon, of no use: see
                            // Items.isHardMisfit)
                            misfit:carried && !party && game.isWornMisfit(p, it) ?
                                i18n('tip-misfit-hard', game.misfitText(p, it, true), game.gameMap.rules.misfitWeight) :
                                carried && !party && game.isUnusable(p, it) ?
                                i18n('tip-misfit-unusable', game.misfitText(p, it, true)) :
                                carried && !party && game.statMisfit(p, it).length ? i18n('tip-misfit', misfit(it)) : null,
                            weightText:insideWeight ? inside.weight : formatWeight(weight),
                            volumeText:insideVolume ? inside.volume : formatVolume(volume),
                            weightTip:insideWeight ? i18n('tip-inv-inside', formatWeight(game.itemWeight(it))) : '',
                            volumeTip:insideVolume ? i18n('tip-inv-inside', formatVolume(volume)) : '',
                            label:held ? i18n('item-held', name, game.slotLabel(it)) :
                                it.equipped ? i18n('item-equipped', name, game.slotLabel(it)) : name,
                            container:!!kind.inventory || game.holdingParts(it).length > 0 ||
                                game.attachedTo(it).some(x => !game.itemKind(x).innate),
                            expanded:!!it.expanded, equipped:game.isOn(it), holdOnly,
                            autocollect:game.isCollecting(holder, it),
                            // (Worked out only for the card that's open: see RagdollList._actionsOf)
                            crafts:() => !carried || party || viewOnly ? [] : craftsOf(it),
                            // (The kinds it goes on auto-collecting with none in it, by name:
                            // see Collect.js)
                            collects:game.kindsCollected(it).map(id => ({id, name:pkg.items.get(id).plural})),
                            fluid:kind.fluid || !!kind.inventory?.fluids, actions,
                            // (What wears: how worn, for the name's tooltip; see Durability.js)
                            durability:game.durabilityOf(it),
                            // (A flask, to wring a rag out into; one with a liquid in it, to soak
                            // one in)
                            flask:!!kind.inventory?.fluids, liquid:!!game.liquidIn(it),
                            price:sells ? game.tradePrice(p, it, it.count, 'sell') : null,
                            rows:rows(it, carried, party)
                        };
                    },
                    // The rows for what shop holds, its stock (see Trade.js): each can only be
                    // bought (Buy), for what all of it costs; what's in it is in its label
                    // ("flask (250 mL of ale)"), not rows of its own: not its parts, but what's
                    // in them (Maynard, 12-16: not "breeches (pocket, pocket, pocket, pocket)")
                    // (But what it keeps from p: see Trade.stockFor)
                    stockRows = shop => rows({...shop, inventory:{items:game.stockFor(p, shop)}}, false).map(row => {
                        const it = shop.inventory.items.find(i => i.id === row.id),
                            inside = [...(it.inventory?.items ?? []).filter(i => !game.itemKind(i).innate),
                                ...game.holdingParts(it).flatMap(part => part.inventory?.items ?? [])]
                                .map(i => game.itemLabel(i)).join(', ');
                        return {
                            ...row, actions:{buy:why(game.buyProblem(p, it.id))}, container:false, rows:[],
                            label:inside ? i18n('inv-stock-holding', row.label, inside) : row.label,
                            price:game.tradePrice(p, it, it.count, 'buy')
                        };
                    }),
                    // A row for another piece of yours next to p (top: see Reach.reachHolders),
                    // what it carries under it (not below p, where things can only be put),
                    // its totals against its limits
                    memberRow = ({ref, holder:q, dir, down}) => {
                        const t = game.inventoryTotals(q), shown = totals(q, true),
                            name = where(logName(game.whoOf(q), true), dir, down);
                        return {
                            id:ref, name, label:name,
                            weight:t.weight, volume:t.volume, count:shown.count,
                            weightText:shown.weight, volumeText:shown.volume, weightTip:'', volumeTip:'',
                            container:true, expanded:q.expanded !== false, equipped:false, fluid:false, actions:{},
                            rows:down ? [] : rows(q, false, true)
                        };
                    },
                    // What holder holds, against its limits (but the ground's), in words
                    totals = (holder, limited) => {
                        const {totals:t, limits:l} = game.holdingLimits(holder),
                            // ("11.2/25 kg": the unit once, if they share it)
                            part = (used, limit, format) => {
                                if (!limited || limit === Infinity) return format(used);
                                const u = format(used), m = format(limit), unit = ' ' + m.split(' ').pop();
                                return (u.endsWith(unit) && m.includes(' ') ? u.slice(0, -unit.length) : u) + '/' + m;
                            };
                        return {
                            count:part(t.capacity, l.capacity, String), weight:part(t.weight, l.weight, formatWeight),
                            volume:part(t.volume, l.volume, formatVolume)
                        };
                    },
                    // Something named, where it is: "Chest (here)", "Stream (east)", "On the
                    // ground (east, below)" (too far down to reach: see Reach.reachHolders)
                    where = (name, dir, down = false) => dir < 0 ? i18n('inv-fixture-here', name) :
                        i18n(down ? 'inv-fixture-below' : 'inv-fixture-near', name, i18n('dir-' + dir)),
                    title = ({ref, holder, dir, down}) => ref === 'piece' ? i18n('inv-carried') :
                        ref === 'ground' ? i18n('inv-ground') :
                        ref.startsWith('near:') ? where(i18n('inv-ground'), dir, down) :
                        where(game.fixtureType(holder).name, dir, down),
                    // A stream or pool, part of its cell's section (see describe): something to
                    // drink, or fill a flask from, or soak a rag in; or a puddle too thin to
                    // fill from, only to drink; or a film too thin to drink from too, only to
                    // soak a rag in (shown when p has one: see Flasks.fluidAt): {ref, title, note
                    // (what it is, in words: "Stream. There's water here..."), shallow}
                    sourceOf = s => ({
                        ref:s.ref, title:where(s.name, s.dir),
                        note:['inv-source-named', s.name, i18n(s.film ? 'inv-source-film' : s.shallow ? 'inv-source-shallow' : 'inv-source',
                            game.liquidName(game.liquidOfShares(s.shares, 1)))],
                        shallow:!!s.shallow
                    }),
                    // What eating or drinking a dose of a kind (or a liquid) would do for p, in
                    // words ("thirst +25, HP +2.5", "mold poisoning 1", "acid burn 1–5", "HP +5
                    // (critical)", "disease 1–5 (critical, 35% to avoid)"), or that it does
                    // nothing (see Eating.consumeEffects: what heals, the most it does; what
                    // hurts, by damage type; each an amount, a range's ends, whether it's
                    // critical, and p's chance of its save: Maynard, 12-12, see Damage.isAmount)
                    consumeWords = kind => {
                        const {hurts, heals, ...rest} = game.consumeEffects(p, kind),
                            amounts = Object.values(pkg.isObj(heals) ? heals : {ALL:heals}).map(pkg.Damage.amountOf),
                            most = amounts.reduce((a, b) => b.max > a.max ? b : a, {min:0, max:0, crit:false}),
                            round = v => Number(v.toFixed(2)),
                            number = v => (v > 0 ? '+' : '') + round(v),
                            amount = ({min, max, crit, save}, sign = '') => {
                                const n = min < max ? `${sign}${round(min)}–${round(max)}` : sign + round(max),
                                    notes = [
                                        ...crit ? [i18n('consume-crit')] : [],
                                        ...save ? [i18n('consume-save', Math.round(game.saveChance(p, save)))] : []
                                    ];
                                return notes.length ? i18n('consume-notes', n, notes.join(', ')) : n;
                            },
                            words = [
                                ...Object.entries(rest).filter(([, v]) => v).map(([e, v]) => i18n('consume-' + e, number(v))),
                                ...most.max > 0 ? [i18n('consume-heals', amount(most, '+'))] : [],
                                ...Object.entries(hurts ?? {}).map(([t, v]) => [t, pkg.Damage.amountOf(v)]).filter(([, a]) => a.max > 0)
                                    .map(([t, a]) => i18n('consume-hurts', pkg.Damage.namesOf(t).wound, amount(a))),
                                // (What it may give, and what it cures: Maynard, 12-23, see
                                // Ailments.js)
                                ...game.dosesIn(kind, game.isLiquid(kind) ? game.liquidDose(kind) : kind.dose).flatMap(([k, doses]) => [
                                    ...game.infectChance(p, k) > 0 ? [i18n('consume-infects',
                                        Math.round(game.infectChance(p, k) * Math.min(1, doses)), pkg.effects.get(k.infects.effect).name.toLowerCase())] : [],
                                    ...k.cures.map(id => i18n('consume-cures', pkg.effects.get(id)?.name.toLowerCase() ?? id))
                                ])
                            ];
                        return words.length ? words.join(', ') : i18n('consume-nothing');
                    },
                    consumeTip = (key, what, it) =>
                        i18n(key, what, cost(game.consumeCostOf(p, it)), consumeWords(game.consumedAs(it))),
                    sourceTip = (what, ref) => {
                        return consumeTip('tip-drink-from', what, game.sourceDrink(p, ref) ?? {kind:''});
                    },
                    cost = n => formatAp(n),
                    qtyHint = stack => stack ? ' ' + i18n('tip-qty-hint') : '',
                    takeAllTip = what => i18n('tip-takeAll', what, cost(game.takeCost(p))),
                    // How many of item id p could buy (in a shop's stock) or sell (what it
                    // carries), to say how many (Maynard, 12-19: in the Inventory's sentence):
                    // {count, fits, label}; or null.
                    // (buyEquip: bought to be equipped at once, Maynard, 12-16, as many as it
                    // can carry: see Trade's buyEquipCount)
                    tradeCount = (action, id) => {
                        const buying = action === 'buy' || action === 'buyEquip',
                            it = buying ? game.shopsInReach(p).map(top => top.holder.inventory.items.find(i => i.id === id))
                                .find(i => i) : game.findItem(p, id)?.item,
                            q = !it ? null : action === 'buyEquip' ? game.buyEquipCount(p, id) :
                                buying ? game.buyCount(p, id) : {count:it.count, fits:it.count};
                        return q ? {...q, label:game.itemName(it)} : null;
                    };
                return {
                    viewOnly,
                    load:() => encumbranceShown(p),
                    // (Viewing only, not one of your pieces yet: its own, of its own)
                    gold:() => ({held:game.countOf(p, ITEM_GOLD), total:viewOnly ? game.countOf(p, ITEM_GOLD) : game.goldHeld()}),
                    describe:() => {
                        // (Viewing only, only what p carries)
                        if (viewOnly) {
                            return [{
                                ref:'piece', title:i18n('inv-carried'), totals:totals(p, true), open:true, expanded:null,
                                gold:true, rows:rows(p, true)
                            }];
                        }
                        // (The open ground next to p with nothing on it, only somewhere to put
                        // things, isn't here: see RagdollSnapshot's hexesOf)
                        const tops = game.reachHolders(p),
                            party = tops.filter(top => top.ref.startsWith('party:'));
                        // (Below p, down a climb, somewhere to put things, what's there out of
                        // reach: see Reach.reachHolders)
                        const sections = [
                            ...tops.filter(top => !party.includes(top)).map(top => top.shop ? {
                                // (A shop: its stock, to buy; see Trade.js)
                                ref:top.ref, title:title(top), totals:null, open:true, shop:true,
                                expanded:top.down ? null : top.holder.expanded !== false,
                                rows:top.down ? [] : stockRows(top.holder),
                                ...top.down ? {note:'inv-below-shop'} : {}
                            } : {
                                ref:top.ref,
                                title:title(top),
                                totals:top.open && !top.down ?
                                    totals(top.holder, top.ref !== 'ground' && !top.ref.startsWith('near:')) : null,
                                open:top.open,
                                expanded:top.ref.startsWith('fixture:') && !top.down ?
                                    top.holder.expanded !== false : null,
                                gold:top.ref === 'piece',
                                // (All that's in a chest or the like, at once: see Reach.playerTakeAll)
                                ...top.ref.startsWith('fixture:') && top.open && !top.down && game.takeAllFrom(top.holder).length ?
                                    {takeAll:{ref:top.ref, tip:takeAllTip(title(top)), problem:why(game.takeAllProblem(p, top.ref))}} : {},
                                // (Below p, only what floats: see Reach.inTop)
                                // (What it would dive for too, to take: see Swimming.diveItem)
                                rows:rows(top.deep ? top.holder : game.inTop(top), top.ref === 'piece'),
                                ...top.down ? {note:top.open ? 'inv-below' : 'inv-below-shut'} :
                                    top.deep && top.afloat.length < top.holder.inventory.items.length ? {note:['inv-dive', game.diveChance(p)]} : {}
                            }),
                            // Your pieces next to it, together (each with what it carries)
                            ...party.length ? [{
                                ref:'party', totals:null, open:true, expanded:null,
                                gold:true, group:true, rows:party.map(memberRow)
                            }] : []
                        ];
                        // The ground of cell (x, y) (dir: as reachHolders'): its section, made if
                        // there's none (somewhere nothing's put, place false), among the rest of
                        // the ground, round the piece in order
                        const around = game.neighbors(p.x, p.y),
                            dirOf = ref => ref === 'ground' ? -1 :
                                around.findIndex(([x, y]) => 'near:' + x + ',' + y === ref),
                            groundOf = (x, y, dir) => {
                                const ref = dir < 0 ? 'ground' : 'near:' + x + ',' + y;
                                let section = sections.find(s => s.ref === ref);
                                if (!section) {
                                    section = {ref, title:title({ref, dir}), totals:null, open:true, expanded:null, rows:[],
                                        place:false};
                                    const next = sections.findIndex(s => s.ref.startsWith('near:') && dirOf(s.ref) > dir),
                                        last = sections.findLastIndex(s => s.ref === 'ground' || s.ref.startsWith('near:'));
                                    sections.splice(next < 0 ? last + 1 : next, 0, section);
                                }
                                return section;
                            };
                        // What's spilled on each cell, to drink or fill or soak from, in its
                        // section (Maynard, 12-13: they were sections of their own, after the
                        // rest, each cell's ground twice)
                        // (Not what a font holds: that's it, a row of its own, Maynard, 12-22)
                        for (const s of game.fluidSources(p, game.hasAbsorbent(p) ? 'soak' : 'drink')) {
                            if (!s.fixture) groundOf(s.x, s.y, s.dir).source = sourceOf(s);
                        }
                        return sections;
                    },
                    tips:{
                        // (Of a stack, how many is asked: see Ragdoll's _act.)
                        take:(what, stack, id) => i18n('tip-take', what, cost(game.takeCost(p))) +
                            (game.diveItem(p, id) ? ' ' + i18n('tip-dive', game.diveChance(p)) : '') + qtyHint(stack),
                        takeAll:what => takeAllTip(what),
                        drop:(what, stack) => i18n('tip-drop', what, cost(game.dropCost(p))) + qtyHint(stack),
                        equip:(what, id) => i18n(
                            'tip-equip', what, cost(game.equipCostOf(p, game.findItem(p, id).item))
                        ),
                        // (What's worn on a corpse too)
                        unequip:(what, id) => i18n(
                            'tip-unequip', what, cost(game.equipCostOf(p, game.reachItem(p, id).item))
                        ),
                        hold:(what, id) => i18n('tip-hold', what, cost(game.equipCostOf(p, game.findItem(p, id).item))),
                        stow:(what, id) => i18n('tip-stow', what, cost(game.equipCostOf(p, game.findItem(p, id).item))),
                        eat:(what, id) => consumeTip('tip-eat', what, game.consumeTarget(p, id)?.item ?? {kind:''}),
                        drink:(what, id) => consumeTip('tip-drink', what, game.consumeTarget(p, id)?.item ?? {kind:''}),
                        // (For what all of it costs or fetches, price; and the coins p has to
                        // pay with: see Trade.js)
                        buy:(what, price, stack) => i18n(
                            'tip-buy', what, price, game.countOf(p, ITEM_GOLD), cost(game.takeCost(p))
                        ) + qtyHint(stack),
                        sell:(what, price, stack) => i18n('tip-sell', what, price, cost(game.transferCost(p))) + qtyHint(stack),
                        drinkFrom:sourceTip,
                        // (A rag or sponge: see Absorbents.js)
                        suck:(what, id) => consumeTip('tip-suck', what, game.suckDrink(p, id) ?? {kind:''}),
                        lampOff:what => i18n('tip-lamp-off', what, cost(game.transferCost(p))),
                        lampOn:what => i18n('tip-lamp-on', what, cost(game.transferCost(p))),
                        // (To what, with what, how likely, and using what up: see Repair.js)
                        repair:(what, id) => {
                            const odds = game.repairOdds(p, id);
                            return odds ? i18n('tip-repair', what, odds.target.name, odds.chance,
                                pkg.skills.get(odds.skill)?.name ?? odds.skill,
                                odds.workshop ? i18n('repair-at', game.fixtureType(odds.workshop).name) :
                                    odds.kit ? i18n('repair-using', game.itemKind(odds.kit).name) : i18n('repair-needs'),
                                cost(game.repairCost(p))) : '';
                        },
                        craft:(id, itemId) => {
                            const craft = pkg.crafts.get(id), skill = game.craftSkill(p, craft),
                                {from, into, spoiled} = game.craftLabels(craft, game.craftHide(p, craft, ownHide(game.findItem(p, itemId)?.item)));
                            return i18n((craft.refines ? 'tip-refine' : craft.tans ? 'tip-tan' : 'tip-craft') + (game.traitHas(p, 'thrifty') ? '-thrifty' : ''), into, from, game.checkChance(p, skill, craft.difficulty),
                                pkg.skills.get(skill).name, spoiled, cost(game.actionCost(p)));
                        },
                        collect:(id, on) => i18n(on ? 'tip-collect-on' : 'tip-collect-off', game.itemName(
                            game.findItem(p, id)?.item ?? {kind:''}
                        )),
                        uncollect:(label, name) => i18n('tip-uncollect', label, name)
                    },
                    // (What it is, by name: "gold coins")
                    quantity:(action, id, ref) => {
                        if (action === 'buy' || action === 'buyEquip' || action === 'sell') return tradeCount(action, id);
                        // (Onto a stack of its kind, ref, as many as it has room for: Maynard,
                        // 12-20, see Reach.playerStack)
                        const to = action === 'take' ? 'piece' : action === 'drop' ? 'ground' : ref,
                            q = action === 'stack' ? game.stackCount(p, id, ref) : game.moveCount(p, id, to);
                        return q ? {...q, label:game.itemName((game.reachItem(p, id) ?? game.diveItem(p, id)).item)} : null;
                    },
                    onToggle:ref => game.toggleExpanded(p, ref),
                    onEndTurn:() => {
                        endTurn();
                        afterAction();
                    },
                    onAction:(action, id, ref, count) => {
                        const done = ['equip', 'unequip', 'hold', 'stow'].includes(action) ?
                                game.playerEquip(p, id, action === 'unequip' || action === 'stow') :
                            action === 'take' ? game.playerTake(p, id, count) :
                            action === 'takeAll' ? game.playerTakeAll(p, ref) :
                            action === 'drop' ? game.playerDrop(p, id, count) :
                            action === 'transfer' ? game.playerTransfer(p, id, ref, count) :
                            action === 'eat' || action === 'drink' ? game.playerConsume(p, id) :
                            action === 'repair' ? game.playerRepair(p, id) :
                            action === 'lampOff' || action === 'lampOn' ? game.playerLamp(p, id) :
                            action === 'buy' ? game.playerBuy(p, id, count) :
                            action === 'sell' ? game.playerSell(p, id, count) :
                            action === 'craft' ? game.playerCraft(p, ref, ownHide(game.findItem(p, id)?.item)) :
                            action === 'uncollect' ? game.stopCollecting(p, id, ref) :
                            // (Turned on, it collects at once, if it can: see Collect.js)
                            action === 'collect' && game.toggleAutocollect(p, id) && (game.autoCollect(), true);
                        if (done) afterTurn();
                        afterAction();
                    },
                    shared:{why, afterAction, afterTurn, cost, logName}
                };
            },
            
            /*  The Inventory of your piece p (Maynard, 12-16: the Ragdoll, see Ragdoll.js
                and RagdollControl.js; 12-18, the character sheet's page, host): its doll,
                the seven hexes around it, what it carries and what's on the hex selected
                (at.hex, if given: its dir, else its own; at.use, the
                fixture there to select, its key: see Verbs.js), to drag where it goes; each thing
                can be taken, dropped, moved and the rest, for action points. It stays open
                when the turn ends, and the sheet closes if the game is over, or p is gone. */
            options = (p, host, at = {}) => ({...pkg.ragdollOptions(p, optionsFor(p, host)), hex:at.hex, use:at.use}),
            
            /*  What character q, being created (not on the board), carries, only to see
                (Maynard, 12-18: what its backgrounds give it): its doll and its list. */
            viewOptions = q => ({...pkg.ragdollOptions(q, optionsFor(q, null, true)), viewOnly:true});
        
        return {options, viewOptions};
    };
})(hc);
