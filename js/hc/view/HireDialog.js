(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        
        M = myt,
        {I18N:{get:i18n}, PlainText} = M,
        
        {
            WideView, STATS, ITEM_GOLD, signed,
            theme:{
                spacing, padding, rowHeight,
                colorText, colorSuccess, colorError,
                fontSizeMedium, fontSizeLarge
            }
        } = pkg,
        
        // Where what somebody is goes, across their row (further, past a longer name), and the
        // most of it their name takes
        WHO_X = padding + 90,
        NAME_MOST = 220,
        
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
          each with Part ways (pressed twice). */
    pkg.HireDialog = new JSClass('HireDialog', pkg.TalkDialog, {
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
                heading = text => this._line(text, {textColor:colorText, fontSize:fontSizeLarge});
            this._clear();
            // (The first level at which there can be one)
            let from = core?.level ?? 1;
            while (most < 1 && from < 100 && !(game.rule('followersMost', {...game.statVars(core), level:from}) >= 1)) from++;
            this._line(i18n(most < 1 ? 'hire-count-none' : most === 1 ? 'hire-count-one' : 'hire-count',
                game.followers().length, most, core?.level ?? 1, gold, from), {textColor:colorText});
            if (this._said) this._line(this._said, {textColor:this._good ? colorSuccess : colorError});
            if (q) {
                const who = game.forHireOf(q);
                if (who) this._person(q, who.n); else this._row(q.name, q, [], []);
            } else {
                heading(i18n('hire-here'));
                for (const n of game.folkAt(f)) this._listed(n);
                heading(i18n('hire-away'));
                this._line(game.folkAway(f).map(n => n.name).join(', ') || i18n('hire-away-none'));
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
            this._line(i18n('hire-listed', n.name, whoText({...n, backgrounds:n.backgrounds.map(id => ({id, picked:true}))}),
                pkg.hireText.moodText(game.attitudeOf(p, n).attitude)));
        },
        
        /** @private A person: name, what they are (q), more lines, and buttons (see
            TalkDialog._buttons). */
        _row: function(name, q, lines, buttons) {
            const row = new WideView(this._container), top = new WideView(row, {height:rowHeight});
            const title = new PlainText(top, {x:padding, valign:'middle', text:name, fontSize:fontSizeLarge, fontWeight:'bold', textColor:colorText});
            // (A follower's can be anything you like)
            if (title.width > NAME_MOST) {
                title.setWidth(NAME_MOST);
                title.enableEllipsis();
                title.setTooltip(name);
            }
            new PlainText(top, {
                x:Math.max(WHO_X, title.x + title.width + padding), valign:'middle', text:whoText(q), fontSize:fontSizeMedium, textColor:colorText
            });
            this._buttons(top, name, buttons);
            for (const text of [...lines, ...linesOf(this._game, q)]) this._line(text, {}, row);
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
