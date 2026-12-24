/*  Ailments (a module included in Game; Maynard, 12-23): what a piece catches from what it
    eats or drinks, and has till it's cured. One is a status effect (see Effects.js) that
    "lasts", with a "type", the damage type it is, which what's immune to never catches
    (goblinoids parasites; the undead any disease), and "wastes": {need, amount, turns}, so
    many points of critical damage to that need every so many turns: off its max, as
    critical wounds are off HP's, so nothing eaten brings it past that (one MODIFIER_WASTED
    modifier to a need: see NumericStat.js).
    
    Parasites, from raw meat ("raw meat should have a chance to give you 'disease.parasite'
    that does critical damage to your hunger... 1 point of critical hunger damage every few
    rounds, so over time it will push your hunger so low it kills you"): a point of hunger's
    max every 3 turns, 1,000 of them at 10 con, so it starves in 2,000 turns or more,
    however much it eats.
    
    What gives one ("infects": {effect, chance}, on an item kind): chance %, a formula of the
    piece's stats, a dose; what cures it ("cures": [effect ids]): a dose of it, all but
    whole, which gives back all that need's max had lost (but fills nothing). */
(pkg => {
    'use strict';
    
    const {I18N:{get:i18n}} = myt,
        {isObj, rollD100, STAT_VARS, NEEDS, VITAL_UNIT, AbsoluteMaxModifier, MODIFIER_WASTED, isIntOfAtLeast} = pkg,
        A_DOSE = 0.9,           // how much of a dose of what cures does
        TOLD = [0.25, 0.5, 0.75], // the shares of a need's max gone at which the log says so
        
        /*  What ailments have taken off a need's max: one to a stat, more of it merged in. */
        Wasted = new JS.Class('Wasted', AbsoluteMaxModifier, {isUnique:() => true}),
        
        isId = v => typeof v === 'string' && !!v;
    
    AbsoluteMaxModifier.register(MODIFIER_WASTED, Wasted);
    
    /*  An effect's wastes, and an item kind's infects, as the data has them (see above), made
        usable; null for none, undefined if they don't make sense. */
    pkg.parseWastes = v => v === undefined || v === null ? null :
        isObj(v) && NEEDS.includes(v.need) && Number.isFinite(v.amount) && v.amount > 0 && isIntOfAtLeast(v.turns, 1) ?
            {need:v.need, amount:v.amount, turns:v.turns} : undefined;
    pkg.parseInfects = v => v === undefined || v === null ? null :
        isObj(v) && isId(v.effect) && isId(v.chance) && !pkg.attrs.formulaProblem(v.chance, STAT_VARS) ?
            {effect:v.effect, chance:v.chance} : undefined;
    
    pkg.Ailments = new JS.Module('Ailments', {
        /*  The kinds in n of kind (a kind, or a liquid: see Eating.consumedAs), each with how
            much of a dose of it that is: [[kind, doses]]. */
        dosesIn: function(kind, n) {
            return this.isLiquid(kind) ?
                Object.entries(this.liquidShares(kind)).map(([f, share]) => [pkg.items.get(f), share]).filter(([k]) => k)
                    .map(([k, share]) => [k, n * share / k.volume / k.dose]) :
                [[kind, n / kind.dose]];
        },
        
        /*  How likely (%) piece p is to catch what a dose of kind gives (see infects): 0 if
            it gives nothing, p has no needs, has it already, or is immune to it. */
        infectChance: function(p, kind) {
            const {effect, chance} = kind.infects ?? {}, e = effect ? pkg.effects.get(effect) : null;
            if (!e || !this.hasNeeds(p) || this.effectOn(p, effect)) return 0;
            const n = pkg.attrs.evaluate(chance, STAT_VARS, this.statVars(p)) || 0,
                immune = e.type ? this.immunityFor(p, e.type) : 0;
            return Math.max(0, Math.min(100, n)) * (1 - immune / 100);
        },
        
        /*  Piece p has eaten or drunk n of kind (see dosesIn): cured of what it cures, or it
            may catch what it gives. */
        ailFrom: function(p, kind, n) {
            for (const [k, doses] of this.dosesIn(kind, n)) {
                if (doses >= A_DOSE) for (const id of k.cures) this.cure(p, id);
                const chance = this.infectChance(p, k) * Math.min(1, doses);
                if (chance > 0 && rollD100(() => this.combatRoll()) <= chance) this.ail(p, k.infects.effect);
            }
        },
        
        /*  Piece p has ailment id now (see above). */
        ail: function(p, id) {
            if (this.effectOn(p, id)) return;
            this.addEffect(p, id, 1);
            this.logCombat({kind:'ail', a:this.whoOf(p), what:pkg.effects.get(id).name.toLowerCase()});
            this.fx(p.x, p.y, pkg.effects.get(id).name.toLowerCase(), '--miss', {});
        },
        
        /*  Piece p's cured of ailment id: what it had wasted is given back (all of it, off a
            need nothing else p has wastes). */
        cure: function(p, id) {
            const e = this.effectOn(p, id), need = pkg.effects.get(id)?.wastes?.need;
            if (!e) return;
            this.removeEffect(p, id);
            const stat = need && !p.effects.some(x => pkg.effects.get(x.id)?.wastes?.need === need) ? p.vitals?.[need] : null;
            if (stat) stat.removeModifier(stat.findModifier(MODIFIER_WASTED));
            this.logCombat({kind:'cured', a:this.whoOf(p), what:pkg.effects.get(id).name.toLowerCase()});
            this.fx(p.x, p.y, i18n('fx-cured'), '--heal', {});
        },
        
        /*  How much of piece p's need's max its ailments have taken, in points. */
        wasted: function(p, need) {
            return -(p.vitals?.[need]?.findModifier(MODIFIER_WASTED)?.value ?? 0) / VITAL_UNIT;
        },
        
        /*  A turn's end for piece p's ailments: each that's due wastes its need (see above). */
        tickAilments: function(p) {
            for (const {id} of [...p.effects ?? []]) {
                const {wastes, name} = pkg.effects.get(id) ?? {}, stat = wastes ? p.vitals?.[wastes.need] : null;
                if (!stat || this.turn % wastes.turns) continue;
                const most = stat.baseMax - stat.min, was = this.wasted(p, wastes.need) * VITAL_UNIT,
                    n = Math.min(Math.round(VITAL_UNIT * wastes.amount), most - was);
                if (!(n > 0)) continue;
                const level = stat.level();
                stat.addModifier({type:MODIFIER_WASTED, value:-n, description:i18n('mod-wasted', name)});
                if (stat.level() !== level) this.syncMaxHp(p);
                if (TOLD.some(t => was < t * most && was + n >= t * most)) {
                    this.logCombat({kind:'wasting', a:this.whoOf(p), what:name.toLowerCase(), left:Math.round(100 * (most - was - n) / most), need:wastes.need});
                }
            }
        }
    });
})(hc);
