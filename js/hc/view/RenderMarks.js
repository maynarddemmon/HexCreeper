(pkg => {
    'use strict';
    
    // What's drawn on: the board's canvas's, or another's (Maynard, 12-19: see View.drawInto)
    let ctx = pkg.view.ctx;
    pkg.view.retarget.add(c => {ctx = c;});
    
    /*  What's marked on the board for the selected piece (split out of Render.js, which goes by
        what's put in pkg.renderKit here): its cell, where it can go and what it can do there,
        in the mode it's in (see BoardModes.js), and its attack's range. */
    const V = pkg.view,
        {game, css, cellCorners, inView, addCellPath, strokeRegion, sameCell, fillCell} = V,
        {hexDist} = pkg,
        {rgbaOf} = pkg.renderKit,
        
        RANGE_LINE_WIDTH = 3,        // (its color, see-through: --range-line)
        RANGE_LINE_DASH = [3, 3],
        RANGE_TINT_ALPHA = 0.15;
    
    // ---- The selected piece's attack range (see Attacks.rangeBands) ----
    /*  Band i of n's color: --range-near, --range-mid and --range-far, near to far, with
        those between blended. */
    const bandColor = (i, n) => {
        const t = n > 1 ? i / (n - 1) : 0,
            [a, b, f] = t <= 0.5 ? ['--range-near', '--range-mid', t * 2] : ['--range-mid', '--range-far', t * 2 - 1],
            ca = rgbaOf(css(a)), cb = rgbaOf(css(b));
        return `rgb(${[0, 1, 2].map(k => Math.round(ca[k] + (cb[k] - ca[k]) * f)).join(',')})`;
    };
    
    /*  The edges facing out from the ring of cells r from a cell: [dx, dy, a, b, next]
        (the cell's offset, its edge's corners, and where the ring's edges go on from
        corner b along another cell's, that cell's offset, [dx, dy], else null), worked
        out once for each r. */
    const ringEdges = new Map();
    const outerEdges = r => {
        if (!ringEdges.has(r)) {
            const out = [], o = {x:0, y:0};
            for (const c of pkg.hex.disk(0, 0, r)) {
                if (hexDist(c, o) !== r) continue;
                for (let i = 0; i < 6; i++) {
                    const [dx, dy, a, b] = pkg.hex.edges[i];
                    if (hexDist({x:c.x + dx, y:c.y + dy}, o) <= r) continue;
                    // (The cell round corner b from it: on the ring, its edge goes on from there)
                    const [nx, ny] = pkg.hex.dirs[(i + 1) % 6],
                        next = {x:c.x + nx, y:c.y + ny};
                    out.push([c.x, c.y, a, b, hexDist(next, o) === r ? [next.x, next.y] : null]);
                }
            }
            ringEdges.set(r, out);
        }
        return ringEdges.get(r);
    };
    
    /*  The selected piece p's attack range (see Attacks.rangeBands; with throwing, an
        item it's throwing, that throw's), as [{from, to}, color] for each band, near to
        far: its range increments, and inside them the distances inside its least range. */
    const rangeRings = (p, throwing) => {
        const range = game.rangeBands(p, throwing);
        if (!range) return [];
        const rings = range.bands.map((b, i) => [b, bandColor(i, range.bands.length)]);
        if (range.close) rings.unshift([{from:1, to:range.close.to}, css(range.close.blocked ? '--range-blocked' : '--range-close')]);
        return rings;
    };
    
    /*  In attack mode, the range's tints (see rangeRings): each cell in it filled
        faintly in its band's color, near green to far red (pink inside its least range,
        where it's harder, purple where it can't), if it's in sight and in the line of
        fire, as marks (see View.marks: they're drawn with their cells). Through a level
        bridge in front of it (see Terrain.seenAs), the cells behind its face are those on
        its twin's side; drawing the other side through a bridge (see Render.js, drawWindows),
        shift is its offset, and the range is drawn moved by it, so it shows there (else
        [0, 0]). */
    const tintRange = (p, throwing, [sx, sy]) => {
        const sight = game.cellsInSight(); // (once: inSight asks for it each time)
        for (const [{from, to}, color] of rangeRings(p, throwing)) {
            for (const f of pkg.hex.disk(p.x, p.y, to)) {
                const d = hexDist(f, p),
                    x = f.x + sx,
                    y = f.y + sy,
                    c = d >= from && inView(x, y) ? game.seenAs(p, f.x, f.y) : null;
                if (!c || (sight && !sight.has(game.key(c.x, c.y))) ||
                    game.isWall(c.x, c.y) ||
                    (d > 1 && !game.lineOfFire(p, c, c.way))) continue;
                V.markCell(x, y, color, RANGE_TINT_ALPHA, 0);
            }
        }
    };
    
    /*  The selected piece's range's lines (see rangeRings, tintRange; in attack mode, its
        weapon's or what it's throwing), if it's yours (board: see Render.js, drawBoard): a
        thick, see-through dashed line round each band (--range-line), on the cells' tops, in
        perspective up or down the corners between tops at different heights, so it's unbroken
        (see View.lineUpCorner). */
    const drawRange = ({sel, ranged, shift:[sx, sy]}) => {
        const rings = sel?.owner === 'player' && ranged ? rangeRings(sel, V.mode?.id === 'attack' ? V.throwing() : null) : [];
        if (!rings.length) return;
        // (The lines all one color, one path: the tints say which is which)
        ctx.lineWidth = RANGE_LINE_WIDTH;
        ctx.setLineDash(RANGE_LINE_DASH);
        ctx.lineCap = 'butt';
        ctx.beginPath();
        for (const [{to}] of rings) {
            for (const [dx, dy, a, b, next] of outerEdges(to)) {
                const x = sel.x + dx + sx, y = sel.y + dy + sy;
                if (!inView(x, y)) continue;
                const cs = cellCorners(x, y);
                ctx.moveTo(...cs[a]);
                ctx.lineTo(...cs[b]);
                if (next) V.lineUpCorner(x, y, b, sel.x + next[0] + sx, sel.y + next[1] + sy);
            }
        }
        ctx.strokeStyle = css('--range-line');
        ctx.stroke();
        ctx.setLineDash([]);
        ctx.globalAlpha = 1;
    };
    
    // ---- The marks (see markBoard: each adds to marked) ----
    // A cell it can choose: lit under the pointer
    const fillChoice = c => fillCell(c.x, c.y, sameCell(V.hover, c) ? '--move-hover' : '--move');
    
    /*  What each mode that shows something of its own on the board marks for the selected piece,
        sel, on whose own cell it is, in mode (V.mode). */
    const modeMarks = {
        /*  The cells it can jump to (over one, red if the jump would hurt: down past a step, see
            Movement.jumpDamage), those it would vault to as places. */
        jump:(sel, marked) => {
            for (const q of game.jumpTargets(sel)) {
                fillCell(q.x, q.y, !sameCell(V.hover, q) ? q.vault ? '--place' : '--move' :
                    game.jumpDamage(sel, q.x, q.y) > 0 ? '--harm-hover' : '--move-hover');
            }
            if (V.jumpAt(sel, V.hover, true)) marked.ghost = [[sel.id, V.hover.x, V.hover.y]];
        },
        
        /*  Its range, tinted, and the cells it can attack (throwing, what it's throwing: see
            App: Throw). */
        attack:(sel, marked, mode, {ranged, shift}) => {
            if (sel.owner === 'player' && ranged) tintRange(sel, V.throwing(), shift);
            // (A cell with nothing to hit, that a throw can land in, or a solid it couldn't
            // harm, only under the pointer: the range's tint shows where they are)
            for (const q of game.attackTargets(sel, V.throwing())) {
                if (sameCell(V.hover, q)) {
                    fillCell(q.x, q.y, '--attack-hover');
                } else if (q.target && (!q.solid || game.couldHarm(sel, q))) {
                    fillCell(q.x, q.y, '--attack');
                }
            }
        },
        
        // The pieces it can attach to, or swap with.
        attach:(sel, marked) => {
            for (const p of game.attachTargets(sel)) marked.targets.add(p.id);
        },
        swap:(sel, marked) => {
            for (const p of game.swapTargets(sel)) marked.targets.add(p.id);
            marked.ghost = swapGhost(sel);
        }
    };
    
    /*  The cells the selected piece can choose in the modes that go by cells (see BoardModes.js:
        those with a fixture it can do something to, to dig, to shovel from, then onto, to
        pour on); one already chosen (to shovel from) as a place. */
    const markChoices = (sel, marked, mode) => {
        if (mode.from) fillCell(mode.from.x, mode.from.y, '--place');
        pkg.boardModes[mode.id].cells(sel, mode).forEach(fillChoice);
    };
    
    /*  The selected piece and the one it'd swap with under the pointer, as ghosts in each other's
        cells; or null. */
    const swapGhost = sel => {
        const q = V.swapAt(sel, V.hover);
        return q ? [[sel.id, q.x, q.y], [q.id, sel.x, sel.y]] : null;
    };
    
    /*  In no mode (or a menu's), the selected piece, its group and where it can go. */
    const markSelected = (sel, marked) => {
        // How far its boons reach, if it leads any, and its leader's, if it has one (see Boons.js)
        const group = game.group(sel), par = game.parent(sel);
        for (const p of [group.length > 1 ? sel : null, par?.mapId === sel.mapId ? par : null].filter(Boolean)) {
            marked.later.push(() => strokeRegion(p, game.boonRange(p), '--range'));
        }
        // The hexes it and those under it are on
        for (const g of group) {
            marked.group.add(g.id);
            fillCell(g.x, g.y, sel.id === g.id ? '--sel-bg' : '--sel-tint');
        }
        let hits = null,  // (the enemies a group attack on the cell under the pointer would hit)
            moves = null; // (and where a move there takes each: [[id, x, y], ...])
        for (const m of game.legalMoves(sel)) {
            if (!m.attack) {
                fillChoice(m);
                if (sameCell(V.hover, m)) ({moves} = m);
            } else if (sameCell(V.hover, m)) {
                fillCell(m.x, m.y, '--attack-hover');
                ({hits} = m);
            } else {
                fillCell(m.x, m.y, '--attack');
            }
        }
        // A teleporter next to it that's on, with the points to step into it (a click
        // goes through: see Movement.teleportStep)
        if (sel.owner === 'player' && game.world.teleporters.size && game.canAfford(sel)) {
            for (const [x, y] of game.neighbors(sel.x, sel.y)) {
                if (game.teleporterAt(x, y)?.on) fillChoice({x, y});
            }
        }
        // With Alt held, the pieces it can swap with (an Alt-click swaps), and over one,
        // the two as ghosts in each other's cells.
        if (V.alt) {
            game.swapTargets(sel).forEach(fillChoice);
            marked.ghost = swapGhost(sel);
        }
        // Over a cell it can tumble or jump to (a click does): that, and its ghost there.
        const jump = !moves && !hits && (V.tumbleAt(sel, V.hover) ?? V.jumpAt(sel, V.hover));
        if (jump) {
            fillCell(jump.x, jump.y, '--move-hover');
            moves = marked.ghost = [[sel.id, jump.x, jump.y]];
        }
        // Where the hovered move lands: harm cells go red, heal cells bright green (a
        // feature, a door or a bridge, has no color of its own for it); a jump that would
        // hurt (see Movement.jumpDamage), red
        for (const [, x, y] of moves ?? []) {
            const type = game.fixtureAt(x, y)?.type;
            if (type && type !== pkg.FIXTURE_FEATURE) fillCell(x, y, '--' + type + '-hover');
        }
        if (jump && game.jumpDamage(sel, jump.x, jump.y) > 0) fillCell(jump.x, jump.y, '--harm-hover');
        // Every enemy a group attack would hit
        for (const {target} of hits ?? []) if (!sameCell(target, V.hover)) fillCell(target.x, target.y, '--attack-hover');
    };
    
    /*  Marks the board (board: see Render.js, drawBoard) for the selected piece, as marks on
        cells (see View.marks: highlights, the range's tints), kept to be drawn with each cell
        (see RenderGL.build, drawMarks). Returns what else there is to show: {group (the ids of
        the selected piece and those under it), targets (of those it could be attached to or
        swapped with), ghost (pieces as they'd be: [[id, x, y], ...], or null), later (what's
        drawn over the board, after it: [function])}. */
    const markBoard = board => {
        const {sel} = board, mode = sel ? V.mode : null,
            marked = {group:new Set(), targets:new Set(), ghost:null, later:[]},
            f = V.hover && game.seenFixtureAt(V.hover.x, V.hover.y);
        V.marks = new Map();
        // The area of the heal or harm under the pointer, if it reaches past it.
        if (f) {
            const {radius} = game.fixtureType(f).area;
            if (radius > 0) marked.later.push(() => strokeRegion(f, radius, '--' + f.type));
        }
        const mark = mode && (modeMarks[mode.id] ?? (pkg.boardModes[mode.id].cells ? markChoices : null));
        if (mark) {
            fillCell(sel.x, sel.y, '--sel-bg');
            mark(sel, marked, mode, board);
        } else if (sel) {
            markSelected(sel, marked);
        }
        return marked;
    };
    
    /*  Draws the marks on the cells the WebGL board didn't (drawn, the keys of those it did), as
        they are, and ends them. */
    const drawMarks = drawn => {
        const marks = V.marks;
        V.marks = null;
        for (const [k, of] of marks) {
            if (drawn.has(k)) continue;
            const [x, y] = pkg.keyCell(k);
            for (const [color, alpha, inset] of of) {
                ctx.beginPath();
                addCellPath(x, y, inset);
                ctx.globalAlpha = alpha;
                ctx.fillStyle = color;
                ctx.fill();
            }
        }
        ctx.globalAlpha = 1;
    };
    
    // (What the other files of the board's drawing use: see pkg.renderKit)
    Object.assign(pkg.renderKit, {markBoard, drawMarks, drawRange});
})(hc);
