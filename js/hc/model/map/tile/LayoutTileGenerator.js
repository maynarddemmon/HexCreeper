/*  The "layout" tile generator: a map laid out by hand, in its file, all of it made at the
    start (the town).
    
    Its file's tileGenerator has "layout":{"rows":[...], "legend":{...}, "outside":{...}}:
    rows      the map's rows of cells, top to bottom, two characters a cell: a row's
              cells at its even characters (0, 2, 4...), an odd row's at its odd ones (1, 3,
              5...), so it's indented by one and the file looks like the board, each row's
              cells halfway between those of the rows round it. A space where a cell would
              be is outside (below).
    legend    what each character means, {character:entry}: each entry any of
                wall     a wall of this solid (its id)
                hole     a hole of this surface (a chasm; one with a depth, a pit, is a
                         hollow: see Terrain.makeHole)
                surface  open ground with this surface mix on it (see Solids.js: mud, a
                         pool, which lies level in its basin)
                solid    open ground of this solid (its floor, and its sides where it
                         stands higher: granite cliffs), else of the base solid
                height   how high open ground is, in meters (0 if not given); jitter, how
                         much higher or lower each cell of it may be, at random (meters)
                fixture  a fixture of this kind on it, on chance % of them (100 if not
                         given), facing this way (0 to 5, an orientable one's; at random if
                         not given)
                place    a place by this name is here (where its file's bridges,
                         teleporters and fixtures may go: see TileGenerator.parsePlaces),
                         on its one cell
                start    true: where a game on it starts, its cell (0, 0), on its one cell
                stream   its bed is this stream's (see Streams, below), cut below its
                         height (with a hole: the stream runs out into it, what it
                         swallows going into the stream's buffer); depth, this cell's deepest, in place of the stream's (a
                         lip where it spills out, a ford); spring, true: a spring of it is
                         here; drain, true: a drain of it (where it runs out, into its
                         buffer)
                bridge   a deck of this kind (a ramp: see Fixtures.js) is over it, one of
                         a straight row of them from open ground to open ground (see
                         layBridges)
    outside   what's past the rows, OUTSIDE_RING cells round them, and where a row has a
              space (a wall of the base solid, if not given).
    heights   optional, {"rows":[...], "step", "base"}: how much higher each cell is than
              its entry says (so ground can rise and roll without an entry for each
              height): rows as the layout's, a character a cell where its cell's is, a
              digit of base 62 (0-9, a-z for 10-35, A-Z for 36-61), that many steps (meters,
              0.1 if not given) over base (meters, 0 if not given); a space, or a cell past
              its rows, none.
    An entry that doesn't make sense is left out, with a warning; so is a cell that isn't
    a character in the legend (it's outside).
    
    Streams: its file's tileGenerator "streams", [{"name", "liquid", "buffer", "rate",
    "drainRate", "depth", "slope"}] (see parseStreams), each a stream of a liquid (a
    fluid's id) with a buffer of its own (named for it, buffer mL in it at the start: see
    Flow.js, Running water), a spring on each cell of it whose entry has spring putting up
    to rate mL a turn, and a drain on each whose entry has drain taking up to drainRate. Its bed, the cells whose entries have its stream, is cut below their heights, a
    cell slope meters deeper for each cell it's further in from its bank (a cell that
    isn't its: a bank cell's slope deep), to depth at the deepest (a cell's own, if its
    entry has one). A hole next to it (the chasm) is where it runs out (see Flow.js: what a
    hole swallows), as is a drain; it's laid full, as it would stand running steadily (see
    layStream).
    The ground round it should stand above the water, so it doesn't spill out: what's
    laid in it is no higher than its lowest bank. Every cell is made at the start, its random
    parts (jitter, chance, a fixture's own rolls) from the seed (its map's: see rngAt), and
    nothing after. So the fixtures its legend lays can be made again from the seed (see
    laidFixtures), and a save leaves out those that haven't changed (see Saving.js). Its relief (see reliefAt) is each cell's height, what's left where a wall's
    broken. A place for a level bridge (see Bridges.js) is the first cell of its row. */
(pkg => {
    'use strict';
    
    const {
            attrs:{num, choice},
            TileGenerator:{optionsOf},
            FIXTURE_FEATURE, TERRAIN_BOTTOM, TERRAIN_CEILING, TERRAIN_STEPS_PER_METER:STEPS, isObj, hex
        } = pkg,
        
        OUTSIDE_RING = 2,   // how many cells round its rows are outside (see above)
        HEIGHT_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', // (see heights, above)
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000, // mL a mm deep on a cell
        MM_PER_STEP = 1000 / STEPS,
        ENTRY_KEYS = [
            'wall', 'hole', 'surface', 'solid', 'height', 'jitter', 'fixture', 'chance', 'facing', 'place', 'start',
            'stream', 'depth', 'spring', 'drain', 'bridge'
        ],
        
        /*  Legend entry e (character ch's) as a map's file has it, made usable: what's wrong
            with it pushed onto problems (in words), and null if anything is. */
        parseEntry = (e, ch, problems) => {
            const bad = (what, why) => problems.push(`legend "${ch}": ${what}: ${why}`),
                known = (what, list) => e[what] === undefined || (typeof e[what] === 'string' && !!list.get(e[what])) ||
                    !!bad(what, 'should be a known id (it\'s ' + JSON.stringify(e[what]) + ')'),
                count = problems.length;
            if (!isObj(e)) {
                bad('entry', 'should be {' + ENTRY_KEYS.join(', ') + '}');
                return null;
            }
            for (const k of Object.keys(e)) {
                if (!ENTRY_KEYS.includes(k)) bad(k, 'isn\'t something an entry has');
            }
            known('wall', pkg.solids);
            known('solid', pkg.solids);
            known('hole', pkg.surfaces);
            known('fixture', pkg.fixtures);
            if (e.surface !== undefined && !pkg.surfaceMix(e.surface)) bad('surface', 'should be a surface mix\'s id');
            if (e.wall && e.hole) bad('hole', 'can\'t be with a wall');
            for (const k of ['height', 'jitter']) {
                if (e[k] !== undefined && !Number.isFinite(e[k])) bad(k, 'should be a number (meters)');
            }
            if (e.jitter < 0) bad('jitter', 'should be at least 0');
            if (e.chance !== undefined && !(Number.isFinite(e.chance) && e.chance >= 0 && e.chance <= 100)) {
                bad('chance', 'should be a number from 0 to 100');
            }
            if (e.facing !== undefined && !(Number.isInteger(e.facing) && e.facing >= 0 && e.facing <= 5)) {
                bad('facing', 'should be a whole number from 0 to 5');
            }
            if (e.place !== undefined && !(typeof e.place === 'string' && !!e.place)) bad('place', 'should be a name');
            if (e.start !== undefined && typeof e.start !== 'boolean') bad('start', 'should be true or false');
            if (e.stream !== undefined && !(typeof e.stream === 'string' && !!e.stream)) bad('stream', 'should be a stream\'s name');
            if (e.stream && e.wall) bad('stream', 'can\'t be with a wall');
            if (e.depth !== undefined && !(Number.isFinite(e.depth) && e.depth > 0 && e.stream && !e.hole)) {
                bad('depth', 'should be a number above 0 (meters), with a stream (not a hole)');
            }
            for (const k of ['spring', 'drain']) {
                if (e[k] !== undefined && !(typeof e[k] === 'boolean' && e.stream && !e.hole)) {
                    bad(k, 'should be true or false, with a stream (not a hole)');
                }
            }
            if (e.spring && e.drain) bad('drain', 'can\'t be with a spring');
            if (e.bridge !== undefined && !(typeof e.bridge === 'string' && pkg.fixtures.get(e.bridge)?.ramp)) {
                bad('bridge', 'should be a kind of fixture that\'s a ramp (a bridge\'s deck)');
            }
            if (e.bridge && (e.wall || e.fixture)) bad('bridge', 'can\'t be with a wall or another fixture');
            return problems.length > count ? null : {...e, chance:e.chance ?? 100};
        };
    
    pkg.LayoutTileGenerator = new JS.Class('LayoutTileGenerator', pkg.TileGenerator, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            ATTRS:[
                choice('baseSolid', 'earth', optionsOf(pkg.solids)),
                choice('baseMix', '', pkg.surfaceMixOptions(true)),
                num('bottom', TERRAIN_BOTTOM, -1000, -0.1, 0.1),
                num('ceiling', TERRAIN_CEILING, 0.1, 10000, 0.1)
            ],
            
            /*  A map's layout, from its tile generator's "layout" (see above), made usable:
                {rows, legend, outside}, its legend's entries that make sense (the rest left
                out, as is a row that isn't text), each warned of saying where; or null,
                with a warning, if there's none. */
            parseLayout: function(layout, where) {
                if (!isObj(layout) || !Array.isArray(layout.rows) || !isObj(layout.legend)) {
                    console.warn(where, 'has no layout ({rows, legend, outside}): its map is all outside');
                    return null;
                }
                const problems = [],
                    legend = {};
                for (const [ch, e] of Object.entries(layout.legend)) {
                    const entry = ch.length === 1 && ch !== ' ' ? parseEntry(e, ch, problems) : null;
                    if (ch.length !== 1 || ch === ' ') problems.push(`legend "${ch}": should be one character, not a space`);
                    if (entry) legend[ch] = entry;
                }
                const outside = layout.outside === undefined ? null : parseEntry(layout.outside, 'outside', problems),
                    rows = [];
                layout.rows.forEach((row, r) => {
                    if (typeof row === 'string') {
                        rows.push(row);
                    } else {
                        problems.push(`rows[${r}]: should be text`);
                    }
                });
                rows.forEach((row, r) => {
                    for (let i = 0; i < row.length; i++) {
                        const ch = row[i];
                        if (ch === ' ') continue;
                        if ((i - r) % 2) {
                            problems.push(`rows[${r}][${i}]: "${ch}" is between two cells (row ${r}'s are at its ${r % 2 ? 'odd' : 'even'} characters)`);
                        } else if (!legend[ch]) {
                            problems.push(`rows[${r}][${i}]: "${ch}" isn't in the legend (it's outside)`);
                        }
                    }
                });
                let heights = null;
                if (layout.heights !== undefined) {
                    const h = layout.heights,
                        step = h?.step ?? 0.1, base = h?.base ?? 0;
                    if (!isObj(h) || !Array.isArray(h.rows) || !h.rows.every(row => typeof row === 'string') ||
                        !(Number.isFinite(step) && step > 0) || !Number.isFinite(base)) {
                        problems.push('heights: should be {rows (text), step (meters, above 0), base (meters)}: left out');
                    } else {
                        heights = {rows:[...h.rows], step, base};
                        h.rows.forEach((row, r) => {
                            for (let i = 0; i < row.length; i++) {
                                const ch = row[i];
                                if (ch === ' ') continue;
                                if ((i - r) % 2) {
                                    problems.push(`heights.rows[${r}][${i}]: "${ch}" is between two cells`);
                                } else if (!HEIGHT_DIGITS.includes(ch)) {
                                    problems.push(`heights.rows[${r}][${i}]: "${ch}" isn't a digit (0-9, a-z, A-Z): none`);
                                }
                            }
                        });
                    }
                }
                for (const p of problems) console.warn(where, 'layout:', p);
                return {rows, legend, outside, heights};
            },
            
            /*  A map's streams, from its tile generator's "streams" (see above), made usable:
                [{name, liquid, buffer, rate, drainRate (10000 if not given), depth (1), slope
                (0.5)}], one that
                doesn't make sense (or has another's name) left out, with a warning. */
            parseStreams: function(streams, where) {
                if (streams === undefined) return [];
                if (!Array.isArray(streams)) {
                    console.warn(where, 'streams should be a list: left out');
                    return [];
                }
                const out = [],
                    pos = v => Number.isFinite(v) && v > 0,
                    nonNeg = v => Number.isFinite(v) && v >= 0;
                for (const [i, s] of streams.entries()) {
                    const spec = isObj(s) ? {drainRate:10000, depth:1, slope:0.5, ...s} : null,
                        why = !spec ? 'should be {name, liquid, buffer, rate, drainRate, depth, slope}' :
                            !(typeof spec.name === 'string' && !!spec.name) || out.some(o => o.name === spec.name) ?
                                'name should be a name of its own' :
                            !(pkg.items.get(spec.liquid)?.fluid && !pkg.items.get(spec.liquid).loose) ? 'liquid should be a liquid\'s id' :
                            !nonNeg(spec.buffer) ? 'buffer should be mL, at least 0' :
                            !nonNeg(spec.rate) ? 'rate should be mL a turn, at least 0' :
                            !nonNeg(spec.drainRate) ? 'drainRate should be mL a turn, at least 0' :
                            !pos(spec.depth) ? 'depth should be meters, above 0' :
                            !pos(spec.slope) ? 'slope should be meters, above 0' : '';
                    if (why) {
                        console.warn(where, `streams[${i}]: ${why}: left out`);
                    } else {
                        out.push({name:spec.name, liquid:spec.liquid, buffer:spec.buffer, rate:spec.rate,
                            drainRate:spec.drainRate, depth:spec.depth, slope:spec.slope});
                    }
                }
                return out;
            },
            
            /*  Its places are in its layout (see above): a file's "places" are left out. */
            parsePlaces: function(places, where) {
                if (places !== undefined) console.warn(where, 'left out its places: its layout\'s legend has them');
                return {};
            }
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Its cells, as its layout has them: {cells, cell key ("x,y", its map's cells: the
            start's (0, 0)) -> its entry (outside's past the rows); places, name -> [x, y];
            out, the outside entry}. Worked out once. */
        laidOut: function() {
            if (!this._laid) {
                const {rows = [], legend = {}, outside = null, heights = null} = this.layout ?? {},
                    out = outside ?? {wall:this.attrs.baseSolid, chance:100},
                    found = [], // [col, row, entry or null]
                    starts = [],
                    named = new Map(); // place name -> [col, row]
                let cols = 0;
                rows.forEach((row, r) => {
                    for (let i = r % 2; i < row.length; i += 2) {
                        const col = (i - r % 2) / 2,
                            // (Higher by its heights, if it has any: see above)
                            digit = HEIGHT_DIGITS.indexOf(heights?.rows[r]?.[i] ?? ' '),
                            rise = digit < 0 ? 0 : heights.base + heights.step * digit,
                            le = legend[row[i]] ?? null,
                            e = le && rise ? {...le, height:(le.height ?? 0) + rise} : le;
                        found.push([col, r, e]);
                        cols = Math.max(cols, col + 1);
                        if (e?.start) starts.push([col, r]);
                        if (e?.place) {
                            if (named.has(e.place)) {
                                console.warn('Layout: place', e.place, 'is on more than one cell: the first is kept');
                            } else {
                                named.set(e.place, [col, r]);
                            }
                        }
                    }
                });
                if (starts.length !== 1) console.warn('Layout: it should have one start cell; it has', starts.length);
                // (A row and its column, as the map's cells: the start's (0, 0))
                const axial = (col, r) => [col - Math.floor(r / 2), r],
                    [sq, sr] = axial(...starts[0] ?? [0, 0]),
                    cellOf = (col, r) => {
                        const [q, rr] = axial(col, r);
                        return [q - sq, rr - sr];
                    },
                    cells = new Map();
                for (let r = -OUTSIDE_RING; r < rows.length + OUTSIDE_RING; r++) {
                    for (let col = -OUTSIDE_RING; col < cols + OUTSIDE_RING; col++) cells.set(cellOf(col, r).join(), out);
                }
                for (const [col, r, e] of found) cells.set(cellOf(col, r).join(), e ?? out);
                this._laid = {
                    cells, out,
                    places:Object.fromEntries([...named].map(([name, [col, r]]) => [name, cellOf(col, r)]))
                };
            }
            return this._laid;
        },
        
        /*  A new game: every cell is made (see above), its streams' beds once the rest are
            (see layStream), and its bridges once they are (see layBridges); and its places
            found. Not a cell made already (a bridge's row, a teleporter's cell: see
            GameMap.stampFixed). */
        start: function() {
            const {cells, places} = this.laidOut(),
                beds = new Map(), // stream name -> [[x, y, entry]]
                bridges = [];     // [[x, y, kind]]
            for (const [k, e] of cells) {
                const [x, y] = k.split(',').map(Number),
                    stream = e.stream && !e.hole ? this.streams.find(s => s.name === e.stream) : null;
                if (e.stream && !e.hole && !stream) console.warn('Layout: no stream', e.stream, 'in its file\'s streams: plain ground');
                if (stream) {
                    if (this.mapCells.hasTerrain(x, y) || this.mapCells.hasFixture(x, y)) continue; // (Made already)
                    if (!beds.has(stream.name)) beds.set(stream.name, []);
                    beds.get(stream.name).push([x, y, e]);
                } else {
                    this.makeCell(x, y, e);
                }
                if (e.bridge) bridges.push([x, y, e.bridge]);
            }
            for (const s of this.streams) {
                this.mapCells.addBuffer(s.name, s.liquid, s.buffer);
                if (beds.has(s.name)) this.layStream(s, beds.get(s.name));
            }
            this.layBridges(bridges);
            for (const name of Object.keys(places)) this.mapCells.placeFound(name);
        },
        
        /*  The random numbers for its cell key k (its own: "x,y"), from its map's seed (the
            game's, for the first: see Game.rngFor), so they come out the same whichever map
            is the game's current one when they're rolled. */
        rngAt: function(k, seed = this.mapCells.map.seed ?? this.game.seed) {
            return pkg.makeRng(pkg.hashString(seed + '|layout|' + k));
        },
        
        /*  The fixtures its legend lays (see makeCell), each as it's made at the start, in a
            game whose map's seed is seed: world cell key -> {f, json (its JSON, to compare)}.
            Not those it may not have made (a piece was there; a bridge's or teleporter's
            cell), which a save says are gone (see Saving.js); nor streams' springs and drains,
            or bridges' decks. Worked out once for each seed. */
        laidFixtures: function(seed) {
            if (this._laidFixtures?.seed !== seed) {
                const out = new Map();
                for (const [k, e] of this.laidOut().cells) {
                    const [x, y] = k.split(',').map(Number),
                        stream = e.stream && !e.hole && this.streams.some(s => s.name === e.stream);
                    if (stream || !e.fixture || e.wall || e.hole) continue;
                    const rng = this.rngAt(k, seed);
                    if (e.jitter) rng();
                    if (!(rng() * 100 < e.chance)) continue;
                    const f = this.mapCells.newFixture(x, y, e.fixture, rng, FIXTURE_FEATURE,
                        e.facing === undefined ? null : {facing:e.facing});
                    out.set(pkg.cellKey(f.x, f.y), {f, json:JSON.stringify(f)});
                }
                this._laidFixtures = {seed, out};
            }
            return this._laidFixtures.out;
        },
        
        /** @private Makes its cell (x, y), as entry e says (see above): its random parts as
            laidFixtures rolls them. */
        makeCell: function(x, y, e) {
            const cells = this.mapCells,
                rng = this.rngAt(x + ',' + y);
            if (cells.hasTerrain(x, y) || cells.hasFixture(x, y)) return;
            if (e.wall) {
                cells.setWall(x, y, e.wall);
            } else if (e.hole) {
                cells.setHole(x, y, e.hole, e.stream ?? null);
            } else {
                if (e.surface) cells.setSurface(x, y, e.surface);
                const {bottom, ceiling} = this.attrs,
                    meters = (e.height ?? 0) + (e.jitter ? (2 * rng() - 1) * e.jitter : 0),
                    top = Math.min(Math.round(ceiling * STEPS) - 1, Math.max(Math.round(bottom * STEPS) + 1, Math.round(meters * STEPS)));
                if (top || e.solid) cells.setGround(x, y, e.solid ?? null, top);
                if (e.fixture && !cells.pieceAt(x, y) && rng() * 100 < e.chance) {
                    cells.setFixture(x, y, e.fixture, rng, FIXTURE_FEATURE, e.facing === undefined ? null : {facing:e.facing});
                }
            }
        },
        
        /*  Lays stream s (see Streams, above) on its bed's cells, list ([[x, y, entry]]): each
            cut below its height, deeper the further in from its bank it is, a spring where
            its entry says (a drain too), and laid full of its liquid (none of it from its buffer) as it
            would stand running steadily (where it runs out: next to a hole, or at its drains if
            there's none: a drain takes only so much; a branch of it to a drain, as high as
            where it leaves the rest, a little lower each cell toward the drain), so it starts out as it goes on, rather than its bed
            all but dry and its springs' water on its way down it for hundreds of turns. Flow
            (see Flow.js) gives a seventh of each difference in level a turn, and only what's
            over its hold (its liquid's full), so a stream carrying its springs' water stands
            higher a cell further up it. Each cell, from where it runs out (those next to a
            hole, and its drains) up, stands its hold over its bed at the least, and high enough over the cells
            next to it further down (by how many cells up it is) to give them, a seventh of
            the difference to each, its share of all its springs' water (shared among the
            cells as far up it: across it); no higher than its lowest bank (open ground next
            to it that isn't its). A stream that doesn't run out anywhere is laid with its hold
            only. */
        layStream: function(s, list) {
            const cells = this.mapCells,
                liquid = pkg.items.get(s.liquid),
                full = liquid.spill?.full ?? 1,
                flow = liquid.flow ?? 1,
                {bottom, ceiling} = this.attrs,
                clampTop = top => Math.min(Math.round(ceiling * STEPS) - 1, Math.max(Math.round(bottom * STEPS) + 1, top)),
                at = new Map(list.map(([x, y, e]) => [x + ',' + y, [x, y, e]])),
                round = (x, y) => hex.dirs.map(([dx, dy]) => [x + dx, y + dy]),
                // How far in from its bank each cell is (1 next to it), and how far up it from
                // where it runs out (0 next to a hole), by a search out from those
                spread = from => {
                    const dist = new Map(from.map(([x, y]) => [x + ',' + y, from === banks ? 1 : 0]));
                    for (let i = 0, queue = [...from]; i < queue.length; i++) {
                        const [x, y] = queue[i], d = dist.get(x + ',' + y);
                        for (const [nx, ny] of round(x, y)) {
                            const nk = nx + ',' + ny;
                            if (at.has(nk) && !dist.has(nk)) {
                                dist.set(nk, d + 1);
                                queue.push([nx, ny]);
                            }
                        }
                    }
                    return dist;
                },
                banks = list.filter(([x, y]) => round(x, y).some(([nx, ny]) => !at.has(nx + ',' + ny))),
                inFrom = spread(banks),
                // (Where it runs out: next to a hole; at a drain only if it runs out nowhere
                // else, as a drain takes only so much: a fork of it to a drain stands as high
                // as where it leaves it)
                holes = list.filter(([x, y]) => round(x, y).some(([nx, ny]) => cells.isHole(nx, ny))),
                outs = holes.length ? holes : list.filter(([, , e]) => e.drain),
                up = spread(outs),
                // (Each cell's bed and lowest bank, mm)
                bed = new Map(list.map(([x, y, e]) => [x + ',' + y,
                    clampTop(Math.round(((e.height ?? 0) - Math.min(e.depth ?? s.depth, s.slope * inFrom.get(x + ',' + y))) * STEPS)) *
                        MM_PER_STEP])),
                bankOf = (x, y) => Math.min(...round(x, y).filter(([nx, ny]) => !at.has(nx + ',' + ny) &&
                    !cells.isWall(nx, ny) && !cells.isHole(nx, ny)).map(([nx, ny]) => (cells.terrain(nx, ny)?.top ?? 0) * MM_PER_STEP)),
                springs = list.filter(([, , e]) => e.spring).length,
                total = s.rate * springs,
                // (How many cells are as far up it as each: across it, give or take one)
                across = new Map();
            for (const d of up.values()) across.set(d, (across.get(d) ?? 0) + 1);
            const width = d => Math.max(1, ((across.get(d - 1) ?? 0) + (across.get(d) ?? 0) + (across.get(d + 1) ?? 0)) / 3),
                level = new Map(); // cell key -> its liquid's level (mm)
            for (const [x, y] of [...list].sort((p, q) => (up.get(p[0] + ',' + p[1]) ?? Infinity) - (up.get(q[0] + ',' + q[1]) ?? Infinity))) {
                const k = x + ',' + y, d = up.get(k), ground = bed.get(k),
                    below = d === undefined ? [] : round(x, y).filter(([nx, ny]) => up.get(nx + ',' + ny) < d)
                        .map(([nx, ny]) => level.get(nx + ',' + ny)),
                    give = total / PER_MM / width(d) / flow;
                level.set(k, Math.max(ground + full, Math.min(bankOf(x, y),
                    below.length ? (7 * give + below.reduce((sum, v) => sum + v, 0)) / below.length : -Infinity)));
            }
            // A branch of it that ends at a drain (where it runs into a hole too: see outs),
            // the cells that lead only to the drain, further up it: laid as high as it can
            // stand without running out to a hole (the lowest, of the ways out of it, of the
            // highest bed on the way: where it leaves the rest, it runs out over the lowest
            // bed there), less a millimeter a cell toward the drain, so it runs that way
            // (Maynard, 12-11: the town's brook; laid as high as the rest of it there, it
            // ran back out while the river by it fell to running steadily)
            if (holes.length) {
                // (From its drains, and the cells by them nothing's further up from: where
                // it's two across, one beside a drain can be as far up)
                const drains = list.filter(([, , e]) => e.drain),
                    branch = new Set(drains.map(([x, y]) => x + ',' + y)),
                    near = (x, y) => drains.some(([dx, dy]) => hex.dist({x, y}, {x:dx, y:dy}) <= 2);
                for (const [x, y] of list) {
                    const k = x + ',' + y;
                    if (near(x, y) && up.has(k) && !round(x, y).some(([nx, ny]) => up.get(nx + ',' + ny) > up.get(k))) {
                        branch.add(k);
                    }
                }
                for (let grew = true; grew;) {
                    grew = false;
                    for (const [x, y] of list) {
                        const k = x + ',' + y, d = up.get(k);
                        if (branch.has(k) || d === undefined) continue;
                        const next = round(x, y).map(([nx, ny]) => nx + ',' + ny),
                            higher = next.filter(nk => up.get(nk) > d);
                        // (Next to it, and all that's further up from it in it: a cell by it
                        // nothing's further up from, too)
                        if (next.some(nk => branch.has(nk)) && higher.every(nk => branch.has(nk))) {
                            branch.add(k);
                            grew = true;
                        }
                    }
                }
                // (How high it can stand at each cell before it runs out at a hole: from the
                // cells by one, out)
                const spill = new Map(holes.map(([x, y]) => [x + ',' + y, bed.get(x + ',' + y)]));
                for (let i = 0, queue = holes.map(([x, y]) => [x, y]); i < queue.length; i++) {
                    const [x, y] = queue[i], s = spill.get(x + ',' + y);
                    for (const [nx, ny] of round(x, y)) {
                        const nk = nx + ',' + ny, v = Math.max(s, bed.get(nk));
                        if (at.has(nk) && !(spill.get(nk) <= v)) {
                            spill.set(nk, v);
                            queue.push([nx, ny]);
                        }
                    }
                }
                const least = Math.min(...[...branch].map(k => up.get(k))),
                    lip = Math.min(...[...branch].map(k => spill.get(k) ?? Infinity));
                if (lip < Infinity) {
                    // (With the cells by it that stand as high, cut below that: the rest of
                    // the pool it's in, up to where it runs out)
                    const keys = [...branch];
                    for (let i = 0; i < keys.length; i++) {
                        for (const [nx, ny] of round(...keys[i].split(',').map(Number))) {
                            const nk = nx + ',' + ny;
                            if (at.has(nk) && !branch.has(nk) && spill.get(nk) === lip && bed.get(nk) < lip) {
                                branch.add(nk);
                                keys.push(nk);
                            }
                        }
                    }
                    for (const k of keys) {
                        const [x, y] = k.split(',').map(Number);
                        level.set(k, Math.max(bed.get(k) + full,
                            Math.min(bankOf(x, y), lip + full - Math.max(0, up.get(k) - least))));
                    }
                }
            }
            for (const [x, y, e] of list) {
                const k = x + ',' + y, mm = level.get(k) - bed.get(k);
                cells.setSurface(x, y, {[s.liquid]:mm * PER_MM}, {bed:true, stream:s.name});
                cells.setGround(x, y, e.solid ?? null, bed.get(k) / MM_PER_STEP);
                if ((e.spring || e.drain) && !cells.pieceAt(x, y)) {
                    cells.setFixture(x, y, e.spring ? 'spring' : 'drain', this.rngAt(k), FIXTURE_FEATURE,
                        {buffer:s.name, rate:e.spring ? s.rate : s.drainRate});
                }
            }
        },
        
        /*  Lays its bridges (see above), list ([[x, y, kind]]): each straight row of them
            along one of the hex axes (one on its own: the first way with open ground at both
            ends), its decks running from the height of the open ground past one end of it to
            the height of that past the other (as CavernsTileGenerator.layBridges does), each
            deck's low end toward the lower. A row without open ground at both ends is left
            out, with a warning. */
        layBridges: function(list) {
            const cells = this.mapCells,
                has = new Set(list.map(([x, y]) => x + ',' + y)),
                done = new Set(),
                ground = (x, y) => cells.isWall(x, y) || cells.isHole(x, y) || has.has(x + ',' + y) ? null :
                    cells.terrain(x, y)?.top ?? 0;
            for (const [x, y, kind] of list) {
                if (done.has(x + ',' + y)) continue;
                const step = (d, n) => [x + hex.dirs[d][0] * n, y + hex.dirs[d][1] * n],
                    axis = [0, 1, 2].find(d => has.has(step(d, 1).join()) || has.has(step(d, -1).join())) ??
                        [0, 1, 2].find(d => ground(...step(d, 1)) !== null && ground(...step(d, -1)) !== null) ?? 0,
                    [dx, dy] = hex.dirs[axis];
                let [sx, sy] = [x, y];
                while (has.has((sx - dx) + ',' + (sy - dy))) [sx, sy] = [sx - dx, sy - dy];
                const row = [];
                for (let [cx, cy] = [sx, sy]; has.has(cx + ',' + cy); [cx, cy] = [cx + dx, cy + dy]) row.push([cx, cy]);
                for (const c of row) done.add(c.join());
                const [lx, ly] = row.at(-1),
                    ha = ground(sx - dx, sy - dy), hb = ground(lx + dx, ly + dy);
                if (ha === null || hb === null) {
                    console.warn('Layout: the bridge at', sx, sy, 'hasn\'t open ground at both ends: left out');
                    continue;
                }
                const n = row.length,
                    edges = Array.from({length:n + 1}, (_, i) => Math.round(ha + (hb - ha) * i / n));
                row.forEach(([cx, cy], i) => {
                    const rising = edges[i] <= edges[i + 1];
                    cells.setFixture(cx, cy, kind, this.rngAt(cx + ',' + cy), FIXTURE_FEATURE, {
                        facing:rising ? (axis + 3) % 6 : axis, low:Math.min(edges[i], edges[i + 1]), high:Math.max(edges[i], edges[i + 1])
                    });
                });
            }
        },
        
        /*  Where its place name is (see above), {x, y}; a level bridge's (see
            TileGenerator.bridgePlaces), with from, its row's first cell (the place's), and
            dir, the way it runs; or null if its layout has none by that name. */
        placeOf: function(name) {
            const c = this.laidOut().places[name];
            if (!c) return null;
            const bridge = this.bridgePlaces?.[name];
            return bridge ? {x:c[0], y:c[1], from:[...c], dir:bridge.dir} : {x:c[0], y:c[1]};
        },
        
        /*  How high open ground is on its cell (x, y), in steps: its entry's height (what's
            left where a wall's broken; a hole's, the ground it's drawn below: see
            View.heightOf), or 0 past its layout. */
        reliefAt: function(x, y) {
            const e = this.laidOut().cells.get(x + ',' + y);
            return e ? Math.round((e.height ?? 0) * STEPS) : 0;
        }
    });
    
    pkg.TileGenerator.register('layout', pkg.LayoutTileGenerator);
})(hc);
