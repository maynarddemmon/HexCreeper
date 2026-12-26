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
        {"id", "at":[x, y] or {"place"}, "to":{"at":[x, y]} or {"teleporter"} or {"place"},
            "carries", "switchable", "on", "look"}
    at: its cell, or a place its map's tile generator picks (see
    TileGenerator.parsePlaces: until it has, the teleporter isn't there); to: where it
    goes, a cell, another teleporter's cell (by its id), or a place (on this map, or with
    "map", another's; until a place is picked, it goes nowhere); carries: what goes,
    "alone" (the default: the piece goes alone) or "tree" (the piece, and what's linked below
    it that's close to it, keeping its shape as near as each can land: see
    Movement.teleportStep; Maynard, 12-25: links don't break); switchable: whether a piece of yours next to it can
    turn it on and off with Use (false by default: always on); on:
    whether it's on to start with (true by default; only a switchable one can start off).
    look: what it's like, for how it's drawn and what's said of it: "wind_up" or "wind_down"
    (Maynard, 12-23, the Wind Caverns: "\"wind\" hexes that carry you up/down a level.
    Essentially teleporters but with a different look"), or not given, a teleporter.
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
        CARRIES = ['alone', 'tree'],
        
        // What it can look like, besides a teleporter (see above)
        LOOKS = ['wind_up', 'wind_down'],
        
        isInt = Number.isInteger,
        // (Non-empty text: see Check.js)
        isText = pkg.check.text,
        isCell = c => Array.isArray(c) && c.length === 2 && c.every(isInt),
        key = (x, y) => pkg.cellKey(x, y),
        
        isPlace = v => isObj(v) && isText(v.place),
        
        /*  A teleporter as a map file has it (see above), made usable ({id, at:[x, y] or
            {place}, to:{map, at} or {map, teleporter} or {map, place}, carries, switchable,
            on, look (if it has one)}: map null for this one), or the reason it isn't. */
        parseOne = t => {
            let why = '';
            if (!isObj(t) || !isText(t.id)) {
                why = 'it needs an id';
            } else if (!isCell(t.at) && !isPlace(t.at)) {
                why = 'at must be [x, y] or {"place"}';
            } else if (!isObj(t.to) || !(t.to.map === undefined || isText(t.to.map)) ||
                [isCell(t.to.at), isText(t.to.teleporter), isText(t.to.place)].filter(Boolean).length !== 1) {
                why = 'to must be {"at":[x, y]}, {"teleporter"} or {"place"} (and "map", optional)';
            } else if (t.carries !== undefined && !CARRIES.includes(t.carries)) {
                why = 'carries must be one of ' + CARRIES.join(', ');
            } else if (![undefined, true, false].includes(t.switchable) || ![undefined, true, false].includes(t.on)) {
                why = 'switchable and on must be true or false';
            } else if (t.on === false && !t.switchable) {
                why = 'only a switchable one can start off';
            } else if (t.look !== undefined && !LOOKS.includes(t.look)) {
                why = 'look must be one of ' + LOOKS.join(', ');
            }
            return why || {
                id:t.id, at:isCell(t.at) ? [...t.at] : {place:t.at.place},
                to:{
                    map:t.to.map ?? null,
                    ...(isCell(t.to.at) ? {at:[...t.to.at]} :
                        isText(t.to.place) ? {place:t.to.place} : {teleporter:t.to.teleporter})
                },
                carries:t.carries ?? 'alone', switchable:!!t.switchable, on:t.on ?? true, ...t.look ? {look:t.look} : {}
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
                    } else if (out.some(o => isCell(o.at) ? isCell(parsed.at) && key(...o.at) === key(...parsed.at) :
                        o.at.place === parsed.at.place)) {
                        console.warn(where, 'teleporter', parsed.id, 'left out: its cell (or place) has one');
                    } else {
                        out.push(parsed);
                    }
                }
            }
            return out;
        },
        
        /*  A map's teleporters (as parse gives them; on the map of id mapId, its cell (0, 0)
            at origin in the world, whose level bridges' cells are taken: see Bridges.index's
            at), for looking up: {byId, at}, each key -> a teleporter, {id, x, y, mapId,
            place, carries, switchable, on, to, look (or null)}: x and y where it is in the world (see
            GameMap.js, World), null, and not in at, while it waits for its place (see place);
            on, whether it's on now (a map in play keeps it: see Saving.mapToObj). One on a
            bridge's cell is left out, and one to a teleporter there's none of goes nowhere,
            with a warning. */
        index: (list, mapId, bridgeCells = new Map(), [ox, oy] = [0, 0]) => {
            const byId = new Map(), at = new Map();
            for (const t of list) {
                const cell = isCell(t.at) ? [t.at[0] + ox, t.at[1] + oy] : null;
                if (cell && bridgeCells.has(key(...cell))) {
                    console.warn('Map', mapId, 'teleporter', t.id, 'left out: its cell is a level bridge\'s');
                    continue;
                }
                const made = {
                    id:t.id, x:cell ? cell[0] : null, y:cell ? cell[1] : null, mapId,
                    place:cell ? null : t.at.place,
                    carries:t.carries, switchable:t.switchable, on:t.on, to:t.to, look:t.look ?? null
                };
                byId.set(t.id, made);
                if (made.x !== null) at.set(key(made.x, made.y), made);
            }
            for (const t of byId.values()) {
                const here = t.to.map === null || t.to.map === mapId;
                if (here && t.to.teleporter !== undefined && !byId.has(t.to.teleporter)) {
                    console.warn('Map', mapId, 'teleporter', t.id, 'goes nowhere: no teleporter', t.to.teleporter);
                }
            }
            return {byId, at};
        },
        
        /*  Puts teleporter t, waiting for its place (see index), on cell (x, y) of index
            ({byId, at}): false if a teleporter's there already. */
        place: (index, t, x, y) => {
            if (index.at.has(key(x, y))) return false;
            t.x = x;
            t.y = y;
            index.at.set(key(x, y), t);
            return true;
        },
        
        /*  Where teleporter t sends a piece, if that's on the map of id mapId (whose
            teleporters are index, its cell (0, 0) at origin in the world), {x, y} in the
            world, or null: a cell, another teleporter's (once it's there), or a place
            (placeOf(name): {x, y}, once picked, or null). */
        destOf: (t, index, mapId, placeOf, [ox, oy] = [0, 0]) => {
            const to = t.to,
                other = to.teleporter !== undefined ? index.byId.get(to.teleporter) : null;
            if (to.map !== null && to.map !== mapId) return null;
            if (to.at) return {x:to.at[0] + ox, y:to.at[1] + oy};
            if (to.place) return placeOf(to.place);
            return other && other.x !== null ? {x:other.x, y:other.y} : null;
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
