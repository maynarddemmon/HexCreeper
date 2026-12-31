(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}, View, PlainText, SpacedLayout} = M,
        
        {
            Grid, GridCell, GridCell:{CELL_PAD}, GridRowView, ICON_CHECKED, ICON_OPEN,
            sheetParts:{ROW_HEIGHT, SheetHead},
            theme:{padding, colorText, colorTextMuted, colorSuccess, fontSizeMedium}
        } = pkg,
        
        TEXT_WIDTH = 640, // the pages' text, at most: a line to read
        // The Lore & Personae grid's columns, each sorting by its heading, and how two rows
        // sort by each, ascending (Maynard, 12-29: "a grid on the left with name and turn
        // met", and 12-30: lore in the same list, "a 'type' column")
        PERSONAE_WIDTH = 380,
        PERSONAE_COLUMNS = [{id:'name', width:140, flex:1}, {id:'type', width:70}, {id:'met', width:110}],
        PERSONAE_BY = {
            name:(a, b) => a.name.localeCompare(b.name),
            type:(a, b) => a.type.localeCompare(b.type) || a.met - b.met,
            met:(a, b) => a.met - b.met
        },
        
        /*  A row of the Lore & Personae grid, for who ({key, name, type ('person' or 'lore'),
            met (the turn)}): a button all across it (for the keyboard too) calls onPick(key).
            Its element has data-persona (the key: a person's id, a lore entry's after
            "lore:"). */
        PersonaRow = new JSClass('PersonaRow', GridRowView, {
            initNode: function(parent, attrs) {
                const self = this,
                    {who, stripe, onPick} = attrs;
                delete attrs.who;
                delete attrs.stripe;
                delete attrs.onPick;
                
                self.callSuper(parent, attrs);
                
                self.addDomClass('hc-skill-row');
                self.addDomClass('hc-persona-row');
                self.getIDE().dataset.persona = who.key;
                self._stripe = stripe;
                self._texts = [
                    ['name', who.name], ['type', i18n('sheet-personae-type-' + who.type)], ['met', i18n('talk-day', pkg.dayText(who.met))]
                ].map(([col, words]) =>
                    self.cell(col, new GridCell(self, {height:ROW_HEIGHT})).addText(CELL_PAD, pkg.escapeHtml(words)));
                const cover = self._cover = new pkg.Btn(self, {buttonType:'plain', text:''}, [
                    {doActivated:() => onPick(who.key)}
                ]);
                cover.setWidth(self.width);
                cover.setHeight(ROW_HEIGHT);
                cover.getIDS().borderRadius = '0';
                // (The row lights as it's pointed at: a button's own shade would dim one picked)
                cover.getIDS().background = 'transparent';
                cover.getIDE().setAttribute('aria-label', who.name);
                self.select(false);
            },
            
            /*  Shows whether they're the one picked. */
            select: function(on) {
                this.setBgColor(on ? 'var(--rag-sel)' : this._stripe);
                for (const text of this._texts) text.setTextColor(on ? 'var(--rag-part-ink)' : colorText);
                this._cover.getIDE().setAttribute('aria-pressed', String(on));
            },
            
            setWidth: function(v) {
                this.callSuper(v);
                this._cover?.setWidth(this.width);
            }
        });
    
    /*  The character sheet's Quests page (Maynard, 12-29: see Quests.js, CharacterSheet.js):
        what you're doing, and the log of what led to it, the same whoever's selected. */
    pkg.QuestsPage = new JSClass('QuestsPage', View, {
        initNode: function(parent, attrs) {
            this.callSuper(parent, attrs);
            new SpacedLayout(this, {axis:'y', inset:padding, spacing:padding/2, outset:padding, collapseParent:true});
        },
        
        /*  Made again: what you're doing (active: [{title, text, objectives:[{name, done}]}],
            see Quests.activeQuests), each with what it's about and what's to do there, done
            or not; then the log, newest first (log: [{title, when, left, why, told}], when and
            left the day each was reached and left, in words, left null for one you're still
            at; told, the messages shown there, [{title, text}]), so you can see what led to
            what. */
        fill: function({active = [], log = []} = {}) {
            const view = this,
                width = Math.min(TEXT_WIDTH, view.width - 2*padding),
                line = (text, attrs) => new PlainText(view, {
                    x:padding, width, text, whiteSpace:'normal', fontSize:fontSizeMedium, textColor:colorText, ...attrs
                });
            for (const sv of [...view.getSubviews()]) sv.destroy();
            new SheetHead(view, {text:i18n('sheet-quests-active')});
            if (!active.length) line(i18n('sheet-quests-none'), {textColor:colorTextMuted});
            active.forEach((q, i) => {
                if (i) new View(view, {height:padding/2});
                line(q.title, {fontWeight:'bold'}).getIDE().dataset.quest = q.id;
                if (q.text) line(q.text, {textColor:colorTextMuted});
                for (const o of q.objectives) {
                    line((o.done ? ICON_CHECKED : ICON_OPEN) + ' ' + o.name, {x:2*padding, width:width - padding, textColor:o.done ? colorSuccess : colorText});
                }
            });
            new View(view, {height:padding/2});
            new SheetHead(view, {text:i18n('sheet-quests-log')});
            if (!log.length) line(i18n('sheet-quests-log-none'), {textColor:colorTextMuted});
            for (const e of [...log].reverse()) {
                const still = e.left === null,
                    words = still ? i18n('sheet-quest-still', e.when, e.title) :
                        e.why ? i18n('sheet-quest-left', e.left, e.title, e.why) : i18n('sheet-quest-done', e.left, e.title);
                line(words, {textColor:still ? colorText : colorTextMuted}).getIDE().dataset.questLog = e.node;
                // (What was shown there, to read again: Maynard, 12-30)
                for (const m of e.told ?? []) {
                    line(m.text, {x:2*padding, width:width - padding, textColor:colorTextMuted, whiteSpace:'pre-line'}).getIDE().dataset.questTold = e.node;
                }
            }
        }
    });
    
    /*  The character sheet's Lore & Personae page (Maynard, 12-29: "review all the NPCs you've
        talked to and what was said... for the selected character only"; 12-30: and "entries on
        various topics you've uncovered or learned about", one list; see Talks.js, Quests.js,
        CharacterSheet.js): on the left, a grid of everybody the piece has talked to and all
        that's been learned, each with its type and the turn it was met or learned; on its
        right, what was said with the person picked in it, or what the lore says, each
        scrolled by itself. Or, with nothing, a note. */
    pkg.PersonaePage = new JSClass('PersonaePage', View, {
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this;
            
            self.callSuper(parent, attrs);
            
            self._note = new PlainText(self, {
                x:padding, y:padding, text:i18n('sheet-personae-none'), fontSize:fontSizeMedium, textColor:colorTextMuted, visible:false
            });
            self._grid = new Grid(self, {
                x:padding, y:padding, width:PERSONAE_WIDTH, height:ROW_HEIGHT, overflow:'hidden',
                columns:PERSONAE_COLUMNS.map(col => {
                    const label = i18n('sheet-personae-col-' + col.id);
                    return {...col, label, tip:i18n('tip-inv-sort', label)};
                }),
                onSort:id => self.sortBy(id)
            });
            self._grid.content.getIDS().overflowY = 'auto';
            self._scroll = new View(self, {x:PERSONAE_WIDTH + 2*padding, y:padding});
            self._scroll.getIDS().overflowY = 'auto';
            self._said = new View(self._scroll);
            new SpacedLayout(self._said, {axis:'y', spacing:padding/2, outset:padding, collapseParent:true});
            // How they're sorted, {id, ascending}: who it met first at the top, till a
            // heading's clicked; who's picked, their id; and whose the lines shown are
            self._sort = {id:'met', ascending:true};
            self._people = [];
            self._rows = new Map();
            self._persona = self._saidOf = null;
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Made again, height px high, for piece pieceId (its id): everybody it has talked
            with and what's been learned (people: [{key, name, type, met, lines (a person's:
            see Talks.talkedWith) or text (lore's)}]), a row each in the grid; the one picked
            stays so, if it's there, else the first is. */
        fill: function(people, pieceId, height) {
            const self = this, any = people.length > 0, inside = Math.max(ROW_HEIGHT, height - 2*padding);
            self._pieceId = pieceId;
            self._people = people;
            self.setHeight(height);
            self._note.setVisible(!any);
            self._grid.setVisible(any);
            self._scroll.setVisible(any);
            self._grid.setHeight(inside);
            self._scroll.setHeight(inside);
            self._scroll.setWidth(self.width - self._scroll.x - padding);
            self._fillGrid();
        },
        
        /** @private The grid's rows, in order (see sortBy). */
        _fillGrid: function() {
            const self = this, grid = self._grid, {id:by, ascending} = self._sort,
                list = [...self._people].sort((a, b) => (ascending ? 1 : -1) * PERSONAE_BY[by](a, b));
            self._rows = new Map();
            grid.setRows(list.map((who, i) => ({who, i})), ({who, i}, width) => {
                self._rows.set(who.key, new PersonaRow(grid, {
                    who, width, stripe:i % 2 ? 'var(--inv-row-alt)' : 'var(--inv-row)', onPick:id => self.pick(id)
                }));
            });
            grid.showSort(self._sort);
            self.pick(self._rows.has(self._persona) ? self._persona : list[0]?.key ?? null);
        },
        
        /*  Sorts the grid by column id: ascending, or the other way if it's sorted that way
            already. */
        sortBy: function(id) {
            const sort = this._sort;
            this._sort = {id, ascending:sort.id === id ? !sort.ascending : true};
            this._fillGrid();
        },
        
        /*  Picks the row with key id in the grid (null, none): it's lit, and beside it is what
            was said in the piece's conversations with that person, as the conversation's dialog
            has it (see ConverseDialog.js, talkLines), scrolled to the latest, as that is, unless
            it was theirs already; or what that lore says, from its top. */
        pick: function(id) {
            const self = this, view = self._said, scroller = self._scroll.getIDE(), {scrollTop} = scroller,
                // (Whose they are: the piece's with them)
                key = self._pieceId + '|' + id, was = self._saidOf,
                // (Clear of the scrollbar)
                width = Math.max(0, Math.min(TEXT_WIDTH, self._scroll.width - 2*padding)),
                line = (text, attrs) => new PlainText(view, {width, text, whiteSpace:'normal', ...attrs});
            self._persona = id;
            self._saidOf = key;
            for (const [who, row] of self._rows) row.select(who === id);
            for (const sv of [...view.getSubviews()]) sv.destroy();
            view.setWidth(width);
            const picked = self._people.find(who => who.key === id);
            if (picked?.type === 'lore') {
                line(picked.name, {fontSize:fontSizeMedium, fontWeight:'bold', textColor:colorText});
                line(picked.text, {fontSize:fontSizeMedium, textColor:colorText, whiteSpace:'pre-line'}).getIDE().dataset.lore = picked.id;
            }
            pkg.talkLines(picked?.lines ?? [], (text, attrs, said) => {
                const view = line(text, attrs);
                if (said) view.getIDE().dataset.said = id;
                else view.getIDE().classList.add(pkg.talkLines.DAY_CLASS);
            });
            scroller.scrollTop = key === was ? scrollTop : picked?.type === 'lore' ? 0 : scroller.scrollHeight;
        }
    });
})(hc);
