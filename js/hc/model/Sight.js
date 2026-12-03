/*  Fog of war (a module included in Game): which cells your pieces can see, worked
    out again only when something it depends on changes, and which cells they've seen. */
(pkg => {
    'use strict';
    
    const {
        cfg:{VISION},
        TILE_TYPE_SOLID, STATS, NEEDS,
        hex:{keysNear, lineCellInto, dist:hexDist}
    } = pkg,
        
        // The i-th cell along way from a (see Terrain.wayTo), into out: straight, or through
        // a bridge (see bridges.lineCell).
        lineCell = (way, a, i, nudge, out) => way.bridge ? pkg.bridges.lineCell(way, a, i, nudge, out) :
            lineCellInto(a, way.to, way.dist, i, nudge, out),
        
        // Cells along the two sides of a line of sight (see canSee), filled in each time.
        LEFT = [0, 0],
        RIGHT = [0, 0];
    
    pkg.Sight = new JS.Module('Sight', {
        // Keys of the cells in sight of a player piece, or null when fog of war is off.
        // Once the game is over, every cell that has been seen counts as in sight, so the
        // board you'd found can be seen at the end (and Render shows every enemy). Cells in
        // sight are added to seenCells, so what's on them stays shown after. Worked out
        // again only when something it depends on changes: piece positions, the tiles (solid
        // tiles only come with new quadrants, which add tiles) or how far a piece sees.
        cellsInSight: function() {
            if (!VISION.fog) return null;
            if (this.over) return this.gameMap.seenCells;
            // (Your pieces asleep see nothing: see Needs.js, Sleep.)
            const players = this.piecesOf('player').filter(p => !this.isAsleep(p)),
                // (Through its bridges to other maps, what's seen from there: see seenAcross)
                remotes = [...this.gameMap.bridges.byId.values()].filter(b => b.remote),
                lookers = remotes.length ? this.allPiecesOf('player').filter(p => !this.isAsleep(p)) : players,
                // (Its map's too: see Game.withMap)
                sightKey = [this.gameMap.id, this.gameMap.tiles.size,
                    ...lookers.map(p => p.mapId + ':' + this.key(p.x, p.y) + ':' + this.visionOf(p))].join(';');
            if (sightKey !== this._sightKey) {
                const sight = new Set(),
                    // How much sight gets through each cell, worked out once.
                    throughs = new Map(),
                    {key:numKey} = keysNear(players[0]?.x ?? 0, players[0]?.y ?? 0),
                    through = (x, y) => {
                        const nk = numKey(x, y);
                        let v = throughs.get(nk);
                        if (v === undefined) {
                            v = this.seeThrough(x, y);
                            throughs.set(nk, v);
                        }
                        return v;
                    };
                for (const p of players) {
                    // (Straight, and through bridges: see Terrain.cellsNear)
                    for (const c of this.cellsNear(p, this.visionOf(p))) {
                        const k = this.key(c.x, c.y);
                        if (!sight.has(k) && this.canSee(p, c, through, c.way)) sight.add(k);
                    }
                }
                for (const b of remotes) {
                    const there = this.maps.get(b.remote.mapId);
                    if (there) for (const k of this.seenAcross(there, b.remote.twin)) sight.add(k);
                }
                for (const k of sight) this.gameMap.seenCells.add(k);
                this._sight = sight;
                this._sightKey = sightKey;
            }
            return this._sight;
        },
        
        /*  What your pieces on map from see through its bridge b to another map (b.remote:
            see Bridges.joinRemote), the keys of the cells on that map, in front of b's twin.
            From where each is as seen from there (moved by the offset), up to how far it
            sees; along the line, the cells at or behind the twin's row are from's (moved
            back), the rest that map's (see canSee: seeThrough, each on its own map). A line
            that doesn't cross b's face within its row doesn't count. */
        seenAcross: function(from, b) {
            const out = new Set(),
                {mapId, twin, move:[mx, my]} = b.remote,
                there = this.maps.get(mapId),
                {acrossOf, alongOf} = pkg.bridges,
                center = pkg.hex.center;
            if (!there) return out;
            const through = (x, y) => acrossOf(twin, x, y) <= 0 ?
                this.withMap(from, () => this.seeThrough(x - mx, y - my)) :
                this.withMap(there, () => this.seeThrough(x, y));
            for (const p of this.mapPieces(from).filter(q => q.owner === 'player' && !this.isAsleep(q))) {
                const r = this.visionOf(p), across = acrossOf(b, p.x, p.y);
                if (across < 1 || across > r) continue;
                const v = {...p, x:p.x + mx, y:p.y + my},
                    av = acrossOf(twin, v.x, v.y),
                    [px, py] = center(v.x, v.y);
                for (const c of pkg.hex.disk(v.x, v.y, r)) {
                    const ac = acrossOf(twin, c.x, c.y);
                    if (ac < 1) continue;
                    const [qx, qy] = center(c.x, c.y),
                        f = (0.5 - av) / (ac - av),
                        along = alongOf(twin, px + f * (qx - px), py + f * (qy - py));
                    if (along <= -0.5 || along >= twin.cells.length - 0.5) continue;
                    const k = this.key(c.x, c.y);
                    if (!out.has(k) && this.canSee(v, c, through, {dist:hexDist(v, c), to:c, bridge:null})) out.add(k);
                }
            }
            return out;
        },
        
        /*  What your pieces see through bridges (see Terrain.cellsNear): {via (bridge id ->
            the keys of the cells seen through it, on its twin's side), direct (the keys of
            those seen straight, or null with fog of war off), remote (bridge id -> the keys
            of those seen through it on another map: see seenAcross)}, for drawing the other side
            through a bridge (see Render.js). Worked out again only when where your pieces
            are, or what they see, changes. */
        seenThrough: function() {
            const bridges = this.gameMap.bridges,
                sight = this.cellsInSight(),
                players = this.piecesOf('player').filter(p => !this.isAsleep(p)),
                key = [this.gameMap.id, this.gameMap.tiles.size,
                    ...players.map(p => this.key(p.x, p.y) + ':' + this.visionOf(p))].join(';');
            if (!bridges.byId.size) return {via:new Map(), direct:sight, remote:new Map()};
            const remotes = [...bridges.byId.values()].filter(b => b.remote),
                // (The other maps' tiles too, for what's seen through bridges to them)
                fullKey = key + '|' + remotes.map(b => this.maps.get(b.remote.mapId)?.tiles.size).join();
            if (fullKey !== this._throughKey || sight !== this._throughSight) {
                const via = new Map(),
                    direct = sight ? new Set() : null,
                    // (Bridge id -> the keys of the cells seen through it, on the other map:
                    // see seenAcross)
                    remote = new Map(remotes.map(b => [b.id, this.seenAcross(this.gameMap, b)]));
                for (const p of players) {
                    for (const c of this.cellsNear(p, this.visionOf(p))) {
                        const k = this.key(c.x, c.y);
                        if (sight && !sight.has(k)) continue;
                        if (!c.way.bridge) {
                            direct?.add(k);
                        } else if (this.canSee(p, c, undefined, c.way)) {
                            if (!via.has(c.way.bridge.id)) via.set(c.way.bridge.id, new Set());
                            via.get(c.way.bridge.id).add(k);
                        }
                    }
                }
                this._through = {via, direct, remote};
                this._throughKey = fullKey;
                this._throughSight = sight;
            }
            return this._through;
        },
        
        /*  Where your pieces look from, for making the map where they could see (see the tile
            generators' piecesMoved): [{x, y, piece}], each of your pieces where it is, and,
            for each joined bridge it could see, where it would be on the twin's side (moved
            by the bridge's offset), so what it would see through the bridge is there before
            it goes through. And while one's going through a teleporter, where it's going (see
            Movement.teleportStep: arrival, {x, y, piece}), so it's made before it lands. And
            your pieces on other maps that could see through a bridge to this one, where
            they'd be here. */
        lookouts: function() {
            const bridges = this.gameMap.bridges,
                out = this.arrival ? [{...this.arrival}] : [];
            for (const p of this.piecesOf('player')) {
                out.push({x:p.x, y:p.y, piece:p});
                if (!bridges.byId.size) continue;
                const r = this.visionOf(p);
                for (const b of bridges.byId.values()) {
                    if (b.twin && b.cells.some(c => hexDist(p, c) <= r)) {
                        out.push({x:p.x + b.move[0], y:p.y + b.move[1], piece:p});
                    }
                }
            }
            // (Your pieces on other maps that could see through a bridge to this one: where
            // they'd be here, see seenAcross)
            for (const b of bridges.byId.values()) {
                if (!b.remote) continue;
                const {mapId, twin, move:[mx, my]} = b.remote;
                for (const p of this.allPiecesOf('player').filter(q => q.mapId === mapId)) {
                    if (twin.cells.some(c => hexDist(p, c) <= this.visionOf(p))) {
                        out.push({x:p.x - mx, y:p.y - my, piece:p});
                    }
                }
            }
            return out;
        },
        
        /*  How far piece p sees: the visionRadius rule's (of its stats as they are now: see
            Needs.statVars), at least 1. Remembered for each piece till something it comes
            of changes (its level, its stats, its needs' levels, the rules): working it out
            (its needs' stats, the rule) costs, and cellsInSight (so inSight, which loops
            ask cell by cell) asks it of each of your pieces every time. */
        visionOf: function(p) {
            const rules = this.gameMap.rules,
                sig = [p.level, ...STATS.map(s => p.stats?.[s]), ...NEEDS.map(n => this.needLevel(p, n))].join(),
                cache = this._visionCache ??= new Map(),
                was = cache.get(p.id);
            if (was?.sig === sig && was.rules === rules && was.rule === rules.visionRadius) return was.radius;
            const radius = Math.max(1, this.statRule('visionRadius', p));
            cache.set(p.id, {sig, rules, rule:rules.visionRadius, radius});
            return radius;
        },
        
        // Can piece a see cell b, within its vision radius (see visionOf)? Solids along the line
        // between them shorten the sight past them: what's left of it (the radius less the
        // distance to the solid) is cut to the share the solid lets through (seeThrough).
        // So an opaque solid blocks it; one 50% opaque halves what's left. Along an edge
        // the clearer of the cells on either side counts. The end cells don't count, so
        // solid cells themselves can be seen. through(x, y) is seeThrough, or the same
        // remembered (see cellsInSight). way: the way from a to b (see Terrain.wayTo: through a
        // bridge, the cells past its face are on its twin's side).
        canSee: function(a, b, through = (x, y) => this.seeThrough(x, y), way = this.wayTo(a, b)) {
            const dist = way.dist;
            let range = this.visionOf(a);
            for (let i = 1; i < dist && range >= dist; i++) {
                lineCell(way, a, i, 1, LEFT);
                lineCell(way, a, i, -1, RIGHT);
                range = i + (range - i) * Math.max(through(LEFT[0], LEFT[1]), through(RIGHT[0], RIGHT[1]));
            }
            return range >= dist;
        },
        
        // The line of fire from piece a to cell b (a shot, a throw, or a reach past the
        // cells next to it: see Attacks.js): null if it's blocked, else {pieces, cover},
        // the pieces in the way and the cover of the fixtures in the way (see
        // Fixtures.js: cover). A cell blocks it if it's a solid, or nothing can be seen
        // through it (a shut door); along an edge the better of the cells on either side
        // counts (one not blocking, then one with less in the way). The end cells don't
        // count. way: as canSee's.
        lineOfFire: function(a, b, way = this.wayTo(a, b)) {
            const dist = way.dist,
                cell = ([x, y]) => {
                    const tile = this.gameMap.tiles.get(this.key(x, y)),
                        q = this.pieceAt(x, y),
                        f = this.gameMap.fixtures.get(this.key(x, y));
                    return tile?.kind === TILE_TYPE_SOLID || this.seeThrough(x, y) <= 0 ? null : {
                        pieces:q && q.id !== a.id ? 1 : 0, cover:f ? Math.max(0, this.fixtureValue(f, 'cover') || 0) : 0
                    };
                },
                worse = c => c ? c.pieces * 1000 + c.cover : Infinity;
            let pieces = 0, cover = 0;
            for (let i = 1; i < dist; i++) {
                lineCell(way, a, i, 1, LEFT);
                lineCell(way, a, i, -1, RIGHT);
                const l = cell(LEFT), r = cell(RIGHT), c = worse(l) <= worse(r) ? l : r;
                if (!c) return null;
                pieces += c.pieces;
                cover += c.cover;
            }
            return {pieces, cover};
        },
        
        // The share of sight that gets through (x, y): 1, or for a solid, 1 less its
        // opacity (Solids.js); none for a solid of an unknown subtype. A fixture there lets
        // through 1 less its opacity of that (Fixtures.fixtureOpacity).
        seeThrough: function(x, y) {
            const tile = this.gameMap.tiles.get(this.key(x, y)),
                f = this.gameMap.fixtures.get(this.key(x, y));
            return (tile?.kind === TILE_TYPE_SOLID ? 1 - (pkg.solids.get(tile.subtype)?.opacity ?? 100) / 100 : 1) *
                (f ? 1 - this.fixtureOpacity(f) / 100 : 1);
        },
        
        // Whether cell (x, y) is in your sight (everything is, without fog).
        inSight: function(x, y) {
            const sight = this.cellsInSight();
            return !sight || sight.has(this.key(x, y));
        }
    });
})(hc);
