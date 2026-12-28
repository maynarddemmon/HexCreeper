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
    perceptionRadius rule's, of its stats). The chance is the noticeChance rule's: more
    the nearer it is, less the better your piece's Stealth. Once one's noticed, the whole
    band is after all of yours, for good, but for a leashed one, which is unaware again
    once none of yours is near enough what it's leashed to. Attacking one of a band lets
    all of it know, and so does threatening a generator, those guarding it.
    
    Stealth earns the stealthXp rule's XP for each step a piece gets nearer to a band than
    it's been (piece.sneaked, on the band's first piece: {piece id:hexes}) with a chance to
    notice it, and isn't noticed: so not for waiting about in sight of one. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {SKILL_STEALTH, ITEM_GOLD, XP_UNIT, clamp, rollD100} = pkg,
        HOWS = ['post', 'roam', 'settle', 'leash'];
    
    pkg.Stealth = new JS.Module('Stealth', {
        /*  Whether piece p's an enemy that hasn't noticed your pieces (see above). */
        isUnaware: function(p) {return p?.owner === 'enemy' && HOWS.includes(p.unaware);},
        
        /*  Pieces are unaware of yours, each spending its time how says (see above). */
        setUnaware: function(pieces, how) {
            for (const p of pieces) p.unaware = how;
        },
        
        /*  The pieces of enemy p's band that are left, or with none, its squad. */
        bandWith: function(p) {
            return p.band != null ? [...this.pieces.values()].filter(q => q.owner === p.owner && q.band === p.band) : this.group(p);
        },
        
        /*  How far enemy e sees, for noticing your pieces, hexes: the perceptionRadius rule's,
            at least 1. */
        perceptionOf: function(e) {return Math.max(1, this.statRule('perceptionRadius', e));},
        
        /*  How likely (in %) enemy e, unaware, is to notice your piece p this turn: 0 if it
            can't see it (see above), or p's on a safe map; for one that eats metal, whether it
            goes for p at all (see MetalEaters.preyOf). */
        noticeChance: function(e, p) {
            // (One that eats metal goes by smell: see MetalEaters.js)
            if (this.eatsOf(e)) return this.preyOf(e).includes(p) ? 100 : 0;
            // (Not as far, for one with a trait for it: see Traits.js, seenFrom)
            const range = this.perceptionOf(e) * this.traitTimes(p, 'seenFrom'), distance = this.cellDist(e, p);
            if (distance > range || this.mapAt(p.x, p.y)?.safe) return 0;
            const chance = Math.floor(this.rule('noticeChance', {distance, range, stealth:this.skillValue(p, SKILL_STEALTH), level:e.level})) || 0;
            return chance > 0 && this.canSee(e, p, this.wayTo(e, p), {...this.lookOf(e), vision:range}) ? clamp(chance, 0, 100) : 0;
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
            if (!by && this.eatsOf(e)) e.provoked = true; // (see MetalEaters.js)
            if (!this.isUnaware(e)) return;
            for (const p of new Set([...this.bandWith(e), ...this.group(e)])) {
                delete p.unaware;
                delete p.roam;
            }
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
            return this.canAct(p) && e?.owner === 'enemy' && this.traitHas(p, 'pickpocket') && (this.isUnaware(e) || this.isFlanking(p, e)) &&
                this.adjacent(p, e) && this.inReach(p, e.x, e.y, this.heightOf(e)) && this.pocketsOf(e).length > 0;
        },
        
        /*  How likely (in %) piece p is to pick e's pocket: a Stealth check against the
            pickPocketDifficulty rule's, of e's level and stats. */
        pickPocketChance: function(p, e) {return this.checkChance(p, SKILL_STEALTH, this.pickPocketDifficulty(e));},
        pickPocketDifficulty: function(e) {return this.rule('pickPocketDifficulty', this.statVars(e)) || 0;},
        
        /*  Piece p of yours tries to pick e's pocket (see canPickPocket), for an action: a
            Stealth check, and on a success it has one of the things there are (see pocketsOf),
            any as likely, a whole stack, on the ground under it if it can't carry it; failing,
            e's band has noticed it, if it hadn't (see alertBand). XP only for a success. Returns whether it
            tried. */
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
