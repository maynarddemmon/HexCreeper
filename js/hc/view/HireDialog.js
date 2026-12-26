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
    
    // What a person for hire, or a follower, is, and its attitude, for the status too
    pkg.hireText = {whoText, moodText:n => signed(n) + ', ' + moodOf(n)};
    
    /*  Adventurers for hire (Maynard, 12-26: see js/hc/model/Recruits.js), one of two things:
        - showPerson: one of them, talked to: what they are, what they think of the piece
          talking and why, and buttons to Hire or Persuade them;
        - showBoard: the tavern's board: who's in town and who's away, then your followers,
          each with Part ways (pressed twice).
        onDone() is called after each thing done, for the board to catch up. */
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
        /*  Shows person q, talked to by piece p of game's. */
        showPerson: function(game, p, q) {
            Object.assign(this, {_game:game, _p:p, _f:null, _q:q});
            this._open(q.name);
        },
        
        /*  Shows board f, as piece p of game's reads it. */
        showBoard: function(game, p, f) {
            Object.assign(this, {_game:game, _p:p, _f:f, _q:null});
            this._open(i18n('dlg-hire-title'));
        },
        
        /** @private */
        _open: function(title) {
            this.show();
            this.setTitle(title);
            Object.assign(this, {_said:'', _good:true, _parting:null});
            this._build();
        },
        
        /** @private Everything in it, made again (after each thing done). */
        _build: function() {
            const {_container:all, _game:game, _p:p, _f:f, _q:q} = this,
                most = game.followersMost(), core = game.getPlayerCore(), gold = game.countOf(p, ITEM_GOLD),
                heading = text => {new Text(all, {...ABOUT, textColor:colorText, fontSize:fontSizeLarge, text});};
            for (const view of [...all.getSubviews()]) view.destroy();
            // (The first level at which there can be one)
            let from = core?.level ?? 1;
            while (most < 1 && from < 100 && !(game.rule('followersMost', {...game.statVars(core), level:from}) >= 1)) from++;
            new Text(all, {...ABOUT, textColor:colorText, text:i18n(most < 1 ? 'hire-count-none' : most === 1 ? 'hire-count-one' : 'hire-count',
                game.followers().length, most, core?.level ?? 1, gold, from)});
            if (this._said) new Text(all, {...ABOUT, textColor:this._good ? colorSuccess : colorError, text:this._said});
            if (q) {
                const who = game.forHireOf(q);
                if (who) this._person(q, who.n); else this._row(q.name, q, [], []);
            } else {
                heading(i18n('hire-here'));
                for (const n of game.folkAt(f)) this._listed(n);
                heading(i18n('hire-away'));
                new Text(all, {...ABOUT, text:game.folkAway(f).map(n => n.name).join(', ') || i18n('hire-away-none')});
                const mine = game.followers();
                if (mine.length) {
                    heading(i18n('hire-followers'));
                    for (const c of mine) this._follower(c);
                }
            }
            this.setContentHeightToFit(all.height);
        },
        
        /** @private One of the board's who's here, n: what they are, and what they think of
            you. */
        _listed: function(n) {
            const {_game:game, _p:p} = this;
            new Text(this._container, {...ABOUT, text:i18n('hire-listed', n.name,
                whoText({...n, backgrounds:n.backgrounds.map(id => ({id, picked:true}))}), pkg.hireText.moodText(game.attitudeOf(p, n).attitude))});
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
        
        /** @private Person q, for hire, whose record's n. */
        _person: function(q, n) {
            const {_game:game, _p:p} = this,
                {attitude, why} = game.attitudeOf(p, n), price = game.hirePrice(p, n),
                noHire = game.hireProblem(p, q), noTalk = game.persuadeProblem(p, q),
                mood = pkg.hireText.moodText(attitude),
                done = (said, good) => {
                    Object.assign(this, {_said:said, _good:good});
                    this.onDone?.();
                    this._build();
                };
            this._row(n.name, q, [
                why.length ? i18n('hire-attitude-why', mood, why.map(([k, v]) => i18n('hire-why-' + k, signed(v))).join('; ')) :
                    i18n('hire-attitude', mood)
            ], [{
                text:price ? i18n('btn-hire', price) : i18n('btn-hire-free'),
                tip:this._whyNot(noHire, n) + i18n('tip-hire', n.name, price), can:!noHire,
                run:() => {if (game.playerHire(p, q)) done(i18n('hire-hired', n.name), true);}
            }, {
                text:i18n('btn-persuade', game.persuadeChance(p, n)), tip:this._whyNot(noTalk, n) + i18n('tip-persuade', n.name), can:!noTalk,
                run:() => {
                    const r = game.playerPersuade(p, q);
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
