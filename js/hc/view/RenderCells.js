(pkg => {
    'use strict';
    
    /*  What stands on a cell, drawn (see RenderTerrain.js: drawTerrain draws each with its cell):
        features as prisms, doors, heal and harm tiles, teleporters and ground markers. */
    let shadeCanvas = null; // (Where fillShades merges shadows of more than one strength)
    
    const V = pkg.view,
        {ctx, game, cam, css, worldToScreen, scaleAt, cellZ, cutZ, cellCenter, addCellPath} = V,
        
        {cfg:{ANIM, TELEPORTER, SHADOW}, FIXTURE_HEAL, FIXTURE_FEATURE, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        
        {
            CORNERS, HEX_APOTHEM, HEX_RADIUS, addPoly, cutColor, cutToHex, dataColor, drawDamage, hullOf, litColor, rgbaOf,
            shadowDir, sizeAt, turning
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
        
        // What lies on a cell, drawn (see drawGround): how far toward a corner a groundIcon's
        // position (1 to 6) is, of the way; how far apart what's in a row is, of a cell; how
        // long the shadow of what stands up there is for each meter it stands, of a cell
        // (see shadowShape); the coins' radius, of a cell, how much higher each of their icons
        // stands them (meters), and how many sides they're drawn with (see drawCoins); a
        // pyramid's edge, of a cell, at the least and (all but) the most; how far clear of
        // each other a cluster of them is kept, foot and shadow, and how far from the
        // cell's middle they may reach, of a cell, how many ways round each is tried, and
        // how much smaller they're all drawn at a time when they can't be (see
        // pyramidLayout); a skull's radius at size 1 (a
        // bone's is half as long again, 4 of it), and a picture's width, of a cell
        GROUND_REACH = 0.5,
        ROW_STEP = 0.11,
        GROUND_SHADOW = 1,
        COIN_RADIUS = 0.09,
        COIN_THICK = 0.03,
        COIN_SIDES = 24,
        PYRAMID_MIN = 0.1,
        PYRAMID_MAX = 0.6,
        PYRAMID_GAP = 0.01,
        PYRAMID_REACH = 0.45,
        PYRAMID_TRIES = 12,
        PYRAMID_SHRINK = 0.85,
        SKULL_RADIUS = 0.07,
        SPRITE_ACROSS = 0.2,
        
        // What lies on a cell with no groundIcon, a heap of its icons lying flat (Maynard,
        // 12-18: see drawHeap): an icon's width, of a cell, and how thick its lines are (of
        // its 24); how far apart they're scattered, of a cell, and turned, radians; how
        // much higher each lies than the one under it (meters); the most in a heap; where
        // it goes (positions, as a groundIcon's: the first free); and how big a cell's
        // drawn, px across, for it to be (smaller: the diamond)
        HEAP_ACROSS = 0.3,
        HEAP_LINE = 1.5,
        HEAP_SPREAD = 0.34,
        HEAP_TURN = 1.2,
        HEAP_THICK = 0.02,
        HEAP_MAX = 12,
        HEAP_SPOTS = [0, 1, 4, 6, 3, 2, 5],
        HEAP_MIN_SIZE = 28,
        
        // How thick what lies on a cell is outlined, of a cell (at least ITEM_LINE_MIN px):
        // thin, all of it, so it's told from a fixture at a glance, outlined thicker (see
        // drawPrism: Maynard, 12-13)
        ITEM_LINE = 0.008,
        ITEM_LINE_MIN = 0.75,
        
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
        
        /*  How what lies on a cell's ground (g: see Items.js) is drawn (Maynard, 12-13):
            {shadows ([{alpha, points}]: what casts them, see shadowShape, and how strong,
            of 1), under (draws what lies flat, the heap, once: the shadows fall on it,
            Maynard, 12-18), draw (draws the rest, but not its shadows: see drawGround)}.
            What has no groundIcon is a heap of its icons lying flat (see drawHeap) at the
            first of HEAP_SPOTS nothing else is at: as many of each icon as
            groundIconCount of how many have it (see Items.groundIcons' flat), the most
            on top, each scattered and turned the same way every time, by its cell; on a
            cell drawn smaller than HEAP_MIN_SIZE, the diamond. Each
            group of what's drawn the same way (see Items.groundIcons) at its position (0
            its middle, 1 to 6 GROUND_REACH of the way to each of its corners, from the
            top round to the right): its one picture, once it's loaded; else its shape,
            each icon its own picture once that's loaded. Coins are one cylinder there, as
            high as there are icons (see drawCoins), and debris pyramids (see drawPyramids),
            each with its shadow; the rest a row from
            there toward the cell's middle (ROW_STEP apart, the first on top: skulls, then
            bones a little closer, each lying a different way, the same way every time, by
            its cell). If anything there has none, a diamond in its top left. */
        planGround = g => {
            const s = sizeAt(g.x, g.y),
                [wx, wy] = pkg.hex.center(g.x, g.y),
                shadows = [],
                [cx, cy] = cellCenter(g.x, g.y),
                {icons, flat, plain} = game.groundIcons(g.inventory.items),
                rng = pkg.makeRng((Math.imul(g.x, 73856093) ^ Math.imul(g.y, 19349663)) >>> 0),
                rows = new Map(),   // position -> {next (how far along the next goes), draws:[() => {...}]}
                stacks = [];        // [() => {...}]
            for (const {shape, position, picture, marks, piles} of icons) {
                const [px, py] = groundSpot(position),
                    [dx, dy] = rowStep(position),
                    row = rows.get(position) ?? {next:0, draws:[]},
                    // (Where the next along the row goes, and how far along the one after it does)
                    along = step => {
                        const n = row.next;
                        row.next += step;
                        return [cx + (px + dx * n) * s, cy + (py + dy * n) * s];
                    },
                    pic = picture && spriteOf(picture.path, s * SPRITE_ACROSS * picture.size, picture.color);
                rows.set(position, row);
                // (Or, coins or pyramids, the first one's own picture, once it's loaded)
                const m = marks[0],
                    own = !pic && (shape === 'coins' || shape === 'pyramid') && m?.sprite &&
                        spriteOf(m.sprite, s * SPRITE_ACROSS * m.size, m.color);
                if (shape === 'coins' && !pic) {
                    if (!own) {
                        const {h, foot} = coinsShape([px, py], marks);
                        shadows.push({alpha:1, points:foot.map(([fx, fy]) => [wx + fx, wy + fy, h])});
                    }
                    stacks.push(() => drawCoins(g.x, g.y, [px, py], marks, s));
                    continue;
                }
                if (shape === 'pyramid' && !pic) {
                    const turn = rng();
                    if (own) {
                        stacks.push(() => drawSprite(own, cx + px * s, cy + py * s));
                        continue;
                    }
                    const laid = pyramidsShape(piles, [px, py], turn);
                    // (As strong as any, what's clear too, so the cell's shadows are all as
                    // strong as each other, as a rule, and filled as one: see fillShades)
                    for (const q of laid) {
                        shadows.push({alpha:1, points:[...q.foot.map(([fx, fy]) => [wx + fx, wy + fy, 0]), [wx + q.x, wy + q.y, q.h]]});
                    }
                    stacks.push(() => drawPyramids(g.x, g.y, laid, s));
                    continue;
                }
                if (pic) {
                    const heap = shape === 'coins' || shape === 'pyramid',
                        [x, y] = heap ? [cx + px * s, cy + py * s] : along(1);
                    (heap ? stacks : row.draws).push(() => drawSprite(pic, x, y));
                    continue;
                }
                // (Bones each lying a different way: round by a golden turn from the last, give
                // or take; closer together than skulls)
                const turn = rng();
                marks.forEach((m, i) => {
                    const [x, y] = along(shape === 'bone' ? 0.7 : 1),
                        r = s * SKULL_RADIUS * m.size,
                        mine = m.sprite && spriteOf(m.sprite, s * SPRITE_ACROSS * m.size, m.color),
                        angle = Math.PI * (turn + i * 0.618 + (rng() - 0.5) * 0.15);
                    row.draws.push(mine ? () => drawSprite(mine, x, y) :
                        shape === 'skull' ? () => drawSkull(x, y, r, m.color) :
                            shape === 'bone' ? () => drawBone(x, y, r, m.color, angle) : () => {});
                });
            }
            // (The heap: each icon there, the fewest first, so what there's most of is on top)
            const small = s < HEAP_MIN_SIZE,
                spot = groundSpot(HEAP_SPOTS.find(at => !icons.some(i => (i.position ?? 0) === at)) ?? 0),
                heap = small ? [] : [...flat].reverse().flatMap(f => Array(f.marks).fill(f.icon)).slice(-HEAP_MAX)
                    .map(icon => ({
                        icon, dx:(rng() - 0.5) * HEAP_SPREAD, dy:(rng() - 0.5) * HEAP_SPREAD, turn:(rng() - 0.5) * HEAP_TURN
                    }));
            let heaped = false;
            const under = () => {
                    if (!heaped && heap.length) drawHeap(g.x, g.y, spot, heap);
                    heaped = true;
                },
                draw = () => {
                    ctx.lineWidth = itemLine(s);
                    for (const {draws} of rows.values()) {
                        for (let i = draws.length - 1; i >= 0; i--) draws[i]();
                    }
                    for (const d of stacks) d();
                    if (plain || (small && flat.length)) drawDiamond(cx, cy, s);
                };
            return {shadows, under, draw};
        },
        
        /*  The diamond on a cell's ground, drawn s px across, its middle at (cx, cy), for
            what lies there that has no groundIcon (see drawGround), in its top left. */
        drawDiamond = (cx, cy, s) => {
            const [lx, ly] = TILE_LABEL_OFFSET,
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
            ctx.lineWidth = itemLine(s);
            ctx.strokeStyle = css('--item-ink');
            ctx.stroke();
        },
        
        /*  What lies on a cell's ground (g), drawn (as plan has it, if it's planned: see
            planGround), with its shadows on the
            ground under it first, merged (see fillShades), unless shaded (they're drawn
            already, with the cell's: see RenderTerrain.drawTerrain); none if shadows are
            off, or the cell's drawn smaller than SHADOW.minSize. */
        drawGround = (g, shaded = false, plan = planGround(g)) => {
            // (What lies flat first, if it isn't yet: the shadows fall on it)
            plan.under();
            if (!shaded) {
                const shapes = groundShadows(g, plan);
                if (shapes.size) {
                    const z = V.pointZ(g.x, g.y);
                    fillShades(shapes, ([px, py]) => worldToScreen(px, py, z), SHADOW.color);
                }
            }
            plan.draw();
        },
        
        /*  The shadows of what lies on a cell's ground (g; plan, if it's planned: see
            planGround), each kept to the cell: alpha -> [shapes ([[x, y]...], world units)];
            none if shadows are off, or the cell's drawn smaller than SHADOW.minSize. */
        groundShadows = (g, plan = planGround(g)) => {
            const out = new Map();
            if (!SHADOW.on || sizeAt(g.x, g.y) < SHADOW.minSize) return out;
            for (const {alpha, points} of plan.shadows) {
                const shape = shadowShape(g.x, g.y, points);
                if (!shape) continue;
                if (!out.has(alpha)) out.set(alpha, []);
                out.get(alpha).push(shape);
            }
            return out;
        },
        
        /*  How thick what lies on a cell drawn s px across is outlined, px (see ITEM_LINE). */
        itemLine = s => Math.max(ITEM_LINE_MIN, s * ITEM_LINE),
        
        /*  A heap (Maynard, 12-18: see planGround) on cell (x, y) at spot (from its middle,
            in cells: see groundSpot), [{icon (its name), dx, dy (where it lies from spot, in
            cells), turn (radians)}], the first at the bottom: each icon lying flat on the
            ground (in perspective, as the ground is), HEAP_ACROSS of a cell across, a
            little higher than the one under it, its shapes filled and its lines drawn as
            the --heap colors are (see Sprites.icon). */
        drawHeap = (x, y, spot, heap) => {
            const [wx, wy] = pkg.hex.center(x, y),
                z = V.pointZ(x, y),
                a = HEAP_ACROSS / 2,
                px = sizeAt(x, y) * HEAP_ACROSS * V.dpr,
                look = {fill:css('--heap'), stroke:css('--heap-ink'), width:HEAP_LINE};
            heap.forEach(({icon, dx, dy, turn}, k) => {
                const pic = pkg.sprites.icon(icon, px, look);
                if (!pic) return;
                const cx = wx + spot[0] + dx, cy = wy + spot[1] + dy, zt = z + (k + 1) * HEAP_THICK,
                    cos = Math.cos(turn), sin = Math.sin(turn),
                    // (A corner of the icon's square, (u, v) from its middle, on the screen)
                    at = (u, v) => worldToScreen(cx + u * cos - v * sin, cy + u * sin + v * cos, zt),
                    [ox, oy] = at(-a, -a), [xx, xy] = at(a, -a), [yx, yy] = at(-a, a);
                ctx.save();
                ctx.transform(xx - ox, xy - oy, yx - ox, yy - oy, ox, oy);
                ctx.drawImage(pic, 0, 0, 1, 1);
                ctx.restore();
            });
        },
        
        /*  Where a groundIcon's position is in a cell, from its middle, in cells: [x, y]
            (see drawGround). */
        groundSpot = position => position ? CORNERS[position - 1].map(c => c * GROUND_REACH) : [0, 0],
        
        /*  A step along the row of what's drawn at a groundIcon's position (see
            drawGround), in cells: toward the cell's middle, or from it toward the top right
            corner. */
        rowStep = position => {
            const [x, y] = position ? CORNERS[position - 1] : CORNERS[4],
                d = Math.hypot(x, y);
            return [-x / d * ROW_STEP, -y / d * ROW_STEP];
        },
        
        /*  The picture at path (under img/sprites: see Sprites.js), to draw across px wide,
            tinted color if given (a greyscale picture); or null while it's loading, or if
            there's none. */
        spriteOf = (path, across, color) => {
            const img = pkg.sprites.get(path, Math.max(1, Math.round(across * V.dpr)), color ? dataColor(color, '--bone') : null);
            return img && {img, w:across, h:across * img.height / img.width};
        },
        
        /*  A picture (see spriteOf: {img, w, h}) drawn with its middle at (x, y). */
        drawSprite = ({img, w, h}, x, y) => ctx.drawImage(img, x - w / 2, y - h / 2, w, h),
        
        /*  The cylinder coins (marks: see Items.groundIcons) are drawn as at foot (see
            drawCoins): {h (meters), foot ([[x, y]...], from its cell's middle, in cells)}. */
        coinsShape = ([fx, fy], marks) => {
            const r = COIN_RADIUS * marks[0].size;
            return {
                h:marks.length * COIN_THICK,
                foot:Array.from({length:COIN_SIDES}, (_, k) => {
                    const a = 2 * Math.PI * k / COIN_SIDES;
                    return [fx + r * Math.cos(a), fy + r * Math.sin(a)];
                })
            };
        },
        
        /*  Coins on cell (x, y) (marks: see Items.groundIcons, one each) at foot (from its
            middle, in cells: see groundSpot): one cylinder (Maynard, 12-13), COIN_THICK
            meters high for each mark (so 1 + log2 of how many there are, at most 10), a
            little prism as a fixture is (see drawPrism: its side darker, lit or shaded as
            the light has it, seen in perspective), outlined thin, all round and its top (see
            ITEM_LINE); the first mark's color and size (COIN_RADIUS across at 1) (its
            shadow's drawn first, with the cell's: see planGround). Or the first mark's own picture
            there, once it's loaded (s: how big the cell is drawn, px across). */
        drawCoins = (x, y, [fx, fy], marks, s) => {
            const [wx, wy] = pkg.hex.center(x, y),
                z = V.pointZ(x, y),
                m = marks[0],
                pic = m.sprite && spriteOf(m.sprite, s * SPRITE_ACROSS * m.size, m.color);
            if (pic) {
                drawSprite(pic, ...worldToScreen(wx + fx, wy + fy, z));
                return;
            }
            const {h, foot} = coinsShape([fx, fy], marks),
                fill = dataColor(m.color, '--coin'),
                // (A shape of world points, [[x, y]...], at height zt, as a path on the screen)
                path = (shape, zt) => {
                    ctx.beginPath();
                    shape.forEach(([px, py], k) => {
                        const [sx, sy] = worldToScreen(px, py, zt);
                        if (k) {
                            ctx.lineTo(sx, sy);
                        } else {
                            ctx.moveTo(sx, sy);
                        }
                    });
                    ctx.closePath();
                },
                world = foot.map(([px, py]) => [wx + px, wy + py]);
            drawPrism(x, y, foot, z, h, 0, toward(fill, -0.35), null);
            // (All round it, on the screen: its foot and its top together)
            const round = hullOf([z, z + h].flatMap(zt => world.map(([px, py]) => worldToScreen(px, py, zt))));
            ctx.lineWidth = itemLine(s);
            ctx.strokeStyle = css('--coin-ink');
            ctx.beginPath();
            round.forEach(([sx, sy], k) => {
                if (k) {
                    ctx.lineTo(sx, sy);
                } else {
                    ctx.moveTo(sx, sy);
                }
            });
            ctx.closePath();
            ctx.stroke();
            path(world, z + h);
            ctx.fillStyle = fill;
            ctx.fill();
            ctx.stroke();
        },
        
        /*  The shadow on cell (x, y)'s ground of what stands on it: points ([[x, y, h]...],
            world units, each h meters up), from what's on the ground under each to where
            the light casts it, GROUND_SHADOW of a cell for each meter (far longer than a
            fixture's, so how high it is shows at a glance), as the board's fall (SHADOW's
            way: Maynard, 12-13), kept to the cell: a shape ([[x, y]...], world units), or
            null if none's left. */
        shadowShape = (x, y, points) => {
            const [wx, wy] = pkg.hex.center(x, y),
                [ux, uy] = shadowDir(),
                shade = cutToHex(hullOf(points.flatMap(([px, py, h]) =>
                    [[px, py], [px + ux * h * GROUND_SHADOW, py + uy * h * GROUND_SHADOW]])), wx, wy);
            return shade.length < 3 ? null : shade;
        },
        
        /*  Shadows drawn (shades: alpha, how strong, of 1 -> [shapes, [[x, y]...]], each a
            point as project ([x, y] -> [sx, sy]) puts it on the screen) in color, merged
            (Maynard, 12-13: what's in one shadow casts none darker there): where they
            overlap, as strong as the strongest, not stronger. Those as strong as each other
            are filled as one; if they aren't all as strong, they're merged on a canvas of
            their own (the weakest first, each cutting out what's under it), then put on the
            board as one. */
        fillShades = (shades, project, color) => {
            const groups = [...shades].filter(([, shapes]) => shapes.length).sort(([a], [b]) => a - b);
            if (!groups.length) return;
            // (Each shape onto c's path, all the same way round, so where they overlap
            // they're filled once: by the nonzero rule)
            const trace = (c, shapes) => {
                c.beginPath();
                for (const shape of shapes) {
                    const pts = shape.map(project),
                        area = pts.reduce((v, [ax, ay], i) => {
                            const [bx, by] = pts[(i + 1) % pts.length];
                            return v + ax * by - bx * ay;
                        }, 0);
                    if (area < 0) pts.reverse();
                    pts.forEach(([sx, sy], i) => i ? c.lineTo(sx, sy) : c.moveTo(sx, sy));
                    c.closePath();
                }
            };
            if (groups.length === 1) {
                trace(ctx, groups[0][1]);
                ctx.globalAlpha = groups[0][0];
                ctx.fillStyle = color;
                ctx.fill();
                ctx.globalAlpha = 1;
                return;
            }
            let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
            for (const [, shapes] of groups) {
                for (const shape of shapes) {
                    for (const [sx, sy] of shape.map(project)) {
                        x0 = Math.min(x0, sx);
                        y0 = Math.min(y0, sy);
                        x1 = Math.max(x1, sx);
                        y1 = Math.max(y1, sy);
                    }
                }
            }
            x0 = Math.floor(x0) - 1;
            y0 = Math.floor(y0) - 1;
            const dpr = V.dpr,
                w = Math.max(1, Math.ceil((x1 - x0 + 2) * dpr)),
                h = Math.max(1, Math.ceil((y1 - y0 + 2) * dpr));
            shadeCanvas ??= document.createElement('canvas');
            if (shadeCanvas.width < w || shadeCanvas.height < h) {
                shadeCanvas.width = Math.max(shadeCanvas.width, w);
                shadeCanvas.height = Math.max(shadeCanvas.height, h);
            }
            const c = shadeCanvas.getContext('2d');
            c.setTransform(1, 0, 0, 1, 0, 0);
            c.clearRect(0, 0, w, h);
            c.setTransform(dpr, 0, 0, dpr, -x0 * dpr, -y0 * dpr);
            c.fillStyle = color;
            for (const [a, shapes] of groups) {
                trace(c, shapes);
                c.globalCompositeOperation = 'destination-out';
                c.globalAlpha = 1;
                c.fill();
                c.globalCompositeOperation = 'source-over';
                c.globalAlpha = a;
                c.fill();
            }
            c.globalAlpha = 1;
            ctx.drawImage(shadeCanvas, 0, 0, w, h, x0, y0, w / dpr, h / dpr);
        },
        
        /*  How big a pyramid of volume mL is drawn (see drawPyramids): its edge, of a cell.
            The edge a tetrahedron that big would have (a cell's a meter across), shrunk
            toward PYRAMID_MAX as it nears it, never past it, and grown to at least about
            PYRAMID_MIN, so a pebble shows and a heap stays in its cell (a pebble 0.11, a rock
            0.17, a stalagmite 0.29, 100 liters 0.56). */
        pyramidEdge = mL => {
            const real = Math.cbrt(6 * Math.SQRT2 * Math.max(0, mL) / 1e6),
                t = PYRAMID_MAX * Math.tanh(real / PYRAMID_MAX);
            return Math.hypot(PYRAMID_MIN, t);
        },
        
        /*  Where pyramids go (piles: see Items.groundIcons, the most first) around foot (from
            a cell's middle, in cells: see groundSpot), so none stands in another's shadow
            (Maynard, 12-13): [{pile, x, y (its middle, from the cell's), a (its edge: see
            pyramidEdge), r (from its middle to its corners), h (how high: meters, a cell a
            meter across)}]. The biggest at foot; each of the rest the nearest to it it can
            be, tried a golden turn round from the last (from turn, of a whole one) and on
            round, then a little further out, where what it takes up (its foot and its
            shadow: a capsule, r round the line from its middle to where its point's shadow
            falls) is PYRAMID_GAP clear of every other's, and it's in the cell (within
            PYRAMID_REACH of its middle). If one can't be, they're all drawn smaller
            (PYRAMID_SHRINK at a time, a few times) till they fit, else each goes where it's
            clearest. */
        pyramidLayout = (piles, foot, turn) => {
            let laid = null;
            for (let i = 0, scale = 1; i < 6 && !laid?.ok; i++, scale *= PYRAMID_SHRINK) {
                laid = layPyramids(piles, foot, turn, scale);
            }
            return laid.out;
        },
        
        /*  Pyramids laid out (see pyramidLayout), each scale times as big: {out, ok (whether
            each is clear of the rest and in the cell)}. */
        layPyramids = (piles, [fx, fy], turn, scale) => {
            const [ux, uy] = shadowDir(),
                out = [],
                // (How far apart two pyramids' capsules are: their lines all run the same way)
                apart = (p, q) => {
                    const dx = q.x - p.x, dy = q.y - p.y,
                        along = dx * ux + dy * uy,
                        across = Math.abs(dx * uy - dy * ux),
                        lp = p.h * GROUND_SHADOW, lq = q.h * GROUND_SHADOW,
                        off = Math.max(0, along - lp, -(along + lq));
                    return Math.hypot(across, off) - p.r - q.r;
                };
            let ok = true;
            for (const pile of piles) {
                const a = pyramidEdge(pile.volume) * scale,
                    me = {pile, a, r:a / Math.sqrt(3), h:a * Math.sqrt(2 / 3), x:fx, y:fy};
                if (out.length) {
                    // (The clearest place in the cell, and anywhere, should it come to that)
                    let inside = null, anywhere = null;
                    const first = out[0], i = out.length;
                    search:
                    for (let d = first.r + me.r + PYRAMID_GAP; d <= 2 * PYRAMID_REACH; d += 0.02) {
                        for (let k = 0; k < PYRAMID_TRIES; k++) {
                            const at = 2 * Math.PI * (turn + i * 0.618 + k / PYRAMID_TRIES),
                                x = fx + Math.cos(at) * d, y = fy + Math.sin(at) * d,
                                clear = Math.min(...out.map(o => apart(o, {...me, x, y}))),
                                fits = Math.hypot(x, y) + me.r <= PYRAMID_REACH;
                            if (!anywhere || clear > anywhere.clear) anywhere = {x, y, clear};
                            if (!fits) continue;
                            if (!inside || clear > inside.clear) inside = {x, y, clear};
                            if (clear >= PYRAMID_GAP) break search;
                        }
                    }
                    const at = inside ?? anywhere;
                    if (!inside || inside.clear < PYRAMID_GAP) ok = false;
                    me.x = at.x;
                    me.y = at.y;
                }
                out.push(me);
            }
            return {out, ok};
        },
        
        /*  Pyramids (piles: see Items.groundIcons, the most first) around foot (from a cell's
            middle, in cells: see groundSpot), each where pyramidLayout puts it (from turn):
            as pyramidLayout has them, with each one's foot ([[x, y]...] its corners, one
            toward the bottom of the screen, then round), color, and opacity (of 1). */
        pyramidsShape = (piles, foot, turn) => pyramidLayout(piles, foot, turn).map(p => ({
            ...p,
            foot:[90, 210, 330].map(deg => [p.x + p.r * Math.cos(deg * Math.PI / 180), p.y + p.r * Math.sin(deg * Math.PI / 180)]),
            color:dataColor(p.pile.material?.color, '--solid'),
            opacity:(p.pile.material?.opacity ?? 100) / 100
        })),
        
        /*  What lies on cell (x, y) drawn as pyramids (laid: see pyramidsShape), the cell
            drawn s px across (Maynard, 12-13):
            each a tetrahedron (see pyramidEdge), its point up, a corner of its foot toward
            the bottom of the screen, in its material's color (grey without one) as solid as
            its opacity says, lit as a fixture is (see drawPrism), outlined thin and solid,
            darker (see ITEM_LINE: so what's nearly clear still shows); the biggest first.
            laid: as pyramidsShape has them. (Their shadows are drawn first, with the cell's:
            see planGround.) */
        drawPyramids = (x, y, laid, s) => {
            const [wx, wy] = pkg.hex.center(x, y),
                z = V.pointZ(x, y);
            for (const p of laid) {
                const corners = p.foot.map(([px, py]) => worldToScreen(wx + px, wy + py, z)),
                    tip = worldToScreen(wx + p.x, wy + p.y, z + p.h);
                // (Each side that faces the camera, lit as the light has it, as a fixture's:
                // see drawPrism, which leans its top toward the cell's middle)
                ctx.globalAlpha = p.opacity;
                corners.forEach((c, i) => {
                    const d = corners[(i + 1) % 3],
                        [ax, ay] = p.foot[i], [bx, by] = p.foot[(i + 1) % 3],
                        l = Math.hypot(bx - ax, by - ay);
                    // (The foot's corners go round clockwise on the board, as must a side on
                    // the screen that shows)
                    if ((d[0] - c[0]) * (tip[1] - c[1]) - (d[1] - c[1]) * (tip[0] - c[0]) <= 0) return;
                    ctx.beginPath();
                    ctx.moveTo(...c);
                    ctx.lineTo(...d);
                    ctx.lineTo(...tip);
                    ctx.closePath();
                    ctx.fillStyle = litColor(p.color, (by - ay) / l, (ax - bx) / l);
                    ctx.fill();
                    V.addDrawn(x, y, [...c, ...d, ...tip]);
                });
                ctx.globalAlpha = 1;
                ctx.beginPath();
                hullOf([...corners, tip]).forEach(([sx, sy], k) => {
                    if (k) {
                        ctx.lineTo(sx, sy);
                    } else {
                        ctx.moveTo(sx, sy);
                    }
                });
                ctx.closePath();
                for (const [sx, sy] of corners) {
                    ctx.moveTo(...tip);
                    ctx.lineTo(sx, sy);
                }
                ctx.lineWidth = itemLine(s);
                ctx.lineJoin = 'round';
                ctx.strokeStyle = toward(p.color, -0.6);
                ctx.stroke();
                ctx.lineJoin = 'miter';
            }
        },
        
        /*  CSS color c lighter (k more than 0: toward white, by k of the way) or darker
            (less: toward black). */
        toward = (c, k) => {
            const [r, g, b] = rgbaOf(c), to = k > 0 ? 255 : 0, f = Math.abs(k),
                v = n => Math.round(n + (to - n) * f);
            return `rgb(${v(r)},${v(g)},${v(b)})`;
        },
        
        /*  A skull, its middle at (x, y), its cranium of radius r, in color (the --bone color
            if not given): a ball lit from above and to the left, a jaw under it, two dark
            eyes and a nose. */
        drawSkull = (x, y, r, color) => {
            const fill = dataColor(color, '--bone'),
                ink = css('--bone-ink'),
                cy = y - r * 0.15;
            ctx.strokeStyle = ink;
            // (The jaw, under the ball)
            ctx.beginPath();
            ctx.moveTo(x - r * 0.62, y + r * 0.4);
            ctx.lineTo(x + r * 0.62, y + r * 0.4);
            ctx.lineTo(x + r * 0.5, y + r * 1.0);
            ctx.lineTo(x - r * 0.5, y + r * 1.0);
            ctx.closePath();
            ctx.fillStyle = toward(fill, -0.25);
            ctx.fill();
            ctx.stroke();
            const ball = ctx.createRadialGradient(x - r * 0.35, cy - r * 0.4, r * 0.1, x, cy, r * 1.05);
            ball.addColorStop(0, toward(fill, 0.5));
            ball.addColorStop(0.55, fill);
            ball.addColorStop(1, toward(fill, -0.4));
            ctx.beginPath();
            ctx.arc(x, cy, r, 0, Math.PI * 2);
            ctx.fillStyle = ball;
            ctx.fill();
            ctx.stroke();
            ctx.fillStyle = ink;
            for (const side of [-1, 1]) {
                ctx.beginPath();
                ctx.ellipse(x + side * r * 0.38, y + r * 0.05, r * 0.22, r * 0.26, 0, 0, Math.PI * 2);
                ctx.fill();
            }
            ctx.beginPath();
            ctx.moveTo(x, y + r * 0.38);
            ctx.lineTo(x + r * 0.11, y + r * 0.6);
            ctx.lineTo(x - r * 0.11, y + r * 0.6);
            ctx.closePath();
            ctx.fill();
        },
        
        /*  A long bone, its middle at (x, y), 4r long, lying at angle a (radians): a shaft
            with two knobs at each end; in color (the --bone color if not given), outlined as
            thick as the line's set to. */
        drawBone = (x, y, r, color, a) => {
            const dx = Math.cos(a) * r * 1.7, dy = Math.sin(a) * r * 1.7,
                nx = -Math.sin(a) * r * 0.32, ny = Math.cos(a) * r * 0.32,
                fill = dataColor(color, '--bone'),
                ink = css('--bone-ink'),
                path = () => {
                    ctx.beginPath();
                    ctx.moveTo(x - dx, y - dy);
                    ctx.lineTo(x + dx, y + dy);
                },
                width = ctx.lineWidth;
            ctx.lineCap = 'round';
            path();
            ctx.lineWidth = r * 0.38 + 2 * width;
            ctx.strokeStyle = ink;
            ctx.stroke();
            ctx.fillStyle = fill;
            ctx.lineWidth = width;
            for (const end of [-1, 1]) {
                for (const side of [-1, 1]) {
                    ctx.beginPath();
                    ctx.arc(x + end * dx + side * nx, y + end * dy + side * ny, r * 0.3, 0, Math.PI * 2);
                    ctx.fill();
                    ctx.stroke();
                }
            }
            path();
            ctx.lineWidth = r * 0.38;
            ctx.strokeStyle = fill;
            ctx.stroke();
            ctx.lineCap = 'butt';
            ctx.lineWidth = width;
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
    Object.assign(pkg.renderKit, {
        footprintsOf, drawTeleporter, drawFixture, drawGround, planGround, groundShadows, fillShades, deckCorners, drawDeck,
        pyramidLayout
    });
})(hc);
