(pkg => {
    'use strict';
    
    const {FIXTURE_TYPES, ITEM_GOLD, ITEM_BANDAGE, ITEM_LOCK_PICK} = pkg,
        NONE = 'which there is none of', // what's said of what's named, and isn't there
        NO_FLUID = 'which is no fluid';
    
    /*  Whether what the game's data (data: see Maps.loadIndex) names is there, once it's all
        defined: each thing in it that names another (what a chest breaks into, what an item
        decays into, a species' corpse...) that there is none of is warned of. */
    pkg.checkData = data => {
        const {items, fixtures, gases, effects, species, backgrounds, traits, skills, recipes, crafts, Items, Damage} = pkg,
            
            warn = (...text) => console.warn(...text),
            
            // (What a list of items, see Items.parseItemList, can give: their kinds)
            kindsIn = list => Items.listEntries(list ?? []).map(e => e.kind),
            isFluid = id => items.get(id)?.fluid,
            holdsThings = id => items.get(id)?.inventory,
            isTrait = id => species.get(id) || pkg.traitById(id),
            isPlace = ({sort, id}) => id === null || (sort === 'item' ? Items.categories().includes(id) || items.get(id) :
                FIXTURE_TYPES.includes(id) || fixtures.get(id)),
            // (Where a kind decays that there's no such place, as the data has it: see Decayable.js)
            noPlaces = kind => [...kind.decay?.insideOf ?? [], ...kind.decay?.notInsideOf ?? []].filter(p => !isPlace(p))
                .map(p => p.sort + '.' + p.id),
            // (Not there: for ids already known not to be)
            nowhere = () => false,
            
            // What each thing of each sort names: [the sort, all of them, thing => [[what's said
            // of it, the ids (one that's not given is none), what there is (a table, or whether
            // there's one with an id), what's wrong if there isn't (NONE, if not given)]...]]
            NAMED = [
                ['Fixture', fixtures, f => [
                    ['releases gas', [f.spores?.gas], gases],
                    ['gives off gas', [f.emits?.gas], gases],
                    ['leaves fixture', [f.destroyInto], fixtures],
                    ['decays into', [f.decay?.into], fixtures],
                    ['decays (or not) inside', noPlaces(f), nowhere],
                    ['pours', Object.keys(f.discharge?.pours ?? {}), isFluid, NO_FLUID],
                    ['holds', [f.holds?.fluid], isFluid, NO_FLUID],
                    ['takes offerings of', f.offerings ?? [], isFluid, NO_FLUID],
                    ['is cleansed into surface mix', [f.cleansed?.into], pkg.surfaceMix],
                    ['breaks into item', kindsIn(f.breaksInto), items],
                    ['is harvested for item', kindsIn(f.harvest?.items), items],
                    ['leaves surface mix', [f.leaves], pkg.surfaceMix],
                    ['spawns', Object.keys(f.spawner?.spawns ?? {}), pkg.enemyTrees, 'which is no enemy or group'],
                    // (Who's always by one: see Keepers.js)
                    ['is kept by species', [f.keeper?.species], species],
                    ['is kept by background', [f.keeper?.background], backgrounds],
                    ['is kept by one who mends or makes with skill', [...f.keeper?.mends ?? [], ...f.keeper?.crafts ?? []], skills],
                    ['has things made of or into', (f.keeper?.makes ?? []).flatMap(m =>
                        [...m.with.filter(id => !items.get(id)), ...Items.unknownIn(m.into)]), nowhere]
                ]],
                ['Item', items, it => [
                    ['boils to gas', [it.boils?.gas], gases],
                    ['cools to', [it.sears?.into], id => items.get(id)?.loose, 'which isn\'t a loose material'],
                    ['blows as gas', [it.blows?.gas], gases],
                    ['dissolves as', [it.dissolves], items],
                    ['decays into', [it.decay?.into], items],
                    ['decays (or not) inside', noPlaces(it), nowhere],
                    ['gives or cures', [it.infects?.effect, ...it.cures], effects, 'which there is no effect of'], // (see Ailments.js)
                    ['leaves tatters', [it.tatters?.into], items],
                    ['cooks into', [it.cooks?.into, it.cooks?.burnt], items], // (see Cooking.js)
                    // (A torch, lit and put out: see Lighting.js)
                    ['lights into', [it.lights?.into], id => items.get(id)?.lit, 'which isn\'t something lit'],
                    ['goes out into', [it.lit?.out], id => items.get(id)?.lights, 'which isn\'t something to light'],
                    ['has category', [it.category], id => Items.categories().includes(id), 'not in itemCategories'],
                    // (Its category's, if there is such a one)
                    ['has subcategory', [it.subcategory], id => it.category && !Items.categories().includes(it.category) ||
                        Items.subcategoryCategory(id) === it.category, 'not one of its category\'s (see itemCategories)'],
                    ['can be equipped, and has subcategory', pkg.needsSkill(it) ? [it.subcategory] : [], pkg.subcategorySkill,
                        'which no skill has'],
                    // (Its parts: innate, each with a slot of it to go in: Maynard, 12-15)
                    ['has part', kindsIn(it.parts), id => items.get(id)?.innate, 'which isn\'t innate'],
                    ...Items.CONSUME_EFFECTS.map(e => ['has ' + e + ' for species', Object.keys(it[e]).filter(id => id !== '*'), isTrait,
                        NONE + ' (nor a trait)'])
                ]],
                ['Gas', gases, g => [
                    ['leaves', [g.leaves?.kind], isFluid, 'which isn\'t a loose material or a fluid'],
                    ['gives effect', [g.gives?.effect], effects]
                ]],
                ['Effect', effects, e => [
                    ['wakes at', [e.wakesAt, e.rousableAt], id => (effects.get(id)?.bloodAlcohol ?? null) !== null, 'which is no drink effect']
                ]],
                ['Material', {list:() => pkg.solids.getMaterials()}, m => [['leaves debris', m.debris.map(d => d.kind), items]]],
                ['Solid', pkg.solids, s => [['leaves surface mix', [s.leaves], pkg.surfaceMix]]],
                ['Surface', pkg.surfaces, s => [['holds surface mix', [s.mix], pkg.surfaceMix]]],
                ['Recipe', recipes, r => [
                    ['takes', r.with, items],
                    ['takes or makes', [r.in, r.into, r.spoiled], isFluid, NO_FLUID],
                    ['takes the skill', [r.skill], skills]
                ]],
                ['Craft', crafts, c => [
                    ['takes', Object.keys(c.from), items],
                    ['makes', [...Items.unknownIn(c.into), ...Items.unknownIn(c.spoiled)], nowhere],
                    ['takes fixture', typeof c.workshop === 'string' ? [c.workshop] : [], fixtures],
                    ['takes the skill', c.skills, skills]
                ]],
                ['Skill', skills, s => [['has subcategory', s.subcategories, Items.subcategoryCategory, 'which no item category has']]],
                ['Species', species, s => [
                    ['has doll', s.doll === pkg.Slots.NO_DOLL ? [] : [s.doll], pkg.dolls],
                    ['has in its body', kindsIn(s.body), items],
                    ['allows background', s.backgrounds ?? [], backgrounds],
                    ['leaves corpse', [s.corpse ?? Items.DEFAULT_CORPSE].filter(id => id !== Items.NO_CORPSE), holdsThings, NONE + ' that holds things'],
                    ['has hide', [s.hide], pkg.hides],
                    ['is butchered for item', kindsIn(s.butchered?.items), items]
                ]],
                ['Background', backgrounds, b => [
                    ['allows species', b.species ?? [], species],
                    ['gives item', kindsIn(b.items), items]
                ]],
                ['Trait', traits, t => [
                    ['leaves corpse', t.attrs.corpse === Items.NO_CORPSE ? [] : [t.attrs.corpse], holdsThings, NONE + ' that holds things']
                ]],
                ['Enemy', pkg.enemies, e => [['carries item', kindsIn(e.items), items]]]
            ],
            
            // What each has by damage type (see Damage.js): [the sort, all of them, thing => {what:
            // a map}, those of them keyed by types alone, not categories]
            BY_DAMAGE = [
                ['Item', items, ({equip, ammo, heals, hurts, treat}) => ({
                    damage:equip?.damage, armor:equip?.armor, penetration:equip?.penetration, resistance:equip?.resistance,
                    ammo:ammo?.damage, ammoPenetration:ammo?.penetration, heals, hurts, treat:treat?.heal
                }), ['damage', 'ammo', 'hurts']],
                ['Species', species, ({damage, resistance, immunities}) => ({damage, resistance, immunities}), ['damage']],
                ['Enemy', pkg.enemies, ({damage, armor, penetration, resistance, immunities}) =>
                    ({damage, armor, penetration, resistance, immunities}), ['damage']],
                ['Trait', traits, ({resistance, armor, immunities, attrs}) =>
                    ({resistance, armor, immunities, damage:attrs.damage}), ['damage']],
                ['Gas', gases, ({heals, hurts}) => ({heals, hurts}), ['hurts']],
                ['Effect', effects, ({hurts}) => ({hurts}), ['hurts']],
                ['Fixture', fixtures, ({damage, immunities}) => ({damage, immunities}), ['damage']]
            ];
        
        for (const [sort, table, named] of NAMED) {
            for (const thing of table.list()) {
                for (const [does, ids, known, wrong = NONE] of named(thing)) {
                    const has = typeof known === 'function' ? known : id => known.get(id);
                    for (const id of ids) if (id !== undefined && id !== null && id !== '' && !has(id)) warn(sort, thing.id, does, id, wrong);
                }
            }
        }
        for (const [sort, table, mapsOf, types] of BY_DAMAGE) {
            for (const thing of table.list()) {
                for (const [what, map] of Object.entries(mapsOf(thing))) {
                    for (const k of Damage.badKeys(map, types.includes(what))) {
                        warn(sort, thing.id, 'has', what, 'for', k, 'which is no damage type or category');
                    }
                }
            }
        }
        
        // The kinds of item the code goes by
        if (!items.get(ITEM_GOLD)) warn('There is no gold: no item', ITEM_GOLD);
        if (!items.get(ITEM_BANDAGE)) warn('There are no bandages (for First Aid): no item', ITEM_BANDAGE);
        if (!items.get(ITEM_LOCK_PICK)) warn('There are no lock picks (for Lockpicking): no item', ITEM_LOCK_PICK);
        const broken = pkg.durability.brokenWeapon();
        if (broken && !Items.subcategoryCategory(broken.subcategory)) {
            warn('A broken weapon has subcategory', broken.subcategory, 'which no item category has');
        }
        
        // Skills trained, favored and used (see Skills.js)
        pkg.warnSkills(Object.keys(data.rules?.untrainedPenalties ?? {}), 'The untrainedPenalties rule');
        for (const s of species.list()) {
            pkg.warnSkills([...s.trained, ...s.favored, ...s.attackSkill ? [s.attackSkill] : []], 'Species ' + s.id, s.playable);
        }
        for (const b of backgrounds.list()) pkg.warnSkills([...b.trained, ...b.favored], 'Background ' + b.id, b.playable);
        for (const t of traits.list()) {
            pkg.warnSkills([...t.trained, ...t.favored, ...t.attrs.attackSkill ? [t.attrs.attackSkill] : []], 'Trait ' + t.id);
        }
        for (const e of pkg.enemies.list()) pkg.warnSkills([...e.trained, ...e.favored, ...Object.keys(e.skills)], 'Enemy ' + e.id);
        
        // Traits (backgrounds are traits too: see Traits.js)
        for (const s of species.list()) pkg.warnTraits(s.traits, 'Species ' + s.id);
        for (const t of [...traits.list(), ...backgrounds.list()]) {
            const whose = (t.type === 'background' ? 'Background ' : 'Trait ') + t.id;
            pkg.warnTraits(t.traits, whose);
            pkg.warnTraits(pkg.boonTraits(t.boon), whose + '\'s boon');
            pkg.warnTraits(pkg.traitsRequired(t), whose + '\'s requires');
        }
        
        // Bodies' parts (see Dolls.js), and the character block's backgrounds
        for (const problem of pkg.Slots.dollProblems()) warn(problem);
        pkg.warnBackgrounds(pkg.character.backgrounds, 'The character block');
    };
})(hc);
