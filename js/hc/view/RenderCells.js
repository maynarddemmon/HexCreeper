(pkg => {
    'use strict';
    
    /*  What stands on a cell, drawn (see RenderTerrain.js: drawTerrain draws each with its cell):
        features as prisms, doors, heal and harm tiles, teleporters and ground markers. */
    const V = pkg.view,
        {ctx, game, cam, css, worldToScreen, scaleAt, cellZ, cutZ, cellCenter, addCellPath} = V,
        
        {cfg:{ANIM, TELEPORTER}, FIXTURE_HEAL, FIXTURE_FEATURE, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        
        {
            CORNERS, HEX_APOTHEM, HEX_RADIUS, addPoly, cutColor, dataColor, drawDamage, litColor, sizeAt, turning
        } = pkg.renderKit,
        
        /*  Clips what's drawn next to faces ([x0, y0, ...] each, on the screen; undone by
            ctx.restore()): so the strokes along their edges, out of sight, don't reach past
            them, where the fog's dimming over them wouldn't cover them (see
            RenderTerrain.drawTerrain). */
        clipTo = faces => {
            ctx.save();
            ctx.beginPath();
            for (const q of faces) addPoly(q);
            ctx.clip();
        },
        
        // Where a heal or harm tile's magnitude goes, from its center, in cells (and
        // its other numbers, mirrored; see drawTileLabels).
        TILE_LABEL_OFFSET = [0.3, 0.32],
        
        // What a fixture holds (see drawFeature): its pool, full, this much of its top across,
        // and at least this strong (a see-through fluid's too, so it shows on stone)
        HELD_SIZE = 0.85,
        HELD_MIN_ALPHA = 0.7,
        
        // How thick a door is drawn (see footprintsOf), in world units (a hex is one across)
        DOOR_THICK = 0.12,
        
        // A crack's points along it, ends and all, and how thick its glow is, of it (see
        // crackOf).
        CRACK_POINTS = 7,
        CRACK_GLOW = 0.35,
        // How thick a ramp's or a bridge's deck is drawn (see drawDeck), in meters
        DECK_THICK = 0.15,
        // The angle (radians, on the board) of the way from a cell toward the one next to it
        // in direction d (see hex.dirs)
        dirAngle = d => {
            const [wx, wy] = pkg.hex.center(...pkg.hex.dirs[((d % 6) + 6) % 6]);
            return Math.atan2(wy, wx);
        },
        
        /*  The line feature t (its kind's, kind) is drawn along, as an angle (see dirAngle): a
            door's, along the wall it's in (as its sides: see Fixtures.js, orientable); a rect
            that faces a way, across its facing; one that doesn't, along the walls round it
            (two opposite each other), else toward one, else along the first direction. */
        axisOf = (t, kind) => {
            const f = t.facing ?? 0;
            if (kind.shape === 'door') return dirAngle(f + 2);
            if (kind.orientable) return dirAngle(f) + Math.PI / 2;
            const wallAt = d => {
                const [dx, dy] = pkg.hex.dirs[d % 6], n = game.terrainAt(t.x + dx, t.y + dy);
                return !!n && (game.mapAt(n.x, n.y) ?? game.gameMap).classOf(n) === 'wall';
            };
            for (let d = 0; d < 3; d++) if (wallAt(d) && wallAt(d + 3)) return dirAngle(d);
            for (let d = 0; d < 6; d++) if (wallAt(d)) return dirAngle(d);
            return 0;
        },
        
        /*  A crack's footprints (see Fixtures.js, shape), feature t's (its kind's, kind):
            a jagged line through its cell's middle at angle a (see axisOf), as long as a
            rect of its size, zig-zagging like an irregular lightning bolt (CRACK_POINTS
            points along it, each but its ends turned aside, the other way from the last, by
            from 0.6 to 1.4 of its depth, and a little along it, its own way, by its cell), as
            thick as its depth in the middle and thinning to points at its ends: its outline,
            and its glow (CRACK_GLOW as thick, down its middle). Each the points round it
            (world units, from its cell's middle). */
        crackOf = (t, kind, a) => {
            const rng = pkg.makeRng(pkg.hashString('crack|' + t.x + ',' + t.y)),
                n = CRACK_POINTS,
                half = kind.size * HEX_APOTHEM,
                thick = kind.depth * HEX_APOTHEM,
                pts = Array.from({length:n}, (_, i) => {
                    const u = i / (n - 1),
                        inner = i > 0 && i < n - 1;
                    return [
                        -half + 2 * half * u + (inner ? (rng() - 0.5) * half / n : 0),
                        inner ? (i % 2 ? 1 : -1) * thick * (0.6 + 0.8 * rng()) : 0,
                        thick * Math.pow(Math.sin(Math.PI * u), 0.75)
                    ];
                }),
                cos = Math.cos(a), sin = Math.sin(a),
                // (Its outline at part k of its thickness: down one side, back up the other)
                outline = k => {
                    const one = [], other = [];
                    pts.forEach(([x, y, w], i) => {
                        const [px, py] = pts[Math.max(0, i - 1)], [nx, ny] = pts[Math.min(n - 1, i + 1)],
                            l = Math.hypot(nx - px, ny - py) || 1,
                            ox = -(ny - py) / l * w * k, oy = (nx - px) / l * w * k;
                        one.push([x + ox, y + oy]);
                        other.push([x - ox, y - oy]);
                    });
                    return [...one, ...other.slice(1, -1).reverse()]
                        .map(([px, py]) => [px * cos - py * sin, px * sin + py * cos]);
                };
            return [outline(1), outline(CRACK_GLOW)];
        },
        
        /*  The footprints of feature t (its kind's, kind), each the points round it (world
            units, from its cell's middle), with how high it stands (meters; how much of its
            height: see Fixtures.fixtureHeight), and, for one in its kind's edge color, 'edge':
            [[points, height, color]]. One but for a crack (its glow, in its edge color, over
            it: see crackOf) or a door (see Fixtures.js, shape):
            shut, a thin box across its cell along the wall it's in, edge to edge; open, swung
            from that line's first end round into the cell's back half; barred, a shorter bar
            behind it, half as high. */
        footprintsOf = (t, kind) => {
            const size = kind.size, a = axisOf(t, kind), cos = Math.cos(a), sin = Math.sin(a),
                turn = pts => pts.map(([px, py]) => [px * cos - py * sin, px * sin + py * cos]),
                box = (half, deep) => turn([[-half, -deep], [half, -deep], [half, deep], [-half, deep]]),
                h = game.fixtureHeight(t);
            switch (kind.shape) {
                case 'circle':
                    return [[Array.from({length:16}, (_, i) => {
                        const r = size * HEX_APOTHEM, u = 2 * Math.PI * i / 16;
                        return [r * Math.cos(u), r * Math.sin(u)];
                    }), h]];
                case 'square':
                    return [[box(0.75 * size * HEX_APOTHEM, 0.75 * size * HEX_APOTHEM), h]];
                case 'triangle':
                    return [[[0, 1, 2].map(i => {
                        const u = a - Math.PI / 2 + 2 * Math.PI * i / 3;
                        return [size * HEX_RADIUS * Math.cos(u), size * HEX_RADIUS * Math.sin(u)];
                    }), h]];
                case 'rect':
                    return [[box(size * HEX_APOTHEM, kind.depth * HEX_APOTHEM), h]];
                case 'crack': {
                    const [outline, glow] = crackOf(t, kind, a);
                    return [[outline, h], [glow, h, 'edge']];
                }
                case 'door': {
                    const thick = DOOR_THICK / 2;
                    if (!t.state?.open) {
                        const out = [[box(HEX_APOTHEM, thick), h]];
                        if (t.state?.barred) {
                            // (Behind it: toward its back, the side its facing points away from)
                            const [bx, by] = pkg.hex.center(...pkg.hex.dirs[((t.facing ?? 0) + 3) % 6]),
                                off = 3 * thick / Math.hypot(bx, by);
                            const bar = box(0.6 * HEX_APOTHEM, thick / 2);
                            out.push([bar.map(([px, py]) => [px + bx * off, py + by * off]), h / 2]);
                        }
                        return out;
                    }
                    // (Swung round from its first end into the cell's back half)
                    const f = t.facing ?? 0,
                        [k1x, k1y] = pkg.hex.center(...pkg.hex.dirs[(f + 3) % 6]),
                        [k2x, k2y] = pkg.hex.center(...pkg.hex.dirs[(f + 4) % 6]),
                        back = Math.atan2(k1y + k2y, k1x + k2x),
                        [hx, hy] = [HEX_APOTHEM * cos, HEX_APOTHEM * sin],
                        bc = Math.cos(back), bs = Math.sin(back), len = 0.85 * 2 * HEX_APOTHEM;
                    return [[[[0, -thick], [len, -thick], [len, thick], [0, thick]]
                        .map(([px, py]) => [hx + px * bc - py * bs, hy + px * bs + py * bc]), h]];
                }
                default:
                    return [[CORNERS.map(([cx, cy]) => [cx * size, cy * size]), h]];
            }
        },
        
        /*  Draws a prism on cell (x, y): footprint foot (points round it, world units from its
            middle) on the cell's top, z0 (meters) up, standing h meters (none: flat), its top
            taper smaller (see Fixtures.js); cut off where the board is (see View.cutZ), its
            top then a cut face; its sides toward the camera (over the middle of the view)
            lit or shaded as the light has them (see litColor), its top in fill (no outline).
            Each top and side drawn kept for the pointer, as the cell's (see
            View.drawn), and put in faces, if given ([x0, y0, ...] on the screen: the cell's out
            of sight; then nothing's drawn past them, see clipTo). Returns its top's middle, on
            the screen, and a hex's size there. */
        drawPrism = (x, y, foot, z0, h, taper, fill, faces) => {
            const [wx, wy] = pkg.hex.center(x, y),
                full = z0 + h,
                z1 = Math.min(full, cutZ()),
                k = h > 0 ? 1 - taper * Math.max(0, z1 - z0) / h : 1,
                base = foot.map(([px, py]) => worldToScreen(wx + px, wy + py, z0)),
                top = foot.map(([px, py]) => worldToScreen(wx + px * k, wy + py * k, z1)),
                path = pts => {
                    ctx.beginPath();
                    pts.forEach(([sx, sy], i) => {
                        if (i) {
                            ctx.lineTo(sx, sy);
                        } else {
                            ctx.moveTo(sx, sy);
                        }
                    });
                    ctx.closePath();
                };
            // (A side shows if it turns the same way round on the screen as its footprint does
            // on the board, as its top does: a tapered one's, leaning back, can show from
            // above. Each edged in its own color, when it's drawn solid, so no seams show
            // between them.)
            const n = foot.length,
                turns = pts => pts.reduce((v, [ax, ay], i) => {
                    const [bx, by] = pts[(i + 1) % pts.length];
                    return v + ax * by - bx * ay;
                }, 0),
                way = Math.sign(turns(foot)),
                sides = [];
            if (z1 - z0 > 0.01) {
                for (let i = 0; i < n; i++) {
                    const quad = [base[i], base[(i + 1) % n], top[(i + 1) % n], top[i]];
                    if (turns(quad) * way > 0) sides.push([i, quad]);
                }
            }
            if (faces) {
                faces.push(...sides.map(([, quad]) => quad.flat()), top.flat());
                clipTo(faces.slice(-sides.length - 1));
            }
            if (sides.length) {
                const seams = ctx.globalAlpha === 1;
                for (const [i, quad] of sides) {
                    const [ax, ay] = foot[i], [bx, by] = foot[(i + 1) % n],
                        l = Math.hypot(bx - ax, by - ay) || 1,
                        // (Outward)
                        nx = (by - ay) / l * way,
                        ny = (ax - bx) / l * way;
                    path(quad);
                    ctx.fillStyle = litColor(fill, nx, ny);
                    ctx.fill();
                    if (seams) {
                        ctx.lineWidth = 1;
                        ctx.strokeStyle = ctx.fillStyle;
                        ctx.stroke();
                    }
                    V.addDrawn(x, y, quad.flat());
                }
            }
            path(top);
            ctx.fillStyle = full > z1 + 1e-9 ? cutColor(fill) : fill;
            ctx.fill();
            V.addDrawn(x, y, top.flat());
            if (faces) ctx.restore();
            return [worldToScreen(wx, wy, z1), cam.size * scaleAt(z1)];
        },
        
        // A feature (a fixture that does nothing when entered: see Fixtures.js) standing on
        // its cell, as high as its kind's height, in its kind's colors (else a solid's): each
        // of its footprints (see footprintsOf) a prism (see drawPrism); faint if it isn't in
        // the way (fainter still if it's been harvested, till it grows back: see
        // SkillUses.js); a keyhole (a dot in its edge color) on its top if it's locked; what
        // it holds, if it holds a liquid (a font: see Fixtures.js, holds), a round pool on its
        // top, as much of it as it's full, in its main fluid's spill color (see
        // items.json5); with its HP bar once it's damaged. Each top and side drawn put in
        // faces, if given (see drawPrism).
        drawFeature = (t, faces) => {
            const kind = game.fixtureType(t),
                fill = dataColor(kind.fillColor, '--solid'),
                edge = dataColor(kind.borderColor, '--solid-edge'),
                s = sizeAt(t.x, t.y),
                z0 = cellZ(t.x, t.y);
            ctx.globalAlpha = kind.shape === 'door' || game.fixtureBlocks(t.x, t.y) ? 1 :
                kind.harvest && !t.state?.grown ? 0.25 : 0.6;
            let topAt = null;
            for (const [foot, h, color] of footprintsOf(t, kind)) {
                const drawn = drawPrism(t.x, t.y, foot, z0, h, kind.taper, color === 'edge' ? edge : fill, faces);
                topAt ??= drawn;
            }
            ctx.globalAlpha = 1;
            const holds = kind.holds, held = holds ? game.heldMl(t) : 0;
            if (held > 0 && topAt) {
                const [[cx, cy], ts] = topAt,
                    main = pkg.Parts.main(t.liquid),
                    spill = pkg.items.get(main)?.spill,
                    full = Math.sqrt(Math.min(1, held / holds.capacity)),
                    r = ts * kind.size * HEX_APOTHEM * (1 - kind.taper) * HELD_SIZE * full;
                ctx.beginPath();
                ctx.arc(cx, cy, r, 0, 2 * Math.PI);
                ctx.globalAlpha = Math.max(HELD_MIN_ALPHA, spill?.opacity ?? 1);
                ctx.fillStyle = spill?.color ?? css('--solid');
                ctx.fill();
                ctx.globalAlpha = 1;
            }
            if (t.state?.locked && topAt) {
                const [[cx, cy], ts] = topAt;
                ctx.beginPath();
                ctx.arc(cx, cy, Math.max(1.5, ts * 0.07), 0, 2 * Math.PI);
                ctx.fillStyle = edge;
                ctx.fill();
            }
            // (A creature generator's, from the first: Maynard, 12-11, it's an enemy)
            if (t.hp != null) drawDamage(t, t.hp, kind.hp ?? t.hp, s, !!kind.spawner);
        },
        
        /*  Ramp or bridge t's deck (see Fixtures.js, ramp), on the screen: [[sx, sy, z]...],
            its corners, from its low end's edge's (at its low height) to its high end's (the
            opposite edge, at its high: a skewed rectangle across its cell, edge to edge), cut
            off where the board is (see View.cutZ). */
        deckCorners = t => {
            const [wx, wy] = pkg.hex.center(t.x, t.y),
                e = t.facing ?? 0,
                low = Math.min(t.low / STEPS, cutZ()), high = Math.min(t.high / STEPS, cutZ());
            return [[e, low], [e + 1, low], [e + 3, high], [e + 4, high]].map(([c, z]) => {
                const [cx, cy] = CORNERS[c % 6];
                return [wx + cx, wy + cy, z];
            });
        },
        
        /*  Ramp or bridge t's deck (see Fixtures.js, ramp; deckCorners), in its kind's
            colors: DECK_THICK thick below its top, its long sides that face the camera lit or
            shaded as the light has them (see litColor); deckLines lines across it, planks or
            blocks, in its edge color; with its HP bar once it's damaged. Its top kept for the
            pointer (see View.drawn), as its cell's; its top and the sides drawn put in faces,
            if given ([x0, y0, ...] on the screen: the cell's out of sight; then nothing's
            drawn past them, see clipTo). Returns its top's corners on the screen
            ([[sx, sy]...]). */
        drawDeck = (t, faces) => {
            const kind = game.fixtureType(t),
                fill = dataColor(kind.fillColor, '--solid'),
                edge = dataColor(kind.borderColor, '--solid-edge'),
                s = sizeAt(t.x, t.y),
                [wx, wy] = pkg.hex.center(t.x, t.y),
                corners = deckCorners(t),
                screen = ([x, y, z]) => worldToScreen(x, y, z),
                top = corners.map(screen),
                path = pts => {
                    ctx.beginPath();
                    pts.forEach(([sx, sy], i) => i ? ctx.lineTo(sx, sy) : ctx.moveTo(sx, sy));
                    ctx.closePath();
                };
            // Its long sides, down DECK_THICK, those facing the camera
            const sides = [];
            for (const [a, b] of [[1, 2], [3, 0]]) {
                const [ax, ay, az] = corners[a], [bx, by, bz] = corners[b],
                    mx = (ax + bx) / 2 - wx, my = (ay + by) / 2 - wy,
                    l = Math.hypot(mx, my) || 1;
                if (mx * (cam.x - wx - mx) + my * (cam.y - wy - my) <= 0) continue;
                sides.push([[screen(corners[a]), screen(corners[b]), screen([bx, by, bz - DECK_THICK]), screen([ax, ay, az - DECK_THICK])],
                    litColor(fill, mx / l, my / l)]);
            }
            // (Out of sight, nothing drawn past them: see clipTo)
            if (faces) {
                faces.push(...sides.map(([side]) => side.flat()), top.flat());
                clipTo(faces.slice(-sides.length - 1));
            }
            for (const [side, color] of sides) {
                path(side);
                ctx.fillStyle = color;
                ctx.fill();
            }
            path(top);
            ctx.fillStyle = fill;
            ctx.fill();
            // (Across it, from one long side to the other)
            const n = kind.deckLines;
            ctx.beginPath();
            for (let i = 1; i < n; i++) {
                const u = i / n,
                    at = (p, q) => screen(corners[p].map((v, j) => v + (corners[q][j] - v) * u));
                ctx.moveTo(...at(0, 3));
                ctx.lineTo(...at(1, 2));
            }
            ctx.lineWidth = Math.max(0.5, s * 0.015);
            ctx.strokeStyle = edge;
            ctx.stroke();
            path(top);
            ctx.lineWidth = Math.max(1, s * 0.03);
            ctx.stroke();
            V.addDrawn(t.x, t.y, top.flat());
            if (faces) ctx.restore();
            if (t.hp != null) drawDamage(t, t.hp, kind.hp ?? t.hp, s);
            return top;
        },
        
        // A fixture (Fixtures.js): heal, harm or a feature, once it's revealed. Over its
        // tile. A feature's tops and sides drawn are put in faces, if given (see drawPrism):
        // seen in perspective, they can reach past its cell.
        // A teleporter (see Teleporters.js): its hex tinted, and three open rings in it,
        // each smaller; on, they turn (at the time now), each the other way from the next,
        // with moves animated (see TELEPORTER: the frame asks to be drawn again, see
        // render); off, it's dim and they're still.
        drawTeleporter = (t, now) => {
            const s = sizeAt(t.x, t.y),
                [cx, cy] = cellCenter(t.x, t.y),
                spin = t.on && ANIM.on ? now / 1000 * TELEPORTER.SPIN * 2 * Math.PI : 0;
            if (spin) turning.on = true;
            ctx.save();
            if (!t.on) ctx.globalAlpha = 0.4;
            ctx.beginPath();
            addCellPath(t.x, t.y, 1);
            ctx.fillStyle = css('--teleporter-bg');
            ctx.fill();
            ctx.strokeStyle = css('--teleporter');
            ctx.lineWidth = Math.max(1, s * 0.035);
            for (let i = 0; i < 3; i++) {
                const r = s * (0.36 - i * 0.1), a = i * 2.1 + (i % 2 ? -spin : spin);
                ctx.beginPath();
                ctx.arc(cx, cy, r, a, a + Math.PI * 1.5);
                ctx.stroke();
            }
            ctx.restore();
        },
        
        drawFixture = (t, faces) => {
            if (t.revealedAt != null && t.type === FIXTURE_FEATURE) {
                drawFeature(t, faces);
            } else if (t.revealedAt != null) {
                const s = sizeAt(t.x, t.y),
                    [cx, cy] = cellCenter(t.x, t.y),
                    heal = t.type === FIXTURE_HEAL,
                    ink = css(heal ? '--heal' : '--harm');
                ctx.beginPath();
                addCellPath(t.x, t.y, 1);
                ctx.fillStyle = css(heal ? '--heal-bg' : '--harm-bg');
                ctx.fill();
                ctx.fillStyle = ink;
                if (heal) {
                    // A heart: two lobes meeting at a point below.
                    const w = s * 0.22 * 1.05;
                    ctx.beginPath();
                    ctx.moveTo(cx, cy + w * 0.95);
                    ctx.bezierCurveTo(cx - w * 1.45, cy + w * 0.1, cx - w * 0.95, cy - w * 1.1, cx, cy - w * 0.35);
                    ctx.bezierCurveTo(cx + w * 0.95, cy - w * 1.1, cx + w * 1.45, cy + w * 0.1, cx, cy + w * 0.95);
                    ctx.fill();
                } else {
                    // Harm: a drop of blood, pointed at the top and round below.
                    const arm = s * 0.22,
                        r = arm * 0.68,
                        by = cy + arm * 0.3,
                        tip = cy - arm * 1.1;
                    ctx.beginPath();
                    ctx.moveTo(cx, tip);
                    ctx.bezierCurveTo(cx + r * 0.3, by - r * 1.5, cx + r, by - r * 0.85, cx + r, by);
                    ctx.arc(cx, by, r, 0, Math.PI);
                    ctx.bezierCurveTo(cx - r, by - r * 0.85, cx - r * 0.3, by - r * 1.5, cx, tip);
                    ctx.fill();
                }
                if (s >= 22) drawFixtureLabels(t, cx, cy, s, ink);
            }
        },
        
        /*  The marker on a cell with things on the ground (see Items.js): a small bundle
            in its top left corner. */
        drawGround = g => {
            const s = sizeAt(g.x, g.y),
                [cx, cy] = cellCenter(g.x, g.y),
                [lx, ly] = TILE_LABEL_OFFSET,
                x = cx - lx * s,
                y = cy - ly * s,
                r = s * 0.11;
            ctx.beginPath();
            ctx.moveTo(x, y - r);
            ctx.lineTo(x + r, y);
            ctx.lineTo(x, y + r);
            ctx.lineTo(x - r, y);
            ctx.closePath();
            ctx.fillStyle = css('--item');
            ctx.fill();
            ctx.lineWidth = Math.max(1, s * 0.025);
            ctx.strokeStyle = css('--item-ink');
            ctx.stroke();
        },
        
        /*  A fixture's numbers, in its corners: its magnitude bottom right
            (once shown; all that's left, for a magnitude of the whole pool), what's left in
            it bottom left (with showPool; ∞ for an infinite pool) and, for a countdown, the
            turns left top right. */
        drawFixtureLabels = (t, cx, cy, s, ink) => {
            const [lx, ly] = TILE_LABEL_OFFSET,
                type = game.fixtureType(t),
                turnsLeft = game.turnsLeft(t),
                label = (text, x, y, align, baseline, size) => {
                    ctx.font = `700 ${Math.round(s * size)}px ui-sans-serif, system-ui, sans-serif`;
                    ctx.textAlign = align;
                    ctx.textBaseline = baseline;
                    ctx.fillText(text, x, y);
                };
            ctx.fillStyle = ink;
            if (t.shown) {
                label(String(t.magnitude ?? t.pool), cx + s * lx, cy + s * ly, 'right', 'bottom', 0.22);
            }
            ctx.globalAlpha = 0.75;
            if (type.showPool) {
                label(t.pool == null ? '∞' : String(t.pool), cx - s * lx, cy + s * ly, 'left', 'bottom', 0.18);
            }
            if (turnsLeft != null) {
                label(String(turnsLeft), cx + s * lx, cy - s * ly, 'right', 'top', 0.18);
            }
            ctx.globalAlpha = 1;
        };
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {footprintsOf, drawTeleporter, drawFixture, drawGround, deckCorners, drawDeck});
})(hc);
