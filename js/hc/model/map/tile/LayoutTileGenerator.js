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
    outside   what's past the rows, OUTSIDE_RING cells round them, and where a row has a
              space (a wall of the base solid, if not given).
    An entry that doesn't make sense is left out, with a warning; so is a cell that isn't
    a character in the legend (it's outside). Every cell is made at the start, its random
    parts (jitter, chance, a fixture's own rolls) from the seed (Game.rngFor), and nothing
    after. Its relief (see reliefAt) is each cell's height, what's left where a wall's
    broken. A place for a level bridge (see Bridges.js) is the first cell of its row. */
(pkg => {
    'use strict';
    
    const {
            attrs:{num, choice},
            TileGenerator:{optionsOf},
            FIXTURE_FEATURE, TERRAIN_BOTTOM, TERRAIN_CEILING, TERRAIN_STEPS_PER_METER:STEPS, isObj
        } = pkg,
        
        OUTSIDE_RING = 2,   // how many cells round its rows are outside (see above)
        
        /*  Legend entry e (character ch's) as a map's file has it, made usable: what's wrong
            with it pushed onto problems (in words), and null if anything is. */
        parseEntry = (e, ch, problems) => {
            const bad = (what, why) => problems.push(`legend "${ch}": ${what}: ${why}`),
                known = (what, list) => e[what] === undefined || (typeof e[what] === 'string' && !!list.get(e[what])) ||
                    !!bad(what, 'should be a known id (it\'s ' + JSON.stringify(e[what]) + ')'),
                count = problems.length;
            if (!isObj(e)) {
                bad('entry', 'should be {wall, hole, surface, solid, height, jitter, fixture, chance, facing, place, start}');
                return null;
            }
            for (const k of Object.keys(e)) {
                if (!['wall', 'hole', 'surface', 'solid', 'height', 'jitter', 'fixture', 'chance', 'facing', 'place', 'start'].includes(k)) {
                    bad(k, 'isn\'t something an entry has');
                }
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
                for (const p of problems) console.warn(where, 'layout:', p);
                return {rows, legend, outside};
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
                const {rows = [], legend = {}, outside = null} = this.layout ?? {},
                    out = outside ?? {wall:this.attrs.baseSolid, chance:100},
                    found = [], // [col, row, entry or null]
                    starts = [],
                    named = new Map(); // place name -> [col, row]
                let cols = 0;
                rows.forEach((row, r) => {
                    for (let i = r % 2; i < row.length; i += 2) {
                        const e = legend[row[i]] ?? null, col = (i - r % 2) / 2;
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
        
        /*  A new game: every cell is made (see above), and its places found. Not a cell made
            already (a bridge's row, a teleporter's cell: see GameMap.stampFixed). */
        start: function() {
            const {cells, places} = this.laidOut();
            for (const [k, e] of cells) this.makeCell(...k.split(',').map(Number), e);
            for (const name of Object.keys(places)) this.mapCells.placeFound(name);
        },
        
        /** @private Makes its cell (x, y), as entry e says (see above). */
        makeCell: function(x, y, e) {
            const cells = this.mapCells,
                rng = this.game.rngFor('layout', x + ',' + y);
            if (cells.hasTerrain(x, y) || cells.hasFixture(x, y)) return;
            if (e.wall) {
                cells.setWall(x, y, e.wall);
            } else if (e.hole) {
                cells.setHole(x, y, e.hole);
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
            left where a wall's broken), or 0 past its layout. */
        reliefAt: function(x, y) {
            const e = this.laidOut().cells.get(x + ',' + y);
            return e && !e.hole ? Math.round((e.height ?? 0) * STEPS) : 0;
        }
    });
    
    pkg.TileGenerator.register('layout', pkg.LayoutTileGenerator);
})(hc);
