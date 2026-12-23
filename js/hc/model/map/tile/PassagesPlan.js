/*  The passages' plan: the tubes a map's made of, its level bridges' ways in and its other
    places, the chasms that cross them and what's over those, all worked out from the seed
    before a cell's made (a module the passages tile generator includes: see
    PassagesTileGenerator.js, for what it's like). */
(pkg => {
    'use strict';
    
    const {hex, hexDist} = pkg,
        
        {sqrt, sin, cos, floor, ceil, min, max, abs, PI} = Math,
        ROW = sqrt(3) / 2,          // how far apart rows of cells are (world units)
        SIXTH = PI / 3,
        
        // Tubes (see tubes): how far a stretch's main tube runs past the joint behind it and the
        // one ahead, cells; how far back from its stretch's start another may start; how far
        // from the way they head the whole may stray before it turns back (cells); how many
        // rows of glass between two (-1: they overlap), any of them as likely; how far a tube
        // that touches nothing may be from another for the glass between to be broken through
        BEHIND = [2, 6],
        AHEAD = [2, 7],
        BACK = 8,
        STRAY = 30,
        GAPS = [1, 1, 1, 1, 2, -1],
        BREAK_THROUGH = 4,
        
        // Level bridges (see planBridge): how far from where it should be one may be, cells;
        // how many rows of its way in run straight between rock; how many it may run in all
        BRIDGE_SEEK = 34,
        BRIDGE_ROWS = 2,
        BRIDGE_REACH = 12,
        
        // Chasms (see planChasms): the angles they run at, from the way the whole heads
        // (radians: near across each of the hex axes, so all of them cross); how far either
        // side of its line one's cells are (a cell across, or a wide one, three); how far they
        // keep from the start, the end and the places; how far narrow ones keep from what's
        // over a wide one; how many cells may be cut off for good by one; how many cells
        // across what's over one can be
        CHASM_ANGLES = [PI / 6 + 0.12, 5 * PI / 6 - 0.1, PI / 2 + 0.07],
        CHASM_SWAY = 0.06,
        CHASM_HALF = 0.52,
        CHASM_HALF_WIDE = 1.45,
        CHASM_CLEAR = 4,
        CHASM_APART = 3,
        CUT_OFF_MOST = 6,
        SPAN_MOST = 4,
        
        cellOf = k => k.split(',').map(Number),
        keyOf = (x, y) => x + ',' + y,
        whole = (rng, [least, most]) => pkg.rollBetween(least, most, rng),
        among = (rng, list) => list[floor(rng() * list.length)],
        order = (rng, list) => list.map(v => [rng(), v]).sort((a, b) => a[0] - b[0]).map(([, v]) => v);
    
    pkg.PassagesPlan = new JS.Module('PassagesPlan', {
        /*  Its tubes (see PassagesTileGenerator.js), as the seed has them: {tubes, [{id, main
            (whether it's a stretch's main one), stretch, cells (Set of the keys of those that are
            its: a cell in two is the first's), ends ([{x, y, out}]: the middle of each end, and
            the way out of it, an index into hex.dirs)}], floor (Map of cell key -> its tube's
            index), spine ([[x, y]]: the start, each joint, and the end), heading (the way the
            whole heads, an index into hex.dirs)}. Worked out once. */
        tubes: function() {
            if (this._tubes) return this._tubes;
            const a = this.attrs,
                rng = this.rngAt('tubes'),
                floorOf = new Map(),
                tubes = [],
                heading = floor(rng() * 6),
                spine = [[0, 0]],
                widthOf = main => whole(rng, main ? [min(2, a.tubeWidthMax), a.tubeWidthMax] : [1, max(1, a.tubeWidthMax - 1)]),
                // (A tube along the way d from the joint at (sx, sy), its cells from from to to
                // along it, its rows first to last to the side of it)
                add = (sx, sy, d, from, to, first, last, main, stretch) => {
                    const [dx, dy] = hex.dirs[d], [ex, ey] = hex.dirs[(d + 1) % 6],
                        cells = new Set(),
                        at = (along, row) => {
                            const i = Math.round(along - row / 2);
                            return [sx + dx * i + ex * row, sy + dy * i + ey * row];
                        };
                    for (let row = first; row <= last; row++) {
                        for (let i = ceil(from - row / 2); i <= floor(to - row / 2); i++) {
                            const k = keyOf(sx + dx * i + ex * row, sy + dy * i + ey * row);
                            if (!floorOf.has(k)) {
                                floorOf.set(k, tubes.length);
                                cells.add(k);
                            }
                        }
                    }
                    const middle = (first + last) >> 1,
                        [x0, y0] = at(from + 0.25, middle), [x1, y1] = at(to - 0.25, middle);
                    tubes.push({id:'tube ' + tubes.length, main, stretch, cells,
                        ends:[{x:x0, y:y0, out:(d + 3) % 6}, {x:x1, y:y1, out:d}]});
                };
            let sx = 0, sy = 0, side = 0, stray = 0;
            for (let stretch = 0; floorOf.size < a.maxSize && stretch < 200; stretch++) {
                const d = (heading + side + 6) % 6,
                    long = whole(rng, [a.stretchMin, a.stretchMax]),
                    count = whole(rng, [a.tubesMin, a.tubesMax]),
                    width = widthOf(true),
                    first = -((width - 1) >> 1);
                // Its main tube, past both its joints, then the others beside it, one side and
                // the other
                let low = first, high = first + width - 1;
                add(sx, sy, d, stretch ? -whole(rng, BEHIND) : -1, long + whole(rng, AHEAD), low, high, true, stretch);
                for (let n = 1; n < count; n++) {
                    const w = widthOf(false), gap = among(rng, GAPS),
                        from = whole(rng, [-BACK, floor(long / 2)]),
                        to = from + whole(rng, [a.tubeLengthMin, a.tubeLengthMax]);
                    if (n % 2) {
                        const at = high + 1 + gap;
                        add(sx, sy, d, from, to, at, at + w - 1, false, stretch);
                        high = max(high, at + w - 1);
                    } else {
                        const at = low - 1 - gap;
                        add(sx, sy, d, from, to, at - w + 1, at, false, stretch);
                        low = min(low, at - w + 1);
                    }
                }
                // (The next joint, by the main tube's end, and the way on from it: turned a
                // sixth or a third, not straying too far to one side of the way they head)
                const go = long - whole(rng, [0, 3]);
                sx += hex.dirs[d][0] * go;
                sy += hex.dirs[d][1] * go;
                spine.push([sx, sy]);
                stray += side * go * ROW;
                side = side === 0 ? (abs(stray) > STRAY ? -Math.sign(stray) : among(rng, [-1, 1])) :
                    abs(stray) > STRAY && Math.sign(stray) === side ? among(rng, [0, -side]) : among(rng, [0, 0, -side]);
            }
            // Those that touch nothing: the glass between broken through, or, too far from the
            // rest, left out
            for (let apart = this._apart(floorOf); apart.left.length; apart = this._apart(floorOf)) {
                let best = null;
                for (const k of apart.left) {
                    const [x, y] = cellOf(k);
                    for (const c of hex.disk(x, y, BREAK_THROUGH)) {
                        const n = hexDist(c, {x, y});
                        if (apart.joined.has(keyOf(c.x, c.y)) && !(best?.n <= n)) best = {n, x, y, c, tube:floorOf.get(k)};
                    }
                }
                if (!best) {
                    for (const k of apart.left) {
                        tubes[floorOf.get(k)].cells.delete(k);
                        floorOf.delete(k);
                    }
                    break;
                }
                for (const {x, y} of hex.line({x:best.x, y:best.y}, best.c, 1)) {
                    const k = keyOf(x, y);
                    if (!floorOf.has(k)) {
                        floorOf.set(k, best.tube);
                        tubes[best.tube].cells.add(k);
                    }
                }
            }
            return this._tubes = {tubes, floor:floorOf, spine, heading};
        },
        
        /** @private The keys of floor's cells joined to the start, a Set, and of the rest, a
            list. */
        _apart: function(floorOf) {
            const joined = new Set(['0,0']), queue = ['0,0'];
            for (let i = 0; i < queue.length; i++) {
                const [x, y] = cellOf(queue[i]);
                for (const [dx, dy] of hex.dirs) {
                    const k = keyOf(x + dx, y + dy);
                    if (floorOf.has(k) && !joined.has(k)) {
                        joined.add(k);
                        queue.push(k);
                    }
                }
            }
            return {joined, left:[...floorOf.keys()].filter(k => !joined.has(k))};
        },
        
        /*  The point part (0 to 1) of the way along its spine: [wx, wy], world. */
        alongSpine: function(part) {
            const pts = this.tubes().spine.map(([x, y]) => hex.center(x, y)),
                longs = pts.slice(1).map(([x, y], i) => Math.hypot(x - pts[i][0], y - pts[i][1]));
            let left = part * longs.reduce((a, b) => a + b, 0);
            for (const [i, l] of longs.entries()) {
                if (left <= l || i === longs.length - 1) {
                    const u = l ? min(1, left / l) : 0;
                    return [0, 1].map(n => pts[i][n] + (pts[i + 1][n] - pts[i][n]) * u);
                }
                left -= l;
            }
            return pts[0];
        },
        
        /*  Its plan, a new game's: {floor (as tubes', with the ways in to its bridges, null
            each), places (name -> {x, y}, with from and dir for a bridge's: see
            TileGenerator.placeOf), clear (keys of the cells nothing's put on: by the start
            and the places), rock (those kept rock, round a bridge), holes (Set of keys), decks
            ([{x, y, d, low, high}]: the way it runs, down or up, how many steps its ends are
            below its banks), broken (the keys of the cells left open in broken ones), deadEnds
            ([{x, y, out}])}. */
        plan: function() {
            const {tubes, floor:cells, spine} = this.tubes(),
                floorOf = new Map(cells),
                places = new Map(),
                clear = new Set(hex.disk(0, 0, 2).map(c => keyOf(c.x, c.y))),
                rock = new Set(),
                taken = new Set(), // (bridges' rows)
                bridges = Object.keys(this.places).filter(name => this.bridgePlaces?.[name]);
            for (const name of bridges) {
                const at = this.planBridge(name, floorOf, rock, taken);
                if (!at) {
                    console.warn('Map', this.mapCells.map.id, 'place', name, 'left out: there\'s no room for its bridge');
                    continue;
                }
                places.set(name, {x:at.from[0], y:at.from[1], from:at.from, dir:at.dir});
                for (const k of at.way) {
                    if (!floorOf.has(k)) floorOf.set(k, null);
                    clear.add(k);
                }
                clear.add(at.meets);
                for (const k of at.row) taken.add(k);
                for (const k of at.rock) rock.add(k);
            }
            // (Where a tube ends, with nothing open past it)
            const deadEnds = tubes.flatMap(t => t.ends).filter(({x, y, out}) => floorOf.has(keyOf(x, y)) &&
                    [5, 0, 1].every(e => {
                        const [dx, dy] = hex.dirs[(out + e) % 6];
                        return !floorOf.has(keyOf(x + dx, y + dy));
                    }) && !clear.has(keyOf(x, y)));
            for (const name of Object.keys(this.places)) {
                if (bridges.includes(name)) continue;
                const {along, deadEnd} = this.places[name],
                    [wx, wy] = this.alongSpine(along),
                    far = ({x, y}) => Math.hypot(...[0, 1].map(n => hex.center(x, y)[n] - [wx, wy][n])),
                    spots = (deadEnd ? deadEnds : [...cells.keys()].map(cellOf).map(([x, y]) => ({x, y})))
                        .filter(({x, y}) => !clear.has(keyOf(x, y)) && ![...places.values()].some(p => hexDist(p, {x, y}) <= CHASM_CLEAR)),
                    spot = spots.reduce((best, s) => !best || far(s) < far(best) ? s : best, null);
                if (!spot) {
                    console.warn('Map', this.mapCells.map.id, 'place', name, 'left out: there\'s nowhere for it');
                    continue;
                }
                places.set(name, {x:spot.x, y:spot.y});
                for (const c of hex.disk(spot.x, spot.y, 1)) clear.add(keyOf(c.x, c.y));
            }
            return {
                floor:floorOf, places, clear, rock,
                deadEnds:deadEnds.filter(({x, y}) => !clear.has(keyOf(x, y))),
                ...this.planChasms(floorOf, places, clear, spine)
            };
        },
        
        /** @private Where the level bridge at place name goes (see Bridges.js: {length, face,
            dir}): its row in the rock, near where its place says (along), its way in
            running straight out from its face to a tube, as wide as its opening, its first
            rows between rock: {from ([x, y], the row's first cell), dir, way (its way in's
            keys), meets (the key of a cell it comes out at), row, rock (sets of keys)}, or
            null. The nearest there with the shortest way in. */
        planBridge: function(name, floorOf, sealed, taken) {
            const B = pkg.bridges,
                {length, face, dir} = this.bridgePlaces[name],
                shape = B.shape({id:'', from:[0, 0], dir, length, face, to:{}}),
                // (The cell in front of the edge of its face with no partner, no way through:
                // see CavernsTileGenerator.placeBridge)
                [dc, de] = shape.sign > 0 ? [shape.cells[length - 1], shape.d + 1] : [shape.cells[0], shape.d + 4],
                dead = keyOf(dc.x + hex.dirs[de % 6][0], dc.y + hex.dirs[de % 6][1]),
                opening = [...new Set(shape.cells.flatMap(c => shape.face.map(f => keyOf(c.x + hex.dirs[f][0], c.y + hex.dirs[f][1]))))]
                    .filter(k => k !== dead).map(cellOf),
                along = (x, y) => B.alongOf(shape, ...hex.center(x, y)),
                mid = opening.reduce((sum, c) => sum + along(...c), 0) / opening.length,
                // (Its way in's rows, straight out from its opening, its row at (0, 0))
                rows = Array.from({length:BRIDGE_REACH}, () => []),
                row = shape.cells.map(({x, y}) => [x, y]);
            for (const {x, y} of hex.disk(0, 0, BRIDGE_REACH + length + 2)) {
                const n = B.acrossOf(shape, x, y);
                if (n >= 1 && n <= BRIDGE_REACH && abs(along(x, y) - mid) <= length / 2 + 1e-6) rows[n - 1].push([x, y]);
            }
            const mine = new Set([...row, ...rows.slice(0, BRIDGE_ROWS + 1).flat()].map(c => c.join())),
                rock = [...new Set([...row, ...rows.slice(0, BRIDGE_ROWS).flat()]
                    .flatMap(([x, y]) => hex.dirs.map(([dx, dy]) => keyOf(x + dx, y + dy))))].filter(k => !mine.has(k)).map(cellOf),
                [wx, wy] = this.alongSpine(this.places[name].along),
                middle = hex.cellAtWorld(wx, wy);
            let best = null;
            for (const {x, y} of hex.disk(middle.x, middle.y, BRIDGE_SEEK)) {
                const at = ([cx, cy]) => keyOf(x + cx, y + cy),
                    free = c => (k => !floorOf.has(k) && !sealed.has(k) && !taken.has(k))(at(c)),
                    near = hexDist(middle, {x, y});
                if (best && near >= best.cost || hexDist({x, y}, {x:0, y:0}) < BRIDGE_ROWS + 2) continue;
                if (!row.every(free) || !rows.slice(0, BRIDGE_ROWS).flat().every(free) || !rock.every(c => !floorOf.has(at(c)) && !taken.has(at(c)))) continue;
                for (let n = BRIDGE_ROWS; n < BRIDGE_REACH; n++) {
                    const meets = rows[n].find(c => floorOf.has(at(c)));
                    if (meets) {
                        const cost = near + 1.5 * n;
                        if (!best || cost < best.cost) {
                            best = {
                                cost, from:[x, y], dir,
                                way:new Set(rows.slice(0, n).flat().map(at)), meets:at(meets),
                                row:new Set(row.map(at)), rock:new Set(rock.map(at))
                            };
                        }
                        break;
                    }
                    if (!rows[n].every(free)) break;
                }
            }
            return best;
        },
        
        // ---- Chasms ----
        
        /** @private Its chasms and what's over them, on floorOf's cells: {holes, decks, broken}
            (see plan). First brokenBridges wide ones, a third of the way across the map from
            each other or so, each right across everything with a broken bridge over it in
            every tube it can have one (its decks run out from both sides, the middle fallen
            in); then the narrow ones, at three angles, chasmSpacing apart. What would cut more
            than CUT_OFF_MOST cells off for good (from one who can walk and jump), or any of the
            places or the end, is left out, a part at a time. Then whole bridges over
            bridgeChance % of where a narrow one crosses a tube, but no more than leave jumpsMin
            jumps on the shortest way from the start to the end. */
        planChasms: function(floorOf, places, clear, spine) {
            const a = this.attrs,
                rng = this.rngAt('chasms'),
                keys = [...floorOf.keys()],
                index = new Map(keys.map((k, i) => [k, i])),
                xy = keys.map(cellOf),
                world = xy.map(([x, y]) => hex.center(x, y)),
                n = keys.length,
                iOf = (x, y) => index.get(keyOf(x, y)) ?? -1,
                // Each cell's six neighbors, and its twelve jumps (two away, over one or between
                // two, one of them no wall), -1 for none
                walks = xy.map(([x, y]) => hex.dirs.map(([dx, dy]) => iOf(x + dx, y + dy))),
                jumps = xy.map(([x, y], i) => hex.dirs.flatMap(([dx, dy], e) => {
                    const f = (e + 1) % 6, [fx, fy] = hex.dirs[f], w = walks[i];
                    return [w[e] >= 0 ? iOf(x + 2 * dx, y + 2 * dy) : -1, w[e] >= 0 || w[f] >= 0 ? iOf(x + dx + fx, y + dy + fy) : -1];
                })),
                hole = new Uint8Array(n),
                start = iOf(0, 0),
                [endX, endY] = spine.at(-1),
                end = world.reduce((best, [wx, wy], i) => {
                    const [ex, ey] = hex.center(endX, endY), far = Math.hypot(wx - ex, wy - ey);
                    return far < best.far ? {far, i} : best;
                }, {far:Infinity, i:0}).i,
                must = [end, ...[...places.values()].map(p => p.from ? null : iOf(p.x, p.y)).filter(i => i !== null && i >= 0),
                    ...[...floorOf].filter(([, t]) => t === null).map(([k]) => index.get(k))],
                kept = new Uint8Array(n), // (where there's never one)
                // How many can't be got to from the start, walking and jumping, or Infinity if
                // the end or a place can't
                cutOff = () => {
                    const seen = new Uint8Array(n), queue = [start];
                    seen[start] = 1;
                    let open = 0;
                    for (let i = 0; i < queue.length; i++) {
                        for (const list of [walks, jumps]) {
                            for (const j of list[queue[i]]) {
                                if (j >= 0 && !hole[j] && !seen[j]) {
                                    seen[j] = 1;
                                    queue.push(j);
                                }
                            }
                        }
                    }
                    for (let i = 0; i < n; i++) if (!hole[i]) open++;
                    return must.every(i => seen[i]) ? open - queue.length : Infinity;
                },
                // The least jumps from the start to the end
                jumpsToEnd = () => {
                    const least = new Array(n).fill(Infinity);
                    let edge = [start], next = [];
                    least[start] = 0;
                    for (let far = 0; edge.length; far++, edge = next, next = []) {
                        for (let i = 0; i < edge.length; i++) {
                            for (const j of walks[edge[i]]) {
                                if (j >= 0 && !hole[j] && least[j] > far) {
                                    least[j] = far;
                                    edge.push(j);
                                }
                            }
                        }
                        if (least[end] <= far) return far;
                        for (const i of edge) {
                            for (const j of jumps[i]) {
                                if (j >= 0 && !hole[j] && least[j] > far + 1) {
                                    least[j] = far + 1;
                                    next.push(j);
                                }
                            }
                        }
                    }
                    return Infinity;
                },
                // Those of list (indexes) next to each other, a part at a time: [[index]]
                partsOf = list => {
                    const left = new Set(list), out = [];
                    while (left.size) {
                        const queue = [left.values().next().value];
                        left.delete(queue[0]);
                        for (let i = 0; i < queue.length; i++) {
                            for (const j of walks[queue[i]]) if (left.delete(j)) queue.push(j);
                        }
                        out.push(queue);
                    }
                    return out;
                },
                // The cells within half of the line at angle whose distance from (0, 0) is off
                lineAt = (angle, off, half) => {
                    const sway = (rng() - 0.5) * 2 * CHASM_SWAY, nx = -sin(angle + sway), ny = cos(angle + sway), out = [];
                    world.forEach(([wx, wy], i) => {
                        if (!kept[i] && abs(wx * nx + wy * ny - off) < half) out.push(i);
                    });
                    return out;
                },
                // The shortest straight way over part (a chasm where it crosses a tube): {row
                // (its cells' indexes), d}, or null
                spanOver = part => {
                    const inPart = new Set(part),
                        [cx, cy] = [0, 1].map(m => part.reduce((sum, i) => sum + world[i][m], 0) / part.length);
                    let best = null;
                    for (const i of part) {
                        for (let d = 0; d < 6; d++) {
                            const from = walks[i][(d + 3) % 6];
                            if (from < 0 || hole[from] || inPart.has(from)) continue;
                            const row = [];
                            let j = i;
                            while (j >= 0 && inPart.has(j) && row.length <= SPAN_MOST) {
                                row.push(j);
                                j = walks[j][d];
                            }
                            if (j < 0 || hole[j] || row.length > SPAN_MOST) continue;
                            const m = world[row[row.length >> 1]],
                                cost = row.length * 10 + Math.hypot(m[0] - cx, m[1] - cy);
                            if (!best || cost < best.cost) best = {cost, row, d};
                        }
                    }
                    return best;
                },
                decks = new Map(), // index -> {d, low, high}
                broken = new Set(),
                angles = CHASM_ANGLES.map(v => v + this.tubes().heading * SIXTH);
            for (let i = 0; i < n; i++) {
                const c = {x:xy[i][0], y:xy[i][1]},
                    spots = [{x:0, y:0}, {x:endX, y:endY}, ...[...places.values()]];
                if (clear.has(keys[i]) || spots.some(p => hexDist(p, c) <= CHASM_CLEAR)) kept[i] = 1;
            }
            // The wide ones: each across the way the tubes there run, as near as an angle is
            for (let b = 0; b < a.brokenBridges; b++) {
                for (let tries = 0; tries < 6; tries++) {
                    const part = (b + 0.5 + (rng() - 0.5) * 0.7) / a.brokenBridges,
                        [wx, wy] = this.alongSpine(part), [px, py] = this.alongSpine(min(1, part + 0.01)),
                        way = Math.atan2(py - wy, px - wx),
                        angle = angles.reduce((best, v) => abs(sin(v - way)) > abs(sin(best - way)) ? v : best),
                        // (Not the whole map's width: the tubes that run together there)
                        line = lineAt(angle, wx * -sin(angle) + wy * cos(angle), CHASM_HALF_WIDE)
                            .filter(i => Math.hypot(world[i][0] - wx, world[i][1] - wy) < STRAY && !hole[i]),
                        was = decks.size;
                    for (const cells of partsOf(line)) {
                        const span = spanOver(cells),
                            decked = [];
                        for (const i of cells) hole[i] = 1;
                        if (span && span.row.length > 1) {
                            const {row, d} = span, gap = row.length > 2 ? row.length >> 1 : 1;
                            row.forEach((i, at) => {
                                if (at === gap) return;
                                // (Sagging toward what's fallen in, a step a cell)
                                const down = at < gap, from = down ? at : row.length - 1 - at;
                                decks.set(i, {d:down ? d : (d + 3) % 6, low:-from - 1, high:-from});
                                decked.push(i);
                                hole[i] = 0;
                            });
                            broken.add(row[gap]);
                        }
                        if (cutOff() > CUT_OFF_MOST) {
                            for (const i of cells) hole[i] = 0;
                            for (const i of decked) decks.delete(i);
                            if (decked.length) broken.delete(span.row[span.row.length > 2 ? span.row.length >> 1 : 1]);
                        }
                    }
                    if (decks.size > was) break;
                }
            }
            for (let i = 0; i < n; i++) {
                if (!hole[i] && !decks.has(i)) continue;
                for (const c of hex.disk(...xy[i], CHASM_APART)) {
                    const j = iOf(c.x, c.y);
                    if (j >= 0) kept[j] = 1;
                }
            }
            // The narrow ones, right across everything, each part of one kept only if it
            // cuts nothing off
            const narrow = [];
            for (const angle of angles) {
                const offs = world.map(([wx, wy]) => wx * -sin(angle) + wy * cos(angle)),
                    most = offs.reduce((m, v) => max(m, v), -Infinity);
                for (let off = offs.reduce((m, v) => min(m, v), Infinity) + rng() * 8; off < most;
                    off += a.chasmSpacingMin + rng() * max(0, a.chasmSpacingMax - a.chasmSpacingMin)) {
                    for (const cells of partsOf(lineAt(angle, off, CHASM_HALF).filter(i => !hole[i]))) {
                        for (const i of cells) hole[i] = 1;
                        if (cutOff() > CUT_OFF_MOST) {
                            for (const i of cells) hole[i] = 0;
                        } else {
                            narrow.push(cells);
                        }
                    }
                }
            }
            // Whole bridges over some
            const whole = [];
            for (const cells of order(rng, narrow)) {
                if (rng() * 100 >= a.bridgeChance) continue;
                const span = spanOver(cells);
                if (!span || span.row.some(i => decks.has(i))) continue;
                for (const i of span.row) {
                    decks.set(i, {d:span.d, low:0, high:0, over:true});
                    hole[i] = 0;
                }
                whole.push(span.row);
            }
            while (whole.length && jumpsToEnd() < a.jumpsMin) {
                for (const i of whole.pop()) {
                    decks.delete(i);
                    hole[i] = 1;
                }
            }
            return {
                holes:new Set(keys.filter((k, i) => hole[i])),
                decks:[...decks].map(([i, deck]) => ({x:xy[i][0], y:xy[i][1], ...deck})),
                broken:new Set([...broken].map(i => keys[i])),
                jumps:jumpsToEnd()
            };
        }
    });
})(hc);
