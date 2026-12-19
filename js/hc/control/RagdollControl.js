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
        {view:V, Slots} = pkg,
        {game} = V,
        
        // A box's name, by its slot's id, where it isn't what's after the dot (or before
        // it, for "x.*": "chest"); Maynard, 12-15: a hand's are "holding", "worn" and
        // "ring"
        BOX_NAMES = {hold:'rag-box-hold', 'hand.*':'rag-box-worn', 'finger.*':'rag-box-ring'},
        
        // Slots there are no boxes for: the blood sac's (Maynard, 12-15), and pockets
        // (what they're part of holds what's in them: see Reach.holdingParts)
        HIDDEN = new Set(['body_fluid', 'pocket']),
        
        // The cells around a piece, by direction (see Reach.reachHolders: -1 its own)
        DIRS = [-1, 0, 1, 2, 3, 4, 5],
        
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
                (words[0] ?? '?').slice(0, 2).replace(/^./, c => c.toUpperCase());
        };
    
    pkg.ragdollOptions = (p, opts) => {
        const {why, afterAction, afterTurn, cost, logName} = opts.shared;
        
        // What describe found last (see it), which the targets and drops go by
        let snap = null;
        
        const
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
                container, or something with pockets), innate, isLiquid (it's a liquid),
                liquidText (what's in a flask, in words, if anything), and contents (what's
                in it: [ids], not what's on it, if p wears it). */
            infoOf = (row, top, parent, title) => {
                const it = row.item, kind = game.itemKind(it), mine = top === 'piece',
                    liquid = row.flask ? game.liquidIn(it) : null;
                return {
                    ...row, kind:it.kind,
                    // (Its icon, Maynard, 12-16; its letters till that's drawn)
                    glyph:{color:colorOf(it), icon:row.icon, text:abbr(kind.name ?? it.kind), count:it.count > 1 ? it.count : null},
                    description:kind.description ?? '', where:whereOf(it, top, parent, title),
                    at:mine && it.at?.length ? [...it.at] : [], parent:parent?.id ?? top, top, mine,
                    worn:mine && !!it.equipped && !it.held && !game.inHand(it), held:mine && !!it.held,
                    inHand:mine && game.inHand(it), corpse:!mine && !!it.equipped,
                    stores:!!kind.inventory || game.holdingParts(it).length > 0, innate:!!kind.innate,
                    isLiquid:!!kind.fluid,
                    liquidText:liquid ? game.itemLabel(liquid) : null,
                    contents:row.rows.filter(r => r.item && !(mine && r.item.at)).map(r => r.id)
                };
            },
            
            /*  What there is to show (see Ragdoll's open): {doll, hexes, items
                (by id: see infoOf), holders (by ref: what's in each thing, each section's:
                {ref, title, items (the ids of what's in it, at the top), open, totals,
                capacity, note, shop, source, place (things can be put there), party, gold
                (what your pieces carry: names in their color), dir (its hex's)}), sources
                (by ref)}; kept for the targets and drops. */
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
                                ref:m.id, title:m.label, items:m.rows.filter(r => r.item).map(r => r.id), open:true,
                                party:true, place:true, gold:true,
                                totals:{count:m.count, weight:m.weightText, volume:m.volumeText}
                            });
                            walk(m.rows, m.id, null, i18n('rag-where-party', m.label));
                        }
                        continue;
                    }
                    holders.set(s.ref, {
                        ref:s.ref, title:s.title, items:s.rows.filter(r => r.item).map(r => r.id), open:s.open,
                        totals:s.totals, note:s.note ?? null, shop:!!s.shop, source:s.source ?? null,
                        place:s.place !== false, gold:!!s.gold
                    });
                    if (s.source) sources.set(s.source.ref, s.source);
                    walk(s.rows, s.ref, null, s.ref === 'piece' ? '' : s.title);
                }
                // (A character being created, only to see, isn't anywhere: no hexes)
                const hexes = opts.viewOnly ? [] : hexesOf(holders), doll = dollOf(items);
                snap = {doll, hexes, items, holders, sources};
                return snap;
            },
            
            /*  The seven hexes, p's own cell first, then round it (see DIRS): each {dir, x,
                y, label, short (its label, for the hex itself: '' for p's own), ground (its
                ground's ref, if things can go there), down (too far below to get at what's
                there: only to put things), wall (a wall, nothing there to get at: Maynard,
                12-16, a building's too, ground too high to climb onto), blocked (what's in
                the way there, if that's all there is, a door that's shut or a tree: its
                name), reach (p can get at something there), sections (the refs of what's
                there: its ground, or what's to drink there where nothing can be put, a
                font's; a chest, a piece of yours), count (how many things are there, at the
                top: Maynard, 12-16, what lies on its ground, a corpse one, and a chest one,
                not what's in them; not a piece of yours), fixture (a fixture's name, if you
                know of one there), party (a piece of yours' name), source (whether there's
                something to drink, or fill from)}.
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
                        // (What's there to drink, fill or soak from where nothing can be put:
                        // a font's, Maynard, 12-16, its cell a wall till now; its section
                        // InventoryControl's describe makes)
                        spring = !ground && holders.get(groundRef)?.source ? holders.get(groundRef) : null,
                        // (A fixture you know of there, and whether it's in the way: a door
                        // that's shut, a tree, a font)
                        f = game.fixtureAt(x, y),
                        inWay = !!f && game.fixtureBlocks(x, y);
                    // (Somewhere to put things with nothing there yet: a section of its own)
                    if (ground && !holders.has(groundRef)) {
                        holders.set(groundRef, {
                            ref:groundRef, title:dir < 0 ? i18n('inv-ground') : i18n('inv-fixture-near', i18n('inv-ground'), label),
                            items:[], open:true, totals:null, note:ground.down ? 'inv-below' : null, place:true
                        });
                    }
                    // (Named for what's there to drink: "Font (south-west)")
                    if (spring) spring.title = spring.source.title;
                    const refs = [ground || spring ? groundRef : null, fixture?.ref, party?.ref].filter(ref => ref && holders.has(ref));
                    for (const ref of refs) holders.get(ref).dir = dir;
                    const lying = ground && !holders.get(groundRef).note ? holders.get(groundRef).items : [],
                        reach = here.length > 0 || !!spring;
                    return {
                        dir, x, y, label, short:dir < 0 ? '' : i18n('rag-dir-' + dir),
                        ground:ground ? groundRef : null, down:!!ground?.down,
                        wall:!reach && !inWay && (game.isWallRecord(game.terrainAt(x, y)) ||
                            (game.isOpen(x, y) && game.climbBarred(p, p.x, p.y, x, y))),
                        blocked:!reach && inWay ? game.fixtureType(f).name : null,
                        reach, sections:refs, count:lying.length + (refs.includes(fixture?.ref) ? 1 : 0),
                        fixture:f ? game.fixtureType(f).name : null,
                        party:party ? logName(game.whoOf(party.holder), true) : null,
                        source:!!holders.get(groundRef)?.source
                    };
                });
            },
            
            /*  p's doll, as drawn (see Ragdoll): {regions, a part each that has boxes,
                in its doll's order: [{path, label (what's written on it: its name, or its one
                box's), title, row, col, cols (where its
                doll's layout has it, of how many places in its row: see Dolls.js), parent
                (the path of the part it's on that's drawn, or null), lost (p has lost it: see Dolls.losePart), boxes:[{ref, id,
                tag (its name, on its outline: '' if the region's named for it), title}]}];
                added (the slots what p wears adds: a belt's, to hang things from), each
                {ref, id, tag, title, anchor (the box it goes after: one its item's in)}, in
                order; use (what's in each box: ref → item id)}. The doll faces you: of a
                pair of parts, the right one's boxes go from the outside in, left to right
                (its kind's slots in order), the left one's the other way. */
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
            
            /*  Where the holder ref names is, in words, as somewhere to put something: "in
                the backpack", "on the ground here", "on the ground (east)", "with Ana". */
            placeName = ref => {
                const holder = snap.holders.get(ref);
                return typeof ref === 'number' ? i18n('rag-place-in', snap.items.get(ref)?.name ?? '') :
                    ref === 'ground' ? i18n('rag-place-here') :
                    ref.startsWith('near:') ? i18n('rag-place-ground', snap.hexes.find(h => h.ground === ref)?.label ?? '') :
                    ref.startsWith('party:') ? i18n('rag-place-party', holder?.title ?? '') :
                    i18n('rag-place-in', (holder?.title ?? '').replace(/^./, c => c.toLowerCase()));
            },
            
            /*  What dragging the thing info is (see infoOf) into the holder ref names would
                do (ref: 'ground', 'near:x,y', a fixture's, a piece of yours', or a
                container's id): {problem (see Reach.js and Equipment.js), cost, text(name)
                (what it would do to what's named name, in words), notes ([] here),
                run(count) (does it: no more than count of a stack, if given; returns whether
                it did), action (for how many: 'drop' or 'transfer', if it asks), ref}. What p
                wears comes off for it, and what it holds is let go of. */
            moveTo = (info, ref) => {
                const {id} = info;
                let plan;
                if (info.worn) {
                    plan = {
                        problem:game.takeOffProblem(p, id, ref), cost:game.takeOffCost(p, id, ref),
                        text:name => i18n('rag-to-off', name, placeName(ref)), run:() => game.playerTakeOff(p, id, ref)
                    };
                } else if (ref === 'ground' && info.mine) {
                    plan = {
                        problem:game.dropProblem(p, id), cost:game.dropCost(p), text:name => i18n('rag-to-drop', name),
                        run:n => game.playerDrop(p, id, n), action:'drop'
                    };
                } else {
                    plan = {
                        problem:game.transferProblem(p, id, ref), cost:game.transferCost(p),
                        text:name => i18n('rag-to-put', name, placeName(ref)), run:n => game.playerTransfer(p, id, ref, n),
                        action:'transfer'
                    };
                }
                return {notes:[], ref, ...plan};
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
                        text:name => i18n(plan?.hold ? 'rag-to-buy-hold' : 'rag-to-buy-equip', name, where, info.price)
                    } : {
                        cost:game.equipAtCost(p, id), run:() => game.playerEquipAt(p, id, ref),
                        text:name => i18n(plan?.hold ? 'rag-to-hold' : 'rag-to-equip', name, where)
                    },
                    notes:(plan?.off ?? []).map(x => {
                        const over = game.moveOverFor(p, x, avoid), name = game.itemLabel(x).replace(/^./, c => c.toUpperCase());
                        return over ? i18n('rag-off-over', name, game.slotLabel({kind:x.kind, at:over.map(s => s.ref)})) :
                            game.stowCount(p, x, {hands:true, avoid}) >= x.count ? i18n('rag-off-away', name) :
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
                    problem:game.buyProblem(p, id), cost:game.takeCost(p), notes:[], ref:'piece', action:'buy',
                    text:name => i18n('rag-to-buy', name, info.price), run:n => game.playerBuy(p, id, n)
                } : info.mine ? (info.item.equipped ? {
                    problem:game.equipProblem(p, id, true), cost:game.equipCostOf(p, info.item), notes:[], ref:'piece',
                    text:name => i18n(info.held ? 'rag-to-stow' : 'rag-to-unequip', name), run:() => game.playerEquip(p, id, true)
                } : null) : {
                    problem:game.takeProblem(p, id), cost:game.takeCost(p), notes:[], ref:'piece', action:'take',
                    text:name => i18n('rag-to-take', name), run:n => game.playerTake(p, id, n)
                };
            },
            
            /*  What dropping the thing info is on the target key names would do (see
                Ragdoll: 'slot:<ref>', a box; 'hex:<dir>', a hex's ground; 'item:<id>',
                a container; 'holder:<ref>', a chest or a piece of yours; 'holder:piece', what
                p carries, see carryPlan), as moveTo's; or null if there's nothing there. What's
                in a shop goes only to what p carries, bought, or onto a box, bought and
                equipped (Maynard, 12-16: see equipTo). */
            planFor = (info, key, replace = false) => {
                const i = key.indexOf(':'), type = i < 0 ? key : key.slice(0, i), v = key.slice(i + 1);
                let plan = null;
                if (key === 'holder:piece') {
                    plan = carryPlan(info);
                } else if (info.actions.buy != null && type !== 'slot') {
                    plan = null;
                } else if (type === 'slot') {
                    plan = slotPlan(info, v, replace);
                } else if (type === 'hex') {
                    const ground = snap.hexes.find(h => h.dir === +v)?.ground;
                    plan = ground ? moveTo(info, ground) : null;
                } else if (type === 'item') {
                    plan = moveTo(info, +v);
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
                const add = key => {
                    const plan = planFor(info, key);
                    if (plan) out.set(key, feedback(info, plan));
                };
                // (What p carries, its list: Maynard, 12-16, what's in a shop bought there)
                add('holder:piece');
                for (const r of snap.doll.regions) if (!r.lost) for (const b of r.boxes) add('slot:' + b.ref);
                for (const b of snap.doll.added) add('slot:' + b.ref);
                for (const h of snap.hexes) if (h.ground) add('hex:' + h.dir);
                for (const [ref, holder] of snap.holders) {
                    if (typeof ref === 'number' ? snap.items.get(ref)?.stores : !holder.shop && holder.place &&
                        (ref.startsWith('fixture:') || ref.startsWith('party:'))) {
                        add(typeof ref === 'number' ? 'item:' + ref : 'holder:' + ref);
                    }
                }
                return out;
            },
            
            /*  What dropping the thing id on the target key names would do: its feedback
                (see feedback), or null. */
            target:(id, key, replace = false) => {
                const info = snap?.items.get(id), plan = info ? planFor(info, key, replace) : null;
                return plan ? feedback(info, plan) : null;
            },
            
            /*  Drops the thing id on the target key names (see planFor), no more than count
                of a stack, if given: {done (whether it did), text (what it did, or why it
                couldn't, in words)}. */
            drop:(id, key, count, replace = false) => {
                const info = snap?.items.get(id), plan = info ? planFor(info, key, replace) : null;
                if (!plan) return {done:false, text:''};
                if (plan.problem) return {done:false, text:why(plan.problem, info.item)};
                // (Of a stack, how many go: no more than count, nor than fit)
                const fits = plan.action ? game.moveCount(p, id, plan.ref)?.fits : null,
                    text = plan.text(game.itemLabel(info.item, Math.min(count ?? Infinity, fits ?? info.item.count))),
                    done = plan.run(count);
                if (done) afterTurn();
                afterAction();
                return {done, text:done ? [text + '.', ...plan.notes].join(' ') : ''};
            },
            
            /*  How many of the stack id there are, and could go to the target key names
                (see optionsFor's quantity: {count, fits, label, action: 'take', 'drop' or
                'transfer'}), to ask how many; or null if it doesn't ask. (Not quantity,
                Maynard, 12-16: the cards' Take, Drop, Buy and Sell ask that, of an action:
                as this, it never asked them.) */
            quantityTo:(id, key) => {
                const info = snap?.items.get(id), plan = info ? planFor(info, key) : null,
                    q = plan?.action && !plan.problem && info.stack ? opts.quantity(plan.action, id, plan.ref) : null;
                return q ? {...q, action:plan.action} : null;
            },
            
            /*  What p carries or can get at that could go in the empty box for the slot ref
                (see Equipment.equipAtProblem: all it lacks is the points, if any), the
                first few: [ids]. */
            fits:ref => [...snap?.items.values() ?? []]
                .filter(x => !x.innate && !game.itemKind(x.item).fluid && !x.at.length && !x.corpse &&
                    ['', 'ap'].includes(game.equipAtProblem(p, x.id, ref)))
                .slice(0, 8).map(x => x.id),
            
            /*  Where the thing id could be filled from, soaked in, poured into or wrung out
                into (action: 'fill', 'soak', 'pour', 'wring'), each a choice: [{label,
                problem (why it can't, in words, or ''), tip, action, ref (see onAction)}]. */
            choices:(action, id) => {
                const info = snap?.items.get(id), out = [];
                if (!info) return out;
                const {label} = info,
                    flasks = [...snap.items.values()].filter(x => x.flask && x.id !== id && !x.corpse),
                    sourceTitle = ref => snap.sources.get(ref)?.title ?? '';
                if (action === 'fill') {
                    for (const ref of info.fillFrom) {
                        out.push({
                            label:sourceTitle(ref), problem:opts.fillProblem(id, ref),
                            tip:opts.tips.fillFrom(label, sourceTitle(ref)), action:'fill', ref
                        });
                    }
                } else if (action === 'soak') {
                    for (const ref of info.soakFrom) {
                        const flask = ref.startsWith('flask:') ? snap.items.get(+ref.slice(6)) : null,
                            from = flask ? flask.label : sourceTitle(ref);
                        out.push({label:from, problem:opts.soakProblem(id, ref), tip:opts.tips.soakFrom(label, from), action:'soak', ref});
                    }
                } else if (action === 'pour') {
                    // (Every other flask, saying why it can't, if it can't: full, say)
                    for (const flask of flasks) {
                        out.push({
                            label:flask.label, problem:opts.pourProblem(id, flask.id),
                            tip:opts.tips.pourInto(label, flask.label), action:'pourInto', ref:flask.id
                        });
                    }
                    // (The ground of every cell it could be poured out on, those where nothing
                    // can be put too: a chest's, Maynard, 12-13; see Flasks.pourTargets)
                    const around = game.neighbors(p.x, p.y);
                    for (const c of game.pourTargets(p, id)) {
                        const dir = c.x === p.x && c.y === p.y ? -1 : around.findIndex(([x, y]) => x === c.x && y === c.y),
                            ref = dir < 0 ? 'ground' : 'near:' + c.x + ',' + c.y;
                        out.push({
                            label:snap.hexes.find(h => h.dir === dir)?.label ?? '', problem:opts.pourProblem(id, ref),
                            tip:opts.tips.pourHere(label), action:'pourHere', ref
                        });
                    }
                    out.push({
                        label:i18n('rag-on-board'), problem:opts.pourProblem(id, null), tip:opts.tips.pourGround(label),
                        action:'pour', ref:null
                    });
                } else if (action === 'wring') {
                    for (const flask of flasks) {
                        out.push({
                            label:flask.label, problem:opts.wringProblem(id, flask.id),
                            tip:opts.tips.wringInto(label, flask.label), action:'wring', ref:flask.id
                        });
                    }
                    out.push({
                        label:i18n('rag-on-board'), problem:opts.wringProblem(id, null), tip:opts.tips.wringGround(label),
                        action:'wringGround', ref:null
                    });
                }
                return out;
            }
        };
    };
})(hc);
