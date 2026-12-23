(pkg => {
    'use strict';
    
    /*  What the Inventory's files share (Maynard, 12-20: Ragdoll.js split, see Ragdoll.js,
        RagdollSay.js, RagdollList.js, RagdollCanvas.js and RagdollPointer.js): its sizes,
        how its list sorts, HTML for its parts, colors, icons drawn on the canvas, a list's
        row (InvRow) and where everything on the doll goes (layoutDoll), kept in
        pkg.ragdollKit. */
    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}} = M,
        
        {ICON_SEPARATOR:SEP, Grid, GridRowView} = pkg,
        {ROW_HEIGHT} = Grid,
        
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
            ['hex', ['hex:', 'use:', 'cell:']], ['god', ['god:']]],
        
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
    
    // (What the Inventory's other files use: see pkg.ragdollKit)
    pkg.ragdollKit = {
        INDENT, SPRING, SAY_LINE, SAY_LINES, SAY_GAP, SLIDE, GLYPH_IN, B, TAG_H, HEX_R, LABEL_GAP, DIM, MIN_SCALE,
        MAX_WIDTH, RIGHT_MIN, DRAG_START, ICONS, sortRows, COLUMNS, FRAME_IN, UP, HEX_AT, stillMotion, esc, cap,
        itemIcon, icon, buttonRow, note, mono, card, isLight, mixOf, iconPicture, rowSelector, MENU_GROUPS,
        glyphHtml, InvRow, layoutDoll
    };
})(hc);
