/*  A creature generator's spawning (Maynard, 12-11, after Gauntlet's generators): a
    fixture whose kind has a spawner (see Fixtures.js: spawner) makes enemies near it while
    one of your pieces is near, till it's broken. Each turn of its map (see
    Spawners.tickSpawners) it's one of these, made for the fixture, working in its map's own
    cells as the map's spawn generators do (see MapComponent.js); what it keeps is on the
    fixture, saved with it: spawned, how many it's made, and spawnIn, the turns till the
    next.
    
    While one of your pieces is within its activeRange (on its map, or through a level
    bridge), its countdown goes down a turn, unless as many of what it's made are alive as
    its maxActive (on any map; 0, no limit): then it waits till one's dead. At 0 it spawns
    what its spawns picks (by weight) on the first free cell (see SpawnGenerator.spawnGroup:
    clear of your pieces) of those within its spawnDistance of it, in a random order, so you
    can see it come up; and its countdown is its spawnRate again (turns, or a formula of
    spawnCount, how many it's made, activeCount, how many of them are alive, and level, your
    highest piece's level; at least 1). With nowhere to put it (your pieces too near, say),
    it tries again next turn. The first time it's active its countdown starts at its
    spawnRate. Once it's made its maxSpawned (0, no limit) it makes no more.
    
    One that's free (Maynard, 12-27: the Skarumam's) spawns wherever your pieces are on its
    map, and what it spawns isn't leashed to it, but roams the map (piece.from, {x, y}, its
    cell, to know it by), as many levels over its kind's as the map's other enemies are. Its
    maxSpawned can be [least, most], rolled for each (f.holds, saved); and once it's made the
    last of them, a free one is gone (see Spawners.tickSpawners). As many of its first as its
    maxActive come at once, not after its spawnRate, and have been about for a while
    (Maynard, 12-28: found next to it, they'd only just come out): they start ABROAD hexes from it at least, and from your pieces, anywhere on
    the map (see abroad). The rest come out of it.
    
    Its spawns can be a list, taken in turn (Maynard, 12-28: a Skarumam, then a larva...).
    
    What it spawns is leashed to it (piece.leash, saved with the piece: see Spawners.js):
    {x, y}, its cell, where it is in the world; and each piece's own wander and aggro,
    rolled from its wanderRange and aggroRange, and guard, whether it guards it (its
    protectGenerator in a hundred of them). And each is worth what its xpProgression says
    (piece.xpValue: Maynard, 12-11, so a generator can't be farmed), of xp, what its kind's
    worth, and spawnCount, how many it made before it (see xpOf). */
(pkg => {
    'use strict';
    
    const {hexDist, rollBetween, SPAWNER_VARS, SPAWN_XP_VARS, XP_UNIT} = pkg,
        ABROAD = 20,        // (See above)
        RATE_MAX = 1000000; // (A spawnRate that comes to more, or to nothing: this many turns)
    
    pkg.LocalizedSpawnGenerator = new JS.Class('LocalizedSpawnGenerator', pkg.SpawnGenerator, {
        // Life Cycle //////////////////////////////////////////////////////////
        /*  For fixture f, in map in play m, in game. */
        initialize: function(game, m, f) {
            this.callSuper(game, {});
            this.mapCells = m.mapCells;
            this.fixture = f;
            this.spawner = game.fixtureType(f).spawner;
        },
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Its turn (see above): the pieces it spawned, or null. */
        tick: function() {
            const f = this.fixture,
                s = this.spawner,
                mc = this.mapCells,
                home = mc.where(f);
            if (!s) return null;
            const most = f.holds ??= typeof s.maxSpawned === 'number' ? s.maxSpawned :
                rollBetween(s.maxSpawned.min, s.maxSpawned.max, this.game.rngFor('spawner-holds', f.x, f.y));
            if ((most && (f.spawned ?? 0) >= most) ||
                !(s.free || mc.nearPlayers().some(p => mc.cellDist(p, home) <= s.activeRange))) return null;
            f.spawned ??= 0;
            f.spawnIn ??= s.free ? 1 : this.rate();
            if (s.maxActive && this.activeCount() >= s.maxActive) return null;
            f.spawnIn = Math.max(0, f.spawnIn - 1);
            if (f.spawnIn > 0) return null;
            const rng = this.game.rngFor('spawner', f.x, f.y, f.spawned),
                id = s.inTurn ? s.inTurn[f.spawned % s.inTurn.length] : pkg.attrs.pick(s.spawns, rng),
                spots = s.free && f.spawned < s.maxActive ? [...this.abroad(rng), ...this.spots(rng)] : this.spots(rng),
                pieces = id ? this.spawnGroup(id, spots) : null;
            if (pieces) {
                this.game.setUnaware(pieces, s.free ? 'roam' : 'leash'); // (see Stealth.js)
                for (const p of pieces) {
                    if (s.free) {
                        p.from = {x:f.x, y:f.y};
                        this.game.raiseLevel(p, mc.map.spawnGenerator?.attrs?.enemyLevels ?? 0);
                    } else p.leash = {
                        x:f.x, y:f.y,
                        wander:rollBetween(s.wanderRange.min, s.wanderRange.max, rng),
                        aggro:rollBetween(s.aggroRange.min, s.aggroRange.max, rng),
                        guard:rng() * 100 < s.protectGenerator
                    };
                    p.xpValue = this.xpOf(p.xpValue ?? 0, f.spawned);
                }
                f.spawned++;
                f.spawnIn = this.rate();
            }
            return pieces;
        },
        
        /*  What one it spawns is worth (xp, hundredths: see Characters.js, xpValue), by its
            xpProgression, for one worth xp (hundredths) as its kind says, the spawnCount'th
            it's made (from 0): its points, as hundredths, not below 0. */
        xpOf: function(xp, spawnCount) {
            const e = this.spawner.xpProgression,
                v = typeof e === 'number' ? e : pkg.attrs.evaluate(e, SPAWN_XP_VARS, {xp:xp / XP_UNIT, spawnCount});
            return Number.isFinite(v) ? Math.max(0, Math.round(v * XP_UNIT)) : 0;
        },
        
        /*  How many of what it's made are alive, on any map. */
        activeCount: function() {
            const f = this.fixture;
            return [...this.game.pieces.values()].map(p => p.leash ?? p.from).filter(at => at?.x === f.x && at.y === f.y).length;
        },
        
        /*  The turns till it spawns again, by its spawnRate, from now: at least 1. */
        rate: function() {
            const s = this.spawner,
                v = typeof s.spawnRate === 'number' ? s.spawnRate :
                    pkg.isObj(s.spawnRate) ? rollBetween(s.spawnRate.min, s.spawnRate.max, this.game.rngFor('spawner-rate', this.fixture.x, this.fixture.y, this.fixture.spawned ?? 0)) : pkg.attrs.evaluate(s.spawnRate, SPAWNER_VARS, {
                    spawnCount:this.fixture.spawned ?? 0, activeCount:this.activeCount(), level:Math.max(1, this.game.maxLevel())
                });
            return Number.isFinite(v) ? Math.min(RATE_MAX, Math.max(1, Math.round(v))) : RATE_MAX;
        },
        
        /*  Where one it spawned a while ago may have got to (its map's cells: see above),
            in a random order (by rng), as many as are worth trying. */
        abroad: function(rng) {
            const mc = this.mapCells;
            return this.shuffled(this.game.cellsAbroad(this.fixture, ABROAD), rng).slice(0, 40).map(c => mc.where(c)).map(({x, y}) => [x, y]);
        },
        
        /*  List cells in a random order (by rng), itself. */
        shuffled: function(cells, rng) {
            for (let i = cells.length - 1; i > 0; i--) {
                const j = Math.floor(rng() * (i + 1));
                [cells[i], cells[j]] = [cells[j], cells[i]];
            }
            return cells;
        },
        
        /*  Where what it spawns may come up (its map's cells): those within its
            spawnDistance of it, in a random order (by rng). */
        spots: function(rng) {
            const {min, max} = this.spawner.spawnDistance,
                home = this.mapCells.where(this.fixture);
            return this.shuffled(pkg.hex.disk(home.x, home.y, max).filter(c => hexDist(c, home) >= min).map(c => [c.x, c.y]), rng);
        }
    });
})(hc);
