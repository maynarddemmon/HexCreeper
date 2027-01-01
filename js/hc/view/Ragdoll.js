(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}} = M,
        {Grid} = pkg,
        {CELL_PAD, ICON_SIZE} = Grid,
        {COLUMNS, esc, rowSelector, layoutDoll} = pkg.ragdollKit;
    
    /*  The Inventory (Maynard, 12-16: the Ragdoll, which took the place of the list it
        was): what one of your pieces wears and holds, as a figure (its doll: each part a
        solid region, named, with a box for each of its slots, what's in it drawn there, and
        what's worn adds boxes beside its own, a belt's to hang things from: see Dolls.js),
        and the seven hexes under it (its own cell, and the six next to it, each with how
        many things are there). On the right, one list (Maynard, 12-20; four areas, 12-16,
        then two): all the piece carries, then what's on the hex that's selected (its
        ground, a chest, a piece of yours there), what's selected in each opened in its row
        (Maynard, 12-19: its card, what can be done with it). A box and the
        row of what's in it are the same selection (Maynard, 12-16): clicking either selects
        both, and what it's in is lit up too, fainter, its row and its box (and what's in it,
        open, a little); clicked on the doll, what it's in is opened (and it, if it holds
        things), and scrolled to. The lists are grids (Maynard, 12-16: see _list; 12-20,
        myt's, as the character sheet's skills are, see hc.Grid), with no buttons: those
        are the cards'. Anything can be
        dragged anywhere, from its box or its row (or Move, then where it goes): every
        target says, as it's dragged over, what it would do and for how many action points,
        in green (or amber, if something comes off for it, saying where that goes), or why
        it can't, dimmed. On a box, it's equipped there (taking it first, if it's on the
        ground), or into what's there, if that holds things (a container fills by default);
        on a hex, dropped there; on a container's row, put in it. A stack asks how many
        (Shift: all of it). (No words to say what it did: Maynard, 12-16, what's moved shows
        that.)
        Each thing has its actions (see InventoryControl): equip, eat, fill, pour, repair,
        sell and the rest. The doll and hexes are drawn on a canvas, the lists' rows are
        a grid's views, and the rest is ordinary HTML (see index.html's hc-rag classes;
        the rows' cells too). It stays open when the turn ends.
        It's a page (Maynard, 12-18) of the character sheet's (see CharacterSheet: its
        Inventory tab), which sizes it (fitTo), opens it, closes it, and has its keys (I, H,
        K, Space and Esc: see escape). With viewOnly (creating a character: what its
        backgrounds give it), only the doll and what it carries, nothing done with them. */
    pkg.Ragdoll = new JSClass('Ragdoll', pkg.WideView, {
        // (Its sentence, its list, its canvas and its pointer, each a file of its own: Maynard,
        // 12-20, split out of this one, see RagdollKit.js)
        include:[pkg.RagdollSay, pkg.RagdollList, pkg.RagdollCanvas, pkg.RagdollPointer],
        
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this;
            attrs.height ??= 100;
            
            self.callSuper(parent, attrs);
            
            // (Plain HTML in one view, the canvas in it: see index.html's hc-rag classes)
            const host = self._host = self,
                root = self._root = host.getIDE();
            root.classList.add('hc-rag');
            // (Focused when what was isn't there any more, so the sheet's keys still work)
            root.tabIndex = -1;
            self._isOpen = false;
            // (What the quantity dialog gives the focus back to, as it hides: see _act)
            self._focusBack = {focus:() => root.focus({preventScroll:true})};
            // The room it has: {width, height} (see fitTo)
            self._room = {width:900, height:400};
            // (On the right, one list, all you carry and what's on the hex selected: Maynard,
            // 12-20, were two areas, half of it each. Over it, as wide as it is, what's being
            // done, as a sentence: Maynard, 12-19, see _renderSay; the doll beside it all,
            // still as it opens and closes)
            root.innerHTML = '<div class="hc-rag-left"><div class="hc-rag-top"></div></div>' +
                `<div class="hc-rag-right"><div class="hc-rag-say" role="status" aria-label="${esc(i18n('rag-say'))}"></div>` +
                `<section class="hc-rag-area" aria-label="${esc(i18n('rag-area'))}"></section></div>`;
            const $ = sel => root.querySelector(sel);
            // (The doll and the hexes, a canvas, under the top row, scrolled if the window's
            // too short for them: a myt View, Maynard, 12-20, to scroll as something's dragged
            // near its top or bottom, as the lists do, see _autoScroll; sized by _fit)
            const stage = self._stage = new M.View(self, {overflow:'autoy'}, [M.AutoScroller]);
            stage.addDomClass('hc-rag-stage');
            stage.getODS().position = 'relative';
            stage.getIDE().innerHTML = '<canvas class="hc-rag-canvas" aria-hidden="true"></canvas>' +
                `<div class="hc-rag-hits" role="group" aria-label="${esc(i18n('rag-canvas'))}"></div>`;
            $('.hc-rag-left').append(stage.getODE());
            self._els = {
                say:$('.hc-rag-say'), left:$('.hc-rag-left'), top:$('.hc-rag-top'),
                stage:stage.getIDE(), canvas:$('.hc-rag-canvas'), hits:$('.hc-rag-hits'),
                right:$('.hc-rag-right'), area:$('.hc-rag-area')
            };
            // In it, the list, a grid (Maynard, 12-20: as the character sheet's skills are,
            // see hc.Grid; its headings' row apart from the rows scrolled under it, and its
            // scrollbar beside them, not over it), the area's size (see _fitGrid): its
            // headings at its top (Item, Weight, Volume, Action), sorting it (see _sortBy);
            // then your rows, what you carry in all at their foot (Maynard, 12-20: were your
            // list's headings), then the hex's, each part's in all at its foot (see
            // _renderAreas). Its rows are made again as what it shows changes
            const sortTip = id => i18n('tip-inv-sort', i18n('inv-col-' + id)),
                grid = self._grid = new Grid(self, {
                    overflow:'hidden', isAutoScrolling:true,
                    columns:COLUMNS.map(({id, width, flex}) => ({id, width, flex, tip:id === 'action' ? null : sortTip(id)})),
                    onSort:id => self._sortBy(id)
                });
            grid.addDomClass('hc-rag-list');
            grid.header.addDomClass('hc-rag-lhead');
            grid.content.addDomClass('hc-rag-scroll');
            for (const {id, cls} of COLUMNS) {
                const hdr = grid.headings[id];
                hdr.getIDE().classList.add('hc-rag-hd', cls);
                hdr.addHtml(CELL_PAD, esc(i18n('inv-col-' + id)), cls === 'num' ? 'right' : 'left', id === 'action' ? 0 : ICON_SIZE);
            }
            self._els.area.append(grid.getODE());
            // (As the area changes size: the window, the sentence opening over it)
            new ResizeObserver(() => self._fitGrid()).observe(self._els.area);
            // The hexes' grounds that are shut (Maynard, 12-20: each's row a container's,
            // with ▸ / ▾, what lies there under it; see _cellRow), by their cells' keys;
            // kept till the page is reloaded, a hex selected opening its own
            self._groundShut = new Set();
            self._ctx = self._els.canvas.getContext('2d');
            // (What's dragged, and the tooltip by the pointer: over everything)
            self._ghost = Object.assign(document.createElement('div'), {className:'hc-rag-ghost'});
            self._tip = Object.assign(document.createElement('div'), {className:'hc-rag-tip'});
            // (The sentence's menu: Maynard, 12-19, see _openMenu)
            self._menu = Object.assign(document.createElement('div'), {className:'hc-rag-menu', role:'menu'});
            self._menuOpen = false;
            self._menu.addEventListener('click', e => {
                const key = e.target.closest('.hc-rag-mitem')?.dataset.key;
                if (!key || !self._doing) return;
                self._menuOpen = false;
                self._menu.style.display = 'none';
                self._sayPre = null;
                self._chooseEnd(key, e.shiftKey);
            });
            const menuAt = e => {
                const key = e.target.closest?.('.hc-rag-mitem')?.dataset.key ?? null;
                if (self._doing && key !== self._sayPre) {
                    self._sayPre = key;
                    self._renderSay();
                }
            };
            self._menu.addEventListener('pointerover', menuAt);
            self._menu.addEventListener('focusin', menuAt);
            self._menu.addEventListener('keydown', e => {
                const items = [...self._menu.querySelectorAll('.hc-rag-mitem')], at = items.indexOf(document.activeElement),
                    step = {ArrowDown:1, ArrowUp:-1}[e.key];
                if (step) {
                    e.preventDefault();
                    items[(at + step + items.length) % items.length]?.focus();
                } else if (e.key === 'Escape') {
                    e.preventDefault();
                    e.stopPropagation();
                    self._closeMenu();
                    self._root.focus({preventScroll:true});
                }
            });
            // (A click anywhere else closes it)
            self._onDown = e => {
                if (self._menuOpen && !self._menu.contains(e.target) && !e.target.closest?.('[data-say="menu"]')) self._closeMenu();
            };
            
            // What's drawn where, just now (Maynard, 12-15: boxes slide to where they
            // belong, new ones fade in, old ones out): key → {x, y, w, h, a (alpha), to, live}
            self._disp = new Map();
            self._raf = 0;
            // (Drawn again once an icon's picture is loaded: see iconPicture)
            self._iconLoaded = () => {
                if (self._isOpen && self._snap) self._draw();
            };
            // How the lists are sorted: {id, ascending}, a column's, or null, as they come
            // (it stays so till the page is reloaded)
            self._sort = null;
            
            root.addEventListener('click', e => self._click(e));
            // (A row, focused, selected with Enter, as a button is: Space ends the turn. Not
            // the sheet's too: Maynard, 12-19, the row drawn again as it's selected, gone from
            // the Inventory by the time the sheet heard it, it closed the sheet, see
            // CharacterSheet's _keyDown)
            root.addEventListener('keydown', e => {
                if (e.target.dataset?.say === 'ml') {
                    self._numKey(e);
                } else if (e.key === 'Enter' && e.target.matches?.('.hc-rag-lrow[data-pick]')) {
                    e.preventDefault();
                    e.stopPropagation();
                    e.target.click();
                } else if (e.key.startsWith('Arrow') && !e.altKey && !e.ctrlKey && !e.metaKey &&
                    !e.target.closest('button, input, select, textarea, .hc-rag-say')) {
                    self._arrow(e);
                }
            });
            root.addEventListener('pointerdown', e => self._pointerDown(e));
            // (A button of the Action column's, pointed at or focused: the sentence as it
            // would be with it, see _renderSay; and putting, Maynard, 12-19, anywhere it could
            // go, pointed at, a box, a hex, a row, a list, said there too, not in a tip by
            // the pointer, as it was, Move…'s)
            // (Not what's being put's own row, nor what's opened under a row, Put… on it:
            // they aren't places, and the pointer's there as it's begun)
            const pointAt = e => {
                // (Not while the sentence's menu is open: what's pointed at in it says)
                if (!self._isOpen || !self._doing || self._drag || self._menuOpen) return;
                const own = e.target.closest?.(`.hc-rag-card, .hc-rag-lrow[data-item="${self._moving}"]`);
                const key = e.target.closest?.('.hc-rag-abtn:not(.disabled)')?.dataset.end ??
                    (self._moving != null ? own ? null : self._dropAt(e.target) :
                        // (A box or hex that could be: a click chooses it, Maynard, 12-22)
                        self._endAt(e.target.closest?.('.hc-rag-hit')?.dataset ?? {}));
                if (key !== self._sayPre) {
                    self._sayPre = key;
                    self._renderSay();
                }
            };
            root.addEventListener('pointerover', pointAt);
            root.addEventListener('focusin', pointAt);
            root.addEventListener('pointerleave', () => pointAt({target:root}));
            // (How much, typed: the sentence says so, the field left as it is, Maynard, 12-20:
            // see _typed; what can't be, left, put back as it was)
            root.addEventListener('input', e => {
                if (e.target.dataset?.say === 'ml' && self._doing) self._typed(e.target);
            });
            root.addEventListener('focusout', e => {
                if (e.target.dataset?.say === 'ml' && self._numBad) self._typed(e.target, true);
            });
            self._onMove = e => self._pointerMove(e);
            self._onUp = e => self._pointerUp(e);
            // (The board drawn again: the hexes, drawn by its drawing, too, what's on them
            // having moved, the water's bubbles: see _paint)
            self._onBoard = () => {
                if (self._isOpen && self._snap) self._draw();
            };
            // (Shift, pressed or let go while something's dragged, changes what its tip says:
            // Maynard, 12-16, one thing on a box equipped in place of a container)
            self._onShift = e => {
                const down = e.type === 'keydown';
                if (e.key !== 'Shift' || self._shift === down) return;
                self._shift = down;
                const at = self._tipAt;
                if (at && self._drag) self._feedbackTip(at.key, at.x, at.y);
            };
            self._els.stage.addEventListener('pointerleave', () => {
                if (!self._drag) self._hideTip();
            });
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  The room it has (the sheet's page: see CharacterSheet), width and height px, the
            doll scaled to fit it (see _fit). */
        fitTo: function(width, height) {
            this._room = {width, height};
        },
        
        /*  Opens it (see CharacterSheet: drawn once its page is shown, by refresh). opts
            (see InventoryControl's optionsFor, and RagdollControl):
                viewOnly     only to see (Maynard, 12-18: creating a character), nothing
                    done: no hexes, no drags, no actions
                hex          the hex to select at first (its dir: see RagdollSnapshot's
                    hexesOf), if not the piece's own (Maynard, 12-16: a chest stepped into)
                load()       what the piece carries, for the load bar at the top
                    (see StatusText.encumbranceShown), or null for none
                gold()       the gold the piece carries and all your pieces do, {held,
                    total}, at the top right
                describe()   what there is to show: {doll, hexes, items, holders, sources,
                    cells}
                    (see RagdollControl)
                tips         each action's tooltip, by action (see InventoryControl)
                onAction(action, id, ref, count)  does an action to the thing id (see
                    InventoryControl)
                quantity(action, id)  for take, drop, buy or sell: {count, fits, label,
                    text}, to ask how many of the stack id, or null
                onToggle(ref)  shows or hides what's in the holder ref names (see
                    Items.toggleExpanded)
                onEndTurn()  ends the turn (Space, on its page: see CharacterSheet), it
                    staying open
                targets(id)  where the thing id can go: key → {ok, warn, text}
                target(id, key)  what it would do there: {ok, warn, text}, or null
                drop(id, key, count)  drops it there: {done, text}
                verbs        what's done with one thing to another (Maynard, 12-19: see
                    RagdollControl's verbs): starts(key), ends(act), say(act, pre),
                    implied(act), putTo(action, id), run(act); Put (Move… as was) one
                    of them */
        open: function(opts) {
            const self = this;
            if (self._isOpen) self.close();
            self._isOpen = true;
            self._opts = opts;
            self._snap = null;
            // What of yours is selected, opened in its row (Maynard, 12-16: a box, or what's
            // in it, or its row, the same): {item:id, box (the box it's in, if it's in one)};
            // {}, nothing (Maynard, 12-19: its row clicked again, closed); null, not yet
            // chosen (see refresh)
            self._selA = null;
            self._hexSel = opts.hex ?? -1; // the hex selected (its dir: -1, the piece's own)
            // What's selected on it, opened in its row: {item:id}, {cell:key}, {use:key};
            // {}, nothing; null, not yet chosen
            self._selB = opts.use ? {use:opts.use} : null;
            self._anchor = null; // a row clicked, to keep under the pointer (see _keepAnchor)
            // What to scroll to, once it's drawn (see _revealIn): a thing's row (its id), or
            // the hex's (Maynard, 12-20: 'hex', its ground), a chest stepped into
            self._reveal = opts.hex != null ? 'hex' : null;
            self._moving = null; // what's being put somewhere (Put…, its end to choose), its id
            // What's being done with one thing to another (Maynard, 12-19: see
            // RagdollControl's verbs): {verb, src, tgt (its ends' keys, null till chosen), ml
            // (how much, if changed)}, or null; what could be the end it lacks (see ends);
            // the one pointed at (its key); whether how much, typed, can't be (Maynard, 12-20:
            // see _typed); and whether that field's to have focus when it's next shown
            self._doing = null;
            self._ends = null;
            self._sayPre = null;
            self._numBad = false;
            self._focusNum = false;
            // (Closed, at once: see _showSay)
            self._els.say.classList.remove('on');
            self._els.say.style.height = '';
            self._root.classList.remove('sliding');
            self._fb = null;     // the targets' feedback, while dragging or moving (see targets)
            self._hover = null;
            self._disp.clear();
            // (Viewing only: nothing of the hexes, and no Action: see _renderAreas)
            self._root.classList.toggle('view-only', !!opts.viewOnly);
            self._grid.headings.action.setVisible(!opts.viewOnly);
            document.body.append(self._ghost, self._tip, self._menu);
            self._menuOpen = false;
            self._menu.style.display = 'none';
            globalThis.addEventListener('pointerdown', self._onDown, true);
            globalThis.addEventListener('pointermove', self._onMove, true);
            globalThis.addEventListener('pointerup', self._onUp, true);
            globalThis.addEventListener('keydown', self._onShift, true);
            globalThis.addEventListener('keyup', self._onShift, true);
            // (The hexes drawn again each time the board is: Maynard, 12-19, see _paint)
            if (!opts.viewOnly) pkg.view.rendered.add(self._onBoard);
        },
        
        /*  Closes it: what's dragged dropped, its listeners gone. */
        close: function() {
            if (!this._isOpen) return;
            this._isOpen = false;
            this._endDrag();
            cancelAnimationFrame(this._raf);
            globalThis.removeEventListener('pointermove', this._onMove, true);
            globalThis.removeEventListener('pointerup', this._onUp, true);
            globalThis.removeEventListener('keydown', this._onShift, true);
            globalThis.removeEventListener('keyup', this._onShift, true);
            pkg.view.rendered.delete(this._onBoard);
            this._ghost.remove();
            this._tip.remove();
            this._menu.remove();
            this._menuOpen = false;
            globalThis.removeEventListener('pointerdown', this._onDown, true);
        },
        
        /*  Whether it's open (see open). */
        isOpen: function() {return this._isOpen;},
        
        /*  Brings it up to date (after an action, say), what's selected still selected if
            it's still there, and focus where it was. */
        refresh: function() {
            const self = this;
            if (!self._isOpen) return;
            // (The sentence's menu, if it's open, closed: what's in it may be no more)
            if (self._menuOpen) {
                self._menuOpen = false;
                self._menu.style.display = 'none';
            }
            let snap = self._snap = self._opts.describe();
            // (What of yours is selected, moved into something shut: what it's in opened, so
            // its row shows, opened, Maynard, 12-19; not as what it's in is shut by hand)
            const was = self._selA, moved = was?.item != null ? snap.items.get(was.item) : null;
            if (moved?.mine && was.parent !== undefined && moved.parent !== was.parent) {
                const shut = self._ancestors(was.item).filter(x => !snap.items.get(x).expanded);
                for (const x of shut) self._opts.onToggle(x);
                if (shut.length) snap = self._snap = self._opts.describe();
            }
            const has = id => snap.items.has(id);
            const rects = (self._lay = layoutDoll(snap.doll)).rects,
                // (A box is what's in it, if anything's there but a part of the doll's)
                inBox = ref => {
                    const id = snap.doll.use.get(ref);
                    return id != null && snap.items.get(id) && !snap.items.get(id).innate ? {item:id, box:ref} : {box:ref};
                };
            // What of yours is selected stays so, wherever it's moved to, as long as it's
            // yours (the box it's in kept); gone, nothing is (Maynard, 12-19: an empty box
            // isn't selected, clicked it's Equip here…). At first, what the main hand holds,
            // if anything
            let a = self._selA;
            if (a?.item != null) {
                const info = snap.items.get(a.item);
                a = info?.mine ? {item:a.item, box:info.at.find(ref => rects.has(ref)) ?? null, parent:info.parent} : {};
            }
            if (!a) {
                const boxes = [...rects.values()], first = boxes.find(b => b.id === pkg.Slots.HOLD) ?? boxes[0];
                a = first ? inBox(first.ref) : {};
                if (a.item == null) a = {};
            }
            self._selA = a;
            // What's selected on the hex selected, if it's still there: else the first
            // thing there, if anything is (Maynard, 12-16: what can be done with it, at once)
            // (The hex's cell itself, selected, stays so: Maynard, 12-19, see _cellRow)
            const there = self._hexRows(), cell = snap.cells.get(self._hexSel), use = snap.uses.get(self._hexSel),
                b = self._selB;
            // (Nothing there but what's there to Use, a door, that's selected, Maynard, 12-19;
            // else its cell: its ground, to pour onto, or a stream, to drink from)
            // (Nothing, as chosen: its row clicked again, Maynard, 12-19, stays so)
            if (!b ? true : b.cell ? b.cell !== cell?.key : b.use ? b.use !== use?.key :
                b.item != null && !there.some(info => info.id === b.item)) {
                self._selB = there.length ? {item:there[0].id} : use ? {use:use.key} : cell ? {cell:cell.key} : null;
            }
            // What's being done, if its ends are still there; what could be the one it
            // lacks; and where those are, for the doll and the hexes to show (as targets
            // are: see _paint). Put, where its thing goes to be chosen, as Move was
            // (Maynard, 12-19): every place it could go lit, as it's lit dragged
            const {verbs} = self._opts;
            if (self._doing && (self._opts.viewOnly || !verbs.say(self._doing))) self._doing = null;
            const d = self._doing;
            self._moving = d?.verb === 'put' && d.src && !d.tgt ? +d.src.slice(5) : null;
            self._fb = self._moving != null && has(self._moving) ? self._opts.targets(self._moving) : null;
            self._sayPre = null;
            self._ends = d ? verbs.ends(d) : null;
            self._endFb = null;
            // (And which they are, by the box or hex: see _endAt)
            self._endKeys = new Map();
            if (self._ends && self._moving == null) {
                self._endFb = new Map();
                for (const [key, end] of self._ends.map) {
                    if (!end.ok) continue;
                    const info = key.startsWith('item:') ? snap.items.get(+key.slice(5)) : null,
                        // (A hex itself: where a ladder's to go)
                        at = key.startsWith('hex:') ? +key.slice(4) : info ? (info.mine ? info.at.find(ref => rects.has(ref)) : snap.holders.get(info.top)?.dir) :
                            snap.hexes.find(h => snap.cells.get(h.dir)?.key === key || snap.uses.get(h.dir)?.key === key)?.dir;
                    if (at == null) continue;
                    const place = typeof at === 'string' ? 'slot:' + at : 'hex:' + at;
                    self._endFb.set(place, {ok:true});
                    self._endKeys.set(place, [...self._endKeys.get(place) ?? [], key]);
                }
            }
            // (Focus, kept: on what's there again, else the dialog, so its keys still work)
            const focused = self._root.contains(document.activeElement) ? document.activeElement.dataset : null,
                focusKey = focused ? JSON.stringify({...focused}) : null;
            self._renderSay();
            self._renderTop();
            self._renderAreas();
            self._fit();
            self._fitGrid();
            self._renderHits();
            self._draw();
            self._keepAnchor();
            if (self._reveal != null) {
                self._revealIn(self._reveal);
                self._reveal = null;
            }
            // (How much, typed, keeps it: Maynard, 12-20, see _renderSay)
            if (focusKey !== null && document.activeElement?.dataset?.say !== 'ml') {
                // (Not one in the sentence as it closes, which can't take it: see _showSay)
                const again = [...self._root.querySelectorAll('button, .hc-rag-lrow')]
                    .find(b => JSON.stringify({...b.dataset}) === focusKey && !b.closest('[inert]'));
                if (again) {
                    // (Not scrolled to: Maynard, 12-16, the lists move only as they're scrolled,
                    // and to show what's clicked on the doll)
                    again.focus({preventScroll:true});
                } else {
                    self._root.focus({preventScroll:true});
                }
            }
        },
        
        /** @private What's in the row's thing that key names shown, or hidden (its ▸ / ▾):
            a thing's id, kept so (see Items.toggleExpanded); or a hex's cell's key, its
            ground's (Maynard, 12-20: see _cellRow), kept so till the page is reloaded (see
            _groundShut). deep (Shift): what's in that too, all the way down, shown or
            hidden as it is (Maynard, 12-19, to open or close a whole tree at once). */
        _toggle: function(key, deep = false) {
            const self = this, {items, cells, holders} = self._snap, shut = self._groundShut, ground = key.startsWith('cell:');
            let open;
            if (ground) {
                open = shut.has(key);
                if (open) {
                    shut.delete(key);
                } else {
                    shut.add(key);
                }
            } else {
                open = !items.get(+key)?.expanded;
                self._opts.onToggle(+key);
            }
            if (!deep) return;
            const ref = ground ? [...cells.values()].find(c => c.key === key)?.section : null,
                below = !ground ? self._descendants(+key) :
                    (holders.get(ref)?.items ?? []).flatMap(id => [id, ...self._descendants(id)]);
            for (const x of below) {
                const info = items.get(x);
                if (info?.container && !!info.expanded !== open) self._opts.onToggle(x);
            }
        },
        
        /** @private The arrow keys in the list (Maynard, 12-19): up and down, the row before
            or after the one focused (else the one selected), whatever its depth, selected
            (and so opened), your rows and the hex's one loop; right, a shut container opened
            (a hex's ground's row too: Maynard, 12-20), else the next; left, an open container
            shut, else what holds it (on a hex's ground, its row), at the top the row
            before. */
        _arrow: function(e) {
            const self = this, all = [...self._els.right.querySelectorAll('.hc-rag-lrow[data-pick]')];
            if (!all.length) return;
            e.preventDefault();
            const cur = e.target.matches?.('.hc-rag-lrow[data-pick]') ? e.target :
                    self._els.right.querySelector('.hc-rag-lrow.sel[data-pick="a"]') ?? self._els.right.querySelector('.hc-rag-lrow.sel'),
                at = all.indexOf(cur), d = cur?.dataset ?? {},
                toggle = cur?.querySelector('[data-toggle]'), open = toggle?.getAttribute('aria-expanded') === 'true',
                go = step => all[at < 0 ? (step > 0 ? 0 : all.length - 1) : (at + step + all.length) % all.length];
            let next = null;
            if (e.key === 'ArrowDown') {
                next = go(1);
            } else if (e.key === 'ArrowUp') {
                next = go(-1);
            } else if (e.key === 'ArrowRight') {
                if (toggle && !open) {
                    self._toggle(toggle.dataset.toggle);
                    next = cur;
                } else {
                    next = go(1);
                }
            } else if (e.key === 'ArrowLeft') {
                // (What holds it: a thing; or, on a hex's ground, its row, Maynard, 12-20)
                const {items, cells, uses} = self._snap, info = d.item != null ? items.get(+d.item) : null,
                    parent = info?.parent, cell = d.pick === 'b' && !d.cell ? cells.get(self._hexSel) : null,
                    onGround = !!cell?.section && (info ? info.top === cell.section : uses.get(self._hexSel)?.section === cell.section),
                    sel = typeof parent === 'number' ? rowSelector({item:String(parent)}) : onGround ? rowSelector({cell:cell.key}) : null,
                    up = sel ? self._grid.content.getIDE().querySelector(sel) : null;
                if (toggle && open) {
                    self._toggle(toggle.dataset.toggle);
                    next = cur;
                } else {
                    next = up ?? go(-1);
                }
            }
            if (!next) return;
            // (Selected, as a click does, but never closed so)
            const n = {...next.dataset}, sel = rowSelector(n);
            if (n.pick === 'a') {
                self._selA = {item:+n.item};
            } else {
                self._selB = n.cell ? {cell:n.cell} : n.use ? {use:n.use} : {item:+n.item};
            }
            self.refresh();
            const row = self._els.right.querySelector(sel);
            if (row) {
                row.focus({preventScroll:true});
                // (The row, and what's opened under it, shown)
                const card = row.nextElementSibling?.classList.contains('hc-rag-card') ? row.nextElementSibling : null;
                (card ?? row).scrollIntoView({block:'nearest'});
                row.scrollIntoView({block:'nearest'});
            }
        },
        
        /** @private Keeps the row clicked (see _click) where it was, as what was open over
            it closes (Maynard, 12-19: so it isn't moved from under the pointer), its list
            scrolled as far as it moved, if it can be. */
        _keepAnchor: function() {
            const a = this._anchor, row = a ? a.area.querySelector(a.sel) : null;
            this._anchor = null;
            if (row) a.area.scrollTop += row.getBoundingClientRect().top - a.top;
        },
        
        /** @private What clicking the empty box ref begins (Maynard, 12-19: Equip here…,
            Hold here…, a hand's; see RagdollControl's verbs, starts), {verb, role, key,
            label, tip, problem}, or null. */
        _emptyStart: function(ref) {
            return this._opts.viewOnly ? null : this._opts.verbs.starts('slot:' + ref).find(x => x.role === 'tgt') ?? null;
        },
        
        /** @private Shows the thing id of yours in your list (Maynard, 12-16: selected on
            the doll): what it's in opened, and it too, if it holds things (as ▸ does: see
            Items.toggleExpanded), and scrolled to, once it's drawn (see _revealIn). */
        _show: function(id) {
            const self = this, info = self._snap.items.get(id);
            for (const x of [...self._ancestors(id), ...info.container ? [id] : []]) {
                if (!self._snap.items.get(x).expanded) self._opts.onToggle(x);
            }
            self._reveal = id;
        },
        
        /*  Selects the thing id, wherever it is: yours (as clicking its row does, what it's
            in opened, and scrolled to), or on a hex round the piece (that hex selected, what
            it's in opened). Returns whether it's there to select. */
        select: function(id) {
            const self = this, snap = self._snap, info = snap?.items.get(id),
                dir = info ? snap.holders.get(info.top)?.dir : null;
            if (!info || (!info.mine && dir == null)) return false;
            for (const x of self._ancestors(id)) {
                if (!snap.items.get(x).expanded) self._opts.onToggle(x);
            }
            if (info.mine) {
                self._selA = {item:id};
            } else {
                // (On its ground, that opened: Maynard, 12-20)
                const cell = snap.cells.get(dir);
                if (cell?.section === info.top) self._groundShut.delete(cell.key);
                self._hexSel = dir;
                self._selB = {item:id};
            }
            self._reveal = id;
            self.refresh();
            return true;
        },
        
        /** @private A card's button: action on the thing id (data: the button's, with ref,
            to, on), with Shift for all of a stack. */
        _act: function(action, id, data, all) {
            const self = this, opts = self._opts;
            if (action === 'verb') {
                self._startVerb(data.verb, data.role, data.key);
            } else if (action === 'make') {
                // (What it can be made into, shown or not: see RagdollList._actionsOf)
                const {kind} = self._snap.items.get(+id) ?? {};
                self._making = self._making === kind ? null : kind;
                self.refresh();
            } else if (action === 'use') {
                // (What Use does, at once: Maynard, 12-19, see RagdollControl's uses)
                self._doing = null;
                opts.uses.run(data.key, data.name);
            } else if (action === 'dropTo' || action === 'giveTo') {
                self._moveTo(id, data.to, all);
            } else if (['take', 'drop', 'buy', 'sell'].includes(action)) {
                // (Of a stack, how many said as Put, Maynard, 12-19, with its other end
                // implied, in the sentence: see _settle; with Shift, all of it, at once)
                const key = all ? null : opts.verbs.putTo(action, id),
                    act = key ? {verb:'put', src:'item:' + id, tgt:key, ml:null} : null;
                if (act && opts.verbs.say(act)?.asks) {
                    self._doing = act;
                    self._settle();
                } else {
                    opts.onAction(action, id);
                }
            } else {
                const ref = data.ref === '' || data.ref == null ? null : /^\d+$/.test(data.ref) ? +data.ref : data.ref;
                opts.onAction(action, id, ref);
            }
        },
        
        /*  Esc (see CharacterSheet): while dragging, moving or doing something that isn't
            whole yet (see _renderSay), stops that and returns true; else false (the sheet
            closes). */
        escape: function() {
            // (The sentence's menu, first, if it's open)
            if (this._menuOpen) {
                this._closeMenu();
                return true;
            }
            const busy = !!(this._drag || this._moving != null || this._doing);
            if (busy) {
                this._endDrag();
                this._moving = null;
                this._doing = null;
                this._fb = null;
                this.refresh();
            }
            return busy;
        },
        
        /*  Whether element el is in it (Enter on its own buttons is theirs: see
            CharacterSheet's _keyDown). */
        contains: function(el) {return this._root.contains(el) || this._menu.contains(el);}
    });
})(hc);
