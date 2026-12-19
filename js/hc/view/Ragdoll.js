(pkg => {
    'use strict';
    
    const JSClass = JS.Class,
        M = myt,
        {I18N:{get:i18n}} = M,
        
        {
            ICON_SEPARATOR:SEP,
            theme:{padding}
        } = pkg,
        
        INDENT = 16, // a list's rows, each level deeper in what holds them
        SAY_GAP = 8, // under the sentence over it all (see index.html: .hc-rag's row gap)
        
        // The doll's boxes, in px before it's scaled to fit (see _fit): each B across (what's
        // in it GLYPH_IN in from its edge), GAP apart, a region's PAD in from its sides and
        // NAME_H down from its top, each box's name under it, TAG_H, the region's bottom
        // just under that (Maynard, 12-18: the parts tight round their boxes, not named);
        // regions REGION_GAP apart, in a row and between rows (Maynard, 12-16: solid and
        // square, what's in one a px in from its edge, 2 px apart; parts twice that apart;
        // the boxes 36 px, so the Inventory fits a smaller window), EDGE in from the
        // canvas's sides
        GLYPH_IN = 1,
        B = 34 + 2 * GLYPH_IN,
        GAP = 2,
        PAD = 4,
        NAME_H = 4,
        TAG_H = 14,
        REGION_H = NAME_H + B + TAG_H,
        REGION_GAP = 2 * GAP,
        ROW_PITCH = REGION_H + REGION_GAP,
        DOLL_TOP = 6,
        EDGE = 4,
        // The canvas, at least (Maynard, 12-18: 376 px, as wide as a humanoid's hands' row
        // with no belt, their four boxes either side of the waist's one; a belt's two to hang
        // things from make it wider, 452)
        MIN_W = 2 * (2 * PAD + 3 * B + 2 * GAP) + (2 * PAD + 3 * B + 2 * GAP) + 2 * REGION_GAP + 2 * EDGE,
        HEX_R = 33,      // a hex's radius, the seven below the doll (Maynard, 12-16: a tenth bigger, side by side)
        HEX_GAP = 16,    // between the doll and them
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
        
        // The areas on the right, top to bottom (Maynard, 12-16): what of yours is selected,
        // all you carry, what's selected on the hex selected, and what's on it
        AREAS = ['item', 'items', 'hex-item', 'hex-items'],
        // A box lit up (selected, or what's selected is in what's in it: Maynard, 12-16),
        // its fill round what's in it FRAME_IN wide (so it shows; else GLYPH_IN); what it's
        // in, UP of the accent (fainter, as the character sheet's skills are, and its row)
        FRAME_IN = 3,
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
        glyphHtml = (glyph, big = false, id = null) => `<span class="hc-rag-glyph${big ? ' big' : ''}` +
            `${isLight(glyph.color) ? ' light' : ''}${id != null ? ' drag' : ''}"${id != null ? ` data-item="${id}"` : ''}` +
            ` style="--c:${esc(glyph.color ?? 'var(--item)')}"><i style="--icon:url('${pkg.ICON_DIR}${esc(glyph.icon)}.svg')"></i>` +
            `${glyph.count ? `<b>${glyph.count}</b>` : ''}</span>`,
        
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
            const w = Math.max(MIN_W, widest + 2 * EDGE), cx = w / 2, rects = new Map();
            let last = 0;
            for (const [row, list] of places) {
                const k = list.length, y = DOLL_TOP + row * ROW_PITCH;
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
                    if (!r.path.includes('/')) r.x = EDGE;
                    r.y = y;
                    r.list.forEach((b, i) => rects.set(b.ref, {
                        // (Every box named: a part's only one for the part, "right arm",
                        // "waist", Maynard, 12-18, the parts not named)
                        ...b, tag:b.tag || r.label, x:r.x + r.inset + i * (B + GAP), y:y + NAME_H, w:B, h:B, region:r
                    }));
                }
            }
            // The seven hexes, under it (Maynard, 12-16: scrolled to, if the window's too short)
            const dollH = DOLL_TOP + (last + 1) * ROW_PITCH - REGION_GAP + 8;
            return {
                regions, rects, w, h:dollH + HEX_GAP + 5 * HEX_R + 14, dollH, hexX:w / 2, hexY:dollH + HEX_GAP + 2.5 * HEX_R + 6
            };
        };
    
    /*  The Inventory (Maynard, 12-16: the Ragdoll, which took the place of the list it
        was): what one of your pieces wears and holds, as a figure (its doll: each part a
        solid region, named, with a box for each of its slots, what's in it drawn there, and
        what's worn adds boxes beside its own, a belt's to hang things from: see Dolls.js),
        and the seven hexes under it (its own cell, and the six next to it, each with how
        many things are there). On the right, four areas, each scrolled on its own (Maynard,
        12-16; a sixth, a third, a sixth and a third of its height): what of yours is
        selected (its card: what it is, and what can be done with it), all the piece carries
        (as a list), what's selected on the hex that's selected (its card), and what's on
        that hex (its ground, a chest, a piece of yours there: each a list). A box and the
        row of what's in it are the same selection (Maynard, 12-16): clicking either selects
        both, and what it's in is lit up too, fainter, its row and its box (and what's in it,
        open, a little); clicked on the doll, what it's in is opened (and it, if it holds
        things), and scrolled to. The lists are grids (Maynard, 12-16: see _list), with no
        buttons: those are the cards'. Anything can be
        dragged anywhere, from its box or its row (or Move, then where it goes): every
        target says, as it's dragged over, what it would do and for how many action points,
        in green (or amber, if something comes off for it, saying where that goes), or why
        it can't, dimmed. On a box, it's equipped there (taking it first, if it's on the
        ground), or into what's there, if that holds things (a container fills by default);
        on a hex, dropped there; on a container's row, put in it. A stack asks how many
        (Shift: all of it). (No words to say what it did: Maynard, 12-16, what's moved shows
        that.)
        Each thing has its actions (see InventoryControl): equip, eat, fill, pour, repair,
        sell and the rest. The doll and hexes are drawn on a canvas, and the rest is
        ordinary HTML (see index.html's hc-rag classes). It stays open when the turn ends.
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
            // (On the right, four areas, a quarter of it each: Maynard, 12-16, no containers'
            // row over the doll)
            const area = name => `<section class="hc-rag-area ${name}" aria-label="${esc(i18n('rag-area-' + name))}"></section>`;
            // (Over it all, as wide as it is, what's being done, as a sentence: Maynard, 12-19,
            // see _renderSay)
            root.innerHTML = `<div class="hc-rag-say" role="status" aria-label="${esc(i18n('rag-say'))}"></div>` +
                '<div class="hc-rag-left"><div class="hc-rag-top"></div>' +
                '<div class="hc-rag-stage"><canvas class="hc-rag-canvas" aria-hidden="true"></canvas>' +
                `<div class="hc-rag-hits" role="group" aria-label="${esc(i18n('rag-canvas'))}"></div></div></div>` +
                `<div class="hc-rag-right">${AREAS.map(area).join('')}</div>`;
            const $ = sel => root.querySelector(sel);
            self._els = {
                say:$('.hc-rag-say'), left:$('.hc-rag-left'), top:$('.hc-rag-top'),
                stage:$('.hc-rag-stage'), canvas:$('.hc-rag-canvas'), hits:$('.hc-rag-hits'),
                right:$('.hc-rag-right'), areas:Object.fromEntries(AREAS.map(name => [name, $('.hc-rag-area.' + name)]))
            };
            self._ctx = self._els.canvas.getContext('2d');
            // (What's dragged, and the tooltip by the pointer: over everything)
            self._ghost = Object.assign(document.createElement('div'), {className:'hc-rag-ghost'});
            self._tip = Object.assign(document.createElement('div'), {className:'hc-rag-tip'});
            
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
            // (A row, focused, selected with Enter, as a button is: Space ends the turn)
            // (At once, focused, toggled with Enter too, as a button is: see _renderSay)
            root.addEventListener('keydown', e => {
                if (e.key === 'Enter' && e.target.matches?.('.hc-rag-lrow[data-pick], [data-say="once"]')) {
                    e.preventDefault();
                    e.target.click();
                }
            });
            root.addEventListener('pointerdown', e => self._pointerDown(e));
            // (A button of the Action column's, pointed at or focused: the sentence as it
            // would be with it, see _renderSay)
            const pointAt = e => {
                const key = e.target.closest?.('.hc-rag-abtn:not(.disabled)')?.dataset.end ?? null;
                if (self._isOpen && self._doing && key !== self._sayPre) {
                    self._sayPre = key;
                    self._renderSay();
                }
            };
            root.addEventListener('pointerover', pointAt);
            root.addEventListener('focusin', pointAt);
            // (How much, changed: the sentence says so, the slider left as it is)
            root.addEventListener('input', e => {
                if (e.target.dataset?.say === 'ml' && self._doing) {
                    // (All of it, at its end: not a milliliter short)
                    self._doing.ml = +e.target.value >= +e.target.max ? null : +e.target.value;
                    self._renderSay(true);
                }
            });
            self._onMove = e => self._pointerMove(e);
            self._onUp = e => self._pointerUp(e);
            // (Shift, pressed or let go while something's dragged or moved, changes what its
            // tip says: Maynard, 12-16, one thing on a box equipped in place of a container)
            self._onShift = e => {
                const down = e.type === 'keydown';
                if (e.key !== 'Shift' || self._shift === down) return;
                self._shift = down;
                const at = self._tipAt;
                if (at && (self._drag || self._moving != null)) self._feedbackTip(at.key, at.x, at.y);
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
                quantityTo(id, key)  {count, fits, label, action}, to ask how many of the
                    stack id go there, or null
                fits(ref)    what could go in the empty box for the slot ref: [ids]
                verbs        what's done with one thing to another (Maynard, 12-19: see
                    RagdollControl's verbs): starts(key), ends(act), say(act, pre),
                    run(act) */
        open: function(opts) {
            const self = this;
            if (self._isOpen) self.close();
            self._isOpen = true;
            self._opts = opts;
            self._snap = null;
            // What of yours is selected (Maynard, 12-16: a box, or what's in it, or its row,
            // the same): {item:id, box (the box it's in, if it's in one)}, or an empty box,
            // {box:ref}
            self._selA = null;
            self._hexSel = opts.hex ?? -1; // the hex selected (its dir: -1, the piece's own)
            self._selB = null;   // what's selected on it: {item:id}, or null if nothing's there
            self._reveal = null; // what to scroll to in your list, once it's drawn (see _revealIn)
            self._moving = null; // what's being moved (Move), its id
            // What's being done with one thing to another (Maynard, 12-19: see
            // RagdollControl's verbs): {verb, src, tgt (its ends' keys, null till chosen), ml
            // (how much, if changed)}, or null; what could be the end it lacks (see ends);
            // the one pointed at (its key); and whether how much is being changed
            self._doing = null;
            self._ends = null;
            self._sayPre = null;
            self._amountOpen = false;
            self._fb = null;     // the targets' feedback, while dragging or moving (see targets)
            self._hover = null;
            self._disp.clear();
            // (Viewing only: the hexes' areas gone, and what's carried as high as they all
            // were; see index.html)
            self._root.classList.toggle('view-only', !!opts.viewOnly);
            document.body.append(self._ghost, self._tip);
            globalThis.addEventListener('pointermove', self._onMove, true);
            globalThis.addEventListener('pointerup', self._onUp, true);
            globalThis.addEventListener('keydown', self._onShift, true);
            globalThis.addEventListener('keyup', self._onShift, true);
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
            this._ghost.remove();
            this._tip.remove();
        },
        
        /*  Whether it's open (see open). */
        isOpen: function() {return this._isOpen;},
        
        /*  Brings it up to date (after an action, say), what's selected still selected if
            it's still there, and focus where it was. */
        refresh: function() {
            const self = this;
            if (!self._isOpen) return;
            const snap = self._snap = self._opts.describe(),
                has = id => snap.items.has(id);
            const rects = (self._lay = layoutDoll(snap.doll)).rects,
                // (A box is what's in it, if anything's there but a part of the doll's)
                inBox = ref => {
                    const id = snap.doll.use.get(ref);
                    return id != null && snap.items.get(id) && !snap.items.get(id).innate ? {item:id, box:ref} : {box:ref};
                };
            // What of yours is selected stays so, wherever it's moved to, as long as it's
            // yours (the box it's in, if it's in one, kept: its own, once it's gone); else,
            // as at first, the box of what the main hand holds, or the first there is
            let a = self._selA;
            if (a?.item != null) {
                const info = snap.items.get(a.item);
                a = info?.mine ? {item:a.item, box:info.at.find(ref => rects.has(ref)) ?? null} :
                    a.box && rects.has(a.box) ? inBox(a.box) : null;
            } else if (a?.box) {
                a = rects.has(a.box) ? inBox(a.box) : null;
            }
            if (!a) {
                const boxes = [...rects.values()], first = boxes.find(b => b.id === pkg.Slots.HOLD) ?? boxes[0];
                if (first) a = inBox(first.ref);
            }
            self._selA = a;
            // What's selected on the hex selected, if it's still there: else the first
            // thing there, if anything is (Maynard, 12-16: what can be done with it, at once)
            // (The hex's cell itself, selected, stays so: Maynard, 12-19, see _cellRow)
            const there = self._hexRows(), cell = snap.cells.get(self._hexSel);
            // (Nothing there but its cell, that's selected: its ground, to pour onto, or a
            // stream, to drink from)
            if (self._selB?.cell ? self._selB.cell !== cell?.key : !there.some(info => info.id === self._selB?.item)) {
                self._selB = there.length ? {item:there[0].id} : cell ? {cell:cell.key} : null;
            }
            if (self._moving != null && !has(self._moving)) self._moving = null;
            self._fb = self._moving != null ? self._opts.targets(self._moving) : null;
            // What's being done, if its ends are still there; what could be the one it
            // lacks; and where those are, for the doll and the hexes to show (as targets
            // are: see _paint)
            const {verbs} = self._opts;
            if (self._doing && (self._opts.viewOnly || !verbs.say(self._doing))) self._doing = null;
            if (!self._doing) self._amountOpen = false;
            self._sayPre = null;
            self._ends = self._doing ? verbs.ends(self._doing) : null;
            self._endFb = null;
            if (self._ends) {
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
            self._renderHits();
            self._draw();
            if (self._reveal != null) {
                self._revealIn(self._reveal);
                self._reveal = null;
            }
            if (focusKey !== null) {
                const again = [...self._root.querySelectorAll('button, .hc-rag-lrow')]
                    .find(b => JSON.stringify({...b.dataset}) === focusKey);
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
            RagdollControl's verbs, say), in the Inventory's own type and buttons (Maynard,
            12-19: not a panel of its own): each end chosen an underlined button, as the
            card's are, clicked to choose another; the one to choose next, and a button of
            the Action column's pointed at, as it would be, in green. Then what it costs, or
            why it can't be done, as a note; at its right, how much (the amount clicked: a
            slider), Do it and Cancel (the card's buttons), and At once, a checkbox as
            Settings' are (a preference, hc.cfg.ACT_AT_ONCE: on, it's done as soon as it's
            whole, see _settle). With words, only its words again (how much, changed: the
            slider stays). Nothing being done, what to do, as a note. */
        _renderSay: function(words = false) {
            const self = this, el = self._els.say, d = self._doing;
            if (self._opts.viewOnly) {
                el.innerHTML = '';
                return;
            }
            const s = d ? self._opts.verbs.say(d, self._sayPre) : null, pre = !!self._sayPre,
                slot = part => !part.filled ? `<span class="hc-rag-hole${part.ask ? ' ask' : ''}">[${esc(part.text)}]</span>` :
                    part.pre ? `<span class="hc-rag-pre">${esc(part.text)}</span>` :
                    part.slot === 'amt' && !s.canAmount ? esc(part.text) :
                    `<button type="button" class="hc-Btn underline hc-rag-ubtn" data-say="${part.slot === 'amt' ? 'amount' : 'clear'}"` +
                    ` data-role="${part.slot}" title="${esc(i18n(part.slot === 'amt' ? 'tip-say-amount' : 'tip-say-clear'))}">` +
                    `${esc(part.text)}</button>`,
                // (After it: why it can't be, what it costs, or what to choose next)
                after = !s ? '' : s.problem ? `<span class="bad">${esc(s.problem)}</span>` :
                    s.complete ? (pre ? esc(i18n('say-cost', s.cost)) : '') : esc(i18n('say-pick')),
                sent = s ? s.parts.map(part => part.slot ? slot(part) : esc(part.text)).join('') +
                    (after ? ` <span class="hc-rag-note">${after}</span>` : '') : esc(i18n('say-idle'));
            if (words) {
                el.querySelector('.hc-rag-sent').innerHTML = sent;
                return;
            }
            const done = !!s?.complete && !pre, once = !!pkg.cfg.ACT_AT_ONCE,
                buttons = [
                    ...done ? [this._btn('do', null, i18n('tip-say-do'), s.problem, {say:'do'}, i18n('btn-say-do', s.cost))] : [],
                    ...s ? [this._btn('cancel', null, '', '', {say:'cancel'}, i18n('btn-cancel'))] : []
                ];
            el.innerHTML = `<div class="hc-rag-sent${s ? '' : ' hc-rag-note'}" title="${esc(s?.text ?? '')}">${sent}</div><div class="hc-rag-sayr">` +
                (done && self._amountOpen && s.canAmount ? `<label class="hc-rag-ml"><span class="hc-rag-label">${esc(i18n('say-how-much'))}</span>` +
                    `<input type="range" data-say="ml" min="1" max="${s.most}" step="1" value="${s.ml}"></label>` : '') +
                (buttons.length ? buttonRow(buttons) : '') +
                // (As Settings' checkboxes are: see SettingsDialog, myt's Checkbox)
                `<div class="myt-Checkbox mytUnselectable hc-rag-once" tabindex="0" role="checkbox" aria-checked="${once}"` +
                ` data-say="once" title="${esc(i18n('tip-say-once'))}"><i class="far ${once ? 'fa-check-square' : 'fa-square'}"></i>` +
                ` ${esc(i18n('say-once'))}</div></div>`;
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
            const d = this._doing;
            this._doing = d && d.verb === verb && d[role] === key ? null : {verb, src:null, tgt:null, ml:null, [role]:key};
            this._moving = null;
            this._amountOpen = false;
            this._settle();
        },
        
        /** @private What's being done, changed: done at once, if it's whole, it can be, and
            At once is on (see hc.cfg.ACT_AT_ONCE); else shown, to go on with. */
        _settle: function() {
            const d = this._doing, s = d ? this._opts.verbs.say(d) : null;
            if (s?.complete && !s.problem && pkg.cfg.ACT_AT_ONCE) {
                this._do();
            } else {
                this.refresh();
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
        
        /** @private The feedback class for the target key names, while dragging or
            moving: ' fb-ok', ' fb-warn', ' fb-bad', or ''. */
        _fbClass: function(key) {
            const r = this._fb?.get(key);
            return !r ? '' : r.ok ? (r.warn ? ' fb-warn' : ' fb-ok') : ' fb-bad';
        },
        
        // ---- The areas ----
        
        /** @private The four areas, on the right (see AREAS), each scrolled as it was. */
        _renderAreas: function() {
            const self = this, areas = self._els.areas,
                html = {
                    item:self._areaItem(), items:self._areaItems(),
                    'hex-item':self._areaHexItem(), 'hex-items':self._areaHexItems()
                };
            for (const name of AREAS) {
                const el = areas[name], scrollTop = el.scrollTop;
                el.innerHTML = html[name];
                el.scrollTop = scrollTop;
            }
            // (Where what's dragged could go, outlined: see _fbClass; not where it can't,
            // dimmed, which would dim what's in it that can)
            for (const el of self._els.right.querySelectorAll('[data-drop]')) {
                const c = self._fbClass(el.dataset.drop).trim();
                if (c && c !== 'fb-bad') el.classList.add(c);
            }
        },
        
        /** @private What of yours is selected: its card (see _card); or an empty box, that
            it's empty, and what could go there. (No heading: Maynard, 12-16, what's selected
            shows that.) */
        _areaItem: function() {
            const {_snap:snap, _selA:sel} = this,
                info = sel?.item != null ? snap.items.get(sel.item) : null,
                box = sel?.box ? this._lay.rects.get(sel.box) : null;
            let html = '';
            if (info) {
                html += this._card(info);
            } else if (box) {
                // (Empty: what could go there, to click)
                const fits = this._opts.viewOnly ? [] : this._opts.fits(box.ref);
                html += note(['rag-box-empty', cap(box.title)]);
                if (fits.length) {
                    html += `<div class="hc-rag-fits"><span>${esc(i18n('rag-fits'))}</span>` + fits.map(id => {
                        const x = snap.items.get(id);
                        return `<button type="button" class="hc-rag-chip" data-fit="${id}" data-box="${esc(box.ref)}"` +
                            ` title="${esc(cap(x.label) + ' · ' + x.where)}">${glyphHtml(x.glyph)}<span>${esc(x.name)}</span></button>`;
                    }).join('') + '</div>';
                }
            }
            return html;
        },
        
        /** @private All the piece carries (Maynard, 12-16: as the list the Inventory was,
            what's equipped first, under Carrying), what's selected of it lit up (see
            _list); what's dropped on it taken, or bought from a shop (see RagdollControl's
            carryPlan). */
        _areaItems: function() {
            const snap = this._snap, piece = snap.holders.get('piece');
            return piece ? `<div class="hc-rag-sec"><div class="hc-rag-sech"><h3>${esc(i18n('inv-carried'))}</h3></div>` +
                this._list(piece.items.map(id => snap.items.get(id)), {
                    key:'holder:piece', totals:piece.totals, gold:true, pick:'a', chosen:this._selA?.item
                }) + '</div>' : '';
        },
        
        /** @private What's selected on the hex that's selected (Maynard, 12-16): its card
            (see _card), or that nothing's there. */
        _areaHexItem: function() {
            if (this._opts.viewOnly) return '';
            // (Its cell itself, selected: Maynard, 12-19)
            const cell = this._selB?.cell ? this._snap.cells.get(this._hexSel) : null,
                info = this._selB?.item != null ? this._snap.items.get(this._selB.item) : null;
            return cell ? this._cellCard(cell) : info ? this._card(info) : note('rag-hex-none');
        },
        
        /** @private What's on the hex that's selected, each as a list, as the Inventory
            dialog's sections (Maynard, 12-16): its ground (its cell itself its first row:
            Maynard, 12-19, see _cellRow; what's to drink there said under its name), a
            chest or a shop, a piece of yours; what's selected of it lit up (see _list).
            (No heading: what's selected shows that.) */
        _areaHexItems: function() {
            const {_snap:snap} = this,
                hex = snap.hexes.find(h => h.dir === this._hexSel),
                // (Its cell, a thing itself: Maynard, 12-19, the first row of its ground's
                // list; or of a list of its own, where there's none)
                cell = hex ? snap.cells.get(hex.dir) : null;
            let html = '';
            if (!hex) return html;
            // (Nothing to get at there: why; its cell under that, if it can be poured onto,
            // a shut door's)
            if (!hex.sections.length) {
                html += note(hex.wall ? 'rag-hex-wall' : hex.blocked ? ['rag-hex-blocked', hex.blocked] : 'rag-hex-out');
            }
            if (cell && !cell.section) {
                html += `<div class="hc-rag-sec"><div class="hc-rag-sech"><h3>${esc(cap(cell.where))}</h3></div>` +
                    this._list([], {empty:null, lead:this._cellRow(cell)}) + '</div>';
            }
            for (const ref of hex.sections) {
                const h = snap.holders.get(ref), src = h.source, lead = cell?.section === ref ? this._cellRow(cell) : '',
                    key = h.shop || !h.place ? null : ref.startsWith('fixture:') || h.party ? 'holder:' + ref : 'hex:' + hex.dir;
                html += `<div class="hc-rag-sec"><div class="hc-rag-sech"><h3>${esc(h.title)}</h3></div>` + (src ? note(src.note) : '');
                if (!h.open) {
                    html += note(h.note ?? 'inv-shut');
                } else if (h.note) {
                    html += note(h.note, key);
                } else if (h.place !== false || h.items.length || lead) {
                    // (Nothing said to be there under what's to drink where nothing can be
                    // put, a font's; nor under its cell's row, if that's all)
                    html += this._list(h.items.map(id => snap.items.get(id)), {
                        key, totals:h.totals, gold:!!h.gold, empty:(!src && !lead) || h.items.length ? 'inv-nothing' : null,
                        pick:'b', chosen:this._selB?.item, lead
                    });
                }
                html += '</div>';
            }
            return html;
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
            infoOf), a grid, as the list the Inventory was (Maynard, 12-16): its headings,
            which sort it (Item, Weight, Volume: see sortRows; with totals {count, weight,
            volume}, what's in it, in words), then a row for each thing (see _row), and
            what's in each expanded one under it, indented; or if
            there's nothing, empty (an I18N key), saying so. Things dragged onto it go into
            what key names, if anything (see RagdollControl's planFor); gold: whether the
            names are in your pieces' color. Clicking a row selects it, as pick ('a', yours,
            see _selA; 'b', the hex's, see _selB) says; the thing chosen (its id) is lit up
            (Maynard, 12-16: as what's selected is on the doll), what it's in fainter, and
            what's in it, if it's open, a little. Its last column, Action (Maynard, 12-19),
            has a button on each thing that could be the end what's being done lacks (see
            _endBtn). lead: a row before the rest (a hex's cell: see _cellRow). */
        _list: function(infos, {key = null, totals = null, gold = false, empty = 'inv-nothing', pick = null, chosen = null, lead = ''} = {}) {
            const sort = this._sort,
                up = new Set(chosen != null ? this._ancestors(chosen) : []),
                heading = (id, html, numeric) => {
                    const way = sort?.id === id ? (sort.ascending ? 'up' : 'down') : '';
                    return `<button type="button" class="hc-rag-hd${numeric ? ' num' : ''}" data-sort="${id}"` +
                        ` title="${esc(i18n('tip-inv-sort', i18n('inv-col-' + id)))}"><span>${html}</span>` +
                        (way ? icon('chevron-' + way) : '') + '</button>';
                };
            let html = `<div class="hc-rag-list"${key ? ` data-drop="${esc(key)}"` : ''}><div class="hc-rag-lhead">` +
                heading('name', esc(i18n('inv-col-name')) + (totals?.count ? SEP + mono(totals.count) : '')) +
                heading('weight', esc(totals?.weight ?? ''), true) + heading('volume', esc(totals?.volume ?? ''), true) +
                `<span class="hc-rag-hd act">${esc(i18n('inv-col-action'))}</span></div>` + lead;
            const n = {i:lead ? 1 : 0},
                add = (list, depth, inside) => {
                    for (const info of sortRows(list, sort)) {
                        const lit = info.id === chosen ? 'sel' : up.has(info.id) ? 'up' : inside ? 'in' : '';
                        html += this._row(info, depth, n.i++, gold, pick, lit);
                        if (info.container && info.expanded) add(this._within(info), depth + 1, inside || info.id === chosen);
                    }
                };
            add(infos, 0, false);
            if (!infos.length && empty) html += `<div class="hc-rag-lnote">${esc(i18n(empty))}</div>`;
            return html + '</div>';
        },
        
        /** @private A list's row for the thing info is, depth deep, the nth (for its shade),
            as the list the Inventory was: its name (▸ / ▾ to show or hide what's in it, if it
            holds things; its icon, its type: Maynard, 12-16, there's no Type column; the
            count of what's in it, of the most; in your pieces' color with gold, else red
            if it's short of what it requires), its weight and volume. (Its buttons are its
            card's: Maynard, 12-16.) Clicked, it's selected, as pick says (see _list), lit
            ('sel', 'up' or 'in'), if it's that or in it. Dragged, it moves (see
            _pointerMove); if it's a container, things dragged onto it go in it. */
        _row: function(info, depth, n, gold, pick, lit) {
            const {id} = info,
                tip = [info.misfit ?? (info.durability != null && info.durability < pkg.durability.WHOLE ?
                    i18n('tip-durability', info.label, info.durability, pkg.durability.WHOLE) : cap(info.label)),
                info.description].filter(Boolean).join(' — '),
                toggle = info.container ? `<button type="button" class="hc-Btn underline hc-rag-tog" data-toggle="${id}"` +
                    ` aria-expanded="${!!info.expanded}" title="${esc(i18n(info.expanded ? 'tip-collapse' : 'tip-expand', info.label))}">` +
                    icon(info.expanded ? 'chevron-down' : 'chevron-right') + '</button>' : '<span class="hc-rag-nog"></span>';
            return `<div class="hc-rag-lrow${n % 2 ? ' alt' : ''}${lit ? ' ' + lit : ''}" data-item="${id}"` +
                `${pick ? ` data-pick="${pick}" tabindex="0"${lit === 'sel' ? ' aria-current="true"' : ''}` : ''}` +
                `${info.stores ? ` data-drop="item:${id}"` : ''}>` +
                `<span class="name" style="padding-left:${4 + depth * INDENT}px">${toggle}` +
                `<span class="label${gold ? ' gold' : info.misfit ? ' bad' : ''}" title="${esc(tip)}">` +
                `${itemIcon(info.icon, info.type)}${esc(info.label)}</span>` +
                (info.count != null ? `<span class="count">${SEP}${esc(info.count)}</span>` : '') + '</span>' +
                `<span class="num"${info.weightTip ? ` title="${esc(info.weightTip)}"` : ''}>${esc(info.weightText)}</span>` +
                `<span class="num"${info.volumeTip ? ` title="${esc(info.volumeTip)}"` : ''}>${esc(info.volumeText)}</span>` +
                `<span class="act">${this._endBtn('item:' + id)}</span></div>`;
        },
        
        /** @private A hex's cell as a row (cell: see RagdollControl's describe, cells;
            Maynard, 12-19): its ground, to pour onto, and what lies there or a font there
            holds, to take from ("Stream · water", how much of it; else "Ground"), first in
            its hex's list. Clicked, it's selected (see _cellCard); its Action as a thing's. */
        _cellRow: function(cell) {
            const lit = this._selB?.cell === cell.key;
            return `<div class="hc-rag-lrow cell${lit ? ' sel' : ''}" data-pick="b" data-cell="${esc(cell.key)}" tabindex="0"` +
                `${lit ? ' aria-current="true"' : ''}><span class="name" style="padding-left:4px"><span class="hc-rag-nog"></span>` +
                `<span class="label" title="${esc(cap(cell.where))}">${itemIcon(cell.liquid ? 'droplet' : 'granules', i18n('inv-ground-name'))}` +
                `${esc(cell.label)}</span>${cell.liquid ? `<span class="count">${SEP}${esc(cell.liquid)}</span>` : ''}</span>` +
                `<span class="num"></span><span class="num">${esc(cell.volumeText)}</span>` +
                `<span class="act">${this._endBtn(cell.key)}</span></div>`;
        },
        
        /** @private A hex's cell's card (see _cellRow), it selected: what it is and where,
            what can be begun with it (see RagdollControl's verbs, starts: Fill from…,
            Soak in…, Drink, Pour onto…, Wring onto…). */
        _cellCard: function(cell) {
            const d = this._doing;
            return `<div class="hc-rag-card" data-card-cell="${esc(cell.key)}">` +
                glyphHtml({color:null, icon:cell.liquid ? 'droplet' : 'granules'}, true) +
                `<div class="hc-rag-head"><h3>${esc(cell.label)}</h3><div class="hc-rag-meta">` +
                [cap(cell.where), cell.liquid ? i18n('say-amount', cell.volumeText, cell.liquid) : null].filter(Boolean).map(esc).join(' · ') +
                '</div></div>' + buttonRow(this._opts.verbs.starts(cell.key).map(x => this._btn('verb', null, x.tip, x.problem,
                    {verb:x.verb, role:x.role, key:cell.key}, x.label, !!d && d.verb === x.verb && d[x.role] === cell.key))) + '</div>';
        },
        
        /** @private Scrolls your list (the items area) to the thing id's row, and what's in
            it, if it's open (Maynard, 12-16: clicked on the doll, see _click), if they
            aren't in view, as little as it can, its row first. */
        _revealIn: function(id) {
            const area = this._els.areas.items,
                row = area.querySelector(`.hc-rag-lrow[data-item="${id}"]`);
            if (!row) return;
            // (Under the list's heading, which stays at the top: see index.html)
            const inside = [...area.querySelectorAll('.hc-rag-lrow.in')],
                head = area.querySelector('.hc-rag-lhead')?.offsetHeight ?? 0,
                a = area.getBoundingClientRect(), r = row.getBoundingClientRect(),
                bottom = (inside.at(-1) ?? row).getBoundingClientRect().bottom,
                top = a.top + head, end = a.top + area.clientHeight;
            if (r.top < top) {
                area.scrollTop -= top - r.top;
            } else if (bottom > end) {
                area.scrollTop += Math.min(bottom - end, r.top - top);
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
            if (a.consume != null) {
                const action = info.fluid ? 'drink' : 'eat';
                out.uses.push(one(action, tips[action](label, id), a.consume));
            }
            // (What's done with it to something else, or with something else to it: Maynard,
            // 12-19, see RagdollControl's verbs; lit while it's being done)
            const d = this._doing, key = 'item:' + id;
            for (const x of this._opts.verbs.starts(key)) {
                out.uses.push({
                    ...one('verb', x.tip, x.problem, {verb:x.verb, role:x.role, key}, x.label),
                    on:!!d && d.verb === x.verb && d[x.role] === key
                });
            }
            if (a.repair != null) out.uses.push(one('repair', tips.repair(label, id), a.repair));
            if (a.drop != null) out.drop = one('drop', tips.drop(label, stack), a.drop);
            if (!info.innate && a.buy == null && !info.isLiquid) {
                out.move = one('move', i18n('tip-rag-move', label), '', {},
                    i18n(this._moving === id ? 'btn-rag-unmove' : 'btn-rag-move'));
            }
            if (a.collect != null) {
                out.collect = one('collect', tips.collect(id, info.autocollect), a.collect, {},
                    i18n(info.autocollect ? 'btn-rag-collect-on' : 'btn-rag-collect'));
            }
            return out;
        },
        
        /** @private A thing's card (info: see RagdollControl's infoOf), for what's selected,
            yours or on the hex: what it is and where; its actions (see _actionsOf: Maynard,
            12-16, all of them, the lists having none; as the list's were, underlined,
            between separators, those that had icons with them, Auto-collect and Move lit
            while they're on, and what's being done with it); then what it's like. */
        _card: function(info) {
            const {id, label} = info,
                // (Viewing only, nothing to do with it)
                acts = this._opts.viewOnly ? {uses:[]} : this._actionsOf(info),
                meta = [info.where, info.weightText, info.volumeText, info.type].filter(Boolean).map(esc).join(' · '),
                on = x => x.action === 'collect' ? !!info.autocollect : x.action === 'move' ? this._moving === id : !!x.on;
            // (Its glyph dragged as its row is: Maynard, 12-16; what's in a shop, to buy it)
            return `<div class="hc-rag-card" data-card="${id}">${glyphHtml(info.glyph, true, info.innate ? null : id)}` +
                '<div class="hc-rag-head">' +
                `<h3${info.misfit ? ' class="bad"' : ''}>${esc(cap(info.name))}</h3><div class="hc-rag-meta">${meta}</div></div>` +
                buttonRow([acts.take, ...acts.uses, acts.drop, acts.collect, acts.move].filter(Boolean)
                    .map(x => this._btn(x.action, id, x.tip, x.problem, x.data, x.text, on(x)))) +
                (info.description ? `<p>${esc(info.description)}</p>` : '') +
                (info.liquidText ? `<p class="hc-rag-note">${esc(i18n('rag-holds', info.liquidText))}</p>` : '') +
                (info.misfit ? `<p class="bad">${esc(info.misfit)}</p>` : '') +
                (info.durability != null && info.durability < pkg.durability.WHOLE ?
                    `<p class="hc-rag-note">${esc(i18n('tip-durability', label, info.durability, pkg.durability.WHOLE))}</p>` : '') +
                '</div>';
        },
        
        /** @private An action's button (action: as onAction's; 'verb', to begin doing
            data.verb with the thing data.key names as its data.role end; 'dropTo', to drop
            it on a target, data.to; 'move', Move), for the thing
            id, with tip, or problem if it can't be done (then it's disabled), and text (else
            the action's label): underlined, as the list's were (Maynard, 12-16), its icon
            first, if it has one (see ICONS), and lit if on. */
        _btn: function(action, id, tip, problem, data = {}, text = i18n('btn-' + action), on = false) {
            const attrs = Object.entries(data).map(([k, v]) => ` data-${k}="${esc(v)}"`).join('');
            return `<button type="button" class="hc-Btn underline hc-rag-ubtn${problem ? ' disabled' : ''}${on ? ' lit' : ''}"` +
                ` data-act="${esc(action)}"${id != null ? ` data-id="${id}"` : ''}${attrs} title="${esc(problem || tip)}"` +
                `${problem ? ' aria-disabled="true"' : ''}${on ? ' aria-pressed="true"' : ''}>` +
                `${ICONS[action] ? icon(ICONS[action]) : ''}${esc(text)}</button>`;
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
                {left, stage, canvas:cv, hits, say} = this._els,
                // (The sentence over it all, as high whatever it says: see index.html)
                over = say.offsetHeight ? say.offsetHeight + SAY_GAP : 0,
                room = Math.max(160, this._room.height - 2 * padding - over),
                scale = Math.max(MIN_SCALE, Math.min(1, (width - RIGHT_MIN - 3 * padding) / lay.w)),
                cw = Math.round(lay.w * scale), ch = Math.round(h * scale),
                above = left.offsetHeight - stage.offsetHeight;
            this._size = {w:lay.w, h, hexX:lay.hexX, hexY:lay.hexY, scale};
            cv.style.width = cw + 'px';
            cv.style.height = ch + 'px';
            hits.style.height = ch + 'px';
            // (Scrolling, its scrollbar beside the canvas, not over it)
            stage.style.maxHeight = Math.max(160, room - above) + 'px';
            left.style.width = cw + 'px';
            left.style.width = cw + stage.offsetWidth - stage.clientWidth + 'px';
            // (The areas, beside the rest, each scrolling on its own: see index.html)
            const inner = Math.max(left.offsetHeight, room);
            this._els.right.style.height = inner + 'px';
            this._host.setHeight(inner + over + 2 * padding);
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
                // (The doll's parts, solid, and what's written on them: Maynard, 12-16)
                part = css('--rag-part'), partInk = css('--rag-part-ink'),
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
                roundRect = (x, y, w, h, r) => {
                    ctx.beginPath();
                    ctx.roundRect(x, y, w, h, r);
                },
                // (Square, as its box is, GLYPH_IN in from its edge, its icon on it: Maynard,
                // 12-16; its letters till that's drawn. Its box lit up, the box's fill, frame,
                // round it, FRAME_IN wide, so it shows: Maynard, 12-16)
                glyph = (info, x, y, w, faint, frame = null) => {
                    const g = info.glyph, p = GLYPH_IN, q = frame ? FRAME_IN : p, alpha = ctx.globalAlpha;
                    ctx.save();
                    ctx.globalAlpha *= faint ? 0.5 : 1;
                    ctx.fillStyle = g.color ?? css('--item');
                    ctx.fillRect(x + p, y + p, w - 2 * p, w - 2 * p);
                    if (frame) {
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
            
            // The doll: its parts, each solid (Maynard, 12-16), tight round its boxes, not
            // named (Maynard, 12-18), joined to the part it's on by a thick line of the same
            // (the back's too; no outline round it all, "YOU"); a part it's lost faded
            // (Straight across the gap between them, where both their edges are straight,
            // clear of their rounded corners, as near the part's middle as that is:
            // Maynard, 12-16, no gap where it meets either; else from nearest to nearest)
            const LINE = 6, RADIUS = 6, CLEAR = RADIUS + LINE / 2,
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
                roundRect(d.x, d.y, d.w, d.h, RADIUS);
                ctx.fill();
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
                if (b.tag) {
                    ctx.fillStyle = partInk;
                    ctx.font = `600 9px ${font}`;
                    ctx.textAlign = 'center';
                    ctx.textBaseline = 'middle';
                    // (A little wider than its box, if it must be, Maynard, 12-16: "necklace",
                    // not squeezed; its neighbours' are short)
                    ctx.fillText(b.tag, d.x + d.w / 2, d.y + d.h + TAG_H / 2, B + 8);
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
            
            // The seven hexes, side by side, their outlines one (Maynard, 12-16), each with
            // which way it is (not the piece's own) and how many things are there, at the
            // top (see RagdollControl's hexesOf); what's marked, over its neighbours' lines
            const cy = size.hexY, cx = size.hexX, marked = [],
                hexPath = (x, y) => {
                    ctx.beginPath();
                    for (let i = 0; i < 6; i++) {
                        const t = Math.PI / 180 * (60 * i - 30);
                        ctx[i ? 'lineTo' : 'moveTo'](x + HEX_R * Math.cos(t), y + HEX_R * Math.sin(t));
                    }
                    ctx.closePath();
                };
            for (const h of snap.hexes) {
                const [dx, dy] = HEX_AT[h.dir + 1], x = cx + dx * HEX_R, y = cy + dy * HEX_R,
                    key = 'hex:' + h.dir, res = fb?.get(key), chosen = h.dir === self._hexSel,
                    // (What's in the way, a door that's shut, as a wall is, named for it:
                    // Maynard, 12-16)
                    alpha = (fb && res && !res.ok) || (!h.reach && !h.wall && !h.blocked) ? 0.4 : 1,
                    label = h.wall ? i18n('rag-hex-wall-short') : h.blocked ? h.blocked.toLowerCase() : h.short;
                ctx.save();
                ctx.globalAlpha = alpha;
                hexPath(x, y);
                ctx.fillStyle = h.wall || h.blocked ? line : boxBg;
                ctx.fill();
                if (h.source) {
                    ctx.fillStyle = css('--rag-water');
                    ctx.fill();
                }
                ctx.strokeStyle = line;
                ctx.lineWidth = 1;
                if (h.down) ctx.setLineDash([4, 3]);
                ctx.stroke();
                ctx.setLineDash([]);
                ctx.textAlign = 'center';
                ctx.textBaseline = 'middle';
                // (Its label clear of the outline, marked or not: Maynard, 12-16)
                if (label) {
                    ctx.fillStyle = muted;
                    ctx.font = `10px ${font}`;
                    ctx.fillText(label, x, y - 18, 1.5 * HEX_R);
                }
                if (h.count) {
                    ctx.fillStyle = ink;
                    ctx.font = `600 15px ${font}`;
                    ctx.fillText(String(h.count), x, y + 3);
                }
                ctx.restore();
                if (chosen || res?.ok) marked.push({x, y, alpha, chosen, hover:hover === key});
            }
            for (const m of marked) {
                ctx.save();
                ctx.globalAlpha = m.alpha;
                hexPath(m.x, m.y);
                ctx.strokeStyle = m.chosen ? selColor : ok;
                ctx.lineWidth = m.chosen ? 3 : m.hover ? 3.5 : 2;
                ctx.stroke();
                ctx.restore();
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
                    ` data-hex="${h.dir}"${h.ground ? ` data-drop="hex:${h.dir}"` : ''} aria-label="${esc(this._hexText(h))}"></button>`;
            }
            this._els.hits.innerHTML = html;
        },
        
        /** @private The target at the page point (x, y), its key (see RagdollControl's
            planFor), or null: what's there, or, if that's no target for what's moving,
            what it's in (Maynard, 12-16: a container's row that can't take it, Carrying
            round it, where a shop's things are bought). */
        _targetAt: function(x, y) {
            const el = document.elementFromPoint(x, y);
            let at = el && this._root.contains(el) ? el.closest('[data-drop]') : null;
            while (at && this._fb && !this._fb.has(at.dataset.drop)) at = at.parentElement.closest('[data-drop]');
            return at?.dataset.drop ?? null;
        },
        
        // ---- Moving things ----
        
        /** @private Moves the thing id to the target key names: a stack, as many as you
            choose (see QuantityDialog), or with all (Shift), all that fit. */
        _moveTo: function(id, key, all) {
            // (Shift: all of a stack; one thing, on a box, in place of what's there, Maynard,
            // 12-16, not into it)
            const self = this, {quantityTo, drop} = self._opts,
                q = all ? null : quantityTo(id, key),
                replace = all && !self._snap.items.get(id)?.stack,
                done = count => {
                    const r = drop(id, key, count, replace);
                    if (self._isOpen && !r.done) self.refresh();
                };
            self._moving = null;
            self._fb = null;
            self._hover = null;
            self._hideTip();
            if (!q || q.fits <= 1) {
                done();
            } else {
                self._quantityDialog ??= new pkg.QuantityDialog(self.getRoot());
                self._quantityDialog.show({
                    title:i18n('dlg-qty-' + q.action),
                    text:q.text ?? i18n(q.fits < q.count ? 'qty-text-fits' : 'qty-text', q.label, q.count, q.fits),
                    max:q.fits,
                    onConfirm:count => done(count),
                    returnFocus:self._focusBack
                });
                self.refresh();
            }
        },
        
        /** @private Starts moving the thing id (Move): its targets lit, till one's clicked
            (or Esc). */
        _startMove: function(id) {
            this._moving = id;
            this._doing = null;
            this.refresh();
        },
        
        /** @private Stops dragging (or moving). */
        _endDrag: function() {
            this._press = null;
            this._scrollBy = 0;
            if (this._drag) {
                this._drag = null;
                this._ghost.style.display = 'none';
            }
            this._hideTip();
        },
        
        /** @private With something dragged near the top or bottom of the canvas, as it
            scrolls (Maynard, 12-16: the window too short for it all), scrolls it that way,
            faster nearer its edge, till it's dragged away or let go: the hexes got at so. */
        _edgeScroll: function(x, y) {
            const self = this, stage = self._els.stage, r = stage.getBoundingClientRect(), EDGE = 40,
                over = x >= r.left && x <= r.right && stage.scrollHeight > stage.clientHeight;
            self._scrollBy = !over ? 0 : y > r.bottom - EDGE && y < r.bottom + EDGE ? Math.ceil((y - r.bottom + EDGE) / 5) :
                y < r.top + EDGE && y > r.top - EDGE ? -Math.ceil((r.top + EDGE - y) / 5) : 0;
            if (self._scrollBy && !self._scrolling) {
                const step = () => {
                    if (!self._drag || !self._scrollBy) {
                        self._scrolling = 0;
                        return;
                    }
                    stage.scrollTop += self._scrollBy;
                    self._scrolling = requestAnimationFrame(step);
                };
                self._scrolling = requestAnimationFrame(step);
            }
        },
        
        _showTip: function(x, y, text, kind = '') {
            const tip = this._tip;
            if (!text) return this._hideTip();
            tip.textContent = text;
            tip.className = 'hc-rag-tip' + (kind ? ' ' + kind : '');
            tip.style.display = 'block';
            tip.style.left = Math.min(x + 14, globalThis.innerWidth - 300) + 'px';
            tip.style.top = (y + 18) + 'px';
        },
        
        _hideTip: function() {
            this._tip.style.display = 'none';
            this._tipAt = null;
        },
        
        /** @private The feedback for the target key names, as a tip by (x, y). */
        _feedbackTip: function(key, x, y) {
            // (With Shift, one thing on a box: what it would do in place of what's there)
            const id = this._drag?.id ?? this._moving,
                r = this._shift && id != null && key.startsWith('slot:') && !this._snap.items.get(id)?.stack ?
                    this._opts.target(id, key, true) : this._fb?.get(key);
            if (r) {
                this._showTip(x, y, r.text, r.ok ? (r.warn ? 'warn' : 'ok') : 'bad');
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
        
        /** @private A hex (h: see RagdollControl's hexesOf), and what's there, in words. */
        _hexText: function(h) {
            const snap = this._snap,
                names = h.sections.flatMap(ref => snap.holders.get(ref).note ? [] :
                    snap.holders.get(ref).items.map(id => snap.items.get(id).name));
            return cap(h.label) + ': ' + (h.wall ? i18n('rag-hex-wall') : h.blocked ? i18n('rag-hex-blocked', h.blocked) :
                !h.reach ? i18n('rag-hex-out') :
                [...h.fixture ? [h.fixture] : [], ...h.party ? [h.party] : [], ...names].join(', ') || i18n('rag-nothing'));
        },
        
        /** @private What the hit button el is over (see _renderHits), in words. */
        _hoverText: function(el) {
            const d = el.dataset, snap = this._snap;
            if (d.box) {
                const b = this._lay.rects.get(d.box), id = snap.doll.use.get(d.box);
                return b ? this._boxText(b, id != null ? snap.items.get(id) : null) : '';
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
                // (What's dragged, as its box shows it: Maynard, 12-16)
                self._ghost.innerHTML = `<span class="hc-rag-gbox">${glyphHtml(info.glyph)}</span>`;
                self._ghost.style.display = 'block';
                self._renderAreas();
                self._draw();
            }
            if (self._drag) {
                e.preventDefault();
                self._ghost.style.left = e.clientX + 'px';
                self._ghost.style.top = e.clientY + 'px';
                self._edgeScroll(e.clientX, e.clientY);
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
                return;
            }
            const hit = self._els.stage.contains(e.target) ? e.target.closest('.hc-rag-hit') : null;
            if (self._els.stage.contains(e.target)) {
                if (self._moving != null) {
                    const key = hit?.dataset.drop ?? null;
                    if (key !== self._hover) {
                        self._hover = key;
                        self._draw();
                    }
                    if (key) {
                        self._feedbackTip(key, e.clientX, e.clientY);
                    } else {
                        self._hideTip();
                    }
                } else if (hit) {
                    self._showTip(e.clientX, e.clientY, self._hoverText(hit));
                } else {
                    self._hideTip();
                }
            } else if (self._moving != null && self._root.contains(e.target)) {
                const key = self._targetAt(e.clientX, e.clientY);
                if (key) {
                    self._feedbackTip(key, e.clientX, e.clientY);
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
            row of what's in it the same), the lists' headings (sorting) and ▸ / ▾, the
            buttons, and while moving, where it goes. */
        _click: function(e) {
            const self = this;
            if (self._swallow) return;
            const el = e.target.closest('button, [data-say], [data-drop], [data-pick]');
            if (!el || !self._root.contains(el)) return;
            const d = el.dataset;
            // (Moving: what's clicked, if it's a target, is where it goes; a row that isn't,
            // nothing)
            if (self._moving != null && d.act !== 'move') {
                const target = e.target.closest('[data-drop]');
                if (target) {
                    self._moveTo(self._moving, target.dataset.drop, e.shiftKey);
                    return;
                }
                if (d.pick) return;
            }
            if (el.classList.contains('disabled')) return;
            // (Viewing only, it's only selected, opened and sorted)
            if (self._opts.viewOnly && (d.fit || d.act || d.hex != null)) return;
            // (What's being done: its sentence's buttons, and the Action column's: Maynard,
            // 12-19, see _renderSay)
            if (d.say) {
                const doing = self._doing;
                if (d.say === 'do') {
                    self._do();
                } else if (d.say === 'once') {
                    // (At once, or not: a preference, see hc.cfg.ACT_AT_ONCE)
                    pkg.settings.set('actAtOnce', !pkg.cfg.ACT_AT_ONCE);
                    self._renderSay();
                    self._root.querySelector('[data-say="once"]')?.focus({preventScroll:true});
                } else if (d.say === 'cancel') {
                    self._doing = null;
                    self.refresh();
                } else if (d.say === 'clear') {
                    doing[d.role] = null;
                    doing.ml = null;
                    self._amountOpen = false;
                    self.refresh();
                } else if (d.say === 'amount') {
                    self._amountOpen = !self._amountOpen;
                    self._renderSay();
                }
            } else if (d.end) {
                self._doing[self._ends.role] = d.end;
                self._doing.ml = null;
                self._amountOpen = false;
                self._settle();
            } else if (d.fit) {
                self._moveTo(+d.fit, 'slot:' + d.box, e.shiftKey);
            } else if (d.box) {
                // (What's in it, if anything is, its row shown: Maynard, 12-16)
                const id = self._snap.doll.use.get(d.box), info = id != null ? self._snap.items.get(id) : null;
                if (info && !info.innate) {
                    self._selA = {item:id, box:d.box};
                    self._show(id);
                } else {
                    self._selA = {box:d.box};
                }
                self.refresh();
            } else if (d.pick) {
                if (d.pick === 'a') {
                    self._selA = {item:+d.item};
                } else {
                    // (A hex's cell itself, or something there)
                    self._selB = d.cell ? {cell:d.cell} : {item:+d.item};
                }
                self.refresh();
            } else if (d.hex != null) {
                self._hexSel = +d.hex;
                self.refresh();
            } else if (d.act) {
                self._act(d.act, d.id != null ? +d.id : null, d, e.shiftKey);
            } else if (d.toggle) {
                // (What's in it, shown or hidden, and kept so: see Items.toggleExpanded;
                // with Shift, what's in that too, all the way down, shown or hidden as it is:
                // Maynard, 12-19, to open or close a whole tree at once)
                const id = +d.toggle, items = self._snap.items, open = !items.get(id)?.expanded;
                self._opts.onToggle(id);
                if (e.shiftKey) {
                    for (const x of self._descendants(id)) {
                        const info = items.get(x);
                        if (info.container && !!info.expanded !== open) self._opts.onToggle(x);
                    }
                }
                self.refresh();
            } else if (d.sort) {
                const sort = self._sort;
                self._sort = {id:d.sort, ascending:sort?.id === d.sort ? !sort.ascending : true};
                self.refresh();
            }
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
                self._reveal = id;
            } else {
                self._hexSel = dir;
                self._selB = {item:id};
            }
            self.refresh();
            return true;
        },
        
        /** @private A card's button: action on the thing id (data: the button's, with ref,
            to, on), with Shift for all of a stack. */
        _act: function(action, id, data, all) {
            const self = this, opts = self._opts;
            if (action === 'move') {
                if (self._moving === id) {
                    self._moving = null;
                    self.refresh();
                } else {
                    self._startMove(id);
                }
            } else if (action === 'verb') {
                self._startVerb(data.verb, data.role, data.key);
            } else if (action === 'dropTo') {
                self._moveTo(id, data.to, all);
            } else if (['take', 'drop', 'buy', 'sell'].includes(action)) {
                // (Of a stack, how many, asked: see QuantityDialog)
                const q = all ? null : opts.quantity(action, id);
                if (!q || q.fits <= 1) {
                    opts.onAction(action, id);
                } else {
                    self._quantityDialog ??= new pkg.QuantityDialog(self.getRoot());
                    self._quantityDialog.show({
                        title:i18n('dlg-qty-' + action),
                        text:q.text ?? i18n(q.fits < q.count ? 'qty-text-fits' : 'qty-text', q.label, q.count, q.fits),
                        max:q.fits,
                        onConfirm:count => opts.onAction(action, id, null, count),
                        returnFocus:self._focusBack
                    });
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
        contains: function(el) {return this._root.contains(el);}
    });
})(hc);
