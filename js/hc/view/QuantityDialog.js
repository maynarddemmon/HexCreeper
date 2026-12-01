(pkg => {
    'use strict';

    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}, Text, SpacedLayout, global:{keys:globalKeys}} = M,

        {
            WideView, UnderlineBtn, IconBtn, ICON_CHECKED, ICON_UNCHECKED,
            theme:{
                padding, rowHeight, cornerRadius,
                colorText, colorTextMuted, colorPanel, colorSuccess, colorError,
                fontSizeMedium, fontSizeLarge, fontFamilyMono
            }
        } = pkg,

        PANEL_WIDTH = 380,
        INPUT_WIDTH = 80,
        STEP_BIG = 10; // (Shift with an arrow key: see _inputKeyDown)

    /*  How many of a stack to take, drop or transfer (see InventoryDialog): a number from 1
        to the most that can go, which it starts at (selected, to type over), with ▼ and ▲
        (the arrow keys too; with Shift, by 10), and 1, Half and All. Enter (or Confirm)
        does it; Esc (or Cancel) doesn't. It opens over the Inventory dialog: a ModalDialog,
        not a queued one (see Dialogs.js), so it doesn't wait for that to close. */
    pkg.QuantityDialog = new JSClass('QuantityDialog', pkg.ModalDialog, {
        include: [pkg.ThreeColFooter],

        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this;
            attrs.sizingStrategy = 'fit';
            attrs.tallWidth = PANEL_WIDTH;
            attrs.cancelable = true;
            attrs.centerItemCfgs = [
                {klass:UnderlineBtn, attrs:{
                    name:'cancelBtn', text:ICON_UNCHECKED + ' ' + i18n('btn-cancel'), textColor:colorError,
                    fontSize:fontSizeLarge, valign:'middle'
                }, mixins:[{doActivated:() => self.hide()}]},
                {klass:pkg.Spacer, attrs:{name:'spacer'}},
                {klass:UnderlineBtn, attrs:{
                    name:'confirmBtn', text:ICON_CHECKED + ' ' + i18n('btn-confirm'), textColor:colorSuccess,
                    fontSize:fontSizeLarge, valign:'middle'
                }, mixins:[{doActivated:() => self._confirm()}]}
            ];

            self.callSuper(parent, attrs);

            const container = self._container = new WideView(self.getContentView());
            new SpacedLayout(container, {
                axis:'y', inset:padding, spacing:padding, outset:padding, collapseParent:true
            });

            self._msg = new Text(container, {
                x:padding, width:PANEL_WIDTH - 2 * padding, fontSize:fontSizeMedium, textColor:colorText
            });

            // ▼, the number, ▲; then 1, Half and All
            const row = new WideView(container, {height:rowHeight}),
                stepBtn = (icon, by, label) => new IconBtn(row, {
                    icon, iconSize:16, label, tooltip:label, valign:'middle', width:rowHeight - 4, height:rowHeight - 4
                }, [{doActivated:() => self._setCount(self._count + by)}]),
                down = stepBtn('chevron-down', -1, i18n('tip-qty-less')),
                input = self._input = new M.InputText(row, {
                    width:INPUT_WIDTH, height:rowHeight - 4, valign:'middle',
                    fontFamily:fontFamilyMono, fontSize:fontSizeMedium, textAlign:'right',
                    bgColor:colorPanel, textColor:colorText,
                    border:[1, 'solid', colorTextMuted], roundedCorners:cornerRadius / 2,
                    allowedChars:'0123456789', maxLength:6
                }),
                up = stepBtn('chevron-up', 1, i18n('tip-qty-more')),
                quickBtn = (key, count) => {
                    const btn = new UnderlineBtn(row, {
                        valign:'middle', fontSize:fontSizeMedium, text:i18n('btn-qty-' + key)
                    }, [{doActivated:() => self._setCount(count())}]);
                    btn.getIDE().dataset.qty = key;
                };
            input.getIDS().padding = '0 ' + padding / 2 + 'px';
            input.getIDE().setAttribute('aria-label', i18n('qty-label'));
            input.getIDE().dataset.qty = '';
            down.getIDE().dataset.qty = 'less';
            up.getIDE().dataset.qty = 'more';
            quickBtn('one', () => 1);
            quickBtn('half', () => Math.ceil(self._max / 2));
            quickBtn('all', () => self._max);
            new SpacedLayout(row, {axis:'x', inset:padding, spacing:padding});
            self.attachToDom(input, '_inputChanged', 'input');
            self.attachToDom(input, '_inputKeyDown', 'keydown');
        },


        // Methods /////////////////////////////////////////////////////////////
        /*  Shows it: title; text, what it's for; max, the most it can be (at least 1);
            onConfirm(count), called with the number chosen; and returnFocus, what gets the
            focus back when it hides (the Inventory dialog: what had it, a row's button, is
            likely gone by then, its rows made again). */
        show: function({title, text, max, onConfirm, returnFocus}) {
            const self = this;
            self._returnFocus = returnFocus;
            self.callSuper();
            self._max = Math.max(1, max);
            self._onConfirm = onConfirm;
            self.setTitle(title);
            self._msg.setText(text);
            self._setCount(self._max);
            self.setContentHeightToFit(self._container.height);
            const ide = self._input.getIDE();
            ide.focus();
            ide.select();
        },

        hide: function(ignoreRestoreFocus) {
            const returnFocus = this._returnFocus;
            this._returnFocus = null;
            this.callSuper(ignoreRestoreFocus || !!returnFocus);
            if (returnFocus && !ignoreRestoreFocus) returnFocus.focus();
        },
        
        getDefaultBtn: function() {return this.getFooterView().confirmBtn;},

        /** @private Sets the count, kept from 1 to the most, and shows it. */
        _setCount: function(n) {
            const count = this._count = Math.min(this._max, Math.max(1, Math.round(n) || 1)),
                input = this._input;
            if (String(count) !== input.getIDE().value) input.setValue(String(count));
        },

        /** @private What's typed is the count (kept within its bounds once it's done). */
        _inputChanged: function(_event) {
            const n = parseInt(this._input.getIDE().value, 10);
            this._count = Math.min(this._max, Math.max(1, n || 1));
        },

        /** @private The arrow keys step the count (with Shift, by 10), and Enter does it
            (here: the input doesn't let it on to the dialog: see ModalDialog._keyDown). */
        _inputKeyDown: function(event) {
            const e = event.value, code = M.KeyObservable.getCodeFromEvent(event),
                step = e.shiftKey ? STEP_BIG : 1;
            if (code === globalKeys.CODE_ENTER) {
                e.preventDefault();
                this._confirm();
            } else if (code === globalKeys.CODE_ARROW_UP || code === 'ArrowUp') {
                e.preventDefault();
                this._setCount(this._count + step);
            } else if (code === globalKeys.CODE_ARROW_DOWN || code === 'ArrowDown') {
                e.preventDefault();
                this._setCount(this._count - step);
            }
        },

        /** @private Does it, with the count (as typed, within its bounds). */
        _confirm: function() {
            this._inputChanged();
            const count = this._count, onConfirm = this._onConfirm;
            this.hide();
            onConfirm?.(count);
        }
    });
})(hc);
