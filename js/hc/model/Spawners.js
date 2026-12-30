/*  Creature generators and what they spawn (Maynard, 12-11, after Gauntlet's generators),
    a module included in Game: each turn, each creature generator in the current map has
    its turn (tickSpawners: see LocalizedSpawnGenerator.js); and what one spawns stays near
    it, going after only those of your pieces near it (leashTargets: see SquadAI.js, which
    has a squad with nobody to go after wander near it).
    
    An enemy's leash (piece.leash, saved with it: see LocalizedSpawnGenerator.tick), {x, y,
    wander, aggro, guard}: the cell of the generator that spawned it (where it is in the
    world); how far from there it wanders while it has nobody to go after; how far from
    there one of your pieces can be for it to go after it; and whether it guards the
    generator. While the generator's threatened (one of your pieces is within GUARD_REACH
    of it, or struck it last turn or this), a guard goes after what's threatening it,
    however far from it that is, and nothing else. A generator that's gone threatens
    nothing, and what it spawned keeps to where it was. A squad goes by its top piece's
    leash. */
(pkg => {
    'use strict';
    
    const GUARD_REACH = 2,  // how near a generator one of your pieces threatens it (steps)
        MAP_FAR = 400,      // how far off a map's cells are looked for, at most (steps)
        GUARD_MEMORY = 1;   // for how many turns one of your pieces that struck it threatens it
    
    pkg.Spawners = new JS.Module('Spawners', {
        /*  Each creature generator in the current map has its turn (see
            LocalizedSpawnGenerator.tick), at the end of the turn. One that crumbles is gone
            once it's made its last; any other stands there, spent (Maynard, 12-28). */
        tickSpawners: function() {
            const m = this.gameMap;
            for (const f of [...this.fixturesToTick(m).spawners]) {
                if (m.fixtures.get(this.key(f.x, f.y)) !== f) continue;
                const made = m.localizedSpawnGenerator.tick(f);
                if (!this.isSpent(f)) continue;
                const {spawner, name} = this.fixtureType(f);
                if ((made || spawner.crumbles) && f.revealedAt != null) {
                    this.logCombat({kind:'generator-spent', what:name, crumbles:spawner.crumbles});
                }
                if (spawner.crumbles) {
                    this.removeFixture(f);
                    this.world.changed();
                }
            }
        },
        
        /*  Whether fixture f is a creature generator that's made all it will. */
        isSpent: function(f) {
            return !!this.fixtureType(f).spawner && f.holds > 0 && (f.spawned ?? 0) >= f.holds;
        },
        
        /*  The cells of generator f's map (made, as TileGenerator.isMade has it) that one it
            made could have walked to, n hexes from it at least, and from any of your pieces:
            [{x, y}] (in the world: see LocalizedSpawnGenerator.abroad). Which can be walked to
            is worked out once, as the map's nests are placed, or when it's first wanted. */
        cellsAbroad: function(f, n) {
            const m = this.mapAt(f.x, f.y), players = this.piecesOf('player');
            m._walkable ??= [...this.distanceField([f], MAP_FAR).keys()].map(pkg.keyCell);
            return m._walkable.map(([x, y]) => ({x, y}))
                .filter(c => pkg.hexDist(c, f) >= n && this.mapAt(c.x, c.y) === m && m.isMade(c.x, c.y) && !players.some(p => this.cellDist(p, c) < n));
        },
        
        /*  Piece p's leash (see above), or null if it has none (or it doesn't make sense). */
        leashOf: function(p) {
            const l = p?.leash;
            return pkg.isObj(l) && [l.x, l.y, l.wander, l.aggro].every(Number.isFinite) ? l : null;
        },
        
        /*  Those of your pieces (in the current map and those bridged to it) that enemy e
            goes after: with a leash, those within its aggro of its generator's cell, or
            those threatening the generator, for a guard while there are any (see above);
            without, all of them. One that eats metal goes by its own rule: see
            Devourers.preyOf. */
        leashTargets: function(e) {
            if (this.eatsOf(e)) return this.preyOf(e);
            const leash = this.leashOf(e),
                players = this.piecesOf('player');
            if (!leash) return players;
            const home = {x:leash.x, y:leash.y},
                threats = leash.guard ? this.threatsTo(home) : [];
            return threats.length ? threats : players.filter(p => this.cellDist(p, home) <= leash.aggro);
        },
        
        /*  The creature generators you know of (see Fixtures.fixtureAt) in your sight (or,
            without fog, those on the current map), but those whose spawn roams free (they
            don't fight for it: see FixtureKinds.js, spawner): each an enemy in sight, for what stops
            for one, near enough to matter (see Stealth.enemiesNear; Maynard, 12-11):
            collecting, Go to and Explore (see Collect.js, AutoPilot.js). */
        generatorsInSight: function() {
            const sight = this.cellsInSight();
            return (sight ? [...this.maps.values()] : [this.gameMap]).flatMap(m => this.fixturesToTick(m).spawners)
                .filter(f => f.revealedAt != null && !this.fixtureType(f).spawner.free && (!sight || sight.has(this.key(f.x, f.y))) && this.isNearYou(f.x, f.y));
        },
        
        /*  Those of your pieces threatening the creature generator on cell home ({x, y}): within
            GUARD_REACH of it, or one that struck it within GUARD_MEMORY turns (see
            Fixtures.damageFixture); none if there's no generator there. */
        threatsTo: function(home) {
            const f = this.gameMap.fixtures.get(this.key(home.x, home.y));
            if (!f || !this.fixtureType(f).spawner) return [];
            return this.piecesOf('player').filter(p => this.cellDist(p, home) <= GUARD_REACH ||
                (p.id === f.hitBy && this.turn - f.hitAt <= GUARD_MEMORY));
        }
    });
})(hc);
