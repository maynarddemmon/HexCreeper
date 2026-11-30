/*  The Inventory dialog's workings, for your piece p:
    what it shows (what p carries, what's on the ground under it and next to it, what's
    in the containers it can get at, and the streams and pools it can drink from: see
    Items.js), each thing's actions and why it can't do one, their tooltips, and doing
    them (see InventoryDialog for how it's shown).

    pkg.InventoryControl(deps) makes one, for the App: deps are appView (what the dialog
    goes in), logName(who, first) (a piece's name, as the log says it), openSheet(p) (its
    character sheet: the dialog's Character), endTurn() (Space, in the dialog) and
    afterTurn() (after an action: GameView.afterTurn). It gives open(p). */
(pkg => {
    'use strict';

    const {I18N:{get:i18n}} = myt,
        {view:V, formatAp, formatWeight, formatVolume} = pkg,
        {game, draw} = V;
    
    pkg.InventoryControl = ({appView, logName, openSheet, endTurn, encumbranceShown, afterTurn}) => {
        let inventoryDialog; // (made the first time it's opened)
        
        const
            /*  The inventory of your piece p, what's on the ground under it, and what's in
                the containers it can get at (see InventoryDialog and Items.js): each thing can
                be taken, dropped or transferred, for action points. It stays open when the
                turn ends, and closes if the game is over, or p is gone. */
            openInventory = p => {
                V.menuOpen = false;
                draw();
                inventoryDialog ??= new pkg.InventoryDialog(appView);
                const why = problem => problem ? i18n('inv-why-' + problem) : '',
                    // After an action or a turn: it closes if the game's over or p is gone.
                    afterAction = () => {
                        if (game.over || !game.pieces.has(p.id)) {
                            inventoryDialog.hide();
                        } else {
                            inventoryDialog.refresh();
                        }
                    },
                    // An action's problem, or null when it isn't offered. What's equipped first,
                    // then by category, a line before each group but the first (see
                    // Items.inventoryOrder).
                    rows = (holder, carried, depth = 0) =>
                        game.inventoryOrder(holder).flatMap(({item:it, group}, i, a) => {
                        const kind = game.itemKind(it),
                            // (What's worn on a corpse has to be unequipped before it goes anywhere.)
                            worn = it.equipped && holder !== p,
                            // (A fluid can't be taken or dropped: it's poured from one flask to another.)
                            actions = kind.fluid ? {} : carried ? {drop:why(game.dropProblem(p, it.id))} : {take:why(game.takeProblem(p, it.id))},
                            slot = kind.equip?.slot;
                        // Something that holds fluids is filled; anything else that holds things, its
                        // all taken.
                        if (kind.inventory?.fluids) {
                            actions.fill = why(game.fillProblem(p, it.id));
                        } else if (it.inventory) {
                            actions.takeAll = why(game.takeAllProblem(p, it.id));
                        }
                        // Food, a drink, or a flask (to drink what's in it)
                        if (game.isConsumable(kind) || kind.inventory?.fluids) actions.consume = why(game.consumeProblem(p, it.id));
                        // What it carries itself can be equipped (or unequipped), and what's worn
                        // on a corpse, unequipped.
                        if (slot && (holder === p || worn)) {
                            actions.equip = why(game.equipProblem(p, it.id, !!it.equipped));
                        }
                        actions.transfer = why(
                            game.over ? 'over' : worn ? 'worn' : game.canAfford(p, game.transferCost(p)) ? '' : 'ap'
                        );
                        return [
                            {
                                id:it.id, weight:formatWeight(game.itemWeight(it)), depth,
                                divider:i > 0 && group !== a[i - 1].group,
                                label:it.equipped ? i18n('item-equipped', game.itemLabel(it), i18n('slot-' + slot)) : game.itemLabel(it),
                                container:!!it.inventory, expanded:!!it.expanded, equipped:!!it.equipped,
                                fluid:kind.fluid || !!kind.inventory?.fluids, actions
                            },
                            ...rows(it, carried, depth + 1)
                        ];
                    }),
                    // What holder holds, against its limits (but the ground's)
                    summary = (holder, limited) => {
                        const t = game.inventoryTotals(holder),
                            l = game.inventoryLimits(holder),
                            part = (used, limit, format) => limited && limit !== Infinity ? format(used) + '/' + format(limit) : format(used);
                        return [
                            part(t.capacity, l.capacity, String), part(t.weight, l.weight, formatWeight), part(t.volume, l.volume, formatVolume)
                        ].join(' · ');
                    },
                    // Something named, where it is: "Chest (here)", "Stream (east)"
                    where = (name, dir) => dir < 0 ? i18n('inv-fixture-here', name) : i18n('inv-fixture-near', name, i18n('dir-' + dir)),
                    title = ({ref, holder, dir}) => ref === 'piece' ? i18n('inv-carried') : ref === 'ground' ? i18n('inv-ground') :
                        ref.startsWith('near:') ? where(i18n('inv-ground'), dir) : where(game.fixtureType(holder).name, dir),
                    // A stream or pool's section: something to drink, or fill a flask from
                    sourceSection = s => ({
                        ref:s.ref, title:where(s.floor.name, s.dir), summary:'', open:true, expanded:null, takeAll:null, rows:[],
                        note:'inv-source', drink:why(game.drinkProblem(p, s.ref))
                    }),
                    // What eating or drinking a dose of a kind would do for p, in words ("thirst
                    // +25, HP +2.5"), or that it does nothing (see Items.consumeEffects)
                    consumeWords = kind => {
                        const words = Object.entries(game.consumeEffects(p, kind)).filter(([, v]) => v)
                            .map(([e, v]) => i18n('consume-' + e, (v > 0 ? '+' : '') + Number(v.toFixed(2))));
                        return words.length ? words.join(', ') : i18n('consume-nothing');
                    },
                    consumeTip = (key, what, it) => i18n(key, what, cost(game.consumeCostOf(p, it)), consumeWords(game.itemKind(it))),
                    sourceTip = (what, ref) => {
                        const fluid = game.fluidSources(p).find(s => s.ref === ref)?.fluid;
                        return consumeTip('tip-drink-from', what, {kind:fluid});
                    },
                    cost = n => formatAp(n);
                inventoryDialog.show({
                    title:i18n('dlg-inventory-title', logName(game.whoOf(p), true)),
                    load:() => encumbranceShown(p),
                    describe:() => [
                        ...game.reachHolders(p).map(top => ({
                            ref:top.ref,
                            title:title(top),
                            summary:top.open ? summary(top.holder, top.ref !== 'ground' && !top.ref.startsWith('near:')) : '',
                            open:top.open,
                            expanded:top.ref.startsWith('fixture:') ? top.holder.expanded !== false : null,
                            takeAll:top.ref === 'piece' ? null : why(game.takeAllProblem(p, top.ref)),
                            rows:top.open ? rows(top.holder, top.ref === 'piece') : []
                        })),
                        ...game.fluidSources(p).map(sourceSection)
                    ],
                    tips:{
                        take:what => i18n('tip-take', what, cost(game.takeCost(p))),
                        drop:what => i18n('tip-drop', what, cost(game.dropCost(p))),
                        takeAll:what => i18n('tip-takeAll', what, cost(game.takeCost(p))),
                        transfer:what => i18n('tip-transfer', what, cost(game.transferCost(p))),
                        equip:(what, id) => i18n(
                            'tip-equip', what, cost(game.equipCostOf(p, game.findItem(p, id).item))
                        ),
                        // (What's worn on a corpse too)
                        unequip:(what, id) => i18n(
                            'tip-unequip', what, cost(game.equipCostOf(p, game.reachItem(p, id).item))
                        ),
                        eat:(what, id) => consumeTip('tip-eat', what, game.consumeTarget(p, id)?.item ?? {kind:''}),
                        drink:(what, id) => consumeTip('tip-drink', what, game.consumeTarget(p, id)?.item ?? {kind:''}),
                        drinkFrom:sourceTip,
                        fill:what => i18n('tip-fill', what, cost(game.fillCost(p)))
                    },
                    hereProblem:(id, ref) => why(game.transferProblem(p, id, ref)),
                    onToggle:ref => game.toggleExpanded(p, ref),
                    onSheet:() => {
                        inventoryDialog.hide();
                        openSheet(p);
                    },
                    onEndTurn:() => {
                        endTurn();
                        afterAction();
                    },
                    onAction:(action, id, ref) => {
                        const done = action === 'equip' || action === 'unequip' ? game.playerEquip(p, id, action === 'unequip') :
                            action === 'take' ? game.playerTake(p, id) :
                            action === 'drop' ? game.playerDrop(p, id) :
                            action === 'transfer' ? game.playerTransfer(p, id, ref) :
                            action === 'eat' || action === 'drink' ? game.playerConsume(p, id) :
                            action === 'drinkFrom' ? game.playerDrink(p, ref) :
                            action === 'fill' ? game.playerFill(p, id) :
                            game.playerTakeAll(p, ref);
                        if (done) afterTurn();
                        afterAction();
                    }
                });
            };
        
        return {open:openInventory};
    };
})(hc);
