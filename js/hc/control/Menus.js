/*  The menus on the board (see PieceMenu.js): the selected piece's, beside it (what it can do,
    each with its key: Enter, or a click on the piece again, opens it), and those a mode the
    board's in shows (see BoardModes.js: menu): what to do to a fixture, what to throw and which
    god to pray to, beside where it's done; and under the info panel's top line, which of your
    pieces to select, and what one of them does by itself.
    
    pkg.Menus(deps) makes them, for the App: deps are app, gameView and infoPanel (the views
    they're in, or under), and openCharacter(p, tab), converse(p, q), selectPiece(q),
    startNav(kind, target), stopNav(note) and cancelModes() (see App.js). It gives:
        update()          each frame: the menus open, brought up to date and put in their places,
                          and those that aren't any more gone
        itemFor(key)      the item of the selected piece's menu with this key, if there's one
        moveFocus(delta)  moves the keyboard focus in the selected piece's menu (see PieceMenu)
        toggle(id)        opens the menu of mode id under the info panel, or closes it
        nextOrder()       the selected piece's next order, if it takes them (see ordersFor) */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:V, PieceMenu, InfoPanel:{BTN_PAD, pieceName}, formatAp, formatWeight, formatDepth} = pkg,
        {game, draw} = V;
    
    pkg.Menus = ({app, gameView, infoPanel, openCharacter, converse, selectPiece, startNav, stopNav, cancelModes}) => {
        let choiceMenu = null; // the menu of the mode the board's in, while it's open (see CHOICES)
        
        const
            sel = () => game.getSelected(),
            // (Enabled as the game says the piece can, on its turn: see Game.PIECE_ACTIONS)
            can = id => () => game.canDo(id, sel()),
            hasOthers = () => game.allPiecesOf('player').length > 1,
            choose = id => () => {
                cancelModes();
                V.mode = {id};
                draw();
            },
            // After the selected piece did something, or (did false) couldn't
            done = did => {
                if (did) gameView.afterTurn();
                draw();
            },
            
            /*  Throw: piece p throws something it carries, to hand or packed (see
                Attacks.throwables, packedThrowables): what, from a
                menu beside it if there's more than one (the throwChoice mode: see CHOICES), or
                if the one is packed and it hasn't the points to get it out (the menu says so),
                then where, in attack mode (its throwingId: see BoardModes.js), its range shown
                whether or not there's an enemy in it. With nothing to throw, it says so. */
            startThrow = p => {
                const items = p ? game.throwables(p) : [],
                    all = p ? [...items, ...game.packedThrowables(p)] : [];
                cancelModes();
                if (all.length === 1 && (items.length || game.canAfford(p, game.throwCost(p, all[0])))) {
                    throwWith(all[0]);
                } else if (all.length) {
                    V.mode = {id:'throwChoice'};
                } else {
                    stopNav('throw-nothing');
                }
                draw();
            },
            throwWith = it => {
                V.mode = {id:'attack', throwingId:it.id};
                draw();
            },
            
            /*  What the selected piece's menu offers, in its order: its character sheet; going
                places; swap, jump and tumble, attack, throw and use (which then ask for the cell, or
                what with); what it does where it is; and who leads whom. Each as PieceMenu
                has it, with its key, which works with the menu shut too; asleep, if a piece
                sleeping can still do it. */
            items = [
                {
                    id:'sheet', key:'h', asleep:true,
                    label:() => i18n('btn-sheet'),
                    // (Lit while it has points to spend, skill points too: Maynard, 12-18;
                    // 12-20, stat points, only till its Character page has shown them, see
                    // Skills.hasUnseenPoints)
                    tip:() => i18n(game.hasPointsToSpend(sel()) ? 'tip-sheet-points' : 'tip-sheet'),
                    enabled:() => !!sel(),
                    attention:() => game.hasUnseenPoints(sel(), 'character'),
                    run:() => openCharacter(sel())
                },{
                    // (Maynard, 12-18: the sheet, at its Skills tab, lit as Character is)
                    id:'skills', key:'K', asleep:true, // (Maynard, 12-18: K is the combat log's; in the sheet, K too)
                    label:() => i18n('btn-skills'),
                    // (Skill points or a skill to favor, till its Skills page has shown them)
                    tip:() => i18n(game.hasPointsToSpend(sel()) ? 'tip-skills-points' : 'tip-skills'),
                    enabled:() => !!sel(),
                    attention:() => game.hasUnseenPoints(sel(), 'skills'),
                    run:() => openCharacter(sel(), 'skills')
                },{
                    // (Maynard, 12-27: at its Traits tab, lit while it has trait points it
                    // hasn't shown)
                    id:'traits', key:'T', asleep:true, // (T is Throw's; in the sheet, T too)
                    label:() => i18n('btn-traits'),
                    tip:() => i18n(game.hasUnseenPoints(sel(), 'traits') ? 'tip-traits-points' : 'tip-traits'),
                    enabled:() => !!sel(),
                    attention:() => game.hasUnseenPoints(sel(), 'traits'),
                    run:() => openCharacter(sel(), 'traits')
                },{
                    id:'inventory', key:'i', asleep:true,
                    label:() => i18n('btn-inventory'),
                    tip:() => i18n('tip-inventory'),
                    enabled:() => sel()?.owner === 'player',
                    run:() => openCharacter(sel(), 'inventory')
                },{
                    // (Maynard, 12-29: your character talks to a follower who has something to
                    // say, near enough: see Talks.talkerOf)
                    id:'talk', key:'m',
                    label:() => i18n('btn-talk'),
                    tip:() => i18n('tip-talk'),
                    shown:() => sel()?.owner === 'player' && typeof sel().persona === 'string',
                    enabled:() => !game.over && !!game.talkerOf(game.getPlayerCore(), sel()),
                    run:() => converse(game.getPlayerCore(), sel())
                },{
                    // (Maynard, 12-29: the sheet, at its Quests tab, the same whoever's selected)
                    id:'quests', key:'Q', asleep:true, // (Q is a step north-west; in the sheet, Q too)
                    label:() => i18n('btn-quests'),
                    tip:() => i18n('tip-quests'),
                    enabled:() => sel()?.owner === 'player',
                    run:() => openCharacter(sel(), 'quests')
                },
                
                // Squad Movement
                {
                    id:'goto', key:'g',
                    label:() => i18n('btn-goto'),
                    tip:() => i18n('tip-goto'),
                    enabled:() => !game.over && !!sel(),
                    run:choose('goto')
                },{
                    id:'explore', key:'o',
                    label:() => i18n('btn-explore'),
                    tip:() => i18n('tip-explore'),
                    enabled:() => !game.over && !!sel(),
                    run:() => startNav('explore')
                },
                
                // Piece Movement
                {
                    id:'swap', key:'v',
                    label:() => i18n('btn-swap'),
                    tip:() => i18n('tip-swap'),
                    enabled:can('swap'),
                    run:choose('swap')
                },{
                    id:'jump', key:'j',
                    label:() => i18n('btn-jump'),
                    tip:() => i18n('tip-jump'),
                    enabled:can('jump'),
                    run:choose('jump')
                },{
                    // (Only one with a trait for it: Maynard, 12-27)
                    id:'tumble', key:'y',
                    label:() => i18n('btn-tumble'),
                    shown:() => !!sel() && game.traitHas(sel(), 'tumbles'),
                    tip:() => i18n('tip-tumble'),
                    enabled:can('tumble'),
                    run:choose('tumble')
                },
                
                // Actions
                {
                    id:'attack', key:'f',
                    label:() => i18n('btn-attack'),
                    tip:() => i18n('tip-attack'),
                    // (With nothing in range, too: its range shows how near they are)
                    enabled:() => !game.over && sel()?.owner === 'player',
                    run:choose('attack')
                },{
                    // (Maynard, 1-1: armor-piercing arrows, or plain ones: see Attacks.switchAmmo.
                    // In attack mode too, which it leaves as it is)
                    id:'ammo', key:'B',
                    label:() => i18n('btn-ammo'),
                    tip:() => {
                        const other = game.otherAmmo(sel());
                        return other ? i18n('tip-ammo', game.itemKind(other.now).plural, game.itemKind(other.next).plural, other.left) : '';
                    },
                    shown:() => !!game.otherAmmo(sel()),
                    enabled:() => !game.over && !!game.otherAmmo(sel()),
                    run:() => {
                        game.switchAmmo(sel());
                        draw();
                    }
                },{
                    id:'throw', key:'t',
                    label:() => i18n('btn-throw'),
                    tip:() => i18n('tip-throw', sel() ? formatAp(game.unpackCost(sel())) : ''),
                    // (With nothing in range, too: its range shows how near they are; with
                    // nothing to throw, it says so)
                    enabled:() => !game.over && sel()?.owner === 'player',
                    run:() => startThrow(sel())
                },{
                    id:'use', key:'u',
                    label:() => i18n('btn-use'),
                    tip:() => i18n('tip-use'),
                    enabled:can('use'),
                    run:choose('use')
                },{
                    // Its lantern off, or on again (Maynard, 12-26: see Lamps.js), if it wears
                    // or holds one
                    id:'lamp', key:'n',
                    label:() => {
                        const it = game.lampOf(sel());
                        return it ? i18n(it.off ? 'btn-lamp-on' : 'btn-lamp-off', game.itemKind(it).name) : '';
                    },
                    tip:() => {
                        const p = sel(), it = game.lampOf(p), problem = it ? game.lampProblem(p, it.id) : '';
                        return !it ? '' : (/^lamp-/.test(problem) ? i18n('inv-why-' + problem) + ' ' : '') +
                            i18n(it.off ? 'tip-lamp-on' : 'tip-lamp-off', game.itemKind(it).name, formatAp(game.transferCost(p)));
                    },
                    shown:() => !!game.lampOf(sel()),
                    enabled:() => {
                        const p = sel(), it = game.lampOf(p);
                        return !!it && !game.lampProblem(p, it.id);
                    },
                    run:() => {
                        const p = sel(), it = game.lampOf(p);
                        done(it && game.playerLamp(p, it.id));
                    }
                },{
                    // Dig, or with a shovel equipped, Shovel: one action (Maynard, 12-12), its
                    // mode both, a click on what lies loose shovelling it, on bare ground
                    // digging it (see BoardModes.js, dig)
                    id:'dig', key:'D',
                    label:() => i18n(game.shovelOf(sel()) > 0 ? 'btn-shovel' : 'btn-dig'),
                    tip:() => game.shovelOf(sel()) > 0 ?
                        i18n('tip-dig-shovel', formatWeight(game.shovelOf(sel())), formatDepth(pkg.Digging.BLOCK_MM),
                            formatDepth(pkg.Digging.DEEP_MM)) :
                        i18n('tip-dig', formatDepth(pkg.Digging.BLOCK_MM), formatDepth(pkg.Digging.DEEP_MM)),
                    enabled:() => can('dig')() || can('shovel')(),
                    run:choose('dig')
                },{
                    // (Only with something loose next to it: Maynard, 12-31, see Hauling.js. With
                    // only the one, it's chosen already)
                    id:'haul', key:'p',
                    label:() => i18n('btn-haul'),
                    tip:() => i18n('tip-haul'),
                    shown:() => !!sel() && game.haulables(sel()).length > 0,
                    enabled:can('haul'),
                    run:() => {
                        cancelModes();
                        const all = game.haulables(sel());
                        V.mode = {id:'haul', ...all.length === 1 ? {from:{x:all[0].x, y:all[0].y}} : {}};
                        draw();
                    }
                },{
                    // (Only holding one: Maynard, 12-31, see Ladders.js)
                    id:'ladder', key:'U',
                    label:() => i18n('btn-ladder'),
                    tip:() => i18n('tip-ladder'),
                    shown:() => !!game.ladderOf(sel()),
                    enabled:can('ladder'),
                    run:choose('ladder')
                },{
                    // Lay out the bedroll it carries, or roll up the one it's on (Maynard, 1-2: see
                    // Beds.js); with neither, not shown
                    id:'bedroll', key:'N',
                    label:() => i18n(game.bedChoice(sel())?.roll ? 'btn-roll-bed' : 'btn-lay-bed'),
                    tip:() => {
                        const p = sel(), choice = game.bedChoice(p), why = choice?.item ? game.layBedProblem(p, choice.item) : '';
                        return (['bed-room', 'bed-wet', 'bed-fire'].includes(why) ? i18n('inv-why-' + why) + ' ' : '') +
                            i18n(choice?.roll ? 'tip-roll-bed' : 'tip-lay-bed');
                    },
                    shown:() => !!game.bedChoice(sel()),
                    enabled:can('bedroll'),
                    run:() => done(game.playerBedroll(sel()))
                },{
                    // (Maynard, 12-31: see Secrets.js)
                    id:'search', key:'F',
                    label:() => i18n('btn-search'),
                    tip:() => i18n('tip-search'),
                    enabled:can('search'),
                    run:() => done(game.playerSearch(sel()))
                },{
                    // Pray… (Maynard, 12-20: see Prayer.js), to a god chosen from a menu
                    // beside the piece (the prayChoice mode: see CHOICES)
                    id:'pray', key:'P',
                    label:() => i18n('btn-pray'),
                    tip:() => {
                        const p = sel(), why = p && game.prayProblem(p) === 'ap' ? i18n('pray-why-ap') + ' ' : '';
                        return why + i18n('tip-pray', p ? formatAp(game.prayCost(p)) : '', game.gameMap.rules.prayFocusTurns);
                    },
                    enabled:can('pray'),
                    run:choose('prayChoice')
                },{
                    // (Only one with a trait for it, or lent one: Maynard, 12-27)
                    id:'rally', key:'r',
                    label:() => i18n('btn-rally'),
                    shown:() => !!sel() && game.traitHas(sel(), 'rally'),
                    tip:() => {
                        const p = sel();
                        return p ? i18n('tip-rally',
                                formatAp(game.rallyCost(p)),
                                Math.max(0, game.statRule('rallyAmount', p)),
                                Math.max(1, game.statRule('rallyTurns', p)),
                                game.rallyRefresh(p)
                            ) : '';
                    },
                    enabled:can('rally'),
                    run:() => done(game.playerRally(sel()))
                },{
                    id:'rest', key:'R',
                    label:() => i18n('btn-rest'),
                    tip:() => {
                        const p = sel(), problem = p ? game.restProblem(p) : '',
                            known = ['tired', 'rested', 'resting', 'asleep', 'restless'].includes(problem),
                            why = known ? i18n('rest-why-' + problem) + ' ' : '';
                        return why + i18n('tip-rest', game.gameMap.rules.settleTurns, game.gameMap.rules.restTurns) +
                            (p && game.bedAt(p)?.rest ? ' ' + i18n('tip-rest-bed') : '');
                    },
                    enabled:can('rest'),
                    run:() => {
                        // (With all your pieces down now, the turns go by by themselves.)
                        if (game.playerRest(sel()) && game.allDown()) startNav('down');
                        draw();
                    }
                },{
                    id:'sleep', key:'S',
                    label:() => i18n('btn-sleep'),
                    tip:() => {
                        const p = sel(), problem = p ? game.sleepProblem(p) : '',
                            known = ['asleep', 'rested', 'wakeful'].includes(problem),
                            why = known ? i18n('sleep-why-' + problem) + ' ' : '';
                        return why + i18n('tip-sleep', game.gameMap.rules.sleepTurns) +
                            (p && game.bedAt(p)?.sleep > 1 ? ' ' + i18n('tip-sleep-bed') : '');
                    },
                    enabled:can('sleep'),
                    run:() => {
                        // (With all your pieces down now, the turns go by by themselves.)
                        if (game.playerSleep(sel()) && game.allDown()) startNav('down');
                        draw();
                    }
                },{
                    // Lay down, or Stand up if it's prone (Maynard, 12-12: see Prone.js)
                    id:'prone', key:'L',
                    label:() => i18n(game.isProne(sel()) ? 'btn-stand-up' : 'btn-lay-down'),
                    tip:() => {
                        const p = sel(), prone = game.isProne(p), problem = p ? game.proneProblem(p) : '',
                            why = ['room', 'deep'].includes(problem) ? i18n('prone-why-' + problem) + ' ' : '';
                        return why + (prone ? i18n('tip-stand-up', formatAp(game.standUpCost(p))) :
                            i18n('tip-lay-down', p ? formatAp(game.layDownCost(p)) : ''));
                    },
                    enabled:can('prone'),
                    run:() => done(game.playerToggleProne(sel()))
                },
                
                // Who leads whom (Maynard, 12-25: back with followers to lead, and only once
                // there's more than one piece of yours)
                {
                    id:'attach', key:'l',
                    label:() => i18n('btn-attach'),
                    tip:() => i18n('tip-attach'),
                    shown:hasOthers,
                    enabled:can('attach'),
                    run:choose('attach')
                },{
                    id:'detach', key:'b',
                    label:() => i18n('btn-detach'),
                    tip:() => i18n('tip-detach'),
                    shown:hasOthers,
                    enabled:can('detach'),
                    run:() => done(game.playerDetach(sel()))
                }
            ].map(it => ({
                ...it,
                // (A piece sleeping can only be looked at: see Needs.js, Sleep.)
                enabled:it.asleep ? it.enabled : () => !game.isSleeping(sel()) && it.enabled()
            })),
            
            /*  What can be chosen as piece p's order: {all, now()}: a follower's own (pkg.ORDERS);
                your character's are for all the others, 'all-<order>', or 'all-each', each its own
                (Maynard, 12-29: see AutoFight.js); none for one that takes none. */
            ordersFor = p => p?.id === game.playerCoreId ?
                {all:['each', ...pkg.ORDERS].map(id => 'all-' + id), now:() => 'all-' + (game.partyOrder ?? 'each')} :
                {all:game.takesOrders(p) ? pkg.ORDERS : [], now:() => game.orderOf(p)},
            orderTo = (p, order) => {
                if (p.id === game.playerCoreId) {
                    const id = order.replace('all-', '');
                    game.setPartyOrder(id === 'each' ? null : id);
                } else {
                    game.setOrder(p, order);
                }
                draw();
            },
            
            /*  The menus of the modes that have one, by the mode's id: items(p, mode), what's in
                it, for the selected piece, p; width, if it isn't a PieceMenu's own; and where it
                goes: beside at(p, mode), a cell, else under the info panel's button btn. */
            CHOICES = {
                // What piece p can do at the mode's cell (see Use): rouse the piece there, treat
                // a wound of it, pick the lock of the fixture there, harvest it, butcher a corpse
                // there, or the actions it can do to the fixture there (see Fixtures.useActions
                // and playerUse), each in the Inventory's words (Maynard, 12-19: see
                // RagdollWords' useWords)
                useChoice:{
                    at:(p, mode) => mode,
                    items:(p, {x, y}) => game.useActions(p, x, y).map(name => ({
                        label:() => pkg.useWords(p, x, y, name).label,
                        tip:() => pkg.useWords(p, x, y, name).tip,
                        enabled:() => game.useActions(p, x, y).includes(name),
                        run:() => done(game.playerUse(p, x, y, name))
                    }))
                },
                // What p can throw now (see startThrow): what's to hand, then what's packed,
                // saying so (Maynard, 12-26), if it has the points
                throwChoice:{
                    at:p => p, width:200, // (room for "(packed)")
                    items:p => [
                        ...game.throwables(p).map(it => ({
                            label:() => game.itemLabel(it),
                            tip:() => i18n('tip-throw-item', game.itemName(it), it.count, formatAp(game.throwCost(p, it))),
                            enabled:() => game.throwables(p).includes(it),
                            run:() => throwWith(it)
                        })),
                        ...game.packedThrowables(p).map(it => ({
                            label:() => i18n('throw-packed', game.itemLabel(it)),
                            tip:() => i18n('tip-throw-packed', game.itemName(it), it.count, formatAp(game.throwCost(p, it)),
                                game.itemName(game.findItem(p, it.id)?.holder ?? it)), // (its pack)
                            enabled:() => game.packedThrowables(p).includes(it) && game.canAfford(p, game.throwCost(p, it)),
                            run:() => throwWith(it)
                        }))
                    ]
                },
                // The gods p can pray to (see Prayer.prayGods: the altars' by it first)
                prayChoice:{
                    at:p => p,
                    items:p => game.prayGods(p).map(id => ({
                        label:() => pkg.gods.get(id).name,
                        tip:() => pkg.prayTip(p, id),
                        enabled:() => game.canPray(p),
                        run:() => done(game.playerPray(p, id))
                    }))
                },
                // Your pieces to select from, in Tab's order, each with its HP (Maynard, 12-26:
                // see InfoPanel.js, PartyBtn)
                partyChoice:{
                    btn:'partyBtn', width:220,
                    items:() => game.allPiecesOf('player').map(q => ({
                        label:() => i18n('info-party-piece', pieceName(q), game.hpShown(q), game.maxHpShown(q)),
                        tip:() => i18n(q.id === game.selectedId ? 'tip-party-selected' : 'tip-party-piece', pieceName(q)),
                        enabled:() => game.pieces.has(q.id) && q.id !== game.selectedId,
                        run:() => selectPiece(q)
                    }))
                },
                // What p, a follower, does by itself, or if it's your character, the others all
                // do (Maynard, 12-29)
                orderChoice:{
                    btn:'orderBtn', width:120,
                    items:p => {
                        const {all, now} = ordersFor(p);
                        return all.map(order => ({
                            label:() => i18n('order-' + order),
                            tip:() => i18n('order-tip-' + order),
                            enabled:() => now() !== order,
                            run:() => orderTo(p, order)
                        }));
                    }
                }
            },
            
            pieceMenu = new PieceMenu(gameView, {items, onPick:() => {V.menuOpen = false;}});
        
        return {
            update:() => {
                const p = sel(), {cam} = V;
                // (With no piece selected, or the game over, they're gone)
                if (!p || game.over) {
                    V.menuOpen = false;
                    if (CHOICES[V.mode?.id]) V.mode = null;
                }
                pieceMenu.setVisible(V.menuOpen);
                if (V.menuOpen) {
                    pieceMenu.refresh();
                    pieceMenu.placeNear(...V.shownAt(p.x, p.y), cam.size);
                }
                
                // The mode's, made for each choice, by the piece it's for
                const {mode} = V, choice = CHOICES[mode?.id];
                if (choiceMenu && !(choiceMenu.madeFor[0] === mode && choiceMenu.madeFor[1] === p)) {
                    choiceMenu.destroy();
                    choiceMenu = null;
                }
                if (!choice) return;
                const {btn, width} = choice;
                if (!choiceMenu) {
                    // (Over the info panel's bars, they don't show through)
                    choiceMenu = new PieceMenu(btn ? app : gameView, {
                        items:choice.items(p, mode), onPick:() => {V.mode = null;},
                        ...width ? {width} : {}, ...btn ? {bgColor:'var(--bg)'} : {}
                    });
                    choiceMenu.madeFor = [mode, p];
                }
                choiceMenu.refresh();
                if (btn) {
                    const under = infoPanel[btn];
                    choiceMenu.setX(infoPanel.x + under.x + BTN_PAD);
                    choiceMenu.setY(infoPanel.y + infoPanel.selected.y + under.y + under.height);
                } else {
                    const {x, y} = choice.at(p, mode);
                    choiceMenu.placeNear(...V.shownAt(x, y), cam.size);
                }
                choiceMenu.setVisible(true);
            },
            
            itemFor:key => items.find(it => it.key === key),
            moveFocus:delta => pieceMenu.moveFocus(delta),
            
            toggle:id => {
                const open = V.mode?.id === id;
                stopNav('');
                cancelModes();
                if (!open) V.mode = {id};
                draw();
            },
            
            nextOrder:() => {
                const p = sel(), {all, now} = ordersFor(p);
                if (all.length && hasOthers()) orderTo(p, all[(all.indexOf(now()) + 1) % all.length]);
            }
        };
    };
})(hc);
