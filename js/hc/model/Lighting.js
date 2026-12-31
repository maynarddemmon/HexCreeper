/*  Lighting fires, and torches (a module included in Game; Maynard, 12-23: "lighting a fire is
    a camping check with flint and steel... if you don't have the skill you can still try but
    it's hard. Using a lit torch should be easy even if you don't have camping").
    
    What lights something, carried: a "lighter" (flint and steel: not used up), or what's
    lit already (a burning torch: "lit"); or a fire on the ground, or lava, to light a torch at.
    What's lit: a torch (what "lights": {into, what it is lit; catches, how readily, from 0 to
    1}), or what burns on a cell next to a piece (what lies there, a fixture, a liquid: see
    Fires.fuelOn), which starts a fire there (see Fires.kindle).
    
    With a lighter it's a check of Camping, against the lightDifficulty rule's of how readily
    what's lit catches (the readiest there is), for an action; a failure can be tried again.
    Camping can't be used untrained, but this can: at the untrainedPenalties rule's for it, a
    long way down (Maynard). Only one that can use Camping learns from it, by a success, and by
    a fire, not a torch (put out, it could be lit again and again). With a flame it's no check.
    
    A torch burns down as anything decays (its kind's decay: see Decayable.js), an unlit one's
    countdown standing still ("insideOf":[]), so one put out keeps what it had left. It's lit in
    the hand it's in, or a free one, and gives light, held or lying there, less of it over its
    last "low" turns. It can't be put in anything, and goes out as its bearer swims (see
    dousedSwimming), in what puts a fire out on the ground, and with no air (see tendFlames). Lying on what
    burns, dropped or thrown there, it sets light to it by the end of the turn (see flamesLie);
    on bare ground, it does nothing but light it. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {isObj, check:{nonNeg}} = pkg,
        SKILL = 'camping',
        FLAME = 20,         // how hot a fire has to be to light a torch at, %
        LEAST_AIR = 25,     // with less air than this, a flame goes out, % (as a fire: see Fires.js)
        DOUSES = 500 * pkg.TERRAIN_CELL_AREA, // ...and with so much water where it lies, mL
        DIM = 0.3,          // how bright a flame is as it goes out, of its full
        NEAR = 0.6,         // ...and how far it reaches
        isId = v => typeof v === 'string' && !!v;
    
    /*  An item kind's lights and lit as the data has them (see above), made usable; null for
        none, undefined if they don't make sense. */
    pkg.parseLights = v => v === undefined || v === null ? null :
        isObj(v) && isId(v.into) && nonNeg(v.catches) && v.catches <= 1 ? {into:v.into, catches:v.catches} : undefined;
    pkg.parseLit = v => v === undefined || v === null ? null :
        isObj(v) && isId(v.out) && nonNeg(v.low ?? 0) ? {out:v.out, low:v.low ?? 0} : undefined;
    
    pkg.Lighting = new JS.Module('Lighting', {
        // ---- Torches ----
        /*  Whether item it is lit: a burning torch. */
        isLit: function(it) {return !!this.itemKind(it).lit;},
        
        /** @private Item it becomes one of kind, with as many turns left as it had. */
        _turnInto: function(it, kind) {
            const left = this.decayTurnsLeft(it), lit = !!pkg.items.get(kind)?.lit;
            it.kind = kind;
            if (left === null) return;
            if (lit) {
                this.setDecayAt(it, this.turn + left);
            } else {
                delete it.decayAt;
                it.decayLeft = left;
            }
        },
        
        /*  Puts burning torch it out. */
        snuff: function(it) {
            const {lit} = this.itemKind(it);
            if (lit) this._turnInto(it, lit.out);
        },
        
        /*  How much of its light burning torch it gives: glow, or dimmer and nearer as it burns
            out (see above). */
        flameGlow: function(it, glow) {
            const {low} = this.itemKind(it).lit, left = this.decayTurnsLeft(it) ?? Infinity;
            if (!(left < low)) return glow;
            const share = left / low;
            return {...glow, strength:glow.strength * (DIM + (1 - DIM) * share), radius:glow.radius * (NEAR + (1 - NEAR) * share)};
        },
        
        /** @private Whether a flame at (x, y) goes out for want of air. */
        _airless: function(x, y) {return this.breathableAt(x, y) < LEAST_AIR;},
        
        /*  Swimming puts out piece p's burning torches, and its lamps that are lit, those it
            wears or holds (Maynard, 12-30: see Swimming.swimStep): a lamp's off, as if turned
            off (see Lamps.js). Logged, if it's yours. */
        dousedSwimming: function(p) {
            for (const it of this.wornItems(p)) {
                const what = this.itemKind(it).name;
                if (this.isLit(it)) {
                    this.snuff(it);
                } else if (this.isLamp(it) && this.itemGlow(it)) {
                    it.off = true;
                } else {
                    continue;
                }
                this.relight();
                if (p.owner === 'player') this.logCombat({kind:'torch-doused', a:this.whoOf(p), what});
            }
        },
        
        /*  Whether there's enough water on (x, y) to put out a flame lying there. */
        isDoused: function(x, y) {return this.waterOn(x, y) >= DOUSES;},
        
        /*  The current map's torches at a turn's end: each a piece has lit goes out if it's
            swimming (its lamps too), or with no air; one of yours says so, and that it's
            burning low. */
        tendFlames: function() {
            for (const p of this.mapPieces()) {
                if (this.mustSwim(p.x, p.y, this.heightOf(p))) this.dousedSwimming(p);
                for (const it of this.wornItems(p)) {
                    const {lit} = this.itemKind(it);
                    if (!lit) continue;
                    const out = this._airless(p.x, p.y) ? 'torch-airless' : null,
                        what = this.itemKind(it).name;
                    if (out) this.snuff(it);
                    if (p.owner === 'player' && (out || this.decayTurnsLeft(it) === lit.low)) {
                        this.logCombat({kind:out ?? 'torch-low', a:this.whoOf(p), what});
                    }
                }
            }
        },
        
        /*  The burning torches lying in the current map: each goes out in water, or with no
            air, or sets light to what burns there that isn't yet, onto lit (see
            Fires.burnFires). */
        flamesLie: function(lit) {
            const m = this.gameMap;
            for (const g of m.own(m.ground)) {
                const flames = g.inventory.items.filter(it => this.isLit(it));
                if (!flames.length) continue;
                const {x, y} = g;
                if (this.isDoused(x, y) || this._airless(x, y)) {
                    this.rememberGround(g);
                    for (const it of flames) this.snuff(it);
                    if (this.inSight(x, y)) this.fx(x, y, i18n('fx-flame-out'), '--place-ink', {});
                    continue;
                }
                const fuel = this._readiest(this.fuelOn(x, y).filter(({it}) => !flames.includes(it)));
                if (fuel && this.fireOn(x, y) < this.needsOf(fuel.burns)) lit.push([x, y, fuel.burns]);
            }
        },
        
        // ---- Lighting (see Verbs.js: light, snuff) ----
        /** @private Of fuel (see Fires.fuelOn), what catches most readily, or null. */
        _readiest: fuel => fuel.reduce((most, f) => !most || f.burns.catches > most.burns.catches ? f : most, null),
        
        /*  What could be lit on cell (x, y), as far as you know: its readiest fuel (see
            Fires.fuelOn), of its fixture only (part 'fixture'), of all but that ('cell'), or
            of either; or null. */
        lightable: function(x, y, part = null) {
            return this.isWall(x, y) ? null : this._readiest(this.fuelOn(x, y).filter(({of, it}) =>
                (of === 'fixture' ? it.revealedAt != null && part !== 'cell' : part !== 'fixture')));
        },
        
        /*  What fuel (see lightable) is called. */
        fuelName: function({of, it}) {
            return of === 'item' ? this.itemLabel(it) : of === 'fixture' ? this.fixtureName(it).toLowerCase() : pkg.items.get(it).name;
        },
        
        /*  Whether there's fire enough on (x, y) to light a torch at. */
        isFlameAt: function(x, y) {return this.fireOn(x, y) >= FLAME;},
        
        /*  Whether piece p carries something to light a fire with (a lighter or a flame). */
        canStrike: function(p) {
            let any = false;
            this.eachItem(p, it => {
                const kind = this.itemKind(it);
                any ||= kind.lighter || !!kind.lit;
            });
            return any;
        },
        
        /*  Whether piece p carries a torch that isn't lit. */
        hasTorch: function(p) {
            let any = false;
            this.eachItem(p, it => {any ||= !!this.itemKind(it).lights;});
            return any;
        },
        
        /** @private How readily what thing t (see Verbs.verbThings) names to be lit catches
            (0 to 1), or null if there's nothing there to. */
        _catches: function(t) {
            return t.kind === 'torch' ? this.itemKind(t.item).lights.catches : this.lightable(t.x, t.y, t.kind)?.burns.catches ?? null;
        },
        
        /*  How likely (%) piece p is to light what thing t names with what s does (see
            Verbs.verbThings), or null if it's certain (with a flame), or there's nothing to. */
        lightChance: function(p, s, t) {
            const catches = s.kind === 'lighter' ? this._catches(t) : null;
            return catches === null ? null : this.checkChance(p, SKILL, this.lightDifficulty(catches));
        },
        
        /*  How hard it is to light with flint and steel what catches so readily (0 to 1): the
            lightDifficulty rule's. */
        lightDifficulty: function(catches) {return this.rule('lightDifficulty', {catches}) || 0;},
        
        /*  Why piece p can't light what thing t names with what s does: '' if it can, else
            'over', 'player', 'worn-tool' (worn out), 'fuel' (nothing there burns, or it's too
            wet), 'here' (it's standing there), 'alight' (it's burning), 'airless', 'torch-water'
            (a torch, swimming), 'hands' (a torch, with no hand to hold it lit) or 'ap'. */
        lightProblem: function(p, s, t) {
            const torch = t.kind === 'torch', fuel = torch ? null : this.lightable(t.x, t.y, t.kind);
            let retval = '';
            if (this.over) {
                retval = 'over';
            } else if (p?.owner !== 'player') {
                retval = 'player';
            } else if (s.kind === 'lighter' && this.isBroken(s.item)) {
                retval = 'worn-tool';
            } else if (!torch && !fuel) {
                retval = 'fuel';
            } else if (!torch && t.x === p.x && t.y === p.y) {
                retval = 'here';
            } else if (fuel && this.fireOn(t.x, t.y) >= this.needsOf(fuel.burns)) {
                retval = 'alight';
            } else if (torch ? this._airless(p.x, p.y) : this._airless(t.x, t.y)) {
                retval = 'airless';
            } else if (torch && this.mustSwim(p.x, p.y, this.heightOf(p))) {
                retval = 'torch-water';
            } else if (torch && !this.inHand(t.item) && !this.freeHands(p).length) {
                retval = 'hands';
            } else if (!this.canAct(p)) {
                retval = 'ap';
            }
            return retval;
        },
        
        /*  Piece p lights what thing t names with what s does, if it can (see lightProblem),
            for an action: a check with a lighter, none with a flame (see above). Returns
            whether it tried. */
        playerLight: function(p, s, t) {
            return this.doAction(p, !this.lightProblem(p, s, t), null, () => {
                const torch = t.kind === 'torch', fuel = torch ? null : this.lightable(t.x, t.y, t.kind),
                    what = torch ? this.itemName(t.item) : this.fuelName(fuel),
                    [x, y] = torch ? [p.x, p.y] : [t.x, t.y],
                    check = s.kind !== 'lighter' ? {success:true} : this.skillCheck(p, SKILL, this.lightDifficulty(this._catches(t)),
                        torch || !this.canUseSkill(p, SKILL) ? 'none' : 'success');
                if (check.success && torch) {
                    this._lightTorch(p, t.item);
                } else if (check.success) {
                    this.kindle(x, y, fuel.burns);
                }
                this.usedSkill(p, {kind:'light', what, ...check}, x, y, i18n(check.success ? 'fx-lit' : 'fx-unlit'));
            });
        },
        
        /** @private Piece p's torch it is lit, in the hand it's in or else a free one. */
        _lightTorch: function(p, it) {
            const {into} = this.itemKind(it).lights;
            if (!this.inHand(it)) {
                this.takeOut(this.findItem(p, it.id).holder, it);
                this.unequip(it);
                this._turnInto(it, into);
                this.stow(p, it, {hold:true, force:true});
            } else {
                this._turnInto(it, into);
            }
        },
        
        /*  Piece p puts burning torch it, which it holds, or that lies on the ground in its
            reach (Maynard, 12-30; see Verbs.verbThings), out: for what a transfer costs. */
        snuffProblem: function(p, it) {
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !this.isLit(it) ? 'missing' :
                this.canAfford(p, this.transferCost(p)) ? '' : 'ap';
        },
        playerSnuff: function(p, it) {
            return this.doAction(p, !this.snuffProblem(p, it), () => this.transferCost(p), () => {
                this.snuff(it);
                this.world.changed(); // (one on the ground, drawn so)
                this.fx(p.x, p.y, i18n('fx-flame-out'), '--place-ink', {});
            });
        }
    });
})(hc);
