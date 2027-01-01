/*  Layouts: cells laid out by hand, in rows and a legend, as the "layout" tile generator
    lays a whole map (the town: see LayoutTileGenerator.js) and the caverns lay one at a
    place (a temple, a room with traps and treasure: see CavernsLayouts.js). What they
    share: reading a layout, turning and mirroring it, and making a cell from its entry.
    
    A layout:
    rows      its rows of cells, top to bottom, two characters a cell: a row's cells at its
              even characters (0, 2, 4...), an odd row's at its odd ones (1, 3, 5...), so
              it's indented by one and the file looks like the board, each row's cells
              halfway between those of the rows round it. A space where a cell would be
              isn't one of its cells (on a map laid out, it's outside; at a place, the map's
              own cell is left there).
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
                signs    what its fixture's signs say, a signpost's (see Signs.js)
                secret   what it looks like till it's found, all of the above being hidden
                         (Maynard, 12-31: {"appearsAs", "height", "when"}, see Secrets.js):
                         open ground only, without a stream or a bridge
                slide    open ground that slopes, this way: an hour of a clock, 12 up the
                         board (Maynard, 12-31: see Slides.js), odd ones out through an edge,
                         even ones to a corner; how steep is how much lower the next cell is
                elevator a hex of this elevator (its name: Maynard, 12-31, see Elevators.js), one
                         of the map's (for a layout at a place, one of its own), as high as that
                         stands, whatever its height here
                plate    a pressure plate of this elevator's (its name)
                works    the elevator its fixture, a lever, works (its name)
                lies     what lies on the ground there, on open ground: a list of items, as a
                         fixture's contents are (see Items.parseItemList), rolled from the seed
                place    a place by this name is here (where its file's bridges,
                         teleporters and fixtures may go: see TileGenerator.parsePlaces),
                         on its one cell
              and a map's (see LayoutTileGenerator.js) start, stream, depth, spring, drain
              and bridge; a placed one's
                entrance true: a tunnel may come in to it here, on open ground
                contents what its fixture (one that holds things: a chest) holds, in place
                         of its kind's: a list of items, as a kind's contents are (see
                         Items.parseItemList), rolled from the seed
                locked   true or false: whether its fixture (one with a lock) is locked, in
                         place of its kind's chance (its difficulty rolled as its kind's)
                enemy    an enemy's or group's id (see Enemies.js), or {id:weight}, one picked
                         from the seed, on enemyChance % of them (100 if not given): there
                         (or as near as it fits, in the layout) once one of your pieces sees
                         into it, leashed to its cell (see Spawners.js), wander and aggro
                         (cells: a whole number, or [min, max], rolled for each) its leash's,
                         [0, 2] and [8, 12] if not given (see CavernsLayouts.js).
    heights   optional, {"rows":[...], "step", "base"}: how much higher each cell is than
              its entry says (so ground can rise and roll without an entry for each
              height): rows as the layout's, a character a cell where its cell's is, a
              digit of base 62 (0-9, a-z for 10-35, A-Z for 36-61), that many steps (meters,
              0.1 if not given) over base (meters, 0 if not given); a space, or a cell past
              its rows, none.
    and a map's outside (see LayoutTileGenerator.js); a placed one's elevators (see
    Elevators.js: {name:{stops, ...}}; a map's are its file's), and turn (0 to 5) and mirror
    (true or false), how it's always turned, if it has to be (at random if not
    given: see orient).
    An entry that doesn't make sense is left out, with a warning; so is a cell that isn't a
    character in the legend (on a map, it's outside; at a place, it's no cell of it). */
(pkg => {
    'use strict';
    
    const {FIXTURE_FEATURE, TERRAIN_STEPS_PER_METER:STEPS, isObj, hex} = pkg,
        
        HEIGHT_DIGITS = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ', // (see heights, above)
        // What an entry may have: on a map laid out, and in a layout at a place
        MAP_KEYS = [
            'wall', 'hole', 'surface', 'solid', 'height', 'jitter', 'fixture', 'chance', 'facing', 'signs', 'secret', 'slide', 'lies', 'place', 'start',
            'stream', 'depth', 'spring', 'drain', 'bridge', 'elevator', 'plate', 'works'
        ],
        PLACED_KEYS = [
            'wall', 'hole', 'surface', 'solid', 'height', 'jitter', 'fixture', 'chance', 'facing', 'signs', 'secret', 'slide', 'lies', 'place', 'entrance',
            'contents', 'locked', 'enemy', 'enemyChance', 'wander', 'aggro', 'elevator', 'plate', 'works'
        ],
        WANDER = [0, 2], // how far from its cell an enemy in a layout wanders, if its entry doesn't say (see enemy, above)
        AGGRO = [8, 12], // ...and how far from it one of your pieces can be for it to go after it
        
        // (See ownOf, below)
        ownOf = e => e.facing === undefined && !e.signs && !e.works ? null :
            {...e.facing === undefined ? {} : {facing:e.facing}, ...e.signs ? {signs:structuredClone(e.signs)} : {}, ...e.works ? {works:e.works} : {}},
        
        // A whole number of cells, or [min, max], as [min, max]; or null if it isn't.
        spanOf = v => Number.isInteger(v) && v >= 0 ? [v, v] :
            Array.isArray(v) && v.length === 2 && v.every(n => Number.isInteger(n) && n >= 0) && v[1] >= v[0] ? [...v] : null,
        
        /*  Legend entry e (character ch's) as a file has it, made usable: what's wrong with it
            pushed onto problems (in words), and null if anything is. A placed layout's
            (placed true) has its own keys (see above). */
        parseEntry = (e, ch, problems, placed) => {
            const bad = (what, why) => problems.push(`legend "${ch}": ${what}: ${why}`),
                known = (what, list) => e[what] === undefined || (typeof e[what] === 'string' && !!list.get(e[what])) ||
                    !!bad(what, 'should be a known id (it\'s ' + JSON.stringify(e[what]) + ')'),
                keys = placed ? PLACED_KEYS : MAP_KEYS,
                count = problems.length;
            if (!isObj(e)) {
                bad('entry', 'should be {' + keys.join(', ') + '}');
                return null;
            }
            for (const k of Object.keys(e)) {
                if (!keys.includes(k)) bad(k, placed ? 'isn\'t something a placed layout\'s entry has' : 'isn\'t something an entry has');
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
            if (e.slide !== undefined && (!pkg.slides.isHour(e.slide) || e.wall || e.hole || e.stream || e.bridge)) {
                bad('slide', 'should be an hour of a clock, 1 to 12, on open ground (not with a wall, a hole, a stream or a bridge)');
            }
            if (e.place !== undefined && !(typeof e.place === 'string' && !!e.place)) bad('place', 'should be a name');
            let extra = {};
            if (e.signs !== undefined) {
                if (typeof e.fixture !== 'string' || !pkg.fixtures.get(e.fixture)?.signs) {
                    bad('signs', 'needs a fixture that has signs (a signpost)');
                } else {
                    extra.signs = pkg.signs.parse(e.signs, why => bad('signs', why));
                }
            }
            if (e.lies !== undefined) {
                const list = pkg.Items.parseItemList(e.lies), unknown = list ? pkg.Items.unknownIn(list) : [];
                if (!list || unknown.length || e.wall || e.hole) {
                    bad('lies', unknown.length ? 'has things that aren\'t known: ' + unknown.join(', ') : 'should be, on open ground, ' + pkg.Items.parseItemList.says);
                } else {
                    extra.lies = list;
                }
            }
            if (e.secret !== undefined) {
                if (e.wall || e.hole || e.stream || e.bridge || e.start || e.entrance) {
                    bad('secret', 'should be on open ground (not with a wall, a hole, a stream, a bridge, the start or an entrance)');
                } else {
                    extra.secret = pkg.secrets.parse(e.secret, why => bad('secret', why));
                }
            }
            // (What moves up and down, and what works it: see Elevators.js)
            for (const k of ['elevator', 'plate']) {
                if (e[k] !== undefined && !(typeof e[k] === 'string' && !!e[k] && !e.wall && !e.hole && !e.stream && !e.bridge && !e.slide)) {
                    bad(k, 'should be an elevator\'s name, on open ground (not with a wall, a hole, a stream, a bridge or a slide)');
                }
            }
            if (e.elevator && e.plate) bad('plate', 'can\'t be on an elevator');
            if (e.works !== undefined && !(typeof e.works === 'string' && !!e.works && typeof e.fixture === 'string' && pkg.fixtures.get(e.fixture)?.lever)) {
                bad('works', 'should be an elevator\'s name, with a fixture that\'s a lever');
            }
            if (placed) {
                if (e.place?.includes?.('/')) bad('place', 'can\'t have a "/" in it');
                if (e.entrance !== undefined && !(typeof e.entrance === 'boolean' && !e.wall && !e.hole)) {
                    bad('entrance', 'should be true or false, on open ground (not with a wall or a hole)');
                }
                // (What its fixture holds, and whether it's locked)
                const kind = typeof e.fixture === 'string' ? pkg.fixtures.get(e.fixture) : null;
                if (e.contents !== undefined) {
                    const list = pkg.Items.parseItemList(e.contents),
                        unknown = list ? pkg.Items.unknownIn(list) : [];
                    if (!list) {
                        bad('contents', 'should be ' + pkg.Items.parseItemList.says);
                    } else if (unknown.length) {
                        bad('contents', 'has things that aren\'t known: ' + unknown.join(', '));
                    } else if (!kind?.inventory) {
                        bad('contents', 'needs a fixture that holds things (a chest)');
                    } else {
                        extra.contents = list;
                    }
                }
                if (e.locked !== undefined && !(typeof e.locked === 'boolean' && !!kind?.lock)) {
                    bad('locked', 'should be true or false, with a fixture that has a lock');
                }
                // (An enemy there, and its leash)
                if (e.enemy !== undefined) {
                    const weights = typeof e.enemy === 'string' ? {[e.enemy]:1} : isObj(e.enemy) ? e.enemy : null,
                        ids = Object.keys(weights ?? {});
                    if (!ids.length || !Object.values(weights).every(w => Number.isFinite(w) && w > 0)) {
                        bad('enemy', 'should be an enemy\'s or a group\'s id, or {id:weight} (each above 0)');
                    } else if (ids.some(id => !pkg.enemyTrees(id))) {
                        bad('enemy', 'has ones that aren\'t known: ' + ids.filter(id => !pkg.enemyTrees(id)).join(', '));
                    } else if (e.wall || e.hole) {
                        bad('enemy', 'can\'t be with a wall or a hole');
                    } else {
                        extra = {...extra, enemy:{...weights}, enemyChance:e.enemyChance ?? 100, wander:WANDER, aggro:AGGRO};
                    }
                }
                if (e.enemyChance !== undefined && !(Number.isFinite(e.enemyChance) && e.enemyChance >= 0 &&
                    e.enemyChance <= 100 && e.enemy !== undefined)) {
                    bad('enemyChance', 'should be a number from 0 to 100, with an enemy');
                }
                for (const k of ['wander', 'aggro']) {
                    if (e[k] === undefined) continue;
                    const span = spanOf(e[k]);
                    if (!span || e.enemy === undefined) {
                        bad(k, 'should be a whole number of cells, or [min, max], with an enemy');
                    } else {
                        extra[k] = span;
                    }
                }
            } else {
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
            }
            return problems.length > count ? null : {...e, chance:e.chance ?? 100, ...extra};
        },
        
        // A row and its column, as cells (see Grid.js: the first row's first cell (0, 0)).
        axial = (col, r) => [col - Math.floor(r / 2), r],
        
        /*  Cell (x, y) of a placed layout's, turned turn times (60° clockwise as it's drawn,
            each), mirrored first (left to right as it's drawn) if mirror: [x, y]. A facing
            (0 to 5: see Grid.js, DIRS), likewise. */
        turnCell = (x, y, turn, mirror) => {
            let [a, b] = mirror ? [-x - y, y] : [x, y];
            for (let n = 0; n < turn; n++) [a, b] = [-b, a + b];
            return [a || 0, b || 0]; // (never -0)
        },
        turnFacing = (f, turn, mirror) => ((mirror ? 5 - f : f) + turn) % 6,
        
        FOOTPRINTS = new WeakMap(), // a placed layout -> its footprint (see footprint)
        RAW = new WeakMap();        // ...and -> it as its file has it (see dress)
    
    pkg.layoutKit = {
        HEIGHT_DIGITS, MAP_KEYS, PLACED_KEYS, axial, turnCell, turnFacing,
        
        /*  A layout as a file has it (see above), made usable: {rows, legend, outside,
            heights}, a map's (see LayoutTileGenerator.js); or, placed (true), {rows,
            legend, heights, turn, mirror, elevators (if it has any)}: its legend's entries that make sense (the rest
            left out, as is a row that isn't text), each warned of saying where; or null,
            with a warning, if there's none (a placed one, without a cell). */
        parseLayout: (layout, where, placed = false) => {
            if (!isObj(layout) || !Array.isArray(layout.rows) || !isObj(layout.legend)) {
                console.warn(where, placed ? 'should be a layout ({rows, legend}): left out' :
                    'has no layout ({rows, legend, outside}): its map is all outside');
                return null;
            }
            const problems = [],
                legend = {};
            for (const [ch, e] of Object.entries(layout.legend)) {
                const entry = ch.length === 1 && ch !== ' ' ? parseEntry(e, ch, problems, placed) : null;
                if (ch.length !== 1 || ch === ' ') problems.push(`legend "${ch}": should be one character, not a space`);
                if (entry) legend[ch] = entry;
            }
            let outside = null;
            if (placed) {
                if (layout.outside !== undefined) problems.push('outside: left out (at a place, its spaces are its map\'s own cells)');
            } else {
                outside = layout.outside === undefined ? null : parseEntry(layout.outside, 'outside', problems, false);
            }
            const rows = [];
            layout.rows.forEach((row, r) => {
                if (typeof row === 'string') {
                    rows.push(row);
                } else {
                    problems.push(`rows[${r}]: should be text`);
                }
            });
            let cells = 0;
            rows.forEach((row, r) => {
                for (let i = 0; i < row.length; i++) {
                    const ch = row[i];
                    if (ch === ' ') continue;
                    if ((i - r) % 2) {
                        problems.push(`rows[${r}][${i}]: "${ch}" is between two cells (row ${r}'s are at its ${r % 2 ? 'odd' : 'even'} characters)`);
                    } else if (!legend[ch]) {
                        problems.push(`rows[${r}][${i}]: "${ch}" isn't in the legend (` + (placed ? 'no cell of it)' : 'it\'s outside)'));
                    } else {
                        cells++;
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
            let turn = null, mirror = null;
            if (placed) {
                if (layout.turn !== undefined) {
                    if (Number.isInteger(layout.turn) && layout.turn >= 0 && layout.turn <= 5) {
                        turn = layout.turn;
                    } else {
                        problems.push('turn: should be a whole number from 0 to 5: left out');
                    }
                }
                if (layout.mirror !== undefined) {
                    if (typeof layout.mirror === 'boolean') {
                        mirror = layout.mirror;
                    } else {
                        problems.push('mirror: should be true or false: left out');
                    }
                }
            } else {
                for (const k of ['turn', 'mirror']) {
                    if (layout[k] !== undefined) problems.push(`${k}: left out (a map laid out isn't turned)`);
                }
            }
            for (const p of problems) console.warn(where, 'layout:', p);
            if (placed && !cells) {
                console.warn(where, 'layout has no cells: left out');
                return null;
            }
            if (!placed) return {rows, legend, outside, heights};
            const out = {rows, legend, heights, turn, mirror, ...layout.elevators === undefined ? {} : {elevators:pkg.parseElevators(layout.elevators, where)}};
            RAW.set(out, layout);
            return out;
        },
        
        /*  Placed layout, made usable (see parseLayout), dressed (Maynard, 12-24: so one plan
            for a temple looks different in each cave): with over, a legend, over its own
            ({character:{what's different}}). An entry of over's goes over the layout's of that
            character, key by key; and if it says what the cell's of (a wall, a hole, or open
            ground: a solid or a surface), the layout's own that it can't be with goes (a
            pillar that was a wall, given a solid and a fixture, is that fixture on open
            ground). Made usable, or null (with a warning, saying where) if it can't be. */
        dress: (layout, over, where) => {
            const raw = RAW.get(layout);
            if (!raw || !isObj(over)) {
                console.warn(where, 'legend should be {character:entry}: left out');
                return null;
            }
            const legend = {...raw.legend};
            for (const [ch, e] of Object.entries(over)) {
                const own = {...legend[ch]};
                if (isObj(e)) {
                    const ground = e.solid !== undefined || e.surface !== undefined;
                    for (const [k, not] of [['wall', ground || e.hole], ['hole', ground || e.wall], ['surface', e.wall || e.hole], ['solid', e.wall]]) {
                        if (not && e[k] === undefined) delete own[k];
                    }
                    // (What an old fixture held or how it was locked means nothing to a new one)
                    if (e.fixture !== undefined && e.fixture !== own.fixture) for (const k of ['contents', 'signs', 'chance']) if (e[k] === undefined) delete own[k];
                }
                legend[ch] = isObj(e) ? {...own, ...e} : e;
            }
            return pkg.layoutKit.parseLayout({...raw, legend}, where, true);
        },
        
        /*  Each cell where a layout's rows have one (see above), in order, [col, row, entry]:
            its entry with its height from heights (null for a space, or a character not in
            the legend). */
        rowCells: ({rows = [], legend = {}, heights = null}) => {
            const out = [];
            rows.forEach((row, r) => {
                for (let i = r % 2; i < row.length; i += 2) {
                    const col = (i - r % 2) / 2,
                        // (Higher by its heights, if it has any: see above)
                        digit = HEIGHT_DIGITS.indexOf(heights?.rows[r]?.[i] ?? ' '),
                        rise = digit < 0 ? 0 : heights.base + heights.step * digit,
                        le = legend[row[i]] ?? null;
                    out.push([col, r, le && rise ? {...le, height:(le.height ?? 0) + rise} : le]);
                }
            });
            return out;
        },
        
        /*  A placed layout's cells, from its middle (the cell nearest the middle of them all,
            in the world, (0, 0)), as drawn: [[x, y, entry]]. Worked out once for each. */
        footprint: layout => {
            let fp = FOOTPRINTS.get(layout);
            if (!fp) {
                const cells = pkg.layoutKit.rowCells(layout).filter(([, , e]) => e).map(([col, r, e]) => [...axial(col, r), e]),
                    centers = cells.map(([x, y]) => hex.center(x, y)),
                    mx = centers.reduce((sum, [wx]) => sum + wx, 0) / cells.length,
                    my = centers.reduce((sum, [, wy]) => sum + wy, 0) / cells.length;
                let mid = 0;
                centers.forEach(([wx, wy], i) => {
                    if (Math.hypot(wx - mx, wy - my) < Math.hypot(centers[mid][0] - mx, centers[mid][1] - my) - 1e-9) mid = i;
                });
                const [ox, oy] = cells[mid];
                fp = cells.map(([x, y, e]) => [x - ox, y - oy, e]);
                FOOTPRINTS.set(layout, fp);
            }
            return fp;
        },
        
        /*  A placed layout's cells with its middle at (x, y), turned and mirrored (see
            turnCell), each entry's facing and slide too: [[x, y, entry]]. */
        orient: (layout, x, y, turn, mirror) => pkg.layoutKit.footprint(layout).map(([dx, dy, e]) => {
            const [a, b] = turnCell(dx, dy, turn, mirror);
            return [x + a, y + b, e.facing === undefined && !e.slide ? e : {
                ...e, ...e.facing === undefined ? {} : {facing:turnFacing(e.facing, turn, mirror)},
                ...e.slide ? {slide:pkg.slides.turnHour(e.slide, turn, mirror)} : {}
            }];
        }),
        
        /*  Makes cell (x, y) of cells (a map's: see MapCells.js) as entry e says (see above),
            within frame ({bottom, ceiling}, meters): its terrain (if terrain), and its
            fixture (if fixture, and there's no piece there), its random parts rolled with
            rng (its height's jitter, then its fixture's chance, then the fixture's own). prefix:
            what comes before its elevators' names on its map (see CavernsLayouts.js). */
        makeCell: (cells, x, y, e, rng, {bottom, ceiling}, {terrain = true, fixture = true, prefix = ''} = {}) => {
            if (e.wall) {
                if (terrain) cells.setWall(x, y, e.wall);
            } else if (e.hole) {
                if (terrain) cells.setHole(x, y, e.hole, e.stream ?? null);
            } else {
                if (terrain && e.surface) cells.setSurface(x, y, e.surface);
                const meters = (e.height ?? 0) + (e.jitter ? (2 * rng() - 1) * e.jitter : 0),
                    top = Math.min(Math.round(ceiling * STEPS) - 1, Math.max(Math.round(bottom * STEPS) + 1, Math.round(meters * STEPS)));
                if (terrain && (top || e.solid)) cells.setGround(x, y, e.solid ?? null, top);
                if (terrain && e.slide) cells.setSlide(x, y, e.slide);
                if (terrain && e.elevator) cells.setElevator(x, y, prefix + e.elevator);
                if (terrain && e.plate) cells.setPlate(x, y, prefix + e.plate);
                if (fixture && e.fixture && !cells.pieceAt(x, y) && rng() * 100 < e.chance) {
                    const f = cells.setFixture(x, y, e.fixture, rng, FIXTURE_FEATURE, e.works ? {...ownOf(e), works:prefix + e.works} : ownOf(e));
                    // (Its own contents and lock: see above)
                    if (e.contents) cells.fillFixture(f, e.contents, rng);
                    if (e.locked !== undefined) cells.lockFixture(f, e.locked, rng);
                }
                if (fixture && e.lies) cells.rollGround(x, y, e.lies, rng);
                // (Once it's all there; a cell made already, a bridge's say, hides nothing)
                if (terrain && fixture && e.secret) cells.hide(x, y, e.secret, rng);
            }
        },
        
        /*  What entry e gives its fixture of its own (see Fixtures.makeFixture): the way it
            faces, and its signs; null for nothing. */
        ownOf,
        
        /*  How high open ground is made by entry e, in steps, before any jitter (0 for a wall
            or a hole). */
        heightOf: e => e.wall || e.hole ? 0 : Math.round((e.height ?? 0) * STEPS)
    };
})(hc);
