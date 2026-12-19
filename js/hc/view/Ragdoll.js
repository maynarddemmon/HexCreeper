(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}} = M,
        
        {
            ICON_SEPARATOR:SEP,
            Grid, GridRowView, GridWideRow,
            theme:{padding}
        } = pkg,
        {ROW_HEIGHT, CELL_PAD, ICON_SIZE} = Grid,
        
        INDENT = 16, // a list's rows, each level deeper in what holds them
        CARD_IN = 26, // what's selected, opened under its row, as far in as its name (see _card)
        SPRING = 500, // a shut container's row held over this long, dragging, opens (see _springOpen)
        
        // The sentence over the areas (see _renderSay, _showSay; index.html's .hc-rag-say):
        // as high as what it says, at least SAY_LINES of its lines (each SAY_LINE), SAY_GAP
        // over the areas (as far as they're apart); it opens and closes over SLIDE ms
        // (Maynard, 12-19: about half a second, the areas giving it room as it does)
        SAY_LINE = 22,
        SAY_LINES = 2,
        SAY_GAP = 12,
        SLIDE = 500,
        
        // The doll's boxes, in px before it's scaled to fit (see _fit): each B across (what's
        // in it GLYPH_IN in from its edge), GAP apart, a region's PAD in from its sides and
        // NAME_H down from its top, each box's name under it, TAG_H, the region's bottom
        // just under that (Maynard, 12-18: the parts tight round their boxes, not named);
        // regions REGION_GAP apart, in a row and between rows (Maynard, 12-16: solid and
        // square, what's in one a px in from its edge, 2 px apart; parts twice that apart;
        // the boxes 36 px, so the Inventory fits a smaller window)
        GLYPH_IN = 1,
        B = 34 + 2 * GLYPH_IN,
        GAP = 2,
        PAD = 4,
        NAME_H = 4,
        TAG_H = 14,
        REGION_H = NAME_H + B + TAG_H,
        REGION_GAP = 2 * GAP,
        ROW_PITCH = REGION_H + REGION_GAP,
        // The canvas, at least (Maynard, 12-18: 368 px, as wide as a humanoid's hands' row
        // with no belt, their four boxes either side of the waist's one; a belt's two to hang
        // things from make it wider, 444; Maynard, 12-20, no edge round the doll)
        MIN_W = 2 * (2 * PAD + 3 * B + 2 * GAP) + (2 * PAD + 3 * B + 2 * GAP) + 2 * REGION_GAP,
        HEX_R = 33,      // a hex's radius, the seven below the doll (Maynard, 12-16: a tenth bigger, side by side)
        HEX_GAP = 8,    // between the doll and them
        LABEL_GAP = 4,   // between a hex and which way it is, at its side (Maynard, 12-19)
        DIM = 0.6,       // how much a hex that can't be got at is covered over
        MIN_SCALE = 0.55,
        // The dialog, at most, and its areas, at least, before the doll's scaled down
        // (Maynard, 12-16: 350 px narrower, for smaller windows; to be narrower yet)
        MAX_WIDTH = 900,
        RIGHT_MIN = 340,
        DRAG_START = 6,   // px the pointer moves before a press is a drag
        
        // Each action's icon, for those that have one (Maynard, 12-16: as the Inventory
        // dialog's were, before its name on its card)
        ICONS = {
            take:'hand-grab', equip:'shield-plus', unequip:'shield-minus', hold:'hand-fist', stow:'pack',
            drop:'arrow-down-to-line', dropTo:'arrow-down-to-line', move:'arrow-right-left', collect:'magnet'
        },
        
        /*  How two rows (siblings: in the same holder) sort by column id, ascending. */
        BY = {
            name:(a, b) => a.name.localeCompare(b.name),
            weight:(a, b) => a.weight - b.weight,
            volume:(a, b) => a.volume - b.volume
        },
        
        /*  rows (infos) sorted by sort ({id, ascending}: a column's) or, if it's null, as
            they are (see Items.inventoryOrder), what's equipped first either way, then as
            they were. */
        sortRows = (rows, sort) => {
            if (!BY[sort?.id]) return rows;
            const dir = sort.ascending ? 1 : -1, by = BY[sort.id];
            return rows.map((row, index) => ({row, index}))
                .sort((a, b) => (b.row.equipped - a.row.equipped) || dir * by(a.row, b.row) || a.index - b.index)
                .map(({row}) => row);
        },
        
        // The list's columns (Maynard, 12-20: a grid's, as the character sheet's skills
        // are, see hc.Grid), left to right: Item, as wide as there's room for; Weight;
        // Volume; Action (Maynard, 12-19: see _endBtn), but viewing only. Each but Action
        // sorts it (see sortRows). cls is its cells' class (see index.html)
        COLUMNS = [
            {id:'name', width:120, flex:1, cls:'name'},
            {id:'weight', width:98, cls:'num'},
            {id:'volume', width:90, cls:'num'},
            {id:'action', width:92, cls:'act'}
        ],
        // A box lit up (selected, or what's selected is in what's in it: Maynard, 12-16),
        // its fill round what's in it FRAME_IN wide (Maynard, 12-20: 1 px, as the opened
        // row's frame is; was 3); what it's in, UP of the accent (fainter, as the character
        // sheet's skills are, and its row)
        FRAME_IN = 1,
        UP = 0.6,
        
        // The hexes round the piece's own, by direction (as Grid.js's: 0 north-east, then
        // clockwise), as [dx, dy] in radii: pointy-topped
        HEX_AT = [[0, 0], ...[[0.5, -1.5], [1, 0], [0.5, 1.5], [-0.5, 1.5], [-1, 0], [-0.5, -1.5]]
            .map(([dx, dy]) => [dx * Math.sqrt(3), dy])],
        
        stillMotion = globalThis.matchMedia?.('(prefers-reduced-motion: reduce)'),
        
        esc = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c])),
        cap = text => String(text ?? '').replace(/^./, c => c.toUpperCase()),
        
        /*  An item's icon (Maynard, 12-16: name, an SVG in ICON_DIR, see
            Items.inventoryIcon), in HTML, in the text's color, before its name in a list
            (title, its type, as its tooltip). */
        itemIcon = (name, title) => `<i class="hc-item-icon" style="--icon:url('${pkg.ICON_DIR}${name}.svg')" title="${esc(title)}"></i>`,
        
        /*  An icon (a Lucide SVG's name: see Btn.js, IconBtn), in HTML: drawn in the text's
            color. */
        icon = name => `<i class="hc-rag-icon" style="--icon:url('${pkg.ICON_DIR}${name}.svg')"></i>`,
        
        /*  Buttons (each HTML), in a row, as the list's were (Maynard, 12-16): between
            separators. */
        buttonRow = buttons => `<div class="hc-rag-acts">${buttons.join(`<span class="sep">${SEP}</span>`)}</div>`,
        
        /*  A note (an I18N key, or [key, ...its values]) in HTML, things dragged onto it
            going into what key names, if anything (see RagdollControl's planFor). */
        note = (text, key = null) => `<p class="hc-rag-note"${key ? ` data-drop="${esc(key)}"` : ''}>` +
            `${esc(Array.isArray(text) ? i18n(...text) : i18n(text))}</p>`,
        
        mono = text => `<span class="hc-rag-mono">${esc(text)}</span>`,
        
        /*  What's selected, opened under its row (see Ragdoll's _card), as a row of its
            list across its columns (Maynard, 12-20: see _renderAreas): its element's
            attributes attrs, html in it, as far in as the name of what's depth deep. */
        card = (attrs, depth, html) => ({
            cls:'hc-rag-card', attrs, html:`<div class="hc-rag-cardin" style="padding-left:${CARD_IN + depth * INDENT}px">${html}</div>`
        }),
        
        /*  A color (#rgb or #rrggbb) as [r, g, b], or null. */
        rgbOf = color => {
            const hex = /^#([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(color ?? '')?.[1];
            return !hex ? null : hex.length === 3 ? [...hex].map(c => parseInt(c + c, 16)) :
                [0, 2, 4].map(i => parseInt(hex.slice(i, i + 2), 16));
        },
        
        /*  Whether text drawn over color (#rgb or #rrggbb) should be dark. */
        isLight = color => {
            const n = rgbOf(color);
            return !!n && 0.299 * n[0] + 0.587 * n[1] + 0.114 * n[2] > 150;
        },
        
        /*  share of color a over color b (each #rgb or #rrggbb), as an rgb() color; or a,
            if either isn't one. */
        mixOf = (a, b, share) => {
            const x = rgbOf(a), y = rgbOf(b);
            return x && y ? `rgb(${x.map((v, i) => Math.round(v * share + y[i] * (1 - share))).join(', ')})` : a;
        },
        
        // Icons' pictures, by name, and drawn in a color at a size (see iconPicture)
        ICON_PICTURES = new Map(),
        ICON_TINTS = new Map(),
        
        /*  Icon name's picture (Maynard, 12-16: an SVG in ICON_DIR, see
            Items.inventoryIcon), in color, px across (the canvas's own pixels): drawn
            from its SVG once at that, then kept; null till it's loaded (when then is
            called), or if it can't be. */
        iconPicture = (name, color, px, then) => {
            let img = ICON_PICTURES.get(name);
            if (!img) {
                img = new Image();
                img.src = pkg.ICON_DIR + name + '.svg';
                ICON_PICTURES.set(name, img);
            }
            if (!img.complete) {
                img.addEventListener('load', then, {once:true});
                return null;
            }
            if (!img.naturalWidth) return null;
            const key = name + '|' + color + '|' + px;
            let pic = ICON_TINTS.get(key);
            if (!pic) {
                pic = Object.assign(document.createElement('canvas'), {width:px, height:px});
                const c = pic.getContext('2d');
                c.drawImage(img, 0, 0, px, px);
                c.globalCompositeOperation = 'source-in';
                c.fillStyle = color;
                c.fillRect(0, 0, px, px);
                ICON_TINTS.set(key, pic);
            }
            return pic;
        },
        
        /*  An item's glyph (glyph: {color, icon, count}: see RagdollControl), in HTML: its
            color, its icon on it (Maynard, 12-16: see Items.inventoryIcon), and how many,
            if more than one; the thing id's, to drag, if given. */
        // A list's row (d: its dataset, see Ragdoll's _row, _cellRow, _useRow), as a
        // selector, to find it again once it's drawn again
        rowSelector = d => '.hc-rag-lrow' + ['item', 'cell', 'use'].filter(k => d[k] != null)
            .map(k => `[data-${k}="${CSS.escape(d[k])}"]`).join(''),
        // The groups of what the sentence's [something] menu offers (Maynard, 12-19: see
        // Ragdoll's _openMenu), by what their keys start with, in order
        MENU_GROUPS = [['you', ['holder:piece']], ['slot', ['slot:']], ['item', ['item:']], ['holder', ['holder:']],
            ['hex', ['hex:', 'cell:']]],
        
        glyphHtml = glyph => `<span class="hc-rag-glyph${isLight(glyph.color) ? ' light' : ''}"` +
            ` style="--c:${esc(glyph.color ?? 'var(--item)')}"><i style="--icon:url('${pkg.ICON_DIR}${esc(glyph.icon)}.svg')"></i>` +
            `${glyph.count ? `<b>${glyph.count}</b>` : ''}</span>`,
        
        /*  A row of a list (see Ragdoll's _row, _cellRow, _useRow, _totalsRow): a cell for
            each column (see COLUMNS), cells[its id] its markup. */
        InvRow = new JSClass('InvRow', GridRowView, {
            initNode: function(parent, attrs) {
                const {cells} = attrs;
                delete attrs.cells;
                
                this.callSuper(parent, attrs);
                
                for (const {id, cls} of COLUMNS) {
                    const cell = this.cell(id, new M.View(this, {height:ROW_HEIGHT}));
                    cell.addDomClass(cls);
                    cell.getIDE().innerHTML = cells[id] ?? '';
                }
            }
        }),
        
        /*  Where everything on the doll goes (doll: see RagdollControl's dollOf): {regions
            (each with x, y, w, h, inset (its boxes', from its left), and list: its boxes,
            with what's added to them, in order), rects (a box's ref → {x, y, w, h, ...the
            box, tag: its name, under it}), w (the canvas's width), h (its height), hexX, hexY
            (where the middle hex goes)}. A box what's worn adds goes just after the box its
            item is in (Maynard, 12-15: a belt's two to hang things from, a robe's brooch);
            the regions beside it make room. A region is just round its boxes (Maynard,
            12-18: PAD each side, NAME_H over them, their names under them; the parts aren't
            named). Each row's regions are centered: the middle one, or the gap in the
            middle; but the doll's own (what floats by it) is at the left edge (Maynard,
            12-16). */
        layoutDoll = doll => {
            const regions = doll.regions.map(r => ({...r, list:[...r.boxes]})),
                home = new Map();
            for (const r of regions) for (const b of r.list) home.set(b.ref, r);
            for (const b of doll.added) {
                const r = home.get(b.anchor);
                if (!r) continue;
                let i = r.list.findIndex(x => x.ref === b.anchor) + 1;
                while (i < r.list.length && r.list[i].anchor === b.anchor) i++;
                r.list.splice(i, 0, {...b, added:true});
                home.set(b.ref, r);
            }
            const rows = new Map();
            for (const r of regions) {
                if (!rows.has(r.row)) rows.set(r.row, []);
                rows.get(r.row).push(r);
                const boxes = r.list.length * B + (r.list.length - 1) * GAP;
                r.w = 2 * PAD + boxes;
                r.inset = (r.w - boxes) / 2;
                r.h = REGION_H;
            }
            // (Each row's places, an empty one none wide: see Dolls.js, layout)
            const places = new Map([...rows].map(([row, list]) => [row, Array.from({length:Math.max(...list.map(r => r.cols))},
                (_, i) => list.find(r => r.col === i) ?? {w:0})]));
            const widest = Math.max(0, ...[...places.values()].map(list =>
                list.reduce((n, r) => n + r.w, 0) + (list.length - 1) * REGION_GAP));
            const w = Math.max(MIN_W, widest), cx = w / 2, rects = new Map();
            let last = 0;
            for (const [row, list] of places) {
                const k = list.length, y = row * ROW_PITCH;
                last = Math.max(last, row);
                // (The middle place centered, or the gap between the middle two)
                const mid = Math.floor(k / 2);
                if (k % 2) {
                    list[mid].x = cx - list[mid].w / 2;
                } else {
                    list[mid].x = cx + REGION_GAP / 2;
                }
                for (let i = mid - 1; i >= 0; i--) list[i].x = list[i + 1].x - REGION_GAP - list[i].w;
                for (let i = mid + 1; i < k; i++) list[i].x = list[i - 1].x + list[i - 1].w + REGION_GAP;
                for (const r of rows.get(row)) {
                    // (The doll's own, what floats by it, at its left edge: Maynard, 12-16)
                    if (!r.path.includes('/')) r.x = 0;
                    r.y = y;
                    r.list.forEach((b, i) => rects.set(b.ref, {
                        // (Every box named: a part's only one for the part, "right arm",
                        // "waist", Maynard, 12-18, the parts not named)
                        ...b, tag:b.tag || r.label, x:r.x + r.inset + i * (B + GAP), y:y + NAME_H, w:B, h:B, region:r
                    }));
                }
            }
            // The seven hexes, under it (Maynard, 12-16: scrolled to, if the window's too short)
            const dollH = (last + 1) * ROW_PITCH - REGION_GAP + 8;
            return {
                regions, rects, w, h:dollH + HEX_GAP + 5 * HEX_R + 14, dollH, hexX:w / 2, hexY:dollH + HEX_GAP + 2.5 * HEX_R + 6
            };
        };
    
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
            self._room = {width:MAX_WIDTH, height:400};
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
                    (self._moving != null && !own ? self._dropAt(e.target) : null);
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
                hex          the hex to select at first (its dir: see RagdollControl's
                    hexesOf), if not the piece's own (Maynard, 12-16: a chest stepped into)
                load()       what the piece carries, for the load bar at the top
                    (see App.encumbranceShown), or null for none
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
            self._selB = null;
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
            if (self._ends && self._moving == null) {
                self._endFb = new Map();
                for (const [key, end] of self._ends.map) {
                    if (!end.ok) continue;
                    const info = key.startsWith('item:') ? snap.items.get(+key.slice(5)) : null,
                        at = info ? (info.mine ? info.at.find(ref => rects.has(ref)) : snap.holders.get(info.top)?.dir) :
                            snap.hexes.find(h => snap.cells.get(h.dir)?.key === key)?.dir;
                    if (at != null) self._endFb.set(typeof at === 'string' ? 'slot:' + at : 'hex:' + at, {ok:true});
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
        
        /** @private Opens the menu under the sentence's [something] or [somewhere] (btn;
            Maynard, 12-19): everything that could be the end it lacks, and only what could
            (see RagdollControl's verbs, ends), each said as the sentence would say it,
            grouped (MENU_GROUPS: you, worn and held, things, chests and shops and pieces,
            the ground), each once (a box's pack is the pack), wherever it is, shown in the
            lists or not. Pointed at, the sentence is
            as it would be; clicked, chosen. Esc, or a click anywhere else, closes it. With
            focus, its first item is focused (the arrows move through them). */
        _openMenu: function(btn, focus = false) {
            const self = this, d = self._doing, ends = self._ends, menu = self._menu;
            if (!d || !ends) return;
            const ok = [...ends.map].filter(([, end]) => end.ok).map(([key, end]) => {
                    const part = self._opts.verbs.say(d, key)?.parts.find(p => p.slot === ends.role);
                    return {key, text:part?.text || end.label};
                });
            let html = '';
            const said = new Set();
            for (const [group, starts] of MENU_GROUPS) {
                const items = ok.filter(x => starts.some(s => x.key.startsWith(s)) && !said.has(x.key) && !said.has(x.text));
                for (const x of items) said.add(x.key).add(x.text);
                if (!items.length) continue;
                html += `<div class="hc-rag-mgroup" role="presentation">${esc(i18n('rag-menu-' + group))}</div>` +
                    items.map(x => `<button type="button" class="hc-rag-mitem" role="menuitem" data-key="${esc(x.key)}">` +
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
            put somewhere, how many to be chosen (Maynard, 12-19: in the sentence, not a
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
        },
        
        /** @private The top row: the load bar (see App.encumbranceShown), and the gold, "held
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
            // (Nothing to get at there: why; its cell under that, if it can be poured onto,
            // a shut door's)
            if (!hex.sections.length) {
                wide(note(hex.wall ? 'rag-hex-wall' : hex.blocked ? ['rag-hex-blocked', hex.blocked] : 'rag-hex-out'));
            }
            // (Its cell, where nothing can be put: its row alone, "Ground (north-west)")
            if (cell && !cell.section) rows.push(...this._cellRow(cell));
            if (use && !use.section) {
                title(use.title);
                rows.push(...this._useRow(use));
            }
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
                } else if (h.note) {
                    wide(note(h.note, key), key);
                } else if (h.place !== false || h.items.length || lead.length) {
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
                if (h.open && !h.note) add(h.items.map(id => snap.items.get(id)).filter(Boolean));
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
            hex's ground, under its row). Clicked, it's selected, opened (see _useCard). */
        _useRow: function(use, depth = 0) {
            const lit = this._selB?.use === use.key;
            return [{
                cls:`hc-rag-lrow use${lit ? ' sel' : ''}`,
                attrs:{'data-pick':'b', 'data-use':use.key, tabindex:0, 'aria-current':lit ? 'true' : null},
                cells:{
                    name:`<span class="hc-rag-indent" style="width:${depth * INDENT}px"></span><span class="hc-rag-nog"></span>` +
                        `<span class="label" title="${esc(cap(use.where))}">${itemIcon(use.icon, use.label)}` +
                        `${esc(use.state ? i18n('rag-use-row', use.label, use.state) : use.label)}</span>`
                }
            }, ...lit ? [this._useCard(use, depth)] : []];
        },
        
        /** @private What's there to Use, opened under its row (see _useRow), it selected:
            what can be done to it now, each at once (see RagdollControl's uses: Open,
            Close, Bar, Pick Lock, Harvest, Turn on), as the board's Use does; else that
            there's nothing just now. */
        _useCard: function(use, depth = 0) {
            const acts = this._opts.uses.of(use.key);
            return card({'data-card-use':use.key}, depth,
                acts.length ? buttonRow(acts.map(x => this._btn('use', null, x.tip, '', {key:use.key, name:x.name}, x.label))) :
                    note('rag-use-none'));
        },
        
        /** @private What can be begun with the thing or place key names (see
            RagdollControl's verbs, starts), as a card's buttons are, lit while it's being
            done, in a row. */
        _startBtns: function(key) {
            const d = this._doing, starts = this._opts.viewOnly ? [] : this._opts.verbs.starts(key),
                // (And what Use does there, at once: Rouse, a piece of yours': Maynard, 12-19)
                uses = this._opts.viewOnly ? [] : this._opts.uses.of(key),
                row = buttonRow([...starts.map(x => this._btn('verb', null, x.tip, x.problem,
                    {verb:x.verb, role:x.role, key:x.key}, x.label, !!d && d.verb === x.verb && d[x.role] === x.key)),
                ...uses.map(x => this._btn('use', null, x.tip, '', {key, name:x.name}, x.label))]);
            return starts.length || uses.length ? row : '';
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
            Take), uses ([Buy, Sell, Eat or Drink, what's done with it to something else
            (Pour…, Fill…, Soak…, Wring out…, Drink: Maynard, 12-19, see _startVerb),
            Repair]), drop, move (Maynard, 12-15: then where it goes, as dragging it
            there), collect}, each {action, tip, problem, data, text, on}, or null. */
        _actionsOf: function(info) {
            const {tips} = this._opts, {id, label, stack, actions:a} = info,
                one = (action, tip, problem, data = {}, text = i18n('btn-' + action)) => ({action, tip, problem, data, text}),
                out = {take:null, uses:[], drop:null, move:null, collect:null};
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
                out.take = one('take', tips.take(label, stack), a.take);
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
            if (a.collect != null) {
                out.collect = one('collect', tips.collect(id, info.autocollect), a.collect, {},
                    i18n(info.autocollect ? 'btn-rag-collect-on' : 'btn-rag-collect'));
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
                on = x => x.action === 'collect' ? !!info.autocollect : !!x.on,
                facts = [info.liquidText ? i18n('rag-holds', info.liquidText) : null,
                    info.durability != null ? cap(i18n('rag-durability', info.durability, pkg.durability.WHOLE)) : null];
            return card({'data-card':id}, depth,
                (acts ? buttonRow([acts.take, ...acts.uses, acts.drop, acts.collect, acts.move].filter(Boolean)
                    .map(x => this._btn(x.action, id, x.tip, x.problem, x.data, x.text, on(x)))) : '') +
                (info.description ? `<p>${esc(info.description)}</p>` : '') +
                (facts.some(Boolean) ? `<p class="hc-rag-note">${esc(facts.filter(Boolean).join(' · '))}</p>` : '') +
                (info.misfit ? `<p class="bad">${esc(info.misfit)}</p>` : ''));
        },
        
        /** @private An action's button (action: as onAction's; 'verb', to begin doing
            data.verb with the thing data.key names as its data.role end; 'dropTo', to drop
            it on a target, data.to; 'move', Move), for the thing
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
        },
        
        // ---- The canvas ----
        
        /** @private Sizes it all to fit the window: the canvas scaled down to leave the
            areas room beside it, if it has to be (Maynard, 12-16: by the width alone, the
            doll as big as it can be; too high for the window, it scrolls), and the dialog as
            wide as it can be, to MAX_WIDTH, and as high (Maynard, 12-16: the areas a sixth, a
            third, a sixth and a third of that). Nothing done changes the doll's size, only
            the window (Maynard, 12-16: its width changing as it was used was disorienting;
            so what's over it, the top row, is as high whatever's in it). */
        _fit: function() {
            const lay = this._lay,
                // (Viewing only, no hexes under the doll)
                h = this._opts.viewOnly ? lay.dollH : lay.h,
                // (The room the sheet's page gives it: see fitTo)
                width = this._room.width,
                {left, stage, canvas:cv, hits} = this._els,
                room = Math.max(160, this._room.height - 2 * padding),
                scale = Math.max(MIN_SCALE, Math.min(1, (width - RIGHT_MIN - 3 * padding) / lay.w)),
                cw = Math.round(lay.w * scale), ch = Math.round(h * scale),
                above = left.offsetHeight - stage.offsetHeight;
            this._size = {w:lay.w, h, hexX:lay.hexX, hexY:lay.hexY, scale};
            cv.style.width = cw + 'px';
            cv.style.height = ch + 'px';
            hits.style.height = ch + 'px';
            // (What scrolls it as high as it is, or the room there is under the top row
            // (Maynard, 12-20: a myt View, sized so, see initNode); scrolling, its scrollbar
            // beside the canvas, not over it)
            this._stage.setHeight(Math.min(ch, Math.max(160, room - above)));
            this._stage.setWidth(cw);
            const bar = stage.offsetWidth - stage.clientWidth;
            this._stage.setWidth(cw + bar);
            left.style.width = cw + bar + 'px';
            // (The list, beside the rest, scrolling on its own, the sentence over it taking its
            // room from it: see index.html)
            const inner = Math.max(left.offsetHeight, room);
            this._els.right.style.height = inner + 'px';
            this._host.setHeight(inner + 2 * padding);
            // (The sentence as high as what it says at this width)
            if (this._els.say.classList.contains('on')) this._showSay(true);
        },
        
        /** @private Draws the doll and the hexes, and again each frame while anything's
            moving (see _disp). */
        _draw: function() {
            const self = this;
            cancelAnimationFrame(self._raf);
            const busy = self._paint();
            if (busy) self._raf = requestAnimationFrame(() => self._draw());
        },
        
        /** @private Paints a frame; returns whether anything's still on its way. */
        _paint: function() {
            const self = this,
                {_snap:snap, _lay:lay, _size:size, _ctx:ctx, _hover:hover, _disp:disp} = self,
                // (Where what's dragged or moved can go; else where what could be the end
                // what's being done lacks is: Maynard, 12-19, see refresh)
                fb = self._fb ?? self._endFb,
                cv = self._els.canvas,
                style = getComputedStyle(self._root),
                css = name => style.getPropertyValue(name).trim(),
                ink = css('--ink'), muted = css('--muted'), line = css('--rag-line'), boxBg = css('--rag-box'),
                // (The doll's parts, solid: Maynard, 12-16)
                part = css('--rag-part'),
                // (What's selected, on the doll and of the hexes, in the accent: Maynard, 12-16;
                // what it's in, fainter)
                panel = css('--dlg-bg'), selColor = css('--rag-sel'), upColor = mixOf(selColor, boxBg, UP),
                ok = css('--rag-ok'), warn = css('--rag-warn'), bad = css('--rag-bad'),
                font = getComputedStyle(document.body).fontFamily,
                dpr = globalThis.devicePixelRatio || 1,
                {w:W, h:H, scale} = size,
                pw = Math.round(W * scale * dpr), ph = Math.round(H * scale * dpr);
            if (cv.width !== pw || cv.height !== ph) {
                cv.width = pw;
                cv.height = ph;
            }
            ctx.setTransform(pw / W, 0, 0, ph / H, 0, 0);
            ctx.clearRect(0, 0, W, H);
            
            // Towards where everything belongs
            const want = new Map([...lay.regions.map(r => ['part:' + r.path, r]), ...lay.rects]),
                now = performance.now(), first = !disp.size,
                k = first || stillMotion?.matches ? 1 : 1 - Math.exp(-Math.min(64, now - (self._lastT ?? now) || 16) / 70);
            self._lastT = now;
            let busy = false;
            for (const [key, to] of want) {
                let d = disp.get(key);
                if (!d) disp.set(key, d = {x:to.x, y:to.y, w:to.w, h:to.h, a:first ? 1 : 0});
                d.to = to;
                d.live = true;
                for (const f of ['x', 'y', 'w', 'h']) {
                    d[f] += (to[f] - d[f]) * k;
                    if (Math.abs(to[f] - d[f]) < 0.4) {
                        d[f] = to[f];
                    } else {
                        busy = true;
                    }
                }
                d.a += (1 - d.a) * k;
                if (d.a > 0.97) {
                    d.a = 1;
                } else {
                    busy = true;
                }
            }
            for (const [key, d] of disp) {
                if (want.has(key)) continue;
                d.live = false;
                d.a -= d.a * k;
                if (d.a < 0.04) {
                    disp.delete(key);
                } else {
                    busy = true;
                }
            }
            
            const use = snap.doll.use,
                sel = self._selA,
                selRefs = new Set(sel?.item != null ? snap.items.get(sel.item)?.at ?? [] : sel?.box ? [sel.box] : []),
                // (What it's in, lit up too, fainter: Maynard, 12-16, as its row is)
                upRefs = new Set(sel?.item != null ? self._ancestors(sel.item).flatMap(id => snap.items.get(id)?.at ?? []) : []),
                // (Square, as its box is, GLYPH_IN in from its edge, its icon on it: Maynard,
                // 12-16; its letters till that's drawn. Its box lit up, the box's fill, frame,
                // round it, FRAME_IN wide, so it shows: Maynard, 12-16)
                glyph = (info, x, y, w, faint, frame = null) => {
                    const g = info.glyph, p = GLYPH_IN, q = frame ? FRAME_IN : p, alpha = ctx.globalAlpha;
                    ctx.save();
                    ctx.globalAlpha *= faint ? 0.5 : 1;
                    ctx.fillStyle = g.color ?? css('--item');
                    ctx.fillRect(x + p, y + p, w - 2 * p, w - 2 * p);
                    // (Wider than what's in it is in from the box's edge, a frame drawn over it)
                    if (frame && q > p) {
                        ctx.globalAlpha = alpha;
                        ctx.strokeStyle = frame;
                        ctx.lineWidth = q - p;
                        ctx.strokeRect(x + (p + q) / 2, y + (p + q) / 2, w - p - q, w - p - q);
                        ctx.globalAlpha *= faint ? 0.5 : 1;
                    }
                    if (info.misfit) {
                        ctx.strokeStyle = bad;
                        ctx.lineWidth = 2;
                        ctx.strokeRect(x + q, y + q, w - 2 * q, w - 2 * q);
                    }
                    const fg = isLight(g.color ?? css('--item')) ? '#1b1c20' : '#f4f2ee',
                        s = Math.round((w - 2 * p) * 0.65),
                        pic = g.icon ? iconPicture(g.icon, fg, Math.round(s * scale * dpr), self._iconLoaded) : null;
                    if (pic) {
                        ctx.drawImage(pic, x + (w - s) / 2, y + (w - s) / 2, s, s);
                    } else {
                        ctx.fillStyle = fg;
                        ctx.font = `600 15px ${font}`;
                        ctx.textAlign = 'center';
                        ctx.textBaseline = 'middle';
                        ctx.fillText(g.text, x + w / 2, y + w / 2 + 1);
                    }
                    if (g.count) {
                        ctx.font = `600 10px ${font}`;
                        ctx.textAlign = 'right';
                        ctx.lineWidth = 3;
                        ctx.strokeStyle = panel;
                        ctx.strokeText(g.count, x + w - 2, y + w - 6);
                        ctx.fillStyle = ink;
                        ctx.fillText(g.count, x + w - 2, y + w - 6);
                    }
                    ctx.restore();
                },
                // (Inside the box, over what's in it, where it shows: the part round it is solid)
                mark = (r, color, width) => {
                    ctx.strokeStyle = color;
                    ctx.lineWidth = width;
                    ctx.strokeRect(r.x + width / 2, r.y + width / 2, r.w - width, r.h - width);
                };
            
            // The doll: its parts, each solid, tight round its boxes, not
            // named, joined to the part it's on by a thick line of the same
            // (the back's too; no outline round it all, "YOU"); a part it's lost faded
            // (Straight across the gap between them, where both their edges are, clear of
            // their corners, as near the part's middle as that is: Maynard, 12-16, no gap
            // where it meets either; else from nearest to nearest. Square corners: Maynard,
            // 12-20, were rounded 6 px)
            const LINE = 4,
                CLEAR = LINE / 2,
                clamp = (pt, r) => [Math.max(r.x, Math.min(r.x + r.w, pt[0])), Math.max(r.y, Math.min(r.y + r.h, pt[1]))],
                across = (lo1, hi1, lo2, hi2, mid) => {
                    const lo = Math.max(lo1, lo2), hi = Math.min(hi1, hi2);
                    return lo + CLEAR <= hi - CLEAR ? Math.max(lo + CLEAR, Math.min(hi - CLEAR, mid)) : lo <= hi ? (lo + hi) / 2 : null;
                },
                join = (d, up) => {
                    const x = across(d.x, d.x + d.w, up.x, up.x + up.w, d.x + d.w / 2),
                        y = across(d.y, d.y + d.h, up.y, up.y + up.h, d.y + d.h / 2);
                    if (x !== null && y === null) {
                        const [top, bottom] = d.y < up.y ? [d, up] : [up, d];
                        return [[x, top.y + top.h - 2], [x, bottom.y + 2]];
                    }
                    if (y !== null && x === null) {
                        const [l, r] = d.x < up.x ? [d, up] : [up, d];
                        return [[l.x + l.w - 2, y], [r.x + 2, y]];
                    }
                    const a = clamp([d.x + d.w / 2, d.y + d.h / 2], up);
                    return [a, clamp(a, d)];
                };
            ctx.strokeStyle = part;
            ctx.lineWidth = LINE;
            for (const r of lay.regions) {
                const d = disp.get('part:' + r.path), up = r.parent ? disp.get('part:' + r.parent) : null;
                if (!d || !up) continue;
                const [a, b] = join(d, up);
                ctx.globalAlpha = r.lost ? 0.35 : 1;
                ctx.beginPath();
                ctx.moveTo(...a);
                ctx.lineTo(...b);
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
            for (const r of lay.regions) {
                const d = disp.get('part:' + r.path);
                ctx.save();
                ctx.globalAlpha = d.a * (r.lost ? 0.35 : 1);
                ctx.fillStyle = part;
                ctx.fillRect(d.x, d.y, d.w, d.h);
                ctx.restore();
            }
            
            // A box: solid and square (Maynard, 12-16), its name under it, what's in it; filled
            // in the accent if it's selected (Maynard, 12-16: not outlined), fainter if
            // what's selected is in what's in it, and marked if it would take what's dragged
            const drawBox = (d, b, key, info, {faint = false, alpha = 1} = {}) => {
                const res = fb?.get(key), lost = b.region?.lost;
                ctx.save();
                ctx.globalAlpha = alpha * ((fb && res && !res.ok) || lost ? 0.35 : 1);
                const lit = selRefs.has(b.ref) ? selColor : upRefs.has(b.ref) ? upColor : null;
                ctx.fillStyle = lit ?? boxBg;
                ctx.fillRect(d.x, d.y, d.w, d.h);
                if (lost) {
                    ctx.strokeStyle = muted;
                    ctx.lineWidth = 1.5;
                    ctx.beginPath();
                    ctx.moveTo(d.x + 8, d.y + 8);
                    ctx.lineTo(d.x + d.w - 8, d.y + d.h - 8);
                    ctx.moveTo(d.x + d.w - 8, d.y + 8);
                    ctx.lineTo(d.x + 8, d.y + d.h - 8);
                    ctx.stroke();
                }
                if (info) {
                    glyph(info, d.x, d.y, d.w, faint, lit);
                    // (Only held, to carry it: it does nothing there, outlined dashed)
                    if (info.held) {
                        ctx.strokeStyle = ink;
                        ctx.lineWidth = 1;
                        ctx.setLineDash([2, 2]);
                        ctx.strokeRect(d.x + 3.5, d.y + 3.5, d.w - 7, d.h - 7);
                        ctx.setLineDash([]);
                    }
                }
                ctx.globalAlpha = alpha;
                if (res?.ok) mark(d, res.warn ? warn : ok, hover === key ? 3.5 : 2.5);
                // (Its name in the hexes' labels' color: Maynard, 12-20, was the parts' ink)
                if (b.tag) {
                    ctx.fillStyle = muted;
                    ctx.font = `7px ${font}`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    // (A little wider than its box, if it must be, Maynard, 12-16: "necklace",
                    // not squeezed; its neighbours' are short)
                    ctx.fillText(b.tag.toUpperCase(), d.x + d.w / 2, d.y + d.h + TAG_H / 2, B + 8);
                }
                ctx.restore();
            };
            for (const [key, d] of disp) {
                if (key.startsWith('part:')) continue;
                if (!d.live) {
                    drawBox(d, d.to, '', null, {alpha:d.a});
                    continue;
                }
                const b = d.to, id = use.get(b.ref), info = id != null ? snap.items.get(id) : null,
                    slotKey = 'slot:' + b.ref;
                drawBox(d, b, slotKey, info, {faint:!!info && info.at[0] !== b.ref, alpha:d.a});
            }
            
            // The seven hexes (Maynard, 12-19): drawn as the board draws them, by its own
            // drawing (see Render.js, renderCells), the camera over the piece, this a hex,
            // and only them, none of the board's marks, all of what's there even where it
            // reaches past them (a wall leaning out); each's outline over it; which way each
            // is, outside it, at its left or right (not the piece's own); what can't be got
            // at, or where what's dragged can't go, dimmed; what's marked, outlined over its
            // neighbours' lines
            const cy = size.hexY, cx = size.hexX, core = snap.hexes.find(h => h.dir < 0), marked = [];
            if (core) {
                const hexPath = h => {
                    const [dx, dy] = HEX_AT[h.dir + 1], x = cx + dx * HEX_R, y = cy + dy * HEX_R;
                    for (let i = 0; i < 6; i++) {
                        const t = Math.PI / 180 * (60 * i - 30);
                        ctx[i ? 'lineTo' : 'moveTo'](x + HEX_R * Math.cos(t), y + HEX_R * Math.sin(t));
                    }
                    ctx.closePath();
                };
                ctx.save();
                ctx.translate(cx - pkg.view.W / 2, cy - pkg.view.H / 2);
                pkg.view.renderCells(ctx, {x:core.x, y:core.y, cells:snap.hexes.map(h => ({x:h.x, y:h.y})),
                    size:Math.sqrt(3) * HEX_R, dpr:pw / W});
                ctx.restore();
                ctx.font = `10px ${font}`;
                ctx.textBaseline = 'middle';
                for (const h of snap.hexes) {
                    const [dx, dy] = HEX_AT[h.dir + 1], x = cx + dx * HEX_R, y = cy + dy * HEX_R,
                        key = 'hex:' + h.dir, res = fb?.get(key), chosen = h.dir === self._hexSel,
                        dim = (fb && res && !res.ok) || (!h.reach && !h.wall && !h.blocked);
                    ctx.beginPath();
                    hexPath(h);
                    if (dim) {
                        ctx.globalAlpha = DIM;
                        ctx.fillStyle = panel;
                        ctx.fill();
                        ctx.globalAlpha = 1;
                    }
                    ctx.strokeStyle = line;
                    ctx.lineWidth = 1;
                    ctx.stroke();
                    // (Which way: Maynard, 12-19, outside it, at its left or right)
                    if (h.short) {
                        const right = dx > 0;
                        ctx.fillStyle = muted;
                        ctx.textAlign = right ? 'left' : 'right';
                        ctx.fillText(h.short, x + (right ? 1 : -1) * (HEX_R * Math.sqrt(3) / 2 + LABEL_GAP), y);
                    }
                    if (chosen || res?.ok) marked.push({h, chosen, hover:hover === key});
                }
                for (const m of marked) {
                    ctx.beginPath();
                    hexPath(m.h);
                    ctx.strokeStyle = m.chosen ? selColor : ok;
                    ctx.lineWidth = m.chosen ? 3 : m.hover ? 3.5 : 2;
                    ctx.stroke();
                }
            }
            return busy;
        },
        
        /** @private A button over each box and hex, where it is (not as it slides there),
            what's selected, clicked, pressed and dropped on: the canvas only shows them (a
            box's 'sel' if it's selected, 'up' if what's selected is in what's in it: see
            _paint). */
        _renderHits: function() {
            const {_snap:snap, _lay:lay, _size:size, _selA:sel} = this,
                {scale} = size,
                use = snap.doll.use,
                up = new Set(sel?.item != null ? this._ancestors(sel.item) : []),
                px = v => (v * scale).toFixed(1) + 'px',
                place = (x, y, w, h) => `left:${px(x)}; top:${px(y)}; width:${px(w)}; height:${px(h)}`;
            let html = '';
            for (const b of lay.rects.values()) {
                if (b.region.lost) continue;
                const id = use.get(b.ref), info = id != null ? this._snap.items.get(id) : null,
                    lit = sel?.item != null ? (id === sel.item ? ' sel' : up.has(id) ? ' up' : '') : sel?.box === b.ref ? ' sel' : '';
                html += `<button type="button" class="hc-rag-hit${lit}" style="${place(b.x, b.y, b.w, b.h)}" data-box="${esc(b.ref)}"` +
                    ` data-drop="slot:${esc(b.ref)}"${info && !info.innate ? ` data-item="${id}"` : ''}` +
                    ` aria-pressed="${lit === ' sel'}" aria-label="${esc(this._boxText(b, info))}"></button>`;
            }
            for (const h of snap.hexes) {
                const [dx, dy] = HEX_AT[h.dir + 1], x = size.hexX + dx * HEX_R, y = size.hexY + dy * HEX_R;
                html += `<button type="button" class="hc-rag-hit hex" style="${place(x - HEX_R, y - HEX_R, 2 * HEX_R, 2 * HEX_R)}"` +
                    ` data-hex="${h.dir}"${h.ground ? ` data-drop="hex:${h.dir}"` : ''} aria-label="${esc(this._hexText(h, true))}"></button>`;
            }
            this._els.hits.innerHTML = html;
        },
        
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
            } else if (action === 'use') {
                // (What Use does, at once: Maynard, 12-19, see RagdollControl's uses)
                self._doing = null;
                opts.uses.run(data.key, data.name);
            } else if (action === 'dropTo') {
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
