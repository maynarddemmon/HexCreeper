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
                fontSizeSmall, fontSizeMedium, fontSizeLarge, fontFamily
            }
        } = pkg,
        
        PANEL_WIDTH = 560,
        cap = text => text.replace(/^./, c => c.toUpperCase()),
        WORN_X = 300, // where how worn each thing is goes, across a row
        LINE = {x:padding, width:PANEL_WIDTH - 2*padding, whiteSpace:'normal', fontSize:fontSizeSmall, textColor:colorTextMuted, fontFamily};
    
    /*  Somebody who keeps a place, talked to (Maynard, 12-28: see js/hc/model/Keepers.js): the
        smith or the leatherworker, who mend things for gold: each thing that's worn, your piece's,
        then those of any of yours near, with what mending it costs, and buttons to have all of
        it done, or all that's equipped; and the apothecary, who makes them: each thing, what it
        takes and what it costs, once or as many times over as you can; the leatherworker does that
        with leather too: tans each raw hide you have, and of each leather, makes what it can be
        made into (a list its Make… opens). onDone() is called after each thing done, for the board to catch up. */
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
            Object.assign(this, {_game:game, _p:p, _q:q, _said:'', _open:null});
            this.show();
            this.setTitle(q.name);
            this._build();
            this.getContentView().getIDE().scrollTop = 0;
        },
        
        /** @private Everything in it, made again (after each thing done). */
        _build: function() {
            const {_container:all, _game:game, _p:p, _q:q} = this, {says, mends, makes, crafts} = game.keeperOf(q),
                line = (text, attrs = {}) => {new Text(all, {...LINE, ...attrs, text});},
                owners = game.mendable(p, q), items = owners.flatMap(o => o.items), on = items.filter(it => game.isOn(it));
            // (As far down it as it was)
            const scroller = this.getContentView().getIDE(), {scrollTop} = scroller;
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
            if (crafts.length) this._buildLeather(line);
            this.setContentHeightToFit(all.height);
            scroller.scrollTop = scrollTop;
        },
        
        /** @private The leatherworker's part of it (see Keepers.leatherWork); line puts one in. */
        _buildLeather: function(line) {
            const {_game:game, _p:p, _q:q} = this, {tans, works} = game.leatherWork(p, q), gold = game.countOf(p, ITEM_GOLD),
                label = ({kind, hide, count}) => game.itemLabel(game.setHide({kind, count}, hide)),
                resists = hide => pkg.Damage.describe(pkg.hides.get(hide)?.resistance ?? null);
            this._row(i18n('leather-heading'), '', []);
            if (!tans.length && !works.length) line(i18n('leather-none', q.name), {textColor:colorText});
            for (const o of tans) {
                for (const craft of o.crafts) {
                    const most = Math.min(Math.floor(o.count / craft.from[o.kind]), Math.floor(gold / game.orderPrice(p, craft, o.hide)));
                    this._row(i18n('leather-tan-into', cap(label(o)), craft.into[0].count[1]), '', [
                        this._orderBtn(craft, o.hide, 1, 'btn-tan'), ...most > 1 ? [this._orderBtn(craft, o.hide, most, 'btn-tan')] : []
                    ], fontSizeMedium);
                }
            }
            for (const o of works) {
                const key = o.kind + '|' + o.hide, open = this._open === key, name = label(o), what = resists(o.hide);
                this._row(cap(name), '', [{
                    text:i18n(open ? 'btn-leather-hide' : 'btn-leather-make'), name, can:true, tip:i18n('tip-leather-make', q.name, name),
                    run:() => {
                        this._open = open ? null : key;
                        this._build();
                    }
                }], fontSizeMedium);
                if (what) line(i18n('rag-hide-resists', what));
                if (!open) continue;
                for (const craft of o.crafts) {
                    this._row('– ' + cap(game.bareName(craft.into[0].kind)), i18n('rag-craft-these', craft.from[o.kind]), [this._orderBtn(craft, o.hide, 1, 'btn-make')]);
                }
            }
        },
        
        /** @private A button that has craft done with leather of hide, times over, for a row (see
            _btnFor): text, "btn-make" or "btn-tan" (and "-one" or "-times"). */
        _orderBtn: function(craft, hide, times, text) {
            const {_game:game, _p:p, _q:q} = this, price = times * game.orderPrice(p, craft, hide), problem = game.orderProblem(p, q, craft, hide, times),
                one = game.craftLabels(craft, hide).into, what = times > 1 ? i18n('keeper-times', times, one) : one;
            return {
                text:times > 1 ? i18n(text + '-times', times, price) : i18n(text + '-one', price), name:one, can:!problem,
                tip:(problem ? i18n('mend-no-' + problem) + ' ' : '') + i18n('tip-make', q.name, what, price),
                run:() => {
                    if (!game.playerOrder(p, q, craft, hide, times)) return;
                    this._said = i18n('make-done', what, price);
                    this.onDone?.();
                    this._build();
                }
            };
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
            if (worn) new Text(row, {x:WORN_X, valign:'middle', text:worn, fontSize:fontSizeSmall, textColor:colorTextMuted, fontFamily});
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
