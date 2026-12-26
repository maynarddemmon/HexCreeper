(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        M = myt,
        {I18N:{get:i18n}, Text} = M,
        
        {
            WideView, Btn, ICON_CANCEL, STATS, ITEM_GOLD,
            theme:{
                spacing, padding, rowHeight,
                colorText, colorTextMuted, colorSuccess, colorError,
                fontSizeSmall, fontSizeMedium, fontSizeLarge, fontFamilyMono
            }
        } = pkg,
        
        PANEL_WIDTH = 560,
        ABOUT = {x:padding, width:PANEL_WIDTH - 2*padding, whiteSpace:'normal', fontSize:fontSizeSmall, textColor:colorTextMuted, fontFamily:fontFamilyMono},
        
        signed = n => n > 0 ? '+' + n : String(n),
        
        // An attitude (see Recruits.js) in a word
        moodOf = n => i18n('hire-mood-' + (n <= -10 ? 'spurned' : n <= -5 ? 'hostile' : n < 0 ? 'cool' : n === 0 ? 'neutral' :
            n < 5 ? 'warm' : n < 10 ? 'friendly' : 'devoted')),
        
        /*  What piece q is, in lines: its level, species and background; its HP and stats;
            what it's trained in; and what it does for those it leads. */
        linesOf = (game, q) => [
            i18n('hire-what', game.maxHpShown(q), STATS.map(s => s + ' ' + q.stats[s]).join(', ')),
            i18n('hire-skills', pkg.skills.list().filter(s => !s.innate && game.isTrained(q, s.id))
                .map(s => s.name + ' ' + game.skillLevel(q, s.id)).join(', ')),
            i18n('hire-boon', pkg.boonText(game.boonsGiven(q), game.boonSize(q)))
        ],
        whoText = q => i18n('hire-who', q.level, pkg.species.get(q.species)?.name.toLowerCase() ?? '',
            (q.backgrounds ?? []).filter(b => b.picked).map(b => pkg.backgrounds.get(b.id)?.name.toLowerCase()).join(', '));
    
    /*  Adventurers for hire (Maynard, 12-26: see js/hc/model/Recruits.js): those the board
        lists now, each with what they are, what they think of the piece reading it and why,
        and buttons to Hire or Persuade them; then your followers, each with Part ways (pressed
        twice). onDone() is called after each thing done, for the board to catch up. */
    pkg.HireDialog = new JSClass('HireDialog', pkg.AckDialog, {
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this;
            self.onDone = attrs.onDone;
            delete attrs.onDone;
            attrs.sizingStrategy = 'fit';
            attrs.tallWidth = PANEL_WIDTH;
            attrs.cancelable = true;
            
            self.callSuper(parent, attrs);
            
            self.setTitle(i18n('dlg-hire-title'));
            self.getFooterView().ackBtn.setText(ICON_CANCEL + ' ' + i18n('btn-close'));
            self._container = new WideView(self.getContentView());
            new M.SpacedLayout(self._container, {axis:'y', inset:padding, spacing:padding, outset:padding, collapseParent:true});
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Shows board f, as piece p of game's reads it. */
        show: function(game, p, f) {
            this.callSuper();
            Object.assign(this, {_game:game, _p:p, _f:f, _said:'', _good:true, _parting:null});
            this._build();
        },
        
        /** @private Everything in it, made again (after each thing done). */
        _build: function() {
            const {_container:all, _game:game, _p:p, _f:f} = this,
                most = game.followersMost(), core = game.getPlayerCore(), gold = game.countOf(p, ITEM_GOLD);
            for (const view of [...all.getSubviews()]) view.destroy();
            // (The first level at which there can be one)
            let from = core?.level ?? 1;
            while (most < 1 && from < 100 && !(game.rule('followersMost', {...game.statVars(core), level:from}) >= 1)) from++;
            new Text(all, {...ABOUT, textColor:colorText, text:i18n(most < 1 ? 'hire-count-none' : most === 1 ? 'hire-count-one' : 'hire-count',
                game.followers().length, most, core?.level ?? 1, gold, from)});
            if (this._said) new Text(all, {...ABOUT, textColor:this._good ? colorSuccess : colorError, text:this._said});
            for (const n of game.folkAt(f)) this._person(n);
            const mine = game.followers();
            if (mine.length) {
                new Text(all, {...ABOUT, textColor:colorText, fontSize:fontSizeLarge, text:i18n('hire-followers')});
                for (const q of mine) this._follower(q);
            }
            this.setContentHeightToFit(all.height);
        },
        
        /** @private A person: name, what they are (q), more lines, and buttons ([{text, tip,
            can, run}]). */
        _row: function(name, q, lines, buttons) {
            const row = new WideView(this._container), top = new WideView(row, {height:rowHeight});
            new Text(top, {x:padding, valign:'middle', text:name, fontSize:fontSizeLarge, fontWeight:'bold', textColor:colorText});
            new Text(top, {x:padding + 90, valign:'middle', text:whoText(q), fontSize:fontSizeMedium, textColor:colorText});
            let right = PANEL_WIDTH - padding;
            for (const {text, tip, can, run} of [...buttons].reverse()) {
                const btn = new Btn(top, {text, tooltip:tip, valign:'middle', fontSize:fontSizeMedium, disabled:!can}, [{doActivated:run}]);
                btn.getIDE().setAttribute('aria-label', text + ': ' + name);
                right -= btn.width;
                btn.setX(right);
                right -= spacing;
            }
            for (const text of [...lines, ...linesOf(this._game, q)]) new Text(row, {...ABOUT, text});
            new M.SpacedLayout(row, {axis:'y', spacing:spacing / 2, collapseParent:true});
        },
        
        /** @private Why something can't be done, in words ('' if it can). */
        _whyNot: function(problem, n) {
            return problem && i18n('hire-no-' + problem, problem === 'cooldown' ? this._game.askAgainIn(n) : '') + ' ';
        },
        
        /** @private One for hire, n. */
        _person: function(n) {
            const {_game:game, _p:p, _f:f} = this,
                {attitude, why} = game.attitudeOf(p, n), price = game.hirePrice(p, n),
                noHire = game.hireProblem(p, f, n), noTalk = game.persuadeProblem(p, f, n),
                mood = signed(attitude) + ', ' + moodOf(attitude),
                done = (said, good) => {
                    Object.assign(this, {_said:said, _good:good, _parting:null});
                    this.onDone?.();
                    this._build();
                };
            this._row(n.name, game.followerPiece(n), [
                why.length ? i18n('hire-attitude-why', mood, why.map(([k, v]) => i18n('hire-why-' + k, signed(v))).join('; ')) :
                    i18n('hire-attitude', mood)
            ], [{
                text:price ? i18n('btn-hire', price) : i18n('btn-hire-free'),
                tip:this._whyNot(noHire, n) + i18n('tip-hire', n.name, price), can:!noHire,
                run:() => {if (game.playerHire(p, f, n)) done(i18n('hire-hired', n.name), true);}
            }, {
                text:i18n('btn-persuade', game.persuadeChance(p, n)), tip:this._whyNot(noTalk, n) + i18n('tip-persuade', n.name), can:!noTalk,
                run:() => {
                    const r = game.playerPersuade(p, f, n);
                    if (r) done(i18n(r.success ? 'hire-persuaded' : 'hire-refused', n.name), r.success);
                }
            }]);
        },
        
        /** @private A follower of yours, q. */
        _follower: function(q) {
            const sure = this._parting === q.id;
            this._row(q.name, q, [], [{
                text:i18n(sure ? 'btn-part-sure' : 'btn-part'), tip:i18n('tip-part', q.name), can:true,
                run:() => {
                    if (sure) this._game.partWith(q);
                    Object.assign(this, {_parting:sure ? null : q.id, _said:''});
                    if (sure) this.onDone?.();
                    this._build();
                }
            }]);
        }
    });
})(hc);
