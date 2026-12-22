/*  The caverns' streams: laid through the network once it's grown, each from its springs
    to its sinks, its bed carved and its pools dug (a module the caverns tile generator
    includes: see CavernsTileGenerator.js). */
(pkg => {
    'use strict';
    
    const {hex, TERRAIN_STEPS_PER_METER:STEPS, cavernsKit:{POOL_GRADE, VALLEY, MIN_REACH}} = pkg,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        
        {hypot, ceil, floor, max} = Math,
        
        BED_FALL = 1 / 16,       // the least a stream's line falls (steps a world unit along it: see layStream)
        DOWN_STREAM = 0.3,       // how much further down a stream a cell next to another has to be to be down it from it (world units: see steadyFill)
        CLIMB_COST = 4,          // what a step of rise on a stream's way costs it, as world units of length (see layStream)
        AVOID_COST = 200;        // ...and going through a site it keeps out of if it can
    
    pkg.CavernsStreams = new JS.Module('CavernsStreams', {
        // ---- Streams ----
        /*  With a maxSize, the streams its map's file gives (streams: see parseStreams), laid
            once the network's grown and its places found, before any cell's made (see
            start). A stream runs down the network's tunnels from its generators to its
            sinks, through a trunk (see layStream):
            - its trunk, a site about the middle of the sites' heights (a site's height, its
              middle cell's: see reliefAt), from the middle third, one of those whose ways
              from the highest third and to the lowest climb least;
            - its generators, 1 or more (generators) of the highest third of the sites, of
              the half that climb least on their ways down to the trunk, each with the
              shortest way along the tunnels (each step it rises on it costing CLIMB_COST);
              where they meet, they join;
            - its sinks, 1 or more (sinks) of the lowest third, likewise, each with the
              shortest way from the trunk out to it, so it forks where they part; one whose
              way would run back through where the water comes in is passed over, and with
              none left, the trunk is its sink;
            never through another stream's sites, and through the start's or a place's site
            only if it has to (none of them its trunk, a generator, a sink or a pool); one of
            what's deadly to go into (lava) never through the start's, and isn't laid if
            there's no other way.
            The sites it runs through have their levels (see levelOf) set to fall along it,
            at least BED_FALL; its bed is carved along every tunnel it takes, down the middle
            (width% of it, at least a cell), a step or two (carve) below its line, and the
            ground round it is drawn to its line, so it runs in a valley, its banks above it
            (see bedOf), with no holes or patches on them (see isBank). In a cavern it runs
            through, at pools%, a pool: the cells nearest the cavern's middle, poolSize% of
            it, a basin poolDepth deep (shallower toward its edge: see poolDepth), level with
            the bed where the stream leaves it.
            A stream of a liquid (a fluid) has a buffer of its own, named for the stream (see
            Flow.js: Running water), a spring on each generator's middle cell, at a rate rolled
            from generatorRate (mL a turn), and on each sink's a sinkKinds: a drain (a
            fixture kind with a drain), at a rate rolled from sinkRate (by default the springs'
            together, a quarter more, shared among its drains), or a hole (a chasm). Its pools
            are full from the start, its bed wet: the springs run it as the map settles (see
            Flow.settleSpills). A frozen stream (a surface mix, no liquid) is laid still, its
            bed and pools that mix (and poolSurface), with no springs or sinks. Its cells are
            beds (their records' bed: see Solids.surfaceFor), so water in one is a stream. */
        
        // Lays its streams (see above): this.water, cell key -> what's there (see bedOf).
        layStreams: function() {
            const n = this.network;
            if (!this.streams?.length) return;
            if (!n) {
                console.warn('The caverns lay streams only with a maxSize: left out');
                return;
            }
            const adj = new Map(), // site key -> [[its neighbor's key, the tunnel's key, its length]]
                // (Kept out of: another stream's sites; and gone through only if need be: the
                // start's, and those with places)
                banned = new Set(),
                avoided = new Set(['0,0', ...[...this.placesFound.values()].map(p => p.site),
                    ...[...this.lateSpots.values()].map(at => at.join())]);
            for (const tk of n.edges) {
                const [a, b] = tk.split('|'),
                    path = this.tunnel(tk).path,
                    length = path[path.length - 1].s;
                for (const [u, v] of [[a, b], [b, a]]) {
                    if (!adj.has(u)) adj.set(u, []);
                    adj.get(u).push([v, tk, length]);
                }
            }
            // (Each stream's sites leveled before any's bed is carved: see layStream)
            const laid = this.streams.map((spec, index) => {
                // (One that's deadly to go into keeps out of the start's site altogether: see
                // CavernsCells.isDeadly)
                const deadly = !!spec.liquid && this.isDeadly({[spec.liquid]:1}),
                    stream = this.layStream(spec, index, adj, deadly ? new Set([...banned, '0,0']) : banned, avoided);
                for (const k of stream?.sites ?? []) banned.add(k);
                return stream;
            });
            for (const stream of laid) stream?.finish();
            // (No doors on their tunnels, though some were worked out as places were found)
            for (const tk of n.wetEdges) for (const end of tk.split('|')) this.doorways.delete(tk + '>' + end);
        },
        
        /*  Lays stream spec (its index-th: see above), the network's tunnels adj, away from
            the sites banned, and through those avoided only if it has to (none of them its
            trunk, a generator or a sink): {sites (the keys of those it runs through), finish
            (lays its bed, springs and sinks: see finishStream)}, or null if it can't be laid. Of the trunks it could have, those whose ways from
            their best generator and to their best sink climb least (within a meter); of
            the generators and sinks a trunk could have, the half that climb least. */
        layStream: function(spec, index, adj, banned, avoided) {
            const n = this.network,
                rng = this.game.rngFor('cave-streams', String(index)),
                roll = ([lo, hi]) => lo + floor(rng() * (hi - lo + 1)),
                // (count of list, at random)
                pickFrom = (list, count) => {
                    const left = [...list], out = [];
                    while (out.length < count && left.length) out.push(left.splice(floor(rng() * left.length), 1)[0]);
                    return out;
                },
                centerOf = key => {
                    const s = this.site(...key.split(',').map(Number)), c = hex.cellAtWorld(s.wx, s.wy);
                    return [c.x, c.y];
                },
                height = new Map(),
                sites = n.order.filter(k => !banned.has(k)),
                eligible = sites.filter(k => !avoided.has(k));
            if (eligible.length < 2) return null;
            for (const k of sites) height.set(k, this.reliefAt(...centerOf(k)));
            const byHeight = [...eligible].sort((a, b) => height.get(a) - height.get(b) || (a < b ? -1 : 1)),
                lo = floor(byHeight.length / 3),
                hi = max(lo + 1, byHeight.length - lo),
                highs = byHeight.slice(hi),
                lows = byHeight.slice(0, lo),
                /*  The shortest ways from trunk along the tunnels, the water running in to it
                    (inward) or out from it, each step it rises on its way costing it
                    CLIMB_COST, and going through a site avoided AVOID_COST (Dijkstra's):
                    {dist (site key -> how far), parent (site key -> [the next site's key
                    toward the trunk, the tunnel's key]), climb (site key -> the steps it rises
                    on the way)}. */
                ways = (trunk, inward) => {
                    const dist = new Map([[trunk, 0]]), parent = new Map(), climb = new Map([[trunk, 0]]), done = new Set();
                    for (;;) {
                        let u = null;
                        for (const [k, d] of dist) if (!done.has(k) && (u === null || d < dist.get(u))) u = k;
                        if (u === null) break;
                        done.add(u);
                        for (const [v, tk, length] of adj.get(u) ?? []) {
                            if (banned.has(v)) continue;
                            const rise = max(0, inward ? height.get(u) - height.get(v) : height.get(v) - height.get(u)),
                                d = dist.get(u) + length + CLIMB_COST * rise + (avoided.has(u) && u !== trunk ? AVOID_COST : 0);
                            if (!(dist.get(v) <= d)) {
                                dist.set(v, d);
                                parent.set(v, [u, tk]);
                                climb.set(v, climb.get(u) + rise);
                            }
                        }
                    }
                    return {dist, parent, climb};
                },
                // (The half of list that climbs least by climb, at least count of them)
                leastClimbing = (list, climb, count) => [...list].sort((a, b) => climb.get(a) - climb.get(b) || (a < b ? -1 : 1))
                    .slice(0, max(count, ceil(list.length / 2))),
                // Each trunk it could have: how far its best generator and sink climb to it
                trunks = byHeight.slice(lo, hi).map(t => {
                    const wIn = ways(t, true), wOut = ways(t, false),
                        best = (list, w) => Math.min(...list.filter(k => w.dist.has(k) && k !== t).map(k => w.climb.get(k)));
                    return {t, wIn, wOut, score:best(highs, wIn) + best(lows, wOut)};
                }).filter(c => Number.isFinite(c.score)),
                least = Math.min(...trunks.map(c => c.score)),
                good = trunks.filter(c => c.score <= least + STEPS);
            if (!good.length) return null;
            const {t:trunk, wIn:{dist, parent, climb}, wOut:out} = good[floor(rng() * good.length)],
                count = roll(spec.generators),
                gens = pickFrom(leastClimbing(highs.filter(k => dist.has(k)), climb, count), count);
            if (!gens.length) return null;
            // The edges it runs along, [from, to, the tunnel's key], each downstream: in to
            // the trunk, then out
            const inSites = new Set([trunk]), inEdges = [], outSites = new Set(), outEdges = [];
            for (const g of gens) {
                for (let k = g; !inSites.has(k); k = parent.get(k)[0]) {
                    inSites.add(k);
                    inEdges.push([k, ...parent.get(k)]);
                }
            }
            const wanted = roll(spec.sinks),
                sinks = [];
            for (const s of pickFrom(leastClimbing(lows.filter(k => out.dist.has(k) && !inSites.has(k)), out.climb, wanted), lows.length)) {
                if (sinks.length >= wanted) break;
                let ok = true;
                for (let k = s; k !== trunk && ok; k = out.parent.get(k)[0]) ok = !inSites.has(k);
                if (ok) sinks.push(s);
            }
            if (!sinks.length) sinks.push(trunk);
            for (const s of sinks) {
                for (let k = s; k !== trunk && !outSites.has(k); k = out.parent.get(k)[0]) {
                    outSites.add(k);
                    outEdges.push([out.parent.get(k)[0], k, out.parent.get(k)[1]]);
                }
            }
            // (Upstream first: in, from the farthest from the trunk; out, from the nearest)
            inEdges.sort((a, b) => dist.get(b[0]) - dist.get(a[0]));
            outEdges.sort((a, b) => out.dist.get(a[1]) - out.dist.get(b[1]));
            const edges = [...inEdges, ...outEdges],
                wet = [...new Set([...inSites, ...outSites])],
                // Its pools: site key -> the keys of its cells
                pools = new Map();
            for (const k of wet) {
                const [i, j] = k.split(',').map(Number),
                    cavern = this.cavern(i, j);
                // (Not where it drains away)
                if (cavern.size && rng() * 100 < spec.pools && !sinks.includes(k) && !avoided.has(k)) {
                    const s = this.site(i, j),
                        size = spec.poolSize[0] + rng() * (spec.poolSize[1] - spec.poolSize[0]),
                        cells = [...cavern].map(ck => {
                            const [wx, wy] = hex.center(...ck.split(',').map(Number));
                            return [ck, hypot(wx - s.wx, wy - s.wy)];
                        }).sort((p, q) => p[1] - q[1] || (p[0] < q[0] ? -1 : 1));
                    pools.set(k, new Set(cells.slice(0, max(1, Math.round(cells.length * size / 100))).map(([ck]) => ck)));
                }
            }
            for (const [, , tk] of edges) n.wetEdges.add(tk);
            // Its sites' levels (see levelOf) falling as it goes down, at least BED_FALL along
            // each tunnel: lowered below the level upstream, but where it goes through the
            // start's or a place's (0), raised above it upstream. So the ground falls along
            // it, and its bed's carved a step or two into it.
            const fixed = k => this.isFixedSite(k),
                level = k => this.levelOf(...k.split(',').map(Number)),
                fall = tk => {
                    const path = this.tunnel(tk).path;
                    return BED_FALL * path[path.length - 1].s / STEPS;
                };
            for (const [from, to, tk] of edges) {
                if (!fixed(to) && level(to) > level(from) - fall(tk)) this.levels.set(to, level(from) - fall(tk));
            }
            for (const [from, to, tk] of [...edges].reverse()) {
                if (!fixed(from) && level(from) < level(to) + fall(tk)) this.levels.set(from, level(to) + fall(tk));
            }
            return {sites:wet, finish:() => this.finishStream(spec, edges, inEdges.length, pools, gens, sinks, rng, roll, centerOf)};
        },
        
        /*  Lays stream spec's bed (see bedOf), and if it's of a liquid, its buffer and its
            springs and sinks (see layStream), once every stream's sites have their levels. */
        finishStream: function(spec, edges, ins, pools, gens, sinks, rng, roll, centerOf) {
            const along = this.bedOf(spec, edges, pools, rng),
                liquid = spec.liquid;
            if (liquid) {
                const name = spec.name,
                    rates = gens.map(() => roll(spec.generatorRate)),
                    kinds = sinks.map(() => spec.sinkKinds[floor(rng() * spec.sinkKinds.length)]),
                    drains = kinds.filter(kind => pkg.fixtures.get(kind)?.drain).length,
                    shared = drains ? ceil(rates.reduce((sum, r) => sum + r, 0) * 1.25 / drains) : 0,
                    at = key => this.water.get(centerOf(key).join());
                this.mapCells.addBuffer(name, liquid, spec.buffer);
                gens.forEach((g, i) => {
                    const e = at(g);
                    if (e) e.fixture = {subtype:'spring', own:{buffer:name, rate:rates[i]}};
                });
                sinks.forEach((s, i) => {
                    const e = at(s);
                    if (!e) return;
                    if (pkg.fixtures.get(kinds[i])?.drain) {
                        e.fixture = {subtype:kinds[i], own:{buffer:name, rate:spec.sinkRate ? roll(spec.sinkRate) : shared}};
                    } else {
                        e.hole = kinds[i];
                        e.stream = name;
                    }
                });
                this.steadyFill(spec, edges, ins, along, gens, rates, sinks);
            }
        },
        
        /*  Fills a liquid stream (spec) as it would stand running steadily, so its springs and
            sinks start out even, rather than with its bed all but dry and a flood on its way
            down from its springs, which takes hundreds of turns to get there, its pools
            swallowing it first. Flow (see Flow.js) gives a seventh of each difference in level
            a turn, and only what's over its hold, so a stream carrying so much needs to stand
            so much higher a cell up it. Each bed or pool cell, from its sinks up (along: cell
            key -> [how far it is from its sink down the stream, its tunnel's key]: see bedOf),
            stands at least its hold (its liquid's full) over its ground, and high enough over
            the cells just down the stream from it to give them, a seventh of the difference
            to each (those at least DOWN_STREAM further down: not across), its share of what
            runs past it: the springs' up its tunnel (all of them,
            past the trunk, shared among its tunnels out by the sinks each goes to:
            edges, the first ins of them in to the trunk), shared among the cells across it
            there (those as far down it, give or take half a world unit: not its pools'). A
            pool lies level, as high as the highest of its cells needs. What it lays isn't
            from the stream's buffer. So a stream carrying more than its fall can (water: a
            seventh of a liter a turn for each millimeter it falls a cell, across each cell
            of it) stands deeper. */
        steadyFill: function(spec, edges, ins, along, gens, rates, sinks) {
            const liquid = pkg.items.get(spec.liquid),
                full = liquid.spill?.full ?? 1,
                flow = liquid.flow ?? 1,
                total = rates.reduce((s, r) => s + r, 0),
                // What runs along each tunnel (mL a turn)
                runs = new Map(),
                inFrom = new Map(edges.slice(0, ins).map(([from, to, tk]) => [from, [to, tk]])),
                outTo = new Map(edges.slice(ins).map(([from, to, tk]) => [to, [from, tk]]));
            gens.forEach((g, i) => {
                for (let at = g, e; (e = inFrom.get(at)); at = e[0]) runs.set(e[1], (runs.get(e[1]) ?? 0) + rates[i]);
            });
            for (const s of sinks) {
                for (let at = s, e; (e = outTo.get(at)); at = e[0]) runs.set(e[1], (runs.get(e[1]) ?? 0) + total / sinks.length);
            }
            // (The cells across it, by how far down it they are: not its pools', which lie
            // level, as far down it as where they're left)
            const cells = [...along].filter(([k]) => this.water.has(k)),
                across = new Map();
            for (const [k, [d]] of cells) {
                if (this.water.get(k).pool) continue;
                const band = Math.round(d * 2);
                across.set(band, (across.get(band) ?? 0) + 1);
            }
            const width = d => Math.max(1, ((across.get(Math.round(d * 2)) ?? 0) + (across.get(Math.round(d * 2) - 1) ?? 0) +
                (across.get(Math.round(d * 2) + 1) ?? 0)) / 3),
                level = new Map(); // cell key -> its level (mm)
            cells.sort((p, q) => p[1][0] - q[1][0]);
            for (const [k, [d, tk]] of cells) {
                if (level.has(k)) continue;
                const w = this.water.get(k), [x, y] = k.split(',').map(Number),
                    depth = c => (c.mix?.[spec.liquid] ?? 0) / PER_MM,
                    ground = w.top * 1000 / STEPS,
                    below = hex.dirs.map(([dx, dy]) => (x + dx) + ',' + (y + dy))
                        .filter(n => level.has(n) && along.get(n)[0] < d - DOWN_STREAM).map(n => level.get(n)),
                    give = (runs.get(tk) ?? total) / PER_MM / width(d) / flow,
                    // (No higher than its lowest bank: more than its bed can carry overflows)
                    bank = Math.min(...hex.dirs.map(([dx, dy]) => [x + dx, y + dy]).filter(([qx, qy]) => !along.has(qx + ',' + qy))
                        .map(([qx, qy]) => this.reliefAt(qx, qy) * 1000 / STEPS));
                let at = Math.max(ground + Math.max(full, depth(w)), Math.min(bank,
                    below.length ? (7 * give + below.reduce((s, v) => s + v, 0)) / below.length : -Infinity));
                // (A pool lies level, all of it as high as where it's left, or higher)
                const flat = [k];
                if (w.pool) {
                    for (let i = 0; i < flat.length; i++) {
                        const [qx, qy] = flat[i].split(',').map(Number);
                        for (const [dx, dy] of hex.dirs) {
                            const n = (qx + dx) + ',' + (qy + dy), c = this.water.get(n);
                            if (c?.pool && !flat.includes(n)) {
                                flat.push(n);
                                // (Not a cell of its bank's steps above it: see bedOf)
                                if (depth(c) > full) at = Math.max(at, c.top * 1000 / STEPS + depth(c));
                            }
                        }
                    }
                }
                for (const n of flat) {
                    const c = this.water.get(n), mm = at - c.top * 1000 / STEPS;
                    level.set(n, at);
                    if (mm > depth(c)) c.mix = {...c.mix ?? {}, [spec.liquid]:mm * PER_MM};
                }
            }
        },
        
        /*  Carves stream spec's bed along edges ([from, to, the tunnel's key], each
            downstream: see layStream), with its pools (site key -> the keys of its cells),
            into this.water: cell key -> {top (steps), mix (what's put on it: a surface
            mix's id, or {part:mL}: a liquid's bed has as much of it as lies on level ground,
            its pools are full), still, pool (whether it's a pool's)}. Along each tunnel its line runs from the level of
            the site it leaves to that of the one it comes to (see levelOf: falling, see
            layStream); a bed cell is a carve (a step or two, the tunnel's) below the line at
            the lowest point whose channel reaches it (with bankSteps, only bankSteps cells
            in from the bed's edge or more: nearer, so much less, at least a step, so its
            banks step down to it), and the ground round it, its banks
            (within a world unit) and out VALLEY past them, is drawn to the line (see
            this.valley, reliefAt), so it lies in a valley, its banks a carve above it,
            wherever the ground round it would be. A pool lies a carve below the line where it
            leaves the pool, its floor poolDepth below that (less toward its edge, see
            poolDepth), the ground round it at the line. Returns how far down the stream each
            of its cells is (see steadyFill). */
        bedOf: function(spec, edges, pools, rng) {
            const {tunnelWidthMax} = this.attrs,
                carve = new Map(edges.map(([, , tk]) => [tk, spec.carve[0] + floor(rng() * (spec.carve[1] - spec.carve[0] + 1))])),
                lineAt = k => this.levelOf(...k.split(',').map(Number)) * STEPS,
                poolAt = new Map(), // cell key -> its pool's site key
                poolLevel = new Map(), // pool site key -> its level (steps)
                beds = new Map(),   // cell key -> the least level it's carved to
                down = new Map(),   // site key -> the bed's level where it comes to it
                along = new Map(),  // cell key -> [how far down the stream it is from its sink, its tunnel's key]
                toEnd = new Map(),  // site key -> how far it is from its sink, down the stream
                // (Each cell near it: how far past its bed, and its line there)
                near = (k, d, line) => {
                    const v = this.valley.get(k);
                    if (!v || d < v[1] || (d === v[1] && line < v[0])) this.valley.set(k, [line, d]);
                };
            for (const [site, cells] of pools) for (const k of cells) poolAt.set(k, site);
            // (How far each site is from its sink, down the stream: from the sinks up)
            for (const [from, to, tk] of [...edges].reverse()) {
                const path = this.tunnel(tk).path;
                toEnd.set(from, Math.min(toEnd.get(from) ?? Infinity, (toEnd.get(to) ?? 0) + path[path.length - 1].s));
            }
            for (const [from, to, tk] of edges) {
                const path = this.tunnel(tk).path,
                    length = path[path.length - 1].s,
                    forward = tk.split('|')[0] === from,
                    [a, b] = [lineAt(from), lineAt(to)],
                    c = carve.get(tk);
                // (Never rising, though tunnels' carves differ)
                let bed = down.get(from) ?? Infinity;
                for (const p of (forward ? path : [...path].reverse())) {
                    const line = a + (b - a) * (forward ? p.s : length - p.s) / max(length, 1e-9),
                        r = max(MIN_REACH, Math.min(p.reach, tunnelWidthMax / 2) * spec.width / 100),
                        at = hex.cellAtWorld(p.x, p.y);
                    bed = Math.min(bed, floor(line) - c);
                    const left = (toEnd.get(to) ?? 0) + length - (forward ? p.s : length - p.s);
                    for (const q of hex.disk(at.x, at.y, ceil(r + VALLEY) + 1)) {
                        const [cx, cy] = hex.center(q.x, q.y),
                            d = hypot(cx - p.x, cy - p.y),
                            k = q.x + ',' + q.y;
                        if (d > r + VALLEY) continue;
                        near(k, max(0, d - r), line);
                        if (d <= r) {
                            beds.set(k, Math.min(beds.get(k) ?? Infinity, bed));
                            if (!(along.get(k)?.[0] <= left)) along.set(k, [left, tk]);
                            const site = poolAt.get(k);
                            if (site !== undefined) poolLevel.set(site, Math.min(poolLevel.get(site) ?? Infinity, bed));
                        }
                    }
                }
                down.set(to, Math.min(down.get(to) ?? Infinity, bed));
            }
            // (Its banks stepping down to it: how many cells in from the edge of its bed and
            // pools each of their cells is, and how much of its carve it's cut: all of it
            // bankSteps cells in or more, less nearer, at least a step)
            const inFrom = new Map(), queue = [],
                inBed = k => beds.has(k) || poolLevel.has(poolAt.get(k)),
                cutOf = (k, c) => max(1, Math.round(c * Math.min(1, (inFrom.get(k) ?? spec.bankSteps) / spec.bankSteps)));
            if (spec.bankSteps > 1) {
                for (const k of new Set([...beds.keys(), ...poolAt.keys()])) {
                    if (!inBed(k)) continue;
                    const [x, y] = k.split(',').map(Number);
                    if (hex.dirs.some(([dx, dy]) => !inBed((x + dx) + ',' + (y + dy)))) {
                        inFrom.set(k, 1);
                        queue.push(k);
                    }
                }
                for (let i = 0; i < queue.length; i++) {
                    const [x, y] = queue[i].split(',').map(Number), n = inFrom.get(queue[i]) + 1;
                    for (const [dx, dy] of hex.dirs) {
                        const q = (x + dx) + ',' + (y + dy);
                        if (inBed(q) && !inFrom.has(q)) {
                            inFrom.set(q, n);
                            queue.push(q);
                        }
                    }
                }
                for (const [k, top] of beds) {
                    const c = carve.get(along.get(k)?.[1]) ?? spec.carve[1];
                    beds.set(k, top + c - cutOf(k, c));
                }
            }
            const steps = Math.max(1, Math.round(spec.poolDepth * STEPS / 1000)),
                liquid = spec.liquid,
                // (A liquid's bed wet from the start, as much as lies on level ground: see
                // Flow.holdToward)
                wet = liquid ? {[liquid]:(pkg.items.get(liquid).spill?.full ?? 1) * PER_MM} : null;
            for (const [k, top] of beds) {
                if (!poolAt.has(k)) this.water.set(k, {top, mix:liquid ? wet : spec.surface, still:!liquid, stream:liquid ? spec.name : null});
            }
            for (const [k, site] of poolAt) {
                const level = poolLevel.get(site);
                if (level === undefined) continue;
                // (Its ground, and round it, at its banks')
                const [x, y] = k.split(',').map(Number),
                    // (Shallower toward its edge: see poolDepth; with bankSteps, its banks
                    // stepping down to it, its carve and depth together, to all of them
                    // bankSteps and POOL_GRADE cells in, those near its edge above its level,
                    // dry)
                    c = spec.carve[1],
                    depth = spec.bankSteps > 1 ?
                        max(1, Math.round((c + steps) * Math.min(1, (inFrom.get(k) ?? 1) / (spec.bankSteps + POOL_GRADE)))) - c :
                        this.poolDepth(x, y, steps, (qx, qy) => poolAt.get(qx + ',' + qy) === site),
                    full = liquid ? max(0, depth) * 1000 / STEPS * PER_MM : 0;
                for (const q of hex.disk(x, y, 1)) this.valley.set(q.x + ',' + q.y, [level + spec.carve[1], 0]);
                this.water.set(k, liquid ?
                    {top:level - depth, mix:full > 0 ? {[liquid]:full} : wet, still:false, pool:true, stream:spec.name} :
                    {top:level, mix:spec.poolSurface ?? spec.surface, still:true});
            }
            // (A pool's cells the stream doesn't run over as far down it as where it leaves
            // the pool)
            for (const [site] of pools) {
                const runs = [...poolAt].filter(([k, s]) => s === site && along.has(k)).map(([k]) => along.get(k)),
                    out = runs.reduce((m, a) => !m || a[0] < m[0] ? a : m, null);
                if (!out) continue;
                for (const [k, s] of poolAt) if (s === site && !along.has(k)) along.set(k, out);
            }
            return along;
        },
        
        // Whether the tunnel with key tk has a stream along it (see layStream).
        isWetTunnel: function(tk) {return !!this.network?.wetEdges.has(tk);}
    });
})(hc);
