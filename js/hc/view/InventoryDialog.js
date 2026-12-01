(pkg => {
    'use strict';

    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}, View, Text, SpacedLayout} = M,

        {
            WideView, Btn, UnderlineBtn, IconBtn, ICON_CANCEL, ICON_SEPARATOR, wrapInStyledSpan,
            theme:{
                padding, rowHeight,
                colorText, colorTextMuted, colorSuccess, colorAccent, colorError,
                fontSizeSmall, fontSizeMedium, fontSizeLarge, fontFamilyMono
            }
        } = pkg,

        PANEL_WIDTH = 760,
        GRID_WIDTH = PANEL_WIDTH - 2 * padding,
        ROW_HEIGHT = rowHeight - 6,
        
        shiftDown = () => M.global.keys.isShiftKeyDown(),
        CELL_PAD = 4,          // a cell's text, from its edges
        INDENT = 16,           // each level deeper, in what holds it
        TOGGLE_WIDTH = 18,     // a container's ▸ / ▾ (chevrons, about as heavy as a letter)
        TOGGLE_SIZE = 16,
        ICON_SIZE = 14,        // the action buttons' icons, and a sorted column's chevron
        ICON_BTN_WIDTH = 22,
        LOAD_BAR_WIDTH = 240,
        LOAD_BAR_HEIGHT = 8,
        MOVING_X = 420,        // a Transfer's words, right of the load bar's

        /*  Each section's columns, left to right: id, width (the least, for name, which
            takes what's left), and whether it sorts (sort). The rest hold buttons, with no
            heading but the section's own actions:
                use       Eat or Drink, Fill (something that holds fluids), and Ready (to
                          throw: what can be thrown), from its
                          left, between separators; for a stream or pool, Drink; Here, in a
                          Transfer
                take      Take, or Equip or Unequip for what can be (icons)
                drop      Drop (an icon)
                transfer  Transfer (an icon)
                collect   Auto-collect (an icon, bright while on: see Collect.js) */
        COLUMNS = [
            {id:'type', width:100, sort:true},
            {id:'name', width:150, flex:1, sort:true},
            {id:'weight', width:120, sort:true},
            {id:'volume', width:120, sort:true},
            {id:'use', width:112},
            {id:'take', width:28},
            {id:'drop', width:28},
            {id:'transfer', width:28},
            {id:'collect', width:28}
        ],
        // Each action's icon, for those shown as one
        ICONS = {
            take:'hand-grab', equip:'shield-plus', unequip:'shield-minus', drop:'arrow-down-to-line',
            transfer:'arrow-right-left', collect:'magnet'
        },
        NUMERIC = new Set(['weight', 'volume']),
        NUMBER = {textAlign:'right', fontSize:fontSizeSmall, textColor:colorTextMuted, fontFamily:fontFamilyMono},

        /*  How two rows (siblings: in the same holder) sort by column id, ascending (see
            describe's rows). */
        BY = {
            type:(a, b) => a.rank - b.rank,
            name:(a, b) => a.name.localeCompare(b.name),
            weight:(a, b) => a.weight - b.weight,
            volume:(a, b) => a.volume - b.volume
        },

        /*  rows sorted by sort ({id, ascending}: a column's) or, if it's null, as they are
            (see Items.inventoryOrder), what's equipped first either way, then as they
            were. */
        sortRows = (rows, sort) => {
            if (!sort) return rows;
            const dir = sort.ascending ? 1 : -1, by = BY[sort.id];
            return rows.map((row, index) => ({row, index}))
                .sort((a, b) => (b.row.equipped - a.row.equipped) || dir * by(a.row, b.row) || a.index - b.index)
                .map(({row}) => row);
        },

        /*  An icon from img/icons/ by name, in view, drawn in its text colour (see IconBtn). */
        icon = (view, name, attrs) => {
            const ids = new View(view, {width:ICON_SIZE, height:ICON_SIZE, ...attrs}).getIDS();
            ids.pointerEvents = 'none';
            ids.backgroundColor = 'currentColor';
            ids.mask = ids.webkitMask = 'url(./img/icons/' + name + '.svg) center / contain no-repeat';
        },

        /*  The load bar, in row (the top one): what the piece carries, of the most it can
            (load: {value, max, text, marks, textColor}: see App.encumbranceShown), in the
            info panel's load colour, with marks at marks (fractions of it). */
        loadBar = (row, load) => {
            // (The bar just after its label, as wide as its words are)
            const label = new Text(row, {
                    x:padding, y:3, text:i18n('inv-load'), fontSize:fontSizeMedium, textColor:colorTextMuted
                }),
                barX = label.x + label.width + padding,
                track = new View(row, {
                    x:barX, y:(ROW_HEIGHT - LOAD_BAR_HEIGHT) / 2, width:LOAD_BAR_WIDTH,
                    height:LOAD_BAR_HEIGHT, bgColor:'var(--grid)', roundedCorners:2
                });
            new View(track, {
                height:LOAD_BAR_HEIGHT, roundedCorners:2, bgColor:'var(--encumbrance-bar)',
                width:LOAD_BAR_WIDTH * Math.min(1, Math.max(0, load.max > 0 ? load.value / load.max : 1))
            });
            for (const m of load.marks) {
                new View(track, {
                    x:Math.round(LOAD_BAR_WIDTH * m) - 0.5, width:1, height:LOAD_BAR_HEIGHT, bgColor:'var(--bg)'
                });
            }
            const text = new Text(row, {
                x:barX + LOAD_BAR_WIDTH + padding, y:3, text:load.text,
                fontSize:fontSizeMedium, fontFamily:fontFamilyMono, textColor:load.textColor ?? colorText
            });
            text.getIDE().dataset.load = '';
            return row;
        },

        /*  An action's button, centred in cell (or, with layout, placed by cell's layout):
            action names it (its label is "btn-" + action), with tip as its tooltip, or
            problem if it can't be done (then it's disabled); with an icon in ICONS, that in
            place of its label (which names it for screen readers). Its element has
            data-action, and data-item or data-holder (what it's for). */
        actionBtn = (cell, action, tip, problem, onClick, data, layout = false) => {
            const iconName = ICONS[action],
                attrs = {
                    ...layout ? {} : {align:'center'}, valign:'middle', disabled:!!problem, tooltip:problem || tip
                },
                mixins = [{doActivated:onClick}],
                btn = iconName ?
                    new IconBtn(cell, {
                        ...attrs, icon:iconName, iconSize:ICON_SIZE, label:i18n('btn-' + action),
                        width:ICON_BTN_WIDTH, height:ROW_HEIGHT - 2
                    }, mixins) :
                    new UnderlineBtn(cell, {...attrs, fontSize:fontSizeMedium, text:i18n('btn-' + action)}, mixins);
            Object.assign(btn.getIDE().dataset, {action, ...data});
            return btn;
        },

        /*  The ▸ / ▾ at x in view that shows or hides what's in a container (what, in
            words), as it's expanded or not; onToggle on a click. data as actionBtn's. */
        toggleBtn = (view, x, what, expanded, onToggle, data) => {
            const tooltip = i18n(expanded ? 'tip-collapse' : 'tip-expand', what),
                btn = new IconBtn(view, {
                    x, width:TOGGLE_WIDTH, height:TOGGLE_WIDTH, valign:'middle', iconSize:TOGGLE_SIZE,
                    icon:expanded ? 'chevron-down' : 'chevron-right', label:tooltip, tooltip
                }, [{doActivated:onToggle}]);
            Object.assign(btn.getIDE().dataset, {action:'toggle', ...data});
            btn.getIDE().setAttribute('aria-expanded', String(expanded));
            return btn;
        },

        /*  A cell (or a column's heading) whose text fills what's left of it after its x,
            less reserve (room for a sorted heading's chevron, which a number's cell keeps too,
            to line up under it); its chevron (at its right) and cover (a heading's sort
            button) follow its width. */
        Fitted = new JS.Module('Fitted', {
            setWidth: function(v) {
                this.callSuper(v);
                this.fit();
            },

            fit: function() {
                const {text, chevron, cover, width, reserve = 0} = this;
                if (text) text.setWidth(Math.max(0, width - text.x - CELL_PAD - reserve));
                chevron?.setX(width - ICON_SIZE - 2);
                cover?.setWidth(width);
            },

            /*  Its text, at x: html (text is markup), with attrs (see Text); reserve as
                above. */
            addText: function(x, html, attrs, reserve = 0) {
                this.reserve = reserve;
                const text = this.text = new Text(this, {
                    x, valign:'middle', text:html, fontSize:fontSizeMedium, textColor:colorText, ...attrs
                });
                text.enableEllipsis();
                this.fit();
                return text;
            }
        }),

        Cell = new JSClass('Cell', View, {include:[Fitted]}),

        /*  A column's heading, in a section's grid (see COLUMNS): with onSort, a button
            (cover) over it all that sorts by it, its chevron showing which way, if it's
            sorted (sortState). It can't be resized. */
        ColHdr = new JSClass('ColHdr', View, {
            include: [M.GridColHdr, Fitted],

            initNode: function(parent, attrs) {
                const self = this,
                    {onSort, sortTip} = attrs;
                delete attrs.onSort;
                delete attrs.sortTip;
                attrs.height = ROW_HEIGHT;
                attrs.resizerCursor = 'default';

                self.callSuper(parent, attrs);

                self.resizer.setVisible(false);
                if (onSort) {
                    const cover = self.cover = new Btn(self, {buttonType:'plain', text:'', tooltip:sortTip}, [
                        {doActivated:onSort}
                    ]);
                    cover.setHeight(ROW_HEIGHT);
                    cover.getIDS().borderRadius = '0';
                    cover.getIDE().setAttribute('aria-label', sortTip);
                    cover.getIDE().dataset.sort = self.columnId;
                    if (self.sortState !== 'none') {
                        const chevron = self.chevron = new View(self, {
                            valign:'middle', width:ICON_SIZE, height:ICON_SIZE
                        });
                        chevron.getIDS().pointerEvents = 'none';
                        icon(chevron, self.sortState === 'ascending' ? 'chevron-up' : 'chevron-down');
                    }
                }
                self.fit();
            },

            setLast: function(v) {
                this.callSuper(v);
                this.resizer?.setVisible(false);
            }
        }),

        /*  A row of a section's grid: a cell for each column (see COLUMNS), by its id. */
        ItemRow = new JSClass('ItemRow', View, {
            include: [M.GridRow],

            initNode: function(parent, attrs) {
                attrs.height = ROW_HEIGHT;
                this.callSuper(parent, attrs);
                // (Lighter while the pointer's over it, its buttons too: a CSS :hover, which
                // the buttons' mouse events stopping where they are doesn't get in the way of;
                // see index.html)
                this.addDomClass('hc-inv-row');
                for (const {id} of COLUMNS) this.addRef(id, new Cell(this, {height:ROW_HEIGHT}));
            }
        });

    /*  What one of your pieces carries, what's on the ground under it, and what's in the
        containers (fixtures: chests, tables) on its cell or next to it, a grid for each
        (a section), with what it holds against what it can in its headings. What's in each
        thing is below it, indented, shown with its ▸ (and hidden again with its ▾). The
        Type, Item, Weight and Volume headings sort every section's rows, what's equipped
        staying first and what's in a thing staying under it. Each thing can be taken
        (into what the piece carries: Take), dropped (onto the ground: Drop), or put in
        another holder (Transfer: then each place it could go has a Here button), each for
        action points (see Items.js). It stays open when the turn ends. */
    pkg.InventoryDialog = new JSClass('InventoryDialog', pkg.AckDialog, {
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            const self = this;
            attrs.sizingStrategy = 'fit';
            attrs.tallWidth = PANEL_WIDTH;
            attrs.cancelable = true;
            attrs.leftItemCfgs = [{klass:UnderlineBtn, attrs:{
                name:'sheetBtn', text:i18n('btn-sheet'), tooltip:i18n('tip-to-sheet'), fontSize:fontSizeLarge,
                valign:'middle'
            }, mixins:[{doActivated:() => self._opts?.onSheet?.()}]}];

            self.callSuper(parent, attrs);

            self.getFooterView().ackBtn.setText(ICON_CANCEL + ' ' + i18n('btn-close'));

            const container = self._container = new WideView(self.getContentView());
            new SpacedLayout(container, {
                axis:'y', inset:padding, spacing:padding, outset:padding, collapseParent:true
            });

            // How the rows are sorted: {id, ascending}, a column's, or null, as they come (it
            // stays so till the page is reloaded).
            self._sort = null;
        },


        // Methods /////////////////////////////////////////////////////////////
        /*  Shows it. opts:
                title
                describe()  what to show: [{ref, title, totals, open, expanded, rows}], a
                    section for each holder (ref: what names it: see Items.reachHolder;
                    totals: {count, weight, volume}, what it holds, in
                    words, against what it can; open: whether what's in it can be got at;
                    expanded: whether what's in it shows, or null if it always does; gold:
                    whether its rows' names are in your pieces' colour, what they carry;
                    group: whether it's a group of holders, each a row (your pieces next to
                    the piece: no Here of its own), its rows [{id, label, name, type, rank, weight, volume,
                    weightText, volumeText, weightTip, volumeTip, eased, count, container,
                    expanded, equipped, autocollect, misfit, fluid, actions, rows}] (misfit: why
                    what's equipped is short of what it requires, shown in red; label: what to show; name:
                    what it sorts by; type: its category, in words, and rank, where that
                    comes; weight and volume: numbers, what it counts for, and what to show
                    (for a container, what's in it against its limits), with tooltips (or
                    ''); eased: whether it's equipped, counting for less (shown green);
                    count: a container's count against its limit, in words, or null; rows:
                    what's in it, likewise; actions: {take,
                    drop, transfer, equip, consume, fill, ready, collect}, each why it can't be
                    done, '' if it can, if it's offered: equip is Equip, or Unequip for
                    what's equipped; consume Eat, or Drink for a fluid), in the order to
                    show them unsorted (see Items.inventoryOrder). A section for a stream
                    or pool (something to drink from, not to put things in) has drink (why
                    it can't be drunk from, or '') and note (what to say in place of its
                    rows: an I18N key).
                onSheet()   switches to the piece's character sheet (Character, on the
                    left of the footer)
                onEndTurn()  ends the turn (Space), the dialog staying open
                load()      what the piece carries, for the load bar at the top (see
                    loadBar), or null for none
                onToggle(ref)  shows or hides what's in the holder ref names (see
                    Items.toggleExpanded)
                tips        {take, drop, transfer, equip, unequip, ready, collect, eat, drink,
                    drinkFrom, fill}: each action's tooltip, of what it's for in words (and
                    its id, or for drinkFrom the source's ref)
                hereProblem(id, ref)  why item id can't go in the holder ref names
                quantity(action, id, ref)  for take, drop or transfer (to holder ref):
                    {count, fits, label}, how many of item id there are, how many of them
                    can go, and what it is in words; or null (see move)
                onAction(action, id, ref, count)  does an action (take, drop, transfer,
                    equip, unequip, eat, drink, fill or drinkFrom): to item id (to holder
                    ref, for transfer; no more than count of it, if given), or for
                    drinkFrom, to ref */
        show: function(opts) {
            this.callSuper();
            this._opts = opts;
            this._moving = null;
            this.setTitle(opts.title);
            this.getContentView().getIDE().scrollTop = 0;
            this.refresh();
        },

        /*  Sorts by column id: ascending, or the other way if it's sorted that way already. */
        sortBy: function(id) {
            const sort = this._sort;
            this._sort = {id, ascending:sort?.id === id ? !sort.ascending : true};
            this.refresh();
        },

        /*  Brings it up to date, scrolled where it was (after an action, say). */
        refresh: function() {
            const self = this,
                scroller = self.getContentView().getIDE(),
                scrollTop = scroller.scrollTop,
                {describe, tips, hereProblem, onAction, onToggle, quantity} = self._opts,
                moving = self._moving,
                sort = self._sort,
                container = self._container,
                toggle = ref => {
                    onToggle(ref);
                    self.refresh();
                },
                act = (action, id, ref) => () => {
                    self._moving = null;
                    onAction(action, id, ref);
                },
                // Taking, dropping or transferring item id (to the holder ref names): of a
                // stack, as many as you choose (see QuantityDialog), or with Shift (here, or
                // on Transfer), all that fit
                move = (action, id, ref) => () => {
                    const all = shiftDown() || !!self._moving?.all,
                        q = quantity(action, id, ref);
                    self._moving = null;
                    if (all || !q || q.fits <= 1) {
                        onAction(action, id, ref);
                    } else {
                        self._quantityDialog ??= new pkg.QuantityDialog(self.parent);
                        self._quantityDialog.show({
                            title:i18n('dlg-qty-' + action),
                            text:i18n(q.fits < q.count ? 'qty-text-fits' : 'qty-text', q.label, q.count, q.fits),
                            max:q.fits,
                            onConfirm:count => onAction(action, id, ref, count),
                            returnFocus:self
                        });
                        self.refresh(); // (a Transfer's over)
                    }
                },
                // In a Transfer, a Here button for the holder ref names, in group (see useGroup)
                here = (group, ref, data) => actionBtn(
                    group, 'here', i18n('tip-here', moving.label), hereProblem(moving.id, ref),
                    move('transfer', moving.id, ref), data, true
                ),
                note = (box, key) => new Text(box, {
                    x:padding + CELL_PAD, text:i18n(key), fontSize:fontSizeMedium, textColor:colorTextMuted
                }),
                mono = text => wrapInStyledSpan(text, colorTextMuted, fontFamilyMono, fontSizeSmall),
                // The use column's buttons' place in cell: from its left, side by side
                useGroup = cell => {
                    const group = new View(cell, {x:CELL_PAD, valign:'middle'});
                    new SpacedLayout(group, {axis:'x', collapseParent:true});
                    return group;
                },
                // A row for row, depth deep in the section's holder, in grid, the index-th
                // (gold: whether its name is in your pieces' colour, what one of them carries)
                addRow = (grid, row, depth, index, gold) => {
                    const view = new ItemRow(grid, {bgColor:index % 2 ? 'var(--inv-row-alt)' : 'var(--inv-row)'}),
                        cell = id => view.getRef(id),
                        item = {item:row.id},
                        x = CELL_PAD + depth * INDENT,
                        {take, drop, transfer, equip, consume, fill, ready, collect} = row.actions;
                    cell('type').addText(CELL_PAD, row.type, {textColor:colorTextMuted});
                    if (row.container) toggleBtn(cell('name'), x, row.label, row.expanded, () => toggle(row.id), item);
                    // (A container's count, of the most it holds, after it)
                    const label = cell('name').addText(
                        x + TOGGLE_WIDTH,
                        '<span>' + row.label + '</span>' + (row.count != null ? ICON_SEPARATOR + mono(row.count) : ''),
                        gold ? {textColor:colorAccent} : row.misfit ? {textColor:colorError} : undefined
                    ).getIDE();
                    label.dataset.label = '';
                    label.title = row.misfit ?? row.label;
                    // (What's equipped, what it counts for, in green)
                    for (const id of NUMERIC) {
                        const text = cell(id).addText(
                            CELL_PAD, row[id + 'Text'], row.eased ? {...NUMBER, textColor:colorSuccess} : NUMBER,
                            ICON_SIZE
                        ).getIDE();
                        if (row[id + 'Tip']) text.title = row[id + 'Tip'];
                    }
                    if (moving) {
                        if (row.container && row.id !== moving.id) here(useGroup(cell('use')), row.id, item);
                        return;
                    }
                    // Equip or Unequip if it can be (Take would only say to unequip what's worn
                    // first), else Take
                    if (equip != null) {
                        const action = row.equipped ? 'unequip' : 'equip';
                        actionBtn(
                            cell('take'), action, tips[action](row.label, row.id), equip, act(action, row.id), item
                        );
                    } else if (take != null) {
                        actionBtn(
                            cell('take'), 'take', tips.take(row.label, row.stack), take, move('take', row.id), item
                        );
                    }
                    // Eat or Drink, and Fill
                    const uses = [];
                    if (consume != null) {
                        const action = row.fluid ? 'drink' : 'eat';
                        uses.push([action, tips[action](row.label, row.id), consume, act(action, row.id)]);
                    }
                    if (fill != null) uses.push(['fill', tips.fill(row.label), fill, act('fill', row.id)]);
                    if (ready != null) uses.push(['ready', tips.ready(row.label, row.id), ready, act('ready', row.id)]);
                    if (uses.length) {
                        const group = useGroup(cell('use'));
                        uses.forEach(([action, tip, problem, onClick], i) => {
                            if (i) {
                                new Text(group, {
                                    valign:'middle', text:ICON_SEPARATOR, fontSize:fontSizeMedium,
                                    textColor:colorTextMuted
                                });
                            }
                            actionBtn(group, action, tip, problem, onClick, item, true);
                        });
                    }
                    if (drop != null) {
                        actionBtn(
                            cell('drop'), 'drop', tips.drop(row.label, row.stack), drop, move('drop', row.id), item
                        );
                    }
                    if (transfer != null) {
                        actionBtn(cell('transfer'), 'transfer', tips.transfer(row.label, row.stack), transfer, () => {
                            // (With Shift, all that fit goes, wherever it goes: see move.)
                            self._moving = {id:row.id, label:row.name, all:shiftDown()};
                            self.refresh();
                        }, item);
                    }
                    if (collect != null) {
                        actionBtn(
                            cell('collect'), 'collect', tips.collect(row.id, row.autocollect), collect,
                            act('collect', row.id), item
                        ).addDomClass(row.autocollect ? 'collecting' : 'not-collecting');
                    }
                },
                // The rows for rows, depth deep, sorted, and what's in each expanded one under it,
                // counting them in count ({n}: for their shades)
                addRows = (grid, rows, depth, count, gold) => {
                    for (const row of sortRows(rows, sort)) {
                        addRow(grid, row, depth, count.n++, gold);
                        if (row.container && row.expanded) addRows(grid, row.rows, depth + 1, count, gold);
                    }
                },
                // A section: its title (with a ▸ / ▾, if it has one), and its grid: its headings
                // (its totals, and its own actions) and rows
                addSection = section => {
                    const data = {holder:section.ref},
                        box = new WideView(container),
                        titleRow = new WideView(box, {height:ROW_HEIGHT}),
                        hasToggle = section.expanded != null;
                    new SpacedLayout(box, {axis:'y', spacing:2, collapseParent:true});
                    if (hasToggle) {
                        toggleBtn(titleRow, padding, section.title, section.expanded, () => toggle(section.ref), data);
                    }
                    new M.PlainText(titleRow, {
                        x:padding + (hasToggle ? TOGGLE_WIDTH + 2 : 0), valign:'middle', text:section.title,
                        fontSize:fontSizeMedium, textColor:colorText, fontWeight:'bold'
                    });
                    const grid = new M.Grid(box, {
                            x:padding, width:GRID_WIDTH, sizeHeightToRows:true, overflow:'hidden',
                            bgColor:'transparent', rowSpacing:0, columnSpacing:0
                        }),
                        hdrs = {},
                        totals = section.totals;
                    grid.header.setBgColor('var(--inv-head)');
                    for (const {id, width, flex = 0, sort:sortable = false} of COLUMNS) {
                        hdrs[id] = new ColHdr(grid, {
                            columnId:id, minValue:width, maxValue:flex ? GRID_WIDTH : width, value:width, flex,
                            resizable:flex > 0, sortable,
                            sortState:sort?.id === id ? (sort.ascending ? 'ascending' : 'descending') : 'none',
                            ...sortable ? {
                                onSort:() => self.sortBy(id), sortTip:i18n('tip-inv-sort', i18n('inv-col-' + id))
                            } : {}
                        });
                    }
                    hdrs.type.addText(CELL_PAD, i18n('inv-col-type'), {textColor:colorTextMuted}, ICON_SIZE);
                    hdrs.name.addText(
                        CELL_PAD, i18n('inv-col-name') + (totals ? ICON_SEPARATOR + mono(totals.count) : ''),
                        {textColor:colorTextMuted}, ICON_SIZE
                    );
                    if (totals) for (const id of NUMERIC) hdrs[id].addText(CELL_PAD, totals[id], NUMBER, ICON_SIZE);
                    // (Their texts let clicks through to the sort buttons under them.)
                    for (const {id} of COLUMNS) {
                        const text = hdrs[id].text;
                        if (text) text.getIDS().pointerEvents = 'none';
                    }
                    if (moving) {
                        // (A stream isn't somewhere to put anything.)
                        if (section.drink == null && !section.group) here(useGroup(hdrs.use), section.ref, data);
                    } else if (section.drink != null) {
                        actionBtn(
                            useGroup(hdrs.use), 'drink', tips.drinkFrom(section.title, section.ref), section.drink,
                            act('drinkFrom', null, section.ref), data, true
                        );
                    }
                    if (section.open && section.expanded !== false) {
                        addRows(grid, section.rows, 0, {n:0}, !!section.gold);
                    }
                    grid.setLocked(false);
                    if (!section.open) {
                        note(box, 'inv-shut');
                    } else if (section.expanded !== false && !section.rows.length) {
                        note(box, section.note ?? 'inv-nothing');
                    }
                };
            container.destroyAllSubviews();
            const load = self._opts.load?.();
            // The top row: the load bar, and in a Transfer, what's moving and Cancel (beside it,
            // so nothing below moves)
            const top = new WideView(container, {height:ROW_HEIGHT});
            if (load) loadBar(top, load);
            if (moving) {
                new Text(top, {
                    x:MOVING_X, valign:'middle', width:GRID_WIDTH - MOVING_X - 64,
                    text:i18n('inv-moving', moving.label),
                    fontSize:fontSizeMedium, textColor:colorText, fontWeight:'bold'
                }).enableEllipsis();
                const cancel = new UnderlineBtn(top, {
                    align:'right', alignOffset:padding, valign:'middle', fontSize:fontSizeMedium,
                    text:i18n('btn-cancel'), tooltip:i18n('tip-cancel-transfer')
                }, [{doActivated:() => {
                    self._moving = null;
                    self.refresh();
                }}]);
                cancel.getIDE().dataset.action = 'cancel';
            }
            for (const section of describe()) addSection(section);
            self.setContentHeightToFit(container.height);
            scroller.scrollTop = scrollTop;
        },

        /*  Esc (or ×) in a Transfer leaves it (then closes). */
        doClose: function() {
            if (this._moving) {
                this._moving = null;
                this.refresh();
            } else {
                this.callSuper();
            }
        },

        /*  I, which opens it, closes it too (a Transfer and all); H switches to the
            character sheet (as Character does); Space ends the turn (no button takes it: see
            Btn). */
        _keyDownCapture: function(event) {
            const code = M.KeyObservable.getCodeFromEvent(event);
            let retval;
            if (code === 'KeyI') {
                this._moving = null;
                this.doClose();
                retval = false;
            } else if (code === 'KeyH' && this._opts?.onSheet) {
                this._moving = null;
                this._opts.onSheet();
                retval = false;
            } else if (code === M.global.keys.CODE_SPACE) {
                event.value.preventDefault();
                this._opts?.onEndTurn?.();
                retval = false;
            } else {
                retval = this.callSuper(event);
            }
            return retval;
        }
    });
})(hc);
