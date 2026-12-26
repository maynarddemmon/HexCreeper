/*  Adventurers for hire (Maynard, 12-26; a module included in Game): people standing in the
    town's tavern (see People.js), who come to be your followers for gold, or because they're
    talked into it; and its board, a fixture with a forHire (see Fixtures.js), that lists them
    all, here and away.
    
    Each is a record kept with the board (its folk, saved): {id, name, species, backgrounds
    (its pick's id, in a list), level, attitude, askedAt, here, until}; and while it's here, a
    person standing within ROOM of the board, in the same room (piece.folk, {x, y, id}: its
    board and its id there; see _spots). (Any with no room to stand is on the board only, till
    there is.)
    
    They come and go: each is here for a while (forHire.here turns, [min, max]), then off
    adventuring (forHire.away), and back, maybe some levels higher. until is the turn it next
    comes or goes. At least LEAST are always here. It happens as a turn ends, once none of
    yours can see the room (see settleBoards): nobody appears, or goes, before your eyes. One
    who joins you is replaced by somebody new.
    
    Attitude: what one thinks of you, from -ATTITUDE_MOST to ATTITUDE_MOST, 0 neither way (see
    attitudeOf): what's come of dealing with you, kept in its attitude, on top of what goes by
    who's talking, worked out each time: 1 for each level the piece talking to it is above it,
    -1 for each below. At the least it'll have nothing to do with you; at the most it comes
    for nothing. (To come: quests, talk, and what it likes and hates.)
    
    - Hiring one costs the hirePrice rule's gold, of its level, its attitude and the hiring
      piece's Haggle value, which earns Haggle XP as buying does.
    - Persuading it is an Influence check against the persuadeChance rule's %, of its
      attitude and the piece's cha and Influence (skill, its level; value). Failing takes
      the persuadeFailure rule's off its attitude; and either way it won't be asked again
      for persuadeCooldown turns.
    
    Your followers are at most the followersMost rule's, of your character's level. One you
    part with (partWith) goes for good, with what it carries. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {ITEM_GOLD, SKILL_HAGGLE, SKILL_INFLUENCE, XP_UNIT, clamp, rollBetween, rollD100} = pkg,
        ATTITUDE_MOST = 10,
        LEAST = 2,         // how many are always here
        LEVELS = [-3, 1],  // a new one's level, to your highest: from, to
        BACK_LEVELS = 4,   // one coming back is at least this many levels below your highest...
        BACK_MOST = 2,     // ...and gains up to this many
        HUMANS = 3,        // how many times as likely as another species a human is
        ROOM = 5,          // how far from the board they stand, at most
        STEP = 0.5,        // how much higher or lower (m) the next cell of a room can be
        
        // The boards in a map, by its fixtures: {size, boards} (see settleBoards)
        boardsOf = new WeakMap();
    
    pkg.Recruits = new JS.Module('Recruits', {
        // ---- Who's there ----
        /*  The board (a fixture with a forHire) at (x, y), if piece p of yours is next to it
            and can reach it; or null. */
        boardAt: function(p, x, y) {
            const f = p?.owner === 'player' && !this.over && this.adjacent(p, {x, y}) && this.inReach(p, x, y) ? this.fixtureAt(x, y) : null;
            return f && this.fixtureType(f).forHire ? f : null;
        },
        
        /*  Those board f lists as here now, the highest level first (see above). */
        folkAt: function(f) {
            if (!f.folk) this.settleFolk(f);
            return f.folk.filter(n => n.here).sort((a, b) => b.level - a.level || a.id - b.id);
        },
        
        /*  Those of board f's that are away, by name. */
        folkAway: function(f) {
            if (!f.folk) this.settleFolk(f);
            return f.folk.filter(n => !n.here).sort((a, b) => a.name < b.name ? -1 : 1);
        },
        
        /*  As a turn ends: who's come and gone, at the current map's boards. */
        settleBoards: function() {
            const {fixtures} = this.gameMap;
            // (Found again only when there are more fixtures, or fewer: a town has thousands)
            let found = boardsOf.get(fixtures);
            if (found?.size !== fixtures.size || found.boards.some(f => fixtures.get(this.key(f.x, f.y)) !== f)) {
                found = {size:fixtures.size, boards:[...fixtures.values()].filter(f => this.fixtureType(f).forHire)};
                boardsOf.set(fixtures, found);
            }
            for (const f of found.boards) this.settleFolk(f);
        },
        
        /*  Who's come and gone at board f, by now (see above), each standing where it is, or
            gone; unless one of yours can see the room, but the first time. */
        settleFolk: function(f) {
            const {people} = this.fixtureType(f).forHire, spots = this._spots(f);
            if (f.folk && spots.some(([x, y]) => this.inSight(x, y))) return;
            f.folk ??= [];
            for (const n of [...f.folk]) while (n.until <= this.turn) this._comeOrGo(f, n);
            while (f.folk.length < people) this._newFolk(f);
            // (Never nobody: those due back soonest are back already)
            while (f.folk.filter(n => n.here).length < Math.min(LEAST, people)) {
                const next = f.folk.filter(n => !n.here).reduce((a, b) => b.until < a.until ? b : a);
                next.until = this.turn;
                this._comeOrGo(f, next);
            }
            const standing = new Map(this.allPiecesOf('person').filter(q => q.folk?.x === f.x && q.folk.y === f.y).map(q => [q.folk.id, q]));
            for (const n of f.folk) if (!n.here && standing.has(n.id)) this.removePiece(standing.get(n.id));
            for (const n of f.folk) {
                const at = n.here && !standing.has(n.id) ? this._spotFor(f, n, spots) : null;
                if (at) this.addPerson(...at, n).folk = {x:f.x, y:f.y, id:n.id};
            }
        },
        
        /** @private The cells of the room board f is in, as [x, y]: those round it, out to
            ROOM, to be walked to from it over open cells with no fixture (a door's the end of
            the room, open or shut), each about as high as the last (a building's walls are
            only higher ground: see Terrain.riseOf). */
        _spots: function(f) {
            const seen = new Set([this.key(f.x, f.y)]), queue = [[f.x, f.y]];
            for (const [x, y] of queue) {
                for (const [nx, ny] of this.neighbors(x, y)) {
                    const k = this.key(nx, ny);
                    if (seen.has(k) || this.gameMap.fixtures.has(k) || !this.isOpen(nx, ny) ||
                        Math.abs(this.riseOf(x, y, nx, ny)) > STEP || this.cellDist(f, {x:nx, y:ny}) > ROOM) {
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
            to everybody there. */
        _spotFor: function(f, n, spots) {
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
            return [...free.values()].filter(c => !atDoor(c)).map(c => [rng(), c]).sort(([a], [b]) => a - b)
                .map(([, c]) => c).find(fits) ?? null;
        },
        
        /** @private Somebody new for board f, here or away. */
        _newFolk: function(f) {
            const {names} = this.fixtureType(f).forHire,
                id = f.nextFolk = (f.nextFolk ?? 0) + 1,
                rng = this.rngFor('folk', f.x, f.y, id),
                pickOf = list => list[Math.floor(rng() * list.length)],
                others = [...f.folk, ...this.allPiecesOf('player')],
                free = names.filter(s => !others.some(o => o.name === s)),
                species = pickOf(pkg.species.list().filter(s => s.playable)
                    .flatMap(s => Array(s.id === 'human' ? HUMANS : 1).fill(s.id))),
                // (Not what another of them is, while there's something else)
                able = this.characterSlots(species).flatMap(s => s.choices ?? []),
                fresh = able.filter(b => !f.folk.some(n => n.backgrounds.includes(b))),
                here = rng() < 0.4;
            f.folk.push({
                id, name:pickOf(free.length ? free : names), species, backgrounds:able.length ? [pickOf(fresh.length ? fresh : able)] : [],
                level:Math.max(1, this.maxLevel() + rollBetween(...LEVELS, rng)), attitude:0, askedAt:null,
                here, until:this.turn + this._stay(f, here, rng)
            });
        },
        
        /** @private How many turns one of board f's stays here, or away. */
        _stay: function(f, here, rng) {
            const {min, max} = this.fixtureType(f).forHire[here ? 'here' : 'away'];
            return rollBetween(min, max, rng);
        },
        
        /** @private One of board f's, n, goes off, or comes back (see above), when it was
            due to. */
        _comeOrGo: function(f, n) {
            const rng = this.rngFor('folk', f.x, f.y, n.id, n.until);
            n.here = !n.here;
            if (n.here) n.level = Math.max(n.level + rollBetween(0, BACK_MOST, rng), this.maxLevel() - BACK_LEVELS);
            n.until += this._stay(f, n.here, rng);
        },
        
        // ---- What they think of you ----
        /*  What one for hire, n, thinks of piece p, talking to it (see above): {attitude, why:
            [[what, n], ...], what makes it up ('level', 'past'), those that aren't 0}. */
        attitudeOf: function(p, n) {
            const why = [['level', p.level - n.level], ['past', n.attitude]].filter(([, v]) => v);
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
                    attitude, level:p.level, cha:p.stats.cha, skill:this.skillLevel(p, SKILL_INFLUENCE), value:this.skillValue(p, SKILL_INFLUENCE)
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
            return core ? Math.max(0, this.statRule('followersMost', core)) : 0;
        },
        
        // ---- Joining you ----
        /*  The one for hire that person q is: {f (its board), n (its record)}, or null if it
            isn't one. */
        forHireOf: function(q) {
            const f = q?.folk && this.isPerson(q) ? this.gameMap.fixtures.get(this.key(q.folk.x, q.folk.y)) : null,
                n = f?.folk?.find(o => o.id === q.folk.id && o.here);
            return n ? {f, n} : null;
        },
        
        /** @private Why person q can't join piece p of yours, whatever it takes: 'over',
            'player' (not yours, or not next to it), 'missing' (not for hire), 'many' (you've
            as many followers as you can), 'spurned' or 'ap'; '' if it can. */
        _joinProblem: function(p, q) {
            const who = this.forHireOf(q);
            return this.over ? 'over' : !who ? 'missing' : this.personAt(p, q.x, q.y) !== q ? 'player' :
                this.followers().length >= this.followersMost() ? 'many' :
                this.isSpurned(this.attitudeOf(p, who.n).attitude) ? 'spurned' : !this.canAct(p) ? 'ap' : '';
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
        
        /*  Piece p hires person q, if it can, for an action. Returns whether it did. */
        playerHire: function(p, q) {
            return this.doAction(p, !this.hireProblem(p, q), null, () => {
                const price = this.hirePrice(p, this.forHireOf(q).n);
                this.removeKind(p, ITEM_GOLD, price);
                if (price) this.earnXp(p, SKILL_HAGGLE, Math.max(0, Math.round(XP_UNIT * this.rule('haggleXp', {price}))) || 0);
                this._comesAlong(p, q);
                this.logCombat({kind:'hire', a:this.whoOf(p), who:q.name, price});
            });
        },
        
        /*  Piece p tries to talk person q into joining it, if it can, for an action (see
            above). Returns {success, roll, chance}, or null if it couldn't try. */
        playerPersuade: function(p, q) {
            let retval = null;
            this.doAction(p, !this.persuadeProblem(p, q), null, () => {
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
            const {f, n} = this.forHireOf(q);
            f.folk.splice(f.folk.indexOf(n), 1);
            delete q.folk;
            Object.assign(q, {owner:'player', parentId:p.id, ap:0, attitude:n.attitude});
            this.settleCarried(q); // (see Equipment.js)
            this.followersJoined++;
            this.recomputeRanks();
            this.fx(q.x, q.y, q.name, '--gain', {follow:q.id});
            this.piecesMoved();
        },
        
        /*  Your follower q leaves you for good, with what it carries; those it leads are let
            go. Returns whether it did (your character can't). */
        partWith: function(q) {
            if (this.over || !this.followers().includes(q)) return false;
            for (const c of this.children(q)) c.parentId = null;
            this.logCombat({kind:'part', a:this.whoOf(q)});
            this.withMap(this.maps.get(q.mapId) ?? this.gameMap, () => this.removePiece(q));
            this.recomputeRanks();
            this.piecesMoved();
            return true;
        }
    });
})(hc);
