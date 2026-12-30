/*  People who wander (Maynard, 12-29: "let the NPCs wander a bit, but lets hold off on giving
    them full independent behaviors. Mostly just let them wander within about 20 hexes of
    the fire in the town square"; a module included in Game). A person whose file says they
    wander (see Talks.js: wanders, {fixture, within}) stands about, shifting a step or two
    every few turns (1 turn in SHIFT: Maynard, 12-29, "the NPCs just need to shift around a
    little more frequently rather than standing still"), and now and then (1 turn in LINGER)
    walks, a hex a turn, to somewhere else to stand: as often as not back by where they're
    from (their at, as far from it as its within), else anywhere no more than that many
    hexes from the first fixture of that kind their map has, that they can walk to. Where
    they're going (piece.goingTo, [x, y]) is saved with them.
    
    They walk over open ground, a step up or down at a time, over bridges and through doors,
    round what's in the way and anybody standing there (with no way left to where they were
    going, they stop where they are), and keep out of liquids deeper than
    their ankles, clouds, winds and what would cut their feet (nothing hurts them, but they
    don't know that). A shut door takes a turn to open, and they shut it again as they step
    off it, however they found it (Maynard, 12-29: "they should close the doors behind them
    and not stop adjacent to doors").
    
    Where they stop: on a cell with no fixture (not in a doorway, or on a bridge), not next
    to a door, nor to what's opened or looked into (a shop's counter, a chest, a font, an
    altar: you'd want to stand there), and not across the way: where, with them standing
    there, there'd be no way from one of the cells round it to another, but a long way
    round (further than ROUND hexes from it) if any. That's in a passage; or, with somebody
    else standing next to them, the two of them across something wider (Maynard, 12-29: two
    of them just inside the tavern's door, in the way to the barkeep). Other people standing
    about are in the way, for this, as walls are; your own pieces aren't, nor is anybody
    walking by. (A corner's fine: it's out of
    the way.) One who finds itself in a doorway, on a bridge, next to a door or across
    the way moves at once, somewhere near if it can. Nobody sets off on a walk with a piece of
    yours ALOOF hexes or less from them (they don't walk off as you come up to talk), but they
    shift about all the same.
    
    What they do goes by the map's seed, who they are and the turn (see Game.rngFor), so a
    game goes the same way again. Only in the maps in play (see Game.liveMaps): while
    you're away, they are where you left them. */
(pkg => {
    'use strict';
    
    const LINGER = 60,  // how many turns one stands about before walking somewhere else, on average
        SHIFT = 8,      // and before shifting, a step or two
        NEAR = 2,       // how many steps a shift is, at most
        HOME = 0.5,     // how often a walk is back to where they're from
        ALOOF = 3,      // one with a piece of yours this many hexes off, or less, doesn't set off on a walk
        STEP = 0.5,     // how much higher or lower (m) a step of theirs goes
        WET = 50,       // how deep a liquid (mm) they'll walk through
        ROUND = 4,      // how far from a cell a way round it is looked for (see _acrossWay)
        CAN_GO = 1,     // a cell they can go over (see _wanderCell)
        CAN_STAY = 2,   // and one with no fixture, to stop on
        // The way each is walking, [[x, y]] from its next step to where it's going: worked
        // out again only when the next step can't be taken (and after a game's loaded)
        paths = new WeakMap();
    
    pkg.Wander = new JS.Module('Wander', {
        /*  As a turn ends: each person in the current map who wanders (see above) sets off,
            takes a step, opens a door, or stands where they are. */
        wander: function() {
            const m = this.gameMap,
                folk = [...this.pieces.values()].filter(q => q.mapId === m.id && this.personaOf(q)?.wanders);
            if (!folk.length) return;
            const all = [...m.own(m.fixtures)],
                yours = this.allPiecesOf('player').filter(p => p.mapId === m.id),
                // (What each cell looked at is, for all of them this turn: see _wanderCell)
                cells = new Map();
            for (const q of folk) {
                const who = this.personaOf(q),
                    center = who.wanders.fixtures.map(kind => all.find(f => f.subtype === kind)).find(Boolean);
                if (center) this._wanderOne(q, who, center, cells, yours); else delete q.goingTo;
            }
        },
        
        /** @private Whether fixture f is a door: a step into it does something to it (see
            Fixtures.stepAction). */
        _isDoor: function(f) {
            return Object.values(this.fixtureType(f).actions).some(a => a.onStep);
        },
        
        /** @private What cell (x, y) of the current map is to somebody wandering: 0 (they
            can't go on it), CAN_GO (they can: a bridge, or a door, open or one a step would
            open) or CAN_STAY (open ground with no fixture). Kept in cells for the turn. */
        _wanderCell: function(x, y, cells) {
            const k = this.key(x, y);
            let v = cells.get(k);
            if (v === undefined) {
                const f = this.gameMap.fixtures.get(k),
                    h = this.mapAt(x, y) === this.gameMap ? this.hazardsAt(x, y) : null,
                    ok = this.mapAt(x, y) === this.gameMap &&
                        (!f ? this.isOpen(x, y) :
                            this._isDoor(f) ? !this.fixtureBlocks(x, y) || this.stepOpens(x, y) :
                            !!this.rampAt(x, y) && this.isOpen(x, y)) &&
                        !(h && (h.harms || h.air || h.harm || h.cuts || h.wind || h.liquid?.mm > WET));
                cells.set(k, v = !ok ? 0 : f ? CAN_GO : CAN_STAY);
            }
            return v;
        },
        
        /** @private Whether cell (x, y) is next to a door (see _isDoor). */
        _byDoor: function(x, y) {
            const {fixtures} = this.gameMap;
            return this.neighbors(x, y).some(([nx, ny]) => (f => !!f && this._isDoor(f))(fixtures.get(this.key(nx, ny))));
        },
        
        /** @private Whether person q standing on (x, y) is across the way (see above): of the
            cells round it that it could step to (if nobody of yours stood there; not where
            another person stands, unless they're on their way somewhere), there's one with
            no way to another, without going over (x, y) or further than ROUND from it. */
        _acrossWay: function(x, y, cells, q) {
            const open = (ax, ay, bx, by) => {
                    const p = this.pieceAt(bx, by);
                    return !!this._wanderCell(bx, by, cells) && Math.abs(this.riseOf(ax, ay, bx, by)) <= STEP &&
                        !(p !== q && this.isPerson(p) && !p.goingTo);
                },
                round = this.neighbors(x, y), free = round.map(([nx, ny]) => open(x, y, nx, ny));
            // (All in one run, going round it: each a step from the last)
            if (round.filter(([nx, ny], i) => free[i] &&
                !(free[(i + 5) % 6] && Math.abs(this.riseOf(...round[(i + 5) % 6], nx, ny)) <= STEP)).length <= 1) return false;
            const start = round[free.indexOf(true)], found = new Set([this.key(x, y), this.key(...start)]), queue = [start];
            for (const [cx, cy] of queue) {
                for (const [nx, ny] of this.neighbors(cx, cy)) {
                    const k = this.key(nx, ny);
                    if (!found.has(k) && this.cellDist({x, y}, {x:nx, y:ny}) <= ROUND && open(cx, cy, nx, ny)) {
                        found.add(k);
                        queue.push([nx, ny]);
                    }
                }
            }
            return round.some(([nx, ny], i) => free[i] && !found.has(this.key(nx, ny)));
        },
        
        /** @private Whether person q would stop on cell (x, y): see above. */
        _standsAt: function(x, y, cells, q) {
            if (this._wanderCell(x, y, cells) !== CAN_STAY) return false;
            const {fixtures} = this.gameMap;
            return !this._acrossWay(x, y, cells, q) && !this.neighbors(x, y).some(([nx, ny]) => {
                const f = fixtures.get(this.key(nx, ny)), kind = f ? this.fixtureType(f) : null;
                return !!f && (this._isDoor(f) || !!f.inventory || !!kind.holds || this.isAltar(f));
            });
        },
        
        /** @private The cells person q could walk to now, no further than reach from center
            ({x, y}), nobody standing on them: a Map, each cell's key to {x, y, from (the one
            it's reached from, of these; null for q's own), steps (how many it is from q)},
            the nearest first. Only as far as cell goal ([x, y]), if given, and no more than
            most steps. */
        _wanderWays: function(q, center, reach, cells, goal = null, most = Infinity) {
            const found = new Map([[this.key(q.x, q.y), {x:q.x, y:q.y, from:null, steps:0}]]);
            for (const c of found.values()) {
                if (goal && c.x === goal[0] && c.y === goal[1]) break;
                if (c.steps >= most) continue;
                for (const [nx, ny] of this.neighbors(c.x, c.y)) {
                    const k = this.key(nx, ny);
                    if (!found.has(k) && this._wanderCell(nx, ny, cells) && !this.pieceAt(nx, ny) &&
                        this.cellDist(center, {x:nx, y:ny}) <= reach && Math.abs(this.riseOf(c.x, c.y, nx, ny)) <= STEP) {
                        found.set(k, {x:nx, y:ny, from:c, steps:c.steps + 1});
                    }
                }
            }
            return found;
        },
        
        /** @private Where person q (who, as defined) goes next, of ways (the cells it
            could: see _wanderWays), [x, y]: one it would stop on (see _standsAt); on a walk
            (not a shift: far), HOME of the time one by where they're from, if there's any.
            Null if there's nowhere. */
        _wanderTo: function(q, who, ways, cells, rng, far) {
            const all = [...ways.values()].slice(1),
                // (The first of list it would stop on, taken in any order: most can be
                // stood on, and looking at them all is slow)
                oneOf = list => {
                    const left = [...list];
                    while (left.length) {
                        const i = Math.floor(rng() * left.length), c = left[i];
                        left[i] = left.at(-1);
                        left.pop();
                        if (this._standsAt(c.x, c.y, cells, q)) return [c.x, c.y];
                    }
                    return null;
                },
                from = far ? this._personaAt(who) : null,
                near = from && rng() < HOME ? new Set(this._spots(from, who.at.within || 1).map(([x, y]) => this.key(x, y))) : null;
            return (near && oneOf(all.filter(c => near.has(this.key(c.x, c.y))))) ?? oneOf(all);
        },
        
        /** @private Person q (who, as defined), who wanders no further than who.wanders.within
            from center, does what it does this turn (see above); yours, your pieces in its
            map. */
        _wanderOne: function(q, who, center, cells, yours) {
            // (One who's further off than that, parted with there, say, comes back)
            const reach = Math.max(who.wanders.within, this.cellDist(center, q)),
                pathTo = ways => {
                    const path = [];
                    for (let c = ways.get(this.key(...q.goingTo)); c?.from; c = c.from) path.unshift([c.x, c.y]);
                    return path;
                };
            let path = q.goingTo ? paths.get(q) : null;
            if (q.goingTo) {
                // (On their way: by the way they were going, if its next step's still to be
                // taken, or another; with none, they stop where they are)
                const [nx, ny] = path?.[0] ?? [], [gx, gy] = path?.at(-1) ?? [];
                if (!(path && gx === q.goingTo[0] && gy === q.goingTo[1] && this.cellDist(q, {x:nx, y:ny}) === 1 &&
                    this._wanderCell(nx, ny, cells) && !this.pieceAt(nx, ny))) {
                    path = pathTo(this._wanderWays(q, center, reach, cells, q.goingTo));
                    if (!path.length) delete q.goingTo;
                }
            }
            if (!q.goingTo) {
                // (Standing: a walk, a shift, or neither; at once, somewhere near if it
                // can, where they mustn't stay)
                const rng = this.rngFor('wander', q.persona, this.turn),
                    inWay = this._wanderCell(q.x, q.y, cells) !== CAN_STAY || this._byDoor(q.x, q.y) ||
                        this._acrossWay(q.x, q.y, cells, q),
                    roll = rng(),
                    far = !inWay && roll < 1 / LINGER && !yours.some(p => this.cellDist(p, q) <= ALOOF);
                if (!inWay && !far && roll >= 1 / LINGER + 1 / SHIFT) return;
                let ways = this._wanderWays(q, center, reach, cells, null, far ? Infinity : NEAR);
                q.goingTo = this._wanderTo(q, who, ways, cells, rng, far);
                if (!q.goingTo && inWay) {
                    ways = this._wanderWays(q, center, reach, cells);
                    q.goingTo = this._wanderTo(q, who, ways, cells, rng, true);
                }
                path = q.goingTo ? pathTo(ways) : null;
            }
            if (!path?.length) {
                delete q.goingTo;
                paths.delete(q);
                return;
            }
            paths.set(q, path);
            const c = {x:path[0][0], y:path[0][1]};
            const {fixtures} = this.gameMap;
            if (this.fixtureBlocks(c.x, c.y)) {
                // (A shut door: opening it is this turn's)
                const step = this.stepAction(q, c.x, c.y);
                if (step) this.actOnFixture(fixtures.get(this.key(c.x, c.y)), step.action);
                return;
            }
            const was = fixtures.get(this.key(q.x, q.y));
            this.applyMoves(q, [[q.id, c.x, c.y]]);
            // (Off a door: shut behind them, by the first thing they can do to it that puts
            // it in the way again)
            if (was && this._isDoor(was)) {
                const {actions} = this.fixtureType(was),
                    shut = this.fixtureActions(q, was).find(name =>
                        !(this.fixtureValue({...was, state:this.actedState(was, actions[name])}, 'moveCost') > 0));
                if (shut) this.actOnFixture(was, shut);
            }
            path.shift();
            if (!path.length) {
                delete q.goingTo;
                paths.delete(q);
            }
        }
    });
})(hc);
