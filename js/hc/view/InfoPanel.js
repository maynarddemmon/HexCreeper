(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        M = myt,
        {View, PlainText, I18N:{get:i18n}} = M,
        
        {
            view:{game}, Btn,
            theme:{
                spacing, padding,
                colorAccent, colorText, colorTextMuted, colorError, colorSuccess,
                fontSizeMedium, fontFamily
            },
            formatAp, formatXp, clamp, NEEDS, VITAL_UNIT, AP_UNIT,
            statusText:{encumbranceShown}, logText:{logName}
        } = pkg,
        
        INFO_WIDTH = 300,
        
        HUD_LABEL_WIDTH = 64,  // a line's label, right aligned
        HUD_GAP = 6,           // between its label and what's after it, and a bar and its value
        HUD_BAR_WIDTH = 120,
        HUD_BAR_HEIGHT = 6,
        HUD_VALUE_X = HUD_LABEL_WIDTH + HUD_GAP, // where a line's value starts (a bar, on a bar's line)
        HUD_TURN_GAP = 10, // between the selected piece's name and the turn's button (see TurnBtn)
        HUD_BTN_PAD = 6,  // the room a button leaves at each side of its text
        QUEST_WIDTH = 400, // a quest's title, at most (past the panel's edge, over the board)
        
        // Sets view's text, if it's changed: setting it costs a layout, and the info panel's
        // are set each frame (see InfoPanel.update).
        setText = (view, text) => {
            if (view._textSet !== text) {
                view._textSet = text;
                view.setText(text);
            }
        },
        
        // What your piece q is called in it: your core by its name; another by its own, if it
        // has one, or as linked or not
        pieceName = q => q.id === game.playerCoreId || q.name ? logName(game.whoOf(q), true) :
            i18n(q.parentId ? 'info-linked' : 'info-detached'),
        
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
                    x, y:2, width:this.width - x, fontSize:fontSizeMedium, fontFamily, textColor, whiteSpace:'nowrap'
                });
            },
            
            // (Only if it's changed: setting the text costs a layout, and it's asked each
            // frame: see InfoPanel.update)
            update: function(text) {setText(this._value, text);}
        }),
        
        /*  The turn, in the info panel, which ends it (Maynard, 12-13: it was End Turn in
            the header): "Day 1.345 Dusk" (Maynard, 12-29: see Daytime.js), or "End Turn"
            while it's under the pointer, pressed or focused (by Tab: a click lets the focus
            go, so it doesn't stay so till something else is clicked); Enter, or a click, ends
            the turn (as Space does anywhere). Named End Turn for screen readers (and tests).
            Not once the game's over. onPress ends it. */
        TurnBtn = new JSClass('TurnBtn', Btn, {
            initNode: function(parent, attrs) {
                this._press = attrs.onPress;
                delete attrs.onPress;
                attrs.buttonType = 'underline';
                attrs.textColor ??= colorAccent;
                attrs.fontFamily = fontFamily;
                attrs.fontSize = fontSizeMedium;
                attrs.fontWeight = 'normal';
                attrs.tooltip = i18n('tip-end-turn');
                this.callSuper(parent, attrs);
                this.getIDS().pointerEvents = 'auto'; // (in the info panel, which lets clicks through)
                this.getIDS().textAlign = 'left';     // (End Turn starting where the turn did: see showLabel)
                this.getIDE().setAttribute('aria-label', i18n('btn-end-turn'));
            },
            
            /*  The turn it shows, n. */
            setTurn: function(n) {
                const text = i18n('info-turn-value', pkg.dayText(n), pkg.dayOf(n).time);
                if (this._turnText !== text) {
                    this._turnText = text;
                    this.showLabel();
                }
            },
            
            /*  "End Turn" while it's under the pointer, pressed or focused; else the turn. It
                still takes up as much as the turn did, so a pointer at the end of that is still
                over it (Maynard, 12-29: it flickered between them), its underline only as long
                as its words. */
            showLabel: function() {
                const ending = !this.disabled && (this.focused || this.mouseOver || this.mouseDown),
                    ids = this.getIDS(), widthNow = () => this.getIDE().getBoundingClientRect().width + 'px',
                    was = ending && !this._ending ? widthNow() : null;
                if (ending !== this._ending) ids.minWidth = '';
                this._ending = ending;
                this.setTextAndFit(ending ? i18n('btn-end-turn') : this._turnText ?? '');
                if (was) {
                    ids.setProperty('--line', widthNow());
                    ids.minWidth = was;
                } else if (!ending) {
                    ids.removeProperty('--line');
                }
            },
            
            /** @overrides (Its label goes with its state: see showLabel) */
            updateUI: function() {
                this.callSuper();
                if (this.inited) this.showLabel();
            },
            
            doActivated: function() {
                const clicked = this.mouseOver;
                this._press();
                if (clicked) this.getIDE().blur();
            }
        }),
        
        /*  The selected piece's name in the info panel, once you have more than one (Maynard,
            12-26: "an explicit mechanism is needed" to go from one of your party to another,
            besides Tab): a click (onPress) opens the menu of them under it (the partyChoice
            mode: see Menus.js), or closes it. */
        PartyBtn = new JSClass('PartyBtn', Btn, {
            initNode: function(parent, attrs) {
                this._press = attrs.onPress;
                delete attrs.onPress;
                attrs.buttonType = 'underline';
                attrs.textColor ??= colorAccent;
                attrs.fontFamily = fontFamily;
                attrs.fontSize = fontSizeMedium;
                attrs.fontWeight = 'normal';
                attrs.visible = false;
                attrs.tooltip ??= i18n('tip-party');
                this.callSuper(parent, attrs);
                this.getIDS().pointerEvents = 'auto'; // (in the info panel, which lets clicks through)
                this.getIDE().setAttribute('aria-haspopup', 'menu');
            },
            
            /*  The name it shows (fitted again once the fonts are in). */
            setName: function(name) {
                const key = name + '|' + document.fonts?.status;
                if (this._shown !== key) {
                    this._shown = key;
                    this.setText(i18n('info-party', name));
                    this.sizeViewToDom();
                }
            },
            
            doActivated: function() {
                this._press();
                if (this.mouseOver) this.getIDE().blur();
            }
        }),
        
        /*  What a follower does by itself (its order: see AutoFight.js), after its name (Maynard,
            12-29: it was Auto, in its menu); after your character's, what they all do: a click
            (onPress) opens the menu of them under it (the orderChoice mode: see Menus.js), or
            closes it. */
        OrderBtn = new JSClass('OrderBtn', PartyBtn, {
            /*  Shows order (its words are order-<order>'s: see Menus.js, ordersFor). */
            setOrder: function(order) {
                this.setName(i18n('order-' + order));
                this.setTooltip(i18n('order-tip-' + order) + ' ' + i18n('tip-order'));
            }
        }),
        
        /*  A quest you're on (an active node of the quests' graph: see Quests.js) in the info
            panel: its title only (Maynard, 12-29); a click (onPress) opens the character sheet
            at its Quests tab. Cut short, with an ellipsis, at QUEST_WIDTH. */
        QuestBtn = new JSClass('QuestBtn', Btn, {
            initNode: function(parent, attrs) {
                this._press = attrs.onPress;
                delete attrs.onPress;
                attrs.buttonType = 'underline';
                attrs.textColor ??= colorText;
                attrs.fontFamily = fontFamily;
                attrs.fontSize = fontSizeMedium;
                attrs.fontWeight = 'normal';
                attrs.tooltip = i18n('tip-quest');
                this.callSuper(parent, attrs);
                const ids = this.getIDS();
                ids.pointerEvents = 'auto'; // (in the info panel, which lets clicks through)
                ids.textAlign = 'left';
                ids.overflow = 'hidden';
                ids.textOverflow = 'ellipsis';
                ids.whiteSpace = 'nowrap';
            },
            
            /*  The title it shows (fitted again once the fonts are in), no wider than room. */
            setTitle: function(title, room) {
                const key = title + '|' + document.fonts?.status;
                if (this._shown !== key) {
                    this._shown = key;
                    this.setText(title);
                    this.sizeViewToDom();
                    if (this.width > room) this.setWidth(room);
                }
            },
            
            doActivated: function() {
                this._press();
                if (this.mouseOver) this.getIDE().blur();
            }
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
                // (What its max is short of its base max, in a dimmer shade of its color, and
                // what it's over it, in a brighter one: see show)
                self._lost = new View(self._track, {
                    height:HUD_BAR_HEIGHT, roundedCorners:2,
                    bgColor:`color-mix(in srgb, var(${color}) 35%, var(--grid))`
                });
                self._extra = new View(self._track, {
                    height:HUD_BAR_HEIGHT, roundedCorners:2,
                    bgColor:`color-mix(in srgb, color-mix(in srgb, var(${color}) 55%, white) 35%, var(--grid))`
                });
                // (Past whole, in a lighter color: see show)
                self._partial = new View(self._track, {
                    height:HUD_BAR_HEIGHT, bgColor:`var(${color}-partial, transparent)`, roundedCorners:2
                });
                self._fill = new View(self._track, {height:HUD_BAR_HEIGHT, bgColor:`var(${color})`, roundedCorners:2});
                self._bright = new View(self._track, {
                    height:HUD_BAR_HEIGHT, bgColor:`color-mix(in srgb, var(${color}) 55%, white)`, roundedCorners:2
                });
                self._marks = [];
            },
            
            makeValue: function(textColor) {return this.callSuper(textColor, HUD_VALUE_X + HUD_BAR_WIDTH + HUD_GAP);},
            
            /*  Shows value of max (as text: shown, in textColor, if given), with marks at the
                fractions marks (of the bar's width: of max, or of baseMax if that's more).
                Given whole, the bar's color goes only to that, and from there to value in its
                lighter color (its color's CSS variable with "-partial": AP's part of a
                point). Given baseMax (a vital's: see NumericStat.js) other than max (its
                effective max), the bar is as long as the more of them: what max is short of
                baseMax shows in a dimmer shade of its color, and what it's over it in a
                brighter one (filled as far as value goes, and fainter past that). */
            show: function(value, max, text, marks = [], {whole = value, textColor = colorText, baseMax = max} = {}) {
                const self = this,
                    // (Nothing to do if it's as it was: it's asked each frame, see InfoPanel)
                    shown = [value, max, text, whole, textColor, baseMax, ...marks].join('|');
                if (!self.visible) self.setVisible(true);
                if (shown === self._shown) return;
                self._shown = shown;
                const track = self._track,
                    scale = Math.max(max, baseMax),
                    pos = v => track.width * clamp(scale > 0 ? v / scale : 0, 0, 1),
                    // (A part narrower than the bar is tall is no taller than it's wide, in
                    // the middle, so its rounded corners still make it round: a dot, not a
                    // sliver.)
                    span = (view, from, to) => {
                        const width = Math.max(0, pos(to) - pos(from)),
                            height = Math.min(width, HUD_BAR_HEIGHT);
                        view.setX(pos(from));
                        view.setWidth(width);
                        view.setHeight(height);
                        view.setY((HUD_BAR_HEIGHT - height) / 2);
                    };
                span(self._lost, max, Math.max(max, baseMax));
                span(self._extra, baseMax, Math.max(max, baseMax));
                span(self._bright, baseMax, Math.max(baseMax, value));
                span(self._partial, 0, value);
                span(self._fill, 0, Math.min(whole, value, baseMax));
                self._value.setText(text);
                self._value.setTextColor(textColor);
                while (self._marks.length < marks.length) {
                    self._marks.push(new View(track, {width:1, height:HUD_BAR_HEIGHT, bgColor:'var(--bg)'}));
                }
                self._marks.forEach((m, i) => {
                    m.setVisible(i < marks.length);
                    if (i < marks.length) m.setX(Math.round(track.width * marks[i]) - 0.5);
                });
            }
        });
    
    /*  The info panel, at the board's top left: the selected piece (its name, and the turn;
        then bars for its AP, HP, thirst, hunger, fatigue, load and XP), the map (its seed
        is in Settings), and the quests you're on, their titles. onEndTurn() ends the turn,
        onParty() opens the menu of your pieces, or closes it, onOrder() that of what a
        follower does by itself, and onQuests() the character sheet's Quests tab: its buttons. */
    pkg.InfoPanel = new JSClass('InfoPanel', View, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {VALUE_X:HUD_VALUE_X, BTN_PAD:HUD_BTN_PAD, pieceName},
        
        
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this, {onEndTurn, onParty, onOrder, onQuests} = attrs;
            delete attrs.onEndTurn;
            delete attrs.onParty;
            delete attrs.onOrder;
            delete attrs.onQuests;
            self._onQuests = onQuests;
            attrs.width ??= INFO_WIDTH;
            self.callSuper(parent, attrs);
            
            self.getIDS().pointerEvents = 'none'; // Let clicks go through to the map.
            
            self.selected = new HudLine(self, {valueColor:colorAccent});
            self.partyBtn = new PartyBtn(self.selected, {x:HUD_VALUE_X - HUD_BTN_PAD, y:-2, onPress:onParty});
            self.orderBtn = new OrderBtn(self.selected, {y:-2, onPress:onOrder});
            self.turnBtn = new TurnBtn(self.selected, {x:HUD_VALUE_X, y:-2, onPress:onEndTurn});
            
            new View(self, {height:padding/2});
            
            // (Colors as the bars by the pieces: see index.html.)
            self.bars = Object.fromEntries([
                ['ap', '--ap-bar'], ['hp', '--hp-bar'], ...NEEDS.map(n => [n, `--${n}-bar`]),
                ['encumbrance', '--encumbrance-bar'], ['xp', '--xp-bar']
            ].map(([key, color]) => [key, new HudBar(self, {label:i18n('info-bar-' + key), color})]));
            
            new View(self, {height:padding/2});
            
            self.mapInfo = new HudLine(self);
            
            // (The quests you're on, a line each, made as they come: see update)
            self.questGap = new View(self, {height:padding/2, visible:false});
            self.questRows = [];
            
            new M.SpacedLayout(self, {axis:'y', inset:padding/2, spacing, outset:padding/2, collapseParent:true});
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        update: function() {
            const self = this,
                {name:mapName, def:mapDef, origin} = game.gameMap,
                sel = game.getSelected(),
                party = sel?.owner === 'player' && game.allPiecesOf('player').length > 1,
                isCore = sel?.id === game.playerCoreId,
                orders = party && (isCore ? game.allPiecesOf('player').some(p => game.takesOrders(p)) : game.takesOrders(sel)),
                bars = self.bars;
            // (Nothing before there's a game: your first character's being made, say)
            self.setVisible(!!mapDef);
            if (!mapDef) return;
            self.partyBtn.setVisible(party);
            self.orderBtn.setVisible(orders);
            if (orders) self.orderBtn.setOrder(isCore ? 'all-' + (game.partyOrder ?? 'each') : game.orderOf(sel));
            // (And the wind, when it's rising: see Gusts.js)
            const wind = game.windRising(...origin);
            self.mapInfo.update(wind === null ? mapName : i18n('info-map-wind', mapName, i18n('way-' + pkg.bridges.DIR_NAMES[wind])));
            // (Each bar not shown now hidden: see HudBar.show)
            const showing = new Set(),
                show = (bar, ...args) => {
                    showing.add(bar);
                    bar.show(...args);
                };
            if (sel) {
                // (With more than one piece of yours, its name's the button to choose
                // another: see PartyBtn)
                const name = pieceName(sel);
                if (party) self.partyBtn.setName(name);
                self.selected.update(party ? '' : name);
                // AP, with a dash at each whole point
                const pool = game.apMax(sel),
                    dashes = [];
                for (let k = AP_UNIT; k < pool; k += AP_UNIT) dashes.push(k / pool);
                show(bars.ap,
                    sel.ap, pool, formatAp(sel.ap) + '/' + formatAp(pool), dashes, {whole:Math.floor(sel.ap / AP_UNIT) * AP_UNIT}
                );
                const hp = sel.vitals.hp;
                show(bars.hp, hp.value, hp.effectiveMax, game.hpShown(sel) + '/' + game.maxHpShown(sel), [], {
                    baseMax:hp.baseMax
                });
                // Each need, with marks at its lower and upper (see Needs.js)
                for (const n of NEEDS) {
                    const v = game.needValue(sel, n);
                    if (v != null) {
                        const {lower, upper, max, baseMax} = game.needBounds(sel, n),
                            scale = Math.max(max, baseMax);
                        // Its value green while it does the piece good, red while it does it harm
                        const effect = ['APRecovery', 'Hp', 'Stats'].reduce((t, what) => t + game.needEffect(sel, n, what), 0),
                            text = Math.floor(v / VITAL_UNIT) + '/' + Math.floor(max / VITAL_UNIT);
                        show(bars[n], v, max, text, [lower / scale, upper / scale], {
                            textColor:effect > 0 ? colorSuccess : effect < 0 ? colorError : colorText, baseMax
                        });
                    }
                }
                // What it carries, of the most it can (see Items.js: encumbrance)
                const load = encumbranceShown(sel);
                if (load) {
                    show(bars.encumbrance, load.value, load.max, load.text, load.marks, {textColor:load.textColor});
                }
                const toLevel = game.xpRule('xpToLevel', sel);
                show(bars.xp, sel.xp, toLevel, formatXp(sel.xp) + '/' + formatXp(toLevel));
            } else {
                self.selected.update('');
            }
            // The turn, after the rest (see TurnBtn), as far along as its text goes (worked
            // out only when it changes, or once the fonts are in)
            const value = self.selected._value, {partyBtn, orderBtn, turnBtn} = self,
                // (As far from what's before it, a button, which has room at its end already)
                pastBtn = btn => btn.x + btn.width + HUD_TURN_GAP - HUD_BTN_PAD;
            turnBtn.setTurn(game.turn);
            turnBtn.setDisabled(game.over);
            if (orders) orderBtn.setX(pastBtn(partyBtn));
            const after = party ? String(pastBtn(orders ? orderBtn : partyBtn)) : value.text + '|' + document.fonts?.status;
            if (self._turnAfter !== after) {
                self._turnAfter = after;
                const range = document.createRange();
                range.selectNodeContents(value.getIDE());
                turnBtn.setX(party ? pastBtn(orders ? orderBtn : partyBtn) :
                    HUD_VALUE_X + (value.text ? Math.ceil(range.getBoundingClientRect().width) + HUD_TURN_GAP : 0));
            }
            for (const bar of Object.values(bars)) if (!showing.has(bar) && bar.visible) bar.setVisible(false);
            
            // The quests you're on (see Quests.js), the same whoever's selected: a line each
            // under the map's, "Quests" before the first, lines made as more are needed
            const titles = game.questTitles(), rows = self.questRows;
            while (rows.length < titles.length) {
                const line = new HudLine(self, {label:rows.length ? '' : i18n('info-quests')});
                line.btn = new QuestBtn(line, {x:HUD_VALUE_X - HUD_BTN_PAD, y:-2, onPress:self._onQuests});
                rows.push(line);
            }
            if (self.questGap.visible !== titles.length > 0) self.questGap.setVisible(titles.length > 0);
            rows.forEach((line, i) => {
                if (line.visible !== i < titles.length) line.setVisible(i < titles.length);
                if (i < titles.length) line.btn.setTitle(titles[i], QUEST_WIDTH);
            });
        }
    });
})(hc);
