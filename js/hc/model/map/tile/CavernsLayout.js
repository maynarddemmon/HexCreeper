/*  The caverns' layout: the network they grow in, with a maxSize, and the lattice of
    sites, caverns, tunnels and dead ends (a module the caverns tile generator includes:
    see CavernsTileGenerator.js). */
(pkg => {
    'use strict';
    
    const {
            attrs:{pick}, hex,
            cavernsKit:{TAU, CELL_AREA, JITTER, JUNCTION_JITTER, WOBBLE, WOBBLE_MAX, MIN_REACH, MAX_STEP, wander, loop, sweep}
        } = pkg,
        
        {sqrt, sin, cos, atan2, hypot, ceil, floor, max, PI} = Math,
        
        JOIN_SHIFT = 0.3,        // the most a cavern moves toward those it's joined to
        JOIN_GAP = 2,            // the most rock left between two caverns for them to be joined
        SPINE_RADIUS = 0.75;     // how near a tunnel's path a cell is kept clear
    
    pkg.CavernsLayout = new JS.Module('CavernsLayout', {
        // ---- A network of limited size ----
        // With a maxSize, the caverns are a network grown from the start's: each site
        // added is next to one already in it, joined to it by a tunnel (its parent), until
        // the network's open cells (its caverns, tunnels, dead ends and cavern loops) reach
        // maxSize (the last site may go over). Sites never added are rock. All of it is grown
        // when the game starts, from the seed, and made (see makeAll). (settleNear still
        // settles what's left round a block made later: rock past the network's edge.)
        // A site that would be a dead end (see wantsDeadEnd) is one if some other site can
        // still grow, and then nothing grows from it.
        
        // Whether site key is in the network, or never will be (always, without a maxSize).
        isSettled: function(key) {
            const n = this.network;
            return !n || n.sites.has(key) || n.excluded.has(key);
        },
        
        // Whether site (i, j) is in the network, or there's no maxSize.
        inNetwork: function(i, j) {
            return !this.network || this.network.sites.has(i + ',' + j);
        },
        
        // The neighbors [i, j] of site (i, j) in the network that could still be added
        // from it (not settled, and in within, a set of keys, if given), or none if it's a
        // dead end or not in it.
        growable: function(i, j, within) {
            const s = this.network.sites.get(i + ',' + j);
            return s && !s.deadEnd ? hex.dirs.map(([di, dj]) => [i + di, j + dj])
                .filter(q => !this.isSettled(q.join()) && (!within || within.has(q.join()))) : [];
        },
        
        // Adds site (i, j) to the network, with a tunnel to its parent ([i, j], or null
        // for the start's), and tunnels to its other neighbors in it at loops%.
        addSite: function(i, j, parent) {
            const n = this.network,
                key = i + ',' + j,
                CTG = pkg.CavernsTileGenerator,
                // (The network before it, for its places, if it has any: see findPlaces)
                findsPlaces = Object.keys(this.places ?? {}).length > this.placesFound.size,
                size = n.cells.size,
                caverns = findsPlaces ?
                    n.order.filter(k => !this.site(...k.split(',').map(Number)).junction).length : 0;
            n.sites.set(key, {parent, deadEnd:false});
            n.order.push(key);
            if (parent) {
                n.edges.add(CTG.tunnelKey(key, parent.join()));
                n.sites.get(key).deadEnd = this.wantsDeadEnd(i, j) && n.order.some(k => k !== key && this.growable(...k.split(',').map(Number)).length > 0);
                if (!n.sites.get(key).deadEnd) {
                    for (const [di, dj] of hex.dirs) {
                        const nk = (i + di) + ',' + (j + dj),
                            tk = CTG.tunnelKey(key, nk);
                        if (nk !== parent.join() && n.sites.has(nk) && !n.sites.get(nk).deadEnd && this.game.rngFor('cave-loop', tk)() * 100 < this.attrs.loops) {
                            n.edges.add(tk);
                        }
                    }
                }
            }
            this.addCells(i, j);
            if (findsPlaces) this.findPlaces(i, j, size, caverns);
        },
        
        // Counts site (i, j)'s open cells in the network's: its cavern, its tunnels, and its
        // dead end's shape and cavern loop if it has them.
        addCells: function(i, j) {
            const n = this.network,
                key = i + ',' + j,
                parts = [this.cavern(i, j), this.deadEndShape(i, j)?.cells, this.cavernLoop(i, j)?.cells];
            for (const tk of n.edges) {
                if (tk.split('|').includes(key)) parts.push(this.tunnel(tk).cells);
            }
            for (const keys of parts) keys?.forEach(k => n.cells.add(k));
        },
        
        // Grows the network until its open cells reach budget or nothing can be added,
        // from sites in within (a set of keys) if given. rng picks: at sprawl%, a site
        // next to the newest site that can grow; otherwise any site next to one that can.
        grow: function(budget, rng, within) {
            const n = this.network;
            let done = false;
            while (!done && n.cells.size < budget) {
                const options = n.order.map(key => {
                        const [i, j] = key.split(',').map(Number);
                        return {from:[i, j], to:this.growable(i, j, within)};
                    }).filter(o => o.to.length),
                    pairs = options.flatMap(o => o.to.map(to => [o.from, to]));
                if (pairs.length) {
                    let pair;
                    if (rng() * 100 < this.attrs.sprawl) {
                        const newest = options[options.length - 1];
                        pair = [newest.from, newest.to[floor(rng() * newest.to.length)]];
                    } else {
                        pair = pairs[floor(rng() * pairs.length)];
                    }
                    this.addSite(...pair[1], pair[0]);
                } else {
                    done = true;
                }
            }
        },
        
        // Before block (bi, bj)'s cells are made: grows the network into the sites that may
        // reach it (see near), as far as maxSize allows, and settles the rest as rock.
        settleNear: function(bi, bj) {
            const n = this.network,
                c = this.blocks.center(bi, bj),
                keys = new Set(hex.disk(...this.siteOf(c.x, c.y), this.siteReach).map(q => q.x + ',' + q.y));
            if ([...keys].some(key => !this.isSettled(key))) {
                this.grow(this.attrs.maxSize, this.game.rngFor('cave-grow', String(n.order.length)), keys);
                for (const key of keys) {
                    if (!this.isSettled(key)) n.excluded.add(key);
                }
                this.placePending();
            }
        },
        
        // ---- The layout ----
        
        // The site [i, j] cell (x, y) is nearest, before sites are moved.
        siteOf: function(x, y) {
            const [wx, wy] = hex.center(x, y),
                c = hex.cellAtWorld(wx / this.spacing, wy / this.spacing);
            return [c.x, c.y];
        },
        
        // Site (i, j) as the seed makes it, before it's moved toward the caverns it's joined
        // to (see site): whether it's a junction, where it is (in world units), and its
        // cavern's size and shape.
        siteBase: function(i, j) {
            const key = i + ',' + j;
            if (!this.bases.has(key)) {
                const a = this.attrs,
                    rng = this.game.rngFor('cave-site', key),
                    start = i === 0 && j === 0,
                    junction = !start && rng() * 100 < a.junctionChance,
                    [nx, ny] = hex.center(i * this.spacing, j * this.spacing),
                    angle = rng() * TAU,
                    // The start cavern isn't moved, so it's centered on the start cell.
                    shift = start ? 0 : rng() * (junction ? JUNCTION_JITTER : JITTER) * this.spacing,
                    area = a.cavernSizeMin + rng() * (a.cavernSizeMax - a.cavernSizeMin);
                this.bases.set(key, {
                    i, j, key, junction,
                    wx:nx + shift * cos(angle),
                    wy:ny + shift * sin(angle),
                    radius:junction ? 0 : sqrt(area * CELL_AREA / PI),
                    wobble:WOBBLE.map(([n, amp]) => [n, amp * rng(), rng() * TAU])
                });
            }
            return this.bases.get(key);
        },
        
        // Site (i, j): its base (see siteBase), with a cavern moved toward the caverns it's
        // joined to (by half the gap to each, all of it to the start's, which doesn't move).
        // In a network of limited size, a cavern is only joined to its parent, which is in
        // place before it's added, and moves all the way to it.
        site: function(i, j) {
            const key = i + ',' + j;
            let retval = this.sites.get(key);
            if (!retval) {
                const b = this.siteBase(i, j),
                    parent = this.network ? this.parentOf(i, j) : null;
                let mx = 0,
                    my = 0;
                if (!b.junction && (i !== 0 || j !== 0)) {
                    // (In a network, only its parent.)
                    for (const [di, dj] of parent ? [[parent[0] - i, parent[1] - j]] : this.network ? [] : hex.dirs) {
                        if (this.canJoin([i, j], [i + di, j + dj])) {
                            const toParent = parent?.[0] === i + di && parent[1] === j + dj,
                                p = toParent ? this.site(i + di, j + dj) : this.siteBase(i + di, j + dj),
                                dx = p.wx - b.wx,
                                dy = p.wy - b.wy,
                                d = hypot(dx, dy),
                                move = max(0, d - b.radius - p.radius) / (toParent || p.i === 0 && p.j === 0 ? 1 : 2);
                            mx += dx / d * move;
                            my += dy / d * move;
                        }
                    }
                    // Not so far that it's out of reach of the lookups (see near).
                    const m = hypot(mx, my), most = JOIN_SHIFT * this.spacing;
                    if (m > most) {
                        mx *= most / m;
                        my *= most / m;
                    }
                }
                retval = {...b, wx:b.wx + mx, wy:b.wy + my};
                if (this.isSettled(key)) this.sites.set(key, retval);
            }
            return retval;
        },
        
        // The keys of the cells in site (i, j)'s cavern (none for a junction, or a site not
        // in the network).
        cavern: function(i, j) {
            const s = this.site(i, j);
            let retval = this.caverns.get(s.key);
            if (!retval) {
                const keys = new Set();
                if (!s.junction && this.inNetwork(i, j)) {
                    const c = hex.cellAtWorld(s.wx, s.wy);
                    for (const q of hex.disk(c.x, c.y, ceil(s.radius * (1 + WOBBLE_MAX)) + 1)) {
                        const [wx, wy] = hex.center(q.x, q.y),
                            dx = wx - s.wx,
                            dy = wy - s.wy,
                            angle = atan2(dy, dx),
                            r = s.radius * (1 + s.wobble.reduce((sum, [n, amp, phase]) => sum + amp * cos(n * angle + phase), 0));
                        if (hypot(dx, dy) <= r) keys.add(q.x + ',' + q.y);
                    }
                }
                retval = keys;
                if (this.isSettled(s.key)) this.caverns.set(s.key, keys);
            }
            return retval;
        },
        
        // A dead end's roll for site (i, j), 0 to 100 (the start's is 100: it's never one).
        deadEndRoll: function(i, j) {
            return i === 0 && j === 0 ? 100 : this.game.rngFor('cave-dead-end', i + ',' + j)() * 100;
        },
        
        // Whether site (i, j) would be a dead end, by its kind's schema and factor:
        // "random", at the factor (%); or "adaptive", likelier the more open the ways
        // around it are (its neighbors whose own rolls are in the top half): at the factor
        // with 3 of them open, twice it with all 6, and never with none. (Whether it is one
        // depends on its neighbors too: see isDeadEnd.)
        wantsDeadEnd: function(i, j) {
            const a = this.attrs,
                kind = this.siteBase(i, j).junction ? 'tunnel' : 'cavern',
                factor = a[kind + 'DeadEndFactor'];
            let chance = factor;
            if (a[kind + 'DeadEndSchema'] === 'adaptive') {
                chance = factor * hex.dirs.filter(([di, dj]) => this.deadEndRoll(i + di, j + dj) >= 50).length / 3;
            }
            return this.deadEndRoll(i, j) < chance;
        },
        
        // Whether site (i, j) is a dead end: it only has the tunnel to its parent. It's one
        // if it would be (wantsDeadEnd) and no neighbor has it as its parent (see
        // parentOf). Every site still has a parent, so a dead end never cuts anything off.
        isDeadEnd: function(i, j) {
            const key = i + ',' + j;
            if (this.network) return this.network.sites.get(key)?.deadEnd ?? false;
            if (!this.deadEnds.has(key)) {
                this.deadEnds.set(key, this.wantsDeadEnd(i, j) && pkg.CavernsTileGenerator.fartherOf(i, j).every(n => {
                    const p = this.parentOf(...n);
                    return p[0] !== i || p[1] !== j;
                }));
            }
            return this.deadEnds.get(key);
        },
        
        // The neighboring site [i, j] that site (i, j) has a tunnel to on the way to the
        // start, or null for the start's: one of its neighbors nearer the start, at random,
        // but one that wouldn't be a dead end if there is one.
        parentOf: function(i, j) {
            if (this.network) return this.network.sites.get(i + ',' + j)?.parent ?? null;
            if (i === 0 && j === 0) return null;
            const nearer = pkg.CavernsTileGenerator.nearerOf(i, j),
                open = nearer.filter(n => !this.wantsDeadEnd(...n)),
                from = open.length ? open : nearer;
            return from[floor(this.game.rngFor('cave-parent', i + ',' + j)() * from.length)];
        },
        
        // Whether neighboring sites a and b ([i, j]) have a tunnel between them: one is the
        // other's parent, or, if neither is a dead end, at random (loops).
        hasTunnel: function(a, b) {
            const same = (p, q) => p !== null && p[0] === q[0] && p[1] === q[1],
                tk = pkg.CavernsTileGenerator.tunnelKey(a.join(), b.join());
            if (this.network) return this.network.edges.has(tk);
            return same(this.parentOf(...a), b) || same(this.parentOf(...b), a) ||
                !this.isDeadEnd(...a) && !this.isDeadEnd(...b) && this.game.rngFor('cave-loop', tk)() * 100 < this.attrs.loops;
        },
        
        // Whether neighboring sites a and b are caverns joined directly (cavernJoinChance)
        // rather than by a winding tunnel: they're moved toward each other (see canJoin and
        // site) until there's no more than JOIN_GAP of rock between them, and the tunnel
        // between them is straight and as wide as most of the smaller one.
        isJoined: function(a, b) {
            return this.canJoin(a, b) && this.gapBetween(this.site(...a), this.site(...b)) <= JOIN_GAP;
        },
        
        // How much rock there is between the edges of two sites' caverns (ignoring their
        // wobble).
        gapBetween: (s, t) => hypot(t.wx - s.wx, t.wy - s.wy) - s.radius - t.radius,
        
        // Whether neighboring sites a and b ([i, j]) would be joined (cavernJoinChance), and
        // they'd touch once moved toward each other (see site), as far as this join goes:
        // each by half the gap, or all of it toward one that doesn't move (the start's, or
        // in a network the parent), by at most JOIN_SHIFT of the spacing. They're moved
        // toward each other if so. Whether they're joined depends on their other joins
        // too, which may pull them apart again: see isJoined.
        canJoin: function(a, b) {
            const parentOf = (p, q) => this.parentOf(...p)?.join() === q.join(),
                // The one that doesn't move, if one doesn't.
                fixed = this.network ? (parentOf(a, b) ? b : parentOf(b, a) ? a : null) :
                    (a[0] === 0 && a[1] === 0 ? a : b[0] === 0 && b[1] === 0 ? b : null);
            let retval = !this.siteBase(...a).junction && !this.siteBase(...b).junction && this.hasTunnel(a, b) &&
                (!this.network || fixed !== null) &&
                this.game.rngFor('cave-join', pkg.CavernsTileGenerator.tunnelKey(a.join(), b.join()))() * 100 < this.attrs.cavernJoinChance;
            if (retval) {
                const most = JOIN_SHIFT * this.spacing,
                    pos = q => q === fixed && this.network ? this.site(...q) : this.siteBase(...q),
                    gap = this.gapBetween(pos(a), pos(b)),
                    closed = fixed ? Math.min(gap, most) : 2 * Math.min(gap / 2, most);
                retval = gap - closed <= JOIN_GAP;
            }
            return retval;
        },
        
        // The tunnel with key tk: the keys of its cells, of the cells along its path kept
        // clear (its spine), and of those blocked by rubble (its plug: see collapseChance),
        // {cells, spine, plug}. It runs from the center of one site to the other's (or
        // straight and wide, if they're joined), heading off a little to one side and
        // turning as it goes: the more tangle, the more it turns and the less it's pulled
        // toward the far end, so above about 25 it can turn back on itself for a while, and
        // even cross itself. The longer it gets, the harder it's pulled, so it always
        // arrives. Its width varies as it goes.
        tunnel: function(tk) {
            if (!this.tunnels.has(tk)) {
                const [a, b] = tk.split('|').map(k => this.site(...k.split(',').map(Number))),
                    joined = this.isJoined([a.i, a.j], [b.i, b.j]),
                    rng = this.game.rngFor('cave-tunnel', tk),
                    {tunnelWidthMin:w0, tunnelWidthMax:w1} = this.attrs,
                    tangle = joined ? 0 : this.attrs.tangle / 100,
                    length = hypot(b.wx - a.wx, b.wy - a.wy),
                    ux = (b.wx - a.wx) / length,
                    uy = (b.wy - a.wy) / length,
                    // How fast it turns as it goes (radians per world unit), in two waves.
                    turn = 0.5 * sqrt(tangle),
                    wave1 = 6 + rng() * 6,
                    wave2 = 2.5 + rng() * 2,
                    p1 = rng() * TAU,
                    p2 = rng() * TAU,
                    fw = 0.5 + rng() * 1.5,                   // its width's waves along it
                    pw = rng() * TAU,
                    // The way it sets off: up to 60 degrees to one side at full tangle.
                    offAngle = (rng() - 0.5) * tangle * TAU / 3,
                    // A collapse: where along it (0 to 1), and how long (in world units).
                    // (Not a stream's: see cellOf)
                    collapse = !joined && rng() * 100 < this.attrs.collapseChance,
                    collapseAt = 0.3 + rng() * 0.4,
                    collapseLength = 1.5 + rng() * 1.5,
                    widthAt = s => joined ? max(w1, 1.4 * Math.min(a.radius, b.radius)) : w0 + (w1 - w0) * (0.5 + 0.5 * sin(TAU * fw * s / length + pw)),
                    point = (x, y, s) => ({x, y, s, reach:max(MIN_REACH, widthAt(s) / 2)}),
                    // Where it heads for on the way: evenly along it, more of them the more
                    // tangle, each moved to the side and onward or back at random. Above
                    // about 25 tangle one can be behind the one before, so it turns back.
                    stops = floor(1 + 4 * tangle),
                    back = max(0, (tangle - 0.1) / 0.9) * 2,
                    waypoints = [];
                for (let n = 1; n <= stops; n++) {
                    const along = Math.min(1.15, max(-0.15, (n + (rng() - 0.5) * (0.6 + back)) / (stops + 1))) * length,
                        aside = (rng() - 0.5) * 0.6 * tangle * length;
                    waypoints.push([a.wx + ux * along - uy * aside, a.wy + uy * along + ux * aside]);
                }
                waypoints.push([b.wx, b.wy]);
                let x = a.wx,
                    y = a.wy,
                    s = 0,
                    leg = 0,      // which waypoint it's heading for
                    legS = 0,     // how far it's gone since the last
                    legLength = hypot(waypoints[0][0] - x, waypoints[0][1] - y),
                    heading = atan2(waypoints[0][1] - y, waypoints[0][0] - x) + offAngle;
                const points = [point(x, y, 0)];
                while (hypot(b.wx - x, b.wy - y) > MAX_STEP) {
                    const [tx, ty] = waypoints[leg],
                        toward = atan2(ty - y, tx - x),
                        along = (x - a.wx) * ux + (y - a.wy) * uy,
                        aside = (x - a.wx) * -uy + (y - a.wy) * ux,
                        // Out of bounds (the lookups only reach so far: see near), gone on too
                        // long, or nearly there: straight for the waypoint.
                        straight = Math.abs(aside) > 0.45 * length || along < -0.2 * length || along > 1.2 * length ||
                            legS > 3 * legLength + 4 || hypot(tx - x, ty - y) < 2;
                    if (straight) {
                        heading = toward;
                    } else {
                        // Pulled toward the waypoint, harder the longer it's been going, and turned.
                        const pull = 0.15 * (1 + 4 * (legS / max(1, legLength)) ** 2),
                            diff = atan2(sin(toward - heading), cos(toward - heading));
                        heading += diff * Math.min(1, pull * MAX_STEP) +
                            turn * MAX_STEP * (sin(TAU * s / wave1 + p1) + 0.6 * sin(TAU * s / wave2 + p2));
                    }
                    x += cos(heading) * MAX_STEP;
                    y += sin(heading) * MAX_STEP;
                    s += MAX_STEP;
                    legS += MAX_STEP;
                    points.push(point(x, y, s));
                    if (leg < waypoints.length - 1 && hypot(tx - x, ty - y) < 1.5) {
                        leg++;
                        legS = 0;
                        legLength = hypot(waypoints[leg][0] - x, waypoints[leg][1] - y);
                    }
                }
                points.push(point(b.wx, b.wy, s + hypot(b.wx - x, b.wy - y)));
                const cells = new Set(),
                    spine = new Set(),
                    plug = new Set(),
                    plugAt = collapseAt * points[points.length - 1].s;
                for (const p of points) {
                    sweep(p.x, p.y, p.reach, cells);
                    sweep(p.x, p.y, SPINE_RADIUS, spine);
                    if (collapse && Math.abs(p.s - plugAt) <= collapseLength / 2) {
                        sweep(p.x, p.y, p.reach, plug);
                    }
                }
                this.tunnels.set(tk, {tk, cells, spine, plug, path:points, strokes:points.map(p => [p.x, p.y, p.reach])});
            }
            return this.tunnels.get(tk);
        },
        
        // The shape at the end of the dead-end tunnel to junction (i, j), as picked from
        // deadEndTable: {kind, cells, spine} (no spine: it's a dead end), or null if there's
        // none ("simple": the tunnel just ends). The tunnel's width and tangle carry on into
        // it.
        //   lasso: it carries on into a loop and back, 4 to 10 across (about: the loop
        //     wanders in and out with tangle), as narrow as tunnelWidthMin.
        //   fork: 1 to 3 short branches (4 to 9 long, as narrow as tunnelWidthMin), off to
        //     either side, from up to 6 back along the tunnel, so they're not all at the end.
        //   knot: 2 or 3 shorter, thinner branches (2 to 5 long) from near the end, most of
        //     them ending in a small loop (3 to 5 across).
        deadEndShape: function(i, j) {
            const key = i + ',' + j;
            let retval = this.deadEndShapes.get(key);
            if (retval === undefined) {
                const s = this.site(i, j),
                    rng = this.game.rngFor('cave-dead-end-shape', key);
                retval = null;
                if (s.junction && this.isDeadEnd(i, j)) {
                    const kind = pick(this.attrs.deadEndTable, rng);
                    if (kind && kind !== 'simple') {
                        const {tunnelWidthMin:w0, tunnelWidthMax:w1, tangle:t} = this.attrs,
                            tangle = t / 100,
                            r = max(MIN_REACH, (w0 + rng() * (w1 - w0)) / 2),
                            narrow = max(MIN_REACH, w0 / 2),
                            // The tunnel's path, from its parent to here.
                            parent = this.parentOf(i, j),
                            path = [...this.tunnel(pkg.CavernsTileGenerator.tunnelKey(key, parent.join())).path],
                            cells = new Set(),
                            strokes = [],
                            draw = (points, reach = r) => points.forEach(([x, y]) => {
                                sweep(x, y, reach, cells);
                                strokes.push([x, y, reach]);
                            }),
                            // Where the path is d back from its end, and which way it goes there.
                            back = d => {
                                const end = path[path.length - 1].s,
                                    n = max(1, path.findIndex(q => q.s >= end - d)),
                                    q = path[n];
                                return {x:q.x, y:q.y, heading:atan2(q.y - path[n - 1].y, q.x - path[n - 1].x)};
                            },
                            // A branch off from up to most back, length long, as wide as reach
                            // either side: its points.
                            branch = (most, length, reach) => {
                                const from = back(rng() * most),
                                    side = (rng() < 0.5 ? -1 : 1) * (0.8 + rng() * 0.8),
                                    points = wander(rng, from.x, from.y, from.heading + side, length, tangle);
                                draw(points, reach);
                                return points;
                            };
                        if (hypot(path[0].x - s.wx, path[0].y - s.wy) < hypot(path[path.length - 1].x - s.wx, path[path.length - 1].y - s.wy)) {
                            // It was drawn from here: turn it round, and count from the other end.
                            const total = path[path.length - 1].s;
                            path.reverse();
                            for (let n = 0; n < path.length; n++) {
                                path[n] = {...path[n], s:total - path[n].s};
                            }
                        }
                        const end = back(0);
                        if (kind === 'lasso') {
                            draw(loop(rng, end.x, end.y, end.heading, 2 + rng() * 3, tangle), narrow);
                        } else if (kind === 'fork') {
                            for (let n = 1 + floor(rng() * 3); n > 0; n--) {
                                branch(6, 4 + rng() * 5, narrow);
                            }
                        } else if (kind === 'knot') {
                            for (let n = 2 + floor(rng() * 2); n > 0; n--) {
                                const points = branch(3, 2 + rng() * 3, MIN_REACH);
                                if (rng() < 0.7) {
                                    const [[px, py], [x, y]] = points.slice(-2);
                                    draw(loop(rng, x, y, atan2(y - py, x - px), 1.5 + rng(), tangle), MIN_REACH);
                                }
                            }
                        }
                        retval = {kind, cells, spine:new Set(), strokes};
                    }
                }
                if (this.isSettled(key)) this.deadEndShapes.set(key, retval);
            }
            return retval;
        },
        
        // A tunnel out of cavern (i, j) that comes back into it elsewhere, at
        // cavernLoopChance: {cells, spine} (no spine: it's an extra), or null.
        cavernLoop: function(i, j) {
            const key = i + ',' + j;
            let retval = this.cavernLoops.get(key);
            if (retval === undefined) {
                let loop = null;
                const s = this.site(i, j),
                    rng = this.game.rngFor('cave-cavern-loop', key);
                if (!s.junction && this.inNetwork(i, j) && rng() * 100 < this.attrs.cavernLoopChance) {
                    // A curve from the center, out past the edge one way and back in another
                    // 60 to 120 degrees round.
                    const {tunnelWidthMin:w0, tunnelWidthMax:w1} = this.attrs,
                        out = rng() * TAU,
                        back = out + (rng() < 0.5 ? -1 : 1) * (PI / 3 + rng() * PI / 3),
                        reach = (s.radius * (1 + WOBBLE_MAX) + 3 + rng() * 5) * 1.3,
                        r = max(MIN_REACH, (w0 + rng() * (w1 - w0)) / 2),
                        [x1, y1] = [s.wx + reach * cos(out), s.wy + reach * sin(out)],
                        [x2, y2] = [s.wx + reach * cos(back), s.wy + reach * sin(back)],
                        cells = new Set(),
                        steps = ceil(reach * 12);
                    for (let n = 0; n <= steps; n++) {
                        const t = n / steps,
                            u = 1 - t,
                            // A cubic Bezier from the center back to it, pulled out by the two
                            // control points.
                            px = u * u * u * s.wx + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * s.wx,
                            py = u * u * u * s.wy + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * s.wy;
                        sweep(px, py, r, cells);
                    }
                    loop = {cells, spine:new Set()};
                }
                retval = loop;
                if (this.isSettled(key)) this.cavernLoops.set(key, loop);
            }
            return retval;
        }
    });
})(hc);
