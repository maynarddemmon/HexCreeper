(pkg => {
    'use strict';
    
    /*  What the status (top right: see App.js, statusTxt) says, as its text: what the mode
        you're in asks for (see BoardModes.js), else what your pieces doing things by
        themselves have to say, else what's under the pointer, a line each part (see
        statusLines). And the words for a piece's effects and encumbrance, which the info
        panel uses too, and for an attack's chance to hit, which the modes use. */
    const {I18N:{get:i18n}} = myt,
        
        V = pkg.view,
        {game} = V,
        
        {
            formatDepth, formatHeight, formatVolume, formatRange, signed, TERRAIN_STEPS_PER_METER,
            theme:{colorText, colorSuccess, colorError}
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
        
        /*  Piece p's encumbrance (see Items.js), for a bar: {value, max (the weight it
            carries, and the most it can), text (as a %), marks (at lowerEncumbrance and
            upperEncumbrance), textColor (green while it does it good, red while it does it
            harm)}, or null if it isn't yours. */
        encumbranceShown = p => {
            const e = game.encumbrance(p);
            if (e === null) return null;
            const level = game.encumbranceLevel(p), {lowerEncumbrance, upperEncumbrance} = game.gameMap.rules;
            return {
                value:game.inventoryTotals(p).weight, max:game.inventoryLimits(p).weight,
                text:i18n('encumbrance-value', Math.round(100 * e)),
                marks:[lowerEncumbrance / 100, upperEncumbrance / 100],
                textColor:level === 'low' ? colorSuccess : level === 'high' || level === 'over' ? colorError : colorText
            };
        },
        
        // Piece p's status effects (see Effects.js), but hidden ones, as "Exhausted (2 more
        // turns)" (one that lasts, just its name: "Prone"), or ''
        formatEffects = p => [
            ...(p.effects ?? []).filter(e => !pkg.effects.get(e.id)?.hidden).map(e => pkg.effects.get(e.id)?.lasts ?
                pkg.effects.get(e.id).name : i18n(e.countdown === 1 ? 'effect-turn' : 'effect-turns',
                    pkg.effects.get(e.id)?.name ?? e.id, e.countdown)),
            game.needWords(p),  // (thirst, hunger and fatigue, when they aren't in the middle: see Needs.js)
            encumbranceWord(p)
        ].filter(Boolean).join(', '),
        
        // The slide on cell (x, y) (see Slides.js), in words: how steep it is, and how fast it'd
        // take piece p (or anything), and its chance to come down it unhurt, if it's steep; '' for
        // none
        slideText = (x, y, p) => {
            const s = game.slideWords(x, y, p);
            if (!s) return '';
            const steep = s.slick ? i18n('status-slide-slick', s.degrees, s.slick) : i18n('status-slide-degrees', s.degrees);
            return !s.hexes ? i18n('status-slide-gentle', steep) : [i18n(s.hexes === 1 ? 'status-slide-one' : 'status-slide', steep, s.hexes),
                s.degrees > game.gameMap.rules.slideHurts && s.degrees <= game.gameMap.rules.slideFalls && p && i18n('status-slide-steep', game.slideChance(p, s.degrees, s.slick))]
                .filter(Boolean).join(STATUS_SEPARATOR);
        },
        
        // The elevator cell (x, y) is a hex of (see Elevators.js), or a pressure plate there, in words: what it's called, and
        // what it's doing, or will, as far as you can see; '' for none
        elevatorText = (x, y) => {
            const e = game.elevatorAt(x, y), plate = e ? null : game.plateAt(x, y);
            if (plate) return plate.weight === null ? i18n('status-plate-still') : i18n('status-plate', plate.weight, Math.round(game.elevatorLoad(plate)));
            if (!e) return '';
            const {name, up, moves, turns, weight} = game.elevatorWords(e), named = pkg.capitalize(name), way = 'status-elevator-' + (up ? 'up' : 'down');
            return !game.inSight(x, y) ? i18n('status-elevator', named) : moves ? i18n(way, named, formatHeight(moves)) :
                weight !== null && !e.plates.length ? i18n('status-elevator-weight', named, weight) :
                turns === null ? i18n('status-elevator', named) : turns === 1 ? i18n(way + '-one', named) : i18n(way + '-in', named, turns);
        },
        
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
        
        /*  What fixture f holds (see FixtureKinds.js, holds), in words: "Holds 0.64 L of holy
            water", or that it's dry. */
        heldText = f => {
            const ml = game.heldMl(f);
            const liquid = {kind:pkg.liquids.LIQUID, parts:f.liquid, count:ml};
            return ml < 1 ? i18n('status-holds-none') : i18n('status-holds', formatVolume(ml), game.liquidName(liquid));
        },
        
        /*  What's been offered on fixture f (see Fixtures.offerAt), in words: "52 mL of
            blood offered on it", or '' for nothing. */
        offeredText = f => {
            const ml = pkg.Parts.total(f.offered);
            return ml < 1 ? '' : i18n('status-offered', formatVolume(ml),
                game.liquidName({kind:pkg.liquids.LIQUID, parts:f.offered, count:ml}));
        },
        
        /*  The clouds in the air over cell (x, y) (see Gases.js), a line each, '' if none:
            what each is, how much of the air there it is, and what it does a turn ("Healing
            spores, 9% of the air: heals 1 HP a turn"), or, too thin to do it, that it is. */
        gasText = (x, y) => statusLines(...Object.entries(game.gasAt(x, y) ?? {}).map(([id, n]) => {
            const gas = pkg.gases.get(id);
            if (!gas) return '';
            const does = !gas.heals && !game.gasHurts(gas) && !gas.gives ? '' : n < gas.at ? i18n('status-gas-thin') : [
                // (A heals map: its most, see Vitals.healMap)
                gas.heals ? i18n('status-gas-heals', typeof gas.heals === 'number' ? gas.heals :
                    Math.max(0, ...Object.values(gas.heals))) : '',
                game.gasHurts(gas) ? i18n('status-gas-hurts', Math.round(100 * game.gasHarm(gas, n).scale *
                    Object.values(gas.hurts).reduce((m, v) => m + pkg.Damage.amountOf(v).max, 0)) / 100) : '',
                gas.gives ? pkg.effects.get(gas.gives.effect)?.name.toLowerCase() : ''
            ].filter(Boolean).join(', ');
            const name = pkg.capitalize(gas.name), share = n < 1 ? '<1' : Math.round(n);
            return does ? i18n('status-gas', name, share, does) : i18n('status-gas-only', name, share);
        }), game.chokingAt(x, y) ? i18n('status-choking', Math.round(game.breathableAt(x, y)), Math.round(100 * game.chokingAt(x, y).suffocation) / 100) : ''),
        
        /*  How hot it is on cell (x, y), beside lava, how cold, on ice, and how foul, in ichor
            (see Heat.js), where a piece could stand: what each does a turn, before any
            resistance, a line each; '' if it's none of them. */
        heatText = (x, y) => statusLines(...(game.isOpen(x, y) ? game.heatOn(x, y) : []).map(h => {
            const n = h.scale * h.times * Object.values(h.hurts).reduce((m, v) => m + pkg.Damage.amountOf(v).max, 0);
            return n > 0 ? i18n('status-' + h.how, h.name, Math.round(n * 100) / 100) : '';
        })),
        
        /*  What's at cell (x, y), as the status says it with the pointer over it (see
            statusText; Maynard, 12-19: the Inventory's hexes' tooltips too, see
            Ragdoll.js), or ''. */
        statusAt = (x, y) => {
            let status = '';
            // A named enemy you can see under the pointer: what it is, and its status
            // effects. A wall, or a fixture you know of that can be broken: what
            // it is and how tough. A hole, or another fixture you know of: what it
            // is. Open ground's surface: what it is, and its cost.
            const at = game.knownAt(x, y),
                enemy = at?.owner === 'enemy' && pkg.enemies.get(at.enemyId ?? 'creeper'),
                sel = game.getSelected(),
                // (Out of sight, as it was last seen: see Terrain.seenTerrainAt)
                tile = game.seenTerrainAt(x, y),
                solid = game.solidOf(tile) ?? null,
                // (Out of sight, as it was last seen: see Fixtures.seenFixtureOn)
                fixture = game.seenFixtureAt(x, y),
                other = fixture ? game.fixtureType(fixture) : game.isHoleRecord(tile) ? game.surfaceOf(tile) : null,
                known = !game.cellsInSight() || game.gameMap.seenCells.has(game.key(x, y));
            if (game.isPerson(at) && (!game.cellsInSight() || game.cellsInSight().has(game.key(x, y)))) {
                // Somebody (see People.js): who, and if they're for hire, what they think of
                // the selected piece
                const who = sel?.owner === 'player' && game.forHireOf(at), {whoText, moodText} = pkg.hireText;
                status = statusLines(at.name, whoText(at), who && i18n('hire-attitude', moodText(game.attitudeOf(sel, who.n).attitude)),
                    game.keeperOf(at)?.does,
                    i18n('status-talk'));
            } else if (enemy && (!game.cellsInSight() || game.cellsInSight().has(game.key(x, y)))) {
                // With one of your pieces selected, then how it and the enemy
                // would do against each other.
                // (Its traits, by name: see Traits.js; Maynard, 12-14)
                const traits = game.traitsOf(at).filter(t => !t.type).map(t => t.name).join(', ');
                status = statusLines(i18n('status-enemy', enemy.name, at.level), enemy.description, traits && i18n('status-traits', traits),
                    // (What those that lead it do for it, and what it does for those it leads:
                    // see Boons.js)
                    (had => had && i18n('status-led', had))(pkg.boonText(game.boonsHad(at).map(b => [b.key, b.n]))),
                    (gives => gives && i18n('status-leads', gives, game.boonRange(at)))(
                        game.children(at).length ? pkg.boonText(game.boonsGiven(at), game.boonSize(at)) : ''),
                    formatEffects(at),
                    // (That it hasn't noticed your pieces, and how likely its band is to notice
                    // the one selected this turn: see Stealth.js)
                    game.isUnaware(at) && (sel?.owner === 'player' ?
                        i18n(game.shinesOut(sel) ? 'status-unaware-lit' : 'status-unaware-chance', game.bandNoticeChance(at, sel).chance) : i18n('status-unaware')));
                if (sel?.owner === 'player') {
                    status = statusLines(status, i18n('status-odds', chanceText(sel, at, game.hitChance(sel, at)),
                        formatRange(game.damageAgainst(sel, at)), chanceText(at, sel, game.hitChance(at, sel)),
                        formatRange(game.damageAgainst(at, sel))));
                    // Who's flanked (see Combat.flanking), as the odds have it
                    for (const [who, q] of [['it', at], ['you', sel]]) {
                        const f = game.flanking(q, {by:who === 'it' ? sel : at});
                        if (f.adj) {
                            status = statusLines(status,
                                i18n('status-flanked-' + who, f.count, signed(f.adj)));
                        }
                    }
                    // In its weapon's reach but too far up or down for it (see
                    // Attacks.meleeReaches): how far
                    const range = game.weaponAttacks(sel).melee?.range[1] ?? 1;
                    // (Swimming, what either can't do from the water: see Swimming.swimStops)
                    for (const [who, p, q] of [['you', sel, at], ['it', at, sel]]) {
                        if (game.swimStops(p, q)) status = statusLines(status, i18n('status-swimming-' + who));
                    }
                    if (game.cellDist(sel, at) <= range && !game.swimStops(sel, at) && !game.meleeReaches(sel, sel.x, sel.y, at)) {
                        const rise = game.bodyRise(sel, sel.x, sel.y, at),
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
                    // (By its own name: an altar's god's, Maynard, 12-20, see Prayer.fixtureName)
                    status = i18n('status-solid', game.fixtureName(fixture), other.material.name, fixture.hp, other.hp,
                        other.hardness);
                    if (opacity > 0 && opacity < 100) {
                        status += i18n('status-opacity', Math.round(opacity));
                    }
                } else if (other) {
                    // (A hole's, with what lies in it)
                    const lying = fixture ? '' : lyingText(x, y),
                        name = fixture ? game.fixtureName(fixture) : other.name,
                        named = lying ? name + STATUS_SEPARATOR + lying : name;
                    status = statusLines(named, other.description);
                } else if (game.teleporterAt(x, y)) {
                    // (Not where it goes: see Teleporters.js; whether it's on, and
                    // can be turned on and off)
                    const t = game.teleporterAt(x, y),
                        what = t.look ? 'status-' + t.look : 'status-teleporter',
                        name = t.on ? i18n(what) : i18n('status-tile', i18n(what), i18n('status-teleporter-off'));
                    status = statusLines(name, i18n(what + '-about'),
                        t.switchable && i18n('status-teleporter-switchable'));
                }
                // A fixture's state, in words (a door's "shut, barred": see
                // Fixtures.fixtureDescription).
                const words = fixture ? game.fixtureDescription(fixture) : [];
                if (words.length) {
                    status = statusLines(status, words.join(', '));
                }
                // (Locked, what breaking it open would do: see Durability.jarInside)
                if (fixture?.hp != null && fixture.inventory && fixture.state?.locked) {
                    status = statusLines(status, i18n('status-jars'));
                }
                // An altar's god, and how long it's open (Maynard, 12-20: see Prayer.js)
                const god = fixture && game.isAltar(fixture) && fixture.god ? pkg.gods.get(fixture.god) : null;
                if (god) {
                    const left = game.altarTurnsLeft(fixture);
                    status = statusLines(status, i18n('status-altar-god', god.name, god.domains.join(', ')),
                        left > 0 && i18n('status-altar-open', left),
                        fixture.state?.sanctified && !game.hasWay(fixture) && i18n('status-altar-no-way'));
                }
                // What it holds, if it holds a liquid (a font: see FixtureKinds.js, holds)
                if (fixture && game.fixtureType(fixture).holds) status = statusLines(status, heldText(fixture));
                // What's been offered on it (an altar's blood: see Fixtures.offerAt)
                if (fixture?.offered) status = statusLines(status, offeredText(fixture));
                // Open ground's surface (its own, or its map's base surface; a
                // column's solid, or a named one's, by name: see Terrain.namedOf): what
                // it is and, if it isn't 1, what a step onto it costs (after any
                // fixture on it; from the selected piece, next to it, with the
                // climb: see Terrain.stepCost, and for a climb, the chance of
                // making it: SkillUses.climbChance), how high it is (and the room
                // above it, if that's low: Terrain.headroomAt), and what lies on
                // it. (Plain when it was last seen, plain still, though it's wet by now:
                // Maynard, 12-23)
                const floor = game.isWallRecord(tile) || game.isHoleRecord(tile) ? null :
                    tile ? game.surfaceOf(tile) : game.baseSurface(game.mapAt(x, y) ?? game.gameMap);
                if (floor) {
                    // (Times a fixture's you know of, if it isn't in the way.)
                    const [hx, hy] = [x, y],
                        // (Its climb, in a liquid: see Swimming.climbRiseOf; and by a ladder: see Ladders.js)
                        rise = sel && game.adjacent(sel, {x, y}) ? game.ladderCut(game.climbRiseOf(sel.x, sel.y, hx, hy, game.heightOf(sel)), sel.x, sel.y, hx, hy) : 0,
                        // (In the way, as it was seen: a door's moveCost 0 while shut)
                        onIt = fixture && game.fixtureValue(fixture, 'moveCost') > 0,
                        cost = game.climbFactor(rise) * (onIt ?
                            floor.moveCost * game.fixtureValue(fixture, 'moveCost') : floor.moveCost) *
                            // (And in crampons)
                            (sel?.owner === 'player' ? game.gripCost(game.gripOf(sel), hx, hy) : 1),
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
                        column = game.namedOf(tile),
                        name = column?.name ?? floor.name,
                        about = column ? column.description || column.material.description :
                            floor.description,
                        // (Not down a slide, and harder up a slick one: see Terrain.climbsOf)
                        climb = rise ? game.climbsOf([[sel.id, hx, hy]])[0] : null,
                        named = climb ?
                            i18n('status-climb', name, rounded, game.checkChance(sel, pkg.SKILL_CLIMBING, climb.difficulty)) :
                            cost === 1 ? name : i18n('status-floor', name, rounded),
                        // (What it is and how high on a line, then what lies on
                        // it, then what standing on it does)
                        what = statusLines([named, high, low].filter(Boolean).join(STATUS_SEPARATOR),
                            slideText(hx, hy, sel), elevatorText(hx, hy), lyingText(hx, hy), footing);
                    status = status ? statusLines(status, what) : statusLines(what, about);
                }
                // What's on the ground there (see Items.js): out of sight, as it was last
                // seen (see Items.seenGroundAt)
                const onGround = game.seenGroundAt(x, y)?.inventory.items ?? [];
                if (onGround.length) {
                    // (In deep water, what floats, and what's at the bottom)
                    const apart = game.lyingApart(x, y, onGround),
                        told = (key, items) => items.length ? i18n(key, items.map(it => game.itemLabel(it)).join(', ')) : '';
                    status = apart ? statusLines(status, told('status-floating', apart.over), told('status-bottom', apart.under)) :
                        statusLines(status, told('status-ground', onGround));
                }
                // The clouds in the air over it, while it's in sight (see Gases.js), or they're
                // what hides it
                if (game.isClouded(x, y)) status = statusLines(status, gasText(x, y));
                if (game.inSight(x, y)) status = statusLines(status, gasText(x, y), heatText(x, y));
            }
            return status;
        },
        
        /*  The status's text (see above), '' for none; auto, what your pieces doing things
            by themselves have to say (see AutoPilot.status), or ''. */
        statusText = auto => {
            let status = '';
            // (What the mode you're in asks for: see BoardModes.js)
            const mode = V.mode, def = pkg.boardModes[mode?.id];
            if (def?.status) {
                status = def.status(game.getSelected(), mode);
            } else if (auto) {
                status = auto;
            } else if (V.hover) {
                status = statusAt(V.hover.x, V.hover.y);
            }
            return status;
        };
    
    pkg.statusText = {statusText, statusAt, chanceText, formatEffects, encumbranceWord, encumbranceShown};
})(hc);
