/*  Quality (a module included in Game; Maynard, 12-24: "I like quality grades before we
    introduce 'magic' weapons"): how well a weapon or a piece of armor is made. Most is plain;
    some is better, of one of the data's grades (items.json5's itemQualities: fine,
    masterwork), kept with it (its quality, the grade's id; saved).
    
    A grade is {id, name, damage, armor, value}: what it adds to the damage of a hit with it
    (see Combat.damageParts: to a shot's, a bow of it), to what it stops of each type its kind
    has armor against (see Combat.armorFor), and to what it's worth, in coins, new (see
    Trade.itemValue). It's before the item's name: "fine long sword (fair)" (see
    Items.itemName). Its condition works as it does for any (see Durability.js), and a broken
    one's no better than another.
    
    What can have one (see takesQuality): what wears and does damage or stops it: not what
    stacks (darts, arrows), nor what's neither (a lantern).
    
    What gives one: an item list's entry (see Items.parseItemList: quality: a grade's id, or
    {id:%}, each grade's chance), or an enemy's profile's quality ({id:%}, for each thing it
    has: see Characters.js), rolled for each on its own (see rollQuality), so nothing else
    that's rolled is changed by it. */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {check, isObj} = pkg,
        {text, num, nonNeg} = check;
    
    let grades = new Map(); // id -> {id, name, damage, armor, value}
    
    pkg.qualities = {
        /*  The data's itemQualities (see above), made usable. Returns what's wrong with them,
            in words ([] if nothing). */
        define: list => {
            const problems = [];
            grades = new Map();
            for (const [i, g] of (Array.isArray(list) ? list : []).entries()) {
                const at = check.problems(`itemQualities[${i}]`),
                    ok = isObj(g) ? at.all(g, [
                        ['id', text],
                        ['name', text],
                        ['damage', num(g.damage ?? 0), 'should be ' + num.says],
                        ['armor', num(g.armor ?? 0), 'should be ' + num.says],
                        ['value', nonNeg(g.value ?? 0), 'should be ' + nonNeg.says]
                    ]) : at.bad('should be {id, name, damage, armor, value}', g);
                if (!ok) {
                    problems.push(...at.list);
                } else {
                    grades.set(g.id, {id:g.id, name:g.name, damage:g.damage ?? 0, armor:g.armor ?? 0, value:g.value ?? 0});
                }
            }
            return problems;
        },
        
        get: id => grades.get(id) ?? null,
        list: () => [...grades.values()],
        
        /*  What gives a grade, as the data has it (see above), made usable ([[id, %], ...]);
            null for none given, undefined if it isn't one. */
        parse: v => {
            const pct = n => nonNeg(n) && n <= 100,
                list = typeof v === 'string' ? [[v, 100]] : isObj(v) ? Object.entries(v) : null;
            return v === undefined ? null :
                list?.length && list.every(([, n]) => pct(n)) && list.reduce((s, [, n]) => s + n, 0) <= 100 ? list : undefined;
        },
        SAYS:'should be a quality\'s id, or {id:%, ...}, 100 at most in all'
    };
    
    pkg.Quality = new JS.Module('Quality', {
        /*  Item it's grade (see above), or null if it's plain. */
        qualityOf: function(it) {return it?.quality === undefined ? null : grades.get(it.quality) ?? null;},
        
        /*  Whether item it can have a grade (see above). */
        takesQuality: function(it) {
            const {equip, stack} = this.itemKind(it);
            return !!equip && stack === 1 && this.isDurable(it) && this.itemKind(it).durability.chance > 0 &&
                (!!equip.damage || pkg.Damage.typesIn().some(t => pkg.Damage.valueOf(equip.armor, t) > 0));
        },
        
        /*  Item it, if it can have a grade and hasn't one, may get one of spec's (see
            qualities.parse; null for none), rolled by its own (so the rest rolls as it did).
            Returns it. */
        rollQuality: function(it, spec) {
            if (!spec || it.quality !== undefined || !this.takesQuality(it)) return it;
            let r = this.rngFor('quality', it.id)() * 100;
            for (const [id, pct] of spec) {
                if (r < pct) {
                    it.quality = id;
                    break;
                }
                r -= pct;
            }
            return it;
        },
        
        /*  What item it's grade adds to a hit's damage with it (0 for none, or broken). */
        qualityDamage: function(it) {return it && !this.isBroken(it) ? this.qualityOf(it)?.damage ?? 0 : 0;},
        
        /*  What item it stops of damage type type, new: its kind's, and, if that's any, its
            grade's. */
        itemArmor: function(it, type) {
            const n = pkg.Damage.valueOf(this.itemKind(it).equip?.armor, type);
            return n > 0 ? n + (this.qualityOf(it)?.armor ?? 0) : n;
        },
        
        /*  Name, of item it, with its grade's before it. */
        qualityName: function(it, name) {
            const q = this.qualityOf(it);
            return q ? i18n('item-quality', q.name, name) : name;
        }
    });
})(hc);
