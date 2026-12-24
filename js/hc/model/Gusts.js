/*  Gusts of wind (a module included in Game; Maynard, 12-23, the Eolian Caves: "periodic wind
    gusts that push the pieces 1 hex. Maybe once every 10-15 turns"): in a map whose file has
    "gusts" ({"every":[least, most], "cells":n}: turns from one to the next, 2 at the least;
    how many hexes it pushes, 1 if not given: Maynard, 12-23, the Wind Caverns), the wind
    blows through all of it at once, from one of the six ways, a new one each time.
    
    A turn's warning: the end of the turn before, the wind's rising, and it's said where from
    (map.gust, {at (the turn it blows), from (an index into hex.dirs, once it's rising: else
    null)}, saved with the map). At the end of the next, it blows: each piece that's in it is
    shoved a hex straight the way it blows, as if knocked back (see Knockback.js: it may stand firm;
    how heavy it is; over a ledge, it falls), but not knocked down, unless it falls. Those
    furthest downwind go first, so each makes room for the next.
    
    It carries what's in the air along with it (see Gases.blowGases).
    
    What's out of it (see inWind): a piece with a wall, or anything as tall as it is (higher
    ground, a pillar), in one of the SHELTER cells next to it the way the wind's from; one
    lying prone; and one that rides it (with a leap: see Traits.js). So a tunnel the wind
    blows along has it, and one across it doesn't. Pieces linked to each other hold on to
    each other: those of a tree that are in it stand firm or go together, by the best of
    their chances (else each gust would part a swarm).
    
    Only in the maps in play that go on (see Game.liveMaps); a map come back to has its wind
    start over. */
(pkg => {
    'use strict';
    
    const {rollBetween, rollD100, TERRAIN_STEPS_PER_METER:STEPS, isNatNum, hex} = pkg,
        {I18N:{get:i18n}} = myt,
        SHELTER = 2, // how many cells upwind what shelters a piece can be
        // (The top of the tree piece p's in, on game)
        topOf = (game, p) => {
            for (let q = p; q; q = game.parent(p)) p = q;
            return p;
        };
    
    /*  A map file's gusts (see above), made usable ({every:[least, most], cells}), or null for none;
        undefined if they don't make sense. */
    pkg.parseGusts = v => v === undefined ? null :
        pkg.isObj(v) && Array.isArray(v.every) && v.every.length === 2 && v.every.every(isNatNum) && v.every[0] >= 2 && v.every[0] <= v.every[1] &&
        (v.cells === undefined || isNatNum(v.cells) && v.cells >= 1) ? {every:[...v.every], cells:v.cells ?? 1} : undefined;
    
    pkg.Gusts = new JS.Module('Gusts', {
        /*  The current map's wind, at the end of a turn (see above). */
        tickGusts: function() {
            const m = this.gameMap, every = m.def?.gusts?.every;
            if (!every) return;
            if (!m.gust || m.gust.at < this.turn) m.gust = {at:this.turn + this._gustWait(every), from:null};
            if (m.gust.at === this.turn) {
                const {from} = m.gust;
                m.gust = {at:this.turn + this._gustWait(every), from:null};
                if (from !== null) this.blowGust(from);
            } else if (m.gust.at === this.turn + 1) {
                m.gust.from = Math.floor(this.combatRoll() * 6);
                this._gustShown('gust-rising', m.gust.from);
            }
        },
        
        /** @private How many turns till the next. */
        _gustWait: function(every) {return rollBetween(...every, () => this.combatRoll());},
        
        /** @private Says (log entry kind) and shows a gust from way from, if a piece of yours is
            in the map. */
        _gustShown: function(kind, from) {
            const p = this.mapPieces().find(q => q.owner === 'player');
            if (!p) return;
            this.logCombat({kind, from});
            const {GUST_MS} = pkg.cfg.ANIM;
            this.fx(p.x, p.y, '', '--miss', {gust:{to:(from + 3) % 6, strong:kind === 'gust'}, dur:pkg.animMs(GUST_MS)});
        },
        
        /*  Where the wind's rising from in the map cell (x, y) is in (an index into hex.dirs),
            to blow at the end of this turn; null if it isn't. */
        windRising: function(x, y) {
            const g = this.mapAt(x, y)?.gust;
            return g?.at === this.turn + 1 ? g.from : null;
        },
        
        /*  Whether piece p, where it is, is in a wind from way from (see above). */
        inWind: function(p, from) {
            if (this.isProne(p) || this.leapOf(p)) return false;
            const head = this.standingTop(p.x, p.y) + this.heightOf(p) * STEPS;
            let {x, y} = p;
            for (let i = 0; i < SHELTER; i++) {
                [x, y] = this.step(x, y, ...hex.dirs[from]);
                if (!this.mapAt(x, y) || this.isWall(x, y)) return false;
                const f = this.gameMap.fixtures.get(this.key(x, y));
                if (!this.isHole(x, y) && this.standingTop(x, y) + (f && this.fixtureBlocks(x, y) ? this.fixtureHeight(f) * STEPS : 0) >= head - 1e-6) return false;
            }
            return true;
        },
        
        /*  Where a wind from way from would put piece p, blowing it cells hexes (by default, as
            far as a gust in the current map does): as Knockback.knockWay, or null if it's
            out of it (unless it's surely in it: a steady wind, see Winds.js), too heavy, or
            there's nowhere for it to go. */
        windWay: function(p, from, cells = this.gameMap.def?.gusts?.cells ?? 1, surely = false) {
            const n = surely || this.inWind(p, from) ? Math.round(this.rule('knockBack', {cells, weight:this.weightOf(p)})) || 0 : 0;
            if (n < 1) return null;
            const [x, y] = this.step(p.x, p.y, ...hex.dirs[from]);
            return this.knockWay(p, {x, y}, n, true);
        },
        
        /*  Whether the wind that's rising, or that always blows where it is (see Winds.js),
            could do piece p real harm there: put it over a ledge, into a hole or into what
            would hurt it; or an updraft's about to drop it. (For going somewhere by itself: see
            AutoPilot.) */
        windThreatens: function(p) {
            const from = this.windRising(p.x, p.y),
                bad = way => !!way && (way.hole || way.drop > 0 || this.hurtsAt(p, way.x, way.y));
            return from !== null && bad(this.windWay(p, from)) || bad(this.steadyWay(p)) || this.liftDrops(p);
        },
        
        /*  A gust blows from way from through the current map (see above). */
        blowGust: function(from) {
            this._gustShown('gust', from);
            const cells = this.gameMap.def?.gusts?.cells ?? 1;
            this.blowPieces(this.mapPieces().filter(p => this.inWind(p, from)).map(p => ({p, from, cells})));
            if (this.over) return;
            this.raiseDust(from); // (see Gases.js)
            this.blowGases(from);
        },
        
        /*  Pieces are shoved by the wind: list, [{p, from (the way it's from), cells (how far)}],
            those furthest downwind first, each surely in it or if it's in it still (see
            windWay). */
        blowPieces: function(list, surely = false) {
            const [ox, oy] = hex.center(0, 0),
                // (How far upwind each is)
                up = ({p, from}) => {
                    const [x, y] = hex.center(p.x, p.y), [cx, cy] = hex.center(...hex.dirs[from]);
                    return x * (cx - ox) + y * (cy - oy);
                },
                blown = list.map(b => ({...b, up:up(b)})).sort((a, b) => a.up - b.up || a.p.id - b.p.id),
                firm = new Map(), // the top of each tree -> whether it stands firm
                moved = [];
            for (const {p, from, cells} of blown) {
                if (this.over) return;
                const way = this.pieces.has(p.id) ? this.windWay(p, from, cells, surely) : null;
                if (!way) continue;
                const top = topOf(this, p);
                if (!firm.has(top)) {
                    const roll = rollD100(() => this.combatRoll()),
                        chance = Math.max(...blown.filter(({p:q}) => this.pieces.has(q.id) && topOf(this, q) === top)
                            .map(({p:q}) => this.knockResistChance(q, cells)));
                    firm.set(top, roll <= chance);
                    if (roll <= chance) {
                        this.fx(p.x, p.y, i18n('fx-stands-firm'), '--miss', {});
                        this.logCombat({kind:'stands-firm', a:this.whoOf(p), roll, chance});
                    }
                }
                if (firm.get(top)) continue;
                this.thrown(p, way, {blown:true});
                moved.push(p);
            }
            for (const p of moved) if (this.pieces.has(p.id) && !this.over) this.sweptApart(p);
        }
    });
})(hc);
