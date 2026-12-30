/*  People who wander (Maynard, 12-29: "let the NPCs wander a bit, but lets hold off on giving
    them full independent behaviors. Mostly just let them wander within about 20 hexes of
    the fire in the town square"; a module included in Game). A person whose file says they
    wander (see Talks.js: wanders, {fixture, within}) stands about for a while (LINGER turns,
    on average), then walks, a hex a turn, to somewhere else to stand: as often as not back
    by where they're from (their at, as far from it as its within), else anywhere no more
    than that many hexes from the first fixture of that kind their map has, that they can
    walk to. Where they're going (piece.goingTo, [x, y]) is saved with them.
    
    They walk over open ground, a step up or down at a time, over bridges and through doors,
    round what's in the way and anybody standing there, and keep out of liquids deeper than
    their ankles, clouds, winds and what would cut their feet (nothing hurts them, but they
    don't know that). A shut door takes a turn to open, and they shut it again as they step
    off it, however they found it (Maynard, 12-29: "they should close the doors behind them
    and not stop adjacent to doors").
    
    Where they stop: on a cell with no fixture (not in a doorway, or on a bridge), not next
    to a door, nor to what's opened or looked into (a shop's counter, a chest, a font, an
    altar: you'd want to stand there), with ROOMY of the cells round it to step to (so not
    in a corner or a passage). One who finds itself in a doorway, on a bridge or next to a
    door moves on at once. Otherwise nobody sets off with a piece of yours ALOOF hexes or
    less from them: they don't walk off as you come up to talk.
    
    What they do goes by the map's seed, who they are and the turn (see Game.rngFor), so a
    game goes the same way again. Only in the maps in play (see Game.liveMaps): while
    you're away, they are where you left them. */
(pkg => {
    'use strict';
    
    const LINGER = 60,  // how many turns one stands about before walking on, on average
        HOME = 0.5,     // how often a walk is back to where they're from
        ALOOF = 3,      // one with a piece of yours this many hexes off, or less, doesn't set off
        STEP = 0.5,     // how much higher or lower (m) a step of theirs goes
        WET = 50,       // how deep a liquid (mm) they'll walk through
        ROOMY = 4,      // how many of the cells round where one stops it could step to
        TRIES = 8,      // how many cells are tried, for somewhere to walk to, before all are looked at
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
        
        /** @private Whether somebody wandering would stop on cell (x, y): see above. */
        _standsAt: function(x, y, cells) {
            if (this._wanderCell(x, y, cells) !== CAN_STAY) return false;
            const {fixtures} = this.gameMap, near = this.neighbors(x, y);
            return !near.some(([nx, ny]) => {
                const f = fixtures.get(this.key(nx, ny)), kind = f ? this.fixtureType(f) : null;
                return !!f && (this._isDoor(f) || !!f.inventory || !!kind.holds || this.isAltar(f));
            }) && near.filter(([nx, ny]) => this._wanderCell(nx, ny, cells) && Math.abs(this.riseOf(x, y, nx, ny)) <= STEP).length >= ROOMY;
        },
        
        /** @private The cells person q could walk to now, no further than reach from center
            ({x, y}), nobody standing on them: a Map, each cell's key to {x, y, from (the one
            it's reached from, of these; null for q's own)}, the nearest first. Only as far
            as cell goal ([x, y]), if given. */
        _wanderWays: function(q, center, reach, cells, goal = null) {
            const found = new Map([[this.key(q.x, q.y), {x:q.x, y:q.y, from:null}]]);
            for (const c of found.values()) {
                if (goal && c.x === goal[0] && c.y === goal[1]) break;
                for (const [nx, ny] of this.neighbors(c.x, c.y)) {
                    const k = this.key(nx, ny);
                    if (!found.has(k) && this._wanderCell(nx, ny, cells) && !this.pieceAt(nx, ny) &&
                        this.cellDist(center, {x:nx, y:ny}) <= reach && Math.abs(this.riseOf(c.x, c.y, nx, ny)) <= STEP) {
                        found.set(k, {x:nx, y:ny, from:c});
                    }
                }
            }
            return found;
        },
        
        /** @private Where person q (who, as defined) walks to next, of ways (the cells it
            could: see _wanderWays), [x, y]: one it would stop on (see _standsAt), HOME of
            the time one by where they're from, if there's any; or null if there's nowhere. */
        _wanderTo: function(who, ways, cells, rng) {
            const all = [...ways.values()].slice(1),
                stands = c => this._standsAt(c.x, c.y, cells),
                pick = list => list.length ? (c => [c.x, c.y])(list[Math.floor(rng() * list.length)]) : null,
                from = this._personaAt(who),
                near = from && rng() < HOME ? new Set(this._spots(from, who.at.within || 1).map(([x, y]) => this.key(x, y))) : null,
                back = near ? pick(all.filter(c => near.has(this.key(c.x, c.y)) && stands(c))) : null;
            if (back) return back;
            // (Any of them, a few tries: most can be stood on, and looking at them all is slow)
            for (let i = 0; i < TRIES; i++) {
                const to = pick(all);
                if (to && this._standsAt(...to, cells)) return to;
            }
            return pick(all.filter(stands));
        },
        
        /** @private Person q (who, as defined), who wanders no further than who.wanders.within
            from center, does what it does this turn (see above); yours, your pieces in its
            map. */
        _wanderOne: function(q, who, center, cells, yours) {
            // (One who's further off than that, parted with there, say, comes back)
            const reach = Math.max(who.wanders.within, this.cellDist(center, q)),
                rng = this.rngFor('wander', q.persona, this.turn),
                at = () => this.key(...q.goingTo),
                inWay = this._wanderCell(q.x, q.y, cells) !== CAN_STAY || this._byDoor(q.x, q.y);
            if (!q.goingTo && !inWay && (rng() >= 1 / LINGER || yours.some(p => this.cellDist(p, q) <= ALOOF))) return;
            // (The way they were going, if its next step's still to be taken)
            let path = q.goingTo ? paths.get(q) : null;
            const [nx, ny] = path?.[0] ?? [],
                [gx, gy] = path?.at(-1) ?? [];
            if (!(path && gx === q.goingTo[0] && gy === q.goingTo[1] && this.cellDist(q, {x:nx, y:ny}) === 1 &&
                this._wanderCell(nx, ny, cells) && !this.pieceAt(nx, ny))) {
                let ways = q.goingTo ? this._wanderWays(q, center, reach, cells, q.goingTo) : null;
                if (!ways?.has(at())) {
                    // (Setting off; or there's no way there any more: somewhere else)
                    ways = this._wanderWays(q, center, reach, cells);
                    q.goingTo = this._wanderTo(who, ways, cells, rng);
                    if (!q.goingTo) {
                        delete q.goingTo;
                        paths.delete(q);
                        return;
                    }
                }
                path = [];
                for (let c = ways.get(at()); c.from; c = c.from) path.unshift([c.x, c.y]);
                paths.set(q, path);
            }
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
