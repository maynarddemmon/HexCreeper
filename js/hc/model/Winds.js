/*  Winds that always blow, and air that holds you up (a module included in Game; Maynard,
    12-23, for the Wind Caverns). Both are fixtures (see Fixtures.js), so a map's generator lays
    them (see CavernsWinds.js), and they're seen, remembered and saved as any is:
    
    - A steady wind (a kind that "blows": {"push":n}, and is orientable), blowing toward its
      facing, always. A lane of them is a row of such cells. What it does to a piece on it:
      - at a turn's end, it's shoved push cells (1 if not given) the way it blows, as by a gust
        (see Gusts.js: it may stand firm, too heavy it isn't moved, over a ledge it falls,
        into a hole it's gone), but not if it's lying prone or rides the wind (a leap: see
        Traits.js);
      - a step along it costs less, one against it more (the windStep rule, of along: 1,
        straight along it, to -1, straight against it: see windStepOf);
      - a shot or a throw through it goes astray (the windShot rule, of across and against,
        how many cells of it the line goes through, each by how much it blows across the line,
        and against it: see windOnShot);
      - what's in the air in it is carried along (see Gases._stirGases).
    - An updraft (a kind that "lifts": {}), over a hole: while it blows, it can be stood on, as
      if it were ground, f.top steps up (what its generator says). The air lifts you: a step
      or a jump to it or off it is never a climb or a fall, however high the ground there (see
      Swimming.climbRiseOf), and a step costs half (LIFT_STEP). But it holds a piece for one
      turn's end (Maynard, 12-23: "you jump or step on and if you can't step onto another or
      solid ground you fall"): one that's still on the same updraft at the end of the next
      falls to its death (p.lifted: [x, y], the one that held it last). What rides the wind
      isn't dropped. With "every":[on, off], it's fitful: it blows for on turns, then doesn't
      for off, from f.phase; what's on it when it dies falls. What's dropped onto one is lost.
    
    Your pieces' routes and followers, and the enemies, keep off what would drop them or blow
    them over a ledge (see windRisk, Risks.riskAt). */
(pkg => {
    'use strict';
    
    const {hex, isObj, isNatNum, check:{num}} = pkg,
        {I18N:{get:i18n}} = myt,
        LIFT_STEP = 0.5,
        // How much of each gas a wind carries to the next cell a turn: less of a flame, that's
        // held where it burns
        CARRIES = 0.6, CARRIES_FLAME = 0.25,
        // The ways of hex.dirs, as directions: [x, y], one long
        WAYS = hex.dirs.map(([dx, dy]) => {
            const [ox, oy] = hex.center(0, 0), [x, y] = hex.center(dx, dy), l = Math.hypot(x - ox, y - oy);
            return [(x - ox) / l, (y - oy) / l];
        });
    
    /*  A fixture kind's blows, and its lifts (see above), made usable ({push}; {every:[on, off]
        or null}): null without, undefined if it doesn't make sense. */
    pkg.parseBlows = v => v === undefined ? null :
        isObj(v) && (v.push === undefined || num(v.push) && Number.isInteger(v.push) && v.push >= 1) ? {push:v.push ?? 1} : undefined;
    pkg.parseLifts = v => v === undefined ? null :
        isObj(v) && (v.every === undefined || Array.isArray(v.every) && v.every.length === 2 && v.every.every(n => isNatNum(n) && n >= 1)) ?
            {every:v.every ? [...v.every] : null} : undefined;
    
    pkg.Winds = new JS.Module('Winds', {
        // ---- Steady winds ----
        /*  The steady wind on cell (x, y) (whether you know of it or not): its fixture, or
            null. */
        windAt: function(x, y) {
            const f = this.world.fixtures.get(this.key(x, y));
            return f && this.fixtureType(f).blows ? f : null;
        },
        
        /*  Whether piece p rides the wind (see above): nothing of it moves or drops it. */
        ridesWind: function(p) {return !!this.leapOf(p);},
        
        /*  What the wind makes a step from (ax, ay) to (bx, by), next to it, cost, as a
            multiple of what it would: the windStep rule's, of the wind it steps into, or else
            out of; into or out of an updraft, LIFT_STEP. */
        windStepOf: function(ax, ay, bx, by) {
            if (this.liftAt(bx, by) || this.liftAt(ax, ay)) return LIFT_STEP;
            const f = this.windAt(bx, by) ?? this.windAt(ax, ay);
            if (!f) return 1;
            const dir = hex.dirs.findIndex(([dx, dy]) => ax + dx === bx && ay + dy === by);
            if (dir < 0) return 1;
            const along = Math.round(1000 * (WAYS[dir][0] * WAYS[f.facing][0] + WAYS[dir][1] * WAYS[f.facing][1])) / 1000,
                v = this.rule('windStep', {along});
            return Number.isFinite(v) ? Math.max(0.1, v) : 1;
        },
        
        /*  What the winds on cells ([[x, y]]) do to the accuracy of a shot going the way way
            ([x, y], any length): the windShot rule's (see above), rounded; 0 with none. */
        windOnShot: function(cells, [wx, wy]) {
            const l = Math.hypot(wx, wy) || 1;
            let across = 0, against = 0;
            for (const [x, y] of cells) {
                const f = this.windAt(x, y);
                if (!f) continue;
                const [ux, uy] = WAYS[f.facing], along = (wx * ux + wy * uy) / l;
                across += Math.abs(wx * uy - wy * ux) / l;
                against += Math.max(0, -along);
            }
            return across || against ? Math.round(this.rule('windShot', {across, against})) || 0 : 0;
        },
        
        /*  Where the steady wind it's in would put piece p at the end of this turn: as
            Knockback.knockWay, or null if it isn't in one, is out of it (see above), or
            there's nowhere for it to go. */
        steadyWay: function(p, x = p.x, y = p.y) {
            const f = this.windAt(x, y);
            if (!f || this.isProne(p) || this.ridesWind(p)) return null;
            return this.windWay(x === p.x && y === p.y ? p : {...p, x, y}, (f.facing + 3) % 6, this.fixtureType(f).blows.push, true);
        },
        
        /*  The steady winds of the current map shove what's in them, at a turn's end. */
        tickWinds: function() {
            const blown = this.mapPieces().filter(p => this.steadyWay(p));
            if (blown.length) {
                this.blowPieces(blown.map(p => {
                    const f = this.windAt(p.x, p.y);
                    return {p, from:(f.facing + 3) % 6, cells:this.fixtureType(f).blows.push};
                }), true);
            }
        },
        
        /*  How much of n % of gas (a kind of gas) over cell (x, y) the wind there carries on,
            and to where: {to:[x, y], n}, or null if there's none, or it can't go there. */
        carriedGas: function(x, y, gas, n) {
            const f = this.windAt(x, y);
            if (!f) return null;
            const to = this.step(x, y, ...hex.dirs[f.facing]);
            return this.isAiry(...to) ? {to, n:n * (gas.flame ? CARRIES_FLAME : CARRIES)} : null;
        },
        
        // ---- Updrafts ----
        /*  Whether updraft f blows on turn turn (see above). */
        liftBlows: function(f, turn = this.turn) {
            const {every} = this.fixtureType(f).lifts ?? {};
            if (!every) return true;
            const n = every[0] + every[1];
            return (((turn + (f.phase ?? 0)) % n) + n) % n < every[0];
        },
        
        /*  The updraft that holds up what's on cell (x, y) now (see above; whether you know
            of it or not), or null: none, or not blowing. */
        liftAt: function(x, y) {
            const f = this.world.fixtures.get(this.key(x, y));
            return f && this.fixtureType(f).lifts && this.liftBlows(f) ? f : null;
        },
        
        /*  How high updraft f holds a piece, in steps. */
        liftTop: function(f) {return f.top ?? 0;},
        
        /*  Whether what's dropped on cell (x, y) falls out of the world: a hole, or an updraft
            over one. */
        isBottomless: function(x, y) {return this.isHole(x, y) || !!this.liftAt(x, y);},
        
        /*  Whether the updraft piece p is on will drop it at the end of this turn (see above):
            it held it at the end of the last, or it's dying. */
        liftDrops: function(p) {
            const f = this.liftAt(p.x, p.y);
            return !!f && (!this.liftBlows(f, this.turn + 1) ||
                !this.ridesWind(p) && p.lifted?.[0] === p.x && p.lifted[1] === p.y);
        },
        
        /*  The updrafts of the current map, at a turn's end, once the winds have blown: each
            holds up what's just come to it, and drops what it held up last turn, as does one
            that's stopped blowing. */
        tickLifts: function() {
            for (const p of this.mapPieces()) {
                if (this.over) return;
                const f = this.world.fixtures.get(this.key(p.x, p.y)),
                    lifts = !!f && !!this.fixtureType(f).lifts,
                    held = p.lifted?.[0] === p.x && p.lifted[1] === p.y;
                if (!lifts) {
                    delete p.lifted;
                } else if (this.liftBlows(f) && (this.ridesWind(p) || !held)) {
                    if (this.ridesWind(p)) continue;
                    p.lifted = [p.x, p.y];
                    this.logCombat({kind:'lifted', a:this.whoOf(p)});
                    this.fx(p.x, p.y, i18n('fx-lifted'), '--place-ink', {});
                } else {
                    this.knocks = (this.knocks ?? 0) + 1; // (see Knockback.thrown)
                    this.logCombat({kind:'lift-fell', a:this.whoOf(p), hole:this.surfaceOf(this.terrainAt(p.x, p.y))?.name?.toLowerCase() ?? ''});
                    this.fallInto(p, p.x, p.y);
                }
            }
        },
        
        /*  What the wind on cell (x, y) could do to piece p, there at a turn's end (see
            Risks.riskAt): {hp, on average, lethal}, or null for nothing. An updraft's lethal:
            it's no place to stop. */
        windRisk: function(p, x, y) {
            const f = this.liftAt(x, y);
            if (f) return this.ridesWind(p) && !this.fixtureType(f).lifts.every ? null : {hp:0, lethal:true};
            const way = this.steadyWay(p, x, y);
            return !way ? null : way.hole ? {hp:0, lethal:true} :
                way.drop > 0 ? {hp:this.fallDamage(way.drop, way.x, way.y) * (1 - this.knockResistChance(p, way.cells) / 100), lethal:false} : null;
        },
        
        /*  Words for what fixture f, a wind or an updraft, does now, for its status: []
            for any other. */
        windWords: function(f) {
            const kind = this.fixtureType(f);
            return kind.blows ? [i18n('wind-blows', i18n('way-' + pkg.bridges.DIR_NAMES[f.facing]))] :
                !kind.lifts?.every ? [] :
                [i18n(!this.liftBlows(f) ? 'lift-still' : this.liftBlows(f, this.turn + 1) ? 'lift-blows' : 'lift-dying')];
        }
    });
})(hc);
