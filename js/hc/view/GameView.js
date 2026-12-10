/*  The game area: a myt view that holds the canvas (see View.js and Render.js), handles
    the mouse (select, move, attack, drag to pan, scroll to zoom, place, swap, attach, jump
    and go to modes; clicking the selected piece again opens its menu) */
(pkg => {
    'use strict';
    
    const V = pkg.view,
        {canvas, game, cam, screenToWorld, cellAt, sameCell, draw, eventPos} = V;
    
    pkg.GameView = new JS.Class('GameView', myt.View, {
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            this.callSuper(parent, attrs);
            this.getIDE().appendChild(canvas);
            this._listen();
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        /*  Called after the player acts: keeps the core on screen. When it comes within
            FOLLOW_MARGIN % of the way in from an edge (of the way to the middle), the board
            pans (animated) by whole hexes until it's clear of it. A core already off screen,
            e.g. after the player has dragged away, is left alone; as is one the camera
            isn't following, while it's following the selected piece (see View.follow). */
        afterTurn: function() {
            const c = game.getPlayerCore(),
                through = game.takeTeleported(),
                went = through && game.pieces.get(through.id);
            // A piece of yours gone through a teleporter: the camera cuts to it.
            if (went) {
                V.panTo(...pkg.hex.center(went.x, went.y), false, V.camTarget()[2]);
                V.framedOn(went);
            }
            // The selected piece (or your core) gone through a level bridge: the camera goes
            // with it, by the bridge's offset, at once, so the board looks just as it did (you
            // see back through the bridge where you came from: see View.reframe).
            V.reframe();
            if (c && !V.following()) {
                const [tx, ty, size] = V.camTarget(),
                    // Where the core will be on screen once any pan under way ends.
                    [wx, wy] = pkg.hex.center(c.x, c.y),
                    sx = (wx - tx) * size + V.W / 2,
                    sy = (wy - ty) * size + V.H / 2,
                    // One hex across, and one row of hexes down, in world units.
                    stepX = 1, stepY = Math.sqrt(3) / 2,
                    steps = (pos, across, step) => {
                        const margin = V.followMargin(across);
                        if (pos < 0 || pos > across) return 0; // off screen: leave it
                        if (pos < margin) return -Math.ceil((margin - pos) / (step * size));
                        if (pos > across - margin) {
                            return Math.ceil((pos - (across - margin)) / (step * size));
                        }
                        return 0;
                    },
                    nx = steps(sx, V.W, stepX), ny = steps(sy, V.H, stepY);
                if (nx || ny) V.panTo(tx + nx * stepX, ty + ny * stepY);
            }
            
            draw();
        },
        
        /*  A click on a cell. Shift-click forces a move: if the selected piece can legally
            move to the clicked cell (e.g. onto a cell one of its own carried pieces is
            vacating), it moves instead of selecting the piece there. Alt-click (swap) on a
            piece the selected one can swap with swaps them (see swapAt). Returns whether it
            let go of the selected piece: picked another piece of yours, or did nothing (no
            move, attack, use or other mode's click, nor the menu: so the camera stops
            following it, see View.follow). */
        handleClick: function(c, force=false, swap=false) {
            // Stops the selected piece going somewhere by itself, and that's all (but not
            // the turns going by while all your pieces are down: see AutoPilot.interrupt).
            if (pkg.app.interrupt(true)) return;
            // With a menu open, a click anywhere on the board just closes it.
            if (V.menuOpen || V.useChoice || V.throwChoice) {
                V.menuOpen = false;
                V.useChoice = null;
                V.throwChoice = false;
                draw();
                return;
            }
            if (!game.over) {
                if (V.placeMode) {
                    this._handlePlaceClick(c);
                    return;
                }
                if (V.swapMode) {
                    V.swapMode = false;
                    if (game.playerSwap(game.getSelected(), game.pieceAt(c.x, c.y))) {
                        this.afterTurn();
                    } else {
                        draw();
                    }
                    return;
                }
                if (V.gotoMode) {
                    V.gotoMode = false;
                    pkg.app.goTo(c);
                    return;
                }
                if (V.jumpMode) {
                    V.jumpMode = false;
                    if (game.playerJump(game.getSelected(), c.x, c.y)) {
                        this.afterTurn();
                    } else {
                        draw();
                    }
                    return;
                }
                if (V.pouringId !== null) {
                    // Pour: what's in the flask, there (see App: Pour); or wring out a rag
                    const id = V.pouringId;
                    V.pouringId = null;
                    if (V.pourMode === 'wring' ? game.playerWring(game.getSelected(), id, {x:c.x, y:c.y}) :
                        game.playerPour(game.getSelected(), id, c.x, c.y)) {
                        this.afterTurn();
                    } else {
                        draw();
                    }
                    return;
                }
                if (V.digMode) {
                    // Dig: the ground there (see App: Dig)
                    V.digMode = false;
                    if (game.playerDig(game.getSelected(), c.x, c.y)) {
                        this.afterTurn();
                    } else {
                        draw();
                    }
                    return;
                }
                if (V.shovelMode) {
                    // Shovel: from there, then onto there (see App: Shovel)
                    const sel = game.getSelected(), from = V.shovelFrom;
                    if (!from) {
                        if (game.shovelSources(sel).some(q => q.x === c.x && q.y === c.y)) {
                            V.shovelFrom = {x:c.x, y:c.y};
                        } else {
                            V.shovelMode = false;
                        }
                        draw();
                    } else {
                        V.shovelMode = false;
                        V.shovelFrom = null;
                        if (game.playerShovel(sel, from.x, from.y, c.x, c.y)) {
                            this.afterTurn();
                        } else {
                            draw();
                        }
                    }
                    return;
                }
                if (V.useMode) {
                    // Use: the one thing the selected piece can do there (rouse the piece
                    // there, or something to the fixture), or a choice of them (see App:
                    // actionMenu).
                    V.useMode = false;
                    const sel = game.getSelected(),
                        actions = game.useActions(sel, c.x, c.y);
                    if (actions.length === 1 && game.playerUse(sel, c.x, c.y, actions[0])) {
                        this.afterTurn();
                    } else {
                        if (actions.length > 1) V.useChoice = {x:c.x, y:c.y};
                        draw();
                    }
                    return;
                }
                if (V.attackMode) {
                    // (Throwing: what it's throwing, see App: Throw)
                    const throwing = V.throwing();
                    V.attackMode = false;
                    V.throwingId = null;
                    if (game.playerAttack(game.getSelected(), c.x, c.y, throwing)) {
                        this.afterTurn();
                    } else {
                        draw();
                    }
                    return;
                }
                if (V.attachMode) {
                    V.attachMode = false;
                    if (game.playerAttach(game.getSelected(), game.pieceAt(c.x, c.y))) {
                        this.afterTurn();
                    } else {
                        draw();
                    }
                    return;
                }
                // Alt (swap): a swap with the piece there, if it can.
                if (swap) {
                    const sel = game.getSelected(), q = V.swapAt(sel, c);
                    if (q && game.playerSwap(sel, q)) {
                        this.afterTurn();
                        return;
                    }
                }
                // Shift (force): a move in Free mode (see clickMoves), else as usual, even onto a
                // cell one of your pieces is on.
                const sel = game.getSelected(),
                    move = force && sel && V.clickMoves(sel, true).find(m => m.x === c.x && m.y === c.y);
                if (move && game.playerAct(sel, c.x, c.y, move.mode)) {
                    this.afterTurn();
                    return;
                }
                const clicked = game.pieceAt(c.x, c.y);
                if (clicked && clicked.owner === 'player') {
                    // The selected piece again: its menu.
                    const again = clicked.id === game.selectedId;
                    if (again) V.menuOpen = true;
                    game.selectedId = clicked.id;
                    draw();
                    return !again;
                }
                // A move, or a jump to a cell it can jump to (see jumpAt)
                if (sel && (pkg.app.stepInto(sel, c.x, c.y) || (V.jumpAt(sel, c) && game.playerJump(sel, c.x, c.y)))) {
                    this.afterTurn();
                    return false;
                }
            }
            return true;
        },
        
        /*  Place mode: a click on a cell next to the selected piece places a piece there,
            linked to it; anywhere else cancels. @private */
        _handlePlaceClick: function(c) {
            const sel = game.getSelected();
            V.placeMode = false;
            if (sel && game.placeCells(sel).some(q => sameCell(q, c)) && game.playerPlace(c.x, c.y, sel)) {
                this.afterTurn();
            } else {
                draw();
            }
        },
        
        /*  Mouse handling on the canvas: click, drag to pan and scroll to zoom.
            @private */
        _listen: function() {
            const self = this;
            let drag = null;
            
            canvas.addEventListener('pointerdown', e => {
                canvas.setPointerCapture(e.pointerId);
                V.stopPan();
                drag = {sx:e.clientX, sy:e.clientY, camX:cam.x, camY:cam.y, moved:false};
            });
            
            canvas.addEventListener('pointermove', e => {
                // Over a status effect's icon, its tooltip: what it is, and for how long (see
                // Render's drawEffects).
                const [px, py] = eventPos(e),
                    hit = (V.effectHits ?? [])
                        .find(h => px >= h.x && px < h.x + h.size && py >= h.y && py < h.y + h.size),
                    tip = hit?.text ?? '';
                if (canvas.title !== tip) canvas.title = tip;
                const c = cellAt(px, py);
                if (!sameCell(V.hover, c) || V.shift !== e.shiftKey || V.alt !== e.altKey) {
                    V.hover = c;
                    V.shift = e.shiftKey;
                    V.alt = e.altKey;
                    draw();
                }
                if (!drag) return;
                const dx = e.clientX - drag.sx, dy = e.clientY - drag.sy;
                if (!drag.moved && Math.hypot(dx, dy) > 4) {
                    drag.moved = true;
                    canvas.classList.add('dragging');
                }
                if (drag.moved) {
                    cam.x = drag.camX - dx / cam.size;
                    cam.y = drag.camY - dy / cam.size;
                    draw();
                }
            });
            
            canvas.addEventListener('pointerup', e => {
                const wasDrag = drag?.moved;
                drag = null;
                canvas.classList.remove('dragging');
                // (A drag, or a click that lets go of the selected piece, stops the camera
                // following it; any other click, it goes on, back to the piece if the click
                // stopped a pan on its way: see View.follow)
                const letGo = wasDrag || self.handleClick(cellAt(...eventPos(e)), e.shiftKey, e.altKey);
                if (V.following()) V.follow(!letGo);
            });
            
            // Shift or Alt down or up redraws what a click would do (see clickMoves and
            // swapAt); losing focus counts as up, as the key up goes elsewhere. (Capture
            // phase: myt's global key handling stops keys from bubbling up to the window.)
            const held = {Shift:'shift', Alt:'alt'},
                keyTo = (key, on) => {
                    if (held[key] && V[held[key]] !== on) {
                        V[held[key]] = on;
                        draw();
                    }
                };
            window.addEventListener('keydown', e => keyTo(e.key, true), true);
            window.addEventListener('keyup', e => keyTo(e.key, false), true);
            window.addEventListener('blur', () => {
                keyTo('Shift', false);
                keyTo('Alt', false);
            });
            
            canvas.addEventListener('pointerleave', () => {
                V.hover = null;
                draw();
            });
            
            canvas.addEventListener('wheel', e => {
                e.preventDefault();
                V.stopPan();
                // (Holding the point under the pointer at the focus, where a hex is
                // cam.size across: see View.scaleAt; or following a piece, the middle, so it
                // stays there: see View.follow)
                const [px, py] = V.following() ? [V.W / 2, V.H / 2] : eventPos(e),
                    [wx, wy] = screenToWorld(px, py, V.focusZ()),
                    factor = Math.exp(-e.deltaY * 0.0015);
                cam.size = Math.min(pkg.cfg.ZOOM_MAX, Math.max(pkg.cfg.ZOOM_MIN, cam.size * factor));
                cam.x = wx - (px - V.W / 2) / cam.size;
                cam.y = wy - (py - V.H / 2) / cam.size;
                // (Back to the piece, if a pan to it was on its way)
                if (V.following()) V.follow(true);
                draw();
            }, {passive:false});
        }
    });
})(hc);
