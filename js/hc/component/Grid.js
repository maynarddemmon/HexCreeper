(pkg => {
    'use strict';

    const JSClass = JS.Class,
        M = myt,
        {View, Text} = M,
        
        {Btn, ICON_DIR, theme:{lineHeight, colorText, colorTextMuted, fontSizeMedium}} = pkg,
        
        ROW_HEIGHT = lineHeight,    // a grid's rows, and its headings
        CELL_PAD = 4,               // a cell's text, from its edges
        ICON_SIZE = 14,             // a sorted heading's chevron
        WIDEST = 4000,              // a column with flex, at most
        
        /*  Markup in a cell or a heading (see Fitted's addHtml): its contents laid out by
            index.html's .hc-grid-html, on the line, its last part at its right if it's
            .right. */
        Markup = new JSClass('GridMarkup', View, {
            setHtml: function(v) {
                if (this.html !== v) {
                    this.html = v;
                    this.getIDE().innerHTML = v;
                }
            }
        }),
        
        /*  An icon from img/icons/ by name, in view, drawn in its text color (see IconBtn). */
        icon = (view, name) => {
            const ids = new View(view, {width:ICON_SIZE, height:ICON_SIZE}).getIDS();
            ids.pointerEvents = 'none';
            ids.backgroundColor = 'currentColor';
            ids.mask = ids.webkitMask = 'url(' + ICON_DIR + name + '.svg) center / contain no-repeat';
        },
        
        /*  A cell (or a column's heading) whose text fills what's left of it after its x,
            less reserve (room for a sorted heading's chevron, which a number's cell keeps too,
            to line up under it); its chevron (at its right) and cover (a heading's sort
            button) follow its width. */
        Fitted = new JS.Module('Fitted', {
            setWidth: function(v) {
                this.callSuper(v);
                this.fit();
            },
            
            fit: function() {
                const {text, chevron, cover, width, reserve = 0} = this;
                if (text) text.setWidth(Math.max(0, width - text.x - CELL_PAD - reserve));
                chevron?.setX(width - ICON_SIZE - 2);
                cover?.setWidth(width);
            },
            
            /*  Its text, at x: html (text is markup), with attrs (see Text); reserve as
                above. */
            addText: function(x, html, attrs, reserve = 0) {
                this.reserve = reserve;
                const text = this.text = new Text(this, {
                    x, valign:'middle', text:html, fontSize:fontSizeMedium, textColor:colorText, ...attrs
                });
                text.enableEllipsis();
                this.fit();
                return text;
            },
            
            /*  Markup in it (html: Maynard, 12-20, the Inventory's headings, their totals
                and buttons), at x, in place of a text (setHtml changes it: see Markup), at
                its right with align 'right'; reserve as above. */
            addHtml: function(x, html, align = 'left', reserve = 0) {
                this.reserve = reserve;
                const text = this.text = new Markup(this, {x, height:ROW_HEIGHT});
                text.addDomClass('hc-grid-html');
                if (align === 'right') text.addDomClass('right');
                text.setHtml(html);
                this.fit();
                return text;
            }
        });
    
    /*  A cell of a grid's row (a myt.Grid's: see CharacterSheet.js),
        ROW_HEIGHT high: a View with a text that fits it (addText: see Fitted). */
    pkg.GridCell = new JSClass('GridCell', View, {
        include: [Fitted],
        
        extend: {ROW_HEIGHT, CELL_PAD, ICON_SIZE}
    });
    
    /*  A column's heading in a grid, ROW_HEIGHT high: with onSort, a button (cover) over it
        all that sorts by it (sortTip its tooltip), its chevron showing which way, if it's
        sorted (sortState: it can change). Only one with flex can be resized, and not by
        hand: it takes up what's left. */
    pkg.GridHeading = new JSClass('GridHeading', View, {
        include: [M.GridColHdr, Fitted],
        
        initNode: function(parent, attrs) {
            const self = this,
                {onSort, sortTip} = attrs;
            delete attrs.onSort;
            delete attrs.sortTip;
            attrs.height = ROW_HEIGHT;
            attrs.resizerCursor = 'default';
            attrs.resizable ??= attrs.flex > 0;
            
            self.callSuper(parent, attrs);
            
            self.resizer.setVisible(false);
            if (onSort) {
                const cover = self.cover = new Btn(self, {buttonType:'plain', text:'', tooltip:sortTip}, [
                    {doActivated:onSort}
                ]);
                cover.setHeight(ROW_HEIGHT);
                cover.getIDS().borderRadius = '0';
                cover.getIDE().setAttribute('aria-label', sortTip);
                cover.getIDE().dataset.sort = self.columnId;
            }
            self._showSort();
        },
        
        setSortState: function(v) {
            this.callSuper(v);
            if (this.inited) this._showSort();
        },
        
        setLast: function(v) {
            this.callSuper(v);
            this.resizer?.setVisible(false);
        },
        
        /*  Its text (see Fitted), letting clicks through to its sort button under it. */
        addText: function(x, html, attrs, reserve) {
            const text = this.callSuper(x, html, attrs, reserve);
            if (this.cover) text.getIDS().pointerEvents = 'none';
            return text;
        },
        
        /*  Its markup (see Fitted), as its text is. */
        addHtml: function(x, html, align, reserve) {
            const text = this.callSuper(x, html, align, reserve);
            if (this.cover) text.getIDS().pointerEvents = 'none';
            return text;
        },
        
        /** @private Its chevron, up if it's sorted ascending, down if descending, none if
            it isn't sorted (or doesn't sort). */
        _showSort: function() {
            const self = this,
                state = self.sortState;
            self.chevron?.destroy();
            self.chevron = null;
            if (self.cover && state !== 'none') {
                const chevron = self.chevron = new View(self, {valign:'middle', width:ICON_SIZE, height:ICON_SIZE});
                chevron.getIDS().pointerEvents = 'none';
                icon(chevron, state === 'ascending' ? 'chevron-up' : 'chevron-down');
            }
            self.fit();
        }
    });
    
    /*  A grid (a myt.Grid: Maynard, 12-20, the character sheet's skills, the Inventory's
        lists), as they all look: nothing between its rows or columns, its headings' row
        in --inv-head. columns: [{id, width (the least, for one with flex, which share
        what's left), flex, align, label (its heading's text, if it has one), tip (its sort
        button's tooltip: without one, it doesn't sort)}], each a heading (see
        GridHeading; headings, by id), onSort(id) called as one's clicked (see showSort).
        Its rows are placed in order (see GridRowView), never sorted by it. Scrolled (not
        sizeHeightToRows), its columns fit beside its scrollbar, not under it (see
        fitScrollbar); with isAutoScrolling (see myt.Grid), its rows scroll as something's
        dragged near their top or bottom (see myt.AutoScroller). */
    pkg.Grid = new JSClass('Grid', M.Grid, {
        extend: {ROW_HEIGHT, CELL_PAD, ICON_SIZE},
        
        initNode: function(parent, attrs) {
            const self = this,
                {columns = [], onSort} = attrs;
            delete attrs.columns;
            delete attrs.onSort;
            attrs.bgColor ??= 'transparent';
            attrs.rowSpacing ??= 0;
            attrs.columnSpacing ??= 0;
            // (The scrollbar's width, as its rows are scrolled: see fitScrollbar)
            self._bar = 0;
            
            self.callSuper(parent, attrs);
            
            self.header.setBgColor('var(--inv-head)');
            self.headings = Object.fromEntries(columns.map(({id, width, flex = 0, align, label, tip}) => {
                const hdr = new pkg.GridHeading(self, {
                    columnId:id, minValue:width, maxValue:flex ? WIDEST : width, value:width, flex, sortable:!!tip,
                    ...tip ? {onSort:() => onSort(id), sortTip:tip} : {}
                });
                if (label != null) hdr.addText(CELL_PAD, label, {textColor:colorTextMuted, textAlign:align}, tip ? ICON_SIZE : 0);
                return [id, hdr];
            }));
            self.setLocked(false);
        },
        
        /*  Each heading's chevron as sort ({id, ascending}: the column it's sorted by, or
            null, none) says. */
        showSort: function(sort) {
            for (const [id, hdr] of Object.entries(this.headings)) {
                if (hdr.sortable) hdr.setSortState(sort?.id !== id ? 'none' : sort.ascending ? 'ascending' : 'descending');
            }
        },
        
        /*  Its rows as rows (each made by make(spec, width): a GridRowView), in their
            place, what was there gone, scrolled as they were (Maynard, 12-20: they're
            made again each time what's shown changes). */
        setRows: function(specs, make) {
            const self = this,
                scroller = self.content.getIDE(),
                top = scroller.scrollTop,
                width = self.header.width;
            self.setLocked(true);
            for (const row of [...self.rows]) row.destroy();
            for (const spec of specs) make(spec, width);
            self.setLocked(false);
            self.fitScrollbar();
            scroller.scrollTop = top;
        },
        
        /*  Its columns as wide as what's beside its rows' scrollbar, if they have one, the
            headings' row too, which ends where the rows do (Maynard, 12-20: not under it);
            called as what's in it, or its size, changes. */
        fitScrollbar: function() {
            const self = this,
                scroller = self.content.getIDE(),
                bar = Math.max(0, scroller.offsetWidth - scroller.clientWidth);
            if (bar === self._bar) return;
            self._bar = bar;
            self.setGridWidth(self.width);
            self._updateContentWidth({value:self.header.width});
        },
        
        /** @overrides myt.GridController: its columns beside its rows' scrollbar. */
        setGridWidth: function(v) {
            this.callSuper(this.valueFromEvent(v) - this._bar);
        },
        
        /** @overrides myt.Grid: its rows as wide as its headings' row, and what scrolls
            them that and its scrollbar. */
        _updateContentWidth: function(event) {
            const content = this.content,
                w = event.value;
            content.setWidth(w + this._bar);
            for (const sv of content.getSubviews()) sv.setWidth(w);
        }
    });
    
    /*  A row of a grid (a myt.Grid's, as Grid's: see setRows), ROW_HEIGHT high unless it's
        given a height; domClass, its element's classes, and domAttrs, its attributes ({name:
        value}, those that are null left out). cell(col, view) makes view its cell under
        column col's heading (the grid places it so: see myt.GridRow), its element's
        data-col col. */
    pkg.GridRowView = new JSClass('GridRowView', View, {
        include: [M.GridRow],
        
        initNode: function(parent, attrs) {
            const {domClass = '', domAttrs = {}} = attrs;
            delete attrs.domClass;
            delete attrs.domAttrs;
            attrs.height ??= ROW_HEIGHT;
            
            this.callSuper(parent, attrs);
            
            const el = this.getIDE();
            el.classList.add(...domClass.split(' ').filter(Boolean));
            for (const [name, value] of Object.entries(domAttrs)) {
                if (value != null) el.setAttribute(name, value);
            }
        },
        
        cell: function(col, view) {
            view.getIDE().dataset.col = col;
            this.addRef(col, view);
            return view;
        }
    });
    
    /*  A row of a grid across all its columns (Maynard, 12-20: a note, a heading of a part
        of it, what's opened under a row), its markup html, as high as that is at the
        width the grid gives it. */
    pkg.GridWideRow = new JSClass('GridWideRow', pkg.GridRowView, {
        initNode: function(parent, attrs) {
            const {html = ''} = attrs;
            delete attrs.html;
            
            this.callSuper(parent, attrs);
            
            this.getIDE().innerHTML = html;
            this._fitHeight();
        },
        
        setWidth: function(v) {
            const was = this.width;
            this.callSuper(v);
            if (this.inited && this.width !== was) this._fitHeight();
        },
        
        /** @private As high as what's in it. */
        _fitHeight: function() {
            const ods = this.getODS();
            ods.height = 'auto';
            this.setHeight(this.getODE().offsetHeight);
            ods.height = this.height + 'px';
        }
    });
})(hc);
