/*  Discharges (a module included in Game; Maynard, 12-23: the Crystal Caverns' crystals): a
    fixture whose kind has a discharge (see Fixtures.js) strikes at what comes near it. What
    sets it off is a piece stepping (or landing, or being knocked: see steppedNear) within
    so many cells of it, with a clear line from it to there (a wall's in the way, a piece
    or a crystal isn't).
    
        discharge   {damage (what it does: a harm, by damage type, see Harms.js), within (the
                    cells a step sets it off in, default 1), range (how far it reaches,
                    default within), by ("anyone", the default, or "player": only a piece of
                    yours sets it off), accuracy (that of its attack, against the defense of
                    what it's at; without one, it can't miss), cooldown ([min, max] turns
                    till it's ready again), pours ({fluid:[min, max] mL}: what it leaves on
                    the cell it strikes), fuse (turns), color (of what it throws)}
    
    Without a fuse, it strikes the piece that set it off, at once, and then it's spent: dark
    till its cooldown's gone by, its light coming back as it does (its state's spent: see
    Fixtures.glowOf). It's awake then, and ready again strikes the nearest piece within its
    range (Maynard: set off at 2 hexes, reaching 3 to 5), and again each time it's ready,
    till there's nobody in its range, when it's quiet till somebody sets it off again.
    
    With a fuse, it goes off itself: set off, it flares (its state's lit), and that many
    turns after the one it's set off in, at the turn's end, it bursts: everyone within its
    range with a clear line to it takes its damage, all of it next to it, less further out,
    by even steps; so do fixtures that can be broken (less their hardness), and those with a
    fuse are lit by it. Then it's gone. Broken before that (a blow, a shot, another's burst),
    it bursts then and there.
    
    What each does knocks back what it hurts, if its damage type does (see Knockback.js).
    When it's ready, or bursts, is on the schedule (readyAt, burstAt: saved with it, as are
    spentAt and awake; see Schedule.js). */
(pkg => {
    'use strict';
    
    const {rollD100, check:{num, optString}, isNatNum, isIntOfAtLeast, isObj} = pkg,
        {I18N:{get:i18n}} = myt,
        BY = ['anyone', 'player'],
        FROM = 0.75, // how far up it what it throws comes from (a share of its height)
        isSpan = (v, least) => Array.isArray(v) && v.length === 2 && v.every(num) && v[0] >= least && v[0] <= v[1];
    
    /*  A kind's discharge (see above), with the defaults: null without one, undefined if it
        doesn't make sense (a fluid that isn't known is warned of once the data's in: see
        DataCheck.js). */
    pkg.parseDischarge = v => {
        if (v === undefined) return null;
        if (!isObj(v)) return undefined;
        const within = v.within ?? 1,
            out = {
                damage:v.damage, within, range:v.range ?? within, by:v.by ?? BY[0], accuracy:v.accuracy ?? null,
                cooldown:v.cooldown ?? null, pours:v.pours ?? null, fuse:v.fuse ?? null, color:v.color ?? null
            };
        return pkg.Damage.isHarm(out.damage) && isIntOfAtLeast(within, 1) && isIntOfAtLeast(out.range, within) && BY.includes(out.by) &&
            (out.accuracy === null || num(out.accuracy)) && (out.fuse === null || isNatNum(out.fuse)) &&
            (out.fuse !== null || (isSpan(out.cooldown, 1) && out.cooldown.every(isNatNum))) && optString(v.color) &&
            (out.pours === null || (isObj(out.pours) && Object.values(out.pours).every(ml => isSpan(ml, 0)))) ? out : undefined;
    };
    
    pkg.Discharges = new JS.Module('Discharges', {
        /*  Fixture f's discharge (see above), or null. */
        dischargeOf: function(f) {return this.fixtureType(f).discharge ?? null;},
        
        /*  The fixtures with a discharge in the map (x, y) is in (see Fixtures.fixturesToTick)
            that a piece at (x, y) is no more than reach(its discharge) cells from. */
        dischargesNear: function(x, y, reach) {
            const m = this.mapAt(x, y);
            return !m ? [] : this.fixturesToTick(m).discharges.filter(f => this.cellDist(f, {x, y}) <= reach(this.dischargeOf(f)));
        },
        
        /*  Whether what fixture f throws gets to (x, y) (piece p's middle, were it there: the
            one there, if not given): a clear line from near its top (see Sight.lineOfFire). */
        dischargeReaches: function(f, x, y, p = this.pieceAt(x, y)) {
            return this.cellDist(f, {x, y}) <= 1 || !!this.lineOfFire(
                {x:f.x, y:f.y, id:null, eyes:FROM * this.fixtureHeight(f)}, p ? {...p, x, y} : {x, y});
        },
        
        /*  Whether fixture f, as it is now, would be set off by a step by piece p to (x, y). */
        wouldSetOff: function(p, f, x, y) {
            const d = this.dischargeOf(f);
            return (d.by === 'anyone' || p.owner === d.by) && !f.state?.spent && !f.state?.lit &&
                this.cellDist(f, {x, y}) <= d.within && this.dischargeReaches(f, x, y, p);
        },
        
        /*  Piece p has just stepped, landed or been knocked where it is: what's near it that
            this sets off does what it does (see above), till p's gone, or moved by it (it's
            noticed where it comes down). */
        steppedNear: function(p) {
            if (!this.pieces.has(p.id) || this.over) return;
            const {x, y} = p;
            for (const f of this.dischargesNear(x, y, d => d.within)) {
                if (!this.pieces.has(p.id) || this.over || p.x !== x || p.y !== y) return;
                if (this.world.fixtures.get(this.key(f.x, f.y)) !== f || !this.wouldSetOff(p, f, x, y)) continue;
                if (this.dischargeOf(f).fuse === null) {
                    this.dischargeAt(f, p);
                } else {
                    this.lightFuse(f);
                }
            }
        },
        
        /*  Fixture f changes state ({name:value}): as it was is kept for where it's out of
            sight, and it's drawn anew. */
        _setDischarge: function(f, state) {
            this.rememberFixture(f.x, f.y);
            f.state = {...f.state, ...state};
            this.world.changed();
        },
        
        /*  Fixture f strikes at piece p (see above), and is spent: a hit roll if it has an
            accuracy, then its damage, less what p's armor and resistance stop; what it pours
            is on p's cell either way. Logged. */
        dischargeAt: function(f, p) {
            const d = this.dischargeOf(f), [least, most] = d.cooldown, {x, y} = p;
            f.awake = true;
            f.spentAt = this.turn;
            f.readyAt = this.turn + this.rollRange(least, most);
            this._setDischarge(f, {spent:true});
            this.schedule('recharge', f);
            this.flight(f, {innate:{color:d.color ?? this.fixtureType(f).fillColor}}, x, y, () => {
                const chance = d.accuracy === null ? 100 : this.dischargeChance(f, p),
                    roll = d.accuracy === null ? 0 : rollD100(() => this.combatRoll()),
                    what = this.fixtureType(f).name;
                if (d.pours) {
                    this.addToMix(x, y, Object.fromEntries(Object.entries(d.pours)
                        .map(([fluid, [a, b]]) => [fluid, Math.round(a + (b - a) * this.combatRoll())])));
                }
                if (roll > chance) {
                    this.logCombat({kind:'discharge-miss', d:this.whoOf(p), what, roll, chance});
                    this.fx(x, y, 'miss', '--miss', {});
                    return;
                }
                this._dischargeHurts(f, p, 1);
            });
        },
        
        /*  How likely (%) fixture f's attack is to hit piece p (see Combat.hitChance). */
        dischargeChance: function(f, p) {
            return this.hitChance({x:f.x, y:f.y, effects:[]}, p, {accuracy:this.dischargeOf(f).accuracy, attack:{kind:'innate'}});
        },
        
        /** @private Piece p takes share (of 1) of what fixture f does, and is knocked back by it.
            Logged. */
        _dischargeHurts: function(f, p, share) {
            const harm = this.harmParts(p, this.dischargeOf(f).damage, {armor:true, scale:share});
            this.logCombat({kind:'discharge', d:this.whoOf(p), what:this.fixtureType(f).name, dmg:Math.round(harm.total * 100) / 100});
            if (!(harm.total > 0)) this.fx(p.x, p.y, '0', '--miss', {});
            this.dealHarm(p, harm);
            this.knockBack(p, f, harm.parts);
        },
        
        /*  Fixture f's ready again: if it's awake, it strikes the nearest piece it can (your
            piece first, of those as near), or there being none, it's quiet. */
        recharged: function(f) {
            delete f.readyAt;
            delete f.spentAt;
            this._setDischarge(f, {spent:false});
            if (!f.awake) return;
            const d = this.dischargeOf(f),
                mine = p => p.owner === 'player' ? 0 : 1,
                near = this.mapPieces().filter(p => (d.by === 'anyone' || p.owner === d.by) &&
                    this.cellDist(p, f) <= d.range && this.dischargeReaches(f, p.x, p.y, p))
                    .sort((a, b) => this.cellDist(a, f) - this.cellDist(b, f) || mine(a) - mine(b) || a.id - b.id)[0];
            if (near) {
                this.dischargeAt(f, near);
            } else {
                delete f.awake;
            }
        },
        
        // ---- Those with a fuse ----
        /*  Fixture f flares: it bursts at the end of the turn, its fuse's turns from now. */
        lightFuse: function(f) {
            if (f.state?.lit) return;
            f.burstAt = this.turn + this.dischargeOf(f).fuse + 1;
            this._setDischarge(f, {lit:true});
            this.schedule('burst', f);
            if (this.inSight(f.x, f.y)) {
                this.logCombat({kind:'flares', what:this.fixtureType(f).name});
                this.fusesLit = (this.fusesLit ?? 0) + 1; // (going somewhere by itself, a piece stops: see AutoPilot)
            }
            this.fx(f.x, f.y, i18n('fx-flares'), '--dmg', {});
        },
        
        /*  How much of its damage (of 1) fixture f's burst does dist cells from it. */
        burstShare: function(f, dist) {
            const {range} = this.dischargeOf(f);
            return dist > range ? 0 : (range + 1 - Math.max(1, dist)) / range;
        },
        
        /*  Fixture f bursts (see above): it's gone, and what's within its range takes it, the
            nearest first. gone: it is already (broken: see Fixtures.hurtFixture). */
        burstFixture: function(f, gone = false) {
            const d = this.dischargeOf(f),
                m = this.mapAt(f.x, f.y),
                within = t => t !== f && this.cellDist(f, t) <= d.range && this.dischargeReaches(f, t.x, t.y),
                nearest = (a, b) => this.cellDist(a, f) - this.cellDist(b, f) || (a.id ?? 0) - (b.id ?? 0),
                // (All of them as it bursts, before any of it's moved or broken)
                hit = this.mapPieces().filter(within).sort(nearest).map(p => [p, this.burstShare(f, this.cellDist(p, f))]),
                things = [...m.own(m.fixtures)].filter(g => g.hp != null && within(g)).sort(nearest);
            if (!gone) this.removeFixture(f);
            this.world.changed();
            if (this.inSight(f.x, f.y) || hit.some(([p]) => p.owner === 'player')) this.logCombat({kind:'bursts', what:this.fixtureType(f).name});
            this.fx(f.x, f.y, '', '--dmg', {blast:{radius:d.range + 0.5, color:d.color ?? this.fixtureType(f).fillColor}, dur:pkg.animMs(pkg.cfg.ANIM.BLAST_MS)});
            for (const [p, share] of hit) {
                if (this.over) return;
                if (this.pieces.has(p.id)) this._dischargeHurts(f, p, share);
            }
            for (const g of things) {
                if (this.over) return;
                if (this.world.fixtures.get(this.key(g.x, g.y)) !== g) continue;
                const share = this.burstShare(f, this.cellDist(g, f)), {immunities} = this.fixtureType(g),
                    dealt = Object.entries(d.damage).reduce((n, [type, v]) =>
                        n + this.rollHarmAmount(v) * share * (1 - pkg.Damage.valueOf(immunities, type) / 100), 0);
                this.hurtFixture(g, Math.max(0, Math.round(dealt - this.fixtureType(g).hardness)));
                if (this.world.fixtures.get(this.key(g.x, g.y)) === g && this.dischargeOf(g)?.fuse != null) this.lightFuse(g);
            }
        },
        
        /*  What fn does (a route: see AutoPilot) with what discharges would do left out of
            what cells risk (see dischargeRisk): whether they're all that's in the way. */
        unafraid: function(fn) {
            this.fearless = true;
            try {
                return fn();
            } finally {
                this.fearless = false;
            }
        },
        
        /*  What fixtures' discharges would do, on average, to piece p stepping to (x, y)
            (enter: those it'd set off, burst and all), and (an enemy) ending its turn there
            (stay: those lit already, which your pieces are told of and left to see to):
            {enter, stay}, in HP (see Risks.riskAt). */
        dischargeRisk: function(p, x, y) {
            let enter = 0, stay = 0;
            if (this.fearless) return {enter, stay};
            for (const f of this.dischargesNear(x, y, d => d.fuse === null ? d.within : d.range)) {
                const d = this.dischargeOf(f);
                if (this.wouldSetOff(p, f, x, y)) {
                    const chance = d.accuracy === null ? 1 : this.dischargeChance(f, {...p, x, y}) / 100;
                    enter += chance * this.expectedHarm(p, d.damage, {armor:true});
                } else if (f.state?.lit && p.owner !== 'player' && this.dischargeReaches(f, x, y, p)) {
                    stay += this.expectedHarm(p, d.damage, {armor:true, scale:this.burstShare(f, this.cellDist(f, {x, y}))});
                }
            }
            return {enter, stay};
        }
    });
    
    // It's ready again, or bursts, when it's due (see Schedule.js): the one on its cell
    const onCell = function(f) {
            const there = this.world.fixtures.get(this.key(f.x, f.y));
            return there && this.dischargeOf(there) ? there : null;
        },
        due = field => f => Number.isFinite(f[field]) ? f[field] : null,
        each = function(fn) {
            for (const f of this.world.fixtures.values()) if (this.dischargeOf(f)) fn(f);
        };
    pkg.Schedule.handle('recharge', {resolve:onCell, due:due('readyAt'), where:f => f, fire:function(f) {this.recharged(f);}, each});
    pkg.Schedule.handle('burst', {resolve:onCell, due:due('burstAt'), where:f => f, fire:function(f) {this.burstFixture(f);}, each});
})(hc);
