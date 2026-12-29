/*  Harms: what hurts a piece that isn't an attack (a module included in Game; Maynard,
    12-12): what it eats or drinks (an item's hurts), a gas it's in, an effect it has, the
    liquid it's in (a fluid's immersion and drowning, and what a broken flask splashes),
    and a harm fixture. Each is a map by damage type of amounts (see Damage.isAmount):
    points, or [min, max], and then "crit" (a critical wound) and a save, a formula of the
    piece's stats, a d100 roll at or under which it takes none of that type (see
    saveChance). Every harm goes the same way (see harmParts): its amounts rolled (whole
    ranges as damage is, see Combat.rollRange; others between their ends), times how much
    of it there is, then each type's immunity rolled for, less the piece's resistance
    (and armor, for a fixture's), and nothing if it all comes to less than the minHarm
    rule's. What it would do on average (see expectedHarm) goes the same way, for
    weighing a harm without rolling it (the AI's routes, say). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {isObj, STAT_VARS, rollD100} = pkg,
        
        // (Harms as harmParts takes them: a map by damage type, or a list of
        // {hurts, scale, times}, each as a map times scale, rolled times times)
        sourcesOf = (hurts, scale = 1, times = 1) => Array.isArray(hurts) ? hurts.map(s => ({scale:1, times:1, ...s})) :
            [{hurts, scale, times}],
        
        // (Whether amount {min, max} is rolled as dice: whole ends)
        isDice = ({min, max}) => Number.isInteger(min) && Number.isInteger(max),
        
        SAMPLES = 20; // how many points a range that isn't dice is averaged over (see expectedHarm)
    
    pkg.Harms = new JS.Module('Harms', {
        /*  The % chance piece p makes save (a formula of its stats as they are now: see
            Needs.statVars), from 0 to 100 (none, if it makes no sense). */
        saveChance: function(p, save) {
            const n = pkg.attrs.evaluate(save, STAT_VARS, this.statVars(p));
            return Number.isFinite(n) ? Math.max(0, Math.min(100, n)) : 0;
        },
        
        /*  Amount v (see Damage.isAmount) rolled once: points; a range of whole numbers
            as damage is (see Combat.rollRange), any other between its ends, to the
            hundredth. */
        rollHarmAmount: function(v) {
            const a = pkg.Damage.amountOf(v);
            if (!(a.max > a.min)) return a.min;
            return isDice(a) ? this.rollRange(a.min, a.max) : Math.round(100 * (a.min + (a.max - a.min) * this.combatRoll())) / 100;
        },
        
        /*  What harm hurts (a map by damage type of amounts, or a list of {hurts, scale,
            times}: see above) would do to piece p, rolled: for each of its amounts, its
            save, if it has one (made, none of that: shrugged), then the amount rolled times
            times (a part of a time, as much of a roll) and times scale; then for each damage
            type, its immunity rolled for, less p's resistance (and with armor, its armor).
            Returns {parts ([{type, crit, dmg}]: to deal, see dealHarm, Game.damage), total
            (the points they come to), slight (it came to less than the minHarm rule's: none),
            shrugged (the types p made its save against)}. */
        harmParts: function(p, hurts, {armor = false, scale = 1, times = 1} = {}) {
            const sum = new Map(),
                shrugged = [];
            for (const s of sourcesOf(hurts, scale, times)) {
                const whole = Math.floor(s.times + 1e-9),
                    part = s.times - whole > 1e-9 ? s.times - whole : 0;
                for (const [type, v] of Object.entries(isObj(s.hurts) ? s.hurts : {})) {
                    const a = pkg.Damage.amountOf(v);
                    if (!(a.max > 0) || !(s.scale > 0) || !(s.times > 0)) continue;
                    if (a.save && rollD100(() => this.combatRoll()) <= this.saveChance(p, a.save)) {
                        if (!shrugged.includes(type)) shrugged.push(type);
                        continue;
                    }
                    let n = 0;
                    for (let i = 0; i < whole; i++) n += this.rollHarmAmount(v);
                    if (part) n += part * this.rollHarmAmount(v);
                    const was = sum.get(type) ?? {crit:0, dmg:0};
                    was[a.crit ? 'crit' : 'dmg'] += n * s.scale;
                    sum.set(type, was);
                }
            }
            const guard = this.guardOf(p),
                parts = [];
            for (const [type, {crit, dmg}] of sum) {
                const g = guard(type);
                if (g.immunity > 0 && rollD100(() => this.combatRoll()) <= g.immunity) continue;
                // (What stops it comes off the critical part first; what makes it worse, less than
                // none, is no more critical)
                const stop = g.resistance + (armor ? g.armor : 0),
                    c = Math.max(0, crit - Math.max(0, stop)),
                    d = Math.max(0, dmg - (stop > 0 ? Math.max(0, stop - crit) : stop));
                if (c > 0 || d > 0) parts.push({type, crit:c, dmg:d});
            }
            const total = parts.reduce((n, d) => n + d.crit + d.dmg, 0);
            return total > 0 && total < (this.gameMap.rules.minHarm ?? 0) ? {parts:[], total:0, slight:true, shrugged} :
                {parts, total, slight:false, shrugged};
        },
        
        /*  Piece p takes harm (see harmParts), if it's still there: each type it shrugged
            off logged ("<name> shrugs off the disease"), and shown; its parts as wounds (a
            critical part a critical wound), bleeding for them unless bleeds is false (a
            harm from within: food, an effect; see Game.damage, Needs.changeHp). Returns
            the pieces destroyed (see Game.hurt), or []. */
        dealHarm: function(p, harm, {bleeds = true} = {}) {
            if (!this.pieces.has(p.id) || this.isPerson(p)) return [];
            for (const type of harm.shrugged ?? []) {
                this.logCombat({kind:'shrug', a:this.whoOf(p), type});
                this.fx(p.x, p.y, i18n('fx-shrug'), '--miss', {});
            }
            if (!(harm.total > 0)) return [];
            if (bleeds) return this.damage(p, harm.parts, null);
            for (const d of harm.parts) {
                if (d.crit > 0 && this.pieces.has(p.id)) this.changeHp(p, -d.crit, d.type, {}, true);
                if (d.dmg > 0 && this.pieces.has(p.id)) this.changeHp(p, -d.dmg, d.type);
            }
            return this.pieces.has(p.id) ? [] : [p];
        },
        
        /*  What harm hurts (as harmParts takes it) would do to piece p on average, in HP,
            without rolling: each amount's odds (a range of whole numbers by the damageRoll
            rule: see Combat.rollOdds), times times and scale, the share of the time it
            fails its save, and isn't immune, less its resistance (and with armor, its
            armor); 0 if that's less than the minHarm rule's. Several of a type together
            come close (their averages, less what stops them). */
        expectedHarm: function(p, hurts, {armor = false, scale = 1, times = 1} = {}) {
            const byType = new Map();
            for (const s of sourcesOf(hurts, scale, times)) {
                for (const [type, v] of Object.entries(isObj(s.hurts) ? s.hurts : {})) {
                    const a = pkg.Damage.amountOf(v);
                    if (!(a.max > 0) || !(s.scale > 0) || !(s.times > 0)) continue;
                    const fails = a.save ? 1 - this.saveChance(p, a.save) / 100 : 1;
                    byType.set(type, [...byType.get(type) ?? [], {a, k:s.scale * s.times, fails}]);
                }
            }
            const guard = this.guardOf(p);
            let total = 0;
            for (const [type, list] of byType) {
                const g = guard(type),
                    stop = g.resistance + (armor ? g.armor : 0),
                    // (Each value it could come to, and its odds: for one, its own)
                    odds = ({a, k}) => isDice(a) ? this.rollOdds(a.min, a.max).map((v, n) => [n * k, v]) :
                        Array.from({length:SAMPLES}, (_, i) => [(a.min + (a.max - a.min) * (i + 0.5) / SAMPLES) * k, 1 / SAMPLES]),
                    mean = list.length === 1 ?
                        odds(list[0]).reduce((n, [v, o]) => n + Math.max(0, v - stop) * (o ?? 0), 0) * list[0].fails :
                        Math.max(0, list.reduce((n, e) => n + odds(e).reduce((m, [v, o]) => m + v * (o ?? 0), 0) * e.fails, 0) - stop);
                total += mean * (1 - g.immunity / 100);
            }
            return total < (this.gameMap.rules.minHarm ?? 0) ? 0 : total;
        }
    });
})(hc);
