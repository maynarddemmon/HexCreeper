(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}, View, Text, SpacedLayout} = M,
        
        {
            WideView, GridCell, GridRowView, STATS, ICON_CHECKED, wrapInStyledSpan,
            theme:{
                spacing, padding, lineHeight, cornerRadius,
                colorPanelHeader, colorText, colorTextMuted, colorSuccess, colorError, colorPanel, colorAccent, colorBtn,
                fontSizeMedium, fontFamily
            }
        } = pkg,
        
        LABEL_WIDTH = 110,                     // across the sheet
        VALUE_X = padding + LABEL_WIDTH,
        STEP_SIZE = 24,                        // a + or − button
        ROW_HEIGHT = lineHeight,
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
        // (Numbers in the header's buttons' color)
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
                const input = self.input = make(self, {
                    x:VALUE_X, y:2, width:self.width - VALUE_X - padding, height:height - 4, fontSize:fontSizeMedium, bgColor:colorPanel,
                    textColor:colorText, border:[1, 'solid', colorTextMuted], roundedCorners:cornerRadius/2
                });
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
    
    // (What the character sheet's made of: its lines, and its grids' columns and rows. See
    // CharacterSheet.js)
    pkg.sheetParts = {
        LABEL_WIDTH, STEP_SIZE, ROW_HEIGHT, SKILL_COLUMNS, TRAIT_COLUMNS, skillOrder, SheetRow, SheetHead, SkillRow, TraitRow, InputRow
    };
})(hc);
