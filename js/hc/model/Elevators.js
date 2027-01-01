/*  Elevators (a module included in Game; Maynard, 12-31: "a hex that goes up/down based on a
    timing pattern and/or a trigger"): ground that moves, straight up and down, with all that's on
    it. One's a platform of one or more hexes, its cells' terrain records each naming it
    (elevator: see Terrain.js), which move together.
    
    A map's file has them by name, "elevators":{name:{...}} (see parseElevators), and its layout's
    legend says which hexes are whose ("elevator":name: see LayoutKit.js), which are their pressure
    plates ("plate":name), and which fixtures work them ("works":name, a lever). A layout put at a
    place in the caverns (see CavernsLayouts.js; Maynard, 1-1) has its own "elevators", which are
    its map's "<place>/<name>":
    
    - stops: how high it stops, in meters, two or more, as heights in the layout are; it starts
      at the first, and goes along them to the last, and back;
    - speed: how far it goes in a turn, in meters (default 3);
    - waits: how many turns it stands at a stop before it goes on by itself; a number, for all of
      them, or a list, one each; null (the default), it stands there till it's sent. So 5 is a
      timing pattern, [null, 10] is sent up by a lever and comes down by itself;
    - weight: how many kg on it send it to its last stop, where it stays while they're on it;
      with less, it goes back to its first (default null: weight does nothing). With that, waits
      don't matter. If it has pressure plates (Maynard, 1-1), it's what's on those that counts, all
      of them together, and not what's on it: a pillar with a plate across the room is a door;
    - name: what it's called (default "platform").
    
    It moves at a turn's end (tickElevators), after what slides: what's on it goes with it, and
    nothing falls or climbs for that. Stepping onto it or off it is as onto any ground, as high as
    it is then: a climb, a fall. Nothing it goes past is hurt: it's never in the same hex.
    
    A lever (a fixture kind's lever; Use, from its hex or one next to it, an action: see
    playerPullLever) that's on the platform sends it on to its next stop, or while it's moving,
    back. One that isn't calls it to the stop nearest as high as the lever is; if it's there, it
    sends it on.
    
    A map's (GameMap.elevators) are name -> {name (its words), stops, speed (steps), waits, weight,
    cells and plates ([[x, y]], in the world, as its map's made), to (the stop it's at, or going to), way (1,
    up the list, or -1), top (steps), rested (turns it's stood there)}. Saved, but for what its
    file and its cells' records say. */
(pkg => {
    'use strict';
    
    const {isObj, TERRAIN_STEPS_PER_METER:STEPS} = pkg,
        {I18N:{get:i18n}} = myt,
        SPEED = 3,
        isWait = v => v === null || Number.isInteger(v) && v >= 1,
        
        // What's wrong with elevator e as a file has it, in words, or ''
        problemOf = e => !isObj(e) ? 'should be {stops, speed, waits, weight, name}' :
            !Array.isArray(e.stops) || e.stops.length < 2 || !e.stops.every(Number.isFinite) ||
                e.stops.some((h, i) => i && Math.round(h * STEPS) === Math.round(e.stops[i - 1] * STEPS)) ? 'stops should be two heights or more (meters), each not the last' :
            e.speed !== undefined && !(Number.isFinite(e.speed) && e.speed * STEPS >= 1) ? 'speed should be a number, at least ' + 1 / STEPS + ' (meters a turn)' :
            e.waits !== undefined && !(isWait(e.waits) || Array.isArray(e.waits) && e.waits.length === e.stops.length && e.waits.every(isWait)) ?
                'waits should be a whole number of turns, at least 1, or null, or a list of those, one for each stop' :
            e.weight != null && !(Number.isFinite(e.weight) && e.weight > 0) ? 'weight should be a number above 0 (kg)' :
            e.name !== undefined && !(typeof e.name === 'string' && e.name) ? 'name should be its name' :
            (k => k === undefined ? '' : `has ${k}, which isn't something an elevator has`)(
                Object.keys(e).find(k => !['stops', 'speed', 'waits', 'weight', 'name'].includes(k)));
    
    /*  A map file's elevators v (see above), those that make sense, the rest warned of. */
    pkg.parseElevators = (v, where) => {
        const out = {};
        if (v !== undefined && !isObj(v)) console.warn(where, 'elevators must be {name:{stops, ...}}');
        for (const [id, e] of Object.entries(isObj(v) ? v : {})) {
            const problem = problemOf(e);
            if (problem) console.warn(where, 'elevator', id, 'left out:', problem); else out[id] = structuredClone(e);
        }
        return out;
    };
    
    /*  The elevators of a map whose file has v (see parseElevators), as it begins: see
        GameMap.elevators; none of their stops as high as its ceiling, nor as low as its bottom
        (see GameMap.frame). */
    pkg.elevatorsOf = (v, {bottom, ceiling}) => new Map(Object.entries(v ?? {}).map(([id, e]) => {
        const stops = e.stops.map(h => Math.max(bottom + 1, Math.min(ceiling - 1, Math.round(h * STEPS))));
        return [id, {
            name:e.name ?? i18n('elevator-name'), stops, speed:Math.round((e.speed ?? SPEED) * STEPS),
            waits:Array.isArray(e.waits) ? [...e.waits] : stops.map(() => e.waits ?? null), weight:e.weight ?? null,
            cells:[], plates:[], to:0, way:1, top:stops[0], rested:0
        }];
    }));
    
    pkg.Elevators = new JS.Module('Elevators', {
        // ---- Which, and how it is ----
        /*  The elevator (x, y) is a hex of, or null. */
        elevatorAt: function(x, y) {
            const id = this.terrainAt(x, y)?.elevator;
            return id ? this.mapAt(x, y)?.elevators.get(id) ?? null : null;
        },
        
        /*  The elevator the pressure plate on (x, y) works, or null if there's none there. */
        plateAt: function(x, y) {
            const id = this.terrainAt(x, y)?.plate;
            return id ? this.mapAt(x, y)?.elevators.get(id) ?? null : null;
        },
        
        /*  Whether elevator e is on its way somewhere. */
        elevatorMoves: function(e) {return e.top !== e.stops[e.to];},
        
        /*  How much there is on elevator e, or on its plates if it has any (see above), kg:
            pieces, with what they carry (see Swimming.weightOf), what lies there, and fixtures,
            with what's in them (see Hauling.fixtureWeight). */
        elevatorLoad: function(e) {
            return (e.plates.length ? e.plates : e.cells).reduce((n, [x, y]) => {
                const p = this.pieceAt(x, y), f = this.world.fixtures.get(this.key(x, y));
                return n + (p ? this.weightOf(p) : 0) + (f ? this.fixtureWeight(f) / 1000 : 0) +
                    (this.groundAt(x, y)?.inventory.items ?? []).reduce((w, it) => w + this.itemWeight(it) / 1000, 0);
            }, 0);
        },
        
        /*  The stop elevator e goes to after the one it's at or going to, and which way along
            its stops that is: {to, way}. */
        elevatorNext: function(e) {
            const way = e.stops[e.to + e.way] === undefined ? -e.way : e.way;
            return {to:e.to + way, way};
        },
        
        /*  How elevator e is, for its hexes' words (see StatusText): {name, up (whether it's going
            up, or will), moves (m a turn, if it's moving), turns (till it goes by itself, or
            null), weight (the kg that send it, or null)}. */
        elevatorWords: function(e) {
            const moves = this.elevatorMoves(e), to = moves ? e.stops[e.to] : e.stops[this.elevatorNext(e).to];
            return {
                name:e.name, up:to > e.top, moves:moves ? e.speed / STEPS : 0,
                turns:moves || e.weight !== null || e.waits[e.to] === null ? null : Math.max(1, e.waits[e.to] - e.rested), weight:e.weight
            };
        },
        
        // ---- A turn's end ----
        /*  The current map's elevators go, or stand (see above). */
        tickElevators: function() {
            for (const e of this.gameMap.elevators.values()) {
                if (!e.cells.length) continue;
                const was = this.elevatorMoves(e);
                if (e.weight !== null) {
                    const to = this.elevatorLoad(e) >= e.weight ? e.stops.length - 1 : 0;
                    if (to !== e.to) Object.assign(e, {to, way:to ? 1 : -1, rested:0});
                } else if (!was && e.waits[e.to] !== null && e.rested >= e.waits[e.to]) {
                    Object.assign(e, this.elevatorNext(e), {rested:0});
                }
                if (this.elevatorMoves(e)) {
                    const from = e.top, goal = e.stops[e.to];
                    this.moveElevator(e, goal > from ? Math.min(goal, from + e.speed) : Math.max(goal, from - e.speed));
                    this.glideFx(e.cells, (e.top - from) / STEPS, !was);
                    const ends = !this.elevatorMoves(e);
                    if ((ends || !was) && e.cells.some(c => this.inSight(...c))) {
                        this.logCombat({kind:'elevator', what:e.name, up:e.top > from, ends, starts:!was});
                    } else if (!was && e.plates.some(c => this.inSight(...c))) {
                        this.logCombat({kind:'elevator-heard'}); // (out of sight of its plate)
                    }
                } else {
                    e.rested++;
                }
            }
        },
        
        /*  Elevator e's hexes are top steps high, with all that's on them. */
        moveElevator: function(e, top) {
            e.top = top;
            for (const [x, y] of e.cells) {
                this.rememberSeen(x, y);
                const t = this.terrainAt(x, y);
                this.world.terrain.set(this.key(x, y), this.makeTerrain(x, y, {...t, top}));
                // (What's spilled on it, and round it, runs)
                this.settle(x, y);
                this.settleAround(x, y);
                this.rampsRestOn(x, y);
            }
            this.world.changed();
        },
        
        // ---- Levers ----
        /*  The lever on (x, y) piece p could pull, or null: one you know of that works an
            elevator. */
        leverAt: function(p, x, y) {
            const f = this.canAct(p) ? this.fixtureAt(x, y) : null;
            return f && this.fixtureType(f).lever && this.mapAt(x, y)?.elevators.has(f.works) &&
                (x === p.x && y === p.y || this.inReach(p, x, y, this.fixtureHeight(f))) ? f : null;
        },
        
        /*  Piece p of yours pulls the lever on (x, y) (see above), for an action. Returns whether
            it did. What it works goes from the turn's end. */
        playerPullLever: function(p, x, y) {
            const f = this.leverAt(p, x, y);
            return this.doAction(p, !!f, null, () => {
                const e = this.mapAt(x, y).elevators.get(f.works), on = this.elevatorAt(x, y) === e,
                    here = this.standingTop(x, y),
                    home = on ? e.to : e.stops.reduce((best, h, i) => Math.abs(h - here) < Math.abs(e.stops[best] - here) ? i : best, 0);
                this.rememberFixture(x, y);
                f.state = {...f.state, thrown:!f.state?.thrown};
                if (home !== e.to) {
                    Object.assign(e, {to:home, way:Math.sign(home - e.to), rested:0});
                } else if (on && this.elevatorMoves(e)) {
                    // (Back to the stop it was coming from)
                    Object.assign(e, {to:e.to - e.way, way:-e.way, rested:0});
                } else if (!this.elevatorMoves(e)) {
                    Object.assign(e, this.elevatorNext(e), {rested:0});
                }
                this.world.changed();
                this.logCombat({kind:'lever', a:this.whoOf(p), up:e.stops[e.to] > e.top, what:e.name});
            });
        }
    });
})(hc);
