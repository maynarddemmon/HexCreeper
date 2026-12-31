(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        M = myt,
        {I18N:{get:i18n}, PlainText} = M,
        
        {
            WideView, Btn, ICON_CANCEL,
            theme:{spacing, padding, colorTextMuted, fontSizeSmall, fontSizeMedium, fontFamily}
        } = pkg,
        
        WIDTH = 560,
        LINE = {x:padding, width:WIDTH - 2*padding, whiteSpace:'normal', fontSize:fontSizeSmall, textColor:colorTextMuted, fontFamily};
    
    /*  A dialog with somebody in the town (see HireDialog.js, KeeperDialog.js): lines of text,
        and rows with buttons at their right, one under another, gap apart, in its _container,
        made again after each thing done (each one's own _build). onDone() is called after each
        thing done, for the board to catch up. */
    pkg.TalkDialog = new JSClass('TalkDialog', pkg.AckDialog, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {WIDTH},
        
        
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this, {onDone, gap = padding} = attrs;
            self.onDone = onDone;
            delete attrs.onDone;
            delete attrs.gap;
            attrs.sizingStrategy = 'fit';
            attrs.tallWidth = WIDTH;
            attrs.cancelable = true;
            
            self.callSuper(parent, attrs);
            
            self.getFooterView().ackBtn.setText(ICON_CANCEL + ' ' + i18n('btn-close'));
            self._container = new WideView(self.getContentView());
            new M.SpacedLayout(self._container, {axis:'y', inset:padding, spacing:gap, outset:padding, collapseParent:true});
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /** @private Takes everything out of it, to be made again. (Focus in there goes to the
            dialog, or it would to its Close, for Enter to press.) */
        _clear: function() {
            if (this._container.getIDE().contains(document.activeElement)) this.getIDE().focus({preventScroll:true});
            for (const view of [...this._container.getSubviews()]) view.destroy();
        },
        
        /** @private A line of text (muted and small, but as attrs say), as many lines as it
            takes, in its _container or parent. Returns its view. */
        _line: function(text, attrs = {}, parent = this._container) {
            return new PlainText(parent, {...LINE, ...attrs, text});
        },
        
        /** @private Buttons ([{text, tip, can, run, name (what it's for, for a screen reader:
            row's own, if not given)}]) at the right of view row, in order. */
        _buttons: function(row, name, buttons) {
            let right = WIDTH - padding;
            for (const {text, tip, can, run, name:of = name} of [...buttons].reverse()) {
                const btn = new Btn(row, {text, tooltip:tip, valign:'middle', fontSize:fontSizeMedium, disabled:!can}, [{doActivated:run}]);
                btn.getIDE().setAttribute('aria-label', text + ': ' + of);
                right -= btn.width;
                btn.setX(right);
                right -= spacing;
            }
        }
    });
})(hc);
