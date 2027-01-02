(pkg => {
    'use strict';
    
    const M = myt,
        {I18N:{get:i18n}, View, SpacedLayout} = M,
        
        {
            Btn, WideView,
            theme:{padding, spacing, colorPanelFooter, colorText, colorTextMuted, colorAccent, colorAccentMuted, fontSizeMedium, fontSizeSmall, fontFamily}
        } = pkg,
        
        {HEADER_HEIGHT} = pkg.cfg,
        
        MOST_CHOICES = 0.6, // the share of the dialog what you can say takes, at most, before it scrolls
        WIDTH = pkg.TalkDialog.WIDTH,
        MOST_KEYS = 9, // what you can say that has a key: its number
        
        /*  Whether the last n of lines ([{line}]) are the n before them over again: the same
            things said, by and to the same, and none of them a note (something came of it each
            time). Each n are of one turn, as talking takes no time: else they'd be the end of
            one conversation and the start of the next. */
        isRepeat = (lines, n) => {
            const at = lines.at(-1).line.at, was = lines.at(-1 - n).line.at;
            for (let i = 1; i <= n; i++) {
                const a = lines.at(-i).line, b = lines.at(-i - n).line;
                if (a.by === 'note' || a.by !== b.by || a.pc !== b.pc || a.text !== b.text || a.at !== at || b.at !== was) return false;
            }
            return true;
        },
        
        /*  Lines ([{line}]) without what was said over again straight after, a line or a whole
            back and forth: only the last time it was is kept (Maynard, 12-30: "There's no
            benefit to seeing the same back and forth more than once"). */
        withoutRepeats = lines => {
            const out = [];
            for (const line of lines) {
                out.push(line);
                for (let n = 1; 2*n <= out.length; n++) {
                    if (isRepeat(out, n)) {
                        out.splice(-2*n, n);
                        break;
                    }
                }
            }
            return out;
        };
    
    /*  What's been said (lines: a transcript's, see Talks.js), in order, for whatever shows it:
        calls add(text, attrs, line) for each, each turn's after its day (which has no line, and
        for its class DAY_CLASS, a rule from it to the right edge: Maynard, 12-31),
        your own in the accent color; muted, what came of it (the notes), and the first from,
        those of conversations before, theirs and your own (Maynard, 12-30). Who's speaking is
        said only the first time, "to establish who is saying what" (Maynard), and when it's
        another of yours than it was. What was said over again is there once (see
        withoutRepeats). */
    pkg.talkLines = (lines, add, from = 0) => {
        const small = pkg.talkLines.DAY_LOOK,
            spoke = {}; // by ('npc' or 'pc') -> whose the last line was
        let day = null;
        for (const {line, old} of withoutRepeats(lines.map((line, i) => ({line, old:i < from})))) {
            const when = pkg.dayText(line.at);
            if (when !== day) {
                day = when;
                add(i18n('talk-day', when), small, null);
            }
            if (line.by === 'note') {
                add(line.text, small, line);
            } else {
                const {by, name, text} = line,
                    [now, before] = by === 'pc' ? [colorAccent, colorAccentMuted] : [colorText, colorTextMuted];
                add(spoke[by] === name ? text : i18n('talk-line', name || i18n('talk-you'), text), {
                    fontSize:fontSizeMedium, textColor:old ? before : now
                }, line);
                spoke[by] = name;
            }
        }
    };
    
    // How a day's line looks: its class (see index.html), and its attributes (the Quests page's
    // too: see SheetPages.js)
    pkg.talkLines.DAY_CLASS = 'hc-talk-day';
    pkg.talkLines.DAY_LOOK = {fontFamily, fontSize:fontSizeSmall, textColor:colorTextMuted};
    
    /*  A conversation with somebody who has something to say (Maynard, 12-29: see
        js/hc/model/Talks.js): everything that's been said between them and yours, whoever
        was talking, the lines of conversations before this one muted, each turn's under its
        day; then what the piece talking can say now, a button each (and its number's key),
        a skill check's with how likely it is; what can't be said, off, with why.
        It's made again after each thing said, and scrolled to its end. What the piece can say
        stays put under what's been said, which scrolls by itself (Maynard, 12-31: so you can
        look back without losing it). onOpen(what, p, q) is
        called when what's said opens something (see Talks.playerSay: 'shop'). onEnded() is
        called as it closes, however it does, if anything was said to them: it takes the
        turn (Maynard, 12-31). */
    pkg.ConverseDialog = new JS.Class('ConverseDialog', pkg.TalkDialog, {
        /*  Piece p of game's starts a conversation with person q, and it shows. Returns
            whether there was one to have (see Talks.playerTalk). */
        initNode: function(parent, attrs) {
            this.onOpen = attrs.onOpen;
            this.onEnded = attrs.onEnded;
            delete attrs.onOpen;
            delete attrs.onEnded;
            this.callSuper(parent, attrs);
            // (What can be said: over the footer, on the panel, not in what scrolls)
            this._offset = this.getContentView().percentOfParentHeightOffset;
            this._choices = new WideView(this.getPanelView(), {ignorePlacement:true, overflow:'autoy', visible:false});
            this._choices.sendBehind(this.getFooterView()); // (Tab gets to them before Close)
            this._choices.getIDE().style.borderTop = '1px solid ' + colorPanelFooter;
            this._choiceRows = new WideView(this._choices);
            new SpacedLayout(this._choiceRows, {axis:'y', inset:padding, spacing:padding, outset:padding, collapseParent:true});
        },
        
        /** @private Takes everything out of it, what can be said too (see TalkDialog). */
        _clear: function() {
            if (this._choices.getIDE().contains(document.activeElement)) this.getIDE().focus({preventScroll:true});
            for (const view of [...this._choiceRows.getSubviews()]) view.destroy();
            this.callSuper();
        },
        
        /** @private As tall as what's been said and what can be, but no taller than the window
            allows: then what's been said has what's left, and scrolls. */
        _updateFitHeight: function(_event) {
            const said = this._contentHeightToFit, rows = this._choiceRows;
            if (said == null || !rows) return;
            const content = this.getContentView(), panel = this.getPanelView(),
                around = content.y + this.getFooterView().height,
                most = this.height - 2*(HEADER_HEIGHT + spacing) - around,
                // (And the line over it)
                choices = this._options.length ? Math.min(rows.height + 1, Math.floor(most * MOST_CHOICES)) : 0;
            panel.setHeight(around + Math.min(said + choices, most));
            content.setPercentOfParentHeightOffset(this._offset - choices);
            this._choices.setVisible(choices > 0);
            this._choices.setHeight(choices);
            this._choices.setY(panel.height - this.getFooterView().height - choices);
        },
        
        showTalk: function(game, p, q) {
            const talk = game.playerTalk(p, q);
            if (!talk) return false;
            Object.assign(this, {_game:game, _p:p, _q:q, _from:talk.from, _spoke:false});
            this.show();
            this.setTitle(talk.name);
            this._build(talk);
            return true;
        },
        
        hide: function(ignoreRestoreFocus) {
            this.callSuper(ignoreRestoreFocus);
            if (this._spoke) {
                this._spoke = false;
                this.onEnded?.();
            }
        },
        
        /*  Enter closes it only once there's nothing more to say (pressed twice at a message
            that a conversation follows, it closed that too). */
        getDefaultBtn: function() {return this._options?.length ? null : this.callSuper();},
        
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
            pkg.talkLines(talk.lines, (text, attrs, line) => {
                const view = self._line(text, attrs);
                if (!line) view.getIDE().classList.add(pkg.talkLines.DAY_CLASS);
            }, talk.from);
            talk.options.forEach(({index, say, check, why}, n) => {
                const text = why ? i18n('talk-option-off', say, why) :
                        check ? i18n('talk-option-check', say, check.skill, check.chance) : say,
                    // (As many lines as it takes, its height its words')
                    btn = new Btn(self._choiceRows, {
                        x:padding, text:n < MOST_KEYS ? i18n('talk-option', n + 1, text) : text, buttonType:'underline',
                        fontSize:fontSizeMedium, fontWeight:'normal', whiteSpace:'normal', textAlign:'left', disabled:why !== null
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
            conversation's made again, or closed, if that ends it; or if it's over once they've
            answered, made again with nothing more to say. */
        _say: function(index) {
            const {_game:game, _p:p, _q:q} = this,
                said = game.playerSay(p, q, index);
            if (!said) return;
            this._spoke = true;
            if (said.close) {
                this.hide();
            } else {
                const talk = game.talkView(p, q, this._from);
                this._build(said.over ? {...talk, options:[]} : talk);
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
