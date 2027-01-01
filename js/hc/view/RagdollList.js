(pkg => {
    'use strict';
    
    const M = myt,
        {I18N:{get:i18n}} = M,
        {ICON_SEPARATOR:SEP, GridWideRow} = pkg,
        {
            INDENT, ICONS, sortRows, esc, cap, itemIcon, icon, buttonRow, note, mono, card, InvRow
        } = pkg.ragdollKit,
        CRAFTS_SHOWN = 3; // more things than this one can be made into are in a list (see _actionsOf)
    
    /*  The Inventory's list (Maynard, 12-20: split out of Ragdoll.js, which includes it):
        the top row (the load bar and the gold), then all the piece carries and what's on
        the hex that's selected, as a grid's rows (see hc.Grid), what's selected opened in
        its row as its card, with its buttons. */
    pkg.RagdollList = new JS.Module('RagdollList', {
        /** @private The top row: the load bar (see StatusText.encumbranceShown), and the gold, "held
            / total" (see Items.goldHeld). */
        _renderTop: function() {
            const {load, gold} = this._opts, l = load?.(), g = gold?.();
            let html = '';
            if (l) {
                const share = l.max > 0 ? Math.min(1, l.value / l.max) : 1;
                html += `<span class="hc-rag-label">${esc(i18n('inv-load'))}</span>` +
                    `<span class="hc-rag-load"><i style="width:${(share * 100).toFixed(1)}%"></i>` +
                    (l.marks ?? []).map(f => `<s style="left:${(f * 100).toFixed(1)}%"></s>`).join('') + '</span>' +
                    `<span class="hc-rag-mono" data-load style="${l.textColor ? 'color:' + esc(l.textColor) : ''}">${esc(l.text)}</span>`;
            }
            if (g) {
                html += `<span class="hc-rag-gold" title="${esc(i18n('tip-gold'))}"><span class="hc-rag-label">${esc(i18n('lbl-gold'))}</span>` +
                    `<span class="hc-rag-mono" data-gold>${esc(i18n('inv-gold-value', g.held, g.total))}</span></span>`;
            }
            this._els.top.innerHTML = html;
        },
        
        // ---- The list ----
        
        /** @private The list, on the right (Maynard, 12-20: one, was two areas): your
            rows, then the hex's (viewing only, none: there are no hexes), each's element
            data-side 'a' or 'b' (as their rows' data-pick: see _list); made again (see
            hc.Grid's setRows), scrolled as it was, its headings showing how it's sorted. */
        _renderAreas: function() {
            const self = this, grid = self._grid,
                side = (rows, s) => rows.map(row => ({...row, attrs:{...row.attrs, 'data-side':s}})),
                rows = [...side(self._areaItems(), 'a'), ...side(self._opts.viewOnly ? [] : self._areaHexItems(), 'b')];
            self._fitGrid();
            // (A row's cells, or across them all: what's opened under a row, a note, a part's
            // title)
            grid.setRows(rows, (spec, width) => spec.html != null ?
                new GridWideRow(grid, {width, html:spec.html, domClass:'hc-rag-wide ' + (spec.cls ?? ''), domAttrs:spec.attrs}) :
                new InvRow(grid, {width, cells:spec.cells, domClass:spec.cls, domAttrs:spec.attrs}));
            grid.showSort(self._sort);
            // (Where what's dragged could go isn't outlined in the list: Maynard, 12-19, it
            // didn't help; the doll's boxes and the hexes are, see _paint)
        },
        
        /** @private The list as big as its area (see index.html), its rows as wide as
            what's beside its scrollbar (see hc.Grid's fitScrollbar). */
        _fitGrid: function() {
            const el = this._els.area, grid = this._grid;
            grid.setWidth(el.clientWidth);
            grid.setHeight(el.clientHeight);
            grid.fitScrollbar();
        },
        
        /** @private The lists sorted by the column id (see sortRows): ascending, or the
            other way if they're sorted that way already (Maynard, 12-16: kept till the page
            is reloaded). */
        _sortBy: function(id) {
            const sort = this._sort;
            this._sort = {id, ascending:sort?.id === id ? !sort.ascending : true};
            this.refresh();
        },
        
        /** @private All the piece carries (Maynard, 12-16: as the list the Inventory was,
            what's equipped first; Maynard, 12-19, no title over it), its rows (see _list),
            what's selected of it lit up and opened; what's dropped on any of them taken, or
            bought from a shop (see RagdollControl's carryPlan). At their foot, what it
            carries in all (Maynard, 12-20: was its headings; see _totalsRow), how many
            things, their weight and volume against its limits, and its Action, where what's
            being done could end with it (Put away, Take, Treat yourself: Maynard, 12-19, see
            _endBtn). */
        _areaItems: function() {
            const snap = this._snap, piece = snap.holders.get('piece');
            return piece ? [...this._list(piece.items.map(id => snap.items.get(id)), {
                key:'holder:piece', gold:true, pick:'a', chosen:this._selA?.item
            }), this._totalsRow(piece.totals ?? {}, 'holder:piece', this._endBtn('holder:piece'))] : [];
        },
        
        /** @private What's on the hex that's selected, its rows (Maynard, 12-20: after
            yours, in one list, see _renderAreas), its parts one after another (as the
            Inventory dialog's sections were, Maynard, 12-16): its ground, its cell's row
            first (Maynard, 12-19: see _cellRow; 12-20, "Ground (east)", in place of the
            ground's title, a container's, with ▸ / ▾, what lies there under it; what's to
            drink there said under it), a chest or a shop, a piece of yours, each titled
            (its buttons at its right: see _headActs); then what's in it, and at its foot,
            in all (see _totalsRow); what's selected of it lit up. Things dragged onto a
            part go where its key says (see _dropAt). */
        _areaHexItems: function() {
            const {_snap:snap} = this,
                hex = snap.hexes.find(h => h.dir === this._hexSel),
                // (Its cell, a thing itself: Maynard, 12-19, the first row of its ground's
                // list; or of a list of its own, where there's none)
                cell = hex ? snap.cells.get(hex.dir) : null,
                // (What's there to Use, a row too: Maynard, 12-19, see _useRow)
                use = hex ? snap.uses.get(hex.dir) : null,
                rows = [],
                // (Across the columns, things dropped on it going where key says)
                wide = (html, key = null) => rows.push({html, attrs:{'data-in':key}}),
                title = (text, acts = '', key = null) => wide(`<div class="hc-rag-sech"><h3>${esc(text)}</h3>${acts}</div>`, key);
            if (!hex) return rows;
            // (Nothing to get at there, or put there: why; its cell under that, if it can be
            // poured onto, an altar's or a shut door's)
            if (!hex.sections.length && !hex.reach) {
                wide(note(hex.wall ? 'rag-hex-wall' : hex.blocked ? ['rag-hex-blocked', hex.blocked] : 'rag-hex-out'));
            }
            // (What's there to Use, in no list: "Door (east) · shut"; then its cell, where
            // nothing can be put: its row alone, "Ground (north-west)")
            if (use && !use.section) rows.push(...this._useRow(use));
            if (cell && !cell.section) rows.push(...this._cellRow(cell));
            for (const ref of hex.sections) {
                const h = snap.holders.get(ref), src = h.source,
                    // (Its ground, its cell's row its title, Maynard, 12-20, what's there under
                    // it, shut or not)
                    ground = cell?.section === ref, open = !ground || !this._groundShut.has(cell.key), depth = ground ? 1 : 0,
                    lead = use?.section === ref ? this._useRow(use, depth) : [],
                    // (A shop's: what's yours dropped there sold, Maynard, 12-19)
                    key = h.shop ? 'holder:' + ref : !h.place ? null :
                        ref.startsWith('fixture:') || h.party ? 'holder:' + ref : 'hex:' + hex.dir,
                    // (A chest's, a shop's, a piece of yours': Put into…, Sell…, Give…, and
                    // where what's being put could go: Maynard, 12-19)
                    head = h.shop || ref.startsWith('fixture:') || h.party ? this._headActs('holder:' + ref) : '';
                if (ground) {
                    rows.push(...this._cellRow(cell, {open}).map(row => ({...row, attrs:{'data-in':key, ...row.attrs}})));
                    if (!open) continue;
                } else {
                    title(h.title, head, key);
                }
                if (src) wide(note(src.note), key);
                if (!h.open) {
                    // (A chest's own row over it, to open it: Maynard, 12-19)
                    rows.push(...this._list([], {empty:null, lead, depth}));
                    wide(note(h.note ?? 'inv-shut'));
                    continue;
                }
                // (Below: its liquid can be reached, and what floats there, not what's on its
                // bottom: see Flasks.reachesLiquid)
                if (h.note) wide(note(src && h.note === 'inv-below' ? 'inv-below-liquid' : h.note, key), key);
                // (Nor anything there, but what's there to Use: a ladder, its foot below, its top in
                // reach, Maynard, 1-1)
                if (h.note ? h.items.length || lead.length : h.place !== false || h.items.length || lead.length) {
                    // (Nothing said to be there under what's to drink where nothing can be
                    // put, a font's; nor under its cell's row, Maynard, 12-20, which says
                    // whether anything's there, as a container's does)
                    rows.push(...this._list(h.items.map(id => snap.items.get(id)), {
                        key, gold:!!h.gold, empty:!ground && ((!src && !lead.length) || h.items.length) ? 'inv-nothing' : null,
                        pick:'b', chosen:this._selB?.item, lead, depth
                    }));
                    if (h.totals && h.items.length) rows.push(this._totalsRow(h.totals, key));
                }
            }
            return rows;
        },
        
        /** @private What's in a part of the list (Maynard, 12-20: at its foot, see
            _areaItems, _areaHexItems), in all (totals: {count, weight, volume}), a row:
            how many things, under Item, their weight and their volume under theirs; action,
            its Action (markup: your own's, see _endBtn). Things dropped on it go where key
            says. */
        _totalsRow: function(totals, key, action = '') {
            return {
                cls:'hc-rag-ltot', attrs:{'data-in':key},
                cells:{
                    name:`<span class="hc-rag-label">${esc(i18n('rag-total'))}</span>${totals.count ? SEP + mono(totals.count) : ''}`,
                    weight:mono(totals.weight ?? ''), volume:mono(totals.volume ?? ''), action
                }
            };
        },
        
        /** @private What's on the hex that's selected that can be selected: each thing's
            info, as its lists show them (see _areaHexItems), the first first. */
        _hexRows: function() {
            const snap = this._snap, hex = snap.hexes.find(h => h.dir === this._hexSel), out = [],
                add = list => {
                    for (const info of sortRows(list, this._sort)) {
                        out.push(info);
                        add(this._within(info));
                    }
                };
            for (const ref of hex?.sections ?? []) {
                const h = snap.holders.get(ref);
                if (h.open) add(h.items.map(id => snap.items.get(id)).filter(Boolean));
            }
            return out;
        },
        
        /** @private What's in the thing info is (see RagdollControl's infoOf), each's
            info, in its order. */
        _within: function(info) {
            return (info.rows ?? []).map(r => this._snap.items.get(r.id)).filter(Boolean);
        },
        
        /** @private The ids of what the thing id is in (Maynard, 12-16: lit up, it
            selected), nearest first. */
        _ancestors: function(id) {
            const out = [];
            for (let x = this._snap.items.get(id); typeof x?.parent === 'number'; x = this._snap.items.get(x.parent)) {
                out.push(x.parent);
            }
            return out;
        },
        
        /** @private The ids of what's in the thing id, at any depth (as its rows are: see
            RagdollControl's infoOf, contents). */
        _descendants: function(id) {
            const items = this._snap.items, out = [];
            for (const x of items.get(id)?.contents ?? []) {
                if (!items.has(x)) continue;
                out.push(x, ...this._descendants(x));
            }
            return out;
        },
        
        /** @private A list of things (infos, as InventoryControl's rows: see RagdollControl's
            infoOf), its rows in a grid (Maynard, 12-20: see _renderAreas), as the list the
            Inventory was (Maynard, 12-16): a row for each thing (see _row), sorted as its
            headings say (Item, Weight, Volume: see sortRows), and what's in each expanded
            one under it, indented; or if there's nothing, empty (an I18N key), saying so.
            Things dragged onto it go into what key names, if anything (see RagdollControl's
            planFor, and _dropAt); gold: whether the names are in your pieces' color.
            Clicking a row selects it, as pick ('a', yours, see _selA; 'b', the hex's, see
            _selB) says; the thing chosen (its id) is lit up (Maynard, 12-16: as what's
            selected is on the doll) and opened under its row (see _card: Maynard, 12-19,
            what can be done with it right there), what it's in fainter, and what's in it,
            if it's open, a little. Its last column, Action (Maynard, 12-19), has a button
            on each thing that could be the end what's being done lacks (see _endBtn).
            lead: rows before the rest (what's there to Use: see _useRow); depth, how deep
            its things are (Maynard, 12-20: a hex's ground's, under its row). Each row is {cls (its
            classes), attrs (its element's attributes), cells (each column's markup, by its
            id)}, or across them all, {cls, attrs, html} (see _renderAreas). */
        _list: function(infos, {key = null, gold = false, empty = 'inv-nothing', pick = null, chosen = null, lead = [], depth = 0} = {}) {
            const sort = this._sort,
                up = new Set(chosen != null ? this._ancestors(chosen) : []),
                rows = [...lead],
                n = {i:lead.filter(row => row.cells).length},
                add = (list, depth, inside) => {
                    for (const info of sortRows(list, sort)) {
                        const lit = info.id === chosen ? 'sel' : up.has(info.id) ? 'up' : inside ? 'in' : '';
                        rows.push(this._row(info, depth, n.i++, gold, pick, lit));
                        if (lit === 'sel') rows.push(this._card(info, depth));
                        if (info.container && info.expanded) add(this._within(info), depth + 1, inside || info.id === chosen);
                    }
                };
            add(infos, depth, false);
            if (!infos.length && empty) rows.push({html:`<div class="hc-rag-lnote">${esc(i18n(empty))}</div>`});
            // (Each, dropped onto, as the list is, if it's not a place itself)
            return rows.map(row => ({...row, attrs:{'data-in':key, ...row.attrs}}));
        },
        
        /** @private A list's row for the thing info is, depth deep, the nth (for its shade),
            as the list the Inventory was: its name (▸ / ▾ to show or hide what's in it, if it
            holds things; its icon, its type: Maynard, 12-16, there's no Type column; the
            count of what's in it, of the most; in your pieces' color with gold, else red
            if it's short of what it requires), its weight and volume. (Its buttons are its
            card's: Maynard, 12-16.) Clicked, it's selected, as pick says (see _list), lit
            ('sel', 'up' or 'in'), if it's that or in it. Dragged, it moves (see
            _pointerMove); if it's a container, things dragged onto it go in it; if it's a
            liquid, in what holds it (Maynard, 12-20: so one dragged onto another of its kind
            joins it). */
        _row: function(info, depth, n, gold, pick, lit) {
            const {id} = info,
                tip = [info.misfit ?? (info.durability != null && info.durability < pkg.durability.WHOLE ?
                    i18n('tip-durability', info.label, info.durability, pkg.durability.WHOLE) : cap(info.label)),
                info.description].filter(Boolean).join(' — '),
                toggle = info.container ? `<button type="button" class="hc-Btn underline hc-rag-tog" data-toggle="${id}"` +
                    ` aria-expanded="${!!info.expanded}" title="${esc(i18n(info.expanded ? 'tip-collapse' : 'tip-expand', info.label))}">` +
                    icon(info.expanded ? 'chevron-down' : 'chevron-right') + '</button>' : '<span class="hc-rag-nog"></span>',
                num = (text, title) => `<span${title ? ` title="${esc(title)}"` : ''}>${esc(text)}</span>`;
            return {
                cls:`hc-rag-lrow${n % 2 ? ' alt' : ''}${lit ? ' ' + lit : ''}`,
                attrs:{
                    'data-item':id, 'data-pick':pick, tabindex:pick ? 0 : null, 'aria-current':pick && lit === 'sel' ? 'true' : null,
                    // (A stack too, to put more of its kind with: Maynard, 12-20; a liquid, what
                    // holds it, Maynard, 12-20)
                    'data-drop':info.stores || info.stackable ? 'item:' + id :
                        info.isLiquid && typeof info.parent === 'number' ? 'item:' + info.parent : null
                },
                cells:{
                    name:`<span class="hc-rag-indent" style="width:${depth * INDENT}px"></span>${toggle}` +
                        `<span class="label${gold ? ' gold' : info.misfit ? ' bad' : ''}" title="${esc(tip)}">` +
                        `${itemIcon(info.icon, info.type)}${esc(info.label)}</span>` +
                        (info.count != null ? `<span class="count">${SEP}${esc(info.count)}</span>` : ''),
                    weight:num(info.weightText, info.weightTip), volume:num(info.volumeText, info.volumeTip),
                    action:this._endBtn('item:' + id)
                }
            };
        },
        
        /** @private A hex's cell as a row (cell: see RagdollControl's describe, cells;
            Maynard, 12-19): its ground, to pour onto, and what lies there or a font there
            holds, to take from ("Stream (east) · water", how much of it; else "Ground
            (east)": Maynard, 12-20, which way it is in it, its title), first in its hex's
            rows. With its ground's things (open, whether they're shown: see
            _groundShut), a container's (Maynard, 12-20), ▸ / ▾ showing or hiding them,
            under it (see _areaHexItems). Clicked, it's selected, opened (see _cellCard); its
            Action as a thing's. */
        _cellRow: function(cell, {open = null} = {}) {
            const lit = this._selB?.cell === cell.key,
                toggle = open == null ? '<span class="hc-rag-nog"></span>' :
                    `<button type="button" class="hc-Btn underline hc-rag-tog" data-toggle="${esc(cell.key)}" aria-expanded="${open}"` +
                    ` title="${esc(i18n(open ? 'tip-collapse' : 'tip-expand', cell.label.toLowerCase()))}">` +
                    icon(open ? 'chevron-down' : 'chevron-right') + '</button>';
            return [{
                cls:`hc-rag-lrow cell${lit ? ' sel' : ''}`,
                attrs:{'data-pick':'b', 'data-cell':cell.key, tabindex:0, 'aria-current':lit ? 'true' : null},
                cells:{
                    name:toggle +
                        `<span class="label" title="${esc(cap(cell.where))}">${itemIcon(cell.liquid ? 'droplet' : 'granules', i18n('inv-ground-name'))}` +
                        `${esc(cell.title)}</span>${cell.liquid ? `<span class="count">${SEP}${esc(cell.liquid)}</span>` : ''}`,
                    volume:esc(cell.volumeText),
                    action:this._endBtn(cell.key) || this._endBtn('hex:' + cell.dir)
                }
            }, ...lit ? [this._cellCard(cell)] : []];
        },
        
        /** @private What's there to Use on a hex (use: see RagdollControl's describe, uses;
            Maynard, 12-19) as a row: a door, a chest, a mushroom patch, a teleporter, its
            icon and name, its state after it ("Wooden door (shut, locked)": the name kept
            whole as it's cut short, not crowded out), depth deep (Maynard, 12-20: on a
            hex's ground, under its row); in no list (Maynard, 12-22: a door, a font, an
            altar), as a cell's row is, which way it is too: "Font (east) · holy water",
            how much of it. Clicked, it's selected, opened (see _useCard); its Action as a
            thing's, to pour onto or fill from. */
        _useRow: function(use, depth = 0) {
            const lit = this._selB?.use === use.key, alone = !use.section;
            return [{
                cls:`hc-rag-lrow use${lit ? ' sel' : ''}`,
                attrs:{'data-pick':'b', 'data-use':use.key, tabindex:0, 'aria-current':lit ? 'true' : null},
                cells:{
                    name:`<span class="hc-rag-indent" style="width:${depth * INDENT}px"></span><span class="hc-rag-nog"></span>` +
                        `<span class="label" title="${esc(cap(use.where))}">${itemIcon(use.icon, use.label)}` +
                        `${esc(alone ? use.title : use.state ? i18n('rag-use-row', use.label, use.state) : use.label)}</span>` +
                        (alone && use.state ? `<span class="count">${SEP}${esc(use.state)}</span>` : ''),
                    volume:esc(use.volumeText),
                    action:this._endBtn(use.key)
                }
            }, ...lit ? [this._useCard(use, depth)] : []];
        },
        
        /** @private What's there to Use, opened under its row (see _useRow), it selected:
            what can be done to it now, each at once (see RagdollControl's uses: Open,
            Close, Bar, Pick Lock, Harvest, Turn on), as the board's Use does; then what can
            be begun with it (Maynard, 12-22: Drink, Fill from…, Pour onto…, an altar's
            Pray…: see _startBtns); else that there's nothing just now. */
        _useCard: function(use, depth = 0) {
            return card({'data-card-use':use.key}, depth, this._startBtns(use.key, true) || note('rag-use-none'));
        },
        
        /** @private What can be begun with the thing or place key names (see
            RagdollControl's verbs, starts), as a card's buttons are, lit while it's being
            done, in a row; with usesFirst, what Use does there first. A chest's Take All,
            before them (Maynard, 12-27). */
        _startBtns: function(key, usesFirst = false) {
            const d = this._doing, starts = this._opts.viewOnly ? [] : this._opts.verbs.starts(key),
                // (And what Use does there, at once: Rouse, a piece of yours': Maynard, 12-19)
                uses = this._opts.viewOnly ? [] : this._opts.uses.of(key),
                begin = starts.map(x => this._btn('verb', null, x.tip, x.problem,
                    {verb:x.verb, role:x.role, key:x.key}, x.label, !!d && d.verb === x.verb && d[x.role] === x.key)),
                use = uses.map(x => this._btn('use', null, x.tip, '', {key, name:x.name}, x.label)),
                {takeAll} = (key.startsWith('holder:') && !this._opts.viewOnly && this._snap.holders.get(key.slice(7))) || {},
                all = takeAll ? [this._btn('takeAll', null, takeAll.tip, takeAll.problem, {ref:takeAll.ref})] : [],
                row = usesFirst ? [...all, ...use, ...begin] : [...all, ...begin, ...use];
            return row.length ? buttonRow(row) : '';
        },
        
        /** @private A section's heading's buttons, for the place key names (Maynard,
            12-19: a chest's Put into…, a shop's Sell…, a piece of yours' Give…; see
            _startBtns), or, if what's being put could go there, its end's (see _endBtn),
            in their place, at its right, over the Action column. */
        _headActs: function(key) {
            const acts = this._endBtn(key) || this._startBtns(key);
            return acts ? `<span class="hc-rag-hacts">${acts}</span>` : '';
        },
        
        /** @private A hex's cell, opened under its row (see _cellRow), it selected: what
            can be begun with it (see RagdollControl's verbs, starts: Fill from…, Soak in…,
            Drink, Pour onto…, Wring onto…). */
        _cellCard: function(cell) {
            const d = this._doing;
            return card({'data-card-cell':cell.key}, 0,
                buttonRow(this._opts.verbs.starts(cell.key).map(x => this._btn('verb', null, x.tip, x.problem,
                    {verb:x.verb, role:x.role, key:x.key}, x.label, !!d && d.verb === x.verb && d[x.role] === x.key))));
        },
        
        /** @private Scrolls the list (its rows) to what: the thing id's row, opened (see
            _card), and what's in it, if it's open (Maynard, 12-16: clicked on the doll, see
            _click); or 'hex', the hex's rows (Maynard, 12-20: a hex selected, its ground
            opened, after yours in the list), if they aren't in view, as little as it can,
            the first first. */
        _revealIn: function(what) {
            const rows = this._grid.content.getIDE(), hex = what === 'hex',
                row = rows.querySelector(hex ? '[data-side="b"]' : `.hc-rag-lrow[data-item="${what}"]`);
            if (!row) return;
            const last = hex ? [...rows.querySelectorAll('[data-side="b"]')].at(-1) :
                    [...rows.querySelectorAll(`.hc-rag-lrow.in[data-side="${row.dataset.side}"]`)].at(-1) ??
                    rows.querySelector(`.hc-rag-card[data-card="${what}"]`) ?? row,
                a = rows.getBoundingClientRect(), r = row.getBoundingClientRect(),
                bottom = last.getBoundingClientRect().bottom,
                top = a.top, end = a.top + rows.clientHeight;
            if (r.top < top) {
                rows.scrollTop -= top - r.top;
            } else if (bottom > end) {
                rows.scrollTop += Math.min(bottom - end, r.top - top);
            }
        },
        
        /** @private The thing info's actions (see InventoryControl's rows): {take (Equip or
            Unequip, or Hold or Put away: Maynard, 12-15; with nowhere to put it away, the
            pack and the hands full, Drop in its place, if it has no Drop of its own; else
            Take), uses ([Turn off or Turn on (a lamp's), Buy, Sell, Eat or Drink, what's done
            with it to something else (Pour…, Fill…, Soak…, Wring out…, Drink: Maynard, 12-19,
            see _startVerb), Repair]), drop, gives (Give to…, each of your pieces next to it),
            move (Maynard, 12-15: then where it goes, as dragging it there), collect
            ([Auto-collect, or for each kind it's out of and goes on collecting, that: Maynard,
            12-26])}, each {action, tip, problem, data, text, on}, or null. */
        _actionsOf: function(info) {
            const {tips} = this._opts, {id, label, stack, actions:a} = info,
                one = (action, tip, problem, data = {}, text = i18n('btn-' + action)) => ({action, tip, problem, data, text}),
                out = {take:null, uses:[], drop:null, move:null, gives:[], collect:[], crafts:[]};
            if (a.equip != null) {
                const action = info.holdOnly ? (info.equipped ? 'stow' : 'hold') : info.equipped ? 'unequip' : 'equip';
                if ((action === 'unequip' || action === 'stow') && a.equip === i18n('inv-why-room') && info.mine) {
                    if (a.drop == null) {
                        const r = this._opts.target(id, 'hex:-1');
                        out.take = one('dropTo', r?.text ?? '', r?.ok ? '' : r?.text ?? a.equip, {to:'hex:-1'}, i18n('btn-drop'));
                    }
                } else {
                    out.take = one(action, tips[action](label, id), a.equip);
                }
            } else if (a.take != null) {
                out.take = one('take', tips.take(label, stack, id), a.take);
            }
            // (All that's in a corpse, or a sack that isn't yours: Maynard, 12-27)
            if (a.takeAll != null) out.uses.push(one('takeAll', tips.takeAll(label), a.takeAll, {ref:id}));
            // (What it can be fashioned into: Maynard, 12-27, see Crafts.js)
            // (More than a few, one button that opens a list of them under the rest: see _card)
            const crafts = info.crafts().map(craft => ({
                ...one('craft', tips.craft(craft.id, id), craft.problem, {ref:craft.id}, i18n(craft.refines ? 'btn-rag-refine' : craft.tans ? 'btn-rag-tan' : 'btn-rag-craft', craft.name)),
                short:cap(craft.short), needs:i18n('rag-craft-needs', craft.needs, craft.chance)
            }));
            if (crafts.length > CRAFTS_SHOWN) {
                const on = this._making === info.kind;
                out.uses.push({...one('make', i18n('tip-rag-make'), ''), on});
                out.crafts = on ? crafts : [];
            } else {
                out.uses.push(...crafts);
            }
            // (A lamp's: Maynard, 12-26)
            if (a.lamp != null) {
                const action = info.item.off ? 'lampOn' : 'lampOff';
                out.uses.push(one(action, tips[action](pkg.items.get(info.kind).name), a.lamp));
            }
            for (const [action, problem] of [['buy', a.buy], ['sell', a.sell]]) {
                if (problem != null) {
                    out.uses.push(one(action, tips[action](label, info.price, stack), problem, {},
                        i18n('btn-' + action + '-price', info.price)));
                }
            }
            // (What's done with it to something else, or with something else to it, or to
            // the piece itself, Eat and Drink: Maynard, 12-19, see RagdollControl's verbs;
            // lit while it's being done)
            // (Put…, Maynard, 12-19, where Move… was, last; Put into…, a container's, with
            // the rest)
            const d = this._doing, key = 'item:' + id;
            for (const x of this._opts.verbs.starts(key)) {
                const btn = {
                    ...one('verb', x.tip, x.problem, {verb:x.verb, role:x.role, key:x.key}, x.label),
                    on:!!d && d.verb === x.verb && d[x.role] === x.key
                };
                if (x.verb === 'put' && x.role === 'src') {
                    out.move = btn;
                } else {
                    out.uses.push(btn);
                }
            }
            // (What Use does to it, at once: Butcher, a corpse's: Maynard, 12-19)
            for (const x of this._opts.viewOnly ? [] : this._opts.uses.of(key)) {
                out.uses.push(one('use', x.tip, '', {key, name:x.name}, x.label));
            }
            if (a.repair != null) out.uses.push(one('repair', tips.repair(label, id), a.repair));
            if (a.drop != null) out.drop = one('drop', tips.drop(label, stack), a.drop);
            // (To each of your pieces next to it: Maynard, 12-26)
            out.gives = this._opts.viewOnly ? [] :
                this._opts.gives(id).map(x => one('giveTo', x.tip, x.problem, {to:x.key}, x.label));
            if (a.collect != null) {
                out.collect.push({
                    ...one('collect', tips.collect(id, info.autocollect), a.collect, {},
                        i18n(info.autocollect ? 'btn-rag-collect-on' : 'btn-rag-collect')),
                    on:!!info.autocollect
                });
            }
            for (const {id:kind, name} of a.uncollect != null ? info.collects : []) {
                out.collect.push({
                    ...one('uncollect', tips.uncollect(label, name), a.uncollect, {ref:kind}, i18n('btn-rag-uncollect', name)),
                    on:true
                });
            }
            return out;
        },
        
        /** @private What's selected (info: see RagdollControl's infoOf), opened under its
            row, depth deep (Maynard, 12-19: what can be done with it right there, not
            somewhere else): its actions (see _actionsOf: Maynard, 12-16, all of them, the
            rows having none; as the list's were, underlined, between separators, those
            that had icons with them, Auto-collect and Put… lit while they're on, and what's
            being done with it); then what it's like; what it holds, and its durability,
            whatever it is (Maynard, 12-19); what it's short of, if it's short (why its name
            is red). Its name, where it is, its weight and volume are its row's. */
        _card: function(info, depth = 0) {
            const {id} = info,
                // (Viewing only, nothing to do with it)
                acts = this._opts.viewOnly ? null : this._actionsOf(info),
                facts = [info.liquidText ? i18n('rag-holds', info.liquidText) : null,
                    info.resists ? i18n('rag-resists', info.resists) : null,
                    info.hideResists ? i18n('rag-hide-resists', info.hideResists) : null,
                    info.gear || null,
                    info.durability != null ? cap(i18n('rag-durability', info.durability, pkg.durability.WHOLE)) : null,
                    info.burns != null ? i18n('rag-burns', info.burns) : null, info.cooks];
            return card({'data-card':id}, depth,
                (acts ? buttonRow([acts.take, ...acts.uses, acts.drop, ...acts.gives, ...acts.collect, acts.move].filter(Boolean)
                    .map(x => this._btn(x.action, id, x.tip, x.problem, x.data, x.text, !!x.on))) : '') +
                (acts?.crafts.length ? `<div class="hc-rag-makes">${acts.crafts.map(x => `<div>${this._btn(x.action, id, x.tip, x.problem, x.data, x.short)}` +
                    `<span>${esc(x.needs)}</span></div>`).join('')}</div>` : '') +
                (info.description ? `<p>${esc(info.description)}</p>` : '') +
                (facts.some(Boolean) ? `<p class="hc-rag-note">${esc(facts.filter(Boolean).join(' · '))}</p>` : '') +
                (info.misfit ? `<p class="bad">${esc(info.misfit)}</p>` : ''));
        },
        
        /** @private An action's button (action: as onAction's; 'verb', to begin doing
            data.verb with the thing data.key names as its data.role end; 'dropTo', to drop
            it on a target, data.to, and 'giveTo', a piece of yours; 'move', Move), for the thing
            id, with tip, or problem if it can't be done (then it's disabled), and text (else
            the action's label): underlined, as the list's were (Maynard, 12-16), its icon
            first, if it has one (see ICONS), and lit if on. */
        _btn: function(action, id, tip, problem, data = {}, text = i18n('btn-' + action), on = false) {
            const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join(''),
                // (Put…, Move…'s icon: Maynard, 12-19)
                ico = ICONS[action] ?? (data.verb === 'put' && data.role === 'src' ? ICONS.move : null);
            return `<button type="button" class="hc-Btn underline hc-rag-ubtn${problem ? ' disabled' : ''}${on ? ' lit' : ''}"` +
                ` data-act="${esc(action)}"${id != null ? ` data-id="${id}"` : ''}${attrs} title="${esc(problem || tip)}"` +
                `${problem ? ' aria-disabled="true"' : ''}${on ? ' aria-pressed="true"' : ''}>` +
                `${ico ? icon(ico) : ''}${esc(text)}</button>`;
        }
    });
})(hc);
