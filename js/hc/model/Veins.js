/*  Veins of ore (Maynard, 12-28; a module included in Game): each a line of VEIN_LEAST to
    VEIN_MOST cells through a map's rock, mostly crosswise to a tunnel it cuts. In the rock
    it's wall, of a solid whose material's an ore (environs.json5: "ore", how much of it, %,
    is metal); across the tunnel it's the floor, no higher, so it's in nobody's way; and
    where it runs out into a cavern it's a ridge along the floor, RIDGE m high in the middle,
    going down to the floor at its ends.
    
    With "in", a solid's id, they're in the mountains of that instead (Maynard, 12-29: the
    town's; ground too high and sheer to climb): each comes out at their foot, where a piece of
    yours can walk to it, and runs on in, all of it wall, as high as the mountain there (see
    inMountain). A wall of it broken is floor as low as what's next to it (see footOf), so it's
    mined as a tunnel.
    
    A map file's "veins", {count:[least, most], kinds:{solid:weight}, in}, says how many it has
    and of what; they're laid once, as it's made (see layVeins), by rolls of their own, so the
    rest of the map's as it was.
    
    Mined as any wall is, or dug as any floor (see Terrain.damageWall, Digging), an ore's
    debris is chunks of it. A wall of it broken is plain floor, and its floor runs out FLOOR
    steps below where the ground was laid (see floorSpent). What eats metal gnaws at it too
    (see gnaw, Devourers.js). */
(pkg => {
    'use strict';
    
    const {attrs:{pick}, hex, hexDist, isObj, rollBetween, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        
        VEIN_LEAST = 10, VEIN_MOST = 20, // how many cells one is
        APART = 10,         // how far from another a vein is, at least (hexes)
        CLEAR = 4,          // ...and from the start's cell
        TRIES = 400,        // how many cells are looked at for each, at most
        NARROW = 4.5,       // how far across a tunnel is, at most (world units)
        WIDE = 7,           // ...and a cavern, at least, for a ridge
        LONG = 9,           // how far a tunnel runs the other way, at least
        LOOK = 12,          // how far off its walls are looked for
        RIDGES = 0.3,       // how many of them are looked for in caverns
        RIDGE_LEAST = 6,    // how many cells of floor in a row are a ridge, at least
        RIDGE = 1,          // how high one is in the middle (m)
        TURN = 0.35,        // how far from straight across it runs (radians), and how far it wanders to the side (world units)
        WANDER = 0.9,
        FLOOR = 4,          // how far down its floor goes (steps: no more than a step up out of it)
        cellAt = (wx, wy) => (({x, y}) => [x, y])(hex.cellAtWorld(wx, wy)),
        RICH = 10,          // how much of an ore has to be metal for it to be gnawed at (%: not gold's)
        GNAWED = 1;         // how much of a wall's HP a bite of it takes (see gnaw)
    
    pkg.VEIN_MOST = VEIN_MOST;
    
    /*  A map file's "veins", v, made usable: {min, max, kinds}, or null without any; where names
        the map, to say what's wrong. */
    pkg.parseVeins = (v, where) => {
        if (v === undefined) return null;
        const [min, max] = Array.isArray(v?.count) ? v.count : [v?.count, v?.count];
        if (isObj(v) && Number.isInteger(min) && Number.isInteger(max) && min >= 0 && max >= min && isObj(v.kinds) && Object.keys(v.kinds).length &&
            Object.entries(v.kinds).every(([id, w]) => pkg.solids.get(id)?.material.ore > 0 && Number.isFinite(w) && w > 0) && (v.in === undefined || pkg.solids.get(v.in))) {
            return {min, max, kinds:{...v.kinds}, ...v.in ? {in:v.in} : {}};
        }
        console.warn(where, 'veins should be {count (a whole number, or [least, most]), kinds:{a solid that\'s an ore\'s id:weight}, in (a solid\'s id, if given)}');
        return null;
    };
    
    pkg.Veins = new JS.Module('Veins', {
        /*  Map m has just been made: its veins are laid (see above), as many as there's room
            for. Returns them: [{solid, cells:[[x, y]]}]. */
        layVeins: function(m) {
            const spec = m.def?.veins, out = [], {world} = this;
            if (!spec) return out;
            const rng = this.rngFor('veins'), attrs = m.tileGenerator?.attrs ?? {}, home = {x:m.origin[0], y:m.origin[1]},
                near = this.distanceField([home], 400, !!spec.in), floor = [...near.keys()].map(pkg.keyCell),
                // (Its own rock, and its plain floor, with nothing on it; not by a level bridge,
                // whose row the rock round it hides)
                isRock = (x, y) => {
                    const k = this.key(x, y), t = world.terrain.get(k);
                    return m.has(x, y) && this.isWallRecord(t) && t.solid === attrs.rockSolid && !world.nearBridges.has(k);
                },
                isPlain = (x, y) => {
                    const k = this.key(x, y), t = world.terrain.get(k);
                    return near.has(k) && m.has(x, y) && this.isOpen(x, y) && !world.fixtures.has(k) && !world.board.has(k) && !world.fixedCells.has(k) && !world.nearBridges.has(k) &&
                        !t?.solid && !t?.bed && Math.abs((t?.top ?? 0) - m.reliefAt(x, y)) <= 1 && !Object.keys(t?.mix ?? {}).length && hexDist({x, y}, home) >= CLEAR;
                },
                // (Of a mountain it runs in: see above)
                isMountain = (x, y) => {
                    const k = this.key(x, y), t = world.terrain.get(k);
                    return m.has(x, y) && t?.solid === spec.in && this.isGroundRecord(t) && !world.fixtures.has(k) && !world.fixedCells.has(k) && !world.nearBridges.has(k);
                },
                // The cells of a vein that comes out of the mountain at (x, y), or null: away
                // from the floor there that can be walked to
                into = (x, y) => {
                    const [wx, wy] = hex.center(x, y), feet = this.neighbors(x, y).filter(c => isFoot(...c)).map(c => hex.center(...c));
                    if (!feet.length) return null;
                    const angle = Math.atan2(...[1, 0].map(i => feet.reduce((sum, c) => sum + [wx, wy][i] - c[i], 0))) + TURN * (2 * rng() - 1),
                        length = rollBetween(VEIN_LEAST, VEIN_MOST, rng), phase = 2 * Math.PI * rng(), bend = WANDER * rng(),
                        cos = Math.cos(angle), sin = Math.sin(angle), cells = [[x, y]];
                    for (let d = 0.25; cells.length < length && d < 2 * VEIN_MOST; d += 0.25) {
                        const off = bend * (Math.sin(phase + d / 3) - Math.sin(phase)), c = cellAt(wx + d * cos - off * sin, wy + d * sin + off * cos),
                            end = cells.at(-1);
                        if (cells.some(q => q[0] === c[0] && q[1] === c[1])) continue;
                        if (!isMountain(...c) || hexDist({x:c[0], y:c[1]}, {x:end[0], y:end[1]}) !== 1) break;
                        cells.push(c);
                    }
                    return cells.length >= VEIN_LEAST ? cells : null;
                },
                // (Floor that can be walked to, with nothing in the way, and dry)
                isFoot = (x, y) => {
                    const k = this.key(x, y), t = world.terrain.get(k);
                    return near.has(k) && this.isOpen(x, y) && t?.solid !== spec.in && !t?.stream && !world.nearBridges.has(k) && hexDist({x, y}, home) >= CLEAR;
                },
                apart = cells => !out.some(v => v.cells.some(c => cells.some(q => hexDist({x:c[0], y:c[1]}, {x:q[0], y:q[1]}) < APART))),
                // (Where the mountains come down to it)
                edges = !spec.in ? [] : [...new Set(floor.filter(c => isFoot(...c)).flatMap(c => this.neighbors(...c)).filter(c => isMountain(...c))
                    .map(c => this.key(...c)))].map(pkg.keyCell),
                // How far it is from (wx, wy) the way angle to a wall, or LOOK
                run = (wx, wy, angle) => {
                    let d = 0;
                    while (d < LOOK && !this.isWall(...cellAt(wx + (d + 0.5) * Math.cos(angle), wy + (d + 0.5) * Math.sin(angle)))) d += 0.5;
                    return d;
                },
                // The cells of a vein through (x, y), or null if there can't be one: as ridge
                // says, across a tunnel, or a cavern
                through = (x, y, ridge) => {
                    const [wx, wy] = hex.center(x, y),
                        across = Array.from({length:12}, (_, i) => i * Math.PI / 12).map(a => [a, run(wx, wy, a) + run(wx, wy, a + Math.PI)]),
                        least = across.reduce((a, b) => b[1] < a[1] ? b : a), most = Math.max(...across.map(([, d]) => d));
                    if (ridge ? least[1] < WIDE : least[1] > NARROW || most < LONG) return null;
                    const angle = (ridge ? Math.PI * rng() : least[0]) + TURN * (2 * rng() - 1), length = rollBetween(VEIN_LEAST, VEIN_MOST, rng),
                        cos = Math.cos(angle), sin = Math.sin(angle), phase = 2 * Math.PI * rng(), bend = WANDER * rng(),
                        cells = [[x, y]], seen = new Set([this.key(x, y)]), before = Math.round(length * (0.3 + 0.4 * rng())),
                        grow = (way, n) => {
                            for (let d = 0.25; n > 0 && d < 2 * VEIN_MOST; d += 0.25) {
                                const off = bend * (Math.sin(phase + way * d / 3) - Math.sin(phase)),
                                    c = cellAt(wx + way * d * cos - off * sin, wy + way * d * sin + off * cos), k = this.key(...c);
                                if (seen.has(k)) continue;
                                const end = way > 0 ? cells.at(-1) : cells[0];
                                if (!(isRock(...c) || isPlain(...c)) || hexDist({x:c[0], y:c[1]}, {x:end[0], y:end[1]}) !== 1) break;
                                seen.add(k);
                                if (way > 0) cells.push(c); else cells.unshift(c);
                                n--;
                            }
                        };
                    grow(-1, before);
                    grow(1, length - cells.length);
                    grow(-1, length - cells.length);
                    const rock = cells.filter(c => isRock(...c)).length;
                    return cells.length >= VEIN_LEAST && (ridge ? cells.length - rock >= RIDGE_LEAST : rock >= cells.length / 2) ? cells : null;
                };
            for (let n = rollBetween(spec.min, spec.max, rng); n > 0 && floor.length; n--) {
                const solid = pick(spec.kinds, rng), wants = rng() < RIDGES;
                let cells = null;
                for (let i = 0; spec.in && i < TRIES && edges.length && !cells; i++) {
                    cells = into(...edges[Math.floor(rng() * edges.length)]);
                    if (cells && !apart(cells)) cells = null;
                }
                for (const ridge of spec.in ? [] : [wants, !wants]) {
                    for (let i = 0; i < TRIES && !cells; i++) {
                        const [x, y] = floor[Math.floor(rng() * floor.length)];
                        if (!isPlain(x, y) || out.some(v => v.cells.some(c => hexDist({x:c[0], y:c[1]}, {x, y}) < APART))) continue;
                        cells = through(x, y, ridge);
                        if (cells && !apart(cells)) cells = null;
                    }
                    if (cells) break;
                }
                if (!cells) continue;
                this.layVein(m, solid, cells, c => !!spec.in || isRock(...c));
                out.push({solid, cells});
            }
            if (out.length) world.changed();
            return out;
        },
        
        /** @private Lays a vein of solid on map m along cells ([[x, y]]: see layVeins), those that
            are rock (isRock) as wall, the rest as floor: each row of RIDGE_LEAST of those or more
            a ridge. */
        layVein: function(m, solid, cells, isRock) {
            const rock = cells.map(isRock);
            for (let i = 0; i < cells.length;) {
                let n = 1;
                while (!rock[i] && i + n < cells.length && !rock[i + n]) n++;
                for (let j = 0; j < n; j++) {
                    const [x, y] = cells[i + j], k = this.key(x, y), t = this.world.terrain.get(k),
                        up = rock[i] || n < RIDGE_LEAST ? 0 : Math.round(RIDGE * STEPS * Math.sin(Math.PI * (j + 0.5) / n));
                    this.world.terrain.set(k, rock[i] ? this.makeWall(x, y, solid, m) : this.makeTerrain(x, y, {...t ?? {}, solid, top:((t?.top ?? 0) + up) || null}));
                }
                i += n;
            }
        },
        
        /*  The ore terrain record t is of (its solid's material: see above), or null. */
        oreOf: function(t) {
            const material = t?.solid ? pkg.solids.get(t.solid)?.material : null;
            return material?.ore > 0 ? material : null;
        },
        
        /*  Whether wall t is a vein's in a mountain (see above): it's drawn only as high as the
            mountain is there (see View.heightOf). */
        inMountain: function(t) {return !!this.oreOf(t) && !!(this.mapAt(t.x, t.y) ?? this.gameMap).def?.veins?.in;},
        
        /*  How high the floor's left where a vein's wall in a mountain is broken, at (x, y), in
            steps: as the lowest ground next to it that can be walked on; as high as the
            mountain, if there's none. */
        footOf: function(x, y) {
            const tops = this.neighbors(x, y).filter(([nx, ny]) => !this.isWall(nx, ny) && !this.isHole(nx, ny) && this.climbableAt(nx, ny))
                .map(([nx, ny]) => this.terrainAt(nx, ny)?.top ?? 0);
            return tops.length ? Math.min(...tops) : (this.mapAt(x, y) ?? this.gameMap).reliefAt(x, y);
        },
        
        /*  Whether the floor of ore at (x, y), dug down to top, has none left (see above). */
        floorSpent: function(x, y, top) {return top <= (this.mapAt(x, y) ?? this.gameMap).reliefAt(x, y) - FLOOR;},
        
        /*  The cells of map m that are ore: [[x, y]]. (Found once, and those that still are
            kept: there's never more.) */
        oreCells: function(m) {
            const {terrain} = this.world;
            m._ore ??= [...m.own(terrain)].filter(t => this.oreOf(t)).map(({x, y}) => [x, y]);
            return m._ore = m._ore.filter(([x, y]) => this.oreOf(terrain.get(this.key(x, y))));
        },
        
        // ---- What eats it ----
        /*  Whether piece p would gnaw at a vein now: ore's among what it eats (see
            Devourers.eatsOf), and it hasn't left anything lately (p.sated, the turn it's hungry
            for more, saved: see Devourers.fed). */
        gnaws: function(p) {return !!this.eatsOf(p)?.of.includes(pkg.EATS_ORE) && !((p.sated ?? 0) > this.turn);},
        
        /*  Where piece p could stand to gnaw at a vein within n of it, on its map: the open
            cells next to one: [{x, y}]. */
        gnawedFrom: function(p, n) {
            const out = new Map();
            for (const [x, y] of this.oreCells(this.mapOf(p))) {
                if (this.cellDist(p, {x, y}) > n || this.oreOf(this.terrainAt(x, y)).ore < RICH) continue;
                for (const [nx, ny] of this.neighbors(x, y)) if (this.isOpen(nx, ny)) out.set(this.key(nx, ny), {x:nx, y:ny});
            }
            return [...out.values()];
        },
        
        /*  Piece p gnaws at a vein within its reach, a wall of it first, then a floor: GNAWED of its
            HP, and what metal there'd be in the chunks a pickaxe would have out of that (its
            material's ore %) is what it eats. (What it costs is the caller's to spend.)
            Returns whether it did. */
        gnaw: function(p) {
            const at = [...this.neighbors(p.x, p.y), [p.x, p.y]].map(([x, y]) => this.terrainAt(x, y))
                    .filter(t => this.oreOf(t)?.ore >= RICH && (this.isWallRecord(t) || this.inReach(p, t.x, t.y))),
                t = at.find(q => this.isWallRecord(q)) ?? at[0];
            if (!t) return false;
            const ore = this.oreOf(t), [{kind, perDamage}] = ore.debris;
            if (this.isWallRecord(t)) {
                this.rememberSeen(t.x, t.y);
                t.hp -= GNAWED;
                if (t.hp <= 0) this.openWall(t);
            } else {
                this.lowerFloor(t.x, t.y, GNAWED);
            }
            this.fx(p.x, p.y, myt.I18N.get('fx-ate'), '--miss', {follow:p.id});
            this.fed(p, GNAWED * 2 * perDamage * (pkg.items.get(kind)?.weight ?? 0) * ore.ore / 100);
            return true;
        }
    });
})(hc);
