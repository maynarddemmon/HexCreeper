/*  Who's noticed whom (Maynard, 12-27; a module included in Game). An enemy that hasn't
    noticed your pieces is unaware of them: it doesn't come after them, but goes about its
    own business (see SquadAI.idle), till one of its band sees one of them.
    
    Each piece of an unaware band (the pieces spawned with it: see Generators.spawnGroup)
    has how it spends its time (piece.unaware, saved):
        post    it stays where it is
        roam    the band goes from place to place
        settle  it roams till it finds a place with no other enemies about, and stays there
        leash   it keeps near what it's leashed to (see Spawners.js)
    One without it knows where your pieces are, as every enemy did before: the waves that
    come for you (see ProximitySpawnGenerator.js), and a saved game's from before this.
    
    Noticing: once a turn, as the enemies' turn starts, each unaware band has a roll for
    each of your pieces, by whichever of it has the best chance (see noticeChance): of
    those that see it, by an enemy's own eyes (a clear line: see Sight.canSee, not what
    your pieces see, as one asleep sees nothing), within how far that enemy sees (the
    perceptionRadius rule's, of its stats, and how light it is where your piece is: one with a
    lantern's seen from further: see Light.js). The chance is the noticeChance rule's: more
    the nearer it is, less the better your piece's Stealth, which is none with a light that
    shows (see stealthOf). Once one's noticed, the whole
    band is after all of yours, for good, but for a leashed one, which is unaware again
    once none of yours is near enough what it's leashed to. Attacking one of a band lets
    all of it know, and so does threatening a generator, those guarding it.
    
    Stealth earns the stealthXp rule's XP for each step a piece gets nearer to a band than
    it's been (piece.sneaked, on the band's first piece: {piece id:hexes}) with a chance to
    notice it, and isn't noticed: so not for waiting about in sight of one.
    
    The other way round (Maynard, 12-28): an enemy with a trait for it (see Traits.js, lurks:
    the kobolds and creepers) that's spawned out of your sight, and hasn't noticed you, is
    lurking (piece.lurking, saved): you don't know it's there, in sight or not. It isn't
    drawn, or named, or told of in the log, it can't be aimed at, and your pieces act as if
    nothing were on its cell (see knownAt, Movement.boardView); it goes about as any
    does, coming for you once it notices you. Once a turn, after the enemies', each has a
    roll to be spotted, by whichever of your pieces has the best chance (see spotChance: the
    noticeChance rule's too, of how far your piece sees, by its wisdom, and the enemy's
    Stealth, with what its trait adds, against your piece's Perception: the hiddenFrom
    rule's), which earns that the spotXp rule's XP. It shows itself too as it attacks (its first blow
    gets what its traits have for one unawares: see Combat.sneakExtra), if it's hurt, and if
    a piece of yours walks into it (see bumpInto). Once seen, it's seen for good. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {SKILL_STEALTH, SKILL_PERCEPTION, ITEM_GOLD, XP_UNIT, clamp, rollD100} = pkg,
        HOWS = ['post', 'roam', 'settle', 'leash'];
    
    pkg.Stealth = new JS.Module('Stealth', {
        /*  Whether piece p's an enemy that hasn't noticed your pieces (see above). */
        isUnaware: function(p) {return p?.owner === 'enemy' && HOWS.includes(p.unaware);},
        
        /*  Pieces are unaware of yours, each spending its time how says (see above). */
        setUnaware: function(pieces, how) {
            for (const p of pieces) p.unaware = how;
        },
        
        /*  Pieces, just spawned, hide if they can (see above), but those that come up in your
            sight. */
        goLurking: function(pieces) {
            for (const p of pieces) if (this.isUnaware(p) && this.traitSum(p, 'lurks') > 0 && !this.inSight(p.x, p.y)) p.lurking = true;
        },
        
        /*  Whether piece p's an enemy you don't know is there (see above). */
        isLurking: function(p) {return p?.owner === 'enemy' && p.lurking === true;},
        
        /*  Whether you see enemy e: it's in sight, and not lurking; and every enemy you do. */
        seesEnemyAt: function(e) {return !this.isLurking(e) && this.inSight(e.x, e.y);},
        enemiesSeen: function() {
            const sight = this.cellsInSight();
            return this.piecesOf('enemy').filter(e => !this.isLurking(e) && (!sight || sight.has(this.key(e.x, e.y))));
        },
        
        /*  Of those, the ones near enough to matter (Maynard, 12-29): within the vision of one of
            your pieces (see Sight.visionOf), not only seen in a bright light, from further off. It's
            these that stop what your pieces do by themselves (see Collect.enemyInSight). */
        enemiesNear: function() {return this.enemiesSeen().filter(e => this.isNearYou(e.x, e.y));},
        isNearYou: function(x, y) {
            return this.piecesOf('player').some(p => this.cellDist(p, {x, y}) <= this.visionOf(p));
        },
        
        /*  The piece at (x, y) as far as piece p of yours (any, if not given) knows: none if
            it's lurking. For an enemy p, whichever's there. */
        knownAt: function(x, y, p = null) {
            const q = this.pieceAt(x, y);
            return q && p?.owner !== 'enemy' && this.isLurking(q) ? undefined : q;
        },
        
        /*  How likely (in %) your piece p is to spot enemy e, lurking, this turn: 0 if it can't
            see it (asleep, say). */
        spotChance: function(p, e) {
            if (this.isAsleep(p)) return 0;
            const {look, range} = this._looksFor(p, e), distance = this.cellDist(p, e);
            if (distance > range) return 0;
            // (By how perceptive it is, too: Maynard, 12-31)
            const stealth = this.rule('hiddenFrom', {stealth:this.stealthOf(e), perception:this.skillValue(p, SKILL_PERCEPTION)}),
                chance = Math.floor(this.rule('noticeChance', {distance, range, stealth, level:p.level})) || 0;
            return chance > 0 && this.canSee(p, e, this.wayTo(p, e), look) ? clamp(chance, 0, 100) : 0;
        },
        
        /*  Each lurking enemy on the current map, and those it's bridged to, has its roll to be
            spotted (see above). */
        playersLook: function() {
            const players = this.piecesOf('player');
            for (const e of this.piecesOf('enemy')) {
                if (!this.isLurking(e)) continue;
                let best = 0, by = null;
                for (const p of players) {
                    const chance = this.spotChance(p, e);
                    if (chance > best) [best, by] = [chance, p];
                }
                if (by && rollD100(this.rngFor('spot', e.id, this.turn)) <= best) {
                    this.spot(e, by);
                    this.earnXp(by, SKILL_PERCEPTION, Math.max(0, Math.round(XP_UNIT * this.rule('spotXp', {chance:best}))) || 0);
                }
            }
        },
        
        /*  You know of enemy e from now on, if it was lurking: by, the piece of yours that
            spotted it, or null (it showed itself: attacking says how, below). Logged, if it's
            in sight. */
        spot: function(e, by = null, attacking = false) {
            if (!this.isLurking(e)) return;
            delete e.lurking;
            if (!this.inSight(e.x, e.y)) return;
            this.logCombat(attacking ? {kind:'ambush', a:this.whoOf(e)} : {kind:'spotted', ...by ? {a:this.whoOf(by)} : {}, d:this.whoOf(e)});
            this.fx(e.x, e.y, i18n(attacking ? 'fx-ambush' : 'fx-spotted'), '--alert', {follow:e.id});
        },
        
        /*  Enemy e's about to strike: if it was lurking it shows itself, and that blow's from
            hiding (e.ambush, till it's struck: see Combat.strike, sneakExtra). */
        strikesFromHiding: function(e) {
            if (!this.isLurking(e)) return;
            this.spot(e, null, true);
            e.ambush = true;
        },
        
        /*  Piece p of yours goes to walk into (x, y), or land there: if an enemy's lurking there,
            it's found instead, and it and its band notice you. Returns whether one was. */
        bumpInto: function(p, x, y) {
            const e = this.pieceAt(x, y);
            if (!this.isLurking(e)) return false;
            this.spot(e, p);
            this.alertBand(e, p);
            return true;
        },
        
        /*  The pieces of enemy p's band that are left, or with none, its squad. */
        bandWith: function(p) {
            return p.band != null ? [...this.pieces.values()].filter(q => q.owner === p.owner && q.band === p.band) : this.group(p);
        },
        
        /*  How far enemy e sees, for noticing your pieces, hexes: the perceptionRadius rule's,
            at least 1. */
        perceptionOf: function(e) {return Math.max(1, this.statRule('perceptionRadius', e));},
        
        /*  How stealthy piece p is, for the noticeChance rule: its Stealth's value, with what a
            trait to hide by adds; none carrying a light that shows (Maynard, 12-30: "an
            automatic stealth fail"; see Light.shinesOut), so what sees it notices it. */
        stealthOf: function(p) {
            const stealth = this.skillValue(p, SKILL_STEALTH) + this.traitSum(p, 'lurks');
            return stealth > 0 && this.shinesOut(p) ? 0 : stealth;
        },
        
        /** @private How piece a looks out for b (either's an enemy, the other yours): {look (see
            Sight.lookOf), range (how far off it could make it out, with the light it's in, and
            its traits: see Traits.js, seenFrom)}. */
        _looksFor: function(a, b) {
            const look = this.lookOf(a, this.perceptionOf(a)), {reach} = look, times = this.traitTimes(b, 'seenFrom');
            look.reach = light => reach(light) * times;
            return {look, range:look.reach(this.lightAt(b.x, b.y))};
        },
        
        /*  How likely (in %) enemy e, unaware, is to notice your piece p this turn: 0 if it
            can't see it (see above), or p's on a safe map; for one that eats metal, whether it
            goes for p at all (see Devourers.preyOf). */
        noticeChance: function(e, p) {
            // (One that eats metal goes by smell: see Devourers.js)
            if (this.eatsOf(e)) return this.preyOf(e).includes(p) ? 100 : 0;
            const {look, range} = this._looksFor(e, p), distance = this.cellDist(e, p);
            if (distance > range || this.mapAt(p.x, p.y)?.safe) return 0;
            const chance = Math.floor(this.rule('noticeChance', {distance, range, stealth:this.stealthOf(p), level:e.level})) || 0;
            return chance > 0 && this.canSee(e, p, this.wayTo(e, p), look) ? clamp(chance, 0, 100) : 0;
        },
        
        /*  How likely (in %) enemy e's band (see bandWith) is to notice your piece p this
            turn: {chance, by (the piece of it with the best chance, or null)}. */
        bandNoticeChance: function(e, p, band = this.bandWith(e)) {
            let best = {chance:0, by:null};
            for (const q of band) {
                const chance = this.noticeChance(q, p);
                if (chance > best.chance) best = {chance, by:q};
            }
            return best;
        },
        
        /*  Enemy e's band knows of your pieces from now on (by: the one of yours that e
            noticed, for the log; with none, it was attacked). */
        alertBand: function(e, by = null) {
            if (!by && this.eatsOf(e)) e.provoked = true; // (see Devourers.js)
            if (!this.isUnaware(e)) return;
            for (const p of new Set([...this.bandWith(e), ...this.group(e)])) {
                delete p.unaware;
                delete p.roam;
            }
            // (Not told of, nor shown, one you don't know of)
            if (this.isLurking(e)) return;
            if (by) this.logCombat({kind:'noticed', a:this.whoOf(e), d:this.whoOf(by)});
            this.fx(e.x, e.y, '!', '--alert', {follow:e.id});
        },
        
        // ---- Picking pockets (Maynard, 12-27: see Traits.js, pickpocket) ----
        /*  What enemy e carries that could be lifted off it, [{item, holder}]: what isn't
            equipped, or in its hands, nor part of it: loose, or in what it has equipped (a
            quiver's arrows, a pouch's coins); a thing with what's in it, whole. */
        pocketsOf: function(e) {
            const out = [],
                look = holder => {
                    for (const item of holder.inventory?.items ?? []) {
                        const worn = item.equipped || item.held || this.itemKind(item).innate;
                        if (worn) look(item); else if (!this.isLiquid(item)) out.push({item, holder});
                    }
                };
            look(e);
            return out;
        },
        
        /*  Whether piece p of yours can try to pick e's pocket: an enemy next to it, in reach,
            that hasn't noticed your pieces, or that p is flanking (Maynard, 12-27: see
            Combat.isFlanking), with something to lift, p with a trait for it and the points. */
        canPickPocket: function(p, e) {
            return this.canAct(p) && e?.owner === 'enemy' && this.traitHas(p, 'pickpocket') && (this.isUnaware(e) || this.isFlanking(p, e)) && !this.isLurking(e) &&
                this.adjacent(p, e) && this.reachesPiece(p, e) && this.pocketsOf(e).length > 0;
        },
        
        /*  How likely (in %) piece p is to pick e's pocket: a Stealth check against the
            pickPocketDifficulty rule's, of e's level and stats. */
        pickPocketChance: function(p, e) {return this.checkChance(p, SKILL_STEALTH, this.pickPocketDifficulty(e));},
        pickPocketDifficulty: function(e) {return this.rule('pickPocketDifficulty', this.statVars(e)) || 0;},
        
        /*  Piece p of yours tries to pick e's pocket (see canPickPocket), for an action: a
            Stealth check, and on a success it has one of the things there are (see pocketsOf),
            any as likely, a whole stack, on the ground under it if it can't carry it; failing,
            e's band has noticed it, if it hadn't (see alertBand). XP only for a success.
            Returns whether it tried. */
        playerPickPocket: function(p, e) {
            return this.doAction(p, this.canPickPocket(p, e), null, () => {
                const {success, roll, chance} = this.skillCheck(p, SKILL_STEALTH, this.pickPocketDifficulty(e), 'success'),
                    all = this.pocketsOf(e), {item, holder} = all[Math.floor(this.combatRoll() * all.length)],
                    what = success ? this.itemLabel(item) : '', unaware = this.isUnaware(e);
                this.usedSkill(p, {kind:'pick-pocket', d:this.whoOf(e), what, success, roll, chance, unaware}, e.x, e.y,
                    success ? '+' + what : i18n(unaware ? 'fx-caught' : 'fx-nothing'));
                if (success) {
                    if (!item.left) this.goldFound += this.countOf({inventory:{items:[item]}}, ITEM_GOLD);
                    this.giveItem(p, this.takeOut(holder, item));
                } else {
                    this.alertBand(e, p);
                }
            });
        },
        
        /*  Each unaware band of roots (the tops of the current map's enemy squads) looks for
            your pieces (see above). */
        enemiesLook: function(roots) {
            const looked = new Set();
            for (const root of roots) {
                const id = root.band ?? 'squad:' + root.id;
                if (!this.isUnaware(root) || looked.has(id)) continue;
                looked.add(id);
                const leash = this.leashOf(root), threats = leash?.guard ? this.threatsTo(leash) : [];
                if (threats.length) {
                    this.alertBand(root, threats[0]);
                } else {
                    this.bandLooks(root, this.leashTargets(root));
                }
            }
        },
        
        /** @private The band of root looks for players (see above). */
        bandLooks: function(root, players) {
            const band = this.bandWith(root);
            for (const p of players) {
                const {chance, by} = this.bandNoticeChance(root, p, band);
                if (!by) continue;
                if (rollD100(this.rngFor('notice', root.id, p.id, this.turn)) <= chance) {
                    this.alertBand(by, p);
                    return;
                }
                const near = Math.min(...band.map(q => this.cellDist(q, p))), sneaked = root.sneaked ??= {};
                if (!(sneaked[p.id] <= near)) {
                    sneaked[p.id] = near;
                    this.earnXp(p, SKILL_STEALTH, Math.max(0, Math.round(XP_UNIT * this.rule('stealthXp', {chance}))) || 0);
                }
            }
        }
    });
})(hc);
