/*  Level bridges: seamless portals between two places, on two maps or the same one (see
    the campaign design). A bridge is a straight row of cells of the level_bridge solid
    (it can't be broken, and nothing sees through it) along one of the hex axes, one of
    whose long sides is its portal face; its other side and its ends are wall. Its twin is
    a row as long along the same axis, its face the other way. The two faces are joined:
    a step (a sight line, a shot) from in front of one into its row comes out in front of
    the other, as if the two rows weren't there and the places met. There's no turning:
    the far side is this side moved by a fixed offset (see offset), so straight lines stay
    straight through it.
    
    A map file lists its bridges ("bridges"), each
        {"id", "from":[x, y], "dir", "length", "face", "to":{"map", "bridge"}}
    from: its first cell; dir: the way the row runs from there ("ne", "e", "se", "sw",
    "w", "nw"); length: how many cells; face: the way its portal faces, one of the two
    directions out of that side of the row (an "e" row's north face is "ne" or "nw"); to:
    its twin, the bridge of that id on the map of that id (this one, if not given). A twin
    on the same map is at least the bridgeMinSeparation rule's hexes from it (more than
    anyone can see, so nobody sees or reaches themselves through it). Or
        {"id", "at":{"place"}, "length", "face", "dir", "to":{"map", "place"}}
    at a place its map's tile generator picks and makes room for (see
    TileGenerator.parsePlaces: a row as long, its face that way, with a way in to it; until
    then it isn't there), joined to a twin on another map, which that map's generator puts
    at its place, its face the other way (so it's declared once, on one side: see
    incoming). Its length may be a range, [least, most], and its face left out: each game
    rolls them, the same for both sides (see resolve), the face one of the six a row can
    have. Its dir, which may be given with a face, is the way its row runs from its place
    (a face fits two: "se" is out of the south side of an "e" row and the east side of an
    "ne" row); if not given, it's the first of "ne", "e", "se" its face fits. A map's cells
    (from) are from its own cell (0, 0); in play, a bridge's are where they are in the world
    (see GameMap.js, World), every map's side by side, so one to another map is joined to its
    twin there (see join) and works as one on the same map does: the functions below take the
    world's bridges (see World.bridges).
    
    Hex rows are staggered, so the faces' edges meet half a cell apart: one edge at one
    end of each face has no partner, and is wall (so the end cells show 1 edge of the
    face, the rest 2). A tile generator that makes a bridge's place has rock in front of that
    edge, so it doesn't show; laid by hand, there may be open ground there. So a bridge at
    a place may be "whole":true (Maynard, 12-27: the town's cave mouth, which couldn't be
    gone into from its south-east): its twin's row is a cell longer, at that end, and every
    edge of its own face has a partner. The twin's has two without, one at each end (for the
    caverns' generator to put behind rock: see CavernsTileGenerator.placeBridge).
    
    Every map's ground goes by its own 0, and the two sides of a bridge are as high as each
    other by those, unless the bridge says otherwise: one at a place may have "lower":n
    (Maynard, 12-31: the cave across the town's chasm, which drops steeply to the Caverns), and
    all that's on the other map is really n meters lower than it says (or higher, below 0),
    for who's on this one: so that ground at 16.5 m over there, say, is level with this, at -6,
    with a lower of 22.5. What compares heights between two maps adds World.liftTo. */
(pkg => {
    'use strict';
    
    const {hex:{dirs:DIRS, center}, hexDist, isObj} = pkg,
        
        // The six directions by name, in the order of hex.dirs (pointy-top cells)
        DIR_NAMES = ['ne', 'e', 'se', 'sw', 'w', 'nw'],
        
        // The solid a bridge's row is made of (see environs.json5)
        BRIDGE_SOLID = 'level_bridge',
        
        isInt = Number.isInteger,
        isText = pkg.check.text,
        
        key = (x, y) => pkg.cellKey(x, y),
        
        // A bridge's id in the world: its map's and its own (see index)
        uidOf = (mapId, id) => (mapId ?? '') + '/' + id,
        
        /*  A bridge as a map file has it (see above), made usable ({id, from, dir, length,
            face, to:{map, bridge}}: map null for this one; or at a place, {id, place, length
            (or [least, most]), face (or null: any), to:{map, place}}), or the reason it isn't. */
        parseOne = b => {
            let why = '';
            if (isObj(b) && isObj(b.at)) {
                const isLength = v => isInt(v) && v >= 1,
                    range = Array.isArray(b.length) && b.length.length === 2 && b.length.every(isLength),
                    length = isLength(b.length) || range && b.length[0] <= b.length[1];
                if (!isText(b.id)) {
                    why = 'it needs an id';
                } else if (!isText(b.at.place) || !(b.face === undefined || DIR_NAMES.includes(b.face)) || !length) {
                    why = 'at a place, it needs at {"place"}, a length (1 or more, or [least, most]) and a face, ' +
                        'if any, one of ' + DIR_NAMES.join(', ');
                } else if (!isObj(b.to) || !isText(b.to.map) || !isText(b.to.place)) {
                    why = 'at a place, to must be {"map", "place"}, on another map';
                } else if (b.dir !== undefined && (!DIR_NAMES.includes(b.dir) || b.face === undefined ||
                    shape({id:'', from:[0, 0], dir:b.dir, length:1, face:b.face, to:{}}) === null)) {
                    why = 'at a place, its dir, if any, must be one of ' + DIR_NAMES.join(', ') +
                        ', with a face out of one of its long sides';
                } else if (b.lower !== undefined && !Number.isFinite(b.lower)) {
                    why = 'lower must be a number, meters';
                }
                return why || {
                    id:b.id, place:b.at.place, length:Array.isArray(b.length) ? [...b.length] : b.length,
                    face:b.face ?? null, ...b.dir ? {dir:b.dir} : {}, ...b.whole ? {whole:true} : {}, ...b.lower ? {lower:b.lower} : {},
                    to:{map:b.to.map, place:b.to.place}
                };
            }
            if (!isObj(b) || !isText(b.id)) {
                why = 'it needs an id';
            } else if (!Array.isArray(b.from) || b.from.length !== 2 || !b.from.every(isInt)) {
                why = 'from must be [x, y]';
            } else if (!DIR_NAMES.includes(b.dir) || !DIR_NAMES.includes(b.face)) {
                why = 'dir and face must each be one of ' + DIR_NAMES.join(', ');
            } else if (!isInt(b.length) || b.length < 1) {
                why = 'length must be a whole number, 1 or more';
            } else if (!isObj(b.to) || !isText(b.to.bridge) || !(b.to.map === undefined || isText(b.to.map))) {
                why = 'to must be {"map", "bridge"} (map optional)';
            } else if (shape({...b, to:{map:null, bridge:b.to.bridge}}) === null) {
                why = 'its face must be out of one of its long sides, not along it';
            }
            return why || {
                id:b.id, from:[...b.from], dir:b.dir, length:b.length, face:b.face,
                to:{map:b.to.map ?? null, bridge:b.to.bridge}
            };
        },
        
        /*  A bridge (as parse makes them) as the game uses it: {id, to, cells ([{x, y}],
            along its row from one end: its axis's way, dir 0 to 2 of hex.dirs), d (that
            dir's index), sign (1 if its face is out of the side at d + 1 and d + 2, else
            -1, the side at d - 1 and d - 2), face ([i, j]: those two dirs' indexes)}, or
            null if its face is along its row. */
        shape = b => {
            let d = DIR_NAMES.indexOf(b.dir),
                [x, y] = b.from;
            // (Along its axis's way, whichever end it was given from)
            if (d >= 3) {
                x += DIRS[d][0] * (b.length - 1);
                y += DIRS[d][1] * (b.length - 1);
                d -= 3;
            }
            const f = DIR_NAMES.indexOf(b.face),
                plus = [(d + 1) % 6, (d + 2) % 6],
                minus = [(d + 5) % 6, (d + 4) % 6],
                sign = plus.includes(f) ? 1 : minus.includes(f) ? -1 : 0,
                cells = [];
            for (let k = 0; k < b.length; k++) cells.push({x:x + DIRS[d][0] * k, y:y + DIRS[d][1] * k});
            return sign ? {id:b.id, to:b.to, cells, d, sign, face:sign > 0 ? plus : minus} : null;
        },
        
        /*  What moves from bridge b's side to its twin's (both as shape makes them): [dx,
            dy]. The two rows' places are taken by the other side's first cells in front of
            them: the one whose face is at d + 1 and d + 2 takes the cells in front of the
            other along d - 1 of them, and the other way round, so the offsets each way are
            opposite. (If the first of those is the longer (see whole, above), its extra cell
            is before the rest, so its cells take those along d - 2.) */
        offset = (b, twin) => {
            const [first, second] = b.sign > 0 ? [b, twin] : [twin, b],
                [ux, uy] = DIRS[(first.d + (first.cells.length > second.cells.length ? 4 : 5)) % 6],
                dx = second.cells[0].x + ux - first.cells[0].x,
                dy = second.cells[0].y + uy - first.cells[0].y;
            return b.sign > 0 ? [dx, dy] : [-dx, -dy];
        },
        
        /*  Bridge b at a place (as parse makes it), as rng rolls it for a game: its length,
            from its range if it's one; and with no face, one of the six faces a row can have:
            the way it runs (dir, its axis), and which side. Its dir is its face's (see dirFor)
            if it has one. */
        roll = (b, rng) => {
            const [least, most] = Array.isArray(b.length) ? b.length : [b.length, b.length],
                length = least + Math.floor(rng() * (most - least + 1));
            let {face, dir} = b;
            if (!face) {
                const d = Math.floor(rng() * 3);
                dir = DIR_NAMES[d];
                face = DIR_NAMES[rng() < 0.5 ? d + 1 : (d + 5) % 6];
            }
            return {...b, length, face, dir:dir ?? pkg.bridges.dirFor(face)};
        },
        
        /*  How many rows (x, y) is out from bridge b's row, towards its face: 0 in the row,
            1 in front of it, below 0 behind it. */
        acrossOf = (b, x, y) => {
            const {x:x0, y:y0} = b.cells[0];
            return b.sign * (b.d === 0 ? x + y - x0 - y0 : b.d === 1 ? y - y0 : x0 - x);
        },
        
        /*  How far along bridge b's row (in cells, from its first) the point (wx, wy) is (in
            the world's units: see hex.center). */
        alongOf = (b, wx, wy) => {
            const [x0, y0] = center(b.cells[0].x, b.cells[0].y),
                [ux, uy] = center(...DIRS[b.d]);
            return (wx - x0) * ux + (wy - y0) * uy;
        },
        
        /*  The straight way from cell a, in front of bridge b, to cell t, in front of its
            twin, through b's face, if there is one (the line between them crosses the face
            within the row): {dist, to (where t is, as seen from a's side: {x, y}), bridge
            (b)}; else null. Along it, the cells at or behind b's row (as seen from a's side)
            are the twin's side's, moved by b.move (see lineCell). One way only: see route.
            @private */
        routeOneWay = (b, a, t) => {
            const [mx, my] = b.move,
                ax = a.x + mx,
                ay = a.y + my,
                // (Where a is, as seen from the twin's side: in or behind its row, if a is in
                // front of b)
                acrossA = acrossOf(b.twin, ax, ay),
                acrossT = acrossOf(b.twin, t.x, t.y);
            let out = null;
            if (acrossA <= 0 && acrossT >= 1) {
                const [px, py] = center(ax, ay),
                    [qx, qy] = center(t.x, t.y),
                    f = (0.5 - acrossA) / (acrossT - acrossA),
                    along = alongOf(b.twin, px + f * (qx - px), py + f * (qy - py));
                // (Not one that only grazes the end of the face, at its corner)
                if (along > -0.5 && along < b.twin.cells.length - 0.5) {
                    out = {dist:hexDist({x:ax, y:ay}, t), to:{x:t.x - mx, y:t.y - my}, bridge:b};
                }
            }
            return out;
        },
        
        /*  routeOneWay, if the way back from t to a, through b's twin, goes through too: the
            faces are staggered half a cell (see offset), so near a face's ends a line may
            cross it within the row one way but not the other. Both, so a way through, and
            how far it is, is the same either way (a link's length, sight, a shot). */
        route = (b, a, t) => {
            const out = routeOneWay(b, a, t);
            return out && routeOneWay(b.twin, t, a) ? out : null;
        },
        
        // The bridges of the world's (bridges: see World.bridges) on cell a's map: only they
        // can be gone, or seen, through from there
        near = (bridges, a) => bridges.bySlot[Math.round(a.x / pkg.cfg.MAP_SPACING)] ?? [],
        
        // How far it would be from cell a to cell t through bridge b, if there's a way (see route)
        distVia = (b, a, t) => hexDist({x:a.x + b.move[0], y:a.y + b.move[1]}, t),
        
        /*  Why bridge b and its twin (on the same map, shape's) don't make a pair: '' if
            they do. minSeparation: the bridgeMinSeparation rule's. */
        pairProblem = (b, twin, minSeparation) => {
            let why = '';
            if (!twin) {
                why = 'its twin ' + b.to.bridge + ' isn\'t there';
            } else if (twin.to.bridge !== b.id) {
                why = 'its twin ' + twin.id + ' has another twin, ' + twin.to.bridge;
            } else if (twin.d !== b.d || twin.cells.length !== b.cells.length) {
                why = 'its twin ' + twin.id + ' isn\'t as long along the same axis';
            } else if (twin.sign === b.sign) {
                why = 'its twin ' + twin.id + ' faces the same way';
            } else if (Math.min(...b.cells.flatMap(c => twin.cells.map(t => hexDist(c, t)))) < minSeparation) {
                why = 'its twin ' + twin.id + ' is nearer than ' + minSeparation + ' hexes (bridgeMinSeparation)';
            }
            return why;
        };
    
    pkg.bridges = {
        DIR_NAMES,
        
        /*  The cells in front of bridge b (as shape makes it) with an edge through its face, in a
            row beside it: [{x, y}], but the one whose edges are all without a partner (see
            above), and, if it's longer than its opening (its twin's whole), the one at its other
            end; whole, it has none such. With something in the way on each, nothing goes
            through it. */
        frontOf: (b, {whole = false, longer = false} = {}) => {
            const last = b.cells.length - 1,
                ends = b.sign > 0 ? [[b.cells[last], b.d + 1], [b.cells[0], b.d + 2]] : [[b.cells[0], b.d + 4], [b.cells[last], b.d + 5]],
                next = (c, e) => key(c.x + DIRS[e % 6][0], c.y + DIRS[e % 6][1]),
                dead = ends.slice(0, whole ? 0 : longer ? 2 : 1).map(([c, e]) => next(c, e));
            return [...new Set(b.cells.flatMap(c => b.face.map(e => next(c, e))))].filter(k => !dead.includes(k))
                .map(k => pkg.keyCell(k)).map(([x, y]) => ({x, y}));
        },
        
        /*  The way (an index into hex.dirs) what stands in front of bridge b, across the way to
            it, faces, for what's drawn along the wall it's in, as a door is (see
            FixtureKinds.js, orientable): along b's row, its front away from it. */
        facingOf: b => (b.sign > 0 ? b.d + 1 : b.d + 4) % 6,
        BRIDGE_SOLID,
        
        /*  A map file's "bridges" (see above), made usable: those that can be, each bad one
            left out with a warning saying where (where) and why. */
        parse: (list, where) => {
            const out = [];
            if (list !== undefined && !Array.isArray(list)) {
                console.warn(where, 'bridges should be a list');
            } else {
                for (const b of list ?? []) {
                    const parsed = parseOne(b);
                    if (typeof parsed === 'string') {
                        console.warn(where, 'bridge', b?.id ?? '?', 'left out:', parsed);
                    } else if (out.some(o => o.id === parsed.id)) {
                        console.warn(where, 'bridge', parsed.id, 'left out: its id is taken');
                    } else {
                        out.push(parsed);
                    }
                }
            }
            return out;
        },
        
        shape,
        offset,
        near,
        route,
        acrossOf,
        alongOf,
        
        /*  The ways a row can run for a face that way (DIR_NAMES), the first of the two
            axes that have it as one of a long side's directions: a dir name. */
        dirFor: face => DIR_NAMES.slice(0, 3).find(dir => shape({id:'', from:[0, 0], dir, length:1, face, to:{}})),
        
        /*  The direction opposite dir name's (a twin's face to a bridge's). */
        opposite: dir => DIR_NAMES[(DIR_NAMES.indexOf(dir) + 3) % 6],
        
        /*  The bridges others link to on map mapId, from defs (id -> map, as Maps.js has
            them, rolled for the game: see resolve): for each bridge at a place to a place on
            it (see above), its twin there, {id (the other map's id and its id, "map:id"),
            place, length (one more if the other's whole: longer, then), face (the other
            way), dir (the same, if it has one), lower (the other way), to:{map, bridge}}. */
        incoming: (defs, mapId) => Object.values(defs).flatMap(d => (d?.bridges ?? [])
            .filter(b => b.place && b.to.map === mapId && d.id !== mapId)
            .map(b => ({
                id:d.id + ':' + b.id, place:b.to.place, length:b.length + (b.whole ? 1 : 0), ...b.whole ? {longer:true} : {},
                face:pkg.bridges.opposite(b.face),
                ...b.dir ? {dir:b.dir} : {}, ...b.lower ? {lower:-b.lower} : {}, to:{map:d.id, bridge:b.id}
            }))),
        
        /*  Map def (as Maps.js has it) with its bridges at places rolled for the game whose
            seed is seed (see roll): each from the seed, its map's id and its own, so it comes
            out the same for its twin (see incoming), and in a game saved and loaded. The def
            itself if none needs rolling. */
        resolve: (def, seed) => {
            const rolls = b => b.place && (Array.isArray(b.length) || !b.face);
            return def?.bridges?.some(rolls) ? {
                ...def, bridges:def.bridges.map(b => rolls(b) ?
                    roll(b, pkg.makeRng(pkg.hashString(seed + '|bridge|' + def.id + '/' + b.id))) : b)
            } : def;
        },
        
        /*  Puts bridge b, waiting for its place (as parse or incoming makes it), at from
            (its first cell, [x, y], in the world), running dir, in index (see index): false
            if one of its cells has a bridge already. */
        place: (index, b, from, dir) => {
            const s = shape({...b, from, dir, to:{map:b.to.map, bridge:b.to.bridge ?? null}});
            if (!s || s.cells.some(c => index.at.has(key(c.x, c.y)))) return false;
            const made = {...s, to:b.to, ...b.lower ? {lower:b.lower} : {}, twin:null, move:null, mapId:index.mapId, uid:uidOf(index.mapId, b.id)};
            index.byId.set(b.id, made);
            index.waiting = index.waiting.filter(w => w !== b);
            s.cells.forEach((c, k) => index.at.set(key(c.x, c.y), {bridge:made, k}));
            return true;
        },
        
        /*  Joins bridge b to its twin on another map (both put, as shape makes them, in the
            world: see place), each to the other: twin, and move, the offset to the other's
            side (see offset). */
        join: (b, twin) => {
            b.twin = twin;
            b.move = offset(b, twin);
            twin.twin = b;
            twin.move = offset(twin, b);
        },
        
        /*  The best way from cell a to cell b in the world, whose bridges are bridges (see
            World.bridges): {dist, to, bridge}, straight (to: b; bridge: null), or through a
            joined bridge's face (see route) if that's nearer. */
        bestRoute: (bridges, a, b) => {
            let best = {dist:hexDist(a, b), to:b, bridge:null};
            for (const x of near(bridges, a)) {
                if (x.twin && distVia(x, a, b) < best.dist) best = route(x, a, b) ?? best;
            }
            return best;
        },
        
        /*  The i-th cell (from 0 at a) along way r (see bestRoute) from cell a, into out ([x,
            y]), on nudge's side of an edge it runs along (see hex.lineCellInto): past a
            bridge's face, on the twin's side. */
        lineCell: (r, a, i, nudge, out) => {
            pkg.hex.lineCellInto(a, r.to, r.dist, i, nudge, out);
            if (r.bridge && acrossOf(r.bridge, out[0], out[1]) <= 0) {
                out[0] += r.bridge.move[0];
                out[1] += r.bridge.move[1];
            }
            return out;
        },
        
        /*  The cells within r of cell a through the joined bridges of the world, whose
            bridges are bridges (see World.bridges; on their twins' sides, past their
            faces): [{x, y, way}], way the way there (see route). Those it's as near straight
            to aren't. */
        cellsVia: (bridges, a, r) => {
            const out = [];
            for (const b of near(bridges, a)) {
                // (Not one out of reach)
                if (!b.twin || acrossOf(b, a.x, a.y) < 1 || acrossOf(b, a.x, a.y) > r ||
                    hexDist(a, b.cells[0]) > r + b.cells.length) continue;
                for (const v of pkg.hex.disk(a.x, a.y, r)) {
                    if (acrossOf(b, v.x, v.y) <= 0) {
                        const t = {x:v.x + b.move[0], y:v.y + b.move[1]},
                            way = route(b, a, t);
                        if (way && way.dist <= r && way.dist < hexDist(a, t)) out.push({...t, way});
                    }
                }
            }
            return out;
        },
        
        /*  The bridges of a map in play: list, the bridges (as parse makes them) of the map
            with id mapId (null for none), with its rules, its cell (0, 0) at origin in the
            world: {mapId, byId (id -> bridge, as shape makes them, its cells where they are
            in the world, with twin, the twin if it's on this map and they make a pair, and
            move, the offset to its side: see offset; mapId; and uid, "map/id", its id in
            the world: see World.bridges), at (key -> {bridge, k}: its cells), waiting
            (those at places, till they're picked: see place)}. A bridge on a cell another
            has is left out, and so is a pair on this map that doesn't make one (see
            pairProblem), with a warning. A bridge whose twin is on another map is joined to
            it once that's in play (see join). */
        index: (list, mapId, rules, [ox, oy] = [0, 0]) => {
            const byId = new Map(),
                at = new Map(),
                // (Those at places, waiting for them: see place)
                waiting = list.filter(b => b.place),
                where = 'Map ' + (mapId ?? '(none)');
            for (const b of list.filter(b => !b.place)) {
                const s = shape({...b, from:[b.from[0] + ox, b.from[1] + oy]});
                if (s.cells.some(c => at.has(key(c.x, c.y)))) {
                    console.warn(where, 'bridge', b.id, 'left out: it overlaps another');
                } else {
                    byId.set(b.id, {...s, twin:null, move:null, mapId, uid:uidOf(mapId, b.id)});
                    s.cells.forEach((c, k) => at.set(key(c.x, c.y), {bridge:byId.get(b.id), k}));
                }
            }
            for (const b of byId.values()) {
                if (b.to.map === null || b.to.map === mapId) {
                    const twin = byId.get(b.to.bridge),
                        why = pairProblem(b, twin, rules.bridgeMinSeparation);
                    if (why) {
                        console.warn(where, 'bridge', b.id, 'isn\'t joined:', why);
                    } else {
                        b.twin = twin;
                        b.move = offset(b, twin);
                    }
                }
            }
            return {mapId, byId, at, waiting};
        },
        
        /*  How far it is from cell a to cell b (each {x, y}) in the world, whose bridges are
            bridges (see World.bridges): straight, or through a joined bridge's face, whichever is
            nearer. (Through a face, only the straight way through it both ways (see route):
            a few steps through near its ends and round the twin's end don't count, so it's
            the same either way, and a link's in range only if there's a line along it.) */
        dist: (bridges, a, b) => {
            let d = hexDist(a, b);
            for (const x of near(bridges, a)) {
                if (x.twin && distVia(x, a, b) < d && route(x, a, b)) d = distVia(x, a, b);
            }
            return d;
        },
        
        /*  The place a step from (x, y) by (dx, dy) in the world, whose bridges are bridges
            (see World.bridges), comes out at, if it goes into a bridge's row through its
            face: {bridge (the bridge it went into), twin, x, y}, where (x, y) is on the
            twin's side. Or null: it doesn't go through a joined bridge's face (or through
            the edge at one end of a face that has no partner, which is wall). */
        cross: (bridges, x, y, dx, dy) => {
            const b = bridges?.at.get(key(x + dx, y + dy))?.bridge;
            let out = null;
            if (b?.twin) {
                const back = DIRS.findIndex(([ex, ey]) => ex === -dx && ey === -dy),
                    [mx, my] = b.move;
                // (From in front of its face, and through an edge with a partner: the cell it
                // comes from, moved to the twin's side, is in the twin's row.)
                if (b.face.includes(back) && b.twin.cells.some(c => c.x === x + mx && c.y === y + my)) {
                    out = {bridge:b, twin:b.twin, x:x + dx + mx, y:y + dy + my};
                }
            }
            return out;
        }
    };
})(hc);
