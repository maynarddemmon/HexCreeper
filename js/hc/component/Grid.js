(pkg => {
    'use strict';

    const JSClass = JS.Class,
        M = myt,
        {View, Text} = M,
        
        {Btn, ICON_DIR, theme:{lineHeight, colorText, fontSizeMedium}} = pkg,
        
        ROW_HEIGHT = lineHeight,    // a grid's rows, and its headings
        CELL_PAD = 4,               // a cell's text, from its edges
        ICON_SIZE = 14,             // a sorted heading's chevron
        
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
            }
        });
    
    /*  A cell of a grid's row (a myt.Grid's: see InventoryDialog.js and CharacterSheet.js),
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
})(hc);
