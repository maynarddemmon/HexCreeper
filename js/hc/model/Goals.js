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
            piecesPlaced:g => g.piecesPlaced,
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
            bridgesFound:g => [...g.gameMap.bridges.byId.values()].filter(b => b.cells?.length &&
                (!g.cellsInSight() || b.cells.some(c => g.gameMap.seenCells.has(g.key(c.x, c.y))))).length,
            // Altars (fixtures of the altar kind: the Caverns' temple's) on the map that you've
            // found (see Fixtures.revealFixtures: all of them, without fog)
            altarsFound:g => [...g.gameMap.own(g.gameMap.fixtures)].filter(f => f.subtype === 'altar' && f.revealedAt != null).length,
            // Blood (mL) your pieces have poured out or wrung out on the map's fixtures that
            // take it in (see Fixtures.offerAt: an altar's; Maynard, 12-12)
            bloodOffered:g => [...g.gameMap.own(g.gameMap.fixtures)].reduce((n, f) => n + (f.offered?.blood ?? 0), 0)
        },
        FUNCTIONS = {
            dist:(g, x, y) => hexDist(corePos(g), {x, y}),
            min:(g, ...a) => Math.min(...a),
            max:(g, ...a) => Math.max(...a),
            abs:(g, a) => Math.abs(a)
        },
        NAMES = Object.keys(VALUES),
        FUNCTION_NAMES = Object.keys(FUNCTIONS),
        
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
    
    pkg.goals = {
        NAMES,
        FUNCTION_NAMES,
        compile,
        compileTemplate,
        
        /*  A map's goals and penalties, from its file's "goals" and "penalties", as one
            list of objectives: {kind:'goal' | 'penalty', name, description, expression,
            progress, lockOnSuccess, lockOnFailure, required, ends, xp}, with the defaults
            filled in. progress is text with expressions in braces, e.g. "{kills}/40
            destroyed"; it's shown as play goes on (see evaluateObjectives). ends: whether it
            can end the game (false by default: see evaluateObjectives); xp: a goal's, given
            to your core the first time it's met (0 by default; whole xp, not hundredths).
            Throws an Error saying what's wrong with the first bad one. */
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
                        name:o.name,
                        description:o.description ?? '',
                        expression:o.expression,
                        progress:o.progress ?? '',
                        lockOnSuccess:o.lockOnSuccess ?? false,
                        lockOnFailure:o.lockOnFailure ?? false,
                        required:o.required ?? true,
                        ends:o.ends ?? false,
                        xp:o.xp ?? 0
                    });
                });
            }
            return objectives;
        },
        
        /*  Whether an objective in that state is where the player wants it: a goal true or
            a penalty false. */
        isGood: (objective, state) => state.value === (objective.kind === 'goal')
    };
    
    pkg.Goals = new JS.Module('Goals', {
        // The map's objectives (see goals.fromMap).
        getMapObjectives: function() { return this.gameMap?.def?.objectives ?? []; },
        
        /*  Evaluates the objectives that aren't locked, and their progress text (so a locked
            one's stays as it was when it locked), locking any that lock, and gives a goal's
            xp to your core the first time it's met (rewarded). Then ends the game if the
            map is won (every required goal true and penalty false, and one of them ends) or
            lost (a required one that ends locked the wrong way). A map with nothing
            required that ends can't be won. */
        evaluateObjectives: function() {
            if (this.over) return;
            const list = this.getMapObjectives(),
                scope = {
                    value:name => VALUES[name](this),
                    call:(name, args) => FUNCTIONS[name](this, ...args)
                };
            list.forEach((o, i) => {
                const state = this.gameMap.objectives[i];
                if (state.locked) return;
                state.value = !!compile(o.expression)(scope);
                state.progress = compileTemplate(o.progress ?? '').map(part => typeof part === 'string' ? part : formatValue(part(scope))).join('');
                if (state.value ? o.lockOnSuccess : o.lockOnFailure) state.locked = true;
                if (o.kind === 'goal' && state.value && !state.rewarded) {
                    state.rewarded = true;
                    const core = this.getPlayerCore();
                    if (core && o.xp > 0) this.gainXp(core, o.xp * pkg.XP_UNIT);
                }
            });
            
            const required = list.map((o, i) => [o, this.gameMap.objectives[i]]).filter(([o]) => o.required),
                lostBy = required.findIndex(([o, s]) => o.ends && s.locked && !pkg.goals.isGood(o, s));
            if (lostBy >= 0) {
                this.endGame('lost', list.indexOf(required[lostBy][0]));
            } else if (required.some(([o]) => o.ends) && required.every(([o, s]) => pkg.goals.isGood(o, s))) {
                this.endGame('won');
            }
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
