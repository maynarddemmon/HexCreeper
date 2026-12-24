(pkg => {
    'use strict';
    
    const M = myt,
        {I18N:{get:i18n}} = M,
        {SPRING, GLYPH_IN, B, DRAG_START, cap, rowSelector, glyphHtml} = pkg.ragdollKit;
    
    /*  The Inventory's pointer (Maynard, 12-20: split out of Ragdoll.js, which includes
        it): what's under it as a target, things dragged and dropped (see RagdollControl's
        planFor), the tooltips saying what they'd do, and clicks. */
    pkg.RagdollPointer = new JS.Module('RagdollPointer', {
        /** @private The target at the page point (x, y), its key (see RagdollControl's
            planFor), or null: what's there, or, if that's no target for what's moving,
            what it's in (Maynard, 12-16: a container's row that can't take it, Carrying
            round it, where a shop's things are bought). */
        _targetAt: function(x, y) {
            return this._dropAt(document.elementFromPoint(x, y));
        },
        
        /** @private The target element el is, or is in (see _targetAt), its key, or null:
            its own (data-drop), or the list's it's in (data-in: Maynard, 12-20, its rows
            aren't in it, but beside each other, in a grid; see _list). */
        _dropAt: function(el) {
            const fb = this._fb;
            for (let at = el && this._root.contains(el) ? el.closest('[data-drop], [data-in]') : null; at;
                at = at.parentElement?.closest('[data-drop], [data-in]')) {
                for (const key of [at.dataset.drop, at.dataset.in]) {
                    if (key && (!fb || fb.has(key))) return key;
                }
            }
            return null;
        },
        
        // ---- Moving things ----
        
        /** @private Moves the thing id to the target key names (dragged there): of a stack,
            how many said as Put (Maynard, 12-19: in the sentence, see _settle, not a
            dialog); or with all (Shift), all that fit at once. */
        _moveTo: function(id, key, all) {
            // (Shift: all of a stack; one thing, on a box, in place of what's there, Maynard,
            // 12-16, not into it)
            const self = this, {drop, verbs} = self._opts,
                replace = all && !self._snap.items.get(id)?.stack,
                act = {verb:'put', src:'item:' + id, tgt:key, ml:null},
                s = all ? null : verbs.say(act);
            self._fb = null;
            self._hover = null;
            self._hideTip();
            if (s?.asks) {
                self._doing = act;
                self._settle();
            } else if (!drop(id, key, undefined, replace).done && self._isOpen) {
                self.refresh();
            }
        },
        
        /** @private Stops dragging (or moving). */
        _endDrag: function() {
            this._press = null;
            this._autoScroll(false);
            clearTimeout(this._spring?.timer);
            this._spring = null;
            if (this._drag) {
                this._drag = null;
                this._ghost.style.display = 'none';
            }
            this._hideTip();
        },
        
        /** @private Dragging, a shut container's row held over for SPRING ms is opened
            (Maynard, 12-19: so what's in it can be got at, mid-drag); its own row, or what's
            being dragged's, no. */
        _springOpen: function(x, y) {
            const self = this, el = document.elementFromPoint(x, y),
                row = el && self._els.right.contains(el) ? el.closest('.hc-rag-lrow') : null,
                // (A thing's, its id; a hex's ground's, Maynard, 12-20, its cell's key)
                id = row?.querySelector('[data-toggle][aria-expanded="false"]')?.dataset.toggle ?? null;
            if (self._spring?.id === id) return;
            clearTimeout(self._spring?.timer);
            self._spring = id == null || id === String(self._drag?.id) ? null : {id, timer:setTimeout(() => {
                if (!self._drag || self._spring?.id !== id) return;
                self._spring = null;
                self._toggle(id);
                // (What's shown again, what's dragged and where it could go kept: see refresh;
                // its list, longer, may scroll now)
                self._snap = self._opts.describe();
                self._renderAreas();
                self._autoScroll(false);
                self._autoScroll(true);
            }, SPRING)};
        },
        
        /** @private Something's dragged (on), or not any more: while it's near the top or
            bottom of what scrolls (the lists' rows, and the canvas, the window too short for
            it all: Maynard, 12-16, the hexes got at so), that scrolls that way, faster nearer
            its edge, till it's dragged away or let go (Maynard, 12-20: myt's AutoScroller,
            as a myt drag has it; this is the Ragdoll's own, see _pointerMove). */
        _autoScroll: function(on) {
            if (!!this._scrolling === on) return;
            this._scrolling = on;
            for (const view of [this._stage, this._grid.content]) {
                if (on) {
                    view.notifyAutoScrollerDragStart(null);
                } else {
                    view.notifyAutoScrollerDragStop(null);
                }
            }
        },
        
        /** @private Shows text in a tip by (x, y) (Maynard, 12-19: plain, no colored edge
            saying whether it can be: the targets are lit so). */
        _showTip: function(x, y, text) {
            const tip = this._tip;
            if (!text) return this._hideTip();
            tip.textContent = text;
            tip.style.display = 'block';
            tip.style.left = Math.min(x + 14, globalThis.innerWidth - 300) + 'px';
            tip.style.top = (y + 18) + 'px';
        },
        
        _hideTip: function() {
            this._tip.style.display = 'none';
            this._tipAt = null;
        },
        
        /** @private The feedback for the target key names, as a tip by (x, y), while
            dragging (putting, it's said in the sentence: see pointAt). */
        _feedbackTip: function(key, x, y) {
            // (With Shift, one thing on a box: what it would do in place of what's there)
            const id = this._drag?.id,
                r = this._shift && id != null && key.startsWith('slot:') && !this._snap.items.get(id)?.stack ?
                    this._opts.target(id, key, true) : this._fb?.get(key);
            if (r) {
                this._showTip(x, y, r.text);
                this._tipAt = {key, x, y};
            } else {
                this._hideTip();
            }
        },
        
        /** @private A box (b: see layoutDoll), and what's in it (info, if anything), in
            words. */
        _boxText: function(b, info) {
            return cap(b.title) + ': ' + (info ? info.name + (info.held ? ' (' + i18n('rag-held') + ')' : '') : i18n('rag-empty'));
        },
        
        /** @private What's at a hex (h: see RagdollControl's hexesOf), as the status says
            it with the pointer over its cell on the board (Maynard, 12-19: see
            StatusText.statusAt), its tooltip; with which way it is, for screen readers
            (full, a line each part). */
        _hexText: function(h, full = false) {
            const text = pkg.statusText.statusAt(h.x, h.y);
            return full ? [cap(h.label), ...text.split('\n')].filter(Boolean).join('. ') : text;
        },
        
        /** @private What the hit button el is over (see _renderHits), in words. */
        _hoverText: function(el) {
            const d = el.dataset, snap = this._snap;
            if (d.box) {
                const b = this._lay.rects.get(d.box), id = snap.doll.use.get(d.box),
                    info = id != null ? snap.items.get(id) : null,
                    // (Empty, what clicking it does, or why it does nothing: Maynard, 12-19)
                    start = b && !info ? this._emptyStart(d.box) : null;
                return !b ? '' : this._boxText(b, info) + (start ? ' — ' + (start.problem || start.tip) : '');
            }
            const h = snap.hexes.find(x => x.dir === +d.hex);
            return h ? this._hexText(h) : '';
        },
        
        // ---- Pointer and clicks ----
        
        /** @private A press on something that can be dragged: a box with something in it,
            a row, a card's glyph (Maynard, 12-16); what's in a shop too, to buy it (see
            RagdollControl's carryPlan). */
        _pointerDown: function(e) {
            if (e.button || this._opts?.viewOnly) return;
            const el = e.target.closest('[data-item]'),
                id = el ? +el.dataset.item : null,
                info = id !== null ? this._snap.items.get(id) : null;
            if (info && !info.innate && this._moving == null) {
                this._press = {id, x:e.clientX, y:e.clientY};
            }
        },
        
        /** @private Dragging: once it's moved far enough, what's pressed follows the
            pointer, every target lit, the one under it saying what it would do. Else,
            over the canvas, what's under the pointer, in words. */
        _pointerMove: function(e) {
            const self = this, press = self._press;
            self._shift = e.shiftKey;
            if (press && !self._drag && Math.hypot(e.clientX - press.x, e.clientY - press.y) > DRAG_START) {
                const info = self._snap.items.get(press.id);
                self._drag = {id:press.id};
                self._moving = null;
                self._fb = self._opts.targets(press.id);
                // (What's dragged, as its box shows it: Maynard, 12-16; as big, Maynard, 12-20,
                // the doll as scaled, see _fit)
                self._ghost.style.setProperty('--rag-gb', B * self._size.scale + 'px');
                self._ghost.style.setProperty('--rag-gin', GLYPH_IN * self._size.scale + 'px');
                self._ghost.innerHTML = `<span class="hc-rag-gbox">${glyphHtml(info.glyph)}</span>`;
                self._ghost.style.display = 'block';
                // (The row pressed has focus, and is made again here: the dialog has it instead,
                // so its keys, Space, still work after the drop: Maynard, 12-23)
                self._root.focus({preventScroll:true});
                self._renderAreas();
                self._draw();
                self._autoScroll(true);
            }
            if (self._drag) {
                e.preventDefault();
                self._ghost.style.left = e.clientX + 'px';
                self._ghost.style.top = e.clientY + 'px';
                const key = self._targetAt(e.clientX, e.clientY);
                if (key !== self._hover) {
                    self._hover = key;
                    self._draw();
                }
                if (key) {
                    self._feedbackTip(key, e.clientX, e.clientY);
                } else {
                    self._hideTip();
                }
                self._springOpen(e.clientX, e.clientY);
                return;
            }
            const hit = self._els.stage.contains(e.target) ? e.target.closest('.hc-rag-hit') : null;
            // (Putting: the box or hex pointed at outlined; what it would do said in the
            // sentence, Maynard, 12-19, not in a tip: see pointAt)
            if (self._els.stage.contains(e.target)) {
                if (self._moving != null) {
                    const key = hit?.dataset.drop ?? null;
                    if (key !== self._hover) {
                        self._hover = key;
                        self._draw();
                    }
                    self._hideTip();
                } else if (hit) {
                    self._showTip(e.clientX, e.clientY, self._hoverText(hit));
                } else {
                    self._hideTip();
                }
            }
        },
        
        /** @private A drag ends: it goes where it's dropped, if that's a target (with
            Shift, all of a stack). */
        _pointerUp: function(e) {
            const self = this, drag = self._drag;
            self._press = null;
            if (!drag) return;
            const key = self._targetAt(e.clientX, e.clientY);
            self._endDrag();
            // (No click after a drag)
            self._swallow = true;
            setTimeout(() => {self._swallow = false;}, 0);
            if (key) {
                self._moveTo(drag.id, key, e.shiftKey);
            } else {
                self._fb = null;
                self._hover = null;
                self.refresh();
            }
        },
        
        /** @private Clicks: selecting (a box, a hex, a row: Maynard, 12-16, a box and the
            row of what's in it the same), ▸ / ▾, the buttons, and while moving, where it
            goes. (The lists' headings sort them: see _sortBy.) */
        _click: function(e) {
            const self = this;
            if (self._swallow) return;
            const el = e.target.closest('button, [data-say], [data-drop], [data-pick]');
            if (!el || !self._root.contains(el)) return;
            const d = el.dataset;
            // (Putting: what's clicked, if it's a target, is where it goes, Maynard, 12-19,
            // as with Move; a row that isn't, nothing. Its ▸ / ▾ still opens or closes it:
            // Maynard, 12-19, what's in it got at so)
            if (self._moving != null && !d.say && !d.end && !d.toggle && !d.sort) {
                if (e.target.closest('[data-drop], [data-in]')) {
                    const key = self._dropAt(e.target);
                    if (key) self._putTo(key, e.shiftKey);
                    return;
                }
                if (d.pick) return;
            }
            if (el.classList.contains('disabled')) return;
            // (Viewing only, it's only selected, opened and sorted)
            if (self._opts.viewOnly && (d.act || d.hex != null)) return;
            // (What's being done: its sentence's buttons, and the Action column's: Maynard,
            // 12-19, see _renderSay)
            if (d.say) {
                // (Nothing being done, its sentence closing, nothing to do: see _showSay)
                const doing = self._doing;
                if (!doing) return;
                if (d.say === 'do') {
                    self._do();
                } else if (d.say === 'cancel') {
                    self._doing = null;
                    self.refresh();
                } else if (d.say === 'clear') {
                    doing[d.role] = null;
                    doing.ml = null;
                    self.refresh();
                } else if (d.say === 'choose') {
                    // (Which: Treat's wound, Maynard, 12-19)
                    doing.ml = +d.value;
                    self._renderSay();
                } else if (d.say === 'menu') {
                    if (self._menuOpen) {
                        self._closeMenu();
                    } else {
                        // (From the keyboard, its first item focused, to go on with the keys)
                        self._openMenu(el, !e.detail);
                    }
                }
            } else if (d.end) {
                self._chooseEnd(d.end, e.shiftKey);
            } else if (self._endAt(d)) {
                // (Lit up, for what's being done: Maynard, 12-22, chosen; a hex is selected
                // too, its rows showing what's there after)
                if (d.hex != null) {
                    if (+d.hex !== self._hexSel) self._selB = null;
                    self._hexSel = +d.hex;
                }
                self._chooseEnd(self._endAt(d), e.shiftKey);
            } else if (d.box) {
                // (What's in it, if anything is, its row shown, opened: Maynard, 12-16; again,
                // closed, Maynard, 12-19)
                const id = self._snap.doll.use.get(d.box), info = id != null ? self._snap.items.get(id) : null;
                if (info && !info.innate) {
                    if (self._selA?.item === id) {
                        self._selA = {};
                    } else {
                        self._selA = {item:id, box:d.box};
                        self._show(id);
                    }
                    self.refresh();
                } else if (!self._opts.viewOnly) {
                    // (Empty: Equip here… (Hold here…, a hand's), Maynard, 12-19, what could
                    // go there under Action; again, stopped; if nothing could, nothing, as
                    // its tip says: see _hoverText)
                    const start = self._emptyStart(d.box);
                    if (start && !start.problem) self._startVerb(start.verb, start.role, start.key);
                }
            } else if (d.pick) {
                // (Selected, opened; again, closed: Maynard, 12-19, its row kept under the
                // pointer as what was open over it closes, see _keepAnchor)
                self._anchor = {area:el.closest('.hc-rag-scroll'), top:el.getBoundingClientRect().top, sel:rowSelector(d)};
                if (d.pick === 'a') {
                    self._selA = self._selA?.item === +d.item ? {} : {item:+d.item};
                } else {
                    // (A hex's cell itself, or something there)
                    const b = self._selB, again = d.cell ? b?.cell === d.cell : d.use ? b?.use === d.use : b?.item === +d.item;
                    self._selB = again ? {} : d.cell ? {cell:d.cell} : d.use ? {use:d.use} : {item:+d.item};
                }
                self.refresh();
            } else if (d.hex != null) {
                // (Another hex: what's first there selected, as at first; its ground opened,
                // and its rows shown, after yours: Maynard, 12-20)
                if (+d.hex !== self._hexSel) self._selB = null;
                self._hexSel = +d.hex;
                const cell = self._snap.cells.get(self._hexSel);
                if (cell) self._groundShut.delete(cell.key);
                self._reveal = 'hex';
                self.refresh();
            } else if (d.act) {
                self._act(d.act, d.id != null ? +d.id : null, d, e.shiftKey);
            } else if (d.toggle) {
                self._toggle(d.toggle, e.shiftKey);
                self.refresh();
            }
        }
    });
})(hc);
