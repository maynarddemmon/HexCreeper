/*  Crafts (a module included in Game; Maynard, 12-27): what's fashioned out of scraps, by a
    skill, anywhere: lock picks with Lockpicking, an armorsmith's or a weaponsmith's kit with
    Armorsmithing or Weaponsmithing, arrows and bolts with Fletching. No screen of its own
    ("let's try to get away without one"): each is a button on the card of anything that goes
    into it, in the Inventory.
    
    A craft (data/recipes.json5's "crafts"; pkg.crafts): {name, skill (the id of the one it
    takes, that the piece can use; or a list, any of which will do: kept as skills, a list
    either way), workshop (true if it takes a workshop for the skill next to the piece, a
    forge: Maynard, 12-28, Feyrugda; see Repair.workshopNear), from ({item id:how many}: all used up either way), into
    and spoiled (lists of items, as an enemy's: what it makes, and what's left if it goes
    wrong), difficulty (of the check: see SkillUses.skillCheck)}.
    
    A piece of yours that carries what a craft takes (anywhere in what it carries) tries it
    for an action. Only a success earns XP, as with a lock. */
(pkg => {
    'use strict';
    
    const {Subtypes, check} = pkg,
        isId = v => typeof v === 'string' && !!v,
        isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
    
    pkg.crafts = new Subtypes('craft', (r, id, at = check.problems()) => {
        const skills = Array.isArray(r.skill) ? r.skill : [r.skill],
            [into, spoiled] = [r.into, r.spoiled ?? []].map(v => pkg.Items.parseItemList(v));
        return at.all(r, [
            ['skill', skills.length > 0 && skills.every(isId), 'should be a skill\'s id, or a list of them'],
            ['workshop', r.workshop === undefined || typeof r.workshop === 'boolean', 'should be true or false'],
            ['from', isObj(r.from) && Object.keys(r.from).length > 0 && Object.values(r.from).every(n => Number.isInteger(n) && n > 0),
                'should be {item id:how many}'],
            ['into', !!into?.length, 'should be ' + pkg.Items.parseItemList.says],
            ['spoiled', !!spoiled, 'should be ' + pkg.Items.parseItemList.says],
            ['difficulty', Number.isFinite(r.difficulty), 'should be a number']
        ]) ? {skills:[...skills], workshop:!!r.workshop, from:{...r.from}, into, spoiled, difficulty:r.difficulty} : null;
    });
    
    pkg.Crafts = new JS.Module('Crafts', {
        /*  The crafts piece p could try with an item of kind (one of those it takes): those
            whose skill it can use. */
        craftsWith: function(p, kind) {
            return pkg.crafts.list().filter(r => r.from[kind] && this.craftSkill(p, r));
        },
        
        /*  The id of the skill piece p would try craft with: of those that will do and it can
            use, the one it's likeliest to do it with; or null. */
        craftSkill: function(p, craft) {
            const at = id => this.checkChance(p, id, craft.difficulty);
            return craft.skills.filter(id => this.canUseSkill(p, id)).reduce((b, id) => b === null || at(id) > at(b) ? id : b, null);
        },
        
        /*  Why piece p can't try craft id: '' if it can, else 'over', 'player', 'missing' (no
            such craft), 'untrained', 'short' (it doesn't carry all it takes), 'forge' (it takes a
            workshop, and there's none next to it) or 'ap'. */
        craftProblem: function(p, id) {
            const craft = pkg.crafts.get(id);
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !craft ? 'missing' :
                !this.craftSkill(p, craft) ? 'untrained' :
                Object.entries(craft.from).some(([kind, n]) => this.countOf(p, kind) < n) ? 'short' :
                craft.workshop && !craft.skills.some(id => this.workshopNear(p, id)) ? 'forge' :
                this.canAct(p) ? '' : 'ap';
        },
        
        /*  What craft takes ("1 metal scrap and 1 leather scrap", in a list), makes and
            leaves if it goes wrong, by name: {from, into, spoiled}. */
        craftLabels: function(craft) {
            const label = ({kind, count}) => this.itemLabel({kind, count:Array.isArray(count) ? count[1] : count ?? 1}),
                all = list => list.map(label).join(', ');
            return {
                from:all(Object.entries(craft.from).map(([kind, count]) => ({kind, count}))), into:all(craft.into), spoiled:all(craft.spoiled)
            };
        },
        
        /*  Piece p tries craft id, if it can (see craftProblem), for an action: what it takes
            is used up either way (but failing, with a trait for it: see Traits.js, thrifty).
            Logged, and shown. Returns whether it tried. */
        playerCraft: function(p, id) {
            return this.doAction(p, !this.craftProblem(p, id), null, () => {
                const craft = pkg.crafts.get(id), {from, into:what} = this.craftLabels(craft),
                    {success, roll, chance} = this.skillCheck(p, this.craftSkill(p, craft), craft.difficulty, 'success');
                const kept = !success && this.traitHas(p, 'thrifty');
                if (!kept) for (const [kind, n] of Object.entries(craft.from)) this.removeKind(p, kind, n);
                const got = kept ? '' : this.giveRolled(p, success ? craft.into : craft.spoiled, () => this.combatRoll()).join(', ');
                this.usedSkill(p, {kind:'craft', what, from, got, success, roll, chance, ...kept ? {kept} : {}}, p.x, p.y, got || myt.I18N.get('fx-nothing'));
            });
        }
    });
})(hc);
