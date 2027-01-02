(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  What's on a cell, for the WebGL board (see RenderGL.js): the shapes of what stands
        there (features' and doors' footprints, coins, pyramids), and what lies flat, drawn
        (on tiles): heal and harm tiles, teleporters, what lies on the ground. */
    
    const V = pkg.view,
        {game, css, worldToScreen, cellCenter, addCellPath} = V,
        
        {cfg:{ANIM, TELEPORTER, SHADOW}, FIXTURE_HEAL} = pkg,
        
        {
            CORNERS, HEX_APOTHEM, HEX_RADIUS, addPoly, cutToHex, dataColor, hullOf, rgbaOf, shadowDir, shadowSign, sizeAt, turning
        } = pkg.renderKit,
        
        // Where a heal or harm tile's magnitude goes, from its center, in cells (and
        // its other numbers, mirrored; see drawTileLabels).
        TILE_LABEL_OFFSET = [0.3, 0.32],
        
        // What lies on a cell, drawn (see drawGround): how far toward a corner a groundIcon's
        // position (1 to 6) is, of the way; how far apart what's in a row is, of a cell; how
        // long the shadow of what stands up there is for each meter it stands, of a cell
        // (see shadowShape); the coins' radius, of a cell, how much higher each of their icons
        // stands them (meters), and how many sides they're drawn with (see coinsShape); a
        // pyramid's edge, of a cell, at the least and (all but) the most; how far clear of
        // each other a cluster of them is kept, foot and shadow, and how far from the
        // cell's middle they may reach, of a cell, how many ways round each is tried, and
        // how much smaller they're all drawn at a time when they can't be (see
        // pyramidLayout); and a picture's width, of a cell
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
        // How much of what's at the bottom of deep water shows through it (see sunkIcons)
        SUNK_ALPHA = 0.35,
        
        // How thick what lies on a cell is outlined, of a cell (at least ITEM_LINE_MIN px):
        // thin, all of it, so it's told from a fixture at a glance (Maynard, 12-13)
        ITEM_LINE = 0.008,
        ITEM_LINE_MIN = 0.75,
        
        // A banded fixture's bands (see footprintsOf): how far out its outermost are, of the way
        // to its ends; half how wide each is, in world units; and how far each stands out
        BAND_OUT = 0.82, BAND_WIDE = 0.022, BAND_THICK = 0.03,
        // How thick a door is drawn (see footprintsOf), in world units (a hex is one across)
        DOOR_THICK = 0.12,
        // How far out from its cell's middle a sconce's torch is (see sconceOf), world units
        SCONCE = {OUT:0.36},
        // A ladder (see ladderOf): how far out from its cell's middle its top is, and its foot, and how
        // wide apart its rails are, and how thick they are, of a hex; and how far apart its rungs, m
        LADDER = {TOP:0.47, FOOT:0.06, WIDE:0.34, RAIL:0.045, RUNG:0.032, APART:0.33},
        // A lever (see leverOf): its box's size, half of it each way (world units), and height (m);
        // and its arm's, half as wide, how far out its end leans, how high that is, and its knob's
        LEVER = {BOX:[0.16, 0.1], HIGH:0.25, ARM:0.028, OUT:0.2, UP:0.95, KNOB:0.055, PARTS:4},
        // A portcullis (see portcullisOf): how wide its frame's posts are, and its bars (world
        // units: a hex is one across), how high its lintel is, and how far its bars
        // stick out of its top, drawn up (meters); and how many bars a cell has
        GATE = {POST:0.1, BAR:0.1, LINTEL:0.2, OUT:0.25, BARS:3},
        
        // A crack's points along it, ends and all, and how thick its glow is, of it (see
        // crackOf).
        CRACK_POINTS = 7,
        CRACK_GLOW = 0.35,
        
        // A bedroll (see bedrollOf), of half its length: half its width, where its stripes are and
        // half how thick, and half how deep its pillow is; and how high that stands over it (m)
        BED = {WIDE:0.46, STRIPES:[-0.84, -0.66], STRIPE:0.045, PILLOW:0.15, PLUMP:0.05},
        // A chalk mark (see chalkOf), in its own size: how far any point of it may be off
        // (SHAKE), how much it may lean from the way it points (radians), half how wide a
        // stroke is, how far forward its caret's arms start, how big its rune is and how far back
        CHALK = {SHAKE:0.045, LEAN:0.22, WIDE:0.04, ARM:0.36, RUNE:0.42, BACK:0.42},
        // The runes one may have (see chalkOf): each its strokes, each of those the points it's
        // drawn through, u (forward) and v (across), within 1 of its middle
        CHALK_RUNES = [
            [[[0.9, 0], [0, 0.7], [-0.9, 0], [0, -0.7], [0.9, 0]], [[0, 0.95], [0, -0.95]]],                       // a lozenge, struck through
            [[[0.8, -0.7], [-0.8, 0.7]], [[0.8, 0.7], [-0.8, -0.7]], [[-0.1, -0.9], [-0.1, 0.9]]],                  // a cross, barred
            [[[0.8, 0], [-0.7, 0.8], [-0.7, -0.8], [0.8, 0]], [[-0.7, 0], [-1.1, 0]]],                               // a triangle with a tail
            [[[0.9, 0], [-0.9, 0]], [[0.9, 0.7], [0.1, 0.55], [0, 0]], [[0.9, -0.7], [0.1, -0.55], [0, 0]]],         // a fork
            [[[0.7, 0.3], [0.3, 0.8], [-0.4, 0.75], [-0.8, 0.2], [-0.7, -0.5], [-0.1, -0.85], [0.5, -0.6]], [[0.1, 0.15], [-0.15, -0.1]]], // an open ring, a dot in it
            [[[0.8, 0.8], [0.8, -0.8]], [[-0.8, 0.8], [-0.8, -0.8]], [[0.8, 0.8], [-0.8, -0.8]]],                    // two bars, joined aslant
            [[[0.7, 0.8], [0.7, -0.8]], [[0, 0.55], [0, -0.55]], [[-0.7, 0.8], [-0.7, -0.8]], [[0.95, 0], [-0.95, 0]]], // three strokes on a spine
            [[[0, 0.9], [0, -0.9]], [[0.8, 0.5], [0, 0], [0.8, -0.5]], [[-0.8, 0.5], [-0.3, 0], [-0.8, -0.5]]]       // a stem, two chevrons on it
        ],
        
        // The angle (radians, on the board) of the way from a cell toward the one next to it
        // in direction d (see hex.dirs)
        dirAngle = d => {
            const [wx, wy] = pkg.hex.center(...pkg.hex.dirs[((d % 6) + 6) % 6]);
            return Math.atan2(wy, wx);
        },
        
        /*  The line feature t (its kind's, kind) is drawn along, as an angle (see dirAngle): a
            door's, along the wall it's in (as its sides: see FixtureKinds.js, orientable); a rect
            that faces a way (its kind's orientable, or it's been given a facing: see
            pkg.parsePlacedFixtures), across its facing; one that doesn't, along the walls round it
            (two opposite each other), else toward one, else along the first direction. */
        axisOf = (t, kind) => {
            const f = t.facing ?? 0;
            if (['door', 'portcullis'].includes(kind.shape)) return dirAngle(f + 2);
            if (kind.orientable || t.facing !== undefined) return dirAngle(f) + Math.PI / 2;
            const wallAt = d => {
                // (Out of sight, as they were last seen: see Terrain.seenTerrainAt)
                const [dx, dy] = pkg.hex.dirs[d % 6], n = game.seenTerrainAt(t.x + dx, t.y + dy);
                return !!n && (game.mapAt(n.x, n.y) ?? game.gameMap).classOf(n) === 'wall';
            };
            for (let d = 0; d < 3; d++) if (wallAt(d) && wallAt(d + 3)) return dirAngle(d);
            for (let d = 0; d < 6; d++) if (wallAt(d)) return dirAngle(d);
            return 0;
        },
        
        /*  A crack's footprints (see FixtureKinds.js, shape), feature t's (its kind's, kind):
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
        
        /*  A puddle's footprint (see FixtureKinds.js, shape), feature t's (its kind's, kind): the
            points round a blob about as big as its size, its edge bulging in and out its own
            way, by its cell (world units, from its cell's middle). */
        puddleOf = (t, kind) => {
            const rng = pkg.makeRng(pkg.hashString('puddle|' + t.x + ',' + t.y)), waves = [2, 3, 5].map(n => [n, rng() * 2 * Math.PI, 0.06 + 0.08 * rng()]);
            return Array.from({length:36}, (_, i) => {
                const u = 2 * Math.PI * i / 36, r = kind.size * HEX_APOTHEM * waves.reduce((a, [n, at, by]) => a + by * Math.sin(n * u + at), 0.85);
                return [r * Math.cos(u), r * Math.sin(u)];
            });
        },
        
        /*  A chalk mark's parts, feature t's, as footprintsOf's (size: its own, of a cell; h, how
            high): a caret pointing the way it faces, and behind it a rune, one of CHALK_RUNES
            (its rune, if it has one: see Trails.layTrails; or by where it is), drawn by hand: each
            stroke a thin piece of its own from point to point, none quite where it should be,
            of a width that wavers, and the whole a little off the way it points (Maynard, 1-1:
            "they should be different and look more hand drawn... smaller"). */
        chalkOf = (t, size, h) => {
            const rng = pkg.makeRng(pkg.hashString('chalk|' + t.x + ',' + t.y)), off = (by = CHALK.SHAKE) => (2 * rng() - 1) * by,
                way = dirAngle(t.facing ?? 0) + off(CHALK.LEAN), c = Math.cos(way), s = Math.sin(way), r = size * HEX_APOTHEM,
                rune = CHALK_RUNES[(((t.rune ?? Math.floor(rng() * CHALK_RUNES.length)) % CHALK_RUNES.length) + CHALK_RUNES.length) % CHALK_RUNES.length],
                // (The caret, its arms not the same length; then the rune, behind it)
                strokes = [[[CHALK.ARM + off(0.1), 0.32 + off(0.06)], [0.95, 0], [CHALK.ARM + off(0.1), -0.32 + off(0.06)]],
                    ...rune.map(line => line.map(([u, v]) => [u * CHALK.RUNE - CHALK.BACK, v * CHALK.RUNE]))],
                out = [];
            for (const line of strokes) {
                const pts = line.map(([u, v]) => [u + off(), v + off()]);
                for (let i = 0; i + 1 < pts.length; i++) {
                    const [[au, av], [bu, bv]] = [pts[i], pts[i + 1]], len = Math.hypot(bu - au, bv - av) || 1,
                        [du, dv] = [(bu - au) / len, (bv - av) / len], wa = CHALK.WIDE * (0.6 + 0.8 * rng()), wb = CHALK.WIDE * (0.6 + 0.8 * rng()),
                        // (Each a little past where it meets the next, so they join)
                        [a0, a1, b0, b1] = [au - du * wa, av - dv * wa, bu + du * wb, bv + dv * wb];
                    out.push([[[a0 - dv * wa, a1 + du * wa], [b0 - dv * wb, b1 + du * wb], [b0 + dv * wb, b1 - du * wb], [a0 + dv * wa, a1 - du * wa]]
                        .map(([u, v]) => [r * (u * c - v * s), r * (u * s + v * c)]), h]);
                }
            }
            return out;
        },
        
        /*  A portcullis's parts (see FixtureKinds.js, shape), feature t's (its kind's, kind), as
            footprintsOf's: its bars, on the ground up to its lintel, or drawn up into that and out
            of its top; and its frame, a lintel across its cell, and a post at each end
            with no portcullis beside it facing the same way. box: as footprintsOf's (half as long,
            half as deep, from its middle), h, how high it is. */
        portcullisOf = (t, kind, turn, h) => {
            const f = t.facing ?? 0, deep = kind.depth * HEX_APOTHEM, under = h - GATE.LINTEL,
                across = (from, to, d) => turn([[from, -d], [to, -d], [to, d], [from, d]]),
                // (Whether there's one beside it that way along it)
                beside = d => {
                    const [dx, dy] = pkg.hex.dirs[d % 6], n = game.seenFixtureAt(t.x + dx, t.y + dy);
                    return !!n && n.subtype === t.subtype && n.facing === t.facing;
                },
                bar = Array.from({length:12}, (_, i) => [GATE.BAR / 2 * Math.cos(Math.PI * i / 6), GATE.BAR / 2 * Math.sin(Math.PI * i / 6)]),
                [from, to] = t.state?.open ? [under - GATE.OUT / 2, h + GATE.OUT] : [0, under],
                parts = [[across(-HEX_APOTHEM, HEX_APOTHEM, deep), h, 'edge', under]];
            if (!beside(f + 2)) parts.push([across(HEX_APOTHEM - GATE.POST, HEX_APOTHEM, deep), under, 'edge', 0]);
            if (!beside(f + 5)) parts.push([across(-HEX_APOTHEM, GATE.POST - HEX_APOTHEM, deep), under, 'edge', 0]);
            for (let i = 0; i < GATE.BARS; i++) {
                const x = (i + 0.5) / GATE.BARS - 0.5;
                parts.push([turn(bar.map(([px, py]) => [px + x, py])), to, null, from]);
            }
            return parts;
        },
        
        /*  A sconce's parts (see FixtureKinds.js, shape), feature t's (its kind's, kind), as
            footprintsOf's: against the wall it faces, a bracket, its torch's stick, and lit, the
            flame on it. h, how high its top is. */
        sconceOf = (t, kind, h) => {
            const a = dirAngle(t.facing ?? 0), cos = Math.cos(a), sin = Math.sin(a),
                round = (out, r) => Array.from({length:10}, (_, i) => [
                    out * cos + r * Math.cos(Math.PI * i / 5), out * sin + r * Math.sin(Math.PI * i / 5)
                ]),
                box = (from, to, half) => [[from, -half], [to, -half], [to, half], [from, half]].map(([px, py]) => [px * cos - py * sin, px * sin + py * cos]);
            return [
                [box(SCONCE.OUT, HEX_APOTHEM, 0.03), h - 0.4, null, h - 0.5], [round(SCONCE.OUT, 0.045), h, null, h - 0.7],
                ...t.state?.lit ? [[round(SCONCE.OUT, 0.085), h + 0.16, 'edge', h]] : []
            ];
        },
        
        /*  A ladder's parts, feature t's (its kind's, kind), as footprintsOf's: leaning on what it
            faces, its rails (a length of each between two rungs at a time, each that much further
            in) and its rungs. h, how high its top is. */
        ladderOf = (t, h) => {
            const a = dirAngle(t.facing ?? 0), cos = Math.cos(a), sin = Math.sin(a), n = Math.max(2, Math.round(h / LADDER.APART)),
                box = (u, v, du, dv) => [[u - du, v - dv], [u + du, v - dv], [u + du, v + dv], [u - du, v + dv]].map(([px, py]) => [px * cos - py * sin, px * sin + py * cos]),
                out = [], rung = h / n;
            for (let i = 0; i < n; i++) {
                const u = LADDER.FOOT + (LADDER.TOP - LADDER.FOOT) * (i + 0.5) / n, du = (LADDER.TOP - LADDER.FOOT) / n / 2 + 0.006;
                for (const side of [-1, 1]) out.push([box(u, side * LADDER.WIDE / 2, du, LADDER.RAIL / 2), rung * (i + 1), null, rung * i]);
                out.push([box(u, 0, LADDER.RUNG / 2, LADDER.WIDE / 2), rung * (i + 0.5) + 0.03, 'edge', rung * (i + 0.5) - 0.03]);
            }
            return out;
        },
        
        /*  A bedroll's parts, feature t's, as footprintsOf's (size: its length's half, of a cell's;
            h, how high its mat is): the mat, two stripes across its foot, and a pillow at its
            head, the way it faces. */
        bedrollOf = (t, size, h) => {
            const a = dirAngle(t.facing ?? 0), cos = Math.cos(a), sin = Math.sin(a), long = size * HEX_APOTHEM, wide = BED.WIDE * long,
                box = (u, du, dv) => [[u - du, -dv], [u + du, -dv], [u + du, dv], [u - du, dv]].map(([px, py]) => [px * cos - py * sin, px * sin + py * cos]);
            return [
                [box(0, long, wide), h],
                ...BED.STRIPES.map(at => [box(at * long, BED.STRIPE * long, wide), h + 0.005, 'edge']),
                [box((1 - BED.PILLOW - 0.06) * long, BED.PILLOW * long, 0.8 * wide), h + BED.PLUMP, 'edge']
            ];
        },
        
        /*  A lever's parts, feature t's, as footprintsOf's: its box, and its arm leaning the way it
            faces, or thrown, back, a length at a time, with a knob on its end. */
        leverOf = t => {
            const a = dirAngle(t.facing ?? 0), cos = Math.cos(a), sin = Math.sin(a), s = t.state?.thrown ? -1 : 1,
                box = (u, du, dv) => [[u - du, -dv], [u + du, -dv], [u + du, dv], [u - du, dv]].map(([px, py]) => [px * cos - py * sin, px * sin + py * cos]),
                out = [[box(0, ...LEVER.BOX), LEVER.HIGH]], n = LEVER.PARTS, rise = (LEVER.UP - LEVER.HIGH) / n;
            for (let i = 0; i < n; i++) {
                out.push([box(s * LEVER.OUT * (i + 0.5) / n, LEVER.OUT / n / 2 + LEVER.ARM / 2, LEVER.ARM), LEVER.HIGH + rise * (i + 1), 'edge', LEVER.HIGH + rise * i]);
            }
            out.push([box(s * LEVER.OUT, LEVER.KNOB, LEVER.KNOB), LEVER.UP + 0.1, null, LEVER.UP]);
            return out;
        },
        
        /*  The footprints of feature t (its kind's, kind), each the points round it (world
            units, from its cell's middle), with how high it stands (meters; how much of its
            height: see Fixtures.fixtureHeight), and, for one in its kind's edge color, 'edge':
            [[points, height, color, from (how high it starts, meters: 0 if not given)]]. One but for a crack (its glow, in its edge color, over
            it: see crackOf), a portcullis (see portcullisOf) or a door (see FixtureKinds.js, shape):
            shut, a thin box across its cell along the wall it's in, edge to edge; open, swung
            from that line's first end round into the cell's back half; barred, a shorter bar
            behind it, half as high. */
        footprintsOf = (t, kind) => {
            const size = game.fixtureSize(t), a = axisOf(t, kind), cos = Math.cos(a), sin = Math.sin(a),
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
                    // (And its bands: an iron-bound chest's, standing out a little all round it)
                    return [[box(size * HEX_APOTHEM, kind.depth * HEX_APOTHEM), h], ...Array.from({length:kind.bands}, (_, i) => {
                        const x = BAND_OUT * (2 * i / Math.max(1, kind.bands - 1) - 1) * size * HEX_APOTHEM,
                            d = (kind.depth + BAND_THICK) * HEX_APOTHEM;
                        return [turn([[x - BAND_WIDE, -d], [x + BAND_WIDE, -d], [x + BAND_WIDE, d], [x - BAND_WIDE, d]]), h, 'edge'];
                    })];
                case 'puddle': return [[puddleOf(t, kind), h]];
                case 'chalk': return chalkOf(t, size, h);
                case 'crack': {
                    const [outline, glow] = crackOf(t, kind, a);
                    return [[outline, h], [glow, h, 'edge']];
                }
                case 'sconce': return sconceOf(t, kind, h);
                case 'ladder': return ladderOf(t, h);
                case 'lever': return leverOf(t);
                case 'bedroll': return bedrollOf(t, size, h);
                case 'portcullis': return portcullisOf(t, kind, turn, h);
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
        
        /*  A teleporter's three open rings, round (cx, cy) on the screen: s the scale there, the
            i-th radius(i) of that; turning, if they do (at the time now), each the other way
            from the next (with moves animated, see TELEPORTER: the frame asks to be drawn
            again, see render). */
        drawRings = (cx, cy, s, radius, turns, now) => {
            const spin = turns && ANIM.on ? now / 1000 * TELEPORTER.SPIN * 2 * Math.PI : 0;
            if (spin) turning.on = true;
            ctx.strokeStyle = css('--teleporter');
            ctx.lineWidth = Math.max(1, s * 0.035);
            for (let i = 0; i < 3; i++) {
                const a = i * 2.1 + (i % 2 ? -spin : spin);
                ctx.beginPath();
                ctx.arc(cx, cy, s * radius(i), a, a + Math.PI * 1.5);
                ctx.stroke();
            }
        },
        
        /*  A teleporter's rings, turning, on the top of an open altar, its middle (cx, cy) on
            the screen, ts the scale there, size its kind's. */
        drawPortal = ([cx, cy], ts, size) => {
            ctx.save();
            drawRings(cx, cy, ts, i => size * HEX_APOTHEM * (0.9 - i * 0.25), true, performance.now());
            ctx.restore();
        },
        
        // A teleporter (see Teleporters.js): its hex tinted, and its rings in it (see
        // drawRings), turning if it's on; off, it's dim and they're still.
        drawTeleporter = (t, now) => {
            ctx.save();
            if (!t.on) ctx.globalAlpha = 0.4;
            ctx.beginPath();
            addCellPath(t.x, t.y, 1);
            ctx.fillStyle = css('--teleporter-bg');
            ctx.fill();
            drawRings(...cellCenter(t.x, t.y), sizeAt(t.x, t.y), i => 0.36 - i * 0.1, t.on, now);
            ctx.restore();
        },
        
        // A heal or harm tile (a fixture: see Fixtures.js), revealed: its cell tinted, a heart
        // or a drop of blood in it, and its numbers.
        drawTile = t => {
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
        },
        
        /*  How what lies on a cell's ground (g: see Items.js) is drawn (Maynard, 12-13):
            {shadows ([points]: what casts them, see shadowShape), under (draws the heap: the
            shadows fall on it, Maynard, 12-18), draw (draws the rest that lies flat, but not
            its shadows: see drawGround), stands (what stands up, coins and pyramids, for
            RenderGL.addStands to make: {coins (see coinsShape), color}, or {pyramids (see
            pyramidsShape)})}.
            What has no groundIcon is a heap of its icons lying flat (see drawHeap) at the
            first of HEAP_SPOTS nothing else is at: as many of each icon as
            groundIconCount of how many have it (see Items.groundIcons' flat), the most
            on top, each scattered and turned the same way every time, by its cell; on a
            cell seen smaller than HEAP_MIN_SIZE (seen: how big it is, px, if it's not as
            it's drawn now), the diamond. Each
            group of what's drawn the same way (see Items.groundIcons) at its position (0
            its middle, 1 to 6 GROUND_REACH of the way to each of its corners, from the
            top round to the right): its one picture, once it's loaded; else its shape,
            each icon its own picture once that's loaded. Coins are one cylinder there, as
            high as there are icons (see coinsShape), and debris pyramids (see pyramidsShape),
            each with its shadow; the rest a row from
            there toward the cell's middle (ROW_STEP apart, the first on top: what has
            only a picture). If anything there has none, a diamond in its top left. */
        planGround = (g, seen = sizeAt(g.x, g.y)) => {
            const s = sizeAt(g.x, g.y),
                [wx, wy] = pkg.hex.center(g.x, g.y),
                shadows = [],
                [cx, cy] = cellCenter(g.x, g.y),
                apart = game.lyingApart(g.x, g.y, g.inventory.items),
                {icons, flat, plain} = game.groundIcons(apart?.over ?? g.inventory.items),
                rng = pkg.makeRng((Math.imul(g.x, 73856093) ^ Math.imul(g.y, 19349663)) >>> 0),
                rows = new Map(),   // position -> {next (how far along the next goes), draws:[() => {...}]}
                flats = [],         // [() => {...}] (the pictures of coins and debris)
                stands = [];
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
                    if (own) {
                        flats.push(() => drawSprite(own, cx + px * s, cy + py * s));
                    } else {
                        const coins = coinsShape([px, py], marks);
                        shadows.push(coins.foot.map(([fx, fy]) => [wx + fx, wy + fy, coins.h]));
                        stands.push({coins, color:dataColor(m.color, '--coin')});
                    }
                    continue;
                }
                if (shape === 'pyramid' && !pic) {
                    const turn = rng();
                    if (own) {
                        flats.push(() => drawSprite(own, cx + px * s, cy + py * s));
                        continue;
                    }
                    const laid = pyramidsShape(piles, [px, py], turn);
                    for (const q of laid) shadows.push([...q.foot.map(([fx, fy]) => [wx + fx, wy + fy, 0]), [wx + q.x, wy + q.y, q.h]]);
                    stands.push({pyramids:laid});
                    continue;
                }
                if (pic) {
                    const heap = shape === 'coins' || shape === 'pyramid',
                        [x, y] = heap ? [cx + px * s, cy + py * s] : along(1);
                    (heap ? flats : row.draws).push(() => drawSprite(pic, x, y));
                    continue;
                }
                // (No shape, only pictures: each its own, once it's loaded, in a row)
                for (const m of marks) {
                    const [x, y] = along(1), mine = m.sprite && spriteOf(m.sprite, s * SPRITE_ACROSS * m.size, m.color);
                    if (mine) row.draws.push(() => drawSprite(mine, x, y));
                }
            }
            // (The heap: each icon there, the fewest first, so what there's most of is on top;
            // and that at the bottom of deep water, whatever's there: see sunkIcons)
            const small = seen < HEAP_MIN_SIZE,
                strew = marks => marks.slice(-HEAP_MAX).map(icon => ({
                    icon, dx:(rng() - 0.5) * HEAP_SPREAD, dy:(rng() - 0.5) * HEAP_SPREAD, turn:(rng() - 0.5) * HEAP_TURN
                })),
                spot = groundSpot(HEAP_SPOTS.find(at => !icons.some(i => (i.position ?? 0) === at)) ?? 0),
                heap = small ? [] : strew([...flat].reverse().flatMap(f => Array(f.marks).fill(f.icon))),
                sunk = small ? [] : strew(sunkIcons(apart?.under ?? []));
            const under = () => {
                    if (sunk.length) {
                        ctx.save();
                        ctx.globalAlpha *= SUNK_ALPHA;
                        drawHeap(g.x, g.y, groundSpot(0), sunk);
                        ctx.restore();
                    }
                    if (heap.length) drawHeap(g.x, g.y, spot, heap);
                },
                draw = () => {
                    ctx.lineWidth = itemLine(s);
                    for (const {draws} of rows.values()) {
                        for (let i = draws.length - 1; i >= 0; i--) draws[i]();
                    }
                    for (const d of flats) d();
                    if (plain || (small && (flat.length || apart?.under.length))) drawDiamond(cx, cy, s);
                };
            return {shadows, under, draw, stands};
        },
        
        /*  What lies at the bottom of deep water (items: see Swimming.lyingApart) is drawn as
            (Maynard, 12-29): each by its inventory icon, whatever it's drawn as elsewhere,
            as many as groundIconCount of how many there are: [icon (its name)]. */
        sunkIcons = items => items.filter(it => !game.itemKind(it).fluid && !game.itemKind(it).innate)
            .flatMap(it => Array(pkg.groundIconCount(it.count)).fill(game.inventoryIcon(it))),
        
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
        
        /*  What lies flat on a cell's ground (g), drawn as plan has it (see planGround): the
            heap, then the shadows of all that lies there, merged (all as strong), so they
            fall on it, then the rest. (What stands up, coins and debris, is meshes: see
            RenderGL.addStands.) */
        drawGround = (g, plan) => {
            plan.under();
            const shapes = groundShadows(g, plan);
            if (shapes.length) {
                const z = V.pointZ(g.x, g.y);
                // (Each all the same way round, so where they overlap they're filled once: by
                // the nonzero rule)
                ctx.beginPath();
                for (const shape of shapes) addPoly(shape.flatMap(([px, py]) => worldToScreen(px, py, z)));
                ctx.save();
                ctx.globalAlpha *= shadowSign()[1];
                ctx.fillStyle = SHADOW.color;
                ctx.fill();
                ctx.restore();
            }
            plan.draw();
        },
        
        /*  All that how what lies on a cell's ground (g) is drawn goes by, but the cell (seen
            how big: see planGround): while it's the same, so is the picture. */
        groundSign = (g, seen) => [
            seen < HEAP_MIN_SIZE, SHADOW.on, ...shadowSign(), pkg.sprites.loadedCount(), ...g.inventory.items.flatMap(it => [it.kind, it.count]),
            ...(game.lyingApart(g.x, g.y, g.inventory.items)?.under ?? []).map(it => it.id)
        ],
        
        /*  The shadows of what lies on a cell's ground (g; plan: see planGround), each kept to
            the cell: [[[x, y]...], ...], world units; none if shadows are off. */
        groundShadows = (g, plan) => !SHADOW.on ? [] :
            plan.shadows.map(points => shadowShape(g.x, g.y, points)).filter(Boolean),
        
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
        
        /*  Coins (marks: see Items.groundIcons, one each) at foot (from their cell's middle, in
            cells: see groundSpot), one cylinder (Maynard, 12-13), COIN_THICK meters high for
            each mark (so 1 + log2 of how many there are, at most 10), the first mark's size
            (COIN_RADIUS across at 1): {h (meters), foot ([[x, y]...], from its cell's
            middle, in cells)}. */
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
        
        /*  How big a pyramid of volume mL is drawn (see pyramidsShape): its edge, of a cell.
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
            // (As the "shadow" light has it, whatever the time of day, so they stay put)
            const [ux, uy] = shadowDir(SHADOW.angle),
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
        
        /*  CSS color c lighter (k more than 0: toward white, by k of the way) or darker
            (less: toward black). */
        toward = (c, k) => {
            const [r, g, b] = rgbaOf(c), to = k > 0 ? 255 : 0, f = Math.abs(k),
                v = n => Math.round(n + (to - n) * f);
            return `rgb(${v(r)},${v(g)},${v(b)})`;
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
                    ctx.font = `700 ${Math.round(s * size)}px ${pkg.theme.canvasFont}`;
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
        dirAngle, SCONCE, footprintsOf, drawTeleporter, drawTile, drawGround, groundSign, planGround,
        pyramidLayout, axisOf, drawPortal, toward, ITEM_LINE, ITEM_LINE_MIN, HEAP_MIN_SIZE
    });
})(hc);
