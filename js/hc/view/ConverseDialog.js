(pkg => {
    'use strict';
    
    const M = myt,
        {I18N:{get:i18n}, View} = M,
        
        {
            Btn,
            theme:{padding, colorText, colorTextMuted, colorAccent, fontSizeMedium, fontSizeSmall, fontFamily}
        } = pkg,
        
        WIDTH = pkg.TalkDialog.WIDTH,
        MOST_KEYS = 9; // what you can say that has a key: its number
    
    /*  A conversation with somebody who has something to say (Maynard, 12-29: see
        js/hc/model/Talks.js): everything that's been said between them and yours, whoever
        was talking, the lines of conversations before this one muted, each turn's under its
        day; then what the piece talking can say now, a button each (and its number's key).
        It's made again after each thing said, and scrolled to its end. onOpen(what, p, q) is
        called when what's said opens something (see Talks.playerSay: 'shop'). */
    pkg.ConverseDialog = new JS.Class('ConverseDialog', pkg.TalkDialog, {
        /*  Piece p of game's starts a conversation with person q, and it shows. Returns
            whether there was one to have (see Talks.playerTalk). */
        initNode: function(parent, attrs) {
            this.onOpen = attrs.onOpen;
            delete attrs.onOpen;
            this.callSuper(parent, attrs);
        },
        
        showTalk: function(game, p, q) {
            const talk = game.playerTalk(p, q);
            if (!talk) return false;
            Object.assign(this, {_game:game, _p:p, _q:q, _from:talk.from});
            this.show();
            this.setTitle(talk.name);
            this._build(talk);
            return true;
        },
        
        /** @private Everything in it, made again: talk is the conversation as it stands (see
            Talks.talkView). */
        _build: function(talk) {
            const self = this, all = self._container,
                width = WIDTH - 2*padding;
            self._clear();
            self._options = [];
            // (One for hire: what they are, and what they think of the piece talking, as the
            // board has it: see HireDialog.js)
            const {_game:game, _p:p, _q:q} = self, hire = game.forHireOf(q);
            if (hire) {
                const {whoText, linesOf, moodText} = pkg.hireText;
                const mood = i18n('hire-attitude', moodText(game.attitudeOf(p, hire.n).attitude));
                for (const text of [whoText(q), ...linesOf(game, q), mood]) {
                    self._line(text, {fontFamily, fontSize:fontSizeSmall});
                }
                new View(all, {height:padding/2});
            }
            let day = null;
            talk.lines.forEach((line, i) => {
                const old = i < talk.from, when = pkg.dayText(line.at);
                if (when !== day) {
                    day = when;
                    self._line(i18n('talk-day', when), {fontFamily, fontSize:fontSizeSmall});
                }
                self._line(i18n('talk-line', line.name || i18n('talk-you'), line.text), {
                    fontSize:fontSizeMedium, textColor:old ? colorTextMuted : line.by === 'pc' ? colorAccent : colorText
                });
            });
            if (talk.options.length) new View(all, {height:padding/2});
            talk.options.forEach(({index, say}, n) => {
                // (As many lines as it takes, its height its words')
                const btn = new Btn(all, {
                    x:padding, text:n < MOST_KEYS ? i18n('talk-option', n + 1, say) : say, buttonType:'underline',
                    fontSize:fontSizeMedium, fontWeight:'normal', whiteSpace:'normal', textAlign:'left'
                }, [{doActivated:() => self._say(index)}]);
                if (btn.width > width) {
                    btn.setWidth(width);
                    btn.getIDS().height = 'auto';
                    btn.setHeight(Math.ceil(btn.getIDE().getBoundingClientRect().height));
                }
                btn.getIDE().dataset.say = String(index);
                self._options.push(index);
            });
            self.setContentHeightToFit(all.height);
            const content = self.getContentView().getIDE();
            content.scrollTop = content.scrollHeight;
        },
        
        /** @private The piece talking says what's at index (see Talks.playerSay): the
            conversation's made again, or over, if that ends it. */
        _say: function(index) {
            const {_game:game, _p:p, _q:q} = this,
                said = game.playerSay(p, q, index);
            if (!said) return;
            if (said.close) {
                this.hide();
            } else {
                this._build(game.talkView(p, q, this._from));
            }
            this.onDone?.();
            // (What it opens: their shop, see Talks.playerSay)
            if (said.open) this.onOpen?.(said.open, p, q);
        },
        
        /** @private A number's key says what has it (see _build). */
        _keyDownCapture: function(event) {
            const e = event.value,
                n = /^(?:Digit|Numpad)([1-9])$/.exec(M.KeyObservable.getCodeFromEvent(event))?.[1];
            if (n && !e.ctrlKey && !e.metaKey && !e.altKey && this._options?.[n - 1] !== undefined) {
                e.preventDefault();
                this._say(this._options[n - 1]);
                return false;
            }
            return this.callSuper(event);
        }
    });
})(hc);
