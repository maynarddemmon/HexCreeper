/*  Teleporters: a cell that sends a piece of yours stepping into it somewhere else, with
    no view of where (see the campaign design). Nothing stands on a teleporter's cell: a
    step into it lands on its destination cell, if a piece could stand there, or else on
    the nearest cell round it that one could, searched ring by ring outward, each ring
    from the cell in the direction of the step, then the cells beside that, either way in
    turn, round to the other side (see landing). So a teleporter can send you to a cell
    exactly, and two pointing at each other make a door with a way through each way: you
    come out beside the other, going the way you went in, never on it (so they don't
    chain). With nowhere to land within LANDING_RINGS, it's a wall.

    A map file lists its teleporters ("teleporters"), each
        {"id", "at":[x, y], "to":{"at":[x, y]} or {"teleporter"}, "carries", "switchable", "on"}
    at: its cell; to: where it goes, a cell, or another teleporter's cell (by its id; on
    this map: other maps are to come); carries: what goes, "alone" (the default, and the
    only one for now: the piece goes alone, its links broken); switchable: whether a piece
    of yours next to it can turn it on and off with Use (false by default: always on); on:
    whether it's on to start with (true by default; only a switchable one can start off).
    Off, a step into it does nothing (it's still a wall). Its cell is open floor:
    nothing makes a solid, a hole or a fixture there, and nothing lands there (see
    GameMap). Only your pieces use them, by a step (not Go to or Explore); to anything
    else, they're walls. */
(pkg => {
    'use strict';

    const {hex:{center, disk}, hexDist, isObj} = pkg,

        // How many rings round its destination a teleporter looks for somewhere to land
        LANDING_RINGS = 3,

        // What a teleporter can carry (see above)
        CARRIES = ['alone'],

        isInt = Number.isInteger,
        isText = v => typeof v === 'string' && v !== '',
        isCell = c => Array.isArray(c) && c.length === 2 && c.every(isInt),
        key = (x, y) => x + ',' + y,

        /*  A teleporter as a map file has it (see above), made usable ({id, at, to:{map, at}
            or {map, teleporter}, carries}: map null for this one), or the reason it isn't. */
        parseOne = t => {
            let why = '';
            if (!isObj(t) || !isText(t.id)) {
                why = 'it needs an id';
            } else if (!isCell(t.at)) {
                why = 'at must be [x, y]';
            } else if (!isObj(t.to) || !(t.to.map === undefined || isText(t.to.map)) ||
                (isCell(t.to.at) === isText(t.to.teleporter))) {
                why = 'to must be {"at":[x, y]} or {"teleporter"} (and "map", optional)';
            } else if (t.carries !== undefined && !CARRIES.includes(t.carries)) {
                why = 'carries must be one of ' + CARRIES.join(', ');
            } else if (![undefined, true, false].includes(t.switchable) || ![undefined, true, false].includes(t.on)) {
                why = 'switchable and on must be true or false';
            } else if (t.on === false && !t.switchable) {
                why = 'only a switchable one can start off';
            }
            return why || {
                id:t.id, at:[...t.at],
                to:{map:t.to.map ?? null, ...(isCell(t.to.at) ? {at:[...t.to.at]} : {teleporter:t.to.teleporter})},
                carries:t.carries ?? 'alone', switchable:!!t.switchable, on:t.on ?? true
            };
        };

    pkg.teleporters = {
        LANDING_RINGS,

        /*  A map file's teleporters (see above), each made usable: those that aren't are
            left out, with a warning (where: whose they are, for it). */
        parse: (list, where) => {
            const out = [];
            if (list !== undefined && !Array.isArray(list)) {
                console.warn(where, 'teleporters should be a list');
            } else {
                for (const t of list ?? []) {
                    const parsed = parseOne(t);
                    if (typeof parsed === 'string') {
                        console.warn(where, 'teleporter', t?.id ?? '?', 'left out:', parsed);
                    } else if (out.some(o => o.id === parsed.id)) {
                        console.warn(where, 'teleporter', parsed.id, 'left out: its id is taken');
                    } else if (out.some(o => o.at[0] === parsed.at[0] && o.at[1] === parsed.at[1])) {
                        console.warn(where, 'teleporter', parsed.id, 'left out: its cell has one');
                    } else {
                        out.push(parsed);
                    }
                }
            }
            return out;
        },

        /*  A map's teleporters (as parse gives them; on the map of id mapId, whose level
            bridges' cells are taken: see Bridges.index's at), for looking up: {byId, at},
            each "x,y" -> a teleporter, {id, x, y, carries, switchable, on, dest}: on, whether
            it's on now (a map in play keeps it: see Saving.mapToObj); dest, the cell it
            sends a piece to ({x, y}), or null if that's on another map (for now, it does
            nothing). One on a bridge's cell is left out, with a warning. */
        index: (list, mapId, bridgeCells = new Map()) => {
            const byId = new Map(), at = new Map();
            for (const t of list) {
                if (bridgeCells.has(key(...t.at))) {
                    console.warn('Map', mapId, 'teleporter', t.id, 'left out: its cell is a level bridge\'s');
                    continue;
                }
                const made = {
                    id:t.id, x:t.at[0], y:t.at[1], carries:t.carries, switchable:t.switchable, on:t.on,
                    to:t.to, dest:null
                };
                byId.set(t.id, made);
                at.set(key(made.x, made.y), made);
            }
            for (const t of byId.values()) {
                const there = t.to.map === null || t.to.map === mapId,
                    other = there && t.to.teleporter !== undefined ? byId.get(t.to.teleporter) : null;
                if (!there) {
                    // (Teleporters between maps come with several maps in play)
                } else if (t.to.at) {
                    t.dest = {x:t.to.at[0], y:t.to.at[1]};
                } else if (other) {
                    t.dest = {x:other.x, y:other.y};
                } else {
                    console.warn('Map', mapId, 'teleporter', t.id, 'goes nowhere: no teleporter', t.to.teleporter);
                }
            }
            return {byId, at};
        },

        /*  Where a piece stepping by (dx, dy) into a teleporter whose destination is dest
            ({x, y}) lands: [x, y], or null if nowhere will do. dest, if free(x, y), else the
            nearest cell round it that is, ring by ring out to LANDING_RINGS; in each ring,
            starting from the cell the step's way from dest, then the cells beside that,
            either way in turn (clockwise first), round to the opposite side. */
        landing: (dest, dx, dy, free) => {
            if (free(dest.x, dest.y)) return [dest.x, dest.y];
            const [ox, oy] = center(dest.x, dest.y),
                [sx, sy] = center(dest.x + dx, dest.y + dy),
                way = Math.atan2(sy - oy, sx - ox),
                // (How far round from the step's way a cell is, in [0, 2pi): clockwise on
                // the screen, y down, first at each angle)
                turn = c => {
                    const [cx, cy] = center(c.x, c.y);
                    let a = Math.atan2(cy - oy, cx - ox) - way;
                    a = ((a % (2 * Math.PI)) + 3 * Math.PI) % (2 * Math.PI) - Math.PI; // (-pi, pi]
                    return Math.abs(a) * 2 + (a < -1e-9 ? 1e-6 : 0);
                },
                cells = disk(dest.x, dest.y, LANDING_RINGS).filter(c => c.x !== dest.x || c.y !== dest.y)
                    .map(c => ({...c, ring:hexDist(c, dest), turn:turn(c)}))
                    .sort((a, b) => a.ring - b.ring || a.turn - b.turn);
            const found = cells.find(c => free(c.x, c.y));
            return found ? [found.x, found.y] : null;
        }
    };
})(hc);
