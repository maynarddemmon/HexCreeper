/*  The Inventory's workings, for your piece p:
    what it shows (what p carries, what's on the ground under it and next to it, what's
    in the containers it can get at, the shops it can trade with, and the streams and
    pools it can drink from: see Items.js, Trade.js), each thing's actions and why it
    can't do one, their tooltips, and doing them (see Ragdoll.js for how it's shown,
    and RagdollControl for the rest of what it goes by: Maynard, 12-16, the Ragdoll is
    the Inventory now, the list it took the place of gone; 12-18, a page of the
    character sheet's, its Inventory tab).

    pkg.InventoryControl(deps) makes one, for the App: deps are logName(who, first) (a
    piece's name, as the log says it), endTurn() (Space, on the page), encumbranceShown(p)
    (its load bar), startPour(p, id, mode) (Pour, or wringing out a rag: where, on the
    board) and afterTurn() (after an action: GameView.afterTurn). It gives options(p, host,
    at), what the sheet's Inventory opens with (see Ragdoll's open), and viewOptions(q),
    the same only to see, for a character being created. */
(pkg => {
    'use strict';

    const {I18N:{get:i18n}} = myt,
        {view:V, formatAp, formatWeight, formatVolume, ITEM_GOLD} = pkg,
        {game} = V;
    
    pkg.InventoryControl = ({logName, endTurn, encumbranceShown, startPour, afterTurn}) => {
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
                    // A category, in words (its id, if there are none), or '' for none
                    typeName = c => {
                        const key = 'cat-' + c, text = c ? i18n(key) : '';
                        return text === key ? c : text;
                    },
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
                            volume = game.itemVolume(it),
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
                            // (A fluid can't be taken or dropped: it's poured from one flask to another.)
                            // (Nor is what's worn dropped, or transferred, below: it's unequipped
                            // first; what's in a hand is let go of.)
                            // (Viewing only, none)
                            actions = kind.fluid || viewOnly ? {} :
                                carried ? (worn && !game.inHand(it) ? {} : {drop:why(game.dropProblem(p, it.id))}) :
                                {take:why(game.takeProblem(p, it.id))},
                            // (Anything can be held, Maynard, 12-15: what goes nowhere else only that)
                            slot = !kind.innate && !kind.fluid && (carried || !!kind.role),
                            holdOnly = !kind.role;
                        // Something that holds fluids is filled (from where, if there's a choice),
                        // and poured out, or into another (Maynard, 12-13: see Flasks.pourIntoTargets)
                        if (kind.inventory?.fluids && !viewOnly) {
                            const onto = game.pourProblem(p, it.id);
                            actions.fill = why(game.fillProblem(p, it.id));
                            actions.pour = why(onto && game.pourIntoTargets(p, it.id).length ? '' : onto);
                        }
                        // What wears that it carries, worn, can be repaired (see Repair.js).
                        if (carried && !party && !viewOnly && game.isDurable(it) && game.durabilityOf(it) < pkg.durability.WHOLE) {
                            actions.repair = why(game.repairProblem(p, it.id));
                        }
                        // A rag or sponge it carries is soaked (from where, if there's a
                        // choice), and, soaked, wrung out (where to: a flask, or the ground)
                        // or drunk from (see Absorbents.js).
                        const absorbs = carried && !party && !viewOnly && !!kind.absorbs, soaked = absorbs && !!it.soaked;
                        if (absorbs) actions.soak = why(game.soakProblem(p, it.id));
                        if (soaked) {
                            actions.wring = why(game.wringProblem(p, it.id));
                            actions.suck = why(game.suckProblem(p, it.id));
                        }
                        // Food, a drink, or a flask (to drink what's in it)
                        if (!viewOnly && (game.isConsumable(game.consumedAs(it)) || kind.inventory?.fluids)) {
                            actions.consume = why(game.consumeProblem(p, it.id));
                        }
                        // What it carries can be equipped (or unequipped), wherever it is (in a
                        // pack, held), and what's worn on a corpse, unequipped.
                        if (slot && !party && !viewOnly && (carried || onCorpse)) {
                            actions.equip = why(game.equipProblem(p, it.id, game.isOn(it)), it);
                        }
                        // A stack it carries can be flagged to auto-collect (see Collect.js).
                        if (carried && !party && !viewOnly && game.canAutocollect(it)) {
                            actions.collect = why(game.over ? 'over' : '');
                        }
                        if (!worn && !viewOnly) {
                            actions.transfer = why(
                                game.over ? 'over' : game.canAfford(p, game.transferCost(p)) ? '' : 'ap'
                            );
                        }
                        // What it carries that a shop it can trade with buys can be sold (see
                        // Trade.js), for what all of it fetches.
                        const sells = carried && !party && !worn && !kind.fluid && !viewOnly && !!game.shopFor(p, it);
                        if (sells) actions.sell = why(game.sellProblem(p, it.id));
                        return {
                            // (Its icon before its name: Maynard, 12-16, its type, which is its tooltip)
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
                            volumeTip:insideVolume ? i18n('tip-inv-inside', formatVolume(game.itemVolume(it))) : '',
                            label:held ? i18n('item-held', name, game.slotLabel(it)) :
                                it.equipped ? i18n('item-equipped', name, game.slotLabel(it)) : name,
                            container:!!kind.inventory || game.holdingParts(it).length > 0 ||
                                game.attachedTo(it).some(x => !game.itemKind(x).innate),
                            expanded:!!it.expanded, equipped:game.isOn(it), holdOnly,
                            autocollect:!!it.autocollect, fluid:kind.fluid || !!kind.inventory?.fluids, actions,
                            fillFrom:kind.inventory?.fluids && !viewOnly ? game.fillSources(p, it.id).map(s => s.ref) : [],
                            soakFrom:absorbs ? game.soakSources(p).map(s => s.ref) : [],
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
                    stockRows = shop => rows(shop, false).map(row => {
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
                    // drink or fill from, only to soak a rag in (shown when p has one: see
                    // Flasks.fluidAt, shallow): {ref, title, note (what it is, in words: "Stream.
                    // There's water here..."), drink, shallow}
                    sourceOf = s => ({
                        ref:s.ref, title:where(s.name, s.dir),
                        note:['inv-source-named', s.name, i18n(s.shallow ? 'inv-source-shallow' : 'inv-source',
                            game.liquidName(game.liquidOfShares(s.shares, 1)))],
                        drink:why(s.shallow ? 'shallow' : game.drinkProblem(p, s.ref)), shallow:!!s.shallow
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
                                    .map(([t, a]) => i18n('consume-hurts', pkg.Damage.namesOf(t).wound, amount(a)))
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
                    // How many of item id p could buy (in a shop's stock) or sell (what it
                    // carries), for the dialog that asks: {count, fits, label, text: what it
                    // says, with what each costs or fetches, about}; or null.
                    // (buyEquip: bought to be equipped at once, Maynard, 12-16, as many as it
                    // can carry: see Trade's buyEquipCount)
                    tradeCount = (action, id) => {
                        const buying = action === 'buy' || action === 'buyEquip',
                            it = buying ? game.shopsInReach(p).map(top => top.holder.inventory.items.find(i => i.id === id))
                                .find(i => i) : game.findItem(p, id)?.item,
                            q = !it ? null : action === 'buyEquip' ? game.buyEquipCount(p, id) :
                                buying ? game.buyCount(p, id) : {count:it.count, fits:it.count};
                        if (!q) return null;
                        const label = game.itemName(it),
                            each = Number((game.tradePrice(p, it, it.count, buying ? 'buy' : action) / it.count).toFixed(1));
                        return {...q, label, text:i18n('qty-text-' + action, label, q.count, each, q.fits)};
                    },
                    // The cell the ground ref names is ('ground': p's; 'near:x,y'), [x, y]
                    groundCell = ref => ref === 'ground' ? [p.x, p.y] : ref.slice('near:'.length).split(',').map(Number);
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
                        // things, isn't here: see RagdollControl's hexesOf)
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
                                rows:top.open && !top.down ? rows(top.holder, top.ref === 'piece') : [],
                                ...top.down ? {note:top.open ? 'inv-below' : 'inv-below-shut'} : {}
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
                        for (const s of game.fluidSources(p, game.hasAbsorbent(p))) groundOf(s.x, s.y, s.dir).source = sourceOf(s);
                        return sections;
                    },
                    tips:{
                        // (Of a stack, how many is asked: see Ragdoll's _act.)
                        take:(what, stack) => i18n('tip-take', what, cost(game.takeCost(p))) + qtyHint(stack),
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
                        fill:what => i18n('tip-fill', what, cost(game.fillCost(p))),
                        fillFrom:(what, from) => i18n('tip-fill-from', what, from, cost(game.fillCost(p))),
                        pour:what => i18n('tip-pour', what, cost(game.pourCost(p))),
                        pourInto:(what, into) => i18n('tip-pour-into', what, into, cost(game.transferCost(p))),
                        pourGround:what => i18n('tip-pour-ground', what, cost(game.pourCost(p))),
                        pourHere:what => i18n('tip-pour-here', what, cost(game.pourCost(p))),
                        // (A rag or sponge: see Absorbents.js)
                        soak:what => i18n('tip-soak', what, cost(game.soakCost(p))),
                        soakFrom:(what, from) => i18n('tip-soak-from', what, from, cost(game.soakCost(p))),
                        wring:what => i18n('tip-wring', what, cost(game.wringCost(p))),
                        wringInto:(what, into) => i18n('tip-wring-into', what, into, cost(game.wringCost(p))),
                        wringGround:what => i18n('tip-wring-ground', what, cost(game.wringCost(p))),
                        suck:(what, id) => consumeTip('tip-suck', what, game.suckDrink(p, id) ?? {kind:''}),
                        // (To what, with what, how likely, and using what up: see Repair.js)
                        repair:(what, id) => {
                            const odds = game.repairOdds(p, id);
                            return odds ? i18n('tip-repair', what, odds.target.name, odds.chance,
                                pkg.skills.get(odds.skill)?.name ?? odds.skill,
                                odds.workshop ? i18n('repair-at', game.fixtureType(odds.workshop).name) :
                                    odds.kit ? i18n('repair-using', game.itemKind(odds.kit).name) : i18n('repair-needs'),
                                cost(game.repairCost(p))) : '';
                        },
                        collect:(id, on) => i18n(on ? 'tip-collect-on' : 'tip-collect-off', game.itemName(
                            game.findItem(p, id)?.item ?? {kind:''}
                        ))
                    },
                    fillProblem:(id, ref) => why(game.fillProblem(p, id, ref)),
                    soakProblem:(id, ref) => why(game.soakProblem(p, id, ref)),
                    // (Into another flask, ref its id; or onto the ground, anywhere it could)
                    pourProblem:(id, ref) => why(ref == null ? game.pourProblem(p, id) :
                        typeof ref === 'string' ? game.pourProblem(p, id, ...groundCell(ref)) :
                        game.pourIntoProblem(p, id, ref)),
                    // (Into a flask, ref its id; or onto the ground, anywhere it could)
                    wringProblem:(id, ref) => why(ref == null ?
                        game.wringProblem(p, id) || (game.wringTargets(p, id).cells.length ? '' : 'nowhere') :
                        game.wringProblem(p, id, 'flask:' + ref)),
                    // (What it is, by name: "gold coins")
                    quantity:(action, id, ref) => {
                        if (action === 'buy' || action === 'buyEquip' || action === 'sell') return tradeCount(action, id);
                        const to = action === 'take' ? 'piece' : action === 'drop' ? 'ground' : ref,
                            q = game.moveCount(p, id, to);
                        return q ? {...q, label:game.itemName(game.reachItem(p, id).item)} : null;
                    },
                    onToggle:ref => game.toggleExpanded(p, ref),
                    onEndTurn:() => {
                        endTurn();
                        afterAction();
                    },
                    onAction:(action, id, ref, count) => {
                        // Pour, and wringing out onto the ground, ask where, on the board (see App:
                        // Pour), so the sheet goes.
                        if (action === 'pour' || action === 'wringGround') {
                            host.hide();
                            startPour(p, id, action === 'pour' ? 'pour' : 'wring');
                            return;
                        }
                        const done = ['equip', 'unequip', 'hold', 'stow'].includes(action) ?
                                game.playerEquip(p, id, action === 'unequip' || action === 'stow') :
                            action === 'take' ? game.playerTake(p, id, count) :
                            action === 'drop' ? game.playerDrop(p, id, count) :
                            action === 'transfer' ? game.playerTransfer(p, id, ref, count) :
                            action === 'eat' || action === 'drink' ? game.playerConsume(p, id) :
                            action === 'drinkFrom' ? game.playerDrink(p, ref) :
                            action === 'soak' ? game.playerSoak(p, id, ref ?? null) :
                            action === 'wring' ? game.playerWring(p, id, 'flask:' + ref) :
                            action === 'pourInto' ? game.playerPourInto(p, id, ref) :
                            action === 'pourHere' ? game.playerPour(p, id, ...groundCell(ref)) :
                            action === 'suck' ? game.playerSuck(p, id) :
                            action === 'repair' ? game.playerRepair(p, id) :
                            action === 'buy' ? game.playerBuy(p, id, count) :
                            action === 'sell' ? game.playerSell(p, id, count) :
                            // (Turned on, it collects at once, if it can: see Collect.js)
                            action === 'collect' ? game.toggleAutocollect(p, id) && (game.autoCollect(), true) :
                            game.playerFill(p, id, ref ?? null);
                        if (done) afterTurn();
                        afterAction();
                    },
                    shared:{why, afterAction, afterTurn, cost, logName}
                };
            },
            
            /*  The Inventory of your piece p (Maynard, 12-16: the Ragdoll, see Ragdoll.js
                and RagdollControl.js; 12-18, the character sheet's page, host): its doll,
                the seven hexes around it, what it carries and what's on the hex selected
                (at.hex, if given: its dir, else its own), to drag where it goes; each thing
                can be taken, dropped, moved and the rest, for action points. It stays open
                when the turn ends, and the sheet closes if the game is over, or p is gone. */
            options = (p, host, at = {}) => ({...pkg.ragdollOptions(p, optionsFor(p, host)), hex:at.hex}),
            
            /*  What character q, being created (not on the board), carries, only to see
                (Maynard, 12-18: what its backgrounds give it): its doll and its list. */
            viewOptions = q => ({...pkg.ragdollOptions(q, optionsFor(q, null, true)), viewOnly:true});
        
        return {options, viewOptions};
    };
})(hc);
