/*  Crafts (a module included in Game; Maynard, 12-27): what's fashioned out of scraps, by a
    skill, anywhere: lock picks with Lockpicking, an armorsmith's or a weaponsmith's kit with
    Armorsmithing or Weaponsmithing, arrows and bolts with Fletching. No screen of its own
    ("let's try to get away without one"): each is a button on the card of anything that goes
    into it, in the Inventory.
    
    A craft (data/recipes.json5's "crafts"; pkg.crafts): {name, skill (the id of the one it
    takes, that the piece can use; or a list, any of which will do: kept as skills, a list
    either way), workshop (true if it takes a workshop for the skill next to the piece, a
    forge: Maynard, 12-28, Feyrugda; see Repair.workshopNear; or the id of the kind of fixture
    it takes: a tannery), kit (true: or, in place of
    that, a repair kit for the skill with it, not used up: leather's), from ({item id:how many}: all used up either way), into
    and spoiled (lists of items, as an enemy's: what it makes, and what's left if it goes
    wrong), difficulty (of the check: see SkillUses.skillCheck), refines (true: ore or metal at
    a forge, Maynard, 12-28: only what it's called), tans (true: the same, of a hide)}. A fluid it makes (quicksilver, out of
    cinnabar) goes into what the piece carries to drink out of that's empty, or has some in it
    already (see craftRoom); it takes room for all of it.
    
    What's made that can be well made (see Quality.js; Maynard, 12-28) is plain on a success,
    and FINE on a critical one (as an attack's: see Combat.critOdds). BEST takes a BEST_OF: a
    craft whose data says masterwork has another beside it, "<id>_masterwork", harder by
    BEST_HARDER, that takes one as well and makes one thing of that grade; gone wrong, the
    BEST_OF's left (see addMasterworks). Those are offered on the BEST_OF's own card.
    
    What's of a creature's hide (see Hides.js; Maynard, 12-28) makes things of that hide: what
    a craft takes of it is all of one, that of the thing whose card it's on, or, on another's (a
    metal scrap's), plain leather if there's enough, else the first that there is.
    
    A piece of yours that carries what a craft takes (anywhere in what it carries) tries it
    for an action. Only a success earns XP, as with a lock. */
(pkg => {
    'use strict';
    
    const {Subtypes, check} = pkg,
        FINE = 'fine', BEST = 'masterwork', BEST_OF = 'feyrugda', // (grades' ids, and an item's)
        BEST_HARDER = 6,
        isId = v => typeof v === 'string' && !!v,
        isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
    
    pkg.crafts = new Subtypes('craft', (r, id, at = check.problems()) => {
        const skills = Array.isArray(r.skill) ? r.skill : [r.skill],
            [into, spoiled] = [r.into, r.spoiled ?? []].map(v => pkg.Items.parseItemList(v));
        return at.all(r, [
            ['skill', skills.length > 0 && skills.every(isId), 'should be a skill\'s id, or a list of them'],
            ['refines', r.refines === undefined || typeof r.refines === 'boolean', 'should be true or false'],
            ['tans', r.tans === undefined || typeof r.tans === 'boolean', 'should be true or false'],
            ['masterwork', r.masterwork === undefined || typeof r.masterwork === 'boolean', 'should be true or false'],
            ['kit', r.kit === undefined || typeof r.kit === 'boolean', 'should be true or false'],
            ['workshop', r.workshop === undefined || typeof r.workshop === 'boolean' || isId(r.workshop), 'should be true or false, or a fixture\'s id'],
            ['from', isObj(r.from) && Object.keys(r.from).length > 0 && Object.values(r.from).every(n => Number.isInteger(n) && n > 0),
                'should be {item id:how many}'],
            ['into', !!into?.length, 'should be ' + pkg.Items.parseItemList.says],
            ['spoiled', !!spoiled, 'should be ' + pkg.Items.parseItemList.says],
            ['difficulty', Number.isFinite(r.difficulty), 'should be a number']
        ]) ? {skills:[...skills], workshop:r.workshop ?? false, kit:!!r.kit, masterwork:!!r.masterwork, best:false, refines:!!r.refines, tans:!!r.tans, from:{...r.from}, into, spoiled, difficulty:r.difficulty} : null;
    });
    
    /*  The crafts that make something BEST, beside those that can (see above), once they're
        defined. */
    pkg.addMasterworks = () => {
        const {byId} = pkg.crafts;
        for (const c of pkg.crafts.list()) {
            if (!c.masterwork) continue;
            const id = c.id + '_' + BEST;
            byId.set(id, {...c, id, masterwork:false, best:true, difficulty:c.difficulty + BEST_HARDER, from:{...c.from, [BEST_OF]:1},
                into:[{...c.into[0], count:[1, 1], quality:pkg.qualities.parse(BEST)}], spoiled:pkg.Items.parseItemList([BEST_OF])});
        }
    };
    
    pkg.Crafts = new JS.Module('Crafts', {
        /*  The crafts piece p could try with an item of kind (one of those it takes): those
            whose skill it can use (but for the best, only with what makes them so). */
        craftsWith: function(p, kind) {
            return pkg.crafts.list().filter(r => r.from[kind] && (!r.best || kind === BEST_OF) && this.craftSkill(p, r));
        },
        
        /*  The id of the skill piece p would try craft with: of those that will do and it can
            use, the one it's likeliest to do it with; or null. */
        craftSkill: function(p, craft) {
            const at = id => this.checkChance(p, id, craft.difficulty);
            return craft.skills.filter(id => this.canUseSkill(p, id)).reduce((b, id) => b === null || at(id) > at(b) ? id : b, null);
        },
        
        /*  Whose hide what piece p puts in craft would be (see above): hide, if given (an id,
            or null for plain leather), else what there's enough of; null for plain, or if none
            of it could be of any. */
        craftHide: function(p, craft, hide) {
            const of = Object.entries(craft.from).filter(([kind]) => pkg.hides.takes(kind));
            return !of.length ? null : hide !== undefined ? hide :
                [null, ...pkg.hides.list().map(h => h.id)].find(id => of.every(([kind, n]) => this.countOf(p, kind, id) >= n)) ?? null;
        },
        
        /*  Why piece p can't try craft id, with what's of hide (see craftHide): '' if it can,
            else 'over', 'player', 'missing' (no
            such craft), 'untrained', 'short' (it doesn't carry all it takes), 'place' (it takes a
            kind of fixture, and there's none next to it), 'forge' (it takes a
            workshop, and there's none next to it), 'kit' (that, or a
            kit), 'vessel' (it makes a fluid, and there's not
            the room for it) or 'ap'. */
        craftProblem: function(p, id, hide) {
            const craft = pkg.crafts.get(id), of = craft && p ? this.craftHide(p, craft, hide) : null;
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !craft ? 'missing' :
                !this.craftSkill(p, craft) ? 'untrained' :
                Object.entries(craft.from).some(([kind, n]) => this.countOf(p, kind, pkg.hides.takes(kind) ? of : undefined) < n) ? 'short' :
                isId(craft.workshop) ? (this.workshopNear(p, null, craft.workshop) ? this.canAct(p) ? '' : 'ap' : 'place') :
                craft.workshop && !craft.skills.some(id => this.workshopNear(p, id) || craft.kit && this.repairKitOf(p, id)) ? (craft.kit ? 'kit' : 'forge') :
                craft.into.some(({kind, count}) => pkg.items.get(kind)?.fluid && this.craftVessels(p, kind).reduce((n, [, ml]) => n + ml, 0) < count[1]) ? 'vessel' :
                this.canAct(p) ? '' : 'ap';
        },
        
        /*  What piece p carries that fluid could go into (see above), and how many mL of it each
            has room for: [[item, mL]]. */
        craftVessels: function(p, fluid) {
            const out = [], look = holder => {
                for (const it of holder?.inventory?.items ?? []) {
                    const kind = this.itemKind(it), liquid = this.liquidIn(it);
                    if (kind.category === 'drink' && kind.inventory?.fluids) {
                        if (!it.inventory?.items.length || liquid && Object.keys(liquid.parts).every(f => f === fluid)) {
                            const ml = this.fitCount(it, this.makeLiquid(fluid, 1000000));
                            if (ml > 0) out.push([it, ml]);
                        }
                    } else {
                        look(it);
                    }
                }
            };
            look(p);
            return out;
        },
        
        /*  What craft takes ("1 metal scrap and 1 leather scrap", in a list), makes and
            leaves if it goes wrong, by name, of hide (an id, or null): {from, into, spoiled}. */
        craftLabels: function(craft, hide = null) {
            const label = ({kind, count, quality}) => {
                    const n = Array.isArray(count) ? count[1] : count ?? 1;
                    return this.itemLabel(pkg.items.get(kind)?.fluid ? this.makeLiquid(kind, n) : this.setHide({kind, count:n, ...quality ? {quality:quality[0][0]} : {}}, hide));
                },
                all = list => list.map(label).join(', ') || myt.I18N.get('craft-nothing');
            return {
                from:all(Object.entries(craft.from).map(([kind, count]) => ({kind, count}))), into:all(craft.into), spoiled:all(craft.spoiled)
            };
        },
        
        /*  Piece p tries craft id, with what's of hide (see craftHide), if it can (see craftProblem), for an action: what it takes
            is used up either way (but failing, with a trait for it: see Traits.js, thrifty).
            On a critical success, what can be well made is (see above). Logged, and shown.
            Returns whether it tried. */
        playerCraft: function(p, id, hide) {
            return this.doAction(p, !this.craftProblem(p, id, hide), null, () => {
                const craft = pkg.crafts.get(id), of = this.craftHide(p, craft, hide), {from, into:what} = this.craftLabels(craft, of),
                    {success, roll, chance} = this.skillCheck(p, this.craftSkill(p, craft), craft.difficulty, 'success');
                const kept = !success && this.traitHas(p, 'thrifty'), fine = success && roll <= this.critOdds(p, null, chance).crit;
                if (!kept) for (const [kind, n] of Object.entries(craft.from)) this.removeKind(p, kind, n, p, pkg.hides.takes(kind) ? of : undefined);
                const made = kept ? [] : success ? craft.into : craft.spoiled, isFluid = e => !!pkg.items.get(e.kind)?.fluid,
                    got = [...this.giveRolled(p, made.filter(e => !isFluid(e)), () => this.combatRoll(), 1, fine ? FINE : null, of), ...made.filter(isFluid).map(({kind, count}) => {
                        const label = this.itemLabel(this.makeLiquid(kind, count[1]));
                        let ml = count[1];
                        for (const [it, room] of this.craftVessels(p, kind)) {
                            const n = Math.min(room, ml);
                            if (n > 0) this.addItem(it, this.makeLiquid(kind, n), true);
                            ml -= n;
                        }
                        return label;
                    })].join(', ');
                this.usedSkill(p, {kind:'craft', what, ...craft.refines ? {refines:true} : craft.tans ? {tans:true} : {}, from, got, success, roll, chance, ...kept ? {kept} : {}}, p.x, p.y, got || myt.I18N.get('fx-nothing'));
            });
        }
    });
})(hc);
