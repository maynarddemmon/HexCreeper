(pkg => {
    'use strict';
    
    const M = myt,
        {I18N:{get:i18n}} = M,
        {ICON_SEPARATOR:SEP} = pkg,
        {SAY_LINE, SAY_LINES, SAY_GAP, SLIDE, esc, cap, MENU_GROUPS} = pkg.ragdollKit;
    
    /*  The Inventory's sentence (Maynard, 12-20: split out of Ragdoll.js, which includes
        it): what's being done, over the areas, its ends chosen with their menus, how many,
        typed, and doing it (see RagdollControl's verbs). */
    pkg.RagdollSay = new JS.Module('RagdollSay', {
        /** @private What's being done, as a sentence, over it all (Maynard, 12-19: begun
            from either end, "Pour 0.9 L of water from the canteen in your backpack into or
            onto [somewhere]." or "Fill the canteen on your belt with [something]."; see
            RagdollControl's verbs, say), in the Inventory's own type and buttons: each end
            chosen an underlined button, as the card's are, clicked to choose another; the one
            to choose next, and a button of the Action column's pointed at, as it would be, in
            green. How much, if it can be changed, a field in the words, always there
            (Maynard, 12-20: was a slider, shown when the amount was clicked), to type in or
            change with the arrow keys (see _numKey). Then what it costs, or why it can't be
            done; then, in the same flow, which (Treat's wound, if there's more than one: its
            buttons), Do it (with At once off, a preference: see hc.cfg.ACT_AT_ONCE and
            _settle) and Cancel. No help in words (Maynard, 12-19: it clutters). Nothing
            being done, it's hidden, closing over SLIDE ms, what it said left in it till it's
            gone, the areas under it growing back into its room. With words, only its words
            round the field again (how much, typed: the field stays as it is, so what's being
            typed isn't lost), if it's there. */
        _renderSay: function(words = false) {
            const self = this, el = self._els.say, d = self._opts.viewOnly ? null : self._doing,
                s = d ? self._opts.verbs.say(d, self._sayPre) : null, pre = !!self._sayPre;
            if (!s) {
                self._showSay(false);
                return;
            }
            const done = s.complete && !pre,
                // (How much: the part that says it, with its field, if it can be changed)
                field = done && s.canAmount && !s.choices ? s.parts.find(part => part.field) : null;
            // (The end to choose next, if anything could be it: a button, what could listed
            // under it, Maynard, 12-19, see _openMenu)
            const menu = part => part.ask && [...self._ends?.map.values() ?? []].some(end => end.ok),
                slot = part => !part.filled ? (menu(part) ?
                    `<button type="button" class="hc-Btn underline hc-rag-ubtn hc-rag-hole ask" data-say="menu" data-role="${part.slot}"` +
                    ` aria-haspopup="menu" title="${esc(i18n('tip-say-menu'))}">[${esc(part.text)}]</button>` :
                    `<span class="hc-rag-hole${part.ask ? ' ask' : ''}">[${esc(part.text)}]</span>`) :
                    part.pre ? `<span class="hc-rag-pre">${esc(part.text)}</span>` :
                    part.slot === 'amt' ? esc(part.text) :
                    `<button type="button" class="hc-Btn underline hc-rag-ubtn" data-say="clear"` +
                    ` data-role="${part.slot}" title="${esc(i18n('tip-say-clear'))}">${esc(part.text)}</button>`,
                // (After it: why it can't be, or, pointed at, what it costs; else what it says
                // of how it may go, Treat's odds: Maynard, 12-19)
                after = s.problem ? `<span class="bad">${esc(s.problem)}</span>` :
                    s.complete && pre ? esc(i18n('say-cost', s.cost)) : esc(s.note ?? ''),
                html = part => part.slot ? slot(part) : esc(part.text),
                // (The words before the field, and after it, what it costs or why not too)
                at = field ? s.parts.indexOf(field) : s.parts.length,
                before = s.parts.slice(0, at).map(html).join('') + (field ? esc(field.field.before) : ''),
                rest = (field ? esc(field.field.after) + s.parts.slice(at + 1).map(html).join('') : '') +
                    (after ? ` <span class="hc-rag-note">${after}</span>` : ''),
                input = el.querySelector('[data-say="ml"]');
            if (words && el.querySelector('.hc-rag-w0') && !field === !input) {
                el.querySelector('.hc-rag-w0').innerHTML = before;
                el.querySelector('.hc-rag-w1').innerHTML = rest;
                // (Higher, if it now takes more lines)
                self._showSay(true);
                // (Do it off, saying why, if that many can't be: Maynard, 12-19, too few to
                // sell for a coin; or with nothing typed)
                const doIt = el.querySelector('[data-say="do"]'), off = !!s.problem || self._numBad;
                if (doIt) {
                    doIt.classList.toggle('disabled', off);
                    doIt.title = s.problem || (off ? '' : i18n('tip-say-do'));
                    doIt.toggleAttribute('aria-disabled', off);
                }
                return;
            }
            self._numBad = false;
            const buttons = [
                    ...done ? [this._btn('do', null, i18n('tip-say-do'), s.problem, {say:'do'}, i18n('btn-say-do', s.cost))] : [],
                    this._btn('cancel', null, '', '', {say:'cancel'}, i18n('btn-cancel'))
                ];
            // (Which, Treat's wound: Maynard, 12-19, each its button)
            const which = !(done && s.canAmount && s.choices) ? '' :
                    ` <span class="hc-rag-ml"><span class="hc-rag-label">${esc(i18n('say-which'))}</span>` + s.choices.map(c =>
                        this._btn('choose', null, i18n('tip-say-choose'), '', {say:'choose', value:c.value}, c.text, c.on))
                        .join(`<span class="sep">${SEP}</span>`) + '</span>',
                // (How much, a field as wide as the most it could be, three figures at least:
                // Maynard, 12-20; in the field's units, see RagdollControl's say)
                num = field ? (() => {
                    const f = field.field, most = Math.max(1, Math.round(s.most / f.per)), wide = Math.max(3, String(most).length);
                    return `<input type="text" class="hc-rag-num" data-say="ml" inputmode="numeric" autocomplete="off" spellcheck="false"` +
                        ` maxlength="${String(most).length}" style="width:${wide}ch" data-most="${most}"` +
                        ` value="${Math.min(most, Math.max(1, Math.round(s.ml / f.per)))}"` +
                        ` aria-label="${esc(i18n(s.count ? 'say-how-many' : 'say-how-much'))}" title="${esc(i18n('tip-say-num'))}">`;
                })() : '';
            // (Focus on one of its buttons kept on it, drawn again: Maynard, 12-19, else it
            // fell to the page, its menu pointed at, and the sheet's keys, Esc, with it)
            const had = el.contains(document.activeElement) ? document.activeElement.dataset : null;
            el.innerHTML = `<div class="hc-rag-sent" title="${esc(s.text)}"><span class="hc-rag-words">` +
                `<span class="hc-rag-w0">${before}</span>${num}<span class="hc-rag-w1">${rest}</span></span>` + which +
                ` <span class="hc-rag-sayacts">${buttons.join(`<span class="sep">${SEP}</span>`)}</span></div>`;
            // (Shown first: hidden, it's inert, and can't take the focus)
            self._showSay(true);
            // (How many asked, Maynard, 12-20: the field focused, for the arrow keys, Enter,
            // Do it; what's in it not chosen, Maynard, 12-20, it distracted)
            const typeIn = self._focusNum ? el.querySelector('[data-say="ml"]') : null;
            self._focusNum = false;
            if (typeIn) {
                typeIn.focus({preventScroll:true});
                typeIn.setSelectionRange(typeIn.value.length, typeIn.value.length);
            } else if (had?.say) {
                el.querySelector(`[data-say="${had.say}"]${had.role ? `[data-role="${had.role}"]` : ''}`)?.focus({preventScroll:true}) ??
                    self._root.focus({preventScroll:true});
            }
        },
        
        /** @private Shows the sentence over the areas, or hides it (see _renderSay): it opens
            or closes over SLIDE ms, the areas under it, sharing the column with it, shrinking
            or growing as it does (Maynard, 12-19: index.html's .hc-rag-right; nothing to fit
            again, the doll beside it all still). While it does, the root is .sliding, so
            what's under it can be known to be moving (the tests' drags wait). Hidden, nothing
            in it can be clicked or focused. It's as high as what it says (Maynard, 12-19: as
            wide as the areas, it may take a few lines), at least SAY_LINES, and SAY_GAP; and
            open, it only grows, so what's under it doesn't move back and forth as it changes
            (an end pointed at, said, and not; how much typed). */
        _showSay: function(on) {
            const self = this, el = self._els.say;
            // (Focus in it, how much typed, back to the page as it goes: else it fell to the
            // document's body, and the sheet's keys with it)
            if (!on && el.contains(document.activeElement)) self._root.focus({preventScroll:true});
            el.inert = !on;
            el.classList.toggle('on', on);
            const sent = on ? el.querySelector('.hc-rag-sent') : null,
                was = parseFloat(el.style.height) || 0,
                high = sent ? Math.max(was, Math.max(SAY_LINES * SAY_LINE, sent.offsetHeight) + SAY_GAP) : 0;
            if (high === was) return;
            el.style.height = high + 'px';
            self._root.classList.add('sliding');
            clearTimeout(self._slideEnd);
            self._slideEnd = setTimeout(() => self._root.classList.remove('sliding'), SLIDE + 50);
        },
        
        /** @private The Action column's button for the thing key names (Maynard, 12-19):
            what's being done lacking an end it could be (see RagdollControl's verbs, ends),
            a button to choose it, saying what it would be ("Pour into", "Fill from"); off,
            saying why, if it can't be just now; else nothing. */
        _endBtn: function(key) {
            const end = this._ends?.map.get(key), d = this._doing;
            // (As the card's buttons are: Maynard, 12-19)
            return !end || key === d.src || key === d.tgt ? '' :
                `<button type="button" class="hc-Btn underline hc-rag-ubtn hc-rag-abtn${end.ok ? '' : ' disabled'}" data-end="${esc(key)}"` +
                `${end.ok ? '' : ` title="${esc(end.text)}" aria-disabled="true"`}>${esc(end.label)}</button>`;
        },
        
        /** @private Begins doing verb with the thing key names as its role end ('src' or
            'tgt': a card's button, see _actionsOf); again, stops. */
        _startVerb: function(verb, role, key) {
            const d = this._doing, {verbs} = this._opts,
                act = d && d.verb === verb && d[role] === key ? null : {verb, src:null, tgt:null, ml:null, [role]:key},
                // (Nothing to choose, Maynard, 12-19, as Drop's on the ground under it: Eat and
                // Drink, done to the piece itself, or only one thing that could be its other
                // end, Fill… with one source in reach. Done at once, whatever At once is)
                whole = act ? verbs.implied(act) : null;
            const s = whole ? verbs.say(whole) : null;
            if (s && !s.problem && !s.asks) {
                this._doing = whole;
                this._do();
            } else {
                this._doing = s && !s.problem ? whole : act;
                this._settle();
            }
        },
        
        /** @private The end what's being done lacks, chosen (Maynard, 12-19: the Action
            column's button, or the sentence's menu, see _openMenu): the thing or place key
            names; putting, with all (Shift), at once (see _putTo). */
        _chooseEnd: function(key, all = false) {
            if (this._moving != null) {
                this._putTo(key, all);
                return;
            }
            this._doing[this._ends.role] = key;
            this._doing.ml = null;
            this._settle();
        },
        
        /** @private What would be the end what's being done lacks, the box or hex d (a hit
            button's dataset: see _renderHits) clicked, lit up (Maynard, 12-22: a hex with a
            green outline did nothing), its key: a hex's fixture, if it could be (Maynard,
            12-22: a font, an altar), or its own cell, or what's in the box;
            else the only thing there that could be. With several (flasks in a pack), null:
            the click shows them, to choose from. Putting, null: see _putTo. */
        _endAt: function(d) {
            const keys = d.hex != null ? this._endKeys.get('hex:' + d.hex) : d.box ? this._endKeys.get('slot:' + d.box) : null;
            if (!keys) return null;
            const {uses, cells, doll} = this._snap,
                own = (d.hex != null ? [uses.get(+d.hex)?.key, cells.get(+d.hex)?.key] : ['item:' + doll.use.get(d.box)])
                    .find(key => keys.includes(key));
            return own ?? (keys.length === 1 ? keys[0] : null);
        },
        
        /** @private Opens the menu under the sentence's [something] or [somewhere] (btn;
            Maynard, 12-19): everything that could be the end it lacks, and only what could
            (see RagdollControl's verbs, ends), each said as the sentence would say it,
            grouped (MENU_GROUPS: you, worn and held, things, chests and shops and pieces,
            the ground, gods), each once (a box's pack is the pack), wherever it is, shown in the
            lists or not. Pointed at, the sentence is
            as it would be; clicked, chosen. Esc, or a click anywhere else, closes it. With
            focus, its first item is focused (the arrows move through them). */
        _openMenu: function(btn, focus = false) {
            const self = this, d = self._doing, ends = self._ends, menu = self._menu;
            if (!d || !ends) return;
            const ok = [...ends.map].filter(([, end]) => end.ok).map(([key, end]) => {
                    const part = self._opts.verbs.say(d, key)?.parts.find(p => p.slot === ends.role);
                    return {key, text:part?.text || end.label, tip:end.tip};
                });
            let html = '';
            const said = new Set();
            for (const [group, starts] of MENU_GROUPS) {
                const items = ok.filter(x => starts.some(s => x.key.startsWith(s)) && !said.has(x.key) && !said.has(x.text));
                for (const x of items) said.add(x.key).add(x.text);
                if (!items.length) continue;
                html += `<div class="hc-rag-mgroup" role="presentation">${esc(i18n('rag-menu-' + group))}</div>` +
                    items.map(x => `<button type="button" class="hc-rag-mitem" role="menuitem" data-key="${esc(x.key)}"${x.tip ? ` title="${esc(x.tip)}"` : ''}>` +
                        `${esc(cap(x.text))}</button>`).join('');
            }
            menu.innerHTML = html;
            menu.style.display = 'block';
            // (Under it, or over it if there isn't room under it; never off the window)
            const r = btn.getBoundingClientRect(), h = menu.offsetHeight, room = globalThis.innerHeight - r.bottom - 8,
                over = room < Math.min(h, 160) && r.top > room;
            menu.style.maxHeight = Math.max(120, over ? r.top - 12 : room) + 'px';
            menu.style.left = Math.max(4, Math.min(r.left, globalThis.innerWidth - menu.offsetWidth - 4)) + 'px';
            menu.style.top = (over ? Math.max(4, r.top - 4 - menu.offsetHeight) : r.bottom + 4) + 'px';
            self._menuOpen = true;
            btn.setAttribute('aria-expanded', 'true');
            if (focus) menu.querySelector('.hc-rag-mitem')?.focus({preventScroll:true});
        },
        
        /** @private Closes the sentence's menu (see _openMenu), if it's open. */
        _closeMenu: function() {
            if (!this._menuOpen) return;
            this._menuOpen = false;
            this._menu.style.display = 'none';
            this._menu.innerHTML = '';
            if (this._sayPre) {
                this._sayPre = null;
                this._renderSay();
            }
        },
        
        /** @private Puts the thing being put (see _moving) where the target key names
            is (Put…'s other end: a box, a hex, a container clicked, as Move… did), if it
            can go there; with all (Shift), at once, all of a stack, one thing on a box in
            place of what's there (see _moveTo). */
        _putTo: function(key, all) {
            const d = this._doing, id = this._moving;
            if (!this._fb?.get(key)?.ok && !(all && key.startsWith('slot:'))) return;
            if (all) {
                this._doing = null;
                this._moveTo(id, key, true);
            } else {
                d.tgt = key;
                d.ml = null;
                this._settle();
            }
        },
        
        /** @private What's being done, changed: done at once, if it's whole, it can be, and
            At once is on (see hc.cfg.ACT_AT_ONCE); else shown, to go on with. Of a stack
            put somewhere, or a liquid poured (Maynard, 12-30), how many, or how much, to be chosen (Maynard, 12-19: in the sentence, not a
            dialog), shown, its field focused (Maynard, 12-20, its caret at the end), for Do
            it, At once or not. */
        _settle: function() {
            const d = this._doing, s = d ? this._opts.verbs.say(d) : null;
            if (s?.asks) {
                this._focusNum = true;
                this.refresh();
            } else if (s?.complete && !s.problem && pkg.cfg.ACT_AT_ONCE) {
                this._do();
            } else {
                this.refresh();
            }
        },
        
        /** @private How much, typed in the sentence's field (input: Maynard, 12-20, see
            _renderSay): only figures kept, no more than the most it could be; nothing, or
            0, can't be (Do it off till it's typed, see _numBad), and with back, the field
            left that way, it's put back to what it was. All it could be, all of it (not a
            milliliter short); else that much, in the field's units (see RagdollControl's
            say: per). */
        _typed: function(input, back = false) {
            const d = this._doing, s = d ? this._opts.verbs.say(d) : null, f = s?.parts.find(part => part.field)?.field;
            if (!f) return;
            const most = +input.dataset.most;
            let digits = input.value.replace(/\D/g, '').replace(/^0+(?=\d)/, '');
            if (+digits > most) digits = String(most);
            if (back && (!digits || +digits < 1)) digits = String(Math.min(most, Math.max(1, Math.round(s.ml / f.per))));
            if (digits !== input.value) input.value = digits;
            this._numBad = !digits || +digits < 1;
            if (!this._numBad) d.ml = +digits >= most ? null : Math.max(1, Math.round(+digits * f.per));
            this._renderSay(true);
        },
        
        /** @private A key in the sentence's field (see _typed; Maynard, 12-20): ↑ and ↓
            change how much by its step (RagdollControl's say: one, of a stack; ten mL),
            Shift by ten of them, to the next of them along, from 1 to the most it could
            be; Enter, Do it. */
        _numKey: function(e) {
            const input = e.target, d = this._doing, s = d ? this._opts.verbs.say(d) : null,
                f = s?.parts.find(part => part.field)?.field, dir = {ArrowUp:1, ArrowDown:-1}[e.key];
            if (!f) return;
            if (dir && !e.altKey && !e.ctrlKey && !e.metaKey) {
                e.preventDefault();
                const most = +input.dataset.most, step = f.step * (e.shiftKey ? 10 : 1),
                    now = +input.value || 0,
                    next = dir > 0 ? Math.floor(now / step) * step + step : Math.ceil(now / step) * step - step;
                input.value = String(Math.max(1, Math.min(most, next)));
                this._typed(input);
            } else if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                if (!this._numBad && s.complete && !s.problem) this._do();
            }
        },
        
        /** @private Does what's being done (see RagdollControl's verbs, run), which shows
            it all again. */
        _do: function() {
            const d = this._doing;
            this._doing = null;
            this._opts.verbs.run(d);
        }
    });
})(hc);
