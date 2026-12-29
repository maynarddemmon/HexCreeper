/*  The "caverns" spawn generator, for the caverns tile generator (or any with regionAt and
    makeRegion): enemies wait in the caverns and tunnels. The first time one of your pieces
    goes into a cavern or tunnel (not the one you start in), there's a chance a band of
    enemies is there: cavernSpawnChance or tunnelSpawnChance to start with, then going up
    or down by its modifier each time (...OnSuccess after a band spawns, ...OnFailure after
    none does), from 0 to 100. What spawns is picked from challengeTable by how much of a
    challenge it should be, enemyChallenge, a formula of
        level    your highest piece level
        levels   your pieces' levels, all together
        distance how far from the start (in steps) the piece that went in is
        size     how many cells the cavern or tunnel has
    rounded to a whole number. It spawns where you can't see, as far from the piece that
    went in as it can (else as far from your pieces as it can), clear of your pieces. It
    hasn't noticed them (Maynard, 12-27: see Stealth.js), and stays there, roams, or roams
    till it finds a place of its own, by bandsPost, bandsRoam and bandsSettle, a weight for
    each (all 0: it comes for them at once). */
(pkg => {
    'use strict';
    
    const {
            attrs:{num, expr, tiers, evaluate, pick, pickTier},
            hexDist, clamp,
            VAR_LEVEL
        } = pkg,
        {cellOf} = pkg.hex,
        CHALLENGE_VARS = [VAR_LEVEL, 'levels', 'distance', 'size'],
        KINDS = ['cavern', 'tunnel'],
        // The enemies and groups a table can name
        enemyOptions = () => [...pkg.enemies.list(), ...pkg.enemyGroups.list()].map(e => ({value:e.id, label:e.name}));
    
    pkg.CavernsSpawnGenerator = new JS.Class('CavernsSpawnGenerator', pkg.SpawnGenerator, {
        // Class Methods and Attributes ////////////////////////////////////////
        extend: {
            ATTRS:[
                num('cavernSpawnChance', 65, 0, 100),                  // the chance a band is in a cavern, to start with
                num('tunnelSpawnChance', 45, 0, 100),                  // and in a tunnel
                num('cavernSpawnChanceModifierOnSuccess', -5, -100, 100), // how the chance changes after a band spawns in a cavern
                num('cavernSpawnChanceModifierOnFailure', 25, -100, 100),  // or after none does
                num('tunnelSpawnChanceModifierOnSuccess', 0, -100, 100),  // and in a tunnel
                num('tunnelSpawnChanceModifierOnFailure', 15, -100, 100),
                expr('enemyChallenge', 'level + floor(levels / 3) + floor(distance / 50)', CHALLENGE_VARS),
                // How many levels higher than their kind's its enemies are (Maynard, 12-25)
                num('enemyLevels', 0, 0, 50),
                // How its bands spend their time till they notice your pieces (see above)
                num('bandsPost', 1, 0, 100), num('bandsRoam', 1, 0, 100), num('bandsSettle', 1, 0, 100),
                tiers('challengeTable', [
                    {min:0,  max:2,  table:{creeper:25, goblin:50, goblin_reaver:15, goblin_slinger:10}},
                    {min:3,  max:4,  table:{
                        creeper:10, goblin:10, goblin_reaver:15, goblin_slinger:10, goblin_bomber:5, goblin_pair:50
                    }},
                    {min:5,  max:6,  table:{
                        goblin_reaver:10, hobgoblin:10, hobgoblin_spearman:10, goblin_bomber:10, goblin_pair:25,
                        goblin_trio:25, goblin_skirmishers:10
                    }},
                    {min:7,  max:8,  table:{
                        hobgoblin_reaver:10, hobgoblin_spearman:10, goblin_trio:25, goblin_skirmishers:20,
                        goblin_bombers:20, orc:15
                    }},
                    {min:9,  max:12, table:{
                        hobgoblin_reaver:15, goblin_pack:25, goblin_skirmishers:10, hobgoblin_line:15, orc_archer:10,
                        orc_band:25
                    }},
                    {min:13, max:16, table:{goblin_pack:25, hobgoblin_line:25, orc_band:20, ogre:15, ogre_band:15}},
                    {min:17, max:20, table:{
                        goblin_pack:20, goblin_horde:10, hobgoblin_line:15, ogre_band:30, orc_warband:25
                    }},
                    {min:21,         table:{goblin_horde:30, orc_warband:40, ogre_band:30}}
                ], enemyOptions)
            ]
        },
        
        // Life Cycle //////////////////////////////////////////////////////////
        initialize: function(game, attrs) {
            this.callSuper(game, attrs);
            this.chance = {cavern:this.attrs.cavernSpawnChance, tunnel:this.attrs.tunnelSpawnChance};
            this.entered = new Set(); // the ids of the caverns and tunnels your pieces have been in
        },
        
        // Methods /////////////////////////////////////////////////////////////
        exportState: function() {
            return {chance:{...this.chance}, entered:[...this.entered]};
        },
        
        importState: function(state) {
            for (const kind of KINDS) {
                const c = state?.chance?.[kind];
                if (Number.isFinite(c)) this.chance[kind] = clamp(c, 0, 100);
            }
            if (Array.isArray(state?.entered)) {
                this.entered = new Set(state.entered.filter(id => typeof id === 'string'));
            }
        },
        
        piecesMoved: function() {
            const tg = this.mapCells.map.tileGenerator;
            if (tg.regionAt) {
                // (Its own map's, where they are on it: see MapCells.js)
                for (const p of this.mapCells.players()) {
                    const region = tg.regionAt(p.x, p.y);
                    if (region && !region.start && !this.entered.has(region.id)) {
                        this.entered.add(region.id);
                        this.roll(region, p);
                    }
                }
            }
        },
        
        /*  A piece of yours has gone into region (see regionAt) for the first time, at p ({x,
            y}, its map's cell): whether a band is there, and what it is. Returns the pieces
            spawned, or null. */
        roll: function(region, p) {
            const game = this.game,
                a = this.attrs,
                kind = region.kind,
                rng = game.rngFor('cave-spawn', region.id);
            let pieces = null;
            if (rng() * 100 < this.chance[kind]) {
                const challenge = Math.round(evaluate(a.enemyChallenge, CHALLENGE_VARS, {
                        level:Math.max(1, game.maxLevel()),
                        levels:game.totalLevels(),
                        distance:hexDist(p, {x:0, y:0}),
                        size:region.size
                    })),
                    id = Number.isFinite(challenge) ? pickTier(a.challengeTable, challenge, rng) : undefined;
                if (id) {
                    this.mapCells.map.tileGenerator.makeRegion(region);
                    // (What can leap, on a perch, if there's one: see CavernsPerches.js)
                    const spots = this.spots(region, p), tg = this.mapCells.map.tileGenerator,
                        leaps = !!tg.perchAt && (pkg.enemyTrees(id) ?? []).every(t => game.leapOf(game.probeOf(t.enemyId))),
                        high = ([x, y]) => tg.perchAt(x + ',' + y) > 0;
                    pieces = this.spawnGroup(id, leaps ? [...spots.filter(high), ...spots.filter(s => !high(s))] : spots);
                    const how = pieces && pick({post:a.bandsPost, roam:a.bandsRoam, settle:a.bandsSettle}, rng);
                    if (how) {
                        game.setUnaware(pieces, how);
                        game.goLurking(pieces); // (see Stealth.js)
                    }
                }
            }
            const change = a[kind + 'SpawnChanceModifierOn' + (pieces ? 'Success' : 'Failure')];
            this.chance[kind] = clamp(this.chance[kind] + change, 0, 100);
            return pieces;
        },
        
        /*  Where in region a band may go (its map's cells: see MapCells.js), best first: cells
            you can't see, farthest from p (the piece that went in, {x, y}) first; then the
            rest, farthest from your pieces first. */
        spots: function(region, p) {
            const mc = this.mapCells,
                players = mc.nearPlayers(),
                cells = [...region.cells].map(cellOf),
                fromP = ([x, y]) => hexDist(p, {x, y}),
                fromAll = ([x, y]) => Math.min(...players.map(q => hexDist(q, {x, y}))),
                sighted = mc.sighted(),
                hidden = cells.filter(([x, y]) => !sighted(x, y)),
                seen = cells.filter(([x, y]) => sighted(x, y));
            return [
                ...hidden.sort((c1, c2) => fromP(c2) - fromP(c1)),
                ...seen.sort((c1, c2) => fromAll(c2) - fromAll(c1))
            ];
        }
    });
    pkg.SpawnGenerator.register('caverns', pkg.CavernsSpawnGenerator);
})(hc);
