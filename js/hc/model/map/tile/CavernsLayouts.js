/*  Layouts at places (a module the caverns tile generator includes: see
    CavernsTileGenerator.js): a layout laid out by hand (see LayoutKit.js: a temple, a room
    with traps and treasure) put at a place whose spec has one (see parsePlaces), apart from
    its cavern, in the rock past its edge and joined to it by a tunnel, or within it, over
    its floor.
    
    Which layout is picked from the seed (by its place's weights, if it has more than one),
    and how it's turned and mirrored (see LayoutKit.orient): as its place says, else as the
    layout itself does, else at random. Its cells are made from it with the blocks they're
    in (see makeBlock, makeLaid), their random parts from the seed, so a cell comes out the
    same whatever order they're made in; the cells next to it (in its cavern, within) are
    plain floor, with no stalagmite, pool, hole or anything else on them, so nothing blocks
    its ways in. Its place is its open cell nearest its middle; a place in its legend is the
    map's place "<its place>/<name>" (temple/altar), where the map's fixtures and
    teleporters may go. Where each is ({id, x, y (its middle), turn, mirror}) is kept with
    the generator's state, and the layouts themselves with the game (see
    GameMap.exportComponents), so a saved game carries on the same.
    
    Its enemies (its legend's: see LayoutKit.js) spawn the first time one of your pieces
    sees any cell of it (see wakeLayouts), each on its own cell, else on the nearest of the
    layout's other open cells it fits on (see SpawnGenerator.spawnGroup), leashed to its cell
    (see Spawners.js), so they keep to it, going after only those of your pieces near it.
    Which have spawned (woken) is kept with the generator's state.
    
    Apart: an entrance of it (see LayoutKit.js) looks back at the cavern, depth rows (its
    place's, [least, most], or LAYOUT_DEPTH) past the cavern's edge: straight out behind
    that entrance, or a little round (LAYOUT_TURNS), or farther out, where it and the rock
    round it take in least of what's open (none, if they can), and never a tunnel's path,
    a stream's water, the start, another place's way in, rock or layout, or a cell made
    already. Turned at random, it's tried each way, so it's any way round with an entrance
    looking back. The rock round it is kept (sealed: see makeBlock) but in front of that
    entrance, where a tunnel (forced open) runs to the cavern's middle, winding as a level
    bridge's does (its place's tangle: see placeBridge), as wide as the narrowest tunnels.
    
    Within: over the cavern's floor, as near its middle as it fits, not on the start or
    next to it, another place, rock or layout, a stream or a pool (nor next to one), with
    the cavern's ways in still open and joined through it, and to the start (in its
    cavern), and to its entrances (or, without any, one of its open cells). Where it fits
    better so, it may run into the rock round the cavern (that's no part of another cavern
    or tunnel), carved out for it: a vault in the cavern's side.
    
    With a network, either is put once the map's streams are laid (see placePending), so
    they go as they would without it; and its place, unlike others, doesn't set its site's
    level (see isFixedSite), so the ground they're carved in stays as high. The ground
    round it is level, at its map's base (see levelSpots), its cells as high as the layout
    says. */
(pkg => {
    'use strict';
    
    const {
            attrs:{pick}, hex, hexDist, rollBetween,
            cavernsKit:{MIN_REACH, MAX_STEP, approach, meander, sweep}
        } = pkg,
        {cellOf} = pkg.hex,
        
        {sqrt, sin, cos, atan2, hypot, floor, max, min} = Math,
        
        LAYOUT_DEPTH = [3, 6],   // how far past its cavern's edge a layout apart is, rows, if its place doesn't say
        LAYOUT_DEPTH_MORE = 8,   // ...how much farther it may be, to fit
        LAYOUT_TURNS = [0, 0.45, -0.45, 0.9, -0.9], // ...and how far round from straight out (radians)
        LAYOUT_LEAD = sqrt(3),   // how far its tunnel runs straight out from its entrance (world units: see placeBridge)
        LAYOUT_RAMP = 6,         // ...and how far on, winding, its swing grows to its full
        ROW = sqrt(3) / 2,       // how far apart rows of cells are (world units)
        BAD = 1000,              // what it costs to take a cell it mustn't (see layoutApart)
        
        key = (x, y) => x + ',' + y,
        nearStart = (x, y) => hexDist({x, y}, {x:0, y:0}) <= 1;
    
    pkg.CavernsLayouts = new JS.Module('CavernsLayouts', {
        /*  Puts place name's layout at site (i, j)'s cavern (see above), and finds the places
            in it. Returns its place's cell, {x, y}, or null if there's no room for it. */
        placeLayout: function(i, j, name) {
            const spec = this.places[name],
                rng = this.game.rngFor('cave-layout', name),
                ids = Object.keys(spec.layout),
                id = ids.length > 1 ? pick(spec.layout, rng) : ids[0],
                layout = this.layouts?.[id];
            if (!layout) return null;
            const turn = spec.turn ?? layout.turn ?? null,
                mirror = spec.mirror ?? layout.mirror ?? null,
                // (Each way it may be turned, in an order from the seed)
                ways = [];
            for (const m of mirror === null ? [false, true] : [mirror]) {
                for (const t of turn === null ? [0, 1, 2, 3, 4, 5] : [turn]) ways.push([t, m]);
            }
            for (let n = ways.length - 1; n > 0; n--) {
                const r = floor(rng() * (n + 1));
                [ways[n], ways[r]] = [ways[r], ways[n]];
            }
            const at = spec.within ? this.layoutWithin(i, j, layout, ways) : this.layoutApart(i, j, name, layout, ways, rng);
            if (!at) return null;
            const rec = {id, x:at.x, y:at.y, turn:at.turn, mirror:at.mirror, site:i + ',' + j};
            this.placedLayouts.set(name, rec);
            const cells = this.layLaid(name, rec),
                [wx, wy] = hex.center(at.x, at.y);
            let place = null, best = Infinity;
            for (const [x, y, e] of cells) {
                if (e.place) this.found(name + '/' + e.place, i, j, {x, y});
                if (!e.wall && !e.hole) {
                    const [cx, cy] = hex.center(x, y), d = hypot(cx - wx, cy - wy);
                    if (d < best - 1e-9) {
                        best = d;
                        place = {x, y};
                    }
                }
            }
            return place ?? {x:at.x, y:at.y};
        },
        
        /*  Lays place name's layout where rec ({id, x, y, turn, mirror}: see placeLayout)
            says: its cells, to be made from it (see makeLaid). Returns them, [[x, y,
            entry]] (none, if there's no such layout). */
        layLaid: function(name, rec) {
            const layout = this.layouts?.[rec.id],
                cells = layout ? pkg.layoutKit.orient(layout, rec.x, rec.y, rec.turn, rec.mirror) : [];
            for (const [x, y, e] of cells) this.laid.set(key(x, y), {e, name});
            this.layoutCells.set(name, cells);
            return cells;
        },
        
        /*  Spawns the enemies of each layout that has any (see above), the first time one of
            your pieces sees one of its cells (each layout once: woken). */
        wakeLayouts: function() {
            const mc = this.mapCells;
            for (const [name, cells] of this.layoutCells) {
                if (this.woken.has(name) || !cells.some(([, , e]) => e.enemy) ||
                    !cells.some(([x, y]) => this.isMade(x, y) && mc.inSight(x, y))) continue;
                this.woken.add(name);
                const open = cells.filter(([, , e]) => !e.wall && !e.hole);
                for (const [x, y, e] of cells) {
                    if (!e.enemy) continue;
                    const rng = this.game.rngFor('laid-enemy', key(x, y));
                    if (rng() * 100 >= e.enemyChance) continue;
                    const ids = Object.keys(e.enemy),
                        id = ids.length > 1 ? pick(e.enemy, rng) : ids[0],
                        // (Its cell, else the nearest of the layout's others)
                        spots = [[x, y], ...open.filter(([ox, oy]) => ox !== x || oy !== y)
                            .map(([ox, oy]) => [ox, oy, hexDist({x:ox, y:oy}, {x, y})])
                            .sort((a, b) => a[2] - b[2]).map(([ox, oy]) => [ox, oy])],
                        pieces = mc.map.spawnGenerator.spawnGroup(id, spots);
                    if (!pieces) continue;
                    const [hx, hy] = mc.at(x, y),
                        leash = {x:hx, y:hy, wander:rollBetween(...e.wander, rng), aggro:rollBetween(...e.aggro, rng), guard:false};
                    for (const p of pieces) p.leash = {...leash};
                    this.game.setUnaware(pieces, 'leash'); // (see Stealth.js)
                    this.game.goLurking(pieces);
                }
            }
        },
        
        /*  Makes laid cell (x, y) ({e}: see layLaid) as its entry says (see
            LayoutKit.makeCell): its terrain, but where it has some already, and its fixture,
            but where it has one already (one put at a place in it: see
            GameMap.placeWaiting) or a piece. */
        makeLaid: function(x, y, {e}) {
            const cells = this.mapCells;
            pkg.layoutKit.makeCell(cells, x, y, e, this.game.rngFor('laid', key(x, y)), this.attrs,
                {terrain:!cells.hasTerrain(x, y), fixture:!cells.hasFixture(x, y)});
        },
        
        // Whether cell (x, y) is next to a laid cell (see above), and not one.
        nextToLaid: function(x, y) {
            return !this.laid.has(key(x, y)) && hex.dirs.some(([dx, dy]) => this.laid.has(key(x + dx, y + dy)));
        },
        
        /*  Where layout goes apart from site (i, j)'s cavern for place name (its depth and
            tangle: see above), turned one of ways ([[turn, mirror]], in order): {x, y (its
            middle), turn, mirror}, the rock round it sealed and its tunnel opened (forced);
            or null if there's no room for it. rng is its place's. */
        layoutApart: function(i, j, name, layout, ways, rng) {
            const spec = this.places[name],
                cavern = this.cavern(i, j),
                s = this.site(i, j),
                cells = this.mapCells,
                [least, most] = spec.depth ?? LAYOUT_DEPTH,
                depth0 = least + floor(rng() * (most - least + 1)),
                centers = [...cavern].map(k => hex.center(...cellOf(k))),
                arounds = new Map(),
                aroundOf = (x, y) => {
                    const sk = this.siteOf(x, y).join();
                    if (!arounds.has(sk)) arounds.set(sk, this.around(...this.siteOf(x, y)));
                    return arounds.get(sk);
                },
                onPath = k => aroundOf(...cellOf(k)).tunnels.some(t => t.spine.has(k)),
                // How bad it is for cell key k to be one of its cells (inside) or the rock
                // round it: BAD if it mustn't be (see above), 1 if it's open, else 0
                cost = (k, inside) => {
                    const [x, y] = cellOf(k),
                        a = aroundOf(x, y);
                    if (nearStart(x, y) || this.forced.has(k) || this.laid.has(k) || this.isMade(x, y) || this.water.has(k) || this.bridgeRows.has(k) ||
                        (inside && this.sealed.has(k)) || a.tunnels.some(t => t.spine.has(k))) {
                        return BAD;
                    }
                    return a.caverns.some(c => c.has(k)) || a.tunnels.some(t => t.cells.has(k)) ? 1 : 0;
                },
                // Its cells turned each way, from its middle, with its entrances: each with
                // the way it looks out ([ux, uy], a world unit long) and the ways out of it
                // ([dx, dy]: to the cells in front of it)
                shapes = ways.map(([turn, mirror]) => {
                    const own = pkg.layoutKit.orient(layout, 0, 0, turn, mirror),
                        has = new Set(own.map(([x, y]) => key(x, y))),
                        entrances = [];
                    for (const [x, y, e] of own) {
                        if (!e.entrance) continue;
                        const outs = hex.dirs.filter(([dx, dy]) => !has.has(key(x + dx, y + dy))),
                            [ux, uy] = outs.reduce(([sx, sy], [dx, dy]) => {
                                const [wx, wy] = hex.center(dx, dy);
                                return [sx + wx, sy + wy];
                            }, [0, 0]),
                            length = hypot(ux, uy);
                        if (length > 1e-6) entrances.push({x, y, ux:ux / length, uy:uy / length, outs});
                    }
                    return {turn, mirror, own, entrances};
                }),
                // It turned as shape is, depth rows past the cavern's edge, out behind
                // entrance e, turned round by by: {shape, e, mid (its middle), inside (its
                // cells' keys), opening (those in front of e), rock (those round it but
                // those)}
                tryAt = (shape, e, depth, by) => {
                    const angle = atan2(-e.uy, -e.ux) + by,
                        tx = cos(angle), ty = sin(angle),
                        reach = max(...centers.map(([wx, wy]) => (wx - s.wx) * tx + (wy - s.wy) * ty)),
                        back = max(...shape.own.map(([x, y]) => {
                            const [wx, wy] = hex.center(x, y);
                            return -(wx * tx + wy * ty);
                        })),
                        d = reach + (depth + 0.5) * ROW + back,
                        mid = hex.cellAtWorld(s.wx + tx * d, s.wy + ty * d),
                        inside = new Set(shape.own.map(([x, y]) => key(mid.x + x, mid.y + y))),
                        opening = new Set(e.outs.map(([dx, dy]) => key(mid.x + e.x + dx, mid.y + e.y + dy))),
                        rock = new Set();
                    for (const k of inside) {
                        const [x, y] = cellOf(k);
                        for (const [dx, dy] of hex.dirs) {
                            const q = key(x + dx, y + dy);
                            if (!inside.has(q) && !opening.has(q)) rock.add(q);
                        }
                    }
                    return {shape, e, mid, inside, opening, rock};
                },
                tangle = spec.tangle ?? this.attrs.tangle / 200,
                reach = max(MIN_REACH, this.attrs.tunnelWidthMin / 2),
                // The cells its tunnel opens, from in front of its entrance to the cavern's
                // middle (see above), if they join it to the cavern; else null
                tunnelOf = t => {
                    const tunnelRng = this.game.rngFor('cave-layout-tunnel', name),
                        {e, mid} = t,
                        [cx, cy] = hex.center(mid.x + e.x, mid.y + e.y),
                        [mx, my] = [cx + e.ux, cy + e.uy],
                        way = new Set(t.opening),
                        joined = () => {
                            const seen = new Set(t.opening),
                                queue = [...t.opening];
                            for (let n = 0; n < queue.length; n++) {
                                if (cavern.has(queue[n])) return true;
                                const [x, y] = cellOf(queue[n]);
                                for (const [dx, dy] of hex.dirs) {
                                    const q = key(x + dx, y + dy);
                                    if (cavern.has(q)) return true;
                                    if (!seen.has(q) && way.has(q) && !t.inside.has(q) && !t.rock.has(q) && !this.bridgeRows.has(q)) {
                                        seen.add(q);
                                        queue.push(q);
                                    }
                                }
                            }
                            return false;
                        };
                    if (tangle > 1) {
                        for (let d = 0; d <= LAYOUT_LEAD; d += MAX_STEP / 2) sweep(mx + e.ux * d, my + e.uy * d, reach, way);
                        for (const [x, y] of meander(tunnelRng, mx + e.ux * LAYOUT_LEAD, my + e.uy * LAYOUT_LEAD, s.wx, s.wy,
                            min(1.3, 0.55 * tangle), LAYOUT_RAMP)) {
                            sweep(x, y, reach, way);
                        }
                    }
                    if (tangle <= 1 || !joined()) {
                        for (const [x, y] of approach(tunnelRng, mx, my, atan2(e.uy, e.ux), s.wx, s.wy, min(1, tangle))) {
                            sweep(x, y, reach, way);
                        }
                    }
                    return joined() ? way : null;
                },
                tries = [];
            if (!shapes.some(shape => shape.entrances.length)) return null;
            // The first that takes in nothing open (if its tunnel joins it to the cavern), else
            // the one that takes in least
            let chosen = null;
            search: for (let depth = depth0; depth <= most + LAYOUT_DEPTH_MORE; depth++) {
                for (const by of LAYOUT_TURNS) {
                    for (const shape of shapes) {
                        for (const e of shape.entrances) {
                            const t = tryAt(shape, e, depth, by);
                            // (What may reach it settled first, so what's open round it is as
                            // it'll be)
                            if (this.network) {
                                const blocks = new Set([...t.inside, ...t.rock].map(k => this.blocks.of(...cellOf(k)).join()));
                                for (const bk of blocks) this.settleNear(...cellOf(bk));
                            }
                            t.cost = 0;
                            for (const k of t.inside) t.cost += cost(k, true);
                            for (const k of t.rock) t.cost += cost(k, false);
                            tries.push(t);
                            if (!t.cost && (t.way = tunnelOf(t))) {
                                chosen = t;
                                break search;
                            }
                        }
                    }
                }
            }
            if (!chosen) {
                for (const t of tries.filter(t => t.cost && t.cost < BAD).sort((a, b) => a.cost - b.cost)) {
                    if ((t.way = tunnelOf(t))) {
                        chosen = t;
                        break;
                    }
                }
            }
            if (!chosen) return null;
            for (const k of chosen.rock) {
                const [x, y] = cellOf(k);
                // (Never a tunnel's path, so the network stays joined: see placeBridge)
                if (nearStart(x, y) || this.forced.has(k) || onPath(k)) continue;
                this.sealed.add(k);
                if (this.isMade(x, y) && cells.isOpen(x, y) && !cells.hasFixture(x, y) && !cells.hasGround(x, y) &&
                    !cells.pieceAt(x, y)) {
                    cells.setWall(x, y, this.attrs.rockSolid);
                }
            }
            for (const k of chosen.way) {
                const [x, y] = cellOf(k);
                if (nearStart(x, y) || chosen.inside.has(k) || chosen.rock.has(k)) continue;
                this.sealed.delete(k);
                this.forced.add(k);
                if (cells.isWall(x, y)) {
                    cells.clearTerrain(x, y);
                    const top = this.reliefAt(x, y);
                    if (top) cells.setTop(x, y, top);
                }
            }
            return {x:chosen.mid.x, y:chosen.mid.y, turn:chosen.shape.turn, mirror:chosen.shape.mirror};
        },
        
        /*  Where layout goes within site (i, j)'s cavern (see above), turned one of ways
            ([[turn, mirror]], in order): {x, y (its middle), turn, mirror}, or null if it
            fits nowhere. */
        layoutWithin: function(i, j, layout, ways) {
            const cavern = this.cavern(i, j),
                s = this.site(i, j),
                a = this.around(i, j),
                taken = new Set([...this.placesFound.values()].map(p => key(p.x, p.y))),
                nears = new Map(),
                pools = new Map(),
                // (A stream's, or a pool's in a basin, which would run: see basinTop)
                pooled = k => {
                    if (!pools.has(k)) {
                        const [x, y] = cellOf(k),
                            [bi, bj] = this.blocks.of(x, y),
                            bk = bi + ',' + bj;
                        if (!nears.has(bk)) nears.set(bk, this.near(bi, bj));
                        const t = this.tileOf(x, y, nears.get(bk));
                        pools.set(k, !!t?.water || (!!t?.patch && this.basinTop(t.patch) !== null));
                    }
                    return pools.get(k);
                },
                arounds = new Map(),
                aroundOf = (x, y) => {
                    const sk = this.siteOf(x, y).join();
                    if (!arounds.has(sk)) arounds.set(sk, this.around(...this.siteOf(x, y)));
                    return arounds.get(sk);
                },
                // (The cavern's floor, or the rock round it; but nothing else's)
                free = k => {
                    const [x, y] = cellOf(k);
                    if (nearStart(x, y) || this.forced.has(k) || this.sealed.has(k) || this.laid.has(k) || taken.has(k)) return false;
                    if (cavern.has(k)) return !pooled(k);
                    const near = aroundOf(x, y);
                    return !near.caverns.some(c => c.has(k)) && !near.tunnels.some(t => t.cells.has(k));
                },
                // Its ways in: its cells next to a tunnel's that isn't its (or a dead end's,
                // or a loop's)
                outside = new Set(a.tunnels.flatMap(t => [...t.cells]).filter(k => !cavern.has(k))),
                mouths = [...cavern].filter(k => {
                    const [x, y] = cellOf(k);
                    return hex.dirs.some(([dx, dy]) => outside.has(key(x + dx, y + dy)));
                }),
                anchors = [...cavern].map(k => {
                    const [x, y] = cellOf(k), [wx, wy] = hex.center(x, y);
                    return [x, y, hypot(wx - s.wx, wy - s.wy)];
                }).sort((p, q) => p[2] - q[2] || p[0] - q[0] || p[1] - q[1]);
            for (const [turn, mirror] of ways) {
                const own = pkg.layoutKit.orient(layout, 0, 0, turn, mirror);
                for (const [ax, ay] of anchors) {
                    const inside = new Map(own.map(([x, y, e]) => [key(ax + x, ay + y), e]));
                    if (![...inside.keys()].every(free)) continue;
                    const ring = new Set();
                    for (const k of inside.keys()) {
                        const [x, y] = cellOf(k);
                        for (const [dx, dy] of hex.dirs) {
                            const q = key(x + dx, y + dy);
                            if (!inside.has(q)) ring.add(q);
                        }
                    }
                    if ([...ring].some(k => this.laid.has(k) || (cavern.has(k) && pooled(k)))) continue;
                    // (Still open and joined through it, from a way in)
                    const open = k => inside.has(k) ? !inside.get(k).wall && !inside.get(k).hole : cavern.has(k),
                        must = [...mouths, ...cavern.has('0,0') ? ['0,0'] : []],
                        entrances = [...inside].filter(([, e]) => e.entrance).map(([k]) => k);
                    if (!must.every(open)) continue;
                    const first = must[0] ?? [...cavern].find(k => !inside.has(k)),
                        seen = new Set(first ? [first] : []),
                        queue = [...seen];
                    for (let n = 0; n < queue.length; n++) {
                        const [x, y] = cellOf(queue[n]);
                        for (const [dx, dy] of hex.dirs) {
                            const q = key(x + dx, y + dy);
                            if (!seen.has(q) && open(q)) {
                                seen.add(q);
                                queue.push(q);
                            }
                        }
                    }
                    if (must.every(k => seen.has(k)) && (entrances.length ? entrances.every(k => seen.has(k)) :
                        [...inside.keys()].some(k => open(k) && seen.has(k)))) {
                        return {x:ax, y:ay, turn, mirror};
                    }
                }
            }
            return null;
        }
    });
})(hc);
