(pkg => {
    'use strict';
    
    let appView,
        lastTurnShown = null, // the turn the save buttons' tooltips were last brought up to date for
        infoPanel,
        statusTxt,
        logTxt,
        gameView,
        
        mapsBtn,   // shown only if there's more than one map to choose from (see initNode)
        centerBtn, // on while the camera's following the selected piece (see follow)
        logShowBtn, // shows the combat log, where it is while it's hidden (see toggleLog)
        saveBtn,
        exportBtn,
        hiddenSaveFileImporter,
        
        persistenceMgr, // The PersistenceManager.
        gameOverShown = false,
        settingsDialog,
        mapsDialog,
        hireDialog,
        converseDialog,
        keeperDialog,
        mapBrief,
        
        upDownSide = 0, // which side W and X go first, 0: left (Q, Z), 1: right (E, C); see stepUpDown
        
        autoPilot,      // your pieces doing things by themselves: Go to, Explore... (see AutoPilot.js)
        menus,          // the menus beside the board and under the info panel's top line (see Menus.js)
        characters;     // the character sheet, for a piece or a new game's character (see CharacterControl.js)
    
    const JSClass = JS.Class,
        
        M = myt,
        {View, PaddedPlainText, PlainText, I18N:{get:i18n}, ResizeLayout, ConstantLayout} = M,
        
        {
            view:V,
            IconBtn, ToggleIconBtn, WideView, Spacer, maps, InfoPanel,
            dialogUtil:{openConfirmMsgDialog, openAckMsgDialog, openWhenClear, isAnyShowing},
            theme:{
                spacing, padding,
                colorTextMuted, colorHeaderText, fontSizeMedium, fontSizeVeryLarge, fontFamily
            },
            cfg:{
                DATA_BASE_DIR, HEADER_HEIGHT, GITHUB_URL
            },
            ICON_SEPARATOR, ICON_CANCEL, STORAGE_KEYS, statusText:{statusText}, logText:{logEntry, logKind}
        } = pkg,
        
        {game, draw} = V,
        
        I18N_CLOSE_BTN = ICON_CANCEL + ' ' + i18n('btn-close'),
        GITHUB_MARK_URL = './img/github-mark.svg',
        
        // Help //
        HELP_SEEN_KEY = STORAGE_KEYS.helpSeen,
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
        
        /*  For tests (see tests/helpers.mjs: startGame): with hc.quickStart "true" in
            localStorage, a first visit without a save starts the default map straight away,
            without its brief or creating a character: with the last you created. */
        quickStart = () => {
            try {
                return localStorage.getItem(STORAGE_KEYS.quickStart) === 'true' && characters.last() != null;
            } catch {
                return false;
            }
        },
        // The seed a new game in gameMap starts with: the map's, or a random one.
        mapSeed = gameMap => Number.isInteger(gameMap.seed) ? gameMap.seed : pkg.randomSeed(),
        
        // Shows or hides the combat log (the combatLog preference, so it's kept).
        toggleLog = (on = !pkg.cfg.COMBAT_LOG) => {pkg.settings.set('combatLog', on);},
        
        // ---- The combat log (its lines, in words: see LogText.js) ----
        // (Text as HTML: a name you gave it can have anything in it)
        
        LOG_LINES = 8,          // the combat log's height, at most, in lines (scrolled back for more)
        LOG_LINE_HEIGHT = 16,   // a line of it (see index.html's .hc-log)
        LOG_WIDTH = 360,
        
        // The character sheet for your piece p, at tab; and its Inventory (see
        // CharacterControl.js, open), at.hex the hex to select there at first, if not its own
        openCharacter = (p, tab, at) => characters.open(p, tab, at),
        openInventory = (p, at) => openCharacter(p, 'inventory', at),
        
        // The selected piece starts doing something by itself (see AutoPilot.js: start), or
        // stops (stop).
        startNav = (kind, target) => autoPilot.start(kind, target),
        stopNav = note => autoPilot.stop(note),
        
        // The key for a keydown: the code for the numpad's, the letter as typed, with Shift or
        // not, whatever Caps Lock says (r and R are different keys), or the key's name ("Enter")
        keyOf = e => e.code.startsWith('Numpad') ? e.code :
            e.key.length === 1 ? (e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()) : e.key,
        
        /*  After the game has been replaced by a saved one. */
        afterLoad = () => {
            stopNav('');
            gameOverShown = false;
            endModes();
            centerOn(false);
            draw();
            // (What its maps' files say now that it can have: see Saving.freshenMaps)
            const {world, mapDef} = game;
            if (mapDef?.id) {
                pkg.maps.loadMap(mapDef.id, def => {
                    if (!def || game.world !== world) return;
                    game.freshenMaps({...def.linked, [def.id]:def});
                    draw();
                });
            }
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
            // (They're turned off and on as the board's drawn: see update)
            V.again();
        },
        
        // Saves the game, as it is now. The promise has whether it could (see PersistenceManager).
        save = async () => {
            const saving = persistenceMgr.save();
            updateLastSaved(); // (it can't be saved again for now: see Game.canSave)
            const saved = await saving;
            updateLastSaved();
            return saved;
        },
        
        /*  Ends the turn: not while what's moving on the board is still moving (so holding
            Space can't get the board behind the game: with animation off there's none), and
            the selected piece's menu stays open (see update). */
        endTurn = () => {
            if (game.over || game.animationEnd() > performance.now()) return;
            V.mode = null;
            game.playerWait();
            gameView.afterTurn();
        },
        
        // The side of the board each move key goes to, for W and X (see stepUpDown).
        SIDE_OF_KEY = {q:0, z:0, Numpad7:0, Numpad1:0, e:1, c:1, Numpad9:1, Numpad3:1},
        
        /*  Your piece p steps (or attacks) into (x, y) (see Game.playerAct); or, into
            a container in the way (a chest), opens it, if it's shut, and the Inventory, at
            its hex (Maynard, 12-16: what's in it selected; see Fixtures.containerStep); or,
            into a font or an altar, the Inventory at its hex, it selected (Maynard, 12-22:
            see Fixtures.lookStep); or into somebody, talks to them; or into the tavern's board
            (of a game saved before 12-29), who's for hire. Returns whether it did anything. */
        stepInto = (p, x, y) => {
            // (Somebody to talk to, or the tavern's board: Maynard, 12-26, see People.js and
            // Recruits.js)
            const person = game.personAt(p, x, y), board = game.boardAt(p, x, y);
            if (person || board) {
                const onDone = () => {
                    gameView.afterTurn();
                    draw();
                };
                if (game.personaOf(person)) {
                    // (Somebody with something to say: Maynard, 12-29, see Talks.js)
                    converse(p, person);
                    return true;
                }
                if (game.keeperOf(person)) {
                    // (A keeper with nothing to say but that: Maynard, 12-28, see Keepers.js)
                    showKeeper(p, person);
                    return true;
                }
                // (Somebody with nothing to say, or the board)
                if (board) {
                    hireDialog ??= new pkg.HireDialog(appView, {onDone});
                    openWhenClear(() => {hireDialog.showBoard(game, p, board);});
                }
                return true;
            }
            const look = game.lookStep(p, x, y), box = look || game.containerStep(p, x, y);
            if (box) {
                openInventory(p, {
                    hex:game.neighbors(p.x, p.y).findIndex(([nx, ny]) => nx === x && ny === y),
                    use:look ? pkg.verbs.useKey(x, y) : null
                });
            }
            // (Onto a slide that ends in a hole, or a fall, as far as you can see: it asks first.
            // Maynard, 12-31, see Slides.js)
            const warns = box ? '' : game.slideWarning(p, x, y);
            if (warns) {
                openConfirmMsgDialog(i18n('dlg-slide-title'), i18n('dlg-slide-' + warns), () => {
                    if (!game.over && game.playerAct(p, x, y)) gameView.afterTurn();
                    draw();
                });
                return true;
            }
            return box ?? game.playerAct(p, x, y);
        },
        
        // What keeper q does for your piece p (see KeeperDialog.js), once no other dialog's
        // showing.
        showKeeper = (p, q) => {
            keeperDialog ??= new pkg.KeeperDialog(appView, {onDone:() => {
                gameView.afterTurn();
                draw();
            }});
            openWhenClear(() => {keeperDialog.showKeeper(game, p, q);});
        },
        
        // Your piece p's conversation with person q (see ConverseDialog.js), once no other
        // dialog's showing; and after each thing said, the board catches up. If anything was
        // said to them, it ends the turn as it closes (Maynard, 12-31), whatever's moving.
        converse = (p, q) => {
            converseDialog ??= new pkg.ConverseDialog(appView, {
                onDone:() => {
                    gameView.afterTurn();
                    draw();
                },
                onEnded:() => {
                    if (game.over) return;
                    V.mode = null;
                    game.playerWait();
                    gameView.afterTurn();
                    draw();
                },
                // (Their shop's stock: the Inventory, at its hex, as a step into its counter.
                // Or their work, as a keeper)
                onOpen:(what, by, person) => {
                    if (game.over) return; // (its turn ended first)
                    if (what === 'work') {
                        if (game.keeperOf(person)) showKeeper(by, person);
                        return;
                    }
                    const shop = game.shopOf(by, game.personaOf(person))?.holder,
                        hex = shop ? game.neighbors(by.x, by.y).findIndex(([x, y]) => x === shop.x && y === shop.y) : -1;
                    if (shop) openInventory(by, hex >= 0 ? {hex} : {});
                }
            });
            openWhenClear(() => {
                converseDialog.showTalk(game, p, q);
                draw();
            });
        },
        
        // What the game has to show since it was last asked (see Quests.js: prompts), in
        // order, each once no dialog's showing: a message, and a conversation your character
        // (or the selected piece of yours, if it's the one near enough) starts with somebody.
        showPrompts = () => {
            for (const prompt of game.prompts.splice(0)) {
                if (prompt.kind === 'message') {
                    openAckMsgDialog(prompt.title, prompt.text);
                } else {
                    openWhenClear(() => {
                        const q = game.personaPiece(prompt.person),
                            p = q && [game.getSelected(), game.getPlayerCore()].find(c => c && game.personAt(c, q.x, q.y) === q);
                        if (p) converse(p, q);
                    });
                }
            }
        },
        
        // Moves (or attacks with) the selected piece by d, [dx, dy]. Returns whether it did.
        stepSelected = d => {
            const sel = game.getSelected();
            let retval = false;
            if (sel && stepInto(sel, ...game.step(sel.x, sel.y, d[0], d[1]))) {
                gameView.afterTurn();
                retval = true;
            }
            return retval;
        },
        
        /*  W and X: up or down, going to the left (Q or Z) and right (E or C) in turn so
            the piece heads straight up or down, or to the other side if the next one is
            blocked. Each step, from these keys or the others, makes the other side next, so
            W then X comes back to where it started. */
        stepUpDown = up => {
            const sel = game.getSelected(),
                dirs = up ? [[0, -1], [1, -1]] : [[-1, 1], [0, 1]],
                legal = sel ? game.legalMoves(sel) : [],
                side = [upDownSide, 1 - upDownSide].find(s => legal.some(m => m.dx === dirs[s][0] && m.dy === dirs[s][1]));
            if (side !== undefined && stepSelected(dirs[side])) upDownSide = 1 - side;
        },
        
        // No mode (see BoardModes.js), and the selected piece's menu shut; and drawn again
        endModes = () => {
            V.mode = null;
            V.menuOpen = false;
        },
        cancelModes = () => {
            endModes();
            draw();
        },
        
        // Centers the board on the core, or on the start cell if the core is gone (not
        // following it: see View.follow). Animated unless animate is false.
        centerOn = (animate = true) => {
            V.follow(false);
            const p = game.getPlayerCore() ?? (([x, y]) => ({x, y}))(game.gameMap.origin);
            V.panTo(...pkg.hex.center(p.x, p.y), animate !== false);
            // (Your core's side of any level bridges, for now: see View.reframe)
            V.framedOn(game.getPlayerCore());
        },
        
        // Centers the board on the selected piece (or your core) and keeps it there, as it
        // moves or you Tab to another, till a drag, or a click on the board that picks
        // another piece of yours or does nothing (see View.follow and GameView.handleClick);
        // with no piece of yours, on the start cell. (S.)
        follow = () => {
            if (!(game.getSelected() ?? game.getPlayerCore())) {
                centerOn();
                return;
            }
            V.follow(true);
            draw();
        },
        
        /*  Selects your piece q (Tab, the info panel's name, the sheet's), whatever mode the
            board was in over, and brings it into view if it's off the screen (Maynard, 12-26;
            in another map, the camera cuts to it: see View.reframe). */
        selectPiece = q => {
            const was = game.gameMap;
            game.selectedId = q.id;
            game.getSelected();
            if (game.gameMap === was && !V.following()) {
                const [x, y] = V.cellCenter(q.x, q.y);
                if (x < 0 || x > V.W || y < 0 || y > V.H) {
                    V.panTo(...pkg.hex.center(q.x, q.y), true, V.camTarget()[2]);
                    V.framedOn(q);
                }
            }
            cancelModes();
        },
        
        // The Center button: following the selected piece (see follow), or not.
        toggleFollow = () => {
            if (V.following()) {
                V.follow(false);
                draw();
            } else {
                follow();
            }
        },
        
        // How wide the status gets before a long line wraps, in px
        STATUS_WIDTH = 520;
    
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
            appView.buildHdrView(new WideView(appView, {height:HEADER_HEIGHT, pointerEvents:'none'}));
            
            const hudY = HEADER_HEIGHT + padding;
            infoPanel = new InfoPanel(appView, {x:padding, y:hudY, onEndTurn:endTurn, onParty:() => menus.toggle('partyChoice'), onOrder:() => menus.toggle('orderChoice'),
                onQuests:() => {
                    const p = game.getSelected()?.owner === 'player' ? game.getSelected() : game.getPlayerCore();
                    if (p) openCharacter(p, 'quests');
                }});
            
            // The combat log, over the board's bottom left: a row an entry, newest at the
            // bottom, its turn, a dot, and what happened, wrapping in its own column, colored
            // by what it's about (see LogText.logKind); LOG_LINES lines high at most, scrolled
            // back to see the rest (Maynard, 12-19: it takes the pointer, so the wheel
            // scrolls it, not the board). Scrolled to the bottom as an entry comes, even if
            // it was scrolled back (Maynard, 12-19: so the new one shows). Shown unless the
            // combatLog preference is off (Maynard, 12-20: with nothing in it yet, saying
            // so); hidden, a button in its place shows it, and pointed at, a ✕ at its top
            // right hides it (K does either).
            logTxt = new View(appView, {
                x:padding, valign:'bottom', valignOffset:padding, width:LOG_WIDTH, visible:false
            }, [{
                update: function() {
                    const log = game.combatLog,
                        shown = pkg.cfg.COMBAT_LOG,
                        el = this._scroll, rows = this._rows;
                    this.setVisible(shown);
                    logShowBtn.setVisible(!shown);
                    if (!shown) return;
                    if (this._empty !== !log.length) {
                        this._empty = !log.length;
                        this._none.hidden = !this._empty;
                        this._sized = false;
                    }
                    // Rows for what's new; gone for what's been trimmed (all of them, for a
                    // log started over)
                    const drawn = this._entries, from = drawn.indexOf(log[0]);
                    if (from < 0) {
                        rows.textContent = '';
                        drawn.length = 0;
                    } else if (from > 0) {
                        for (let i = 0; i < from; i++) rows.firstElementChild?.remove();
                        drawn.splice(0, from);
                    }
                    if (this._sized && drawn.length === log.length && drawn.at(-1) === log.at(-1)) return;
                    this._sized = true;
                    const html = log.slice(drawn.length).map(e => {
                        const kind = logKind(e);
                        drawn.push(e);
                        return `<div class="hc-log-row${kind ? ' ' + kind : ''}"><span class="turn">${pkg.dayText(e.turn)}</span>` +
                            `<span class="sep">·</span><span class="text">${pkg.escapeHtml(logEntry(e))}</span></div>`;
                    }).join('');
                    rows.insertAdjacentHTML('beforeend', html);
                    // (Its rows' padding, 4 px top and bottom: see index.html's .hc-log-rows)
                    this.setHeight(Math.min(rows.offsetHeight + this._none.offsetHeight, LOG_LINES * LOG_LINE_HEIGHT + 8));
                    el.scrollTop = el.scrollHeight;
                }
            }]);
            logTxt._entries = [];
            logTxt.getIDE().classList.add('hc-logbox');
            logTxt._scroll = logTxt.getIDE().appendChild(Object.assign(document.createElement('div'), {className:'hc-log'}));
            logTxt._none = logTxt._scroll.appendChild(Object.assign(document.createElement('div'), {
                className:'hc-log-none', textContent:i18n('log-none'), hidden:true
            }));
            logTxt._rows = logTxt._scroll.appendChild(Object.assign(document.createElement('div'), {className:'hc-log-rows'}));
            logTxt.getIDE().appendChild(Object.assign(document.createElement('button'), {
                className:'hc-log-close', type:'button', title:i18n('tip-log-hide'), ariaLabel:i18n('tip-log-hide'),
                onclick:() => toggleLog(false)
            }));
            // (Where it is, while it's hidden: see logTxt)
            logShowBtn = new IconBtn(appView, {
                x:padding, valign:'bottom', valignOffset:padding, buttonType:'', icon:'scroll-text',
                label:i18n('lbl-log'), tooltip:i18n('tip-log'), visible:false
            }, [{doActivated:() => toggleLog(true)}]);
            logShowBtn.addDomClass('hc-log-show');
            menus = pkg.Menus({
                app:appView, gameView, infoPanel, openCharacter, converse, selectPiece, startNav, stopNav, cancelModes
            });
            autoPilot = pkg.AutoPilot({endTurn, cancelModes, afterTurn:() => gameView.afterTurn()});
            characters = pkg.CharacterControl({
                app:appView, selectPiece, inventory:pkg.InventoryControl({endTurn, afterTurn:() => gameView.afterTurn()})
            });
            
            // (A line each for what it is, what it's like, and so on, a long one wrapped:
            // see statusLines; each line right aligned, as the status is, in the HUD's
            // labels' grey)
            statusTxt = new PaddedPlainText(appView, {
                y:hudY, align:'right', alignOffset:padding,
                padding, visible:false,
                textColor:colorTextMuted, fontSize:fontSizeMedium, whiteSpace:'pre-line', textAlign:'right'
            }, [{
                /*  Updates the overlays, once per frame. */
                update: function() {
                    // (What your pieces doing things by themselves have to say, else what you're in
                    // the middle of or pointing at: see AutoPilot.js and StatusText.js)
                    const status = statusText(autoPilot.status());
                    if (this.text !== status) {
                        // (Sized to its longest line, up to STATUS_WIDTH, wherever it was)
                        const style = this.getIDS();
                        style.width = 'max-content';
                        style.maxWidth = STATUS_WIDTH + 'px';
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
            const opened = persistenceMgr.open();
            maps.loadIndex(async index => {
                // (Maynard, 1-1: with only the village to start in, there's nothing to choose)
                mapsBtn.setVisible(!!index && pkg.MapsDialog.listed(index).length > 1);
                await opened;
                updateLastSaved();
                if (persistenceMgr.hasSave()) {
                    appView.loadSave();
                    whenReady();
                } else if (index && quickStart()) {
                    maps.loadMap(index.defaultMap, gameMap => {
                        if (gameMap) appView.startMap(gameMap, mapSeed(gameMap), characters.last());
                        whenReady();
                    });
                } else if (index) {
                    appView.briefMap(index.defaultMap, whenReady);
                } else {
                    whenReady();
                }
            });
            
            V.resize();
            centerOn(false);
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        centerOn,
        
        buildHdrView: hdrView => {
            hdrView.setTextColor(colorHeaderText);
            
            new PlainText(hdrView, {text:i18n('game-title'), fontSize:fontSizeVeryLarge, fontWeight:'bold', fontFamily});
            
            new PlainText(hdrView, {text:ICON_SEPARATOR});
            
            // (End Turn is the turn, in the info panel: see InfoPanel.js, TurnBtn)
            // (On while the camera's following the selected piece: see update)
            centerBtn = new ToggleIconBtn(hdrView, {
                icon:'locate-fixed', label:i18n('lbl-center'), tooltip:i18n('tip-center')
            }, [{doActivated:toggleFollow}]);
            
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
            mapsBtn = new IconBtn(hdrView, {icon:'map', label:i18n('lbl-maps'), tooltip:i18n('tip-maps'), visible:false}, [{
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
        
        /*  Called once per frame, as the board is drawn: updates the header and overlays,
            and offers a new game once the core is destroyed. */
        update: () => {
            centerBtn.setOn(V.following());
            // (Not till the saveLockout rule's turns have gone by since the last save: see
            // Game.canSave.)
            const canSave = game.canSave();
            saveBtn.setDisabled(!canSave);
            exportBtn.setDisabled(!canSave);
            if (game.turn !== lastTurnShown) {
                lastTurnShown = game.turn;
                updateLastSaved();
            }
            
            // Throwing what's run out (the last of it gone): attack mode ends
            if (V.mode?.id === 'attack' && V.mode.throwingId != null && !V.throwing()) V.mode = null;
            
            menus.update();
            infoPanel.update();
            logTxt.update();
            statusTxt.update();
            
            // (What the quests have to show: not in a test's quick start, see quickStart, which
            // asks for it itself)
            if (game.prompts.length && !quickStart()) showPrompts();
            
            if (game.over && !gameOverShown) {
                gameOverShown = true;
                // Use a timeout to give any animations or other gameplay effects a chance to
                // finish (the enemies' moves may still be playing). It's a more appealing UX
                // this way.
                setTimeout(() => {
                    // Your character's dead. With a save, closing loads it instead.
                    const hasSave = persistenceMgr.hasSave();
                    openConfirmMsgDialog(
                        i18n('dlg-game-over-title'),
                        i18n('dlg-game-over-msg', game.goldFound, game.turn),
                        () => {appView.briefNewGame();},
                        hasSave ? () => {appView.loadSave();} : null,
                        i18n('btn-play-again'), hasSave ? i18n('btn-load-save') : I18N_CLOSE_BTN
                    );
                }, 500 + Math.max(0, game.animationEnd() - performance.now()));
            }
        },
        
        /*  A key or a click: stops the selected piece going somewhere by itself, if it is,
            and returns true if so (the key or click does nothing else). Clears why it last
            stopped either way. */
        interrupt: click => autoPilot.interrupt(click),
        
        /*  Go to: the selected piece sets off for cell c. */
        goTo: c => {startNav('goto', [c.x, c.y]);},
        
        stepInto: (p, x, y) => stepInto(p, x, y),
        showPrompts: () => showPrompts(),
        
        newGame: () => {
            stopNav('');
            gameOverShown = false;
            endModes();
            game.reset();
            centerOn(false);
        },
        
        /*  Replaces this game with the saved one. If the save can't be used (it's cleared, or
            kept to try again: see PersistenceManager.restore), this game carries on, a dialog
            says why, and then the maps are shown to choose one to play instead. */
        loadSave: () => {
            const problem = persistenceMgr.restore();
            if (problem) {
                openAckMsgDialog(i18n('dlg-restore-failed-title'),
                    i18n(persistenceMgr.hasSave() ? 'dlg-restore-kept-msg' : 'dlg-restore-failed-msg', problem));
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
                    processJSON: async json => {
                        const problem = persistenceMgr.importRecord(json);
                        if (problem) {
                            openAckMsgDialog(i18n('dlg-import-failed-title'), i18n('dlg-import-failed-msg', problem));
                        } else {
                            afterLoad();
                            const saved = await save();
                            openAckMsgDialog(i18n('dlg-import-succeeded-title'),
                                i18n(saved ? 'dlg-import-succeeded-msg' : 'dlg-import-not-saved-msg'));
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
            openConfirmMsgDialog(i18n('dlg-save-title'), i18n('dlg-save-msg'), async () => {
                const saved = await save();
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
                        seed:mapSeed(gameMap),
                        underway:!game.over && game.turn > 1,
                        // Then your character (Cancel there goes back to the brief).
                        onStart: seed => {
                            characters.create(gameMap, ch => {
                                appView.startMap(gameMap, seed, ch);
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
        
        /*  Begins a new game in the map gameMap (with its rules and components), with the
            seed and your character ch. */
        startMap: (gameMap, seed, ch) => {
            // (linked: the maps it may go to, see Maps.loadMap)
            const {linked, ...mapDef} = gameMap;
            game.mapDef = mapDef;
            game.mapDefs = {...linked};
            game.seed = seed;
            game.character = ch;
            appView.newGame();
        },
        
        /*  The brief for the map being played, or a new game straight away when there are
            no maps. */
        briefNewGame: () => {
            // (The map it began in: see Game.mapDef)
            if (game.mapDef) {
                appView.briefMap(game.mapDef.id);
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
            mapsDialog.show(game.mapDef?.id);
            return mapsDialog;
        },
        
        openSettings: () => {
            settingsDialog ??= new pkg.SettingsDialog(appView);
            settingsDialog.show(game.seed);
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
            its focused item. Ctrl+S (⌘S on a Mac) saves, as the Save button does (asking
            first), with no dialog open; it never has the browser save the page.
            @private */
        _keyDown: function(e) {
            if ((M.IS_MAC ? e.metaKey : e.ctrlKey) && !e.altKey && keyOf(e) === 's') {
                e.preventDefault();
                e.stopPropagation();
                if (!isAnyShowing() && !e.repeat) {
                    this.interrupt(false); // (stops Go to, as any key does)
                    this.confirmSave();
                }
                return;
            }
            if (e.metaKey || e.ctrlKey || e.altKey || isAnyShowing()) return;
            
            const k = keyOf(e),
                handled = () => {
                    e.preventDefault();
                    e.stopPropagation();
                };
            // (With the menu open, a key is the menu's, so it doesn't stop the turns going by
            // while all your pieces are down: see AutoPilot.interrupt.)
            // (S centers the view without stopping Go to or Explore: the camera follows the
            // piece going, see follow)
            if (k === 's') {
                handled();
                follow();
            } else if (this.interrupt(V.menuOpen)) {
                handled();
            } else if (k === 'k') {
                handled();
                toggleLog();
            } else if (!game.over) {
                if (k === 'Escape') {cancelModes(); return;}
                // F in attack mode, or T throwing (or choosing what to), leaves it, as Esc
                // does; T in attack mode, or F throwing, goes to the other (their menu items).
                const attacking = V.mode?.id === 'attack',
                    throwing = (attacking && V.mode.throwingId != null) || V.mode?.id === 'throwChoice';
                if ((k === 'f' && attacking && !throwing) || (k === 't' && throwing)) {
                    handled();
                    cancelModes();
                    return;
                }
                if (k === 'A') {
                    handled();
                    menus.nextOrder();
                    return;
                }
                // The selected piece's menu items, by key.
                const item = menus.itemFor(k);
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
                        menus.moveFocus(delta);
                    }
                    return;
                }
                if (k === 'Tab') {
                    e.preventDefault();
                    // (Yours in every map: one in another map takes the view there, see
                    // Game.getSelected)
                    const mine = game.allPiecesOf('player');
                    if (!mine.length) return;
                    const i = mine.findIndex(p => p.id === game.selectedId);
                    selectPiece(mine[(i + (e.shiftKey ? mine.length - 1 : 1)) % mine.length]);
                    return;
                }
                // In attack mode (or throwing), ending the turn keeps it: for the points back,
                // then the attack, without Esc and F again.
                const endKey = k === ' ' || k === '.' || k === 'Numpad5';
                if (attacking && endKey) {
                    handled();
                    const mode = V.mode;
                    endTurn();
                    if (!game.over) {
                        V.mode = mode;
                        draw();
                    }
                    return;
                }
                // (Choosing something, keys don't move it or open its menu)
                if (V.mode) return;
                if (k === 'Enter') {
                    // Opens the selected piece's menu, its first item focused; but on the
                    // turn, focused, it's End Turn's (see InfoPanel.js, TurnBtn)
                    if (game.getSelected() && e.target !== infoPanel?.turnBtn.getIDE()) {
                        handled();
                        V.menuOpen = true;
                        this.update(); // shows it now, so it can take the focus
                        menus.moveFocus(1);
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
