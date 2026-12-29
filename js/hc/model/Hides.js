/*  Hides (a module included in Game; Maynard, 12-28): what a thing of leather is the hide of.
    Butchering a creature gives its hide at times (its species' "hide", the id of one of the
    data's hides: items.json5's "hides"; see SkillUses.playerButcher), that a tannery in town
    makes leather of, and Leatherworking boots, gloves, armor and the rest: "goblin hide boots",
    "ogre skin gloves" (see Crafts.js). An item has its own hide (it.hide, the id; saved), kept
    from the raw hide on; one without is of plain leather.
    
    A hide is {id, name ("ogre skin"), plural, description, resistance (by damage type, or
    null), value (times what's of plain leather, for it raw or tanned, and for what's made of
    it), gear (coins more for armor made of it)}. Its resistance is worn with each piece of
    armor made of it, as a ring's is (see Combat.resistanceFor): armor, gloves, boots, each on
    its own; a belt or a pack of it gives none.
    
    What can be of a hide (see takesHide): what's of leather, but for a repair kit. What it's
    called is its hide's name before its own, or what its kind's ofHide says ("{hide} boots":
    see Items.js). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {check, isObj} = pkg,
        {text, nonNeg} = check,
        LEATHER = 'leather', // (a material's id)
        ARMOR = 'armor'; // (an item's category)
    
    let hides = new Map(); // id -> a hide (see above)
    
    pkg.hides = {
        /*  The data's hides ({id:{name, ...}}: see above), made usable. Returns what's wrong
            with them, in words ([] if nothing). */
        define: byId => {
            const problems = [];
            hides = new Map();
            for (const [id, h] of Object.entries(isObj(byId) ? byId : {})) {
                const at = check.problems(`hides.${id}`),
                    ok = isObj(h) ? at.all(h, [
                        ['name', text],
                        ['plural', h.plural === undefined || text(h.plural), 'should be ' + text.says],
                        ['description', h.description === undefined || text(h.description), 'should be ' + text.says],
                        ['resistance', h.resistance === undefined || (pkg.Damage.isMap(h.resistance, Number.isFinite) &&
                            !pkg.Damage.badKeys(h.resistance).length), 'should be {damage type:number}'],
                        ['value', nonNeg(h.value ?? 1), 'should be ' + nonNeg.says],
                        ['gear', nonNeg(h.gear ?? 0), 'should be ' + nonNeg.says]
                    ]) : at.bad('should be {name, plural, description, resistance, value, gear}', h);
                if (!ok) {
                    problems.push(...at.list);
                } else {
                    hides.set(id, {
                        id, name:h.name, plural:h.plural ?? h.name + 's', description:h.description ?? '',
                        resistance:structuredClone(h.resistance ?? null), value:h.value ?? 1, gear:h.gear ?? 0
                    });
                }
            }
            return problems;
        },
        
        get: id => hides.get(id) ?? null,
        list: () => [...hides.values()],
        
        /*  Whether an item kind (or its id) can be of a hide (see above). */
        takes: kind => {
            const k = typeof kind === 'string' ? pkg.items.get(kind) : kind;
            return k?.material === LEATHER && !k.repairKit;
        }
    };
    
    pkg.Hides = new JS.Module('Hides', {
        /*  Item it's hide (see above), or null if it's of none. */
        hideOf: function(it) {return it?.hide === undefined ? null : hides.get(it.hide) ?? null;},
        
        /*  Whether item it can be of a hide (see above). */
        takesHide: function(it) {return pkg.hides.takes(this.itemKind(it));},
        
        /*  Item it, if it can be, is of the hide with this id (null for none). Returns it. */
        setHide: function(it, id) {
            if (id && hides.has(id) && this.takesHide(it)) it.hide = id;
            return it;
        },
        
        /*  Name, of item it, with its hide in it (see above). */
        hideName: function(it, name) {
            const h = this.hideOf(it), one = it.count === 1, says = h && this.itemKind(it).ofHide?.[one ? 0 : 1];
            return !h ? name : !says ? i18n('item-of-hide', h.name, name) :
                says.replaceAll('{hide}', h.name).replaceAll('{hides}', h.plural);
        },
        
        /*  What an item kind (its id) is called without the hide it's of ("boots"), where that's
            plain already: in a list of what a hide makes. */
        bareName: function(id) {
            const k = pkg.items.get(id);
            return k?.ofHide ? k.ofHide[0].replaceAll('{hide}', '').trim() : k?.name ?? id;
        },
        
        /*  What wearing item it resists for its hide, by damage type, or null: only armor does. */
        hideResistance: function(it) {return this.itemKind(it).category === ARMOR ? this.hideOf(it)?.resistance ?? null : null;},
        
        /*  What item it resists, worn, by damage type: its kind's, and its hide's (null for
            neither). */
        itemResistance: function(it) {
            const kinds = this.itemKind(it).equip?.resistance, hide = this.hideResistance(it);
            return !hide ? kinds || null : Object.fromEntries(pkg.Damage.typesIn()
                .map(t => [t, pkg.Damage.sumOf([kinds, hide].filter(Boolean), t)]).filter(([, n]) => n));
        },
        
        /*  What item it, worth value, is worth for its hide, in coins (see above). */
        hideValue: function(it, value) {
            const h = this.hideOf(it);
            return h ? value * h.value + (this.itemKind(it).category === ARMOR ? h.gear : 0) : value;
        }
    });
})(hc);
