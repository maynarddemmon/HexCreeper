/*  The Inventory's workings as a figure (Maynard, 12-16: the Ragdoll, see
    Ragdoll.js), for your piece p: what it wears and holds, as its doll (each part a
    region with a box for each of its slots, where its doll's layout puts it: see Dolls.js,
    dollParts), the seven hexes (its own cell and the six next to it) and what's in each,
    and what's in each thing; where each thing can be dragged (what it would do there, for
    how many action points, or why it can't), and doing it. Each thing's actions, their
    tooltips and doing them are InventoryControl's (see optionsFor).
    
    pkg.ragdollOptions(p, opts) gives what Ragdoll's open takes: opts are
    InventoryControl's for p (see optionsFor; viewOnly, no hexes). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:V, Slots, capitalize:cap} = pkg,
        {game} = V,
        {VERBS, cellKey, useKey} = pkg.verbs,
        
        // What can be begun with a kind of thing (see Verbs.verbThing), on its card: each
        // [verb, the end it would be] (Maynard, 12-19)
        CELL_STARTS = [['fill', 'src'], ['soak', 'src'], ['drink', 'src'], ['pour', 'tgt'], ['wring', 'tgt'], ['light', 'tgt'], ['light', 'src'], ['cook', 'tgt']],
        STARTS = {
            flask:[['pour', 'src'], ['fill', 'tgt'], ['drink', 'src'], ['steep', 'tgt']],
            absorbent:[['soak', 'tgt'], ['wring', 'src'], ['drink', 'src']],
            cell:CELL_STARTS,
            fixture:CELL_STARTS,
            // (Maynard, 12-19: done to the piece itself, at once)
            food:[['eat', 'src'], ['cook', 'src'], ['steep', 'src']],
            // (Maynard, 12-23: see Recipes.js)
            herb:[['steep', 'src']],
            // (Maynard, 12-23: see Lighting.js)
            lighter:[['light', 'src']], torch:[['light', 'tgt']], flame:[['light', 'src'], ['snuff', 'src']],
            'lying-flame':[['snuff', 'src']], blade:[['cut', 'src']],
            liquid:[['drink', 'src']]
        },
        
        // A box's name, by its slot's id, where it isn't what's after the dot (or before
        // it, for "x.*": "chest"); Maynard, 12-15: a hand's are "holding", "worn" and
        // "ring"
        BOX_NAMES = {hold:'rag-box-hold', 'hand.*':'rag-box-worn', 'finger.*':'rag-box-ring'},
        
        // Slots there are no boxes for: the blood sac's (Maynard, 12-15), and pockets
        // (what they're part of holds what's in them: see Reach.holdingParts)
        HIDDEN = new Set(['body_fluid', 'pocket']),
        
        // The cells around a piece, by direction (see Reach.reachHolders: -1 its own)
        DIRS = [-1, 0, 1, 2, 3, 4, 5],
        
        // Where the sentence's field goes in the words round it (see fieldOf)
        FIELD = '\u0001',
        
        /*  A box's name, for a slot with this id (see BOX_NAMES). */
        boxName = id => BOX_NAMES[id] ? i18n(BOX_NAMES[id]) :
            (id.endsWith('.*') ? id.slice(0, -2) : id.includes('.') ? id.split('.')[1] : id).replaceAll('_', ' '),
        
        /*  The name of a part of a doll (its item kind's), at path: of a pair, which side
            (see Slots.sideOf), spelled out ("right arm": Maynard, 12-16, not "R arm"). */
        partName = (kind, path) => {
            const name = pkg.items.get(kind)?.name ?? kind,
                side = Slots.sideOf(path + '|');
            return side === null ? name : i18n('rag-part-' + side, name);
        },
        
        /*  Item it's color, for its glyph: as it shows on the ground, else its material's,
            else (a liquid) its main fluid's, as spilled; or null. */
        colorOf = it => {
            const kind = game.itemKind(it),
                main = game.isLiquid(it) ? Object.entries(it.parts ?? {}).sort((a, b) => b[1] - a[1])[0]?.[0] : null,
                of = main ? pkg.items.get(main) ?? kind : kind;
            return of.groundIcon?.color ?? pkg.solids.getMaterial(of.material)?.color ?? of.spill?.color ?? null;
        },
        
        /*  Two letters for what's named name, for its glyph: two words' first letters
            ("LS", a long sword), or one word's first two ("Da", a dagger). */
        abbr = name => {
            const words = String(name).split(/[\s'-]+/).filter(Boolean);
            return words.length > 1 ? (words[0][0] + words[1][0]).toUpperCase() :
                cap((words[0] ?? '?').slice(0, 2));
        };
    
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
    
    pkg.ragdollOptions = (p, opts) => {
        const {why, afterAction, afterTurn, cost, logName} = opts.shared;
        
        // What describe found last (see it), which the targets and drops go by
        let snap = null;
        
        const
            // ---- Verbs' words (Maynard, 12-19: see the verbs below, and Verbs.js) ----
            /*  The end act (see verbs) still lacks, 'src' or 'tgt', or null. */
            askOf = act => !act.src ? 'src' : (act.verb === 'put' || act.verb === 'treat' || act.verb === 'pray' || act.verb === 'ladder' || VERBS[act.verb]?.tgt) && !act.tgt ? 'tgt' : null,
            
            /*  Where a hex is from p, in words (dir: see DIRS): "under you", "east of you". */
            ofYou = dir => dir < 0 ? i18n('say-of-here') : i18n('say-of', i18n('dir-' + dir)),
            
            /*  The hex of the cell, or the fixture, key names ('cell:x,y', 'use:x,y'), or
                null. */
            hexOf = key => snap?.hexes.find(h => cellKey(h.x, h.y) === key || useKey(h.x, h.y) === key) ?? null,
            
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
            
            /*  How likely act, cooking something on a fire, is to go well (see Cooking.cookOdds). */
            cookOdds = act => {
                const {x, y} = game.verbThing(p, act.tgt);
                return game.cookOdds(p, game.verbThing(p, act.src).item, x, y);
            },
            
            /*  Light… on the card of what lies on a hex and burns, or of a chest that does
                (Maynard, 12-23): its cell's, as the verbs' starts says (see them). */
            litStarts = key => {
                const info = key.startsWith('item:') ? snap?.items.get(+key.slice(5)) : null,
                    h = info ? snap.hexes.find(x => x.ground !== null && x.ground === info.top && info.parent === info.top) :
                        key.startsWith('use:') && !game.verbThing(p, key) ? hexOf(key) : null,
                    burns = h && game.fuelOn(h.x, h.y).some(({it}) => it === (info?.item ?? game.fixtureAt(h.x, h.y))),
                    cell = burns ? cellKey(h.x, h.y) : null;
                return cell && game.verbFits(p, 'light', 'tgt', game.verbThing(p, cell)) ? [{
                    verb:'light', role:'tgt', key:cell, label:i18n('btn-verb-light-tgt'), tip:i18n('tip-verb-light-tgt', litName(cell)),
                    problem:why(game.verbProblem(p, 'light', null, cell))
                }] : [];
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
                const info = snap?.items.get(+key.slice(5));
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
            
            /*  What the view needs of the item a row is for (see InventoryControl's row: its
                label, actions and the rest), with: kind (its kind's id), glyph ({color, text,
                count}), description, where (in words), at (its slots, if it's on p),
                parent (the item it's in, or the section's ref), top (that section's ref),
                mine (p carries it), worn (on p, not in a hand nor only held), held (only
                held, to carry it), inHand, corpse (worn on a corpse, or what's left of
                something: it's unequipped there first), stores (it holds things: a
                container, or something with pockets), stackable (more of its kind can join
                it, Maynard, 12-20: see stackPlan), innate, isLiquid (it's a liquid),
                liquidText (what's in a flask, in words, if anything), burns (a torch's turns
                left, or null), cooks (food on a fire's, in words, or null), and contents (what's
                in it: [ids], not what's on it, if p wears it). */
            infoOf = (row, top, parent, title) => {
                const it = row.item, kind = game.itemKind(it), mine = top === 'piece',
                    liquid = row.flask ? game.liquidIn(it) : null;
                return {
                    ...row, kind:it.kind,
                    // (Its icon, Maynard, 12-16; its letters till that's drawn)
                    glyph:{color:colorOf(it), icon:row.icon, text:abbr(kind.name ?? it.kind), count:it.count > 1 ? it.count : null},
                    description:kind.description ?? '',
                    // (What it resists, worn: a ring of fire; and what armor made of it would, a hide)
                    resists:pkg.Damage.describe(game.itemResistance(it)),
                    hideResists:kind.category === 'material' ? pkg.Damage.describe(game.hideOf(it)?.resistance ?? null) : '', gear:[...fightText(it), gearText(kind.equip)].filter(Boolean).join(' · '), where:whereOf(it, top, parent, title),
                    at:mine && it.at?.length ? [...it.at] : [], parent:parent?.id ?? top, top, mine,
                    worn:mine && !!it.equipped && !it.held && !game.inHand(it), held:mine && !!it.held,
                    inHand:mine && game.inHand(it), corpse:!mine && !!it.equipped,
                    stores:!!kind.inventory || game.holdingParts(it).length > 0, innate:!!kind.innate,
                    stackable:kind.stack > 1 && !kind.fluid,
                    isLiquid:!!kind.fluid,
                    liquidText:liquid ? game.itemLabel(liquid) : null,
                    burns:kind.lights || kind.lit ? game.decayTurnsLeft(it) : null,
                    cooks:it.cooking && it.cooking.state !== 'over' ? i18n('rag-cook-' + it.cooking.state, it.cooking.left) : null,
                    contents:row.rows.filter(r => r.item && !(mine && r.item.at)).map(r => r.id)
                };
            },
            
            /*  What item it does to what it hits, and stops, new, in words ([text...]: Maynard,
                12-24, to tell a fine one from a plain one by): a weapon's damage, a shield's or
                armor's armor, with how well it's made (see Quality.js). */
            fightText = it => {
                const {equip} = game.itemKind(it), more = game.qualityOf(it)?.damage ?? 0;
                return [
                    equip?.damage ? i18n('rag-damage', Object.entries(equip.damage).map(([type, [lo, hi]], i) =>
                        `${Math.max(0, lo + (i ? 0 : more))}–${Math.max(0, hi + (i ? 0 : more))} ${pkg.Damage.namesOf(type).name}`).join(', ')) : null,
                    pkg.Damage.typesIn().some(t => game.itemArmor(it, t)) ? i18n('rag-armor',
                        pkg.Damage.describe(Object.fromEntries(pkg.Damage.typesIn().map(t => [t, game.itemArmor(it, t)])))) : null
                ].filter(Boolean);
            },
            
            /*  What equip (an item kind's) does for skills, stats and footing, worn (crampons), in
                words, or ''. */
            gearText = equip => [
                ...Object.entries(equip?.skills ?? {}).map(([id, n]) =>
                    i18n(equip.untrained ? 'rag-gear-untrained' : 'rag-gear-skill', pkg.skills.get(id)?.name ?? id, (n > 0 ? '+' : '') + n)),
                ...Object.entries(equip?.stats ?? {}).map(([s, n]) => i18n('rag-gear-skill', i18n('stat-' + s), (n > 0 ? '+' : '') + n)),
                equip?.grip && equip.grip.slip !== 1 ? i18n('rag-grip-slip', Math.round(100 * (1 - equip.grip.slip))) : '',
                equip?.grip && equip.grip.moveCost !== 1 ? i18n('rag-grip-cost', equip.grip.moveCost) : ''
            ].filter(Boolean).join(' · '),
            
            /*  What there is to show (see Ragdoll's open): {doll, hexes, items
                (by id: see infoOf), holders (by ref: what's in each thing, each section's:
                {ref, title, items (the ids of what's in it, at the top), open, totals,
                capacity, note, shop, source, place (things can be put there), party, name (a
                piece of yours'), gold (what your pieces carry: names in their color), dir (its
                hex's)}), sources (by ref)}; kept for the targets and drops. */
            describe = () => {
                const sections = opts.describe(),
                    items = new Map(), holders = new Map(), sources = new Map(),
                    // (Every row, and what's in it, by id)
                    walk = (rows, top, parent, title) => {
                        for (const row of rows) {
                            if (!row.item) continue;
                            const info = infoOf(row, top, parent, title);
                            items.set(row.id, info);
                            if (row.container) {
                                holders.set(row.id, {
                                    ref:row.id, title:row.label, items:info.contents, open:true,
                                    totals:{count:row.count, weight:row.weightText, volume:row.volumeText},
                                    capacity:game.holdingLimits(row.item).limits.capacity
                                });
                            }
                            walk(row.rows, top, row.item, title);
                        }
                    };
                for (const s of sections) {
                    if (s.group) {
                        // (Your pieces next to p: each its own)
                        for (const m of s.rows) {
                            holders.set(m.id, {
                                ref:m.id, title:m.label, name:pkg.logText.logName(game.whoOf(game.pieces.get(+m.id.slice(6))), true), items:m.rows.filter(r => r.item).map(r => r.id), open:true,
                                party:true, place:true, gold:true,
                                totals:{count:m.count, weight:m.weightText, volume:m.volumeText}
                            });
                            walk(m.rows, m.id, null, i18n('rag-where-party', m.label));
                        }
                        continue;
                    }
                    holders.set(s.ref, {
                        ref:s.ref, title:s.title, items:s.rows.filter(r => r.item).map(r => r.id), open:s.open,
                        totals:s.totals, note:s.note ?? null, shop:!!s.shop, takeAll:s.takeAll ?? null, source:s.source ?? null,
                        place:s.place !== false, gold:!!s.gold
                    });
                    if (s.source) sources.set(s.source.ref, s.source);
                    walk(s.rows, s.ref, null, s.ref === 'piece' ? '' : s.title);
                }
                // (A character being created, only to see, isn't anywhere: no hexes)
                const hexes = opts.viewOnly ? [] : hexesOf(holders), doll = dollOf(items);
                snap = {doll, hexes, items, holders, sources, cells:new Map(), uses:new Map()};
                // Each hex's cell, as a thing (Maynard, 12-19: its ground, to pour onto, and
                // what lies there, to take from; see Verbs.verbThings), a fixture's there or not
                // (Maynard, 12-22: a font's hid it; the fixture's a row of its own, see uses),
                // by its hex's dir: {key, dir, label ("Ground", or what's there to take from:
                // "Stream"), title (that and which way it is: Maynard, 12-20, its row's, over
                // what's on its ground, "Ground (east)", "Stream (here)"), liquid (that, in
                // words: "water"), volumeText (how much), where (as its sentence says it: see
                // phrase), section (the ref of the hex's section it's shown in: its ground's,
                // or none)}
                const things = opts.viewOnly ? [] : game.verbThings(p);
                for (const h of hexes) {
                    const key = cellKey(h.x, h.y);
                    // (Not where nothing's to be got at, a wall, unless there's a fixture to pour onto)
                    if (!(h.reach || things.some(t => t.key === useKey(h.x, h.y))) || !things.some(t => t.key === key)) continue;
                    const at = game.reachesLiquid(p, h.x, h.y) ? game.fluidAt(h.x, h.y, game.hasAbsorbent(p) ? 'soak' : 'drink', true) : null,
                        ref = h.dir < 0 ? 'ground' : 'near:' + h.x + ',' + h.y,
                        label = at ? at.name : h.hole ? cap(h.hole) : i18n('inv-ground-name');
                    snap.cells.set(h.dir, {
                        key, dir:h.dir, label, title:h.dir < 0 ? i18n('inv-fixture-here', label) : i18n('inv-fixture-near', label, h.label),
                        liquid:at ? game.liquidName(game.liquidOfShares(at.shares, 1)) : null,
                        volumeText:at ? pkg.formatVolume(at.ml) : '',
                        where:phrase(key, at ? 'src' : 'tgt'), section:h.sections.includes(ref) ? ref : null
                    });
                }
                // What's there to Use, by its hex's dir (Maynard, 12-19: a row of its own, its
                // card with what can be done to it): a fixture you know of that can be acted on
                // (a door, a chest), harvested (a mushroom patch) or taken down (a ladder:
                // Maynard, 12-31) or pulled (a lever), or a teleporter that can be
                // switched; or (Maynard, 12-22) one to pour onto, or take from, or pray at, an
                // altar, a font (see Verbs.verbThings): {key ('use:x,y'), dir, x, y, label (its
                // name), icon, state (in words: "shut, locked", "on", "defiled", "holy water"),
                // volumeText (how much it holds, if it does), where ("east of you"), title (its
                // name and which way it is, "Door (north-west)"), section (the ref of the hex's
                // section it's shown in: a chest's own, else its ground's, else none)}
                for (const h of opts.viewOnly ? [] : hexes) {
                    const f = game.fixtureAt(h.x, h.y), kind = f ? game.fixtureType(f) : null,
                        t = game.teleporterAt(h.x, h.y),
                        acted = !!kind && (Object.keys(kind.actions ?? {}).length > 0 || !!kind.harvest || !!kind.ladder || kind.lever && !!f.works),
                        switched = !acted && !!t?.switchable && (!game.cellsInSight() || game.gameMap.seenCells.has(game.key(h.x, h.y)));
                    const poured = things.some(t => t.key === useKey(h.x, h.y));
                    if (!acted && !switched && !poured) continue;
                    const own = 'fixture:' + h.x + ',' + h.y, ground = h.dir < 0 ? 'ground' : 'near:' + h.x + ',' + h.y,
                        fixed = acted || poured, held = fixed && kind.holds ? game.fluidAt(h.x, h.y, 'soak') : null,
                        label = fixed ? game.fixtureName(f) : i18n('rag-use-teleporter');
                    snap.uses.set(h.dir, {
                        key:useKey(h.x, h.y), dir:h.dir, x:h.x, y:h.y, label,
                        icon:!fixed ? 'orbit' : f.inventory ? 'package' : kind.harvest ? 'sprout' : kind.ladder ? 'ladder' : acted ? 'door-closed' :
                            game.isAltar(f) ? 'sparkles' : kind.holds ? 'droplet' : 'package',
                        state:held ? game.liquidName(game.liquidOfShares(held.shares, 1)) : fixed ? game.fixtureDescription(f).join(', ') : i18n(t.on ? 'rag-use-on' : 'rag-use-off'),
                        volumeText:held ? pkg.formatVolume(held.ml) : '',
                        where:ofYou(h.dir), title:h.dir < 0 ? i18n('inv-fixture-here', label) : i18n('inv-fixture-near', label, h.label),
                        // (One to pour onto, before the ground's, not on it)
                        section:h.sections.includes(own) ? own : !poured && h.sections.includes(ground) ? ground : null
                    });
                }
                return snap;
            },
            
            /*  The seven hexes, p's own cell first, then round it (see DIRS): each {dir, x,
                y, label, short (its label, for the hex itself: '' for p's own), ground (its
                ground's ref, if things can go there), down (too far below to get at what's
                there: only to put things), hole (its name, if it's one: what's put there is
                gone, Maynard, 12-31), party (the ref of the piece of yours there, if
                there is one: Maynard, 12-26, what's put on its hex is given to it, not put on
                the ground under it), wall (a wall, nothing there to get at: Maynard,
                12-16, a building's too, ground too high to climb onto), blocked (what's in
                the way there, if that's all there is, a door that's shut or a tree: its
                name), reach (p can get at something there), sections (the refs of what's
                there: its ground, or what's to drink there where nothing can be put; a
                chest, a piece of yours), source (whether there's something to drink, or
                fill from, a font's too)}.
                Each section gets its hex's dir. */
            hexesOf = holders => {
                const around = game.neighbors(p.x, p.y),
                    tops = game.reachHolders(p, {empty:true});
                return DIRS.map(dir => {
                    const [x, y] = dir < 0 ? [p.x, p.y] : around[dir],
                        groundRef = dir < 0 ? 'ground' : 'near:' + x + ',' + y,
                        here = tops.filter(t => t.dir === dir && t.ref !== 'piece'),
                        ground = here.find(t => t.ref === groundRef),
                        fixture = here.find(t => t.ref.startsWith('fixture:')),
                        party = here.find(t => t.ref.startsWith('party:')),
                        label = dir < 0 ? i18n('rag-hex-here') : i18n('dir-' + dir),
                        // (What's spilled there, where nothing can be put; its section
                        // InventoryControl's describe makes)
                        spring = !ground && holders.get(groundRef)?.source ? holders.get(groundRef) : null,
                        // (A fixture you know of there, and whether it's in the way: a door
                        // that's shut, a tree, a font)
                        f = game.fixtureAt(x, y),
                        inWay = !!f && game.fixtureBlocks(x, y),
                        // (A font there: Maynard, 12-16, its cell a wall till then)
                        font = game.holdsAt(x, y) && game.inReach(p, x, y);
                    const hole = ground?.hole ? game.holeName(x, y) : null;
                    // (Somewhere to put things with nothing there yet: a section of its own)
                    if (ground && !holders.has(groundRef)) {
                        holders.set(groundRef, {
                            ref:groundRef, title:dir < 0 ? i18n('inv-ground') : i18n('inv-fixture-near', hole ? cap(hole) : i18n('inv-ground'), label),
                            items:[], open:true, totals:null, note:hole ? 'inv-hole' : ground.down ? 'inv-below' : null, place:true
                        });
                    }
                    // (Named for what's there to drink: "Bloodstain (south-west)")
                    if (spring) spring.title = spring.source.title;
                    const refs = [ground || spring ? groundRef : null, fixture?.ref, party?.ref].filter(ref => ref && holders.has(ref));
                    for (const ref of refs) holders.get(ref).dir = dir;
                    const reach = here.length > 0 || !!spring || font;
                    return {
                        dir, x, y, label, short:dir < 0 ? '' : i18n('rag-dir-' + dir),
                        ground:ground ? groundRef : null, down:!!ground?.down, hole, party:refs.includes(party?.ref) ? party.ref : null,
                        wall:!reach && !inWay && (game.isWallRecord(game.terrainAt(x, y)) ||
                            (game.isOpen(x, y) && game.climbBarred(p, p.x, p.y, x, y))),
                        blocked:!reach && inWay ? game.fixtureType(f).name : null,
                        reach, sections:refs,
                        source:!!holders.get(groundRef)?.source || (font && !!game.fluidAt(x, y, 'soak'))
                    };
                });
            },
            
            /*  p's doll, as drawn (see Ragdoll): {regions, a part each that has boxes,
                in its doll's order: [{path, label (what's written on it: its name, or its one
                box's), title, row, col, cols (where its
                doll's layout has it, of how many places in its row: see Dolls.js), parent
                (the path of the part it's on that's drawn, or null), lost (p has lost it: see
                Dolls.losePart), boxes:[{ref, id, tag (its name, on its outline: '' if the
                region's named for it), title}]}]; added (the slots what p wears adds: a belt's,
                to hang things from), each {ref, id, tag, title, anchor (the box it goes after:
                one its item's in)}, in order; use (what's in each box: ref → item id)}. The
                doll faces you: of a pair of parts, the right one's boxes go from the outside
                in, left to right (its kind's slots in order), the left one's the other way. */
            dollOf = items => {
                const parts = game.dollParts(p), layout = game.dollLayout(p) ?? [],
                    table = game.slotTable(p), use = game.slotUse(p),
                    place = new Map(), seen = {};
                layout.forEach((kinds, row) => kinds.forEach((kind, col) => {
                    if (kind === null) return;
                    const n = seen[kind] = (seen[kind] ?? -1) + 1,
                        part = parts.filter(x => x.kind === kind)[n];
                    if (part && !place.has(part.path)) place.set(part.path, [row, col, kinds.length]);
                }));
                // (What the layout leaves out: a row of its own, under the rest)
                const left = parts.filter(part => !place.has(part.path) && part.slots.some(s => !HIDDEN.has(s.id)));
                left.forEach((part, col) => place.set(part.path, [layout.length, col, left.length]));
                const regions = [];
                for (const part of parts) {
                    const own = part.slots.filter(s => !HIDDEN.has(s.id));
                    if (!own.length) continue;
                    const [row, col, cols] = place.get(part.path),
                        side = Slots.sideOf(part.path + '|'),
                        single = own.length === 1,
                        title = partName(part.kind, part.path),
                        // (A box named as its part is named for it: "right arm", not "right arm (arm)")
                        boxes = own.map(s => ({
                            ref:s.ref, id:s.id, tag:single ? '' : boxName(s.id),
                            title:single || boxName(s.id) === (pkg.items.get(part.kind)?.name ?? part.kind) ? title :
                                i18n('rag-box-title', title, boxName(s.id))
                        }));
                    if (side === 1) boxes.reverse();
                    // (Named for its one box, if it has only one: "floating", "waist")
                    const label = single ? (side === null ? boxName(own[0].id) : i18n('rag-part-' + side, boxName(own[0].id))) : title;
                    regions.push({path:part.path, label, title, row, col, cols, parent:null, lost:part.lost, boxes});
                }
                // (The part it's on that's drawn: not the doll's root, which holds the rest)
                const root = parts[0]?.path;
                for (const r of regions) {
                    let up = r.path;
                    while (up.includes('/') && !r.parent) {
                        up = up.slice(0, up.lastIndexOf('/'));
                        if (up !== root && regions.some(x => x.path === up)) r.parent = up;
                    }
                }
                // What's worn adds: by depth, so what's on what's added comes after it
                const shown = new Set(regions.flatMap(r => r.boxes.map(b => b.ref))), added = [];
                for (const s of [...table].sort((a, b) => a.depth - b.depth)) {
                    if (!s.owner.startsWith('item:') || HIDDEN.has(s.id)) continue;
                    const owner = items.get(+s.owner.slice(5)),
                        anchor = owner?.at.find(ref => shown.has(ref));
                    if (!anchor || (use.get(s.ref) && game.itemKind(use.get(s.ref)).innate)) continue;
                    added.push({
                        ref:s.ref, id:s.id, tag:boxName(s.id), anchor,
                        title:i18n('rag-box-on', boxName(s.id), owner.name)
                    });
                    shown.add(s.ref);
                }
                return {regions, added, use:new Map([...use].map(([ref, it]) => [ref, it.id]))};
            },
            
            // ---- Where things go ----
            
            /*  The name of the hole whose ground is ref, if it's one, or null. */
            holeAt = ref => snap.hexes.find(h => h.ground === ref)?.hole ?? null,
            
            /*  Where the holder ref names is, in words, as somewhere to put something: "in
                the backpack", "on the ground here", "on the ground (east)" (not a piece of
                yours: see moveTo). */
            placeName = ref => {
                const holder = snap.holders.get(ref);
                return typeof ref === 'number' ? i18n('rag-place-in', snap.items.get(ref)?.name ?? '') :
                    ref === 'ground' ? i18n('rag-place-here') :
                    ref.startsWith('near:') ? i18n(holeAt(ref) ? 'rag-place-hole' : 'rag-place-ground', snap.hexes.find(h => h.ground === ref)?.label ?? '', holeAt(ref)) :
                    i18n('rag-place-in', (holder?.title ?? '').replace(/^./, c => c.toLowerCase()));
            },
            
            /*  What dragging the thing info is (see infoOf) into the holder ref names would
                do (ref: 'ground', 'near:x,y', a fixture's, a piece of yours', or a
                container's id): {problem (see Reach.js and Equipment.js), cost, text(name)
                (what it would do to what's named name, in words), notes ([] here),
                run(count) (does it: no more than count of a stack, if given; returns whether
                it did), action (for how many: 'drop' or 'transfer', if it asks), ref, how
                (what it is, for its sentence, Maynard, 12-19, see the verbs' put: 'off',
                'offGive', 'drop', 'give', 'put')}. What p wears comes off for it, and what it
                holds is let go of. */
            moveTo = (info, ref) => {
                const {id} = info,
                    // (To a piece of yours, given: Maynard, 12-26, said so)
                    to = typeof ref === 'string' && ref.startsWith('party:') ? snap.holders.get(ref)?.name ?? '' : null;
                let plan;
                if (info.worn) {
                    plan = {
                        problem:game.takeOffProblem(p, id, ref), cost:game.takeOffCost(p, id, ref), how:to === null ? 'off' : 'offGive',
                        text:name => to === null ? i18n('rag-to-off', name, placeName(ref)) : i18n('rag-to-off-give', name, to), run:() => game.playerTakeOff(p, id, ref)
                    };
                } else if (ref === 'ground' && info.mine) {
                    plan = {
                        problem:game.dropProblem(p, id), cost:game.dropCost(p), text:name => i18n('rag-to-drop', name),
                        run:n => game.playerDrop(p, id, n), action:'drop', how:'drop'
                    };
                } else {
                    plan = {
                        problem:game.transferProblem(p, id, ref), cost:game.transferCost(p),
                        text:name => to === null ? i18n('rag-to-put', name, placeName(ref)) : i18n('rag-to-give', name, to),
                        run:n => game.playerTransfer(p, id, ref, n), action:'transfer', how:to === null ? 'put' : 'give'
                    };
                }
                return {notes:holeAt(ref) ? [i18n('rag-note-hole')] : [], ref, ...plan};
            },
            
            /*  What equipping the thing info is into the slot ref (see
                Equipment.equipPlan) would do, as moveTo's: with notes, saying where what
                comes off for it goes (Maynard, 12-15: over to where else it can be worn,
                put away, or dropped). What's in a shop is bought and equipped at once
                (Maynard, 12-16: see Trade's buyEquipProblem), how many of a stack asked. */
            equipTo = (info, ref) => {
                const {id, item:it} = info, buying = info.actions.buy != null,
                    problem = buying ? game.buyEquipProblem(p, id, ref) : game.equipAtProblem(p, id, ref),
                    plan = problem && problem !== 'ap' ? null : game.equipPlan(p, it, ref),
                    where = plan ? game.slotLabel({kind:it.kind, at:plan.slots.map(s => s.ref)}) : '',
                    avoid = new Set(plan?.slots.map(s => s.ref) ?? []);
                return {
                    problem, ref, ...buying ? {
                        cost:game.buyEquipCost(p, id), run:n => game.playerBuyEquip(p, id, ref, n), action:'buyEquip',
                        how:plan?.hold ? 'buyHold' : 'buyEquip',
                        text:name => i18n(plan?.hold ? 'rag-to-buy-hold' : 'rag-to-buy-equip', name, where, info.price)
                    } : {
                        cost:game.equipAtCost(p, id), run:() => game.playerEquipAt(p, id, ref), how:plan?.hold ? 'hold' : 'equip',
                        text:name => i18n(plan?.hold ? 'rag-to-hold' : 'rag-to-equip', name, where)
                    },
                    notes:(plan?.off ?? []).map(x => {
                        const over = game.moveOverFor(p, x, avoid), name = cap(game.itemLabel(x));
                        return over ? i18n('rag-off-over', name, game.slotLabel({kind:x.kind, at:over.map(s => s.ref)})) :
                            game.stowCount(p, x, {hands:true, avoid, leaving:it}) >= x.count ? i18n('rag-off-away', name) :
                            i18n('rag-off-drop', name);
                    })
                };
            },
            
            /*  What dropping the thing info is on the box for the slot ref would do (as
                moveTo's): into what's there, if that holds things and it fits (Maynard,
                12-15: a container fills by default), else equipped there, in its place;
                if neither, why it doesn't fit in it. */
            slotPlan = (info, ref, replace = false) => {
                const there = snap.items.get(snap.doll.use.get(ref));
                // (What's in a shop is only equipped there: bought, see equipTo. With replace,
                // one thing, not a stack, is equipped there in place of what's there: Maynard,
                // 12-16, Shift as it's dropped)
                if (there && there.id !== info.id && there.stores && info.actions.buy == null && !(replace && !info.stack)) {
                    const into = moveTo(info, there.id);
                    if (!into.problem) {
                        // (Saying Shift would equip it there instead, if it would)
                        if (!info.stack && !equipTo(info, ref).problem) into.hint = i18n('rag-shift-replace', there.name);
                        return into;
                    }
                    const equip = equipTo(info, ref);
                    return equip.problem ? into : equip;
                }
                return equipTo(info, ref);
            },
            
            /*  What dropping the thing info is on what p carries (Maynard, 12-16: its list,
                Carrying) would do, as moveTo's: what's in a shop, buy it (as Buy does: see
                Trade.js); what's anywhere else round it, take it (as Take does); what it
                wears or holds, put it away (as Unequip or Put away do: Maynard, 12-16); or
                null, for what it has put away already. */
            carryPlan = info => {
                const {id} = info;
                return info.actions.buy != null ? {
                    problem:game.buyProblem(p, id), cost:game.takeCost(p), notes:[], ref:'piece', action:'buy', how:'buy',
                    text:name => i18n('rag-to-buy', name, info.price), run:n => game.playerBuy(p, id, n)
                } : info.mine ? (info.item.equipped ? {
                    problem:game.equipProblem(p, id, true), cost:game.equipCostOf(p, info.item), notes:[], ref:'piece', how:'stow',
                    text:name => i18n(info.held ? 'rag-to-stow' : 'rag-to-unequip', name), run:() => game.playerEquip(p, id, true)
                } : null) : {
                    problem:game.takeProblem(p, id), cost:game.takeCost(p), notes:game.diveItem(p, id) ? [i18n('tip-dive', game.diveChance(p))] : [], ref:'piece', action:'take', how:'take',
                    text:name => i18n('rag-to-take', name), run:n => game.playerTake(p, id, n)
                };
            },
            
            /*  What dropping the thing info is on the shop ref names would do, as moveTo's
                (Maynard, 12-19: sell it, as Sell does, there, see Trade.js; a shop that buys
                it, the one Sell sells to), or null. */
            sellPlan = (info, ref) => {
                const {id} = info;
                return info.mine && info.actions.sell != null && game.shopFor(p, info.item)?.ref === ref ? {
                    problem:game.sellProblem(p, id), cost:game.transferCost(p), notes:[], ref, action:'sell', how:'sell',
                    text:name => i18n('rag-to-sell', name, info.price), run:n => game.playerSell(p, id, n)
                } : null;
            },
            
            /*  What dropping the thing info is on the stack onto (its id) would do, as
                moveTo's (Maynard, 12-20: the two combined, as many as that has room for, see
                Reach.playerStack): for another of its kind, not a container, not equipped,
                not in a shop; else null. (Of a kind, but not to stack, soaked or going off
                sooner, or full: why not.) */
            stackPlan = (info, onto) => {
                const {id} = info, there = snap.items.get(onto);
                return there && there.id !== id && there.kind === info.kind && there.stackable && !there.stores && !there.item.equipped &&
                    !snap.holders.get(there.top)?.shop ? {
                        problem:game.stackProblem(p, id, onto), cost:game.stackCost(p, id, onto), notes:[], ref:onto, action:'stack',
                        how:'stack', text:name => i18n('rag-to-stack', name, phrase('item:' + onto, 'tgt')),
                        run:n => game.playerStack(p, id, onto, n)
                    } : null;
            },
            
            /*  What dropping the thing info is on the target key names would do (see
                Ragdoll: 'slot:<ref>', a box; 'hex:<dir>', a hex's ground; 'item:<id>',
                a container, or a stack of its kind (Maynard, 12-20: see stackPlan);
                'holder:<ref>', a chest, a shop (to sell it: Maynard, 12-19) or a
                piece of yours; 'holder:piece', what p carries, see carryPlan), as moveTo's;
                or null if there's nothing there. What's in a shop goes only to what p
                carries, bought, or onto a box, bought and equipped (Maynard, 12-16: see
                equipTo). */
            planFor = (info, key, replace = false) => {
                const i = key.indexOf(':'), type = i < 0 ? key : key.slice(0, i), v = key.slice(i + 1);
                let plan = null;
                if (key === 'holder:piece') {
                    plan = carryPlan(info);
                } else if (type === 'holder' && snap.holders.get(v)?.shop) {
                    plan = sellPlan(info, v);
                } else if (info.actions.buy != null && type !== 'slot') {
                    plan = null;
                } else if (type === 'slot') {
                    plan = slotPlan(info, v, replace);
                } else if (type === 'hex') {
                    const ground = snap.hexes.find(h => h.dir === +v)?.ground;
                    plan = ground ? moveTo(info, ground) : null;
                } else if (type === 'item') {
                    plan = snap.items.get(+v)?.stores ? moveTo(info, +v) : stackPlan(info, +v);
                } else if (type === 'holder') {
                    plan = moveTo(info, v);
                }
                return plan;
            },
            
            /*  A plan's feedback, for the thing info is: {ok, warn (something comes off for
                it), text (what it would do, and for how many points: its tooltip; what Shift
                would do instead, if it says)}. */
            feedback = (info, plan) => plan.problem ? {ok:false, warn:false, text:why(plan.problem, info.item)} : {
                ok:true, warn:plan.notes.length > 0,
                text:[i18n('rag-tip', plan.text(info.name), cost(plan.cost)), ...plan.notes, plan.hint ?? ''].join(' ').trim()
            },
            
            // ---- Put (Maynard, 12-19: Move… as a verb, said as the rest are; Take, Drop,
            // Equip, Buy, Sell and the rest Put with one end implied) ----
            
            /*  Every place there is to put something (see planFor's keys): what p carries,
                each box, each hex's ground, each container, each stack (Maynard, 12-20: to
                put more of its kind with, see stackPlan), and each chest, shop (to sell to)
                and piece of yours round it. */
            putPlaces = () => {
                const out = ['holder:piece'];
                for (const r of snap.doll.regions) if (!r.lost) for (const b of r.boxes) out.push('slot:' + b.ref);
                for (const b of snap.doll.added) out.push('slot:' + b.ref);
                for (const h of snap.hexes) if (h.ground) out.push('hex:' + h.dir);
                for (const [ref, holder] of snap.holders) {
                    // (Not what's in a shop's stock: what holds things there's for sale)
                    if (typeof ref === 'number' ? snap.items.get(ref)?.stores && !snap.holders.get(snap.items.get(ref).top)?.shop :
                        holder.shop || holder.place &&
                        (ref.startsWith('fixture:') || ref.startsWith('party:'))) {
                        out.push(typeof ref === 'number' ? 'item:' + ref : 'holder:' + ref);
                    }
                }
                for (const [id, info] of snap.items) {
                    if (info.stackable && !info.stores && !info.item.equipped && !snap.holders.get(info.top)?.shop) out.push('item:' + id);
                }
                return out;
            },
            
            /*  What kind of place key names is (see putPlaces): 'piece', 'slot', 'hex',
                'item' (a container), 'stack' (Maynard, 12-20: see stackPlan), 'shop', 'party',
                'holder' (a chest); or null if it isn't there. */
            placeKind = key => {
                const i = key.indexOf(':'), type = key.slice(0, i), v = key.slice(i + 1),
                    holder = type === 'holder' ? snap.holders.get(v) : null;
                return key === 'holder:piece' ? (snap.holders.has('piece') ? 'piece' : null) :
                    type === 'slot' ? (snap.doll.regions.some(r => !r.lost && r.boxes.some(b => b.ref === v)) ||
                        snap.doll.added.some(b => b.ref === v) ? 'slot' : null) :
                    type === 'hex' ? (snap.hexes.find(h => h.dir === +v)?.ground ? 'hex' : null) :
                    type === 'item' ? (snap.items.get(+v)?.stores ? 'item' : snap.items.get(+v)?.stackable ? 'stack' : null) :
                    !holder ? null : holder.shop ? 'shop' : holder.party ? 'party' :
                    v.startsWith('fixture:') && holder.place ? 'holder' : null;
            },
            
            /*  Whether the box for the slot key names ('slot:<ref>') is a hand's, to hold
                things. */
            holdSlot = key => Slots.parse(key.slice(5)).id === Slots.HOLD,
            
            /*  Where the place key names is, as Put's sentence says it, as plan (what's put
                there would do, if it's known) has it: "into the backpack on your back",
                "onto the ground east of you", "into the chest west of you", "your head" (a
                box, to equip on), "Ana" (a piece of yours, to give to). */
            putPhrase = (key, plan = null) => {
                const kind = placeKind(key), v = key.slice(key.indexOf(':') + 1), holder = snap.holders.get(v);
                // (A box with a container in it, filled: into that)
                return kind === 'slot' && typeof plan?.ref === 'number' ? i18n('say-into-it', phrase('item:' + plan.ref, 'tgt')) :
                    kind === 'slot' ? i18n('say-your', game.slotLabel({kind:'', at:[v]})) :
                    kind === 'hex' && snap.hexes.find(h => h.dir === +v)?.hole ?
                        i18n('say-into-it', i18n('say-the', snap.hexes.find(h => h.dir === +v).hole, ofYou(+v))) :
                    kind === 'hex' ? i18n('say-onto-it', i18n('say-ground', ofYou(+v))) :
                    kind === 'item' ? i18n('say-into-it', phrase(key, 'tgt')) :
                    kind === 'stack' ? phrase(key, 'tgt') :
                    kind === 'party' ? holder.title :
                    kind === 'holder' ? i18n('say-into-it', i18n('say-the',
                        game.fixtureType(game.fixtureAt(...pkg.hex.cellOf(v.slice(8)))).name.toLowerCase(), ofYou(holder.dir ?? -1))) :
                    '';
            },
            
            /*  Why the thing info can't be put in the place key names (see planFor), to
                leave it out of what could be (what's there already, what can't ever go
                there): true. */
            putNever = (info, key, plan) => !plan || info.innate || info.isLiquid ||
                (placeKind(key) === 'slot' ? !['', 'ap'].includes(plan.problem) || info.corpse :
                    ['there', 'loop', 'nowhere', 'missing', 'worn', 'player', 'over', 'unlike'].includes(plan.problem)),
            
            /*  What could be the end act (Put) still lacks, as the verbs' ends says (see
                them): where its thing could go (each place's, as targets has them, fb, too),
                or what could go where it is to go (Take…: not what p carries). */
            putEnds = act => {
                const ask = askOf(act), map = new Map();
                if (ask === 'tgt') {
                    const info = snap.items.get(+act.src.slice(5));
                    for (const key of putPlaces()) {
                        const plan = planFor(info, key), kind = placeKind(key);
                        if (!plan) continue;
                        map.set(key, {
                            ok:!plan.problem, text:plan.problem ? why(plan.problem, info.item) : '', fb:feedback(info, plan),
                            label:i18n(['put', 'off', 'drop'].includes(plan.how) ? (kind === 'hex' ? 'btn-end-put-here' : 'btn-end-put-in') :
                                'btn-end-put-' + plan.how)
                        });
                    }
                } else {
                    const piece = placeKind(act.tgt) === 'piece';
                    for (const info of snap.items.values()) {
                        const plan = 'item:' + info.id === act.tgt || (piece && info.mine) ? null : planFor(info, act.tgt);
                        if (putNever(info, act.tgt, plan)) continue;
                        // (Onto a stack, Add: Maynard, 12-20, on what's added, the stack's Add to…)
                        map.set('item:' + info.id, {
                            ok:!plan.problem, text:plan.problem ? why(plan.problem, info.item) : '',
                            label:i18n('btn-end-put-' + plan.how + (plan.how === 'stack' ? '-src' : ''))
                        });
                    }
                }
                return {role:ask, map};
            },
            
            /*  What can be begun putting with the thing or place key names, for its card or
                its heading, as the verbs' starts says (see them), each with key (the end's:
                a hex's cell's ground, 'hex:<dir>'): an item, Put… (Maynard, 12-19, as Move…
                was), and a container, Put into…, a stack, Add to… (Maynard, 12-20: more of its
                kind, see stackPlan); a place, as what it is, "Take…" (what p
                carries), "Equip here…" (an empty box), "Put onto…" (a hex's cell), "Sell…",
                "Give…", "Put into…" (a chest); off, if nothing could go there. */
            putStarts = key => {
                const out = [],
                    start = (role, end, kind, problem, what) => out.push({
                        verb:'put', role, key:end, label:i18n('btn-verb-put-' + (role === 'src' ? 'src' : 'tgt-' + kind)),
                        tip:i18n('tip-verb-put-' + (role === 'src' ? 'src' : 'tgt-' + kind), what), problem
                    }),
                    none = end => [...putEnds({verb:'put', src:null, tgt:end}).map.values()].some(e => e.ok) ? '' :
                        i18n('inv-why-put-none');
                if (opts.viewOnly) return out;
                if (key.startsWith('item:')) {
                    const info = snap.items.get(+key.slice(5));
                    if (!info || info.actions.buy != null) return out;
                    if (!info.innate && !info.isLiquid) start('src', key, null, '', info.name);
                    if (info.stores && !info.corpse) start('tgt', key, 'item', none(key), putPhrase(key));
                    if (placeKind(key) === 'stack' && !info.item.equipped && !snap.holders.get(info.top)?.shop) {
                        start('tgt', key, 'stack', none(key), putPhrase(key));
                    }
                } else if (key.startsWith('cell:')) {
                    const h = hexOf(key), end = h?.ground ? 'hex:' + h.dir : null;
                    if (end) start('tgt', end, 'hex', none(end), putPhrase(end));
                } else {
                    const kind = placeKind(key);
                    if (kind) {
                        start('tgt', key, kind === 'slot' && holdSlot(key) ? 'slot-hold' : kind, none(key),
                            kind === 'slot' ? game.slotLabel({kind:'', at:[key.slice(5)]}) : putPhrase(key));
                    }
                }
                return out;
            },
            
            // ---- Treat (Maynard, 12-19: First Aid, see SkillUses.js, as a verb: something
            // that treats, a bandage, to a piece, yourself or one of yours next to you, the
            // wound chosen in the sentence, the worst first) ----
            
            /*  The kind of what the thing key names is, if it's something p carries that
                treats (a bandage's 'bandage'), and p can treat a wound (see SkillUses.canBind),
                else null. */
            treatKindOf = key => {
                const info = key?.startsWith('item:') ? snap.items.get(+key.slice(5)) : null;
                return info?.mine && game.itemKind(info.item).treat && game.canBind(p) ? info.item.kind : null;
            },
            
            /*  The piece the place key names is, to treat: p ('holder:piece', what it
                carries), or a piece of yours next to it ('holder:party:<id>'); else null. */
            treatPiece = key => key === 'holder:piece' ? p : key?.startsWith('holder:party:') ?
                game.reachHolders(p).find(t => t.ref === key.slice(7))?.holder ?? null : null,
            
            /*  Piece q's wounds what's of kind could treat (any kind p carries, if none's
                given), the worst first: critical ones, then the most HP. */
            woundsFor = (q, kind = null) => (kind ? game.treatable(q, kind, p) : game.treatKinds(p).flatMap(k => game.treatable(q, k, p)))
                .filter((w, i, all) => all.findIndex(x => x.id === w.id) === i)
                .sort((a, b) => Number(!!b.isCrit) - Number(!!a.isCrit) || b.amount - a.amount),
            
            /*  What could be the end act (Treat) lacks, as the verbs' ends says (see them):
                who could be treated with it (p, a piece of yours), or what could treat them. */
            treatEnds = act => {
                const ask = askOf(act), map = new Map();
                if (ask === 'tgt') {
                    const kind = treatKindOf(act.src);
                    for (const key of ['holder:piece', ...[...snap.holders.values()].filter(h => h.party).map(h => 'holder:' + h.ref)]) {
                        const q = treatPiece(key);
                        if (q && game.treatable(q, kind, p).length) {
                            const ok = game.canTreat(p, q, kind);
                            map.set(key, {ok, text:ok ? '' : why('ap'), label:i18n('btn-end-treat-tgt')});
                        }
                    }
                } else {
                    const q = treatPiece(act.tgt), seen = new Set();
                    for (const info of snap.items.values()) {
                        const kind = treatKindOf('item:' + info.id);
                        if (!kind || seen.has(kind) || !q || !game.treatable(q, kind, p).length) continue;
                        seen.add(kind);
                        const ok = game.canTreat(p, q, kind);
                        map.set('item:' + info.id, {ok, text:ok ? '' : why('ap'), label:i18n('btn-end-treat-src')});
                    }
                }
                return {role:ask, map};
            },
            
            /*  What can be begun treating with the thing or place key names, as the verbs'
                starts says: Treat… on what treats (off, if no one round it has a wound it
                treats), and on yourself (Carrying) or a piece of yours (its heading), if it
                has a wound something you carry treats. */
            treatStarts = key => {
                if (opts.viewOnly) return [];
                const kind = treatKindOf(key), q = kind ? null : treatPiece(key), out = [];
                if (kind) {
                    out.push({
                        verb:'treat', role:'src', key, label:i18n('btn-verb-treat-src'), tip:i18n('tip-verb-treat-src', game.itemName(snap.items.get(+key.slice(5)).item)),
                        problem:[...treatEnds({verb:'treat', src:key, tgt:null}).map.values()].length ? '' : i18n('inv-why-treat-none')
                    });
                } else if (q && woundsFor(q).length) {
                    out.push({
                        verb:'treat', role:'tgt', key, label:i18n('btn-verb-treat-tgt'),
                        tip:i18n(q === p ? 'tip-verb-treat-tgt-you' : 'tip-verb-treat-tgt', logName(game.whoOf(q), false)),
                        problem:game.canTreat(p, q) ? '' : why('ap')
                    });
                }
                return out;
            },
            
            /*  act (Treat) as a sentence, as the verbs' say says (see them): "Treat Ana's
                cut, 4.5 HP, with your bandage."; with ml, the id of the wound to treat (the
                worst, if not chosen), choices (the others it could be: {value, text, on}),
                and note (how likely it is to heal it, and by how much); asks (its wound to
                be chosen, there being more than one, so it waits for Do it). */
            treatSay = (act, pre) => {
                const ask = askOf(act), a = pre && ask ? {...act, [ask]:pre, ml:null} : act,
                    kind = a.src ? treatKindOf(a.src) : null, q = a.tgt ? treatPiece(a.tgt) : null;
                if ((a.src && !kind) || (a.tgt && !q)) return null;
                const wounds = q ? woundsFor(q, kind) : [], w = wounds.find(x => x.id === a.ml) ?? wounds[0] ?? null,
                    complete = !!kind && !!w,
                    fills = {
                        tgt:a.tgt ? {slot:'tgt', filled:true, pre:!!pre && ask === 'tgt',
                            text:q === p ? i18n('say-treat-your') : i18n('say-treat-whose', logName(game.whoOf(q), false))} :
                            {slot:'tgt', text:i18n('say-someone'), filled:false, ask:ask === 'tgt'},
                        amt:{slot:'amt', filled:true, pre:!!pre, text:w ? pkg.woundText(w) : i18n('say-treat-wound')},
                        src:a.src ? {slot:'src', text:phrase(a.src, 'src'), filled:true, pre:!!pre && ask === 'src'} :
                            {slot:'src', text:i18n('say-something'), filled:false, ask:ask === 'src'}
                    },
                    parts = i18n(a.tgt ? 'say-treat' : 'say-treat-open').split(/(\{\w+\})/).filter(Boolean)
                        .map(part => /^\{\w+\}$/.test(part) ? fills[part.slice(1, -1)] : {text:part}),
                    problem = complete && !game.canTreat(p, q, kind, w.id) ? why(game.canAfford(p, game.treatCost(p)) ? 'treat' : 'ap') : '',
                    [min, max] = complete ? game.treatHeal(p, kind, w.type) : [0, 0],
                    canAmount = complete && !pre && wounds.length > 1;
                return {
                    parts, text:parts.map(part => part.filled === false ? '[' + part.text + ']' : part.text).join(''),
                    ask:askOf(a), complete, problem, cost:complete ? cost(game.treatCost(p)) : '', most:0, ml:w?.id ?? null,
                    canAmount, asks:canAmount && !problem,
                    choices:canAmount ? wounds.map(x => ({value:x.id, text:pkg.woundText(x), on:x === w})) : null,
                    note:!complete || problem ? '' : game.bindShare(p) !== null ? i18n('say-bind', min, max) : i18n('say-treat-odds', game.treatOdds(p, w).chance, min, max)
                };
            },
            
            // ---- Pray (Maynard, 12-22: an altar's, as the piece menu's: see Prayer.js) ----
            
            /*  The altar the key names ('use:x,y') p can pray at, or null. */
            altarAt = key => {
                const h = key?.startsWith('use:') ? hexOf(key) : null, f = h ? game.fixtureAt(h.x, h.y) : null;
                return game.isAltar(f) && game.inReach(p, h.x, h.y) ? f : null;
            },
            
            /*  What can be begun praying at the thing key names, as the verbs' starts says:
                Pray… on an altar. */
            prayStarts = key => !opts.viewOnly && altarAt(key) ? [{
                verb:'pray', role:'src', key, label:i18n('btn-pray'),
                tip:i18n('tip-pray', pkg.formatAp(game.prayCost(p)), game.gameMap.rules.prayFocusTurns),
                problem:game.canPray(p) ? '' : why('ap')
            }] : [],
            
            /*  Who could be prayed to, as the verbs' ends says ('god:<id>', the altars' by p
                first: see Prayer.prayGods). */
            prayEnds = () => ({
                role:'tgt',
                map:new Map(game.prayGods(p).map(id => ['god:' + id, {
                    ok:game.canPray(p), text:game.canPray(p) ? '' : why('ap'), label:pkg.gods.get(id).name, tip:pkg.prayTip(p, id)
                }]))
            }),
            
            /*  act (Pray) as a sentence, as the verbs' say says: "Pray to Charthex.":
                the altar's god, to begin with (see implied), or another, chosen; asks (it
                waits for Do it, so who can be changed). */
            praySay = (act, pre) => {
                const a = pre ? {...act, tgt:pre} : act, god = a.tgt ? pkg.gods.get(a.tgt.slice(4)) : null;
                if (!altarAt(a.src) || (a.tgt && !god)) return null;
                const slot = god ? {slot:'tgt', text:god.name, filled:true, pre:!!pre} :
                        {slot:'tgt', text:i18n('say-someone'), filled:false, ask:true},
                    parts = i18n('say-pray').split(/(\{\w+\})/).filter(Boolean).map(part => part === '{tgt}' ? slot : {text:part});
                return {
                    parts, text:parts.map(part => part.filled === false ? '[' + part.text + ']' : part.text).join(''),
                    ask:god ? null : 'tgt', complete:!!god, problem:god && !game.canPray(p) ? why('ap') : '',
                    cost:god ? cost(game.prayCost(p)) : '', most:0, ml:0, asks:!!god && !pre && game.canPray(p)
                };
            },
            
            // ---- Set up a ladder (Maynard, 12-31: "It should be possible to setup and take the
            // ladder from the inventory screen"; see Ladders.js, as the piece menu's. Taking it
            // down is a Use: see uses) ----
            
            /*  The ladder the key names, something p carries or can get at, or null. */
            ladderAt = key => {
                const it = key?.startsWith('item:') ? snap?.items.get(+key.slice(5))?.item : null;
                return it && game.itemKind(it).ladder ? it : null;
            },
            
            /*  Where the ladder p holds goes, on the hex the key names ('hex:<dir>': see
                Ladders.ladderTargets), or null. */
            ladderTo = key => {
                const h = key?.startsWith('hex:') ? snap.hexes.find(q => q.dir === +key.slice(4)) : null;
                return h ? game.ladderTargets(p, true).find(t => t.x === h.x && t.y === h.y) ?? null : null;
            },
            
            /*  Whether t (see ladderTo) is down from p, where the ladder would be let down to. */
            ladderDown = t => t.at.x === t.x && t.at.y === t.y,
            
            /*  What can be begun with the ladder the key names, as the verbs' starts says: Set
                up…; off, saying why, if it's not in p's hand, or there's nowhere for it. */
            ladderStarts = key => {
                const it = opts.viewOnly || snap?.items.get(+key.slice(5))?.actions.buy != null ? null : ladderAt(key);
                return it ? [{
                    verb:'ladder', role:'src', key, label:i18n('btn-verb-ladder-src'), tip:i18n('tip-ladder'), problem:why(game.ladderProblem(p, it))
                }] : [];
            },
            
            /*  Where it could go, as the verbs' ends says: the hexes round p. */
            ladderEnds = () => ({
                role:'tgt',
                map:new Map(snap.hexes.map(h => ['hex:' + h.dir, ladderTo('hex:' + h.dir)]).filter(([, t]) => t).map(([key, t]) => [key, {
                    ok:game.canSetLadder(p), text:game.canSetLadder(p) ? '' : why('ap'), label:i18n(ladderDown(t) ? 'btn-end-ladder-down' : 'btn-end-ladder'),
                    tip:pkg.ladderText(p, t)
                }]))
            }),
            
            /*  act (ladder) as a sentence, as the verbs' say says: "Lean the ladder in your
                right hand on the wall east of you." */
            ladderSay = (act, pre) => {
                const a = pre ? {...act, tgt:pre} : act, it = ladderAt(a.src), t = it && a.tgt ? ladderTo(a.tgt) : null;
                if (!it || game.ladderProblem(p, it) || (a.tgt && !t)) return null;
                const where = t ? ofYou(+a.tgt.slice(4)) : '', fills = {
                        src:{slot:'src', text:phrase(a.src, 'src'), filled:true},
                        tgt:t ? {slot:'tgt', text:i18n(ladderDown(t) ? 'say-ground' : 'say-wall', where), filled:true, pre:!!pre} :
                            {slot:'tgt', text:i18n('say-something'), filled:false, ask:true}
                    },
                    parts = i18n(t && ladderDown(t) ? 'say-ladder-down' : 'say-ladder').split(/(\{\w+\})/).filter(Boolean)
                        .map(part => /^\{\w+\}$/.test(part) ? fills[part.slice(1, -1)] : {text:part});
                return {
                    parts, text:parts.map(part => part.filled === false ? '[' + part.text + ']' : part.text).join(''),
                    ask:t ? null : 'tgt', complete:!!t, problem:'', cost:t ? cost(game.actionCost(p)) : '', most:0, ml:0,
                    note:t ? pkg.ladderText(p, t) : ''
                };
            },
            
            // ---- Use (Maynard, 12-19: what the board's Use does, done from the Inventory,
            // each at once, nothing to choose) ----
            
            /*  Where the thing key names is, and what can be done to it with Use (see
                Fixtures.useActions): {x, y, names}: what's there to Use ('use:x,y': a
                fixture's actions, Pick Lock, Harvest, a teleporter switched), a corpse
                ('item:<id>': Butcher), a piece of yours ('holder:party:<id>': Rouse); or null. */
            useAt = key => {
                if (opts.viewOnly || !snap) return null;
                const {SkillUses} = pkg;
                let at = null;
                if (key.startsWith('use:')) {
                    const [x, y] = pkg.hex.cellOf(key.slice(4));
                    at = {x, y, names:game.useActions(p, x, y)
                        .filter(n => n !== 'rouse' && n !== 'pick-pocket' && !game.treatOf(n) && !n.startsWith(SkillUses.BUTCHER))};
                } else if (key.startsWith('item:')) {
                    const info = snap.items.get(+key.slice(5)), h = info && !info.mine ?
                        snap.hexes.find(x => x.dir === snap.holders.get(info.top)?.dir) : null;
                    at = h ? {x:h.x, y:h.y, names:game.useActions(p, h.x, h.y).filter(n => n === SkillUses.BUTCHER + info.id)} : null;
                } else if (key.startsWith('holder:party:')) {
                    const q = treatPiece(key);
                    at = q ? {x:q.x, y:q.y, names:game.useActions(p, q.x, q.y).filter(n => n === 'rouse')} : null;
                }
                return at;
            },
            
            /*  Drops the thing id on the target key names (see planFor), no more than count
                of a stack, if given (with replace, one thing on a box in place of what's
                there: see slotPlan): {done (whether it did), text (what it did, or why it
                couldn't, in words)}. */
            dropAt = (id, key, count, replace = false) => {
                const info = snap?.items.get(id), plan = info ? planFor(info, key, replace) : null;
                if (!plan) return {done:false, text:''};
                if (plan.problem) return {done:false, text:why(plan.problem, info.item)};
                // (Of a stack, how many go: no more than count, nor than fit)
                const fits = plan.action === 'stack' ? game.stackCount(p, id, plan.ref)?.fits :
                        plan.action ? game.moveCount(p, id, plan.ref)?.fits : null,
                    text = plan.text(game.itemLabel(info.item, Math.min(count ?? Infinity, fits ?? info.item.count))),
                    done = plan.run(count);
                if (done) afterTurn();
                afterAction();
                return {done, text:done ? [text + '.', ...plan.notes].join(' ') : ''};
            },
            
            /*  How much, as the sentence's field has it (Maynard, 12-20: see Ragdoll's
                _renderSay): {before, after (the words round it, in words, its place FIELD
                marks), per (how many of ml, see the verbs' say, one of it is), step (how
                many of it the arrow keys move by)}. */
            fieldOf = (words, per, step) => {
                const [before, after = ''] = words.split(FIELD);
                return {before, after, per, step};
            },
            
            /*  act (Put) as a sentence, as the verbs' say says (see them): with ml, of a
                stack, how many of it (no more than fit: see InventoryControl's quantity),
                and count (it's how many, not how much); asks (it's whole, but how many of a
                stack's to be chosen, so it waits for Do it: Maynard, 12-19, in place of
                the dialog that asked). */
            putSay = (act, pre) => {
                const ask = askOf(act), a = pre && ask ? {...act, [ask]:pre, ml:null} : act,
                    info = a.src ? snap.items.get(+a.src.slice(5)) : null;
                if ((a.src && !info) || (a.tgt && !placeKind(a.tgt))) return null;
                const plan = info && a.tgt ? planFor(info, a.tgt) : null;
                if (info && a.tgt && !plan) return null;
                const complete = !!plan, kind = a.tgt ? placeKind(a.tgt) : null,
                    // (Of a stack: how many, no more than fit)
                    q = plan?.action && info.stack && !plan.problem ? opts.quantity(plan.action, info.id, plan.ref) : null,
                    most = q ? q.fits : info?.item.count ?? 0, n = Math.max(1, Math.min(most, a.ml ?? most)),
                    unit = info?.isLiquid ? game.itemKind(info.item).volume : 1, fine = pkg.fineVolume(),
                    how = plan ? plan.how : a.src || !kind ? 'put' :
                        {piece:'take', shop:'sell', party:'give', stack:'stack', slot:holdSlot(a.tgt) ? 'hold' : 'equip'}[kind] ?? 'put',
                    gold = plan && ['buy', 'buyEquip', 'buyHold', 'sell'].includes(how) ?
                        game.tradePrice(p, info.item, n, how === 'sell' ? 'sell' : 'buy') : null,
                    fills = {
                        // (Of a liquid, as much as that: Maynard, 12-20, "Put 0.9 L of the water…",
                        // typed in mL, as Pour's)
                        amt:{slot:'amt', filled:true, pre:!!pre,
                            text:q ? i18n('say-count', info.isLiquid ? pkg.formatVolume(unit * n) : n) : '',
                            field:!q ? null : info.isLiquid ? fieldOf(i18n('say-count', FIELD + ' ' + fine.unit), fine.cm3 / unit, fine.step) :
                                fieldOf(i18n('say-count', FIELD), 1, 1)},
                        src:a.src ? {slot:'src', text:phrase(a.src, 'src'), filled:true, pre:!!pre && ask === 'src'} :
                            {slot:'src', text:i18n('say-something'), filled:false, ask:ask === 'src'},
                        tgt:a.tgt ? {slot:'tgt', text:putPhrase(a.tgt, plan), filled:true, pre:!!pre && ask === 'tgt'} :
                            {slot:'tgt', text:i18n('say-somewhere'), filled:false, ask:ask === 'tgt'},
                        gold:{text:String(gold ?? '')}
                    },
                    // (How many, its own button, the space after it not: a button's own
                    // trailing space doesn't show)
                    // (Equipped in a hand, not on it: a dagger)
                    // (Selling, what's not chosen: no price yet)
                    words = how === 'put' ? 'say-put' : 'say-put-' + how +
                        (['equip', 'buyEquip'].includes(how) && a.tgt && placeKind(a.tgt) === 'slot' && holdSlot(a.tgt) ? '-in' :
                            how === 'sell' && !plan ? '-open' : ''),
                    parts = i18n(words).split(/(\{\w+\})/).filter(Boolean)
                        .flatMap(part => part === '{amt}' ? (q ? [fills.amt, {text:' '}] : []) :
                            /^\{\w+\}$/.test(part) ? [fills[part.slice(1, -1)]] : [{text:part}]),
                    canAmount = complete && !pre && !!q && most >= 2;
                // (Too few to fetch a coin: not sold, see Trade.playerSell)
                const problem = plan?.problem ? why(plan.problem, info.item) : plan && how === 'sell' && gold < 1 ? why('worthless', info.item) : '';
                return {
                    parts, text:parts.map(part => part.filled === false ? '[' + part.text + ']' : part.text).join(''),
                    ask:askOf(a), complete, problem, cost:complete ? cost(plan.cost) : '', most, ml:n, canAmount, count:true,
                    // (Into a hole, it's gone: not till it's said to)
                    asks:(canAmount || complete && !pre && !!holeAt(plan.ref)) && !plan.problem,
                    note:complete && !problem && holeAt(plan.ref) ? i18n('rag-note-hole') : ''
                };
            };
        
        return {
            ...opts,
            describe,
            
            /*  Where the thing id could be dropped: a Map, each target's key (see planFor) →
                its feedback (see feedback), for every box, hex, container and holder there is
                (see describe). */
            targets:id => {
                const info = snap?.items.get(id), out = new Map();
                if (!info) return out;
                // (What p carries, its list: Maynard, 12-16, what's in a shop bought there; a
                // shop, what's yours sold there, Maynard, 12-19)
                for (const key of putPlaces()) {
                    const plan = planFor(info, key);
                    if (plan) out.set(key, feedback(info, plan));
                }
                return out;
            },
            
            /*  What giving the thing id, which p carries, to each of your pieces next to it
                would do (Maynard, 12-26: "a way to transfer items between party members
                directly"): [{key (its target's: see planFor), label ("Give to Ana"), tip,
                problem (why it can't, in words, or '')}]; with none next to it, but others of
                yours somewhere, one, key null, saying so; [] for what can't be given. */
            gives:id => {
                const info = snap?.items.get(id),
                    near = [...snap?.holders.values() ?? []].filter(h => h.party);
                return !info?.mine || info.innate || info.isLiquid || opts.viewOnly ? [] :
                    near.length ? near.map(h => {
                        const key = 'holder:' + h.ref, {ok, text} = feedback(info, planFor(info, key));
                        return {key, label:i18n('btn-give-to', h.name), tip:text, problem:ok ? '' : text};
                    }) : game.allPiecesOf('player').length > 1 ?
                        [{key:null, label:i18n('btn-give'), tip:'', problem:i18n('inv-why-give-near')}] : [];
            },
            
            /*  What dropping the thing id on the target key names would do: its feedback
                (see feedback), or null. */
            target:(id, key, replace = false) => {
                const info = snap?.items.get(id), plan = info ? planFor(info, key, replace) : null;
                return plan ? feedback(info, plan) : null;
            },
            
            drop:dropAt,
            
            /*  Verbs (Maynard, 12-19: see Verbs.js): what's done with one thing to another,
                begun from either end, said as a sentence as it's chosen (see Ragdoll's
                _renderSay), what could be its other end asked of everything in reach (its
                Action column). A thing's key is 'item:<id>' or 'cell:<x>,<y>'; what's being
                done is act, {verb, src, tgt (the keys of its ends, null till chosen), ml (how
                much, if it's been changed)}. */
            /*  What the board's Use does, from the Inventory (Maynard, 12-19): of(key), what
                can be done to the thing key names now (see useAt: 'use:x,y', a fixture or
                teleporter; 'item:<id>', a corpse; 'holder:party:<id>', a piece of yours),
                each {name, label, tip} (see useWords); run(key, name) does it (see
                Fixtures.playerUse), returning whether it did. */
            uses:{
                of:key => {
                    const at = useAt(key);
                    return at ? at.names.map(name => ({name, ...pkg.useWords(p, at.x, at.y, name)})) : [];
                },
                run:(key, name) => {
                    const at = useAt(key), done = !!at && at.names.includes(name) && game.playerUse(p, at.x, at.y, name);
                    if (done) afterTurn();
                    afterAction();
                    return done;
                }
            },
            
            verbs:{
                /*  What can be begun with the thing key names, for its card: [{verb, role
                    (the end it would be: 'src', 'tgt'), label, tip, problem (why it can't,
                    in words, or '')}]. */
                starts:key => {
                    const thing = /^(item|cell|use):/.test(key) ? game.verbThing(p, key) : null;
                    return [...prayStarts(key), ...ladderStarts(key), ...!thing ? [] : STARTS[thing.kind].filter(([verb, role]) => game.verbFits(p, verb, role, thing))
                        .map(([verb, role]) => {
                            // (A cell, to pour onto: its ground; to take from, what's there; or
                            // a fixture, itself)
                            const name = thing.item ? game.itemName(thing.item) :
                                    verb === 'cook' ? i18n('say-fire') : verb === 'light' ? role === 'src' ? i18n('say-fire') : litName(key) :
                                    thing.kind === 'cell' && role === 'tgt' ? i18n('inv-ground-name').toLowerCase() : cellName(key),
                                tip = verb === 'eat' ? opts.tips.eat(name, thing.item.id) :
                                    verb !== 'drink' ? i18n(`tip-verb-${verb}-${role}` + (soaksOne(verb, role, thing.item) ? '-one' : ''), name) :
                                    thing.kind === 'flask' || thing.kind === 'liquid' ? opts.tips.drink(name, thing.item.id) :
                                    thing.kind === 'absorbent' ? opts.tips.suck(name, thing.item.id) :
                                    opts.tips.drinkFrom(phrase(key, 'src'), game.verbSource(thing));
                            return {
                                verb, role, key, label:i18n(`btn-verb-${verb}-${role}`), tip,
                                problem:why(game.verbProblem(p, verb, role === 'src' ? key : null, role === 'tgt' ? key : null))
                            };
                        }), ...litStarts(key), ...putStarts(key), ...treatStarts(key)];
                },
                
                /*  What could be the end act still lacks: {role ('src' or 'tgt'), map (each
                    thing's key → {ok, text (why it can't be, in words), label (its
                    button's: "Pour into", "Fill from")})}; or null if it lacks none. */
                ends:act => {
                    const ask = askOf(act);
                    if (!ask) return null;
                    if (act.verb === 'put') return putEnds(act);
                    if (act.verb === 'treat') return treatEnds(act);
                    if (act.verb === 'pray') return prayEnds();
                    if (act.verb === 'ladder') return ladderEnds();
                    const map = new Map();
                    for (const e of game.verbEnds(p, act.verb, ask, ask === 'src' ? act.tgt : act.src)) {
                        map.set(e.key, {
                            ok:!e.problem, text:why(e.problem),
                            label:i18n(`btn-end-${act.verb}-${ask}` + (ask === 'tgt' && !e.thing.item && !['light', 'cook'].includes(act.verb) ? '-cell' :
                                soaksOne(act.verb, ask, e.thing.item) ? '-one' : ''))
                        });
                    }
                    return {role:ask, map};
                },
                
                /*  act as a sentence, or as it would be with the thing pre names as the end
                    it lacks (a button of the Action column's, pointed at): {parts (in
                    order: {text}, or a slot's, {slot ('src', 'tgt', 'amt'), text, filled, ask
                    (it's the end to choose next), pre (it's only pointed at)}), text (all
                    of it), ask (the end to choose next, or null), complete (both ends
                    chosen), problem (why it can't be done as it
                    is, in words, or ''), cost (its action points, in words, if it's
                    complete), most and ml (milliliters: the most it could move, and how much
                    it would), canAmount (how much can be changed: then the 'amt' part's
                    field, see fieldOf, is how it's typed, in mL or US fl oz, Maynard, 12-20:
                    see hc.fineVolume), asks (it's whole, but how much is to be said first, At
                    once or not: pouring)}; or null if what it names isn't there any more. */
                say:(act, pre = null) => {
                    if (act.verb === 'put') return putSay(act, pre);
                    if (act.verb === 'treat') return treatSay(act, pre);
                    if (act.verb === 'pray') return praySay(act, pre);
                    if (act.verb === 'ladder') return ladderSay(act, pre);
                    const def = VERBS[act.verb], ask = askOf(act),
                        a = pre && ask ? {...act, [ask]:pre, ml:null} : act,
                        gone = key => !!key && !game.verbThing(p, key);
                    if (!def || gone(a.src) || gone(a.tgt)) return null;
                    const complete = !!a.src && (!def.tgt || !!a.tgt), problem = complete ? why(game.verbProblem(p, a.verb, a.src, a.tgt)) : '',
                        odds = a.verb === 'light' && complete && !game.verbProblem(p, a.verb, a.src, a.tgt) ?
                            game.lightChance(p, game.verbThing(p, a.src), game.verbThing(p, a.tgt)) :
                            a.verb === 'cook' && complete && !game.verbProblem(p, a.verb, a.src, a.tgt) ? cookOdds(a) :
                            a.verb === 'steep' && complete && !game.verbProblem(p, a.verb, a.src, a.tgt) ?
                            game.steepOdds(p, game.verbThing(p, a.src).item, game.verbThing(p, a.tgt).item) : null,
                        amount = a.src ? game.verbAmount(p, a.verb, a.src, a.tgt) : null,
                        most = amount?.most ?? 0, ml = Math.max(0, Math.min(most, a.ml ?? most)),
                        slot = (role, hole) => a[role] ?
                            {slot:role, text:phrase(a[role], role, a.verb), filled:true, pre:!!pre && ask === role} :
                            {slot:role, text:i18n(hole), filled:false, ask:ask === role},
                        unit = amount ? game.itemKind(amount.liquid).volume : 1, fine = pkg.fineVolume(),
                        fills = {
                            amt:{slot:'amt', filled:true, pre:!!pre, text:amount && ml > 0 ? i18n('say-amount',
                                pkg.formatVolume(unit * ml), game.liquidName(amount.liquid)) : i18n('say-nothing'),
                            field:amount && ml > 0 && a.verb !== 'cut' ?
                                fieldOf(i18n('say-amount-field', FIELD, fine.unit, game.liquidName(amount.liquid)), fine.cm3 / unit, fine.step) :
                                null},
                            src:slot('src', 'say-something'),
                            tgt:slot('tgt', a.verb === 'pour' || a.verb === 'wring' ? 'say-somewhere' : 'say-something'),
                            // (How likely, with flint and steel: Maynard, 12-23, see Lighting.js)
                            odds:{text:odds === null ? '' : a.verb === 'cook' ? i18n('say-cook-odds', odds.n, odds.chance, ...odds.turns) :
                                a.verb === 'steep' ? i18n('say-steep-odds', odds.makes, odds.n, odds.chance, ...odds.turns) :
                                i18n('say-light-odds', odds)},
                            prep:{text:i18n(!a.tgt ? 'say-prep' : !a.tgt.startsWith('item:') && !hexOf(a.tgt)?.hole ? 'say-onto' : 'say-into')}
                        },
                        // (Its words, by what's known: without a source, or a rag's without
                        // both ends, no amount yet)
                        key = 'say-' + a.verb + (!a.src || (['soak', 'cut'].includes(a.verb) && !a.tgt) ? '-open' : ''),
                        parts = i18n(key).split(/(\{\w+\})/).filter(Boolean)
                            .map(part => /^\{\w+\}$/.test(part) ? fills[part.slice(1, -1)] : {text:part}),
                        canAmount = complete && !pre && !!def.tgt && a.verb !== 'cut' && most >= 2,
                        cut = a.verb === 'cut' && !problem ? game.cutOf(p) : null;
                    return {
                        parts, text:parts.map(part => part.filled === false ? '[' + part.text + ']' : part.text).join(''),
                        ask:askOf(a), complete, problem,
                        cost:complete ? cost(game.verbCost(p, a.verb, a.src, a.tgt)) : '',
                        most:Math.floor(most), ml:Math.round(ml), canAmount,
                        // (How much to pour, as how many of a stack: Maynard, 12-30; and a cut
                        // isn't made till it's said to)
                        asks:(canAmount && a.verb === 'pour' || complete && !pre && !!cut) && !problem,
                        note:cut ? i18n('say-cut-hurts', cut.hp) : ''
                    };
                },
                
                /*  act with what it lacks filled in, if that's clear (Maynard, 12-19: then it's
                    done at once, nothing to choose, as Drop is): a verb with no target (Eat,
                    Drink: the piece itself), or with only one thing that could be the end it
                    lacks (Fill… with one source in reach); else null. */
                implied:act => {
                    const ask = askOf(act);
                    if (!ask) return act;
                    // (The altar's god, to begin with)
                    if (act.verb === 'pray') return {...act, tgt:'god:' + altarAt(act.src)?.god};
                    const ok = act.verb === 'put' || act.verb === 'treat' || act.verb === 'ladder' ?
                        [...({put:putEnds, treat:treatEnds, ladder:ladderEnds})[act.verb](act).map].filter(([, e]) => e.ok).map(([key]) => ({key})) :
                        [...game.verbEnds(p, act.verb, ask, ask === 'src' ? act.tgt : act.src)].filter(e => !e.problem);
                    return ok.length === 1 ? {...act, [ask]:ok[0].key} : null;
                },
                
                /*  Where Take, Drop, Buy or Sell (action) puts the thing id (Maynard, 12-19:
                    Put, with its other end implied, to say how many of a stack): what p
                    carries, the ground under it, the shop that buys it; or null. */
                putTo:(action, id) => {
                    const info = snap?.items.get(id), shop = action === 'sell' && info ? game.shopFor(p, info.item) : null;
                    return action === 'take' || action === 'buy' ? 'holder:piece' : action === 'drop' ? 'hex:-1' :
                        shop ? 'holder:' + shop.ref : null;
                },
                
                /*  Does act (see Verbs.playerVerb), if it can; returns whether it did. */
                run:act => {
                    if (act.verb === 'put') return dropAt(+act.src.slice(5), act.tgt, act.ml ?? undefined).done;
                    if (act.verb === 'treat') {
                        const q = treatPiece(act.tgt), kind = treatKindOf(act.src),
                            w = q && kind ? woundsFor(q, kind).find(x => x.id === act.ml) ?? woundsFor(q, kind)[0] : null,
                            done = !!w && game.playerTreat(p, q, kind, w.id);
                        if (done) afterTurn();
                        afterAction();
                        return done;
                    }
                    if (act.verb === 'pray') {
                        const done = game.playerPray(p, act.tgt.slice(4));
                        if (done) afterTurn();
                        afterAction();
                        return done;
                    }
                    if (act.verb === 'ladder') {
                        const t = ladderTo(act.tgt), done = !!t && game.playerSetLadder(p, t.x, t.y);
                        if (done) afterTurn();
                        afterAction();
                        return done;
                    }
                    const done = game.playerVerb(p, act.verb, act.src, act.tgt ?? null, act.ml ?? null);
                    if (done) afterTurn();
                    afterAction();
                    return done;
                }
            }
        };
    };
})(hc);
