(pkg => {
    'use strict';
    
    let appView,
        lastTurnShown = null, // the turn the save buttons' tooltips were last brought up to date for
        infoPanel,
        statusTxt,
        logTxt,
        gameView,
        
        goldView,
        turnView,
        endTurnBtn,
        centerBtn, // on while the camera's following the selected piece (see follow)
        logBtn, // on while the combat log shows (see toggleLog)
        pieceMenu,
        actionMenu = null, // the choice of what to do to a fixture (see Use), while it's open
        throwMenu = null, // the choice of what to throw (see Throw), while it's open
        saveBtn,
        exportBtn,
        hiddenSaveFileImporter,
        
        persistenceMgr, // The PersistenceManager.
        gameOverShown = false,
        settingsDialog,
        characterSheet,
        mapsDialog,
        mapBrief,
        
        upDownSide = 0, // which side W and X go first, 0: left (Q, Z), 1: right (E, C); see stepUpDown
        
        autoPilot,      // your pieces doing things by themselves: Go to, Explore... (see AutoPilot.js)
        inventory;      // the Inventory dialog's workings (see InventoryControl.js)
    
    const JSClass = JS.Class,
        
        M = myt,
        {View, PaddedPlainText, PlainText, I18N:{get:i18n}, ResizeLayout, ConstantLayout} = M,
        
        {
            view:V,
            Btn, IconBtn, ToggleIconBtn, WideView, Spacer, LabeledValue, maps,
            dialogUtil:{openConfirmMsgDialog, openAckMsgDialog, openWhenClear, isAnyShowing},
            theme:{
                spacing, padding,
                colorAccent, colorText, colorTextMuted, colorError, colorSuccess, colorHeaderBg, colorHeaderText, colorBtn,
                fontSizeSmall, fontSizeMedium, fontSizeVeryLarge, fontFamilyMono
            },
            cfg:{
                DATA_BASE_DIR, HEADER_HEIGHT, FOOTER_HEIGHT, GITHUB_URL
            },
            ICON_SEPARATOR, ICON_CANCEL, ICON_CHECKED, ICON_UNCHECKED, ICON_OPEN, ICON_ALERT, STORAGE_KEYS,
            formatAp, formatXp, formatWeight, formatDepth, formatHeight, clamp, TERRAIN_STEPS_PER_METER,
            VAR_XP, VAR_LEVEL, NEEDS, VITAL_UNIT, AP_UNIT
        } = pkg,
        
        {game, draw} = V,
        
        I18N_CLOSE_BTN = ICON_CANCEL + ' ' + i18n('btn-close'),
        GITHUB_MARK_URL = './img/github-mark.svg',
        
        // Help //
        HELP_SEEN_KEY = STORAGE_KEYS.helpSeen,
        hasSeenHelp = () => {
            try {
                return localStorage.getItem(HELP_SEEN_KEY) === 'true';
            } catch {
                return false;
            }
        },
        markHelpSeen = () => {
            try {
                localStorage.setItem(HELP_SEEN_KEY, 'true');
            } catch {
                // Ignore.
            }
        },
        
        // The last character you created, to start the next from (see createCharacter) //
        LAST_CHARACTER_KEY = STORAGE_KEYS.character,
        lastCharacter = () => {
            try {
                return JSON.parse(localStorage.getItem(LAST_CHARACTER_KEY) ?? 'null');
            } catch {
                return null;
            }
        },
        /*  For tests (see tests/helpers.mjs: startGame): with hc.quickStart "true" in
            localStorage, a first visit without a save starts the default map straight away,
            without its brief or creating a character: with the last you created. */
        quickStart = () => {
            try {
                return localStorage.getItem(STORAGE_KEYS.quickStart) === 'true' && lastCharacter() != null;
            } catch {
                return false;
            }
        },
        // The seed a new game in gameMap starts with: the map's, or a random one.
        mapSeed = gameMap => Number.isInteger(gameMap.seed) ? gameMap.seed : pkg.randomSeed(),
        
        rememberCharacter = ch => {
            try {
                localStorage.setItem(LAST_CHARACTER_KEY, JSON.stringify(ch));
            } catch {
                // Ignore.
            }
        },
        
        /*  The key for a keydown: the code for numpad keys, the lowercase character for
            others, or the key's name (e.g. "Enter"). */
        
        // Shows or hides the combat log (the combatLog preference, so it's kept).
        toggleLog = () => {pkg.settings.set('combatLog', !pkg.cfg.COMBAT_LOG);},
        
        // A damage range, [min, max], as "1–6", or "3" if there's only the one
        // Sets view's text (or its color), if it's changed: setting it costs a layout, and
        // the info panel's are set each frame (see InfoPanel.update).
        setText = (view, text) => {
            if (view._textSet !== text) {
                view._textSet = text;
                view.setText(text);
            }
        },
        setTextColor = (view, color) => {
            if (view._colorSet !== color) {
                view._colorSet = color;
                view.setTextColor(color);
            }
        },
        
        formatRange = ([min, max]) => min === max ? String(min) : min + '–' + max,
        
        // n with its sign: "+2", "−3" (a minus sign), "0"
        signed = n => n > 0 ? '+' + n : n < 0 ? '−' + -n : '0',
        
        // Piece p's status effects (see Effects.js), but hidden ones, as "Exhausted (2 more
        // turns)", or ''
        formatEffects = p => [
            ...(p.effects ?? []).filter(e => !pkg.effects.get(e.id)?.hidden).map(e => i18n(e.countdown === 1 ? 'effect-turn' : 'effect-turns',
                pkg.effects.get(e.id)?.name ?? e.id, e.countdown)),
            game.needWords(p),  // (thirst, hunger and fatigue, when they aren't in the middle: see Needs.js)
            encumbranceWord(p)
        ].filter(Boolean).join(', '),
        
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
        
        /*  Piece p's need, for the character sheet: "62/100", and what it's like, if it isn't
            in the middle ("62/100 · Parched"); or a dash, without needs. */
        formatNeed = (p, need) => {
            const v = game.needValue(p, need);
            let retval = '—';
            if (v != null) {
                const level = game.needLevel(p, need),
                    text = Math.floor(v / VITAL_UNIT) + '/' + Math.floor(game.needBounds(p, need).max / VITAL_UNIT);
                retval = level === 'mid' ? text : i18n('sheet-need-level', text, i18n('need-' + need + '-' + level));
            }
            return retval;
        },
        
        // ---- The combat log ----
        LOG_LINES = 8,
        LOG_WIDTH = 360,
        
        /*  The name of who (see Combat.whoOf) in the log: an enemy's, or your core or piece.
            Capitalised if first in the line. */
        logName = (who, first=false) => {
            // (A name of yours, as you gave it.)
            if (who.name) return who.name;
            const name = who.owner === 'enemy'
                ? pkg.enemies.get(who.enemyId ?? 'creeper')?.name ?? who.enemyId ?? '?'
                : i18n(who.core ? 'log-your-core' : 'log-your-piece');
            return first ? name.charAt(0).toUpperCase() + name.slice(1) : name;
        },
        
        // A skill's name, by its id (the id, if there's none: data since changed).
        skillName = id => pkg.skills.get(id)?.name ?? id,
        
        /*  An entry of the combat log (see Combat.js) in words, after its turn. */
        logLine = e => {
            const a = e.a && logName(e.a, true),
                d = e.d && logName(e.d, !e.a);
            let text;
            switch (e.kind) {
                case 'hit': text = i18n('log-hit', a, d, e.roll, e.chance, e.dmg); break;
                case 'soak': text = i18n('log-soak', a, d, e.roll, e.chance); break;
                case 'miss': text = i18n('log-miss', a, d, e.roll, e.chance); break;
                case 'harm': text = i18n('log-harm', d, e.dmg); break;
                case 'destroyed': text = e.linked ? i18n('log-destroyed-linked', d, e.linked) : i18n('log-destroyed', d); break;
                case VAR_XP:
                    text = e.skills?.length ? i18n('log-xp-skills', a, formatXp(e.xp),
                        e.skills.map(([id, n]) => i18n('log-xp-skill', skillName(id), formatXp(n))).join(', ')) :
                        i18n('log-xp', a, formatXp(e.xp));
                    break;
                case 'skill': text = i18n('log-skill', a, skillName(e.skill), e.level); break;
                case VAR_LEVEL: text = i18n('log-level', a, e.level); break;
                case 'multikill': text = i18n('log-multikill', e.count); break;
                case 'left': text = i18n('log-left', d); break;
                case 'teleport':
                    text = e.carried ?
                        i18n(e.links ? 'log-teleport-carried-unlinked' : 'log-teleport-carried', a, e.carried) :
                        i18n(e.links ? 'log-teleport-unlinked' : 'log-teleport', a);
                    break;
                case 'enter-map': text = i18n('log-enter-map', a, e.map); break;
                case 'bandage':
                    text = e.self ? i18n('log-bandage-self', a, e.hp, e.roll, e.chance) :
                        i18n('log-bandage', a, d, e.hp, e.roll, e.chance);
                    break;
                case 'pick-lock':
                    text = i18n(e.success ? 'log-pick-lock' : 'log-pick-lock-fail', a, e.what, e.roll, e.chance) +
                        (e.broke ? ' ' + i18n('log-pick-broke', a) : '');
                    break;
                case 'butcher':
                case 'harvest':
                    text = e.got?.length ? i18n('log-' + e.kind, a, e.what, e.got.join(', '), e.roll, e.chance) :
                        i18n('log-' + e.kind + '-fail', a, e.what, e.roll, e.chance);
                    break;
                case 'climb':  // (a failed one is a fall)
                    text = i18n('log-climb', a,
                        i18n(e.rise > 0 ? 'status-height-up' : 'status-height-down', formatHeight(Math.abs(e.rise))),
                        e.roll, e.chance);
                    break;
                case 'fall':
                    text = e.hp ? i18n('log-fall', a, formatHeight(e.height), e.hp, e.roll, e.chance) :
                        i18n('log-fall-unhurt', a, formatHeight(e.height), e.roll, e.chance);
                    break;
                case 'jump-down': text = i18n('log-jump-down', a, formatHeight(e.height), e.hp); break;
                case 'collect': text = i18n('log-collect', a, e.what); break;
                case 'pickup': text = i18n('log-pickup', a, e.what); break;
                default: text = e.kind;
            }
            return i18n('log-line', e.turn, text);
        },
        
        /*  The lines of the character sheet for piece q (see CharacterSheet.show). */
        // The names of the backgrounds with these ids, in a list ('' for none)
        backgroundNames = ids => ids.map(id => pkg.backgrounds.get(id)?.name ?? id).join(', '),
        
        // The rows for piece q's skills in its character sheet: every skill a character can
        // have (not npcOnly), by group, in the data's order within each (see
        // CharacterSheet.show: describe).
        skillRows = q => {
            const groups = pkg.skillGroups(),
                order = new Map(groups.map((g, i) => [g.id, i]));
            return pkg.skills.list().filter(s => !s.npcOnly)
                .sort((s, t) => (order.get(s.group) ?? order.size) - (order.get(t.group) ?? order.size))
                .map(s => {
                    const progress = game.skillProgress(q, s.id);
                    return {
                        id:s.id, name:s.name, tip:s.description, group:groups.find(g => g.id === s.group)?.name ?? '',
                        level:game.skillLevel(q, s.id), value:Math.floor(game.skillValue(q, s.id)),
                        ability:game.skillAbility(q, s.id), abilityExpr:s.abilityExpr,
                        xp:progress ? i18n('sheet-skill-xp', formatXp(progress.xp), formatXp(progress.need)) :
                            i18n('sheet-skill-max'),
                        share:progress ? progress.xp / progress.need : 1,
                        parts:game.skillLevelParts(q, s.id),
                        trained:game.isTrained(q, s.id), favored:game.isFavored(q, s.id), innate:!!s.innate,
                        usable:game.canUseSkill(q, s.id)
                    };
                });
        },
        
        describePiece = q => ({
            info:[
                [i18n('sheet-level'), q.level],
                [i18n('sheet-xp'), formatXp(q.xp) + '/' + formatXp(game.xpRule('xpToLevel', q))],
                [i18n('sheet-effects'), formatEffects(q) || i18n('sheet-effects-none')],
                ...NEEDS.map(need => [i18n('sheet-' + need), formatNeed(q, need)]),
                // (What it lacks the stats for, saying so: see Items.statMisfit)
                [i18n('sheet-equipment'), game.equipment(q).map(it => {
                    const label = game.itemLabel(it), short = game.misfitText(q, it);
                    return short ? i18n('sheet-equipment-misfit', label, short) : label;
                }).join(', ') ||
                    i18n('sheet-equipment-none')],
                [i18n('sheet-encumbrance'), (() => {
                    const shown = encumbranceShown(q), word = encumbranceWord(q),
                        text = shown &&
                            i18n('sheet-encumbrance-value', shown.text, formatWeight(shown.value), formatWeight(shown.max));
                    return !shown ? '—' : word ? i18n('sheet-need-level', text, word) : text;
                })()],
                [i18n('sheet-backgrounds'), backgroundNames(game.backgroundIds(q)) || i18n('sheet-backgrounds-none')]
            ],
            combat:[
                [i18n('sheet-hp'), game.hpShown(q) + '/' + game.maxHpShown(q)],
                [i18n('sheet-ap'), formatAp(q.ap) + '/' + formatAp(game.apMax(q))],
                [i18n('sheet-recovery'), i18n('sheet-recovery-value', formatAp(game.apRecovery(q)))],
                [i18n('sheet-initiative'), formatAp(game.apRule('apInitiative', q))],
                [i18n('sheet-accuracy'), game.accuracyOf(q)],
                [i18n('sheet-defense'), game.defenseOf(q)],
                [i18n('sheet-damage'), formatRange(game.damageRange(q))],
                [i18n('sheet-penetration'), game.penetrationOf(q)],
                [i18n('sheet-armor'), game.armorOf(q)]
            ],
            skills:skillRows(q)
        }),
        
        /*  The character sheet for your piece p (see CharacterSheet): with stat points to
            spend, for levelling. */
        openSheet = p => {
            // (The menu closes, if it's open, rather than show behind it.)
            V.menuOpen = false;
            draw();
            characterSheet ??= new pkg.CharacterSheet(appView);
            // (Its picked backgrounds: the ones every character has would make it long.)
            const title = () => {
                const picked = backgroundNames((p.backgrounds ?? []).filter(b => b.picked).map(b => b.id));
                return i18n(picked ? 'dlg-sheet-title' : 'dlg-sheet-title-plain',
                    logName(game.whoOf(p), true), pkg.species.get(p.species)?.name ?? '', picked);
            };
            characterSheet.show(p, {
                title:title(),
                onDescription:text => {
                    p.description = text;
                },
                // Its name, as it's typed (trimmed): none, if it's left empty, but your core
                // keeps its own.
                onName:text => {
                    const name = text.trim();
                    if (name) {
                        p.name = name;
                    } else if (p.id !== game.playerCoreId) {
                        delete p.name;
                    }
                    characterSheet.setTitle(title());
                    draw();
                },
                statMax:stat => game.statRange(p, stat)[1],
                describe:describePiece,
                // (What its needs and its load do to its stats: see Needs.statVars)
                needsStats:q => {
                    const needs = game.hasNeeds(q) ? game.needsStats(q) : null,
                        load = game.encumbranceStats(q);
                    if (!needs && !load) return null;
                    return Object.fromEntries(pkg.STATS.map(s => [s, (needs?.[s] ?? 0) + (load?.[s] ?? 0)]));
                },
                needsWhy:q => i18n('sheet-stat-needs',
                    [game.needWords(q), encumbranceWord(q)].filter(Boolean).join(', ')),
                preview:(adds, plan) => game.withSkillPlan(game.withStats(p, adds), plan),
                // What it can do with its skill points (see Skills.spendSkillPoints)
                skills:{
                    points:() => p.skillPoints.available,
                    cost:plan => game.planCost(plan),
                    check:plan => game.skillPlanProblem(p, plan),
                    slots:() => game.favorSlots(p),
                    steppable:(id, plan) => !pkg.skills.get(id)?.innate &&
                        (game.isTrained(p, id) || plan.train.includes(id))
                },
                onConfirm:(adds, plan) => {
                    if (Object.keys(adds).length) game.spendStatPoints(p, adds);
                    game.spendSkillPoints(p, plan);
                    draw();
                },
                onInventory:() => {
                    characterSheet.hide();
                    openInventory(p);
                }
            });
        },
        
        /*  The character sheet for creating your character for a new game (in the map
            gameMap's rules and character block), starting from the last you created. onConfirm(ch) is called
            with it (and it's remembered for next time); onCancel if you cancel. */
        createCharacter = (gameMap, onConfirm, onCancel) => {
            characterSheet ??= new pkg.CharacterSheet(appView);
            // What fn gives in the rules the new game will have (creation's points and
            // limits, HP and the rest), rather than the game being played's.
            const rules = pkg.settings.resolveRules(gameMap?.rules ?? {}, 'Creation'),
                inRules = fn => {
                    const saved = game.gameMap.rules;
                    game.gameMap.rules = rules;
                    try {
                        return fn();
                    } finally {
                        game.gameMap.rules = saved;
                    }
                },
                playable = table => table.list().filter(e => e.playable).map(({id, name}) => ({id, name})),
                block = game.characterBlock(gameMap),
                // All the backgrounds a character of a species has, with those picked
                all = (species, picked) => game.characterBackgrounds({species, backgrounds:picked}, block)
                    .map(b => b.id);
            characterSheet.show(null, {
                create:lastCharacter(),
                title:i18n('dlg-create-title'),
                species:playable(pkg.species),
                // (The picks: what's given isn't to choose.)
                picks:species => game.characterSlots(species, block).filter(s => !s.fixed).map(({count, choices}) => ({
                    count, choices:choices.map(id => ({id, name:pkg.backgrounds.get(id).name}))
                })),
                // (What it can train and favor: see Combat.creationSkills)
                skills:(species, picked, train) => game.creationSkills(all(species, picked), train),
                baseline:(species, picked) => game.baselineStats(species, all(species, picked)),
                range:(species, picked, stat) => inRules(() => game.creationRange(species, all(species, picked), stat)),
                points:inRules(() => game.creationPoints()),
                preview:ch => inRules(() => {
                    const q = game.characterPiece(ch, block);
                    q.ap = game.apMax(q);
                    return q;
                }),
                describe:q => inRules(() => describePiece(q)),
                onConfirm:ch => {
                    rememberCharacter(ch);
                    onConfirm(ch);
                },
                onCancel
            });
        },
        
        // Your piece p's Inventory dialog (see InventoryControl.js)
        openInventory = p => inventory.open(p),
        
        // The selected piece starts doing something by itself (see AutoPilot.js: start), or
        // stops (stop).
        startNav = (kind, target) => autoPilot.start(kind, target),
        stopNav = note => autoPilot.stop(note),
        
        // (A letter as typed, with Shift or not, whatever Caps Lock says: r and R are different keys.)
        keyOf = e => e.code.startsWith('Numpad') ? e.code :
            e.key.length === 1 ? (e.shiftKey ? e.key.toUpperCase() : e.key.toLowerCase()) : e.key,
        
        /*  After the game has been replaced by a saved one. */
        afterLoad = () => {
            stopNav('');
            gameOverShown = false;
            V.placeMode = false;
            V.attachMode = false;
            V.swapMode = false;
            V.jumpMode = false;
            V.attackMode = false;
            V.throwingId = null;
            V.pouringId = null;
            V.useMode = false;
            V.useChoice = null;
            V.throwChoice = false;
            V.gotoMode = false;
            V.menuOpen = false;
            centerOn(false);
            draw();
        },
        
        /*  The save button's tooltip says when the game was last saved, and the save and
            export buttons' how long till it can be again (see Game.canSave). */
        updateLastSaved = () => {
            const lastSavedDate = persistenceMgr.getLastSavedDate(),
                left = game.saveTurnsLeft(),
                locked = left > 1 ? ' ' + i18n('tip-save-locked', left) :
                    left === 1 ? ' ' + i18n('tip-save-locked-1') : '';
            saveBtn.setTooltip((lastSavedDate ?
                i18n('tip-last-saved', lastSavedDate.toLocaleString(M.I18N.getLocale(), {month:'short', day:'numeric', hour:'numeric', minute:'2-digit'})) :
                i18n('tip-not-saved')) + locked);
            exportBtn.setTooltip(i18n('tip-export') + locked);
        },
        
        /*  Ends the turn: not while what's moving on the board is still moving (so holding
            Space can't get the board behind the game: with animation off there's none), and
            the selected piece's menu stays open (see update). */
        endTurn = () => {
            if (game.over || game.animationEnd() > performance.now()) return;
            V.placeMode = false;
            V.attachMode = false;
            V.swapMode = false;
            V.jumpMode = false;
            V.attackMode = false;
            V.throwingId = null;
            V.pouringId = null;
            V.useMode = false;
            V.useChoice = null;
            V.throwChoice = false;
            V.gotoMode = false;
            game.playerWait();
            gameView.afterTurn();
        },
        
        /*  What the selected piece's menu offers, in its order: place (next to it), swap,
            jump, attach, attack and use (which then ask for the cell, or the piece to swap with
            or attach to), detach, rally, its character sheet, and going places and into
            formations. */
        menuItems = () => {
            const sel = () => game.getSelected(),
                choose = mode => () => {
                    cancelModes();
                    V[mode] = true;
                    draw();
                };
            return [
                {
                    id:'sheet',
                    label:() => i18n('btn-sheet'),
                    tip:() => i18n(game.hasChoices(sel()) ? 'tip-sheet-points' : 'tip-sheet'),
                    enabled:() => !!sel(),
                    attention:() => game.hasChoices(sel()),
                    run:() => openSheet(sel())
                },{
                    id:'inventory',
                    label:() => i18n('btn-inventory'),
                    tip:() => i18n('tip-inventory'),
                    enabled:() => sel()?.owner === 'player',
                    run:() => openInventory(sel())
                },
                
                // Squad Movement
                {
                    id:'goto',
                    label:() => i18n('btn-goto'),
                    tip:() => i18n('tip-goto'),
                    enabled:() => !game.over && !!sel(),
                    run:choose('gotoMode')
                },{
                    id:'explore',
                    label:() => i18n('btn-explore'),
                    tip:() => i18n('tip-explore'),
                    enabled:() => !game.over && !!sel(),
                    run:() => startNav('explore')
                },
                
                // Piece Movement
                {
                    id:'swap',
                    label:() => i18n('btn-swap'),
                    tip:() => i18n('tip-swap'),
                    enabled:() => game.canSwap(sel()),
                    run:choose('swapMode')
                },{
                    id:'jump',
                    label:() => i18n('btn-jump'),
                    tip:() => i18n('tip-jump'),
                    enabled:() => game.canJump(sel()),
                    run:choose('jumpMode')
                },
                
                // Actions
                {
                    id:'attack',
                    label:() => i18n('btn-attack'),
                    tip:() => i18n('tip-attack'),
                    // (With nothing in range, too: its range shows how near they are)
                    enabled:() => !game.over && sel()?.owner === 'player',
                    run:choose('attackMode')
                },{
                    id:'throw',
                    label:() => i18n('btn-throw'),
                    tip:() => i18n('tip-throw'),
                    // (With nothing in range, too: its range shows how near they are; with
                    // nothing to throw, it says so)
                    enabled:() => !game.over && sel()?.owner === 'player',
                    run:() => startThrow(sel())
                },{
                    id:'use',
                    label:() => i18n('btn-use'),
                    tip:() => i18n('tip-use'),
                    enabled:() => game.canUse(sel()),
                    run:choose('useMode')
                },{
                    id:'rally',
                    label:() => i18n('btn-rally'),
                    tip:() => {
                        const p = sel();
                        return p ? i18n('tip-rally',
                                formatAp(game.rallyCost(p)),
                                Math.max(0, game.statRule('rallyAmount', p)),
                                Math.max(1, game.statRule('rallyTurns', p)),
                                game.rallyRefresh(p)
                            ) : '';
                    },
                    enabled:() => game.canRally(sel()),
                    run:() => {
                        if (game.playerRally(sel())) gameView.afterTurn();
                        draw();
                    }
                },{
                    id:'rest',
                    label:() => i18n('btn-rest'),
                    tip:() => {
                        const p = sel(), problem = p ? game.restProblem(p) : '',
                            known = ['tired', 'rested', 'resting', 'asleep', 'restless'].includes(problem),
                            why = known ? i18n('rest-why-' + problem) + ' ' : '';
                        return why + i18n('tip-rest', game.gameMap.rules.settleTurns, game.gameMap.rules.restTurns);
                    },
                    enabled:() => game.canRest(sel()),
                    run:() => {
                        // (With all your pieces down now, the turns go by by themselves.)
                        if (game.playerRest(sel()) && game.allDown()) startNav('down');
                        draw();
                    }
                },{
                    id:'sleep',
                    label:() => i18n('btn-sleep'),
                    tip:() => {
                        const p = sel(), problem = p ? game.sleepProblem(p) : '',
                            known = ['asleep', 'rested', 'wakeful'].includes(problem),
                            why = known ? i18n('sleep-why-' + problem) + ' ' : '';
                        return why + i18n('tip-sleep', game.gameMap.rules.sleepTurns);
                    },
                    enabled:() => game.canSleep(sel()),
                    run:() => {
                        // (With all your pieces down now, the turns go by by themselves.)
                        if (game.playerSleep(sel()) && game.allDown()) startNav('down');
                        draw();
                    }
                },
                
                // Squad Organization
                {
                    id:'place',
                    label:() => i18n('btn-place', game.placeCost()),
                    tip:() => i18n('tip-place', game.placeCost()),
                    enabled:() => !game.over && game.canAffordPlace() && !!sel() && game.placeCells(sel()).length > 0,
                    run:choose('placeMode')
                },{
                    id:'attach',
                    label:() => i18n('btn-attach'),
                    tip:() => i18n('tip-attach'),
                    enabled:() => game.canAttach(sel()),
                    run:choose('attachMode')
                },{
                    id:'detach',
                    label:() => i18n('btn-detach'),
                    tip:() => i18n('tip-detach'),
                    enabled:() => game.canDetach(sel()),
                    run:() => {
                        if (game.playerDetach(sel())) gameView.afterTurn();
                        draw();
                    }
                },
                
                // Squad Formations
                {
                    id:'snake',
                    label:() => i18n('btn-snake'),
                    tip:() => i18n('tip-snake'),
                    enabled:() => !game.over && !!sel(),
                    run:() => startNav('snake')
                },{
                    id:'tree',
                    label:() => i18n('btn-tree'),
                    tip:() => i18n('tip-tree'),
                    enabled:() => !game.over && !!sel(),
                    run:() => startNav('tree')
                }
            ].map(it => ({
                ...it,
                key:Object.keys(MENU_KEYS).find(k => MENU_KEYS[k] === it.id),
                // (A piece sleeping can only be looked at: see Needs.js, Sleep.)
                enabled:SLEEPING_ITEMS.has(it.id) ? it.enabled : () => !game.isSleeping(sel()) && it.enabled()
            }));
        },
        
        /*  Throw: piece p throws something it carries (see Attacks.throwables): what, from a
            menu beside it if there's more than one (V.throwChoice: see throwMenu), then
            where, in attack mode (V.throwingId), its range shown whether or not there's an
            enemy in it. With nothing to throw, it says so. */
        startThrow = p => {
            const items = p ? game.throwables(p) : [];
            cancelModes();
            if (items.length === 1) {
                throwWith(items[0]);
            } else if (items.length > 1) {
                V.throwChoice = true;
            } else {
                stopNav('throw-nothing');
            }
            draw();
        },
        throwWith = it => {
            V.throwChoice = false;
            V.attackMode = true;
            V.throwingId = it.id;
            draw();
        },
        
        /*  Pour: your piece p pours out what's in item id (a flask), from the Inventory
            dialog, on a cell it chooses on the board, its own or one next to it (V.pouringId:
            see GameView, and Items.pourTargets). It's selected, if it wasn't. */
        startPour = (p, id) => {
            cancelModes();
            game.selectedId = p.id;
            V.pouringId = id;
            draw();
        },
        
        /*  The menu of what the selected piece, p, can throw now (see Throw). */
        makeThrowMenu = p => new pkg.PieceMenu(gameView, {
            items:game.throwables(p).map(it => ({
                label:() => game.itemLabel(it),
                tip:() => i18n('tip-throw-item', game.itemName(it), it.count),
                enabled:() => game.throwables(p).includes(it),
                run:() => throwWith(it)
            })),
            onPick:() => {V.throwChoice = false;}
        }),
        
        /*  A menu of what piece p can do at choice ({x, y}: see Use): rouse the piece there,
            bandage it, pick the lock of the fixture there, harvest it, butcher a corpse
            there, or the actions it can do to the fixture there, each doing it (see
            Fixtures.useActions and playerUse). */
        makeActionMenu = (p, {x, y}) => {
            const f = game.fixtureAt(x, y),
                kind = f ? game.fixtureType(f) : null,
                {SkillUses} = pkg,
                // (On a piece: see Fixtures.useActions)
                rouse = name => name === 'rouse',
                bandage = name => name === 'bandage',
                // (Skills' uses: see SkillUses.js)
                skilled = name => name === 'pick-lock' || name === 'harvest',
                corpse = name => name.startsWith(SkillUses.BUTCHER) ?
                    game.groundAt(x, y)?.inventory.items
                        .find(it => it.id === Number(name.slice(SkillUses.BUTCHER.length))) : null,
                // (A switchable teleporter's: see Fixtures.useActions)
                switching = name => name.startsWith('teleporter-'),
                who = () => logName(game.whoOf(game.pieceAt(x, y) ?? p), false),
                skillTip = name => name === 'pick-lock' ?
                    i18n('tip-pick-lock', kind.name, game.checkChance(p, SkillUses.SKILL_LOCKPICKING, f.lockDifficulty ?? 0),
                        Math.round(game.lockPickBreak(p))) :
                    i18n('tip-harvest', kind.name, game.checkChance(p, SkillUses.SKILL_HARVESTING, kind.harvest.difficulty)),
                butcherTip = it => i18n('tip-butcher', game.itemName(it), game.checkChance(p, SkillUses.SKILL_BUTCHERING,
                    pkg.species.get(it.remainsOf.species).butchered.difficulty));
            return new pkg.PieceMenu(gameView, {
                items:game.useActions(p, x, y).map(name => ({
                    label:() => rouse(name) ? i18n('btn-rouse') : bandage(name) ? i18n('btn-bandage') :
                        skilled(name) ? i18n('btn-' + name) : corpse(name) ? i18n('btn-butcher', game.itemName(corpse(name))) :
                        switching(name) ? i18n('btn-' + name) : kind.actions[name].label,
                    tip:() => rouse(name) ? i18n('tip-rouse', game.pieceAt(x, y)?.name ?? '') :
                        bandage(name) ? i18n('tip-bandage', who(), Math.round(10 * game.firstAidHeal(p)) / 10,
                            game.checkChance(p, SkillUses.SKILL_FIRST_AID, game.gameMap.rules.firstAidDifficulty)) :
                        skilled(name) ? skillTip(name) : corpse(name) ? butcherTip(corpse(name)) :
                        switching(name) ? i18n('tip-' + name) :
                        i18n('tip-use-action', kind.actions[name].label, kind.name),
                    enabled:() => game.useActions(p, x, y).includes(name),
                    run:() => {
                        if (game.playerUse(p, x, y, name)) gameView.afterTurn();
                        draw();
                    }
                })),
                onPick:() => {V.useChoice = null;}
            });
        },
        
        // Keys for the menu's items, which act on the selected piece.
        MENU_KEYS = {
            p:'place', v:'swap', j:'jump', l:'attach', b:'detach', f:'attack', u:'use', r:'rally', R:'rest', S:'sleep',
            h:'sheet',
            i:'inventory', g:'goto', o:'explore', N:'snake', T:'tree', t:'throw'
        },
        
        // The menu's items a piece sleeping has (see menuItems).
        SLEEPING_ITEMS = new Set(['sheet', 'inventory']),
        
        // The side of the board each move key goes to, for W and X (see stepUpDown).
        SIDE_OF_KEY = {q:0, z:0, Numpad7:0, Numpad1:0, e:1, c:1, Numpad9:1, Numpad3:1},
        
        /*  Your piece p steps (or attacks) into (x, y), in mode (see Game.playerAct); or, into
            a container in the way (a chest), opens it, if it's shut, and its inventory (see
            Fixtures.containerStep). Returns whether it did anything. */
        stepInto = (p, x, y, mode) => {
            const box = game.containerStep(p, x, y);
            if (box) openInventory(p);
            return box ?? game.playerAct(p, x, y, mode);
        },
        
        // Moves (or attacks with) the selected piece by d, [dx, dy]. Returns whether it did.
        stepSelected = d => {
            const sel = game.getSelected();
            let retval = false;
            if (sel && stepInto(sel, ...game.step(sel.x, sel.y, d[0], d[1]))) {
                gameView.afterTurn();
                retval = true;
            }
            return retval;
        },
        
        /*  W and X: up or down, going to the left (Q or Z) and right (E or C) in turn so
            the swarm heads straight up or down, or to the other side if the next one is
            blocked. Each step, from these keys or the others, makes the other side next, so
            W then X comes back to where it started. */
        stepUpDown = up => {
            const sel = game.getSelected(),
                dirs = up ? [[0, -1], [1, -1]] : [[-1, 1], [0, 1]],
                legal = sel ? game.legalMoves(sel) : [],
                side = [upDownSide, 1 - upDownSide].find(s => legal.some(m => m.dx === dirs[s][0] && m.dy === dirs[s][1]));
            if (side !== undefined && stepSelected(dirs[side])) upDownSide = 1 - side;
        },
        
        cancelModes = () => {
            V.placeMode = false;
            V.attachMode = false;
            V.swapMode = false;
            V.jumpMode = false;
            V.attackMode = false;
            V.throwingId = null;
            V.pouringId = null;
            V.useMode = false;
            V.useChoice = null;
            V.throwChoice = false;
            V.gotoMode = false;
            V.menuOpen = false;
            draw();
        },
        
        // Centers the board on the core, or on the start cell if the core is gone (not
        // following it: see View.follow). Animated unless animate is false.
        centerOn = (animate = true) => {
            V.follow(false);
            const p = game.getPlayerCore() ?? (([x, y]) => ({x, y}))(game.gameMap.origin);
            V.panTo(...pkg.hex.center(p.x, p.y), animate !== false);
            // (Your core's side of any level bridges, for now: see View.reframe)
            V.framedOn(game.getPlayerCore());
        },
        
        // Centers the board on the selected piece (or your core) and keeps it there, as it
        // moves or you Tab to another, till a drag, or a click on the board that picks
        // another piece of yours or does nothing (see View.follow and GameView.handleClick);
        // with no piece of yours, on the start cell. (S.)
        follow = () => {
            if (!(game.getSelected() ?? game.getPlayerCore())) {
                centerOn();
                return;
            }
            V.follow(true);
            draw();
        },
        
        // The Center button: following the selected piece (see follow), or not.
        toggleFollow = () => {
            if (V.following()) {
                V.follow(false);
                draw();
            } else {
                follow();
            }
        },
        
        INFO_WIDTH = 300,
        
        // Between the parts of a line of the status (breaking, where ICON_SEPARATOR doesn't)
        STATUS_SEPARATOR = ' · ',
        
        // The status's lines, those of parts that aren't empty: what's pointed at, what it's
        // like, its state, the odds against it, the floor, what's on the ground...
        statusLines = (...parts) => parts.filter(Boolean).join('\n'),
        
        // How wide the status gets before a long line wraps, in px
        STATUS_WIDTH = 520,
        
        // The pointer says how much room there is above a cell's ground below this, in
        // meters (see Terrain.headroomAt): what an ogre needs
        HEADROOM_SHOWN = 3,
        
        // What lies on cell (x, y) (see Terrain.mixAt), in words, each how deep: its fluids,
        // as the liquid they make if a liquid name other than the catch-all's ("*") fits
        // (see Liquids.js), else each, then each loose material, the most first ("40 cm of
        // water, 3 cm of gravel"); '' if nothing does.
        lyingText = (x, y) => {
            const perMm = pkg.TERRAIN_CELL_AREA * 1000,
                depth = (ml, id) => i18n('status-mix', formatDepth(ml / perMm), pkg.items.get(id)?.name ?? id),
                parts = Object.entries(game.mixAt(x, y) ?? {}).filter(([, ml]) => ml > 0).sort((a, b) => b[1] - a[1]),
                isLoose = ([part]) => !!pkg.items.get(part)?.loose,
                fluids = parts.filter(p => !isLoose(p)),
                all = fluids.reduce((n, [, ml]) => n + ml, 0),
                shares = Object.fromEntries(fluids.map(([f, ml]) => [f, ml / all])),
                named = all > 0 ? pkg.liquids.nameFor(shares) : null;
            return [
                ...named && named.when !== '*' ? [i18n('status-mix', formatDepth(all / perMm), named.name)] :
                    fluids.map(([f, ml]) => depth(ml, f)),
                ...parts.filter(isLoose).map(([part, ml]) => depth(ml, part))
            ].join(', ');
        },
        
        // Each objective's mark, by its kind and status (see objectiveLine)
        OBJECTIVE_MARKS = {
            goal:{met:ICON_CHECKED, unmet:ICON_OPEN, failed:ICON_UNCHECKED},
            penalty:{avoided:ICON_OPEN, incurred:ICON_ALERT, failed:ICON_UNCHECKED}
        },
        
        /*  A goal or penalty as a line of the info panel, with its state: [text, color].
            Good is a goal met or a penalty avoided; bad and locked can't be put right. */
        objectiveLine = (o, state) => {
            const good = pkg.goals.isGood(o, state),
                status = o.kind === 'goal' ? (good ? 'met' : state.locked ? 'failed' : 'unmet') : (good ? 'avoided' : state.locked ? 'failed' : 'incurred');
            let text = o.kind === 'goal' ? o.name : i18n('objective-penalty', o.name);
            if (!o.required) text = i18n('objective-optional', text);
            if (state.locked) text = i18n('objective-locked', text);
            return [
                OBJECTIVE_MARKS[o.kind][status] + ' ' + text,
                good ? colorText : state.locked || o.kind === 'penalty' ? colorError : colorTextMuted
            ];
        },
        
        HUD_LABEL_WIDTH = 64,  // a line's label, right aligned
        HUD_GAP = 6,           // between its label and what's after it, and a bar and its value
        HUD_BAR_WIDTH = 120,
        HUD_BAR_HEIGHT = 6,
        HUD_VALUE_X = HUD_LABEL_WIDTH + HUD_GAP, // where a line's value starts (a bar, on a bar's line)
        
        /*  A line of the info panel: its label, right aligned (so the labels line up at
            their right), and after it its value, left aligned (so the values line up at
            their left), in valueColor. */
        HudLine = new JSClass('HudLine', View, {
            initNode: function(parent, attrs) {
                const self = this,
                    {label, valueColor = colorText} = attrs;
                delete attrs.label;
                delete attrs.valueColor;
                attrs.width = INFO_WIDTH;
                attrs.height = 16;
                
                self.callSuper(parent, attrs);
                
                new PlainText(self, {
                    y:2, width:HUD_LABEL_WIDTH, text:label, textAlign:'right',
                    fontSize:fontSizeMedium, textColor:colorTextMuted, whiteSpace:'nowrap'
                });
                self._value = self.makeValue(valueColor);
            },
            
            /** @private Its value's text, at x. */
            makeValue: function(textColor, x = HUD_VALUE_X) {
                return new PlainText(this, {
                    x, width:this.width - x, fontSize:fontSizeMedium, fontFamily:fontFamilyMono, textColor, whiteSpace:'nowrap'
                });
            },
            
            // (Only if it's changed: setting the text costs a layout, and it's asked each
            // frame: see InfoPanel.update)
            update: function(text) {setText(this._value, text);}
        }),
        
        /*  A line of the info panel for one of the selected piece's numbers: its label, a
            bar (in color: a CSS variable) filled as far as it is from 0 to its max, and its
            value ("12/15"). The bar can have marks: a dash at each whole point (AP), or
            where a need's lower and upper are. */
        HudBar = new JSClass('HudBar', HudLine, {
            initNode: function(parent, attrs) {
                const self = this,
                    {color} = attrs;
                delete attrs.color;
                
                self.callSuper(parent, attrs);
                
                self._track = new View(self, {
                    x:HUD_VALUE_X, y:3 + (self.height - HUD_BAR_HEIGHT) / 2, width:HUD_BAR_WIDTH, height:HUD_BAR_HEIGHT,
                    bgColor:'var(--grid)', roundedCorners:2
                });
                // (What its max is short of its base max, in a dimmer shade of its color, and
                // what it's over it, in a brighter one: see show)
                self._lost = new View(self._track, {
                    height:HUD_BAR_HEIGHT, roundedCorners:2,
                    bgColor:`color-mix(in srgb, var(${color}) 35%, var(--grid))`
                });
                self._extra = new View(self._track, {
                    height:HUD_BAR_HEIGHT, roundedCorners:2,
                    bgColor:`color-mix(in srgb, color-mix(in srgb, var(${color}) 55%, white) 35%, var(--grid))`
                });
                // (Past whole, in a lighter color: see show)
                self._partial = new View(self._track, {
                    height:HUD_BAR_HEIGHT, bgColor:`var(${color}-partial, transparent)`, roundedCorners:2
                });
                self._fill = new View(self._track, {height:HUD_BAR_HEIGHT, bgColor:`var(${color})`, roundedCorners:2});
                self._bright = new View(self._track, {
                    height:HUD_BAR_HEIGHT, bgColor:`color-mix(in srgb, var(${color}) 55%, white)`, roundedCorners:2
                });
                self._marks = [];
            },
            
            makeValue: function(textColor) {return this.callSuper(textColor, HUD_VALUE_X + HUD_BAR_WIDTH + HUD_GAP);},
            
            /*  Shows value of max (as text: shown, in textColor, if given), with marks at the
                fractions marks (of the bar's width: of max, or of baseMax if that's more).
                Given whole, the bar's color goes only to that, and from there to value in its
                lighter color (its color's CSS variable with "-partial": AP's part of a
                point). Given baseMax (a vital's: see NumericStat.js) other than max (its
                effective max), the bar is as long as the more of them: what max is short of
                baseMax shows in a dimmer shade of its color, and what it's over it in a
                brighter one (filled as far as value goes, and fainter past that). */
            show: function(value, max, text, marks = [], {whole = value, textColor = colorText, baseMax = max} = {}) {
                const self = this,
                    // (Nothing to do if it's as it was: it's asked each frame, see InfoPanel)
                    shown = [value, max, text, whole, textColor, baseMax, ...marks].join('|');
                if (!self.visible) self.setVisible(true);
                if (shown === self._shown) return;
                self._shown = shown;
                const track = self._track,
                    scale = Math.max(max, baseMax),
                    pos = v => track.width * clamp(scale > 0 ? v / scale : 0, 0, 1),
                    // (A part narrower than the bar is tall is no taller than it's wide, in
                    // the middle, so its rounded corners still make it round: a dot, not a
                    // sliver.)
                    span = (view, from, to) => {
                        const width = Math.max(0, pos(to) - pos(from)),
                            height = Math.min(width, HUD_BAR_HEIGHT);
                        view.setX(pos(from));
                        view.setWidth(width);
                        view.setHeight(height);
                        view.setY((HUD_BAR_HEIGHT - height) / 2);
                    };
                span(self._lost, max, Math.max(max, baseMax));
                span(self._extra, baseMax, Math.max(max, baseMax));
                span(self._bright, baseMax, Math.max(baseMax, value));
                span(self._partial, 0, value);
                span(self._fill, 0, Math.min(whole, value, baseMax));
                self._value.setText(text);
                self._value.setTextColor(textColor);
                while (self._marks.length < marks.length) {
                    self._marks.push(new View(track, {width:1, height:HUD_BAR_HEIGHT, bgColor:'var(--bg)'}));
                }
                self._marks.forEach((m, i) => {
                    m.setVisible(i < marks.length);
                    if (i < marks.length) m.setX(Math.round(track.width * marks[i]) - 0.5);
                });
            }
        }),
        
        /*  The stats that don't fit in the header: the map and its seed, the selected
            piece (its name and level, then bars for its AP, HP, thirst, hunger, fatigue, load
            and XP), and the map's goals and penalties with how each stands. */
        InfoPanel = new JSClass('InfoPanel', View, {
            initNode: function(parent, attrs) {
                const self = this;
                attrs.width ??= INFO_WIDTH;
                self.callSuper(parent, attrs);
                
                self.getIDS().pointerEvents = 'none'; // Let clicks go through to the map.
                
                self.selected = new HudLine(self, {label:i18n('info-selected'), valueColor:colorAccent});
                // (Colors as the bars by the pieces: see index.html.)
                self.bars = Object.fromEntries([
                    ['ap', '--ap-bar'], ['hp', '--hp-bar'], ...NEEDS.map(n => [n, `--${n}-bar`]),
                    ['encumbrance', '--encumbrance-bar'], ['xp', '--xp-bar']
                ].map(([key, color]) => [key, new HudBar(self, {label:i18n('info-bar-' + key), color})]));
                
                new View(self, {height:padding/2});
                
                self.mapInfo = new HudLine(self, {label:i18n('info-map')});
                
                new View(self, {height:padding/2});
                
                self.goalRows = [];
                
                new M.SpacedLayout(self, {axis:'y', inset:padding/2, spacing, outset:padding/2, collapseParent:true});
            },
            
            update: function() {
                const self = this,
                    sel = game.getSelected(),
                    bars = self.bars;
                // (The current map's name, and its seed: its own, or the game's, see Game.Maps in
                // play)
                const shownSeed = game.gameMap.seed ?? game.seed ?? i18n('info-none');
                self.mapInfo.update(game.gameMap.def ? i18n('info-map-value', game.gameMap.name, shownSeed) :
                    i18n('info-none'));
                // (Each bar not shown now hidden: see HudBar.show)
                const showing = new Set(),
                    show = (bar, ...args) => {
                        showing.add(bar);
                        bar.show(...args);
                    };
                if (sel) {
                    // (Your core by its name; another piece by its own, if it has one, or as linked or not.)
                    const name = sel.id === game.playerCoreId || sel.name ? logName(game.whoOf(sel), true) :
                        i18n(sel.parentId ? 'info-linked' : 'info-detached');
                    self.selected.update(i18n('info-selected-value', name, sel.level));
                    // AP, with a dash at each whole point
                    const pool = game.apMax(sel),
                        dashes = [];
                    for (let k = AP_UNIT; k < pool; k += AP_UNIT) dashes.push(k / pool);
                    show(bars.ap,
                        sel.ap, pool, formatAp(sel.ap) + '/' + formatAp(pool), dashes, {whole:Math.floor(sel.ap / AP_UNIT) * AP_UNIT}
                    );
                    const hp = sel.vitals.hp;
                    show(bars.hp, hp.value, hp.effectiveMax, game.hpShown(sel) + '/' + game.maxHpShown(sel), [], {
                        baseMax:hp.baseMax
                    });
                    // Each need, with marks at its lower and upper (see Needs.js)
                    for (const n of NEEDS) {
                        const v = game.needValue(sel, n);
                        if (v != null) {
                            const {lower, upper, max, baseMax} = game.needBounds(sel, n),
                                scale = Math.max(max, baseMax);
                            // Its value green while it does the piece good, red while it does it harm
                            const effect = ['Recovery', 'Hp', 'Stats'].reduce((t, what) => t + game.needEffect(sel, n, what), 0),
                                text = Math.floor(v / VITAL_UNIT) + '/' + Math.floor(max / VITAL_UNIT);
                            show(bars[n], v, max, text, [lower / scale, upper / scale], {
                                textColor:effect > 0 ? colorSuccess : effect < 0 ? colorError : colorText, baseMax
                            });
                        }
                    }
                    // What it carries, of the most it can (see Items.js: encumbrance)
                    const load = encumbranceShown(sel);
                    if (load) {
                        show(bars.encumbrance, load.value, load.max, load.text, load.marks, {textColor:load.textColor});
                    }
                    const toLevel = game.xpRule('xpToLevel', sel);
                    show(bars.xp, sel.xp, toLevel, formatXp(sel.xp) + '/' + formatXp(toLevel));
                } else {
                    self.selected.update(i18n('info-none'));
                }
                for (const bar of Object.values(bars)) if (!showing.has(bar) && bar.visible) bar.setVisible(false);
                
                // For each of the map's objectives (the selected piece's map's), its name and
                // state, then in small text its description and progress; then, if the
                // preference says (hc.cfg.OTHER_MAPS_GOALS), those of the other maps in play,
                // each after its map's name, muted (see Game.Maps in play). Made again when
                // the maps change.
                const maps = [game.gameMap,
                        ...pkg.cfg.OTHER_MAPS_GOALS ? [...game.maps.values()].filter(m => m !== game.gameMap) : []],
                    entries = maps.flatMap(m => (m.def?.objectives ?? [])
                        .map((o, i) => ({m, o, state:m.objectives[i]}))),
                    list = entries.map(e => e.o),
                    rowsKey = maps.map(m => m.id + ':' + (m.def?.objectives?.length ?? 0)).join(';');
                if (self._rowsFor !== rowsKey) {
                    self._rowsFor = rowsKey;
                    for (const r of self.goalRows) {
                        r.name.destroy();
                        r.description.destroy();
                        r.progress.destroy();
                    }
                    const textAttrs = {x:HUD_VALUE_X, width:INFO_WIDTH - HUD_VALUE_X};
                    self.goalRows = list.map(o => ({
                        name:new PlainText(self, {...textAttrs, fontSize:fontSizeMedium, whiteSpace:'nowrap'}),
                        description:new PlainText(self, {
                            ...textAttrs, x:HUD_VALUE_X, width:INFO_WIDTH - HUD_VALUE_X, text:o.description, visible:!!o.description,
                            fontSize:fontSizeSmall, textColor:colorTextMuted, whiteSpace:'normal'
                        }),
                        progress:new PlainText(self, {
                            ...textAttrs, x:HUD_VALUE_X, width:INFO_WIDTH - HUD_VALUE_X, visible:!!o.progress,
                            fontSize:fontSizeSmall, fontFamily:fontFamilyMono, textColor:colorText, whiteSpace:'nowrap'
                        })
                    }));
                }
                entries.forEach(({m, o, state}, i) => {
                    const [text, color] = objectiveLine(o, state),
                        here = m === game.gameMap,
                        row = self.goalRows[i];
                    setText(row.name, here ? text : i18n('info-goal-elsewhere', m.name ?? '', text));
                    setTextColor(row.name, here ? color : colorTextMuted);
                    setText(row.progress, state.progress);
                    setTextColor(row.progress, here ? colorText : colorTextMuted);
                });
            }
        });
    
    /*  What gets stored into hc.app. This is myt root view with a header bar across the 
        top and the game below it. Handles the keyboard, the dialogs and setting changes. */
    pkg.App = new JSClass('App', View, {
        include: [M.RootView, M.SizeToWindow],
        
        
        // Life Cycle //////////////////////////////////////////////////////////
        initNode: function(parent, attrs) {
            appView = pkg.app = this;
            
            attrs.minWidth = 360;
            attrs.minHeight = 560;
            
            appView.callSuper(parent, attrs);
            
            // For tests and the console.
            appView.game = game;
            
            gameView = appView.gameView = new pkg.GameView(appView, {
                percentOfParentWidth:100, percentOfParentHeight:100
            }, [M.SizeToParent]);
            appView.buildHdrView(new WideView(appView, {bgColor:colorHeaderBg, height:HEADER_HEIGHT, pointerEvents:'none'}));
            appView.buildFtrView(new WideView(appView, {bgColor:colorHeaderBg, height:FOOTER_HEIGHT, pointerEvents:'none', valign:'bottom'}));
            
            const hudY = HEADER_HEIGHT + padding;
            infoPanel = new InfoPanel(appView, {x:padding, y:hudY});
            
            // The combat log: its last lines, newest at the bottom, over the board's bottom
            // left; clicks go through it. Shown unless the combatLog preference is off.
            logTxt = new PaddedPlainText(appView, {
                x:padding, valign:'bottom', valignOffset:FOOTER_HEIGHT + padding, width:LOG_WIDTH,
                padding:padding/2, visible:false,
                textColor:colorText, fontSize:fontSizeSmall, fontFamily:fontFamilyMono, whiteSpace:'pre-wrap'
            }, [{
                update: function() {
                    const log = game.combatLog,
                        last = log[log.length - 1],
                        shown = pkg.cfg.COMBAT_LOG && !!last;
                    if (shown && (this._last !== last || this._count !== log.length)) {
                        this._last = last;
                        this._count = log.length;
                        this.setText(log.slice(-LOG_LINES).map(logLine).join('\n'));
                        this.sizeViewToDom();
                    }
                    this.setVisible(shown);
                }
            }]);
            logTxt.getIDS().pointerEvents = 'none';
            pieceMenu = new pkg.PieceMenu(gameView, {items:menuItems(), onPick:() => {V.menuOpen = false;}});
            autoPilot = pkg.AutoPilot({endTurn, cancelModes, afterTurn:() => gameView.afterTurn()});
            inventory = pkg.InventoryControl({
                appView, logName, openSheet, endTurn, encumbranceShown, startPour, afterTurn:() => gameView.afterTurn()
            });
            
            // (A line each for what it is, what it's like, and so on, a long one wrapped:
            // see statusLines; each line right aligned, as the status is, in the HUD's
            // labels' grey)
            statusTxt = new PaddedPlainText(appView, {
                y:hudY, align:'right', alignOffset:padding,
                padding, visible:false,
                textColor:colorTextMuted, fontSize:fontSizeMedium, whiteSpace:'pre-line', textAlign:'right'
            }, [{
                /*  Updates the overlays, once per frame. */
                update: function() {
                    // (What your pieces doing things by themselves have to say: see AutoPilot.js)
                    const auto = autoPilot.status();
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
                                thing ? game.thingHitChance(sel, t.target, t.solid, attack) : game.hitChance(sel, t.target, {attack}),
                                formatRange(thing ? game.damageAgainstThing(sel, t) : game.damageAgainst(sel, t.target, attack)),
                                attack.dist);
                    } else if (V.useMode) {
                        status = i18n('status-use');
                    } else if (V.pouringId !== null) {
                        // (What it's pouring out, by name: "flask")
                        const sel = game.getSelected(), it = sel ? game.reachItem(sel, V.pouringId)?.item : null;
                        status = i18n('status-pour', game.itemName(it ?? {kind:''}));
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
                            tile = game.terrainAt(V.hover.x, V.hover.y),
                            solid = game.solidOf(tile) ?? null,
                            fixture = game.fixtureAt(V.hover.x, V.hover.y),
                            other = fixture ? game.fixtureType(fixture) : game.isHoleRecord(tile) ? game.surfaceOf(tile) : null,
                            known = !game.cellsInSight() || game.gameMap.seenCells.has(game.key(V.hover.x, V.hover.y));
                        if (enemy && (!game.cellsInSight() || game.cellsInSight().has(game.key(V.hover.x, V.hover.y)))) {
                            // With one of your pieces selected, then how it and the enemy
                            // would do against each other.
                            status = statusLines(enemy.name, enemy.description, formatEffects(at));
                            if (sel?.owner === 'player') {
                                status = statusLines(status, i18n('status-odds', game.hitChance(sel, at),
                                    formatRange(game.damageAgainst(sel, at)), game.hitChance(at, sel),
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
                            // Open ground's surface (its own, or its map's base surface; a
                            // column's solid, by name: see Terrain.columnOf): what
                            // it is and, if it isn't 1, what a step onto it costs (after any
                            // fixture on it; from the selected piece, next to it, with the
                            // climb: see Terrain.stepCost, and for a climb, the chance of
                            // making it: SkillUses.climbChance), how high it is (and the room
                            // above it, if that's low: Terrain.headroomAt), and what lies on
                            // it.
                            const floor = game.isWallRecord(tile) || game.isHoleRecord(tile) ? null :
                                game.surfaceAt(V.hover.x, V.hover.y);
                            if (floor) {
                                // (Times a fixture's you know of, if it isn't in the way.)
                                const {x:hx, y:hy} = V.hover,
                                    rise = sel && game.adjacent(sel, V.hover) ? game.riseOf(sel.x, sel.y, hx, hy) : 0,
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
                        }
                    }
                    if (this.text !== status) {
                        // (Sized to its longest line, up to STATUS_WIDTH, wherever it was)
                        const style = this.getIDS();
                        style.width = 'max-content';
                        style.maxWidth = STATUS_WIDTH + 'px';
                        this.setText(status);
                        this.sizeViewToDom();
                    }
                    this.setVisible(!!status);
                }
            }]);
            
            // Capture phase: myt's global key handling stops keydown from bubbling.
            window.addEventListener('keydown', appView._keyDown.bind(appView), true);
            // The canvas is sized when it changes size, once it's laid out: a window resize
            // comes before the layout (so it would get the size before, and the canvas would
            // show stretched), and the canvas can change size without one. A window resize
            // still catches a change of pixel ratio alone (as moving to another screen).
            new ResizeObserver(V.resize).observe(V.canvas);
            window.addEventListener('resize', () => {
                if ((window.devicePixelRatio || 1) !== V.dpr) V.resize();
            });
            
            game.reset(); // With the stored settings, now they're in effect.
            
            // Once the data has loaded (it has the materials and solids a game needs), carry on 
            // with the saved game, if there is one, or else show the default map's brief. ready 
            // is true once either is done. Help follows on a first visit.
            const whenReady = () => {
                appView.ready = true;
                if (!hasSeenHelp()) appView.openHelp();
            };
            appView.ready = false;
            persistenceMgr = new pkg.PersistenceManager(game);
            maps.loadIndex(index => {
                if (persistenceMgr.hasSave()) {
                    appView.loadSave();
                    whenReady();
                } else if (index && quickStart()) {
                    maps.loadMap(index.defaultMap, gameMap => {
                        if (gameMap) appView.startMap(gameMap, mapSeed(gameMap), lastCharacter());
                        whenReady();
                    });
                } else if (index) {
                    appView.briefMap(index.defaultMap, whenReady);
                } else {
                    whenReady();
                }
            });
            updateLastSaved();
            
            V.resize();
            centerOn(false);
        },
        
        
        // Methods /////////////////////////////////////////////////////////////
        centerOn,
        
        buildHdrView: hdrView => {
            hdrView.setTextColor(colorHeaderText);
            
            new PlainText(hdrView, {text:i18n('game-title'), fontSize:fontSizeVeryLarge, fontWeight:'bold', fontFamily:fontFamilyMono});
            
            new Spacer(hdrView);
            
            const statAttrs = {textColor:colorHeaderText, valueTextColor:colorBtn};
            turnView = new LabeledValue(hdrView, {label:i18n('lbl-turn'), ...statAttrs});
            goldView = new LabeledValue(hdrView, {label:i18n('lbl-gold'), tooltip:i18n('tip-gold'), ...statAttrs});
            
            new Spacer(hdrView);
            
            saveBtn = new IconBtn(hdrView, {icon:'save', label:i18n('lbl-save')}, [{
                doActivated:appView.confirmSave
            }]);
            exportBtn = new IconBtn(hdrView, {icon:'download', label:i18n('lbl-export'), tooltip:i18n('tip-export')}, [{
                doActivated: () => {
                    if (game.canSave()) {
                        persistenceMgr.export();
                        updateLastSaved();
                    }
                }
            }]);
            new IconBtn(hdrView, {icon:'upload', label:i18n('lbl-import'), tooltip:i18n('tip-import')}, [{
                doActivated:appView.confirmImport
            }]);
            new IconBtn(hdrView, {icon:'map', label:i18n('lbl-maps'), tooltip:i18n('tip-maps')}, [{
                doActivated:appView.openMaps
            }]);
            new IconBtn(hdrView, {icon:'rotate-ccw', label:i18n('lbl-new-game'), tooltip:i18n('tip-new-game')}, [{
                doActivated:appView.briefNewGame
            }]);
            
            new PlainText(hdrView, {text:ICON_SEPARATOR});
            
            new IconBtn(hdrView, {icon:'settings', label:i18n('tip-settings'), tooltip:i18n('tip-settings')}, [{
                doActivated:appView.openSettings
            }]);
            new IconBtn(hdrView, {icon:'circle-help', label:i18n('lbl-help'), tooltip:i18n('tip-help')}, [{
                doActivated:appView.openHelp
            }]);
            
            new PlainText(hdrView, {text:ICON_SEPARATOR});
            
            // GitHub's mark, linking to the project in a new tab.
            new IconBtn(hdrView, {iconUrl:GITHUB_MARK_URL, iconSize:20, label:i18n('tip-github'), tooltip:i18n('tip-github')}, [{
                doActivated: () => {window.open(GITHUB_URL, '_blank', 'noopener');}
            }]);
            
            new ResizeLayout(hdrView, {inset:padding, spacing:spacing, outset:padding});
            new ConstantLayout(hdrView, {targetAttrName:'valign', targetValue:'middle'});
            new ConstantLayout(hdrView, {targetAttrName:'pointerEvents', targetValue:'auto'});
        },
        
        buildFtrView: ftrView => {
            ftrView.setTextColor(colorHeaderText);
            
            new Spacer(ftrView);
            
            endTurnBtn = new Btn(ftrView, {buttonType:'solid', text:i18n('btn-end-turn'), fontSize:fontSizeMedium, tooltip:i18n('tip-end-turn')}, [{
                doActivated:endTurn
            }]);
            
            // (On while the camera's following the selected piece: see update)
            centerBtn = new ToggleIconBtn(ftrView, {
                icon:'locate-fixed', label:i18n('lbl-center'), tooltip:i18n('tip-center')
            }, [{doActivated:toggleFollow}]);
            // (On while the combat log shows: see update)
            logBtn = new ToggleIconBtn(ftrView, {
                icon:'scroll-text', label:i18n('lbl-log'), tooltip:i18n('tip-log')
            }, [{doActivated:toggleLog}]);
            
            new Spacer(ftrView);
            
            new ResizeLayout(ftrView, {inset:padding, spacing:spacing, outset:padding});
            new ConstantLayout(ftrView, {targetAttrName:'valign', targetValue:'middle'});
            new ConstantLayout(ftrView, {targetAttrName:'pointerEvents', targetValue:'auto'});
        },
        
        /*  Called once per frame, as the board is drawn: updates the header and overlays,
            and offers a new game once the core is destroyed. */
        update: () => {
            turnView.update(game.turn);
            goldView.update(game.goldHeld());
            const gameOver = game.over;
            
            endTurnBtn.setDisabled(gameOver);
            centerBtn.setOn(V.following());
            logBtn.setOn(pkg.cfg.COMBAT_LOG);
            // (Not till the saveLockout rule's turns have gone by since the last save: see
            // Game.canSave.)
            const canSave = game.canSave();
            saveBtn.setDisabled(!canSave);
            exportBtn.setDisabled(!canSave);
            if (game.turn !== lastTurnShown) {
                lastTurnShown = game.turn;
                updateLastSaved();
            }
            
            // The selected piece's menu, beside it while it's open.
            const sel = game.getSelected();
            if (V.menuOpen && (!sel || gameOver)) V.menuOpen = false;
            pieceMenu.setVisible(V.menuOpen);
            if (V.menuOpen) {
                pieceMenu.refresh();
                pieceMenu.placeNear(...V.shownAt(sel.x, sel.y), V.cam.size);
            }
            // What to do to a fixture, beside it, while that's being chosen (see Use): a menu
            // made for each choice, of the actions the selected piece can do to it then.
            if (V.useChoice && (!sel || gameOver)) V.useChoice = null;
            if (actionMenu && actionMenu.choice !== V.useChoice) {
                actionMenu.destroy();
                actionMenu = null;
            }
            if (V.useChoice && !actionMenu) {
                actionMenu = makeActionMenu(sel, V.useChoice);
                actionMenu.choice = V.useChoice;
            }
            if (actionMenu) {
                actionMenu.refresh();
                actionMenu.placeNear(...V.shownAt(V.useChoice.x, V.useChoice.y), V.cam.size);
                actionMenu.setVisible(true);
            }
            // What to throw, beside the selected piece, while that's being chosen (see Throw)
            if (V.throwChoice && (!sel || gameOver)) V.throwChoice = false;
            if (throwMenu && !V.throwChoice) {
                throwMenu.destroy();
                throwMenu = null;
            }
            if (V.throwChoice && !throwMenu) throwMenu = makeThrowMenu(sel);
            if (throwMenu) {
                throwMenu.refresh();
                throwMenu.placeNear(...V.shownAt(sel.x, sel.y), V.cam.size);
                throwMenu.setVisible(true);
            }
            // Throwing what's run out (the last of it gone): attack mode ends
            if (V.attackMode && V.throwingId !== null && !V.throwing()) {
                V.attackMode = false;
                V.throwingId = null;
            }
            
            
            infoPanel.update();
            logTxt.update();
            statusTxt.update();
            
            if (game.over && !gameOverShown) {
                gameOverShown = true;
                // Use a timeout to give any animations or other gameplay effects a chance to
                // finish (the enemies' moves may still be playing). It's a more appealing UX
                // this way.
                setTimeout(() => {
                    if (game.outcome === 'won') {
                        openConfirmMsgDialog(
                            i18n('dlg-won-title'),
                            i18n('dlg-won-msg', game.gameMap.name, game.turn, game.goldFound),
                            () => {appView.briefNewGame();},
                            () => {appView.openMaps();},
                            i18n('btn-play-again'), i18n('btn-maps')
                        );
                    } else {
                        // Lost, to the core being destroyed or to a goal or penalty. With a
                        // save, closing loads it instead.
                        const hasSave = persistenceMgr.hasSave(),
                            by = game.getMapObjectives()[game.lostBy];
                        openConfirmMsgDialog(
                            i18n(by ? 'dlg-lost-title' : 'dlg-game-over-title'),
                            by ? i18n('dlg-lost-' + by.kind + '-msg', by.name, game.goldFound, game.turn) : i18n('dlg-game-over-msg', game.goldFound, game.turn),
                            () => {appView.briefNewGame();},
                            hasSave ? () => {appView.loadSave();} : null,
                            i18n('btn-play-again'), hasSave ? i18n('btn-load-save') : I18N_CLOSE_BTN
                        );
                    }
                }, 500 + Math.max(0, game.animationEnd() - performance.now()));
            }
        },
        
        /*  A key or a click: stops the selected piece going somewhere by itself, if it is,
            and returns true if so (the key or click does nothing else). Clears why it last
            stopped either way. */
        interrupt: click => autoPilot.interrupt(click),
        
        /*  Go to: the selected piece sets off for cell c. */
        goTo: c => {startNav('goto', [c.x, c.y]);},
        
        stepInto: (p, x, y, mode) => stepInto(p, x, y, mode),
        
        newGame: () => {
            stopNav('');
            gameOverShown = false;
            V.placeMode = false;
            V.attachMode = false;
            V.swapMode = false;
            V.jumpMode = false;
            V.attackMode = false;
            V.throwingId = null;
            V.pouringId = null;
            V.useMode = false;
            V.useChoice = null;
            V.throwChoice = false;
            V.gotoMode = false;
            V.menuOpen = false;
            game.reset();
            centerOn(false);
        },
        
        /*  Replaces this game with the saved one. If the save can't be used, it's cleared,
            this game carries on, a dialog says why, and then the maps are shown to choose
            one to play instead. */
        loadSave: () => {
            const problem = persistenceMgr.restore();
            if (problem) {
                openAckMsgDialog(i18n('dlg-restore-failed-title'), i18n('dlg-restore-failed-msg', problem));
                updateLastSaved();
                openWhenClear(appView.openMaps);
                return;
            }
            afterLoad();
        },
        
        /*  Asks first, since it replaces the game and the save, then asks for a save file. */
        confirmImport: () => {
            openConfirmMsgDialog(i18n('dlg-import-title'), i18n('dlg-import-msg'), () => {
                hiddenSaveFileImporter ??= new M.HiddenJSONImporter(appView, null, [{
                    processJSON: json => {
                        const problem = persistenceMgr.importRecord(json);
                        updateLastSaved();
                        if (problem) {
                            openAckMsgDialog(i18n('dlg-import-failed-title'), i18n('dlg-import-failed-msg', problem));
                        } else {
                            afterLoad();
                            openAckMsgDialog(i18n('dlg-import-succeeded-title'), i18n('dlg-import-succeeded-msg'));
                        }
                    },
                    handleJSONParsingError: function(err) {
                        this.callSuper(err);
                        openAckMsgDialog(i18n('dlg-import-failed-title'), i18n('dlg-import-not-save-msg'));
                    }
                }]);
                hiddenSaveFileImporter.promptForFile();
            });
        },
        
        /*  Asks first, since it replaces any existing save. */
        confirmSave: () => {
            if (!game.canSave()) return;
            openConfirmMsgDialog(i18n('dlg-save-title'), i18n('dlg-save-msg'), () => {
                const saved = persistenceMgr.save();
                updateLastSaved();
                openAckMsgDialog(
                    i18n(saved ? 'dlg-save-succeeded-title' : 'dlg-save-failed-title'),
                    i18n(saved ? 'dlg-save-succeeded-msg' : 'dlg-save-failed-msg')
                );
            });
        },
        
        /*  Loads a map and shows its brief. Start goes on to create your character (see
            createCharacter), then begins a new game in it (with its rules and components)
            with the seed shown and that character; Cancel leaves the game as it is. If the map
            can't be loaded, a dialog says so and the game carries on. callback, if given,
            is called once it's done, whichever way. */
        briefMap: (id, callback) => {
            maps.loadMap(id, gameMap => {
                if (!gameMap) {
                    openAckMsgDialog(i18n('dlg-map-failed-title'), i18n('dlg-map-failed-msg', id));
                    callback?.();
                    return;
                }
                openWhenClear(() => {
                    mapBrief ??= new pkg.MapBrief(appView);
                    mapBrief.show(gameMap, {
                        seed:mapSeed(gameMap),
                        underway:!game.over && game.turn > 1,
                        // Then your character (Cancel there goes back to the brief).
                        onStart: seed => {
                            createCharacter(gameMap, ch => {
                                appView.startMap(gameMap, seed, ch);
                                callback?.();
                            }, () => {
                                appView.briefMap(id, callback);
                            });
                        },
                        onCancel: () => {
                            callback?.();
                        }
                    });
                });
            });
        },
        
        /*  Begins a new game in the map gameMap (with its rules and components), with the
            seed and your character ch. */
        startMap: (gameMap, seed, ch) => {
            const {
                id, name, rules, tileGenerator, spawnGenerator, enemyAI, objectives, character, bridges, teleporters
            } = gameMap;
            game.mapDef = {
                id, name, rules, tileGenerator, spawnGenerator, enemyAI, objectives, character, bridges, teleporters
            };
            // (The maps it may go to: see Maps.loadMap)
            game.mapDefs = {...gameMap.linked ?? {}};
            game.seed = seed;
            game.character = ch;
            appView.newGame();
        },
        
        /*  The brief for the map being played, or a new game straight away when there are
            no maps. */
        briefNewGame: () => {
            // (The map it began in: see Game.mapDef)
            if (game.mapDef) {
                appView.briefMap(game.mapDef.id);
            } else {
                appView.newGame();
            }
        },
        
        /*  Called when a preference changes, so the game reflects it at once. */
        notifySettingChanged: (_id, _value) => {
            draw();
        },
        
        
        // Opening Dialogs /////////////////////////////////////////////////////
        openMaps: () => {
            mapsDialog ??= new pkg.MapsDialog(appView, {onPlay:id => {appView.briefMap(id);}});
            mapsDialog.show(game.mapDef?.id);
            return mapsDialog;
        },
        
        openSettings: () => {
            settingsDialog ??= new pkg.SettingsDialog(appView);
            settingsDialog.show();
            return settingsDialog;
        },
        
        openHelp: () => {
            pkg.loadTxt(DATA_BASE_DIR + 'help.txt', (success, txt) => {
                if (success) {
                    markHelpSeen();
                    openAckMsgDialog(i18n('dlg-help-title'), txt, null, null, I18N_CLOSE_BTN);
                }
            });
        },
        
        
        // Keyboard ////////////////////////////////////////////////////////////
        /*  Keys that are handled here are stopped (stopPropagation) so a focused button
            doesn't act on them too, except Enter and Space in the open menu, which are for
            its focused item. Ctrl+S (⌘S on a Mac) saves, as the Save button does (asking
            first), with no dialog open; it never has the browser save the page.
            @private */
        _keyDown: function(e) {
            if ((M.IS_MAC ? e.metaKey : e.ctrlKey) && !e.altKey && keyOf(e) === 's') {
                e.preventDefault();
                e.stopPropagation();
                if (!isAnyShowing() && !e.repeat) {
                    this.interrupt(false); // (stops Go to, as any key does)
                    this.confirmSave();
                }
                return;
            }
            if (e.metaKey || e.ctrlKey || e.altKey || isAnyShowing()) return;
            
            const k = keyOf(e),
                handled = () => {
                    e.preventDefault();
                    e.stopPropagation();
                };
            // (With the menu open, a key is the menu's, so it doesn't stop the turns going by
            // while all your pieces are down: see AutoPilot.interrupt.)
            // (S centers the view without stopping Go to or Explore: the camera follows the
            // piece going, see follow)
            if (k === 's') {
                handled();
                follow();
            } else if (this.interrupt(V.menuOpen)) {
                handled();
            } else if (k === 'k') {
                handled();
                toggleLog();
            } else if (!game.over) {
                if (k === 'Escape') {cancelModes(); return;}
                // F in attack mode, or T throwing (or choosing what to), leaves it, as Esc
                // does; T in attack mode, or F throwing, goes to the other (their menu items).
                const throwing = V.throwingId !== null || V.throwChoice;
                if ((k === 'f' && V.attackMode && !throwing) || (k === 't' && throwing)) {
                    handled();
                    cancelModes();
                    return;
                }
                // The selected piece's menu items, by key.
                const item = MENU_KEYS[k] && menuItems().find(it => it.id === MENU_KEYS[k]);
                if (item) {
                    if (item.enabled()) {
                        V.menuOpen = false;
                        item.run();
                    }
                    return;
                }
                if (V.menuOpen && k !== ' ') {
                    // The menu: arrows and Tab move between its items (and Enter picks one;
                    // Space ends the turn, as ever: see Btn).
                    const delta = {ArrowDown:1, ArrowRight:1, ArrowUp:-1, ArrowLeft:-1, Tab:e.shiftKey ? -1 : 1}[k];
                    if (delta) {
                        handled();
                        pieceMenu.moveFocus(delta);
                    }
                    return;
                }
                if (k === 'Tab') {
                    e.preventDefault();
                    // (Yours in every map: one in another map takes the view there, see
                    // Game.getSelected)
                    const mine = game.allPiecesOf('player');
                    if (!mine.length) return;
                    const i = mine.findIndex(p => p.id === game.selectedId);
                    game.selectedId = mine[(i + (e.shiftKey ? mine.length - 1 : 1)) % mine.length].id;
                    cancelModes();
                    return;
                }
                // In attack mode (or throwing), ending the turn keeps it: for the points back,
                // then the attack, without Esc and F again.
                const endKey = k === ' ' || k === '.' || k === 'Numpad5';
                if (V.attackMode && endKey) {
                    handled();
                    const throwingId = V.throwingId;
                    endTurn();
                    if (!game.over) {
                        V.attackMode = true;
                        V.throwingId = throwingId;
                        draw();
                    }
                    return;
                }
                if (V.placeMode || V.attachMode || V.swapMode || V.jumpMode || V.attackMode || V.useMode || V.useChoice ||
                    V.throwChoice || V.gotoMode || V.pouringId !== null) {
                    return;
                }
                if (k === 'Enter') {
                    // Opens the selected piece's menu, its first item focused.
                    if (game.getSelected()) {
                        handled();
                        V.menuOpen = true;
                        this.update(); // shows it now, so it can take the focus
                        pieceMenu.moveFocus(1);
                        draw();
                    }
                } else if (k === ' ' || k === '.' || k === 'Numpad5') {
                    handled();
                    endTurn();
                } else if (k === 'w' || k === 'x' || k === 'Numpad8' || k === 'Numpad2') {
                    handled();
                    stepUpDown(k === 'w' || k === 'Numpad8');
                } else {
                    const d = pkg.hex.keyDirs[k];
                    if (d) {
                        handled();
                        if (stepSelected(d) && k in SIDE_OF_KEY) upDownSide = 1 - SIDE_OF_KEY[k];
                    }
                }
            }
        }
    });
})(hc);
