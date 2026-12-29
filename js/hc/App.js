(pkg => {
    'use strict';
    
    let appView,
        lastTurnShown = null, // the turn the save buttons' tooltips were last brought up to date for
        infoPanel,
        statusTxt,
        logTxt,
        gameView,
        
        centerBtn, // on while the camera's following the selected piece (see follow)
        logShowBtn, // shows the combat log, where it is while it's hidden (see toggleLog)
        pieceMenu,
        actionMenu = null, // the choice of what to do to a fixture (see Use), while it's open
        throwMenu = null, // the choice of what to throw (see Throw), while it's open
        prayMenu = null, // the choice of a god to pray to (see Pray), while it's open
        partyMenu = null, // the choice of which of your pieces to select (see PartyBtn), while it's open
        saveBtn,
        exportBtn,
        hiddenSaveFileImporter,
        
        persistenceMgr, // The PersistenceManager.
        gameOverShown = false,
        settingsDialog,
        characterSheet,
        mapsDialog,
        hireDialog,
        keeperDialog,
        mapBrief,
        
        upDownSide = 0, // which side W and X go first, 0: left (Q, Z), 1: right (E, C); see stepUpDown
        
        autoPilot,      // your pieces doing things by themselves: Go to, Explore... (see AutoPilot.js)
        inventory;      // the Inventory's workings, the character sheet's page (see InventoryControl.js)
    
    const JSClass = JS.Class,
        
        M = myt,
        {View, PaddedPlainText, PlainText, I18N:{get:i18n}, ResizeLayout, ConstantLayout} = M,
        
        {
            view:V,
            Btn, IconBtn, ToggleIconBtn, WideView, Spacer, maps,
            dialogUtil:{openConfirmMsgDialog, openAckMsgDialog, openWhenClear, isAnyShowing},
            theme:{
                spacing, padding,
                colorAccent, colorText, colorTextMuted, colorError, colorSuccess, colorHeaderText,
                fontSizeSmall, fontSizeMedium, fontSizeVeryLarge, fontFamilyMono
            },
            cfg:{
                DATA_BASE_DIR, HEADER_HEIGHT, GITHUB_URL
            },
            ICON_SEPARATOR, ICON_CANCEL, ICON_CHECKED, ICON_UNCHECKED, ICON_OPEN, ICON_ALERT, STORAGE_KEYS,
            formatAp, formatXp, formatWeight, formatDepth, formatRange, clamp,
            NEEDS, VITAL_UNIT, AP_UNIT,
            statusText:{statusText, formatEffects, encumbranceWord}, logText:{logEntry, logKind, logName}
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
        toggleLog = (on = !pkg.cfg.COMBAT_LOG) => {pkg.settings.set('combatLog', on);},
        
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
        
        /*  Wound w, to show (see RagdollControl's woundText: Maynard, 12-19, shared with the
            Inventory's Treat). */
        woundText = w => pkg.woundText(w),
        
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
        
        // ---- The combat log (its lines, in words: see LogText.js) ----
        // (Text as HTML: a name you gave it can have anything in it)
        escapeHtml = text => String(text ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;', '<':'&lt;', '>':'&gt;', '"':'&quot;', "'":'&#39;'}[c])),
        
        LOG_LINES = 8,          // the combat log's height, at most, in lines (scrolled back for more)
        LOG_LINE_HEIGHT = 16,   // a line of it (see index.html's .hc-log)
        LOG_WIDTH = 360,
        THROW_MENU_WIDTH = 200, // the menu of what to throw's (room for "(packed)")
        
        /*  The lines of the character sheet for piece q (see CharacterSheet.show). */
        // The names of the backgrounds with these ids, in a list ('' for none)
        backgroundNames = ids => ids.map(id => pkg.backgrounds.get(id)?.name ?? id).join(', '),
        
        // The boons piece q has, by who they're from ([] for none: see Boons.js)
        boonsHadText = q => {
            const by = new Map();
            for (const {key, n, from} of game.boonsHad(q)) by.set(from, [...by.get(from) ?? [], [key, n]]);
            return [...by].map(([from, boons]) => i18n('sheet-boons-had-from', logName(game.whoOf(from), true), pkg.boonText(boons)));
        },
        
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
        
        // The rows for the traits piece q could buy, or has, in its character sheet, as trees
        // (see CharacterSheet.show: describe; TraitPoints.js)
        traitName = id => pkg.traitById(id)?.name ?? id,
        traitRows = q => game.traitTrees().map(({id, depth, root}) => {
            const t = pkg.traits.get(id);
            return {
                id, name:t.name, tip:t.description, depth, root, cost:t.cost, has:game.hasTrait(q, id),
                needs:t.requires.map(entry => entry.split('|').map(traitName).join(i18n('sheet-trait-or'))).join(', ')
            };
        }),
        
        // Piece q's traits that have no type (not its backgrounds: see Traits.js)
        plainTraits = q => game.traitsOf(q).filter(t => !t.type),
        
        describePiece = q => ({
            info:[
                // (Maynard, 12-18: its name the sheet's title, its species here)
                [i18n('sheet-species'), pkg.species.get(q.species)?.name ?? ''],
                [i18n('sheet-level'), q.level],
                [i18n('sheet-xp'), formatXp(q.xp) + '/' + formatXp(game.xpRule('xpToLevel', q))],
                [i18n('sheet-effects'), formatEffects(q) || i18n('sheet-effects-none')],
                // (Its wounds, newest first: see Vitals.js, Wounds)
                [i18n('sheet-wounds'), [...q.wounds ?? []].reverse().map(woundText).join(', ') || i18n('sheet-wounds-none')],
                ...NEEDS.map(need => [i18n('sheet-' + need), formatNeed(q, need)]),
                // (No Equipped line: Maynard, 12-18, the Inventory shows that)
                [i18n('sheet-encumbrance'), (() => {
                    const shown = encumbranceShown(q), word = encumbranceWord(q),
                        text = shown &&
                            i18n('sheet-encumbrance-value', shown.text, formatWeight(shown.value), formatWeight(shown.max));
                    return !shown ? '—' : word ? i18n('sheet-need-level', text, word) : text;
                })()],
                [i18n('sheet-backgrounds'), backgroundNames(game.backgroundIds(q)) || i18n('sheet-backgrounds-none')],
                // (What it does for those it leads, and those that lead it for it: Maynard,
                // 12-25, see Boons.js)
                [i18n('sheet-boons-given'), pkg.boonText(game.boonsGiven(q), game.boonSize(q)) || i18n('sheet-backgrounds-none'),
                    i18n('sheet-boons-given-tip')],
                [i18n('sheet-boons-range'), i18n('sheet-boons-range-value', game.boonRange(q), q.rank), i18n('sheet-boons-range-tip')],
                [i18n('sheet-boons-had'), boonsHadText(q).join('; ') || i18n('sheet-backgrounds-none'),
                    [...boonsHadText(q), i18n('sheet-boons-had-tip')].join('\n')],
                // (Its traits, what each is in its tooltip: see Traits.js; Maynard, 12-14. Not
                // its backgrounds, which are traits of their own type, above)
                [i18n('sheet-traits'), plainTraits(q).map(t => t.name).join(', ') || i18n('sheet-traits-none'),
                    plainTraits(q).map(t => i18n('sheet-trait-tip', t.name, t.description)).join('\n')]
            ],
            combat:[
                [i18n('sheet-hp'), game.hpShown(q) + '/' + game.maxHpShown(q)],
                [i18n('sheet-ap'), formatAp(q.ap) + '/' + formatAp(game.apMax(q))],
                [i18n('sheet-recovery'), i18n('sheet-recovery-value', formatAp(game.apRecovery(q)))],
                [i18n('sheet-initiative'), formatAp(game.apRule('apInitiative', q))],
                // (The tallest thing it can jump over: Maynard, 12-22)
                [i18n('sheet-jump'), i18n('sheet-jump-value', game.jumpHeightOf(q).toFixed(2))],
                [i18n('sheet-accuracy'), game.accuracyOf(q)],
                [i18n('sheet-defense'), game.defenseOf(q)],
                // (By damage type: see Damage.js)
                [i18n('sheet-damage'), game.damageParts(q).map(d => i18n('sheet-damage-type', formatRange([d.min, d.max]),
                    pkg.Damage.namesOf(d.type).name)).join(' + ') || '0'],
                [i18n('sheet-penetration'), pkg.Damage.describe(game.penetrationOf(q)) || '0'],
                [i18n('sheet-armor'), pkg.Damage.describe(game.armorOf(q)) || '0'],
                [i18n('sheet-resistance'), pkg.Damage.describe(game.resistanceOf(q)) || '0']
            ],
            skills:skillRows(q),
            traits:traitRows(q)
        }),
        
        /*  The character sheet for your piece p (see CharacterSheet: Maynard, 12-18, its
            Character, Skills, Traits and Inventory, a tab each), at tab ('character', 'skills',
            'traits' or 'inventory'): with stat points to spend, for levelling; its Inventory at the hex
            at.hex, if given (see InventoryControl's options). */
        openCharacter = (p, tab = 'character', at = {}) => {
            // (The menu closes, if it's open, rather than show behind it.)
            V.menuOpen = false;
            draw();
            characterSheet ??= new pkg.CharacterSheet(appView);
            // (Titled with its name: Maynard, 12-18, its species on the page)
            const title = () => logName(game.whoOf(p), true),
                sheet = characterSheet;
            sheet.show(p, {
                tab,
                title:title(),
                // (All of yours, in the order Tab goes through them, in every map: Maynard,
                // 12-26, one chosen is selected on the board too, and shown at the same tab)
                pieces:() => game.allPiecesOf('player').map(q => ({id:q.id, name:logName(game.whoOf(q), true)})),
                onPiece:id => {
                    const q = game.allPiecesOf('player').find(q => String(q.id) === id);
                    if (!q) return;
                    selectPiece(q);
                    openCharacter(q, sheet.getTab());
                },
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
                    sheet.setTitle(title());
                    draw();
                },
                statMax:stat => game.statRange(p, stat)[1],
                // (What a point up costs climbs: Maynard, 12-18, see Combat.statPointCost)
                statCost:adds => game.statAddsCost(p, adds),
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
                preview:(adds, plan, buys) => game.withSkillPlan(game.withStats(game.withTraitPlan(p, buys), adds), plan),
                // What it can do with its skill points (see Skills.spendSkillPoints)
                skills:{
                    points:() => p.skillPoints.available,
                    cost:plan => game.planCost(plan),
                    check:plan => game.skillPlanProblem(p, plan),
                    slots:() => game.favorSlots(p),
                    steppable:(id, plan) => !pkg.skills.get(id)?.innate &&
                        (game.isTrained(p, id) || plan.train.includes(id))
                },
                // What it can do with its trait points (see TraitPoints.js)
                traits:{
                    points:() => game.traitPoints(p).available,
                    cost:buys => game.traitPlanCost(buys),
                    check:buys => game.traitPlanProblem(p, buys),
                    without:(buys, id) => game.traitPlanWithout(p, buys, id)
                },
                // (Its points shown, on its Character, Skills or Traits page: see Skills.seePoints)
                unseen:page => game.hasUnseenPoints(p, page),
                onSeen:page => game.seePoints(p, page),
                onConfirm:(adds, plan, buys) => {
                    if (Object.keys(adds).length) game.spendStatPoints(p, adds);
                    game.spendSkillPoints(p, plan);
                    game.spendTraitPoints(p, buys);
                    draw();
                },
                inventory:inventory.options(p, {hide:() => sheet.hide(), refresh:() => sheet.refreshInventory()}, at)
            });
        },
        
        /*  The character sheet for creating your character for a new game (in the map
            gameMap's rules and character block), starting from the last you created. onConfirm(ch) is called
            with it (and it's remembered for next time); onCancel if you cancel. */
        createCharacter = (gameMap, onConfirm, onCancel) => {
            characterSheet ??= new pkg.CharacterSheet(appView);
            // What fn gives in the rules the new game will have (creation's points and
            // limits, HP and the rest), rather than the game being played's (the game's,
            // and its map's, the same: see Game, Maps in play).
            const rules = pkg.settings.resolveRules(gameMap?.rules ?? {}, 'Creation'),
                inRules = fn => {
                    const saved = [game.rules, game.gameMap.rules];
                    game.rules = game.gameMap.rules = rules;
                    try {
                        return fn();
                    } finally {
                        [game.rules, game.gameMap.rules] = saved;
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
                // (What it can train and favor: see Characters.creationSkills)
                skills:(species, picked, train) => game.creationSkills(all(species, picked), train, species),
                baseline:(species, picked) => game.baselineStats(species, all(species, picked)),
                range:(species, picked, stat) => inRules(() => game.creationRange(species, all(species, picked), stat)),
                points:inRules(() => game.creationPoints()),
                cost:(species, picked, stats) => inRules(() => game.creationCost(species, all(species, picked), stats)),
                preview:ch => inRules(() => {
                    const q = game.characterPiece(ch, block);
                    q.ap = game.apMax(q);
                    return q;
                }),
                describe:q => inRules(() => describePiece(q)),
                // (What its backgrounds give it, only to see: Maynard, 12-18, its Inventory)
                inventory:q => {
                    const opts = inventory.viewOptions(q);
                    return {...opts, describe:() => inRules(opts.describe), load:() => inRules(opts.load)};
                },
                onConfirm:ch => {
                    rememberCharacter(ch);
                    onConfirm(ch);
                },
                onCancel
            });
        },
        
        // Your piece p's Inventory (see InventoryControl.js: Maynard, 12-16, the Ragdoll, its
        // doll to drag things onto, the list it replaced gone; 12-18, the character sheet's
        // page; at.hex, the hex to select at first, if not its own)
        openInventory = (p, at) => openCharacter(p, 'inventory', at),
        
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
            endModes();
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
            // (They're turned off and on as the board's drawn: see update)
            V.again();
        },
        
        /*  Ends the turn: not while what's moving on the board is still moving (so holding
            Space can't get the board behind the game: with animation off there's none), and
            the selected piece's menu stays open (see update). */
        endTurn = () => {
            if (game.over || game.animationEnd() > performance.now()) return;
            V.mode = null;
            game.playerWait();
            gameView.afterTurn();
        },
        
        /*  What the selected piece's menu offers, in its order: swap,
            jump, attach, attack and use (which then ask for the cell, or the piece to swap with
            or attach to), detach, rally, its character sheet, and going places. */
        menuItems = () => {
            const sel = () => game.getSelected(),
                // (Enabled as the game says the piece can, on its turn: see Game.PIECE_ACTIONS)
                can = id => () => game.canDo(id, sel()),
                hasOthers = () => game.allPiecesOf('player').length > 1,
                choose = id => () => {
                    cancelModes();
                    V.mode = {id};
                    draw();
                };
            return [
                {
                    id:'sheet',
                    label:() => i18n('btn-sheet'),
                    // (Lit while it has points to spend, skill points too: Maynard, 12-18;
                    // 12-20, stat points, only till its Character page has shown them, see
                    // Skills.hasUnseenPoints)
                    tip:() => i18n(game.hasPointsToSpend(sel()) ? 'tip-sheet-points' : 'tip-sheet'),
                    enabled:() => !!sel(),
                    attention:() => game.hasUnseenPoints(sel(), 'character'),
                    run:() => openCharacter(sel())
                },{
                    // (Maynard, 12-18: the sheet, at its Skills tab, lit as Character is)
                    id:'skills',
                    label:() => i18n('btn-skills'),
                    // (Skill points or a skill to favor, till its Skills page has shown them)
                    tip:() => i18n(game.hasPointsToSpend(sel()) ? 'tip-skills-points' : 'tip-skills'),
                    enabled:() => !!sel(),
                    attention:() => game.hasUnseenPoints(sel(), 'skills'),
                    run:() => openCharacter(sel(), 'skills')
                },{
                    // (Maynard, 12-27: at its Traits tab, lit while it has trait points it
                    // hasn't shown)
                    id:'traits',
                    label:() => i18n('btn-traits'),
                    tip:() => i18n(game.hasUnseenPoints(sel(), 'traits') ? 'tip-traits-points' : 'tip-traits'),
                    enabled:() => !!sel(),
                    attention:() => game.hasUnseenPoints(sel(), 'traits'),
                    run:() => openCharacter(sel(), 'traits')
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
                    run:choose('goto')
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
                    enabled:can('swap'),
                    run:choose('swap')
                },{
                    id:'jump',
                    label:() => i18n('btn-jump'),
                    tip:() => i18n('tip-jump'),
                    enabled:can('jump'),
                    run:choose('jump')
                },{
                    // (Only one with a trait for it: Maynard, 12-27)
                    id:'tumble',
                    label:() => i18n('btn-tumble'),
                    shown:() => !!sel() && game.traitHas(sel(), 'tumbles'),
                    tip:() => i18n('tip-tumble'),
                    enabled:can('tumble'),
                    run:choose('tumble')
                },
                
                // Actions
                {
                    id:'attack',
                    label:() => i18n('btn-attack'),
                    tip:() => i18n('tip-attack'),
                    // (With nothing in range, too: its range shows how near they are)
                    enabled:() => !game.over && sel()?.owner === 'player',
                    run:choose('attack')
                },{
                    id:'throw',
                    label:() => i18n('btn-throw'),
                    tip:() => i18n('tip-throw', sel() ? formatAp(game.unpackCost(sel())) : ''),
                    // (With nothing in range, too: its range shows how near they are; with
                    // nothing to throw, it says so)
                    enabled:() => !game.over && sel()?.owner === 'player',
                    run:() => startThrow(sel())
                },{
                    id:'use',
                    label:() => i18n('btn-use'),
                    tip:() => i18n('tip-use'),
                    enabled:can('use'),
                    run:choose('use')
                },{
                    // Its lantern off, or on again (Maynard, 12-26: see Lamps.js), if it wears
                    // or holds one
                    id:'lamp',
                    label:() => {
                        const it = game.lampOf(sel());
                        return it ? i18n(it.off ? 'btn-lamp-on' : 'btn-lamp-off', game.itemKind(it).name) : '';
                    },
                    tip:() => {
                        const p = sel(), it = game.lampOf(p), problem = it ? game.lampProblem(p, it.id) : '';
                        return !it ? '' : (/^lamp-/.test(problem) ? i18n('inv-why-' + problem) + ' ' : '') +
                            i18n(it.off ? 'tip-lamp-on' : 'tip-lamp-off', game.itemKind(it).name, formatAp(game.transferCost(p)));
                    },
                    shown:() => !!game.lampOf(sel()),
                    enabled:() => {
                        const p = sel(), it = game.lampOf(p);
                        return !!it && !game.lampProblem(p, it.id);
                    },
                    run:() => {
                        const p = sel(), it = game.lampOf(p);
                        if (it && game.playerLamp(p, it.id)) gameView.afterTurn();
                        draw();
                    }
                },{
                    // Dig, or with a shovel equipped, Shovel: one action (Maynard, 12-12), its
                    // mode both, a click on what lies loose shovelling it, on bare ground
                    // digging it (see BoardModes.js, dig)
                    id:'dig',
                    label:() => i18n(game.shovelOf(sel()) > 0 ? 'btn-shovel' : 'btn-dig'),
                    tip:() => game.shovelOf(sel()) > 0 ?
                        i18n('tip-dig-shovel', formatWeight(game.shovelOf(sel())), formatDepth(pkg.Digging.BLOCK_MM),
                            formatDepth(pkg.Digging.DEEP_MM)) :
                        i18n('tip-dig', formatDepth(pkg.Digging.BLOCK_MM), formatDepth(pkg.Digging.DEEP_MM)),
                    enabled:() => can('dig')() || can('shovel')(),
                    run:choose('dig')
                },{
                    // Pray… (Maynard, 12-20: see Prayer.js), to a god chosen from a menu
                    // beside the piece (the prayChoice mode: see makePrayMenu)
                    id:'pray',
                    label:() => i18n('btn-pray'),
                    tip:() => {
                        const p = sel(), why = p && game.prayProblem(p) === 'ap' ? i18n('pray-why-ap') + ' ' : '';
                        return why + i18n('tip-pray', p ? formatAp(game.prayCost(p)) : '', game.gameMap.rules.prayFocusTurns);
                    },
                    enabled:can('pray'),
                    run:() => {
                        cancelModes();
                        V.mode = {id:'prayChoice'};
                        draw();
                    }
                },{
                    // (Only one with a trait for it, or lent one: Maynard, 12-27)
                    id:'rally',
                    label:() => i18n('btn-rally'),
                    shown:() => !!sel() && game.traitHas(sel(), 'rally'),
                    tip:() => {
                        const p = sel();
                        return p ? i18n('tip-rally',
                                formatAp(game.rallyCost(p)),
                                Math.max(0, game.statRule('rallyAmount', p)),
                                Math.max(1, game.statRule('rallyTurns', p)),
                                game.rallyRefresh(p)
                            ) : '';
                    },
                    enabled:can('rally'),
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
                    enabled:can('rest'),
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
                    enabled:can('sleep'),
                    run:() => {
                        // (With all your pieces down now, the turns go by by themselves.)
                        if (game.playerSleep(sel()) && game.allDown()) startNav('down');
                        draw();
                    }
                },{
                    // Lay down, or Stand up if it's prone (Maynard, 12-12: see Prone.js)
                    id:'prone',
                    label:() => i18n(game.isProne(sel()) ? 'btn-stand-up' : 'btn-lay-down'),
                    tip:() => {
                        const p = sel(), prone = game.isProne(p), problem = p ? game.proneProblem(p) : '',
                            why = ['room', 'deep'].includes(problem) ? i18n('prone-why-' + problem) + ' ' : '';
                        return why + (prone ? i18n('tip-stand-up', formatAp(game.standUpCost(p))) :
                            i18n('tip-lay-down', p ? formatAp(game.layDownCost(p)) : ''));
                    },
                    enabled:can('prone'),
                    run:() => {
                        if (game.playerToggleProne(sel())) gameView.afterTurn();
                        draw();
                    }
                },
                
                // Who leads whom (Maynard, 12-25: back with followers to lead, and only once
                // there's more than one piece of yours)
                {
                    id:'attach',
                    label:() => i18n('btn-attach'),
                    tip:() => i18n('tip-attach'),
                    shown:hasOthers,
                    enabled:can('attach'),
                    run:choose('attach')
                },{
                    id:'detach',
                    label:() => i18n('btn-detach'),
                    tip:() => i18n('tip-detach'),
                    shown:hasOthers,
                    enabled:can('detach'),
                    run:() => {
                        if (game.playerDetach(sel())) gameView.afterTurn();
                        draw();
                    }
                },{
                    // Its auto-pilot, the next order each time (Maynard, 12-25: see
                    // AutoFight.js), and what that is on the status line
                    id:'auto',
                    label:() => i18n('btn-auto', i18n('auto-' + game.orderOf(sel()))),
                    tip:() => i18n('tip-auto', i18n('auto-now-' + game.orderOf(sel()))),
                    shown:() => !!game.guideOf(sel()),
                    enabled:() => !game.over && !!game.guideOf(sel()),
                    run:() => {
                        const p = sel(), {ORDERS} = pkg, next = ORDERS[(ORDERS.indexOf(game.orderOf(p)) + 1) % ORDERS.length];
                        if (game.setOrder(p, next)) stopNav('auto-now-' + next);
                    }
                }
            ].map(it => ({
                ...it,
                key:Object.keys(MENU_KEYS).find(k => MENU_KEYS[k] === it.id),
                // (A piece sleeping can only be looked at: see Needs.js, Sleep.)
                enabled:SLEEPING_ITEMS.has(it.id) ? it.enabled : () => !game.isSleeping(sel()) && it.enabled()
            }));
        },
        
        /*  Throw: piece p throws something it carries, to hand or packed (see
            Attacks.throwables, packedThrowables): what, from a
            menu beside it if there's more than one (the throwChoice mode: see throwMenu), or
            if the one is packed and it hasn't the points to get it out (the menu says so),
            then where, in attack mode (its throwingId: see BoardModes.js), its range shown
            whether or not there's an enemy in it. With nothing to throw, it says so. */
        startThrow = p => {
            const items = p ? game.throwables(p) : [],
                all = p ? [...items, ...game.packedThrowables(p)] : [];
            cancelModes();
            if (all.length === 1 && (items.length || game.canAfford(p, game.throwCost(p, all[0])))) {
                throwWith(all[0]);
            } else if (all.length) {
                V.mode = {id:'throwChoice'};
            } else {
                stopNav('throw-nothing');
            }
            draw();
        },
        throwWith = it => {
            V.mode = {id:'attack', throwingId:it.id};
            draw();
        },
        
        /*  The menu of what the selected piece, p, can throw now (see Throw): what's to
            hand, then what's packed, saying so (Maynard, 12-26), if it has the points. */
        makeThrowMenu = p => new pkg.PieceMenu(gameView, {
            width:THROW_MENU_WIDTH,
            items:[
                ...game.throwables(p).map(it => ({
                    label:() => game.itemLabel(it),
                    tip:() => i18n('tip-throw-item', game.itemName(it), it.count, formatAp(game.throwCost(p, it))),
                    enabled:() => game.throwables(p).includes(it),
                    run:() => throwWith(it)
                })),
                ...game.packedThrowables(p).map(it => ({
                    label:() => i18n('throw-packed', game.itemLabel(it)),
                    tip:() => i18n('tip-throw-packed', game.itemName(it), it.count, formatAp(game.throwCost(p, it)),
                        game.itemName(game.findItem(p, it.id)?.holder ?? it)), // (its pack)
                    enabled:() => game.packedThrowables(p).includes(it) && game.canAfford(p, game.throwCost(p, it)),
                    run:() => throwWith(it)
                }))
            ],
            onPick:() => {V.mode = null;}
        }),
        
        /*  The menu of the gods piece p can pray to (see Pray, and Prayer.prayGods: the
            altars' by it first), each praying to it. */
        makePrayMenu = p => new pkg.PieceMenu(gameView, {
            items:game.prayGods(p).map(id => ({
                label:() => pkg.gods.get(id).name,
                tip:() => pkg.prayTip(p, id),
                enabled:() => game.canPray(p),
                run:() => {
                    if (game.playerPray(p, id)) gameView.afterTurn();
                    draw();
                }
            })),
            onPick:() => {V.mode = null;}
        }),
        
        /*  A menu of what piece p can do at choice ({x, y}: see Use): rouse the piece there,
            treat a wound of it, pick the lock of the fixture there, harvest it, butcher a corpse
            there, or the actions it can do to the fixture there, each doing it (see
            Fixtures.useActions and playerUse). */
        makeActionMenu = (p, {x, y}) => {
            // (Each's words as the Inventory's: Maynard, 12-19, see RagdollControl's useWords)
            return new pkg.PieceMenu(gameView, {
                items:game.useActions(p, x, y).map(name => ({
                    label:() => pkg.useWords(p, x, y, name).label,
                    tip:() => pkg.useWords(p, x, y, name).tip,
                    enabled:() => game.useActions(p, x, y).includes(name),
                    run:() => {
                        if (game.playerUse(p, x, y, name)) gameView.afterTurn();
                        draw();
                    }
                })),
                onPick:() => {V.mode = null;}
            });
        },
        
        // Keys for the menu's items, which act on the selected piece.
        MENU_KEYS = {
            l:'attach', b:'detach', A:'auto', v:'swap', j:'jump', y:'tumble', f:'attack', u:'use', D:'dig', r:'rally',
            R:'rest', S:'sleep', L:'prone', P:'pray',
            // (Skills Shift+K: Maynard, 12-18, K is the combat log's; in the sheet, K too)
            h:'sheet', K:'skills', T:'traits', // (T is Throw's: in the sheet, T too)
            i:'inventory', g:'goto', o:'explore', t:'throw', n:'lamp'
        },
        
        // The menu's items a piece sleeping has (see menuItems).
        SLEEPING_ITEMS = new Set(['sheet', 'skills', 'traits', 'inventory']),
        
        // The side of the board each move key goes to, for W and X (see stepUpDown).
        SIDE_OF_KEY = {q:0, z:0, Numpad7:0, Numpad1:0, e:1, c:1, Numpad9:1, Numpad3:1},
        
        /*  Your piece p steps (or attacks) into (x, y) (see Game.playerAct); or, into
            a container in the way (a chest), opens it, if it's shut, and the Inventory, at
            its hex (Maynard, 12-16: what's in it selected; see Fixtures.containerStep); or,
            into a font or an altar, the Inventory at its hex, it selected (Maynard, 12-22:
            see Fixtures.lookStep); or into somebody, talks to them; or into the tavern's board, who's for hire. Returns whether it did anything. */
        stepInto = (p, x, y) => {
            // (Somebody to talk to, or the tavern's board: Maynard, 12-26, see People.js and
            // Recruits.js)
            const person = game.personAt(p, x, y), board = game.boardAt(p, x, y);
            if (person || board) {
                const onDone = () => {
                    gameView.afterTurn();
                    draw();
                };
                if (game.keeperOf(person)) {
                    // (The smith: Maynard, 12-28, see Keepers.js)
                    keeperDialog ??= new pkg.KeeperDialog(appView, {onDone});
                    openWhenClear(() => {keeperDialog.showKeeper(game, p, person);});
                    return true;
                }
                hireDialog ??= new pkg.HireDialog(appView, {onDone});
                openWhenClear(() => {
                    if (person) hireDialog.showPerson(game, p, person); else hireDialog.showBoard(game, p, board);
                });
                return true;
            }
            const look = game.lookStep(p, x, y), box = look || game.containerStep(p, x, y);
            if (box) {
                openInventory(p, {
                    hex:game.neighbors(p.x, p.y).findIndex(([nx, ny]) => nx === x && ny === y),
                    use:look ? pkg.verbs.useKey(x, y) : null
                });
            }
            return box ?? game.playerAct(p, x, y);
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
            the piece heads straight up or down, or to the other side if the next one is
            blocked. Each step, from these keys or the others, makes the other side next, so
            W then X comes back to where it started. */
        stepUpDown = up => {
            const sel = game.getSelected(),
                dirs = up ? [[0, -1], [1, -1]] : [[-1, 1], [0, 1]],
                legal = sel ? game.legalMoves(sel) : [],
                side = [upDownSide, 1 - upDownSide].find(s => legal.some(m => m.dx === dirs[s][0] && m.dy === dirs[s][1]));
            if (side !== undefined && stepSelected(dirs[side])) upDownSide = 1 - side;
        },
        
        // No mode (see BoardModes.js), and the selected piece's menu shut; and drawn again
        endModes = () => {
            V.mode = null;
            V.menuOpen = false;
        },
        cancelModes = () => {
            endModes();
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
        
        /*  Selects your piece q (Tab, the info panel's name, the sheet's), whatever mode the
            board was in over, and brings it into view if it's off the screen (Maynard, 12-26;
            in another map, the camera cuts to it: see View.reframe). */
        selectPiece = q => {
            const was = game.gameMap;
            game.selectedId = q.id;
            game.getSelected();
            if (game.gameMap === was && !V.following()) {
                const [x, y] = V.cellCenter(q.x, q.y);
                if (x < 0 || x > V.W || y < 0 || y > V.H) {
                    V.panTo(...pkg.hex.center(q.x, q.y), true, V.camTarget()[2]);
                    V.framedOn(q);
                }
            }
            cancelModes();
        },
        
        // What your piece q is called in the info panel: your core by its name; another by its
        // own, if it has one, or as linked or not
        hudName = q => q.id === game.playerCoreId || q.name ? logName(game.whoOf(q), true) :
            i18n(q.parentId ? 'info-linked' : 'info-detached'),
        
        /*  The menu of your pieces to select from, in Tab's order, under the name in the info
            panel (Maynard, 12-26: see PartyBtn), each with its HP; the one selected, off. */
        makePartyMenu = () => new pkg.PieceMenu(appView, {
            // (Over the bars: they don't show through)
            width:PARTY_WIDTH, bgColor:'var(--bg)',
            items:game.allPiecesOf('player').map(q => ({
                label:() => i18n('info-party-piece', hudName(q), game.hpShown(q), game.maxHpShown(q)),
                tip:() => i18n(q.id === game.selectedId ? 'tip-party-selected' : 'tip-party-piece', hudName(q)),
                enabled:() => game.pieces.has(q.id) && q.id !== game.selectedId,
                run:() => selectPiece(q)
            })),
            onPick:() => {V.mode = null;}
        }),
        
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
        
        // How wide the status gets before a long line wraps, in px
        STATUS_WIDTH = 520,
        
        // Each objective's mark, by its kind and status (see objectiveLine)
        OBJECTIVE_MARKS = {
            goal:{met:ICON_CHECKED, unmet:ICON_OPEN, failed:ICON_UNCHECKED},
            penalty:{avoided:ICON_OPEN, incurred:ICON_ALERT, failed:ICON_UNCHECKED}
        },
        
        /*  A goal or penalty as a line of the info panel, with its state: [text, color].
            Good is a goal met or a penalty avoided; bad and locked can't be put right. Good
            and locked, it's green; bad and locked, red (Maynard, 12-12); bad, a penalty's
            red too. */
        objectiveLine = (o, state) => {
            const good = pkg.goals.isGood(o, state),
                status = o.kind === 'goal' ? (good ? 'met' : state.locked ? 'failed' : 'unmet') : (good ? 'avoided' : state.locked ? 'failed' : 'incurred');
            let text = o.kind === 'goal' ? o.name : i18n('objective-penalty', o.name);
            if (!o.required) text = i18n('objective-optional', text);
            return [
                OBJECTIVE_MARKS[o.kind][status] + ' ' + text,
                good ? state.locked ? colorSuccess : colorText : state.locked || o.kind === 'penalty' ? colorError : colorTextMuted
            ];
        },
        
        HUD_LABEL_WIDTH = 64,  // a line's label, right aligned
        HUD_GAP = 6,           // between its label and what's after it, and a bar and its value
        HUD_BAR_WIDTH = 120,
        HUD_BAR_HEIGHT = 6,
        HUD_VALUE_X = HUD_LABEL_WIDTH + HUD_GAP, // where a line's value starts (a bar, on a bar's line)
        HUD_TURN_GAP = 4, // between the selected piece and the turn (see TurnBtn)
        HUD_BTN_PAD = 6,  // the room a button leaves at each side of its text
        PARTY_WIDTH = 220, // the menu of your pieces (see makePartyMenu)
        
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
        
        /*  The turn, in the info panel, which ends it (Maynard, 12-13: it was End Turn in
            the header): "turn 12", or "End Turn" while it's under the pointer, pressed or
            focused (by Tab: a click lets the focus go, so it doesn't stay so till something
            else is clicked); Enter, or a click, ends the turn (as Space does anywhere).
            Named End Turn for screen readers (and tests). Not once the game's over. */
        TurnBtn = new JSClass('TurnBtn', Btn, {
            initNode: function(parent, attrs) {
                attrs.buttonType = 'underline';
                attrs.textColor ??= colorAccent;
                attrs.fontFamily = fontFamilyMono;
                attrs.fontSize = fontSizeMedium;
                attrs.fontWeight = 'normal';
                attrs.tooltip = i18n('tip-end-turn');
                this.callSuper(parent, attrs);
                this.getIDS().pointerEvents = 'auto'; // (in the info panel, which lets clicks through)
                this.getIDE().setAttribute('aria-label', i18n('btn-end-turn'));
            },
            
            /*  The turn it shows, n. */
            setTurn: function(n) {
                if (this._turn !== n) {
                    this._turn = n;
                    this.showLabel();
                }
            },
            
            /*  "End Turn" while it's under the pointer, pressed or focused; else the turn. */
            showLabel: function() {
                const ending = !this.disabled && (this.focused || this.mouseOver || this.mouseDown);
                this.setTextAndFit(ending ? i18n('btn-end-turn') : i18n('info-turn-value', this._turn ?? ''));
            },
            
            /** @overrides (Its label goes with its state: see showLabel) */
            updateUI: function() {
                this.callSuper();
                if (this.inited) this.showLabel();
            },
            
            doActivated: function() {
                const clicked = this.mouseOver;
                endTurn();
                if (clicked) this.getIDE().blur();
            }
        }),
        
        /*  The selected piece's name in the info panel, once you have more than one (Maynard,
            12-26: "an explicit mechanism is needed" to go from one of your party to another,
            besides Tab): a click opens the menu of them under it (the partyChoice mode: see
            makePartyMenu), or closes it. */
        PartyBtn = new JSClass('PartyBtn', Btn, {
            initNode: function(parent, attrs) {
                attrs.buttonType = 'underline';
                attrs.textColor ??= colorAccent;
                attrs.fontFamily = fontFamilyMono;
                attrs.fontSize = fontSizeMedium;
                attrs.fontWeight = 'normal';
                attrs.visible = false;
                attrs.tooltip = i18n('tip-party');
                this.callSuper(parent, attrs);
                this.getIDS().pointerEvents = 'auto'; // (in the info panel, which lets clicks through)
                this.getIDE().setAttribute('aria-haspopup', 'menu');
            },
            
            /*  The name it shows (fitted again once the fonts are in). */
            setName: function(name) {
                const key = name + '|' + document.fonts?.status;
                if (this._shown !== key) {
                    this._shown = key;
                    this.setText(i18n('info-party', name));
                    this.sizeViewToDom();
                }
            },
            
            doActivated: function() {
                const open = V.mode?.id === 'partyChoice';
                stopNav('');
                cancelModes();
                if (!open) V.mode = {id:'partyChoice'};
                draw();
                if (this.mouseOver) this.getIDE().blur();
            }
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
        
        /*  The selected piece (its name and level, and the turn; then bars for its AP, HP,
            thirst, hunger, fatigue, load and XP), the map (its seed is in Settings), and the map's goals
            and penalties with how each stands. */
        InfoPanel = new JSClass('InfoPanel', View, {
            initNode: function(parent, attrs) {
                const self = this;
                attrs.width ??= INFO_WIDTH;
                self.callSuper(parent, attrs);
                
                self.getIDS().pointerEvents = 'none'; // Let clicks go through to the map.
                
                self.selected = new HudLine(self, {valueColor:colorAccent});
                self.partyBtn = new PartyBtn(self.selected, {x:HUD_VALUE_X - HUD_BTN_PAD, y:-2});
                self.turnBtn = new TurnBtn(self.selected, {x:HUD_VALUE_X, y:-2});
                
                new View(self, {height:padding/2});
                
                // (Colors as the bars by the pieces: see index.html.)
                self.bars = Object.fromEntries([
                    ['ap', '--ap-bar'], ['hp', '--hp-bar'], ...NEEDS.map(n => [n, `--${n}-bar`]),
                    ['encumbrance', '--encumbrance-bar'], ['xp', '--xp-bar']
                ].map(([key, color]) => [key, new HudBar(self, {label:i18n('info-bar-' + key), color})]));
                
                new View(self, {height:padding/2});
                
                self.mapInfo = new HudLine(self);
                
                new View(self, {height:padding/2});
                
                self.goalRows = [];
                
                new M.SpacedLayout(self, {axis:'y', inset:padding/2, spacing, outset:padding/2, collapseParent:true});
            },
            
            update: function() {
                const self = this,
                    sel = game.getSelected(),
                    party = sel?.owner === 'player' && game.allPiecesOf('player').length > 1,
                    bars = self.bars;
                self.partyBtn.setVisible(party);
                // (And the wind, when it's rising: see Gusts.js)
                const {name:mapName, def:mapDef, origin} = game.gameMap,
                    wind = game.windRising(...origin);
                self.mapInfo.update(!mapDef ? i18n('info-none') : wind === null ? mapName :
                    i18n('info-map-wind', mapName, i18n('way-' + pkg.bridges.DIR_NAMES[wind])));
                // (Each bar not shown now hidden: see HudBar.show)
                const showing = new Set(),
                    show = (bar, ...args) => {
                        showing.add(bar);
                        bar.show(...args);
                    };
                if (sel) {
                    // (With more than one piece of yours, its name's the button to choose
                    // another: see PartyBtn)
                    const name = hudName(sel);
                    if (party) self.partyBtn.setName(name);
                    self.selected.update(party ? i18n('info-selected-rest', sel.level) : i18n('info-selected-value', name, sel.level));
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
                            const effect = ['APRecovery', 'Hp', 'Stats'].reduce((t, what) => t + game.needEffect(sel, n, what), 0),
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
                    self.selected.update('');
                }
                // The turn, after the rest (see TurnBtn), as far along as its text goes (worked
                // out only when it changes, or once the fonts are in)
                const value = self.selected._value, turnBtn = self.turnBtn;
                value.setX(party ? self.partyBtn.x + self.partyBtn.width : HUD_VALUE_X);
                const after = value.text + '|' + value.x + '|' + document.fonts?.status;
                turnBtn.setTurn(game.turn);
                turnBtn.setDisabled(game.over);
                if (self._turnAfter !== after) {
                    self._turnAfter = after;
                    const range = document.createRange();
                    range.selectNodeContents(value.getIDE());
                    turnBtn.setX(value.x + (value.text ? Math.ceil(range.getBoundingClientRect().width) + HUD_TURN_GAP : 0));
                }
                for (const bar of Object.values(bars)) if (!showing.has(bar) && bar.visible) bar.setVisible(false);
                
                // For each of the map's objectives (the selected piece's map's) that's shown
                // (see Goals.showObjectives), its name and state, then in small text its
                // description and progress; then, if the preference says
                // (hc.cfg.OTHER_MAPS_GOALS), those of the other maps in play, each after its
                // map's name, muted (see Game.Maps in play). Made again when the maps change,
                // or which are shown.
                const maps = [game.gameMap,
                        ...pkg.cfg.OTHER_MAPS_GOALS ? [...game.maps.values()].filter(m => m !== game.gameMap) : []],
                    entries = maps.flatMap(m => (m.def?.objectives ?? [])
                        .map((o, i) => ({m, o, state:m.objectives[i]}))).filter(e => e.state.shown),
                    list = entries.map(e => e.o),
                    rowsKey = entries.map(e => e.m.id + '.' + e.o.id).join(';');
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
            appView.buildHdrView(new WideView(appView, {height:HEADER_HEIGHT, pointerEvents:'none'}));
            
            const hudY = HEADER_HEIGHT + padding;
            infoPanel = new InfoPanel(appView, {x:padding, y:hudY});
            
            // The combat log, over the board's bottom left: a row an entry, newest at the
            // bottom, its turn, a dot, and what happened, wrapping in its own column, colored
            // by what it's about (see LogText.logKind); LOG_LINES lines high at most, scrolled
            // back to see the rest (Maynard, 12-19: it takes the pointer, so the wheel
            // scrolls it, not the board). Scrolled to the bottom as an entry comes, even if
            // it was scrolled back (Maynard, 12-19: so the new one shows). Shown unless the
            // combatLog preference is off (Maynard, 12-20: with nothing in it yet, saying
            // so); hidden, a button in its place shows it, and pointed at, a ✕ at its top
            // right hides it (K does either).
            logTxt = new View(appView, {
                x:padding, valign:'bottom', valignOffset:padding, width:LOG_WIDTH, visible:false
            }, [{
                update: function() {
                    const log = game.combatLog,
                        shown = pkg.cfg.COMBAT_LOG,
                        el = this._scroll, rows = this._rows;
                    this.setVisible(shown);
                    logShowBtn.setVisible(!shown);
                    if (!shown) return;
                    if (this._empty !== !log.length) {
                        this._empty = !log.length;
                        this._none.hidden = !this._empty;
                        this._sized = false;
                    }
                    // Rows for what's new; gone for what's been trimmed (all of them, for a
                    // log started over)
                    const drawn = this._entries, from = drawn.indexOf(log[0]);
                    if (from < 0) {
                        rows.textContent = '';
                        drawn.length = 0;
                    } else if (from > 0) {
                        for (let i = 0; i < from; i++) rows.firstElementChild?.remove();
                        drawn.splice(0, from);
                    }
                    if (this._sized && drawn.length === log.length && drawn.at(-1) === log.at(-1)) return;
                    this._sized = true;
                    const html = log.slice(drawn.length).map(e => {
                        const kind = logKind(e);
                        drawn.push(e);
                        return `<div class="hc-log-row${kind ? ' ' + kind : ''}"><span class="turn">${e.turn}</span>` +
                            `<span class="sep">·</span><span class="text">${escapeHtml(logEntry(e))}</span></div>`;
                    }).join('');
                    rows.insertAdjacentHTML('beforeend', html);
                    // (Its rows' padding, 4 px top and bottom: see index.html's .hc-log-rows)
                    this.setHeight(Math.min(rows.offsetHeight + this._none.offsetHeight, LOG_LINES * LOG_LINE_HEIGHT + 8));
                    el.scrollTop = el.scrollHeight;
                }
            }]);
            logTxt._entries = [];
            logTxt.getIDE().classList.add('hc-logbox');
            logTxt._scroll = logTxt.getIDE().appendChild(Object.assign(document.createElement('div'), {className:'hc-log'}));
            logTxt._none = logTxt._scroll.appendChild(Object.assign(document.createElement('div'), {
                className:'hc-log-none', textContent:i18n('log-none'), hidden:true
            }));
            logTxt._rows = logTxt._scroll.appendChild(Object.assign(document.createElement('div'), {className:'hc-log-rows'}));
            logTxt.getIDE().appendChild(Object.assign(document.createElement('button'), {
                className:'hc-log-close', type:'button', title:i18n('tip-log-hide'), ariaLabel:i18n('tip-log-hide'),
                onclick:() => toggleLog(false)
            }));
            // (Where it is, while it's hidden: see logTxt)
            logShowBtn = new IconBtn(appView, {
                x:padding, valign:'bottom', valignOffset:padding, buttonType:'', icon:'scroll-text',
                label:i18n('lbl-log'), tooltip:i18n('tip-log'), visible:false
            }, [{doActivated:() => toggleLog(true)}]);
            logShowBtn.addDomClass('hc-log-show');
            pieceMenu = new pkg.PieceMenu(gameView, {items:menuItems(), onPick:() => {V.menuOpen = false;}});
            autoPilot = pkg.AutoPilot({endTurn, cancelModes, afterTurn:() => gameView.afterTurn()});
            inventory = pkg.InventoryControl({
                logName, endTurn, encumbranceShown, afterTurn:() => gameView.afterTurn()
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
                    // (What your pieces doing things by themselves have to say, else what you're in
                    // the middle of or pointing at: see AutoPilot.js and StatusText.js)
                    const status = statusText(autoPilot.status());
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
            
            new PlainText(hdrView, {text:ICON_SEPARATOR});
            
            // (End Turn is the turn, in the info panel: see TurnBtn)
            // (On while the camera's following the selected piece: see update)
            centerBtn = new ToggleIconBtn(hdrView, {
                icon:'locate-fixed', label:i18n('lbl-center'), tooltip:i18n('tip-center')
            }, [{doActivated:toggleFollow}]);
            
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
        
        /*  Called once per frame, as the board is drawn: updates the header and overlays,
            and offers a new game once the core is destroyed. */
        update: () => {
            const gameOver = game.over;
            
            centerBtn.setOn(V.following());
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
            // A menu beside the board (see BoardModes.js), with no piece selected or the game
            // over, is gone
            if (pkg.boardModes[V.mode?.id]?.menu && (!sel || gameOver)) V.mode = null;
            // What to do to a fixture, beside it, while that's being chosen (the useChoice
            // mode: see Use): a menu made for each choice, of the actions the selected piece
            // can do to it then.
            const useChoice = V.mode?.id === 'useChoice' ? V.mode : null;
            if (actionMenu && actionMenu.choice !== useChoice) {
                actionMenu.destroy();
                actionMenu = null;
            }
            if (useChoice && !actionMenu) {
                actionMenu = makeActionMenu(sel, useChoice);
                actionMenu.choice = useChoice;
            }
            if (actionMenu) {
                actionMenu.refresh();
                actionMenu.placeNear(...V.shownAt(useChoice.x, useChoice.y), V.cam.size);
                actionMenu.setVisible(true);
            }
            // What to throw, beside the selected piece, while that's being chosen (the
            // throwChoice mode: see Throw)
            const throwChoice = V.mode?.id === 'throwChoice';
            if (throwMenu && !throwChoice) {
                throwMenu.destroy();
                throwMenu = null;
            }
            if (throwChoice && !throwMenu) throwMenu = makeThrowMenu(sel);
            if (throwMenu) {
                throwMenu.refresh();
                throwMenu.placeNear(...V.shownAt(sel.x, sel.y), V.cam.size);
                throwMenu.setVisible(true);
            }
            // Which god to pray to, likewise (the prayChoice mode: see Pray)
            const prayChoice = V.mode?.id === 'prayChoice';
            if (prayMenu && !prayChoice) {
                prayMenu.destroy();
                prayMenu = null;
            }
            if (prayChoice && !prayMenu) prayMenu = makePrayMenu(sel);
            if (prayMenu) {
                prayMenu.refresh();
                prayMenu.placeNear(...V.shownAt(sel.x, sel.y), V.cam.size);
                prayMenu.setVisible(true);
            }
            // Which of your pieces to select, under the name in the info panel (the partyChoice
            // mode: see PartyBtn)
            const partyChoice = V.mode?.id === 'partyChoice';
            if (partyMenu && !partyChoice) {
                partyMenu.destroy();
                partyMenu = null;
            }
            if (partyChoice && !partyMenu) partyMenu = makePartyMenu();
            if (partyMenu) {
                partyMenu.refresh();
                partyMenu.setX(infoPanel.x + HUD_VALUE_X);
                partyMenu.setY(infoPanel.y + infoPanel.selected.y + infoPanel.partyBtn.y + infoPanel.partyBtn.height);
                partyMenu.setVisible(true);
            }
            // Throwing what's run out (the last of it gone): attack mode ends
            if (V.mode?.id === 'attack' && V.mode.throwingId != null && !V.throwing()) V.mode = null;
            
            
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
        
        stepInto: (p, x, y) => stepInto(p, x, y),
        
        newGame: () => {
            stopNav('');
            gameOverShown = false;
            endModes();
            game.reset();
            centerOn(false);
        },
        
        /*  Replaces this game with the saved one. If the save can't be used (it's cleared, or
            kept to try again: see PersistenceManager.restore), this game carries on, a dialog
            says why, and then the maps are shown to choose one to play instead. */
        loadSave: () => {
            const problem = persistenceMgr.restore();
            if (problem) {
                openAckMsgDialog(i18n('dlg-restore-failed-title'),
                    i18n(persistenceMgr.hasSave() ? 'dlg-restore-kept-msg' : 'dlg-restore-failed-msg', problem));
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
            // (linked: the maps it may go to, see Maps.loadMap)
            const {linked, ...mapDef} = gameMap;
            game.mapDef = mapDef;
            game.mapDefs = {...linked};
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
            settingsDialog.show(game.seed);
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
                const attacking = V.mode?.id === 'attack',
                    throwing = (attacking && V.mode.throwingId != null) || V.mode?.id === 'throwChoice';
                if ((k === 'f' && attacking && !throwing) || (k === 't' && throwing)) {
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
                    selectPiece(mine[(i + (e.shiftKey ? mine.length - 1 : 1)) % mine.length]);
                    return;
                }
                // In attack mode (or throwing), ending the turn keeps it: for the points back,
                // then the attack, without Esc and F again.
                const endKey = k === ' ' || k === '.' || k === 'Numpad5';
                if (attacking && endKey) {
                    handled();
                    const mode = V.mode;
                    endTurn();
                    if (!game.over) {
                        V.mode = mode;
                        draw();
                    }
                    return;
                }
                // (Choosing something, keys don't move it or open its menu)
                if (V.mode) return;
                if (k === 'Enter') {
                    // Opens the selected piece's menu, its first item focused; but on the
                    // turn, focused, it's End Turn's (see TurnBtn)
                    if (game.getSelected() && e.target !== infoPanel?.turnBtn.getIDE()) {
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
