/*  Fog of war (a module included in Game): which cells your pieces can see, worked
    out again only when something it depends on changes, and which cells they've seen.
    
    Sight goes over the ground (terrain stage 3d): a cell is seen if the line from a
    piece's eyes (see Terrain.eyeOf: how tall its species is, the eyeHeight rule) to its
    ground passes above the ground of every cell between (see canSee). So a rise hides
    what's behind it, and what's on it; a hollow hides what's in it from afar; and high
    ground sees over lower ground. Walls (tall) are seen over it, and block by their
    opacity as ever; holes don't block it. What's in the air is in the way too, smoke above
    all (Maynard, 12-23: see Gases.airThrough): along the line, round the eyes, and round
    what's looked at, so what's in thick smoke isn't seen but from next to it, nor sees out;
    where it's only that that hides a cell is known (see isClouded), so the smoke's seen.
    What's under the sky by day is seen from twice as far (Maynard, 12-29: see sunTimes), by
    your pieces and enemies alike, in from the dark of a cave too; what's in the cave isn't,
    from outside. No light but the sun's does that. A line of fire goes over the ground the same
    way, to the middle of what it's aimed at (see lineOfFire). */
(pkg => {
    'use strict';
    
    const {
        cfg:{VISION},
        STATS, NEEDS, TERRAIN_STEPS_PER_METER:STEPS,
        hex:{keysNear, lineCellInto, dist:hexDist}
    } = pkg,
        
        // The i-th cell along way from a (see Terrain.wayTo), into out: straight, or through
        // a bridge (see bridges.lineCell).
        lineCell = (way, a, i, nudge, out) => way.bridge ? pkg.bridges.lineCell(way, a, i, nudge, out) :
            lineCellInto(a, way.to, way.dist, i, nudge, out),
        
        // Cells along the two sides of a line of sight (see canSee), filled in each time.
        LEFT = [0, 0],
        RIGHT = [0, 0],
        
        // How high a line of fire at a fixture aims, above its ground (see aimTop), meters
        FIXTURE_AIM = 0.5;
    
    pkg.Sight = new JS.Module('Sight', {
        // Keys of the cells in sight of a player piece, or null when fog of war is off.
        // Once the game is over, every cell that has been seen counts as in sight, so the
        // board you'd found can be seen at the end (and Render shows every enemy). Cells in
        // sight are added to seenCells, so what's on them stays shown after. Worked out
        // again only when something it depends on changes: piece positions, which of your
        // pieces are awake, how far each sees, or the terrain and fixtures (World.looks); and
        // then only for the pieces it's changed for (see seenFrom). Loops that look at many
        // cells ask it once, not inSight of each.
        cellsInSight: function() {
            if (!VISION.fog) return null;
            if (this.over) return this.gameMap.seenCells;
            // (Your pieces asleep see nothing: see Needs.js, Sleep.)
            // (In the current map and those bridged to it: see Game.nearPieces)
            const players = this.piecesOf('player').filter(p => !this.isAsleep(p)),
                // (Not the current map's: what your pieces see is the same whichever it is,
                // and the game goes from map to map in a turn, see Game.withMap; how far each
                // sees is in it, which its map's rules may say, and how high its eyes are)
                // (By day, too, how far the sun lets them see: see sunTimes)
                sun = this.sunNow(),
                sigs = players.map(p => this.key(p.x, p.y) + ':' + this.visionOf(p) + ':' + this.eyeOf(p) +
                    (sun > 1 ? ':' + sun + ':' + this.sunTimes(p.x, p.y) : '')),
                {looks, airs} = this.world,
                sightKey = [looks, airs, ...sigs].join(';');
            if (sightKey !== this._sightKey) {
                // (What each of them sees, and how each cell looks, kept while nothing that
                // may change them does: most often only one has moved. Those on maps not near
                // the current one too, for when it's theirs again)
                if (this._seers?.looks !== looks || this._seers.airs !== airs) {
                    this._seers = {looks, airs, cell:this.cellLooks(players[0]), by:new Map()};
                }
                const {cell, by} = this._seers, sight = new Set(), clouded = new Set();
                players.forEach((p, i) => {
                    if (by.get(p.id)?.sig !== sigs[i]) by.set(p.id, {sig:sigs[i], ...this.seenFrom(p, cell)});
                    const {cells, hidden} = by.get(p.id);
                    for (const k of cells) sight.add(k);
                    for (const k of hidden) clouded.add(k);
                });
                for (const k of sight) clouded.delete(k);
                this._clouded = clouded;
                for (const k of sight) this.gameMap.seenCells.add(k);
                // (What's remembered of a cell in sight is let go: see Terrain.seenTerrainAt,
                // Items.seenGroundAt, Fixtures.seenFixtureOn)
                const {remembered, rememberedGround, rememberedFixtures} = this.world;
                if (remembered.size) for (const k of sight) remembered.delete(k);
                if (rememberedGround.size) for (const k of sight) rememberedGround.delete(k);
                if (rememberedFixtures.size) for (const k of sight) rememberedFixtures.delete(k);
                this._sight = sight;
                this._sightKey = sightKey;
            }
            return this._sight;
        },
        
        /** @private What piece p sees, cell(x, y) how each cell looks (see lookOf): {cells (the
            keys of those in its sight, straight, and through bridges: see Terrain.cellsNear),
            hidden (of those that would be but for what's in the air)}. */
        seenFrom: function(p, cell) {
            const look = {vision:this.visionOf(p), eye:this.eyeOf(p), cell},
                murky = this.world.gases.size > 0, cells = [], hidden = [];
            for (const c of this.cellsNear(p, this.farthestOf(p))) {
                if (this.canSee(p, c, c.way, look)) {
                    cells.push(this.key(c.x, c.y));
                } else if (murky && this.canSee(p, c, c.way, {...look, clear:true})) {
                    hidden.push(this.key(c.x, c.y));
                }
            }
            return {cells, hidden};
        },
        
        /*  Your pieces with a trait for it (see Traits.js, stoneSense; not asleep) come to know
            the shape of what's round them, through walls: each cell within so many hexes is
            one you've seen (seenCells), out of sight, but not what lies on its ground (see
            Items.seenGroundAt), nor its fixtures (they're found by sight: see
            Fixtures.revealFixtures). */
        senseStone: function() {
            if (!VISION.fog || this.over) return;
            const {seenCells, rememberedGround, ground} = this.world;
            for (const p of this.piecesOf('player')) {
                const n = this.isAsleep(p) ? 0 : this.traitSum(p, 'stoneSense');
                if (!(n > 0)) continue;
                const sight = this.cellsInSight();
                for (const {x, y} of this.cellsNear(p, n)) {
                    const k = this.key(x, y);
                    if (seenCells.has(k) || sight.has(k)) continue;
                    seenCells.add(k);
                    if (ground.get(k)?.inventory.items.length) rememberedGround.set(k, {x, y, inventory:{items:[]}});
                }
            }
        },
        
        /*  What your pieces see through bridges (see Terrain.cellsNear): {via (bridge -> the
            keys of the cells seen through it, on its twin's side), from (bridge -> where
            the pieces that see through it are, [{x, y}]), direct (the keys of those seen
            straight, or null with fog of war off)}, for drawing the other side through a
            bridge (see Render.js). Worked out again only when where your pieces are, or
            what they see, changes. */
        seenThrough: function() {
            const bridges = this.world.bridges,
                sight = this.cellsInSight(),
                players = this.piecesOf('player').filter(p => !this.isAsleep(p)),
                key = [this.world.looks, this.world.airs, this.sunNow(),
                    ...players.map(p => this.key(p.x, p.y) + ':' + this.visionOf(p))].join(';');
            if (!bridges.byId.size) return {via:new Map(), from:new Map(), direct:sight};
            if (key !== this._throughKey || sight !== this._throughSight) {
                const via = new Map(),
                    from = new Map(),
                    direct = sight ? new Set() : null;
                for (const p of players) {
                    const look = this.lookOf(p);
                    for (const c of this.cellsNear(p, this.farthestOf(p))) {
                        const k = this.key(c.x, c.y),
                            b = c.way.bridge;
                        if (sight && !sight.has(k)) continue;
                        if (!b) {
                            direct?.add(k);
                        } else if (this.canSee(p, c, c.way, look)) {
                            if (!via.has(b)) {
                                via.set(b, new Set());
                                from.set(b, []);
                            }
                            via.get(b).add(k);
                            if (from.get(b).at(-1) !== p) from.get(b).push(p);
                        }
                    }
                }
                for (const [b, seers] of from) from.set(b, seers.map(p => ({x:p.x, y:p.y})));
                this._through = {via, from, direct};
                this._throughKey = key;
                this._throughSight = sight;
            }
            return this._through;
        },
        
        /*  Where your pieces look from, for making the maps where they could see (see the
            tile generators' piecesMoved, each its own map's): [{x, y, piece}], each of your
            pieces where it is, and, for each joined bridge it could see, where it would be
            on the twin's side (moved by the bridge's offset: on another map, for one to
            there), so what it would see through the bridge is there before it goes through.
            And while one's going through a teleporter, where it's going (see
            Movement.teleportStep: arrival, {x, y, piece}), so it's made before it lands. */
        lookouts: function() {
            const bridges = this.world.bridges,
                out = this.arrival ? [{...this.arrival}] : [];
            for (const p of this.allPiecesOf('player')) {
                out.push({x:p.x, y:p.y, piece:p});
                if (!bridges.byId.size) continue;
                const r = this.visionOf(p);
                for (const b of pkg.bridges.near(bridges, p)) {
                    if (b.twin && b.cells.some(c => hexDist(p, c) <= r)) {
                        out.push({x:p.x + b.move[0], y:p.y + b.move[1], piece:p});
                    }
                }
            }
            return out;
        },
        
        /*  How far piece p sees: the visionRadius rule's (of its stats as they are now: see
            Needs.statVars), at least 1. Remembered for each piece till something it comes
            of changes (its level, its stats, its needs' levels, its effects, the rules): working it out
            (its needs' stats, the rule) costs, and cellsInSight (so inSight, which loops
            ask cell by cell) asks it of each of your pieces every time. */
        visionOf: function(p) {
            const rules = this.gameMap.rules,
                sig = [
                    p.level, ...STATS.map(s => p.stats?.[s]), ...NEEDS.map(n => this.needLevel(p, n)),
                    ...(p.effects ?? []).map(e => e.id)
                ].join(),
                cache = this._visionCache ??= new Map(),
                was = cache.get(p.id);
            if (was?.sig === sig && was.rules === rules && was.rule === rules.visionRadius) return was.radius;
            const radius = Math.max(1, this.statRule('visionRadius', p));
            cache.set(p.id, {sig, rules, rule:rules.visionRadius, radius});
            return radius;
        },
        
        /*  How many times as far off what's under the sky can be seen now (see Daytime.js: 1 at
            night); and what's on cell (x, y), by that, if its map is (see GameMap: daylight). */
        sunNow: function() {return pkg.skyOf(this.turn).sees;},
        sunTimes: function(x, y) {
            const sun = this.sunNow();
            return sun > 1 && this.mapAt(x, y)?.daylight ? sun : 1;
        },
        
        /*  How far piece p could see anything from where it is: its vision (see visionOf), or by
            day, as far as it sees what's under the sky, if it is, or sees out to it through a
            level bridge. */
        farthestOf: function(p) {
            const sun = this.sunNow(), vision = this.visionOf(p);
            if (!(sun > 1)) return vision;
            const lit = this.mapAt(p.x, p.y)?.daylight || pkg.bridges.near(this.world.bridges, p).some(({twin, cells}) =>
                twin && cells.some(c => hexDist(p, c) <= vision) && twin.cells.some(c => this.mapAt(c.x, c.y)?.daylight));
            return lit ? Math.floor(vision * sun) : vision;
        },
        
        // Can piece a see cell b, within its vision radius (see visionOf)? Walls along the line
        // between them shorten the sight past them: what's left of it (the radius less the
        // distance to the wall) is cut to the share the wall lets through (seeThrough).
        // So an opaque wall blocks it; one 50% opaque halves what's left. And the line
        // from a's eyes to b's ground (see lineEnd) must pass above the ground of each
        // cell between (sightTop). Along an edge the clearer of the cells on either side
        // counts, each taken as a whole: one whose ground is above the line lets nothing
        // through, so a line can't slip between a high cell and an opaque one (a building's
        // wall and its shut door). The end cells don't count, so walls themselves can be seen.
        // way: the way from a to b (see Terrain.wayTo: through a bridge, the cells past its
        // face are on its twin's side). look: how a sees (see lookOf), given by those that ask
        // cell after cell, with what's worked out for each cell remembered (see cellsInSight).
        // What's under the sky by day is in it from further (see sunTimes). What's in the air
        // cuts it likewise: from a's own cell on, in each between, and half of b's; next to it,
        // or with look's clear, it doesn't.
        canSee: function(a, b, way = this.wayTo(a, b), look = this.lookOf(a)) {
            const dist = way.dist,
                {cell, eye} = look;
            let range = look.vision * this.sunTimes(b.x, b.y);
            if (range < dist) return false;
            const end = dist > 1 ? this.lineEnd(a, b, way, (x, y) => cell(x, y).ground) : 0;
            const murky = dist > 1 && !look.clear;
            if (murky) range = 0.5 + (range - 0.5) * (cell(a.x, a.y).air ?? 1);
            for (let i = 1; i < dist && range >= dist; i++) {
                lineCell(way, a, i, 1, LEFT);
                lineCell(way, a, i, -1, RIGHT);
                const l = cell(LEFT[0], LEFT[1]),
                    r = LEFT[0] === RIGHT[0] && LEFT[1] === RIGHT[1] ? l : cell(RIGHT[0], RIGHT[1]),
                    line = eye + (end - eye) * i / dist,
                    through = Math.max(l.ground > line ? 0 : murky ? l.through * l.air : l.through, r.ground > line ? 0 : murky ? r.through * r.air : r.through);
                if (through <= 0) return false;
                range = i + (range - i) * through;
            }
            if (murky && range >= dist) range = dist - 0.5 + (range - dist + 0.5) * cell(b.x, b.y).air;
            return range >= dist;
        },
        
        /*  Whether what's in the air is all that keeps piece a from seeing cell b (see canSee,
            wayTo). */
        isHiddenByAir: function(a, b, way = this.wayTo(a, b)) {
            if (!this.world.gases.size || way.dist < 2) return false;
            const look = this.lookOf(a);
            return !this.canSee(a, b, way, look) && this.canSee(a, b, way, {...look, clear:true});
        },
        
        /*  Whether cell (x, y) would be in your sight but for what's in the air. */
        isClouded: function(x, y) {return !!this.cellsInSight() && !!this._clouded?.has(this.key(x, y));},
        
        /*  How piece a sees, for canSee: {vision (see visionOf), eye (how high its eyes are:
            see Terrain.eyeOf), cell(x, y) ({through (see seeThrough), ground (see
            sightTop), air (see Gases.airThrough)}), clear (true to see through what's in the
            air, not given else)}. */
        lookOf: function(a) {
            return {vision:this.visionOf(a), eye:this.eyeOf(a), cell:(x, y) => this.cellLook(x, y)};
        },
        
        /** @private How cell (x, y) looks (see lookOf); and a cell(x, y) that remembers it for
            each it's asked of, for as long as it's used (while World.looks and airs are as
            they were), near cell at ({x, y}, if given). */
        cellLook: function(x, y) {
            return {through:this.seeThrough(x, y), ground:this.sightTop(x, y), air:this.airThrough(x, y)};
        },
        cellLooks: function(at) {
            const cells = new Map(), {key} = keysNear(at?.x ?? 0, at?.y ?? 0);
            return (x, y) => {
                const k = key(x, y);
                let v = cells.get(k);
                if (v === undefined) {
                    v = this.cellLook(x, y);
                    // (An updraft's goes by whether it blows, and anything's on it: see sightTop)
                    const f = this.world.fixtures.get(this.key(x, y));
                    if (!(f && this.fixtureType(f).lifts)) cells.set(k, v);
                }
                return v;
            };
        },
        
        /*  How high the ground on (x, y) is, for lines of sight and fire, in meters from its
            map's base: open ground's top; none (-Infinity) on a wall or a hole, which a line
            passes as its opacity lets it (see seeThrough). */
        sightTop: function(x, y) {
            // (A ramp's deck: see FixtureKinds.js, ramp)
            const ramp = this.rampAt(x, y), lift = ramp ? null : this.liftAt(x, y);
            if (ramp) return this.rampTop(ramp) / STEPS;
            if (lift && this.pieceAt(x, y)) return this.liftTop(lift) / STEPS; // (what's on an updraft: see Winds.js)
            const t = this.terrainAt(x, y);
            if (!t) return 0;
            return (this.mapAt(x, y) ?? this.gameMap).classOf(t) === 'ground' ? (t.top ?? 0) / STEPS : -Infinity;
        },
        
        /** @private How high the end of a line from piece a to cell b is (way: see canSee),
            in meters from its map's base: b's ground (ground(x, y): see sightTop); a wall's
            above anything (it's tall); a hole's, its rim nearest a (the lower of the cells
            before it along the line, if either is open ground; else above anything). */
        lineEnd: function(a, b, way, ground) {
            const top = ground(b.x, b.y);
            if (top > -Infinity) return top;
            if (!this.isBottomless(b.x, b.y)) return Infinity;
            lineCell(way, a, way.dist - 1, 1, LEFT);
            lineCell(way, a, way.dist - 1, -1, RIGHT);
            return Math.min(...[ground(LEFT[0], LEFT[1]), ground(RIGHT[0], RIGHT[1])].filter(v => v > -Infinity));
        },
        
        /** @private How high a line of fire from piece a aims at cell b (way: see canSee),
            in meters from its map's base: the end of the line (see lineEnd), and the middle
            of the piece on it (b itself, if it's one: see Characters.heightOf; floating, see
            Swimming.floatOf), or a fixture's, FIXTURE_AIM up. */
        aimTop: function(a, b, way, ground) {
            const end = this.lineEnd(a, b, way, ground),
                q = b.species !== undefined ? b : this.pieceAt(b.x, b.y);
            return end + (q ? this.floatOf(q, b.x, b.y) + this.heightOf(q) / 2 : this.gameMap.fixtures.has(this.key(b.x, b.y)) ? FIXTURE_AIM : 0);
        },
        
        // The line of fire from piece a to cell b (a shot, a throw, or a reach past the
        // cells next to it: see Attacks.js): null if it's blocked, else {pieces, cover},
        // the pieces in the way and the cover of the fixtures in the way (see
        // FixtureKinds.js: cover). A cell blocks it if it's a wall, nothing can be seen
        // through it (a shut door), or its ground is above the line from a's eyes to the
        // middle of what's on b (see aimTop); along an edge the better of the cells on
        // either side counts (one not blocking, then one with less in the way). The end
        // cells don't count. way: as canSee's.
        lineOfFire: function(a, b, way = this.wayTo(a, b)) {
            const dist = way.dist,
                ground = (x, y) => this.sightTop(x, y),
                eye = this.eyeOf(a),
                aim = dist > 1 ? this.aimTop(a, b, way, ground) : 0,
                cell = ([x, y], over) => {
                    const q = this.pieceAt(x, y),
                        f = this.gameMap.fixtures.get(this.key(x, y));
                    return this.isWall(x, y) || this.seeThrough(x, y) <= 0 || ground(x, y) > over ? null : {
                        pieces:q && q.id !== a.id ? 1 : 0, cover:f ? Math.max(0, this.fixtureValue(f, 'cover') || 0) : 0
                    };
                },
                worse = c => c ? c.pieces * 1000 + c.cover : Infinity;
            let pieces = 0, cover = 0;
            // (The steady winds it goes through, for a shot: see Winds.windOnShot)
            let winds = this.windAt(b.x, b.y) ? [[b.x, b.y]] : null;
            for (let i = 1; i < dist; i++) {
                const over = eye + (aim - eye) * i / dist;
                lineCell(way, a, i, 1, LEFT);
                lineCell(way, a, i, -1, RIGHT);
                const l = cell(LEFT, over), r = cell(RIGHT, over), c = worse(l) <= worse(r) ? l : r;
                if (!c) return null;
                pieces += c.pieces;
                cover += c.cover;
                const [x, y] = c === l ? LEFT : RIGHT;
                if (this.windAt(x, y)) (winds ??= []).push([x, y]);
            }
            return winds ? {pieces, cover, winds} : {pieces, cover};
        },
        
        // The share of sight that gets through (x, y): 1, or for a wall, 1 less its solid's
        // opacity (Solids.js); none for a wall of an unknown solid. A fixture there lets
        // through 1 less its opacity of that (Fixtures.fixtureOpacity).
        seeThrough: function(x, y) {
            const wall = this.wallAt(x, y),
                f = this.gameMap.fixtures.get(this.key(x, y));
            return (wall ? 1 - (this.solidOf(wall)?.opacity ?? 100) / 100 : 1) * (f ? 1 - this.fixtureOpacity(f) / 100 : 1);
        },
        
        // Whether cell (x, y) is in your sight (everything is, without fog). (For many, ask
        // cellsInSight once.)
        inSight: function(x, y) {
            const sight = this.cellsInSight();
            return !sight || sight.has(this.key(x, y));
        }
    });
})(hc);
