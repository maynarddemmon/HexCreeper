(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        M = myt,
        {I18N:{get:i18n}, PlainText} = M,
        
        {
            WideView, ITEM_GOLD, capitalize:cap,
            theme:{
                spacing, padding, rowHeight,
                colorText, colorTextMuted, colorSuccess,
                fontSizeSmall, fontSizeMedium, fontSizeLarge, fontFamily
            }
        } = pkg,
        
        WORN_X = 300; // where how worn each thing is goes, across a row
    
    /*  Somebody who keeps a place, talked to (Maynard, 12-28: see js/hc/model/Keepers.js): the
        smith or the leatherworker, who mend things for gold: each thing that's worn, your piece's,
        then those of any of yours near, with what mending it costs, and buttons to have all of
        it done, or all that's equipped; and the apothecary, who makes them: each thing, what it
        takes and what it costs, once or as many times over as you can; the leatherworker does that
        with leather too: tans each raw hide you have, and of each leather, makes what it can be
        made into (a list its Make… opens). */
    pkg.KeeperDialog = new JSClass('KeeperDialog', pkg.TalkDialog, {
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            attrs.gap = spacing;
            
            this.callSuper(parent, attrs);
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
                line = (text, attrs) => this._line(text, attrs),
                owners = game.mendable(p, q), items = owners.flatMap(o => o.items), on = items.filter(it => game.isOn(it));
            // (As far down it as it was)
            const scroller = this.getContentView().getIDE(), {scrollTop} = scroller;
            this._clear();
            line(pkg.hireText.whoText(q));
            if (says) line(i18n('keeper-says', says), {textColor:colorText, fontSize:fontSizeMedium});
            line(i18n('keeper-gold', game.countOf(p, ITEM_GOLD)));
            if (this._said) line(this._said, {textColor:colorSuccess});
            if (items.length) {
                // (With some of it packed, spare or to sell, what's equipped on its own too)
                const top = this._row(i18n('mend-heading'), '', [
                    ...on.length && on.length < items.length ? [this._mendBtn(on, '-on')] : [],
                    ...items.length > 1 ? [this._mendBtn(items, '-all')] : []
                ]);
                top.setHeight(rowHeight);
                for (const o of owners) {
                    if (owners.length > 1) line(o.p.name || i18n('keeper-yours'), {textColor:colorText, fontWeight:'bold'});
                    for (const it of o.items) {
                        const name = game.itemName({...it, durability:undefined});
                        this._row(game.isOn(it) ? i18n('mend-on', name) : name,
                            i18n('mend-worn', game.conditionOf(it).name, game.durabilityOf(it), pkg.durability.WHOLE), [this._mendBtn([it])]);
                    }
                }
            } else if (mends.length) {
                line(i18n('mend-none', q.name), {textColor:colorText});
            }
            for (const make of makes) {
                const price = game.makePrice(p, make), most = Math.min(game.makeCount(p, make), Math.floor(game.countOf(p, ITEM_GOLD) / price)),
                    btn = times => this._makeBtn(make.name, times, price, 'btn-make', game.makeProblem(p, q, make, times),
                        () => game.playerMake(p, q, make, times));
                this._row(make.name, '', [btn(1), ...most > 1 ? [btn(most)] : []], fontSizeMedium);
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
                resists = hide => pkg.Damage.describe(pkg.hides.get(hide)?.resistance ?? null),
                btn = (craft, hide, times, text) => this._makeBtn(game.craftLabels(craft, hide).into, times, game.orderPrice(p, craft, hide), text,
                    game.orderProblem(p, q, craft, hide, times), () => game.playerOrder(p, q, craft, hide, times));
            this._row(i18n('leather-heading'), '', []);
            if (!tans.length && !works.length) line(i18n('leather-none', q.name), {textColor:colorText});
            for (const o of tans) {
                for (const craft of o.crafts) {
                    const most = Math.min(Math.floor(o.count / craft.from[o.kind]), Math.floor(gold / game.orderPrice(p, craft, o.hide)));
                    this._row(i18n('leather-tan-into', cap(label(o)), craft.into[0].count[1]), '',
                        [btn(craft, o.hide, 1, 'btn-tan'), ...most > 1 ? [btn(craft, o.hide, most, 'btn-tan')] : []], fontSizeMedium);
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
                    this._row('– ' + cap(game.bareName(craft.into[0].kind)), i18n('rag-craft-these', craft.from[o.kind]), [btn(craft, o.hide, 1, 'btn-make')]);
                }
            }
        },
        
        /** @private A button for a row (see _row) that has something done for gold: its text, the
            name of what it's for (for a screen reader), its tip, problem (why it can't be done: see
            Keepers.js; or ''), does() (has it done: returns whether it was), and said, what's said
            of it then. */
        _btn: function({text, name, tip, problem, does, said}) {
            return {
                text, name, can:!problem, tip:(problem ? i18n('mend-no-' + problem) + ' ' : '') + tip,
                run:() => {
                    if (!does()) return;
                    this._said = said;
                    this.onDone?.();
                    this._build();
                }
            };
        },
        
        /** @private A button that has items mended: one, or all that's equipped (which '-on'), or
            all ('-all'). */
        _mendBtn: function(items, which = '') {
            const {_game:game, _p:p, _q:q} = this, price = game.mendCost(p, items),
                what = items.map(it => game.itemName({...it, durability:undefined})).join(', ');
            return this._btn({
                text:i18n('btn-mend' + which, price), name:what, tip:i18n('tip-mend' + which, what, price),
                problem:game.mendProblem(p, q, items), does:() => game.playerMend(p, q, items),
                said:items.length > 1 ? i18n('mend-done-all', items.length, price) : i18n('mend-done', what, price)
            });
        },
        
        /** @private A button that has something (name) made, times over, for each gold a time: text,
            'btn-make' or 'btn-tan' (and '-one' or '-times'); problem and does as _btn's. */
        _makeBtn: function(name, times, each, text, problem, does) {
            const price = times * each, what = times > 1 ? i18n('keeper-times', times, name) : name;
            return this._btn({
                text:times > 1 ? i18n(text + '-times', times, price) : i18n(text + '-one', price), name,
                tip:i18n('tip-make', this._q.name, what, price), problem, does, said:i18n('make-done', what, price)
            });
        },
        
        /** @private A row: name (a heading, with no worn, of size), how worn it is, and buttons
            (see _btn) at its right. */
        _row: function(name, worn, buttons, size = fontSizeLarge) {
            const row = new WideView(this._container, {height:rowHeight}), heading = !worn;
            new PlainText(row, {
                x:padding, valign:'middle', text:name, textColor:colorText,
                ...heading ? {fontSize:size} : {fontSize:fontSizeMedium, width:WORN_X - padding - spacing, whiteSpace:'nowrap', textOverflow:'ellipsis', overflow:'hidden', tooltip:name}
            });
            if (worn) new PlainText(row, {x:WORN_X, valign:'middle', text:worn, fontSize:fontSizeSmall, textColor:colorTextMuted, fontFamily});
            this._buttons(row, name, buttons);
            return row;
        }
    });
})(hc);
