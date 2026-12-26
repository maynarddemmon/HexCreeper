(pkg => {
    'use strict';
    
    const M = myt,
        {I18N:{get:i18n}} = M,
        
        {spacing, fontSizeMedium} = pkg.theme,
        
        MENU_WIDTH = 130,
        
        // A key as it's shown: "J", or with Shift, "⇧R" (long: "Shift+R")
        keyText = (key, long = false) => key === key.toLowerCase() ? key.toUpperCase() :
            long ? i18n('key-shift', key) : '⇧' + key,
        
        // An item's label, with its key, if it has one: "Jump (J)", or with Shift, "Rest (⇧R)";
        // and its tooltip, likewise: "... (J)", "... (Shift+R)"
        labelOf = item => item.label() + (item.key ? ` (${keyText(item.key)})` : ''),
        tipOf = item => item.tip() + (item.key ? ` (${keyText(item.key, true)})` : '');
    
    /*  A small menu that floats beside the selected piece, listing what can be done on or by
        it (opened by clicking the piece again, or with Enter: see App). items: [{label(), tip(), enabled(), run()}], and optionally shown() (whether it's there at all),
        and optionally key (its key, shown after its label and its tooltip: so a tip never
        names it) and attention() (whether it has something waiting, so it pulses);
        labels, tooltips, whether each is enabled and wants attention are refreshed every
        frame, so an item that can't be used shows, disabled. Picking an item calls
        onPick, then the item's run. */
    pkg.PieceMenu = new JS.Class('PieceMenu', M.View, {
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this,
                items = attrs.items,
                onPick = attrs.onPick;
            delete attrs.items;
            delete attrs.onPick;
            attrs.width ??= MENU_WIDTH;
            attrs.visible = false;
            
            self.callSuper(parent, attrs);
            
            self.getIDE().setAttribute('role', 'menu');
            self._buttons = items.map(item => {
                const btn = new pkg.Btn(self, {width:self.width, text:labelOf(item), fontSize:fontSizeMedium}, [{
                    doActivated: () => {
                        if (item.enabled()) {
                            onPick();
                            item.run();
                        }
                    }
                }]);
                btn.getIDE().setAttribute('role', 'menuitem');
                btn.item = item;
                return btn;
            });
            new M.SpacedLayout(self, {axis:'y', spacing, collapseParent:true});
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Brings the labels, tooltips and enabled states up to date. */
        refresh: function() {
            for (const btn of this._buttons) {
                const {item} = btn;
                btn.setText(labelOf(item));
                btn.setTooltip(tipOf(item));
                btn.setVisible(item.shown?.() ?? true);
                btn.setDisabled(!btn.visible || !item.enabled());
                btn[item.attention?.() ? 'addDomClass' : 'removeDomClass']('attention');
            }
        },
        
        /*  Moves the keyboard focus to the next (delta 1) or previous (-1) item that can be
            used, wrapping round; with none focused, to the first or last. */
        moveFocus: function(delta) {
            const usable = this._buttons.filter(btn => btn.isFocusable());
            if (usable.length) {
                const i = usable.findIndex(btn => btn.focused),
                    next = i < 0 ? (delta > 0 ? 0 : usable.length - 1) : (i + delta + usable.length) % usable.length;
                usable[next].focus();
            }
        },
        
        /*  Puts the menu beside a piece whose center is at (sx, sy), size px across, to its
            right if there's room, else its left, kept inside the parent. */
        placeNear: function(sx, sy, size) {
            const parent = this.parent,
                gap = size * 0.6,
                w = this.width,
                h = this.height,
                x = sx + gap + w <= parent.width ? sx + gap : sx - gap - w;
            this.setX(Math.max(0, Math.min(parent.width - w, x)));
            this.setY(Math.max(0, Math.min(parent.height - h, sy - h / 2)));
        }
    });
})(hc);
