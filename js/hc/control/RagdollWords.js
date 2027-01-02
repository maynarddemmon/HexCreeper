/*  What the Inventory calls things, and the board's menus, in words (split out of
    RagdollControl.js). Both say these: a wound (pkg.woundText), a Use (useWords), what a ladder
    would leave to climb (ladderText) and a god to pray to (prayTip).
    
    pkg.ragdollWords({snap}) gives the words for a piece's Inventory, as its sentences say them (see
    RagdollControl's verbs): snap, what there is to show (see RagdollSnapshot.js). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:V, Slots, capitalize:cap} = pkg,
        {game} = V,
        {VERBS, cellKey, useKey} = pkg.verbs,
        
        // Where the sentence's field goes in the words round it (see fieldOf)
        FIELD = '\u0001';
    
    /*  Wound w (see Vitals.js, Wounds), to show: "cut, 4.5 HP", "critical cut, 6 HP",
        and if First Aid has treated it, saying so. (Maynard, 12-19: App's, here so the
        Inventory's Treat says it so too.) */
    pkg.woundText = w => {
        const text = i18n(w.isCrit ? 'wound-crit' : 'wound', pkg.Damage.namesOf(w.type).wound, Math.round(10 * w.amount) / 10);
        return w.treated ? i18n('wound-treated', text) : text;
    };
    
    /*  What piece p doing the Use action name at (x, y) (see Fixtures.useActions) is
        called, and what it does: {label, tip}, as the board's Use menu and the
        Inventory (Maynard, 12-19: a fixture's card, a corpse's, a piece of yours'
        heading) both say it. */
    pkg.useWords = (p, x, y, name) => {
        const f = game.fixtureAt(x, y), kind = f ? game.fixtureType(f) : null, {SkillUses} = pkg,
            who = () => pkg.logText.logName(game.whoOf(game.pieceAt(x, y) ?? p), false),
            treat = game.treatOf(name),
            wound = treat ? (game.pieceAt(x, y)?.wounds ?? []).find(w => w.id === treat.woundId) : null,
            corpse = name.startsWith(SkillUses.BUTCHER) ?
                game.groundAt(x, y)?.inventory.items.find(it => it.id === Number(name.slice(SkillUses.BUTCHER.length))) : null;
        let label, tip;
        if (name === 'rouse') {
            [label, tip] = [i18n('btn-rouse'), i18n('tip-rouse', game.pieceAt(x, y)?.name ?? '')];
        } else if (wound) {
            const item = pkg.items.get(treat.kind)?.name ?? treat.kind,
                {chance, crit, fumble} = game.treatOdds(p, wound), [min, max] = game.treatHeal(p, treat.kind, wound.type);
            const untrained = game.bindShare(p) !== null;
            label = i18n('btn-treat', cap(item), pkg.woundText(wound));
            tip = untrained ? i18n('tip-bind', who(), pkg.woundText(wound), item, min, max) : i18n('tip-treat', who(), pkg.woundText(wound), item, chance, min, max, Math.floor(crit), Math.floor(fumble));
        } else if (name === 'pick-pocket') {
            [label, tip] = [i18n('btn-pick-pocket'), i18n(game.isUnaware(game.pieceAt(x, y)) ? 'tip-pick-pocket' : 'tip-pick-pocket-flank', who(), game.pickPocketChance(p, game.pieceAt(x, y)))];
        } else if (name === 'pick-lock') {
            [label, tip] = [i18n('btn-pick-lock'), i18n('tip-pick-lock', kind.name,
                game.checkChance(p, pkg.SKILL_LOCKPICKING, f.lockDifficulty ?? 0), Math.round(game.lockPickBreak(p)))];
        } else if (name === 'take-ladder') {
            [label, tip] = [i18n('btn-take-ladder'), i18n('tip-take-ladder')];
        } else if (name === 'roll-bed') {
            [label, tip] = [i18n('btn-roll-bed'), i18n('tip-roll-bed')];
        } else if (name === 'pull-lever') {
            [label, tip] = [i18n('btn-pull-lever'), i18n('tip-pull-lever', game.mapAt(x, y).elevators.get(f.works).name)];
        } else if (name === 'harvest') {
            [label, tip] = [i18n('btn-harvest'), i18n('tip-harvest', kind.name,
                game.checkChance(p, pkg.SKILL_HARVESTING, kind.harvest.difficulty))];
        } else if (corpse) {
            [label, tip] = [i18n('btn-butcher', game.itemName(corpse)), i18n('tip-butcher', game.itemName(corpse),
                game.checkChance(p, pkg.SKILL_BUTCHERING, pkg.species.get(corpse.remainsOf.species).butchered.difficulty))];
        } else if (name.startsWith('teleporter-')) {
            [label, tip] = [i18n('btn-' + name), i18n('tip-' + name)];
        } else {
            [label, tip] = [kind.actions[name].label, i18n('tip-use-action', kind.actions[name].label, kind.name)];
        }
        return {label, tip};
    };
    
    /*  What setting up the ladder piece p holds at t (see Ladders.ladderTargets) would leave to
        climb there, in words (the board's mode and the Inventory both say it). */
    pkg.ladderText = (p, t) => {
        const {wall, left, chance} = game.ladderLeaves(p, t), high = pkg.formatHeight(wall);
        return left ? i18n('status-ladder-left', high, pkg.formatHeight(left), chance) : i18n('status-ladder-all', high);
    };
    
    /*  What praying to god (its id) is, for piece p, in words: what the god is, and whether
        an altar next to p is its (the piece menu's Pray… and the Inventory's say it). */
    pkg.prayTip = (p, id) => {
        const g = pkg.gods.get(id),
            kind = i18n('pray-god-kind', i18n('pray-power-' + g.power), g.order, g.ethos),
            domains = g.domains.join(', '),
            here = game.altarsBy(p).some(f => f.god === id);
        return i18n(here ? 'tip-pray-god-altar' : 'tip-pray-god', g.name, kind, domains ? domains + '.' : '');
    };
    
    pkg.ragdollWords = ({snap}) => {
        const
            // ---- Where things are ----
            /*  Where a hex is from p, in words (dir: see DIRS): "under you", "east of you". */
            ofYou = dir => dir < 0 ? i18n('say-of-here') : i18n('say-of', i18n('dir-' + dir)),
            
            /*  The hex of the cell, or the fixture, key names ('cell:x,y', 'use:x,y'), or
                null. */
            hexOf = key => snap.hexes.find(h => cellKey(h.x, h.y) === key || useKey(h.x, h.y) === key) ?? null,
            
            /*  What the cell key names is called, as something to take liquid from: what
                lies there's ("stream"), else "ground"; or the fixture it names ("font",
                "altar of Charthex"). */
            cellName = key => {
                const h = hexOf(key), f = h && key.startsWith('use:') ? game.fixtureAt(h.x, h.y) : null,
                    at = h && !f ? game.fluidAt(h.x, h.y, 'soak', true) : null;
                return f ? said(game.fixtureName(f)) : (at ? at.name : i18n('inv-ground-name')).toLowerCase();
            },
            
            /*  What's to be lit where key names, as cellName and phrase say it (Maynard, 12-23:
                "the 5 wood scraps east of you"), or null if there's nothing. */
            litName = key => {
                const h = hexOf(key), fuel = h ? game.lightable(h.x, h.y, key.startsWith('use:') ? 'fixture' : null) : null;
                return fuel ? game.fuelName(fuel) : null;
            },
            
            /*  A name as it's said in a sentence: "altar of Charthex". */
            said = name => name.charAt(0).toLowerCase() + name.slice(1),
            
            /*  Whether verb, with item it as its role end, is done to one of a stack: soaking
                (Maynard, 12-26: it wasn't clear; see Absorbents.playerSoak). */
            soaksOne = (verb, role, it) => verb === 'soak' && role === 'tgt' && it?.count > 1,
            
            /*  The thing key names, as its sentence says it, which tells two of a kind apart
                (Maynard, 12-19: two canteens): an item, where it is ("the canteen in your
                backpack", "the flask in your right hand", "the flask on the goblin corpse
                north-east of you", "the vial in the chest west of you"); a cell, what's
                there to take from, as a source ("the stream east of you"), or its ground,
                as a target ("the ground east of you"), and a fixture there (Maynard,
                12-22), itself ("the altar of Charthex east of you"). */
            phrase = (key, role, verb = null) => {
                if (key.startsWith('cell:') || key.startsWith('use:')) {
                    const h = hexOf(key), where = h ? ofYou(h.dir) : '',
                        lit = verb === 'cook' ? i18n('say-fire') : verb === 'light' ? role === 'src' ? i18n('say-fire') : litName(key) : null;
                    if (lit) return i18n('say-the', lit, where);
                    if (h?.hole && key.startsWith('cell:') && role === 'tgt') return i18n('say-the', h.hole, where);
                    return role === 'src' || key.startsWith('use:') ? i18n('say-the', cellName(key), where) : i18n('say-ground', where);
                }
                const info = snap.items.get(+key.slice(5));
                if (!info) return '';
                // (Two said the same, both canteens in the same pack: what's in each too,
                // "the canteen in your backpack (0.9 L water)", "... (empty)")
                const said = placeOf(info),
                    twin = [...snap.items.values()].some(x => x !== info && x.kind === info.kind && placeOf(x) === said);
                return twin && info.flask ? i18n('say-holding', said, info.liquidText ?? i18n('say-empty')) :
                    soaksOne(verb, role, info.item) ? i18n('say-one-of', said) : said;
            },
            
            /*  Where the item info is of is, as phrase says it. */
            placeOf = info => {
                const it = info.item, name = game.itemName(it),
                    parent = typeof info.parent === 'number' ? snap.items.get(info.parent)?.item : null,
                    inside = parent ? game.itemName(parent) : '';
                let retval;
                if (info.mine) {
                    const on = it.at?.length ? Slots.parse(it.at[0]).owner : null;
                    retval = on?.startsWith('item:') ? i18n('say-on-your', name, inside) :
                        it.at?.length ? i18n(it.held || game.inHand(it) ? 'say-in-your' : 'say-on-your', name, game.slotLabel(it)) :
                        parent ? i18n('say-in-your', name, inside) : i18n('say-your', name);
                } else {
                    const top = String(info.top), where = ofYou(snap.holders.get(info.top)?.dir ?? -1),
                        [fx, fy] = top.startsWith('fixture:') ? pkg.hex.cellOf(top.slice(8)) : [],
                        fixture = fx != null ? game.fixtureAt(fx, fy) : null;
                    // (What's worn on something, or on what's left of a creature: on it)
                    retval = parent ? i18n(it.at?.length || game.itemKind(parent).category === 'remains' ? 'say-on-the' : 'say-in-the',
                            name, inside, where) :
                        fixture ? i18n('say-in-the', name, game.fixtureType(fixture).name.toLowerCase(), where) :
                        i18n('say-on-ground', name, where);
                }
                return retval;
            },
            
            /*  Where the item a row is for is, in words (top: the section's ref it's in;
                parent: the item it's in, if any; title: that section's title): "on your
                right hand", "held, left hand", "on the leather belt", "in the backpack",
                "carried as it is", "on the ground (east)", "carried by Ana". */
            whereOf = (it, top, parent, title) => {
                let retval;
                if (top === 'piece') {
                    const on = it.at?.length ? Slots.parse(it.at[0]).owner : null;
                    retval = on?.startsWith('item:') ? i18n('rag-where-on-item', parent ? game.itemName(parent) : '') :
                        it.held ? i18n('rag-where-held', game.slotLabel(it)) :
                        on ? i18n('rag-where-on', game.slotLabel(it)) :
                        parent ? i18n('rag-where-in', game.itemName(parent)) : i18n('rag-where-loose');
                } else if (parent) {
                    retval = it.at?.length ? i18n('rag-where-on-item', game.itemName(parent)) :
                        i18n('rag-where-in', game.itemName(parent));
                } else {
                    retval = title;
                }
                return retval;
            },
            
            // ---- Sentences (see RagdollControl's verbs, say) ----
            /*  The end act (see verbs) still lacks, 'src' or 'tgt', or null. (Of the game's verbs,
                some have no other end: see Verbs.js.) */
            askOf = act => !act.src ? 'src' : !act.tgt && VERBS[act.verb]?.tgt !== null ? 'tgt' : null,
            
            /*  words, with {name}s in them, as a sentence's parts: each of those as fills has it (a
                part, or a list of them), the rest {text}. And parts in words, what's yet to be
                chosen in brackets. */
            partsOf = (words, fills) => words.split(/(\{\w+\})/).filter(Boolean)
                .flatMap(part => /^\{\w+\}$/.test(part) ? fills[part.slice(1, -1)] : {text:part}),
            textOf = parts => parts.map(part => part.filled === false ? '[' + part.text + ']' : part.text).join(''),
            
            /*  The part for an end, role: text, what it is, with pre, if it's only pointed at; or, if
                text is null, hole (an i18n key) in its place, with ask, if it's the one to choose
                next. */
            slotOf = (role, text, pre, hole, ask) => text === null ? {slot:role, text:i18n(hole), filled:false, ask} : {slot:role, text, filled:true, pre},
            
            /*  How much, as the sentence's field has it (Maynard, 12-20: see Ragdoll's
                _renderSay): {before, after (the words round it, in words, its place FIELD
                marks), per (how many of ml, see the verbs' say, one of it is), step (how
                many of it the arrow keys move by)}. */
            fieldOf = (words, per, step) => {
                const [before, after = ''] = words.split(FIELD);
                return {before, after, per, step};
            };
        
        return {ofYou, hexOf, cellName, litName, said, soaksOne, phrase, whereOf, askOf, partsOf, textOf, slotOf, fieldOf, FIELD};
    };
})(hc);
