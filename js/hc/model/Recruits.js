/*  Adventurers for hire (Maynard, 12-26; a module included in Game): the board in the town's
    tavern, a fixture with a forHire (see Fixtures.js), and the people it lists, who come to
    be your followers for gold, or because they're talked into it.
    
    (For now they're only on the board. They're to be people standing in the tavern, to talk
    to; so each is a record of its own, kept with the board (its folk, saved), not tied to how
    it's shown: {id, name, species, backgrounds (its pick's id, in a list), level, attitude,
    askedAt, here, until}.)
    
    They come and go: each is here for a while (forHire.here turns, [min, max]), then off
    adventuring (forHire.away), and back, maybe some levels higher. until is the turn it next
    comes or goes. At least LEAST are always here. What's happened is worked out when the
    board's looked at (see folkAt). One who joins you is replaced by somebody new.
    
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
        HUMANS = 3;        // how many times as likely as another species a human is
    
    pkg.Recruits = new JS.Module('Recruits', {
        // ---- Who's there ----
        /*  The board (a fixture with a forHire) at (x, y), if piece p of yours is next to it
            and can reach it; or null. */
        boardAt: function(p, x, y) {
            const f = p?.owner === 'player' && !this.over && this.adjacent(p, {x, y}) && this.inReach(p, x, y) ? this.fixtureAt(x, y) : null;
            return f && this.fixtureType(f).forHire ? f : null;
        },
        
        /*  Those board f lists now, the highest level first (see above). */
        folkAt: function(f) {
            const {people} = this.fixtureType(f).forHire;
            f.folk ??= [];
            for (const n of [...f.folk]) while (n.until <= this.turn) this._comeOrGo(f, n);
            while (f.folk.length < people) this._newFolk(f);
            // (Never nobody: those due back soonest are back already)
            for (;;) {
                const here = f.folk.filter(n => n.here);
                if (here.length >= Math.min(LEAST, people)) {
                    return here.sort((a, b) => b.level - a.level || a.id - b.id);
                }
                const next = f.folk.filter(n => !n.here).reduce((a, b) => b.until < a.until ? b : a);
                next.until = this.turn;
                this._comeOrGo(f, next);
            }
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
        /** @private Why n, of board f, can't join piece p of yours, whatever it takes: 'over',
            'player' (not yours, or not by the board), 'missing' (not there), 'many' (you've
            as many followers as you can), 'spurned', 'ap', or 'room' (nowhere next to p);
            '' if it can. */
        _joinProblem: function(p, f, n) {
            return this.over ? 'over' : p?.owner !== 'player' || !f || this.boardAt(p, f.x, f.y) !== f ? 'player' :
                !this.folkAt(f).includes(n) ? 'missing' :
                this.followers().length >= this.followersMost() ? 'many' :
                this.isSpurned(this.attitudeOf(p, n).attitude) ? 'spurned' :
                !this.canAct(p) ? 'ap' : !this.placeCells(p).length ? 'room' : '';
        },
        
        /*  Why piece p can't hire n from board f: '' if it can, else as _joinProblem's, or
            'gold'. */
        hireProblem: function(p, f, n) {
            return this._joinProblem(p, f, n) || (this.countOf(p, ITEM_GOLD) < this.hirePrice(p, n) ? 'gold' : '');
        },
        
        /*  Why piece p can't try to talk n, of board f, into it: '' if it can, else as
            _joinProblem's, or 'cooldown' (see askAgainIn). */
        persuadeProblem: function(p, f, n) {
            return this._joinProblem(p, f, n) || (this.askAgainIn(n) > 0 ? 'cooldown' : '');
        },
        
        /*  Piece p hires n from board f, if it can, for an action. Returns whether it did. */
        playerHire: function(p, f, n) {
            return this.doAction(p, !this.hireProblem(p, f, n), null, () => {
                const price = this.hirePrice(p, n);
                this.removeKind(p, ITEM_GOLD, price);
                if (price) this.earnXp(p, SKILL_HAGGLE, Math.max(0, Math.round(XP_UNIT * this.rule('haggleXp', {price}))) || 0);
                this._comesAlong(p, f, n);
                this.logCombat({kind:'hire', a:this.whoOf(p), who:n.name, price});
            });
        },
        
        /*  Piece p tries to talk n, of board f, into joining it, if it can, for an action
            (see above). Returns {success, roll, chance}, or null if it couldn't try. */
        playerPersuade: function(p, f, n) {
            let retval = null;
            this.doAction(p, !this.persuadeProblem(p, f, n), null, () => {
                const chance = this.persuadeChance(p, n), roll = rollD100(() => this.combatRoll()), success = roll <= chance;
                // (As hard as one of its level is to talk round: the useXp rule's difficulty)
                this.earnUseXp(p, SKILL_INFLUENCE, 10 + n.level - this.attitudeOf(p, n).attitude, success);
                n.askedAt = this.turn;
                if (success) {
                    this._comesAlong(p, f, n);
                } else {
                    n.attitude -= this.gameMap.rules.persuadeFailure;
                    this.fx(p.x, p.y, i18n('fx-turned-down'), '--miss', {});
                }
                this.logCombat({kind:'persuade', a:this.whoOf(p), who:n.name, success, roll, chance});
                retval = {success, roll, chance};
            });
            return retval;
        },
        
        /** @private n, of board f, joins you, linked below piece p, next to it. What it
            thinks of you goes with it (its attitude). */
        _comesAlong: function(p, f, n) {
            const [cell] = this.placeCells(p),
                q = this.addFollower(p, cell.x, cell.y, n);
            q.attitude = n.attitude;
            this.followersJoined++;
            f.folk.splice(f.folk.indexOf(n), 1);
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
