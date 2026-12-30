(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}, View, Text, PlainText, SpacedLayout} = M,
        
        {
            WideView, TabBtn, Grid, GridCell, GridRowView, STATS, ICON_CANCEL, ICON_CHECKED, ICON_OPEN, CHARACTER_NAME_MAX,
            CHARACTER_DESCRIPTION_MAX, isIntBetween, pickFits, wrapInStyledSpan,
            theme:{
                spacing, padding, lineHeight, cornerRadius,
                colorPanelHeader, colorText, colorTextMuted, colorSuccess, colorError, colorPanel,
                colorAccent, colorBtn, fontSizeSmall, fontSizeMedium, fontSizeVeryLarge, fontFamily
            },
            cfg:{HEADER_HEIGHT, DIALOG_HEADER_HEIGHT, DIALOG_FOOTER_HEIGHT}
        } = pkg,
        
        // (Maynard, 12-18: one dialog, the Inventory's size, its pages under tabs)
        PAGE_WIDTH = 900,                      // the dialog, if the window allows, and its pages, at least
        // (Maynard, 12-26: what's left of the dialog, to see the HUD's bars, wider than that:
        // it grows to it, and gives it up before being narrower)
        LEFT_MARGIN = 300,
        TAB_HEIGHT = 28,                       // a tab, at the foot of the title bar
        TABS = ['character', 'skills', 'traits', 'inventory', 'quests', 'personae'],
        // (A tab's key: H, K, T, I, Q or P, see _keyDownCapture)
        TAB_KEYS = {KeyH:'character', KeyK:'skills', KeyT:'traits', KeyI:'inventory', KeyQ:'quests', KeyP:'personae'},
        QUEST_WIDTH = 640,                     // the Quests and Personae pages' text, at most: a line to read
        // The Personae grid's columns (Maynard, 12-29: "a grid on the left with name and turn
        // met"), each sorting by its heading, and how two people sort by each, ascending
        PERSONAE_WIDTH = 300,
        PERSONAE_COLUMNS = [{id:'name', width:140, flex:1}, {id:'met', width:120}],
        PERSONAE_BY = {
            name:(a, b) => a.name.localeCompare(b.name),
            met:(a, b) => a.met - b.met
        },
        // (At least: what the page has over PAGE_WIDTH, a third to each, see _layoutPages)
        STATS_WIDTH = 215,                     // the Character page's right half: Stats on its left
        COMBAT_WIDTH = 260,                    // and Combat on its right ("10–20 bludgeoning" fits)
        PANEL_WIDTH = PAGE_WIDTH - STATS_WIDTH - COMBAT_WIDTH, // and its left: who it is, and how
        SELECT_ARROW = 26,                     // a drop-down's arrow, and room round its text
        LABEL_WIDTH = 110,                     // across the sheet
        STEP_SIZE = 24,                        // a + or − button
        VALUE_X = padding + LABEL_WIDTH,
        INPUT_WIDTH = PANEL_WIDTH - VALUE_X - padding,
        ROW_HEIGHT = lineHeight,
        DESCRIPTION_HEIGHT = 3*ROW_HEIGHT,
        PICK_ROWS = 4,                         // the most backgrounds creation can pick
        GRID_WIDTH = PAGE_WIDTH - 2*padding,   // the skills' grid, its page's width
        {CELL_PAD, ICON_SIZE} = GridCell,      // a cell's text, from its edges; a sorted heading's chevron
        CHECK_SIZE = 14,                       // a Trained or Favored box
        XP_BAR_HEIGHT = 8,                     // a skill's XP towards its next level
        UNUSABLE_OPACITY = 0.45,               // a skill it can't use (see Skills.canUseSkill)
        
        BUY_SIZE = 20,                         // a skill's − or + (levelling)
        
        /*  The skills grid's columns, left to right: id (its heading is "sheet-skill-col-" +
            id, but buy's, which has none), width (the least, for those with flex, which
            share what's left: while buy's hidden, its room) and how its heading and cells
            line up (align: left if not given). Each sorts by its heading (see BY), but buy,
            which holds − and + for the level beside it (levelling only); xp is a bar. */
        SKILL_COLUMNS = [
            {id:'group', width:72},
            {id:'name', width:104, flex:1},
            {id:'level', width:58, align:'right'},
            {id:'buy', width:2*BUY_SIZE + spacing + 2*CELL_PAD},
            {id:'value', width:60, align:'center'},
            {id:'trained', width:78, align:'center'},
            {id:'favored', width:76, align:'center'},
            {id:'xp', width:100}
        ],
        // The traits grid's columns (see TraitRow): what it is, in its tree; what it does; what
        // it takes first; its cost; and whether the piece has it (a box, if it can be bought)
        TRAIT_INDENT = 18,                     // under what it requires
        TRAIT_COLUMNS = [
            {id:'name', width:200},
            {id:'does', width:320, flex:1},
            {id:'needs', width:150},
            {id:'cost', width:56, align:'center'},
            {id:'have', width:60, align:'center'}
        ],
        // (Numbers in the header's color for them: see App.js)
        NUMBER = {fontSize:fontSizeMedium, fontFamily, textColor:colorBtn},
        
        // A skill's abilityExpr, its stats named ("(Strength + Agility) / 2"), or '' for one
        // without any (Luck's 0)
        abilityWords = expr => {
            const WORD = /\b[a-z]+\b/g;
            return (expr.match(WORD) ?? []).some(w => STATS.includes(w)) ?
                expr.replace(WORD, w => STATS.includes(w) ? i18n('stat-' + w) : w) : '';
        },
        
        /*  How two skills ({skill (as describe has it: see CharacterSheet.show), rank (its
            group's, in order)}) sort by column id, ascending: those trained (or favored)
            first; XP by how far it is towards the next level. */
        BY = {
            group:(a, b) => a.rank - b.rank,
            name:(a, b) => a.skill.name.localeCompare(b.skill.name),
            level:(a, b) => a.skill.level - b.skill.level,
            value:(a, b) => a.skill.value - b.skill.value,
            trained:(a, b) => b.skill.trained - a.skill.trained,
            favored:(a, b) => b.skill.favored - a.skill.favored,
            xp:(a, b) => a.skill.share - b.skill.share
        },
        
        /*  The ids of skills (describe's, in their order) in the order to show them: those
            it can use, then those it can't, each by sort ({id, ascending}, a column's: see
            BY) if there is one, then as they come. */
        skillOrder = (skills, sort) => {
            const ranks = new Map(),
                dir = sort?.ascending ? 1 : -1,
                by = sort ? BY[sort.id] : () => 0;
            for (const s of skills) if (!ranks.has(s.group)) ranks.set(s.group, ranks.size);
            return skills.map((skill, index) => ({skill, index, rank:ranks.get(skill.group)}))
                .sort((a, b) => (b.skill.usable - a.skill.usable) || dir * by(a, b) || a.index - b.index)
                .map(({skill}) => skill.id);
        },
        CLOSE_LABEL = ICON_CANCEL + ' ' + i18n('btn-close'),
        CONFIRM_LABEL = ICON_CHECKED + ' ' + i18n('btn-confirm'),
        INPUT_ATTRS = {
            x:VALUE_X, width:INPUT_WIDTH, fontSize:fontSizeMedium, bgColor:colorPanel, textColor:colorText,
            border:[1, 'solid', colorTextMuted], roundedCorners:cornerRadius/2
        },
        
        // A value, and if it would change, what to: the new one beside it in green.
        changed = (was, now) => String(was) === String(now) ? String(was) :
            was + ' ' + wrapInStyledSpan(now, colorSuccess),
        
        /*  A line of the sheet, as wide as what it's in: a label (labelWidth wide) and a
            value, and for a stat, buttons to put a point into it (+) or take one back (−):
            the sheet's step is called. */
        SheetRow = new JSClass('SheetRow', WideView, {
            initNode: function(parent, attrs) {
                const self = this,
                    {stat, sheet, labelWidth = LABEL_WIDTH} = attrs,
                    stepper = stat ? delta => sheet.step(stat, delta) : null,
                    valueX = padding + labelWidth;
                delete attrs.stat;
                delete attrs.sheet;
                delete attrs.labelWidth;
                attrs.height ??= ROW_HEIGHT;
                
                self.callSuper(parent, attrs);
                
                self._label = new Text(self, {x:padding, y:3, width:labelWidth, fontSize:fontSizeMedium, textColor:colorTextMuted});
                self._value = new Text(self, {x:valueX, y:3, fontSize:fontSizeMedium, textColor:colorText});
                if (stepper) {
                    const step = (icon, delta) => new pkg.IconBtn(self, {
                        y:0, width:STEP_SIZE, height:STEP_SIZE, icon, iconSize:14
                    }, [{doActivated: () => stepper(delta)}]);
                    self.minusBtn = step('minus', -1);
                    self.plusBtn = step('plus', 1);
                    // (Named for what they step: Raise Strength, Lower Strength)
                    self.plusBtn.getIDE().setAttribute('aria-label', i18n('sheet-raise', i18n('stat-' + stat)));
                    self.minusBtn.getIDE().setAttribute('aria-label', i18n('sheet-lower', i18n('stat-' + stat)));
                }
                self._fit();
            },
            
            setWidth: function(v) {
                this.callSuper(v);
                if (this.inited) this._fit();
            },
            
            /** @private Its value as wide as there's room for, its buttons at its right. */
            _fit: function() {
                const {width, _value:value, minusBtn, plusBtn} = this;
                value.setWidth(width - value.x - padding - (plusBtn ? 2*STEP_SIZE + 2*spacing : 0));
                minusBtn?.setX(width - padding - 2*STEP_SIZE - spacing);
                plusBtn?.setX(width - padding - STEP_SIZE);
            },
            
            /*  Shows label, and the value was, or if it would change, now beside it. With
                actual (what the piece's needs make a stat: see Needs.statVars), if that
                isn't now, it first, in red (green if it's more), and the rest after it in
                brackets, tip saying why; else valueTip the value's tooltip. */
            set: function(label, was, now = was, actual = now, tip = '', labelTip = '', valueTip = '') {
                this._label.setText(label);
                this._label.setTooltip(labelTip);
                const color = actual < now ? colorError : colorSuccess;
                this._value.setText(actual === now ? changed(was, now) :
                    wrapInStyledSpan(actual, color) + ' (' + changed(was, now) + ')');
                this._value.setTooltip(actual === now ? valueTip : tip);
            }
        }),
        
        /*  A section's heading, as wide as what it's in, over a line. */
        SheetHead = new JSClass('SheetHead', WideView, {
            initNode: function(parent, attrs) {
                const self = this,
                    text = attrs.text;
                delete attrs.text;
                attrs.height = ROW_HEIGHT;
                attrs.bgColor = colorPanelHeader;
                
                self.callSuper(parent, attrs);
                
                new Text(self, {x:padding, y:3, text, fontSize:fontSizeMedium, textColor:colorText, fontWeight:'bold'});
            }
        }),
        
        /*  A Trained or Favored box in the skills grid (a native checkbox, centered in what
            it's in): label names it (for screen readers), and onChange(checked) is called
            when it's clicked. */
        SkillBox = new JSClass('SkillBox', M.NativeInputWrapper, {
            initNode: function(parent, attrs) {
                const {label, onChange} = attrs;
                delete attrs.label;
                delete attrs.onChange;
                this.inputType = 'checkbox';
                attrs.width = attrs.height = CHECK_SIZE;
                attrs.align = 'center';
                attrs.valign = 'middle';
                
                this.callSuper(parent, attrs);
                
                const ide = this.getIDE();
                ide.style.margin = '0';
                ide.style.accentColor = colorAccent;
                ide.setAttribute('aria-label', label);
                ide.addEventListener('change', () => onChange(ide.checked));
            },
            
            /*  Checks it or not, with tip as its tooltip. */
            set: function(checked, tip = '') {
                this.getIDE().checked = checked;
                this.setTooltip(tip);
            }
        }),
        
        /*  A row of the skills grid, for the skill named name with this id (see
            CharacterSheet.show: describe's skills), its background stripe (its color while
            it isn't highlighted: see show): a cell for each column (see SKILL_COLUMNS),
            calling the sheet's toggleTrained, toggleFavored and stepSkill. Its element has
            data-skill (its id), and each cell's data-col (its column's). */
        SkillRow = new JSClass('SkillRow', GridRowView, {
            initNode: function(parent, attrs) {
                const self = this,
                    {sheet, skillId:id, name, stripe} = attrs;
                delete attrs.sheet;
                delete attrs.skillId;
                delete attrs.name;
                delete attrs.stripe;
                attrs.bgColor = stripe;
                
                self.callSuper(parent, attrs);
                
                // (Lighter under the pointer, still lit up if it is: see index.html)
                self.addDomClass('hc-skill-row');
                self.skillId = id;
                self._stripe = stripe;
                self.getIDE().dataset.skill = id;
                const cells = Object.fromEntries(SKILL_COLUMNS.map(({id:col}) =>
                    [col, self.cell(col, new GridCell(self, {height:ROW_HEIGHT}))]));
                self._cells = cells; // (see show and showBuy)
                // (Numbers lined up under their headings, clear of a sorted one's chevron)
                self._texts = {
                    group:cells.group.addText(CELL_PAD, '', {textColor:colorTextMuted}),
                    name:cells.name.addText(CELL_PAD, name),
                    level:cells.level.addText(CELL_PAD, '', {...NUMBER, textAlign:'right'}, ICON_SIZE),
                    value:cells.value.addText(CELL_PAD, '', {...NUMBER, textAlign:'center'}, ICON_SIZE)
                };
                // (Its XP towards the next level, a bar as the info panel's XP bar (see
                // index.html), the numbers its tooltip's)
                self._xpBar = new pkg.Bar(cells.xp, {
                    x:CELL_PAD, valign:'middle', width:SKILL_COLUMNS.at(-1).width - 2*CELL_PAD, height:XP_BAR_HEIGHT,
                    color:'var(--xp-bar)'
                });
                // (Its boxes, or where it can't be changed, ✓ or nothing, centered under their
                // headings)
                const box = (col, key, onChange) => {
                    const width = SKILL_COLUMNS.find(c => c.id === col).width - ICON_SIZE,
                        area = new View(cells[col], {width, height:ROW_HEIGHT});
                    return {
                        box:new SkillBox(area, {label:i18n(key, name), onChange}),
                        mark:new Text(area, {
                            align:'center', valign:'middle', text:'', fontSize:fontSizeMedium, textColor:colorText
                        })
                    };
                };
                self._boxes = {
                    trained:box('trained', 'sheet-skill-trained-box', on => sheet.toggleTrained(id, on)),
                    favored:box('favored', 'sheet-skill-favored-box', on => sheet.toggleFavored(id, on))
                };
                const buy = new View(cells.buy, {align:'center', valign:'middle', height:ROW_HEIGHT - 2}),
                    step = (icon, delta, key) => new pkg.IconBtn(buy, {
                        width:BUY_SIZE, height:ROW_HEIGHT - 2, icon, iconSize:14, label:i18n(key, name)
                    }, [{doActivated: () => sheet.stepSkill(id, delta)}]);
                new SpacedLayout(buy, {axis:'x', spacing, collapseParent:true});
                self.minusBtn = step('minus', -1, 'sheet-lower');
                self.plusBtn = step('plus', 1, 'sheet-raise');
            },
            
            /*  Its − and + column shown (levelling) or not, as its heading is: the grid gives
                a hidden heading's room to the others, moving their cells, but leaves this
                one where it was, over the level's (its tooltip). */
            showBuy: function(on) {this._cells.buy.setVisible(on);},
            
            /*  Its Trained or Favored (col) shown checked or not: a box that can be changed
                (enabled), with tip as its tooltip, else ✓ or nothing. */
            setBox: function(col, checked, enabled, tip) {
                const {box, mark} = this._boxes[col];
                box.setVisible(enabled);
                mark.setVisible(!enabled);
                if (enabled) {
                    box.set(checked, tip);
                } else {
                    mark.setText(checked ? ICON_CHECKED : '');
                }
            },
            
            /*  Shows skill (as describe has it: see CharacterSheet.show), as it would be,
                what's changed from before (as it was) in green: lit up a little if it's
                trained, a lot if it's favored (see index.html: --skill-trained,
                --skill-favored); its level's parts its tooltip, and its value's (its level
                and ability, with the stats that make that); its XP a bar, in numbers its
                tooltip (each its cell's, so pointing anywhere in it shows it). Its words are
                dimmed if it can't be used (its boxes, which may still train it, as they are),
                when level and value show as —, with no XP bar. */
            show: function(skill, before) {
                const self = this,
                    texts = self._texts,
                    dash = i18n('sheet-skill-none'),
                    put = (col, value, was) => {
                        texts[col].setText(String(value));
                        texts[col].setTextColor(String(value) === String(was) ? colorBtn : colorSuccess);
                    },
                    shown = s => s.usable ? s : {...s, level:dash, value:dash};
                const now = shown(skill), was = shown(before ?? skill);
                self.setBgColor(skill.favored ? 'var(--skill-favored)' : skill.trained ? 'var(--skill-trained)' :
                    self._stripe);
                texts.group.setText(skill.group);
                texts.name.setTooltip(skill.usable ? skill.tip : i18n('sheet-skill-unusable', skill.tip));
                put('level', now.level, was.level);
                put('value', now.value, was.value);
                const {start, earned, bought} = skill.parts,
                    startTag = i18n(skill.trained ? 'sheet-skill-start-trained' : 'sheet-skill-start-untrained'),
                    cells = self._cells,
                    ability = Math.round(skill.ability * 10) / 10,
                    from = abilityWords(skill.abilityExpr);
                cells.level.setTooltip(skill.usable ?
                    i18n('tip-sheet-skill-level', start, startTag, earned, bought) : '');
                cells.value.setTooltip(!skill.usable ? '' : from ?
                    i18n('tip-sheet-skill-value', skill.level, ability, from) :
                    i18n('tip-sheet-skill-value-plain', skill.level, ability));
                cells.xp.setTooltip(skill.usable ? skill.xp : '');
                self._xpBar.setVisible(skill.usable);
                self._xpBar.setShare(skill.share);
                for (const text of Object.values(texts)) text.setOpacity(skill.usable ? 1 : UNUSABLE_OPACITY);
            }
        }),
        
        /*  A row of the traits grid (Maynard, 12-27: see TraitPoints.js), for trait ({id,
            name, tip (what it does), depth, needs (what it requires, in words), cost}): a
            cell for each column (see TRAIT_COLUMNS), its box calling the sheet's
            toggleTrait. Its element has data-trait (its id). */
        TraitRow = new JSClass('TraitRow', GridRowView, {
            initNode: function(parent, attrs) {
                const self = this,
                    {sheet, trait, stripe} = attrs;
                delete attrs.sheet;
                delete attrs.trait;
                delete attrs.stripe;
                attrs.bgColor = stripe;
                
                self.callSuper(parent, attrs);
                
                self.addDomClass('hc-skill-row');
                self._stripe = stripe;
                self.getIDE().dataset.trait = trait.id;
                const cells = Object.fromEntries(TRAIT_COLUMNS.map(({id:col}) =>
                    [col, self.cell(col, new GridCell(self, {height:ROW_HEIGHT}))]));
                self._texts = [
                    cells.name.addText(CELL_PAD + trait.depth*TRAIT_INDENT, trait.name),
                    cells.does.addText(CELL_PAD, trait.tip),
                    cells.needs.addText(CELL_PAD, trait.needs, {textColor:colorTextMuted}),
                    cells.cost.addText(CELL_PAD, String(trait.cost), {...NUMBER, textColor:colorText, textAlign:'center'})
                ];
                for (const col of ['name', 'does']) cells[col].setTooltip(trait.tip);
                cells.needs.setTooltip(trait.needs);
                const area = new View(cells.have, {width:TRAIT_COLUMNS.at(-1).width, height:ROW_HEIGHT});
                self._box = new SkillBox(area, {
                    label:i18n('sheet-trait-buy', trait.name), onChange:on => sheet.toggleTrait(trait.id, on)
                });
                self._mark = new Text(area, {align:'center', valign:'middle', text:'', fontSize:fontSizeMedium, textColor:colorText});
            },
            
            /*  Shows whether the piece has it, planned (picked to buy, not confirmed), and
                whether it can (a box: why says why not, its tooltip); dimmed, if none. */
            show: function(has, planned, can, why) {
                const self = this, box = !has && (planned || can);
                self.setBgColor(has ? 'var(--skill-trained)' : planned ? 'var(--skill-favored)' : self._stripe);
                self._box.setVisible(box);
                self._mark.setVisible(!box);
                if (box) self._box.set(planned);
                self._mark.setText(has ? ICON_CHECKED : '');
                self._mark.parent.setTooltip(why);
                for (const text of self._texts) text.setOpacity(has || box ? 1 : UNUSABLE_OPACITY);
            }
        }),
        
        /*  A row of the Personae grid, for who ({id, name, met (the turn)}): a button all
            across it (for the keyboard too) calls onPick(id). Its element has data-persona
            (their id). */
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
                self.getIDE().dataset.persona = who.id;
                self._stripe = stripe;
                self._texts = [['name', who.name], ['met', i18n('talk-day', pkg.dayText(who.met))]].map(([col, words]) =>
                    self.cell(col, new GridCell(self, {height:ROW_HEIGHT})).addText(CELL_PAD, pkg.escapeHtml(words)));
                const cover = self._cover = new pkg.Btn(self, {buttonType:'plain', text:''}, [
                    {doActivated:() => onPick(who.id)}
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
        }),
        
        /*  A line of the sheet with a label and a control (an input, a text area or a
            drop-down list), for creating a character. */
        InputRow = new JSClass('InputRow', WideView, {
            initNode: function(parent, attrs) {
                const self = this,
                    {label, make, height = ROW_HEIGHT + 4} = attrs;
                delete attrs.label;
                delete attrs.make;
                attrs.height = height;
                
                self.callSuper(parent, attrs);
                
                new Text(self, {x:padding, y:5, width:LABEL_WIDTH, text:label, fontSize:fontSizeMedium, textColor:colorTextMuted});
                const input = self.input = make(self, {...INPUT_ATTRS, y:2, height:height - 4});
                input.getIDE().setAttribute('aria-label', label);
                // (In the sheet's font, not the browser's for inputs.)
                input.getIDS().fontFamily = 'inherit';
            },
            
            /** @overrides Its control as wide as there's room for. */
            setWidth: function(v) {
                this.callSuper(v);
                if (this.inited) this.input.setWidth(this.width - VALUE_X - padding);
            }
        });
    
    /*  The character sheet for one of your pieces (Maynard, 12-18): one dialog, as high as
        the window allows, and as wide as leaves LEFT_MARGIN beside it, or PAGE_WIDTH if
        that's more and the window allows (Maynard, 12-26), titled with its name, a
        drop-down of all your pieces if there are more (Maynard, 12-26: to go from one to
        another without closing it; not while points are put in and not confirmed), with
        four tabs, each a page: Character (H), Skills (K), Traits (T: Maynard, 12-27) and Inventory (I). Each key opens
        its tab (see App), switches to it, or, on it, closes the sheet (as Cancel, or
        Close, does: not creating). What's put into stats and skills and not confirmed
        stays so whichever page shows; Space, on the Inventory, ends the turn. While there
        are points to spend (levelling), Character (stat points) and Skills (skill points,
        a skill to favor) and Traits (trait points) pulse, each till it shows (Maynard, 12-20: then not again till
        the next level up, so points can be kept).
        
        Character: on the left, its name and its description (both can always be edited: a
        placed piece can be named), species, level, XP, status effects, needs, encumbrance
        and backgrounds (Maynard, 12-18: not what it has equipped, its Inventory's); on the right, side by side, its stats, and what they
        make it in combat: HP, action points (its pool, recovery and initiative),
        accuracy and so on. Skills: its skills, a grid of
        every skill a character can have, a row each (by group, or sorted by a heading;
        those it can't use at the bottom, dimmed: the order is kept till the sheet opens
        again, it's sorted, or creating, the species or a background changes): its group,
        name (its description to hover), level, value, whether it's trained and favored
        (checkboxes where they can be changed, else ✓ or nothing; the row lit up a little
        if it's trained, a lot if it's favored) and its XP towards the next level (with a
        bar; level, value and XP — for one it can't use). It has three modes.
        
        Showing (show, with no stat or skill points, nor a skill to favor): only that, with
        Close: no checkboxes.
        
        Levelling (show, with stat points to spend: see Combat.js): the points left, and +
        and − on each stat to raise it a point or lower it back (never below what it was
        when the sheet opened, nor above its species' max), a point up costing what the
        statCost rule says (Maynard, 12-18: more the further above its base; + disabled
        when there aren't enough left). With skill points (see
        Skills.js), what's left of them, + and − on each skill it's trained in (a level
        bought, or back), and Trained on one it isn't, to train it (unchecked again, its
        training, levels and favoring go back); with a skill to favor, Favored on one it's
        trained in. Each only as far as the game allows (see Skills.skillPlanProblem).
        Confirm spends what's put in (Maynard, 12-18: the rest are kept, stat points as
        skill points are); Cancel puts them all back. Cancel and Confirm only once
        something's put in (Maynard, 12-20): till then, Close, as just showing.
        
        Creating (create): your character for a new game: a name, a description, a
        species (from the playable ones: one with a pick it has nothing to pick from is
        disabled), a background for each of its picks (a row each, up to PICK_ROWS: what
        each pick can be, for the species; choosing one another row of the same pick has
        changes that one to the first not taken), a skill to train and one to favor (see
        Characters.creationSkills: Trained and Favored on what can be, what its backgrounds
        train and favor checked and disabled; checking another moves the pick, and
        unchecking it leaves none, which Confirm needs; whenever the species, a background
        or the skill trained changes, what still can be is kept, favoring the one trained
        if what was favored can't be), and the stats, from the species'
        base ones with its backgrounds' adjustments (again whenever the species or a
        background changes), + and − on each (lowering one
        gives points back), within what creation allows (see Characters.characterProblem),
        costing as levelling does. Confirm, once it has a name, makes it, keeping the
        points not spent (Maynard, 12-18: to spend later); Cancel doesn't.
        
        Levelling or creating, what would change shows beside what it is now, in green.
        
        Traits (Maynard, 12-27: see TraitPoints.js): the traits that can be bought, a grid
        of them as trees, each under what it requires, the trees it's in first: what each
        does, what it takes first and its cost, and ✓ if it has it. Levelling, what's left
        of its trait points, and a box on each it can buy (or has picked to): one picked
        lets what requires it be picked, and unpicked takes those with it. Those it can't
        have yet are dimmed. Creating, what the backgrounds picked start it with.
        
        Inventory: the Ragdoll (see Ragdoll.js); creating, only to see what the
        backgrounds picked give it (viewOnly). */
    pkg.CharacterSheet = new JSClass('CharacterSheet', pkg.ConfirmDialog, {
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this;
            attrs.sizingStrategy = 'fit';
            attrs.tallWidth = PAGE_WIDTH;
            
            self.callSuper(parent, attrs);
            
            // (On the right, padding from the window's edge, not centered: Maynard, 12-18, so
            // more of the HUD's bars show beside it)
            const panel = self.getPanelView();
            panel.setAlignOffset(padding);
            panel.setAlign('right');
            
            // The tabs, each its page's (see selectTab): in the title bar (Maynard, 12-18),
            // its layout theirs too, on the left, right after the name (as wide as it is: see
            // _fitTitle), the room past them a spacer's, then ✕; one selected at a time
            const content = self.getContentView(),
                header = self.getHeaderView(),
                headerLayout = self.getPanelView().getHeaderLayout(),
                closeBtn = self.getCloseBtn(),
                tabs = self._tabRow = new View(self, {ignorePlacement:true, visible:false, maxSelected:1, itemSelectionId:'tabId'},
                    [M.SelectionManager]);
            
            self._tabs = Object.fromEntries(TABS.map(name => [name, new TabBtn(header, {
                tabView:tabs, tabId:name, valign:'bottom', height:TAB_HEIGHT, text:i18n('tab-' + name)
            }, [{
                setSelected: function(v) {
                    this.callSuper(v);
                    if (v && this.inited) self._showPage(name);
                }
            }])]));
            
            headerLayout.moveSubviewBefore(new View(header, {width:2}), closeBtn);
            for (const name of TABS) {
                const tab = self._tabs[name];
                tab.getIDE().dataset.tab = name;
                headerLayout.moveSubviewBefore(tab, closeBtn);
            }
            // (Your pieces, in the name's place if there are more than one: Maynard, 12-26,
            // see _showPicker)
            const picker = self._picker = new M.InputSelect(header, {
                valign:'middle', height:TAB_HEIGHT, visible:false,
                bgColor:'transparent', textColor:colorText
            });
            picker.addDomClass('hc-sheet-picker');
            // (As the name would be)
            picker.getIDS().fontFamily = 'inherit';
            picker.getIDS().fontSize = fontSizeVeryLarge;
            picker.getIDE().setAttribute('aria-label', i18n('sheet-picker'));
            picker.getIDE().addEventListener('change', () => self._modeOpts.onPiece(picker.getIDE().value));
            headerLayout.moveSubviewBefore(picker, self.getPanelView().getTitleView());
            self.getPanelView().getTitleView().setLayoutHint(0);
            headerLayout.moveSubviewBefore(self._titleSpacer = new pkg.Spacer(header), closeBtn);
            headerLayout.update();
            const page = () => {
                const v = new WideView(content, {visible:false});
                v.getIDS().overflow = 'auto';
                return v;
            };
            self._pages = Object.fromEntries(TABS.map(name => [name, page()]));
            self._ragdoll = new pkg.Ragdoll(self._pages.inventory);
            self._tab = null;
            
            // Character: who it is on the left, its stats and combat on the right
            const container = self._container = new View(self._pages.character, {width:PAGE_WIDTH}),
                who = self._who = new View(container, {width:PANEL_WIDTH}),
                row = (parent, attrs) => new SheetRow(parent, {sheet:self, ...attrs}),
                head = (parent, key) => new SheetHead(parent, {text:i18n(key)}),
                select = method => (parent, attrs) => {
                    const s = new M.InputSelect(parent, attrs);
                    self.attachToDom(s, method, 'change');
                    return s;
                };
            
            // Its name (to type in: see _typed)
            self._nameInput = new InputRow(who, {label:i18n('sheet-name'), make:(parent, attrs) => {
                const input = new M.InputText(parent, {...attrs, maxLength:CHARACTER_NAME_MAX});
                input.getIDS().padding = '0 ' + padding/2 + 'px';
                self.attachToDom(input, '_typed', 'input');
                return input;
            }});
            self._descriptionInput = new InputRow(who, {label:i18n('sheet-description'), height:DESCRIPTION_HEIGHT, make:(parent, attrs) => {
                const input = new M.InputTextArea(parent, attrs);
                input.getIDE().maxLength = CHARACTER_DESCRIPTION_MAX;
                input.getIDS().padding = padding/2 + 'px';
                input.getIDS().resize = 'none';
                self.attachToDom(input, '_typedDescription', 'input');
                return input;
            }});
            // Creating: its species and the backgrounds it picks (see _setPicks)
            self._speciesInput = new InputRow(who, {label:i18n('sheet-species'), make:select('_choseSpecies')});
            self._pickRows = Array.from({length:PICK_ROWS}, (_, i) => new InputRow(who, {
                label:i18n('sheet-background'), make:(parent, attrs) => {
                    const s = new M.InputSelect(parent, attrs);
                    s.getIDE().addEventListener('change', () => self._choseBackground(i));
                    return s;
                }
            }));
            self._rowSlots = self._pickRows.map(() => null);
            
            // Species (Maynard, 12-18: on the page, its name the title), level, XP, status,
            // wounds, thirst, hunger, fatigue, encumbrance, backgrounds, boons and traits (Maynard,
            // 12-18: not what it has equipped, which its Inventory shows)
            self._infoRows = Array.from({length:14}, () => row(who));
            new SpacedLayout(who, {axis:'y', inset:padding, spacing:2, outset:padding, collapseParent:true});
            
            // Stats on the left, combat on the right
            const columns = self._columns = new View(container, {x:PANEL_WIDTH, y:padding, width:STATS_WIDTH + COMBAT_WIDTH}),
                column = (x, width) => {
                    const v = new M.View(columns, {x, width});
                    new SpacedLayout(v, {axis:'y', spacing:2, collapseParent:true});
                    return v;
                },
                left = self._left = column(0, STATS_WIDTH),
                right = self._right = column(STATS_WIDTH, COMBAT_WIDTH);
            head(left, 'sheet-stats');
            self._pointsRow = row(left, {labelWidth:LABEL_WIDTH + 2*STEP_SIZE});
            self._statRows = STATS.map(stat => row(left, {stat, labelWidth:LABEL_WIDTH}));
            head(right, 'sheet-combat');
            self._combatRows = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10].map(() => row(right, {labelWidth:LABEL_WIDTH}));
            
            // Skills: levelling, its skill points (creating, what to pick); then a grid of
            // every skill a character can have, a row each (see _fillSkills). (No heading:
            // its tab's.)
            const skills = self._skillsView = new View(self._pages.skills, {width:PAGE_WIDTH});
            new SpacedLayout(skills, {axis:'y', inset:padding, spacing:2, outset:padding, collapseParent:true});
            // (Its label as wide as the stats', to line up under them)
            self._skillPointsRow = row(skills, {labelWidth:LABEL_WIDTH});
            // (Each heading sorts by its column, but buy's, which has none: see sortSkillsBy)
            const grid = self._skillGrid = new Grid(skills, {
                x:padding, width:GRID_WIDTH, sizeHeightToRows:true, overflow:'hidden',
                columns:SKILL_COLUMNS.map(col => {
                    const label = col.id === 'buy' ? null : i18n('sheet-skill-col-' + col.id);
                    return {...col, label, tip:label && i18n('tip-inv-sort', label)};
                }),
                onSort:id => self.sortSkillsBy(id)
            });
            // (Never scrolled, as focusing a box at its foot would otherwise do.)
            grid.content.getIDS().overflow = 'clip';
            self._skillHdrs = grid.headings;
            self._skillRows = new Map(); // by skill id, in the order shown (_skillOrder)
            self._skillOrder = null;
            // How they're sorted: {id, ascending}, a column's, or null (as describe has them)
            self._skillSort = null;
            self._plan = {train:[], raise:{}, favor:[]};
            
            // Traits: levelling, its trait points; then the grid of them (see _fillTraits)
            const traits = self._traitsView = new View(self._pages.traits, {width:PAGE_WIDTH});
            new SpacedLayout(traits, {axis:'y', inset:padding, spacing:2, outset:padding, collapseParent:true});
            self._traitPointsRow = row(traits, {labelWidth:LABEL_WIDTH});
            self._traitGrid = new Grid(traits, {
                x:padding, width:GRID_WIDTH, sizeHeightToRows:true, overflow:'hidden',
                columns:TRAIT_COLUMNS.map(col => ({...col, label:i18n('sheet-trait-col-' + col.id)}))
            });
            self._traitGrid.content.getIDS().overflow = 'clip';
            self._traitRows = new Map(); // by trait id, in the order shown (_traitOrder)
            self._traitOrder = null;
            self._traitPlan = [];        // the ids of those picked to buy (see TraitPoints.js)
            
            // Quests (Maynard, 12-29: see Quests.js): what you're doing, and the log of what
            // led to it, the same whoever's selected; made as it's shown (see _fillQuests)
            self._questsView = new View(self._pages.quests, {width:PAGE_WIDTH});
            new SpacedLayout(self._questsView, {axis:'y', inset:padding, spacing:padding/2, outset:padding, collapseParent:true});
            
            // Personae (Maynard, 12-29: see Talks.js): on the left, a grid of everybody this
            // piece has talked to; on its right, what was said with the one picked in it, each
            // scrolled by itself (see _fillPersonae). Or, with nobody, a note.
            const personae = self._personaeView = new View(self._pages.personae, {width:PAGE_WIDTH});
            self._personaeNote = new PlainText(personae, {
                x:padding, y:padding, text:i18n('sheet-personae-none'), fontSize:fontSizeMedium, textColor:colorTextMuted, visible:false
            });
            self._personaeGrid = new Grid(personae, {
                x:padding, y:padding, width:PERSONAE_WIDTH, height:ROW_HEIGHT, overflow:'hidden',
                columns:PERSONAE_COLUMNS.map(col => {
                    const label = i18n('sheet-personae-col-' + col.id);
                    return {...col, label, tip:i18n('tip-inv-sort', label)};
                }),
                onSort:id => self.sortPersonaeBy(id)
            });
            self._personaeGrid.content.getIDS().overflowY = 'auto';
            self._saidScroll = new View(personae, {x:PERSONAE_WIDTH + 2*padding, y:padding});
            self._saidScroll.getIDS().overflowY = 'auto';
            self._saidView = new View(self._saidScroll);
            new SpacedLayout(self._saidView, {axis:'y', spacing:padding/2, outset:padding, collapseParent:true});
            // How they're sorted, {id, ascending}: who it met first at the top, till a
            // heading's clicked; and who's picked, their id, and whose the lines shown are
            self._personaeSort = {id:'met', ascending:true};
            self._personaeRows = new Map();
            self._persona = self._saidOf = null;
            
            // (Sized to the window as it changes, while it's showing: see _layoutPages)
            self._onResize = () => self._layoutPages();
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Shows, or levels, piece p (see above); or, with opts.create (a character to
            start from, or null for none), creates a character (see _create); at the tab
            opts.tab names ('character', the default, 'skills', 'traits' or 'inventory').
            describe(q, what) gives the lines for a piece q, as it is or would be, for what:
            'info' ([[label, value, its tooltip, if any], ...], as many as _infoRows), 'combat'
            ([[label, value], ...], as many as _combatRows),
            'skills' ([{id, name, tip (its description), group (its group's name), level,
            value, xp (towards the next level, in words), share (how far it is towards the
            next level, from 0 to 1: 1 at the most), trained, favored, innate, usable
            (whether q can use it: see Skills.canUseSkill)}], every skill a character can
            have, by group: those it can't use go to the bottom), or
            'traits' ([{id, name, tip, depth, root, needs, cost, has}], those that can be bought:
            see TraitRow, TraitPoints.traitTrees; has, whether q has it).
            statMax(stat) is the most a stat can be (its species'), and statCost(adds)
            what putting adds ({stat:n}) in costs, in stat points. preview(adds) is
            p with the points of adds ({stat:n}) put in, and the skill points of plan (see
            Skills.planCost) spent, and onConfirm(adds, plan) spends them. skills says what
            p can do with its skill points: {points() (how many it has), cost(plan) (what plan
            costs), check(plan) (what's wrong with it: '' for nothing), slots() (how many
            skills it can favor), steppable(id, plan) (whether it's trained in the skill with
            this id, with plan: whether its row has + and −)}.
            traits says what p can do with its trait points: {points(), cost(plan), check(plan)
            (as skills'; plan a list of ids, as buys everywhere here), without(plan, id)
            (plan without that one or what then can't be had)}; preview and onConfirm have
            its plan too, last.
            onName(text) and onDescription(text) are called as its name and description are
            edited. needsStats(q) is what q's needs add to each of its stats ({stat:n}, or
            null), and needsWhy(q) why, in words: a stat they change shows as it is now, in
            red (see SheetRow.set). inventory is what its Inventory shows (see Ragdoll's
            open). pieces() gives your pieces to choose from in the title bar ({id, name}),
            and onPiece(id) shows the one chosen (its id as text). */
        show: function(p, opts) {
            const self = this,
                // (Showing already, for another piece: Maynard, 12-26, see _showPicker; where
                // focus goes as it closes is where it was before it showed)
                back = self.visible ? self.prevFocus : null;
            self.callSuper();
            if (back) self.prevFocus = back;
            globalThis.addEventListener('resize', self._onResize);
            self._ragdoll.close();
            self._layoutPages();
            // (No page shows, so none's filled in, till its tab's picked: see refresh)
            self._tab = null;
            if ('create' in opts) {
                self._create(opts);
            } else {
                self._show(p, opts);
            }
            self.selectTab(opts.tab ?? 'character');
        },
        
        hide: function(ignoreRestoreFocus) {
            globalThis.removeEventListener('resize', this._onResize);
            this._ragdoll.close();
            this.callSuper(ignoreRestoreFocus);
        },
        
        setTitle: function(v, tooltip) {
            this.callSuper(v, tooltip);
            this._showPicker();
        },
        
        /** @private The drop-down of your pieces in the title bar (Maynard, 12-26), in the
            name's place, if there are more than one (not creating): choosing one shows it
            instead. Off while points are put in and not confirmed, which it would lose. */
        _showPicker: function() {
            const self = this,
                {pieces, pieceId} = self._modeOpts,
                list = pieces?.() ?? [],
                shown = list.length > 1,
                picker = self._picker,
                ide = picker.getIDE();
            self.getPanelView().getTitleView().setVisible(!shown);
            picker.setVisible(shown);
            if (shown) {
                const pending = self._pending();
                picker.setOptions(list.map(({id, name}) => ({value:String(id), label:name})));
                ide.value = String(pieceId);
                ide.disabled = pending;
                picker.setTooltip(i18n(pending ? 'tip-sheet-picker-pending' : 'tip-sheet-picker'));
            }
            self._fitTitle();
        },
        
        /** @private The name (or the drop-down) in the title bar as wide as it is, but no wider than what the
            tabs and ✕ leave it (then cut short with an ellipsis): the tabs right after it. */
        _fitTitle: function() {
            const self = this,
                layout = self.getPanelView().getHeaderLayout(),
                title = self.getPanelView().getTitleView(),
                shown = layout.subviews.filter(sv => sv.visible),
                others = shown.filter(sv => ![title, self._picker, self._titleSpacer].includes(sv)).reduce((w, sv) => w + sv.boundsWidth, 0),
                // (As the bar's layout has it: padding before, half after, spacing between)
                room = self.getHeaderView().width - padding - padding / 2 - (shown.length - 1) * spacing - others;
            if (self._picker.visible) {
                self._picker.setWidth(Math.max(0, Math.min(Math.ceil(title.measureNoWrapWidth()) + SELECT_ARROW, room)));
            } else {
                title.setWidth(Math.max(0, Math.min(Math.ceil(title.measureNoWrapWidth()), room)));
            }
            layout.update();
        },
        
        /*  Shows the tab named (one of TABS), its page. */
        selectTab: function(name) {
            const tab = this._tabs[name];
            if (!tab?.visible) return;
            if (tab.selected) {
                this._showPage(name);
            } else {
                this._tabRow.select(tab);
            }
        },
        
        /*  The tab showing (one of TABS). */
        getTab: function() {return this._tab;},
        
        /*  The Inventory brought up to date, if it's showing (after something's done in it:
            see InventoryControl). */
        refreshInventory: function() {
            if (this._tab === 'inventory' && this._ragdoll.isOpen()) {
                this._ragdoll.refresh();
                // (A turn ended there may have lost it a follower)
                this._showPicker();
            }
        },
        
        /** @private Shows the page named (see selectTab): the Inventory's drawn as it
            shows (creating, from the character as it is: what its backgrounds give it),
            what was dragged or moved there stopped as it goes; the others, up to date. */
        _showPage: function(name) {
            const self = this, ragdoll = self._ragdoll,
                // (Focus in the page going, its tab's instead, so the sheet's keys still work)
                was = self._tab ? self._pages[self._tab] : null,
                refocus = !!was && was.getIDE().contains(document.activeElement) && self._tab !== name;
            if (self._tab === 'inventory' && name !== 'inventory' && ragdoll.isOpen()) ragdoll.escape();
            self._tab = name;
            for (const t of TABS) self._pages[t].setVisible(t === name);
            if (refocus) self._tabs[name].focus();
            // (Levelling, its points shown: Maynard, 12-20, the page's tab no longer
            // pulses, here or in the piece menu, till it goes up a level again)
            if (name !== 'inventory' && self._mode === 'level') self._modeOpts.onSeen?.(name);
            if (name === 'inventory') {
                if (self._mode === 'create' && self._invOptsOf) ragdoll.open(self._invOptsOf(self._modeOpts.piece(self._adds)));
                if (ragdoll.isOpen()) ragdoll.refresh();
            } else {
                self.refresh();
            }
        },
        
        /** @private As high as the window allows, and as wide as leaves LEFT_MARGIN on its
            left (Maynard, 12-26), or PAGE_WIDTH if that's more, as far as the window allows;
            each page the room under the tabs: the Inventory's doll scaled to it, its list
            what's left, the Character page's three columns a third each of what's over
            PAGE_WIDTH, the skills' grid as wide as it. */
        _layoutPages: function() {
            const self = this,
                {innerWidth} = globalThis,
                width = Math.max(Math.min(PAGE_WIDTH, innerWidth - 2*padding), innerWidth - padding - LEFT_MARGIN),
                pageWidth = Math.max(PAGE_WIDTH, width),
                extra = Math.floor((pageWidth - PAGE_WIDTH) / 3),
                // (Clear of the header, and as far from the bottom: see ModalDialog's _updateFitHeight)
                room = Math.max(240, globalThis.innerHeight - 2*(HEADER_HEIGHT + 2) - DIALOG_HEADER_HEIGHT -
                    DIALOG_FOOTER_HEIGHT - 12),
                pageHeight = room;
            self.getPanelView().setWidth(width);
            self._fitTitle();
            for (const t of TABS) self._pages[t].setHeight(pageHeight);
            self._container.setWidth(pageWidth);
            self._who.setWidth(PANEL_WIDTH + extra);
            self._columns.setX(PANEL_WIDTH + extra);
            self._columns.setWidth(STATS_WIDTH + COMBAT_WIDTH + 2*extra);
            self._left.setWidth(STATS_WIDTH + extra);
            self._right.setX(STATS_WIDTH + extra);
            self._right.setWidth(COMBAT_WIDTH + extra);
            for (const v of [self._skillsView, self._traitsView, self._questsView, self._personaeView]) v.setWidth(pageWidth);
            if (self._tab === 'quests') self._fillQuests(self._modeOpts.quests?.());
            if (self._tab === 'personae') self._fillPersonae(self._modeOpts.personae?.());
            for (const v of [self._skillGrid, self._traitGrid]) v.setWidth(pageWidth - 2*padding);
            self._ragdoll.fitTo(width, pageHeight);
            self.setContentHeightToFit(room);
            self.refreshInventory();
        },
        
        /** @private */
        _show: function(p, opts) {
            const {
                title, describe, statMax, statCost, preview, onConfirm, onName, onDescription, needsStats, needsWhy, skills, traits,
                inventory, unseen, onSeen, pieces, onPiece, quests, personae
            } = opts;
            const self = this,
                levelling = p.statPoints.available > 0 || skills.points() > 0 || skills.slots() > 0 || traits.points() > 0;
            self._invOptsOf = null;
            self._invOpts = inventory ?? null;
            if (inventory) self._ragdoll.open(inventory);
            self._setMode(levelling ? 'level' : 'show', title, {
                describe, onConfirm, onName, onDescription, skills, traits, unseen, onSeen, pieces, onPiece, quests, personae, pieceId:p.id,
                base: () => p.stats,
                actual: () => needsStats?.(p), actualWhy: () => needsWhy?.(p) ?? '',
                limits: stat => [0, statMax(stat) - p.stats[stat]],
                points: () => p.statPoints.available,
                cost: adds => statCost(adds),
                piece: (adds, plan, buys) => Object.keys(adds).length || skills.cost(plan) || plan.favor.length || buys.length ?
                    preview(adds, plan, buys) : p
            });
            self._nameInput.input.setValue(p.name ?? '');
            self._descriptionInput.input.setValue(p.description ?? '');
            self.refresh();
        },
        
        /** @private Creates a character (see above), starting as character create
            ({name, description, species, backgrounds (the ids picked), stats}: its stats,
            if they're allowed, else its baseline). species are the playable ones ({id,
            name}), and picks(speciesId) what a character of one picks: [{count,
            choices:[{id, name}]}]. baseline(speciesId, picked) is the stats it starts
            from with the backgrounds picked (ids, in order), range(speciesId, picked,
            stat) the range a stat can be in ([min, max]), points the points it starts
            with, cost(speciesId, picked, stats) what having stats costs of them (less
            than 0 if more are lowered than raised),
            preview(ch) a piece as ch would be, and describe as for show. skills(speciesId,
            picked, train) is what it can train and favor, training train: {train:[ids],
            favor:[ids]}. onConfirm(ch)
            makes it; onCancel is called if it's not made. */
        _create: function(opts) {
            const {
                create:ch, title, species, picks, skills, baseline, range, points, cost, preview, describe, onConfirm,
                onCancel, inventory
            } = opts;
            const self = this,
                speciesSelect = self._speciesInput.input,
                // (A species with a pick it has nothing to pick from can't be had.)
                possible = id => picks(id).every(s => s.count === 0 || s.choices.length > 0);
            self._picksOf = picks;
            self._skillsOf = skills;
            // (Its Inventory: what its backgrounds give it, as it is when it's shown)
            self._invOptsOf = inventory ?? null;
            self._invOpts = null;
            self._baseline = () => baseline(speciesSelect.getIDE().value, self._picked());
            self._onCancel = onCancel;
            self._setMode('create', title, {
                describe,
                onConfirm: adds => onConfirm(self._character(adds)),
                base: () => self._baseline(),
                limits: stat => {
                    const [min, max] = range(speciesSelect.getIDE().value, self._picked(), stat),
                        base = self._baseline()[stat];
                    return [min - base, max - base];
                },
                points: () => points,
                cost: adds => cost(speciesSelect.getIDE().value, self._picked(), self._character(adds).stats),
                piece: adds => preview(self._character(adds))
            });
            speciesSelect.setOptions(species.map(o => ({value:o.id, label:o.name})));
            [...speciesSelect.getIDE().options].forEach((o, i) => {o.disabled = !possible(species[i].id);});
            self._nameInput.input.setValue(ch?.name ?? '');
            self._descriptionInput.input.setValue(ch?.description ?? '');
            const sp = species.find(s => s.id === ch?.species && possible(s.id)) ?? species.find(s => possible(s.id));
            speciesSelect.getIDE().value = sp?.id ?? '';
            self._setPicks(Array.isArray(ch?.backgrounds) ? ch.backgrounds : []);
            self._setSkillPicks(ch?.train, ch?.favor);
            // Its stats, if they're its baseline with points that are allowed
            const base = sp ? self._baseline() : {},
                adds = Object.fromEntries(STATS.map(s => [s, (ch?.stats?.[s] ?? base[s]) - base[s]])),
                fine = STATS.every(s => {
                    const [lo, hi] = self._modeOpts.limits(s);
                    return isIntBetween(adds[s], lo, hi);
                }) && self._modeOpts.cost(adds) <= points;
            self._adds = fine ? adds : {};
            self.refresh();
            self._nameInput.input.getIDE().focus();
        },
        
        /** @private */
        _setMode: function(mode, title, opts) {
            const self = this,
                editing = mode !== 'show',
                creating = mode === 'create';
            self._mode = mode;
            self._modeOpts = opts;
            self._adds = {};
            self._plan = {train:[], raise:{}, favor:[]};
            self._traitPlan = [];
            self._traitOrder = null;
            self.setTitle(title);
            self._footerFor = null;
            self._setFooter();
            for (const r of [self._speciesInput, ...self._pickRows]) r.setVisible(creating);
            // (No quests yet, creating, and nobody talked to: they're the game's)
            self._tabs.quests.setVisible(!creating);
            self._tabs.personae.setVisible(!creating);
            // (Its species, a line of its own but creating, when it's chosen above)
            self._infoRows[0].setVisible(!creating);
            self._skillOrder = null;
            self._skillHdrs.buy.setVisible(mode === 'level');
            // (Levelling with only skill points, or a skill to favor, the stats as shown.)
            const stats = creating || (editing && opts.points() > 0);
            self._pointsRow.setVisible(stats);
            for (const r of self._statRows) {
                r.minusBtn.setVisible(stats);
                r.plusBtn.setVisible(stats);
            }
        },
        
        /** @private Whether a stat or skill point has been put in, levelling, or a skill
            picked to favor or a trait to buy, not confirmed yet. */
        _pending: function() {
            const adds = this._adds, plan = this._plan;
            return Object.values(adds).some(n => n) || plan.train.length > 0 || plan.favor.length > 0 || this._traitPlan.length > 0 ||
                Object.values(plan.raise).some(n => n);
        },
        
        /** @private Cancel and Confirm creating, and levelling once a point's been put in
            (Maynard, 12-20: till then, as just showing, only Close, in red, as other
            dialogs' Close and Cancel are). */
        _setFooter: function() {
            const self = this,
                footer = self.getFooterView(),
                editing = self._mode === 'create' || (self._mode === 'level' && self._pending());
            if (self._footerFor === editing) return;
            self._footerFor = editing;
            footer.cancelBtn.setVisible(editing);
            footer.spacer.setVisible(editing);
            footer.confirmBtn.setText(editing ? CONFIRM_LABEL : CLOSE_LABEL);
            footer.confirmBtn.setTextColor(editing ? colorSuccess : colorError);
            self._showPicker();
        },
        
        /** @private The picks' rows for the species chosen: a row for each background
            it picks (see _create: picks), in order, each with what its pick can be, set to
            the next of wanted (ids) where that's one of them and not taken by another row
            of its pick, else the first not taken. The rows left over are hidden. */
        _setPicks: function(wanted) {
            const self = this,
                next = [...wanted],
                slots = self._picksOf(self._speciesInput.input.getIDE().value);
            self._rowSlots = self._pickRows.map(() => null); // each row's pick (its slot), or null
            let i = 0;
            slots.forEach((s, k) => {
                const taken = [];
                for (let n = Math.min(s.count, s.choices.length); n > 0 && i < PICK_ROWS; n--, i++) {
                    const select = self._pickRows[i].input;
                    let id = next.shift();
                    if (!s.choices.some(o => o.id === id) || taken.includes(id)) {
                        id = s.choices.find(o => !taken.includes(o.id)).id;
                    }
                    taken.push(id);
                    select.setOptions(s.choices.map(o => ({value:o.id, label:o.name})));
                    select.getIDE().value = id;
                    self._rowSlots[i] = k;
                }
            });
            if (slots.reduce((n, s) => n + Math.min(s.count, s.choices.length), 0) > PICK_ROWS) {
                console.warn('Character creation shows only', PICK_ROWS, 'background picks');
            }
            self._pickRows.forEach((r, j) => r.setVisible(self._rowSlots[j] != null));
            self._slots = slots;
        },
        
        /** @private The backgrounds picked (ids, in order). */
        _picked: function() {
            return this._pickRows.filter((r, i) => this._rowSlots[i] != null).map(r => r.input.getIDE().value);
        },
        
        /** @private The character being created, with the points of adds put in. */
        _character: function(adds) {
            const self = this,
                speciesId = self._speciesInput.input.getIDE().value,
                base = self._baseline();
            return {
                name:self._nameInput.input.value ?? '',
                description:self._descriptionInput.input.value ?? '',
                species:speciesId,
                backgrounds:self._picked(),
                stats:Object.fromEntries(STATS.map(s => [s, base[s] + (adds[s] ?? 0)])),
                train:self._train,
                favor:self._favor
            };
        },
        
        /** @private What the character being created can pick, training train (ids: see
            _create: skills). */
        _canPick: function(train) {
            return this._skillsOf(this._speciesInput.input.getIDE().value, this._picked(), train);
        },
        
        /** @private The skills picked, for the species and backgrounds chosen: train, if it
            can be trained, else the first that can; then favor, if it can be favored, training
            that, else the one trained if it can be, else the first that can. */
        _setSkillPicks: function(train, favor) {
            const self = this,
                trains = self._canPick(null).train;
            self._train = trains.includes(train) ? train : trains[0] ?? null;
            const favors = self._canPick(self._train).favor;
            self._favor = [favor, self._train].find(id => favors.includes(id)) ?? favors[0] ?? null;
        },
        
        /** @private The species was chosen: its picks (keeping those that still can be),
            and the stats as it has them. */
        _choseSpecies: function(_event) {
            const self = this;
            self._setPicks(self._picked());
            self._setSkillPicks(self._train, self._favor);
            self._adds = {};
            self._skillOrder = self._traitOrder = null;
            self.refresh();
        },
        
        /** @private A background was chosen, in row i: another row of the same pick that had it
            changes to the first not taken, and the stats are as the backgrounds have
            them. */
        _choseBackground: function(i) {
            const self = this,
                k = self._rowSlots[i];
            if (k != null) {
                const id = self._pickRows[i].input.getIDE().value,
                    same = self._pickRows.filter((r, j) => j !== i && self._rowSlots[j] === k),
                    clash = same.find(r => r.input.getIDE().value === id);
                if (clash) {
                    const taken = [id, ...same.filter(r => r !== clash).map(r => r.input.getIDE().value)];
                    clash.input.getIDE().value = self._slots[k].choices.find(o => !taken.includes(o.id))?.id ?? '';
                }
            }
            self._setSkillPicks(self._train, self._favor);
            self._adds = {};
            self._skillOrder = self._traitOrder = null;
            self.refresh();
        },
        
        /** @private The name was typed in: for the character being created, or the piece
            shown (onName). */
        _typed: function(_event) {
            const self = this;
            if (self._mode === 'create') {
                self.refresh();
            } else {
                self._modeOpts.onName?.(self._nameInput.input.value ?? '');
            }
        },
        
        /** @private The description was typed in: for the character being created, or the
            piece shown (onDescription). */
        _typedDescription: function(_event) {
            const self = this;
            if (self._mode === 'create') {
                self.refresh();
            } else {
                self._modeOpts.onDescription?.(self._descriptionInput.input.value ?? '');
            }
        },
        
        /*  What the points put in and not spent yet cost, in stat points (Maynard, 12-18:
            see the statCost rule; creating, those taken out count against). */
        getAdded: function() {return this._modeOpts.cost(this._adds);},
        
        /*  Raises stat a point (delta 1) or lowers it one (-1), if it can go there and
            there are the points for it. */
        step: function(stat, delta) {
            const self = this,
                n = (self._adds[stat] ?? 0) + delta,
                [lo, hi] = self._modeOpts.limits(stat);
            if (n >= lo && n <= hi && (delta < 0 || self._modeOpts.cost({...self._adds, [stat]:n}) <= self._modeOpts.points())) {
                self._adds[stat] = n;
                self.refresh();
            }
        },
        
        /*  Brings the page showing up to date with the points put in (the others are as they
            show: see _showPage), and what's left to spend, on the tabs, and whether it can be
            confirmed. */
        refresh: function() {
            const self = this,
                opts = self._modeOpts,
                levelling = self._mode === 'level',
                left = opts.points() - self.getAdded(),
                before = opts.piece({}, {train:[], raise:{}, favor:[]}, []),
                after = opts.piece(self._adds, self._plan, self._traitPlan),
                // What describe has for what (see show), as the piece is, and as it would be
                rows = what => {
                    const was = opts.describe(before, what);
                    return [was, after === before ? was : opts.describe(after, what)];
                };
            if (self._tab === 'character') {
                self._fillCharacter(rows, left);
            } else if (self._tab === 'skills') {
                self._fillSkills(...rows('skills'));
            } else if (self._tab === 'traits') {
                self._fillTraits(opts.describe(before, 'traits'));
            } else if (self._tab === 'quests') {
                self._fillQuests(opts.quests?.());
            } else if (self._tab === 'personae') {
                self._fillPersonae(opts.personae?.());
            }
            // (Points can be left: Maynard, 12-18, to spend when it likes)
            let ready = self._mode === 'show' || left >= 0;
            if (self._mode === 'create') {
                // (A skill to train and one to favor, where there's one to pick: see
                // Characters.characterProblem)
                const can = self._canPick(self._train);
                ready = ready && !!(self._nameInput.input.value ?? '').trim() &&
                    !!self._speciesInput.input.getIDE().value && self._picked().every(id => !!id) &&
                    pickFits(can.train, self._train) && pickFits(can.favor, self._favor);
            }
            self._setFooter();
            self.getFooterView().confirmBtn.setDisabled(!ready);
            // (Character, Skills and Traits pulse while there's anything left to spend: Maynard,
            // 12-18; 12-20, each for its own, stat points, skill points or a skill to favor,
            // and trait points, only till it's shown, see _showPage)
            const {points, slots} = levelling ? self._skillsLeft() : {},
                owed = {character:left > 0, skills:points + slots > 0, traits:levelling && self._traitsLeft() > 0};
            for (const t of Object.keys(owed)) {
                const on = levelling && owed[t] && (opts.unseen?.(t) ?? true);
                self._tabs[t][on ? 'addDomClass' : 'removeDomClass']('attention');
            }
        },
        
        /** @private The Quests page (Maynard, 12-29), made again: what you're doing (active:
            [{title, text, objectives:[{name, done}]}], see Quests.activeQuests), each with
            what it's about and what's to do there, done or not; then the log, newest first
            (log: [{title, when, left, why}], when and left the day each was reached and left,
            in words, left null for one you're still at), so you can see what led to what. */
        _fillQuests: function({active = [], log = []} = {}) {
            const self = this, view = self._questsView,
                width = Math.min(QUEST_WIDTH, view.width - 2*padding),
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
            }
        },
        
        /** @private The Personae page (Maynard, 12-29: "review all the NPCs you've talked to
            and what was said... for the selected character only"), made again: everybody the
            piece has talked with (people: [{id, name, lines}], see Talks.talkedWith), a row
            each in the grid with the turn it first talked to them; the one picked stays so,
            if they're there, else the first is. */
        _fillPersonae: function(people = []) {
            const self = this, grid = self._personaeGrid, page = self._pages.personae,
                height = Math.max(ROW_HEIGHT, page.height - 2*padding),
                {id:by, ascending} = self._personaeSort,
                list = people.map(who => ({...who, met:who.lines[0].at}))
                    .sort((a, b) => (ascending ? 1 : -1) * PERSONAE_BY[by](a, b));
            self._personaeView.setHeight(page.height);
            self._personaeNote.setVisible(!list.length);
            grid.setVisible(list.length > 0);
            self._saidScroll.setVisible(list.length > 0);
            grid.setHeight(height);
            self._saidScroll.setHeight(height);
            self._saidScroll.setWidth(self._personaeView.width - self._saidScroll.x - padding);
            self._personae = list;
            self._personaeRows = new Map();
            grid.setRows(list.map((who, i) => ({who, i})), ({who, i}, width) => {
                self._personaeRows.set(who.id, new PersonaRow(grid, {
                    who, width, stripe:i % 2 ? 'var(--inv-row-alt)' : 'var(--inv-row)', onPick:id => self.pickPersona(id)
                }));
            });
            grid.showSort(self._personaeSort);
            self.pickPersona(self._personaeRows.has(self._persona) ? self._persona : list[0]?.id ?? null);
        },
        
        /*  Sorts the Personae grid by column id: ascending, or the other way if it's sorted
            that way already. */
        sortPersonaeBy: function(id) {
            const sort = this._personaeSort;
            this._personaeSort = {id, ascending:sort.id === id ? !sort.ascending : true};
            this.refresh();
        },
        
        /*  Picks person id in the Personae grid (null, nobody): their row's lit, and beside it
            is what was said in the piece's conversations with them, as the conversation's
            dialog has it: each turn's under its day, its own lines in the accent color.
            Scrolled to the latest, as that is, unless it was theirs already. */
        pickPersona: function(id) {
            const self = this, view = self._saidView, scroller = self._saidScroll.getIDE(), {scrollTop} = scroller,
                // (Whose they are: the piece's with them)
                key = self._modeOpts.pieceId + '|' + id, was = self._saidOf,
                // (Clear of the scrollbar)
                width = Math.max(0, Math.min(QUEST_WIDTH, self._saidScroll.width - 2*padding)),
                line = (text, attrs) => new PlainText(view, {
                    width, text, whiteSpace:'normal', fontSize:fontSizeMedium, textColor:colorText, ...attrs
                });
            self._persona = id;
            self._saidOf = key;
            for (const [who, row] of self._personaeRows) row.select(who === id);
            for (const sv of [...view.getSubviews()]) sv.destroy();
            view.setWidth(width);
            let day = null;
            for (const said of self._personae.find(who => who.id === id)?.lines ?? []) {
                const when = pkg.dayText(said.at);
                if (when !== day) {
                    day = when;
                    line(i18n('talk-day', when), {fontFamily, fontSize:fontSizeSmall, textColor:colorTextMuted});
                }
                line(i18n('talk-line', said.name || i18n('talk-you'), said.text), {
                    textColor:said.by === 'pc' ? colorAccent : colorText
                }).getIDE().dataset.said = id;
            }
            scroller.scrollTop = key === was ? scrollTop : scroller.scrollHeight;
        },
        
        /** @private Levelling, what's left to spend, with what's planned: the skill points, and
            how many skills more it can favor; and the trait points. */
        _skillsLeft: function() {
            const {skills} = this._modeOpts, plan = this._plan;
            return {points:skills.points() - skills.cost(plan), slots:skills.slots() - plan.favor.length};
        },
        _traitsLeft: function() {
            const {traits} = this._modeOpts;
            return traits.points() - traits.cost(this._traitPlan);
        },
        
        /** @private The Character page: who it is, its combat and its stats, left stat points
            still to put in. rows(what) is what describe has for what, as it is and as it would
            be (see refresh). */
        _fillCharacter: function(rows, left) {
            const self = this,
                opts = self._modeOpts,
                base = opts.base(),
                // (What its needs do to its stats, and why: see Needs.needsStats)
                actual = opts.actual?.(), why = opts.actualWhy?.() ?? '';
            for (const [views, what] of [[self._infoRows, 'info'], [self._combatRows, 'combat']]) {
                const [was, now] = rows(what);
                views.forEach((r, i) => r.set(was[i][0], was[i][1], now[i][1], undefined, '', '', now[i][2] ?? ''));
            }
            self._pointsRow.set(i18n('sheet-points'), left);
            STATS.forEach((stat, i) => {
                const r = self._statRows[i],
                    added = self._adds[stat] ?? 0,
                    now = base[stat] + added,
                    [lo, hi] = opts.limits(stat);
                r.set(i18n('stat-' + stat), base[stat], now, Math.max(0, Math.round(now + (actual?.[stat] ?? 0))), why);
                r.minusBtn.setDisabled(added <= lo);
                r.plusBtn.setDisabled(added >= hi || opts.cost({...self._adds, [stat]:added + 1}) > opts.points());
            });
            self._columns.setHeight(Math.max(self._left.height, self._right.height));
            self._container.setHeight(Math.max(self._who.height, self._columns.y + self._columns.height + padding));
        },
        
        /** @private The skills grid, from was's skills and now's (see show: describe), as
            it is and as it would be: a row for each, in the order kept (_skillOrder: now's,
            sorted, those it can't use at the bottom, made again when it's null: see
            skillOrder), what would change in green. Levelling, what's left of its skill points (and how many more it can
            favor) shows above it, and each row's Trained, Favored, − and + are enabled if
            they can be done (see toggleTrained, toggleFavored, stepSkill); creating, what to
            pick, and Trained and Favored on what can be picked. */
        _fillSkills: function(was, now) {
            const self = this,
                mode = self._mode,
                skills = self._modeOpts.skills,
                plan = self._plan,
                creating = mode === 'create',
                levelling = mode === 'level',
                // (Creating, what can be picked: see Characters.creationSkills)
                canTrain = creating ? self._canPick(null).train : [],
                canFavor = creating ? self._canPick(self._train).favor : [],
                fine = p => !skills.check(p);
            if (!self._skillOrder) {
                const grid = self._skillGrid,
                    order = skillOrder(now, self._skillSort);
                // (Locked while they're made, so their cells are placed under the headings once
                // they're all there.)
                grid.setLocked(true);
                for (const r of self._skillRows.values()) r.destroy();
                self._skillRows = new Map(order.map((id, i) => [id, new SkillRow(grid, {
                    sheet:self, skillId:id, name:now.find(s => s.id === id).name, width:grid.content.width,
                    stripe:i % 2 ? 'var(--inv-row-alt)' : 'var(--inv-row)'
                })]));
                grid.setLocked(false);
                self._skillOrder = order;
            }
            for (const skill of now) {
                const r = self._skillRows.get(skill.id),
                    id = skill.id;
                if (!r) continue;
                const before = was.find(s => s.id === id),
                    planned = plan.train.includes(id),
                    steps = levelling && skills.steppable(id, plan);
                r.show(skill, before);
                r.showBuy(levelling);
                if (creating) {
                    r.setBox('trained', skill.trained, canTrain.includes(id));
                    r.setBox('favored', skill.favored, canFavor.includes(id));
                } else if (levelling) {
                    const train = {...plan, train:[...plan.train, id]};
                    r.setBox('trained', skill.trained, planned || (!skill.trained && fine(train)),
                        i18n('tip-sheet-train', skill.name, skills.cost({train:[id]})));
                    r.setBox('favored', skill.favored, plan.favor.includes(id) ||
                        (!skill.favored && fine({...plan, favor:[...plan.favor, id]})));
                } else {
                    r.setBox('trained', skill.trained, false);
                    r.setBox('favored', skill.favored, false);
                }
                r.plusBtn.setVisible(steps);
                r.minusBtn.setVisible(steps);
                if (steps) {
                    r.plusBtn.setDisabled(!fine(self._stepped(id, 1)));
                    r.minusBtn.setDisabled(!self._stepped(id, -1));
                }
            }
            // What's left to spend: levelling, skill points and skills to favor; creating, the
            // skill to train and the one to favor, while they're still to be picked
            const {points, slots} = levelling ? self._skillsLeft() : {points:0, slots:0},
                available = {
                    points,
                    trained:creating && canTrain.length && self._train == null ? 1 : 0,
                    favored:levelling ? slots : creating && canFavor.length && self._favor == null ? 1 : 0
                },
                parts = Object.entries(available).filter(([, n]) => n > 0)
                    .map(([key, n]) => i18n('sheet-available-' + key + (n === 1 ? '-1' : ''), n));
            self._skillPointsRow.setVisible(levelling || creating);
            self._skillPointsRow.set(i18n('sheet-available'), parts.join(', ') || i18n('sheet-available-none'));
        },
        
        /** @private The traits grid, of traits (see show: describe), as the piece is: a row
            for each, the trees it's in first (the order kept till the sheet opens again, or
            creating, the species or a background changes); levelling, what's left of its
            trait points above it, and a box on each it can pick to buy (see toggleTrait). */
        _fillTraits: function(traits) {
            const self = this,
                levelling = self._mode === 'level',
                buying = self._modeOpts.traits,
                plan = self._traitPlan;
            if (!self._traitOrder) {
                const grid = self._traitGrid,
                    // (A tree it's in: it has one of it)
                    in_ = new Set(traits.filter(t => t.has).map(t => t.root)),
                    order = [...traits.filter(t => in_.has(t.root)), ...traits.filter(t => !in_.has(t.root))];
                self._traitRows = new Map();
                grid.setRows(order.map((trait, i) => ({trait, i})), ({trait, i}, width) => {
                    self._traitRows.set(trait.id, new TraitRow(grid, {
                        sheet:self, trait, width, stripe:i % 2 ? 'var(--inv-row-alt)' : 'var(--inv-row)'
                    }));
                });
                self._traitOrder = order.map(t => t.id);
            }
            for (const t of traits) {
                const problem = levelling && !t.has && !plan.includes(t.id) ? buying.check([...plan, t.id]) : '';
                self._traitRows.get(t.id)?.show(t.has, plan.includes(t.id), levelling && !problem,
                    problem ? i18n('sheet-trait-cant-' + problem, t.needs, t.cost) : '');
            }
            const left = levelling ? self._traitsLeft() : 0;
            self._traitPointsRow.setVisible(levelling);
            self._traitPointsRow.set(i18n('sheet-available'), left > 0 ?
                i18n('sheet-available-traits' + (left === 1 ? '-1' : ''), left) : i18n('sheet-available-none'));
        },
        
        /*  The box of the trait with this id was checked (on) or unchecked, levelling: it's
            picked to buy, if it can be, or not, nor what's picked that requires it. */
        toggleTrait: function(id, on) {
            const self = this, {traits} = self._modeOpts;
            if (self._mode === 'level') {
                const next = on ? [...self._traitPlan, id] : traits.without(self._traitPlan, id);
                if (!traits.check(next)) self._traitPlan = next;
            }
            self.refresh();
        },
        
        /*  Sorts the skills grid by column id: ascending, or the other way if it's sorted
            that way already (kept till it's sorted another way: see skillOrder). */
        sortSkillsBy: function(id) {
            const self = this,
                sort = self._skillSort;
            self._skillSort = {id, ascending:sort?.id === id ? !sort.ascending : true};
            self._skillGrid.showSort(self._skillSort);
            self._skillOrder = null;
            self.refresh();
        },
        
        /** @private The plan with a level more (delta 1) of the skill with this id bought,
            or one less (-1), or null if there's none to take back. */
        _stepped: function(id, delta) {
            const plan = this._plan,
                n = (plan.raise[id] ?? 0) + delta,
                raise = {...plan.raise, [id]:n};
            if (n <= 0) delete raise[id];
            return n >= 0 ? {...plan, raise} : null;
        },
        
        /*  Buys a level of the skill with this id (delta 1), or takes one back (-1), if that
            can be done. */
        stepSkill: function(id, delta) {
            const self = this,
                plan = self._stepped(id, delta);
            if (plan && !self._modeOpts.skills.check(plan)) {
                self._plan = plan;
                self.refresh();
            }
        },
        
        /*  Trained on the skill with this id was checked (on) or unchecked. Creating, it's
            the skill picked to train, or there's none, what's favored kept if it still can
            be, else the one trained if it can be (see _setSkillPicks). Levelling, it's
            trained, if it can be; or its training (and the levels bought in it, and its
            favoring) is taken back. */
        toggleTrained: function(id, on) {
            const self = this,
                plan = self._plan;
            if (self._mode === 'create') {
                const train = on ? id : null,
                    favors = self._canPick(train).favor;
                self._train = train;
                self._favor = [self._favor, train].find(s => s != null && favors.includes(s)) ?? null;
            } else if (self._mode === 'level') {
                const raise = {...plan.raise};
                delete raise[id];
                const next = on ? {...plan, train:[...plan.train, id]} :
                    {train:plan.train.filter(s => s !== id), raise, favor:plan.favor.filter(s => s !== id)};
                if (!self._modeOpts.skills.check(next)) self._plan = next;
            }
            self.refresh();
        },
        
        /*  Favored on the skill with this id was checked (on) or unchecked: creating, it's
            the skill picked to favor, or there's none; levelling, it's favored, if it can
            be, or not. */
        toggleFavored: function(id, on) {
            const self = this,
                plan = self._plan;
            if (self._mode === 'create') {
                self._favor = on ? id : null;
            } else if (self._mode === 'level') {
                const next = {...plan, favor:on ? [...plan.favor, id] : plan.favor.filter(s => s !== id)};
                if (!self._modeOpts.skills.check(next)) self._plan = next;
            }
            self.refresh();
        },
        
        // (Not while typing in the description: Enter there is a new line.)
        getDefaultBtn: function() {
            const btn = this.getFooterView().confirmBtn;
            return btn.disabled || document.activeElement === this._descriptionInput.input.getIDE() ? null : btn;
        },
        
        doConfirm: function() {
            const self = this;
            if (!self.getFooterView().confirmBtn.disabled) {
                self.hide();
                // (Levelling with nothing put in, it's Close: see _setFooter)
                if (self._mode === 'create' || (self._mode === 'level' && self._pending())) {
                    self._modeOpts.onConfirm(self._adds, self._plan, self._traitPlan);
                }
            }
        },
        
        doCancel: function() {
            const self = this;
            self.hide();
            if (self._mode === 'create') self._onCancel?.();
        },
        
        /*  A tab's key (H, K, T, I: see TAB_KEYS) switches to its tab, or, on it, closes it
            (levelling, as Cancel does: not creating); not while typing in a field. On the
            Inventory, Space ends the turn, and Esc first stops what's dragged or moved (see
            Ragdoll's escape). */
        _keyDownCapture: function(event) {
            const self = this,
                code = M.KeyObservable.getCodeFromEvent(event),
                e = event.value,
                active = document.activeElement,
                // (A Trained or Favored box isn't somewhere to type.)
                typing = ['TEXTAREA', 'SELECT'].includes(active?.tagName) ||
                    (active?.tagName === 'INPUT' && active.type !== 'checkbox'),
                // (Shift+K, Shift+T and Shift+Q too, Skills', Traits' and Quests' on the board, K
                // being the combat log's, T Throw and Q a step north-west; Shift+H and
                // Shift+I nothing, as there: Maynard, 12-16, they're free)
                plain = !e.ctrlKey && !e.metaKey && !e.altKey && (!e.shiftKey || ['KeyK', 'KeyT', 'KeyQ'].includes(code)),
                tab = plain && !typing ? TAB_KEYS[code] : null,
                onInventory = self._tab === 'inventory' && self._ragdoll.isOpen();
            let retval;
            if (tab && self._tabs[tab].visible) {
                if (tab !== self._tab) {
                    self.selectTab(tab);
                } else if (self._mode !== 'create') {
                    self.doCancel();
                }
                retval = false;
            } else if (onInventory && !typing && self._invOpts && code === M.global.keys.CODE_SPACE) {
                e.preventDefault();
                self._invOpts.onEndTurn?.();
                retval = false;
            } else if (onInventory && code === M.global.keys.CODE_ESC && self._ragdoll.escape()) {
                retval = false;
            } else {
                retval = self.callSuper(event);
            }
            return retval;
        },
        
        /*  Enter on one of the Inventory's own buttons is that button's (see ModalDialog's
            _keyDown). */
        _keyDown: function(event) {
            if (!this._ragdoll.contains(event.value.target)) this.callSuper(event);
        }
    });
})(hc);
