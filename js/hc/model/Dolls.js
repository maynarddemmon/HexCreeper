/*  Dolls and slots (Maynard, 12-15): where a creature's things are equipped, by
    composition. An item kind can expose slots ("slots": {"hold":1, "chest.*":1}) and be
    equipped into slots ("equipsInto": ["chest.armor", "arm.armor", "arm.armor"], all of
    them at once: see Items.js); what's equipped into a slot is there till it's taken
    out, and exposes its own slots in turn. Few things do (Maynard, 12-15: nothing's worn
    over anything; 12-16, clothing and armor share the body's slots, "chest.*", so a robe
    or a chain shirt): a belt has "hang.*" for what hangs from it, a robe a "brooch",
    breeches and robes the "pocket"s their pockets go in.
    
    Ids are letters, digits and underscores. A slot's id is a part's ("arm", "torso":
    no dot, by convention what a doll's parts go into), "a.b" (only what equips into
    just that), or "a.*" (one slot for anything that equips into "a.<something>", but
    not "a" alone). What an item equips into is "a" or "a.b"; in the data it can give
    alternatives, "[hang|back].quiver": any one of those (see Slots.expand).
    
    A doll (`dolls`, in entities.json5: {name, description, root, layout}) is the tree of
    parts a creature's body is: root is a node, a part's item kind ("head") or {kind:[the
    nodes equipped into it]}; each part goes into slots of the one it's under, as
    anything equipped does. Its layout (Maynard, 12-16) is where the Ragdoll draws its
    parts: rows of part kinds (null, an empty place), each row left to right as you see
    it (the doll faces you: of a pair, the right one, the first, is on your left), its
    middle place centered; the nth of a kind in it is the nth part of that kind in the
    doll (see dollParts). A species names its doll ("doll", which a trait can give:
    "humanoid" if not given, "none" for none). A piece's parts aren't items of its own:
    its slots are worked out from its doll (see slotTable), less the parts it's lost
    (p.dollMissing: [paths], saved), with the slots of what it has equipped, and of what
    its traits give that's innate (in its body: see Traits.bodyItems). What's equipped
    says where (it.at: [slot refs], saved).
    
    A slot's ref is "<its owner>|<its id>|<n>" (the nth of its owner's slots of that
    id); its owner, a part's path in the doll ("doll/chest/arm#1/hand": #n, the nth of
    its kind under its parent, where there's more than one: #0 the right, #1 the left)
    or "item:<id>" for a thing equipped.
    
    Sizes: a creature has a size (its species' or a trait's "size": "medium" if not
    given), and an item kind can say which it fits ("sizes": ["small", "medium"], or
    ["-tiny"] for all but; any, if not given). */
(pkg => {
    'use strict';
    
    const {Subtypes, isObj} = pkg,
        
        ID = '[A-Za-z0-9_]+',
        IS_ID = new RegExp(`^${ID}$`),
        IS_TARGET = new RegExp(`^${ID}(\\.${ID})?$`),
        IS_SLOT = new RegExp(`^${ID}(\\.(${ID}|\\*))?$`),
        ALTS = new RegExp(`^(${ID}|\\[${ID}(\\|${ID})*\\])$`),
        
        SIZES = ['tiny', 'small', 'medium', 'large', 'huge'],
        // The slots (what's before their dot) there are names for (see slotLabel: slot-<it>)
        NAMED = ['hold', 'chest', 'back', 'neck', 'head', 'face', 'arm', 'wrist', 'hand', 'finger', 'waist',
            'leg', 'ankle', 'foot', 'floating', 'hang', 'brooch', 'crampons', 'body_fluid'],
        
        // What's wrong with dolls, by doll (see dollTable): for the loading's warnings
        tables = new WeakMap(), // items' table (its Map) → doll → its table
        
        Slots = pkg.Slots = {
            SIZES,
            HOLD:'hold', // the slot a hand holds things in
            NO_DOLL:'none',
            DEFAULT_DOLL:'humanoid',
            DEFAULT_SIZE:'medium',
            
            isId: v => typeof v === 'string' && IS_ID.test(v),
            
            /*  What an item equips into as the data has it ("a", "a.b", or with
                alternatives in a part, "[a|b].[c|d]"), as each it could be: [ids]; null if
                it makes no sense. */
            expand: spec => {
                const parts = typeof spec === 'string' ? spec.split('.') : [];
                if (!parts.length || parts.length > 2 || !parts.every(s => ALTS.test(s))) return null;
                const [first, second] = parts.map(s => s.startsWith('[') ? s.slice(1, -1).split('|') : [s]);
                return second ? first.flatMap(a => second.map(b => a + '.' + b)) : first;
            },
            
            // Whether v is what an item kind's "slots" can be: {slot id:how many (at least 1)}
            isSlots: v => isObj(v) && Object.entries(v).every(([id, n]) => IS_SLOT.test(id) && Number.isInteger(n) && n >= 1),
            
            // Whether v is what an item kind's "sizes" can be: sizes, or "-size" for not that
            isSizes: v => Array.isArray(v) && v.length > 0 && v.every(s => typeof s === 'string' && SIZES.includes(s.replace(/^-/, ''))),
            
            /*  Whether what fits sizes (see above: null for any) fits a creature of size. */
            fitsSize: (sizes, size) => {
                if (!sizes) return true;
                const only = sizes.filter(s => !s.startsWith('-'));
                return !sizes.includes('-' + size) && (!only.length || only.includes(size));
            },
            
            /*  Whether a slot with this id takes what equips into target ("a" or "a.b"). */
            accepts: (slotId, target) => slotId === target ||
                (slotId.endsWith('.*') && IS_TARGET.test(target) && target.startsWith(slotId.slice(0, -1))),
            
            // A slot ref's parts: {owner, id, n}
            parse: ref => (([owner, id, n]) => ({owner, id, n:+n}))(ref.split('|')),
            
            /*  The side a slot ref is on, of a pair of parts (see above): 0 (the right), 1
                (the left), or null (neither: not under one of a pair, or under an item). */
            sideOf: ref => {
                const m = /#(\d+)(?!.*#)/.exec(ref.split('|')[0]);
                return m && +m[1] < 2 ? +m[1] : null;
            }
        },
        
        /*  A doll's node as the data has it (see above), as {kind, parts:[nodes]}, or null
            if it makes no sense. */
        parseNode = v => {
            if (typeof v === 'string') return IS_ID.test(v) ? {kind:v, parts:[]} : null;
            if (!isObj(v) || Object.keys(v).length !== 1) return null;
            const [[kind, under]] = Object.entries(v),
                parts = Array.isArray(under) ? under.map(parseNode) : null;
            return IS_ID.test(kind) && parts && !parts.includes(null) ? {kind, parts} : null;
        },
        
        /*  A doll as the data has it, made usable ({root:{kind, parts}, layout:[[part
            kinds]] or null}), or null if it isn't, saying why in at (a Problems: see
            Check.js). */
        parseDoll = (entry, id, at) => {
            const root = parseNode(entry.root),
                layout = entry.layout ?? null;
            return at.all(entry, [
                ['root', !!root, 'should be a part\'s item kind, or {kind:[the parts equipped into it]}'],
                ['layout', layout === null || (Array.isArray(layout) &&
                    layout.every(row => Array.isArray(row) && row.every(k => k === null || IS_ID.test(k)))),
                    'should be rows of part kinds (or null, an empty place): [["head"], ["arm", "chest", "arm"]]']
            ]) ? {root, layout} : null;
        },
        
        /*  The slots an item kind exposes, owned by owner: [{ref, id, owner, depth}]. */
        slotsOf = (kind, owner, depth) => Object.entries(kind?.slots ?? {}).flatMap(([id, n]) =>
            Array.from({length:n}, (_, i) => ({ref:`${owner}|${id}|${i}`, id, owner, depth}))),
        
        /*  Slots of free (those of slots not in taken, a Set of refs) for needs (what's to
            go in: [[the ids one could be]...], all at once), each its own: [slots], the
            first found, by each need's alternatives in order, then the slots' order; or
            null. */
        fit = (needs, slots, taken = new Set()) => {
            if (!needs.length) return [];
            const [need, ...rest] = needs;
            // (Of its alternatives, the first there's a slot for)
            for (const target of need) {
                for (const s of slots) {
                    if (taken.has(s.ref) || !Slots.accepts(s.id, target)) continue;
                    taken.add(s.ref);
                    const more = fit(rest, slots, taken);
                    taken.delete(s.ref);
                    if (more) return [s, ...more];
                }
            }
            return null;
        },
        
        /*  As fit, but with slot must (one of slots) among them, for whichever need takes
            it: [slots], or null. */
        fitWith = (needs, slots, must) => {
            for (let i = 0; i < needs.length; i++) {
                if (!needs[i].some(target => Slots.accepts(must.id, target))) continue;
                const rest = fit([...needs.slice(0, i), ...needs.slice(i + 1)], slots, new Set([must.ref]));
                if (rest) return [...rest.slice(0, i), must, ...rest.slice(i)];
            }
            return null;
        },
        
        /*  The path of each part of a doll's (see above), in its order: [{path, node}]. */
        partPaths = doll => {
            const out = [],
                walk = (node, path) => {
                    out.push({path, node});
                    const count = {}, seen = {};
                    for (const part of node.parts) count[part.kind] = (count[part.kind] ?? 0) + 1;
                    for (const part of node.parts) {
                        const n = seen[part.kind] = (seen[part.kind] ?? -1) + 1;
                        walk(part, `${path}/${part.kind}${count[part.kind] > 1 ? '#' + n : ''}`);
                    }
                };
            walk(doll.root, doll.root.kind);
            return out;
        },
        
        /*  A doll's table: {slots, the slots its parts expose that no part of it takes;
            problems:[what's wrong with it, in words]}. Worked out once for the items there
            are. */
        dollTable = doll => {
            let byDoll = tables.get(pkg.items.byId);
            if (!byDoll) tables.set(pkg.items.byId, byDoll = new WeakMap());
            if (byDoll.has(doll)) return byDoll.get(doll);
            const slots = [], problems = [],
                build = (node, path) => {
                    const kind = pkg.items.get(node.kind),
                        own = slotsOf(kind, path, 0),
                        taken = new Set(),
                        count = {}, seen = {};
                    if (!kind) return problems.push(`${path}: there's no item kind ${node.kind}`), undefined;
                    if (!kind.innate) problems.push(`${path}: ${node.kind} should be innate`);
                    for (const part of node.parts) count[part.kind] = (count[part.kind] ?? 0) + 1;
                    const under = node.parts.map(part => {
                        const n = seen[part.kind] = (seen[part.kind] ?? -1) + 1,
                            at = `${path}/${part.kind}${count[part.kind] > 1 ? '#' + n : ''}`,
                            needs = pkg.items.get(part.kind)?.equipsInto ?? [],
                            into = needs.length ? fit(needs, own, taken) : null;
                        if (pkg.items.get(part.kind) && !into) {
                            problems.push(`${at}: ${node.kind} has no free slot for it`);
                        }
                        for (const s of into ?? []) taken.add(s.ref);
                        return at;
                    });
                    // (Its own slots, then its parts', in order)
                    slots.push(...own.filter(s => !taken.has(s.ref)));
                    node.parts.forEach((part, i) => build(part, under[i]));
                };
            build(doll.root, doll.root.kind);
            const table = {slots, problems};
            byDoll.set(doll, table);
            return table;
        };
    
    pkg.dolls = new Subtypes('doll', parseDoll);
    
    /*  The slots item kind exposes, its owner's ref owner (see above): [{ref, id, owner,
        depth}]. And of free, the slots for needs (see fit). */
    Slots.itemSlots = (kind, owner) => slotsOf(kind, owner, 1);
    Slots.fit = (needs, free) => needs.length ? fit(needs, free) : null;
    
    /*  What's wrong with the dolls there are, in words: [text] (see dollTable). */
    Slots.dollProblems = () => pkg.dolls.list().flatMap(d => dollTable(d).problems.map(p => `Doll ${d.id}: ${p}`));
    
    pkg.Dolls = new JS.Module('Dolls', {
        /*  The size piece p is (see above): its species', with its traits. */
        sizeOf: function(p) {return this.templateOf(p).size;},
        
        /*  Piece p's slots (see above), those there are to equip things into: its doll's,
            less its missing parts', and those of what it has equipped and what's innate in
            its body, the outermost first (what's on something before that), then in the
            doll's order: [{ref, id, owner, depth}]. */
        slotTable: function(p) {
            const doll = pkg.dolls.get(this.templateOf(p).doll),
                missing = p.dollMissing ?? [],
                gone = owner => missing.some(m => owner === m || owner.startsWith(m + '/')),
                slots = doll ? dollTable(doll).slots.filter(s => !gone(s.owner)) : [],
                depthOf = new Map(slots.map(s => [s.ref, 0]));
            // (What's equipped, once all it's in is there: so what's on something comes after it)
            // (Not what's only held, to carry it: a belt in a hand has no room for a pouch)
            let waiting = this._equippedAll(p).filter(it => it.at?.length && !it.held && this.itemKind(it).slots);
            for (let found = true; found && waiting.length;) {
                found = false;
                for (const it of waiting) {
                    if (!it.at.every(ref => depthOf.has(ref))) continue;
                    const depth = 1 + Math.max(...it.at.map(ref => depthOf.get(ref)));
                    for (const s of slotsOf(this.itemKind(it), 'item:' + it.id, depth)) {
                        slots.push(s);
                        depthOf.set(s.ref, depth);
                    }
                    waiting = waiting.filter(x => x !== it);
                    found = true;
                }
            }
            // (A stable sort: within a depth, a slot for just the one thing before one for
            // anything, "neck.necklace" before "neck.*", then the doll's order)
            const any = s => s.id.endsWith('.*') ? 1 : 0;
            return slots.sort((a, b) => b.depth - a.depth || any(a) - any(b));
        },
        
        /*  Piece p's doll, part by part (Maynard, 12-16: for the Ragdoll), in its order:
            [{path (see above), kind (its item kind's id), lost (whether p has lost it:
            see losePart), slots (those it exposes that no part takes: [{ref, id}])}]; []
            for none. */
        dollParts: function(p) {
            const doll = pkg.dolls.get(this.templateOf(p).doll);
            if (!doll) return [];
            const missing = p.dollMissing ?? [],
                gone = path => missing.some(m => path === m || path.startsWith(m + '/')),
                {slots} = dollTable(doll);
            return partPaths(doll).map(({path, node}) => ({
                path, kind:node.kind, lost:gone(path),
                slots:slots.filter(s => s.owner === path).map(({ref, id}) => ({ref, id}))
            }));
        },
        
        /*  Where the Ragdoll draws piece p's doll's parts (see above: rows of part kinds),
            or null if its doll doesn't say. */
        dollLayout: function(p) {return pkg.dolls.get(this.templateOf(p).doll)?.layout ?? null;},
        
        /** @private What piece p (or a holder: a corpse) has on it: what it has equipped
            (see wornItems), and what's innate in its body that's in a slot. */
        _equippedAll: function(p) {
            return [...this.wornItems(p), ...(p.body?.inventory?.items ?? []).filter(it => it.at)];
        },
        
        /*  What piece p (or a holder: a corpse) wears or holds (Maynard, 12-15): what it
            carries itself that's equipped (on its doll), and what's on that, all the way
            out (see attachedTo), each after what it's on: [items]. */
        wornItems: function(p) {
            const out = [], add = it => {
                out.push(it);
                for (const x of this.attachedTo(it)) add(x);
            };
            for (const it of p.inventory?.items ?? []) if (it.equipped) add(it);
            // (What's on more than one thing is in what holds them all: p, see equipAt)
            return out;
        },
        
        /*  What's on item it (equipped into its slots: in it, with where, at), not what's
            in it (Maynard, 12-15: a tabard on a chain shirt, a belt on breeches, the
            pockets of breeches). What a corpse wears is on the body it was, not on it: carried,
            none of it's on who carries it. */
        attachedTo: function(it) {return it.remainsOf ? [] : (it.inventory?.items ?? []).filter(x => x.at);},
        
        /*  What's on item it, and on that, all the way out: [items]. */
        attachedUnder: function(it) {return this.attachedTo(it).flatMap(x => [x, ...this.attachedUnder(x)]);},
        
        /*  What's in each of piece p's slots: a Map, slot ref → item. */
        slotUse: function(p) {
            const use = new Map();
            for (const it of this._equippedAll(p)) for (const ref of it.at ?? []) use.set(ref, it);
            return use;
        },
        
        /*  Where item it (which piece p carries, or is to have in its body) could be
            equipped: {slots:[the slots it would take, one for each of its kind's
            equipsInto], off:[what would have to come off for it]}, or null if nowhere. A
            free slot for each if there is (the outermost first; something held that's no
            weapon, a shield, in the last hand free, not the first); else, with displace,
            in place of as few things as can be (never what's innate, nor what something
            on something else is on too: see isCovered), of those what's most like it.
            What's on what comes off comes off on it. A weapon takes the place of the
            weapon held (one at a time, for now). With must (a slot's ref: Maynard, 12-16,
            the Ragdoll, dropped on that box), one of them is that, and a weapon takes
            only the place of what's in them (a second can be held, one in each hand). */
        placeFor: function(p, it, displace = false, must = null) {
            const kind = this.itemKind(it), needs = kind.equipsInto ?? [];
            if (!needs.length) return null;
            const use = this.slotUse(p),
                bundle = x => [x, ...this.attachedUnder(x)].map(y => 'item:' + y.id),
                // (Not its own slots, nor those of what's on it)
                own = new Set(bundle(it)),
                held = must ? null : this.equippedIn(p, 'weapon'),
                swap = displace && kind.role === 'weapon' && held && held !== it && !this.isCovered(p, held) ? held : null,
                off = new Set(swap ? [swap] : []),
                gone = new Set(swap ? bundle(swap) : []);
            let slots = this.slotTable(p).filter(s => !own.has(s.owner) && !gone.has(s.owner));
            const at = must ? slots.find(s => s.ref === must) : null;
            if (must && (!at || !needs.some(alts => alts.some(target => Slots.accepts(at.id, target))))) return null;
            if (at) {
                // (It first, so the ways with it come first: see below)
                slots = [at, ...slots.filter(s => s !== at)];
            } else if (kind.role === 'offhand') {
                slots = [...slots.filter(s => s.id !== Slots.HOLD), ...slots.filter(s => s.id === Slots.HOLD).reverse()];
            }
            // (One weapon at a time: not a second in a free hand)
            if (!displace && kind.role === 'weapon' && held && held !== it) return null;
            const free = s => !use.has(s.ref) || use.get(s.ref) === it || off.has(use.get(s.ref)),
                now = !at ? fit(needs, slots.filter(free)) : free(at) ? fitWith(needs, slots.filter(free), at) : null;
            if (now || !displace) return now && {slots:now, off:[...off]};
            // In place of other things: every way, the one that takes the fewest off, then
            // the fewest unlike it
            const movable = x => !this.itemKind(x).innate && !this.isCovered(p, x),
                open = slots.filter(s => free(s) || movable(use.get(s.ref)));
            let best = null, bestScore = null, tries = 0;
            const all = (i, picked, taken) => {
                if (tries > 2000) return;
                if (i === needs.length) {
                    tries++;
                    if (at && !picked.includes(at)) return;
                    const out = new Set(picked.filter(s => !free(s)).map(s => use.get(s.ref))),
                        score = [out.size, [...out].filter(x => this.itemKind(x).role !== kind.role).length];
                    if (!best || score[0] < bestScore[0] || (score[0] === bestScore[0] && score[1] < bestScore[1])) {
                        [best, bestScore] = [{slots:[...picked], off:[...out]}, score];
                    }
                    return;
                }
                for (const s of open) {
                    if (taken.has(s.ref) || !needs[i].some(t => Slots.accepts(s.id, t))) continue;
                    taken.add(s.ref);
                    all(i + 1, [...picked, s], taken);
                    taken.delete(s.ref);
                }
            };
            all(0, [], new Set());
            if (!best) return null;
            // (Not in the slots of what comes off, or of what's on that)
            const outAll = [...new Set([...off, ...best.off])],
                owners = new Set(outAll.flatMap(bundle));
            return best.slots.some(s => owners.has(s.owner)) ? null : {slots:best.slots, off:outAll};
        },
        
        /*  Whether something on item it (see attachedUnder) is on something else too (a
            sash through a shirt and the waist: Maynard, 12-15), so it has to come off
            first, as it would be left hanging. Of what piece p (or a holder) wears. */
        isCovered: function(p, it) {
            const bundle = new Set([it, ...this.attachedUnder(it)]),
                owners = new Set([...bundle].map(x => 'item:' + x.id));
            return this._equippedAll(p).some(x => !bundle.has(x) && x.at?.some(ref => owners.has(Slots.parse(ref).owner)));
        },
        
        /*  Item it, which piece p (or a holder: a corpse) carries, is equipped into slots
            (see placeFor): it goes where it's on (Maynard, 12-15: into what it's on, if
            all its slots are that thing's, a tabard into a chain shirt; else into what p
            carries itself), so what's on something stays on it when that comes off. */
        equipAt: function(p, it, slots) {
            const owners = [...new Set(slots.map(s => s.owner))],
                onto = owners.length === 1 && owners[0].startsWith('item:') ?
                    this.findItem(p, +owners[0].slice(5))?.item ?? p : p;
            this._relocate(p, it, onto);
            delete it.held;
            it.equipped = true;
            it.at = slots.map(s => s.ref);
        },
        
        /*  Item it, equipped on piece p (or a holder: a corpse), comes off (Maynard,
            12-15), with what's on it still on it: where p carries things (see
            Equipment.stow; with hands, in a free hand too, not one of avoid, refs, as
            it's for something else; by default, if it wasn't held), or with force, if
            there's nowhere, carried as it is; on a corpse, into what holds it. */
        detach: function(p, it, {hands = !this.inHand(it), avoid = new Set(), force = true} = {}) {
            this.unequip(it);
            if (p.owner === undefined || p.kind !== undefined) return this._relocate(p, it, p);
            const from = this.findItem(p, it.id)?.holder;
            if (from) from.inventory.items.splice(from.inventory.items.indexOf(it), 1);
            return this.stow(p, it, {hands, avoid, force});
        },
        
        /*  Where else item it, equipped on piece p, could be worn as it comes off for
            something else, in slots free (not those in avoid, refs, the other thing's):
            [slots], or null (a quiver on the back moves over to a belt's "hang.*" when
            something else is worn on the back). Not what's held, nor a weapon (one at a
            time), nor what's innate. */
        moveOverFor: function(p, it, avoid) {
            const kind = this.itemKind(it);
            if (!kind.equipsInto?.length || it.held || kind.innate || ['weapon', 'offhand'].includes(kind.role)) return null;
            const use = this.slotUse(p), own = new Set([it, ...this.attachedUnder(it)].map(x => 'item:' + x.id));
            return Slots.fit(kind.equipsInto, this.slotTable(p).filter(s => !own.has(s.owner) && !avoid.has(s.ref) &&
                (!use.has(s.ref) || use.get(s.ref) === it)));
        },
        
        /** @private Item it, somewhere in what piece p carries, is moved into what holder
            holds (not in its own way: none of its limits). */
        _relocate: function(p, it, holder) {
            const from = this.findItem(p, it.id)?.holder;
            if (from === holder) return;
            if (from) from.inventory.items.splice(from.inventory.items.indexOf(it), 1);
            (holder.inventory ??= {items:[]}).items.push(it);
        },
        
        /*  Piece p's things that are equipped where there's no slot any more (a part lost,
            what they were on gone) aren't: what's equipped comes off (see detach), what's
            innate just isn't anywhere. */
        tidySlots: function(p) {
            for (let again = true; again;) {
                again = false;
                const refs = new Set(this.slotTable(p).map(s => s.ref));
                for (const it of this._equippedAll(p)) {
                    if (!it.at?.length || it.at.every(ref => refs.has(ref))) continue;
                    if (it.equipped) {
                        this.detach(p, it);
                    } else {
                        delete it.at;
                    }
                    again = true;
                }
            }
        },
        
        /*  Piece p loses the part of its doll at path (see above: "doll/chest/arm#1"),
            and all that's under it; what was equipped there isn't. */
        losePart: function(p, path) {
            p.dollMissing = [...p.dollMissing ?? [], path];
            this.tidySlots(p);
        },
        
        /*  Where item it is equipped, in words (its slots': see above): "right hand",
            "both hands", "chest, back, arms"; by its kind, if it doesn't say where. */
        slotLabel: function(it) {
            const {get:i18n} = myt.I18N,
                kind = this.itemKind(it),
                refs = it.at?.length ? it.at.map(ref => ({prefix:Slots.parse(ref).id.split('.')[0], side:Slots.sideOf(ref)})) :
                    (kind.equipsInto ?? []).map(alts => ({prefix:alts[0].split('.')[0], side:null})),
                names = [];
            for (const prefix of [...new Set(refs.map(r => r.prefix))]) {
                const of = refs.filter(r => r.prefix === prefix),
                    sides = [...new Set(of.map(r => r.side))];
                // (A slot there's no name for: its id's)
                names.push(!NAMED.includes(prefix) ? prefix.replaceAll('_', ' ') : of.length > 1 ? i18n(`slot-${prefix}-many`) :
                    sides[0] === null ? i18n(`slot-${prefix}`) : i18n(`slot-${prefix}-${sides[0] ? 'left' : 'right'}`));
            }
            return names.join(i18n('slot-join'));
        }
    });
})(hc);
