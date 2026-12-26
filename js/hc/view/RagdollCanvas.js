(pkg => {
    'use strict';
    
    const {theme:{padding}} = pkg,
        {
            GLYPH_IN, B, TAG_H, HEX_R, LABEL_GAP, DIM, MIN_SCALE, RIGHT_MIN, FRAME_IN, UP, HEX_AT, stillMotion, esc,
            isLight, mixOf, iconPicture
        } = pkg.ragdollKit;
    
    /*  What's dropped or put on hex h (see RagdollControl's hexesOf) goes to: {key (the
        target's: see RagdollControl's planFor), drop (whether anything can)}: the piece of
        yours on it, to give it to (Maynard, 12-26: it went on the ground under it), else its
        ground. */
    const hexTarget = h => h.party ? {key:'holder:' + h.party, drop:true} : {key:'hex:' + h.dir, drop:!!h.ground};
    
    /*  The Inventory's canvas (Maynard, 12-20: split out of Ragdoll.js, which includes
        it): its size, fitted to the window, the doll and the seven hexes drawn on it, and
        the buttons over them, to click, drag to and read. */
    pkg.RagdollCanvas = new JS.Module('RagdollCanvas', {
        // ---- The canvas ----
        
        /** @private Sizes it all to fit the window: the canvas scaled down to leave the
            areas room beside it, if it has to be (Maynard, 12-16: by the width alone, the
            doll as big as it can be; too high for the window, it scrolls), and what's
            left of the sheet's width the list's (Maynard, 12-26). Nothing done changes the doll's size, only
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
                        {key} = hexTarget(h),
                        // (What could be the end that's lacked goes by its hex: see refresh)
                        res = fb?.get(key) ?? fb?.get('hex:' + h.dir), chosen = h.dir === self._hexSel,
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
                    ` data-hex="${h.dir}"${hexTarget(h).drop ? ` data-drop="${esc(hexTarget(h).key)}"` : ''} aria-label="${esc(this._hexText(h, true))}"></button>`;
            }
            this._els.hits.innerHTML = html;
        }
    });
})(hc);
