/*  Repair (a module included in Game): mending what wears (see Durability.js).

    A piece of yours repairs something it carries that's worn (anywhere in what it carries,
    equipped or not: playerRepair, for the repairCost rule's action points), with the
    skill for it (repairSkillOf): Weaponsmithing for a weapon, Armorsmithing for armor or a
    shield, Tinkering for a digging tool. A try is a check (see SkillUses.skillCheck)
    against the repair's difficulty: the next condition up's (items.json5's
    itemConditions' repair), and on a success it's at that condition's least (fair 60 to
    good 75; poor 30 to fair 50). Away from a workshop, each try uses up a repair kit for
    the skill (an item whose kind's repairKit it is: a weaponsmith's kit...), and it goes
    only as far as good; next to a workshop (a fixture whose workshop has the skill: a
    forge), it needs no kit, and goes all the way: from broken, and up to perfect (the
    conditions whose repair says workshop). Only a success earns XP. Logged, and shown. */
(pkg => {
    'use strict';

    const {I18N:{get:i18n}} = myt,
        
        // The skill each sort of thing is repaired with
        SKILL_WEAPONS = 'weaponsmithing',
        SKILL_ARMOR = 'armorsmithing',
        SKILL_TOOLS = 'tinkering';

    pkg.Repair = new JS.Module('Repair', {
        /*  The id of the skill item it is repaired with (see above), or null if it doesn't
            wear. */
        repairSkillOf: function(it) {
            const kind = this.isDurable(it) ? this.itemKind(it) : null;
            return !kind ? null : kind.tool ? SKILL_TOOLS : kind.equip?.slot === 'weapon' ? SKILL_WEAPONS : SKILL_ARMOR;
        },
        
        /*  The condition repairing item it would bring it up to (the next up: see
            Durability.js), or null if it's as good as it gets (or doesn't wear). */
        repairTarget: function(it) {
            const now = this.conditionOf(it), all = pkg.durability.conditions(),
                i = now ? all.findIndex(c => c.name === now.name) : -1;
            return i > 0 ? all[i - 1] : null;
        },
        
        /*  A workshop for the skill with this id (see above) piece p is on or next to, in
            reach (a fixture you know of), or null. */
        workshopNear: function(p, skill) {
            for (const [x, y] of [[p.x, p.y], ...this.neighbors(p.x, p.y)]) {
                const f = this.fixtureAt(x, y);
                if (f && this.fixtureType(f).workshop?.includes(skill) && (x === p.x && y === p.y || this.inReach(p, x, y))) {
                    return f;
                }
            }
            return null;
        },
        
        /*  A repair kit for the skill with this id piece p carries (anywhere in what it
            carries: see Items.parseItem, repairKit), or null. */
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
        
        repairCost: function(p) {return this.costing(this.apRule('repairCost', p));},
        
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
            gets), 'workshop' (the next condition takes a workshop, and there's none next to
            it), 'nokit' (no kit for it, and no workshop) or 'ap'. */
        repairProblem: function(p, id) {
            const it = p?.owner === 'player' ? this.findItem(p, id)?.item : null,
                odds = this.repairOdds(p, id);
            return this.over ? 'over' : p?.owner !== 'player' ? 'player' : !it ? 'missing' :
                !this.isDurable(it) ? 'unworn' : !odds ? 'whole' :
                odds.target.repair.workshop && !odds.workshop ? 'workshop' : !odds.workshop && !odds.kit ? 'nokit' :
                !this.canAfford(p, this.repairCost(p)) ? 'ap' : '';
        },
        
        /*  Piece p tries to repair item id, if it can (see repairProblem): a check of its
            skill (see repairOdds); on a success, it's at the next condition's least. Away
            from a workshop, a kit is used up either way. Only a success earns XP. Logged,
            and shown. Returns whether it tried. */
        playerRepair: function(p, id) {
            const done = !this.repairProblem(p, id);
            if (done) {
                const {item} = this.findItem(p, id),
                    {skill, target, difficulty, kit} = this.repairOdds(p, id),
                    name = this.itemName({...item, durability:undefined}),
                    {success, roll, chance} = this.skillCheck(p, skill, difficulty, 'success');
                if (kit) this.removeKind(p, kit.kind, 1);
                if (success) this.setDurability(item, target.min);
                this.logCombat({
                    kind:'repair', a:this.whoOf(p), item:name, success, condition:target.name, roll, chance,
                    kit:kit ? this.itemKind(kit).name : null
                });
                this.fx(p.x, p.y, i18n(success ? 'fx-repaired' : 'fx-repair-failed', name), success ? '--gain' : '--miss', {});
                this.spend(p, this.repairCost(p));
                this.afterPlayerAction();
            }
            return done;
        }
    });
})(hc);
