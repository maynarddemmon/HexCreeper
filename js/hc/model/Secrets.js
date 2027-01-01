/*  Secrets (a module included in Game; Maynard, 12-31): a cell that isn't what it looks like
    till it's found. "A wall is revealed to be a door. A wall is revealed to be an open passage. A
    floor is revealed to be a treasure cache or trap. A rock is revealed to be a chest."
    
    Till it's found, the cell is what it appears as, and not only to look at: the wall, the
    rock or the bare floor is what the map has there, and what's hidden is kept apart
    (World.secrets). So nothing that goes by what's on a cell (drawing, sight, routes, Explore,
    enemies, the pointer) can give it away, and none of it has to know of secrets. Found, what's
    hidden takes its place, for everybody: one of yours finding it does for all.
    
    A map's file gives a cell one, {"appearsAs", "height", "when", "difficulty", "behind",
    "resetPassiveCheck"}, with an entry of a layout's
    legend ("secret": see LayoutKit.js) or a fixture it puts at a place (see
    pkg.parsePlacedFixtures), what the cell is otherwise being what's hidden:
        appearsAs   what it looks like: a solid's id (a wall of it), or a fixture kind's. If
                    not given, bare floor.
        height      with a solid, how high it stands, in meters, where the rock about it isn't a
                    wall but high ground (the town's mountains); if not given, it's a wall.
        when        a condition of the quests' (see Quests.js): once it holds, you've been told,
                    and one of yours finds it as soon as the cell's in sight.
        difficulty  how hard it is to find, as a skill check's: DIFFICULTY if not given.
        behind      how hard it is for those behind it, on another map, through a level bridge (a
                    cave whose mouth is hidden in the mountain, from inside: Maynard, 1-1, "It
                    should be relatively easy from this direction"): difficulty, if not given.
        resetPassiveCheck   how many turns after yours last had it in sight they get a new
                    roll for it (see below): RESET if not given.
    
    Finding one by looking is by Perception, the searchChance rule's chance for each piece: of
    its Perception's value, the difficulty, how far off it is, how light it is there (to its
    eyes: see Light.js), and whether it's searching.
      - Passing by (Maynard: "a single passive roll per party per secret thing. We then use that
        value combined with each party members stats/skills and position"): one roll, for all of
        yours, made the first time it's in sight and kept (looks); it's found once the chance of
        one of yours that sees it comes to that. So it's getting nearer, or a light, that finds
        it, not waiting about, and it may be the scholar next to it, not the thief far off.
        Short of it by NEAR or less, who's nearest to it feels that something's off.
      - Searching (playerSearch), for an action: what's hidden on the piece's own hex and those
        round it (through a level bridge too), a new roll for each, each time, and likelier.
    What hides by its kind, not by a file (a trap: a fixture whose revealMode is hidden), is
    found the same ways, at DIFFICULTY.
    
    The enemies don't know of one either (Maynard: "Treat a tree of enemies just like a party"):
    a squad that's after you has a roll of its own for one that's in the way, and once it knows of
    it, goes through it if that's its way, which finds it for everybody.
    
    However it's hidden, it's found if what hides it is struck or dug into, or burns; and what's
    hidden in a floor that goes off when it's stepped on (a trap) still does. A conversation
    or a quest can ask whether one's been found: found(map, place).
    
    A secret is plain data, saved with the game: {x, y, solid (whether it appears as one),
    terrain (with solid: the cell's own, null for plain ground), as (the kind of the fixture it
    appears as, if it's one), fixture (what's there, or null), when, difficulty, behind, resetPassiveCheck, looks (who's had a look: {party or a squad's root's id:
    {roll, at (the turn they last had it in sight), felt, knows}})}. */
(pkg => {
    'use strict';
    
    const {isObj, FIXTURE_FEATURE, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        {I18N:{get:i18n}} = myt,
        {SKILL_PERCEPTION, clamp, rollD100} = pkg,
        KEYS = ['appearsAs', 'height', 'when', 'difficulty', 'behind', 'resetPassiveCheck'],
        DIFFICULTY = 20, // how hard what's hidden is to find, if it doesn't say
        RESET = 500,     // how long till a new roll for one that's been out of sight, turns, likewise
        NEAR = 10,       // how far short of finding one it is to feel something's off (%)
        PARTY = 'party';
    
    pkg.secrets = {
        /*  A secret as a file has it (see above), made usable; or null, if it doesn't make
            sense, bad(why) called with why. */
        parse: (v, bad) => {
            const count = [],
                no = why => count.push(why),
                solid = isObj(v) && typeof v.appearsAs === 'string' && !!pkg.solids.get(v.appearsAs);
            if (!isObj(v)) {
                no('should be {' + KEYS.join(', ') + '}');
            } else {
                for (const k of Object.keys(v)) if (!KEYS.includes(k)) no(`has ${k}, which isn't something a secret has`);
                if (v.appearsAs !== undefined && !solid && !(typeof v.appearsAs === 'string' && pkg.fixtures.get(v.appearsAs))) {
                    no('appearsAs should be a solid\'s or a fixture\'s id (it\'s ' + JSON.stringify(v.appearsAs) + ')');
                }
                if (v.height !== undefined && !(solid && Number.isFinite(v.height))) no('height should be a number (meters), with a solid');
                for (const k of ['difficulty', 'behind']) if (v[k] !== undefined && !Number.isFinite(v[k])) no(k + ' should be a number');
                if (v.resetPassiveCheck !== undefined && !(pkg.isNatNum(v.resetPassiveCheck) && v.resetPassiveCheck > 0)) {
                    no('resetPassiveCheck should be a whole number of turns, above 0');
                }
                if (v.when !== undefined) {
                    if (typeof v.when !== 'string') {
                        no('when should be a condition');
                    } else if (pkg.quests.ids().length) {
                        // (The tests, mostly, have no quests to ask of)
                        try {
                            pkg.quests.condition(v.when);
                        } catch (err) {
                            no('when ' + v.when + ': ' + err.message);
                        }
                    }
                }
            }
            count.forEach(bad);
            return count.length ? null : Object.fromEntries(KEYS.filter(k => v[k] !== undefined).map(k => [k, v[k]]));
        },
        
        /*  Whether s is a secret as a game keeps it (see above), for loading one. */
        isSecret: s => isObj(s) && Number.isInteger(s.x) && Number.isInteger(s.y) &&
            (s.terrain == null || (isObj(s.terrain) && s.terrain.x === s.x && s.terrain.y === s.y)) &&
            (s.fixture === null || (isObj(s.fixture) && pkg.FIXTURE_TYPES.includes(s.fixture.type) &&
                s.fixture.x === s.x && s.fixture.y === s.y)) &&
            (s.when === undefined || typeof s.when === 'string') && (s.looks === undefined || isObj(s.looks))
    };
    
    pkg.Secrets = new JS.Module('Secrets', {
        /*  The secret on cell (x, y), not found yet, or null. */
        secretAt: function(x, y) {return this.world.secrets.get(this.key(x, y)) ?? null;},
        
        /*  What's on cell (x, y) now (its terrain and its fixture) is hidden, as spec says (see
            secrets.parse), what it appears as in its place (a fixture's own rolls by rng). Not
            on a bridge's or a teleporter's cell, which nothing changes. */
        hideCell: function(x, y, spec, rng = Math.random) {
            const w = this.world, k = this.key(x, y), {appearsAs, height, ...rest} = spec,
                solid = !!appearsAs && !!pkg.solids.get(appearsAs),
                s = {x, y, solid, ...solid ? {terrain:this.terrainAt(x, y)} : {}, fixture:w.fixtures.get(k) ?? null, ...rest};
            if (w.fixedCells.has(k)) {
                console.warn('A secret at', x, y, 'left out: a bridge or a teleporter is there');
                return;
            }
            w.fixtures.delete(k);
            if (solid) {
                w.terrain.set(k, height === undefined ? this.makeWall(x, y, appearsAs) :
                    this.makeTerrain(x, y, {solid:appearsAs, top:Math.round(height * STEPS)}));
            } else if (appearsAs) {
                s.as = pkg.variantOf(appearsAs, rng);
                w.fixtures.set(k, this.makeFixture(x, y, s.as, rng, FIXTURE_FEATURE));
            }
            w.secrets.set(k, s);
        },
        
        /*  Secret s is found (by, the piece that did, or null): what's hidden takes the place
            of what it appeared as, said so if it's in sight. What's in the way can't come up
            under a piece, nor anything under what's been put there since (a ladder set up on
            it, a chest slid onto it): it's found once that's gone. Returns whether it was. */
        findSecret: function(s, by = null) {
            const w = this.world, k = this.key(s.x, s.y), f = s.fixture, there = w.fixtures.get(k);
            if (w.secrets.get(k) !== s) return false;
            if (f && w.board.has(k) && !(this.fixtureValue(f, 'moveCost') > 0) || there && there.subtype !== s.as) {
                s.found = true;
                return false;
            }
            w.secrets.delete(k);
            // (Found out of sight, by an enemy breaking in, say: as it was till it's seen)
            this.rememberFixture(s.x, s.y);
            if (s.solid) {
                this.rememberSeen(s.x, s.y);
                if (s.terrain) w.terrain.set(k, s.terrain); else w.terrain.delete(k);
                this.settleAround(s.x, s.y);
            }
            if (f) {
                f.revealedAt ??= this.turn;
                w.fixtures.set(k, f);
                // (What was due of it while it was hidden: see Schedule.js)
                for (const kind of ['regrow', 'restock']) this.schedule(kind, f);
            } else {
                w.fixtures.delete(k);
            }
            this._tellFound(s, f ? this.fixtureType(f).name : i18n('secret-passage'), by);
            return true;
        },
        
        /*  What cell (x, y) appears as is struck, dug into or burning (by, a piece, or null): if
            it hides a secret, that's found. Returns whether it did. */
        strikeSecret: function(x, y, by = null) {
            const s = this.secretAt(x, y);
            return !!s && this.findSecret(s, by);
        },
        
        /** @private What's hidden on c's cell has been found (by, a piece, or null): said so, if
            it's in sight. */
        _tellFound: function(c, what, by) {
            if (!this.inSight(c.x, c.y)) return;
            this.secretsFound = (this.secretsFound ?? 0) + 1; // (what goes by itself stops: see AutoPilot.js)
            this.fx(c.x, c.y, i18n('fx-secret'), '--place-ink', {});
            this.logCombat({kind:'secret', ...by ? {a:this.whoOf(by)} : {}, what});
        },
        
        /*  What's hidden on map m (the current one), not found yet: its secrets, and the
            fixtures that hide by their kind (see above). */
        hiddenThings: function(m = this.gameMap) {
            return [...this.world.of(this.world.secrets, m), ...this.fixturesToTick(m).hiding.filter(f => f.revealedAt == null)];
        },
        
        /*  Hidden thing t (see hiddenThings) is found, by piece by. */
        uncover: function(t, by = null) {
            if (t.subtype === undefined) {
                this.findSecret(t, by);
            } else if (t.revealedAt == null) {
                t.revealedAt = this.turn;
                this.world.changed(); // (drawn now, and kept off)
                this._tellFound(t, this.fixtureType(t).name, by);
            }
        },
        
        /*  How hard hidden thing t is for piece p to find: from behind it (see above), or not. */
        secretDifficulty: function(p, t) {
            return (this.mapAt(p.x, p.y) === this.mapAt(t.x, t.y) ? null : t.behind) ?? t.difficulty ?? DIFFICULTY;
        },
        
        /*  How likely (in %) piece p is to find hidden thing t from where it is (see above),
            passing by or searching: 0 if it can't see its cell (but one next to it, searching). */
        searchChance: function(p, t, searching = false) {
            if (this.isAsleep(p)) return 0;
            const distance = this.cellDist(p, t), {dim, dark} = this.nightEyes(p);
            if (distance > 0 && !(searching && distance === 1) && !this.canSee(p, t)) return 0;
            return clamp(Math.floor(this.rule('searchChance', {
                perception:this.skillValue(p, SKILL_PERCEPTION), difficulty:this.secretDifficulty(p, t), distance:Math.max(1, distance),
                light:clamp(Math.max(this.lightAt(t.x, t.y) * dim, dark), 0, 1), searching:+searching
            })) || 0, 0, 100);
        },
        
        /** @private Those of pieces that see hidden thing t pass it by, their roll for it that
            of who (see above: looks): {chance, by (the likeliest of them to find it), look, found}, or
            null if none sees it. */
        _passBy: function(pieces, t, who) {
            let chance = 0, by = null;
            for (const p of pieces) {
                const n = this.searchChance(p, t);
                if (n > chance) [chance, by] = [n, p];
            }
            if (!by) return null;
            const looks = t.looks ??= {};
            let look = looks[who];
            if (!look || this.turn - look.at >= (t.resetPassiveCheck ?? RESET)) {
                look = looks[who] = {roll:rollD100(this.rngFor('secret', this.key(t.x, t.y), who, this.turn))};
            }
            look.at = this.turn;
            return {chance, by, look, found:look.roll <= chance};
        },
        
        /*  Yours look about: what they've been told of (see when) and have in sight is found, and
            what one of them notices, passing by. After everything you do, and as each turn ends
            (see Quests.settleQuests). */
        settleSecrets: function() {
            if (this.over) return;
            let scope = null;
            for (const m of this.nearMaps()) {
                this.withMap(m, () => {
                    const mine = this.piecesOf('player');
                    for (const t of this.hiddenThings()) {
                        if (t.found) {
                            this.uncover(t); // (it was waiting for a piece to move off it)
                        } else if (this.inSight(t.x, t.y)) {
                            if (t.when && this._toldOf(t, scope ??= this.questScope())) {
                                this.uncover(t, this.nearestOfYours(t));
                                continue;
                            }
                            const pass = this._passBy(mine, t, PARTY);
                            if (pass?.found) {
                                this._learnSearch(pass.by, t);
                                this.uncover(t, pass.by);
                            } else if (pass && !pass.look.felt && pass.look.roll <= pass.chance + NEAR) {
                                pass.look.felt = true;
                                this.feelsOff(pass.by);
                            }
                        }
                    }
                });
                if (this.over) return;
            }
        },
        
        /** @private Whether secret s's condition holds (see when), in scope. */
        _toldOf: function(s, scope) {
            try {
                return !!pkg.quests.condition(s.when)(scope);
            } catch (err) {
                // (The data's changed since, or there are no quests, as in the tests)
                if (pkg.quests.ids().length && !this._unbound?.has(s.when)) console.warn('A secret, found when', s.when + ':', err.message);
                (this._unbound ??= new Set()).add(s.when);
                return false;
            }
        },
        
        /** @private Piece p has found hidden thing t by looking: its Perception earns by it. */
        _learnSearch: function(p, t) {this.earnUseXp(p, SKILL_PERCEPTION, this.secretDifficulty(p, t), true);},
        
        /*  Piece p of yours feels that something's off about where it is: it all but found
            something. */
        feelsOff: function(p) {
            this.secretsFound = (this.secretsFound ?? 0) + 1; // (what goes by itself stops)
            this.fx(p.x, p.y, i18n('fx-off'), '--place-ink', {follow:p.id});
            this.logCombat({kind:'feels-off', a:this.whoOf(p)});
        },
        
        // ---- Searching ----
        canSearch: function(p) {return this.canAct(p);},
        
        /*  Piece p of yours searches its own hex and those round it (see above), for an action.
            Returns whether it did. */
        playerSearch: function(p) {
            return this.doAction(p, this.canSearch(p), null, () => {
                let found = 0, near = false;
                for (const t of this.nearMaps().flatMap(m => this.hiddenThings(m)).filter(t => this.cellDist(p, t) <= 1)) {
                    const chance = this.searchChance(p, t, true), roll = rollD100(() => this.combatRoll());
                    if (roll <= chance) {
                        found++;
                        this._learnSearch(p, t);
                        this.uncover(t, p);
                    } else if (roll <= chance + NEAR) {
                        near = true;
                    }
                }
                if (!found && near) {
                    this.feelsOff(p);
                } else if (!found) {
                    this.fx(p.x, p.y, i18n('fx-search-nothing'), '--miss', {follow:p.id});
                    this.logCombat({kind:'search', a:this.whoOf(p)});
                }
            });
        },
        
        // ---- The enemies ----
        /*  Enemy squad (its pieces; root, its leader), after yours, passes by what's hidden in
            the way, and may come to know of it (see above). As its turn starts. */
        squadLooks: function(root, squad) {
            for (const s of this.world.of(this.world.secrets, this.gameMap)) {
                if (s.looks?.[root.id]?.knows || this.isOpen(s.x, s.y)) continue;
                const pass = this._passBy(squad, s, root.id);
                if (pass?.found) pass.look.knows = true;
            }
        },
        
        /*  The keys of the cells whose secrets the squad of root knows of, a Set; or null for
            none. */
        knownToSquad: function(root) {
            let known = null;
            for (const [k, s] of this.world.secrets) if (s.looks?.[root.id]?.knows) (known ??= new Set()).add(k);
            return known;
        },
        
        /*  The secret on (x, y) that enemy p's squad knows of, or null. */
        secretKnownTo: function(p, x, y) {
            const s = p.owner === 'player' ? null : this.secretAt(x, y);
            if (!s?.looks) return null;
            let root = this.pieces.get(p.id) ?? p;
            while (this.parent(root)) root = this.parent(root);
            return s.looks[root.id]?.knows ? s : null;
        },
        
        /*  Your piece nearest to c ({x, y}), on its map or one bridged to it, or null. */
        nearestOfYours: function(c) {
            return this.piecesOf('player').sort((a, b) => this.cellDist(a, c) - this.cellDist(b, c))[0] ?? null;
        }
    });
})(hc);
