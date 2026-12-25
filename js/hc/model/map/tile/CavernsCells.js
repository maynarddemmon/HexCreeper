/*  The caverns' cells: doors and the regions they close off, what each cell is made of
    (rock, floor, surfaces, pools, features and fixtures), and the relief its ground
    rises and falls by (a module the caverns tile generator includes: see
    CavernsTileGenerator.js). */
(pkg => {
    'use strict';
    
    const {
            attrs:{pick}, hex, hexDist,
            FIXTURE_HEAL, FIXTURE_HARM, FIXTURE_FEATURE, ITEM_GOLD,
            TERRAIN_STEPS_PER_METER:STEPS, clamp, rollBetween, Parts,
            cavernsKit:{DEADLY_APART, isLiquid, POOL_GRADE, VALLEY}
        } = pkg,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        
        {sin, cos, atan2, hypot, floor, max} = Math,
        
        // The most a roll of a fluid's immersion does, from which it's deadly to go into (see
        // isDeadly): up to ten rolls a turn, in over its head
        DEADLY_HARM = 8,
        LAKE_CLEAR = 3,          // how far from a lake what knocks things back is kept, cells (see canStrikeFrom)
        BY_THE_WAY = 20,         // the % chance of a crystal where it could strike at who's on a way (see canStrikeFrom)
        mostOf = hurts => Object.values(hurts).reduce((n, v) => n + pkg.Damage.amountOf(v).max, 0),
        BASIN_LIQUID = 50,       // the least liquid (mm) a patch of a surface has to be a pool in a basin (see basinTop)
        DOOR_SETBACK = 6,        // how far past a cavern's edge a doorway is, in steps along the tunnel's path (MAX_STEP each)
        DOOR_WALL_MAX = 8,       // the most cells of wall either side of a door
        // Relief (see reliefAt): how far a site's level reaches (of the spacing), how close
        // to the start and the places found open ground is level and over how many cells
        // more it rises to its height, and how far apart the undulations are (cells)
        RELIEF_REACH = 1.25,
        RELIEF_FLAT = 2,
        RELIEF_FADE = 5,
        STEEP = 2, FADE_EACH = 3.5, // (and from a layout, where the caves go up and down more than STEEP m, this for each: see levelSpots)
        ROUGH_SCALE = 4;
    
    pkg.CavernsCells = new JS.Module('CavernsCells', {
        // ---- Doors ----
        
        /*  The doorway where tunnel tk leaves the cavern at site end (its key), if it has one,
            or null: {door, facing, subtype, walls}. At doorChance (not where the cavern's a
            junction, a join, or the tunnel has a stream), a little way (DOOR_SETBACK) past
            the cavern's edge along the tunnel's path, a straight wall across it, along
            whichever of the grid's three lines is most nearly across the path, out to the
            tunnel's edges either side (walls: the keys of its cells), with a door (of
            subtype, at cell key door) in the middle, on the path, its back toward the
            cavern. None if that wouldn't shut the tunnel there, or could be gone round:
            if any of it is by the start, or in or next to anything else open (a cavern, or
            another tunnel, dead end or cavern loop), or the door wouldn't have open tunnel
            both in front of it and behind it. Worked out once each. */
        doorway: function(tk, end) {
            const key = tk + '>' + end;
            let retval = this.doorways.get(key);
            if (retval === undefined) {
                retval = null;
                const a = this.attrs,
                    rng = this.game.rngFor('cave-door', key),
                    [i, j] = end.split(',').map(Number),
                    other = tk.split('|').find(k => k !== end).split(',').map(Number),
                    s = this.site(i, j);
                if (a.doorChance > 0 && rng() * 100 < a.doorChance && !s.junction && !this.isJoined([i, j], other) &&
                    !this.isWetTunnel(tk)) {
                    const subtype = pick(a.doorTable, rng),
                        t = this.tunnel(tk),
                        cavern = this.cavern(i, j),
                        cellKey = (x, y) => {
                            const c = hex.cellAtWorld(x, y);
                            return c.x + ',' + c.y;
                        },
                        path = tk.split('|')[0] === end ? t.path : [...t.path].reverse(),
                        out = path.findIndex(q => !cavern.has(cellKey(q.x, q.y))),
                        n = Math.min(path.length - 1, out + DOOR_SETBACK);
                    if (subtype !== undefined && out > 0 && n > out) {
                        const at = path[n],
                            prev = path[n - 1],
                            heading = atan2(at.y - prev.y, at.x - prev.x),
                            door = hex.cellAtWorld(at.x, at.y),
                            dirWorld = d => {
                                const [x, y] = hex.center(...hex.dirs[d % 6]),
                                    [x0, y0] = hex.center(0, 0);
                                return [x - x0, y - y0];
                            },
                            // The line most nearly across the path.
                            across = [0, 1, 2].reduce((best, d) => {
                                const [x, y] = dirWorld(d),
                                    cosine = Math.abs(cos(heading) * x + sin(heading) * y) / hypot(x, y);
                                return cosine < best.cosine ? {d, cosine} : best;
                            }, {d:0, cosine:Infinity}).d,
                            walls = new Set(),
                            beyond = [];
                        for (const sign of [1, -1]) {
                            let [x, y] = [door.x, door.y];
                            for (let m = 0; m <= DOOR_WALL_MAX; m++) {
                                const [dx, dy] = hex.dirs[sign > 0 ? across : across + 3];
                                x += dx;
                                y += dy;
                                if (m < DOOR_WALL_MAX && t.cells.has(x + ',' + y)) {
                                    walls.add(x + ',' + y);
                                } else {
                                    beyond.push(x + ',' + y);
                                    m = DOOR_WALL_MAX;
                                }
                            }
                        }
                        // Facing either way along the wall (sides across and across + 3), the
                        // one whose back is toward the cavern.
                        const facings = [(across + 4) % 6, (across + 1) % 6],
                            [dcx, dcy] = hex.center(door.x, door.y),
                            backOf = f => {
                                const [x1, y1] = dirWorld(f + 3),
                                    [x2, y2] = dirWorld(f + 4);
                                return (x1 + x2) * (s.wx - dcx) + (y1 + y2) * (s.wy - dcy);
                            },
                            facing = backOf(facings[0]) > backOf(facings[1]) ? facings[0] : facings[1],
                            doorKey = door.x + ',' + door.y,
                            // What else is open round it (anything that could get round it)
                            near = this.around(...this.siteOf(door.x, door.y)),
                            elsewhere = k => near.caverns.some(c => c.has(k)) || near.tunnels.some(u => u !== t && u.cells.has(k)),
                            neighborOpen = sides => sides.some(d => {
                                const [dx, dy] = hex.dirs[(facing + d) % 6],
                                    k = (door.x + dx) + ',' + (door.y + dy);
                                return !walls.has(k) && (t.cells.has(k) || cavern.has(k));
                            }),
                            // Where its path goes through the wall or the door: only once, at
                            // the door (a tunnel that winds back on itself could run into the
                            // wall again further on, with no door there, and be shut)
                            through = path.map((q, m) => {
                                const k = cellKey(q.x, q.y);
                                return walls.has(k) || k === doorKey ? m : -1;
                            }).filter(m => m >= 0),
                            once = through.includes(n) && through.at(-1) - through[0] === through.length - 1,
                            ok = once && t.cells.has(doorKey) && [doorKey, ...walls, ...beyond].every(k => {
                                const [x, y] = k.split(',').map(Number);
                                return !elsewhere(k) && hexDist({x, y}, {x:0, y:0}) > 1;
                            }) && neighborOpen([0, 1]) && neighborOpen([3, 4]);
                        if (ok) retval = {door:doorKey, facing, subtype, walls};
                    }
                }
                this.doorways.set(key, retval);
            }
            return retval;
        },
        
        // The caverns and tunnels (dead ends' shapes and cavern loops too) that may reach block (bi,
        // bj): {caverns, tunnels, doorWalls, doors}, the keys of their cells (and the
        // tunnels' spines), of the walls of the doorways there (see doorway), and its doors
        // (door cell key -> doorway). Sites more than siteReach apart on the lattice are too
        // far for theirs to.
        near: function(bi, bj) {
            const c = this.blocks.center(bi, bj),
                center = this.siteOf(c.x, c.y),
                {tunnelKeys, caverns, tunnels} = this.around(...center),
                doorways = [...tunnelKeys].flatMap(tk => tk.split('|').map(end => this.doorway(tk, end))).filter(Boolean);
            return {
                caverns,
                tunnels,
                doorWalls:new Set(doorways.flatMap(d => [...d.walls])),
                doors:new Map(doorways.map(d => [d.door, d]))
            };
        },
        
        /*  What's within siteReach of site (i, j) on the lattice (see near): {sites ([i, j]),
            tunnelKeys (of the tunnels between them), caverns (the keys of their cells),
            tunnels (theirs, with dead ends' shapes and cavern loops)}. */
        around: function(i, j) {
            const sites = hex.disk(i, j, this.siteReach).map(q => [q.x, q.y]),
                inRange = new Set(sites.map(q => q.join())),
                tunnelKeys = new Set();
            for (const q of sites) {
                for (const [di, dj] of hex.dirs) {
                    const n = [q[0] + di, q[1] + dj];
                    if (inRange.has(n.join()) && this.hasTunnel(q, n)) {
                        tunnelKeys.add(pkg.CavernsTileGenerator.tunnelKey(q.join(), n.join()));
                    }
                }
            }
            return {
                sites,
                tunnelKeys,
                caverns:sites.map(q => this.cavern(...q)),
                tunnels:[
                    ...[...tunnelKeys].map(tk => this.tunnel(tk)),
                    ...sites.flatMap(q => [this.deadEndShape(...q), this.cavernLoop(...q)]).filter(Boolean)
                ]
            };
        },
        
        /*  The cavern or tunnel cell (x, y) is in, as the seed makes them: {kind:'cavern' or
            'tunnel', id (one for each cavern and tunnel, dead end shapes and loops counting
            as tunnels), cells (the keys of its cells: those that are its, see below), size
            (how many), start (whether you start in it, or it runs into where you do)}, or
            null if it's in neither. For spawn generators (see CavernsSpawnGenerator).
            
            Where caverns and tunnels overlap (a tunnel running into a cavern, tunnels
            meeting), a cell is the one region's, whichever cell it's asked about from: a
            cavern's first, then the tunnel whose id comes first (see regionIdAt), so going
            back into a tunnel never counts as going into another, and spawns no band. */
        regionAt: function(x, y) {
            const id = this.regionIdAt(x, y);
            let retval = null;
            if (id) {
                retval = this.regions.get(id);
                if (!retval) {
                    const {kind, cells} = this.regionsAround(x, y).find(r => r.id === id),
                        own = new Set([...cells].filter(c => this.regionIdAt(...c.split(',').map(Number)) === id));
                    retval = {kind, id, cells:own, size:own.size, start:cells.has('0,0')};
                    this.regions.set(id, retval);
                }
            }
            return retval;
        },
        
        /*  The id of the region (see regionAt) cell (x, y) is in, or null: of those it's in,
            a cavern's first, then the one whose id comes first. */
        regionIdAt: function(x, y) {
            const k = x + ',' + y,
                ids = this.regionsAround(x, y).filter(r => r.cells.has(k))
                    .map(r => (r.kind === 'cavern' ? '0 ' : '1 ') + r.id).sort();
            return ids.length ? ids[0].slice(2) : null;
        },
        
        /*  The caverns and tunnels near cell (x, y) (of the sites within siteReach of its
            site), each {kind, id, cells}: all their cells, as the seed makes them. */
        regionsAround: function(x, y) {
            const sites = hex.disk(...this.siteOf(x, y), this.siteReach).map(q => [q.x, q.y]),
                inRange = new Set(sites.map(q => q.join())),
                out = [];
            for (const q of sites) {
                const keys = this.cavern(...q);
                if (keys.size) out.push({kind:'cavern', id:'cavern ' + q.join(), cells:keys});
                for (const [di, dj] of hex.dirs) {
                    const n = [q[0] + di, q[1] + dj];
                    if (inRange.has(n.join()) && this.hasTunnel(q, n)) {
                        const tk = pkg.CavernsTileGenerator.tunnelKey(q.join(), n.join());
                        // (Each tunnel once: from the site its key starts with)
                        if (tk.startsWith(q.join() + '|')) {
                            out.push({kind:'tunnel', id:'tunnel ' + tk, cells:this.tunnel(tk).cells});
                        }
                    }
                }
                for (const [name, t] of [['dead end', this.deadEndShape(...q)], ['loop', this.cavernLoop(...q)]]) {
                    if (t) out.push({kind:'tunnel', id:name + ' ' + q.join(), cells:t.cells});
                }
            }
            return out;
        },
        
        /*  Makes the terrain of the cells of region (from regionAt), and those round them, if
            they're not made yet: so what's open there is known, as before spawning there. */
        makeRegion: function(region) {
            for (const k of region.cells) {
                this.makeBlock(...this.blocks.of(...k.split(',').map(Number)));
            }
        },
        
        // ---- Making cells ----
        
        // What cell (x, y) is, given what's near it (see near): {open, cavern, clear,
        // rubble, water}. Open cells are in a cavern or a tunnel, but not a doorway's wall;
        // clear ones (the tunnels' spines, and the start cell and its neighbors) are kept
        // free of stalagmites and holes; rubble is where a tunnel without a stream has
        // collapsed, outside the caverns; water is a stream's bed or pool there (see bedOf),
        // or null.
        cellOf: function(x, y, near) {
            const k = x + ',' + y,
                cavern = near.caverns.some(keys => keys.has(k)),
                open = cavern || near.tunnels.some(t => t.cells.has(k)),
                start = hexDist({x, y}, {x:0, y:0}) <= 1,
                // (By the start too, if a stream has to run through it: see layStream)
                water = open ? this.water.get(k) ?? null : null;
            return {
                open:open && !near.doorWalls.has(k),
                cavern,
                rubble:!cavern && !water && near.tunnels.some(t => t.plug?.has(k) && !this.isWetTunnel(t.tk)),
                clear:start || near.tunnels.some(t => t.spine.has(k)) || !!this.ramps?.has(k),
                water
            };
        },
        
        // Whether cell (x, y) can have a stalagmite or hole: it's in a cavern,
        // not kept clear, and dry, and not a stream's bank (see isBank), nor a perch (see CavernsPerches.js).
        isCavernFloor: function(x, y, near) {
            const c = this.cellOf(x, y, near);
            return c.cavern && !c.clear && !c.water && !this.isBank(x, y) && !this.perchAt(x + ',' + y);
        },
        
        // Whether cell (x, y) is a stream's bank (within a world unit of its bed: see
        // bedOf), where no hole or patch is, so the stream stays in its bed.
        isBank: function(x, y) {return (this.valley.get(x + ',' + y)?.[1] ?? Infinity) <= 1;},
        
        // What the seed puts on cavern floor cell (x, y) by itself: {fixture:subtype} (a
        // stalagmite), {holes:[cell keys], subtype} (a clump of holes starting
        // there: it and 0 to 2 of its neighbors), or null.
        featureOf: function(x, y) {
            const a = this.attrs,
                rng = this.game.rngFor('cave-feature', x + ',' + y),
                roll = rng() * 1000;
            let retval = null;
            if (roll < a.stalagmiteFrequency) {
                retval = {fixture:a.stalagmiteFixture};
            } else if (roll < a.stalagmiteFrequency + a.holeFrequency) {
                const subtype = pick(a.holeTable, rng),
                    holes = [x + ',' + y];
                for (let n = floor(rng() * 3); n > 0; n--) {
                    const [dx, dy] = hex.dirs[floor(rng() * 6)];
                    holes.push((x + dx) + ',' + (y + dy));
                }
                if (subtype !== undefined) retval = {holes, subtype};
            }
            return retval;
        },
        
        // The patch of a surface the seed starts at cell (x, y), {subtype, radius}, or
        // null. Worked out once each.
        surfacePatchAt: function(x, y) {
            const k = x + ',' + y;
            let retval = this.surfacePatches.get(k);
            if (retval === undefined) {
                const a = this.attrs,
                    rng = this.game.rngFor('cave-floor', k),
                    subtype = rng() * 1000 < a.surfaceFrequency ? pick(a.surfaceTable, rng) : undefined,
                    min = Math.min(a.surfaceSizeMin, a.surfaceSizeMax);
                retval = subtype === undefined ? null :
                    {subtype, radius:min + floor(rng() * (Math.max(a.surfaceSizeMin, a.surfaceSizeMax) - min + 1))};
                this.surfacePatches.set(k, retval);
            }
            return retval;
        },
        
        // The surface cell (x, y) is in a patch of (the nearest patch's), or undefined.
        patchSurfaceAt: function(x, y) {return this.patchAt(x, y)?.subtype;},
        
        // The patch cell (x, y) is in (the nearest: see surfacePatchAt), {subtype, radius, x,
        // y (where it starts)}, or null.
        patchAt: function(x, y) {
            let best = null, bestD = Infinity;
            for (const c of hex.disk(x, y, Math.max(this.attrs.surfaceSizeMin, this.attrs.surfaceSizeMax))) {
                const patch = this.surfacePatchAt(c.x, c.y),
                    d = hexDist(c, {x, y});
                if (patch && d <= patch.radius && d < bestD) {
                    best = {...patch, x:c.x, y:c.y};
                    bestD = d;
                }
            }
            return best;
        },
        
        // Whether surface mix (its id, or {part:mL}) has a fluid that's deadly to go into: one
        // that hurts what's in it and can't be swum (lava), or hurts it so much that swimming's no
        // help (vitriol: DEADLY_HARM).
        isDeadly: mix => {
            const parts = (typeof mix === 'string' ? pkg.surfaceMix(mix) : mix) ?? {}, all = Parts.total(parts);
            return Object.entries(parts).some(([part, ml]) => {
                const kind = pkg.items.get(part);
                return !!kind?.immersion && (kind.swimmable === false || mostOf(kind.immersion) * ml / all >= DEADLY_HARM);
            });
        },
        
        // Whether it has a stream of one (see CavernsStreams).
        hasDeadlyStream: function() {return !!this.streams?.some(s => s.liquid && this.isDeadly({[s.liquid]:1}));},
        
        // Whether a patch of what's deadly (see isDeadly) can lie on open cell (x, y) (c: see
        // cellOf): only in a cavern, off the tunnels' paths, so it cuts nothing off, and not
        // within DEADLY_APART of the start or a place found (Maynard, 12-22: the basalt's lava).
        canBeDeadly: function(x, y, c) {
            return c.cavern && !c.clear && hexDist({x, y}, {x:0, y:0}) > DEADLY_APART &&
                ![...this.placesFound.values()].some(p => hexDist({x, y}, p) <= DEADLY_APART);
        },
        
        // How deep (steps) a patch of surface subtype's liquid is, if it has at least
        // BASIN_LIQUID mm (a pool, of anything; not mud's water), else 0 (see basinTop).
        poolSteps: subtype => {
            const mm = Parts.total(pkg.surfaceMix(subtype), isLiquid) / PER_MM;
            return mm >= BASIN_LIQUID ? Math.max(1, Math.round(mm * STEPS / 1000)) : 0;
        },
        
        /*  How deep (steps) cell (x, y) of a pool full steps deep is (inPool(x, y) saying
            which cells are in it): full, less toward its edge, by how near the nearest cell
            out of it is, full * (cells away / POOL_GRADE), give or take half a step (by
            the seed), and at least a step. So its floor slopes down from its rim, and it's
            shallower (paler) round its edge. */
        poolDepth: function(x, y, full, inPool) {
            let edge = POOL_GRADE;
            for (const c of hex.disk(x, y, POOL_GRADE - 1)) {
                const d = hexDist(c, {x, y});
                if (d < edge && !inPool(c.x, c.y)) edge = d;
            }
            const jitter = this.game.rngFor('cave-pool', x + ',' + y)() - 0.5;
            return clamp(Math.round(full * edge / POOL_GRADE + jitter), 1, full);
        },
        
        // How deep (steps) cell (x, y) of patch's pool is (see poolDepth: by how near the
        // edge of the patches of pools there it is), or 0 if the patch isn't a pool.
        patchPoolDepth: function(x, y, patch) {
            const full = this.poolSteps(patch.subtype);
            return full ? this.poolDepth(x, y, full, (qx, qy) => {
                const q = this.patchAt(qx, qy);
                return !!q && !!this.poolSteps(q.subtype) && !this.water.has(qx + ',' + qy) && !this.isBank(qx, qy);
            }) : 0;
        },
        
        // How high (steps) the floor of a patch's basin is, if it's a pool (see poolSteps),
        // else null: as far below its liquid's level as it's deep at the most, so its
        // liquid stays (see Flow.js; each cell's floor as much higher as it's shallower,
        // see patchPoolDepth). Its level is the lowest ground the relief makes in it or round it (see
        // reliefAt), or a stream's bed there (see bedOf), or in or round any pool patch
        // touching it (and any touching that...), so pools that run together lie at one
        // level, and none runs out into a stream. Worked out once each.
        basinTop: function(patch) {
            const steps = this.poolSteps(patch.subtype);
            if (!steps) return null;
            const k = patch.x + ',' + patch.y;
            let level = this.basins.get(k);
            if (level === undefined) {
                // (The pool patches that touch, from this one out)
                const reach = 2 * Math.max(this.attrs.surfaceSizeMin, this.attrs.surfaceSizeMax) + 2,
                    group = new Map([[k, patch]]),
                    queue = [patch];
                while (queue.length) {
                    const p = queue.shift();
                    for (const c of hex.disk(p.x, p.y, reach)) {
                        const ck = c.x + ',' + c.y, q = group.has(ck) ? null : this.surfacePatchAt(c.x, c.y);
                        if (q && this.poolSteps(q.subtype) && hexDist(c, p) <= p.radius + q.radius + 2) {
                            const qp = {...q, x:c.x, y:c.y};
                            group.set(ck, qp);
                            queue.push(qp);
                        }
                    }
                }
                level = Infinity;
                for (const p of group.values()) {
                    for (const c of hex.disk(p.x, p.y, p.radius + 1)) {
                        // (A stream's bed's as low as it's carved: see bedOf)
                        level = Math.min(level, this.reliefAt(c.x, c.y), this.water.get(c.x + ',' + c.y)?.top ?? Infinity);
                    }
                }
                for (const gk of group.keys()) this.basins.set(gk, level);
            }
            return level - steps;
        },
        
        // The stalagmite (a fixture's subtype) the seed puts on cell (x, y), or
        // null: on cavern floor (see isCavernFloor), its own (see featureOf).
        formationOf: function(x, y, near) {
            return this.isCavernFloor(x, y, near) ? this.featureOf(x, y)?.fixture ?? null : null;
        },
        
        // A heal, harm or feature (fixture) the seed puts on open cell (x, y), as [type,
        // subtype], or a pile of gold, as [ITEM_GOLD], or null. (A feature only goes on
        // cavern floor: see makeBlock.)
        fixtureOf: function(x, y) {
            const a = this.attrs,
                rng = this.game.rngFor('cave-item', x + ',' + y),
                roll = rng() * 1000,
                type = roll < a.healFrequency ? FIXTURE_HEAL :
                    roll < a.healFrequency + a.harmFrequency ? FIXTURE_HARM :
                    roll < a.healFrequency + a.harmFrequency + a.goldFrequency ? ITEM_GOLD :
                    roll < a.healFrequency + a.harmFrequency + a.goldFrequency + a.featureFrequency ? FIXTURE_FEATURE : null,
                subtype = type && type !== ITEM_GOLD ? pick(a[type + 'Table'], rng) : undefined;
            return (type === ITEM_GOLD || subtype !== undefined) && !(x === 0 && y === 0) ? [type, subtype] : null;
        },
        
        /*  Whether a fixture that strikes at what comes near it (a crystal: see Discharges.js)
            can be on cell (x, y), if subtype's one (else, yes): not so near the start or a
            place found that it could reach there; not where it would knock what it hurts
            (see Knockback.js) into a lake, near one; and near enough to one of the ways on
            foot across the shelves to strike at who's on it (see CavernsShelves.js) only
            BY_THE_WAY% of the time, so most of what they guard is off it. */
        canStrikeFrom: function(x, y, subtype) {
            const d = pkg.fixtures.get(subtype)?.discharge;
            if (!d) return true;
            const within = (n, has) => hex.disk(x, y, n).some(c => has(c.x + ',' + c.y));
            return ![{x:0, y:0}, ...this.placesFound.values()].some(p => hexDist({x, y}, p) <= d.range + 1) &&
                !(Object.keys(d.damage).some(type => pkg.Damage.knockOf(type)) && within(LAKE_CLEAR, k => this.water.get(k)?.lake)) &&
                (!this.ways || !within(d.within, k => this.ways.has(k)) || this.game.rngFor('cave-strike', x + ',' + y)() * 100 < BY_THE_WAY);
        },
        
        /*  Whether a fixture of kind subtype, on cell (x, y), leaves the ways past it (Maynard,
            12-24: with more chests in them, one could shut a ledge): in a map with lakes (or
            gulfs), one in the way (a chest) needs what's open round it to be all of a piece, so
            you can walk round it; what else may be in the way there counts as shut. */
        leavesWay: function(x, y, subtype, near) {
            const inTheWay = id => (kind => !!kind && typeof kind.moveCost === 'number' && kind.moveCost <= 0)(pkg.fixtures.get(id));
            if (!(this.attrs.lakeChance > 0) || !inTheWay(subtype)) return true;
            const open = hex.dirs.map(([dx, dy]) => {
                const cx = x + dx, cy = y + dy, t = this.tileOf(cx, cy, near), other = this.fixtureOf(cx, cy);
                return !t?.wall && !t?.hole && !t?.water?.lake && !this.formationOf(cx, cy, near) && !(other && inTheWay(other[1]));
            });
            return open.filter((o, i) => o && !open[(i + 1) % 6]).length <= 1;
        },
        
        // What terrain cell (x, y) gets: {wall} (a solid: rock, or a tunnel's rubble),
        // {hole} (the surface a clump's hole is, or a stream's sink), {water} (a stream's bed
        // or pool: see bedOf), {surface} (the surface mix put on open ground: a patch's), or
        // null for plain ground.
        tileOf: function(x, y, near) {
            const a = this.attrs,
                c = this.cellOf(x, y, near);
            let retval = null;
            if (!c.open) {
                retval = {wall:a.rockSolid};
            } else if (c.water) {
                retval = c.water.hole ? {hole:c.water.hole, stream:c.water.stream ?? null} : {water:c.water};
            } else if (c.rubble) {
                retval = {wall:a.rubbleSolid};
            } else if (!this.isBank(x, y)) {
                if (c.cavern && !c.clear) {
                    // A hole from a clump starting there or next to it, unless it has its own
                    // stalagmite (a fixture, on its floor: see makeBlock).
                    const k = x + ',' + y,
                        own = this.featureOf(x, y);
                    if (!own?.fixture) {
                        for (const [dx, dy] of [[0, 0], ...hex.dirs]) {
                            if (!retval && (dx === 0 && dy === 0 || this.isCavernFloor(x + dx, y + dy, near))) {
                                const f = dx === 0 && dy === 0 ? own : this.featureOf(x + dx, y + dy);
                                if (f?.holes?.includes(k)) retval = {hole:f.subtype};
                            }
                        }
                    }
                }
                if (!retval) {
                    const patch = this.patchAt(x, y);
                    if (patch && (!this.isDeadly(patch.subtype) || this.canBeDeadly(x, y, c))) {
                        retval = {surface:patch.subtype, patch};
                    }
                }
            }
            return retval;
        },
        
        // ---- Relief ----
        /*  Site (i, j)'s level, in meters: 0, the start's or one with a place (see
            isFixedSite); otherwise from the seed, up to reliefHeight above or below 0 (kept). */
        levelOf: function(i, j) {
            const key = i + ',' + j;
            if (this.isFixedSite(key)) return 0;
            let retval = this.levels.get(key);
            if (retval === undefined) {
                retval = this.attrs.reliefHeight * (2 * this.game.rngFor('cave-relief', key)() - 1);
                this.levels.set(key, retval);
            }
            return retval;
        },
        
        /*  Whether site key's level is 0 (see levelOf): the start's, or one with a place (the
            network round a cell is settled before it's made, so whether a site has a place
            is too: see settleNear); but not for a layout's place, or one in it (see
            CavernsLayouts.js), which is put once the streams are laid, and may be where one
            runs (they keep their levels: see layStream), nor a spot's put once a deadly one's
            laid (unleveled: see CavernsTileGenerator.findPlaces). The ground round a layout is level
            all the same (see levelSpots). */
        isFixedSite: function(key) {
            if (key === '0,0') return true;
            for (const [name, p] of this.placesFound) {
                if (p.site === key && !this.placedLayouts.has(name.split('/')[0]) && !this.unleveled.has(name)) return true;
            }
            return false;
        },
        
        /*  Where open ground is level (see reliefAt): [x, y, r], within r of cell (x, y). The
            start; each place found, a bridge's from the middle of its row, out past its
            ends; and each layout, out past it (see CavernsLayouts.js). Kept till another's
            found. */
        levelSpots: function() {
            const n = this.placesFound.size + ':' + this.placedLayouts.size;
            if (this.spots?.n !== n) {
                const spots = [[0, 0, RELIEF_FLAT]];
                for (const [name, p] of this.placesFound) {
                    if (this.unleveled.has(name)) continue;
                    const length = p.from ? this.bridgePlaces?.[name]?.length ?? 1 : 1,
                        back = floor((length - 1) / 2),
                        [dx, dy] = p.from ? hex.dirs[pkg.bridges.DIR_NAMES.indexOf(p.dir)] : [0, 0];
                    spots.push([p.x + dx * back, p.y + dy * back, RELIEF_FLAT + length - 1 - back]);
                }
                for (const p of this.placedLayouts.values()) {
                    const layout = this.layouts?.[p.id];
                    if (layout) {
                        const r = Math.max(0, ...pkg.layoutKit.footprint(layout).map(([x, y]) => hexDist({x, y}, {x:0, y:0})));
                        // (Rising to its height over farther, where the caves go up and down more
                        // than STEEP m, so there's seldom a climb in its tunnel: 12-24)
                        const {reliefHeight} = this.attrs;
                        spots.push([p.x, p.y, RELIEF_FLAT + r, reliefHeight > STEEP ? FADE_EACH * reliefHeight : RELIEF_FADE]);
                    }
                }
                this.spots = {n, spots};
            }
            return this.spots.spots;
        },
        
        /*  How high open ground is made on cell (x, y), in steps (see TileGenerator.reliefAt):
            the levels of the site it's nearest and the six round it (see levelOf), each
            counting for more the nearer its center (as the seed puts it: see siteBase) is,
            up to RELIEF_REACH of the spacing away; with an undulation of up to
            reliefRoughness (see smoothNoise); level near the start and the places found (see
            levelSpots), rising to its height over RELIEF_FADE cells more (see siteRelief).
            Near a stream, drawn to its line, all the way at its bed and its banks (within a
            world unit of it), less and less out to VALLEY past them (see bedOf). */
        reliefAt: function(x, y) {
            // (A layout's cell: as high as it says; see CavernsLayouts.js)
            const laid = this.laid.get(x + ',' + y);
            if (laid) return pkg.layoutKit.heightOf(laid.e);
            // (On a shelf, or a way across them: see CavernsShelves.js; no streams there)
            const shelf = this.shelfAt(x + ',' + y);
            if (shelf !== undefined) return shelf;
            const a = this.attrs,
                valley = this.valley.get(x + ',' + y),
                base = a.reliefHeight > 0 || a.reliefRoughness > 0 ? this.siteRelief(x, y) : 0;
            if (!valley) return Math.round(base) + this.perchAt(x + ',' + y);
            // (Drawn to a stream's line near it, all the way within a world unit of its bed:
            // see bedOf)
            const t = clamp(1 - (valley[1] - 1) / VALLEY, 0, 1), w = t * t * (3 - 2 * t);
            return Math.round(base * (1 - w) + valley[0] * w);
        },
        
        // How high open ground is made on cell (x, y) by the sites' levels (see reliefAt), in
        // steps, unrounded.
        siteRelief: function(x, y) {
            const a = this.attrs;
            const [si, sj] = this.siteOf(x, y),
                [wx, wy] = hex.center(x, y),
                reach = RELIEF_REACH * this.spacing;
            let sum = 0, weights = 0;
            for (const [di, dj] of [[0, 0], ...hex.dirs]) {
                const s = this.siteBase(si + di, sj + dj),
                    w = max(0, 1 - hypot(s.wx - wx, s.wy - wy) / reach) ** 3;
                sum += w * this.levelOf(si + di, sj + dj);
                weights += w;
            }
            const level = weights > 0 ? sum / weights : 0,
                rough = a.reliefRoughness * this.smoothNoise('cave-rough', x, y, ROUGH_SCALE),
                t = clamp(Math.min(...this.levelSpots().map(([sx, sy, r, fade]) => (hexDist({x, y}, {x:sx, y:sy}) - r) / (fade ?? RELIEF_FADE))), 0, 1);
            return (level + rough) * t * t * (3 - 2 * t) * STEPS;
        },
        
        // Makes block (bi, bj)'s cells, once: their terrain (tileOf; rock round a bridge,
        // but where a tunnel's path runs, and open where its way in is, but for a stream's
        // bed across it: see placeBridge), and
        // fixtures on the open ones (a doorway's door, a stalagmite:
        // formationOf, or fixtureOf, or its gold, on the ground); a layout's cells from it,
        // and those next to them, if they're open, plain floor with nothing on them (see
        // CavernsLayouts.js).
        // Cells with terrain, a fixture or a piece already are left as they are (but a
        // layout's are made round what's there). Then its open ground raised or lowered as
        // its relief makes it (see reliefAt; not a layout's, as high as it says), a hollow
        // too, what's on it kept.
        makeBlock: function(bi, bj) {
            const bk = bi + ',' + bj;
            if (!this.madeBlocks.has(bk)) {
                this.madeBlocks.add(bk);
                if (this.network) this.settleNear(bi, bj);
                const game = this.game,
                    cells = this.mapCells,
                    near = this.near(bi, bj),
                    basins = new Map(), // "x,y" -> [the patch whose basin it's in, how much shallower it is there] (see basinTop)
                    beds = new Map();   // "x,y" -> how high a stream's bed or pool is there (see bedOf)
                for (const {x, y} of this.blocks.cells(bi, bj)) {
                    const k = x + ',' + y,
                        w = this.water.get(k),
                        laid = this.laid.get(k);
                    if (laid) {
                        this.makeLaid(x, y, laid);
                        continue;
                    }
                    // (A stream's bed under a piece there already, your core at the start)
                    if (w && !w.hole && cells.pieceAt(x, y) && !cells.hasTerrain(x, y)) {
                        cells.setSurface(x, y, w.mix ?? {}, {still:w.still, bed:!w.lake, stream:w.stream ?? null});
                        beds.set(k, w.top);
                    }
                    if (!cells.hasTerrain(x, y) && !cells.hasFixture(x, y) && !cells.pieceAt(x, y)) {
                        const sealed = this.sealed.has(k) && !near.tunnels.some(t => t.spine.has(k)),
                            // (Next to a layout: plain floor, if it's open: see above)
                            clear = !sealed && this.nextToLaid(x, y),
                            // (Kept open: plain floor, but a stream's bed across it, which it keeps)
                            tile = sealed ? {wall:this.attrs.rockSolid} : this.forced.has(k) && !w ? null : this.tileOf(x, y, near),
                            terrain = clear && (tile?.hole || tile?.surface) ? null : tile;
                        if (terrain?.wall) {
                            cells.setWall(x, y, terrain.wall);
                        } else if (terrain?.hole) {
                            cells.setHole(x, y, terrain.hole, terrain.stream ?? null);
                        } else if (terrain?.water) {
                            const w = terrain.water;
                            cells.setSurface(x, y, w.mix ?? {}, {still:w.still, bed:!w.lake, stream:w.stream ?? null});
                            beds.set(k, w.top);
                        } else if (terrain?.surface) {
                            // (A pool's in a basin, and flows: see basinTop; as much of it on
                            // a cell as it's deep there, see patchPoolDepth. The rest stays:
                            // mud's water)
                            const pool = !!terrain.patch && this.basinTop(terrain.patch) !== null,
                                full = pool ? this.poolSteps(terrain.patch.subtype) : 0,
                                depth = pool ? this.patchPoolDepth(x, y, terrain.patch) : 0,
                                mix = depth < full ? Object.fromEntries(Object.entries(pkg.surfaceMix(terrain.surface))
                                    .map(([part, ml]) => [part, ml * depth / full])) : terrain.surface;
                            cells.setSurface(x, y, mix, {still:!pool});
                            if (pool) basins.set(k, [terrain.patch, full - depth]);
                        }
                        const door = sealed ? null : near.doors.get(k),
                            formation = sealed || clear || this.forced.has(k) ? null : this.formationOf(x, y, near),
                            // (A stream's spring or drain: see layStream)
                            works = terrain?.water?.fixture;
                        if (works && cells.isOpen(x, y)) {
                            cells.setFixture(x, y, works.subtype, game.rngFor('rolls', k), FIXTURE_FEATURE, works.own);
                        } else if (door) {
                            // A doorway's door (see doorway)
                            cells.setFixture(x, y, door.subtype, game.rngFor('rolls', k), FIXTURE_FEATURE,
                                {facing:door.facing});
                        } else if (formation && cells.isOpen(x, y)) {
                            cells.setFixture(x, y, formation, game.rngFor('rolls', k), FIXTURE_FEATURE);
                        } else if (cells.isOpen(x, y) && !clear && !terrain?.water?.lake) {
                            const [type, fixture] = this.fixtureOf(x, y) ?? [],
                                a = this.attrs;
                            if (type === ITEM_GOLD) {
                                const count = rollBetween(a.goldMin, a.goldMax, game.rngFor('rolls', k));
                                cells.putItems(x, y, ITEM_GOLD, count);
                            } else if (type && (type !== FIXTURE_FEATURE || this.isCavernFloor(x, y, near) && this.canStrikeFrom(x, y, fixture) &&
                                this.leavesWay(x, y, fixture, near))) {
                                cells.setFixture(x, y, fixture, game.rngFor('rolls', k), type);
                            }
                        }
                    }
                }
                if (this.attrs.reliefHeight > 0 || this.attrs.reliefRoughness > 0 || basins.size || beds.size || this.valley.size) {
                    for (const {x, y} of this.blocks.cells(bi, bj)) {
                        const k = x + ',' + y,
                            basin = basins.get(k);
                        if (this.laid.has(k)) continue;
                        const top = cells.isWall(x, y) || cells.isHole(x, y) ? 0 :
                            beds.has(k) ? beds.get(k) : basin ? this.basinTop(basin[0]) + basin[1] : this.reliefAt(x, y);
                        if (top) cells.raise(x, y, top);
                    }
                }
            }
        }
    });
})(hc);
