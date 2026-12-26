/*  Map goals and penalties. A goal is something to achieve and a penalty something to
    avoid; each has an expression (see Expr.js) over the values below. pkg.Goals, the
    module included in Game, evaluates them: evaluateObjectives. A goal may give xp the
    first time it's met; one that ends (or a penalty that does) can end the game. */
(pkg => {
    'use strict';
    
    const {hexDist} = pkg,
        
        // The values an expression can use, from the game.
        VALUES = {
            turn:g => g.turn,
            gold:g => g.goldHeld(),
            coreHp:g => (c => c ? g.hpShown(c) : 0)(g.getPlayerCore()),
            coreMaxHp:g => (c => c ? g.maxHpShown(c) : 0)(g.getPlayerCore()),
            coreLevel:g => g.getPlayerCore()?.level ?? 0,
            coreX:g => corePos(g).x,
            coreY:g => corePos(g).y,
            coreDist:g => hexDist(corePos(g), {x:0, y:0}),
            pieces:g => g.piecesOf('player').length,
            maxLevel:g => g.maxLevel(),
            totalLevels:g => g.totalLevels(),
            piecesLost:g => g.piecesLost,
            followersJoined:g => g.followersJoined,
            goldFound:g => g.goldFound,
            enemies:g => g.piecesOf('enemy').length,
            kills:g => g.kills,
            quadsVisited:g => g.gameMap.tileGenerator.visitedQuads?.size ?? 0, // with a generator that has quadrants
            // Teleporters (see Teleporters.js): those you've seen (or all there are, without
            // fog), and the switchable ones that are on
            teleportersFound:g => [...g.gameMap.teleporters.at.values()]
                .filter(t => !g.cellsInSight() || g.gameMap.seenCells.has(g.key(t.x, t.y))).length,
            teleportersOn:g => [...g.gameMap.teleporters.at.values()].filter(t => t.switchable && t.on).length,
            // Level bridges (see Bridges.js): those placed on the map that you've seen a cell
            // of (or all of them, without fog: Maynard, 12-11, the town's cave mouth)
            bridgesFound:g => [...g.gameMap.bridges.byId.values()].filter(b => bridgeSeen(g, b)).length,
            // Altars (fixtures of the altar kind: the Caverns' temple's) on the map that you've
            // found (see Fixtures.revealFixtures: all of them, without fog)
            altarsFound:g => [...g.gameMap.own(g.gameMap.fixtures)].filter(f => f.subtype === 'altar' && f.revealedAt != null).length,
            // Blood (mL) your pieces have poured out or wrung out on the map's fixtures that
            // take it in (see Fixtures.offerAt: an altar's; Maynard, 12-12)
            bloodOffered:g => [...g.gameMap.own(g.gameMap.fixtures)].reduce((n, f) => n + (f.offered?.blood ?? 0), 0)
        },
        FUNCTIONS = {
            dist:(g, x, y) => hexDist(corePos(g), {x, y}),
            // Whether the map's level bridge of that id is found, as bridgesFound counts them
            // (Maynard, 12-20: the town's goal is its cave mouth, not the undercroft's stair):
            // false for one the map hasn't (placed)
            bridgeFound:(g, id) => bridgeSeen(g, g.gameMap.bridges.byId.get(id)),
            min:(g, ...a) => Math.min(...a),
            max:(g, ...a) => Math.max(...a),
            abs:(g, a) => Math.abs(a)
        },
        NAMES = Object.keys(VALUES),
        FUNCTION_NAMES = Object.keys(FUNCTIONS),
        
        // Whether bridge b (see Bridges.js) is placed and you've seen a cell of it (or it's
        // placed, without fog).
        bridgeSeen = (g, b) => !!b?.cells?.length &&
            (!g.cellsInSight() || b.cells.some(c => g.gameMap.seenCells.has(g.key(c.x, c.y)))),
        
        // Where the core is, or was last, on its map (from its cell (0, 0), as the map's
        // file has its cells: see GameMap.js).
        corePos = g => {
            const core = g.getPlayerCore(),
                [x, y] = core ? [core.x, core.y] : g.gameMap.corePath.at(-1) ?? g.gameMap.origin,
                [ox, oy] = (g.mapAt(x, y) ?? g.gameMap).origin;
            return {x:x - ox, y:y - oy};
        },
        
        // An expression, compiled once (see Expr.js). Throws if it isn't one.
        compiled = new Map(),
        compile = src => {
            if (!compiled.has(src)) compiled.set(src, pkg.expr.compile(src, NAMES, FUNCTION_NAMES));
            return compiled.get(src);
        },
        
        /*  A progress template, compiled once: its text, split into strings and the
            compiled expressions between { and }. Throws if a brace isn't matched or an
            expression isn't one. */
        templates = new Map(),
        compileTemplate = src => {
            if (!templates.has(src)) {
                const parts = [];
                let i = 0;
                while (i < src.length) {
                    const open = src.indexOf('{', i), close = src.indexOf('}', i);
                    if (close >= 0 && (open < 0 || close < open)) {
                        throw new Error(`Unmatched "}" at ${close}`);
                    }
                    if (open < 0) {
                        parts.push(src.slice(i));
                        break;
                    }
                    if (close < 0) throw new Error(`Unmatched "{" at ${open}`);
                    parts.push(src.slice(i, open));
                    try {
                        parts.push(compile(src.slice(open + 1, close)));
                    } catch (err) {
                        throw new Error(`In "{${src.slice(open + 1, close)}}": ${err.message}`, {cause:err});
                    }
                    i = close + 1;
                }
                templates.set(src, parts);
            }
            return templates.get(src);
        },
        
        // A value as progress text: whole numbers as they are, others to one decimal place.
        formatValue = v => typeof v === 'number' && !Number.isInteger(v) && Number.isFinite(v) ? String(Math.round(v * 10) / 10) : String(v),
        
        isBool = v => v === undefined || typeof v === 'boolean';
    
    // (An objective's id: lower case letters, digits and _; and a reference to one, "<map
    // id>.<id>.<succeeded|failed>", its map's id left out for one of the same map: see
    // after, in fromMap)
    const ID = /^[a-z0-9_]+$/,
        REF = /^(?:([a-z0-9_]+)\.)?([a-z0-9_]+)\.(succeeded|failed)$/,
        
        /*  Whether objective o (see fromMap) locks in state (a reference's: 'succeeded',
            a goal met or a penalty avoided; 'failed', the other), so a reference to it can
            hold for good. */
        locksIn = (o, state) => {
            const value = (state === 'succeeded') === (o.kind === 'goal');
            return value ? o.lockOnSuccess : o.lockOnFailure;
        };
    
    pkg.goals = {
        NAMES,
        FUNCTION_NAMES,
        compile,
        compileTemplate,
        
        /*  A map's goals and penalties, from its file's "goals" and "penalties", as one
            list of objectives: {kind:'goal' | 'penalty', id, name, description, expression,
            progress, lockOnSuccess, lockOnFailure, required, ends, xp, after}, with the
            defaults filled in. id: lower case letters, digits and _, each its own on the
            map (Maynard, 12-12: every one has one). progress is text with expressions in
            braces, e.g. "{kills}/40 destroyed"; it's shown as play goes on (see
            evaluateObjectives). ends: whether it can end the game (false by default: see
            evaluateObjectives); xp: a goal's, given to your core the first time it's met (0
            by default; whole xp, not hundredths). after (Maynard, 12-12): what it's hidden
            till, a reference to another objective or a list of them (all must hold),
            "<map id>.<id>.<state>" (the map's id left out for one of the same map), state
            "succeeded" (a goal met, a penalty avoided) or "failed" (the other), locked so
            (the other must lock that way); as [{map (null for its own), id, state}], [] if
            none. Hidden, it's as if it weren't there: see showObjectives. Throws an Error
            saying what's wrong with the first bad one (a reference to another map is
            checked once the maps a game in it may go to are loaded: see checkAfter). */
        fromMap: data => {
            const objectives = [];
            for (const kind of ['goal', 'penalty']) {
                const list = data?.[kind === 'goal' ? 'goals' : 'penalties'] ?? [];
                if (!Array.isArray(list)) {
                    throw new Error(`"${kind === 'goal' ? 'goals' : 'penalties'}" must be a list`);
                }
                list.forEach((o, i) => {
                    const where = `${kind} ${i + 1}`;
                    if (typeof o?.name !== 'string' || !o.name) {
                        throw new Error(`The ${where} needs a name`);
                    }
                    if (typeof o.id !== 'string' || !ID.test(o.id)) {
                        throw new Error(`The ${where} needs an id (lower case letters, digits and _)`);
                    }
                    if (objectives.some(other => other.id === o.id)) {
                        throw new Error(`The ${where}'s id, ${o.id}, is another's too`);
                    }
                    const refs = o.after === undefined ? [] : Array.isArray(o.after) ? o.after : [o.after];
                    if (!refs.every(r => typeof r === 'string' && REF.test(r))) {
                        throw new Error(`The ${where}'s after must be "<map id>.<id>.succeeded" or ".failed" ` +
                            '(the map left out for one of this map), or a list of them');
                    }
                    if (o.description !== undefined && typeof o.description !== 'string') {
                        throw new Error(`The ${where}'s description must be text`);
                    }
                    if ([o.lockOnSuccess, o.lockOnFailure, o.required, o.ends].some(v => !isBool(v))) {
                        throw new Error(
                            `The ${where}'s lockOnSuccess, lockOnFailure, required and ends must be true or false`
                        );
                    }
                    if (o.xp !== undefined && (kind !== 'goal' || !pkg.isNatNum(o.xp))) {
                        throw new Error(`The ${where}'s xp must be a whole number of 0 or more (only a goal's)`);
                    }
                    try {
                        compile(o.expression);
                    } catch (err) {
                        throw new Error(`The ${where}'s expression: ${err.message}`, {cause:err});
                    }
                    if (o.progress !== undefined && typeof o.progress !== 'string') {
                        throw new Error(`The ${where}'s progress must be text`);
                    }
                    try {
                        compileTemplate(o.progress ?? '');
                    } catch (err) {
                        throw new Error(`The ${where}'s progress: ${err.message}`, {cause:err});
                    }
                    objectives.push({
                        kind,
                        id:o.id,
                        name:o.name,
                        description:o.description ?? '',
                        expression:o.expression,
                        progress:o.progress ?? '',
                        lockOnSuccess:o.lockOnSuccess ?? false,
                        lockOnFailure:o.lockOnFailure ?? false,
                        required:o.required ?? true,
                        ends:o.ends ?? false,
                        xp:o.xp ?? 0,
                        after:refs.map(r => {
                            const [, map, id, state] = r.match(REF);
                            return {map:map ?? null, id, state};
                        })
                    });
                });
            }
            // (Those after one of the same map: it's there, not it, and locks that way)
            for (const o of objectives) {
                for (const r of o.after) {
                    if (r.map !== null) continue;
                    const other = objectives.find(q => q.id === r.id),
                        ref = r.id + '.' + r.state;
                    if (!other || other === o) {
                        throw new Error(`${o.id} is after ${ref}, but there's no other ${r.id}`);
                    }
                    if (!locksIn(other, r.state)) {
                        throw new Error(`${o.id} is after ${ref}, but ${r.id} doesn't lock when it's ${r.state}`);
                    }
                }
            }
            return objectives;
        },
        
        /*  The problems with the references to other maps' objectives in those of maps
            ({id:def}: a map and those a game in it may go to; see after, in fromMap), as
            text: one to a map that isn't there, an objective it hasn't, or one that doesn't
            lock that way. A reference to the map's own id is as one without. */
        checkAfter: maps => {
            const problems = [];
            for (const [id, def] of Object.entries(maps)) {
                for (const o of def?.objectives ?? []) {
                    for (const r of o.after ?? []) {
                        const map = r.map ?? id, other = maps[map]?.objectives?.find(q => q.id === r.id),
                            ref = map + '.' + r.id + '.' + r.state;
                        if (!maps[map]) {
                            problems.push(`Map ${id}'s ${o.id} is after ${ref}, but a game there can't get to map ${map}`);
                        } else if (!other || other === o) {
                            problems.push(`Map ${id}'s ${o.id} is after ${ref}, but there's no other ${r.id} there`);
                        } else if (!locksIn(other, r.state)) {
                            problems.push(`Map ${id}'s ${o.id} is after ${ref}, but it doesn't lock when it's ${r.state}`);
                        }
                    }
                }
            }
            return problems;
        },
        
        /*  An objective's state when its map comes into play (see GameMap.objectives):
            shown unless it's after another. */
        initialState: o => ({value:false, locked:false, progress:'', rewarded:false, shown:!o.after?.length}),
        
        /*  Whether an objective in that state is where the player wants it: a goal true or
            a penalty false. */
        isGood: (objective, state) => state.value === (objective.kind === 'goal')
    };
    
    pkg.Goals = new JS.Module('Goals', {
        // The map's objectives (see goals.fromMap).
        getMapObjectives: function() { return this.gameMap?.def?.objectives ?? []; },
        
        /*  Shows the objectives on the maps in play whose after holds (see goals.fromMap:
            each it's after locked that way, on a map in play), till no more do, each told
            in the log; once shown, one stays shown (shown, saved). Returns whether any on
            the current map was. */
        showObjectives: function() {
            let here = false, more = true;
            while (more) {
                more = false;
                for (const m of this.maps.values()) {
                    (m.def?.objectives ?? []).forEach((o, i) => {
                        const state = m.objectives[i];
                        if (state.shown || !(o.after ?? []).every(r => this.objectiveReached(m, r))) return;
                        state.shown = more = true;
                        if (m === this.gameMap) here = true;
                        this.logCombat({kind:'objective-shown', what:o.name, penalty:o.kind === 'penalty',
                            map:m === this.gameMap ? null : m.name ?? m.id});
                    });
                }
            }
            return here;
        },
        
        /*  Whether reference r ({map, id, state}: see goals.fromMap, after) from an
            objective of map m holds: the objective it names, on m (its map null or m's) or
            the map in play it names, is shown and locked, met (a goal; avoided, a penalty)
            for 'succeeded', else not. */
        objectiveReached: function(m, r) {
            const map = r.map === null || r.map === m.id ? m : this.maps.get(r.map),
                i = map?.def?.objectives?.findIndex(o => o.id === r.id) ?? -1,
                state = i >= 0 ? map.objectives[i] : null;
            return !!state?.shown && state.locked && pkg.goals.isGood(map.def.objectives[i], state) === (r.state === 'succeeded');
        },
        
        /*  Shows the objectives that may be (see showObjectives), and evaluates those of the
            current map that are shown and aren't locked, and their progress text (so a
            locked one's stays as it was when it locked), locking any that lock, and gives a
            goal's xp to your core the first time it's met (rewarded); again, if that shows
            more of them. Then ends the game if the map is won (every required goal shown is
            true and every such penalty false, and one of them ends) or lost (a required
            one shown that ends locked the wrong way). A map with nothing required that ends
            can't be won. One that isn't shown is as if it weren't there. */
        evaluateObjectives: function() {
            if (this.over) return;
            const list = this.getMapObjectives(),
                scope = {
                    value:name => VALUES[name](this),
                    call:(name, args) => FUNCTIONS[name](this, ...args)
                };
            this.showObjectives();
            // (Shown by those evaluated, more are evaluated: a chain is only as long as the list)
            for (let pass = 0; pass <= list.length; pass++) {
                this._evaluateShown(list, scope);
                if (!this.showObjectives()) break;
            }
            const required = list.map((o, i) => [o, this.gameMap.objectives[i]]).filter(([o, s]) => o.required && s.shown),
                lostBy = required.findIndex(([o, s]) => o.ends && s.locked && !pkg.goals.isGood(o, s));
            if (lostBy >= 0) {
                this.endGame('lost', list.indexOf(required[lostBy][0]));
            } else if (required.some(([o]) => o.ends) && required.every(([o, s]) => pkg.goals.isGood(o, s))) {
                this.endGame('won');
            }
        },
        
        /** @private Evaluates the shown objectives of list (the current map's) that aren't
            locked (see evaluateObjectives), in scope. */
        _evaluateShown: function(list, scope) {
            list.forEach((o, i) => {
                const state = this.gameMap.objectives[i];
                if (state.locked || !state.shown) return;
                state.value = !!compile(o.expression)(scope);
                state.progress = compileTemplate(o.progress ?? '').map(part => typeof part === 'string' ? part : formatValue(part(scope))).join('');
                if (state.value ? o.lockOnSuccess : o.lockOnFailure) state.locked = true;
                if (o.kind === 'goal' && state.value && !state.rewarded) {
                    state.rewarded = true;
                    const core = this.getPlayerCore();
                    if (core && o.xp > 0) this.gainXp(core, o.xp * pkg.XP_UNIT);
                }
            });
        },
        
        /*  Ends the game: outcome 'won' or 'lost'. lostBy is the index of the objective that
            lost it, or null when the core was destroyed. */
        endGame: function(outcome, lostBy = null) {
            this.over = true;
            this.outcome = outcome;
            this.lostBy = lostBy;
        }
    });
})(hc);
