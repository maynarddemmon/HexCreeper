/*  The ground (a module included in Game): what's open to stand on and what blocks
    jumps, floors and what a step onto one costs, solids and breaking them, the barriers
    enemies break through, and the enemies' distance field to your pieces. */
(pkg => {
    'use strict';
    
    const {
        TILE_TYPE_FLOOR, TILE_TYPE_HOLE, TILE_TYPE_SOLID,
        hex:{keysNear, dirs:DIRS},
        hexDist
    } = pkg;
    
    pkg.Terrain = new JS.Module('Terrain', {
        // ---- Neighbors, through bridges ----
        // What's next to what, and how far apart they are, for what pieces do (steps, links,
        // reach): through the level bridges (see Bridges.js: every map's, in the world, see
        // GameMap.js), as if their rows weren't there and the places they join met. (How the
        // map's made, and how it's drawn, go by the cells as they are.)
        
        /*  The cell a step from (x, y) by (dx, dy) lands on: [x, y]. */
        step: function(x, y, dx, dy) {
            const bridges = this.world.bridges,
                through = bridges.at.size ? pkg.bridges.cross(bridges, x, y, dx, dy) : null;
            return through ? [through.x, through.y] : [x + dx, y + dy];
        },
        
        /*  The six cells next to (x, y) (see step), in the order of hex.dirs: [[x, y], ...]. */
        neighbors: function(x, y) {
            return this.world.bridges.at.size ? DIRS.map(([dx, dy]) => this.step(x, y, dx, dy)) :
                DIRS.map(([dx, dy]) => [x + dx, y + dy]);
        },
        
        /*  How far it is from cell a to cell b (each {x, y}): see bridges.dist. */
        cellDist: function(a, b) {
            return this.world.bridges.byId.size ? pkg.bridges.dist(this.world.bridges, a, b) : hexDist(a, b);
        },
        
        /*  The best way from cell a to cell b (each {x, y}): {dist, to, bridge}, straight, or
            through a bridge if that's nearer (see bridges.bestRoute). */
        wayTo: function(a, b) {
            return this.world.bridges.byId.size ? pkg.bridges.bestRoute(this.world.bridges, a, b) :
                {dist:hexDist(a, b), to:b, bridge:null};
        },
        
        /*  The cells within r of cell a ({x, y}), straight or through bridges: [{x, y, way}],
            way the way there (see wayTo). */
        cellsNear: function(a, r) {
            const out = pkg.hex.disk(a.x, a.y, r).map(c => ({...c, way:{dist:hexDist(a, c), to:c, bridge:null}}));
            return this.world.bridges.byId.size ? out.concat(pkg.bridges.cellsVia(this.world.bridges, a, r)) : out;
        },
        
        /*  The cell (x, y) is as seen from cell a: itself, or if it's behind the face of a
            level bridge in front of a, with the line from a to it through the face, the cell
            on the twin's side that a sees there: {x, y, way} (way: see wayTo). */
        seenAs: function(a, x, y) {
            for (const b of this.world.bridges.byId.values()) {
                const way = b.twin ? pkg.bridges.route(b, a, {x:x + b.move[0], y:y + b.move[1]}) : null;
                if (way && way.to.x === x && way.to.y === y) return {x:x + b.move[0], y:y + b.move[1], way};
            }
            return {x, y, way:{dist:hexDist(a, {x, y}), to:{x, y}, bridge:null}};
        },
        
        /*  Whether cells a and b (each {x, y}) are next to each other (see step). */
        adjacent: function(a, b) {
            return this.world.bridges.at.size ? this.neighbors(a.x, a.y).some(([x, y]) => x === b.x && y === b.y) :
                hexDist(a, b) === 1;
        },
        
        // Can a piece be on (x, y) now? Not past the edge of a map (or where there's none:
        // see World.mapAt), on a solid or hole tile, where a fixture is in the way (see
        // Fixtures.fixtureBlocks), or on a teleporter (a step into one goes through it: see
        // Movement.teleportStep).
        isOpen: function(x, y) {
            if (!this.mapAt(x, y)) return false;
            const kind = this.gameMap.tiles.get(this.key(x, y))?.kind;
            return kind !== TILE_TYPE_SOLID && kind !== TILE_TYPE_HOLE &&
                !this.teleporterAt(x, y) && !this.fixtureBlocks(x, y);
        },
        
        /*  The teleporter on (x, y) (see Teleporters.js: index; any map's: see World), or
            null. */
        teleporterAt: function(x, y) {return this.world.teleporters.get(this.key(x, y)) ?? null;},
        // Solid tiles block movement (and jumps over them); how much they block sight is
        // seeThrough's. Holes don't block sight.
        isSolid: function(x, y) { return this.gameMap.tiles.get(this.key(x, y))?.kind === TILE_TYPE_SOLID; },
        // Whether nothing can jump over (x, y): a solid, or a fixture in the way.
        blocksJumps: function(x, y) {return this.isSolid(x, y) || this.fixtureBlocks(x, y);},
        
        /*  The kind of floor a cell with no tile is: map m's (the current one's) tile
            generator's baseFloor (see Solids.js), or undefined if it has none (or it isn't
            known). */
        baseFloor: function(m = this.gameMap) {return pkg.floors.get(m?.tileGenerator?.attrs.baseFloor);},
        
        /*  The floor at (x, y) (see Solids.js: floors): its floor tile's, or with no tile its
            map's base floor; null on a solid or hole (or with no base floor). */
        floorAt: function(x, y) {
            const t = this.gameMap.tiles.get(this.key(x, y));
            return (t ? (t.kind === TILE_TYPE_FLOOR ? pkg.floors.get(t.subtype) : null) :
                this.baseFloor(this.mapAt(x, y) ?? this.gameMap)) ?? null;
        },
        
        /*  What stepping onto (x, y) costs, as a multiple of an action: its floor's moveCost
            (see Solids.js; the base floor's where there's no tile), or 1, times its
            fixture's (see Fixtures.fixtureMoveCost: 1 for one in the way, so a door costs
            what its floor does once it's open). */
        moveCostAt: function(x, y) {
            const t = this.gameMap.tiles.get(this.key(x, y));
            return ((t ? t.kind === TILE_TYPE_FLOOR ? pkg.floors.get(t.subtype)?.moveCost : 1 : this.baseFloor()?.moveCost) ?? 1) * this.fixtureMoveCost(x, y);
        },
        
        /*  A tile of the given kind and subtype: a solid (see Solids.js) with its hit
            points, or a hole. (Heals, harms and loot are fixtures: see makeFixture.) */
        makeTile: function(x, y, kind, subtype) {
            const tile = {x, y, kind, subtype};
            if (kind === TILE_TYPE_SOLID) tile.hp = pkg.solids.get(subtype)?.hp ?? 1;
            return tile;
        },
        
        // The tile at (x, y), optionally of a given kind, or null.
        tileAt: function(x, y, kind) {
            const t = this.gameMap.tiles.get(this.key(x, y));
            return t && (!kind || t.kind === kind) ? t : null;
        },
        
        /*  Whether a piece can break the tile: only player pieces can attack solids, and only
            if they could do damage, i.e. their most damage is more than the solid's DR (its
            material's hardness) after their penetration (see Combat.js). A solid of an
            unknown subtype can't be broken. */
        canBreak: function(piece, tile) {
            // (Not with a weapon its stats are past the hard limits of: see Items.isUnusable)
            return piece.owner === 'player' && tile?.kind === TILE_TYPE_SOLID &&
                !this.isUnusable(piece, this.equippedIn(piece, 'weapon')) &&
                this.damageRange(piece)[1] > this.armorAgainst(piece, pkg.solids.get(tile.subtype)?.dr ?? Infinity);
        },
        
        /*  An attack on a solid tile that hits (see Attacks.strikeThing): it takes the
            attacker's damage roll (with attack, a reach, throw or shot: see Attacks.js) less
            its DR (after penetration), knocking off its material's debris (see dropDebris).
            Returns whether that broke it, leaving
            the floor its kind names (Solids.js), or the base floor. */
        damageSolid: function(tile, attacker, attack = null) {
            const dmg = this.rollDamage(attacker, attack) -
                this.armorAgainst(attacker, pkg.solids.get(tile.subtype)?.dr ?? Infinity, attack);
            let broken = false;
            if (dmg > 0) {
                tile.hp -= dmg;
                this.dropDebris(pkg.solids.get(tile.subtype)?.material, tile, dmg, attacker, tile.hp > 0);
                this.fx(tile.x, tile.y, `-${dmg}`, '--dmg', {bump:{from:attacker}});
                if (tile.hp <= 0) {
                    // What's left: the floor its kind names (if there is one), else the base floor.
                    const floor = pkg.solids.get(tile.subtype)?.floor;
                    if (pkg.floors.get(floor)) {
                        this.gameMap.tiles.set(this.key(tile.x, tile.y),
                            this.makeTile(tile.x, tile.y, TILE_TYPE_FLOOR, floor));
                    } else {
                        this.gameMap.tiles.delete(this.key(tile.x, tile.y));
                    }
                    this.fx(tile.x, tile.y, '', '--solid', {burst:true});
                    broken = true;
                }
            }
            return broken;
        },
        
        /*  What a blow of dmg damage knocks off thing (a solid tile or a fixture, {x, y,
            hp}) made of material, struck by attacker: each of its material's debris
            (see Solids.js), perDamage of it a point of damage (what's past a whole one, the
            chance of one more), on the ground. That's its cell, or while a solid still stands
            there (standing), the open cell next to it nearest the attacker (none: nothing
            falls). */
        dropDebris: function(material, thing, dmg, attacker, standing) {
            if (!material?.debris.length) return;
            let {x, y} = thing;
            if (standing) {
                const away = ([cx, cy]) => this.cellDist({x:cx, y:cy}, attacker),
                    open = this.neighbors(x, y).filter(([nx, ny]) => !this.isSolid(nx, ny)).sort((a, b) => away(a) - away(b));
                if (!open.length) return;
                [x, y] = open[0];
            }
            // (Its own rolls, so the fight's aren't changed: see Combat.combatRoll)
            const rng = this.rngFor('debris', this.key(thing.x, thing.y), this.turn, thing.hp),
                list = material.debris.map(({kind, perDamage}) => {
                    const n = dmg * perDamage,
                        whole = Math.floor(n) + (rng() < n - Math.floor(n) ? 1 : 0);
                    return {kind, count:[whole, whole], contents:[]};
                });
            this.rollItems(this.groundAt(x, y, true), list, rng);
        },
        
        // ---- Barriers ----
        // Enemies break through what's in their way: a solid tile, or a
        // fixture in the way with HP that a step wouldn't open and that isn't a container
        // (a barricade, a barred door; not a chest), if they can damage it. Their routes go
        // through one at a cost of the hits it would take (see distanceField), and their
        // squads plan to break one on the way (see SquadAI.js).
        
        /*  The barrier at (x, y), as enemies see it (all of it, known or not): {target (the
            tile or fixture), solid (whether it's a tile), hp, dr}, or null. */
        barrierAt: function(x, y) {
            const k = this.key(x, y),
                tile = this.gameMap.tiles.get(k),
                f = this.gameMap.fixtures.get(k);
            let retval = null;
            if (tile?.kind === TILE_TYPE_SOLID) {
                const kind = pkg.solids.get(tile.subtype);
                if (kind) retval = {target:tile, solid:true, hp:tile.hp, dr:kind.dr};
            } else if (f?.hp != null && this.fixtureBlocks(x, y) && !f.inventory && !this.stepOpens(x, y)) {
                retval = {target:f, solid:false, hp:f.hp, dr:this.fixtureType(f).material?.hardness ?? 0};
            }
            return retval;
        },
        
        /*  The damage piece p's hits can be expected to do to something with DR dr (after its
            penetration), each value of its damage alike. */
        meanDamageThrough: function(p, dr) {
            const [min, max] = this.damageRange(p), armor = this.armorAgainst(p, dr);
            let sum = 0;
            for (let v = min; v <= max; v++) sum += Math.max(0, v - armor);
            return max >= min ? sum / (max - min + 1) : 0;
        },
        
        /*  Whether enemy piece p, next to (x, y), could break the barrier there (do it any
            damage). */
        canBreakBarrier: function(p, x, y) {
            const b = this.barrierAt(x, y);
            return !!b && p.owner !== 'player' && this.adjacent(p, {x, y}) && this.meanDamageThrough(p, b.dr) > 0;
        },
        
        /*  Enemy piece p strikes the barrier at (x, y), for an action, if it can (see
            canBreakBarrier) and has the points. Returns whether it did. */
        enemyBreak: function(p, x, y) {
            const done = this.canAfford(p) && this.canBreakBarrier(p, x, y);
            if (done) {
                const b = this.barrierAt(x, y);
                if (b.solid) {
                    this.damageSolid(b.target, p);
                } else {
                    this.damageFixture(b.target, p);
                }
                this.spend(p);
            }
            return done;
        },
        
        // How many actions it takes to reach a player piece from every cell within `radius`,
        // keeping off active harm tiles (other pieces are ignored since they move). A step
        // is an action times the moveCost of the cell it steps onto (dear going counts more:
        // see moveCostAt), and a jump (see jumpOffsets) counts 2 (an action, and the
        // points its exhaustion costs: about as much again), so it's no quicker than
        // walking, but it can cross holes. With openDoors, a door a step would open (see
        // Fixtures.stepOpens) counts as a cell it can go on, an action dearer (the step that
        // opens it). With breakers (enemy pieces), a barrier (see barrierAt) one of them
        // could break counts as a cell it can go on, as many actions dearer as the hits the
        // best of them would take to break it (see meanDamageThrough). Worked out in tenths,
        // so it can go by whole numbers, and given in actions.
        distanceField: function(sources, radius = 30, openDoors = false, breakers = []) {
            // Each cell's numeric key (see keysNear) is used while searching, and what's on
            // it looked up only once, so the search makes as little as it can.
            const {key:numKey} = keysNear(sources[0]?.x ?? 0, sources[0]?.y ?? 0),
                OPEN = 1,
                SOLID = 2,
                BARRIER = 3, // (open to steps, at a cost; solid to jumps)
                TENTHS = 10,
                // The hits the best of breakers would take to break barrier b, or Infinity
                hitsFor = new Map(), // dr -> the best of breakers' mean damage through it
                hitsTo = b => {
                    if (!hitsFor.has(b.dr)) {
                        hitsFor.set(b.dr, Math.max(0, ...breakers.map(p => this.meanDamageThrough(p, b.dr))));
                    }
                    const mean = hitsFor.get(b.dr);
                    return mean > 0 ? Math.ceil(b.hp / mean) : Infinity;
                },
                far = radius * TENTHS,
                dist = new Map(),     // numeric key -> distance, in tenths
                costs = new Map(),    // numeric key -> a step onto it, in tenths
                costAt = (x, y) => {
                    const nk = numKey(x, y);
                    let v = costs.get(nk);
                    if (v === undefined) {
                        const barrier = kindAt(x, y) === BARRIER ? this.barrierAt(x, y) : null;
                        costs.set(nk, v = Math.max(1, Math.round(TENTHS * this.moveCostAt(x, y))) +
                            (barrier ? TENTHS * hitsTo(barrier) : openDoors && !this.isOpen(x, y) ? TENTHS : 0));
                    }
                    return v;
                },
                kinds = new Map(),    // numeric key -> OPEN (open and not harm you know of), SOLID, or 0
                kindAt = (x, y) => {
                    const nk = numKey(x, y);
                    let v = kinds.get(nk);
                    if (v === undefined) {
                        const barrier = breakers.length && !this.isOpen(x, y) ? this.barrierAt(x, y) : null;
                        v = this.isOpen(x, y) ? (this.isHarm(x, y) ? 0 : OPEN) :
                            openDoors && this.stepOpens(x, y) ? OPEN :
                            barrier && hitsTo(barrier) < Infinity ? BARRIER :
                            this.blocksJumps(x, y) ? SOLID : 0;
                        kinds.set(nk, v);
                    }
                    return v;
                },
                buckets = [], // the cells reached, by distance: [x, y, x, y, ...]
                reach = (x, y, d) => {
                    const nk = numKey(x, y);
                    if (d <= far && !(dist.get(nk) <= d) && (kindAt(x, y) === OPEN || kindAt(x, y) === BARRIER)) {
                        dist.set(nk, d);
                        (buckets[d] ??= []).push(x, y);
                    }
                },
                // The steps, as [dx, dy, ...], and the jumps, as [dx, dy, ox1, oy1, ox2, oy2,
                // ...] (the second cell jumped over the same as the first for a straight jump).
                steps = pkg.hex.dirs.flat(),
                jumpSteps = this.jumpOffsets().flatMap(({dx, dy, over}) => [dx, dy, ...over[0], ...(over[1] ?? over[0])]),
                // (With bridges on the map, the steps and jumps through them: see step, and
                // Movement.jumpsFrom. Without, as quick as can be.)
                bridged = this.world.bridges.at.size > 0,
                solid = k => k === SOLID || k === BARRIER;
            for (const p of sources) {
                dist.set(numKey(p.x, p.y), 0);
                (buckets[0] ??= []).push(p.x, p.y);
            }
            for (let d = 0; d < buckets.length; d++) {
                const cells = buckets[d] ?? [];
                for (let i = 0; i < cells.length; i += 2) {
                    const x = cells[i],
                        y = cells[i + 1];
                    // Reached more cheaply since it was put here: skip it.
                    // (Out from your pieces: a piece at the next cell would step onto this one.)
                    if (dist.get(numKey(x, y)) === d && d < far) {
                        const step = costAt(x, y);
                        // Only over gaps, as enemies jump (see jumpCells): elsewhere walking is
                        // as quick. A jump can't pass over solids only (see canJumpOver).
                        if (bridged) {
                            for (const [nx, ny] of this.neighbors(x, y)) reach(nx, ny, d + step);
                            for (const {x:jx, y:jy, over} of this.jumpsFrom(x, y)) {
                                const ka = kindAt(...over[0]),
                                    kb = kindAt(...(over[1] ?? over[0]));
                                if ((!solid(ka) || !solid(kb)) && ka !== OPEN && kb !== OPEN) reach(jx, jy, d + 2 * TENTHS);
                            }
                        } else {
                            for (let s = 0; s < steps.length; s += 2) {
                                reach(x + steps[s], y + steps[s + 1], d + step);
                            }
                            for (let j = 0; j < jumpSteps.length; j += 6) {
                                const ka = kindAt(x + jumpSteps[j + 2], y + jumpSteps[j + 3]),
                                    kb = kindAt(x + jumpSteps[j + 4], y + jumpSteps[j + 5]);
                                if ((!solid(ka) || !solid(kb)) && ka !== OPEN && kb !== OPEN) {
                                    reach(x + jumpSteps[j], y + jumpSteps[j + 1], d + 2 * TENTHS);
                                }
                            }
                        }
                    }
                }
            }
            // As a map from the cells' usual keys.
            const retval = new Map();
            for (let d = 0; d < buckets.length; d++) {
                const cells = buckets[d] ?? [];
                for (let i = 0; i < cells.length; i += 2) {
                    const k = this.key(cells[i], cells[i + 1]);
                    if (!retval.has(k)) retval.set(k, d / TENTHS);
                }
            }
            return retval;
        }
    });
})(hc);
