(pkg => {
    'use strict';
    
    let appView,
        lastTurnShown = null, // the turn the save buttons' tooltips were last brought up to date for
        infoPanel,
        statusTxt,
        logTxt,
        gameView,
        
        goldView,
        turnView,
        endTurnBtn,
        pieceMenu,
        actionMenu = null, // the choice of what to do to a fixture (see Use), while it's open
        saveBtn,
        exportBtn,
        hiddenSaveFileImporter,
        
        persistenceMgr, // The PersistenceManager.
        gameOverShown = false,
        settingsDialog,
        characterSheet,
        inventoryDialog,
        mapsDialog,
        mapBrief,
        
        upDownSide = 0, // which side W and X go first, 0: left (Q, Z), 1: right (E, C); see stepUpDown
        
        nav = null,     // the selected piece going somewhere by itself (see startNav), or null
        lastForm = null, // the swarm the last formation was for, {root, ids} (see startNav)
        navNote = '',   // why it last stopped, shown until you next press a key or click, or point at another cell
        navNoteAt = null; // the cell pointed at when it stopped (V.hover then)
    
    const JSClass = JS.Class,
        
        M = myt,
        {View, PaddedPlainText, PlainText, I18N:{get:i18n}, ResizeLayout, ConstantLayout} = M,
        
        {
            view:V,
            Btn, IconBtn, WideView, Spacer, LabeledValue, maps,
            dialogUtil:{openConfirmMsgDialog, openAckMsgDialog, openWhenClear, isAnyShowing},
            theme:{
                spacing, padding,
                colorAccent, colorText, colorTextMuted, colorError, colorSuccess, colorHeaderBg, colorHeaderText, colorBtn,
                fontSizeSmall, fontSizeMedium, fontSizeVeryLarge, fontFamilyMono
            },
            cfg:{
                DATA_BASE_DIR, HEADER_HEIGHT, FOOTER_HEIGHT, GITHUB_URL
            },
            ICON_SEPARATOR, ICON_CANCEL,
            TILE_TYPE_SOLID, TILE_TYPE_HOLE, TILE_TYPE_FLOOR,
            formatAp, formatXp, formatWeight, formatVolume,
            VAR_XP, VAR_LEVEL, NEEDS, NEED_UNIT, AP_UNIT
        } = pkg,
        
        {game, draw} = V,
        
        I18N_CLOSE_BTN = ICON_CANCEL + ' ' + i18n('btn-close'),
        GITHUB_MARK_URL = './img/github-mark.svg',
        
        // Help //
        HELP_SEEN_KEY = 'hc.helpSeen',
        hasSeenHelp = () => {
            try {
                return localStorage.getItem(HELP_SEEN_KEY) === 'true';
            } catch {
                return false;
            }
        },
        markHelpSeen = () => {
            try {
                localStorage.setItem(HELP_SEEN_KEY, 'true');
            } catch {
                // Ignore.
            }
        },
        
        // The last character you created, to start the next from (see createCharacter) //
        LAST_CHARACTER_KEY = 'hc.character',
        lastCharacter = () => {
            try {
                return JSON.parse(localStorage.getItem(LAST_CHARACTER_KEY) ?? 'null');
            } catch {
                return null;
            }
        },
        rememberCharacter = ch => {
            try {
                localStorage.setItem(LAST_CHARACTER_KEY, JSON.stringify(ch));
            } catch {
                // Ignore.
            }
        },
        
        /*  The key for a keydown: the code for numpad keys, the lowercase character for
            others, or the key's name (e.g. "Enter"). */
        
        // Shows or hides the combat log (the combatLog preference, so it's kept).
        toggleLog = () => {pkg.settings.set('combatLog', !pkg.cfg.COMBAT_LOG);},
        
        // A damage range, [min, max], as "1–6", or "3" if there's only the one
        formatRange = ([min, max]) => min === max ? String(min) : min + '–' + max,
        
        // n with its sign: "+2", "−3" (a minus sign), "0"
        signed = n => n > 0 ? '+' + n : n < 0 ? '−' + -n : '0',
        
        // Piece p's status effects (see Effects.js), but hidden ones, as "Exhausted (2 more
        // turns)", or ''
        formatEffects = p => [
            ...(p.effects ?? []).filter(e => !pkg.effects.get(e.id)?.hidden).map(e => i18n(e.countdown === 1 ? 'effect-turn' : 'effect-turns',
                pkg.effects.get(e.id)?.name ?? e.id, e.countdown)),
            game.needWords(p)  // (thirst, hunger and fatigue, when they aren't in the middle: see Needs.js)
        ].filter(Boolean).join(', '),
        
        /*  Piece p's need, for the character sheet: "62/100", and what it's like, if it isn't
            in the middle ("62/100 · Parched"); or a dash, without needs. */
        formatNeed = (p, need) => {
            const v = game.needValue(p, need);
            let retval = '—';
            if (v != null) {
                const level = game.needLevel(p, need),
                    text = Math.floor(v / NEED_UNIT) + '/' + Math.floor(game.needBounds(p, need).max / NEED_UNIT);
                retval = level === 'mid' ? text : i18n('sheet-need-level', text, i18n('need-' + need + '-' + level));
            }
            return retval;
        },
        
        // ---- The combat log ----
        LOG_LINES = 8,
        LOG_WIDTH = 360,
        
        /*  The name of who (see Combat.whoOf) in the log: an enemy's, or your core or piece.
            Capitalised if first in the line. */
        logName = (who, first=false) => {
            // (A name of yours, as you gave it.)
            if (who.name) return who.name;
            const name = who.owner === 'enemy'
                ? pkg.enemies.get(who.enemyId ?? 'creeper')?.name ?? who.enemyId ?? '?'
                : i18n(who.core ? 'log-your-core' : 'log-your-piece');
            return first ? name.charAt(0).toUpperCase() + name.slice(1) : name;
        },
        
        /*  An entry of the combat log (see Combat.js) in words, after its turn. */
        logLine = e => {
            const a = e.a && logName(e.a, true),
                d = e.d && logName(e.d, !e.a);
            let text;
            switch (e.kind) {
                case 'hit': text = i18n('log-hit', a, d, e.roll, e.chance, e.dmg); break;
                case 'soak': text = i18n('log-soak', a, d, e.roll, e.chance); break;
                case 'miss': text = i18n('log-miss', a, d, e.roll, e.chance); break;
                case 'harm': text = i18n('log-harm', d, e.dmg); break;
                case 'destroyed': text = e.linked ? i18n('log-destroyed-linked', d, e.linked) : i18n('log-destroyed', d); break;
                case VAR_XP: text = i18n('log-xp', a, formatXp(e.xp)); break;
                case VAR_LEVEL: text = i18n('log-level', a, e.level); break;
                case 'multikill': text = i18n('log-multikill', e.count); break;
                default: text = e.kind;
            }
            return i18n('log-line', e.turn, text);
        },
        
        /*  The lines of the character sheet for piece q (see CharacterSheet.show). */
        describePiece = q => ({
            info:[
                [i18n('sheet-level'), q.level],
                [i18n('sheet-xp'), formatXp(q.xp) + '/' + formatXp(game.xpRule('xpToLevel', q))],
                [i18n('sheet-effects'), formatEffects(q) || i18n('sheet-effects-none')],
                ...NEEDS.map(need => [i18n('sheet-' + need), formatNeed(q, need)]),
                [i18n('sheet-equipment'), game.equipment(q).map(it => game.itemLabel(it)).join(', ') || i18n('sheet-equipment-none')]
            ],
            combat:[
                [i18n('sheet-hp'), q.hp + '/' + q.maxHp],
                [i18n('sheet-ap'), formatAp(q.ap) + '/' + formatAp(game.apMax(q))],
                [i18n('sheet-recovery'), i18n('sheet-recovery-value', formatAp(game.apRecovery(q)))],
                [i18n('sheet-initiative'), formatAp(game.apRule('apInitiative', q))],
                [i18n('sheet-accuracy'), game.statRule('meleeAccuracy', q)],
                [i18n('sheet-defence'), game.statRule('defence', q)],
                [i18n('sheet-damage'), formatRange(game.damageRange(q))],
                [i18n('sheet-penetration'), game.penetrationOf(q)],
                [i18n('sheet-armor'), game.armorOf(q)]
            ]
        }),
        
        /*  The character sheet for your piece p (see CharacterSheet): with stat points to
            spend, for levelling. */
        openSheet = p => {
            // (The menu closes, if it's open, rather than show behind it.)
            V.menuOpen = false;
            draw();
            characterSheet ??= new pkg.CharacterSheet(appView);
            const title = () => i18n(
                'dlg-sheet-title', logName(game.whoOf(p), true), pkg.species.get(p.species)?.name ?? '', pkg.backgrounds.get(p.background)?.name ?? ''
            );
            characterSheet.show(p, {
                title:title(),
                onDescription:text => {
                    p.description = text;
                },
                // Its name, as it's typed (trimmed): none, if it's left empty, but your core
                // keeps its own.
                onName:text => {
                    const name = text.trim();
                    if (name) {
                        p.name = name;
                    } else if (p.id !== game.playerCoreId) {
                        delete p.name;
                    }
                    characterSheet.setTitle(title());
                    draw();
                },
                statMax:stat => game.statRange(p, stat)[1],
                describe:describePiece,
                needsStats:q => q.needs ? game.needsStats(q) : null,
                needsWhy:q => i18n('sheet-stat-needs', game.needWords(q)),
                preview:adds => game.withStats(p, adds),
                onConfirm:adds => {
                    game.spendStatPoints(p, adds);
                    draw();
                },
                onInventory:() => {
                    characterSheet.hide();
                    openInventory(p);
                }
            });
        },
        
        /*  The character sheet for creating your character for a new game (in the map
            gameMap's rules), starting from the last you created. onConfirm(ch) is called
            with it (and it's remembered for next time); onCancel if you cancel. */
        createCharacter = (gameMap, onConfirm, onCancel) => {
            characterSheet ??= new pkg.CharacterSheet(appView);
            // What fn gives in the rules the new game will have (creation's points and
            // limits, HP and the rest), rather than the game being played's.
            const rules = pkg.settings.resolveRules(gameMap?.rules ?? {}, 'Creation'),
                inRules = fn => {
                    const saved = game.rules;
                    game.rules = rules;
                    try {
                        return fn();
                    } finally {
                        game.rules = saved;
                    }
                },
                playable = table => table.list().filter(e => e.playable).map(({id, name}) => ({id, name}));
            characterSheet.show(null, {
                create:lastCharacter(),
                title:i18n('dlg-create-title'),
                species:playable(pkg.species),
                backgrounds:playable(pkg.backgrounds),
                fits:(s, b) => game.backgroundFits(s, b),
                baseline:(species, background) => game.baselineStats(species, background),
                range:(species, background, stat) => inRules(() => game.creationRange(species, background, stat)),
                points:inRules(() => game.creationPoints()),
                preview:ch => inRules(() => {
                    const q = game.characterPiece(ch);
                    q.ap = game.apMax(q);
                    return q;
                }),
                describe:q => inRules(() => describePiece(q)),
                onConfirm:ch => {
                    rememberCharacter(ch);
                    onConfirm(ch);
                },
                onCancel
            });
        },
        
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
                rows = (holder, carried, depth = 0) => game.inventoryOrder(holder).flatMap(({item:it, group}, i, a) => {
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
                    if (slot && (holder === p || worn)) actions.equip = why(game.equipProblem(p, it.id, !!it.equipped));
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
                    equip:(what, id) => i18n('tip-equip', what, cost(game.equipCostOf(p, game.findItem(p, id).item))),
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
                    if (done) gameView.afterTurn();
                    afterAction();
                }
            });
        },
        
        // (A letter as typed, with Shift or not, whatever Caps Lock says: r and R are different keys.)
        keyOf = e => e.code.startsWith('Numpad') ? e.code :
            e.key.length === 1 ? (e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()) : e.key,
        
        /*  After the game has been replaced by a saved one. */
        afterLoad = () => {
            stopNav('');
            gameOverShown = false;
            V.placeMode = false;
            V.attachMode = false;
            V.swapMode = false;
            V.jumpMode = false;
            V.attackMode = false;
            V.useMode = false;
            V.useChoice = null;
            V.gotoMode = false;
            V.menuOpen = false;
            centerOn(false);
            draw();
        },
        
        /*  The save button's tooltip says when the game was last saved, and the save and
            export buttons' how long till it can be again (see Game.canSave). */
        updateLastSaved = () => {
            const lastSavedDate = persistenceMgr.getLastSavedDate(),
                left = game.saveTurnsLeft(),
                locked = left > 1 ? ' ' + i18n('tip-save-locked', left) :
                    left === 1 ? ' ' + i18n('tip-save-locked-1') : '';
            saveBtn.setTooltip((lastSavedDate ?
                i18n('tip-last-saved', lastSavedDate.toLocaleString(M.I18N.getLocale(), {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'})) :
                i18n('tip-not-saved')) + locked);
            exportBtn.setTooltip(i18n('tip-export') + locked);
        },
        
        endTurn = () => {
            if (game.over) return;
            V.placeMode = false;
            V.attachMode = false;
            V.swapMode = false;
            V.jumpMode = false;
            V.attackMode = false;
            V.useMode = false;
            V.useChoice = null;
            V.gotoMode = false;
            V.menuOpen = false;
            game.playerWait();
            gameView.afterTurn();
        },
        
        /*  What the selected piece's menu offers, in its order: place (next to it), swap,
            jump, attach, attack and use (which then ask for the cell, or the piece to swap with
            or attach to), detach, rally, its character sheet, and going places and into
            formations. */
        menuItems = () => {
            const sel = () => game.getSelected(),
                choose = mode => () => {
                    cancelModes();
                    V[mode] = true;
                    draw();
                };
            return [
                {
                    id:'sheet',
                    label:() => i18n('btn-sheet'),
                    tip:() => i18n(sel()?.statPoints?.available > 0 ? 'tip-sheet-points' : 'tip-sheet'),
                    enabled:() => !!sel(),
                    attention:() => sel()?.statPoints?.available > 0,
                    run:() => openSheet(sel())
                },{
                    id:'inventory',
                    label:() => i18n('btn-inventory'),
                    tip:() => i18n('tip-inventory'),
                    enabled:() => sel()?.owner === 'player',
                    run:() => openInventory(sel())
                },
                
                // Squad Movement
                {
                    id:'goto',
                    label:() => i18n('btn-goto'),
                    tip:() => i18n('tip-goto'),
                    enabled:() => !game.over && !!sel(),
                    run:choose('gotoMode')
                },{
                    id:'explore',
                    label:() => i18n('btn-explore'),
                    tip:() => i18n('tip-explore'),
                    enabled:() => !game.over && !!sel(),
                    run:() => startNav('explore')
                },
                
                // Piece Movement
                {
                    id:'swap',
                    label:() => i18n('btn-swap'),
                    tip:() => i18n('tip-swap'),
                    enabled:() => game.canSwap(sel()),
                    run:choose('swapMode')
                },{
                    id:'jump',
                    label:() => i18n('btn-jump'),
                    tip:() => i18n('tip-jump'),
                    enabled:() => game.canJump(sel()),
                    run:choose('jumpMode')
                },
                
                // Actions
                {
                    id:'attack',
                    label:() => i18n('btn-attack'),
                    tip:() => i18n('tip-attack'),
                    enabled:() => game.canAttack(sel()),
                    run:choose('attackMode')
                },{
                    id:'use',
                    label:() => i18n('btn-use'),
                    tip:() => i18n('tip-use'),
                    enabled:() => game.canUse(sel()),
                    run:choose('useMode')
                },{
                    id:'rally',
                    label:() => i18n('btn-rally'),
                    tip:() => {
                        const p = sel();
                        return p ? i18n('tip-rally',
                                formatAp(game.rallyCost(p)),
                                Math.max(0, game.statRule('rallyAmount', p)),
                                Math.max(1, game.statRule('rallyTurns', p)),
                                game.rallyRefresh(p)
                            ) : '';
                    },
                    enabled:() => game.canRally(sel()),
                    run:() => {
                        if (game.playerRally(sel())) gameView.afterTurn();
                        draw();
                    }
                },{
                    id:'rest',
                    label:() => i18n('btn-rest'),
                    tip:() => {
                        const p = sel(), problem = p ? game.restProblem(p) : '',
                            known = ['tired', 'rested', 'resting'].includes(problem),
                            why = known ? i18n('rest-why-' + problem) + ' ' : '';
                        return why + i18n('tip-rest', game.rules.settleTurns, game.rules.restTurns);
                    },
                    enabled:() => game.canRest(sel()),
                    run:() => {
                        if (game.playerRest(sel())) startNav('rest');
                        draw();
                    }
                },
                
                // Squad Organization
                {
                    id:'place',
                    label:() => i18n('btn-place', game.placeCost()),
                    tip:() => i18n('tip-place', game.placeCost()),
                    enabled:() => !game.over && game.canAffordPlace() && !!sel() && game.placeCells(sel()).length > 0,
                    run:choose('placeMode')
                },{
                    id:'attach',
                    label:() => i18n('btn-attach'),
                    tip:() => i18n('tip-attach'),
                    enabled:() => game.canAttach(sel()),
                    run:choose('attachMode')
                },{
                    id:'detach',
                    label:() => i18n('btn-detach'),
                    tip:() => i18n('tip-detach'),
                    enabled:() => game.canDetach(sel()),
                    run:() => {
                        if (game.playerDetach(sel())) gameView.afterTurn();
                        draw();
                    }
                },
                
                // Squad Formations
                {
                    id:'snake',
                    label:() => i18n('btn-snake'),
                    tip:() => i18n('tip-snake'),
                    enabled:() => !game.over && !!sel(),
                    run:() => startNav('snake')
                },{
                    id:'tree',
                    label:() => i18n('btn-tree'),
                    tip:() => i18n('tip-tree'),
                    enabled:() => !game.over && !!sel(),
                    run:() => startNav('tree')
                }
            ].map(it => ({...it, key:Object.keys(MENU_KEYS).find(k => MENU_KEYS[k] === it.id)}));
        },
        
        /*  A menu of the actions piece p can do to the fixture at choice ({x, y}: see Use),
            each doing it (see Fixtures.playerUse). */
        makeActionMenu = (p, {x, y}) => {
            const f = game.fixtureAt(x, y),
                kind = game.fixtureType(f);
            return new pkg.PieceMenu(gameView, {
                items:game.fixtureActions(p, f).map(name => ({
                    label:() => kind.actions[name].label,
                    tip:() => i18n('tip-use-action', kind.actions[name].label, kind.name),
                    enabled:() => game.canAfford(p) && game.fixtureActions(p, f).includes(name),
                    run:() => {
                        if (game.playerUse(p, x, y, name)) gameView.afterTurn();
                        draw();
                    }
                })),
                onPick:() => {V.useChoice = null;}
            });
        },
        
        // Keys for the menu's items, which act on the selected piece.
        MENU_KEYS = {
            p:'place', v:'swap', j:'jump', l:'attach', b:'detach', f:'attack', u:'use', r:'rally', R:'rest', h:'sheet',
            i:'inventory', g:'goto', o:'explore', n:'snake', t:'tree'
        },
        
        // ---- Go to and Explore ----
        // The selected piece goes somewhere by itself, a step a turn in Follow mode, so the
        // rest of its swarm trails after it (see Navigation.js). After each step the turn
        // ends, and the next step comes once that turn has played (or after a move's time,
        // with animation off). It stops on getting there (Go to), when there's no way on,
        // when one of your pieces is hurt or an enemy comes into view that wasn't in sight
        // the step before, and when you press a key or click.
        
        // The ids of the enemies you can see.
        enemiesInSight = () => {
            const sight = game.cellsInSight();
            return new Set(game.piecesOf('enemy').filter(e => !sight || sight.has(game.key(e.x, e.y))).map(e => e.id));
        },
        
        // Your pieces' HP, by id.
        playerHp = () => new Map(game.piecesOf('player').map(p => [p.id, p.hp])),
        
        /*  Stops going (if it was), saying why: note is an i18n key, or '' for nothing. */
        stopNav = note => {
            if (nav) clearTimeout(nav.timer);
            nav = null;
            navNote = note ? i18n(note) : '';
            navNoteAt = V.hover;
            draw();
        },
        
        /*  Why going on would stop, after a step or a turn (an i18n key, or '' if it goes
            on): the game's over, one of your pieces was hurt, or an enemy came into view.
            Remembers what's in sight and the HP for next time. */
        navStopReason = () => {
            const enemies = enemiesInSight(),
                hp = playerHp(),
                hurt = [...nav.hp].some(([id, was]) => !hp.has(id) || hp.get(id) < was),
                seen = [...enemies].some(id => !nav.enemies.has(id));
            nav.enemies = enemies;
            nav.hp = hp;
            return game.over ? 'nav-over' : hurt ? 'nav-hurt' : seen ? 'nav-enemy' : '';
        },
        
        // The way on for piece p, going where nav says; and how far it is from each cell.
        navRoute = p => nav.kind === 'goto' ? game.routeTo(p, ...nav.target) : game.exploreRoute(p),
        navField = p => nav.kind === 'goto' ? game.fieldTo(p, ...nav.target) : game.exploreField(p),
        
        /*  Does one of the actions in a plan from planUntangle. Returns whether it did. */
        doPlanned = ({id, kind, x, y, other}) => {
            const q = game.pieces.get(id);
            return kind === 'swap' ? game.playerSwap(q, game.pieces.get(other)) :
                kind === 'jump' ? game.playerJump(q, x, y) :
                game.playerAct(q, x, y, kind);
        },
        
        /*  Does an action from formationAction. Returns whether it did. */
        doFormation = ({kind, id, target, x, y}) => {
            const q = game.pieces.get(id);
            return kind === 'detach' ? game.playerDetach(q) :
                kind === 'attach' ? game.playerAttach(q, game.pieces.get(target)) :
                game.playerAct(q, x, y, 'follow');
        },
        
        /*  The next step: plans the way from where the piece is now and takes a step along
            it in Follow mode (which tries Fixed, then Free, if it can't follow), while it
            has the action points; without them, it ends the turn and waits for that turn to
            play. A shut door next on the way, it opens (a step into it does), and steps
            through it next. If it can't step, it untangles its swarm (planUntangle), an action at a
            time, with the points the swarm has, until it can step on, keeping off positions
            the swarm has been in on the way. Getting into a formation, it takes the next
            action for it (formationAction), with the points the swarm has, then ends the
            turn. */
        navStep = () => {
            const p = game.pieces.get(nav.id),
                turn = game.turn;
            let stop = '', did = '';
            if (!p || game.over) {
                stop = game.over ? 'nav-over' : 'nav-lost';
            } else if (nav.kind === 'rest') {
                // Resting: the turns go by while it is (see Needs.js: Rest).
                if (game.isResting(p)) {
                    endTurn();
                } else {
                    stop = 'rest-done';
                }
            } else if (nav.kind === 'snake' || nav.kind === 'tree') {
                const action = game.formationAction(nav.ids, nav.root, nav.id, nav.kind);
                if (action === 'done' || action === 'stuck') {
                    stop = 'form-' + action;
                } else if (action === 'wait') {
                    endTurn();
                } else if (doFormation(action)) {
                    did = 'form';
                } else {
                    stop = 'form-stuck';
                }
            } else if (nav.kind === 'explore' && game.exploreGold(p)) {
                // Gold on or next to its cell, exploring: it takes it (see Navigation.js),
                // with the points, else the turn ends to wait for them.
                if (!game.canAfford(p, game.takeCost(p))) {
                    endTurn();
                } else if (game.playerTake(p, game.exploreGold(p).id)) {
                    did = 'take';
                } else {
                    stop = 'nav-blocked';
                }
            } else {
                const route = navRoute(p);
                if (!route) {
                    stop = nav.kind === 'goto' ? 'nav-no-route' : 'nav-explored';
                } else {
                    // The step on, if it can make it, points or not (dear going costs more:
                    // see Combat.moveCost). Without the points, the turn ends, to wait for them.
                    const [x, y] = route[0],
                        move = game.findMove(p, x, y, 'follow', false),
                        // A shut door on the way: the step opens it (see Fixtures.stepAction).
                        opens = game.stepAction(p, x, y);
                    if (!game.canAfford(p, move && !move.attack ? game.moveCost(p, move) : undefined)) {
                        endTurn();
                    } else if (opens && game.playerAct(p, x, y, 'follow')) {
                        did = 'open';
                    } else if (move && !move.attack && game.playerAct(p, x, y, 'follow')) {
                        did = 'step';
                    } else {
                        const action = game.planUntangle(p, navField(p), nav.visited)?.[0],
                            q = action && game.pieces.get(action.id);
                        if (!action) {
                            stop = 'nav-blocked';
                        } else if (!game.canAfford(q, action.kind === 'jump' || action.kind === 'swap' ? game.actionCost(q) :
                            game.moveCost(q, game.findMove(q, action.x, action.y, action.kind, false) ?? {})) ||
                            (action.kind === 'swap' && !game.canMove(game.pieces.get(action.other)))) {
                            // Its action is in a turn to come.
                            endTurn();
                        } else if (doPlanned(action)) {
                            did = 'untangle';
                        } else {
                            stop = 'nav-blocked';
                        }
                    }
                }
            }
            if (did) {
                gameView.afterTurn();
                if (did === 'step' || did === 'untangle') nav.visited.add(game.swarmKey(p));
                if (nav.kind === 'goto' && p.x === nav.target[0] && p.y === nav.target[1]) {
                    stop = 'nav-arrived';
                }
            }
            stop ||= navStopReason();
            // (An enemy in view doesn't end a rest: you end the turns yourself, then.)
            if (stop === 'nav-enemy' && nav.kind === 'rest') stop = 'rest-enemy';
            // A step (or a door opened) that leaves the piece without the points for another
            // ends the turn with it (so the turn is one beat, below).
            if (!stop && (did === 'step' || did === 'open') && game.turn === turn && !game.canMove(p)) {
                endTurn();
            }
            if (stop) {
                stopNav(stop === 'nav-over' ? '' : stop);
            } else {
                // The next step once what's shown has played; and a turn takes at least a
                // beat (a step's time), even one where nothing you can see happens, so the
                // pace is the same whatever's out of sight, and you see the points come back.
                const {ANIM} = pkg.cfg,
                    beat = pkg.animMs(ANIM.MOVE_MS),
                    wait = Math.max(game.animationEnd() - performance.now(), ANIM.on ? 0 : beat, game.turn !== turn ? beat : 0);
                nav.timer = setTimeout(navStep, wait + 20);
            }
        },
        
        /*  The selected piece goes: kind 'goto' (to target, [x, y]) or 'explore' (on toward
            the nearest place you haven't seen, again and again); or its swarm (its whole
            tree) gets into formation: kind 'snake' (with it at the head) or 'tree'; or it
            rests: kind 'rest' (the turns go by till it's done: see Needs.js). */
        startNav = (kind, target) => {
            const p = game.getSelected();
            stopNav('');
            cancelModes();
            if (p && !game.over) {
                // The swarm: p's whole tree, and for a formation, the groups cut loose from it
                // by the last one, if it stopped before it was done.
                const topOf = q => game.parent(q) ? topOf(game.parent(q)) : q,
                    root = topOf(p),
                    loose = lastForm?.root === root.id ? lastForm.ids : [],
                    ids = game.piecesOf('player').filter(q => topOf(q) === root || loose.includes(topOf(q).id)).map(q => q.id);
                nav = {kind, target, id:p.id, enemies:enemiesInSight(), hp:playerHp(), timer:null, visited:new Set(), root:root.id, ids};
                if (kind === 'snake' || kind === 'tree') lastForm = {root:root.id, ids};
                navStep();
            }
        },
        
        // The side of the board each move key goes to, for W and X (see stepUpDown).
        SIDE_OF_KEY = {q:0, z:0, Numpad7:0, Numpad1:0, e:1, c:1, Numpad9:1, Numpad3:1},
        
        /*  Your piece p steps (or attacks) into (x, y), in mode (see Game.playerAct); or, into
            a container in the way (a chest), opens it, if it's shut, and its inventory (see
            Fixtures.containerStep). Returns whether it did anything. */
        stepInto = (p, x, y, mode) => {
            const box = game.containerStep(p, x, y);
            if (box) openInventory(p);
            return box ?? game.playerAct(p, x, y, mode);
        },
        
        // Moves (or attacks with) the selected piece by d, [dx, dy]. Returns whether it did.
        stepSelected = d => {
            const sel = game.getSelected();
            let retval = false;
            if (sel && stepInto(sel, sel.x + d[0], sel.y + d[1])) {
                gameView.afterTurn();
                retval = true;
            }
            return retval;
        },
        
        /*  W and X: up or down, going to the left (Q or Z) and right (E or C) in turn so
            the swarm heads straight up or down, or to the other side if the next one is
            blocked. Each step, from these keys or the others, makes the other side next, so
            W then X comes back to where it started. */
        stepUpDown = up => {
            const sel = game.getSelected(),
                dirs = up ? [[0, -1], [1, -1]] : [[-1, 1], [0, 1]],
                legal = sel ? game.legalMoves(sel) : [],
                side = [upDownSide, 1 - upDownSide].find(s => legal.some(m => m.dx === dirs[s][0] && m.dy === dirs[s][1]));
            if (side !== undefined && stepSelected(dirs[side])) upDownSide = 1 - side;
        },
        
        cancelModes = () => {
            V.placeMode = false;
            V.attachMode = false;
            V.swapMode = false;
            V.jumpMode = false;
            V.attackMode = false;
            V.useMode = false;
            V.useChoice = null;
            V.gotoMode = false;
            V.menuOpen = false;
            draw();
        },
        
        // Centres the board on the core, or on the start cell if the core is gone. Animated
        // unless animate is false.
        centerOn = (animate = true) => {
            const p = game.getPlayerCore() ?? {x:0, y:0};
            V.panTo(...pkg.hex.center(p.x, p.y), animate !== false);
        },
        
        INFO_WIDTH = 300,
        
        /*  A goal or penalty as a line of the info panel, with its state: [text, colour].
            Good is a goal met or a penalty avoided; bad and locked can't be put right. */
        objectiveLine = (o, state) => {
            const good = pkg.goals.isGood(o, state),
                status = o.kind === 'goal' ? (good ? 'met' : state.locked ? 'failed' : 'unmet') : (good ? 'avoided' : state.locked ? 'failed' : 'incurred');
            let text = o.kind === 'goal' ? o.name : i18n('objective-penalty', o.name);
            if (!o.required) text = i18n('objective-optional', text);
            if (state.locked) text = i18n('objective-locked', text);
            return [
                i18n('objective-' + o.kind + '-' + status) + ' ' + text,
                good ? colorText : state.locked || o.kind === 'penalty' ? colorError : colorTextMuted
            ];
        },
        
        HUD_LABEL_WIDTH = 64,  // a line's label, right aligned
        HUD_GAP = 6,           // between its label and what's after it, and a bar and its value
        HUD_BAR_WIDTH = 120,
        HUD_BAR_HEIGHT = 6,
        HUD_VALUE_X = HUD_LABEL_WIDTH + HUD_GAP, // where a line's value starts (a bar, on a bar's line)
        
        /*  A line of the info panel: its label, right aligned (so the labels line up at
            their right), and after it its value, left aligned (so the values line up at
            their left), in valueColor. */
        HudLine = new JSClass('HudLine', View, {
            initNode: function(parent, attrs) {
                const self = this,
                    {label, valueColor = colorText} = attrs;
                delete attrs.label;
                delete attrs.valueColor;
                attrs.width = INFO_WIDTH;
                attrs.height = 16;
                
                self.callSuper(parent, attrs);
                
                new PlainText(self, {
                    y:2, width:HUD_LABEL_WIDTH, text:label, textAlign:'right',
                    fontSize:fontSizeMedium, textColor:colorTextMuted, whiteSpace:'nowrap'
                });
                self._value = self.makeValue(valueColor);
            },
            
            /** @private Its value's text, at x. */
            makeValue: function(textColor, x = HUD_VALUE_X) {
                return new PlainText(this, {
                    x, width:this.width - x, fontSize:fontSizeMedium, fontFamily:fontFamilyMono, textColor, whiteSpace:'nowrap'
                });
            },
            
            update: function(text) {this._value.setText(text);}
        }),
        
        /*  A line of the info panel for one of the selected piece's numbers: its label, a
            bar (in color: a CSS variable) filled as far as it is from 0 to its max, and its
            value ("12/15"). The bar can have marks: a dash at each whole point (AP), or
            where a need's lower and upper are. */
        HudBar = new JSClass('HudBar', HudLine, {
            initNode: function(parent, attrs) {
                const self = this,
                    {color} = attrs;
                delete attrs.color;
                
                self.callSuper(parent, attrs);
                
                self._track = new View(self, {
                    x:HUD_VALUE_X, y:3 + (self.height - HUD_BAR_HEIGHT) / 2, width:HUD_BAR_WIDTH, height:HUD_BAR_HEIGHT,
                    bgColor:'var(--grid)', roundedCorners:2
                });
                // (Past whole, in a lighter colour: see show)
                self._partial = new View(self._track, {
                    height:HUD_BAR_HEIGHT, bgColor:`var(${color}-partial, transparent)`, roundedCorners:2
                });
                self._fill = new View(self._track, {height:HUD_BAR_HEIGHT, bgColor:`var(${color})`, roundedCorners:2});
                self._marks = [];
            },
            
            makeValue: function(textColor) {return this.callSuper(textColor, HUD_VALUE_X + HUD_BAR_WIDTH + HUD_GAP);},
            
            /*  Shows value of max (as text: shown, in textColor, if given), with marks at the
                fractions marks (of the bar's width). Given whole, the bar's colour goes only
                to that, and from there to value in its lighter colour (its colour's CSS
                variable with "-partial": AP's part of a point). */
            show: function(value, max, text, marks = [], {whole = value, textColor = colorText} = {}) {
                const self = this,
                    track = self._track,
                    width = v => track.width * Math.min(1, Math.max(0, max > 0 ? v / max : 0));
                self._partial.setWidth(width(value));
                self._fill.setWidth(width(Math.min(whole, value)));
                self._value.setText(text);
                self._value.setTextColor(textColor);
                while (self._marks.length < marks.length) {
                    self._marks.push(new View(track, {width:1, height:HUD_BAR_HEIGHT, bgColor:'var(--bg)'}));
                }
                self._marks.forEach((m, i) => {
                    m.setVisible(i < marks.length);
                    if (i < marks.length) m.setX(Math.round(track.width * marks[i]) - 0.5);
                });
                self.setVisible(true);
            }
        }),
        
        /*  The stats that don't fit in the header: the map and its seed, the selected
            piece (its name and level, then bars for its AP, HP, thirst, hunger, fatigue
            and XP), and the map's goals and penalties with how each stands. */
        InfoPanel = new JSClass('InfoPanel', View, {
            initNode: function(parent, attrs) {
                const self = this;
                attrs.width ??= INFO_WIDTH;
                self.callSuper(parent, attrs);
                
                self.getIDS().pointerEvents = 'none'; // Let clicks go through to the map.
                
                self.selected = new HudLine(self, {label:i18n('info-selected'), valueColor:colorAccent});
                // (Colours as the bars by the pieces: see index.html.)
                self.bars = Object.fromEntries([
                    ['ap', '--ap-bar'], ['hp', '--hp-bar'], ...NEEDS.map(n => [n, `--${n}-bar`]), ['xp', '--xp-bar']
                ].map(([key, color]) => [key, new HudBar(self, {label:i18n('info-bar-' + key), color})]));
                
                new View(self, {height:padding/2});
                
                self.mapInfo = new HudLine(self, {label:i18n('info-map')});
                
                new View(self, {height:padding/2});
                
                self.goalRows = [];
                
                new M.SpacedLayout(self, {axis:'y', inset:padding/2, spacing, outset:padding/2, collapseParent:true});
            },
            
            update: function() {
                const self = this,
                    sel = game.getSelected(),
                    bars = self.bars;
                self.mapInfo.update(game.gameMap ? i18n('info-map-value', game.gameMap.name, game.seed ?? i18n('info-none')) : i18n('info-none'));
                for (const bar of Object.values(bars)) bar.setVisible(false);
                if (sel) {
                    // (Your core by its name; another piece by its own, if it has one, or as linked or not.)
                    const name = sel.id === game.playerCoreId || sel.name ? logName(game.whoOf(sel), true) :
                        i18n(sel.parentId ? 'info-linked' : 'info-detached');
                    self.selected.update(i18n('info-selected-value', name, sel.level));
                    // AP, with a dash at each whole point
                    const pool = game.apMax(sel),
                        dashes = [];
                    for (let k = AP_UNIT; k < pool; k += AP_UNIT) dashes.push(k / pool);
                    bars.ap.show(
                        sel.ap, pool, formatAp(sel.ap) + '/' + formatAp(pool), dashes, {whole:Math.floor(sel.ap / AP_UNIT) * AP_UNIT}
                    );
                    bars.hp.show(sel.hp, sel.maxHp, Math.max(0, sel.hp) + '/' + sel.maxHp);
                    // Each need, with marks at its lower and upper (see Needs.js)
                    for (const n of NEEDS) {
                        const v = game.needValue(sel, n);
                        if (v != null) {
                            const {lower, upper, max} = game.needBounds(sel, n);
                            // Its value green while it does the piece good, red while it does it harm
                            const effect = ['Recovery', 'Hp', 'Stats'].reduce((t, what) => t + game.needEffect(sel, n, what), 0),
                                text = Math.floor(v / NEED_UNIT) + '/' + Math.floor(max / NEED_UNIT);
                            bars[n].show(v, max, text, [lower / max, upper / max], {
                                textColor:effect > 0 ? colorSuccess : effect < 0 ? colorError : colorText
                            });
                        }
                    }
                    const toLevel = game.xpRule('xpToLevel', sel);
                    bars.xp.show(sel.xp, toLevel, formatXp(sel.xp) + '/' + formatXp(toLevel));
                } else {
                    self.selected.update(i18n('info-none'));
                }
                
                // For each of the map's objectives, its name and state, then in small text
                // its description and progress. Made again when the map changes.
                const list = game.getMapObjectives();
                if (self._rowsFor !== list) {
                    self._rowsFor = list;
                    for (const r of self.goalRows) {
                        r.name.destroy();
                        r.description.destroy();
                        r.progress.destroy();
                    }
                    const textAttrs = {x:HUD_VALUE_X, width:INFO_WIDTH - HUD_VALUE_X};
                    self.goalRows = list.map(o => ({
                        name:new PlainText(self, {...textAttrs, fontSize:fontSizeMedium, whiteSpace:'nowrap'}),
                        description:new PlainText(self, {
                            ...textAttrs, x:HUD_VALUE_X, width:INFO_WIDTH - HUD_VALUE_X, text:o.description, visible:!!o.description,
                            fontSize:fontSizeSmall, textColor:colorTextMuted, whiteSpace:'normal'
                        }),
                        progress:new PlainText(self, {
                            ...textAttrs, x:HUD_VALUE_X, width:INFO_WIDTH - HUD_VALUE_X, visible:!!o.progress,
                            fontSize:fontSizeSmall, fontFamily:fontFamilyMono, textColor:colorText, whiteSpace:'nowrap'
                        })
                    }));
                }
                list.forEach((o, i) => {
                    const state = game.objectives[i],
                        [text, color] = objectiveLine(o, state),
                        row = self.goalRows[i];
                    row.name.setText(text);
                    row.name.setTextColor(color);
                    row.progress.setText(state.progress);
                });
            }
        });
    
    /*  What gets stored into hc.app. This is myt root view with a header bar across the 
        top and the game below it. Handles the keyboard, the dialogs and setting changes. */
    pkg.App = new JSClass('App', View, {
        include: [M.RootView, M.SizeToWindow],
        
        
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            appView = pkg.app = this;
            
            attrs.minWidth = 360;
            attrs.minHeight = 560;
            
            appView.callSuper(parent, attrs);
            
            // For tests and the console.
            appView.game = game;
            
            gameView = appView.gameView = new pkg.GameView(appView, {
                percentOfParentWidth:100, percentOfParentHeight:100
            }, [M.SizeToParent]);
            appView.buildHdrView(new WideView(appView, {bgColor:colorHeaderBg, height:HEADER_HEIGHT, pointerEvents:'none'}));
            appView.buildFtrView(new WideView(appView, {bgColor:colorHeaderBg, height:FOOTER_HEIGHT, pointerEvents:'none', valign:'bottom'}));
            
            const hudY = HEADER_HEIGHT + padding;
            infoPanel = new InfoPanel(appView, {x:padding, y:hudY});
            
            // The combat log: its last lines, newest at the bottom, over the board's bottom
            // left; clicks go through it. Shown unless the combatLog preference is off.
            logTxt = new PaddedPlainText(appView, {
                x:padding, valign:'bottom', valignOffset:FOOTER_HEIGHT + padding, width:LOG_WIDTH,
                padding:padding/2, visible:false,
                textColor:colorText, fontSize:fontSizeSmall, fontFamily:fontFamilyMono, whiteSpace:'pre-wrap'
            }, [{
                update: function() {
                    const log = game.combatLog,
                        last = log[log.length - 1],
                        shown = pkg.cfg.COMBAT_LOG && !!last;
                    if (shown && (this._last !== last || this._count !== log.length)) {
                        this._last = last;
                        this._count = log.length;
                        this.setText(log.slice(-LOG_LINES).map(logLine).join('\n'));
                        this.sizeViewToDom();
                    }
                    this.setVisible(shown);
                }
            }]);
            logTxt.getIDS().pointerEvents = 'none';
            pieceMenu = new pkg.PieceMenu(gameView, {items:menuItems(), onPick:() => {V.menuOpen = false;}});
            
            statusTxt = new PaddedPlainText(appView, {
                y:hudY, align:'right', alignOffset:padding,
                padding, visible:false,
                textColor:colorText, fontSize:fontSizeMedium
            }, [{
                /*  Updates the overlays, once per frame. */
                update: function() {
                    let status = '';
                    // Why going stopped gives way once you point at another cell.
                    if (navNote && !(V.hover?.x === navNoteAt?.x && V.hover?.y === navNoteAt?.y)) {
                        navNote = '';
                    }
                    if (V.placeMode) {
                        status = i18n('status-place');
                    } else if (V.attachMode) {
                        status = i18n('status-attach');
                    } else if (V.swapMode) {
                        status = i18n('status-swap');
                    } else if (V.jumpMode) {
                        status = i18n('status-jump');
                    } else if (V.attackMode) {
                        status = i18n('status-attack');
                    } else if (V.useMode) {
                        status = i18n('status-use');
                    } else if (V.gotoMode) {
                        status = i18n('status-goto');
                    } else if (nav?.kind === 'snake' || nav?.kind === 'tree') {
                        // (Going somewhere or resting, what's under the pointer shows, as ever.)
                        status = i18n('status-forming');
                    } else if (navNote) {
                        status = navNote;
                    } else if (V.hover) {
                        // A named enemy you can see under the pointer: what it is, and its status
                        // effects. A solid, or a fixture you know of that can be broken: what
                        // it is and how tough. A hole, or another fixture you know of: what it
                        // is. Its floor: what it is, and its cost.
                        const at = game.pieceAt(V.hover.x, V.hover.y),
                            enemy = at?.owner === 'enemy' && pkg.enemies.get(at.enemyId ?? 'creeper'),
                            sel = game.getSelected(),
                            tile = game.tileAt(V.hover.x, V.hover.y),
                            solid = tile?.kind === TILE_TYPE_SOLID ? pkg.solids.get(tile.subtype) : null,
                            fixture = game.fixtureAt(V.hover.x, V.hover.y),
                            other = fixture ? game.fixtureType(fixture) : tile?.kind === TILE_TYPE_HOLE ? pkg.holes.get(tile.subtype) : null,
                            known = !game.cellsInSight() || game.seenCells.has(game.key(V.hover.x, V.hover.y));
                        if (enemy && (!game.cellsInSight() || game.cellsInSight().has(game.key(V.hover.x, V.hover.y)))) {
                            // With one of your pieces selected, then how it and the enemy
                            // would do against each other.
                            status = enemy.description ? i18n('status-tile', enemy.name, enemy.description) : enemy.name;
                            if (formatEffects(at)) {
                                status = i18n('status-tile', status, formatEffects(at));
                            }
                            if (sel?.owner === 'player') {
                                status = i18n('status-odds', status, game.hitChance(sel, at), formatRange(game.damageAgainst(sel, at)),
                                    game.hitChance(at, sel), formatRange(game.damageAgainst(at, sel)));
                                // Who's flanked (see Combat.flanking), as the odds have it
                                for (const [who, q] of [['it', at], ['you', sel]]) {
                                    const f = game.flanking(q);
                                    if (f.adj) status += ' · ' + i18n('status-flanked-' + who, f.count, signed(f.adj));
                                }
                            }
                        } else if (known) {
                            if (solid) {
                                status = i18n('status-solid', solid.name, solid.material.name, tile.hp, solid.hp, solid.dr);
                                if (solid.opacity < 100) {
                                    status += i18n('status-opacity', Math.round(solid.opacity));
                                }
                            } else if (fixture?.hp != null && other.material) {
                                // A fixture that can be broken: as a solid, and how much it
                                // blocks sight if it does.
                                const opacity = game.fixtureOpacity(fixture);
                                status = i18n('status-solid', other.name, other.material.name, fixture.hp, other.hp, other.material.hardness);
                                if (opacity > 0 && opacity < 100) {
                                    status += i18n('status-opacity', Math.round(opacity));
                                }
                            } else if (other) {
                                status = other.description ? i18n('status-tile', other.name, other.description) : other.name;
                            }
                            // A fixture's state, in words (a door's "shut, barred": see
                            // Fixtures.fixtureDescription).
                            const words = fixture ? game.fixtureDescription(fixture) : [];
                            if (words.length) {
                                status = i18n('status-tile', status, words.join(', '));
                            }
                            // A floor (a floor tile, or the map's base floor where there's no
                            // tile): what it is and, if it isn't 1, what a step onto it costs
                            // (after any fixture on it).
                            const floor = tile?.kind === TILE_TYPE_FLOOR ? pkg.floors.get(tile.subtype) : !tile ? game.baseFloor() : null;
                            if (floor) {
                                // (Times a fixture's you know of, if it isn't in the way.)
                                const cost = fixture && !game.fixtureBlocks(fixture.x, fixture.y) ? floor.moveCost * game.fixtureValue(fixture, 'moveCost') : floor.moveCost,
                                    // (And what standing on it does: see Solids.js, floors.)
                                    footing = [
                                        floor.offenseAdj ? i18n('status-floor-offense', signed(floor.offenseAdj)) : '',
                                        floor.defenseAdj ? i18n('status-floor-defense', signed(floor.defenseAdj)) : '',
                                        floor.noJump ? i18n('status-floor-no-jump') : ''
                                    ].filter(Boolean).join(', '),
                                    rounded = Math.round(cost * 100) / 100,
                                    named = cost === 1 ? floor.name : i18n('status-floor', floor.name, rounded),
                                    what = footing ? named + ' · ' + footing : named;
                                status = status ? status + ' · ' + what : floor.description ? i18n('status-tile', what, floor.description) : what;
                            }
                            // What's on the ground there (see Items.js).
                            const onGround = game.groundAt(V.hover.x, V.hover.y)?.inventory.items ?? [];
                            if (onGround.length) {
                                const what = i18n('status-ground', onGround.map(it => game.itemLabel(it)).join(', '));
                                status = status ? status + ' · ' + what : what;
                            }
                        }
                    }
                    if (this.text !== status) {
                        this.setText(status);
                        this.sizeViewToDom();
                    }
                    this.setVisible(!!status);
                }
            }]);
            
            // Capture phase: myt's global key handling stops keydown from bubbling.
            window.addEventListener('keydown', appView._keyDown.bind(appView), true);
            // The canvas is sized when it changes size, once it's laid out: a window resize
            // comes before the layout (so it would get the size before, and the canvas would
            // show stretched), and the canvas can change size without one. A window resize
            // still catches a change of pixel ratio alone (as moving to another screen).
            new ResizeObserver(V.resize).observe(V.canvas);
            window.addEventListener('resize', () => {
                if ((window.devicePixelRatio || 1) !== V.dpr) V.resize();
            });
            
            game.reset(); // With the stored settings, now they're in effect.
            
            // Once the data has loaded (it has the materials and solids a game needs), carry on 
            // with the saved game, if there is one, or else show the default map's brief. ready 
            // is true once either is done. Help follows on a first visit.
            const whenReady = () => {
                appView.ready = true;
                if (!hasSeenHelp()) appView.openHelp();
            };
            appView.ready = false;
            persistenceMgr = new pkg.PersistenceManager(game);
            maps.loadIndex(index => {
                if (persistenceMgr.hasSave()) {
                    appView.loadSave();
                    whenReady();
                } else if (index) {
                    appView.briefMap(index.defaultMap, whenReady);
                } else {
                    whenReady();
                }
            });
            updateLastSaved();
            
            V.resize();
            centerOn(false);
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        centerOn,
        
        buildHdrView: hdrView => {
            hdrView.setTextColor(colorHeaderText);
            
            new PlainText(hdrView, {text:i18n('game-title'), fontSize:fontSizeVeryLarge, fontWeight:'bold', fontFamily:fontFamilyMono});
            
            new Spacer(hdrView);
            
            const statAttrs = {textColor:colorHeaderText, valueTextColor:colorBtn};
            turnView = new LabeledValue(hdrView, {label:i18n('lbl-turn'), ...statAttrs});
            goldView = new LabeledValue(hdrView, {label:i18n('lbl-gold'), tooltip:i18n('tip-gold'), ...statAttrs});
            
            new Spacer(hdrView);
            
            saveBtn = new IconBtn(hdrView, {icon:'save', label:i18n('lbl-save')}, [{
                doActivated:appView.confirmSave
            }]);
            exportBtn = new IconBtn(hdrView, {icon:'download', label:i18n('lbl-export'), tooltip:i18n('tip-export')}, [{
                doActivated: () => {
                    if (game.canSave()) {
                        persistenceMgr.export();
                        updateLastSaved();
                    }
                }
            }]);
            new IconBtn(hdrView, {icon:'upload', label:i18n('lbl-import'), tooltip:i18n('tip-import')}, [{
                doActivated:appView.confirmImport
            }]);
            new IconBtn(hdrView, {icon:'map', label:i18n('lbl-maps'), tooltip:i18n('tip-maps')}, [{
                doActivated:appView.openMaps
            }]);
            new IconBtn(hdrView, {icon:'rotate-ccw', label:i18n('lbl-new-game'), tooltip:i18n('tip-new-game')}, [{
                doActivated:appView.briefNewGame
            }]);
            
            new PlainText(hdrView, {text:ICON_SEPARATOR});
            
            new IconBtn(hdrView, {icon:'settings', label:i18n('tip-settings'), tooltip:i18n('tip-settings')}, [{
                doActivated:appView.openSettings
            }]);
            new IconBtn(hdrView, {icon:'circle-help', label:i18n('lbl-help'), tooltip:i18n('tip-help')}, [{
                doActivated:appView.openHelp
            }]);
            
            new PlainText(hdrView, {text:ICON_SEPARATOR});
            
            // GitHub's mark, linking to the project in a new tab.
            new IconBtn(hdrView, {iconUrl:GITHUB_MARK_URL, iconSize:20, label:i18n('tip-github'), tooltip:i18n('tip-github')}, [{
                doActivated: () => {window.open(GITHUB_URL, '_blank', 'noopener');}
            }]);
            
            new ResizeLayout(hdrView, {inset:padding, spacing:spacing, outset:padding});
            new ConstantLayout(hdrView, {targetAttrName:'valign', targetValue:'middle'});
            new ConstantLayout(hdrView, {targetAttrName:'pointerEvents', targetValue:'auto'});
        },
        
        buildFtrView: ftrView => {
            ftrView.setTextColor(colorHeaderText);
            
            new Spacer(ftrView);
            
            endTurnBtn = new Btn(ftrView, {buttonType:'solid', text:i18n('btn-end-turn'), fontSize:fontSizeMedium, tooltip:i18n('tip-end-turn')}, [{
                doActivated:endTurn
            }]);
            
            new IconBtn(ftrView, {icon:'locate-fixed', label:i18n('lbl-center'), tooltip:i18n('tip-center')}, [{
                doActivated:centerOn
            }]);
            new IconBtn(ftrView, {icon:'scroll-text', label:i18n('lbl-log'), tooltip:i18n('tip-log')}, [{
                doActivated:toggleLog
            }]);
            
            new Spacer(ftrView);
            
            new ResizeLayout(ftrView, {inset:padding, spacing:spacing, outset:padding});
            new ConstantLayout(ftrView, {targetAttrName:'valign', targetValue:'middle'});
            new ConstantLayout(ftrView, {targetAttrName:'pointerEvents', targetValue:'auto'});
        },
        
        /*  Called once per frame, as the board is drawn: updates the header and overlays,
            and offers a new game once the core is destroyed. */
        update: () => {
            turnView.update(game.turn);
            goldView.update(game.goldHeld());
            const gameOver = game.over;
            
            endTurnBtn.setDisabled(gameOver);
            // (Not till the saveLockout rule's turns have gone by since the last save: see
            // Game.canSave.)
            const canSave = game.canSave();
            saveBtn.setDisabled(!canSave);
            exportBtn.setDisabled(!canSave);
            if (game.turn !== lastTurnShown) {
                lastTurnShown = game.turn;
                updateLastSaved();
            }
            
            // The selected piece's menu, beside it while it's open.
            const sel = game.getSelected();
            if (V.menuOpen && (!sel || gameOver)) V.menuOpen = false;
            pieceMenu.setVisible(V.menuOpen);
            if (V.menuOpen) {
                pieceMenu.refresh();
                pieceMenu.placeNear(...V.cellCenter(sel.x, sel.y), V.cam.size);
            }
            // What to do to a fixture, beside it, while that's being chosen (see Use): a menu
            // made for each choice, of the actions the selected piece can do to it then.
            if (V.useChoice && (!sel || gameOver)) V.useChoice = null;
            if (actionMenu && actionMenu.choice !== V.useChoice) {
                actionMenu.destroy();
                actionMenu = null;
            }
            if (V.useChoice && !actionMenu) {
                actionMenu = makeActionMenu(sel, V.useChoice);
                actionMenu.choice = V.useChoice;
            }
            if (actionMenu) {
                actionMenu.refresh();
                actionMenu.placeNear(...V.cellCenter(V.useChoice.x, V.useChoice.y), V.cam.size);
                actionMenu.setVisible(true);
            }
            
            
            infoPanel.update();
            logTxt.update();
            statusTxt.update();
            
            if (game.over && !gameOverShown) {
                gameOverShown = true;
                // Use a timeout to give any animations or other gameplay effects a chance to
                // finish (the enemies' moves may still be playing). It's a more appealing UX
                // this way.
                setTimeout(() => {
                    if (game.outcome === 'won') {
                        openConfirmMsgDialog(
                            i18n('dlg-won-title'),
                            i18n('dlg-won-msg', game.gameMap.name, game.turn, game.lootTaken),
                            () => {appView.briefNewGame();},
                            () => {appView.openMaps();},
                            i18n('btn-play-again'), i18n('btn-maps')
                        );
                    } else {
                        // Lost, to the core being destroyed or to a goal or penalty. With a
                        // save, closing loads it instead.
                        const hasSave = persistenceMgr.hasSave(),
                            by = game.getMapObjectives()[game.lostBy];
                        openConfirmMsgDialog(
                            i18n(by ? 'dlg-lost-title' : 'dlg-game-over-title'),
                            by ? i18n('dlg-lost-' + by.kind + '-msg', by.name, game.lootTaken, game.turn) : i18n('dlg-game-over-msg', game.lootTaken, game.turn),
                            () => {appView.briefNewGame();},
                            hasSave ? () => {appView.loadSave();} : null,
                            i18n('btn-play-again'), hasSave ? i18n('btn-load-save') : I18N_CLOSE_BTN
                        );
                    }
                }, 500 + Math.max(0, game.animationEnd() - performance.now()));
            }
        },
        
        /*  A key or a click: stops the selected piece going somewhere by itself, if it is,
            and returns true if so (the key or click does nothing else). Clears why it last
            stopped either way. */
        interrupt: () => {
            const going = !!nav;
            stopNav('');
            return going;
        },
        
        /*  Go to: the selected piece sets off for cell c. */
        goTo: c => {startNav('goto', [c.x, c.y]);},
        
        stepInto: (p, x, y, mode) => stepInto(p, x, y, mode),
        
        newGame: () => {
            stopNav('');
            gameOverShown = false;
            V.placeMode = false;
            V.attachMode = false;
            V.swapMode = false;
            V.jumpMode = false;
            V.attackMode = false;
            V.useMode = false;
            V.useChoice = null;
            V.gotoMode = false;
            V.menuOpen = false;
            game.reset();
            centerOn(false);
        },
        
        /*  Replaces this game with the saved one. If the save can't be used, it's cleared,
            this game carries on, a dialog says why, and then the maps are shown to choose
            one to play instead. */
        loadSave: () => {
            const problem = persistenceMgr.restore();
            if (problem) {
                openAckMsgDialog(i18n('dlg-restore-failed-title'), i18n('dlg-restore-failed-msg', problem));
                updateLastSaved();
                openWhenClear(appView.openMaps);
                return;
            }
            afterLoad();
        },
        
        /*  Asks first, since it replaces the game and the save, then asks for a save file. */
        confirmImport: () => {
            openConfirmMsgDialog(i18n('dlg-import-title'), i18n('dlg-import-msg'), () => {
                hiddenSaveFileImporter ??= new M.HiddenJSONImporter(appView, null, [{
                    processJSON: json => {
                        const problem = persistenceMgr.importRecord(json);
                        updateLastSaved();
                        if (problem) {
                            openAckMsgDialog(i18n('dlg-import-failed-title'), i18n('dlg-import-failed-msg', problem));
                        } else {
                            afterLoad();
                            openAckMsgDialog(i18n('dlg-import-succeeded-title'), i18n('dlg-import-succeeded-msg'));
                        }
                    },
                    handleJSONParsingError: function(err) {
                        this.callSuper(err);
                        openAckMsgDialog(i18n('dlg-import-failed-title'), i18n('dlg-import-not-save-msg'));
                    }
                }]);
                hiddenSaveFileImporter.promptForFile();
            });
        },
        
        /*  Asks first, since it replaces any existing save. */
        confirmSave: () => {
            if (!game.canSave()) return;
            openConfirmMsgDialog(i18n('dlg-save-title'), i18n('dlg-save-msg'), () => {
                const saved = persistenceMgr.save();
                updateLastSaved();
                openAckMsgDialog(
                    i18n(saved ? 'dlg-save-succeeded-title' : 'dlg-save-failed-title'),
                    i18n(saved ? 'dlg-save-succeeded-msg' : 'dlg-save-failed-msg')
                );
            });
        },
        
        /*  Loads a map and shows its brief. Start goes on to create your character (see
            createCharacter), then begins a new game in it (with its rules and components)
            with the seed shown and that character; Cancel leaves the game as it is. If the map
            can't be loaded, a dialog says so and the game carries on. callback, if given,
            is called once it's done, whichever way. */
        briefMap: (id, callback) => {
            maps.loadMap(id, gameMap => {
                if (!gameMap) {
                    openAckMsgDialog(i18n('dlg-map-failed-title'), i18n('dlg-map-failed-msg', id));
                    callback?.();
                    return;
                }
                openWhenClear(() => {
                    mapBrief ??= new pkg.MapBrief(appView);
                    mapBrief.show(gameMap, {
                        seed:Number.isInteger(gameMap.seed) ? gameMap.seed : pkg.randomSeed(),
                        underway:!game.over && game.turn > 1,
                        // Then your character (Cancel there goes back to the brief).
                        onStart: seed => {
                            createCharacter(gameMap, ch => {
                                const {name, rules, tileGenerator, spawnGenerator, enemyAI, objectives} = gameMap;
                                game.gameMap = {id, name, rules, tileGenerator, spawnGenerator, enemyAI, objectives};
                                game.seed = seed;
                                game.character = ch;
                                appView.newGame();
                                callback?.();
                            }, () => {
                                appView.briefMap(id, callback);
                            });
                        },
                        onCancel: () => {
                            callback?.();
                        }
                    });
                });
            });
        },
        
        /*  The brief for the map being played, or a new game straight away when there are
            no maps. */
        briefNewGame: () => {
            if (game.gameMap) {
                appView.briefMap(game.gameMap.id);
            } else {
                appView.newGame();
            }
        },
        
        /*  Called when a preference changes, so the game reflects it at once. */
        notifySettingChanged: (_id, _value) => {
            draw();
        },
        
        
        // Opening Dialogs /////////////////////////////////////////////////////
        openMaps: () => {
            mapsDialog ??= new pkg.MapsDialog(appView, {onPlay:id => {appView.briefMap(id);}});
            mapsDialog.show(game.gameMap?.id);
            return mapsDialog;
        },
        
        openSettings: () => {
            settingsDialog ??= new pkg.SettingsDialog(appView);
            settingsDialog.show();
            return settingsDialog;
        },
        
        openHelp: () => {
            pkg.loadTxt(DATA_BASE_DIR + 'help.txt', (success, txt) => {
                if (success) {
                    markHelpSeen();
                    openAckMsgDialog(i18n('dlg-help-title'), txt, null, null, I18N_CLOSE_BTN);
                }
            });
        },
        
        
        // Keyboard ////////////////////////////////////////////////////////////
        /*  Keys that are handled here are stopped (stopPropagation) so a focused button
            doesn't act on them too, except Enter and Space in the open menu, which are for
            its focused item.
            @private */
        _keyDown: function(e) {
            if (e.metaKey || e.ctrlKey || e.altKey || isAnyShowing()) return;
            
            const k = keyOf(e),
                handled = () => {
                    e.preventDefault();
                    e.stopPropagation();
                };
            if (this.interrupt()) {
                handled();
            } else if (k === 's') {
                handled();
                centerOn();
            } else if (k === 'k') {
                handled();
                toggleLog();
            } else if (!game.over) {
                if (k === 'Escape') {cancelModes(); return;}
                // The selected piece's menu items, by key.
                const item = MENU_KEYS[k] && menuItems().find(it => it.id === MENU_KEYS[k]);
                if (item) {
                    if (item.enabled()) {
                        V.menuOpen = false;
                        item.run();
                    }
                    return;
                }
                if (V.menuOpen && k !== ' ') {
                    // The menu: arrows and Tab move between its items (and Enter picks one;
                    // Space ends the turn, as ever: see Btn).
                    const delta = {ArrowDown:1, ArrowRight:1, ArrowUp:-1, ArrowLeft:-1, Tab:e.shiftKey ? -1 : 1}[k];
                    if (delta) {
                        handled();
                        pieceMenu.moveFocus(delta);
                    }
                    return;
                }
                if (k === 'Tab') {
                    e.preventDefault();
                    const mine = game.piecesOf('player');
                    if (!mine.length) return;
                    const i = mine.findIndex(p => p.id === game.selectedId);
                    game.selectedId = mine[(i + (e.shiftKey ? mine.length - 1 : 1)) % mine.length].id;
                    cancelModes();
                    return;
                }
                if (V.placeMode || V.attachMode || V.swapMode || V.jumpMode || V.attackMode || V.useMode || V.useChoice || V.gotoMode) {
                    return;
                }
                if (k === 'Enter') {
                    // Opens the selected piece's menu, its first item focused.
                    if (game.getSelected()) {
                        handled();
                        V.menuOpen = true;
                        this.update(); // shows it now, so it can take the focus
                        pieceMenu.moveFocus(1);
                        draw();
                    }
                } else if (k === ' ' || k === '.' || k === 'Numpad5') {
                    handled();
                    endTurn();
                } else if (k === 'w' || k === 'x' || k === 'Numpad8' || k === 'Numpad2') {
                    handled();
                    stepUpDown(k === 'w' || k === 'Numpad8');
                } else {
                    const d = pkg.hex.keyDirs[k];
                    if (d) {
                        handled();
                        if (stepSelected(d) && k in SIDE_OF_KEY) upDownSide = 1 - SIDE_OF_KEY[k];
                    }
                }
            }
        }
    });
})(hc);
