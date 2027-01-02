/*  What there is to show in the Inventory (split out of RagdollControl.js), for piece p: its doll, the
    seven hexes round it, and each thing it can get at, with where it is, what it's worth and
    what's in it; and each hex's ground, and what's there to Use.
    
    pkg.ragdollSnapshot(ctx, words) gives describe(), which looks, keeps what it finds in ctx's
    snap, which the rest goes by (see RagdollControl), and returns it, as Ragdoll's open has it:
    ctx, {p, opts (InventoryControl's: see optionsFor), snap}; words, ragdollWords'. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {view:V, Slots, capitalize:cap} = pkg,
        {game} = V,
        {cellKey, useKey} = pkg.verbs,
        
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
                cap((words[0] ?? '?').slice(0, 2));
        };
    
    pkg.ragdollSnapshot = ({p, opts, snap}, {ofYou, phrase, whereOf}) => {
        const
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
                Object.assign(snap, {doll, hexes, items, holders, sources, cells:new Map(), uses:new Map()});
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
                // Maynard, 12-31) or rolled up (a bedroll) or pulled (a lever), or a teleporter that can be
                // switched; or (Maynard, 12-22) one to pour onto, or take from, or pray at, an
                // altar, a font (see Verbs.verbThings): {key ('use:x,y'), dir, x, y, label (its
                // name), icon, state (in words: "shut, locked", "on", "defiled", "holy water"),
                // volumeText (how much it holds, if it does), where ("east of you"), title (its
                // name and which way it is, "Door (north-west)"), section (the ref of the hex's
                // section it's shown in: a chest's own, else its ground's, else none)}
                for (const h of opts.viewOnly ? [] : hexes) {
                    const f = game.fixtureAt(h.x, h.y), kind = f ? game.fixtureType(f) : null,
                        t = game.teleporterAt(h.x, h.y),
                        acted = !!kind && (Object.keys(kind.actions ?? {}).length > 0 || !!kind.harvest || !!kind.ladder || !!kind.bed?.item || kind.lever && !!f.works),
                        switched = !acted && !!t?.switchable && (!game.cellsInSight() || game.gameMap.seenCells.has(game.key(h.x, h.y)));
                    const poured = things.some(t => t.key === useKey(h.x, h.y));
                    if (!acted && !switched && !poured) continue;
                    const own = 'fixture:' + h.x + ',' + h.y, ground = h.dir < 0 ? 'ground' : 'near:' + h.x + ',' + h.y,
                        fixed = acted || poured, held = fixed && kind.holds ? game.fluidAt(h.x, h.y, 'soak') : null,
                        label = fixed ? game.fixtureName(f) : i18n('rag-use-teleporter');
                    snap.uses.set(h.dir, {
                        key:useKey(h.x, h.y), dir:h.dir, x:h.x, y:h.y, label,
                        icon:!fixed ? 'orbit' : f.inventory ? 'package' : kind.harvest ? 'sprout' : kind.ladder ? 'ladder' : kind.bed ? 'bedroll' : acted ? 'door-closed' :
                            game.isAltar(f) ? 'sparkles' : kind.holds ? 'droplet' : 'package',
                        state:held ? game.liquidName(game.liquidOfShares(held.shares, 1)) : fixed ? game.fixtureDescription(f).join(', ') : i18n(t.on ? 'rag-use-on' : 'rag-use-off'),
                        volumeText:held ? pkg.formatVolume(held.ml) : '',
                        where:ofYou(h.dir), title:h.dir < 0 ? i18n('inv-fixture-here', label) : i18n('inv-fixture-near', label, h.label),
                        // (One to pour onto, before the ground's, not on it)
                        section:h.sections.includes(own) ? own : !poured && h.sections.includes(ground) ? ground : null
                    });
                }
                return {...snap};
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
            };
        
        return describe;
    };
})(hc);
