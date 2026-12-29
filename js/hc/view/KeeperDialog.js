(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        M = myt,
        {I18N:{get:i18n}, Text} = M,
        
        {
            WideView, Btn, ICON_CANCEL, ITEM_GOLD,
            theme:{
                spacing, padding, rowHeight,
                colorText, colorTextMuted, colorSuccess,
                fontSizeSmall, fontSizeMedium, fontSizeLarge, fontFamilyMono
            }
        } = pkg,
        
        PANEL_WIDTH = 560,
        WORN_X = 300, // where how worn each thing is goes, across a row
        LINE = {x:padding, width:PANEL_WIDTH - 2*padding, whiteSpace:'normal', fontSize:fontSizeSmall, textColor:colorTextMuted, fontFamily:fontFamilyMono};
    
    /*  Somebody who keeps a place, talked to (Maynard, 12-28: see js/hc/model/Keepers.js): the
        smith or the leatherworker, who mend things for gold: each thing that's worn, your piece's,
        then those of any of yours near, with what mending it costs, and buttons to have all of
        it done, or all that's equipped; and the apothecary, who makes them: each thing, what it
        takes and what it costs, once or as many times over as you can. onDone() is called after each thing done, for the board to catch up. */
    pkg.KeeperDialog = new JSClass('KeeperDialog', pkg.AckDialog, {
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this;
            self.onDone = attrs.onDone;
            delete attrs.onDone;
            attrs.sizingStrategy = 'fit';
            attrs.tallWidth = PANEL_WIDTH;
            attrs.cancelable = true;
            
            self.callSuper(parent, attrs);
            
            self.getFooterView().ackBtn.setText(ICON_CANCEL + ' ' + i18n('btn-close'));
            self._container = new WideView(self.getContentView());
            new M.SpacedLayout(self._container, {axis:'y', inset:padding, spacing:spacing, outset:padding, collapseParent:true});
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Shows keeper q, talked to by piece p of game's. */
        showKeeper: function(game, p, q) {
            Object.assign(this, {_game:game, _p:p, _q:q, _said:''});
            this.show();
            this.setTitle(q.name);
            this._build();
        },
        
        /** @private Everything in it, made again (after each thing done). */
        _build: function() {
            const {_container:all, _game:game, _p:p, _q:q} = this, {says, mends, makes} = game.keeperOf(q),
                line = (text, attrs = {}) => {new Text(all, {...LINE, ...attrs, text});},
                owners = game.mendable(p, q), items = owners.flatMap(o => o.items), on = items.filter(it => game.isOn(it));
            for (const view of [...all.getSubviews()]) view.destroy();
            line(pkg.hireText.whoText(q));
            if (says) line(i18n('keeper-says', says), {textColor:colorText, fontSize:fontSizeMedium});
            line(i18n('keeper-gold', game.countOf(p, ITEM_GOLD)));
            if (this._said) line(this._said, {textColor:colorSuccess});
            if (items.length) {
                // (With some of it packed, spare or to sell, what's equipped on its own too)
                const top = this._row(i18n('mend-heading'), '', [
                    ...on.length && on.length < items.length ? [this._btnFor(on, 'btn-mend-on', 'tip-mend-on')] : [],
                    ...items.length > 1 ? [this._btnFor(items, 'btn-mend-all', 'tip-mend-all')] : []
                ]);
                top.setHeight(rowHeight);
                for (const o of owners) {
                    if (owners.length > 1) line(o.p.name || i18n('keeper-yours'), {textColor:colorText, fontWeight:'bold'});
                    for (const it of o.items) {
                        const name = game.itemName({...it, durability:undefined});
                        this._row(game.isOn(it) ? i18n('mend-on', name) : name,
                            i18n('mend-worn', game.conditionOf(it).name, game.durabilityOf(it), pkg.durability.WHOLE), [this._btnFor([it], 'btn-mend', 'tip-mend')]);
                    }
                }
            } else if (mends.length) {
                line(i18n('mend-none', q.name), {textColor:colorText});
            }
            for (const make of makes) {
                const have = game.makeCount(p, make), price = game.makePrice(p, make),
                    most = Math.min(have, Math.floor(game.countOf(p, ITEM_GOLD) / price));
                this._row(make.name, '', [this._makeBtn(make, 1), ...most > 1 ? [this._makeBtn(make, most)] : []], fontSizeMedium);
                line(i18n('make-takes', make.takes, make.with.reduce((n, kind) => n + game.countOf(p, kind), 0)));
            }
            this.setContentHeightToFit(all.height);
        },
        
        /** @private A button that has items mended, for a row: {text, tip, name (for a screen
            reader), can, run}. */
        _btnFor: function(items, text, tip) {
            const {_game:game, _p:p, _q:q} = this, price = items.reduce((n, it) => n + game.mendPrice(p, it), 0),
                problem = game.mendProblem(p, q, items), what = items.map(it => game.itemName({...it, durability:undefined})).join(', ');
            return {
                text:i18n(text, price), name:what, can:!problem,
                tip:(problem ? i18n('mend-no-' + problem) + ' ' : '') + i18n(tip, what, price),
                run:() => {
                    if (!game.playerMend(p, q, items)) return;
                    this._said = i18n(items.length > 1 ? 'mend-done-all' : 'mend-done', items.length > 1 ? items.length : what, price);
                    this.onDone?.();
                    this._build();
                }
            };
        },
        
        /** @private A button that has make made, times over, for a row (see _btnFor). */
        _makeBtn: function(make, times) {
            const {_game:game, _p:p, _q:q} = this, price = times * game.makePrice(p, make), problem = game.makeProblem(p, q, make, times),
                what = times > 1 ? i18n('keeper-times', times, make.name) : make.name;
            return {
                text:times > 1 ? i18n('btn-make-times', times, price) : i18n('btn-make-one', price), name:make.name, can:!problem,
                tip:(problem ? i18n('mend-no-' + problem) + ' ' : '') + i18n('tip-make', q.name, what, price),
                run:() => {
                    if (!game.playerMake(p, q, make, times)) return;
                    this._said = i18n('make-done', what, price);
                    this.onDone?.();
                    this._build();
                }
            };
        },
        
        /** @private A row: name (a heading, with no worn, of size), how worn it is, and buttons
            (see _btnFor) at its right. */
        _row: function(name, worn, buttons, size = fontSizeLarge) {
            const row = new WideView(this._container, {height:rowHeight}), heading = !worn;
            new Text(row, {
                x:padding, valign:'middle', text:name, textColor:colorText,
                ...heading ? {fontSize:size} : {fontSize:fontSizeMedium, width:WORN_X - padding - spacing, whiteSpace:'nowrap', textOverflow:'ellipsis', overflow:'hidden', tooltip:name}
            });
            if (worn) new Text(row, {x:WORN_X, valign:'middle', text:worn, fontSize:fontSizeSmall, textColor:colorTextMuted, fontFamily:fontFamilyMono});
            let right = PANEL_WIDTH - padding;
            for (const {text, tip, name:of, can, run} of [...buttons].reverse()) {
                const btn = new Btn(row, {text, tooltip:tip, valign:'middle', fontSize:fontSizeMedium, disabled:!can}, [{doActivated:run}]);
                btn.getIDE().setAttribute('aria-label', text + ': ' + of);
                right -= btn.width;
                btn.setX(right);
                right -= spacing;
            }
            return row;
        }
    });
})(hc);
