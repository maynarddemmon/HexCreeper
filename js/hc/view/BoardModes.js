(pkg => {
    'use strict';
    
    /*  The board's modes: what the selected piece is choosing a cell (or a piece) for on
        the board, one at a time (V.mode: {id, ...its own}, or null: see View.js), started
        from the piece's menu (see Menus.js: items) or Throw, and ended by Esc, by a click,
        or by another starting. Each is here by its id, with what it does:
            status(sel, mode)    what the status line says while it's on (see StatusText.js)
            cells(sel, mode)     the cells it can choose, [{x, y}], shown on the board as
                                 moves, the selected piece's own cell under them (see
                                 Render.js), if it shows them that way
            click(sel, c, mode)  a click on cell c: the mode's over first (it may start
                                 another, or go on, as Shovel does); true if the piece did
                                 something (see GameView.afterTurn), else false
        sel is the selected piece; mode, V.mode as it is (or was, for click). Five are a
        choice in a menu rather than of a cell (menu: a click on the board just ends them;
        see Menus.js, CHOICES): what to do to a fixture (useChoice, {x, y}), what to throw
        (throwChoice), which god to pray to (prayChoice; Maynard, 12-20), which of your pieces
        to select (partyChoice; Maynard, 12-26) and what one does by itself (orderChoice;
        Maynard, 12-29).
        
        So a new mode is an entry here, a way to start it, and anything it draws of its own
        (see Render.js: a jump's colors and ghost, attack's range and label,
        attach and swap's rings). */
    const {I18N:{get:i18n}} = myt,
        
        V = pkg.view,
        {game, sameCell} = V,
        
        {formatAp, formatDepth, formatRange, formatWeight} = pkg,
        
        // An attack's chance to hit, in words (see StatusText.js)
        chanceText = (a, d, chance) => pkg.statusText.chanceText(a, d, chance);
    
    pkg.boardModes = {
        // Attach: the selected piece to one of yours next to it (see Links.js)
        attach:{
            status:() => i18n('status-attach'),
            click:(sel, c) => game.playerAttach(sel, game.pieceAt(c.x, c.y))
        },
        
        // Swap: the selected piece with one of yours next to it
        swap:{
            status:() => i18n('status-swap'),
            click:(sel, c) => game.playerSwap(sel, game.pieceAt(c.x, c.y))
        },
        
        // Jump: the selected piece two cells (see Movement.js)
        jump:{
            status:() => i18n('status-jump') + (game.canVault(game.getSelected()) ? ' ' + i18n('status-vault') : ''),
            cells:sel => game.jumpTargets(sel),
            click:(sel, c) => game.playerJump(sel, c.x, c.y)
        },
        
        // Tumble: the selected piece past an enemy next to it (see Movement.tumbleCells)
        tumble:{
            status:() => i18n('status-tumble'),
            cells:sel => game.tumbleCells(sel),
            click:(sel, c) => game.playerTumble(sel, c.x, c.y)
        },
        
        // Go to: where the selected piece sets off for (see AutoPilot.js)
        goto:{
            status:() => i18n('status-goto'),
            click:(sel, c) => {
                pkg.app.goTo(c);
                return false;
            }
        },
        
        // Attack: what the selected piece attacks, in reach, or throwing (throwingId: what
        // it's throwing, see Menus.js, startThrow), shooting, in range. Over a target, how it would
        // be attacked, how likely to hit, and for how much (see Attacks.js): an enemy, a
        // solid or a fixture (see Attacks.thingAt), or throwing, a cell with nothing in it.
        attack:{
            status:(sel, mode) => {
                const throwing = V.throwing(mode),
                    t = V.hover && sel && game.attackTargets(sel, throwing).find(c => c.x === V.hover.x && c.y === V.hover.y),
                    attack = t?.attack,
                    thing = t?.solid || t?.fixture;
                return !t ? (!throwing ? i18n('status-attack') : i18n(...game.canAfford(sel, game.throwCost(sel, throwing)) ?
                    ['status-throw', game.itemName(throwing)] :
                    ['status-throw-ap', game.itemName(throwing), formatAp(game.throwCost(sel, throwing))])) :
                    !t.target ? i18n(attack.kind === 'thrown' ? 'status-throw-at' : 'status-shoot-at', attack.dist) :
                    i18n('status-attack-' + attack.kind,
                        chanceText(sel, thing ? null : t.target, thing ?
                            game.thingHitChance(sel, t.target, t.solid, attack) : game.hitChance(sel, t.target, {attack})),
                        formatRange(thing ? game.damageAgainstThing(sel, t) : game.damageAgainst(sel, t.target, attack)),
                        attack.dist);
            },
            click:(sel, c, mode) => game.playerAttack(sel, c.x, c.y, V.throwing(mode))
        },
        
        // Use: the one thing the selected piece can do to what's there (rouse the piece
        // there, or something to the fixture), or a choice of them (see useChoice)
        use:{
            status:() => i18n('status-use'),
            cells:sel => game.useTargets(sel),
            click:(sel, c) => {
                const actions = game.useActions(sel, c.x, c.y);
                if (actions.length === 1) return game.playerUse(sel, c.x, c.y, actions[0]);
                if (actions.length > 1) V.mode = {id:'useChoice', x:c.x, y:c.y};
                return false;
            }
        },
        // (Each a choice in a menu: see above, and Menus.js)
        useChoice:{menu:true}, throwChoice:{menu:true}, prayChoice:{menu:true}, partyChoice:{menu:true}, orderChoice:{menu:true},
        
        // Dig: the ground on the selected piece's cell or next to it (see Digging.js). Over
        // a cell it can dig, how likely it is to hit, what it does, and how much is left of
        // the block it's at. With a shovel equipped, Shovel too (Maynard, 12-12: one action):
        // a cell with something lying on it that it can shovel, that (see shovel, below);
        // bare ground, it digs.
        dig:{
            status:sel => {
                const h = V.hover,
                    shovel = game.shovelOf(sel);
                if (shovel > 0 && h && game.shovelSources(sel).some(q => sameCell(q, h))) {
                    return i18n('status-shovel-from', formatWeight(shovel));
                }
                if (!(sel && h && game.digTargets(sel).some(q => sameCell(q, h)))) {
                    return shovel > 0 ? i18n('status-dig-shovel', formatWeight(shovel)) : i18n('status-dig');
                }
                const {left, block} = game.digLeft(h.x, h.y);
                return i18n('status-dig-at', chanceText(sel, null, game.digHitChance(sel, h.x, h.y)),
                    formatRange(game.digDamage(sel, h.x, h.y)), Math.round(left * 10) / 10, Math.round(block * 10) / 10,
                    formatDepth(pkg.Digging.BLOCK_MM));
            },
            cells:sel => {
                const out = game.digTargets(sel);
                for (const c of game.shovelSources(sel)) if (!out.some(q => sameCell(q, c))) out.push(c);
                return out;
            },
            click:(sel, c) => {
                if (game.shovelSources(sel).some(q => sameCell(q, c))) {
                    V.mode = {id:'shovel', from:{x:c.x, y:c.y}};
                    return false;
                }
                return game.playerDig(sel, c.x, c.y);
            }
        },
        
        // Push or pull: something loose next to the selected piece (from, its cell, once it's chosen),
        // to where (see Hauling.js)
        haul:{
            status:(sel, mode) => {
                const f = mode.from && game.fixtureAt(mode.from.x, mode.from.y);
                if (!f || !sel) return i18n('status-haul');
                const what = game.fixtureType(f).name.toLowerCase(), weight = formatWeight(game.fixtureWeight(f)),
                    t = V.hover && game.haulTargets(sel, f).find(q => sameCell(q, V.hover));
                return t ? i18n('status-haul-' + (t.hole ? 'hole' : t.how), what, game.haulChance(sel, f, t), weight) : i18n('status-haul-to', what, weight);
            },
            cells:(sel, {from}) => {
                const f = from && game.fixtureAt(from.x, from.y);
                return f ? game.haulTargets(sel, f) : game.haulables(sel).map(({x, y}) => ({x, y}));
            },
            click:(sel, c, {from}) => {
                const f = from && game.fixtureAt(from.x, from.y);
                if (f && game.haulTargets(sel, f).some(q => sameCell(q, c))) return game.playerHaul(sel, f, c.x, c.y);
                if (game.haulables(sel).some(q => sameCell(q, c))) V.mode = {id:'haul', from:{x:c.x, y:c.y}};
                return false;
            }
        },
        
        // Set up a ladder: against a hex next to the selected piece (see Ladders.js). Over one, what's
        // left of the climb by it, and how likely it is to make that
        ladder:{
            status:sel => {
                const t = V.hover && sel && game.ladderTargets(sel).find(q => sameCell(q, V.hover));
                if (!t) return i18n('status-ladder');
                const wall = Math.abs(game.riseOf(sel.x, sel.y, t.x, t.y)), {height} = pkg.fixtures.get(game.itemKind(game.ladderOf(sel)).ladder),
                    left = Math.max(0, wall - height);
                return left > game.stepHeightOf(sel) / game.vaultStepOf(sel) ?
                    i18n('status-ladder-left', pkg.formatHeight(wall), pkg.formatHeight(left), game.climbChance(sel, left)) : i18n('status-ladder-all', pkg.formatHeight(wall));
            },
            cells:sel => game.ladderTargets(sel),
            click:(sel, c) => game.playerSetLadder(sel, c.x, c.y)
        },
        
        // Shovel: from a cell (from, once it's chosen: see dig, above), then onto another (see
        // Digging.js)
        shovel:{
            status:(sel, mode) => i18n(mode.from ? 'status-shovel-to' : 'status-shovel-from', formatWeight(game.shovelOf(sel))),
            cells:(sel, mode) => mode.from ? game.shovelTargets(sel, mode.from.x, mode.from.y) : game.shovelSources(sel),
            click:(sel, c, mode) => {
                if (mode.from) return game.playerShovel(sel, mode.from.x, mode.from.y, c.x, c.y);
                if (game.shovelSources(sel).some(q => sameCell(q, c))) V.mode = {id:'shovel', from:{x:c.x, y:c.y}};
                return false;
            }
        }
    };
})(hc);
