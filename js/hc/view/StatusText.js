(pkg => {
    'use strict';
    
    /*  What the status (top right: see App.js, statusTxt) says, as its text: what the mode
        you're in asks for, else what your pieces doing things by themselves have to say,
        else what's under the pointer, a line each part (see statusLines). And the words
        for a piece's effects and encumbrance, which the info panel uses too. */
    const {I18N:{get:i18n}} = myt,
        
        V = pkg.view,
        {game} = V,
        
        {
            formatDepth, formatHeight, formatVolume, formatWeight, formatRange, signed, TERRAIN_STEPS_PER_METER
        } = pkg,
        PER_MM = pkg.TERRAIN_CELL_AREA * 1000,
        
        // Between the parts of a line of the status (breaking, where ICON_SEPARATOR doesn't)
        STATUS_SEPARATOR = ' · ',
        
        // The status's lines, those of parts that aren't empty: what's pointed at, what it's
        // like, its state, the odds against it, the floor, what's on the ground...
        statusLines = (...parts) => parts.filter(Boolean).join('\n'),
        
        // The pointer says how much room there is above a cell's ground below this, in
        // meters (see Terrain.headroomAt): what an ogre needs
        HEADROOM_SHOWN = 3,
        
        // Piece p's encumbrance in a word, if it does something ("Burdened", "Overloaded"),
        // or ''
        encumbranceWord = p => game.encumbranceDoes(p) ? i18n('encumbrance-' + game.encumbranceLevel(p)) : '',
        
        // Piece p's status effects (see Effects.js), but hidden ones, as "Exhausted (2 more
        // turns)", or ''
        formatEffects = p => [
            ...(p.effects ?? []).filter(e => !pkg.effects.get(e.id)?.hidden).map(e => i18n(e.countdown === 1 ? 'effect-turn' : 'effect-turns',
                pkg.effects.get(e.id)?.name ?? e.id, e.countdown)),
            game.needWords(p),  // (thirst, hunger and fatigue, when they aren't in the middle: see Needs.js)
            encumbranceWord(p)
        ].filter(Boolean).join(', '),
        
        // What lies on cell (x, y) (see Terrain.mixAt), in words, each how deep: its fluids,
        // as the liquid they make if a liquid name other than the catch-all's ("*") fits
        // (see Liquids.js), else each, then each loose material, the most first ("40 cm of
        // water, 3 cm of gravel"); '' if nothing does. Out of sight, as it was last seen (see
        // Terrain.seenTerrainAt).
        lyingText = (x, y) => {
            const depth = (ml, id) => i18n('status-mix', formatDepth(ml / PER_MM), pkg.items.get(id)?.name ?? id),
                parts = Object.entries(game.mixAt(x, y, true) ?? {}).filter(([, ml]) => ml > 0).sort((a, b) => b[1] - a[1]),
                isLoose = ([part]) => !!pkg.items.get(part)?.loose,
                fluids = parts.filter(p => !isLoose(p)),
                all = fluids.reduce((n, [, ml]) => n + ml, 0),
                shares = Object.fromEntries(fluids.map(([f, ml]) => [f, ml / all])),
                named = all > 0 ? pkg.liquids.nameFor(shares) : null;
            return [
                ...named && named.when !== '*' ? [i18n('status-mix', formatDepth(all / PER_MM), named.name)] :
                    fluids.map(([f, ml]) => depth(ml, f)),
                ...parts.filter(isLoose).map(([part, ml]) => depth(ml, part))
            ].join(', ');
        },
        
        /*  An attack's chance to hit, chance (in %), in words: with its chance of a
            critical hit (attacker a's on d, a piece or null: see Combat.critOdds), if
            that's at least 1% ("60% (6% critical)"). */
        chanceText = (a, d, chance) => {
            const crit = Math.floor(game.critOdds(a, d, chance).crit);
            return crit >= 1 ? i18n('status-chance-crit', chance, crit) : i18n('status-chance', chance);
        },
        
        /*  What fixture f holds (see Fixtures.js, holds), in words: "Holds 0.64 L of holy
            water", or that it's dry. */
        heldText = f => {
            const ml = game.heldMl(f);
            const liquid = {kind:pkg.liquids.LIQUID, parts:f.liquid, count:ml};
            return ml < 1 ? i18n('status-holds-none') : i18n('status-holds', formatVolume(ml), game.liquidName(liquid));
        },
        
        /*  The clouds in the air over cell (x, y) (see Gases.js), a line each, '' if none:
            what each is and what it does a turn ("Healing spores in the air: heals 1 HP a
            turn"), or, too thin to do anything, that it's a trace. */
        gasText = (x, y) => statusLines(...Object.entries(game.gasAt(x, y) ?? {}).map(([id, n]) => {
            const gas = pkg.gases.get(id);
            if (!gas) return '';
            const does = n < 1 ? i18n('status-gas-thin') : [
                // (A heals map: its most, see Vitals.healMap)
                gas.heals ? i18n('status-gas-heals', typeof gas.heals === 'number' ? gas.heals :
                    Math.max(0, ...Object.values(gas.heals))) : '',
                game.gasHurts(gas) ? i18n('status-gas-hurts', Object.values(gas.hurts).reduce((n, v) => n + v, 0)) : ''
            ].filter(Boolean).join(', ');
            return i18n('status-gas', gas.name.charAt(0).toUpperCase() + gas.name.slice(1), does);
        })),
        
        /*  The status's text (see above), '' for none; auto, what your pieces doing things
            by themselves have to say (see AutoPilot.status), or ''. */
        statusText = auto => {
            let status = '';
            if (V.placeMode) {
                status = i18n('status-place');
            } else if (V.attachMode) {
                status = i18n('status-attach');
            } else if (V.swapMode) {
                status = i18n('status-swap');
            } else if (V.jumpMode) {
                status = i18n('status-jump');
            } else if (V.attackMode) {
                // Over a target: how it would be attacked, how likely to hit, and for
                // how much (see Attacks.js)
                // (an enemy, a solid or a fixture: see Attacks.thingAt; or throwing, a
                // cell with nothing in it)
                const sel = game.getSelected(),
                    t = V.hover && sel && game.attackTargets(sel, V.throwing())
                        .find(c => c.x === V.hover.x && c.y === V.hover.y),
                    attack = t?.attack,
                    thing = t?.solid || t?.fixture;
                status = !t ? (V.throwing() ? i18n('status-throw', game.itemName(V.throwing())) : i18n('status-attack')) :
                    !t.target ? i18n(attack.kind === 'thrown' ? 'status-throw-at' : 'status-shoot-at', attack.dist) :
                    i18n('status-attack-' + attack.kind,
                        chanceText(sel, thing ? null : t.target, thing ?
                            game.thingHitChance(sel, t.target, t.solid, attack) : game.hitChance(sel, t.target, {attack})),
                        formatRange(thing ? game.damageAgainstThing(sel, t) : game.damageAgainst(sel, t.target, attack)),
                        attack.dist);
            } else if (V.useMode) {
                status = i18n('status-use');
            } else if (V.digMode) {
                // (Over a cell it can dig: how likely it is to hit, what it does, and how much
                // is left of the block it's at: see Digging.js)
                const sel = game.getSelected(), h = V.hover,
                    can = sel && h && game.digTargets(sel).some(q => q.x === h.x && q.y === h.y);
                if (can) {
                    const {left, block} = game.digLeft(h.x, h.y);
                    status = i18n('status-dig-at', chanceText(sel, null, game.digHitChance(sel, h.x, h.y)),
                        formatRange(game.digDamage(sel, h.x, h.y)), Math.round(left * 10) / 10, Math.round(block * 10) / 10,
                        formatDepth(pkg.Digging.BLOCK_MM));
                } else {
                    status = i18n('status-dig');
                }
            } else if (V.shovelMode) {
                status = i18n(V.shovelFrom ? 'status-shovel-to' : 'status-shovel-from',
                    formatWeight(game.shovelOf(game.getSelected())));
            } else if (V.pouringId !== null) {
                // (What it's pouring out, by name: "flask")
                const sel = game.getSelected(), it = sel ? game.reachItem(sel, V.pouringId)?.item : null;
                status = i18n(V.pourMode === 'wring' ? 'status-wring' : 'status-pour', game.itemName(it ?? {kind:''}));
            } else if (V.gotoMode) {
                status = i18n('status-goto');
            } else if (auto) {
                status = auto;
            } else if (V.hover) {
                // A named enemy you can see under the pointer: what it is, and its status
                // effects. A wall, or a fixture you know of that can be broken: what
                // it is and how tough. A hole, or another fixture you know of: what it
                // is. Open ground's surface: what it is, and its cost.
                const at = game.pieceAt(V.hover.x, V.hover.y),
                    enemy = at?.owner === 'enemy' && pkg.enemies.get(at.enemyId ?? 'creeper'),
                    sel = game.getSelected(),
                    // (Out of sight, as it was last seen: see Terrain.seenTerrainAt)
                    tile = game.seenTerrainAt(V.hover.x, V.hover.y),
                    solid = game.solidOf(tile) ?? null,
                    fixture = game.fixtureAt(V.hover.x, V.hover.y),
                    other = fixture ? game.fixtureType(fixture) : game.isHoleRecord(tile) ? game.surfaceOf(tile) : null,
                    known = !game.cellsInSight() || game.gameMap.seenCells.has(game.key(V.hover.x, V.hover.y));
                if (enemy && (!game.cellsInSight() || game.cellsInSight().has(game.key(V.hover.x, V.hover.y)))) {
                    // With one of your pieces selected, then how it and the enemy
                    // would do against each other.
                    status = statusLines(enemy.name, enemy.description, formatEffects(at));
                    if (sel?.owner === 'player') {
                        status = statusLines(status, i18n('status-odds', chanceText(sel, at, game.hitChance(sel, at)),
                            formatRange(game.damageAgainst(sel, at)), chanceText(at, sel, game.hitChance(at, sel)),
                            formatRange(game.damageAgainst(at, sel))));
                        // Who's flanked (see Combat.flanking), as the odds have it
                        for (const [who, q] of [['it', at], ['you', sel]]) {
                            const f = game.flanking(q);
                            if (f.adj) {
                                status = statusLines(status,
                                    i18n('status-flanked-' + who, f.count, signed(f.adj)));
                            }
                        }
                        // In its weapon's reach but too far up or down for it (see
                        // Attacks.meleeReaches): how far
                        const range = game.weaponAttacks(sel).melee?.range[1] ?? 1;
                        if (game.cellDist(sel, at) <= range && !game.meleeReaches(sel, sel.x, sel.y, at)) {
                            const rise = game.riseOf(sel.x, sel.y, at.x, at.y),
                                key = rise > 0 ? 'status-too-high' : 'status-too-low';
                            status = statusLines(status, i18n(key, formatHeight(Math.abs(rise))));
                        }
                    }
                } else if (known) {
                    if (solid) {
                        status = i18n('status-solid', solid.name, solid.material.name, tile.hp, solid.hp, solid.dr);
                        if (solid.opacity < 100) {
                            status += i18n('status-opacity', Math.round(solid.opacity));
                        }
                    } else if (fixture?.hp != null && other.material) {
                        // A fixture that can be broken: as a solid, and how much it
                        // blocks sight if it does.
                        const opacity = game.fixtureOpacity(fixture);
                        status = i18n('status-solid', other.name, other.material.name, fixture.hp, other.hp, other.material.hardness);
                        if (opacity > 0 && opacity < 100) {
                            status += i18n('status-opacity', Math.round(opacity));
                        }
                    } else if (other) {
                        // (A hole's, with what lies in it)
                        const lying = fixture ? '' : lyingText(V.hover.x, V.hover.y),
                            named = lying ? other.name + STATUS_SEPARATOR + lying : other.name;
                        status = statusLines(named, other.description);
                    } else if (game.teleporterAt(V.hover.x, V.hover.y)) {
                        // (Not where it goes: see Teleporters.js; whether it's on, and
                        // can be turned on and off)
                        const t = game.teleporterAt(V.hover.x, V.hover.y),
                            name = t.on ? i18n('status-teleporter') :
                                i18n('status-tile', i18n('status-teleporter'), i18n('status-teleporter-off'));
                        status = statusLines(name, i18n('status-teleporter-about'),
                            t.switchable && i18n('status-teleporter-switchable'));
                    }
                    // A fixture's state, in words (a door's "shut, barred": see
                    // Fixtures.fixtureDescription).
                    const words = fixture ? game.fixtureDescription(fixture) : [];
                    if (words.length) {
                        status = statusLines(status, words.join(', '));
                    }
                    // What it holds, if it holds a liquid (a font: see Fixtures.js, holds)
                    if (fixture && game.fixtureType(fixture).holds) status = statusLines(status, heldText(fixture));
                    // Open ground's surface (its own, or its map's base surface; a
                    // column's solid, by name: see Terrain.columnOf): what
                    // it is and, if it isn't 1, what a step onto it costs (after any
                    // fixture on it; from the selected piece, next to it, with the
                    // climb: see Terrain.stepCost, and for a climb, the chance of
                    // making it: SkillUses.climbChance), how high it is (and the room
                    // above it, if that's low: Terrain.headroomAt), and what lies on
                    // it.
                    const floor = game.isWallRecord(tile) || game.isHoleRecord(tile) ? null :
                        tile ? game.surfaceOf(tile) : game.surfaceAt(V.hover.x, V.hover.y);
                    if (floor) {
                        // (Times a fixture's you know of, if it isn't in the way.)
                        const {x:hx, y:hy} = V.hover,
                            // (Its climb, in a liquid: see Liquids.climbRiseOf)
                            rise = sel && game.adjacent(sel, V.hover) ? game.climbRiseOf(sel.x, sel.y, hx, hy, game.heightOf(sel)) : 0,
                            onIt = fixture && !game.fixtureBlocks(fixture.x, fixture.y),
                            cost = game.climbFactor(rise) * (onIt ?
                                floor.moveCost * game.fixtureValue(fixture, 'moveCost') : floor.moveCost),
                            top = game.standingTop(hx, hy) / TERRAIN_STEPS_PER_METER,
                            high = top ? i18n(top > 0 ? 'status-height-up' : 'status-height-down',
                                formatHeight(Math.abs(top))) : '',
                            room = game.headroomAt(hx, hy),
                            low = room < HEADROOM_SHOWN ? i18n('status-headroom', formatHeight(room)) : '',
                            // (And what standing on it does: see Solids.js, surfaces.)
                            footing = [
                                floor.offenseAdj ? i18n('status-floor-offense', signed(floor.offenseAdj)) : '',
                                floor.defenseAdj ? i18n('status-floor-defense', signed(floor.defenseAdj)) : '',
                                floor.noJump ? i18n('status-floor-no-jump') : ''
                            ].filter(Boolean).join(', '),
                            rounded = Math.round(cost * 100) / 100,
                            column = game.columnOf(tile),
                            name = column?.name ?? floor.name,
                            about = column ? column.description || column.material.description :
                                floor.description,
                            named = game.isClimb(rise, sel) ?
                                i18n('status-climb', name, rounded, game.climbChance(sel, rise)) :
                                cost === 1 ? name : i18n('status-floor', name, rounded),
                            // (What it is and how high on a line, then what lies on
                            // it, then what standing on it does)
                            what = statusLines([named, high, low].filter(Boolean).join(STATUS_SEPARATOR),
                                lyingText(hx, hy), footing);
                        status = status ? statusLines(status, what) : statusLines(what, about);
                    }
                    // What's on the ground there (see Items.js).
                    const onGround = game.groundAt(V.hover.x, V.hover.y)?.inventory.items ?? [];
                    if (onGround.length) {
                        status = statusLines(status,
                            i18n('status-ground', onGround.map(it => game.itemLabel(it)).join(', ')));
                    }
                    // The clouds in the air over it, while it's in sight (see Gases.js)
                    if (game.inSight(V.hover.x, V.hover.y)) status = statusLines(status, gasText(V.hover.x, V.hover.y));
                }
            }
            return status;
        };
    
    pkg.statusText = {statusText, formatEffects, encumbranceWord};
})(hc);
