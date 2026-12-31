/*  The character sheet (see CharacterSheet.js) for one of your pieces, and for the character a
    new game is to start with: what it shows of the game, and what it does.
    
    pkg.CharacterControl(deps) makes one, for the App: deps are app (the root view, that the
    sheet's in), inventory (the Inventory's workings: see InventoryControl.js) and
    selectPiece(q) (selects your piece q: see App.js). It gives:
        open(p, tab, at)                       the sheet for your piece p
        create(gameMap, onConfirm, onCancel)   the sheet to make a character with, for a new game
                                               in gameMap
        last()                                 the last character made, or null */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:V, STORAGE_KEYS, statusText:{encumbranceWord}, logText:{logName}} = pkg,
        {game, draw} = V;
    
    pkg.CharacterControl = ({app, inventory, selectPiece}) => {
        let sheet = null; // (made when it's first shown)
        
        const
            // The last character you created, to start the next from (see create), if the
            // browser will keep it
            last = () => {
                try {
                    return JSON.parse(localStorage.getItem(STORAGE_KEYS.character) ?? 'null');
                } catch {
                    return null;
                }
            },
            remember = ch => {
                try {
                    localStorage.setItem(STORAGE_KEYS.character, JSON.stringify(ch));
                } catch {
                    // Ignore.
                }
            },
            
            /*  The character sheet for your piece p (see CharacterSheet: Maynard, 12-18, its
                Character, Skills, Traits, Inventory, Quests and Personae, a tab each), at tab
                ('character', 'skills', 'traits', 'inventory', 'quests' or 'personae'): with points to
                spend, for levelling; its Inventory at the hex at.hex, if given (see
                InventoryControl's options). */
            open = (p, tab = 'character', at = {}) => {
                // (The menu closes, if it's open, rather than show behind it.)
                V.menuOpen = false;
                draw();
                sheet ??= new pkg.CharacterSheet(app);
                // (Titled with its name: Maynard, 12-18, its species on the page)
                const title = () => logName(game.whoOf(p), true);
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
                        open(q, sheet.getTab());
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
                    describe:pkg.describePiece,
                    // (What its needs, its load and what it has equipped do to its stats: see
                    // Needs.statVars)
                    needsStats:q => {
                        const needs = game.hasNeeds(q) ? game.needsStats(q) : null,
                            load = game.encumbranceStats(q), gear = game.gearStats(q);
                        if (!needs && !load && !gear) return null;
                        return Object.fromEntries(pkg.STATS.map(s => [s, (needs?.[s] ?? 0) + (load?.[s] ?? 0) + (gear?.[s] ?? 0)]));
                    },
                    needsWhy:q => i18n('sheet-stat-needs', [
                        game.needWords(q), encumbranceWord(q),
                        ...game.equipment(q).filter(it => game.itemKind(it).equip?.stats && !game.isBroken(it)).map(it => game.itemLabel(it))
                    ].filter(Boolean).join(', ')),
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
                    // (What you're doing, and the log of it, its turns as days: see Quests.js)
                    quests:() => ({
                        active:game.activeQuests(),
                        log:game.questLog.map(e => ({
                            ...e, when:pkg.dayText(e.at), left:e.left === null ? null : pkg.dayText(e.left)
                        }))
                    }),
                    // (Everybody it's talked to, and what was said: see Talks.js; and what's
                    // been learned, whoever's selected: see Quests.loreKnown)
                    personae:() => [
                        ...game.talkedWith(p).map(who => ({...who, type:'person', key:who.id, met:who.lines[0].at})),
                        ...game.loreKnown().map(({id, title, text, at}) => ({id, type:'lore', key:'lore:' + id, name:title, text, met:at}))
                    ],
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
                gameMap's rules and character block), starting from the last you created.
                onConfirm(ch) is called with it (and it's remembered for next time); onCancel if
                you cancel. */
            create = (gameMap, onConfirm, onCancel) => {
                sheet ??= new pkg.CharacterSheet(app);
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
                sheet.show(null, {
                    create:last(),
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
                    describe:(q, what) => inRules(() => pkg.describePiece(q, what)),
                    // (What its backgrounds give it, only to see: Maynard, 12-18, its Inventory)
                    inventory:q => {
                        const opts = inventory.viewOptions(q);
                        return {...opts, describe:() => inRules(opts.describe), load:() => inRules(opts.load)};
                    },
                    onConfirm:ch => {
                        remember(ch);
                        onConfirm(ch);
                    },
                    onCancel
                });
            };
        
        return {open, create, last};
    };
})(hc);
