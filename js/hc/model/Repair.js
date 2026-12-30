/*  Repair (a module included in Game): mending what wears (see Durability.js).
    
    A piece of yours repairs something it carries that's worn (anywhere in what it carries,
    equipped or not: playerRepair, for the repairCost rule's action points), with the
    skill for it (repairSkillOf): Leatherworking for what's of leather (Maynard, 12-28),
    Weaponsmithing for a weapon, Armorsmithing for armor or a shield, Tinkering for a digging
    tool, and all the rest (Maynard, 12-23: a lantern, a flask, a ring, a pack); only if it can
    use that skill (Maynard, 12-20: they can't be used untrained, see skills.json5; untrained,
    it isn't offered it: see InventoryControl). A try is a check (see SkillUses.skillCheck)
    against the repair's difficulty: the next condition up's (items.json5's itemConditions'
    repair), and on a success it's at that condition's least (fair 60 to good 75; poor 30 to
    fair 50). Away from a workshop, each try uses up a repair kit for the skill (an item whose
    kind's repairKit it is: a weaponsmith's kit...), and it goes only as far as good; next to a
    workshop (a fixture whose workshop has the skill: a forge), it needs no kit, and goes all
    the way: from broken, and up to perfect (the conditions whose repair says workshop). Only a
    success earns XP. Logged, and shown. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {SKILL_WEAPONSMITHING, SKILL_ARMORSMITHING, SKILL_LEATHERWORKING, SKILL_TINKERING} = pkg,
        LEATHER = 'leather'; // (a material's id)
    
    pkg.Repair = new JS.Module('Repair', {
        /*  The id of the skill item it is repaired with (see above), or null if it doesn't
            wear. */
        repairSkillOf: function(it) {
            const kind = this.isDurable(it) ? this.itemKind(it) : null;
            return !kind ? null : kind.material === LEATHER ? SKILL_LEATHERWORKING : kind.tool ? SKILL_TINKERING : kind.role === 'weapon' ? SKILL_WEAPONSMITHING :
                kind.category === 'armor' ? SKILL_ARMORSMITHING : SKILL_TINKERING;
        },
        
        /*  The condition repairing item it would bring it up to (the next up: see
            Durability.js), or null if it's as good as it gets (or doesn't wear). */
        repairTarget: function(it) {
            const now = this.conditionOf(it), all = pkg.durability.conditions(),
                i = now ? all.findIndex(c => c.name === now.name) : -1;
            return i > 0 ? all[i - 1] : null;
        },
        
        /*  A workshop for the skill with this id (see above) piece p is on or next to, in
            reach (a fixture you know of), or null. With kind (a fixture kind's id), one of that
            instead. */
        workshopNear: function(p, skill, kind = null) {
            for (const {x, y} of this.cellsAround(p, 'hand')) {
                const f = this.fixtureAt(x, y);
                if (f && (kind ? f.subtype === kind : this.fixtureType(f).workshop?.includes(skill))) return f;
            }
            return null;
        },
        
        /*  A repair kit for the skill with this id piece p carries (anywhere in what it
            carries: see ItemKinds.js, repairKit), or null. */
        repairKitOf: function(p, skill) {
            const find = holder => {
                for (const it of holder?.inventory?.items ?? []) {
                    if (this.itemKind(it).repairKit === skill) return it;
                    const inner = find(it);
                    if (inner) return inner;
                }
                return null;
            };
            return find(p);
        },
        
        // (What a try costs: repairCost, see Combat.js, ACTION_COSTS.)
        
        /*  What piece p repairing item id would be (see above): {skill, target (the
            condition), difficulty, chance (%), workshop (the fixture, or null), kit (the
            kit it would use up, or null)}, or null if it isn't one it carries that wears,
            or it's as good as it gets. */
        repairOdds: function(p, id) {
            const it = p?.owner === 'player' ? this.findItem(p, id)?.item : null,
                skill = this.repairSkillOf(it), target = skill ? this.repairTarget(it) : null;
            if (!target) return null;
            const workshop = this.workshopNear(p, skill), difficulty = target.repair.difficulty;
            return {
                skill, target, difficulty, chance:this.checkChance(p, skill, difficulty), workshop,
                kit:workshop ? null : this.repairKitOf(p, skill)
            };
        },
        
        /*  Why piece p can't repair item id (see above): '' if it can, else 'over',
            'player', 'missing', 'unworn' (it doesn't wear), 'whole' (it's as good as it
            gets), 'untrained' (it can't use the skill for it: Maynard, 12-20), 'workshop' (the
            next condition takes a workshop, and there's none next to it, nor has it a trait to
            do without: see Traits.js, masterly), 'nokit' (no kit for it, and no workshop) or
            'ap'. */
        repairProblem: function(p, id) {
            const it = p?.owner === 'player' ? this.findItem(p, id)?.item : null,
                odds = this.repairOdds(p, id);
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !it ? 'missing' :
                !this.isDurable(it) ? 'unworn' : !odds ? 'whole' : !this.canUseSkill(p, odds.skill) ? 'untrained' :
                odds.target.repair.workshop && !odds.workshop && !this.traitHas(p, 'masterly') ? 'workshop' : !odds.workshop && !odds.kit ? 'nokit' :
                !this.canAfford(p, this.repairCost(p)) ? 'ap' : '';
        },
        
        /*  Piece p tries to repair item id, if it can (see repairProblem): a check of its
            skill (see repairOdds); on a success, it's at the next condition's least. Away
            from a workshop, a kit is used up either way (but failing, with a trait for it: see
            Traits.js, thrifty). A weapon brought to perfect may be keen (hones: see
            Durability.keenDamage). Only a success earns XP. Logged, and shown. Returns whether
            it tried. */
        playerRepair: function(p, id) {
            return this.doAction(p, !this.repairProblem(p, id), () => this.repairCost(p), () => {
                const {item} = this.findItem(p, id),
                    {skill, target, difficulty, kit} = this.repairOdds(p, id),
                    name = this.itemName({...item, durability:undefined}),
                    {success, roll, chance} = this.skillCheck(p, skill, difficulty, 'success');
                const used = kit && (success || !this.traitHas(p, 'thrifty')) ? kit : null;
                if (used) this.removeKind(p, used.kind, 1);
                if (success) {
                    this.setDurability(item, target.min);
                    if (!this.repairTarget(item) && this.itemKind(item).role === 'weapon' && this.traitHas(p, 'hones')) item.keen = true;
                }
                this.logCombat({
                    kind:'repair', a:this.whoOf(p), item:name, success, condition:target.name, roll, chance,
                    kit:used ? this.itemKind(used).name : null
                });
                this.fx(p.x, p.y, i18n(success ? 'fx-repaired' : 'fx-repair-failed', name), success ? '--gain' : '--miss', {});
            });
        }
    });
})(hc);
