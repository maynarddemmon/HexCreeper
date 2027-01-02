/*  People for hire (Maynard, 12-26; 12-29, each a named person with something to say: see
    Talks.js; a module included in Game): those of the data's people (data/people/) with a
    hire block, {level}, standing about the town (see Talks.settlePersonae), who come to be
    your followers for gold, or because they're talked into it: what's said to them does it
    (an exit's do, "hire" or "persuade": see Talks.playerSay). The tavern's board, a fixture
    with a forHire (see Fixtures.js), lists them all, and your followers.
    
    Their level goes with your character's (Maynard, 12-29; scaleHirelings): its own level
    more or less (hire.level, from -3 to 3), but never over LEVEL_CAP, so "hiring folks later
    will require you to help them level up". It only goes up, and once one's yours it's what
    they earn.
    
    What's kept of each is with their conversation's state (Game.talks: attitude, askedAt, and
    joined, once they're yours: they aren't put back in town).
    
    Attitude: what one thinks of you, from -ATTITUDE_MOST to ATTITUDE_MOST, 0 neither way (see
    attitudeOf): what's come of dealing with you, kept in its attitude, on top of what goes by
    who's talking, worked out each time: 1 for each level the piece talking to it is above it,
    -1 for each below. At the least it'll have nothing to do with you; at the most it comes
    for nothing. (To come: what it likes and hates.)
    
    - Hiring one costs the hirePrice rule's gold, of its level, its attitude and the hiring
      piece's Haggle value, which earns Haggle XP as buying does. No action points (12-29:
      talking's free).
    - Persuading it is an Influence check against the persuadeChance rule's %, of its
      attitude and the piece's cha and Influence (skill, its level; value). Failing takes
      the persuadeFailure rule's off its attitude; and either way it won't be asked again
      for persuadeCooldown turns.
    
    Your followers are at most the followersMost rule's, of your character's level. One you
    part with (partWith) is for hire again.
    
    What's said can also bring one along for nothing (an exit's do, "join": if there's room;
    "along": whatever room there is, and whatever your level, as Tibbs comes to show you a cave:
    Maynard, 1-1), and send one of yours home ("leave": sendHome). One sent home from another
    map isn't put there at once, as one parted with is: they walk off toward the way out
    (piece.leaving: the turn they set off), and are gone, back where they stand at home, once
    none of yours sees them; followed for SLIP turns, they vanish all the same (Maynard, 1-1:
    "he uses 'stealth' and after 20 turns he 'vanishes before your eyes, you realize he's a
    more skilled thief than you anticipated'"). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {ITEM_GOLD, SKILL_HAGGLE, SKILL_INFLUENCE, XP_UNIT, clamp, rollD100} = pkg,
        ATTITUDE_MOST = 10,
        LEVEL_CAP = 12,    // the highest level one for hire gets to without you (Maynard, 12-29)
        PART_AWAY = 4,     // what one you part with away from home thinks the less of you for it (Maynard, 12-29)
        ROOM = 5,          // how far from a shop's counter its keeper stands, at most
        STEP = 0.5,        // how much higher or lower (m) the next cell of a room can be
        SLIP = 20,         // how many turns one going home can be followed for, before they're gone (Maynard, 1-1)
        WAY_OUT = 400;     // how far from a way out of a map one going home can be, to find it (steps)
    
    pkg.Recruits = new JS.Module('Recruits', {
        // ---- Who's there ----
        /*  The board (a fixture with a forHire) at (x, y), if piece p of yours is next to it
            and can reach it; or null. */
        boardAt: function(p, x, y) {
            const f = p?.owner === 'player' && !this.over && this.adjacent(p, {x, y}) && this.inReach(p, x, y) ? this.fixtureAt(x, y) : null;
            return f && this.fixtureType(f).forHire ? f : null;
        },
        
        /*  Everybody for hire, as the board lists them, the highest level first: [{id, name,
            species, backgrounds, level, piece (the person, where they stand), n (what's
            kept of them: see forHireOf)}]. */
        folkForHire: function() {
            return this.allPiecesOf('person').map(q => ({q, who:this.forHireOf(q)})).filter(({who}) => who)
                .map(({q, who}) => ({
                    id:who.who.id, name:q.name, species:q.species, backgrounds:q.backgrounds, level:q.level, piece:q, n:who.n
                }))
                .sort((a, b) => b.level - a.level || (a.id < b.id ? -1 : 1));
        },
        
        /*  The level one for hire whose hire block says level (so many over or under your
            character's) is at now: no higher than LEVEL_CAP. */
        hireLevel: function(level) {
            return clamp((this.getPlayerCore()?.level ?? 1) + level, 1, LEVEL_CAP);
        },
        
        /*  Those for hire who are behind the level they'd be at now (see hireLevel) come up to
            it: as each turn ends, and as they're put in town. */
        scaleHirelings: function() {
            for (const q of this.allPiecesOf('person')) {
                const hire = this.personaOf(q)?.hire, n = hire ? this.hireLevel(hire.level) - q.level : 0;
                if (n > 0) this.withMap(this.mapOf(q), () => this.raiseLevel(q, n));
            }
        },
        
        /** @private The cells of the room f ({x, y}: a fixture, or a cell) is in, as [x, y]:
            those round it, out to room, to be walked to from it over open cells with no
            fixture (a door's the end of the room, open or shut), each about as high as the
            last (a building's walls are only higher ground: see Terrain.riseOf). */
        _spots: function(f, room = ROOM) {
            const seen = new Set([this.key(f.x, f.y)]), queue = [[f.x, f.y]];
            for (const [x, y] of queue) {
                for (const [nx, ny] of this.neighbors(x, y)) {
                    const k = this.key(nx, ny);
                    if (seen.has(k) || this.gameMap.fixtures.has(k) || !this.isOpen(nx, ny) ||
                        Math.abs(this.riseOf(x, y, nx, ny)) > STEP || this.cellDist(f, {x:nx, y:ny}) > room) {
                        continue;
                    }
                    seen.add(k);
                    queue.push([nx, ny]);
                }
            }
            return queue.slice(1);
        },
        
        /** @private Where n, of board f, stands, of the room's cells, spots: [x, y], or null if
            there's nowhere. Not by a door, and leaving a way to the board, to each door, and
            to everybody there. The nearest by far (what a cell's is, if given), else any. */
        _spotFor: function(f, n, spots, far = () => 0) {
            const {fixtures} = this.gameMap,
                keyOf = ([x, y]) => this.key(x, y),
                near = ([x, y]) => this.neighbors(x, y).map(keyOf),
                free = new Map(spots.filter(c => !this.pieceAt(...c)).map(c => [keyOf(c), c])),
                taken = spots.filter(c => this.pieceAt(...c)),
                atDoor = c => near(c).some(k => k !== this.key(f.x, f.y) && fixtures.has(k)),
                rng = this.rngFor('spot', f.x, f.y, n.id, n.until),
                fits = c => {
                    const left = new Map(free), [start] = [...left.keys()].filter(k => k !== keyOf(c)), seen = new Set([start]);
                    left.delete(keyOf(c));
                    if (!start) return false;
                    for (const k of seen) for (const to of near(left.get(k))) if (left.has(to)) seen.add(to);
                    return seen.size === left.size && [[f.x, f.y], c, ...taken].every(q => near(q).some(k => left.has(k)));
                };
            return [...free.values()].filter(c => !atDoor(c)).map(c => [rng(), c]).sort(([a, c], [b, d]) => far(c) - far(d) || a - b)
                .map(([, c]) => c).find(fits) ?? null;
        },
        
        // ---- What they think of you ----
        /*  What one for hire, n, thinks of piece p, talking to it (see above): {attitude, why:
            [[what, n], ...], what makes it up ('level', 'past', and 'trait', p's: see
            Traits.js, attitude), those that aren't 0}. */
        attitudeOf: function(p, n) {
            const why = [['level', p.level - n.level], ['past', n.attitude], ['trait', this.traitSum(p, 'attitude')]].filter(([, v]) => v);
            return {attitude:clamp(why.reduce((sum, [, v]) => sum + v, 0), -ATTITUDE_MOST, ATTITUDE_MOST), why};
        },
        
        /*  Whether one with attitude (see attitudeOf) will have nothing to do with you. */
        isSpurned: attitude => attitude <= -ATTITUDE_MOST,
        
        /*  What hiring n costs piece p, in gold: 0 if it'd come for nothing. */
        hirePrice: function(p, n) {
            const {attitude} = this.attitudeOf(p, n);
            return attitude >= ATTITUDE_MOST ? 0 : Math.max(0, Math.round(this.rule('hirePrice', {
                level:n.level, attitude, haggle:this.skillValue(p, SKILL_HAGGLE)
            }))) || 0;
        },
        
        /*  How likely (in %) piece p is to talk n into joining you. */
        persuadeChance: function(p, n) {
            const {attitude} = this.attitudeOf(p, n), rules = this.gameMap.rules;
            return this.isSpurned(attitude) ? 0 : attitude >= ATTITUDE_MOST ? 100 :
                clamp(Math.floor(this.rule('persuadeChance', {
                    attitude, level:p.level, cha:this.statVars(p).cha, skill:this.skillLevel(p, SKILL_INFLUENCE), value:this.skillValue(p, SKILL_INFLUENCE)
                })) || 0, rules.skillCheckMin, rules.skillCheckMax);
        },
        
        /*  How many turns till n can be asked again, 0 for now. */
        askAgainIn: function(n) {
            return n.askedAt == null ? 0 : Math.max(0, n.askedAt + this.gameMap.rules.persuadeCooldown - this.turn);
        },
        
        // ---- Your followers ----
        /*  Your pieces but your character; and how many of them there can be. */
        followers: function() {return this.allPiecesOf('player').filter(p => p.id !== this.playerCoreId);},
        followersMost: function() {
            const core = this.getPlayerCore();
            return core ? Math.max(0, this.statRule('followersMost', core)) + this.traitSum(core, 'followers') : 0; // (see Traits.js)
        },
        
        // ---- Joining you ----
        /*  The one for hire that person q is: {who (the person, as defined: see Talks.js), n
            (what's kept of them: their conversation's state, with their level as it is, and
            attitude and askedAt)}, or null if it isn't one. */
        forHireOf: function(q) {
            const who = this.personaOf(q);
            if (!who?.hire) return null;
            const n = this._talkOf(who.id);
            n.attitude ??= 0;
            n.askedAt ??= null;
            n.level = q.level;
            return {who, n};
        },
        
        /** @private Why person q can't join piece p of yours, whatever it takes: 'over',
            'player' (not yours, or not near enough), 'missing' (not for hire), 'many' (you've
            as many followers as you can) or 'spurned'; '' if it can. */
        _joinProblem: function(p, q) {
            const who = this.forHireOf(q);
            return this.over ? 'over' : !who ? 'missing' : this.personAt(p, q.x, q.y) !== q ? 'player' :
                this.followers().length >= this.followersMost() ? 'many' :
                this.isSpurned(this.attitudeOf(p, who.n).attitude) ? 'spurned' : '';
        },
        
        /*  Why piece p can't hire person q: '' if it can, else as _joinProblem's, or
            'gold'. */
        hireProblem: function(p, q) {
            return this._joinProblem(p, q) || (this.countOf(p, ITEM_GOLD) < this.hirePrice(p, this.forHireOf(q).n) ? 'gold' : '');
        },
        
        /*  Why piece p can't try to talk person q into it: '' if it can, else as
            _joinProblem's, or 'cooldown' (see askAgainIn). */
        persuadeProblem: function(p, q) {
            return this._joinProblem(p, q) || (this.askAgainIn(this.forHireOf(q).n) > 0 ? 'cooldown' : '');
        },
        
        /*  Piece p hires person q, if it can. Returns whether it did. */
        playerHire: function(p, q) {
            return this.doAction(p, !this.hireProblem(p, q), false, () => {
                const price = this.hirePrice(p, this.forHireOf(q).n);
                this.removeKind(p, ITEM_GOLD, price);
                if (price) this.earnXp(p, SKILL_HAGGLE, Math.max(0, Math.round(XP_UNIT * this.rule('haggleXp', {price}))) || 0);
                this._comesAlong(p, q);
                this.logCombat({kind:'hire', a:this.whoOf(p), who:q.name, price});
            });
        },
        
        /*  Person q joins piece p for nothing, because of what was said: if there's room for
            another, or, with whatever, all the same (and whatever your level). Returns
            whether it did. */
        playerBring: function(p, q, whatever = false) {
            const ok = !this.over && !!this.forHireOf(q) && this.personAt(p, q.x, q.y) === q &&
                (whatever || this.followers().length < this.followersMost());
            return this.doAction(p, ok, false, () => {
                this._comesAlong(p, q);
                this.logCombat({kind:'hire', a:this.whoOf(p), who:q.name, price:0});
            });
        },
        
        /*  Piece p tries to talk person q into joining it, if it can (see above). Returns
            {success, roll, chance}, or null if it couldn't try. */
        playerPersuade: function(p, q) {
            let retval = null;
            this.doAction(p, !this.persuadeProblem(p, q), false, () => {
                const {n} = this.forHireOf(q), chance = this.persuadeChance(p, n),
                    roll = rollD100(() => this.combatRoll()), success = roll <= chance;
                // (As hard as one of its level is to talk round: the useXp rule's difficulty)
                this.earnUseXp(p, SKILL_INFLUENCE, 10 + n.level - this.attitudeOf(p, n).attitude, success);
                n.askedAt = this.turn;
                if (success) {
                    this._comesAlong(p, q);
                } else {
                    n.attitude -= this.gameMap.rules.persuadeFailure;
                    this.fx(q.x, q.y, i18n('fx-turned-down'), '--miss', {});
                }
                this.logCombat({kind:'persuade', a:this.whoOf(p), who:q.name, success, roll, chance});
                retval = {success, roll, chance};
            });
            return retval;
        },
        
        /** @private Person q joins you, where it stands, linked below piece p. What it thinks
            of you goes with it (its attitude). */
        _comesAlong: function(p, q) {
            const {n} = this.forHireOf(q);
            n.joined = true;
            Object.assign(q, {owner:'player', parentId:p.id, ap:0, attitude:n.attitude});
            delete q.goingTo; // (wherever they were walking to: see Wander.js)
            delete q.leaving; // (or home: see sendHome)
            this.settleCarried(q); // (see Equipment.js)
            this.followersJoined++;
            this.recomputeRanks();
            this.fx(q.x, q.y, q.name, '--gain', {follow:q.id});
            this.piecesMoved();
        },
        
        /*  Your follower q leaves you, with what it carries; those it led are let go. One of
            the people for hire (Maynard, 12-29) is for hire again, as it is: where it stands,
            parted with on the map it's from; from anywhere else ("you're kinda abandoning
            them in danger") it thinks PART_AWAY the less of you, and is back where it stands
            at home (or gone, till it's put there again, if there's nowhere now). Anybody
            else goes for good. Returns whether it did (your character can't). */
        partWith: function(q) {
            if (this.over || !this.followers().includes(q)) return false;
            for (const c of this.children(q)) c.parentId = null;
            this.logCombat({kind:'part', a:this.whoOf(q)});
            const who = typeof q.persona === 'string' ? pkg.personae.get(q.persona) : null,
                n = who?.hire ? this._talkOf(who.id) : null,
                away = n && this.mapOf(q).id !== who.at.map,
                home = away ? this._personaSpot(who) : null;
            if (n) {
                n.joined = false;
                if (away) n.attitude = (n.attitude ?? 0) - PART_AWAY;
            }
            if (n && (!away || home)) {
                this._yoursNoMore(q);
                if (home) this._putAt(q, home);
            } else {
                this.withMap(this.mapOf(q), () => this.removePiece(q));
            }
            this.recomputeRanks();
            this.piecesMoved();
            return true;
        },
        
        /** @private Your follower q is a person again, where it stands. */
        _yoursNoMore: function(q) {
            // (Nothing affects people, so what does goes: it wakes, say, or gets up. See
            // People.js)
            Object.assign(q, {owner:'person', parentId:null, effects:[]});
            delete q.order;
            delete q.trailing;
            if (this.selectedId === q.id) this.selectedId = this.playerCoreId;
        },
        
        /** @private Person q is at cell at ([x, y]) now, on whatever map that's in. */
        _putAt: function(q, at) {
            this.world.board.delete(this.key(q.x, q.y));
            [q.x, q.y] = at;
            this.world.board.set(this.key(q.x, q.y), q.id);
            this.placed(q);
        },
        
        /*  Your follower q, one of the people for hire, goes home, because of what was said (see
            above): on the map it's from, it's for hire again where it stands, as one parted
            with there; anywhere else it sets off for the way out, thinking no less of you, and
            is home once it's out of your sight (see slipAway). Those it led are let go. Returns
            whether it did. */
        sendHome: function(q) {
            const who = typeof q?.persona === 'string' ? pkg.personae.get(q.persona) : null;
            if (this.over || !who?.hire || !this.followers().includes(q)) return false;
            if (this.mapOf(q).id === who.at.map) return this.partWith(q);
            for (const c of this.children(q)) c.parentId = null;
            this._talkOf(who.id).joined = false;
            this._yoursNoMore(q);
            q.leaving = this.turn;
            this.logCombat({kind:'heads-home', who:q.name});
            this.recomputeRanks();
            this.piecesMoved();
            return true;
        },
        
        /*  As a turn ends: each person of the current map who's going home (see sendHome) is
            there, once none of yours sees them, or once they've been followed for SLIP turns;
            till then they take a step toward the nearest way out of the map (see
            Trails.waysInto) that's free. */
        slipAway: function() {
            const m = this.gameMap,
                folk = [...this.pieces.values()].filter(q => q.mapId === m.id && Number.isInteger(q.leaving) && this.isPerson(q));
            if (!folk.length) return;
            const yours = this.allPiecesOf('player').filter(p => p.mapId === m.id);
            let far = null;
            for (const q of folk) {
                const who = this.personaOf(q), seen = yours.some(p => this.canSee(p, q));
                if (!who?.hire) {
                    delete q.leaving;
                } else if (!seen || this.turn - q.leaving >= SLIP) {
                    if (seen) {
                        this.fx(q.x, q.y, i18n('fx-vanishes'), '--miss', {});
                        this.logCombat({kind:'vanishes', who:q.name});
                    }
                    const home = this._personaSpot(who);
                    delete q.leaving;
                    // (With nowhere there now, they're put back once there is: see
                    // Talks.settlePersonae)
                    if (home) this._putAt(q, home); else this.removePiece(q);
                    this.piecesMoved();
                } else {
                    far ??= this.distanceField(this.waysInto(m), WAY_OUT, true);
                    const at = far.get(this.key(q.x, q.y)) ?? Infinity,
                        [to] = this.neighbors(q.x, q.y).map(([x, y]) => ({x, y, d:far.get(this.key(x, y)) ?? Infinity}))
                            .filter(c => c.d < at && m.has(c.x, c.y) && this.isOpen(c.x, c.y) && !this.pieceAt(c.x, c.y) &&
                                !this.fixtureBlocks(c.x, c.y) && Math.abs(this.riseOf(q.x, q.y, c.x, c.y)) <= STEP)
                            .sort((a, b) => a.d - b.d);
                    if (to) this.applyMoves(q, [[q.id, to.x, to.y]]);
                }
            }
        }
    });
})(hc);
